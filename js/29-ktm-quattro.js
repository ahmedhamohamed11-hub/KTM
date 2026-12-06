/* Quattro: project-oriented draft + explicit material confirmation. */
(function(root){
  'use strict';
  const mounting=root.ktmMounting||(typeof module!=='undefined'?require('./45-ktm-mount'):null);
  const electrical=root.ktmElectrical||(typeof module!=='undefined'?require('./46-ktm-electrical'):null);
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
  const meter=m=>root.ktmCatalogUnit(m.unit)==='m'||(['rolle','bund','stange','pack','paket','karton'].includes(root.ktmCatalogUnit(m.unit))&&Number(m.bundleLength)>0);
  const optionalLength=(v,defaultValue)=>clean(v)===''?defaultValue:number(v);
  const roomDraft=(name='')=>({name,model:'',length:'',comm:'',drain:'',duct:'',heat:root.ktmHeat?.emptyHeat()});
  function fresh(){return {
    mode:'existing',customerId:'',first:'',last:'',title:'',
    brand:'',outdoor:'',rooms:suggested.slice(0,2).map(roomDraft),mains:'',mount:'bracket',materials:{},confirmed:false
  };}
  const code=m=>clean(m?.articleNumber).toUpperCase();
  const platform=()=>root.ktmModelCombination;
  const legacy=s=>!Object.hasOwn(s,'brand');
  const active=m=>m&&m.id!=null&&!m._dn&&m.active!==false&&!m.archived&&!m.deletedAt;
  const positiveCapacity=m=>root.ktmSingleCapacity?.(m)||Number(clean(m?.size).replace(',','.').match(/^\d+(?:\.\d+)?/)?.[0])||0;
  function outdoorPorts(m){
    if(!active(m)||!code(m)||!/^klimageräte(?:\/|$)/i.test(clean(m.category)))return 0;
    const c=code(m), brand=key(m.manufacturer);
    const known=brand==='lg'&&platform()?.outdoor[c]?.[0];
    if(known)return known;
    const sku=brand==='lg'?c.match(/^MU([2-5])R\d+\.[A-Z0-9]+$/):
      brand==='daikin'?c.match(/^([2-5])MXM\d+[A-Z0-9]+$/):
      brand==='samsung'?c.match(/^AJ\d+TXJ([2-5])KG\/EU$/):null;
    const n=[m.name,m.bauart,m.notes].join(' ');
    if(sku)return Number(sku[1]);
    return /multi[- ]?(?:split[- ]?)?(?:au(?:ß|ss)en(?:gerät|einheit)|ag)\b/i.test(n)?
      Number(n.match(/(?:max\.?\s*|\()([2-5])\s*(?:IE|IG|Innengeräte)\b/i)?.[1])||0:0;
  }
  function outdoorOptions(materials,brand,count){
    const choices=materials.filter(m=>active(m)&&(!brand||key(m.manufacturer)===key(brand))&&outdoorPorts(m)>=count);
    const sizes=new Map();
    for(const m of choices){const k=key(m.manufacturer)+'|'+code(m);sizes.set(k,[...(sizes.get(k)||[]),m]);}
    return [...sizes.values()].filter(items=>items.length===1).map(items=>items[0]).sort((a,b)=>
      outdoorPorts(a)-outdoorPorts(b)||positiveCapacity(a)-positiveCapacity(b)||clean(a.name).localeCompare(clean(b.name),'de'));
  }
  const sources={
    lg:manufacturer,
    daikin:'https://www.daikin.eu/content/dam/Affiliates/DACE/DACE-AT/document-library/catalogues/ac/split/Daikin_Katalog_Split_SkyAir_2026.pdf#page=19',
    bosch:'https://www.bosch-homecomfort.com/web-etk/documents/doc?id=155806451#page=15',
    samsung:'https://samsung-climatesolutions.com/content/dam/dtnl-aem-samsung-seace/fr/fr-fr/documents/documentation-commerciale/fjm/SAMSUNG%20-%20Brochure%20Solutions%20Multsiplit%20%282026%20v4%29.pdf#page=5'
  };
  const makerInner=(m,maker,outer)=>{
    const c=code(m),o=code(outer);
    if(maker==='bosch')return !!({ '781.0002':1,'781.0004':1,'781.0006':1 })[c];
    if(maker==='samsung'){
      const model=c.match(/^AR(50|60)F(07|09|12|18|24)C1(?:BHN|AWN)\/EU$/);
      if(!model||!((model[1]==='50'&&c.includes('BHN'))||(model[1]==='60'&&c.includes('AWN'))))return false;
      if(model[2]==='18')return o!=='AJ040TXJ2KG/EU';
      if(model[2]==='24')return model[1]==='60'&&/^AJ(?:080|100)/.test(o);
      return true;
    }
    if(maker==='daikin'){
      if(/^(?:CTXM15A|FTXM(?:20|25|35)A|FTXP(?:20|25|35)N9|CVXM20B|FVXM(?:25|35)B)$/.test(c))return true;
      if(/^(?:FTXM(?:42|50)A|FVXM50B)$/.test(c))return !!o&&!['2MXM40A9','3MXM40A8'].includes(o);
      if(c==='FTXM60A')return ['2MXM68A8','3MXM68A8','4MXM68A8','4MXM80A8','5MXM90A8'].includes(o);
      if(c==='FTXM71A')return ['4MXM80A8','5MXM90A8'].includes(o);
    }
    return false;
  };
  function indoorOptions(materials,brand,outer){
    const maker=key(brand);
    if(!maker)return [];
    const candidates=materials.filter(m=>{
      if(!active(m)||!code(m)||key(m.manufacturer)!==maker||!/^klimageräte(?:\/|$)/i.test(clean(m.category))||outdoorPorts(m))return false;
      const n=[m.name,m.bauart,m.notes].join(' ');
      if(code(m).includes('+')||/(?:^|\s)(?:single[- ]?split|mono[- ]?split|komplett[- ]?set)\b/i.test(n))return false;
      if(maker==='lg')return Object.hasOwn(models,code(m))||!!platform()?.indoor[code(m)];
      if(['bosch','samsung','daikin'].includes(maker))return makerInner(m,maker,outer);
      return /(?:multi[- ]?(?:split[- ]?)?|fjm[- ]?)(?:innengerät|inneneinheit|ig)\b/i.test(n);
    });
    return candidates.filter(m=>candidates.filter(o=>code(o)===code(m)).length===1).sort((a,b)=>positiveCapacity(a)-positiveCapacity(b)||clean(a.name).localeCompare(clean(b.name),'de'));
  }
  function getDevices(s,materials){
    const prior=legacy(s);
    const brand=prior?'LG':s.brand;
    const outer=prior?exactMultiArticle(materials,ODU):outdoorOptions(materials,brand,s.rooms.length).find(m=>code(m)===s.outdoor);
    const inners=s.rooms.map(r=>prior?exactMultiArticle(materials,r.model):indoorOptions(materials,brand,outer).find(m=>code(m)===r.model));
    return {brand,outer,inners};
  }
  // Bosch DE/AT/LU Climate 5000 M planning guide pp. 13, 15, 16.
  // Nominal cooling for the tested configurations with only W 26 E indoors.
  const boschW26={'781.3001':[2,5.3,40],'781.3002':[3,7.9,60],'781.3003':[4,10.6,80],'781.3004':[5,12.3,80]};
  function verifiedLimits(devices,compat){
    if(compat?.ok&&compat.technical)return compat.technical;
    const c=code(devices.outer),maker=key(devices.brand);
    if(maker==='lg'&&c===ODU)return {branch:25,total:70,min:0};
    if(maker==='lg'&&c==='MU3R19.U23')return {branch:25,total:50,min:0};
    if(maker==='bosch'&&boschW26[c]&&devices.inners.every(m=>code(m)==='781.0002'))
      return {min:3,branch:25,total:boschW26[c][2]};
    return null;
  }
  function checkDevices(s,devices,checkCombination){
    if(!devices.outer||devices.inners.some(m=>!m))return {ok:false,reason:'Außengerät und ein passendes Innengerät je Zimmer auswählen.'};
    const codes=devices.inners.map(code);
    const b=key(devices.brand)==='bosch'&&boschW26[code(devices.outer)];
    if(b&&codes.length===b[0]&&codes.every(c=>c==='781.0002'))
      return {ok:true,rated:b[1],source:sources.bosch,reason:''};
    if(legacy(s)||code(devices.outer)===ODU&&codes.length===4&&codes.every(c=>Object.hasOwn(models,c))){
      const result=checkCombination?.(codes.map(c=>models[c]?.class||0));
      return {...result,reason:result?.ok?'':'Diese Kombination steht nicht in der hinterlegten LG-Tabelle.'};
    }
    const result=platform()?.check(devices.outer,devices.inners);
    return {...result,ok:result?.state==='verified',reason:result?.reason||'Kombination noch nicht belegt.'};
  }
  const exactPipes=devices=>!!devices.outer&&(
    key(devices.brand)==='lg'&&devices.inners.every(m=>m&&Object.hasOwn(models,code(m)))||
    key(devices.brand)==='bosch'&&!!boschW26[code(devices.outer)]&&devices.inners.every(m=>code(m)==='781.0002'));

  const installPrice=(m,d,u)=>root.ktmInstallMaterials.price(m,d,0,u);
  const matchedPipe=(m,dimension)=>root.ktmInstallMaterials.pipeDimension(m)===dimension;
  function eligible(m,[id,,cat,want]){
    const path=key(m.category).split('/').map(x=>x.trim());
    const categoryOK=path.includes(key(cat))||(id==='duct'&&path.some(c=>/^kabelkanal|^kabelkanäl|^montagekanal/.test(c)))
      ||((id==='liquid'||id==='gas')&&path.some(c=>/^kupferrohr|^rohrsystem/.test(c)));
    if(!categoryOK)return false;
    if(id==='bracket')return mounting.eligible(m);
    if(want==='m'&&!meter(m)||want==='Stk'&&!['stk','set'].includes(root.ktmCatalogUnit(m.unit)))return false;
    if(id==='liquid')return matchedPipe(m,'1/4');
    if(id==='gas')return matchedPipe(m,'3/8');
    if(id==='comm')return root.ktmInstallMaterials.commCandidate(m);
    if(id==='mains')return /zuleitung|installationskabel|\bnym\b/.test(key(m.name))&&!/kommunikation|verbindungsleitung|steuerleitung/.test(key(m.name));
    if(id==='drain')return /kondensat.*schlauch|schlauch/.test(key(m.name));
    if(id==='duct')return /kanal|duct/.test(key(m.name))&&!/bogen|deckel|endstuck|endstück|abschluss|verbinder|abzweig|kappe|winkel/.test(key(m.name));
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
  // Recommendations only use exact combinations already checked in the manufacturer tables.
  function recommendMulti(materials,loads,{brand='',outdoor='',discounts={},roomLengths=[]}={}){
    if(loads.length<2||loads.length>5||loads.some(n=>!Number.isFinite(n)||n<=0))return [];
    const total=loads.reduce((a,b)=>a+b,0);
    const conflicts=root.ktmCatalogConflicts(materials,discounts);
    const priced=m=>m&&root.ktmCatalogUnit(m.unit)==='stk'&&!root.ktmMaterialCatalog?.onRequest(m)&&
      !conflicts.has(root.ktmCatalogKey(m))&&installPrice(m,discounts,'Stk').listNet>0;
    const fits=[];
    for(const outer of outdoorOptions(materials,brand,loads.length).filter(priced)){
      const maker=key(outer.manufacturer), selected=code(outer);
      const selection=indoorOptions(materials,outer.manufacturer,outer).filter(priced);
      // The exact set is deliberately small. A catalogue listing alone is not a combination table.
      const exact=selection.map(m=>{
        const sku=code(m);
        const kw=maker==='lg'?models[sku]?.nominal:
          maker==='bosch'&&boschW26[selected]&&sku==='781.0002'?2.6:
          maker==='daikin'?({FTXM20A:2,FTXM25A:2.5,FTXM35A:3.5})[sku]:null;
        return {m,kw};
      }).filter(x=>Number.isFinite(x.kw)&&x.kw>0);
      if(!exact.length)continue;
      let viable=[[]];
      for(const need of loads)viable=viable.flatMap(tuple=>exact.filter(x=>x.kw+1e-8>=need).map(x=>[...tuple,x]));
      const seen=new Map();
      for(const tuple of viable){
        const rooms=tuple.map(x=>x.m);
        const devices={brand:outer.manufacturer,outer,inners:rooms};
        const checked=checkDevices({brand:devices.brand},devices,root.ktmCheckQuattroCombination);
        if(!checked.ok||!Number.isFinite(checked.rated)||checked.rated+1e-8<total)continue;
        const limits=verifiedLimits(devices,checked);
        if(limits&&(roomLengths.some(n=>n>0&&(n<limits.min||n>limits.branch))||
            roomLengths.reduce((a,b)=>a+(b||0),0)>limits.total+1e-8))continue;
        const canPlan=Boolean(limits&&(exactPipes(devices)||limits.liquid==='1/4'&&limits.gas==='3/8'));
        const options={outer,rooms,rated:checked.rated,source:checked.source,canPlan,nominal:tuple.reduce((a,x)=>a+x.kw,0)};
        const signature=rooms.map(code).sort().join();
        if(!seen.has(signature))seen.set(signature,options);
      }
      fits.push(...seen.values());
    }
    return fits.sort((a,b)=>
      (outdoor?Number(code(b.outer)===outdoor)-Number(code(a.outer)===outdoor):0)||
      Number(b.canPlan)-Number(a.canPlan)||
      a.nominal-b.nominal||a.rated-b.rated||
      outdoorPorts(a.outer)-outdoorPorts(b.outer)||
      positiveCapacity(a.outer)-positiveCapacity(b.outer)||
      code(a.outer).localeCompare(code(b.outer)));
  }
  function evaluate(s,materials,discounts={},checkCombination=root.ktmCheckQuattroCombination){
    const conflict=root.ktmCatalogConflicts(materials,discounts);
    const warnings=[],lines=[],groups=[];
    const pick={};
    const devices=getDevices(s,materials);
    const reference=electrical.reference(devices.outer);
    const electric=electrical.evaluate(materials,s.electrical,reference,{units:s.rooms.length,conflicts:conflict});
    warnings.push(...electric.issues);
    const compatible=checkDevices(s,devices,checkCombination);
    if(!compatible?.ok)warnings.push(compatible.reason);
    if(!legacy(s)&&compatible.ok){
      const loads=s.rooms.map(r=>root.ktmHeat?.heatEstimate(r.heat));
      if(loads.some(n=>n==null))warnings.push('Zuerst die Kühllast für alle Räume erfassen.');
      else if(loads.reduce((sum,n)=>sum+n,0)>compatible.rated+1e-8)warnings.push('Die Raum-Kühllast liegt über dem Tabellenwert der Kombination.');
    }
    const pipesKnown=compatible?.ok&&(exactPipes(devices)||(compatible.technical?.liquid==='1/4'&&compatible.technical?.gas==='3/8'));
    if(compatible?.ok&&!pipesKnown)warnings.push('Die Rohrmaße aller gewählten Geräte sind in KTM noch nicht eindeutig hinterlegt.');
    const lengths=s.rooms.map(r=>number(r.length));
    const total=lengths.reduce((sum,n)=>sum+(n||0),0);
    const knownLimits=verifiedLimits(devices,compatible);
    if(lengths.some(l=>l===null||l<=0))warnings.push('Pro Raum eine positive Leitungslänge eingeben.');
    if(knownLimits&&lengths.some(l=>l!=null&&(l<knownLimits.min||l>knownLimits.branch)))
      warnings.push('Einzelstrecke laut Hersteller: '+(knownLimits.min?knownLimits.min+'–':'max. ')+knownLimits.branch+' m.');
    if(knownLimits&&total>knownLimits.total+0.00001)
      warnings.push('Die Rohrstrecken ergeben zusammen mehr als '+knownLimits.total+' m.');
    if(!legacy(s)&&compatible?.ok&&!knownLimits)warnings.push('Die für dieses Außengerät erlaubten Leitungsgrenzen sind hier noch nicht belegt.');
    const names=s.rooms.map(r=>clean(r.name));
    const normalized=names.map(key);
    const namesValid=names.length>=2&&names.length<=5&&names.every(n=>n.length>0&&n.length<=60)&&new Set(normalized).size===names.length&&!normalized.includes('aussengerät')&&!normalized.includes('aussengeraet');
    if(!namesValid)warnings.push('Zwei bis fünf verschiedene Raumnamen eingeben. „Außengerät“ ist reserviert.');
    for(const d of partDefs){
      const [id,,,unit]=d;
      const isPipe=id==='liquid'||id==='gas';
      const eligibleRows=isPipe&&!pipesKnown?[]:materials.filter(m=>active(m)&&eligible(m,d));
      if(id==='mains'&&s.electrical){
        // New calculations propose only the requested section. A model's specified
        // cable type is a further constraint, not a permission to install.
        for(let i=eligibleRows.length-1;i>=0;i--){
          const m=eligibleRows[i];
          if(!electrical.cable(m)||reference?.requireRubber&&!electrical.rubber(m))eligibleRows.splice(i,1);
        }
        for(const m of materials)if(active(m)&&meter(m)&&electrical.cable(m)&&(!reference?.requireRubber||electrical.rubber(m))&&!eligibleRows.includes(m))eligibleRows.push(m);
      }
      const unique=new Map();
      for(const m of eligibleRows)if(!unique.has(root.ktmCatalogKey(m)))unique.set(root.ktmCatalogKey(m),m);
      const price=m=>installPrice(m,discounts,id==='bracket'?m.unit:unit);
      const opts=[...unique.values()].filter(m=>!isPipe||price(m).listNet>0&&!conflict.has(root.ktmCatalogKey(m)));
      const chosen=s.materials[id];
      const proposed=opts.filter(m=>!conflict.has(root.ktmCatalogKey(m))&&price(m).listNet>0);
      const dimension=id==='liquid'?'1/4':id==='gas'?'3/8':null;
      const preferred=dimension?root.ktmInstallMaterials.preferredPipe(proposed,dimension,price,s.copperPreferences):id==='drain'?root.ktmInstallMaterials.preferredDrain(proposed):id==='comm'?root.ktmInstallMaterials.preferredComm(proposed):id==='mains'?electrical.preferredCable(proposed,reference):null;
      const selected=chosen!=null?opts.find(m=>String(m.id)===String(chosen))||(id==='bracket'?mounting.resolveLegacy(chosen,opts,materials):null):preferred||(proposed.length===1?proposed[0]:null);
      pick[id]={opts,selected};
    }
    function line(group,label,m,unit,qty,netOverride){
      if(qty===0)return;
      const p=m&&(label===partDefs[2][1]?root.ktmInstallMaterials.communicationPrice(m,discounts,0,unit):
        installPrice(electrical.applyLaborPrice(m,netOverride),discounts,unit));
      const problem=qty===null||qty<0||!Number.isFinite(qty)?'Menge fehlt':
        !m?'Katalogartikel fehlt oder ist nicht eindeutig':conflict.has(root.ktmCatalogKey(m))?'Preiswiderspruch':!p?.known||p.saleGross<=0?'gültiger Listenpreis fehlt':null;
      lines.push({group,label,m,unit,qty,price:problem?null:p,problem});
    }
    for(let i=0;i<s.rooms.length;i++){
      const r=s.rooms[i],base=lengths[i];
      groups.push(names[i]||'Zimmer '+(i+1));
      line(i,'Innengerät '+r.model,devices.inners[i],'Stk',1);
      line(i,partDefs[0][1],pick.liquid.selected,'m',base);
      line(i,partDefs[1][1],pick.gas.selected,'m',base);
      line(i,partDefs[2][1],pick.comm.selected,'m',optionalLength(r.comm,base));
      line(i,partDefs[3][1],pick.drain.selected,'m',optionalLength(r.drain,base));
      line(i,partDefs[4][1],pick.duct.selected,'m',optionalLength(r.duct,base));
    }
    groups.push('Außengerät');
    const outside=s.rooms.length;
    line(outside,'Außengerät '+[devices.brand,code(devices.outer)].filter(Boolean).join(' '),devices.outer,'Stk',1);
    line(outside,partDefs[5][1],pick.mains.selected,'m',number(s.mains));
    if(s.electrical&&number(s.mains)>0&&!s.electrical.cableVerified)warnings.push('Kabeltyp und Querschnitt für Gerät und Verlegeart bestätigen lassen.');
    for(const x of electric.rows)line(outside,x.label,x.part,x.unit,x.qty,x.netOverride);
    if(s.mount==='bracket'){const mount=pick.bracket.selected;line(outside,partDefs[6][1],mount,mount?.unit||'Stk',mounting.quantity(mount));}
    return {warnings,lines,groups,pick,total,compatible,namesValid,devices,electric,ready:warnings.length===0&&lines.every(l=>!l.problem)};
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
    brand:s.brand,outdoor:s.outdoor,mains:s.mains,mount:s.mount,materials:{...s.materials},electrical:{...s.electrical}};}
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
          if(meta?.status==='ready')throw Error('Dieses Multi-Split-Projekt ist bereits übernommen.');
          // Never repurpose rooms or materials of an already used project.
          if(currentId&&!meta&&(oldRooms.result.length||old.calcData))throw Error('Das vorhandene Projekt ist bereits eingerichtet. Bitte ein neue Multi-Split-Berechnung anlegen.');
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
          const oldIds=meta?.roomIds||[];
          if(oldIds.length&&oldIds.length!==s.rooms.length&&(oldRooms?.result||[]).length)
            throw Error('Dieser alte Entwurf hat bereits gespeicherte Räume. Für eine andere Zimmerzahl bitte eine neue Berechnung starten.');
          const roomIds=s.rooms.map((_,i)=>oldIds[i]||generateUUID()),outdoorId=meta?.outdoorRoomId||generateUUID();
          const roomSnapshot=oldRooms?.result||[];
          const groups=[...roomIds,outdoorId];
          const duplicate=pm.index('projectId').getAll(pid);
          duplicate.onsuccess=()=>{
            try {
              if(duplicate.result.length)throw Error('Im Projekt sind schon Materialpositionen. Die Schnellrechnung überschreibt sie nicht.');
              if(commit)for(let i=0;i<groups.length;i++){
                const room=roomSnapshot.find(x=>String(x.id)===String(groups[i]));
                if(i===s.rooms.length){
                  rooms.put({...(room||{}),id:groups[i],projectId:pid,name:'Außengerät',
                    tech:{...(room?.tech||{}),ktmQuattroOutdoor:true,ktmSupplyExisting:number(s.mains)===0,devManufacturer:latest.devices.brand,devModel:code(latest.devices.outer)},
                    createdAt:room?.createdAt||now,updatedAt:now,_synced:false});
                }else {
                  const input=s.rooms[i];
                  const geometry=root.ktmHeat?.heatGeometry(input.heat);
                  const dims=geometry?.hasSides&&geometry?.area?{length:number(input.heat.roomLength),width:number(input.heat.roomWidth)}:{};
                  if(geometry?.height)dims.height=geometry.height;
                  rooms.put({...(room||{}),...dims,id:groups[i],projectId:pid,name:clean(input.name),
                    tech:{...(room?.tech||{}),devManufacturer:latest.devices.brand,devModel:input.model,pipeLength:number(input.length),
                      ...(root.ktmHeat?.heatHasInputs(input.heat)?{ktmHeatInputs:{...input.heat}}:{})},
                    createdAt:room?.createdAt||now,updatedAt:now,_synced:false});
                }
              }
              if(commit)for(const l of latest.lines){
                pm.add({id:generateUUID(),projectId:pid,materialId:l.m.id,roomId:groups[l.group],quantity:l.qty,
                  unit:l.unit,price:l.price.saleGross,priceIncludesVat:true,_ktmCatalogEkNet:l.price.ekNet,
                  note:'Multi-Split · '+l.label,size:l.m.size||'',createdAt:now,updatedAt:now,_synced:false});
              }
              const calcData={...(old?.calcData||{}),quattro:{version:2,status:commit?'ready':'draft',roomIds,outdoorRoomId:outdoorId,input:publicState(s),model:s.outdoor,metres:latest.total}};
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
    let [customers,materials,dd,project,templates,copperPreferences]=await Promise.all([db.getAll('customers'),db.getAll('materials'),getDealerDiscounts(),currentId?db.get('projects',currentId):null,loadTemplates(),root.ktmInstallMaterials.readCopperPreferences()]);
    if(!host.isConnected||app.currentPage!=='calc'||app.ktmRoute?.mode!=='multi')return;
    const existing=project?.calcData?.quattro;
    const base=fresh();
    const routeKey=String(currentId??'new');
    const saved=existing?.input;
    const s=workInProgress.get(routeKey)||(saved?{...base,...saved,
      brand:saved.brand??'LG',outdoor:saved.outdoor??existing.model??ODU}:base);
    if(existing?.status!=='ready')s.electrical={montage:true,...s.electrical};
    for(const r of s.rooms)r.heat={...root.ktmHeat.emptyHeat(),...r.heat};
    s.copperPreferences=copperPreferences;
    workInProgress.set(routeKey,s);
    if(project?.customerId)s.customerId=String(project.customerId);
    if(!s.customerId&&customers.length===0)s.mode='new';
    const E=escapeHtml;
    host.innerHTML='<div class="page-head"><div><h2>Schnellberechnung</h2><p>Zimmer → Geräte → Montage</p></div><div class="ktm-std-actions">'+(project?'<button type="button" class="btn btn-outline" data-kq="newProject">Neue Multi-Split-Berechnung</button>':'')+'</div></div>'+
      '<section class="panel"><label>Anlagentyp<select data-kq="system"><option value="single">Single-Split</option><option value="multi" selected>Multi-Split</option></select></label><h3>Kunde und Projekt</h3><div class="form-row"><div class="form-group"><label>Kunde</label><select data-kq="mode"><option value="existing">Bestehender Kunde</option><option value="new">Neuer Kunde</option></select></div><div class="form-group" data-kq-section="existing"><label>Bestehenden Kunden wählen</label><select data-kq="customerId"></select></div></div>'+
      '<div class="form-row" data-kq-section="new"><div class="form-group"><label>Vorname</label><input data-kq="first" autocomplete="given-name" maxlength="80"></div><div class="form-group"><label>Nachname</label><input data-kq="last" autocomplete="family-name" maxlength="80"></div></div>'+
      '<div class="form-group"><label>Projektname (optional)</label><input data-kq="title" maxlength="160" placeholder="Klima – Kundenname"></div></section>'+
      '<section class="panel"><h3>1. Zimmer und Kühllast</h3><label>Zimmer / Innengeräte<select data-kq="roomCount">'+[2,3,4,5].map(n=>'<option>'+n+'</option>').join('')+'</select></label><div class="kq-rooms"></div></section>'+
      '<section class="panel" data-kq-stage="units"><h3>2. Marke und Geräte</h3><p data-kq-load aria-live="polite"></p><div data-kq-suggestions aria-live="polite"></div><div class="kq-materials"><label>Marke<select data-kq="brand"></select></label><label>Außengerät<select data-kq="outdoor"></select></label></div><div class="kq-materials" data-kq-indoors></div></section>'+
      '<section class="panel" data-kq-stage="paths"><h3>3. Leitungswege und Außengerät</h3><div class="kq-materials" data-kq-paths></div><h4>Außengerät</h4><div class="form-row"><div class="form-group"><label>Länge der Zuleitung zum Außengerät (m, 0 = Bestand)</label><input type="number" min="0" step="any" data-kq="mains" inputmode="decimal" placeholder="0 = Bestand"></div><div class="form-group"><label>Aufstellung</label><select data-kq="mount"><option value="bracket">Konsole / Aufstellung aus Katalog</option><option value="skip">Keine Konsole erforderlich / separat</option></select></div></div>'+
      '<div data-kq-mains-article></div><div data-kq-electrical></div><details><summary>Geräteunterlage</summary><p data-kq-source></p></details></section>'+
      '<section class="panel" data-kq-stage="materials"><h3>4. Standardmaterial und Preise</h3><details class="kq-template"><summary>Montagevorlagen</summary><p>Vorlagen gelten in diesem Browser. Sie speichern Artikel und Montageart, keine Kunden, Räume, Längen oder Preise.</p><div class="kq-materials"><label>Vorlage auswählen<select data-kq="template"></select></label><div class="ktm-std-actions"><button type="button" class="btn btn-outline" data-kq="templateUse">Vorlage anwenden</button><button type="button" class="btn btn-outline" data-kq="templateDelete">Löschen</button></div><label>Name für neue Vorlage<input data-kq="templateName" maxlength="60" placeholder="z. B. LG Quattro mit Wandkonsole"></label><div><button type="button" class="btn btn-outline" data-kq="templateSave">Als Vorlage speichern</button></div></div></details><div class="kq-materials"></div><div class="ktm-std-total" data-kq-total aria-live="polite"></div><details class="ktm-quick-fold"><summary>Leistungs- und Leitungsdaten</summary><p data-kq-tech></p></details><p data-kq="status" aria-live="polite"></p><div class="kq-blockers" aria-live="polite"></div><div class="kq-prices"></div><details class="ktm-quick-fold"><summary>Kabelkanal: Kaufmenge</summary><div class="kq-duct"></div></details><div class="kq-preview"></div>'+
      '<label class="ktm-std-confirm"><input type="checkbox" data-kq="confirm"> Gerätekombination, Leitungslängen, Höhenunterschiede, Material und Montage vor Ort geprüft.</label><div class="ktm-std-actions"><button type="button" class="btn btn-outline" data-kq="draft">Projekt als Entwurf speichern</button><button type="button" class="btn btn-primary" data-kq="commit">Material ins Projekt übernehmen</button></div></section><div data-kq-draft-host></div>';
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
    host.querySelector('[data-kq-draft-host]').append(f('draft'));
    f('roomCount').value=String(s.rooms.length);
    f('roomCount').addEventListener('change',()=>{
      const count=Number(f('roomCount').value);
      if(![2,3,4,5].includes(count)||count===s.rooms.length)return;
      s.rooms=Array.from({length:count},(_,i)=>s.rooms[i]||roomDraft(suggested[i]||('Zimmer '+(i+1))));
      s.outdoor='';resetElectricChecks();
      if(s.electrical){delete s.electrical.montagePreset;delete s.electrical.montageNet;}
      s.confirmed=false;render(currentId);
    });
    const zone=host.querySelector('.kq-rooms');
    const names=[...suggested,'Büro','Gästezimmer','Kinderzimmer 3','Zimmer 1','Zimmer 2','Zimmer 3','Zimmer 4'];
    zone.insertAdjacentHTML('beforeend','<datalist id="kqRoomNames">'+names.map(n=>'<option>'+E(n)+'</option>').join('')+'</datalist>');
    const refreshRoomHeat=[];
    for(let i=0;i<s.rooms.length;i++){
      const card=document.createElement('fieldset');
      card.className='kq-room';
      card.innerHTML='<legend>Zimmer '+(i+1)+'</legend><label>Raumname<input list="kqRoomNames" maxlength="60" data-kr="name"></label>'+
        root.ktmHeat.heatForm(s.rooms[i].heat,true);
      const path=document.createElement('fieldset');
      path.className='kq-room';
      path.innerHTML='<legend data-kq-room-title></legend>'+
        '<label>Rohrstrecke ab Außengerät (m)<input type="number" min="0.01" step="any" inputmode="decimal" data-kr="length"></label>'+
        '<details><summary>Abweichende Wege je Material</summary>'+
        [['comm','Kommunikationskabel'],['drain','Kondensatschlauch'],['duct','Kabelkanal']].map(([k,t])=>'<label>'+t+' (m)<input type="number" min="0" step="any" inputmode="decimal" placeholder="wie Rohrstrecke" data-kr="'+k+'"></label>').join('')+
        '<small>0 = nicht übernehmen. Nur einsetzen, wenn das Material tatsächlich nicht nötig ist.</small></details>';
      path.querySelector('[data-kq-room-title]').textContent=s.rooms[i].name||'Zimmer '+(i+1);
      host.querySelector('[data-kq-paths]').append(path);
      for(const input of [...card.querySelectorAll('[data-kr]'),...path.querySelectorAll('[data-kr]')]){
        const k=input.dataset.kr;input.value=s.rooms[i][k]??'';
        input.addEventListener('input',()=>{s.rooms[i][k]=input.value;change();});
      }
      const model=document.createElement('label');
      model.append(document.createTextNode('Innengerät · '));
      const title=document.createElement('span');title.dataset.kqModelRoom=String(i);model.append(title);
      const control=document.createElement('select');control.dataset.kr='model';control.dataset.kqModel=String(i);
      control.addEventListener('change',()=>{s.rooms[i].model=control.value;change();});
      model.append(control);host.querySelector('[data-kq-indoors]').append(model);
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
    const mountCaption=(m,id)=>[m.name,m.articleNumber,m.size,id==='bracket'?(mounting.quantity(m)+' '+m.unit+' je Außengerät'):''].filter(Boolean).join(' · ');
    const pickHost=host.querySelector('.kq-template + .kq-materials');const pickFields={};
    const first=evaluate(s,materials,dd);
    for(const [id,title,,,] of partDefs){
      const label=document.createElement('label');
      label.textContent=title+' ';
      const x=document.createElement('select');
      x.add(new Option('Artikel wählen …',''));
      for(const m of first.pick[id].opts)x.add(new Option(mountCaption(m,id),String(m.id)));
      x.value=String(first.pick[id].selected?.id||'');
      x.addEventListener('change',async()=>{
        s.materials[id]=x.value;if(id==='mains'&&s.electrical)s.electrical.cableVerified=false;change();
        if(id!=='gas'&&id!=='liquid')return;
        const chosen=current.pick[id].selected;
        if(!chosen)return;
        try{
          await root.ktmInstallMaterials.rememberInstallPipe(id==='liquid'?'1/4':'3/8',chosen);
          s.copperPreferences=await root.ktmInstallMaterials.readCopperPreferences();
        }catch(e){if(host.isConnected)showToast('Rohrstandard konnte nicht gespeichert werden.', 'error');}
      });
      pickFields[id]=x;label.append(x);(id==='mains'?host.querySelector('[data-kq-mains-article]'):pickHost).append(label);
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
      if(s.electrical&&t.materials.mains!=null&&String(current.pick.mains.selected?.id)!==t.materials.mains)s.electrical.cableVerified=false;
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
    function setOpts(select,rows,empty,value){
      const signature=JSON.stringify([empty,rows]);
      if(select.dataset.options!==signature){select.replaceChildren(new Option(empty,''),...rows.map(([text,id])=>new Option(text,id)));select.dataset.options=signature;}
      if(select.value!==value)select.value=value;
    }
    let recommendationSignature='',recommendationMaterials,recommendations=[];
    function currentSuggestions(loads){
      const roomLengths=s.rooms.map(r=>number(r.length));
      const signature=JSON.stringify([loads,s.brand,s.outdoor,roomLengths]);
      if(recommendationSignature!==signature||recommendationMaterials!==materials){
        recommendations=recommendMulti(materials,loads,{brand:s.brand,outdoor:s.outdoor,discounts:dd,roomLengths});
        recommendationSignature=signature;recommendationMaterials=materials;
      }
      return recommendations;
    }
    function renderMultiSuggestions(){
      const loads=s.rooms.map(r=>root.ktmHeat.heatEstimate(r.heat));
      const complete=loads.every(n=>Number.isFinite(n)&&n>0);
      const total=complete?loads.reduce((a,b)=>a+b,0):null;
      const max=s.rooms.length;
      const brandChoices=[...new Set(outdoorOptions(materials,'',max).map(m=>clean(m.manufacturer)))].filter(Boolean).sort((a,b)=>a.localeCompare(b,'de'));
      const byLoad=(items,target)=>items.slice().sort((a,b)=>{
        const x=positiveCapacity(a),y=positiveCapacity(b);
        return (x<target)-(y<target)||x-y;
      });
      const caption=m=>[m.name,code(m),positiveCapacity(m)?positiveCapacity(m).toLocaleString('de-AT')+' kW':''].filter(Boolean).join(' · ');
      const known=!!s.brand&&!!s.outdoor&&s.rooms.every(r=>!!r.model);
      host.querySelector('[data-kq-load]').textContent=complete?'Kühllast gesamt (Überschlag): '+total.toLocaleString('de-AT',{maximumFractionDigits:2})+' kW.':'Zuerst eine Kühllast für jedes Zimmer erfassen.';
      const brandSelect=f('brand'),outerSelect=f('outdoor');
      setOpts(brandSelect,brandChoices.map(b=>[b,b]),brandChoices.length?'Marke wählen …':'Keine passenden Außengeräte im Materialstamm',s.brand);
      brandSelect.disabled=!complete||committed;
      const outers=complete&&s.brand?byLoad(outdoorOptions(materials,s.brand,max),total):[];
      setOpts(outerSelect,outers.map(m=>[caption(m)+' · '+outdoorPorts(m)+' Anschlüsse',code(m)]),'Außengerät wählen …',s.outdoor);
      outerSelect.disabled=!complete||!s.brand||committed;
      const indoors=complete&&s.outdoor?indoorOptions(materials,s.brand,outers.find(m=>code(m)===s.outdoor)):[];
      for(const [i,r] of s.rooms.entries()){
        const n=r.name||'Zimmer '+(i+1);
        host.querySelector('[data-kq-model-room="'+i+'"]').textContent=n;
        host.querySelectorAll('[data-kq-room-title]')[i].textContent=n;
        const input=host.querySelector('[data-kq-model="'+i+'"]');
        setOpts(input,byLoad(indoors,loads[i]||0).map(m=>[caption(m),code(m)]),'Innengerät wählen …',r.model);
        input.disabled=!complete||!s.outdoor||committed;
      }
      host.querySelector('[data-kq-stage="paths"]').hidden=!(known||committed);
      host.querySelector('[data-kq-stage="materials"]').hidden=!(known||committed);
      const sourceBox=host.querySelector('[data-kq-source]');
      const source=sources[key(s.brand)];
      sourceBox.replaceChildren();
      if(source){
        const link=document.createElement('a');link.href=source;link.target='_blank';link.rel='noopener noreferrer';
        link.textContent='Herstellerunterlage · '+s.brand;sourceBox.append(link);
      }
      if(!complete){multiSuggestions.textContent='Gib pro Zimmer die Fläche ein. Danach zeigt KTM einen Gerätevorschlag.';return;}
      if(committed){multiSuggestions.textContent='Diese Geräte sind im Projekt übernommen.';return;}
      const result=known?evaluate(s,materials,dd):null;
      const sufficient=result?.compatible?.ok&&result.compatible.rated+1e-8>=total&&
        result.devices.inners.every((m,i)=>positiveCapacity(m)+1e-8>=loads[i]);
      if(sufficient){multiSuggestions.textContent='Kombination in der hinterlegten Tabelle belegt. Leistungsangaben und Leitungswege vor Übernahme prüfen.';return;}
      const fit=currentSuggestions(loads)[0];
      if(!fit){
        multiSuggestions.textContent=(result?.compatible?.reason&&!result.compatible.ok?result.compatible.reason+' ':'')+
          (s.brand?'Kein belegter, bepreister Vorschlag für diese Marke und Kühllast. Andere Marke wählen oder als Entwurf speichern.':
            'Für diese Kühllast ist kein belegtes, bepreistes Set im Materialstamm. Wähle eine Marke zur manuellen Prüfung.');
        return;
      }
      const alternate=s.outdoor&&code(fit.outer)!==s.outdoor;
      multiSuggestions.innerHTML='<div class="ktm-auto-multi"><strong>'+E(alternate?'Passenderes Außengerät zur Prüfung':'Gerätevorschlag zur Prüfung')+'</strong>'+
        '<p>'+E(clean(fit.outer.manufacturer)+' '+code(fit.outer))+' · '+E(fit.rated.toLocaleString('de-AT'))+' kW gesamt laut Tabelle</p>'+
        '<ul>'+fit.rooms.map((m,i)=>'<li>'+E((s.rooms[i].name||'Zimmer '+(i+1))+': '+code(m))+'</li>').join('')+'</ul>'+
        '<small>'+E(fit.canPlan?'Kühllast ist ein Richtwert. Leistung je Zimmer und Leitungswege vor Ort prüfen.':
          'Gerätekombination belegt. Rohrmaße und Anschlüsse manuell prüfen; keine automatische Materialübernahme für dieses Set.')+'</small>'+
        '<div><button type="button" class="btn btn-primary" data-kq-apply-suggestion>Gerätevorschlag übernehmen</button></div></div>';
      multiSuggestions.querySelector('[data-kq-apply-suggestion]').onclick=()=>{
        s.brand=clean(fit.outer.manufacturer);
        if(s.outdoor!==code(fit.outer))resetElectricChecks();
        s.outdoor=code(fit.outer);
        s.rooms.forEach((r,i)=>r.model=code(fit.rooms[i]));
        // Preserve unrelated choices such as duct and mount. Pipe and mains
        // suggestions must be reconsidered if the selected outdoor unit changes.
        delete s.materials.liquid;delete s.materials.gas;delete s.materials.mains;
        change();
        f('outdoor').focus({preventScroll:true});
      };
    }
    f('brand').addEventListener('change',()=>{s.brand=f('brand').value;s.outdoor='';s.materials={};resetElectricChecks();for(const r of s.rooms)r.model='';change();});
    f('outdoor').addEventListener('change',()=>{s.outdoor=f('outdoor').value;s.materials={};resetElectricChecks();for(const r of s.rooms)r.model='';change();});
    const electricHost=host.querySelector('[data-kq-electrical]');
    let electricalMarkup;
    const electricalFolds=new Map();
    function draw(){
      refreshRoomHeat.forEach(update=>update?.());
      renderMultiSuggestions();
      current=evaluate(s,materials,dd);
      if(!committed){
        const markup=electrical.form(s.electrical,current.electric,E);
        if(markup!==electricalMarkup){
          electrical.readFolds(electricHost,electricalFolds);
          electricHost.innerHTML=markup;
          electrical.bind(electricHost,s.electrical,change);
          electrical.keepFolds(electricHost,electricalFolds);
          electricalMarkup=markup;
        }
      }
      for(const b of host.querySelectorAll('[data-kq-section]'))b.hidden=b.dataset.kqSection!==s.mode;
      pickFields.bracket.closest('label').hidden=s.mount!=='bracket';
      const cus=customers.find(c=>String(c.id)===s.customerId);
      const display=s.mode==='new'?[s.first,s.last].filter(Boolean).join(' '):[cus?.firstName,cus?.lastName].filter(Boolean).join(' ');
      if(!project)f('title').placeholder=display?'Klima – '+display:'Klima – Kundenname';
      f('status').textContent=committed?'Material ins Projekt übernommen.':current.warnings.join(' ');
      host.querySelector('[data-kq-total]').textContent=current.ready?'Gesamt inkl. USt.: '+formatCurrency(current.lines.reduce((sum,row)=>sum+Math.round(row.qty*row.price.saleGross*100)/100,0)):'';
      host.querySelector('[data-kq-tech]').textContent=[
        'Rohrstrecken gesamt: '+current.total.toLocaleString('de-AT')+' m.',
        current.compatible?.ok?'Hersteller-Tabellenwert für diese Größenkombination: '+current.compatible.rated.toLocaleString('de-AT')+' kW gesamt. Keine Aussage zur Leistung je Raum.':'',
        current.compatible?.technical?(current.compatible.technical.elevationNote||'Höhenunterschied laut Hersteller prüfen: '+current.compatible.technical.elevationOutdoor+' m außen zu innen, '+current.compatible.technical.elevationIndoor+' m zwischen Innengeräten.'):'',
        (()=>{const loads=s.rooms.map(r=>root.ktmHeat.heatEstimate(r.heat));if(loads.some(n=>n==null))return '';
          const sum=loads.reduce((a,b)=>a+b,0);
          return 'Summe der Raum-Richtwerte: '+sum.toLocaleString('de-AT',{maximumFractionDigits:2})+' kW.'+
            (current.compatible?.ok&&sum>current.compatible.rated?' Die Summe liegt über dem Hersteller-Tabellenwert. Gleichzeitige Kühllast und Auslegung prüfen.':'');})(),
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
            ...opts.map(m=>new Option(mountCaption(m,id),String(m.id))));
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
    function resetElectricChecks(){
      if(!s.electrical)return;
      s.electrical.cableVerified=false;
      s.electrical.swap=false;
      s.electrical.replacement='';
    }
    function change(){s.confirmed=false;f('confirm').checked=false;draw();}
    for(const k of ['mode','customerId','first','last','title','mains','mount'])f(k).addEventListener('input',()=>{s[k]=f(k).value;if(k==='mains'&&s.electrical)s.electrical.cableVerified=false;change();});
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
        showToast(commit?'Multi-Split-Material im Projekt gespeichert. Nichts wurde versendet.':'Multi-Split-Entwurf gespeichert. Kein Angebot wurde angelegt.','success');
        app.navigate('projects',id);
      }catch(e){showToast(e.message||'Projekt konnte nicht gespeichert werden.','error');}
      finally{busy=false;if(host.isConnected)draw();}
    });
    draw();
  }
  root.ktmQuattro={render,open,eligible,evaluate,outdoorOptions,indoorOptions,outdoorPorts,suggested,manufacturer,priceChange,ductPlan,rodCount,rankMultiChecks,recommendMulti,isDuct:m=>eligible(m,partDefs[4])};
  if(typeof module!=='undefined')module.exports=root.ktmQuattro;
})(globalThis);
