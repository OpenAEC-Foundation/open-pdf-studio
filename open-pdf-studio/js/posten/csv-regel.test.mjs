import test from 'node:test';
import assert from 'node:assert/strict';
import { csvItemChange } from './csv-regel.js';
import { list } from './posten-test-hulp.mjs';

const l = list([
  { id: 'a', code: 'A', description: 'Alpha', price: 1234.5, fields: { pkg: 'P1' } },
  { id: 'b', code: 'B', price: 2 },
], [{ key: 'pkg', name: 'Package' }, { key: 'w', name: 'Waste', type: 'number' }]);

test('the exported values change nothing', () => {
  const r = csvItemChange(l, { itemId: 'a' }, { itemCode: 'A', itemPrice: '1,234.50', itemDescription: 'Alpha', col_pkg: 'P1' });
  assert.equal(r, null);
});

test('another price, column or description becomes an own value', () => {
  const r = csvItemChange(l, { itemId: 'a' }, { itemPrice: '1300,5', col_pkg: 'P2', col_w: '1,1' });
  assert.deepEqual(r.set, { itemOverrides: { price: 1300.5, fields: { pkg: 'P2', w: 1.1 } }, itemId: 'a' });
});

test('the item value or an empty cell takes the deviation away', () => {
  const ann = { itemId: 'a', itemOverrides: { price: 9, fields: { pkg: 'P2' } } };
  const r = csvItemChange(l, ann, { itemPrice: '', col_pkg: 'P1' });
  assert.equal('itemOverrides' in r.set, true);
  assert.equal(r.set.itemOverrides, undefined);
});

test('another code moves the markup to that item; an unknown code is reported', () => {
  const ann = { itemId: 'a', itemOverrides: { price: 9 } };
  assert.deepEqual(csvItemChange(l, ann, { itemCode: 'B' }).set, { itemId: 'b', itemOverrides: undefined });
  assert.deepEqual(csvItemChange(l, ann, { itemCode: 'Z' }), { set: {}, unknown: 'Z' });
  assert.equal(csvItemChange(l, {}, { itemCode: '' }), null);
  assert.equal(csvItemChange(l, ann, { label: 'x' }), null);
});
