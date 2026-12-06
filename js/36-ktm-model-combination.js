/* Live model-based Multi-Split compatibility. No catalogue or project writes in this module. */
(function(root){
  'use strict';
  const lineup='https://ipk.co.at/wp-content/uploads/2022/02/LG_Klimakatalog_Single-Multisplit_2025_2026.pdf#page=47';
  const linkedLG='https://ipk.co.at/wp-content/uploads/2022/02/Kombinationstabelle.pdf';
  const limitDoc='https://www.lg.com/content/dam/channel/wcms/es/business/climatizacion/buscador-documentacion/pdf/Tarifa_LG_2025_DIGITAL_baja.pdf#page=55';
  // LG compatibility matrix and unit line-up, printed pp. 46–47. An indoor
  // class is not the measured capacity at the site's operating conditions.
  const indoor=Object.freeze({
    'AA09SP.NS1':[9,2.5,'mirror'],'AA12SP.NS1':[12,3.5,'mirror'],'AA18SP.NS1':[18,5,'mirror'],
    'H09S1PA.NS1':[9,2.5,'premium'],'H12S1PA.NS1':[12,3.5,'premium'],
    'PC09SC.NSJT':[9,2.5,'pc'],'PC12SC.NSJT':[12,3.5,'pc'],
    'PC18SC.NSKT':[18,5,'pc'],'PC24SC.NSKT':[24,6.6,'pc'],
    'S09EC.NSJS':[9,2.5,'other'],'S12EC.NSJS':[12,3.5,'other'],
    'S18EC.NSKS':[18,5,'other'],'S24EC.NSKS':[24,6.6,'other']
  });
  const outdoor=Object.freeze({
    'MU2R15.U13':[2,12,21,4.10],'MU2R17.U13':[2,12,24,4.69],
    'MU3R19.U23':[3,18,30,5.27],'MU3R21.U23':[3,18,33,6.15],
    'MU4R25.U22':[4,24,39,7.03],'MU4R27.U42':[4,24,41,7.90],
    'MU5R30.U42':[5,24,48,8.80],'MU5R40.U42':[5,24,72,11.20]
  });
  // Only transcribed rows used by the explicitly supported exact indoor
  // model groups. Source: LG cooling table linked by IPK from the U23
  // product page (PDF page 2 / printed p.140). Absence here is NOT a rejection.
  const mu3Rows=Object.freeze({
    '9,9':5.28,'9,12':5.28,'9,18':5.28,'12,12':5.28,'12,18':5.28,
    '9,9,9':5.28,'9,9,12':5.28
  });
  const clean=x=>String(x??'').trim();
  const code=m=>{
    if(!m)return '';
    const listed=clean(m.articleNumber)||clean(m.model);
    // Name is only accepted when it is an exact single model, no suffix
    // rewriting or OCR I-to-1 alias that could silently pick another model.
    return (listed||clean(m.name).replace(/^LG\s+/i,'')).toUpperCase();
  };
  const maker=m=>clean(m?.manufacturer).toLowerCase();
  const family=m=>[m?.bauart,m?.name,m?.series].map(clean).join(' ');
  const singleOnly=m=>{
    const f=family(m);
    return /\b(?:komplettset|klimaset|single[\s-]*split|mono[\s-]*split|singlesplit)\b/i.test(f)&&
      !/\b(?:multi[\s-]*split|multisplit)\b/i.test(f) || /(?:\bset\b|\+)/i.test(clean(m?.articleNumber)+' '+clean(m?.name));
  };
  function modelType(m){
    if(!m||m.active===false||singleOnly(m))return '';
    if(maker(m)==='lg'){
      if(Object.hasOwn(outdoor,code(m)))return 'outdoor';
      if(Object.hasOwn(indoor,code(m)))return 'indoor';
    }
    const cat=clean(m.category);
    const f=family(m);
    if(!/klima|luft[\s-]*luft/i.test(cat))return '';
    if(/(?:au[ßs]sen|außen|aussen)(?:gerät|geraet|einheit)/i.test(f))return 'outdoor';
    if(/innen(?:gerät|geraet|einheit)|wandgerät|wandgeraet/i.test(f))return 'indoor';
    return '';
  }
  const state=(status,reason,extras={})=>({state:status,reason,...extras});
  const decimal=x=>new Intl.NumberFormat('de-AT',{minimumFractionDigits:2,maximumFractionDigits:2}).format(x);
  function check(outer,selected,load=null,quadCheck=root.ktmCheckQuattroCombination){
    const inners=Array.isArray(selected)?selected.filter(Boolean):[];
    if(!outer)return state('incomplete','Zuerst ein Außengerät wählen.');
    if(singleOnly(outer)||inners.some(singleOnly))return state('blocked','Ein Single-Split-Gerät oder Komplettset ist hier nicht als Multi-Split-Einzelgerät zulässig.');
    if(modelType(outer)==='indoor'||inners.some(m=>modelType(m)==='outdoor'))return state('blocked','Bitte Außengerät und Innengeräte in den richtigen Feldern wählen.');
    const outerMaker=maker(outer);
    if(outerMaker&&inners.some(m=>maker(m)&&maker(m)!==outerMaker))return state('unknown','Keine Freigabe: Für diese Kombination unterschiedlicher Hersteller ist keine gemeinsame Tabelle hinterlegt.');
    const outerCode=code(outer);
    const rules=outerMaker==='lg'&&Object.hasOwn(outdoor,outerCode)?outdoor[outerCode]:null;
    if(rules&&inners.length>rules[0])return state('blocked',`Das Außengerät hat höchstens ${rules[0]} Anschlüsse, gewählt sind ${inners.length} Innengeräte.`,{source:limitDoc});
    if(inners.length<2)return state('incomplete','Mindestens zwei Innengeräte wählen.');
    if(!rules)return state('unknown','Für diese Variante des Außengeräts ist keine Herstellerprüfung hinterlegt.');
    const parts=inners.map(m=>maker(m)==='lg'&&Object.hasOwn(indoor,code(m))?indoor[code(m)]:null);
    const known=parts.filter(Boolean);
    if(known.some(m=>m[0]>rules[1])||known.reduce((sum,m)=>sum+m[0],0)>rules[2])
      return state('blocked','Zulässiger LG-Geräteindex pro Innengerät oder für die gesamte Kombination überschritten.',{source:limitDoc});
    if(parts.some(m=>!m))return state('unknown','Mindestens ein exaktes Innengerätemodell fehlt in der hinterlegten Herstellerliste.');
    const indexes=parts.map(m=>m[0]).sort((a,b)=>a-b);
    let rated,source;
    if(outerCode==='MU3R19.U23'){
      if(parts.some(([n,,group])=>group==='mirror'&&n===18))
        return state('blocked','LG führt die 18er ARTCOOL AI Air Mirror für dieses Außengerät nicht als kompatibel.',{source:lineup});
      if(parts.some(([, ,group])=>!['mirror','premium','pc'].includes(group)))
        return state('unknown','Diese Innengeräteserie ist für dieses Außengerät in KTM noch nicht eindeutig belegt.',{source:lineup});
      rated=mu3Rows[indexes.join(',')];
      source=linkedLG+'#page=2';
    }else if(outerCode==='MU4R27.U42'&&parts.length===4&&parts.every(([, ,group])=>['mirror','premium','pc'].includes(group))){
      const result=typeof quadCheck==='function'?quadCheck(indexes):null;
      rated=result?.ok?result.rated:null;
      source=result?.source||linkedLG+'#page=6';
    }
    if(!Number.isFinite(rated))return state('unknown','Für genau diese Auswahl fehlt noch eine bestätigte Tabellenzeile. Nicht als passende Kombination übernehmen.',{source:source||lineup});
    if(load!=null&&(!Number.isFinite(load)||load<=0))return state('incomplete','Wenn eine Kühllast angegeben wird, muss sie größer als 0 kW sein.');
    if(load!=null&&load>rated+1e-8)return state('blocked',`Die eingegebene Kühllast liegt über der Nennkälteleistung der Kombination (${decimal(rated)} kW unter Prüfbedingungen).`,{rated,source,modelSource:lineup});
    return state('verified',`In der LG-Kombinationstabelle bestätigt: ${decimal(rated)} kW Nennkälteleistung gesamt. Das ist keine Auslegung der einzelnen Räume.`,{rated,source,modelSource:lineup});
  }
  function mount(host,materials,{onApply,priceOf,initialOutdoor}={}){
    if(!host||!host.ownerDocument)return null;
    const doc=host.ownerDocument;
    const items=(Array.isArray(materials)?materials:[]).filter(m=>m&&m.id!=null&&!m._dn);
    const create=(tag,text,cls)=>{const el=doc.createElement(tag);if(text)el.textContent=text;if(cls)el.className=cls;return el;};
    const panel=create('section',null,'pc-live-combination');
    panel.dataset.ktmLiveCombination='';
    panel.append(create('h3','Multi-Split zusammenstellen'));
    const controls=create('div',null,'pc-multi-fields');
    panel.append(controls);
    const stateBox=create('p',null,'pc-multi-result');
    stateBox.setAttribute('aria-live','polite');
    const refs=create('p',null,'pc-combination-sources');
    const applyBox=create('div',null,'pc-multi-package');
    panel.append(stateBox,refs,applyBox);
    host.replaceChildren(panel);
    const caption=m=>{
      const sku=code(m);
      const lg=maker(m)==='lg';
      const rated=lg&&(Object.hasOwn(outdoor,sku)?outdoor[sku][3]:Object.hasOwn(indoor,sku)?indoor[sku][1]:null);
      return [clean(m.name)||sku,sku&&!clean(m.name).toUpperCase().includes(sku)?sku:'',rated?decimal(rated)+' kW':(!rated?clean(m.size):'')].filter(Boolean).join(' · ');
    };
    function selector(label,type){
      const wrap=create('label',label);
      const select=create('select');
      select.className='form-control';
      select.setAttribute('aria-label',label);
      select.dataset.ktmCombination=type;
      wrap.append(select);controls.append(wrap);return select;
    }
    function options(select,models,placeholder,initial){
      const value=initial!=null?String(initial):select.value;
      select.replaceChildren();
      const p=create('option',placeholder);p.value='';select.append(p);
      const sorted=models.slice().sort((a,b)=>caption(a).localeCompare(caption(b),'de-AT',{numeric:true}));
      for(const row of sorted){
        const o=create('option',caption(row));o.value=String(row.id);select.append(o);
      }
      if([...select.options].some(o=>o.value===value))select.value=value;
    }
    const outerOptions=items.filter(m=>modelType(m)==='outdoor');
    const innerOptions=items.filter(m=>modelType(m)==='indoor');
    const outerControl=selector('Außengerät','outdoor');
    const byId=new Map(items.map(m=>[String(m.id),m]));
    options(outerControl,outerOptions,'Außengerät auswählen',initialOutdoor?.id??initialOutdoor);
    const indoorControls=[];
    for(let i=1;i<=5;i++)indoorControls.push(selector('Innengerät '+i,'indoor'));
    const loadLabel=create('label','Gleichzeitige Kühllast gesamt (kW), falls bekannt');
    const loadInput=create('input');
    loadInput.type='number';loadInput.min='0.01';loadInput.step='any';loadInput.className='form-control';loadInput.dataset.ktmCombination='load';
    loadLabel.append(loadInput);controls.append(loadLabel);
    let saving=false;
    const display={verified:'Passt laut Tabelle',blocked:'Passt nicht',unknown:'Nicht bestätigt',incomplete:'Auswahl ergänzen'};
    function setOutdoor(m){
      const id=typeof m==='object'?m?.id:m;
      if(!outerOptions.some(row=>String(row.id)===String(id)))return false;
      outerControl.value=String(id);updateOptions();return true;
    }
    function updateOptions(){
      const outer=byId.get(outerControl.value);
      const compatibleMaker=maker(outer);
      const candidates=compatibleMaker?innerOptions.filter(row=>maker(row)===compatibleMaker):innerOptions;
      for(const [i,select] of indoorControls.entries())options(select,candidates,i<2?'Innengerät auswählen':'Kein weiteres Gerät');
      recalculate();
    }
    function recalculate(){
      const chosen=[...indoorControls.map(e=>byId.get(e.value)).filter(Boolean)];
      const current=byId.get(outerControl.value);
      const load=loadInput.validity.badInput?NaN:loadInput.value===''?null:Number(loadInput.value);
      const result=check(current,chosen,load);
      stateBox.dataset.state=result.state;
      const title=create('strong',display[result.state]+': ');
      stateBox.replaceChildren(title,doc.createTextNode(result.reason));
      refs.replaceChildren();applyBox.replaceChildren();
      if(result.source){
        const link=create('a','LG-Quelle zur Prüfung');link.href=result.source;link.target='_blank';link.rel='noopener noreferrer';
        refs.append(link);
        if(result.modelSource&&result.modelSource!==result.source){
          const m=create('a','LG-Modellübersicht');m.href=result.modelSource;m.target='_blank';m.rel='noopener noreferrer';
          refs.append(doc.createTextNode(' · '),m);
        }
      }
      if(result.state!=='verified'||typeof onApply!=='function')return;
      const order=[current,...chosen];
      const byLine=new Map();
      for(const m of order){
        const k=String(m.id);
        const row=byLine.get(k);
        if(row)row.qty++;
        else byLine.set(k,{m,qty:1,...(typeof priceOf==='function'?{p:priceOf(m)}:{})});
      }
      const lines=[...byLine.values()];
      if(lines.some(l=>typeof priceOf==='function'?!(Number.isFinite(l.p?.s)&&l.p.s>0):!(Number(l.m.sellingPrice)>0))){
        applyBox.append(create('p','Mindestens ein Artikel hat keinen gültigen Katalogpreis. Die Geräte können noch nicht übernommen werden.'));
        return;
      }
      const apply=create('button','Kombination übernehmen','btn btn-primary');
      apply.type='button';apply.disabled=saving;
      apply.addEventListener('click',async()=>{
        if(saving||!apply.isConnected)return;
        saving=true;apply.disabled=true;
        try{
          await onApply(lines,'Multi-Split: '+order.map(code).join(' + '));
        }catch(e){applyBox.append(create('p',e?.message||'Die Kombination konnte nicht übernommen werden.'));}
        finally{saving=false;apply.disabled=false;}
      });
      applyBox.append(apply);
    }
    outerControl.addEventListener('change',updateOptions);
    indoorControls.forEach(e=>e.addEventListener('change',recalculate));
    loadInput.addEventListener('input',recalculate);
    updateOptions();
    return {setOutdoor,refresh:recalculate};
  }
  const api=Object.freeze({mount,check,code,modelType,indoor,outdoor});
  root.ktmModelCombination=api;
  if(typeof module!=='undefined')module.exports=api;
})(globalThis);
