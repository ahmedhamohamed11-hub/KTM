        // ============================================================
        // ====== GEWINN JE RECHNUNG + EINKAUF NUR FÜR DIESEN AUFTRAG ==
        // ============================================================
        // Gewinn je Rechnung (Wunsch des Inhabers, 10.12.2026):
        //   Gewinn = Rechnungsbetrag − Einkauf MIT USt. (was wirklich bezahlt wurde).
        //   Beides brutto – also nie netto gegen brutto gemischt.
        // Einkauf mit USt. = ekOverride (wird seit v243 MIT USt. eingegeben)
        //                    sonst (materialCost + sonstige aus offerProfitCore) × 1,20
        //                    (Material/Geräte immer 20 %).
        // Einkauf ändern:
        //   • je Position  -> Eingabe mit USt., gespeichert als purchasePriceNet = Eingabe / 1,20
        //                     an der Angebotsposition (nur dieses Angebot)
        //   • gesamt       -> ekOverride an der Rechnung, mit USt. (überschreibt die Positionen)
        // Der Materialstamm / die Preislisten werden NIE verändert.
        const UST = 1.2;
        (function () {
            const E = v => escapeHtml(v == null ? '' : String(v));
            const num = v => { const n = parseFloat(String(v ?? '').replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? n : NaN; };
            const f2 = n => (Math.round((Number(n) || 0) * 100) / 100).toFixed(2).replace('.', ',');

            function gewinnVon(iv, offer, materials, dd) {
                const hatOverride = iv.ekOverride != null && iv.ekOverride !== '';
                const brutto = Number(iv.totalPrice) || 0;
                if (!offer) return hatOverride ? { C: null, brutto, ek: Number(iv.ekOverride), gewinn: brutto - Number(iv.ekOverride), hatOverride, fehlt: false } : null;
                const C = offerProfitCore(offer, materials, dd);
                const ek = hatOverride ? Number(iv.ekOverride) : (C.materialCost + (C.sonstige || 0)) * UST;
                return { C, brutto, ek, gewinn: brutto - ek, hatOverride, fehlt: !hatOverride && !C.complete };
            }
            window.ktmEkMitUst = (iv, C) => (iv.ekOverride != null && iv.ekOverride !== '') ? Number(iv.ekOverride) : (C ? (C.materialCost + (C.sonstige || 0)) * UST : 0);

            async function daten() {
                const [offers, materials, dd] = await Promise.all([db.getAll('offers'), db.getAll('materials'), getDealerDiscounts()]);
                return { offerById: new Map(offers.map(o => [String(o.id), o])), materials, dd };
            }

            // für die Rechnungsliste: Gewinn je Rechnung
            window.ktmRechnungGewinn = async function (invoices) {
                const { offerById, materials, dd } = await daten();
                const out = new Map();
                for (const iv of invoices) {
                    const o = iv.offerId != null ? offerById.get(String(iv.offerId)) : null;
                    out.set(String(iv.id), gewinnVon(iv, o, materials, dd));
                }
                return out;
            };

            Object.assign(app, {
                async openRechnungGewinn(invoiceId) {
                    const iv = await db.get('invoices', invoiceId); if (!iv) return;
                    const { offerById, materials, dd } = await daten();
                    const offer = iv.offerId != null ? offerById.get(String(iv.offerId)) : null;
                    if (!offer) { showToast('Zu dieser Rechnung gibt es kein Angebot – Einkauf bitte als Gesamtbetrag eintragen.', 'info'); }
                    const cust = iv.customerId != null ? await db.get('customers', iv.customerId) : null;
                    const byId = new Map(materials.map(m => [String(m.id), m]));
                    const pos = (offer?.positions || []).map((p, i) => ({ p, i, m: p.materialId != null ? byId.get(String(p.materialId)) : null }))
                        .filter(x => (Number(x.p.quantity) || 0) > 0);
                    const material = pos.filter(x => !isLaborPos(x.p));
                    const arbeit = pos.filter(x => isLaborPos(x.p));
                    const quelleTxt = q => q === 'ist' ? 'eigener Preis' : q === 'kalk' ? 'aus Liste − Rabatt' : 'fehlt';

                    document.querySelectorAll('.modal-overlay').forEach(o => o.remove());
                    const ov = showModal(`Gewinn – ${E(iv.invoiceNumber)}${cust ? ' · ' + E(`${cust.firstName || ''} ${cust.lastName || ''}`.trim()) : ''}`, `
                        <div style="font-size:12px;color:var(--text-muted);margin-bottom:10px;">Nur für dich. Änderungen gelten <b>nur für diesen Auftrag</b> – Preislisten und Materialstamm bleiben unverändert.</div>
                        <div class="rg-sum">
                            <div><span>Rechnungsbetrag</span><b>${formatCurrency(Number(iv.totalPrice) || 0)}</b></div>
                            <div><span>Einkauf (mit USt.)</span><b id="rgEk">–</b></div>
                            <div class="rg-g"><span>Gewinn</span><b id="rgGewinn">–</b></div>
                        </div>
                        ${material.length ? `<h4 style="margin:14px 0 6px;">Einkauf je Position (mit USt., so wie bezahlt)</h4>
                        <div class="rg-list">${material.map(x => {
                            const r = ekForOfferPosition(x.p, x.m, dd);
                            const qty = Number(x.p.quantity) || 0;
                            return `<div class="rg-row">
                                <div class="rg-name">${E(x.p.name || x.m?.name || 'Position')}<small>${f2(qty)} ${E(x.p.unit || x.m?.unit || 'Stk')} · ${quelleTxt(r.quelle)}${x.m && Number(x.m.sellingPrice) > 0 ? ' · Liste ' + formatCurrency(x.m.sellingPrice) : ''}</small></div>
                                <label class="rg-in"><input type="text" inputmode="decimal" data-i="${x.i}" data-alt="${r.known ? f2(r.ek * UST) : ''}" value="${r.known ? f2(r.ek * UST) : ''}" placeholder="je ${E(x.p.unit || 'Stk')}"><span>€ / ${E(x.p.unit || 'Stk')}</span></label>
                                <div class="rg-tot" data-tot="${x.i}">${r.known ? formatCurrency(r.ek * UST * qty) : '–'}</div>
                            </div>`;
                        }).join('')}</div>` : ''}
                        ${arbeit.length ? `<div style="font-size:12px;color:var(--text-muted);margin-top:8px;">Arbeitsleistung (${arbeit.map(x => E(x.p.name)).join(', ')}) hat keinen Einkauf.</div>` : ''}
                        <div class="form-group" style="margin-top:14px;">
                            <label>Oder: Einkauf gesamt von Hand (€, mit USt. – so wie bezahlt)</label>
                            <input type="text" inputmode="decimal" id="rgOverride" value="${iv.ekOverride != null && iv.ekOverride !== '' ? f2(iv.ekOverride) : ''}" placeholder="leer = Summe der Positionen">
                            <div style="font-size:11.5px;color:var(--text-muted);margin-top:3px;">Wenn hier etwas steht, gilt dieser Betrag statt der Positionen – z. B. laut Lieferantenrechnung.</div>
                        </div>`,
                        async (o2) => {
                            const ovr = o2.querySelector('#rgOverride').value.trim();
                            const ovrN = num(ovr);
                            if (ovr && !(ovrN >= 0)) { showToast('Einkauf gesamt: bitte eine Zahl eingeben.', 'error'); return; }
                            if (offer) {
                                const cur = await db.get('offers', offer.id);
                                let geaendert = false;
                                o2.querySelectorAll('.rg-in input').forEach(inp => {
                                    if (inp.value.trim() === inp.dataset.alt) return;           // unverändert
                                    const v = num(inp.value); const i = Number(inp.dataset.i);
                                    if (!cur?.positions?.[i]) return;
                                    if (inp.value.trim() === '') { delete cur.positions[i].purchasePriceNet; geaendert = true; }
                                    else if (v >= 0) { cur.positions[i].purchasePriceNet = Math.round(v / UST * 10000) / 10000; geaendert = true; }   // Eingabe mit USt. -> netto speichern
                                });
                                if (geaendert && cur) await db.put('offers', cur);
                            }
                            const ivCur = await db.get('invoices', invoiceId);
                            if (ivCur) {
                                const neu = ovr ? Math.round(ovrN * 100) / 100 : null;
                                const alt = ivCur.ekOverride != null && ivCur.ekOverride !== '' ? Number(ivCur.ekOverride) : null;
                                if (neu !== alt) { ivCur.ekOverride = neu; await db.put('invoices', ivCur); }
                            }
                            o2.remove();
                            showToast('Einkauf für diesen Auftrag gespeichert.', 'success');
                            if (app.currentPage === 'invoices' || app.currentPage === 'finanzuebersicht') app.navigate(app.currentPage);
                        }, null, { wide: true });
                    const sv = ov?.querySelector('.save-btn'); if (sv) sv.textContent = 'Speichern';

                    // Live-Rechnung mit offerProfitCore auf einer Kopie
                    const rechne = () => {
                        const kopie = offer ? JSON.parse(JSON.stringify(offer)) : null;
                        ov.querySelectorAll('.rg-in input').forEach(inp => {
                            const i = Number(inp.dataset.i), v = num(inp.value), qty = Number(kopie?.positions?.[i]?.quantity) || 0;
                            if (!kopie?.positions?.[i]) return;
                            if (inp.value.trim() !== '' && v >= 0) kopie.positions[i].purchasePriceNet = v / UST;
                            else if (inp.value.trim() === '') delete kopie.positions[i].purchasePriceNet;
                            const tot = ov.querySelector(`[data-tot="${i}"]`);
                            if (tot) tot.textContent = (inp.value.trim() !== '' && v >= 0) ? formatCurrency(v * qty) : '–';
                        });
                        const ovr = num(ov.querySelector('#rgOverride').value);
                        const tmpIv = { ...iv, ekOverride: ov.querySelector('#rgOverride').value.trim() !== '' && ovr >= 0 ? ovr : null };
                        const G = gewinnVon(tmpIv, kopie, materials, dd);
                        ov.querySelector('#rgEk').textContent = G ? formatCurrency(G.ek) + (G.hatOverride ? ' (von Hand)' : '') : '–';
                        const g = ov.querySelector('#rgGewinn');
                        g.textContent = G ? formatCurrency(G.gewinn) : '–';
                        g.style.color = G && G.gewinn < 0 ? 'var(--danger)' : 'var(--success)';
                    };
                    ov.querySelectorAll('.rg-in input, #rgOverride').forEach(el => el.addEventListener('input', rechne));
                    rechne();
                },
            });
        })();
