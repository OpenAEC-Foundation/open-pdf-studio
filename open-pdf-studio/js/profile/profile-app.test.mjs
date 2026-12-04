// User profile (#1358) in the app: export of the running state, import with
// merge and with replace, the backup before every import and putting a
// previous profile back.
//
// The real state, Tool Sets store, storage and profile modules run under
// node (../core/app-test-hooks.mjs); the panels an import refreshes are
// stubs that count their calls. Without Tauri the browser storage is the
// store of the tool sets and of the backups, as in the web version.

import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';

register('../core/app-test-hooks.mjs', import.meta.url, { data: { extraStubs: [
  '/js/solid/components/ToolPalette.jsx',
  '/js/solid/stores/propertiesStore.js',
  '/js/solid/stores/symbolStore.js',
  '/js/solid/stores/paletteOrder.js',
  '/js/ui/panels/werkruimte-toepassen.js',
  '/js/ui/panels/annotations-list.js',
  '/js/symbols/symbol-scale-store.js',
  '/js/symbols/linework-catalog-store.js',
  '/js/symbols/steel-catalog-store.js',
  '/js/annotations/measurement.js',
  '/js/pdf/last-view-app.js',
  '/js/pdf/thin-lines.js',
  '/js/pdf/page-bitmap-cache.js',
  '/js/pdf/tile-cache.js',
  '/js/pdf/renderer.js',
] } });
const { installeerBrowserStubs } = await import('../core/app-test-hooks.mjs');
installeerBrowserStubs();

const { state } = await import('../core/state.ts');
const { DEFAULT_PREFERENCES } = await import('../core/constants.ts');
const { openDialog, getDialogs } = await import('../solid/stores/dialogStore.js');
const { armToolSetItem, endToolSetSession } = await import('../tools/tool-set-session.js');
const { serializeToolSet } = await import('../annotations/tool-sets.js');
const { readProfile, PROFILE_PARTS } = await import('./profile-model.js');
const { MAX_BACKUPS, backupSlotId } = await import('./profile-backups.js');
const store = await import('../solid/stores/toolSetsStore.js');
const app = await import('./profile-app.js');

