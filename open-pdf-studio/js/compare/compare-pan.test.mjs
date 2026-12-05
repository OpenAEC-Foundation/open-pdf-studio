// Panning a pane of the compare view by dragging, with any pan button (#1361).
import test from 'node:test';
import assert from 'node:assert/strict';
import { comparePaneAt, onPaneScrollbar, startComparePan, comparePanActive } from './compare-pan.js';

function venster() {
  const luisteraars = new Map();
  return {
    addEventListener(soort, f) { if (!luisteraars.has(soort)) luisteraars.set(soort, new Set()); luisteraars.get(soort).add(f); },
    removeEventListener(soort, f) { luisteraars.get(soort)?.delete(f); },
    stuur(soort, e = {}) { for (const f of [...(luisteraars.get(soort) || [])]) f(e); },
    aantal() { let n = 0; for (const s of luisteraars.values()) n += s.size; return n; },
  };
}

// A pane of 400 x 300 at (50, 20) with a scrollbar of 16 px on both sides.
function paneel() {
  const log = [];
  return {
    log,
    scrollLeft: 200, scrollTop: 100, clientWidth: 384, clientHeight: 284,
    style: { cursor: '' },
    getBoundingClientRect: () => ({ left: 50, top: 20, width: 400, height: 300 }),
    setPointerCapture: (id) => log.push(['capture', id]),
    releasePointerCapture: (id) => log.push(['release', id]),
  };
}
const druk = (x, y) => ({ clientX: x, clientY: y, pointerId: 3, preventDefault() { this.voorkomen = true; } });

test('a drag moves the scroll position against the pointer and ends on release', () => {
  const win = venster();
  const p = paneel();
  const e = druk(100, 100);
  assert.equal(startComparePan(e, p, { win }), true);
  assert.equal(e.voorkomen, true);
  assert.equal(comparePanActive(), true);
  assert.deepEqual(p.log, [['capture', 3]]);
  win.stuur('pointermove', { clientX: 130, clientY: 90, buttons: 1 });
  assert.deepEqual([p.scrollLeft, p.scrollTop], [170, 110]);
  win.stuur('pointermove', { clientX: 120, clientY: 95, buttons: 1 });
  assert.deepEqual([p.scrollLeft, p.scrollTop], [180, 105]);
  win.stuur('pointerup', { button: 0 });
  assert.equal(comparePanActive(), false);
  assert.equal(win.aantal(), 0, 'no listeners left behind');
  assert.deepEqual(p.log.at(-1), ['release', 3]);
  win.stuur('pointermove', { clientX: 300, clientY: 300, buttons: 1 });
  assert.deepEqual([p.scrollLeft, p.scrollTop], [180, 105], 'nothing moves after the release');
});

test('the pane shows the drag only once the pointer moves, and gets its cursor back', () => {
  const win = venster();
  const p = paneel();
  p.style.cursor = 'crosshair';
  startComparePan(druk(100, 100), p, { win });
  assert.equal(p.style.cursor, 'crosshair', 'a click without a move changes nothing');
  win.stuur('pointermove', { clientX: 104, clientY: 100, buttons: 4 });
  assert.equal(p.style.cursor, 'grabbing');
  win.stuur('pointerup', {});
  assert.equal(p.style.cursor, 'crosshair');
});

test('the right button holds a drag only when it is the pan button', () => {
  const win = venster();
  const p = paneel();
  startComparePan(druk(100, 100), p, { win, right: true });
  win.stuur('pointermove', { clientX: 60, clientY: 100, buttons: 2 });
  assert.equal(p.scrollLeft, 240, 'a right-button drag pans');
  win.stuur('pointerup', { button: 2 });

  const q = paneel();
  startComparePan(druk(100, 100), q, { win });
  win.stuur('pointermove', { clientX: 60, clientY: 100, buttons: 2 });
  assert.equal(q.scrollLeft, 200, 'without the choice the right button is no pan button');
  assert.equal(comparePanActive(), false, 'and the drag has ended: its release was missed');
});

test('a missed release, a cancelled pointer and a window that loses focus end the drag', () => {
  for (const einde of [
    (win) => win.stuur('pointermove', { clientX: 150, clientY: 150, buttons: 0 }),
    (win) => win.stuur('pointercancel', {}),
    (win) => win.stuur('blur', {}),
  ]) {
    const win = venster();
    const p = paneel();
    startComparePan(druk(100, 100), p, { win, right: true });
    einde(win);
    assert.equal(comparePanActive(), false);
    assert.equal(win.aantal(), 0);
    assert.deepEqual([p.scrollLeft, p.scrollTop], [200, 100]);
  }
});

test('a move without button information keeps the drag going', () => {
  const win = venster();
  const p = paneel();
  startComparePan(druk(100, 100), p, { win });
  win.stuur('pointermove', { clientX: 90, clientY: 100 });
  assert.equal(p.scrollLeft, 210);
  win.stuur('pointerup', {});
});

test('a new drag ends the one that was running', () => {
  const win = venster();
  const a = paneel();
  const b = paneel();
  startComparePan(druk(100, 100), a, { win });
  startComparePan(druk(100, 100), b, { win });
  win.stuur('pointermove', { clientX: 110, clientY: 100, buttons: 1 });
  assert.equal(a.scrollLeft, 200);
  assert.equal(b.scrollLeft, 190);
  win.stuur('pointerup', {});
  assert.equal(win.aantal(), 0);
});

test('a press on the scrollbar is left to the scrollbar', () => {
  const win = venster();
  const p = paneel();
  assert.equal(onPaneScrollbar(p, 100, 100), false);
  assert.equal(onPaneScrollbar(p, 50 + 390, 100), true, 'vertical scrollbar');
  assert.equal(onPaneScrollbar(p, 100, 20 + 290), true, 'horizontal scrollbar');
  assert.equal(startComparePan(druk(50 + 390, 100), p, { win }), false);
  assert.equal(startComparePan(druk(100, 100), null, { win }), false);
  assert.equal(comparePanActive(), false);
  assert.equal(win.aantal(), 0);
});

test('the pane under a press: a side pane first, else the single scroll body', () => {
  const p = paneel();
  const body = paneel();
  const inPane = { closest: (sel) => (sel === '.compare-pane' ? p : sel === '.compare-body' ? body : null) };
  const inBody = { closest: (sel) => (sel === '.compare-body' ? body : null) };
  const elders = { closest: () => null };
  assert.equal(comparePaneAt(inPane, 100, 100), p);
  assert.equal(comparePaneAt(inBody, 100, 100), body);
  assert.equal(comparePaneAt(elders, 100, 100), null, 'toolbar and change list');
  assert.equal(comparePaneAt(inPane, 50 + 395, 100), null, 'on the scrollbar');
  assert.equal(comparePaneAt(null, 100, 100), null);
  assert.equal(comparePaneAt({}, 100, 100), null);
});
