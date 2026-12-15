// Add and remove a leader with a right click, and the side of the leader (#1394, #1422).
import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';

register('../core/app-test-hooks.mjs', import.meta.url);
const { installeerBrowserStubs } = await import('../core/app-test-hooks.mjs');
installeerBrowserStubs();
const {
  voegLeiderToe, verwijderLeider, leiderBijPunt, leiderOmTeVerwijderen, leiderWeigering,
  klikZijde, zetLeiderZijde, leiderAantal,
} = await import('./leider-bewerken.js');
const { calloutLeider, calloutVerticaal, leiderZijde } = await import('./callout-draaien.js');

const pagina = { width: 600, height: 800 };
const tekstvak = (extra = {}) => ({
  id: 'a1', type: 'textbox', page: 1, x: 200, y: 300, width: 150, height: 60, text: 'Hello',
  fontSize: 14, fillColor: '#ffffd0', strokeColor: '#000000', lineWidth: 2, leaders: [], ...extra,
});
const kopie = (o) => JSON.parse(JSON.stringify(o));

test('klikZijde: the half of the box that was clicked', () => {
  assert.equal(klikZijde(tekstvak(), 210, 320), 'left');
  assert.equal(klikZijde(tekstvak(), 340, 320), 'right');
});

test('a text box becomes a callout with the leader on the clicked side, outside the box', () => {
  const t = tekstvak();
  const voor = kopie(t);
  const r = voegLeiderToe(t, { x: 210, y: 320 }, pagina, 'n1');
  assert.equal(r.geconverteerd, true);
  assert.equal(t.type, 'callout');
  assert.ok(t.arrowX < t.x, 'tip left of the box');
  assert.ok(t.arrowX >= 0 && t.arrowY >= 0 && t.arrowX <= pagina.width, 'tip inside the page');
  assert.equal(t.armOriginX, t.x, 'leader leaves the left edge');
  for (const k of ['id', 'text', 'x', 'y', 'width', 'height', 'fontSize', 'fillColor', 'strokeColor', 'lineWidth']) {
    assert.deepEqual(t[k], voor[k], k);
  }
  const rechts = tekstvak();
  voegLeiderToe(rechts, { x: 340, y: 320 }, pagina, 'n2');
  assert.ok(rechts.arrowX > rechts.x + rechts.width);
  assert.equal(rechts.armOriginX, rechts.x + rechts.width);
});

test('the tip stays inside the page: it goes to the other side when there is no room', () => {
  const t = tekstvak({ x: 10 });
  const r = voegLeiderToe(t, { x: 20, y: 320 }, pagina, 'n1');
  assert.equal(r.zijde, 'right');
  assert.ok(t.arrowX > t.x + t.width);
});

test('a callout gets one more leader, a callout with several loses only the clicked one', () => {
  const t = tekstvak();
  voegLeiderToe(t, { x: 210, y: 320 }, pagina, 'n1');
  const r = voegLeiderToe(t, { x: 340, y: 320 }, pagina, 'n2');
  assert.equal(r.geconverteerd, false);
  assert.equal(t.type, 'callout');
  assert.equal(t.leaders.length, 1);
  assert.equal(leiderAantal(t), 2);
  const extra = t.leaders[0];
  const geraakt = leiderBijPunt(t, extra.tipX, extra.tipY, 6);
  assert.deepEqual(geraakt, { soort: 'extra', id: 'n2' });
  assert.deepEqual(leiderBijPunt(t, t.arrowX, t.arrowY, 6), { soort: 'hoofd' });
  assert.equal(leiderOmTeVerwijderen(t, 300, 50, 6), null, 'several leaders, none hit');
  assert.equal(verwijderLeider(t, geraakt).geconverteerd, false);
  assert.equal(t.type, 'callout');
  assert.equal(t.leaders.length, 0);
});

test('removing the main leader lets the next one take its place; the last one gives a text box back', () => {
  const t = tekstvak();
  voegLeiderToe(t, { x: 210, y: 320 }, pagina, 'n1');
  voegLeiderToe(t, { x: 340, y: 320 }, pagina, 'n2');
  const tip = t.leaders[0].tipX;
  verwijderLeider(t, { soort: 'hoofd' });
  assert.equal(t.type, 'callout');
  assert.equal(t.arrowX, tip);
  assert.equal(t.leaders.length, 0);
  assert.equal(t.armOriginX, t.x + t.width);
  const r = verwijderLeider(t, leiderOmTeVerwijderen(t, 0, 0, 0));
  assert.equal(r.geconverteerd, true);
  assert.equal(t.type, 'textbox');
  for (const k of ['arrowX', 'arrowY', 'kneeX', 'kneeY', 'armOriginX', 'armOriginY', 'leaderSide']) assert.equal(k in t, false, k);
  assert.deepEqual(t.leaders, []);
  assert.equal(t.text, 'Hello');
  assert.equal(t.lineWidth, 2);
});

