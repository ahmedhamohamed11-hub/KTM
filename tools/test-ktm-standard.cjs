'use strict';
const assert=require('node:assert/strict');
const {ktmCatalogPrice,ktmCatalogConflicts,ktmCatalogKey}=require('../js/24-ktm-prices');
const {ktmStandardRows,ktmStandardOfferData}=require('../js/26-ktm-standard');
const mat=(id,name,category,unit,price,other={})=>({id,name,category,unit,sellingPrice:price,...other});
const set=mat('bosch','Bosch Climate 3000i 2,6','Klimageräte','Stk',100,{manufacturer:'Bosch',articleNumber:'A00.7029',size:'2,6',bauart:'Klimaset'});
const mats=[set,mat('liq','Isoliertes Rohr','Kupfer & Rohrsysteme','Bund',120,{size:'1/4″',bundleLength:20,priceIncludesVat:true,manufacturer:'Daikin'}),
 mat('gas','Isoliertes Rohr','Kupfer & Rohrsysteme','m',8,{size:'3/8″'}),
 mat('wrong','Isoliertes Rohr','Kupfer & Rohrsysteme','m',1,{size:'1/2″'}),
 mat('comm','Kommunikationskabel','Elektroinstallation','m',2),
 mat('drain','Kondensatschlauch','Kondensat','m',3),
 mat('duct','Kabelkanal','Kabelkanäle','Stange',24,{size:'80×60',bundleLength:2}),
 mat('pump','Kondensatpumpe','Kondensat','Stk',80),
 mat('extra','Netzzuleitung','Elektroinstallation','m',20)];
const p=ktmCatalogPrice(set,{Bosch:5},20);
assert.equal(p.listNet,100);assert.equal(p.ekNet,95);assert.equal(p.ekGross,114);assert.equal(p.saleNet,80);assert.equal(p.saleGross,96);
assert.equal(ktmCatalogPrice(set,{Bosch:0},20).ekGross,120);
assert.equal(ktmCatalogPrice(set,{LG:30},20).ekNet,null);
assert.equal(ktmCatalogPrice({...set,purchasePrice:70},{Bosch:5},20).recordedEkNet,70);
const q=ktmCatalogPrice(mats[1],{Daikin:20},20,'m');
assert.equal(q.listNet,5);assert.equal(q.ekNet,4);assert.equal(q.saleGross,4.8);
assert.equal(ktmCatalogPrice(mats[6],{},0,'m').listNet,12);
assert.equal(ktmCatalogPrice({...mats[6],bundleLength:''},{},0,'m').known,false);
assert.equal(ktmCatalogPrice({...mats[6],sellingPrice:0},{},0,'m').known,false);
const r=ktmStandardRows(mats,set,{},5,{Bosch:5,Daikin:20},20);
assert.deepEqual(r.issues,[]);
const lines=ktmStandardOfferData(r.rows,20);
assert.deepEqual(lines.map(x=>[x.materialId,x.quantity]),[['bosch',1],['liq',5],['gas',5],['comm',5],['drain',5],['duct',5]]);
assert.equal(lines[1].price,5);assert.equal(lines[1].purchasePriceNet,4);
assert.ok(lines.every(x=>x.discount===20 && x.priceIncludesVat===false));
assert.match(ktmStandardRows(mats,set,{},27,{},20).issues.join(' '),/Herstellergrenze/);
const clash={...mats[6],id:'dup',sellingPrice:80};
assert.equal(ktmCatalogConflicts([...mats,clash]).has(ktmCatalogKey(mats[6])),true);
assert.match(ktmStandardRows([...mats,clash],set,{},5,{},20).issues.join(' '),/Preiswiderspruch/);
const missing=mats.map(x=>x.id==='duct'?{...x,sellingPrice:0}:x);
assert.match(ktmStandardRows(missing,set,{},5,{},20).issues.join(' '),/Netto-Listenpreis fehlt/);

const priceGroup = {sellingPrice:100,unit:'Stk',manufacturer:'LG',supplier:'Klimastore'};
const rates = {'Lieferant:Klimastore':30,LG:20,Meterware:100,'4156':100};
assert.equal(ktmCatalogPrice(priceGroup,rates).ekNet,70);
assert.equal(ktmCatalogPrice(priceGroup,rates).ekSource,'Lieferantenrabatt');
assert.equal(ktmCatalogPrice(priceGroup,{...rates,'Klimastore|LG':10}).ekNet,90);
assert.equal(ktmCatalogPrice({...priceGroup,dealerDiscount:0},rates).ekNet,100);
assert.equal(ktmCatalogPrice({...priceGroup,supplier:'Anderer Händler'},rates).ekNet,80);
assert.equal(ktmCatalogPrice({...priceGroup,supplier:'',manufacturer:'Meterware'},rates).ekNet,null);
assert.equal(ktmCatalogPrice({...priceGroup,supplier:'',manufacturer:'4156'},rates).ekNet,null);
assert.equal(ktmCatalogPrice({...priceGroup,supplier:'',notes:'Schiessl DATANORM 2026-03-01'},{'Lieferant:Schiessl':10,LG:30}).ekNet,90);

{
    const {ktmSchiesslDiscount, ktmWithLegacySchiesslDiscount, ktmCatalogSupplier}=require('../js/24-ktm-prices');
    const material={unit:'Stk',sellingPrice:100,supplier:'Schiessl',manufacturer:'Bosch'};
    const rates={Bosch:12,' lieferant : schiessl ':0};
    assert.equal(ktmSchiesslDiscount(ktmWithLegacySchiesslDiscount(rates,18)),0);
    assert.deepEqual(ktmWithLegacySchiesslDiscount({'Lieferant:Schiessl':null},18),{'Lieferant:Schiessl':null});
    assert.equal(ktmCatalogPrice(material,ktmWithLegacySchiesslDiscount({'Lieferant:Schiessl':null},18)).ekNet,null);
    assert.equal(ktmCatalogPrice(material,ktmWithLegacySchiesslDiscount({},'18,5')).ekNet,81.5);
    assert.equal(ktmCatalogPrice(material,ktmWithLegacySchiesslDiscount({},' ')).ekNet,null);
    assert.equal(ktmCatalogPrice(material,rates,20).ekGross,120);
    assert.equal(ktmCatalogPrice(material,rates,20).saleGross,96);
    assert.equal(ktmCatalogPrice({...material,purchasePrice:44},rates).recordedEkNet,44);
    assert.equal(ktmCatalogPrice({...material,supplier:'Climastore'},rates).ekNet,88);
    assert.equal(ktmCatalogSupplier({...material,supplier:'',notes:'  Schiessl DATANORM 2026-03-01'}),'schiessl');
    assert.equal(ktmCatalogSupplier({...material,supplier:'',notes:'Preisvergleich Schiessl DATANORM 2026-03-01'}),'');
}

console.log('OK: Standardpreise, Gebinde, Bosch 5 m, Konflikte und Schiessl-Rabatt (Einstellungen vor lokal; 0 % und Löschen).');
