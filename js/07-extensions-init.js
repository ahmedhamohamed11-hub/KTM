

        // ============================================================
        // ============ APP-ERWEITERUNGEN =============================
        // ============================================================
        const ktmV2Extensions = Object.assign({}, planApplyExtensions, invoiceExtensions, {
            // ---------- Bestellungen ----------
            async openOrderModal(id = null, presetProjectId = null, presetItems = '', presetLines = null) {
                const order = id ? await db.get('orders', id) : null;
                const projects = await db.getAll('projects');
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
                    const projLineList = [...agg.values()].map(a => {
                        const line = `${fmtQty(a.qty)} ${a.unit} ${a.name}${a.size ? ' ' + a.size : ''}`;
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
            async openProjectMaterialModal(id = null, projectId = null, presetRoomId = null, preselectedId = null) {
                const pm = id ? await db.get('projectMaterials', id) : null;
                const pid = pm?.projectId ?? projectId;
                const materials = (await db.getAll('materials')).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
                const rooms = (await db.getByIndex('rooms', 'projectId', pid)) || [];

                if (materials.length === 0) {
                    showToast('Bitte lege zuerst Materialien in der Materialdatenbank an.', 'info');
                    this.openMaterialModal(null, {skipNavigate:true, onSaved:newId => this.openProjectMaterialModal(id, pid, presetRoomId, newId)});
                    return;
                }

                const modal = showModal(
                    id ? 'Material bearbeiten' : 'Material zum Projekt hinzufügen',
                    `
                        <div class="form-group"><label>Material auswählen *</label>
                            <div class="form-row">
                                <div class="form-group"><label for="pmSearch">Im Materialstamm suchen</label><input id="pmSearch" type="search" placeholder="z. B. 80x60, 109 546 oder MU4R27"></div>
                                <div class="form-group"><label for="pmCategory">Kategorie (optional)</label><select id="pmCategory"><option value="">Alle Kategorien</option>${[...new Set(materials.map(m=>m.category || 'Ohne Kategorie'))].sort((a,b)=>a.localeCompare(b,'de')).map(c=>`<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}</select></div>
                            </div>
                            <div id="pmSelection" class="pm-ek-info" aria-live="polite"></div>
                            <div id="pmStepPicker" class="sp-models" style="max-height:270px;overflow:auto;"></div>
                            <input type="hidden" id="pmMaterial" value="${escapeHtml(String(preselectedId ?? pm?.materialId ?? ''))}">
                            <div style="font-size:12px;color:var(--text-muted);margin-top:5px;">Fehlt etwas? <a href="#" id="pmNewMat" style="color:var(--accent);font-weight:600;">Neues Material anlegen</a></div>
                        </div>
                        <div class="form-row-3">
                            <div class="form-group"><label>Menge *</label><input type="number" inputmode="decimal" step="any" min="0" id="pmQty" value="${pm?.quantity ?? 1}"></div>
                            <div class="form-group"><label>Einheit</label><select id="pmUnit">${UNITS.map(u => `<option value="${u}" ${(pm?.unit || '') === u ? 'selected' : ''}>${u}</option>`).join('')}</select></div>
                            <div class="form-group"><label>Größe (überschreiben)</label><input type="text" id="pmSize" value="${escapeHtml(pm?.size || '')}" placeholder="Standard aus Material"></div>
                        </div>
                        <div class="form-row">
                            <div class="form-group"><label>Preis je Einheit (inkl. USt., nur im Projekt)</label><input type="number" inputmode="decimal" step="any" min="0" id="pmPrice" value="${pm?.price ?? ''}" placeholder="Standard aus Katalog"></div>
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
                        const mat = await db.get('materials', parseId(matId));
                        if (!mat) { showToast('Artikel ist im Materialstamm nicht mehr vorhanden. Bitte neu auswählen.', 'error'); return; }
                        const unit = overlay.querySelector('#pmUnit').value;
                        if (!catalogUnitOptions(mat).includes(unit) && !(pm && String(pm.materialId)===String(mat.id) && pm.unit===unit)) {
                            showToast('Für diesen Artikel ist die ausgewählte Einheit nicht hinterlegt.', 'error'); return;
                        }
                        const priceRaw = overlay.querySelector('#pmPrice').value;
                        const price = priceRaw === '' ? matUnitPrice(mat, unit) : Number(priceRaw);
                        if (!(price > 0) || !Number.isFinite(price)) {
                            showToast('Kein Preis hinterlegt. Bitte bestätigten Projektpreis eingeben oder den Artikel im Materialstamm pflegen.', 'error'); return;
                        }
                        const data = {
                            ...(pm || {}), projectId: pid, materialId: mat.id, quantity: qty, unit,
                            size: overlay.querySelector('#pmSize').value.trim(),
                            note: overlay.querySelector('#pmNote').value.trim(),
                            price,
                            ...(pm && String(pm.materialId)===String(mat.id) && pm.unit===unit && pm.price===price
                                ? {} : {priceIncludesVat:true})
                        };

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
                                    && Math.abs(Number(x.price) - data.price) < 0.005
                                    && catalogText(x.size) === catalogText(data.size)
                                    && catalogText(x.note) === catalogText(data.note)
                                    && String(x.roomId ?? '') === String(rid ?? ''));
                                if (dup) {
                                    dup.quantity = (Number(dup.quantity) || 0) + qty;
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

                const stepBox = modal.querySelector('#pmStepPicker');
                const search = modal.querySelector('#pmSearch');
                const category = modal.querySelector('#pmCategory');
                const pickerGroups = catalogGroups(materials);
                const picked = () => materials.find(x => String(x.id) === String(sel.value));
                const render = () => {
                    const q = search.value, cat = category.value;
                    const rows = pickerGroups.filter(g => g.rows.some(m =>
                        (!cat || (m.category || 'Ohne Kategorie')===cat) && catalogMatches(m,q)));
                    const el = modal.querySelector('#pmSelection');
                    const m = picked();
                    el.textContent = m ? 'Ausgewählt: ' + catalogDescription(m) : 'Bitte einen Artikel auswählen.';
                    stepBox.innerHTML = rows.slice(0,100).map(g => {
                        const options = g.conflict ? g.rows : [g.rows.find(m => String(m.id) === sel.value) || g.main];
                        const markup = options.map(m => {
                            const unit = m.unit || 'Stk', vk = matUnitPrice(m,unit);
                            return `<button type="button" class="sp-model ${String(m.id)===sel.value?'on':''}" data-model="${escapeHtml(String(m.id))}">
                                <span class="sp-model-name ktm-picker-model">${materialPhotoMarkup(m)}<span>${escapeHtml(catalogDescription(m))}</span></span>
                                <span class="sp-model-meta">${escapeHtml(unit)} · ${vk > 0 ? formatCurrency(vk) + ' inkl. USt.' : 'Preis fehlt'}${catalogPackLength(m) > 0 ? ' · ' + catalogPackLength(m) + ' m je Gebinde' : ''}</span>
                            </button>`;
                        }).join('');
                        return g.conflict ? '<div class="calc-note">Preisvarianten zum selben Artikel. Bitte bewusst auswählen.</div>' + markup : markup;
                    }).join('') || '<div class="sp-empty">Kein passender Artikel im Materialstamm.</div>';
                    if (rows.length > 100) stepBox.insertAdjacentHTML('beforeend', '<div class="sp-empty">Erste 100 Treffer. Suche oder Kategorie weiter eingrenzen.</div>');
                };
                function syncPrice(m, unit) {
                    const pf = modal.querySelector('#pmPrice');
                    pf.value = matUnitPrice(m, unit) || '';
                }
                function applyUnit(keep) {
                    const m = picked();
                    if (!m) return;
                    const unitSelect = modal.querySelector('#pmUnit');
                    const allowed = [...new Set([...catalogUnitOptions(m), ...(keep && pm?.unit ? [pm.unit] : [])])];
                    unitSelect.innerHTML = allowed.map(u=>`<option value="${escapeHtml(u)}">${escapeHtml(u)}</option>`).join('');
                    if (keep && pm?.unit) unitSelect.value=pm.unit;
                    if (!keep) {
                        syncPrice(m,unitSelect.value);
                        modal.querySelector('#pmSize').value = m.size || '';
                    }
                }
                stepBox.addEventListener('click', e => {
                    const b = e.target.closest('[data-model]');
                    if (!b) return;
                    const changed = sel.value !== b.dataset.model;
                    sel.value = b.dataset.model;
                    if (changed) applyUnit(false);
                    updateEkInfo();
                    render();
                });
                search.addEventListener('input',render);
                category.addEventListener('change',render);
                applyUnit(!!pm && preselectedId==null);
                render();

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
                    const unit = modal.querySelector('#pmUnit')?.value;
                    const ek = ekInfo.known ? ekInfo.ek * (unit && unit !== 'm' ? catalogPackLength(m)||1 : 1) : 0;
                    if (ek > 0) {
                        // Das Preisfeld zeigt den ENDPREIS (inkl. 20 %), ekPerSalesUnit
                        // liefert NETTO. Fuer den Gewinn muessen beide netto sein - sonst
                        // enthaelt der "Gewinn" die Umsatzsteuer und ist deutlich zu hoch.
                        const vkNetto = (typeof matNetto === 'function') ? matNetto({ sellingPrice: vk, priceIncludesVat:true }) : vk / 1.2;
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
                modal.querySelector('#pmUnit')?.addEventListener('change', () => {
                    syncPrice(picked(),modal.querySelector('#pmUnit').value);
                    updateEkInfo();
                });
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
                    this.openMaterialModal(null, {skipNavigate:true, onSaved:newId => this.openProjectMaterialModal(id, pid, presetRoomId, newId)});
                });
            },

            async updateProjectMaterial(id, field, value) {
                const pm = await db.get('projectMaterials', id);
                if (!pm) return;
                if (field === 'quantity' || field === 'price') {
                    const v = parseFloat(String(value).replace(',', '.'));
                    if (!Number.isFinite(v) || v < 0) { showToast('Bitte eine gültige Zahl eingeben.', 'error'); return; }
                    pm[field] = v;
                    if (field==='price') pm.priceIncludesVat=true;
                } else if (field === 'roomId') {
                    pm.roomId = value ? parseId(value) : null;
                } else {
                    pm[field] = value;
                }
                await db.put('projectMaterials', pm);

                // Projektpositionspreise sind Snapshots. Nur der Materialstamm
                // darf Stammpreise ändern; andere Räume bleiben unverändert.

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
                const issues=[];
                for (const r of rooms) {
                    addedRooms += await this._applyRoomAutoMaterials(projectId, r.id, r.name || 'Raum', r.tech || {}, new Set(), issues);
                }

                // 2) Projektweite Positionen aus den Summen aller Räume
                const totals = rooms.reduce((t, r) => {
                    const x = r.tech || {};
                    t.pipe += num(x.pipeLength);
                    t.duct += num(x.cableDuct);
                    t.drills += num(x.coreDrills);
                    if (x.outdoorMounting === 'Big Foot' || x.bigFoot === true) t.bigFoot = true;
                    if (x.outdoorMounting === 'Wandkonsole' || x.wallBracket === true) t.bracket = true;
                    return t;
                }, { pipe: 0, duct: 0, drills: 0, bigFoot: false, bracket: false });

                const existing = (await db.getByIndex('projectMaterials', 'projectId', projectId)) || [];
                const hasByName = (n) => existing.some(x => {
                    const m = materials.find(mm => String(mm.id) === String(x.materialId));
                    return catalogText(m?.name).includes(catalogText(n)) || (n==='Außengerät' && /^Außengerät /.test(matBauart(m)));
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
                    if (totals.duct > 0 && !hasByName('Kabelkanalbogen')) wanted.push({ name: 'Kabelkanalbogen', size: '', qty: Math.max(2, Math.ceil(totals.duct / 4)), unit: 'Stk', category: 'Elektromaterial', note: 'ca. 1 je 4 m' });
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
                    if (!(w.qty>0)) continue;
                    const mat = await this._ensureCatalogMaterial(w.name, w.size, w.category, w.unit, materials);
                    if (!mat) { issues.push([w.name,w.size].filter(Boolean).join(' · ')); continue; }
                    await db.add('projectMaterials', { projectId, materialId: mat.id, roomId: null, quantity: w.qty, unit: w.unit, size: w.size || '', price: matUnitPrice(mat, w.unit), priceIncludesVat: true, note: w.note || 'Automatisch berechnet' });
                    added++;
                }

                const total = addedRooms + added;
                if (total === 0) showToast(issues.length ? 'Keine eindeutigen Vorschläge übernommen.' : 'Keine weiteren Positionen ergänzt.', 'info');
                else showToast(`${total} Materialposition(en) automatisch berechnet (${addedRooms} raumbezogen, ${added} projektweit).`, 'success');
                app.reloadProject(projectId);
                this._showProjectCatalogGaps(projectId,issues);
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
                                ? ekPerSalesUnit(repl, _ddVar) : { known: false };
                            const posNeu = {
                                ...p,
                                materialId: repl.id,
                                name: repl.name,
                                manufacturer: repl.manufacturer || brand,
                                articleNumber: repl.articleNumber || '',
                                category: repl.category,
                                price: matUnitPrice(repl, p.unit || repl.unit || 'Stk'),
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
                        m = materials.find(mm => String(mm.id) === String(it.materialId));
                        if (!m) { known = false; note = '⚠️ Material nicht mehr in Datenbank'; }
                        else {
                            if (typeof ekInfo === 'function') {
                                const info = ekInfo(m);
                                const bl = Number(m.bundleLength) || 0;
                                const proMeter = ['Rolle','Bund','Stange'].includes(m.unit || '') && bl > 0 && (it.unit === 'm');
                                EKI = {
                                    listenpreis: proMeter ? info.listenpreis / bl : info.listenpreis,
                                    rabatt: info.rabatt, anteil: info.anteil,
                                    ekNetto: proMeter ? info.ekNetto / bl : info.ekNetto,
                                    quelle: info.quelle
                                };
                            }
                            // GLEICHE Reihenfolge wie offerProfitCore: erst der an der
                            // Position gespeicherte Snapshot, dann der Materialstamm.
                            // Ohne diesen Schritt zeigte die Zeilenliste "fehlt", waehrend
                            // die Summenrechnung den Snapshot laengst kannte - Warnung und
                            // Liste widersprachen sich dann.
                            const snapV = Number(it.purchasePriceNet);
                            if (it.purchasePriceNet != null && it.purchasePriceNet !== '' && snapV >= 0 && isFinite(snapV)) {
                                known = true; ekUnit = snapV; quelle = 'ist';
                                cost = ekUnit * qty;
                                note = 'tatsächlicher EK';
                            } else {
                                const r = ekPerSalesUnit(m); known = r.known; ekUnit = r.ek; quelle = r.quelle;
                                if (known) {
                                    cost = ekUnit * qty;
                                    note = quelle === 'ist' ? 'tatsächlicher EK' : 'kalkuliert aus Rabatt';
                                } else note = '⚠️ kein EK und kein Rabatt hinterlegt';
                            }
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
                if (!ig || !ag || !calcClimateBrand(ig) || calcBrandKey(ig.manufacturer) !== calcBrandKey(ag.manufacturer) || matNetto(ig) <= 0 || matNetto(ag) <= 0) { showToast('Geräteauswahl oder Preis fehlt. Bitte neu auswählen.', 'error'); return; }
                const D = await calcDirectCompute();
                if (!D.validLength) { showToast('Bitte eine gültige Leitungslänge eingeben.', 'error'); return; }
                const mats = await db.getAll('materials');
                // Kein Kundendatensatz auf Verdacht: das Projekt laeuft ohne Kunde und
                // heisst 'Direktanfrage'. Ein Kunde entsteht erst, wenn echte Daten
                // eingetragen werden (Projekt -> Bearbeiten -> Kunde).
                const desc = `${ig.manufacturer||''} ${ig.size||''} kW Single-Split · ${D.len} m Leitung`;
                const P = CALC_STATE.directPrices?.[rowId];
                const pct = Math.max(0, Math.min(100, Number(CALC_STATE.directDiscount?.[rowId]?.pct) || 0));
                const mkPos = (m, qty, unit, name, price) => ({
                    materialId: m?.id || null, name: name || m?.name || '',
                    manufacturer: m?.manufacturer || '', articleNumber: m?.articleNumber || '',
                    category: m?.category || '', unit: unit, quantity: qty,
                    // Endpreis inkl. 20 %: matBrutto rechnet den Netto-Listenpreis hoch,
                    // priceIncludesVat verhindert einen zweiten Aufschlag im Angebot.
                    price: price ?? matUnitPrice(m, unit),
                    priceIncludesVat: true, discount: 0,
                    notes: m?.id ? '' : 'Richtwert – kein bestätigter Katalogartikel',
                    listenpreisGeschuetzt: m === ig || m === ag,
                    bauart: matBauart(m)
                });
                const devicePos = (m, netto) => ({
                    ...mkPos(m, 1, 'Stk', null, Math.round(matBrutto({ sellingPrice: netto ?? matNetto(m) }) * 100) / 100),
                    discount: pct
                });

                const previewMat = (name, category, unit) => this._calcPreviewMaterial(mats, name, category, unit);
                const positions = [
                    devicePos(ig, P?.igVK),
                    devicePos(ag, P?.agVK),
                    ...(await (async () => {
                        // Zwei Leitungen je Geraet: Fluessig + Gas, Dimension nach Leistung
                        const kw = parseFloat(String(ig.size || '').replace(',', '.')) || 0;
                        const d = this._rohrDim(kw, ig.manufacturer, ig.series);
                        const normS = v => String(v || '').replace(/[\u2033"']/g, '').trim();
                        const rohr = dim => mats.find(m => m.category === 'Kupfer & Rohrsysteme'
                            && normS(m.size) === dim && Number(m.sellingPrice) > 0);
                        const out = [];
                        for (const dim of [d.fluessig, d.gas]) {
                            const m = rohr(dim) || previewMat(`Kupferrohr isoliert ${dim}"`, 'Kupfer & Rohrsysteme', 'm');
                            out.push(mkPos(m, D.len, 'm'));
                        }
                        return out;
                    })()),
                    mkPos(previewMat('Kommunikationskabel', 'Elektroinstallation', 'm'), D.len, 'm'),
                    mkPos(previewMat('Stromzuleitung', 'Elektroinstallation', 'm'), D.len, 'm'),
                    mkPos(previewMat('Kondensatschlauch', 'Kondensat', 'm'), D.len, 'm'),
                    mkPos(previewMat('Kabelkanal', 'Kabelkanäle', 'm'), D.len, 'm'),
                    mkPos(previewMat('Wandkonsole / Standfuß Außengerät', 'Befestigung & Montage', 'Set'), 1, 'Set'),
                    mkPos(previewMat('Kleinmaterial (Dübel, Schellen, Dichtband)', 'Befestigung & Montage', 'Psch'), 1, 'Psch'),
                ].filter(p => Number(p.quantity) > 0);
                positions.push(...await this._montagePositionen(1, D.len));

                const r = await this.openStuecklisteVorschau(positions, {
                    modalTitel: 'Positionen prüfen',
                    titel: `${ig.manufacturer || ''} ${ig.size || ''} kW Single-Split · ${D.len} m Leitung`,
                    requireCompatibility: true
                });
                if (!r) return;
                if (await this.saveCalculationToOpenProject(r)) return;
                const pId = await db.add('projects', { title: desc, customerId: null,
                    source: 'Direktanfrage', createdAt: new Date().toISOString() });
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
                if (!res.complete) { showToast('Kein vollständiger Geräte-Vorschlag.', 'info'); return; }
                const lines = [
                    res.showVat
                        ? `Richtpreis: ${formatCurrency(res.brutto)} inkl. MwSt. (ca. ${formatCurrency(res.low)}–${formatCurrency(res.high)})`
                        : `Richtpreis: ${formatCurrency(res.net)} netto (zzgl. MwSt.)`,
                    `Empfehlung: ${res.multi ? 'Multi-Split' : 'Single-Split'}, Gesamtlast ${res.sumLoad.toFixed(1).replace('.', ',')} kW`,
                    ...res.rooms.map((x, i) => `Raum ${i + 1}: ${x.load.total.toFixed(1).replace('.', ',')} kW${x.dev ? ' → ' + x.dev.name + ' (' + formatCurrency(matNetto(x.dev)) + ' netto)' : ''}`),
                    res.showVat
                        ? `Netto ${formatCurrency(res.net)} + USt ${formatCurrency(res.vat)} = ${formatCurrency(res.brutto)}`
                        : `Netto ${formatCurrency(res.net)} (zzgl. MwSt.)`
                ];
                try { await navigator.clipboard.writeText(lines.join('\n')); showToast('Zusammenfassung kopiert.', 'success'); }
                catch (e) { showToast('Kopieren nicht möglich.', 'error'); }
            },
            async calcToOffer() {
                const res = await calcCompute();
                if (this.currentPage === 'calc' && this.currentProjectId != null) {
                    if (!res.complete) { showToast('Zuerst die Geräteauswahl vervollständigen.', 'info'); return; }
                    const list = await this.calcAiMaterials();
                    const positions = await this._stuecklisteZuPositionen(list.geraete, list.positions);
                    positions.push(...await this._montagePositionen(res.rooms.length, Math.max(0, Number(CALC_STATE.distance) || 0) * res.rooms.length));
                    const draft = await this.openStuecklisteVorschau(positions, {modalTitel:'Positionen fürs Projekt prüfen', requireCompatibility:true});
                    if (draft) await this.saveCalculationToOpenProject(draft);
                    return;
                }
                const modal = showModal('Als Projekt übernehmen', `
                    <div style="font-size:13px;color:var(--text-secondary);margin-bottom:12px;">Es wird ein <strong>Kunde</strong> und ein <strong>Projekt</strong> (Status „Besichtigung offen") mit den Rechner-Daten und Räumen angelegt. Nach der Besichtigung ergänzt du vor Ort die genauen Maße, Größen und Fotos – und erstellst dann daraus das Angebot.</div>
                    <div class="form-row">
                        <div class="form-group"><label>Vorname</label><input type="text" id="calcFirst"></div>
                        <div class="form-group"><label>Nachname *</label><input type="text" id="calcLast"></div>
                    </div>
                    <div class="form-group"><label>Telefon</label><input type="text" id="calcPhone"></div>
                    <div class="form-group"><label>Adresse / Baustelle</label><input type="text" id="calcAddr"></div>
                    <label style="display:flex;gap:9px;align-items:flex-start;font-size:13px;margin-top:6px;">
                        <input type="checkbox" id="calcWithList" ${res.complete ? '' : 'disabled'} style="margin-top:3px;">
                        <span>Stückliste zur Prüfung öffnen<br>
                            <span style="color:var(--text-muted);font-size:12px;">Geräte, Kältemittelleitung, Kommunikations- und Stromkabel, Kondensat, Kabelkanal, Konsole, Kleinmaterial und Montage – als einzelne Positionen. Mengen aus Leitungslänge und Raumanzahl.</span>
                        </span>
                    </label>
                `, async (overlay) => {
                    const last = overlay.querySelector('#calcLast').value.trim();
                    if (!last) { showToast('Bitte mindestens den Nachnamen angeben.', 'error'); return; }
                    const withList = res.complete && !!overlay.querySelector('#calcWithList')?.checked;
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
                        const L = await this.calcAiMaterials().catch(() => null);
                        if (L && (L.positions?.length || L.geraete?.length)) {
                            const positions = await this._stuecklisteZuPositionen(L.geraete, L.positions);
                            const anzGeraete = res.rooms.length || 1;
                            const meter = Math.max(0, Number(CALC_STATE.distance) || 0) * anzGeraete;
                            positions.push(...await this._montagePositionen(anzGeraete, meter));
                            const r = await this.openStuecklisteVorschau(positions, {
                                modalTitel: 'Positionen prüfen',
                                titel: `${anzGeraete} Gerät${anzGeraete > 1 ? 'e' : ''} · ${meter} m Leitung gesamt`,
                                requireCompatibility: true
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
                // Start with an editable draft. Canceling doesn't create a stock item.
                const {id: _id, _synced, createdAt, updatedAt, ...prefill} = m;
                prefill.name = (m.name || '') + ' (Variante)';
                prefill.articleNumber = '';
                prefill.stock = 0;
                prefill.openMeters = 0;
                app.openMaterialModal(null,{prefill,focusField:'matArticleNumber'});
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
                            <div><div class="mat-detail-img">${materialPhotoMarkup(m, { zoom: true, fallback: matCatIcon(m.category) })}</div>${materialPhotoCredit(m)}</div>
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
                                ${materialPhotoInfo(m).length > 1 ? `<div class="mat-img-gallery" style="margin-top:12px;">${materialPhotoInfo(m).map(photo => `<div class="mat-img-thumb">${materialPhotoMarkup(m, { photo, zoom: true })}</div>`).join('')}</div>` : ''}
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

                const roomGroups = catalogGroups(materials);
                const matOptions = (sel,q='') => '<option value="">Material wählen</option>' + roomGroups
                    .filter(g=>g.rows.some(m=>String(m.id)===String(sel) || catalogMatches(m,q)))
                    .flatMap(g => g.conflict ? g.rows : [g.rows.find(m => String(m.id) === String(sel)) || g.main])
                    .map(m => `<option value="${escapeHtml(String(m.id))}" data-unit="${escapeHtml(m.unit || 'Stk')}" ${String(sel) === String(m.id) ? 'selected' : ''}>${escapeHtml(catalogDescription(m))} (${escapeHtml(m.unit || 'Stk')}) · ${matNetto(m)>0 ? formatCurrency(matBrutto(m)) : 'Preis fehlt'}</option>`).join('');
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
                        <input type="number" class="pmr-price" inputmode="decimal" step="any" min="0" value="${x ? pmPrice(x) : ''}" title="Preis je Einheit inkl. USt. – nur in diesem Projekt" placeholder="€">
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
                            <label for="roomCatalogSearch">Im Materialstamm suchen</label><input id="roomCatalogSearch" type="search" placeholder="z. B. Kabelkanal 80x60 oder Artikelnummer">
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

                        const manualRows = [...overlay.querySelectorAll('.pm-row')];
                        for (const row of manualRows) {
                            const matId = row.querySelector('.pmr-mat').value;
                            if (!matId) continue;
                            const mat = await db.get('materials', parseId(matId));
                            const unit = row.querySelector('.pmr-unit').value;
                            const old = existingPm.find(x=>String(x.id)===row.dataset.pmid);
                            const raw = row.querySelector('.pmr-price').value;
                            const price = raw === '' ? matUnitPrice(mat,unit) : Number(raw);
                            const sameSnapshot = old?.unit===unit && String(old.materialId)===matId && Number(old.price||0)===price;
                            if (!mat || (!catalogUnitOptions(mat).includes(unit) && !sameSnapshot) || (!(price>0) && !sameSnapshot)) {
                                showToast('Bitte Einheit und Preis der gewählten Materialposition prüfen.', 'error');
                                return;
                            }
                        }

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
                        for (const r of rows) {
                            const matId = r.querySelector('.pmr-mat').value;
                            const qty = parseFloat(String(r.querySelector('.pmr-qty').value).replace(',', '.'));
                            if (!matId || isNaN(qty) || qty <= 0) { if(r.dataset.pmid) keptIds.add(String(r.dataset.pmid)); continue; }
                            manualMatIds.add(String(matId));
                            const unit = r.querySelector('.pmr-unit').value;
                            // Material IMMER frisch aus der DB (Modal-Scope kann veraltet sein)
                            const mat = (await db.get('materials', parseId(matId))) || materials.find(m => String(m.id) === String(matId));
                            const priceRaw = r.querySelector('.pmr-price')?.value;
                            const priceIn = priceRaw === '' || priceRaw === undefined ? null : parseFloat(String(priceRaw).replace(',', '.'));
                            const price = (priceIn !== null && !isNaN(priceIn) && priceIn >= 0) ? priceIn : matUnitPrice(mat, unit);

                            const pmid = r.dataset.pmid;
                            if (pmid) {
                                const rec = await db.get('projectMaterials', pmid);
                                if (rec) { if (rec.price !== price || String(rec.materialId) !== matId || rec.unit!==unit) rec.priceIncludesVat = true; rec.materialId = parseId(matId); rec.quantity = qty; rec.unit = unit; rec.price = price; await db.put('projectMaterials', rec); keptIds.add(String(pmid)); }
                            } else {
                                const newId = await db.add('projectMaterials', { projectId, materialId: parseId(matId), roomId: rid, quantity: qty, unit, size: mat?.size || '', price, priceIncludesVat: true, note: name });
                                keptIds.add(String(newId));
                            }
                        }
                        if (room) {
                            for (const x of existingPm) {
                                if (!keptIds.has(String(x.id))) await db.delete('projectMaterials', x.id);
                            }
                        }

                        // AUTOMATISCHE VORSCHLÄGE aus den Leitungsdaten dieses Raums
                        const issues=[];
                        const auto = await app._applyRoomAutoMaterials(projectId, rid, name, techData, manualMatIds, issues);

                        overlay.remove();
                        showToast(`${room ? 'Raum aktualisiert' : 'Raum angelegt'}${auto > 0 ? ` – ${auto} Materialposition(en) automatisch ergänzt` : ''}.`, 'success');
                        app.reloadProject(projectId);
                        app._showProjectCatalogGaps(projectId, issues);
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

                // Material-Zeilen: Einheiten und Preis aktualisieren sich nur
                // beim ausdrücklichen Wechsel des Artikels/der Einheit.
                const roomSearch = modal.querySelector('#roomCatalogSearch');
                const bindRow = (r) => {
                    const select = r.querySelector('.pmr-mat'), unit = r.querySelector('.pmr-unit');
                    const price = r.querySelector('.pmr-price');
                    const refreshUnits = keep => {
                        const m=materials.find(x=>String(x.id)===select.value);
                        const old=unit.value;
                        const allowed=[...new Set([...catalogUnitOptions(m), ...(keep&&old?[old]:[])])];
                        unit.innerHTML=allowed.map(u=>`<option value="${escapeHtml(u)}">${escapeHtml(u)}</option>`).join('');
                        if(keep && old)unit.value=old;
                        if(!keep)price.value=matUnitPrice(m,unit.value)||'';
                    };
                    r.querySelector('.pmr-del').addEventListener('click', () => r.remove());
                    select.addEventListener('change', () => refreshUnits(false));
                    unit.addEventListener('change', () => {price.value=matUnitPrice(materials.find(x=>String(x.id)===select.value),unit.value)||'';});
                    refreshUnits(true);
                };
                roomSearch?.addEventListener('input', () => {
                    for(const select of modal.querySelectorAll('.pmr-mat')) select.innerHTML=matOptions(select.value,roomSearch.value);
                });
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
                            opt.textContent = `${opt.value}  ✓ Materialstamm${pm ? ' · ' + formatCurrency(pm) + '/m' : ''}`;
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
                    r.querySelector('.pmr-mat').innerHTML=matOptions('',roomSearch?.value||'');
                    bindRow(r);
                });
            },

            // Match only the owned material list. Suggestions cannot create a
            // placeholder, cross units, pick another size, or silently rank conflicts.
            async _ensureCatalogMaterial(name, size, category, unit, allMats = null) {
                const all = allMats || await db.getAll('materials');
                const n = catalogText(name), sizeKey = v => catalogText(v).replace(/\s/g,'').replace(/\./g,',');
                const sz = sizeKey(size);
                const kind = [
                    [/^(?:kommunikationskabel|kommkabel|steuerkabel|busleitung)/, ['elektroinstallation','kabel','elektromaterial']],
                    [/^(?:stromkabel|zuleitung|stromzuleitung|nym|speisekabel)/, ['elektroinstallation','kabel','elektromaterial']],
                    [/^(?:kabelkanal|leitungskanal|installationskanal)(?!.*(?:bogen|formteil|endstück|winkel|ecke))/, ['kabelkanäle','elektromaterial']],
                    [/^(?:kabelkanalbogen|kanalbogen)/, ['kabelkanäle','elektromaterial']],
                    [/^(?:kondensatschlauch|pvc kondensatschlauch|kondensatleitung|ablaufschlauch)/, ['kondensat','kondensattechnik']]
                ].find(([re]) => re.test(n));
                // No generic channel / accessory suggestion without dimensions.
                if (/^(kabelkanal|leitungskanal|installationskanal|kabelkanalbogen)$/.test(n) && !sz) return null;
                if (/^(innen|außen)gerät/.test(n)) return null; // model must be explicitly specified or selected
                const ownCategory = catalogText(category).split('/')[0];
                const pool = all.filter(m => {
                    const actualCategory = catalogText(m.category).split('/')[0];
                    const mn = catalogText(m.name);
                    if (!catalogUnitOptions(m).includes(unit) || !(matUnitPrice(m,unit)>0)) return false;
                    if (!(actualCategory === ownCategory || kind?.[1].includes(actualCategory))) return false;
                    if (!sz) return mn === n;
                    const sizeInName = sizeKey(mn.match(/\d+\s*x\s*\d+(?:[.,]\d+)?|\b\d+\s*\/\s*\d+\b/)?.[0]);
                    if (sizeKey(m.size)!==sz && sizeInName!==sz) return false;
                    return kind ? kind[0].test(mn) : mn===n;
                });
                const groups = catalogGroups(pool);
                return groups.length === 1 && !groups[0].conflict ? groups[0].main : null;
            },

            _findKupferrohr(allMats, dim) {
                const d = String(dim || '').match(/\d+\s*\/\s*\d+/)?.[0].replace(/\s/g,'');
                if (!d) return null;
                const cands = allMats.filter(m => {
                    const n = catalogText(m.name);
                    const dims = (catalogText(m.size)+' '+n).match(/\d+\s*\/\s*\d+/g) || [];
                    return /^kupferrohr isoliert/.test(n) && catalogUnitOptions(m).includes('m') &&
                        dims.some(x=>x.replace(/\s/g,'')===d) && matUnitPrice(m,'m')>0;
                });
                const groups = catalogGroups(cands);
                return groups.length === 1 && !groups[0].conflict ? groups[0].main : null;
            },

            _showProjectCatalogGaps(projectId, issues) {
                if (!issues.length) return;
                const items = [...new Set(issues)];
                const modal = showModal('Material manuell auswählen', `
                    <p>Für diese Positionen gibt es keinen eindeutig passenden, bepreisten Artikel im Materialstamm. Es wurde kein Ersatzartikel angelegt:</p>
                    <ul>${items.map(n=>`<li>${escapeHtml(n)}</li>`).join('')}</ul>
                    <button class="btn btn-primary" type="button" id="catalogGapPick">Im Materialstamm suchen</button>`, null, null);
                modal?.querySelector('#catalogGapPick')?.addEventListener('click', () => {
                    modal.remove();
                    this.openProjectMaterialModal(null,projectId);
                });
            },

            async _applyRoomAutoMaterials(projectId, roomId, roomName, tech, manualMatIds = new Set(), issues = []) {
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
                    wanted.push({ name: 'Kabelkanal', size: tech.cableDuctSize || '', qty: num(tech.cableDuct), unit: 'm', category: 'Kabelkanäle' });
                    wanted.push({ name: 'Arbeitsleistung Montage', size: '', qty: 1, unit: 'Stk', category: 'Arbeitszeit' });
                }
                if (tech.condensatePump === true) wanted.push({ name: 'Kondensatpumpe', size: '', qty: 1, unit: 'Stk', category: 'Kondensat' });
                if (tech.devManufacturer) {
                    const model = catalogArticle(tech.devModel);
                    const choices = catalogGroups(allMats.filter(m => model && catalogArticle(m.articleNumber)===model
                        && catalogText(m.manufacturer)===catalogText(tech.devManufacturer)
                        && /^Innengerät /.test(matBauart(m)) && catalogUnitOptions(m).includes('Stk')));
                    const dev = choices.length===1 && !choices[0].conflict ? choices[0].main : null;
                    wanted.push(dev
                        ? { mat:dev, qty:1, unit:'Stk', name:dev.name }
                        : { name:`Innengerät ${tech.devManufacturer}`, size:tech.devModel || '', qty:1, unit:'Stk', category:'Klimageräte' });
                }
                if (tech.bigFoot === true) wanted.push({ name: 'Big Foot Konsole', size: '', qty: 1, unit: 'Set', category: 'Befestigung' });
                if (tech.wallBracket === true) wanted.push({ name: 'Wandkonsole Außengerät', size: '', qty: 1, unit: 'Stk', category: 'Befestigung' });
                if (tech.vibrationDampers === true) wanted.push({ name: 'Schwingungsdämpfer', size: '', qty: 1, unit: 'Set', category: 'Befestigung' });
                if (wanted.length === 0) return 0;

                const existing = ((await db.getByIndex('projectMaterials', 'projectId', projectId)) || []).filter(x => String(x.roomId) === String(roomId));
                let added = 0, updated = 0;
                for (const w of wanted) {
                    if (!(w.qty>0)) continue;
                    const mat = w.mat || await this._ensureCatalogMaterial(w.name, w.size, w.category, w.unit, allMats);
                    if (!mat || !(matUnitPrice(mat,w.unit)>0)) { issues.push([w.name,w.size].filter(Boolean).join(' · ')); continue; }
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
            async saveOfferDraft(draft) {
                const r = recomputeOffer(draft);
                return db.add('offers', { ...draft, subtotal:r.net, netAfterDiscount:r.netAfter,
                    discountAmount:r.globalDiscount, vatAmount:r.vatAmount, totalPrice:r.total,
                    status:draft.status || 'Angebot offen' });
            },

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
            // PDF-Export mit Auswahl: mit oder ohne Kundendaten
            promptExportOfferPDF(offerId) {
                showModal('📄 Angebot als PDF', `
                    <p style="margin-bottom:16px;font-size:14px;">Soll das PDF die Kundendaten enthalten?</p>
                    <div style="display:flex;flex-direction:column;gap:10px;">
                        <button class="btn btn-primary" id="pdfVorschauMit">
                            👁 Ansehen (mit Kundendaten)<br>
                            <span style="font-size:11px;font-weight:400;opacity:.8;">Öffnet das Angebot ohne Download</span>
                        </button>
                        <button class="btn btn-outline" id="pdfVorschauOhne">
                            👁 Ansehen (ohne Kundendaten)<br>
                            <span style="font-size:11px;font-weight:400;opacity:.8;">Nur Angebot, Positionen und Preise</span>
                        </button>
                        <div style="border-top:1px solid var(--border);margin:4px 0;"></div>
                        <button class="btn btn-outline" id="pdfWithCustomer">
                            ⬇ Direkt herunterladen (mit Kundendaten)
                        </button>
                        <button class="btn btn-outline" id="pdfWithoutCustomer">
                            ⬇ Direkt herunterladen (ohne Kundendaten)
                        </button>
                    </div>
                `, null, null, { okText: null });
                // Buttons verdrahten (nach kurzem Timeout damit Modal im DOM ist)
                setTimeout(() => {
                    const vorschau = async (mitKunde) => {
                        // Fenster SOFORT im Klick oeffnen, sonst blockiert der
                        // Browser es nach dem await beim PDF-Bauen.
                        const fenster = window.open('', '_blank');
                        if (fenster) {
                            try { fenster.document.write('<title>Angebot wird erstellt…</title><p style="font-family:sans-serif;padding:24px;color:#555;">Angebot wird erstellt…</p>'); } catch (e) { /* egal */ }
                        }
                        document.querySelector('.modal-overlay')?.remove();
                        let layout = 'neu';
                        try { layout = await getSetting('angebotLayout', 'neu'); } catch (e) { /* Standard */ }
                        // Vorschau gibt es nur fuer das neue Layout. Beim alten
                        // wird direkt heruntergeladen statt eine Vorschau
                        // vorzutaeuschen, die es dort nicht gibt.
                        if (layout === 'alt' || typeof app.vorschauAngebotPDF !== 'function') {
                            if (fenster) fenster.close();
                            showToast('Vorschau gibt es nur im neuen Angebots-Layout – Datei wird geladen.', 'info');
                            return this.exportOfferPDF(offerId, false, mitKunde);
                        }
                        app.vorschauAngebotPDF(offerId, mitKunde, fenster);
                    };
                    document.querySelector('#pdfVorschauMit')?.addEventListener('click', () => vorschau(true));
                    document.querySelector('#pdfVorschauOhne')?.addEventListener('click', () => vorschau(false));
                    document.querySelector('#pdfWithCustomer')?.addEventListener('click', () => {
                        document.querySelector('.modal-overlay')?.remove();
                        this.exportOfferWaehlen(offerId, true);
                    });
                    document.querySelector('#pdfWithoutCustomer')?.addEventListener('click', () => {
                        document.querySelector('.modal-overlay')?.remove();
                        this.exportOfferWaehlen(offerId, false);
                    });
                }, 80);
            },

            // Weiche zwischen dem neuen Angebotslayout (Standard) und dem
            // alten. Das alte bleibt vollstaendig erhalten und ist ueber
            // Einstellungen -> PDF wieder waehlbar - so geht nichts verloren.
            async exportOfferWaehlen(offerId, withCustomer) {
                if (typeof window.jspdf === 'undefined') { showToast('PDF-Bibliothek konnte nicht geladen werden.', 'error'); return; }
                let layout = 'neu';
                try { layout = await getSetting('angebotLayout', 'neu'); } catch (e) { /* Standard */ }
                if (layout === 'alt' || typeof app.exportOfferPDFneu !== 'function') return this.exportOfferPDF(offerId, false, withCustomer);
                try {
                    await app.exportOfferPDFneu(offerId, false, withCustomer);
                } catch (e) {
                    // Lieber das alte Layout ausgeben als gar kein Angebot.
                    console.error('Neues Angebotslayout fehlgeschlagen:', e);
                    showToast('Neues Layout fehlgeschlagen – altes Layout wird verwendet.', 'info');
                    return this.exportOfferPDF(offerId, false, withCustomer);
                }
            },

            async exportOfferPDF(offerId, share = false, withCustomer = true) {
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

        const app = {
            currentPage: 'dashboard',
            currentProjectId: null,

            async init() {
                try {
                    await db.init();
                } catch (dbErr) {
                    // DB-Start fehlgeschlagen (z. B. blockiert/Zeitüberschreitung).
                    // App trotzdem starten - lieber eingeschränkt als gar nicht.
                    console.error('Datenbank-Start fehlgeschlagen, starte im Notbetrieb:', dbErr);
                    showToast('Datenbank konnte nicht vollständig geladen werden. Bitte App neu starten, falls Daten fehlen.', 'error');
                }

                try { this.setupNavigation(); } catch (e) { console.warn(e); }
                try { this.setupSearch(); } catch (e) { console.warn(e); }
                try { this.setupTheme(); } catch (e) { console.warn(e); }

                // Einmalige Kategorien-Migration (läuft nur beim ersten Start nach v79)
                try {
                    const migDone = await getSetting('catMigrationV79', '');
                    if (!migDone) {
                        // autoCategory inline (aus 01-core-db-sync.js, timing-sicher)
                        const _KLIMA_B = new Set(['Innengerät Single-Split','Außengerät Single-Split','Innengerät Multi-Split','Außengerät Multi-Split','Truhengerät','Klimaset']);
                        const _KLIMA_C = new Set(['Klimaanlagen','Klimageräte','Innengeräte','Außengeräte','Multisplit-Systeme','Multi Split','VRF-Systeme']);
                        const _NEW_C = new Set(['Arbeitsleistung','Befestigung & Montage','Elektroinstallation','Kabelkanäle','Kältemittel','Klimageräte','Kondensat','Kupfer & Rohrsysteme','Steuerung & Regelung','Zubehör']);
                        const _autoCat = m => {
                            if (_KLIMA_B.has(m.bauart || '')) return 'Klimageräte';
                            if (_KLIMA_C.has(m.category || '')) return 'Klimageräte';
                            const n = (m.name || '').toLowerCase();
                            const c = (m.category || '').toLowerCase();
                            if (/kabel(?!kanal)|leitung|nym|h05|h07|kommunikationskabel|ls-schalter|fi-schalter|relais|sch[üu]tz|klemm|sicherung/.test(n)) return 'Elektroinstallation';
                            if (/kabelkanal|formteil|abdeckung/.test(n) || c === 'kabelkan') return 'Kabelkanäle';
                            if (/kupferrohr|rohr|fitting|b[öo]rdelwerkzeug|l[öo]tmaterial|isolier|armaflex|kautschuk/.test(n) || /kupfer|isolier/.test(c)) return 'Kupfer & Rohrsysteme';
                            if (/k[äa]ltemittel|k[äa]lte[öo]l|lecksuch|stickstoff|r32|r410|r454|r744|co2/.test(n) || c.includes('k\u00e4ltemittel')) return 'Kältemittel';
                            if (/wandhalter|bodenkonsole|big foot|schwingung|schraube|d[üu]bel|schelle|kabelbinder|gewindestange|konsole/.test(n) || /befestigung|montagemat/.test(c)) return 'Befestigung & Montage';
                            if (/kondensatschlauch|kondensatpumpe|kondensatwanne/.test(n) || c === 'kondensat') return 'Kondensat';
                            if (/steuerung|thermostat|regler|sensor|fernbedienung|knx|modbus/.test(n) || c === 'steuerungen') return 'Steuerung & Regelung';
                            if (/montage|inbetriebnahme|wartung|kernbohrung|elektroanschluss|anfahrt|arbeitsstunde/.test(n) || /arbeitszeit|anfahrt/.test(c)) return 'Arbeitsleistung';
                            if (_NEW_C.has(m.category || '')) return m.category;
                            return 'Zubehör';
                        };
                        const mats = await db.getAll('materials');
                        let n = 0;
                        for (const m of mats) {
                            const neu = _autoCat(m);
                            if (neu && neu !== (m.category || '')) {
                                await db.put('materials', { ...m, category: neu });
                                n++;
                            }
                        }
                        await setSetting('catMigrationV79', '1');
                        if (n > 0) console.log(`Kategorien-Migration v79: ${n} Materialien automatisch neu zugeordnet.`);
                    }
                } catch (e) { console.warn('Kategorien-Migration fehlgeschlagen (nicht kritisch):', e); }

                // Einmalige Bauart-Migration (v89):
                // Aeltere Materialien wurden ohne 'bauart' importiert. Schnellrechner,
                // Direkt-Konfiguration und die Single/Multi-Navigation filtern aber strikt
                // auf dieses Feld - ohne bauart findet die App gar kein Geraet.
                // Wir tragen es aus dem Herstellerkatalog nach (Marke + Artikelnummer,
                // ersatzweise ueber die Artikelnummer im Namen).
                try {
                    const migB = await getSetting('bauartMigrationV89', '');
                    if (!migB) {
                        const kat = window.KTM_KATALOG || [];
                        if (kat.length) {
                            const norm = v => String(v || '').trim().toLowerCase();
                            const byKey = new Map();   // marke|artikelnummer
                            const byArt = new Map();   // nur artikelnummer
                            for (const k of kat) {
                                if (!k.bauart || !k.articleNumber) continue;
                                byKey.set(`${norm(k.manufacturer)}|${norm(k.articleNumber)}`, k);
                                if (!byArt.has(norm(k.articleNumber))) byArt.set(norm(k.articleNumber), k);
                            }
                            const mats = await db.getAll('materials');
                            let n = 0;
                            for (const m of mats) {
                                if (m.bauart) continue;
                                let hit = byKey.get(`${norm(m.manufacturer)}|${norm(m.articleNumber)}`)
                                       || byArt.get(norm(m.articleNumber));
                                if (!hit && m.name) {
                                    // Name enthaelt oft die Modellnummer, z. B. "Daikin FTXP20N9"
                                    const nm = norm(m.name);
                                    for (const [art, k] of byArt) {
                                        if (art.length >= 5 && nm.includes(art)) { hit = k; break; }
                                    }
                                }
                                if (hit) {
                                    await db.put('materials', {
                                        ...m,
                                        bauart: hit.bauart,
                                        size: m.size || hit.size || '',
                                        series: m.series || hit.series || ''
                                    });
                                    n++;
                                }
                            }
                            await setSetting('bauartMigrationV89', '1');
                            if (n > 0) {
                                console.log(`Bauart-Migration v89: ${n} Materialien ergaenzt.`);
                                showToast(`${n} Materialien ergänzt – Schnellrechner und Sets funktionieren jetzt.`, 'success');
                            }
                        }
                    }
                } catch (e) { console.warn('Bauart-Migration fehlgeschlagen (nicht kritisch):', e); }

                // Einmalige Migration: gespeicherte Angebotssummen (totalPrice/subtotal/
                // vatAmount) korrigieren, die ueber den alten "Angebot erstellen"-Bildschirm
                // entstanden sind. Dessen computeOfferTotals() hat Positionspreise (bereits
                // brutto, priceIncludesVat) faelschlich als netto behandelt und die USt ein
                // zweites Mal aufgeschlagen - Ergebnis 44 % statt 20 % Aufschlag. Die
                // Ursache ist behoben; hier werden nur noch die dadurch bereits falsch
                // gespeicherten Datensaetze nachgezogen. Ansichten, die ohnehin live per
                // recomputeOffer() rechnen (Liste, Diagnose, PDF), waren davon nicht
                // betroffen - hier geht es um Stellen, die den gespeicherten Wert direkt
                // lesen (Dashboard-Summen, Excel-Export, Auftrags-Trichter).
                try {
                    const migT = await getSetting('offerTotalsFixV144', '');
                    if (!migT) {
                        const allOffers = await db.getAll('offers');
                        let geaendert = 0;
                        const log = [];
                        for (const o of allOffers) {
                            if (!o || !Array.isArray(o.positions) || !o.positions.length) continue;
                            if (typeof recomputeOffer !== 'function') break;
                            const R = recomputeOffer(o);
                            const alt = Number(o.totalPrice) || 0;
                            const neu = Number(R.total) || 0;
                            // Nur echte Abweichungen korrigieren (> 1 Cent), Rundungsrauschen ignorieren
                            if (Math.abs(alt - neu) > 0.01) {
                                log.push(`${o.offerNumber || o.id}: ${alt.toFixed(2)} € → ${neu.toFixed(2)} €`);
                                o.subtotal = R.net;
                                o.discountAmount = R.globalDiscount;
                                o.netAfterDiscount = R.netAfter;
                                o.vatAmount = R.vatAmount;
                                o.totalPrice = R.total;
                                await db.put('offers', o);
                                geaendert++;
                            }
                        }
                        await setSetting('offerTotalsFixV144', '1');
                        if (geaendert > 0) {
                            console.log(`Angebotssummen-Migration v144: ${geaendert} Angebot(e) korrigiert:\n${log.join('\n')}`);
                            showToast(`${geaendert} Angebotssumme${geaendert > 1 ? 'n' : ''} korrigiert (doppelte USt entfernt).`, 'success');
                        } else {
                            console.log('Angebotssummen-Migration v144: keine Abweichungen gefunden.');
                        }
                    }
                } catch (e) { console.warn('Angebotssummen-Migration fehlgeschlagen (nicht kritisch):', e); }

                // Einmalige Migration: EK-Snapshot in bestehende Angebotspositionen
                // nachtragen. Bisher wurde der Einkaufspreis bei JEDER Anzeige neu aus
                // dem Materialstamm gesucht - gab es vom selben Artikel mehrere
                // Materialdatensaetze (Duplikate aus frueheren Versionen), zeigte ein
                // Angebot auf einen Datensatz OHNE gepflegten EK und meldete dauerhaft
                // "EK fehlt", obwohl der Preis am Zwillings-Datensatz laengst gepflegt war.
                // Der Snapshot macht jedes Angebot davon unabhaengig.
                try {
                    const migEk = await getSetting('ekSnapshotV152', '');
                    if (!migEk) {
                        const alleMats = await db.getAll('materials');
                        const dd = (typeof getDealerDiscounts === 'function') ? await getDealerDiscounts() : {};
                        const norm = (v) => String(v || '').toLowerCase()
                            .replace(/[äöüß]/g, c => ({ 'ä':'ae','ö':'oe','ü':'ue','ß':'ss' }[c]))
                            .replace(/[^a-z0-9]/g, '');
                        // Je normalisiertem Namen den Datensatz MIT gepflegtem EK bevorzugen
                        const besteProName = new Map();
                        for (const m of alleMats) {
                            const k = norm(m.name); if (!k) continue;
                            const vorhanden = besteProName.get(k);
                            if (!vorhanden || (Number(m.purchasePrice) > 0 && !(Number(vorhanden.purchasePrice) > 0))) {
                                besteProName.set(k, m);
                            }
                        }
                        const alleOffers = await db.getAll('offers');
                        let nOffers = 0, nPos = 0;
                        for (const o of alleOffers) {
                            let geaendert = false;
                            for (const pp of (o.positions || [])) {
                                if (pp.purchasePriceNet != null && pp.purchasePriceNet !== '') continue;   // schon vorhanden
                                if (typeof isLaborPos === 'function' && isLaborPos(pp)) continue;           // Arbeit hat keinen EK
                                let m = alleMats.find(x => String(x.id) === String(pp.materialId));
                                if (!m || !(Number(m.purchasePrice) > 0)) {
                                    const alt = besteProName.get(norm(pp.name));
                                    if (alt && Number(alt.purchasePrice) > 0) m = alt;
                                }
                                if (!m || typeof ekPerSalesUnit !== 'function') continue;
                                const r = ekPerSalesUnit(m, dd);
                                if (!r.known) continue;
                                pp.purchasePriceNet = Math.round(r.ek * 100) / 100;
                                geaendert = true; nPos++;
                            }
                            if (geaendert) { await db.put('offers', o); nOffers++; }
                        }
                        await setSetting('ekSnapshotV152', '1');
                        if (nPos > 0) {
                            console.log(`EK-Snapshot-Migration v152: ${nPos} Position(en) in ${nOffers} Angebot(en) ergaenzt.`);
                            showToast(`${nPos} Einkaufspreise in ${nOffers} Angeboten ergänzt.`, 'success');
                        }
                    }
                } catch (e) { console.warn('EK-Snapshot-Migration fehlgeschlagen (nicht kritisch):', e); }

                // QR-Code einer Anlage gescannt? -> direkt öffnen
                // Splash SOFORT ausblenden - egal was danach kommt, der Nutzer
                // sieht die App und bleibt nicht im Ladebildschirm hängen.
                this.hideSplash();

                try { this.setupResponsive(); } catch (e) { console.warn(e); }

                const anlageId = new URLSearchParams(window.location.search).get('anlage');
                try {
                    if (anlageId) {
                        this.navigate('equipment');
                        setTimeout(() => this.openEquipment(anlageId), 200);
                    } else {
                        this.navigateFromAddress(true);
                    }
                } catch (navErr) {
                    console.error('Seitenaufbau fehlgeschlagen:', navErr);
                }

                try { if (!KTM_SANDBOX) await repairLegacyIds(); } catch (e) { console.warn('ID-Reparatur fehlgeschlagen:', e); }
                try { await loadCustomization(); } catch (e) { console.warn('Anpassungen konnten nicht geladen werden:', e); }
                try {
                    const mats = await db.getAll('materials');
                    for (const m of mats) {
                        let changed = false;
                        if (!m.series && m.notes) {
                            const sm = String(m.notes).match(/Serie ([^·]+)/);
                            if (sm) { m.series = sm[1].trim(); changed = true; }
                        }
                        if (!(Number(m.bundleLength) > 0)) {
                            const bm = `${m.notes || ''} ${m.name || ''}`.match(/(\d+(?:[.,]\d+)?)\s*m\s*Bund/i);
                            if (bm) { m.bundleLength = parseFloat(bm[1].replace(',', '.')); changed = true; }
                        }
                        if (changed) await db.put('materials', m);
                    }
                } catch (e) { /* Migration optional */ }
                try {
                    for (const o of await db.getAll('offers')) {
                        if (typeof o.discountRate === 'number' && o.discountRate > 1) {
                            o.discountRate = Math.min(1, o.discountRate / 100);
                            await db.put('offers', o);
                        }
                    }
                } catch (e) { /* Reparatur optional */ }
                try { await loadLearned(); if (typeof KTM_LOGO_DEFAULT !== 'undefined') { const curLogo = await getSetting('companyLogo', ''); if (!curLogo || (typeof KTM_LOGO_OLD_PREFIX !== 'undefined' && curLogo.startsWith(KTM_LOGO_OLD_PREFIX))) { await setSetting('companyLogo', KTM_LOGO_DEFAULT); } } } catch (e) { /* optional */ }

                if (navigator.onLine) {
                    initialFullSync().then(initRealtime);
                } else {
                    updateSyncStatus('offline', '🔴 Offline');
                }
            },

            hideSplash() {
                const splash = document.getElementById('splash');
                if (splash) splash.style.display = 'none';
            },

            showSplashError(message) {
                const splash = document.getElementById('splash');
                const status = document.getElementById('splashStatus');
                if (!splash) return;
                splash.style.display = 'flex';
                if (status) status.textContent = 'Fehler beim Start';
                if (!splash.querySelector('.splash-error')) {
                    const errEl = document.createElement('div');
                    errEl.className = 'splash-error';
                    errEl.textContent = message;
                    splash.appendChild(errEl);
                    const retryBtn = document.createElement('button');
                    retryBtn.className = 'splash-retry';
                    retryBtn.textContent = 'Erneut versuchen';
                    retryBtn.onclick = () => window.location.reload();
                    splash.appendChild(retryBtn);
                }
            },

            setupNavigation() {
                document.querySelectorAll('.nav-item[data-page]').forEach(item => {
                    item.addEventListener('click', (e) => {
                        const page = item.dataset.page;
                        this.navigate(page);
                    });
                });

                history.scrollRestoration = 'manual';
                window.addEventListener('popstate', () => this.navigateFromAddress(true));
                document.getElementById('ktmSearchToggle')?.addEventListener('click', () => {
                    const topbar = document.getElementById('topbar');
                    const showing = topbar.classList.toggle('ktm-search-open');
                    document.getElementById('ktmSearchToggle').setAttribute('aria-expanded', String(showing));
                    if (showing) document.getElementById('globalSearch').focus();
                });
                if (KTM_SANDBOX) document.getElementById('ktmTestBanner').hidden = false;

                // Menü-Gruppen auf-/zuklappen
                document.querySelectorAll('.nav-group-head').forEach(head => {
                    head.addEventListener('click', () => {
                        head.setAttribute('aria-expanded', String(head.closest('.nav-group')?.classList.toggle('open')));
                    });
                });

                document.getElementById('syncBtn')?.addEventListener('click', async () => {
                    if (!navigator.onLine) {
                        showToast('Keine Internetverbindung.', 'error');
                        return;
                    }
                    if (!supabaseAvailable) {
                        showToast('Supabase ist nicht verbunden.', 'error');
                        return;
                    }
                    showToast('Synchronisiere...', 'info');
                    await initialFullSync();
                    showToast('Synchronisierung abgeschlossen.', 'success');
                });
            },

            toggleSidebar(force) {
                const sidebar = document.getElementById('sidebar');
                const overlay = document.getElementById('sidebarOverlay');
                if (!sidebar) return;
                const open = force === undefined ? !sidebar.classList.contains('open') : !!force;
                sidebar.classList.toggle('open', open);
                overlay?.classList.toggle('show', open);
            },

            routeURL(page, param = null) {
                const url = new URL(location.href);
                url.searchParams.delete('anlage');
                url.hash = '';
                url.searchParams.set('seite', page);
                if (param != null) url.searchParams.set('eintrag', String(param));
                else url.searchParams.delete('eintrag');
                return url;
            },
            navigateFromAddress(restore) {
                const q = new URLSearchParams(location.search);
                const page = Object.hasOwn(PAGE_TITLES, q.get('seite')) ? q.get('seite') : 'dashboard';
                this.navigate(page, parseId(q.get('eintrag')), { history: false, restore });
            },
            async copyProjectLink(id) {
                const url = this.routeURL('projects', id).href;
                try { await navigator.clipboard.writeText(url); showToast('Projektlink kopiert. Öffnet sich nur mit Zugriff auf das Projekt.', 'success'); }
                catch { window.prompt('Projektlink kopieren', url); }
            },
            openProjectDocuments(page, id) {
                if (listFilters[page]) Object.keys(listFilters[page]).forEach(k => listFilters[page][k] = '');
                this.navigate(page, id);
            },
            openDashboardTask(page, filter) {
                if (page === 'offers') Object.assign(listFilters.offers, { q:'', status: filter === 'followup' ? 'followup' : '' });
                if (page === 'invoices') Object.assign(listFilters.invoices, { q:'', status: filter === 'overdue' ? 'Überfällig' : '' });
                this.navigate(page);
            },
            async markOfferSent(id) {
                const offer = await db.get('offers', id);
                if (!offer || ![undefined, null, '', 'Angebot offen', 'Angebot gesendet'].includes(offer.status)) return;
                const modal = showModal('Versand erfassen', `<p>Nur einen tatsächlich erfolgten Versand erfassen. Es wird nichts verschickt.</p><label>Versanddatum <input id="ktmSentDate" type="date" value="${toLocalDateString(new Date())}"></label>`, async overlay => {
                    const date = overlay.querySelector('#ktmSentDate').value;
                    if (!date || date > toLocalDateString(new Date())) { showToast('Bitte ein gültiges Datum eingeben.', 'error'); return; }
                    await db.put('offers', { ...offer, status: 'Angebot gesendet', sentAt: new Date(date + 'T12:00:00').toISOString() });
                    overlay.remove();
                    this.navigate('offers', this.currentProjectId);
                });
                return modal;
            },
            catalogTabs(active) {
                const tabs = { materials:'Material und Bilder', katalogpreisCheck:'Listenpreise', preiskontrolle:'Rabatte', ekUebersicht:'Einkauf', katalogDuplikate:'Dubletten', katalogReferenz:'Blätterkatalog', katalogUpload:'Eigene Seiten' };
                return `<nav class="ktm-catalog-tabs" aria-label="Katalogpflege">${Object.entries(tabs).map(([k,v]) => `<button class="btn btn-sm ${active === k ? 'btn-primary' : 'btn-outline'}" ${active === k ? 'aria-current="page"' : ''} onclick="app.navigate('${k}')">${v}</button>`).join('')}</nav>`;
            },
            navigate(page, param = null, opts = {}) {
                const before = this._routeKey;
                this._routeScroll ||= new Map();
                const routeKey = JSON.stringify([page, param]);
                if (before && before !== routeKey && contentArea) this._routeScroll.set(before, contentArea.scrollTop);
                if (opts.history !== false && (!before || before !== routeKey)) history.pushState(null, '', this.routeURL(page, param));
                this._routeKey = routeKey;
                const seq = this._routeSeq = (this._routeSeq || 0) + 1;
                this._pageObserver?.disconnect();
                if (contentArea) contentArea.scrollTop = 0;
                this.currentPage = page;
                this.currentProjectId = param;

                document.querySelectorAll('.nav-item[data-page]').forEach(item => {
                    item.classList.remove('active');
                    item.removeAttribute('aria-current');
                    if (item.dataset.page === page) {
                        item.classList.add('active');
                        item.setAttribute('aria-current', 'page');
                        // Falls die aktive Seite in einer Gruppe liegt, Gruppe aufklappen
                        const grp = item.closest('.nav-group');
                        if (grp) { grp.classList.add('open'); grp.querySelector('.nav-group-head')?.setAttribute('aria-expanded', 'true'); }
                    }
                });

                document.getElementById('sidebar')?.classList.remove('open');
                document.getElementById('sidebarOverlay')?.classList.remove('show');
                setPageTitle(page);
                document.getElementById('topbar')?.classList.remove('ktm-search-open');
                document.getElementById('ktmSearchToggle')?.setAttribute('aria-expanded', 'false');
                const search = document.getElementById('globalSearch');
                if (search) search.value = '';
                updateBottomNav(page);

                // Kurzer Lade-Platzhalter (Skeleton), damit keine leere Fläche blinkt
                const skeletonKind = { dashboard: 'cards', customers: 'list', projects: 'list', materials: 'list', offers: 'list', invoices: 'list', orders: 'list', finanzuebersicht: 'cards', schnellangebot: 'list', katalogDuplikate: 'list', preiskontrolle: 'list', katalogpreisCheck: 'list', angebotDuplikate: 'list', ekUebersicht: 'list', equipment: 'cards', maintenance: 'list', kaelte: 'list' }[page];
                if (skeletonKind && typeof showLoadingSkeleton === 'function') showLoadingSkeleton(skeletonKind);

                const cat = ['katalog','katalogpflege','materials','katalogDuplikate','preiskontrolle','katalogpreisCheck','ekUebersicht','katalogReferenz','katalogUpload'].includes(page);
                const backToProject = ['offers','invoices','orders'].includes(page) && param != null;
                const calcForProject = page === 'calc' && param != null;
                if (cat || backToProject || calcForProject || opts.restore) {
                    const decorate = () => {
                        if (this._routeSeq !== seq) return;
                        if (cat && !contentArea.querySelector('.ktm-catalog-tabs')) contentArea.insertAdjacentHTML('afterbegin', this.catalogTabs(page === 'katalog' || page === 'katalogpflege' ? 'materials' : page));
                        if (backToProject && !contentArea.querySelector('.ktm-docs-back')) contentArea.insertAdjacentHTML('afterbegin', `<p class="ktm-docs-back"><button class="btn btn-sm btn-outline" onclick="app.navigate('projects', ${idJS(param)})">Zum Projekt</button> <button class="btn btn-sm btn-outline" onclick="app.navigate('${page}')">Alle anzeigen</button></p>`);
                        if (calcForProject && !contentArea.querySelector('.ktm-docs-back')) contentArea.insertAdjacentHTML('afterbegin', `<p class="ktm-docs-back">Berechnung für das gewählte Projekt <button class="btn btn-sm btn-outline" onclick="app.navigate('projects', ${idJS(param)})">Zum Projekt</button></p>`);
                        if (opts.restore && this._routeScroll.has(routeKey)) {
                            const top = this._routeScroll.get(routeKey);
                            contentArea.scrollTop = top;
                            if (page === 'projects' && param != null) window.__ktmKeepScroll = top;
                        }
                    };
                    this._pageObserver = new MutationObserver(records => { if (records.some(r => r.target === contentArea && r.removedNodes.length)) decorate(); });
                    this._pageObserver.observe(contentArea, { childList: true });
                }
                switch (page) {
                    case 'dashboard': renderDashboard(); break;
                    case 'calc': renderCalc(); break;
                    case 'customers': renderCustomers(); break;
                    case 'projects': renderProjects(param); break;
                    case 'calendar': renderCalendar(param); break;
                    case 'materials': renderMaterials(); break;
                    case 'offers': renderOffers(); break;
                    case 'orders': renderOrders(); break;
                    case 'equipment': renderEquipment(this.currentProjectId); break;
                    case 'maintenance': renderMaintenance(); break;
                    case 'katalog':
                    case 'katalogpflege': renderMaterials(); break;
                    case 'katalogReferenz': this.renderKatalog(param); break;
                    case 'katalogUpload': this.renderKatalogUpload(param); break;
                    case 'kaelte': renderKaelte(param); break;
                    case 'invoices': renderInvoices(); break;
                    case 'finanzuebersicht': renderFinanceOverview(); break;
                    case 'schnellangebot': renderSchnellAngebot(); break;
                    case 'katalogDuplikate': renderKatalogDuplikate(); break;
                    case 'preiskontrolle': renderPreiskontrolle(); break;
                    case 'katalogpreisCheck': renderKatalogpreisCheck(); break;
                    case 'angebotDuplikate': renderAngebotDuplikate(); break;
                    case 'ekUebersicht': renderEkUebersicht(); break;
                    case 'fields': renderFields(); break;
                    case 'settings': renderSettings(); break;
                    case 'backup': renderBackup(); break;
                    default: renderDashboard();
                }
            },

            setupSearch() {
                const searchInput = document.getElementById('globalSearch');
                searchInput.addEventListener('input', async (e) => {
                    const query = e.target.value.toLowerCase().trim();
                    if (query.length < 2 && query.length > 0) return;
                    if (query.length === 0) {
                        this.navigate(this.currentPage, this.currentProjectId);
                        return;
                    }

                    const customers = await db.getAll('customers');
                    const projects = await db.getAll('projects');
                    const materials = await db.getAll('materials');
                    const equipment = await db.getAll('equipment');
                    const offers = await db.getAll('offers');
                    const invoices = await db.getAll('invoices');

                    const results = [
                        ...customers.filter(c =>
                            (c.firstName + ' ' + c.lastName).toLowerCase().includes(query) ||
                            (c.phone || '').includes(query) ||
                            (c.city || '').toLowerCase().includes(query) ||
                            (c.street || '').toLowerCase().includes(query)
                        ).map(c => ({ type: 'Kunde', title: `${c.firstName} ${c.lastName}`, id: c.id, link: 'customers' })),
                        ...projects.filter(p =>
                            (p.title || '').toLowerCase().includes(query) ||
                            (p.status || '').toLowerCase().includes(query)
                        ).map(p => ({ type: 'Projekt', title: p.title, id: p.id, link: 'projects' })),
                        ...equipment.filter(e =>
                            `${e.manufacturer || ''} ${e.model || ''} ${e.serialNumber || ''} ${e.location || ''} ${e.refrigerant || ''}`.toLowerCase().includes(query)
                        ).map(e => ({ type: 'Anlage', title: `${e.manufacturer || ''} ${e.model || 'Anlage'}`.trim() + (e.serialNumber ? ' · SN ' + e.serialNumber : ''), id: e.id, link: 'equipment' })),
                        ...offers.filter(o =>
                            `${o.offerNumber || ''} ${o.title || ''} ${o.status || ''}`.toLowerCase().includes(query)
                        ).map(o => ({ type: 'Angebot', title: `${o.offerNumber || 'Angebot'}${o.title ? ' · ' + o.title : ''}`, id: o.id, link: 'offers' })),
                        ...invoices.filter(inv =>
                            `${inv.invoiceNumber || ''} ${inv.status || ''}`.toLowerCase().includes(query)
                        ).map(inv => ({ type: 'Rechnung', title: `${inv.invoiceNumber || 'Rechnung'}`, id: inv.id, link: 'invoices' })),
                        ...materials.filter(m =>
                            `${m.name || ''} ${m.manufacturer || ''} ${m.series || ''} ${m.articleNumber || ''}`.toLowerCase().includes(query)
                        ).map(m => ({ type: 'Material', title: m.name, id: m.id, link: 'materials' })),
                    ];

                    contentArea.innerHTML = `
                        <h1 class="page-title">Suchergebnisse für "${escapeHtml(query)}"</h1>
                        <div class="table-container">
                            <table>
                                <thead><tr><th>Typ</th><th>Name</th><th>Aktion</th></tr></thead>
                                <tbody>
                                    ${results.length > 0 ? results.map(r => `
                                        <tr>
                                            <td><span class="status-badge ${r.type === 'Kunde' ? 'status-neu' : r.type === 'Projekt' ? 'status-aktiv' : r.type === 'Anlage' ? 'status-offen' : r.type === 'Rechnung' ? 'status-bezahlt' : 'status-offen'}">${r.type}</span></td>
                                            <td><strong>${escapeHtml(r.title)}</strong></td>
                                            <td><button class="btn btn-sm btn-primary" onclick="app.navigate('${r.link}', ${idJS(r.id)})">Öffnen</button></td>
                                        </tr>
                                    `).join('') : '<tr><td colspan="3" style="text-align:center;color:var(--text-muted);">Keine Ergebnisse</td></tr>'}
                                </tbody>
                            </table>
                        </div>
                    `;
                });
            },

            setupTheme() {
                const toggle = document.getElementById('themeToggle');
                let saved = 'light';
                try { saved = localStorage.getItem('klima-theme') || 'light'; } catch (e) { /* Privater Modus o.ä. */ }
                document.body.dataset.theme = saved;
                toggle.innerHTML = saved === 'dark' ? '<span class="nav-icon">' + icon('sun') + '</span> Light Mode' : '<span class="nav-icon">' + icon('moon') + '</span> Dark Mode';

                toggle.addEventListener('click', () => {
                    const newTheme = document.body.dataset.theme === 'dark' ? 'light' : 'dark';
                    document.body.dataset.theme = newTheme;
                    try { localStorage.setItem('klima-theme', newTheme); } catch (e) { /* ignorieren */ }
                    toggle.innerHTML = newTheme === 'dark' ? '<span class="nav-icon">' + icon('sun') + '</span> Light Mode' : '<span class="nav-icon">' + icon('moon') + '</span> Dark Mode';
                });
            },

            setupResponsive() {
                const menuToggle = document.getElementById('menuToggle');
                const sidebar = document.getElementById('sidebar');
                const checkWidth = () => {
                    if (window.innerWidth <= 1024) {
                        menuToggle.style.display = 'flex';
                    } else {
                        menuToggle.style.display = 'none';
                        sidebar.classList.remove('open');
                    }
                };
                checkWidth();
                window.addEventListener('resize', checkWidth);
                menuToggle.addEventListener('click', () => {
                    const open = sidebar.classList.toggle('open');
                    document.getElementById('sidebarOverlay')?.classList.toggle('show', open);
                });
                document.getElementById('sidebarOverlay')?.addEventListener('click', () => {
                    sidebar.classList.remove('open');
                    document.getElementById('sidebarOverlay')?.classList.remove('show');
                });
                document.addEventListener('click', (e) => {
                    const bottomMenu = document.getElementById('bottomNavMenu');
                    if (window.innerWidth <= 1024 && !sidebar.contains(e.target) && e.target !== menuToggle && !menuToggle.contains(e.target) && !(bottomMenu && (e.target === bottomMenu || bottomMenu.contains(e.target)))) {
                        sidebar.classList.remove('open');
                        document.getElementById('sidebarOverlay')?.classList.remove('show');
                    }
                });
            },

            // ===== ANLAGEN =====
            async openEquipment(id = null, presetCustomerId = null) {
                const e = id ? await db.get('equipment', id) : null;
                const customers = await db.getAll('customers');
                const F = window.KTM_FGAS;
                const selCust = e ? e.customerId : presetCustomerId;
                const custOpts = customers.map(c => `<option value="${c.id}" ${String(selCust) === String(c.id) ? 'selected' : ''}>${escapeHtml((c.firstName || '') + ' ' + (c.lastName || ''))}</option>`).join('');
                const refOpts = (F ? F.REFRIGERANTS : []).map(r => `<option value="${r}" ${e && e.refrigerant === r ? 'selected' : ''}>${r} (GWP ${F.GWP[r]})</option>`).join('');

                const body = `
                    <div class="form-row">
                        <div class="form-group"><label>Hersteller</label><input type="text" id="eqManu" value="${escapeHtml(e?.manufacturer || '')}" placeholder="z. B. Daikin"></div>
                        <div class="form-group"><label>Modell</label><input type="text" id="eqModel" value="${escapeHtml(e?.model || '')}" placeholder="z. B. FTXM35R"></div>
                    </div>
                    <div class="form-row">
                        <div class="form-group"><label>Seriennummer</label><input type="text" id="eqSerial" value="${escapeHtml(e?.serialNumber || '')}"></div>
                        <div class="form-group"><label>Baujahr</label><input type="number" id="eqYear" value="${escapeHtml(e?.year || '')}" placeholder="2024"></div>
                    </div>
                    <div class="form-group"><label>Kunde</label><select id="eqCust"><option value="">– kein Kunde –</option>${custOpts}</select></div>
                    <div class="form-group"><label>Standort / Aufstellort</label><input type="text" id="eqLoc" value="${escapeHtml(e?.location || '')}" placeholder="z. B. Serverraum EG"></div>
                    <div class="form-row">
                        <div class="form-group"><label>Kältemittel</label><select id="eqRef" onchange="app._eqUpdateFgas()"><option value="">–</option>${refOpts}</select></div>
                        <div class="form-group"><label>Füllmenge (kg)</label><input type="number" step="0.01" id="eqFill" value="${escapeHtml(e?.fillKg || '')}" oninput="app._eqUpdateFgas()"></div>
                    </div>
                    <div class="form-row">
                        <div class="form-group"><label>Leistung (kW)</label><input type="number" step="0.1" id="eqPower" value="${escapeHtml(e?.power || '')}"></div>
                        <div class="form-group"><label>Letzte Dichtheitsprüfung</label><input type="date" id="eqLeak" value="${escapeHtml(e?.lastLeakCheck || '')}"></div>
                    </div>
                    <div id="eqFgasInfo" class="eq-fgas-info"></div>
                    <div class="form-group"><label>Garantie bis</label><input type="date" id="eqWarranty" value="${escapeHtml(e?.warrantyUntil || '')}"></div>
                    <div class="form-group"><label>Notizen</label><textarea id="eqNotes" rows="2">${escapeHtml(e?.notes || '')}</textarea></div>
                    ${id ? `<div class="form-group"><button type="button" class="btn btn-outline" style="width:100%;" onclick="app.openRefrigerantLog('${id}')">🧊 Kältemittelbuch öffnen</button></div>` : ''}
                    ${id ? `<div class="form-group"><label>Anlagen-QR-Code</label><div id="eqQr" class="eq-qr"></div><div style="font-size:12px;color:var(--text-muted);">Scannen öffnet diese Anlagenakte.</div></div>` : ''}
                `;

                const modal = showModal(id ? 'Anlage bearbeiten' : 'Neue Anlage', body, async (overlay) => {
                    const data = {
                        manufacturer: document.getElementById('eqManu')?.value.trim(),
                        model: document.getElementById('eqModel')?.value.trim(),
                        serialNumber: document.getElementById('eqSerial')?.value.trim(),
                        year: document.getElementById('eqYear')?.value.trim(),
                        customerId: document.getElementById('eqCust')?.value || null,
                        location: document.getElementById('eqLoc')?.value.trim(),
                        refrigerant: document.getElementById('eqRef')?.value || null,
                        fillKg: parseFloat(document.getElementById('eqFill')?.value) || null,
                        power: parseFloat(document.getElementById('eqPower')?.value) || null,
                        lastLeakCheck: document.getElementById('eqLeak')?.value || null,
                        warrantyUntil: document.getElementById('eqWarranty')?.value || null,
                        notes: document.getElementById('eqNotes')?.value.trim()
                    };
                    if (!data.manufacturer && !data.model) { showToast('Bitte Hersteller oder Modell angeben.', 'error'); return; }
                    if (id) { data.id = id; data.createdAt = e.createdAt; await db.put('equipment', data); }
                    else await db.add('equipment', data);
                    overlay.remove();
                    showToast('Anlage gespeichert.', 'success');
                    this.navigate('equipment');
                }, 'Speichern');

                setTimeout(() => { this._eqUpdateFgas(); if (id) this._eqRenderQr(id); }, 30);
            },

            _eqUpdateFgas() {
                const F = window.KTM_FGAS; if (!F) return;
                const ref = document.getElementById('eqRef')?.value;
                const fill = parseFloat(document.getElementById('eqFill')?.value) || 0;
                const box = document.getElementById('eqFgasInfo');
                if (!box) return;
                if (!ref || !fill) { box.innerHTML = ''; return; }
                const t = F.co2eq(ref, fill);
                const gwp = F.GWP[ref] || 0;
                const pflicht = t >= 5;
                box.innerHTML = `
                    <div class="fgas-line"><span>GWP ${ref}</span><strong>${gwp}</strong></div>
                    <div class="fgas-line"><span>CO₂-Äquivalent</span><strong>${t.toFixed(2)} t</strong></div>
                    <div class="fgas-line"><span>Dichtheitsprüfung</span><strong>${F.intervalLabel(t)}</strong></div>
                    ${pflicht ? '<div class="fgas-note">Diese Anlage ist nach F-Gase-VO prüf- und dokumentationspflichtig.</div>' : '<div class="fgas-note ok">Keine gesetzliche Prüfpflicht (unter 5 t CO₂e).</div>'}
                `;
            },

            _eqRenderQr(id) {
                const box = document.getElementById('eqQr');
                if (!box || typeof qrcode === 'undefined') return;
                try {
                    const url = window.location.origin + '/?anlage=' + id;
                    const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
                    box.innerHTML = qr.createImgTag(4, 8);
                } catch (e) { box.textContent = 'QR-Code konnte nicht erzeugt werden.'; }
            },

            // ===== KÄLTEMITTELBUCH (F-Gase-Nachweis) =====
            async openRefrigerantLog(equipmentId) {
                const eq = await db.get('equipment', equipmentId);
                if (!eq) return;
                const all = await db.getAll('refrigerantLog');
                const entries = all.filter(e => String(e.equipmentId) === String(equipmentId))
                    .sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

                // Bilanz: eingefüllt minus entnommen
                const filled = entries.filter(e => e.type === 'Einfüllung').reduce((s, e) => s + (Number(e.amountKg) || 0), 0);
                const removed = entries.filter(e => e.type === 'Entnahme').reduce((s, e) => s + (Number(e.amountKg) || 0), 0);
                const F = window.KTM_FGAS;

                const rows = entries.map(e => `
                    <div class="rl-row">
                        <div class="rl-type ${e.type === 'Einfüllung' ? 'in' : 'out'}">${e.type === 'Einfüllung' ? '➕' : '➖'}</div>
                        <div class="rl-body">
                            <div class="rl-main">${(Number(e.amountKg) || 0).toFixed(2)} kg ${escapeHtml(e.refrigerant || eq.refrigerant || '')}</div>
                            <div class="rl-sub">${e.date ? new Date(e.date).toLocaleDateString('de-AT') : ''}${e.technician ? ' · ' + escapeHtml(e.technician) : ''}${e.reason ? ' · ' + escapeHtml(e.reason) : ''}</div>
                        </div>
                        <button class="rl-del" onclick="app.deleteRefrigerantEntry('${e.id}','${equipmentId}')" title="Löschen">×</button>
                    </div>`).join('');

                showModal(`Kältemittelbuch – ${escapeHtml(eq.manufacturer || '')} ${escapeHtml(eq.model || '')}`, `
                    <div class="rl-balance">
                        <div class="rl-bal-item"><span>Eingefüllt</span><strong>${filled.toFixed(2)} kg</strong></div>
                        <div class="rl-bal-item"><span>Entnommen</span><strong>${removed.toFixed(2)} kg</strong></div>
                        <div class="rl-bal-item accent"><span>Aktuelle Füllung</span><strong>${(Number(eq.fillKg) || 0).toFixed(2)} kg</strong></div>
                    </div>
                    <div class="rl-add">
                        <div class="form-row">
                            <div class="form-group"><label>Vorgang</label><select id="rlType"><option value="Einfüllung">➕ Einfüllung / Nachfüllung</option><option value="Entnahme">➖ Entnahme / Absaugung</option></select></div>
                            <div class="form-group"><label>Menge (kg)</label><input type="number" step="0.01" id="rlAmount" placeholder="z. B. 0,80"></div>
                        </div>
                        <div class="form-row">
                            <div class="form-group"><label>Datum</label><input type="date" id="rlDate" value="${new Date().toISOString().slice(0, 10)}"></div>
                            <div class="form-group"><label>Techniker</label><input type="text" id="rlTech" placeholder="Name"></div>
                        </div>
                        <div class="form-group"><label>Grund / Notiz</label><input type="text" id="rlReason" placeholder="z. B. Erstbefüllung, Leckage-Reparatur"></div>
                        <button class="btn btn-primary" onclick="app.addRefrigerantEntry('${equipmentId}')">${icon('plus')} Buchung hinzufügen</button>
                    </div>
                    <div class="rl-list-title">Buchungen (${entries.length})</div>
                    <div class="rl-list">${rows || '<div class="empty-note" style="padding:16px;">Noch keine Buchungen. Dokumentiere hier jede Ein- und Ausbuchung von Kältemittel (F-Gase-Nachweis).</div>'}</div>
                `, null, null);
            },

            async addRefrigerantEntry(equipmentId) {
                const type = document.getElementById('rlType')?.value;
                const amount = parseFloat(document.getElementById('rlAmount')?.value);
                if (!(amount > 0)) { showToast('Bitte eine Menge größer 0 eingeben.', 'error'); return; }
                const eq = await db.get('equipment', equipmentId);
                const entry = {
                    equipmentId,
                    type,
                    amountKg: amount,
                    refrigerant: eq?.refrigerant || '',
                    date: document.getElementById('rlDate')?.value || new Date().toISOString().slice(0, 10),
                    technician: document.getElementById('rlTech')?.value.trim(),
                    reason: document.getElementById('rlReason')?.value.trim()
                };
                await db.add('refrigerantLog', entry);

                // Füllmenge der Anlage automatisch anpassen
                if (eq) {
                    const delta = type === 'Einfüllung' ? amount : -amount;
                    eq.fillKg = Math.max(0, (Number(eq.fillKg) || 0) + delta);
                    await db.put('equipment', eq);
                }
                showToast('Buchung gespeichert.', 'success');
                document.querySelector('.modal-overlay')?.remove();
                this.openRefrigerantLog(equipmentId);
            },

            async deleteRefrigerantEntry(entryId, equipmentId) {
                const entry = await db.get('refrigerantLog', entryId);
                await db.delete('refrigerantLog', entryId);
                // Füllmenge zurückrechnen
                if (entry) {
                    const eq = await db.get('equipment', equipmentId);
                    if (eq) {
                        const delta = entry.type === 'Einfüllung' ? -(Number(entry.amountKg) || 0) : (Number(entry.amountKg) || 0);
                        eq.fillKg = Math.max(0, (Number(eq.fillKg) || 0) + delta);
                        await db.put('equipment', eq);
                    }
                }
                showToast('Buchung gelöscht.', 'info');
                document.querySelector('.modal-overlay')?.remove();
                this.openRefrigerantLog(equipmentId);
            },

            // ===== WARTUNG =====
            insertChecklistTemplate(type) {
                const templates = {
                    split: [
                        'Innengerät: Filter reinigen/tauschen',
                        'Verdampfer-Lamellen reinigen',
                        'Kondensatablauf und -wanne prüfen/reinigen',
                        'Kältemitteldruck / Betriebsdruck prüfen',
                        'Sichtprüfung auf Leckagen (Verschraubungen)',
                        'Außengerät: Verflüssiger reinigen',
                        'Lüfter/Ventilator prüfen',
                        'Elektrische Anschlüsse/Klemmen kontrollieren',
                        'Funktionstest Heizen/Kühlen',
                        'Temperaturen messen und protokollieren'
                    ],
                    vrf: [
                        'Alle Innengeräte: Filter reinigen',
                        'Kondensatpumpen/-ablauf je Gerät prüfen',
                        'Außeneinheit(en): Wärmetauscher reinigen',
                        'Kältemittelfüllung / Unterkühlung prüfen',
                        'Dichtheitsprüfung nach F-Gase-VO',
                        'Kommunikation/Adressierung der Geräte prüfen',
                        'Verdichter-Betriebsstunden auslesen',
                        'Fehlerspeicher auslesen',
                        'Elektrik und Absicherung kontrollieren',
                        'Funktionstest aller Zonen'
                    ],
                    waermepumpe: [
                        'Wärmequelle prüfen (Luft/Sole/Wasser)',
                        'Verdampfer/Verflüssiger reinigen',
                        'Kältemitteldruck und Unterkühlung prüfen',
                        'Heizungswasserdruck kontrollieren',
                        'Umwälzpumpen prüfen',
                        'Pufferspeicher / Warmwasser prüfen',
                        'Sicherheitsventil und Ausdehnungsgefäß prüfen',
                        'JAZ / Betriebsdaten auslesen',
                        'Elektrik und Reglereinstellungen prüfen',
                        'Dichtheitsprüfung nach F-Gase-VO'
                    ],
                    kaelte: [
                        'Verflüssiger und Verdampfer reinigen',
                        'Kältemittelfüllung / Schauglas prüfen',
                        'Verdichter: Öl, Druck, Betriebsstunden',
                        'Abtausystem prüfen (Funktion/Zeiten)',
                        'Dichtheitsprüfung nach F-Gase-VO (Protokoll!)',
                        'Temperaturen Kühlraum/Kühlmöbel messen',
                        'Türen/Dichtungen der Kühlstellen prüfen',
                        'Regelung und Alarme testen',
                        'Elektrik, Schütze, Klemmen prüfen',
                        'Ergebnisse dokumentieren'
                    ]
                };
                const list = templates[type];
                if (!list) return;
                const ta = document.getElementById('mntCheck');
                if (!ta) return;
                const text = list.map(x => '☐ ' + x).join('\n');
                ta.value = ta.value.trim() ? (ta.value.trim() + '\n' + text) : text;
                showToast('Vorlage eingefügt – du kannst sie anpassen.', 'success');
            },

            async openMaintenance(id = null) {
                const m = id ? await db.get('maintenance', id) : null;
                const equipment = await db.getAll('equipment');
                const customers = await db.getAll('customers');
                const eqOpts = equipment.map(e => `<option value="${e.id}" ${m && String(m.equipmentId) === String(e.id) ? 'selected' : ''}>${escapeHtml((e.manufacturer || '') + ' ' + (e.model || 'Anlage'))}</option>`).join('');
                const custOpts = customers.map(c => `<option value="${c.id}" ${m && String(m.customerId) === String(c.id) ? 'selected' : ''}>${escapeHtml((c.firstName || '') + ' ' + (c.lastName || ''))}</option>`).join('');
                const intervals = ['monatlich', 'vierteljährlich', 'halbjährlich', 'jährlich', '2-jährlich'];
                const intOpts = intervals.map(i => `<option value="${i}" ${m && m.interval === i ? 'selected' : ''}>${i}</option>`).join('');

                const body = `
                    <div class="form-group"><label>Anlage</label><select id="mntEq"><option value="">– Anlage wählen –</option>${eqOpts}</select></div>
                    <div class="form-group"><label>Kunde</label><select id="mntCust"><option value="">– kein Kunde –</option>${custOpts}</select></div>
                    <div class="form-row">
                        <div class="form-group"><label>Intervall</label><select id="mntInt">${intOpts}</select></div>
                        <div class="form-group"><label>Nächste Wartung</label><input type="date" id="mntNext" value="${escapeHtml(m?.nextDue || '')}"></div>
                    </div>
                    <div class="form-group"><label>Wartungs-Checkliste</label>
                        <div class="mnt-templates">
                            <span class="mnt-tpl-label">Vorlage einfügen:</span>
                            <button type="button" class="btn btn-sm btn-outline" onclick="app.insertChecklistTemplate('split')">Split-Klima</button>
                            <button type="button" class="btn btn-sm btn-outline" onclick="app.insertChecklistTemplate('vrf')">VRF / Multisplit</button>
                            <button type="button" class="btn btn-sm btn-outline" onclick="app.insertChecklistTemplate('waermepumpe')">Wärmepumpe</button>
                            <button type="button" class="btn btn-sm btn-outline" onclick="app.insertChecklistTemplate('kaelte')">Gewerbekälte</button>
                        </div>
                        <textarea id="mntCheck" rows="6" placeholder="Vorlage oben wählen oder eigene Punkte eingeben (eine Zeile pro Punkt)">${escapeHtml(m?.checklist || '')}</textarea>
                    </div>
                    <div class="form-group"><label>Notizen</label><textarea id="mntNotes" rows="2">${escapeHtml(m?.notes || '')}</textarea></div>
                `;

                showModal(id ? 'Wartungsplan bearbeiten' : 'Neuer Wartungsplan', body, async (overlay) => {
                    const data = {
                        equipmentId: document.getElementById('mntEq')?.value || null,
                        customerId: document.getElementById('mntCust')?.value || null,
                        interval: document.getElementById('mntInt')?.value,
                        nextDue: document.getElementById('mntNext')?.value || null,
                        checklist: document.getElementById('mntCheck')?.value.trim(),
                        notes: document.getElementById('mntNotes')?.value.trim()
                    };
                    if (!data.equipmentId && !data.customerId) { showToast('Bitte Anlage oder Kunde wählen.', 'error'); return; }
                    if (id) { data.id = id; data.createdAt = m.createdAt; await db.put('maintenance', data); }
                    else await db.add('maintenance', data);
                    overlay.remove();
                    showToast('Wartungsplan gespeichert.', 'success');
                    this.navigate('maintenance');
                }, 'Speichern');
            },

            // Arbeitsleistung als drei nachvollziehbare Zeilen statt einer Pauschale:
            // Anfahrt, Montage je Geraet und Leitungsverlegung je Laufmeter.
            // settingKey sorgt dafuer, dass eine Preisaenderung direkt den Stundensatz
            // bzw. Meterpreis der App neu setzt - nicht nur diese eine Position.
            // Rohrleitungsanschluss je Leistungsklasse - so wie er in den
            // Herstellerkatalogen (Daikin, Samsung, LG, Hisense) angegeben ist.
            _rohrDim(kw, hersteller, serie) {
                // LG Standard Plus PM15SK.NSJ (4,2 kW) ist laut Herstellerkatalog eine
                // Ausnahme von der 4,5-kW-Schwelle: 1/2" Gas statt 3/8".
                const lgAusnahme = /lg/i.test(hersteller || '') && /standard plus/i.test(serie || '') && Math.abs(kw - 4.2) < 0.05;
                if (lgAusnahme) return { fluessig: '1/4', gas: '1/2' };
                if (kw <= 0 || kw <= 4.5) return { fluessig: '1/4', gas: '3/8' };   // 6,35 | 9,52
                // Daikin Sensira/Comfora bleiben laut Katalog bis 7,1 kW bei 12,70
                const daikinSingle = /daikin/i.test(hersteller || '') && /sensira|comfora/i.test(serie || '');
                if (daikinSingle && kw <= 7.2) return { fluessig: '1/4', gas: '1/2' };
                if (kw <= 6.2) return { fluessig: '1/4', gas: '1/2' };              // 6,35 | 12,70
                return { fluessig: '1/4', gas: '5/8' };                             // 6,35 | 15,88
            },

            // EINE Montagezeile im Angebot. Die Rechnung dahinter bleibt realistisch
            // (Anfahrt + je Geraet + Laufmeter), sie wird nur zusammengefasst -
            // der Kunde sieht eine Pauschale, nicht drei Arbeitspositionen.
            async _montagePositionen(anzGeraete, meter) {
                const base   = Number(await getSetting('montageBase',      200)) || 200;
                const perDev = Number(await getSetting('montagePerDevice', 350)) || 350;
                const perM   = Number(await getSetting('montagePerMeter',   25)) || 25;
                const m = Math.round((Number(meter) || 0) * 10) / 10;
                const n = Number(anzGeraete) || 1;
                return [{
                    materialId: null, name: 'Montagepauschale',
                    manufacturer: '', articleNumber: '', category: 'Arbeitsleistung', bauart: '',
                    unit: 'Psch', quantity: 1, price: base + perDev * n + perM * m, discount: 0,
                    // Arbeitsleistung wird als eigener Betrag gefuehrt: kein
                    // Material-Aufschlag, und der eingegebene Betrag bleibt der Betrag.
                    priceIncludesVat: true,
                    // Die Pauschale wird IMMER gerechnet. Angepasst werden die Saetze,
                    // nicht der Endbetrag - so skaliert sie beim naechsten Angebot weiter.
                    rates: { base, perDev, perM, n, m }
                }];
            },

            // Schreibt die Positionen als echte Projektmaterialien. Nur so tauchen sie
            // in der Projektansicht auf und lassen sich dort einzeln aendern oder
            // loeschen - das Angebot allein reicht dafuer nicht.
            async _positionenAlsProjektmaterial(projId, positions, roomId = null) {
                let n = 0;
                for (const p of positions) {
                    if (!(Number(p.quantity) > 0)) continue;
                    await db.add('projectMaterials', {
                        projectId: projId, materialId: p.materialId || null, roomId,
                        quantity: Number(p.quantity), unit: p.unit || 'Stk',
                        size: p.size || '', price: Number(p.price) || 0,
                        note: p.materialId ? 'Aus Schnellrechner' : p.name
                    });
                    n++;
                }
                return n;
            },

            // Legt je nach Wahl Projektmaterial + Angebot an, oder nur das Projektmaterial.
            async saveCalculationToOpenProject(result) {
                if (this.currentPage !== 'calc' || this.currentProjectId == null) return false;
                const p = await db.get('projects', this.currentProjectId);
                if (!p) { showToast('Das Zielprojekt ist nicht mehr verfügbar.', 'error'); return true; }
                if (!await showConfirm(`Ausgewählte Positionen zu „${escapeHtml(p.title || 'Projekt')}“ hinzufügen? Vorhandene Räume und Materialien werden nicht überschrieben.`, {title:'Bestehendes Projekt',okText:'Hinzufügen'})) return true;
                showToast(await this._positionenAnlegen(p.id, result), 'success');
                this.navigate('projects', p.id);
                return true;
            },

            async _positionenAnlegen(projId, r, roomId = null) {
                const total = r.positions.reduce((a, p) => a + p.price * p.quantity, 0);
                const teile = [];
                if (r.toProject) {
                    const n = await this._positionenAlsProjektmaterial(projId, r.positions, roomId);
                    teile.push(`${n} Materialpositionen im Projekt`);
                }
                if (r.toOffer) {
                    const offerNum = await getNextAutoNumber();
                    const project = await db.get('projects', projId);
                    const gd = Number(r.globalDisc) || 0;
                    const offer = {
                        offerNumber: offerNum, projectId: projId, customerId: project?.customerId ?? null, status: 'Angebot offen',
                        positions: r.positions, totalPrice: total, vatEnabled: true, vatRate: 0.20,
                        discountEnabled: gd > 0, discountRate: gd / 100, createdAt: new Date().toISOString()
                    };
                    // Summen zentral rechnen lassen (Positionsrabatt, Gesamtrabatt, MwSt je Kategorie)
                    await this.saveOfferDraft(offer);
                    teile.push(`Angebot ${offerNum}${gd > 0 ? ` (−${gd} %)` : ''}`);
                }
                return `Angelegt: ${teile.join(' · ')}.`;
            },

            // Schluessel, unter dem ein geaenderter Richtwert-Preis gemerkt wird.
            _posKey(name) {
                return 'posPreis_' + String(name || '').toLowerCase()
                    .replace(/[äöüß]/g, c => ({ 'ä':'ae','ö':'oe','ü':'ue','ß':'ss' }[c]))
                    .replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
            },

            // WURZEL-FIX (Problem 2): jede Stuecklisten-Position bekommt eine echte
            // Katalog-Referenz statt "materialId: null". Vorher liess jeder der drei
            // Stuecklisten-Wege (Kuehllast-Rechner, Direkt-Konfiguration, Multi-Split)
            // bei fehlendem Katalogtreffer eine Position OHNE materialId entstehen - mit
            // je eigenem fest verdrahteten Richtwert. Dieselbe Positionsart konnte dadurch
            // zu unterschiedlichen Zeitpunkten mit unterschiedlichem Preis UND ohne
            // Artikelnummer/Marke im Untertitel im selben Angebot landen ("Kabelkanal
            // 100mm2" 2x mit 17,28 und 14,40).
            //
            // ensureCatalogMaterial sucht zuerst nach einem vorhandenen Material mit
            // exakt demselben Namen (case-insensitiv) - findet es eins, wird IMMER
            // dessen aktueller Preis verwendet, nie der Richtwert. Gibt es keins, wird
            // GENAU EINMAL ein neues Material mit dem Richtwert als Startpreis angelegt.
            // Ab dann hat jede folgende Position denselben materialId, denselben Preis,
            // dieselbe Artikelnummer/Marke im Untertitel - und laesst sich in
            // recomputeOffer() zuverlaessig zu einer Zeile zusammenfassen.
            _matEnsureCache: null,
            async ensureCatalogMaterial({ name, category, unit, price, bauart }) {
                // Vergleich ohne Leerzeichen/Sonderzeichen, damit "Kondensatschlauch" und
                // "Kondensat Schlauch 16mm" als DASSELBE Material erkannt werden. Ein zu
                // strenger Vergleich hat hier Duplikate ohne Einkaufspreis angelegt,
                // waehrend die gepflegten Originale unbenutzt blieben ("EK fehlt").
                const schluessel = (v) => String(v || '').toLowerCase()
                    .replace(/[äöüß]/g, c => ({ 'ä':'ae','ö':'oe','ü':'ue','ß':'ss' }[c]))
                    .replace(/[^a-z0-9]/g, '');
                const key = schluessel(name);
                if (!key) return null;
                if (!this._matEnsureCache) {
                    this._matEnsureCache = [];
                    for (const m of await db.getAll('materials')) {
                        const k = schluessel(m.name);
                        if (k) this._matEnsureCache.push({ k, m });
                    }
                }
                // 1. exakte Uebereinstimmung, 2. eines enthaelt das andere (dabei das
                // Material mit gepflegtem Einkaufspreis bevorzugen)
                const kandidaten = this._matEnsureCache.filter(e => e.k === key)
                    .concat(this._matEnsureCache.filter(e => e.k !== key && (e.k.includes(key) || key.includes(e.k))));
                if (kandidaten.length) {
                    const mitEk = kandidaten.find(e => Number(e.m.purchasePrice) > 0);
                    return (mitEk || kandidaten[0]).m;
                }
                const neu = {
                    manufacturer: '', series: 'Standard', category: category || 'Zubehör',
                    bauart: bauart || 'Zubehör', name: String(name).trim(),
                    articleNumber: '', size: '', sellingPrice: Math.round((Number(price) || 0) * 100) / 100,
                    unit: unit || 'Stk', notes: 'Automatisch aus dem Schnellrechner angelegt – Preis prüfen'
                };
                const id = await db.add('materials', neu);
                neu.id = id;
                this._matEnsureCache.push({ k: key, m: neu });
                return neu;
            },

            _calcPreviewMaterial(mats, name, category, unit) {
                const exact = mats.filter(m => normalizeArtName(m.name) === normalizeArtName(name) &&
                    (!category || m.category === category) && matNetto(m) > 0 &&
                    (m.unit === unit || (unit === 'm' && ['Rolle','Bund','Stange'].includes(m.unit) && Number(m.bundleLength) > 0)));
                if (exact.length === 1) return exact[0];
                // Kein willkürlicher Ersatz, kein geschätzter Lieferantenpreis und
                // keine Änderung der Materialdaten nur durch Öffnen der Vorschau.
                return { name, category: category || 'Zubehör', unit, sellingPrice: 0 };
            },

            // Vorschau der Stueckliste: jede Position einzeln, Preis aenderbar.
            // Geaenderte Preise werden als neuer Standard gemerkt - bei Katalog-
            // artikeln direkt am Material, sonst als gespeicherter Richtwert.
            async openStuecklisteVorschau(positions, meta) {
                const rowHtml = (p, i) => `
                    <div class="sl-row" data-i="${i}">
                        <input type="checkbox" class="sl-take" data-take="${i}" checked title="Position übernehmen">
                        <div class="sl-name">
                            <div class="sl-title">${escapeHtml(p.name)}</div>
                            <div class="sl-meta">${p.articleNumber ? 'Art.-Nr. ' + escapeHtml(p.articleNumber) + ' · ' : ''}${p.notes ? escapeHtml(p.notes) + '<br>' : ''}${
                                p.listenpreisGeschuetzt ? '🔒 Listenpreis'
                                : (typeof isLaborPos === 'function' && isLaborPos(p)) ? '<span style="color:var(--warning);">⏱️ Arbeitsleistung – ohne USt-Aufschlag und ohne Rabatt</span>'
                                : p.rates ? '<span style="color:var(--success);">rechnet immer mit</span>'
                                : p.materialId ? '<span style="color:var(--success);">Katalog</span>'
                                : '<span style="color:var(--warning);">Richtwert</span>'}</div>
                        </div>
                        <div class="sl-price">
                            <input type="number" step="0.01" min="0" value="${Number(p.price).toFixed(2)}" data-price="${i}" ${p.rates ? 'readonly' : ''}>
                            <span>€</span>
                        </div>
                        <div class="sl-sum" data-sum="${i}">${formatCurrency(p.price * p.quantity)}</div>
                        <div class="sl-line2">
                            <label>Menge <input type="number" step="0.1" min="0" value="${p.quantity}" data-qty="${i}"></label>
                            <label>Rabatt <input type="number" step="1" min="0" max="100" value="${p.discount || 0}" data-disc="${i}"> %</label>
                            <span class="sl-unit">${escapeHtml(p.unit || 'Stk')}</span>
                        </div>
                        ${p.rates ? `<div class="sl-rates">
                            <label>Anfahrt<input type="number" step="1" min="0" value="${p.rates.base}" data-rate="base"></label>
                            <label>je Gerät (${p.rates.n})<input type="number" step="1" min="0" value="${p.rates.perDev}" data-rate="perDev"></label>
                            <label>je lfm (${p.rates.m})<input type="number" step="1" min="0" value="${p.rates.perM}" data-rate="perM"></label>
                        </div>` : ''}
                    </div>`;
                const rows = positions.map(rowHtml).join('');

                // Problem 2c: gleicher Name, aber unterschiedliche Katalog-Referenz -
                // NICHT still vermischen, sondern sichtbar warnen.
                const konflikte = (typeof detectPositionNameConflicts === 'function')
                    ? detectPositionNameConflicts(positions) : [];

                const html = `
                    <div style="font-size:13px;color:var(--text-secondary);margin-bottom:10px;">
                        ${escapeHtml(meta.titel || '')}<br>
                        Preise sind Endpreise inkl. 20 % USt. und lassen sich hier ändern.
                    </div>
                    ${konflikte.length ? `<div class="sl-warn">⚠️ ${konflikte.length} Artikelname${konflikte.length > 1 ? 'n' : ''} mit unterschiedlichen Katalog-Einträgen: ${konflikte.map(k => `„${escapeHtml(k.name)}“ (${k.preise.map(p => formatCurrency(p)).join(' / ')})`).join(', ')}. Bitte prüfen, ob das zwei verschiedene Artikel sind oder im Katalog zusammengeführt werden sollten.</div>` : ''}
                    <div class="sl-list" id="slList">${rows}</div>
                    <button type="button" class="sl-add-btn" id="slAddBtn">+ Position hinzufügen</button>
                    <div class="sl-addform" id="slAddForm" hidden>
                        <input type="text" id="slAddName" placeholder="Bezeichnung, z. B. Kernbohrung 80 mm">
                        <div class="sl-addrow">
                            <input type="number" id="slAddQty" value="1" step="0.1" min="0">
                            <input type="text" id="slAddUnit" value="Stk">
                            <input type="number" id="slAddPrice" value="0" step="0.01" min="0">
                        </div>
                        <button type="button" class="btn btn-primary" id="slAddOk">Übernehmen</button>
                    </div>
                    <div class="sl-total"><span>Zwischensumme inkl. USt.</span><strong id="slSub">–</strong></div>
                    <div class="sl-global"><label>Gesamtrabatt auf alle Positionen
                        <span><input type="number" id="slGlobalDisc" value="0" step="1" min="0" max="100"> %</span></label></div>
                    <div class="sl-total sl-total--final"><span>Summe inkl. USt.</span><strong id="slTotal">–</strong></div>
                    <label style="display:flex;gap:9px;align-items:flex-start;font-size:13px;margin-top:12px;">
                        <input type="checkbox" id="slRemember" style="margin-top:3px;">
                        <span>Geänderte Preise als Standard merken<br>
                        <span style="color:var(--text-muted);font-size:12px;">Gilt für Material, Richtwerte und Arbeitszeit – Meter- und Gerätepreise der Montage werden dabei direkt neu gesetzt. <strong>Klimageräte sind ausgenommen:</strong> deren Listenpreis bleibt unverändert, deine Änderung gilt nur für dieses Angebot.</span></span>
                    </label>
                    ${meta.requireCompatibility ? '<label class="ae-check"><input type="checkbox" id="slCompatibility"> Gerätekombination und Leitungslängen anhand der Herstellerdaten geprüft.</label>' : ''}
                    <div class="form-group" style="margin-top:12px;">
                        <label>Was soll angelegt werden?</label>
                        <label style="display:flex;gap:9px;align-items:flex-start;font-size:13px;margin-top:4px;">
                            <input type="checkbox" id="slToProject" checked style="margin-top:3px;">
                            <span>Als Material ins Projekt übernehmen<br>
                            <span style="color:var(--text-muted);font-size:12px;">Dort einzeln änderbar, ergänzbar und löschbar.</span></span>
                        </label>
                        <label style="display:flex;gap:9px;align-items:flex-start;font-size:13px;margin-top:8px;">
                            <input type="checkbox" id="slToOffer" style="margin-top:3px;">
                            <span>Angebot erstellen<br>
                            <span style="color:var(--text-muted);font-size:12px;">Mit denselben Positionen und Preisen.</span></span>
                        </label>
                        <div style="font-size:12px;color:var(--text-muted);margin-top:8px;">
                            Beides ankreuzen ist möglich – dann wird das Angebot zusätzlich zum Projektmaterial geschrieben.
                        </div>
                    </div>`;

                return new Promise((resolve) => {
                    const overlay = showModal(meta.modalTitel || 'Positionen prüfen', html, async (ov) => {
                        const out = positions.map((p, i) => ({
                            ...p,
                            price: parseFloat(ov.querySelector(`[data-price="${i}"]`)?.value) || 0,
                            quantity: parseFloat(ov.querySelector(`[data-qty="${i}"]`)?.value) || 0,
                            discount: parseFloat(ov.querySelector(`[data-disc="${i}"]`)?.value) || 0,
                            _take: ov.querySelector(`[data-take="${i}"]`)?.checked !== false
                        }));
                        if (meta.requireCompatibility && !ov.querySelector('#slCompatibility')?.checked) {
                            showToast('Bitte Gerätekombination und Leitungslängen zuerst anhand der Herstellerdaten prüfen.', 'error');
                            return;
                        }
                        const selected = out.filter(p => p._take && p.quantity > 0);
                        if (!selected.length || (!ov.querySelector('#slToProject')?.checked && !ov.querySelector('#slToOffer')?.checked)) {
                            showToast('Bitte Positionen und ein Ziel zur Übernahme auswählen.', 'error');
                            return;
                        }
                        if (selected.some(p => !(p.price > 0))) {
                            showToast('Mindestens eine gewählte Position hat keinen Preis. Bitte Preis ergänzen oder die Position abwählen.', 'error');
                            return;
                        }
                        // Montagesaetze immer sichern - dann rechnet die Pauschale beim
                        // naechsten Angebot mit den neuen Saetzen weiter.
                        for (let i = 0; i < positions.length; i++) {
                            if (!positions[i].rates) continue;
                            const row = ov.querySelector(`.sl-row[data-i="${i}"]`);
                            if (!row) continue;
                            for (const [k, key] of [['base','montageBase'],['perDev','montagePerDevice'],['perM','montagePerMeter']]) {
                                const v = parseFloat(row.querySelector(`[data-rate="${k}"]`)?.value);
                                if (ov.querySelector('#slRemember')?.checked && out[i]._take && v >= 0 && v !== positions[i].rates[k]) await setSetting(key, String(v));
                            }
                            delete out[i].rates;
                        }
                        if (ov.querySelector('#slRemember')?.checked) {
                            let n = 0, geschuetzt = 0;
                            for (let i = 0; i < out.length; i++) {
                                if (!out[i]._take || Math.abs(out[i].price - positions[i].price) < 0.005) continue;
                                // Klimageraete: geaenderter Preis gilt nur fuer dieses Angebot.
                                // Der Listenpreis kommt aus der Herstellerpreisliste und wird
                                // ueber den Haendlerrabatt gerechnet - den darf ein einzelnes
                                // Angebot nicht dauerhaft verstellen.
                                if (out[i].listenpreisGeschuetzt) { geschuetzt++; continue; }
                                if (out[i].rates) continue;   // Saetze werden separat gespeichert
                                if (out[i].settingKey) {
                                    await setSetting(out[i].settingKey, String(out[i].price)); n++;
                                } else if (out[i].materialId) {
                                    const m = await db.get('materials', out[i].materialId);
                                    // out[i].price ist ein Endpreis inkl. 20 % -> zurueck auf netto
                                    if (m) {
                                        let neu = Number(out[i].price) || 0;
                                        neu = (typeof matNetto === 'function') ? matNetto({ sellingPrice: neu, priceIncludesVat: true }) : neu / 1.2;
                                        const bl = Number(m.bundleLength) || 0;
                                        if (out[i].unit === 'm' && ['Rolle','Bund','Stange'].includes(m.unit || '') && bl > 0) neu *= bl;
                                        await db.put('materials', { ...m, sellingPrice: Math.round(neu * 100) / 100, priceIncludesVat: false }); n++;
                                    }
                                } else {
                                    await setSetting(this._posKey(out[i].name), String(out[i].price)); n++;
                                }
                            }
                            const teile = [];
                            if (n) teile.push(`${n} Preis${n > 1 ? 'e' : ''} als Standard gespeichert`);
                            if (geschuetzt) teile.push(`${geschuetzt} Gerätepreis${geschuetzt > 1 ? 'e' : ''} nur für dieses Angebot geändert`);
                            if (teile.length) showToast(teile.join(' · '), 'success');
                        }
                        const toProject = !!ov.querySelector('#slToProject')?.checked;
                        const toOffer   = !!ov.querySelector('#slToOffer')?.checked;
                        if (!toProject && !toOffer) {
                            showToast('Bitte mindestens eins auswählen: Projekt oder Angebot.', 'error');
                            return;   // Modal bleibt offen
                        }
                        // Abgewaehlte Positionen fliegen raus
                        const final = out.filter(p => p._take && p.quantity > 0).map(p => { const q = { ...p }; delete q._take; return q; });
                        if (!final.length) { showToast('Es ist keine Position übernommen.', 'error'); return; }
                        const globalDisc = parseFloat(ov.querySelector('#slGlobalDisc')?.value) || 0;
                        ov.remove();
                        resolve({ positions: final, toProject, toOffer, globalDisc });
                    }, () => resolve(null), { wide: true });

                    const recalc = () => {
                        // Montagepauschale immer aus den Saetzen rechnen
                        positions.forEach((p, i) => {
                            if (!p.rates) return;
                            const row = overlay.querySelector(`.sl-row[data-i="${i}"]`);
                            if (!row) return;
                            const g = k => parseFloat(row.querySelector(`[data-rate="${k}"]`)?.value) || 0;
                            const neu = g('base') + g('perDev') * p.rates.n + g('perM') * p.rates.m;
                            const inp = row.querySelector(`[data-price="${i}"]`);
                            if (inp) inp.value = neu.toFixed(2);
                        });
                        let t = 0;
                        positions.forEach((p, i) => {
                            const row = overlay.querySelector(`.sl-row[data-i="${i}"]`);
                            if (!row) return;
                            const an = row.querySelector(`[data-take="${i}"]`)?.checked !== false;
                            row.classList.toggle('sl-row--off', !an);
                            const v = parseFloat(row.querySelector(`[data-price="${i}"]`)?.value) || 0;
                            const q = parseFloat(row.querySelector(`[data-qty="${i}"]`)?.value) || 0;
                            const d = parseFloat(row.querySelector(`[data-disc="${i}"]`)?.value) || 0;
                            const sum = an ? v * q * (1 - d / 100) : 0;
                            t += sum;
                            const el = row.querySelector(`[data-sum="${i}"]`);
                            if (el) el.textContent = an ? formatCurrency(sum) : '—';
                        });
                        const g = parseFloat(overlay.querySelector('#slGlobalDisc')?.value) || 0;
                        const sub = overlay.querySelector('#slSub');
                        if (sub) sub.textContent = formatCurrency(t);
                        const tot = overlay.querySelector('#slTotal');
                        if (tot) tot.textContent = formatCurrency(t * (1 - g / 100));
                    };
                    const bind = () => overlay.querySelectorAll('[data-price], [data-rate], [data-qty], [data-disc], [data-take], #slGlobalDisc')
                        .forEach(inp => { inp.removeEventListener('input', recalc); inp.addEventListener('input', recalc);
                                          inp.removeEventListener('change', recalc); inp.addEventListener('change', recalc); });
                    bind();
                    // Position hinzufuegen
                    overlay.querySelector('#slAddBtn')?.addEventListener('click', () => {
                        const f = overlay.querySelector('#slAddForm');
                        if (f) f.hidden = !f.hidden;
                    });
                    overlay.querySelector('#slAddOk')?.addEventListener('click', () => {
                        const name = overlay.querySelector('#slAddName')?.value.trim();
                        if (!name) { showToast('Bitte eine Bezeichnung eingeben.', 'error'); return; }
                        positions.push({
                            materialId: null, name, manufacturer: '', articleNumber: '',
                            category: '', bauart: '', unit: overlay.querySelector('#slAddUnit')?.value.trim() || 'Stk',
                            quantity: parseFloat(overlay.querySelector('#slAddQty')?.value) || 1,
                            price: parseFloat(overlay.querySelector('#slAddPrice')?.value) || 0, discount: 0
                        });
                        overlay.querySelector('#slList').insertAdjacentHTML('beforeend', rowHtml(positions[positions.length - 1], positions.length - 1));
                        overlay.querySelector('#slAddName').value = '';
                        overlay.querySelector('#slAddPrice').value = '0';
                        overlay.querySelector('#slAddForm').hidden = true;
                        bind(); recalc();
                    });
                    // Position entfernen = einfach abwaehlen (bleibt sichtbar, zaehlt nicht mit)
                    overlay.addEventListener('click', (e) => {
                        const b = e.target.closest('[data-del]');
                        if (!b) return;
                        const cb = overlay.querySelector(`[data-take="${b.dataset.del}"]`);
                        if (cb) { cb.checked = false; recalc(); }
                    });
                    overlay.querySelector('.save-btn').textContent = 'Anlegen';
                    recalc();
                });
            },

            // Wandelt die Schnellrechner-Materialliste in Angebotspositionen um.
            // Wird von der Kuehllast- und von der Direkt-Konfiguration genutzt,
            // damit beide Wege dieselbe Stueckliste erzeugen.
            async _stuecklisteZuPositionen(geraete, positions) {
                const out = [];
                for (const g of (geraete || [])) {
                    out.push({
                        materialId: g.id || null, name: g.name || '',
                        manufacturer: g.manufacturer || '', articleNumber: g.articleNumber || '',
                        category: g.category || '', bauart: g.bauart || '',
                        unit: g.unit || 'Stk', quantity: 1,
                        // Endpreis inkl. 20 % - recomputeOffer schlaegt dank Flag
                        // keine weitere USt auf (sonst doppelte Umsatzsteuer).
                        price: (typeof matBrutto === 'function') ? matBrutto(g) : (Number(g.sellingPrice) || 0) * 1.2,
                        priceIncludesVat: true, discount: 0,
                        // Klimageraete: Preis fuer dieses Angebot aenderbar, aber der
                        // Listenpreis im Katalog bleibt unangetastet (Herstellerpreisliste).
                        listenpreisGeschuetzt: true
                    });
                }
                const istGeraet = p => p.category === 'Klimageräte' ||
                    ['Innengerät Single-Split','Außengerät Single-Split','Innengerät Multi-Split','Außengerät Multi-Split','Truhengerät','Klimaset'].includes(p.bauart || '');
                // EK-SNAPSHOT: aktuellen Einkaufspreis je Material einmal ermitteln und
                // an der Position festhalten, damit er in diesem Angebot dauerhaft
                // vorhanden ist (auch wenn spaeter der Materialstamm geaendert wird).
                const _mats = await db.getAll('materials');
                const _dd = (typeof getDealerDiscounts === 'function') ? await getDealerDiscounts() : {};
                for (const p of (positions || [])) {
                    let snap = null;
                    if (p.materialId != null) {
                        const mm = _mats.find(x => String(x.id) === String(p.materialId));
                        if (mm && typeof ekPerSalesUnit === 'function') {
                            const r = ekPerSalesUnit(mm, _dd);
                            if (r.known) snap = Math.round(r.ek * 100) / 100;
                        }
                    }
                    out.push({
                        listenpreisGeschuetzt: istGeraet(p),
                        materialId: p.materialId || null, name: p.name || '',
                        manufacturer: p.manufacturer || '', articleNumber: p.articleNumber || '',
                        category: p.category || '', bauart: '',
                        unit: p.einheit || 'Stk', quantity: Number(p.menge) || 0,
                        price: Number(p.preis) || 0, priceIncludesVat: true, discount: 0,
                        ...(snap != null ? { purchasePriceNet: snap } : {}),
                        notes: p.ausKatalog ? '' : 'Richtwert – Preis prüfen'
                    });
                }
                return out;
            },

            // ===== Regelbasierte Materialliste im Schnellrechner (ohne KI, offline) =====
            async calcAiMaterials() {
                const box = document.getElementById('calcAiBox');
                this._lastMaterialList = null;
                if (box) box.innerHTML = '<div class="calc-ai-loading">Stelle Materialliste zusammen…</div>';

                try {
                    const res = await calcCompute();
                    const mats = await db.getAll('materials');

                    if (!res.complete) return null;
                    const rooms = res.rooms.length || 1;
                    const dist = Math.max(0, Number(CALC_STATE.distance) || 0);
                    const totalPipe = dist * rooms;
                    const duct = Math.max(0, Number(CALC_STATE.ductLength) || 0);

                    // Standard-Stückliste; ohne Katalogtreffer bleibt der Preis offen
                    // Jedes Split-Geraet braucht ZWEI Leitungen: Fluessig und Gas, mit
                    // unterschiedlichem Durchmesser. Die Zuordnung folgt den
                    // Rohrleitungsanschluessen aus den Herstellerkatalogen.
                    const dims = [];
                    for (const x of res.rooms) {
                        const kw = parseFloat(String(x.dev?.size || '').replace(',', '.')) || 0;
                        const d = this._rohrDim(kw, x.dev?.manufacturer, x.dev?.series);
                        for (const seite of ['fluessig', 'gas']) {
                            const dim = d[seite];
                            const vorh = dims.find(y => y.dim === dim);
                            if (vorh) vorh.qty += dist;
                            else dims.push({ dim, qty: dist });
                        }
                    }

                    const spec = [
                        ...dims.map(d => ({
                            cat: 'Kupfer & Rohrsysteme',
                            dim: d.dim, label: `Kupferrohr isoliert ${d.dim}"`,
                            qty: d.qty, unit: 'm'
                        })),
                        { cat: 'Elektroinstallation', label: 'Kommunikationskabel', qty: totalPipe, unit: 'm'},
                        { cat: 'Kondensat', label: 'Kondensatschlauch', qty: totalPipe, unit: 'm'},
                        { cat: 'Elektroinstallation', label: 'Stromzuleitung', qty: dist, unit: 'm'},
                        { cat: 'Kabelkanäle', label: 'Kabelkanal', qty: duct, unit: 'm'},
                        { cat: 'Befestigung & Montage', label: CALC_STATE.outdoor === 'wand' ? 'Wandkonsole Außengerät' : 'Halterung Außengerät prüfen', qty: 1, unit: 'Set'},
                        { cat: 'Befestigung & Montage', label: 'Kleinmaterial (Dübel, Schellen, Dichtband)', qty: 1, unit: 'Pauschal'}
                    ];

                    const positions = [];
                    for (const s of spec) {
                        if (s.qty <= 0) continue;
                        const norm = x => String(x || '').replace(/[″"']/g, '').trim();
                        const pipes = s.dim ? mats.filter(m => m.category === s.cat && norm(m.size) === s.dim &&
                            /kupferrohr/i.test(m.name || '') && matNetto(m) > 0 &&
                            (m.unit === 'm' || (['Rolle','Bund','Stange'].includes(m.unit) && Number(m.bundleLength) > 0))) : [];
                        const hit = pipes.length === 1 ? pipes[0] : this._calcPreviewMaterial(mats, s.label, s.cat, s.unit);
                        positions.push({
                            name: hit.name,
                            menge: Math.round(s.qty * 10) / 10,
                            einheit: s.unit,
                            preis: matUnitPrice(hit, s.unit),
                            ausKatalog: hit.id != null,
                            materialId: hit.id,
                            manufacturer: hit.manufacturer || '',
                            articleNumber: hit.articleNumber || '',
                            category: hit.category || ''
                        });
                    }

                    const sum = positions.reduce((a, p) => a + p.preis * p.menge, 0);
                    // Positionen für den Kopieren-Knopf merken
                    this._lastMaterialList = {
                        positions, sum,
                        geraete: [
                            ...res.rooms.filter(x => x.dev).map(x => x.dev),
                            ...(res.outdoor ? [res.outdoor] : [])
                        ]
                    };
                    if (box) box.innerHTML = `
                        <div class="calc-ai-head">🧰 Materialliste (circa)</div>
                        <div class="calc-lines">
                            ${positions.map(p => `<div class="calc-line">
                                <span class="calc-line-label">${escapeHtml(p.name)} · ${p.menge} ${escapeHtml(p.einheit)}${p.ausKatalog ? '' : ' <span class="calc-ai-est">Preis fehlt</span>'}</span>
                                <span class="calc-line-price">${p.preis > 0 ? formatCurrency(p.preis * p.menge) : 'Preis fehlt'}</span>
                            </div>`).join('')}
                            <div class="calc-line calc-line-sum"><span class="calc-line-label">Summe bepreister Materialpositionen</span><span class="calc-line-price">${formatCurrency(sum)}</span></div>
                        </div>
                        <button class="btn btn-outline btn-sm" style="margin-top:10px;" onclick="app.copyMaterialList()">📋 Materialliste kopieren</button>
                        <div class="calc-ai-note">Positionen ohne eindeutigen Katalogpreis bleiben offen. Bitte Artikel und Preise vor der Übernahme prüfen. Mengen aus Leitungslänge (${dist} m) × ${rooms} Raum${rooms !== 1 ? '(e)' : ''}.</div>
                    `;
                    return this._lastMaterialList;
                } catch (e) {
                    if (box) box.innerHTML = `<div class="calc-ai-err">⚠️ Materialliste konnte nicht erstellt werden (${escapeHtml(String(e.message || e))}).</div>`;
                }
            },

            copyMaterialList() {
                const data = this._lastMaterialList;
                if (!data || !data.positions.length) { showToast('Keine Materialliste vorhanden.', 'error'); return; }
                const lines = data.positions.map(p => `${p.name} · ${p.menge} ${p.einheit} · ${p.preis > 0 ? formatCurrency(p.preis * p.menge) : 'Preis fehlt'}`);
                lines.push(`Summe bepreister Materialpositionen: ${formatCurrency(data.sum)}`);
                const text = 'Materialliste:\n' + lines.join('\n');
                const done = () => showToast('Materialliste kopiert – zum Einfügen ins Angebot bereit.', 'success');
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(text).then(done).catch(() => {
                        const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
                        try { document.execCommand('copy'); done(); } catch (e) { showToast('Kopieren nicht möglich.', 'error'); }
                        ta.remove();
                    });
                } else {
                    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
                    try { document.execCommand('copy'); done(); } catch (e) { showToast('Kopieren nicht möglich.', 'error'); }
                    ta.remove();
                }
            },

            // ===== Materialliste auswählen & senden (Händler/Kunde) =====
            async openMaterialSend(projectId) {
                const project = await db.get('projects', projectId);
                const pm = (await db.getByIndex('projectMaterials', 'projectId', projectId)) || [];
                if (!pm.length) { showToast('Keine Materialien im Projekt.', 'info'); return; }
                const customer = project?.customerId ? await db.get('customers', project.customerId) : null;

                // Alle Positionen initial ausgewählt
                const state = {
                    selected: new Set(pm.map(p => p.id)),
                    showCustomer: true,
                    showPrices: true,
                    showModel: true,
                    discountMode: 'none', // none | percent | amount
                    discountValue: 0
                };
                this._matSendState = state;
                this._matSendData = { project, pm, customer };

                const rows = pm.map(p => `
                    <label class="ms-row">
                        <input type="checkbox" class="ms-check" data-id="${p.id}" checked>
                        <div class="ms-info">
                            <div class="ms-name">${escapeHtml(p.name)}</div>
                            <div class="ms-sub">${p.articleNumber ? 'Modell: ' + escapeHtml(p.articleNumber) + ' · ' : ''}${p.quantity || 1} ${escapeHtml(p.unit || 'Stk')}</div>
                        </div>
                        <div class="ms-price">${formatCurrency((Number(p.price) || 0) * (Number(p.quantity) || 1))}</div>
                    </label>`).join('');

                showModal('Materialliste senden', `
                    <div class="ms-options">
                        <div class="ms-opt-title">Optionen</div>
                        <label class="ms-toggle"><input type="checkbox" id="msCustomer" checked> Kundenname anzeigen</label>
                        <label class="ms-toggle"><input type="checkbox" id="msPrices" checked> Preise anzeigen <span style="color:var(--text-muted);font-size:11px;">(aus für Händler-Anfrage)</span></label>
                        <label class="ms-toggle"><input type="checkbox" id="msModel" checked> Modellnummern anzeigen</label>
                        <div class="ms-discount">
                            <label>Rabatt:</label>
                            <select id="msDiscMode">
                                <option value="none">kein Rabatt</option>
                                <option value="percent">Prozent (%)</option>
                                <option value="amount">Betrag (€)</option>
                            </select>
                            <input type="number" id="msDiscVal" step="0.01" placeholder="0" style="width:80px;" disabled>
                        </div>
                    </div>
                    <div class="ms-list-title">Positionen auswählen (${pm.length})</div>
                    <div class="ms-selectall"><button type="button" class="btn btn-sm btn-outline" id="msAll">Alle</button><button type="button" class="btn btn-sm btn-outline" id="msNone">Keine</button></div>
                    <div class="ms-list">${rows}</div>
                    <div class="ms-actions">
                        <button type="button" class="btn btn-primary" id="msPdf">${icon('pdf')} Als PDF</button>
                        <button type="button" class="btn btn-outline" id="msCopy">📋 Als Text kopieren</button>
                    </div>
                `, null, null);

                // Verdrahtung
                setTimeout(() => {
                    const q = (s) => document.querySelector(s);
                    q('#msDiscMode')?.addEventListener('change', (e) => { document.getElementById('msDiscVal').disabled = e.target.value === 'none'; });
                    q('#msAll')?.addEventListener('click', () => document.querySelectorAll('.ms-check').forEach(c => c.checked = true));
                    q('#msNone')?.addEventListener('click', () => document.querySelectorAll('.ms-check').forEach(c => c.checked = false));
                    q('#msPdf')?.addEventListener('click', () => this._matSendExport('pdf'));
                    q('#msCopy')?.addEventListener('click', () => this._matSendExport('text'));
                }, 30);
            },

            _matSendCollect() {
                const { pm } = this._matSendData;
                const selIds = new Set(Array.from(document.querySelectorAll('.ms-check')).filter(c => c.checked).map(c => c.dataset.id));
                const items = pm.filter(p => selIds.has(String(p.id)));
                const showCustomer = document.getElementById('msCustomer')?.checked;
                const showPrices = document.getElementById('msPrices')?.checked;
                const showModel = document.getElementById('msModel')?.checked;
                const discMode = document.getElementById('msDiscMode')?.value || 'none';
                const discVal = parseFloat(document.getElementById('msDiscVal')?.value) || 0;
                return { items, showCustomer, showPrices, showModel, discMode, discVal };
            },

            _matSendTotals(items, discMode, discVal) {
                const sub = items.reduce((s, p) => s + (Number(p.price) || 0) * (Number(p.quantity) || 1), 0);
                let discount = 0;
                if (discMode === 'percent') discount = sub * (discVal / 100);
                else if (discMode === 'amount') discount = discVal;
                discount = Math.min(discount, sub);
                return { sub, discount, total: sub - discount };
            },

            _matSendExport(format) {
                const opt = this._matSendCollect();
                if (!opt.items.length) { showToast('Bitte mindestens eine Position auswählen.', 'error'); return; }
                const { project, customer } = this._matSendData;
                const t = this._matSendTotals(opt.items, opt.discMode, opt.discVal);

                if (format === 'text') {
                    const lines = [];
                    lines.push('Materialliste' + (project?.title ? ' – ' + project.title : ''));
                    if (opt.showCustomer && customer) lines.push('Kunde: ' + (customer.firstName || '') + ' ' + (customer.lastName || ''));
                    lines.push('');
                    opt.items.forEach(p => {
                        let line = `- ${p.name}`;
                        if (opt.showModel && p.articleNumber) line += ` (Modell ${p.articleNumber})`;
                        line += ` · ${p.quantity || 1} ${p.unit || 'Stk'}`;
                        if (opt.showPrices) line += ` · ${formatCurrency((Number(p.price) || 0) * (Number(p.quantity) || 1))}`;
                        lines.push(line);
                    });
                    if (opt.showPrices) {
                        lines.push('');
                        if (opt.discMode !== 'none' && t.discount > 0) {
                            lines.push('Zwischensumme: ' + formatCurrency(t.sub));
                            lines.push('Rabatt: -' + formatCurrency(t.discount));
                        }
                        lines.push('Gesamt: ' + formatCurrency(t.total));
                    }
                    const text = lines.join('\n');
                    const done = () => showToast('Materialliste kopiert.', 'success');
                    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done).catch(() => {
                        const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); done(); } catch (e) {} ta.remove();
                    });
                    return;
                }

                // PDF
                if (typeof window.jspdf === 'undefined') { showToast('PDF-Bibliothek nicht geladen.', 'error'); return; }
                const { jsPDF } = window.jspdf;
                const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
                const mx = 15; let y = 20;
                doc.setFontSize(16); doc.setFont(undefined, 'bold');
                doc.text('Materialliste', mx, y); y += 7;
                doc.setFontSize(10); doc.setFont(undefined, 'normal');
                if (project?.title) { doc.text('Projekt: ' + project.title, mx, y); y += 5; }
                if (opt.showCustomer && customer) { doc.text('Kunde: ' + (customer.firstName || '') + ' ' + (customer.lastName || ''), mx, y); y += 5; }
                doc.text('Datum: ' + new Date().toLocaleDateString('de-AT'), mx, y); y += 8;

                const head = ['Pos', 'Bezeichnung'];
                if (opt.showModel) head.push('Modell');
                head.push('Menge');
                if (opt.showPrices) { head.push('Einzel'); head.push('Gesamt'); }
                const body = opt.items.map((p, i) => {
                    const row = [String(i + 1), p.name];
                    if (opt.showModel) row.push(p.articleNumber || '–');
                    row.push(`${p.quantity || 1} ${p.unit || 'Stk'}`);
                    if (opt.showPrices) { row.push(formatCurrency(Number(p.price) || 0)); row.push(formatCurrency((Number(p.price) || 0) * (Number(p.quantity) || 1))); }
                    return row;
                });
                doc.autoTable({ startY: y, head: [head], body, styles: { fontSize: 9 }, headStyles: { fillColor: PDF_TEAL }, margin: { left: mx, right: mx } });
                let fy = doc.lastAutoTable.finalY + 8;
                if (opt.showPrices) {
                    doc.setFontSize(10);
                    if (opt.discMode !== 'none' && t.discount > 0) {
                        doc.text('Zwischensumme:', 130, fy); doc.text(formatCurrency(t.sub), 195, fy, { align: 'right' }); fy += 5;
                        doc.text('Rabatt:', 130, fy); doc.text('-' + formatCurrency(t.discount), 195, fy, { align: 'right' }); fy += 5;
                    }
                    doc.setFont(undefined, 'bold');
                    doc.text('Gesamt:', 130, fy); doc.text(formatCurrency(t.total), 195, fy, { align: 'right' });
                } else {
                    doc.setFontSize(9); doc.setTextColor(120);
                    doc.text('Bitte Preise eintragen und zurücksenden.', mx, fy);
                }
                const fname = 'Materialliste_' + (project?.title || 'Projekt').replace(/[^a-zA-Z0-9]/g, '_') + '.pdf';
                if (navigator.canShare) { sharePdfDoc(doc, fname, 'Materialliste'); }
                else { doc.save(fname); showToast('Materialliste als PDF erstellt.', 'success'); }
            },

            // ===== Digitaler Blätter-Katalog =====
            async renderKatalog(openBrand) {
                const area = document.getElementById('contentArea');
                // Der fertige, professionell gestaltete Katalog wird in einem Rahmen
                // (iframe) geöffnet. Er bringt seine eigenen Bilder und sein Design mit.
                area.innerHTML = `
                    <div class="katalog-frame-wrap">
                        <iframe src="katalog.html?v=44d" class="katalog-frame" title="Produktkatalog" loading="lazy"></iframe>
                    </div>`;
            },

            // Alte Upload-Katalog-Funktionen (eigene Seitenbilder) bleiben verfügbar,
            // werden aktuell aber nicht über das Menü aufgerufen.
            async renderKatalogUpload(openBrand) {
                const area = document.getElementById('contentArea');
                const pages = (await db.getAll('catalogPages')) || [];
                // nach Marke gruppieren, innerhalb nach Reihenfolge/Seitennummer
                const brands = {};
                pages.forEach(p => { const b = p.brand || 'Ohne Marke'; (brands[b] = brands[b] || []).push(p); });
                Object.values(brands).forEach(list => list.sort((a, b) => (a.order || 0) - (b.order || 0) || (a.createdAt || 0) - (b.createdAt || 0)));
                const brandNames = Object.keys(brands).sort();

                area.innerHTML = `
                    <div class="toolbar" style="gap:8px;flex-wrap:wrap;">
                        <button class="btn btn-primary" onclick="app.katalogUpload()">${icon('plus')} Seiten hochladen</button>
                        ${pages.length ? `<button class="btn btn-outline" onclick="app.katalogExportPdf()">${icon('pdf')} Als PDF</button>` : ''}
                        <span style="flex:1;"></span>
                        <span style="font-size:13px;color:var(--text-muted);align-self:center;">${pages.length} Seite${pages.length !== 1 ? 'n' : ''}</span>
                    </div>
                    <input type="file" id="katalogFile" accept="image/*" multiple style="display:none;">
                    ${pages.length === 0 ? `
                        <div class="empty-note" style="padding:40px 20px;text-align:center;">
                            <div style="font-size:40px;margin-bottom:10px;">📖</div>
                            <div style="font-weight:600;margin-bottom:6px;">Noch keine Katalogseiten</div>
                            <div style="font-size:13px;color:var(--text-muted);max-width:340px;margin:0 auto;">Lade Fotos oder Scans deiner Katalogseiten hoch. Tipp: Mit einer Scanner-App (z. B. in Google Drive) werden die Seiten gerade und der Hintergrund weiß.</div>
                        </div>` : `
                        <div class="katalog-brands">
                            ${brandNames.map(b => `
                                <div class="katalog-brand">
                                    <div class="katalog-brand-head">${escapeHtml(b)} <span>(${brands[b].length})</span></div>
                                    <div class="katalog-thumbs">
                                        ${brands[b].map(p => `
                                            <div class="katalog-thumb" onclick="app.katalogOpen('${p.id}')">
                                                <img src="${p.image}" loading="lazy">
                                                <button class="katalog-thumb-del" onclick="event.stopPropagation(); app.katalogDelete('${p.id}')" title="Seite löschen">×</button>
                                            </div>`).join('')}
                                    </div>
                                </div>`).join('')}
                        </div>`}
                `;
                const fileInput = document.getElementById('katalogFile');
                if (fileInput) fileInput.addEventListener('change', (e) => this._katalogHandleFiles(e));
                // Falls direkt eine Marke geöffnet werden soll
                if (openBrand && brands[openBrand] && brands[openBrand][0]) this.katalogOpen(brands[openBrand][0].id);
            },

            katalogUpload() {
                const inp = document.getElementById('katalogFile');
                if (inp) inp.click();
            },

            async _katalogHandleFiles(e) {
                const files = Array.from(e.target.files || []);
                if (!files.length) return;
                // Marke abfragen (einmal für alle hochgeladenen Seiten)
                const brand = await this._katalogAskBrand();
                if (brand === null) { e.target.value = ''; return; }
                showToast(`${files.length} Seite(n) werden verarbeitet…`, 'info');
                const existing = (await db.getAll('catalogPages')) || [];
                let maxOrder = existing.filter(p => p.brand === brand).reduce((m, p) => Math.max(m, p.order || 0), 0);
                for (const file of files) {
                    try {
                        // hohe Qualität, damit man zoomen kann (max 1600px, 82%)
                        const img = await compressImage(file, 1600, 0.82);
                        maxOrder += 1;
                        await db.add('catalogPages', { brand, image: img, order: maxOrder, createdAt: Date.now() });
                    } catch (err) { showToast('Eine Seite konnte nicht verarbeitet werden.', 'error'); }
                }
                e.target.value = '';
                showToast('Katalogseiten hinzugefügt.', 'success');
                this.renderKatalogUpload();
            },

            _katalogAskBrand() {
                return new Promise((resolve) => {
                    const brands = ['Samsung', 'LG', 'Daikin', 'Hisense', 'Mitsubishi', 'Panasonic', 'Toshiba', 'Sonstige'];
                    const overlay = document.createElement('div');
                    overlay.className = 'modal-overlay';
                    overlay.innerHTML = `
                        <div class="modal" style="max-width:380px;">
                            <h3>Zu welcher Marke gehören die Seiten?</h3>
                            <div class="modal-body">
                                <div class="form-group"><label>Marke / Kategorie</label>
                                    <input type="text" id="katBrandInput" list="dl_katBrands" placeholder="z. B. Samsung" value="Samsung">
                                    <datalist id="dl_katBrands">${brands.map(b => `<option value="${b}">`).join('')}</datalist>
                                </div>
                            </div>
                            <div class="modal-actions">
                                <button class="btn btn-outline" id="katBrandCancel">Abbrechen</button>
                                <button class="btn btn-primary" id="katBrandOk">Weiter</button>
                            </div>
                        </div>`;
                    document.getElementById('modalContainer').appendChild(overlay);
                    const close = (val) => { overlay.remove(); resolve(val); };
                    overlay.querySelector('#katBrandCancel').addEventListener('click', () => close(null));
                    overlay.querySelector('#katBrandOk').addEventListener('click', () => {
                        const v = overlay.querySelector('#katBrandInput').value.trim();
                        close(v || 'Sonstige');
                    });
                    overlay.addEventListener('click', (ev) => { if (ev.target === overlay) close(null); });
                });
            },

            async katalogOpen(pageId) {
                const pages = (await db.getAll('catalogPages')) || [];
                const page = pages.find(p => String(p.id) === String(pageId));
                if (!page) return;
                // Blätter-Reihenfolge: alle Seiten derselben Marke
                const brandPages = pages.filter(p => (p.brand || 'Ohne Marke') === (page.brand || 'Ohne Marke'))
                    .sort((a, b) => (a.order || 0) - (b.order || 0) || (a.createdAt || 0) - (b.createdAt || 0));
                let idx = brandPages.findIndex(p => String(p.id) === String(pageId));

                const overlay = document.createElement('div');
                overlay.className = 'katalog-viewer';
                const render = () => {
                    const p = brandPages[idx];
                    overlay.innerHTML = `
                        <div class="katalog-viewer-top">
                            <span>${escapeHtml(p.brand || '')} · Seite ${idx + 1}/${brandPages.length}</span>
                            <button class="katalog-viewer-close" title="Schließen">×</button>
                        </div>
                        <div class="katalog-viewer-img" id="katViewImg"><img src="${p.image}"></div>
                        <div class="katalog-viewer-nav">
                            <button class="katalog-nav-btn" id="katPrev" ${idx === 0 ? 'disabled' : ''}>‹ Zurück</button>
                            <button class="katalog-nav-btn" id="katNext" ${idx === brandPages.length - 1 ? 'disabled' : ''}>Weiter ›</button>
                        </div>`;
                    overlay.querySelector('.katalog-viewer-close').addEventListener('click', () => overlay.remove());
                    const prev = overlay.querySelector('#katPrev'), next = overlay.querySelector('#katNext');
                    if (prev) prev.addEventListener('click', () => { if (idx > 0) { idx--; render(); } });
                    if (next) next.addEventListener('click', () => { if (idx < brandPages.length - 1) { idx++; render(); } });
                    // Doppeltippen zoomt
                    const imgBox = overlay.querySelector('#katViewImg');
                    const imgEl = imgBox.querySelector('img');
                    imgEl.addEventListener('click', () => imgBox.classList.toggle('zoomed'));
                };
                render();

                // Wischgesten (links/rechts blättern)
                let startX = 0;
                overlay.addEventListener('touchstart', (ev) => { startX = ev.touches[0].clientX; }, { passive: true });
                overlay.addEventListener('touchend', (ev) => {
                    const dx = ev.changedTouches[0].clientX - startX;
                    if (Math.abs(dx) < 50) return;
                    if (dx < 0 && idx < brandPages.length - 1) { idx++; render(); }
                    else if (dx > 0 && idx > 0) { idx--; render(); }
                }, { passive: true });

                document.body.appendChild(overlay);
            },

            async katalogDelete(pageId) {
                const ok = await showConfirm('Diese Katalogseite löschen?');
                if (!ok) return;
                await db.deleteLocalOnly('catalogPages', parseId(pageId));
                showToast('Seite gelöscht.', 'info');
                this.renderKatalogUpload();
            },

            async katalogExportPdf() {
                if (typeof window.jspdf === 'undefined') { showToast('PDF-Bibliothek nicht geladen.', 'error'); return; }
                const pages = (await db.getAll('catalogPages')) || [];
                if (!pages.length) { showToast('Keine Seiten vorhanden.', 'info'); return; }
                pages.sort((a, b) => (a.brand || '').localeCompare(b.brand || '') || (a.order || 0) - (b.order || 0));
                showToast('PDF wird erstellt…', 'info');
                const { jsPDF } = window.jspdf;
                const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
                const pw = 210, ph = 297;
                for (let i = 0; i < pages.length; i++) {
                    if (i > 0) doc.addPage();
                    try {
                        const props = doc.getImageProperties(pages[i].image);
                        const ratio = Math.min((pw - 10) / props.width, (ph - 10) / props.height);
                        const w = props.width * ratio, h = props.height * ratio;
                        doc.addImage(pages[i].image, 'JPEG', (pw - w) / 2, (ph - h) / 2, w, h);
                    } catch (e) { /* Seite überspringen */ }
                }
                const fname = 'Produktkatalog.pdf';
                if (navigator.canShare) sharePdfDoc(doc, fname, 'Produktkatalog');
                else { doc.save(fname); showToast('Katalog als PDF erstellt.', 'success'); }
            },

            // Anlagentyp im Direktrechner umschalten (Single / Duo / Trio / Quattro / Penta)
            calcSetUnits(n) {
                CALC_STATE.directUnits = Number(n) || 1;
                const rooms = CALC_STATE.directRooms || [];
                while (rooms.length < CALC_STATE.directUnits) rooms.push({ kw: '', len: Number(CALC_STATE.directLength) || 5 });
                CALC_STATE.directRooms = rooms.slice(0, Math.max(1, CALC_STATE.directUnits));
                renderCalc();
            },

            // Leistung oder Leitungslaenge eines einzelnen Innengeraets aendern
            calcSetRoom(i, feld, wert) {
                const rooms = CALC_STATE.directRooms || [];
                if (!rooms[i]) rooms[i] = { kw: '', len: 5 };
                rooms[i][feld] = feld === 'len' ? (Number(wert) || 0) : wert;
                // Bei geaenderter Leistung passt das bisher gewaehlte Modell nicht mehr
                if (feld === 'kw') rooms[i].devId = null;
                CALC_STATE.directRooms = rooms;
                renderCalc();
            },

            // Multi-Anlage ins Projekt/Angebot uebernehmen - je Innengeraet die
            // eigene Leitungslaenge, Rohre nach Dimension zusammengefasst.
            async calcMultiToOffer() {
                const M = await calcMultiCompute();
                if (!M.ag) { showToast('Kein passendes Außengerät gefunden.', 'error'); return; }
                const mats = await db.getAll('materials');
                const normS = v => String(v || '').replace(/[\u2033"']/g, '').trim();
                const rohrMat = dim => mats.find(m => m.category === 'Kupfer & Rohrsysteme'
                    && normS(m.size) === dim && Number(m.sellingPrice) > 0);

                const pos = [];
                // Vorschau ohne Katalog-Schreibzugriff. Nicht belegte Positionen
                // sind offen; der Preis muss bestätigt oder die Position abgewählt werden.
                const dd0 = (typeof getDealerDiscounts === 'function') ? await getDealerDiscounts() : {};
                const mk = (m, qty, unit) => {
                    // EK-SNAPSHOT: aktuellen Einkaufspreis aus dem Materialstamm mitnehmen.
                    // Dadurch steht der EK sofort in jedem neuen Angebot zur Verfuegung und
                    // bleibt dort fest, auch wenn der Materialstamm spaeter geaendert wird.
                    const r = (typeof ekPerSalesUnit === 'function') ? ekPerSalesUnit(m, dd0) : { known: false };
                    return {
                        materialId: m.id ?? null, name: m.name,
                        manufacturer: m.manufacturer || '', articleNumber: m.articleNumber || '',
                        category: m.category || '', bauart: matBauart(m) || '',
                        unit, quantity: Math.round(qty * 10) / 10,
                        price: matUnitPrice(m, unit),
                        notes: m.id ? '' : 'Richtwert – kein bestätigter Katalogartikel',
                        listenpreisGeschuetzt: /^(?:Innen|Außen)gerät/.test(matBauart(m)),
                        priceIncludesVat: true, discount: 0,
                        ...(r.known ? { purchasePriceNet: Math.round(r.ek * 100) / 100 } : {})
                    };
                };

                // Innengeraete
                for (const r of M.rows) if (r.ig) pos.push(mk(r.ig, 1, 'Stk'));
                pos.push(mk(M.ag, 1, 'Stk'));

                // Rohre: je Innengeraet Fluessig + Gas, nach Dimension summiert
                const dims = {};
                M.rows.forEach(r => {
                    if (!r.ig) return;
                    const kw = parseFloat(String(r.ig.size || '').replace(',', '.')) || 0;
                    const d = this._rohrDim(kw, r.ig.manufacturer, r.ig.series);
                    [d.fluessig, d.gas].forEach(dim => { dims[dim] = (dims[dim] || 0) + (Number(r.len) || 0); });
                });
                for (const [dim, meter] of Object.entries(dims)) {
                    const m = rohrMat(dim) || this._calcPreviewMaterial(mats, `Kupferrohr isoliert ${dim}"`, 'Kupfer & Rohrsysteme', 'm');
                    pos.push(mk(m, meter, 'm'));
                }

                // Kabel, Kondensat, Kanal - Gesamtlaenge ueber alle Innengeraete. Exakter
                // Name statt loser Stichwortsuche - eine breite Suche wie frueher
                // (['kommunikationskabel','steuerleitung']) konnte faelschlich ein ganz
                // anderes Kabelprodukt treffen und dessen Marke/Artikelnummer anzeigen.
                const L = M.totalLen;
                const zeile = (name, category) => {
                    const m = this._calcPreviewMaterial(mats, name, category, 'm');
                    pos.push(mk(m, L, 'm'));
                };
                zeile('Kommunikationskabel', 'Elektroinstallation');
                zeile('Stromzuleitung', 'Elektroinstallation');
                zeile('Kondensatschlauch', 'Kondensat');
                zeile('Kabelkanal', 'Kabelkanäle');
                const kons = this._calcPreviewMaterial(mats, 'Wandkonsole / Standfuß Außengerät', 'Befestigung & Montage', 'Set');
                pos.push(mk(kons, 1, 'Set'));
                const klein = this._calcPreviewMaterial(mats, 'Kleinmaterial', 'Befestigung & Montage', 'Psch');
                pos.push(mk(klein, 1, 'Psch'));

                pos.push(...await this._montagePositionen(M.units, L));

                const r = await this.openStuecklisteVorschau(pos.filter(p => p.quantity > 0), {
                    modalTitel: 'Positionen prüfen',
                    titel: `${M.units}-fach Multi-Split · ${M.sumKw} kW · ${L} m Leitung gesamt`,
                    requireCompatibility: true
                });
                if (!r) return;

                if (await this.saveCalculationToOpenProject(r)) return;
                const pId = await db.add('projects', {
                    // 'title' ist Pflichtfeld in Supabase - mit 'name' schlaegt die Sync fehl
                    title: `Multi-Split ${M.units}-fach · ${M.sumKw} kW`,
                    customerId: null, source: 'Direktanfrage',
                    status: 'Neu', progress: 5, createdAt: new Date().toISOString()
                });
                const rId = await db.add('rooms', {
                    projectId: pId, name: 'Anlage', tech: {
                        pipeLength: L, powerCableLength: L, commCableLength: L, condensateLine: L,
                        cableDuct: L, coreDrills: M.units,
                        devManufacturer: M.ag.manufacturer || '', devModel: M.ag.name || ''
                    }
                });
                showToast(await this._positionenAnlegen(pId, r, rId), 'success');
                this.navigate('projects', pId);
            },

            // Preis eines Materials direkt aus der Liste aendern - ohne das grosse
            // Bearbeiten-Fenster. Eingegeben wird der LISTENPREIS NETTO, angezeigt
            // wird daneben sofort der Endpreis inkl. 20 %.
            async quickPrice(matId) {
                const m = await db.get('materials', matId);
                if (!m) { showToast('Material nicht gefunden.', 'error'); return; }
                const netto = (typeof matNetto === 'function') ? matNetto(m) : (Number(m.sellingPrice) || 0);
                const bl = Number(m.bundleLength) || 0;
                const isPack = ['Rolle', 'Bund', 'Stange'].includes(m.unit || '') && bl > 0;
                const overlay = showModal(m.name || 'Preis ändern', `
                    <div class="form-group">
                        <label>Listenpreis netto${isPack ? ` (je ${m.unit}, ${bl} m)` : ''}</label>
                        <input type="number" step="0.01" min="0" id="qpPrice" value="${netto.toFixed(2)}">
                        <div id="qpInfo" style="font-size:12.5px;color:var(--text-muted);margin-top:6px;"></div>
                    </div>
                    <div class="form-group">
                        <label>Einkaufspreis netto <small>– leer lassen, dann gilt der Händlerrabatt</small></label>
                        <input type="number" step="0.01" min="0" id="qpEk" value="${Number(m.purchasePrice) > 0 ? Number(m.purchasePrice).toFixed(2) : ''}" placeholder="aus Rabatt">
                    </div>`,
                    async (ov) => {
                        const v = parseFloat(ov.querySelector('#qpPrice').value);
                        if (!(v >= 0)) { showToast('Bitte einen gültigen Preis eingeben.', 'error'); return; }
                        const ekRaw = ov.querySelector('#qpEk').value.trim();
                        await db.put('materials', { ...m, sellingPrice: Math.round(v * 100) / 100, priceIncludesVat: false,
                            purchasePrice: ekRaw === '' ? 0 : (parseFloat(ekRaw) || 0) });
                        ov.remove();
                        showToast(`Preis für „${m.name}" gespeichert.`, 'success');
                        renderMaterials();
                    });
                const inp = overlay.querySelector('#qpPrice');
                const info = overlay.querySelector('#qpInfo');
                const upd = () => {
                    const v = parseFloat(inp.value) || 0;
                    const brutto = matBrutto({ sellingPrice: v });
                    info.innerHTML = `Endpreis für den Kunden: <strong>${formatCurrency(brutto)}</strong>`
                        + (isPack ? ` · <strong>${formatCurrency(brutto / bl)}</strong> je Meter` : '');
                };
                inp.addEventListener('input', upd); upd(); inp.focus(); inp.select();
            },

            // Freie Notiz + zusaetzliche Ausgaben zur Finanzuebersicht eines Projekts.
            // Fuer alles, was nicht automatisch aus Angeboten/Rechnungen kommt -
            // z. B. eine spontane Zusatzausgabe oder ein Vermerk zum Auftrag.

            // Eigener Posten in der Finanzuebersicht: anlegen oder bearbeiten.
            async openFinanceEntryModal(entryId = null) {
                const list = (typeof getFinanceEntries === 'function') ? await getFinanceEntries() : [];
                const entry = entryId ? list.find(e => e.id === entryId) : null;
                const KATEGORIEN = ['Material', 'Werkzeug', 'Fahrzeug / Sprit', 'Büro', 'Sonstiges'];
                const offen = entry?.type === 'ausgabe' && entry?.onCredit && !entry?.paid;
                const modal = showModal(entry ? 'Posten bearbeiten' : 'Neuer Posten', `
                    <div class="form-group"><label>Art</label>
                        <select id="feType">
                            <option value="ausgabe" ${!entry || entry.type === 'ausgabe' ? 'selected' : ''}>Ausgabe (z. B. Material, Werkzeug, Sprit)</option>
                            <option value="einnahme" ${entry?.type === 'einnahme' ? 'selected' : ''}>Einnahme (zusätzliches Geld)</option>
                            <option value="ruecklage" ${entry?.type === 'ruecklage' ? 'selected' : ''}>🔒 Rücklage (vom Gewinn zur Seite gelegt)</option>
                        </select>
                        <div style="font-size:11.5px;color:var(--text-muted);margin-top:4px;">Rücklage zählt nicht als Ausgabe – sie teilt den Gewinn nur auf in „zurückgelegt" und „frei verfügbar" (z. B. für Steuern).</div>
                    </div>
                    <div class="form-group" id="feCatWrap" style="display:${!entry || entry.type === 'ausgabe' ? '' : 'none'};">
                        <label>Kategorie (optional)</label>
                        <select id="feCategory">
                            <option value="">– keine –</option>
                            ${KATEGORIEN.map(k => `<option value="${k}" ${entry?.category === k ? 'selected' : ''}>${k}</option>`).join('')}
                        </select>
                    </div>
                    <div class="form-group"><label>Bezeichnung</label><input type="text" id="feLabel" value="${escapeHtml(entry?.label || '')}" placeholder="z. B. Werkzeugkauf, Sprit, Büromaterial"></div>
                    <div class="form-group"><label>Betrag (€)</label><input type="number" step="0.01" min="0" id="feAmount" value="${entry ? Math.abs(Number(entry.amount) || 0) : ''}"></div>
                    <div class="form-group"><label>Datum</label><input type="date" id="feDate" value="${entry?.date || toLocalDateString(new Date())}"></div>
                    <label id="feCreditWrap" style="display:flex;gap:9px;align-items:flex-start;font-size:13px;margin:6px 0 10px;${!entry || entry.type === 'ausgabe' ? '' : 'display:none;'}">
                        <input type="checkbox" id="feCredit" ${entry?.onCredit ? 'checked' : ''} style="margin-top:2px;">
                        <span>Auf Zeit gekauft (noch nicht bezahlt)<br>
                        <span style="color:var(--text-muted);font-size:11.5px;">Zählt erst zu den Ausgaben, sobald als bezahlt markiert. Bis dahin steht der Betrag separat als „Offen auf Zeit".</span></span>
                    </label>
                    ${offen ? `<button type="button" class="btn btn-sm btn-primary" id="feMarkPaid" style="width:100%;margin-bottom:8px;">✓ Als bezahlt markieren</button>` : ''}
                    ${entry ? `<button type="button" class="btn btn-sm" id="feDelete" style="color:var(--danger);">🗑 Posten löschen</button>` : ''}`,
                    async (overlay) => {
                        const amount = parseFloat(overlay.querySelector('#feAmount').value);
                        const label = overlay.querySelector('#feLabel').value.trim();
                        if (!(amount > 0) || !label) { showToast('Bitte Bezeichnung und Betrag angeben.', 'error'); return; }
                        const type = overlay.querySelector('#feType').value;
                        const onCredit = type === 'ausgabe' && !!overlay.querySelector('#feCredit')?.checked;
                        const neu = {
                            id: entry?.id || ('fe_' + Date.now()),
                            type, label, amount,
                            category: type === 'ausgabe' ? (overlay.querySelector('#feCategory')?.value || '') : '',
                            date: overlay.querySelector('#feDate').value || toLocalDateString(new Date()),
                            onCredit,
                            paid: onCredit ? !!entry?.paid : undefined
                        };
                        const rest = list.filter(e => e.id !== neu.id);
                        await saveFinanceEntries([...rest, neu]);
                        overlay.remove();
                        showToast('Posten gespeichert.', 'success');
                        app.navigate('finanzuebersicht');
                    });
                // Kategorie/„auf Zeit" nur bei Ausgaben zeigen
                modal.querySelector('#feType')?.addEventListener('change', (e) => {
                    const istAusgabe = e.target.value === 'ausgabe';
                    modal.querySelector('#feCatWrap').style.display = istAusgabe ? '' : 'none';
                    modal.querySelector('#feCreditWrap').style.display = istAusgabe ? '' : 'none';
                });
                modal.querySelector('#feMarkPaid')?.addEventListener('click', async () => {
                    const rest = list.filter(e => e.id !== entryId);
                    await saveFinanceEntries([...rest, { ...entry, paid: true }]);
                    modal.remove();
                    showToast('Als bezahlt markiert.', 'success');
                    app.navigate('finanzuebersicht');
                });
                modal.querySelector('#feDelete')?.addEventListener('click', async () => {
                    await saveFinanceEntries(list.filter(e => e.id !== entryId));
                    modal.remove();
                    showToast('Posten gelöscht.', 'success');
                    app.navigate('finanzuebersicht');
                });
            },

            // Aufschluesselung "Tatsächlich eingekauft" nach Kunde/Rechnung, mit der
            // Moeglichkeit jeden Wert von Hand zu korrigieren (z.B. wenn die echte
            // Lieferantenrechnung von der Materialkalkulation abweicht).
            openPurchaseBreakdown() {
                const zeilen = window.__foKaufZeilen || [];
                if (!zeilen.length) { showToast('Noch keine Rechnung mit Einkaufsdaten.', 'info'); return; }
                const html = zeilen.map(z => `
                    <div class="fo-row" onclick="app.editPurchaseOverride('${escapeHtml(String(z.invoiceId))}')">
                        <div class="fo-row-main">
                            <div class="fo-row-title">${escapeHtml(z.kunde)}</div>
                            <div class="fo-row-sub">${escapeHtml(z.invoiceNumber)}${z.hatOverride ? ` · von Hand korrigiert (berechnet: ${formatCurrency(z.berechnet)})` : ''}</div>
                        </div>
                        <div class="fo-row-amount">${formatCurrency(z.wert)}</div>
                    </div>`).join('');
                showModal('Tatsächlicher Einkauf je Rechnung', `
                    <div style="font-size:12px;color:var(--text-muted);margin-bottom:10px;">Antippen, um den Einkaufspreis für diese Rechnung von Hand einzutragen.</div>
                    <div class="fo-list">${html}</div>`,
                    null, null);
            },

            // Einkaufspreis fuer genau eine Rechnung von Hand setzen oder zuruecksetzen.
            async editPurchaseOverride(invoiceId) {
                const iv = await db.get('invoices', invoiceId);
                if (!iv) return;
                const zeile = (window.__foKaufZeilen || []).find(z => String(z.invoiceId) === String(invoiceId));
                document.querySelector('.modal-overlay')?.remove();
                const modal = showModal(`Einkauf – ${iv.invoiceNumber || ''}`, `
                    <div class="form-group">
                        <label>Tatsächlicher Einkauf für diese Rechnung (€)</label>
                        <input type="number" step="0.01" min="0" id="poAmount" value="${iv.ekOverride != null && iv.ekOverride !== '' ? Number(iv.ekOverride).toFixed(2) : (zeile ? zeile.berechnet.toFixed(2) : '')}">
                        <div style="font-size:11.5px;color:var(--text-muted);margin-top:6px;">Berechnet aus den Materialpreisen: ${formatCurrency(zeile ? zeile.berechnet : 0)}. Trag hier den echten Betrag laut Lieferantenrechnung ein, wenn er abweicht.</div>
                    </div>
                    ${iv.ekOverride != null && iv.ekOverride !== '' ? `<button type="button" class="btn btn-sm" id="poReset" style="margin-top:4px;">↺ Auf berechneten Wert zurücksetzen</button>` : ''}`,
                    async (ov) => {
                        const v = parseFloat(ov.querySelector('#poAmount').value);
                        iv.ekOverride = (v >= 0) ? v : null;
                        await db.put('invoices', iv);
                        ov.remove();
                        showToast('Einkaufspreis gespeichert.', 'success');
                        app.navigate('finanzuebersicht');
                    });
                modal.querySelector('#poReset')?.addEventListener('click', async () => {
                    iv.ekOverride = null;
                    await db.put('invoices', iv);
                    modal.remove();
                    showToast('Zurückgesetzt auf den berechneten Wert.', 'success');
                    app.navigate('finanzuebersicht');
                });
            },

            // Katalog-Dubletten zusammenfuehren (Problem 2d): alle Verweise auf die
            // zu entfernenden Materialien werden auf den gewaehlten Eintrag umgebogen -
            // in bestehenden Angeboten (positions[].materialId) UND in Projektmaterialien
            // (projectMaterials.materialId) - erst danach werden die Dubletten geloescht.
            async mergeCatalogDuplicates(groupIndex) {
                const group = (window.__dupGroups || [])[groupIndex];
                if (!group) return;
                const form = document.querySelector(`input[name="dupKeep${groupIndex}"]:checked`);
                if (!form) { showToast('Bitte einen Eintrag zum Behalten auswählen.', 'error'); return; }
                const keepId = form.value;
                const removeIds = group.map(m => String(m.id)).filter(id => id !== String(keepId));
                if (!removeIds.length) { showToast('Nichts zu tun.', 'info'); return; }

                const ok = await showConfirm(
                    `${removeIds.length} Katalogeintrag${removeIds.length > 1 ? 'e' : ''} werden gelöscht und alle Angebote/Projekte auf den ausgewählten Eintrag umgestellt. Fortfahren?`,
                    { title: 'Dubletten zusammenführen', okText: 'Zusammenführen' });
                if (!ok) return;

                let angebotePositionen = 0, angeboteAnzahl = 0, pmAnzahl = 0;
                const alleAngebote = await db.getAll('offers');
                for (const o of alleAngebote) {
                    let geaendert = false;
                    for (const p of (o.positions || [])) {
                        if (p.materialId != null && removeIds.includes(String(p.materialId))) {
                            p.materialId = keepId;
                            geaendert = true; angebotePositionen++;
                        }
                    }
                    if (geaendert) { await db.put('offers', o); angeboteAnzahl++; }
                }
                const allePm = await db.getAll('projectMaterials');
                for (const pm of allePm) {
                    if (pm.materialId != null && removeIds.includes(String(pm.materialId))) {
                        pm.materialId = keepId;
                        await db.put('projectMaterials', pm);
                        pmAnzahl++;
                    }
                }
                for (const id of removeIds) await db.delete('materials', id).catch(() => {});

                showToast(`Zusammengeführt: ${angebotePositionen} Position${angebotePositionen === 1 ? '' : 'en'} in ${angeboteAnzahl} Angebot${angeboteAnzahl === 1 ? '' : 'en'}, ${pmAnzahl} Projektmaterial${pmAnzahl === 1 ? '' : 'ien'} umgestellt.`, 'success');
                app.navigate('katalogDuplikate');
            },

            // Einzelnes Material auf den Katalog-Listenpreis zuruecksetzen (Reparatur
            // eines historisch verdoppelten Nettopreises).
            async fixMaterialPriceFromCatalog(idx) {
                const t = (window.__preisCheckTreffer || [])[idx];
                if (!t) return;
                const mat = await db.get('materials', t.m.id);
                if (!mat || Math.abs(matNetto(mat) - t.ist) > 0.005) {
                    showToast('Der Preis wurde inzwischen geändert. Bitte neu prüfen.', 'info');
                    return app.navigate('katalogpreisCheck');
                }
                await db.put('materials', { ...mat, sellingPrice: t.soll, priceIncludesVat: false });
                showToast(`„${mat.name}“: ${formatCurrency(t.ist)} → ${formatCurrency(t.soll)} korrigiert.`, 'success');
                app.navigate('katalogpreisCheck');
            },

            // Komplettreparatur: Listenpreise auf den Herstellerkatalog zuruecksetzen UND
            // fest eingetragene Einkaufspreise entfernen, die genau dem Listenpreis
            // entsprechen (dort greift sonst nie ein Haendlerrabatt).
            async repairAllCatalogPrices() {
                const preise = window.__preisCheckTreffer || [];
                if (!preise.length) { showToast('Keine Listenpreise zu korrigieren.', 'info'); return; }
                const ok = await showConfirm(
                    `<strong>${preise.length}</strong> Listenpreis(e) auf die hinterlegte Katalogreferenz setzen? Einkaufspreise und Angebote bleiben unverändert.`,
                    { title: 'Listenpreise korrigieren', okText: 'Jetzt korrigieren' });
                if (!ok) return;
                let count = 0;
                for (const t of preise) {
                    const mat = await db.get('materials', t.m.id);
                    if (!mat || Math.abs(matNetto(mat) - t.ist) > 0.005) continue;
                    await db.put('materials', { ...mat, sellingPrice: t.soll, priceIncludesVat: false });
                    count++;
                }
                showToast(`${count} Listenpreis(e) korrigiert.`, 'success');
                app.navigate('katalogpreisCheck');
            },

            // Alle gefundenen Abweichungen auf einmal korrigieren.

            // Duplikat-Angebote loeschen. Angenommene/abgerechnete Angebote werden
            // NIE geloescht, egal was ausgewaehlt ist - an denen haengen Rechnungen.
            async deleteDuplicateOffers(groupIndex) {
                const gruppe = (window.__angebotDubletten || [])[groupIndex];
                if (!gruppe) return;
                const keep = document.querySelector(`input[name="offKeep${groupIndex}"]:checked`);
                if (!keep) { showToast('Bitte ein Angebot zum Behalten auswählen.', 'error'); return; }
                const GESCHUETZT = ['Auftrag erhalten', 'Rechnung erstellt', 'Bezahlt'];
                const zuLoeschen = gruppe.filter(o => String(o.id) !== String(keep.value)
                                                   && !GESCHUETZT.includes(o.status));
                const uebersprungen = gruppe.filter(o => String(o.id) !== String(keep.value)
                                                      && GESCHUETZT.includes(o.status));
                if (!zuLoeschen.length) { showToast('Nichts zu löschen (die anderen sind geschützt).', 'info'); return; }
                const ok = await showConfirm(
                    `<strong>${zuLoeschen.length}</strong> Angebot(e) löschen?<br><br>` +
                    zuLoeschen.map(o => `• ${escapeHtml(o.offerNumber || o.id)}`).join('<br>') +
                    (uebersprungen.length ? `<br><br><em>${uebersprungen.length} bleibt/bleiben erhalten (bereits angenommen oder abgerechnet).</em>` : ''),
                    { title: 'Doppelte Angebote löschen', okText: 'Löschen' });
                if (!ok) return;
                for (const o of zuLoeschen) await db.delete('offers', o.id);
                showToast(`${zuLoeschen.length} doppelte(s) Angebot(e) gelöscht.`, 'success');
                app.navigate('angebotDuplikate');
            },

            // Problem 5a/5b: fehlende Einkaufspreise direkt aus der Angebotsliste
            // heraus sehen und eintragen - ohne den Umweg ueber die Gewinn-Diagnose.
            async showMissingEkQuick(offerId) {
                const offer = await db.get('offers', offerId);
                if (!offer) return;
                const materials = await db.getAll('materials');
                // Haendlerrabatte MUESSEN geladen und uebergeben werden - sonst faellt
                // ekPerSalesUnit auf einen evtl. leeren Cache zurueck und meldet
                // Positionen faelschlich als "EK fehlt".
                const dd = (typeof getDealerDiscounts === 'function') ? await getDealerDiscounts() : {};
                const C = (typeof offerProfitCore === 'function') ? offerProfitCore(offer, materials, dd) : null;
                if (!C) return;
                const fehlend = C.lines.filter(l => !l.known && !l.labor).map(l => {
                    const m = materials.find(x => String(x.id) === String(l.it.materialId));
                    return { it: l.it, qty: l.qty, m };
                });
                if (!fehlend.length) { showToast('Bei diesem Angebot fehlt kein Einkaufspreis mehr.', 'success'); return; }

                const modal = showModal(`Fehlende Einkaufspreise – ${escapeHtml(offer.offerNumber || '')}`, `
                    <div style="font-size:12.5px;color:var(--text-muted);margin-bottom:12px;">
                        ${fehlend.length} Position${fehlend.length > 1 ? 'en' : ''} ohne Einkaufspreis. Betrag eintragen und speichern –
                        du wirst gefragt, ob der Wert nur für dieses Angebot gilt oder als Standard in den Katalog kommt.
                    </div>
                    ${fehlend.map((f, i) => `
                        <div class="mek-row">
                            <div class="mek-info">
                                <div class="mek-name">${escapeHtml(f.it.name || '(ohne Namen)')}</div>
                                <div class="mek-sub">${[f.m?.manufacturer, f.m?.articleNumber].filter(Boolean).map(escapeHtml).join(' · ') || 'kein Katalogeintrag'} · Menge: ${f.qty} ${escapeHtml(f.it.unit || 'Stk')}</div>
                            </div>
                            <div class="mek-eingabe">
                                <input type="number" step="0.01" min="0" id="mek${i}" placeholder="EK netto je ${escapeHtml(f.it.unit || 'Stk')}">
                                <button type="button" class="btn btn-sm btn-primary" data-mek="${i}">✓</button>
                            </div>
                        </div>`).join('')}`,
                    null, null);

                modal.querySelectorAll('button[data-mek]').forEach(btn => {
                    btn.addEventListener('click', async () => {
                        const i = parseInt(btn.dataset.mek, 10);
                        const f = fehlend[i];
                        const val = parseFloat(String(modal.querySelector(`#mek${i}`).value).replace(',', '.'));
                        if (!(val >= 0)) { showToast('Bitte einen gültigen Betrag eingeben.', 'info'); return; }

                        // Problem 5b: bewusst fragen, wie weit der Wert gelten soll.
                        const alsStandard = f.m ? await showConfirm(
                            `Einkaufspreis <strong>${formatCurrency(val)}</strong> für „${escapeHtml(f.it.name)}“:<br><br>` +
                            `<strong>Als Standard</strong> speichert ihn im Katalogeintrag – er gilt dann für alle künftigen Angebote.<br>` +
                            `<strong>Nur dieses Angebot</strong> lässt den Katalog unverändert.`,
                            { title: 'Wie weit soll der Wert gelten?', okText: 'Als Standard im Katalog', cancelText: 'Nur dieses Angebot' }) : false;

                        // Immer: Snapshot in dieses Angebot
                        const off = await db.get('offers', offerId);
                        const norm = (v) => String(v || '').toLowerCase()
                            .replace(/[äöüß]/g, c => ({ 'ä':'ae','ö':'oe','ü':'ue','ß':'ss' }[c]))
                            .replace(/[^a-z0-9]/g, '');
                        let nPos = 0;
                        for (const pp of (off.positions || [])) {
                            if (String(pp.materialId) === String(f.it.materialId) || norm(pp.name) === norm(f.it.name)) {
                                pp.purchasePriceNet = val; nPos++;
                            }
                        }
                        if (nPos) await db.put('offers', off);

                        if (alsStandard && f.m) {
                            let nMat = 0;
                            for (const mm of await db.getAll('materials')) {
                                if (norm(mm.name) !== norm(f.m.name)) continue;
                                const bl = Number(mm.bundleLength) || 0;
                                const isPack = ['Rolle', 'Bund', 'Stange'].includes(mm.unit || '') && bl > 0;
                                await db.put('materials', { ...mm, purchasePrice: isPack ? Math.round(val * bl * 100) / 100 : val });
                                nMat++;
                            }
                            showToast(`Als Standard gespeichert${nMat > 1 ? ` (${nMat} Datensätze)` : ''} – gilt ab jetzt für alle neuen Angebote.`, 'success');

                            // Problem 5c: optional auch RUECKWIRKEND in bestehende
                            // Angebote. Bereits angenommene/abgerechnete Angebote werden
                            // dabei nie angefasst - deren Kalkulation ist abgeschlossen.
                            const GESCHUETZT = ['Auftrag erhalten', 'Rechnung erstellt', 'Bezahlt'];
                            const alleOffers = await db.getAll('offers');
                            const betroffen = [];
                            for (const oo of alleOffers) {
                                if (String(oo.id) === String(offerId)) continue;
                                if (GESCHUETZT.includes(oo.status)) continue;
                                const treffer = (oo.positions || []).filter(pp =>
                                    (String(pp.materialId) === String(f.it.materialId) || norm(pp.name) === norm(f.m.name))
                                    && (pp.purchasePriceNet == null || pp.purchasePriceNet === '' || Math.abs(Number(pp.purchasePriceNet) - val) > 0.005));
                                if (treffer.length) betroffen.push({ o: oo, treffer });
                            }
                            if (betroffen.length) {
                                const uebernehmen = await showConfirm(
                                    `In <strong>${betroffen.length}</strong> weiteren offenen Angebot(en) kommt „${escapeHtml(f.m.name)}“ ebenfalls vor:<br><br>` +
                                    betroffen.slice(0, 12).map(b => `• ${escapeHtml(b.o.offerNumber || b.o.id)}${b.o.status ? ` <em>(${escapeHtml(b.o.status)})</em>` : ''}`).join('<br>') +
                                    (betroffen.length > 12 ? `<br>… und ${betroffen.length - 12} weitere` : '') +
                                    `<br><br>Dort ebenfalls auf ${formatCurrency(val)} setzen?<br>` +
                                    `<em>Angenommene und abgerechnete Angebote bleiben unverändert.</em>`,
                                    { title: 'Auch in bestehende Angebote übernehmen?', okText: 'Ja, übernehmen', cancelText: 'Nein, nur ab jetzt' });
                                if (uebernehmen) {
                                    let n = 0;
                                    for (const b of betroffen) {
                                        for (const pp of b.treffer) pp.purchasePriceNet = val;
                                        await db.put('offers', b.o); n++;
                                    }
                                    showToast(`In ${n} weiteren Angebot(en) übernommen.`, 'success');
                                }
                            }
                        } else {
                            showToast(`Gespeichert – gilt nur für ${offer.offerNumber || 'dieses Angebot'}.`, 'success');
                        }
                        modal.remove();
                        app.navigate('offers');
                    });
                });
            },

            // Problem 6c: einen EK-Wert als den richtigen markieren, alle anderen
            // Angebote darauf setzen - mit Vorschau der Margenaenderung und Undo.
            async harmonizeEk(idx) {
                const z = (window.__ekUebersicht || [])[idx];
                if (!z) return;
                const werte = [...new Set(z.verw.filter(v => v.ek != null).map(v => v.ek))].sort((a, b) => a - b);
                if (!werte.length) { showToast('Für diesen Artikel ist nirgends ein EK hinterlegt.', 'info'); return; }
                const GESCHUETZT = ['Auftrag erhalten', 'Rechnung erstellt', 'Bezahlt'];

                const wahl = showModal(`Einkaufspreis vereinheitlichen – ${escapeHtml(z.m.name)}`, `
                    <div style="font-size:12.5px;color:var(--text-muted);margin-bottom:12px;">
                        Welcher Wert ist der richtige? Alle offenen Angebote werden darauf gesetzt.
                        Angenommene und abgerechnete Angebote bleiben unverändert.
                    </div>
                    ${werte.map((w, i) => `<label class="dup-item" style="cursor:pointer;">
                        <input type="radio" name="ekPick" value="${w}" ${i === 0 ? 'checked' : ''}>
                        <span style="flex:1;">${formatCurrency(w)} <small>(${z.verw.filter(v => v.ek === w).length}× verwendet)</small></span>
                    </label>`).join('')}
                    <div class="form-group" style="margin-top:10px;">
                        <label>… oder eigener Wert (€ netto)</label>
                        <input type="number" step="0.01" min="0" id="ekEigen" placeholder="leer lassen = obige Auswahl">
                    </div>`,
                    async (ov) => {
                        const eigen = parseFloat(String(ov.querySelector('#ekEigen').value).replace(',', '.'));
                        const ziel = (eigen >= 0 && isFinite(eigen)) ? eigen
                                   : parseFloat(ov.querySelector('input[name="ekPick"]:checked').value);
                        ov.remove();

                        // Vorschau: welche Angebote aendern sich, und wie die Marge
                        const materials = await db.getAll('materials');
                        const ddH = (typeof getDealerDiscounts === 'function') ? await getDealerDiscounts() : {};
                        const vorschau = [];
                        for (const v of z.verw) {
                            if (GESCHUETZT.includes(v.offer.status)) continue;
                            if (v.ek != null && Math.abs(v.ek - ziel) < 0.005) continue;
                            const vorher = offerProfitCore(v.offer, materials, ddH);
                            const probe = JSON.parse(JSON.stringify(v.offer));
                            for (const pp of (probe.positions || [])) {
                                if (String(pp.name).toLowerCase() === String(v.pos.name).toLowerCase()) pp.purchasePriceNet = ziel;
                            }
                            const nachher = offerProfitCore(probe, materials, ddH);
                            vorschau.push({ offer: v.offer, mVor: vorher.margin, mNach: nachher.margin,
                                            gVor: vorher.profit, gNach: nachher.profit });
                        }
                        if (!vorschau.length) { showToast('Nichts zu ändern – alle offenen Angebote haben diesen Wert bereits.', 'info'); return; }

                        const ok = await showConfirm(
                            `Einkaufspreis auf <strong>${formatCurrency(ziel)}</strong> setzen. Das ändert:<br><br>` +
                            vorschau.slice(0, 12).map(p =>
                                `• ${escapeHtml(p.offer.offerNumber || p.offer.id)}: Marge ${p.mVor.toFixed(1)} % → <strong>${p.mNach.toFixed(1)} %</strong> ` +
                                `(${formatCurrency(p.gVor)} → ${formatCurrency(p.gNach)})`).join('<br>') +
                            (vorschau.length > 12 ? `<br>… und ${vorschau.length - 12} weitere` : ''),
                            { title: `${vorschau.length} Angebot(e) ändern`, okText: 'Jetzt vereinheitlichen' });
                        if (!ok) return;

                        // Undo-Sicherung der betroffenen Angebote VOR der Aenderung
                        const sicherung = vorschau.map(p => JSON.parse(JSON.stringify(p.offer)));

                        for (const p of vorschau) {
                            const oo = await db.get('offers', p.offer.id);
                            if (!oo) continue;
                            for (const pp of (oo.positions || [])) {
                                if (String(pp.name).toLowerCase() === String(z.m.name).toLowerCase()) pp.purchasePriceNet = ziel;
                            }
                            await db.put('offers', oo);
                        }
                        // Standard im Katalog gleich mitziehen, sonst kommt der Widerspruch
                        // beim naechsten Angebot sofort wieder
                        const nm = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                        for (const mm of await db.getAll('materials')) {
                            if (nm(mm.name) !== nm(z.m.name)) continue;
                            await db.put('materials', { ...mm, purchasePrice: ziel });
                        }

                        showUndoToast(`${vorschau.length} Angebot(e) auf ${formatCurrency(ziel)} vereinheitlicht.`, async () => {
                            for (const alt of sicherung) await db.put('offers', alt);
                            showToast('Änderung rückgängig gemacht.', 'info');
                            app.navigate('ekUebersicht');
                        });
                        app.navigate('ekUebersicht');
                    });
            },

            // ---------- Schnell-Angebot ----------
            bindSchnellAngebot() {
                const S = window.SA_STATE;
                const MWST = (typeof MAT_VAT === 'number') ? MAT_VAT : 0.20;
                const q = (sel) => document.querySelector(sel);

                q('#saKunde')?.addEventListener('change', (e) => {
                    S.customerId = e.target.value;
                    const frei = q('#saKundeFrei');
                    if (frei) frei.style.display = S.customerId ? 'none' : '';
                    saEntwurfSpeichern();
                });
                q('#saKundeFrei')?.addEventListener('input', (e) => { S.kundeFrei = e.target.value; saEntwurfSpeichern(); });
                q('#saTitel')?.addEventListener('input', (e) => { S.titel = e.target.value; saEntwurfSpeichern(); });
                q('#saBrutto')?.addEventListener('change', (e) => { S.bruttoAnzeige = e.target.checked; renderSchnellAngebot(); });
                q('#saRabatt')?.addEventListener('change', (e) => { S.rabatt = parseFloat(e.target.value) || 0; saEntwurfSpeichern(); renderSchnellAngebot(); });
                q('#saPlus')?.addEventListener('click', () => { S.zeilen.push(saLeereZeile()); saEntwurfSpeichern(); renderSchnellAngebot(); });

                q('#saLeeren')?.addEventListener('click', async () => {
                    if (!await showConfirm('Alle Zeilen und Angaben verwerfen?', { title: 'Leeren', okText: 'Leeren' })) return;
                    await saEntwurfVerwerfen();
                    renderSchnellAngebot();
                });

                document.querySelectorAll('.sa-in').forEach(inp => {
                    inp.addEventListener('change', (e) => {
                        const i = parseInt(e.target.dataset.i, 10);
                        const f = e.target.dataset.f;
                        const z = S.zeilen[i];
                        if (!z) return;
                        if (f === 'name' || f === 'einheit') {
                            z[f] = e.target.value;
                        } else if (f === 'vk') {
                            // Eingabefeld zeigt je nach Schalter brutto oder netto -
                            // intern wird IMMER netto gefuehrt.
                            const eingabe = parseFloat(String(e.target.value).replace(',', '.')) || 0;
                            z.vkNetto = S.bruttoAnzeige ? Math.round((eingabe / (1 + MWST)) * 100) / 100 : eingabe;
                            z.aufschlag = saAufschlagAusVk(z);
                        } else if (f === 'aufschlag') {
                            z.aufschlag = parseFloat(String(e.target.value).replace(',', '.')) || 0;
                            z.vkNetto = saVkAusAufschlag(z);
                        } else if (f === 'ekNetto') {
                            z.ekNetto = parseFloat(String(e.target.value).replace(',', '.')) || 0;
                            // Aufschlag beibehalten -> VK zieht mit
                            z.vkNetto = saVkAusAufschlag(z);
                        } else {
                            z[f] = parseFloat(String(e.target.value).replace(',', '.')) || 0;
                        }
                        saEntwurfSpeichern();
                        renderSchnellAngebot();
                    });
                });

                document.querySelectorAll('[data-del]').forEach(b => {
                    b.addEventListener('click', () => {
                        S.zeilen.splice(parseInt(b.dataset.del, 10), 1);
                        if (!S.zeilen.length) S.zeilen.push(saLeereZeile());
                        saEntwurfSpeichern();
                        renderSchnellAngebot();
                    });
                });

                document.querySelectorAll('[data-pick]').forEach(b => {
                    b.addEventListener('click', () => app.saMaterialWaehlen(parseInt(b.dataset.pick, 10)));
                });
                document.querySelectorAll('[data-save]').forEach(b => {
                    b.addEventListener('click', () => app.saAlsMaterialSpeichern(parseInt(b.dataset.save, 10)));
                });
                q('#saVerwerfen')?.addEventListener('click', async () => {
                    if (!await showConfirm('Wiederhergestellten Entwurf verwerfen?', { title: 'Entwurf verwerfen', okText: 'Verwerfen' })) return;
                    await saEntwurfVerwerfen();
                    renderSchnellAngebot();
                });
                q('#saErstellen')?.addEventListener('click', () => app.saAngebotErstellen());
            },

            // Material aus dem Katalog in eine Zeile uebernehmen - inkl. Einkaufspreis
            // aus dem Materialstamm (tatsaechlicher EK -> Artikel- -> Markenrabatt).
            async saMaterialWaehlen(index) {
                const S = window.SA_STATE;
                const materials = await db.getAll('materials');
                const dd = (typeof getDealerDiscounts === 'function') ? await getDealerDiscounts() : {};
                const liste = materials.slice().sort((a, b) => (a.name || '').localeCompare(b.name || '', 'de'));

                const modal = showModal('Material wählen', `
                    <div class="form-group">
                        <input type="text" id="saSuche" placeholder="Suchen …" autocomplete="off">
                    </div>
                    <div id="saTreffer" class="fo-list" style="max-height:52vh;overflow:auto;"></div>`, null, null);

                const zeichnen = (filter) => {
                    const f = String(filter || '').toLowerCase();
                    const treffer = liste.filter(m => !f
                        || (m.name || '').toLowerCase().includes(f)
                        || (m.articleNumber || '').toLowerCase().includes(f)
                        || (m.manufacturer || '').toLowerCase().includes(f)).slice(0, 60);
                    modal.querySelector('#saTreffer').innerHTML = treffer.length
                        ? treffer.map(m => `<div class="fo-row" data-mid="${escapeHtml(String(m.id))}">
                            <div class="fo-row-main">
                                <div class="fo-row-title">${escapeHtml(m.name)}</div>
                                <div class="fo-row-sub">${[m.manufacturer, m.articleNumber, m.size].filter(Boolean).map(escapeHtml).join(' · ')}</div>
                            </div>
                            <div class="fo-row-amount">${formatCurrency(matBrutto(m))}</div>
                        </div>`).join('')
                        : '<div class="empty-note">Nichts gefunden.</div>';
                    modal.querySelectorAll('[data-mid]').forEach(r => {
                        r.addEventListener('click', () => {
                            const m = materials.find(x => String(x.id) === r.dataset.mid);
                            if (!m) return;
                            const z = S.zeilen[index];
                            const r2 = (typeof ekPerSalesUnit === 'function') ? ekPerSalesUnit(m, dd) : { known: false };
                            z.name = m.name;
                            z.einheit = m.unit || 'Stk';
                            z.materialId = m.id;
                            z.neu = false;
                            z.vkNetto = (typeof matNetto === 'function') ? matNetto(m) : (Number(m.sellingPrice) || 0);
                            z.ekNetto = r2.known ? Math.round(r2.ek * 100) / 100 : 0;
                            z.aufschlag = saAufschlagAusVk(z);
                            modal.remove();
                            renderSchnellAngebot();
                        });
                    });
                };
                zeichnen('');
                modal.querySelector('#saSuche')?.addEventListener('input', (e) => zeichnen(e.target.value));
                modal.querySelector('#saSuche')?.focus();
            },

            // Freie Zeile in den Materialstamm uebernehmen - der Vorschlag kommt auch
            // automatisch beim Erstellen des Angebots.
            async saAlsMaterialSpeichern(index, stillWennAbgelehnt = false) {
                const S = window.SA_STATE;
                const z = S.zeilen[index];
                if (!z || !z.name || z.materialId) return false;
                const ok = await showConfirm(
                    `„${escapeHtml(z.name)}" ist noch nicht im Materialstamm.<br><br>` +
                    `Als neues Material speichern? Listenpreis netto <strong>${formatCurrency(z.vkNetto)}</strong>` +
                    (z.ekNetto > 0 ? `, Einkauf netto <strong>${formatCurrency(z.ekNetto)}</strong>` : '') + '.',
                    { title: 'Als Material speichern?', okText: 'Speichern', cancelText: stillWennAbgelehnt ? 'Nein, nur dieses Angebot' : 'Abbrechen' });
                if (!ok) return false;
                const id = await db.add('materials', {
                    manufacturer: '', series: 'Eigene', category: 'Zubehör', bauart: 'Zubehör',
                    name: z.name, articleNumber: '', size: '',
                    sellingPrice: Math.round((Number(z.vkNetto) || 0) * 100) / 100,
                    purchasePrice: Math.round((Number(z.ekNetto) || 0) * 100) / 100,
                    unit: z.einheit || 'Stk', stock: 0,
                    notes: 'Aus Schnell-Angebot angelegt'
                });
                z.materialId = id;
                showToast(`„${z.name}" im Materialstamm angelegt.`, 'success');
                return true;
            },

            // Aus der Tabelle ein echtes Angebot machen. Der Kunde sieht spaeter NUR
            // den Verkaufspreis - Einkauf und Aufschlag bleiben interne Kalkulation,
            // wandern aber als purchasePriceNet-Snapshot mit, damit die Gewinn-
            // Diagnose sofort stimmt.
            async saAngebotErstellen() {
                const S = window.SA_STATE;
                const zeilen = S.zeilen.filter(z => z.name && (Number(z.menge) || 0) > 0);
                if (!zeilen.length) { showToast('Bitte mindestens eine Position mit Name und Menge erfassen.', 'error'); return; }

                // Neue Artikel anbieten, bevor das Angebot entsteht
                for (let i = 0; i < S.zeilen.length; i++) {
                    const z = S.zeilen[i];
                    if (z.name && !z.materialId && (Number(z.menge) || 0) > 0) {
                        await app.saAlsMaterialSpeichern(i, true);
                    }
                }

                const targetId = app.currentPage === 'schnellangebot' ? app.currentProjectId : null;
                const target = targetId != null ? await db.get('projects', targetId) : null;
                if (targetId != null && !target?.customerId) { showToast('Zuerst einen Kunden im Zielprojekt zuordnen.', 'info'); return; }
                let customerId = target?.customerId || parseId(S.customerId);
                let kundenName = target ? '' : S.kundeFrei.trim();
                if (!customerId && kundenName) {
                    const teile = kundenName.split(' ');
                    customerId = await db.add('customers', {
                        firstName: teile.slice(0, -1).join(' ') || teile[0],
                        lastName: teile.length > 1 ? teile[teile.length - 1] : '',
                        createdAt: new Date().toISOString()
                    });
                }
                if (!customerId) { showToast('Bitte einen Kunden wählen oder einen Namen eintippen.', 'error'); return; }

                const cust = await db.get('customers', customerId);
                const projektId = target?.id ?? await db.add('projects', {
                    title: S.titel || 'Angebot',
                    customerId, status: 'Angebot offen', source: 'Schnell-Angebot',
                    createdAt: new Date().toISOString()
                });

                const MWST = (typeof MAT_VAT === 'number') ? MAT_VAT : 0.20;
                const positionen = zeilen.map(z => ({
                    materialId: z.materialId || null,
                    name: z.name,
                    description: z.beschreibung || '',
                    unit: z.einheit || 'Stk',
                    quantity: Number(z.menge) || 0,
                    // Positionspreise sind Endpreise inkl. USt. - wie ueberall in der App
                    price: Math.round((Number(z.vkNetto) || 0) * (1 + MWST) * 100) / 100,
                    priceIncludesVat: true,
                    discount: 0,
                    category: 'Zubehör',
                    ...(Number(z.ekNetto) > 0 ? { purchasePriceNet: Math.round(Number(z.ekNetto) * 100) / 100 } : {})
                }));

                const entwurf = {
                    offerNumber: await getNextAutoNumber(),
                    projectId: projektId, customerId,
                    positions: positionen,
                    vatEnabled: true, vatRate: MWST,
                    discountEnabled: (Number(S.rabatt) || 0) > 0,
                    discountRate: Number(S.rabatt) || 0,
                    status: 'Angebot offen',
                    createdAt: new Date().toISOString(),
                    notes: ''
                };
                const R = recomputeOffer(entwurf);
                Object.assign(entwurf, {
                    subtotal: R.net, netAfterDiscount: R.netAfter,
                    discountAmount: R.globalDiscount, vatAmount: R.vatAmount, totalPrice: R.total
                });
                const offerId = await this.saveOfferDraft(entwurf);

                showToast(`Angebot ${entwurf.offerNumber} für ${cust ? `${cust.firstName || ''} ${cust.lastName || ''}`.trim() : 'Kunde'} erstellt – ${formatCurrency(R.total)}.`, 'success');
                await saEntwurfVerwerfen();
                app.navigate('offers', target?.id ?? null);
                await app.openOfferEdit(offerId);
            },

            // ===== Bauart bei vorhandenen Materialien nachtragen =====
            // Manuell ausloesbar aus dem Schnellrechner. Gleiche Logik wie die
            // Startmigration, aber ohne Flag - laesst sich beliebig oft ausfuehren.
            async repairBauart() {
                const kat = window.KTM_KATALOG || [];
                if (!kat.length) { showToast('Katalogdatei nicht geladen. App neu starten.', 'error'); return; }
                const norm = v => String(v || '').trim().toLowerCase();
                const byKey = new Map(), byArt = new Map();
                for (const k of kat) {
                    if (!k.bauart || !k.articleNumber) continue;
                    byKey.set(`${norm(k.manufacturer)}|${norm(k.articleNumber)}`, k);
                    if (!byArt.has(norm(k.articleNumber))) byArt.set(norm(k.articleNumber), k);
                }
                const mats = await db.getAll('materials');
                const offen = mats.filter(m => !m.bauart);
                if (!offen.length) { showToast('Alle Materialien haben bereits eine Bauart.', 'success'); return; }

                let n = 0, miss = [];
                for (const m of offen) {
                    let hit = byKey.get(`${norm(m.manufacturer)}|${norm(m.articleNumber)}`)
                           || byArt.get(norm(m.articleNumber));
                    if (!hit && m.name) {
                        const nm = norm(m.name);
                        for (const [art, k] of byArt) {
                            if (art.length >= 5 && nm.includes(art)) { hit = k; break; }
                        }
                    }
                    if (hit) {
                        await db.put('materials', { ...m, bauart: hit.bauart,
                            size: m.size || hit.size || '', series: m.series || hit.series || '' });
                        n++;
                    } else if (miss.length < 5) {
                        miss.push(`${m.manufacturer || '?'} · ${m.name || '?'} · Art.-Nr. "${m.articleNumber || '(leer)'}"`);
                    }
                }
                const rest = offen.length - n;
                await showConfirm(
                    `<strong>${n}</strong> von ${offen.length} Materialien ergänzt.` +
                    (rest ? `<br><br><strong>${rest}</strong> ohne Katalogtreffer – das sind meist selbst angelegte Artikel.` +
                        (miss.length ? `<br><br><span style="font-size:12px;color:var(--text-muted);">Beispiele:<br>${miss.map(escapeHtml).join('<br>')}</span>` : '')
                        : ''),
                    { title: 'Bauart nachgetragen', okText: 'OK', cancelText: '' });
                this.navigate('calc');
            },

            // ===== Hersteller-Katalog importieren (Samsung, Daikin ...) =====
            async confirmImportKatalog() {
                const count = (window.KTM_KATALOG || []).length;
                const ok = await showConfirm(`Es werden ${count} Einträge (Samsung, Daikin, LG, Hisense, Bosch, SUMO – inkl. Komplett-Sets) abgeglichen.<br><br><strong>Neue</strong> Geräte werden angelegt, <strong>bereits vorhandene</strong> bekommen den aktuellen Listenpreis und die aktuellen Katalogdaten.<br><br>Deine eigenen Angaben bleiben erhalten: Bestand, Einkaufspreis, Bilder und Favoriten werden nicht überschrieben. Fortfahren?`, { title: 'Katalog importieren / aktualisieren', okText: 'Abgleichen', danger: false });
                if (ok) this.importHerstellerKatalog();
            },

            async importHerstellerKatalog() {
                const katalog = window.KTM_KATALOG || [];
                if (!katalog.length) { showToast('Kein Katalog gefunden.', 'error'); return; }

                const existing = await db.getAll('materials');
                // Vorhandene nach Marke+Artikelnummer indizieren, damit ein zweiter Import
                // die Katalogdaten AKTUALISIERT statt sie zu ueberspringen.
                const byKey = new Map();
                for (const m of existing) {
                    byKey.set(`${(m.manufacturer || '').toLowerCase()}|${(m.articleNumber || m.name || '').toLowerCase()}`, m);
                }

                let added = 0, updated = 0, unchanged = 0;
                for (const item of katalog) {
                    const key = `${(item.manufacturer || '').toLowerCase()}|${(item.articleNumber || item.name || '').toLowerCase()}`;
                    const cur = byKey.get(key);
                    if (cur) {
                        // Nur Katalogfelder anfassen. Alles, was Ahmed selbst gepflegt hat
                        // (stock, purchasePrice, images, favorit, eigene Notizen-Ergaenzungen)
                        // bleibt unangetastet.
                        const next = {
                            ...cur,
                            name: item.name,
                            series: item.series,
                            category: item.category || cur.category || 'Klimaanlagen',
                            bauart: item.bauart || cur.bauart || '',
                            size: item.size || cur.size || '',
                            sellingPrice: Number(item.sellingPrice) || 0,
                            notes: item.notes || cur.notes || ''
                        };
                        const changed = ['name','series','category','bauart','size','sellingPrice','notes']
                            .some(f => String(cur[f] ?? '') !== String(next[f] ?? ''));
                        if (changed) { await db.put('materials', next); updated++; }
                        else unchanged++;
                        continue;
                    }
                    await db.add('materials', {
                        name: item.name,
                        manufacturer: item.manufacturer,
                        series: item.series,
                        category: item.category || 'Klimaanlagen',
                        bauart: item.bauart || '',
                        articleNumber: item.articleNumber || '',
                        size: item.size || '',
                        unit: 'Stk',
                        purchasePrice: 0,
                        sellingPrice: Number(item.sellingPrice) || 0,
                        notes: item.notes || '',
                        stock: 0,
                        images: []
                    });
                    byKey.set(key, { manufacturer: item.manufacturer, articleNumber: item.articleNumber });
                    added++;
                }
                const parts = [];
                if (added) parts.push(`${added} neu`);
                if (updated) parts.push(`${updated} aktualisiert`);
                if (unchanged) parts.push(`${unchanged} unverändert`);
                showToast(`Katalog abgeglichen: ${parts.join(', ') || 'nichts zu tun'}.`, 'success');
                this.navigate('materials');
            },

            // ===== Händlerrabatte je Marke =====
            async openDealerDiscounts() {
                const raw = await getSetting('dealerDiscounts', '');
                let map = {};
                try { map = raw ? JSON.parse(raw) : {}; } catch (e) { map = {}; }
                // Marken aus dem Materialkatalog sammeln + gängige vorschlagen
                const mats = await db.getAll('materials');
                const brands = [...new Set([...Object.keys(map), ...mats.map(m => m.manufacturer).filter(Boolean), 'LG', 'Daikin', 'Samsung', 'Hisense'])].sort();

                showModal('Händlerrabatte je Marke', `
                    <div style="font-size:13px;color:var(--text-secondary);margin-bottom:12px;">
                        Trag hier ein, wie viel <strong>Rabatt auf den Listenpreis</strong> du bei welcher Marke bekommst. Die App rechnet daraus automatisch deinen <strong>Einkaufspreis</strong> und <strong>Gewinn</strong>.
                    </div>
                    <div class="dd-list">
                        ${brands.map(b => `
                            <div class="dd-row">
                                <label>${escapeHtml(b)}</label>
                                <div class="dd-input"><input type="number" min="0" max="100" step="1" data-brand="${escapeHtml(b)}" value="${map[b] != null ? map[b] : ''}" placeholder="0"> <span>%</span></div>
                            </div>`).join('')}
                    </div>
                    <div class="form-group" style="margin-top:12px;">
                        <label>Weitere Marke hinzufügen</label>
                        <input type="text" id="ddNewBrand" placeholder="Marke eingeben und speichern">
                    </div>
                `, async () => {
                    const newMap = {};
                    document.querySelectorAll('.dd-row input[data-brand]').forEach(inp => {
                        const v = parseFloat(inp.value);
                        if (v > 0) newMap[inp.dataset.brand] = v;
                    });
                    const nb = document.getElementById('ddNewBrand')?.value.trim();
                    if (nb && !(nb in newMap)) newMap[nb] = 0;
                    await setSetting('dealerDiscounts', JSON.stringify(newMap));
                    window.__ktmDealerDiscounts = newMap;

                    // Ein gespeicherter fester EK ueberstimmt jeden Markenrabatt. Deshalb
                    // hier anbieten, die festen EK der betroffenen Marken zu loeschen -
                    // sonst wirkt ein neu eingetragener Rabatt scheinbar gar nicht.
                    const marken = Object.keys(newMap);
                    const mats = await db.getAll('materials');
                    const betroffen = mats.filter(m => Number(m.purchasePrice) > 0
                        && marken.includes((m.manufacturer || '').trim()));
                    if (betroffen.length) {
                        const ok = await showConfirm(
                            `Bei <strong>${betroffen.length}</strong> Artikeln dieser Marken ist ein fester Einkaufspreis gespeichert. ` +
                            `Der hat Vorrang – der Rabatt würde dort nicht greifen.<br><br>Feste Einkaufspreise löschen und den Händlerrabatt verwenden?`,
                            { title: 'Feste Einkaufspreise gefunden', okText: 'Löschen, Rabatt nutzen', cancelText: 'Behalten' });
                        if (ok) {
                            for (const m of betroffen) await db.put('materials', { ...m, purchasePrice: 0 });
                            showToast(`${betroffen.length} feste Einkaufspreise gelöscht – Händlerrabatte gelten jetzt.`, 'success');
                            return;
                        }
                    }
                    showToast('Händlerrabatte gespeichert.', 'success');
                });
            },

            async openCustomerModal(id = null) {
                const customer = id ? await db.get('customers', id) : null;
                const modal = showModal(
                    id ? 'Kunde bearbeiten' : 'Neuer Kunde',
                    `
                        <div class="form-row">
                            <div class="form-group"><label>Anrede</label>
                                <select id="custSalutation">
                                    ${['', 'Herr', 'Frau', 'Divers', 'Firma'].map(s => `<option value="${s}" ${(customer?.salutation || '') === s ? 'selected' : ''}>${s || '— keine —'}</option>`).join('')}
                                </select>
                            </div>
                            <div class="form-group"><label>Titel (optional)</label><input type="text" id="custTitle" value="${escapeHtml(customer?.title || '')}" placeholder="z. B. Dr., Ing."></div>
                        </div>
                        <div class="form-row">
                            <div class="form-group"><label>Vorname</label><input type="text" id="custFirstName" value="${escapeHtml(customer?.firstName || '')}"></div>
                            <div class="form-group"><label>Nachname</label><input type="text" id="custLastName" value="${escapeHtml(customer?.lastName || '')}"></div>
                        </div>
                        <div class="form-group"><label>Firma (optional)</label><input type="text" id="custCompany" value="${escapeHtml(customer?.company || '')}"></div>
                        <div class="form-row">
                            <div class="form-group"><label>Straße</label><input type="text" id="custStreet" value="${escapeHtml(customer?.street || '')}"></div>
                            <div class="form-group"><label>Hausnummer</label><input type="text" id="custHouseNumber" value="${escapeHtml(customer?.houseNumber || '')}"></div>
                        </div>
                        <div class="form-row">
                            <div class="form-group"><label>PLZ</label><input type="text" id="custZip" value="${escapeHtml(customer?.zip || '')}"></div>
                            <div class="form-group"><label>Ort</label><input type="text" id="custCity" list="dl_city" value="${escapeHtml(customer?.city || '')}">${typeof learnedDatalist === 'function' ? learnedDatalist('city', 'dl_city') : ''}</div>
                        </div>
                        <div class="form-row">
                            <div class="form-group"><label>Telefon</label><input type="text" id="custPhone" value="${escapeHtml(customer?.phone || '')}"></div>
                            <div class="form-group"><label>E-Mail</label><input type="email" id="custEmail" value="${escapeHtml(customer?.email || '')}"></div>
                        </div>
                        <div class="form-group"><label>Notizen</label><textarea id="custNotes" rows="2">${escapeHtml(customer?.notes || '')}</textarea></div>
                        <div class="form-group"><label>Status</label>
                            <select id="custStatus">
                                ${['Neu','Besichtigt','Angebot gesendet','Auftrag erhalten','Fertig'].map(s => `<option value="${s}" ${customer?.status === s ? 'selected' : ''}>${s}</option>`).join('')}
                            </select>
                        </div>
                    `,
                    async (overlay) => {
                        const data = {
                            salutation: overlay.querySelector('#custSalutation').value,
                            title: overlay.querySelector('#custTitle').value.trim(),
                            firstName: overlay.querySelector('#custFirstName').value.trim(),
                            lastName: overlay.querySelector('#custLastName').value.trim(),
                            company: overlay.querySelector('#custCompany').value.trim(),
                            street: overlay.querySelector('#custStreet').value.trim(),
                            houseNumber: overlay.querySelector('#custHouseNumber').value.trim(),
                            zip: overlay.querySelector('#custZip').value.trim(),
                            city: (() => { const v = overlay.querySelector('#custCity').value.trim(); if (v && typeof learnValue === 'function') learnValue('city', v).catch(() => {}); return v; })(),
                            phone: overlay.querySelector('#custPhone').value.trim(),
                            email: overlay.querySelector('#custEmail').value.trim(),
                            notes: overlay.querySelector('#custNotes').value.trim(),
                            status: overlay.querySelector('#custStatus').value,
                        };
                        // Nicht mehr alle Felder Pflicht – es muss nur irgendeine
                        // brauchbare Angabe da sein, damit kein leerer Kunde entsteht.
                        if (!data.firstName && !data.lastName && !data.company && !data.phone && !data.email) {
                            showToast('Bitte wenigstens Name, Firma oder Telefon angeben.', 'error');
                            return;
                        }
                        if (id) {
                            data.id = id;
                            data.createdAt = customer.createdAt;
                            await db.put('customers', data);
                        } else {
                            // Dubletten-Prüfung: ähnlicher Name ODER gleiche Telefonnummer/E-Mail
                            const norm = s => String(s || '').toLowerCase().replace(/[\s.\-]/g, '');
                            const nameKey = norm(data.firstName + data.lastName);
                            const phoneKey = norm(data.phone);
                            const mailKey = norm(data.email);
                            const all = await db.getAll('customers');
                            const dup = all.find(c => {
                                const cn = norm((c.firstName || '') + (c.lastName || ''));
                                if (nameKey && cn === nameKey) return true;
                                if (phoneKey && phoneKey.length >= 6 && norm(c.phone) === phoneKey) return true;
                                if (mailKey && mailKey.includes('@') && norm(c.email) === mailKey) return true;
                                return false;
                            });
                            if (dup && !overlay.dataset.dupConfirmed) {
                                const reason = norm((dup.firstName || '') + (dup.lastName || '')) === nameKey ? 'gleicher Name'
                                    : (phoneKey && norm(dup.phone) === phoneKey ? 'gleiche Telefonnummer' : 'gleiche E-Mail');
                                const info = [dup.firstName, dup.lastName, dup.city ? '· ' + dup.city : '', dup.phone ? '· ' + dup.phone : ''].filter(Boolean).join(' ');
                                overlay.dataset.dupConfirmed = '1';
                                showModal('Kunde existiert womöglich schon',
                                    `<div style="font-size:13.5px;line-height:1.55;">Es gibt bereits einen Kunden mit <strong>${reason}</strong>:<br><br>
                                     <div class="form-card" style="margin:0;"><strong>${escapeHtml(info)}</strong></div><br>
                                     Möchtest du trotzdem einen <strong>neuen</strong> Kunden anlegen?</div>`,
                                    async (ov2) => { ov2.remove(); overlay.querySelector('.save-btn')?.click(); },
                                    'Trotzdem neu anlegen'
                                );
                                return;
                            }
                            await db.add('customers', data);
                        }
                        overlay.remove();
                        showToast(id ? 'Kunde aktualisiert.' : 'Kunde angelegt.', 'success');
                        this.navigate('customers');
                    }
                );
            },

            async deleteCustomer(id) {
                if (!await showConfirm('Kunden wirklich löschen? Alle zugehörigen Projekte bleiben erhalten.')) return;
                const rec = await db.get('customers', id);
                await db.delete('customers', id);
                this.navigate('customers');
                if (rec) showUndoToast('Kunde gelöscht.', async () => {
                    const restore = { ...rec }; delete restore._synced;
                    await db.add('customers', restore);
                    app.navigate('customers');
                    showToast('Kunde wiederhergestellt.', 'success');
                });
            },

            async duplicateCustomer(id) {
                const original = await db.get('customers', id);
                if (!original) return;
                const copy = { ...original };
                delete copy.id;
                delete copy.createdAt;
                delete copy._synced;
                delete copy._remote;
                copy.firstName = copy.firstName + ' (Kopie)';
                await db.add('customers', copy);
                showToast('Kunde dupliziert.', 'success');
                this.navigate('customers');
            },

            async deleteRoom(roomId, projectId) {
                if (!await showConfirm('Raum löschen?')) return;
                await db.delete('rooms', roomId);
                showToast('Raum gelöscht.', 'info');
                this.navigate('projects', projectId);
            },

            async openImageModal(projectId) {
                // Sinnvolle Vorauswahl je nach Projektstatus: laeuft die Montage schon
                // oder ist sie fertig, macht "Besichtigung" als Default keinen Sinn mehr.
                const proj = await db.get('projects', projectId);
                const statusPhase = { 'Rechnung erstellt': 'Fertigstellung', 'Bezahlt': 'Fertigstellung', 'Montage': 'Fertigstellung' };
                const defaultPhase = statusPhase[proj?.status] || 'Besichtigung';
                const modal = showModal(
                    'Bild hinzufügen',
                    `
                        <div class="form-group"><label>Bild auswählen *</label><input type="file" id="imgFile" accept="image/*"></div>
                        <div class="form-group"><label>Bereich *</label>
                            <select id="imgPhase">
                                ${[['Besichtigung','🔍'],['Fertigstellung','✅'],['Mängel','⚠️']].map(([p,ic]) => `<option value="${p}" ${p === defaultPhase ? 'selected' : ''}>${ic} ${p}</option>`).join('')}
                            </select>
                        </div>
                        <div class="form-group"><label>Kategorie</label>
                            <select id="imgCategory">
                                ${['Bestandssituation','Außeneinheit','Innengerät','Elektroanschluss','Kondensatablauf','Rohrleitung','Wanddurchbruch','Sonstiges'].map(c => `<option value="${c}">${c}</option>`).join('')}
                            </select>
                        </div>
                        <div class="form-group"><label>Bezeichnung (optional)</label><input type="text" id="imgLabel" placeholder="z.B. Wohnzimmer Nordwand"></div>
                    `,
                    async (overlay) => {
                        const fileInput = overlay.querySelector('#imgFile');
                        const file = fileInput.files[0];
                        if (!file) { showToast('Bitte ein Bild auswählen.', 'error'); return; }

                        compressImage(file, 800, 0.7).then(async (compressedData) => {
                            const data = {
                                projectId,
                                data: compressedData,
                                phase: overlay.querySelector('#imgPhase').value,
                                category: overlay.querySelector('#imgCategory').value,
                                label: overlay.querySelector('#imgLabel').value.trim(),
                                createdAt: new Date().toISOString()
                            };
                            await db.add('images', data);
                            overlay.remove();
                            showToast('Bild gespeichert.', 'success');
                            app.reloadProject(projectId);
                        }).catch(() => {
                            showToast('Fehler beim Komprimieren des Bildes.', 'error');
                        });
                    }
                );
            },

            // opts.prefill: Felder für ein NEUES Material vorbelegen (z.B. aus einer
            //   Angebotsposition ohne Katalog-Treffer).
            // opts.focusField: Element-ID, die nach dem Öffnen fokussiert/markiert wird
            //   (z.B. 'matPurchasePrice', damit man sofort tippen kann).
            // opts.onSaved(savedId, data): wird nach erfolgreichem Speichern aufgerufen,
            //   BEVOR zur Materialliste navigiert wird.
            // opts.skipNavigate: unterdrückt die sonst übliche Navigation zu 'materials'
            //   danach (z.B. wenn der Aufrufer selbst weiterleitet, etwa zurück in eine
            //   Gewinn-Diagnose).
            async openMaterialModal(id = null, opts = {}) {
                const mat = id ? await db.get('materials', id) : (opts.prefill ? { ...opts.prefill } : null);
                // Bilder als Array; alte Einzelbilder (mat.image) werden übernommen
                let images = Array.isArray(mat?.images) ? [...mat.images] : (mat?.image ? [mat.image] : []);
                const modal = showModal(
                    id ? 'Material bearbeiten' : 'Neues Material',
                    `
                        <div class="form-group"><label>Artikelname *</label><input type="text" id="matName" value="${escapeHtml(mat?.name || '')}"></div>
                        <div class="form-row">
                            <div class="form-group"><label>Hersteller</label><input type="text" id="matManufacturer" list="dl_matHersteller" value="${escapeHtml(mat?.manufacturer || '')}" placeholder="z.B. Mitsubishi Electric">${typeof learnedDatalist === 'function' ? learnedDatalist('matHersteller', 'dl_matHersteller') : ''}</div>
                        <div class="form-group"><label>Serie / Baureihe</label><input type="text" id="matSeries" list="dl_matSerie" value="${escapeHtml(mat?.series || '')}" placeholder="z. B. Perfera, WindFree, Standard Plus">${typeof learnedDatalist === 'function' ? learnedDatalist('matSerie', 'dl_matSerie') : ''}</div>
                            <div class="form-group"><label>Artikelnummer</label><input type="text" id="matArticleNumber" value="${escapeHtml(mat?.articleNumber || '')}"></div>
                        </div>
                        <div class="form-group"><label>Größe / Durchmesser (optional)</label><input type="text" id="matSize" value="${escapeHtml(mat?.size || '')}" placeholder="z. B. 22 mm, 5×2,5 mm², 1/2 Zoll"></div>
                        <div class="form-row">
                            <div class="form-group"><label>Bestand</label><input type="number" inputmode="decimal" step="any" min="0" id="matStock" value="${mat?.stock ?? 0}"></div>
                            <div class="form-group"><label>Mindestbestand (Warnung bei Unterschreitung)</label><input type="number" inputmode="decimal" step="any" min="0" id="matMinStock" value="${mat?.minStock ?? ''}" placeholder="z. B. 10"></div>
                        </div>
                        <div class="form-row">
                            <div class="form-group"><label>Verpackungseinheit</label>
                                <select id="matPackUnit">
                                    ${['Stück', 'Rolle', 'Bund', 'Stange'].map(u => { const cur = mat?.unit === 'Rolle' || mat?.unit === 'Bund' || mat?.unit === 'Stange' ? mat.unit : 'Stück'; return `<option value="${u}" ${cur === u ? 'selected' : ''}>${u}</option>`; }).join('')}
                                </select>
                                <div style="font-size:11.5px;color:var(--text-muted);margin-top:3px;">Rolle/Bund/Stange = wird pro Meter verkauft.</div>
                            </div>
                            <div class="form-group"><label>Länge je Rolle/Bund/Stange (m)</label><input type="number" inputmode="decimal" step="any" min="0" id="matBundle" value="${mat?.bundleLength ?? ''}" placeholder="z. B. 50"></div>
                        </div>
                        <div class="form-group" id="matMarkupRow" style="display:none;"><label>Aufschlag auf Einkaufspreis (%) <small>– bestimmt den Meter-Verkaufspreis</small></label><input type="number" inputmode="decimal" step="any" min="0" id="matMarkup" value="${mat?.markup ?? ''}" placeholder="z. B. 60"></div>
                        <div id="matRollCalc" class="mat-roll-calc" style="display:none;"></div>
                        <div class="form-row">
                            <div class="form-group"><label>Kategorie</label>
                                <select id="matCategorySel">
                                    ${(() => {
                                        const cur = mat?.category || '';
                                        const alle = [...new Set([...(typeof MATERIAL_CATEGORIES !== 'undefined' ? MATERIAL_CATEGORIES : []), ...getMaterialCategories().map(c => c.name), cur].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));
                                        return alle.map(c => `<option value="${escapeHtml(c)}" ${cur === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')
                                            + `<option value="__neu__">+ neue Kategorie eintippen …</option>`;
                                    })()}
                                </select>
                                <input type="text" id="matCategory" value="${escapeHtml(mat?.category || '')}" placeholder="neue Kategorie" style="display:none;margin-top:6px;">
                                <div style="font-size:11.5px;color:var(--text-muted);margin-top:3px;">Zum Verschieben einfach eine andere Kategorie wählen.</div>
                            </div>
                            <div class="form-group"><label>Einheit</label><input type="text" id="matUnit" value="${escapeHtml(mat?.unit || 'Stk')}"></div>
                        </div>
                        <div class="form-group"><label>Bauart (optional – für Sortierung Innen/Außen, Single/Multi)</label>
                            <select id="matBauart">
                                ${['', 'Innengerät Single-Split', 'Außengerät Single-Split', 'Innengerät Multi-Split', 'Außengerät Multi-Split', 'Innengerät VRF', 'Außengerät VRF', 'Wärmepumpe', 'Kanalgerät', 'Deckenkassette', 'Konsolengerät', 'Unterdeckengerät', 'Truhengerät', 'Klimaset', 'Zubehör'].map(b => `<option value="${b}" ${(mat?.bauart || '') === b ? 'selected' : ''}>${b || '– keine –'}</option>`).join('')}
                            </select>
                        </div>
                        <div class="form-row">
                            <div class="form-group"><label>Listenpreis / Verkaufspreis (€)</label><input type="number" id="matSellingPrice" step="0.01" value="${mat?.sellingPrice || 0}"><div style="font-size:11.5px;color:var(--text-muted);margin-top:3px;">Standard: Nettolistenpreis. Der Kundenpreis inkl. USt. wird angezeigt; den Händler-EK getrennt pflegen.</div></div>
                            <div class="form-group"><label>Händlerrabatt (%) – Rabatt auf den Listenpreis, nicht der EK-Anteil</label><input type="number" id="matDiscount" step="1" min="0" max="100" value="${mat?.dealerDiscount != null ? mat.dealerDiscount : ''}" placeholder="auto"></div>
                        </div>
                        <label class="mat-vat-toggle">
                            <input type="checkbox" id="matVatIncluded" ${mat?.priceIncludesVat ? 'checked' : ''}>
                            <span><strong>Preis ist bereits der Endpreis – keine 20 % aufschlagen</strong>
                            <small>Standard: der Listenpreis wird für das Angebot mit 1,20 hochgerechnet. Für Artikel mit Festpreis diesen Haken setzen – dann erscheint im Angebot genau der eingetragene Betrag.</small></span>
                        </label>
                        <div class="form-group"><label>Einkaufspreis (€)</label><input type="number" id="matPurchasePrice" step="0.01" value="${mat?.purchasePrice || 0}">
                            <div id="matProfitBox" class="mat-profit"></div>
                        </div>
                        <div class="form-group"><label>Beschreibung (erscheint im Angebot)</label><textarea id="matDescription" rows="2">${escapeHtml(mat?.description || '')}</textarea></div>
                        <div class="form-group"><label>Produktbilder (aus Galerie, mehrere möglich)</label>
                            <input type="file" id="matImage" accept="image/*" multiple>
                            <div id="matImgPreview" class="mat-img-gallery"></div>
                        </div>
                        <div class="form-group"><label>Notizen</label><textarea id="matNotes" rows="2">${escapeHtml(mat?.notes || '')}</textarea></div>
                    `,
                    async (overlay) => {
                        const data = {
                            name: overlay.querySelector('#matName').value.trim(),
                            manufacturer: (() => { const v = overlay.querySelector('#matManufacturer').value.trim(); if (v && typeof learnValue === 'function') learnValue('matHersteller', v).catch(() => {}); return v; })(),
                            series: (() => { const v = overlay.querySelector('#matSeries').value.trim(); if (v && typeof learnValue === 'function') learnValue('matSerie', v).catch(() => {}); return v; })(),
                            articleNumber: overlay.querySelector('#matArticleNumber').value.trim(),
                            size: overlay.querySelector('#matSize').value.trim(),
                            stock: parseFloat(String(overlay.querySelector('#matStock').value).replace(',', '.')) || 0,
                            minStock: parseFloat(String(overlay.querySelector('#matMinStock').value).replace(',', '.')) || 0,
                            bundleLength: parseFloat(String(overlay.querySelector('#matBundle').value).replace(',', '.')) || 0,
                            markup: overlay.querySelector('#matMarkup')?.value.trim() === '' ? null : (parseFloat(String(overlay.querySelector('#matMarkup').value).replace(',', '.')) || 0),
                            openMeters: mat?.openMeters ?? 0,
                            category: (() => {
                                const sel = overlay.querySelector('#matCategorySel')?.value || '';
                                if (sel && sel !== '__neu__') return sel;
                                return overlay.querySelector('#matCategory').value.trim() || 'Zubehör';
                            })(),
                            bauart: overlay.querySelector('#matBauart')?.value || '',
                            unit: (() => { const pu = overlay.querySelector('#matPackUnit')?.value; return (pu && pu !== 'Stück') ? pu : (overlay.querySelector('#matUnit').value.trim() || 'Stk'); })(),
                            purchasePrice: parseFloat(overlay.querySelector('#matPurchasePrice').value) || 0,
                            sellingPrice: parseFloat(overlay.querySelector('#matSellingPrice').value) || 0,
                            // true = eingetragener Preis ist der Endpreis, kein USt-Aufschlag
                            priceIncludesVat: !!overlay.querySelector('#matVatIncluded')?.checked,
                            dealerDiscount: overlay.querySelector('#matDiscount').value.trim() === '' ? null : (parseFloat(overlay.querySelector('#matDiscount').value) || 0),
                            description: overlay.querySelector('#matDescription').value.trim(),
                            notes: overlay.querySelector('#matNotes').value.trim(),
                            images: images,
                            image: images[0] || '',
                        };
                        if (!data.name) { showToast('Artikelname ist erforderlich.', 'error'); return; }
                        if (!id && data.articleNumber) {
                            const existing = (await db.getAll('materials')).find(m =>
                                catalogText(m.manufacturer)===catalogText(data.manufacturer) &&
                                catalogArticle(m.articleNumber)===catalogArticle(data.articleNumber) &&
                                catalogText(m.unit||'Stk')===catalogText(data.unit||'Stk') &&
                                catalogPackLength(m)===catalogPackLength(data) &&
                                catalogText(matBauart(m))===catalogText(matBauart(data)));
                            if (existing) {
                                const go = await showConfirm(
                                    `Diesen Artikel gibt es bereits: <strong>${escapeHtml(catalogDescription(existing))}</strong>. Es wurde kein zweiter Eintrag angelegt.`,
                                    {title:'Artikel bereits vorhanden',okText:'Bestehenden öffnen',cancelText:'Weiter bearbeiten',danger:false});
                                if (go) { overlay.remove(); await this.openMaterialModal(existing.id,opts.skipNavigate ? {skipNavigate:true,onSaved:opts.onSaved} : {}); }
                                return;
                            }
                        }


                        // Sicherung gegen doppelte USt: Katalogpreise sind IMMER
                        // Listenpreis netto (ausser priceIncludesVat ist bewusst gesetzt).
                        // Haeufigster Fehler: der bereits im Angebot angezeigte Endpreis
                        // (netto x 1,20) wird aus Versehen zurueck in dieses Feld getippt.
                        // Erkennung: neuer Wert passt auf den Cent zum alten Wert x 1,20
                        // bzw. x 1/1,20 - dann nachfragen statt stillschweigend speichern.
                        if (mat && !data.priceIncludesVat && Number(mat.sellingPrice) > 0 && data.sellingPrice > 0) {
                            const alt = Number(mat.sellingPrice);
                            const neu = data.sellingPrice;
                            const wirktBrutto = Math.abs(neu - alt * 1.2) < 0.02;
                            if (wirktBrutto) {
                                const weiter = await showConfirm(
                                    `<strong>${formatCurrency(neu)}</strong> entspricht genau dem bisherigen Listenpreis <strong>${formatCurrency(alt)}</strong> × 1,20 – das sieht nach einem bereits inkl. USt. berechneten Endpreis aus, kein Netto-Listenpreis.<br><br>Wirklich als neuen Listenpreis NETTO speichern? Sonst würde die App später nochmals 20 % aufschlagen.`,
                                    { title: 'Preis prüfen', okText: `Ja, ${formatCurrency(neu)} ist netto`, cancelText: 'Abbrechen' });
                                if (!weiter) return;
                            }
                        }
                        let savedId = id;
                        // Ordnerwechsel betrifft nur den Materialstamm.
                        // Alte Angebotspositionen behalten ihre Kategorie und Steuerbasis.
                        if (id) {
                            data.id = id;
                            data.createdAt = mat.createdAt;
                            await db.put('materials', data);
                        } else {
                            savedId = await db.add('materials', data);
                        }
                        overlay.remove();
                        showToast(id ? 'Material aktualisiert.' : 'Material angelegt.', 'success');
                        if (typeof opts.onSaved === 'function') await opts.onSaved(savedId, data);
                        if (!opts.skipNavigate) this.navigate('materials');
                    }
                );
                // Galerie-Vorschau rendern (mit Löschen-Knopf je Bild)
                const renderGallery = () => {
                    const box = modal.querySelector('#matImgPreview');
                    if (!box) return;
                    box.innerHTML = images.map((src, i) =>
                        `<div class="mat-img-thumb"><img src="${src}"><button type="button" class="mat-img-del" data-i="${i}" title="Bild entfernen">×</button></div>`
                    ).join('');
                    box.querySelectorAll('.mat-img-del').forEach(btn => {
                        btn.addEventListener('click', () => {
                            images.splice(parseInt(btn.dataset.i), 1);
                            renderGallery();
                        });
                    });
                };
                renderGallery();
                // Händlerrabatt -> Einkaufspreis + Gewinn automatisch
                (async () => {
                    const discounts = await getDealerDiscounts();
                    const sellEl = modal.querySelector('#matSellingPrice');
                    const discEl = modal.querySelector('#matDiscount');
                    const purchEl = modal.querySelector('#matPurchasePrice');
                    const box = modal.querySelector('#matProfitBox');
                    const brandOf = () => (modal.querySelector('#matManufacturer')?.value || mat?.manufacturer || '').trim();
                    const effectiveDiscount = () => {
                        const manual = discEl.value.trim();
                        if (manual !== '') return parseFloat(manual) || 0;
                        const b = brandOf();
                        return discounts[b] != null ? discounts[b] : null; // null = kein Marken-Rabatt hinterlegt
                    };
                    const recalc = (fromDiscount) => {
                        const sell = parseFloat(sellEl.value) || 0;
                        const disc = effectiveDiscount();
                        // KEIN Auto-Eintrag mehr in das EK-Feld! Frueher wurde hier der
                        // aus dem Rabatt berechnete Wert hineingeschrieben. Beim Speichern
                        // wurde daraus ein FESTER Einkaufspreis, der ab dann jeden
                        // Haendlerrabatt ueberstimmt hat - genau die Ursache fuer
                        // 'Rabatt 0 %' und fehlende Rabatte in den Angeboten.
                        // Der berechnete EK wird nur noch angezeigt.
                        const purch = parseFloat(purchEl.value) || 0;
                        const profit = sell - purch;
                        const marginPct = sell > 0 ? (profit / sell * 100) : 0;
                        const hasIndividual = discEl.value.trim() !== '';
                        const b = brandOf();
                        const brandRate = discounts[b];
                        let discInfo;
                        if (hasIndividual) {
                            discInfo = `Individueller Rabatt ${parseFloat(discEl.value) || 0}%` + (brandRate != null ? ` <a href="#" id="matDiscReset" style="color:var(--accent);font-weight:600;">↺ auf Marke ${escapeHtml(b)} (${brandRate}%)</a>` : '');
                        } else if (disc != null) {
                            discInfo = `Rabatt ${disc}% (aus Marke ${escapeHtml(b)})`;
                        } else {
                            discInfo = 'kein Rabatt hinterlegt';
                        }
                        const ekAusRabatt = (sell > 0 && disc != null) ? sell * (1 - disc / 100) : null;
                        const ekCalc = ekAusRabatt != null
                            ? `<span style="color:var(--text-muted);font-size:11.5px;">${formatCurrency(sell)} − ${disc}% = <strong>EK ${formatCurrency(ekAusRabatt)}</strong></span>`
                              + (Number(purchEl.value) > 0 ? ` <a href="#" id="matEkClear" style="color:var(--accent);font-weight:600;font-size:11.5px;">↺ festen EK löschen</a>`
                                                          : ` <a href="#" id="matEkTake" style="color:var(--accent);font-weight:600;font-size:11.5px;">als festen EK übernehmen</a>`)
                            : '';
                        box.innerHTML = `<div class="mat-profit-in">
                            <span>${discInfo}</span>
                            <span class="mat-profit-val ${profit >= 0 ? 'pos' : 'neg'}">Gewinn: ${formatCurrency(profit)} (${marginPct.toFixed(0)}%)</span>
                        </div>${ekCalc ? `<div style="margin-top:3px;">${ekCalc}</div>` : ''}`;
                        // Reset-Link verdrahten
                        const resetLink = box.querySelector('#matDiscReset');
                        if (resetLink) resetLink.addEventListener('click', (e) => { e.preventDefault(); discEl.value = ''; recalc(true); });
                        box.querySelector('#matEkTake')?.addEventListener('click', (e) => {
                            e.preventDefault();
                            if (ekAusRabatt != null) { purchEl.value = ekAusRabatt.toFixed(2); recalc(false); }
                        });
                        box.querySelector('#matEkClear')?.addEventListener('click', (e) => {
                            e.preventDefault(); purchEl.value = ''; recalc(false);
                        });
                    };
                    // Beim Oeffnen nur anzeigen, nie vorbefuellen
                    recalc(false);
                    sellEl.addEventListener('input', () => recalc(false));
                    discEl.addEventListener('input', () => recalc(false));
                    purchEl.addEventListener('input', () => recalc(false));
                    modal.querySelector('#matManufacturer')?.addEventListener('input', () => recalc(false));

                    // ===== Rolle/Bund/Stange: EK/VK pro Meter live berechnen =====
                    // Kategorie: bei "+ neue Kategorie" das Textfeld einblenden
                    const catSel = modal.querySelector('#matCategorySel');
                    const catTxt = modal.querySelector('#matCategory');
                    if (catSel && catTxt) {
                        catSel.addEventListener('change', () => {
                            const neu = catSel.value === '__neu__';
                            catTxt.style.display = neu ? '' : 'none';
                            if (neu) { catTxt.value = ''; catTxt.focus(); }
                        });
                    }

                    const packEl = modal.querySelector('#matPackUnit');
                    const bundleEl = modal.querySelector('#matBundle');
                    const markupEl = modal.querySelector('#matMarkup');
                    const markupRow = modal.querySelector('#matMarkupRow');
                    const rollBox = modal.querySelector('#matRollCalc');
                    const recalcRoll = () => {
                        const isRoll = packEl && ['Rolle', 'Bund', 'Stange'].includes(packEl.value);
                        if (markupRow) markupRow.style.display = isRoll ? '' : 'none';
                        if (rollBox) rollBox.style.display = isRoll ? '' : 'none';
                        if (!isRoll || !rollBox) return;
                        const bl = parseFloat(String(bundleEl.value).replace(',', '.')) || 0;
                        const list = parseFloat(sellEl.value) || 0;      // Listenpreis pro Rolle
                        const disc = effectiveDiscount();                 // % Händlerrabatt
                        const ekRoll = disc != null ? list * (1 - disc / 100) : (parseFloat(purchEl.value) || 0);
                        const markup = parseFloat(String(markupEl.value).replace(',', '.')) || 0;
                        if (bl <= 0) { rollBox.innerHTML = '<div class="mat-roll-hint">Länge je Rolle/Bund/Stange eintragen, dann rechnet die App den Meterpreis.</div>'; return; }
                        const ekPerM = ekRoll / bl;
                        const vkPerM = markup > 0 ? ekPerM * (1 + markup / 100) : (list / bl);
                        const vkRoll = vkPerM * bl;
                        const unitWord = packEl.value;
                        rollBox.innerHTML = `
                            <div class="mat-roll-title">📏 Umrechnung pro Meter</div>
                            <div class="mat-roll-grid">
                                <span>Listenpreis / ${unitWord}</span><strong>${formatCurrency(list)}</strong>
                                <span>Einkauf / ${unitWord}${disc != null ? ` (−${disc}%)` : ''}</span><strong>${formatCurrency(ekRoll)}</strong>
                                <span>Einkauf / Meter</span><strong>${formatCurrency(ekPerM)}</strong>
                                <span>Verkauf / Meter${markup > 0 ? ` (+${markup}%)` : ''}</span><strong class="hl">${formatCurrency(vkPerM)}</strong>
                                <span>Verkauf / ${unitWord}</span><strong>${formatCurrency(vkRoll)}</strong>
                            </div>
                            <div class="mat-roll-hint">Im Angebot zahlt der Kunde <strong>${formatCurrency(vkPerM)}/m</strong> – die Rolle sieht er nie.</div>`;
                    };
                    packEl?.addEventListener('change', recalcRoll);
                    bundleEl?.addEventListener('input', recalcRoll);
                    markupEl?.addEventListener('input', recalcRoll);
                    sellEl.addEventListener('input', recalcRoll);
                    discEl.addEventListener('input', recalcRoll);
                    purchEl.addEventListener('input', recalcRoll);
                    recalcRoll();
                })();
                modal.querySelector('#matImage').addEventListener('change', async (e) => {
                    const files = Array.from(e.target.files || []);
                    if (!files.length) return;
                    for (const file of files) {
                        try {
                            const compressed = await compressImage(file, 600, 0.65);
                            images.push(compressed);
                        } catch (err) { showToast('Ein Bild konnte nicht verarbeitet werden.', 'error'); }
                    }
                    renderGallery();
                    e.target.value = ''; // erlaubt erneutes Wählen derselben Datei
                });
                if (opts.focusField) {
                    const focusEl = modal.querySelector('#' + opts.focusField);
                    if (focusEl) { focusEl.focus(); focusEl.select?.(); }
                }
            },

            viewImage(src) {
                if (!src) return;
                const ov = document.createElement('div');
                ov.className = 'img-viewer';
                ov.innerHTML = `<img src="${src}"><button class="img-viewer-close" title="Schließen">×</button>`;
                ov.addEventListener('click', () => ov.remove());
                document.body.appendChild(ov);
            },

            async deleteMaterial(id) {
                if (!await showConfirm('Material löschen?')) return;
                await db.delete('materials', id);
                showToast('Material gelöscht.', 'info');
                this.navigate('materials');
            },

            calendarShiftMonth(delta) {
                calendarViewDate = new Date(calendarViewDate.getFullYear(), calendarViewDate.getMonth() + delta, 1);
                renderCalendar();
            },

            calendarGoToday() {
                calendarViewDate = new Date();
                renderCalendar();
            },

            async openEventModal(id = null, prefillDate = null) {
                const ev = id ? await db.get('events', id) : null;
                const projects = await db.getAll('projects');
                const customers = await db.getAll('customers');
                const types = ['Besichtigung', 'Montage', 'Wartung', 'Sonstiges'];
                if (prefillDate) calendarViewDate = new Date(prefillDate);
                const modal = showModal(
                    id ? 'Termin bearbeiten' : 'Neuer Termin',
                    `
                        <div class="form-group"><label>Titel *</label><input type="text" id="evTitle" value="${escapeHtml(ev?.title || '')}" placeholder="z.B. Besichtigung Familie Huber"></div>
                        <div class="form-row">
                            <div class="form-group"><label>Datum *</label><input type="date" id="evDate" value="${ev?.date || prefillDate || toLocalDateString(new Date())}"></div>
                            <div class="form-group"><label>Uhrzeit</label><input type="time" id="evTime" value="${ev?.time || ''}"></div>
                        </div>
                        <div class="form-group"><label>Typ</label>
                            <select id="evType">${types.map(t => `<option value="${t}" ${ev?.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select>
                        </div>
                        <div class="form-group"><label>Projekt (optional)</label>
                            <select id="evProject">
                                <option value="">-- kein Projekt --</option>
                                ${projects.map(p => `<option value="${escapeHtml(String(p.id))}" ${ev?.projectId === p.id ? 'selected' : ''}>${escapeHtml(p.title)}</option>`).join('')}
                            </select>
                        </div>
                        <div class="form-group"><label>Kunde (optional)</label>
                            <select id="evCustomer">
                                <option value="">-- kein Kunde --</option>
                                ${customers.map(c => `<option value="${escapeHtml(String(c.id))}" ${ev?.customerId === c.id ? 'selected' : ''}>${escapeHtml(c.firstName)} ${escapeHtml(c.lastName)}</option>`).join('')}
                            </select>
                        </div>
                        <div class="form-group"><label>Notizen</label><textarea id="evNotes" rows="2">${escapeHtml(ev?.notes || '')}</textarea></div>
                    `,
                    async (overlay) => {
                        const data = {
                            title: overlay.querySelector('#evTitle').value.trim(),
                            date: overlay.querySelector('#evDate').value,
                            time: overlay.querySelector('#evTime').value,
                            type: overlay.querySelector('#evType').value,
                            projectId: parseId(overlay.querySelector('#evProject').value),
                            customerId: parseId(overlay.querySelector('#evCustomer').value),
                            notes: overlay.querySelector('#evNotes').value.trim(),
                        };
                        if (!data.title || !data.date) {
                            showToast('Titel und Datum sind Pflichtfelder.', 'error');
                            return;
                        }
                        if (id) {
                            data.id = id;
                            data.createdAt = ev.createdAt;
                            await db.put('events', data);
                        } else {
                            await db.add('events', data);
                        }
                        overlay.remove();
                        showToast(id ? 'Termin aktualisiert.' : 'Termin angelegt.', 'success');
                        this.navigate('calendar');
                    }
                );
            },

            async deleteEvent(id) {
                if (!await showConfirm('Termin wirklich löschen?')) return;
                await db.delete('events', id);
                showToast('Termin gelöscht.', 'info');
                this.navigate('calendar');
            },

      async createOffer(projectId) {
    const project = await db.getProjectWithDetails(projectId);
    if (!project) { showToast('Projekt nicht gefunden.', 'error'); return; }
    const customer = project.customerId ? await db.get('customers', project.customerId) : null;
    if (!customer) { showToast('Kein Kunde zugewiesen.', 'error'); return; }

    const materials = await db.getAll('materials');
    const dealerDiscounts = await getDealerDiscounts();
    const cooling = calculateCoolingCapacity(project.rooms || []);
    const manufacturers = [...new Set(materials.map(m => m.manufacturer).filter(Boolean))];
    const defaults = await loadOfferDefaults();

    let selected = [];
    let activeFilter = 'Alle';

    // --- Räume für das Angebot: standardmäßig ALLE aktiv ---
    const offerRooms = (project.rooms || []).map(r => String(r.id));
    let activeRooms = new Set([...offerRooms, '__none__']);   // '__none__' = Positionen ohne Raum

    // --- Projekt-Materialien als Angebotspositionen (aktuelle Preise) ---
    async function buildPositionsFromProject() {
        const pms = (await db.getByIndex('projectMaterials', 'projectId', projectId)) || [];
        const freshMats = await db.getAll('materials');   // immer AKTUELLE Katalogpreise ziehen
        const rooms = project.rooms || [];
        const roomName = (rid) => rooms.find(r => String(r.id) === String(rid))?.name || '';
        // Gleiches Material + Einheit + Preis über Räume hinweg zusammenfassen,
        // Räume in der Bemerkung sammeln
        const agg = new Map();
        for (const x of pms) {
            // Nur Positionen aus den ausgewählten Räumen übernehmen
            const rkey = x.roomId != null && offerRooms.includes(String(x.roomId)) ? String(x.roomId) : '__none__';
            if (!activeRooms.has(rkey)) continue;
            const mat = freshMats.find(m => String(m.id) === String(x.materialId));
            const unit = x.unit || mat?.unit || 'Stk';
            const price = (x.price !== undefined && x.price !== null) ? Number(x.price) : matUnitPrice(mat, unit);
            const key = `${String(x.materialId)}|${unit}|${price}`;
            if (!agg.has(key)) agg.set(key, {
                materialId: mat?.id, name: mat?.name || x.name || 'Material',
                unit, price, quantity: 0, manufacturer: mat?.manufacturer || '',
                articleNumber: mat?.articleNumber || '', category: mat?.category || '',
                size: x.size || mat?.size || '', rooms: new Set()
            });
            const a = agg.get(key);
            a.quantity += Number(x.quantity) || 0;
            const rn = roomName(x.roomId); if (rn) a.rooms.add(rn);
        }
        return [...agg.values()].map(a => ({
            materialId: a.materialId, name: a.name, unit: a.unit, price: a.price,
            // price kommt aus matUnitPrice()/gespeichertem Positionspreis - das ist
            // IMMER der Endpreis inkl. 20 %. Ohne dieses Flag wurde der Betrag beim
            // Summieren nochmals mit USt beaufschlagt (doppelte Steuer).
            priceIncludesVat: true,
            quantity: Math.round(a.quantity * 100) / 100 || 1,
            manufacturer: a.manufacturer, articleNumber: a.articleNumber, category: a.category,
            description: (a.size ? a.size + (a.rooms.size ? ' · ' : '') : '') + [...a.rooms].join(', '),
            image: ''
        }));
    }

    let offerSettings = {
        offerNumber: defaults.autoNumber ? await getNextAutoNumber() : '',
        autoNumber: defaults.autoNumber,
        offerDate: toLocalDateString(new Date()),
        validUntilEnabled: defaults.validUntilEnabled,
        validUntil: toLocalDateString(new Date(Date.now() + defaults.defaultValidDays * 86400000)),
        vatEnabled: defaults.vatEnabled,
        vatRate: defaults.defaultVatRate,
        discountEnabled: defaults.defaultDiscount > 0,
        discountRate: defaults.defaultDiscount,
        discountScope: 'material',   // 'material' = gesamtes Material | 'geraete' = nur Klimageräte
    };

    const siteAddress = project.siteAddress || `${customer.street || ''} ${customer.houseNumber || ''}, ${customer.zip || ''} ${customer.city || ''}`.trim();

    const modal = showModal(
        'Angebot erstellen',
        `
        <div style="background:var(--bg-tertiary);border-radius:var(--radius-md);padding:16px;margin-bottom:18px;">
            <div style="font-weight:700;margin-bottom:12px;color:var(--text-primary);">📋 Kopfdaten</div>
            <div class="form-row">
                <div class="form-group">
                    <label>Angebotsnummer</label>
                    <div style="display:flex;gap:8px;align-items:center;">
                        <input type="text" id="offerNumberInput" value="${escapeHtml(offerSettings.offerNumber)}" style="flex:1;">
                        <label style="display:flex;align-items:center;gap:4px;font-size:12px;white-space:nowrap;">
                            <input type="checkbox" id="offerAutoNumber" ${offerSettings.autoNumber ? 'checked' : ''}> Auto
                        </label>
                    </div>
                </div>
                <div class="form-group">
                    <label>Angebotsdatum</label>
                    <input type="date" id="offerDateInput" value="${offerSettings.offerDate}">
                </div>
            </div>
            <div class="form-row">
                <div class="form-group">
                    <label style="display:flex;align-items:center;gap:6px;">
                        <input type="checkbox" id="offerValidUntilToggle" ${offerSettings.validUntilEnabled ? 'checked' : ''}> Gültig bis anzeigen
                    </label>
                    <input type="date" id="offerValidUntilInput" value="${offerSettings.validUntil}" ${offerSettings.validUntilEnabled ? '' : 'disabled'}>
                </div>
                <div class="form-group">
                    <label style="display:flex;align-items:center;gap:6px;">
                        <input type="checkbox" id="offerVatToggle" ${offerSettings.vatEnabled ? 'checked' : ''}> Mehrwertsteuer berechnen
                    </label>
                    <select id="offerVatRate" ${offerSettings.vatEnabled ? '' : 'disabled'}>
                        <option value="0.20" ${offerSettings.vatRate === 0.20 ? 'selected' : ''}>20 % (Standard)</option>
                        <option value="0.10" ${offerSettings.vatRate === 0.10 ? 'selected' : ''}>10 % (ermäßigt)</option>
                        <option value="0.13" ${offerSettings.vatRate === 0.13 ? 'selected' : ''}>13 % (ermäßigt)</option>
                        <option value="0" ${offerSettings.vatRate === 0 ? 'selected' : ''}>0 % (steuerfrei)</option>
                        <option value="custom" ${![0.20,0.10,0.13,0].includes(offerSettings.vatRate) ? 'selected' : ''}>Benutzerdefiniert...</option>
                    </select>
                    <input type="number" id="offerVatCustom" placeholder="z.B. 19" step="0.1" min="0" max="100" style="margin-top:6px;display:${![0.20,0.10,0.13,0].includes(offerSettings.vatRate) ? 'block' : 'none'};" value="${offerSettings.vatRate !== 0.20 && offerSettings.vatRate !== 0.10 && offerSettings.vatRate !== 0.13 && offerSettings.vatRate !== 0 ? (offerSettings.vatRate*100) : ''}">
                </div>
            </div>
            <div class="form-group">
                <label style="display:flex;align-items:center;gap:6px;">
                    <input type="checkbox" id="offerDiscountToggle" ${offerSettings.discountEnabled ? 'checked' : ''}> Rabatt
                </label>
                <input type="number" id="offerDiscountRate" value="${Math.min(100, Math.max(0, offerSettings.discountRate))}" step="0.5" min="0" max="100" ${offerSettings.discountEnabled ? '' : 'disabled'}>
                <select id="offerDiscountScope" style="margin-top:6px;" ${offerSettings.discountEnabled ? '' : 'disabled'}>
                    <option value="material" ${offerSettings.discountScope !== 'geraete' ? 'selected' : ''}>Auf Material und Geräte</option>
                    <option value="geraete" ${offerSettings.discountScope === 'geraete' ? 'selected' : ''}>Nur auf die Klimageräte</option>
                    <option value="alles" ${offerSettings.discountScope === 'alles' ? 'selected' : ''}>Auf das gesamte Angebot (auch Arbeitsleistung)</option>
                </select>
            </div>
        </div>

        <div class="form-row">
            <div class="form-group"><label>Ansprechpartner</label><input type="text" id="offerContact" value="${escapeHtml(customer.firstName + ' ' + customer.lastName)}"></div>
            <div class="form-group"><label>Telefon</label><input type="text" id="offerPhone" value="${escapeHtml(customer.phone || '')}"></div>
        </div>
        <div class="form-row">
            <div class="form-group"><label>E-Mail</label><input type="email" id="offerEmail" value="${escapeHtml(customer.email || '')}"></div>
        </div>
        <div class="form-group"><label>Baustellenadresse</label><input type="text" id="offerSiteAddress" value="${escapeHtml(siteAddress)}"></div>

        <div class="offer-builder">
            <div>
                <label style="font-size:13px;font-weight:600;color:var(--text-secondary);">Material suchen</label>
                <div class="offer-search-wrap">
                    <span class="search-ic">🔍</span>
                    <input type="text" id="offerMatSearch" placeholder="z.B. Mitsu, Kupferrohr, Klima...">
                    <div class="autocomplete-list" id="offerAutocomplete"></div>
                </div>
                <div class="filter-chips" id="offerFilterChips">
                    <div class="chip active" data-filter="Alle">Alle</div>
                    ${manufacturers.map(m => `<div class="chip" data-filter="${escapeHtml(m)}">${escapeHtml(m)}</div>`).join('')}
                    <div class="chip" data-filter="cat:Zubehör">Zubehör</div>
                    <div class="chip" data-filter="cat:Arbeitszeit">Arbeitszeit</div>
                </div>
                <div id="offerQuickResults" class="table-container" style="max-height:220px;overflow-y:auto;">
                    <table><tbody id="offerQuickResultsBody"></tbody></table>
                </div>
            </div>
            <div>
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                    <label style="font-size:13px;font-weight:600;color:var(--text-secondary);">Ausgewählte Positionen</label>
                    <button type="button" class="btn btn-sm btn-outline" id="offerReloadProject" title="Alle Projekt-Materialien mit aktuellen Preisen laden">↻ Projekt-Material</button>
                </div>
                <div class="offer-rooms" id="offerRoomPicker"></div>
                <div class="offer-pos-list" id="offerPosList"></div>
                <div class="offer-summary-box" id="offerSummaryBox"></div>
                <div class="offer-calc-box" id="offerCalcBox"></div>
            </div>
        </div>
        `,
        async (overlay) => {
            if (selected.length === 0) { showToast('Bitte mindestens eine Position wählen.', 'error'); return; }

            const autoNumber = overlay.querySelector('#offerAutoNumber').checked;
            const offerNumber = overlay.querySelector('#offerNumberInput').value.trim();

            if (!offerNumber) {
                showToast('Bitte eine Angebotsnummer eingeben.', 'error');
                return;
            }

            if (!(await isOfferNumberUnique(offerNumber))) {
                showToast('Diese Angebotsnummer existiert bereits!', 'error');
                return;
            }

            const offerDate = overlay.querySelector('#offerDateInput').value;
            const validUntilEnabled = overlay.querySelector('#offerValidUntilToggle').checked;
            const validUntil = overlay.querySelector('#offerValidUntilInput').value;
            const vatEnabled = overlay.querySelector('#offerVatToggle').checked;

            let vatRate = parseFloat(overlay.querySelector('#offerVatRate').value);
            if (overlay.querySelector('#offerVatRate').value === 'custom') {
                vatRate = (parseFloat(overlay.querySelector('#offerVatCustom').value) || 0) / 100;
            }

            const discountEnabled = overlay.querySelector('#offerDiscountToggle').checked;
            // Eingabe ist PROZENT (0-100) - hart begrenzen, damit keine 3000 % entstehen
            const discountRate = discountEnabled ? Math.min(100, Math.max(0, parseFloat(overlay.querySelector('#offerDiscountRate').value) || 0)) : 0;

            await saveOfferDefault('autoNumber', autoNumber);
            await saveOfferDefault('vatEnabled', vatEnabled);
            await saveOfferDefault('vatRate', vatRate);
            await saveOfferDefault('validUntilEnabled', validUntilEnabled);
            await saveOfferDefault('defaultDiscount', discountRate);

            const calc = computeOfferTotals();

            const offerData = {
                projectId,
                customerId: project.customerId,
                offerNumber,
                offerDate,
                validUntilEnabled,
                validUntil: validUntilEnabled ? validUntil : null,
                vatEnabled,
                vatRate,
                discountEnabled,
                discountRate: discountRate / 100,   // am Datensatz IMMER als Bruch (0,30 = 30 %)
                discountScope: normDiscountScope(offerSettings.discountScope),
                contactPerson: overlay.querySelector('#offerContact').value.trim(),
                contactPhone: overlay.querySelector('#offerPhone').value.trim(),
                contactEmail: overlay.querySelector('#offerEmail').value.trim(),
                siteAddress: overlay.querySelector('#offerSiteAddress').value.trim(),
                positions: selected.map(s => ({ ...s })),
                subtotal: calc.subtotal,
                discountAmount: calc.discountAmount,
                netAfterDiscount: calc.netAfterDiscount,
                vatAmount: calc.vatAmount,
                totalPrice: calc.total,
                coolingRecommendation: cooling.recommendation,
                coolingDetails: cooling.details,
                status: 'Angebot offen',
                createdAt: new Date().toISOString(),
            };

            await this.saveOfferDraft(offerData);
            project.status = 'Angebot offen';
            await db.put('projects', project);

            overlay.remove();
            showToast('Angebot erstellt.', 'success');
            this.navigate('offers');
        },
        null,
        { wide: true }
    );

    // MwSt-Rate pro Position:
    // Klimageräte (Kategorie Klimaanlagen/Klimageräte/Innengeräte/Außengeräte)
    // → immer 20% MwSt, unabhängig vom Angebots-Toggle.
    // Alles andere → MwSt-Rate aus dem Angebot-Toggle (0 wenn deaktiviert).
    function vatForPos(it) {
        // Zentrale Regel (wie in recomputeOffer): Material/Geraete immer 20 %,
        // nur Arbeitsleistung folgt dem MwSt-Schalter des Angebots.
        if (typeof posVatRate === 'function') {
            return posVatRate(it, { vatEnabled: offerSettings.vatEnabled, vatRate: offerSettings.vatRate });
        }
        if (typeof isLaborPos === 'function' && !isLaborPos(it)) return 0.20;
        return offerSettings.vatEnabled ? (Number(offerSettings.vatRate) || 0) : 0;
    }

    function computeOfferTotals() {
        // EINZIGE Berechnungsstelle: dieselbe recomputeOffer()-Funktion wie
        // Angebotsliste, Gewinn-Diagnose und PDF. Respektiert priceIncludesVat pro
        // Position korrekt (zieht USt aus einem Bruttopreis heraus statt sie
        // nochmals aufzuschlagen) und schlaegt daher keine doppelte USt mehr auf.
        const tempOffer = {
            positions: selected,
            vatEnabled: offerSettings.vatEnabled,
            vatRate: offerSettings.vatEnabled ? (Number(offerSettings.vatRate) || 0) : 0,
            discountEnabled: offerSettings.discountEnabled,
            discountRate: offerSettings.discountRate,
            discountScope: offerSettings.discountScope,
            agreedPrice: null
        };
        const R = recomputeOffer(tempOffer);
        return {
            grossSubtotal: R.gross, subtotal: R.net, posDiscountAmount: R.posDiscount,
            discountRate: R.rate, globalDiscountAmount: R.globalDiscount, discountAmount: R.globalDiscount,
            netAfterDiscount: R.netAfter, vatAmount: R.vatAmount, total: R.total
        };
    }

    function updateSettingsFromUI() {
        const autoNumCheckbox = modal.querySelector('#offerAutoNumber');
        const numInput = modal.querySelector('#offerNumberInput');
        const validUntilToggle = modal.querySelector('#offerValidUntilToggle');
        const validUntilInput = modal.querySelector('#offerValidUntilInput');
        const vatToggle = modal.querySelector('#offerVatToggle');
        const vatSelect = modal.querySelector('#offerVatRate');
        const vatCustom = modal.querySelector('#offerVatCustom');
        const discountToggle = modal.querySelector('#offerDiscountToggle');
        const discountInput = modal.querySelector('#offerDiscountRate');

        offerSettings.autoNumber = autoNumCheckbox.checked;
        offerSettings.offerNumber = numInput.value.trim();
        offerSettings.offerDate = modal.querySelector('#offerDateInput').value;
        offerSettings.validUntilEnabled = validUntilToggle.checked;
        offerSettings.validUntil = validUntilInput.value;
        offerSettings.vatEnabled = vatToggle.checked;

        if (vatSelect.value === 'custom') {
            offerSettings.vatRate = (parseFloat(vatCustom.value) || 0) / 100;
        } else {
            offerSettings.vatRate = parseFloat(vatSelect.value);
        }

        offerSettings.discountEnabled = discountToggle.checked;
        offerSettings.discountRate = discountToggle.checked ? (parseFloat(discountInput.value) || 0) : 0;
        const scopeSel = modal.querySelector('#offerDiscountScope');
        if (scopeSel) {
            scopeSel.disabled = !discountToggle.checked;
            offerSettings.discountScope = normDiscountScope(scopeSel.value);
        }
    }

    modal.querySelector('#offerAutoNumber').addEventListener('change', async function() {
        updateSettingsFromUI();
        if (this.checked) {
            const newNum = await getNextAutoNumber();
            modal.querySelector('#offerNumberInput').value = newNum;
            offerSettings.offerNumber = newNum;
        }
        renderSummary();
    });

    modal.querySelector('#offerNumberInput').addEventListener('input', function() {
        updateSettingsFromUI();
        renderSummary();
    });

    modal.querySelector('#offerDateInput').addEventListener('change', function() {
        updateSettingsFromUI();
        renderSummary();
    });

    modal.querySelector('#offerValidUntilToggle').addEventListener('change', function() {
        updateSettingsFromUI();
        modal.querySelector('#offerValidUntilInput').disabled = !this.checked;
        renderSummary();
    });

    modal.querySelector('#offerValidUntilInput').addEventListener('change', function() {
        updateSettingsFromUI();
        renderSummary();
    });

    modal.querySelector('#offerVatToggle').addEventListener('change', function() {
        updateSettingsFromUI();
        modal.querySelector('#offerVatRate').disabled = !this.checked;
        modal.querySelector('#offerVatCustom').disabled = !this.checked;
        renderSummary();
    });

    modal.querySelector('#offerVatRate').addEventListener('change', function() {
        const customInput = modal.querySelector('#offerVatCustom');
        if (this.value === 'custom') {
            customInput.style.display = 'block';
            customInput.disabled = false;
        } else {
            customInput.style.display = 'none';
            customInput.disabled = true;
        }
        updateSettingsFromUI();
        renderSummary();
    });

    modal.querySelector('#offerVatCustom').addEventListener('input', function() {
        updateSettingsFromUI();
        renderSummary();
    });

    modal.querySelector('#offerDiscountToggle').addEventListener('change', function() {
        updateSettingsFromUI();
        modal.querySelector('#offerDiscountRate').disabled = !this.checked;
        renderSummary();
    });

    modal.querySelector('#offerDiscountRate').addEventListener('input', function() {
        updateSettingsFromUI();
        renderSummary();
    });

    modal.querySelector('#offerDiscountScope').addEventListener('change', function() {
        updateSettingsFromUI();
        renderSummary();
    });

    function renderPosList() {
        const list = modal.querySelector('#offerPosList');
        list.innerHTML = selected.map((s, idx) => {
            const lineNet = s.price * s.quantity;
            const disc = Number(s.discount) || 0;
            const lineAfter = lineNet * (1 - disc / 100);
            return `
            <div class="offer-pos-item">
                <div>
                    <div class="pos-name">${escapeHtml(s.name)}</div>
                    <div class="pos-meta">${escapeHtml(s.manufacturer || '')} ${s.articleNumber ? '· ' + escapeHtml(s.articleNumber) : ''}</div>
                </div>
                <div class="offer-pos-price"><input type="number" min="0" step="0.01" value="${s.price}" data-price="${idx}" class="offer-price-input" title="Verkaufspreis je Einheit">€</div>
                <input type="number" min="1" value="${s.quantity}" data-idx="${idx}" class="offer-qty-input" title="Menge">
                <div class="offer-pos-disc"><input type="number" min="0" max="100" step="1" value="${disc || ''}" placeholder="0" data-disc="${idx}" class="offer-disc-input" title="Rabatt auf diese Position in %"><span>%</span></div>
                <div style="text-align:right;font-weight:600;">${formatCurrency(lineAfter)}${disc > 0 ? `<div style="font-size:10px;color:var(--text-muted);text-decoration:line-through;">${formatCurrency(lineNet)}</div>` : ''}</div>
                <button class="btn btn-sm btn-danger" data-remove="${idx}" style="padding:4px 8px;">✕</button>
            </div>
        `;
        }).join('') || '<div style="color:var(--text-muted);font-size:13px;padding:12px;text-align:center;">Noch keine Positionen ausgewählt.</div>';

        list.querySelectorAll('.offer-disc-input').forEach(inp => {
            inp.addEventListener('input', (e) => {
                const idx = parseInt(e.target.dataset.disc);
                let v = parseFloat(e.target.value);
                if (isNaN(v) || v < 0) v = 0; if (v > 100) v = 100;
                selected[idx].discount = v;
                updateSettingsFromUI();
                renderSummary();
                // Zeilensumme live aktualisieren ohne Neuaufbau (Fokus behalten)
                const cell = e.target.closest('.offer-pos-item').querySelector('div[style*="text-align:right"]');
                const lineNet = selected[idx].price * selected[idx].quantity;
                const lineAfter = lineNet * (1 - v / 100);
                if (cell) cell.innerHTML = `${formatCurrency(lineAfter)}${v > 0 ? `<div style="font-size:10px;color:var(--text-muted);text-decoration:line-through;">${formatCurrency(lineNet)}</div>` : ''}`;
            });
        });

        list.querySelectorAll('.offer-price-input').forEach(inp => {
            // live: Preis der Position aktualisieren
            inp.addEventListener('input', (e) => {
                const idx = parseInt(e.target.dataset.price);
                selected[idx].price = parseFloat(e.target.value) || 0;
                updateSettingsFromUI();
                renderSummary();
                const cell = e.target.closest('.offer-pos-item').querySelector('div[style*="text-align:right"]');
                const d = Number(selected[idx].discount) || 0;
                const lineNet = selected[idx].price * selected[idx].quantity;
                const lineAfter = lineNet * (1 - d / 100);
                if (cell) cell.innerHTML = `${formatCurrency(lineAfter)}${d > 0 ? `<div style="font-size:10px;color:var(--text-muted);text-decoration:line-through;">${formatCurrency(lineNet)}</div>` : ''}`;
            });
            // beim Verlassen: fragen, ob dauerhaft in die Materialdatenbank
            inp.addEventListener('change', async (e) => {
                const idx = parseInt(e.target.dataset.price);
                const pos = selected[idx];
                const newPriceBrutto = parseFloat(e.target.value) || 0;   // Feld zeigt den Endpreis (brutto)
                if (!pos.materialId) return;   // freie Position ohne Material – nichts zu speichern
                const m = materials.find(mm => String(mm.id) === String(pos.materialId));
                if (!m) return;
                const oldPrice = matNetto(m);
                // WICHTIG: materials.sellingPrice ist IMMER netto. Das Eingabefeld zeigt aber
                // den Endpreis (brutto, priceIncludesVat) - ohne diese Umrechnung wurde der
                // Bruttowert direkt ins Netto-Feld geschrieben und bei jeder erneuten
                // Speicherung nochmals mit 1,20 aufgeschlagen (Ursache der wiederholt
                // gemeldeten verdoppelten Katalogpreise).
                // vatForPos() ist im selben Bereich weiter oben definiert (Material/
                // Geraete immer 20%, nur Arbeit folgt dem Angebots-Toggle) - keine
                // eigene, moeglicherweise abweichende Berechnung hier daneben.
                const rate = vatForPos(pos);
                const newPrice = pos.priceIncludesVat ? Math.round((newPriceBrutto / (1 + rate)) * 100) / 100 : newPriceBrutto;
                if (Math.abs(newPrice - oldPrice) < 0.005) return;   // keine echte Änderung
                // Geraete-Listenpreise kommen aus der Herstellerpreisliste und werden ueber
                // den Haendlerrabatt gerechnet - ein einzelnes Angebot darf sie nicht
                // dauerhaft verstellen (gleiche Regel wie in der Stuecklisten-Vorschau).
                const istGeraet = /gerät|geraet|klima/i.test(pos.category || m.category || '');
                if (istGeraet) {
                    showToast(`Preisänderung gilt nur für dieses Angebot – der Listenpreis von „${m.name}" bleibt geschützt.`, 'info');
                    return;
                }
                const choice = await showPriceSaveDialog(m.name, oldPrice, newPriceBrutto);
                if (choice === 'permanent') {
                    m.sellingPrice = newPrice;
                    await db.put('materials', { ...m, sellingPrice: newPrice, priceIncludesVat: false });
                    showToast(`Preis für „${m.name}" dauerhaft gespeichert (netto ${formatCurrency(newPrice)}).`, 'success');
                }
                // bei 'once' bleibt der Preis nur in diesem Angebot (schon in selected gesetzt)
                // bei 'cancel' zurücksetzen
                if (choice === 'cancel') {
                    pos.price = oldPrice;
                    renderPosList();
                    updateSettingsFromUI();
                    renderSummary();
                }
            });
        });

        list.querySelectorAll('.offer-qty-input').forEach(inp => {
            inp.addEventListener('input', (e) => {
                const idx = parseInt(e.target.dataset.idx);
                selected[idx].quantity = parseInt(e.target.value) || 1;
                renderPosList();
                updateSettingsFromUI();
                renderSummary();
            });
        });
        list.querySelectorAll('[data-remove]').forEach(btn => {
            btn.addEventListener('click', () => {
                selected.splice(parseInt(btn.dataset.remove), 1);
                renderPosList();
                updateSettingsFromUI();
                renderSummary();
            });
        });
    }

    function renderSummary() {
        updateSettingsFromUI();
        // EINE Quelle: alle angezeigten Zeilen kommen aus recomputeOffer(). Frueher
        // wurden Rabatt und USt. hier pro Position nachgerechnet (auch auf Arbeit,
        // und Material ausser Klima ohne USt.-Zeile) - dadurch ergaben die sichtbaren
        // Zeilen nicht die Endsumme.
        const tempOffer = {
            positions: selected,
            vatEnabled: offerSettings.vatEnabled,
            vatRate: offerSettings.vatEnabled ? (Number(offerSettings.vatRate) || 0) : 0,
            discountEnabled: offerSettings.discountEnabled,
            discountRate: offerSettings.discountRate,
            discountScope: offerSettings.discountScope,
            agreedPrice: null
        };
        const R = recomputeOffer(tempOffer);
        const row = (label, val, cls = '') => `<div class="offer-summary-row ${cls}"><span>${label}</span><span>${val}</span></div>`;
        let html = '';

        // Summenblock genau wie im Angebot/PDF:
        //   Zwischensumme - Rabatt + Arbeitsleistung = Gesamtbetrag
        //   (bei Rabatt auf das gesamte Angebot steht die Arbeit VOR dem Rabatt)
        const hatRabatt = R.discountEnabled && R.grossDiscount > 0.005;
        if (hatRabatt && R.discountScope === 'alles') {
            html += row('Material und Geräte', formatCurrency(R.grossMaterial));
            if (R.grossLabor > 0.005) html += row('+ Arbeitsleistung Montage', formatCurrency(R.grossLabor));
            html += row('Zwischensumme', formatCurrency(R.grossMaterial + R.grossLabor));
            html += row(`− ${discountLabel(R)}`, `- ${formatCurrency(R.grossDiscount)}`, 'discount');
        } else {
            html += row('Zwischensumme Material und Geräte', formatCurrency(R.grossMaterial));
            if (hatRabatt) {
                if (R.discountScope === 'geraete') {
                    html += row('davon Klimageräte', formatCurrency(R.grossDevices), 'sm muted');
                }
                html += row(`− ${discountLabel(R)}`, `- ${formatCurrency(R.grossDiscount)}`, 'discount');
                if (R.discountScope === 'geraete' && R.grossDevices < 0.005) {
                    html += `<div class="calc-warn">⚠️ Es ist kein Klimagerät im Angebot – der Rabatt wirkt auf nichts.</div>`;
                }
            }
            if (R.grossLabor > 0.005) html += row('+ Arbeitsleistung Montage', formatCurrency(R.grossLabor));
        }
        html += row('Gesamtbetrag', formatCurrency(R.total), 'total');

        modal.querySelector('#offerSummaryBox').innerHTML = html;
        renderInternalCalc();
    }
    // Ist eine Position Arbeitszeit/Anfahrt (zählt zu Arbeitskosten, nicht Material)?
    function isLabor(it) {
        const c = (it.category || '').toLowerCase();
        const n = (it.name || '').toLowerCase();
        return c.includes('arbeit') || c.includes('anfahrt') || c.includes('montage') || n.includes('arbeitsleistung') || n.includes('montage') || n.includes('anfahrt');
    }

    // Einkaufspreis je VERKAUFTER Einheit für eine Position – nutzt die zentrale
    // Logik (individueller Rabatt → Markenrabatt → fester EK, inkl. Rolle/Bund/
    // Stange -> Meter-Umrechnung). Vorher wurde hier bei Rollenware der EK der
    // GANZEN Rolle mit der Meter-Menge multipliziert -> massiv negativer Gewinn
    // in der Live-Kalkulation beim Angebot-Erstellen, obwohl die Angebotsliste
    // (offerProfit) bereits korrekt rechnete. Jetzt dieselbe zentrale Funktion.
    function purchaseUnitFor(it) {
        const m = materials.find(mm => String(mm.id) === String(it.materialId));
        if (m) {
            const r = window.ekPerSalesUnit(m, dealerDiscounts);
            if (r.known && r.ek > 0) return r.ek;
        }
        // Fallback: Markenrabatt direkt auf den Positionspreis (kein Material verknüpft)
        const brand = (it.manufacturer || m?.manufacturer || '').trim();
        const disc = dealerDiscounts && brand ? Number(dealerDiscounts[brand]) : 0;
        if (disc > 0) {
            const rate = disc > 1 ? disc / 100 : disc;
            return (Number(it.price) || 0) * (1 - rate);
        }
        return 0;
    }

    // Interne Kalkulation – NUR für dich, kommt nie ins PDF/Angebot.
    function renderInternalCalc() {
        const box = modal.querySelector('#offerCalcBox');
        if (!box) return;
        let materialEK = 0, materialVK = 0, laborVK = 0, unknownEK = 0;
        const warnRows = [];
        selected.forEach(it => {
            const qty = Number(it.quantity) || 0;
            // NETTO-Verkauf gegen Netto-EK (nie Brutto gegen Netto): ein Endpreis inkl.
            // USt. wird mit dem Satz der Position herausgerechnet.
            const _unitPr = Number(it.price) || 0;
            const _unitNet = it.priceIncludesVat ? _unitPr / (1 + vatForPos(it)) : _unitPr;
            const vkLine = _unitNet * qty * (1 - (Number(it.discount) || 0) / 100);
            if (isLabor(it)) { laborVK += vkLine; return; }
            materialVK += vkLine;
            const ekUnit = purchaseUnitFor(it);
            if (ekUnit > 0) {
                const ekLine = ekUnit * qty;
                materialEK += ekLine;
                const profit = vkLine - ekLine;
                const margin = vkLine > 0 ? (profit / vkLine) * 100 : 0;
                if (vkLine < ekLine) warnRows.push(`⚠️ <strong>${escapeHtml(it.name)}</strong> wird UNTER Einkauf verkauft (${formatCurrency(vkLine)} < ${formatCurrency(ekLine)})`);
                else if (margin < 10) warnRows.push(`⚠️ <strong>${escapeHtml(it.name)}</strong>: nur ${margin.toFixed(1)}% Marge`);
            } else {
                unknownEK += vkLine;
            }
        });
        const totalVK = materialVK + laborVK;
        const materialProfit = materialVK - materialEK;
        // Gesamtrabatt aus der zentralen Berechnung - beruecksichtigt den Bezug
        // (gesamtes Material oder nur Klimageraete); Arbeit wird nie rabattiert.
        const _Rc = computeOfferTotals();
        const globalDiscRate = _Rc.discountRate || 0;
        const discAmountNet = _Rc.globalDiscountAmount || 0;
        const totalVKAfterDiscount = totalVK - discAmountNet;
        const totalProfit = totalVKAfterDiscount - materialEK; // Arbeit = reiner Ertrag (kein EK)
        const margin = totalVKAfterDiscount > 0 ? (totalProfit / totalVKAfterDiscount) * 100 : 0;
        const row = (label, val, cls = '') => `<div class="calc-row ${cls}"><span>${label}</span><span>${val}</span></div>`;
        let html = `<div class="calc-head">🔒 Interne Kalkulation <span>nur für dich – nicht im Angebot/PDF</span></div>`;
        html += row('Materialkosten (EK)', formatCurrency(materialEK));
        html += row('Materialverkauf (VK)', formatCurrency(materialVK));
        html += row('Materialgewinn', formatCurrency(materialProfit), materialProfit < 0 ? 'neg' : 'pos');
        if (discAmountNet > 0.005) html += row(`${{geraete:'Rabatt nur auf Klimageräte', alles:'Rabatt auf gesamtes Angebot'}[offerSettings.discountScope] || 'Rabatt auf Material und Geräte'} (${(globalDiscRate * 100).toFixed(1)}%)`, '- ' + formatCurrency(discAmountNet));
        html += row('Arbeitskosten (VK)', formatCurrency(laborVK));
        html += row('Reingewinn gesamt', formatCurrency(totalProfit), totalProfit < 0 ? 'neg' : 'pos');
        html += row('Gewinnmarge', `${margin.toFixed(1)} %`, margin < 10 ? 'neg' : 'pos');
        if (unknownEK > 0.005) html += `<div class="calc-note">Für ${formatCurrency(unknownEK)} Verkauf ist kein Einkaufspreis hinterlegt – trag ihn beim Material ein (Händlerrabatt), dann wird der Gewinn genauer.</div>`;
        if (warnRows.length) html += `<div class="calc-warn">${warnRows.join('<br>')}</div>`;
        box.innerHTML = html;
    }

    function matchesFilter(m) {
        if (activeFilter === 'Alle') return true;
        if (activeFilter.startsWith('cat:')) return m.category === activeFilter.slice(4);
        return m.manufacturer === activeFilter;
    }

    function renderQuickResults(query = '') {
        const q = query.toLowerCase().trim();
        const results = materials.filter(m => matchesFilter(m) && (!q || (m.name||'').toLowerCase().includes(q) || (m.manufacturer||'').toLowerCase().includes(q) || (m.category||'').toLowerCase().includes(q))).slice(0, 30);
        modal.querySelector('#offerQuickResultsBody').innerHTML = results.map(m => `
            <tr style="cursor:pointer;" data-add="${m.id}">
                <td>${m.image ? `<img src="${m.image}" style="width:28px;height:28px;object-fit:cover;border-radius:6px;">` : ''}</td>
                <td><strong>${escapeHtml(m.name)}</strong><div class="pos-meta" style="color:var(--text-muted);font-size:11px;">${escapeHtml(m.manufacturer||'')} ${escapeHtml(m.category||'')}</div></td>
                <td style="text-align:right;color:var(--accent);font-weight:700;">${formatCurrency(m.sellingPrice||0)}</td>
                <td><button class="btn btn-sm btn-primary" data-add-btn="${m.id}">+</button></td>
            </tr>
        `).join('') || '<tr><td colspan="4" style="text-align:center;color:var(--text-muted);padding:14px;">Keine Treffer</td></tr>';

        modal.querySelectorAll('[data-add-btn]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                addMaterial(parseId(btn.dataset.addBtn));
            });
        });
        modal.querySelectorAll('[data-add]').forEach(row => {
            row.addEventListener('click', () => addMaterial(parseId(row.dataset.add)));
        });
    }

    function addMaterial(materialId) {
        const m = materials.find(mm => mm.id === materialId);
        if (!m) return;
        const existing = selected.find(s => s.materialId === materialId);
        if (existing) { existing.quantity += 1; }
        else {
            // Rolle/Bund/Stange wird laut Materialstammdaten "pro Meter verkauft" - die
            // Position bekommt deshalb sofort den Meter-Verkaufspreis (wie im Projekt-
            // Material-Dialog via matUnitPrice), statt des vollen Rollen-Listenpreises.
            // Sonst startet die Position mit VK = Rollenpreis, während der EK bereits
            // pro Meter gerechnet wird -> Gewinn/Marge in der Live-Kalkulation viel zu hoch.
            const isRollGoods = ['Rolle', 'Bund', 'Stange'].includes(m.unit || '') && Number(m.bundleLength) > 0;
            const unit = isRollGoods ? 'm' : (m.unit || 'Stk');
            // Endpreis inkl. 20 % - matUnitPrice liefert ihn bereits, sonst matBrutto.
            const price = isRollGoods ? (matUnitPrice(m, 'm') || 0) : (matUnitPrice(m, unit) || 0);
            selected.push({
                materialId: m.id, name: m.name, unit, price, priceIncludesVat: true,
                quantity: 1, manufacturer: m.manufacturer || '', articleNumber: m.articleNumber || '',
                category: m.category || '', description: m.description || '', image: m.image || ''
            });
        }
        renderPosList();
        updateSettingsFromUI();
        renderSummary();
        modal.querySelector('#offerMatSearch').value = '';
        modal.querySelector('#offerAutocomplete').style.display = 'none';
    }

    const searchInput = modal.querySelector('#offerMatSearch');
    const acList = modal.querySelector('#offerAutocomplete');
    searchInput.addEventListener('input', (e) => {
        const q = e.target.value.toLowerCase().trim();
        renderQuickResults(q);
        if (!q) { acList.style.display = 'none'; return; }
        const matches = materials.filter(m => matchesFilter(m) && (m.name||'').toLowerCase().includes(q)).slice(0, 8);
        if (matches.length === 0) { acList.style.display = 'none'; return; }
        acList.innerHTML = matches.map(m => `
            <div class="autocomplete-item" data-ac="${m.id}">
                <div><div class="ac-name">${escapeHtml(m.name)}</div><div class="ac-meta">${escapeHtml(m.manufacturer||'')} ${escapeHtml(m.category||'')}</div></div>
                <div class="ac-price">${formatCurrency(m.sellingPrice||0)}</div>
            </div>
        `).join('');
        acList.style.display = 'block';
        acList.querySelectorAll('[data-ac]').forEach(el => {
            el.addEventListener('click', () => addMaterial(parseId(el.dataset.ac)));
        });
    });
    modal.addEventListener('click', (e) => {
        if (!searchInput.contains(e.target) && !acList.contains(e.target)) acList.style.display = 'none';
    });

    modal.querySelectorAll('#offerFilterChips .chip').forEach(chip => {
        chip.addEventListener('click', () => {
            modal.querySelectorAll('#offerFilterChips .chip').forEach(c => c.classList.remove('active'));
            chip.classList.add('active');
            activeFilter = chip.dataset.filter;
            renderQuickResults(searchInput.value);
        });
    });

    // --- Raum-Auswahl: welche Räume kommen ins Angebot? ---
    async function reloadFromRooms(toast = true) {
        const pos = await buildPositionsFromProject();
        selected = pos;
        renderPosList();
        updateSettingsFromUI();
        renderSummary();
        renderRoomPicker();
        if (toast) showToast(pos.length ? `${pos.length} Position(en) aus ${activeRooms.size - (activeRooms.has('__none__') ? 1 : 0)} Raum/Räumen geladen.` : 'Keine Positionen in der Auswahl.', pos.length ? 'success' : 'info');
    }
    function renderRoomPicker() {
        const box = modal.querySelector('#offerRoomPicker');
        if (!box) return;
        const rooms = project.rooms || [];
        if (!rooms.length) { box.innerHTML = ''; return; }
        const allOn = rooms.every(r => activeRooms.has(String(r.id)));
        box.innerHTML = `
            <div class="offer-rooms-head">
                <span>Räume im Angebot</span>
                <button type="button" class="btn btn-sm btn-outline" id="offerRoomsAll">${allOn ? 'Alle abwählen' : 'Alle auswählen'}</button>
            </div>
            <div class="offer-rooms-chips">
                ${rooms.map(r => `<button type="button" class="room-chip ${activeRooms.has(String(r.id)) ? 'on' : ''}" data-room="${escapeHtml(String(r.id))}">
                    ${activeRooms.has(String(r.id)) ? '✓' : '＋'} ${escapeHtml(r.name || 'Raum')}
                </button>`).join('')}
                <button type="button" class="room-chip ${activeRooms.has('__none__') ? 'on' : ''}" data-room="__none__" title="Positionen ohne Raumzuordnung (z. B. Außengerät, Kleinmaterial)">
                    ${activeRooms.has('__none__') ? '✓' : '＋'} Projekt gesamt
                </button>
            </div>`;
        box.querySelectorAll('.room-chip').forEach(b => b.addEventListener('click', async () => {
            const k = b.dataset.room;
            if (activeRooms.has(k)) activeRooms.delete(k); else activeRooms.add(k);
            await reloadFromRooms(false);
        }));
        box.querySelector('#offerRoomsAll')?.addEventListener('click', async () => {
            if (allOn) { activeRooms = new Set(activeRooms.has('__none__') ? ['__none__'] : []); }
            else { activeRooms = new Set([...rooms.map(r => String(r.id)), ...(activeRooms.has('__none__') ? ['__none__'] : [])]); }
            await reloadFromRooms(false);
        });
    }

    modal.querySelector('#offerReloadProject')?.addEventListener('click', async () => {
        const pos = await buildPositionsFromProject();
        if (!pos.length) { showToast('Keine Materialien in der Raum-Auswahl gefunden.', 'info'); return; }
        selected = pos;
        renderPosList();
        updateSettingsFromUI();
        renderSummary();
        showToast(`${pos.length} Position(en) mit aktuellen Preisen neu geladen.`, 'success');
    });
    renderRoomPicker();
    // Positionen aus dem Projekt automatisch vorladen (aktuelle Preise)
    buildPositionsFromProject().then(pos => {
        if (pos.length && selected.length === 0) {
            selected = pos;
            renderPosList();
            updateSettingsFromUI();
            renderSummary();
            showToast(`${pos.length} Position(en) aus dem Projekt mit aktuellen Preisen geladen.`, 'success');
        }
    });
    renderQuickResults();
    renderPosList();
    renderSummary();
},

            async deleteOffer(id) {
                if (!await showConfirm('Angebot löschen?')) return;
                await db.delete('offers', id);
                showToast('Angebot gelöscht.', 'info');
                this.navigate('offers');
            },

            async exportMaterialsExcel() {
                if (typeof XLSX === 'undefined') { showToast('Excel-Bibliothek nicht verfügbar.', 'error'); return; }
                const materials = await db.getAll('materials');
                const wsData = [['Artikelname', 'Hersteller', 'Artikelnummer', 'Kategorie', 'Einheit', 'Einkaufspreis', 'Verkaufspreis', 'Notizen', 'VK enthält USt.', 'Gebindelänge (m)', 'Größe']];
                for (const m of materials) {
                    wsData.push([m.name, m.manufacturer, m.articleNumber, m.category, m.unit, m.purchasePrice, m.sellingPrice, m.notes, m.priceIncludesVat === true, m.bundleLength || null, m.size || '']);
                }
                const ws = XLSX.utils.aoa_to_sheet(wsData);
                const wb = XLSX.utils.book_new();
                XLSX.utils.book_append_sheet(wb, ws, 'Materialien');
                XLSX.writeFile(wb, 'KTM_Materialliste.xlsx');
                showToast('Material-Excel exportiert.', 'success');
            },

            async importMaterialsExcel() {
                if (typeof XLSX === 'undefined') { showToast('Excel-Bibliothek nicht verfügbar.', 'error'); return; }
                const input = document.createElement('input');
                input.type = 'file';
                input.accept = '.xlsx,.xls';
                input.onchange = async (e) => {
                    const file = e.target.files[0];
                    if (!file) return;
                    try {
                        const wb = XLSX.read(await file.arrayBuffer());
                        const sheet = wb.Sheets[wb.SheetNames.find(n => /material/i.test(n)) || wb.SheetNames[0]];
                        const rows = XLSX.utils.sheet_to_json(sheet, {header: 1});
                        const preview = previewMaterialImport(rows, await db.getAll('materials'));
                        const body = `<p>${preview.add.length} neue Artikel, ${preview.same} bereits vorhanden. Bestehende Artikel und Preise werden nicht geändert.</p>
                            ${preview.issues.length ? `<p><strong>${preview.issues.length} Zeilen werden übersprungen:</strong></p><ul>${preview.issues.slice(0,20).map(issue => `<li>${escapeHtml(issue)}</li>`).join('')}</ul>` : ''}
                            ${preview.add.length ? `<p>Vorschau: ${preview.add.slice(0,8).map(m => escapeHtml(`${m.name} (${m.unit})`)).join(' · ')}</p>` : ''}`;
                        showModal('Materialimport prüfen', body, preview.add.length ? async overlay => {
                            const current = previewMaterialImport(rows, await db.getAll('materials'));
                            if (JSON.stringify(preview.add) !== JSON.stringify(current.add)) { showToast('Katalog hat sich geändert. Bitte Import neu öffnen.', 'info'); return; }
                            await db.addMaterialsBatch(current.add);
                            overlay.remove();
                            showToast(`${current.add.length} Artikel importiert.`, 'success');
                            this.navigate('materials');
                        } : null, null, { okText: preview.add.length ? 'Neue Artikel importieren' : null });
                    } catch (err) { showToast(err.message || 'Excel konnte nicht eingelesen werden.', 'error'); }
                };
                input.click();
            },

            async exportOffersExcel() {
                if (typeof XLSX === 'undefined') { showToast('Excel-Bibliothek nicht verfügbar.', 'error'); return; }
                const offers = await db.getAll('offers');
                const wsData = [['Angebotsnummer', 'Projekt', 'Summe', 'Status', 'Datum']];
                for (const o of offers) {
                    const proj = await db.get('projects', o.projectId);
                    wsData.push([o.offerNumber || o.id, proj?.title || '', o.totalPrice, o.status, formatDate(o.createdAt)]);
                }
                const ws = XLSX.utils.aoa_to_sheet(wsData);
                const wb = XLSX.utils.book_new();
                XLSX.utils.book_append_sheet(wb, ws, 'Angebote');
                XLSX.writeFile(wb, 'KTM_Angebote.xlsx');
                showToast('Angebote exportiert.', 'success');
            },

            async exportAllExcel() {
                if (typeof XLSX === 'undefined') { showToast('Excel-Bibliothek nicht verfügbar.', 'error'); return; }
                const data = await db.exportAllData();
                const wb = XLSX.utils.book_new();

                const custData = [['ID','Vorname','Nachname','Firma','Straße','PLZ','Ort','Telefon','Status']];
                for (const c of data.customers) custData.push([c.id,c.firstName,c.lastName,c.company,c.street,c.zip,c.city,c.phone,c.status]);
                XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(custData), 'Kunden');

                const projData = [['ID','Titel','Kunden-ID','Status','Notizen','Datum']];
                for (const p of data.projects) projData.push([p.id,p.title,p.customerId,p.status,p.notes,formatDate(p.createdAt)]);
                XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(projData), 'Projekte');

                const matData = [['ID','Name','Hersteller','Artikelnummer','Kategorie','Einheit','Einkaufspreis','Verkaufspreis']];
                for (const m of data.materials) matData.push([m.id,m.name,m.manufacturer,m.articleNumber,m.category,m.unit,m.purchasePrice,m.sellingPrice]);
                XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(matData), 'Materialien');

                XLSX.writeFile(wb, 'KTM_KomplettExport.xlsx');
                showToast('Komplett-Export erstellt.', 'success');
            },

            async importAllExcel() {
                if (!['localhost','127.0.0.1'].includes(location.hostname)) { showToast('Komplett-Import nur in der Testkopie verfügbar.', 'info'); return; }
                const input = document.createElement('input');
                input.type = 'file';
                input.accept = '.xlsx,.xls';
                input.onchange = async (e) => {
                    const file = e.target.files[0];
                    if (!file) return;
                    const data = await file.arrayBuffer();
                    const wb = XLSX.read(data);
                    const importData = { customers: [], projects: [], materials: [] };

                    if (wb.SheetNames.includes('Kunden')) {
                        const rows = XLSX.utils.sheet_to_json(wb.Sheets['Kunden'], { header: 1 });
                        for (let i = 1; i < rows.length; i++) {
                            const [id, firstName, lastName, company, street, zip, city, phone, status] = rows[i];
                            importData.customers.push({ id, firstName, lastName, company, street, zip, city, phone, status, createdAt: new Date().toISOString() });
                        }
                    }
                    if (wb.SheetNames.includes('Materialien')) {
                        const rows = XLSX.utils.sheet_to_json(wb.Sheets['Materialien'], { header: 1 });
                        for (let i = 1; i < rows.length; i++) {
                            const [id, name, manufacturer, articleNumber, category, unit, purchasePrice, sellingPrice] = rows[i];
                            importData.materials.push({ name, manufacturer, articleNumber, category, unit, purchasePrice: parseFloat(purchasePrice)||0, sellingPrice: parseFloat(sellingPrice)||0, createdAt: new Date().toISOString() });
                        }
                    }
                    if (!wb.SheetNames.includes('Kunden') || !wb.SheetNames.includes('Materialien')) {
                        showToast('Die Excel-Datei muss Kunden und Materialien enthalten.', 'error'); return;
                    }
                    if (!await showConfirm(`Nur Testkopie: ${importData.customers.length} Kunden und ${importData.materials.length} Materialien ersetzen?`)) return;
                    await this.createBackup();
                    for (const rows of Object.values(importData)) for (const row of rows) row.id = generateUUID();
                    await db.importAllData(importData);
                    showToast('Daten importiert.', 'success');
                    this.navigate('dashboard');
                };
                input.click();
            },

            async createBackup() {
                const data = await db.exportAllData();
                const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `KTM_Backup_${new Date().toISOString().slice(0,10)}.json`;
                a.click();
                URL.revokeObjectURL(url);
                showToast('Backup erstellt.', 'success');
            },

            async restoreBackup() {
                if (!['localhost', '127.0.0.1'].includes(location.hostname)) {
                    showModal('Backup getrennt wiederherstellen',
                        '<p>Öffne dafür die lokal gestartete Testversion. So kann weder die Live-Datenbank noch die Cloud überschrieben werden.</p>', null, null, {okText:null});
                    return;
                }
                const input = document.createElement('input');
                input.type = 'file';
                input.accept = '.json';
                input.onchange = async (e) => {
                    const file = e.target.files[0];
                    if (!file) return;
                    try {
                        const text = await file.text();
                        const data = JSON.parse(text);
                        const counts = db.inspectBackup(data);
                        const labels = {customers:'Kunden', projects:'Projekte', rooms:'Räume', images:'Bilder', materials:'Material', offers:'Angebote', orders:'Bestellungen', projectMaterials:'Projektmaterial', invoices:'Rechnungen', settings:'Einstellungen', events:'Termine', equipment:'Anlagen', refrigerantLog:'Kältemittelbuch', maintenance:'Wartung', catalogPages:'Katalogseiten'};
                        const changes = Object.entries(counts).map(([k,v]) => `${labels[k]}: ${v}`).join(', ');
                        if (!await showConfirm(`Diese Bereiche werden in der Testkopie ersetzt: ${escapeHtml(changes)}. Fehlende Bereiche bleiben unverändert. Vorher wird eine Sicherung heruntergeladen.`, {title:'Backup-Vorschau', okText:'Testkopie wiederherstellen'})) return;
                        await this.createBackup();
                        await db.importAllData(data);
                        showToast('Backup wiederhergestellt.', 'success');
                        this.navigate('dashboard');
                    } catch (err) {
                        console.error('Backup-Wiederherstellung fehlgeschlagen:', err);
                        showToast(err.message || 'Wiederherstellung fehlgeschlagen.', 'error');
                    }
                };
                input.click();
            },

            async openCompanySettings() {
                const companyName = await getSetting('companyName');
                const companyLogo = await getSetting('companyLogo');
                const companyPhone = await getSetting('companyPhone');
                const companyEmail = await getSetting('companyEmail');
                const companyWebsite = await getSetting('companyWebsite');
                const companyAddress = await getSetting('companyAddress');
                const companyUID = await getSetting('companyUID');
                const companyFirmenbuch = await getSetting('companyFirmenbuch');
                const companyBank = await getSetting('companyBank');
                let logoData = companyLogo;

                const modal = showModal(
                    'Firmendaten',
                    `
                        <div class="form-group"><label>Firmenlogo (für PDF-Kopfbereich)</label>
                            <input type="file" id="setLogo" accept="image/*">
                            <div id="setLogoPreview" style="margin-top:8px;">${logoData ? `<img src="${logoData}" style="max-height:50px;">` : ''}</div>
                        </div>
                        <div class="form-group"><label>Firmenname (intern, erscheint nicht groß im PDF)</label><input type="text" id="setCompanyName" value="${escapeHtml(companyName)}"></div>
                        <div class="form-row">
                            <div class="form-group"><label>Telefon</label><input type="text" id="setPhone" value="${escapeHtml(companyPhone)}"></div>
                            <div class="form-group"><label>E-Mail</label><input type="email" id="setEmail" value="${escapeHtml(companyEmail)}"></div>
                        </div>
                        <div class="form-row">
                            <div class="form-group"><label>Website</label><input type="text" id="setWebsite" value="${escapeHtml(companyWebsite)}"></div>
                            <div class="form-group"><label>UID-Nummer</label><input type="text" id="setUID" value="${escapeHtml(companyUID)}"></div>
                        </div>
                        <div class="form-group"><label>Adresse (für PDF)</label><textarea id="setCompanyAddress" rows="2">${escapeHtml(companyAddress)}</textarea></div>
                        <div class="form-row">
                            <div class="form-group"><label>Firmenbuchnummer</label><input type="text" id="setFirmenbuch" value="${escapeHtml(companyFirmenbuch)}"></div>
                            <div class="form-group"><label>Bankverbindung (IBAN/BIC)</label><input type="text" id="setBank" value="${escapeHtml(companyBank)}"></div>
                        </div>
                    `,
                    async (overlay) => {
                        await setSetting('companyLogo', logoData || '');
                        await setSetting('companyName', overlay.querySelector('#setCompanyName').value.trim());
                        await setSetting('companyPhone', overlay.querySelector('#setPhone').value.trim());
                        await setSetting('companyEmail', overlay.querySelector('#setEmail').value.trim());
                        await setSetting('companyWebsite', overlay.querySelector('#setWebsite').value.trim());
                        await setSetting('companyUID', overlay.querySelector('#setUID').value.trim());
                        await setSetting('companyAddress', overlay.querySelector('#setCompanyAddress').value.trim());
                        await setSetting('companyFirmenbuch', overlay.querySelector('#setFirmenbuch').value.trim());
                        await setSetting('companyBank', overlay.querySelector('#setBank').value.trim());
                        overlay.remove();
                        showToast('Firmendaten gespeichert.', 'success');
                    }
                );
                modal.querySelector('#setLogo').addEventListener('change', (e) => {
                    const file = e.target.files[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = (ev) => {
                        logoData = ev.target.result;
                        modal.querySelector('#setLogoPreview').innerHTML = `<img src="${logoData}" style="max-height:50px;">`;
                    };
                    reader.readAsDataURL(file);
                });
            },

            async openPDFSettings() {
                const paymentTerms = await getSetting('paymentTerms', 'Zahlbar innerhalb 14 Tagen ohne Abzug.');
                const angebotLayout = await getSetting('angebotLayout', 'neu');
                let farbWahl = await getSetting('pdfFarbe', 'eis');
                let farbHex = (await getSetting('pdfFarbeHex', '')) || '#12808f';
                if (farbWahl !== 'eigen' && !PDF_PALETTEN[farbWahl]) farbWahl = 'eis';

                const felder = Object.entries(PDF_PALETTEN).map(([key, p]) => `
                    <button type="button" class="pdf-farbfeld" data-farbe="${key}" title="${escapeHtml(p.name)}"
                        style="background:${pdfRgbZuHex(p.haupt)};"><span></span></button>`).join('');

                const modal = showModal(
                    'PDF-Einstellungen',
                    `
                        <div class="form-group">
                            <label>Farbe für Angebot &amp; Rechnung</label>
                            <div class="pdf-farbreihe" id="setPdfFarben">
                                ${felder}
                                <button type="button" class="pdf-farbfeld pdf-farbfeld--eigen" data-farbe="eigen" title="Eigene Farbe"><span></span></button>
                            </div>
                            <div class="pdf-farb-eigen" id="setPdfEigenZeile">
                                <input type="color" id="setPdfHex" value="${escapeHtml(farbHex)}">
                                <span>Eigene Farbe wählen</span>
                            </div>
                            <div class="pdf-farb-vorschau" id="setPdfVorschau"></div>
                        </div>
                        <div class="form-group"><label>Angebots-Layout</label>
                            <select id="setAngebotLayout">
                                <option value="neu" ${angebotLayout !== 'alt' ? 'selected' : ''}>Neu – Deckblatt mit Projektübersicht, Komponenten und Leistungsumfang</option>
                                <option value="alt" ${angebotLayout === 'alt' ? 'selected' : ''}>Klassisch – nur Positionstabelle</option>
                            </select>
                        </div>
                        <div class="form-group"><label>Zahlungsbedingungen (Footer)</label><textarea id="setPaymentTerms" rows="3">${escapeHtml(paymentTerms)}</textarea></div>
                    `,
                    async (overlay) => {
                        await setSetting('pdfFarbe', farbWahl);
                        await setSetting('pdfFarbeHex', farbHex);
                        await setSetting('angebotLayout', overlay.querySelector('#setAngebotLayout').value);
                        await setSetting('paymentTerms', overlay.querySelector('#setPaymentTerms').value.trim());
                        overlay.remove();
                        showToast('PDF-Einstellungen gespeichert.', 'success');
                    }
                );

                // Vorschau zeigt denselben Aufbau wie das PDF: Band mit Titel,
                // heller Infokasten, Tabellenkopf. Nebentoene wie in pdfFarbenSetzen.
                const zeichnen = () => {
                    const haupt = (farbWahl === 'eigen' ? pdfHexZuRgb(farbHex) : null)
                        || (PDF_PALETTEN[farbWahl] || PDF_PALETTEN.eis).haupt;
                    const weiss = [255, 255, 255];
                    const c = {
                        band: pdfRgbZuHex(haupt),
                        dunkel: pdfRgbZuHex(pdfMix(haupt, [0, 0, 0], 0.25)),
                        ink: pdfRgbZuHex(pdfMix(haupt, [12, 20, 26], 0.80)),
                        hell: pdfRgbZuHex(pdfMix(haupt, weiss, 0.90)),
                        zebra: pdfRgbZuHex(pdfMix(haupt, weiss, 0.96))
                    };
                    modal.querySelector('#setPdfVorschau').innerHTML = `
                        <div class="pdf-vs-blatt">
                            <div class="pdf-vs-band" style="background:${c.band};border-bottom:2px solid ${c.dunkel};">ANGEBOT</div>
                            <div class="pdf-vs-box" style="background:${c.hell};color:${c.ink};">Kunde · Projekt</div>
                            <div class="pdf-vs-kopf" style="background:${c.band};">Position</div>
                            <div class="pdf-vs-zeile" style="color:${c.ink};">Innengerät 2,5 kW</div>
                            <div class="pdf-vs-zeile" style="background:${c.zebra};color:${c.ink};">Kupferrohr 1/4"</div>
                        </div>`;
                    modal.querySelectorAll('.pdf-farbfeld').forEach(b => {
                        b.classList.toggle('is-aktiv', b.dataset.farbe === farbWahl);
                    });
                    const eigenFeld = modal.querySelector('.pdf-farbfeld--eigen');
                    if (eigenFeld) eigenFeld.style.background = farbHex;
                    modal.querySelector('#setPdfEigenZeile').style.display = (farbWahl === 'eigen') ? 'flex' : 'none';
                };

                modal.querySelectorAll('.pdf-farbfeld').forEach(b => {
                    b.addEventListener('click', () => { farbWahl = b.dataset.farbe; zeichnen(); });
                });
                modal.querySelector('#setPdfHex')?.addEventListener('input', (e) => {
                    farbHex = e.target.value; farbWahl = 'eigen'; zeichnen();
                });
                zeichnen();
            },

            async resetAllData() {
                if (!KTM_SANDBOX) { showToast('Gesamtlöschung nur in der isolierten Testkopie verfügbar.', 'info'); return; }
                if (!confirm('ALLE DATEN UNWIDERRUFLICH LÖSCHEN? Dies kann nicht rückgängig gemacht werden!')) return;
                if (!confirm('Wirklich ALLES löschen?')) return;
                const stores = ['customers', 'projects', 'rooms', 'images', 'materials', 'offers', 'orders', 'projectMaterials', 'invoices', 'events', 'settings'];
                for (const store of stores) await db.clear(store);
                showToast('Alle Daten gelöscht.', 'info');
                this.navigate('dashboard');
            }
        };

        async function generateOfferNumber() {
            const year = new Date().getFullYear();
            const counterKey = `offerCounter_${year}`;
            let counter = parseInt(await getSetting(counterKey, '0')) || 0;
            counter += 1;
            await setSetting(counterKey, String(counter));
            return `A-${year}-${String(counter).padStart(4, '0')}`;
        }

        let appStarted = false;
        let startupWatchdog = null;

        // Die App startet NICHT mehr automatisch beim Laden, sondern erst wenn
        // das Auth-Modul (js/00-auth.js) einen angemeldeten Benutzer bestätigt.
        // Es ruft dann window.__ktmStartApp() auf.
        window.__ktmStartApp = function () {
            if (window.__ktmAppBooted) return; // nur einmal starten
            window.__ktmAppBooted = true;
            // Watchdog erst jetzt starten (nicht während der Anmeldung)
            startupWatchdog = setTimeout(() => {
                if (!appStarted) {
                    app.showSplashError('Der Start dauert ungewöhnlich lange. Möglicherweise ist die Datenbank blockiert oder es liegt ein Verbindungsproblem vor.');
                }
            }, 8000);
            Object.assign(app, ktmV2Extensions);
            app.init().then(() => {
                appStarted = true;
                clearTimeout(startupWatchdog);
            }).catch((err) => {
                appStarted = true;
                clearTimeout(startupWatchdog);
                console.error('Initialisierung fehlgeschlagen:', err);
                app.showSplashError(err && err.message ? err.message : 'Unbekannter Fehler beim Start der Anwendung.');
            });
        };

        // Globales Auffangnetz: bis hierher blieben abgelehnte Promises voellig
        // stumm - die Seite tat einfach nichts. Jetzt landet jeder Fehler in der
        // Konsole UND als sichtbarer Hinweis.
        window.addEventListener('unhandledrejection', (e) => {
            const msg = e?.reason?.message || String(e?.reason || 'Unbekannter Fehler');
            console.error('Unbehandelter Fehler:', e?.reason);
            if (typeof showToast === 'function') showToast(`Fehler: ${msg.slice(0, 140)}`, 'error');
        });
        window.addEventListener('error', (e) => {
            if (!e || !e.error) return;   // Ressourcen-Fehler ignorieren (nur Laerm)
            console.error('Unbehandelter Fehler:', e.error);
            if (typeof showToast === 'function') showToast(`Fehler: ${String(e.error.message || e.error).slice(0, 140)}`, 'error');
        });

        if (!KTM_SANDBOX && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
            window.addEventListener('load', () => {
                navigator.serviceWorker.register('sw.js').catch((err) => {
                    console.warn('Service Worker konnte nicht registriert werden:', err);
                });
            });
        }
