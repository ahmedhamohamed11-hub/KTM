/* Private Climastore photo-catalog import. The CSV and its rows stay in IndexedDB. */
(function(root){
    'use strict';
    const headers=['Lieferant','Hersteller','Serie','Kataloggruppe','Modellcode','Einheit','Listenpreis_netto_EUR','Preisstand','Quelle','Hinweis'];
    const types=new Set(['Single-Split Innengerät','Single-Split Außengerät','Single-Split Komplettset','Multi-Split Innengerät','Multi-Split Außengerät','Zubehör']);
    const norm=s=>String(s??'').trim().toUpperCase();
    function parse(text){
        if(typeof text!=='string'||text.length>2e6)throw Error('Climastore-Datei ist zu groß.');
        const lines=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
        if(lines.length<2||lines.length>10001||lines.shift()!==headers.join(';'))throw Error('Bitte die KTM-Climastore-CSV mit Netto-Listenpreisen wählen.');
        const rows=[], seen=new Set();
        for(const [i,line] of lines.entries()){
            // Strict semicolon CSV: quoted fields, doubled quotes, no multi-line fields.
            if(!/^(?:(?:"(?:[^"]|"")*"|[^";]*);){9}(?:"(?:[^"]|"")*"|[^";]*)$/.test(line))throw Error('Ungültige CSV-Zeile '+(i+2)+'.');
            const fields=line.match(/(?<=^|;)(?:"(?:[^"]|"")*"|[^;]*)/g).map(s=>s.replace(/^"(.*)"$/,'$1').replace(/""/g,'"').trim());
            const [supplier,manufacturer,series,group,sku,unit,price,date,source,note]=fields;
            if(!/^climastore(?: laut nutzer)?$/i.test(supplier)||!['LG','SAMSUNG'].includes(norm(manufacturer))||!types.has(group)||
                !/^[A-Z0-9][A-Z0-9./+\-]{1,119}$/i.test(sku)||unit!==(group.endsWith('Komplettset')?'Set':'Stk')||
                !/^\d{1,7}(?:[.,]\d{1,2})?$/.test(price)||!(Number(price.replace(',','.'))>0)||!source||source.length>180||series.length>80||note.length>280)
                throw Error('Ungültige Artikel- oder Preisangabe in Zeile '+(i+2)+'.');
            const key=[manufacturer.toUpperCase(),sku.toUpperCase(),group].join('|');
            if(seen.has(key))throw Error('Doppelte Preiszeile für '+sku+' in '+group+'.');
            seen.add(key);
            rows.push({supplier:'Climastore',manufacturer,series,articleNumber:sku,unit,bauart:group,category:group,
                name:[manufacturer,series,sku].filter(Boolean).join(' '),sellingPrice:Number(price.replace(',','.')),
                priceIncludesVat:false,listPriceSource:source,_clima:key,_catalogNote:note,_catalogDate:date});
        }
        return rows;
    }
    function match(row,materials){
        const byBrand=materials.filter(m=>norm(m.manufacturer)===norm(row.manufacturer));
        const sourceSku=norm(row.articleNumber);
        const unit=windowUnit(row.unit);
        const compatibleUnit=m=>{const u=windowUnit(m.unit);return u===unit||(unit==='SET'&&u==='STK');};
        const family=norm(row.bauart);
        const candidates=byBrand.filter(m=>{
            if(!compatibleUnit(m))return false;
            const sku=norm(m.articleNumber), desc=norm([m.bauart,m.series,m.name,m.category].join(' '));
            if(family.endsWith('KOMPLETTSET'))return sku===sourceSku && /SET|KOMBINATION/.test(desc);
            if(family==='ZUBEHÖR')return sku===sourceSku;
            const tag=family.startsWith('MULTI')?'MULTI':'SINGLE';
            const suffix=tag==='MULTI'?' (MULTI)':' (SINGLE)';
            if(sku!==sourceSku&&sku!==sourceSku+suffix)return false;
            if(tag==='MULTI')return sku.endsWith(suffix)||/MULTI/.test(desc);
            return sku.endsWith(suffix)||(/SINGLE/.test(desc)&&!/MULTI/.test(desc));
        });
        return candidates.length===1?candidates[0]:null;
    }
    const windowUnit=s=>norm(root.ktmCatalogUnit?root.ktmCatalogUnit(s):s);
    root.ktmClimastore={parse,match,get:()=>root.ktmPrivatePrices.get('climastore-csv'),set:rows=>root.ktmPrivatePrices.set('climastore-csv',rows)};
    if(typeof module!=='undefined')module.exports={parse,match};
})(globalThis);
