import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { wheelZoomDelta } from './wheel-zoom.js';
import { wielZoomtBij } from '../ui/setup/wiel-beleid.js';

// The wheel rule of the app (#1313, #1338), with an A4 portrait page: a text document.
const WIEL = { wielZoomtBij, volgCtrlToets() {}, paginaMaat: () => ({ breedte: 595, hoogte: 842 }) };

const source = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('reverse zoom is opt-in and preserves the size of fine and notch deltas', () => {
  for (const delta of [-100, -2, 2, 100]) {
    for (const pref of [undefined, {}, { reverseWheelZoom: false }, { reverseWheelZoom: 'true' }]) {
      assert.equal(wheelZoomDelta(delta, pref), delta);
    }
    assert.equal(wheelZoomDelta(delta, { reverseWheelZoom: true }), -delta);
  }
  for (const delta of [0, undefined, NaN, Infinity]) {
    assert.ok(wheelZoomDelta(delta, { reverseWheelZoom: true }) === 0);
  }
});

function nativeWheel(lineEnding) {
  let wheel;
  const steps = [], toolDeltas = [];
  const preferences = { reverseWheelZoom: false, wheelZoomWithoutCtrl: false };
  const canvas = { getBoundingClientRect: () => ({ left: 20, top: 30 }) };
  const context = {
    ...WIEL, wheelZoomDelta, state: { preferences }, getActiveDocument: () => ({ pdfDoc: {}, filePath: 'test.pdf', currentPage: 1 }),
    document: { querySelector: () => ({ addEventListener: (_, f) => { wheel = f; } }), getElementById: () => canvas },
    viewport: { active: true }, zoomStepAtPoint: (...args) => steps.push(args), stopPanMomentum() {},
    maakWielHerkenning: () => ({}), maakElementVerschuiver: () => ({}),
    maakWielScroller: () => ({ stop() {} }), vloeiendScrollenAan: () => false,
    setTimeout: () => 1, clearTimeout() {},
    getTool: () => ({ onWheel: (_, e) => { toolDeltas.push(e.deltaY); e.preventDefault(); } }),
  };
  const navigationSource = source('../ui/setup/navigation-events.js').replace(/\r?\n/g, lineEnding);
  vm.runInNewContext(navigationSource.replace(/^import .*;\r?\n/gm, '').replace(/export /g, '') + '\nsetupWheelZoom();', context);
  return { preferences, steps, toolDeltas, wheel: (deltaY, extra = {}) => wheel({
    deltaY, clientX: 70, clientY: 90, ctrlKey: true, preventDefault() { this.defaultPrevented = true; }, ...extra,
  }) };
}

for (const lineEnding of ['\n', '\r\n']) for (const reverse of [false, true]) {
  test(`native viewport applies current preference ${reverse} with ${lineEnding === '\n' ? 'LF' : 'CRLF'}, keeping anchor and pinch threshold`, async () => {
    const h = nativeWheel(lineEnding); h.preferences.reverseWheelZoom = reverse;
    await h.wheel(-100); await h.wheel(100);
    assert.deepEqual(h.steps, [[50, 60, reverse ? -1 : 1], [50, 60, reverse ? 1 : -1]]);
    h.steps.length = 0;
    for (let i = 0; i < 4; i++) await h.wheel(-10);
    assert.equal(h.steps.length, 0);
    await h.wheel(-10);
    assert.deepEqual(h.steps, [[50, 60, reverse ? -1 : 1]]);
    h.steps.length = 0;
    await h.wheel(0); assert.equal(h.steps.length, 0);
    await h.wheel(-100, { ctrlKey: false });
    assert.deepEqual(h.toolDeltas, [-100]); assert.equal(h.steps.length, 0);
    h.preferences.wheelZoomWithoutCtrl = true;
    await h.wheel(100, { ctrlKey: false });
    assert.deepEqual(h.steps, [[50, 60, reverse ? 1 : -1]]);
    h.preferences.reverseWheelZoom = !reverse;
    // Cmd (or Ctrl) turns the wheel round: with zooming on, it scrolls (#1338).
    await h.wheel(100, { ctrlKey: false, metaKey: true });
    assert.equal(h.steps.length, 1, 'Cmd+wheel scrolls when the wheel zooms');
    assert.deepEqual(h.toolDeltas, [-100, 100]);
  });
}

