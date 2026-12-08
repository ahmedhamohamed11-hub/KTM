        // ============================================================
        // ====== MAHNLISTE und TERMINLISTE (Wartung / F-Gase) ========
        // ============================================================
        // Mahnliste: überfällige Rechnungen mit Mahnstufe; "Mahnung senden" erstellt
        // die vorhandene Zahlungserinnerung (PDF teilen) und merkt sich Datum + Stufe
        // in inv.reminders (Spalte reminders in Supabase).
        // Terminliste: F-Gase-Dichtheitsprüfungen und Wartungen der nächsten 60 Tage,
        // mit Anruf- und WhatsApp-Knopf. Nachrichten verschickt nur der Benutzer selbst.

        function erTage(d) { return Math.floor((Date.now() - new Date(d).getTime()) / 864e5); }
        function erTel(p) { return String(p || '').replace(/[^\d+]/g, ''); }
        function erWa(p) {
            let d = erTel(p).replace(/^\+/, '');
            if (d.startsWith('00')) d = d.slice(2);
            else if (d.startsWith('0')) d = '43' + d.slice(1);   // Österreich als Standard
            return d;
        }
        function erName(c) { return c ? (`${c.firstName || ''} ${c.lastName || ''}`.trim() || c.company || 'Kunde') : 'Kunde'; }

        Object.assign(app, {
            async openMahnliste() {
                const [invoices, customers] = await Promise.all([db.getAll('invoices'), db.getAll('customers')]);
                const cById = new Map(customers.map(c => [String(c.id), c]));
                const heute = toLocalDateString(new Date());
                const list = invoices.filter(iv => invoiceStatus(iv) !== 'Storniert' && invoiceOpen(iv) > 0.004 && iv.dueDate && iv.dueDate < heute)   // auch teilbezahlte
                    .sort((a, b) => String(a.dueDate || '').localeCompare(String(b.dueDate || '')));
                const rows = list.map(iv => {
                    const c = cById.get(String(iv.customerId));
                    const rem = Array.isArray(iv.reminders) ? iv.reminders : [];
                    const last = rem.length ? rem[rem.length - 1] : null;
                    return `<div class="fo-row" style="flex-wrap:wrap;cursor:default;">
                        <div class="fo-row-main">
                            <div class="fo-row-title">${escapeHtml(iv.invoiceNumber || '')} · ${escapeHtml(erName(c))}</div>
                            <div class="fo-row-sub">fällig seit ${erTage(iv.dueDate)} Tagen (${formatDate(iv.dueDate)})${rem.length ? ` · ${rem.length}. Mahnung am ${formatDate(last.date)}` : ' · noch nicht gemahnt'}</div>
                        </div>
                        <div class="fo-row-amount" style="color:var(--danger);">${formatCurrency(invoiceOpen(iv))}</div>
                        <div style="display:flex;gap:6px;flex-wrap:wrap;width:100%;margin-top:8px;">
                            <button type="button" class="btn btn-sm btn-warning" onclick="app.sendMahnung(${idJS(iv.id)})">📨 ${rem.length ? (rem.length + 1) + '. Mahnung' : 'Mahnung'} senden</button>
                            ${typeof app.foInvoice === 'function' ? `<button type="button" class="btn btn-sm btn-outline" onclick="app.foInvoice(${idJS(iv.id)})">€ Zahlung / Details</button>` : ''}
                            ${c && c.phone ? `<a class="btn btn-sm btn-outline" href="tel:${escapeHtml(erTel(c.phone))}">📞 Anrufen</a>` : ''}
                        </div>
                    </div>`;
                }).join('') || '<div class="empty-note">Keine überfälligen Rechnungen. 👍</div>';
                document.querySelectorAll('.modal-overlay').forEach(o => o.remove());
                showModal('Mahnliste – überfällige Rechnungen', `<div class="fo-list">${rows}</div>
                    <div style="font-size:11.5px;color:var(--text-muted);margin-top:10px;">„Mahnung senden“ erstellt die Zahlungserinnerung als PDF zum Teilen (WhatsApp, E-Mail …) und merkt sich das Datum.</div>`,
                    null, null, { wide: true });
            },

            async sendMahnung(invoiceId) {
                const iv = await db.get('invoices', invoiceId);
                if (!iv) return;
                iv.reminders = [...(Array.isArray(iv.reminders) ? iv.reminders : []), { date: toLocalDateString(new Date()), open: invoiceOpen(iv) }];
                await db.put('invoices', iv);
                try { await app.exportInvoicePDF(iv.id, true, true); }
                catch (e) { showToast('PDF konnte nicht erstellt werden: ' + (e.message || e), 'error'); }
                app.openMahnliste();
            },

            async openTerminliste() {
                const [equipment, maintenance, customers] = await Promise.all([db.getAll('equipment'), db.getAll('maintenance'), db.getAll('customers')]);
                const cById = new Map(customers.map(c => [String(c.id), c]));
                const F = window.KTM_FGAS;
                const in60 = new Date(); in60.setDate(in60.getDate() + 60);
                const now = new Date();
                const items = [];
                for (const e of equipment) {
                    if (!F) break;
                    const due = F.nextCheckDate(e.lastLeakCheck, F.co2eq(e.refrigerant, e.fillKg));
                    if (due && due <= in60) items.push({ kind: 'F-Gase-Dichtheitsprüfung', due, title: `${e.manufacturer || ''} ${e.model || 'Anlage'}`.trim(), c: cById.get(String(e.customerId)), open: `app.openEquipment('${escapeHtml(String(e.id))}')` });
                }
                const eqById = new Map(equipment.map(e => [String(e.id), e]));
                for (const m of maintenance) {
                    if (!m.nextDue) continue;
                    const due = new Date(m.nextDue);
                    if (due > in60) continue;
                    const e = eqById.get(String(m.equipmentId));
                    items.push({ kind: 'Wartung', due, title: e ? `${e.manufacturer || ''} ${e.model || 'Anlage'}`.trim() : 'Anlage', c: cById.get(String(m.customerId ?? e?.customerId)), open: `app.openMaintenance('${escapeHtml(String(m.id))}')` });
                }
                items.sort((a, b) => a.due - b.due);
                const rows = items.map(it => {
                    const over = it.due < now;
                    const text = `Grüß Gott ${erName(it.c)}, bei Ihrer Anlage (${it.title}) steht die ${it.kind} an${over ? '' : ' bis ' + it.due.toLocaleDateString('de-AT')}. Wann passt Ihnen ein Termin? Liebe Grüße`;
                    return `<div class="fo-row" style="flex-wrap:wrap;cursor:default;">
                        <div class="fo-row-main">
                            <div class="fo-row-title">${escapeHtml(erName(it.c))} · ${escapeHtml(it.title)}</div>
                            <div class="fo-row-sub">${escapeHtml(it.kind)}</div>
                        </div>
                        <div class="fo-row-amount" style="color:${over ? 'var(--danger)' : 'var(--warning)'};">${over ? 'überfällig seit ' : 'bis '}${it.due.toLocaleDateString('de-AT')}</div>
                        <div style="display:flex;gap:6px;flex-wrap:wrap;width:100%;margin-top:8px;">
                            <button type="button" class="btn btn-sm btn-outline" onclick="document.querySelectorAll('.modal-overlay').forEach(o=>o.remove());${it.open}">Öffnen</button>
                            ${typeof app.planTermin === 'function' ? `<button type="button" class="btn btn-sm btn-outline" onclick='app.planTermin(${escapeHtml(JSON.stringify({ title: it.kind + " " + erName(it.c), type: "Wartung", customerId: it.c ? String(it.c.id) : "", date: toLocalDateString(it.due < now ? new Date() : it.due) }))})'>📅 Termin</button>` : ''}
                            ${it.c && it.c.phone ? `<a class="btn btn-sm btn-outline" href="tel:${escapeHtml(erTel(it.c.phone))}">📞 Anrufen</a>
                            <a class="btn btn-sm btn-primary" target="_blank" rel="noopener" href="https://wa.me/${erWa(it.c.phone)}?text=${encodeURIComponent(text)}">💬 Termin per WhatsApp</a>` : '<span style="font-size:11.5px;color:var(--text-muted);align-self:center;">keine Telefonnummer beim Kunden</span>'}
                        </div>
                    </div>`;
                }).join('') || '<div class="empty-note">In den nächsten 60 Tagen steht nichts an.</div>';
                document.querySelectorAll('.modal-overlay').forEach(o => o.remove());
                showModal('Wartungen & F-Gase-Prüfungen – nächste 60 Tage', `<div class="fo-list">${rows}</div>
                    <div style="font-size:11.5px;color:var(--text-muted);margin-top:10px;">Der WhatsApp-Knopf öffnet nur eine vorbereitete Nachricht – abgeschickt wird erst, wenn du in WhatsApp auf Senden tippst.</div>`,
                    null, null, { wide: true });
            },
        });
