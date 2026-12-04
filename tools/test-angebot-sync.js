'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const sync = fs.readFileSync(require('node:path').join(__dirname, '../js/01-core-db-sync.js'), 'utf8');
const mapping = sync.slice(sync.indexOf('const FIELD_MAP'), sync.indexOf('function toCamel'));
const serialize = vm.runInNewContext(mapping + ';toSnake');
for (const value of ['', ' ', null, 0, 185.75]) {
    const offer = { id: 'TEST', agreedPrice: value, depositAmount: 35, notes: '', _synced: false };
    const row = serialize(offer);
    assert.equal(row.agreed_price, typeof value === 'string' ? null : value);
    assert.equal(row.deposit_amount, 35);
    assert.equal(row.notes, '');
    assert.equal(row.id, 'TEST');
    assert.equal(offer.agreedPrice, value);
    assert.ok(!('_synced' in row));
}
assert.equal(serialize({agreed_price:''}).agreed_price, null);
assert.ok(!('agreed_price' in serialize({notes:''})));
const payment = fs.readFileSync(require('node:path').join(__dirname, '../js/06-lernen-rechnungen.js'), 'utf8');
const saveLine = payment.split('\n').find(line => line.includes('offer.agreedPrice = ag'));
for (const [ag,expected] of [['',null],['0',0],['128.25',128.25]]) {
    const offer={}; vm.runInNewContext(saveLine,{offer,ag}); assert.equal(offer.agreedPrice,expected);
}
console.log('OK: leerer vereinbarter Preis bleibt ohne Betrag; 0, Anzahlung und Preis bleiben erhalten.');
