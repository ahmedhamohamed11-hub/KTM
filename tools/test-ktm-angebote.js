/* Regressionstest: lokale App-UI, ohne Konto, Netzwerk oder Produktivdaten.
   Aufruf: node tools/test-ktm-angebote.js */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { JSDOM, VirtualConsole } = require('jsdom');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root,f), 'utf8');
const errors = [];
const consoleProxy = new VirtualConsole();
consoleProxy.on('jsdomError', e => errors.push(e));
consoleProxy.on('error', (...e) => errors.push(e.at(-1)));
const dom = new JSDOM(read('index.html'), {
    url: 'https://ktm-test.invalid/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: consoleProxy
});
const w = dom.window;
const $ = s => w.document.querySelector(s);
const pause = ms => new Promise(resolve => setTimeout(resolve,ms));
async function waitFor(sel) {
    for(let i=0; i<60; i++) { const el = $(sel); if(el) return el; await pause(15); }
    throw new Error('Nicht gefunden: ' + sel + '\n' + errors.map(String).join('\n'));
}
async function run() {
    // Bootstrap app with a fake DB, not the authentication/deployment scripts.
    const sources = ['01-core-db-sync','02-ui-helpers','22-produktbilder','03-pages','04-projekt-technik','05-plan-editor',
        '06-lernen-rechnungen','09-katalog-import','08-anlagen-wartung','07-extensions-init','13-angebot-bearbeiten'];
    const script = w.document.createElement('script');
    script.textContent = sources.map(f => read('js/'+f+'.js')).join('\n') + `
        Object.assign(app, ktmV2Extensions);
        window.test = { app, db, calcMultiCompute, calcCompute, CALC_STATE, matNetto, matBrutto, materialPhotoInfo, toSnake };
    `;
    w.document.body.append(script);
    const {app,db,calcMultiCompute,calcCompute,CALC_STATE,matNetto,matBrutto} = w.test;
    for (const empty of ['', '  ', null]) assert.equal(w.test.toSnake({agreedPrice:empty}).agreed_price,null);
    assert.equal(w.test.toSnake({agreed_price:''}).agreed_price,null);
    assert.equal(w.test.toSnake({agreedPrice:0}).agreed_price,0);
    assert.equal(w.test.toSnake({agreedPrice:215.50,notes:''}).agreed_price,215.50);
    assert.equal(w.test.toSnake({notes:''}).notes,'');
    const clone = x => x == null ? x : structuredClone(x);
    const fixture = {
        projects: [{id:1,title:'Quattro Testprojekt',customerId:2}],
        customers: [{id:2,firstName:'Test',lastName:'Kunde'}],
        offers: [{id:3,offerNumber:'A-TEST',projectId:1,customerId:2,positions:[
            {name:'Altposition',quantity:1,unit:'Stk',price:120,priceIncludesVat:true,category:'Klimageräte'}
        ]}],
        materials: [
            {id:11,manufacturer:'LG',name:'LG Test-IG',articleNumber:'L-IG',size:'1,5 kW kW',sellingPrice:100,bauart:'Innengerät Multi-Split'},
            {id:12,manufacturer:'Daikin',name:'Perfera CTXM15A',articleNumber:'CTXM15A',size:'1.5',sellingPrice:636,bauart:'Innengerät Multi-Split'},
            {id:13,manufacturer:'Daikin',name:'Daikin CTXM15A',articleNumber:'CTXM15A',size:'1,5 kW',sellingPrice:763.2,bauart:'Innengerät Multi-Split'},
            {id:14,manufacturer:'Hisense',name:'Hisense 4AMW-81',size:'8',sellingPrice:100,bauart:'Außengerät Multi-Split'},
            {id:15,manufacturer:'LG',name:'LG MU4R27.U42',size:'7.9',sellingPrice:800,bauart:'Außengerät Multi-Split'},
            {id:16,manufacturer:'LG',name:'LG Kit IG',size:'2.5',sellingPrice:240,priceIncludesVat:true,bauart:'Innengerät Single-Split',series:'Test'},
            {id:17,manufacturer:'LG',name:'LG Kit AG',size:'2.5',sellingPrice:600,priceIncludesVat:true,bauart:'Außengerät Single-Split',series:'Test'},
            {id:20,manufacturer:'LG',name:'LG EZ09CYN.CSJ1',articleNumber:'EZ09CYN.CSJ1',size:'2,5',sellingPrice:523.2,priceIncludesVat:true,bauart:'Innengerät Single-Split'},
            {id:21,manufacturer:'LG',name:'LG EZ18CYN.CSK1',articleNumber:'EZ18CYN.CSK1',size:'5,0',sellingPrice:706.8,bauart:'Innengerät Single-Split'},
            {id:22,name:'Kommunikationskabel',category:'Elektroinstallation',unit:'Rolle',bundleLength:10,sellingPrice:120,priceIncludesVat:true}
        ], settings: []
    };
    const writes = [];
    db.getAll = async store => clone(fixture[store] || []);
    db.getByIndex = async (store,key,id) => clone((fixture[store] || []).filter(r => String(r[key]) === String(id)));
    db.get = async (store,id) => clone((fixture[store] || []).find(x=>String(x.id)===String(id)));
    db.getProjectWithDetails = async id => ({...await db.get('projects',id),rooms:[]});
    db.put = async (store,value) => {const rows=(fixture[store] ||= []); const i=rows.findIndex(x=>String(x.id)===String(value.id));
        if(i<0)rows.push(clone(value)); else rows[i]=clone(value);writes.push({store,value:clone(value)});};
    db.add = async (store,value) => {const id=100+writes.length;await db.put(store,{...value,id});return id;};
    db.delete = async (...args) => { throw new Error('Unerwartetes Löschen: '+args.join(' ')); };

    // Angebot und Projekt sind separate, echte anklickbare Ziele.
    app.navigate('offers');
    await waitFor('#offSearch');
    const projectBtn = await waitFor('button[title="Projekt öffnen"]');
    projectBtn.click();
    assert.equal(app.currentPage,'projects');
    assert.equal(app.currentProjectId,1);
    const linkedOffer = await waitFor('[aria-label="Projektangebote"] button');
    assert.match(linkedOffer.textContent,/A-TEST/);
    linkedOffer.click();
    (await waitFor('#aeOpenProject')).click();
    assert.equal(app.currentPage,'projects');
    await waitFor('[aria-label="Projektangebote"] button');
    $('[aria-label="Projektangebote"] button').click();
    await waitFor('#aeOpenProject');
    $('#aeNotes').value = 'Test-Entwurf';
    $('#aeOpenProject').click();
    (await waitFor('.confirm-no')).click();
    assert.equal($('#aeNotes').value,'Test-Entwurf');
    $('#aeOpenProject').click();
    (await waitFor('.confirm-yes')).click();
    await pause(30);
    assert.equal($('#aeInhalt'),null);
    assert.equal(writes.length,0);

    // Reproduziert Quattro: billigeres Hisense AG darf kein LG-Set ergänzen.
    Object.assign(CALC_STATE,{calcMode:'direct',directUnits:4,directBrand:'',directRooms:[]});
    assert.equal((await calcMultiCompute()).ag,null,'keine Geräte ohne Leistungseingabe');
    const chosenRooms = () => Array.from({length:4},()=>({kw:'1,5 kW',len:5,devId:11}));
    CALC_STATE.directRooms=chosenRooms();
    let M=await calcMultiCompute();
    assert.equal(M.ag.manufacturer,'LG');
    assert.deepEqual(Array.from(M.availKw),['1.5']);
    assert.equal(M.rows[0].optionen.length,2);
    assert.equal(M.rows[0].optionen.find(o=>o.manufacturer==='Daikin').id,12);
    app.navigate('calc');
    await waitFor('#calcMultiOutdoor');
    assert.doesNotMatch($('.mu-list').textContent,/kW kW/);
    CALC_STATE.directRooms=chosenRooms();
    CALC_STATE.directRooms[0].devId=12;
    assert.equal((await calcMultiCompute()).ag,null,'gemischte Innengeräte');
    CALC_STATE.directRooms=chosenRooms();
    fixture.materials.splice(fixture.materials.findIndex(m=>m.id===15),1);
    assert.equal((await calcMultiCompute()).ag,null,'niemals Fremdmarke als Ausweichgerät');
    fixture.materials.push({id:15,manufacturer:'LG',name:'LG MU4R27.U42',size:'7.9',sellingPrice:800,bauart:'Außengerät Multi-Split'});

    // Vorschau produziert keine neuen Artikel. Übernahme fordert Herstellerdaten.
    const preview=app.calcMultiToOffer();
    await waitFor('#slCompatibility');
    assert.equal(writes.length,0);
    assert.match($('.sl-list').textContent,/kein bestätigter Katalogartikel/);
    $('.modal-overlay .save-btn').click();
    await pause(25);
    assert.ok($('#slCompatibility'));
    $('.modal-overlay .cancel-btn').click();
    await preview;
    assert.equal(writes.length,0);

    Object.assign(CALC_STATE,{calcMode:'kuehlast',brand:'LG',rooms:[{area:32,windows:2,dir:'sued',shade:'normal',persons:2}]});
    const result=await calcCompute();
    assert.equal(result.outdoor.manufacturer,'LG');
    assert.equal(result.geraeteSum,700,'240/1.2 + 600/1.2');
    assert.equal(matNetto({sellingPrice:120,priceIncludesVat:true}),100);
    assert.equal(matBrutto({sellingPrice:120,priceIncludesVat:true}),120);

    // Preisvorschau: Preis je Meter inkl. USt. -> Preis pro Rolle netto.
    const saving=app.openStuecklisteVorschau([{name:'Kommunikationskabel',price:12,quantity:8,unit:'m',
        materialId:22,category:'Elektroinstallation',priceIncludesVat:true,discount:0}],{});
    await waitFor('#slRemember');
    assert.equal($('#slRemember').checked,false);
    $('[data-price="0"]').value='24';
    $('#slRemember').checked=true;
    $('.modal-overlay .save-btn').click();
    const saved=await saving;
    assert.equal(saved.positions[0].price,24);
    assert.equal(fixture.materials.find(m=>m.id===22).sellingPrice,200);
    assert.equal(fixture.materials.find(m=>m.id===22).priceIncludesVat,false);

    app.navigate('katalogpreisCheck');
    await waitFor('.dup-actions button');
    assert.ok(w.__preisCheckTreffer.some(t=>t.m.id===21 && t.soll===589));
    assert.ok(!w.__preisCheckTreffer.some(t=>t.m.id===20),'korrekter Bruttopreis soll nicht als falscher Nettopreis erscheinen');
    const before = JSON.stringify(fixture.offers);
    await app.fixMaterialPriceFromCatalog(w.__preisCheckTreffer.findIndex(t=>t.m.id===21));
    assert.equal(fixture.materials.find(m=>m.id===21).sellingPrice,589);
    assert.equal(JSON.stringify(fixture.offers),before,'alte Angebote unverändert');
    // Einheitlicher Materialstamm: auch Artikel ohne Marke lassen sich finden.
    fixture.materials.push(
        {id:24,name:'Kabelkanal 80x60',articleNumber:'STD-7721',category:'Kabelkanäle',unit:'Stk',sellingPrice:8.33,purchasePrice:5},
        {id:25,name:'Kabelkanalbogen 80x60',category:'Kabelkanäle',unit:'Stk',sellingPrice:5},
        {id:26,name:'Kabelkanal 80x60, 2 m',size:'80x60',category:'Kabelkanäle',unit:'Stange',bundleLength:2,sellingPrice:20,purchasePrice:10},
        {id:27,name:'Daikin CTXM15A',manufacturer:'Daikin',category:'Klimageräte',size:'1,5 kW',unit:'Stk',sellingPrice:636,bauart:'Innengerät Multi-Split'},
        {id:28,name:'Perfera CTXM15A',manufacturer:'Daikin',category:'Klimageräte',size:'1.5',unit:'Stk',articleNumber:'CTXM15A',sellingPrice:636,purchasePrice:435.02,bauart:'Innengerät Multi-Split'},
        {id:29,name:'Nicht bepreist',category:'Kabelkanäle',unit:'Stk',sellingPrice:0}
    );
    // The test fixture previously used distinct CTXM rows for the calculator
    // scenario; only the equivalent price pair is needed here.
    fixture.materials=fixture.materials.filter(m=>m.id!==12&&m.id!==13);
    const changedBefore=writes.length;
    app.navigate('projects',1);
    await waitFor('#projectDetail');
    await app.openProjectMaterialModal(null,1);
    function projectSearch(q) { $('#pmSearch').value = q; $('#pmSearch').dispatchEvent(new w.Event('input')); }
    projectSearch('CTXM15A');
    assert.equal(w.document.querySelectorAll('#pmStepPicker [data-model]').length,1);
    assert.ok($('#pmStepPicker [data-model="28"]'));
    const photos = w.test.materialPhotoInfo;
    assert.equal(photos(fixture.materials.find(m=>m.id===27)).length,0);
    assert.equal(photos({manufacturer:'LG',articleNumber:'AA09SP.NS1',image:'https://example.invalid/eigen.jpg'})[0][0], 'https://example.invalid/eigen.jpg');
    projectSearch('80x60');
    assert.ok($('#pmStepPicker [data-model="24"]'),'Artikel ohne Hersteller ist auswählbar');
    $('#pmStepPicker [data-model="26"]').click();
    assert.deepEqual(Array.from($('#pmUnit').options,x=>x.value),['Stange','m']);
    assert.equal(Number($('#pmPrice').value),24);
    $('#pmUnit').value='m'; $('#pmUnit').dispatchEvent(new w.Event('change'));
    assert.equal(Number($('#pmPrice').value),12);
    $('#pmPrice').value='13';
    $('.modal-overlay .save-btn').click();
    await pause(80);
    assert.equal(writes.length,changedBefore+1,'nur Projekt schreiben');
    assert.equal(writes.at(-1).store,'projectMaterials');
    assert.equal(writes.at(-1).value.materialId,26);
    assert.equal(writes.at(-1).value.price,13);
    assert.equal(fixture.materials.find(m=>m.id===26).sellingPrice,20);
    const newPos=writes.at(-1).value.id;
    await app.updateProjectMaterial(newPos,'price','14');
    assert.equal(writes.at(-1).store,'projectMaterials');
    assert.equal(fixture.materials.find(m=>m.id===26).purchasePrice,10);
    await app.openProjectMaterialModal(null,1);
    projectSearch('Nicht bepreist');
    $('#pmStepPicker [data-model="29"]').click();
    assert.equal($('#pmPrice').value,'');
    const beforeMissing=writes.length;
    $('.modal-overlay .save-btn').click();
    await pause(25);
    assert.equal(writes.length,beforeMissing,'nicht ohne Preis übernehmen');
    $('.modal-overlay .cancel-btn').click();

    // Keine Ersatzartikel und keine willkürliche Einheitenumrechnung.
    assert.equal(await app._ensureCatalogMaterial('Kabelkanal','','Kabelkanäle','m'),null);
    assert.equal((await app._ensureCatalogMaterial('Kabelkanal','80x60','Kabelkanäle','m')).id,26);
    assert.equal(await app._ensureCatalogMaterial('Kabelkanal','60x40','Kabelkanäle','m'),null);
    const issues=[];
    await app._applyRoomAutoMaterials(1,99,'Test', {pipeLength:4,cableDuct:4,devManufacturer:'LG',devModel:'unbekannt'},new Set(),issues);
    assert.ok(issues.some(s=>s.includes('Kabelkanal')) && issues.some(s=>s.includes('Innengerät LG')));
    assert.equal(writes.length,beforeMissing,'Vorschläge ohne Treffer erzeugen keine Platzhalter');
    await app.openRoomModal(1);
    const rs=await waitFor('#roomCatalogSearch');
    rs.value='80x60'; rs.dispatchEvent(new w.Event('input'));
    $('#pmAddRow').click();
    const roomMaterials=Array.from($('.pmr-mat').options);
    assert.ok(roomMaterials.some(o=>o.value==='24'));
    assert.ok(!roomMaterials.some(o=>o.value==='28'));
    $('.pmr-mat').value='26'; $('.pmr-mat').dispatchEvent(new w.Event('change'));
    assert.deepEqual(Array.from($('.pmr-unit').options,o=>o.value),['Stange','m']);
    $('.modal-overlay .cancel-btn').click();
    await app.openMaterialDetail(28);
    assert.equal($('.ktm-photo-credits a'),null);
    assert.equal(writes.length,beforeMissing,'Bilder ändern keine Katalog- oder Projektdaten');
    assert.deepEqual(errors.map(String),[]);
    console.log('OK: Angebot/Projekt, Entwurf verlassen, Quattro, Stückliste, Netto/Brutto, Katalogabgleich und Projektmaterial.');
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>w.close());
