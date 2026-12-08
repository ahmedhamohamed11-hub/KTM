const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),cp=require('node:child_process'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..'), js=f=>fs.readFileSync(path.join(root,'js',f),'utf8');
const core=js('01-core-db-sync.js'), ext=js('07a-app-erweiterungen.js')+js('07-extensions-init.js');
const slice=(s,a,b)=>{const start=s.indexOf(a),end=s.indexOf(b,start+1);assert.ok(start>=0&&end>start);return s.slice(start,end);};
const html=`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="file://${root}/styles/app.css">
<main id="mount"></main><div id="modalContainer"></div><div id="toastContainer"></div><output id="result">FAIL default</output>
<script src="file://${root}/js/24-ktm-prices.js"></script><script src="file://${root}/js/06-lernen-rechnungen.js"></script>
<script>
const contentArea=document.querySelector('#mount');
const escapeHtml=String;
const formatCurrency=n=>Number(n).toFixed(2);
const isLaborPos=()=>false, getDealerDiscounts=async()=>({});
const ekInfo=m=>({quelle:'ist',ekNetto:m.purchasePrice});
const ekPerSalesUnit=(m,d,u)=>({known:true,ek: m.purchasePrice});
const ekForOfferPosition=(p,m)=>({known:true,ek:p.purchasePriceNet ?? m.purchasePrice});
const offerProfitCore=(o)=>({margin:100-o.positions.reduce((r,p)=>r+(p.purchasePriceNet||0),0)});
const material={id:'m1',name:'Kondensatschlauch',unit:'m',purchasePrice:1.9,sellingPrice:2.78};
const variant={...material,id:'m2',articleNumber:'16-X'};
const mk=(id,ek,status='Angebot offen',other={})=>({id,offerNumber:'TEST-'+id,status,updatedAt:'old',positions:[{materialId:'m1',name:'Schlauch im Bad',unit:'m',price:2.78,purchasePriceNet:ek,...other}]});
const real=[mk('draft',1.8),mk('standard',1.9),mk('sent',1.72,'Angebot gesendet'),mk('closed',1.7,'Auftrag erhalten'),mk('bundle',22,'Angebot offen',{unit:'Rolle'}),mk('variant',9,'Angebot offen',{materialId:'m2'})];
const copy=x=>JSON.parse(JSON.stringify(x));
const writes=[];
const db={
  getAll:async table=>copy(table==='materials'?[material,variant]:real),
  get:async(table,id)=>copy(real.find(o=>o.id===id)),
  put:async(table,data)=>{
    if(table!=='offers')throw Error('catalogue write');
    data.updatedAt='updated'+writes.length; writes.push(data.id);
    real.splice(real.findIndex(o=>o.id===data.id),1,copy(data));
  }
};
let undo;
const showToast=()=>{}, showUndoToast=(message,cb)=>{undo=cb;};
${slice(core,'        function showModal(','        // Drei-Wege-Dialog')}
const app={navigate:()=>renderEkUebersicht(),${slice(ext,'            async harmonizeEk(idx)','            // ---------- Schnell-Angebot ----------')}};
const $=s=>document.querySelector(s), pause=()=>new Promise(r=>setTimeout(r,60));
const check=(x,msg)=>{if(!x)throw Error(msg);};
(async()=>{
 renderEkUebersicht();await pause();
 $('[data-ek-harmonize]').click();await pause();
 check($('.ktm-ek-dialog'),'button did not open dialog');
 check($('input[name="ekPick"]:checked').value==='1.9','standard not selected');
 $('.save-btn').click();await pause();
 check($('.confirm-yes')&&$('.modal-confirm').innerText.includes('TEST-draft'),'no preview');
 check(writes.length===0,'write before confirm');
 $('.confirm-no').click();await pause();
 check(writes.length===0&&$('.ktm-ek-dialog'),'cancel writes or closes selection');
 $('.save-btn').click();await pause();$('.confirm-yes').click();await pause();
 check(writes.join()==='draft','wrong offers saved: '+writes);
 check(real[0].positions[0].purchasePriceNet===1.9&&real[0].positions[0].price===2.78,'EK/VK values incorrect');
 check(real.find(x=>x.id==='sent').positions[0].purchasePriceNet===1.72,'sent quote modified');
 check(typeof undo==='function','undo unavailable');
 await undo();await pause();
 check(real[0].positions[0].purchasePriceNet===1.8,'undo failed');
 $('#result').textContent='PASS EK click, preview, confirm, protected offers, undo';
})().catch(e=>{$('#result').textContent='FAIL '+e.message;});
</script>`;
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ktm-ek-test-'));
try{
 const file=path.join(dir,'index.html');fs.writeFileSync(file,html);
 const browser=process.env.KTM_CHROMIUM||'chromium';
 for(const width of [390,1087]){
  const res=cp.spawnSync(browser,['--no-sandbox','--allow-file-access-from-files','--window-size='+width+',850','--virtual-time-budget=2200','--dump-dom','file://'+file],{encoding:'utf8',timeout:25000});
  if(res.error)throw res.error;
  const output=res.stdout.match(/<output id="result">([^<]*)/)?.[1]||res.stderr;
  assert.match(output,/^PASS EK/);console.log(width+' px: '+output);
 }
}finally{fs.rmSync(dir,{recursive:true,force:true});}
