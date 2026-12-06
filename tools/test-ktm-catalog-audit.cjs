const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname,'..','js',f),'utf8');
const sandbox = {getSetting:async()=>'',contentArea:{}, console, idJS: JSON.stringify, escapeHtml: String, formatCurrency:n=>Number(n).toFixed(2)};
sandbox.window=sandbox;
vm.createContext(sandbox);
for (const f of ['24-ktm-prices.js','33-ktm-catalog-areas.js','41-ktm-material-catalog.js','39-ktm-catalog-audit.js','09-katalog-import.js','06-lernen-rechnungen.js'])
    vm.runInContext(read(f),sandbox);
const {duplicateGroups,priceReference,differingListPrices,net,cents} = sandbox.ktmCatalogAudit;
const sharedCatalogue=sandbox.ktmMaterialCatalog.parse('');
const retired={id:'old',sellingPrice:0,customData:{ktmCatalogInactive:{kind:'verified-duplicate',canonicalId:'keep'}}};
assert.equal(sharedCatalogue.isActive(retired),false);
assert.equal(sharedCatalogue.isSelectable(retired),false);
assert.equal(sharedCatalogue.isSelectable({...retired,sellingPrice:1}),true);
assert.equal(sharedCatalogue.isActive({...retired,customData:{ktmCatalogInactive:{kind:'unrecognized'}}}),true);

const material = (id, name, articleNumber, sellingPrice, other = {}) =>
    ({id,name,articleNumber,sellingPrice,manufacturer:'Daikin',category:'Klimageräte',unit:'Stk',...other});
const rx = material('1','RXM25A9','RXM25A9',1242.18);
const rxSet = material('2','Perfera Truhengerät Set 2,4 kW (FVXM25B + RXM25A9)','FVXM25B+RXM25A9',2349.43);
const his = material('3','HB25XU0AG','HB25XU0AG',350.2,{manufacturer:'Hisense'});
const hisSet = material('4','Uni Pure Set 2,6 kW (HB25XU0AG + AS25XU0EW)','HB25XU0AG+AS25XU0EW',1143.3,{manufacturer:'Hisense'});
const copy = material('5','Daikin RXM25A9','',1242.18);
const wrong = material('6','Daikin RXM25A9','',1206);
const compatible = [rx,rxSet,his,hisSet,copy,
    material('a','RXM25A9','RXM25A9',1242.18,{manufacturer:'Other'}),
    material('b','RXM25A9','RXM25A9',1242.18,{unit:'Set'}),
    material('c','RXM25A9','RXM25A9',1242.18,{supplier:'Schiessl'}),
    material('d','RXM25A9-AB','RXM25A9-AB',1242.18)];
assert.equal(duplicateGroups(compatible).length,1);
assert.deepEqual(Array.from(duplicateGroups(compatible)[0],r=>r.id),['1','5']);
assert.equal(differingListPrices([rx,copy]),false);
assert.equal(differingListPrices([rx,wrong]),true);
const eco = {manufacturer:'Modine / ECO / Luvata',category:'Zubehör'};
const ecoMic = material('eco1','ECO MIC 101ED 0,88 kW, elektrische Abtauung','Kategorie-Empfehlung',677.86,eco);
const ecoGce = material('eco2','ECO GCE252E8ED Verdampfer 2,45 kW dT 8 R404 mit Abtauung','Kategorie-Empfehlung',1112.15,eco);
const samsung = {manufacturer:'Samsung',category:'Steuerung & Regelung'};
const sm1 = material('sm1','MIM-A00N Interface Kabelfernbedienung','MIM-A00N',77,samsung);
const sm2 = material('sm2','Samsung MIM-A00N','',77,samsung);
assert.equal(duplicateGroups([ecoMic,ecoGce]).length,0);
assert.deepEqual(Array.from(duplicateGroups([ecoMic,ecoGce,sm1,sm2])[0],r=>r.id),['sm1','sm2']);
assert.equal(priceReference([ecoMic])(ecoGce),null);
const find = priceReference(sandbox.KTM_KATALOG);
const examples = [['Perfera FVXM35B','FVXM35B',1275.14],['2MXM40A9 (2 IE)','2MXM40A9',1919.92],['Comfora FTXP71N','FTXP71N',1116.52]]
    .map(([n,k,p],i)=>material('e'+i,n,k,p));
