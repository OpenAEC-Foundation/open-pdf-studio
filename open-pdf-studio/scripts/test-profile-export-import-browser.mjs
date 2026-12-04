// User profile (#1358) in the running web app: change preferences and add
// two tool sets, export the profile, reset, import it with merge and with
// replace, check the state, check the backups and put the previous profile
// back. Also: an old profile gets the one-time migrations and does not get
// them again after a reload, a profile of a newer version reports what it
// skips, a file that is no profile changes nothing, the Tool Sets panel
// exports all sets to one file and imports several files at once, and the
// desktop contract (dialog, file write, backups in the app data) with mocks.
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-profile-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error',
  server: { host: '127.0.0.1', port: 18471, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const url = `http://127.0.0.1:${server.httpServer.address().port}/`;
  const ready = () => page.waitForSelector('#tool-select', { timeout: 120000 });
  await page.goto(url, { timeout: 120000 });
  await ready();

  // ── Helpers in the page ────────────────────────────────────────────────
  const prefs = (keys) => page.evaluate(async (ks) => {
    const { state } = await import('/js/core/state.ts');
    return Object.fromEntries(ks.map((k) => [k, JSON.parse(JSON.stringify(state.preferences[k] ?? null))]));
  }, keys);
  const toolSets = () => page.evaluate(async () => {
    const store = await import('/js/solid/stores/toolSetsStore.js');
    await store.ensureToolSetsLoaded();
    return store.catalog().sets.map((s) => ({ name: s.name, colors: s.items.map((i) => i.props.strokeColor) }));
  });
  const setPrefs = (values) => page.evaluate(async (v) => {
    const { state } = await import('/js/core/state.ts');
    Object.assign(state.preferences, v);
    (await import('/js/core/preferences.js')).savePreferences();
  }, values);
  const setCatalog = (sets) => page.evaluate(async (list) => {
    const store = await import('/js/solid/stores/toolSetsStore.js');
    await store.replaceToolSetsCatalog({ sets: list.map(([name, color]) => ({
      name, items: [{ name: `${name} line`, type: 'line', props: { strokeColor: color, lineWidth: 3 } }],
    })) });
  }, sets);
  const resetApp = async () => {
    await page.evaluate(async () => (await import('/js/core/preferences.js')).resetPreferencesToDefaults());
    await setCatalog([]);
  };
  const KEYS = ['theme', 'gridSize', 'scaleUnitSystem', 'lineStrokeColor', 'keyboardShortcuts', 'authorName',
    'mcpPort', 'feedbackEmail', 'defaultLineWidth', 'unitsDefaultMetric', 'viewModeDefaultSingle'];

  const dialog = page.locator('.profile-dialog');
  const closeDialog = async () => {
    await page.locator('#profile-close').click();
    await dialog.waitFor({ state: 'detached' });
  };
  const openFromMenu = async (which) => {
    await page.locator('#file-tab').click();
    await page.locator(`#menu-${which}-profile`).click();
    await dialog.waitFor();
  };
  const chooseFile = async (buffer, name = 'team.opdsprofile') => {
    const chooser = page.waitForEvent('filechooser');
    await page.locator('#profile-import-choose').click();
    await (await chooser).setFiles({ name, mimeType: 'application/json', buffer });
  };
  const importFile = async (buffer, { mode = 'merge', untick = [] } = {}) => {
    await page.locator('#profile-tab-import').click();
    await chooseFile(buffer);
    await page.locator('#profile-import-run:not([disabled])').waitFor();
    for (const part of untick) await page.locator(`[data-profile-part="${part}"]`).uncheck();
    await page.locator(`input[name="profile-mode"][value="${mode}"]`).check();
    await page.locator('#profile-import-run').click();
    await page.locator('.profile-result').waitFor();
    return page.locator('.profile-result').innerText();
  };

  // ── A user sets the app up ─────────────────────────────────────────────
  await resetApp();
  await setPrefs({
    theme: 'dark', gridSize: 25, scaleUnitSystem: 'imperial', lineStrokeColor: '#00AA00',
    keyboardShortcuts: { 'view.fitPage': ['Ctrl+K'] },
    authorName: 'Jan de Vries', feedbackEmail: 'jan@example.org', mcpPort: 9555,
  });
  await setCatalog([['Walls', '#ff0000'], ['Floors', '#0000ff']]);

  // ── Export, from the application menu ──────────────────────────────────
  await openFromMenu('export');
  assert.equal(await page.locator('[data-profile-export-part]').count(), 6);
  assert.equal(await page.locator('[data-profile-export-part]:checked').count(), 6, 'every part is ticked by default');
  assert.equal(await page.locator('#profile-export-author').isChecked(), false, 'the author name is not');
  const downloading = page.waitForEvent('download');
  await page.locator('#profile-export-run').click();
  const download = await downloading;
  assert.match(download.suggestedFilename(), /^profile-\d{4}-\d{2}-\d{2}\.opdsprofile$/);
  const bytes = await readFile(await download.path());
  const text = bytes.toString('utf8');
  const profile = JSON.parse(text);
  assert.equal(profile.format, 'open-pdf-studio/profile');
  assert.equal(profile.version, 1);
  assert.deepEqual(profile.parts, ['preferences', 'shortcuts', 'workspace', 'toolSets', 'symbols', 'standards']);
  assert.equal(profile.data.preferences.values.theme, 'dark');
  assert.equal(profile.data.preferences.values.gridSize, 25);
  assert.deepEqual(profile.data.shortcuts.overrides, { 'view.fitPage': ['Ctrl+K'] });
  assert.deepEqual(profile.data.toolSets.sets.map((s) => s.name), ['Walls', 'Floors']);
  for (const secret of ['Jan de Vries', 'jan@example.org', '9555']) {
    assert.ok(!text.includes(secret), `"${secret}" is not in the profile`);
  }
  await closeDialog();

  // ── Another setup: reset, with things of its own ───────────────────────
  await resetApp();
  await setPrefs({ gridSize: 40, defaultLineWidth: 5, authorName: 'Colleague', mcpPort: 9777 });
  await setCatalog([['Own', '#00ff00'], ['Walls', '#111111']]);
  const own = await prefs(KEYS);
  const ownSets = await toolSets();

  // ── Import with merge, from the Preferences window ─────────────────────
  await page.evaluate(async () => (await import('/js/core/preferences.js')).showPreferencesDialog('general'));
  await page.locator('#pref-profile-import').click();
  await dialog.waitFor();
  await chooseFile(bytes);
  await page.locator('#profile-import-run:not([disabled])').waitFor();
  assert.equal(await page.locator('[data-profile-part]').count(), 6);
  assert.match(await dialog.innerText(), new RegExp(profile.appVersion.replace(/\./g, '\\.')), 'the version the file comes from is shown');
  assert.equal(await page.locator('input[name="profile-mode"][value="merge"]').isChecked(), true, 'merge is the default');
  await page.locator('#profile-import-run').click();
  await page.locator('.profile-result').waitFor();
  assert.equal(await page.locator('.preferences-dialog').count(), 0, 'the Preferences window with the old values is closed');

  let now = await prefs(KEYS);
  assert.equal(now.theme, 'dark');
  assert.equal(now.gridSize, 25);
  assert.equal(now.scaleUnitSystem, 'imperial');
  assert.equal(now.lineStrokeColor, '#00AA00');
  assert.deepEqual(now.keyboardShortcuts, { 'view.fitPage': ['Ctrl+K'] });
  assert.equal(now.authorName, 'Colleague', 'the author name stays the user\'s own');
  assert.equal(now.mcpPort, 9777);
  assert.equal(now.feedbackEmail, '');
  assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'dark', 'the theme is applied at once');
  assert.deepEqual(await toolSets(), [
    { name: 'Own', colors: ['#00ff00'] },
    { name: 'Walls', colors: ['#111111'] }, // exists: kept as it is
    { name: 'Floors', colors: ['#0000ff'] }, // new: added
  ]);

  // ── Import with replace ────────────────────────────────────────────────
  await setPrefs({ rectStrokeColor: '#abcdef' });
  await importFile(bytes, { mode: 'replace' });
  now = await prefs([...KEYS, 'rectStrokeColor']);
  assert.equal(now.theme, 'dark');
  assert.equal(now.rectStrokeColor, '#FF0000', 'what the file holds, not the local change');
  assert.equal(now.authorName, 'Colleague');
  assert.equal(now.mcpPort, 9777);
  assert.deepEqual(await toolSets(), [
    { name: 'Walls', colors: ['#ff0000'] },
    { name: 'Floors', colors: ['#0000ff'] },
  ]);

  // ── Only one part ──────────────────────────────────────────────────────
  await setCatalog([]);
  await setPrefs({ theme: 'light' });
  const onlySets = await importFile(bytes, { mode: 'merge', untick: ['preferences', 'shortcuts', 'workspace', 'symbols', 'standards'] });
  assert.equal((await prefs(['theme'])).theme, 'light', 'a part that is not ticked is not imported');
  assert.equal((await toolSets()).length, 2);
  assert.ok(!/Preferences|Voorkeuren/.test(onlySets), 'the result names only the imported part');
  await setPrefs({ theme: 'dark' });

  // ── The backups, and putting the first one back ────────────────────────
  await page.locator('#profile-tab-restore').click();
  await page.locator('[data-profile-backup]').first().waitFor();
  assert.equal(await page.locator('[data-profile-backup]').count(), 3, 'one backup per import');
  // newest first: the last one is the state before the first import
  await page.locator('[data-profile-backup]').last().locator('input').check();
  await page.locator('#profile-restore-run').click();
  await page.locator('.profile-result').waitFor();
  assert.deepEqual(await prefs(KEYS), own, 'the preferences from before the first import are back');
  assert.deepEqual(await toolSets(), ownSets);
  assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'default');
  await page.locator('#profile-tab-restore').click();
  await page.locator('[data-profile-backup]').first().waitFor();
  assert.equal(await page.locator('[data-profile-backup]').count(), 4, 'a restore keeps a backup too');
  await closeDialog();

  // ── It all survives a reload ───────────────────────────────────────────
  await page.reload();
  await ready();
  assert.deepEqual(await prefs(KEYS), own);
  assert.deepEqual(await toolSets(), ownSets);

  // ── An old profile: migrated once, not again after a reload ────────────
  const old = { format: 'open-pdf-studio/profile', version: 1, appVersion: '2026.40.0', data: { preferences: { values: {
    scaleUnitSystem: 'both', paperSizeUnit: 'pt', defaultViewMode: 'continuous', theme: 'deep-forge', angleSnapDegrees: 30,
  } } } };
  await openFromMenu('import');
  await importFile(Buffer.from(JSON.stringify(old)), { mode: 'merge' });
  const MIG = ['scaleUnitSystem', 'paperSizeUnit', 'defaultViewMode', 'theme', 'angleSnapDegrees', 'unitsDefaultMetric', 'viewModeDefaultSingle'];
  const migrated = { scaleUnitSystem: 'metric', paperSizeUnit: 'mm', defaultViewMode: 'single', theme: 'warm-ember',
    angleSnapDegrees: 45, unitsDefaultMetric: true, viewModeDefaultSingle: true };
  assert.deepEqual(await prefs(MIG), migrated);
  // A current profile with the same values as a deliberate choice keeps them.
  const chosen = JSON.parse(JSON.stringify(old));
  Object.assign(chosen.data.preferences.values, { unitsDefaultMetric: true, viewModeDefaultSingle: true, theme: 'dark', angleSnapDegrees: 15 });
  await importFile(Buffer.from(JSON.stringify(chosen)), { mode: 'merge' });
  const deliberate = { scaleUnitSystem: 'both', paperSizeUnit: 'pt', defaultViewMode: 'continuous', theme: 'dark',
    angleSnapDegrees: 15, unitsDefaultMetric: true, viewModeDefaultSingle: true };
  assert.deepEqual(await prefs(MIG), deliberate);
  await closeDialog();
  await page.reload();
  await ready();
  assert.deepEqual(await prefs(MIG), deliberate, 'the next start does not migrate the imported choices again');

  // ── A profile of a newer version: imported, the unknown is listed ──────
  const newer = JSON.parse(text);
  newer.appVersion = '2099.1.0';
  newer.parts.push('holograms');
  newer.data.holograms = { values: { depth: 3 } };
  newer.data.preferences.values.hologramDepth = 12;
  newer.data.preferences.values.gridSize = 33;
  newer.data.preferences.values.mcpPort = 1234;
  await openFromMenu('import');
  await page.locator('#profile-tab-import').click();
  await chooseFile(Buffer.from(JSON.stringify(newer)));
  await page.locator('#profile-import-run:not([disabled])').waitFor();
  assert.equal(await dialog.locator('.profile-warning').count(), 2, 'a newer version and an unknown part are announced');
  await page.locator('#profile-import-run').click();
  await page.locator('.profile-result').waitFor();
  const report = await page.locator('.profile-result').innerText();
  assert.match(report, /hologramDepth/);
  assert.match(report, /mcpPort/);
  assert.match(report, /holograms/);
  now = await prefs(['gridSize', 'mcpPort', 'hologramDepth']);
  assert.deepEqual(now, { gridSize: 33, mcpPort: 9777, hologramDepth: null });

  // ── Files that are no profile change nothing and say why ───────────────
  const before = await prefs(KEYS);
  await page.locator('#profile-tab-import').click();
  for (const bad of [
    Buffer.from('{not json'),
    Buffer.from(JSON.stringify({ format: 'open-pdf-studio/tool-set', version: 1, toolSet: { name: 'X', items: [] } })),
    Buffer.from(JSON.stringify({ ...JSON.parse(text), version: 99 })),
    Buffer.from(''),
  ]) {
    await chooseFile(bad, 'bad.opdsprofile');
    await page.locator('.profile-message-error').waitFor();
    assert.match(await page.locator('.profile-message-error').innerText(), /bad\.opdsprofile/);
    assert.equal(await page.locator('#profile-import-run').isDisabled(), true);
    await page.locator('#profile-tab-import').click(); // clears the message
  }
  assert.deepEqual(await prefs(KEYS), before);
  await closeDialog();

  // ── Tool Sets panel: all sets to one file, several files at once ───────
  await setCatalog([['Walls', '#ff0000'], ['Floors', '#0000ff'], ['Roofs', '#00ffff']]);
  await page.evaluate(async () => (await import('/js/solid/stores/leftPanelStore.js')).switchToLeftPanelTab('tool-sets'));
  await page.locator('#toolsets-export-all').waitFor();
  const allDownload = page.waitForEvent('download');
  await page.locator('#toolsets-export-all').click();
  const allFile = await allDownload;
  assert.equal(allFile.suggestedFilename(), 'tool-sets.opdstools');
  const bundle = await readFile(await allFile.path());
  const bundleData = JSON.parse(bundle.toString('utf8'));
  assert.equal(bundleData.version, 2);
  assert.deepEqual(bundleData.toolSets.map((s) => s.name), ['Walls', 'Floors', 'Roofs']);

  const single = (name, color) => Buffer.from(JSON.stringify({ format: 'open-pdf-studio/tool-set', version: 1,
    toolSet: { name, items: [{ name: `${name} line`, type: 'line', props: { strokeColor: color } }] } }));
  await setCatalog([['Walls', '#111111']]);
  const pickFiles = async (files) => {
    const chooser = page.waitForEvent('filechooser');
    await page.locator('#toolsets-import').click();
    const fc = await chooser;
    assert.equal(fc.isMultiple(), true, 'several files can be selected');
    await fc.setFiles(files);
  };
  // two new sets in two files: no question
  await pickFiles([
    { name: 'doors.opdstools', mimeType: 'application/json', buffer: single('Doors', '#aa0000') },
    { name: 'windows.opdstools', mimeType: 'application/json', buffer: single('Windows', '#00aa00') },
  ]);
  await page.waitForFunction(() => document.querySelectorAll('.toolset-set').length === 3);
  assert.deepEqual((await toolSets()).map((s) => s.name), ['Walls', 'Doors', 'Windows']);
  // the file with all sets: Walls exists, one question for all, keep the existing
  await pickFiles([{ name: 'tool-sets.opdstools', mimeType: 'application/json', buffer: bundle }]);
  await page.locator('input[name="toolset-bulk-choice"][value="skip"]').waitFor();
  assert.equal(await page.locator('input[name="toolset-bulk-choice"][value="skip"]').isChecked(), true);
  assert.deepEqual(await page.locator('.toolset-dialog-names li').allInnerTexts(), ['Walls']);
  await page.locator('.tool-sets-import-dialog .pref-btn-primary').click();
  await page.waitForFunction(() => document.querySelectorAll('.toolset-set').length === 5);
  assert.deepEqual(await toolSets(), [
    { name: 'Walls', colors: ['#111111'] },
    { name: 'Doors', colors: ['#aa0000'] },
    { name: 'Windows', colors: ['#00aa00'] },
    { name: 'Floors', colors: ['#0000ff'] },
    { name: 'Roofs', colors: ['#00ffff'] },
  ]);
  await page.locator('.message-dialog-footer button').first().click(); // the summary
  await page.locator('.message-dialog').waitFor({ state: 'detached' });

  // ── The desktop contract, with controlled mocks: no real files ─────────
  await page.evaluate(() => {
    const files = new Map();
    window.__profileMock = { files, written: [], saveAnswer: null, failWrite: false };
    window.__TAURI__ = {
      core: { invoke: async (cmd, args) => {
        if (cmd === 'save_catalog') { files.set(args.id, args.data); return true; }
        if (cmd === 'load_catalog') return files.has(args.id) ? files.get(args.id) : null;
        if (cmd === 'delete_catalog') return files.delete(args.id);
        return null;
      } },
      dialog: { open: async () => null, save: async () => window.__profileMock.saveAnswer },
      fs: { writeFile: async (p, data) => {
        if (window.__profileMock.failWrite) throw new Error('write denied');
        window.__profileMock.written.push({ path: p, text: new TextDecoder().decode(data) });
      } },
    };
  });
  await openFromMenu('export');
  await page.locator('#profile-export-run').click(); // the save dialog is cancelled
  await page.locator('#profile-export-run:not([disabled])').waitFor();
  assert.equal(await page.locator('.profile-message').count(), 0, 'cancelling is not an error');
  await page.evaluate(() => { window.__profileMock.saveAnswer = 'C:/out/team.opdsprofile'; window.__profileMock.failWrite = true; });
  await page.locator('#profile-export-run').click();
  await page.locator('.profile-message-error').waitFor();
  assert.match(await page.locator('.profile-message-error').innerText(), /write denied/);
  await page.evaluate(() => { window.__profileMock.failWrite = false; });
  await page.locator('#profile-export-run').click();
  await page.locator('.profile-message:not(.profile-message-error)').waitFor();
  const written = await page.evaluate(() => window.__profileMock.written);
  assert.equal(written.length, 1);
  assert.equal(written[0].path, 'C:/out/team.opdsprofile');
  assert.equal(JSON.parse(written[0].text).format, 'open-pdf-studio/profile');
  // On the desktop the backup is a file in the app data, written by save_catalog.
  const desktop = await page.evaluate(async (profileText) => {
    const app = await import('/js/profile/profile-app.js');
    const { readProfile } = await import('/js/profile/profile-model.js');
    const r = await app.importProfile(readProfile(profileText).profile, { parts: ['shortcuts'], mode: 'merge' });
    const list = await app.listProfileBackups();
    return { ok: r.ok, backup: r.backup, list, files: [...window.__profileMock.files.keys()] };
  }, text);
  assert.equal(desktop.ok, true);
  assert.equal(desktop.backup.entry.id, 'opds-profile-backup-1');
  assert.equal(desktop.list.length, 1);
  assert.ok(desktop.files.includes('opds-profile-backup-1') && desktop.files.includes('opds-profile-backups'));

  assert.deepEqual(errors, [], 'no page errors');
  console.log('Profile export, merge, replace, single part, backups and restore, reload, migrations, newer version, invalid files, bulk tool sets and the desktop contract passed.');
} finally {
  await browser?.close();
  await server.close();
  await rm(cache, { recursive: true, force: true });
}
