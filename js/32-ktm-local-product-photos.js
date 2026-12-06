/* Private product photos. This database is deliberately outside KTM account sync and export. */
(function(root){
  'use strict';
  const uid=m=>String(m.id);
  const clean=v=>String(v??'').trim();
  function photoArticle(m){
    const sku=clean(m?.articleNumber);
    if(sku)return sku;
    const brand=clean(m?.manufacturer),name=clean(m?.name);
    if(!brand||!name.toLowerCase().startsWith(brand.toLowerCase()+' '))return '';
    const candidate=name.slice(brand.length+1);
    // Only a whole, brand-prefixed technical model token; never convert prose, a job name or a service into a code.
    return /^(?=[A-Z0-9./+\-]*\d)[A-Z0-9][A-Z0-9./+\-]{3,119}$/i.test(candidate)?candidate:'';
  }
  const identity=m=>JSON.stringify([clean(m.manufacturer).toLowerCase(),photoArticle(m).toLowerCase()]);
  const skuEligible=m=>m&&clean(m.manufacturer)&&photoArticle(m);
  const fields=['name','category','size','manufacturer','articleNumber','unit'];
  const hasLocalIdentity=m=>m&&clean(m.id)&&clean(m.name)&&clean(m.category);
  const snapshot=m=>JSON.stringify(fields.map(f=>clean(m?.[f])));
  const eligible=m=>skuEligible(m)||hasLocalIdentity(m);
  const key=m=>JSON.stringify([uid(m),skuEligible(m)?identity(m):'material:'+snapshot(m)]);
  const imageLabel=label=>['Serienfoto','Beispielfoto'].includes(label)?label:null;
  const MiB=1024*1024;
  const dataPattern=/^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/i;
  let database;
  function openDb(){
    if(!database)database=new Promise((resolve,reject)=>{
      const req=indexedDB.open('ktm-local-product-photos-v1',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('photos');
      req.onerror=()=>reject(req.error);
      req.onsuccess=()=>{req.result.onversionchange=()=>{req.result.close();database=null;};resolve(req.result);};
    }).catch(error=>{database=null;throw error;});
    return database;
  }
  async function get(id){
    const d=await openDb();
    return new Promise((ok,fail)=>{
      const req=d.transaction('photos').objectStore('photos').get(id);
      req.onsuccess=()=>ok(req.result||null);
      req.onerror=()=>fail(req.error);
    });
  }
  async function write(rows,{keepExisting=false,remove=false}={}){
    const d=await openDb();
    return new Promise((ok,fail)=>{
      const tx=d.transaction('photos','readwrite'), store=tx.objectStore('photos');
      let changed=0;
      tx.oncomplete=()=>ok(changed);
      tx.onabort=()=>fail(tx.error||Error('Lokales Speichern fehlgeschlagen.'));
      for(const row of rows){
        if(remove){store.delete(row.key);changed++;continue;}
        const put=()=>{store.put(row.photo,row.key);changed++;};
        if(!keepExisting)put();
        else{
          const read=store.get(row.key);
          read.onsuccess=()=>{if(!read.result)put();};
        }
      }
    });
  }
  const exchangeKey=k=>'photo-pack-replacement:'+k;
  async function getDisplayed(k){return await get(exchangeKey(k))||await get(k);}
  function encodedBytes(data,limit){
    if(typeof data!=='string'||data.length>Math.ceil(limit/3)*4+64)return null;
    const match=data.match(dataPattern);
    if(!match||Math.floor(match[1].length*3/4)>limit+2)return null;
    return match[1];
  }
  function imageFrom(src){
    return new Promise((ok,fail)=>{
      const image=new Image();
      image.onload=()=>image.naturalWidth*image.naturalHeight>0&&image.naturalWidth*image.naturalHeight<=40e6
        ?ok(image):fail(Error('Bildauflösung zu groß (maximal 40 Megapixel).'));
      image.onerror=()=>fail(Error('Bild lässt sich nicht öffnen. Bitte JPG, PNG oder WebP wählen.'));
      image.src=src;
    });
  }
  function draw(canvas,img,edges,max){
    const [left,top,right,bottom]=edges.map(Number);
    const sx=Math.floor(img.naturalWidth*left/100), sy=Math.floor(img.naturalHeight*top/100);
    const sw=Math.floor(img.naturalWidth*(100-right)/100)-sx, sh=Math.floor(img.naturalHeight*(100-bottom)/100)-sy;
    if(sw<1||sh<1)throw Error('Der Bildausschnitt ist zu klein.');
    const ratio=Math.min(1,max/Math.max(sw,sh));
    canvas.width=Math.max(1,Math.round(sw*ratio));canvas.height=Math.max(1,Math.round(sh*ratio));
    const ctx=canvas.getContext('2d',{alpha:false});
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(img,sx,sy,sw,sh,0,0,canvas.width,canvas.height);
  }
  function jpeg(img,edges=[0,0,0,0]){
    const canvas=document.createElement('canvas');
    draw(canvas,img,edges,1200);
    return canvas.toDataURL('image/jpeg',.84);
  }
  function buttonHtml(m){
    return eligible(m)?'<button type="button" class="btn btn-sm btn-outline" style="align-self:flex-start;margin:0 10px 8px" data-kmp-edit="'
      +escapeHtml(uid(m))+'" aria-label="Produktfoto für '+escapeHtml(m.name||m.articleNumber)+' verwalten">Foto</button>':'';
  }
  function thumbAttr(m){
    return eligible(m)?' data-kmp-thumb="'+escapeHtml(uid(m))+'"':'';
  }
  function mount(host,materials,onChange){
    const byId=new Map(materials.map(m=>[uid(m),m]));
    const targets=host.querySelectorAll('[data-kmp-thumb]');
    const paint=async el=>{
      try{
        const m=byId.get(el.dataset.kmpThumb);
        if(!eligible(m))return;
        const photo=await getDisplayed(key(m));
        if(!el.isConnected||!encodedBytes(photo?.dataUrl,4*MiB))return;
        const img=document.createElement('img');img.src=photo.dataUrl;img.alt=m.name||m.articleNumber;
        el.replaceChildren(img);
        if(imageLabel(photo.label)){
          const tag=document.createElement('span');tag.className='ktm-photo-series-tag';tag.textContent=photo.label;
          el.append(tag);img.alt+=' · '+photo.label;
        }
      }catch(error){console.warn('Lokale Produktfoto-Anzeige nicht verfügbar.',error);}
    };
    host.__ktmPhotoObserver?.disconnect();
    if('IntersectionObserver' in root){
      const observer=new IntersectionObserver(entries=>{
        for(const entry of entries)if(entry.isIntersecting){observer.unobserve(entry.target);void paint(entry.target);}
      },{rootMargin:'100px'});
      targets.forEach(el=>observer.observe(el));host.__ktmPhotoObserver=observer;
    }else targets.forEach(el=>void paint(el));
    host.querySelectorAll('[data-kmp-edit]').forEach(btn=>btn.addEventListener('click',e=>{
      e.stopPropagation();
      void edit(byId.get(btn.dataset.kmpEdit),onChange);
    }));
    host.querySelector('[data-kmp-import]')?.addEventListener('click',()=>bulk(onChange));
  }
  async function edit(m,onChange){
    if(!eligible(m))return;
    if(document.querySelector('[data-kmp-editor]'))return;
    const modal=showModal('Produktfoto lokal verwalten',`
      <div data-kmp-editor style="display:grid;gap:10px">
        <p><strong>${escapeHtml(m.name||m.articleNumber)}</strong><br>${escapeHtml(m.manufacturer+' · '+photoArticle(m))}</p>
        <p>Nur ein eigenes oder freigegebenes Bild verwenden, das genau zu dieser Artikelnummer passt.
          JPG, PNG oder WebP bis 15 MB, auch ein Foto einer Katalogseite. Kein Upload in die Cloud.</p>
        <label>Bild auswählen <input type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" data-kmp-file></label>
        <canvas aria-label="Vorschau des Bildausschnitts" data-kmp-canvas hidden style="width:auto;max-width:100%;max-height:24vh;object-fit:contain"></canvas>
        <details data-kmp-crop hidden><summary>Bildausschnitt wählen</summary>
          <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px">
            ${['Links','Oben','Rechts','Unten'].map(label=>`<label>${label} abschneiden <input type="range" min="0" max="90" value="0" aria-label="${label} abschneiden" style="width:100%"></label>`).join('')}
          </div>
        </details>
        <label><input type="checkbox" data-kmp-confirm> Das Bild zeigt genau diesen Artikel, und ich darf es verwenden.</label>
        <p data-kmp-status aria-live="polite"></p>
        <button type="button" class="btn btn-outline" data-kmp-remove hidden>Lokales Foto entfernen</button>
      </div>`,async overlay=>{
        const state=overlay.querySelector('[data-kmp-status]');
        if(!image||!confirm.checked)return;
        try{
          const current=(await db.getAll('materials')).find(x=>uid(x)===uid(m));
          if(!eligible(current)||key(current)!==key(m))throw Error('Der Artikel wurde geändert. Bitte suche ihn erneut aus.');
          const target=await get(exchangeKey(key(m)))?exchangeKey(key(m)):key(m);
          await write([{key:target,photo:{dataUrl:jpeg(image,edges()),savedAt:new Date().toISOString()}}]);
          overlay.remove();onChange?.();
          showToast('Produktfoto auf diesem Browser gespeichert.','success');
        }catch(error){state.textContent=error.message||'Produktfoto konnte nicht gespeichert werden.';}
      });
    if(!modal)return;
    const status=modal.querySelector('[data-kmp-status]');
    const canvas=modal.querySelector('[data-kmp-canvas]');
    const crop=modal.querySelector('[data-kmp-crop]');
    const file=modal.querySelector('[data-kmp-file]');
    const confirm=modal.querySelector('[data-kmp-confirm]');
    const save=modal.querySelector('.save-btn');
    const remove=modal.querySelector('[data-kmp-remove]');
    const controls=[...crop.querySelectorAll('input')],edges=()=>controls.map(i=>i.value);
    let image=null, generation=0, cropOk=false;
    const enable=()=>{save.disabled=!image||!cropOk||!confirm.checked;};
    const redraw=()=>{
      if(!image)return;
      try{draw(canvas,image,edges(),560);cropOk=true;status.textContent='';}
      catch(e){cropOk=false;status.textContent=e.message;}
      enable();
    };
    enable();
    confirm.addEventListener('change',enable);
    controls.forEach(i=>i.addEventListener('input',redraw));
    file.addEventListener('change',async()=>{
      const next=file.files[0],turn=++generation;
      image=null;cropOk=false;confirm.checked=false;enable();crop.hidden=true;canvas.hidden=true;
      if(!next)return;
      if(!/^(?:image\/(?:jpeg|png|webp))$/i.test(next.type)||next.size>15*MiB){
        status.textContent='Bitte JPG, PNG oder WebP bis 15 MB wählen.';return;
      }
      const url=URL.createObjectURL(next);
      try{
        const decoded=await imageFrom(url);
        if(turn!==generation||!modal.isConnected)return;
        image=decoded;controls.forEach(i=>{i.value='0';});redraw();
        crop.hidden=false;canvas.hidden=false;
      }catch(error){if(turn===generation)status.textContent=error.message;}
      finally{URL.revokeObjectURL(url);}
    });
    let exchanged=false;
    try{
      exchanged=Boolean(await get(exchangeKey(key(m))));
      if(exchanged||await get(key(m))){
        remove.hidden=false;
        if(exchanged)remove.textContent='Vorheriges Foto wiederherstellen';
        status.textContent=exchanged?'Das frühere Foto bleibt lokal erhalten.':'Ein lokales Foto ist bereits vorhanden.';
      }
    }
    catch{status.textContent='Lokale Fotos sind in diesem Browser nicht verfügbar.';}
    remove.addEventListener('click',async()=>{
      if(remove.disabled)return;
      if(!await showConfirm(
          exchanged?'Dieses neue Bild zurücknehmen und das frühere Bild wieder anzeigen?':'Nur dieses lokale Foto entfernen? Das bisherige Katalogbild bleibt erhalten.',
          exchanged?{title:'Vorheriges Foto wiederherstellen',okText:'Wiederherstellen'}:{title:'Lokales Foto entfernen',okText:'Foto entfernen'}))return;
      remove.disabled=true;
      try{await write([{key:exchanged?exchangeKey(key(m)):key(m)}],{remove:true});modal.remove();onChange?.();}
      catch(error){status.textContent=error.message;remove.disabled=false;}
    });
  }
  function exactMatches(items,materials){
    const groups=new Map(), byId=new Map();
    for(const m of materials)if(hasLocalIdentity(m)){
      const id=uid(m);
      byId.set(id,byId.has(id)?null:m);
    }
    for(const m of materials)if(skuEligible(m)){
      const id=identity(m);
      if(!groups.has(id))groups.set(id,[]);
      groups.get(id).push(m);
    }
    const groupedCandidates=new Map();
    let skipped=0;
    for(const entry of items){
      if(!entry||!encodedBytes(entry.dataUrl,4*MiB)){skipped++;continue;}
      let matches=[];
      if(entry.materialSnapshot!==undefined){
        const m=byId.get(clean(entry.materialId));
        const raw=entry.materialSnapshot;
        if(m&&raw&&fields.every(f=>typeof raw[f]==='string')&&snapshot(m)===snapshot(raw)&&entry.label==='Beispielfoto')
          matches=[m];
      }else if(skuEligible(entry)){
        matches=(groups.get(identity(entry))||[]).filter(m=>entry.materialId==null||uid(m)===String(entry.materialId));
      }
      if(matches.length!==1){skipped++;continue;}
      const material=matches[0], k=key(material);
      if(!groupedCandidates.has(k))groupedCandidates.set(k,[]);
      groupedCandidates.get(k).push({entry,material});
    }
    const pending=[];
    for(const same of groupedCandidates.values()){
      if(same.length===1)pending.push(same[0]);
      else skipped+=same.length;
    }
    return {pending,skipped};
  }
  function bulk(onChange){
    if(document.querySelector('[data-kmp-pack]'))return;
    let pending=[],previewRows=[],skippedCount=0,generation=0;
    const modal=showModal('Produktfoto-Paket lokal laden',`
      <div data-kmp-pack>
        <p>Das Foto-Paket aus deinen Downloads wählen (JSON oder als TXT heruntergeladen). Die Zuordnung prüft Hersteller und Artikelnummer. Bei Material ohne eindeutige Nummer werden der konkrete Materialeintrag und seine Angaben geprüft.
          Doppelte und nicht eindeutige Treffer werden übersprungen. Nur Bilder ändern sich, keine Artikel oder Preise.</p>
        <label><input type="checkbox" data-kmp-replace disabled> Vorhandene Fotos durch dieses Paket ersetzen</label>
        <small>Frühere Bilder bleiben lokal erhalten. Unter „Foto“ kannst du sie wiederherstellen.</small>
        <input aria-label="JSON-Bildpaket auswählen" type="file" accept=".json,.txt,application/json,text/plain" data-kmp-json>
        <p data-kmp-pack-status aria-live="polite"></p><ul data-kmp-preview></ul>
        <label><input type="checkbox" data-kmp-pack-confirm> Ich habe die Zuordnung geprüft und darf diese Bilder verwenden.</label>
      </div>`, async overlay=>{
        if(!pending.length||!confirm.checked)return;
        const replacing=replace.checked;
        file.disabled=true;replace.disabled=true;confirm.disabled=true;save.disabled=true;
        try{
          const live=await db.getAll('materials');
          const matched=exactMatches(pending.map(x=>x.entry),live).pending;
          const byKey=new Map(matched.map(x=>[key(x.material),x.entry]));
          const rows=[];let failures=pending.length-matched.length, existing=0;
          for(const row of pending){
            if(byKey.get(key(row.material))!==row.entry)continue;
            try{
              const img=await imageFrom(row.entry.dataUrl);
              const baseKey=key(row.material), target=replacing?exchangeKey(baseKey):baseKey;
              if(!replacing&&await get(exchangeKey(baseKey))){failures++;continue;}
              if(replacing&&row.existing)existing++;
              rows.push({key:target,photo:{dataUrl:jpeg(img),savedAt:new Date().toISOString(),
                ...(imageLabel(row.entry.label)?{label:row.entry.label}:{})}});
            }catch{failures++;}
          }
          const n=await write(rows,{keepExisting:!replacing});
          overlay.remove();onChange?.();
          showToast(n+' Foto(s) lokal gespeichert'+(replacing?', davon '+existing+' vorhandene ersetzt':'')+
            ', '+(failures+rows.length-n)+' beim Speichern übersprungen.','success');
        }catch(error){status.textContent=error.message;file.disabled=false;replace.disabled=false;confirm.disabled=false;save.disabled=!confirm.checked||!pending.length;}
      });
    if(!modal)return;
    const status=modal.querySelector('[data-kmp-pack-status]'), preview=modal.querySelector('[data-kmp-preview]');
    const confirm=modal.querySelector('[data-kmp-pack-confirm]'),save=modal.querySelector('.save-btn');
    const file=modal.querySelector('[data-kmp-json]');
    const replace=modal.querySelector('[data-kmp-replace]');
    save.disabled=true;
    const render=()=>{
      pending=previewRows.filter(row=>replace.checked||!row.local);
      preview.replaceChildren();
      for(const row of pending){
        const li=document.createElement('li');
        const img=document.createElement('img');img.src=row.entry.dataUrl;img.alt='';
        img.loading='lazy';img.style.cssText='width:44px;height:36px;object-fit:contain;vertical-align:middle;margin-right:8px';
        const title=[row.material.manufacturer,photoArticle(row.material),row.material.name].filter(Boolean).join(' · ');
        li.append(img,document.createTextNode(title+(imageLabel(row.entry.label)?' · '+row.entry.label:'')+(replace.checked&&row.existing?' (ersetzt vorhandenes Foto)':'')));
        preview.append(li);
      }
      const skipped=skippedCount+previewRows.length-pending.length;
      const count=pending.filter(row=>row.existing).length;
      status.textContent=pending.length+' eindeutige Zuordnung(en), '+skipped+' übersprungen.'+
        (replace.checked?' '+count+' vorhandene Fotos werden ersetzt.':'');
      save.disabled=!confirm.checked||!pending.length;
    };
    confirm.addEventListener('change',()=>{save.disabled=!confirm.checked||!pending.length;});
    replace.addEventListener('change',()=>{confirm.checked=false;render();});
    file.addEventListener('change',async()=>{
      const selected=file.files[0],turn=++generation;
      pending=[];previewRows=[];skippedCount=0;
      confirm.checked=false;replace.checked=false;replace.disabled=true;save.disabled=true;preview.replaceChildren();status.textContent='';
      if(!selected)return;
      try{
        if(selected.size>25*MiB)throw Error('Bildpaket ist größer als 25 MB.');
        const contents=await selected.text();
        let pack;
        try{pack=JSON.parse(contents);}catch{throw Error('Das ist kein KTM-Foto-Paket. Bitte wähle das heruntergeladene KTM-Foto-Paket aus.');}
        if(pack?.version!==1||!Array.isArray(pack.items)||pack.items.length>500)
          throw Error('Ungültiges Bildpaket: Version 1, maximal 500 Bilder.');
        const matched=exactMatches(pack.items,await db.getAll('materials'));
        if(turn!==generation)return;
        const rows=await Promise.all(matched.pending.map(async row=>{
          const local=Boolean(await getDisplayed(key(row.material)));
          return {...row,local,existing:local||Boolean(row.material.image)};
        }));
        if(turn!==generation)return;
        previewRows=rows;skippedCount=matched.skipped;replace.disabled=!rows.length;
        render();
      }catch(error){if(turn===generation)status.textContent=error.message||'Bildpaket konnte nicht gelesen werden.';}
    });
  }
  root.ktmLocalProductPhotos={buttonHtml,thumbAttr,mount,exactMatches,get,getDisplayed,photoArticle};
})(globalThis);
