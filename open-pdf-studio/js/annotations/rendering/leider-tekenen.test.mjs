// The leader of a text box on the canvas with the line endings of its box
// (#1349): which head is drawn where, through the same head drawing as an
// arrow (drawArrowheadOnCanvas).

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

import { tekenLeider, OUD_RONDJE_STRAAL } from './leider-tekenen.js';
import { drawArrowheadOnCanvas } from './decorations.js';
import { leiderKoppen } from '../../pdf/lijnkoppen.js';

/** A canvas that records what is drawn. */
function nepCtx() {
  const oproepen = [];
  const ctx = { lineWidth: 1, fillStyle: '', strokeStyle: '', lineJoin: 'miter', miterLimit: 10 };
  for (const naam of ['save', 'restore', 'translate', 'rotate', 'beginPath', 'moveTo', 'lineTo',
    'closePath', 'fill', 'stroke', 'arc', 'rect', 'setLineDash']) {
    ctx[naam] = (...args) => oproepen.push([naam, ...args]);
  }
  return { ctx, oproepen, telt: (naam) => oproepen.filter((o) => o[0] === naam).length };
}

/** The calls drawArrowheadOnCanvas makes for one head, to find them in a leader. */
function kopOproepen(x, y, hoek, grootte, stijl, opties) {
  const { ctx, oproepen } = nepCtx();
  drawArrowheadOnCanvas(ctx, x, y, hoek, grootte, stijl, opties);
  return JSON.stringify(oproepen);
}
const bevat = (oproepen, deel) => JSON.stringify(oproepen).includes(deel.slice(1, -1));

const anker = { x: 200, y: 100 };
const knie = { x: 150, y: 100 };
const tip = { x: 100, y: 160 };
const vak = (extra = {}) => ({ type: 'textbox', leaders: [{ id: 'a' }], ...extra });
const teken = (ann, leader = {}) => {
  const n = nepCtx();
  tekenLeider(n.ctx, { anker, knie, tip, koppen: leiderKoppen(ann, leader), strokeColor: '#ff0000', lineWidth: 2 });
  return n;
};
const eindHoek = Math.atan2(tip.y - knie.y, tip.x - knie.x);

test('without endings of its own: the filled closed head of 7 on the tip, as before', () => {
  const { oproepen, telt } = teken(vak());
  assert.ok(bevat(oproepen, kopOproepen(tip.x, tip.y, eindHoek, 7, 'closed')), 'closed head of 7 on the tip');
  assert.equal(telt('fill'), 1);
  assert.equal(telt('arc'), 0);
  // The line: from the box through the knee towards the tip, solid.
  assert.deepEqual(oproepen.find((o) => o[0] === 'moveTo'), ['moveTo', 200, 100]);
  assert.deepEqual(oproepen.filter((o) => o[0] === 'lineTo')[0], ['lineTo', 150, 100]);
  assert.deepEqual(oproepen.find((o) => o[0] === 'setLineDash'), ['setLineDash', []]);
});

test('every ending of the arrow tools is drawn on the tip with the head drawing of an arrow', () => {
  for (const stijl of ['open', 'closed', 'stealth', 'diamond', 'circle', 'square', 'slash', 'butt', 'openReversed', 'closedReversed']) {
    const { oproepen } = teken(vak({ endHead: stijl, headSize: 12 }));
    assert.ok(bevat(oproepen, kopOproepen(tip.x, tip.y, eindHoek, 12, stijl)), `${stijl} at size 12 on the tip`);
  }
});

test('Start is the head where the line leaves the box, pointing at the box', () => {
  const { oproepen, telt } = teken(vak({ startHead: 'circle', endHead: 'none', headSize: 9 }));
  // From the knee to the box: to the right.
  assert.ok(bevat(oproepen, kopOproepen(anker.x, anker.y, 0, 9, 'circle')), 'circle of size 9 at the box');
  assert.equal(telt('arc'), 1, 'only that one head');
});

test('no ending: only the line, up to the tip', () => {
  const { oproepen, telt } = teken(vak({ endHead: 'none' }));
  assert.equal(telt('fill'), 0);
  assert.equal(telt('stroke'), 1);
  assert.deepEqual(oproepen.filter((o) => o[0] === 'lineTo').at(-1), ['lineTo', 100, 160]);
});

test('a filled head shortens the line into the head; an open one hardly', () => {
  const dicht = teken(vak({ endHead: 'closed', headSize: 20 })).oproepen.filter((o) => o[0] === 'lineTo')[1];
  const lengte = Math.hypot(tip.x - knie.x, tip.y - knie.y);
  const terug = Math.hypot(tip.x - dicht[1], tip.y - dicht[2]);
  assert.ok(Math.abs(terug - 10) < 1e-9, `half the head size back: ${terug} of ${lengte}`);
  const open = teken(vak({ endHead: 'open', headSize: 20 })).oproepen.filter((o) => o[0] === 'lineTo')[1];
  assert.ok(Math.hypot(tip.x - open[1], tip.y - open[2]) <= 1 + 1e-9);
});

test('hollow heads are outlined only', () => {
  const { telt } = teken(vak({ endHead: 'closed', headFill: false }));
  assert.equal(telt('fill'), 0);
});

test('the round end of a leader from a file of before stays a dot on the tip', () => {
  const { oproepen, telt } = teken(vak(), { endStyle: 'circle' });
  assert.deepEqual(oproepen.find((o) => o[0] === 'arc'), ['arc', tip.x, tip.y, OUD_RONDJE_STRAAL, 0, Math.PI * 2]);
  assert.equal(telt('fill'), 1);
  assert.equal(telt('closePath'), 0, 'and no arrow head next to it');
  // Once the box has an End of its own, that one counts.
  const eigen = teken(vak({ endHead: 'diamond' }), { endStyle: 'circle' });
  assert.ok(bevat(eigen.oproepen, kopOproepen(tip.x, tip.y, eindHoek, 7, 'diamond')));
  assert.ok(!eigen.oproepen.some((o) => o[0] === 'arc' && o[3] === OUD_RONDJE_STRAAL && o[1] === tip.x));
});

test('a branch of a callout takes the End and the size of the callout, and no Start', () => {
  const callout = { type: 'callout', startHead: 'square', endHead: 'open', headSize: 15 };
  const { oproepen, telt } = teken(callout, { anchorNode: 'callout_knee' });
  assert.ok(bevat(oproepen, kopOproepen(tip.x, tip.y, eindHoek, 15, 'open')));
  assert.equal(telt('rect'), 0, 'a branch does not start at the box: no Start there');
});

test('rendering.js draws the leaders of a box through tekenLeider with the endings of the box', () => {
  const bron = readFileSync(new URL('../rendering.js', import.meta.url), 'utf8');
  const functie = bron.slice(bron.indexOf('function drawTextboxLeader('), bron.indexOf('// Draw single annotation'));
  assert.match(functie, /tekenLeider\(ctx, \{/);
  assert.match(functie, /koppen: leiderKoppen\(annotation, leader\)/);
  assert.match(functie, /anker: leaderAnchor\(annotation, leader\)/);
});
