        // ============================================================
        // ====== AUTOMATISCHE PRÜFUNG: EK-Fehler, Angebotsstatus, Kupfer
        // ============================================================
        // 1. EK-Verdacht: Am Angebot gespeicherter EK (purchasePriceNet) ist praktisch
        //    der Listenpreis, obwohl laut Materialstamm/Rabatt ein deutlich kleinerer EK
        //    gilt. Wird NUR angezeigt; korrigiert wird erst nach Bestätigung.
        //    Rechnet mit den zentralen Funktionen ktmCatalogPrice / ekPerSalesUnit /
        //    offerProfitCore – keine eigene Preislogik.
        // 2. Angebote mit Rechnung bekommen den Status „Auftrag erhalten“.
        // 3. Kupferrohr: ein fester Einkaufsrabatt für alle Kupferrohre.
        (function () {
            const E = v => escapeHtml(v == null ? '' : String(v));
            const fmt = n => formatCurrency(Number(n) || 0);

            function ekVerdacht(o, byId, dd) {
                const out = [];
                (o.positions || []).forEach((p, i) => {
                    if (isLaborPos(p) || !(Number(p.quantity) > 0)) return;
                    const raw = p.purchasePriceNet; const snap = Number(raw);
                    if (raw == null || String(raw).trim() === '' || !(snap > 0)) return;
                    const m = p.materialId != null ? byId.get(String(p.materialId)) : null;
                    if (!m) return;
                    const unit = p.unit || m.unit || 'Stk';
                    const list = window.ktmCatalogPrice ? window.ktmCatalogPrice(m, dd, 0, unit).listNet : null;
                    const calc = ekPerSalesUnit(m, dd, unit);
                    if (!(list > 0) || !calc.known || !(calc.ek > 0)) return;
                    // gespeicherter EK ≈ Listenpreis (auch Listenpreis ohne +3 % Anpassung) und Rechnung sagt deutlich weniger
                    if (snap >= list / 1.035 - 0.01 && calc.ek < snap * 0.85)
                        out.push({ i, name: p.name || m.name, qty: Number(p.quantity) || 0, alt: snap, neu: Math.round(calc.ek * 100) / 100, list });
                });
                return out;
            }

            let cache = null, cacheAt = 0;
            async function daten() {
                if (cache && Date.now() - cacheAt < 1500) return cache;
                const [mats, dd, invoices] = await Promise.all([db.getAll('materials'), getDealerDiscounts(), db.getAll('invoices')]);
                cache = { byId: new Map(mats.map(m => [String(m.id), m])), mats, dd, invoices }; cacheAt = Date.now();
                return cache;
            }

            async function fillEkCheck(el) {
                el.dataset.done = '1';
                const o = await db.get('offers', el.dataset.ktmEkcheck) || (await db.getAll('offers')).find(x => String(x.id) === el.dataset.ktmEkcheck);
                if (!o) return;
                const { byId, dd } = await daten();
                const v = ekVerdacht(o, byId, dd);
                if (v.length) el.innerHTML = `<button type="button" class="btn btn-sm btn-warning" style="margin-top:4px;" onclick="event.stopPropagation();app.ekKorrektur(${idJS(o.id)})">⚠ EK prüfen (${v.length})</button>`;
            }

            // Angebote, zu denen es eine (nicht stornierte) Rechnung gibt -> „Auftrag erhalten“
            let statusLauf = 0;
            async function statusAbgleich() {
                if (Date.now() - statusLauf < 3000) return; statusLauf = Date.now();
                const [offers, invoices] = await Promise.all([db.getAll('offers'), db.getAll('invoices')]);
                const mitRe = new Set(invoices.filter(i => invoiceStatus(i) !== 'Storniert' && i.offerId != null).map(i => String(i.offerId)));
                let n = 0;
                for (const o of offers) {
                    if (mitRe.has(String(o.id)) && (!o.status || o.status === 'Angebot offen')) { o.status = 'Auftrag erhalten'; await db.put('offers', o); n++; }
                }
                if (n && app.currentPage === 'offers') app.navigate('offers');
            }

            const istKupfer = m => /kupferrohr|kältekupfer|kaeltekupfer/i.test(m.name || '') && !/zubeh|bogen|muffe|nippel|reduz|isolierschlauch/i.test(m.name || '');

            async function fillPruef(el) {
                el.dataset.done = '1';
                cache = null;
                const { byId, dd, mats } = await daten();
                const offers = await db.getAll('offers');
                const ek = offers.filter(o => ekVerdacht(o, byId, dd).length);
                const kupfer = mats.filter(m => istKupfer(m) && /daikin|lg|samsung|toshiba|hisense|bosch/i.test(m.manufacturer || ''));
                // gleiche Zählung wie die Seite „Katalog-Dubletten“ (nur aktive bzw. zu prüfende Einträge)
                let dub = 0;
                try {
                    const cat = await window.ktmMaterialCatalog?.load();
                    if (cat && window.ktmCatalogAudit?.duplicateGroups)
                        dub = window.ktmCatalogAudit.duplicateGroups(mats).filter(g => g.every(cat.isActive) || g.some(m => cat.needsReview(m, 'list'))).length;
                } catch (e) { dub = 0; }
                const items = [];
                if (ek.length) items.push(`<div class="todo-item over" onclick="app.ekVerdachtListe()"><span class="todo-ico">💶</span><div class="todo-txt"><strong>${ek.length} Angebot${ek.length > 1 ? 'e' : ''} mit falschem Einkaufspreis</strong><span>EK = Listenpreis gespeichert · Gewinn zu niedrig · tippen zum Prüfen</span></div><span class="todo-arrow">›</span></div>`);
                if (kupfer.length) items.push(`<div class="todo-item soon" onclick="app.kupferRabatt()"><span class="todo-ico">🧵</span><div class="todo-txt"><strong>Kupferrohr-Einkauf festlegen</strong><span>${kupfer.length} Kupferrohre laufen über einen Geräte-Markenrabatt · einmal Rabatt eintragen</span></div><span class="todo-arrow">›</span></div>`);
                if (dub) items.push(`<div class="todo-item info" onclick="app.navigate('katalogDuplikate')"><span class="todo-ico">🗂</span><div class="todo-txt"><strong>${dub} doppelte Katalogeinträge</strong><span>zusammenführen · tippen</span></div><span class="todo-arrow">›</span></div>`);
                el.innerHTML = items.length ? `<div class="todo-center"><div class="todo-head">Automatisch geprüft</div>${items.join('')}</div>` : '';
            }

            Object.assign(app, {
                async ekVerdachtListe() {
                    const { byId, dd } = await daten();
                    const offers = (await db.getAll('offers')).map(o => ({ o, v: ekVerdacht(o, byId, dd) })).filter(x => x.v.length);
                    document.querySelectorAll('.modal-overlay').forEach(x => x.remove());
                    showModal('Angebote mit falschem Einkaufspreis', `<div class="fo-list">${offers.map(({ o, v }) => `<div class="fo-row" onclick="app.ekKorrektur(${idJS(o.id)})"><div class="fo-row-main"><div class="fo-row-title">${E(o.offerNumber)} · ${E(o.status || 'Angebot offen')}</div><div class="fo-row-sub">${v.map(x => E(x.name)).join(', ')}</div></div><div class="fo-row-amount">›</div></div>`).join('') || '<div class="empty-note">Alles in Ordnung.</div>'}</div>`, null, null, { wide: true });
                },

                async ekKorrektur(offerId) {
                    const o = await db.get('offers', offerId); if (!o) return;
                    cache = null;
                    const { byId, dd, mats } = await daten();
                    const v = ekVerdacht(o, byId, dd);
                    if (!v.length) { showToast('Einkaufspreise dieses Angebots passen.', 'success'); return; }
                    const vor = offerProfitCore(o, mats, dd);
                    const neu = JSON.parse(JSON.stringify(o));
                    v.forEach(x => { neu.positions[x.i].purchasePriceNet = x.neu; });
                    const nach = offerProfitCore(neu, mats, dd);
                    const inv = (await db.getAll('invoices')).find(i => String(i.offerId) === String(o.id) && invoiceStatus(i) !== 'Storniert');
                    document.querySelectorAll('.modal-overlay').forEach(x => x.remove());
                    const ov = showModal(`Einkaufspreise prüfen – ${E(o.offerNumber)}`, `
                        <div style="font-size:12.5px;color:var(--text-muted);margin-bottom:8px;">Bei diesen Positionen ist als Einkauf fast der Listenpreis gespeichert. Laut Materialstamm und Rabatt gilt der neue Wert.</div>
                        <div class="fo-list">${v.map(x => `<div class="fo-row" style="cursor:default;"><div class="fo-row-main"><div class="fo-row-title">${E(x.name)}</div><div class="fo-row-sub">${x.qty} × · Listenpreis ${fmt(x.list)}</div></div><div class="fo-row-amount">${fmt(x.alt)} → <b style="color:var(--success);">${fmt(x.neu)}</b></div></div>`).join('')}</div>
                        <div style="display:flex;justify-content:space-between;padding:8px 2px;border-top:1px solid var(--border);margin-top:8px;font-size:13px;"><span>Gewinn bisher</span><b>${fmt(vor.profit)}</b></div>
                        <div style="display:flex;justify-content:space-between;padding:8px 2px;border-top:1px solid var(--border);font-size:14px;"><span>Gewinn nach Korrektur</span><b style="color:var(--success);">${fmt(nach.profit)}</b></div>
                        ${inv && inv.ekOverride != null && inv.ekOverride !== '' ? `<div class="kl-hinweis" style="margin-top:8px;">In der Finanzübersicht gilt für Rechnung ${E(inv.invoiceNumber)} dein von Hand eingetragener Einkauf von ${fmt(inv.ekOverride)} – der bleibt unverändert.</div>` : ''}`,
                        async (o2) => {
                            const cur = await db.get('offers', offerId); if (!cur) return;
                            v.forEach(x => { if (cur.positions?.[x.i]) cur.positions[x.i].purchasePriceNet = x.neu; });
                            await db.put('offers', cur);
                            cache = null; o2.remove();
                            showToast('Einkaufspreise korrigiert.', 'success');
                            app.navigate(app.currentPage || 'offers');
                        });
                    const sv = ov?.querySelector('.save-btn'); if (sv) sv.textContent = 'Korrigieren';
                },

                async kupferRabatt() {
                    const mats = (await db.getAll('materials')).filter(istKupfer);
                    const dd = await getDealerDiscounts();
                    const akt = dd['Kupferrohr'];
                    document.querySelectorAll('.modal-overlay').forEach(x => x.remove());
                    const ov = showModal('Kupferrohr – Einkaufsrabatt', `
                        <div class="form-group"><label>Dein Rabatt auf den Listenpreis (%)</label><input type="text" inputmode="decimal" id="kuR" value="${akt != null ? E(akt) : ''}" placeholder="z. B. 40"></div>
                        <div style="font-size:12px;color:var(--text-muted);margin-bottom:8px;">Gilt für alle ${mats.length} Kupferrohre unten. Der falsche Hersteller (z. B. „Daikin“) wird auf „Kupferrohr“ gesetzt, einzeln eingetragene Einkaufspreise werden durch den Rabatt ersetzt. Bestehende Angebote behalten ihren gespeicherten Einkauf.</div>
                        <div class="fo-list" style="max-height:40vh;overflow:auto;">${mats.map(m => `<div class="fo-row" style="cursor:default;"><div class="fo-row-main"><div class="fo-row-title" style="font-size:12.5px;">${E(m.name)}</div><div class="fo-row-sub">Liste ${fmt(m.sellingPrice)} / ${E(m.unit)} · Hersteller ${E(m.manufacturer || '–')} · EK bisher ${Number(m.purchasePrice) > 0 ? fmt(m.purchasePrice) : 'über Rabatt'}</div></div></div>`).join('')}</div>`,
                        async (o2) => {
                            const r = parseFloat(String(o2.querySelector('#kuR').value).replace(',', '.'));
                            if (!(r >= 0 && r < 100)) { showToast('Bitte einen Rabatt zwischen 0 und 99 % eingeben.', 'error'); return; }
                            const raw = await getSetting('dealerDiscounts', '');
                            let next = {}; try { next = raw ? JSON.parse(raw) : {}; } catch { next = {}; }
                            next['Kupferrohr'] = r;
                            await setSetting('dealerDiscounts', JSON.stringify(next));
                            window.__ktmDealerDiscounts = null;
                            for (const m of mats) {
                                const cur = await db.get('materials', m.id); if (!cur) continue;
                                cur.manufacturer = 'Kupferrohr'; cur.purchasePrice = 0; cur.dealerDiscount = null;
                                await db.put('materials', cur);
                            }
                            cache = null; o2.remove();
                            showToast(`Kupferrohr: ${r} % Rabatt für ${mats.length} Artikel gesetzt.`, 'success');
                            app.navigate(app.currentPage || 'dashboard');
                        });
                    const sv = ov?.querySelector('.save-btn'); if (sv) sv.textContent = 'Für alle übernehmen';
                },
            });

            function scan() {
                const area = document.getElementById('contentArea'); if (!area) return;
                area.querySelectorAll('[data-ktm-ekcheck]:not([data-done])').forEach(el => fillEkCheck(el).catch(e => console.warn('EK-Prüfung:', e)));
                area.querySelectorAll('[data-ktm-pruef]:not([data-done])').forEach(el => fillPruef(el).catch(e => console.warn('Prüfung:', e)));
                if (app.currentPage === 'offers' || app.currentPage === 'dashboard') statusAbgleich().catch(e => console.warn('Status-Abgleich:', e));
            }
            document.addEventListener('DOMContentLoaded', () => {
                const area = document.getElementById('contentArea'); if (!area) return;
                let t = null;
                new MutationObserver(() => { clearTimeout(t); t = setTimeout(scan, 60); }).observe(area, { childList: true, subtree: true });
            });
            window.ktmEkVerdacht = ekVerdacht;
        })();
