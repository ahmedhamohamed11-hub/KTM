/* node tools/test-ktm-price-review.js — local synthetic fixtures only. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { ktmBuildPriceReview, ktmDuctNeed, ktmDuctPricePreview } = require('../js/28-ktm-price-review.js');
const rods = {id:'r',name:'Kabelkanal <Ecke>',articleNumber:'SYN-20',manufacturer:'Testmarke',supplier:'Testhandel',
    size:'80 × 60',unit:'Stange',bundleLength:2,category:'Kabelkanäle',sellingPrice:20};
const legacySame = { ...rods,id:'r2',sellingPrice:24,priceIncludesVat:true };
const changed = { ...rods,id:'r3',sellingPrice:22 };
const meterVariant = { ...rods,id:'m',unit:'m',bundleLength:null,sellingPrice:10 };
const withoutBundle = { ...rods,id:'b',articleNumber:'SYN-B',bundleLength:'',sellingPrice:25 };
const missing = { ...rods,id:'x',articleNumber:'SYN-X',name:'Kabelkanal Preis offen',sellingPrice:0 };
const distinctSupplier = { ...rods,id:'s',supplier:'Anders',sellingPrice:31 };
const distinctSize = { ...rods,id:'n',size:'60 × 40',sellingPrice:14 };
const complexBasis = { ...rods,id:'p',articleNumber:'SYN-P',priceBasis:100 };
const noEk = {id:'q',name:'Adler Ventil',articleNumber:'SYN-100',category:'Zubehör',unit:'Stk',sellingPrice:50};
const recorded = {...noEk,id:'z',name:'Ventil mit hinterlegtem EK',articleNumber:'SYN-101',purchasePrice:20};
const note = {id:'i',name:'Importhinweis: keine Ware',category:'Zubehör',sellingPrice:0};
const fixture = [rods,legacySame,changed,meterVariant,withoutBundle,missing,distinctSupplier,distinctSize,complexBasis,noEk,recorded,note];
const discounts = {'Testhandel|Testmarke':5,Testmarke:4};

const audit=ktmBuildPriceReview(fixture,discounts);
assert.equal(audit.total,11);
assert.equal(audit.excluded,1);
assert.deepEqual(audit.counts,{missingList:1,conflict:1,basisConflict:2,packLength:1,priceBasis:1,missingEk:1});
assert.ok(!audit.entries.some(row=>row.variants.some(v=>v.m===distinctSupplier||v.m===distinctSize||v.m===recorded)));
assert.equal(ktmBuildPriceReview([rods,legacySame],discounts).affectedGroups,0);
assert.deepEqual(ktmDuctNeed(5,2),{needM:5,rodM:2,rods:3,purchaseM:6,remainderM:1});
assert.deepEqual(ktmDuctNeed('0,3','0,1'),{needM:0.3,rodM:0.1,rods:3,purchaseM:0.3,remainderM:0});
assert.deepEqual(ktmDuctNeed('6,000','2,000'),{needM:6,rodM:2,rods:3,purchaseM:6,remainderM:0});
for(const invalid of ['',null,false,'NaN','Infinity',-1,0,'0,0001','5m','5,2.1',1e18]) {
    assert.equal(ktmDuctNeed(invalid,2),null);
    assert.equal(ktmDuctNeed(5,invalid),null);
}
const plan=ktmDuctNeed(5,2);
assert.deepEqual(ktmDuctPricePreview(plan,rods,discounts),{projectListNet:50,purchaseEkNet:57,purchaseEkGross:68.4,ekRecorded:false});
assert.deepEqual(ktmDuctPricePreview(plan,{...rods,sellingPrice:0,purchasePrice:17},discounts),
    {projectListNet:null,purchaseEkNet:51,purchaseEkGross:61.2,ekRecorded:true});
assert.equal(ktmDuctPricePreview(plan,meterVariant,discounts),null);
assert.equal(ktmDuctPricePreview(plan,complexBasis,discounts),null);
assert.equal(ktmDuctPricePreview(plan,rods,discounts,true),null);
assert.equal(ktmDuctPricePreview(ktmDuctNeed(5,3),rods,discounts),null);

async function domTest(){
    const dom=new JSDOM('<main id="contentArea"></main><div id="modalContainer"></div>',{runScripts:'outside-only'});
    const w=dom.window,d=w.document;
    try {
        const original=JSON.stringify(fixture);
        let reads=0;
        w.db={getAll:async table=>{assert.equal(table,'materials');reads++;return fixture;}};
        w.getDealerDiscounts=async()=>discounts;
        w.showModal=(title,body)=>{
            assert.equal(title,'Preisprüfung &amp; Materialbedarf');
            const wrap=d.createElement('section');
            wrap.innerHTML=body+'<button class="cancel-btn">Abbrechen</button>';
            d.querySelector('#modalContainer').append(wrap);
            return wrap;
        };
        for (const f of ['24-ktm-prices.js','28-ktm-price-review.js']) {
            w.eval(fs.readFileSync(path.join(__dirname,'..','js',f),'utf8'));
        }
        await w.openKtmPriceReview();
        assert.equal(reads,1);
        assert.equal(d.querySelector('.cancel-btn').textContent,'Schließen');
        assert.equal(d.querySelectorAll('.ktm-price-review .km-card').length,6);
        assert.match(d.querySelector('.ktm-price-review').textContent,/Keine Live-Lieferantenabfrage/);
        assert.ok(!d.querySelector('ecke'));
        const control=(name)=>[...d.querySelectorAll('label')].find(l=>l.firstChild?.textContent===name).lastElementChild;
        const change=(e,value,event='input')=>{e.value=value;e.dispatchEvent(new w.Event(event));};
        change(control('Prüfhinweis'),'missingList');
        assert.equal(d.querySelectorAll('.ktm-price-review .km-card').length,1);
        assert.match(d.querySelector('.km-card').textContent,/Preis offen/);
        change(control('Prüfhinweis'),'conflict');
        assert.equal(d.querySelectorAll('.ktm-price-review .km-card').length,1);
        change(control('Suchen'),'syn-20 80x60');
        assert.equal(d.querySelectorAll('.ktm-price-review .km-card').length,1);
        change(control('Suchen'),'unbekannt');
        assert.equal(d.querySelectorAll('.ktm-price-review .km-card').length,0);
        const need=control('Bedarf fürs Projekt (m)'), stock=control('Verifizierte Länge pro Stange (m)');
        change(need,'5,0');change(stock,'2');
        const panel=d.querySelector('.ktm-price-review-duct');
        assert.match(panel.textContent,/Projektbedarf5 m/);
        assert.match(panel.textContent,/3 × 2 m = 6 m/);
        assert.match(panel.textContent,/Überschuss vor Verschnitt1 m/);
        change(control('Kabelkanal aus dem Materialstamm (optional)'),'r','change');
        assert.match(panel.textContent,/Keine Preisvorschau/);
        // from the isolated standard calculator entry point (no DB access).
        w.renderKtmDuctNeedPanel(d.querySelector('main'),{materials:[rods],discounts,selectedId:'r',need:5});
        assert.match(d.querySelector('main').textContent,/68,40/);
        const optimal={...meterVariant,name:'Optimal Kanal 80×60',articleNumber:'410 0200',sellingPrice:10.70};
        w.renderKtmDuctNeedPanel(d.querySelector('main'),{materials:[{...optimal,id:'dupe'},optimal,rods],discounts,selectedId:'m',need:5});
        const fast=d.querySelector('.ktm-price-review-duct');
        const ductSelector=control('Kabelkanal aus dem Materialstamm (optional)');
        const fastStock=control('Verifizierte Länge pro Stange (m)');
        assert.equal(ductSelector.value,'m');
        assert.equal(ductSelector.options.length,3);
        assert.equal(fastStock.value,'');
        assert.match(fast.textContent,/410 0200/);
        assert.match(fast.textContent,/53,50/);
        assert.doesNotMatch(fast.textContent,/3 × 2 m|EK netto für ganze Stangen/);
        change(fastStock,'2');
        assert.match(fast.textContent,/3 × 2 m = 6 m/);
        assert.match(fast.textContent,/53,50/);
        change(ductSelector,'r','change');
        assert.equal(fastStock.value,'2');
        change(ductSelector,'m','change');
        assert.equal(fastStock.value,'');
        assert.equal(reads,1);
        assert.equal(JSON.stringify(fixture),original);
    } finally {w.close();}
}
domTest().then(()=>console.log('OK: 6 Prüftypen, Preisnormalisierung, Gerätemenü/Modal, Filter, Bedarfmasse und Stangeneinkauf separat; kein Schreibzugriff.'))
    .catch(e=>{console.error(e);process.exitCode=1;});
