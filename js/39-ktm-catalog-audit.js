/* Compare complete identities and underlying net list prices, never model substrings. */
(function (root) {
    'use strict';
    const norm = v => String(v ?? '').trim().toLowerCase().replace(/\s+/g,' ');
    const model = v => norm(v).replace(/\s+/g,'');
    // Imported labels like "Kategorie-Empfehlung" are not article numbers.
    // If the field is not a plausible code, only the complete article name can match.
    const articleCode = v => {
        const k = model(v);
        return /\d/.test(k) && /^[a-z0-9][a-z0-9._+/:-]*$/.test(k) ? k : '';
    };
    const label = v => norm(v).replace(/[×*]/g,'x');
    const net = m => root.ktmCatalogPrice(m).listNet;
    const cents = x => Math.round((x + Number.EPSILON) * 100);
    const device = m => norm(m.category) === 'klimageräte';
    function itemName(m) {
        const name = label(m.name), maker = norm(m.manufacturer);
        return maker && name.startsWith(maker + ' ') ? name.slice(maker.length + 1) : name;
    }
    const kit = m => /\+/.test(articleCode(m.articleNumber)) || (device(m) &&
        /\b(?:klimaset|komplett[ -]?set|set)\b/i.test([m.name,m.bauart].join(' ')));
    const shape = m => {
        if (kit(m)) return 'set';
        const k = norm(m.bauart);
        if (/^innengerät\b/.test(k)) return 'innen';
        if (/^außengerät\b/.test(k)) return 'außen';
        return '';
    };
    const scope = m => JSON.stringify([norm(m.manufacturer),root.ktmCatalogSupplier(m),
        norm(m.category),root.ktmCatalogUnit(m.unit),Number(m.bundleLength)||0,kit(m)]);
    function compatible(a,b) {
        const sizes = [a.size,b.size].map(x => label(x).replace(/\s+/g,''));
        const shapes = [shape(a),shape(b)];
        return !(sizes.every(Boolean) && sizes[0] !== sizes[1]) &&
            !(shapes.every(Boolean) && shapes[0] !== shapes[1]);
    }
    function duplicateGroups(rows) {
        const unique = new Map(), scopes = new Map();
        for (const row of rows) {
            if (row.id == null || unique.has(String(row.id)) || !norm(row.name) || !norm(row.unit)) continue;
            unique.set(String(row.id),true);
            const k = scope(row);
            if (!scopes.has(k)) scopes.set(k,[]);
            scopes.get(k).push(row);
        }
        const output = [];
        for (const bucket of scopes.values()) {
            const ids = new Map(), groups = new Map();
            for (const row of bucket) {
                const code = articleCode(row.articleNumber);
                if (!code) continue;
                // Anchors allow only complete names or complete codes for uncoded rows.
                for (const alias of [itemName(row),code]) {
                    if (!ids.has(alias)) ids.set(alias,new Set());
                    ids.get(alias).add(code);
                }
            }
            for (const row of bucket) {
                const name = itemName(row);
                const code = articleCode(row.articleNumber);
                const aliases = ids.get(name);
                if (!code && aliases?.size > 1) continue;
                const key = code || (aliases?.size === 1 ? [...aliases][0] : 'name:' + name);
                if (!groups.has(key)) groups.set(key,[]);
                groups.get(key).push(row);
            }
            for (const g of groups.values()) {
                // Inconsistent specifications belong in manual review, not a merge.
                if (g.length < 2 || !g.every(a => g.every(b => compatible(a,b)))) continue;
                g.sort((a,b) => Number(!!articleCode(b.articleNumber))-Number(!!articleCode(a.articleNumber)) ||
                    Number(net(b)!=null)-Number(net(a)!=null));
                output.push(g);
            }
        }
        return output;
    }
    function differingListPrices(rows) {
        return new Set(rows.map(m => net(m) == null ? null : cents(net(m)))).size > 1;
    }
    const samsungClimateControls = new Set(['mim-a00n','mwr-sh11n','mwr-wg01jn','mim-h04en']);
    function upliftApplies(m) {
        const cat = norm(m.category);
        return cat === 'klimageräte' || cat === 'kupfer & rohrsysteme' ||
            (cat === 'kondensat' && /kondens(?:at)?[ -]?(?:schlauch|pumpe)/i.test(m.name||'')) ||
            (cat === 'steuerung & regelung' && norm(m.manufacturer) === 'samsung' &&
                samsungClimateControls.has(articleCode(m.articleNumber)));
    }
    // Explicit, complete identities verified against Ahmed's price-list photos.
    // These are pre-increase net prices, not prices copied from the live database.
    const extra = [
        ['LG','MU2R17.U13',2090], ['LG','MU4R25.U22',3338], ['LG','MU4R27.U42',3678],
        ['LG','EZ09CYN.CSJ1',436], ['LG','EZ18CYN.CSK1',589],
        ['Daikin','FVXM25B+RXM25A9',2281], ['Hisense','HB25XU0AG+AS25XU0EW',1110]
    ].map(([manufacturer,articleNumber,sellingPrice]) => ({
        manufacturer,articleNumber,sellingPrice,name:articleNumber,category:'Klimageräte',unit:'Stk'
    }));
    function priceReference(katalog) {
        const codes = new Map(), names = new Map();
        const keyScope = scope;
        const add = (map, key, row) => {
            if (!map.has(key)) map.set(key,[]);
            map.get(key).push(row);
        };
        function options(m, refs) {
            return refs.filter(r => compatible(m,r));
        }
        for (const r of [...(katalog||[]),...extra]) {
            if (!norm(r.manufacturer) || net(r) == null) continue;
            const key = keyScope(r) + ':', code = articleCode(r.articleNumber);
            if (code) {
                if (extra.includes(r)) codes.set(key + code,[r]);
                else add(codes,key + code,r);
                add(names,key + code,r);
            }
            if (itemName(r) !== code) add(names,key + itemName(r),r);
        }
        return m => {
            const key = keyScope(m) + ':', code = articleCode(m.articleNumber);
            const refs = options(m,(code ? codes.get(key+code) : names.get(key+itemName(m)))||[]);
            if (!refs.length || new Set(refs.map(r => [articleCode(r.articleNumber),cents(net(r)),upliftApplies(r)].join('|'))).size !== 1) return null;
            const r = refs[0], base = net(r), uplift = upliftApplies(r);
            return {base, uplift, expected:cents(base*(uplift?1.03:1))/100};
        };
    }
    function duplicatePriceReview(katalog) {
        const findPrice = priceReference(katalog);
        const exactIdentity = m => JSON.stringify([
            norm(m.manufacturer),root.ktmCatalogSupplier(m),norm(m.category),articleCode(m.articleNumber),kit(m)
        ]);
        const inquiry = new Map();
        for (const row of katalog || []) {
            if (!articleCode(row.articleNumber)) continue;
            const key = exactIdentity(row);
            const matches = inquiry.get(key) || [];
            matches.push(row);
            inquiry.set(key,matches);
        }
        const onRequest = row => net(row) == null &&
            /\b(?:listenpreis|preis) auf anfrage\b/i.test(String(row.notes || ''));
        return group => {
            const references = group.map(findPrice).filter(Boolean);
            if (references.length && new Set(references.map(ref => cents(ref.expected))).size === 1) {
                const reference = references[0];
                const matches = group.filter(m => net(m) != null && cents(net(m)) === cents(reference.expected));
                return {kind:'fixed',reference,matches};
            }
            const exact = group.flatMap(row => inquiry.get(exactIdentity(row)) || []);
            if (!references.length && exact.length && exact.every(onRequest)) {
                return {kind:'inquiry',source:exact[0]};
            }
            return {kind:'unverified'};
        };
    }

    // A verified, priced copy already covers a known item; an empty second record
    // is a catalogue-cleanup matter, not another unavailable list price.
    function coveredDuplicatePrices(rows, katalog) {
        const review = duplicatePriceReview(katalog);
        const covered = new Map();
        for (const group of duplicateGroups(rows)) {
            if (!norm(group[0].manufacturer) || !group.some(m => articleCode(m.articleNumber))) continue;
            const result = review(group);
            if (result.kind !== 'fixed' || !result.matches.length) continue;
            const priced = group.filter(m => net(m) != null);
            if (priced.length !== result.matches.length) continue;  // never conceal a price conflict
            for (const m of group) {
                if (net(m) != null || /\b(?:preis auf anfrage|preis folgt|tagespreis|preisindex)\b/i.test(m.notes||'')) continue;
                covered.set(String(m.id), {reference:result.reference,priced:result.matches[0]});
            }
        }
        return covered;
    }

    const api = {duplicateGroups,differingListPrices,priceReference,duplicatePriceReview,coveredDuplicatePrices,net,cents};
    root.ktmCatalogAudit = api;
    if (typeof module !== 'undefined') module.exports = api;
})(globalThis);
