// #1566: gezamenlijke meetinstellingen, herberekening en één bulk-undo.
import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';
register('./app-test-hooks.mjs', import.meta.url);
const { installeerBrowserStubs } = await import('./app-test-hooks.mjs');
installeerBrowserStubs();
const { state, getActiveDocument } = await import('./state.ts');
const p = await import('../solid/stores/propertiesStore.js');
const { undo, redo } = await import('./undo-manager.js');
const { herberekenVlakMaat } = await import('../annotations/measurement.js');
const { vlakLabelTekst } = await import('../annotations/vlak-label.js');
function open(overrides = [{}, {}, {}]) {
  const annotations = overrides.map((props, i) => ({ id: `area${i}`, type: 'measureArea', page: 1,
    points: [{ x: 10, y: 10 }, { x: 30 + i, y: 10 }, { x: 30 + i, y: 20 }, { x: 10, y: 20 }],
    measureName: `Area ${i}`, measureUnit: 'mm', measureScale: 1, locked: false, ...props }));
  state.documents = [{ id: 'multi-area', pdfDoc: { numPages: 1 }, currentPage: 1, scale: 1,
    annotations, selectedAnnotations: annotations, selectedAnnotation: null,
    measureScale: { pixelsPerUnit: 1, unit: 'mm' }, undoStack: [], redoStack: [],
    pageRotations: {}, textEdits: [], watermarks: [], bookmarks: [], savedUndoStackLength: 0 }];
  state.activeDocumentIndex = 0;
  const doc = getActiveDocument();
  doc.annotations.forEach(herberekenVlakMaat);
  p.storeShowMultiSelection(doc.selectedAnnotations);
  return doc;
}
test('shared defaults agree with explicit values; selection never reuses prior fields', () => {
  open([{ measurePrecision: 1 }, { measurePrecision: 2 }]);
  assert.equal(p.annotProps.measurePrecision, 'mixed');
  open([{}, { measurePrecision: 2, measureDepth: '', measureShowPerimeter: false,
    measureShowEdgeLengths: false, measureEdgeFontSize: 11, measureAreaUnit: '' }]);
  for (const [k,v] of Object.entries({ measurePrecision: 2, measureDepth: '', measureShowPerimeter: false,
    measureShowEdgeLengths: false, measureEdgeFontSize: 11, measureAreaUnit: '', measureScale: 1, measureUnit: 'mm' })) {
    assert.equal(p.annotProps[k], v, k);
  }
});
test('all shared fields expose mixed values', () => {
  open([{}, { measurePrecision: 3, measureDepth: 50, measureShowPerimeter: true,
    measureShowEdgeLengths: true, measureEdgeFontSize: 14, measureAreaUnit: 'm²', measureScale: 2, measureUnit: 'cm' }]);
  for (const k of ['measurePrecision','measureDepth','measureShowPerimeter','measureShowEdgeLengths',
    'measureEdgeFontSize','measureAreaUnit','measureScale','measureUnit']) assert.equal(p.annotProps[k], 'mixed', k);
});
test('perimeter appears on three distinct labels and one undo restores all', async () => {
  const doc = open(); const values = doc.annotations.map(a => a.measureValue);
  assert.ok(doc.annotations.every(a => !vlakLabelTekst(a).includes(' · P ')));
  p.updateAnnotProp('measureShowPerimeter', true);
  assert.ok(doc.annotations.every(a => vlakLabelTekst(a).includes(' · P ')));
  assert.deepEqual(doc.annotations.map(a => a.measureValue), values);
  assert.equal(doc.undoStack.length, 1);
  await undo();
  assert.ok(doc.annotations.every(a => !vlakLabelTekst(a).includes(' · P ')));
  await redo();
  assert.ok(doc.annotations.every(a => vlakLabelTekst(a).includes(' · P ')));
});
for (const [key, value, expected] of [['measurePrecision','3',3], ['measureDepth','2.5',2.5],
  ['measureEdgeFontSize',14,14], ['measureShowEdgeLengths',true,true], ['measureAreaUnit','m²','m²']]) {
  test(`${key}: typed value is normalized, applied to all and undone together`, async () => {
    const doc = open(); const before = doc.annotations.map(a => JSON.parse(JSON.stringify(a)));
    p.updateAnnotProp(key, value);
    assert.equal(p.annotProps[key], expected);
    assert.ok(doc.annotations.every(a => a[key] === expected));
    assert.equal(doc.undoStack.length, 1);
    await undo();
    assert.deepEqual(doc.annotations.map(a => JSON.parse(JSON.stringify(a))), before);
  });
}
test('unit conversion preserves physical area and refreshes the dependent scale', () => {
  const doc = open([{ measureScale: 1 }, { measureScale: 2 }]);
  const before = doc.annotations.map(a => a.measureValue);
  p.updateAnnotProp('measureUnit', 'cm');
  assert.equal(p.annotProps.measureUnit, 'cm');
  assert.equal(p.annotProps.measureScale, 'mixed');
  doc.annotations.forEach((a,i) => { assert.ok(Math.abs(a.measureValue - before[i] / 100) < 1e-8); });
  p.updateAnnotProp('measureScale', '1:50');
  assert.equal(typeof p.annotProps.measureScale, 'number');
  assert.equal(p.annotProps.measureScale, doc.annotations[0].measureScale);
  assert.equal(doc.annotations[0].measureScale, doc.annotations[1].measureScale);
});
test('locked selection and invalid scale leave all areas and history untouched', () => {
  let doc = open([{}, { locked: true }]);
  p.updateAnnotProp('measureShowPerimeter', true);
  assert.ok(doc.annotations.every(a => a.measureShowPerimeter !== true)); assert.equal(doc.undoStack.length, 0);
  doc = open(); p.updateAnnotProp('measureScale', 'invalid');
  assert.ok(doc.annotations.every(a => a.measureScale === 1)); assert.equal(doc.undoStack.length, 0);
});
