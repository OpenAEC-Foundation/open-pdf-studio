import test from 'node:test';
import assert from 'node:assert/strict';
import { selectionContent } from './type3-selection.js';

const font = { isType3Font: true, bbox: [0, -200, 1000, 800], fontMatrix: [0.0001, 0, 0, 0.0001, 0, 0] };
const run = { str: 'ABC', fontName: 'F', width: 25.2, height: 120, transform: [120, 0, 0, 120, 72, 80] };
const page = { commonObjs: new Map([['F', font]]) };

test('only selection geometry changes for a small Type3 glyph box', async () => {
  const ordinary = { ...run, fontName: 'standard' };
  const input = { items: [run, ordinary] };
  const { items } = await selectionContent(input, page, () => {});
  assert.deepEqual(items[0], { ...run, height: 12, transform: [120, 0, 0, 12, 72, 80] });
  assert.equal(items[1], ordinary);
  assert.equal(run.height, 120);
  assert.equal(run.transform[3], 120);
  const corrected = { items };
  assert.equal(await selectionContent(corrected, page, () => {}), corrected);
});

test('skip normal fonts, invalid bounds, nonuniform transforms and rotated text', async () => {
  const input = { items: [run] };
  for (const props of [
    { isType3Font: false }, { vertical: true }, { bbox: [] }, { bbox: [0, 0, 0, 0] },
    { fontMatrix: [0.001, 0, 0, 0.001, 0, 0] }, { fontMatrix: [0.001, 0, 0, 0.0001, 0, 0] },
  ]) {
    const other = { commonObjs: new Map([['F', { ...font, ...props }]]) };
    assert.equal(await selectionContent(input, other), input);
  }
  for (const transform of [[0, 120, -120, 0, 72, 80], [120, 0, 0, 12, 72, 80]]) {
    const content = { items: [{ ...run, transform }] };
    assert.equal(await selectionContent(content, page), content);
  }
});

test('resolve missing font once for vector pages, fall back on failure and skip ordinary pages', async () => {
  const vector = { commonObjs: new Map() };
  const input = { items: [run, run], styles: { F: { ascent: NaN } } };
  let reads = 0;
  const resolve = () => { reads++; vector.commonObjs.set('F', font); };
  await selectionContent({ items: [{ ...run, width: 220 }] }, vector, resolve);
  await selectionContent({ ...input, styles: { F: { ascent: 0.8 } } }, vector, resolve);
  assert.equal(reads, 0);
  assert.equal(await selectionContent(input, vector, async () => { throw Error('unavailable'); }), input);
  assert.deepEqual((await selectionContent(input, vector, resolve)).items.map(i => i.height), [12, 12]);
  assert.equal(reads, 1);
});
