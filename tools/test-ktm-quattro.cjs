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
