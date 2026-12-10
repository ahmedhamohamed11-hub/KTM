        // ============================================================
        // ====== FINANZEN – ÜBERSICHT: jede Karte antippbar ==========
        // ============================================================
        // Zeigt bei jeder Karte, woraus die Zahl besteht (Rechnungen, Zahlungen,
        // eigene Posten) und erlaubt, die einzelnen Werte von Hand zu ändern:
        // Zahlungen bearbeiten/löschen/ergänzen, Rechnung stornieren/wiederherstellen,
        // eigene Posten öffnen, Einkauf je Rechnung korrigieren.
        // Rechnet NICHTS neu – die Summen kommen aus renderFinanzuebersicht.

        function foCustName(cust, iv) {
            return cust ? `${cust.firstName || ''} ${cust.lastName || ''}`.trim() || cust.company || 'Ohne Kunde' : (iv && iv.customerName) || 'Ohne Kunde';
        }
        async function foLoad() {
            const [invoices, customers] = await Promise.all([db.getAll('invoices'), db.getAll('customers')]);
            const custById = new Map(customers.map(c => [String(c.id), c]));
            return { invoices, cust: iv => custById.get(String(iv.customerId)) };
        }
        function foRow(onclick, title, sub, amount, color) {
            return `<div class="fo-row" onclick="${onclick}">
                <div class="fo-row-main"><div class="fo-row-title">${title}</div><div class="fo-row-sub">${sub}</div></div>
                <div class="fo-row-amount"${color ? ` style="color:${color};"` : ''}>${amount}</div>
            </div>`;
        }
        function foSumRow(label, value, strong) {
            return `<div style="display:flex;justify-content:space-between;padding:8px 2px;border-top:1px solid var(--border);font-size:13px;${strong ? 'font-weight:700;' : ''}"><span>${label}</span><span>${value}</span></div>`;
        }
        function foClose() { document.querySelectorAll('.modal-overlay').forEach(o => o.remove()); }
        function foRefresh() { foClose(); app.navigate('finanzuebersicht'); }
        async function foSaveInvoice(inv) {
            inv.status = invoiceStatus(inv);
            await db.put('invoices', inv);
            if (inv.status === 'Bezahlt' && inv.projectId) {
                const p = await db.get('projects', inv.projectId);
                if (p && !['Archiviert', 'Archiv', 'Bezahlt'].includes(p.status)) { p.status = 'Bezahlt'; await db.put('projects', p); }
            }
        }

        Object.assign(app, {
            foOpen(fn, arg) { foClose(); if (typeof app[fn] === 'function') arg === undefined ? app[fn]() : app[fn](arg); },
            // ---------- Übersichten je Karte ----------
            async foDrill(kind) {
                const { invoices, cust } = await foLoad();
                const S = window.__foSummary || {};
                const sorted = invoices.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
                let title = '', intro = '', body = '';

                if (kind === 'umsatz') {
                    title = 'Umsatz – alle Rechnungen';
                    intro = 'Summe aller ausgestellten Rechnungen (stornierte zählen nicht). Antippen zum Öffnen und Ändern.';
                    body = sorted.map(iv => {
                        const st = invoiceStatus(iv);
                        return foRow(`app.foInvoice(${idJS(iv.id)})`, `${escapeHtml(iv.invoiceNumber || '(ohne Nr.)')} · ${escapeHtml(foCustName(cust(iv), iv))}`,
                            `${iv.date ? formatDate(iv.date) : ''} · ${st}`, formatCurrency(Number(iv.totalPrice) || 0), st === 'Storniert' ? 'var(--text-muted)' : '');
                    }).join('');
                    body += foSumRow('Umsatz gesamt', formatCurrency(S.umsatzGesamt || 0), true);
                } else if (kind === 'eingenommen') {
                    title = 'Davon eingenommen – alle Zahlungen';
                    intro = 'Jede erfasste Zahlung (auch Anzahlungen). Antippen, um Betrag, Datum oder Notiz zu ändern oder die Zahlung zu löschen.';
                    const pays = [];
                    for (const iv of invoices) (iv.payments || []).forEach((p, i) => pays.push({ iv, p, i }));
                    pays.sort((a, b) => String(b.p.date || '').localeCompare(String(a.p.date || '')));
                    body = pays.map(({ iv, p, i }) => foRow(`app.foEditPayment(${idJS(iv.id)}, ${i})`,
                        `${escapeHtml(foCustName(cust(iv), iv))}`,
                        `${p.date ? formatDate(p.date) : 'ohne Datum'} · ${escapeHtml(iv.invoiceNumber || '')}${p.note ? ' · ' + escapeHtml(p.note) : ''}${invoiceStatus(iv) === 'Storniert' ? ' · Rechnung storniert' : ''}`,
                        formatCurrency(Number(p.amount) || 0), 'var(--success)')).join('') || '<div class="empty-note">Noch keine Zahlungen erfasst.</div>';
                    body += foSumRow('Eingenommen gesamt', formatCurrency(S.einnahmenGesamt || 0), true);
                } else if (kind === 'offen') {
                    title = 'Noch offen beim Kunden';
                    intro = 'Rechnungen mit Restbetrag. Antippen, um eine Zahlung zu erfassen oder die Rechnung zu ändern.';
                    body = sorted.filter(iv => invoiceStatus(iv) !== 'Storniert' && invoiceOpen(iv) > 0).map(iv =>
                        foRow(`app.foInvoice(${idJS(iv.id)})`, `${escapeHtml(iv.invoiceNumber || '')} · ${escapeHtml(foCustName(cust(iv), iv))}`,
                            `Rechnung ${formatCurrency(Number(iv.totalPrice) || 0)} · bezahlt ${formatCurrency(invoicePaid(iv))}${iv.dueDate ? ' · fällig ' + formatDate(iv.dueDate) : ''}`,
                            formatCurrency(invoiceOpen(iv)), 'var(--danger)')).join('') || '<div class="empty-note">Alles bezahlt.</div>';
                    body += foSumRow('Offen gesamt', formatCurrency(S.nochOffen || 0), true);
                } else if (kind === 'gewinn' || kind === 'frei') {
                    const entries = (await getFinanceEntries()).slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
                    title = kind === 'gewinn' ? 'Bleibt als Gewinn – so setzt er sich zusammen' : 'Frei verfügbar – so setzt es sich zusammen';
                    intro = 'Jede Zeile antippen, um die Einzelwerte zu sehen und zu ändern.';
                    body = foRow(`app.foDrill('eingenommen')`, 'Eingenommen', 'alle Zahlungen auf Rechnungen', '+' + formatCurrency(S.einnahmenGesamt || 0), 'var(--success)')
                         + foRow(`app.foOpen('openPurchaseBreakdown')`, 'Tatsächlich eingekauft', 'Einkauf je Rechnung – von Hand änderbar', '−' + formatCurrency(S.ausgabenGesamt || 0), 'var(--danger)');
                    for (const e of entries) {
                        if (e.type === 'ruecklage') continue;
                        const offen = e.type === 'ausgabe' && e.onCredit && !e.paid;
                        const sign = e.type === 'ausgabe' ? '−' : '+';
                        body += foRow(`app.foOpen('openFinanceEntryModal', '${escapeHtml(String(e.id))}')`, `Eigener Posten: ${escapeHtml(e.label || '(ohne Bezeichnung)')}`,
                            `${e.date ? formatDate(e.date) : ''}${e.category ? ' · ' + escapeHtml(e.category) : ''}${offen ? ' · auf Zeit, noch nicht abgezogen' : ''}`,
                            sign + formatCurrency(Math.abs(Number(e.amount) || 0)), offen ? 'var(--warning)' : (e.type === 'ausgabe' ? 'var(--danger)' : 'var(--success)'));
                    }
                    body += foSumRow('= Gewinn', formatCurrency(S.gewinn || 0), true);
                    if (kind === 'gewinn' && S.gewinnRechnungen != null) {
                        const diff = (S.gewinnRechnungen || 0) - (S.gewinn || 0);
                        body += `<div style="font-size:12px;color:var(--text-muted);margin-top:10px;line-height:1.5;">Zum Vergleich: <b>Gewinn aus Rechnungen ${formatCurrency(S.gewinnRechnungen)}</b> (Spalte „Gewinn“ bei Rechnungen). Der Unterschied von ${formatCurrency(Math.abs(diff))} kommt von den eigenen Posten${(S.nochOffen || 0) > 0 ? ` und den ${formatCurrency(S.nochOffen)}, die Kunden noch nicht bezahlt haben` : ''}.</div>`;
                    }
                    if (kind === 'frei') {
                        for (const e of entries.filter(x => x.type === 'ruecklage'))
                            body += foRow(`app.foOpen('openFinanceEntryModal', '${escapeHtml(String(e.id))}')`, `🔒 Rücklage: ${escapeHtml(e.label || '')}`, e.date ? formatDate(e.date) : '', '−' + formatCurrency(Math.abs(Number(e.amount) || 0)), 'var(--accent)');
                        body += foSumRow('= Frei verfügbar', formatCurrency(S.freiVerfuegbar || 0), true);
                    }
                } else if (kind === 'ruecklage' || kind === 'aufzeit') {
                    const entries = (await getFinanceEntries()).filter(e => kind === 'ruecklage' ? e.type === 'ruecklage' : (e.type === 'ausgabe' && e.onCredit && !e.paid));
                    title = kind === 'ruecklage' ? '🔒 Zurückgelegt' : '📋 Offen auf Zeit';
                    intro = 'Antippen, um den Posten zu ändern oder zu löschen.';
                    body = entries.map(e => foRow(`app.foOpen('openFinanceEntryModal', '${escapeHtml(String(e.id))}')`, escapeHtml(e.label || '(ohne Bezeichnung)'),
                        `${e.date ? formatDate(e.date) : ''}${e.category ? ' · ' + escapeHtml(e.category) : ''}`, formatCurrency(Math.abs(Number(e.amount) || 0)))).join('') || '<div class="empty-note">Keine Posten.</div>';
                }
                foClose();
                showModal(title, `<div style="font-size:12px;color:var(--text-muted);margin-bottom:10px;">${intro}</div><div class="fo-list">${body}</div>`, null, null, { wide: true });
            },

            // ---------- Eine Rechnung: Zahlungen + Storno ----------
            async foInvoice(invoiceId) {
                const iv = await db.get('invoices', invoiceId);
                if (!iv) { showToast('Rechnung nicht gefunden.', 'error'); return; }
                const c = iv.customerId ? await db.get('customers', iv.customerId) : null;
                const st = invoiceStatus(iv);
                const pays = (iv.payments || []).map((p, i) => foRow(`app.foEditPayment(${idJS(iv.id)}, ${i})`,
                    p.date ? formatDate(p.date) : 'ohne Datum', p.note ? escapeHtml(p.note) : 'Zahlung – antippen zum Ändern', formatCurrency(Number(p.amount) || 0), 'var(--success)')).join('')
                    || '<div class="empty-note">Noch keine Zahlung.</div>';
                foClose();
                const ov = showModal(`Rechnung ${escapeHtml(iv.invoiceNumber || '')}`, `
                    <div class="survey-summary" style="margin-bottom:12px;">
                        <div class="survey-chip"><span>Kunde</span><strong>${escapeHtml(foCustName(c, iv))}</strong></div>
                        <div class="survey-chip"><span>Rechnungsbetrag</span><strong>${formatCurrency(Number(iv.totalPrice) || 0)}</strong></div>
                        <div class="survey-chip"><span>Bezahlt</span><strong>${formatCurrency(invoicePaid(iv))}</strong></div>
                        <div class="survey-chip"><span>Offen</span><strong>${formatCurrency(invoiceOpen(iv))}</strong></div>
                        <div class="survey-chip"><span>Status</span><strong>${st}</strong></div>
                    </div>
                    <h4 style="margin:6px 0;">Zahlungen</h4>
                    <div class="fo-list">${pays}</div>
                    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;">
                        <button type="button" class="btn btn-sm btn-primary" id="foAddPay">+ Zahlung</button>
                        <button type="button" class="btn btn-sm btn-outline" id="foStorno">${st === 'Storniert' ? '↺ Storno aufheben' : 'Rechnung stornieren'}</button>
                        <button type="button" class="btn btn-sm btn-outline" id="foToInv">Zu den Rechnungen</button>
                    </div>
                    <div style="font-size:11.5px;color:var(--text-muted);margin-top:10px;">Den Rechnungsbetrag selbst ändert man über das Angebot, damit Rechnung, PDF und Angebot zusammenpassen.</div>`,
                    null, null, { wide: true });
                ov.querySelector('#foAddPay').addEventListener('click', () => app.foEditPayment(iv.id, -1));
                ov.querySelector('#foToInv').addEventListener('click', () => { foClose(); app.navigate('invoices'); });
                ov.querySelector('#foStorno').addEventListener('click', async () => {
                    const cur = await db.get('invoices', invoiceId);
                    if (!cur) return;
                    const storno = invoiceStatus(cur) !== 'Storniert';
                    if (storno && !(await showConfirm(`Rechnung ${cur.invoiceNumber || ''} stornieren? Sie zählt dann nicht mehr zum Umsatz.`, { title: 'Stornieren', okText: 'Stornieren' }))) return;
                    if (storno) { cur.status = 'Storniert'; await db.put('invoices', cur); }
                    else { cur.status = ''; cur.status = invoiceStatus(cur); await db.put('invoices', cur); }
                    showToast(storno ? 'Rechnung storniert.' : 'Storno aufgehoben.', 'success');
                    foRefresh();
                });
            },

            // ---------- Zahlung bearbeiten / löschen / neu (index -1) ----------
            async foEditPayment(invoiceId, index) {
                const iv = await db.get('invoices', invoiceId);
                if (!iv) { showToast('Rechnung nicht gefunden.', 'error'); return; }
                const isNew = index < 0 || !(iv.payments || [])[index];
                const p = isNew ? { date: toLocalDateString(new Date()), amount: invoiceOpen(iv), note: '' } : iv.payments[index];
                foClose();
                const ov = showModal(`${isNew ? 'Zahlung erfassen' : 'Zahlung ändern'} – ${escapeHtml(iv.invoiceNumber || '')}`, `
                    <div class="form-row">
                        <div class="form-group"><label>Datum</label><input type="date" id="foPayDate" value="${escapeHtml(p.date || '')}"></div>
                        <div class="form-group"><label>Betrag (€) *</label><input type="number" inputmode="decimal" step="0.01" min="0" id="foPayAmount" value="${(Number(p.amount) || 0).toFixed(2)}"></div>
                    </div>
                    <div class="form-group"><label>Notiz</label><input type="text" id="foPayNote" value="${escapeHtml(p.note || '')}" placeholder="z. B. Anzahlung, bar, Überweisung"></div>
                    <div style="font-size:11.5px;color:var(--text-muted);">Rechnung ${formatCurrency(Number(iv.totalPrice) || 0)} · bisher bezahlt ${formatCurrency(invoicePaid(iv))}</div>
                    ${isNew ? '' : '<button type="button" class="btn btn-sm btn-danger" id="foPayDel" style="margin-top:10px;">Zahlung löschen</button>'}`,
                    async (o) => {
                        const amount = parseFloat(String(o.querySelector('#foPayAmount').value).replace(',', '.'));
                        if (!Number.isFinite(amount) || amount <= 0) { showToast('Bitte gültigen Betrag eingeben.', 'error'); return; }
                        const cur = await db.get('invoices', invoiceId);
                        if (!cur) { showToast('Rechnung nicht mehr vorhanden.', 'error'); return; }
                        const list = (cur.payments || []).slice();
                        const np = { ...(isNew ? {} : list[index]), date: o.querySelector('#foPayDate').value || toLocalDateString(new Date()), amount };
                        const note = o.querySelector('#foPayNote').value.trim();
                        if (note) np.note = note; else delete np.note;
                        if (isNew) list.push(np); else list[index] = np;
                        cur.payments = list;
                        await foSaveInvoice(cur);
                        showToast(isNew ? 'Zahlung erfasst.' : 'Zahlung geändert.', 'success');
                        foRefresh();
                    });
                ov.querySelector('#foPayDel')?.addEventListener('click', async () => {
                    if (!(await showConfirm('Diese Zahlung wirklich löschen?', { title: 'Zahlung löschen', okText: 'Löschen' }))) return;
                    const cur = await db.get('invoices', invoiceId);
                    if (!cur) return;
                    cur.payments = (cur.payments || []).filter((_, i) => i !== index);
                    await foSaveInvoice(cur);
                    showToast('Zahlung gelöscht.', 'success');
                    foRefresh();
                });
            },
        });
