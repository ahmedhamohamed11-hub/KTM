/* node tools/test-ktm-backup-sync.js. Fake IndexedDB and synthetic sync replies only. */
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const { JSDOM }=require('jsdom');
const { IDBFactory }=require('fake-indexeddb');
const file = x => fs.readFileSync(path.join(__dirname,'..','js',x),'utf8');

(async()=>{
    const dom=new JSDOM('<main id="contentArea"></main><span id="syncStatus"></span>',{
        url:'https://test.invalid/',runScripts:'outside-only'
    });
    try {
        const w=dom.window,d=w.document;
        Object.assign(w,{indexedDB:new IDBFactory(), fetch:()=>{throw Error('Network calls forbidden in this test');}});
        w.console={warn(){},error(){},log(){}};
        let online=true;
        Object.defineProperty(w.navigator,'onLine',{get:()=>online});
        w.app={currentPage:'backup',navigate(){throw Error('The active backup page must not be redrawn by sync');}};
        w.eval(file('29-ktm-backup.js'));
        w.eval(file('01-core-db-sync.js')+'\nwindow._testKtm = {db, state:ktmSyncState, getKtmSyncStatus, refreshKtmSyncStatus, initialFullSync, update:(client)=>{sb=client;supabaseAvailable=!!client}, initRealtime, handleRemoteChange, toSnake};');
        const t=w._testKtm;
        await t.db.init();
        assert.equal(t.db.db.name,'KTM_DB');
        const rootData={
            id:'local-pending',title:'Locally saved test record',updatedAt:'2026-01-03T00:00:00.000Z',_synced:false
        };
        await t.db.putLocalOnly('projects',rootData);
        await t.db.putLocalOnly('settings',{key:'_pendingDeletes',value:'[{"table":"offers","id":"removed-local"}]'});
        await t.db.putLocalOnly('catalogPages',{id:'manual',label:'Local-only documentation'});
        await t.db.putLocalOnly('materials',{id:'hidden-material',name:'Material retained after partial pull',_synced:true,updatedAt:'2026-01-02T00:00:00.000Z'});

        const snap=await t.db.exportAllData();
        assert.equal(snap.version,'2.2');
        const txt=JSON.stringify(snap);
        const structure=w.ktmCheckBackupStructure(JSON.parse(txt));
        assert.equal(structure.total,4);
        assert.equal(structure.counts.projects,1);
        assert.equal(structure.absent.length,0);
        const rehearsed=await w.ktmRehearseBackupRestore(JSON.parse(txt));
        assert.equal(rehearsed.total,4);
        assert.equal((await w.indexedDB.databases()).length,1);
        assert.equal((await t.db.get('projects','local-pending'))._synced,false);
        assert.equal((await t.db.get('catalogPages','manual')).label,'Local-only documentation');
        assert.equal((await t.db.getAll('settings')).length,1);
        const previous={version:'2.0',exportDate:'2025-01-04T05:30:00Z',projects:[{id:1,title:'synthetic legacy row'}]};
        assert.equal((await w.ktmRehearseBackupRestore(previous)).absent.length,14);
        await assert.rejects(w.ktmRehearseBackupRestore({...previous,projects:[...previous.projects,{id:'1'}]}),/Mehrfach vorhandene ID/);
        await assert.rejects(w.ktmRehearseBackupRestore({...previous,projects:[{title:'kein Schlüssel'}]}),/keine gültige ID/);
        await assert.rejects(w.ktmRehearseBackupRestore({...previous,projects:[{id:1,cloneFailure(){}}]}),/clone|kopiert/i);
        await assert.rejects(t.db.importAllData(previous),/nicht überschrieben/);
        assert.equal((await w.indexedDB.databases()).length,1);

        // Audit modal is bound to the same entry point as the Backup page. The
        // download itself is mocked; structure/restore uses the real module.
        const panel=w.renderKtmBackupReview(d.querySelector('main'),{
            download:async()=>'KTM_Backup_fixture.json',excel:()=>{},sync:t.getKtmSyncStatus,refreshSync:t.refreshKtmSyncStatus
        });
        panel.querySelector('[data-kbk-download]').click();
        await new Promise(resolve=>w.setTimeout(resolve,5));
        assert.match(panel.querySelector('[data-kbk-export]').textContent,/Download-Ordner prüfen/);
        const input=panel.querySelector('input[type=file]');
        Object.defineProperty(input,'files',{value:[{text:async()=>JSON.stringify(previous)}]});
        input.dispatchEvent(new w.Event('change'));
        for(let i=0;i<50&&input.disabled;i++)await new Promise(resolve=>w.setTimeout(resolve,5));
        assert.match(panel.querySelector('[data-kbk-check]').textContent,/Bestanden: 1 Datensätze/);
        assert.match(panel.querySelector('[data-kbk-counts]').textContent,/Projekte: 1/);

        let mode='blocked', cb;
        const remote = {};
        const requests=[];
        const client={
            from(table) {
                remote[table]??=[];
                return {
                    select:(query,opts)=> {
                        assert.equal(opts.count,'exact');
                        const rows=mode==='truncated'&&table==='materials'?[{id:'one-synthetic-remote',name:'remote sample'}]:remote[table];
                        const count=mode==='truncated'&&table==='materials'?10:rows.length;
                        return Promise.resolve({data:rows,count,error:null});
                    },
                    delete:()=>({eq:async()=>mode==='blocked'?{error:{message:'Offline-delete denied (synthetic)'}}:{error:null}}),
                    upsert:(row)=>({select:async()=>{
                        requests.push([table,{...row}]);
                        if(table==='invoices'){ assert.equal(Object.hasOwn(row,'ekOverride'),false); assert.equal(Object.hasOwn(row,'ek_override'),false); }
                        if(mode==='blocked'&&table==='projects')return {data:null,error:{message:'synthetic rejection'}};
                        if(mode==='unconfirmed'&&table==='projects')return {data:[],error:null};
                        if(mode==='partial'&&table==='projects'&&Object.hasOwn(row,'notes'))return {data:null,error:{message:"Could not find the 'notes' column"}};
                        const next=remote[table].filter(r=>(r.id??r.key)!==(row.id??row.key));
                        remote[table]=[...next,{...row}];
                        return {data:[{...row}],error:null};
                    }})
                };
            },
            channel:()=>({on:()=>({subscribe:fn=>{cb=fn;}})})
        };
        t.update(client);
        t.initRealtime();
        cb('SUBSCRIBED');
        assert.equal((await t.refreshKtmSyncStatus()).mode,'pending');
        assert.match(t.getKtmSyncStatus().detail,/1 Upload offen/);
        assert.match(t.getKtmSyncStatus().detail,/1 Löschung offen/);
        assert.equal((await t.initialFullSync()).mode,'error');
        cb('SUBSCRIBED');
        assert.equal(d.getElementById('syncStatus').dataset.state,'error');
        assert.equal((await t.db.get('projects','local-pending'))._synced,false);
        await t.handleRemoteChange({table:'projects',eventType:'UPDATE',new:{id:'local-pending',title:'Newer remote version',updated_at:'2026-01-05T00:00:00.000Z'}});
        await t.handleRemoteChange({table:'projects',eventType:'DELETE',old:{id:'local-pending'}});
        assert.equal((await t.db.get('projects','local-pending')).title,rootData.title);
        const requestWithoutSession=requests.find(r=>r[0]==='projects')[1];
        assert.equal(Object.hasOwn(requestWithoutSession,'tenant_id'),false);
        assert.equal(Object.hasOwn(requestWithoutSession,'_ktmSyncMissing'),false);
        assert.equal((await t.db.get('materials','hidden-material'))._synced,true);

        mode='unconfirmed';
        assert.equal((await t.initialFullSync()).mode,'error');
        assert.equal((await t.db.get('projects','local-pending'))._synced,false);
        mode='partial';
        await t.db.putLocalOnly('projects',{...rootData,notes:'should remain available locally'});
        const partial=await t.initialFullSync();
        assert.equal(partial.mode,'error');
        assert.match(partial.detail,/nur lokal gespeicherten Feldern/);
        assert.equal((await t.db.get('projects','local-pending')).notes,'should remain available locally');
        assert.equal((await t.db.get('projects','local-pending'))._ktmSyncMissing[0],'notes');
        mode='truncated';
        assert.equal((await t.initialFullSync()).mode,'error');
        assert.equal((await t.db.get('materials','hidden-material'))._synced,true);
        assert.equal((await t.db.get('projects','local-pending'))._ktmSyncMissing,undefined);
        remote.materials=[{id:'hidden-material',name:'Returned',updated_at:'2026-01-04T00:00:00.000Z'}];
        mode='normal';
        assert.equal((await t.initialFullSync()).mode,'synced');
        assert.match(panel.querySelector('[data-kbk-sync]').textContent,/Synchronisiert/);

        // Four legacy partial uploads: these EK amounts are intentionally local.
        const fixtures = [0, 330.42, 995.30, 30].map((ekOverride,i) => ({
            id:'local-ek-fixture-'+i, invoiceNumber:'TEST-'+i, totalGross:120, ekOverride,
            _synced:true, _ktmSyncMissing:['ekOverride'], updatedAt:'2026-01-03T00:00:00.000Z'
        }));
        for(const row of fixtures) await t.db.putLocalOnly('invoices',row);
        remote.invoices=fixtures.map(r=>({id:r.id, invoice_number:r.invoiceNumber, total_gross:r.totalGross,
            ek_override:999, updated_at:'2026-01-04T00:00:00.000Z'}));
        const firstReq=requests.length;
        const clean=await t.initialFullSync();
        assert.equal(clean.mode,'synced');
        assert.match(clean.detail,/Manuell erfasste Rechnungs-Einkaufspreise: nur auf diesem Gerät/);
        assert.equal(requests.slice(firstReq).filter(([table])=>table==='invoices').length,0);
        for(const row of fixtures) assert.equal((await t.db.get('invoices',row.id)).ekOverride,row.ekOverride);
        const first=fixtures[0].id;
        await t.handleRemoteChange({table:'invoices',eventType:'UPDATE',new:{id:first, ekOverride:9999,
            total_gross:120,updated_at:'2026-01-05T00:00:00.000Z'}});
        const editing=await t.db.get('invoices',first);
        assert.equal(editing.ekOverride,0);
        await t.db.putLocalOnly('invoices',{...editing,_synced:false,ekOverride:17,ek_override:649});
        assert.equal((await t.initialFullSync()).mode,'synced');
        assert.equal((await t.db.get('invoices',first)).ekOverride,17);
        assert.equal((await t.db.get('invoices',first))._ktmSyncMissing,undefined);
        const outbound=requests.find(([table,row])=>table==='invoices'&&row.id===first)[1];
        assert.equal(outbound.total_gross,120);
        const other=await t.db.get('invoices',fixtures[1].id);
        await t.db.putLocalOnly('invoices',{...other,_ktmSyncMissing:['ekOverride','another_required_field']});
        assert.equal((await t.refreshKtmSyncStatus()).mode,'error');
        await t.db.putLocalOnly('invoices',other);
        await t.refreshKtmSyncStatus();
        cb('CHANNEL_ERROR');
        assert.equal(t.getKtmSyncStatus().mode,'pending');
        online=false;
        assert.equal((await t.initialFullSync()).mode,'local');
        assert.match(t.getKtmSyncStatus().text,/Offline/);
        assert.equal((await w.indexedDB.databases()).length,1);
        t.db.db.close();
        console.log('OK: Kohärenter Backup-Snapshot, temporäres Restore mit Prüfvergleich und Cleanup, UI-Dateiprobe, lokale Warteschlange, abgelehnte/teilweise Uploads, unvollständiger Pull, bestätigter Sync, kein Live-Zugriff.');
    } finally {dom.window.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
