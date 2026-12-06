const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const dir = path.join(__dirname, '../js');
const dom = new JSDOM('<main id="content"></main>',{runScripts:'outside-only'});
const w = dom.window;
const $ = s => w.document.querySelector(s);
const sample = [
  ['Kondensatschlauch','Kältetechnik','',10,'klima'],
  ['Kondensatpumpe','Kältetechnik','',10,'klima'],
  ['Kupferrohrrolle','Kältetechnik','',10,'klima'],
  ['Kupferbund','Kältetechnik','',10,'klima'],
  ['Verteilerbox Kältemittel für Inneneinheiten','Kältetechnik','',10,'klima'],
  ['Y-Verteiler IE','Kältetechnik','',10,'klima'],
  ['Einspritzventil','Klimageräte','',10,'kaelte'],
  ['PVC Schlauch','Kondensat/Schläuche','',0,'klima'],
  ['Gerät 1','Zubehör','Innengerät Multi-Split',10,'klima'],
  ['Expansionsventil','Klimageräte','',10,'kaelte'],
  ['Filtertrockner','Klima','',10,'kaelte'],
  ['Blechschrauben','Klimageräte','',10,'montage'],
  ['Dübel','Zubehör','',10,'montage'],
  ['Wandkonsole Außengerät','Zubehör','',10,'montage'],
  ['Modell 045','Zubehör','',10,'other'],
  ['Kupferrohrbogen','Kupfer & Rohrsysteme','',0,'other'],
].map(([name,category,bauart,sellingPrice,want],i)=>({id:i,name:'Muster '+name,category,bauart,sellingPrice,want,notes:'für Klimageräte; enthält Schrauben'}));
const baseline=JSON.stringify(sample);
Object.assign(w,{
  contentArea:$('#content'),listFilters:{materials:{}},db:{getAll:async key=>{assert.equal(key,'materials');return sample;}},
  icon:()=>'',formatDate:()=>'',escapeHtml:String, formatCurrency:String, idJS:String,
  matCatIcon:()=>'',matStockStatus:()=>({cls:'',label:'Keine'}),matBundleLength:()=>0,matBrutto:m=>m.sellingPrice*1.2,
});
w.eval(fs.readFileSync(path.join(dir,'33-ktm-catalog-areas.js'),'utf8'));
w.eval(fs.readFileSync(path.join(dir,'03-pages.js'),'utf8'));
const buttons = id => $('[data-mat-area="'+id+'"]');
const delay = ms => new Promise(resolve=>setTimeout(resolve,ms||1));
(async()=>{
  for(const row of sample) assert.equal(w.ktmCatalogAreas.classify(row),row.want,row.name);
  w.renderMaterials();
  await delay();
  assert.ok(buttons('klima'));
  $('#matSearch').value='Muster';
  $('#matSearch').dispatchEvent(new w.Event('input'));
  await delay(260);
  for(const [area,rows] of [['klima',7],['kaelte',3],['montage',3],['other',1],['',14]]){
    buttons(area).click();
    await delay();
    assert.equal(buttons(area).getAttribute('aria-pressed'),'true');
    assert.equal(w.document.querySelectorAll('.mat-product').length,rows,area);
    assert.equal($('#matSearch').value,'Muster');
  }
  buttons('klima').click(); await delay();
  $('#matPriceF').value='missing'; $('#matPriceF').dispatchEvent(new w.Event('change'));
  await delay();
  assert.deepEqual([...w.document.querySelectorAll('.mat-product .mat-card-title')].map(e=>e.textContent),['Muster PVC Schlauch']);
  assert.equal(JSON.stringify(sample),baseline);
  console.log('Materialstamm entry point, area buttons, search & price status passed in JSDOM');
  w.close();
})().catch(err=>{w.close();console.error(err);process.exitCode=1;});
