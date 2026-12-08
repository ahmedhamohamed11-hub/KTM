        // ============================================================
        // ====== ANMELDUNG für den Cloud-Abgleich (Supabase Auth) ====
        // ============================================================
        // Die App funktioniert ohne Anmeldung lokal weiter. Der Cloud-Abgleich
        // läuft erst nach der Anmeldung (siehe ktmAuthReady in 01-core-db-sync.js).
        // Passwörter laufen nur zwischen diesem Formular und Supabase – die App
        // speichert sie nirgends.
        (function () {
            const LAST_MAIL = 'ktmLoginMail';
            let bannerHidden = false;

            function banner() {
                let el = document.getElementById('ktmLoginBanner');
                const need = !!sb && !ktmAuthSession && !bannerHidden;
                if (!need) { el?.remove(); return; }
                if (el) return;
                el = document.createElement('div');
                el.id = 'ktmLoginBanner';
                el.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:9000;background:var(--bg-secondary,#fff);border:1px solid var(--warning,#e0a100);box-shadow:0 6px 24px rgba(0,0,0,.18);border-radius:12px;padding:10px 12px;display:flex;gap:10px;align-items:center;font-size:13px;max-width:92vw;';
                el.innerHTML = '<span>☁️ Cloud-Abgleich pausiert – bitte anmelden.</span>' +
                    '<button type="button" class="btn btn-sm btn-primary" data-k="in">Anmelden</button>' +
                    '<button type="button" class="btn btn-sm btn-outline" data-k="x" title="Ausblenden">✕</button>';
                el.querySelector('[data-k="in"]').addEventListener('click', openLogin);
                el.querySelector('[data-k="x"]').addEventListener('click', () => { bannerHidden = true; el.remove(); });
                document.body.appendChild(el);
            }

            function openLogin() {
                if (!sb) { showToast('Cloud nicht verfügbar (keine Verbindung zum Server).', 'error'); return; }
                if (!navigator.onLine) { showToast('Zum Anmelden wird Internet benötigt.', 'error'); return; }
                const mail = (() => { try { return localStorage.getItem(LAST_MAIL) || ''; } catch { return ''; } })();
                const ov = showModal('Anmelden für den Cloud-Abgleich', `
                    <div class="form-group"><label>E-Mail</label><input type="email" id="ktmLgMail" autocomplete="username" value="${escapeHtml(mail)}"></div>
                    <div class="form-group"><label>Passwort</label><input type="password" id="ktmLgPw" autocomplete="current-password"></div>
                    <button type="button" class="btn btn-sm btn-outline" id="ktmLgReset">Passwort vergessen / neu setzen</button>
                    <div style="font-size:11.5px;color:var(--text-muted);margin-top:10px;">Einmal je Gerät anmelden. Ohne Anmeldung arbeitet die App nur mit den Daten auf diesem Gerät.</div>`,
                    async (o) => {
                        const email = o.querySelector('#ktmLgMail').value.trim();
                        const password = o.querySelector('#ktmLgPw').value;
                        if (!email || !password) { showToast('Bitte E-Mail und Passwort eingeben.', 'error'); return; }
                        const { error } = await sb.auth.signInWithPassword({ email, password });
                        if (error) { showToast('Anmeldung fehlgeschlagen: ' + (error.message === 'Invalid login credentials' ? 'E-Mail oder Passwort falsch.' : error.message), 'error'); return; }
                        try { localStorage.setItem(LAST_MAIL, email); } catch {}
                        o.remove();
                        showToast('Angemeldet – Cloud-Abgleich läuft.', 'success');
                    });
                const sv = ov?.querySelector('.save-btn'); if (sv) sv.textContent = 'Anmelden';
                document.getElementById('ktmLoginBanner')?.remove();
                ov?.querySelector('#ktmLgReset').addEventListener('click', async () => {
                    const email = ov.querySelector('#ktmLgMail').value.trim();
                    if (!email) { showToast('Bitte zuerst die E-Mail eintragen.', 'error'); return; }
                    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
                    if (error) { showToast('E-Mail konnte nicht gesendet werden: ' + error.message, 'error'); return; }
                    showToast('E-Mail mit Link zum neuen Passwort wurde gesendet.', 'success');
                });
            }

            function recovery() {
                const ov = showModal('Neues Passwort festlegen', `
                    <div class="form-group"><label>Neues Passwort (mind. 8 Zeichen)</label><input type="password" id="ktmLgNew" autocomplete="new-password"></div>
                    <div class="form-group"><label>Wiederholen</label><input type="password" id="ktmLgNew2" autocomplete="new-password"></div>`,
                    async (o) => {
                        const a = o.querySelector('#ktmLgNew').value, b = o.querySelector('#ktmLgNew2').value;
                        if (a.length < 8) { showToast('Mindestens 8 Zeichen.', 'error'); return; }
                        if (a !== b) { showToast('Die Passwörter stimmen nicht überein.', 'error'); return; }
                        const { error } = await sb.auth.updateUser({ password: a });
                        if (error) { showToast('Passwort nicht gespeichert: ' + error.message, 'error'); return; }
                        o.remove();
                        showToast('Neues Passwort gespeichert – du bist angemeldet.', 'success');
                    });
                const sv = ov?.querySelector('.save-btn'); if (sv) sv.textContent = 'Passwort speichern';
                return ov;
            }

            async function logout() {
                if (!sb || !ktmAuthSession) return;
                if (!(await showConfirm('Auf diesem Gerät abmelden? Die Daten bleiben auf dem Gerät, der Cloud-Abgleich pausiert.', { title: 'Abmelden', okText: 'Abmelden' }))) return;
                await sb.auth.signOut();
                bannerHidden = false;
                showToast('Abgemeldet.', 'success');
            }

            // Klick auf die Sync-Anzeige: ohne Anmeldung -> Anmeldefenster.
            document.addEventListener('click', (e) => {
                const btn = e.target.closest && e.target.closest('#syncBtn');
                if (btn && sb && !ktmAuthSession) { e.stopImmediatePropagation(); e.preventDefault(); openLogin(); }
            }, true);

            window.ktmAuthUI = { update: banner, open: openLogin, recovery, logout };
        })();
