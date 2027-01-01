import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { wheelZoomDelta, wheelZoomFactor, wheelZoomStep, WHEEL_ZOOM_STEPS } from './wheel-zoom.js';
import { wielZoomtBij } from '../ui/setup/wiel-beleid.js';

// The wheel rule of the app (#1313, #1338), with an A4 portrait page: a text document.
const WIEL = { wielZoomtBij, volgCtrlToets() {}, paginaMaat: () => ({ breedte: 595, hoogte: 842 }),
  // No drag is going on (#1594).
  gebaarBezig: () => false, herhaalLaatsteBeweging() {} };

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
  const steps = [], toolDeltas = [], factors = [];
  const preferences = { reverseWheelZoom: false, wheelZoomWithoutCtrl: false };
  const canvas = { getBoundingClientRect: () => ({ left: 20, top: 30 }) };
  const context = {
    ...WIEL, wheelZoomDelta, wheelZoomFactor, wheelZoomStep, state: { preferences }, getActiveDocument: () => ({ pdfDoc: {}, filePath: 'test.pdf', currentPage: 1 }),
    document: { querySelector: () => ({ addEventListener: (_, f) => { wheel = f; } }), getElementById: () => canvas },
    zoomAtPoint: (...args) => factors.push(args),
    viewport: { active: true }, zoomStepAtPoint: (...args) => steps.push(args), stopPanMomentum() {},
    maakWielHerkenning: () => ({}), maakElementVerschuiver: () => ({}),
    maakWielScroller: () => ({ stop() {} }), vloeiendScrollenAan: () => false,
    setTimeout: () => 1, clearTimeout() {},
    getTool: () => ({ onWheel: (_, e) => { toolDeltas.push(e.deltaY); e.preventDefault(); } }),
  };
  const navigationSource = source('../ui/setup/navigation-events.js').replace(/\r?\n/g, lineEnding);
  vm.runInNewContext(navigationSource.replace(/^import .*;\r?\n/gm, '').replace(/export /g, '') + '\nsetupWheelZoom();', context);
  return { preferences, steps, toolDeltas, factors, wheel: (deltaY, extra = {}) => wheel({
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
      ...WIEL, getActiveDocument: () => ({ currentPage: 1 }), state: { preferences }, wheelZoomDelta, wheelZoomFactor, activePane: () => 'pane',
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
      ...WIEL, state: { preferences: { reverseWheelZoom: reverse } }, wheelZoomDelta, wheelZoomFactor,
      getActiveDocument: () => ({ pdfDoc: {}, currentPage: 1 }), splitStaatVan: () => ({ sync: true }), _zichtbaar: true,
      wielDelta: e => ({ dx: 0, dy: e.deltaY, stap: true }), stuurNaarLive: (_, args) => calls.push(args),
    });
    for (const [deltaY, ctrlKey] of [[-100, true], [100, true], [0, true], [100, false]]) {
      wheel({ deltaY, ctrlKey, currentTarget: { clientWidth: 800, clientHeight: 600 }, preventDefault() {}, stopPropagation() {} });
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
      state: { preferences: { reverseWheelZoom: reverse } }, wheelZoomDelta, wheelZoomFactor,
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

for (const reverse of [false, true]) test(`custom native wheel uses a reversible 5% step, reverse=${reverse}`, async () => {
  const h = nativeWheel('\n');
  h.preferences.wheelZoomStep = 5;
  h.preferences.reverseWheelZoom = reverse;
  await h.wheel(-100); await h.wheel(120);
  assert.deepEqual(h.steps, [], 'custom steps must not snap to preset levels');
  assert.deepEqual(h.factors, [[50, 60, reverse ? 1 / 1.05 : 1.05], [50, 60, reverse ? 1.05 : 1 / 1.05]]);
  h.factors.length = 0;
  for (let i = 0; i < 4; i++) await h.wheel(-10);
  assert.equal(h.factors.length, 0, 'fine deltas accumulate');
  await h.wheel(-10);
  assert.equal(h.factors.length, 1);
  await h.wheel(0);
  await h.wheel(-100, { ctrlKey: false });
  assert.equal(h.factors.length, 1, 'zero and ordinary scroll never zoom');
  assert.deepEqual(h.toolDeltas, [-100]);
});

test('all supported wheel steps are relative, reversible and independent of zoom calibration', () => {
  for (const step of WHEEL_ZOOM_STEPS.filter(Boolean)) {
    const preferences = { wheelZoomStep: step };
    assert.equal(wheelZoomStep(preferences), step);
    const up = wheelZoomFactor(1, preferences), down = wheelZoomFactor(-1, preferences);
    assert.equal(up, 1 + step / 100);
    for (const current of [0.0625, 1, 1.527777, 4, 24]) {
      assert.ok(Math.abs(current * up * down - current) < 1e-12);
    }
  }
  for (const wheelZoomStep of [undefined, null, 0, '5', true, -1, 3, 100, NaN, Infinity, {}, []]) {
    assert.equal(wheelZoomFactor(1, { wheelZoomStep }), null, 'invalid stored values use the existing behavior');
  }
});

test('custom compare and watermark steps honor both directions and retain their view limits', () => {
  const preferences = { wheelZoomStep: 2 }, factors = [];
  const compare = source('../solid/components/compare/CompareView.jsx');
  const block = compare.slice(compare.indexOf('  const handleWheel ='), compare.indexOf('  // +/− buttons'));
  const wheel = vm.runInNewContext(block + '\nhandleWheel;', {
    ...WIEL, getActiveDocument: () => ({ currentPage: 1 }), state: { preferences }, wheelZoomDelta, wheelZoomFactor,
    activePane: () => 'pane', zoomAnchored: (_, x, y, factor) => factors.push(factor), tryWheelPageNav: () => false,
  });
  for (const deltaY of [-100, 100]) wheel({ deltaY, ctrlKey: true, preventDefault() {} });
  assert.deepEqual(factors, [1.02, 1 / 1.02]);
  const src = source('../solid/components/dialogs/WatermarkPreview.jsx');
  const body = src.slice(src.indexOf('onWheel={e=>{') + 'onWheel={e=>{'.length, src.indexOf('\n    }}>'));
  let zoom = 1;
  const watermarkWheel = vm.runInNewContext('(e) => {' + body + '\n}', {
    state: { preferences }, wheelZoomDelta, wheelZoomFactor, setZoom: update => { zoom = update(zoom); },
  });
  const event = deltaY => ({ deltaY, ctrlKey: true, preventDefault() {}, stopPropagation() {} });
  watermarkWheel(event(-100)); assert.equal(zoom, 1.02);
  watermarkWheel(event(100)); assert.equal(zoom, 1);
  zoom = 4; watermarkWheel(event(-100)); assert.equal(zoom, 4);
  zoom = .5; watermarkWheel(event(100)); assert.equal(zoom, .5);
});

for (const native of [false, true]) test(`custom split wheel updates the independent ${native ? 'viewport' : 'layout'} around the cursor`, () => {
  const src = source('../pdf/split-view/split-view.js');
  const block = src.slice(src.indexOf('function opWiel('), src.indexOf('function stuurNaarLive('));
  let stand = native ? { vp: { zoom: 2 }, scale: 2 } : { scale: 2 };
  const calls = [];
  const wheel = vm.runInNewContext(block + '\nopWiel;', {
    ...WIEL, state: { preferences: { wheelZoomStep: 5 } }, wheelZoomDelta, wheelZoomFactor,
    getActiveDocument: () => ({ pdfDoc: {}, currentPage: 1 }), splitStaatVan: () => ({ sync: false }), _zichtbaar: true,
    wielDelta: e => ({ dx: 0, dy: e.deltaY, stap: true }), anderDocument: () => ({}), bijgewerkteStand: () => stand,
    bewaarStaat: (_, st) => { stand = st.stand; }, planTekenen() {},
    S: {
      zoomViewportRond: (vp, factor, x, y) => { calls.push([factor, x, y]); return { zoom: vp.zoom * factor }; },
      zoomLayoutStand: (s, factor, x, y) => { calls.push([factor, x, y]); return { scale: s.scale * factor }; },
    },
  });
  const currentTarget = { clientWidth: 800, clientHeight: 600, getBoundingClientRect: () => ({ left: 10, top: 20 }) };
  const event = deltaY => ({ deltaY, currentTarget, ctrlKey: true, clientX: 70, clientY: 90, preventDefault() {}, stopPropagation() {} });
  wheel(event(-100)); assert.equal(stand.scale, 2.1);
  wheel(event(100)); assert.ok(Math.abs(stand.scale - 2) < 1e-12);
  assert.deepEqual(calls.map(c => c.slice(1)), [[60, 70], [60, 70]]);
  stand = native ? { vp: { zoom: 64 }, scale: 64 } : { scale: 24 };
  wheel(event(-100)); assert.equal(stand.scale, native ? 64 : 24);
});

test('wheel zoom affects only the nested pane under the pointer', () => {
  const src = source('../pdf/split-view/split-view.js');
  const block = src.slice(src.indexOf('function opWiel('), src.indexOf('function stuurNaarLive('));
  const vakken = [1, 2, 3].map(id => ({ id, stand: { scale: id } }));
  const wheel = vm.runInNewContext(block + '\nopWiel;', {
    ...WIEL, state: { preferences: { wheelZoomStep: 5 } }, wheelZoomDelta, wheelZoomFactor,
    getActiveDocument: () => ({ pdfDoc: {}, currentPage: 1 }), splitStaatVan: () => ({ sync: false, vakken }),
    _zichtbaar: true, wielDelta: e => ({ dx: 0, dy: e.deltaY, stap: true }), documentById: id => ({ id }),
    bijgewerkteStand: (doc, stand) => { assert.equal(doc.id, 3); return stand; }, planTekenen() {},
    S: { zoomLayoutStand: (s, factor, x, y) => {
      assert.deepEqual([x, y], [15, 25]);
      return { scale: s.scale * factor };
    } },
  });
  const currentTarget = { dataset: { leaf: '2' }, clientWidth: 400, clientHeight: 300,
    getBoundingClientRect: () => ({ left: 410, top: 320 }) };
  wheel({ currentTarget, deltaY: -100, ctrlKey: true, clientX: 425, clientY: 345, preventDefault() {}, stopPropagation() {} });
  assert.deepEqual(vakken.map(v => v.stand.scale), [1, 2, 3 * 1.05]);
});

for (const native of [false, true]) test(`custom synchronized split forwards a 5% step to the live ${native ? 'viewport' : 'continuous view'}`, () => {
  const src = source('../pdf/split-view/split-view.js');
  const block = src.slice(src.indexOf('function stuurNaarLive('), src.indexOf('// ── Scheidingslijn'));
  const calls = [];
  const forward = vm.runInNewContext(block + '\nstuurNaarLive;', {
    state: { preferences: { wheelZoomStep: 5 } }, wheelZoomFactor,
    byId: () => ({ clientWidth: 800, clientHeight: 600 }), liveViewportToont: () => native,
    viewportCanvasMaat: () => ({ cssW: 800, cssH: 600 }),
    zoomAtPoint: (x, y, factor) => calls.push([factor, x, y]),
    continuousZoomBy: (factor, y, x) => calls.push([factor, x, y]),
  });
  forward({ viewMode: 'continuous', scale: 2 }, { zoomen: true, richting: 1 });
  assert.deepEqual(calls, [[1.05, 400, 300]]);
});

test('native percentage zoom keeps the strict cursor anchor and existing scale bounds', () => {
  const src = source('../pdf/pdf-viewport.js');
  const block = src.slice(src.indexOf('export function zoomAtPoint('), src.indexOf('// Set the zoom level absolutely'));
  const viewport = { zoom: 2 }, anchors = [];
  const zoom = vm.runInNewContext(block.replace('export ', '') + '\nzoomAtPoint;', {
    viewport, ZOOM_MIN: .0625, ZOOM_MAX: 64,
    _anchorAt: (...args) => { anchors.push(args); viewport.zoom = args[3]; },
  });
  zoom(70, 90, wheelZoomFactor(1, { wheelZoomStep: 5 }));
  assert.deepEqual(anchors, [[70, 90, 2, 2.1, true]]);
  viewport.zoom = 63; zoom(70, 90, 1.5); assert.equal(viewport.zoom, 64);
  viewport.zoom = .07; zoom(70, 90, 1 / 1.5); assert.equal(viewport.zoom, .0625);
});

test('changing the continuous wheel step clears a partial default step; fine deltas and bursts retain the custom size', async () => {
  const preferences = { wheelZoomStep: 0 };
  const doc = { pdfDoc: {}, filePath: 'wheel.pdf', currentPage: 1, viewMode: 'continuous', scale: 2 };
  let handler, frame;
  const factors = [];
  const context = {
    ...WIEL, state: { preferences }, getActiveDocument: () => doc, wheelZoomDelta, wheelZoomFactor, wheelZoomStep,
    viewport: { active: false }, stopPanMomentum() {}, nextScaleStep: scale => scale * 1.25,
    document: { querySelector: () => ({ addEventListener: (_, f) => { handler = f; } }),
      getElementById: () => ({ getBoundingClientRect: () => ({ left: 20, top: 30 }) }) },
    maakWielHerkenning: () => ({}), maakElementVerschuiver: () => ({}),
    maakWielScroller: () => ({ stop() {} }), vloeiendScrollenAan: () => false,
    setTimeout: () => 1, clearTimeout() {}, requestAnimationFrame: f => { frame = f; return 1; },
    loadRenderer: async () => ({ continuousZoomBy: (factor, y, x) => { factors.push([factor, y, x]); doc.scale *= factor; } }),
  };
  const src = source('../ui/setup/navigation-events.js').replace(/^import .*;\r?\n/gm, '').replace(/export /g, '')
    .replaceAll("await import('../../pdf/renderer.js')", 'await loadRenderer()');
  vm.runInNewContext(src + '\nsetupWheelZoom();', context);
  const wheel = async deltaY => handler({ deltaY, ctrlKey: true, clientX: 70, clientY: 90, preventDefault() {} });
  const flush = async () => { const f = frame; frame = null; await f?.(); };
  await wheel(-100); await flush(); // leaves 40 of the default 60-pixel step
  assert.equal(factors.length, 1);
  preferences.wheelZoomStep = 5;
  await wheel(100); await flush();
  assert.equal(factors.length, 2, 'the first custom notch is not swallowed by the old accumulator');
  assert.deepEqual(factors[1], [1 / 1.05, 60, 50]);
  for (let i = 0; i < 4; i++) { await wheel(-10); await flush(); }
  assert.equal(factors.length, 2);
  await wheel(-10); await flush();
  assert.ok(Math.abs(factors[2][0] - 1.05) < 1e-12);
  await wheel(-100); await wheel(-120); await flush();
  assert.ok(Math.abs(factors[3][0] - 1.05 ** 2) < 1e-12);
});