// Execute the real auxiliary-view handlers with their view dependencies supplied.
// This catches a missed consumer even when the shared delta helper is correct.
for (const reverse of [false, true]) {
  test(`compare and organizer wheel handlers obey reverse=${reverse}; ordinary scroll stays native`, () => {
    const preferences = { reverseWheelZoom: reverse }, factors = [], indexes = [];
    const event = deltaY => ({ deltaY, ctrlKey: true, preventDefault() {}, stopPropagation() {} });
    const compare = source('../solid/components/compare/CompareView.jsx');
    const block = compare.slice(compare.indexOf('  const handleWheel ='), compare.indexOf('  // +/− buttons'));
    const wheel = vm.runInNewContext(block + '\nhandleWheel;', {
      ...WIEL, getActiveDocument: () => ({ currentPage: 1 }), state: { preferences }, wheelZoomDelta, activePane: () => 'pane',
      zoomAnchored: (_, x, y, factor) => factors.push(factor), tryWheelPageNav: () => false,
    });
    wheel(event(-100)); wheel(event(100)); wheel(event(0)); wheel({ ...event(100), ctrlKey: false });
    assert.deepEqual(factors, reverse ? [1 / 1.1, 1.1] : [1.1, 1 / 1.1]);
    const organizer = source('../solid/components/dialogs/PageOrganizerDialog.jsx');
    const orgBlock = organizer.slice(organizer.indexOf('  const handleWheel ='), organizer.indexOf('  // ── Pending operations'));
    const orgWheel = vm.runInNewContext(orgBlock + '\nhandleWheel;', {
      state: { preferences }, wheelZoomDelta, zoom: () => 2, zoomStep: (i, step) => i + step,
      setZoomKeepingFocus: i => indexes.push(i),
    });
    orgWheel(event(-100)); orgWheel(event(100)); orgWheel(event(0)); orgWheel({ ...event(100), ctrlKey: false });
    assert.deepEqual(indexes, reverse ? [1, 3] : [3, 1]);
  });

  test(`synchronized split wheel obeys reverse=${reverse} without reversing scroll`, () => {
    const src = source('../pdf/split-view/split-view.js');
    const start = src.indexOf('function opWiel('), end = src.indexOf('function stuurNaarLive(');
    assert.ok(start >= 0 && end > start);
    const calls = [];
    const wheel = vm.runInNewContext(src.slice(start, end) + '\nopWiel;', {
      ...WIEL, state: { preferences: { reverseWheelZoom: reverse } }, wheelZoomDelta,
      getActiveDocument: () => ({ pdfDoc: {}, currentPage: 1 }), splitStaatVan: () => ({ sync: true }), _zichtbaar: true,
      byId: () => ({ clientWidth: 800, clientHeight: 600 }),
      wielDelta: e => ({ dx: 0, dy: e.deltaY, stap: true }), stuurNaarLive: (_, args) => calls.push(args),
    });
    for (const [deltaY, ctrlKey] of [[-100, true], [100, true], [0, true], [100, false]]) {
      wheel({ deltaY, ctrlKey, preventDefault() {}, stopPropagation() {} });
    }
    assert.deepEqual(calls.map(c => c.richting).slice(0, 2), reverse ? [-1, 1] : [1, -1]);
    assert.equal(calls.length, 3); assert.equal(calls[2].zoomen, false); assert.equal(calls[2].dy, 100);
  });
}

test('watermark preview reverses only wheel zoom and ignores a horizontal-only event', () => {
  const src = source('../solid/components/dialogs/WatermarkPreview.jsx');
  const body = src.slice(src.indexOf('onWheel={e=>{') + 'onWheel={e=>{'.length, src.indexOf('\n    }}>'));
  for (const reverse of [false, true]) {
    const results = [];
    const wheel = vm.runInNewContext('(e) => {' + body + '\n}', {
      state: { preferences: { reverseWheelZoom: reverse } }, wheelZoomDelta,
      setZoom: update => results.push(update(1)),
    });
    for (const [deltaY, ctrlKey] of [[-100, true], [100, true], [0, true], [100, false]]) {
      wheel({ deltaY, ctrlKey, preventDefault() {}, stopPropagation() {} });
    }
    assert.deepEqual(results, reverse ? [.9, 1.1] : [1.1, .9]);
  }
});

for (const gesture of [
  { name: 'Ctrl+wheel', ctrlKey: true },
  { name: 'Meta+wheel', ctrlKey: false, metaKey: true },
  { name: 'preference wheel', ctrlKey: false, preference: true },
  { name: 'ordinary wheel', ctrlKey: false },
  { name: 'Shift+wheel', ctrlKey: false, shiftKey: true, preference: true },
]) {
  test(`compare ${gesture.name} never reaches main zoom or tools`, async () => {
    const h = nativeWheel('\n');
    h.preferences.wheelZoomWithoutCtrl = !!gesture.preference;
    let prevented = false;
    await h.wheel(-100, { ...gesture,
      target: { closest: selector => selector === '.compare-view' ? {} : null },
      preventDefault() { prevented = true; },
    });
    assert.deepEqual(h.steps, [], 'hidden main document must not zoom');
    assert.deepEqual(h.toolDeltas, [], 'hidden main tool must not receive compare wheel');
    assert.equal(prevented, false, 'compare view owns prevention and native scrolling');
    // Leaving compare must immediately restore ordinary main-view zoom: the
    // zooming wheel of the preference (Ctrl turns it round, #1338).
    await h.wheel(-100, { target: { closest: () => null }, ctrlKey: !gesture.preference });
    assert.equal(h.steps.length, 1);
  });
}
