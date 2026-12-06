/* Private, account-scoped catalogues: PDFs and their exact price references never leave this browser. */
(function(root){
    'use strict';
    const key='own-catalog-v1', cap=20*1024*1024;
    const clean=(v,n=160)=>typeof v==='string'?v.trim().slice(0,n):'';
    const scope=()=>root.__ktmAuth?.userId || 'offline';
    const money=new Intl.NumberFormat('de-AT',{style:'currency',currency:'EUR'});
    const scalar=(r,k,n)=>clean(r[k],n);
    function parse(raw){
        if(!raw||raw.kind!=='ktm-own-catalog-v1'||!Array.isArray(raw.documents)||!Array.isArray(raw.prices)||
            raw.documents.length>12||raw.prices.length>6000)throw Error('Das ist kein gültiges KTM-Katalogpaket.');
        const documents=raw.documents.map(d=>{
            if(!d||!/^JVBERi0[A-Za-z0-9+/]*={0,2}$/.test(d.pdf||'')||d.pdf.length%4||d.pdf.length>cap)
                throw Error('Ungültiges PDF im Katalogpaket.');
            const id=scalar(d,'id',50),title=scalar(d,'title',180),brand=scalar(d,'brand',100);
            if(!/^[a-z0-9][a-z0-9-]*$/.test(id)||!title||!brand)throw Error('Eine Katalogbezeichnung fehlt.');
            return {id,title,brand,pdf:d.pdf};
        });
        if(new Set(documents.map(d=>d.id)).size!==documents.length)throw Error('Katalogdokument ist doppelt.');
        const prices=raw.prices.map(r=>{
            if(!r||!Number.isFinite(r.amount)||r.amount<=0||r.amount>1e7||!['net','gross'].includes(r.basis))
                throw Error('Ungültiger Betrag oder unklare Preisbasis im Katalogpaket.');
            const row={...Object.fromEntries(['supplier','unit','sku','manufacturer','date','source','document','name','url'].map(k=>[k,scalar(r,k,k==='url'?500:200)])),
                amount:Math.round(r.amount*100)/100,basis:r.basis,kind:r.kind==='internet'?'internet':'catalog'};
            if(!row.supplier||!row.sku||!row.manufacturer||!row.unit||!row.amount)throw Error('Ein Preis hat keine genaue Artikelzuordnung.');
            if(row.kind==='internet'&&(!/^https:\/\//.test(row.url)||!/^\d{4}-\d{2}-\d{2}$/.test(row.date)))
                throw Error('Internetpreis ohne HTTPS-Quelle oder Datum.');
            if(row.kind==='catalog'&&(!row.document||!documents.some(d=>d.id===row.document)||!Number.isInteger(r.page)||r.page<1))
                throw Error('Katalogpreis ohne belegte PDF-Seite.');
            if(Number.isFinite(r.bundleLength)&&r.bundleLength>0)row.bundleLength=r.bundleLength;
            if(Number.isInteger(r.page)&&r.page>0)row.page=r.page;
            return row;
        });
        const suppliers=raw.suppliers || {};
        const bundled={};
        if(suppliers.schiesslZip){
            if(typeof suppliers.schiesslZip!=='string'||suppliers.schiesslZip.length>5*1024*1024||
               !/^UEsDB[A-Za-z0-9+/]*={0,2}$/.test(suppliers.schiesslZip)||suppliers.schiesslZip.length%4)
                throw Error('Ungültiges beigelegtes Schiessl-Archiv.');
            bundled.schiesslZip=suppliers.schiesslZip;
        }
        if(suppliers.climastoreCsv){
            if(typeof suppliers.climastoreCsv!=='string'||suppliers.climastoreCsv.length>2e6)
                throw Error('Ungültiger Climastore-Preisabzug.');
            bundled.climastoreCsv=suppliers.climastoreCsv;
        }
        return {kind:'ktm-own-catalog-v1',documents,prices,suppliers:bundled};
    }
    const get=()=>root.ktmPrivatePrices.get(key);
    async function importFile(file){
        if(!file?.size||file.size>cap)throw Error('Katalogpaket fehlt oder ist größer als 20 MB.');
        const account=scope();
        const header=new Uint8Array(await file.slice(0,4).arrayBuffer());
        const zip=header[0]===0x50&&header[1]===0x4b&&header[2]===0x03&&header[3]===0x04;
        const raw=zip ? new TextDecoder('utf-8',{fatal:true}).decode(await root.ktmPrivatePrices.readZipMember(
            await file.arrayBuffer(),'KTM-KATALOGPAKET-2026-27.JSON')) : await file.text();
        let data;
        try{data=parse(JSON.parse(raw.replace(/^\uFEFF/,'')));}
        catch(error){if(error instanceof SyntaxError)throw Error('Bitte das KTM-Katalogpaket als ZIP, JSON oder TXT wählen, nicht eines der PDFs.');throw error;}
        if(scope()!==account)throw Error('Konto gewechselt. Bitte Datei erneut wählen.');
        const previous=await get();
        if(previous&&(previous.prices?.length||previous.documents?.length)){
            const ok=await showConfirm('Das bisherige eigene Katalogpaket auf diesem Gerät ersetzen? Der Materialstamm bleibt unverändert.',
                {title:'Eigenes Katalogpaket ersetzen',okText:'Ersetzen',danger:false});
            if(!ok)return previous;
        }
        if(scope()!==account)throw Error('Konto gewechselt. Bitte Datei erneut wählen.');
        const {suppliers,...pack}=data;
        const feedApi=root.ktmPrivatePrices,climaApi=root.ktmClimastore;
        const [currentFeed,currentClima]=await Promise.all([feedApi.get('feed'),climaApi?.get()]);
        let schiessl,clima;
        if(!currentFeed&&suppliers.schiesslZip){
            const binary=atob(suppliers.schiesslZip),bytes=Uint8Array.from(binary,ch=>ch.charCodeAt(0));
            schiessl=await feedApi.importFile(new File([bytes],'DNEU5.zip',{type:'application/zip'}));
        }
        if(!currentClima?.length&&suppliers.climastoreCsv&&climaApi)clima=climaApi.parse(suppliers.climastoreCsv);
        if(scope()!==account)throw Error('Konto gewechselt. Bitte Datei erneut wählen.');
        if(schiessl && !await feedApi.get('feed') && scope()===account)await feedApi.set('feed',schiessl);
        if(clima && !(await climaApi.get())?.length && scope()===account)await climaApi.set(clima);
        if(scope()!==account)throw Error('Konto gewechselt. Bitte Datei erneut wählen.');
        await feedApi.set(key,pack);
        return pack;
    }
    function openPDF(doc){
        const bin=atob(doc.pdf), bytes=new Uint8Array(bin.length);
        for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
        const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
        const link=document.createElement('a');
        link.href=url;link.target='_blank';link.rel='noopener noreferrer';
        link.click();
        setTimeout(()=>URL.revokeObjectURL(url),120000);
    }
    async function mount(host){
        if(!host||host.dataset.ownCatalogMounted)return;
        host.dataset.ownCatalogMounted='true';
        host.innerHTML=`<section class="panel settings-form" style="margin-bottom:16px;">
          <div class="panel-title">Eigener Katalog · LG und Toshiba 2026/27</div>
          <p>Originalunterlagen und belegte Preiszeilen. Beigelegte Händlerlisten ergänzen nur fehlende lokale Listen. Das Paket bleibt privat in diesem Browser.</p>
          <div data-own-drop style="border:2px dashed var(--border,#b5c8cf);border-radius:8px;padding:12px;margin:12px 0;">
            <label for="ktmOwnCatalogFile"><strong>Katalogdatei auswählen</strong></label>
            <p style="margin:4px 0 10px;">Das angehängte Paket zuerst herunterladen. Danach ZIP, JSON oder TXT auswählen oder hier hineinziehen. Eine ZIP-Datei musst du nicht entpacken.</p>
            <input type="file" id="ktmOwnCatalogFile" accept=".zip,.json,.txt,application/zip,application/x-zip-compressed,application/json,text/plain" aria-describedby="ktmOwnCatalogStatus">
          </div>
          <p role="status" id="ktmOwnCatalogStatus" data-own-status>Eigener Katalog wird geladen …</p>
          <div class="toolbar" data-own-docs></div>
          <label data-own-search-label hidden>Modell / Artikelnummer suchen
             <input type="search" data-own-search placeholder="z. B. AA09SP.NS1">
          </label>
          <div data-own-price-list></div>
        </section>`;
        const $=s=>host.querySelector(s), input=$('#ktmOwnCatalogFile'),status=$('[data-own-status]'), term=$('[data-own-search]');
        let pack;
        const el=(tag,label)=>{const e=document.createElement(tag);e.textContent=label;return e;};
        function renderPrices(){
            const list=$('[data-own-price-list]');list.replaceChildren();
            const q=term.value.trim().toLowerCase();
            if(q.length<2)return;
            const hits=(pack?.prices||[]).filter(r=>[r.sku,r.name,r.manufacturer,r.supplier].some(x=>(x||'').toLowerCase().includes(q)));
            list.append(el('p',hits.length?hits.length+' Treffer'+(hits.length>40?' · erste 40 angezeigt':''):'Keine belegte Preiszeile gefunden.'));
            for(const r of hits.slice(0,40)){
                const p=el('div','');p.className='dup-item';
                p.append(el('span',r.manufacturer+' · '+r.sku+(r.name?' · '+r.name:'')),
                    el('strong',money.format(r.amount)+(r.basis==='net'?' netto':' brutto')+' / '+r.unit+
                    ' · '+r.supplier+(r.page?' · PDF S. '+r.page:'')));
                list.append(p);
            }
        }
        function render(data){
            pack=data;
            const docs=$('[data-own-docs]');docs.replaceChildren();
            for(const d of pack?.documents||[]){
                const b=el('button',d.brand+' · '+d.title);b.className='btn btn-sm btn-outline';b.type='button';
                b.addEventListener('click',()=>openPDF(d));docs.append(b);
            }
            $('[data-own-search-label]').hidden=!(pack?.prices?.length);
            status.textContent=pack?(pack.documents.length+' PDFs · '+pack.prices.length+' belegte Preiszeilen'):'In diesem Browser ist noch kein eigenes Katalogpaket geladen.';
            renderPrices();
        }
        term.addEventListener('input',renderPrices);
        async function take(file){
            if(!file||input.disabled)return;
            input.disabled=true;status.textContent='Lese '+file.name+' …';
            try{render(await importFile(file));}catch(e){status.textContent=e.message||'Katalogpaket konnte nicht geladen werden.';}
            finally{input.value='';input.disabled=false;}
        }
        input.addEventListener('change',()=>take(input.files[0]));
        const drop=$('[data-own-drop]');
        drop.addEventListener('dragover',e=>{e.preventDefault();e.dataTransfer.dropEffect='copy';});
        drop.addEventListener('drop',e=>{e.preventDefault();take(e.dataTransfer?.files?.[0]);});
        try{render(await get());}catch(e){status.textContent='Eigener Katalog konnte nicht gelesen werden.';}
    }
    const api={parse,mount,get,importFile};
    root.ktmOwnCatalog=api;
    if(typeof module!=='undefined')module.exports=api;
})(globalThis);
