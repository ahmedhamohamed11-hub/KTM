/* Internal, read-only price comparison. Never merges offers or changes list prices. */
(function(root){
    'use strict';
    const clean=(v,n=240)=>String(v??'').trim().slice(0,n);
    const norm=v=>clean(v).toLowerCase().replace(/\s+/g,' ');
    const exact=v=>clean(v).toUpperCase().replace(/\s+/g,'');
    const sku=v=>{const s=exact(v);return /\d/.test(s)&&/^[A-Z0-9][A-Z0-9._+/:-]*$/.test(s)?s:'';};
    const positive=v=>((typeof v==='number')||(typeof v==='string'&&/^\d+(?:\.\d+)?$/.test(v.trim())))&&Number.isFinite(Number(v))&&Number(v)>0?Number(v):null;
    const unit=v=>{
        const s=root.ktmCatalogUnit?root.ktmCatalogUnit(v):norm(v).replace(/\.$/,'');
        return ({pce:'stk',piece:'stk',stück:'stk',stueck:'stk',lfm:'m',meter:'m'})[s]||s;
    };
    const isSet=m=>String(m?.articleNumber||'').includes('+')||
        /(?:^|\b)(?:komplett[ -]?set|klimaset|set)(?:\b|$)/i.test([m?.name,m?.bauart].join(' '));
    const supplier=m=>{
        const raw=clean(m?.supplier||m?.customData?.supplier,72);
        if(raw)return ({schiessl:'Schiessl',climastore:'Climastore',technocold:'Technocold'})[norm(raw)]||raw;
        if(/^Schiessl DATANORM /i.test(m?.notes||''))return 'Schiessl';
        if(/^Technocold Hauptkatalog /i.test(m?.notes||''))return 'Technocold';
        if(/^Climastore-Listenpreis\b/i.test(m?.notes||''))return 'Climastore';
        return '';
    };
    const safeUrl=v=>{
        try { const l=new URL(v); return l.protocol==='https:'&&!l.username&&!l.password ? l.href : ''; }
        catch {return '';}
    };
    const compatibleUnit=(a,b)=>!!unit(a.unit)&&unit(a.unit)===unit(b.unit)&&
        (positive(a.bundleLength)||0)===(positive(b.bundleLength)||0);
    const completeKit=m=>isSet(m)||unit(m.unit)==='set'&&(/set|kombination/i.test(m.name||'')||m.kind==='set');
    const exactKitUnit=(a,b)=>completeKit(a)&&completeKit(b)&&
        new Set([unit(a.unit),unit(b.unit)]).size===2&&[unit(a.unit),unit(b.unit)].every(u=>u==='stk'||u==='set')&&
        !positive(a.bundleLength)&&!positive(b.bundleLength);
    const identified=(a,b)=>{
        const brand=norm(a.manufacturer);
        if(!brand||brand!==norm(b.manufacturer)||(!compatibleUnit(a,b)&&!exactKitUnit(a,b)))return false;
        if(completeKit(a)!==completeKit(b))return false;
        const left=[sku(a.model),sku(a.customData?.model),sku(a.articleNumber)].filter(Boolean);
        const right=[sku(b.model),sku(b.customData?.model),sku(b.articleNumber)].filter(Boolean);
        return left.some(x=>right.includes(x));
    };
    const euro=x=>new Intl.NumberFormat('de-AT',{style:'currency',currency:'EUR'}).format(x);
    const amountOrder=x=> Math.round(x*100);
    function compare(material,{materials=[],discounts={},feed,clima=[],own=[]}={}){
        if(!material||!unit(material.unit))return [];
        const results=[];
        function add(p){
            const name=clean(p.supplier,72),amount=positive(p.amount);
            const basis=p.basis;
            if(!name||amount===null||!['net','gross'].includes(basis)||!compatibleUnit(material,p))return;
            const source=clean(p.source),date=clean(p.date,30),url=safeUrl(p.url);
            const kind=p.kind||'catalog';
            if(!['catalog','internet','stock'].includes(kind))return;
            if(kind==='internet'&&(!url||!/^20\d\d-\d\d-\d\d$/.test(date)||
               !Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date))return;
            const who=kind==='catalog'&&p.useDealerDiscount===true&&basis==='net';
            const cp=who&&root.ktmCatalogPrice?root.ktmCatalogPrice({...material,sellingPrice:amount,
                priceIncludesVat:false,purchasePrice:0,dealerDiscount:p.dealerDiscount,supplier:name,notes:''},discounts):null;
            results.push({supplier:name,amount,basis,kind,unit:clean(p.displayUnit||p.unit,30),bundleLength:positive(p.bundleLength),
                source,date,url,page:Number.isInteger(p.page)&&p.page>0?p.page:null,
                ekNet:cp?.ekNet??null,recordedEk:positive(p.recordedEk),sku:clean(p.articleNumber||p.sku,72),
                listOrigin:p.listOrigin==='internet'||p.listOrigin==='catalog'?p.listOrigin:'',
                listUplift:positive(p.listUplift),selected:!!p.selected});
        }
        // Explicit price evidence attached to this exact record (never fuzzy-matched).
        for(const p of (Array.isArray(material.customData?.ktmPriceSources)?material.customData.ktmPriceSources:[])){
            if(!p||typeof p!=='object')continue;
            if(p.manufacturer&&norm(p.manufacturer)!==norm(material.manufacturer))continue;
            // A linked vendor SKU need not equal a manufacturer's SKU.
            if(p.model&&(!sku(p.model)||![material.model,material.customData?.model,material.articleNumber].map(sku).includes(sku(p.model))))continue;
            add({...p,useDealerDiscount:['schiessl','climastore','technocold'].includes(norm(p.supplier))});
        }
        for(const m of [material,...materials]){
            const local=m===material;
            if(!local&&(String(m.id)===String(material.id)||!identified(material,m)||!supplier(m)))continue;
            if(root.ktmMaterialCatalog?.onRequest(m))continue;
            const who=supplier(m);
            const origin=local?m.customData?.ktmListPriceBasis:null;
            const sourceRows=Array.isArray(m.customData?.ktmPriceSources)?m.customData.ktmPriceSources:[];
            const originKind=origin==='internet'?'internet':origin==='catalog'?'catalog':'';
            const namedOrigin=norm(m.customData?.ktmListPriceSupplier);
            const originMatches=sourceRows.filter(x=>x?.kind===originKind&&
                (!namedOrigin||norm(x.supplier)===namedOrigin)&&compatibleUnit(m,x));
            const originEvidence=originMatches.length===1?originMatches[0]:null;
            const stockLabel=clean(m.customData?.ktmListPriceSupplier||originEvidence?.supplier,72);
            add({supplier:local&&originKind?stockLabel||who||'Materialstamm':who||'Materialstamm',
                amount:m.sellingPrice,basis:m.priceIncludesVat?'gross':'net',
                unit:m.unit,bundleLength:m.bundleLength,sku:m.articleNumber,kind:local&&originKind?'stock':who?'catalog':'stock',
                source:m.customData?.ktmListPriceSource||m.listPriceSource||m.priceSource||originEvidence?.source||
                    (/^Schiessl DATANORM |^Technocold Hauptkatalog |^Climastore-Listenpreis/i.test(m.notes||'')?m.notes:''),
                url:m.customData?.ktmListPriceUrl||m.listPriceUrl||originEvidence?.url,
                date:m.customData?.ktmListPriceDate||m.priceDate||m._catalogDate||originEvidence?.date,
                useDealerDiscount:!!who&&!originKind, dealerDiscount:m.dealerDiscount,
                recordedEk:local?m.purchasePrice:null,selected:local&&!!originKind,listOrigin:originKind,
                listUplift:local?m.customData?.ktmListPriceUplift:null});
        }
        for(const m of clima){
            if(!identified(material,m))continue;
            add({supplier:'Climastore',amount:m.sellingPrice,basis:m.priceIncludesVat?'gross':'net',
                unit:exactKitUnit(material,m)?material.unit:m.unit,displayUnit:m.unit,bundleLength:m.bundleLength,sku:m.articleNumber,source:m.listPriceSource,
                date:m._catalogDate,useDealerDiscount:true});
        }
        for(const r of own){
            const ref=r&&{...r,articleNumber:r.sku||r.articleNumber};
            if(!ref||!identified(material,ref))continue;
            add({...r,unit:exactKitUnit(material,ref)?material.unit:r.unit,displayUnit:r.unit});
        }
        const wanted=new Set([material.model,material.customData?.model,material.articleNumber].map(sku).filter(Boolean));
        for(const row of feed?.rows||[]){
            const [number,name,_category,cents,basis,u,_rebate,model]=row;
            if(basis!==1)continue; // a DATANORM hundred price is not a piece price
            const direct=norm(supplier(material))==='schiessl'&&sku(number)===sku(material.articleNumber)&&!!sku(number);
            const brand=norm(material.manufacturer);
            // DATANORM carries a model field but no manufacturer on every row; match
            // cross-reference only when its explicit model and leading brand agree.
            const across=!isSet(material)&&!!brand&&
                (norm(name).startsWith(brand+' ')||norm(name)===brand)&&!!sku(model)&&wanted.has(sku(model));
            if(!direct&&!across)continue;
            const knownLength=number==='723.6168'?2:null;
            const nameUnit=number==='723.6168'?'Stange':u;
            add({supplier:'Schiessl',amount:cents/100,basis:'net',unit:nameUnit,bundleLength:knownLength,
                sku:number,source:'Schiessl DATANORM',date:feed.date,useDealerDiscount:true});
        }
        const dedup=new Map();
        for(const r of results){
            const key=[norm(r.supplier),r.basis,r.kind,amountOrder(r.amount),unit(r.unit),r.bundleLength].join('|');
            const earlier=dedup.get(key);
            // Keep sourced evidence over an unstamped material copy. Never merge retailer identities.
            if(!earlier||(!earlier.url&&r.url)||(!earlier.date&&r.date)||(!earlier.source&&r.source)){
                dedup.set(key,earlier?{...r,recordedEk:r.recordedEk??earlier.recordedEk}:r);
            } else if(earlier.recordedEk==null&&r.recordedEk!=null){
                earlier.recordedEk=r.recordedEk;
            }
        }
        const group=r=>r.kind==='stock'?0:r.kind==='catalog'?(r.basis==='net'?1:2):(r.basis==='net'?3:4);
        return [...dedup.values()].sort((a,b)=>group(a)-group(b)||a.amount-b.amount||a.supplier.localeCompare(b.supplier,'de-AT'));
    }
    const addEl=(parent,tag,value,cls)=>{
        const node=document.createElement(tag);
        if(value!=null)node.textContent=value;
        if(cls)node.className=cls;
        parent.append(node);return node;
    };
    async function open(material){
        if(!material)return false;
        const overlay=showModal('Preisquellen vergleichen','<section data-ktm-price-sources aria-live="polite"><p>Preisquellen werden gelesen …</p></section>',null,null,{wide:true});
        const host=overlay?.querySelector('[data-ktm-price-sources]');
        if(!host)return false;
        const close=overlay.querySelector('.cancel-btn');
        if(close)close.textContent='Schließen';
        const optional=job=>Promise.resolve().then(job).catch(()=>null);
        const [materials,discounts,feed,clima,pkg,active]=await Promise.all([
            optional(()=>db.getAll('materials')),optional(()=>getDealerDiscounts()),
            optional(()=>root.ktmPrivatePrices?.get('feed')),optional(()=>root.ktmClimastore?.get()),
            optional(()=>root.ktmOwnCatalog?.get()),optional(()=>root.ktmMaterialCatalog?.load())
        ]);
        if(!host.isConnected)return false;
        const eligible=(materials||[]).filter(m=>!active||active.isSelectable(m));
        const rows=compare(material,{materials:eligible,discounts:discounts||{},feed,clima:clima||[],own:pkg?.prices||[]});
        host.replaceChildren();
        const title=addEl(host,'h4',clean(material.name));
        title.style.margin='0 0 .4rem';
        addEl(host,'p','Interne Ansicht: Nur gleiche Artikel und Verkaufseinheiten. Listenpreise, Internetpreise und EK getrennt.');
        if(!rows.length)addEl(host,'p','Für diesen Artikel ist noch keine eindeutige Preisquelle mit gleicher Einheit hinterlegt.');
        else{
            const list=addEl(host,'ul',null,'fo-list');
            list.style.cssText='list-style:none;padding:0;margin:0';
            for(const r of rows){
                const li=addEl(list,'li',null,'dup-group');
                const type=r.kind==='internet'?'Internetpreis':r.selected?
                    r.listOrigin==='internet'?'Hinterlegter Preis aus Internetquelle':'Hinterlegter Katalogpreis':
                    r.kind==='stock'?'Hinterlegter Listenpreis':'Listenpreis';
                const unitLabel=r.bundleLength?r.unit+' ('+r.bundleLength+' m)':r.unit;
                addEl(li,'strong',r.supplier+' · '+type+' '+(r.basis==='net'?'netto':'brutto'));
                addEl(li,'div',euro(r.amount)+' / '+unitLabel);
                if(r.listUplift)addEl(li,'small','Enthält '+new Intl.NumberFormat('de-AT').format(r.listUplift)+' % Listenpreisaufschlag');
                const details=[r.sku?'Art. '+r.sku:'',r.source,r.page?'Seite '+r.page:'',r.date?'Stand '+r.date:''].filter(Boolean);
                if(details.length)addEl(li,'small',details.join(' · '));
                if(r.ekNet!==null)addEl(li,'div','EK netto mit hinterlegtem Händlerrabatt: '+euro(r.ekNet));
                if(r.recordedEk!==null)addEl(li,'div','Hinterlegter tatsächlicher EK netto: '+euro(r.recordedEk));
                if(r.url){const a=addEl(li,'a','Preisquelle öffnen ↗');a.href=r.url;a.target='_blank';a.rel='noopener noreferrer';}
            }
        }
        const actions=addEl(host,'div',null,'dup-actions');
        const edit=addEl(actions,'button','Listenpreis bearbeiten','btn btn-outline btn-sm');
        edit.type='button';
        edit.addEventListener('click',()=>{overlay.remove();app.quickPrice(material.id);});
        return true;
    }
    async function openById(id){
        const material=await db.get('materials',id);
        return open(material);
    }
    function buttonHtml(label='Preisquellen vergleichen'){
        const button=document.createElement('button');
        button.type='button';button.className='btn btn-sm btn-outline';button.dataset.ktmPriceCompare='';
        button.textContent=label;return button.outerHTML;
    }
    const api={compare,open,openById,buttonHtml};
    root.ktmDealerPriceCompare=api;
    if(typeof module!=='undefined')module.exports=api;
})(globalThis);
