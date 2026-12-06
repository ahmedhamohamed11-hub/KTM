/* Product catalogue. Only explicitly selected project items enter the existing sync. */
(function (root) {
    'use strict';
    const lgDoc = 'https://www.lg.com/content/dam/channelbtb/lgcom/global/business/download/airsolution/2026%20LG%20Air%20Conditioner%20Catalogue_20261027_130651_.pdf';
    const limitDoc = 'https://www.lg.com/content/dam/channel/wcms/es/business/climatizacion/buscador-documentacion/pdf/Tarifa%20LG%202025.pdf#page=55';
    const boschDoc = 'https://www.bosch-homecomfort.com/web-etk/documents/doc?id=573656#page=43';
    const singles = [
        ['A00.7029','Bosch Climate 3000i · 2,6 kW','CL3000iU W 26 E + CL3000i 26 E',2.6,boschDoc],
        ['A00.7030','Bosch Climate 3000i · 3,5 kW','CL3000iU W 35 E + CL3000i 35 E',3.5,boschDoc],
        ['A00.7031','Bosch Climate 3000i · 5,3 kW','CL3000iU W 53 E + CL3000i 53 E',5.3,boschDoc],
        ['AA09SP','LG ARTCOOL AI Air · 2,5 kW','AA09SP.NS1 + AA09SP.U18',2.5,lgDoc],
        ['AA12SP','LG ARTCOOL AI Air · 3,5 kW','AA12SP.NS1 + AA12SP.U18',3.5,lgDoc],
        ['AA18SP','LG ARTCOOL AI Air · 5,0 kW','AA18SP.NS1 + AA18SP.U18',5,lgDoc]
    ];
    // Technical precheck, not a release. Exact positive combinations require the
    // manufacturer's model-specific table; a numeric limit alone never approves one.
    const models = [
        ['MU2R15.U13',2,12,21,4.10],['MU2R17.U13',2,12,24,4.69],
        ['MU3R19.U23',3,18,30,5.27],['MU3R21.U23',3,18,33,6.15],
        ['MU4R25.U22',4,24,39,7.03],['MU4R27.U42',4,24,41,7.90],
        ['MU5R30.U42',5,24,48,8.80],['MU5R40.U42',5,24,72,11.20]
    ];
    const quadDoc = 'https://ipk.co.at/wp-content/uploads/2022/02/Kombinationstabelle.pdf#page=6';
    // MU4R27.U42: LG combination table linked on the Austrian model data page.
    // Key = sorted indoor capacity indices, value = rated cooling kW at test conditions.
    const quad = Object.fromEntries((
        '5,5,5,5:5.86 5,5,5,7:6.45 5,5,5,9:7.03 5,5,7,7:7.03 5,5,7,9:7.62 5,7,7,7:7.62 '+
        '5,5,5,12 5,5,9,9 5,7,7,9 7,7,7,7 5,5,7,12 5,5,5,15 5,7,9,9 7,7,7,9 '+
        '5,5,9,12 5,7,7,12 5,5,7,15 7,7,9,9 5,9,9,9 5,5,5,18 5,7,9,12 7,7,7,12 '+
        '5,5,9,15 5,5,12,12 5,7,7,15 7,9,9,9 5,5,7,18 5,9,9,12 7,7,9,12 '+
        '5,7,9,15 5,7,12,12 7,7,7,15 9,9,9,9 5,5,9,18 5,5,12,15 5,7,7,18 7,9,9,12 '+
        '5,9,9,15 7,7,9,15 7,7,12,12 5,5,5,24 5,7,9,18 5,7,12,15 9,9,9,12 7,7,7,18 '+
        '7,9,9,15 7,9,12,12 5,5,7,24 5,9,12,15 5,12,12,12 7,7,12,15 7,7,9,18'
    ).split(' ').map(row=>{const [key,value]=row.split(':');return [key,Number(value||7.90)];}));
    const n = x => x == null || String(x).trim() === '' ? null : Number(String(x).trim().replace(',','.'));
    const pct = x => n(x) !== null && Number.isFinite(n(x)) && n(x)>=0 && n(x)<=100 ? n(x) : null;
    const round = x => Math.round((x + Number.EPSILON)*100)/100;
    const prices = (list, ek, vk) => {
        if (!Number.isFinite(list)||list<=0||pct(vk)==null) return null;
        const s=round(list*(100-pct(vk))/100);
        const e=pct(ek)==null ? null : round(list*(100-pct(ek))/100);
        return {list,s,sg:round(s*1.2),e,eg:e===null?null:round(e*1.2)};
    };
    const limits = (model, selected, required = null) => {
        const [name,max,each,total,kw]=model;
        const sum=selected.reduce((a,b)=>a+b,0);
        const base={name,max,each,total,kw,sum};
        if(selected.length<2 || selected.some(x=>![5,7,9,12,15,18,24].includes(x))) return {...base,state:'unknown',reason:'Bitte mindestens zwei gültige Gerätegrößen wählen.'};
        if(selected.length>max || selected.some(x=>x>each) || sum>total) return {...base,state:'blocked',reason:'Nicht zulässig: Anschlusszahl oder LG-Kombinationsindex überschritten.'};
        const key=[...selected].sort((a,b)=>a-b).join(',');
        if(name==='MU4R27.U42'&&selected.length===4) {
            const rated=quad[key];
            if(rated==null) return {...base,state:'blocked',reason:'Diese Vierer-Kombination steht nicht in der hinterlegten LG-Tabelle.'};
            const value=rated.toLocaleString('de-AT',{minimumFractionDigits:2});
            if(Number.isFinite(required)&&required>rated) return {...base,rated,state:'blocked',reason:'Die gewünschte Kühllast liegt über der Nennkälteleistung der Kombination ('+value+' kW).'};
            return {...base,rated,state:'verified',reason:'In der LG-Tabelle: '+value+' kW Nennkälteleistung gesamt. Das ist keine Auslegung für die tatsächlichen Betriebsbedingungen.'};
        }
        if(Number.isFinite(required)&&required>kw) return {...base,state:'unknown',reason:'Die gewünschte gleichzeitige Kühllast liegt über der Nennleistung. Leistung der exakten Kombination prüfen.'};
        return {...base,state:'unknown',reason:'Grenzwerte eingehalten. Genaue Gerätemodelle und Leistung der Kombination in der LG-Tabelle prüfen. Keine automatische Freigabe.'};
    };
    // These are indoor device *classes* and not the delivered room cooling
    // capacities for a given combination. LG only publishes the combined rating
    // on the linked 4-unit MU4R27.U42 table. Never divide the total by units or index.
    const indoorClasses = [[5,1.5,'1,5'],[7,2.1,'2,1'],[9,2.6,'2,6'],
        [12,3.5,'3,5'],[15,4.2,'4,2'],[18,5,'5,0–5,3'],[24,7,'7,0']];
    function recommendQuad(loads, simultaneous=null) {
        if(!Array.isArray(loads)||loads.length!==4||loads.some(x=>!Number.isFinite(x)||x<=0)
            ||(simultaneous!==null&&(!Number.isFinite(simultaneous)||simultaneous<=0)))return null;
        const requested=simultaneous??loads.reduce((sum,k)=>sum+k,0);
        const byNeed=loads.map((need,room)=>({need,room})).sort((a,b)=>a.need-b.need);
        const choices=[];
        for(const [key,rated] of Object.entries(quad)){
            if(rated+1e-8<requested)continue;
            const classes=key.split(',').map(index=>indoorClasses.find(r=>r[0]===Number(index)));
            // A smaller individual nominal class is a useful exclusion; a larger class
            // does NOT establish coverage in this exact multi-split arrangement.
            if(classes.some((r,i)=>!r||r[1]<byNeed[i].need))continue;
            const rooms=classes.map(([index,_kw,label],i)=>({...byNeed[i],index,label})).sort((a,b)=>a.room-b.room);
            choices.push({key,rated,rooms,classTotal:classes.reduce((v,r)=>v+r[1],0),state:'preselection'});
        }
        choices.sort((a,b)=>a.classTotal-b.classTotal||a.rated-b.rated||a.key.localeCompare(b.key));
        return {requested,choices};
    }
    const clean = x => String(x??'').trim();
    const searchKey = x => clean(x).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/ß/g,'ss').replace(/([\d])[,](?=\d)/g,'$1.').replace(/\s*[×x]\s*(?=\d)/g,'x');
    const textCode = x => clean(x).toUpperCase();
    const valid = m => (n(m.sellingPrice)||0)>0 && clean(m.name) && !/import[ -]?(notiz|hinweis)/i.test([m.name,m.category].join(' '));
    const fromSupplier = ([sku,name,category,cents,basis,unit,rebate,model], date) => {
        const knownSet=singles.find(r=>r[0]===sku);
        return {articleNumber:sku,name:knownSet?knownSet[1]:name, size:knownSet?String(knownSet[3]):'', bauart:knownSet?'Klimaset':'',category:knownSet?'Klimageräte':sku==='723.6168'?'Kabelkanäle':category,model,rebate,supplier:'Schiessl',
            manufacturer:knownSet?'Bosch':sku==='723.6168'?'Castel Engineering':'',
            unit:sku==='723.6168'?'Stange':basis===100?'Paket':unit==='PCE'?'Stk':unit,
            bundleLength:sku==='723.6168'?2:null,priceBasis:basis,sellingPrice:cents/100,
            listPriceSource:'Schiessl DATANORM '+date,priceIncludesVat:false,_dn:true};
    };
    const isSchiessl = m => m?._dn===true || m?.supplier==='Schiessl' || /^Schiessl DATANORM /i.test(m?.notes||'');
    const priceLabel = x => x == null ? 'nicht hinterlegt' : formatCurrency(x);
    async function addLines(pid,room,lines,quote,discounts) {
        if (lines.some(l=>l.m.priceBasis===100)) throw Error('Bitte Gebinde und Stückpreis zuerst im Materialstamm prüfen.');
        if (!lines.length || lines.some(l=>!l.p || l.p.s<=0 || !Number.isFinite(l.qty) || l.qty<=0)) throw Error('Bitte Menge und einen gültigen Verkaufspreis prüfen.');
        // All parts of a set are saved together. Sync uses the existing record format.
        const now=new Date().toISOString();
        await new Promise((resolve,reject)=>{
            const tx=db.db.transaction(['projects','materials','projectMaterials','rooms'],'readwrite');
            const mats=tx.objectStore('materials'), pm=tx.objectStore('projectMaterials');
            let failure;
            tx.oncomplete=resolve;
            tx.onabort=()=>reject(failure||tx.error||Error('Speichern abgebrochen.'));
            const current=tx.objectStore('projects').get(pid);
            const roomCheck=room?tx.objectStore('rooms').get(room):null;
            const catalogue=mats.getAll();
            catalogue.onsuccess=()=>{
                try {
                    if(!current.result)throw Error('Projekt nicht gefunden.');
                    if(room&&String(roomCheck.result?.projectId)!==String(pid))throw Error('Raum nicht gefunden.');
                    for(const {m,p,qty,description:lineDescription} of lines) {
                        let mid=m.id;
                        if(m._dn){
                            const aliases=catalogue.result.filter(x=>textCode(x.articleNumber)===textCode(m.articleNumber));
                            if(aliases.length>1||aliases.length===1&&(!isSchiessl(aliases[0])||aliases[0].unit!==m.unit))throw Error('Artikelnummer bereits mit anderer Quelle oder Einheit vorhanden. Bitte im Materialstamm prüfen.');
                            if(aliases.length===1)mid=aliases[0].id;
                            if(!mid){
                                mid=generateUUID();
                                const description=m.priceBasis===100?'DATANORM-Preiseinheit: 100 Stück':m.bundleLength?'1 Stange = '+m.bundleLength+' m':'';
                                mats.add({id:mid,name:m.name,articleNumber:m.articleNumber,category:m.category,manufacturer:m.manufacturer,
                                    unit:m.unit,size:m.size||'',bauart:m.bauart||'',bundleLength:m.bundleLength||0,sellingPrice:p.list,
                                    priceIncludesVat:false,notes:m.listPriceSource,description,createdAt:now,updatedAt:now,_synced:false});
                            }
                        }else if(m._clima){
                            const existing=root.ktmClimastore.match(m,catalogue.result);
                            if(!existing||existing.id!==mid)throw Error('Das Modell ist im Materialstamm nicht mehr eindeutig zugeordnet.');
                        }else{
                            const stored=catalogue.result.find(x=>x.id===mid);
                            const same=catalogue.result.filter(x=>ktmCatalogKey(x)===ktmCatalogKey(m));
                            if(!stored||!valid(stored)||!clean(stored.unit)||ktmCatalogKey(stored)!==ktmCatalogKey(m)||
                                ktmCatalogConflicts(same,discounts).size||round(matNetto(stored))!==round(p.list))throw Error('Material hat sich geändert. Bitte den Katalog erneut öffnen.');
                        }
                        pm.add({id:generateUUID(),projectId:pid,materialId:mid,roomId:room||null,quantity:qty,
                            unit:m.unit,price:p.sg,priceIncludesVat:true,_ktmCatalogEkNet:p.e,
                            note:m._clima?'Climastore-Listenpreis · '+m.bauart:(lineDescription||quote||''),size:m.size||'',createdAt:now,updatedAt:now,_synced:false});
                    }
                }catch(e){failure=e;tx.abort();}
            };
        });
        backgroundSyncPush().catch(e=>console.warn('Hintergrund-Sync:',e));
    }
    function multiUI(host,pick,apply,save,rooms=[]) {
        host.innerHTML='<section class="pc-multi-preselection"><h3>Vorauswahl aus 4 Raumkühllasten · LG MU4R27.U42</h3>' +
            '<p>Raumkühllasten eingeben. Die App sucht passende Geräteklassen in der LG-Kombinationstabelle. Die Geräteleistung je Raum ist dadurch <strong>nicht</strong> bestätigt.</p>' +
            '<div class="pc-multi-fields" data-pc-loads></div><p data-pc-load-note></p>' +
            '<label>Gleichzeitige Kühllast gesamt (kW), falls separat ermittelt <input type="number" min="0.01" step="any" data-pc="preselectTotal"></label>' +
            '<div data-pc-recommendations aria-live="polite"></div></section><h3>Manuelle Kombinationsprüfung</h3><label>LG Außengerät<select data-pc="multiModel"></select></label><div class="pc-multi-fields"></div><label>Gleichzeitige Kühllast gesamt (kW), falls bekannt <input type="number" min="0" step="0.1" data-pc="load"></label><p class="pc-multi-result" aria-live="polite"></p><div class="pc-multi-package"></div><details><summary>LG-Leistungs- und Anschlussgrenzen</summary><div class="table-container"><table><thead><tr><th>Außengerät</th><th>Nennkälte kW</th><th>Max. Innengeräte</th><th>Max. Index je Gerät</th><th>Max. Index gesamt</th></tr></thead><tbody>'+models.map(([id,max,each,total,kw])=>'<tr><td>'+id+'</td><td>'+kw.toLocaleString('de-AT')+'</td><td>'+max+'</td><td>'+each+'</td><td>'+total+'</td></tr>').join('')+'</tbody></table></div></details><p><a target="_blank" rel="noopener noreferrer" href="'+limitDoc+'">LG: Modellgrenzen und Leistungstabelle</a> · <a target="_blank" rel="noopener noreferrer" href="'+lgDoc+'#page=87">LG: genaue Kombinationen</a> · <a target="_blank" rel="noopener noreferrer" href="'+quadDoc+'">LG MU4R27: Vierer-Kombinationen</a></p>';
        const loadBox=host.querySelector('[data-pc-loads]');
        const loadNote=host.querySelector('[data-pc-load-note]');
        const formatted=k=>k.toLocaleString('de-AT',{minimumFractionDigits:2,maximumFractionDigits:2});
        const projectRooms=rooms.length===4?rooms:[];
        const estimates=projectRooms.length&&typeof calculateCoolingCapacity==='function'
            ?calculateCoolingCapacity(projectRooms).details:[];
        let estimated=false;
        for(let i=0;i<4;i++){
            const label=document.createElement('label');
            const name=projectRooms[i]?.name||'Raum '+(i+1);
            label.textContent=name+' · Kühllast (kW)';
            const input=document.createElement('input');
            input.type='number'; input.min='0.01'; input.step='any'; input.setAttribute('data-pc-room-load','');
            if(Number.isFinite(estimates[i]?.estimatedKW)&&estimates[i].estimatedKW>0){
                input.value=String(estimates[i].estimatedKW);
                estimated=true;
            }
            label.append(input);
            loadBox.append(label);
        }
        loadNote.textContent=estimated?'Vorbelegte Werte sind Richtwerte aus den Projekt-Raummaßen, keine detaillierte Kühllastberechnung. Bitte prüfen und bei Bedarf ersetzen.'
            :rooms.length>0&&rooms.length!==4?'Dieses Modul deckt nur eine Vierer-Kombination ab. Projekt-Räume werden daher hier nicht automatisch zugeordnet.':'Bitte ermittelte Kühllast je Raum eintragen.';
        const result=host.querySelector('[data-pc-recommendations]');
        function drawPreselection() {
            const loads=[...loadBox.querySelectorAll('input')].map(e=>n(e.value));
            const total=n(host.querySelector('[data-pc=preselectTotal]').value);
            const candidates=recommendQuad(loads,total);
            result.replaceChildren();
            const p=document.createElement('p');
            if(!candidates){
                p.textContent='Vier positive Raumkühllasten eingeben. „Gleichzeitige Kühllast gesamt“ kann leer bleiben.';
                result.append(p);return;
            }
            p.textContent='Vergleichslast gesamt: '+formatted(candidates.requested)+' kW ('+(total===null
                ?'Summe der vier Raumwerte': 'eingegebener Gleichzeitigkeitswert')+').';
            result.append(p);
            if(!candidates.choices.length){
                p.textContent+=' Keine passende Vorauswahl aus den hinterlegten LG-Zeilen. Daten oder anderes Außengerät fachlich prüfen.';
                return;
            }
            const list=document.createElement('ol');
            for(const candidate of candidates.choices.slice(0,4)){
                const item=document.createElement('li');
                item.textContent='LG-Index '+candidate.key.replaceAll(',',' + ')+': '+formatted(candidate.rated)+' kW Nennleistung gesamt. '+
                    candidate.rooms.map(({room,need,label})=>(projectRooms[room]?.name||'Raum '+(room+1))+' '+formatted(need)+' kW Last → '+label+' kW Geräteklasse').join(' · ');
                list.append(item);
            }
            result.append(list);
            const warning=document.createElement('p');warning.textContent='Nur Vorauswahl ohne Freigabe: Herstellerleistung je Raum, genaue Innengeräte, Leitungslängen und Betriebsbedingungen prüfen. Diese Auswahl wird nicht automatisch übernommen.';
            result.append(warning);
        }
        const select=host.querySelector('select');
        models.forEach(([id,,, ,kw],i)=>select.add(new Option(id+' · '+kw.toLocaleString('de-AT')+' kW',i)));
        select.value='5';
        const options='<option value="">Kein Gerät</option>'+indoorClasses.map(([i,_kw,k])=>'<option value="'+i+'">'+k+' kW Klasse · Index '+i+'</option>').join('');
        for(let i=1;i<=5;i++) host.querySelector('.pc-multi-fields').insertAdjacentHTML('beforeend','<label>Raum '+i+'<select data-pc-room>'+options+'</select></label>');
        function check(){
            drawPreselection();
            const selected=[...host.querySelectorAll('[data-pc-room]')].map(e=>Number(e.value)).filter(Boolean);
            const x=limits(models[Number(select.value)],selected,n(host.querySelector('[data-pc=load]').value));
            const v=host.querySelector('.pc-multi-result');
            v.dataset.state=x.state;
            v.textContent=selected.length+' / '+x.max+' Anschlüsse · Index '+x.sum+' / '+x.total+' · '+x.reason;
            const box=host.querySelector('.pc-multi-package');
            box.replaceChildren();
            if(x.state!=='verified')return;
            const indoor={9:'AA09SP.NS1',12:'AA12SP.NS1',18:'AA18SP.NS1'};
            const order=[x.name,...selected.map(i=>indoor[i]||'')];
            if(order.some(i=>!i))return;
            const matched=order.map(pick);
            const summary=document.createElement('p');
            summary.textContent='Konkrete LG-Auswahl: '+order.join(' + ')+'.'+(matched.some(m=>!m)?' Für mindestens ein Gerätemodell fehlt ein eindeutiger Preis.':'');
            box.append(summary);
            if(matched.some(m=>!m)||!save)return;
            const lines=[...new Set(order)].map(id=>{
                const m=matched[order.indexOf(id)];return {m,p:apply(m,false),qty:order.filter(y=>y===id).length};
            });
            const b=document.createElement('button');
            b.type='button'; b.className='btn btn-primary';b.textContent='Kombination übernehmen';
            b.addEventListener('click',async()=>{
                b.disabled=true;
                try {await save(lines,'LG Multi-Split: '+order.join(' + '));}catch(e){showToast(e.message,'error');b.disabled=false;}
            });
            box.append(b);
        }
        host.addEventListener('input',check);check();return check;
    }
    async function open(projectId=null,roomId=null,sourcePreset=null) {
        const shell=document.createElement('section');shell.className='ktm-market pc';
        let added=0, adding=false;
        const overlay=projectId!=null?showModal('Material zum Projekt','<div class="pc-host"></div>',null,()=>{if(added)app.reloadProject(projectId);},{wide:true}):null;
        const done=overlay?.querySelector('.cancel-btn');
        const projectAction=done?document.createElement('button'):null;
        let reviewing=false;
        if(done){
            done.textContent='Zurück zum Projekt';
            done.parentElement.classList.add('pc-project-actions');
            projectAction.type='button';
            projectAction.className='btn btn-primary pc-project-action';
            projectAction.dataset.pcProjectAction='';
            projectAction.hidden=true;
            done.after(projectAction);
        }
        if(overlay) overlay.querySelector('.pc-host').append(shell);
        else contentArea.replaceChildren(shell);
        shell.innerHTML='<p>Katalog wird geladen …</p>';
        const [allMaterials,discounts,raw,rooms,buyerDiscount,clima,materialCatalogue]=await Promise.all([
            db.getAll('materials'),getDealerDiscounts(),ktmPrivatePrices.get('feed').catch(()=>null),
            projectId==null?[]:db.getByIndex('rooms','projectId',projectId),getMaterialCustomerDiscount(),root.ktmClimastore.get().catch(()=>[]),root.ktmMaterialCatalog.load()
        ]);
        const catalog=allMaterials.filter(materialCatalogue.isActive);
        const supplier=raw?{...raw,rows:raw.rows.map(row=>fromSupplier(row,raw.date))}:{rows:[],date:null,excluded:null};
        if(!shell.isConnected)return;
        const isOwn=m=>clean(m.name)&&!isLaborPos(m)&&!/import[ -]?(notiz|hinweis)/i.test([m.name,m.category].join(' '));
        const own=catalog.filter(isOwn); let groups;
        function rebuild(){
            groups=new Map();
            for(const m of own){
                const id=ktmCatalogKey(m);if(!groups.has(id))groups.set(id,[]);
                groups.get(id).push(m);
            }
        }
        rebuild();
        const areaApi=root.ktmCatalogAreas;
        const seriesApi=root.ktmSeriesCatalog;
        const technocold=root.ktmTechnocold?.isMaterial||(()=>false);
        const areaTabs=[{id:'all',label:'Alle'},...(areaApi?.areas||[]),
            ...(own.some(technocold)||sourcePreset==='technocold'?[{id:'technocold',label:'Technocold'}]:[])];
        const sections=[
            ['climate','Klimageräte','klima'],['condensate','Kondensat','klima'],['hoses','Kondensatschläuche','klima'],
            ['heating','Ablaufheizungen','klima'],['copper','Kupfer','klima'],
            ['stand','Big Foot & Standfüße','montage'],['brackets','Außenwandkonsolen','montage'],['fixings','Befestigungsmaterial','montage']
        ];
        const showAreas='<nav class="pc-areas" aria-label="Katalogbereiche">'+areaTabs.map(({id,label})=>
            '<button type="button" class="btn btn-outline btn-sm" data-pc-area="'+escapeHtml(id)+'" aria-pressed="'+(id==='klima')+'">'+escapeHtml(label)+'</button>').join('')+'</nav>';
        const showSections='<nav class="pc-sections" aria-label="Häufig benötigte Artikel">'+sections.map(([key,label])=>
            '<button type="button" class="btn btn-outline btn-sm" data-pc-section="'+key+'" aria-pressed="false">'+label+'</button>').join('')+'</nav>';
        shell.classList.add('pc-customer-mode','pc-book');
        shell.innerHTML='<header class="pc-book-head"><p class="pc-book-kicker">KTM · KLIMA &amp; MONTAGE</p><h2>Produktkatalog</h2>'+
          '<p>Modelle vergleichen, technische Daten ansehen und Artikel auswählen. Verkaufspreise inkl. USt.</p>'+
          (projectId==null?'':'<p class="pc-added" aria-live="polite">Deine Auswahl kannst du direkt in dieses Projekt übernehmen.</p>')+'</header>'+
          showAreas+showSections+'<div class="pc-display-choices"><button type="button" class="btn btn-outline btn-sm" data-pc="build" aria-pressed="false">Multi-Split zusammenstellen</button><button type="button" class="btn btn-outline btn-sm" data-pc="basket" hidden>Auswahl (0)</button></div><div class="pc-basket" hidden></div>'+
          '<div class="pc-book-layout"><aside class="pc-book-sidebar"><div class="km-filters pc-filters"><label class="km-search">Suche<input type="search" data-km="q" placeholder="Modell, Serie, Leistung oder Artikelnummer"></label>'+
          (projectId!=null&&roomId==null&&rooms.length?'<label>Raum<select data-pc="room"><option value="">Ganzes Projekt</option></select></label>':'')+
          '<label>Hersteller<select data-pc="brand"></select></label><div class="pc-brand-chips" aria-label="Hersteller auswählen"></div>'+
          '<label data-pc-split-label>Split-Typ<select data-pc="split"><option value="">Alle Geräte</option><option value="single">Single-Split</option><option value="multi">Multi-Split</option><option value="unknown">Zuordnung offen</option></select></label>'+
          '<label>Warengruppe<select data-pc="category"></select></label>'+
          '<label>Preisstatus<select data-pc="state"><option value="priced">Mit Preis</option><option value="missing">Ohne Preis / Preis prüfen</option><option value="">Alle Artikel</option></select></label>'+
          (projectId!=null&&(supplier.rows.length||clima?.length)?'<label>Katalogbestand<select data-pc="source"><option value="own">Eigener Katalog</option><option value="">Alle verfügbaren Artikel</option>'+
                (supplier.rows.length?'<option value="dn">Schiessl</option>':'')+(clima?.length?'<option value="clima">Climastore</option>':'')+'</select></label>':'<input type="hidden" data-pc="source" value="own">')+
          '</div></aside><div class="pc-book-content"><p class="km-results" aria-live="polite"></p><div class="km-items pc-series-items"></div><button type="button" class="btn btn-outline km-more">Weitere Serien und Artikel</button><div class="pc-multi" hidden></div></div></div>';
        const f=k=>shell.querySelector('[data-pc='+k+']'), q=shell.querySelector('[data-km=q]');
        if(projectId==null&&(sourcePreset==='clima'||new URLSearchParams(location.search).get('katalog')==='climastore')){
            f('source').value='clima';
        }else if(projectId==null&&sourcePreset==='schiessl'){
            f('source').value='dn';
        }
        for(const r of rooms) f('room')?.add(new Option(r.name||'Raum',String(r.id)));
        const guide=root.ktmCatalogGuide;
        const category=m=>guide.isDevice(m)?'Klimageräte':clean(m.category)||'Ohne Warengruppe';
        const cn=new Intl.Collator('de',{numeric:true});
        const items=shell.querySelector('.km-items'), more=shell.querySelector('.km-more'), result=shell.querySelector('.km-results'), multi=shell.querySelector('.pc-multi');
        const toRow=(m,state='priced')=>({name:m.name,cat:category(m),m,state,brand:guide.brand(m),split:guide.type(m),
            hay:searchKey([m.name,m.articleNumber,textCode(m.articleNumber).replace(/\s/g,''),m.model,m.manufacturer,m.supplier,m.size,m.category,m.bauart,m.series].join(' '))});
        let rows;
        function buildRows(){
            rows=[
                ...[...groups.values()].flatMap(g=>{
                    const conflict=ktmCatalogConflicts(g,discounts).size>0||g.some(m=>materialCatalogue.needsReview(m,'list'));
                    return conflict?g.map(m=>toRow(m,'conflict')):[toRow(g[0],valid(g[0])?'priced':'missing')];
                }),
                ...supplier.rows.map(m=>toRow(m)),
                ...(clima||[]).map(m=>{
                    const existing=root.ktmClimastore.match(m,catalog);
                    return toRow({...m,id:existing?.id,_catalogMatch:!!existing});
                })
            ];
            // Preserve source-verified legacy LG Single-Split pairs without making
            // duplicate offers or inventing a bundle price.
            for(const [sku,name,partCodes,kw,doc] of singles.filter(x=>x[1].startsWith('LG '))){
                const exact=partCodes.split(' + ');
                const known=rows.some(r=>r.m&&isExactExistingSet(r.m,exact));
                if(known)continue;
                const pair=exact.map(code=>{
                    const list=rows.filter(r=>source(r)==='own'&&r.state==='priced'&&r.brand==='LG'&&[r.m?.articleNumber,r.m?.model].some(v=>textCode(v)===code));
                    return list.length===1?list[0].m:null;
                });
                if(pair.every(Boolean))rows.push({name,parts:partCodes,kw,doc,pair,state:'priced',brand:'LG',
                    cat:'Klimageräte',split:'single',hay:searchKey([name,partCodes,sku].join(' '))});
            }
        }
        function isExactExistingSet(m,parts){
            const full=textCode(m.articleNumber||m.model||m.name);
            return /\+/.test(full)&&parts.every(code=>full.includes(code));
        }
        buildRows();
        let shown=36,active=[],redrawModel=null,pendingOutdoor=null,modelBuilder=false,area=sourcePreset==='technocold'?'technocold':f('source').value==='own'?'klima':'all',section='';
        if(area==='technocold')f('state').value='';
        const basket=new Map(), seriesLimits=new Map();
        let basketGroups=[];
        const basketHost=shell.querySelector('.pc-basket');
        const pictureSource=r=>{
            let m=r.m;
            if(!m&&r.pair?.length===2)m={manufacturer:r.brand,articleNumber:r.parts?.replace(/\s*\+\s*/,'+')};
            const source=root.ktmPhotoSources?.lookup(m);
            if(!source)return '';
            return '<p class="pc-photo-source"><a target="_blank" rel="noopener noreferrer" href="'+escapeHtml(source.url)+'">'+escapeHtml(source.label)+' ↗</a></p>';
        };
        const renderPhoto=(r)=>{
            const m=r.m, photo=m?.id?(own.find(x=>x.id===m.id)||m):null;
            const attrs=photo?root.ktmLocalProductPhotos?.thumbAttr(photo)||'':'';
            const url=photo?.images?.[0]||photo?.image||'';
            const img=typeof url==='string'&&( /^https:\/\//i.test(url)||/^data:image\/(?:png|jpe?g|webp);base64,/i.test(url) )
                ?'<img loading="lazy" alt="'+escapeHtml(r.name)+'" src="'+escapeHtml(url)+'">':'';
            return '<div class="pc-card-image"'+attrs+'>'+ (img||guide.symbol(m,r.parts?'set':r.split))+'</div>';
        };
        const selectedRoom=()=>roomId??f('room')?.value;
        const roomRecord=()=>rooms.find(r=>String(r.id)===String(selectedRoom()));
        const saveToProject=projectId==null?null:async(lines,description)=>{
            const roomKey=selectedRoom();
            const target=roomKey==null||roomKey===''?null:roomRecord()?.id;
            if(target===undefined)throw Error('Der ausgewählte Raum ist nicht mehr verfügbar.');
            if(adding)throw Error('Die vorherige Auswahl wird noch gespeichert.');
            adding=true;if(done)done.disabled=true;
            try{
                await addLines(projectId,target,lines,description,discounts);
                added+=lines.length;
                if(!overlay.isConnected){app.reloadProject(projectId);return;}
                shell.querySelector('.pc-added').textContent=added+' Position'+(added===1?'':'en')+' hinzugefügt. Wähle weitere Artikel oder geh zurück zum Projekt.';
                showToast('Zum Projekt hinzugefügt.','success');
            }finally{adding=false;if(done)done.disabled=false;}
        };
        function apply(m,preview=true) {
            const item=m._clima?{...m,supplier:'Klimastore'}:m;
            const p=ktmCatalogPrice(item,discounts,preview?buyerDiscount:0);
            if(!p?.known||p.saleNet==null)return null;
            const ek=p.recordedEkNet??p.ekNet;
            return {list:p.listNet,s:p.saleNet,sg:p.saleGross,e:ek==null?null:round(ek),eg:ek==null?null:round(ek*1.2)};
        }
        function source(r){return r.m?r.m._dn?'dn':r.m._clima?'clima':'own':r.pair?'own':'';}
        const rowArea=r=>r.m?(areaApi?.classify(r.m)||'other'):r.cat==='Klimageräte'?'klima':'other';
        function matchesSection(row){
            if(!section)return true;
            const name=searchKey(row.m?.name||row.name).replace(/[^a-z0-9]+/g,' ');
            switch(section){
                case 'climate': return row.cat==='Klimageräte';
                case 'condensate': return !row.cat.startsWith('Ablaufheizungen') && (/kondens/.test(name)||/kondens/i.test(row.cat));
                case 'hoses': return row.cat==='Kondensat/Kondensatschläuche';
                case 'heating': return row.cat==='Ablaufheizungen';
                case 'copper': return /kupfer/.test(name);
                case 'stand': return /big\s*foot|stand\s*fuss|bodenkonsole/.test(name);
                case 'brackets': return /wand\s*konsole|aussen\s*(?:wand\s*)?konsole/.test(name);
                case 'fixings': return rowArea(row)==='montage'&&!/big\s*foot|stand\s*fuss|bodenkonsole|wand\s*konsole|aussen\s*(?:wand\s*)?konsole/.test(name);
                default: return true;
            }
        }
        const sourceRows=()=>rows.filter(x=>(area==='technocold'?technocold(x.m):area==='all'||rowArea(x)===area)&&
            matchesSection(x)&&(!f('source').value||source(x)===f('source').value));
        function changeArea(next,nextSection=''){
            if(next==='technocold'){
                f('source').value='own';f('state').value='';
            }else if(area==='technocold')f('state').value='priced';
            area=next;section=nextSection;shown=36;modelBuilder=false;pendingOutdoor=null;
            f('category').value='';f('brand').value='';f('split').value='';filters();draw();
        }
        shell.querySelector('.pc-areas')?.addEventListener('click',e=>{
            const b=e.target.closest('[data-pc-area]');if(b)changeArea(b.dataset.pcArea);
        });
        shell.querySelector('.pc-sections')?.addEventListener('click',e=>{
            const b=e.target.closest('[data-pc-section]');if(!b)return;
            const selected=sections.find(([key])=>key===b.dataset.pcSection);
            if(selected)changeArea(selected[2],section===selected[0]?'':selected[0]);
        });
        f('build').addEventListener('click',()=>{
            modelBuilder=!modelBuilder;pendingOutdoor=null;draw();
        });
        const purchaseKey=m=>[m._dn?'dn':m._clima?'clima':'own',m.id||m.articleNumber].join(':');
        const canPick=m=>Boolean(m&&materialCatalogue.isSelectable(m)&&m.priceBasis!==100&&clean(m.unit)&&(!m._clima||m._catalogMatch)&&apply(m)?.sg>0);
        const rowParts=r=>r.m?[r.m]:r.pair||[];
        function rowGross(r){
            const parts=rowParts(r);
            if(r.state!=='priced'||!parts.length)return null;
            const pp=parts.map(m=>apply(m)?.sg);
            return pp.every(v=>Number.isFinite(v)&&v>0)?round(pp.reduce((a,b)=>a+b,0)):null;
        }
        function addSelection(lines,combination=null){
            if(adding)throw Error('Die Auswahl wird gerade gespeichert.');
            if(!lines.length||!lines.every(({m,qty})=>canPick(m)&&Number.isFinite(qty)&&qty>0)){
                throw Error('Ein Artikel hat keinen bestätigten Preis oder keine eindeutige Einheit.');
            }
            if(combination){
                const k='multi:'+lines.map(({m,qty})=>purchaseKey(m)+'*'+qty).join('|');
                if(!basket.has(k))basket.set(k,{combination,lines});
            }else for(const {m,qty} of lines){
                const k=purchaseKey(m), prev=basket.get(k);
                basket.set(k,{m,qty:(prev?.qty||0)+qty});
            }
            if(projectAction){reviewing=false;basketHost.hidden=true;}
            drawBasket();
            showToast(projectAction?'Ausgewählt. Unten weiter mit „Auswahl prüfen“.':'Zur Auswahl hinzugefügt.','success');
        }
        const basketLines=preview=>[...basket.values()].flatMap(x=>x.combination?x.lines.map(l=>({...l,description:x.combination})):[x]).map(l=>({...l,p:apply(l.m,preview)}));
        function drawBasket(){
            f('basket').hidden=!basket.size;
            f('basket').textContent='Auswahl ('+basket.size+')';
            if(!basket.size){basketHost.hidden=true;reviewing=false;}
            if(projectAction){
                projectAction.hidden=!basket.size;
                projectAction.textContent=reviewing?'Ins Projekt übernehmen':'Auswahl prüfen ('+basket.size+')';
            }
            const list=basketLines(true), total=seriesApi?.total(list)??0;
            const listText=[...basket.values()].map((item,i)=>{
                const lines=item.combination?item.lines:[item];
                const listing=lines.map(({m,qty})=>escapeHtml((item.combination?qty.toLocaleString('de-AT')+' '+m.unit+' · ':'')+m.name)).join('<br>');
                const sum=seriesApi.total(lines.map(l=>({...l,p:apply(l.m)})));
                const decimalQty=!item.combination&&/^(?:m|kg|l|liter)$/i.test(item.m.unit);
                const quantity=item.combination?'':'<label class="pc-basket-quantity"><span>'+escapeHtml(item.m.unit)+'</span><input type="number" aria-label="Menge für '+
                    escapeHtml(item.m.name)+'" data-pc-quantity="'+i+'" min="'+(decimalQty?'0.01':'1')+'" step="'+(decimalQty?'any':'1')+'" value="'+item.qty+'"></label>';
                return '<li><span>'+(item.combination?'<strong>Geprüfte Multi-Split-Kombination</strong><br>':'')+listing+'</span>'+quantity+'<strong data-pc-basket-amount>'+
                    escapeHtml(sum>0?formatCurrency(sum):'Preis prüfen')+'</strong><button type="button" class="btn btn-outline btn-sm" data-pc-unselect="'+i+
                    '">Entfernen</button></li>';
            }).join('');
            basketHost.innerHTML='<h3 tabindex="-1">Deine Auswahl</h3>'+
                (projectAction?'<p data-pc-destination>Ziel: '+escapeHtml(roomRecord()?.name||(selectedRoom()?'Raum nicht verfügbar':'Ganzes Projekt'))+'</p>':'')+
                '<ul>'+listText+'</ul><p><strong data-pc-basket-total>'+escapeHtml(formatCurrency(total))+
                ' inkl. USt.</strong> · Materialauswahl, noch kein Angebot.</p>'+
                (projectId!=null?'<small>Menge prüfen und unten ins Projekt übernehmen.</small>':
                    '<button type="button" class="btn btn-primary" data-pc-choose-project>Projekt auswählen und übernehmen</button><div class="pc-basket-project"></div>');
        }
        function openBasket(){
            if(!basket.size)return;
            reviewing=true;
            basketHost.hidden=false;
            drawBasket();
            basketHost.querySelector('h3')?.focus({preventScroll:true});
            basketHost.scrollIntoView({block:'start'});
        }
        f('basket').addEventListener('click',()=>{
            if(basketHost.hidden)openBasket();
            else{basketHost.hidden=true;reviewing=false;drawBasket();}
        });
        projectAction?.addEventListener('click',()=>{
            if(reviewing)saveBasket(projectAction);
            else openBasket();
        });
        f('room')?.addEventListener('change',()=>{
            const label=basketHost.querySelector('[data-pc-destination]');
            if(label)label.textContent='Ziel: '+(roomRecord()?.name||'Ganzes Projekt');
        });
        basketHost.addEventListener('change',e=>{
            if(adding)return;
            const input=e.target.closest('[data-pc-quantity]');if(!input)return;
            const key=[...basket.keys()][Number(input.dataset.pcQuantity)], item=basket.get(key), qty=n(input.value);
            if(!item||item.combination)return;
            const decimal=/^(?:m|kg|l|liter)$/i.test(item.m.unit);
            if(!Number.isFinite(qty)||qty<(decimal ? .01 : 1)||(!decimal&&!Number.isInteger(qty))){
                input.value=item.qty;showToast('Bitte eine gültige Menge für '+item.m.unit+' eingeben.','error');return;
            }
            item.qty=qty;
            const amount=input.closest('li')?.querySelector('[data-pc-basket-amount]');
            const total=basketHost.querySelector('[data-pc-basket-total]');
            const price=apply(item.m);
            if(amount)amount.textContent=price?formatCurrency(round(price.sg*qty)):'Preis prüfen';
            if(total)total.textContent=formatCurrency(seriesApi.total(basketLines(true)))+' inkl. USt.';
        });
        basketHost.addEventListener('click',async e=>{
            if(adding)return;
            const remove=e.target.closest('[data-pc-unselect]');
            if(remove){const k=[...basket.keys()][Number(remove.dataset.pcUnselect)];basket.delete(k);drawBasket();return;}
            const choose=e.target.closest('[data-pc-choose-project]');
            if(choose){
                choose.disabled=true;
                try{
                    const projects=(await db.getAll('projects')).filter(p=>p.id!=null&&!p.archived);
                    const slot=basketHost.querySelector('.pc-basket-project');if(!slot?.isConnected)return;
                    const label=document.createElement('label'), select=document.createElement('select'), save=document.createElement('button');
                    select.setAttribute('aria-label','Zielprojekt');select.add(new Option('Projekt wählen',''));
                    projects.sort((a,b)=>cn.compare(a.name||a.title||'',b.name||b.title||'')).forEach(p=>select.add(new Option(p.name||p.title||'Projekt',String(p.id))));
                    save.type='button';save.className='btn btn-primary';save.dataset.pcApplyBasket='';save.disabled=true;save.textContent='Übernehmen';
                    select.addEventListener('change',()=>{save.disabled=!select.value;});
                    label.append(select);slot.replaceChildren(label,save);
                }catch(e){showToast(e.message||'Projektliste nicht verfügbar.','error');choose.disabled=false;}
                return;
            }
            const save=e.target.closest('[data-pc-apply-basket]');
            if(save)await saveBasket(save);
        });
        async function saveBasket(save){
            if(adding||!basket.size)return;
            save.disabled=true;
            try{
                const lines=basketLines(false);
                if(lines.some(l=>!canPick(l.m)))throw Error('Bitte die Preise der Auswahl prüfen.');
                if(saveToProject)await saveToProject(lines,'Auswahl aus dem Kundenkatalog');
                else{
                    const target=basketHost.querySelector('select[aria-label=Zielprojekt]')?.value;
                    if(!target)throw Error('Bitte ein Projekt auswählen.');
                    adding=true;try{await addLines(parseId(target),null,lines,'Auswahl aus dem Kundenkatalog',discounts);}
                    finally{adding=false;}
                    showToast('Auswahl zum Projekt hinzugefügt.','success');
                }
                basket.clear();drawBasket();
                if(projectAction&&overlay.isConnected)done.focus({preventScroll:true});
            }catch(e){showToast(e.message||'Auswahl nicht übernommen.','error');}
            finally{save.disabled=false;}
        }
        function customerCards(matches){
            const groups=seriesApi.group(matches);
            const shownGroups=groups.slice(0,shown).map(g=>({...g,visible:g.rows.slice(0,seriesLimits.get(g.title)||24)}));
            basketGroups=shownGroups;
            active=shownGroups.flatMap(g=>g.visible);
            result.textContent=shownGroups.length+' von '+groups.length+' Gruppen · '+active.length+' Modelle / Artikel sichtbar';
            more.hidden=groups.length<=shown;
            let index=0;
            items.innerHTML=shownGroups.map((group,groupIndex)=>{
                const featured=group.rows.find(r=>technocold(r.m)&&r.m.image)||group.rows.find(r=>r.m?.id)||group.rows[0];
                const highlights=seriesApi.facts(featured).filter(([field])=>['Bauart','Kältemittel','Anschlüsse laut Katalog'].includes(field)).map(([,val])=>escapeHtml(val));
                const badges=highlights.length?'<div class="pc-series-tags">'+highlights.map(val=>'<span>'+val+'</span>').join('')+'</div>':'';
                const models=group.visible.map(r=>{
                    const i=index++, price=rowGross(r), parts=rowParts(r),
                        intake=price!==null&&parts.length&&parts.every(canPick);
                    const facts=seriesApi.facts(r);
                    const power=facts.find(([k])=>k==='Kälteleistung laut Katalog')?.[1]||clean(r.m?.size);
                    const unit=r.m?.priceBasis===100?'je 100 Stk':r.m?.unit?'je '+r.m.unit:'je Set';
                    return '<div class="pc-series-model"><details><summary><span>'+escapeHtml(seriesApi.code(r))+
                        (r.name!==seriesApi.code(r)?'<small>'+escapeHtml(r.name)+'</small>':'')+'</span><span class="pc-series-power">'+escapeHtml(power)+'</span><strong>'+
                        escapeHtml(price===null?(r.state==='conflict'?'Preis prüfen':technocold(r.m)?'Preis auf Anfrage':'Preis fehlt'):formatCurrency(price)+' · '+unit)+'</strong></summary>'+
                        (technocold(r.m)&&r.m.image?renderPhoto(r):'')+'<dl>'+
                        facts.map(([key,val])=>'<dt>'+escapeHtml(key)+'</dt><dd>'+escapeHtml(val)+'</dd>').join('')+
                        '</dl></details><div class="pc-series-actions">'+(intake?'<button type="button" class="btn btn-sm btn-outline" data-pc-select="'+i+'">Zur Auswahl</button>':'')+
                        (root.ktmModelCombination?.modelType(r.m)==='outdoor'&&!r.m?._clima&&r.m?.id?'<button type="button" class="btn btn-sm btn-outline" data-pc-outdoor="'+i+'">Multi-Split prüfen</button>':'')+'</div></div>';
                }).join('');
                return '<section class="pc-series-card"><h3>'+escapeHtml(group.title)+'</h3>'+
                    '<div class="pc-series-visual">'+renderPhoto(featured)+'<div>'+badges+'<p>'+group.rows.length+' '+(group.rows.length===1?'Modell / Artikel':'Modelle / Artikel')+
                    ' · Modell für Details öffnen.</p>'+pictureSource(featured)+'</div></div><div class="pc-series-models">'+models+'</div>'+
                    (group.visible.length<group.rows.length?'<button type="button" class="btn btn-sm btn-outline" data-pc-series-more="'+groupIndex+'">Weitere Modelle / Artikel anzeigen</button>':'')+'</section>';
            }).join('')||'<p class="km-empty">Keine passenden Artikel. Suche oder Filter ändern. Artikel ohne Preis findest du unter „Preisstatus“.</p>';
            root.ktmLocalProductPhotos?.mount(items,own,()=>draw());
        }
        function filters(){
            for(const [id,title,prop] of [['category','Alle Gruppen','cat'],['brand','Alle Hersteller','brand']]){
                const opts=[...new Set(sourceRows().map(x=>x[prop]).filter(Boolean))].sort(cn.compare);
                const keep=f(id).value;
                f(id).replaceChildren(new Option(title,''),...opts.map(c=>new Option(c,c)));
                if(opts.includes(keep))f(id).value=keep;
            }
        }
        function drawBrands(){
            const chips=shell.querySelector('.pc-brand-chips');
            const distinct=[...f('brand').options].filter(o=>o.value);
            chips.replaceChildren();
            if(area!=='klima'||distinct.length<2)return;
            for(const opt of [{value:'',text:'Alle Marken'},...distinct.slice(0,14)]){
                const btn=document.createElement('button');btn.type='button';btn.className='btn btn-sm btn-outline';
                btn.textContent=opt.text;btn.setAttribute('aria-pressed',String(f('brand').value===opt.value));
                btn.addEventListener('click',()=>{f('brand').value=opt.value;shown=36;draw();});
                chips.append(btn);
            }
        }
        function draw() {
            const heading=shell.querySelector('.pc-book-head h2');
            heading.textContent=area==='technocold'?'Technocold · Hauptkatalog':'Produktkatalog';
            shell.classList.toggle('pc-show-builder',modelBuilder);
            f('build').setAttribute('aria-pressed',String(modelBuilder));
            f('build').textContent=modelBuilder?'Zurück zum Katalog':'Multi-Split zusammenstellen';
            shell.querySelector('.pc-areas')?.querySelectorAll('[data-pc-area]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.pcArea===area)));
            shell.querySelector('.pc-sections')?.querySelectorAll('[data-pc-section]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.pcSection===section)));
            if(modelBuilder){
                items.hidden=true;more.hidden=true;result.hidden=true;multi.hidden=false;
                if(!redrawModel){
                    multi.replaceChildren();
                    if(root.ktmModelCombination?.mount){
                        const candidates=[...groups.values()].map(g=>g[0]);
                        const modelHost=document.createElement('div');multi.append(modelHost);
                        redrawModel=root.ktmModelCombination.mount(modelHost,candidates,{initialOutdoor:pendingOutdoor,priceOf:m=>
                            groups.get(ktmCatalogKey(m))&&ktmCatalogConflicts(groups.get(ktmCatalogKey(m)),discounts).size?null:apply(m),
                            onApply:async (lines,description)=>{addSelection(lines,description);basketHost.hidden=false;drawBasket();basketHost.scrollIntoView({block:'nearest'});}});
                        pendingOutdoor=null;
                        if(projectId!=null&&rooms.length){
                            const exp=document.createElement('details'), summary=document.createElement('summary'), legacy=document.createElement('div');
                            summary.textContent='Vorauswahl nach Raum-Kühllast (vier Innengeräte)';exp.append(summary,legacy);multi.append(exp);
                            exp.addEventListener('toggle',()=>{if(exp.open&&!legacy.hasChildNodes())multiUI(legacy,id=>{
                                const hits=candidates.filter(m=>guide.brand(m)==='LG'&&[m.articleNumber,m.model].some(v=>textCode(v)===id));
                                return hits.length===1?hits[0]:null;
                            },apply,saveToProject,rooms);});
                        }
                    }else multi.textContent='Die Kombination kann gerade nicht geprüft werden.';
                }
                return;
            }
            if(redrawModel){redrawModel=null;multi.replaceChildren();}
            items.hidden=false;result.hidden=false;multi.hidden=true;
            drawBrands();
            shell.querySelector('[data-pc-split-label]').hidden=area!=='klima'||Boolean(section&&section!=='climate');
            const terms=searchKey(q.value).split(/\s+/).filter(Boolean);
            const base=sourceRows().filter(x=>(!f('category').value||x.cat===f('category').value)&&(!f('brand').value||x.brand===f('brand').value)&&(!f('split').value||x.cat==='Klimageräte'&&x.split===f('split').value)&&terms.every(t=>x.hay.includes(t)));
            const matches=base.filter(x=>!f('state').value||(f('state').value==='priced'?x.state==='priced':x.state!=='priced'));
            customerCards(matches);
        }
        items.addEventListener('click',async e=>{
            const moreSeries=e.target.closest('[data-pc-series-more]');
            if(moreSeries){
                const group=basketGroups[Number(moreSeries.dataset.pcSeriesMore)];
                if(group){seriesLimits.set(group.title,group.visible.length+24);draw();}
                return;
            }
            const outdoor=e.target.closest('[data-pc-outdoor]');
            if(outdoor){
                pendingOutdoor=active[Number(outdoor.dataset.pcOutdoor)]?.m;
                if(pendingOutdoor){modelBuilder=true;draw();multi.scrollIntoView({block:'start'});}
                return;
            }
            const select=e.target.closest('[data-pc-select]');
            if(select){
                const row=active[Number(select.dataset.pcSelect)];if(!row)return;
                try{addSelection(rowParts(row).map(m=>({m,qty:1})));}catch(e){showToast(e.message,'error');}
                return;
            }
        });
        for(const k of ['category','brand','state','split'])f(k).addEventListener('input',()=>{shown=36;draw();});
        f('source').addEventListener('change',()=>{shown=36;f('category').value='';f('brand').value='';filters();draw();});
        q.addEventListener('input',()=>{shown=36;draw();});
        more.addEventListener('click',()=>{shown+=36;draw();});
        filters();draw();
    }
    root.ktmCheckQuattroCombination = indices => {
        const result=limits(models.find(row=>row[0]==='MU4R27.U42'),indices);
        return {ok:result.state==='verified',rated:result.rated??null,source:quadDoc};
    };
    root.openKtmProjectCatalog = (...args) => open(...args).catch(e=>{console.error(e);showToast('Katalog konnte nicht geladen werden.','error');});
    if(typeof module!=='undefined')module.exports={limits,prices,models,fromSupplier,singles,recommendQuad};
})(globalThis);

