/* Guided, catalogue-only single-split calculation. No invented price or part. */
(function (root) {
    'use strict';
    const mounting=root.ktmMounting||(typeof module!=='undefined'?require('./45-ktm-mount'):null);
    const electrical=root.ktmElectrical||(typeof module!=='undefined'?require('./46-ktm-electrical'):null);
    const lower = v => String(v ?? '').trim().toLowerCase();
    const kw = m => {
        const size=String(m?.size??'').trim();
        const match=size.match(/^(\d+(?:[.,]\d+)?)(?:\s*kW)?$/i)||
            String(m?.name??'').match(/\b(\d+(?:[.,]\d+)?)\s*kW\b/i);
        return Number(match?.[1]?.replace(',','.'))||0;
    };
    const comp = (a,b) => String(a) === String(b);
    const boschSetCodes=new Set(['A00.7029','A00.7030','A00.7031','7733701735','7733701736','7733701737']);
    function device(m) {
        if(!String(m?.manufacturer||'').trim()||!kw(m)||!/^(?:klimageräte)(?:\s*\/|$)/i.test(String(m.category||'').trim())
            ||!['stk','set'].includes(root.ktmCatalogUnit(m.unit)))return false;
        const identity=[m.name,m.bauart,m.series].join(' ');
        if(/\bmulti(?:[ -]?split|[ -](?:innen|außen))|\b(?:vrf|vrv|quattro|quadro|trio|duo)\b/i.test(identity))return false;
        if(/\b(?:klimaset|single[ -]split[ -]set)\b/i.test(String(m.bauart??'')))return true;
        const code=String(m.articleNumber??'').trim().toUpperCase();
        if(lower(m.manufacturer)==='bosch'&&boschSetCodes.has(code)&&/\bclimate 3000i\b/i.test(identity))return true;
        const pair=code.split('+').map(x=>x.trim());
        return /\bset\b/i.test(m.name||'')&&!/\b(?:innen|außen)(?:gerät)?\s*$/i.test(m.name||'')&&
            pair.length===2&&new Set(pair).size===2&&pair.every(x=>/^[A-Z0-9][A-Z0-9./-]{3,48}$/.test(x)&&/\d/.test(x));
    }
    const testBosch = (m, code, name) => [m.articleNumber,m.name,m.series].some(v=>code.includes(String(v))) || name.test(m.name||'');
    const bosch26 = m => lower(m.manufacturer)==='bosch' && /climate 3000i\b/i.test([m.name,m.series].join(' ')) && Math.abs(kw(m)-2.6)<0.001 && testBosch(m,['A00.7029','7733701735'],/\b26\s*we\b/i);
    const bosch35 = m => lower(m.manufacturer)==='bosch' && /climate 3000i\b/i.test([m.name,m.series].join(' ')) && Math.abs(kw(m)-3.5)<0.001 && testBosch(m,['A00.7030','7733701736'],/\b35\s*we\b/i);
    const bosch53 = m => lower(m.manufacturer)==='bosch' && /climate 3000i\b/i.test([m.name,m.series].join(' ')) && Math.abs(kw(m)-5.3)<0.001 && testBosch(m,['A00.7031','7733701737'],/\b53\s*we\b/i);
    const boschManual='https://www.bosch-homecomfort.com/web-etk/documents/doc?id=573656#page=43';
    const lgSheet='https://www.lg.com/content/dam/channelbtb/lgcom/global/business/download/airsolution/2026%20LG%20Air%20Conditioner%20Catalogue_20261027_130651_.pdf#page=27';
    // LG 2026 catalogue, printed pp. 52–53. Match a complete pair, including only catalogue-specific OCR aliases.
    const lgPipes=new Map();
    for(const family of ['EZ','PZ'])for(const [size,inside,outside,insideAlias,outsideAlias,gas,max] of [
        ['09','CSJ1','CA31','CSJI','CA3I','3/8',15],
        ['12','CSJ1','CA31','CSJI','CA3I','3/8',15],
        ['18','CSK1','CL21','CSK1','CL2I','1/2',20],
        ['24','CSK1','C241','CSK1','C24I','5/8',30]
    ]){
        const idu=family+size+(family==='EZ'?'CYN.':'EYN.');
        const odu=family+size+(family==='EZ'?'CYU.':'EYU.');
        const sourceName='LG-Datenblatt ('+idu+inside+' + '+odu+outside+')';
        for(const i of [inside,insideAlias])for(const o of [outside,outsideAlias])
            lgPipes.set(idu+i+'+'+odu+o,{fluid:'1/4',gas,min:3,max,source:lgSheet,sourceName});
    }
    function spec(m){
        if(bosch26(m)||bosch35(m)||bosch53(m))return {fluid:'1/4',gas:bosch53(m)?'1/2':'3/8',
            max:bosch53(m)?30:25,source:boschManual,sourceName:'Bosch-Montageanleitung'};
        if(lower(m.manufacturer)!=='lg')return null;
        const pair=String(m.articleNumber||'').trim().toUpperCase().split('+').map(x=>x.trim()).sort().join('+');
        return lgPipes.get(pair)||null;
    }
    const configs = [
        {key:'fluid',name:'Kupferrohr · Flüssigkeit',category:'kupfer & rohrsysteme',meter:true,pipe:true},
        {key:'gas',name:'Kupferrohr · Gas',category:'kupfer & rohrsysteme',meter:true,pipe:true},
        {key:'comm',name:'Kommunikationsleitung',category:'elektroinstallation',meter:true,nameCheck:/kommunikation|verbindungsleitung|steuerleitung/i},
        {key:'drain',name:'Kondensatleitung',category:'kondensat',meter:true,nameCheck:/schlauch|rohr|leitung/i},
        {key:'duct',name:'Kabelkanal',category:'kabelkanäle',meter:true,nameCheck:/kabelkanal|optimal kanal/i},
        {key:'mount',name:'Befestigung nach Montageart',category:'befestigung & montage',meter:false,optional:true,nameCheck:/wandkonsole|standfuß|big foot|bodenkonsole/i},
        {key:'small',name:'Kleinmaterial',category:'befestigung & montage',meter:false,optional:true,nameCheck:/kleinmaterial/i}
    ];
    const installText=v=>lower(v).normalize('NFKC').replace(/⁄/g,'/');
    const installPipeDimensions=['1/4','3/8','1/2','5/8','3/4','7/8'];
    const targets={'6.35':'1/4','9.52':'3/8','12.7':'1/2','15.88':'5/8','19.05':'3/4','22.22':'7/8'};
    const preferredCopper={'1/4':'109545','3/8':'5250306','1/2':'109547'};
    function installPipeDimension(m){
        const name=installText(m.name);
        if(!/kupferrohr/.test(name)||!/isoliert|cupex/.test(name)||/unisoliert|nicht isoliert|\bblank\b|duo|twin|doppel/.test(name))return '';
        const found=[...new Set(name.match(/\b(?:1\/4|3\/8|1\/2|5\/8|3\/4|7\/8)\b/g)||[])];
        if(found.length>1)return '';
        const raw=installText(m.size).replace(/[“”′″"]/g,'').replace(/\s+/g,'').replace(',','.').replace(/(?:mm|zoll)$/,'');
        const dimension=installPipeDimensions.includes(raw)?raw:targets[raw];
        if(raw&&!dimension)return '';
        if(dimension&&found[0]&&found[0]!==dimension)return '';
        return dimension||found[0]||'';
    }
    const installPrice=(m,discounts,discount,unit)=>{
        const p=root.ktmCatalogPrice(m,discounts,discount,unit);
        if(!(p.recordedEkNet>0))return p;
        return {...p,ekNet:p.recordedEkNet,ekGross:Math.round((p.recordedEkNet*(1+p.vat)+Number.EPSILON)*100)/100,ekSource:'Hinterlegter Einkaufspreis'};
    };
    const copperPreferenceSetting='ktmPreferredCopperBySize';
    const readCopperPreferences = async () => {
        try {
            const value=JSON.parse(await getSetting(copperPreferenceSetting,'{}'));
            if(value&&typeof value==='object'&&!Array.isArray(value))
                return Object.fromEntries(installPipeDimensions.filter(k=>typeof value[k]==='string'&&value[k]).map(k=>[k,value[k]]));
        } catch { /* unreadable settings should not stop the calculator */ }
        return {};
    };
    let copperPreferenceQueue=Promise.resolve();
    function rememberInstallPipe(dimension,material){
        if(!material||!dimension||installPipeDimension(material)!==dimension)return Promise.resolve();
        const key=ktmCatalogKey(material);
        const write=copperPreferenceQueue.then(async ()=>{
            const prefs=await readCopperPreferences();
            if(prefs[dimension]!==key)await setSetting(copperPreferenceSetting,JSON.stringify({...prefs,[dimension]:key}));
        });
        copperPreferenceQueue=write.catch(()=>{});
        return write;
    }
    function preferredInstallPipe(options,dimension,price,prefs={}){
        const remembered=options.find(m=>prefs[dimension]===ktmCatalogKey(m)&&installPipeDimension(m)===dimension
            &&price(m).listNet>0&&!root.ktmMaterialCatalog?.onRequest(m));
        if(remembered)return remembered;
        const code=preferredCopper[dimension];
        if(!code)return null;
        const eligible=options.filter(m=>String(m.articleNumber||'').replace(/\s+/g,'')===code&&installPipeDimension(m)===dimension
            && price(m).recordedEkNet>0);
        return eligible.length===1?eligible[0]:null;
    }
    function preferredDrain(options){
        const exact=options.filter(m=>String(m.articleNumber||'').replace(/\s+/g,'')==='116237'&&
            /^[ck]lima[ -]?store$/i.test(String(m.supplier||'').trim())&&
            /(?:^|\D)16\s*mm\b/i.test([m.size,m.name].join(' '))&&
            root.ktmCatalogUnit(m.unit)==='bund'&&Number(m.bundleLength)===30);
        return exact.length===1?exact[0]:null;
    }
    const commSku=new Set(['5300315','5300320','5300100','5300200','12182184']);
    const commGauge=m=>String(m?.name||'').normalize('NFKC').match(/(?:^|[^\d])([45])\s*[xg×]\s*1[,.]5(?![\d,.])/i)?.[1]||'';
    const commDefault=m=>/^kommunikationskabel\s+4\s*[x×]\s*1[,.]5\s*mm[²2]$/i.test(String(m.name||'').trim())&&root.ktmCatalogUnit(m.unit)==='m';
    const climastoreComm=m=>String(m.articleNumber||'').replace(/\s+/g,'')==='105634'&&
        /^[ck]lima[ -]?store$/i.test(String(m.supplier||'').trim())&&commGauge(m)==='4'&&
        root.ktmCatalogUnit(m.unit)==='bund'&&Number(m.bundleLength)===50;
    const commCandidate=m=>/kommunikation|verbindungsleitung|steuerleitung/i.test(m.name||'')||climastoreComm(m)||
        Boolean(commGauge(m)&&commSku.has(String(m.articleNumber||'').replace(/\s+/g,'')));
    const preferredComm=opts=>{
        const exact=opts.filter(climastoreComm);
        if(exact.length===1)return exact[0];
        const hits=opts.filter(commDefault);return hits.length===1?hits[0]:null;
    };
    function communicationPrice(m,discounts,discount,unit){
        const p=installPrice(m,discounts,discount,unit);
        if(m?.customData?.ktmEkSource&&p.recordedEkNet>0)return {...p,ekSource:'Eigener Kalkulations-EK'};
        if(p.ekNet!=null||unit!=='m'||!p.known||!commGauge(m)||!commCandidate(m))return p;
        return {...p,ekNet:1,ekGross:1.2,ekSource:'Eigener Kalkulations-EK'};
    }
    root.ktmInstallMaterials={preferredDrain,pipeDimension:installPipeDimension,preferredPipe:preferredInstallPipe,price:installPrice,readCopperPreferences,rememberInstallPipe,commCandidate,preferredComm,communicationPrice};
    const emptyHeat=()=>({roomLength:'',roomWidth:'',height:'',area:'',windows:'',persons:'',dir:'sued',shade:'normal',building:'normal'});
    const decimal=v=>/^\d+(?:[.,]\d+)?$/.test(String(v??'').trim())?Number(String(v).trim().replace(',','.')):NaN;
    const finitePositive=v=>Number.isFinite(v)&&v>0;
    const entered=v=>String(v??'').trim()!=='';
    function heatGeometry(r){
        const {roomLength,roomWidth,height,area}=r||{};
        const hasSides=entered(roomLength)||entered(roomWidth);
        const l=decimal(roomLength),w=decimal(roomWidth),h=decimal(height);
        const floor=hasSides?(finitePositive(l)&&finitePositive(w)?l*w:NaN):decimal(area);
        return {area:finitePositive(floor)?floor:null,
            height:finitePositive(h)?h:null,
            heightEntered:entered(height),hasSides,
            volume:finitePositive(floor)&&finitePositive(h)&&finitePositive(floor*h)?floor*h:null};
    }
    function heatEstimate(r,calc=globalThis.calcRoomLoad){
        const g=heatGeometry(r), windows=entered(r?.windows)?decimal(r.windows):1, persons=entered(r?.persons)?decimal(r.persons):1;
        if(!g.area||(g.hasSides||g.heightEntered)&&!g.height||!Number.isSafeInteger(windows)||!Number.isSafeInteger(persons)
            ||windows<0||persons<0||typeof calc!=='function')return null;
        const previous=calc({area:g.area,windows,persons,dir:r.dir,shade:r.shade},r.building);
        // Keep the old 2.5m estimate unchanged and scale only the base building
        // component by volume. Window/people assumptions are not height-dependent.
        const rough=(previous.base*(g.height??2.5)/2.5+previous.sun+previous.glass+previous.persons)*1.05;
        return finitePositive(rough)?Math.round(rough*100)/100:null;
    }
    const measure=n=>n.toLocaleString('de-AT',{maximumFractionDigits:2});
    const heatText=n=>n==null?'Für den Überschlag Fläche oder vollständige Raummaße eingeben.':n.toLocaleString('de-AT',{minimumFractionDigits:2,maximumFractionDigits:2})+' kW geschätzte Kühllast';
    const heatHasInputs=r=>['roomLength','roomWidth','height','area','windows','persons'].some(k=>entered(r?.[k]));
    function roomHeatData(room,saved){
        const existing=room?.tech?.ktmHeatInputs;
        const validRoom=room&&Number(room.length)>0&&Number(room.width)>0&&!entered(existing?.area)&&!entered(saved?.area);
        return {...emptyHeat(),...(validRoom?{roomLength:String(room.length),roomWidth:String(room.width),height:Number(room.height)>0?String(room.height):''}:{}),
            ...(existing||{}),...(saved||{})};
    }
    function heatForm(data,open=false){
        const E=escapeHtml,r={...emptyHeat(),...data};
        const field=(k,title,step='any')=>'<label>'+title+'<input data-heat="'+k+'" type="number" step="'+step+'" min="0" inputmode="'+(step==='1'?'numeric':'decimal')+'" value="'+E(String(r[k]).replace(',','.'))+'"></label>';
        const select=(k,title,opts)=>'<label>'+title+'<select data-heat="'+k+'">'+opts.map(([value,name])=>'<option value="'+value+'"'+(r[k]===value?' selected':'')+'>'+name+'</option>').join('')+'</select></label>';
        return '<details class="ktm-heat"'+(open?' open':'')+'><summary>Fläche &amp; Kühllast</summary>'+field('area','Fläche (m²)')+
            '<p data-heat-out aria-live="polite">'+E(heatText(heatEstimate(r)))+'</p><p data-heat-hint aria-live="polite"></p>'+
            '<details data-quick-fold="heat-extra"><summary>Raummaße, Fenster und Personen</summary><div class="ktm-heat-fields">'+field('roomLength','Raumlänge (m)')+field('roomWidth','Raumbreite (m)')+field('height','Raumhöhe (m)')+field('windows','Fenster (Anzahl)','1')+field('persons','Personen (Anzahl)','1')+
            select('building','Gebäude',[['neu','Neubau / sehr gut'],['normal','Saniert / normal'],['alt','Altbau / unsaniert']])+
            select('dir','Ausrichtung',[['sued','Süd'],['west','West'],['ost','Ost'],['nord','Nord']])+
            select('shade','Beschattung',[['keine','Keine'],['normal','Normal'],['stark','Stark']])+
            '</div><p data-heat-geometry aria-live="polite"></p><small>Raummaße haben Vorrang. Ohne Höhe gelten 2,5 m, ohne weitere Angaben ein Fenster und eine Person (0 ist möglich).</small></details><small>Richtwert, keine normgerechte Auslegung.</small></details>';
    }
    function bindHeat(host,data,onEstimate){
        const details=host.querySelector('.ktm-heat');
        const draw=()=>{
            const load=heatEstimate(data),g=heatGeometry(data);
            details.querySelector('[data-heat-out]').textContent=heatText(load);
            details.querySelector('[data-heat-geometry]').textContent=g.area==null?'':measure(g.area)+' m² Fläche'+(g.volume==null?'':(' · '+measure(g.volume)+' m³ Volumen'));
            onEstimate?.(load,details.querySelector('[data-heat-hint]'));
        };
        details.addEventListener('input',e=>{const k=e.target.dataset.heat;if(k){data[k]=e.target.value;draw();}});
        draw();
        return details;
    }
    function rankSingleSets(materials,manufacturer,target,discounts={},roomLoad=null){
        if(!finitePositive(target)||!lower(manufacturer))return [];
        const clashes=ktmCatalogConflicts(materials,discounts);
        const bySize=new Map(),seen=new Set();
        for(const m of materials){
            if(!device(m)||lower(m.manufacturer)!==lower(manufacturer)
                ||/multi[- ]?split/i.test([m.bauart,m.name,m.series].join(' '))
                ||!['stk','set'].includes(ktmCatalogUnit(m.unit)))continue;
            const key=ktmCatalogKey(m);
            if(seen.has(key)||clashes.has(key)||!(ktmCatalogPrice(m,discounts,0,m.unit).saleGross>0))continue;
            seen.add(key);
            const size=kw(m);
            if(!bySize.has(size))bySize.set(size,[]);
            bySize.get(size).push(m);
        }
        const sizes=[...bySize.keys()].sort((a,b)=>a-b);
        const exact=sizes.find(x=>Math.abs(x-target)<1e-8);
        const lowerSize=exact==null?sizes.filter(x=>x<target).at(-1):null;
        const higher=sizes.filter(x=>x>target+1e-8).slice(0,2);
        return [exact??lowerSize,...higher].filter(x=>x!=null).map(size=>({
            size,kind:size<target-1e-8||finitePositive(roomLoad)&&size<roomLoad-1e-8?'check':size===exact?'exact':'higher',
            items:bySize.get(size).sort((a,b)=>String(a.name).localeCompare(String(b.name),'de',{numeric:true}))
        }));
    }
    root.ktmHeat={emptyHeat,heatEstimate,heatForm,bindHeat,heatGeometry,heatHasInputs,roomHeatData};
    const initial = () => ({ project:'',room:'',brand:'',capacity:'',length:'5',discount:null,model:'', choices:{}, profileKey:'',heatByRoom:new Map(),heatOpen:false,requestedByRoom:new Map(),confirmed:false,busy:false,folds:new Map() });
    let S = initial(), generation=0;
    const configuredMeter = m=>root.ktmCatalogUnit(m.unit)==='m'||(['rolle','bund','stange','pack','paket','karton'].includes(root.ktmCatalogUnit(m.unit))&&Number(m.bundleLength)>0);
    function usableFor(m,c,r) {
        if(lower(m.category).split('/')[0].trim()!==c.category)return false;
        if(c.key==='mount')return mounting.eligible(m);
        if(c.key==='comm'){if(!commCandidate(m))return false;}
        else if(c.nameCheck && !c.nameCheck.test(m.name||''))return false;
        if(c.key==='duct' && /bogen|deckel|formteile|endst[üu]ck|abschluss|verbinder|abzweig|kappe|winkel/i.test(m.name||''))return false;
        if(c.meter&&!configuredMeter(m)) return false;
        if(!c.meter&&!(c.key==='small'?['set','satz','stk','psch','pauschal']:['set','stk','psch','pauschal']).includes(root.ktmCatalogUnit(m.unit)))return false;
        if(c.pipe) {
            const d=installPipeDimension(m);
            if(!d)return false;
            if(!r?.[c.key] || d!==r[c.key])return false;
        }
        return true;
    }
    function ktmStandardRows(materials, model, choices, metres, discounts, discount) {
        if(!device(model||{}))return {rows:[],issues:['Kein Katalog-Set gewählt.']};
        const technical=spec(model);
        const dimensions=technical||{fluid:choices.fluidDimension,gas:choices.gasDimension};
        const distinct=(values)=>[...new Map(values.slice().reverse().map(v=>[ktmCatalogKey(v),v])).values()].reverse();
        const clashes=ktmCatalogConflicts(materials,discounts);
        const build=(part,key,title,qty,unit,candidates,optional,labor=false,netOverride)=>{
            const price=part ? (key==='comm'?communicationPrice:installPrice)(electrical.applyLaborPrice(part,netOverride),discounts,labor?0:discount,unit) : null;
            return {part,key,title,qty,unit,candidates,optional,labor,price,conflict:part && clashes.has(ktmCatalogKey(part))};
        };
        const rows=[build(model,'device','Klimaset',1,model.unit,[],false)];
        for(const c of configs){
            const price=m=>installPrice(m,discounts,discount,c.meter?'m':m.unit);
            const matching=distinct(materials.filter(m=>usableFor(m,c,dimensions))).sort((a,b)=>a.name.localeCompare(b.name,'de'));
            const priced=matching.filter(m=>!clashes.has(ktmCatalogKey(m))&&price(m).listNet>0&&!root.ktmMaterialCatalog?.onRequest(m));
            const candidates=c.pipe?priced:matching;
            const preferredBasics=priced.filter(m=>
                c.key==='duct'&&String(m.articleNumber||'').replace(/\s+/g,'')==='4100200'&&/80\s*[x×]\s*60/.test(m.name||''));
            const automatic=c.optional?null:
                (c.pipe?preferredInstallPipe(priced,dimensions[c.key],price,choices.copperPrefs):c.key==='drain'?preferredDrain(priced):c.key==='comm'?preferredComm(priced):null)||
                (preferredBasics.length===1?preferredBasics[0]:null)||(priced.length===1?priced[0]:null);
            const selected=choices[c.key]==null?automatic:
                choices[c.key]==='omit'?null:candidates.find(m=>comp(m.id,choices[c.key])||ktmCatalogKey(m)===choices[c.key])||(c.pipe?automatic:c.key==='mount'?mounting.resolveLegacy(choices[c.key],candidates,materials):null);
            const pipeSize=c.pipe && dimensions[c.key] ? ' · '+dimensions[c.key]+'″' : '';
            rows.push(build(selected,c.key,c.name+pipeSize,c.meter?metres:c.key==='mount'?mounting.quantity(selected):1,c.meter?'m':selected?.unit,candidates,c.optional));
        }
        const electric=electrical.evaluate(materials,choices.electrical,electrical.reference(model,technical),{single:true,conflicts:clashes});
        for(const x of electric.rows)rows.push(build(x.part,x.key,x.label,x.qty,x.unit,[],false,x.labor,x.netOverride));
        const issues=[...electric.issues];
        if(!technical&&(!installPipeDimensions.includes(dimensions.fluid)||!installPipeDimensions.includes(dimensions.gas)))issues.push('Rohrgrößen aus der Montageanleitung des gewählten Geräts wählen.');
        if(!Number.isFinite(metres)||metres<=0)issues.push('Leitungslänge in Metern eingeben.');
        if(technical?.min&&metres>0&&metres<technical.min)issues.push('Leitungslänge unterschreitet die Herstellergrenze für dieses Set.');
        if(technical && metres>technical.max)issues.push('Leitungslänge überschreitet die Herstellergrenze für dieses Set.');
        if(rows[1]?.part && comp(rows[1].part.id,rows[2]?.part?.id))issues.push('Flüssigkeits- und Gasleitung getrennt prüfen.');
        for(const row of rows){
            if(!row.part) {
                if(!row.optional){
                    const logs=row.candidates;
                    const detail=logs.length&&logs.every(m=>clashes.has(ktmCatalogKey(m)))?'Preiswiderspruch im Materialstamm.':
                        logs.length&&logs.every(m=>!(installPrice(m,discounts,discount,row.unit||m.unit).listNet>0))?'Netto-Listenpreis fehlt.':'Artikel zuordnen.';
                    issues.push(row.title+': '+detail);
                }
            }
            else if(row.conflict)issues.push(row.title+': Preiswiderspruch im Materialstamm.');
            else if(!(row.price.listNet>0))issues.push(row.title+': Netto-Listenpreis fehlt.');
        }
        return {rows,issues,technical,electric};
    }
    function ktmStandardOfferData(rows, discount) {
        const rate=Number(discount);
        if (!Number.isFinite(rate)||rate<0||rate>=100||!rows.length||rows.some(r=>r.part&&(!r.price?.known||r.conflict||!(r.qty>0)))) throw Error('Artikel, Preise und Rabatt prüfen.');
        return rows.filter(r=>r.part).map(r=>({materialId:r.part.id,name:r.part.name,manufacturer:r.part.manufacturer||'',articleNumber:r.part.articleNumber||'',
            category:r.part.category||'Zubehör',size:r.part.size||'',unit:r.unit,quantity:r.qty,price:r.price.listNet,priceIncludesVat:false,discount:r.labor?0:rate,
            ...(r.price.ekNet==null?{}:{purchasePriceNet:r.price.ekNet})}));
    }
    const outsidePart=row=>['supply','breaker','elecLabor','mount'].includes(row.key);
    function saveProjectKit(project,rows,choices,discount,catalogSnapshot,roomId,heat){
        const allowed=rows.filter(r=>r.part);
        if(!allowed.length||allowed.some(r=>!r.price?.known||(!(r.qty>0))))return Promise.reject(Error('Bitte Artikel und Preise prüfen.'));
        return new Promise((resolve,reject)=>{
            const tx=db.db.transaction(['projects','projectMaterials','materials','rooms'],'readwrite');
            const projects=tx.objectStore('projects'),pm=tx.objectStore('projectMaterials'),rooms=tx.objectStore('rooms');
            const p=projects.get(project.id),mats=tx.objectStore('materials').getAll();
            const r=roomId?rooms.get(roomId):null;
            const projectRooms=rooms.index('projectId').getAll(project.id);
            const existing=pm.index('projectId').getAll(project.id);
            let failure;
            tx.onabort=()=>reject(failure||tx.error||Error('Speichern abgebrochen.'));
            tx.oncomplete=resolve;
            existing.onsuccess=()=>{
                try{
                    const current=p.result;
                    if(!current||String(current.customerId)!==String(project.customerId)||roomId&&String(r.result?.projectId)!==String(project.id))
                        throw Error('Projekt oder Raum geändert. Bitte nochmals auswählen.');
                    const model=mats.result.find(m=>comp(m.id,allowed[0].part.id));
                    const check=ktmStandardRows(mats.result,model,choices,allowed.find(row=>row.key==='fluid')?.qty,{},discount);
                    // The click handler also checks vendor/price snapshots; here compare catalogue amounts inside the write transaction.
                    if(check.issues.length||JSON.stringify(check.rows.filter(r=>r.part).map(r=>[r.part.id,r.qty,r.unit,r.price.listNet,r.price.recordedEkNet]))!==JSON.stringify(allowed.map(r=>[r.part.id,r.qty,r.unit,r.price.listNet,r.price.recordedEkNet])))
                        throw Error('Materialliste hat sich geändert. Bitte Vorschlag erneut prüfen.');
                    const now=new Date().toISOString();
                    const groupKey=roomId?String(roomId):'project';
                    const existingOutside=projectRooms.result.filter(room=>room.tech?.ktmSingleOutdoorFor===groupKey);
                    if(existingOutside.length>1)throw Error('Mehrere Außengerätbereiche gefunden. Bitte im Projekt prüfen.');
                    const needsOutside=choices.electrical?.supplyRequired||allowed.some(outsidePart);
                    const outsideId=needsOutside?(existingOutside[0]?.id??generateUUID()):null;
                    const destination=row=>outsidePart(row)?outsideId:(roomId||null);
                    if(allowed.some(row=>existing.result.some(x=>comp(row.part.id,x.materialId)&&comp(x.roomId||'',destination(row)||'')&&ktmCatalogUnit(x.unit)===ktmCatalogUnit(row.unit))))
                        throw Error('Mindestens ein Artikel steht schon in diesem Raum. Nichts doppelt hinzugefügt.');
                    const old=current.calcData&&typeof current.calcData==='object'&&!Array.isArray(current.calcData)?current.calcData:{};
                    const meta=old.standardMontageDraft;
                    if(meta&&meta.discountPercent!==discount)throw Error('Im Projekt ist bereits ein anderer Kundenrabatt für die Standardmontage gespeichert. Rabatt im Angebot festlegen.');
                    const keepHeat=heatHasInputs(heat)?{...heat}:null;
                    const draft={...(meta||{}),discountPercent:discount,catalogSnapshot};
                    projects.put({...current,calcData:{...old,standardMontageDraft:draft,...(!roomId&&keepHeat?{singleCalculationHeat:keepHeat}:{})},updatedAt:now,_synced:false});
                    if(outsideId&&!existingOutside[0]){
                        const base='Außengerät'+(r?.result?.name?' · '+r.result.name:'');
                        const used=new Set(projectRooms.result.map(room=>String(room.name||'').trim().toLowerCase()));
                        let name=base;
                        for(let i=2;used.has(name.toLowerCase());i++)name=base+' '+i;
                        rooms.add({id:outsideId,projectId:project.id,name,
                            tech:{ktmSingleOutdoorFor:groupKey,ktmSupplyExisting:String(choices.electrical?.length??'').trim()!==''&&Number(choices.electrical.length)===0,devManufacturer:model.manufacturer,devModel:model.articleNumber||model.name},
                            createdAt:now,updatedAt:now,_synced:false});
                    }
                    if(roomId&&keepHeat){
                        const oldRoom=r.result, oldTech=oldRoom.tech||{};
                        tx.objectStore('rooms').put({...oldRoom,tech:{...oldTech,ktmHeatInputs:keepHeat},updatedAt:now,_synced:false});
                    }
                    for(const row of allowed){
                        const net=row.price.listNet;
                        const gross=Math.round((net*1.2+Number.EPSILON)*100)/100;
                        pm.add({id:generateUUID(),projectId:project.id,roomId:destination(row),materialId:row.part.id,quantity:row.qty,unit:row.unit,
                          size:row.part.size||'',price:gross,priceIncludesVat:true,_ktmCatalogEkNet:row.price.ekNet,
                          note:outsidePart(row)?'Außengerät · '+row.title:row.key==='assembly'?row.title:'Standardmontage',createdAt:now,updatedAt:now,_synced:false});
                    }
                }catch(e){failure=e;tx.abort();}
            };
        });
    }
    function saveSingleOffer(project,customer,roomId,heat,draft){
        return new Promise((resolve,reject)=>{
            const tx=db.db.transaction(['offers','projects','rooms'],'readwrite');
            const offers=tx.objectStore('offers'),projects=tx.objectStore('projects'),rooms=tx.objectStore('rooms');
            const current=projects.get(project.id),roomRequest=roomId?rooms.get(roomId):null;
            const id=generateUUID(),now=new Date().toISOString();
            let failure;
            tx.onabort=()=>reject(failure||tx.error||Error('Entwurf konnte nicht gespeichert werden.'));
            tx.oncomplete=()=>resolve(id);
            (roomRequest||current).onsuccess=()=>{
                try{
                    const record=current.result,room=roomRequest?.result;
                    if(!record||!comp(record.customerId,customer.id)||roomId&&!comp(room?.projectId,project.id))
                        throw Error('Projekt oder Raum geändert. Bitte nochmals auswählen.');
                    if(heatHasInputs(heat)){
                        if(room)rooms.put({...room,tech:{...(room.tech||{}),ktmHeatInputs:{...heat}},updatedAt:now,_synced:false});
                        else projects.put({...record,calcData:{...(record.calcData||{}),singleCalculationHeat:{...heat}},updatedAt:now,_synced:false});
                    }
                    offers.add({...draft,id,updatedAt:now,_synced:false});
                }catch(e){failure=e;tx.abort();}
            };
        });
    }
    async function newCustomerProject(customers,onCreated){
        const modal=showModal('Kunde und Projekt',`
            <div class="form-group"><label>Kunde</label><select id="stdCustomerMode"><option value="existing">Bestehender Kunde</option><option value="new">Neuer Kunde</option></select></div>
            <div class="form-group" id="stdCustomerExisting"><label>Bestehenden Kunden wählen</label><select id="stdCustomerId"><option value="">Bitte wählen</option>
            ${customers.map(c=>`<option value="${escapeHtml(String(c.id))}">${escapeHtml(customerDisplayName(c))}</option>`).join('')}</select></div>
            <div class="form-row" id="stdCustomerNew" hidden><label>Vorname <input id="stdCustomerFirst" maxlength="80"></label><label>Nachname <input id="stdCustomerLast" maxlength="80"></label></div>
            <p>Der Projektname wird „Klima – Kundenname“. Deine bisherige Kalkulation bleibt erhalten.</p>
        `,async overlay=>{
            const get=k=>overlay.querySelector('#'+k).value.trim();
            const mode=get('stdCustomerMode'),first=get('stdCustomerFirst'),last=get('stdCustomerLast');
            if(mode==='new'&&(!first||!last)){showToast('Bitte Vor- und Nachname eingeben.','error');return;}
            let pid;
            try{
                await new Promise((resolve,reject)=>{
                    const tx=db.db.transaction(['customers','projects'],'readwrite'),st=tx.objectStore('customers');
                    const read=st.getAll(),now=new Date().toISOString();
                    let failure;
                    tx.oncomplete=resolve;tx.onabort=()=>reject(failure||tx.error||Error('Speichern abgebrochen.'));
                    read.onsuccess=()=>{
                        try{
                            let c;
                            if(mode==='new'){
                                if(read.result.some(c=>lower(c.firstName)===lower(first)&&lower(c.lastName)===lower(last)))throw Error('Diesen Namen gibt es bereits. Bitte als bestehenden Kunden auswählen.');
                                c={id:generateUUID(),firstName:first,lastName:last,createdAt:now,updatedAt:now,_synced:false};
                                st.add(c);
                            }else c=read.result.find(c=>String(c.id)===get('stdCustomerId'));
                            if(!c)throw Error('Bitte einen Kunden wählen.');
                            pid=generateUUID();
                            tx.objectStore('projects').add({id:pid,title:'Klima – '+customerDisplayName(c),customerId:c.id,status:'Besichtigung',
                                createdAt:now,updatedAt:now,_synced:false});
                        }catch(e){failure=e;tx.abort();}
                    };
                });
            }catch(e){showToast(e.message||'Projekt konnte nicht angelegt werden.','error');return;}
            overlay.remove();backgroundSyncPush().catch(e=>console.warn(e));onCreated(pid);
        });
        if(!modal)return;
        const mode=modal.querySelector('#stdCustomerMode');
        const update=()=>{
            modal.querySelector('#stdCustomerNew').hidden=mode.value!=='new';
            modal.querySelector('#stdCustomerExisting').hidden=mode.value==='new';
        };
        if(!customers.length)mode.value='new';
        mode.addEventListener('change',update);update();
    }
    async function renderKtmStandard(reset=false,presetProject=null) {
        const turn=++generation;
        if(reset) S=initial();
        if(presetProject!=null&&String(S.project)!==String(presetProject)){S.project=String(presetProject);S.room='';S.discount=null;S.confirmed=false;delete S.choices.electrical;}
        const target=document.getElementById('contentArea');
        if(!target)return;
        const [materials,projects,customers,rooms,dd,profiles,standardRabatt,copperPrefs] = await Promise.all(['materials','projects','customers','rooms'].map(t=>db.getAll(t)).concat(
            [getDealerDiscounts(),getSetting('ktmStandardProfiles','{}').then(x=>{try{return JSON.parse(x)||{};}catch{return {};}}),getMaterialCustomerDiscount(),readCopperPreferences()]));
        if(turn!==generation || app.currentPage!=='calc' || app.ktmRoute?.mode==='multi')return;
        const E=escapeHtml, cash=x=>x==null?'fehlt':formatCurrency(x), brand=m=>String(m.manufacturer||'').trim();
        const clashes=ktmCatalogConflicts(materials,dd);
        const sets=materials.filter(m=>device(m)&&!clashes.has(ktmCatalogKey(m))&&ktmCatalogPrice(m,dd,0,m.unit).saleGross>0);
        const brands=[...new Set(sets.map(brand))].sort((a,b)=>a.localeCompare(b,'de'));
        const capacities=[...new Set(sets.filter(m=>lower(brand(m))===lower(S.brand)).map(kw))].sort((a,b)=>a-b);
        const length=Number(String(S.length).replace(',','.'));
        const project=projects.find(p=>comp(p.id,S.project));
        const inherited=project?.calcData?.standardMontageDraft?.discountPercent??standardRabatt;
        const discount=S.discount==null?inherited:parseCustomerDiscountPct(S.discount);
        const show=!!S.brand && !!S.capacity;
        const candidates=show ? [...new Map(sets.filter(m=>lower(brand(m))===lower(S.brand) && Math.abs(kw(m)-Number(S.capacity))<0.001)
            .map(m=>[ktmCatalogKey(m),m])).values()] : [];
        const model=candidates.find(m=>comp(m.id,S.model)) || (candidates.length===1?candidates[0]:null);
        const projectRooms=(project?rooms.filter(r=>comp(r.projectId,project.id)&&!r.tech?.ktmSingleOutdoorFor&&!comp(r.id,project.calcData?.quattro?.outdoorRoomId)):[]);
        const currentRoom=projectRooms.find(r=>comp(r.id,S.room));
        const heatKey=JSON.stringify([project?.id??null,currentRoom?.id??null]);
        if(!S.heatByRoom.has(heatKey))S.heatByRoom.set(heatKey,roomHeatData(currentRoom,currentRoom?null:(project?.calcData?.singleCalculationHeat||project?.calcData?.standardMontageDraft?.heat)));
        const currentHeat=S.heatByRoom.get(heatKey);
        let requestedKW=S.requestedByRoom.get(heatKey)??'';
        const customer=project && customers.find(c=>comp(c.id,project.customerId));
        const key=model ? ktmCatalogKey(model) : '';
        if(key!==S.profileKey){
            S.choices={...(profiles[key]||{})};
            // For a known size, the latest explicit stock choice takes precedence over old set profiles.
            const dimensions=spec(model||{})||{fluid:S.choices.fluidDimension,gas:S.choices.gasDimension};
            for(const f of ['fluid','gas'])if(copperPrefs[dimensions[f]])delete S.choices[f];
            S.profileKey=key;
        }
        S.choices.copperPrefs=copperPrefs;
        if(model){
            S.choices.electrical??={montage:true};
            S.choices.electrical.supplyRequired=true;
        }
        const standard=model?ktmStandardRows(materials,model,S.choices,length,dd,discount):null;
        const issue=standard?.issues||[];
        if(model && (!Number.isFinite(discount)||discount<0||discount>=100))issue.push('Kundenrabatt muss zwischen 0 und unter 100 % liegen.');
        const issues=issue.slice();
        const ready=!!standard&&!issues.length;
        const pos=ready?ktmStandardOfferData(standard.rows,discount):[];
        const calc=ready?recomputeOffer({positions:pos,vatEnabled:true,vatRate:0.20}):null;
        const opt=(value,label,current)=>`<option value="${E(String(value))}" ${comp(value,current)?'selected':''}>${E(String(label))}</option>`;
        const ekBenchmark=r=>{
            const ref=r.part?.customData?.ktmEkBenchmark;
            if(!ref||!Number.isFinite(ref.net)||ref.net<=0||ref.unit!==r.unit||typeof ref.url!=='string')return '';
            let url;try{url=new URL(ref.url);}catch{return '';}
            if(url.protocol!=='https:')return '';
            return `<small>Online-Vergleich (kein bestätigter EK): <strong>${cash(ref.net)} netto/${E(ref.unit)}</strong> · <a href="${E(url.href)}" target="_blank" rel="noopener noreferrer">${E(String(ref.label||'Preisquelle'))}</a></small>`;
        };
        const materialOptions=r=>{
            const option=m=>{
                const unit=r.unit==='m'?'m':m.unit;
                const p=ktmCatalogPrice(m,dd,discount,unit);
                const amount=r.key==='mount'?mounting.quantity(m)+' '+unit+' je Außengerät':'';
                return opt(m.id,[m.name,m.articleNumber,m.size,m.bundleLength?m.bundleLength+' m/Gebinde':'',amount,p.known?cash(p.listNet)+' Liste netto/'+unit:'Preis fehlt'].filter(Boolean).join(' · '),r.part?.id);
            };
            if(r.key!=='mount')return r.candidates.map(option).join('');
            return [['wall','Wandkonsolen · 1 je Außengerät'],['floor','Standfüße / Big Foot · 2 je Außengerät'],['frame','Komplette Bodenkonsolen · 1 je Außengerät']].map(([key,title])=>{
                const items=r.candidates.filter(m=>mounting.kind(m)===key);
                return items.length?`<optgroup label="${E(title)}">${items.map(option).join('')}</optgroup>`:'';
            }).join('');
        };
        const prev=target.querySelector(".ktm-standard");
        if(prev)electrical.readFolds(prev,S.folds);
        target.innerHTML=`<section class="ktm-standard">
          <div class="page-head"><div><h2>Schnellberechnung</h2><p>Raum → Gerät → Montage</p></div></div>
          <div class="ktm-std-inputs panel">
            <label>Anlagentyp<select id="ktmSystemType"><option value="single">Single-Split</option><option value="multi">Multi-Split</option></select></label>
            <div><label>Projekt / Kunde<select id="ktmStdProject">${opt('','Projekt wählen …',S.project)}${projects.map(p=>{const c=customers.find(x=>comp(x.id,p.customerId));return opt(p.id,(p.title||'Projekt')+(c?' · '+customerDisplayName(c):''),S.project);}).join('')}</select></label><button type="button" class="btn btn-sm btn-outline" id="ktmStdNewProject">Neues Projekt für Kunden</button></div>
            ${projectRooms.length?`<label>Raum<select id="ktmStdRoom">${opt('','Ganzes Projekt',S.room)}${projectRooms.map(r=>opt(r.id,r.name||'Raum',S.room)).join('')}</select></label>`:''}
            <div class="ktm-inline-heat"><strong>1. Fläche &amp; Kühllast</strong>${heatForm(currentHeat,true)}</div>
            <details data-quick-fold="requested"><summary>Leistung direkt eingeben</summary><label>Leistungswunsch (kW)<input type="number" min="0.01" step="any" id="ktmRequestedKW" value="${E(requestedKW)}" inputmode="decimal" placeholder="z. B. 1,5"></label></details>
            <label>2. Marke<select id="ktmStdBrand">${opt('','Marke wählen …',S.brand)}${brands.map(b=>opt(b,b,S.brand)).join('')}</select></label>
            <div class="ktm-inline-heat" data-std-suggestions aria-live="polite"></div>
            <label>Nennleistung Kühlen<select id="ktmStdKW" ${!S.brand?'disabled':''}>${opt('','Leistung wählen …',S.capacity)}${capacities.map(n=>opt(n,n.toLocaleString('de-AT')+' kW',S.capacity)).join('')}</select></label>
            <details data-quick-fold="discount"><summary>Kundenrabatt</summary><label>Kundenrabatt auf Netto (%)<input type="number" min="0" max="99.99" step="0.01" id="ktmStdDiscount" value="${E(String(S.discount??inherited))}"></label></details>
          </div>
          ${show?`<div class="panel"><h3>3. Klimagerät aus dem Materialstamm</h3>${!candidates.length?'<p>Kein preispflegbares Komplettset für diese Auswahl im Katalog. Keine automatische Kombination einzelner Geräte.</p>':
           `<label>Katalog-Set<select id="ktmStdSet">${opt('','Katalog-Set auswählen …',model?.id||'')}${candidates.map(m=>opt(m.id,[m.name,m.articleNumber].filter(Boolean).join(' · '),model?.id)).join('')}</select></label>`}</div>`:''}
          ${standard?`<div class="panel"><h3>4. Leitungen und Montage</h3>
            <label>Kältemittelleitung (m)<input id="ktmStdLength" type="number" step="0.1" min="0.1" inputmode="decimal" value="${E(S.length)}"></label>
            ${!standard.technical?`<div class="ktm-std-inputs"><label>Flüssigkeitsrohr laut Geräteunterlage<select data-stdpart="fluidDimension">${opt('','Rohrgröße wählen …',S.choices.fluidDimension)}${installPipeDimensions.map(x=>opt(x,x+'″',S.choices.fluidDimension)).join('')}</select></label><label>Gasrohr laut Geräteunterlage<select data-stdpart="gasDimension">${opt('','Rohrgröße wählen …',S.choices.gasDimension)}${installPipeDimensions.map(x=>opt(x,x+'″',S.choices.gasDimension)).join('')}</select></label></div>`:''}
            <div data-std-electrical>${electrical.form(S.choices.electrical,standard.electric,E,{single:true})}</div>
            <details class="ktm-quick-fold" data-quick-fold="material"><summary>Material und Einzelpreise (${standard.rows.filter(r=>r.part).length} Positionen)</summary>
            ${standard.technical?`<p>Rohrgrößen: <a href="${standard.technical.source}" target="_blank" rel="noopener">${E(standard.technical.sourceName)}</a>.</p>`:''}
            ${standard.rows.map(r=>`<div class="ktm-std-row"><label>${E(r.title)}${(r.key==='device'||['supply','breaker','elecLabor','assembly'].includes(r.key))?`<strong>${E(r.part?.name||'')}</strong>`:
             `<select data-stdpart="${r.key}">${opt('',r.candidates.length?'Artikel wählen …':'Kein passender Katalogartikel',r.part?.id||'')}${r.optional?opt('omit','Nicht übernehmen',S.choices[r.key]):''}
             ${materialOptions(r)}</select>`}</label>
             ${r.key==='comm'?'<small>'+(standard.technical?.source===lgSheet?'Bei diesem LG-Set nennt der <a href="'+E(lgSheet)+'" target="_blank" rel="noopener noreferrer">Herstellerkatalog</a> 4 × 1,0 mm² inkl. Schutzleiter. ':'')+
                'Art und Adernzahl nach Gerätemontageanleitung prüfen. Die Katalogauswahl ist nur für die Kalkulation.</small>':''}
             ${r.part?`<div class="ktm-std-line"><span>${r.qty.toLocaleString('de-AT')} ${E(r.unit||'')}</span><span>Liste netto je Einheit: <strong>${r.conflict?'Konflikt':cash(r.price.listNet)}</strong></span>${r.key==='mount'&&!r.conflict&&r.price.known?'<span>Position netto: <strong>'+cash(r.price.saleNet*r.qty)+'</strong></span>':''}<span>Kunde brutto: <strong>${r.conflict?'Konflikt':cash(r.price.saleGross)}</strong></span><span>${r.price.ekSource==='Eigener Kalkulations-EK'?'Kalkulations-EK':'EK'}: ${r.conflict?'Konflikt':r.price.ekGross==null?'Rabatt/EK nicht bekannt':cash(r.price.ekNet)+' netto · '+cash(r.price.ekGross)+' brutto'+(r.unit?' je '+E(r.unit):'')}</span><button type="button" class="btn btn-sm btn-outline" data-std-detail="${E(String(r.part.id))}">Im Materialstamm</button></div>${ekBenchmark(r)}`:''}</div>`).join('')}
            <details data-quick-fold="duct"><summary>Kabelkanal: Kaufmenge</summary><div data-std-duct></div></details><button type="button" class="btn btn-sm btn-outline" id="ktmStdRemember">Zuordnung für dieses Set speichern</button></details>
            ${issues.length?`<ul class="ktm-std-issues">${issues.map(x=>`<li>${E(x)}</li>`).join('')}</ul>`:`<div class="ktm-std-total">Gesamt inkl. USt. <strong>${cash(calc.total)}</strong><details data-quick-fold="total"><summary>Preisdetails</summary>Netto nach Rabatt: ${cash(calc.netAfter)} · USt.: ${cash(calc.vatAmount)}</details></div>`}
            <label class="ktm-std-confirm"><input id="ktmStdConfirm" type="checkbox" ${S.confirmed?'checked':''}> Maße, Leitungen und ausgewählte Standardartikel für dieses Projekt geprüft.</label>
            <div class="ktm-std-actions">
              <button type="button" class="btn btn-primary" id="ktmStdAddProject" ${S.busy?'disabled':''}>Positionen ins Projekt übernehmen</button>
              <button type="button" class="btn btn-outline" id="ktmStdSave" ${S.busy?'disabled':''}>Direkt zum Angebotsentwurf</button></div>
            <p id="ktmStdSaveStatus" role="status" aria-live="polite">${issues.length?'Vor dem Speichern die Hinweise oberhalb beheben.':!project?'Zum Speichern ein Projekt wählen oder anlegen.':!customer?'Angebotsentwurf: Dem Projekt fehlt ein Kunde.':''}</p></div>`:''}</section>`;
        electrical.keepFolds(target,S.folds);
        const q=id=>document.getElementById(id);
        const redraw=()=>{
            for (const id of ['ktmStdSave','ktmStdAddProject','ktmStdConfirm']) if(q(id)) q(id).disabled=true;
            return renderKtmStandard().catch(e=>showToast(e.message||'Schnellberechnung nicht verfügbar.', 'error'));
        };
        if(standard&&typeof root.renderKtmDuctNeedPanel==='function'){
            const duct=standard.rows.find(r=>r.key==='duct');
            root.renderKtmDuctNeedPanel(target.querySelector('[data-std-duct]'),{
                materials:duct.candidates,discounts:dd,selectedId:duct.part?.id,need:length,
                onSelect:part=>{S.choices.duct=part?.id??undefined;S.confirmed=false;redraw();}
            });
        }
        if(standard)electrical.bind(target.querySelector('[data-std-electrical]'),S.choices.electrical||={},()=>{S.confirmed=false;redraw();});
        q('ktmStdNewProject').onclick=()=>newCustomerProject(customers,id=>{
            const old=S.choices.electrical;
            const pending=!S.project&&old?Object.fromEntries(['cable','length','montage','montageNet','montagePreset'].filter(k=>Object.hasOwn(old,k)).map(k=>[k,old[k]])):null;
            S.project=String(id);S.room='';if(!pending)S.discount=null;S.confirmed=false;
            if(pending)S.choices.electrical=pending;else delete S.choices.electrical;
            S.heatByRoom.set(JSON.stringify([id,null]),{...currentHeat});S.requestedByRoom.set(JSON.stringify([id,null]),requestedKW);redraw();});
        const suggestionBox=target.querySelector('[data-std-suggestions]');
        const suggestions=load=>{
            const requested=decimal(requestedKW);
            const wanted=finitePositive(requested)?requested:load;
            if(!finitePositive(wanted)){
                suggestionBox.textContent='Mit Fläche oder Wunschleistung zeigt KTM passende Sets.';
                return;
            }
            if(!S.brand){
                const picks=brands.flatMap(b=>rankSingleSets(sets,b,wanted,dd,load).filter(r=>r.kind!=='check').slice(0,1).flatMap(r=>r.items.slice(0,1)));
                suggestionBox.innerHTML='<p><strong>Passende Marken und Sets ab '+E(measure(wanted))+' kW</strong></p>'+
                    (picks.length?'<ul>'+picks.map(m=>'<li>'+E(brand(m)+' · '+m.name)+' <button type="button" class="btn btn-sm btn-outline" data-select-heat-model="'+E(String(m.id))+'">Set wählen</button></li>').join('')+'</ul>':'<p>Kein bepreistes Komplettset in passender Leistungsgröße.</p>');
                return;
            }
            const result=rankSingleSets(sets,S.brand,wanted,dd,load);
            const heading='<p><strong>Single-Split-Sets für '+E(measure(wanted))+' kW</strong> · '+E(S.brand)+'</p>';
            suggestionBox.innerHTML=heading+(result.length?result.map(row=>
                '<div><strong>'+E(measure(row.size))+' kW</strong> · '+(row.kind==='check'?'Unter Richtwert / Wunsch – nur zur Prüfung':row.kind==='exact'?'Entspricht dem gewünschten Wert':'Nächstgrößere Katalogleistung')+
                '<ul>'+row.items.map(m=>'<li>'+E([m.name,m.articleNumber].filter(Boolean).join(' · '))+
                    (row.kind==='check'?'':' <button type="button" class="btn btn-sm btn-outline" data-select-heat-model="'+E(String(m.id))+'">Set wählen</button>')+'</li>').join('')+'</ul></div>'
            ).join('')+'<small>Nur Komplettsets der gewählten Marke mit eindeutigem Preis. Katalog-Nennleistung und Raum-Richtwert sind kein Nachweis der Eignung.</small>'
              :'<p>Keine passende Katalogauswahl mit eindeutigem Preis. Andere Marke wählen oder Setdaten und Preis im Materialstamm prüfen.</p>');
        };
        let firstHeatDraw=true;
        const heat=bindHeat(target,currentHeat,(load,hint)=>{
            hint.textContent=model&&load!=null&&kw(model)<load?'Gewähltes Set liegt unter dem Raum-Richtwert. Leistung prüfen.':'';
            if(!firstHeatDraw){
                S.confirmed=false;
                if(q('ktmStdConfirm'))q('ktmStdConfirm').checked=false;
                if(q('ktmStdAddProject'))q('ktmStdAddProject').disabled=true;
                if(q('ktmStdSave'))q('ktmStdSave').disabled=true;
            }
            suggestions(load);
        });
        firstHeatDraw=false;

        q('ktmRequestedKW').addEventListener('input',e=>{requestedKW=e.target.value;S.requestedByRoom.set(heatKey,requestedKW);suggestions(heatEstimate(currentHeat));});
        suggestionBox.addEventListener('click',e=>{
            const choice=e.target.closest('[data-select-heat-model]'), m=sets.find(x=>comp(x.id,choice?.dataset.selectHeatModel));
            if(!m)return;
            S.brand=brand(m);S.model=String(m.id);S.capacity=String(kw(m));S.confirmed=false;redraw();
        });
        q('ktmSystemType').onchange=e=>{if(e.target.value==='multi')app.setCalculatorMode('multi',S.project?parseId(S.project):null);};
        const bind=(id,field,action)=>{const el=q(id);if(el)el.onchange=()=>{S[field]=el.value;S.confirmed=false;action?.();redraw();};};
        bind('ktmStdBrand','brand',()=>{S.capacity='';S.model='';});bind('ktmStdKW','capacity',()=>S.model='');
        bind('ktmStdLength','length');bind('ktmStdProject','project',()=>{S.room='';S.discount=null;delete S.choices.electrical;});bind('ktmStdRoom','room',()=>delete S.choices.electrical);bind('ktmStdDiscount','discount',()=>{if(S.discount==='')S.discount=null;});bind('ktmStdSet','model');
        const status=text=>{if(q('ktmStdSaveStatus'))q('ktmStdSaveStatus').textContent=text;};
        const gate=offer=>{
            if(S.busy)return false;
            if(!project){
                status('Bitte zuerst ein Projekt wählen oder anlegen. Deine Materialauswahl bleibt erhalten.');
                if(projects.length)q('ktmStdProject').focus();
                else q('ktmStdNewProject').click();
                return false;
            }
            if(offer&&!customer){status('Im gewählten Projekt ist kein Kunde hinterlegt.');return false;}
            if(!ready){status(issues[0]||'Bitte die Materialliste prüfen.');return false;}
            if(!S.confirmed){status('Bitte Maße, Leitungen und Artikel mit dem Häkchen bestätigen.');q('ktmStdConfirm').focus();return false;}
            return true;
        };
        q('ktmStdConfirm')?.addEventListener('change',e=>{S.confirmed=e.target.checked;if(ready&&project&&customer)status('');});
        target.querySelectorAll('[data-stdpart]').forEach(x=>x.onchange=async()=>{
            const field=x.dataset.stdpart;
            S.choices[field]=x.value||undefined;
            if(field.endsWith('Dimension'))delete S.choices[field.replace('Dimension','')];
            S.confirmed=false;
            for(const id of ['ktmStdAddProject','ktmStdSave'])if(q(id))q(id).disabled=true;
            const pipe=['fluid','gas'].includes(field)?standard?.rows.find(r=>r.key===field)?.candidates.find(m=>comp(m.id,x.value)):null;
            if(pipe)try { await rememberInstallPipe(installPipeDimension(pipe),pipe); }
            catch { showToast('Kupfer-Standard konnte nicht gespeichert werden.', 'warning'); }
            redraw();
        });
        target.querySelectorAll('[data-std-detail]').forEach(x=>x.onclick=()=>app.openMaterialDetail(parseId(x.dataset.stdDetail)));
        q('ktmStdRemember')?.addEventListener('click',async()=>{
            if(!standard||!key)return;
            const configured={};
            if(!standard.technical)for(const f of ['fluidDimension','gasDimension'])if(installPipeDimensions.includes(S.choices[f]))configured[f]=S.choices[f];
            for(const r of standard.rows)if(!['device','fluid','gas','supply','breaker','elecLabor','assembly'].includes(r.key)&&r.part&&!r.conflict) configured[r.key]=ktmCatalogKey(r.part);
            if (!(await showConfirm('Diese Artikel künftig für genau dieses Klimaset vorschlagen? Es werden keine Preise geändert.', {title:'Standardmaterial merken',okText:'Zuordnung speichern'})))return;
            const raw=await getSetting('ktmStandardProfiles','{}');const prev=JSON.parse(raw)||{};
            await setSetting('ktmStandardProfiles',JSON.stringify({...prev,[key]:configured}));
            showToast('Standardzuordnung gespeichert.', 'success');redraw();
        });
        q('ktmStdAddProject')?.addEventListener('click',async ()=>{
            if(!gate(false))return;
            S.busy=true;
            if(q('ktmStdAddProject'))q('ktmStdAddProject').disabled=true;
            if(q('ktmStdSave'))q('ktmStdSave').disabled=true;
            try{
                const latest=await db.getAll('materials');
                const latestD=await getDealerDiscounts();
                const current=latest.find(m=>comp(m.id,model.id));
                const check=ktmStandardRows(latest,current,S.choices,length,latestD,discount);
                if(check.issues.length||JSON.stringify(ktmStandardOfferData(check.rows,discount))!==JSON.stringify(pos)) throw Error('Der Katalog hat sich geändert. Bitte Preise erneut prüfen.');
                await saveProjectKit(project,check.rows,S.choices,discount,new Date().toISOString(),currentRoom?.id??null,currentHeat);
                backgroundSyncPush().catch(e=>console.warn(e));
                showToast('Materialliste im Projekt gespeichert. Nichts wurde versendet.','success');
                app.navigate('projects',project.id);
            }catch(err){const reason=err.message||'Projekt konnte nicht gespeichert werden.';status(reason);showToast(reason,'error');}
            finally{S.busy=false;const add=q('ktmStdAddProject'),save=q('ktmStdSave');if(add)add.disabled=false;if(save)save.disabled=false;}
        });
        q('ktmStdSave')?.addEventListener('click',async e=>{
            if(!gate(true))return;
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
                const id=await saveSingleOffer(project,customer,currentRoom?.id??null,currentHeat,draft);
                backgroundSyncPush().catch(e=>console.warn(e));
                showToast('Angebotsentwurf angelegt. Nichts wurde versendet.', 'success');
                app.navigate('offers');await app.openOfferEdit(id);
            } catch(err){showToast(err.message||'Entwurf konnte nicht gespeichert werden.', 'error');}
            finally{S.busy=false;const save=q('ktmStdSave');if(save)save.disabled=false;}
        });
    }
    root.renderKtmStandard = renderKtmStandard;
    root.ktmSingleDevice = device;
    root.ktmSingleCapacity = kw;
    root.ktmStandardRows = ktmStandardRows;
    root.ktmStandardOfferData = ktmStandardOfferData;
    root.ktmRankSingleSets=rankSingleSets;
    if(typeof module!=='undefined')module.exports={ktmStandardRows,ktmStandardOfferData,rankSingleSets,device,kw,heatGeometry,heatEstimate};
})(globalThis);
