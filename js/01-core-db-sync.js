
        // ============================================================
        // ============ SUPABASE CONFIG & HELPER ======================
        // ============================================================
        const SUPABASE_URL = 'https://byajcepqydkyoegztcgj.supabase.co';
        const SUPABASE_ANON_KEY = 'sb_publishable_s3zhy_TO4KWnVQN1XSYDHg_zcOwA6Qn';

        // Supabase wird defensiv initialisiert: Falls das CDN-Script (z.B. wegen
        // fehlender Internetverbindung) nicht lädt, darf die App trotzdem starten.
        let sb = null;
        let supabaseAvailable = false;
        try {
            if (window.supabase && typeof window.supabase.createClient === 'function') {
                sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
                // Cloud-Abgleich erst NACH der Anmeldung (Supabase-Login). Ohne Anmeldung
                // arbeitet die App lokal weiter; supabaseAvailable wird in ktmAuthReady gesetzt.
            } else {
                console.warn('Supabase SDK nicht geladen – App läuft im Offline-/Lokal-Modus.');
            }
        } catch (e) {
            console.warn('Supabase-Initialisierung fehlgeschlagen:', e);
        }
        // ---- Anmeldung (Supabase Auth) ----
        // Ohne gültige Sitzung wird NICHT synchronisiert. So kann nach dem Einschalten
        // des Zugriffsschutzes (RLS) nie ein leerer Abruf lokale Daten verdrängen.
        let ktmAuthSession = null;
        let ktmCloudStarted = false;
        function ktmStartCloud() {
            if (ktmCloudStarted || !supabaseAvailable || !navigator.onLine) return;
            ktmCloudStarted = true;
            initialFullSync().then(initRealtime);
        }
        const ktmAuthReady = (async () => {
            if (!sb) return null;
            try {
                const { data } = await sb.auth.getSession();
                ktmAuthSession = data?.session || null;
            } catch (e) { console.warn('Anmeldestatus nicht lesbar:', e); }
            supabaseAvailable = !!ktmAuthSession;
            try {
                sb.auth.onAuthStateChange((event, session) => {
                    ktmAuthSession = session || null;
                    supabaseAvailable = !!session;
                    if (event === 'PASSWORD_RECOVERY') setTimeout(() => window.ktmAuthUI?.recovery(), 300);
                    if (event === 'SIGNED_IN' && session) setTimeout(ktmStartCloud, 0);
                    setTimeout(() => { try { window.ktmAuthUI?.update(); publishKtmSyncStatus(); } catch (e) {} }, 0);
                });
            } catch (e) { console.warn('Anmelde-Ereignisse nicht verfügbar:', e); }
            return ktmAuthSession;
        })();
// Lokale Store-Namen -> Supabase-Tabellennamen (snake_case)
        const TABLE_MAP = { projectMaterials: 'project_materials', refrigerantLog: 'refrigerant_log' };
        const sbTable = (t) => TABLE_MAP[t] || t;
        const localStore = (t) => Object.keys(TABLE_MAP).find(k => TABLE_MAP[k] === t) || t;

        const FIELD_MAP = {
  firstName: 'first_name',
  lastName: 'last_name',
  houseNumber: 'house_number',
  customerId: 'customer_id',
  projectId: 'project_id',

  articleNumber: 'article_number',
  purchasePrice: 'purchase_price',
  sellingPrice: 'selling_price',
  materialId: 'material_id',
  roomId: 'room_id',
  customData: 'custom_data',
  invoiceNumber: 'invoice_number',
  offerId: 'offer_id',
  dueDate: 'due_date',
  skontoRate: 'skonto_rate',
  skontoDays: 'skonto_days',
  minStock: 'min_stock',
  bundleLength: 'bundle_length',

  offerNumber: 'offer_number',
  offerDate: 'offer_date',
  validUntil: 'valid_until',
  validUntilEnabled: 'valid_until_enabled',

  vatEnabled: 'vat_enabled',
  vatRate: 'vat_rate',
  vatAmount: 'vat_amount',

  discountEnabled: 'discount_enabled',
  discountRate: 'discount_rate',
  discountAmount: 'discount_amount',
  discountScope: 'discount_scope',

  agreedPrice: 'agreed_price',
  depositAmount: 'deposit_amount',
  depositDate: 'deposit_date',
  netMode: 'net_mode',
  dealerDiscount: 'dealer_discount',
  openMeters: 'open_meters',
  priceIncludesVat: 'price_includes_vat',

  netAfterDiscount: 'net_after_discount',
  netPrice: 'net_price',
  calcData: 'calc_data',
  variantOf: 'variant_of',

  totalPrice: 'total_price',
  coolingRecommendation: 'cooling_recommendation',
  coolingDetails: 'cooling_details',

  contactPerson: 'contact_person',
  contactPhone: 'contact_phone',
  contactEmail: 'contact_email',

  siteAddress: 'site_address',

  createdAt: 'created_at',
  updatedAt: 'updated_at'
};
        const REVERSE_MAP = Object.fromEntries(Object.entries(FIELD_MAP).map(([k,v])=>[v,k]));
