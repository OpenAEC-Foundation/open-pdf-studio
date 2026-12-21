import test from 'node:test';
import assert from 'node:assert/strict';
import { bereidRuimteKlikVoor, ruimteVolgStappen, kopie } from './ruimte-bewerken.js';
import { buildSchedule } from '../quantities/engine.js';

// 100 mm walls: 4100 × 3100 centre lines enclose exactly 4000 × 3000.
function document() {
  const points = [[0, 0], [410, 0], [410, 310], [0, 310]];
  return { currentPage: 1, measureScale: { pixelsPerUnit: 0.1, unit: 'mm' },
    annotations: points.map(([startX, startY], i) => ({
      id: `wall${i}`, type: 'wall', page: 1, startX, startY,
      endX: points[(i + 1) % 4][0], endY: points[(i + 1) % 4][1], dikteMm: 100,
    })) };
}
let id = 0;
const create = props => ({ id: `new${++id}`, ...props });
const click = doc => bereidRuimteKlikVoor(doc, 1, { x: 200, y: 150 }, null, create);
const area = doc => doc.annotations.find(a => a.type === 'measureArea');

test('one click prepares a 12 m² net room, tag and quantities row without mutating its source', async () => {
  const doc = document(), before = kopie(doc);
  const plan = await click(doc);
  assert.equal(plan.ok, true);
  assert.deepEqual(doc, before);
  doc.annotations = plan.annotations;
  assert.ok(Math.abs(area(doc).measureValue - 12000000) < 1e-6);
  assert.equal(area(doc).measureUnit, 'mm²');
  assert.equal(plan.result.placed[0].areaM2, 12);
  assert.equal(doc.annotations.find(a => a.symbolId === 'room-tag').params.decimalen, 2);
  assert.equal(doc.annotations[0].type, 'measureArea', 'floor behind walls');
  const schedule = buildSchedule(doc.annotations, { categories: ['area'], fields: ['area'] });
  assert.equal(schedule.count, 1);
  assert.ok(Math.abs(schedule.grandTotals.area - 12) < 1e-10);
});

test('repeat click reuses room and tag', async () => {
  const doc = document(); doc.annotations = (await click(doc)).annotations;
  const again = await click(doc);
  assert.equal(again.annotations.length, 6);
  assert.deepEqual(again.annotations.map(a => a.id), doc.annotations.map(a => a.id));
});

test('outside, no walls, and no scale leave the document untouched', async () => {
  for (const kind of ['outside', 'walls', 'scale']) {
    const doc = document();
    if (kind === 'walls') doc.annotations = [];
    if (kind === 'scale') doc.measureScale = null;
    const before = kopie(doc);
    const r = await bereidRuimteKlikVoor(doc, 1, { x: kind === 'outside' ? 1000 : 200, y: 150 }, null, create);
    assert.equal(r.ok, false, kind);
    assert.deepEqual(doc, before);
  }
});

test('wall resize updates net geometry, tag and quantities in reversible commands', async () => {
  const doc = document(); doc.annotations = (await click(doc)).annotations;
  const original = kopie(doc.annotations);
  const items = [];
  for (const wall of doc.annotations.filter(a => a.type === 'wall')) {
    const oldState = kopie(wall);
    if (wall.startX === 410) wall.startX += 100;
    if (wall.endX === 410) wall.endX += 100;
    items.push({ id: wall.id, oldState, newState: kopie(wall) });
  }
  const cmd = { type: 'bulkModify', items };
  const extra = ruimteVolgStappen(cmd, doc, null);
  assert.equal(extra.length, 2);
  assert.ok(Math.abs(area(doc).measureValue - 15000000) < 1e-6);
  assert.equal(doc.annotations.find(a => a.symbolId === 'room-tag').params.oppervlakteM2, 15);
  for (const it of [...extra].reverse()) Object.assign(doc.annotations.find(a => a.id === it.id), it.oldState);
  for (const it of items) Object.assign(doc.annotations.find(a => a.id === it.id), it.oldState);
  assert.deepEqual(kopie(doc.annotations), original);
  for (const it of [...items, ...extra]) Object.assign(doc.annotations.find(a => a.id === it.id), it.newState);
  assert.ok(Math.abs(area(doc).measureValue - 15000000) < 1e-6);
  assert.deepEqual(ruimteVolgStappen(cmd, doc, null), [], 'repeated hook is idempotent');
});

test('background document scale wins over legacy or active-document scales; other pages unchanged', async () => {
  const doc = document(); doc.annotations = (await click(doc)).annotations;
  const before = kopie(doc.annotations);
  const cmd = { type: 'modifyAnnotation', newState: { type: 'wall', page: 2 } };
  assert.deepEqual(ruimteVolgStappen(cmd, doc, { pixelsPerUnit: 99, unit: 'ft' }), []);
  assert.deepEqual(kopie(doc.annotations), before);
  doc.measureScale = { pixelsPerUnit: 100, unit: 'm' };
  const again = await click(doc);
  assert.equal(again.result.placed[0].areaM2, 12);
});

test('imperial scale gives equivalent area and a square-foot tag', async () => {
  const doc = document(); doc.measureScale = { pixelsPerUnit: 30.48, unit: 'ft' };
  const plan = await click(doc);
  assert.equal(plan.result.placed[0].areaM2, 12);
  assert.equal(plan.annotations.find(a => a.symbolId === 'room-tag').params.oppervlakteEenheid, 'ft²');
  assert.ok(Math.abs(area(plan).measureValue - 129.166925) < 0.00001);
});
