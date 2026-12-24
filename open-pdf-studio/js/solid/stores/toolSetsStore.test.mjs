// Tool Sets store (#311): persistence across sessions, "Save to Tool
// Set" from a placed measurement, the add-annotation hook that applies the
// active item, and the import flow with its name-conflict question.
//
// The real state, undo manager, storage module and stores run under node
// (../../core/app-test-hooks.mjs); the browser storage is the in-memory stub,
// the desktop file storage is not available (no Tauri) so the store uses it.

import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';

register('../../core/app-test-hooks.mjs', import.meta.url);
const { installeerBrowserStubs } = await import('../../core/app-test-hooks.mjs');
installeerBrowserStubs();

const { state } = await import('../../core/state.ts');
const { recordAdd } = await import('../../core/undo-manager.js');
const { leesOpslag, schrijfOpslag } = await import('../../core/opslag.js');
const { getDialogs, closeDialog } = await import('./dialogStore.js');
const { activeTab } = await import('./leftPanelStore.js');
const { armToolSetItem, endToolSetSession } = await import('../../tools/tool-set-session.js');
const { serializeToolSet, serializeToolSets, findItem } = await import('../../annotations/tool-sets.js');

// Stored by an earlier session of the app, before the store is loaded.
schrijfOpslag('toolSets', JSON.stringify({
  version: 1,
  sets: [{ id: 's-old', name: 'From last time', items: [
    { id: 'i-old', name: 'Old wall', type: 'measureDistance', props: { strokeColor: '#00ff00', measureDepth: 3000 } },
  ] }],
}));

const store = await import('./toolSetsStore.js');

function openDocument() {
  state.documents = [{
    id: 'doc-1', filePath: null, pdfDoc: { numPages: 1 },
    currentPage: 1, scale: 1, viewMode: 'single', annotations: [],
    annotationLayers: [{ id: 'default', name: '' }, { id: 'l1', name: 'Walls', color: '#aa0000' }],
    selectedAnnotation: null, selectedAnnotations: [], undoStack: [], redoStack: [],
    savedUndoStackLength: 0, modified: false, textEdits: [], watermarks: [], bookmarks: [],
    pageRotations: {}, measureScale: null,
  }];
  state.activeDocumentIndex = 0;
  return state.documents[0];
}

const stored = () => JSON.parse(leesOpslag('toolSets'));

// Writes are chained; wait until the last one landed. The chain awaits
// dynamic imports, so under a loaded test run a fixed number of ticks is not
// enough: poll the condition with a generous deadline instead.
async function settled(check) {
  const end = Date.now() + 10000;
  while (!check()) {
    if (Date.now() > end) assert.fail('storage did not settle');
    await new Promise((r) => setTimeout(r, 2));
  }
}

test('the catalog of the previous session is loaded', async () => {
  await store.ensureToolSetsLoaded();
  assert.equal(store.loaded(), true);
  assert.deepEqual(store.catalog().sets.map((s) => s.name), ['From last time']);
  assert.equal(findItem(store.catalog(), 'i-old').item.props.measureDepth, 3000);
});

test('Save to Tool Set stores the measurement without its geometry, and persists it', async () => {
  const doc = openDocument();
  store.selectSet('s-old');
  const ann = {
    id: 'a1', type: 'measureArea', page: 1, layer: 'l1', measureName: 'Screed',
    points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }],
    measureValue: 12.5, measureText: '12.5 m²', measureUnit: 'm²', measureDepth: 70, fillColor: '#eeeeee',
  };
  doc.annotations.push(ann);
  const id = await store.saveAnnotationToToolSet(ann);
  assert.ok(id);
  assert.equal(activeTab(), 'tool-sets', 'the panel opens on the new item');
  assert.equal(store.selectedItemId(), id);
  const { set, item } = findItem(store.catalog(), id);
  assert.equal(set.id, 's-old');
  assert.equal(item.name, 'Screed');
  assert.deepEqual(item.layer, { name: 'Walls', color: '#aa0000' });
  assert.equal(item.props.measureDepth, 70);
  assert.ok(!('points' in item.props) && !('measureValue' in item.props) && !('measureText' in item.props));
  await settled(() => stored().sets[0].items.some((i) => i.id === id));
  assert.deepEqual(stored().sets[0].items.find((i) => i.id === id), item);
  assert.equal(store.canSaveToToolSet({ type: 'stamp' }), false);
  assert.equal(await store.saveAnnotationToToolSet({ type: 'stamp' }), null);
});

