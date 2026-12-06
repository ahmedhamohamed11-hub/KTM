/* Import the Technocold catalogue into KTM's normal material store. */
(function (root) {
    'use strict';
    const supplier = 'Technocold';
    const settingKey = 'dealerDiscounts';
    const discountKey = 'Lieferant:' + supplier;
    const clean = value => String(value ?? '').trim();
    const isMaterial = m => clean(m?.supplier).toLowerCase() === 'technocold' ||
        /^Technocold Hauptkatalog 20\d\d\//i.test(clean(m?.notes));
    const sku = value => clean(value).replace(/\s+/g, '');
    const isPhoto = value => typeof value === 'string' && value.length < 150000 &&
        /^data:image\/jpeg;base64,[a-z0-9+/]+={0,2}$/i.test(value);
    function parse(document) {
        const { format, edition, dealerDiscount, products, photos } = document || {};
        if (format !== 'ktm-technocold-1' || !/^20\d{2}\/\d{2}$/.test(edition) ||
            !Number.isFinite(dealerDiscount) || dealerDiscount < 0 || dealerDiscount > 100 ||
            !Array.isArray(products) || !products.length || products.length > 20000 ||
            !photos || typeof photos !== 'object' || Array.isArray(photos)) {
            throw Error('Diese Datei ist kein gültiger KTM-Technocold-Katalog.');
        }
        const unique = new Set();
        const materials = products.map(row => {
            if (!row || !/^\d{3} \d{4}$/.test(row.sku) || unique.has(sku(row.sku)) ||
                !clean(row.name) || clean(row.name).length > 260 ||
                !clean(row.category) || clean(row.category).length > 140 ||
                !clean(row.unit) || clean(row.unit).length > 18 ||
                !Number.isInteger(row.page) || row.page < 1 || row.page > 1000 ||
                (row.cents !== null && (!Number.isSafeInteger(row.cents) || row.cents <= 0)) ||
                (row.length != null && (!Number.isFinite(row.length) || row.length <= 0)) ||
                (row.photo && (!Object.hasOwn(photos, row.photo) || !isPhoto(photos[row.photo])))) {
                throw Error('Fehlerhafte oder doppelte Zeile bei Artikel ' + (clean(row?.sku) || 'ohne Nummer') + '.');
            }
            unique.add(sku(row.sku));
            return {
                name: clean(row.name), articleNumber: row.sku, supplier, category: clean(row.category),
                manufacturer: clean(row.brand).slice(0, 72), unit: clean(row.unit),
                sellingPrice: row.cents === null ? null : row.cents / 100, priceIncludesVat: false,
                bundleLength: row.length || 0,
                notes: 'Technocold Hauptkatalog ' + edition + ' · Seite ' + row.page +
                    (row.cents === null ? ' · Preis auf Anfrage' : ''),
                image: row.photo ? photos[row.photo] : ''
            };
        });
        return { materials, dealerDiscount };
    }

    async function importFile(file) {
        if (!file?.size || file.size > 40 * 1024 * 1024) throw Error('Datei fehlt oder ist größer als 40 MB.');
        const connection = db.db;
        const account = root.__ktmAuth?.userId;
        let document;
        try { document = JSON.parse(await file.text()); }
        catch { throw Error('Die Datei enthält keinen gültigen KTM-Technocold-Katalog.'); }
        const { materials, dealerDiscount } = parse(document);
        if (connection !== db.db || account !== root.__ktmAuth?.userId) throw Error('Das Konto wurde gewechselt. Bitte Datei erneut wählen.');
        const result = await new Promise((resolve, reject) => {
            const tx = connection.transaction(['materials', 'settings'], 'readwrite');
            const catalog = tx.objectStore('materials');
            const settings = tx.objectStore('settings');
            const existing = catalog.getAll();
            const saved = settings.get(settingKey);
            const summary = { added: 0, photosAdded: 0, existing: 0, discount: dealerDiscount, photoCount: 0, openPrices: 0 };
            const now = new Date().toISOString();
            let failure;
            tx.oncomplete = () => resolve(summary);
            tx.onabort = () => reject(failure || tx.error || Error('Technocold-Import abgebrochen.'));
            saved.onsuccess = () => {
                try {
                    const bySku = new Map();
                    for (const m of existing.result.filter(isMaterial)) {
                        const key = sku(m.articleNumber);
                        bySku.set(key, bySku.has(key) ? null : m);
                    }
                    for (const material of materials) {
                        const key = sku(material.articleNumber);
                        if (!bySku.has(key)) {
                            catalog.add({ ...material, id: generateUUID(), createdAt: now, updatedAt: now, _synced: false });
                            summary.added++;
                            if (material.image) summary.photoCount++;
                            if (material.sellingPrice === null) summary.openPrices++;
                            continue;
                        }
                        summary.existing++;
                        const current = bySku.get(key);
                        if (!current) continue;
                        const hasPhoto = current.image || current.images?.length;
                        if (!hasPhoto && material.image) {
                            catalog.put({ ...current, image: material.image, updatedAt: now, _synced: false });
                            summary.photosAdded++;
                        }
                        if (hasPhoto || material.image) summary.photoCount++;
                        if (!(Number(current.sellingPrice) > 0)) summary.openPrices++;
                    }
                    const raw = saved.result;
                    let discounts;
                    try { discounts = JSON.parse(raw?.value || '{}'); } catch { discounts = {}; }
                    if (!discounts || typeof discounts !== 'object' || Array.isArray(discounts)) discounts = {};
                    const key = Object.keys(discounts).find(k => k.trim().toLowerCase() === discountKey.toLowerCase());
                    if (key) summary.discount = discounts[key];
                    else settings.put({ ...raw, key: settingKey, value: JSON.stringify({ ...discounts, [discountKey]: dealerDiscount }),
                        updatedAt: now, _synced: false });
                } catch (error) {
                    failure = error;
                    tx.abort();
                }
            };
        });
        root.__ktmDealerDiscounts = null;
        backgroundSyncPush().catch(error => console.warn('Technocold-Sync:', error));
        return result;
    }
    const api = Object.freeze({ supplier, isMaterial, parse, importFile });
    root.ktmTechnocold = api;
    if (typeof module !== 'undefined') module.exports = api;
})(globalThis);

