'use strict';
// Preis-, Steuer- und Gewinnlogik mit echten Zahlen gegenrechnen (CLAUDE.md):
// LG EZ09CYN: Listenpreis 436 netto -> Endpreis 523,20 -> bei 53 % Markenrabatt
// EK 204,92 -> Gewinn 231,08. Läuft ohne Browser: node tools/test-preise.cjs
const fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const assert = require('node:assert/strict');
const js = f => fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8');
const ctx = { console, Math, Number, String, JSON, Object, Array, Set, Map, Intl, isFinite, parseFloat };
ctx.window = ctx; ctx.self = ctx;
vm.createContext(ctx);
vm.runInContext(js('24-ktm-prices.js'), ctx);
const core = js('01-core-db-sync.js');
const start = core.indexOf('        function mergeOfferPositions(positions)');
const end = core.indexOf('        function bookMeterConsumption(');
const catStart = core.indexOf('        const MATERIAL_CATEGORIES = [');
const catEnd = core.indexOf('\n        };\n', core.indexOf('        const MAT_CAT_META = {')) + 11;
assert.ok(start > 0 && end > start && catStart > end && catEnd > catStart, 'Preisfunktionen in 01-core-db-sync.js nicht gefunden');
vm.runInContext(core.slice(catStart, catEnd) + '\n' + core.slice(start, end) + '\nthis.T={recomputeOffer,offerProfitCore,ekInfo,ekPerSalesUnit,matBrutto,matNetto,posVatRate,isLaborPos};', ctx);
const T = ctx.T;
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.005, `${msg}: ${a} statt ${b}`);

// 1) Materialpreis: Listenpreis netto -> Endpreis
const lg = { id: 'm1', name: 'LG EZ09CYN Innengerät', manufacturer: 'LG', sellingPrice: 436, unit: 'Stk', category: 'Klimageräte' };
near(T.matNetto(lg), 436, 'matNetto');
near(T.matBrutto(lg), 523.2, 'matBrutto');
// 2) EK aus Markenrabatt (pro Hersteller, nie global)
const dd = { LG: 53 };
near(T.ekInfo(lg, dd).ekNetto, 204.92, 'EK netto LG 53 %');
assert.equal(T.ekInfo(lg, dd).quelle, 'kalk');
assert.equal(T.ekInfo({ ...lg, manufacturer: 'Daikin' }, dd).ekNetto, 0, 'Markenrabatt darf nicht für andere Marken gelten');
// 3) Reihenfolge: tatsächlicher EK vor Artikelrabatt vor Markenrabatt
near(T.ekInfo({ ...lg, purchasePrice: 250 }, dd).ekNetto, 250, 'tatsächlicher EK hat Vorrang');
near(T.ekInfo({ ...lg, dealerDiscount: 40 }, dd).ekNetto, 261.6, 'Artikelrabatt vor Markenrabatt');
// 4) Steuer: Material immer 20 %, Arbeitsleistung erkennt die Kategorie
assert.equal(T.isLaborPos({ name: 'Arbeitsleistung Montage', category: '' }), true);
assert.equal(T.isLaborPos({ name: 'LG EZ09CYN', category: 'Klimageräte' }), false);
// 5) Gewinn: Verkauf netto − Einkauf netto (nie netto gegen brutto)
const offer = { id: 'o1', positions: [{ name: lg.name, materialId: 'm1', quantity: 1, price: 523.2, priceIncludesVat: true, unit: 'Stk', category: 'Klimageräte' }], discountRate: 0 };
const R = T.recomputeOffer(offer);
near(R.total, 523.2, 'Gesamtbetrag');
const C = T.offerProfitCore(offer, [lg], dd);
assert.ok(C, 'offerProfitCore liefert Ergebnis');
near(C.materialCost, 204.92, 'Einkauf im Angebot');
near(C.salesEffective, 436, 'Verkauf netto');
near(C.profit, 231.08, 'Gewinn');
// 6) EK-Snapshot an der Position hat Vorrang vor dem Materialstamm
const offer2 = JSON.parse(JSON.stringify(offer)); offer2.positions[0].purchasePriceNet = 200;
near(T.offerProfitCore(offer2, [lg], dd).materialCost, 200, 'EK-Snapshot an der Position');
console.log('OK: Preislogik – LG EZ09CYN 436 → 523,20, EK 204,92, Gewinn 231,08, Rabatt-Reihenfolge und Snapshot stimmen.');
