// Echte kopieer/plak-, geschiedenis- en undo-paden; alleen browser/transport
// zijn stubs. De selectievolgorde is bewust anders dan de tekenvolgorde.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
register('../core/app-test-hooks.mjs', import.meta.url, {
  data: { extraStubs: ['/js/annotations/window-clipboard.js'] },
});
const { installeerBrowserStubs } = await import('../core/app-test-hooks.mjs');
installeerBrowserStubs();
const { state } = await import('../core/state.ts');
const clip = await import('./clipboard.js');
const history = await import('./clipboard-history.js');
const { undo, redo } = await import('../core/undo-manager.js');

function open(annotations = []) {
  const doc = {
    id: `doc-${Math.random()}`, filePath: null, pdfDoc: { numPages: 2 },
    currentPage: 1, scale: 1, viewMode: 'single', annotations,
    selectedAnnotation: null, selectedAnnotations: [], undoStack: [], redoStack: [],
    savedUndoStackLength: 0, modified: false, textEdits: [], watermarks: [],
    bookmarks: [], pageRotations: {}, measureScale: null,
  };
  state.documents = [doc]; state.activeDocumentIndex = 0;
  return state.documents[0];
}
function source() {
  history.clearClipboardHistory();
  return open([
    { id: 'stamp', type: 'stamp', page: 1, x: 10, y: 10, width: 100, height: 50, stampType: 'approved' },
    { id: 'unselected', type: 'box', page: 1, x: 200, y: 10, width: 20, height: 20 },
    { id: 'date', type: 'textbox', page: 1, x: 20, y: 20, width: 70, height: 20, text: '2026-12-15' },
  ]);
}
const kinds = items => items.map(a => a.type);

test('copy preserves paint order without mutating selection or source; history and shared payload agree', () => {
  const doc = source(), selection = [doc.annotations[2], doc.annotations[0]];
  let shared;
  globalThis.__nep = { shareAnnotationClipboard: items => { shared = items; } };
  clip.copyAnnotations(selection);
  assert.deepEqual(kinds(state.clipboardAnnotations), ['stamp', 'textbox']);
  assert.deepEqual(kinds(shared), ['stamp', 'textbox']);
  assert.deepEqual(kinds(history.clipboardHistory()[0].annotations), ['stamp', 'textbox']);
  assert.deepEqual(selection.map(a => a.id), ['date', 'stamp']);
  assert.deepEqual(doc.annotations.map(a => a.id), ['stamp', 'unselected', 'date']);
  state.clipboardAnnotations[1].text = 'changed copy';
  assert.equal(doc.annotations[2].text, '2026-12-15');
});

for (const paste of ['pasteAnnotations', 'pasteAnnotationsInPlace']) {
  test(`${paste}: date stays above stamp on another page, including undo/redo`, async () => {
    const doc = source();
    clip.copyAnnotations([doc.annotations[2], doc.annotations[0]]);
    doc.currentPage = 2;
    await clip[paste]({ _synced: true });
    assert.deepEqual(kinds(doc.annotations.slice(3)), ['stamp', 'textbox']);
    assert.ok(doc.annotations.slice(3).every(a => a.page === 2));
    assert.ok(doc.annotations.slice(3).every(a => !['stamp', 'date'].includes(a.id)));
    await undo();
    assert.equal(doc.annotations.length, 3);
    await redo();
    assert.deepEqual(kinds(doc.annotations.slice(3)), ['stamp', 'textbox']);
  });
}

test('history restores source order after switching to a different document', async () => {
  const doc = source();
  clip.copyAnnotations([doc.annotations[2], doc.annotations[0]]);
  const item = history.clipboardHistory()[0];
  const target = open();
  assert.equal(history.useClipboardHistoryItem(item.id), true);
  await clip.pasteAnnotations({ _synced: true });
  assert.deepEqual(kinds(target.annotations), ['stamp', 'textbox']);
});

test('copy preserves supplied order when annotations are not in the active document', () => {
  const doc = source(), detached = [...doc.annotations];
  open();
  clip.copyAnnotations(detached);
  assert.deepEqual(state.clipboardAnnotations.map(a => a.id), ['stamp', 'unselected', 'date']);
});

test('current document order wins over creation order and cloned selection objects', () => {
  const doc = source();
  const selection = [JSON.parse(JSON.stringify(doc.annotations[0])),
    JSON.parse(JSON.stringify(doc.annotations[2]))];
  doc.annotations.reverse(); // Arrange: the stamp is now above the date.
  clip.copyAnnotations(selection);
  assert.deepEqual(kinds(state.clipboardAnnotations), ['textbox', 'stamp']);
});

test('cut retains the original stack after source deletion and pasting elsewhere', async () => {
  const { deleteAnnotationsWithUndo } = await import('./mutations.js');
  const doc = source(), selection = [doc.annotations[2], doc.annotations[0]];
  clip.copyAnnotations(selection);
  deleteAnnotationsWithUndo(doc, selection);
  assert.deepEqual(doc.annotations.map(a => a.id), ['unselected']);
  doc.currentPage = 2;
  await clip.pasteAnnotations({ _synced: true });
  assert.deepEqual(kinds(doc.annotations.slice(1)), ['stamp', 'textbox']);
});
