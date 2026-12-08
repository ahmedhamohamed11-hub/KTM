        // Aus js/07-extensions-init.js ausgelagert (Build v231): App-Erweiterungen
        // (ktmV2Extensions). Muss direkt VOR js/07-extensions-init.js geladen werden;
        // 07 übernimmt sie beim Start mit Object.assign(app, ktmV2Extensions).


        // ============================================================
        // ============ APP-ERWEITERUNGEN =============================
        // ============================================================
        const ktmV2Extensions = Object.assign({}, planApplyExtensions, invoiceExtensions, {
            // ---------- Bestellungen ----------
            async openOrderModal(id = null, presetProjectId = null, presetItems = '', presetLines = null) {
                const order = id ? await db.get('orders', id) : null;
                const projects = await db.getAll('projects');
                const isQuattroDraft = id => projects.some(p => String(p.id)===String(id)&&p.calcData?.quattro?.status==='draft');
                if(!order&&presetProjectId&&isQuattroDraft(presetProjectId)){
                    showToast('Quattro-Entwurf: Erst Geräte und Material übernehmen, dann bestellen.','info');return;
                }
                const materials = await db.getAll('materials');
                await loadLearned();
                const suppliers = [...new Set([...learnedList('supplier'), ...(await db.getAll('orders')).map(o => o.supplier).filter(Boolean)])];
                const todayStr = toLocalDateString(new Date());
                const selProj = order?.projectId ?? presetProjectId ?? '';

                const modal = showModal(
                    id ? 'Bestellung bearbeiten' : 'Neue Bestellung',
                    `
                        <div class="form-group"><label>Projekt (optional)</label>
                            <select id="ordProject">
                                <option value="">— Kein Projekt —</option>
                                ${projects.map(p => `<option value="${escapeHtml(String(p.id))}" ${String(selProj) === String(p.id) ? 'selected' : ''}>${escapeHtml(p.title || 'Unbenannt')}</option>`).join('')}
                            </select>
                        </div>
                        <div class="form-row">
                            <div class="form-group"><label>Lieferant</label>
                                <input type="text" id="ordSupplier" list="ordSupplierList" value="${escapeHtml(order?.supplier || '')}" placeholder="z. B. Schiessl, Frigopol...">
                                <datalist id="ordSupplierList">${suppliers.map(s => `<option value="${escapeHtml(s)}">`).join('')}</datalist>
                            </div>
                            <div class="form-group"><label>Datum</label><input type="date" id="ordDate" value="${escapeHtml(order?.date || todayStr)}"></div>
                        </div>
                        <div id="ordProjectMats"></div>
                        <div class="form-group"><label id="ordItemsLabel">Artikel *</label>
                            <textarea id="ordItems" rows="5" placeholder="z. B. 18 m Kupferrohr 22 mm, 42 m Kabel 5×2,5 mm²...">${escapeHtml(order?.items || presetItems || '')}</textarea>
                            ${materials.length > 0 ? `<select id="ordMatPicker" style="margin-top:8px;"><option value="">+ Artikel aus Materialdatenbank einfügen...</option>${materials.map(m => `<option value="${escapeHtml(m.name)}${m.size ? ' ' + escapeHtml(m.size) : ''}${m.articleNumber ? ' (' + escapeHtml(m.articleNumber) + ')' : ''}">${escapeHtml(m.name)}${m.size ? ' ' + escapeHtml(m.size) : ''}</option>`).join('')}</select>` : ''}
                        </div>
                        <div class="form-row">
                            <div class="form-group"><label>Status</label>
                                <select id="ordStatus">
                                    ${ORDER_STATUSES.map(s => `<option value="${s}" ${(order?.status || 'Offen') === s ? 'selected' : ''}>${s}</option>`).join('')}
                                </select>
                            </div>
                            <div class="form-group"><label>Notizen</label><input type="text" id="ordNotes" value="${escapeHtml(order?.notes || '')}"></div>
                        </div>
                    `,
                    async (overlay) => {
                        if(!order&&isQuattroDraft(overlay.querySelector('#ordProject').value)){
                            showToast('Erst die Quattro-Materialliste übernehmen.','error');return;
                        }
                        const supplier = overlay.querySelector('#ordSupplier').value.trim();
                        const items = overlay.querySelector('#ordItems').value.trim();
                        if (!items) { showToast('Bitte mindestens einen Artikel angeben.', 'error'); return; }
                        const data = {
                            ...(order || {}),
                            projectId: overlay.querySelector('#ordProject').value ? parseId(overlay.querySelector('#ordProject').value) : null,
                            supplier,
                            date: overlay.querySelector('#ordDate').value || todayStr,
                            items,
                            status: overlay.querySelector('#ordStatus').value,
                            notes: overlay.querySelector('#ordNotes').value.trim()
                        };
                        if (id) { await db.put('orders', data); } else { await db.add('orders', data); }
                        if (supplier) learnValue('supplier', supplier).catch(() => {});
                        overlay.remove();
                        showToast(id ? 'Bestellung aktualisiert.' : 'Bestellung angelegt.', 'success');
                        if (app.currentPage === 'orders' || app.currentPage === 'dashboard' || app.currentPage === 'projects') app.navigate(app.currentPage, app.currentProjectId);
                        else app.navigate('orders');
                    }
                );

                modal.querySelector('#ordMatPicker')?.addEventListener('change', (e) => {
                    if (!e.target.value) return;
                    const ta = modal.querySelector('#ordItems');
                    ta.value = (ta.value ? ta.value.trimEnd() + '\n' : '') + '1 Stk ' + e.target.value;
                    e.target.value = '';
                });

                // Projekt-Material als anklickbare Häkchen-Liste. Angehakte Positionen
                // landen im Artikel-Feld – du wählst aus, was wirklich bestellt wird.
                const matBox = modal.querySelector('#ordProjectMats');
                // Rendert eine Häkchen-Liste aus {line, full}-Positionen (Projekt ODER Angebot)
                const renderChecklist = (lineList) => {
                    const lbl0 = modal.querySelector('#ordItemsLabel');
                    if (!lineList || lineList.length === 0) { matBox.innerHTML = ''; if (lbl0) lbl0.textContent = 'Artikel *'; return; }
                    const currentText = (modal.querySelector('#ordItems')?.value || '');
                    const currentLines = currentText.split('\n').map(l => l.trim()).filter(Boolean);
                    const isEditing = !!order || currentLines.length > 0;
                    const rows = lineList.map((p, idx) => {
                        const checked = isEditing ? currentLines.some(cl => cl === p.full || cl === p.line) : p.selected !== false;
                        const roomInfo = p.full.slice(p.line.length);
                        return `<label class="ord-mat-row">
                            <input type="checkbox" class="ord-mat-cb" ${checked ? 'checked' : ''} data-idx="${idx}">
                            <span class="ord-mat-line">${escapeHtml(p.line)}<span class="ord-mat-rooms">${escapeHtml(roomInfo)}</span></span>
                        </label>`;
                    }).join('');
                    matBox.innerHTML = `
                        <div class="form-group">
                            <label>Positionen auswählen, was bestellt wird</label>
                            <div class="ord-mat-head">
                                <span>Angehakte Positionen kommen in die Bestellung:</span>
                                <div class="ord-mat-tools">
                                    <button type="button" class="link-btn" id="ordMatAll">Alle</button>
                                    <button type="button" class="link-btn" id="ordMatNone">Keine</button>
                                </div>
                            </div>
                            <div class="ord-mat-list">${rows}</div>
                        </div>
                    `;
                    if (lbl0) lbl0.textContent = 'Weitere Artikel (frei, optional)';
                    const allFulls = lineList.map(p => p.full);
                    const applyChecked = () => {
                        const picked = [...matBox.querySelectorAll('.ord-mat-cb:checked')].map(cb => lineList[Number(cb.dataset.idx)].full);
                        const extra = (modal.querySelector('#ordItems').value || '').split('\n')
                            .map(l => l.trim()).filter(l => l && !allFulls.includes(l));
                        modal.querySelector('#ordItems').value = [...picked, ...extra].join('\n');
                    };
                    matBox.querySelector('#ordMatAll')?.addEventListener('click', () => { matBox.querySelectorAll('.ord-mat-cb').forEach(cb => cb.checked = true); applyChecked(); });
                    matBox.querySelector('#ordMatNone')?.addEventListener('click', () => { matBox.querySelectorAll('.ord-mat-cb').forEach(cb => cb.checked = false); applyChecked(); });
                    matBox.querySelectorAll('.ord-mat-cb').forEach(cb => cb.addEventListener('change', applyChecked));
                    if (!isEditing) applyChecked();
                };

                const buildProjectMats = async (projId) => {
                    // Wenn feste Positionen übergeben wurden (z. B. aus einem Angebot), diese nutzen
                    if (presetLines && presetLines.length) { renderChecklist(presetLines); return; }
                    const lbl0 = modal.querySelector('#ordItemsLabel');
                    if (!projId) { matBox.innerHTML = ''; if (lbl0) lbl0.textContent = 'Artikel *'; return; }
                    const pm = (await db.getByIndex('projectMaterials', 'projectId', parseId(projId))) || [];
                    if (pm.length === 0) { matBox.innerHTML = '<div style="font-size:12.5px;color:var(--text-muted);margin-bottom:8px;">Für dieses Projekt ist noch kein Material erfasst – trag die Artikel unten von Hand ein.</div>'; if (lbl0) lbl0.textContent = 'Artikel *'; return; }
                    const rooms = (await db.getByIndex('rooms', 'projectId', parseId(projId))) || [];
                    const qReady=projects.some(p=>String(p.id)===String(projId)&&p.calcData?.quattro?.status==='ready');
                    const agg = new Map();
                    for (const x of pm) {
                        const mat = materials.find(m => String(m.id) === String(x.materialId));
                        const size = x.size || mat?.size || '';
                        const unit = x.unit || mat?.unit || 'Stk';
                        const key = `${String(x.materialId)}|${size}|${unit}`;
                        if (!agg.has(key)) agg.set(key, { name: mat?.name || x.name || 'Material', size, unit, qty: 0, rooms: new Set(),
                            rod:qReady&&unit==='m'&&mat&&window.ktmQuattro.isDuct(mat)&&ktmCatalogUnit(mat.unit)==='stange'&&Number(mat.bundleLength)>0?Number(mat.bundleLength):null });
                        const a = agg.get(key);
                        a.qty += Number(x.quantity) || 0;
                        const room = rooms.find(r => String(r.id) === String(x.roomId));
                        if (room) a.rooms.add(room.name || 'Raum');
                    }
                    const fmtQty = q => (Math.round(q * 100) / 100).toString().replace('.', ',');
                    const projLineList = [...agg.values()].map(a => {
                        const quantity=a.rod?`${window.ktmQuattro.rodCount(a.qty,a.rod)} Stangen à ${fmtQty(a.rod)} m (Bedarf ${fmtQty(a.qty)} m)`:`${fmtQty(a.qty)} ${a.unit}`;
                        const line = `${quantity} ${a.name}${a.size ? ' ' + a.size : ''}`;
                        const roomInfo = a.rooms.size ? ` [${[...a.rooms].join(', ')}]` : '';
                        return { line, full: line + roomInfo };
                    });
                    renderChecklist(projLineList);
                };
                // beim Öffnen, wenn schon ein Projekt gewählt ist
                if (presetLines && presetLines.length) buildProjectMats(selProj);
                else if (selProj) buildProjectMats(selProj);
                modal.querySelector('#ordProject')?.addEventListener('change', (e) => { if (!(presetLines && presetLines.length)) buildProjectMats(e.target.value); });
            },

            async deleteOrder(id) {
                if (!await showConfirm('Diese Bestellung wirklich löschen?')) return;
                await db.delete('orders', id);
                showToast('Bestellung gelöscht.', 'success');
                app.navigate('orders');
            },

            // Meter-Verbrauch buchen (Rolle/Bund/Stange) – bricht Rollen automatisch an
            async bookConsumption(id) {
                const m = await db.get('materials', id);
                if (!m) return;
                const bl = Number(m.bundleLength) || 0;
                const uw = m.unit;
                const rolls = Number(m.stock) || 0;
                const open = Number(m.openMeters) || 0;
                const totalM = rolls * bl + open;
                showModal('Verbrauch buchen', `
                    <div style="font-size:13.5px;color:var(--text-secondary);margin-bottom:10px;">
                        <strong>${escapeHtml(m.name)}</strong><br>
                        Bestand: ${rolls} ${escapeHtml(uw)}${open > 0.001 ? ` + ${String(open).replace('.', ',')} m offen` : ''} = <strong>${String(Math.round(totalM * 100) / 100).replace('.', ',')} m</strong>
                    </div>
                    <div class="form-group"><label>Verbrauchte Meter</label>
                        <input type="text" inputmode="decimal" id="consumeM" placeholder="z. B. 8,5" autofocus>
                    </div>
                    <div style="font-size:12px;color:var(--text-muted);">Die Meter werden vom offenen Rest abgezogen. Ist er leer, wird automatisch eine ${escapeHtml(uw)} angebrochen.</div>
                `, async (overlay) => {
                    const meters = parseFloat(String(overlay.querySelector('#consumeM').value).replace(',', '.')) || 0;
                    if (meters <= 0) { showToast('Bitte Meter eingeben.', 'error'); return; }
                    if (meters > totalM + 0.001) {
                        const ok = await showConfirm(`Es sind nur ${String(Math.round(totalM * 100) / 100).replace('.', ',')} m auf Lager. Trotzdem buchen (Bestand geht auf 0)?`, { okText: 'Trotzdem buchen', danger: false });
                        if (!ok) return;
                    }
                    const res = await bookMeterConsumption(id, meters);
                    overlay.remove();
                    if (res.ok || res.shortfall >= 0) {
                        let msg = `${String(meters).replace('.', '.')} m gebucht.`;
                        if (res.rollsUsed > 0) msg += ` ${res.rollsUsed} ${uw} angebrochen.`;
                        msg += ` Rest: ${res.remainingRolls} ${uw} + ${String(res.remainingOpen).replace('.', ',')} m.`;
                        showToast(msg, 'success');
                    }
                    this.navigate('materials');
                }, null, { okText: 'Buchen' });
            },

            // ---------- Materialbestand ----------
            async setStock(id, value) {
                const m = await db.get('materials', id);
                if (!m) return;
                const v = parseFloat(String(value).replace(',', '.'));
                m.stock = isNaN(v) || v < 0 ? 0 : v;
                await db.put('materials', m);
                showToast(`Bestand: ${m.stock}`, 'success');
            },
            async adjustStock(id, delta) { // Rückwärtskompatibilität
                const m = await db.get('materials', id);
                if (!m) return;
                m.stock = Math.max(0, (Number(m.stock) || 0) + delta);
                await db.put('materials', m);
                renderMaterials();
            },

            // ---------- Projekt-Material ----------
            async openProjectMaterialModal(id = null, projectId = null, presetRoomId = null) {
                const pm = id ? await db.get('projectMaterials', id) : null;
                const pid = pm?.projectId ?? projectId;
                const materials = (await db.getAll('materials')).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
                const rooms = (await db.getByIndex('rooms', 'projectId', pid)) || [];

                if (materials.length === 0) {
                    showToast('Bitte lege zuerst Materialien in der Materialdatenbank an.', 'info');
                    this.openMaterialModal();
                    return;
                }

                const modal = showModal(
                    id ? 'Material bearbeiten' : 'Material zum Projekt hinzufügen',
                    `
                        <div class="form-group"><label>Material auswählen *</label>
                            <div id="pmStepPicker" class="step-picker"></div>
                            <input type="hidden" id="pmMaterial" value="${pm?.materialId != null ? escapeHtml(String(pm.materialId)) : ''}">
                            <div style="font-size:12px;color:var(--text-muted);margin-top:5px;">Fehlt etwas? <a href="#" id="pmNewMat" style="color:var(--accent);font-weight:600;">Neues Material anlegen</a></div>
                        </div>
                        <div class="form-row-3">
                            <div class="form-group"><label>Menge *</label><input type="number" inputmode="decimal" step="any" min="0" id="pmQty" value="${pm?.quantity ?? 1}"></div>
                            <div class="form-group"><label>Einheit</label><select id="pmUnit">${UNITS.map(u => `<option value="${u}" ${(pm?.unit || '') === u ? 'selected' : ''}>${u}</option>`).join('')}</select></div>
                            <div class="form-group"><label>Größe (überschreiben)</label><input type="text" id="pmSize" value="${escapeHtml(pm?.size || '')}" placeholder="Standard aus Material"></div>
                        </div>
                        <div class="form-row">
                            <div class="form-group"><label>Preis je Einheit (€)</label><input type="number" inputmode="decimal" step="any" min="0" id="pmPrice" value="${pm?.price ?? ''}" placeholder="Standard aus Katalog"></div>
                            <div class="form-group"><label>Bemerkung</label><input type="text" id="pmNote" value="${escapeHtml(pm?.note || '')}"></div>
                        </div>
                        <div id="pmEkInfo" class="pm-ek-info"></div>
                        <div class="form-card" style="margin-top:2px;">
                            <div class="form-card-title">🏠 ${id ? 'Raum' : 'Räume zuordnen'}</div>
                            ${id
                                ? `<div class="form-group"><select id="pmRoom"><option value="">— Ganzes Projekt —</option>${rooms.map(r => `<option value="${escapeHtml(String(r.id))}" ${String(pm?.roomId) === String(r.id) ? 'selected' : ''}>${escapeHtml(r.name || 'Raum')}</option>`).join('')}</select></div>`
                                : `<div style="font-size:12.5px;color:var(--text-muted);margin-bottom:9px;">Mehrere Räume wählbar – die Menge wird für <strong>jeden</strong> gewählten Raum angelegt. Ohne Auswahl landet das Material unter „Projekt gesamt".</div>
                                   <div class="offer-rooms-chips" id="pmRoomChips">
                                       ${rooms.map(r => `<button type="button" class="room-chip ${String(presetRoomId) === String(r.id) ? 'on' : ''}" data-room="${escapeHtml(String(r.id))}">${String(presetRoomId) === String(r.id) ? '✓' : '＋'} ${escapeHtml(r.name || 'Raum')}</button>`).join('')}
                                   </div>
                                   ${rooms.length > 1 ? '<button type="button" class="btn btn-sm btn-outline" id="pmAllRooms" style="margin-top:9px;">Alle Räume</button>' : ''}`
                            }
                        </div>
                    `,
                    async (overlay) => {
                        const matId = overlay.querySelector('#pmMaterial').value;
                        const qty = parseFloat(String(overlay.querySelector('#pmQty').value).replace(',', '.'));
                        if (!matId || isNaN(qty) || qty <= 0) { showToast('Material und Menge sind Pflichtfelder.', 'error'); return; }
                        const data = {
                            ...(pm || {}),
                            projectId: pid,
                            materialId: parseId(matId),
                            quantity: qty,
                            unit: overlay.querySelector('#pmUnit').value,
                            size: overlay.querySelector('#pmSize').value.trim(),
                            note: overlay.querySelector('#pmNote').value.trim()
                        };
                        const mat = materials.find(m => String(m.id) === String(matId));
                        const priceRaw = overlay.querySelector('#pmPrice')?.value;
                        const priceIn = priceRaw === '' || priceRaw === undefined ? null : parseFloat(String(priceRaw).replace(',', '.'));
                        data.price = (priceIn !== null && !isNaN(priceIn) && priceIn >= 0) ? priceIn : matUnitPrice(mat, data.unit);

                        if (id) {
                            data.roomId = overlay.querySelector('#pmRoom').value ? parseId(overlay.querySelector('#pmRoom').value) : null;
                            await db.put('projectMaterials', data);
                            overlay.remove();
                            showToast('Material gespeichert.', 'success');
                        } else {
                            // MEHRFACH-ZUORDNUNG: je gewähltem Raum eine eigene Position
                            const chosen = [...overlay.querySelectorAll('#pmRoomChips .room-chip.on')].map(b => b.dataset.room);
                            const targets = chosen.length ? chosen : [null];
                            const existing = (await db.getByIndex('projectMaterials', 'projectId', pid)) || [];
                            let added = 0, merged = 0;
                            for (const rid of targets) {
                                const dup = existing.find(x => String(x.materialId) === String(data.materialId)
                                    && (x.unit || 'Stk') === data.unit
                                    && String(x.roomId ?? '') === String(rid ?? ''));
                                if (dup) {
                                    dup.quantity = (Number(dup.quantity) || 0) + qty;
                                    dup.price = data.price;
                                    await db.put('projectMaterials', dup);
                                    merged++;
                                } else {
                                    await db.add('projectMaterials', { ...data, roomId: rid ? parseId(rid) : null });
                                    added++;
                                }
                            }
                            overlay.remove();
                            const roomTxt = chosen.length ? `${chosen.length} Raum/Räume` : 'Projekt gesamt';
                            showToast(`${data.name || 'Material'} für ${roomTxt} gespeichert${merged ? ` (${merged} vorhandene Position(en) aufgestockt)` : ''}.`, 'success');
                        }
                        app.reloadProject(pid);
                    }
                );

                // Einheit + Preis aus Material vorbelegen
                const sel = modal.querySelector('#pmMaterial');

                // ===== Mehrstufige Materialauswahl (Kategorie → Marke → Serie → Modell) =====
                const stepBox = modal.querySelector('#pmStepPicker');
                if (stepBox) {
                    // GLEICHE Sortierung wie in der Materialliste: erste Ebene ist die
                    // KATEGORIE (oberster Ordner), alphabetisch. Vorher gruppierte dieser
                    // Picker nach BAUART mit einer eigenen festen Reihenfolge - dadurch
                    // sah die Auswahl im Projekt voellig anders aus als die Materialliste.
                    const state = { cat: null, brand: null, series: null };

                    const catOf = m => String(m.category || 'Ohne Kategorie').split('/')[0];
                    const cats = [...new Set(materials.map(catOf))].sort((a, b) => a.localeCompare(b, 'de'));

                    const render = () => {
                        // aktueller Pfad als Chips + jeweilige Optionen
                        let html = '';
                        // Breadcrumb
                        const crumbs = [];
                        if (state.cat) crumbs.push(`<button type="button" class="sp-crumb" data-lvl="cat">${escapeHtml(state.cat)} ✕</button>`);
                        if (state.brand) crumbs.push(`<button type="button" class="sp-crumb" data-lvl="brand">${escapeHtml(state.brand)} ✕</button>`);
                        if (state.series) crumbs.push(`<button type="button" class="sp-crumb" data-lvl="series">${escapeHtml(state.series)} ✕</button>`);
                        if (crumbs.length) html += `<div class="sp-crumbs">${crumbs.join('')}</div>`;

                        if (!state.cat) {
                            html += `<div class="sp-label">1. Kategorie wählen</div><div class="sp-grid">`;
                            html += cats.map(c => `<button type="button" class="sp-btn" data-cat="${escapeHtml(c)}">${typeof matCatIcon === 'function' ? matCatIcon(c) : '•'} ${escapeHtml(c)}</button>`).join('');
                            html += `</div>`;
                        } else if (!state.brand) {
                            const brands = [...new Set(materials.filter(m => catOf(m) === state.cat).map(m => m.manufacturer).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));
                            html += `<div class="sp-label">2. Marke wählen</div><div class="sp-grid">`;
                            html += brands.map(b => `<button type="button" class="sp-btn" data-brand="${escapeHtml(b)}">${escapeHtml(b)}</button>`).join('');
                            if (brands.length === 0) html += `<div class="sp-empty">Keine Marken in dieser Kategorie.</div>`;
                            html += `</div>`;
                        } else {
                            const inBrand = materials.filter(m => catOf(m) === state.cat && m.manufacturer === state.brand);
                            const seriesList = [...new Set(inBrand.map(m => m.series).filter(Boolean))].sort();
                            if (seriesList.length > 1 && !state.series) {
                                html += `<div class="sp-label">3. Serie wählen</div><div class="sp-grid">`;
                                html += seriesList.map(s => `<button type="button" class="sp-btn" data-series="${escapeHtml(s)}">${escapeHtml(s)}</button>`).join('');
                                html += `</div>`;
                            } else {
                                // Sortierung wie in der Materialliste: erst Leistung, dann Name
                                const models = inBrand.filter(m => !state.series || m.series === state.series)
                                    .sort((a, b) => (parseFloat(String(a.size).replace(',', '.')) || 0) - (parseFloat(String(b.size).replace(',', '.')) || 0)
                                        || (a.name || '').localeCompare(b.name || ''));
                                html += `<div class="sp-label">${seriesList.length > 1 ? '4.' : '3.'} Modell wählen</div><div class="sp-models">`;
                                html += models.map(m => {
                                    const ek = Number(m.purchasePrice) > 0 ? ` · EK ${formatCurrency(m.purchasePrice)}` : '';
                                    const on = String(sel.value) === String(m.id);
                                    return `<button type="button" class="sp-model ${on ? 'on' : ''}" data-model="${escapeHtml(String(m.id))}">
                                        <span class="sp-model-name">${escapeHtml(m.name)}${m.size ? ' – ' + escapeHtml(m.size) : ''}</span>
                                        <span class="sp-model-meta">${escapeHtml(m.bauart || '')}${ek}</span>
                                    </button>`;
                                }).join('');
                                html += `</div>`;
                            }
                        }
                        stepBox.innerHTML = html;
                    };

                    stepBox.addEventListener('click', (e) => {
                        const b = e.target.closest('button'); if (!b) return;
                        e.preventDefault();
                        if (b.dataset.cat) { state.cat = b.dataset.cat; state.brand = null; state.series = null; render(); }
                        else if (b.dataset.brand) { state.brand = b.dataset.brand; state.series = null; render(); }
                        else if (b.dataset.series) { state.series = b.dataset.series; render(); }
                        else if (b.dataset.model) {
                            sel.value = b.dataset.model;
                            sel.dispatchEvent(new Event('change'));
                            render();
                        } else if (b.dataset.lvl) {
                            // Breadcrumb: eine Ebene zurück
                            if (b.dataset.lvl === 'cat') { state.cat = null; state.brand = null; state.series = null; }
                            else if (b.dataset.lvl === 'brand') { state.brand = null; state.series = null; }
                            else if (b.dataset.lvl === 'series') { state.series = null; }
                            render();
                        }
                    });

                    // Bei Bearbeiten: Pfad aus dem gewählten Material vorbelegen
                    if (pm?.materialId) {
                        const m = materials.find(x => String(x.id) === String(pm.materialId));
                        if (m) { state.cat = catOf(m); state.brand = m.manufacturer || null; state.series = m.series || null; }
                    }
                    render();
                }

                const applyUnit = () => {
                    if (pm) return;
                    const m = materials.find(x => String(x.id) === String(sel.value));
                    const unit = m?.unit || 'Stk';
                    modal.querySelector('#pmUnit').value = unit;
                    const pf = modal.querySelector('#pmPrice');
                    if (pf && m) pf.value = matUnitPrice(m, unit) || '';
                    updateEkInfo();
                };
                const updateEkInfo = () => {
                    const box = modal.querySelector('#pmEkInfo');
                    if (!box) return;
                    const m = materials.find(x => String(x.id) === String(sel.value));
                    const vk = parseFloat(modal.querySelector('#pmPrice')?.value) || 0;
                    const qty = parseFloat(String(modal.querySelector('#pmQty')?.value).replace(',', '.')) || 1;
                    // Zentrale Funktion statt rohem m.purchasePrice: rechnet Rolle/Bund/Stange
                    // auf den EK je Meter herunter und berücksichtigt den Händlerrabatt - vorher
                    // wurde hier bei Rollenware der EK der GANZEN Rolle mit der Meter-Menge
                    // multipliziert, was einen stark negativen "Gewinn" vortäuschte.
                    const ekInfo = window.ekPerSalesUnit ? window.ekPerSalesUnit(m) : { ek: Number(m?.purchasePrice) || 0, known: (Number(m?.purchasePrice) || 0) > 0 };
                    const ek = ekInfo.known ? ekInfo.ek : 0;
                    if (ek > 0) {
                        // Das Preisfeld zeigt den ENDPREIS (inkl. 20 %), ekPerSalesUnit
                        // liefert NETTO. Fuer den Gewinn muessen beide netto sein - sonst
                        // enthaelt der "Gewinn" die Umsatzsteuer und ist deutlich zu hoch.
                        const vkNetto = (typeof matNetto === 'function') ? matNetto({ sellingPrice: vk }) : vk / 1.2;
                        const profit = (vkNetto - ek) * qty;
                        const marge = vkNetto > 0 ? (profit / (vkNetto * qty)) * 100 : 0;
                        box.innerHTML = `<div class="pm-ek-in">
                            <span>Einkauf: <strong>${formatCurrency(ek)}</strong>${qty !== 1 ? ' × ' + qty : ''} = <strong>${formatCurrency(ek * qty)}</strong></span>
                            <span class="pm-ek-profit ${profit >= 0 ? 'pos' : 'neg'}">Gewinn: ${formatCurrency(profit)}${profit > 0 ? ` · ${marge.toFixed(0)} %` : ''}</span>
                        </div>`;
                    } else {
                        box.innerHTML = `<div class="pm-ek-in"><span style="color:var(--text-muted);">Kein Einkaufspreis hinterlegt – trag ihn beim Material ein (Händlerrabatt), dann siehst du hier deinen Gewinn.</span></div>`;
                    }
                };
                sel.addEventListener('change', applyUnit);
                modal.querySelector('#pmUnit')?.addEventListener('change', () => {
                    if (pm) return;
                    const m = materials.find(x => String(x.id) === String(sel.value));
                    const pf = modal.querySelector('#pmPrice');
                    if (pf && m) pf.value = matUnitPrice(m, modal.querySelector('#pmUnit').value) || '';
                });
                if (!pm) applyUnit();
                modal.querySelector('#pmPrice')?.addEventListener('input', updateEkInfo);
                modal.querySelector('#pmQty')?.addEventListener('input', updateEkInfo);
                updateEkInfo();

                // Raum-Chips (Mehrfachauswahl)
                modal.querySelectorAll('#pmRoomChips .room-chip').forEach(b => b.addEventListener('click', () => {
                    b.classList.toggle('on');
                    const name = b.textContent.trim().replace(/^[✓＋]\s*/, '');
                    b.textContent = `${b.classList.contains('on') ? '✓' : '＋'} ${name}`;
                }));
                modal.querySelector('#pmAllRooms')?.addEventListener('click', () => {
                    const chips = [...modal.querySelectorAll('#pmRoomChips .room-chip')];
                    const allOn = chips.every(c => c.classList.contains('on'));
                    chips.forEach(c => {
                        const name = c.textContent.trim().replace(/^[✓＋]\s*/, '');
                        c.classList.toggle('on', !allOn);
                        c.textContent = `${!allOn ? '✓' : '＋'} ${name}`;
                    });
                    modal.querySelector('#pmAllRooms').textContent = allOn ? 'Alle Räume' : 'Keine Räume';
                });
                modal.querySelector('#pmNewMat')?.addEventListener('click', (e) => {
                    e.preventDefault();
                    modal.closest('.modal-overlay')?.remove();
                    this.openMaterialModal();
                });
            },

            async updateProjectMaterial(id, field, value) {
                const pm = await db.get('projectMaterials', id);
                if (!pm) return;
                if (field === 'quantity' || field === 'price') {
                    const v = parseFloat(String(value).replace(',', '.'));
                    pm[field] = isNaN(v) || v < 0 ? 0 : v;
                } else if (field === 'roomId') {
                    pm.roomId = value ? parseId(value) : null;
                } else if (field === 'note' || field === 'unit') {
                    if (field === 'unit' && pm.unit !== value) {
                        const mat = await db.get('materials', pm.materialId);
                        if (pm._ktmCatalogEkNet !== undefined || /^Schiessl DATANORM /i.test(mat?.notes || '')) {
                            showToast('Einheit kann den Preis ändern. Position mit korrekter Einheit neu aus dem Katalog übernehmen.', 'info');
                            app.reloadProject(pm.projectId);
                            return;
                        }
                    }
                    pm[field] = value;
                } else {
                    return;
                }
                // Preisänderungen hier gelten nur für diese Projektposition.
                await db.put('projectMaterials', pm);

                // Neu rendern OHNE nach oben zu springen
                if (field === 'quantity' || field === 'price' || field === 'roomId') {
                    app.reloadProject(pm.projectId);
                }
            },

            async deleteProjectMaterial(id, projectId) {
                const rec = await db.get('projectMaterials', id);
                await db.delete('projectMaterials', id);
                app.reloadProject(projectId);
                if (rec) showUndoToast('Material gelöscht.', async () => {
                    const restore = { ...rec }; delete restore._synced;
                    await db.add('projectMaterials', restore);
                    app.reloadProject(projectId);
                    showToast('Material wiederhergestellt.', 'success');
                });
            },

            // Bestellliste aus Projekt-Material erzeugen
            // Bestellung aus einem Angebot – Positionen als Häkchen-Liste auswählbar
            async createOrderFromOffer(offerId) {
                const offer = await db.get('offers', offerId);
                if (!offer) { showToast('Angebot nicht gefunden.', 'error'); return; }
                const positions = offer.positions || [];
                if (positions.length === 0) { showToast('Dieses Angebot hat keine Positionen.', 'info'); return; }
                const materials = await db.getAll('materials');
                const lines = positions.map(p => {
                    const m = materials.find(x => String(x.id) === String(p.materialId));
                    const qty = Number(p.quantity) || 0;
                    const unit = p.unit || m?.unit || 'Stk';
                    const name = p.name || m?.name || 'Position';
                    const size = p.size || m?.size;
                    const sku = m?.articleNumber || p.articleNumber || '';
                    const bundle = Number(m?.bundleLength);
                    const byLength = ['m','lfm'].includes(unit.toLowerCase());
                    const service = isLaborPos({...p, category: p.category || m?.category}) || /^(std\.?|h|stunde[n]?)$/i.test(unit) ||
                        /montagestund|montagearbeit/i.test(name);
                    const pack = byLength && bundle > 0 ? ` · Bedarf; Liefergebinde ${bundle} m (vor Bestellung prüfen)` : '';
                    const line = `${qty} ${unit} ${name}${size ? ' ' + size : ''}${sku ? ' [Art.-Nr. ' + sku + ']' : ''}`;
                    return { line, full: line + pack + (service ? ' · Leistung (optional)' : ''), selected: !service };
                }).filter((_, i) => Number(positions[i].quantity) > 0);
                if (!lines.length) { showToast('Keine Position mit positiver Bestellmenge.', 'info'); return; }
                const projId = offer.projectId || null;
                return this.openOrderModal(null, projId, '', lines);
            },

            async createOrderFromProject(projectId) {
                const pm = (await db.getByIndex('projectMaterials', 'projectId', projectId)) || [];
                if (pm.length === 0) { showToast('Kein Material im Projekt.', 'info'); return; }
                const materials = await db.getAll('materials');
                const rooms = (await db.getByIndex('rooms', 'projectId', projectId)) || [];
                // Gleiche Materialien (Material + Größe + Einheit) zu einer Position zusammenfassen
                const agg = new Map();
                for (const x of pm) {
                    const mat = materials.find(m => String(m.id) === String(x.materialId));
                    const size = x.size || mat?.size || '';
                    const unit = x.unit || mat?.unit || 'Stk';
                    const key = `${String(x.materialId)}|${size}|${unit}`;
                    if (!agg.has(key)) agg.set(key, { name: mat?.name || x.name || 'Material', size, unit, qty: 0, rooms: new Set() });
                    const a = agg.get(key);
                    a.qty += Number(x.quantity) || 0;
                    const room = rooms.find(r => String(r.id) === String(x.roomId));
                    if (room) a.rooms.add(room.name || 'Raum');
                }
                const fmtQty = q => (Math.round(q * 100) / 100).toString().replace('.', ',');
                const lines = [...agg.values()].map(a =>
                    `${fmtQty(a.qty)} ${a.unit} ${a.name}${a.size ? ' ' + a.size : ''}${a.rooms.size ? ' [' + [...a.rooms].join(', ') + ']' : ''}`
                );
                // Kein vorbefüllter Textblock mehr – die Häkchen-Liste im
                // Bestell-Dialog übernimmt die Auswahl der Projekt-Materialien.
                this.openOrderModal(null, projectId, '');
            },

            // ---------- Projektstatus (Dropdown + Drag & Drop) ----------
            async setProjectStatus(id, status) {
                const p = await db.get('projects', id);
                if (!p) return;
                p.status = status;
                await db.put('projects', p);
                showToast(`Status: ${status}`, 'success');
                app.navigate('projects', app.currentProjectId);
            },
            dragProjectCard(ev, id) {
                ev.dataTransfer.setData('text/plain', String(id));
                ev.dataTransfer.effectAllowed = 'move';
            },
            dropProjectCard(ev, status) {
                ev.preventDefault();
                const id = ev.dataTransfer.getData('text/plain');
                if (!id) return;
                this.setProjectStatus(parseId(id), status);
            },

            // ---------- Besichtigung ----------
            async openSurveyModal(projectId) {
                const project = await db.get('projects', projectId);
                if (!project) return;
                const survey = project.survey || {};

                const groups = [...new Set(SURVEY_FIELDS.map(f => f.group))];
                const body = groups.map(g => `
                    <div class="form-card">
                        <div class="form-card-title">${SURVEY_GROUP_ICONS[g] || ''} ${g}</div>
                        <div class="survey-grid">
                            ${SURVEY_FIELDS.filter(f => f.group === g).map(f => techFieldInput(f, survey[f.key], 'sv_')).join('')}
                        </div>
                    </div>
                `).join('') + `
                    <div class="form-card" style="border-style:dashed;">
                        <div class="form-card-title">📷 Fotos</div>
                        <div style="font-size:13px;color:var(--text-muted);">Fotos der Besichtigung fügst du im Projekt unter <strong>Bilder</strong> hinzu – sie erscheinen automatisch in der Projektübersicht-PDF.</div>
                        <div style="font-size:12.5px;color:var(--accent);margin-top:8px;font-weight:600;">Technische Daten (Leitungen, Montage, Elektrik) erfasst du direkt beim jeweiligen Raum.</div>
                    </div>`;

                showModal(
                    `Besichtigung – ${escapeHtml(project.title || '')}`,
                    body,
                    async (overlay) => {
                        const data = { ...(project.survey || {}) }; // alte Werte nicht verlieren
                        for (const f of SURVEY_FIELDS) {
                            const v = techFieldRead(f, overlay, 'sv_');
                            if (v !== undefined) data[f.key] = v;
                        }
                        project.survey = data;
                        if (!project.status || ['Neu', 'Besichtigung offen', 'Besichtigung'].includes(project.status)) {
                            project.status = 'Angebot';
                        }
                        await db.put('projects', project);
                        showToast('Besichtigung gespeichert.', 'success');
                        app.reloadProject(projectId);
                    },
                    null,
                    { wide: true }
                );
            },

            // Material berechnen: führt die Technikdaten ALLER Räume zusammen
            async generateMaterialSuggestions(projectId) {
                const project = await db.get('projects', projectId);
                if (!project) return;
                const rooms = (await db.getByIndex('rooms', 'projectId', projectId)) || [];
                if (rooms.length === 0) { showToast('Bitte zuerst Räume anlegen – die Technik wird je Raum erfasst.', 'info'); return; }
                const materials = await db.getAll('materials');

                const num = v => (typeof v === 'number' && v > 0 ? v : 0);

                // 1) Je Raum: fehlende Positionen aus dessen Leitungsdaten ergänzen
                let addedRooms = 0;
                for (const r of rooms) {
                    addedRooms += await this._applyRoomAutoMaterials(projectId, r.id, r.name || 'Raum', r.tech || {}, new Set());
                }

                // 2) Projektweite Positionen aus den Summen aller Räume
                const totals = rooms.reduce((t, r) => {
                    const x = r.tech || {};
                    t.pipe += num(x.pipeLength);
                    t.duct += num(x.cableDuct) || num(x.pipeLength);
                    t.drills += num(x.coreDrills);
                    if (x.outdoorMounting === 'Big Foot' || x.bigFoot === true) t.bigFoot = true;
                    if (x.outdoorMounting === 'Wandkonsole' || x.wallBracket === true) t.bracket = true;
                    return t;
                }, { pipe: 0, duct: 0, drills: 0, bigFoot: false, bracket: false });

                const existing = (await db.getByIndex('projectMaterials', 'projectId', projectId)) || [];
                const hasByName = (n) => existing.some(x => {
                    const m = materials.find(mm => String(mm.id) === String(x.materialId));
                    return (m?.name || '').toLowerCase().includes(n.toLowerCase());
                });

                const wanted = [];
                if (!hasByName('Außengerät')) {
                    const cooling = calculateCoolingCapacity(rooms);
                    wanted.push({ name: 'Außengerät', size: cooling.recommendation ? `ca. ${cooling.recommendation} kW` : '', qty: 1, unit: 'Stk', category: 'Klimaanlagen', note: 'Auslegung prüfen' });
                }
                if (totals.pipe > 0) {
                    if (!hasByName('Kabelbinder')) wanted.push({ name: 'Kabelbinder', size: '', qty: Math.ceil(totals.pipe * 3), unit: 'Stk', category: 'Befestigung', note: '3 Stk je Meter Leitung' });
                    if (!hasByName('Rohrschellen')) wanted.push({ name: 'Rohrschellen', size: '', qty: Math.ceil(totals.pipe / 1.5), unit: 'Stk', category: 'Befestigung', note: 'alle 1,5 m' });
                    if (!hasByName('Dübel')) wanted.push({ name: 'Dübel', size: '', qty: Math.ceil(totals.duct * 1.5), unit: 'Stk', category: 'Befestigung', note: '1,5 Stk je Meter Kanal' });
                    if (!hasByName('Schrauben')) wanted.push({ name: 'Schrauben', size: '', qty: Math.ceil(totals.duct * 1.5), unit: 'Stk', category: 'Befestigung', note: '1,5 Stk je Meter Kanal' });
                    if (!hasByName('Kabelkanalbogen')) wanted.push({ name: 'Kabelkanalbogen', size: '', qty: Math.max(2, Math.ceil(totals.duct / 4)), unit: 'Stk', category: 'Elektromaterial', note: 'ca. 1 je 4 m' });
                    if (!hasByName('UV-Band')) wanted.push({ name: 'UV-Band', size: '', qty: 1, unit: 'Rolle', category: 'Isolierung', note: 'Außenbereich' });
                }
                if (totals.drills > 0 && !hasByName('Kernbohrung')) {
                    wanted.push({ name: 'Kernbohrung', size: '', qty: totals.drills, unit: 'Stk', category: 'Arbeitszeit' });
                }
                if (totals.bigFoot && !hasByName('Big Foot')) wanted.push({ name: 'Big Foot Konsole', size: '', qty: 1, unit: 'Set', category: 'Befestigung' });
                if (totals.bracket && !hasByName('Wandkonsole')) wanted.push({ name: 'Wandkonsole Außengerät', size: '', qty: 1, unit: 'Stk', category: 'Befestigung' });
                if ((totals.bigFoot || totals.bracket) && !hasByName('Schwingungsdämpfer') && !hasByName('Silentbl')) {
                    wanted.push({ name: 'Schwingungsdämpfer', size: '', qty: 1, unit: 'Set', category: 'Befestigung' });
                }

                let added = 0;
                for (const w of wanted) {
                    const mat = await this._ensureCatalogMaterial(w.name, w.size, w.category, w.unit);
                    await db.add('projectMaterials', { projectId, materialId: mat.id, roomId: null, quantity: w.qty, unit: w.unit, size: w.size || '', price: matUnitPrice(mat, w.unit), priceIncludesVat: true, note: w.note || 'Automatisch berechnet' });
                    added++;
                }

                const total = addedRooms + added;
                if (total === 0) showToast('Materialliste ist bereits vollständig.', 'info');
                else showToast(`${total} Materialposition(en) automatisch berechnet (${addedRooms} raumbezogen, ${added} projektweit).`, 'success');
                app.reloadProject(projectId);
            },

            // ---------- Angebots-Variante: gleiche Positionen, andere Klimamarke ----------
            async createOfferVariant(offerId) {
                const offer = await db.get('offers', offerId);
                if (!offer) return;
                const mats = await db.getAll('materials');
                const DEV_CATS = ['Klimaanlagen', 'Innengeräte', 'Außengeräte', 'Klimageräte', 'Multisplit-Systeme', 'Multi Split'];
                const isDevice = (p) => {
                    const m = mats.find(x => String(x.id) === String(p.materialId));
                    return DEV_CATS.includes(m?.category || p.category || '');
                };
                const devicePos = (offer.positions || []).filter(isDevice);
                if (devicePos.length === 0) { showToast('Dieses Angebot enthält keine Klimageräte zum Tauschen.', 'info'); return; }

                const kwOf = (v) => parseFloat(String(v || '').replace(',', '.')) || 0;
                const brands = [...new Set(mats.filter(m => DEV_CATS.includes(m.category) && m.manufacturer).map(m => m.manufacturer))].sort();

                // Multi-Split-Außengerät? -> maximale Anzahl Innengeräte (aus Notiz "max. 4 IG"
                // oder aus dem Modellnamen wie 4MXM68A8 / 4AMW81U4RJC / MU4R25.U22)
                const maxIG = (m) => {
                    if (!m) return 0;
                    const n = String(m.notes || '');
                    const mn = n.match(/max\.?\s*(\d+)\s*IG/i);
                    if (mn) return parseInt(mn[1], 10);
                    const nm = (String(m.name || '') + ' ' + String(m.articleNumber || '')).toUpperCase();
                    // Führende Zahl bei Multi-AG: 2MXM.., 4AMW.., 5AMW105U4ROC
                    const mm = nm.match(/\b(\d)\s*(?:MXM|AMW)/) || nm.match(/\bMU\s*(\d)\s*R/) || nm.match(/\bAJ\d+TXJ(\d)/);
                    return mm ? parseInt(mm[1], 10) : 0;
                };
                // Gerätetyp: Multi-AG / Single-AG / Innengerät – darf NIE gemischt werden.
                // Datenqualitäts-Fund: die alten Namensmuster erkannten z.B. Daikin-
                // Truhengerät-Außeneinheiten (RXXM..) und Samsung-Außeneinheiten (AR..X/EU)
                // gar nicht, und "truhengerät" im Notiztext einer AUSSENeinheit (weil sie
                // zum Truhengerät passt) ließ sie sogar fälschlich als Innengerät gelten.
                // Das gepflegte bauart-Feld ('Innengerät ...'/'Außengerät ...') ist
                // zuverlässiger und hat jetzt Vorrang; Namensmuster/Kategorie bleiben
                // Fallback für Material ohne gepflegte Bauart.
                const devType = (m) => {
                    if (!m) return '?';
                    const bauartRaw = String(m.bauart || '');
                    if (bauartRaw.includes('Außengerät') || bauartRaw.includes('Aussengerät')) return maxIG(m) >= 2 ? 'MULTI-AG' : 'AG';
                    if (bauartRaw.includes('Innengerät')) return 'IG';
                    const nm = (String(m.name || '') + ' ' + String(m.articleNumber || '')).toUpperCase();
                    const notes = String(m.notes || '').toLowerCase();

                    // 1) Eindeutige AUSSENGERÄTE-Muster im Modellnamen
                    //    Multi-AG: 2MXM.., 4AMW.., MU4R.., 5AMW105U4ROC ...
                    if (/\b\d\s*(?:MXM|AMW)/.test(nm) || /\bMU\s*\d\s*R/.test(nm)) return 'MULTI-AG';
                    //    Single-AG: RXP.., RXM.., RXF.., RXA.., AS..EW (Hisense-Außen), AJ..TXJ (Samsung-Multi-AG)
                    if (/\bR[XZ][A-Z]?\d/.test(nm) || /\bAS\d.*EW\b/.test(nm)) return 'AG';
                    if (/\bAJ\d+TXJ/.test(nm)) return 'MULTI-AG';
                    //    aus der Notiz
                    if (notes.includes('multi-split-ag') || notes.includes('multi-split-außeng')) return 'MULTI-AG';
                    if (notes.includes('außengerät') || notes.includes('aussengerät')) return maxIG(m) >= 2 ? 'MULTI-AG' : 'AG';

                    // 2) Eindeutige INNENGERÄTE-Muster
                    //    Hisense Innen: HB..AG, Daikin Innen: FTX.., Samsung: AR..N/EU, LG: PC../PM../MJ../S..EC
                    if (/\bHB\d.*AG\b/.test(nm) || /\bFTX/.test(nm) || /\bCTX/.test(nm) || notes.includes('innengerät') || notes.includes('truhengerät')) return 'IG';

                    // 3) Fallback über Kategorie
                    const cat = m.category || '';
                    if (cat === 'Innengeräte' || cat === 'Truhengeräte') return 'IG';
                    if (cat === 'Außengeräte') return maxIG(m) >= 2 ? 'MULTI-AG' : 'AG';
                    return 'IG';   // im Zweifel als Innengerät behandeln (nie fälschlich als AG vorschlagen)
                };

                // Bauform: Wandgeraet oder Truhengeraet - darf nicht gemischt werden
                // (frueher erschien bei einem Wandgeraet ein Daikin-Truhengeraet FVXM25B
                // als "eine Stufe niedriger").
                const formOf = (m) => {
                    if (!m) return '?';
                    const t = `${m.series || ''} ${m.name || ''} ${m.notes || ''}`.toLowerCase();
                    return (/truhen|standger|bodenger/.test(t) || /\b[fc]vx/.test(t)) ? 'truhe' : 'wand';
                };
                // Sets (Innen- + Aussengeraet in einem Eintrag) sind kein Einzelgeraet
                const isSetMat = (m) => /\bset\b/i.test(m.name || '') || String(m.articleNumber || '').includes('+');
                // Modellcode (FTXM25A, EZ09CYN ...) - damit derselbe Artikel nicht doppelt
                // erscheint ("Perfera FTXM25A" und "Daikin FTXM25A" sind im Katalog 2 Eintraege)
                const modelCode = (m) => {
                    const x = `${m.articleNumber || ''} ${m.name || ''}`.toUpperCase().match(/[A-Z]{1,4}\d{2,3}[A-Z0-9]*/);
                    return x ? x[0] : '';
                };

                // Kandidaten der Zielmarke: gleicher Typ und gleiche Bauform, bei Multi-AG auch
                // gleiche IG-Anzahl, ohne Sets, ohne Doppeleintraege
                const candidatesFor = (p, brand) => {
                    const orig = mats.find(x => String(x.id) === String(p.materialId));
                    const type = devType(orig);
                    const need = maxIG(orig);
                    const form = formOf(orig);
                    let pool = mats.filter(m => m.manufacturer === brand
                        && DEV_CATS.includes(m.category)                           // nur Klimageraete - nie Rohre/Zubehoer/Kabel
                        && devType(m) === type                                     // IG bleibt IG, AG bleibt AG
                        && (type !== 'MULTI-AG' || maxIG(m) === need)              // 4 IG -> nur 4-IG-Geraete
                        && !isSetMat(m) && kwOf(m.size) > 0);
                    const gleicheForm = pool.filter(m => formOf(m) === form);
                    if (gleicheForm.length) pool = gleicheForm;
                    // Doppeleintraege je Serie+Modell+Leistung zusammenfassen; bevorzugt den
                    // Eintrag mit Artikelnummer
                    const byKey = new Map();
                    pool.forEach(m => {
                        const code = modelCode(m);
                        const key = code ? `${m.series || ''}|${code}|${kwOf(m.size).toFixed(1)}` : `id:${m.id}`;
                        const cur = byKey.get(key);
                        if (!cur || (!cur.articleNumber && m.articleNumber)) byKey.set(key, m);
                    });
                    return [...byKey.values()].map(m => ({
                        m, kw: kwOf(m.size), series: String(m.series || '').trim() || 'Ohne Serie',
                        price: matUnitPrice(m, p.unit || 'Stk')
                    }));
                };

                // Leistungsstufen: benachbarte Groessen mit <= 0,3 kW Abstand sind EINE Klasse
                // (2,4/2,5 | 3,3/3,4/3,5 | 5,0/5,2). Ergebnis: gleiche Leistung, eine Stufe
                // kleiner (bis zu zwei), eine Stufe groesser.
                const stepsFor = (kw, cands) => {
                    const sizes = [...new Set(cands.map(c => c.kw))].sort((x, y) => x - y);
                    const klassen = [];
                    sizes.forEach(sz => {
                        const l = klassen[klassen.length - 1];
                        if (l && sz - l[l.length - 1] <= 0.3) l.push(sz); else klassen.push([sz]);
                    });
                    const inKlasse = (k) => (c) => c.kw >= k[0] - 0.001 && c.kw <= k[k.length - 1] + 0.001;
                    const idx = klassen.findIndex(k => kw >= k[0] - 0.25 && kw <= k[k.length - 1] + 0.25);
                    let klein = null, klein2 = null, gross = null;
                    if (idx >= 0) { klein = klassen[idx - 1] || null; klein2 = klassen[idx - 2] || null; gross = klassen[idx + 1] || null; }
                    else {
                        for (const k of klassen) {
                            if (k[k.length - 1] < kw) { klein2 = klein; klein = k; }
                            else if (!gross && k[0] > kw) gross = k;
                        }
                    }
                    const pick = (k) => k ? cands.filter(inKlasse(k)) : [];
                    const kwVon = (k) => k ? k[k.length - 1] : 0;
                    return { exact: idx >= 0 ? pick(klassen[idx]) : [], klein: pick(klein), klein2: pick(klein2), gross: pick(gross),
                             kleinKw: kwVon(klein), klein2Kw: kwVon(klein2), grossKw: kwVon(gross) };
                };

                const modal = showModal(
                    `Variante von ${escapeHtml(offer.offerNumber || 'Angebot')}`,
                    `
                        <div style="font-size:13px;color:var(--text-secondary);margin-bottom:12px;">
                            Es entsteht ein <strong>zweites Angebot</strong> mit identischen Positionen –
                            nur die Klimageräte werden getauscht. Du wählst für jedes Gerät selbst das Modell.
                        </div>
                        <div class="form-group">
                            <label>Marke *</label>
                            <select id="varBrand">
                                <option value="">– Marke wählen –</option>
                                ${brands.map(b => `<option value="${escapeHtml(b)}">${escapeHtml(b)}</option>`).join('')}
                            </select>
                        </div>
                        <div id="varDevices"></div>
                    `,
                    async (overlay) => {
                        const brand = overlay.querySelector('#varBrand').value;
                        if (!brand) { showToast('Bitte eine Marke wählen.', 'error'); return; }

                        const picks = new Map();   // Position-Index -> Material-ID ('' = unverändert)
                        overlay.querySelectorAll('.var-pick').forEach(sel => picks.set(sel.dataset.idx, sel.value));
                        const _ddVar = (typeof getDealerDiscounts === 'function') ? await getDealerDiscounts() : {};

                        const newPositions = [];
                        let swapped = 0;
                        (offer.positions || []).forEach((p, i) => {
                            const pick = picks.get(String(i));
                            if (!isDevice(p) || !pick) { newPositions.push({ ...p }); return; }
                            const repl = mats.find(m => String(m.id) === String(pick));
                            if (!repl) { newPositions.push({ ...p }); return; }
                            swapped++;
                            // EK-Snapshot des ALTEN Geraets darf nicht mituebernommen
                            // werden - er gehoert zum ersetzten Artikel. Stattdessen den
                            // EK des neuen Geraets aus dem Materialstamm uebernehmen.
                            const rNeu = (typeof ekPerSalesUnit === 'function')
                                ? ekPerSalesUnit(repl, _ddVar, p.unit || repl.unit || 'Stk') : { known: false };
                            const posNeu = {
                                ...p,
                                materialId: repl.id,
                                name: repl.name,
                                manufacturer: repl.manufacturer || brand,
                                articleNumber: repl.articleNumber || '',
                                category: repl.category,
                                price: matUnitPrice(repl, p.unit || repl.unit || 'Stk'),
                                priceIncludesVat: true,
                                description: [repl.size, repl.series].filter(Boolean).join(' · ')
                            };
                            delete posNeu.purchasePriceNet;
                            if (rNeu.known) posNeu.purchasePriceNet = Math.round(rNeu.ek * 100) / 100;
                            newPositions.push(posNeu);
                        });
                        if (swapped === 0) { showToast('Kein Gerät ausgewählt – nichts zu tauschen.', 'info'); return; }

                        // Summen ueber die zentrale recomputeOffer() - die eigene Rechnung
                        // hier hat die (bereits brutto gespeicherten) Positionspreise als
                        // netto behandelt und nochmals USt aufgeschlagen.
                        const _R = recomputeOffer({ ...offer, positions: newPositions });

                        const num = await getNextAutoNumber();
                        const variant = {
                            ...offer,
                            offerNumber: num,
                            positions: newPositions,
                            subtotal: _R.net,
                            netPrice: _R.net,
                            discountAmount: _R.globalDiscount,
                            netAfterDiscount: _R.netAfter,
                            vatAmount: _R.vatAmount,
                            totalPrice: _R.total,
                            status: 'Angebot offen',
                            variantOf: String(offer.offerNumber || ''),
                            notes: `${offer.notes || ''}${offer.notes ? '\n' : ''}Variante mit ${brand}-Klimageräten.`.trim()
                        };
                        delete variant.id; delete variant._synced; delete variant.createdAt; delete variant.updatedAt;
                        await db.add('offers', variant);
                        overlay.remove();
                        showToast(`Variante ${num}: ${swapped} Gerät(e) auf ${brand} umgestellt. Beide Angebote können jetzt gesendet werden.`, 'success');
                        renderOffers();
                    },
                    'Variante erstellen'
                );

                // Geräteliste mit Modell-Auswahl je Position
                const renderDevices = () => {
                    const brand = modal.querySelector('#varBrand').value;
                    const box = modal.querySelector('#varDevices');
                    if (!brand) { box.innerHTML = '<div class="empty-note" style="padding:14px;">Marke wählen, dann erscheinen die passenden Modelle.</div>'; return; }

                    box.innerHTML = (offer.positions || []).map((p, i) => {
                        if (!isDevice(p)) return '';
                        const old = mats.find(x => String(x.id) === String(p.materialId));
                        const kw = kwOf(old?.size);
                        const type = devType(old);
                        const need = maxIG(old);
                        const typeLabel = type === 'MULTI-AG' ? `Multi-Split-Außengerät für ${need} Innengeräte`
                            : type === 'AG' ? 'Außengerät (Single-Split)'
                            : type === 'IG' ? 'Innengerät' : escapeHtml(old?.category || '');
                        const cands = candidatesFor(p, brand);
                        if (!cands.length) {
                            return `<div class="form-card"><div class="form-card-title">${escapeHtml(p.name)} <span style="font-weight:600;color:var(--text-muted);">· ${typeLabel}</span></div>
                                <div style="font-size:12.5px;color:var(--warning);">${escapeHtml(brand)} hat kein passendes ${type === 'MULTI-AG' ? `Multi-Außengerät für ${need} Innengeräte` : 'Gerät dieser Bauart'} – Position bleibt unverändert.</div></div>`;
                        }
                        // Stufen PRO SERIE: jede Serie hat ihre eigenen Leistungsklassen (Comfora
                        // hat z. B. kein 4,2-Geraet) - es kommt immer das naechstkleinere/-groessere
                        // Geraet derselben Serie.
                        const serienListe = [...new Set(cands.map(c => c.series))];
                        const stSerie = new Map(serienListe.map(se => [se, stepsFor(kw, cands.filter(c => c.series === se))]));
                        const alle = (key) => serienListe.flatMap(se => stSerie.get(se)[key]);
                        const st = { exact: alle('exact'), klein: alle('klein'), klein2: alle('klein2'), gross: alle('gross') };
                        const fmtKw = (v) => `${v.toFixed(1).replace('.', ',')} kW`;
                        const ig = (c) => maxIG(c.m) >= 2 ? ` · ${maxIG(c.m)} IG` : '';
                        const delta = (c) => {
                            const d = c.price - (Number(p.price) || 0);
                            if (Math.abs(d) < 0.005) return '±0,00 €';
                            return `${d > 0 ? '+' : '−'}${formatCurrency(Math.abs(d))}`;
                        };
                        // Je Stufe nach Serie getrennt, Serien nach Preis aufsteigend, innerhalb
                        // der Serie guenstigstes zuerst.
                        const gruppen = (key, titelFn) => serienListe
                            .map(se => [se, stSerie.get(se)])
                            .filter(([, x]) => x[key].length)
                            .map(([se, x]) => [se, x, [...x[key]].sort((u, v) => u.price - v.price || u.kw - v.kw)])
                            .sort((u, v) => u[2][0].price - v[2][0].price)
                            .map(([se, x, arr]) => `<optgroup label="${escapeHtml(titelFn(x))} · ${escapeHtml(se)}">${arr.map(c =>
                                `<option value="${escapeHtml(String(c.m.id))}">${escapeHtml(c.m.name)} · ${escapeHtml(c.m.size || '')}${ig(c)} · ${formatCurrency(c.price)} (${delta(c)})</option>`
                            ).join('')}</optgroup>`).join('');
                        const serienExakt = [...new Set(st.exact.map(c => c.series))];
                        const optionen = [
                            gruppen('exact', () => `Gleiche Leistung${old?.size ? ' (' + old.size + (/kw/i.test(old.size) ? '' : ' kW') + ')' : ''}`),
                            gruppen('klein', (x) => `Eine Stufe kleiner (${fmtKw(x.kleinKw)})`),
                            gruppen('klein2', (x) => `Zwei Stufen kleiner (${fmtKw(x.klein2Kw)})`),
                            gruppen('gross', (x) => `Eine Stufe größer (${fmtKw(x.grossKw)})`)
                        ].join('');
                        // Vorauswahl: gleiche Leistung (guenstigste Serie), sonst eine Stufe groesser
                        // (reicht sicher), sonst kleiner
                        const guenstigste = (arr) => arr.slice().sort((u, v) => u.price - v.price)[0];
                        const vorauswahl = st.exact.length ? guenstigste(st.exact) : (st.gross.length ? guenstigste(st.gross) : (st.klein.length ? guenstigste(st.klein) : (st.klein2.length ? guenstigste(st.klein2) : null)));
                        const optionenMitAuswahl = vorauswahl
                            ? optionen.replace(`<option value="${escapeHtml(String(vorauswahl.m.id))}">`, `<option value="${escapeHtml(String(vorauswahl.m.id))}" selected>`)
                            : optionen;
                        return `<div class="form-card">
                            <div class="form-card-title">${escapeHtml(p.name)} <span style="font-weight:600;color:var(--text-muted);">· ${typeLabel} · aktuell ${escapeHtml(old?.size || '')} · ${formatCurrency(p.price || 0)}</span></div>
                            <div style="font-size:12.5px;color:var(--text-muted);margin-bottom:8px;">
                                ${st.exact.length
                                    ? `${escapeHtml(brand)} hat <strong style="color:var(--success);">${st.exact.length} Modell(e) mit gleicher Leistung</strong> (${serienExakt.map(escapeHtml).join(', ')})${type === 'MULTI-AG' ? ` und ${need} Innengeräte-Anschlüssen` : ''}. Dazu bis zu zwei Stufen kleiner und eine Stufe größer. In Klammern: Preisunterschied zum aktuellen Gerät.`
                                    : `${escapeHtml(brand)} hat kein Modell mit gleicher Leistung wie ${escapeHtml(old?.size || '')}${type === 'MULTI-AG' ? ` bei ${need} Innengeräte-Anschlüssen` : ''} – nächstkleinere und nächstgrößere Stufe:`}
                            </div>
                            <select class="var-pick" data-idx="${i}">
                                ${optionenMitAuswahl}
                                <option value="">— Gerät nicht tauschen (Original behalten) —</option>
                            </select>
                        </div>`;
                    }).join('');
                };
                modal.querySelector('#varBrand').addEventListener('change', renderDevices);
                renderDevices();
            },

            // Neu rendern OHNE Scroll-Sprung (Position wird gemerkt und wiederhergestellt)
            reloadProject(pid) {
                window.__ktmKeepScroll = (document.querySelector('.content-scroll') || contentArea)?.scrollTop ?? null;
                app.navigate('projects', pid);
            },

            // ---------- Materialliste: Sortierung & Gruppierung ----------
            pmSort(key) {
                const V = window.__pmView = window.__pmView || { groupBy: 'raum', sort: '', dir: 1 };
                if (V.sort === key) { V.dir = -V.dir; } else { V.sort = key; V.dir = 1; }
                app.reloadProject(app.currentProjectId);
            },
            pmSetGroup(v) {
                (window.__pmView = window.__pmView || { groupBy: 'raum', sort: '', dir: 1 }).groupBy = v;
                app.reloadProject(app.currentProjectId);
            },

            // ---------- Kategorie verwalten: umbenennen, verschieben, löschen ----------
            // Interne Gewinn-Diagnose: nutzt dieselbe recomputeOffer-Logik wie Liste+PDF.
            // Zeigt: VK vor/nach Rabatt, EK, Arbeitsanteil, Gewinn, Marge – Position für Position.
            async showOfferDiagnosis(offerId) {
                const offer = await db.get('offers', offerId);
                if (!offer) { showToast('Angebot nicht gefunden.', 'error'); return; }
                const materials = await db.getAll('materials');
                const dealerDiscounts = (typeof getDealerDiscounts === 'function') ? await getDealerDiscounts() : {};

                const isLabor = (it) => { const c = (it.category || '').toLowerCase(); const n = (it.name || '').toLowerCase(); return c.includes('arbeit') || c.includes('anfahrt') || c.includes('montage') || c.includes('lohn') || n.includes('arbeitsleistung') || n.includes('montage') || n.includes('anfahrt') || n.includes('arbeitsstunde'); };
                // Zentrale Funktion (01-core-db-sync.js) statt eigener Kopie.
                const ekPerSalesUnit = (m) => window.ekPerSalesUnit(m, dealerDiscounts);

                // Zentrale Preisberechnung – identisch zu PDF und Angebotsliste (offerProfit in 03-pages.js)
                const R = (typeof recomputeOffer === 'function') ? recomputeOffer(offer) : null;
                const salesGross     = R ? R.gross          : 0;
                const salesNet       = R ? R.net            : 0;
                const globalDisc     = R ? R.globalDiscount : 0;
                const discRate       = R ? R.rate           : 0;
                const salesAfter     = R ? R.netAfter       : salesNet;
                // Der vereinbarte Preis ist das, was der KUNDE ZAHLT - also brutto.
                // Fuer den Gewinn muss er auf netto heruntergerechnet werden, sonst
                // steht Brutto-Erloes gegen Netto-Einkauf und der Gewinn ist um die
                // Umsatzsteuer zu hoch. Das Verhaeltnis netto/brutto kommt aus der
                // Angebotsberechnung, damit die Mischung Material/Arbeit stimmt.
                // Dieselbe Funktion wie die Angebotsliste - beide koennen nicht mehr
                // auseinanderlaufen.
                const C = (typeof offerProfitCore === 'function') ? offerProfitCore(offer, materials, dealerDiscounts) : null;
                const salesEffective = C ? C.salesEffective : salesAfter;
                const kundeZahlt     = C ? C.kundeZahlt     : (R ? R.total : 0);

                const positions = (offer.positions || []).filter(it => it && (Number(it.quantity) || 0) > 0);
                // Getrennt fuehren: was tatsaechlich eingekauft wurde und was nur
                // aus dem Rabatt vorkalkuliert ist. Kalkuliertes Material darf nicht
                // als tatsaechlicher Einkauf in den Gewinn einfliessen.
                let ekIst = 0, ekKalk = 0, laborSales = 0, missing = 0, kalkPos = 0;
                // Positionen ohne Einkaufspreis sammeln, um sie oben sichtbar zu machen
                const fehlendeEk = [];
                const rows = positions.map((it, idx) => {
                    const qty = Number(it.quantity) || 0;
                    const disc = Number(it.discount) || 0;
                    // WICHTIG: it.price ist ein Endpreis inkl. USt. Fuer den Gewinn muss
                    // der NETTO-Verkaufserloes gegen den Netto-EK gestellt werden -
                    // sonst wird die Umsatzsteuer als Gewinn ausgewiesen.
                    const unitNet = (typeof posVatRate === 'function' && it.priceIncludesVat)
                        ? (Number(it.price) || 0) / (1 + posVatRate(it, offer))
                        : (Number(it.price) || 0);
                    const lineSales = unitNet * qty * (1 - disc / 100);
                    const labor = isLabor(it);
                    let cost = 0, known = true, ekUnit = 0, note = '', m = null, quelle = 'keiner';
                    // Aufschluesselung je Einheit: Listenpreis netto -> Rabatt -> EK netto
                    // -> EK brutto, und der Verkaufspreis brutto aus der Position.
                    let EKI = { listenpreis: 0, rabatt: null, anteil: null, ekNetto: 0, quelle: 'keiner' };
                    const vkBruttoUnit = it.priceIncludesVat ? (Number(it.price) || 0) : unitNet * (1 + MAT_VAT);
                    if (labor) {
                        laborSales += lineSales;
                        note = 'Arbeit (kein Materialeinkauf)';
                    } else {
                        m=materials.find(mm=>it.materialId!=null&&String(mm.id)===String(it.materialId));
                        const ek=ekForOfferPosition(it,m,dealerDiscounts);
                        known=ek.known;ekUnit=ek.ek;quelle=ek.quelle;
                        if(known){
                            cost=ekUnit*qty;
                            note=quelle==='ist'?'gespeicherter EK':'kalkuliert aus Rabatt';
                        }else note=m?'⚠️ kein EK für diese Einheit hinterlegt':'⚠️ kein verknüpfter Katalogartikel';
                        if(m){
                            const price=ktmCatalogPrice(m,dealerDiscounts,0,it.unit||'');
                            const list=price.listNet??0;
                            EKI={listenpreis:list,rabatt:known&&list>0?Math.round((1-ekUnit/list)*1000)/10:null,
                                anteil:known&&list>0?Math.round(ekUnit/list*1000)/10:null,ekNetto:ekUnit,quelle};
                        }
                        if (!known) missing++;
                    }
                    if (quelle === 'ist') ekIst += cost;
                    else if (quelle === 'kalk') { ekKalk += cost; kalkPos++; }
                    const lineProfit = lineSales - cost;
                    // EK direkt hier bearbeitbar (statt erst zum Material navigieren zu
                    // müssen) - besonders bei "fehlt" der schnellste Weg, den Gewinn
                    // sofort korrekt zu sehen. Eingabe ist EK je verkaufter Einheit
                    // (z.B. €/m bei Rollenware); wird beim Speichern zurück auf den
                    // Material-Einkaufspreis (ggf. × Gebindelänge) umgerechnet.
                    // Arbeitszeilen haben bewusst kein EK-Feld. Frueher stand dort nur ein
                    // '—' - unverstaendlich, wenn ein Materialartikel faelschlich in der
                    // Kategorie Arbeitsleistung liegt. Jetzt mit Grund und Korrekturweg.
                    const ekCell = labor
                        ? `<div class="diag-labor"><span>Arbeitsleistung</span>${m ? '<em>Preis/Kategorie ändern ›</em>' : ''}</div>`
                        : (m
                        ? `<div class="diag-ek-edit">
                             <input type="number" step="0.01" min="0" class="diag-ek-input" data-idx="${idx}" data-mat="${escapeHtml(String(m.id))}" data-unit="${escapeHtml(it.unit || m.unit || 'Stk')}" value="${known ? (Math.round(ekUnit * 100) / 100) : ''}" placeholder="EK/${escapeHtml(it.unit || m.unit || 'Stk')}">
                             <button type="button" class="btn btn-sm btn-primary diag-ek-save" data-idx="${idx}" data-mat="${escapeHtml(String(m.id))}" data-unit="${escapeHtml(it.unit || m.unit || 'Stk')}" title="Einkaufspreis speichern">✓</button>${EKI.quelle === 'ist' ? `<button type="button" class="btn btn-sm diag-ek-clear" data-mat="${escapeHtml(String(m.id))}" title="Gespeicherten EK löschen – dann gilt wieder der Händlerrabatt">↺</button>` : ''}
                           </div>`
                        : '<span style="color:var(--danger);font-weight:600;text-decoration:underline;">fehlt</span>');
                    // Bei fehlendem EK ist die ganze Zeile klickbar: öffnet direkt das
                    // passende Material (fokussiert im Einkaufspreis-Feld) bzw. bietet an,
                    // ein neues Material anzulegen, wenn keins verknüpft ist.
                    const missingRow = !known && !labor;
                    if (missingRow) fehlendeEk.push({
                        idx, name: it.name || '(ohne Namen)', hatMaterial: !!m,
                        menge: qty, einheit: it.unit || (m && m.unit) || 'Stk',
                        matId: m ? String(m.id) : ''
                    });
                    // Arbeitszeile MIT verknuepftem Material: ganze Zeile klickbar, oeffnet
                    // direkt die Materialbearbeitung (Kategorie + Preis zusammen aendern -
                    // Kleinmaterial in der Kategorie "Arbeitsleistung" hat sonst kein EK-Feld).
                    const laborMatRow = labor && !!m;
                    return `<tr class="${missingRow ? 'diag-missing diag-row-clickable' : (laborMatRow ? 'diag-row-clickable' : '')}" ${missingRow ? `data-idx="${idx}" title="Klicken, um den Einkaufspreis am Material einzutragen"` : (laborMatRow ? `data-labormat="${escapeHtml(String(m.id))}" title="Klicken, um Kategorie oder Preis zu ändern"` : '')}>
                        <td>${escapeHtml(it.name || '(ohne Namen)')}
                            <div style="font-size:11px;color:var(--text-muted);">${qty} ${escapeHtml(it.unit || 'Stk')}${disc > 0 ? ` · −${disc}%` : ''}${note ? ` · ${note}` : ''}</div>
                            ${!labor && m ? `<div class="diag-kalk">
                                <span>Liste netto</span><b>${formatCurrency(EKI.listenpreis)}</b>
                                <span>Rabatt</span><b>${EKI.rabatt != null ? EKI.rabatt + ' %' : '–'}</b>
                                <span>EK netto</span><b>${EKI.ekNetto > 0 ? formatCurrency(EKI.ekNetto) : '–'}</b>
                                <span>EK brutto</span><b>${EKI.ekNetto > 0 ? formatCurrency(EKI.ekNetto * EK_VAT) : '–'}</b>
                                <span>VK brutto</span><b>${formatCurrency(vkBruttoUnit)}</b>
                            </div>` : ''}
                        </td>
                        <td style="text-align:right;">${formatCurrency(lineSales)}</td>
                        <td style="text-align:right;">${ekCell}</td>
                        <td style="text-align:right;font-weight:600;color:${lineProfit >= 0 ? 'var(--success)' : 'var(--danger)'};">${known || labor ? formatCurrency(lineProfit) : '?'}</td>
                    </tr>`;
                }).join('');

                // Gewinn = Verkaufserloes netto − TATSAECHLICHER EK netto − tatsaechliche
                // sonstige Kosten. Kalkulierter EK bleibt aussen vor (Vorkalkulation).
                const sonstige = C ? C.sonstige : (Number(offer.otherCosts) || 0);
                // Der Gewinn muss den GESAMTEN Materialeinsatz gegenrechnen: den
                // tatsaechlichen EK, wo eine Lieferantenrechnung hinterlegt ist, und
                // sonst den aus dem Haendlerrabatt kalkulierten. Wuerde man nur den
                // tatsaechlichen abziehen, waere jedes Material ohne EK gratis - das
                // ergab Margen von 90 % und mehr.
                // Zahlen kommen aus offerProfitCore; die Zeilenschleife oben dient nur
                // noch der Darstellung.
                if (C) { ekIst = C.ekIst; ekKalk = C.ekKalk; kalkPos = C.kalkPos; }
                // EINE Quelle fuer alles: die Liste der fehlenden Einkaufspreise wird aus
                // C.lines (offerProfitCore) aufgebaut - derselben Rechnung, aus der auch
                // die Angebotsliste ihr "x mal EK fehlt" nimmt. Vorher zaehlte die
                // Diagnose ueber ihre eigene Zeilenschleife (rohe offer.positions),
                // waehrend die Angebotsliste ueber die zusammengefuehrten Positionen
                // zaehlte - dadurch stand in der Liste "1 x EK fehlt", in der geoeffneten
                // Diagnose aber gar kein Hinweis (oder umgekehrt).
                if (C) {
                    fehlendeEk.length = 0;
                    C.lines.forEach((l, i) => {
                        if (l.known || l.labor) return;
                        const mm = materials.find(x => String(x.id) === String(l.it.materialId));
                        fehlendeEk.push({
                            idx: `c${i}`,
                            name: l.it.name || '(ohne Namen)',
                            hatMaterial: !!mm,
                            menge: l.qty,
                            einheit: l.it.unit || (mm && mm.unit) || 'Stk',
                            matId: mm ? String(mm.id) : ''
                        });
                    });
                }
                missing = fehlendeEk.length;
                const materialCost = C ? C.materialCost : (ekIst + ekKalk);
                const profit       = C ? C.profit       : (salesEffective - materialCost - sonstige);
                const margin       = C ? C.margin       : (salesEffective > 0 ? (profit / salesEffective) * 100 : 0);
                const profitNurIst = C ? C.profitNurIst : (salesEffective - ekIst - sonstige);
                // Brutto-Differenz echt rechnen statt "profit * 1,2": der Verkauf kann
                // Arbeitsleistung mit abweichendem (oder ganz ohne) Steuersatz enthalten,
                // der Einkauf laeuft dagegen immer mit 20 %.
                const vkBrutto = C ? C.kundeZahlt : (salesEffective * 1.2);
                const ekBrutto = (materialCost + sonstige) * (typeof EK_VAT === 'number' ? EK_VAT : 1.2);
                const bruttoDifferenz = vkBrutto - ekBrutto;
                const marginNurIst = C ? C.marginNurIst : (salesEffective > 0 ? (profitNurIst / salesEffective) * 100 : 0);
                const complete = missing === 0;

                const diagModal = showModal(`🔒 Gewinn-Diagnose – ${escapeHtml(offer.offerNumber || 'Angebot')}`, `
                    ${!complete ? `<div class="diag-warn">⚠️ Bei ${missing} Position${missing > 1 ? 'en' : ''} fehlt der Einkaufspreis – deshalb ist der Gewinn zu hoch angezeigt. Direkt hier darunter eintragen, dann stimmt die Marge sofort.</div>` : ''}
                    ${fehlendeEk.length ? `
                        <div class="diag-fehlt">
                            <div class="diag-fehlt-titel">${fehlendeEk.length} Position${fehlendeEk.length > 1 ? 'en' : ''} ohne Einkaufspreis – nicht im Gewinn enthalten</div>
                            ${fehlendeEk.map((f, n) => `<div class="diag-fehlt-zeile">
                                <div class="diag-fehlt-info">
                                    <span class="diag-fehlt-nr">${n + 1}.</span>
                                    <span class="diag-fehlt-name">${escapeHtml(f.name)}</span>
                                    <span class="diag-fehlt-menge">Menge: ${f.menge} ${escapeHtml(f.einheit)}</span>
                                </div>
                                ${f.hatMaterial ? `<div class="diag-fehlt-eingabe">
                                    <input type="number" step="0.01" min="0" class="diag-fehlt-input" data-idx="${f.idx}" data-mat="${escapeHtml(f.matId)}" placeholder="EK netto je ${escapeHtml(f.einheit)}">
                                    <button type="button" class="btn btn-sm btn-primary diag-fehlt-save" data-idx="${f.idx}" data-mat="${escapeHtml(f.matId)}">✓</button>
                                </div>` : `<button type="button" class="diag-fehlt-btn" data-fix="${f.idx}"><em>Material fehlt – anlegen</em></button>`}
                            </div>`).join('')}
                        </div>` : ''}
                    ${(offer.positions || []).some(p => p.materialId && materials.find(mm => String(mm.id) === String(p.materialId) && Number(mm.purchasePrice) > 0)) ? `
                        <div class="diag-hinweis">
                            Bei einigen Positionen ist ein <strong>fester Einkaufspreis</strong> gespeichert. Der hat Vorrang vor dem Händlerrabatt – deshalb steht dort „Rabatt 0 %“.
                            <button type="button" id="diagClearAll">Alle zurücksetzen und Händlerrabatt verwenden</button>
                        </div>` : ''}
                    <div class="diag-kurz">
                        <div><span>Kunde zahlt</span><b>${formatCurrency(kundeZahlt)}</b><small>netto ${formatCurrency(salesEffective)}</small></div>
                        <div><span>Mein Einkauf</span><b>${formatCurrency(materialCost * EK_VAT)}</b><small>${formatCurrency(materialCost)} + USt.${ekKalk > 0 ? ` · davon ${formatCurrency(ekKalk)} kalkuliert` : ''}</small></div>
                        <div class="diag-kurz--gewinn"><span>Bleibt mir</span><b>${formatCurrency(profit)}</b><small>${margin.toFixed(1)} % Marge</small></div>
                    </div>
                    <div class="diag-summary">
                        <div class="diag-row"><span>Verkaufspreis (vor Rabatt)</span><strong>${formatCurrency(salesGross)}</strong></div>
                        ${salesNet < salesGross ? `<div class="diag-row"><span>− Positionsrabatte</span><strong>−${formatCurrency(salesGross - salesNet)}</strong></div>` : ''}
                        ${globalDisc > 0 ? `<div class="diag-row"><span>− Gesamt-Rabatt (${(discRate * 100).toFixed(1)} %)</span><strong>−${formatCurrency(globalDisc)}</strong></div>` : ''}
                        <div class="diag-row" style="border-top:1px solid var(--border);padding-top:6px;margin-top:4px;"><span>Verkaufspreis nach Rabatt</span><strong>${formatCurrency(salesAfter)}</strong></div>
                        ${offer.agreedPrice != null && offer.agreedPrice !== '' ? `<div class="diag-row"><span>Vereinbarter Preis</span><strong>${formatCurrency(salesEffective)}</strong></div>` : ''}
                        <div class="diag-row"><span>− Materialeinkauf <strong style="color:var(--success);">belegt</strong></span><strong>${formatCurrency(ekIst)}</strong></div>
                        ${ekKalk > 0 ? `<div class="diag-row"><span>− Materialeinkauf <em>kalkuliert</em> (${kalkPos} Position${kalkPos > 1 ? 'en' : ''} aus Händlerrabatt)</span><strong>${formatCurrency(ekKalk)}</strong></div>` : ''}
                        <div class="diag-row"><span>− Arbeitskosten</span><strong>0,00 € <span style="font-weight:400;color:var(--text-muted);font-size:11px;">(Arbeit ist Ertrag)</span></strong></div>
                        <div class="diag-row"><span>− Sonstige Kosten (tatsächlich)</span><strong>${formatCurrency(sonstige)}</strong></div>
                        <div class="diag-row diag-total"><span>= Gewinn</span><strong style="color:${profit >= 0 ? 'var(--success)' : 'var(--danger)'};">${formatCurrency(profit)}</strong></div>
                        <div class="diag-row" style="font-size:12px;color:var(--text-muted);"><span>Marge (tatsächlich)</span><strong style="font-weight:600;">${margin.toFixed(1)} %</strong></div>
                        <div class="diag-row" style="font-size:12px;color:var(--text-muted);"><span>Brutto-Differenz (VK brutto − EK brutto)</span><strong style="font-weight:600;">${formatCurrency(bruttoDifferenz)}</strong></div>
                        <div style="font-size:11px;color:var(--text-muted);line-height:1.45;margin-top:6px;">Die Brutto-Differenz ist um die Umsatzsteuer höher als der Gewinn. Die 20 % aus dem Verkauf führst du ab, die 20 % aus dem Einkauf bekommst du als Vorsteuer zurück – beides hebt sich auf. Was dir bleibt, ist der Gewinn netto.</div>
                        ${ekKalk > 0 ? `<div class="diag-row" style="font-size:12px;color:var(--text-muted);"><span>Nur mit belegten Einkäufen (Rest als Ertrag)</span><strong style="font-weight:600;">${formatCurrency(profitNurIst)} · ${marginNurIst.toFixed(1)} %</strong></div>` : ''}
                        <div class="diag-row"><span>Gewinnmarge</span><strong class="${complete ? (margin < 10 ? 'mg-red' : margin < 20 ? 'mg-yellow' : 'mg-green') : 'mg-yellow'}" style="padding:2px 8px;border-radius:12px;">${margin.toFixed(1)} %</strong></div>
                        <div class="diag-row" style="font-size:11.5px;color:var(--text-muted);"><span>davon Arbeitsanteil (Verkauf)</span><span>${formatCurrency(laborSales)}</span></div>
                    </div>
                    <div class="diag-detail-title">Positionen im Detail <span style="font-weight:400;color:var(--text-muted);font-size:11.5px;">– EK direkt eintragen &amp; mit ✓ speichern, oder auf eine „fehlt"-Zeile klicken für die volle Materialbearbeitung</span></div>
                    <div class="table-container"><table class="diag-table">
                        <thead><tr><th>Position</th><th style="text-align:right;">VK netto<div style="font-weight:400;font-size:10px;color:var(--text-muted);">Zeile, ohne USt.</div></th><th style="text-align:right;">EK netto<div style="font-weight:400;font-size:10px;color:var(--text-muted);">je Einheit</div></th><th style="text-align:right;">Gewinn</th></tr></thead>
                        <tbody>${rows||'<tr><td colspan="4" style="text-align:center;color:var(--text-muted);padding:14px;">Keine Positionen.</td></tr>'}</tbody>
                    </table></div>
                    <div style="font-size:11.5px;color:var(--text-muted);margin-top:10px;">Nur für dich sichtbar – erscheint nie im Kundenangebot oder PDF.</div>
                `, null, null, { wide: true });

                // Einkaufspreis inline speichern: EK je verkaufter Einheit -> zurück auf
                // den Material-Einkaufspreis umrechnen (bei Rolle/Bund/Stange × Gebindelänge)
                // und die Diagnose danach mit den neuen Zahlen neu aufbauen.
                diagModal.querySelectorAll('.diag-ek-save').forEach(btn => {
                    btn.addEventListener('click', async () => {
                        const matId = btn.dataset.mat;
                        const input = diagModal.querySelector(`.diag-ek-input[data-idx="${btn.dataset.idx}"]`);
                        const val = parseFloat(String(input.value).replace(',', '.'));
                        if (!(val >= 0)) { showToast('Bitte einen gültigen Einkaufspreis eingeben.', 'info'); return; }
                        const mat = await db.get('materials', matId);
                        if (!mat) { showToast('Material nicht gefunden.', 'error'); return; }
                        const bl = Number(mat.bundleLength) || 0;
                        const isPack = ['Rolle', 'Bund', 'Stange'].includes(mat.unit || '') && bl > 0;
                        const ekStamm = isPack ? Math.round(val * bl * 100) / 100 : val;

                        // 1. In den Materialstamm - und zwar in ALLE Datensaetze mit
                        //    gleichem (normalisiertem) Namen. Durch frueher entstandene
                        //    Duplikate zeigten verschiedene Angebote auf verschiedene
                        //    Datensaetze desselben Artikels; der EK galt dann nur fuer
                        //    einen davon und fehlte im naechsten Angebot wieder.
                        const norm = (v) => String(v || '').toLowerCase()
                            .replace(/[äöüß]/g, c => ({ 'ä':'ae','ö':'oe','ü':'ue','ß':'ss' }[c]))
                            .replace(/[^a-z0-9]/g, '');
                        const ziel = norm(mat.name);
                        const alleMats = await db.getAll('materials');
                        let nMat = 0;
                        for (const mm of alleMats) {
                            if (norm(mm.name) !== ziel) continue;
                            const bl2 = Number(mm.bundleLength) || 0;
                            const isPack2 = ['Rolle', 'Bund', 'Stange'].includes(mm.unit || '') && bl2 > 0;
                            await db.put('materials', { ...mm, purchasePrice: isPack2 ? Math.round(val * bl2 * 100) / 100 : val });
                            nMat++;
                        }

                        // 2. Snapshot in DIESES Angebot: der EK bleibt hier fest, auch wenn
                        //    der Materialstamm spaeter geaendert wird (historische Angebote
                        //    duerfen sich nicht rueckwirkend veraendern).
                        const off = await db.get('offers', offerId);
                        if (off) {
                            let nPos = 0;
                            for (const pp of (off.positions || [])) {
                                if (String(pp.materialId) === String(matId) || norm(pp.name) === ziel) {
                                    pp.purchasePriceNet = val; nPos++;
                                }
                            }
                            if (nPos) await db.put('offers', off);
                        }
                        showToast(`Einkaufspreis für „${mat.name}" gespeichert${nMat > 1 ? ` (${nMat} Datensätze)` : ''} – gilt auch für neue Angebote.`, 'success');
                        diagModal.remove();
                        app.showOfferDiagnosis(offerId);
                    });
                });

                // Gespeicherten EK loeschen: danach greift wieder der Haendlerrabatt.
                diagModal.querySelectorAll('.diag-ek-clear').forEach(btn => {
                    btn.addEventListener('click', async (e) => {
                        e.stopPropagation();
                        const mat = await db.get('materials', btn.dataset.mat);
                        if (!mat) return;
                        await db.put('materials', { ...mat, purchasePrice: 0 });
                        showToast(`EK bei „${mat.name}" gelöscht – es gilt wieder der Händlerrabatt.`, 'success');
                        diagModal.remove();
                        app.showOfferDiagnosis(offerId);
                    });
                });

                // Alle gespeicherten EK dieses Angebots zuruecksetzen
                diagModal.querySelector('#diagClearAll')?.addEventListener('click', async () => {
                    const ids = [...new Set((offer.positions || []).map(p => p.materialId).filter(Boolean))];
                    let n = 0;
                    for (const id of ids) {
                        const mat = await db.get('materials', id);
                        if (mat && Number(mat.purchasePrice) > 0) { await db.put('materials', { ...mat, purchasePrice: 0 }); n++; }
                    }
                    showToast(n ? `${n} gespeicherte Einkaufspreise gelöscht.` : 'Keine gespeicherten Einkaufspreise gefunden.', 'success');
                    diagModal.remove();
                    app.showOfferDiagnosis(offerId);
                });

                // Ganze Zeile klickbar (bei fehlendem EK): öffnet die volle
                // Material-Bearbeitung statt nur des schnellen Inline-Felds - u.a. wenn
                // noch mehr als der EK gepflegt werden muss, oder das Material im Katalog
                // fehlt (dann Rückfrage zum Neuanlegen + automatische Verknüpfung).
                diagModal.querySelectorAll('tr[data-labormat]').forEach(tr => {
                    tr.addEventListener('click', () => {
                        diagModal.remove();
                        app.openMaterialModal(tr.dataset.labormat, {
                            skipNavigate: true,
                            onSaved: () => app.showOfferDiagnosis(offerId)
                        });
                    });
                });
                // Direkteingabe in der Liste der fehlenden Einkaufspreise: speichert in
                // ALLE gleichnamigen Materialdatensaetze (Duplikate) UND als Snapshot in
                // dieses Angebot - danach ist der EK auch in kuenftigen Angeboten da.
                const speichereEk = async (matId, idx, val) => {
                    const mat = await db.get('materials', matId);
                    if (!mat) { showToast('Material nicht gefunden.', 'error'); return false; }
                    const norm = (v) => String(v || '').toLowerCase()
                        .replace(/[äöüß]/g, c => ({ 'ä':'ae','ö':'oe','ü':'ue','ß':'ss' }[c]))
                        .replace(/[^a-z0-9]/g, '');
                    const ziel = norm(mat.name);
                    let nMat = 0;
                    for (const mm of await db.getAll('materials')) {
                        if (norm(mm.name) !== ziel) continue;
                        const bl = Number(mm.bundleLength) || 0;
                        const isPack = ['Rolle', 'Bund', 'Stange'].includes(mm.unit || '') && bl > 0;
                        await db.put('materials', { ...mm, purchasePrice: isPack ? Math.round(val * bl * 100) / 100 : val });
                        nMat++;
                    }
                    const off = await db.get('offers', offerId);
                    if (off) {
                        let n = 0;
                        for (const pp of (off.positions || [])) {
                            if (String(pp.materialId) === String(matId) || norm(pp.name) === ziel) { pp.purchasePriceNet = val; n++; }
                        }
                        if (n) await db.put('offers', off);
                    }
                    showToast(`Einkaufspreis für „${mat.name}" gespeichert${nMat > 1 ? ` (${nMat} Datensätze)` : ''} – gilt ab jetzt auch für neue Angebote.`, 'success');
                    return true;
                };
                diagModal.querySelectorAll('.diag-fehlt-save').forEach(b => {
                    b.addEventListener('click', async () => {
                        const inp = diagModal.querySelector(`.diag-fehlt-input[data-idx="${b.dataset.idx}"]`);
                        const val = parseFloat(String(inp.value).replace(',', '.'));
                        if (!(val >= 0)) { showToast('Bitte einen gültigen Einkaufspreis eingeben.', 'info'); inp.focus(); return; }
                        if (await speichereEk(b.dataset.mat, b.dataset.idx, val)) {
                            diagModal.remove();
                            app.showOfferDiagnosis(offerId);
                        }
                    });
                });
                // Enter im Feld = speichern
                diagModal.querySelectorAll('.diag-fehlt-input').forEach(inp => {
                    inp.addEventListener('keydown', (e) => {
                        if (e.key !== 'Enter') return;
                        e.preventDefault();
                        diagModal.querySelector(`.diag-fehlt-save[data-idx="${inp.dataset.idx}"]`)?.click();
                    });
                });

                diagModal.querySelectorAll('.diag-fehlt-btn[data-fix]').forEach(b => {
                    b.addEventListener('click', () => {
                        app.fixMissingEkFromDiagnosis(offerId, parseInt(b.dataset.fix, 10), diagModal);
                    });
                });
                diagModal.querySelectorAll('tr.diag-row-clickable[data-idx]').forEach(tr => {
                    tr.addEventListener('click', (e) => {
                        if (e.target.closest('.diag-ek-edit')) return; // Inline-Feld/Button hat Vorrang
                        app.fixMissingEkFromDiagnosis(offerId, parseInt(tr.dataset.idx, 10), diagModal);
                    });
                });
            },

            // Öffnet aus der Gewinn-Diagnose heraus direkt das verknüpfte Material
            // (fokussiert im Einkaufspreis-Feld) bzw. bietet an, ein fehlendes Material
            // neu anzulegen und automatisch mit der Angebotsposition zu verknüpfen.
            // Nach dem Speichern baut sich die Diagnose automatisch neu auf.
            async fixMissingEkFromDiagnosis(offerId, idx, diagModal) {
                const offer = await db.get('offers', offerId);
                if (!offer) { showToast('Angebot nicht gefunden.', 'error'); return; }
                const it = (offer.positions || [])[idx];
                if (!it) return;
                const materials = await db.getAll('materials');
                const m = materials.find(mm => String(mm.id) === String(it.materialId));
                const afterSave = async () => { diagModal?.remove(); app.showOfferDiagnosis(offerId); };

                if (m) {
                    app.openMaterialModal(m.id, { focusField: 'matPurchasePrice', skipNavigate: true, onSaved: afterSave });
                    return;
                }
                const wantsCreate = await showConfirm(
                    `Material „${escapeHtml(it.name || 'Position')}" wurde im Katalog nicht gefunden. Jetzt anlegen?`,
                    { title: 'Material nicht gefunden', okText: 'Jetzt anlegen', danger: false }
                );
                if (!wantsCreate) return;
                app.openMaterialModal(null, {
                    prefill: {
                        name: it.name || '', manufacturer: it.manufacturer || '', articleNumber: it.articleNumber || '',
                        category: it.category || '', unit: it.unit || 'Stk',
                        sellingPrice: Math.round(((typeof matNetto === 'function')
                            ? matNetto({ sellingPrice: Number(it.price) || 0 })
                            : (Number(it.price) || 0) / 1.2) * 100) / 100,
                        description: it.description || ''
                    },
                    focusField: 'matPurchasePrice',
                    skipNavigate: true,
                    onSaved: async (newId) => {
                        // Neues Material automatisch mit dieser Angebotsposition verknüpfen
                        it.materialId = newId;
                        await db.put('offers', offer);
                        await afterSave();
                    }
                });
            },

            // Kategorien aller Materialien automatisch auf neue Struktur migrieren
            async migrateMaterialCategories() {
                const mats = await db.getAll('materials');
                const changes = mats.map(m => {
                    const neu = (typeof autoCategory === 'function') ? autoCategory(m) : m.category;
                    return { m, old: m.category || '(leer)', neu, changed: neu !== (m.category || '') };
                }).filter(c => c.changed);

                if (changes.length === 0) {
                    showToast('Alle Materialien sind bereits korrekt zugeordnet. ✅', 'success');
                    return;
                }

                // Vorschau gruppiert nach neuer Kategorie
                const byNew = {};
                changes.forEach(c => { (byNew[c.neu] = byNew[c.neu] || []).push(c); });
                const previewRows = Object.entries(byNew).sort(([a],[b])=>a.localeCompare(b,'de')).map(([neu, items]) =>
                    `<div style="margin-bottom:10px;">
                        <div style="font-weight:700;color:var(--accent);margin-bottom:4px;">📁 ${escapeHtml(neu)} (${items.length})</div>
                        ${items.slice(0,5).map(c=>`<div style="font-size:12px;padding:2px 0;display:flex;gap:8px;"><span style="color:var(--text-muted);width:160px;flex-shrink:0;">${escapeHtml(c.old)}</span><span>→</span><span>${escapeHtml(c.m.name||'').slice(0,40)}</span></div>`).join('')}
                        ${items.length > 5 ? `<div style="font-size:11px;color:var(--text-muted);padding:2px 0;">... und ${items.length-5} weitere</div>` : ''}
                    </div>`
                ).join('');

                showModal('🗂️ Materialien neu zuordnen', `
                    <div style="font-size:13.5px;margin-bottom:14px;">
                        <strong>${changes.length} von ${mats.length}</strong> Materialien werden in neue Kategorien verschoben:
                    </div>
                    <div style="max-height:360px;overflow-y:auto;border:1px solid var(--border);border-radius:var(--radius);padding:12px 14px;background:var(--bg-secondary);">
                        ${previewRows}
                    </div>
                    <div style="margin-top:12px;font-size:12.5px;color:var(--text-muted);">
                        Die Migration kann nicht automatisch rückgängig gemacht werden. Backup empfohlen.
                    </div>
                `, async () => {
                    let n = 0;
                    for (const { m, neu } of changes) {
                        await db.put('materials', { ...m, category: neu });
                        n++;
                    }
                    showToast(`✅ ${n} Materialien erfolgreich neu zugeordnet.`, 'success');
                    renderMaterials();
                }, null, { okText: 'Jetzt migrieren' });
            },

            async openCategoryManageModal(cat) {
                const materials = await db.getAll('materials');
                // Präfix-Treffer statt nur exaktem Treffer: erfasst bei einem Ordner MIT
                // Unterordnern auch alle Produkte in dessen Unterordnern (kaskadierend).
                const inCat = materials.filter(m => { const c = m.category || 'Ohne Kategorie'; return c === cat || c.startsWith(cat + '/'); });
                const hasChildren = inCat.some(m => (m.category || '') !== cat);
                const otherCats = [...new Set(materials.map(m => m.category || 'Ohne Kategorie'))].filter(c => c !== cat && !c.startsWith(cat + '/')).sort();
                const known = ['Klimaanlagen', 'Außengeräte', 'Innengeräte', 'Multisplit-Systeme', 'VRF-Systeme', 'Kupferrohr', 'Isolierung', 'Elektromaterial', 'Kabel', 'Kondensat', 'Befestigung', 'Montagematerial', 'Werkzeug', 'Kältemittel', 'Arbeitszeit', 'Ersatzteile', 'Steuerungen', 'Zubehör'];
                const targets = [...new Set([...otherCats, ...known.filter(k => k !== cat)])];
                const cascadeHint = hasChildren ? ` (inkl. Unterordner)` : '';

                const modal = showModal(
                    `Ordner verwalten – ${escapeHtml(cat)}`,
                    `
                        <div class="form-card">
                            <div class="form-card-title">✏️ Umbenennen</div>
                            <div style="font-size:12.5px;color:var(--text-muted);margin-bottom:10px;">Alle ${inCat.length} Produkte${cascadeHint} erhalten den neuen Pfad. Unterordner bleiben als Unterordner erhalten.</div>
                            <div class="form-group"><label>Neuer Name</label><input type="text" id="catNewName" value="${escapeHtml(cat)}" list="dl_catNames"><datalist id="dl_catNames">${known.map(k => `<option value="${escapeHtml(k)}">`).join('')}</datalist></div>
                            <button class="btn btn-primary btn-sm" id="catRenameBtn">Umbenennen</button>
                        </div>
                        <div class="form-card">
                            <div class="form-card-title">📁 Unterordner anlegen</div>
                            <div style="font-size:12.5px;color:var(--text-muted);margin-bottom:10px;">Verschiebt ausgewählte Produkte dieses Ordners in einen neuen Unterordner „${escapeHtml(cat)}/...".</div>
                            <div class="form-group"><label>Name des Unterordners</label><input type="text" id="catSubName" placeholder="z. B. Kabel"></div>
                            <div style="font-size:11.5px;color:var(--text-muted);margin-bottom:8px;">Tipp: Du kannst auch beim Anlegen/Bearbeiten eines Materials direkt "${escapeHtml(cat)}/Neuer Unterordner" als Kategorie eintippen.</div>
                            <button class="btn btn-outline btn-sm" id="catSubBtn">Alle ${inCat.filter(m => (m.category || '') === cat).length} direkten Produkte in Unterordner verschieben</button>
                        </div>
                        <div class="form-card">
                            <div class="form-card-title">📦 Alle Produkte verschieben</div>
                            <div style="font-size:12.5px;color:var(--text-muted);margin-bottom:10px;">Falsch einsortiert? Verschiebe alle ${inCat.length} Produkte${cascadeHint} in eine andere Kategorie – dieser Ordner verschwindet danach.</div>
                            <div class="form-group"><label>Ziel-Kategorie</label>
                                <input type="text" id="catMoveTarget" list="dl_catTargets" placeholder="Bestehende wählen oder neue eintippen...">
                                <datalist id="dl_catTargets">${targets.map(t => `<option value="${escapeHtml(t)}">`).join('')}</datalist>
                            </div>
                            <button class="btn btn-outline btn-sm" id="catMoveBtn">Alle verschieben</button>
                        </div>
                        <div class="form-card" style="border-color:var(--danger);">
                            <div class="form-card-title">🗑 Ordner löschen</div>
                            <div style="font-size:12.5px;color:var(--text-muted);margin-bottom:10px;">Die ${inCat.length} Produkte${cascadeHint} werden dabei NICHT gelöscht, sondern nach „Zubehör" verschoben. Zum Löschen einzelner Produkte: Produkt öffnen → Löschen, oder Mehrfachauswahl nutzen.</div>
                            <button class="btn btn-danger btn-sm" id="catDeleteBtn">Ordner auflösen</button>
                        </div>
                    `,
                    null, null, { wide: true }
                );

                // Verschiebt jedes Produkt einzeln unter Beibehaltung des restlichen
                // Pfads: aus "cat" bzw. "cat/Rest" wird "target" bzw. "target/Rest".
                const cascadeMove = async (target, msg) => {
                    for (const m of inCat) {
                        const c = m.category || 'Ohne Kategorie';
                        m.category = c === cat ? target : (target + c.slice(cat.length));
                        await db.put('materials', m);
                    }
                    modal.remove();
                    showToast(msg, 'success');
                    listFilters.materials.cat = ''; listFilters.materials.hersteller = ''; listFilters.materials.serie = ''; listFilters.materials.level = 'cats';
                    renderMaterials();
                };
                // Kategorienamen sind frei eingebbarer Nutzertext - showToast()/showConfirm()
                // setzen ihre Nachricht per innerHTML, also IMMER escapeHtml() auf alles, was
                // in eine Toast-/Bestätigungs-Nachricht eingebaut wird (sonst XSS-Lücke über
                // einen präparierten Kategorienamen).
                modal.querySelector('#catRenameBtn').addEventListener('click', async () => {
                    const name = modal.querySelector('#catNewName').value.trim();
                    if (!name || name === cat) { showToast('Bitte einen neuen Namen eingeben.', 'info'); return; }
                    await cascadeMove(name, `„${escapeHtml(cat)}" heißt jetzt „${escapeHtml(name)}" (${inCat.length} Produkte${cascadeHint} aktualisiert).`);
                });
                modal.querySelector('#catSubBtn').addEventListener('click', async () => {
                    const sub = modal.querySelector('#catSubName').value.trim();
                    if (!sub) { showToast('Bitte einen Namen für den Unterordner eingeben.', 'info'); return; }
                    const direct = inCat.filter(m => (m.category || '') === cat);
                    if (!direct.length) { showToast('Keine direkten Produkte in diesem Ordner zum Verschieben.', 'info'); return; }
                    const target = `${cat}/${sub}`;
                    for (const m of direct) { m.category = target; await db.put('materials', m); }
                    modal.remove();
                    showToast(`Unterordner „${escapeHtml(sub)}" angelegt (${direct.length} Produkt${direct.length !== 1 ? 'e' : ''} verschoben).`, 'success');
                    listFilters.materials.cat = cat; listFilters.materials.level = 'subcats';
                    renderMaterials();
                });
                modal.querySelector('#catMoveBtn').addEventListener('click', async () => {
                    const target = modal.querySelector('#catMoveTarget').value.trim();
                    if (!target) { showToast('Bitte Ziel-Kategorie wählen.', 'info'); return; }
                    if (!(await showConfirm(`Alle ${inCat.length} Produkte${cascadeHint} von „${escapeHtml(cat)}" nach „${escapeHtml(target)}" verschieben?`))) return;
                    await cascadeMove(target, `${inCat.length} Produkte nach „${escapeHtml(target)}" verschoben.`);
                });
                modal.querySelector('#catDeleteBtn').addEventListener('click', async () => {
                    if (!(await showConfirm(`Ordner „${escapeHtml(cat)}" auflösen und alle ${inCat.length} Produkte${cascadeHint} nach „Zubehör" verschieben?`))) return;
                    await cascadeMove('Zubehör', `Ordner „${escapeHtml(cat)}" aufgelöst – ${inCat.length} Produkte liegen jetzt unter „Zubehör".`);
                });
            },

            // ---------- Schnellrechner ----------
            calcSet(i, key, val) {
                const r = CALC_STATE.rooms[i]; if (!r) return;
                r[key] = ['area', 'windows', 'persons'].includes(key) ? (parseFloat(String(val).replace(',', '.')) || 0) : val;
                renderCalc();
            },
            calcDirectSetPrice(pid, field, val) {
                const S = window.__calcState;
                if (!S.directPrices) S.directPrices = {};
                if (!S.directPrices[pid]) S.directPrices[pid] = {};
                S.directPrices[pid][field] = parseFloat(String(val).replace(',','.')) || 0;
                renderCalc();
            },
            calcDirectSetDiscount(pid, field, val) {
                const S = window.__calcState;
                if (!S.directDiscount) S.directDiscount = {};
                if (!S.directDiscount[pid]) S.directDiscount[pid] = {type:'gesamt',gesamtPct:0,igPct:0,agPct:0,matPct:0,montPct:0};
                if (field === 'type') S.directDiscount[pid].type = val;
                else S.directDiscount[pid][field] = parseFloat(String(val).replace(',','.')) || 0;
                renderCalc();
            },
            calcDirectSetVat(pid, field, val) {
                const S = window.__calcState;
                if (!S.directVat) S.directVat = {};
                if (!S.directVat[pid]) S.directVat[pid] = {klima:true, rest:false};
                S.directVat[pid][field] = !!val;
                renderCalc();
            },
            // Serie-weiter Rabatt (gilt für alle Zeilen der Serie)
            calcDirectSetSerieDiscount(sid, count, val) {
                const S = window.__calcState;
                if (!S.directDiscount) S.directDiscount = {};
                const pct = parseFloat(String(val).replace(',','.')) || 0;
                for (let i = 0; i < count; i++) {
                    const rowId = `${sid}_${i}`;
                    if (!S.directDiscount[rowId]) S.directDiscount[rowId] = {};
                    S.directDiscount[rowId].pct = pct;
                }
                renderCalc();
            },
            // Serie-weite MwSt
            calcDirectSetSerieVat(sid, count, val) {
                const S = window.__calcState;
                if (!S.directVat) S.directVat = {};
                for (let i = 0; i < count; i++) {
                    const rowId = `${sid}_${i}`;
                    if (!S.directVat[rowId]) S.directVat[rowId] = {};
                    S.directVat[rowId].on = !!val;
                }
                renderCalc();
            },
            // Direkt-Konfiguration → Projekt + Angebot erstellen
            async calcDirectToOffer(igId, agId, rowId) {
                const ig = await db.get('materials', igId);
                const ag = await db.get('materials', agId);
                if (!ig || !ag) { showToast('Gerät nicht gefunden.', 'error'); return; }
                const D = await calcDirectCompute();
                const mats = await db.getAll('materials');
                const norm = s => String(s||'').toLowerCase();
                // Zubehör-Materialien aus DB suchen
                const findM = (kws) => mats.find(m => kws.some(k => norm(m.name).includes(k) || norm(m.category).includes(k)) && Number(m.sellingPrice) > 0);
                const kupfer = findM(['kupferrohr']);
                const kommu  = findM(['kommunikationskabel','kommunikation']);
                const kond   = findM(['kondensatschlauch','kondensat']);
                const montM  = findM(['montage','arbeitsleistung']);

                // Kein Kundendatensatz auf Verdacht: das Projekt laeuft ohne Kunde und
                // heisst 'Direktanfrage'. Ein Kunde entsteht erst, wenn echte Daten
                // eingetragen werden (Projekt -> Bearbeiten -> Kunde).
                const desc = `${ig.manufacturer||''} ${ig.size||''} kW Single-Split · ${D.len} m Leitung`;
                const pId = await db.add('projects', { title: desc, customerId: null,
                    source: 'Direktanfrage', createdAt: new Date().toISOString() });

                const mkPos = (m, qty, unit, name, price) => ({
                    materialId: m?.id || null, name: name || m?.name || '',
                    manufacturer: m?.manufacturer || '', articleNumber: m?.articleNumber || '',
                    category: m?.category || '', unit: unit, quantity: qty,
                    // Endpreis inkl. 20 %: matBrutto rechnet den Netto-Listenpreis hoch,
                    // priceIncludesVat verhindert einen zweiten Aufschlag im Angebot.
                    price: price || ((typeof matBrutto === 'function') ? matBrutto(m) : (Number(m?.sellingPrice) || 0) * 1.2),
                    priceIncludesVat: true, discount: 0,
                    bauart: m?.bauart || ''
                });

                // Stromkabel, Kabelkanal, Konsole und Kleinmaterial fehlten hier bisher –
                // dieselbe Systematik wie in der Materialliste des Kuehllast-Rechners.
                const strom  = findM(['stromkabel','netzkabel','nym','zuleitung']);
                const kanal  = findM(['kabelkanal','brüstungskanal']);
                const konsol = findM(['konsole','wandhalter','standfuß','halterung']);
                const klein  = findM(['kleinmaterial','dübel','schellen','montagematerial']);

                const positions = [
                    mkPos(ig, 1, 'Stk'),
                    mkPos(ag, 1, 'Stk'),
                    ...(await (async () => {
                        // Zwei Leitungen je Geraet: Fluessig + Gas, Dimension nach Leistung
                        const kw = parseFloat(String(ig.size || '').replace(',', '.')) || 0;
                        const d = this._rohrDim(kw, ig.manufacturer, ig.series);
                        const normS = v => String(v || '').replace(/[\u2033"']/g, '').trim();
                        const rohr = dim => mats.find(m => m.category === 'Kupfer & Rohrsysteme'
                            && normS(m.size) === dim && Number(m.sellingPrice) > 0);
                        const out = [];
                        for (const dim of [d.fluessig, d.gas]) {
                            const m = rohr(dim) || await this.ensureCatalogMaterial({
                                name: `Kupferrohr isoliert ${dim}"`, category: 'Kupfer & Rohrsysteme', unit: 'm',
                                price: dim === '1/4' ? 7.1 : dim === '3/8' ? 8.6 : 11.5
                            });
                            out.push(mkPos(m, D.len, 'm'));
                        }
                        return out;
                    })()),
                    mkPos(kommu  || await this.ensureCatalogMaterial({ name: 'Kommunikationskabel', category: 'Elektroinstallation', unit: 'm', price: D.kommupreis || 2.2 }), D.len, 'm'),
                    mkPos(strom  || await this.ensureCatalogMaterial({ name: 'Stromzuleitung',       category: 'Elektroinstallation', unit: 'm', price: 2.5 }), D.len, 'm'),
                    mkPos(kond   || await this.ensureCatalogMaterial({ name: 'Kondensatschlauch',     category: 'Kondensat',          unit: 'm', price: D.kondpreis || 1.8 }), D.len, 'm'),
                    mkPos(kanal  || await this.ensureCatalogMaterial({ name: 'Kabelkanal',            category: 'Kabelkanäle',        unit: 'm', price: 9 }), D.len, 'm'),
                    mkPos(konsol || await this.ensureCatalogMaterial({ name: 'Wandkonsole / Standfuß Außengerät', category: 'Befestigung & Montage', unit: 'Set', price: 38 }), 1, 'Set'),
                    mkPos(klein  || await this.ensureCatalogMaterial({ name: 'Kleinmaterial (Dübel, Schellen, Dichtband)', category: 'Befestigung & Montage', unit: 'Psch', price: 45 }), 1, 'Psch'),
                ].filter(p => Number(p.quantity) > 0);
                positions.push(...await this._montagePositionen(1, D.len));

                const r = await this.openStuecklisteVorschau(positions, {
                    modalTitel: 'Positionen prüfen',
                    titel: `${ig.manufacturer || ''} ${ig.size || ''} kW Single-Split · ${D.len} m Leitung`
                });
                if (!r) {
                    // Abgebrochen: angelegten Kunden/Projekt-Rumpf wieder entfernen,
                    // damit keine Leichen in der Projektliste stehen.
                    await db.delete('projects', pId).catch(() => {});
                    return;
                }
                // Raum mit den Leitungslaengen anlegen: die Live-Zusammenfassung im Projekt
                // liest Rohr-/Kabel-/Kondensatlaenge aus room.tech, nicht aus den Positionen.
                const rId = await db.add('rooms', {
                    projectId: pId, name: 'Raum 1', length: 5, width: 5, height: 2.5,
                    tech: {
                        pipeLength: D.len, powerCableLength: D.len, commCableLength: D.len,
                        condensateLine: D.len, cableDuct: D.len, coreDrills: 1,
                        devManufacturer: ig.manufacturer || '', devModel: ig.name || '',
                        devCapacity: parseFloat(String(ig.size || '').replace(',', '.')) || null
                    }
                });
                const msg = await this._positionenAnlegen(pId, r, rId);
                showToast(msg, 'success');
                this.navigate('projects', pId);
            },

            calcSetGlobal(key, val) {
                CALC_STATE[key] = (key === 'demolish' || key === 'scaffold' || key === 'showVat') ? !!val
                    : (['distance', 'breakthrough', 'ductLength'].includes(key) ? (parseFloat(String(val).replace(',', '.')) || 0) : val);
                renderCalc();
            },
            calcAddRoom() { CALC_STATE.rooms.push({ area: 25, windows: 2, dir: 'sued', shade: 'normal', persons: 2 }); renderCalc(); },
            calcDelRoom(i) { CALC_STATE.rooms.splice(i, 1); if (!CALC_STATE.rooms.length) CALC_STATE.rooms.push({ area: 25, windows: 2, dir: 'sued', shade: 'normal', persons: 2 }); renderCalc(); },
            calcReset() {
                window.__calcState = { rooms: [{ area: 30, windows: 4, dir: 'sued', shade: 'normal', persons: 2 }], building: 'normal', distance: 5, breakthrough: 1, ductLength: 4, outdoor: 'wand', demolish: false, scaffold: false, brand: '' };
                Object.assign(CALC_STATE, window.__calcState);
                renderCalc();
            },
            async calcCopy() {
                const res = await calcCompute();
                const lines = [
                    res.showVat
                        ? `Richtpreis: ${formatCurrency(res.brutto)} inkl. MwSt. (ca. ${formatCurrency(res.low)}–${formatCurrency(res.high)})`
                        : `Richtpreis: ${formatCurrency(res.net)} netto (zzgl. MwSt.)`,
                    `Empfehlung: ${res.multi ? 'Multi-Split' : 'Single-Split'}, Gesamtlast ${res.sumLoad.toFixed(1).replace('.', ',')} kW`,
                    ...res.rooms.map((x, i) => `Raum ${i + 1}: ${x.load.total.toFixed(1).replace('.', ',')} kW${x.dev ? ' → ' + x.dev.name + ' (' + formatCurrency(x.dev.sellingPrice) + ')' : ''}`),
                    res.showVat
                        ? `Netto ${formatCurrency(res.net)} + USt ${formatCurrency(res.vat)} = ${formatCurrency(res.brutto)}`
                        : `Netto ${formatCurrency(res.net)} (zzgl. MwSt.)`
                ];
                try { await navigator.clipboard.writeText(lines.join('\n')); showToast('Zusammenfassung kopiert.', 'success'); }
                catch (e) { showToast('Kopieren nicht möglich.', 'error'); }
            },
            async calcToOffer() {
                const res = await calcCompute();
                const modal = showModal('Als Projekt übernehmen', `
                    <div style="font-size:13px;color:var(--text-secondary);margin-bottom:12px;">Es wird ein <strong>Kunde</strong> und ein <strong>Projekt</strong> (Status „Besichtigung offen") mit den Rechner-Daten und Räumen angelegt. Nach der Besichtigung ergänzt du vor Ort die genauen Maße, Größen und Fotos – und erstellst dann daraus das Angebot.</div>
                    <div class="form-row">
                        <div class="form-group"><label>Vorname</label><input type="text" id="calcFirst"></div>
                        <div class="form-group"><label>Nachname *</label><input type="text" id="calcLast"></div>
                    </div>
                    <div class="form-group"><label>Telefon</label><input type="text" id="calcPhone"></div>
                    <div class="form-group"><label>Adresse / Baustelle</label><input type="text" id="calcAddr"></div>
                    <label style="display:flex;gap:9px;align-items:flex-start;font-size:13px;margin-top:6px;">
                        <input type="checkbox" id="calcWithList" checked style="margin-top:3px;">
                        <span>Angebot mit kompletter Stückliste anlegen<br>
                            <span style="color:var(--text-muted);font-size:12px;">Geräte, Kältemittelleitung, Kommunikations- und Stromkabel, Kondensat, Kabelkanal, Konsole, Kleinmaterial und Montage – als einzelne Positionen. Mengen aus Leitungslänge und Raumanzahl.</span>
                        </span>
                    </label>
                `, async (overlay) => {
                    const last = overlay.querySelector('#calcLast').value.trim();
                    if (!last) { showToast('Bitte mindestens den Nachnamen angeben.', 'error'); return; }
                    const withList = !!overlay.querySelector('#calcWithList')?.checked;
                    // Kunde anlegen
                    const custId = await db.add('customers', {
                        firstName: overlay.querySelector('#calcFirst').value.trim(),
                        lastName: last, phone: overlay.querySelector('#calcPhone').value.trim(),
                        street: overlay.querySelector('#calcAddr').value.trim(), status: 'Neu', source: 'Schnellrechner'
                    });
                    // Projekt anlegen – mit Herkunft und kompletten Schnellrechner-Rohdaten
                    const calcSnapshot = {
                        building: CALC_STATE.building, distance: CALC_STATE.distance,
                        breakthrough: CALC_STATE.breakthrough, ductLength: CALC_STATE.ductLength,
                        outdoor: CALC_STATE.outdoor, demolish: CALC_STATE.demolish, scaffold: CALC_STATE.scaffold,
                        brand: CALC_STATE.brand, sumLoad: res.sumLoad, brutto: res.brutto,
                        rooms: res.rooms.map((x, i) => ({
                            area: x.r.area, windows: x.r.windows, dir: x.r.dir, shade: x.r.shade, persons: x.r.persons,
                            load: x.load.total, device: x.dev ? x.dev.name : null
                        }))
                    };
                    const projId = await db.add('projects', {
                        title: `Klima ${last}`, customerId: custId,
                        status: 'Besichtigung offen',
                        coolingRecommendation: res.sumLoad,
                        source: 'Schnellrechner', calcData: calcSnapshot,
                        notes: 'Aus Schnellrechner – vor Ort Maße, Größen und Fotos ergänzen, dann Angebot erstellen.'
                    });
                    // Räume anlegen (Fläche als quadratische Näherung -> Länge/Breite), damit
                    // nach der Besichtigung nichts neu eingegeben werden muss
                    for (let i = 0; i < res.rooms.length; i++) {
                        const x = res.rooms[i];
                        const side = Math.max(1, Math.round(Math.sqrt(Number(x.r.area) || 0) * 10) / 10);
                        await db.add('rooms', {
                            projectId: projId, name: `Raum ${i + 1}`, length: side, width: side, height: 2.5,
                            tech: {
                                distance: CALC_STATE.distance, cableDuct: CALC_STATE.ductLength,
                                // Laengen zusaetzlich unter den Feldnamen, die die
                                // Live-Zusammenfassung auswertet - sonst zeigt sie 0 m.
                                pipeLength: Number(CALC_STATE.distance) || 0,
                                powerCableLength: Number(CALC_STATE.distance) || 0,
                                commCableLength: Number(CALC_STATE.distance) || 0,
                                condensateLine: Number(CALC_STATE.distance) || 0,
                                coreDrills: CALC_STATE.breakthrough, outdoorMounting: CALC_STATE.outdoor,
                                devManufacturer: x.dev?.manufacturer || '', devModel: x.dev?.name || '',
                                devCapacity: parseFloat(String(x.dev?.size || '').replace(',', '.')) || null,
                                calcArea: x.r.area, calcWindows: x.r.windows, calcDir: x.r.dir,
                                calcShade: x.r.shade, calcPersons: x.r.persons, calcLoad: x.load.total
                            }
                        });
                    }
                    // Angebot mit Stueckliste nur auf Wunsch. Ohne Haken bleibt es beim
                    // reinen Besichtigungsprojekt wie bisher.
                    overlay.remove();
                    let msg = 'Kunde & Projekt angelegt – jetzt besichtigen, dann Angebot erstellen.';
                    if (withList) {
                        await this.calcAiMaterials().catch(() => {});
                        const L = this._lastMaterialList;
                        if (L && (L.positions?.length || L.geraete?.length)) {
                            const positions = await this._stuecklisteZuPositionen(L.geraete, L.positions);
                            const anzGeraete = res.rooms.length || 1;
                            const meter = (Number(CALC_STATE.distance) || 5) * anzGeraete;
                            positions.push(...await this._montagePositionen(anzGeraete, meter));
                            const r = await this.openStuecklisteVorschau(positions, {
                                modalTitel: 'Positionen prüfen',
                                titel: `${anzGeraete} Gerät${anzGeraete > 1 ? 'e' : ''} · ${meter} m Leitung gesamt`
                            });
                            if (r) msg = await this._positionenAnlegen(projId, r);
                        } else {
                            msg = 'Projekt angelegt – Stückliste konnte nicht erzeugt werden (keine passenden Materialien).';
                        }
                    }
                    showToast(msg, 'success');
                    app.navigate('projects', projId);
                }, 'Als Projekt anlegen');
            },

            // ---------- Material-Katalog: Navigation ----------
            matNav(level) {
                const F = listFilters.materials;
                if (level === 'cats')      { F.cat = ''; F.hersteller = ''; F.splitType = ''; F.leistung = ''; F.serie = ''; }
                if (level === 'hersteller'){ F.hersteller = ''; F.splitType = ''; F.leistung = ''; F.serie = ''; }
                if (level === 'splittype') { F.splitType = ''; F.leistung = ''; F.serie = ''; }
                if (level === 'leistung')  { F.leistung = ''; F.serie = ''; }
                if (level === 'serien')    { F.serie = ''; }
                F.level = level; F.q = ''; F.selectMode = false; F.selected = new Set();
                renderMaterials();
            },
            // Öffnet einen Kategorie-Pfad (kann "Ordner" oder "Ordner/Unterordner" sein).
            // Hat der Pfad noch echte Unterordner, geht es erst in die Unterordner-Ansicht
            // ('subcats'), sonst direkt zu den Herstellern - forceExact überspringt das
            // (genutzt von der "Direkt in ..."-Karte, die exakt diesen Pfad ohne
            // Unterordner-Zwischenschritt anzeigen soll).
            async matOpenCatPath(path, forceExact = false) {
                const F = listFilters.materials;
                F.hersteller = ''; F.serie = ''; F.selectMode = false; F.selected = new Set();
                if (!forceExact) {
                    const materials = await db.getAll('materials');
                    const hasChildren = materials.some(m => (m.category || 'Ohne Kategorie').startsWith(path + '/'));
                    if (hasChildren) { F.cat = path; F.level = 'subcats'; renderMaterials(); return; }
                }
                F.cat = path; F.level = 'hersteller'; renderMaterials();
            },
            matOpenHersteller(h) { const F = listFilters.materials; F.hersteller = h; F.splitType = ''; F.leistung = ''; F.serie = ''; F.level = 'splittype'; F.selectMode = false; F.selected = new Set(); renderMaterials(); },
            matOpenSplitType(t) {
                const F = listFilters.materials;
                F.splitType = t; F.leistung = ''; F.serie = '';
                // Single Split → Leistungs-Ebene (kW-Gruppen), Multi Split → direkt Serien
                F.level = t === 'Single Split' ? 'leistung' : 'serien';
                renderMaterials();
            },
            matOpenLeistung(sz) { const F = listFilters.materials; F.leistung = sz; F.serie = ''; F.level = 'produkte'; renderMaterials(); },
            // ---------- Material-Katalog: Mehrfachauswahl ----------
            matToggleSelect(id) {
                const F = listFilters.materials;
                const key = String(id);
                if (!F.selected) F.selected = new Set();
                if (F.selected.has(key)) F.selected.delete(key); else F.selected.add(key);
                renderMaterials();
            },
            async matBulkMove() {
                const F = listFilters.materials;
                const ids = [...(F.selected || [])];
                if (!ids.length) return;
                const cats = getMaterialCategories();
                const modal = showModal(`${ids.length} Material${ids.length !== 1 ? 'ien' : ''} verschieben`, `
                    <div class="form-group"><label>Ziel-Kategorie</label>
                        <input type="text" id="bulkMoveTarget" list="dl_bulkCats" placeholder="Bestehende wählen oder neue eintippen (z. B. 'Ordner/Unterordner')...">
                        <datalist id="dl_bulkCats">${cats.map(c => `<option value="${escapeHtml(c.name)}">`).join('')}</datalist>
                    </div>
                `, async (overlay) => {
                    const target = overlay.querySelector('#bulkMoveTarget').value.trim();
                    if (!target) { showToast('Bitte eine Ziel-Kategorie angeben.', 'info'); return; }
                    for (const id of ids) {
                        const m = await db.get('materials', id);
                        if (m) { m.category = target; await db.put('materials', m); }
                    }
                    overlay.remove();
                    showToast(`${ids.length} Material${ids.length !== 1 ? 'ien' : ''} nach „${escapeHtml(target)}" verschoben.`, 'success');
                    F.selectMode = false; F.selected = new Set();
                    renderMaterials();
                }, 'Verschieben');
            },
            async matBulkDelete() {
                const F = listFilters.materials;
                const ids = [...(F.selected || [])];
                if (!ids.length) return;
                if (!(await showConfirm(`${ids.length} Material${ids.length !== 1 ? 'ien' : ''} wirklich unwiderruflich löschen?`))) return;
                for (const id of ids) await db.delete('materials', id);
                showToast(`${ids.length} Material${ids.length !== 1 ? 'ien' : ''} gelöscht.`, 'info');
                F.selectMode = false; F.selected = new Set();
                renderMaterials();
            },

            // ---------- Material-Katalog: Drag & Drop ----------
            // Ordner-auf-Ordner: verschiebt alle Materialien der Quell-Kategorie (inkl.
            // etwaiger Unterordner) in die Ziel-Kategorie (Umbenennen des Pfad-Präfixes).
            matCatDragStart(event, path) {
                event.dataTransfer.setData('application/x-ktm-category', path);
                event.dataTransfer.effectAllowed = 'move';
            },
            matProductDragStart(event, id) {
                event.dataTransfer.setData('application/x-ktm-material', String(id));
                event.dataTransfer.effectAllowed = 'move';
            },
            async matCatDrop(event, targetPath) {
                event.preventDefault();
                event.currentTarget?.classList.remove('drag-over');
                const srcCat = event.dataTransfer.getData('application/x-ktm-category');
                const matId = event.dataTransfer.getData('application/x-ktm-material');
                if (srcCat && srcCat !== targetPath) {
                    await app._moveCategoryInto(srcCat, targetPath);
                } else if (matId) {
                    await app._moveMaterialsToCategory([matId], targetPath);
                }
            },
            async matDropOnCrumb(event, targetPath) {
                event.preventDefault();
                const srcCat = event.dataTransfer.getData('application/x-ktm-category');
                const matId = event.dataTransfer.getData('application/x-ktm-material');
                const target = targetPath || 'Zubehör';
                if (srcCat && srcCat !== targetPath) {
                    await app._moveCategoryInto(srcCat, target);
                } else if (matId) {
                    await app._moveMaterialsToCategory([matId], target);
                }
            },
            // Verschiebt ALLE Materialien einer Quell-Kategorie (inkl. Unterordner) unter
            // die Ziel-Kategorie: aus "Quelle" bzw. "Quelle/Rest" wird "Ziel" bzw.
            // "Ziel/Quelle" bzw. "Ziel/Quelle/Rest" (Ordner wird UNTER das Ziel gehängt,
            // nicht mit ihm zusammengeführt - so bleiben gleichnamige Unterordner erhalten).
            async _moveCategoryInto(srcCat, targetPath) {
                if (!srcCat || srcCat === targetPath) return;
                const srcLeaf = srcCat.split('/').pop();
                const newBase = targetPath ? `${targetPath}/${srcLeaf}` : srcLeaf;
                if (newBase === srcCat || newBase.startsWith(srcCat + '/')) { showToast('Ein Ordner kann nicht in sich selbst verschoben werden.', 'error'); return; }
                const materials = await db.getAll('materials');
                const affected = materials.filter(m => { const c = m.category || 'Ohne Kategorie'; return c === srcCat || c.startsWith(srcCat + '/'); });
                if (!affected.length) return;
                for (const m of affected) {
                    const c = m.category || 'Ohne Kategorie';
                    m.category = c === srcCat ? newBase : (newBase + c.slice(srcCat.length));
                    await db.put('materials', m);
                }
                showToast(`„${escapeHtml(srcLeaf)}" (${affected.length} Produkt${affected.length !== 1 ? 'e' : ''}) nach „${escapeHtml(newBase)}" verschoben.`, 'success');
                const F = listFilters.materials; F.cat = ''; F.hersteller = ''; F.serie = ''; F.level = 'cats';
                renderMaterials();
            },
            // Ein Material in eine andere Kategorie verschieben - per Auswahl statt
            // Drag & Drop. Auf dem Handy laesst sich schlecht ziehen, und wenn man tief
            // in einer Kategorie steht, ist gar kein Zielordner sichtbar. Der Artikel
            // bleibt derselbe Datensatz: Preise, Einkaufspreis, Bestand, Bilder und die
            // Verknuepfung zu bestehenden Angeboten bleiben unangetastet.
            async moveMaterialToCategory(matId) {
                const mat = await db.get('materials', matId);
                if (!mat) return;
                const alle = await db.getAll('materials');
                const pfade = [...new Set(alle.map(m => m.category || 'Ohne Kategorie').filter(Boolean))]
                    .sort((a, b) => a.localeCompare(b, 'de'));
                const aktuell = mat.category || 'Ohne Kategorie';
                const modal = showModal(`Verschieben – ${escapeHtml(mat.name)}`, `
                    <div style="font-size:12.5px;color:var(--text-muted);margin-bottom:10px;">
                        Aktuell in <strong>${escapeHtml(aktuell)}</strong>. Preise, Einkaufspreis, Bestand
                        und bestehende Angebote bleiben unverändert.
                    </div>
                    <div class="form-group">
                        <label>Neue Kategorie</label>
                        <select id="mvCat">
                            ${pfade.map(pth => `<option value="${escapeHtml(pth)}" ${pth === aktuell ? 'selected' : ''}>${escapeHtml(pth)}</option>`).join('')}
                            <option value="__neu__">+ neue Kategorie eintippen …</option>
                        </select>
                        <input type="text" id="mvNeu" placeholder="z. B. Elektroinstallation/Sicherungen" style="display:none;margin-top:6px;">
                    </div>`,
                    async (ov) => {
                        const sel = ov.querySelector('#mvCat').value;
                        const ziel = sel === '__neu__' ? ov.querySelector('#mvNeu').value.trim() : sel;
                        if (!ziel) { showToast('Bitte eine Kategorie angeben.', 'error'); return; }
                        if (ziel === aktuell) { ov.remove(); return; }
                        await app._moveMaterialsToCategory([String(matId)], ziel);
                        ov.remove();
                    });
                modal.querySelector('#mvCat')?.addEventListener('change', (e) => {
                    const neu = e.target.value === '__neu__';
                    const feld = modal.querySelector('#mvNeu');
                    feld.style.display = neu ? '' : 'none';
                    if (neu) feld.focus();
                });
            },

            async _moveMaterialsToCategory(ids, targetPath) {
                if (!ids.length) return;
                for (const id of ids) {
                    const m = await db.get('materials', id);
                    if (m) { m.category = targetPath; await db.put('materials', m); }
                }
                showToast(`${ids.length} Material${ids.length !== 1 ? 'ien' : ''} nach „${escapeHtml(targetPath)}" verschoben.`, 'success');
                renderMaterials();
            },

            async toggleFavorite(id) {
                const m = await db.get('materials', id);
                if (!m) return;
                m.favorite = m.favorite !== true;
                await db.put('materials', m);
                renderMaterials();
            },

            async duplicateMaterial(id) {
                const m = await db.get('materials', id);
                if (!m) return;
                const copy = { ...m };
                delete copy.id; delete copy._synced; delete copy.createdAt; delete copy.updatedAt;
                copy.name = (m.name || '') + ' (Kopie)';
                const newId = await db.add('materials', copy);
                showToast('Material dupliziert.', 'success');
                app.openMaterialModal(newId);
            },

            // ---------- Produktdetailseite ----------
            async openMaterialDetail(id) {
                const m = await db.get('materials', id);
                if (!m) return;
                const st = matStockStatus(m);
                // Effektiver EK (Händlerrabatt berücksichtigen) statt rohem purchasePrice -
                // sonst zeigt die Detailseite "EK 0,00 €" / volle Marge, obwohl über den
                // Markenrabatt längst ein Einkaufspreis errechnet wird.
                const EKI = (typeof ekInfo === 'function') ? ekInfo(m) : { ekNetto: 0, ekBrutto: 0, quelle: 'keiner', rabatt: null, anteil: null, listenpreis: Number(m.sellingPrice) || 0 };
                const ekEffective = EKI.ekNetto;
                const marge = (Number(m.sellingPrice) || 0) - ekEffective;
                const istNetto = Number(m.purchasePrice) || 0;

                // QR-Code (Artikelnummer bzw. Modellname) für Lager-Etiketten
                let qrHtml = '';
                try {
                    if (typeof window.qrcode === 'function') {
                        const qr = window.qrcode(0, 'M');
                        qr.addData('KTM|' + (m.articleNumber || m.name || String(m.id)));
                        qr.make();
                        qrHtml = `<img src="${qr.createDataURL(4, 2)}" style="width:92px;height:92px;border-radius:8px;border:1px solid var(--border);" alt="QR">`;
                    }
                } catch (e) { /* optional */ }

                // ---- Set-Panel: bei Single-Split IG/AG passendes Gegenstück + Zubehör ----
                // ---- Multi-Split: kompatible Außengeräte anzeigen ----
                let setHtml = '', isSingleIG = false, isSingleAG = false;
                const bauart = m.bauart || '';
                isSingleIG = bauart === 'Innengerät Single-Split';
                isSingleAG = bauart === 'Außengerät Single-Split';
                const isMultiIG = bauart === 'Innengerät Multi-Split';
                const isMultiAG = bauart === 'Außengerät Multi-Split';
                if (isSingleIG || isSingleAG) {
                    const allMats = await db.getAll('materials');
                    const norm = s => String(s || '').trim().toLowerCase();
                    const wantBauart = isSingleIG ? 'Außengerät Single-Split' : 'Innengerät Single-Split';
                    const partner = allMats.find(x =>
                        x.bauart === wantBauart &&
                        norm(x.manufacturer) === norm(m.manufacturer) &&
                        norm(x.series) === norm(m.series) &&
                        norm(x.size) === norm(m.size));
                    const zubehoer = allMats.filter(x => x.bauart === 'Zubehör' && norm(x.manufacturer) === norm(m.manufacturer));
                    const setTotal = (Number(m.sellingPrice) || 0) + (Number(partner?.sellingPrice) || 0);
                    const makeCard = (mat, role) => `
                        <div class="set-panel-card${mat.id === m.id ? ' set-panel-card--current' : ''}" style="cursor:pointer;" onclick="this.closest('.modal-overlay').remove(); app.openMaterialDetail(${idJS(mat.id)})">
                            <div class="set-panel-role">${escapeHtml(role)}</div>
                            <div class="set-panel-name">${escapeHtml(mat.name)}</div>
                            <div class="set-panel-meta">${mat.size ? escapeHtml(mat.size) + ' kW · ' : ''}${mat.articleNumber ? escapeHtml(mat.articleNumber) : ''}</div>
                            <div class="set-panel-price">${formatCurrency(mat.sellingPrice || 0)}</div>
                        </div>`;
                    const igCard = makeCard(isSingleIG ? m : (partner || m), 'Innengerät');
                    const agCard = partner
                        ? makeCard(isSingleAG ? m : partner, 'Außengerät')
                        : `<div class="set-panel-card set-panel-card--missing"><div class="set-panel-role">Außengerät</div><div class="set-panel-name" style="color:var(--text-muted);">Kein passendes Gerät im Katalog</div></div>`;
                    const zubRows = zubehoer.length
                        ? `<div class="set-panel-zub"><div class="set-panel-zub-title">Passendes Zubehör (${escapeHtml(m.manufacturer)}):</div>${zubehoer.slice(0, 4).map(z => `<div class="set-panel-zub-row" style="cursor:pointer;" onclick="this.closest('.modal-overlay').remove(); app.openMaterialDetail(${idJS(z.id)})"><span>${escapeHtml(z.name)}</span><span>${formatCurrency(z.sellingPrice || 0)}</span></div>`).join('')}${zubehoer.length > 4 ? `<div class="set-panel-zub-more">+${zubehoer.length - 4} weitere</div>` : ''}</div>`
                        : '';
                    setHtml = `
                        <div class="set-panel">
                            <div class="set-panel-title">❄️ Single-Split-Set – ${escapeHtml(m.manufacturer)} ${escapeHtml(m.series || '')} ${escapeHtml(m.size || '')} kW</div>
                            <div class="set-panel-grid">${igCard}${agCard}</div>
                            ${partner ? `<div class="set-panel-total">Set-Gesamtpreis: <strong>${formatCurrency(setTotal)}</strong></div>` : ''}
                            ${zubRows}
                            ${partner ? `<button class="btn btn-primary btn-sm" id="addSetBtn" style="margin-top:10px;">${icon('plus')} Innen + Außen zum Projekt</button>` : ''}
                        </div>`;
                } else if (isMultiIG || isMultiAG) {
                    // Multi-Split: kompatible Geräte (gleicher Hersteller, passende Bauart)
                    const allMats = await db.getAll('materials');
                    const norm = s => String(s || '').trim().toLowerCase();
                    const maxIGfromNotes = (mat) => {
                        const n = String(mat.notes || '');
                        const match = n.match(/max\.?\s*(\d+)\s*(?:IE|IG|Innengeräte?)/i);
                        return match ? parseInt(match[1]) : 0;
                    };
                    if (isMultiIG) {
                        // Innengerät Multi-Split: zeigt kompatible Außengeräte (gleicher Hersteller)
                        const compatAG = allMats
                            .filter(x => x.bauart === 'Außengerät Multi-Split' && norm(x.manufacturer) === norm(m.manufacturer))
                            .sort((a, b) => (parseFloat(String(a.size||'0').replace(',','.')) || 0) - (parseFloat(String(b.size||'0').replace(',','.')) || 0));
                        const agCards = compatAG.slice(0, 6).map(ag => {
                            const maxIG = maxIGfromNotes(ag);
                            return `<div class="set-panel-card" style="cursor:pointer;" onclick="this.closest('.modal-overlay').remove(); app.openMaterialDetail(${idJS(ag.id)})">
                                <div class="set-panel-role">Außengerät Multi-Split</div>
                                <div class="set-panel-name">${escapeHtml(ag.name)}</div>
                                <div class="set-panel-meta">${ag.size ? escapeHtml(ag.size) + ' kW · ' : ''}${maxIG ? 'max. ' + maxIG + ' IE' : ''}${ag.articleNumber ? ' · ' + escapeHtml(ag.articleNumber) : ''}</div>
                                <div class="set-panel-price">${formatCurrency(ag.sellingPrice || 0)}</div>
                            </div>`;
                        }).join('');
                        setHtml = `
                            <div class="set-panel">
                                <div class="set-panel-title">🔀 Multi-Split – ${escapeHtml(m.manufacturer)} – kompatible Außengeräte</div>
                                <div class="set-panel-compat-note">Dieses Innengerät ist mit allen ${escapeHtml(m.manufacturer)} Multi-Split-Außengeräten kombinierbar. Außengerät wählen → dann Innengeräte zuweisen:</div>
                                <div class="set-panel-grid set-panel-grid--multi">${agCards || '<div class="set-panel-card--missing" style="padding:10px;">Keine kompatiblen Außengeräte im Katalog.</div>'}</div>
                                <button class="btn btn-primary btn-sm" id="openCfgBtn" style="margin-top:10px;">🔧 Multi-Split-Konfigurator öffnen</button>
                            </div>`;
                    } else {
                        // Außengerät Multi-Split: zeigt kompatible Innengeräte
                        const maxIG = maxIGfromNotes(m);
                        const compatIG = allMats
                            .filter(x => x.bauart === 'Innengerät Multi-Split' && norm(x.manufacturer) === norm(m.manufacturer))
                            .sort((a, b) => (parseFloat(String(a.size||'0').replace(',','.')) || 0) - (parseFloat(String(b.size||'0').replace(',','.')) || 0));
                        const igCards = compatIG.map(ig => `
                            <div class="set-panel-card" style="cursor:pointer;" onclick="this.closest('.modal-overlay').remove(); app.openMaterialDetail(${idJS(ig.id)})">
                                <div class="set-panel-role">Innengerät Multi-Split</div>
                                <div class="set-panel-name">${escapeHtml(ig.name)}</div>
                                <div class="set-panel-meta">${ig.size ? escapeHtml(ig.size) + ' kW' : ''}${ig.articleNumber ? ' · ' + escapeHtml(ig.articleNumber) : ''}</div>
                                <div class="set-panel-price">${formatCurrency(ig.sellingPrice || 0)}</div>
                            </div>`).join('');
                        setHtml = `
                            <div class="set-panel">
                                <div class="set-panel-title">🔀 Multi-Split-Außengerät – ${escapeHtml(m.manufacturer)} – ${escapeHtml(m.size || '')} kW</div>
                                <div class="set-panel-compat-note">${maxIG ? `Dieses Außengerät nimmt <strong>bis zu ${maxIG} Innengeräte</strong> auf.` : ''} Alle ${escapeHtml(m.manufacturer)} Multi-Split-Innengeräte sind kompatibel (klickbar):</div>
                                <div class="set-panel-grid set-panel-grid--multi">${igCards || '<div style="color:var(--text-muted);padding:10px;">Keine kompatiblen Innengeräte im Katalog.</div>'}</div>
                                <button class="btn btn-primary btn-sm" id="openCfgBtn" style="margin-top:10px;">🔧 Multi-Split-Konfigurator öffnen (mit diesem Außengerät)</button>
                            </div>`;
                    }  // Ende else (isMultiAG)
                }  // Ende else if (isMultiIG || isMultiAG)

                const modal = showModal(
                    escapeHtml(m.name || 'Material'),
                    `
                        <div class="mat-detail">
                            <div class="mat-detail-img">${(() => { const imgs = Array.isArray(m.images) && m.images.length ? m.images : (m.image ? [m.image] : []); return imgs.length ? `<img src="${imgs[0]}" onclick="app.viewImage('${imgs[0]}')">` : `<span>${matCatIcon(m.category)}</span>`; })()}</div>
                            <div class="mat-detail-info">
                                <div class="survey-summary">
                                    ${m.manufacturer ? `<div class="survey-chip"><span>Hersteller</span><strong>${escapeHtml(m.manufacturer)}</strong></div>` : ''}
                                    ${m.series ? `<div class="survey-chip"><span>Serie</span><strong>${escapeHtml(m.series)}</strong></div>` : ''}
                                    ${m.size ? `<div class="survey-chip"><span>Leistung / Größe</span><strong>${escapeHtml(m.size)}</strong></div>` : ''}
                                    ${m.articleNumber ? `<div class="survey-chip"><span>Artikelnummer</span><strong>${escapeHtml(m.articleNumber)}</strong></div>` : ''}
                                    <div class="survey-chip"><span>Kategorie</span><strong>${escapeHtml(m.category || '-')}</strong></div>
                                    <div class="survey-chip"><span>Einheit</span><strong>${escapeHtml(m.unit || 'Stk')}</strong></div>
                                    <div class="survey-chip"><span>EK netto</span><strong>${formatCurrency(ekEffective)}</strong><small style="display:block;color:var(--text-muted);font-weight:400;">${EKI.quelle === 'ist' ? 'tatsächlich eingetragen' : EKI.quelle === 'kalk' ? 'kalkuliert' : 'kein EK hinterlegt'}</small></div>
                                </div>
                                <div class="ek-breakdown">
                                    <div class="ek-title">Einkaufskalkulation</div>
                                    ${window.ktmDealerPriceCompare?.buttonHtml() || ''}
                                    <div class="ek-line"><span>Listenpreis netto</span><b>${formatCurrency(EKI.listenpreis)}</b></div>
                                    <div class="ek-line"><span>Rabatt</span><b>${EKI.rabatt != null ? EKI.rabatt + ' %' : '– kein Rabatt hinterlegt'}</b></div>
                                    <div class="ek-line"><span>EK-Anteil (100 − Rabatt)</span><b>${EKI.anteil != null ? EKI.anteil + ' %' : '–'}</b></div>
                                    <div class="ek-line"><span>EK netto kalkuliert</span><b>${EKI.quelle === 'kalk' ? formatCurrency(EKI.ekNetto) : (EKI.listenpreis > 0 && EKI.anteil != null ? formatCurrency(EKI.listenpreis * EKI.anteil / 100) : '–')}</b></div>
                                    <div class="ek-line"><span>EK brutto kalkuliert</span><b>${EKI.quelle === 'kalk' ? formatCurrency(EKI.ekBrutto) : (EKI.listenpreis > 0 && EKI.anteil != null ? formatCurrency(EKI.listenpreis * EKI.anteil / 100 * EK_VAT) : '–')}</b></div>
                                    <div class="ek-line ek-line--ist"><span>Tatsächlicher EK netto</span><b>${istNetto > 0 ? formatCurrency(istNetto) : '– nicht eingetragen'}</b></div>
                                    <div class="ek-line ek-line--ist"><span>Tatsächlicher EK brutto</span><b>${istNetto > 0 ? formatCurrency(istNetto * EK_VAT) : '–'}</b></div>
                                    <div class="ek-hint">${istNetto > 0 ? 'Der tatsächliche EK hat Vorrang und wird für die Gewinnrechnung verwendet.' : 'Ohne tatsächlichen EK dient der kalkulierte Wert nur der Vorkalkulation und zählt nicht als echter Einkauf.'}</div>
                                <div style="display:none;">
                                    <div class="survey-chip" style="border-color:var(--accent);"><span>VK-Preis</span><strong style="color:var(--accent);">${formatCurrency(m.sellingPrice || 0)}</strong></div>
                                    ${marge > 0 ? `<div class="survey-chip"><span>Marge</span><strong style="color:var(--success);">${formatCurrency(marge)}</strong></div>` : ''}
                                    <div class="survey-chip"><span>Lagerbestand</span><strong class="${st.cls === 'st-low' ? 'text-danger' : ''}">${m.stock ?? 0} ${escapeHtml(m.unit || 'Stk')}${m.minStock > 0 ? ' (min. ' + m.minStock + ')' : ''}</strong></div>
                                </div>
                                ${m.notes ? `<div style="margin-top:12px;font-size:13px;color:var(--text-secondary);"><strong>Technische Daten:</strong><br>${escapeHtml(m.notes)}</div>` : ''}
                                ${(() => { const imgs = Array.isArray(m.images) && m.images.length ? m.images : (m.image ? [m.image] : []); return imgs.length > 1 ? `<div class="mat-img-gallery" style="margin-top:12px;">${imgs.map(src => `<div class="mat-img-thumb"><img src="${src}" onclick="app.viewImage('${src}')"></div>`).join('')}</div>` : ''; })()}
                            </div>
                            <div class="mat-detail-side">
                                ${qrHtml}
                                <span class="mat-stock ${st.cls}" style="margin-top:8px;">${st.label}</span>
                            </div>
                        </div>
                        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:16px;">
                            <button class="btn btn-primary" onclick="this.closest('.modal-overlay').remove(); app.addMaterialToProject(${idJS(m.id)})">${icon('plus')} Zum Projekt hinzufügen</button>
                            ${(['Rolle', 'Bund', 'Stange'].includes(m.unit || '') && Number(m.bundleLength) > 0) ? `<button class="btn btn-outline" onclick="this.closest('.modal-overlay').remove(); app.bookConsumption(${idJS(m.id)})">📉 Verbrauch buchen (Meter)</button>` : ''}
                            <button class="btn btn-outline" onclick="this.closest('.modal-overlay').remove(); app.openMaterialModal(${idJS(m.id)})">${icon('edit')} Bearbeiten</button>
                            <button class="btn btn-outline" onclick="this.closest('.modal-overlay').remove(); app.duplicateMaterial(${idJS(m.id)})">⧉ Duplizieren</button>
                            <button class="btn btn-danger" onclick="this.closest('.modal-overlay').remove(); app.deleteMaterial(${idJS(m.id)})">${icon('trash')} Löschen</button>
                        </div>
                        ${setHtml}
                    `,
                    null, null, { wide: true }
                );
                modal?.querySelector('[data-ktm-price-compare]')?.addEventListener('click', () => window.ktmDealerPriceCompare.open(m));
                // „Innen + Außen zum Projekt" Button verdrahten (Single-Split)
                modal?.querySelector('#addSetBtn')?.addEventListener('click', async () => {
                    const allMats2 = await db.getAll('materials');
                    const norm2 = s => String(s || '').trim().toLowerCase();
                    const wantBauart2 = isSingleIG ? 'Außengerät Single-Split' : 'Innengerät Single-Split';
                    const partnerForSet = allMats2.find(x =>
                        x.bauart === wantBauart2 &&
                        norm2(x.manufacturer) === norm2(m.manufacturer) &&
                        norm2(x.series) === norm2(m.series) &&
                        norm2(x.size) === norm2(m.size)
                    );
                    if (partnerForSet) { modal.remove(); this._configuratorAddToProject([m, partnerForSet]); }
                });
                // Konfigurator-Button bei Multi-Split (öffnet Konfigurator vorgewählt auf diese Marke)
                modal?.querySelector('#openCfgBtn')?.addEventListener('click', () => {
                    modal.remove();
                    // Konfigurator öffnen, direkt auf die Marke des Geräts vorspringen
                    this.openDeviceConfigurator(m.manufacturer, isMultiAG ? m.id : null);
                });
            },

            // ---------- "Zum Projekt hinzufügen" ----------
            async addMaterialToProject(materialId) {
                const m = await db.get('materials', materialId);
                if (!m) return;
                const projects = (await db.getAll('projects')).filter(p => !['Bezahlt', 'Archiviert', 'Archiv'].includes(p.status))
                    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
                if (projects.length === 0) { showToast('Kein offenes Projekt vorhanden – lege zuerst ein Projekt an.', 'info'); return; }

                const modal = showModal(
                    `${escapeHtml(m.name)} zum Projekt hinzufügen`,
                    `
                        <div class="form-group"><label>Projekt *</label>
                            <select id="amp_project">${projects.map(p => `<option value="${escapeHtml(String(p.id))}">${escapeHtml(p.title || 'Projekt')}</option>`).join('')}</select>
                        </div>
                        <div class="form-group"><label>Raum (optional)</label><select id="amp_room"><option value="">Projekt gesamt</option></select></div>
                        <div class="form-row">
                            <div class="form-group"><label>Menge *</label><input type="number" id="amp_qty" inputmode="decimal" step="any" min="0" value="1"></div>
                            <div class="form-group"><label>Einheit</label><select id="amp_unit">${UNITS.map(u => `<option value="${u}" ${(m.unit || 'Stk') === u ? 'selected' : ''}>${u}</option>`).join('')}</select></div>
                        </div>
                    `,
                    async (overlay) => {
                        const projectId = parseId(overlay.querySelector('#amp_project').value);
                        const roomId = overlay.querySelector('#amp_room').value || null;
                        const qty = parseFloat(String(overlay.querySelector('#amp_qty').value).replace(',', '.'));
                        if (!projectId || isNaN(qty) || qty <= 0) { showToast('Bitte Projekt und Menge angeben.', 'error'); return; }
                        await db.add('projectMaterials', {
                            projectId, materialId: m.id, roomId: roomId ? parseId(roomId) : null,
                            quantity: qty, unit: overlay.querySelector('#amp_unit').value,
                            size: m.size || '', price: matUnitPrice(m, overlay.querySelector('#amp_unit').value), priceIncludesVat: true, note: 'Aus Katalog'
                        });
                        overlay.remove();
                        showToast(`${qty} ${overlay.querySelector('#amp_unit')?.value || ''} ${m.name} zum Projekt hinzugefügt.`.trim(), 'success');
                        // Set-Vorschlag: passendes Gegenstück (Innen<->Außen) anbieten
                        this._suggestSetPartner(m, projectId, roomId ? parseId(roomId) : null, qty);
                    }
                );
                // Räume des gewählten Projekts nachladen
                const loadRooms = async () => {
                    const pid = modal.querySelector('#amp_project').value;
                    const rooms = (await db.getByIndex('rooms', 'projectId', pid)) || [];
                    modal.querySelector('#amp_room').innerHTML = '<option value="">Projekt gesamt</option>' +
                        rooms.map(r => `<option value="${escapeHtml(String(r.id))}">${escapeHtml(r.name || 'Raum')}</option>`).join('');
                };
                modal.querySelector('#amp_project').addEventListener('change', loadRooms);
                loadRooms();
            },

            // ---------- Raum mit Material anlegen/bearbeiten ----------
            // Sucht das passende Innen-/Außengerät zum gerade hinzugefügten Split-Gerät.
            async _suggestSetPartner(m, projectId, roomId, qty) {
                const b = m.bauart || '';
                // Nur bei Single-Split-Geräten (ein Innen gehört zu genau einem Außen)
                const isInnen = b === 'Innengerät Single-Split';
                const isAussen = b === 'Außengerät Single-Split';
                if (!isInnen && !isAussen) return;

                const wantBauart = isInnen ? 'Außengerät Single-Split' : 'Innengerät Single-Split';
                const mats = await db.getAll('materials');
                // Match: gleiche Marke + gleiche Serie + gleiche Größe, passende Bauart
                const norm = s => String(s || '').trim().toLowerCase();
                let partners = mats.filter(x => x.bauart === wantBauart
                    && norm(x.manufacturer) === norm(m.manufacturer)
                    && norm(x.series) === norm(m.series)
                    && norm(x.size) === norm(m.size));
                // Wenn Größe nicht eindeutig, wenigstens Marke+Serie
                if (partners.length === 0) {
                    partners = mats.filter(x => x.bauart === wantBauart
                        && norm(x.manufacturer) === norm(m.manufacturer)
                        && norm(x.series) === norm(m.series)
                        && norm(x.size) === norm(m.size));
                }
                if (partners.length !== 1) return; // nur bei eindeutigem Treffer vorschlagen
                const partner = partners[0];

                // Schon im Projekt? Dann nicht nochmal fragen
                const existing = (await db.getByIndex('projectMaterials', 'projectId', projectId)) || [];
                if (existing.some(pm => String(pm.materialId) === String(partner.id) && String(pm.roomId || '') === String(roomId || ''))) return;

                const ok = await showConfirm(
                    `Dazu passt <strong>${escapeHtml(partner.name)}</strong> (${escapeHtml(wantBauart)}). Als Set gleich mit hinzufügen?`,
                    { title: 'Passendes Gerät gefunden', okText: 'Ja, hinzufügen', danger: false }
                );
                if (!ok) return;
                await db.add('projectMaterials', {
                    projectId, materialId: partner.id, roomId: roomId || null,
                    quantity: qty, unit: partner.unit || 'Stk',
                    size: partner.size || '', price: matUnitPrice(partner, partner.unit || 'Stk'), priceIncludesVat: true, note: 'Set-Ergänzung'
                });
                showToast(`${partner.name} als Set ergänzt.`, 'success');
                if (this.currentPage === 'projects' && this.currentProjectId === projectId) this.navigate('projects', projectId);
            },

            // ============================================================
            // ============ INTELLIGENTER GERÄTE-KONFIGURATOR =============
            // ============================================================
            // Marke -> Gerätetyp -> Leistung -> zeigt NUR die tatsächlich zueinander
            // passende Innen-/Außengerät-Kombination (Preis, Typennummern, technische
            // Daten). Bei Multi-Split werden ausschließlich Innengeräte derselben Marke
            // UND derselben Bauart ('Innengerät Multi-Split') angeboten - Single-Split-
            // Geräte können hier nie erscheinen, weil die Auswahl strikt über das
            // bauart-Feld läuft (dieselbe robuste Logik wie im Schnellrechner-Fix).
            async openDeviceConfigurator(presetBrand = '', presetOutdoorId = null) {
                const allMats = await db.getAll('materials');
                const materials = allMats.filter(m => (m.category === 'Klimaanlagen' || m.category === 'Klimageräte') && m.manufacturer);
                if (!materials.length) { showToast('Noch keine Klimageräte im Katalog – erst Geräte anlegen oder Hersteller-Katalog importieren.', 'info'); return; }

                const typeGroupOf = (bauart) => (bauart || '').replace(/^Innengerät\s*/, '').replace(/^Außengerät\s*/, '').trim();
                const kwOf = v => parseFloat(String(v || '').replace(',', '.')) || 0;
                const parseRefrigerant = (notes) => { const m = String(notes || '').match(/\bR\d{2,4}[A-Z]?\b/); return m ? m[0] : ''; };
                const parseEnergy = (notes) => { const m = String(notes || '').match(/A\+{1,3}(?:\s*\/\s*A\+{0,3})?/); return m ? m[0] : ''; };
                // Anschlusszahl eines Multi-Außengeräts: dieselbe Erkennung wie im
                // Schnellrechner (calcPickOutdoor) - Notiz "max. N IG" zuerst, sonst
                // markentypische Namensmuster (inkl. Bosch CL..M NN/N).
                const maxIGof = (m) => {
                    const n = String(m.notes || ''); const mn = n.match(/max\.?\s*(\d+)\s*IG/i); if (mn) return parseInt(mn[1], 10);
                    const nm = (String(m.name || '') + ' ' + String(m.articleNumber || '')).toUpperCase();
                    const mm = nm.match(/\b(\d)\s*(?:MXM|AMW)/) || nm.match(/\bMU\s*(\d)\s*R/) || nm.match(/\bAJ\d+TXJ(\d)/) || nm.match(/\bCL\d+M\s*\d+\/(\d)/);
                    return mm ? parseInt(mm[1], 10) : 0;
                };

                const state = { brand: presetBrand || '', type: presetBrand ? 'Multi-Split' : '', outdoorId: presetOutdoorId ? String(presetOutdoorId) : '', indoorQty: {} };

                const modal = showModal('🔧 Geräte-Konfigurator', `<div id="cfgBody"></div>`, null, null, { wide: true });
                const body = modal.querySelector('#cfgBody');

                const deviceCard = (m, roleLabel) => {
                    const ref = parseRefrigerant(m.notes);
                    const energy = parseEnergy(m.notes);
                    return `<div class="cfg-card">
                        <div class="cfg-card-role">${roleLabel}</div>
                        <div class="cfg-card-name">${escapeHtml(m.name)}</div>
                        <div class="cfg-card-meta">
                            ${m.articleNumber ? `<span>Art.-Nr. ${escapeHtml(m.articleNumber)}</span>` : ''}
                            ${m.size ? `<span>${escapeHtml(m.size)} kW</span>` : ''}
                            ${ref ? `<span>${escapeHtml(ref)}</span>` : ''}
                            ${energy ? `<span>${escapeHtml(energy)}</span>` : ''}
                        </div>
                        <div class="cfg-card-price">${formatCurrency(m.sellingPrice || 0)}</div>
                    </div>`;
                };

                function render() {
                    let html = '';
                    const crumbs = [`<button class="crumb ${!state.brand ? 'active' : ''}" data-nav="brand">Marke</button>`];
                    if (state.brand) crumbs.push(`<button class="crumb ${state.brand && !state.type ? 'active' : ''}" data-nav="type">${escapeHtml(state.brand)}</button>`);
                    if (state.type) crumbs.push(`<button class="crumb active">${escapeHtml(state.type)}</button>`);
                    html += `<div class="mat-crumbs" style="margin-bottom:14px;">${crumbs.join('<span class="crumb-sep">›</span>')}</div>`;

                    if (!state.brand) {
                        // ---------- Schritt 1: Marke ----------
                        const brands = [...new Set(materials.map(m => m.manufacturer))].sort();
                        html += `<div class="sp-label">1. Marke wählen</div><div class="sp-grid">${brands.map(b => `<button type="button" class="sp-btn" data-brand="${escapeHtml(b)}">${escapeHtml(b)}</button>`).join('')}</div>`;
                    } else if (!state.type) {
                        // ---------- Schritt 2: Gerätetyp ----------
                        const types = [...new Set(materials.filter(m => m.manufacturer === state.brand && m.bauart).map(m => typeGroupOf(m.bauart)))]
                            .filter(t => t && t !== 'Zubehör').sort();
                        html += `<div class="sp-label">2. Gerätetyp wählen</div><div class="sp-grid">${types.map(t => `<button type="button" class="sp-btn" data-type="${escapeHtml(t)}">${escapeHtml(t)}</button>`).join('')}</div>`;
                        if (!types.length) html += `<div class="sp-empty">Keine Klimageräte-Typen für ${escapeHtml(state.brand)} gefunden.</div>`;
                    } else if (state.type === 'Multi-Split') {
                        renderMulti();
                        return;
                    } else {
                        renderSingleOrSelfContained();
                        return;
                    }
                    body.innerHTML = html;
                    wireNav();
                }

                // Single-Split / VRF: 1 Außengerät + 1 Innengerät passender Leistung.
                // Klimaset / Truhengerät: bereits vollständige Positionen, direkt gelistet
                // (keine Preise erfinden - Bosch-Sets z.B. haben keinen separaten AG-Preis).
                function renderSingleOrSelfContained() {
                    const outdoor = materials.filter(m => m.manufacturer === state.brand && m.bauart === 'Außengerät ' + state.type);
                    const indoor = materials.filter(m => m.manufacturer === state.brand && m.bauart === 'Innengerät ' + state.type);
                    const selfContained = materials.filter(m => m.manufacturer === state.brand && m.bauart === state.type);

                    let html = `<div class="sp-label">3. Leistung wählen</div><div class="sp-grid">`;
                    if (outdoor.length && indoor.length) {
                        const sizes = [...new Set(outdoor.map(m => m.size).filter(Boolean))].sort((a, b) => kwOf(a) - kwOf(b));
                        html += sizes.map(s => `<button type="button" class="sp-btn" data-power="${escapeHtml(s)}">${escapeHtml(s)} kW</button>`).join('');
                    } else if (selfContained.length) {
                        const sizes = [...new Set(selfContained.map(m => m.size).filter(Boolean))].sort((a, b) => kwOf(a) - kwOf(b));
                        html += sizes.map(s => `<button type="button" class="sp-btn" data-power-self="${escapeHtml(s)}">${escapeHtml(s)} kW</button>`).join('');
                    } else {
                        html += `<div class="sp-empty">Keine passenden Geräte gefunden.</div>`;
                    }
                    html += `</div><div id="cfgResult"></div>`;
                    body.innerHTML = html;
                    wireNav();

                    body.querySelectorAll('[data-power]').forEach(btn => btn.addEventListener('click', () => {
                        const target = kwOf(btn.dataset.power);
                        const bestOutdoor = [...outdoor].sort((a, b) => Math.abs(kwOf(a.size) - target) - Math.abs(kwOf(b.size) - target))[0];
                        const bestIndoor = [...indoor].sort((a, b) => Math.abs(kwOf(a.size) - target) - Math.abs(kwOf(b.size) - target))[0];
                        const total = (Number(bestOutdoor?.sellingPrice) || 0) + (Number(bestIndoor?.sellingPrice) || 0);
                        body.querySelector('#cfgResult').innerHTML = `
                            <div class="cfg-result-title">Kombination – ${escapeHtml(state.brand)} ${escapeHtml(state.type)}</div>
                            <div class="cfg-grid">${deviceCard(bestIndoor, 'Innengerät')}${deviceCard(bestOutdoor, 'Außengerät')}</div>
                            <div class="cfg-total">Gesamtpreis: <strong>${formatCurrency(total)}</strong></div>
                            <button class="btn btn-primary" id="cfgAddCombo">${icon('plus')} Beide zum Projekt hinzufügen</button>`;
                        body.querySelector('#cfgAddCombo').addEventListener('click', () => app._configuratorAddToProject([bestIndoor, bestOutdoor].filter(Boolean)));
                    }));
                    body.querySelectorAll('[data-power-self]').forEach(btn => btn.addEventListener('click', () => {
                        const target = kwOf(btn.dataset.powerSelf);
                        const best = [...selfContained].sort((a, b) => Math.abs(kwOf(a.size) - target) - Math.abs(kwOf(b.size) - target))[0];
                        body.querySelector('#cfgResult').innerHTML = `
                            <div class="cfg-result-title">${escapeHtml(state.brand)} ${escapeHtml(state.type)}</div>
                            <div class="cfg-grid">${deviceCard(best, state.type)}</div>
                            <div class="cfg-total">Gesamtpreis: <strong>${formatCurrency(best?.sellingPrice || 0)}</strong></div>
                            <button class="btn btn-primary" id="cfgAddCombo">${icon('plus')} Zum Projekt hinzufügen</button>`;
                        body.querySelector('#cfgAddCombo').addEventListener('click', () => app._configuratorAddToProject([best].filter(Boolean)));
                    }));
                }

                // Multi-Split: erst Außengerät (Leistung + Anschlusszahl) wählen, danach
                // NUR dazu passende Innengeräte (gleiche Marke, bauart 'Innengerät
                // Multi-Split') bis zur maximalen Anschlusszahl - nie Single-Split-Geräte.
                function renderMulti() {
                    const outdoor = materials.filter(m => m.manufacturer === state.brand && m.bauart === 'Außengerät Multi-Split');
                    if (!state.outdoorId) {
                        let html = `<div class="sp-label">3. Außengerät wählen</div><div class="cfg-grid">`;
                        html += outdoor.sort((a, b) => kwOf(a.size) - kwOf(b.size)).map(m => `
                            <div class="cfg-card cfg-card-select" data-pick-outdoor="${escapeHtml(String(m.id))}">
                                <div class="cfg-card-name">${escapeHtml(m.name)}</div>
                                <div class="cfg-card-meta"><span>${escapeHtml(m.size || '')} kW</span><span>max. ${maxIGof(m)} Innengeräte</span></div>
                                <div class="cfg-card-price">${formatCurrency(m.sellingPrice || 0)}</div>
                            </div>`).join('');
                        html += `</div>`;
                        if (!outdoor.length) html += `<div class="sp-empty">Keine Multi-Split-Außengeräte für ${escapeHtml(state.brand)} gefunden.</div>`;
                        body.innerHTML = html;
                        wireNav();
                        body.querySelectorAll('[data-pick-outdoor]').forEach(el => el.addEventListener('click', () => {
                            state.outdoorId = el.dataset.pickOutdoor; state.indoorQty = {}; render();
                        }));
                        return;
                    }

                    const ag = materials.find(m => String(m.id) === String(state.outdoorId));
                    const maxIG = maxIGof(ag);
                    const indoorPool = materials.filter(m => m.manufacturer === state.brand && m.bauart === 'Innengerät Multi-Split')
                        .sort((a, b) => kwOf(a.size) - kwOf(b.size));
                    const usedSlots = Object.values(state.indoorQty).reduce((s, q) => s + q, 0);
                    const indoorTotal = indoorPool.reduce((s, m) => s + (Number(state.indoorQty[m.id]) || 0) * (Number(m.sellingPrice) || 0), 0);
                    const total = (Number(ag?.sellingPrice) || 0) + indoorTotal;

                    let html = `
                        <div class="sp-label">4. Passende Innengeräte wählen (${escapeHtml(state.brand)}, nur Multi-Split-kompatibel) <button type="button" class="crumb" id="cfgBackOutdoor" style="margin-left:8px;">‹ anderes Außengerät</button></div>
                        <div class="cfg-grid" style="margin-bottom:10px;">${deviceCard(ag, 'Außengerät (gewählt)')}</div>
                        <div class="cfg-slots">Belegt: <strong>${usedSlots} / ${maxIG}</strong> Innengeräte</div>
                        <div class="cfg-indoor-list">`;
                    indoorPool.forEach(m => {
                        const qty = state.indoorQty[m.id] || 0;
                        const disableAdd = usedSlots >= maxIG;
                        html += `<div class="cfg-indoor-row">
                            <div class="cfg-indoor-name">${escapeHtml(m.name)}<div class="cfg-card-meta"><span>${escapeHtml(m.size || '')} kW</span><span>${formatCurrency(m.sellingPrice || 0)}</span></div></div>
                            <div class="cfg-qty-ctl">
                                <button type="button" class="btn btn-sm btn-outline" data-qty-dec="${escapeHtml(String(m.id))}" ${qty <= 0 ? 'disabled' : ''}>−</button>
                                <span>${qty}</span>
                                <button type="button" class="btn btn-sm btn-outline" data-qty-inc="${escapeHtml(String(m.id))}" ${disableAdd ? 'disabled' : ''}>+</button>
                            </div>
                        </div>`;
                    });
                    html += `</div>`;
                    if (!indoorPool.length) html += `<div class="sp-empty">Keine Multi-Split-Innengeräte für ${escapeHtml(state.brand)} im Katalog.</div>`;
                    html += `<div class="cfg-total">Gesamtpreis: <strong>${formatCurrency(total)}</strong> <small>(Außengerät + ${usedSlots} Innengerät${usedSlots !== 1 ? 'e' : ''})</small></div>`;
                    html += `<button class="btn btn-primary" id="cfgAddCombo" ${usedSlots === 0 ? 'disabled' : ''}>${icon('plus')} Alle zum Projekt hinzufügen</button>`;
                    body.innerHTML = html;
                    wireNav();

                    body.querySelector('#cfgBackOutdoor').addEventListener('click', () => { state.outdoorId = ''; state.indoorQty = {}; render(); });
                    body.querySelectorAll('[data-qty-inc]').forEach(btn => btn.addEventListener('click', () => {
                        const id = btn.dataset.qtyInc;
                        if (usedSlots >= maxIG) return;
                        state.indoorQty[id] = (state.indoorQty[id] || 0) + 1;
                        render();
                    }));
                    body.querySelectorAll('[data-qty-dec]').forEach(btn => btn.addEventListener('click', () => {
                        const id = btn.dataset.qtyDec;
                        state.indoorQty[id] = Math.max(0, (state.indoorQty[id] || 0) - 1);
                        render();
                    }));
                    const addBtn = body.querySelector('#cfgAddCombo');
                    if (addBtn) addBtn.addEventListener('click', () => {
                        const items = [];
                        if (ag) items.push({ m: ag, qty: 1 });
                        indoorPool.forEach(m => { const q = state.indoorQty[m.id] || 0; if (q > 0) items.push({ m, qty: q }); });
                        app._configuratorAddToProject(items.map(i => i.m), items.map(i => i.qty));
                    });
                }

                function wireNav() {
                    body.querySelectorAll('.sp-btn[data-brand]').forEach(btn => btn.addEventListener('click', () => { state.brand = btn.dataset.brand; render(); }));
                    body.querySelectorAll('.sp-btn[data-type]').forEach(btn => btn.addEventListener('click', () => { state.type = btn.dataset.type; state.outdoorId = ''; state.indoorQty = {}; render(); }));
                    const crumbBrand = modal.querySelector('.crumb[data-nav="brand"]');
                    const crumbType = modal.querySelector('.crumb[data-nav="type"]');
                    crumbBrand?.addEventListener('click', () => { state.brand = ''; state.type = ''; state.outdoorId = ''; state.indoorQty = {}; render(); });
                    crumbType?.addEventListener('click', () => { state.type = ''; state.outdoorId = ''; state.indoorQty = {}; render(); });
                }

                render();
            },

            // Fügt eine im Konfigurator zusammengestellte Kombination (Innen+Außen bzw.
            // Außengerät + mehrere Innengeräte) gesammelt einem Projekt hinzu.
            async _configuratorAddToProject(mats, qtys = null) {
                mats = mats.filter(Boolean);
                if (!mats.length) return;
                const projects = (await db.getAll('projects')).filter(p => !['Bezahlt', 'Archiviert', 'Archiv'].includes(p.status))
                    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
                if (projects.length === 0) { showToast('Kein offenes Projekt vorhanden – lege zuerst ein Projekt an.', 'info'); return; }

                const modal = showModal('Kombination zum Projekt hinzufügen', `
                    <div class="form-group"><label>Projekt *</label>
                        <select id="cap_project">${projects.map(p => `<option value="${escapeHtml(String(p.id))}">${escapeHtml(p.title || 'Projekt')}</option>`).join('')}</select>
                    </div>
                    <div class="form-group"><label>Raum (optional)</label><select id="cap_room"><option value="">Projekt gesamt</option></select></div>
                    <div style="font-size:12.5px;color:var(--text-muted);">${mats.length} Position${mats.length !== 1 ? 'en' : ''}: ${mats.map(m => escapeHtml(m.name)).join(', ')}</div>
                `, async (overlay) => {
                    const projectId = parseId(overlay.querySelector('#cap_project').value);
                    const roomId = overlay.querySelector('#cap_room').value || null;
                    if (!projectId) { showToast('Bitte ein Projekt wählen.', 'error'); return; }
                    for (let i = 0; i < mats.length; i++) {
                        const m = mats[i];
                        const qty = qtys ? (qtys[i] || 1) : 1;
                        await db.add('projectMaterials', {
                            projectId, materialId: m.id, roomId: roomId ? parseId(roomId) : null,
                            quantity: qty, unit: m.unit || 'Stk', size: m.size || '',
                            price: matUnitPrice(m, m.unit || 'Stk'), priceIncludesVat: true, note: 'Aus Geräte-Konfigurator'
                        });
                    }
                    overlay.remove();
                    showToast(`${mats.length} Position${mats.length !== 1 ? 'en' : ''} zum Projekt hinzugefügt.`, 'success');
                }, null);
                const loadRooms = async () => {
                    const pid = modal.querySelector('#cap_project').value;
                    const rooms = (await db.getByIndex('rooms', 'projectId', pid)) || [];
                    modal.querySelector('#cap_room').innerHTML = '<option value="">Projekt gesamt</option>' +
                        rooms.map(r => `<option value="${escapeHtml(String(r.id))}">${escapeHtml(r.name || 'Raum')}</option>`).join('');
                };
                modal.querySelector('#cap_project').addEventListener('change', loadRooms);
                loadRooms();
            },

            async openRoomModal(projectId, roomId = null) {
                await loadLearned();
                const room = roomId ? await db.get('rooms', roomId) : null;
                const tech = room?.tech || {};
                const materials = (await db.getAll('materials')).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
                const existingPm = roomId ? ((await db.getByIndex('projectMaterials', 'projectId', projectId)) || []).filter(x => String(x.roomId) === String(roomId)) : [];

                const matOptions = (sel) => materials.map(m => `<option value="${escapeHtml(String(m.id))}" data-unit="${escapeHtml(m.unit || 'Stk')}" ${String(sel) === String(m.id) ? 'selected' : ''}>${escapeHtml(m.name)}${m.size ? ' – ' + escapeHtml(m.size) : ''}</option>`).join('');
                const pmPrice = (x) => {
                    if (x && x.price !== undefined && x.price !== null) return Number(x.price);
                    const m = materials.find(mm => String(mm.id) === String(x?.materialId));
                    return m ? matUnitPrice(m, x?.unit || m.unit || 'Stk') : 0;
                };
                const pmRow = (x = null) => `
                    <div class="pm-row" data-pmid="${x ? escapeHtml(String(x.id)) : ''}">
                        <select class="pmr-mat">${matOptions(x?.materialId)}</select>
                        <input type="number" class="pmr-qty" inputmode="decimal" step="any" min="0" value="${x?.quantity ?? 1}" title="Menge">
                        <select class="pmr-unit">${UNITS.map(u => `<option value="${u}" ${(x?.unit || 'Stk') === u ? 'selected' : ''}>${u}</option>`).join('')}</select>
                        <input type="number" class="pmr-price" inputmode="decimal" step="any" min="0" value="${x ? pmPrice(x) : ''}" title="Preis je Einheit – Änderung wird im Katalog gemerkt" placeholder="€">
                        <button type="button" class="btn btn-sm btn-danger pmr-del">${icon('trash')}</button>
                    </div>`;

                const techGroups = [...new Set(ROOM_TECH_FIELDS.map(f => f.group))];
                const techCards = techGroups.map(g => `
                    <div class="form-card">
                        <div class="form-card-title">${ROOM_GROUP_ICONS[g] || ''} ${g}</div>
                        <div class="survey-grid">
                            ${ROOM_TECH_FIELDS.filter(f => f.group === g).map(f => techFieldInput(f, tech[f.key], 'rt_')).join('')}
                        </div>
                        ${g === 'Leitungen' ? '<div style="font-size:12px;color:var(--accent);font-weight:600;margin-top:6px;">💡 Aus der Rohrlänge wird beim Speichern automatisch passendes Material für diesen Raum vorgeschlagen.</div>' : ''}
                    </div>
                `).join('');

                const modal = showModal(
                    room ? `Raum bearbeiten – ${escapeHtml(room.name || '')}` : 'Neuer Raum',
                    `
                        <div class="form-card">
                            <div class="form-card-title">📐 Raumdaten</div>
                            <div class="form-group"><label>Raumname</label>
                                <input type="text" id="roomName" list="roomNameList" value="${escapeHtml(room?.name || '')}" placeholder="z. B. Wohnzimmer">
                                <datalist id="roomNameList">${[...new Set([...learnedList('roomName'), ...ROOM_NAMES])].map(n => `<option value="${escapeHtml(n)}">`).join('')}</datalist>
                            </div>
                            <div class="form-row-3">
                                <div class="form-group"><label>Länge (m) *</label><input type="number" id="roomLength" inputmode="decimal" step="0.1" min="0" value="${room?.length ?? ''}" placeholder="5.0"></div>
                                <div class="form-group"><label>Breite (m) *</label><input type="number" id="roomWidth" inputmode="decimal" step="0.1" min="0" value="${room?.width ?? ''}" placeholder="4.0"></div>
                                <div class="form-group"><label>Höhe (m)</label><input type="number" id="roomHeight" inputmode="decimal" step="0.1" min="0" value="${room?.height ?? 2.5}"></div>
                            </div>
                            <div class="room-calc" id="roomCalc"></div>
                        </div>

                        ${techCards}

                        <div class="form-card">
                            <div class="form-card-title">📦 Material für diesen Raum</div>
                            <div style="font-size:12.5px;color:var(--text-muted);margin-bottom:10px;">Auswahl aus der Materialdatenbank – Menge und Einheit direkt eingeben.</div>
                            <div id="pmRows">${existingPm.map(x => pmRow(x)).join('')}</div>
                            <button type="button" class="btn btn-sm btn-outline" id="pmAddRow" style="margin-top:8px;">${icon('plus')} Material-Zeile</button>
                            ${materials.length === 0 ? '<div style="font-size:12px;color:var(--warning);margin-top:8px;">Materialdatenbank ist leer – beim Speichern werden vorgeschlagene Materialien automatisch angelegt.</div>' : ''}
                        </div>
                    `,
                    async (overlay) => {
                        const name = overlay.querySelector('#roomName').value.trim() || 'Unbenannt';
                        const length = parseFloat(String(overlay.querySelector('#roomLength').value).replace(',', '.')) || 0;
                        const width = parseFloat(String(overlay.querySelector('#roomWidth').value).replace(',', '.')) || 0;
                        const height = parseFloat(String(overlay.querySelector('#roomHeight').value).replace(',', '.')) || 2.5;
                        if (length <= 0 || width <= 0) { showToast('Länge und Breite müssen größer als 0 sein.', 'error'); return; }

                        // Technische Daten einsammeln
                        const techData = { ...(room?.tech || {}) };
                        for (const f of ROOM_TECH_FIELDS) {
                            const v = techFieldRead(f, overlay, 'rt_');
                            if (v !== undefined) techData[f.key] = v;
                        }

                        let rid = roomId;
                        if (room) {
                            await db.put('rooms', { ...room, name, length, width, height, tech: techData });
                        } else {
                            rid = await db.add('rooms', { projectId, name, length, width, height, tech: techData });
                        }
                        // Häufige Eingaben lernen – ein einziger Settings-Write
                        learnValues([['pipeDimension', techData.pipeDimension], ['insulation', techData.insulation], ['powerCable', techData.powerCable], ['commCable', techData.commCable], ['devModel', techData.devModel], ['devPosition', techData.devPosition], ['roomName', name]]).catch(() => {});

                        // Manuelle Material-Zeilen abgleichen
                        const rows = [...overlay.querySelectorAll('.pm-row')];
                        const keptIds = new Set();
                        const manualMatIds = new Set();
                        const priceLearned = [];
                        for (const r of rows) {
                            const matId = r.querySelector('.pmr-mat').value;
                            const qty = parseFloat(String(r.querySelector('.pmr-qty').value).replace(',', '.'));
                            if (!matId || isNaN(qty) || qty <= 0) continue;
                            manualMatIds.add(String(matId));
                            const unit = r.querySelector('.pmr-unit').value;
                            // Material IMMER frisch aus der DB (Modal-Scope kann veraltet sein)
                            const mat = (await db.get('materials', parseId(matId))) || materials.find(m => String(m.id) === String(matId));
                            const priceRaw = r.querySelector('.pmr-price')?.value;
                            const priceIn = priceRaw === '' || priceRaw === undefined ? null : parseFloat(String(priceRaw).replace(',', '.'));
                            const price = (priceIn !== null && !isNaN(priceIn) && priceIn >= 0) ? priceIn : matUnitPrice(mat, unit);

                            // PREIS MERKEN: geänderter Preis wandert direkt in den Katalog (gleiche Einheit)
                            if (mat && priceIn !== null && !isNaN(priceIn) && priceIn > 0
                                && (mat.unit || 'Stk') === unit && Number(mat.sellingPrice) !== priceIn) {
                                mat.sellingPrice = priceIn;
                                if (!(Number(mat.purchasePrice) > 0)) mat.purchasePrice = priceIn;
                                await db.put('materials', mat);
                                priceLearned.push(mat.name);
                            }

                            const pmid = r.dataset.pmid;
                            if (pmid) {
                                const rec = await db.get('projectMaterials', pmid);
                                if (rec) { rec.materialId = parseId(matId); rec.quantity = qty; rec.unit = unit; rec.price = price; await db.put('projectMaterials', rec); keptIds.add(String(pmid)); }
                            } else {
                                const newId = await db.add('projectMaterials', { projectId, materialId: parseId(matId), roomId: rid, quantity: qty, unit, size: mat?.size || '', price, note: name });
                                keptIds.add(String(newId));
                            }
                        }
                        if (room) {
                            for (const x of existingPm) {
                                if (!keptIds.has(String(x.id))) await db.delete('projectMaterials', x.id);
                            }
                        }

                        // AUTOMATISCHE VORSCHLÄGE aus den Leitungsdaten dieses Raums
                        const auto = await app._applyRoomAutoMaterials(projectId, rid, name, techData, manualMatIds);

                        overlay.remove();
                        showToast(`${room ? 'Raum aktualisiert' : 'Raum angelegt'}${auto > 0 ? ` – ${auto} Materialposition(en) automatisch ergänzt` : ''}.`, 'success');
                        if (priceLearned.length) {
                            showToast(`Neuer Preis im Katalog gemerkt: ${[...new Set(priceLearned)].join(', ')}`, 'success');
                        }
                        app.reloadProject(projectId);
                    },
                    null,
                    { wide: true }
                );

                // Live: Fläche, Volumen, empfohlene Kälteleistung
                const updCalc = () => {
                    const l = parseFloat(String(modal.querySelector('#roomLength').value).replace(',', '.')) || 0;
                    const w = parseFloat(String(modal.querySelector('#roomWidth').value).replace(',', '.')) || 0;
                    const h = parseFloat(String(modal.querySelector('#roomHeight').value).replace(',', '.')) || 2.5;
                    const el = modal.querySelector('#roomCalc');
                    if (l > 0 && w > 0) {
                        const area = l * w;
                        el.innerHTML = `
                            <div class="calc-chip"><span>Fläche</span><strong>${area.toFixed(1)} m²</strong></div>
                            <div class="calc-chip"><span>Volumen</span><strong>${(area * h).toFixed(1)} m³</strong></div>
                            <div class="calc-chip accent"><span>Empf. Kälteleistung</span><strong>${((area * 80) / 1000).toFixed(1)} kW</strong></div>`;
                    } else { el.innerHTML = ''; }
                };
                ['#roomLength', '#roomWidth', '#roomHeight'].forEach(s => modal.querySelector(s).addEventListener('input', updCalc));
                updCalc();

                // Material-Zeilen
                const bindRow = (r) => {
                    r.querySelector('.pmr-del').addEventListener('click', () => r.remove());
                    r.querySelector('.pmr-mat').addEventListener('change', (e) => {
                        r.querySelector('.pmr-unit').value = e.target.selectedOptions[0]?.dataset.unit || 'Stk';
                    });
                };
                modal.querySelectorAll('.pm-row').forEach(bindRow);
                // ---------- Live-Automatik im Formular ----------
                // Rohrlänge tippen -> Kommkabel/Kondensat/Kabelkanal/Stromkabel sofort
                // mitgefüllt (bleiben editierbar: eigene Eingabe stoppt die Automatik)
                const $f = (k) => modal.querySelector('#rt_' + k);
                const autoKeys = ['commCableLength', 'condensateLine', 'cableDuct', 'powerCableLength'];
                for (const k of autoKeys) {
                    const el = $f(k);
                    if (!el) continue;
                    el.dataset.auto = el.value === '' ? '1' : '0';
                    el.addEventListener('input', () => { el.dataset.auto = '0'; });
                }
                $f('pipeLength')?.addEventListener('input', () => {
                    const L = parseFloat(String($f('pipeLength').value).replace(',', '.'));
                    if (!(L > 0)) return;
                    const set = (k, val) => { const el = $f(k); if (el && el.dataset.auto !== '0') { el.value = val; el.dataset.auto = '1'; } };
                    set('commCableLength', L);      // gleiche Strecke bis zum Außengerät
                    set('condensateLine', L);       // Kondensat läuft mit zur Außeneinheit
                    set('cableDuct', L);            // Startwert, bei Bedarf anpassen
                    set('powerCableLength', L);     // gleiche Strecke wie das Rohr
                });
                // Geräte-kW -> Rohrdimensionen vorschlagen (nur wenn noch leer)
                $f('devCapacity')?.addEventListener('input', () => {
                    const kw = parseFloat(String($f('devCapacity').value).replace(',', '.'));
                    const a = modal.querySelector('#rt_pipeDimensionFluessig');
                    const b = modal.querySelector('#rt_pipeDimensionSaug');
                    if (!(kw > 0) || !a || !b || a.value || b.value) return;
                    const dims = kw <= 3.5 ? ['1/4', '3/8'] : kw <= 5.0 ? ['1/4', '1/2'] : kw <= 7.1 ? ['3/8', '5/8'] : ['3/8', '3/4'];
                    a.value = dims[0]; b.value = dims[1];
                });
                // Katalog-Anreicherung: eigene Kupferrohre mit Meterpreis in den Dropdowns markieren
                db.getAll('materials').then(mats => {
                    modal.querySelectorAll('.pipedim-sel option').forEach(opt => {
                        if (!opt.value) return;
                        const kat = app._findKupferrohr(mats, opt.value);
                        if (kat) {
                            const pm = matUnitPrice(kat, 'm');
                            opt.textContent = `${opt.value}  ✓ Lager${pm ? ' · ' + formatCurrency(pm) + '/m' : ''}`;
                        }
                    });
                }).catch(() => {});

                modal.querySelector('#pmAddRow').addEventListener('click', () => {
                    if (materials.length === 0) { showToast('Materialdatenbank ist leer – nutze die automatischen Vorschläge beim Speichern.', 'info'); return; }
                    const wrap = modal.querySelector('#pmRows');
                    const div = document.createElement('div');
                    div.innerHTML = pmRow();
                    const r = div.firstElementChild;
                    wrap.appendChild(r);
                    bindRow(r);
                    r.querySelector('.pmr-unit').value = r.querySelector('.pmr-mat').selectedOptions[0]?.dataset.unit || 'Stk';
                });
            },

            // Material im Katalog sicherstellen (legt fehlende automatisch an)
            // Sucht IMMER zuerst im eigenen Katalog (Stichwörter + Kategorie + Größe).
            // Nur wenn wirklich nichts passt, wird ein Platzhalter angelegt.
            async _ensureCatalogMaterial(name, size, category, unit, allMats = null) {
                const all = allMats || await db.getAll('materials');
                const norm = s => String(s || '').toLowerCase().replace(/[\s.,×x*"']/g, '');
                const n = norm(name), sz = norm(size);

                // Stichwörter je Materialtyp -> findet auch abweichende Schreibweisen
                const KEYS = [
                    { k: ['kommunikationskabel', 'kommkabel', 'steuerkabel', 'busleitung'], cat: ['Kabel', 'Elektromaterial'] },
                    { k: ['stromkabel', 'zuleitung', 'nym', 'speisekabel'], cat: ['Kabel', 'Elektromaterial'] },
                    { k: ['kondensatschlauch', 'kondensatleitung', 'ablaufschlauch'], cat: ['Kondensat', 'Kondensattechnik'] },
                    { k: ['kondensatpumpe', 'hebepumpe'], cat: ['Kondensat', 'Kondensattechnik'] },
                    { k: ['kabelkanalbogen', 'kanalbogen'], cat: ['Elektromaterial', 'Montagematerial'] },
                    { k: ['kabelkanal', 'installationskanal', 'leitungskanal'], cat: ['Elektromaterial', 'Montagematerial'], not: ['bogen'] },
                    { k: ['kupferrohr', 'curohr'], cat: ['Kupferrohr', 'Kupferrohre'] },
                    { k: ['arbeitsleistung', 'montage', 'arbeitszeit'], cat: ['Arbeitszeit'] },
                    { k: ['bigfoot', 'bodenkonsole'], cat: ['Befestigung', 'Montagematerial'] },
                    { k: ['wandkonsole', 'wandhalter'], cat: ['Befestigung', 'Montagematerial'] },
                    { k: ['schwingungsdämpfer', 'schwingungsdampfer', 'gummipuffer'], cat: ['Befestigung', 'Montagematerial'] }
                ];
                const entry = KEYS.find(e => e.k.some(k => n.includes(norm(k))));
                const score = (m) => {
                    const mn = norm(m.name), mc = m.category || '';
                    let s = 0;
                    if (entry) {
                        if (!entry.k.some(k => mn.includes(norm(k)))) return -1;             // falscher Typ
                        if (entry.not && entry.not.some(x => mn.includes(norm(x)))) return -1; // Ausschluss (z.B. Bogen)
                        if (entry.cat.includes(mc) || mc === category) s += 3;
                    } else {
                        if (mn === n) s += 5; else if (mn.includes(n) || n.includes(mn)) s += 2; else return -1;
                        if (mc === category) s += 2;
                    }
                    if (sz && norm(m.size) === sz) s += 4;                                    // exakte Größe (4x1,5)
                    else if (sz && norm(m.size).includes(sz)) s += 2;
                    if (Number(m.sellingPrice) > 0) s += 2;                                   // gepflegter Preis bevorzugt
                    if (Number(m.stock) > 0) s += 1;                                          // auf Lager bevorzugt
                    return s;
                };
                const ranked = all.map(m => ({ m, s: score(m) })).filter(x => x.s >= 0).sort((a, b) => b.s - a.s);
                if (ranked.length) return ranked[0].m;

                // Nichts Passendes im Katalog -> Platzhalter (klar gekennzeichnet)
                const id = await db.add('materials', { name, size: size || '', category, unit, manufacturer: '', articleNumber: '', purchasePrice: 0, sellingPrice: 0, stock: 0, notes: 'Automatisch angelegt – Preis bitte ergänzen' });
                return await db.get('materials', id);
            },

            // Automatische Raum-Materialvorschläge aus den Leitungsdaten (Rohrlänge 6 m ->
            // 6 m Kupferrohr, 6 m Isolierung, 6 m Kondensatschlauch, 7 m Strom-/Komm.-Kabel, 6 m Kanal)
            // Katalog-Kupferrohr zur Dimension finden (nutzt echte Artikel mit Bund-Meterpreis)
            _findKupferrohr(allMats, dim) {
                const d = String(dim).replace(/[^0-9/]/g, '');
                if (!d) return null;
                const cands = allMats.filter(m =>
                    `${m.category || ''} ${m.name || ''}`.toLowerCase().includes('kupferrohr') &&
                    `${m.size || ''} ${m.name || ''}`.includes(d));
                cands.sort((a, b) => {
                    const w = (m) => (`${m.size} ${m.name}`.includes('0.8') || `${m.size} ${m.name}`.includes('0,8') ? 2 : 0) + (Number(m.bundleLength) > 0 ? 1 : 0);
                    return w(b) - w(a);
                });
                return cands[0] || null;
            },

            async _applyRoomAutoMaterials(projectId, roomId, roomName, tech, manualMatIds = new Set()) {
                const num = v => (typeof v === 'number' && v > 0 ? v : 0);
                const L = num(tech.pipeLength);
                const allMats = await db.getAll('materials');
                const wanted = [];   // { mat | (name,size,category,unit), qty }

                if (L > 0) {
                    // Kupferrohr ISOLIERT je Dimension (1/4" + 3/8" = 2 Positionen) - Isolierung
                    // ist enthalten, KEINE separate Rohrisolierungs-Position mehr (Dubletten-Regel)
                    const dims = String(tech.pipeDimension || '').match(/\d\/\d/g) || [];
                    if (dims.length) {
                        for (const d of dims) {
                            const kat = this._findKupferrohr(allMats, d);
                            wanted.push(kat
                                ? { mat: kat, qty: L, unit: 'm' }
                                : { name: `Kupferrohr isoliert ${d}"`, size: d + '"', qty: L, unit: 'm', category: 'Kupferrohre' });
                        }
                    } else {
                        wanted.push({ name: 'Kupferrohr isoliert', size: tech.pipeDimension || '', qty: L, unit: 'm', category: 'Kupferrohre' });
                    }
                    // Automatische Längen: gleiche Strecke wie das Rohr, nur bei Abweichung ändern
                    wanted.push({ name: 'Kondensatschlauch', size: '', qty: num(tech.condensateLine) || L, unit: 'm', category: 'Kondensat' });
                    wanted.push({ name: 'Stromkabel', size: tech.powerCable || '3x1,5', qty: num(tech.powerCableLength) || L, unit: 'm', category: 'Kabel' });
                    wanted.push({ name: 'Kommunikationskabel', size: tech.commCable || '4x1,5', qty: num(tech.commCableLength) || L, unit: 'm', category: 'Kabel' });
                    wanted.push({ name: 'Kabelkanal', size: '', qty: num(tech.cableDuct) || L, unit: 'm', category: 'Elektromaterial' });
                    wanted.push({ name: 'Arbeitsleistung Montage', size: '', qty: 1, unit: 'Stk', category: 'Arbeitszeit' });
                }
                if (tech.condensatePump === true) wanted.push({ name: 'Kondensatpumpe', size: '', qty: 1, unit: 'Stk', category: 'Kondensat' });
                if (tech.devManufacturer) {
                    // Innengerät: zuerst echtes Katalog-Gerät suchen (Modell/Hersteller), sonst generisch
                    const model = String(tech.devModel || '').trim();
                    const dev = allMats.find(m => model && `${m.name || ''}`.toLowerCase().includes(model.toLowerCase()))
                        || allMats.find(m => (m.category === 'Innengeräte' || m.category === 'Klimageräte' || m.category === 'Klimaanlagen')
                            && (m.manufacturer || '').toLowerCase() === String(tech.devManufacturer).toLowerCase()
                            && num(tech.devCapacity) && parseFloat(String(m.size).replace(',', '.')) === num(tech.devCapacity));
                    wanted.push(dev
                        ? { mat: dev, qty: 1, unit: 'Stk' }
                        : { name: `Innengerät ${tech.devManufacturer}`, size: model || (num(tech.devCapacity) ? `${tech.devCapacity} kW` : ''), qty: 1, unit: 'Stk', category: 'Klimaanlagen' });
                }
                if (tech.bigFoot === true) wanted.push({ name: 'Big Foot Konsole', size: '', qty: 1, unit: 'Set', category: 'Befestigung' });
                if (tech.wallBracket === true) wanted.push({ name: 'Wandkonsole Außengerät', size: '', qty: 1, unit: 'Stk', category: 'Befestigung' });
                if (tech.vibrationDampers === true) wanted.push({ name: 'Schwingungsdämpfer', size: '', qty: 1, unit: 'Set', category: 'Befestigung' });
                if (wanted.length === 0) return 0;

                const existing = ((await db.getByIndex('projectMaterials', 'projectId', projectId)) || []).filter(x => String(x.roomId) === String(roomId));
                let added = 0, updated = 0;
                for (const w of wanted) {
                    const mat = w.mat || await this._ensureCatalogMaterial(w.name, w.size, w.category, w.unit, allMats);
                    if (manualMatIds.has(String(mat.id))) continue;   // manuell erfasst -> nicht anfassen
                    const dup = existing.find(x => String(x.materialId) === String(mat.id) && (x.unit || 'Stk') === w.unit);
                    if (dup) {
                        // DUBLETTEN-REGEL: existiert bereits -> Menge aktualisieren statt neu anlegen
                        if (Number(dup.quantity) !== w.qty && String(dup.note || '').includes('automatisch')) {
                            dup.quantity = w.qty;
                            dup.note = `${roomName} – automatisch`;
                            await db.put('projectMaterials', dup);
                            updated++;
                        }
                        continue;
                    }
                    await db.add('projectMaterials', { projectId, materialId: mat.id, roomId, quantity: w.qty, unit: w.unit, size: w.size || mat.size || '', price: matUnitPrice(mat, w.unit), priceIncludesVat: true, note: `${roomName} – automatisch` });
                    added++;
                }
                return added + updated;
            },

            // ---------- Projekt-Modal: intelligente Titel + Datenschutz vor Überschreiben ----------
            async openProjectModal(id = null) {
                const project = id ? await db.get('projects', id) : null;
                const customers = await db.getAll('customers');
                const modal = showModal(
                    id ? 'Projekt bearbeiten' : 'Neues Projekt',
                    `
                        <div class="form-group"><label>Kunde</label>
                            <select id="projCustomer">
                                <option value="">-- Kunde auswählen --</option>
                                ${customers.map(c => `<option value="${escapeHtml(String(c.id))}" ${String(project?.customerId) === String(c.id) ? 'selected' : ''}>${escapeHtml(c.firstName)} ${escapeHtml(c.lastName)}</option>`).join('')}
                            </select>
                        </div>
                        <div class="form-group"><label>Projekttitel *</label>
                            <input type="text" id="projTitle" list="projTitleList" value="${escapeHtml(project?.title || '')}" placeholder="Kunde wählen für Vorschläge...">
                            <datalist id="projTitleList"></datalist>
                        </div>
                        <div class="form-group"><label>Baustellenadresse (falls abweichend)</label><input type="text" id="projSiteAddress" value="${escapeHtml(project?.siteAddress || '')}" placeholder="Straße, PLZ Ort"></div>
                        <div class="form-group"><label>Status</label>
                            <select id="projStatus">${statusOptions(project?.status || 'Besichtigung').map(s => `<option value="${s}" ${(project?.status || 'Besichtigung') === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
                        </div>
                        <div class="form-group"><label>Notizen</label><textarea id="projNotes" rows="3">${escapeHtml(project?.notes || '')}</textarea></div>
                    `,
                    async (overlay) => {
                        const title = overlay.querySelector('#projTitle').value.trim();
                        if (!title) { showToast('Titel ist erforderlich.', 'error'); return; }
                        const data = {
                            ...(project || {}),   // WICHTIG: survey/customData/Termine-Verknüpfungen bleiben erhalten
                            title,
                            customerId: parseId(overlay.querySelector('#projCustomer').value),
                            siteAddress: overlay.querySelector('#projSiteAddress').value.trim(),
                            status: overlay.querySelector('#projStatus').value,
                            notes: overlay.querySelector('#projNotes').value.trim(),
                        };
                        let pid = id;
                        if (id) { await db.put('projects', data); }
                        else { pid = await db.add('projects', data); }
                        overlay.remove();
                        showToast(id ? 'Projekt aktualisiert.' : 'Projekt erstellt.', 'success');
                        app.reloadProject(pid);
                    }
                );

                // Titel-Vorschläge aus Kundennamen
                const custSel = modal.querySelector('#projCustomer');
                const titleList = modal.querySelector('#projTitleList');
                const updateTitles = () => {
                    const c = customers.find(x => String(x.id) === String(custSel.value));
                    const nm = c ? `${c.firstName || ''} ${c.lastName || ''}`.trim() : '';
                    titleList.innerHTML = nm ? PROJECT_TITLE_TYPES.map(t => `<option value="${escapeHtml(t + ' ' + nm)}">`).join('') : '';
                    const inp = modal.querySelector('#projTitle');
                    inp.placeholder = nm ? `z. B. Klimaanlage ${nm}` : 'Kunde wählen für Vorschläge...';
                };
                custSel.addEventListener('change', updateTitles);
                updateTitles();
            },

            // ---------- Projekt löschen: ALLE zugehörigen Daten mitnehmen ----------
            async deleteProject(id) {
                if (!await showConfirm('Projekt und alle zugehörigen Räume, Bilder, Angebote, Materialien, Bestellungen und Termine wirklich löschen?')) return;
                try {
                    for (const r of (await db.getByIndex('rooms', 'projectId', id)) || []) await db.delete('rooms', r.id);
                    for (const i of (await db.getByIndex('images', 'projectId', id)) || []) await db.delete('images', i.id);
                    for (const o of (await db.getByIndex('offers', 'projectId', id)) || []) await db.delete('offers', o.id);
                    for (const x of (await db.getByIndex('projectMaterials', 'projectId', id)) || []) await db.delete('projectMaterials', x.id);
                    for (const b of (await db.getByIndex('orders', 'projectId', id)) || []) await db.delete('orders', b.id);
                    for (const ev of (await db.getByIndex('events', 'projectId', id)) || []) await db.delete('events', ev.id);
                    await db.delete('projects', id);
                    showToast('Projekt vollständig gelöscht.', 'info');
                    app.navigate('projects');
                } catch (e) {
                    showToast('Fehler beim Löschen: ' + e.message, 'error');
                }
            },

            // ---------- Zusatzfelder ----------
            async openFieldModal(entity, fieldId = null) {
                const f = fieldId ? (_ktmFields || []).find(x => x.id === fieldId) : null;
                showModal(
                    f ? 'Feld bearbeiten' : 'Neues Feld',
                    `
                        <div class="form-group"><label>Bezeichnung *</label><input type="text" id="cfLabel" value="${escapeHtml(f?.label || '')}" placeholder="z. B. Anlagentyp, Seriennummer, Garantie bis"></div>
                        <div class="form-row">
                            <div class="form-group"><label>Typ</label><select id="cfType">${FIELD_TYPES.map(t => `<option value="${t.v}" ${f?.type === t.v ? 'selected' : ''}>${t.l}</option>`).join('')}</select></div>
                            <div class="form-group"><label>Maßeinheit (optional)</label><input type="text" id="cfUnit" value="${escapeHtml(f?.unit || '')}" placeholder="z. B. m, kW, kg"></div>
                        </div>
                        <div class="form-group" id="cfOptionsWrap" style="display:${f?.type === 'select' || f?.type === 'multiselect' ? 'block' : 'none'};">
                            <label>Optionen (mit Komma trennen)</label>
                            <input type="text" id="cfOptions" value="${escapeHtml((f?.options || []).join(', '))}" placeholder="z. B. Splitgerät, Multisplit, VRF">
                        </div>
                        <div class="form-row">
                            <div class="form-group"><label>Standardwert (optional)</label><input type="text" id="cfDefault" value="${escapeHtml(f?.defaultValue !== undefined ? String(f.defaultValue) : '')}"></div>
                            <div class="form-group"><label>Pflichtfeld</label><select id="cfRequired"><option value="">Nein</option><option value="1" ${f?.required ? 'selected' : ''}>Ja</option></select></div>
                        </div>
                    `,
                    async (overlay) => {
                        const label = overlay.querySelector('#cfLabel').value.trim();
                        if (!label) { showToast('Bezeichnung ist ein Pflichtfeld.', 'error'); return; }
                        const type = overlay.querySelector('#cfType').value;
                        const all = _ktmFields || [];
                        const entityFields = all.filter(x => x.entity === entity);
                        const def = {
                            id: f?.id || generateUUID(),
                            entity, label, type,
                            unit: overlay.querySelector('#cfUnit').value.trim(),
                            options: (type === 'select' || type === 'multiselect') ? overlay.querySelector('#cfOptions').value.split(',').map(x => x.trim()).filter(Boolean) : [],
                            required: overlay.querySelector('#cfRequired').value === '1',
                            defaultValue: overlay.querySelector('#cfDefault').value.trim(),
                            order: f?.order ?? entityFields.length
                        };
                        const rest = all.filter(x => x.id !== def.id);
                        await saveCustomFields([...rest, def]);
                        overlay.remove();
                        showToast('Feld gespeichert.', 'success');
                        renderFields();
                    }
                ).querySelector('#cfType').addEventListener('change', (e) => {
                    document.getElementById('cfOptionsWrap').style.display = (e.target.value === 'select' || e.target.value === 'multiselect') ? 'block' : 'none';
                });
            },
            async deleteField(fieldId) {
                if (!confirm('Dieses Feld löschen? Bereits gespeicherte Werte bleiben in den Datensätzen erhalten.')) return;
                await saveCustomFields((_ktmFields || []).filter(x => x.id !== fieldId));
                renderFields();
            },
            async moveField(fieldId, dir) {
                const fields = getCustomFields(fieldsActiveEntity);
                const idx = fields.findIndex(f => f.id === fieldId);
                const target = idx + dir;
                if (idx < 0 || target < 0 || target >= fields.length) return;
                [fields[idx], fields[target]] = [fields[target], fields[idx]];
                fields.forEach((f, i) => f.order = i);
                const rest = (_ktmFields || []).filter(x => x.entity !== fieldsActiveEntity);
                await saveCustomFields([...rest, ...fields]);
                renderFields();
            },
            async reorderField(targetId) {
                if (!_dragFieldId || _dragFieldId === targetId) return;
                const fields = getCustomFields(fieldsActiveEntity);
                const from = fields.findIndex(f => f.id === _dragFieldId);
                const to = fields.findIndex(f => f.id === targetId);
                if (from < 0 || to < 0) return;
                const [moved] = fields.splice(from, 1);
                fields.splice(to, 0, moved);
                fields.forEach((f, i) => f.order = i);
                const rest = (_ktmFields || []).filter(x => x.entity !== fieldsActiveEntity);
                _dragFieldId = null;
                await saveCustomFields([...rest, ...fields]);
                renderFields();
            },

            // Zusatzfeld-Werte eines Datensatzes bearbeiten
            async openCustomDataModal(entity, id) {
                await loadCustomization();
                const defs = getCustomFields(entity);
                if (defs.length === 0) {
                    showToast('Für diesen Bereich sind keine Zusatzfelder definiert. Lege sie unter Einstellungen → Felder & Kategorien an.', 'info');
                    return;
                }
                const rec = await db.get(entity, id);
                if (!rec) return;
                const cd = rec.customData || {};
                showModal(
                    'Zusatzfelder',
                    defs.map(f => `<div class="form-group"><label>${escapeHtml(f.label)}${f.required ? ' *' : ''}</label>${customFieldInput(f, cd[f.id])}</div>`).join(''),
                    async (overlay) => {
                        const res = collectCustomFieldValues(overlay, defs);
                        if (res.error) { showToast(res.error, 'error'); return; }
                        rec.customData = { ...(rec.customData || {}), ...res.data };
                        await db.put(entity, rec);
                        overlay.remove();
                        showToast('Zusatzfelder gespeichert.', 'success');
                        app.navigate(app.currentPage, app.currentProjectId);
                    }
                );
            },

            openFieldSettings() { app.navigate('fields'); },

            // ---------- Angebots-Flow ----------
            async createOfferFlow() {
                const projects = await db.getAll('projects');
                if (projects.length === 0) {
                    showToast('Bitte lege zuerst ein Projekt an.', 'info');
                    this.openProjectModal();
                    return;
                }
                showModal(
                    'Angebot erstellen',
                    `
                        <div class="form-group"><label>Für welches Projekt?</label>
                            <select id="ofpProject">
                                ${projects.map(p => `<option value="${escapeHtml(String(p.id))}">${escapeHtml(p.title || 'Unbenannt')}</option>`).join('')}
                            </select>
                        </div>
                    `,
                    async (overlay) => {
                        const pid = parseId(overlay.querySelector('#ofpProject').value);
                        overlay.remove();
                        this.createOffer(pid);
                    }
                );
            },

            // ============================================================
            // ============ PDF: ANGEBOT (Redesign) =======================
            // ============================================================
            // Run one local check at the common preview/download entry point.
            checkOfferBeforePdf(offer, materials, discounts) {
                const blockers = [], warnings = [];
                const lines = Array.isArray(offer.positions) ? offer.positions : [];
                const materialById = new Map((materials || []).map(m => [String(m.id), m]));
                const number = v => {
                    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
                    if (typeof v !== 'string' || !/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(v.trim())) return null;
                    const n=Number(v);
                    return Number.isFinite(n) ? n : null;
                };
                const clean = v => String(v ?? '').trim();
                const hasValue = v => v != null && clean(v) !== '';
                const grouped = new Map();
                let missingPurchase = 0, lineDiscounts = 0;
                if (!lines.length) blockers.push('Keine Angebotspositionen vorhanden.');
                lines.forEach((p, index) => {
                    const row = `Position ${index + 1}${clean(p?.name) ? ' · ' + clean(p.name) : ''}`;
                    if (!p) { blockers.push(row + ': Position fehlt.'); return; }
                    const price = number(p.price), qty = number(p.quantity);
                    const unit = ktmCatalogUnit(p.unit);
                    const disc = hasValue(p.discount) ? number(p.discount) : 0;
                    if (price == null || price < 0) blockers.push(row + ': Verkaufspreis fehlt oder ist ungültig.');
                    else if (price === 0) warnings.push(row + ': Verkaufspreis ist 0 €.');
                    if (!clean(p.unit)) blockers.push(row + ': Einheit fehlt.');
                    if (qty == null || qty <= 0) blockers.push(row + ': Menge fehlt oder ist ungültig.');
                    if (disc == null || disc < 0 || disc > 100) blockers.push(row + ': Positionsrabatt muss zwischen 0 und 100 % liegen.');
                    else if (disc > 0) {
                        lineDiscounts++;
                        if (disc === 100 && price > 0) warnings.push(row + ': Durch 100 % Positionsrabatt kostenlos.');
                    }
                    const material = hasValue(p.materialId) ? materialById.get(String(p.materialId)) : null;
                    if (qty > 0 && !isLaborPos(p) && !ekForOfferPosition(p, material, discounts).known) missingPurchase++;
                    const article = clean(p.articleNumber || material?.articleNumber).toLowerCase();
                    const brand = clean(p.manufacturer || material?.manufacturer).toLowerCase();
                    const item = material ? 'id:' + String(material.id) : hasValue(p.materialId) ? 'id:' + String(p.materialId)
                        : article && brand ? 'sku:' + JSON.stringify([brand, article]) : null;
                    if (item && unit && price > 0 && qty > 0) {
                        const id = JSON.stringify([item, unit]);
                        if (!grouped.has(id)) grouped.set(id, []);
                        const net = p.priceIncludesVat ? price / (1 + posVatRate(p, offer)) : price;
                        grouped.get(id).push({ index: index + 1, net, unit, name: clean(p.name) || clean(material?.name) });
                    }
                });
                for (const group of grouped.values()) {
                    // Same article and unit only; allow equivalent net/gross snapshots rounded to cents.
                    if (Math.max(...group.map(x => x.net)) - Math.min(...group.map(x => x.net)) < 0.01) continue;
                    warnings.push(`Positionen ${group.map(x => x.index).join(', ')}${group[0].name ? ' · ' + group[0].name : ''}: unterschiedliche Netto-Einzelpreise für denselben Artikel und dieselbe Einheit.`);
                }
                const rate = number(offer.discountRate);
                if (offer.discountEnabled && (rate == null || rate < 0 || rate > 100)) blockers.push('Gesamtrabatt ist ungültig.');
                const hasAgreed = hasValue(offer.agreedPrice);
                const agreed = hasAgreed ? number(offer.agreedPrice) : null;
                if (hasAgreed && (agreed == null || agreed < 0)) blockers.push('Der vereinbarte Preis ist ungültig.');
                const totals = blockers.length ? null : recomputeOffer(offer);
                const agreedDiffers = Boolean(totals && agreed != null && Math.abs(agreed - totals.total) > 0.005);
                if (agreedDiffers) warnings.push('Der vereinbarte Preis weicht von der berechneten Angebotssumme ab. Das PDF wird im alten Layout mit beiden Beträgen heruntergeladen; keine Vorschau verfügbar.');
                if (totals && (!Number.isFinite(totals.total) || !Number.isFinite(totals.netAfter))) blockers.push('Angebotssumme ist ungültig.');
                if (totals?.discountEnabled && totals.discountBaseNet <= 0) warnings.push('Der Gesamtrabatt hat in dieser Auswahl keine Wirkung.');
                else if (totals?.discountEnabled && totals.rate === 1) warnings.push('100 % Gesamtrabatt: Die betroffenen Positionen sind kostenlos.');
                return { blockers, warnings, totals: blockers.length ? null : totals, agreed, agreedDiffers, missingPurchase, lineDiscounts };
            },

            async promptExportOfferPDF(offerId) {
                if (this.offerPdfPromptPending || document.querySelector('[data-offer-pdf-check]')) return;
                this.offerPdfPromptPending = true;
                try {
                    const [offer, materials, discounts] = await Promise.all([
                        db.get('offers', offerId), db.getAll('materials'), getDealerDiscounts()
                    ]);
                    if (!offer) { showToast('Angebot nicht gefunden.', 'error'); return; }
                    const check = this.checkOfferBeforePdf(offer, materials, discounts);
                    const upload = (items) => `<ul style="padding-inline-start:1.2em;margin:8px 0;">${items.map(item => '<li>' + escapeHtml(item) + '</li>').join('')}</ul>`;
                    const totals = check.totals;
                    const pct = totals?.discountEnabled ? (totals.rate * 100).toLocaleString('de-AT', { maximumFractionDigits: 2 }) : null;
                    const scope = totals?.discountScope === 'geraete' ? 'Klimageräte'
                        : totals?.discountScope === 'alles' ? 'gesamtes Angebot' : 'Material und Geräte';
                    const buttonGrid = `
                        <p style="font-size:14px;">Soll das PDF die Kundendaten enthalten?</p>
                        <div style="display:grid;gap:8px;">
                            ${check.agreedDiffers ? '' : `<button type="button" class="btn btn-primary" id="pdfVorschauMit">Ansehen (mit Kundendaten)</button>
                            <button type="button" class="btn btn-outline" id="pdfVorschauOhne">Ansehen (ohne Kundendaten)</button>`}
                            <button type="button" class="btn btn-outline" id="pdfWithCustomer">Herunterladen (mit Kundendaten)</button>
                            <button type="button" class="btn btn-outline" id="pdfWithoutCustomer">Herunterladen (ohne Kundendaten)</button>
                        </div>`;
                    const overlay = showModal('Angebotscheck vor dem PDF', `
                        <div data-offer-pdf-check>
                            <p><strong>${escapeHtml(offer.offerNumber || String(offer.id))}</strong></p>
                            ${check.blockers.length ? '<p><strong>Vor dem PDF korrigieren:</strong></p>' + upload(check.blockers) : ''}
                            ${check.warnings.length ? '<p><strong>Bitte prüfen:</strong></p>' + upload(check.warnings) : ''}
                            ${!check.blockers.length && !check.warnings.length ? '<p>Verkaufspreise, Mengen und Einheiten vollständig.</p>' : ''}
                            <p><strong>Gesamtrabatt:</strong> ${pct != null ? escapeHtml(pct + ' % auf ' + scope) :
                                (offer.discountEnabled && !totals ? 'nach Korrektur neu prüfen' : 'kein Gesamtrabatt')}
                                <br><strong>Positionsrabatte:</strong> ${check.lineDiscounts} Position(en)</p>
                            ${totals ? `<p><strong>Netto nach Rabatt:</strong> ${formatCurrency(totals.netAfter)}<br>
                                <strong>USt.:</strong> ${formatCurrency(totals.vatAmount)}<br>
                                <strong>Berechnete Angebotssumme (brutto):</strong> ${formatCurrency(totals.total)}</p>` : ''}
                            ${check.agreed != null && check.agreed >= 0 ? '<p><strong>Vereinbarter Preis (separat):</strong> ' + formatCurrency(check.agreed) + '</p>' : ''}
                            ${check.missingPurchase ? `<p style="color:var(--text-muted);font-size:13px;"><strong>Nur intern:</strong>
                                Einkaufspreis fehlt bei ${check.missingPurchase} Position(en).
                                Dieser Hinweis erscheint nicht im Kunden-PDF.</p>` : ''}
                            ${check.blockers.length || check.warnings.length ? '<p><button type="button" class="btn btn-outline" data-offer-pdf-edit>Angebot bearbeiten</button></p>' : ''}
                            ${check.blockers.length ? '<p>PDF-Vorschau und Download sind bis zur Korrektur gesperrt.</p>' : ''}
                            ${!check.blockers.length && check.warnings.length ? '<p><label><input type="checkbox" data-offer-pdf-confirm> Die Hinweise sind geprüft. Preise wie erfasst ausgeben.</label></p>' : ''}
                            ${check.blockers.length ? '' : buttonGrid}
                        </div>
                    `, null, null);
                    if (!overlay) return;
                    overlay.querySelector('[data-offer-pdf-edit]')?.addEventListener('click', () => {
                        overlay.remove();
                        this.openOfferEdit(offerId);
                    });
                    const ids = ['#pdfVorschauMit', '#pdfVorschauOhne', '#pdfWithCustomer', '#pdfWithoutCustomer'];
                    const buttons = ids.map(id => overlay.querySelector(id)).filter(Boolean);
                    const confirm = overlay.querySelector('[data-offer-pdf-confirm]');
                    if (confirm) {
                        const toggle = () => buttons.forEach(b => { b.disabled = !confirm.checked; });
                        confirm.addEventListener('change', toggle);
                        toggle();
                    }
                    const signature = JSON.stringify(offer);
                    const run = async (preview, withCustomer) => {
                        // Open synchronously while the click can still create a preview tab.
                        const tab = preview ? window.open('', '_blank') : null;
                        if (tab) {
                            try { tab.document.write('<title>Angebot wird erstellt…</title><p>Angebot wird erstellt…</p>'); } catch {}
                        }
                        overlay.remove();
                        try {
                            const latest = await db.get('offers', offerId);
                            if (JSON.stringify(latest) !== signature) {
                                if (tab) tab.close();
                                showToast('Das Angebot wurde geändert. Bitte nochmals prüfen.', 'info');
                                await this.promptExportOfferPDF(offerId);
                                return;
                            }
                            if (check.agreedDiffers) return await this.exportOfferPDF(offerId, false, withCustomer, true);
                            if (!preview) return await this.exportOfferWaehlen(offerId, withCustomer);
                            let layout = 'neu';
                            try { layout = await getSetting('angebotLayout', 'neu'); } catch {}
                            if (layout === 'alt' || typeof app.vorschauAngebotPDF !== 'function') {
                                if (tab) tab.close();
                                showToast('Vorschau gibt es nur im neuen Angebots-Layout – Datei wird geladen.', 'info');
                                return await this.exportOfferPDF(offerId, false, withCustomer, true);
                            }
                            return await app.vorschauAngebotPDF(offerId, withCustomer, tab);
                        } catch (error) {
                            if (tab) tab.close();
                            console.error('PDF-Ausgabe fehlgeschlagen:', error);
                            showToast('Das Angebot konnte nicht als PDF ausgegeben werden.', 'error');
                        }
                    };
                    ids.forEach((id, i) => overlay.querySelector(id)?.addEventListener('click', e => {
                        if (e.currentTarget.disabled || (confirm && !confirm.checked)) return;
                        buttons.forEach(b => { b.disabled = true; });
                        void run(i < 2, i % 2 === 0);
                    }));
                } catch (error) {
                    console.error('Angebotscheck fehlgeschlagen:', error);
                    showToast('Angebot konnte nicht geprüft werden.', 'error');
                } finally {
                    this.offerPdfPromptPending = false;
                }
            },

            // Weiche zwischen dem neuen Angebotslayout (Standard) und dem
            // alten. Das alte bleibt vollstaendig erhalten und ist ueber
            // Einstellungen -> PDF wieder waehlbar - so geht nichts verloren.
            async exportOfferWaehlen(offerId, withCustomer) {
                if (typeof window.jspdf === 'undefined') { showToast('PDF-Bibliothek konnte nicht geladen werden.', 'error'); return; }
                let layout = 'neu';
                try { layout = await getSetting('angebotLayout', 'neu'); } catch (e) { /* Standard */ }
                if (layout === 'alt' || typeof app.exportOfferPDFneu !== 'function') return this.exportOfferPDF(offerId, false, withCustomer, true);
                try {
                    await app.exportOfferPDFneu(offerId, false, withCustomer);
                } catch (e) {
                    // Lieber das alte Layout ausgeben als gar kein Angebot.
                    console.error('Neues Angebotslayout fehlgeschlagen:', e);
                    showToast('Neues Layout fehlgeschlagen – altes Layout wird verwendet.', 'info');
                    return this.exportOfferPDF(offerId, false, withCustomer, true);
                }
            },

            async exportOfferPDF(offerId, share = false, withCustomer = true, download = false) {
                if (typeof window.jspdf === 'undefined') { showToast('PDF-Bibliothek konnte nicht geladen werden.', 'error'); return; }
                const offer = await db.get('offers', offerId);
                if (!offer) { showToast('Angebot nicht gefunden.', 'error'); return; }
                const project = offer.projectId ? await db.get('projects', offer.projectId) : null;
                const customer = withCustomer && offer.customerId ? await db.get('customers', offer.customerId) : null;
                const co = await pdfCompany();

                const { jsPDF } = window.jspdf;
                const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
                const pw = doc.internal.pageSize.getWidth();
                const mx = 16;

                pdfWatermark(doc);
                let y = pdfHeader(doc, co, 'ANGEBOT', [
                    `Nr. ${offer.offerNumber || offer.id}  ·  ${formatDate(offer.offerDate || offer.createdAt)}`,
                    offer.validUntilEnabled && offer.validUntil ? `Gültig bis ${formatDate(offer.validUntil)}` : ''
                ].filter(Boolean));

                const custLines = [];
                if (customer) {
                    const nm = (typeof customerDisplayName === 'function') ? customerDisplayName(customer) : `${customer.firstName || ''} ${customer.lastName || ''}`.trim();
                    if (nm && nm !== '–') custLines.push(nm);
                    if (customer.company && (customer.firstName || customer.lastName)) custLines.push(customer.company);
                    if (customer.street) custLines.push(`${customer.street}${customer.houseNumber ? ' ' + customer.houseNumber : ''}`);
                    if (customer.zip || customer.city) custLines.push(`${customer.zip || ''} ${customer.city || ''}`.trim());
                    if (customer.phone) custLines.push(customer.phone);
                }
                const projLines = [];
                if (project?.title) projLines.push(project.title);
                if (offer.siteAddress) projLines.push(`Baustelle: ${offer.siteAddress}`);
                // Ansprechpartner nur wenn Kundendaten gewünscht
                if (withCustomer && offer.contactPerson) projLines.push(`Ansprechpartner: ${offer.contactPerson}`);
                if (withCustomer && offer.contactPhone) projLines.push(offer.contactPhone);
                if (withCustomer && offer.contactEmail) projLines.push(offer.contactEmail);
                // Info-Boxen: Kunde nur anzeigen wenn withCustomer=true
                if (withCustomer) {
                    if (custLines.length === 0) custLines.push('–');
                    if (projLines.length === 0) projLines.push('–');
                    y = pdfInfoBoxes(doc, y, 'Kunde', custLines, 'Projekt / Baustelle', projLines);
                } else {
                    // Ohne Kundendaten: nur Anlagentyp (Single Split / Multi Split)
                    // aus dem Projekttitel herauslesen
                    const title = project?.title || '';
                    let anlagenTyp = '';
                    if (/multi.?split/i.test(title)) anlagenTyp = 'Multi Split';
                    else if (/single.?split/i.test(title)) anlagenTyp = 'Single Split';
                    else if (/split/i.test(title)) anlagenTyp = title.replace(/\s*[-–]\s*.*$/, '').trim();
                    else anlagenTyp = title.replace(/\s+\S+@\S+|\s+\d{4,}.*$/, '').trim();  // Namen/Nummern entfernen

                    if (anlagenTyp) {
                        doc.setFont('helvetica', 'bold');
                        doc.setFontSize(13);
                        doc.setTextColor(30, 33, 35);
                        doc.text(anlagenTyp, mx, y + 4);
                        y += 12;
                    }
                }

                // Kunde sieht je Position den Endpreis inkl. USt. Positionen mit
                // priceIncludesVat sind bereits brutto; aeltere Netto-Positionen werden
                // NUR fuer die Anzeige hochgerechnet.
                // Arbeitsleistung steht NICHT in der Positionstabelle, sondern als
                // eigene Zeile nach dem Rabatt im Summenblock.
                const _istArbeit = p => (typeof isLaborPos === 'function') ? isLaborPos(p) : false;
                // Zusammengefuehrte Positionen (gleiche materialId+Einheit -> eine Zeile,
                // Mengen addiert) statt der rohen offer.positions - behebt doppelte
                // Zeilen wie zwei "Kabelkanal"-Eintraege mit unterschiedlichem Preis.
                const _RM = (typeof recomputeOffer === 'function') ? recomputeOffer(offer) : null;
                const _quellPositionen = _RM ? _RM.positions : (offer.positions || []);
                const rows = _quellPositionen.filter(p => !_istArbeit(p)).map((p) => {
                    const disc = Number(p.discount) || 0;
                    const unit = (typeof posDisplayPrice === 'function') ? posDisplayPrice(p, offer) : (Number(p.price) || 0);
                    const lineTotal = unit * (Number(p.quantity) || 0) * (1 - disc / 100);
                    const zeile = [
                        '',
                        p.name || '',
                        (p.description || (p.manufacturer ? `${p.manufacturer}${p.articleNumber ? ' · ' + p.articleNumber : ''}` : '')) + (disc > 0 ? ` (−${disc}% Rabatt)` : ''),
                        String(p.quantity),
                        p.unit || 'Stk',
                        formatCurrency(unit),
                        formatCurrency(lineTotal)
                    ];
                    // Kategorie-Badge (GERÄT / MONTAGE / MATERIAL) wird in didDrawCell
                    // gezeichnet - hier nur am Zeilenobjekt mitgegeben, JS-Arrays
                    // erlauben zusaetzliche Properties, autoTable liest nur die Indizes.
                    zeile._tag = pdfKategorieTag(p.category);
                    return zeile;
                });

                doc.autoTable({
                    startY: y,
                    margin: { left: mx, right: mx, bottom: 26 },
                    head: [['', 'Artikel', 'Beschreibung', 'Menge', 'Einh.', 'Einzelpreis', 'Gesamt']],
                    body: rows,
                    ...PDF_TABLE_STYLES,
                    columnStyles: {
                        0: { cellWidth: 20, halign: 'center', textColor: [255, 255, 255], fontSize: 0.1 },
                        1: { cellWidth: 30, fontStyle: 'bold' },
                        3: { cellWidth: 13, halign: 'center' },
                        4: { cellWidth: 11, halign: 'center' },
                        5: { cellWidth: 24, halign: 'right' },
                        6: { cellWidth: 26, halign: 'right', fontStyle: 'bold' }
                    },
                    didDrawCell: (data) => {
                        // Badge ueber die (unsichtbar gerenderte) erste Spalte zeichnen
                        if (data.section !== 'body' || data.column.index !== 0) return;
                        const tag = rows[data.row.index] && rows[data.row.index]._tag;
                        if (!tag) return;
                        const pad = 1.8;
                        const bw = data.cell.width - pad * 2;
                        const bh = Math.min(7.2, data.cell.height - pad * 2);
                        const bx = data.cell.x + pad;
                        const by = data.cell.y + (data.cell.height - bh) / 2;
                        doc.setFillColor(...tag.bg);
                        doc.roundedRect(bx, by, bw, bh, 1.6, 1.6, 'F');
                        doc.setFont('helvetica', 'bold');
                        doc.setFontSize(6.3);
                        doc.setTextColor(...tag.fg);
                        doc.text(tag.label, bx + bw / 2, by + bh / 2 + 1.35, { align: 'center', charSpace: 0.2 });
                    },
                    willDrawPage: () => pdfWatermark(doc),
                    didDrawPage: () => pdfFooterOnce(doc, co)
                });

                let fy = doc.lastAutoTable.finalY + 8;
                fy = pdfNewPageIfNeeded(doc, fy, 60, co);   // 60 statt 45: der Gesamtbetrag-Block ist jetzt groesser (25mm statt 12,5mm)

                const boxW = 92;
                const boxX = pw - mx - boxW;
                doc.setFont('helvetica', 'normal');
                doc.setFontSize(9.2);
                doc.setTextColor(...PDF_INK);
                const _R = _RM || recomputeOffer(offer);
                const summaryRows = [];
                // Positionen sind Endpreise inkl. USt. -> keine Steuerzeile.
                //   Zwischensumme Material - Rabatt + Arbeitsleistung = Gesamt
                // Positions-Rabatte stecken bereits in den Zeilensummen der Tabelle
                // (und stehen je Zeile in der Beschreibung) - eine zusaetzliche
                // Abzugszeile vor der Zwischensumme wuerde doppelt abziehen.
                if (_R.discountEnabled && _R.grossDiscount > 0 && _R.discountScope === 'alles') {
                    // Rabatt wirkt auch auf die Arbeitsleistung -> Arbeit steht VOR dem Rabatt
                    summaryRows.push(['Material und Geräte', formatCurrency(_R.grossMaterial)]);
                    if (_R.grossLabor > 0) summaryRows.push(['Arbeitsleistung Montage', formatCurrency(_R.grossLabor)]);
                    summaryRows.push(['Zwischensumme', formatCurrency(_R.grossMaterial + _R.grossLabor)]);
                    summaryRows.push([discountLabel(_R), `- ${formatCurrency(_R.grossDiscount)}`]);
                } else {
                    summaryRows.push(['Zwischensumme', formatCurrency(_R.grossMaterial)]);
                    if (_R.discountEnabled && _R.grossDiscount > 0) {
                        // Zeigt, worauf der Rabatt wirkt; bei "nur Geraete" zusaetzlich
                        // die Basis, damit der Kunde die Rechnung nachvollziehen kann.
                        if (_R.discountScope === 'geraete') {
                            summaryRows.push(['Klimageräte', formatCurrency(_R.grossDevices)]);
                        }
                        summaryRows.push([discountLabel(_R), `- ${formatCurrency(_R.grossDiscount)}`]);
                    }
                    if (_R.grossLabor > 0) {
                        summaryRows.push(['Arbeitsleistung Montage', formatCurrency(_R.grossLabor)]);
                    }
                }
                summaryRows.forEach(([label, val]) => {
                    doc.text(label, boxX, fy);
                    doc.text(val, pw - mx, fy, { align: 'right' });
                    fy += 6.2;
                });
                fy += 2;
                // Gesamtbetrag als grosser Block - Label klein oben, Betrag gross darunter.
                // Das ist die einzige starke Hervorhebung auf der Seite, bewusst so.
                const heroH = 25;
                doc.setFillColor(...PDF_TEAL);
                doc.roundedRect(boxX, fy - 6, boxW, heroH, 3, 3, 'F');
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(8.6);
                doc.setTextColor(...PDF_ONBAND);
                doc.text('GESAMTBETRAG', boxX + boxW - 6, fy + 1.6, { align: 'right', charSpace: 0.6 });
                doc.setFontSize(19);
                doc.setTextColor(255, 255, 255);
                doc.text(formatCurrency(_R.total), boxX + boxW - 6, fy + 13.5, { align: 'right' });
                fy += heroH + 6;

                // Vereinbarter Preis (telefonisch abweichend vom Angebot)
                const _agreed = (offer.agreedPrice != null && offer.agreedPrice !== '') ? Number(offer.agreedPrice) : null;
                if (_agreed != null && Math.abs(_agreed - _R.total) > 0.005) {
                    doc.setFillColor(...PDF_LIGHT);
                    doc.roundedRect(boxX, fy - 5.5, boxW, 12.5, 2.5, 2.5, 'F');
                    doc.setFont('helvetica', 'bold');
                    doc.setFontSize(11);
                    doc.setTextColor(...PDF_TEAL);
                    doc.text('Vereinbarter Preis', boxX + 4, fy + 2.3);
                    doc.text(formatCurrency(_agreed), pw - mx - 4, fy + 2.3, { align: 'right' });
                    fy += 15;
                    doc.setTextColor(0, 0, 0);
                }

                // Zahlungshinweis + Zusatzfelder des Projekts
                doc.setFont('helvetica', 'italic');
                doc.setFontSize(8.5);
                doc.setTextColor(...PDF_GRAY);
                doc.text(co.paymentTerms, mx, fy, { maxWidth: pw - mx * 2 });
                fy += 9;

                const projDefs = getCustomFields('projects');
                const cd = project?.customData || {};
                const cdRows = projDefs
                    .map(f => {
                        const v = cd[f.id];
                        if (v === undefined || v === '' || v === null || (Array.isArray(v) && v.length === 0)) return null;
                        const disp = v === true ? 'Ja' : v === false ? 'Nein' : Array.isArray(v) ? v.join(', ') : String(v);
                        return [f.label, disp + (f.unit ? ' ' + f.unit : '')];
                    })
                    .filter(Boolean);
                if (cdRows.length) {
                    fy = pdfNewPageIfNeeded(doc, fy, 12 + cdRows.length * 7, co);
                    doc.autoTable({
                        startY: fy,
                        margin: { left: mx, right: mx, bottom: 26 },
                        head: [['Weitere Angaben', '']],
                        body: cdRows,
                        ...PDF_TABLE_STYLES,
                        willDrawPage: () => pdfWatermark(doc),
                    didDrawPage: () => pdfFooterOnce(doc, co)
                    });
                }

                pdfFooterOnce(doc, co);
                const offerFileName = `${offer.offerNumber || ('Angebot_' + offer.id)}_${customer?.lastName || 'Kunde'}.pdf`;
                if (share) {
                    await sharePdfDoc(doc, offerFileName, 'Angebot ' + (offer.offerNumber || ''));
                } else if (download) {
                    doc.save(offerFileName);
                } else {
                    this._showPdfPreview(doc, offerFileName, 'Angebot ' + (offer.offerNumber || ''));
                }
            },

            // Zeigt ein PDF an. Am Handy zuverlässig über einen neuen Tab
            // (iframe-PDF-Vorschau funktioniert auf Android/iOS oft nicht),
            // am Desktop als eingebettete Vorschau.
            _showPdfPreview(doc, fileName, title) {
                let blob, url;
                try { blob = doc.output('blob'); url = URL.createObjectURL(blob); }
                catch (e) { try { doc.save(fileName); } catch (e2) {} return; }

                const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
                if (isMobile) {
                    // Am Handy zuverlässig über einen echten Öffnen-Link (window.open
                    // wird nach dem PDF-Erzeugen meist blockiert).
                    this._pdfLinkFallback(url, doc, fileName, title);
                    return;
                }

                // Desktop: eingebettete Vorschau
                const overlay = document.createElement('div');
                overlay.className = 'pdf-preview-overlay';
                overlay.innerHTML = `
                    <div class="pdf-preview">
                        <div class="pdf-preview-bar">
                            <span class="pdf-preview-title">${escapeHtml(title || 'Vorschau')}</span>
                            <div class="pdf-preview-actions">
                                <button class="btn btn-sm btn-outline" data-act="open">↗ In neuem Tab</button>
                                <button class="btn btn-sm btn-outline" data-act="download">${icon('pdf')} Speichern</button>
                                <button class="btn btn-sm btn-outline" data-act="share">📤 Teilen</button>
                                <button class="btn btn-sm btn-danger" data-act="close">✕</button>
                            </div>
                        </div>
                        <iframe class="pdf-preview-frame" src="${url}" title="PDF-Vorschau"></iframe>
                    </div>`;
                document.body.appendChild(overlay);
                const close = () => { overlay.remove(); setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) {} }, 500); };
                overlay.querySelector('[data-act="close"]').addEventListener('click', close);
                overlay.querySelector('[data-act="open"]').addEventListener('click', () => window.open(url, '_blank'));
                overlay.querySelector('[data-act="download"]').addEventListener('click', () => doc.save(fileName));
                overlay.querySelector('[data-act="share"]').addEventListener('click', () => sharePdfDoc(doc, fileName, title));
                overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
            },

            // Fallback, wenn window.open blockiert wird: klarer Knopf zum Öffnen.
            _pdfLinkFallback(url, doc, fileName, title) {
                const overlay = document.createElement('div');
                overlay.className = 'pdf-preview-overlay';
                overlay.innerHTML = `
                    <div class="pdf-link-box">
                        <div class="pdf-link-title">${escapeHtml(title || 'Angebot')}</div>
                        <a class="btn btn-primary" href="${url}" target="_blank" rel="noopener" data-act="open" style="width:100%;justify-content:center;">📄 Angebot öffnen</a>
                        <button class="btn btn-outline" data-act="download" style="width:100%;justify-content:center;">${icon('pdf')} Als Datei speichern</button>
                        <button class="btn btn-outline" data-act="share" style="width:100%;justify-content:center;">📤 Teilen (WhatsApp, E-Mail)</button>
                        <button class="btn btn-outline" data-act="close" style="width:100%;justify-content:center;">Schließen</button>
                    </div>`;
                document.body.appendChild(overlay);
                const close = () => { overlay.remove(); setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) {} }, 60000); };
                overlay.querySelector('[data-act="download"]').addEventListener('click', () => doc.save(fileName));
                overlay.querySelector('[data-act="share"]').addEventListener('click', () => sharePdfDoc(doc, fileName, title));
                overlay.querySelector('[data-act="close"]').addEventListener('click', close);
                overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
            },

            // ============================================================
            // ============ PDF: MATERIALBESTELLUNG mit Skizze ============
            // ============================================================
            async exportOrderPDF(orderId) {
                const order = await db.get('orders', orderId);
                if (!order) { showToast('Bestellung nicht gefunden.', 'error'); return; }
                // Vorab fragen, was auf die Liste soll
                showModal('Bestellliste – was soll drauf?', `
                    <div style="font-size:13px;color:var(--text-secondary);margin-bottom:10px;">Wähle, was auf der Materialliste erscheinen soll:</div>
                    <label class="ord-opt-row"><input type="checkbox" id="optCustomer"> Kundenname & Adresse</label>
                    <label class="ord-opt-row"><input type="checkbox" id="optProject"> Projektname</label>
                    <label class="ord-opt-row"><input type="checkbox" id="optSupplier" checked> Lieferant</label>
                    <label class="ord-opt-row"><input type="checkbox" id="optRooms" checked> Raum / Bereich (Spalte)</label>
                `, async (overlay) => {
                    const opts = {
                        customer: overlay.querySelector('#optCustomer').checked,
                        project: overlay.querySelector('#optProject').checked,
                        supplier: overlay.querySelector('#optSupplier').checked,
                        rooms: overlay.querySelector('#optRooms').checked
                    };
                    overlay.remove();
                    await this._buildOrderPDF(orderId, opts);
                }, { okText: 'Liste erstellen' });
            },

            async _buildOrderPDF(orderId, opts = {}) {
                if (typeof window.jspdf === 'undefined') { showToast('PDF-Bibliothek konnte nicht geladen werden.', 'error'); return; }
                const order = await db.get('orders', orderId);
                if (!order) { showToast('Bestellung nicht gefunden.', 'error'); return; }
                const project = order.projectId ? await db.get('projects', order.projectId) : null;
                const customer = project?.customerId ? await db.get('customers', project.customerId) : null;
                const rooms = project ? ((await db.getByIndex('rooms', 'projectId', project.id)) || []) : [];
                const pm = project ? ((await db.getByIndex('projectMaterials', 'projectId', project.id)) || []) : [];
                const materials = await db.getAll('materials');
                const co = await pdfCompany();

                const { jsPDF } = window.jspdf;
                const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
                const pw = doc.internal.pageSize.getWidth();
                const mx = 16;

                pdfWatermark(doc);
                let y = pdfHeader(doc, co, 'MATERIALBESTELLUNG', [
                    `${formatDate(order.date || order.createdAt)}  ·  Status: ${order.status || 'Offen'}`
                ]);

                // Info-Boxen nur zeigen, wenn gewünscht
                const custLines = (opts.customer && customer) ? [
                    (typeof customerDisplayName === 'function') ? customerDisplayName(customer) : `${customer.firstName || ''} ${customer.lastName || ''}`.trim(),
                    opts.customer && customer.company ? customer.company : '',
                    [customer.street, customer.city].filter(Boolean).join(', '),
                    customer.phone || ''
                ].filter(Boolean) : null;
                const infoLines = [
                    opts.project ? (project ? `Projekt: ${project.title || ''}` : 'Ohne Projekt') : '',
                    opts.supplier ? `Lieferant: ${order.supplier || '–'}` : '',
                    order.notes ? `Notiz: ${order.notes}` : ''
                ].filter(Boolean);
                if (custLines || infoLines.length) {
                    y = pdfInfoBoxes(doc, y, custLines ? 'Kunde' : '', custLines || [''], infoLines.length ? 'Bestellung' : '', infoLines.length ? infoLines : ['']);
                }

                // WICHTIG: die tatsächlich bestellten Artikel (deine Auswahl) nutzen,
                // nicht automatisch alle Projekt-Materialien.
                const orderedLines = String(order.items || '').split('\n').map(l => l.trim()).filter(Boolean);
                let head, body;
                if (orderedLines.length > 0) {
                    if (opts.rooms) {
                        head = [['Nr.', 'Artikel', 'Raum / Bereich']];
                        body = orderedLines.map((l, i) => {
                            // Raum aus [ ... ] am Ende herauslösen
                            const m = l.match(/^(.*?)\s*\[([^\]]+)\]\s*$/);
                            return m ? [String(i + 1), m[1].trim(), m[2].trim()] : [String(i + 1), l, ''];
                        });
                    } else {
                        head = [['Nr.', 'Artikel']];
                        body = orderedLines.map((l, i) => [String(i + 1), l.replace(/\s*\[[^\]]+\]\s*$/, '').trim()]);
                    }
                } else if (pm.length > 0) {
                    head = [['Nr.', 'Material', 'Größe', 'Menge', 'Einheit', 'Raum / Bereich', 'Bemerkung']];
                    body = pm.map((x, i) => {
                        const mat = materials.find(m => String(m.id) === String(x.materialId));
                        const room = rooms.find(r => String(r.id) === String(x.roomId));
                        return [String(i + 1), mat?.name || x.name || 'Material', x.size || mat?.size || '–', String(x.quantity ?? ''), x.unit || mat?.unit || 'Stk', room?.name || 'Gesamt', x.note || ''];
                    });
                } else {
                    head = [['Nr.', 'Artikel']];
                    body = [];
                }

                doc.autoTable({
                    startY: y,
                    margin: { left: mx, right: mx, bottom: 26 },
                    head, body,
                    ...PDF_TABLE_STYLES,
                    columnStyles: (head[0].length > 3) ? {
                        0: { cellWidth: 9, halign: 'center' },
                        3: { cellWidth: 15, halign: 'center' },
                        4: { cellWidth: 16, halign: 'center' }
                    } : { 0: { cellWidth: 10, halign: 'center' } },
                    willDrawPage: () => pdfWatermark(doc),
                    didDrawPage: () => pdfFooterOnce(doc, co)
                });

                let fy = doc.lastAutoTable.finalY + 10;

                // Aufstellungsplan / Projektskizze nur, wenn Räume gewünscht sind
                if (opts.rooms && rooms.length > 0) {
                    fy = pdfNewPageIfNeeded(doc, fy, 70, co);
                    fy = pdfRoomSketch(doc, rooms, mx, fy, pw - mx * 2);
                }

                pdfFooterOnce(doc, co);
                doc.save(`Bestellung_${(order.supplier || 'Lieferant').replace(/\s+/g, '_')}_${(order.date || '').replaceAll('-', '')}.pdf`);
                showToast('Bestellung als PDF exportiert.', 'success');
            },

            // ============================================================
            // ============ PDF: PROJEKTÜBERSICHT =========================
            // ============================================================
            async exportProjectOverviewPDF(projectId) {
                if (typeof window.jspdf === 'undefined') { showToast('PDF-Bibliothek konnte nicht geladen werden.', 'error'); return; }
                const project = await db.get('projects', projectId);
                if (!project) return;
                const customer = project.customerId ? await db.get('customers', project.customerId) : null;
                const rooms = (await db.getByIndex('rooms', 'projectId', projectId)) || [];
                const pm = (await db.getByIndex('projectMaterials', 'projectId', projectId)) || [];
                const images = (await db.getByIndex('images', 'projectId', projectId)) || [];
                const materials = await db.getAll('materials');
                const cooling = calculateCoolingCapacity(rooms);
                const s = project.survey || {};
                const co = await pdfCompany();

                const { jsPDF } = window.jspdf;
                const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
                const pw = doc.internal.pageSize.getWidth();
                const ph = doc.internal.pageSize.getHeight();
                const mx = 16;

                const sectionTitle = (y, txt) => {
                    doc.setFillColor(...PDF_TEAL);
                    doc.roundedRect(mx, y, pw - mx * 2, 8.5, 1.8, 1.8, 'F');
                    doc.setFont('helvetica', 'bold');
                    doc.setFontSize(10);
                    doc.setTextColor(255, 255, 255);
                    doc.text(txt, mx + 4, y + 5.8);
                    return y + 12.5;
                };

                // ===================== DECKBLATT =====================
                pdfWatermark(doc);
                // Logo / Firmenname oben links, sauber ausgerichtet
                let topY = 22;
                if (co.logo) {
                    try {
                        const p = doc.getImageProperties(co.logo);
                        const h = 16, w = (p.width / p.height) * h;
                        doc.addImage(co.logo, p.fileType || 'PNG', mx, topY - 8, w, h);
                    } catch (e) { /* optional */ }
                } else if (co.name) {
                    doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(...PDF_INK);
                    doc.text(co.name, mx, topY);
                }
                doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...PDF_GRAY);
                [co.address, [co.phone, co.email].filter(Boolean).join('  ·  ')].filter(Boolean).forEach((l, i) => {
                    doc.text(l, pw - mx, 16 + i * 4.2, { align: 'right' });
                });

                // Titelblock mittig
                doc.setDrawColor(...PDF_TEAL); doc.setLineWidth(1);
                doc.line(mx, 66, pw - mx, 66);
                doc.setFont('helvetica', 'bold'); doc.setFontSize(26); doc.setTextColor(...PDF_TEAL);
                doc.text('PROJEKTÜBERSICHT', mx, 80);
                doc.setFontSize(15); doc.setTextColor(...PDF_INK);
                doc.text(String(project.title || 'Projekt'), mx, 91, { maxWidth: pw - mx * 2 });
                doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...PDF_GRAY);
                doc.text(`Technische Dokumentation  ·  ${formatDate(new Date().toISOString())}  ·  Status: ${project.status || 'Neu'}`, mx, 100);
                doc.setDrawColor(...PDF_TEAL); doc.setLineWidth(0.4);
                doc.line(mx, 106, pw - mx, 106);

                // Eckdaten-Boxen
                let y = 116;
                const custLines = customer ? [
                    `${customer.firstName || ''} ${customer.lastName || ''}`.trim(),
                    customer.company || '',
                    [customer.street, customer.city].filter(Boolean).join(', '),
                    [customer.phone, customer.email].filter(Boolean).join('  ·  ')
                ].filter(Boolean) : ['–'];
                const totalMeters = pm.filter(x => (x.unit || '') === 'm').reduce((sum, x) => sum + (Number(x.quantity) || 0), 0);
                const totalCost = pm.reduce((sum, x) => {
                    const mat = materials.find(m => String(m.id) === String(x.materialId));
                    const price = x.price !== undefined && x.price !== null ? Number(x.price) : matUnitPrice(mat, x.unit || mat?.unit || 'Stk');
                    return sum + (Number(x.quantity) || 0) * price;
                }, 0);
                const keyLines = [
                    `Räume: ${rooms.length}   ·   Materialpositionen: ${pm.length}`,
                    cooling.details.length ? `Gesamtleistung (empf.): ${cooling.recommendation} kW  (Last ${cooling.totalKW} kW)` : '',
                    totalMeters > 0 ? `Gesamtlänge Leitungen/Kanäle: ${Math.round(totalMeters * 10) / 10} m` : '',
                    totalCost > 0 ? `Materialwert: ${formatCurrency(totalCost)}` : ''
                ].filter(Boolean);
                y = pdfInfoBoxes(doc, y, 'Kunde', custLines, 'Kennzahlen', keyLines);
                if (project.siteAddress) {
                    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...PDF_INK);
                    doc.text(`Baustelle: ${project.siteAddress}`, mx, y); y += 6;
                }
                // Deckblatt-Flocke unten dezent + Fußband
                doc.setFillColor(...PDF_TEAL);
                doc.rect(0, ph - 14, pw, 14, 'F');
                doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(255, 255, 255);
                doc.text((co.name || 'Kältetechnik Manager') + '  ·  Kälte- & Klimatechnik', mx, ph - 5.5);

                // ===================== INHALTSSEITEN =====================
                doc.addPage();
                pdfWatermark(doc);
                y = 18;

                // Räume
                if (rooms.length) {
                    y = sectionTitle(y, 'RAUMÜBERSICHT & KÄLTELEISTUNG');
                    doc.autoTable({
                        startY: y,
                        margin: { left: mx, right: mx, bottom: 26 },
                        head: [['Raum', 'L (m)', 'B (m)', 'H (m)', 'Fläche (m²)', 'Volumen (m³)', 'Empf. kW']],
                        body: rooms.map(r => {
                            const area = (r.length || 0) * (r.width || 0);
                            return [r.name || 'Raum', String(r.length || 0), String(r.width || 0), String(r.height || 2.5), area.toFixed(1), (area * (r.height || 2.5)).toFixed(1), ((area * 80) / 1000).toFixed(1)];
                        }),
                        foot: cooling.details.length ? [['Gesamt', '', '', '', '', '', `${cooling.recommendation} kW`]] : undefined,
                        footStyles: { fillColor: PDF_LIGHT, textColor: PDF_TEAL, fontStyle: 'bold' },
                        ...PDF_TABLE_STYLES,
                        willDrawPage: () => pdfWatermark(doc),
                        didDrawPage: () => pdfFooterOnce(doc, co)
                    });
                    y = doc.lastAutoTable.finalY + 9;
                }

                // Technische Daten je Raum (der Raum ist die technische Einheit)
                for (const r of rooms) {
                    const t = r.tech || {};
                    const rows = ROOM_TECH_FIELDS
                        .map(f => {
                            const v = t[f.key];
                            if (v === '' || v === null || v === undefined || v === false || v === 0) return null;
                            return [f.label, (v === true ? 'Ja' : String(v)) + (f.unit && v !== true ? ' ' + f.unit : '')];
                        })
                        .filter(Boolean);
                    if (!rows.length) continue;
                    y = pdfNewPageIfNeeded(doc, y, 26, co);
                    y = sectionTitle(y, `RAUM: ${String(r.name || 'RAUM').toUpperCase()}  ·  ${r.length}×${r.width}×${r.height || 2.5} m`);
                    doc.autoTable({
                        startY: y,
                        margin: { left: mx, right: mx, bottom: 26 },
                        body: rows,
                        ...PDF_TABLE_STYLES,
                        columnStyles: { 0: { cellWidth: 62, fontStyle: 'bold', textColor: PDF_TEAL } },
                        willDrawPage: () => pdfWatermark(doc),
                        didDrawPage: () => pdfFooterOnce(doc, co)
                    });
                    y = doc.lastAutoTable.finalY + 7;
                }

                // Besichtigung (allgemeine Projektdaten)
                const svRows = SURVEY_FIELDS
                    .map(f => {
                        const v = s[f.key];
                        if (v === '' || v === null || v === undefined || v === false || v === 0) return null;
                        return [f.label, (v === true ? 'Ja' : String(v)) + (f.unit && v !== true ? ' ' + f.unit : '')];
                    })
                    .filter(Boolean);
                if (svRows.length) {
                    y = pdfNewPageIfNeeded(doc, y, 24, co);
                    y = sectionTitle(y, 'BESICHTIGUNG – ALLGEMEIN');
                    doc.autoTable({
                        startY: y,
                        margin: { left: mx, right: mx, bottom: 26 },
                        body: svRows,
                        ...PDF_TABLE_STYLES,
                        columnStyles: { 0: { cellWidth: 62, fontStyle: 'bold', textColor: PDF_TEAL } },
                        willDrawPage: () => pdfWatermark(doc),
                        didDrawPage: () => pdfFooterOnce(doc, co)
                    });
                    y = doc.lastAutoTable.finalY + 9;
                }

                // Material inkl. Preise + Summe
                if (pm.length) {
                    y = pdfNewPageIfNeeded(doc, y, 24, co);
                    y = sectionTitle(y, 'MATERIALLISTE');
                    doc.autoTable({
                        startY: y,
                        margin: { left: mx, right: mx, bottom: 26 },
                        head: [['Material', 'Größe', 'Menge', 'Einh.', 'Raum', 'Preis', 'Gesamt']],
                        body: pm.map(x => {
                            const mat = materials.find(m => String(m.id) === String(x.materialId));
                            const room = rooms.find(r => String(r.id) === String(x.roomId));
                            const price = x.price !== undefined && x.price !== null ? Number(x.price) : matUnitPrice(mat, x.unit || mat?.unit || 'Stk');
                            return [mat?.name || x.name || 'Material', x.size || mat?.size || '–', String(x.quantity ?? ''), x.unit || 'Stk', room?.name || 'Gesamt', formatCurrency(price), formatCurrency((Number(x.quantity) || 0) * price)];
                        }),
                        foot: [['Gesamtsumme', '', '', '', '', '', formatCurrency(totalCost)]],
                        footStyles: { fillColor: PDF_TEAL, textColor: 255, fontStyle: 'bold' },
                        ...PDF_TABLE_STYLES,
                        columnStyles: { 2: { halign: 'center', cellWidth: 14 }, 3: { halign: 'center', cellWidth: 13 }, 5: { halign: 'right', cellWidth: 21 }, 6: { halign: 'right', cellWidth: 23, fontStyle: 'bold' } },
                        willDrawPage: () => pdfWatermark(doc),
                        didDrawPage: () => pdfFooterOnce(doc, co)
                    });
                    y = doc.lastAutoTable.finalY + 9;
                }

                // Zusatzfelder
                const projDefs = getCustomFields('projects');
                const cd = project.customData || {};
                const cdRows = projDefs
                    .map(f => {
                        const v = cd[f.id];
                        if (v === undefined || v === '' || v === null || (Array.isArray(v) && v.length === 0)) return null;
                        const disp = v === true ? 'Ja' : v === false ? 'Nein' : Array.isArray(v) ? v.join(', ') : String(v);
                        return [f.label, disp + (f.unit ? ' ' + f.unit : '')];
                    })
                    .filter(Boolean);
                if (cdRows.length) {
                    y = pdfNewPageIfNeeded(doc, y, 24, co);
                    y = sectionTitle(y, 'ZUSATZFELDER');
                    doc.autoTable({
                        startY: y,
                        margin: { left: mx, right: mx, bottom: 26 },
                        body: cdRows,
                        ...PDF_TABLE_STYLES,
                        columnStyles: { 0: { cellWidth: 62, fontStyle: 'bold', textColor: PDF_TEAL } },
                        willDrawPage: () => pdfWatermark(doc),
                        didDrawPage: () => pdfFooterOnce(doc, co)
                    });
                    y = doc.lastAutoTable.finalY + 9;
                }

                // Grundriss / Aufstellungsplan
                if (rooms.length) {
                    y = pdfNewPageIfNeeded(doc, y, 95, co);
                    const hasPlan = project.plan && Array.isArray(project.plan.items) && project.plan.items.length > 0;
                    y = sectionTitle(y, hasPlan ? 'GRUNDRISS / PLANUNG' : 'AUFSTELLUNGSPLAN (SCHEMATISCH)');
                    if (hasPlan) y = pdfPlanDrawing(doc, project.plan, rooms, mx, y, pw - mx * 2);
                    else y = pdfRoomSketch(doc, rooms, mx, y, pw - mx * 2, '');
                }

                // Bilder (max. 6, 2 pro Zeile)
                if (images.length) {
                    y = pdfNewPageIfNeeded(doc, y, 70, co);
                    y = sectionTitle(y, 'PROJEKTBILDER');
                    const imgW = (pw - mx * 2 - 6) / 2;
                    let col = 0;
                    for (const img of images.slice(0, 6)) {
                        try {
                            const p = doc.getImageProperties(img.data);
                            const h = Math.min((p.height / p.width) * imgW, 70);
                            y = pdfNewPageIfNeeded(doc, y, h + 10, co);
                            const x = mx + col * (imgW + 6);
                            doc.addImage(img.data, p.fileType || 'JPEG', x, y, imgW, h);
                            doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...PDF_GRAY);
                            doc.text(`${img.category || 'Bild'}${img.label ? ' – ' + img.label : ''}`, x, y + h + 4);
                            col = 1 - col;
                            if (col === 0) y += h + 9;
                            else if (img === images.slice(0, 6)[images.slice(0, 6).length - 1]) y += h + 9;
                        } catch (e) { /* Bild überspringen */ }
                    }
                }

                pdfFooterOnce(doc, co);
                doc.save(`Projektuebersicht_${(project.title || 'Projekt').replace(/[^\wäöüÄÖÜß-]+/g, '_')}.pdf`);
                showToast('Projektübersicht als PDF exportiert.', 'success');
            }
        });

