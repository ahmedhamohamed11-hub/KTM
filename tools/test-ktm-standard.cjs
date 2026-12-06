'use strict';
const assert=require('node:assert/strict');
const {ktmCatalogPrice,ktmCatalogConflicts,ktmCatalogKey}=require('../js/24-ktm-prices');
const {ktmStandardRows,ktmStandardOfferData}=require('../js/26-ktm-standard');
const mat=(id,name,category,unit,price,other={})=>({id,name,category,unit,sellingPrice:price,...other});
const set=mat('bosch','Bosch Climate 3000i 2,6','Klimageräte','Stk',100,{manufacturer:'Bosch',articleNumber:'A00.7029',size:'2,6',bauart:'Klimaset'});
const mats=[set,mat('liq','Isoliertes Kupferrohr','Kupfer & Rohrsysteme','Bund',120,{size:'1/4″',bundleLength:20,priceIncludesVat:true,manufacturer:'Daikin'}),
 mat('gas','Isoliertes Kupferrohr','Kupfer & Rohrsysteme','m',8,{size:'3/8″'}),
 mat('wrong','Isoliertes Kupferrohr','Kupfer & Rohrsysteme','m',1,{size:'1/2″'}),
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

{
    const hose={unit:'Bund',bundleLength:30,sellingPrice:55.93,supplier:'Climastore'};
    const rates={'Lieferant:Klimastore':50};
    assert.equal(ktmCatalogPrice(hose,rates,0).ekGross,33.56);
    assert.equal(ktmCatalogPrice(hose,rates,0,'m').ekGross,1.12);
    assert.equal(ktmCatalogPrice(hose,rates,0,'m').saleGross,2.23);
    assert.equal(ktmCatalogPrice(hose,{...rates,'Lieferant:Climastore':0},0).ekGross,67.12);
    assert.equal(ktmCatalogPrice({...hose,supplier:'Schiessl'},rates,0).ekGross,null);
}
{
    const c=global.ktmInstallMaterials;
    const cable={name:'H05VV 5G 1,5gr',articleNumber:'530 0320',supplier:'Technocold',
      unit:'Bund',bundleLength:100,sellingPrice:168.05,purchasePrice:0};
    assert.ok(c.commCandidate(cable));
    assert.deepEqual([c.communicationPrice(cable,{},0,'m').ekNet,c.communicationPrice(cable,{},0,'m').ekGross],[1,1.2]);
    assert.equal(c.communicationPrice({...cable,purchasePrice:115},{},0,'m').ekNet,1.15);
    assert.ok(Math.abs(c.communicationPrice(cable,{'Lieferant:Technocold':10},0,'m').ekNet-1.51245)<1e-8);
    assert.equal(c.communicationPrice(cable,{},0,'Bund').ekNet,null);
    const climastore={name:'PVC-Mantelleitung 4 × 1,5 mm² · Climastore',articleNumber:'105634',supplier:'Climastore',
      unit:'Bund',bundleLength:50,sellingPrice:119.05,purchasePrice:59.53,dealerDiscount:50};
    const fallback={name:'Kommunikationskabel 4x1,5 mm2',unit:'m',sellingPrice:2.35,purchasePrice:1};
    assert.ok(c.commCandidate(climastore));
    assert.equal(c.preferredComm([fallback,climastore]),climastore);
    assert.equal(c.preferredComm([fallback,{...climastore,supplier:'Unrelated'}]),fallback);
    assert.equal(c.communicationPrice(climastore,{},0,'m').ekNet,59.53/50);
    assert.equal(c.communicationPrice(climastore,{},0,'m').ekGross,1.43);
    assert.equal(c.communicationPrice(climastore,{},0,'Bund').ekNet,59.53);

}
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
{
    const pipeCat='Kupfer & Rohrsysteme/Kupferrohre';
    const base=mats.filter(m=>!['liq','gas','wrong','drain','duct'].includes(m.id));
    const quarter=mat('109545','Kupferrohr isoliert 1/4″ · 0,8 mm',pipeCat,'Bund',346.08,{articleNumber:'109545',size:'1/4″',bundleLength:50,purchasePrice:173.04});
    const gas=mat('525 0306','Cupex Gel Kupferrohr 3/8″ · Wand 0,8 mm',pipeCat,'m',7.82,{articleNumber:'525 0306',purchasePrice:3.91});
    const spare=mat('alternate','Kupferrohr isoliert 3/8″',pipeCat,'m',5,{size:'3/8'});
    const bare=mat('bare','Kupferrohr 3/8″ blank',pipeCat,'m',9,{size:'3/8'});
    const duo=mat('duo','Kupferrohr isoliert Duo 1/4″ + 3/8″',pipeCat,'m',10,{size:'3/8'});
    const elbow=mat('elbow','Kabelkanalbogen','Kabelkanäle/Rohrleitungskanäle','m',7);
    const duct=mat('duct2','Optimal Kanal 80x60','Kabelkanäle/Rohrleitungskanäle','m',10.7);
    const drainage=mat('drain2','PVC-Kondensatschlauch Ø 16 mm','Kondensat/Kondensatschläuche','Bund',55.93,{bundleLength:30});
    const liveShape=[...base,quarter,gas,spare,bare,duo,elbow,duct,drainage];
    const d=ktmStandardRows(liveShape,set,{},5.5,{},0);
    assert.deepEqual(d.issues,[]);
    const rows=ktmStandardOfferData(d.rows,0);
    const liq=rows.find(p=>p.materialId===quarter.id),g=rows.find(p=>p.materialId===gas.id);
    assert.equal(liq.quantity,5.5);assert.equal(liq.unit,'m');
    assert.ok(Math.abs(liq.price-6.9216)<1e-8);
    assert.ok(Math.abs(liq.purchasePriceNet-3.4608)<1e-8);
    assert.equal(g.price,7.82);assert.equal(g.purchasePriceNet,3.91);
    assert.equal(d.rows.find(r=>r.key==='duct').part?.id,duct.id);
    assert.equal(d.rows.find(r=>r.key==='drain').part?.id,drainage.id);
    const candidates=d.rows.find(r=>r.key==='gas').candidates.map(m=>m.id);
    assert.deepEqual(new Set(candidates),new Set(['525 0306','alternate']));
    const nonVerified={...set,name:'LG anderes Set',articleNumber:'Test',manufacturer:'LG'};
    const n=ktmStandardRows(liveShape,nonVerified,{},5.5,{},0);
    assert.equal(n.rows.find(r=>r.key==='gas').part,null);
    assert.equal(n.rows.find(r=>r.key==='fluid').part,null);
    const selected=ktmStandardRows(liveShape,set,{gas:'alternate'},5.5,{},0);
    assert.equal(selected.rows.find(r=>r.key==='gas').part?.id,'alternate');
    const ducts=ktmStandardRows([...liveShape,{...duct,id:'second-duct',articleNumber:'other'}],set,{},5.5,{},0);
    assert.equal(ducts.rows.find(r=>r.key==='duct').part,null);
}
{
    const {device,kw,rankSingleSets}=require('../js/26-ktm-standard');
    const base={unit:'Stk',category:'Klimageräte',sellingPrice:100};
    const live=[
        {...base,id:'a',manufacturer:'Bosch',name:'Climate 3000i Split-Set 2,6 kW (CL3000i)',articleNumber:'A00.7029',size:'2,6'},
        {...base,id:'b',manufacturer:'Daikin',name:'Perfera Truhengerät Set 2,4 kW (FVXM25B + RXM25A9)',articleNumber:'FVXM25B+RXM25A9',size:null},
        {...base,id:'c',manufacturer:'LG',name:'Standard II Set 5,0 kW (EZ18CYN.CSK1 + EZ18CYU.CL2I)',articleNumber:'EZ18CYN.CSK1+EZ18CYU.CL2I',size:'5,0'},
        {...base,id:'d',manufacturer:'Samsung',name:'Airise Living Set 2,5 kW',articleNumber:'AR50F09C1BHN/EU+AR50F09C1BHX/EU',size:'2,5 kW'}
    ];
    assert(live.every(device));
    assert.deepEqual(live.map(kw),[2.6,2.4,5,2.5]);
    assert.equal(device({...live[0],name:'Wandgerät CL3000iU W 26 E',articleNumber:'781.0002'}),false);
    assert.equal(device({...live[2],name:'Set PZ09EYN.CSJI Innen',articleNumber:'PZ09EYN.CSJI-SET'}),false);
    assert.equal(device({...live[2],name:'Multi-Split '+live[2].name}),false);
    assert.equal(rankSingleSets(live,'Daikin',2.4)[0].items[0].id,'b');
    const zero=mat('zero','Isoliertes Kupferrohr · Anfrage','Kupfer & Rohrsysteme','m',0,{size:'3/8'});
    const unspecified=ktmStandardRows([...mats,zero],live[1],{},5,{},0);
    assert.equal(unspecified.rows.find(r=>r.key==='gas').candidates.length,0);
    const specified=ktmStandardRows([...mats,zero],live[1],{fluidDimension:'1/4',gasDimension:'3/8'},5,{},0);
    assert.deepEqual(specified.rows.find(r=>r.key==='gas').candidates.map(m=>m.id),['gas']);
    assert.deepEqual(specified.issues,[]);
}
{
    const lg={...set,manufacturer:'LG',name:'Standard II Set 3,5 kW',size:'3,5',
        articleNumber:'EZ12CYN.CSJI+EZ12CYU.CA3I',bauart:null};
    const official={...lg,articleNumber:'EZ12CYU.CA31 + EZ12CYN.CSJ1'};
    const different={...lg,articleNumber:'EZ12CYN.CSJ1+EZ09CYU.CA31'};
    const bosch={...set,size:'5,3',articleNumber:'A00.7031'};
    const spare=mat('spare','Kupferrohr isoliert 3/8″','Kupfer & Rohrsysteme','m',6,{size:'3/8',articleNumber:'SPARE'});
    const half=mat('half','Kupferrohr isoliert 1/2″','Kupfer & Rohrsysteme','m',9,{size:'1/2',articleNumber:'HALF'});
    const prefs={'3/8':ktmCatalogKey(spare)};
    const stock=[...mats.filter(m=>m.id!=='wrong'),spare,half];
    for(const device of [lg,official,set]) {
        const rows=ktmStandardRows(stock,device,{copperPrefs:prefs},5,{},0);
        assert.equal(rows.technical.gas,'3/8');
        assert.equal(rows.rows.find(r=>r.key==='gas').part.id,spare.id);
        const uncatalogued=ktmStandardRows([...mats,half],device,{copperPrefs:prefs},5,{},0);
        assert.equal(uncatalogued.rows.find(r=>r.key==='gas').part.id,'gas');
    }
    for(const [fam,indoor,outdoor] of [['EZ','CYN','CYU'],['PZ','EYN','EYU']]){
        for(const [size,inside,outside,gas,max] of [
            ['09','CSJI','CA3I','3/8',15],['12','CSJI','CA3I','3/8',15],
            ['18','CSK1','CL2I','1/2',20],['24','CSK1','C24I','5/8',30]
        ]){
            const material={...lg,articleNumber:fam+size+indoor+'.'+inside+'+'+fam+size+outdoor+'.'+outside};
            const {technical}=ktmStandardRows(stock,material,{},5,{},0);
            assert.deepEqual([technical.fluid,technical.gas,technical.min,technical.max],['1/4',gas,3,max]);
        }
    }
    assert.equal(ktmStandardRows(stock,different,{},5,{},0).technical,null);
    assert.ok(ktmStandardRows(stock,lg,{},2,{},0).issues.some(i=>i.includes('unterschreitet')));
    assert.ok(ktmStandardRows(stock,lg,{},16,{},0).issues.some(i=>i.includes('überschreitet')));
    assert.equal(ktmStandardRows(stock,bosch,{copperPrefs:prefs},5,{},0).rows.find(r=>r.key==='gas').part.id,half.id);
    assert.ok(ktmStandardRows(stock,bosch,{},31,{},0).issues.some(i=>i.includes('überschreitet')));
}
(async ()=>{
    const settings=new Map();
    global.getSetting=async (k,fallback)=>settings.get(k)??fallback;
    global.setSetting=async (k,v)=>settings.set(k,v);
    const {rememberInstallPipe,readCopperPreferences}=global.ktmInstallMaterials;
    const gas=mats.find(m=>m.id==='gas'),liquid=mats.find(m=>m.id==='liq');
    await Promise.all([rememberInstallPipe('3/8',gas),rememberInstallPipe('1/4',liquid),rememberInstallPipe('1/2',gas)]);
    assert.deepEqual(await readCopperPreferences(),{'1/4':ktmCatalogKey(liquid),'3/8':ktmCatalogKey(gas)});
    console.log('OK: Kupfer-Standard je Durchmesser, exakte LG/Bosch-Anschlüsse und Leitungsgrenzen.');
})().catch(err=>{console.error(err);process.exitCode=1;});
{
    const mountCatalog=[
        ...mats,
        mat('foot','LC Standfuß 600','Befestigung & Montage/Standfüße','Stk',38.29,{articleNumber:'109334'}),
        mat('oldfoot','Sumo LC Standfuß 600','Befestigung & Montage/Standfüße','Set',38.29,{articleNumber:'109 334'}),
        mat('wall','Wandkonsole Außengerät','Befestigung & Montage/Konsolen','Stk',25),
        mat('baseline','Big Foot Konsole','Befestigung & Montage/Konsolen','Stk',39)
    ];
    const projectKit=ktmStandardRows(mountCatalog,set,{mount:'oldfoot'},5,{},0);
    const pos=ktmStandardOfferData(projectKit.rows,0).find(l=>l.materialId==='foot');
    assert.equal(pos.quantity,2);
    assert.equal(pos.unit,'Stk');
    assert.equal(pos.price,38.29);
    assert.equal(ktmStandardRows(mountCatalog,set,{mount:'wall'},5,{},0).rows.find(l=>l.key==='mount').qty,1);
    assert.equal(ktmStandardRows(mountCatalog,set,{mount:'baseline'},5,{},0).rows.find(l=>l.key==='mount').qty,2);
}
