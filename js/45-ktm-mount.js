/* One device needs a pair of individually priced feet or one wall bracket. */
(function(root){
    'use strict';
    const normName=m=>String(m?.name||'').trim().normalize('NFKC').toLowerCase().replace(/ß/g,'ss');
    const sku=m=>String(m?.articleNumber||'').replace(/\s+/g,'').toUpperCase();
    function kind(m){
        const name=normName(m);
        const wall=/wand[ -]*(?:konsole|halterung)/.test(name)||
            (/^konsole ms\s*\d/.test(name)&&new Set(['1050001','1050011','1050013','1050015','1050017','1050019','1050031','1050033','1050035','1050037','1050041','1050043','1050050','1050052','1050054','1050060','1050062','1050064']).has(sku(m)));
        const floor=/big[ _-]*foot|stand[ -]*(?:fuss|füsse|fuesse)/.test(name);
        // These Technocold SKUs are complete welded/bolted frames, not individual feet.
        const frame=/^bodenkonsole\b/.test(name)&&['1150038','1150040','1150042'].includes(sku(m));
        return [wall,floor,frame].filter(Boolean).length!==1?'':wall?'wall':floor?'floor':'frame';
    }
    const normalizedUnit=m=>root.ktmCatalogUnit(m?.unit);
    function eligible(m){
        const k=kind(m),unit=normalizedUnit(m);
        if(k==='floor')return unit==='stk';
        return (k==='wall'||k==='frame')&&(unit==='stk'||unit==='set');
    }
    function quantity(m){return kind(m)==='floor'?2:1;}
    // Old drafts may point to a SUMO code that was imported as "Set".
    // Resolve only the same unambiguous dealer article, never a similar foot.
    function resolveLegacy(selected,candidates,materials){
        const old=materials.find(m=>String(m.id)===String(selected)||root.ktmCatalogKey(m)===selected);
        if(kind(old)!=='floor'||normalizedUnit(old)!=='set'||!sku(old))return null;
        const name=normName(old);
        if(!/sumo/.test(name)||!['109333','109334','109335'].includes(sku(old)))return null;
        const exact=candidates.filter(m=>eligible(m)&&kind(m)==='floor'&&sku(m)===sku(old));
        return exact.length===1?exact[0]:null;
    }
    const api={kind,eligible,quantity,resolveLegacy};
    root.ktmMounting=api;
    if(typeof module!=='undefined')module.exports=api;
})(globalThis);
