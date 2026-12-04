/* Quattro: project-oriented draft + explicit material confirmation. */
(function(root){
  'use strict';
  const ODU='MU4R27.U42';
  const manufacturer='https://gscs-b2c.lge.com/open/downloadFile?fileId=VzhMNL7gZhOf7QvS9rUo8A#page=16';
  const models={'AA09SP.NS1':{class:9,label:'2,5 kW · LG AA09SP.NS1'},'AA12SP.NS1':{class:12,label:'3,5 kW · LG AA12SP.NS1'}};
  const suggested=['Wohnzimmer','Schlafzimmer','Kinderzimmer 1','Kinderzimmer 2'];
  const partDefs=[
    ['liquid','Kupferrohr ¼″ (Flüssigkeit)','Kupfer & Rohrsysteme','m'],
    ['gas','Kupferrohr ⅜″ (Gas)','Kupfer & Rohrsysteme','m'],
    ['comm','Kommunikationskabel','Elektroinstallation','m'],
    ['drain','Kondensatschlauch','Kondensat','m'],
    ['duct','Kabelkanal','Kabelkanäle','m'],
    ['mains','Zuleitung zum Außengerät','Elektroinstallation','m'],
    ['bracket','Konsole / Aufstellung','Befestigung & Montage','Stk']
  ];
  const clean=s=>String(s??'').trim();
  const key=s=>clean(s).normalize('NFKC').toLowerCase().replace(/ß/g,'ss').replace(/\s+/g,' ');
  const number=s=>/^\d+(?:[.,]\d+)?$/.test(clean(s))?Number(clean(s).replace(',','.')):null;
  const size=s=>clean(s).normalize('NFKC').replace(/\s+/g,'').replace(/[“”′″"]/g,'');
  const meter=m=>root.ktmCatalogUnit(m.unit)==='m'||(['rolle','bund','stange','pack','paket','karton'].includes(root.ktmCatalogUnit(m.unit))&&Number(m.bundleLength)>0);
  const optionalLength=(v,defaultValue)=>clean(v)===''?defaultValue:number(v);
  function fresh(){return {
    mode:'existing',customerId:'',first:'',last:'',title:'',
    rooms:suggested.map(name=>({name,model:'AA09SP.NS1',length:'',comm:'',drain:'',duct:''})),
    mains:'',mount:'bracket',materials:{},confirmed:false
  };}
  function eligible(m,[id,,cat,want]){
    if(key(m.category)!==key(cat))return false;
    if(want==='m'&&!meter(m)||want==='Stk'&&!['stk','set'].includes(root.ktmCatalogUnit(m.unit)))return false;
    if(id==='liquid')return ['1/4','¼','1⁄4','6,35','6.35','6,35mm','6.35mm'].includes(size(m.size));
    if(id==='gas')return ['3/8','⅜','3⁄8','9,52','9.52','9,52mm','9.52mm'].includes(size(m.size));
    if(id==='comm')return /kommunikation|verbindungsleitung|steuerleitung/.test(key(m.name));
    if(id==='mains')return /zuleitung|installationskabel|\bnym\b/.test(key(m.name))&&!/kommunikation|verbindungsleitung|steuerleitung/.test(key(m.name));
    if(id==='drain')return /kondensat.*schlauch|schlauch/.test(key(m.name));
    if(id==='duct')return /kanal/.test(key(m.name))&&!/bogen|deckel|endstuck|endstück|abschluss|verbinder/.test(key(m.name));
    if(id==='bracket')return /konsole|standfuss|big foot|bodenkonsole/.test(key(m.name));
    return false;
  }
  function evaluate(s,materials,discounts={},checkCombination=root.ktmCheckQuattroCombination){
    const conflict=root.ktmCatalogConflicts(materials,discounts);
    const warnings=[],lines=[],groups=[];
    const pick={};
    const compatible=checkCombination?.(s.rooms.map(r=>models[r.model]?.class||0));
    if(!compatible?.ok)warnings.push('Diese vier Innengeräte stehen nicht als Kombination in der hinterlegten LG-Tabelle.');
    const lengths=s.rooms.map(r=>number(r.length));
    const total=lengths.reduce((sum,n)=>sum+(n||0),0);
    if(lengths.some(l=>l===null||l<=0||l>25))warnings.push('Pro Raum eine Leitungslänge größer 0 und höchstens 25 m eingeben.');
    if(total>70.00001)warnings.push('Die Rohrstrecken ergeben zusammen mehr als 70 m.');
    const names=s.rooms.map(r=>clean(r.name));
    const normalized=names.map(key);
    const namesValid=names.length===4&&names.every(n=>n.length>0&&n.length<=60)&&new Set(normalized).size===4&&!normalized.includes('aussengerät')&&!normalized.includes('aussengeraet');
    if(!namesValid)warnings.push('Vier verschiedene Raumnamen eingeben. „Außengerät“ ist reserviert.');
    for(const d of partDefs){
      const [id,,,unit]=d;
      const eligibleRows=materials.filter(m=>eligible(m,d));
      const unique=new Map();
      for(const m of eligibleRows)if(!unique.has(root.ktmCatalogKey(m)))unique.set(root.ktmCatalogKey(m),m);
      const opts=[...unique.values()];
      const chosen=s.materials[id];
      const proposed=opts.filter(m=>!conflict.has(root.ktmCatalogKey(m))&&root.ktmCatalogPrice(m,discounts,0,unit).known);
      const selected=chosen!=null?opts.find(m=>String(m.id)===String(chosen)):proposed.length===1?proposed[0]:null;
      pick[id]={opts,selected};
    }
    function line(group,label,m,unit,qty){
      if(qty===0)return;
      const p=m&&root.ktmCatalogPrice(m,discounts,0,unit);
      const problem=qty===null||qty<0||!Number.isFinite(qty)?'Menge fehlt':
        !m?'Katalogartikel fehlt oder ist nicht eindeutig':conflict.has(root.ktmCatalogKey(m))?'Preiswiderspruch':!p?.known||p.saleGross<=0?'gültiger Listenpreis fehlt':null;
      lines.push({group,label,m,unit,qty,price:problem?null:p,problem});
    }
    const exact=code=>{
      const matches=materials.filter(m=>key(m.manufacturer)==='lg'&&clean(m.articleNumber).toUpperCase()===code);
      return matches.length===1&&root.ktmCatalogUnit(matches[0].unit)==='stk'?matches[0]:null;
    };
    for(let i=0;i<4;i++){
      const r=s.rooms[i],base=lengths[i];
      groups.push(names[i]||'Zimmer '+(i+1));
      line(i,'Innengerät '+r.model,exact(r.model),'Stk',1);
      line(i,partDefs[0][1],pick.liquid.selected,'m',base);
      line(i,partDefs[1][1],pick.gas.selected,'m',base);
      line(i,partDefs[2][1],pick.comm.selected,'m',optionalLength(r.comm,base));
      line(i,partDefs[3][1],pick.drain.selected,'m',optionalLength(r.drain,base));
      line(i,partDefs[4][1],pick.duct.selected,'m',optionalLength(r.duct,base));
    }
    groups.push('Außengerät');
    line(4,'Außengerät LG '+ODU,exact(ODU),'Stk',1);
    line(4,partDefs[5][1],pick.mains.selected,'m',number(s.mains));
    if(s.mount==='bracket')line(4,partDefs[6][1],pick.bracket.selected,'Stk',1);
    return {warnings,lines,groups,pick,total,compatible,namesValid,ready:warnings.length===0&&lines.every(l=>!l.problem)};
  }
  function publicState(s){return {rooms:s.rooms.map(({name,model,length,comm,drain,duct})=>({name:clean(name),model,length,comm,drain,duct})),
    mains:s.mains,mount:s.mount,materials:{...s.materials}};}
  const planSignature=p=>JSON.stringify(p.lines.map(l=>[l.group,l.m?.id,l.qty,l.unit,l.price?.saleGross,l.price?.ekNet,l.problem]));
  async function save(s,currentId,rendered,commit){
    const materials=await db.getAll('materials'),dd=await getDealerDiscounts();
    const latest=evaluate(s,materials,dd);
    if(!latest.namesValid||commit&&(!s.confirmed||!latest.ready||planSignature(latest)!==planSignature(rendered)))
      throw Error('Raumnamen, Preise oder Kombination prüfen. Es wurde nichts übernommen.');
    const now=new Date().toISOString();
    let pid;
    await new Promise((resolve,reject)=>{
      const tx=db.db.transaction(['customers','projects','rooms','materials','projectMaterials'],'readwrite');
      const customers=tx.objectStore('customers'),projects=tx.objectStore('projects'),rooms=tx.objectStore('rooms'),pm=tx.objectStore('projectMaterials');
      const previous=currentId?projects.get(currentId):null;
      const oldRooms=currentId?rooms.index('projectId').getAll(currentId):null;
      const catalogue=tx.objectStore('materials').getAll();
      const cust=customers.getAll();
      let error;
      tx.onabort=()=>reject(error||tx.error||Error('Speichern abgebrochen.'));
      tx.oncomplete=resolve;
      cust.onsuccess=()=>{
        try {
          const old=previous?.result,meta=old?.calcData?.quattro;
          if(currentId&&!old)throw Error('Das Projekt wurde nicht gefunden.');
          if(meta?.status==='ready')throw Error('Dieses Quattro-Projekt ist bereits übernommen.');
          // Never repurpose rooms or materials of an already used project.
          if(currentId&&!meta&&(oldRooms.result.length||old.calcData))throw Error('Das vorhandene Projekt ist bereits eingerichtet. Bitte ein neues Quattro-Projekt anlegen.');
          if(commit){
            const inTx=evaluate(s,catalogue.result,dd);
            if(!inTx.ready||planSignature(inTx)!==planSignature(latest))throw Error('Katalog hat sich geändert. Bitte nochmals prüfen.');
          }
          let customer;
          const all=cust.result;
          if(old?.customerId){
            customer=all.find(c=>String(c.id)===String(old.customerId));
          }else if(s.mode==='new'){
            const first=clean(s.first),last=clean(s.last);
            if(!first||!last||first.length>80||last.length>80)throw Error('Vor- und Nachnamen des Kunden eingeben.');
            const matches=all.filter(c=>key(c.firstName)===key(first)&&key(c.lastName)===key(last));
            if(matches.length)throw Error('Ein Kunde mit diesem Namen ist bereits da. Bitte unter „Bestehender Kunde“ wählen.');
            customer={id:generateUUID(),firstName:first,lastName:last,createdAt:now,updatedAt:now,_synced:false};
            customers.add(customer);
          }else customer=all.find(c=>String(c.id)===String(s.customerId));
          if(!customer)throw Error('Bitte einen Kunden wählen.');
          pid=old?.id||generateUUID();
          const title=old?.title||clean(s.title)||('Klima – '+[customer.firstName,customer.lastName].filter(Boolean).join(' '));
          if(title.length>160)throw Error('Projektname ist zu lang.');
          const roomIds=meta?.roomIds||suggested.map(()=>generateUUID()),outdoorId=meta?.outdoorRoomId||generateUUID();
          const roomSnapshot=oldRooms?.result||[];
          const groups=[...roomIds,outdoorId];
          const duplicate=pm.index('projectId').getAll(pid);
          duplicate.onsuccess=()=>{
            try {
              if(duplicate.result.length)throw Error('Im Projekt sind schon Materialpositionen. Die Schnellrechnung überschreibt sie nicht.');
              for(let i=0;i<groups.length;i++){
                const room=roomSnapshot.find(x=>String(x.id)===String(groups[i]));
                if(i===4){
                  rooms.put({...(room||{}),id:groups[i],projectId:pid,name:'Außengerät',
                    tech:{...(room?.tech||{}),ktmQuattroOutdoor:true,devManufacturer:'LG',devModel:ODU},
                    createdAt:room?.createdAt||now,updatedAt:now,_synced:false});
                }else {
                  const input=s.rooms[i];
                  rooms.put({...(room||{}),id:groups[i],projectId:pid,name:clean(input.name),
                    tech:{...(room?.tech||{}),devManufacturer:'LG',devModel:input.model,pipeLength:number(input.length)},
                    createdAt:room?.createdAt||now,updatedAt:now,_synced:false});
                }
              }
              if(commit)for(const l of latest.lines){
                pm.add({id:generateUUID(),projectId:pid,materialId:l.m.id,roomId:groups[l.group],quantity:l.qty,
                  unit:l.unit,price:l.price.saleGross,priceIncludesVat:true,_ktmCatalogEkNet:l.price.ekNet,
                  note:'Quattro · '+l.label,size:l.m.size||'',createdAt:now,updatedAt:now,_synced:false});
              }
              const calcData={...(old?.calcData||{}),quattro:{version:1,status:commit?'ready':'draft',roomIds,outdoorRoomId:outdoorId,input:publicState(s),model:ODU,metres:latest.total}};
              projects.put({...(old||{}),id:pid,title,customerId:customer.id,status:old?.status||'Besichtigung',
                calcData,createdAt:old?.createdAt||now,updatedAt:now,_synced:false});
            }catch(e){error=e;tx.abort();}
          };
        }catch(e){error=e;tx.abort();}
      };
    });
    backgroundSyncPush().catch(e=>console.warn(e));
    return pid;
  }
  const open=(currentId=null)=>app.navigate('quattro',currentId);
  async function render(currentId=null){
    const host=document.createElement('section');host.className='ktm-standard kq';
    contentArea.replaceChildren(host);
    host.innerHTML='<p>Projekt und Katalog werden geladen …</p>';
    let [customers,materials,dd,project]=await Promise.all([db.getAll('customers'),db.getAll('materials'),getDealerDiscounts(),currentId?db.get('projects',currentId):null]);
    if(!host.isConnected)return;
    const existing=project?.calcData?.quattro;
    const base=fresh();
    const s=existing?.input?{...base,...existing.input}:base;
    if(project?.customerId)s.customerId=String(project.customerId);
    if(!s.customerId&&customers.length===0)s.mode='new';
    const E=escapeHtml;
    host.innerHTML='<div class="page-head"><div><h2>Schnellberechnung · Quattro</h2><p>Vier Räume. Ein eigener Materialbereich fürs Außengerät.</p></div><div class="ktm-std-actions"><button type="button" class="btn btn-outline" data-kq="back">Single-Split</button>'+(project?'<button type="button" class="btn btn-outline" data-kq="newProject">Neues Quattro-Projekt</button>':'')+'</div></div>'+
      '<section class="panel"><h3>1. Kunde und Projekt</h3><div class="form-row"><div class="form-group"><label>Kunde</label><select data-kq="mode"><option value="existing">Bestehender Kunde</option><option value="new">Neuer Kunde</option></select></div><div class="form-group" data-kq-section="existing"><label>Bestehenden Kunden wählen</label><select data-kq="customerId"></select></div></div>'+
      '<div class="form-row" data-kq-section="new"><div class="form-group"><label>Vorname</label><input data-kq="first" autocomplete="given-name" maxlength="80"></div><div class="form-group"><label>Nachname</label><input data-kq="last" autocomplete="family-name" maxlength="80"></div></div>'+
      '<div class="form-group"><label>Projektname (optional)</label><input data-kq="title" maxlength="160" placeholder="Klima – Kundenname"></div></section>'+
      '<section class="panel"><h3>2. Vier Räume und Leitungswege</h3><p>Die Vorschläge sind frei änderbar. Die Streckenlänge wird für beide Kupferrohre und als Vorschlag für Kabel, Schlauch und Kanal verwendet. Andere Wege kannst du je Raum anpassen.</p><div class="kq-rooms"></div></section>'+
      '<section class="panel"><h3>3. Außengerät · LG '+ODU+'</h3><p>Eigene Gruppe: Gerät, Zuleitung und Konsole. Kabeltyp und Montageart nach Baustelle wählen.</p><div class="form-row"><div class="form-group"><label>Länge der Zuleitung zum Außengerät (m)</label><input type="number" min="0.01" step="any" data-kq="mains" inputmode="decimal"></div><div class="form-group"><label>Aufstellung</label><select data-kq="mount"><option value="bracket">Konsole / Aufstellung aus Katalog</option><option value="skip">Keine Konsole erforderlich / separat</option></select></div></div>'+
      '<p><a href="'+manufacturer+'" target="_blank" rel="noopener noreferrer">LG-Montageunterlage: Grenzen der Leitungswege</a> · <a href="https://www.lg.com/content/dam/channel/wcms/es/business/climatizacion/buscador-documentacion/pdf/Tarifa_LG_2025_DIGITAL_baja.pdf#page=52" target="_blank" rel="noopener noreferrer">LG: Anschlüsse der Innengeräte</a></p></section>'+
      '<section class="panel"><h3>4. Standardmaterial und Preise</h3><div class="kq-materials"></div><p data-kq="status" aria-live="polite"></p><div class="kq-preview"></div>'+
      '<label class="ktm-std-confirm"><input type="checkbox" data-kq="confirm"> Gerätekombination, Leitungslängen, Höhenunterschiede, Material und Montage vor Ort geprüft.</label><div class="ktm-std-actions"><button type="button" class="btn btn-outline" data-kq="draft">Projekt als Entwurf speichern</button><button type="button" class="btn btn-primary" data-kq="commit">Material ins Projekt übernehmen</button></div></section>';
    const f=k=>host.querySelector('[data-kq='+k+']');
    const select=f('customerId');select.add(new Option('Kunden wählen …',''));
    for(const c of customers){
      const cn=[c.firstName,c.lastName].filter(Boolean).join(' ')||'Kunde';
      select.add(new Option(cn,String(c.id)));
    }
    for(const k of ['mode','customerId','first','last','title','mains','mount'])f(k).value=s[k]||'';
    if(project){f('title').value=project.title||'';f('title').readOnly=true;}
    if(project?.customerId){f('mode').disabled=true;select.disabled=true;}
    f('newProject')?.addEventListener('click',()=>app.navigate('quattro'));
    f('back').addEventListener('click',()=>app.navigate('calc',currentId));
    const zone=host.querySelector('.kq-rooms');
    const names=[...suggested,'Büro','Gästezimmer','Kinderzimmer 3','Zimmer 1','Zimmer 2','Zimmer 3','Zimmer 4'];
    zone.insertAdjacentHTML('beforeend','<datalist id="kqRoomNames">'+names.map(n=>'<option>'+E(n)+'</option>').join('')+'</datalist>');
    for(let i=0;i<s.rooms.length;i++){
      const card=document.createElement('fieldset');
      card.className='kq-room';
      card.innerHTML='<legend>Zimmer '+(i+1)+'</legend><label>Raumname<input list="kqRoomNames" maxlength="60" data-kr="name"></label>'+
        '<label>Innengerät<select data-kr="model">'+Object.entries(models).map(([v,f])=>'<option value="'+v+'">'+E(f.label)+'</option>').join('')+'</select></label>'+
        '<label>Rohrstrecke ab Außengerät (m)<input type="number" min="0.01" max="25" step="any" inputmode="decimal" data-kr="length"></label>'+
        '<details><summary>Abweichende Wege je Material</summary>'+
        [['comm','Kommunikationskabel'],['drain','Kondensatschlauch'],['duct','Kabelkanal']].map(([k,t])=>'<label>'+t+' (m)<input type="number" min="0" step="any" inputmode="decimal" placeholder="wie Rohrstrecke" data-kr="'+k+'"></label>').join('')+
        '<small>0 = nicht übernehmen. Nur einsetzen, wenn das Material tatsächlich nicht nötig ist.</small></details>';
      for(const input of card.querySelectorAll('[data-kr]')){
        const k=input.dataset.kr;input.value=s.rooms[i][k]??'';
        input.addEventListener('input',()=>{s.rooms[i][k]=input.value;change();});
      }
      zone.append(card);
    }
    const pickHost=host.querySelector('.kq-materials');const pickFields={};
    const first=evaluate(s,materials,dd);
    for(const [id,title,,,] of partDefs){
      const label=document.createElement('label');
      label.textContent=title+' ';
      const x=document.createElement('select');
      x.add(new Option('Artikel wählen …',''));
      for(const m of first.pick[id].opts)x.add(new Option([m.name,m.articleNumber,m.size].filter(Boolean).join(' · '),String(m.id)));
      x.value=String(first.pick[id].selected?.id||'');
      x.addEventListener('change',()=>{s.materials[id]=x.value;change();});
      pickFields[id]=x;label.append(x);pickHost.append(label);
    }
    let current,busy=false;
    const committed=existing?.status==='ready';
    function draw(){
      current=evaluate(s,materials,dd);
      for(const b of host.querySelectorAll('[data-kq-section]'))b.hidden=b.dataset.kqSection!==s.mode;
      pickFields.bracket.closest('label').hidden=s.mount!=='bracket';
      const cus=customers.find(c=>String(c.id)===s.customerId);
      const display=s.mode==='new'?[s.first,s.last].filter(Boolean).join(' '):[cus?.firstName,cus?.lastName].filter(Boolean).join(' ');
      if(!project)f('title').placeholder=display?'Klima – '+display:'Klima – Kundenname';
      f('status').textContent=committed?'Für dieses Projekt ist Quattro bereits übernommen.':[
        'Rohrstrecken gesamt: '+current.total.toLocaleString('de-AT')+' m.',
        current.compatible?.ok?'LG-Tabellenwert für diese Größenkombination: '+current.compatible.rated.toLocaleString('de-AT')+' kW gesamt. Keine Aussage zur Leistung je Raum.':'',
        ...current.warnings
      ].filter(Boolean).join(' ');
      for(const [id,x] of Object.entries(pickFields)){
        const value=String(current.pick[id].selected?.id||'');
        if(x.value!==value)x.value=value;
      }
      host.querySelector('.kq-preview').innerHTML=current.groups.map((g,i)=>'<details><summary>'+E(g)+'</summary><ul>'+current.lines.filter(l=>l.group===i).map(l=>
        '<li>'+E(l.label)+(l.qty!=null?' · '+E(String(l.qty))+' '+E(l.unit):'')+(l.problem?' · <strong>'+E(l.problem)+'</strong>'+(l.m?.id!=null?' <button class="btn btn-sm btn-outline" type="button" data-kq-mat="'+E(String(l.m.id))+'">Preis im Materialstamm prüfen</button>':''):' · '+E(formatCurrency(l.price.saleGross))+' brutto je Einheit')+'</li>'
      ).join('')+'</ul></details>').join('');
      f('commit').disabled=busy||committed||!current.ready||!s.confirmed;
      f('draft').disabled=busy||committed||!current.namesValid;
      if(committed)for(const el of host.querySelectorAll('input,select'))el.disabled=true;
    }
    function change(){s.confirmed=false;f('confirm').checked=false;draw();}
    for(const k of ['mode','customerId','first','last','title','mains','mount'])f(k).addEventListener('input',()=>{s[k]=f(k).value;change();});
    host.querySelector('.kq-preview').addEventListener('click',e=>{
      const trigger=e.target.closest('[data-kq-mat]');
      if(!trigger||committed)return;
      app.openMaterialModal(parseId(trigger.dataset.kqMat),{focusField:'matSellingPrice',skipNavigate:true,onSaved:async()=>{
        materials=await db.getAll('materials');if(host.isConnected)change();
      }});
    });
    f('confirm').addEventListener('change',()=>{s.confirmed=f('confirm').checked;draw();});
    for(const [button,commit] of [['draft',false],['commit',true]])f(button).addEventListener('click',async ()=>{
      if(busy||committed)return;busy=true;draw();
      try{
        const id=await save(structuredClone(s),currentId,current,commit);
        showToast(commit?'Quattro-Material im Projekt gespeichert. Nichts wurde versendet.':'Quattro-Entwurf gespeichert. Kein Angebot wurde angelegt.','success');
        app.navigate('projects',id);
      }catch(e){showToast(e.message||'Projekt konnte nicht gespeichert werden.','error');}
      finally{busy=false;if(host.isConnected)draw();}
    });
    draw();
  }
  root.ktmQuattro={render,open,eligible,evaluate,suggested,manufacturer};
  if(typeof module!=='undefined')module.exports=root.ktmQuattro;
})(globalThis);