test('without a tool set, saving creates one', async () => {
  openDocument();
  const before = store.catalog().sets.length;
  store.selectSet(null);
  // the first set is the target when none is selected
  assert.equal(store.targetSet().id, 's-old');
  const created = await store.createToolSet();
  assert.equal(store.catalog().sets.length, before + 1);
  assert.equal(store.selectedSetId(), created);
  assert.equal(store.renameToolSet(created, 'From last time'), 'name-taken');
  assert.equal(store.renameToolSet(created, 'Floors'), null);
  await settled(() => stored().sets.some((s) => s.name === 'Floors'));
});

test('items can be renamed, moved and deleted; the stored catalog follows', async () => {
  const id = findItem(store.catalog(), 'i-old').item.id;
  const floors = store.catalog().sets.find((s) => s.name === 'Floors').id;
  assert.equal(store.renameToolSetItem(id, ''), 'name-empty');
  assert.equal(store.renameToolSetItem(id, 'Wall 300'), null);
  store.moveToolSetItem(id, floors);
  assert.equal(findItem(store.catalog(), id).set.id, floors);
  await settled(() => stored().sets.find((s) => s.name === 'Floors')?.items.some((i) => i.name === 'Wall 300'));
  store.deleteToolSetItem(id);
  assert.equal(findItem(store.catalog(), id), null);
  await settled(() => !stored().sets.some((s) => s.items.some((i) => i.id === id)));
});

test('every added annotation passes the hook: the active item applies to the next measurement', () => {
  const doc = openDocument();
  const item = {
    id: 'i-x', name: 'Wall', type: 'measureDistance', layer: { name: 'Walls', color: '#aa0000' },
    props: { subject: 'Wall 100', measureDepth: 2600, strokeColor: '#1565C0' },
  };
  state.currentTool = 'measureDistance';
  armToolSetItem(item, state.preferences);
  assert.equal(store.activeItemId(), 'i-x');
  const ann = { id: 'n1', type: 'measureDistance', page: 1, startX: 0, startY: 0, endX: 50, endY: 0, measureValue: 500, measurePixels: 50, measureUnit: 'mm' };
  doc.annotations.push(ann);
  recordAdd(ann);
  assert.equal(ann.subject, 'Wall 100');
  assert.equal(ann.measureDepth, 2600);
  assert.equal(ann.layer, 'l1');
  assert.equal(ann.endX, 50);
  // the undo record holds the finished annotation
  const last = doc.undoStack[doc.undoStack.length - 1];
  assert.equal(last.annotation.subject, 'Wall 100');
  endToolSetSession();
  assert.equal(store.activeItemId(), null);
  const plain = { id: 'n2', type: 'measureDistance', page: 1 };
  recordAdd(plain);
  assert.ok(!('subject' in plain));
  state.currentTool = 'select';
});

// Review fix: the hook is for annotations DRAWN with the item. A paste or
// duplicate while the item's tool is active is an exact copy of another
// annotation and keeps its own properties.
test('pasting while an item is the active tool keeps the pasted annotation as it was', async () => {
  const doc = openDocument();
  const { pasteAnnotation } = await import('../../annotations/clipboard.js');
  const item = {
    id: 'i-p', name: 'Wall', type: 'measureDistance', layer: { name: 'Walls', color: '#aa0000' },
    props: { subject: 'Wall 100', measureDepth: 2600, strokeColor: '#1565C0' },
  };
  state.currentTool = 'measureDistance';
  armToolSetItem(item, state.preferences);
  try {
    state.clipboardAnnotation = {
      id: 'c1', type: 'measureDistance', page: 1, startX: 0, startY: 0, endX: 40, endY: 0,
      subject: 'Copied', strokeColor: '#000000', measureValue: 400, measureUnit: 'mm',
    };
    pasteAnnotation();
    const pasted = doc.annotations[doc.annotations.length - 1];
    assert.ok(pasted && pasted.id !== 'c1', 'a copy was pasted');
    assert.equal(pasted.subject, 'Copied');
    assert.equal(pasted.strokeColor, '#000000');
    assert.ok(!('measureDepth' in pasted));
    assert.ok(!('layer' in pasted));

    // Drawing with the item still applies it.
    const drawn = { id: 'd1', type: 'measureDistance', page: 1, startX: 0, startY: 0, endX: 50, endY: 0 };
    doc.annotations.push(drawn);
    recordAdd(drawn);
    assert.equal(drawn.subject, 'Wall 100');
    // An explicit copy (also automation) is left alone.
    const copy = { id: 'd2', type: 'measureDistance', page: 1, subject: 'Mine' };
    recordAdd(copy, { copy: true });
    assert.equal(copy.subject, 'Mine');
  } finally {
    endToolSetSession();
    state.clipboardAnnotation = null;
    state.currentTool = 'select';
  }
});

