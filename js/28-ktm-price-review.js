/* Read-only catalogue diagnostics and duct purchase estimator. */
(function (root) {
    'use strict';
    const pricing = typeof module !== 'undefined' && module.exports ? require('./24-ktm-prices.js') : root;
    const { ktmCatalogKey, ktmCatalogPrice, ktmCatalogConflicts, ktmCatalogUnit } = pricing;
    const text = v => String(v ?? '').trim();
    const norm = v => text(v).toLocaleLowerCase('de-AT').normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/×/g, 'x')
        .replace(/(\d),(?=\d)/g, '$1.').replace(/(\d)\s*x\s*(?=\d)/g, '$1x')
        .replace(/\s+/g,' ');
    const float = v => {
        if (typeof v !== 'number' && typeof v !== 'string') return null;
        const s = text(v).replace(',', '.');
        if (!/^\d+(?:\.\d+)?$/.test(s)) return null;
        const val = Number(s);
        return Number.isFinite(val) ? val : null;
    };
    const rate = x => Math.round((x + Number.EPSILON) * 100) / 100;
    const categories = {
        missingList:'Listenpreis fehlt',
        conflict:'Abweichende Preisangaben',
        basisConflict:'SKU mit abweichender Einheit / Gebinde',
        packLength:'Gebindelänge fehlt',
        priceBasis:'Preisbasis zuerst prüfen',
        missingEk:'Einkaufspreis nicht bestimmbar'
    };
    const metersPack = new Set(['rolle','bund','stange']);
    const isDuct = m => /\bkabelkanal(?:e|en)?\b/.test(norm([m?.name, m?.category].join(' ')));
    const isRealRow = m => Boolean(m && typeof m === 'object' && text(m.name)) &&
        !/import\s*-?\s*(?:notiz|hinweis)/i.test([m.name,m.category].join(' '));
    const display = m => [m.name, m.articleNumber, m.manufacturer, m.size, m.unit,
        float(m.bundleLength) > 0 ? float(m.bundleLength) + ' m Gebinde' : ''].map(text).filter(Boolean).join(' · ');
    const groupBy = (items, key) => {
        const index = new Map();
        for (const m of items) {
            const k = key(m);
            if (k == null) continue;
            if (!index.has(k)) index.set(k, []);
            index.get(k).push(m);
        }
        return index;
    };
    // Units/lengths may describe valid alternatives. Flag separately for
    // review and do not call those rows duplicates or calculate a blended price.
    const sameSkuAndSize = m => text(m.articleNumber)
        ? JSON.stringify([norm(m.articleNumber),norm(m.manufacturer),norm(m.supplier),norm(m.size)]) : null;
    const missingBundle = m => metersPack.has(ktmCatalogUnit(m.unit)) && !(float(m.bundleLength) > 0) &&
        (isDuct(m) || /kupfer|leitung|rohrsystem|schlauch|kabel/.test(norm([m.category,m.name].join(' '))));
    const checkBasis = m => float(m.priceBasis) > 1;

    function ktmBuildPriceReview(materials, discounts = {}) {
        const raw = Array.isArray(materials) ? materials : [];
        const catalogue = raw.filter(isRealRow);
        const exact = groupBy(catalogue,ktmCatalogKey);
        const conflicts = ktmCatalogConflicts(catalogue,discounts);
        const basisIssues = new Set();
        for (const groups of groupBy(catalogue,sameSkuAndSize).values()) {
            const bases = new Set(groups.map(m => JSON.stringify([ktmCatalogUnit(m.unit),float(m.bundleLength) || null,float(m.priceBasis) || 1])));
            if (bases.size > 1) for (const entry of groups) basisIssues.add(ktmCatalogKey(entry));
        }
        const entries = [];
        const counts = Object.fromEntries(Object.keys(categories).map(k=>[k,0]));
        for (const [key, variants] of exact) {
            const priced = variants.map(m => ({m, price:ktmCatalogPrice(m, discounts)}));
            const kinds = new Set();
            if (priced.some(({price})=>!price.known)) kinds.add('missingList');
            if (conflicts.has(key)) kinds.add('conflict');
            if (basisIssues.has(key)) kinds.add('basisConflict');
            if (variants.some(missingBundle)) kinds.add('packLength');
            if (variants.some(checkBasis)) kinds.add('priceBasis');
            if (priced.some(({price})=>price.known && price.ekNet == null && price.recordedEkNet == null)) kinds.add('missingEk');
            if (!kinds.size) continue;
            const keyLetters = Object.keys(categories).filter(k=>kinds.has(k));
            keyLetters.forEach(k => counts[k]++);
            entries.push({key, title:text(variants[0].name), category:text(variants[0].category)||'Ohne Kategorie',
                variants:priced,kinds:keyLetters});
        }
        entries.sort((a,b) => a.title.localeCompare(b.title,'de-AT',{numeric:true}));
        return {total:catalogue.length, excluded:raw.length-catalogue.length, groups:exact.size,
            affectedGroups:entries.length, counts, entries};
    }

    /**
     * Duct estimator. Inputs are project path length and verified purchased rod
     * stock length. Uses integer millimetres; calculated stock is a lower bound,
     * not a cutting plan or a changed invoice/project quantity.
     */
    function ktmDuctNeed(needValue, rodValue) {
        const millimetres = v => {
            const x = float(v);
            if (x == null || x <= 0 || !Number.isSafeInteger(Math.round(x*1000))) return null;
            const mm = Math.round(x*1000);
            return mm > 0 && Math.abs(mm-x*1000)<=1e-6 ? mm : null;
        };
        const need = millimetres(needValue);
        const rod = millimetres(rodValue);
        if (!need || !rod) return null;
        const rods = Math.ceil(need/rod);
        const purchase = rods*rod;
        if (!Number.isSafeInteger(purchase)) return null;
        return {needM:need/1000, rodM:rod/1000, rods, purchaseM:purchase/1000, remainderM:(purchase-need)/1000};
    }

    function ktmDuctPricePreview(plan, material, discounts, unavailable = false) {
        if (!plan || !material || unavailable || checkBasis(material) || !isDuct(material)) return null;
        // Never infer that a metre listing is the price of one purchased rod.
        // Price whole rods only when the catalogue identifies the real unit both
        // quantitatively and explicitly as a rod.
        if (ktmCatalogUnit(material.unit) !== 'stange' || float(material.bundleLength) !== plan.rodM) return null;
        const unit = ktmCatalogPrice(material,discounts,0);
        const metre = ktmCatalogPrice(material,discounts,0,'m');
        const ekPerRod = unit.recordedEkNet ?? unit.ekNet;
        return {
            projectListNet:metre.known ? rate(metre.listNet*plan.needM) : null,
            purchaseEkNet:ekPerRod == null ? null : rate(ekPerRod * plan.rods),
            purchaseEkGross:ekPerRod == null ? null : rate(ekPerRod * plan.rods * (1+unit.vat)),
            ekRecorded:unit.recordedEkNet != null
        };
    }

    const money = value => value == null ? 'nicht hinterlegt' : new Intl.NumberFormat('de-AT',{style:'currency',currency:'EUR'}).format(value);
    const length = x => x.toLocaleString('de-AT',{maximumFractionDigits:3}) + ' m';
    function make(tag, label, cls) {
        const el = document.createElement(tag);
        if (label != null) el.textContent = label;
        if (cls) el.className = cls;
        return el;
    }
    function label(name, input) { const el=make('label',name); el.append(input); return el; }
    function option(control,value,name) { const el=make('option',name); el.value=value; control.append(el); }
    function makeBtn(name) { const b=make('button',name,'btn btn-sm btn-outline'); b.type='button'; return b; }
    const addDetail = (list,key,value) => {
        const row=make('div'); row.append(make('dt',key),make('dd',value)); list.append(row);
    };

    function renderKtmDuctNeedPanel(target, opts = {}) {
        if (!target) return null;
        const catalogue = (opts.materials || []).filter(m => isRealRow(m) && isDuct(m));
        const conflicts = ktmCatalogConflicts(catalogue,opts.discounts);
        const panel = make('section',null,'ktm-price-review-duct');
        panel.append(make('h3','Kabelkanal: Projektbedarf und Bestellmenge'));
        const linked=typeof opts.onSelect==='function';
        const help=make('p',linked?'Die Artikelauswahl gilt auch für die Schnellberechnung. Ganze Stangen werden nur für den Einkauf aufgerundet.':
            'Die benötigten Meter bleiben im Projekt unverändert. Ganze Stangen werden nur für den Einkauf aufgerundet.');
        const product=make('select');
        option(product,'',linked?'Artikel für die Kalkulation wählen …':'Ohne Artikel rechnen');
        const choices=catalogue.filter(m=>{
            const unit=ktmCatalogUnit(m.unit);
            return (unit==='stange' && float(m.bundleLength)>0)
                || (unit==='m' && !checkBasis(m) && ktmCatalogPrice(m,opts.discounts).known);
        });
        const preferred=opts.selectedId==null ? null : choices.find(m=>m.id!=null && String(m.id)===String(opts.selectedId));
        const rodLength=m=>float(m?.bundleLength)>0 ? text(m.bundleLength) : '';
        const byId=new Map();
        const unique=new Set();
        for (const m of preferred ? [preferred,...choices] : choices) {
            const key=ktmCatalogKey(m);
            if (unique.has(key)|| m.id==null) continue;
            unique.add(key); byId.set(String(m.id),m);
            option(product,String(m.id),display(m));
        }
        const need=make('input'), stock=make('input');
        for (const f of [need,stock]) {
            f.type='text'; f.inputMode='decimal'; f.autocomplete='off'; f.placeholder='z. B. 5,0';
        }
        need.value=text(opts.need);
        if(linked)need.readOnly=true;
        product.value=opts.selectedId!=null&&byId.has(String(opts.selectedId))?String(opts.selectedId):'';
        stock.placeholder='';
        stock.value=rodLength(byId.get(product.value)) || text(opts.rodLength);
        const inputs=make('div',null,'km-filters pc-controls');
        inputs.append(label('Kabelkanal aus dem Materialstamm (optional)',product),label('Bedarf fürs Projekt (m)',need),label('Verifizierte Länge pro Stange (m)',stock));
        const result=make('div');
        result.setAttribute('aria-live','polite');
        function draw() {
            const plan=ktmDuctNeed(need.value,stock.value);
            const m=byId.get(product.value);
            const conflict=m && conflicts.has(ktmCatalogKey(m));
            const isMetre=ktmCatalogUnit(m?.unit)==='m';
            const metre = isMetre && !conflict ? ktmCatalogPrice(m,opts.discounts) : null;
            // Do not infer a supplier-confirmed price for a whole rod from €/m.
            const projectMeasure=ktmDuctNeed(need.value,need.value);
            const prices=ktmDuctPricePreview(plan,m,opts.discounts,conflict);
            const dl=make('dl',null,'ktm-review-measurements');
            if (projectMeasure) addDetail(dl,'Projektbedarf',length(projectMeasure.needM));
            if (metre?.known && projectMeasure) {
                addDetail(dl,'Projekt · Listenwert netto für Bedarf',money(rate(metre.listNet*projectMeasure.needM)));
            }
            if (plan) {
                addDetail(dl,'Für Bestellung rechnerisch mindestens',plan.rods+' × '+length(plan.rodM)+' = '+length(plan.purchaseM));
                addDetail(dl,'Überschuss vor Verschnitt',length(plan.remainderM));
            }
            if (prices) {
                addDetail(dl,'Projekt · Listenwert netto für Bedarf',money(prices.projectListNet));
                addDetail(dl, (prices.ekRecorded ? 'Hinterlegter' : 'Kalkulierter')+' EK netto für ganze Stangen', money(prices.purchaseEkNet));
                addDetail(dl,'EK brutto für ganze Stangen',money(prices.purchaseEkGross));
            }
            result.replaceChildren(dl);
            if (!plan) result.append(make('p',projectMeasure
                ? 'Für die Bestellmenge die bestätigte Länge pro Stange eingeben (höchstens drei Nachkommastellen).'
                : 'Projektbedarf größer als 0 eingeben (höchstens drei Nachkommastellen).'));
            else result.append(make('p',linked?'Stangenmenge ist nur für die Vorschau. Die Schnellberechnung übernimmt ihre Leitungslänge in Metern.':
                'Einzelstücke, Reststücke und Schnittverluste vor der Bestellung prüfen. Keine Position und kein Preis wird gespeichert.'));
            if(isMetre && !conflict) result.append(make('p','Der Artikelpreis gilt pro Meter. Kein bestätigter Einkaufspreis für ganze Stangen.'));
            else if(m&&!prices) result.append(make('p','Keine Preisvorschau: Preisbasis, Stangenlänge oder abweichende Einträge prüfen.'));
        }
        product.addEventListener('change',()=>{
            // A manually confirmed length describes the previous selection only.
            stock.value=rodLength(byId.get(product.value));
            draw();
            if(linked)opts.onSelect(byId.get(product.value)||null);
        });
        need.addEventListener('input',draw);
        stock.addEventListener('input',draw);
        panel.append(help,inputs,result);
        target.replaceChildren(panel); draw(); return panel;
    }

    async function renderKtmPriceReview(target) {
        if (!target || target.nodeType !== 1) target=document.getElementById('contentArea');
        if (!target) return null;
        const panel=make('section',null,'ktm-market pc ktm-price-review');
        panel.append(make('p','Materialstamm wird geprüft …'));
        target.replaceChildren(panel);
        try {
            const [materials,discounts]=await Promise.all([db.getAll('materials'),getDealerDiscounts()]);
            if (!panel.isConnected) return null;
            const audit=ktmBuildPriceReview(materials,discounts);
            const head=make('div',null,'km-head');
            const intro=make('div');
            intro.append(make('div','Nur Prüfung · keine Änderungen','km-eyebrow'),make('h2','Preisoffene Artikel und Konflikte'),
                make('p',audit.total+' Datensätze · '+audit.affectedGroups+' Artikelvarianten mit Prüfhinweis. Ein Artikel kann in mehreren Kategorien zählen. Keine Live-Lieferantenabfrage.'));
            head.append(intro);
            const duct=make('details',null,'pc-import');
            const host=make('div');
            duct.append(make('summary','Kabelkanalbedarf und Stangen berechnen'),host);
            renderKtmDuctNeedPanel(host,{materials,discounts});
            const q=make('input'); q.type='search'; q.placeholder='Name, Artikelnummer, Marke oder Maß';
            const kind=make('select');
            option(kind,'','Alle Preis- und Verpackungshinweise');
            for (const [k,v] of Object.entries(categories)) option(kind,k,v+' ('+audit.counts[k]+')');
            const category=make('select');
            option(category,'','Alle Warengruppen');
            [...new Set(audit.entries.map(r=>r.category))].sort((a,b)=>a.localeCompare(b,'de-AT')).forEach(v=>option(category,v,v));
            const filters=make('div',null,'km-filters pc-controls');
            filters.append(label('Suchen',q),label('Prüfhinweis',kind),label('Warengruppe',category));
            const counter=make('p',null,'km-results'); counter.setAttribute('aria-live','polite');
            const list=make('div',null,'km-items');
            const more=makeBtn('Weitere anzeigen');
            let visible=36;
            function draw() {
                const terms=norm(q.value).split(' ').filter(Boolean);
                const filtered=audit.entries.filter(row=>(!kind.value||row.kinds.includes(kind.value))&&(!category.value||row.category===category.value)&&
                    row.variants.some(({m})=>terms.every(t=>norm(display(m)+' '+row.category+' '+text(m.supplier)).includes(t))));
                list.replaceChildren(...filtered.slice(0,visible).map(row=>{
                    const card=make('article',null,'km-card');
                    const badge=make('div',row.category,'km-category');
                    card.append(badge,make('h3',row.title),make('p',row.kinds.map(k=>categories[k]).join(' · ')));
                    const details=make('details');
                    details.append(make('summary',row.variants.length===1?'Artikel- und Preisangaben prüfen':row.variants.length+' Einträge vergleichen'));
                    const lines=make('ul');
                    for (const {m,price} of row.variants) {
                        const src=text(m.listPriceSource||m.priceSource||m.supplier)||'Materialstamm';
                        const basis=checkBasis(m) ? 'Preisbasis: '+float(m.priceBasis)+' Einheiten; nicht automatisch umgerechnet.'
                            : 'Liste netto: '+money(price.listNet)+' · EK netto: '+money(price.recordedEkNet ?? price.ekNet);
                        lines.append(make('li',display(m)+' · '+src+' · '+basis));
                    }
                    details.append(lines);card.append(details);
                    return card;
                }));
                if (!filtered.length) list.append(make('p','Keine passenden Prüfhinweise.'));
                counter.textContent=filtered.length+' passende Artikelvarianten';
                more.hidden=filtered.length<=visible;
            }
            for (const el of [q,kind,category]) el.addEventListener('input',()=>{visible=36;draw();});
            more.addEventListener('click',()=>{visible+=36;draw();});
            panel.replaceChildren(head,duct,filters,counter,list,more);
            draw();
        } catch(e) {
            if(panel.isConnected) panel.textContent='Preise konnten nicht geprüft werden. Bitte erneut öffnen.';
            console.warn('KTM price review unavailable',e);
        }
        return panel;
    }

    function openKtmPriceReview() {
        const overlay=showModal('Preisprüfung &amp; Materialbedarf','<div class="ktm-price-review-host"></div>',null,null,{wide:true});
        const host=overlay?.querySelector('.ktm-price-review-host');
        if (!host) return;
        const close=overlay.querySelector('.cancel-btn');
        if(close) close.textContent='Schließen';
        return renderKtmPriceReview(host);
    }
    Object.assign(root,{ktmBuildPriceReview,ktmDuctNeed,ktmDuctPricePreview,renderKtmDuctNeedPanel,renderKtmPriceReview,openKtmPriceReview});
    if (typeof module !== 'undefined' && module.exports) module.exports={ktmBuildPriceReview,ktmDuctNeed,ktmDuctPricePreview};
})(globalThis);
