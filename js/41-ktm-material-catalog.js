/* Working catalogue selection. Archived materials remain addressable by ID. */
(function(root){
    'use strict';
    function parse(raw){
        let saved;
        try{saved=JSON.parse(raw||'{}');}catch{saved={};}
        const archived=saved?.archived||{}, review=saved?.review||{};
        const value=(records,m)=>Object.hasOwn(records,String(m?.id))?records[String(m.id)]:null;
        const needsReview=(m,type)=>{
            const item=value(review,m);
            const amount=type==='list'?m?.sellingPrice:m?.purchasePrice;
            return item?.[type]!=null&&Math.abs(Number(amount)-Number(item[type]))<0.005;
        };
        // Shared decisions affect only exact retired zero-price rows; history still resolves by ID.
        const archive=m=>{
            const shared=m?.customData?.ktmCatalogInactive;
            if(!(Number(m?.sellingPrice)>0)&&shared&&['verified-duplicate','import-metadata'].includes(shared.kind)){
                return {reason:shared.kind==='verified-duplicate'?'Nullpreis-Dublette: bepreister Katalogartikel vorhanden.':'Kein Artikel: Überschrift oder Hinweis aus einem Import.'};
            }
            return value(archived,m);
        };
        return {
            archive,
            isActive:m=>!archive(m),
            needsReview,
            isSelectable:m=>!archive(m)&&!needsReview(m,'list')
        };
    }
    const onRequest=m=>/\b(?:preis auf anfrage|preis folgt|tagespreis|preisindex)\b/i.test(m?.notes||'');
    const api={load:async()=>parse(await getSetting('materialCatalogArchive','')),parse,onRequest};
    root.ktmMaterialCatalog=api;
    if(typeof module!=='undefined')module.exports=api;
})(globalThis);
