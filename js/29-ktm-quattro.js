/* Quattro: project-oriented draft + explicit material confirmation. */
(function(root){
  'use strict';
  const ODU='MU4R27.U42';
  const manufacturer='https://gscs-b2c.lge.com/open/downloadFile?fileId=VzhMNL7gZhOf7QvS9rUo8A#page=16';
  const models={'AA09SP.NS1':{class:9,nominal:2.5,label:'2,5 kW · LG AA09SP.NS1'},'AA12SP.NS1':{class:12,nominal:3.5,label:'3,5 kW · LG AA12SP.NS1'}};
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
    rooms:suggested.map(name=>({name,model:'AA09SP.NS1',length:'',comm:'',drain:'',duct:'',heat:root.ktmHeat?.emptyHeat()})),
    mains:'',mount:'bracket',materials:{},confirmed:false
  };}
  const normDim=v=>size(v).replace(/⁄/g,'/').replace(/,/,'.').replace(/(?:mm|zoll)$/,'');
  const fractions=/\b(?:1\/4|3\/8|1\/2|5\/8|3\/4|7\/8)\b/g;
  function matchedPipe(m,expected){
    const value=normDim(m.size);
    const target=expected==='1/4'?['1/4','6.35']:['3/8','9.52'];
    if(value)return target.includes(value);
    // Fall back only to a single explicit known dimension; never infer from a name alone.
    const normalized=clean(m.name).normalize('NFKC').replace(/⁄/g,'/');
    const dimensions=[...new Set(normalized.match(fractions)||[])];
    return dimensions.length===1&&dimensions[0]===expected;
  }
  function eligible(m,[id,,cat,want]){
    const path=key(m.category).split('/').map(x=>x.trim());
    const categoryOK=path.includes(key(cat))||(id==='duct'&&path.some(c=>/^kabelkanal|^kabelkanäl|^montagekanal/.test(c)))
      ||((id==='liquid'||id==='gas')&&path.some(c=>/^kupferrohr|^rohrsystem/.test(c)));
    if(!categoryOK)return false;
    if(want==='m'&&!meter(m)||want==='Stk'&&!['stk','set'].includes(root.ktmCatalogUnit(m.unit)))return false;
    if(id==='liquid')return matchedPipe(m,'1/4');
    if(id==='gas')return matchedPipe(m,'3/8');
    if(id==='comm')return /kommunikation|verbindungsleitung|steuerleitung/.test(key(m.name));
    if(id==='mains')return /zuleitung|installationskabel|\bnym\b/.test(key(m.name))&&!/kommunikation|verbindungsleitung|steuerleitung/.test(key(m.name));
    if(id==='drain')return /kondensat.*schlauch|schlauch/.test(key(m.name));
    if(id==='duct')return /kanal|duct/.test(key(m.name))&&!/bogen|deckel|endstuck|endstück|abschluss|verbinder|abzweig|kappe|winkel/.test(key(m.name));
    if(id==='bracket')return /konsole|standfuss|big foot|bodenkonsole/.test(key(m.name));
    return false;
  }
  function exactMultiArticle(materials,code){
    if(code!==ODU&&!Object.hasOwn(models,code))return null;
    const matches=materials.filter(m=>key(m.manufacturer)==='lg'&&clean(m.articleNumber).toUpperCase()===code);
    if(matches.length!==1||root.ktmCatalogUnit(matches[0].unit)!=='stk')return null;
    const kind=key(matches[0].bauart);
    return /klimaset|komplettset/.test(kind)||(/single[- ]?split/.test(kind)&&!/multi[- ]?split/.test(kind))?null:matches[0];
  }
  function rankMultiChecks(rooms,materials,checkCombination=root.ktmCheckQuattroCombination,readHeat=root.ktmHeat?.heatEstimate){
    if(typeof readHeat!=='function'||typeof checkCombination!=='function'||rooms.length!==4)return {state:'incomplete',options:[]};
    const capacity=rooms.map(r=>readHeat(r.heat));
    if(capacity.some(x=>!Number.isFinite(x)||x<=0))return {state:'incomplete',options:[]};
    if(!exactMultiArticle(materials,ODU))return {state:'catalogue',options:[]};
    const total=capacity.reduce((sum,n)=>sum+n,0);
    const validModels=Object.keys(models).filter(code=>exactMultiArticle(materials,code));
    const choices=capacity.map(need=>validModels.filter(code=>models[code].nominal+1e-8>=need));
    let options=[[]];
    for(const choicesForRoom of choices)options=options.flatMap(prefix=>choicesForRoom.map(code=>[...prefix,code]));
    options=options.flatMap(codes=>{
      const verified=checkCombination(codes.map(code=>models[code].class));
      if(!verified?.ok||!Number.isFinite(verified.rated)||verified.rated+1e-8<total)return [];
      return [{codes,rated:verified.rated,source:verified.source,nominal:codes.reduce((acc,code)=>acc+models[code].nominal,0)}];
    });
    options.sort((a,b)=>a.nominal-b.nominal||a.rated-b.rated||a.codes.join().localeCompare(b.codes.join()));
    return {state:options.length?'present':'none',options:options.slice(0,3)};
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
    const exact=code=>exactMultiArticle(materials,code);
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
  // Keep the offer quantity in metres. Only the purchase preview uses whole rods.
  function rodCount(need, rod){
    return need>0&&rod>0?Math.max(1,Math.ceil(need/rod-1e-8)):0;
  }
  function ductPlan(lines){
    const grouped=new Map();
    for(const l of lines){
      if(l.label!==partDefs[4][1]||l.unit!=='m'||!l.m||!(l.qty>0))continue;
      const id=String(l.m.id);
      if(!grouped.has(id))grouped.set(id,{m:l.m,need:0});
      grouped.get(id).need+=l.qty;
    }
    return [...grouped.values()].map(({m,need})=>{
      const rod=root.ktmCatalogUnit(m.unit)==='stange'&&Number(m.bundleLength)>0?Number(m.bundleLength):null;
      return {m,need,rod,count:rod?rodCount(need,rod):null};
    });
  }
  function priceChange(materials,id,expected,raw,reference,dd){
    const net=number(raw),source=clean(reference);
    if(!(net>=0.01&&net<=99999999.99)||!/^\d+(?:[.,]\d{1,2})?$/.test(clean(raw)))
      throw Error('Einen positiven Netto-Listenpreis mit maximal zwei Nachkommastellen eingeben.');
    if(!source||source.length>180||/[\r\n]/.test(source))throw Error('Eine Preisquelle angeben, z. B. Lieferant, Preisliste und Stand.');
    const m=materials.find(x=>String(x.id)===id);
    if(!m||root.ktmCatalogKey(m)!==expected||!key(m.unit)||root.ktmCatalogPrice(m,dd).known)
      throw Error('Der Artikel oder Preis hat sich geändert. Bitte nochmals prüfen.');
    if(materials.filter(x=>root.ktmCatalogKey(x)===expected).length!==1)
      throw Error('Mehrere gleiche Artikel gefunden. Preis zuerst im Materialstamm klären.');
    const now=new Date().toISOString();
    return {...m,sellingPrice:net,priceIncludesVat:false,_synced:false,updatedAt:now,
      notes:[m.notes,'Netto-Listenpreis: '+source+' (erfasst '+now.slice(0,10)+')'].filter(Boolean).join('\n')};
  }
  function saveMissingPrice(id,expected,raw,source,dd){
    return new Promise((resolve,reject)=>{
      const tx=db.db.transaction('materials','readwrite'), store=tx.objectStore('materials');
      const read=store.getAll();
      let error;
      tx.oncomplete=resolve;
      tx.onabort=()=>reject(error||tx.error||Error('Der Preis konnte nicht gespeichert werden.'));
      read.onsuccess=()=>{
        try{store.put(priceChange(read.result,id,expected,raw,source,dd));}
        catch(e){error=e;tx.abort();}
      };
    }).then(()=>{backgroundSyncPush().catch(e=>console.warn(e));});
  }
  const templateKey='_ktmQuattroTemplates';
  async function loadTemplates(){
    try{
      const data=JSON.parse(await getSetting(templateKey,'[]'));
      return Array.isArray(data)?data.filter(t=>t&&typeof t.name==='string'&&t.materials):[];
    }catch{return [];}
  }
  function publicState(s){return {rooms:s.rooms.map(({name,model,length,comm,drain,duct,heat})=>({name:clean(name),model,length,comm,drain,duct,heat})),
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
                  const geometry=root.ktmHeat?.heatGeometry(input.heat);
                  const dims=geometry?.hasSides&&geometry?.area?{length:number(input.heat.roomLength),width:number(input.heat.roomWidth)}:{};
                  if(geometry?.height)dims.height=geometry.height;
                  rooms.put({...(room||{}),...dims,id:groups[i],projectId:pid,name:clean(input.name),
                    tech:{...(room?.tech||{}),devManufacturer:'LG',devModel:input.model,pipeLength:number(input.length),
                      ...(root.ktmHeat?.heatHasInputs(input.heat)?{ktmHeatInputs:{...input.heat}}:{})},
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
  const workInProgress=new Map();
  async function render(currentId=null){
    const host=document.createElement('section');host.className='ktm-standard kq';
    contentArea.replaceChildren(host);
    host.innerHTML='<p>Projekt und Katalog werden geladen …</p>';
    let [customers,materials,dd,project,templates]=await Promise.all([db.getAll('customers'),db.getAll('materials'),getDealerDiscounts(),currentId?db.get('projects',currentId):null,loadTemplates()]);
    if(!host.isConnected||app.currentPage!=='calc'||app.ktmRoute?.mode!=='multi')return;
    const existing=project?.calcData?.quattro;
    const base=fresh();
    const routeKey=String(currentId??'new');
    const s=workInProgress.get(routeKey)||(existing?.input?{...base,...existing.input}:base);
    for(const r of s.rooms)r.heat={...root.ktmHeat.emptyHeat(),...r.heat};
    workInProgress.set(routeKey,s);
    if(project?.customerId)s.customerId=String(project.customerId);
    if(!s.customerId&&customers.length===0)s.mode='new';
    const E=escapeHtml;
    host.innerHTML='<div class="page-head"><div><h2>Schnellberechnung · Standardmontage</h2><p>Automatische Materialplanung derzeit für die geprüfte LG-Kombination mit vier Räumen. Für andere Anlagen Material direkt im Projekt wählen.</p></div><div class="ktm-std-actions">'+(project?'<button type="button" class="btn btn-outline" data-kq="newProject">Neues Quattro-Projekt</button>':'')+'</div></div>'+
      '<section class="panel"><label>Anlagentyp<select data-kq="system"><option value="single">Single-Split</option><option value="multi" selected>Multi-Split</option></select></label><h3>1. Kunde und Projekt</h3><div class="form-row"><div class="form-group"><label>Kunde</label><select data-kq="mode"><option value="existing">Bestehender Kunde</option><option value="new">Neuer Kunde</option></select></div><div class="form-group" data-kq-section="existing"><label>Bestehenden Kunden wählen</label><select data-kq="customerId"></select></div></div>'+
      '<div class="form-row" data-kq-section="new"><div class="form-group"><label>Vorname</label><input data-kq="first" autocomplete="given-name" maxlength="80"></div><div class="form-group"><label>Nachname</label><input data-kq="last" autocomplete="family-name" maxlength="80"></div></div>'+
      '<div class="form-group"><label>Projektname (optional)</label><input data-kq="title" maxlength="160" placeholder="Klima – Kundenname"></div></section>'+
      '<section class="panel"><h3>2. Vier Räume und Leitungswege</h3><p>Die Vorschläge sind frei änderbar. Die Streckenlänge wird für beide Kupferrohre und als Vorschlag für Kabel, Schlauch und Kanal verwendet. Andere Wege kannst du je Raum anpassen.</p><div class="kq-rooms"></div><div data-kq-suggestions aria-live="polite"></div></section>'+
      '<section class="panel"><h3>3. Außengerät · LG '+ODU+'</h3><p>Eigene Gruppe: Gerät, Zuleitung und Konsole. Kabeltyp und Montageart nach Baustelle wählen.</p><div class="form-row"><div class="form-group"><label>Länge der Zuleitung zum Außengerät (m)</label><input type="number" min="0.01" step="any" data-kq="mains" inputmode="decimal"></div><div class="form-group"><label>Aufstellung</label><select data-kq="mount"><option value="bracket">Konsole / Aufstellung aus Katalog</option><option value="skip">Keine Konsole erforderlich / separat</option></select></div></div>'+
      '<p><a href="'+manufacturer+'" target="_blank" rel="noopener noreferrer">LG-Montageunterlage: Grenzen der Leitungswege</a> · <a href="https://www.lg.com/content/dam/channel/wcms/es/business/climatizacion/buscador-documentacion/pdf/Tarifa_LG_2025_DIGITAL_baja.pdf#page=52" target="_blank" rel="noopener noreferrer">LG: Anschlüsse der Innengeräte</a></p></section>'+
      '<section class="panel"><h3>4. Standardmaterial und Preise</h3><details class="kq-template"><summary>Montagevorlagen</summary><p>Vorlagen gelten in diesem Browser. Sie speichern Artikel und Montageart, keine Kunden, Räume, Längen oder Preise.</p><div class="kq-materials"><label>Vorlage auswählen<select data-kq="template"></select></label><div class="ktm-std-actions"><button type="button" class="btn btn-outline" data-kq="templateUse">Vorlage anwenden</button><button type="button" class="btn btn-outline" data-kq="templateDelete">Löschen</button></div><label>Name für neue Vorlage<input data-kq="templateName" maxlength="60" placeholder="z. B. LG Quattro mit Wandkonsole"></label><div><button type="button" class="btn btn-outline" data-kq="templateSave">Als Vorlage speichern</button></div></div></details><div class="kq-materials"></div><p data-kq="status" aria-live="polite"></p><div class="kq-blockers" aria-live="polite"></div><div class="kq-prices"></div><div class="kq-duct"></div><div class="kq-preview"></div>'+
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
    f('newProject')?.addEventListener('click',()=>{workInProgress.delete('new');app.navigate('calc',null,{mode:'multi'});});
    f('system').addEventListener('change',e=>{if(e.target.value==='single')app.setCalculatorMode('single',currentId);});
    const zone=host.querySelector('.kq-rooms');
    const names=[...suggested,'Büro','Gästezimmer','Kinderzimmer 3','Zimmer 1','Zimmer 2','Zimmer 3','Zimmer 4'];
    zone.insertAdjacentHTML('beforeend','<datalist id="kqRoomNames">'+names.map(n=>'<option>'+E(n)+'</option>').join('')+'</datalist>');
    const refreshRoomHeat=[];
    for(let i=0;i<s.rooms.length;i++){
      const card=document.createElement('fieldset');
      card.className='kq-room';
      card.innerHTML='<legend>Zimmer '+(i+1)+'</legend><label>Raumname<input list="kqRoomNames" maxlength="60" data-kr="name"></label>'+
        root.ktmHeat.heatForm(s.rooms[i].heat,root.ktmHeat.heatHasInputs(s.rooms[i].heat))+
        '<label>Innengerät<select data-kr="model">'+Object.entries(models).map(([v,f])=>'<option value="'+v+'">'+E(f.label)+'</option>').join('')+'</select></label>'+
        '<label>Rohrstrecke ab Außengerät (m)<input type="number" min="0.01" max="25" step="any" inputmode="decimal" data-kr="length"></label>'+
        '<details><summary>Abweichende Wege je Material</summary>'+
        [['comm','Kommunikationskabel'],['drain','Kondensatschlauch'],['duct','Kabelkanal']].map(([k,t])=>'<label>'+t+' (m)<input type="number" min="0" step="any" inputmode="decimal" placeholder="wie Rohrstrecke" data-kr="'+k+'"></label>').join('')+
        '<small>0 = nicht übernehmen. Nur einsetzen, wenn das Material tatsächlich nicht nötig ist.</small></details>';
      for(const input of card.querySelectorAll('[data-kr]')){
        const k=input.dataset.kr;input.value=s.rooms[i][k]??'';
        input.addEventListener('input',()=>{s.rooms[i][k]=input.value;change();});
      }
      root.ktmHeat.bindHeat(card,s.rooms[i].heat,(_load,hint)=>{
        const update=()=>{
          const load=root.ktmHeat.heatEstimate(s.rooms[i].heat),nominal=models[s.rooms[i].model]?.nominal;
          hint.textContent=load!=null&&load>nominal?'Die gewählte Geräteklasse liegt unter dem Raum-Richtwert. Kombination und Leistung prüfen.':'';
        };
        refreshRoomHeat[i]=update;update();
        if(card.isConnected)change();
      });
      zone.append(card);
    }
    const pickHost=host.querySelector('.kq-template + .kq-materials');const pickFields={};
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
    let current,busy=false,priceView='',templateBusy=false,pending=false;
    const priceHost=host.querySelector('.kq-prices');
    const templateControl=f('template');
    function listTemplates(selected=''){
      templateControl.replaceChildren(new Option('Vorlage wählen …',''));
      for(const t of templates)templateControl.add(new Option(t.name,t.id));
      templateControl.value=selected;
    }
    listTemplates();
    host.querySelector('.kq-template').hidden=existing?.status==='ready';
    function templateButtons(){
      f('templateUse').disabled=templateBusy||!templateControl.value;
      f('templateDelete').disabled=templateBusy||!templateControl.value;
      f('templateSave').disabled=templateBusy;
    }
    templateControl.addEventListener('change',templateButtons);
    async function editTemplates(make){
      if(templateBusy)return;
      templateBusy=true;templateButtons();
      try{
        const {rows,selected}=make(await loadTemplates());
        await db.putLocalOnly('settings',{key:templateKey,value:JSON.stringify(rows)});
        templates=rows;listTemplates(selected);
        showToast(selected?'Montagevorlage gespeichert.':'Montagevorlage gelöscht.','success');
      }catch(e){showToast(e.message,'error');}
      finally{templateBusy=false;templateButtons();}
    }
    f('templateSave').addEventListener('click',()=>editTemplates(rows=>{
      const name=clean(f('templateName').value);
      if(!name||name.length>60)throw Error('Bitte einen Vorlagennamen eingeben.');
      if(rows.some(t=>key(t.name)===key(name)))throw Error('Eine Vorlage mit diesem Namen gibt es bereits.');
      const parts=Object.fromEntries(partDefs.filter(([id])=>id!=='bracket'||s.mount==='bracket')
        .flatMap(([id])=>current.pick[id].selected?[[id,String(current.pick[id].selected.id)]]:[]));
      if(!Object.keys(parts).length)throw Error('Bitte zuerst mindestens einen Artikel auswählen.');
      const id=generateUUID();
      return {rows:[...rows,{id,name,mount:s.mount,materials:parts}],selected:id};
    }));
    f('templateUse').addEventListener('click',()=>{
      const t=templates.find(x=>x.id===templateControl.value);
      if(!t)return;
      const missing=partDefs.filter(([id])=>t.materials[id]!=null&&!current.pick[id].opts.some(m=>String(m.id)===t.materials[id]));
      if(missing.length){showToast('Artikel aus der Vorlage nicht mehr im Katalog: '+missing.map(d=>d[1]).join(', ')+'. Nichts wurde geändert.','error');return;}
      s.mount=t.mount==='skip'?'skip':'bracket';f('mount').value=s.mount;
      s.materials={...s.materials,...t.materials};change();
      showToast('Vorlage angewendet. Bitte Materialwahl für dieses Projekt prüfen.','success');
    });
    f('templateDelete').addEventListener('click',async ()=>{
      const id=templateControl.value,t=templates.find(x=>x.id===id);
      if(t&&await showConfirm('Vorlage „'+E(t.name)+'“ löschen? Projekte bleiben unverändert.'))
        await editTemplates(rows=>({rows:rows.filter(x=>x.id!==id),selected:''}));
    });
    templateButtons();
    function drawPrices(){
      const missing=new Map();
      for(const l of current.lines){
        if(!l.m||root.ktmCatalogPrice(l.m,dd).known)continue;
        if(materials.filter(m=>root.ktmCatalogKey(m)===root.ktmCatalogKey(l.m)).length!==1)continue;
        missing.set(String(l.m.id),l.m);
      }
      const signature=JSON.stringify([...missing].map(([id,m])=>[id,root.ktmCatalogKey(m)]));
      if(priceView===signature)return;
      priceView=signature;
      priceHost.innerHTML=missing.size?'<h4>Fehlende Listenpreise · '+missing.size+' Artikel</h4><p>Einmal pro Artikel. Betrag netto in der Katalogeinheit eingeben, nicht pro Angebotsmeter. Speichert im Materialstamm; bestehende Angebote bleiben unverändert.</p>'+[...missing].map(([id,m])=>
        '<form class="kq-price" data-price-id="'+E(id)+'"><strong>'+E([m.name,m.articleNumber].filter(Boolean).join(' · '))+'</strong><div class="kq-materials"><label>Listenpreis netto (€ je '+E(m.unit)+')<input required inputmode="decimal" maxlength="12" name="net"></label><label>Preisquelle<input required name="source" maxlength="180" placeholder="z. B. Lieferantenliste, Stand …"></label></div><button type="submit" class="btn btn-outline">Listenpreis im Katalog speichern</button></form>'
      ).join(''):'';
    }
    priceHost.addEventListener('submit',async e=>{
      e.preventDefault();
      const form=e.target,id=form.dataset.priceId,m=materials.find(x=>String(x.id)===id);
      if(!m||committed||busy||pending)return;
      const typed=new Map([...priceHost.querySelectorAll('form')].map(x=>[x.dataset.priceId,[x.elements.net.value,x.elements.source.value]]));
      pending=true;form.querySelector('button').disabled=true;draw();
      try{
        await saveMissingPrice(id,root.ktmCatalogKey(m),form.elements.net.value,form.elements.source.value,dd);
        materials=await db.getAll('materials');
        if(!host.isConnected)return;
        change();
        for(const row of priceHost.querySelectorAll('form')){
          const last=typed.get(row.dataset.priceId);
          if(last)[row.elements.net.value,row.elements.source.value]=last;
        }
        showToast('Netto-Listenpreis im Katalog gespeichert.','success');
      }catch(error){showToast(error.message,'error');}
      finally{pending=false;form.querySelector('button').disabled=false;if(host.isConnected)draw();}
    });
    const committed=existing?.status==='ready';
    const multiSuggestions=host.querySelector('[data-kq-suggestions]');
    function renderMultiSuggestions(){
      const result=rankMultiChecks(s.rooms,materials);
      const header='<h4>Multi-Split · Kombinationen zur Prüfung</h4>';
      if(result.state==='incomplete'){
        multiSuggestions.innerHTML=header+'<p>Für Modellvorschläge die Kühllast für alle vier Räume schätzen.</p>';return;
      }
      if(result.state==='catalogue'){
        multiSuggestions.innerHTML=header+'<p>Das eindeutige LG-Außengerät '+ODU+' fehlt im eigenen Katalog. Keine Modellkombination geraten.</p>';return;
      }
      if(result.state==='none'){
        multiSuggestions.innerHTML=header+'<p>Keine aus dem eigenen Katalog belegte LG-Kombination erreicht die Raum-Richtwerte. Passende Geräte, gleichzeitige Last und Herstellerdaten prüfen.</p>';return;
      }
      multiSuggestions.innerHTML=header+'<p>Nennwerte zur Vorauswahl. Der LG-Tabellenwert gilt nur für die gesamte Kombination unter Prüfbedingungen, nicht je Raum. Preise und Leistung vor Übernahme prüfen.</p>'+
        '<ul>'+result.options.map(option=>'<li><strong>LG '+ODU+'</strong> · '+E(option.rated.toLocaleString('de-AT'))+' kW gesamt<ul>'+
          option.codes.map((code,i)=>'<li>'+E(clean(s.rooms[i].name)||'Zimmer '+(i+1))+': '+E(models[code].label)+'</li>').join('')+'</ul></li>').join('')+'</ul>';
    }
    function draw(){
      refreshRoomHeat.forEach(update=>update?.());
      renderMultiSuggestions();
      current=evaluate(s,materials,dd);
      for(const b of host.querySelectorAll('[data-kq-section]'))b.hidden=b.dataset.kqSection!==s.mode;
      pickFields.bracket.closest('label').hidden=s.mount!=='bracket';
      const cus=customers.find(c=>String(c.id)===s.customerId);
      const display=s.mode==='new'?[s.first,s.last].filter(Boolean).join(' '):[cus?.firstName,cus?.lastName].filter(Boolean).join(' ');
      if(!project)f('title').placeholder=display?'Klima – '+display:'Klima – Kundenname';
      f('status').textContent=committed?'Für dieses Projekt ist Quattro bereits übernommen.':[
        'Rohrstrecken gesamt: '+current.total.toLocaleString('de-AT')+' m.',
        current.compatible?.ok?'LG-Tabellenwert für diese Größenkombination: '+current.compatible.rated.toLocaleString('de-AT')+' kW gesamt. Keine Aussage zur Leistung je Raum.':'',
        (()=>{const loads=s.rooms.map(r=>root.ktmHeat.heatEstimate(r.heat));if(loads.some(n=>n==null))return '';
          const sum=loads.reduce((a,b)=>a+b,0);
          return 'Summe der Raum-Richtwerte: '+sum.toLocaleString('de-AT',{maximumFractionDigits:2})+' kW.'+
            (current.compatible?.ok&&sum>current.compatible.rated?' Die Summe liegt über dem LG-Tabellenwert. Gleichzeitige Kühllast und Auslegung prüfen.':'');})(),
        ...current.warnings
      ].filter(Boolean).join(' ');
      if(!committed){
        const blocked=new Map();
        for(const row of current.lines)if(row.problem)blocked.set(row.label,row.problem);
        const box=host.querySelector('.kq-blockers');
        box.innerHTML=blocked.size?'<p><strong>Vor der Übernahme fehlt:</strong></p><ul>'+[...blocked].map(([label,reason])=>'<li>'+E(label)+' · '+E(reason)+'</li>').join('')+'</ul><p>Artikel mit Stückeinheit brauchen für die Meterberechnung eine bestätigte Gebindeart und Länge. Preise und Einheiten werden nicht geschätzt.</p>':'';
      }
      for(const [id,x] of Object.entries(pickFields)){
        const {opts,selected}=current.pick[id];
        const ids=JSON.stringify(opts.map(m=>[m.id,m.name,m.size,m.articleNumber]));
        if(x.dataset.options!==ids){
          x.replaceChildren(new Option(opts.length?'Artikel wählen …':'Kein passender Artikel mit geeigneter Einheit', ''),
            ...opts.map(m=>new Option([m.name,m.articleNumber,m.size].filter(Boolean).join(' · '),String(m.id))));
          x.dataset.options=ids;
        }
        const value=String(selected?.id||'');
        if(x.value!==value)x.value=value;
      }
      if(!committed){
        drawPrices();
        const plans=ductPlan(current.lines);
        const metres=n=>n.toLocaleString('de-AT',{maximumFractionDigits:6});
        host.querySelector('.kq-duct').innerHTML=plans.length?'<h4>Kabelkanal: Angebot und Bestellung</h4><ul>'+plans.map(p=>
          '<li><strong>'+E([p.m.name,p.m.size].filter(Boolean).join(' · '))+'</strong><br>Angebot: '+E(metres(p.need))+' m Bedarf · Bestellung: '+(p.count?E(String(p.count))+(p.count===1?' Stange à ':' Stangen à ')+E(metres(p.rod))+' m':'keine Stangenumrechnung hinterlegt')+'</li>'
        ).join('')+'</ul><small>Die Stangenmenge ist eine Schätzung nach Gesamtmetern, ohne Zuschnittplan oder zusätzlichen Verschnitt.</small>':'';
      }
      host.querySelector('.kq-preview').innerHTML=current.groups.map((g,i)=>'<details><summary>'+E(g)+'</summary><ul>'+current.lines.filter(l=>l.group===i).map(l=>
        '<li>'+E(l.label)+(l.qty!=null?' · '+E(String(l.qty))+' '+E(l.unit):'')+(l.problem?' · <strong>'+E(l.problem)+'</strong>'+(l.m?.id!=null?' <button class="btn btn-sm btn-outline" type="button" data-kq-mat="'+E(String(l.m.id))+'">Preis im Materialstamm prüfen</button>':''):' · '+E(formatCurrency(l.price.saleGross))+' brutto je Einheit')+'</li>'
      ).join('')+'</ul></details>').join('');
      f('commit').disabled=busy||pending||committed||!current.ready||!s.confirmed;
      f('draft').disabled=busy||pending||committed||!current.namesValid;
      if(committed)for(const el of host.querySelectorAll('input,select:not([data-kq=system])'))el.disabled=true;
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
      if(busy||pending||committed)return;busy=true;draw();
      try{
        const id=await save(structuredClone(s),currentId,current,commit);
        workInProgress.delete(routeKey);
        showToast(commit?'Quattro-Material im Projekt gespeichert. Nichts wurde versendet.':'Quattro-Entwurf gespeichert. Kein Angebot wurde angelegt.','success');
        app.navigate('projects',id);
      }catch(e){showToast(e.message||'Projekt konnte nicht gespeichert werden.','error');}
      finally{busy=false;if(host.isConnected)draw();}
    });
    draw();
  }
  root.ktmQuattro={render,open,eligible,evaluate,suggested,manufacturer,priceChange,ductPlan,rodCount,rankMultiChecks,isDuct:m=>eligible(m,partDefs[4])};
  if(typeof module!=='undefined')module.exports=root.ktmQuattro;
})(globalThis);
