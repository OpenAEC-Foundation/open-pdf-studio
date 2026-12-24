// Shift+klik in de annotatielijst (#1603).
import assert from 'node:assert/strict';
import test from 'node:test';
import { lijstBereik } from './lijst-bereik.js';

const items = [
  { isHeader: true, groupKey: '1' }, { id: 'a', groupKey: '1' }, { id: 'b', groupKey: '1' },
  { isHeader: true, groupKey: '2' }, { id: 'c', groupKey: '2' },
  { isHeader: true, groupKey: '3' }, { id: 'd', groupKey: '3' }, { id: 'e', groupKey: '3' },
];

test('het bereik loopt over de groepen heen, in beide richtingen', () => {
  assert.deepEqual(lijstBereik(items, new Set(), 'b', 'd'), ['b', 'c', 'd']);
  assert.deepEqual(lijstBereik(items, new Set(), 'd', 'b'), ['b', 'c', 'd']);
  assert.deepEqual(lijstBereik(items, new Set(), 'c', 'c'), ['c']);
});

test('een dichtgeklapte groep doet niet mee', () => {
  assert.deepEqual(lijstBereik(items, new Set(['2']), 'a', 'e'), ['a', 'b', 'd', 'e']);
});

test('zonder zichtbaar anker alleen de aangeklikte rij', () => {
  assert.deepEqual(lijstBereik(items, new Set(['1']), 'a', 'e'), ['e']);
  assert.deepEqual(lijstBereik(items, new Set(), undefined, 'e'), ['e']);
});