// The invoice endpoint has no private access control for internal purchase amounts.
function ktmLocalInvoiceEk(table, key) {
    return table === 'invoices' && (key === 'ekOverride' || key === 'ek_override');
}
function toSnake(o, table) {
    const r = {};
    for (const k in o) {
        if (ktmLocalInvoiceEk(table, k)) continue;
        // _pushedAt fehlte hier: das lokale Meta-Feld ging an Supabase, die Spalte
        // existiert dort nicht, und die Selbstheilung musste sie bei JEDEM Push
        // erneut entfernen - ein unnoetiger zusaetzlicher Server-Roundtrip pro Satz.
        if (['_synced', '_remote', '_pushedAt', '_ktmSyncMissing', '_ktmCatalogEkNet', 'rooms', 'images', 'offers'].includes(k)) continue;
        // Aeltere Angebote koennen fuer einen fehlenden Fixpreis Leertext enthalten.
        // Die NUMERIC-Spalte erwartet null; eine echte Null muss erhalten bleiben.
        const value = o[k];
        r[FIELD_MAP[k] || k] = (k === 'agreedPrice' || k === 'agreed_price') &&
            typeof value === 'string' && value.trim() === '' ? null : value;
    }
    return r;
}

        function toCamel(o, table) {
            const r={};
            for(const k in o) if(!ktmLocalInvoiceEk(table,k)) r[REVERSE_MAP[k]||k]=o[k];
            return r;
        }

        // The socket only signals connectivity. Data confirmation is derived
        // from the latest completed checks and the local upload/delete queues.
        const ktmSyncState = {busy:false, uploadBusy:false, pulled:false, pullProblem:0,
            pushProblem:0, localAhead:0, localError:false, realtime:'unchecked', inventory:null, lastChecked:null};
        let ktmSyncRefreshTimer=null;
        let ktmSyncRefreshTag=0;
        function getKtmSyncStatus() {
            const state=ktmSyncState;
            const inv=state.inventory;
            const pending=(inv?.writes ?? 0)+(inv?.deletes ?? 0);
            let mode='unknown', text='Cloud-Abgleich noch nicht geprüft';
            const parts=[];
            if(inv?.writes) parts.push(inv.writes+' Upload'+(inv.writes===1?'':'s')+' offen');
            if(inv?.deletes) parts.push(inv.deletes+' Löschung'+(inv.deletes===1?'':'en')+' offen');
            if(inv?.partial) parts.push(inv.partial+' Datensätze mit nur lokal gespeicherten Feldern');
            if(inv?.localInvoiceEk) parts.push('Manuell erfasste Rechnungs-Einkaufspreise: nur auf diesem Gerät');
            if(state.pullProblem) parts.push('Cloud-Antwort für '+state.pullProblem+' Bereiche unvollständig');
            if(state.localAhead) parts.push(state.localAhead+' lokal neuere Fassungen ohne bestätigten Abgleich');
            if(state.pushProblem) parts.push('Letzter Upload nicht vollständig bestätigt');
            if(state.localError) parts.push('Lokalen Datenstand nicht vollständig lesbar');
            if(state.realtime==='degraded') parts.push('Live-Verbindung gestört');
            if(state.lastChecked) parts.push('Letzte Prüfung: '+new Date(state.lastChecked).toLocaleString('de-AT'));
            if(state.busy||state.uploadBusy) { mode='checking'; text='Cloud-Abgleich läuft …'; }
            else if(!navigator.onLine || !supabaseAvailable) {
                mode='local'; text=(!navigator.onLine?'Offline':(sb&&!ktmAuthSession?'Nicht angemeldet':'Cloud nicht verfügbar'))+(pending?' · lokale Änderungen offen':' · nur dieses Gerät');
            } else if(state.localError || state.pushProblem || state.pullProblem || state.localAhead || inv?.partial) {
                mode='error'; text='Cloud-Abgleich unvollständig';
            } else if(pending) {
                mode='pending'; text=pending+' Änderungen nur lokal / ausstehend';
            } else if(state.pulled&&inv) {
                if(state.realtime==='degraded') { mode='pending'; text='Abgleich erfolgt · Live-Verbindung gestört'; }
                else { mode='synced'; text='Synchronisiert · nichts lokal ausstehend'; }
            }
            return {mode,text,detail:parts.join(' · ')};
        }
        function publishKtmSyncStatus() {
            const state=getKtmSyncStatus();
            const el=document.getElementById('syncStatus');
            if(el) {
                el.textContent=state.text;
                el.dataset.state=state.mode;
                el.title=state.detail || state.text;
                el.style.color=state.mode==='synced'?'var(--success)':state.mode==='error'?'var(--danger)':
                    ['checking','pending'].includes(state.mode)?'var(--warning)':'var(--text-muted)';
            }
            window.dispatchEvent(new Event('ktm-sync-status-change'));
            return state;
        }
        function eligibleKtmSyncRow(table,row) {
            return !(table==='settings' && typeof row.key==='string' && row.key.startsWith('_'));
        }
        function ktmSyncMissing(row,table) {
            // Previous releases recorded local EK as an unsupported server field.
            // Ignore only that intentional local field; unrelated sync errors still count.
            return Array.isArray(row?._ktmSyncMissing) && row._ktmSyncMissing.some(k=>!ktmLocalInvoiceEk(table,k));
        }
        async function readKtmSyncInventory() {
            let writes=0,partial=0,deletes=0,localInvoiceEk=false;
            const tx=db.db.transaction(SYNC_STORES,'readonly');
            const completed=new Promise((resolve,reject)=>{
                tx.oncomplete=resolve;
                tx.onabort=()=>reject(tx.error || Error('Lokaler Status nicht lesbar.'));
            });
            for(const table of SYNC_STORES) {
                const cursor=tx.objectStore(table).openCursor();
                cursor.onsuccess=()=>{
                    const next=cursor.result;
                    if(!next)return;
                    const row=next.value;
                    if(eligibleKtmSyncRow(table,row)) {
                        if(!row._synced) writes++;
                        if(ktmSyncMissing(row,table)) partial++;
                        if(table==='invoices' && row.ekOverride!=null && row.ekOverride!=='') localInvoiceEk=true;
                    } else if (table==='settings'&&row.key===PENDING_DELETES_KEY) {
                        try {
                            const queue=JSON.parse(row.value||'[]');
                            if(!Array.isArray(queue)) throw Error('Löschwarteschlange ungültig.');
                            deletes=queue.length;
                        } catch { tx.abort(); return; }
                    }
                    next.continue();
                };
            }
            await completed;
            return {writes,deletes,partial,localInvoiceEk};
        }
        async function refreshKtmSyncStatus() {
            if(ktmSyncRefreshTimer!=null) clearTimeout(ktmSyncRefreshTimer);
            ktmSyncRefreshTimer=null;
            const tag=++ktmSyncRefreshTag;
            try {
                const inv=await readKtmSyncInventory();
                if(tag===ktmSyncRefreshTag){ktmSyncState.inventory=inv;ktmSyncState.localError=false;}
            } catch {
                if(tag===ktmSyncRefreshTag){ktmSyncState.localError=true;}
            }
            return publishKtmSyncStatus();
        }
        function scheduleKtmSyncRefresh() {
            if(ktmSyncRefreshTimer!=null)return;
            ktmSyncRefreshTimer=setTimeout(()=>{ refreshKtmSyncStatus(); },240);
        }

        // EINE Liste aller lokalen Stores - Grundlage fuer Anlegen, Backup und
        // Wiederherstellung. Frueher stand diese Aufzaehlung an mehreren Stellen
        // getrennt im Code; genau dadurch verlor der Restore vier Bereiche.
        const ALL_STORES = ['customers','projects','rooms','images','materials','offers','orders','projectMaterials','invoices','settings','events','equipment','refrigerantLog','maintenance','catalogPages'];
        // Stores, die mit Supabase synchronisiert werden (catalogPages bleibt lokal:
        // reine Bilddaten, die den Sync unnoetig aufblaehen wuerden).
        const SYNC_STORES = ALL_STORES.filter(s => s !== 'catalogPages');

        // ============================================================
        // ============ DATENBANK-MANAGER (KOMPLETT KORRIGIERT) =======
        // ============================================================
        class DatabaseManager {
            constructor() { this.db = null; }

            init() {
                return new Promise((resolve, reject) => {
                    if (!('indexedDB' in window)) {
                        reject(new Error('IndexedDB wird von diesem Browser nicht unterstützt.'));
                        return;
                    }
                    // Sicherheitsnetz: Wenn IndexedDB nicht innerhalb von 6 Sekunden
                    // antwortet (kein success/error/blocked), brechen wir ab, damit
                    // die App nicht ewig im Ladebildschirm hängt.
                    let settled = false;
                    const done = (fn, arg) => { if (settled) return; settled = true; clearTimeout(watchdog); fn(arg); };
                    const watchdog = setTimeout(() => {
                        done(reject, new Error('Datenbank antwortet nicht (Zeitüberschreitung).'));
                    }, 6000);

                    const req = indexedDB.open('KTM_DB', 10);
                    req.onupgradeneeded = (e) => {
                        const db = e.target.result;
                        const tx = e.target.transaction;
                        ALL_STORES.forEach(s => {
                            if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: s === 'settings' ? 'key' : 'id', autoIncrement: s !== 'settings' });
                        });
                        // Echte Indizes statt Volltabellen-Scan: getByIndex() hat bisher
                        // IMMER die komplette Tabelle geladen und in JavaScript gefiltert -
                        // allein projectMaterials wird an 15 Stellen so abgefragt. Bei
                        // wachsendem Datenbestand wird das spuerbar langsam.
                        const INDIZES = {
                            rooms:            ['projectId'],
                            images:           ['projectId'],
                            offers:           ['projectId', 'customerId'],
                            orders:           ['projectId'],
                            events:           ['projectId'],
                            projectMaterials: ['projectId', 'materialId'],
                            invoices:         ['projectId', 'offerId', 'customerId'],
                            projects:         ['customerId'],
                            equipment:        ['customerId'],
                            maintenance:      ['equipmentId'],
                            refrigerantLog:   ['equipmentId'],
                        };
                        for (const [store, felder] of Object.entries(INDIZES)) {
                            if (!db.objectStoreNames.contains(store)) continue;
                            const os = tx.objectStore(store);
                            for (const f of felder) {
                                if (!os.indexNames.contains(f)) {
                                    try { os.createIndex(f, f, { unique: false }); } catch (err) { console.warn('Index', store, f, err); }
                                }
                            }
                        }
                    };
                    req.onsuccess = (e) => { this.db = e.target.result; done(resolve); };
                    req.onerror = (e) => {
                        const err = e.target.error;
                        if (err && err.name === 'VersionError') {
                            done(reject, new Error('Es existiert bereits eine neuere lokale Datenbank in diesem Browser. Bitte lade die aktuellste Version der App, oder leere im Zweifel die Website-Daten für diese Seite (Browser-Einstellungen).'));
                            return;
                        }
                        done(reject, err || new Error('IndexedDB konnte nicht geöffnet werden.'));
                    };
                    req.onblocked = () => done(reject, new Error('Datenbank-Upgrade blockiert. Bitte alle anderen Tabs dieser App schließen.'));
                });
            }

            async addLocalOnly(storeName, data) {
                return new Promise((resolve, reject) => {
                    const tx = this.db.transaction(storeName, 'readwrite');
                    const request = tx.objectStore(storeName).add(data);
                    request.onsuccess = () => resolve(request.result);
                    request.onerror = () => reject(request.error);
                });
            }

            async putLocalOnly(storeName, data) {
                return new Promise((resolve, reject) => {
                    const tx = this.db.transaction(storeName, 'readwrite');
                    const request = tx.objectStore(storeName).put(data);
                    request.onsuccess = () => resolve(request.result);
                    request.onerror = () => reject(request.error);
                });
            }

            async deleteLocalOnly(storeName, id) {
                return new Promise((resolve, reject) => {
                    if (id === undefined || id === null) { resolve(); return; }
                    const tx = this.db.transaction(storeName, 'readwrite');
                    const request = tx.objectStore(storeName).delete(id);
                    request.onsuccess = () => resolve();
                    request.onerror = () => reject(request.error);
                });
            }

            async get(storeName, id) {
                return new Promise((resolve, reject) => {
                    if (id === undefined || id === null) { resolve(undefined); return; }
                    const tx = this.db.transaction(storeName, 'readonly');
                    const request = tx.objectStore(storeName).get(id);
                    request.onsuccess = () => resolve(request.result);
                    request.onerror = () => reject(request.error);
                });
            }

            async getAll(storeName) {
                return new Promise((resolve, reject) => {
                    const tx = this.db.transaction(storeName, 'readonly');
                    const request = tx.objectStore(storeName).getAll();
                    request.onsuccess = () => resolve(request.result);
                    request.onerror = () => reject(request.error);
                });
            }

            async getByIndex(storeName, indexName, value) {
                return new Promise((resolve, reject) => {
                    if (value === undefined || value === null) { resolve([]); return; }
                    const tx = this.db.transaction(storeName, 'readonly');
                    const store = tx.objectStore(storeName);
                    // Wenn ein echter Index existiert, wird er genutzt. Wichtig: IDs
                    // koennen als Zahl (Alt-Daten) ODER als UUID-String vorliegen -
                    // deshalb wird zusaetzlich mit dem jeweils anderen Typ gesucht und
                    // das Ergebnis zusammengefuehrt. Findet der Index nichts, greift
                    // sicherheitshalber der bisherige Weg (voller Scan mit
                    // String-Vergleich), damit garantiert kein Datensatz verloren geht.
                    const scanFallback = () => {
                        const req = store.getAll();
                        req.onsuccess = () => resolve(req.result.filter(item =>
                            item[indexName] !== undefined && item[indexName] !== null
                            && String(item[indexName]) === String(value)));
                        req.onerror = () => reject(req.error);
                    };
                    if (!store.indexNames.contains(indexName)) { scanFallback(); return; }
                    try {
                        const idx = store.index(indexName);
                        const alsZahl = /^\d+$/.test(String(value)) ? Number(value) : null;
                        const treffer = new Map();
                        let offen = 1;
                        const fertig = () => {
                            if (--offen > 0) return;
                            const list = [...treffer.values()];
                            if (list.length === 0) { scanFallback(); return; }
                            resolve(list);
                        };
                        const sammle = (req) => {
                            req.onsuccess = () => {
                                for (const r of (req.result || [])) treffer.set(r.id ?? r.key ?? JSON.stringify(r), r);
                                fertig();
                            };
                            req.onerror = () => { fertig(); };
                        };
                        sammle(idx.getAll(String(value)));
                        if (alsZahl !== null) { offen++; sammle(idx.getAll(alsZahl)); }
                    } catch (e) {
                        scanFallback();
                    }
                });
            }

            async clear(storeName) {
                return new Promise((resolve, reject) => {
                    const tx = this.db.transaction(storeName, 'readwrite');
                    const request = tx.objectStore(storeName).clear();
                    request.onsuccess = () => resolve();
                    request.onerror = () => reject(request.error);
                });
            }

            async add(storeName, data) {
                data._synced = false;
                data.createdAt = data.createdAt || new Date().toISOString();
                data.updatedAt = new Date().toISOString();

                // Die ID wird VOR dem Insert client-seitig als UUID vergeben (statt sich
                // auf den lokalen IndexedDB autoIncrement-Zähler zu verlassen). So hat ein
                // neuer Datensatz von Anfang an dieselbe ID lokal und in Supabase - es gibt
                // keine ID-Umschreibung nach dem Sync mehr und damit auch keine Race-Conditions
                // bei verknüpften Datensätzen (z.B. ein Raum, der kurz nach dem Projekt angelegt wird).
                if (storeName !== 'settings' && !data.id) {
                    data.id = generateUUID();
                }

                const result = await this.addLocalOnly(storeName, data);

                // .catch(): bewusst nicht awaiten (der Push laeuft im Hintergrund),
                // aber eine abgelehnte Promise darf nicht unbehandelt bleiben.
                backgroundSyncPush().catch(e => console.warn('Hintergrund-Sync:', e));

                return storeName === 'settings' ? result : data.id;
            }

async put(storeName, data) {
    data._synced = false;
    data.updatedAt = new Date().toISOString();

    const result = await this.putLocalOnly(storeName, data);

    backgroundSyncPush().catch(e => console.warn('Hintergrund-Sync:', e));

    return result;
}

         async delete(storeName, id) {

    await this.deleteLocalOnly(storeName, id);

    if (!navigator.onLine || !supabaseAvailable) {
        // Offline gelöscht: die Löschung merken, damit sie sobald wir wieder
        // online sind nachgeholt wird. Ohne das würde die Löschung nie zu den
        // anderen Geräten gelangen - genau der gemeldete Bug "Löschungen
        // propagieren nicht".
        await addPendingDelete(storeName, id);
        return;
    }

    try {

        // WICHTIG: sbTable() - der lokale Store-Name ist nicht immer der Tabellenname
        // in Supabase (projectMaterials -> project_materials, refrigerantLog ->
        // refrigerant_log). Ohne die Umrechnung lief die Loeschung gegen eine nicht
        // existierende Tabelle und wurde nie zu den anderen Geraeten uebertragen.
        const { error } = await sb
            .from(sbTable(storeName))
            .delete()
            .eq(storeName === 'settings' ? 'key' : 'id', id);

        if (error) {
            console.error(error);
            await addPendingDelete(storeName, id);
        }

    } catch (e) {
        console.error(e);
        await addPendingDelete(storeName, id);
    }

}

            async getProjectWithDetails(projectId) {
    const project = await this.get('projects', projectId);
    if (!project) return null;
    const rooms = await this.getByIndex('rooms', 'projectId', projectId);
    const images = await this.getByIndex('images', 'projectId', projectId);
    const offers = await this.getByIndex('offers', 'projectId', projectId);
    return {
        ...project,
        rooms,
        images,
        offers
    };
}

            async exportAllData() {
                return ktmReadSnapshot(this.db);
            }
            async importAllData() {
                throw Error('Nur Wiederherstellungsprobe unter Einstellungen → Backup. Die aktive Datenbank wird nicht überschrieben.');
            }
        }

        const db = new DatabaseManager();

        function softRefreshCurrentPage() {
    if(app.currentPage === 'quattro') return; // Laufende Berechnung nicht durch Sync zurücksetzen.
    if (['produktkatalog','kundenkataloge','backup'].includes(app.currentPage)) return; // Datei- und Prüfansichten nicht durch Realtime ersetzen.
    if (app.currentPage === 'projects' && app.currentProjectId && typeof app.reloadProject === 'function') {
        app.reloadProject(app.currentProjectId);
    } else {
        app.navigate(app.currentPage, app.currentProjectId);
    }
}

