// The profile file (#1358) is an open format: docs/profiel-bestandsformaat.md
// describes it. This test keeps that description equal to the code: the same
// parts, the same list of what never travels, and the example reads without
// anything skipped.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { register } from 'node:module';

register('../core/app-test-hooks.mjs', import.meta.url);
const { DEFAULT_PREFERENCES } = await import('../core/constants.ts');
const {
  PROFILE_FORMAT, PROFILE_VERSION, PROFILE_EXTENSION, PROFILE_PARTS, EXCLUDED_PREFERENCES,
  readProfile, planImport, buildProfile, applyPlanToPreferences, skippedOf,
} = await import('./profile-model.js');
const { emptyCatalog } = await import('../annotations/tool-sets.js');

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const DOC = fs.readFileSync(path.join(repo, 'docs', 'profiel-bestandsformaat.md'), 'utf8').replace(/\r\n/g, '\n');

/** The text of a chapter (## heading) up to the next one. */
function chapter(heading) {
  const begin = DOC.indexOf(`\n## ${heading}\n`);
  assert.ok(begin >= 0, `chapter ${heading}`);
  const end = DOC.indexOf('\n## ', begin + 4);
  return DOC.slice(begin, end < 0 ? undefined : end);
}

/** Every `code` word in column `column` of the table rows of a text. */
function tableCodes(text, column) {
  const out = [];
  for (const r of text.split('\n')) {
    if (!r.startsWith('|') || /^\|\s*-/.test(r)) continue;
    const cell = r.slice(1, -1).split('|')[column] || '';
    for (const m of cell.matchAll(/`([^`]+)`/g)) out.push(m[1]);
  }
  return out;
}

test('format, version and extension are described as they are', () => {
  assert.ok(DOC.includes(`\`"${PROFILE_FORMAT}"\``));
  assert.ok(DOC.includes(`nu \`${PROFILE_VERSION}\``));
  assert.ok(DOC.includes(`\`.${PROFILE_EXTENSION}\``));
});

test('the described parts are exactly the parts of the app', () => {
  assert.deepEqual(tableCodes(chapter('Onderdelen'), 0), [...PROFILE_PARTS]);
});

test('the list of what never travels is exactly the excluded preferences', () => {
  const described = tableCodes(chapter('Wat nooit in een profiel staat'), 0);
  assert.equal(new Set(described).size, described.length, 'no key twice');
  assert.deepEqual([...described].sort(), [...EXCLUDED_PREFERENCES].sort());
});

test('the example reads without anything skipped and exports again with the same content', () => {
  const m = /```json\n([\s\S]*?)\n```/.exec(chapter('Voorbeeld'));
  assert.ok(m, 'a json block');
  const example = JSON.parse(m[1]);
  const r = readProfile(m[1], { appVersion: example.appVersion });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.info.parts.map((p) => p.id), [...PROFILE_PARTS]);
  assert.deepEqual(r.info.unknownParts, []);
  assert.equal(r.info.newerApp, false);

  const current = { preferences: JSON.parse(JSON.stringify(DEFAULT_PREFERENCES)), toolSets: emptyCatalog() };
  const plan = planImport(r.profile, current, { defaults: DEFAULT_PREFERENCES, mode: 'replace' });
  assert.deepEqual(skippedOf(plan.report), [], 'every key of the example is known and usable');
  const next = applyPlanToPreferences(current.preferences, plan);
  for (const [key, value] of Object.entries(example.data.preferences.values)) {
    assert.deepEqual(next[key], value, key);
  }
  assert.deepEqual(next.keyboardShortcuts, example.data.shortcuts.overrides);
  assert.equal(next.workspaces[0].naam, example.data.workspace.workspaces[0].name);
  assert.equal(plan.toolSets.sets[0].name, example.data.toolSets.sets[0].name);
  assert.deepEqual(plan.toolSets.sets[0].items[0].props, example.data.toolSets.sets[0].items[0].props);
  assert.equal(next.customSymbolGroups[0].symbols[0].svg, example.data.symbols.values.customSymbolGroups[0].symbols[0].svg);
  assert.equal(next.markupStatusSets[0].name, 'Team');

  // Exported again, every part of the example is in the file as it was.
  const again = buildProfile({ preferences: next, toolSets: plan.toolSets }, {
    defaults: DEFAULT_PREFERENCES, appVersion: example.appVersion, now: example.exportedAt,
  });
  assert.deepEqual(Object.keys(again), Object.keys(example));
  assert.deepEqual(again.parts, example.parts);
  for (const [key, value] of Object.entries(example.data.preferences.values)) {
    assert.deepEqual(again.data.preferences.values[key], value, key);
  }
  assert.deepEqual(again.data.shortcuts, example.data.shortcuts);
  assert.deepEqual(again.data.workspace.workspaces, example.data.workspace.workspaces);
  assert.equal(again.data.workspace.activeWorkspace, example.data.workspace.activeWorkspace);
  assert.deepEqual(again.data.toolSets, example.data.toolSets);
  assert.deepEqual(again.data.symbols.values.customSymbolGroups, example.data.symbols.values.customSymbolGroups);
  assert.deepEqual(again.data.symbols.catalogs, example.data.symbols.catalogs);
  assert.deepEqual(again.data.standards.values.markupStatusSets, example.data.standards.values.markupStatusSets);
});
