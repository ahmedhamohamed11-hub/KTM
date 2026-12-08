        // ============================================================
        // ====== BEDIENUNG: Heute-Bereich, Projekt-Zentrale, Handy-Karten
        // ============================================================
        // Füllt Platzhalter, die die Seiten-Renderer setzen:
        //   <div data-ktm-heute>                 (Dashboard)
        //   <div data-ktm-zentrale="<projektId>"> (Projektdetail)
        // und gibt Tabellen auf dem Handy Spaltenbeschriftungen (Karten-Ansicht per CSS).
        (function () {
            const E = v => escapeHtml(v == null ? '' : String(v));
            const heute = () => toLocalDateString(new Date());

            async function fillHeute(el) {
                el.dataset.done = '1';
                const [events, customers, projects, invoices, maintenance, offers] = await Promise.all(
                    ['events', 'customers', 'projects', 'invoices', 'maintenance', 'offers'].map(s => db.getAll(s)));
                const cById = new Map(customers.map(c => [String(c.id), c])), pById = new Map(projects.map(p => [String(p.id), p]));
                const t = heute();
                const evs = events.filter(e => e.date === t).sort((a, b) => String(a.time || '99').localeCompare(String(b.time || '99')));
                const mahn = invoices.filter(iv => invoiceStatus(iv) !== 'Storniert' && invoiceOpen(iv) > 0.004 && iv.dueDate && iv.dueDate < t).length;
                const in7 = new Date(); in7.setDate(in7.getDate() + 7);
                const wart = maintenance.filter(m => m.nextDue && new Date(m.nextDue) <= in7).length;
                const sieben = new Date(); sieben.setDate(sieben.getDate() - 7);
                const nach = offers.filter(o => !['Auftrag erhalten', 'Abgelehnt', 'Storniert'].includes(o.status || 'Angebot offen') && new Date(o.createdAt || 0) < sieben).length;
                const chip = (n, txt, fn) => n ? `<button type="button" class="ktm-today-chip" onclick="${fn}">${n} ${txt}</button>` : '';
                const name = e => { const p = e.projectId != null ? pById.get(String(e.projectId)) : null; const c = cById.get(String(e.customerId ?? p?.customerId)); return c ? `${c.firstName || ''} ${c.lastName || ''}`.trim() : (p?.title || ''); };
                el.innerHTML = `<section class="ktm-today">
                    <div class="ktm-today-head"><strong>Heute · ${new Date().toLocaleDateString('de-AT', { weekday: 'long', day: 'numeric', month: 'long' })}</strong>
                        ${evs.length ? `<button type="button" class="btn btn-sm btn-primary" onclick="app.tagesroute()">🧭 Route</button>` : ''}
                        <button type="button" class="btn btn-sm btn-outline" onclick="app.openEventModal(null, '${t}')">+ Termin</button></div>
                    <div class="ktm-today-list">${evs.map(e => `<div class="ktm-today-ev" onclick="app.openEventModal(${idJS(e.id)})"><b>${E(e.time || '–')}</b><span>${E(e.title)}</span><small>${E(name(e))}</small></div>`).join('')
                        || '<div class="ktm-today-empty">Heute keine Termine.</div>'}</div>
                    ${document.querySelector('.todo-center') ? '' : `<div class="ktm-today-chips">${chip(mahn, 'überfällige Rechnung' + (mahn > 1 ? 'en' : '') + ' mahnen', 'app.openMahnliste()')}${chip(wart, 'Wartung' + (wart > 1 ? 'en' : '') + ' fällig', 'app.openTerminliste()')}${chip(nach, 'Angebot' + (nach > 1 ? 'e' : '') + ' nachhaken', 'app.openNachhakListe()')}</div>`}
                </section>`;
            }

            async function fillZentrale(el) {
                el.dataset.done = '1';
                const pid = el.dataset.ktmZentrale;
                const [offers, orders, invoices, projects] = await Promise.all([db.getAll('offers'), db.getAll('orders'), db.getAll('invoices'), db.getAll('projects')]);
                const project = projects.find(p => String(p.id) === String(pid));
                if (!project) return;
                const same = x => String(x.projectId) === String(project.id);
                const of = offers.filter(same), or = orders.filter(same), offerIds = new Set(of.map(o => String(o.id)));
                const iv = invoices.filter(i => invoiceStatus(i) !== 'Storniert' && (same(i) || offerIds.has(String(i.offerId))));
                const auftrag = of.find(o => o.status === 'Auftrag erhalten') || null;
                const survey = project.survey && Object.values(project.survey).some(v => v !== '' && v != null && v !== false);
                const bezahlt = iv.length && iv.every(i => invoiceStatus(i) === 'Bezahlt');
                const stages = [
                    ['Besichtigung', survey || of.length > 0],
                    ['Angebot', of.length > 0],
                    ['Auftrag', !!auftrag],
                    ['Bestellt', or.some(o => ['Bestellt', 'Geliefert'].includes(o.status))],
                    ['Material da', or.some(o => o.status === 'Geliefert') || of.some(o => o.stockBooked)],
                    ['Rechnung', iv.length > 0],
                    ['Bezahlt', !!bezahlt],
                ];
                const zeiten = Array.isArray(project.zeiten) ? project.zeiten : [];
                const std = zeiten.reduce((s, z) => s + (Number(z.hours) || 0), 0), km = zeiten.reduce((s, z) => s + (Number(z.km) || 0), 0);
                const paid = iv.reduce((s, i) => s + invoicePaid(i), 0), open = iv.reduce((s, i) => s + invoiceOpen(i), 0);
                const ref = auftrag || of[of.length - 1];
                el.innerHTML = `<section class="detail-section ktm-zentrale">
                    <div class="ktm-stages">${stages.map(([n, ok], i) => `<div class="ktm-stage ${ok ? 'ok' : ''}"><span>${ok ? '✓' : i + 1}</span><small>${n}</small></div>`).join('')}</div>
                    <div class="ktm-zcards">
                        <div class="ktm-zcard"><strong>Rechnung & Zahlung</strong>
                            ${iv.length ? `<span>bezahlt ${formatCurrency(paid)}${open > 0.004 ? ` · <b style="color:var(--danger);">offen ${formatCurrency(open)}</b>` : ' · ✓ alles bezahlt'}</span>
                                ${iv.map(i => `<button type="button" class="btn btn-sm btn-outline" onclick="app.foInvoice(${idJS(i.id)})">${E(i.invoiceNumber)} · ${E(invoiceStatus(i))}</button>`).join('')}`
                            : ref ? `<span>Noch keine Rechnung.</span><button type="button" class="btn btn-sm btn-outline" onclick="app.createInvoiceFromOffer(${idJS(ref.id)})">🧾 Rechnung aus ${E(ref.offerNumber)}</button>` : '<span>Noch kein Angebot.</span>'}
                        </div>
                        <div class="ktm-zcard"><strong>Zeiten & Gewinn</strong>
                            <span>${std ? `${String(Math.round(std * 10) / 10).replace('.', ',')} Std.${km ? ' · ' + Math.round(km) + ' km' : ''}` : 'Noch keine Zeiten erfasst.'}</span>
                            ${ref ? `<button type="button" class="btn btn-sm btn-outline" onclick="app.openNachkalkulation(${idJS(ref.id)})">⏱ Zeiten / Nachkalkulation</button>` : ''}
                        </div>
                        <div class="ktm-zcard"><strong>Material & Lager</strong>
                            <span>${or.length ? or.length + ' Bestellung' + (or.length > 1 ? 'en' : '') : 'Noch nichts bestellt.'}${ref?.stockBooked ? ' · vom Lager abgebucht' : ''}</span>
                            ${ref ? `<button type="button" class="btn btn-sm btn-outline" onclick="app.bestellenJeLieferant(${idJS(ref.id)})">🛒 Bestellen je Lieferant</button>
                            <button type="button" class="btn btn-sm btn-outline" onclick="app.lagerAbbuchen(${idJS(ref.id)})">📦 Vom Lager abbuchen</button>` : ''}
                        </div>
                    </div></section>`;
            }

            // Handy: jede Tabellenzelle bekommt ihre Spaltenüberschrift (für die Karten-Ansicht)
            function labelTables(root) {
                root.querySelectorAll('.table-container table:not([data-ktm-lbl])').forEach(t => {
                    t.dataset.ktmLbl = '1';
                    const heads = [...t.querySelectorAll('thead th')].map(th => th.textContent.trim());
                    if (!heads.length) return;
                    t.querySelectorAll('tbody tr').forEach(tr => [...tr.children].forEach((td, i) => { if (heads[i] && !td.hasAttribute('colspan')) td.dataset.label = heads[i]; }));
                });
            }

            function scan() {
                const area = document.getElementById('contentArea'); if (!area) return;
                area.querySelectorAll('[data-ktm-heute]:not([data-done])').forEach(el => fillHeute(el).catch(e => console.warn('Heute:', e)));
                area.querySelectorAll('[data-ktm-zentrale]:not([data-done])').forEach(el => fillZentrale(el).catch(e => console.warn('Projekt-Zentrale:', e)));
                labelTables(area);
            }
            document.addEventListener('DOMContentLoaded', () => {
                const area = document.getElementById('contentArea'); if (!area) return;
                let t = null;
                new MutationObserver(() => { clearTimeout(t); t = setTimeout(scan, 30); }).observe(area, { childList: true, subtree: true });
                scan();
            });
        })();
