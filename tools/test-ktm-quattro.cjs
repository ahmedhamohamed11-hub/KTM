const assert=require('node:assert/strict');
require('../js/24-ktm-prices.js');
require('../js/26-ktm-standard.js');
require('../js/27-ktm-project-catalog.js');
const q=require('../js/29-ktm-quattro.js');
const prices=[
 ['out','LG Außengerät','MU4R27.U42','Klimageräte','Stk','',100],
 ['in','LG Innengerät','AA09SP.NS1','Klimageräte','Stk','',100],
 ['in12','LG Innengerät 3,5','AA12SP.NS1','Klimageräte','Stk','',110],
 ['f','Isoliertes Kupferrohr · Flüssigkeit','F','Kupfer & Rohrsysteme','m','1/4″',2],
 ['g','Isoliertes Kupferrohr · Gas','G','Kupfer & Rohrsysteme','m','3/8″',3],
 ['c','Kommunikationskabel','C','Elektroinstallation','m','',4],
 ['d','Kondensatschlauch','D','Kondensat','m','',5],
 ['k','Kabelkanal','K','Kabelkanäle','Stange','80x60',6,2],
 ['z','Zuleitung','Z','Elektroinstallation','m','',7],
 ['b','Wandkonsole','B','Befestigung & Montage','Stk','',8]
].map(([id,name,articleNumber,category,unit,size,sellingPrice,bundleLength])=>({id,name,articleNumber,category,unit,size,sellingPrice,bundleLength,manufacturer:category==='Klimageräte'?'LG':'Muster'}));
const s={rooms:q.suggested.map((name,i)=>({name,model:'AA09SP.NS1',length:String(i+5),comm:'',duct:'',drain:''})),
  materials:{},mains:'15',mount:'bracket'};
let x=q.evaluate(s,prices);
const defaultHose={id:'hose16',articleNumber:'116237',size:'Ø 16 mm',name:'PVC-Kondensatschlauch Ø 16 mm',
 supplier:'Climastore',category:'Kondensat/Kondensatschläuche',unit:'Bund',bundleLength:30,sellingPrice:55.93};
