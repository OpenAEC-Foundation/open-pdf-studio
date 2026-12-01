import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';
register('../../core/app-test-hooks.mjs', import.meta.url);
const { installeerBrowserStubs } = await import('../../core/app-test-hooks.mjs');
installeerBrowserStubs();
const { state } = await import('../../core/state.ts');
const { openStickyPopup, getOpenPopups, pruneStickyPopups, updatePopupText } = await import('./stickyNotePopupStore.js');
const { deleteAnnotationsWithUndo } = await import('../../annotations/mutations.js');
const { undo, redo } = await import('../../core/undo-manager.js');
function setup() {
  pruneStickyPopups([]);
  state.documents = [{ id: 'doc', annotations: ['a', 'b'].map(id => ({ id, type: 'comment', page: 1, text: 'original' })),
    pdfDoc: { numPages: 1 }, currentPage: 1, selectedAnnotations: [], selectedAnnotation: null,
    undoStack: [], redoStack: [], savedUndoStackLength: 0, textEdits: [], watermarks: [], bookmarks: [], pageRotations: {} }];
  state.activeDocumentIndex = 0;
  return state.documents[0];
}
test('deleting an edited comment discards its popup without adding a dangling edit to undo', async () => {
  const doc = setup(); const [a, b] = doc.annotations;
  openStickyPopup(a); openStickyPopup(b); updatePopupText(a.id, 'edited');
  deleteAnnotationsWithUndo(doc, [a]); pruneStickyPopups(doc.annotations);
  assert.deepEqual(getOpenPopups().map(p => p.annotationId), ['b']);
  assert.equal(a.popupOpen, false); assert.equal(b.popupOpen, true);
  assert.equal(doc.undoStack.length, 1);
  await undo();
  assert.equal(doc.annotations.find(a => a.id === 'a').text, 'edited');
  openStickyPopup(doc.annotations.find(a => a.id === 'a'));
  await redo(); pruneStickyPopups(doc.annotations);
  assert.deepEqual(getOpenPopups().map(p => p.annotationId), ['b']);
  assert.equal(doc.undoStack.length, 1);
});
test('bulk deletion discards all deleted editors, while a no-op retains them', () => {
  const doc = setup(); doc.annotations.forEach(openStickyPopup);
  deleteAnnotationsWithUndo(doc, []); pruneStickyPopups(doc.annotations);
  assert.equal(getOpenPopups().length, 2);
  deleteAnnotationsWithUndo(doc, [...doc.annotations]); pruneStickyPopups(doc.annotations);
  assert.equal(getOpenPopups().length, 0); assert.equal(doc.undoStack.length, 1);
});
test('a replacement object with the same id does not keep an editor bound to the old annotation', () => {
  const doc = setup(); openStickyPopup(doc.annotations[0]);
  doc.annotations = doc.annotations.map(a => ({ ...a }));
  pruneStickyPopups(doc.annotations);
  assert.equal(getOpenPopups().length, 0); assert.equal(doc.undoStack.length, 0);
});
// The pop-up note of a drawn markup lands in the field the saver writes (#1322).
function setupMet(annotations) {
  const doc = setup();
  // The document state copies on assignment, so the markups go in up front.
  state.documents = [{ ...state.documents[0], annotations }];
  return state.documents[0];
}
test('the note of a drawn markup is kept in the field that is saved', async () => {
  const { closeStickyPopup } = await import('./stickyNotePopupStore.js');
  const { notitieVan } = await import('../../pdf/loader/annotatie-opmerking.js');
  const soorten = ['draw', 'line', 'box', 'circle', 'polygon', 'cloud'];
  const doc = setupMet(soorten.map(type => ({ id: 'm-' + type, type, page: 1, subject: 'before' })));
  for (const ann of doc.annotations) {
    const type = ann.type;
    openStickyPopup(ann);
    updatePopupText(ann.id, 'check this');
    assert.equal(ann.subject, 'check this', type);
    assert.equal(ann.text, undefined, type);
    assert.equal(notitieVan(ann), 'check this', type);
    closeStickyPopup(ann.id);
    await undo();
    assert.equal(doc.annotations.find(a => a.id === ann.id).subject, 'before', type);
  }
});
test('a note an older version left in `text` still shows and moves to the saved field', async () => {
  const { notitieVan } = await import('../../pdf/loader/annotatie-opmerking.js');
  const [oud] = setupMet([{ id: 'oud', type: 'line', page: 1, text: 'old note' }]).annotations;
  assert.equal(notitieVan(oud), 'old note');
  openStickyPopup(oud); updatePopupText('oud', 'new note');
  assert.equal(oud.subject, 'new note'); assert.equal('text' in oud, false);
});
test('a comment keeps its note in `text`', () => {
  const doc = setup(); const [a] = doc.annotations;
  openStickyPopup(a); updatePopupText(a.id, 'edited');
  assert.equal(a.text, 'edited'); assert.equal(a.subject, undefined);
});
