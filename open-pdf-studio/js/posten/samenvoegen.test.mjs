import test from 'node:test';
import assert from 'node:assert/strict';
import { subsetFor, mergeItems } from './samenvoegen.js';
import { list } from './posten-test-hulp.mjs';

const source = () => list([
  { id: 'w', code: 'W', price: 1, components: [{ itemId: 's', formula: '1' }] },
  { id: 's', code: 'S', price: 2 },
  { id: 'u', code: 'U', price: 3 },
], [{ key: 'pkg', name: 'Package' }]);

test('a subset holds the used items and their components', () => {
  assert.deepEqual(subsetFor(source(), ['w']).items.map((i) => i.id), ['w', 's']);
  assert.equal(subsetFor(source(), ['nope']), null);
});

test('merge on code: the item of the target wins', () => {
  const target = list([{ id: 'x', code: 's', price: 9 }]);
  const r = mergeItems(target, subsetFor(source(), ['w']));
  assert.equal(r.idMap.get('s'), 'x');
  assert.equal(r.list.items.find((i) => i.id === 'x').price, 9);
  assert.equal(r.list.items.find((i) => i.code === 'W').components[0].itemId, 'x');
  assert.equal(r.list.columns[0].key, 'pkg');
});

test('the same id for another item gets a new id', () => {
  const target = list([{ id: 's', code: 'OTHER' }]);
  const r = mergeItems(target, subsetFor(source(), ['s']));
  assert.notEqual(r.idMap.get('s'), 's');
  assert.equal(r.list.items.length, 2);
});

test('merging twice adds nothing more', () => {
  const once = mergeItems(null, source()).list;
  assert.equal(mergeItems(once, source()).added.length, 0);
});
