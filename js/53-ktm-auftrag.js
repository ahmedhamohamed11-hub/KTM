        // ============================================================
        // ====== AUFTRAG: Varianten, Nachhaken, Bestellung je Lieferant,
        // ====== Lager, Wartung erledigt, Termine/Route, Nachkalkulation
        // ============================================================
        // Rechnet KEINE Preise selbst: Summen kommen aus recomputeOffer(), Gewinn aus
        // offerProfitCore(), Einkauf je Verkaufseinheit aus ekPerSalesUnit().

        const auE = v => escapeHtml(v == null ? '' : String(v));
        const auTel = p => String(p || '').replace(/[^\d+]/g, '');
        function auWa(p) {
            let d = auTel(p).replace(/^\+/, '');
            if (d.startsWith('00')) d = d.slice(2); else if (d.startsWith('0')) d = '43' + d.slice(1);
            return d;
        }
        const auName = c => c ? (`${c.firstName || ''} ${c.lastName || ''}`.trim() || c.company || 'Kunde') : '';
        const auAddr = c => c ? [[c.street, c.houseNumber].filter(Boolean).join(' '), [c.zip, c.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') : '';
        const auClose = () => document.querySelectorAll('.modal-overlay').forEach(o => o.remove());
        const auNum = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
        const auFmt = n => String(Math.round(n * 100) / 100).replace('.', ',');
        async function auOfferCtx(id) {
            const o = await db.get('offers', id);
            if (!o) { showToast('Angebot nicht gefunden.', 'error'); return null; }
            const proj = o.projectId != null ? await db.get('projects', o.projectId) : null;
            const custId = o.customerId ?? proj?.customerId;
            const cust = custId != null ? await db.get('customers', custId) : null;
            return { o, proj, cust };
        }
        function auTotal(o) {
            const R = recomputeOffer(o);
            return (o.agreedPrice != null && o.agreedPrice !== '') ? Number(o.agreedPrice) : R.total;
        }
        function auDevices(o) {
            const pos = (o.positions || []).filter(p => !isLaborPos(p) && Number(p.quantity) > 0);
            const dev = pos.filter(p => /klima|innenger|außenger|aussenger|split|wandger|truhe|kassette/i.test(`${p.category || ''} ${p.name || ''}`));
            return (dev.length ? dev : pos.slice().sort((a, b) => (Number(b.price) || 0) - (Number(a.price) || 0)).slice(0, 3))
                .map(p => `${auFmt(Number(p.quantity) || 0)} × ${p.name || ''}`);
        }
        // Material-Bedarf eines Angebots (ohne Arbeitsleistung), je Material zusammengefasst
        async function auBedarf(o) {
            const mats = await db.getAll('materials');
            const byId = new Map(mats.map(m => [String(m.id), m]));
            const map = new Map();
            for (const p of (o.positions || [])) {
                if (isLaborPos(p) || !(Number(p.quantity) > 0)) continue;
                const m = p.materialId != null ? byId.get(String(p.materialId)) : null;
                const key = m ? 'm' + m.id : 'f' + (p.name || '');
                const r = map.get(key) || { m, name: m?.name || p.name || 'Position', unit: p.unit || m?.unit || 'Stk', qty: 0, sku: m?.articleNumber || p.articleNumber || '' };
                r.qty += Number(p.quantity) || 0;
                map.set(key, r);
            }
            return [...map.values()];
        }
        const auIsMeter = r => r.m && Number(r.m.bundleLength) > 0 && /^(m|lfm|meter)$/i.test(r.unit);
        const auLagerMenge = r => {
            if (!r.m) return 0;
            if (auIsMeter(r)) return (Number(r.m.stock) || 0) * Number(r.m.bundleLength) + (Number(r.m.openMeters) || 0);
            return Number(r.m.stock) || 0;
        };
        async function auOrderPDF(order) {
            // vorhandener PDF-Export der Bestellung
            if (typeof app.exportOrderPDF === 'function') return app.exportOrderPDF(order.id);
        }

        Object.assign(app, {
            // ================= 1. Varianten vergleichen =================
            async openVariantenvergleich(offerId) {
                const ctx = await auOfferCtx(offerId); if (!ctx) return;
                const all = await db.getAll('offers');
                const root = ctx.o.variantOf || ctx.o.offerNumber;
                const group = all.filter(x => x.offerNumber === root || (x.variantOf && x.variantOf === root));
                if (group.length < 2) {
                    showToast('Zu diesem Angebot gibt es noch keine Variante. Erst über „⇄ Variante“ eine anlegen.', 'info'); return;
                }
                group.sort((a, b) => auTotal(a) - auTotal(b));
                window.__auVar = group.map(g => g.id);
                const rows = group.map((g, i) => `
                    <div class="fo-row" style="flex-wrap:wrap;cursor:default;">
                        <div class="fo-row-main">
                            <div class="fo-row-title">Variante ${i + 1} · ${auE(g.offerNumber)} <span class="status-badge ${getStatusClass(g.status || 'Angebot offen')}">${auE(g.status || 'Angebot offen')}</span></div>
                            <div class="fo-row-sub">${auDevices(g).map(auE).join('<br>')}</div>
                        </div>
                        <div class="fo-row-amount">${formatCurrency(auTotal(g))}</div>
                        <div style="width:100%;margin-top:8px;display:flex;gap:6px;flex-wrap:wrap;">
                            <button type="button" class="btn btn-sm btn-primary" onclick="app.varianteGewaehlt(${idJS(g.id)})">✓ Kunde nimmt diese</button>
                            <button type="button" class="btn btn-sm btn-outline" onclick="app.promptExportOfferPDF(${idJS(g.id)})">📄 Angebot</button>
                        </div>
                    </div>`).join('');
                auClose();
                showModal(`Varianten vergleichen – ${auE(auName(ctx.cust) || root)}`, `<div class="fo-list">${rows}</div>
                    <button type="button" class="btn btn-outline" style="margin-top:12px;" onclick="app.variantenPDF()">📤 Vergleich als PDF für den Kunden</button>`, null, null, { wide: true });
            },

            async varianteGewaehlt(offerId) {
                const ids = window.__auVar || [];
                const chosen = await db.get('offers', offerId); if (!chosen) return;
                if (!(await showConfirm(`${chosen.offerNumber} als Auftrag markieren? Die anderen Varianten werden auf „Abgelehnt“ gesetzt.`, { title: 'Variante gewählt', okText: 'Übernehmen' }))) return;
                for (const id of ids) {
                    const o = await db.get('offers', id); if (!o) continue;
                    const st = String(id) === String(offerId) ? 'Auftrag erhalten' : 'Abgelehnt';
                    if (o.status !== st) { o.status = st; await db.put('offers', o); }
                }
                auClose(); showToast(`${chosen.offerNumber} ist jetzt der Auftrag.`, 'success');
                app.navigate('offers');
            },

            async variantenPDF() {
                if (!window.jspdf) { showToast('PDF-Bibliothek nicht geladen.', 'error'); return; }
                const ids = window.__auVar || [];
                const offers = (await Promise.all(ids.map(id => db.get('offers', id)))).filter(Boolean);
                if (!offers.length) return;
                const ctx = await auOfferCtx(offers[0].id);
                const co = await pdfCompany();
                const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' });
                const pw = doc.internal.pageSize.getWidth(), mx = 16;
                let y = pdfHeader(doc, co, 'ANGEBOTSVARIANTEN', [ctx?.cust ? 'für ' + auName(ctx.cust) : '', 'Stand ' + formatDate(toLocalDateString(new Date()))].filter(Boolean));
                y += 4;
                offers.forEach((o, i) => {
                    const dev = auDevices(o);
                    const h = 14 + dev.length * 5;
                    if (y + h > 270) { doc.addPage(); y = 20; }
                    doc.setDrawColor(200, 210, 215); doc.roundedRect(mx, y, pw - mx * 2, h, 2, 2);
                    doc.setFont(undefined, 'bold'); doc.setFontSize(11);
                    doc.text(`Variante ${i + 1}  ·  Angebot ${o.offerNumber || ''}`, mx + 4, y + 7);
                    doc.text(formatCurrency(auTotal(o)), pw - mx - 4, y + 7, { align: 'right' });
                    doc.setFont(undefined, 'normal'); doc.setFontSize(9.5);
                    dev.forEach((d, k) => doc.text(doc.splitTextToSize(d, pw - mx * 2 - 10)[0], mx + 4, y + 13 + k * 5));
                    y += h + 5;
                });
                doc.setFontSize(9); doc.setTextColor(90);
                doc.text(doc.splitTextToSize('Die Gesamtbeträge enthalten Geräte, Material und Montage laut dem jeweiligen Angebot. Die vollständigen Angebote liegen bei bzw. werden gerne nachgereicht.', pw - mx * 2), mx, y + 2);
                doc.setTextColor(0);
                pdfFooterOnce(doc, co);
                await sharePdfDoc(doc, `Varianten_${(auName(ctx?.cust) || 'Kunde').replace(/[^\wäöüÄÖÜß-]+/g, '_')}.pdf`, 'Angebotsvarianten');
            },

            // ================= 2. Nachhaken =================
            async openNachhakListe() {
                const [offers, projects, customers] = await Promise.all([db.getAll('offers'), db.getAll('projects'), db.getAll('customers')]);
                const offen = s => !['Auftrag erhalten', 'Abgelehnt', 'Storniert'].includes(s || 'Angebot offen');
                const sieben = new Date(); sieben.setDate(sieben.getDate() - 7);
                const list = offers.filter(o => offen(o.status) && new Date(o.createdAt || 0) < sieben)
                    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
                const pById = new Map(projects.map(p => [String(p.id), p])), cById = new Map(customers.map(c => [String(c.id), c]));
                const rows = list.map(o => {
                    const c = cById.get(String(o.customerId ?? pById.get(String(o.projectId))?.customerId));
                    const fu = Array.isArray(o.followUps) ? o.followUps : [];
                    const tage = Math.floor((Date.now() - new Date(o.createdAt).getTime()) / 864e5);
                    return `<div class="fo-row" onclick="app.nachhaken(${idJS(o.id)})">
                        <div class="fo-row-main"><div class="fo-row-title">${auE(o.offerNumber)} · ${auE(auName(c) || 'ohne Kunde')}</div>
                        <div class="fo-row-sub">vor ${tage} Tagen erstellt${fu.length ? ` · zuletzt nachgehakt ${formatDate(fu[fu.length - 1].date)}` : ' · noch nicht nachgehakt'}</div></div>
                        <div class="fo-row-amount">${formatCurrency(auTotal(o))}</div></div>`;
                }).join('') || '<div class="empty-note">Keine offenen Angebote älter als 7 Tage.</div>';
                auClose();
                showModal('Angebote ohne Antwort', `<div class="fo-list">${rows}</div>`, null, null, { wide: true });
            },

            async nachhaken(offerId) {
                const ctx = await auOfferCtx(offerId); if (!ctx) return;
                const { o, cust } = ctx;
                const vorname = cust?.lastName ? `${cust.firstName ? '' : ''}${cust.lastName}` : '';
                const text = `Grüß Gott${vorname ? ' ' + (cust.firstName || '') + ' ' + cust.lastName : ''}, ich wollte kurz nachfragen, ob Sie mein Angebot ${o.offerNumber || ''} erhalten haben und ob noch Fragen offen sind. Gerne komme ich auch vorbei. Liebe Grüße`.replace(/\s+/g, ' ');
                auClose();
                const ov = showModal(`Nachhaken – ${auE(o.offerNumber)}`, `
                    <div class="form-group"><label>Nachricht</label><textarea id="auNhText" rows="4">${auE(text)}</textarea></div>
                    <div style="display:flex;gap:8px;flex-wrap:wrap;">
                        ${cust?.phone ? `<button type="button" class="btn btn-sm btn-primary" id="auNhWa">💬 Per WhatsApp öffnen</button><a class="btn btn-sm btn-outline" href="tel:${auE(auTel(cust.phone))}">📞 Anrufen</a>` : '<span style="font-size:12px;color:var(--text-muted);">Keine Telefonnummer beim Kunden.</span>'}
                        <button type="button" class="btn btn-sm btn-outline" id="auNhPdf">📤 Angebot als PDF teilen</button>
                    </div>
                    <div style="font-size:11.5px;color:var(--text-muted);margin-top:10px;">WhatsApp öffnet nur die vorbereitete Nachricht – abgeschickt wird, wenn du dort auf Senden tippst. „Speichern“ merkt sich, dass du nachgehakt hast.</div>`,
                    async (o2) => {
                        const cur = await db.get('offers', offerId); if (!cur) return;
                        cur.followUps = [...(Array.isArray(cur.followUps) ? cur.followUps : []), { date: toLocalDateString(new Date()) }];
                        await db.put('offers', cur);
                        o2.remove(); showToast('Nachhaken vermerkt.', 'success');
                    });
                const sv = ov?.querySelector('.save-btn'); if (sv) sv.textContent = 'Als nachgehakt speichern';
                ov?.querySelector('#auNhWa')?.addEventListener('click', () => window.open(`https://wa.me/${auWa(cust.phone)}?text=${encodeURIComponent(ov.querySelector('#auNhText').value)}`, '_blank', 'noopener'));
                ov?.querySelector('#auNhPdf')?.addEventListener('click', () => app.promptExportOfferPDF(offerId));
            },

            // ================= 3. Bestellen je Lieferant (+ Lager) =================
            async bestellenJeLieferant(offerId) {
                const ctx = await auOfferCtx(offerId); if (!ctx) return;
                const bedarf = await auBedarf(ctx.o);
                if (!bedarf.length) { showToast('Kein Material im Angebot.', 'info'); return; }
                const zeilen = bedarf.map(r => {
                    const lager = auLagerMenge(r);
                    const fehl = Math.max(0, r.qty - lager);
                    let bestell = fehl, einheit = r.unit;
                    if (auIsMeter(r) && fehl > 0) { bestell = Math.ceil(fehl / Number(r.m.bundleLength)); einheit = r.m.unit || 'Rolle'; }
                    const lieferant = (r.m?.supplier || r.m?.manufacturer || 'Ohne Lieferant').trim();
                    return { ...r, lager, bestell, einheit, lieferant };
                });
                window.__auBest = { zeilen, ctx: { offerId, projectId: ctx.o.projectId ?? null, num: ctx.o.offerNumber } };
                const gruppen = [...new Set(zeilen.map(z => z.lieferant))];
                const html = gruppen.map(g => `<div class="form-card"><div class="form-card-title">${auE(g)}</div>
                    ${zeilen.map((z, i) => z.lieferant !== g ? '' : `<label class="ord-mat-row"><input type="checkbox" class="au-b" data-i="${i}" ${z.bestell > 0 ? 'checked' : ''}>
                        <span class="ord-mat-line">${auFmt(z.bestell)} ${auE(z.einheit)} ${auE(z.name)}${z.sku ? ' [' + auE(z.sku) + ']' : ''}
                        <span class="ord-mat-rooms"> · Bedarf ${auFmt(z.qty)} ${auE(z.unit)}${z.m ? ` · Lager ${auFmt(z.lager)} ${auIsMeter(z) ? 'm' : auE(z.unit)}` : ' · ohne Katalogbezug'}</span></span></label>`).join('')}
                    </div>`).join('');
                auClose();
                const ov = showModal(`Bestellen je Lieferant – ${auE(ctx.o.offerNumber)}`, `
                    <div style="font-size:12px;color:var(--text-muted);margin-bottom:8px;">Was schon auf Lager ist, wird abgezogen. Rohr/Kabel mit Rollenlänge werden auf ganze Rollen gerundet. Je Lieferant entsteht eine eigene Bestellung.</div>${html}`,
                    async (o2) => {
                        const pick = [...o2.querySelectorAll('.au-b:checked')].map(x => zeilen[Number(x.dataset.i)]).filter(z => z.bestell > 0);
                        if (!pick.length) { showToast('Nichts zu bestellen – alles auf Lager.', 'info'); return; }
                        let n = 0;
                        for (const g of [...new Set(pick.map(z => z.lieferant))]) {
                            const zz = pick.filter(z => z.lieferant === g);
                            await db.add('orders', {
                                projectId: window.__auBest.ctx.projectId, offerId: String(window.__auBest.ctx.offerId),
                                supplier: g === 'Ohne Lieferant' ? '' : g, date: toLocalDateString(new Date()), status: 'Offen',
                                items: zz.map(z => `${auFmt(z.bestell)} ${z.einheit} ${z.name}${z.sku ? ' [Art.-Nr. ' + z.sku + ']' : ''}`).join('\n'),
                                lines: zz.map(z => ({ materialId: z.m ? z.m.id : null, name: z.name, qty: z.bestell, unit: z.einheit })),
                                notes: `Aus Angebot ${window.__auBest.ctx.num || ''}`
                            });
                            n++;
                        }
                        o2.remove(); showToast(`${n} Bestellung${n === 1 ? '' : 'en'} angelegt.`, 'success');
                        app.navigate('orders');
                    });
                const sv = ov?.querySelector('.save-btn'); if (sv) sv.textContent = 'Bestellungen anlegen';
            },

            async wareneingang(orderId) {
                const o = await db.get('orders', orderId); if (!o) return;
                const lines = (Array.isArray(o.lines) ? o.lines : []).filter(l => l.materialId != null);
                if (!lines.length) { showToast('Diese Bestellung hat keine Katalog-Artikel zum Einbuchen.', 'info'); return; }
                if (o.stockBooked) { showToast(`Bereits am ${formatDate(o.stockBooked)} eingebucht.`, 'info'); return; }
                if (!(await showConfirm(`Ware eingegangen? ${lines.length} Artikel werden ins Lager gebucht und die Bestellung auf „Geliefert“ gesetzt.`, { title: 'Wareneingang', okText: 'Einbuchen' }))) return;
                for (const l of lines) {
                    const m = await db.get('materials', l.materialId); if (!m) continue;
                    m.stock = Math.round(((Number(m.stock) || 0) + (Number(l.qty) || 0)) * 100) / 100;
                    await db.put('materials', m);
                }
                o.status = 'Geliefert'; o.stockBooked = toLocalDateString(new Date());
                await db.put('orders', o);
                showToast('Wareneingang gebucht.', 'success'); app.navigate('orders');
            },

            // ================= 7. Lager =================
            async lagerAbbuchen(offerId) {
                const ctx = await auOfferCtx(offerId); if (!ctx) return;
                if (ctx.o.stockBooked && !(await showConfirm(`Material dieses Angebots wurde schon am ${formatDate(ctx.o.stockBooked)} abgebucht. Nochmals abbuchen?`, { okText: 'Nochmals' }))) return;
                const bedarf = (await auBedarf(ctx.o)).filter(r => r.m);
                if (!bedarf.length) { showToast('Keine Katalog-Artikel im Angebot.', 'info'); return; }
                auClose();
                const ov = showModal(`Vom Lager abbuchen – ${auE(ctx.o.offerNumber)}`, `
                    <div style="font-size:12px;color:var(--text-muted);margin-bottom:8px;">Verbrauchte Menge prüfen und ggf. anpassen. Rohr/Kabel werden in Metern vom offenen Rest bzw. der nächsten Rolle abgezogen.</div>
                    ${bedarf.map((r, i) => `<div class="form-row" style="align-items:center;"><div style="flex:2;font-size:13px;">${auE(r.name)}<div style="font-size:11px;color:var(--text-muted);">Lager: ${auFmt(auLagerMenge(r))} ${auIsMeter(r) ? 'm' : auE(r.unit)}</div></div>
                        <div class="form-group" style="flex:1;margin:0;"><input type="text" inputmode="decimal" class="au-l" data-i="${i}" value="${auFmt(r.qty)}"></div><div style="width:40px;font-size:12px;">${auE(r.unit)}</div></div>`).join('')}`,
                    async (o2) => {
                        let n = 0;
                        for (const inp of o2.querySelectorAll('.au-l')) {
                            const r = bedarf[Number(inp.dataset.i)], q = auNum(inp.value);
                            if (!(q > 0)) continue;
                            if (auIsMeter(r)) await bookMeterConsumption(r.m.id, q);
                            else { const m = await db.get('materials', r.m.id); if (!m) continue; m.stock = Math.max(0, Math.round(((Number(m.stock) || 0) - q) * 100) / 100); await db.put('materials', m); }
                            n++;
                        }
                        const cur = await db.get('offers', offerId); if (cur) { cur.stockBooked = toLocalDateString(new Date()); await db.put('offers', cur); }
                        o2.remove(); showToast(`${n} Artikel vom Lager abgebucht.`, 'success');
                    });
                const sv = ov?.querySelector('.save-btn'); if (sv) sv.textContent = 'Abbuchen';
            },

            async nachbestellenMindestbestand() {
                const mats = (await db.getAll('materials')).filter(m => Number(m.minStock) > 0 && (Number(m.stock) || 0) < Number(m.minStock));
                if (!mats.length) { showToast('Alles über Mindestbestand.', 'info'); return; }
                const gr = new Map();
                for (const m of mats) { const g = (m.supplier || m.manufacturer || '').trim(); if (!gr.has(g)) gr.set(g, []); gr.get(g).push(m); }
                if (!(await showConfirm(`${mats.length} Artikel unter Mindestbestand. ${gr.size} Bestellung${gr.size === 1 ? '' : 'en'} (je Lieferant) bis zum Mindestbestand anlegen?`, { title: 'Nachbestellen', okText: 'Anlegen' }))) return;
                for (const [g, list] of gr) {
                    await db.add('orders', {
                        projectId: null, supplier: g, date: toLocalDateString(new Date()), status: 'Offen',
                        items: list.map(m => `${auFmt(Number(m.minStock) - (Number(m.stock) || 0))} ${m.unit || 'Stk'} ${m.name}${m.articleNumber ? ' [Art.-Nr. ' + m.articleNumber + ']' : ''}`).join('\n'),
                        lines: list.map(m => ({ materialId: m.id, name: m.name, qty: Number(m.minStock) - (Number(m.stock) || 0), unit: m.unit || 'Stk' })),
                        notes: 'Nachbestellung Mindestbestand'
                    });
                }
                showToast('Nachbestellungen angelegt.', 'success'); app.navigate('orders');
            },

            // ================= 4. Wartung erledigt =================
            async wartungErledigt(id) {
                const m = await db.get('maintenance', id); if (!m) return;
                const eq = m.equipmentId != null ? await db.get('equipment', m.equipmentId) : null;
                const cust = (m.customerId ?? eq?.customerId) != null ? await db.get('customers', m.customerId ?? eq.customerId) : null;
                const preis = m.price != null && m.price !== '' ? m.price : await getSetting('wartungPreis', '');
                auClose();
                const ov = showModal(`Wartung erledigt – ${auE(eq ? `${eq.manufacturer || ''} ${eq.model || ''}`.trim() : auName(cust))}`, `
                    <div class="form-row">
                        <div class="form-group"><label>Erledigt am</label><input type="date" id="auWDate" value="${toLocalDateString(new Date())}"></div>
                        <div class="form-group"><label>Wartungspreis € (Endbetrag)</label><input type="text" inputmode="decimal" id="auWPreis" value="${auE(preis)}"></div>
                    </div>
                    <label class="ae-check"><input type="checkbox" id="auWRe" ${cust ? 'checked' : 'disabled'}> Rechnung erstellen${cust ? '' : ' (kein Kunde hinterlegt)'}</label>
                    <div style="font-size:11.5px;color:var(--text-muted);margin-top:8px;">Der nächste Termin wird nach dem Intervall (${auE(m.interval || 'jährlich')}) gesetzt. Der Preis wird beim Wartungsplan gemerkt.</div>`,
                    async (o2) => {
                        const datum = o2.querySelector('#auWDate').value || toLocalDateString(new Date());
                        const p = auNum(o2.querySelector('#auWPreis').value);
                        const cur = await db.get('maintenance', id); if (!cur) return;
                        const mon = { 'monatlich': 1, 'vierteljährlich': 3, 'halbjährlich': 6, 'jährlich': 12, '2-jährlich': 24 }[cur.interval || 'jährlich'] || 12;
                        const next = new Date(datum); next.setMonth(next.getMonth() + mon);
                        cur.lastDone = datum; cur.nextDue = toLocalDateString(next);
                        cur.history = [...(Array.isArray(cur.history) ? cur.history : []), { date: datum, price: p || null }];
                        if (p > 0) cur.price = p;
                        await db.put('maintenance', cur);
                        if (p > 0) setSetting('wartungPreis', String(p)).catch(() => {});
                        o2.remove();
                        if (o2.querySelector('#auWRe')?.checked && cust) {
                            if (!(p > 0)) { showToast('Für die Rechnung bitte einen Wartungspreis eintragen.', 'error'); return; }
                            const titel = `Wartung ${eq ? `${eq.manufacturer || ''} ${eq.model || ''}`.trim() : 'Klimaanlage'} am ${formatDate(datum)}`;
                            const offer = {
                                offerNumber: await getNextAutoNumber(), customerId: cust.id, projectId: null, status: 'Auftrag erhalten', source: 'Wartung',
                                positions: [{ materialId: null, name: titel, category: 'Arbeitsleistung', unit: 'Psch', quantity: 1, price: p, priceIncludesVat: true, discount: 0 }],
                                vatEnabled: true, vatRate: 0.20, discountEnabled: false, discountRate: 0, createdAt: new Date().toISOString()
                            };
                            Object.assign(offer, recomputeOffer(offer));
                            const oid = await db.add('offers', offer);
                            const offerId = oid ?? offer.id;
                            await app.createInvoiceFromOffer(offerId);
                            showToast('Wartung erledigt, Rechnung erstellt.', 'success');
                        } else {
                            showToast(`Wartung erledigt. Nächste: ${formatDate(cur.nextDue)}.`, 'success');
                            app.navigate('maintenance');
                        }
                    });
                const sv = ov?.querySelector('.save-btn'); if (sv) sv.textContent = 'Erledigt';
            },

            // ================= 5. Termin + Tagesroute =================
            async planTermin(pre = {}) {
                auClose();
                await app.openEventModal(null, pre.date || toLocalDateString(new Date()));
                const set = (sel, v) => { const el = document.querySelector(sel); if (el && v != null && v !== '') el.value = String(v); };
                set('#evTitle', pre.title); set('#evType', pre.type); set('#evCustomer', pre.customerId); set('#evNotes', pre.notes);
            },

            async tagesroute(datum) {
                const tag = datum || toLocalDateString(new Date());
                const [events, customers, projects] = await Promise.all([db.getAll('events'), db.getAll('customers'), db.getAll('projects')]);
                const cById = new Map(customers.map(c => [String(c.id), c])), pById = new Map(projects.map(p => [String(p.id), p]));
                const evs = events.filter(e => e.date === tag).sort((a, b) => String(a.time || '99').localeCompare(String(b.time || '99')));
                const stops = evs.map(e => {
                    const p = e.projectId != null ? pById.get(String(e.projectId)) : null;
                    const c = cById.get(String(e.customerId ?? p?.customerId));
                    return { e, addr: (p?.siteAddress || '').trim() || auAddr(c), c };
                });
                const mit = stops.filter(s => s.addr);
                const url = mit.length ? 'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + encodeURIComponent(mit[mit.length - 1].addr)
                    + (mit.length > 1 ? '&waypoints=' + encodeURIComponent(mit.slice(0, -1).map(s => s.addr).join('|')) : '') : '';
                auClose();
                showModal(`Tagesroute ${formatDate(tag)}`, `
                    <div class="form-group"><label>Tag</label><input type="date" id="auRTag" value="${tag}"></div>
                    <div class="fo-list">${stops.map((s, i) => `<div class="fo-row" style="cursor:default;"><div class="fo-row-main">
                        <div class="fo-row-title">${i + 1}. ${auE(s.e.time || '–')} · ${auE(s.e.title)}</div>
                        <div class="fo-row-sub">${s.addr ? auE(s.addr) : '⚠ keine Adresse beim Kunden/Projekt'}${s.c?.phone ? ` · <a href="tel:${auE(auTel(s.c.phone))}">📞 ${auE(s.c.phone)}</a>` : ''}</div></div></div>`).join('') || '<div class="empty-note">Keine Termine an diesem Tag.</div>'}</div>
                    ${url ? `<a class="btn btn-primary" style="margin-top:12px;display:inline-block;" target="_blank" rel="noopener" href="${auE(url)}">🧭 Route in Google Maps starten</a>` : ''}`, null, null, { wide: true });
                document.getElementById('auRTag')?.addEventListener('change', e => app.tagesroute(e.target.value));
            },

            // ================= 6. Nachkalkulation =================
            async openNachkalkulation(offerId) {
                const ctx = await auOfferCtx(offerId); if (!ctx) return;
                if (!ctx.proj) { showToast('Das Angebot hat kein Projekt – Zeiten werden je Projekt erfasst.', 'info'); return; }
                const proj = ctx.proj;
                const zeiten = Array.isArray(proj.zeiten) ? proj.zeiten : [];
                const stdKosten = auNum(await getSetting('nkStundenKosten', '0'));
                const kmSatz = auNum(await getSetting('nkKmSatz', '0,50'));
                const [materials, dd] = await Promise.all([db.getAll('materials'), (typeof getDealerDiscounts === 'function') ? getDealerDiscounts() : {}]);
                const C = offerProfitCore(ctx.o, materials, dd);
                const h = zeiten.reduce((s, z) => s + auNum(z.hours), 0), km = zeiten.reduce((s, z) => s + auNum(z.km), 0);
                const zeitKosten = h * stdKosten, fahrKosten = km * kmSatz;
                const ist = C.profit - zeitKosten - fahrKosten;
                const zeile = (l, v, st) => `<div style="display:flex;justify-content:space-between;padding:6px 2px;border-top:1px solid var(--border);font-size:13px;${st || ''}"><span>${l}</span><span>${v}</span></div>`;
                auClose();
                const ov = showModal(`Nachkalkulation – ${auE(proj.title || ctx.o.offerNumber)}`, `
                    <h4 style="margin:0 0 6px;">Zeiten & Fahrten</h4>
                    <div class="fo-list">${zeiten.map((z, i) => `<div class="fo-row" style="cursor:default;"><div class="fo-row-main"><div class="fo-row-title">${formatDate(z.date)} · ${auFmt(auNum(z.hours))} Std.${auNum(z.km) ? ' · ' + auFmt(auNum(z.km)) + ' km' : ''}</div><div class="fo-row-sub">${auE(z.note || '')}</div></div>
                        <button type="button" class="btn btn-sm btn-danger" data-del="${i}">✕</button></div>`).join('') || '<div class="empty-note">Noch keine Zeiten erfasst.</div>'}</div>
                    <div class="form-row" style="margin-top:10px;">
                        <div class="form-group"><label>Datum</label><input type="date" id="nkD" value="${toLocalDateString(new Date())}"></div>
                        <div class="form-group"><label>Stunden</label><input type="text" inputmode="decimal" id="nkH" placeholder="z. B. 6,5"></div>
                        <div class="form-group"><label>km</label><input type="text" inputmode="decimal" id="nkK" placeholder="z. B. 48"></div>
                    </div>
                    <div class="form-group"><label>Notiz (auch per Spracheingabe der Tastatur)</label><input type="text" id="nkN" placeholder="z. B. Montage mit Helfer"></div>
                    <div class="form-row">
                        <div class="form-group"><label>Kosten je Arbeitsstunde €</label><input type="text" inputmode="decimal" id="nkSK" value="${auFmt(stdKosten)}"></div>
                        <div class="form-group"><label>Kosten je km €</label><input type="text" inputmode="decimal" id="nkKS" value="${auFmt(kmSatz)}"></div>
                    </div>
                    <h4 style="margin:12px 0 6px;">Ergebnis (Angebot ${auE(ctx.o.offerNumber)})</h4>
                    ${zeile('Verkauf ohne USt.', formatCurrency(C.salesEffective))}
                    ${zeile('− Material-Einkauf', formatCurrency(C.materialCost))}
                    ${C.sonstige ? zeile('− sonstige Kosten', formatCurrency(C.sonstige)) : ''}
                    ${zeile('= Geplanter Gewinn', formatCurrency(C.profit), 'font-weight:700;')}
                    ${zeile(`− Arbeitszeit ${auFmt(h)} Std. × ${formatCurrency(stdKosten)}`, formatCurrency(zeitKosten))}
                    ${zeile(`− Fahrten ${auFmt(km)} km × ${formatCurrency(kmSatz)}`, formatCurrency(fahrKosten))}
                    ${zeile('= Tatsächlicher Gewinn', formatCurrency(ist), `font-weight:700;color:${ist >= 0 ? 'var(--success)' : 'var(--danger)'};`)}
                    ${h > 0 ? zeile('Gewinn je Arbeitsstunde', formatCurrency((C.profit - fahrKosten) / h)) : ''}
                    ${!C.complete ? '<div class="kl-hinweis kl-warnung" style="margin-top:8px;">⚠ Bei einigen Positionen fehlt der Einkaufspreis – der Gewinn ist zu hoch angesetzt.</div>' : ''}`,
                    async (o2) => {
                        const cur = await db.get('projects', proj.id); if (!cur) return;
                        const hh = auNum(o2.querySelector('#nkH').value), kk = auNum(o2.querySelector('#nkK').value);
                        if (hh > 0 || kk > 0) cur.zeiten = [...(Array.isArray(cur.zeiten) ? cur.zeiten : []), { date: o2.querySelector('#nkD').value, hours: hh, km: kk, note: o2.querySelector('#nkN').value.trim() }];
                        await setSetting('nkStundenKosten', String(auNum(o2.querySelector('#nkSK').value)));
                        await setSetting('nkKmSatz', String(auNum(o2.querySelector('#nkKS').value)));
                        await db.put('projects', cur);
                        app.openNachkalkulation(offerId);
                    });
                const sv = ov?.querySelector('.save-btn'); if (sv) sv.textContent = 'Eintragen / neu rechnen';
                ov?.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async () => {
                    const cur = await db.get('projects', proj.id); if (!cur) return;
                    cur.zeiten = (cur.zeiten || []).filter((_, i) => i !== Number(b.dataset.del));
                    await db.put('projects', cur); app.openNachkalkulation(offerId);
                }));
            },
        });
