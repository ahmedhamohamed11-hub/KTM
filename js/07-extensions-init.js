        // App-Erweiterungen (ktmV2Extensions) stehen seit Build v231 in js/07a-app-erweiterungen.js.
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

                // Historical offers are not rewritten on startup. A missing EK is
                // shown as missing unless the exact article and unit can be read.

                // QR-Code einer Anlage gescannt? -> direkt öffnen
                // Splash SOFORT ausblenden - egal was danach kommt, der Nutzer
                // sieht die App und bleibt nicht im Ladebildschirm hängen.
                this.hideSplash();

                try { this.setupResponsive(); } catch (e) { console.warn(e); }

                const startupParams = new URLSearchParams(window.location.search);
                const anlageId = startupParams.get('anlage');
                try {
                    const restore=history.state?.ktmRoute;
                    if(startupParams.get('katalogpaket')==='1'){
                        const target=new URL(location.href);
                        target.searchParams.delete('katalogpaket');
                        history.replaceState(history.state,'',target.pathname+target.search+target.hash);
                        this.navigate('kundenkataloge',null,{replace:true});
                    } else if (anlageId && !restore) {
                        this.navigate('dashboard',null,{replace:true});
                        this.navigate('equipment');
                        setTimeout(() => this.openEquipment(anlageId), 200);
                    } else if(restore?.page) {
                        this.navigate(restore.page,restore.param,{mode:restore.mode,replace:true});
                    } else {
                        this.navigate('dashboard',null,{replace:true});
                    }
                } catch (navErr) {
                    console.error('Seitenaufbau fehlgeschlagen:', navErr);
                }

                try { await repairLegacyIds(); } catch (e) { console.warn('ID-Reparatur fehlgeschlagen:', e); }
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

                if (navigator.onLine) initialFullSync().then(initRealtime);
                else refreshKtmSyncStatus();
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
                window.addEventListener('popstate',event=>{
                    const next=event.state?.ktmRoute;
                    if(!next?.page){
                        this.navigate('dashboard',null,{replace:true});
                        return;
                    }
                    const visible=[...document.querySelectorAll('#modalContainer .modal-overlay')].reverse()
                        .find(node=>node.getClientRects().length&&node.querySelector('.cancel-btn:not(:disabled)'));
                    if(visible&&this.ktmRoute){
                        history.pushState({ktmRoute:this.ktmRoute},'');
                        visible.querySelector('.cancel-btn').click();
                        return;
                    }
                    this.navigate(next.page,next.param,{mode:next.mode,fromPop:true});
                });
                document.querySelectorAll('.nav-item[data-page]').forEach(item => {
                    item.addEventListener('click', (e) => {
                        const page = item.dataset.page;
                        this.navigate(page);
                    });
                });

                // Menü-Gruppen auf-/zuklappen
                document.querySelectorAll('.nav-group-head').forEach(head => {
                    head.addEventListener('click', () => {
                        head.closest('.nav-group')?.classList.toggle('open');
                    });
                });

                window.addEventListener('offline',()=>{ktmSyncState.pulled=false;publishKtmSyncStatus();scheduleKtmSyncRefresh();});
                window.addEventListener('online',()=>{publishKtmSyncStatus();scheduleKtmSyncRefresh();});
                document.getElementById('syncBtn')?.addEventListener('click', async (event) => {
                    const button=event.currentTarget;
                    button.disabled=true;
                    try {
                        const state=await initialFullSync();
                        showToast(state.text,state.mode==='synced'?'success':state.mode==='error'?'error':'info');
                    } finally { button.disabled=false; }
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

            setCalculatorMode(mode,projectId=null){
                this.navigate('calc',projectId,{mode,replace:true});
            },

            navigate(page, param = null, opts = {}) {
                // Older project links can still request 'quattro', but there is only one calculator route.
                const multiAlias=page==='quattro';
                if(multiAlias)page='calc';
                const mode=page==='calc' ? (multiAlias||opts.mode==='multi'||opts.mode==null&&this.currentPage==='calc'&&this.ktmRoute?.mode==='multi'?'multi':'single') : null;
                const route={page,param,mode};
                if(!opts.fromPop){
                    const prev=history.state?.ktmRoute;
                    const same=prev?.page===page&&String(prev?.param??'')===String(param??'')&&prev?.mode===mode;
                    if(!same){
                        const write=!prev||opts.replace?'replaceState':'pushState';
                        history[write]({ktmRoute:route},'');
                    }
                }
                this.ktmRoute=route;
                this.currentPage = page;
                this.currentProjectId = param;

                document.querySelectorAll('.nav-item[data-page]').forEach(item => {
                    item.classList.remove('active');
                    if (item.dataset.page === page) {
                        item.classList.add('active');
                        // Falls die aktive Seite in einer Gruppe liegt, Gruppe aufklappen
                        const grp = item.closest('.nav-group');
                        if (grp) grp.classList.add('open');
                    }
                });

                document.getElementById('sidebar')?.classList.remove('open');
                document.getElementById('sidebarOverlay')?.classList.remove('show');
                setPageTitle(page);
                updateBottomNav(page);

                // Kurzer Lade-Platzhalter (Skeleton), damit keine leere Fläche blinkt
                const skeletonKind = { dashboard: 'cards', customers: 'list', projects: 'list', materials: 'list', offers: 'list', invoices: 'list', orders: 'list', finanzuebersicht: 'cards', schnellangebot: 'list', katalogDuplikate: 'list', preiskontrolle: 'list', katalogpreisCheck: 'list', angebotDuplikate: 'list', ekUebersicht: 'list', equipment: 'cards', maintenance: 'list', kaelte: 'list' }[page];
                if (skeletonKind && typeof showLoadingSkeleton === 'function') showLoadingSkeleton(skeletonKind);

                switch (page) {
                    case 'dashboard': renderDashboard(); break;
                    case 'calc': (mode==='multi'?ktmQuattro.render(param):renderKtmStandard(false,param))
                        .catch(e=>showToast(e.message||'Schnellberechnung nicht verfügbar.', 'error')); break;
                    case 'kundenkataloge': this.renderKatalog(param); break;
                    case 'produktkatalog': openKtmProjectCatalog(null,null,['clima','schiessl','technocold'].includes(param)?param:null); break;
                    case 'customers': renderCustomers(); break;
                    case 'projects': renderProjects(param); break;
                    case 'calendar': renderCalendar(param); break;
                    case 'materials': renderMaterials(); break;
                    case 'offers': renderOffers(); break;
                    case 'orders': renderOrders(); break;
                    case 'equipment': renderEquipment(this.currentProjectId); break;
                    case 'maintenance': renderMaintenance(); break;
                    case 'katalog': this.renderKatalog(param); break;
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
                    case 'settings': renderSettings(param); break;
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

                    const srchCust = id => { const c = customers.find(x => String(x.id) === String(id)); return c ? `${c.firstName || ''} ${c.lastName || ''}`.trim() : ''; };
                    const srchProj = id => id == null ? null : projects.find(x => String(x.id) === String(id));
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
                        // Angebote/Rechnungen auch über Kundennamen und Gerätemodell finden
                        ...offers.filter(o =>
                            `${o.offerNumber || ''} ${o.title || ''} ${o.status || ''} ${srchCust(o.customerId ?? srchProj(o.projectId)?.customerId)} ${(o.positions || []).map(p => p.name || '').join(' ')}`.toLowerCase().includes(query)
                        ).map(o => ({ type: 'Angebot', title: `${o.offerNumber || 'Angebot'}${o.title ? ' · ' + o.title : ''}${srchCust(o.customerId ?? srchProj(o.projectId)?.customerId) ? ' · ' + srchCust(o.customerId ?? srchProj(o.projectId)?.customerId) : ''}`, id: o.id, link: 'offers', open: `app.openOfferEdit(${idJS(o.id)})` })),
                        ...invoices.filter(inv =>
                            `${inv.invoiceNumber || ''} ${inv.status || ''} ${srchCust(inv.customerId)}`.toLowerCase().includes(query)
                        ).map(inv => ({ type: 'Rechnung', title: `${inv.invoiceNumber || 'Rechnung'}${srchCust(inv.customerId) ? ' · ' + srchCust(inv.customerId) : ''}`, id: inv.id, link: 'invoices', open: typeof app.foInvoice === 'function' ? `app.foInvoice(${idJS(inv.id)})` : '' })),
                        ...materials.filter(m =>
                            `${m.name || ''} ${m.manufacturer || ''} ${m.series || ''} ${m.articleNumber || ''}`.toLowerCase().includes(query)
                        ).map(m => ({ type: 'Material', title: m.name, id: m.id, link: 'materials' })),
                    ];

                    try {
                        await window.ktmKatalogLink?.load();
                        const seite = window.ktmKatalogLink?.findPage(query.toUpperCase());
                        if (seite) results.unshift({ type: 'Katalog', title: 'Katalogseite zu „' + query + '“', id: seite, link: 'kundenkataloge', open: `app.navigate('kundenkataloge', 'seite:${seite}')` });
                    } catch (e) { /* Katalog optional */ }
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
                                            <td><button class="btn btn-sm btn-primary" onclick="${r.open ? escapeHtml(r.open) : `app.navigate('${r.link}', ${idJS(r.id)})`}">Öffnen</button></td>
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
            async _positionenAnlegen(projId, r, roomId = null) {
                const total = r.positions.reduce((a, p) => a + p.price * p.quantity, 0);
                const teile = [];
                if (r.toProject) {
                    const n = await this._positionenAlsProjektmaterial(projId, r.positions, roomId);
                    teile.push(`${n} Materialpositionen im Projekt`);
                }
                if (r.toOffer) {
                    const offerNum = `A-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
                    const gd = Number(r.globalDisc) || 0;
                    const offer = {
                        offerNumber: offerNum, projectId: projId, status: 'Angebot offen',
                        positions: r.positions, totalPrice: total, vatEnabled: true, vatRate: 0.20,
                        discountEnabled: gd > 0, discountRate: gd / 100, createdAt: new Date().toISOString()
                    };
                    // Summen zentral rechnen lassen (Positionsrabatt, Gesamtrabatt, MwSt je Kategorie)
                    if (typeof recomputeOffer === 'function') Object.assign(offer, recomputeOffer(offer));
                    await db.add('offers', offer);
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

            // Vorschau der Stueckliste: jede Position einzeln, Preis aenderbar.
            // Geaenderte Preise werden als neuer Standard gemerkt - bei Katalog-
            // artikeln direkt am Material, sonst als gespeicherter Richtwert.
            async openStuecklisteVorschau(positions, meta) {
                const rowHtml = (p, i) => `
                    <div class="sl-row" data-i="${i}">
                        <input type="checkbox" class="sl-take" data-take="${i}" checked title="Position übernehmen">
                        <div class="sl-name">
                            <div class="sl-title">${escapeHtml(p.name)}</div>
                            <div class="sl-meta">${p.notes ? escapeHtml(p.notes) + '<br>' : ''}${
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
                        <input type="checkbox" id="slRemember" checked style="margin-top:3px;">
                        <span>Geänderte Preise als Standard merken<br>
                        <span style="color:var(--text-muted);font-size:12px;">Gilt für Material, Richtwerte und Arbeitszeit – Meter- und Gerätepreise der Montage werden dabei direkt neu gesetzt. <strong>Klimageräte sind ausgenommen:</strong> deren Listenpreis bleibt unverändert, deine Änderung gilt nur für dieses Angebot.</span></span>
                    </label>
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
                        // Montagesaetze immer sichern - dann rechnet die Pauschale beim
                        // naechsten Angebot mit den neuen Saetzen weiter.
                        for (let i = 0; i < positions.length; i++) {
                            if (!positions[i].rates) continue;
                            const row = ov.querySelector(`.sl-row[data-i="${i}"]`);
                            if (!row) continue;
                            for (const [k, key] of [['base','montageBase'],['perDev','montagePerDevice'],['perM','montagePerMeter']]) {
                                const v = parseFloat(row.querySelector(`[data-rate="${k}"]`)?.value);
                                if (v >= 0 && v !== positions[i].rates[k]) await setSetting(key, String(v));
                            }
                            delete out[i].rates;
                        }
                        if (ov.querySelector('#slRemember')?.checked) {
                            let n = 0, geschuetzt = 0;
                            for (let i = 0; i < out.length; i++) {
                                if (Math.abs(out[i].price - positions[i].price) < 0.005) continue;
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
                                        neu = (typeof matNetto === 'function') ? matNetto({ sellingPrice: neu }) : neu / 1.2;
                                        const bl = Number(m.bundleLength) || 0;
                                        if (['Rolle','Bund','Stange'].includes(m.unit || '') && bl > 0) neu = neu * bl;
                                        await db.put('materials', { ...m, sellingPrice: Math.round(neu * 100) / 100 }); n++;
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
                            const r = ekPerSalesUnit(mm, _dd, p.einheit || 'Stk');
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
                if (!box) return;
                box.innerHTML = '<div class="calc-ai-loading">Stelle Materialliste zusammen…</div>';

                try {
                    const res = await calcCompute();
                    const mats = await db.getAll('materials');

                    // Katalog-Suche: findet den günstigsten passenden Artikel per Stichwörtern
                    const kwOf = v => parseFloat(String(v || '').replace(',', '.')) || 0;
                    const findCat = (keywords, category, dim) => {
                        const kws = keywords.map(k => k.toLowerCase());
                        let pool = mats.filter(m => {
                            if (Number(m.sellingPrice) <= 0) return false;
                            const hay = ((m.name || '') + ' ' + (m.category || '') + ' ' + (m.notes || '')).toLowerCase();
                            if (category && m.category !== category) {
                                // Kategorie ist optional – wenn gesetzt, bevorzugen wir sie, erlauben aber Stichwort-Treffer
                            }
                            return kws.some(k => hay.includes(k));
                        });
                        if (category) {
                            const inCat = pool.filter(m => m.category === category);
                            if (inCat.length) pool = inCat;
                        }
                        // Bei Rohren zaehlt die Dimension: 1/4 und 3/8 duerfen nicht
                        // gegeneinander getauscht werden. Zoll-Zeichen normalisieren.
                        if (dim) {
                            const norm = v => String(v || '').replace(/[\u2033"']/g, '').trim();
                            const exact = pool.filter(m => norm(m.size) === norm(dim));
                            if (!exact.length) return null;
                            pool = exact;
                        }
                        if (!pool.length) return null;
                        // günstigsten nehmen (gepflegte Preise)
                        return pool.sort((a, b) => Number(a.sellingPrice) - Number(b.sellingPrice))[0];
                    };

                    const rooms = res.rooms.length || 1;
                    const dist = Number(CALC_STATE.distance) || 5;      // Leitungslänge je Raum (m)
                    const totalPipe = dist * rooms;
                    const duct = Number(CALC_STATE.ductLength) || 0;    // Kabelkanal (m)
                    const breaks = Number(CALC_STATE.breakthrough) || rooms; // Wanddurchbrüche

                    // Standard-Stückliste einer Split-Montage (Richtwerte, wenn Katalog-Preis fehlt)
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
                    if (!dims.length) { dims.push({ dim: '1/4', qty: totalPipe }, { dim: '3/8', qty: totalPipe }); }

                    const spec = [
                        ...dims.map(d => ({
                            key: ['kupferrohr ' + d.dim, 'kupferrohr'], cat: 'Kupfer & Rohrsysteme',
                            dim: d.dim, label: `Kupferrohr isoliert ${d.dim}"`,
                            qty: d.qty, unit: 'm', fallback: d.dim === '1/4' ? 7.1 : d.dim === '3/8' ? 8.6 : 11.5
                        })),
                        { key: ['kommunikationskabel', 'steuerkabel', 'kommkabel', 'ölflex', '4x0,75', '4x1,5'], cat: null, label: 'Kommunikationskabel', qty: totalPipe, unit: 'm', fallback: 2.2 },
                        { key: ['kondensat', 'ablaufschlauch', 'kondensatschlauch'], cat: null, label: 'Kondensatschlauch', qty: totalPipe, unit: 'm', fallback: 1.8 },
                        { key: ['stromkabel', 'netzkabel', 'nym', '3x1,5', '3x2,5'], cat: null, label: 'Stromzuleitung', qty: dist, unit: 'm', fallback: 2.5 },
                        { key: ['kabelkanal', 'brüstungskanal'], cat: null, label: 'Kabelkanal', qty: duct || totalPipe, unit: 'm', fallback: 9 },
                        { key: ['konsole', 'wandkonsole', 'wandhalter', 'halterung'], cat: null, label: 'Wandkonsole Außengerät', qty: res.outdoor ? 1 : 0, unit: 'Set', fallback: 38 },
                        { key: ['dübel', 'schellen', 'kleinmaterial', 'montagematerial'], cat: null, label: 'Kleinmaterial (Dübel, Schellen, Dichtband)', qty: 1, unit: 'Pauschal', fallback: 45 }
                    ];

                    const positions = [];
                    for (const s of spec) {
                        if (s.qty <= 0) continue;
                        let hit = findCat(s.key, s.cat, s.dim);
                        if (!hit) {
                            // Gemerkter Richtwert schlaegt den fest verdrahteten Fallback -
                            // beides landet als STARTPREIS in ensureCatalogMaterial, danach
                            // zaehlt nur noch der am Material gepflegte Preis.
                            const saved = Number(await getSetting(this._posKey(s.label), ''));
                            hit = await this.ensureCatalogMaterial({
                                name: s.label, category: s.cat, unit: s.unit,
                                price: saved > 0 ? saved : s.fallback
                            });
                        }
                        positions.push({
                            name: hit.name,
                            menge: Math.round(s.qty * 10) / 10,
                            einheit: hit.unit || s.unit,
                            preis: matUnitPrice(hit, s.unit),
                            ausKatalog: true,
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
                    box.innerHTML = `
                        <div class="calc-ai-head">🧰 Materialliste (circa)</div>
                        <div class="calc-lines">
                            ${positions.map(p => `<div class="calc-line">
                                <span class="calc-line-label">${escapeHtml(p.name)} · ${p.menge} ${escapeHtml(p.einheit)}${p.ausKatalog ? '' : ' <span class="calc-ai-est">Richtwert</span>'}</span>
                                <span class="calc-line-price">${formatCurrency(p.preis * p.menge)}</span>
                            </div>`).join('')}
                            <div class="calc-line calc-line-sum"><span class="calc-line-label">Material gesamt (circa)</span><span class="calc-line-price">${formatCurrency(sum)}</span></div>
                        </div>
                        <button class="btn btn-outline btn-sm" style="margin-top:10px;" onclick="app.copyMaterialList()">📋 Materialliste kopieren</button>
                        <div class="calc-ai-note">Positionen mit „Richtwert" sind (noch) nicht in deinem Katalog – lege sie dort an, dann wird automatisch dein echter Preis verwendet. Mengen aus Leitungslänge (${dist} m) × ${rooms} Raum${rooms !== 1 ? '(e)' : ''}.</div>
                    `;
                } catch (e) {
                    box.innerHTML = `<div class="calc-ai-err">⚠️ Materialliste konnte nicht erstellt werden (${escapeHtml(String(e.message || e))}).</div>`;
                }
            },

            copyMaterialList() {
                const data = this._lastMaterialList;
                if (!data || !data.positions.length) { showToast('Keine Materialliste vorhanden.', 'error'); return; }
                const lines = data.positions.map(p => `${p.name} · ${p.menge} ${p.einheit} · ${formatCurrency(p.preis * p.menge)}`);
                lines.push(`Material gesamt (circa): ${formatCurrency(data.sum)}`);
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
                // KTM-Kataloge 2026/27: LG, Toshiba, Daikin, Samsung, Hisense, Bosch, Montagezubehör
                // param 'seite:<id>' öffnet direkt eine Katalogseite (z. B. aus dem Angebot)
                const seite = typeof openBrand === 'string' && openBrand.startsWith('seite:') ? openBrand.slice(6) : '';
                area.innerHTML = `
                    <div class="katalog-frame-wrap">
                        <iframe src="katalog.html?v=2627d${seite ? '&seite=' + encodeURIComponent(seite) : ''}" class="katalog-frame" title="Kataloge 2026/27" loading="lazy"></iframe>
                    </div>`;
            },

            // Alte Upload-Katalog-Funktionen (eigene Seitenbilder) bleiben verfügbar,
            // werden aktuell aber nicht über das Menü aufgerufen.
            async renderKatalogUpload(openBrand, target=null) {
                const area = target || document.getElementById('contentArea');
                const all = (await db.getAll('catalogPages')) || [];
                if(!area?.isConnected)return;
                const pages=all.filter(p=>p.kind!=='pdf');
                const pdfs=all.filter(p=>p.kind==='pdf'&&/^data:application\/pdf;base64,[A-Za-z0-9+/=]+$/.test(p.pdf||''));
                // nach Marke gruppieren, innerhalb nach Reihenfolge/Seitennummer
                const brands = {};
                pages.forEach(p => { const b = p.brand || 'Ohne Marke'; (brands[b] = brands[b] || []).push(p); });
                Object.values(brands).forEach(list => list.sort((a, b) => (a.order || 0) - (b.order || 0) || (a.createdAt || 0) - (b.createdAt || 0)));
                const brandNames = Object.keys(brands).sort();

                area.innerHTML = `
                    <div class="toolbar" style="gap:8px;flex-wrap:wrap;">
                        <button class="btn btn-primary" onclick="app.katalogUpload()">${icon('plus')} PDF oder Seiten hinzufügen</button>
                        ${pages.length ? `<button class="btn btn-outline" onclick="app.katalogExportPdf()">${icon('pdf')} Als PDF</button>` : ''}
                        <span style="flex:1;"></span>
                        <span style="font-size:13px;color:var(--text-muted);align-self:center;">${pages.length} Seite${pages.length !== 1 ? 'n' : ''}</span>
                    </div>
                    <input type="file" id="katalogFile" accept="image/*,.pdf,application/pdf" multiple style="display:none;">
                    ${pdfs.length?'<ul>'+pdfs.map(p=>'<li><strong>'+escapeHtml(p.brand)+'</strong> · <a download="'+escapeHtml(p.name)+'" href="'+p.pdf+'">'+escapeHtml(p.name)+'</a></li>').join('')+'</ul>':''}
                    ${pages.length === 0 ? `
                        <div class="empty-note" style="padding:40px 20px;text-align:center;">
                            <div style="font-size:40px;margin-bottom:10px;">📖</div>
                            <div style="font-weight:600;margin-bottom:6px;">Noch keine Katalogseiten</div>
                            <div style="font-size:13px;color:var(--text-muted);max-width:340px;margin:0 auto;">Füge Katalog-PDFs, Fotos oder Scans hinzu. Tipp: Mit einer Scanner-App (z. B. in Google Drive) werden die Seiten gerade und der Hintergrund weiß.</div>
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
                if (fileInput) fileInput.addEventListener('change', (e) => this._katalogHandleFiles(e,target));
                // Falls direkt eine Marke geöffnet werden soll
                if (openBrand && brands[openBrand] && brands[openBrand][0]) this.katalogOpen(brands[openBrand][0].id);
            },

            katalogUpload() {
                const inp = document.getElementById('katalogFile');
                if (inp) inp.click();
            },

            async _katalogHandleFiles(e,target=null) {
                const files = Array.from(e.target.files || []);
                if (!files.length) return;
                // Marke abfragen (einmal für alle hochgeladenen Seiten)
                const brand = await this._katalogAskBrand();
                if (brand === null) { e.target.value = ''; return; }
                showToast(`${files.length} Seite(n) werden verarbeitet…`, 'info');
                const existing = (await db.getAll('catalogPages')) || [];
                let maxOrder = existing.filter(p => p.brand === brand).reduce((m, p) => Math.max(m, p.order || 0), 0);
                let saved=0;
                for (const file of files) {
                    try {
                        if(/\.pdf$/i.test(file.name)||file.type==='application/pdf'){
                            if(file.size>20*1024*1024){showToast('PDF größer als 20 MB: Bitte aufteilen.','error');continue;}
                            if(await file.slice(0,5).text()!=='%PDF-')throw Error('Kein gültiger PDF-Dateikopf.');
                            const payload=await new Promise((resolve,reject)=>{
                                const reader=new FileReader();
                                reader.onload=()=>resolve(String(reader.result).split(',')[1]);
                                reader.onerror=reject;
                                reader.readAsDataURL(file);
                            });
                            await db.addLocalOnly('catalogPages',{id:generateUUID(),brand,kind:'pdf',name:file.name,pdf:'data:application/pdf;base64,'+payload,createdAt:Date.now()});
                            saved++;
                            continue;
                        }
                        // hohe Qualität, damit man zoomen kann (max 1600px, 82%)
                        const img = await compressImage(file, 1600, 0.82);
                        maxOrder += 1;
                        await db.add('catalogPages', { brand, image: img, order: maxOrder, createdAt: Date.now() });
                        saved++;
                    } catch (err) { showToast('Eine Seite konnte nicht verarbeitet werden.', 'error'); }
                }
                e.target.value = '';
                if(saved)showToast('Katalogunterlagen hinzugefügt.', 'success');
                if(!target||target.isConnected)await this.renderKatalogUpload(null,target);
            },

            _katalogAskBrand() {
                return new Promise((resolve) => {
                    const brands = ['Samsung', 'LG', 'Tecno', 'Daikin', 'Hisense', 'Mitsubishi', 'Panasonic', 'Toshiba', 'Sonstige'];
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
                const pages = ((await db.getAll('catalogPages')) || []).filter(p=>p.kind!=='pdf');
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
                this.renderKatalog();
            },

            async katalogExportPdf() {
                if (typeof window.jspdf === 'undefined') { showToast('PDF-Bibliothek nicht geladen.', 'error'); return; }
                const pages = ((await db.getAll('catalogPages')) || []).filter(p=>p.kind!=='pdf');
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
                // Endpreis inkl. 20% aus dem Material - materialId ist jetzt IMMER gesetzt
                // (ensureCatalogMaterial legt bei Bedarf ein neues Material an statt eine
                // Position ohne Katalog-Referenz zu erzeugen - siehe Problem 2).
                const dd0 = (typeof getDealerDiscounts === 'function') ? await getDealerDiscounts() : {};
                const mk = (m, qty, unit) => {
                    // EK-SNAPSHOT: aktuellen Einkaufspreis aus dem Materialstamm mitnehmen.
                    // Dadurch steht der EK sofort in jedem neuen Angebot zur Verfuegung und
                    // bleibt dort fest, auch wenn der Materialstamm spaeter geaendert wird.
                    const r = (typeof ekPerSalesUnit === 'function') ? ekPerSalesUnit(m, dd0, unit) : { known: false };
                    return {
                        materialId: m.id, name: m.name,
                        manufacturer: m.manufacturer || '', articleNumber: m.articleNumber || '',
                        category: m.category || '', bauart: matBauart(m) || '',
                        unit, quantity: Math.round(qty * 10) / 10,
                        price: matUnitPrice(m, unit),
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
                    const m = rohrMat(dim) || await this.ensureCatalogMaterial({
                        name: `Kupferrohr isoliert ${dim}"`, category: 'Kupfer & Rohrsysteme', unit: 'm',
                        price: dim === '1/4' ? 8.52 : dim === '3/8' ? 10.32 : 13.8
                    });
                    pos.push(mk(m, meter, 'm'));
                }

                // Kabel, Kondensat, Kanal - Gesamtlaenge ueber alle Innengeraete. Exakter
                // Name statt loser Stichwortsuche - eine breite Suche wie frueher
                // (['kommunikationskabel','steuerleitung']) konnte faelschlich ein ganz
                // anderes Kabelprodukt treffen und dessen Marke/Artikelnummer anzeigen.
                const L = M.totalLen;
                const zeile = async (name, category, fallback) => {
                    const m = await this.ensureCatalogMaterial({ name, category, unit: 'm', price: fallback });
                    pos.push(mk(m, L, 'm'));
                };
                await zeile('Kommunikationskabel', 'Elektroinstallation', 2.82);
                await zeile('Stromzuleitung', 'Elektroinstallation', 3.48);
                await zeile('Kondensatschlauch', 'Kondensat', 3.24);
                await zeile('Kabelkanal', 'Kabelkanäle', 12);
                const kons = await this.ensureCatalogMaterial({ name: 'Wandkonsole / Standfuß Außengerät', category: 'Befestigung & Montage', unit: 'Set', price: 51.6 });
                pos.push(mk(kons, 1, 'Set'));
                const klein = await this.ensureCatalogMaterial({ name: 'Kleinmaterial', category: 'Befestigung & Montage', unit: 'Psch', price: 54 });
                pos.push(mk(klein, 1, 'Psch'));

                pos.push(...await this._montagePositionen(M.units, L));

                const r = await this.openStuecklisteVorschau(pos.filter(p => p.quantity > 0), {
                    modalTitel: 'Positionen prüfen',
                    titel: `${M.units}-fach Multi-Split · ${M.sumKw} kW · ${L} m Leitung gesamt`
                });
                if (!r) return;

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
                        <label>Tatsächlicher Einkauf für diese Rechnung (€, mit USt. – so wie bezahlt)</label>
                        <input type="number" step="0.01" min="0" id="poAmount" value="${iv.ekOverride != null && iv.ekOverride !== '' ? Number(iv.ekOverride).toFixed(2) : (zeile ? zeile.berechnet.toFixed(2) : '')}">
                        <div style="font-size:11.5px;color:var(--text-muted);margin-top:6px;">Berechnet aus den Materialpreisen: ${formatCurrency(zeile ? zeile.berechnet : 0)}. Trag hier den echten Betrag laut Lieferantenrechnung ein, wenn er abweicht. Der Wert wird mit allen Geräten abgeglichen.</div>
                    </div>
                    ${iv.ekOverride != null && iv.ekOverride !== '' ? `<button type="button" class="btn btn-sm" id="poReset" style="margin-top:4px;">↺ Auf berechneten Wert zurücksetzen</button>` : ''}`,
                    async (ov) => {
                        const v = parseFloat(ov.querySelector('#poAmount').value);
                        const current = await db.get('invoices', invoiceId);
                        if (!current) { showToast('Diese Rechnung ist nicht mehr verfügbar.', 'error'); return; }
                        current.ekOverride = (Number.isFinite(v) && v >= 0) ? v : null;
                        await db.put('invoices', current);
                        ov.remove();
                        showToast('Einkaufspreis gespeichert.', 'success');
                        app.navigate('finanzuebersicht');
                    });
                modal.querySelector('#poReset')?.addEventListener('click', async () => {
                    const current = await db.get('invoices', invoiceId);
                    if (!current) { showToast('Diese Rechnung ist nicht mehr verfügbar.', 'error'); return; }
                    current.ekOverride = null;
                    await db.put('invoices', current);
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

                const audit = window.ktmCatalogAudit;
                const current = await Promise.all(group.map(m => db.get('materials', m.id)));
                const verified = audit?.duplicateGroups(current.filter(Boolean)) || [];
                if (current.some(m => !m) || verified.length !== 1 || verified[0].length !== group.length ||
                    audit.differingListPrices(verified[0]) || !current.some(m => String(m.id) === keepId)) {
                    showToast('Artikel oder Preise haben sich geändert. Bitte neu prüfen.', 'error');
                    app.navigate('katalogDuplikate');
                    return;
                }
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
                if(typeof offerProfitCore!=='function')return;
                const fehlend=(offer.positions||[]).flatMap((it,index)=>{
                    if(!it||!(Number(it.quantity)>0)||isLaborPos(it))return [];
                    const m=materials.find(x=>it.materialId!=null&&String(x.id)===String(it.materialId));
                    const row=offerProfitCore({...offer,positions:[it]},materials,dd).lines[0];
                    return row&&!row.known?[{it,index,m,qty:Number(it.quantity)}]:[];
                });
                if(!fehlend.length){showToast('Bei diesem Angebot fehlt kein Einkaufspreis mehr.','success');return;}
                const name=f=>f.it.name&&f.it.name!=='Material'?f.it.name:f.m?.name||f.it.description||f.it.articleNumber||'Position '+(f.index+1);
                const forCatalog=f=>f.m&&f.it.materialId!=null&&ktmCatalogUnit(f.m.unit)&&ktmCatalogUnit(f.m.unit)===ktmCatalogUnit(f.it.unit);
                const modal=showModal(`Fehlende Einkaufspreise – ${escapeHtml(offer.offerNumber||'')}`,`
                    <p>${fehlend.length} Position(en) ohne EK. Jeder Wert gilt nur für die gewählte Position, außer du markierst den Katalog ausdrücklich.</p>
                    ${fehlend.map((f,i)=>`<div class="mek-row">
                      <div class="mek-info"><div class="mek-name">${escapeHtml(name(f))}</div>
                        <div class="mek-sub">Pos. ${f.index+1} · ${escapeHtml([f.it.articleNumber||f.m?.articleNumber,f.it.size||f.m?.size,f.it.roomName].filter(Boolean).join(' · ')||'Kein eindeutiger Artikelcode')} · ${f.qty} ${escapeHtml(f.it.unit||'')}</div></div>
                      <label>EK netto je ${escapeHtml(f.it.unit||'Einheit')}<input type="number" step="0.01" min="0" inputmode="decimal" id="mek${i}"></label>
                      ${forCatalog(f)?`<label><input type="checkbox" id="mekCatalog${i}"> Auch als Standard für genau diesen Artikel speichern</label>`:''}
                      <button type="button" class="btn btn-sm btn-primary" data-mek="${i}">Speichern</button>
                    </div>`).join('')}`,null,null);
                let busy=false;
                modal.querySelectorAll('button[data-mek]').forEach(btn=>btn.addEventListener('click',async ()=>{
                    if(busy)return;
                    const i=Number(btn.dataset.mek),f=fehlend[i],input=modal.querySelector('#mek'+i),val=input.valueAsNumber;
                    if(!Number.isFinite(val)||val<0||!input.validity.valid){showToast('Bitte einen gültigen Netto-Einkaufspreis eingeben.','info');return;}
                    const remember=Boolean(modal.querySelector('#mekCatalog'+i)?.checked);
                    busy=true;btn.disabled=true;
                    try{
                        await new Promise((resolve,reject)=>{
                            const tx=db.db.transaction(remember?['offers','materials']:['offers'],'readwrite');
                            const off=tx.objectStore('offers'), read=off.get(offerId), mats=remember?tx.objectStore('materials'):null, mat=mats?.get(f.m.id);
                            let error;
                            tx.oncomplete=resolve;
                            tx.onabort=()=>reject(error||tx.error||Error('Einkaufspreis konnte nicht gespeichert werden.'));
                            (mat||read).onsuccess=()=>{
                                try{
                                    const latest=read.result,line=latest?.positions?.[f.index];
                                    if(!line||JSON.stringify(line)!==JSON.stringify(f.it))throw Error('Das Angebot wurde geändert. Bitte nochmals öffnen.');
                                    const stamp=new Date().toISOString();
                                    if(remember){
                                        const m=mat.result;
                                        if(!m||JSON.stringify(m)!==JSON.stringify(f.m)||ktmCatalogUnit(m.unit)!==ktmCatalogUnit(line.unit))
                                            throw Error('Der Katalogeintrag wurde geändert. Bitte nochmals prüfen.');
                                        mats.put({...m,purchasePrice:val,updatedAt:stamp,_synced:false});
                                    }
                                    line.purchasePriceNet=val;
                                    off.put({...latest,updatedAt:stamp,_synced:false});
                                }catch(e){error=e;tx.abort();}
                            };
                        });
                        backgroundSyncPush().catch(console.warn);
                        const row=btn.closest('.mek-row');
                        row.replaceChildren(document.createTextNode('Pos. '+(f.index+1)+' · '+name(f)+' · EK gespeichert'));
                        showToast(remember?'Position und genau dieser Katalogartikel aktualisiert.':'EK für diese Position gespeichert.','success');
                    }catch(e){showToast(e.message,'error');btn.disabled=false;}
                    finally{busy=false;}
                }));
            },

            // Work on exact offer positions and a single unit. Do not write to catalogue prices.
            async harmonizeEk(idx) {
                const z = (window.__ekUebersicht || [])[idx];
                if (!z) { showToast('Artikel nicht mehr verfügbar. Bitte Ansicht neu laden.', 'info'); return; }
                const writable = o => o?.status === 'Angebot offen' || o?.status === 'Entwurf';
                const editable = z.verw.filter(v => writable(v.offer));
                if (!editable.length) { showToast('Für diesen Artikel gibt es keine bearbeitbaren Angebotsentwürfe.', 'info'); return; }
                const werte = [...new Set(editable.map(v => v.ek).filter(Number.isFinite).map(x => Math.round(x*100)/100))].sort((a,b)=>a-b);
                const standard = z.ekEinheit?.known ? Math.round(z.ekEinheit.ek*100)/100 : null;
                const preferred = werte.includes(standard) ? standard : null;
                const fingerprint = p => JSON.stringify(p ?? null);
                const perOffer = new Map();
                for (const v of editable) {
                    if (!perOffer.has(v.offer.id)) perOffer.set(v.offer.id,[]);
                    perOffer.get(v.offer.id).push(v);
                }
                let previous = document.querySelector('#modalContainer .ktm-ek-dialog');
                if (previous) { previous.querySelector('.save-btn')?.focus(); return; }
                const wahl = showModal(`Einkaufspreis vereinheitlichen: ${escapeHtml(z.m.name)}`, `
                    <p>Nur EK in offenen Angeboten, netto je <strong>${escapeHtml(z.unit)}</strong>. Materialstamm, Verkaufspreise und abgeschlossene Angebote bleiben unverändert.</p>
                    ${werte.map(w => `<label class="dup-item" style="cursor:pointer;">
                        <input type="radio" name="ekPick" value="${w}" ${w === preferred ? 'checked' : ''}>
                        <span style="flex:1;">${formatCurrency(w)}${w === standard ? ' (Standard-EK)' : ''}</span>
                    </label>`).join('')}
                    <div class="form-group">
                        <label for="ekEigen">Eigener EK (netto je ${escapeHtml(z.unit)})</label>
                        <input type="text" inputmode="decimal" id="ekEigen" placeholder="z. B. 1,90">
                    </div>`,
                    async (ov) => {
                        const value = ov.querySelector('#ekEigen').value.trim().replace(',','.');
                        const selected = ov.querySelector('input[name="ekPick"]:checked');
                        const ziel = value ? (/^\d+(?:\.\d{1,2})?$/.test(value) ? Number(value) : NaN) :
                            selected ? Number(selected.value) : NaN;
                        if (!Number.isFinite(ziel) || ziel < 0) {
                            showToast('Bitte einen Wert wählen oder einen gültigen Netto-EK eingeben.', 'error'); return;
                        }
                        let nSaved = 0;
                        try {
                            const materials = await db.getAll('materials');
                            const discounts = await getDealerDiscounts();
                            const plan = [];
                            for (const [id,uses] of perOffer) {
                                const current = await db.get('offers',id);
                                if (!writable(current)) continue;
                                const changes = uses.filter(v => fingerprint(current.positions?.[v.index]) === fingerprint(v.pos) &&
                                    (v.ek == null || Math.abs(v.ek-ziel)>=0.005));
                                if (!changes.length) continue;
                                const next = {...current,positions:[...current.positions]};
                                for (const v of changes) next.positions[v.index] = {...current.positions[v.index],purchasePriceNet:ziel};
                                const before = offerProfitCore(current,materials,discounts), after = offerProfitCore(next,materials,discounts);
                                plan.push({id,changes,number:current.offerNumber,before,after,source:current});
                            }
                            if (!plan.length) {
                                showToast('Keine passende offene Position zu ändern. Prüfe bei Bedarf die aktuelle Übersicht.', 'info'); return;
                            }
                            const ok = await showConfirm(
                                `Netto-EK auf <strong>${formatCurrency(ziel)} / ${escapeHtml(z.unit)}</strong> setzen?<br><br>` +
                                plan.slice(0,12).map(p=>`• ${escapeHtml(p.number||p.id)}: Marge ${p.before.margin.toFixed(1)} % → ${p.after.margin.toFixed(1)} %`).join('<br>')+
                                (plan.length>12?`<br>… und ${plan.length-12} weitere`:''),
                                {title:`${plan.length} offene Angebote ändern`,okText:'Jetzt vereinheitlichen',danger:false});
                            if (!ok) return;
                            const undo = [];
                            for (const p of plan) {
                                const fresh = await db.get('offers',p.id);
                                if (!writable(fresh) || (p.source.updatedAt && fresh.updatedAt !== p.source.updatedAt) ||
                                    p.changes.some(v=>fingerprint(fresh.positions?.[v.index])!==fingerprint(v.pos))) continue;
                                const next = {...fresh,positions:[...fresh.positions]};
                                for (const v of p.changes) next.positions[v.index] = {...fresh.positions[v.index],purchasePriceNet:ziel};
                                await db.put('offers',next);
                                undo.push({id:p.id, updatedAt:next.updatedAt, changes:p.changes.map(v=>({index:v.index,before:v.pos,after:next.positions[v.index]}))});
                                nSaved++;
                            }
                            if (!nSaved) { showToast('Angebote haben sich geändert. Bitte neu prüfen.', 'info'); return; }
                            ov.remove();
                            showUndoToast(`${nSaved} Angebot(e) vereinheitlicht${nSaved<plan.length?' · geänderte Angebote übersprungen':''}.`,async()=>{
                                let restored=0;
                                for (const u of undo) {
                                    const fresh=await db.get('offers',u.id);
                                    if (!writable(fresh) || (u.updatedAt && fresh.updatedAt!==u.updatedAt) ||
                                        u.changes.some(c=>fingerprint(fresh.positions?.[c.index])!==fingerprint(c.after))) continue;
                                    const positions=[...fresh.positions];
                                    for (const c of u.changes) positions[c.index]=c.before;
                                    await db.put('offers',{...fresh,positions}); restored++;
                                }
                                showToast(restored===undo.length?'Änderung rückgängig gemacht.':`${restored} Angebote wiederhergestellt. Neuere Änderungen bleiben erhalten.`,'info');
                                app.navigate('ekUebersicht');
                            });
                            app.navigate('ekUebersicht');
                        } catch (error) {
                            console.error('EK-Vereinheitlichung:',error);
                            showToast(nSaved ? `${nSaved} Angebote gespeichert; Rest fehlgeschlagen. Bitte Übersicht neu öffnen.` :
                                'Einkaufspreis konnte nicht gespeichert werden.', 'error');
                            if (nSaved) { ov.remove(); app.navigate('ekUebersicht'); }
                        }
                    });
                if (!wahl) { showToast('EK-Dialog konnte nicht angezeigt werden. Bitte Ansicht neu laden.', 'error'); return; }
                wahl.classList.add('ktm-ek-dialog');
                wahl.querySelector('.save-btn').textContent = 'Vorschau prüfen';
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
                q('#saBrutto')?.addEventListener('change', (e) => { S.bruttoAnzeige = e.target.checked; saEntwurfSpeichern(); renderSchnellAngebot(); });
                q('#saRabatt')?.addEventListener('change', (e) => {
                    const value=parseCustomerDiscountPct(e.target.value,100);
                    if(value==null&&e.target.value!=='')showToast('Bitte einen Rabatt zwischen 0 und 100 % eingeben.','error');
                    else S.rabatt=value;
                    saEntwurfSpeichern();renderSchnellAngebot();
                });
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
                            const r2 = (typeof ekPerSalesUnit === 'function') ? ekPerSalesUnit(m, dd, m.unit || 'Stk') : { known: false };
                            z.name = m.name;
                            z.einheit = m.unit || 'Stk';
                            z.materialId = m.id;
                            z.category = m.category || 'Zubehör';
                            z.neu = false;
                            z.vkNetto = (typeof matNetto === 'function') ? matNetto(m) : (Number(m.sellingPrice) || 0);
                            z.ekNetto = r2.known ? Math.round(r2.ek * 100) / 100 : 0;
                            z.aufschlag = saAufschlagAusVk(z);
                            saEntwurfSpeichern();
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

                if(this.saCreating)return;
                if(!S.customerId&&!S.kundeFrei.trim()){showToast('Bitte einen Kunden wählen oder einen Namen eintippen.','error');return;}
                this.saCreating=true;
                const createButton=document.getElementById('saErstellen');
                if(createButton)createButton.disabled=true;
                try{
                // Neue Artikel anbieten, bevor das Angebot entsteht
                for (let i = 0; i < S.zeilen.length; i++) {
                    const z = S.zeilen[i];
                    if (z.name && !z.materialId && (Number(z.menge) || 0) > 0) {
                        await app.saAlsMaterialSpeichern(i, true);
                    }
                }

                let customerId = S.customerId || null;
                let kundenName = S.kundeFrei.trim();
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
                const projektId = await db.add('projects', {
                    title: S.titel || 'Angebot',
                    customerId, status: 'Angebot offen', source: 'Schnell-Angebot',
                    createdAt: new Date().toISOString()
                });

                const MWST = (typeof MAT_VAT === 'number') ? MAT_VAT : 0.20;
                const positionen=zeilen.map(saOfferPosition);
                const rate=(S.rabatt??await getMaterialCustomerDiscount())/100;

                const entwurf = {
                    offerNumber: await getNextAutoNumber(),
                    projectId: projektId, customerId,
                    positions: positionen,
                    vatEnabled: true, vatRate: MWST,
                    discountEnabled: rate>0, discountRate:rate, discountScope:'material',
                    status: 'Angebot offen',
                    createdAt: new Date().toISOString(),
                    notes: ''
                };
                const R = recomputeOffer(entwurf);
                Object.assign(entwurf, {
                    subtotal: R.net, netAfterDiscount: R.netAfter,
                    discountAmount: R.globalDiscount, vatAmount: R.vatAmount, totalPrice: R.total
                });
                const offerId = await db.add('offers', entwurf);

                showToast(`Angebot ${entwurf.offerNumber} für ${cust ? `${cust.firstName || ''} ${cust.lastName || ''}`.trim() : 'Kunde'} erstellt – ${formatCurrency(R.total)}.`, 'success');
                await saEntwurfVerwerfen();   // Entwurf ist verbraucht
                app.navigate('offers');
                }catch(error){console.warn(error);showToast('Schnell-Angebot konnte nicht gespeichert werden.','error');}
                finally{this.saCreating=false;if(createButton)createButton.disabled=false;}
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
                const ok = await showConfirm(`Es werden ${count} Einträge (Samsung, Daikin, LG, Hisense, Bosch, SUMO – inkl. Komplett-Sets) abgeglichen.<br><br><strong>Neue</strong> Geräte werden angelegt, <strong>Vorhandene Artikel</strong> behalten individuell hinterlegte Preise. Eindeutige Altpreise erhalten bei Klima, Kupfer und passendem Kondensat einmalig 3 %.<br><br>Deine eigenen Angaben bleiben erhalten: Bestand, Einkaufspreis, Bilder und Favoriten werden nicht überschrieben. Fortfahren?`, { title: 'Katalog importieren / aktualisieren', okText: 'Abgleichen', danger: false });
                if (ok) this.importHerstellerKatalog();
            },

            async importHerstellerKatalog() {
                const katalog = window.KTM_KATALOG || [];
                if (!katalog.length) { showToast('Kein Katalog gefunden.', 'error'); return; }

                const audit = window.ktmCatalogAudit;
                const currentReference = audit.priceReference(katalog);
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
                    const ref = currentReference(item);
                    if (cur) {
                        if (ktmCatalogSupplier(cur) || ktmCatalogUnit(cur.unit) !== ktmCatalogUnit(item.unit) ||
                            (Number(cur.bundleLength)||0) !== (Number(item.bundleLength)||0)) { unchanged++; continue; }
                        const current = audit.net(cur);
                        const oldList = ref?.uplift && current != null && audit.cents(current) === audit.cents(ref.base) &&
                            currentReference(cur)?.expected === ref.expected;
                        const fill = current == null && ref && currentReference(cur)?.expected === ref.expected;
                        const setNet = oldList || fill;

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
                            ...(setNet ? { sellingPrice: ref.expected, priceIncludesVat: false } : {}),
                            notes: item.notes || cur.notes || ''
                        };
                        const changed = ['name','series','category','bauart','size','sellingPrice','priceIncludesVat','notes']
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
                        unit: item.unit || 'Stk',
                        bundleLength: item.bundleLength ?? undefined,
                        purchasePrice: 0,
                        sellingPrice: ref?.expected ?? 0,
                        priceIncludesVat: false,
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

            // ===== Einkaufsrabatte nach Lieferant oder Marke =====
            async openDealerDiscounts() {
                const [raw,mats,schiessl] = await Promise.all([
                    getSetting('dealerDiscounts',''),db.getAll('materials'),
                    ktmPrivatePrices.get('rebate').catch(()=>undefined),
                ]);
                const parse = raw => {
                    try {
                        const o=JSON.parse(raw);
                        return o && typeof o==='object' && !Array.isArray(o) ? o : {};
                    } catch { return {}; }
                };
                const map=parse(raw);
                const supplierPrefix='Lieferant:';
                const brand=window.ktmIsManufacturerLabel;
                const supplier=window.ktmIsSupplierLabel;
                const numbered = value => value == null || String(value).trim()==='' || !Number.isFinite(Number(value)) || Number(value)<0 || Number(value)>100 ? '' : String(Number(value));
                const labels = (values,valid) => [...new Map(values.map(x=>String(x??'').trim()).filter(valid).map(x=>[x.toLowerCase(),x])).values()].sort((a,b)=>a.localeCompare(b,'de-AT'));
                const suppliers=labels(['Klimastore','Technocold',...mats.map(m=>m.supplier),...Object.keys(map).filter(k=>k.startsWith(supplierPrefix)).map(k=>k.slice(supplierPrefix.length))],x=>supplier(x)&&x.toLowerCase()!=='schiessl');
                const brands=labels(['Bosch','Daikin','Hisense','LG','Samsung',...mats.map(m=>m.manufacturer),...Object.keys(map)],brand);
                const count=Object.keys(map).filter(k=>!brand(k)&&!k.startsWith(supplierPrefix)&&!k.includes('|')).length;
                const field=(k,label,val)=>`<div class="dd-row"><label>${escapeHtml(label)}</label><div class="dd-input"><input aria-label="${escapeHtml(label+' Einkaufsrabatt')}" type="number" min="0" max="100" step="any" data-dd-key="${escapeHtml(k)}" value="${numbered(val)}" placeholder="offen"> <span>%</span></div></div>`;
                const mapped = (key)=>Object.keys(map).find(k=>k.trim().toLowerCase()===key.toLowerCase())??key;
                const modal=showModal('Einkaufsrabatte nach Lieferant und Marke',`
                    <p>Ein Rabatt gilt für die ganze Liste deiner Lieferanten oder Marke. Leer heißt unbekannt; 0 % heißt kein Rabatt. Feste Einkaufspreise und Artikelrabatte bleiben erhalten.</p>
                    <h4>Lieferanten</h4>
                    <div class="dd-list">
                        ${field('@local-schiessl','Schiessl',schiessl)}
                        ${suppliers.map(x=>{const k=mapped(supplierPrefix+x);return field(k,x,map[k]);}).join('')}
                    </div>
                    <p>Schiessl wird nur in diesem Browser gespeichert. Für eine ganze neue Preisliste öffne den Produktkatalog.</p>
                    <button class="btn btn-outline btn-sm" type="button" data-dd-catalog>Zum Produktkatalog</button>
                    <h4 style="margin-top:14px">Marken</h4>
                    <div class="dd-list">
                        ${brands.map(x=>{const k=mapped(x);return field(k,x,map[k]);}).join('')}
                    </div>
                    <p>Bei einem bekannten Lieferanten gilt dessen Rabatt. Ohne Lieferantenrabatt gilt der Markenrabatt. Ein gespeicherter Rabatt für genau diese Kombination hat Vorrang. Rabatte werden nicht zusammengerechnet.</p>
                    ${count?`<p>${count} unklare alte Einträge bleiben gespeichert, werden aber nicht als Marken verwendet. Artikelnummern und Warengruppen sind keine Marken.</p>`:''}
                    <div class="form-group">
                        <label for="ddNewBrand">Weitere Marke hinzufügen</label>
                        <input type="text" id="ddNewBrand" placeholder="Markenname">
                    </div>
                    <p data-dd-error role="status"></p>
                `,async overlay=>{
                    const error=overlay.querySelector('[data-dd-error]');
                    error.textContent='';
                    const fields=[...overlay.querySelectorAll('input[data-dd-key]')];
                    if(fields.some(input=>!input.validity.valid)){
                        error.textContent='Bitte einen Rabatt zwischen 0 und 100 % eingeben.';return;
                    }
                    const nb=overlay.querySelector('#ddNewBrand').value.trim();
                    if(nb&&!brand(nb)){error.textContent='Bitte einen Markennamen eingeben, keine Nummer oder Warengruppe.';return;}
                    try {
                        const next=Object.assign(Object.create(null),parse(await getSetting('dealerDiscounts','')));
                        let changed=false,privateChange;
                        for(const input of fields){
                            if(input.value===input.defaultValue)continue;
                            const k=input.dataset.ddKey, v=input.value===''?null:Number(input.value);
                            if(k==='@local-schiessl'){privateChange=v;continue;}
                            if(v==null)delete next[k];else next[k]=v;
                            changed=true;
                        }
                        if(nb && !Object.keys(next).some(k=>k.trim().toLowerCase()===nb.toLowerCase())){
                            next[nb]=null;changed=true;
                        }
                        if(changed)await setSetting('dealerDiscounts',JSON.stringify(next));
                        if(privateChange!==undefined)await ktmPrivatePrices.set('rebate',privateChange===null?null:String(privateChange));
                        window.__ktmDealerDiscounts=null;
                        overlay.remove();
                        showToast('Einkaufsrabatte gespeichert.','success');
                    }catch{error.textContent='Die Änderung konnte nicht vollständig gespeichert werden. Bitte erneut öffnen und prüfen.';}
                });
                modal?.querySelector('[data-dd-catalog]')?.addEventListener('click',()=>{
                    modal.remove();app.navigate('produktkatalog');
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
                            <div class="form-group"><label>Listenpreis / Verkaufspreis (€)</label><input type="number" id="matSellingPrice" step="0.01" value="${mat?.sellingPrice || 0}"><div style="font-size:11.5px;color:var(--text-muted);margin-top:3px;">Der Preis, den der Kunde zahlt. Der Einkaufspreis wird daraus per Rabatt berechnet.</div></div>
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
                        // WICHTIG: offer.positions[].category ist eine SNAPSHOT-Kopie vom
                        // Moment des Hinzufuegens - nicht live mit dem Material verknuepft.
                        // Aendert man hier die Kategorie (z.B. von 'Arbeitsleistung' auf
                        // 'Zubehör'), bleibt jede bereits erstellte Angebotsposition sonst
                        // fuer immer auf der alten Kategorie stehen: 'Einkaufspreis fehlt'
                        // verschwindet dann nie, egal was man am Material aendert.
                        // Deshalb bei Kategoriewechsel alle bestehenden Positionen nachziehen.
                        const kategorieAlt = mat?.category || '';
                        const kategorieNeu = data.category;
                        if (id) {
                            data.id = id;
                            data.createdAt = mat.createdAt;
                            await db.put('materials', data);
                        } else {
                            savedId = await db.add('materials', data);
                        }
                        if (id && kategorieNeu !== kategorieAlt) {
                            const alleAngebote = await db.getAll('offers');
                            let betroffeneAngebote = 0, betroffenePositionen = 0;
                            for (const o of alleAngebote) {
                                let geaendert = false;
                                for (const p of (o.positions || [])) {
                                    if (String(p.materialId) === String(id) && p.category !== kategorieNeu) {
                                        p.category = kategorieNeu;
                                        geaendert = true; betroffenePositionen++;
                                    }
                                }
                                if (geaendert) { await db.put('offers', o); betroffeneAngebote++; }
                            }
                            if (betroffenePositionen > 0) {
                                showToast(`Kategorie aktualisiert – ${betroffenePositionen} Position${betroffenePositionen > 1 ? 'en' : ''} in ${betroffeneAngebote} Angebot${betroffeneAngebote > 1 ? 'en' : ''} angepasst.`, 'success');
                            }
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
                    const suggestedRate = () => ktmCatalogPrice({...mat,manufacturer:brandOf(),dealerDiscount:null},discounts);
                    const effectiveDiscount = () => {
                        const manual = discEl.value.trim();
                        if (manual !== '') return parseFloat(manual) || 0;
                        return suggestedRate().dealerDiscountPercent;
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
                        const brandRate = suggestedRate().dealerDiscountPercent;
                        const rebateSource=suggestedRate().dealerSource;
                        let discInfo;
                        if (hasIndividual) {
                            discInfo = `Individueller Rabatt ${parseFloat(discEl.value) || 0}%` + (brandRate != null ? ` <a href="#" id="matDiscReset" style="color:var(--accent);font-weight:600;">↺ Standard anwenden (${brandRate}%)</a>` : '');
                        } else if (disc != null) {
                            discInfo = `Rabatt ${disc}% (${rebateSource==='Lieferantenrabatt'?'Lieferant':'Marke'})`;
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
    if (project.calcData?.quattro?.status==='draft') {showToast('Quattro-Entwurf: Erst Geräte und Material übernehmen.','info');return;}
    const customer = project.customerId ? await db.get('customers', project.customerId) : null;
    if (!customer) { showToast('Kein Kunde zugewiesen.', 'error'); return; }

    const materials = await db.getAll('materials');
    const dealerDiscounts = await getDealerDiscounts();
    const cooling = calculateCoolingCapacity(project.rooms || []);
    const manufacturers = [...new Set(materials.map(m => m.manufacturer).filter(Boolean))];
    const defaults = await loadOfferDefaults();

    let selected = [], loadingPositions=false, loadGeneration=0;
    const projectOverrides=new Map();
    const rememberPosition=(p,removed=false)=>{
        if(p._projectSelection)projectOverrides.set(p._projectSelection,removed?null:{...p});
    };
    let activeFilter = 'Alle';

    // --- Räume für das Angebot: standardmäßig ALLE aktiv ---
    const offerRooms = (project.rooms || []).map(r => String(r.id));
    let activeRooms = new Set([...offerRooms, '__none__']);   // '__none__' = Positionen ohne Raum

    // Import only the selected, valid project rows. Free-text items must never be merged by an empty ID.
    async function buildPositionsFromProject(selection) {
        const [pms,freshMats]=await Promise.all([db.getByIndex('projectMaterials','projectId',projectId),db.getAll('materials')]);
        const byId=new Map(freshMats.map(m=>[String(m.id),m]));
        const roomName=rid=>(project.rooms||[]).find(r=>String(r.id)===String(rid))?.name||'';
        const agg=new Map();
        for(const row of pms||[]){
            const rkey=row.roomId!=null&&offerRooms.includes(String(row.roomId))?String(row.roomId):'__none__';
            const qty=Number(row.quantity);
            if(!selection.has(rkey)||!Number.isFinite(qty)||qty<=0)continue;
            const mat=byId.get(String(row.materialId));
            const unit=row.unit||mat?.unit||'Stk';
            const hasPrice=row.price!=null&&String(row.price).trim()!=='';
            const price=hasPrice?Number(row.price):matUnitPrice(mat,unit);
            if(!Number.isFinite(price)||price<0)continue;
            // Legacy project rows without a flag were stored in gross prices.
            const priceIncludesVat=hasPrice?row.priceIncludesVat!==false:true;
            const cost=ekForOfferPosition({unit,purchasePriceNet:row._ktmCatalogEkNet},mat,dealerDiscounts);
            const purchasePriceNet=cost.known?cost.ek:null;
            const size=row.size||mat?.size||'';
            const key=JSON.stringify([mat?.id??'free:'+row.id,unit,price,priceIncludesVat,purchasePriceNet,size]);
            if(!agg.has(key))agg.set(key,{
                materialId:mat?.id,name:mat?.name||row.name||row.note||'Material',
                unit,price,priceIncludesVat,purchasePriceNet,quantity:0,manufacturer:mat?.manufacturer||'',
                articleNumber:mat?.articleNumber||'',category:mat?.category||row.category||'',size,rooms:new Set(),ids:[]
            });
            const line=agg.get(key);
            line.quantity+=qty;line.ids.push(String(row.id));
            const rn=roomName(row.roomId);if(rn)line.rooms.add(rn);
        }
        return [...agg].map(([key,line])=>({
            materialId:line.materialId,name:line.name,unit:line.unit,price:line.price,
            ...(line.purchasePriceNet==null?{}:{purchasePriceNet:line.purchasePriceNet}),
            priceIncludesVat:line.priceIncludesVat,quantity:line.quantity,
            manufacturer:line.manufacturer,articleNumber:line.articleNumber,category:line.category,
            description:[line.size,[...line.rooms].join(', ')].filter(Boolean).join(' · '),image:'',
            _projectSelection:JSON.stringify([key,line.ids.sort()])
        }));
    }

    const stdDiscount = project.calcData?.standardMontageDraft?.discountPercent;
    const projectDefaultDiscount = Number.isFinite(stdDiscount)&&stdDiscount>=0&&stdDiscount<100
        ? stdDiscount : defaults.defaultDiscount;
    let offerSettings = {
        offerNumber: defaults.autoNumber ? await getNextAutoNumber() : '',
        autoNumber: defaults.autoNumber,
        offerDate: toLocalDateString(new Date()),
        validUntilEnabled: defaults.validUntilEnabled,
        validUntil: toLocalDateString(new Date(Date.now() + defaults.defaultValidDays * 86400000)),
        vatEnabled: defaults.vatEnabled,
        vatRate: defaults.defaultVatRate,
        discountEnabled: projectDefaultDiscount > 0,
        discountRate: projectDefaultDiscount,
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
                    <button type="button" class="btn btn-sm btn-outline" id="offerReloadProject" title="Gespeicherte Projektpositionen neu laden">↻ Projekt-Material</button>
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

            if(loadingPositions||overlay.querySelector('.offer-qty-input:invalid, .offer-price-input:invalid')){
                showToast('Bitte warte auf die Positionen und prüfe Menge und Preis.','error');return;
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
            await saveOfferDefault('defaultVatRate', vatRate);
            await saveOfferDefault('validUntilEnabled', validUntilEnabled);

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
                positions:selected.map(({_projectSelection,...position})=>{
                    const mat=materials.find(m=>position.materialId!=null&&String(m.id)===String(position.materialId));
                    const ek=ekForOfferPosition(position,mat,dealerDiscounts);
                    return ek.known?{...position,purchasePriceNet:ek.ek}:position;
                }),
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

            await db.add('offers', offerData);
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
            discountRate: Math.min(100,Math.max(0,Number(offerSettings.discountRate)||0))/100,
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

    function shownPositionGross(it){
        return (Number(it.price)||0)*(Number(it.quantity)||0)*(it.priceIncludesVat?1:1+vatForPos(it));
    }
    function refreshOfferRow(input,position){
        const cell=input.closest('.offer-pos-item').querySelector('[data-offer-line-total]');
        const gross=shownPositionGross(position), pct=Number(position.discount)||0;
        cell.innerHTML=formatCurrency(gross*(1-pct/100))+(pct>0?`<div style="font-size:10px;color:var(--text-muted);text-decoration:line-through;">${formatCurrency(gross)}</div>`:'');
        rememberPosition(position);
        renderSummary();
    }

    function renderPosList() {
        const list = modal.querySelector('#offerPosList');
        list.innerHTML = selected.map((s, idx) => {
            const lineNet = shownPositionGross(s);
            const disc = Number(s.discount) || 0;
            const lineAfter = lineNet * (1 - disc / 100);
            return `
            <div class="offer-pos-item">
                <div>
                    <div class="pos-name">${escapeHtml(s.name)}</div>
                    <div class="pos-meta">${escapeHtml(s.manufacturer || '')} ${s.articleNumber ? '· ' + escapeHtml(s.articleNumber) : ''}</div>
                </div>
                <div class="offer-pos-price"><input type="number" min="0" step="any" value="${s.price}" data-price="${idx}" required class="offer-price-input" title="Verkaufspreis ${s.priceIncludesVat?'brutto':'netto'} je Einheit">€</div>
                <input type="number" required min="0.000001" step="any" value="${s.quantity}" data-idx="${idx}" class="offer-qty-input" title="Menge ${escapeHtml(s.unit||'')}">
                <div class="offer-pos-disc"><input type="number" min="0" max="100" step="1" value="${disc || ''}" placeholder="0" data-disc="${idx}" class="offer-disc-input" title="Rabatt auf diese Position in %"><span>%</span></div>
                <div data-offer-line-total style="text-align:right;font-weight:600;">${formatCurrency(lineAfter)}${disc > 0 ? `<div style="font-size:10px;color:var(--text-muted);text-decoration:line-through;">${formatCurrency(lineNet)}</div>` : ''}</div>
                <button class="btn btn-sm btn-danger" data-remove="${idx}" style="padding:4px 8px;">✕</button>
            </div>
        `;
        }).join('') || '<div style="color:var(--text-muted);font-size:13px;padding:12px;text-align:center;">Noch keine Positionen ausgewählt.</div>';

        for(const [selector,field,index] of [
            ['.offer-disc-input','discount','disc'],['.offer-price-input','price','price'],['.offer-qty-input','quantity','idx']
        ]){
            list.querySelectorAll(selector).forEach(input=>input.addEventListener('input',()=>{
                const position=selected[Number(input.dataset[index])];
                if(!position)return;
                const num=input.valueAsNumber;
                if(field==='discount')position.discount=Math.min(100,Math.max(0,Number.isFinite(num)?num:0));
                else{
                    if(!Number.isFinite(num)||num<0||field==='quantity'&&num<=0)return;
                    position[field]=num;
                }
                // Quote-specific changes never overwrite the catalogue or open a second dialog.
                refreshOfferRow(input,position);
            }));
        }
        list.querySelectorAll('[data-remove]').forEach(btn=>btn.addEventListener('click',()=>{
            const [removed]=selected.splice(Number(btn.dataset.remove),1);
            if(removed)rememberPosition(removed,true);
            renderPosList();
            renderSummary();
        }));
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
            discountRate: Math.min(100,Math.max(0,Number(offerSettings.discountRate)||0))/100,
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
    function purchaseUnitFor(it) {
        const m=materials.find(mm=>it.materialId!=null&&String(mm.id)===String(it.materialId));
        return ekForOfferPosition(it,m,dealerDiscounts);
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
            if (isLaborPos(it)) { laborVK += vkLine; return; }
            materialVK += vkLine;
            const ek=purchaseUnitFor(it);
            if (ek.known) {
                const ekLine = ek.ek * qty;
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
        const existing = selected.find(s => !s._projectSelection && s.materialId === materialId);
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
    async function reloadFromRooms(toast=false) {
        const turn=++loadGeneration;
        loadingPositions=true;
        try{
            const pos=await buildPositionsFromProject(new Set(activeRooms));
            if(turn!==loadGeneration||!modal.isConnected)return;
            const manual=selected.filter(p=>!p._projectSelection);
            const imported=pos.map(p=>projectOverrides.has(p._projectSelection)?projectOverrides.get(p._projectSelection):p).filter(Boolean);
            selected=[...imported,...manual];
            renderPosList();
            renderSummary();
            renderRoomPicker();
            if(toast)showToast(pos.length?'Projektpositionen geladen.':'Keine Projektpositionen in dieser Auswahl.','info');
        }catch(e){if(turn===loadGeneration)showToast('Projektpositionen konnten nicht geladen werden.','error');}
        finally{if(turn===loadGeneration)loadingPositions=false;}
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

    modal.querySelector('#offerReloadProject')?.addEventListener('click',async ()=>{
        if(projectOverrides.size&&!await showConfirm(
            'Projektpositionen neu laden und ihre Änderungen in diesem Entwurf zurücksetzen? Eigene Ergänzungen bleiben.',
            {title:'Projektpositionen neu laden',okText:'Neu laden',danger:false}))return;
        projectOverrides.clear();
        await reloadFromRooms(true);
    });
    renderRoomPicker();
    reloadFromRooms();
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
                const wsData = [['Artikelname', 'Hersteller', 'Artikelnummer', 'Kategorie', 'Einheit', 'Einkaufspreis', 'Verkaufspreis', 'Notizen']];
                for (const m of materials) {
                    wsData.push([m.name, m.manufacturer, m.articleNumber, m.category, m.unit, m.purchasePrice, m.sellingPrice, m.notes]);
                }
                const ws = XLSX.utils.aoa_to_sheet(wsData);
                const wb = XLSX.utils.book_new();
                XLSX.utils.book_append_sheet(wb, ws, 'Materialien');
                XLSX.writeFile(wb, 'KTM_Materialliste.xlsx');
                showToast('Material-Excel exportiert.', 'success');
            },

            async importMaterialsExcel() {
                const input = document.createElement('input');
                input.type = 'file';
                input.accept = '.xlsx,.xls';
                input.onchange = async (e) => {
                    const file = e.target.files[0];
                    if (!file) return;
                    const data = await file.arrayBuffer();
                    const wb = XLSX.read(data);
                    const sheetName = wb.SheetNames.find(n => /material/i.test(n)) || wb.SheetNames[0];
                    const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1 });

                    const existing = await db.getAll('materials');
                    const existingNames = new Set(existing.map(m => m.name));
                    let imported = 0, skipped = 0;

                    for (let i = 1; i < rows.length; i++) {
                        let name, manufacturer, articleNumber, category, unit, purchasePrice, sellingPrice, notes;
                        name = rows[i][0]; manufacturer = rows[i][1]; articleNumber = rows[i][2]; category = rows[i][3]; unit = rows[i][4]; purchasePrice = rows[i][5]; sellingPrice = rows[i][6]; notes = rows[i][7];

                        if (name) {
                            if (existingNames.has(name.toString())) { skipped++; continue; }
                            await db.add('materials', {
                                name: String(name),
                                manufacturer: String(manufacturer || ''),
                                articleNumber: String(articleNumber || ''),
                                category: String(category || ''),
                                unit: String(unit || 'Stk'),
                                purchasePrice: parseFloat(purchasePrice) || 0,
                                sellingPrice: parseFloat(sellingPrice) || 0,
                                notes: String(notes || ''),
                                createdAt: new Date().toISOString(),
                            });
                            existingNames.add(String(name));
                            imported++;
                        }
                    }
                    showToast(`${imported} Artikel importiert${skipped ? `, ${skipped} übersprungen` : ''}`, 'success');
                    this.navigate('materials');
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
                showToast('Der alte Excel-Komplettimport ist deaktiviert, damit keine gemeinsamen Daten überschrieben werden.', 'info');
                this.navigate('backup');
            },

            async createBackup(notify = true) {
                try {
                    const filename=ktmBackupDownload(await db.exportAllData());
                    if(notify) showToast('Backup-Download gestartet. Datei in Downloads prüfen.', 'success');
                    return filename;
                } catch(err) {
                    if(notify) { showToast('Backup konnte nicht angeboten werden.', 'error'); return null; }
                    throw err;
                }
            },

            async restoreBackup() {
                this.navigate('backup');
                showToast('Die Wiederherstellungsprobe prüft nur eine getrennte lokale Kopie.', 'info');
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

        if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
            window.addEventListener('load', () => {
                navigator.serviceWorker.register('sw.js').catch((err) => {
                    console.warn('Service Worker konnte nicht registriert werden:', err);
                });
            });
        }

