/* Customer-facing presentation only. Prices come from KTM, never the demo catalogue. */
((root)=>{
    'use strict';
    const clean=x=>String(x??'').trim();
    const collator=new Intl.Collator('de-AT',{numeric:true});
    const numberFormat=new Intl.NumberFormat('de-AT',{maximumFractionDigits:2});
    const numeric=x=>{const s=clean(x);return /^\d+(?:[.,]\d+)?$/.test(s)?Number(s.replace(',','.')):null;};
    function code(row){
        const m=row.m;
        return [...new Set([clean(m?.model),clean(m?.articleNumber),clean(row.parts)].filter(Boolean))].join(' · ')||clean(row.name);
    }
    function facts(row) {
        const m=row.m||{}, notes=clean(m.notes), model=code(row);
        const device=row.cat==='Klimageräte';
        const details=[['Modell / Artikel',model],['Hersteller',row.brand],['Serie',m.series],['Warengruppe',row.cat],['Bauart',m.bauart]];
        const value=(k,v)=>{if(v)details.push([k,v]);};
        if(device){
            const split=/\bkühlen\s*[:=]?\s*(\d+(?:[.,]\d+)?)\s*(?:kW)?\s*[\/|·]\s*heizen\s*[:=]?\s*(\d+(?:[.,]\d+)?)\s*kW/i.exec(notes);
            const paired=/(?:^|[·;])\s*(\d+(?:[.,]\d+)?)\s*[\/|]\s*(\d+(?:[.,]\d+)?)\s*kW\b/i.exec(notes);
            const n=numeric(row.kw??m.coolingKW??m.coolingKw??clean(m.size).replace(/\s*kW$/i,''));
            const cooling=(split||paired)?.[1];
            const heating=(split||paired)?.[2];
            if(cooling||n!==null&&n>0)value('Kälteleistung laut Katalog',numberFormat.format(cooling?numeric(cooling):n)+' kW');
            if(heating)value('Heizleistung laut Katalog',numberFormat.format(numeric(heating))+' kW');
            const sizes=/\b(\d{2,4}\s*[x×]\s*\d{2,4}\s*[x×]\s*\d{2,4})\s*mm\b/i.exec(notes);
            value('Abmessungen',sizes?sizes[1].replace(/\s*[x×]\s*/g,' × ')+' mm':null);
            const noise=/\bSchalldruck\s*[:=]?\s*([\d., /|]+)\s*dB\s*(?:\(A\))?/i.exec(notes);
            value('Schalldruck',noise?clean(noise[1])+' dB(A)':null);
            const ports=/\bmax\.?\s*([2-5])\s*(?:IE|Innengeräte|Inneneinheiten)\b/i.exec(notes);
            value('Anschlüsse laut Katalog',ports?ports[1]+' Innengeräte':null);
            value('Kältemittel',notes.match(/\bR(?:32|290|410A|454B|744)\b/i)?.[0]);
        } else value('Maß / Ausführung',m.size);
        value('Einheit',m.unit||(row.parts?'Set':''));
        if(Number(m.bundleLength)>0)value('Länge je Gebinde',numberFormat.format(Number(m.bundleLength))+' m');
        if(m.priceBasis===100)value('Preiseinheit','je 100 Stück');
        return details.filter(([,v])=>clean(v)).map(([k,v])=>[k,clean(v)]);
    }
    function group(rows){
        const out=new Map();
        for(const row of rows){
            const m=row.m||{}, device=row.cat==='Klimageräte', series=clean(m.series);
            const role=device?(/außen(?:gerät|einheit)/i.test(clean(m.bauart))?'Außengeräte':/\bset\b|komplett/i.test(clean(m.bauart))||row.parts?'Komplettsets':/innen(?:gerät|einheit)/i.test(clean(m.bauart))?'Innengeräte':''):'';
            const name=device?(series||row.cat):(row.cat||'Sonstiges');
            const title=[device?row.brand:'',name,role].filter(Boolean).join(' · ');
            if(!out.has(title))out.set(title,{title,rows:[]});
            out.get(title).rows.push(row);
        }
        const groups=[...out.values()].sort((a,b)=>collator.compare(a.title,b.title));
        for(const g of groups)g.rows.sort((a,b)=>{
            const size=r=>numeric(clean(r.m?.size??r.kw).replace(/\s*kW$/i,''));
            const aa=size(a),bb=size(b);
            return aa!==null&&bb!==null&&aa!==bb?aa-bb:collator.compare(code(a),code(b));
        });
        return groups;
    }
    function selected(items) {
        return items.filter(x=>x?.m&&x?.p&&Number.isFinite(x.p.sg)&&x.p.sg>0&&Number.isFinite(x.qty)&&x.qty>0);
    }
    function total(items){return Math.round(selected(items).reduce((sum,x)=>sum+Math.round(x.p.sg*x.qty*100),0))/100;}
    const api={group,facts,code,total};
    root.ktmSeriesCatalog=api;
    if(typeof module!=='undefined')module.exports=api;
})(globalThis);
