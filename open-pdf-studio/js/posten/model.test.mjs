import test from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyList, normalizeList, parseList, serializeList, isNewerList, hasListContent, putItem, duplicateItem,
  removeItems, addColumn, removeColumn, validateItem, componentCycle, normalizeOverrides, effectiveItem,
  columnKey, itemByCode, LIST_VERSION,
} from './model.js';

test('unknown fields survive a round trip', () => {
  const text = JSON.stringify({ format: 'open-pdf-studio/item-list', version: 1, currency: 'USD', later: { a: 1 }, columns: [], items: [{ id: 'x', code: 'A', extra: 'keep' }] });
  const l = parseList(text);
  const back = JSON.parse(serializeList(l));
  assert.deepEqual(back.later, { a: 1 });
  assert.equal(back.items[0].extra, 'keep');
});

test('an unknown newer version is read-only and goes back unchanged', () => {
  const text = JSON.stringify({ format: 'open-pdf-studio/item-list', version: LIST_VERSION + 1, currency: 'EUR', items: [{ id: 'x', code: 'A', price: 3, shape: 'new' }] });
  const l = parseList(text);
  assert.equal(isNewerList(l), true);
  assert.equal(serializeList(l), text);
  assert.equal(l.items[0].code, 'A');
  assert.equal(putItem(l, { code: 'B' }).errors[0].code, 'newer-version');
  assert.equal(removeItems(l, ['x']), l);
  assert.equal(addColumn(l, { name: 'n' }).column, null);
});

test('unusable stored text is no list', () => {
  for (const t of ['', 'x', '[]', 'null', '5']) assert.equal(parseList(t), null);
  assert.equal(hasListContent(emptyList()), false);
  assert.equal(hasListContent(normalizeList({ items: [{ code: 'A' }] })), true);
});

test('a duplicate code and a cycle are refused', () => {
  let l = emptyList();
  l = putItem(l, { id: 'a', code: 'A' }).list;
  assert.equal(putItem(l, { id: 'b', code: 'a' }).errors[0].code, 'duplicate-code');
  l = putItem(l, { id: 'b', code: 'B', components: [{ itemId: 'a', formula: 'count' }] }).list;
  const r = putItem(l, { id: 'a', code: 'A', components: [{ itemId: 'b', formula: 'count' }] });
  assert.equal(r.errors[0].code, 'cycle');
  assert.equal(r.errors[0].detail, 'A > B > A');
  assert.equal(componentCycle(l.items, 'b'), null);
  assert.equal(putItem(l, { id: 'c', code: 'C', components: [{ itemId: 'c', formula: '1' }] }).errors[0].code, 'cycle');
});

test('formula errors of an item are reported per field', () => {
  const l = putItem(emptyList(), { id: 'a', code: 'A' }).list;
  const e = validateItem(l, { id: 'b', code: 'B', quantity: 'formula', formula: 'nope * 2', components: [{ itemId: 'a', formula: '1 +' }] });
  assert.deepEqual(e.map((x) => [x.field, x.code]), [['formula', 'unknown-name'], ['components', 'syntax']]);
});

test('copies, removals and columns', () => {
  let l = putItem(emptyList(), { id: 'a', code: 'A' }).list;
  l = putItem(l, { id: 'b', code: 'B', components: [{ itemId: 'a', formula: '1' }] }).list;
  const d = duplicateItem(l, 'a');
  assert.equal(d.item.code, 'A-2');
  assert.equal(removeItems(l, ['a']).items[0].components.length, 0);
  const c = addColumn(l, { name: 'Unit price' });
  assert.equal(c.column.key, 'unit_price');
  assert.equal(columnKey('Price'), 'price_2');
  assert.equal(columnKey('2 m'), 'c_2_m');
  l = putItem(c.list, { ...itemByCode(c.list, 'A'), fields: { unit_price: 'x' } }).list;
  assert.deepEqual(itemByCode(removeColumn(l, 'unit_price'), 'A').fields, {});
});

test('overrides keep only what deviates', () => {
  assert.equal(normalizeOverrides({ price: 'x', fields: {} }), undefined);
  assert.deepEqual(normalizeOverrides({ price: 2, fields: { a: 'b' } }), { price: 2, fields: { a: 'b' } });
  const item = { code: 'A', price: 1, fields: { a: 'x', b: 'y' } };
  assert.deepEqual(effectiveItem(item, { fields: { a: 'z' } }).fields, { a: 'z', b: 'y' });
});
