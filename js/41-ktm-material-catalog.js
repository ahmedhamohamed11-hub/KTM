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
        return {
            archive:m=>value(archived,m),
            isActive:m=>!value(archived,m),
            needsReview,
            isSelectable:m=>!value(archived,m)&&!needsReview(m,'list')
        };
    }
    const onRequest=m=>/\b(?:preis auf anfrage|preis folgt|tagespreis|preisindex)\b/i.test(m?.notes||'');
    const api={load:async()=>parse(await getSetting('materialCatalogArchive','')),parse,onRequest};
    root.ktmMaterialCatalog=api;
    if(typeof module!=='undefined')module.exports=api;
})(globalThis);
