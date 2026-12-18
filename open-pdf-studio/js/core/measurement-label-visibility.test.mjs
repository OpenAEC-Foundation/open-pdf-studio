// #1506: zichtbaarheid als standaard en bij multiselectie.
import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';

register('./app-test-hooks.mjs', import.meta.url);
// De echte preferences.js in plaats van de stub van app-test-hooks.
register(`data:text/javascript,${encodeURIComponent(`
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
// Exercise the asynchronous Properties import even when the module is cached.
export async function resolve(specifier, context, nextResolve) {
  if (specifier.endsWith('/core/preferences.js') && context.parentURL?.endsWith('/propertiesStore.js')) {
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  return nextResolve(specifier, context);
}
export async function load(url, context, nextLoad) {
  if (url.startsWith('file:') && url.endsWith('/js/core/preferences.js')) {
    return { format: 'module', shortCircuit: true, source: readFileSync(fileURLToPath(url), 'utf8') };
  }
  return nextLoad(url, context);
}`)}`);
const { installeerBrowserStubs } = await import('./app-test-hooks.mjs');
installeerBrowserStubs();
globalThis.window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

const { state, getActiveDocument } = await import('./state.ts');
const meas = await import('../annotations/measurement.js');
const { applyDefaultStyle, setAsDefaultStyle } = await import('./preferences.js');


const { storeShowMultiSelection, annotProps, sectionVis, updateAnnotProp } = await import('../solid/stores/propertiesStore.js');
const { createMeasureAreaAnnotation, createMeasurePerimeterAnnotation, buildAnnotationProps } = await import('../tools/annotation-creators.js');
const types = ['measureDistance', 'measurePerimeter', 'measureArea'];
const points = [{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 200 }];
function open(annotations = []) {
  state.documents = [{ id: 'visibility', pdfDoc: { numPages: 1 }, currentPage: 1, scale: 1,
    annotations, selectedAnnotations: annotations, selectedAnnotation: null,
    measureScale: { pixelsPerUnit: 1, unit: 'mm' }, undoStack: [], redoStack: [],
    pageRotations: {}, textEdits: [], watermarks: [], bookmarks: [], savedUndoStackLength: 0 }];
  state.activeDocumentIndex = 0;
}
for (const type of types) {
  test(`${type}: default style preserves hidden measurement values`, () => {
    open();
    setAsDefaultStyle({ type, measureShowLabel: false });
    const ann = { type, measureText: '200 mm', measureValue: 200 };
    applyDefaultStyle(ann);
    assert.equal(ann.measureShowLabel, false);
    assert.equal(ann.measureText, '200 mm');
    const created = type === 'measureArea' ? createMeasureAreaAnnotation(points)
      : type === 'measurePerimeter' ? createMeasurePerimeterAnnotation(points)
        : buildAnnotationProps('measureDistance', 100, 100, 300, 100, {});
    assert.equal(created.measureShowLabel, false);
    assert.ok(created.measureValue > 0);
    assert.ok(created.measureText);
    setAsDefaultStyle({ type, measureShowLabel: true });
    applyDefaultStyle(ann);
    assert.equal(ann.measureShowLabel, true);
  });
}
test('mixed measurement selection exposes shared visibility without losing quantities', () => {
  const anns = types.map((type, i) => ({ id: `m${i}`, type, page: 1, points,
    measureText: '200 mm', measureValue: 200, measureShowLabel: i !== 0 }));
  open(anns);
  storeShowMultiSelection(getActiveDocument().selectedAnnotations);
  assert.equal(sectionVis.measurement, true);
  assert.equal(annotProps.measureShowLabel, 'mixed');
  updateAnnotProp('measureShowLabel', false);
  assert.ok(getActiveDocument().annotations.every(a => a.measureShowLabel === false));
  storeShowMultiSelection(getActiveDocument().selectedAnnotations);
  assert.equal(annotProps.measureShowLabel, false);
  updateAnnotProp('measureShowLabel', true);
  assert.ok(getActiveDocument().annotations.every(a => a.measureShowLabel === true));
  assert.ok(getActiveDocument().annotations.every(a => a.measureText === '200 mm' && a.measureValue === 200));
  storeShowMultiSelection([...getActiveDocument().selectedAnnotations, { type: 'box' }]);
  assert.equal(sectionVis.measurement, false, 'not offered for unrelated annotations');
});

test('three-click distance tool follows hidden default without erasing measured data', async () => {
  const { measureDistanceTool } = await import('../tools/tools/measurement-tool.js');
  const { createAnnotation } = await import('../annotations/factory.js');
  open();
  state.dimPoints = [];
  state.preferences.measureDistShowLabel = false;
  const ctxAt = (x, y) => ({ x, y, state, scale: 1,
    snap: () => ({ snapped: false }), calculateDistance: meas.calculateDistance,
    createAnnotation, recordAdd() {}, redraw() {},
  });
  const event = { button: 0, shiftKey: false, ctrlKey: false };
  for (const [x, y] of [[100, 100], [300, 100], [300, 140]]) {
    measureDistanceTool.onPointerDown(ctxAt(x, y), event);
  }
  const [ann] = getActiveDocument().annotations;
  assert.equal(ann.type, 'measureDistance');
  assert.equal(ann.measureShowLabel, false);
  assert.equal(ann.measureValue, 200);
  assert.ok(ann.measureText);
  state.preferences.measureDistShowLabel = true;
});

test('area perimeter tool default follows preferences and persists each panel choice', async () => {
  const { showToolDefaults } = await import('../solid/stores/propertiesStore.js');
  const existing = { id: 'existing', type: 'measureArea', points, measureShowPerimeter: true };
  open([existing]);
  for (const pref of [undefined, false, true]) {
    if (pref === undefined) delete state.preferences.measureAreaShowPerimeter;
    else state.preferences.measureAreaShowPerimeter = pref;
    await showToolDefaults('measureArea');
    assert.equal(annotProps.measureShowPerimeter, pref !== false, 'initial checkbox follows preference');
    assert.equal(createMeasureAreaAnnotation(points).measureShowPerimeter === true, pref !== false);
  }
  for (const choice of [false, true, false]) {
    await showToolDefaults('measureArea');
    updateAnnotProp('measureShowPerimeter', choice);
    // The lazy import runs on the loader thread: counting event-loop turns
    // can finish before that thread responds on a busy runner. Bound elapsed
    // time instead, and retain the value assertion if persistence never occurs.
    const deadline = Date.now() + 5000;
    while (state.preferences.measureAreaShowPerimeter !== choice && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.equal(state.preferences.measureAreaShowPerimeter, choice, 'panel writes the creation preference');
    const created = createMeasureAreaAnnotation(points);
    assert.equal(created.measureShowPerimeter === true, choice, 'next area follows the checkbox');
    assert.ok(created.measureValue > 0);
    assert.ok(created.measureText);
    await showToolDefaults('measureArea');
    assert.equal(annotProps.measureShowPerimeter, choice, 'choice survives tool reselection');
    assert.equal(existing.measureShowPerimeter, true, 'existing area untouched');
  }
});
