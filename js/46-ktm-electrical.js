/* Quotation helper, not an electrical sizing or installation approval. */
(function(root){
  'use strict';
  const bosch='https://www.bosch-homecomfort.com/web-etk/documents/doc?id=573656#page=68';
  const lg='https://www.lg.com/content/dam/channelbtb/lgcom/global/business/download/airsolution/2026%20LG%20Air%20Conditioner%20Catalogue_20261027_130651_.pdf#page=27';
  const lgMulti='https://cms.intermetal.bg/storage/uploads/2025/03/19/67daaa347bc07MULTIR32_50Hz_HP_EU_ODU_MFL67502709_Feb-2023_9a7b749d-e63d-4d6a-9a3b-97addfd3a421_compressed.pdf#page=173';
  const norm=x=>String(x??'').trim().normalize('NFKC').toLowerCase().replace(/\s+/g,' ');
  const code=m=>norm(m?.articleNumber).toUpperCase().replace(/\s+/g,'');
  const breaker=x=>/^[BCD](?:[1-9]\d?)$/.test(String(x??'').toUpperCase().replace(/\s+/g,''))?String(x).toUpperCase().replace(/\s+/g,''):'';
  function reference(m,technical){
    const sku=code(m), brand=norm(m?.manufacturer);
    if(brand==='bosch'){
      const amp={'A00.7029':13,'7733701735':13,'A00.7030':13,'7733701736':13,'A00.7031':16,'7733701737':16}[sku];
      if(amp)return {amp,source:bosch,basis:'Netzabsicherung',requireRubber:true,cable:'Bosch nennt H07RN-F. Kabeltyp und Querschnitt vor Ort prüfen.'};
    }
    if(brand==='lg'&&technical?.source===lg){
      const size=sku.match(/(?:^|\+)(EZ|PZ)(09|12|18|24)(?:CYU|EYU)\./)?.[2];
      if(size)return {amp:{'09':15,'12':15,'18':20,'24':25}[size],source:lg,basis:'Circuit Breaker'};
    }
    if(brand==='lg'&&sku==='MU4R27.U42')return {amp:25,source:lgMulti,basis:'MFA (maximale Absicherung)',cable:'LG nennt für dieses Modell H07RN-F 3 × 2,5 mm².',max:true,requireRubber:true};
    return null;
  }
  const active=m=>m&&m.id!=null&&!m._dn&&m.active!==false&&!m.archived&&!m.deletedAt;
  const category=m=>norm(m?.category).split('/')[0].trim();
  const cable=m=>category(m)==='elektroinstallation'&&/\b3\s*[xg×]\s*2[,.]5(?![\d.,])/i.test([m.name,m.size].join(' '))&&
      !/kommunikation|verbindungsleitung|steuerleitung/i.test(m.name||'');
  const rubber=m=>/\bH07RN[ -]?F\b/i.test(m?.name||'');
  function preferredCable(rows,r){
    const flexible=rows.filter(m=>cable(m)&&rubber(m));
    if(r?.requireRubber)return flexible.length===1?flexible[0]:null;
    return (flexible.length===1?flexible[0]:null)||rows.find(m=>code(m)==='5300055'&&cable(m))||rows.find(m=>code(m)==='5300310'&&cable(m))||null;
  }
  const labor=(m,name)=>norm(m.name)===name&&category(m)==='arbeitsleistung'&&
      ['stk','set','satz','psch','pauschal'].includes(root.ktmCatalogUnit(m.unit));
  const ratedSku={C16:'5300452',C20:'5300454'};
  const breakerType=m=>breaker(norm(m.name).match(/\b[bcd]\s*\d+\b/i)?.[0])||
    breaker(norm(m.name).match(/\b(\d+)\s*a\s*\/\s*([bcd])\b/i)?.slice(1).reverse().join(''));
  const get=(pool,id)=>pool.find(m=>String(m.id)===String(id));
  function priced(materials,predicate,unit,conflicts){
    const rows=new Map();
    for(const m of materials){
      if(!active(m)||!predicate(m)||root.ktmMaterialCatalog?.onRequest(m))continue;
      const key=root.ktmCatalogKey(m);
      if(!conflicts.has(key)&&root.ktmCatalogPrice(m,{},0,unit||m.unit).listNet>0)rows.set(key,m);
    }
    return [...rows.values()];
  }
  const montageRates=Object.freeze({1:300,2:600,3:800,4:1000,6:1500});
  function montageAmount(input,units){
    const preset=Object.hasOwn(montageRates,input.montagePreset)?String(input.montagePreset):'';
    const suggestion=montageRates[preset||units]??null;
    const value=input.montageNet==null?(suggestion??''):input.montageNet;
    const raw=String(value).trim();
    const net=/^\d{1,7}(?:[.,]\d{1,2})?$/.test(raw)?Number(raw.replace(',','.')):null;
    return {preset,suggestion,value,net:net>0?net:null,units};
  }
  function evaluate(materials,input={},r=null,{single=false,units=single?1:0,conflicts=root.ktmCatalogConflicts(materials,{})}={}){
    const rows=[],issues=[];
    const cables=single?priced(materials,m=>cable(m)&&(!r?.requireRubber||rubber(m)),'m',conflicts):[];
    const chosenCable=input.cable?get(cables,input.cable):preferredCable(cables,r)||(cables.length===1?cables[0]:null);
    const montage=priced(materials,m=>labor(m,'arbeitsleistung montage'),null,conflicts);
    const electrical=priced(materials,m=>labor(m,'elektroanschluss'),null,conflicts);
    if(single){
      const raw=String(input.length??'').trim();
      const qty=/^\d+(?:[.,]\d+)?$/.test(raw)?Number(raw.replace(',','.')):NaN;
      if(!raw&&input.supplyRequired)issues.push('Zuleitung: Länge eintragen oder 0 bei Bestand.');
      else if(raw&&!Number.isFinite(qty))issues.push('Länge der Zuleitung prüfen.');
      else if(qty>0){
        if(!chosenCable)issues.push('Einen bepreisten 3 × 2,5-mm²-Kabelartikel aus dem Materialstamm auswählen.');
        else if(!input.cableVerified)issues.push('Zuleitung: Eignung von Kabeltyp und Querschnitt bestätigen lassen.');
        else rows.push({key:'supply',part:chosenCable,unit:'m',qty,label:'Zuleitung zum Außengerät'});
      }
    }
    const existing=breaker(input.existing);
    const desired=breaker(input.replacement);
    const requestedType=desired&&ratedSku[desired];
    const breakerItems=priced(materials,m=>category(m)==='elektroinstallation'&&root.ktmCatalogUnit(m.unit)==='stk'&&
      /leitungsschutzschalter/i.test(m.name||''),'Stk',conflicts);
    const protections=desired?breakerItems.filter(m=>code(m)===requestedType||breakerType(m)===desired):[];
    // Exact current only. Never convert a maximum to a recommendation or round a value up.
    const options=r&&!r.max?[...new Set(breakerItems.map(breakerType).filter(v=>v&&Number(v.slice(1))===r.amp))].sort():[];
    if(input.swap){
      if(!existing||!desired||existing===desired)issues.push('Vorhandenen und bestätigten neuen LS unterschiedlich eingeben (z. B. B16 oder C20).');
      else if(r&&(r.max?Number(desired.slice(1))>r.amp:Number(desired.slice(1))!==r.amp))
        issues.push('Der neue LS weicht von der Herstellerangabe ab. Nicht automatisch übernehmen; Elektrofachkraft und Geräteunterlage prüfen.');
      else {
        if(protections.length!==1)issues.push('Für '+desired+' fehlt ein eindeutiger bepreister Leitungsschutzschalter im Materialstamm.');
        if(electrical.length!==1)issues.push('Die Arbeitsleistung „Elektroanschluss“ fehlt oder ist nicht eindeutig bepreist.');
        if(protections.length===1)rows.push({key:'breaker',part:protections[0],unit:protections[0].unit,qty:1,label:'Bestätigter Leitungsschutzschalter'});
        if(electrical.length===1)rows.push({key:'elecLabor',part:electrical[0],unit:electrical[0].unit,qty:1,label:'Elektroanschluss / LS-Tausch',labor:true});
      }
    }
    const rate=montageAmount(input,units);
    if(input.montage){
      if(montage.length!==1)issues.push('Die Position „Arbeitsleistung Montage“ fehlt oder ist nicht eindeutig.');
      if(rate.net==null)issues.push('Bitte einen positiven Netto-Pauschalpreis mit höchstens zwei Nachkommastellen eingeben.');
      if(montage.length===1&&rate.net!=null)rows.push({key:'assembly',part:montage[0],unit:montage[0].unit,qty:1,label:'Montagepauschale',labor:true,netOverride:rate.net});
    }
    return {rows,issues,cables,chosenCable,montage,rate,reference:r,existing,options};
  }
  function form(input,plan,E,{single=false}={}){
    const r=plan.reference;
    const installedA=plan.existing?Number(plan.existing.slice(1)):null;
    const comparison=installedA&&r?'Vorhanden: '+plan.existing+' ('+installedA+' A). ':'';
    const check=plan.existing&&r?comparison+(
      r.amp===15&&installedA===16
        ?'Der Hersteller nennt 15 A und gibt hier keine Freigabe für 16 A an. Kein automatischer Tauschvorschlag. Die genaue Montageanleitung und den Stromkreis vor Ort prüfen.'
        :(r.max?installedA>r.amp:installedA!==r.amp)
          ?'Der vorhandene LS weicht von der Herstellerangabe ab. Das allein bedeutet nicht, dass er getauscht werden muss.'
          :'Der Nennstrom allein bestätigt nicht, dass der vorhandene LS geeignet ist.')
      :'Ohne Prüfung des Bestands keine Aussage, ob ein Tausch nötig ist.';
    const hint=r&&!r.max?(plan.options.length
      ?'Im Materialstamm mit gleichem Nennstrom: '+plan.options.join(', ')+'. Nur zur Kalkulation nach fachlicher Freigabe, nicht als Einbauempfehlung.'
      :'Kein bepreister LS mit exakt diesem Nennstrom im Materialstamm. KTM rundet nicht auf die nächste Größe auf.')
      :'';
    const opt=(m)=>'<option value="'+E(String(m.id))+'" '+(String(m.id)===String(plan.chosenCable?.id)?'selected':'')+'>'+E([m.name,m.articleNumber].filter(Boolean).join(' · '))+'</option>';
    const rate=plan.rate;
    const euro=n=>new Intl.NumberFormat('de-AT',{style:'currency',currency:'EUR'}).format(n);
    const montageFields=input.montage?'<div class="ktm-std-inputs">'+
      '<label>Preisvorschlag<select data-ktm-elec="montagePreset"><option value="">Gerätezahl der Berechnung ('+E(String(rate.units))+')</option>'+
      Object.entries(montageRates).map(([count,net])=>'<option value="'+count+'" '+(rate.preset===count?'selected':'')+'>'+count+' '+(count==='1'?'Innengerät':'Innengeräte')+' · '+E(euro(net))+' netto</option>').join('')+
      '</select></label><label>Montagepauschale netto (€)<input type="text" inputmode="decimal" maxlength="10" data-ktm-elec="montageNet" value="'+E(String(rate.value))+'" placeholder="Betrag eingeben"></label></div>'+
      (rate.suggestion==null?'<p>Für diese Gerätezahl ist kein Standardpreis hinterlegt. Bitte den Betrag eingeben.</p>':'')+
      '<small>Der Betrag gilt einmal für diese Berechnung, ohne Materialrabatt.</small>':'';
    const supply=single?'<div class="ktm-std-inputs">'+
      '<label>Zuleitung zum Außengerät (m)<input type="number" step="any" min="0" inputmode="decimal" data-ktm-elec="length" value="'+E(String(input.length??''))+'" placeholder="0 = Bestand"></label>'+
      '<label>Kabel aus dem Materialstamm<select data-ktm-elec="cable"><option value="">'+(plan.cables.length?'Artikel wählen …':'Kein passender bepreister Kabelartikel')+'</option>'+plan.cables.map(opt).join('')+'</select></label></div>':'';
    return '<div class="ktm-inline-heat ktm-quote-electric">'+
      (single?'<h4>Außengerät · Zuleitung</h4>':'')+supply+
      '<label '+((single&&!(Number(input.length)>0)&&!input.cableVerified)?'hidden':'')+'><input type="checkbox" data-ktm-elec="cableVerified" '+(input.cableVerified?'checked':'')+'> Kabeltyp und Querschnitt fachlich bestätigt</label>'+
      '<details data-quick-fold="protection" '+(input.swap?'open':'')+'><summary>Absicherung und Elektroarbeit</summary>'+
      '<p>'+(r?' <a href="'+r.source+'" target="_blank" rel="noopener noreferrer">Herstellerunterlage</a>: '+E(r.basis)+' '+r.amp+' A. B-/C-Charakteristik hier nicht angegeben. '+E(r.cable||''):'Für dieses Modell ist keine geprüfte Angabe zum Leitungsschutz hinterlegt.')+'</p>'+
      '<small>Elektrofachkraft prüft Eignung von Leitung, LS, Polzahl, Ausschaltvermögen und Verlegeart. Keine automatische Freigabe.</small>'+
      '<label>Vorhandener Leitungsschutzschalter (optional)<input data-ktm-elec="existing" value="'+E(String(input.existing??''))+'" placeholder="z. B. B16" maxlength="5"></label><p>'+E(check)+'</p>'+(hint?'<p>'+E(hint)+'</p>':'')+
      '<label><input type="checkbox" data-ktm-elec="swap" '+(input.swap?'checked':'')+'> LS-Tausch laut Geräteunterlage durch Elektrofachkraft bestätigt (mit Elektroarbeit)</label>'+
      (input.swap?'<label>Bestätigter neuer Leitungsschutzschalter<input data-ktm-elec="replacement" value="'+E(String(input.replacement??''))+'" placeholder="z. B. C20" maxlength="5"></label>':'')+'</details>'+
      '<div class="ktm-quick-montage"><label><input type="checkbox" data-ktm-elec="montage" '+(input.montage?'checked':'')+'> Montagepauschale'+
      (input.montage&&rate.net!=null?' · '+E(euro(rate.net))+' netto':'')+'</label>'+
      (input.montage?'<details data-quick-fold="montage"><summary>Pauschale ändern</summary>'+montageFields+'</details>':'')+'</div></div>';
  }
  function readFolds(host,state){
    host.querySelectorAll('details[data-quick-fold]').forEach(x=>state.set(x.dataset.quickFold,x.open));
  }
  function keepFolds(host, state){
    host.querySelectorAll('details[data-quick-fold]').forEach(x=>{
      const key=x.dataset.quickFold;
      if(state.has(key))x.open=state.get(key);
      x.addEventListener('toggle',()=>{if(x.isConnected)state.set(key,x.open);});
    });
  }
  const hasSupply=(row, material)=>Number(row?.quantity)>0&&(
    /zuleitung zum au(?:ß|ss)engerät/i.test(row.note||'')||
    (/^m$/i.test(row.unit||'')&&(cable(material)||/^(?:strom[ -]?)?zuleitung\b/i.test(material?.name||row.name||'')))
  );
  async function addProjectSupply(projectId,roomId){
    const room=await db.get('rooms',roomId);
    if(!room||String(room.projectId)!==String(projectId))return showToast('Außengerätbereich nicht gefunden.','error');
    const [materials,discounts]=await Promise.all([db.getAll('materials'),getDealerDiscounts()]);
    const r=reference({manufacturer:room.tech?.devManufacturer,articleNumber:room.tech?.devModel});
    const options=evaluate(materials,{},r,{single:true}).cables;
    if(!options.length)return showToast('Kein passender bepreister Zuleitungsartikel im Materialstamm.','error');
    const E=escapeHtml;
    const selection=(m)=>root.ktmInstallMaterials.price(m,discounts,0,'m');
    const euro=x=>formatCurrency(x);
    const modal=showModal('Zuleitung zum Außengerät',
      '<label>Kabel aus dem Materialstamm<select name="supplyPart"><option value="">Artikel wählen …</option>'+
      options.map(m=>'<option value="'+E(String(m.id))+'">'+E([m.name,m.articleNumber].filter(Boolean).join(' · '))+' · '+E(euro(selection(m).saleGross))+' / m brutto</option>').join('')+
      '</select></label><label>Länge (m)<input name="supplyMetres" type="number" min="0.01" step="any" inputmode="decimal"></label>'+
      '<label><input name="supplyVerified" type="checkbox"> Kabeltyp und Querschnitt fachlich bestätigt</label><p data-supply-error role="status"></p>',
      async ()=>{
        const message=modal.querySelector('[data-supply-error]');
        try{
          const input={cable:modal.querySelector('[name=supplyPart]').value,length:modal.querySelector('[name=supplyMetres]').value,cableVerified:modal.querySelector('[name=supplyVerified]').checked,supplyRequired:true};
          if(!input.cable||!(Number(input.length)>0))throw Error('Kabel wählen und eine positive Länge eintragen.');
          await new Promise((resolve,reject)=>{
            const tx=db.db.transaction(['rooms','materials','projectMaterials'],'readwrite');
            const pm=tx.objectStore('projectMaterials');
            const rm=tx.objectStore('rooms').get(roomId);
            const mats=tx.objectStore('materials').getAll();
            const lines=pm.index('projectId').getAll(projectId);
            let failure;
            tx.oncomplete=resolve;
            tx.onabort=()=>reject(failure||tx.error||Error('Speichern abgebrochen.'));
            lines.onsuccess=()=>{
              try{
                if(String(rm.result?.projectId)!==String(projectId))throw Error('Außengerätbereich nicht mehr vorhanden.');
                const all=mats.result;
                if(lines.result.some(x=>String(x.roomId)===String(roomId)&&hasSupply(x,all.find(m=>String(m.id)===String(x.materialId)))))
                  throw Error('In diesem Bereich ist bereits eine Zuleitung vorhanden.');
                const plan=evaluate(all,input,r,{single:true,conflicts:root.ktmCatalogConflicts(all,discounts)});
                if(plan.issues.length||!plan.rows.length)throw Error(plan.issues[0]||'Zuleitung nicht gefunden.');
                const x=plan.rows[0], price=root.ktmInstallMaterials.price(x.part,discounts,0,'m');
                if(!price.known||!(price.saleGross>0))throw Error('Für diesen Artikel fehlt der Meterpreis.');
                const quoted=options.find(m=>String(m.id)===String(x.part.id));
                if(!quoted||selection(quoted).saleGross!==price.saleGross)
                  throw Error('Meterpreis hat sich geändert. Bitte den Dialog erneut öffnen.');
                const now=new Date().toISOString();
                pm.add({id:generateUUID(),projectId,roomId,materialId:x.part.id,quantity:x.qty,unit:'m',size:x.part.size||'',
                  price:price.saleGross,priceIncludesVat:true,_ktmCatalogEkNet:price.ekNet,note:'Außengerät · Zuleitung zum Außengerät',createdAt:now,updatedAt:now,_synced:false});
              }catch(e){failure=e;tx.abort();}
            };
          });
          modal.remove();
          backgroundSyncPush().catch(e=>console.warn(e));
          app.reloadProject(projectId);
          showToast('Zuleitung beim Außengerät ergänzt.','success');
        }catch(e){message.textContent=e.message;return false;}
      });
    if(modal){
      const defaultCable=preferredCable(options,r)||(options.length===1?options[0]:null);
      if(defaultCable)modal.querySelector('[name=supplyPart]').value=String(defaultCable.id);
    }
  }
  function bind(host,input,onChange){
    host.querySelectorAll('[data-ktm-elec]').forEach(x=>x.onchange=()=>{
      const k=x.dataset.ktmElec;
      input[k]=x.type==='checkbox'?x.checked:x.value;
      if(k==='cable'||k==='length')input.cableVerified=false;
      if(k==='montagePreset')delete input.montageNet;
      onChange();
    });
  }
  const applyLaborPrice=(m,net)=>net==null?m:{...m,sellingPrice:net,purchasePrice:0,priceIncludesVat:false};
  const api={reference,cable,rubber,preferredCable,evaluate,form,bind,applyLaborPrice};
  root.ktmElectrical={...api,keepFolds,readFolds,hasSupply,addProjectSupply};
  if(typeof module!=='undefined')module.exports=api;
})(globalThis);