const clone = (v) => JSON.parse(JSON.stringify(v));
const calls = (name) => globalThis.__stubCalls?.[name] || 0;
// The refreshes after an import load their modules on demand: poll with a
// generous deadline instead of waiting a fixed time.
async function settled(check, what) {
  const end = Date.now() + 10000;
  while (!check()) {
    if (Date.now() > end) assert.fail(`did not happen: ${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}
const setNames = () => store.catalog().sets.map((s) => s.name);

function resetApp() {
  endToolSetSession();
  state.preferences = { ...clone(DEFAULT_PREFERENCES), authorName: 'Colleague', mcpPort: 9777 };
  return store.replaceToolSetsCatalog({ sets: [] });
}

async function addSet(name, color) {
  const id = await store.importToolSetText(serializeToolSet({
    name,
    items: [{ id: 'x', name: `${name} line`, type: 'line', props: { strokeColor: color, lineWidth: 3 } }],
  }));
  assert.ok(id, `tool set ${name} added`);
  return id;
}

/** A user who set the app up: preferences changed and two tool sets. */
async function setUpUser() {
  await resetApp();
  Object.assign(state.preferences, {
    theme: 'dark', gridSize: 25, scaleUnitSystem: 'imperial', lineStrokeColor: '#00AA00',
    authorName: 'Jan de Vries', feedbackEmail: 'jan@example.org', mcpPort: 9555,
    keyboardShortcuts: { 'view.fitPage': ['Ctrl+K'] },
    leftPanelCollapsed: true, symbolScale: 2,
    workspaces: [{ naam: 'Takeoff', layout: { leftPanelCollapsed: true } }],
  });
  await addSet('Walls', '#ff0000');
  await addSet('Floors', '#0000ff');
}

test('the export holds the running state, without what is private', async () => {
  await setUpUser();
  const text = await app.currentProfileText();
  const profile = JSON.parse(text);
  assert.deepEqual(profile.parts, [...PROFILE_PARTS]);
  assert.equal(profile.data.preferences.values.theme, 'dark');
  assert.equal(profile.data.preferences.values.gridSize, 25);
  assert.deepEqual(profile.data.shortcuts.overrides, { 'view.fitPage': ['Ctrl+K'] });
  assert.deepEqual(profile.data.toolSets.sets.map((s) => s.name), ['Walls', 'Floors']);
  assert.deepEqual(profile.data.workspace.workspaces.map((w) => w.name), ['Takeoff']);
  for (const secret of ['Jan de Vries', 'jan@example.org', '9555']) assert.ok(!text.includes(secret), secret);
  assert.ok((await app.currentProfileText({ includeAuthor: true })).includes('Jan de Vries'));
  assert.deepEqual(JSON.parse(await app.currentProfileText({ parts: ['toolSets'] })).parts, ['toolSets']);
});

test('a tool set item in use does not leak its style into the export', async () => {
  await setUpUser();
  const item = store.catalog().sets[0].items[0];
  assert.equal(armToolSetItem(item, state.preferences), true);
  try {
    assert.equal(state.preferences.lineStrokeColor, '#ff0000', 'the overlay of the item');
    const profile = JSON.parse(await app.currentProfileText());
    assert.equal(profile.data.preferences.values.lineStrokeColor, '#00AA00', 'the user\'s own value');
  } finally {
    endToolSetSession();
  }
});

test('merge, replace and restore on a second installation', async () => {
  await setUpUser();
  const text = await app.currentProfileText();
  const read = readProfile(text, { appVersion: '2026.49.2' });
  assert.equal(read.ok, true);

  // Another installation with a setup of its own.
  await resetApp();
  state.preferences.defaultLineWidth = 5;
  state.preferences.gridSize = 40;
  await addSet('Own', '#00ff00');
  await addSet('Walls', '#111111');
  for (const b of await app.listProfileBackups()) localStorage.removeItem(`opds:${b.id}`);
  localStorage.removeItem('opds:opds-profile-backups');
  openDialog('preferences', { tab: 'general' });
  globalThis.__stubCalls = {};

  // Merge: the file's settings are applied, the rest stays; new tool sets
  // are added and the existing one with the same name is kept.
  const merged = await app.importProfile(read.profile, { mode: 'merge' });
  assert.equal(merged.ok, true);
  assert.equal(state.preferences.theme, 'dark');
  assert.equal(state.preferences.gridSize, 25);
  assert.equal(state.preferences.scaleUnitSystem, 'imperial');
  assert.equal(state.preferences.defaultLineWidth, DEFAULT_PREFERENCES.defaultLineWidth, 'in the file with its default value');
  assert.deepEqual(clone(state.preferences.keyboardShortcuts), { 'view.fitPage': ['Ctrl+K'] });
  assert.equal(state.preferences.authorName, 'Colleague', 'the author name is the user\'s own');
  assert.equal(state.preferences.mcpPort, 9777);
  assert.equal(state.preferences.feedbackEmail, '');
  assert.deepEqual(setNames(), ['Own', 'Walls', 'Floors']);
  assert.equal(store.catalog().sets[1].items[0].props.strokeColor, '#111111', 'the existing Walls is kept');
  assert.deepEqual(merged.report.parts.toolSets, { applied: 0, added: 1, kept: 1, removed: 0, skipped: [] });
  assert.ok(merged.backup.entry, 'the state before the import is kept');
  assert.equal((await app.listProfileBackups()).length, 1);
  assert.ok(calls('savePreferences') >= 1, 'the preferences are saved and applied');
  assert.ok(!getDialogs().some((d) => d.name === 'preferences'), 'a Preferences window with old values is closed');
  await settled(() => calls('pasHuidigeLayoutToe') >= 1, 'the panels follow the imported layout');
  await settled(() => calls('setSymboolSchaal') >= 1, 'the symbol scale follows');
  await settled(() => calls('initToolPalette') >= 1 && calls('setPanelVisible') >= 1, 'palette and properties panel follow');
  // the tool sets are stored for the next start
  assert.deepEqual(JSON.parse(localStorage.getItem('opds:toolSets')).sets.map((s) => s.name), ['Own', 'Walls', 'Floors']);

  // Replace: exactly the profile.
  state.preferences.rectStrokeColor = '#abcdef';
  const replaced = await app.importProfile(read.profile, { mode: 'replace' });
  assert.equal(replaced.ok, true);
  assert.deepEqual(setNames(), ['Walls', 'Floors']);
  assert.equal(store.catalog().sets[0].items[0].props.strokeColor, '#ff0000');
  assert.equal(state.preferences.rectStrokeColor, DEFAULT_PREFERENCES.rectStrokeColor);
  assert.equal(state.preferences.authorName, 'Colleague');
  assert.equal(replaced.report.parts.toolSets.removed, 1);
  const list = await app.listProfileBackups();
  assert.equal(list.length, 2);
  assert.ok(Date.parse(list[0].createdAt) >= Date.parse(list[1].createdAt), 'newest first');

  // Restore the state from before the first import.
  const first = list[1];
  const restored = await app.restoreProfileBackup(first.id);
  assert.equal(restored.ok, true);
  assert.deepEqual(setNames(), ['Own', 'Walls']);
  assert.equal(store.catalog().sets[1].items[0].props.strokeColor, '#111111');
  assert.equal(state.preferences.theme, DEFAULT_PREFERENCES.theme);
  assert.equal(state.preferences.gridSize, 40);
  assert.equal(state.preferences.defaultLineWidth, 5);
  assert.deepEqual(clone(state.preferences.keyboardShortcuts), {});
  assert.equal(state.preferences.authorName, 'Colleague');
  const after = await app.listProfileBackups();
  assert.equal(after.length, 3, 'a restore keeps a backup too, so it can be undone');
  assert.equal(after[0].reason, 'restore');

  // And undo the restore.
  const undone = await app.restoreProfileBackup(after[0].id);
  assert.equal(undone.ok, true);
  assert.deepEqual(setNames(), ['Walls', 'Floors']);
  assert.equal(state.preferences.theme, 'dark');
});

test('only the chosen parts are applied', async () => {
  await setUpUser();
  const read = readProfile(await app.currentProfileText());
  await resetApp();
  const r = await app.importProfile(read.profile, { parts: ['toolSets'], mode: 'merge' });
  assert.equal(r.ok, true);
  assert.deepEqual(Object.keys(r.report.parts), ['toolSets']);
  assert.deepEqual(setNames(), ['Walls', 'Floors']);
  assert.equal(state.preferences.theme, DEFAULT_PREFERENCES.theme);
  assert.deepEqual(clone(state.preferences.keyboardShortcuts), {});
});

test('an import ends a tool set item in use, so its overlay is not saved as a preference', async () => {
  await setUpUser();
  const read = readProfile(await app.currentProfileText({ parts: ['preferences'] }));
  await store.useToolSetItem(store.catalog().sets[0].items[0].id); // no document: not started
  const item = store.catalog().sets[0].items[0];
  armToolSetItem(item, state.preferences);
  assert.equal(state.preferences.lineStrokeColor, '#ff0000');
  const r = await app.importProfile(read.profile, { mode: 'replace' });
  assert.equal(r.ok, true);
  assert.equal(state.preferences.lineStrokeColor, '#00AA00');
  assert.equal(store.activeItemId(), null);
});

test('never more than five backups', async () => {
  await setUpUser();
  const read = readProfile(await app.currentProfileText({ parts: ['shortcuts'] }));
  for (let i = 0; i < MAX_BACKUPS + 2; i++) {
    assert.equal((await app.importProfile(read.profile, { mode: 'merge' })).ok, true);
  }
  const list = await app.listProfileBackups();
  assert.equal(list.length, MAX_BACKUPS);
  for (const b of list) assert.ok(localStorage.getItem(`opds:${b.id}`), b.id);
  assert.equal(localStorage.getItem(`opds:${backupSlotId(MAX_BACKUPS + 1)}`), null);
});

test('without a backup nothing is imported', async () => {
  await setUpUser();
  const read = readProfile(await app.currentProfileText());
  await resetApp();
  const before = clone(state.preferences);
  const echt = localStorage.setItem;
  // The browser storage is full and a download is not possible here either.
  localStorage.setItem = (k, v) => {
    if (String(k).includes('profile-backup')) throw new Error('QuotaExceededError');
    return echt(k, v);
  };
  try {
    const r = await app.importProfile(read.profile, { mode: 'replace' });
    assert.equal(r.ok, false);
    assert.equal(r.error, 'backup-failed');
    assert.deepEqual(clone(state.preferences), before);
    assert.deepEqual(setNames(), []);
  } finally {
    localStorage.setItem = echt;
  }
});

test('a full browser storage: the backup is downloaded and the import goes on', async () => {
  await setUpUser();
  const read = readProfile(await app.currentProfileText());
  await resetApp();
  const echt = localStorage.setItem;
  localStorage.setItem = (k, v) => {
    if (String(k).includes('profile-backup')) throw new Error('QuotaExceededError');
    return echt(k, v);
  };
  const downloads = [];
  const doc = globalThis.document;
  const oldCreate = doc.createElement;
  const oldBody = doc.body;
  const oldUrl = [URL.createObjectURL, URL.revokeObjectURL];
  doc.createElement = () => ({ click() { downloads.push(this.download); } });
  doc.body = { appendChild() {}, removeChild() {} };
  URL.createObjectURL = () => 'blob:test';
  URL.revokeObjectURL = () => {};
  try {
    const r = await app.importProfile(read.profile, { mode: 'replace' });
    assert.equal(r.ok, true);
    assert.match(r.backup.downloaded, /^profile-backup-\d{4}-\d{2}-\d{2}\.opdsprofile$/);
    assert.deepEqual(downloads, [r.backup.downloaded]);
    assert.equal(state.preferences.theme, 'dark');
  } finally {
    localStorage.setItem = echt;
    doc.createElement = oldCreate;
    doc.body = oldBody;
    [URL.createObjectURL, URL.revokeObjectURL] = oldUrl;
  }
});

test('a backup that is gone or damaged is reported, nothing changes', async () => {
  await setUpUser();
  assert.deepEqual(await app.restoreProfileBackup('opds-profile-backup-99'), { ok: false, error: 'backup-missing' });
  const read = readProfile(await app.currentProfileText({ parts: ['shortcuts'] }));
  await app.importProfile(read.profile, { mode: 'merge' });
  const [newest] = await app.listProfileBackups();
  localStorage.setItem(`opds:${newest.id}`, '{"format":"something else"}');
  const before = clone(state.preferences);
  assert.deepEqual(await app.restoreProfileBackup(newest.id), { ok: false, error: 'backup-unreadable' });
  assert.deepEqual(clone(state.preferences), before);
});