test('importing: a malformed file is refused, a name clash asks first', async () => {
  openDocument();
  assert.equal(await store.importToolSetText('{"format":"nope"}'), null);
  const msg = getDialogs().find((d) => d.name === 'message');
  assert.ok(msg, 'the user is told');
  closeDialog('message');

  const text = serializeToolSet({
    name: 'Floors',
    items: [{ id: 'q', name: 'Tiles', type: 'measureArea', props: { hatchPattern: 'grid', measureDepth: 10 } }],
  });
  const pending = store.importToolSetText(text);
  let dialog = null;
  await settled(() => (dialog = getDialogs().find((d) => d.name === 'tool-sets-import')));
  assert.equal(dialog.data.name, 'Floors');
  assert.equal(dialog.data.suggestedName, 'Floors (2)');
  closeDialog('tool-sets-import');
  dialog.data.resolve({ mode: 'keepBoth' });
  const setId = await pending;
  const set = store.catalog().sets.find((s) => s.id === setId);
  assert.equal(set.name, 'Floors (2)');
  assert.equal(set.items[0].name, 'Tiles');
  assert.equal(set.items[0].props.measureDepth, 10);
  await settled(() => stored().sets.some((s) => s.name === 'Floors (2)'));

  // cancel leaves everything as it was
  const count = store.catalog().sets.length;
  const cancelled = store.importToolSetText(text);
  await settled(() => (dialog = getDialogs().find((d) => d.name === 'tool-sets-import')));
  closeDialog('tool-sets-import');
  dialog.data.resolve(null);
  assert.equal(await cancelled, null);
  assert.equal(store.catalog().sets.length, count);
});

// ── Several tool sets at once, and the whole catalog (#1358) ───────────────

const fileSet = (name, color) => ({
  name,
  items: [{ id: 'f', name: `${name} line`, type: 'line', props: { strokeColor: color } }],
});
const names = () => store.catalog().sets.map((s) => s.name);

test('several files at once: new tool sets are added, the user answers once for the names that exist', async () => {
  await store.replaceToolSetsCatalog({ sets: [{ id: 'keep', ...fileSet('Walls', '#111111') }] });
  const files = [
    { name: 'walls.opdstools', parsed: store.parseToolSetsText(serializeToolSet(fileSet('Walls', '#ff0000')), 'walls.opdstools') },
    { name: 'two.opdstools', parsed: store.parseToolSetsText(serializeToolSets([fileSet('Floors', '#00ff00'), fileSet('Roofs', '#0000ff')]), 'two.opdstools') },
    { name: 'broken.opdstools', parsed: store.parseToolSetsText('{"format":"nope"}', 'broken.opdstools') },
    { name: 'gone.opdstools', parsed: { ok: false, error: 'file-read' } },
  ];
  const pending = store.importToolSetFiles(files);
  let dialog = null;
  await settled(() => (dialog = getDialogs().find((d) => d.name === 'tool-sets-bulk-import')));
  assert.deepEqual(dialog.data.names, ['Walls']);
  assert.equal(dialog.data.total, 3);
  closeDialog('tool-sets-bulk-import');
  dialog.data.resolve('skip');
  const ids = await pending;
  assert.equal(ids.length, 2);
  assert.deepEqual(names(), ['Walls', 'Floors', 'Roofs']);
  assert.equal(store.catalog().sets[0].items[0].props.strokeColor, '#111111', 'the existing set is kept');
  await settled(() => stored().sets.length === 3);
  // one summary: what came in, what was kept, which files failed
  const summary = getDialogs().find((d) => d.name === 'message');
  assert.ok(summary, 'a summary is shown');
  assert.match(summary.data.message, /broken\.opdstools/);
  assert.match(summary.data.message, /gone\.opdstools/);
  closeDialog('message');

  // replace the existing ones
  const again = store.importToolSetFiles(files.slice(0, 1).concat(files.slice(1, 2)));
  await settled(() => (dialog = getDialogs().find((d) => d.name === 'tool-sets-bulk-import')));
  assert.deepEqual(dialog.data.names, ['Walls', 'Floors', 'Roofs']);
  closeDialog('tool-sets-bulk-import');
  dialog.data.resolve('overwrite');
  await again;
  assert.deepEqual(names(), ['Walls', 'Floors', 'Roofs']);
  assert.equal(store.catalog().sets[0].items[0].props.strokeColor, '#ff0000');
  closeDialog('message');

  // cancel: nothing is imported
  const cancelled = store.importToolSetFiles(files.slice(1, 2));
  await settled(() => (dialog = getDialogs().find((d) => d.name === 'tool-sets-bulk-import')));
  closeDialog('tool-sets-bulk-import');
  dialog.data.resolve(null);
  assert.deepEqual(await cancelled, []);
  assert.deepEqual(names(), ['Walls', 'Floors', 'Roofs']);
});

