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
                    if(room&&roomCheck.result?.projectId!==pid)throw Error('Raum nicht gefunden.');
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
        if(done)done.textContent='Zurück zum Projekt';
        if(overlay) overlay.querySelector('.pc-host').append(shell);
        else contentArea.replaceChildren(shell);
        shell.innerHTML='<p>Katalog wird geladen …</p>';
        const [catalog,discounts,raw,saved,rooms,buyerDiscount,clima]=await Promise.all([
            db.getAll('materials'),getDealerDiscounts(),ktmPrivatePrices.get('feed').catch(()=>null),ktmPrivatePrices.get('rebate').catch(()=>null),
            projectId==null?[]:db.getByIndex('rooms','projectId',projectId),getMaterialCustomerDiscount(),root.ktmClimastore.get().catch(()=>[])
        ]);
        const supplier=raw?{...raw,rows:raw.rows.map(row=>fromSupplier(row,raw.date))}:{rows:[],date:null,excluded:null};
        const date=supplier.date?supplier.date.split('-').reverse().join('.'):'nicht geladen';
        if(!shell.isConnected)return;
        const isOwn=m=>clean(m.name)&&!isLaborPos(m)&&!/import[ -]?(notiz|hinweis)/i.test([m.name,m.category].join(' '));
        let own=catalog.filter(isOwn), groups,okOwn;
        function rebuild(){
            groups=new Map();
            for(const m of own){
                const id=ktmCatalogKey(m);if(!groups.has(id))groups.set(id,[]);
                groups.get(id).push(m);
            }
            okOwn=[...groups.values()].filter(g=>!ktmCatalogConflicts(g,discounts).size&&valid(g[0])).map(g=>g[0]);
        }
        rebuild();
        const euro = p => 'Liste netto '+priceLabel(p.list)+' · VK netto '+priceLabel(p.s)+' · VK brutto '+priceLabel(p.sg)+' · EK netto '+priceLabel(p.e)+' · EK brutto '+priceLabel(p.eg);
        const isLG=m=>clean(m.manufacturer)?textCode(m.manufacturer)==='LG':/^LG\b/i.test(clean(m.name));
        const isSet = m => /\b(?:set|komplett|kombination)\b/i.test([m.bauart,m.name].join(' '))&&!/innengerät allein|außengerät allein/i.test(m.name);
        const areaApi=root.ktmCatalogAreas;
        const seriesApi=root.ktmSeriesCatalog;
        const areaTabs=[{id:'all',label:'Alle'},...(areaApi?.areas||[])];
        const showAreas='<nav class="pc-areas" aria-label="Katalogbereiche">'+areaTabs.map(({id,label})=>
            '<button type="button" class="btn btn-outline btn-sm" data-pc-area="'+escapeHtml(id)+'" aria-pressed="'+(id==='all')+'">'+escapeHtml(label)+'</button>').join('')+'</nav>';
        shell.innerHTML = (projectId==null?'<div class="km-head"><h2>Produktkatalog</h2><p>Eigenes Material, Geräte und Lieferantenartikel an einem Ort.</p></div>':'<p class="pc-added" aria-live="polite">Raum wählen, Artikel suchen und hinzufügen. Du kannst mehrere Artikel nacheinander übernehmen.</p>')+
          showAreas+'<div class="pc-display-choices"><button type="button" class="btn btn-outline btn-sm" data-pc="customer" aria-pressed="false">Kundenkatalog</button><button type="button" class="btn btn-outline btn-sm" data-pc="build">Multi-Split zusammenstellen</button><button type="button" class="btn btn-outline btn-sm" data-pc="basket" hidden>Auswahl (0)</button></div><div class="pc-basket" hidden></div>'+
          '<nav class="pc-guide" aria-label="Klimageräte auswählen"><div class="pc-guide-choices"><button type="button" class="btn btn-primary pc-guide-entry" data-guide-action="start">Klimageräte</button><button type="button" class="btn btn-outline pc-guide-back" data-guide-action="exit" hidden>Alle Warengruppen</button></div><div class="pc-guide-step" aria-live="polite" hidden></div><div class="pc-guide-choices pc-guide-options" hidden></div></nav>'+
          '<div class="km-filters pc-filters"><label class="km-search">Suche<input type="search" data-km="q" placeholder="Name, Hersteller, Artikelnummer oder Maß"></label>'+
          (projectId!=null&&roomId==null&&rooms.length?'<label>Raum<select data-pc="room"><option value="">Ganzes Projekt</option></select></label>':'')+
          '<label data-pc-brand-label>Hersteller<select data-pc="brand"></select></label><label>Warengruppe<select data-pc="category"></select></label>'+
          '<label>Quelle<select data-pc="source"><option value="own">Eigener Materialstamm</option><option value="">Alle Quellen</option><option value="dn">Schiessl · '+escapeHtml(date)+'</option><option value="clima">Climastore · '+(clima?.length||0)+' Preiszeilen</option></select></label>'+
          '<label>Preisstatus<select data-pc="state"><option value="priced">Mit Preis</option><option value="missing">Ohne Preis / Preis prüfen</option><option value="">Alle Artikel</option></select></label></div>'+
          '<details class="pc-import"><summary>Sets und Preisoptionen</summary><div class="km-filters"><label>Ansicht<select data-pc="mode"><option value="materials">Alle Artikel</option><option value="single">Single-Split Sets</option><option value="multi">Multi-Split prüfen</option></select></label>'+
          '<label>Schiessl-Einkaufsrabatt % <input data-pc="ek" type="number" min="0" max="100" step="any"><button class="btn btn-sm btn-outline" type="button" data-pc="save">Als Standard merken</button></label>'+
          '</div>'+
          '<p>Leerer Einkaufsrabatt bedeutet unbekannter EK.</p></details>'+
          '<p class="km-meta">VK-Vorschau mit Standard-Kundenrabatt: '+buyerDiscount.toLocaleString('de-AT')+' %. Änderung unter Einstellungen → Materialstamm · Kundenrabatt.</p>'+
          (projectId==null?'<details class="pc-import"><summary>Katalogunterlagen · LG, Samsung und weitere</summary><p>Produktunterlagen zeigen Modelle, nicht deine aktuellen Preise. Eigene Seiten bleiben in diesem Browser.</p><div class="pc-links"><button class="btn btn-sm btn-outline" type="button" data-pc="documents">LG, Samsung und weitere blättern</button><button class="btn btn-sm btn-outline" type="button" data-pc="ownDocs">Eigene Katalogseiten (z. B. Tecno)</button></div><div class="pc-docpages"></div></details><details class="pc-import"><summary>Material und Lieferantenliste verwalten</summary><div class="pc-links"><button class="btn btn-sm btn-outline" type="button" data-pc="manage">Materialstamm pflegen</button><button class="btn btn-sm btn-outline" type="button" data-pc="review">Preisprüfung / Materialbedarf</button></div><p>Schiessl-Datei verwalten · '+escapeHtml(date)+' · DNEU5.zip oder DATANORM.001 bleibt in diesem Browser.</p><input type="file" data-pc="import" accept=".zip,.001"><p class="pc-import-status" aria-live="polite"></p><h4>Climastore-Nettoliste</h4><p>Die KTM-Climastore-CSV einmal komplett laden. Die Liste bleibt in diesem Browser; Angebote und Materialstamm werden nicht überschrieben.</p><input aria-label="Climastore-CSV laden" type="file" data-pc="climaImport" accept=".csv,text/csv,text/plain,.txt"><p class="pc-clima-status" aria-live="polite"></p></details>':'')+
          (projectId==null?'<div class="pc-visual-actions"><button type="button" class="btn btn-outline btn-sm" data-kmp-import>Foto-Paket laden</button></div>':'')+
          '<p class="km-results" aria-live="polite"></p><div class="km-items"></div><button type="button" class="btn btn-outline km-more">Weitere Artikel</button><div class="pc-multi" hidden></div>';
        const f=k=>shell.querySelector('[data-pc='+k+']'), q=shell.querySelector('[data-km=q]');
        f('ek').value=saved??'';
        if(projectId==null&&(sourcePreset==='clima'||new URLSearchParams(location.search).get('katalog')==='climastore')){
            f('source').value='clima';
            f('climaImport')?.closest('details')?.setAttribute('open','');
        }
        for(const r of rooms) f('room')?.add(new Option(r.name||'Raum',String(r.id)));
        f('documents')?.addEventListener('click',()=>{
            const box=shell.querySelector('.pc-docpages');
            box.innerHTML='<iframe src="katalog.html?v=44d" class="katalog-frame" title="Herstellerkatalog LG, Samsung und weitere" loading="lazy"></iframe>';
        });
        f('ownDocs')?.addEventListener('click',()=>app.renderKatalogUpload(null,shell.querySelector('.pc-docpages')).catch(e=>showToast(e.message,'error')));
        f('manage')?.addEventListener('click',()=>app.navigate('materials'));
        f('review')?.addEventListener('click',()=>root.openKtmPriceReview());
        f('import')?.addEventListener('change',async e=>{
            const file=e.target.files[0];if(!file)return;
            const status=shell.querySelector('.pc-import-status');
            e.target.disabled=true;status.textContent='Datei wird gelesen …';
            try{
                const data=await ktmPrivatePrices.importFile(file);
                if(supplier.date&&data.date<supplier.date)throw Error('Diese Liste ist älter als der im Browser gespeicherte Preisstand.');
                await ktmPrivatePrices.set('feed',data);
                showToast(data.rows.length.toLocaleString('de-AT')+' Artikel lokal geladen.','success');
                if(app.currentPage==='produktkatalog')root.openKtmProjectCatalog();
            }catch(err){
                status.textContent=err.message||'Die Liste konnte nicht geladen werden.';
                e.target.value='';e.target.disabled=false;
            }
        });
        f('climaImport')?.addEventListener('change',async e=>{
            const file=e.target.files[0];if(!file)return;
            const status=shell.querySelector('.pc-clima-status');
            e.target.disabled=true;
            try{
                if(file.size>2e6)throw Error('Die Climastore-Datei ist zu groß.');
                const imported=root.ktmClimastore.parse(await file.text());
                if(clima?.length&&!await showConfirm(
                    'Die bisherige Climastore-Liste in diesem Browser ersetzen? Bestehende Projekte und Angebote bleiben unverändert.',
                    {title:'Climastore-Liste ersetzen',okText:'Liste ersetzen',cancelText:'Behalten',danger:false}))return;
                await root.ktmClimastore.set(imported);
                showToast(imported.length+' Climastore-Preiszeilen lokal geladen.','success');
                if(app.currentPage==='produktkatalog')root.openKtmProjectCatalog(null,null,'clima');
            }catch(err){status.textContent=err.message||'Die Climastore-Liste konnte nicht geladen werden.';}
            finally{e.target.value='';e.target.disabled=false;}
        });
        const guide=root.ktmCatalogGuide;
        const category=m=>guide.isDevice(m)?'Klimageräte':clean(m.category)||'Ohne Warengruppe';
        const cn=new Intl.Collator('de',{numeric:true});
        const items=shell.querySelector('.km-items'), more=shell.querySelector('.km-more'), result=shell.querySelector('.km-results'), multi=shell.querySelector('.pc-multi');
        const toRow=(m,state='priced')=>({name:m.name,cat:category(m),m,state,brand:guide.brand(m),split:guide.type(m),
            hay:searchKey([m.name,m.articleNumber,m.model,m.manufacturer,m.size,m.category,m.bauart,m.series].join(' '))});
        let rows,sets;
        function buildRows(){
            rows=[
                ...[...groups.values()].flatMap(g=>{
                    const conflict=ktmCatalogConflicts(g,discounts).size>0;
                    return conflict?g.map(m=>toRow(m,'conflict')):[toRow(g[0],valid(g[0])?'priced':'missing')];
                }),
                ...supplier.rows.map(m=>toRow(m)),
                ...(clima||[]).map(m=>{
                    const existing=root.ktmClimastore.match(m,catalog);
                    return toRow({...m,id:existing?.id,_catalogMatch:!!existing});
                })
            ];
            sets=singles.map(([id,name,parts,kw,doc])=>{
                const ownMatches=okOwn.filter(o=>textCode(o.articleNumber)===id&&isSet(o));
                const m=ownMatches.length===1?ownMatches[0]:supplier.rows.find(x=>x.articleNumber===id);
                const pair=!m&&name.startsWith('LG')?parts.split(' + ').map(i=>{
                    const found=okOwn.filter(o=>isLG(o)&&[o.articleNumber,o.model].some(x=>textCode(x)===i));return found.length===1?found[0]:null;
                }):null;
                const knownPair=pair?.every(Boolean)?pair:null;
                return {name,parts,kw,doc,m,pair:knownPair,state:m||knownPair?'priced':'missing',brand:name.split(' ')[0],
                    cat:'Klimageräte',split:'single',hay:searchKey([name,parts,id].join(' '))};
            });
            sets.push(...rows.filter(r=>r.m?._clima&&r.m.bauart==='Single-Split Komplettset'));
        }
        buildRows();
        let shown=36,active=[],redrawMulti=null,redrawModel=null,pendingOutdoor=null,modelBuilder=false,customer=false,area='all';
        const basket=new Map(), seriesLimits=new Map();
        let basketGroups=[];
        const basketHost=shell.querySelector('.pc-basket');
        const nav=shell.querySelector('.pc-guide'), step=nav.querySelector('.pc-guide-step'), choices=nav.querySelector('.pc-guide-options');
        let guided=false,chosenBrand='',chosenType='';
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
        // Mount the import button once; card thumbnails are mounted after each redraw.
        root.ktmLocalProductPhotos?.mount(shell,catalog,()=>draw());
        function refreshGuide(){
            nav.querySelector('.pc-guide-entry').hidden=guided;
            nav.querySelector('.pc-guide-back').hidden=!guided;
            step.hidden=choices.hidden=!guided;
            f('brand').closest('label').hidden=guided;
            if(!guided)return;
            const available=sourceRows().filter(r=>r.cat==='Klimageräte');
            const brands=[...new Set(available.map(r=>r.brand||'Marke offen'))].sort(cn.compare);
            const current=chosenBrand;
            step.textContent=!current?'Klimageräte: Marke wählen':'Klimageräte › '+current+(chosenType?' › '+guide.kindNames[chosenType]:' · Split-Typ wählen');
            choices.replaceChildren();
            const btn=(action,label,value='')=>{
                const b=document.createElement('button');b.type='button';b.className='btn btn-outline';
                b.dataset.guideAction=action;b.dataset.guideValue=value;b.textContent=label;choices.append(b);
            };
            if(!current)brands.forEach(x=>btn('brand',x,x));
            else{
                btn('back-brand','Andere Marke');
                for(const key of ['single','multi','unknown']){
                    const found=available.some(r=>(r.brand||'Marke offen')===current&&r.split===key);
                    if(found&&chosenType!==key)btn('type',guide.kindNames[key],key);
                }
            }
        }
        nav.addEventListener('click',e=>{
            const b=e.target.closest('[data-guide-action]');if(!b)return;
            const action=b.dataset.guideAction;
            if(action==='start'){
                f('mode').value='materials';
                area='klima';modelBuilder=false;guided=true;chosenBrand=chosenType='';f('source').value='';q.value='';filters();f('category').value='Klimageräte';f('brand').value='';
            }else if(action==='exit'){
                area='all';modelBuilder=false;guided=false;chosenBrand=chosenType='';f('category').value='';f('brand').value='';
            }else if(action==='back-brand'){
                chosenBrand=chosenType='';q.value='';
            }else if(action==='brand'){
                chosenBrand=b.dataset.guideValue;chosenType='';q.value='';
            }else if(action==='type'){
                chosenType=b.dataset.guideValue;q.value='';
            }
            shown=36;draw();
        });
        const pickModel=id=>{
            const ownMatches=okOwn.filter(o=>isLG(o)&&[o.articleNumber,o.model].some(x=>textCode(x)===id));
            return ownMatches.length===1?ownMatches[0]:null;
        };
        const saveToProject=projectId==null?null:async(lines,description)=>{
            const target=roomId??(f('room')?.value?parseId(f('room').value):null);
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
            const defaultEk=isSchiessl(m)?pct(f('ek').value):null;
            if(m._clima){
                const p=ktmCatalogPrice({...m,supplier:'Klimastore'},discounts,preview?buyerDiscount:0);
                return {list:p.listNet,s:p.saleNet,sg:p.saleGross,e:p.ekNet==null?null:round(p.ekNet),eg:p.ekGross};
            }
            const gross=m.priceIncludesVat===true;
            const value=n(m.sellingPrice)/(gross?1.2:1);
            const buyer=preview?buyerDiscount:0;
            const p=prices(value,defaultEk,buyer);
            if(!p||isSchiessl(m))return p;
            const legacy=ktmCatalogPrice(m,discounts,buyer);
            if(legacy.recordedEkNet!=null || legacy.ekNet!=null){
                p.e=round(legacy.recordedEkNet??legacy.ekNet);p.eg=round(p.e*1.2);
            }
            return p;
        }
        const source = r=>r.m? r.m._dn?'dn':r.m._clima?'clima':'own':r.pair?'own':'';
        const catalogForMode=()=>f('mode').value==='single'?sets:rows;
        const rowArea=r=>r.m?(areaApi?.classify(r.m)||'other'):r.cat==='Klimageräte'?'klima':'other';
        const sourceRows=()=>catalogForMode().filter(x=>(area==='all'||rowArea(x)===area)&&(!f('source').value||source(x)===f('source').value||!source(x)&&f('mode').value==='single'));
        function changeArea(next){
            area=next;shown=36;modelBuilder=false;guided=false;chosenBrand=chosenType='';
            f('mode').value='materials';f('category').value='';f('brand').value='';
            filters();draw();
        }
        shell.querySelector('.pc-areas')?.addEventListener('click',e=>{
            const b=e.target.closest('[data-pc-area]');if(b)changeArea(b.dataset.pcArea);
        });
        f('customer').addEventListener('click',()=>{
            customer=!customer;
            if(customer&&area==='all'){changeArea('klima');return;}
            if(customer&&f('mode').value==='multi')f('mode').value='materials';
            shown=36;filters();draw();
        });
        f('build').addEventListener('click',()=>{
            modelBuilder=!modelBuilder;pendingOutdoor=null;
            if(modelBuilder){area='klima';guided=false;chosenBrand=chosenType='';f('mode').value='materials';}
            filters();draw();
        });
        const purchaseKey=m=>[m._dn?'dn':m._clima?'clima':'own',m.id||m.articleNumber].join(':');
        const canPick=m=>Boolean(m&&m.priceBasis!==100&&clean(m.unit)&&(!m._clima||m._catalogMatch)&&apply(m)?.sg>0);
        const rowParts=r=>r.m?[r.m]:r.pair||[];
        function rowGross(r){
            const parts=rowParts(r);
            if(r.state!=='priced'||!parts.length)return null;
            const pp=parts.map(m=>apply(m)?.sg);
            return pp.every(v=>Number.isFinite(v)&&v>0)?round(pp.reduce((a,b)=>a+b,0)):null;
        }
        function addSelection(lines,combination=null){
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
            drawBasket();
            showToast('Zur Auswahl hinzugefügt.','success');
        }
        const basketLines=preview=>[...basket.values()].flatMap(x=>x.combination?x.lines.map(l=>({...l,description:x.combination})):[x]).map(l=>({...l,p:apply(l.m,preview)}));
        function drawBasket(){
            f('basket').hidden=!basket.size;
            f('basket').textContent='Auswahl ('+basket.size+')';
            if(!basket.size)basketHost.hidden=true;
            const list=basketLines(true), total=seriesApi?.total(list)??0;
            const listText=[...basket.values()].map((item,i)=>{
                const lines=item.combination?item.lines:[item];
                const listing=lines.map(({m,qty})=>escapeHtml(qty.toLocaleString('de-AT')+' '+m.unit+' · '+m.name)).join('<br>');
                const sum=seriesApi.total(lines.map(l=>({...l,p:apply(l.m)})));
                return '<li><span>'+(item.combination?'<strong>Geprüfte Multi-Split-Kombination</strong><br>':'')+listing+'</span><strong>'+
                    escapeHtml(sum>0?formatCurrency(sum):'Preis prüfen')+'</strong><button type="button" class="btn btn-outline btn-sm" data-pc-unselect="'+i+
                    '">Entfernen</button></li>';
            }).join('');
            basketHost.innerHTML='<h3>Deine Auswahl</h3><ul>'+listText+'</ul><p><strong>'+escapeHtml(formatCurrency(total))+
                ' inkl. USt.</strong> · Materialauswahl, noch kein Angebot.</p>'+
                (projectId!=null?'<button type="button" class="btn btn-primary" data-pc-apply-basket>In dieses Projekt übernehmen</button>':
                    '<button type="button" class="btn btn-primary" data-pc-choose-project>Projekt auswählen und übernehmen</button><div class="pc-basket-project"></div>');
        }
        f('basket').addEventListener('click',()=>{basketHost.hidden=!basketHost.hidden;if(!basketHost.hidden){drawBasket();basketHost.scrollIntoView({block:'nearest'});}});
        basketHost.addEventListener('click',async e=>{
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
            if(!save||adding||!basket.size)return;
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
            }catch(e){showToast(e.message||'Auswahl nicht übernommen.','error');save.disabled=false;}
        });
        function customerCards(matches){
            const groups=seriesApi.group(matches);
            const shownGroups=groups.slice(0,shown).map(g=>({...g,visible:g.rows.slice(0,seriesLimits.get(g.title)||24)}));
            basketGroups=shownGroups;
            active=shownGroups.flatMap(g=>g.visible);
            result.textContent=shownGroups.length+' von '+groups.length+' Gruppen · '+active.length+' Modelle / Artikel sichtbar';
            more.hidden=groups.length<=shown;
            let index=0;
            items.innerHTML=shownGroups.map((group,groupIndex)=>{
                const featured=group.rows.find(r=>r.m?.id)||group.rows[0];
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
                        escapeHtml(price===null?(r.state==='conflict'?'Preis prüfen':'Preis fehlt'):formatCurrency(price)+' · '+unit)+'</strong></summary><dl>'+
                        facts.map(([key,val])=>'<dt>'+escapeHtml(key)+'</dt><dd>'+escapeHtml(val)+'</dd>').join('')+
                        '</dl></details><div class="pc-series-actions">'+(intake?'<button type="button" class="btn btn-sm btn-outline" data-pc-select="'+i+'">Zur Auswahl</button>':'')+
                        (root.ktmModelCombination?.modelType(r.m)==='outdoor'&&!r.m?._clima&&r.m?.id?'<button type="button" class="btn btn-sm btn-outline" data-pc-outdoor="'+i+'">Multi-Split prüfen</button>':'')+'</div></div>';
                }).join('');
                return '<section class="pc-series-card"><h3>'+escapeHtml(group.title)+'</h3>'+
                    '<div class="pc-series-visual">'+renderPhoto(featured)+'<div>'+badges+'<p>'+group.rows.length+' '+(group.rows.length===1?'Modell / Artikel':'Modelle / Artikel')+
                    ' · Tippe auf ein Modell für Details. Preise inkl. USt.</p></div></div><div class="pc-series-models">'+models+'</div>'+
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
        function draw() {
            shell.classList.toggle('pc-customer-mode',customer);
            items.classList.toggle('pc-series-items',customer);
            f('customer').setAttribute('aria-pressed',String(customer));
            f('customer').textContent=customer?'Normale Artikelansicht':'Kundenkatalog';
            f('build').setAttribute('aria-pressed',String(modelBuilder));
            f('build').textContent=modelBuilder?'Zurück zum Katalog':'Multi-Split zusammenstellen';
            shell.querySelector('.pc-areas')?.querySelectorAll('[data-pc-area]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.pcArea===area)));
            shell.querySelector('.pc-filters').hidden=modelBuilder;
            nav.hidden=modelBuilder;
            if(modelBuilder){
                items.hidden=true;more.hidden=true;result.hidden=true;multi.hidden=false;
                if(redrawMulti){redrawMulti=null;multi.replaceChildren();}
                if(!redrawModel){
                    multi.replaceChildren();
                    if(root.ktmModelCombination?.mount){
                        const candidates=[...groups.values()].map(g=>g[0]);
                        redrawModel=root.ktmModelCombination.mount(multi,candidates,{initialOutdoor:pendingOutdoor,priceOf:m=>
                            groups.get(ktmCatalogKey(m))&&ktmCatalogConflicts(groups.get(ktmCatalogKey(m)),discounts).size?null:apply(m),
                            onApply:async (lines,description)=>{addSelection(lines,description);basketHost.hidden=false;drawBasket();basketHost.scrollIntoView({block:'nearest'});}});
                        pendingOutdoor=null;
                    }else multi.textContent='Die Kombination kann gerade nicht geprüft werden.';
                }
                return;
            }
            if(redrawModel){redrawModel=false;multi.replaceChildren();}
            refreshGuide();
            const waiting=guided&&(!chosenBrand||!chosenType);
            const isMulti=f('mode').value==='multi';
            if(!isMulti&&waiting){
                items.hidden=true;more.hidden=true;multi.hidden=true;result.hidden=false;result.textContent='';
                items.replaceChildren();return;
            }
            multi.hidden=!isMulti;items.hidden=isMulti;result.hidden=isMulti;shell.querySelector('.pc-filters').hidden=isMulti;
            if(isMulti){more.hidden=true;if(!redrawMulti)redrawMulti=multiUI(multi,pickModel,apply,saveToProject,rooms);else redrawMulti();return;}
            const terms=searchKey(q.value).split(/\s+/).filter(Boolean);
            const base=sourceRows().filter(x=>(!guided||(x.cat==='Klimageräte'&&(x.brand||'Marke offen')===chosenBrand&&x.split===chosenType))&&(!f('category').value||x.cat===f('category').value)&&(!f('brand').value||x.brand===f('brand').value)&&terms.every(t=>x.hay.includes(t)));
            const matches=base.filter(x=>!f('state').value||(f('state').value==='priced'?x.state==='priced':x.state!=='priced'));
            if(guided)matches.sort((a,b)=>{
                const rank=r=>r.parts||r.m?.bauart?.includes('Komplettset')||r.m&&isSet(r.m)?0:1;
                return rank(a)-rank(b)||cn.compare(a.name,b.name);
            });
            if(customer&&seriesApi){customerCards(matches);return;}
            active=matches.slice(0,shown);
            const checks=base.filter(x=>x.state!=='priced').length;
            result.textContent=active.length+' von '+matches.length+' Treffern'+(checks&&f('state').value==='priced'?' · '+checks+' ohne Preis / Preis prüfen':'');
            more.hidden=matches.length<=shown;
            items.innerHTML=active.map((r,i)=>{
                const m=r.m, pp=r.state==='priced'?(m?[m]:r.pair||[]).map(x=>apply(x)):[];
                const p=pp.length&&pp.every(Boolean)?Object.fromEntries(['list','s','sg','e','eg'].map(k=>[k,pp.every(x=>x[k]!=null)?round(pp.reduce((v,x)=>v+x[k],0)):null])):null;
                const linked=m?.priceBasis===100?'Preis je 100 Stück · Gebinde vor Übernahme prüfen':m?.unit||'Set';
                const notes=[m?.articleNumber,m?.model,r.parts,m?._clima?m.bauart:'',m?.bundleLength?'1 Stange = '+m.bundleLength+' m':'',linked].filter(Boolean).join(' · ');
                return '<article class="km-card">'+renderPhoto(r)+'<div class="km-card-head"><span class="km-category">'+escapeHtml([r.cat,r.brand].filter(Boolean).join(' · '))+'</span></div><h3>'+escapeHtml(r.name)+'</h3><p class="km-meta">'+escapeHtml(notes)+'</p>'+pictureSource(r)+
                    '<p>'+escapeHtml(p?euro(p):r.state==='conflict'?'Preiswiderspruch. Vor Übernahme klären.':r.state==='missing'?'Kein bestätigter Preis hinterlegt.':'Preis prüfen.')+'</p>'+
                    (m?.supplier||r.doc?'<p>'+escapeHtml(m?.supplier||'')+(m?.rebate?' · Rabattgruppe '+escapeHtml(m.rebate):'')+(r.doc?' · <a rel="noopener noreferrer" target="_blank" href="'+r.doc+'">Herstellerdaten</a>':'')+'</p>':'')+
                    (m?._clima?'<p>'+escapeHtml(m.listPriceSource+(m._catalogNote?' · '+m._catalogNote:''))+'</p>':'')+
                    (projectId!=null&&m?._clima&&!m._catalogMatch?'<p>Nur Preisvergleich: Kein eindeutig passendes Modell im Materialstamm.</p>':'')+
                    (projectId!=null&&p&&(!m?._clima||m._catalogMatch)&&m?.priceBasis!==100&&(!m||clean(m.unit))?'<div class="pc-add"><label>Menge <input type="number" min="0.01" value="1" step="any" data-pc-qty></label><button type="button" class="btn btn-primary" data-pc-add="'+i+'">Hinzufügen</button></div>':'')+(r.state!=='priced'&&m&&!m._dn?'<button type="button" class="btn btn-outline" data-pc-price="'+i+'">Preis bearbeiten</button>':'')+'</article>';
            }).join('')||'<p class="km-empty">Keine passenden Artikel. Suche oder Filter ändern. Artikel ohne Preis findest du unter „Preisstatus“.</p>';
            root.ktmLocalProductPhotos?.mount(items,own,()=>draw());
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
            const edit=e.target.closest('[data-pc-price]');
            if(edit){
                const m=active[Number(edit.dataset.pcPrice)]?.m;
                if(m)app.openMaterialModal(m.id,{focusField:'matSellingPrice',skipNavigate:true,onSaved:async()=>{
                    own=(await db.getAll('materials')).filter(isOwn);
                    if(!shell.isConnected)return;
                    rebuild();buildRows();filters();draw();
                }});
                return;
            }
            const b=e.target.closest('[data-pc-add]');if(!b||b.disabled||adding)return;
            b.disabled=true;
            const r=active[Number(b.dataset.pcAdd)];
            const qty=n(b.closest('article').querySelector('[data-pc-qty]').value);
            const entries=(r.m?[r.m]:r.pair||[]).map(m=>({m,p:apply(m,false),qty}));
            try{
                if((r.parts||r.m?._dn||r.m?._clima)&&!Number.isInteger(qty))throw Error('Bitte eine ganze Anzahl an Sets, Stück oder Paketen eingeben.');
                await saveToProject(entries,r.parts?'Set: '+r.parts:'');b.textContent='Hinzugefügt ✓';
            }catch(err){showToast(err.message||'Konnte nicht gespeichert werden.','error');b.disabled=false;}
        });
        items.addEventListener('input',e=>{
            if(!e.target.matches('[data-pc-qty]'))return;
            const b=e.target.closest('article').querySelector('[data-pc-add]');
            if(b?.textContent==='Hinzugefügt ✓'){b.disabled=false;b.textContent='Hinzufügen';}
        });
        f('save').addEventListener('click',async ()=>{
            const v=f('ek').value;
            if((v!==''&&pct(v)==null)||f('ek').validity.badInput){showToast('Bitte 0 bis 100 % eingeben.','error');return;}
            await ktmPrivatePrices.set('rebate',v||null);root.__ktmDealerDiscounts=null;showToast(v===''?'Einkaufsrabatt zurückgesetzt.':'Schiessl-Standard gespeichert.','success');
        });
        for(const k of ['mode','source']) f(k).addEventListener('change',()=>{
            shown=36;
            if(k==='mode'&&f(k).value==='multi'){guided=false;chosenBrand=chosenType='';}
            filters();
            if(guided){chosenBrand=chosenType='';f('brand').value='';}
            draw();
        });
        f('category').addEventListener('input',()=>{
            guided=f('category').value==='Klimageräte';chosenBrand=chosenType='';shown=36;
            if(guided){f('brand').value='';q.value='';}
            draw();
        });
        for(const k of ['brand','state','ek'])f(k).addEventListener('input',()=>{shown=36;draw();});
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
