// Ongedaan maken van formulierwaarden (#1442): een bevestigde wijziging is één
// stap; ongedaan en opnieuw zetten de waarde terug in opslag en invoervak, en
// het document staat daarna weer als (on)gewijzigd volgens de geschiedenis.
//
// Echte state-store en undo-manager (zie ../../core/app-test-hooks.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('../../core/app-test-hooks.mjs', import.meta.url);
const { installeerBrowserStubs } = await import('../../core/app-test-hooks.mjs');
installeerBrowserStubs();

const { state } = await import('../../core/state.ts');
const undo = await import('../../core/undo-manager.js');
const { recordVeldWijziging, zetVeldToepasser, pasVeldWaardeToe } = await import('./veld-ongedaan.js');

function openen() {
  const doc = {
    id: 'doc-formulier', filePath: null, pdfDoc: { numPages: 1 },
    currentPage: 1, scale: 1, viewMode: 'single', annotations: [],
    selectedAnnotation: null, selectedAnnotations: [],
    undoStack: [], redoStack: [], savedUndoStackLength: 0, modified: false,
    textEdits: [], watermarks: [], bookmarks: [], pageRotations: {}, measureScale: null,
  };
  state.documents = [doc];
  state.activeDocumentIndex = 0;
  return doc;
}

// Een annotatieopslag zoals die van PDF.js: een wijziging meldt onSetModified.
function maakOpslag(doc) {
  const waarden = new Map();
  return {
    waarden,
    setValue(id, w) {
      const nu = { ...(waarden.get(id) || {}), ...w };
      if (JSON.stringify(nu) !== JSON.stringify(waarden.get(id))) {
        waarden.set(id, nu);
        doc.modified = true; // zoals onSetModified in form-layer.js
      }
    },
  };
}

function inrichten() {
  const doc = openen();
  const opslag = maakOpslag(doc);
  const veldNamen = new Map([['7R', 'bedrag'], ['8R', 'bedrag'], ['9R', 'naam']]);
  const getoond = new Map();
  zetVeldToepasser((annotationId, fieldName, waarde) => pasVeldWaardeToe({
    opslag, veldNamen, annotationId, fieldName, waarde, toon: (id, w) => getoond.set(id, w),
  }));
  return { doc, opslag, getoond };
}

test('een bevestigde wijziging is één stap en maakt de knop actief', () => {
  const { doc } = inrichten();
  assert.equal(undo.canUndo(), false);
  assert.equal(recordVeldWijziging({ annotationId: '7R', fieldName: 'bedrag', oldValue: '', newValue: '1234' }), true);
  assert.equal(doc.undoStack.length, 1);
  assert.equal(undo.canUndo(), true);
  assert.equal(doc.modified, true);
});

test('zelfde waarde ervoor en erna geeft geen stap', () => {
  const { doc } = inrichten();
  assert.equal(recordVeldWijziging({ annotationId: '7R', fieldName: 'bedrag', oldValue: 'a', newValue: 'a' }), false);
  assert.equal(doc.undoStack.length, 0);
});

test('ongedaan maken zet de waarde terug in opslag en invoervak, ook van de andere widget', async () => {
  const { doc, opslag, getoond } = inrichten();
  opslag.setValue('7R', { value: '1234' });
  recordVeldWijziging({ annotationId: '7R', fieldName: 'bedrag', oldValue: '', newValue: '1234' });
  await undo.undo();
  assert.equal(opslag.waarden.get('7R').value, '');
  assert.equal(opslag.waarden.get('8R').value, '');
  assert.equal(getoond.get('7R'), '');
  assert.equal(getoond.get('8R'), '');
  assert.equal(opslag.waarden.has('9R'), false, 'een ander veld blijft met rust');
  assert.equal(undo.canUndo(), false);
  assert.equal(undo.canRedo(), true);
  assert.equal(doc.modified, false, 'terug op het opgeslagen punt: ongewijzigd');
  await undo.redo();
  assert.equal(opslag.waarden.get('7R').value, '1234');
  assert.equal(getoond.get('7R'), '1234');
  assert.equal(doc.modified, true);
});

test('twee bevestigde wijzigingen zijn twee stappen, elk apart terug te draaien', async () => {
  const { doc, opslag } = inrichten();
  opslag.setValue('9R', { value: 'Jan' });
  recordVeldWijziging({ annotationId: '9R', fieldName: 'naam', oldValue: '', newValue: 'Jan' });
  opslag.setValue('9R', { value: 'Jans' });
  recordVeldWijziging({ annotationId: '9R', fieldName: 'naam', oldValue: 'Jan', newValue: 'Jans' });
  assert.equal(doc.undoStack.length, 2);
  await undo.undo();
  assert.equal(opslag.waarden.get('9R').value, 'Jan');
  assert.equal(doc.modified, true);
  await undo.undo();
  assert.equal(opslag.waarden.get('9R').value, '');
  assert.equal(doc.modified, false);
});

test('een vinkje is een booleaanse waarde', async () => {
  const { opslag } = inrichten();
  opslag.setValue('9R', { value: true });
  recordVeldWijziging({ annotationId: '9R', fieldName: 'naam', oldValue: false, newValue: true });
  await undo.undo();
  assert.equal(opslag.waarden.get('9R').value, false);
});