test('several files without a name that exists: no question, all added', async () => {
  await store.replaceToolSetsCatalog({ sets: [] });
  const ids = await store.importToolSetFiles([
    { name: 'a.opdstools', parsed: store.parseToolSetsText(serializeToolSet(fileSet('A', '#ff0000')), 'a.opdstools') },
    { name: 'b.opdstools', parsed: store.parseToolSetsText(serializeToolSet(fileSet('B', '#00ff00')), 'b.opdstools') },
  ]);
  assert.equal(ids.length, 2);
  assert.deepEqual(names(), ['A', 'B']);
  assert.ok(!getDialogs().some((d) => d.name === 'tool-sets-bulk-import' || d.name === 'message'));
  assert.equal(store.selectedSetId(), ids[0]);
});

test('one file with one tool set still goes the usual way, with its own question', async () => {
  await store.replaceToolSetsCatalog({ sets: [{ id: 'keep', ...fileSet('Walls', '#111111') }] });
  const pending = store.importToolSetFiles([
    { name: 'walls.opdstools', parsed: store.parseToolSetsText(serializeToolSet(fileSet('Walls', '#ff0000')), 'walls.opdstools') },
  ]);
  let dialog = null;
  await settled(() => (dialog = getDialogs().find((d) => d.name === 'tool-sets-import')));
  closeDialog('tool-sets-import');
  dialog.data.resolve({ mode: 'rename', newName: 'Walls from file' });
  const ids = await pending;
  assert.equal(ids.length, 1);
  assert.deepEqual(names(), ['Walls', 'Walls from file']);
});

test('replacing the whole catalog ends the item in use and is stored', async () => {
  openDocument();
  await store.replaceToolSetsCatalog({ sets: [{ id: 'a', ...fileSet('A', '#ff0000') }] });
  const item = store.catalog().sets[0].items[0];
  armToolSetItem(item, state.preferences);
  assert.equal(store.activeItemId(), item.id);
  const clean = await store.replaceToolSetsCatalog({ sets: [{ id: 'b', ...fileSet('B', '#00ff00') }, 'junk', { name: '' }] });
  assert.deepEqual(clean.sets.map((s) => s.name), ['B'], 'unusable sets are dropped');
  assert.equal(store.activeItemId(), null);
  assert.equal(store.selectedSetId(), 'b');
  assert.equal(store.selectedItemId(), null);
  await settled(() => stored().sets.length === 1 && stored().sets[0].name === 'B');
});

// ── Shortcuts for the items (#1592) ──────────────────────────────────────

test('an item is a command; its shortcut survives rename and move, and a deleted item gives it back', async () => {
  const { sneltoetsen, pasSneltoetsVoorkeurToe, voerSneltoetsUit } = await import('../../core/keybindings/app-shortcuts.js');
  const { categoryLabel } = await import('../../core/keybindings/labels.js');
  openDocument();
  const item = (id, name) => ({ id, name, type: 'line', props: { strokeColor: '#ff0000' } });
  await store.replaceToolSetsCatalog({ sets: [
    { id: 'a', name: 'Walls', items: [item('w1', 'Brick'), item('w2', 'Wood')] }, { id: 'b', name: 'Floors', items: [] },
  ] });
  state.preferences.keyboardShortcuts = { 'toolset:w1': ['Ctrl+Alt+1'], 'toolset:w2': ['Ctrl+Alt+2'], 'toolset:elsewhere': ['Ctrl+Alt+9'] };
  pasSneltoetsVoorkeurToe(state.preferences.keyboardShortcuts);

  assert.equal(sneltoetsen.get('toolset:w1').label, 'Brick');
  assert.equal(categoryLabel(sneltoetsen.get('toolset:w1').category, () => 'Tool Sets'), 'Tool Sets: Walls');
  store.renameToolSetItem('w1', 'Brick 100');
  store.moveToolSetItem('w1', 'b');
  assert.equal(sneltoetsen.get('toolset:w1').label, 'Brick 100');
  assert.equal(sneltoetsen.get('toolset:w1').category, 'toolSets:Floors');
  assert.equal(sneltoetsen.ownerOf('Ctrl+Alt+1'), 'toolset:w1');
  await settled(() => stored().sets[1]?.items[0]?.id === 'w1'); // so also after a restart

  assert.equal(await voerSneltoetsUit('toolset:nothing'), false);
  assert.equal(await voerSneltoetsUit('toolset:w2'), true);

  store.deleteToolSetItem('w1');
  assert.equal(sneltoetsen.has('toolset:w1'), false);
  assert.equal(sneltoetsen.ownerOf('Ctrl+Alt+1'), null, 'the key is free again');
  assert.deepEqual(Object.keys(state.preferences.keyboardShortcuts), ['toolset:w2', 'toolset:elsewhere'],
    'a shortcut of an item that is not here stays');
});
