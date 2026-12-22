import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, PDFHexString, PDFString } from 'pdf-lib';
import { mergePageItems, writeItemsForPages, usedIds } from './paginas.js';
import { readItemList } from '../pdf/saver/posten-catalog.js';
import { list } from './posten-test-hulp.mjs';

async function pageWith(ids) {
  const doc = await PDFDocument.create();
  const page = doc.addPage();
  page.node.set(PDFName.of('Annots'), doc.context.obj(ids.map((id) => doc.context.register(
    doc.context.obj({ Type: 'Annot', Subtype: 'Square', Rect: [0, 0, 1, 1], OPS_Item: PDFString.of(id) })))));
  return { doc, pages: [page] };
}
const source = () => list([{ id: 's1', code: 'A', price: 5 }, { id: 's2', code: 'B', price: 6 }, { id: 's3', code: 'C' }]);

test('copied pages bring only the items they use, merged on code', async () => {
  const { pages } = await pageWith(['s1', 's2']);
  const target = list([{ id: 't9', code: 'a', price: 1 }]);
  const merged = mergePageItems(source(), pages, target);
  assert.deepEqual(merged.items.map((i) => [i.code, i.price]), [['a', 1], ['B', 6]]);
  // The markup of code A now points at the item the target already had.
  assert.deepEqual([...usedIds(pages)].sort(), ['s2', 't9']);
});

test('a new document made of pages gets their items', async () => {
  const { doc, pages } = await pageWith(['s2']);
  writeItemsForPages(doc, [{ list: source(), pages }]);
  assert.deepEqual(readItemList(await PDFDocument.load(await doc.save())).items.map((i) => i.code), ['B']);
  assert.equal(PDFHexString.fromText('s2').decodeText(), 's2');
});
