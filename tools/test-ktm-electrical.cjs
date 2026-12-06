const assert=require('node:assert/strict');
require('../js/24-ktm-prices.js');
const electric=require('../js/46-ktm-electrical.js');
const {ktmStandardRows,ktmStandardOfferData}=require('../js/26-ktm-standard.js');
const make=(id,name,articleNumber,category,unit,sellingPrice,extra={})=>({id,name,articleNumber,category,unit,sellingPrice,...extra});
const materials=[
  make('ym','YM-J 3G 2,5gr','530 0055','Elektroinstallation','Bund',151.12,{bundleLength:100}),
  make('rubber','H07RN-F 3G2,5','X040322--C','Elektroinstallation','Bund',231.94,{bundleLength:100}),
  make('c20','Leitungsschutzschalter 20A/C','530 0454','Elektroinstallation','Stk',18.8),
  make('c25','Leitungsschutzschalter Schrack AMPARO C25 · 1+N · 6 kA','AM617625--','Elektroinstallation','Stk',27.25),
  make('work','Elektroanschluss','','Arbeitsleistung','Stk',50),
  make('flat','Arbeitsleistung Montage','','Arbeitsleistung','Stk',1000),
];
const lg=make('lg','Standard II Set 5 kW','EZ18CYN.CSK1+EZ18CYU.CL2I','Klimageräte','Stk',1500,{manufacturer:'LG',size:'5'});
const lg25={...lg,articleNumber:'EZ09CYN.CSJI+EZ09CYU.CA3I',size:'2.5'};
const bosch={...lg,name:'Bosch Climate 3000i',manufacturer:'Bosch',articleNumber:'A00.7029',size:'2.6'};
const mut={manufacturer:'LG',articleNumber:'MU4R27.U42'};
assert.equal(electric.reference(mut).amp,25);
assert.equal(electric.reference({...mut,articleNumber:'MU4R27.U43'}),null);
assert.equal(electric.reference(bosch).amp,13);
assert.equal(electric.evaluate(materials,{},{requireRubber:true},{single:true}).chosenCable.id,'rubber');
assert.equal(electric.evaluate(materials.filter(m=>m.id!=='rubber'),{},{requireRubber:true},{single:true}).chosenCable,null);
assert.deepEqual(electric.evaluate(materials,{},electric.reference(mut)).rows,[]);
assert.deepEqual(electric.evaluate(materials,{length:'6',cableVerified:false},null,{single:true}).rows,[]);
const noSwap={electrical:{length:'6.5',cableVerified:true,montage:true}};
const confirm={...noSwap.electrical,swap:true,existing:'B16',replacement:'C20'};
const plan=ktmStandardRows(materials,lg,{electrical:confirm},5,{},10);
assert.equal(plan.electric.reference.amp,20);
assert.deepEqual(plan.electric.options,['C20']);
const lg15=ktmStandardRows(materials,lg25,{electrical:{existing:'C16'}},5,{},0).electric;
assert.deepEqual(lg15.options,[]);
assert.ok(electric.form({existing:'C16'},lg15,String).includes('Kein automatischer Tauschvorschlag'));
assert.deepEqual(electric.evaluate(materials,{},electric.reference(mut)).options,[]);

assert.equal(ktmStandardRows(materials,lg25,{electrical:{...confirm,replacement:'C16'}},5,{},10).electric.reference.amp,15);
assert.ok(ktmStandardRows(materials,lg25,{electrical:{...confirm,replacement:'C16'}},5,{},10).issues.some(i=>i.includes('weicht')));
assert.deepEqual(plan.electric.rows.map(r=>[r.key,r.qty,r.part.id]),[
  ['supply',6.5,'rubber'],['breaker',1,'c20'],['elecLabor',1,'work'],['assembly',1,'flat']
]);
const rows=ktmStandardOfferData(plan.rows,10);
assert.equal(rows.find(r=>r.materialId==='flat').discount,0);
assert.equal(rows.find(r=>r.materialId==='flat').price,300);
for(const [units,price] of [[1,300],[2,600],[3,800],[4,1000],[6,1500]]){
  assert.equal(electric.evaluate(materials,{montage:true},null,{units}).rows.find(r=>r.key==='assembly').netOverride,price);
}
const five=electric.evaluate(materials,{montage:true},null,{units:5});
assert.equal(five.rate.value,'');
assert.equal(five.rows.length,0);
assert.ok(five.issues.length);
assert.equal(electric.evaluate(materials,{montage:true,montagePreset:'6'},null,{units:4}).rate.net,1500);
assert.equal(electric.evaluate(materials,{montage:true,montagePreset:'6',montageNet:'950,25'},null,{units:4}).rate.net,950.25);
for(const bad of ['','0','-1','1,234','1e3','1.000,00']){
  assert.equal(electric.evaluate(materials,{montage:true,montageNet:bad},null,{units:4}).rows.length,0);
}
assert.equal(materials.find(m=>m.id==='flat').sellingPrice,1000);

assert.equal(rows.find(r=>r.materialId==='work').discount,0);
assert.equal(rows.find(r=>r.materialId==='c20').discount,10);
assert.equal(rows.find(r=>r.materialId==='rubber').price,2.3194);
assert.ok(electric.evaluate(materials,{swap:true,existing:'C20',replacement:'C25'},electric.reference(mut)).rows.some(r=>r.part.id==='c25'));
assert.equal(electric.evaluate(materials,{swap:false,existing:'C20',replacement:'C25'},electric.reference(mut)).rows.length,0);
assert.ok(electric.evaluate(materials.filter(m=>m.id!=='c25'),{swap:true,existing:'C20',replacement:'C25'},electric.reference(mut)).issues.some(i=>i.includes('C25')));
console.log('OK: exact model reference, no guessed curve or upsizing, actual cable/LS and labor from catalog, no labor discount.');
