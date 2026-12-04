// User profile (#1358): the pieces are wired into the app — the window, the
// application menu, the Preferences window, the Tool Sets panel — the code is
// loaded on demand only, an import refreshes what Save in the Preferences
// window refreshes, and every locale has the texts.

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// CRLF → LF: Windows CI checks the sources out with CRLF.
const source = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const LOCALES = new URL('../i18n/locales/', import.meta.url);
const json = (lang, file) => JSON.parse(readFileSync(new URL(`${lang}/${file}`, LOCALES), 'utf8'));
const placeholders = (s) => [...String(s).matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();

/** { 'a.b': text } of every text under an object. */
function flat(obj, prefix = '') {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (v && typeof v === 'object') Object.assign(out, flat(v, `${prefix}${k}.`));
    else out[`${prefix}${k}`] = v;
  }
  return out;
}

test('the profile window is registered, loaded on first use, and a movable base window', () => {
  const host = source('../solid/components/DialogHost.jsx');
  assert.match(host, /const ProfileDialog = lazy\(\(\) => import\('\.\/dialogs\/ProfileDialog\.jsx'\)\);/);
  assert.match(host, /'profile': ProfileDialog,/);
  assert.match(host, /'tool-sets-bulk-import': ToolSetBulkImportDialog,/);
  const dialog = source('../solid/components/dialogs/ProfileDialog.jsx');
  assert.match(dialog, /import Dialog from '\.\.\/Dialog\.jsx'/);
  assert.match(dialog, /<Dialog title=\{t\('profile\.title'\)\} dialogClass="profile-dialog" onClose=\{close\}/);
  for (const action of ['exportProfileToFile', 'pickProfileFile', 'importProfile', 'listProfileBackups', 'restoreProfileBackup']) {
    assert.match(dialog, new RegExp(`\\b${action}\\(`), action);
  }
  for (const mode of ['merge', 'replace']) assert.match(dialog, new RegExp(`'${mode}'`));
});

test('the application menu and the Preferences window open it', () => {
  const menu = source('../solid/components/app-menu/AppMenu.jsx');
  assert.match(menu, /id="menu-export-profile"[^\n]*openDialog\('profile', \{ mode: 'export' \}\)/);
  assert.match(menu, /id="menu-import-profile"[^\n]*openDialog\('profile', \{ mode: 'import' \}\)/);
  const general = source('../solid/components/preferences/GeneralTab.jsx');
  assert.match(general, /id="pref-profile-export"\s+onClick=\{\(\) => openDialog\('profile', \{ mode: 'export' \}\)\}/);
  assert.match(general, /id="pref-profile-import"\s+onClick=\{\(\) => openDialog\('profile', \{ mode: 'import' \}\)\}/);
});

test('the profile code is only loaded with its window, never at start-up', () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const importers = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) {
        if (name !== 'locales' && name !== 'node_modules') walk(full);
        continue;
      }
      if (!/\.(js|jsx|ts)$/.test(name) || /\.test\./.test(name)) continue;
      const text = readFileSync(full, 'utf8');
      if (/from\s+'[^']*\/profile\/profile-[a-z]+\.js'|import\('[^']*\/profile\/profile-[a-z]+\.js'\)|from\s+'\.\/profile-[a-z]+\.js'/.test(text)) {
        importers.push(path.relative(root, full).split(path.sep).join('/'));
      }
    }
  };
  walk(root);
  assert.deepEqual(importers.sort(), ['profile/profile-app.js', 'solid/components/dialogs/ProfileDialog.jsx']);
});

test('the Tool Sets panel exports all sets and imports several files', () => {
  const panel = source('../solid/components/left-panel/panels/ToolSetsPanel.jsx');
  assert.match(panel, /id="toolsets-export-all"[^\n]*title=\{t\('toolSetsBulk\.exportAll'\)\}/);
  assert.match(panel, /onClick=\{\(\) => exportAllToolSets\(\)\}/);
  assert.match(panel, /id="toolsets-import" title=\{t\('toolSets\.importSet'\)\}/);
  const store = source('../solid/stores/toolSetsStore.js');
  assert.match(store, /openFileDialog\(\[TOOL_SET_EXTENSION, 'json', 'xfdf'\], \{ multiple: true \}\)/);
  assert.match(store, /openDialog\('tool-sets-bulk-import', \{ names: existing, total: sets\.length, resolve \}\)/);
  const dialogs = source('../solid/components/dialogs/ToolSetsDialogs.jsx');
  for (const choice of ['skip', 'overwrite', 'keepBoth']) assert.match(dialogs, new RegExp(`\\['${choice}', 'conflict`));
});

test('stored preferences and an imported profile get the same migrations', () => {
  const loader = source('../core/preferences.js');
  assert.match(loader, /migreerGeladenVoorkeuren\(loaded\);/);
  const model = source('./profile-model.js');
  assert.match(model, /const migrated = migreerGeladenVoorkeuren\(\{ \.\.\.raw \}\);/);
  // the flags are never taken from a file
  assert.match(model, /for \(const flag of MIGRATIE_VLAGGEN\) put\(flag, true\);/);
});