test('a text box that has leaders stays a text box when one is added or removed', () => {
  const t = tekstvak({ leaders: [{ id: 'l1', kneeX: 400, kneeY: 330, tipX: 450, tipY: 330, endStyle: 'arrow' }] });
  voegLeiderToe(t, { x: 210, y: 320 }, pagina, 'n1');
  assert.equal(t.type, 'textbox');
  assert.equal(t.leaders.length, 2);
  verwijderLeider(t, { soort: 'extra', id: 'l1' });
  verwijderLeider(t, { soort: 'extra', id: 'n1' });
  assert.equal(t.type, 'textbox');
  assert.equal(t.leaders.length, 0);
});

test('a branch hanging on a removed leader hangs on the box again', () => {
  const t = tekstvak({
    leaders: [
      { id: 'l1', kneeX: 400, kneeY: 330, tipX: 450, tipY: 330 },
      { id: 'l2', anchorNode: 'leader_tip_l1', kneeX: 460, kneeY: 340, tipX: 500, tipY: 340 },
    ],
  });
  verwijderLeider(t, { soort: 'extra', id: 'l1' });
  assert.equal(t.leaders.length, 1);
  assert.equal('anchorNode' in t.leaders[0], false);
});

test('locked, read-only and rotated boxes are refused', () => {
  assert.equal(leiderWeigering(tekstvak({ locked: true }), 'toevoegen'), 'locked');
  assert.equal(leiderWeigering(tekstvak({ readOnly: true }), 'toevoegen'), 'readOnly');
  assert.equal(leiderWeigering(tekstvak({ rotation: 30 }), 'toevoegen'), 'rotated');
  assert.equal(leiderWeigering(tekstvak({ noWrap: true }), 'toevoegen'), 'noWrap');
  assert.equal(leiderWeigering(tekstvak(), 'toevoegen'), null);
  const t = tekstvak({ rotation: 30 });
  assert.equal(voegLeiderToe(t, { x: 210, y: 320 }, pagina, 'n1'), null);
  assert.equal(t.type, 'textbox');
  const c = tekstvak({ type: 'callout', rotation: 30, arrowX: 100, arrowY: 330, kneeX: 170, kneeY: 330, armOriginX: 200, armOriginY: 330 });
  assert.equal(leiderWeigering(c, 'verwijderen'), 'rotated');
  assert.equal(leiderWeigering({ ...c, leaders: [{ id: 'x' }] }, 'verwijderen'), null, 'no type change: allowed');
});

test('Leader side: the leader leaves the middle of the chosen side whatever the tip', () => {
  const c = { type: 'callout', x: 100, y: 100, width: 150, height: 50, arrowX: 20, arrowY: 125 };
  for (const [zijde, arm, vert] of [
    ['left', [100, 125], false], ['right', [250, 125], false], ['top', [175, 100], true], ['bottom', [175, 150], true],
  ]) {
    for (const tip of [[20, 125], [400, 300], [175, 10], [175, 400], [175, 125]]) {
      const l = calloutLeider({ ...c, arrowX: tip[0], arrowY: tip[1], leaderSide: zijde }, false);
      assert.deepEqual([l.armOriginX, l.armOriginY], arm, `${zijde} tip ${tip}`);
      assert.equal(l.vertical, vert);
      // The knee lies outward of the arm.
      if (zijde === 'left') assert.ok(l.kneeX < 100);
      if (zijde === 'right') assert.ok(l.kneeX > 250);
      if (zijde === 'top') assert.ok(l.kneeY < 100);
      if (zijde === 'bottom') assert.ok(l.kneeY > 150);
    }
  }
});

test('Leader side: Automatic and no value are today\'s behaviour', () => {
  const c = { type: 'callout', x: 100, y: 100, width: 150, height: 50, arrowX: 175, arrowY: 300 };
  const a = calloutLeider(c);
  assert.deepEqual(calloutLeider({ ...c, leaderSide: 'auto' }), a);
  assert.deepEqual(calloutLeider({ ...c, leaderSide: 'sideways' }), a);
  assert.equal(leiderZijde({ leaderSide: 'x' }), 'auto');
  assert.deepEqual([a.armOriginX, a.armOriginY], [175, 150]);
});

test('zetLeiderZijde puts the leader on the side; moving the tip keeps the side', () => {
  const c = { type: 'callout', x: 100, y: 100, width: 150, height: 50, arrowX: 20, arrowY: 125 };
  zetLeiderZijde(c, 'bottom');
  assert.equal(c.leaderSide, 'bottom');
  assert.equal(calloutVerticaal(c), true);
  assert.deepEqual([c.armOriginX, c.armOriginY], [175, 150]);
  c.arrowX = 10; c.arrowY = 120;
  zetLeiderZijde(c, 'bottom');
  assert.deepEqual([c.armOriginX, c.armOriginY], [175, 150]);
  zetLeiderZijde(c, 'auto');
  assert.equal('leaderSide' in c, false);
  assert.deepEqual([c.armOriginX, c.armOriginY], [100, 125]);
});
