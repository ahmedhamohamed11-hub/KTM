const assert=require('node:assert/strict');
require('../js/24-ktm-prices.js');
const {compare}=require('../js/42-ktm-dealer-price-compare.js');
const m={id:1,name:'Toshiba Gerät',manufacturer:'Toshiba',articleNumber:'RAS-B10J2KVG-E',unit:'Stk',sellingPrice:620,purchasePrice:302};
const source=(x={})=>({supplier:'Climastore',amount:535,basis:'net',unit:'Stk',...x});
const stamped=(x={})=>source({kind:'internet',supplier:'Web Shop',basis:'gross',date:'2026-12-06',url:'https://example.com/product/wer123',amount:699,...x});
m.customData={ktmPriceSources:[source(),source({supplier:'Technocold',amount:547}),stamped(),
    stamped({supplier:'Not before date',date:'2026-12-32'}),stamped({supplier:'Unsafe link',url:'javascript:alert(1)'}),
    source({supplier:'Different unit',unit:'Set'}),source({supplier:'Other model',model:'RAS-Other'}),source({supplier:'Other brand',manufacturer:'Other'})]};
const feed={date:'2026-10-09',rows:[
    ['A12.3456','Toshiba Kühlgerät','Klima',57000,1,'PCE','0','RAS-B10J2KVG-E'],
    ['A12.3457','Toshiba Kühlgerät','Klima',50000,100,'PCE','0','RAS-B10J2KVG-E'],
    ['A12.3458','LG Kühlgerät','Klima',27500,1,'PCE','0','RAS-B10J2KVG-E'],
    ['RAS-B10J2KVG-E','Unbekannt','Klima',28100,1,'PCE','0','different'],
    ['A12.3460','Toshiba Kühlgerät','Klima',58000,1,'PCE','0','RAS-B10J2KVG'],
]};
const materials=[
    {...m,id:2,supplier:'Technocold',sellingPrice:550,articleNumber:'555 1234',customData:{model:'RAS-B10J2KVG-E'}},
    {...m,id:3,supplier:'Exact price but NOT a matched unit',unit:'Set'},
    {...m,id:4,supplier:'Exact model but NOT a matched package',bundleLength:4},
    {...m,id:5,supplier:'Wrong brand',manufacturer:'LG'},
    {...m,id:6,supplier:'Not a near suffix',articleNumber:'RAS-B10J2KVG'},
    {...m,id:7,supplier:'Ignore request labels',notes:'Preis auf Anfrage'},
];
global.ktmMaterialCatalog={onRequest:m=>m.notes==='Preis auf Anfrage'};
const clima=[{...m,manufacturer:'LG',sellingPrice:48}];
const own=[{supplier:'Toshiba · Preisliste 2026/27',amount:636,basis:'net',sku:'RAS-B10J2KVG-E',manufacturer:'Toshiba',unit:'Stk',page:12,source:'PDF'}];
const result=compare(m,{materials,discounts:{'Lieferant:Technocold':50,'Lieferant:Schiessl':15},feed,clima,own});
const ownSource=result.find(r=>r.supplier.startsWith('Toshiba ·'));
assert.equal(ownSource.page,12);
assert.equal(ownSource.ekNet,null);
assert.deepEqual(result.map(r=>[r.supplier,r.amount,r.basis]),[
    ['Materialstamm',620,'net'],['Climastore',535,'net'],['Technocold',547,'net'],
    ['Technocold',550,'net'],['Schiessl',570,'net'],['Toshiba · Preisliste 2026/27',636,'net'],['Web Shop',699,'gross']
]);
assert.equal(result[0].recordedEk,302);
assert.equal(result[2].ekNet,273.5);
assert.equal(result[3].ekNet,275);
assert.equal(result[4].ekNet,484.5);
assert.equal(result[6].ekNet,null);
const band={...m,unit:'Bund',bundleLength:25,customData:{ktmPriceSources:[
    source({unit:'Bund',bundleLength:50,supplier:'Double role'}),source({unit:'m',supplier:'Per m'}),source({unit:'Bund',bundleLength:25,supplier:'Same pack'})
]}};
assert.deepEqual(compare(band).map(r=>r.supplier),['Materialstamm','Same pack']);
const set={...m,name:'Set RAS Bespiel',articleNumber:'RAS-X12E+RAS-Z13A',unit:'Set'};
assert.equal(compare(set,{own:[{...own[0],sku:set.articleNumber,unit:'Set'}]}).filter(r=>r.supplier.startsWith('Toshiba')).length,1);
assert.deepEqual(compare({...m,sellingPrice:null,customData:{}}),[]);
console.log('Dealer price comparison: exact model/brand/units, linked evidence, pack sizes, VAT basis, discount privacy and source dates verified.');
const chosenInternet = {...m,sellingPrice:582.5,customData:{
    ktmListPriceBasis:'internet',ktmListPriceSupplier:'Web Shop',ktmPriceSources:[stamped()]
}};
const labelledInternet=compare(chosenInternet);
assert.equal(labelledInternet[0].listOrigin,'internet');
assert.equal(labelledInternet[0].selected,true);
assert.equal(labelledInternet[0].url,'https://example.com/product/wer123');
assert.equal(labelledInternet[0].amount,582.5);
assert.equal(labelledInternet[1].amount,699);
assert.equal(labelledInternet[1].basis,'gross');
const chosenKatalog={...m,sellingPrice:654.05,customData:{
    ktmListPriceBasis:'catalog',ktmListPriceUplift:3,ktmListPriceSupplier:'Toshiba · Preisliste 2026/27'
}};
const labelledKatalog=compare(chosenKatalog,{own});
assert.equal(labelledKatalog[0].listUplift,3);
assert.equal(labelledKatalog[0].amount,654.05);
assert.equal(labelledKatalog[1].amount,636);