test('an import refreshes what Save in the Preferences window refreshes', () => {
  const dialog = source('../solid/components/preferences/PreferencesDialog.jsx');
  const save = dialog.slice(dialog.indexOf('function handleSave()'), dialog.indexOf('async function handleReset()'));
  const modules = [...save.matchAll(/import\('([^']+)'\)/g)].map((m) => m[1].split('/').pop());
  assert.ok(modules.length >= 8, 'handleSave is found');
  const app = source('./profile-app.js');
  for (const name of new Set(modules)) {
    // A profile never changes the AI link: that preference is excluded.
    if (name === 'mcp-koppeling.js') continue;
    assert.ok(app.includes(`/${name}'`), `profile-app.js refreshes ${name}`);
  }
  assert.match(app, /closeDialog\('preferences'\);/);
  assert.match(app, /prefsForStorage\(state\.preferences\)/);
});

test('the browser scenario runs in CI', () => {
  const ci = source('../../../.github/workflows/ci.yml');
  assert.match(ci, /run: node scripts\/test-profile-export-import-browser\.mjs/);
});

test('the window follows the house style: square, default cursor, no animation', () => {
  const css = source('../../styles/dialogs.css');
  const begin = css.indexOf('/* User profile (#1358)');
  assert.ok(begin > 0);
  const block = css.slice(begin, css.indexOf('/* Hyperlink invoegen', begin));
  assert.ok(block.includes('.profile-dialog'));
  for (const m of block.matchAll(/border-radius:\s*([^;]+);/g)) assert.equal(m[1].trim(), '0');
  assert.doesNotMatch(block, /cursor\s*:/, 'the default cursor: nothing is set');
  assert.doesNotMatch(block, /transition|animation/);
  // Right-to-left languages mirror without a rule of their own.
  assert.doesNotMatch(block, /(margin|padding)-(left|right)\s*:|text-align:\s*(left|right)\b/);
});

test('every locale has the texts, with the English placeholders; Dutch is translated', () => {
  const langs = readdirSync(LOCALES);
  assert.equal(langs.length, 40);
  const blocks = (lang) => ({
    ...flat(json(lang, 'dialogs.json').profile, 'dialogs:profile.'),
    ...flat(json(lang, 'properties.json').toolSetsBulk, 'properties:toolSetsBulk.'),
    'appMenu:exportProfile': json(lang, 'appMenu.json').exportProfile,
    'appMenu:importProfile': json(lang, 'appMenu.json').importProfile,
    ...Object.fromEntries(['profile', 'profileHint', 'profileExport', 'profileImport']
      .map((k) => [`preferences:general.${k}`, json(lang, 'preferences.json').general[k]])),
  });
  const en = blocks('en');
  const keys = Object.keys(en).sort();
  assert.ok(keys.length >= 90);
  for (const lang of langs) {
    const texts = blocks(lang);
    assert.deepEqual(Object.keys(texts).sort(), keys, lang);
    for (const key of keys) {
      assert.ok(typeof texts[key] === 'string' && texts[key].trim(), `${lang} ${key} is empty`);
      assert.deepEqual(placeholders(texts[key]), placeholders(en[key]), `${lang} ${key}: placeholders`);
    }
  }
  const nl = blocks('nl');
  const same = keys.filter((k) => nl[k] === en[k]);
  assert.deepEqual(same, [], 'Dutch texts still in English');

  // Every key the window and the store ask for exists.
  const dialog = source('../solid/components/dialogs/ProfileDialog.jsx');
  for (const m of dialog.matchAll(/t\('(profile\.[A-Za-z.]+)'/g)) {
    assert.ok(`dialogs:${m[1]}` in en, `dialogs:${m[1]}`);
  }
  for (const group of ['part', 'partHint', 'summary']) {
    for (const part of ['preferences', 'shortcuts', 'workspace', 'toolSets', 'symbols', 'standards']) {
      assert.ok(`dialogs:profile.${group}.${part}` in en, `${group}.${part}`);
    }
  }
  for (const key of ['errorEmpty', 'errorTooLarge', 'errorNotProfile', 'errorNoParts', 'errorNewerFormat', 'errorFileRead',
    'errorBackup', 'errorBackupMissing', 'errorImport', 'skipUnknown', 'skipExcluded', 'skipInvalid', 'skipOtherPart',
    'skipTooMany', 'tab.export', 'tab.import', 'tab.restore', 'mode.merge', 'mode.replace', 'modeHint.merge', 'modeHint.replace']) {
    assert.ok(`dialogs:profile.${key}` in en, key);
  }
  const store = source('../solid/stores/toolSetsStore.js') + source('../solid/components/dialogs/ToolSetsDialogs.jsx')
    + source('../solid/components/left-panel/panels/ToolSetsPanel.jsx');
  const asked = [...store.matchAll(/tb\('([A-Za-z]+)'/g), ...store.matchAll(/toolSetsBulk\.([A-Za-z]+)/g)].map((m) => m[1]);
  assert.ok(asked.length >= 12);
  for (const key of asked) assert.ok(`properties:toolSetsBulk.${key}` in en, key);
});