async function handleRemoteChange(payload) {
          try {
            const { eventType, new: newRec, old: oldRec } = payload;
            const table = localStore(payload.table);
            if(!SYNC_STORES.includes(table))return;


            if (eventType === 'DELETE') {
                // Ohne REPLICA IDENTITY FULL liefert Supabase im DELETE-Ereignis nur
                // den Primaerschluessel - fehlt auch der, koennen wir nichts loeschen
                // und muessen das sichtbar machen statt still nichts zu tun.
                const delId = oldRec?.key ?? oldRec?.id;
                if (delId === undefined || delId === null) {
                    console.warn('DELETE-Ereignis ohne Schlüssel - lokal nichts entfernt:', table, oldRec);
                    return;
                }
                const row=await db.get(table,delId);
                if(row&&(!row._synced || ktmSyncMissing(row,table))){
                    scheduleKtmSyncRefresh();
                    return; // Local or locally-only fields are not discarded by Realtime.
                }
                await db.deleteLocalOnly(table, delId);
            } else {
               const localData = toCamel(newRec, table);

const existing = await db.get(table, localData.id ?? localData.key);
if(existing&&!existing._synced) {
    scheduleKtmSyncRefresh();
    return; // A remote timestamp is not an acknowledgement of this local edit.
}

if (
    existing &&
    existing.updatedAt &&
    localData.updatedAt &&
    new Date(existing.updatedAt) >= new Date(localData.updatedAt)
) {
    return;
}

// MERGEN statt ersetzen - siehe Begruendung in initialFullSync.
const merged = existing ? { ...existing, ...localData } : localData;
merged._synced = true; merged._pushedAt = merged._pushedAt || new Date().toISOString();
merged._remote = true;

await db.putLocalOnly(table, merged);
            }
            softRefreshCurrentPage();
          } catch (e) {
            console.warn('Live-Update konnte nicht verarbeitet werden:', e, payload);
          }
        }

        function initRealtime() {
            if (!supabaseAvailable) return;
            try {
                sb.channel('public-changes')
                    .on('postgres_changes', { event: '*', schema: 'public' }, handleRemoteChange)
                    .subscribe((status) => {
                        if (status === 'SUBSCRIBED') ktmSyncState.realtime='connected';
                        else if (['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status)) ktmSyncState.realtime='degraded';
                        publishKtmSyncStatus();
                    });
            } catch (e) {
                console.warn('Realtime konnte nicht gestartet werden:', e);
            }
        }

        let ktmFullSync = null;
        function initialFullSync() {
            if(ktmFullSync) return ktmFullSync;
            ktmFullSync=runKtmFullSync().finally(()=>{ktmFullSync=null;});
            return ktmFullSync;
        }
        async function ktmPullTable(table) {
            const query=()=>sb.from(sbTable(table)).select('*',{count:'exact'});
            if(table!=='materials')return query();
            const data=[];
            let count;
            const limit=250;
            while(count==null||data.length<count){
                const result=await query().order('id',{ascending:true}).range(data.length,data.length+limit-1);
                if(result.error||!Array.isArray(result.data))return result;
                if(count==null)count=result.count;
                if(result.count!==count)return {error:Error('Materialstamm hat sich während des Abgleichs geändert.')};
                data.push(...result.data);
                if(!result.data.length||!Number.isInteger(count))break;
            }
            if(new Set(data.map(row=>String(row.id))).size!==data.length)
                return {error:Error('Materialstamm hat sich während des Abgleichs geändert.')};
            return {data,count};
        }

        async function runKtmFullSync() {
            if(!supabaseAvailable||!navigator.onLine) return refreshKtmSyncStatus();
            ktmSyncState.busy=true;
            publishKtmSyncStatus();
            try {
                // Pending rows preserve the local version if the upload failed.
                await backgroundSyncPush(true);

                const failedTables = [];
                let localAhead=0;
                let konflikte = 0;   // lokale Fassungen, die Vorrang behalten haben
                for (const t of SYNC_STORES) {
                    const { data, error, count } = await ktmPullTable(t);
                    if (!error && Array.isArray(data)) {
                        const remoteIds = new Set(data.map(r => String(t === 'settings' ? r.key : r.id)));
                        for (const row of data) {
                            const remoteData = toCamel(row, t);
                            // WICHTIG: MERGEN statt ersetzen. Fehlt in der Supabase-Tabelle
                            // eine Spalte (z.B. weil ein Feld wie agreedPrice neuer ist als
                            // das Server-Schema), liefert toCamel(row, t) dieses Feld gar nicht
                            // erst zurueck. Ein kompletter Ersatz haette dann lokal
                            // eingegebene Werte wie den vereinbarten Preis bei JEDEM Sync
                            // geloescht - nicht nur bei Aenderungen an genau diesem Feld.
                            const key = remoteData.id ?? remoteData.key;
                            const existing = key != null ? await db.get(t, key) : null;

                            // KRITISCH (Audit-Fund): Hier fehlte jeder Zeitstempel-Vergleich.
                            // Der Realtime-Pfad (handleRemoteChange) prueft laengst, ob die
                            // lokale Fassung neuer ist - dieser Voll-Sync tat es NICHT und
                            // setzte anschliessend auch noch _synced = true. Schlug der
                            // vorausgehende Push fuer diese Tabelle fehl (Netz, fehlende
                            // Spalte, RLS), wurde die noch ungepushte lokale Aenderung von
                            // der AELTEREN Serverversion ueberschrieben und als
                            // "synchronisiert" markiert - die Aenderung war still und
                            // endgueltig verloren.
                            const lokalNeuer = existing && existing.updatedAt && remoteData.updatedAt
                                && new Date(existing.updatedAt) > new Date(remoteData.updatedAt);
                            const lokalUngepusht = existing && !existing._synced;

                            if (lokalNeuer || lokalUngepusht) {
                                // Lokale Fassung behalten und weiterhin als ungepusht
                                // markieren, damit der naechste Push sie hochlaedt.
                                console.warn(`Sync: lokale Fassung von "${t}" ${key} ist neuer bzw. noch nicht gepusht – Server-Version NICHT uebernommen.`);
                                konflikte++;
                                if(lokalNeuer&&!lokalUngepusht&&!ktmSyncMissing(existing,t)) localAhead++;
                                continue;
                            }

                            const localData = existing ? { ...existing, ...remoteData } : remoteData;
                            localData._synced = true; localData._pushedAt = localData._pushedAt || new Date().toISOString();
                            localData._remote = true;
                            await db.putLocalOnly(t, localData);
                        }
                        // ABGLEICH von Loeschungen anderer Geraete - mit strengen
                        // Schutzvorkehrungen. Ohne diesen Schritt bleibt ein am Laptop
                        // geloeschtes Angebot am Handy fuer immer stehen, weil Realtime-
                        // Ereignisse nur ankommen, solange die App geoeffnet ist.
                        //
                        // Frueher hat genau diese Stelle Daten vernichtet: kam der Pull
                        // leer oder unvollstaendig zurueck (RLS, Netzfehler), galten
                        // lokale Datensaetze faelschlich als geloescht. Deshalb jetzt:
                        //   1. nur bei fehlerfreiem Pull (steht bereits in dieser
                        //      if-Bedingung),
                        //   2. NIE bei leerer Serverantwort, solange lokal Daten liegen -
                        //      das ist praktisch immer ein Zugriffs-/Netzproblem,
                        //   3. nur Datensaetze mit _synced === true, die also nachweislich
                        //      schon einmal auf dem Server waren. Lokal neu angelegte,
                        //      noch nicht hochgeladene Daten bleiben immer erhalten.
                        const complete=Number.isInteger(count)&&count===data.length;
                        if (!complete) failedTables.push({table:t});
                        if (t !== 'settings' && complete) {
                            const lokal = await db.getAll(t);
                            const nurLokalNeu = lokal.filter(r => !r._synced).length;
                            const darfAufraeumen = data.length > 0 || lokal.length === nurLokalNeu;
                            if (darfAufraeumen) {
                                for (const r of lokal) {
                                    const rid = String(r.id ?? '');
                                    if (!rid || remoteIds.has(rid)) continue;
                                    if (!r._synced || ktmSyncMissing(r,t)) continue; // Nicht bestätigte lokale Daten behalten.
                                    await db.deleteLocalOnly(t, r.id);
                                    console.log(`Sync: "${t}" ${rid} wurde auf einem anderen Gerät gelöscht – lokal entfernt.`);
                                }
                            } else if (lokal.length) {
                                failedTables.push({table:t});
                                console.warn(`Sync: "${t}" kam leer vom Server, lokal liegen ${lokal.length} Datensätze – Aufräumen übersprungen (vermutlich Zugriffs- oder Netzproblem).`);
                            }
                        }
                    } else {
                        console.warn('Cloud-Abgleich für '+t,error?.message || 'keine bestätigte Tabelle');
                        failedTables.push({table:t});
                    }
                }
                await reconcileOfferCounter();

                ktmSyncState.pulled=failedTables.length===0;
                ktmSyncState.pullProblem=failedTables.length;
                ktmSyncState.localAhead=localAhead;
                if (konflikte > 0) {
                    console.warn(`${konflikte} Datensatz/Datensätze behielten ihre lokale Fassung.`);
                }
                softRefreshCurrentPage();
            } catch(e) {
                console.error('Cloud-Abgleich fehlgeschlagen:', e);
                ktmSyncState.pulled=false;
                ktmSyncState.pullProblem=1;
            } finally {
                ktmSyncState.busy=false;
                ktmSyncState.lastChecked=new Date().toISOString();
            }
            return refreshKtmSyncStatus();
        }

// ============================================================
// ============ OFFLINE-LÖSCH-WARTESCHLANGE ===================
// ============================================================
// Löschungen, die offline (oder wegen eines Netzwerkfehlers) nicht sofort an
// Supabase gesendet werden konnten, landen hier zwischengespeichert und werden
// beim nächsten erfolgreichen Sync nachgeholt. Der Schlüssel beginnt bewusst
// mit "_", damit backgroundSyncPushInner ihn nie selbst synchronisiert
// (siehe Filter dort) - sonst würden sich mehrere Geräte gegenseitig ihre
// Löschwarteschlange überschreiben.
const PENDING_DELETES_KEY = '_pendingDeletes';

async function getPendingDeletes() {
    try {
        const rec = await db.get('settings', PENDING_DELETES_KEY);
        const parsed=rec?.value ? JSON.parse(rec.value) : [];
        return Array.isArray(parsed)?parsed:[];
    } catch (e) {
        return [];
    }
}

async function addPendingDelete(table, id) {
    if (id === undefined || id === null) return;
    const list = await getPendingDeletes();
    if (list.some(item => item.table === table && String(item.id) === String(id))) return;
    list.push({ table, id });
    await db.putLocalOnly('settings', { key: PENDING_DELETES_KEY, value: JSON.stringify(list) });
    scheduleKtmSyncRefresh();
}

async function flushPendingDeletes() {
    if (!navigator.onLine || !supabaseAvailable) return 0;
    const list = await getPendingDeletes();
    if (!list.length) return 0;
    const remaining = [];
    for (const item of list) {
        try {
            const { error } = await sb.from(sbTable(item.table)).delete().eq(item.table === 'settings' ? 'key' : 'id', item.id);
            if (error) {
                console.warn('Nachgeholte Löschung fehlgeschlagen:', item, error.message);
                remaining.push(item);
            }
        } catch (e) {
            remaining.push(item);
        }
    }
    await db.putLocalOnly('settings', { key: PENDING_DELETES_KEY, value: JSON.stringify(remaining) });
    return remaining.length;
}

const _pushErrorsWarned = new Set();

let ktmPushPromise=null;
let syncQueued=false;
function backgroundSyncPush(includePartial=false) {
    if (ktmPushPromise) { syncQueued=true; return ktmPushPromise; }
    if (!navigator.onLine || !supabaseAvailable) {
        scheduleKtmSyncRefresh();
        return Promise.resolve();
    }
    ktmSyncState.uploadBusy=true;
    publishKtmSyncStatus();
    ktmPushPromise=(async ()=>{
        try {
            ktmSyncState.pushProblem=await backgroundSyncPushInner(includePartial);
        } catch(e) {
            ktmSyncState.pushProblem=1;
            console.warn('Cloud-Upload fehlgeschlagen:',e);
        } finally {
            ktmPushPromise=null;
            ktmSyncState.uploadBusy=false;
            await refreshKtmSyncStatus();
            if(syncQueued){syncQueued=false;setTimeout(()=>backgroundSyncPush(),60);}
        }
    })();
    return ktmPushPromise;
}

async function backgroundSyncPushInner(includePartial=false) {
        let failures=await flushPendingDeletes();
        for (const t of SYNC_STORES) {
            const unsynced=(await db.getAll(t)).filter(r=>eligibleKtmSyncRow(t,r)&&(!r._synced || (includePartial&&ktmSyncMissing(r,t))));

            const handled = new Set();

            const filtered = unsynced.filter(r => {
                const key = r.id ?? r.key ?? JSON.stringify(r);

                if (handled.has(key)) return false;

                handled.add(key);
                return true;
            });

            // Verhindert Toast-Flut, wenn z. B. bei einem vollen Sync mehrere
            // Datensaetze derselben Tabelle dasselbe fehlende Feld haben - der
            // Konsolen-Log (fuer die Fehlersuche) bleibt trotzdem vollstaendig.
            const gemeldeteFeldverluste = new Set();
            for (const rec of filtered) {

                const p = toSnake(rec, t);

                // Mandantentrennung: jeden Datensatz dem angemeldeten Benutzer
                // zuordnen, damit die RLS-Policy (tenant_id = auth.uid()) greift.
                if (window.__ktmAuth && window.__ktmAuth.userId) {
                    p.tenant_id = window.__ktmAuth.userId;
                }

                // Die ID wird seit der UUID-Umstellung immer schon beim Erstellen lokal
                // vergeben (siehe DatabaseManager.add). Ein upsert mit onConflict=id
                // funktioniert daher sowohl für's erste Einfügen als auch für Updates -
                // es gibt keinen Fall mehr, in dem die ID nach dem Sync wechselt.
                let { data, error } = await sb.from(sbTable(t))
                    .upsert(p, { onConflict: t === 'settings' ? 'key' : 'id' })
                    .select();

                // SELBSTHEILUNG: Kennt die Datenbank eine Spalte noch nicht
                // ("Could not find the 'xy' column"), entfernen wir genau dieses
                // Feld und versuchen es erneut - so lange, bis der Datensatz passt.
                // Dadurch synchronisiert die App auch mit einer DB, der einzelne
                // (neue) Spalten fehlen, statt den ganzen Datensatz abzulehnen.
                //
                // WICHTIG (Fund 2026-09): das lief bisher KOMPLETT LAUTLOS ab -
                // wenn die Selbstheilung erfolgreich war, gab es am Ende keinen
                // Fehler mehr, also auch keinen Toast und keinen Log-Eintrag.
                // Fehlt z. B. die Spalte "kaelte" in der projects-Tabelle,
                // wuerden sämtliche Kälteanlagen-Auslegungsdaten bei JEDEM Push
                // unbemerkt verworfen - das Projekt selbst synct einwandfrei,
                // nur eben ohne seinen wichtigsten Inhalt. Jetzt wird jedes
                // entfernte Feld gesammelt und sichtbar gemeldet.
                const entfernteFelder = [];
                let guard = 0;
                while (error && /Could not find the '(\w+)' column/.test(error.message) && guard < 25) {
                    guard++;
                    const miss = error.message.match(/Could not find the '(\w+)' column/)[1];
                    entfernteFelder.push(miss);
                    // Im Einzelnutzer-Modus ist tenant_id nicht nötig - fehlt die
                    // Spalte, einfach weglassen und weitermachen.
                    delete p[miss];
                    ({ data, error } = await sb.from(sbTable(t))
                        .upsert(p, { onConflict: t === 'settings' ? 'key' : 'id' })
                        .select());
                }
                if (entfernteFelder.length) {
                    // Immer sichtbar loggen, unabhaengig davon ob der Push am
                    // Ende doch noch erfolgreich war - genau DAS war bisher das
                    // Problem: ein "erfolgreicher" Sync konnte trotzdem stumm
                    // Daten verloren haben.
                    console.error(`⚠️ Sync "${t}" (ID ${rec.id ?? rec.key}): folgende Felder fehlen als Spalte in Supabase und wurden NICHT gespeichert: ${entfernteFelder.join(', ')}. Diese Daten sind auf anderen Geräten nicht sichtbar, bis die Spalte(n) angelegt werden.`);
                    window.__ktmSyncFeldVerlust = window.__ktmSyncFeldVerlust || [];
                    window.__ktmSyncFeldVerlust.push({ table: t, id: rec.id ?? rec.key, felder: entfernteFelder, zeit: new Date().toISOString() });
                    const dedupeKey = t + ':' + entfernteFelder.join(',');
                    if (!gemeldeteFeldverluste.has(dedupeKey)) {
                        gemeldeteFeldverluste.add(dedupeKey);
                        showToast(`Achtung: Feld "${entfernteFelder.join(', ')}" fehlt in der Datenbank – Daten dort NICHT gespeichert (Details: F12-Konsole).`, 'error');
                    }
                }

                // SELBSTHEILUNG 2: ein Pflichtfeld ist NULL (z. B. weil ein Datensatz
                // aus einer aelteren App-Version stammt, die das Feld anders befuellt
                // hat). Ohne diese Reparatur bleibt der Datensatz fuer immer "unsynced"
                // und derselbe Fehler-Toast kommt bei jedem Sync erneut - das genau war
                // der wiederkehrende 'projects.title'-Fehler.
                const NOT_NULL_FALLBACK = {
                    projects: { title: (r) => r.name || r.title || `Projekt vom ${new Date(r.createdAt || Date.now()).toLocaleDateString('de-AT')}` },
                };
                let guard2 = 0;
                while (error && /null value in column "(\w+)".*not-null constraint/.test(error.message) && guard2 < 5) {
                    guard2++;
                    const col = error.message.match(/null value in column "(\w+)"/)[1];
                    const fallbackFn = NOT_NULL_FALLBACK[t]?.[col];
                    if (!fallbackFn) break;   // kein bekannter Ersatzwert - nicht raten
                    const wert = fallbackFn(rec);
                    p[col] = wert;
                    // Reparatur auch lokal dauerhaft speichern, sonst versucht der
                    // naechste Sync wieder denselben kaputten Wert.
                    rec[col] = wert;
                    await db.putLocalOnly(t, rec);
                    ({ data, error } = await sb.from(sbTable(t))
                        .upsert(p, { onConflict: t === 'settings' ? 'key' : 'id' })
                        .select());
                }

                if (!error && data?.length) {
                    // WICHTIG: Nicht blind zurückschreiben - der Datensatz kann sich
                    // WÄHREND des Pushs lokal geändert haben (z. B. schnelle Eingaben,
                    // Plan-Editor). Nur als synchronisiert markieren, wenn er noch dem
                    // gepushten Stand entspricht - sonst bleibt er unsynced und der
                    // nächste Push überträgt die neuere Version.
                    const curKey = t === 'settings' ? rec.key : rec.id;
                    const current = await db.get(t, curKey);
                    const same = current && ((current.updatedAt && rec.updatedAt)
                        ? current.updatedAt === rec.updatedAt
                        : JSON.stringify(current.value ?? current) === JSON.stringify(rec.value ?? rec));
                    if (same) {
                        current._synced = true;
                        current._remote = true;
                        current._pushedAt = new Date().toISOString();
                        if(entfernteFelder.length) current._ktmSyncMissing=[...new Set(entfernteFelder)];
                        else delete current._ktmSyncMissing;
                        await db.putLocalOnly(t, current);
                    }
                } else {
                    failures++;
                    console.warn(`Sync-Push-Fehler bei Tabelle "${t}":`,error?.message || 'Server hat den Datensatz nicht bestätigt.');
                    if (!_pushErrorsWarned.has(t)) {
                        _pushErrorsWarned.add(t);
                        showToast('Nicht alle Änderungen konnten übertragen werden. Der lokale Stand bleibt erhalten.', 'error');
                    }
                }
            }
        }
        return failures;
}

        // Richtwerte Kuehllast je Raumtyp. Frueher mitten in der Funktion hartcodiert -
        // hier zentral, damit sie auffindbar und anpassbar sind.
        const KUEHLLAST_WATT_PRO_QM = { standard: 80, dachgeschoss: 120, keller: 60 };

        function calculateCoolingCapacity(rooms) {
            if (!rooms || rooms.length === 0) return { totalKW: 0, recommendation: null, details: [] };

            let totalWatts = 0;
            const details = [];

            for (const room of rooms) {
                if (room.tech?.ktmQuattroOutdoor) continue;
                const area = (room.length || 0) * (room.width || 0);
                const volume = area * (room.height || 2.5);

                const rn = (room.name || '').toLowerCase();
                let wattsPerSqm = KUEHLLAST_WATT_PRO_QM.standard;
                if (rn.includes('dach') || rn.includes('wintergarten')) wattsPerSqm = KUEHLLAST_WATT_PRO_QM.dachgeschoss;
                if (rn.includes('keller')) wattsPerSqm = KUEHLLAST_WATT_PRO_QM.keller;

                const roomWatts = area * wattsPerSqm;
                totalWatts += roomWatts;

                details.push({
                    roomName: room.name || 'Unbenannt',
                    area: Math.round(area * 100) / 100,
                    volume: Math.round(volume * 100) / 100,
                    wattsPerSqm,
                    estimatedKW: Math.round(roomWatts / 100) / 10
                });
            }

            const totalKW = Math.round(totalWatts / 100) / 10;
            const availableSizes = [2.0, 2.5, 3.5, 4.2, 5.0, 6.0, 7.1, 8.5, 10.0];

            let recommendation = availableSizes[0];
            for (const size of availableSizes) {
                if (size >= totalKW) { recommendation = size; break; }
            }
            if (totalKW > availableSizes[availableSizes.length - 1]) {
                recommendation = availableSizes[availableSizes.length - 1];
            }

            return { totalKW, recommendation, details };
        }

        function showToast(message, type = 'info') {
            const container = document.getElementById('toastContainer');
            if (!container) { console.warn('Toast:', message); return; }
            const toast = document.createElement('div');
            toast.className = `toast toast-${type}`;
            const icons = { success: '✅', error: '❌', info: 'ℹ️' };
            // textContent statt innerHTML: Meldungen enthalten Material- und
            // Kundennamen. Ein "<" darin hat die Meldung frueher zerlegt.
            toast.textContent = `${icons[type] || ''} ${message ?? ''}`;
            container.appendChild(toast);
            setTimeout(() => {
                toast.style.opacity = '0';
                toast.style.transition = 'opacity 0.3s';
                setTimeout(() => toast.remove(), 300);
            }, 3000);
        }

        // Toast mit "Rückgängig"-Knopf – ruft onUndo, wenn innerhalb von 6 Sek. geklickt
        function showUndoToast(message, onUndo) {
            const container = document.getElementById('toastContainer');
            if (!container) { console.warn('Toast:', message); return; }
            const toast = document.createElement('div');
            toast.className = 'toast toast-info toast-undo';
            const btn = document.createElement('button');
            btn.className = 'toast-undo-btn';
            btn.textContent = 'Rückgängig';
            toast.textContent = `↩️ ${message ?? ''} `;   // kein HTML - siehe showToast
            toast.appendChild(btn);
            container.appendChild(toast);
            let done = false;
            const finish = () => { if (done) return; done = true; toast.style.opacity = '0'; toast.style.transition = 'opacity 0.3s'; setTimeout(() => toast.remove(), 300); };
            btn.addEventListener('click', async () => { if (done) return; done = true; toast.remove(); try { await onUndo(); } catch (e) { showToast('Wiederherstellen fehlgeschlagen.', 'error'); } });
            setTimeout(finish, 6000);
        }

        function formatCurrency(amount) { return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(amount || 0); }
        function formatDate(isoString) { return !isoString ? '-' : new Date(isoString).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }); }

        function toLocalDateString(date) {
    const d = new Date(date);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}
        function getStatusClass(status) {
            const map = {
                'Neu': 'status-neu', 'Besichtigung offen': 'status-offen', 'Besichtigt': 'status-offen',
                'Angebot offen': 'status-offen', 'Angebot gesendet': 'status-aktiv', 'Auftrag erhalten': 'status-aktiv',
                'Material bestellt': 'status-aktiv', 'Montage geplant': 'status-aktiv', 'Montage läuft': 'status-aktiv',
                'Fertig': 'status-fertig', 'Archiv': 'status-fertig'
            };
            return map[status] || 'status-neu';
        }

        function showModal(title, contentHtml, onSave, onCancel, opts = {}) {
            const container = document.getElementById('modalContainer');
            if (!container) { console.error('modalContainer fehlt - Dialog kann nicht angezeigt werden.'); return null; }
            const overlay = document.createElement('div');
            overlay.className = 'modal-overlay';
            overlay.innerHTML = `
                <div class="modal ${opts.wide ? 'modal-wide' : ''}">
                    <h3>${title}</h3>
                    <div class="modal-body">${contentHtml}</div>
                    <div class="modal-actions">
                        <button class="btn btn-outline cancel-btn">Abbrechen</button>
                        ${onSave ? '<button class="btn btn-primary save-btn">Speichern</button>' : ''}
                    </div>
                </div>
            `;
            container.appendChild(overlay);

            overlay.querySelector('.cancel-btn')?.addEventListener('click', () => {
                overlay.remove();
                if (onCancel) onCancel();
            });
            overlay.querySelector('.save-btn')?.addEventListener('click', async (e) => {
                if (!onSave) return;
                const btn = e.currentTarget;
                if (btn.dataset.saving === '1') return;   // Doppelklick-Schutz
                btn.dataset.saving = '1';
                btn.disabled = true;
                const origText = btn.textContent;
                btn.textContent = 'Speichert…';
                try {
                    await onSave(overlay);
                } finally {
                    // Modal evtl. schon entfernt – nur zurücksetzen, wenn es noch da ist
                    if (document.body.contains(btn)) {
                        btn.dataset.saving = '';
                        btn.disabled = false;
                        btn.textContent = origText;
                    }
                }
            });
            overlay.addEventListener('click', (e) => {
                if (e.target === overlay) { overlay.remove(); if (onCancel) onCancel(); }
            });
            return overlay;
        }

        // Schöne Bestätigungs-Abfrage im App-Design (statt hässlichem System-confirm).
        function showConfirm(message, opts = {}) {
            return new Promise((resolve) => {
                const container = document.getElementById('modalContainer');
                if (!container) { console.error('modalContainer fehlt.'); resolve(false); return; }
                const overlay = document.createElement('div');
                overlay.className = 'modal-overlay';
                const danger = opts.danger !== false;
                overlay.innerHTML = `
                    <div class="modal modal-confirm">
                        <h3>${opts.title || 'Bestätigen'}</h3>
                        <div class="modal-body"><p style="font-size:14px;line-height:1.5;margin:0;">${message}</p></div>
                        <div class="modal-actions">
                            <button class="btn btn-outline confirm-no">${opts.cancelText || 'Abbrechen'}</button>
                            <button class="btn ${danger ? 'btn-danger' : 'btn-primary'} confirm-yes">${opts.okText || 'Löschen'}</button>
                        </div>
                    </div>`;
                container.appendChild(overlay);
                const close = (val) => { overlay.remove(); resolve(val); };
                overlay.querySelector('.confirm-no').addEventListener('click', () => close(false));
                overlay.querySelector('.confirm-yes').addEventListener('click', () => close(true));
                overlay.addEventListener('click', (e) => { if (e.target === overlay) close(false); });
            });
        }

        // Drei-Wege-Dialog bei Preisänderung im Angebot:
        // 'permanent' (dauerhaft in Materialdatenbank), 'once' (nur dieses Angebot), 'cancel'
        function showPriceSaveDialog(name, oldPrice, newPrice) {
            return new Promise((resolve) => {
                const container = document.getElementById('modalContainer');
                const overlay = document.createElement('div');
                overlay.className = 'modal-overlay';
                const fmt = v => (typeof formatCurrency === 'function') ? formatCurrency(v) : (Number(v).toFixed(2) + ' €');
                overlay.innerHTML = `
                    <div class="modal modal-confirm">
                        <h3>Preisänderung speichern?</h3>
                        <div class="modal-body">
                            <p style="font-size:14px;line-height:1.5;margin:0 0 10px;">Du hast den Verkaufspreis von <strong>${escapeHtml(name)}</strong> geändert:</p>
                            <div style="display:flex;gap:10px;align-items:center;font-size:14px;margin-bottom:4px;">
                                <span style="text-decoration:line-through;color:var(--text-muted);">${fmt(oldPrice)}</span>
                                <span>→</span>
                                <strong style="color:var(--accent);">${fmt(newPrice)}</strong>
                            </div>
                            <p style="font-size:13px;color:var(--text-muted);line-height:1.45;margin:8px 0 0;">Soll dieser neue Preis dauerhaft in der Materialdatenbank gespeichert werden (gilt dann für alle künftigen Angebote)?</p>
                        </div>
                        <div class="modal-actions" style="flex-wrap:wrap;">
                            <button class="btn btn-outline" data-choice="cancel">Abbrechen</button>
                            <button class="btn btn-outline" data-choice="once">Nur dieses Angebot</button>
                            <button class="btn btn-primary" data-choice="permanent">Ja, dauerhaft speichern</button>
                        </div>
                    </div>`;
                container.appendChild(overlay);
                const close = (val) => { overlay.remove(); resolve(val); };
                overlay.querySelectorAll('[data-choice]').forEach(b => b.addEventListener('click', () => close(b.dataset.choice)));
                overlay.addEventListener('click', (e) => { if (e.target === overlay) close('once'); });
            });
        }
        window.showPriceSaveDialog = showPriceSaveDialog;

        // Sicherheits-Fix (gefunden beim App-Audit): escapeHtml() escapte bisher nur
        // &, < und > (das reicht für reinen Textinhalt, z.B. <div>${escapeHtml(x)}</div>).
        // Im ganzen Code wird das Ergebnis aber auch massenhaft in doppelt gequotete
        // HTML-Attribute eingesetzt (value="${escapeHtml(x)}", data-x="${escapeHtml(x)}",
        // onclick="...('${escapeHtml(x)}')" usw.). Enthält der Wert ein " (z.B. ein
        // Kategorie- oder Materialname mit Anführungszeichen), bricht er aus dem
        // Attribut aus und der Rest wird als neues HTML/Attribut interpretiert
        // (Attribut-Injection - reproduziert und verifiziert beim App-Audit).
        // Zusätzliches Escapen von " ist in reinem Textinhalt folgenlos (wird dort nie
        // ausgewertet) und macht escapeHtml() dadurch für Text- UND Attribut-Kontext
        // sicher, ohne jede Aufrufstelle einzeln anzupassen.
        // WICHTIG: ' bewusst NICHT mit-escapen. Etliche Aufrufstellen im Code hängen
        // zusätzlich .replace(/'/g, "\\'") an escapeHtml() an, um innerhalb von
        // onclick="...('...')" ein JS-String-Escaping herzustellen. Da " (der äußere
        // HTML-Attribut-Delimiter) hier bereits sicher ist, ist ein rohes ' im
        // JS-String-Kontext unkritisch für die HTML-Ebene; würde escapeHtml() es zu
        // &#39; kodieren, würde der Browser das beim Attribut-Parsen wieder zu einem
        // rohen ' dekodieren, BEVOR die JS-Engine den Onclick-Code liest - der
        // nachgelagerte .replace(/'/g, "\\'") liefe dann ins Leere und die Browser-
        // seitige Dekodierung würde den JS-String erneut vorzeitig beenden (Namen mit
        // Apostroph, z.B. "d'Anjou", hätten dann kaputte onclick-Handler).
        function escapeHtml(str) {
            const div = document.createElement('div');
            div.textContent = str ?? '';
            return div.innerHTML.replace(/"/g, '&quot;');
        }

        // PDF teilen (natives Teilen-Menü: WhatsApp, E-Mail, ...) oder speichern.
        async function sharePdfDoc(doc, fileName, title) {
            try {
                const blob = doc.output('blob');
                const file = new File([blob], fileName, { type: 'application/pdf' });
                if (navigator.canShare && navigator.canShare({ files: [file] })) {
                    await navigator.share({ files: [file], title: title || fileName });
                    return;
                }
            } catch (e) {
                if (e && e.name === 'AbortError') return; // Nutzer hat bewusst abgebrochen
            }
            try { doc.save(fileName); showToast('PDF gespeichert (Teilen auf diesem Gerät nicht möglich).', 'info'); }
            catch (e) { showToast('PDF konnte nicht erstellt werden.', 'error'); }
        }

function compressImage(file, maxWidth = 800, quality = 0.7) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (e) => {
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement('canvas');
                let width = img.width;
                let height = img.height;

                if (width > maxWidth) {
                    height = (height * maxWidth) / width;
                    width = maxWidth;
                }

                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);
                resolve(canvas.toDataURL('image/jpeg', quality));
            };
            img.onerror = reject;
            img.src = e.target.result;
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}
        function generateUUID() {
            if (window.crypto && typeof window.crypto.randomUUID === 'function') {
                return window.crypto.randomUUID();
            }
            // Fallback für sehr alte Browser / unsichere Kontexte (kein HTTPS/localhost)
            return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
                const r = Math.random() * 16 | 0;
                const v = c === 'x' ? r : (r & 0x3 | 0x8);
                return v.toString(16);
            });
        }
        function idJS(id) {
            if (typeof id === 'number') return String(id);
            return "'" + String(id).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
        }
        // Rechnet ein Angebot IMMER frisch aus den Positionen durch.
        // Rechenreihenfolge: Rabatt auf Netto, dann MwSt pro Position.
        // Klimageraete (Klimaanlagen, Klimageraete, Innen/Aussengeraete): immer 20% MwSt.
        // Alle anderen Positionen: MwSt-Rate aus dem Angebot (vatRate), wenn vatEnabled.
        // ===== Problem 2: doppelte Positionen zusammenfassen (Wurzel-Fix) =====
        // Positionen mit GLEICHER materialId und GLEICHER Einheit werden zu einer
        // Zeile zusammengefasst: Mengen addiert, der Zeilenpreis als mengengewichteter
        // Durchschnitt aus den Original-Zeilensummen (Preis*Menge*(1-Rabatt%)) neu
        // berechnet - der Zeilen-GESAMTBETRAG bleibt dadurch exakt gleich, nur als
        // EINE Zeile statt mehrerer mit unterschiedlichem Anzeigepreis. Beschreibungen
        // (z. B. Raumnamen) werden zusammengehaengt, Duplikate darin entfernt.
        // Positionen OHNE materialId werden NIE automatisch gemischt - dafuer gibt es
        // detectPositionNameConflicts() als sichtbare Warnung statt stiller Annahme.
        function mergeOfferPositions(positions) {
            const out=[], groups=new Map();
            for(const p of positions||[]){
                if(!p)continue;
                const qty=Number(p.quantity);
                if(p.materialId==null||p.materialId===''||!Number.isFinite(qty)||qty<=0){out.push(p);continue;}
                const snap=p.purchasePriceNet;
                const key=JSON.stringify([String(p.materialId),p.unit||'',p.category||'',isLaborPos(p),
                    !!p.priceIncludesVat,Number(p.price)||0,Number(p.discount)||0,
                    snap==null||snap===''?null:Number(snap)]);
                if(!groups.has(key)){
                    groups.set(key,out.length);out.push(p);continue;
                }
                const index=groups.get(key), first=out[index];
                const description=[...new Set([first.description,p.description].flatMap(x=>
                    String(x||'').split(',').map(t=>t.trim()).filter(Boolean)))].join(', ');
                out[index]={...first,quantity:Number(first.quantity)+qty,description,_merged:(first._merged||1)+1};
            }
            return out;
        }
        window.mergeOfferPositions = mergeOfferPositions;

        // Sichtbare Warnung statt stiller Vermischung: gleicher NAME, aber
        // unterschiedliche materialId (oder unterschiedlicher Preis ohne materialId) -
        // typischerweise ein Katalog-Duplikat oder ein Tippfehler beim Anlegen.
        function detectPositionNameConflicts(positions) {
            const byName = new Map();
            for (const p of (positions || [])) {
                const key = String(p.name || '').trim().toLowerCase();
                if (!key) continue;
                if (!byName.has(key)) byName.set(key, []);
                byName.get(key).push(p);
            }
            const warnings = [];
            for (const [, group] of byName) {
                if (group.length < 2) continue;
                const ids = new Set(group.map(p => p.materialId != null ? String(p.materialId) : `__frei_${Number(p.price).toFixed(2)}`));
                if (ids.size > 1) {
                    warnings.push({
                        name: group[0].name, count: group.length,
                        preise: [...new Set(group.map(p => Number(p.price) || 0))]
                    });
                }
            }
            return warnings;
        }
        window.detectPositionNameConflicts = detectPositionNameConflicts;

        // Normalisierung fuer den Katalog-Dublettenvergleich: Schreibweisen wie
        // "4x1,5" / "4*1,5" / "4×1,5" sollen als gleich gelten, ebenso
        // Gross-/Kleinschreibung und mehrfache Leerzeichen.
        function normalizeArtName(s) {
            return String(s || '').toLowerCase()
                .replace(/[×*]/g, 'x')
                .replace(/[\u2033"'′″]/g, '')   // Zoll-/Anfuehrungszeichen
                .replace(/\s+/g, ' ')
                .trim();
        }
        window.normalizeArtName = normalizeArtName;

        function recomputeOffer(offer) {
            // Zusammengefuehrte Positionen sind ab hier die massgebliche Liste - fuer
            // die Summenberechnung UND fuer jede Anzeige (PDF, Diagnose, Liste), die
            // R.positions statt offer.positions direkt verwendet.
            const positions = mergeOfferPositions(offer.positions || []);
            const KLIMA = new Set(['Klimaanlagen','Klimageräte','Klimageraete','Innengeräte','Innengeraete','Außengeräte','Aussengeraete','Multisplit-Systeme']);
            const vatBase = offer.vatEnabled !== false ? (Number(offer.vatRate) || 0.20) : 0;

            // Umsatzsteuersatz je Position - EINE Regel fuer Anzeige und Summe:
            // Material und Geraete immer 20 %, Arbeitsleistung nach Schalter.
            const vatOf = p => (typeof posVatRate === 'function') ? posVatRate(p, offer)
                : (KLIMA.has((p.category || '').trim()) ? 0.20 : vatBase);
            // KEINE doppelte USt: ist priceIncludesVat gesetzt, ist der Preis bereits
            // ein Bruttopreis. Dann wird daraus der Nettowert herausgerechnet statt
            // nochmals 20 % aufgeschlagen.
            const netUnit = p => {
                const pr = Number(p.price) || 0;
                if (!p.priceIncludesVat) return pr;
                const r = vatOf(p);
                return r > 0 ? pr / (1 + r) : pr;
            };

            // Netto pro Position nach Positions-Rabatt
            const netPerPos = positions.map(p =>
                netUnit(p) * (Number(p.quantity) || 0) * (1 - (Number(p.discount) || 0) / 100)
            );
            const gross = positions.reduce((s, p) =>
                s + netUnit(p) * (Number(p.quantity) || 0), 0);
            const net = netPerPos.reduce((s, v) => s + v, 0);
            const posDiscount = gross - net;

            // Gesamt-Rabatt laeuft auf das MATERIAL. Die Arbeitsleistung steht im
            // Angebot als eigener Betrag nach dem Rabatt und wird nicht rabattiert.
            let rate = Number(offer.discountRate) || 0;
            if (rate > 1) rate = rate / 100;
            const discountEnabled = !!offer.discountEnabled && rate > 0;
            const isLabor = p => (typeof isLaborPos === 'function') ? isLaborPos(p) : false;

            // Rabatt-Bezug (offer.discountScope):
            //   'material' = auf das gesamte Material inkl. Geraete (Standard, wie bisher)
            //   'geraete'  = nur auf die Klimageraete
            //   'alles'    = gesamtes Angebot inkl. Arbeitsleistung (nur auf ausdruecklichen Wunsch)
            // Bei 'material' und 'geraete' wird die Arbeitsleistung NICHT rabattiert.
            const scope = (offer.discountScope === 'geraete' || offer.discountScope === 'alles') ? offer.discountScope : 'material';
            const isDevice = p => KLIMA.has((p.category || '').trim());

            let netMaterial = 0, netLabor = 0, vatMaterialFull = 0, vatLabor = 0;
            let netDevices = 0, vatDevices = 0, netBase = 0, vatBase_ = 0;
            positions.forEach((p, i) => {
                const r = vatOf(p);
                if (isLabor(p)) {
                    netLabor += netPerPos[i]; vatLabor += netPerPos[i] * r;
                    if (scope === 'alles') { netBase += netPerPos[i]; vatBase_ += netPerPos[i] * r; }
                    return;
                }
                netMaterial += netPerPos[i]; vatMaterialFull += netPerPos[i] * r;
                if (isDevice(p)) { netDevices += netPerPos[i]; vatDevices += netPerPos[i] * r; }
                if (scope !== 'geraete' || isDevice(p)) { netBase += netPerPos[i]; vatBase_ += netPerPos[i] * r; }
            });

            // Bruttowerte - so steht es im Angebot: Material inkl. USt., davon Rabatt,
            // Arbeitsleistung separat, Summe daraus.
            const grossMaterial = netMaterial + vatMaterialFull;
            const grossLabor    = netLabor + vatLabor;
            const grossDevices  = netDevices + vatDevices;
            const discountBaseGross = netBase + vatBase_;     // Betrag, auf den der Rabatt wirkt (inkl. USt.)
            const grossDiscount = discountEnabled ? discountBaseGross * rate : 0;
            const total         = grossMaterial - grossDiscount + grossLabor;

            // Nettowerte fuer die interne Kalkulation
            const globalDiscount = discountEnabled ? netBase * rate : 0;
            const netAfter  = netMaterial - globalDiscount + netLabor;
            const vatAmount = vatMaterialFull - (discountEnabled ? vatBase_ * rate : 0) + vatLabor;
            const vatRate   = vatBase;

            return { gross, net, posDiscount, rate, discountEnabled, globalDiscount, netAfter,
                     vatRate, vatAmount, total,
                     discountScope: scope, grossDevices, discountBaseGross, discountBaseNet: netBase,
                     netMaterial, netLabor, vatLabor, grossMaterial, grossLabor, grossDiscount,
                     positions,
                     nameConflicts: detectPositionNameConflicts(offer.positions || []) };
        }

        // Beschriftung der Rabatt-Zeile - EINE Stelle fuer Angebot, PDF und Dialoge,
        // damit der Kunde immer sieht, WORAUF der Rabatt gegeben wurde.
        function discountLabel(R) {
            const pct = (R.rate * 100).toFixed(1).replace('.0', '').replace('.', ',');
            if (R.discountScope === 'geraete') return `Rabatt (${pct} %) auf Klimageräte`;
            if (R.discountScope === 'alles')   return `Rabatt (${pct} %) auf das gesamte Angebot`;
            return `Rabatt (${pct} %) auf Material und Geräte`;
        }
        window.discountLabel = discountLabel;
        // Eine Stelle fuer die Pruefung des Rabatt-Bezugs (Dialoge, Speichern)
        window.normDiscountScope = s => (s === 'geraete' || s === 'alles') ? s : 'material';

        // Baut den Anzeigenamen eines Kunden inkl. Anrede + Titel zusammen.
        // "Herr Dr. Max Mustermann" – Firma-Kunden zeigen die Firma.
        function customerDisplayName(c, opts = {}) {
            if (!c) return opts.fallback || '–';
            const nameParts = [c.salutation && c.salutation !== 'Firma' ? c.salutation : '', c.title || '', c.firstName || '', c.lastName || ''].filter(Boolean);
            const personName = nameParts.join(' ').trim();
            if (personName) return personName;
            if (c.company) return c.company;
            if (c.phone) return c.phone;
            return opts.fallback || '–';
        }
        window.customerDisplayName = customerDisplayName;

        function parseId(value) {
            if (value === null || value === undefined || value === '') return null;
            return /^\d+$/.test(value) ? Number(value) : value;
        }

        // ===== Zentrale EK-Ermittlung =====
        // Der hinterlegte Prozentwert ist IMMER der RABATT auf den Netto-Listenpreis,
        // nie der Einkaufsanteil.  EK-Anteil = 100 - Rabatt.
        //     ekNetto  = listenpreisNetto * (100 - rabatt) / 100
        //     ekBrutto = ekNetto * 1,20
        //
        // Reihenfolge (bewusst: tatsaechlicher EK schlaegt jede Rechnung):
        //   1. manuell eingetragener tatsaechlicher EK (purchasePrice)  -> quelle 'ist'
        //   2. individueller Artikelrabatt (dealerDiscount)             -> quelle 'kalk'
        //   3. Markenrabatt aus den Einstellungen (je Hersteller!)      -> quelle 'kalk'
        //   4. sonst NICHTS - es wird kein EK erfunden                  -> quelle 'keiner'
        // Markenrabatte gelten ausschliesslich fuer die jeweilige Marke, nie global.
        const EK_VAT = 1.20;
        function ekInfo(m, dealerDiscounts) {
            const leer = { ekNetto: 0, ekBrutto: 0, quelle: 'keiner', rabatt: null, anteil: null, listenpreis: 0 };
            if (!m) return leer;
            const list=matNetto(m), ist=Number(m.purchasePrice);
            if(Number.isFinite(ist)&&ist>0){
                return {ekNetto:ist,ekBrutto:ist*EK_VAT,quelle:'ist',
                    rabatt:list>0?Math.round((1-ist/list)*1000)/10:null,
                    anteil:list>0?Math.round(ist/list*1000)/10:null,listenpreis:list};
            }
            const p=window.ktmCatalogPrice(m,dealerDiscounts||window.__ktmDealerDiscounts||{});
            if(p.ekNet==null)return {...leer,listenpreis:list};
            return {ekNetto:p.ekNet,ekBrutto:p.ekNet*EK_VAT,quelle:'kalk',
                rabatt:p.dealerDiscountPercent,anteil:100-p.dealerDiscountPercent,listenpreis:list};
        }
        // ===== Materialpreise als Endpreise inkl. 20 % =====
        // sellingPrice bleibt INTERN der Netto-Listenpreis - der Haendlerrabatt ist
        // darauf definiert und die Kalkulation braucht ihn. Fuer Anzeige und Angebot
        // liefert matBrutto() den fertigen Preis inkl. USt.
        // Ist priceIncludesVat am Material gesetzt, wurde der Preis bereits brutto
        // erfasst und wird NICHT nochmals multipliziert.
        const MAT_VAT = 0.20;
        function matNetto(m) {
            const p = Number(m?.sellingPrice) || 0;
            return m?.priceIncludesVat ? p / (1 + MAT_VAT) : p;
        }
        function matBrutto(m) {
            const p = Number(m?.sellingPrice) || 0;
            return m?.priceIncludesVat ? p : p * (1 + MAT_VAT);
        }
        // Anzeigepreis einer Angebotsposition = IMMER Endpreis inkl. USt.
        // Positionen mit priceIncludesVat sind bereits brutto und bleiben unveraendert;
        // aeltere Positionen (vor der Umstellung) sind netto gespeichert und werden
        // nur fuer die Anzeige hochgerechnet - der gespeicherte Wert bleibt netto.
        // Steuersatz einer Position. MATERIAL UND GERAETE immer 20 % - deren Preise
        // sind Endpreise inkl. USt., unabhaengig vom MwSt-Schalter des Angebots.
        // Nur Arbeitsleistung folgt dem Schalter (z.B. steuerfreie Abrechnung).
        // Massgeblich ist die KATEGORIE (MAT_CAT_META.vat), nicht der Artikelname.
        // Nur wenn gar keine Kategorie gesetzt ist, wird der Name herangezogen.
        function isLaborPos(p) {
            const cat = (p?.category || '').trim();
            if (cat && typeof MAT_CAT_META !== 'undefined' && MAT_CAT_META[cat]) {
                return MAT_CAT_META[cat].vat === false;
            }
            if (cat) return cat.toLowerCase() === 'arbeitsleistung';
            const n = (p?.name || '').toLowerCase();
            return n.includes('arbeitsleistung') || n.includes('montagepauschale')
                || n.includes('arbeitsstunde') || n.includes('anfahrt')
                || n.includes('inbetriebnahme') || n.includes('leitungsverlegung');
        }
        function posVatRate(p, offer) {
            // Netto-Angebot: das ganze Angebot wird OHNE Umsatzsteuer gerechnet.
            // Ausdrueckliche Entscheidung pro Angebot (Schalter im Bearbeiten-
            // Dialog), niemals automatisch. Beim Umschalten werden die
            // Positionspreise einmalig umgerechnet und priceIncludesVat
            // entfernt - deshalb reicht hier der Satz 0, es entsteht keine
            // doppelte Umrechnung.
            // Ohne dieses Flag bleibt alles exakt wie bisher: Material und
            // Geraete immer 20 %, Arbeitsleistung nach Schalter.
            if (offer && offer.netMode === true) return 0;
            if (isLaborPos(p)) return (offer && offer.vatEnabled === false) ? 0 : (Number(offer?.vatRate) || 0.20);
            return 0.20;
        }
        window.isLaborPos = isLaborPos;
        window.posVatRate = posVatRate;

        function posDisplayPrice(p, offer) {
            const pr = Number(p?.price) || 0;
            if (p?.priceIncludesVat) return pr;
            return pr * (1 + posVatRate(p, offer));
        }
        window.posDisplayPrice = posDisplayPrice;

        // ===== EINE Gewinnberechnung fuer Angebotsliste UND Gewinn-Diagnose =====
        // Vorher gab es zwei getrennte Implementierungen, die sich um ~90 EUR
        // unterschieden. Diese Funktion ist ab jetzt die einzige Quelle.
        function offerProfitCore(offer, materials, dealerDiscounts) {
            // dealerDiscounts wird durchgereicht. Ohne den Parameter fiel
            // ekPerSalesUnit() auf window.__ktmDealerDiscounts zurueck - war dieser
            // Cache beim ersten Rendern noch nicht geladen, fehlten die Markenrabatte
            // stillschweigend und Positionen erschienen sporadisch als "EK fehlt".
            const dd = dealerDiscounts || window.__ktmDealerDiscounts || null;
            const R = recomputeOffer(offer);
            const nettoAnteil = R.total > 0 ? (R.netAfter / R.total) : (1 / 1.2);
            // Vereinbarter Preis = was der Kunde zahlt (brutto) -> auf netto bringen
            const hatVereinbart = offer.agreedPrice != null && offer.agreedPrice !== '';
            const kundeZahlt = hatVereinbart ? Number(offer.agreedPrice) : R.total;
            const salesEffective = hatVereinbart ? Number(offer.agreedPrice) * nettoAnteil : R.netAfter;

            // R.positions ist bereits zusammengefuehrt (Problem 2) - dieselben Zeilen,
            // die auch im PDF und in der Angebotsliste erscheinen.
            const positions = R.positions.filter(p => p && (Number(p.quantity) || 0) > 0);
            let ekIst = 0, ekKalk = 0, laborSales = 0, missing = 0, kalkPos = 0;
            const lines = [];
            for (const it of positions) {
                const qty = Number(it.quantity) || 0;
                const disc = Number(it.discount) || 0;
                const unitNet = it.priceIncludesVat ? (Number(it.price) || 0) / (1 + posVatRate(it, offer)) : (Number(it.price) || 0);
                const lineSales = unitNet * qty * (1 - disc / 100);
                const labor = isLaborPos(it);
                let cost = 0, known = true, ekUnit = 0, quelle = 'keiner';
                if (labor) {
                    laborSales += lineSales;
                } else {
                    // 1. SNAPSHOT an der Position hat Vorrang: purchasePriceNet wird beim
                    //    Anlegen des Angebots aus dem Materialstamm uebernommen und bleibt
                    //    danach unveraendert. Damit behaelt ein altes Angebot seinen
                    //    damaligen EK, auch wenn der Materialstamm spaeter geaendert wird -
                    //    und der EK geht nicht mehr verloren, wenn es vom selben Artikel
                    //    mehrere Materialdatensaetze gibt (Duplikate).
                    const m=materials.find(mm=>it.materialId!=null&&it.materialId!==''&&String(mm.id)===String(it.materialId));
                    const r=ekForOfferPosition(it,m,dd);
                    known=r.known;ekUnit=r.ek;quelle=r.quelle;
                    if(known)cost=ekUnit*qty;
                    if (!known) missing++;
                    if (quelle === 'ist') ekIst += cost;
                    else if (quelle === 'kalk') { ekKalk += cost; kalkPos++; }
                }
                lines.push({ it, qty, disc, lineSales, labor, cost, known, ekUnit, quelle });
            }
            const sonstige = Number(offer.otherCosts) || 0;
            const materialCost = ekIst + ekKalk;
            const profit = salesEffective - materialCost - sonstige;
            const margin = salesEffective > 0 ? (profit / salesEffective) * 100 : 0;
            const profitNurIst = salesEffective - ekIst - sonstige;
            const marginNurIst = salesEffective > 0 ? (profitNurIst / salesEffective) * 100 : 0;
            return { R, kundeZahlt, salesEffective, ekIst, ekKalk, kalkPos, materialCost, sonstige,
                     laborSales, missing, complete: missing === 0, profit, margin,
                     profitNurIst, marginNurIst, lines, positions, nettoAnteil };
        }
        window.offerProfitCore = offerProfitCore;

        window.matNetto = matNetto;
        window.matBrutto = matBrutto;
        window.MAT_VAT = MAT_VAT;

        window.ekInfo = ekInfo;
        window.EK_VAT = EK_VAT;

        // Rueckwaertskompatible Huelle - liefert weiterhin nur den EK-Nettobetrag.
        function effectivePurchasePrice(m, dealerDiscounts) {
            return ekInfo(m, dealerDiscounts).ekNetto;
        }
        window.effectivePurchasePrice = effectivePurchasePrice;

        // Zentrale, EINZIGE Stelle für die Umrechnung Einkaufseinheit -> Verkaufseinheit.
        // Grund: Bei Rollen-/Bund-/Stangenware (z.B. Kupferrohr) wird EINGEKAUFT pro
        // Rolle, aber VERKAUFT pro Meter. Wird der Rollen-EK direkt mit der Meter-Menge
        // multipliziert, entsteht ein um ein Vielfaches zu hoher "Einkauf" -> unrealistischer
        // oder stark negativer Gewinn (Ursache des gemeldeten Fehlers). Jede Stelle, die
        // einen Gewinn/EK je Position berechnet, MUSS diese Funktion nutzen statt eigener
        // Kopien - sonst wird ein hier behobener Bug an anderer Stelle erneut eingebaut.
        // Gibt EK PRO VERKAUFTER EINHEIT zurück (z.B. € je Meter statt € je Rolle).
        function ekPerSalesUnit(m, dealerDiscounts, targetUnit) {
            const unknown={ek:0,known:false,quelle:'keiner'};
            if(!m)return unknown;
            const info=ekInfo(m,dealerDiscounts);
            if(info.quelle==='keiner')return unknown;
            const src=window.ktmCatalogUnit(m.unit);
            const pack=['rolle','bund','stange','pack','paket','karton'].includes(src);
            const length=Number(m.bundleLength);
            const want=targetUnit==null?(pack&&length>0?'m':src):window.ktmCatalogUnit(targetUnit);
            if(src===want&&src)return {ek:info.ekNetto,known:true,quelle:info.quelle};
            if(want==='m'&&pack&&Number.isFinite(length)&&length>0)
                return {ek:info.ekNetto/length,known:true,quelle:info.quelle};
            return unknown;
        }
        window.ekPerSalesUnit=ekPerSalesUnit;
        function ekForOfferPosition(position,material,discounts){
            const raw=position.purchasePriceNet,snap=Number(raw);
            if(raw!=null&&String(raw).trim()!==''&&Number.isFinite(snap)&&snap>=0)
                return {ek:snap,known:true,quelle:'ist'};
            return ekPerSalesUnit(material,discounts,position.unit||'');
        }
        window.ekForOfferPosition=ekForOfferPosition;

        // Bucht den Verbrauch von Metern bei Rollen-/Bund-/Stangen-Material.
        // stock = Anzahl ganzer Rollen, openMeters = Rest der angebrochenen Rolle.
        // Reicht der offene Rest nicht, wird automatisch eine Rolle angebrochen
        // (stock −1, openMeters += Rollenlänge). Bei 0 m ist die Rolle verbraucht.
        // Gibt {ok, rollsUsed, remainingOpen, remainingRolls} zurück.
        // Buchungen werden serialisiert (Warteschlange), damit schnelle
        // Folgebuchungen sich nicht gegenseitig überschreiben.
        let __bookQueue = Promise.resolve();
        function bookMeterConsumption(materialId, meters) {
            const run = () => _bookMeterNow(materialId, meters);
            const p = __bookQueue.then(run, run);
            __bookQueue = p.catch(() => {});
            return p;
        }
        async function _bookMeterNow(materialId, meters) {
            const m = await db.get('materials', materialId);
            if (!m) return { ok: false, reason: 'not_found' };
            const need = Number(meters) || 0;
            if (need <= 0) return { ok: false, reason: 'zero' };
            const bl = Number(m.bundleLength) || 0;
            const isRoll = ['Rolle', 'Bund', 'Stange'].includes(m.unit || '') && bl > 0;
            if (!isRoll) {
                m.stock = Math.max(0, (Number(m.stock) || 0) - need);
                await db.put('materials', m);
                return { ok: true, rollsUsed: 0, remainingOpen: 0, remainingRolls: m.stock };
            }
            let rolls = Number(m.stock) || 0;
            let open = Number(m.openMeters) || 0;
            let rollsUsed = 0;
            let remaining = need;
            while (remaining > 0.0001) {
                if (open <= 0.0001) {
                    if (rolls <= 0) break;
                    rolls -= 1;
                    rollsUsed += 1;
                    open = bl;
                }
                const take = Math.min(open, remaining);
                open -= take;
                remaining -= take;
            }
            m.stock = rolls;
            m.openMeters = Math.round(open * 1000) / 1000;
            await db.put('materials', m);
            return { ok: remaining <= 0.0001, shortfall: Math.max(0, remaining), rollsUsed, remainingOpen: m.openMeters, remainingRolls: rolls };
        }
        window.bookMeterConsumption = bookMeterConsumption;

        async function getDealerDiscounts() {
            if (window.__ktmDealerDiscounts) return window.__ktmDealerDiscounts;
            const raw = await getSetting('dealerDiscounts', '');
            let map = {};
            try { map = raw ? JSON.parse(raw) : {}; } catch (e) { map = {}; }
            if(!map || Array.isArray(map) || typeof map!=='object')map={};
            const local=await window.ktmPrivatePrices?.get('rebate').catch(()=>undefined);
            map = window.ktmWithLegacySchiesslDiscount(map,local);
            window.__ktmDealerDiscounts = map;
            return map;
        }

        async function getSetting(key, fallback = '') {
            const rec = await db.get('settings', key);
            return rec?.value ?? fallback;
        }
        async function setSetting(key, value) {
            await db.put('settings', { key, value });
            if (key === 'dealerDiscounts') window.__ktmDealerDiscounts = null;
        }

        // Hauptkategorien für Kälte- und Klimatechnik (alphabetisch, mit Icon)
        // Klimageräte sind speziell: Navigation geht Hersteller → Single/Multi → kW → Paar
        const MATERIAL_CATEGORIES = [
            'Arbeitsleistung',
            'Befestigung & Montage',
            'Elektroinstallation',
            'Kabelkanäle',
            'Kältemittel',
            'Klimageräte',
            'Kondensat',
            'Kupfer & Rohrsysteme',
            'Steuerung & Regelung',
            'Zubehör',
        ];
        // vat: true  = Materialkategorie -> Einzelpreis immer inkl. 20 % USt.
        // vat: false = Arbeitsleistung   -> eigener Betrag, folgt dem MwSt-Schalter,
        //                                   kein Material-Aufschlag, kein Rabatt
        const MAT_CAT_META = {
            'Arbeitsleistung':      { icon: '⏱️', vat: false },
            'Befestigung & Montage':{ icon: '🔩', vat: true  },
            'Elektroinstallation':  { icon: '⚡', vat: true  },
            'Kabelkanäle':          { icon: '📦', vat: true  },
            'Kältemittel':          { icon: '❄️', vat: true  },
            'Klimageräte':          { icon: '🌡️', vat: true  },
            'Kondensat':            { icon: '💧', vat: true  },
            'Kupfer & Rohrsysteme': { icon: '🔧', vat: true  },
            'Steuerung & Regelung': { icon: '🎛️', vat: true  },
            'Zubehör':              { icon: '🗂️', vat: true  },
        };
        window.MAT_CAT_META = MAT_CAT_META;

        // Automatisches Kategorie-Mapping (für Migration + neues Material-Anlegen)
        const KLIMA_BAUARTS = new Set([
            'Innengerät Single-Split','Außengerät Single-Split',
            'Innengerät Multi-Split','Außengerät Multi-Split',
            'Truhengerät','Klimaset'
        ]);
        const KLIMA_CATS_OLD = new Set([
            'Klimaanlagen','Klimageräte','Innengeräte','Außengeräte',
            'Multisplit-Systeme','Multi Split','VRF-Systeme'
        ]);
        function autoCategory(m) {
            // 1. Bauart-Erkennung (Klimageräte)
            if (KLIMA_BAUARTS.has(m.bauart || '')) return 'Klimageräte';
            // 2. Alte Klimakategorie
            if (KLIMA_CATS_OLD.has(m.category || '')) return 'Klimageräte';
            // 3. Keyword-Matching auf Name
            const n = (m.name || '').toLowerCase();
            const c = (m.category || '').toLowerCase();
            if (/kabel(?!kanal)|leitung|nym|h05|h07|kommunikationskabel|ls-schalter|fi-schalter|relais|schütz|klemm|sicherung/.test(n)) return 'Elektroinstallation';
            if (/kabelkanal|formteil|abdeckung/.test(n) || c === 'kabelkanäle') return 'Kabelkanäle';
            if (/kupferrohr|rohr|fitting|bördelwerkzeug|lötmaterial|isolier|armaflex|kautschuk/.test(n) || /kupfer|isolierung/.test(c)) return 'Kupfer & Rohrsysteme';
            if (/kältemittel|kälteöl|lecksuch|stickstoff|r32|r410|r454|r744|co2/.test(n) || c === 'kältemittel') return 'Kältemittel';
            if (/wandhalter|bodenkonsole|big foot|schwingung|schraube|dübel|schelle|kabelbinder|gewindestange|konsole/.test(n) || /befestigung|montagemat/.test(c)) return 'Befestigung & Montage';
            if (/kondensatschlauch|kondensatpumpe|kondensatwanne/.test(n) || c === 'kondensat') return 'Kondensat';
            if (/steuerung|thermostat|regler|sensor|fernbedienung|knx|modbus|wlan.*klima/.test(n) || c === 'steuerungen') return 'Steuerung & Regelung';
            if (/montage|inbetriebnahme|wartung|kernbohrung|elektroanschluss|anfahrt|arbeitsstunde/.test(n) || /arbeitszeit|anfahrt/.test(c)) return 'Arbeitsleistung';
            if (c === 'arbeitsleistung' || c === 'arbeitszeit') return 'Arbeitsleistung';
            if (c === 'elektroinstallation') return 'Elektroinstallation';
            if (c === 'kupfer & rohrsysteme') return 'Kupfer & Rohrsysteme';
            if (c === 'befestigung & montage' || c === 'befestigung') return 'Befestigung & Montage';
            if (c === 'steuerung & regelung') return 'Steuerung & Regelung';
            // Bekannte neue Kategorien direkt durchreichen
            if (MATERIAL_CATEGORIES.includes(m.category || '')) return m.category;
            return 'Zubehör';
        }
        window.autoCategory = autoCategory;
const MATERIAL_CUSTOMER_DISCOUNT='materialCustomerDiscountPct';
function parseCustomerDiscountPct(value,max=99.99){
    const text=String(value??'').trim();
    if(!/^\d+(?:[.,]\d{1,2})?$/.test(text))return null;
    const percent=Number(text.replace(',','.'));
    return percent>=0&&percent<=max?percent:null;
}
async function getMaterialCustomerDiscount(){
    return parseCustomerDiscountPct(await getSetting(MATERIAL_CUSTOMER_DISCOUNT,'0'))??0;
}
async function setMaterialCustomerDiscount(value){
    const percent=parseCustomerDiscountPct(value);
    if(percent==null)throw Error('Bitte einen Rabatt zwischen 0 und 99,99 % eingeben.');
    await setSetting(MATERIAL_CUSTOMER_DISCOUNT,String(percent));
    return percent;
}

const OFFER_DEFAULTS = {
    autoNumber: true,
    lastNumber: 0,
    defaultVatRate: 0.20,
    vatEnabled: true,
    validUntilEnabled: true,
    defaultValidDays: 14,
};

async function loadOfferDefaults() {
    const defaults = { ...OFFER_DEFAULTS };
    for (const key of Object.keys(defaults)) {
        const val = await getSetting(`offerDefault_${key}`, null);
        if (val !== null) {
            if (typeof defaults[key] === 'boolean') defaults[key] = val === 'true';
            else if (typeof defaults[key] === 'number') defaults[key] = Number(val);
            else defaults[key] = val;
        }
    }
    defaults.defaultDiscount=await getMaterialCustomerDiscount();
    return defaults;
}

async function saveOfferDefault(key, value) {
    await setSetting(`offerDefault_${key}`, String(value));
}

async function getNextAutoNumber() {
    const year = new Date().getFullYear();
    const counterKey = `offerCounter_${year}`;
    let counter = parseInt(await getSetting(counterKey, '0')) || 0;
    // Kollisionsfest: der reine Zaehler reicht nicht, wenn zwei Geraete offline
    // gearbeitet haben oder ein Sync den Zaehler noch nicht nachgezogen hat.
    // Deshalb zusaetzlich gegen die tatsaechlich vorhandenen Angebotsnummern
    // pruefen und notfalls hochzaehlen, bis die Nummer wirklich frei ist.
    const vorhanden = new Set((await db.getAll('offers')).map(o => o.offerNumber).filter(Boolean));
    let nummer;
    let schutz = 0;
    do {
        counter += 1; schutz += 1;
        nummer = `A-${year}-${String(counter).padStart(4, '0')}`;
    } while (vorhanden.has(nummer) && schutz < 10000);
    await setSetting(counterKey, String(counter));
    return nummer;
}

async function isOfferNumberUnique(number, excludeId = null) {
    const allOffers = await db.getAll('offers');
    return !allOffers.some(o => o.offerNumber === number && o.id !== excludeId);
}

// Jedes Gerät führt seinen eigenen Angebots-Zähler lokal - ohne Abgleich können
// zwei Geräte offline zufällig dieselbe Angebotsnummer vergeben ("Angebote
// duplizieren sich"). Nach jedem vollständigen Sync ziehen wir den lokalen
// Zähler auf den höchsten bekannten Wert nach, sodass neue Nummern auf allen
// Geräten fortlaufend über dem zuletzt gesehenen Höchstwert liegen.
async function reconcileOfferCounter() {
    try {
        const allOffers = await db.getAll('offers');
        const year = new Date().getFullYear();
        const prefix = `A-${year}-`;
        let maxNum = 0;
        for (const o of allOffers) {
            if (o.offerNumber && o.offerNumber.startsWith(prefix)) {
                const n = parseInt(o.offerNumber.slice(prefix.length), 10);
                if (!isNaN(n) && n > maxNum) maxNum = n;
            }
        }
        const counterKey = `offerCounter_${year}`;
        const localCounter = parseInt(await getSetting(counterKey, '0')) || 0;
        if (maxNum > localCounter) {
            await setSetting(counterKey, String(maxNum));
        }
    } catch (e) {
        console.warn('Angebots-Zähler-Abgleich fehlgeschlagen:', e);
    }
}
        const contentArea = document.getElementById('contentArea');

        let calendarViewDate = new Date();

        function eventTypeClass(type) {
            const map = { 'Besichtigung': 'type-besichtigung', 'Montage': 'type-montage', 'Wartung': 'type-wartung' };
            return map[type] || '';
        }

        function eventTypeBadgeClass(type) {
            const map = { 'Besichtigung': 'status-offen', 'Montage': 'status-aktiv', 'Wartung': 'status-neu', 'Sonstiges': 'status-fertig' };
            return map[type] || 'status-neu';
        }

        // ============================================================
        // ============ UI v3 – ICONS, TITEL, NAVIGATION ==============
        // ============================================================
        const ICONS = {
            users: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
            briefcase: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/></svg>',
            file: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>',
            cart: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/></svg>',
            calendar: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
            euro: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10h12"/><path d="M4 14h9"/><path d="M19 6a7.7 7.7 0 0 0-5.2-2A7.9 7.9 0 0 0 6 12c0 4.4 3.5 8 7.8 8 2 0 3.8-.8 5.2-2"/></svg>',
            box: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>',
            activity: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>',
            search: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
            edit: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>',
            trash: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
            pdf: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/></svg>',
            copy: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
            plus: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
            sun: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.3 11.3 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
            moon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>',
            clock: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>'
        };
        function icon(name) { return ICONS[name] || ''; }