const hoseMaterials=[...prices,defaultHose];
let hoses=q.evaluate(s,hoseMaterials).lines.filter(l=>l.label==='Kondensatschlauch');
assert.deepEqual(hoses.map(l=>[l.m.id,l.qty,l.group]),[[defaultHose.id,5,0],[defaultHose.id,6,1],[defaultHose.id,7,2],[defaultHose.id,8,3]]);
hoses=q.evaluate({...s,materials:{drain:'d'}},hoseMaterials).lines.filter(l=>l.label==='Kondensatschlauch');
assert.ok(hoses.every(l=>l.m.id==='d'));
assert.equal(x.total,26);
assert.equal(x.ready,true,JSON.stringify([x.warnings,x.lines.filter(l=>l.problem).map(l=>[l.label,l.problem])]))
assert.equal(x.lines.length,27);
assert.deepEqual(x.lines.filter(l=>l.group===4).map(l=>l.m.id),['out','z','b']);
assert.deepEqual(x.lines.filter(l=>l.group===0).map(l=>l.m.id),['in','f','g','c','d','k']);
assert.equal(x.lines.find(l=>l.m.id==='k').price.listNet,3);
s.rooms[0].model='AA12SP.NS1';
x=q.evaluate(s,prices);assert.equal(x.compatible.ok,true);
s.rooms[1].model='AA12SP.NS1';
x=q.evaluate(s,prices);assert.equal(x.ready,false);
s.rooms[1].model='AA09SP.NS1';
s.rooms[0].length='25,01';assert.equal(q.evaluate(s,prices).ready,false);
s.rooms[0].length='25';s.rooms[1].length='25';s.rooms[2].length='25';assert.equal(q.evaluate(s,prices).ready,false);
s.rooms[0].length='5';s.rooms[1].length='6';s.rooms[2].length='7';
const bad=prices.map(p=>p.id==='in'?{...p,sellingPrice:0}:p);
x=q.evaluate(s,bad);assert(!x.ready);assert(x.lines.find(l=>l.m?.id==='in').problem);
s.rooms[0].duct='0';x=q.evaluate(s,prices);assert(!x.lines.some(l=>l.group===0&&l.m.id==='k'));
console.log('OK: Gruppen, Leitung pro Raum und eigene Zuleitung, Geräte- und Streckengrenze, Stange/Meter, Fehlpreise.');
const missing=bad.find(p=>p.id==='in'), priceKey=globalThis.ktmCatalogKey(missing);
const fix=q.priceChange(bad,'in',priceKey,'90,50','Musterpreisliste',{});
assert.equal(fix.sellingPrice,90.5);
assert.equal(fix.priceIncludesVat,false);
assert.match(fix.notes,/Musterpreisliste/);
assert.equal(missing.sellingPrice,0);
for(const value of ['0','-1','1,234','1e3',''])assert.throws(()=>q.priceChange(bad,'in',priceKey,value,'Quelle',{}));
assert.throws(()=>q.priceChange(bad,'in',priceKey,'90','',{}));
assert.throws(()=>q.priceChange(prices,'in',priceKey,'91','Quelle',{}),/geändert/);
assert.throws(()=>q.priceChange([...bad,{...missing,id:'duplicate'}],'in',priceKey,'91','Quelle',{}),/Mehrere/);
const [duct]=q.ductPlan(x.lines);
assert.equal(duct.need,21);
assert.equal(duct.count,11);
assert.equal(q.rodCount(0,2),0);
assert.equal(q.rodCount(5,2),3);
console.log('OK: geprüfte Preiskorrektur, Preisquelle, kein Überschreiben / keine Dubletten, Bedarf getrennt vom Einkauf.');
{
  const catalog=prices.slice(3).map(m=>({...m}));
  const ac=(id,brand,sku,size,name,notes='')=>({id,manufacturer:brand,category:'Klimageräte',name,articleNumber:sku,size,unit:'Stk',sellingPrice:110,notes});
  const outer=[
    ac('b2','Bosch','781.3001','5,3','Multi-Außengerät CL5000M 53/2 E','Multi-Split-Außengerät · max. 2 IG'),
    ac('b3','Bosch','781.3002','7,9','Multi-Außengerät CL5000M 79/3 E','Multi-Split-Außengerät · max. 3 IG'),
    ac('b4','Bosch','781.3003','10,5','Multi-Außengerät CL5000M 105/4 E','Multi-Split-Außengerät · max. 4 IG'),
    ac('b5','Bosch','781.3004','12,3','Multi-Außengerät CL5000M 125/5 E','Multi-Split-Außengerät · max. 5 IG'),
    ac('d2','Daikin','2MXM40A9','4,0','2MXM40A9 (2 IE)'),
    ac('d5','Daikin','5MXM90A8','9,0','5MXM90A8 (5 IE)'),
    ac('s2','Samsung','AJ040TXJ2KG/EU','4,0','AJ040TXJ2KG/EU (2 IE)'),
    ac('s5','Samsung','AJ100TXJ5KG/EU','10,0','AJ100TXJ5KG/EU (5 IE)')
  ];
  const badSet=ac('wrong','Bosch','A00.7029','2,6','Climate 3000i Split-Set 2,6 kW');
  const w26=ac('w26','Bosch','781.0002','2,6','CL3000iU W 26 E');
  const w35=ac('w35','Bosch','781.0004','3,5','CL3000iU W 35 E');
  const daikinIndoor=ac('di','Daikin','FTXM25A','2,5','Perfera FTXM25A');
  const samsung18=ac('s18','Samsung','AR60F18C1AWN/EU','5,0','AR60F18C1AWN/EU');
  const noPrice={...catalog[1],id:'noPrice',articleNumber:'525 0710',sellingPrice:0,size:'3/8'};
  const all=[...catalog,...outer,w26,w35,badSet,daikinIndoor,samsung18,noPrice];
  assert.deepEqual(q.outdoorOptions(all,'Bosch',5).map(x=>x.id),['b5']);
  assert.deepEqual(q.outdoorOptions(all,'Daikin',3).map(x=>x.id),['d5']);
  assert.deepEqual(q.indoorOptions(all,'Bosch',outer[0]).map(x=>x.id),['w26','w35']);
  assert.deepEqual(q.indoorOptions(all,'Samsung',outer[6]),[]);
  assert.deepEqual(q.indoorOptions(all,'Samsung',outer[7]).map(x=>x.id),['s18']);
  globalThis.calcRoomLoad=()=>({base:1,sun:0,glass:0,persons:0});
  for(let n=2;n<=5;n++){
    const draft={brand:'Bosch',outdoor:outer[n-2].articleNumber,rooms:Array.from({length:n},(_,i)=>({
      name:'Raum '+i,model:w26.articleNumber,length:'5',heat:{area:'20',persons:'1',windows:'1'}
    })),materials:{},mains:'10',mount:'bracket'};
    const plan=q.evaluate(draft,all);
    assert.deepEqual(plan.warnings,[]);
    assert.equal(plan.ready,true);
    assert.equal(plan.groups.length,n+1);
    assert.equal(plan.lines.filter(l=>l.group===n)[0].m.id,outer[n-2].id);
    assert.ok(!plan.pick.gas.opts.some(m=>m.id==='noPrice'));
    draft.rooms[0].length='2.9';assert.equal(q.evaluate(draft,all).ready,false);
    draft.rooms[0].length='5';
    draft.rooms[0].model=w35.articleNumber;assert.equal(q.evaluate(draft,all).ready,false);
  }
  console.log('OK: 2–5 Bosch W26-Zimmer, Daikin/Samsung-Listen, unbepreiste Rohre entfernt, nicht belegte Kombination blockiert.');
  const comb=require('../js/36-ktm-model-combination.js');
  const currentLG=['MU2R15.U18A0','MU2R17.U18A0','MU3R19.U24A0','MU3R21.U24A0','MU4R25.U24A0','MU4R27.U24A0','MU5R30.U36A0','MU5R36.U36A0'];
  const unitList=currentLG.map((sku,i)=>ac('lg'+i,'LG',sku,'',sku));
  const exactTable=[...prices,...unitList];
  const baseInner=prices.find(m=>m.articleNumber==='AA09SP.NS1'), otherInner=prices.find(m=>m.articleNumber==='AA12SP.NS1');
  for(const [i,outer] of unitList.entries()){
    const n=2+Math.floor(i/2);
    const draft={brand:'LG',outdoor:outer.articleNumber,rooms:Array.from({length:n},(_,j)=>({
      name:'Raum '+j,model:j===0?otherInner.articleNumber:baseInner.articleNumber,length:'5',heat:{area:'20',persons:'1',windows:'1'}
    })),materials:{},mains:'10',mount:'bracket'};
    const plan=q.evaluate(draft,exactTable);
    assert.deepEqual(plan.warnings,[]);
    assert.equal(plan.ready,true);
    assert.equal(plan.compatible.technical.total,[30,30,50,50,70,70,75,85][i]);
    assert.ok(plan.compatible.source.includes('lg.com'));
    draft.rooms[0].length=i<=1?'21':'26';
    assert.equal(q.evaluate(draft,exactTable).ready,false);
    assert.equal(comb.check(outer,Array(n+1).fill(baseInner)).state,'blocked');
  }
  assert.equal(comb.check(unitList[6],[baseInner,baseInner,otherInner,otherInner]).state,'unknown');
  assert.equal(comb.check(ac('branch','LG','FM41AH.U34','','FM41AH.U34'),Array(6).fill(baseInner)).state,'unknown');
  const dk2=outer.find(m=>m.articleNumber==='2MXM40A9');
  assert.equal(comb.check(dk2,[daikinIndoor,daikinIndoor]).rated,4);
  const five=comb.check(outer.find(m=>m.articleNumber==='5MXM90A8'),Array(5).fill(daikinIndoor));
  assert.equal(five.rated,9);
  assert.equal(five.technical,undefined);
  assert.equal(comb.check(dk2,[daikinIndoor,daikinIndoor],4.1).state,'blocked');
  const dkDraft={brand:'Daikin',outdoor:dk2.articleNumber,rooms:['A','B'].map(name=>({
    name,model:daikinIndoor.articleNumber,length:'5',heat:{area:'20',persons:'1',windows:'1'}
  })),materials:{},mains:'10',mount:'bracket'};
  assert.equal(q.evaluate(dkDraft,all).ready,true);
  dkDraft.rooms[0].length='20.1';
  assert.equal(q.evaluate(dkDraft,all).ready,false);
  const oldFive=ac('lold','LG','MU5R30.U42','8,8','MU5R30.U42');
  const fit=q.recommendMulti([...exactTable,oldFive],Array(5).fill(1.3),{brand:'LG',outdoor:'MU5R30.U42'});
  assert.equal(fit[0].outer.articleNumber,'MU5R30.U36A0');
  assert.deepEqual(fit[0].rooms.map(m=>m.articleNumber),Array(5).fill('AA09SP.NS1'));
  assert.ok(fit[0].canPlan);
  assert.equal(q.recommendMulti([...exactTable,oldFive],Array(5).fill(6),{brand:'LG'}).length,0);
  assert.equal(q.recommendMulti(exactTable,Array(5).fill(1.3),{brand:'LG',roomLengths:[26,5,5,5,5]}).length,0);
  const fiveLoad=[1.5,1.5,1.5,1.5,1.5];
  const noLow=exactTable.map(m=>m.articleNumber==='MU5R30.U36A0'?{...m,sellingPrice:0}:m);
  assert.equal(q.recommendMulti(noLow,fiveLoad,{brand:'LG'})[0].outer.articleNumber,'MU5R36.U36A0');
  assert.equal(q.recommendMulti(all,[1.5,1.5],{brand:'Daikin'})[0].outer.articleNumber,'2MXM40A9');
  assert.equal(q.recommendMulti(all,[1.5,1.5,1.5],{brand:'Bosch'})[0].outer.articleNumber,'781.3002');
  console.log('OK: eight LG SKU variants use exact tables and documented branch/total limits.');
}
{
    const feet={id:'ft',name:'LC Standfuß 600',articleNumber:'109334',category:'Befestigung & Montage/Standfüße',unit:'Stk',sellingPrice:38.29};
    const old={...feet,id:'legacy-ft',name:'Sumo LC Standfuß 600',articleNumber:'109 334',unit:'Set'};
    const state={...s,materials:{bracket:'legacy-ft'}};
    const calc=q.evaluate(state,[...prices,feet,old]);
    const row=calc.lines.find(l=>l.m?.id==='ft');
    assert.equal(row.group,4);
    assert.equal(row.qty,2);
    assert.equal(row.unit,'Stk');
    assert.equal(row.price.listNet,38.29);
}
