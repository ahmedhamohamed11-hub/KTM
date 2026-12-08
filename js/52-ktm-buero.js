        // ============================================================
        // ====== EXPORT FÜR DEN STEUERBERATER + KONTOAUSZUG-ABGLEICH ==
        // ============================================================
        // Export: Excel-Datei mit Rechnungen, Zahlungseingängen und eigenen Posten
        // für einen Zeitraum. Rechnet nichts neu – nimmt die gespeicherten Beträge.
        // Kontoauszug: Bank-CSV einlesen, Eingänge den offenen Rechnungen zuordnen
        // (Rechnungsnummer im Text oder Betrag = offener Betrag). Gebucht wird erst,
        // wenn der Benutzer die Vorschläge bestätigt.

        function buNum(v) {
            if (v == null) return NaN;
            let s = String(v).trim().replace(/\s|€|EUR/gi, '');
            if (/^-?[\d.]+,\d+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');      // 1.234,56
            else if (/^-?[\d,]+\.\d+$/.test(s)) s = s.replace(/,/g, '');                   // 1,234.56
            else s = s.replace(',', '.');
            return parseFloat(s);
        }
        function buDate(v) {
            const s = String(v || '').trim();
            let m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})/);
            if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
            m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
            return m ? `${m[1]}-${m[2]}-${m[3]}` : '';
        }
        function buCsv(text) {
            const first = text.split(/\r?\n/).find(l => l.trim()) || '';
            const sep = [';', '\t', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0];
            const rows = []; let row = [], cell = '', q = false;
            for (let i = 0; i < text.length; i++) {
                const ch = text[i];
                if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
                else if (ch === '"') q = true;
                else if (ch === sep) { row.push(cell); cell = ''; }
                else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); if (row.some(c => c.trim())) rows.push(row); row = []; cell = ''; }
                else cell += ch;
            }
            row.push(cell); if (row.some(c => c.trim())) rows.push(row);
            return rows;
        }

        Object.assign(app, {
            // ---------- Export ----------
            openSteuerExport() {
                const y = new Date().getFullYear(), mo = new Date().getMonth();
                const q = Math.floor(mo / 3) + 1;
                const opts = [];
                for (let i = 0; i < 12; i++) { const d = new Date(y, mo - i, 1); opts.push([`m:${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, d.toLocaleDateString('de-AT', { month: 'long', year: 'numeric' })]); }
                for (let i = 0; i < 6; i++) { let qq = q - i, yy = y; while (qq < 1) { qq += 4; yy--; } opts.push([`q:${yy}-${qq}`, `${qq}. Quartal ${yy}`]); }
                opts.push([`y:${y}`, `Jahr ${y}`], [`y:${y - 1}`, `Jahr ${y - 1}`]);
                const ov = showModal('Export für den Steuerberater', `
                    <div class="form-group"><label>Zeitraum</label><select id="buZeit">${opts.map(([v, t]) => `<option value="${v}">${escapeHtml(t)}</option>`).join('')}</select></div>
                    <div style="font-size:12px;color:var(--text-muted);">Excel-Datei mit den Blättern <b>Rechnungen</b> (nach Rechnungsdatum), <b>Zahlungseingänge</b> (nach Zahlungsdatum), <b>Eigene Posten</b> und <b>Übersicht</b>.</div>`,
                    async (o) => { await app.exportSteuer(o.querySelector('#buZeit').value); o.remove(); });
                const sv = ov?.querySelector('.save-btn'); if (sv) sv.textContent = 'Excel erstellen';
            },

            async exportSteuer(zeit) {
                if (typeof XLSX === 'undefined') { showToast('Excel-Bibliothek nicht geladen (Internet nötig).', 'error'); return; }
                const [art, wert] = zeit.split(':');
                let von, bis, name;
                if (art === 'm') { const [yy, mm] = wert.split('-').map(Number); von = new Date(yy, mm - 1, 1); bis = new Date(yy, mm, 0); name = wert; }
                else if (art === 'q') { const [yy, qq] = wert.split('-').map(Number); von = new Date(yy, (qq - 1) * 3, 1); bis = new Date(yy, qq * 3, 0); name = `${yy}-Q${qq}`; }
                else { const yy = Number(wert); von = new Date(yy, 0, 1); bis = new Date(yy, 11, 31); name = String(yy); }
                const vS = toLocalDateString(von), bS = toLocalDateString(bis);
                const inZ = d => { const s = String(d || '').slice(0, 10); return s >= vS && s <= bS; };
                const [invoices, customers] = await Promise.all([db.getAll('invoices'), db.getAll('customers')]);
                const cById = new Map(customers.map(c => [String(c.id), c]));
                const kunde = iv => { const c = cById.get(String(iv.customerId)); return c ? `${c.firstName || ''} ${c.lastName || ''}`.trim() || c.company || '' : ''; };
                const r2 = v => Math.round((Number(v) || 0) * 100) / 100;

                const re = [['Rechnungsnr.', 'Datum', 'Kunde', 'Betrag ohne USt.', 'USt.', 'Rechnungsbetrag', 'bezahlt', 'offen', 'Status']];
                let sumRe = 0;
                for (const iv of invoices.filter(iv => inZ(iv.date)).sort((a, b) => String(a.date).localeCompare(String(b.date)))) {
                    const st = invoiceStatus(iv);
                    re.push([iv.invoiceNumber || '', iv.date || '', kunde(iv), iv.subtotal != null ? r2(iv.subtotal) : '', iv.vatAmount != null ? r2(iv.vatAmount) : '', r2(iv.totalPrice), r2(invoicePaid(iv)), r2(invoiceOpen(iv)), st]);
                    if (st !== 'Storniert') sumRe += Number(iv.totalPrice) || 0;
                }
                const za = [['Datum', 'Rechnungsnr.', 'Kunde', 'Betrag', 'Notiz']];
                let sumZa = 0;
                const zl = [];
                for (const iv of invoices) for (const p of (iv.payments || [])) if (inZ(p.date)) zl.push([p.date, iv.invoiceNumber || '', kunde(iv), r2(p.amount), p.note || '']);
                zl.sort((a, b) => String(a[0]).localeCompare(String(b[0]))).forEach(z => { za.push(z); sumZa += z[3]; });
                const entries = (await getFinanceEntries()).filter(e => inZ(e.date)).sort((a, b) => String(a.date).localeCompare(String(b.date)));
                const ep = [['Datum', 'Bezeichnung', 'Art', 'Kategorie', 'Betrag', 'Hinweis']];
                let ein = 0, aus = 0;
                for (const e of entries) {
                    const artT = e.type === 'ausgabe' ? 'Ausgabe' : e.type === 'ruecklage' ? 'Rücklage' : 'Einnahme';
                    const hinweis = e.type === 'ausgabe' && e.onCredit ? (e.paid ? 'auf Zeit – bezahlt' : 'auf Zeit – noch offen') : '';
                    ep.push([e.date || '', e.label || '', artT, e.category || '', r2(e.amount), hinweis]);
                    if (e.type === 'einnahme') ein += Number(e.amount) || 0;
                    if (e.type === 'ausgabe' && (!e.onCredit || e.paid)) aus += Number(e.amount) || 0;
                }
                const ue = [['Zeitraum', `${formatDate(vS)} – ${formatDate(bS)}`], [], ['Rechnungen (ohne stornierte)', r2(sumRe)], ['Zahlungseingänge auf Rechnungen', r2(sumZa)],
                    ['Eigene Posten – Einnahmen', r2(ein)], ['Eigene Posten – Ausgaben (bezahlt)', r2(aus)], [], ['Erstellt', new Date().toLocaleString('de-AT')]];
                const wb = XLSX.utils.book_new();
                const add = (rows, n, w) => { const ws = XLSX.utils.aoa_to_sheet(rows); ws['!cols'] = w.map(x => ({ wch: x })); XLSX.utils.book_append_sheet(wb, ws, n); };
                add(ue, 'Übersicht', [36, 26]);
                add(re, 'Rechnungen', [14, 12, 26, 16, 12, 16, 12, 12, 12]);
                add(za, 'Zahlungseingänge', [12, 14, 26, 12, 30]);
                add(ep, 'Eigene Posten', [12, 30, 12, 16, 12, 22]);
                XLSX.writeFile(wb, `KTM_Steuerberater_${name}.xlsx`);
                showToast('Excel-Datei erstellt.', 'success');
            },

            // ---------- Kontoauszug ----------
            openBankAbgleich() {
                const ov = showModal('Kontoauszug abgleichen', `
                    <div style="font-size:12.5px;margin-bottom:10px;">Lade den Kontoauszug als <b>CSV</b> aus dem Online-Banking (z. B. George, Raiffeisen ELBA). Die App sucht Eingänge, die zu offenen Rechnungen passen – gebucht wird erst nach deiner Bestätigung.</div>
                    <input type="file" id="buFile" accept=".csv,.txt,text/csv">
                    <div id="buOut" style="margin-top:12px;"></div>`, null, null, { wide: true });
                ov.querySelector('#buFile').addEventListener('change', async (ev) => {
                    const f = ev.target.files[0]; if (!f) return;
                    const buf = await f.arrayBuffer();
                    let text = new TextDecoder('utf-8').decode(buf);
                    if (text.includes('�')) text = new TextDecoder('windows-1252').decode(buf);
                    await app.bankVorschlaege(text, ov.querySelector('#buOut'));
                });
            },

            async bankVorschlaege(text, out) {
                const rows = buCsv(text.replace(/^﻿/, ''));
                if (rows.length < 2) { out.innerHTML = '<div class="empty-note">Keine Daten in der Datei gefunden.</div>'; return; }
                const head = rows[0].map(h => h.trim().toLowerCase());
                const col = (...keys) => head.findIndex(h => keys.some(k => h.includes(k)));
                let iDate = col('buchungsdatum', 'valuta', 'datum', 'date');
                let iAmt = col('betrag', 'amount', 'umsatz');
                const iTxt = head.map((h, i) => i).filter(i => /zweck|text|beschreib|auftrag|partner|name|referenz|empf|zahlungs|details/.test(head[i]));
                const body = rows.slice(1);
                if (iDate < 0) iDate = head.findIndex((_, i) => body.slice(0, 5).every(r => buDate(r[i])));
                if (iAmt < 0) iAmt = head.findIndex((_, i) => i !== iDate && body.slice(0, 5).every(r => Number.isFinite(buNum(r[i]))));
                if (iDate < 0 || iAmt < 0) { out.innerHTML = '<div class="empty-note">Spalten für Datum oder Betrag nicht erkannt. Bitte den CSV-Export mit Kopfzeile verwenden.</div>'; return; }
                const [invoices, customers] = await Promise.all([db.getAll('invoices'), db.getAll('customers')]);
                const cById = new Map(customers.map(c => [String(c.id), c]));
                const offen = invoices.filter(iv => invoiceStatus(iv) !== 'Storniert' && invoiceOpen(iv) > 0.004);
                const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                const vor = [];
                for (const r of body) {
                    const amt = buNum(r[iAmt]), date = buDate(r[iDate]);
                    if (!(amt > 0) || !date) continue;
                    const txt = (iTxt.length ? iTxt : r.map((_, i) => i)).map(i => r[i] || '').join(' ');
                    const nt = norm(txt);
                    const bereits = invoices.some(iv => (iv.payments || []).some(p => String(p.date) === date && Math.abs((Number(p.amount) || 0) - amt) < 0.01));
                    let iv = offen.find(iv => iv.invoiceNumber && nt.includes(norm(iv.invoiceNumber)));
                    let grund = iv ? 'Rechnungsnummer im Text' : '';
                    if (!iv) {
                        const gleich = offen.filter(iv => Math.abs(invoiceOpen(iv) - amt) < 0.01);
                        const mitName = gleich.filter(iv => { const c = cById.get(String(iv.customerId)); return c && c.lastName && nt.includes(norm(c.lastName)); });
                        if (mitName.length === 1) { iv = mitName[0]; grund = 'Betrag und Name passen'; }
                        else if (gleich.length === 1) { iv = gleich[0]; grund = 'Betrag passt'; }
                    }
                    vor.push({ amt, date, txt: txt.trim().slice(0, 140), iv, grund, bereits });
                }
                if (!vor.length) { out.innerHTML = '<div class="empty-note">Keine Zahlungseingänge in der Datei.</div>'; return; }
                window.__buVor = vor;
                const kname = iv => { const c = cById.get(String(iv.customerId)); return c ? `${c.firstName || ''} ${c.lastName || ''}`.trim() : ''; };
                out.innerHTML = `<div class="fo-list">${vor.map((v, i) => `
                    <label class="fo-row" style="cursor:pointer;align-items:flex-start;">
                        <input type="checkbox" data-bu="${i}" ${v.iv && !v.bereits ? 'checked' : ''} ${v.iv && !v.bereits ? '' : 'disabled'} style="margin-top:4px;">
                        <div class="fo-row-main" style="flex:1;">
                            <div class="fo-row-title">${formatDate(v.date)} · ${formatCurrency(v.amt)}</div>
                            <div class="fo-row-sub">${escapeHtml(v.txt)}</div>
                            <div class="fo-row-sub" style="color:${v.bereits ? 'var(--text-muted)' : v.iv ? 'var(--success)' : 'var(--text-muted)'};">${v.bereits ? 'bereits als Zahlung erfasst' : v.iv ? `→ ${escapeHtml(v.iv.invoiceNumber || '')} ${escapeHtml(kname(v.iv))} (offen ${formatCurrency(invoiceOpen(v.iv))}) · ${v.grund}` : 'keine passende offene Rechnung'}</div>
                        </div>
                    </label>`).join('')}</div>
                    <button type="button" class="btn btn-primary" id="buBuchen" style="margin-top:12px;">Ausgewählte Zahlungen buchen</button>`;
                out.querySelector('#buBuchen').addEventListener('click', async () => {
                    const sel = [...out.querySelectorAll('input[data-bu]:checked')].map(x => window.__buVor[Number(x.dataset.bu)]).filter(v => v && v.iv);
                    if (!sel.length) { showToast('Nichts ausgewählt.', 'info'); return; }
                    let skip = 0;
                    for (const v of sel) {
                        const cur = await db.get('invoices', v.iv.id);
                        if (!cur) continue;
                        if (invoiceOpen(cur) < v.amt - 0.01) { skip++; continue; }   // nie mehr buchen als offen ist
                        cur.payments = [...(cur.payments || []), { date: v.date, amount: v.amt, note: 'Bank: ' + v.txt.slice(0, 80) }];
                        cur.status = invoiceStatus(cur);
                        await db.put('invoices', cur);
                        if (cur.status === 'Bezahlt' && cur.projectId) {
                            const p = await db.get('projects', cur.projectId);
                            if (p && !['Archiviert', 'Archiv', 'Bezahlt'].includes(p.status)) { p.status = 'Bezahlt'; await db.put('projects', p); }
                        }
                    }
                    document.querySelectorAll('.modal-overlay').forEach(o => o.remove());
                    showToast(`${sel.length - skip} Zahlung${sel.length - skip === 1 ? '' : 'en'} gebucht${skip ? ` · ${skip} übersprungen (Rechnung schon bezahlt)` : ''}.`, 'success');
                    app.navigate(app.currentPage || 'finanzuebersicht');
                });
            },
        });