for(const m of [...examples,rx,rxSet,his,hisSet]) assert.equal(find(m).expected,m.sellingPrice,m.name);
assert.equal(find(material('u','RXM25A9','RXM25A9-OTHER',1206)),null);
assert.equal(find({...rx,manufacturer:'LG'}),null);
assert.equal(find({...rx,unit:'m'}),null);
assert.equal(find({...rx,supplier:'Schiessl'}),null);
assert.equal(find({...rx,articleNumber:'',name:'Kit RXM25A9'}),null);
assert.equal(find(material('l','LG MU2R17.U13','MU2R17.U13',2152.7,{manufacturer:'LG'})).expected,2152.7);
assert.equal(cents(net({...rx,priceIncludesVat:true,sellingPrice:1490.62})),124218);
const wait = () => new Promise(resolve=>setImmediate(resolve));
(async()=>{
    sandbox.db={getAll:async()=>[...compatible,ecoMic,ecoGce]};
    sandbox.renderKatalogDuplikate();
    await wait();
    assert.match(sandbox.contentArea.innerHTML,/1 Gruppe gefunden/);
    assert.doesNotMatch(sandbox.contentArea.innerHTML,/FVXM25B\+RXM25A9|HB25XU0AG|Kategorie-Empfehlung|ECO MIC|ECO GCE/);
    const copper={manufacturer:'Daikin',category:'Kupfer & Rohrsysteme',unit:'m'};
    const daikinCopper=material('co1','Kupferrohr isoliert 3/8"','109 546',10.75,copper);
    const daikinCopy=material('co2','Kupferrohr isoliert 3/8" (Kopie)','109546',8.86,copper);
    const seal={manufacturer:'',supplier:'Technocold',category:'Werkzeug/Kälte- und Klimatechnik'};
    const seals=[material('d1','Ersatzdichtung','510 1124',2.50,seal),
        material('d2','Ersatzdichtung','653 9004',.68,seal)];
    assert.equal(duplicateGroups(seals).length,0);
    const compareGroup=sandbox.ktmCatalogAudit.duplicatePriceReview(sandbox.KTM_KATALOG);
    assert.equal(compareGroup([daikinCopper,daikinCopy]).kind,'inquiry');
    assert.equal(compareGroup(seals).kind,'unverified');
    const smCorrect={...sm1,sellingPrice:79.31};
    assert.equal(compareGroup([smCorrect,sm2]).reference.expected,79.31);
    assert.deepEqual(Array.from(compareGroup([smCorrect,sm2]).matches,m=>m.id),['sm1']);
    sandbox.db={getAll:async()=>[daikinCopper,daikinCopy,smCorrect,sm2,...seals]};
    sandbox.renderKatalogDuplikate();
    await wait();
    assert.match(sandbox.contentArea.innerHTML,/Katalogpreis auf Anfrage/);
    assert.match(sandbox.contentArea.innerHTML,/Katalogpreis 79\.31 netto/);
    assert.match(sandbox.contentArea.innerHTML,/Entspricht dem Katalog/);
    assert.match(sandbox.contentArea.innerHTML,/Weicht vom Katalog ab/);
    assert.doesNotMatch(sandbox.contentArea.innerHTML,/510 1124|653 9004|mergeCatalogDuplicates/);
    const rxEmpty={...copy,sellingPrice:0};
    const hisEmpty=material('he','HB50BP0AG','HB50BP0AG',0,{manufacturer:'Hisense'});
    const hisPriced=material('hp','Hisense HB50BP0AG','',391.40,{manufacturer:'Hisense'});
    const ta=sandbox.ktmCatalogAudit.coveredDuplicatePrices;
    assert.equal(ta([rx,rxEmpty,rxSet,hisEmpty,hisPriced],sandbox.KTM_KATALOG).size,2);
    assert.equal(ta([rx,wrong,rxEmpty],sandbox.KTM_KATALOG).size,0);
    assert.equal(ta([rxSet,rxEmpty],sandbox.KTM_KATALOG).size,0);
    assert.equal(ta([rx,{...rxEmpty,unit:'m'}],sandbox.KTM_KATALOG).size,0);
    assert.equal(ta([rx,{...rxEmpty,notes:'Preis auf Anfrage'}],sandbox.KTM_KATALOG).size,0);
    sandbox.db={getAll:async()=>[rx,rxEmpty,rxSet,hisEmpty,hisPriced,
        {...examples[0],sellingPrice:null}]};
    sandbox.renderKatalogpreisCheck();
    await wait();
    assert.match(sandbox.contentArea.innerHTML,/2 preislose Kopie/);
    assert.match(sandbox.contentArea.innerHTML,/Listenpreis fehlt, Katalogreferenz vorhanden \(1\)/);
    assert.match(sandbox.contentArea.innerHTML,/Perfera FVXM35B/);
    assert.doesNotMatch(sandbox.contentArea.innerHTML,/Daikin RXM25A9|HB50BP0AG/);
    sandbox.db={getAll:async()=>[rx,rxEmpty,rxSet,hisEmpty,hisPriced]};
    sandbox.renderKatalogDuplikate();
    await wait();
    assert.match(sandbox.contentArea.innerHTML,/Preis beim anderen Eintrag vorhanden/);
    assert.doesNotMatch(sandbox.contentArea.innerHTML,/Weicht vom Katalog ab|mergeCatalogDuplicates/);
    sandbox.db={getAll:async()=>[...examples,rxSet,hisSet]};
    sandbox.renderKatalogpreisCheck();
    await wait();
    assert.match(sandbox.contentArea.innerHTML,/Keine Abweichungen gefunden/);
    sandbox.db={getAll:async()=>[{...examples[0],sellingPrice:1238}]};
    sandbox.renderKatalogpreisCheck();
    await wait();
    assert.match(sandbox.contentArea.innerHTML,/Referenz netto inkl\. 3 %/);
    assert.match(sandbox.contentArea.innerHTML,/1275.14/);
    const areaField={value:'klima',addEventListener:(_,run)=>areaField.change=run};
    const supplierField={value:'',addEventListener:(_,run)=>supplierField.change=run};
    const rendered={innerHTML:''};
    Object.assign(sandbox,{
        getDealerDiscounts:async()=>({'Lieferant:Technocold':50}),
        isLaborPos:()=>false,
        ekInfo:(m,d)=>{
            const price=sandbox.ktmCatalogPrice(m,d);
            return price.ekNet==null ? {quelle:'keiner'} : {quelle:'kalk',ekNetto:price.ekNet,rabatt:price.dealerDiscountPercent};
        },
    });
    sandbox.contentArea.querySelector=id=>({'#pkArea':areaField,'#pkSupplier':supplierField,'#pkResults':rendered})[id];
    sandbox.db={getAll:async()=>[
        {...rx,priceIncludesVat:true,sellingPrice:1490.62},
        material('valve','Danfoss Expansionsventil TES2','',198),
        material('coil','Spule für Magnetventil','',76),
        material('ctrl','PEGO Kühlstellenregler','',100),
        material('pack','Tecumseh Silensys','',1000),
        material('tc','Kondensatpumpe DT20','155 0005',194,{manufacturer:'Siccom',supplier:'Technocold',category:'Kondensat/Kondensatpumpen'})
    ]};
    sandbox.renderPreiskontrolle();
    await wait();
    assert.match(sandbox.contentArea.innerHTML,/1242\.18/);
    assert.match(sandbox.contentArea.innerHTML,/Lieferantenrabatt Technocold 50 %/);
    assert.doesNotMatch(sandbox.contentArea.innerHTML,/TES2|Magnetventil|PEGO|Silensys/);
    areaField.value='kaelte';
    areaField.change();
    assert.match(rendered.innerHTML,/TES2/);
    assert.match(rendered.innerHTML,/Silensys/);
    supplierField.value='technocold';
    supplierField.change();
    assert.match(rendered.innerHTML,/keine Artikelpreise/);
    console.log('Katalogansichten: Dubletten, +3 %, Nettoausweis und Lieferantenrabatt geprüft.');
})().catch(e=>{console.error(e);process.exitCode=1;});
