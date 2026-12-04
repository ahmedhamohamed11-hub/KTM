/* A single price contract for current catalogue values. Historic offer snapshots remain unchanged. */
(function (root) {
    'use strict';
    const norm = v => String(v ?? '').trim().toLowerCase().replace(/\s+/g,' ');
    const measure = v => norm(v).replace(/×/g,'x').replace(/[″”]/g,'"').replace(/\s+/g,'');
    const unitName = v => { const x = norm(v).replace(/\.$/,''); return ({lfm:'m', meter:'m', st:'stk', stück:'stk', stueck:'stk', stunden:'std', h:'std', packung:'paket'})[x] || x; };
    const number = v => {
        if (v == null || String(v).trim() === '') return null;
        const s = String(v).trim().replace(',','.');
        if (!/^-?\d+(?:\.\d+)?$/.test(s)) return null;
        return Number.isFinite(Number(s)) ? Number(s) : null;
    };
    const amount = v => number(v) > 0 ? number(v) : null;
    const percent = v => number(v) != null && number(v) >= 0 && number(v) <= 100 ? number(v) : null;
    const round = v => Math.round((v + Number.EPSILON) * 100) / 100;
    const vat = 0.20;  // KTM's configured default for this standard material workflow
    const packs = new Set(['rolle','bund','stange','pack','paket','karton']);
    const fact = m => amount(m?.bundleLength);
    function ktmCatalogKey(m) {
        const sku = norm(m?.articleNumber);
        const seller = [norm(m?.manufacturer),norm(m?.supplier)];
        return JSON.stringify([seller,sku, !sku ? norm(m?.name) : '', measure(m?.size), unitName(m?.unit), fact(m)]);
    }
    function ktmCatalogPrice(m, discounts = {}, customerDiscountPercent = 0, targetUnit) {
        const src = unitName(m?.unit);
        const want = unitName(targetUnit ?? m?.unit);
        const size = fact(m);
        const divisor = src === want && src ? 1 : (want === 'm' && packs.has(src) && size ? size : null);
        const stored = amount(m?.sellingPrice);
        const catalogueNet = stored == null ? null : stored / (m?.priceIncludesVat === true ? 1+vat : 1);
        const specific = percent(m?.dealerDiscount);
        const byName = (key) => percent(Object.entries(discounts || {}).find(([k]) => norm(k) === norm(key) && norm(key))?.[1]);
        const supplier = norm(m?.supplier) && norm(m?.manufacturer) ? byName(m.supplier + '|' + m.manufacturer) : null;
        const dealer = specific ?? supplier ?? byName(m?.manufacturer);
        const buyer = percent(customerDiscountPercent) ?? 0;
        const listNet = divisor && catalogueNet != null ? catalogueNet/divisor : null;
        const saleNet = listNet == null ? null : round(listNet*(1-buyer/100));
        const saleGross = saleNet == null ? null : round(saleNet*(1+vat));
        const ekNet = listNet == null || dealer == null ? null : listNet*(1-dealer/100);
        const ekGross = ekNet == null ? null : round(ekNet*(1+vat));
        return {known:listNet != null,listNet,saleNet,saleGross,ekNet,ekGross,unit:targetUnit ?? m?.unit ?? '',
            dealerDiscountPercent:dealer,ekSource:ekNet == null ? 'fehlt' : specific != null ? 'Artikelrabatt' : supplier != null ? 'Lieferantenrabatt' : 'Markenrabatt',
            recordedEkNet:divisor && amount(m?.purchasePrice) != null ? amount(m.purchasePrice)/divisor : null,
            priceSource:m?.listPriceSource || m?.priceSource || 'Materialstamm',divisor,vat};
    }
    function ktmCatalogConflicts(materials, discounts = {}) {
        const groups = new Map(), conflicts = new Set();
        for (const m of materials) {
            const key = ktmCatalogKey(m);
            if (!groups.has(key)) groups.set(key,[]);
            groups.get(key).push(m);
        }
        for (const [k,rows] of groups) {
            const sig = new Set(rows.map(m => {
                const p = ktmCatalogPrice(m,discounts);
                return JSON.stringify([p.listNet == null ? null : round(p.listNet),p.dealerDiscountPercent,p.recordedEkNet]);
            }));
            if (sig.size > 1) conflicts.add(k);
        }
        return conflicts;
    }
    root.ktmCatalogKey = ktmCatalogKey;
    root.ktmCatalogPrice = ktmCatalogPrice;
    root.ktmCatalogConflicts = ktmCatalogConflicts;
    root.ktmCatalogUnit = unitName;
    if (typeof module !== 'undefined') module.exports = { ktmCatalogKey,ktmCatalogPrice,ktmCatalogConflicts,ktmCatalogUnit };
})(globalThis);
