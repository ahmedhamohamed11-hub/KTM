/* Local backup and isolated restore rehearsal. No live import or cloud calls. */
(function (root) {
    'use strict';
    const tables = ['customers','projects','rooms','images','materials','offers','orders','projectMaterials','invoices','settings','events','equipment','refrigerantLog','maintenance','catalogPages'];
    const versions = new Set(['2.0','2.1','2.2']);
    const titles = {customers:'Kunden',projects:'Projekte',rooms:'Räume',images:'Bilder',materials:'Material',offers:'Angebote',
        orders:'Bestellungen',projectMaterials:'Projektmaterial',invoices:'Rechnungen',settings:'Einstellungen',events:'Termine',
        equipment:'Anlagen',refrigerantLog:'Kältemittel-Protokoll',maintenance:'Wartungen',catalogPages:'Katalogseiten'};
    const keyField = table => table === 'settings' ? 'key' : 'id';
    const validObject = item => item !== null && typeof item === 'object' && !Array.isArray(item);
    const validKey = (table,key) => (typeof key === 'string' && key.trim() !== '') ||
        (table !== 'settings' && typeof key === 'number' && Number.isSafeInteger(key));
    const validDate = date => typeof date === 'string' && Number.isFinite(Date.parse(date));
    function ktmCheckBackupStructure(snapshot) {
        if (!validObject(snapshot) || !versions.has(String(snapshot.version??'')) || !validDate(snapshot.exportDate)) {
            throw Error('Keine unterstützte KTM-Backup-Datei (Version oder Datum fehlt).');
        }
        const found=tables.filter(name=>Object.hasOwn(snapshot,name));
        if (!found.length) throw Error('Kein gesicherter KTM-Datenbereich gefunden.');
        const counts = {};
        for (const name of found) {
            const rows=snapshot[name], field=keyField(name);
            if(!Array.isArray(rows)) throw Error('Ungültiger Datenbereich: '+titles[name]+'.');
            const used=new Set();
            for (const row of rows) {
                if(!validObject(row)||!Object.hasOwn(row,field)||!validKey(name,row[field])) {
                    throw Error('Ein Eintrag in '+titles[name]+' hat keine gültige ID.');
                }
                const id=String(row[field]);
                if(used.has(id)) throw Error('Mehrfach vorhandene ID in '+titles[name]+'.');
                used.add(id);
            }
            counts[name]=rows.length;
        }
        return {counts, found, absent:tables.filter(name=>!found.includes(name)),
            total:Object.values(counts).reduce((sum,n)=>sum+n,0), exportDate:snapshot.exportDate};
    }

    function transactionComplete(tx) {
        return new Promise((resolve,reject)=>{
            tx.oncomplete=()=>resolve();
            tx.onabort=()=>reject(tx.error || Error('Lokal gespeicherte Transaktion wurde abgebrochen.'));
        });
    }
    async function ktmReadSnapshot(database) {
        const exported={exportDate:new Date().toISOString(),version:'2.2'};
        const tx=database.transaction(tables,'readonly');
        const done=transactionComplete(tx);
        for (const name of tables) {
            const req=tx.objectStore(name).getAll();
            req.onsuccess=()=>{exported[name]=req.result};
        }
        await done;
        return exported;
    }
    async function openTemp(factory, name, found) {
        return new Promise((resolve,reject)=>{
            const req=factory.open(name,1);
            req.onupgradeneeded=()=>{
                for(const store of found) req.result.createObjectStore(store,{keyPath:keyField(store)});
            };
            req.onsuccess=()=>resolve(req.result);
            req.onerror=()=>reject(req.error || Error('Testdatenbank konnte nicht geöffnet werden.'));
            req.onblocked=()=>reject(Error('Lokale Testdatenbank ist blockiert.'));
        });
    }
    async function eraseTemp(factory,name) {
        return new Promise((resolve,reject)=>{
            const req=factory.deleteDatabase(name);
            req.onsuccess=()=>resolve();
            req.onerror=()=>reject(req.error || Error('Testdatenbank konnte nicht entfernt werden.'));
            req.onblocked=()=>reject(Error('Lokale Testdatenbank konnte nicht entfernt werden.'));
        });
    }
    async function ktmRehearseBackupRestore(snapshot, factory = root.indexedDB) {
        const result=ktmCheckBackupStructure(snapshot);
        if (!factory || !root.crypto || typeof root.crypto.getRandomValues!=='function') {
            throw Error('Der Browser unterstützt die getrennte Wiederherstellungsprobe nicht.');
        }
        const random=Array.from(root.crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
        const name='KTM_BackupProbe_'+random;
        let temp, failure;
        try {
            temp=await openTemp(factory,name,result.found);
            const write=temp.transaction(result.found,'readwrite');
            const written=transactionComplete(write);
            try {
                for (const store of result.found) {
                    const target=write.objectStore(store);
                    for (const row of snapshot[store]) target.add(row);
                }
            } catch (e) {
                try { write.abort(); } catch { /* transaction already stopped */ }
                await written.catch(()=>{});
                throw e;
            }
            await written;
            const tx=temp.transaction(result.found,'readonly');
            const done=transactionComplete(tx);
            const restored={};
            for (const store of result.found) {
                const req=tx.objectStore(store).getAll();
                req.onsuccess=()=>{restored[store]=req.result};
            }
            await done;
            for (const store of result.found) {
                const field=keyField(store);
                const expected = new Map(snapshot[store].map(row=>[row[field],JSON.stringify(row)]));
                if (restored[store].length!==expected.size ||
                    restored[store].some(row=>expected.get(row[field])!==JSON.stringify(row))) {
                    throw Error('Inhalt stimmt nicht mit Sicherung überein: '+titles[store]+'.');
                }
            }
        } catch(e) { failure=e; }
        finally {
            temp?.close();
            try { await eraseTemp(factory,name); }
            catch(err) { throw Error('Die temporäre Prüfdatenbank konnte nicht gelöscht werden. Die App-Daten blieben unverändert.', {cause:err}); }
        }
        if(failure) throw failure;
        return result;
    }

    const lastKey='ktmLastBackupStarted';
    function ktmBackupDownload(snapshot) {
        // Validate that the generated file is at least structurally readable.
        ktmCheckBackupStructure(snapshot);
        const date=new Date(snapshot.exportDate);
        const tz=date.toLocaleDateString('de-AT',{day:'2-digit',month:'2-digit',year:'numeric'}).split('.').reverse().join('-');
        const stamp=date.getHours().toString().padStart(2,'0')+date.getMinutes().toString().padStart(2,'0')+date.getSeconds().toString().padStart(2,'0');
        const file='KTM_Backup_'+tz+'_'+stamp+'.json';
        const content=new Blob([JSON.stringify(snapshot)],{type:'application/json'});
        const url=URL.createObjectURL(content);
        try {
            const a=document.createElement('a');
            a.href=url; a.download=file;
            document.body.append(a);
            try { a.click(); } finally { a.remove(); }
            try { localStorage.setItem(lastKey,snapshot.exportDate); } catch { /* private browser mode */ }
        } finally { setTimeout(()=>URL.revokeObjectURL(url),30_000); }
        return file;
    }
    function renderKtmBackupReview(target, opts) {
        const box=document.createElement('section');
        box.innerHTML='<div class="page-head"><div><h2>Backup und Wiederherstellungsprobe</h2><p>Lokale Daten dieses Geräts sichern und eine Sicherungsdatei getrennt prüfen.</p></div></div>'+
          '<div class="panel"><h3>Cloud-Abgleich auf diesem Gerät</h3><div data-kbk-sync aria-live="polite"></div></div>'+
          '<div class="panel"><h3>Backup herunterladen</h3><p>Enthält auch noch nicht abgeglichene lokale KTM-Daten. Ausschließlich in einem geschützten Ordner ablegen: Die Datei kann Kundendaten enthalten. Private Lieferantenlisten aus dem Produktkatalog bleiben separat.</p>'+
          '<button class="btn btn-primary" type="button" data-kbk-download>Backup erstellen</button> <p data-kbk-export aria-live="polite"></p>'+
          '<p data-kbk-last></p><button class="btn btn-sm btn-outline" type="button" data-kbk-excel>Tabellen als Excel exportieren</button></div>'+
          '<div class="panel"><h3>Backup in getrennter Datenbank prüfen</h3><p>Die gewählte Datei wird lokal eingelesen. Die Probe ändert weder die aktive App-Datenbank noch die Cloud. Eine echte gemeinsame Rücksicherung ist hier bewusst nicht möglich.</p>'+
          '<label>KTM-Backup-Datei <input type="file" accept=".json,application/json" data-kbk-input></label>'+
          '<p data-kbk-check aria-live="polite"></p><ul data-kbk-counts></ul></div>';
        target.replaceChildren(box);
        const get=k=>box.querySelector('[data-kbk-'+k+']');
        const human = v => new Date(v).toLocaleString('de-AT');
        const showLast = ()=>{
            let last;
            try { last=localStorage.getItem(lastKey); } catch { /* private browser mode */ }
            get('last').textContent=validDate(last)?'Letzter Download gestartet: '+human(last)+'. Bitte im Download-Ordner kontrollieren.':'Noch kein Backup-Download auf diesem Gerät protokolliert.';
        };
        showLast();
        let exported = get('export');
        get('download').addEventListener('click',async e=>{
            const b=e.currentTarget;
            b.disabled=true; exported.textContent='Lokale Daten werden gelesen …';
            try { const file=await opts.download(); exported.textContent=file+' zum Download angeboten. Bitte im Download-Ordner prüfen.'; showLast(); }
            catch(err) { exported.textContent=err.message || 'Backup konnte nicht angeboten werden.'; }
            finally { b.disabled=false; }
        });
        get('excel').addEventListener('click',()=>opts.excel());
        get('input').addEventListener('change',async e=>{
            const input=e.currentTarget,file=input.files[0], msg=get('check'), counts=get('counts');
            if(!file) return;
            input.disabled=true; msg.textContent='Datei wird lokal geprüft …'; counts.replaceChildren();
            try {
                const snapshot=JSON.parse(await file.text());
                const report=await ktmRehearseBackupRestore(snapshot);
                msg.textContent='Bestanden: '+report.total+' Datensätze in '+report.found.length+' Bereichen in einer Testdatenbank wiederhergestellt und verglichen. Sicherung vom '+human(report.exportDate)+'. Die Testdatenbank wurde entfernt. Keine Live- oder Cloud-Daten verändert.';
                for (const name of report.found) {
                    const li=document.createElement('li');
                    li.textContent=titles[name]+': '+report.counts[name];
                    counts.append(li);
                }
                if(report.absent.length) {
                    const li=document.createElement('li');
                    li.textContent='Nicht in der Datei: '+report.absent.map(n=>titles[n]).join(', ')+'.';
                    counts.append(li);
                }
            } catch(err) { msg.textContent='Probe nicht bestanden: '+(err instanceof SyntaxError?'Die Datei enthält kein gültiges JSON.':err.message||'Die Sicherung konnte nicht geprüft werden.'); }
            finally { input.disabled=false; input.value=''; }
        });
        function showSync() {
            if(!box.isConnected) { root.removeEventListener('ktm-sync-status-change',showSync); return; }
            const result=opts.sync(),node=get('sync');
            node.replaceChildren();
            const p=document.createElement('p'); p.textContent=result.text; node.append(p);
            if(result.detail) { const extra=document.createElement('p'); extra.textContent=result.detail; node.append(extra); }
        }
        root.addEventListener('ktm-sync-status-change',showSync);
        showSync();
        opts.refreshSync();
        return box;
    }
    Object.assign(root,{ktmCheckBackupStructure,ktmReadSnapshot,ktmRehearseBackupRestore,ktmBackupDownload,renderKtmBackupReview});
    if (typeof module!=='undefined' && module.exports) module.exports={ktmCheckBackupStructure,ktmReadSnapshot,ktmRehearseBackupRestore};
})(globalThis);
