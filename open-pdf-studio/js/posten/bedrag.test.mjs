import test from 'node:test';
import assert from 'node:assert/strict';
import { priceDecimals, priceText, moneyText, priceInput } from './bedrag.js';
import { stelNotatieBronIn } from '../core/maat-notatie.js';
import { leesGetalOfNull } from '../core/getal-invoer.js';

test('at least two decimals, more when the value has them', () => {
  assert.deepEqual([125.5, 40, 0.125, 1e-7, null].map(priceDecimals), [2, 2, 3, 6, 2]);
});

test('the notation of the language, and it reads back', () => {
  stelNotatieBronIn(() => ({ taal: 'nl', groeperen: true }));
  try {
    assert.equal(priceText(1234.5), '1.234,50');
    assert.equal(priceText(0.125), '0,125');
    assert.equal(moneyText(818.5, 'EUR'), '818,50 EUR');
    assert.equal(leesGetalOfNull(priceInput(priceText(1234567.5))), 1234567.5);
    assert.equal(priceText(null), '');
  } finally {
    stelNotatieBronIn(null);
  }
});
