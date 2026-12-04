/* Guided, catalogue-only single-split calculation. No invented price or part. */
(function (root) {
    'use strict';
    const lower = v => String(v ?? '').trim().toLowerCase();
    const partSize = v => lower(v).replace(/[″”"]/g,'').replace(/\s+/g,'');
    const kw = m => Number(String(m?.size ?? '').trim().replace(',','.').match(/^\d+(?:\.\d+)?/)?.[0]) || 0;
    const comp = (a,b) => String(a) === String(b);
    const device = m => ['klimaset','single split set','single-split-set'].includes(lower(m.bauart)) && m.manufacturer && kw(m)>0;
    const testBosch = (m, code, name) => [m.articleNumber,m.name,m.series].some(v=>code.includes(String(v))) || name.test(m.name||'');
    const bosch26 = m => lower(m.manufacturer)==='bosch' && /climate 3000i\b/i.test([m.name,m.series].join(' ')) && Math.abs(kw(m)-2.6)<0.001 && testBosch(m,['A00.7029','7733701735'],/\b26\s*we\b/i);
    const bosch35 = m => lower(m.manufacturer)==='bosch' && /climate 3000i\b/i.test([m.name,m.series].join(' ')) && Math.abs(kw(m)-3.5)<0.001 && testBosch(m,['A00.7030','7733701736'],/\b35\s*we\b/i);
    const spec = m => (bosch26(m)||bosch35(m)) ? { fluid:'1/4',gas:'3/8',max:25,
        source:'https://www.bosch-homecomfort.com/web-etk/documents/doc?id=480624#page=8' } : null;
    const configs = [
        {key:'fluid',name:'Kupferrohr · Flüssigkeit',category:'kupfer & rohrsysteme',meter:true,pipe:true},
        {key:'gas',name:'Kupferrohr · Gas',category:'kupfer & rohrsysteme',meter:true,pipe:true},
        {key:'comm',name:'Kommunikationsleitung',category:'elektroinstallation',meter:true,nameCheck:/kommunikation|verbindungsleitung|steuerleitung/i},
        {key:'drain',name:'Kondensatleitung',category:'kondensat',meter:true,nameCheck:/schlauch|rohr|leitung/i},
        {key:'duct',name:'Kabelkanal',category:'kabelkanäle',meter:true,nameCheck:/kabelkanal/i},
        {key:'mount',name:'Befestigung nach Montageart',category:'befestigung & montage',meter:false,optional:true,nameCheck:/wandkonsole|standfuß|big foot|bodenkonsole/i},
        {key:'small',name:'Kleinmaterial',category:'befestigung & montage',meter:false,optional:true,nameCheck:/kleinmaterial/i}
    ];
    const initial = () => ({ project:'',brand:'',capacity:'',length:'5',discount:'0',model:'', choices:{}, profileKey:'', confirmed:false,busy:false });
    let S = initial(), generation=0;
    const configuredMeter = m=>root.ktmCatalogUnit(m.unit)==='m'||(['rolle','bund','stange','pack','paket','karton'].includes(root.ktmCatalogUnit(m.unit))&&Number(m.bundleLength)>0);
    function usableFor(m,c,r) {
        if(lower(m.category)!==c.category || (c.nameCheck && !c.nameCheck.test(m.name||''))) return false;
        if(c.meter&&!configuredMeter(m)) return false;
        if(!c.meter&&!['set','stk','psch','pauschal'].includes(root.ktmCatalogUnit(m.unit)))return false;
        if(c.pipe) {
            const d=partSize(m.size);
            if(!/^\d+\/\d+$/.test(d))return false;
            if(r && d!==r[c.key])return false;
        }
        return true;
    }
    function ktmStandardRows(materials, model, choices, metres, discounts, discount) {
        if(!device(model||{}))return {rows:[],issues:['Kein Katalog-Set gewählt.']};
        const technical=spec(model);
        const distinct=(values)=>[...new Map(values.slice().reverse().map(v=>[ktmCatalogKey(v),v])).values()].reverse();
        const clashes=ktmCatalogConflicts(materials,discounts);
        const build=(part,key,title,qty,unit,candidates,optional)=>{
            const price=part ? ktmCatalogPrice(part,discounts,discount,unit) : null;
            return {part,key,title,qty,unit,candidates,optional,price,conflict:part && clashes.has(ktmCatalogKey(part))};
        };
        const rows=[build(model,'device','Klimaset',1,model.unit,[],false)];
        for(const c of configs){
            const candidates=distinct(materials.filter(m=>usableFor(m,c,technical))).sort((a,b)=>a.name.localeCompare(b.name,'de'));
            const selected=choices[c.key] === 'omit' ? null : candidates.find(m=>comp(m.id,choices[c.key])||ktmCatalogKey(m)===choices[c.key]) || (choices[c.key]==null && !c.optional && candidates.length===1 ? candidates[0] : null);
            const pipeSize=technical && c.pipe ? ' · '+ technical[c.key]+'″' : '';
            rows.push(build(selected,c.key,c.name+pipeSize,c.meter?metres:1,c.meter?'m':selected?.unit,candidates,c.optional));
        }
        const issues=[];
        if(!Number.isFinite(metres)||metres<=0)issues.push('Leitungslänge in Metern eingeben.');
        if(technical && metres>technical.max)issues.push('Leitungslänge überschreitet die Herstellergrenze für dieses Set.');
        if(rows[1]?.part && comp(rows[1].part.id,rows[2]?.part?.id))issues.push('Flüssigkeits- und Gasleitung getrennt prüfen.');
        for(const row of rows){
            if(!row.part) {if(!row.optional)issues.push(row.title+': Artikel zuordnen.');}
            else if(row.conflict)issues.push(row.title+': Preiswiderspruch im Materialstamm.');
            else if(!row.price.known)issues.push(row.title+': Netto-Listenpreis fehlt.');
        }
        return {rows,issues,technical};
    }
    function ktmStandardOfferData(rows, discount) {
        const rate=Number(discount);
        if (!Number.isFinite(rate)||rate<0||rate>=100||!rows.length||rows.some(r=>r.part&&(!r.price?.known||r.conflict||!(r.qty>0)))) throw Error('Artikel, Preise und Rabatt prüfen.');
        return rows.filter(r=>r.part).map(r=>({materialId:r.part.id,name:r.part.name,manufacturer:r.part.manufacturer||'',articleNumber:r.part.articleNumber||'',
            category:r.part.category||'Zubehör',size:r.part.size||'',unit:r.unit,quantity:r.qty,price:r.price.listNet,priceIncludesVat:false,discount:rate,
            ...(r.price.ekNet==null?{}:{purchasePriceNet:r.price.ekNet})}));
    }
    async function renderKtmStandard(reset=false) {
        const turn=++generation;
        if(reset) S=initial();
        const target=document.getElementById('contentArea');
        if(!target)return;
        const [materials,projects,customers,dd,profiles] = await Promise.all(['materials','projects','customers'].map(t=>db.getAll(t)).concat(
            [getDealerDiscounts(),getSetting('ktmStandardProfiles','{}').then(x=>{try{return JSON.parse(x)||{};}catch{return {};}})]));
        if(turn!==generation || app.currentPage!=='calc')return;
        const E=escapeHtml, cash=x=>x==null?'fehlt':formatCurrency(x), brand=m=>String(m.manufacturer||'').trim();
        const sets=materials.filter(device);
        const brands=[...new Set(sets.map(brand))].sort((a,b)=>a.localeCompare(b,'de'));
        const capacities=[...new Set(sets.filter(m=>lower(brand(m))===lower(S.brand)).map(kw))].sort((a,b)=>a-b);
        const length=Number(String(S.length).replace(',','.'));
        const discount=Number(String(S.discount).replace(',','.'));
        const show=!!S.brand && !!S.capacity && Number.isFinite(length) && length>0;
        const candidates=show ? [...new Map(sets.filter(m=>lower(brand(m))===lower(S.brand) && Math.abs(kw(m)-Number(S.capacity))<0.001)
            .map(m=>[ktmCatalogKey(m),m])).values()] : [];
        const model=candidates.find(m=>comp(m.id,S.model)) || (candidates.length===1?candidates[0]:null);
        const project=projects.find(p=>comp(p.id,S.project));
        const customer=project && customers.find(c=>comp(c.id,project.customerId));
        const key=model ? ktmCatalogKey(model) : '';
        if(key!==S.profileKey){S.choices={...(profiles[key]||{})};S.profileKey=key;}
        const standard=model?ktmStandardRows(materials,model,S.choices,length,dd,discount):null;
        const issue=standard?.issues||[];
        if(model && (!Number.isFinite(discount)||discount<0||discount>=100))issue.push('Kundenrabatt muss zwischen 0 und unter 100 % liegen.');
        const issues=issue.slice();
        const ready=!!standard&&!issues.length;
        const pos=ready?ktmStandardOfferData(standard.rows,discount):[];
        const calc=ready?recomputeOffer({positions:pos,vatEnabled:true,vatRate:0.20}):null;
        const opt=(value,label,current)=>`<option value="${E(String(value))}" ${comp(value,current)?'selected':''}>${E(String(label))}</option>`;
        target.innerHTML=`<section class="ktm-standard">
          <div class="page-head"><div><h2>Schnellberechnung · Standardmontage</h2><p>Marke, Meter und Leistung wählen. Das passende Katalog-Set kommt danach.</p></div><button type="button" class="btn btn-outline" id="ktmLegacyCalc">Kühllast &amp; Multi-Split</button></div>
          <div class="ktm-std-inputs panel">
            <label>Projekt / Kunde<select id="ktmStdProject">${opt('','Projekt wählen …',S.project)}${projects.map(p=>{const c=customers.find(x=>comp(x.id,p.customerId));return opt(p.id,(p.title||'Projekt')+(c?' · '+customerDisplayName(c):''),S.project);}).join('')}</select></label>
            <label>1. Marke<select id="ktmStdBrand">${opt('','Marke wählen …',S.brand)}${brands.map(b=>opt(b,b,S.brand)).join('')}</select></label>
            <label>2. Leitungslänge in m<input id="ktmStdLength" type="number" step="0.1" min="0.1" inputmode="decimal" value="${E(S.length)}"></label>
            <label>3. Nennleistung Kühlen<select id="ktmStdKW" ${!S.brand?'disabled':''}>${opt('','Leistung wählen …',S.capacity)}${capacities.map(n=>opt(n,n.toLocaleString('de-AT')+' kW',S.capacity)).join('')}</select></label>
            <label>Kundenrabatt auf Netto (%)<input type="number" min="0" max="99.99" step="0.01" id="ktmStdDiscount" value="${E(S.discount)}"></label>
          </div>
          ${show?`<div class="panel"><h3>4. Gerätevorschlag</h3>${!candidates.length?'<p>Kein preispflegbares Komplettset für diese Auswahl im Katalog. Keine automatische Kombination einzelner Geräte.</p>':
           `<label>Katalog-Set<select id="ktmStdSet">${opt('','Katalog-Set auswählen …',model?.id||'')}${candidates.map(m=>opt(m.id,[m.name,m.articleNumber].filter(Boolean).join(' · '),model?.id)).join('')}</select></label>`}</div>`:''}
          ${standard?`<div class="panel"><h3>Standard-Stückliste</h3>
            <p>${standard.technical?`Rohrabmessungen aus der <a href="${standard.technical.source}" target="_blank" rel="noopener">Bosch-Montageanleitung</a>. `:'Rohrdimensionen vor Übernahme mit der Geräteunterlage abgleichen. '}
            Keine Sonderpositionen automatisch: Stromzuleitung, Pumpe, Bohrung, Zusatzfüllung und Montagezeit nur nach tatsächlichem Bedarf.</p>
            ${standard.rows.map(r=>`<div class="ktm-std-row"><label>${E(r.title)}${r.key==='device'?`<strong>${E(r.part?.name||'')}</strong>`:
             `<select data-stdpart="${r.key}">${opt('',r.candidates.length?'Artikel wählen …':'Kein passender Katalogartikel',r.part?.id||'')}${r.optional?opt('omit','Nicht übernehmen',S.choices[r.key]):''}
             ${r.candidates.map(m=>{const p=ktmCatalogPrice(m,dd,discount,r.unit||m.unit);
             return opt(m.id,[m.name,m.articleNumber,m.size,m.bundleLength?m.bundleLength+' m/Gebinde':'',p.known?cash(p.listNet)+' netto':'Preis fehlt'].filter(Boolean).join(' · '),r.part?.id);}).join('')}</select>`}</label>
             ${r.part?`<div class="ktm-std-line"><span>${r.qty.toLocaleString('de-AT')} ${E(r.unit||'')}</span><span>Liste netto: <strong>${r.conflict?'Konflikt':cash(r.price.listNet)}</strong></span><span>Kunde brutto: <strong>${r.conflict?'Konflikt':cash(r.price.saleGross)}</strong></span><span>EK: ${r.conflict?'Konflikt':r.price.ekGross==null?'Rabatt/EK nicht bekannt':cash(r.price.ekNet)+' netto · '+cash(r.price.ekGross)+' brutto'}</span><button type="button" class="btn btn-sm btn-outline" data-std-detail="${E(String(r.part.id))}">Im Materialstamm</button></div>`:''}</div>`).join('')}
            ${issues.length?`<ul class="ktm-std-issues">${issues.map(x=>`<li>${E(x)}</li>`).join('')}</ul>`:`<div class="ktm-std-total">Netto nach Rabatt <strong>${cash(calc.netAfter)}</strong> · USt. <strong>${cash(calc.vatAmount)}</strong> · Kunde brutto <strong>${cash(calc.total)}</strong></div>`}
            <label class="ktm-std-confirm"><input id="ktmStdConfirm" type="checkbox" ${S.confirmed?'checked':''}> Maße, Leitungen und ausgewählte Standardartikel für dieses Projekt geprüft.</label>
            <div class="ktm-std-actions"><button type="button" class="btn btn-outline" id="ktmStdRemember">Zuordnung für dieses Set speichern</button>
              <button type="button" class="btn btn-primary" id="ktmStdSave" ${ready&&customer&&S.confirmed&&!S.busy?'':'disabled'}>Als Angebotsentwurf übernehmen</button></div>
            ${!customer?'<p>Zum Übernehmen ein bestehendes Projekt mit Kunde wählen.</p>':''}</div>`:''}</section>`;
        const q=id=>document.getElementById(id);
        const redraw=()=>{
            for (const id of ['ktmStdSave','ktmStdConfirm']) if(q(id)) q(id).disabled=true;
            return renderKtmStandard().catch(e=>showToast(e.message||'Schnellberechnung nicht verfügbar.', 'error'));
        };
        q('ktmLegacyCalc').onclick=()=>renderCalc();
        const bind=(id,field,action)=>{const el=q(id);if(el)el.onchange=()=>{S[field]=el.value;S.confirmed=false;action?.();redraw();};};
        bind('ktmStdBrand','brand',()=>{S.capacity='';S.model='';});bind('ktmStdKW','capacity',()=>S.model='');
        bind('ktmStdLength','length');bind('ktmStdProject','project');bind('ktmStdDiscount','discount');bind('ktmStdSet','model');
        q('ktmStdConfirm')?.addEventListener('change',e=>{S.confirmed=e.target.checked;const save=q('ktmStdSave');if(save)save.disabled=!(ready&&customer&&S.confirmed&&!S.busy);});
        target.querySelectorAll('[data-stdpart]').forEach(x=>x.onchange=()=>{S.choices[x.dataset.stdpart]=x.value;S.confirmed=false;redraw();});
        target.querySelectorAll('[data-std-detail]').forEach(x=>x.onclick=()=>app.openMaterialDetail(parseId(x.dataset.stdDetail)));
        q('ktmStdRemember')?.addEventListener('click',async()=>{
            if(!standard||!key)return;
            const configured={};
            for(const r of standard.rows)if(r.key!=='device'&&r.part&&!r.conflict) configured[r.key]=ktmCatalogKey(r.part);
            if (!(await showConfirm('Diese Artikel künftig für genau dieses Klimaset vorschlagen? Es werden keine Preise geändert.', {title:'Standardmaterial merken',okText:'Zuordnung speichern'})))return;
            const raw=await getSetting('ktmStandardProfiles','{}');const prev=JSON.parse(raw)||{};
            await setSetting('ktmStandardProfiles',JSON.stringify({...prev,[key]:configured}));
            showToast('Standardzuordnung gespeichert.', 'success');redraw();
        });
        q('ktmStdSave')?.addEventListener('click',async e=>{
            if(!ready||!customer||!S.confirmed||S.busy)return;
            S.busy=true;e.currentTarget.disabled=true;
            try {
                const latest=await db.getAll('materials');
                const latestD=await getDealerDiscounts();
                const current=latest.find(m=>comp(m.id,model.id));
                const check=ktmStandardRows(latest,current,S.choices,length,latestD,discount);
                if(check.issues.length||JSON.stringify(ktmStandardOfferData(check.rows,discount))!==JSON.stringify(pos)) throw Error('Der Katalog hat sich geändert. Bitte Preise erneut prüfen.');
                // Create only a draft in the selected project, never send a document.
                const number=await getNextAutoNumber();
                const draft={offerNumber:number,projectId:project.id,customerId:customer.id,positions:pos,status:'Angebot offen',
                    vatEnabled:true,vatRate:0.20,subtotal:calc.net,netAfterDiscount:calc.netAfter,vatAmount:calc.vatAmount,totalPrice:calc.total,
                    createdAt:new Date().toISOString()};
                const id=await db.add('offers',draft);
                showToast('Angebotsentwurf angelegt. Nichts wurde versendet.', 'success');
                app.navigate('offers');await app.openOfferEdit(id);
            } catch(err){showToast(err.message||'Entwurf konnte nicht gespeichert werden.', 'error');}
            finally{S.busy=false;const save=q('ktmStdSave');if(save)save.disabled=false;}
        });
    }
    root.renderKtmStandard = renderKtmStandard;
    root.ktmStandardRows = ktmStandardRows;
    root.ktmStandardOfferData = ktmStandardOfferData;
    if(typeof module!=='undefined')module.exports={ktmStandardRows,ktmStandardOfferData};
})(globalThis);
