import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';
import { maakCalloutPlaatsing } from '../tools/callout-plaatsing.js';

register('../core/app-test-hooks.mjs', import.meta.url);
register('../pdf/saver-test-hooks.mjs', import.meta.url);
const { installeerBrowserStubs } = await import('../core/app-test-hooks.mjs');
installeerBrowserStubs();
const { state } = await import('../core/state.ts');
const { buildAnnotationProps, createAnnotationFromTool, createContinuousAnnotation } = await import('../tools/annotation-creators.js');
const { applyMove, applyResize } = await import('./transforms.js');
const { leaderAnchor, newLinkedLeader } = await import('./linked-leaders.js');
const { voegLeiderToe } = await import('./leider-bewerken.js');
const { recordModify, undo, redo } = await import('../core/undo-manager.js');

function setup() {
  state.documents = [{ id: 'test', currentPage: 1, annotations: [], selectedAnnotations: [],
    undoStack: [], redoStack: [], scale: 1, pageRotations: {} }];
  state.activeDocumentIndex = 0;
  return state.documents[0];
}
const box = () => createAnnotationFromTool('callout', 10, 200, 200, 200);
const sides = [['top', 200, 35, 200, 170], ['bottom', 200, 360, 200, 230],
  ['left', 10, 200, 125, 200], ['right', 400, 200, 275, 200]];

for (const [side, x, y, ax, ay] of sides) {
  test('preview and placement face ' + side + ' for both gestures (#1689)', () => {
    setup();
    for (const klik of [true, false]) {
      const p = maakCalloutPlaatsing();
      const tip = { x, y }, eind = { x: 200, y: 200 };
      if (klik) p.loslaten({ start: tip, eind: tip, klik, pagina: 1 });
      const { punt, notitie } = p.loslaten({ start: klik ? eind : tip, eind, klik, pagina: 1 });
      const args = [punt.x, punt.y, notitie.x, notitie.y];
      const preview = buildAnnotationProps('callout', ...args);
      assert.deepEqual([preview.armOriginX, preview.armOriginY], [ax, ay]);
      for (const made of [createAnnotationFromTool('callout', ...args), createContinuousAnnotation('callout', 1, ...args)]) {
        for (const k of ['armOriginX', 'armOriginY', 'kneeX', 'kneeY', 'arrowX', 'arrowY']) assert.equal(made[k], preview[k]);
      }
    }
  });
}

function drag(a, x, y) {
  const l = a.leaders[0];
  applyResize(a, 'leader_tip_extra', x - l.tipX, y - l.tipY, structuredClone(a));
}

test('independent extra leaders reroute on successive drags from either entry point (#1690)', () => {
  setup();
  for (const menu of [false, true]) {
    const a = box();
    if (menu) voegLeiderToe(a, { x: 125, y: 200 }, null, 'extra');
    else a.leaders = [newLinkedLeader(a, 'extra')];
    for (const [side, x, y] of sides) {
      drag(a, x, y);
      assert.equal(leaderAnchor(a, a.leaders[0]).side, side);
    }
    applyResize(a, 'leader_knee_extra', 12, 14, structuredClone(a));
    const { kneeX, kneeY } = a.leaders[0];
    drag(a, 200, 20);
    assert.deepEqual([a.leaders[0].kneeX, a.leaders[0].kneeY], [kneeX, kneeY]);
  }
});

test('one undo restores the entire leader and redo reapplies the new side (#1690)', async () => {
  const doc = setup();
  const a = box();
  a.leaders = [newLinkedLeader(a, 'extra')];
  const before = structuredClone(a);
  doc.annotations.push(a);
  drag(a, 10, 200);
  assert.equal(leaderAnchor(a, a.leaders[0]).side, 'left');
  recordModify(a.id, before, structuredClone(a));
  assert.equal(doc.undoStack.length, 1);
  await undo();
  assert.deepEqual(JSON.parse(JSON.stringify(doc.annotations[0].leaders)), before.leaders);
  await redo();
  assert.equal(leaderAnchor(doc.annotations[0], doc.annotations[0].leaders[0]).side, 'left');
});

test('box drag keeps tips fixed and the centre handle moves the entire figure (#1691)', () => {
  setup();
  const a = box();
  a.leaders = [newLinkedLeader(a, 'extra'), newLinkedLeader(a, 'branch', 'callout_knee')];
  const tips = obj => [[obj.arrowX, obj.arrowY], ...obj.leaders.map(l => [l.tipX, l.tipY])];
  const orig = structuredClone(a);
  applyMove(a, 0, 250, orig, { boxOnly: true });
  assert.equal(a.y, orig.y + 250);
  assert.deepEqual(tips(a), tips(orig));
  assert.equal(leaderAnchor(a, a.leaders[0]).side, 'top');
  assert.deepEqual(leaderAnchor(a, a.leaders[1]), { x: a.kneeX, y: a.kneeY });
  applyResize(a, 'callout_move', 20, -40, structuredClone(a));
  assert.deepEqual(tips(a), tips(orig).map(([x, y]) => [x + 20, y - 40]));
});

test('a tip just beyond the top edge does not inherit a horizontal drag threshold', () => {
  setup();
  const a = createAnnotationFromTool('callout', 200, 165, 200, 200);
  assert.deepEqual([a.armOriginX, a.armOriginY], [200, 170]);
  assert.equal(a._leaderVertical, true);
});

test('independent leaders use the rotated box and ignore the pinned main side', () => {
  setup();
  const a = { ...box(), rotation: 90, leaderSide: 'right' };
  a.leaders = [newLinkedLeader(a, 'extra')];
  drag(a, 200, 20);
  assert.equal(leaderAnchor(a, a.leaders[0]).side, 'left');
  assert.equal(a.leaderSide, 'right');
  drag(a, 400, 200);
  assert.equal(leaderAnchor(a, a.leaders[0]).side, 'top');
});
