// Eigenschappen > Draaiing op een verzameling (#1632): alle leden draaien als
// een figuur om het midden van de verzameling, in een stap ongedaan te maken.
import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';

register('../../core/app-test-hooks.mjs', import.meta.url);
const { installeerBrowserStubs } = await import('../../core/app-test-hooks.mjs');
installeerBrowserStubs();

const { state } = await import('../../core/state.ts');
const { DEFAULT_PREFERENCES } = await import('../../core/constants.ts');
const { storeShowMultiSelection, annotProps, sectionVis, updateAnnotProp } = await import('./propertiesStore.js');
const { undo } = await import('../../core/undo-manager.js');
const { groepsvak, groepMidden } = await import('../../annotations/groepsvak.js');
const { rotateSelection } = await import('../../annotations/z-order.js');
const { figuren, merkpunten, beeldVan, afwijking } = await import('../../annotations/figuren.testhulp.mjs');

function selecteer(annotations) {
  state.preferences = { ...DEFAULT_PREFERENCES };
  state.documents = [{
    id: `doc-${Math.random().toString(36).slice(2, 8)}`, filePath: null, pdfDoc: { numPages: 1 },
    currentPage: 1, scale: 1, viewMode: 'single', annotations,
    selectedAnnotation: null, selectedAnnotations: [],
    undoStack: [], redoStack: [], savedUndoStackLength: 0, modified: false,
    textEdits: [], watermarks: [], bookmarks: [], pageRotations: {}, measureScale: null,
  }];
  state.activeDocumentIndex = 0;
  const doc = state.documents[0];
  doc.selectedAnnotations = [...doc.annotations];
  storeShowMultiSelection(doc.selectedAnnotations);
  return doc;
}
const midden = (doc) => groepMidden(groepsvak(doc.annotations));
const twee = () => [
  { id: 'a', type: 'box', page: 1, x: 100, y: 100, width: 100, height: 50, groupId: 'g' },
  { id: 'b', type: 'textbox', page: 1, x: 300, y: 200, width: 100, height: 100, rotation: 10, text: 'x', groupId: 'g' },
];
const stand = (doc) => doc.annotations.map((a) => JSON.parse(JSON.stringify(a)));

test('de draaiing van een verzameling: relatief, om het gezamenlijke midden, een stap', () => {
  const doc = selecteer(twee());
  assert.equal(sectionVis.rotationGroup, true);
  assert.equal(sectionVis.rotationRelative, true);
  assert.equal(annotProps.rotation, 0);
  const voor = stand(doc), T = midden(doc);
  updateAnnotProp('rotation', '30');
  assert.equal(annotProps.rotation, 0, 'het veld springt terug');
  assert.deepEqual(doc.annotations.map((a) => a.rotation), [30, 40]);
  doc.annotations.forEach((a, i) => {
    assert.ok(afwijking(merkpunten(a), merkpunten(voor[i]).map((p) => beeldVan(p, { ...T, hoek: 30 }))) < 1e-6, a.id);
  });
  assert.equal(doc.undoStack.length, 1);
  undo();
  doc.annotations.forEach((a, i) => assert.ok(afwijking(merkpunten(a), merkpunten(voor[i])) < 1e-9));
});

test('een verzameling met soorten zonder eigen draaiing toont het veld ook', () => {
  selecteer(Object.values(figuren()).map((a) => ({ ...a, groupId: 'g' })));
  assert.equal(sectionVis.rotationGroup, true);
});

test('losse annotaties houden hun gewone draaiing', () => {
  const doc = selecteer(twee().map((a) => ({ ...a, groupId: undefined, type: 'box' })));
  assert.equal(sectionVis.rotationRelative, false);
  updateAnnotProp('rotation', '30');
  assert.deepEqual(doc.annotations.map((a) => [a.rotation, a.x]), [[30, 100], [30, 300]]);
});

test('de draaiknoppen draaien een verzameling als een figuur, losse annotaties elk om zich heen', () => {
  let doc = selecteer(twee());
  const voor = stand(doc), T = midden(doc);
  rotateSelection([...doc.selectedAnnotations], 90);
  doc.annotations.forEach((a, i) => {
    assert.ok(afwijking(merkpunten(a), merkpunten(voor[i]).map((p) => beeldVan(p, { ...T, hoek: 90 }))) < 1e-6, a.id);
  });
  doc = selecteer(twee().map((a) => ({ ...a, groupId: undefined })));
  rotateSelection([...doc.selectedAnnotations], 90);
  assert.deepEqual(doc.annotations.map((a) => a.x), [100, 300]);
});
