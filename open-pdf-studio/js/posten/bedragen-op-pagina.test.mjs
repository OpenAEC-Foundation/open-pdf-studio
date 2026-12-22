import test from 'node:test';
import assert from 'node:assert/strict';
import { pagesWithAmounts } from './bedragen-op-pagina.js';

const estimate = { lines: [{ price: 48.5, amount: 4190.4 }, { price: null, amount: null }], total: 16940.4 };

test('prices, amounts and the total are found in every notation', () => {
  for (const text of ['Prijs 48,50 per m²', 'Amount 4,190.40 EUR', 'Bedrag 4.190,40', 'Total 16 940,40', '4190.40']) {
    assert.deepEqual(pagesWithAmounts(['plain page', text], estimate), [2], text);
  }
});

test('other numbers do not warn', () => {
  assert.deepEqual(pagesWithAmounts(['48 m, 148,50 and 48,505, sheet 4190', '', null], estimate), []);
  assert.deepEqual(pagesWithAmounts(['0,00 and 0.00'], { lines: [{ price: 0, amount: 0 }], total: 0 }), []);
  assert.deepEqual(pagesWithAmounts(['48,50'], { lines: [], total: 0 }), []);
});
