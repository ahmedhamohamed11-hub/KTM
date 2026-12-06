/* Local product photos, with optional isolated photo-only team sync. */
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
      const req=indexedDB.open('ktm-local-product-photos-v1',2);
      req.onupgradeneeded=()=>{
        if(!req.result.objectStoreNames.contains('photos'))req.result.createObjectStore('photos');
        if(!req.result.objectStoreNames.contains('teamPending'))req.result.createObjectStore('teamPending');
      };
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
  async function write(rows,{keepExisting=false,remove=false,teamJob=null}={}){
    const d=await openDb();
    return new Promise((ok,fail)=>{
      const tx=d.transaction(teamJob?['photos','teamPending']:['photos'],'readwrite'), store=tx.objectStore('photos');
      if(teamJob)tx.objectStore('teamPending').put(teamJob,[teamJob.team,teamJob.key]);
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
  const teamKey='ktm-photo-team-access-v1';
  const teamEvent='ktm-photo-team-refresh';
  let teamAccess=null, listing=null, teamEpoch=0, refreshing=null, syncing=null, seeding=false, caption='';
  const teamCache=new Map(), teamRequests=new Map(), cloudKeys=new Map();
  try{const saved=localStorage.getItem(teamKey);if(/^[0-9a-f]{64}$/.test(saved||''))teamAccess=saved;}catch{}
  const repaint=()=>root.dispatchEvent(new Event(teamEvent));
  const refreshText=text=>{caption=text;repaint();};
  function cloudKey(k){
    if(!cloudKeys.has(k))cloudKeys.set(k,crypto.subtle.digest('SHA-256',new TextEncoder().encode(k))
      .then(result=>Array.from(new Uint8Array(result),n=>n.toString(16).padStart(2,'0')).join('')));
    return cloudKeys.get(k);
  }
  async function rpc(code,action,k=null,photo=null,expected=null){
    if(typeof sb==='undefined'||!sb)throw Error('Foto-Cloud nicht erreichbar.');
    const {data,error}=await sb.rpc('ktm_product_photo_v1',{p_code:code,p_action:action,p_key:k,
      p_image:photo?.dataUrl??null,p_label:imageLabel(photo?.label),p_expected:expected});
    if(error){
      if(error.code==='42501'){
        const denied=Error('Foto-Code ungültig oder gesperrt.');denied.invalidTeamCode=true;throw denied;
      }
      throw Error(error.code==='23514'?error.message:'Foto-Cloud nicht erreichbar oder Foto zu groß.');
    }
    return data;
  }
  async function pendingRows(team){
    const d=await openDb();
    return new Promise((ok,fail)=>{
      const req=d.transaction('teamPending').objectStore('teamPending').getAll(IDBKeyRange.bound([team,''],[team,'~']));
      req.onsuccess=()=>ok(req.result);req.onerror=()=>fail(req.error);
    });
  }
  async function finishJob(job, result){
    const d=await openDb();
    return new Promise((ok,fail)=>{
      const tx=d.transaction('teamPending','readwrite'), store=tx.objectStore('teamPending'), k=[job.team,job.key], req=store.get(k);
      req.onsuccess=()=>{
        const latest=req.result;
        if(!latest)return;
        if(latest.jobId===job.jobId){
          if(result.result==='conflict')store.put({...job,conflict:true},k);else store.delete(k);
        }else if(result.result==='saved'&&latest.expected===job.expected){
          store.put({...latest,expected:result.version},k);
        }
      };
      tx.oncomplete=()=>ok();tx.onabort=()=>fail(tx.error);
    });
  }
  async function loadTeam(){
    if(!teamAccess)return null;
    if(refreshing)return refreshing;
    const epoch=teamEpoch, code=teamAccess;
    const task=rpc(code,'list').then(info=>{
      if(epoch!==teamEpoch)return null;
      if(!info?.team||!info.photos)throw Error('Foto-Cloud nicht verfügbar.');
      const changed=!listing||JSON.stringify(listing.photos)!==JSON.stringify(info.photos);
      listing=info;
      if(changed)repaint();
      return info;
    });
    refreshing=task;
    try{return await task;}finally{if(refreshing===task)refreshing=null;}
  }
  let publicList=null, publicLoad=null, publicReadAt=0, sourceLoad=null;
  const publicCache=new Map(), publicRequests=new Map();
  async function readPublic(k=null){
    if(typeof sb==='undefined'||!sb)return null;
    const {data,error}=await sb.rpc('ktm_catalog_product_photo_v1',{p_key:k});
    return error?null:data;
  }
  async function loadPublic(){
    if(publicLoad)return publicLoad;
    if(Date.now()-publicReadAt<15000)return publicList;
    publicReadAt=Date.now();
    const task=readPublic().then(next=>{
      if(!next||typeof next!=='object'||Array.isArray(next))return publicList;
      const changed=JSON.stringify(publicList)!==JSON.stringify(next);
      publicList=next;
      if(changed)repaint();
      return next;
    }).catch(()=>publicList);
    publicLoad=task;
    try{return await task;}finally{if(publicLoad===task)publicLoad=null;}
  }
  async function fromPublic(id){
    const available=publicList||await loadPublic(), rev=available?.[id];
    if(!rev)return null;
    const cached=publicCache.get(id);
    if(cached?.version===rev)return cached;
    const reqId=id+rev;
    if(!publicRequests.has(reqId)){
      const task=readPublic(id).then(photo=>{
        if(!encodedBytes(photo?.dataUrl,4*MiB))return null;
        publicCache.set(id,photo);
        return photo;
      }).catch(()=>null).finally(()=>publicRequests.delete(reqId));
      publicRequests.set(reqId,task);
    }
    return await publicRequests.get(reqId)||cached||null;
  }
  function publicSources(){
    if(!sourceLoad){
      sourceLoad=fetch('/assets/catalog-photo-sources-v2.json',{credentials:'omit',referrerPolicy:'no-referrer'})
        .then(res=>res.ok?res.json():null).catch(()=>null);
    }
    return sourceLoad;
  }
  const onlineSource=v=>typeof v==='string'&&/^https:\/\//.test(v)?v:null;
  async function displayFallback(k,id){
    const shared=await fromPublic(id);
    if(shared)return shared;
    const own=await getDisplayed(k);
    if(own)return own;
    const row=(await publicSources())?.[id], src=onlineSource(row?.[0]);
    return src?{onlineSrc:src, label:imageLabel(row[1]), otherSrc:onlineSource(row[2])}:null;
  }
  async function shownPhoto(k){
    const id=await cloudKey(k);
    if(!teamAccess)return displayFallback(k,id);
    let current=listing;
    if(!current){try{current=await loadTeam();}catch{}}
    if(!current||!teamAccess||listing!==current)return displayFallback(k,id);
    const rev=current.photos[id], code=teamAccess, epoch=teamEpoch;
    // Keep an unsent local edit visible, including while offline.
    const d=await openDb();
    const pending=await new Promise((ok,fail)=>{
      const q=d.transaction('teamPending').objectStore('teamPending').get([current.team,id]);
      q.onsuccess=()=>ok(q.result);q.onerror=()=>fail(q.error);
    });
    if(pending&&!pending.conflict)return pending.photo;
    if(!rev)return displayFallback(k,id);
    const cached=teamCache.get(id);
    if(cached?.version===rev)return cached;
    const requestId=id+rev+epoch;
    if(!teamRequests.has(requestId)){
      const job=rpc(code,'get',id).then(photo=>{
        if(teamEpoch!==epoch)return null;
        if(photo&&encodedBytes(photo.dataUrl,4*MiB)){teamCache.set(id,photo);return photo;}
        return null;
      }).finally(()=>teamRequests.delete(requestId));
      teamRequests.set(requestId,job);
    }
    try{return await teamRequests.get(requestId)||displayFallback(k,id);}catch{return cached||displayFallback(k,id);}
  }
  async function syncPending(){
    if(syncing)return syncing;
    if(!teamAccess||!listing)return;
    const epoch=teamEpoch, code=teamAccess, info=listing;
    const task=(async()=>{
      try{
        const jobs=await pendingRows(info.team);
        for(const job of jobs){
          if(epoch!==teamEpoch)return;
          if(job.conflict)continue;
          const result=await rpc(code,job.public?'publish':'put',job.key,job.photo,job.expected);
          if(epoch!==teamEpoch)return;
          if(!['saved','conflict'].includes(result?.result))throw Error('Foto-Abgleich unvollständig.');
          await finishJob(job,result);
        }
        if(jobs.length){
          await loadTeam();
          const left=await pendingRows(info.team);
          refreshText(left.some(x=>x.conflict)?'Ein Foto wurde auf einem anderen Gerät geändert. Öffne „Foto“, um deine Version erneut zu speichern.':
            left.length?'Weitere Fotos warten auf den Abgleich.':'Neue Fotos sind im Team gespeichert.');
        }
      }catch{if(epoch===teamEpoch)refreshText('Ein Foto wartet auf den Abgleich. Deine Änderung bleibt auf diesem Gerät.');}
    })();
    syncing=task;
    try{await task;}finally{if(syncing===task)syncing=null;}
  }
  async function checkTeam(){
    if(!teamAccess||document.hidden||seeding)return;
    try{await loadTeam();await syncPending();}
    catch(e){if(e.invalidTeamCode&&listing){teamCache.clear();listing=null;repaint();}}
  }
  let attempt=0;
  async function connectFromLink(){
    const code=root.__ktmTakePhotoLink?.();
    delete root.__ktmTakePhotoLink;
    if(code==null)return;
    const turn=++attempt, epoch=teamEpoch;
    if(!code){showToast('Dieser Team-Foto-Link ist ungültig.','error');return;}
    try{
      const info=await rpc(code,'list');
      if(turn!==attempt||epoch!==teamEpoch)return;
      if(!info?.team||!info.photos)throw Error('Foto-Cloud nicht verfügbar.');
      localStorage.setItem(teamKey,code);
      ++teamEpoch;teamAccess=code;listing=info;teamCache.clear();refreshing=null;
      document.querySelector('[data-kmp-team-dialog]')?.closest('.modal-overlay')?.remove();
      refreshText('Team-Fotos verbunden.');
      showToast('Team-Fotos verbunden.','success');
      void syncPending();
    }catch(error){
      if(turn===attempt&&epoch===teamEpoch)showToast(error.invalidTeamCode
        ?'Dieser Team-Foto-Link ist nicht mehr gültig.'
        :'Fotozugang nicht verbunden. Bitte den Link mit Internetverbindung erneut öffnen.','error');
    }
  }
  const photoCheckMarkup=`<section class="ktm-photo-check" aria-label="Foto-Abgleich">
      <button type="button" class="btn btn-outline btn-sm" data-photo-check>Foto-Abgleich prüfen</button>
      <p data-photo-check-result role="status">Die Prüfung lädt nur den aktuellen Stand. Sie veröffentlicht keine Fotos.</p>
    </section>`;
  function bindPhotoCheck(modal){
    const button=modal.querySelector('[data-photo-check]'), result=modal.querySelector('[data-photo-check-result]');
    if(!button||!result)return;
    button.addEventListener('click',async()=>{
      if(button.disabled)return;
      button.disabled=true;result.textContent='Foto-Abgleich wird geprüft …';
      try{
        const code=teamAccess, epoch=teamEpoch;
        const [publicPhotos,sources,team]=await Promise.all([
          readPublic().catch(()=>null),publicSources(),code?rpc(code,'list').catch(()=>null):null
        ]);
        if(!modal.isConnected||epoch!==teamEpoch)return;
        const valid=o=>o&&typeof o==='object'&&!Array.isArray(o);
        const info=[
          valid(sources)?Object.keys(sources).length+' Bildzuordnungen im Online-Katalog.':'Online-Katalog konnte nicht gelesen werden.',
          valid(publicPhotos)?Object.keys(publicPhotos).length+' zusätzlich veröffentlichte Produktfotos.':'Öffentlicher Foto-Abgleich nicht erreichbar.',
          !code?'Dieses Gerät hat keinen privaten Fotozugang.':valid(team?.photos)?Object.keys(team.photos).length+' private Team-Fotos erreichbar.':'Privater Foto-Abgleich auf diesem Gerät nicht bestätigt.'
        ];
        result.textContent=info.join(' ');
      }catch{if(modal.isConnected)result.textContent='Foto-Abgleich gerade nicht erreichbar.';}
      finally{if(modal.isConnected)button.disabled=false;}
    });
  }
  function teamManager(onChange){
    if(document.querySelector('[data-kmp-team-dialog]'))return;
    if(!teamAccess){
      const modal=showModal('Team-Fotos',`
        <div data-kmp-team-dialog><p>Katalogfotos werden automatisch angezeigt. Private Team-Fotos erscheinen erst, wenn dieses Gerät über einen privaten Foto-Link verbunden wurde.</p>${photoCheckMarkup}</div>`);
      modal?.querySelector('.cancel-btn')?.replaceChildren('Schließen');
      if(modal)bindPhotoCheck(modal);
      return;
    }
    const modal=showModal('Team-Fotos',`
      <div data-kmp-team-dialog>
        <p data-team-message role="status"></p>
        <p>Neue freigegebene Produktfotos erscheinen automatisch im Online-Katalog. Vorhandene lokale Fotos kannst du bei Bedarf privat mit dem Team teilen. Dabei werden keine Team-Fotos überschrieben.</p>
        <label><input type="checkbox" data-team-rights> Ich darf die vorhandenen Fotos mit meinem Team teilen.</label>
        <button type="button" class="btn btn-primary" data-team-seed>Vorhandene Fotos teilen</button>
        <button type="button" class="btn btn-outline" data-team-disconnect>Dieses Gerät trennen</button>
        <p>Der private Link erlaubt Zugriff auf und Änderungen an Team-Fotos. Nur für eigene Geräte oder berechtigte Teammitglieder verwenden.</p>
        <button type="button" class="btn btn-outline" data-team-copy>Privaten Foto-Link kopieren</button>
        ${photoCheckMarkup}
      </div>`);
    if(!modal)return;
    modal.querySelector('.cancel-btn')?.replaceChildren('Schließen');
    const status=modal.querySelector('[data-team-message]'), seed=modal.querySelector('[data-team-seed]');
    bindPhotoCheck(modal);
    modal.querySelector('[data-team-copy]')?.addEventListener('click',async()=>{
      const code=teamAccess;
      if(!code||!navigator.clipboard?.writeText){status.textContent='Kopieren ist in diesem Browser nicht verfügbar.';return;}
      try{
        const link=new URL('/',location.origin);
        link.searchParams.set('team-fotos','1');link.hash='team-fotos='+code;
        await navigator.clipboard.writeText(link.href);
        if(modal.isConnected)status.textContent='Privater Foto-Link kopiert. Öffne ihn nur auf berechtigten Geräten.';
      }catch{if(modal.isConnected)status.textContent='Der Browser hat das Kopieren nicht erlaubt.';}
    });
    const disconnect=modal.querySelector('[data-team-disconnect]'), rights=modal.querySelector('[data-team-rights]');
    status.textContent=caption||'Dieses Gerät hat einen Fotozugang.';
    void loadTeam().then(info=>{if(info&&modal.isConnected&&!seeding)status.textContent='Mit Team-Fotos verbunden.';}).catch(e=>{status.textContent=e.message;});
    seed.disabled=true;
    rights.addEventListener('change',()=>{seed.disabled=!rights.checked||seeding;});
    disconnect.addEventListener('click',()=>{
      if(seeding)return;
      try{localStorage.removeItem(teamKey);}catch{return;}
      ++teamEpoch;teamAccess=null;listing=null;refreshing=null;teamCache.clear();
      modal.remove();refreshText('');onChange?.();
    });
    seed.addEventListener('click',async()=>{
      if(!rights.checked||seeding)return;
      seeding=true;seed.disabled=true;disconnect.disabled=true;
      const code=teamAccess, epoch=teamEpoch;
      try{
        const info=await loadTeam();
        if(!info||epoch!==teamEpoch)throw Error('Fotozugang nicht verbunden.');
        const rows=[], seen=new Set(), materials=await db.getAll('materials');
        let existing=0,bad=0;
        for(const m of materials){
          if(!eligible(m))continue;
          const k=key(m), photo=await getDisplayed(k);
          if(!photo)continue;
          const id=await cloudKey(k);
          if(seen.has(id))continue;
          seen.add(id);
          if(info.photos[id]){existing++;continue;}
          if(!/^data:image\/jpeg;base64,\/9j\//.test(photo.dataUrl)||photo.dataUrl.length>1600023){bad++;continue;}
          rows.push({id,photo});
        }
        let sent=0, processed=0, failed=0, cursor=0;
        status.textContent=rows.length+' Fotos werden mit dem Team geteilt …';
        await Promise.all(Array.from({length:4},async()=>{
          while(cursor<rows.length&&epoch===teamEpoch){
            const row=rows[cursor++];
            try{const result=await rpc(code,'seed',row.id,row.photo);
              if(result?.result==='saved')sent++;else if(result?.result==='exists')existing++;else failed++;
            }catch{failed++;}
            status.textContent=(++processed)+' von '+rows.length+' geprüft …';
          }
        }));
        await loadTeam();
        status.textContent=sent+' Fotos geteilt, '+existing+' bereits im Team.'+(failed||bad?' '+(failed+bad)+' nicht übertragen.':'');
        refreshText(status.textContent);onChange?.();
      }catch(e){status.textContent=e.message;}
      finally{seeding=false;seed.disabled=!rights.checked;disconnect.disabled=false;}
    });
  }
  if(typeof document!=='undefined'&&typeof root.setInterval==='function'&&!(typeof process!=='undefined'&&process.versions?.node)){
    void connectFromLink();
    root.setInterval(()=>{void loadPublic();void checkTeam();},25000);
    root.addEventListener('online',()=>{publicReadAt=0;void loadPublic();void checkTeam();});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden){void loadPublic();void checkTeam();}});
  }
  function buttonHtml(m){
    return eligible(m)?'<button type="button" class="btn btn-sm btn-outline" style="align-self:flex-start;margin:0 10px 8px" data-kmp-edit="'
      +escapeHtml(uid(m))+'" aria-label="Produktfoto für '+escapeHtml(m.name||m.articleNumber)+' verwalten">Foto</button>':'';
  }
  function thumbAttr(m){
    return eligible(m)?' data-kmp-thumb="'+escapeHtml(uid(m))+'"':'';
  }
  function previewImages(el){
    return [...el.querySelectorAll('img')].filter(img=>img.getAttribute('src')&&(!img.complete||img.naturalWidth>0));
  }
  function markZoom(el,m){
    const hasPhoto=previewImages(el).length>0;
    el.toggleAttribute('data-kmp-zoom',hasPhoto);
    if(hasPhoto){
      el.tabIndex=0;
      el.setAttribute('role','button');
      el.setAttribute('aria-haspopup','dialog');
      el.setAttribute('aria-label','Produktfoto vergrößern: '+String(m?.name||m?.articleNumber||'Produkt'));
    }else{
      for(const attr of ['tabindex','role','aria-haspopup','aria-label'])el.removeAttribute(attr);
    }
  }
  function openPhotoPreview(el,m){
    const sources=previewImages(el);
    if(!sources.length||document.querySelector('[data-kmp-lightbox]'))return;
    const dialog=document.createElement('dialog');
    dialog.className='ktm-photo-lightbox';
    dialog.dataset.kmpLightbox='';
    dialog.setAttribute('aria-labelledby','ktm-photo-preview-title');
    const header=document.createElement('div'), title=document.createElement('h2'), close=document.createElement('button');
    header.className='ktm-photo-lightbox-header';
    title.id='ktm-photo-preview-title';title.textContent=m?.name||m?.articleNumber||'Produktfoto';
    close.className='btn btn-sm btn-outline';close.type='button';close.textContent='Schließen';
    close.autofocus=true;close.addEventListener('click',()=>dialog.close());
    header.append(title,close);dialog.append(header);
    const gallery=document.createElement('div');gallery.className='ktm-photo-lightbox-gallery';
    for(const source of sources){
      const full=document.createElement('img');
      full.referrerPolicy='no-referrer';full.alt=source.alt||title.textContent;
      full.src=source.currentSrc||source.src;gallery.append(full);
    }
    dialog.append(gallery);
    const label=imageLabel(el.querySelector('.ktm-photo-series-tag')?.textContent);
    if(label){
      const caption=document.createElement('p');caption.className='ktm-photo-lightbox-caption';caption.textContent=label;dialog.append(caption);
    }
    dialog.addEventListener('click',event=>{if(event.target===dialog)dialog.close();});
    dialog.addEventListener('close',()=>{dialog.remove();if(el.isConnected&&el.hasAttribute('data-kmp-zoom'))el.focus();},{once:true});
    document.body.append(dialog);
    dialog.showModal();
  }
  function mount(host,materials,onChange){
    const byId=new Map(materials.map(m=>[uid(m),m]));
    const targets=host.querySelectorAll('[data-kmp-thumb]'), paintable=new Set(), paints=new WeakMap();
    host.__ktmPhotoEvents?.abort();
    const events=new AbortController();host.__ktmPhotoEvents=events;
    for(const el of targets){
      const material=byId.get(el.dataset.kmpThumb);
      markZoom(el,material);
      const zoom=e=>{
        if(e.type==='keydown'&&e.key!=='Enter'&&e.key!==' ')return;
        if(!previewImages(el).length)return;
        e.preventDefault();e.stopPropagation();
        openPhotoPreview(el,material);
      };
      el.addEventListener('click',zoom,{signal:events.signal});
      el.addEventListener('keydown',zoom,{signal:events.signal});
    }
    const paint=async el=>{
      try{
        const m=byId.get(el.dataset.kmpThumb);
        if(!eligible(m))return;
        paintable.add(el);
        const n=(paints.get(el)||0)+1;paints.set(el,n);
        const photo=await shownPhoto(key(m));
        if(!el.isConnected||paints.get(el)!==n)return;
        const src=encodedBytes(photo?.dataUrl,4*MiB)?photo.dataUrl:onlineSource(photo?.onlineSrc);
        if(!src){if(el.__ktmPhotoOriginal)el.replaceChildren(...el.__ktmPhotoOriginal);markZoom(el,m);return;}
        if(!el.__ktmPhotoOriginal)el.__ktmPhotoOriginal=[...el.childNodes];
        const img=document.createElement('img');img.referrerPolicy='no-referrer';img.alt=m.name||m.articleNumber;
        if(photo.onlineSrc)img.addEventListener('error',()=>{
          if(paints.get(el)===n){el.replaceChildren(...el.__ktmPhotoOriginal);markZoom(el,m);}
        },{once:true});
        img.src=src;el.replaceChildren(img);markZoom(el,m);
        if(onlineSource(photo.otherSrc)){
          const second=document.createElement('img');second.referrerPolicy='no-referrer';second.src=photo.otherSrc;
          second.alt='Zweites Gerät';img.style.width='50%';second.style.width='50%';
          second.addEventListener('error',()=>{second.remove();img.style.width='';},{once:true});
          el.append(second);
        }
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
    const importButton=host.querySelector('[data-kmp-import]');
    importButton?.addEventListener('click',()=>bulk(onChange));
    if(importButton&&!host.querySelector('[data-kmp-team]')){
      const button=document.createElement('button');button.type='button';button.className=importButton.className;
      button.dataset.kmpTeam='';button.textContent='Team-Fotos';importButton.after(button);
      button.addEventListener('click',()=>teamManager(onChange));
    }
    root.addEventListener(teamEvent,()=>{
      if(!host.isConnected){events.abort();return;}
      for(const el of paintable)void paint(el);
    },{signal:events.signal});
    if(teamAccess)void checkTeam();
  }
  async function edit(m,onChange){
    if(!eligible(m))return;
    if(document.querySelector('[data-kmp-editor]'))return;
    const accessAtOpen=teamAccess, share=Boolean(accessAtOpen);
    const modal=showModal('Produktfoto verwalten',`
      <div data-kmp-editor style="display:grid;gap:10px">
        <p><strong>${escapeHtml(m.name||m.articleNumber)}</strong><br>${escapeHtml(m.manufacturer+' · '+photoArticle(m))}</p>
        <p>Nur ein eigenes oder freigegebenes Bild verwenden, das genau zu dieser Artikelnummer passt.
          JPG, PNG oder WebP bis 15 MB. ${share?'Dieses neue Foto wird im Online-Katalog angezeigt. Bitte nur veröffentlichbare Produktfotos verwenden.':'Das Foto bleibt auf diesem Gerät.'}</p>
        <label>Bild auswählen <input type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" data-kmp-file></label>
        <canvas aria-label="Vorschau des Bildausschnitts" data-kmp-canvas hidden style="width:auto;max-width:100%;max-height:24vh;object-fit:contain"></canvas>
        <details data-kmp-crop hidden><summary>Bildausschnitt wählen</summary>
          <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px">
            ${['Links','Oben','Rechts','Unten'].map(label=>`<label>${label} abschneiden <input type="range" min="0" max="90" value="0" aria-label="${label} abschneiden" style="width:100%"></label>`).join('')}
          </div>
        </details>
        <label><input type="checkbox" data-kmp-confirm> Das Bild zeigt genau diesen Artikel, und ich darf es ${share?'im Online-Katalog veröffentlichen':'verwenden'}.</label>
        <p data-kmp-status aria-live="polite"></p>
        <button type="button" class="btn btn-outline" data-kmp-remove hidden>Lokales Foto entfernen</button>
      </div>`,async overlay=>{
        const state=overlay.querySelector('[data-kmp-status]');
        if(!image||!confirm.checked)return;
        try{
          const current=(await db.getAll('materials')).find(x=>uid(x)===uid(m));
          if(!eligible(current)||key(current)!==key(m))throw Error('Der Artikel wurde geändert. Bitte suche ihn erneut aus.');
          const target=await get(exchangeKey(key(m)))?exchangeKey(key(m)):key(m);
          const photo={dataUrl:jpeg(image,edges()),savedAt:new Date().toISOString()};
          let teamJob=null;
          if(share){
            if(teamAccess!==accessAtOpen)throw Error('Bitte das Foto nach erneutem Verbinden noch einmal öffnen.');
            const info=listing||await loadTeam();
            if(!info)throw Error('Team-Fotos sind nicht verbunden.');
            if(photo.dataUrl.length>1600023)throw Error('Bild zu groß für den Fotoabgleich. Bitte einen kleineren Ausschnitt wählen.');
            const id=await cloudKey(key(m)), old=(await pendingRows(info.team)).find(row=>row.key===id);
            teamJob={team:info.team,key:id,jobId:crypto.randomUUID(),photo,public:true,expected:old&&!old.conflict?old.expected:info.photos[id]??null};
          }
          await write([{key:target,photo}],{teamJob});
          overlay.remove();onChange?.();
          showToast(teamJob?'Foto gespeichert. Der Team-Abgleich läuft.':'Produktfoto auf diesem Gerät gespeichert.','success');
          if(teamJob)void syncPending();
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
        if(share)status.textContent+=' Lokales Entfernen ändert kein Team-Foto.';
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
