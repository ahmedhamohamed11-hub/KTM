const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { indexedDB } = require('fake-indexeddb');
const w = new JSDOM('<main id="content"></main>',{runScripts:'outside-only',url:'https://ktm.test/'}).window;
const $ = s=>w.document.querySelector(s), loaded=ms=>new Promise(r=>setTimeout(r,ms||12));
const actions=[];
let allow=false, photoMounts=0;
Object.assign(w,{
    indexedDB, TextDecoder, contentArea:$('#content'), escapeHtml:String, icon:()=>'', showToast:()=>{},
    getSetting:async(_,fallback)=>fallback, getMaterialCustomerDiscount:async()=>0,
    getKtmSyncStatus:()=>({text:'Offline'}),refreshKtmSyncStatus:()=>{},
    showConfirm:async()=>{actions.push('confirm');return allow;},
    openKtmPriceReview:()=>actions.push('review'),
    app:{navigate:page=>actions.push(page),renderKatalogUpload:async(_,host)=>host.textContent='Eigene Seiten'},
    ktmLocalProductPhotos:{mount:()=>{photoMounts++;}},
    db:{getAll:async()=>[{id:'synthetic-1'}],add:()=>assert.fail('App DB write'),put:()=>assert.fail('App DB write')},
});
w.HTMLElement.prototype.scrollIntoView=function(){actions.push(this.id);};
for(const name of ['27-ktm-private-prices.js','33-ktm-climastore.js','38-ktm-catalog-settings.js','03-pages.js']){
    w.eval(fs.readFileSync(path.join(__dirname,'../js',name),'utf8'));
}
const dn=(date,code)=>'V;050;;'+date+';EUR;Schiessl\nA;N;'+code+';Test;Schlauch;STK;1;1;1299;;060';
const csv=code=>'Lieferant;Hersteller;Serie;Kataloggruppe;Modellcode;Einheit;Listenpreis_netto_EUR;Preisstand;Quelle;Hinweis\nClimastore;LG;Test;Zubehör;'+code+';Stk;10,90;2026-12;Testquelle;Test';
async function pick(id,name,payload){
    const input=$('#'+id);assert.equal(input.disabled,false);
    const bytes=typeof payload==='string'?new TextEncoder().encode(payload):payload;
    Object.defineProperty(input,'files',{value:[{name,size:bytes.byteLength,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),text:async()=>new TextDecoder().decode(bytes)}],configurable:true});
    input.dispatchEvent(new w.Event('change'));
    for(let i=0;i<50&&input.disabled;i++)await loaded();
    assert.equal(input.disabled,false);
}
// ZIP STORED (no compression) with correct offsets/CRC for the production parser.
function zipStored(name, data){
    const n=Buffer.from(name), d=Buffer.from(data);
    let crc=0xffffffff;
    for(const b of d){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^(crc&1?0xedb88320:0);}
    crc=(crc^0xffffffff)>>>0;
    const h=Buffer.alloc(30),c=Buffer.alloc(46),e=Buffer.alloc(22);
    h.writeUInt32LE(0x04034b50,0);h.writeUInt16LE(20,4);h.writeUInt32LE(crc,14);h.writeUInt32LE(d.length,18);h.writeUInt32LE(d.length,22);h.writeUInt16LE(n.length,26);
    c.writeUInt32LE(0x02014b50,0);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt32LE(crc,16);c.writeUInt32LE(d.length,20);c.writeUInt32LE(d.length,24);c.writeUInt16LE(n.length,28);
    e.writeUInt32LE(0x06054b50,0);e.writeUInt16LE(1,8);e.writeUInt16LE(1,10);e.writeUInt32LE(c.length+n.length,12);e.writeUInt32LE(h.length+n.length+d.length,16);
    return Buffer.concat([h,n,d,c,n,e]);
}
(async()=>{
    w.renderSettings('catalog-lists');await loaded();
    assert.ok(actions.includes('stgCatalogLists'));
    for(let i=0;i<50&&($('#stgCatalogSchiessl').disabled||$('#stgCatalogClimastore').disabled);i++)await loaded();
    assert.match($('#stgCatalogSchiesslStatus').textContent,/Keine Schiessl/);
    await pick('stgCatalogSchiessl','DATANORM.001',dn('20261206','TEST1'));
    assert.equal((await w.ktmPrivatePrices.get('feed')).rows[0][0],'TEST1');
    await pick('stgCatalogSchiessl','DNEU5.zip',zipStored('DATANORM.001',dn('20261207','TEST2')));
    assert.equal((await w.ktmPrivatePrices.get('feed')).rows[0][0],'TEST2');
    await pick('stgCatalogSchiessl','DATANORM.001',dn('20261203','OLDER'));
    assert.match($('#stgCatalogSchiesslStatus').textContent,/älter/);
    assert.equal((await w.ktmPrivatePrices.get('feed')).rows[0][0],'TEST2');
    await pick('stgCatalogClimastore','synthetic.csv',csv('TEST3'));
    assert.equal((await w.ktmClimastore.get())[0].articleNumber,'TEST3');
    await pick('stgCatalogClimastore','synthetic.csv',csv('TEST4'));
    assert.equal((await w.ktmClimastore.get())[0].articleNumber,'TEST3');
    allow=true;
    await pick('stgCatalogClimastore','synthetic.csv',csv('TEST4'));
    assert.equal((await w.ktmClimastore.get())[0].articleNumber,'TEST4');
    const control=id=>$('[data-catalog-settings="'+id+'"]');
    for(const item of ['materials','catalog','review','documents','ownDocs'])control(item).click();
    assert.deepEqual(actions,['stgCatalogLists','confirm','confirm','materials','produktkatalog','review']);
    assert.equal(control('docPages').textContent,'Eigene Seiten');
    control('photos').closest('details').open=true;await loaded();
    assert.equal(photoMounts,1);
    w.__ktmAuth={userId:'different-test-account'};
    assert.equal(await w.ktmPrivatePrices.get('feed'),undefined);
    assert.equal(await w.ktmClimastore.get(),undefined);
    w.close();
    console.log('Settings entry point, local DATANORM ZIP/001, CSV replacement and controls passed');
})().catch(err=>{w.close();console.error(err);process.exitCode=1;});
