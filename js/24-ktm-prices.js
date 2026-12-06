/* A single price contract for current catalogue values. Historic offer snapshots remain unchanged. */
(function (root) {
    'use strict';
    const norm = v => String(v ?? '').trim().toLowerCase().replace(/\s+/g,' ');
    const nonBrands = new Set(['diverse','unbekannt','meterware','montage','montage techniker','service',
        'dübel/schrauben','dübel','schrauben','kabelbinder','kältemittel','kabelkanäle','zubehör',
        'arbeitsleistung','kondensat','kupfer & rohrsysteme','befestigung & montage','elektroinstallation',
        'steuerung & regelung','klimageräte','steuerleitung','rohrisolierung','zuleitung','kompakt','zweck']);
    const knownSuppliers=new Set(['schiessl','klimastore','klima store','klima-store','kältetechnikshop.com','technocold']);
    function ktmIsSupplierLabel(value) {
        const name=norm(value);
        return (name.length<=72&&/\p{L}/u.test(name)&&!/[;:|<>"=]/.test(name)&&!nonBrands.has(name)&&
            !/^(?:r|hfc[- ]?)\d{2,4}[a-z]?$/.test(name)&&
            !/^(?:warengruppe\b|artikelnummer\b|bruttopreise\b|importbasis\b|empfohlene feldstruktur\b|live-web-snapshot\b|nk\/tk nur\b|quelle url\b|taxonomie der\b|webquellen,)/.test(name));
    }
    const ktmIsManufacturerLabel=value=>ktmIsSupplierLabel(value)&&!knownSuppliers.has(norm(value));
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
    const schiesslKey = 'Lieferant:Schiessl';
    const discountEntry = (discounts, key) => {
        const name = norm(key).replace(/\s*([:|])\s*/g,'$1');
        return name ? Object.entries(discounts || {}).find(([k]) => norm(k).replace(/\s*([:|])\s*/g,'$1') === name) : undefined;
    };
    const ktmSchiesslDiscount = discounts => percent(discountEntry(discounts,schiesslKey)?.[1]);
    function ktmWithLegacySchiesslDiscount(discounts, local) {
        const map = discounts && typeof discounts === 'object' && !Array.isArray(discounts) ? discounts : {};
        // A saved null explicitly cleared the setting; never revive a browser-local rate.
        const old = percent(local);
        return discountEntry(map,schiesslKey) || old == null ? map : {...map,[schiesslKey]:old};
    }
    const ktmCatalogSupplier = m => {
        const name = norm(m?.supplier);
        if (name) return name;
        return /^\s*Schiessl[ \t]+DATANORM(?:\s|$)/i.test(m?.notes||'') ? 'schiessl' : '';
    };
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
        const byName = (key) => percent(discountEntry(discounts,key)?.[1]);
        const supplierName=ktmCatalogSupplier(m);
        const manufacturer=ktmIsManufacturerLabel(m?.manufacturer)?m.manufacturer:'';
        const isClimastore=/^[ck]lima[ -]?store$/.test(supplierName);
        const supplierNames=isClimastore?[...new Set([supplierName,'climastore','klimastore','clima store','klima store','clima-store','klima-store'])]:[supplierName];
        const supplierRate=(key)=>ktmIsSupplierLabel(supplierName)
            ? supplierNames.map(name=>byName(key(name))).find(value=>value!=null)??null : null;
        const supplier = manufacturer ? supplierRate(name=>name+'|'+manufacturer) : null;
        const brand=manufacturer?byName(manufacturer):null;
        const supplierDefault=supplierRate(name=>'Lieferant:'+name);
        const dealer = specific ?? supplier ?? supplierDefault ?? brand;
        const buyer = percent(customerDiscountPercent) ?? 0;
        const listNet = divisor && catalogueNet != null ? catalogueNet/divisor : null;
        const saleNet = listNet == null ? null : round(listNet*(1-buyer/100));
        const saleGross = saleNet == null ? null : round(saleNet*(1+vat));
        const ekNet = listNet == null || dealer == null ? null : listNet*(1-dealer/100);
        const ekGross = ekNet == null ? null : round(ekNet*(1+vat));
        const dealerSource= specific != null ? 'Artikelrabatt' : supplier != null || supplierDefault != null ? 'Lieferantenrabatt' : brand != null ? 'Markenrabatt' : 'fehlt';
        return {known:listNet != null,listNet,saleNet,saleGross,ekNet,ekGross,unit:targetUnit ?? m?.unit ?? '',
            dealerDiscountPercent:dealer,dealerSource,ekSource:ekNet == null ? 'fehlt' : dealerSource,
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
    root.ktmSchiesslDiscount = ktmSchiesslDiscount;
    root.ktmWithLegacySchiesslDiscount = ktmWithLegacySchiesslDiscount;
    root.ktmCatalogSupplier = ktmCatalogSupplier;
    root.ktmIsManufacturerLabel=ktmIsManufacturerLabel;
    root.ktmIsSupplierLabel=ktmIsSupplierLabel;
    if (typeof module !== 'undefined') module.exports = { ktmCatalogKey,ktmCatalogPrice,ktmCatalogConflicts,ktmCatalogUnit,ktmSchiesslDiscount,ktmWithLegacySchiesslDiscount,ktmCatalogSupplier };
})(globalThis);

