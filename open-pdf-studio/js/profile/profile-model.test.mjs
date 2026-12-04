// User profile (#1358), the rules: which preference belongs to which part,
// what never travels, the file, and what an import changes in merge and in
// replace mode. The app binding is tested in profile-app.test.mjs.

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';

// constants.ts under node 20 (CI): the hook takes the types off.
register('../core/app-test-hooks.mjs', import.meta.url);
const { DEFAULT_PREFERENCES } = await import('../core/constants.ts');

const {
  PROFILE_FORMAT, PROFILE_VERSION, PROFILE_EXTENSION, PROFILE_PARTS, EXCLUDED_PREFERENCES, STYLE_PREFIXES,
  MAX_PROFILE_CHARS, partOfPreference, buildProfile, serializeProfile, readProfile, planImport,
  applyPlanToPreferences, skippedOf, profileFileName, compareVersions,
} = await import('./profile-model.js');
const { migreerGeladenVoorkeuren, MIGRATIE_VLAGGEN } = await import('../core/voorkeuren-migratie.js');
const { emptyCatalog } = await import('../annotations/tool-sets.js');

const D = DEFAULT_PREFERENCES;
const clone = (v) => JSON.parse(JSON.stringify(v));
const source = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const toolSet = (name, items = 1, id = `set-${name}`) => ({
  id,
  name,
  items: Array.from({ length: items }, (_, i) => ({
    id: `${id}-item-${i}`, name: `${name} ${i + 1}`, type: 'measureArea',
    props: { strokeColor: '#0000ff', measureUnit: 'm²' }, layer: null, createdAt: '2026-12-01T00:00:00.000Z',
  })),
});

/** A user who changed things in every part. */
function userState() {
  const preferences = {
    ...clone(D),
    // preferences
    theme: 'dark', uiScale: 125, scaleUnitSystem: 'imperial', angleSnapDegrees: 15,
    rectStrokeColor: '#00AA00', measureAreaHatchPattern: 'grid', dynamicMarkupScaling: false,
    // private or of this computer
    authorName: 'Jan de Vries', feedbackEmail: 'jan@example.org', feedbackFullName: 'Jan de Vries',
    mcpEnabled: false, mcpPort: 9555, screenCalibration: { 1.25: 120.5 }, zoomDpi: 96,
    recoveryPostponed: ['C:/werk/plan.pdf'], lastSeenReleaseVersion: '2026.48.30',
    printSettings: { printer: 'Kantoor 3' }, pdfxSettings: { profilePath: 'C:/icc/a.icc' },
    cadImportSettings: { searchPaths: ['C:/fonts'] }, stampTemplateSharedFolder: '\\\\server\\stempels',
    readAloudAllowOnline: true, interceptPrintScreen: true, extensionSources: { x: 'https://example.org' },
    // shortcuts
    keyboardShortcuts: { 'view.fitPage': ['Ctrl+K'], 'file.close': [] },
    // workspace
    leftPanelCollapsed: true, leftPanelTab: 'tool-sets', leftPanelWidth: 300, toolPaletteMode: 'float',
    paletteTopOrder: ['tools'], collapsedPropSections: { appearance: true },
    workspaces: [{ naam: 'Takeoff', layout: { leftPanelCollapsed: false, leftPanelTab: 'tool-sets' } }],
    activeWorkspace: 'Takeoff',
    // symbols
    customSymbolGroups: [{ id: 'own', name: 'Own', symbols: [{ id: 'own-a', name: 'A', svg: '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>' }] }],
    disabledSymbolGroups: ['electrical'], symbolScale: 2, symbolLibraryCountry: 'nl',
    lineworkCatalogs: { small: { families: [{ id: 'f1' }] }, large: { extern: true } },
    steelSectionCatalogs: { steel: { families: [{ id: 'hea' }] } },
    // standards
    customStyleTypes: { line: { thin: { label: 'Dun' } } },
    customStyleTypesExtra: { line: [{ id: 'own-line', label: 'Eigen', props: { lineWidth: 3 } }] },
    markupStatusSets: [{ name: 'Team', statuses: [{ name: 'Check', color: '#ff0000', closed: false }] }],
    activeMarkupStatusSet: 'Team',
    scheduleTemplates: [{ name: 'Walls', groupBy: 'type', filterType: '', filterPage: 0, created: 1 }],
  };
  return {
    preferences,
    toolSets: { version: 1, sets: [toolSet('Walls', 2), toolSet('Floors', 1)] },
    catalogFiles: { large: { families: [{ id: 'big' }] } },
  };
}

const build = (state = userState(), opts = {}) => buildProfile(state, {
  defaults: D, appVersion: '2026.49.2', now: '2026-12-04T10:00:00.000Z', ...opts,
});
const read = (profile, opts) => readProfile(serializeProfile(profile), { appVersion: '2026.49.2', ...opts });
const fresh = () => ({ preferences: clone(D), toolSets: emptyCatalog() });
const plan = (profile, current, opts) => planImport(read(profile).profile, current, { defaults: D, ...opts });

// ── Which preference belongs where ─────────────────────────────────────────

test('every default preference is in a part or deliberately excluded', () => {
  const unknown = Object.keys(D).filter((k) => !partOfPreference(k, D) && !EXCLUDED_PREFERENCES.includes(k));
  assert.deepEqual(unknown, [], 'a new preference must be put in a part of the profile or on the excluded list');
  assert.equal(partOfPreference('theme', D), 'preferences');
  assert.equal(partOfPreference('scaleUnitSystem', D), 'preferences');
  assert.equal(partOfPreference('keyboardShortcuts', D), 'shortcuts');
  assert.equal(partOfPreference('leftPanelWidth', D), 'workspace');
  assert.equal(partOfPreference('workspaces', D), 'workspace');
  assert.equal(partOfPreference('ext_my.plugin_visible', D), 'workspace');
  assert.equal(partOfPreference('customSymbolGroups', D), 'symbols');
  assert.equal(partOfPreference('lineworkCatalogs', D), 'symbols');
  assert.equal(partOfPreference('markupStatusSets', D), 'standards');
  // a tool default written by "Set as default style", not in the defaults
  assert.equal(partOfPreference('measureAreaHatchPattern', D), 'preferences');
  assert.equal(partOfPreference('somethingFromTheFuture', D), null);
  assert.equal(partOfPreference('__proto__', D), null);
});

test('personal and machine-bound preferences are never part of a profile', () => {
  for (const key of ['authorName', 'feedbackEmail', 'feedbackFullName', 'mcpEnabled', 'mcpPort',
    'screenCalibration', 'zoomDpi', 'recoveryPostponed', 'lastSeenReleaseVersion', 'printSettings',
    'pdfxSettings', 'cadImportSettings', 'cadExportSettings', 'stampTemplateSharedFolder', 'drawingSetRoot',
    'extensionSources', 'readAloudAllowOnline', 'interceptPrintScreen', 'dontAskDefaultPdf',
    'approvalRouting', 'sharedReview', 'documentWorkflows', 'spreadsheetBindings']) {
    assert.equal(partOfPreference(key, D), null, key);
    assert.ok(EXCLUDED_PREFERENCES.includes(key), key);
  }
});

test('the tool default prefixes cover every prefix of the style table', () => {
  const table = source('../core/stijl-mapping.js');
  const prefixes = [...table.matchAll(/prefix: '([A-Za-z]+)'/g)].map((m) => m[1]);
  assert.ok(prefixes.length >= 15);
  for (const p of prefixes) assert.ok(STYLE_PREFIXES.includes(p), `prefix ${p}`);
});

// ── Export ─────────────────────────────────────────────────────────────────

test('a profile holds the manifest and every part, without anything private', () => {
  const profile = build();
  assert.equal(profile.format, PROFILE_FORMAT);
  assert.equal(profile.version, PROFILE_VERSION);
  assert.equal(profile.appVersion, '2026.49.2');
  assert.equal(profile.exportedAt, '2026-12-04T10:00:00.000Z');
  assert.deepEqual(profile.parts, [...PROFILE_PARTS]);
  assert.deepEqual(Object.keys(profile.data), [...PROFILE_PARTS]);

  const text = serializeProfile(profile);
  for (const secret of ['Jan de Vries', 'jan@example.org', '9555', 'Kantoor 3', 'C:/icc', 'C:/fonts',
    'C:/werk', 'server', '120.5', '2026.48.30', 'example.org']) {
    assert.ok(!text.includes(secret), `"${secret}" must not be in the file`);
  }
  const values = profile.data.preferences.values;
  assert.equal(values.theme, 'dark');
  assert.equal(values.scaleUnitSystem, 'imperial');
  assert.equal(values.measureAreaHatchPattern, 'grid');
  assert.equal(values.dynamicMarkupScaling, false);
  assert.equal(values.unitsDefaultMetric, true, 'the migration flags say the values are migrated');
  for (const key of Object.keys(values)) assert.equal(partOfPreference(key, D), 'preferences', key);
  assert.ok(!('readAloudAllowOnline' in values) && !('interceptPrintScreen' in values));

  assert.deepEqual(profile.data.shortcuts.overrides, { 'file.close': [], 'view.fitPage': ['Ctrl+K'] });
  assert.equal(profile.data.workspace.layout.leftPanelWidth, 300);
  assert.deepEqual(profile.data.workspace.layout.paletteTopOrder, ['tools']);
  assert.deepEqual(profile.data.workspace.layout.collapsedPropSections, { appearance: true });
  assert.deepEqual(profile.data.workspace.workspaces, [{ name: 'Takeoff', layout: { leftPanelCollapsed: false, leftPanelTab: 'tool-sets' } }]);
  assert.equal(profile.data.workspace.activeWorkspace, 'Takeoff');
  assert.deepEqual(profile.data.toolSets.sets.map((s) => s.name), ['Walls', 'Floors']);
  assert.equal(profile.data.symbols.values.symbolScale, 2);
  assert.equal(profile.data.symbols.values.customSymbolGroups[0].id, 'own');
  // a catalog stored as a file of its own travels with its content
  assert.deepEqual(profile.data.symbols.catalogs.linework, { small: { families: [{ id: 'f1' }] }, large: { families: [{ id: 'big' }] } });
  assert.deepEqual(profile.data.symbols.catalogs.steel, { steel: { families: [{ id: 'hea' }] } });
  assert.equal(profile.data.standards.values.markupStatusSets[0].name, 'Team');
  assert.equal(profile.data.standards.values.customStyleTypesExtra.line[0].id, 'own-line');
});

test('the author name travels only when ticked, and only the chosen parts are written', () => {
  assert.ok(!('authorName' in build().data.preferences.values));
  assert.equal(build(userState(), { includeAuthor: true }).data.preferences.values.authorName, 'Jan de Vries');

  const only = build(userState(), { parts: ['toolSets', 'shortcuts'] });
  assert.deepEqual(only.parts, ['shortcuts', 'toolSets']);
  assert.deepEqual(Object.keys(only.data), ['shortcuts', 'toolSets']);
  assert.ok(!serializeProfile(only).includes('"theme"'));
});

test('a catalog whose file is missing is left out instead of exported as a reference', () => {
  const state = userState();
  state.catalogFiles = {};
  assert.deepEqual(Object.keys(build(state).data.symbols.catalogs.linework), ['small']);
});

test('the file name is safe and dated', () => {
  assert.equal(profileFileName(new Date('2026-12-04T10:00:00Z')), `profile-2026-12-04.${PROFILE_EXTENSION}`);
  assert.equal(profileFileName(new Date('2026-12-04T10:00:00Z'), 'team: A/B'), 'team_ A_B-2026-12-04.opdsprofile');
  assert.equal(profileFileName(new Date('nonsense')), 'profile.opdsprofile');
});

// ── Reading ────────────────────────────────────────────────────────────────

test('a written profile reads back with a summary of every part', () => {
  const r = read(build(userState(), { includeAuthor: true }));
  assert.equal(r.ok, true);
  assert.equal(r.info.appVersion, '2026.49.2');
  assert.equal(r.info.exportedAt, '2026-12-04T10:00:00.000Z');
  assert.equal(r.info.newerApp, false);
  assert.equal(r.info.hasAuthor, true);
  assert.deepEqual(r.info.unknownParts, []);
  assert.deepEqual(r.info.parts.map((p) => p.id), [...PROFILE_PARTS]);
  const summary = Object.fromEntries(r.info.parts.map((p) => [p.id, p.summary]));
  assert.ok(summary.preferences.keys > 150);
  assert.deepEqual(summary.shortcuts, { commands: 2 });
  assert.equal(summary.workspace.workspaces, 1);
  assert.deepEqual(summary.toolSets, { sets: 2, items: 3 });
  assert.deepEqual(summary.symbols, { groups: 1, catalogs: 3 });
  assert.deepEqual(summary.standards, { styleTypes: 2, statusSets: 1, scheduleTemplates: 1 });
  // CRLF and a BOM from another system still read
  assert.equal(readProfile(`\uFEFF${serializeProfile(build()).replace(/\n/g, '\r\n')}`).ok, true);
});

test('files that are no profile are refused with a reason', () => {
  const good = build();
  const bad = (mut) => { const d = clone(good); mut(d); return JSON.stringify(d); };
  const cases = [
    ['', 'empty'],
    ['  \n', 'empty'],
    [null, 'empty'],
    ['{not json', 'not-json'],
    ['[]', 'wrong-format'],
    ['"text"', 'wrong-format'],
    [JSON.stringify({ format: 'open-pdf-studio/tool-set', version: 1, toolSet: {} }), 'wrong-format'],
    [bad((d) => { d.version = '1'; }), 'wrong-format'],
    [bad((d) => { d.version = 0; }), 'wrong-format'],
    [bad((d) => { d.data = []; }), 'wrong-format'],
    [bad((d) => { d.version = PROFILE_VERSION + 1; }), 'newer-format'],
    [bad((d) => { d.data = {}; }), 'no-parts'],
    [bad((d) => { d.data = { somethingNew: { a: 1 } }; }), 'no-parts'],
    [bad((d) => { d.data = { preferences: 'nope', toolSets: { sets: 'nope' } }; }), 'no-parts'],
    ['x'.repeat(MAX_PROFILE_CHARS + 1), 'too-large'],
  ];
  for (const [text, error] of cases) {
    const r = readProfile(text);
    assert.equal(r.ok, false, error);
    assert.equal(r.error, error, String(text).slice(0, 60));
  }
});

test('a profile of a newer app version reads; what this version does not know is reported', () => {
  const profile = build();
  profile.appVersion = '2027.3.0';
  profile.parts.push('holograms');
  profile.data.holograms = { values: { depth: 3 } };
  profile.data.preferences.values.hologramDepth = 12;
  profile.data.preferences.values.theme = 'dark';
  const r = read(profile);
  assert.equal(r.ok, true);
  assert.equal(r.info.newerApp, true);
  assert.deepEqual(r.info.unknownParts, ['holograms']);
  assert.ok(!r.info.parts.some((p) => p.id === 'holograms'));

  const p = planImport(r.profile, fresh(), { defaults: D });
  assert.equal(p.set.theme, 'dark');
  assert.ok(!('hologramDepth' in p.set));
  assert.deepEqual(skippedOf(p.report).filter((s) => s.key === 'hologramDepth'),
    [{ part: 'preferences', key: 'hologramDepth', reason: 'unknown' }]);
});

test('versions compare on their numbers', () => {
  assert.equal(compareVersions('2026.49.2', '2026.49.2'), 0);
  assert.equal(compareVersions('2026.50.0', '2026.49.9'), 1);
  assert.equal(compareVersions('2026.9.0', '2026.49.2'), -1);
  assert.equal(compareVersions('2026.49.2-nightly.20261204.abc', '2026.49.2'), 0);
  assert.equal(compareVersions('', '2026.49.2'), -1);
});

// ── Import: preferences ────────────────────────────────────────────────────

test('merge applies only the settings the file names', () => {
  const current = fresh();
  current.preferences.gridSize = 25;
  current.preferences.rectStrokeColor = '#123456';
  const profile = build({ preferences: { theme: 'blue', uiScale: 150 }, toolSets: emptyCatalog() }, { parts: ['preferences'] });
  const p = plan(profile, current, { mode: 'merge' });
  const next = applyPlanToPreferences(current.preferences, p);
  assert.equal(next.theme, 'blue');
  assert.equal(next.uiScale, 150);
  assert.equal(next.gridSize, 25, 'not in the file: stays');
  assert.equal(next.rectStrokeColor, '#123456');
  assert.deepEqual(p.remove, []);
  assert.equal(p.report.parts.preferences.applied, 2);
  assert.equal(p.toolSets, null);
});

test('replace puts every setting the file does not name back to its default', () => {
  const current = fresh();
  current.preferences.gridSize = 25;
  current.preferences.measureAreaHatchPattern = 'grid'; // a tool default without a default value
  current.preferences.authorName = 'Piet';
  current.preferences.mcpPort = 9555;
  current.preferences.leftPanelWidth = 444; // another part: untouched
  const profile = build({ preferences: { theme: 'blue' }, toolSets: emptyCatalog() }, { parts: ['preferences'] });
  const p = plan(profile, current, { mode: 'replace' });
  const next = applyPlanToPreferences(current.preferences, p);
  assert.equal(next.theme, 'blue');
  assert.equal(next.gridSize, D.gridSize);
  assert.ok(!('measureAreaHatchPattern' in next));
  assert.equal(next.authorName, 'Piet', 'never touched by a profile');
  assert.equal(next.mcpPort, 9555);
  assert.equal(next.leftPanelWidth, 444);
});

test('private keys in a file are never applied, whatever the mode', () => {
  const profile = build({ preferences: { theme: 'blue' }, toolSets: emptyCatalog() }, { parts: ['preferences'] });
  Object.assign(profile.data.preferences.values, {
    mcpEnabled: true, mcpPort: 1234, feedbackEmail: 'x@example.org', readAloudAllowOnline: true,
    interceptPrintScreen: true, stampTemplateSharedFolder: '\\\\evil\\share', printSettings: { printer: 'X' },
    authorName: 'Someone Else',
  });
  for (const mode of ['merge', 'replace']) {
    const current = fresh();
    current.preferences.authorName = 'Me';
    const p = plan(profile, current, { mode });
    const next = applyPlanToPreferences(current.preferences, p);
    assert.equal(next.mcpPort, D.mcpPort, mode);
    assert.equal(next.mcpEnabled, D.mcpEnabled, mode);
    assert.equal(next.feedbackEmail, '', mode);
    assert.equal(next.readAloudAllowOnline, false, mode);
    assert.equal(next.interceptPrintScreen, false, mode);
    assert.ok(!('stampTemplateSharedFolder' in next), mode);
    assert.equal(next.printSettings, null, mode);
    assert.equal(next.authorName, 'Me', 'the author name only on request');
    const reasons = Object.fromEntries(skippedOf(p.report).map((s) => [s.key, s.reason]));
    assert.equal(reasons.mcpPort, 'excluded');
    assert.equal(reasons.stampTemplateSharedFolder, 'excluded');
    assert.ok(!('authorName' in reasons), 'leaving the author name is a choice, not a problem');
  }
  const withAuthor = plan(profile, fresh(), { includeAuthor: true });
  assert.equal(withAuthor.set.authorName, 'Someone Else');
});

test('a value of the wrong kind is skipped and reported, never applied', () => {
  const profile = build({ preferences: { theme: 'blue' }, toolSets: emptyCatalog() }, { parts: ['preferences'] });
  Object.assign(profile.data.preferences.values, {
    uiScale: '150', enableGridSnap: 'yes', gridSize: null, theme: { evil: true }, rectStrokeColor: ['#fff'],
    measureAreaHatchScale: { a: 1 }, defaultLineWidth: 3,
  });
  const p = plan(profile, fresh());
  assert.deepEqual(p.set.defaultLineWidth, 3);
  for (const key of ['uiScale', 'enableGridSnap', 'gridSize', 'theme', 'rectStrokeColor', 'measureAreaHatchScale']) {
    assert.ok(!(key in p.set), key);
    assert.ok(skippedOf(p.report).some((s) => s.key === key && s.reason === 'invalid'), key);
  }
});

test('a file cannot reach the prototype of the preferences', () => {
  const text = serializeProfile(build({ preferences: { theme: 'blue' }, toolSets: emptyCatalog() }, { parts: ['preferences', 'symbols'] }))
    .replace('"theme": "blue"', '"theme": "blue", "__proto__": { "polluted": true }, "constructor": { "prototype": { "polluted": true } }');
  const r = readProfile(text);
  assert.equal(r.ok, true);
  const p = planImport(r.profile, fresh(), { defaults: D });
  const next = applyPlanToPreferences(fresh().preferences, p);
  assert.equal(({}).polluted, undefined);
  assert.equal(Object.getPrototypeOf(next), Object.prototype);
  assert.equal(Object.getPrototypeOf(p.set), Object.prototype);
  assert.ok(!Object.prototype.hasOwnProperty.call(p.set, '__proto__'));
  assert.ok(!Object.prototype.hasOwnProperty.call(p.set, 'constructor'));
});

// ── Import: the one-time migrations ────────────────────────────────────────

/** What the app does with the stored preferences at the next start. */
const afterRestart = (prefs) => migreerGeladenVoorkeuren(clone(prefs));

function importPreferences(values, current = fresh(), mode = 'merge') {
  const profile = build({ preferences: {}, toolSets: emptyCatalog() }, { parts: ['preferences'] });
  profile.data.preferences.values = values;
  const p = plan(profile, current, { mode });
  return { p, next: applyPlanToPreferences(current.preferences, p) };
}

test('an old profile gets the same migrations as old stored preferences', () => {
  // written before the unit and page layout migrations: no flags
  const { next } = importPreferences({
    scaleUnitSystem: 'both', paperSizeUnit: 'pt', defaultViewMode: 'continuous',
    theme: 'deep-forge', angleSnapDegrees: 30, measureDistStartHead: 'closed', textboxFontSize: 14,
  });
  assert.equal(next.scaleUnitSystem, 'metric');
  assert.equal(next.paperSizeUnit, 'mm');
  assert.equal(next.defaultViewMode, 'single');
  assert.equal(next.theme, 'warm-ember');
  assert.equal(next.angleSnapDegrees, 45);
  assert.equal(next.measureDistStartHead, 'openCircle');
  assert.equal(next.textboxFontSize, 8);
  for (const flag of MIGRATIE_VLAGGEN) assert.equal(next[flag], true, flag);
  assert.deepEqual(afterRestart(next), next, 'the next start changes nothing more');
});

test('a deliberate choice in a current profile is kept, also over a restart', () => {
  const { next } = importPreferences({
    scaleUnitSystem: 'both', paperSizeUnit: 'pt', defaultViewMode: 'book',
    unitsDefaultMetric: true, viewModeDefaultSingle: true,
  });
  assert.equal(next.scaleUnitSystem, 'both');
  assert.equal(next.paperSizeUnit, 'pt');
  assert.equal(next.defaultViewMode, 'book');
  assert.deepEqual(afterRestart(next), next, 'not migrated once more at the next start');
});

test('a profile cannot switch the migration flags off', () => {
  for (const mode of ['merge', 'replace']) {
    const current = fresh();
    current.preferences.scaleUnitSystem = 'both'; // the user's own deliberate choice
    const { next } = importPreferences({ theme: 'dark', unitsDefaultMetric: false, viewModeDefaultSingle: false }, current, mode);
    for (const flag of MIGRATIE_VLAGGEN) assert.equal(next[flag], true, `${mode} ${flag}`);
    if (mode === 'merge') {
      assert.equal(next.scaleUnitSystem, 'both', 'a key the file does not name stays');
      assert.equal(afterRestart(next).scaleUnitSystem, 'both');
    }
  }
});

test('a migration never adds a setting the file did not name', () => {
  const current = fresh();
  current.preferences.scaleUnitSystem = 'imperial';
  current.preferences.paperSizeUnit = 'in';
  current.preferences.defaultViewMode = 'facing';
  // an old, partial profile: no flags, none of the migrated keys
  const { p, next } = importPreferences({ gridSize: 20 }, current);
  assert.deepEqual(Object.keys(p.set), ['gridSize']);
  assert.equal(next.scaleUnitSystem, 'imperial');
  assert.equal(next.paperSizeUnit, 'in');
  assert.equal(next.defaultViewMode, 'facing');
});

test('an unknown page layout becomes single page, as at start-up', () => {
  const { next } = importPreferences({ defaultViewMode: 'carousel', viewModeDefaultSingle: true });
  assert.equal(next.defaultViewMode, 'single');
});

// ── Import: shortcuts, workspace ───────────────────────────────────────────

test('shortcuts: replace takes the set of the file, merge keeps own changes of other commands', () => {
  const profile = build({ preferences: { keyboardShortcuts: { 'view.fitPage': ['Ctrl+K'], 'tool.line': ['L'] } }, toolSets: emptyCatalog() }, { parts: ['shortcuts'] });
  const current = fresh();
  current.preferences.keyboardShortcuts = { 'tool.arrow': ['Ctrl+K'], 'tool.hand': ['Shift+V'], 'tool.line': ['Q'] };

  const replaced = plan(profile, current, { mode: 'replace' });
  assert.deepEqual(replaced.set.keyboardShortcuts, { 'tool.line': ['L'], 'view.fitPage': ['Ctrl+K'] });
  assert.equal(replaced.report.parts.shortcuts.removed, 2);

  const merged = plan(profile, current, { mode: 'merge' });
  assert.deepEqual(merged.set.keyboardShortcuts, {
    'tool.arrow': [], // its combination is taken by the file
    'tool.hand': ['Shift+V'],
    'tool.line': ['L'],
    'view.fitPage': ['Ctrl+K'],
  });
  // unusable shortcuts in a file never arrive
  profile.data.shortcuts.overrides = { 'bad id!!': ['Ctrl+K'], 'view.zoomIn': ['NotAKey+'], 'view.zoomOut': 'Ctrl+M' };
  assert.deepEqual(plan(profile, fresh(), { mode: 'replace' }).set.keyboardShortcuts, { 'view.zoomIn': [] });
});

test('workspace: merge applies the layout in the file and adds new named workspaces', () => {
  const profile = build(userState(), { parts: ['workspace'] });
  const current = fresh();
  current.preferences.workspaces = [
    { naam: 'takeoff', layout: { leftPanelCollapsed: true } },
    { naam: 'Review', layout: { leftPanelTab: 'annotations' } },
  ];
  current.preferences.activeWorkspace = 'Review';
  profile.data.workspace.workspaces.push({ name: 'Drawing', layout: { toolPaletteMode: 'docked-right', evil: '<script>' } });
  profile.data.workspace.layout.leftPanelWidth = 99999; // out of range
  profile.data.workspace.layout.notALayoutKey = true;

  const p = plan(profile, current, { mode: 'merge' });
  const next = applyPlanToPreferences(current.preferences, p);
  assert.equal(next.leftPanelCollapsed, true);
  assert.equal(next.toolPaletteMode, 'float');
  assert.equal(next.leftPanelWidth, null, 'an unusable value is skipped');
  assert.deepEqual(next.collapsedPropSections, { appearance: true });
  assert.deepEqual(next.workspaces.map((w) => w.naam), ['takeoff', 'Review', 'Drawing']);
  assert.deepEqual(next.workspaces[0].layout, { leftPanelCollapsed: true }, 'an existing workspace is kept');
  assert.deepEqual(next.workspaces[2].layout, { toolPaletteMode: 'docked-right' });
  assert.equal(next.activeWorkspace, 'Review');
  assert.equal(p.report.parts.workspace.added, 1);
  assert.equal(p.report.parts.workspace.kept, 1);
  const reasons = Object.fromEntries(skippedOf(p.report).map((s) => [s.key, s.reason]));
  assert.equal(reasons.leftPanelWidth, 'invalid');
  assert.equal(reasons.notALayoutKey, 'unknown');
});

test('workspace: replace makes the layout and the named workspaces those of the file', () => {
  const profile = build(userState(), { parts: ['workspace'] });
  const current = fresh();
  current.preferences.propertiesPanelCollapsed = true; // not in the file's layout? it is: every fixed key is
  current.preferences.paletteBottomOrder = ['symbols']; // not in the file
  current.preferences.workspaces = [{ naam: 'Review', layout: {} }];
  current.preferences.activeWorkspace = 'Review';
  delete profile.data.workspace.layout.propertiesPanelCollapsed;

  const p = plan(profile, current, { mode: 'replace' });
  const next = applyPlanToPreferences(current.preferences, p);
  assert.equal(next.propertiesPanelCollapsed, D.propertiesPanelCollapsed, 'a fixed key the file does not name gets its default');
  assert.ok(!('paletteBottomOrder' in next));
  assert.deepEqual(next.paletteTopOrder, ['tools']);
  assert.deepEqual(next.workspaces.map((w) => w.naam), ['Takeoff']);
  assert.equal(next.activeWorkspace, 'Takeoff');
  assert.equal(p.report.parts.workspace.removed, 1);
});

// ── Import: tool sets ──────────────────────────────────────────────────────

test('tool sets: merge adds the sets that are new and keeps the ones that exist', () => {
  const profile = build(userState(), { parts: ['toolSets'] });
  const mine = toolSet('walls', 1, 'my-walls'); // same name, other case and id
  mine.items[0].props.strokeColor = '#111111';
  const current = { preferences: clone(D), toolSets: { version: 1, sets: [mine, toolSet('Own', 1)] } };

  const p = plan(profile, current, { mode: 'merge' });
  assert.deepEqual(p.toolSets.sets.map((s) => s.name), ['walls', 'Own', 'Floors']);
  assert.equal(p.toolSets.sets[0].items[0].props.strokeColor, '#111111', 'the existing set is kept as it is');
  assert.deepEqual(p.report.parts.toolSets, { applied: 0, added: 1, kept: 1, removed: 0, skipped: [] });
  assert.deepEqual(p.set, {});

  // a second import of the same file adds nothing
  const again = plan(profile, { preferences: clone(D), toolSets: p.toolSets }, { mode: 'merge' });
  assert.equal(again.toolSets, null);
  assert.equal(again.report.parts.toolSets.kept, 2);
});

test('tool sets: a set with the id of an existing set is kept too, and item ids stay unique', () => {
  const profile = build({ preferences: {}, toolSets: { version: 1, sets: [toolSet('Renamed', 1, 'set-Own'), toolSet('New', 2, 'set-Own2')] } }, { parts: ['toolSets'] });
  // the new set carries item ids that are already in use
  profile.data.toolSets.sets[1].items[0].id = 'set-Own-item-0';
  const current = { preferences: clone(D), toolSets: { version: 1, sets: [toolSet('Own', 1)] } };
  const p = plan(profile, current, { mode: 'merge' });
  assert.deepEqual(p.toolSets.sets.map((s) => s.name), ['Own', 'New']);
  const ids = p.toolSets.sets.flatMap((s) => s.items.map((i) => i.id));
  assert.equal(new Set(ids).size, ids.length);
});

test('tool sets: replace makes the catalog exactly that of the file', () => {
  const profile = build(userState(), { parts: ['toolSets'] });
  const current = { preferences: clone(D), toolSets: { version: 1, sets: [toolSet('Walls', 5, 'mine'), toolSet('Own', 1)] } };
  const p = plan(profile, current, { mode: 'replace' });
  assert.deepEqual(p.toolSets.sets.map((s) => [s.name, s.items.length]), [['Walls', 2], ['Floors', 1]]);
  assert.equal(p.report.parts.toolSets.removed, 1, 'Own is not in the file');
});

test('tool sets: what a file cannot hold is dropped, not imported', () => {
  const profile = build(userState(), { parts: ['toolSets'] });
  profile.data.toolSets.sets = [
    { name: 'Good', items: [
      { type: 'line', name: 'Line', props: { strokeColor: '#ff0000', startX: 5, points: [{ x: 1, y: 2 }], id: 'evil' } },
      { type: 'futureTool', name: 'Later', props: {} },
      'not an item',
    ] },
    { name: '', items: [] },
    'not a set',
  ];
  const p = plan(profile, fresh(), { mode: 'replace' });
  assert.equal(p.toolSets.sets.length, 1);
  assert.deepEqual(p.toolSets.sets[0].items.map((i) => i.type), ['line']);
  assert.deepEqual(p.toolSets.sets[0].items[0].props, { strokeColor: '#ff0000' });
});

// ── Import: symbols and standards ──────────────────────────────────────────

test('symbols: drawings from a file are cleaned like a downloaded symbol', () => {
  const profile = build(userState(), { parts: ['symbols'] });
  profile.data.symbols.values.customSymbolGroups = [
    { id: 'team', name: 'Team', symbols: [
      { id: 'ok', name: 'Ok', svg: '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>' },
      { id: 'evil', name: 'Evil', svg: '<svg viewBox="0 0 10 10" onload="alert(1)"><script>alert(1)</script><rect width="10" height="10"/></svg>' },
      'not a symbol',
    ] },
    { name: 'no id' },
    'not a group',
  ];
  profile.data.symbols.values.symbolTypeOverrides = {
    sym_ok: { svg: '<svg viewBox="0 0 4 4"><rect width="4" height="4"/></svg>', name: 'Edited' },
    sym_bad: { svg: 5 },
  };
  const p = plan(profile, fresh(), { mode: 'replace' });
  const text = JSON.stringify(p.set);
  assert.ok(!/script|onload|alert/i.test(text), 'nothing that can run arrives');
  assert.deepEqual(p.set.customSymbolGroups.map((g) => g.id), ['team']);
  assert.ok(p.set.customSymbolGroups[0].symbols.some((s) => s.id === 'ok'));
  assert.deepEqual(Object.keys(p.set.symbolTypeOverrides), ['sym_ok']);
});

test('symbols: merge adds new groups and catalogs, the file wins for plain settings', () => {
  const profile = build(userState(), { parts: ['symbols'] });
  const current = fresh();
  current.preferences.customSymbolGroups = [{ id: 'own', name: 'Mine, edited', symbols: [] }, { id: 'local', name: 'Local', symbols: [] }];
  current.preferences.symbolScale = 5;
  current.preferences.lineworkCatalogs = { small: { families: [{ id: 'mine' }] } };
  profile.data.symbols.values.customSymbolGroups.push({ id: 'team', name: 'Team', symbols: [] });

  const p = plan(profile, current, { mode: 'merge' });
  assert.deepEqual(p.set.customSymbolGroups.map((g) => [g.id, g.name]), [['own', 'Mine, edited'], ['local', 'Local'], ['team', 'Team']]);
  assert.equal(p.set.symbolScale, 2);
  assert.deepEqual(p.set.disabledSymbolGroups, ['electrical']);
  assert.deepEqual(Object.keys(p.catalogs.linework.add), ['large'], 'a catalog that is already there is kept');
  assert.deepEqual(p.catalogs.linework.remove, []);
  assert.deepEqual(Object.keys(p.catalogs.steel.add), ['steel']);
  assert.ok(!('lineworkCatalogs' in p.set), 'catalogs are stored by the catalog stores');
});

test('symbols: replace removes the catalogs and groups that are not in the file', () => {
  const profile = build(userState(), { parts: ['symbols'] });
  const current = fresh();
  current.preferences.customSymbolGroups = [{ id: 'local', name: 'Local', symbols: [] }];
  current.preferences.lineworkCatalogs = { old: { families: [] }, small: { families: [] } };
  current.preferences.parametricSymbolDefaults = { door: { width: 900 } };
  // a reference to a file is no catalog
  profile.data.symbols.catalogs.linework.ref = { extern: true };
  profile.data.symbols.catalogs.linework['../../evil'] = { families: [] };

  const p = plan(profile, current, { mode: 'replace' });
  assert.deepEqual(p.set.customSymbolGroups.map((g) => g.id), ['own']);
  assert.deepEqual(p.set.parametricSymbolDefaults, {});
  assert.deepEqual(Object.keys(p.catalogs.linework.add).sort(), ['large', 'small']);
  assert.deepEqual(p.catalogs.linework.remove, ['old']);
});

test('standards: merge adds what is new by name, replace takes the file', () => {
  const profile = build(userState(), { parts: ['standards'] });
  const current = fresh();
  current.preferences.customStyleTypes = { line: { thin: { label: 'Mine' } } };
  current.preferences.markupStatusSets = [{ name: 'team', statuses: [{ name: 'Mine', color: '#00ff00', closed: true }] }];
  current.preferences.activeMarkupStatusSet = 'team';
  current.preferences.scheduleTemplates = [{ name: 'Walls', groupBy: 'mine' }, { name: 'Own', groupBy: 'x' }];
  profile.data.standards.values.customStyleTypes.line.thick = { label: 'Dik' };
  profile.data.standards.values.markupStatusSets.push({ name: 'Site', statuses: [{ name: 'Open', color: '#0000ff' }] });
  profile.data.standards.values.somethingElse = 1;

  const merged = plan(profile, current, { mode: 'merge' });
  const next = applyPlanToPreferences(current.preferences, merged);
  assert.deepEqual(next.customStyleTypes.line, { thin: { label: 'Mine' }, thick: { label: 'Dik' } });
  assert.deepEqual(next.customStyleTypesExtra.line.map((e) => e.id), ['own-line']);
  assert.deepEqual(next.markupStatusSets.map((s) => s.name), ['team', 'Site']);
  assert.equal(next.markupStatusSets[0].statuses[0].name, 'Mine');
  assert.equal(next.activeMarkupStatusSet, 'team');
  assert.deepEqual(next.scheduleTemplates.map((t) => [t.name, t.groupBy]), [['Walls', 'mine'], ['Own', 'x']]);
  assert.ok(skippedOf(merged.report).some((s) => s.key === 'somethingElse' && s.reason === 'unknown'));

  const replaced = applyPlanToPreferences(current.preferences, plan(profile, current, { mode: 'replace' }));
  assert.deepEqual(replaced.customStyleTypes.line, { thin: { label: 'Dun' }, thick: { label: 'Dik' } });
  assert.deepEqual(replaced.markupStatusSets.map((s) => s.name), ['Team', 'Site']);
  assert.equal(replaced.activeMarkupStatusSet, 'Team');
  assert.deepEqual(replaced.scheduleTemplates.map((t) => t.name), ['Walls']);
});

// ── The whole ──────────────────────────────────────────────────────────────

test('only the chosen parts are imported', () => {
  const profile = build();
  const p = plan(profile, fresh(), { parts: ['toolSets'], mode: 'replace' });
  assert.deepEqual(Object.keys(p.report.parts), ['toolSets']);
  assert.deepEqual(p.set, {});
  assert.deepEqual(p.remove, []);
  assert.equal(p.toolSets.sets.length, 2);
  assert.deepEqual(p.catalogs.linework.add, {});
});

test('export, reset, replace: a fresh installation ends up with the same profile', () => {
  const state = userState();
  const profile = build(state);
  const target = fresh();
  const p = plan(profile, target, { mode: 'replace' });
  const next = applyPlanToPreferences(target.preferences, p);
  // The catalogs come back through the catalog stores.
  next.lineworkCatalogs = { ...p.catalogs.linework.add };
  next.steelSectionCatalogs = { ...p.catalogs.steel.add };
  const again = buildProfile({ preferences: next, toolSets: p.toolSets, catalogFiles: {} }, {
    defaults: D, appVersion: '2026.49.2', now: '2026-12-04T10:00:00.000Z',
  });
  assert.deepEqual(again, profile);
  // and what is private on the target stayed what it was
  assert.equal(next.authorName, D.authorName);
  assert.equal(next.mcpPort, D.mcpPort);
});

test('importing a profile into the state it was made from changes nothing', () => {
  const state = userState();
  for (const mode of ['merge', 'replace']) {
    const p = plan(build(state), { preferences: clone(state.preferences), toolSets: clone(state.toolSets) }, { mode });
    assert.deepEqual(p.set, {}, mode);
    assert.deepEqual(p.remove, [], mode);
  }
});

test('damaged content never throws and never changes more than it names', () => {
  const junk = [null, 5, 'text', [], [1, 2], { a: { b: { c: [] } } }, { values: 5 }, { sets: [null, 5, {}] }, true];
  for (const part of PROFILE_PARTS) {
    for (const value of junk) {
      const profile = build();
      profile.data[part] = value;
      const r = read(profile);
      assert.equal(r.ok, true, `${part} ${JSON.stringify(value)}`);
      for (const mode of ['merge', 'replace']) {
        const state = userState();
        const p = planImport(r.profile, { preferences: clone(state.preferences), toolSets: clone(state.toolSets) }, { defaults: D, mode, parts: [part] });
        for (const key of [...Object.keys(p.set), ...p.remove]) {
          assert.ok([part, 'preferences'].includes(partOfPreference(key, D)), `${part} ${mode}: ${key}`);
        }
      }
    }
  }
  // values of every kind inside the parts
  const profile = build();
  profile.data.preferences.values = { theme: 1e400, gridSize: 'x'.repeat(10), nested: { a: [{ b: null }] } };
  profile.data.symbols.values = { customSymbolGroups: 'no', symbolScale: -1, disabledSymbolGroups: [1, 2], parametricSymbolDefaults: [] };
  profile.data.standards.values = { customStyleTypes: [], markupStatusSets: 'x', scheduleTemplates: [5] };
  profile.data.workspace = { layout: { leftPanelTab: '<img onerror=x>', paletteTopOrder: [1], collapsedPropSections: [] }, workspaces: 'x', activeWorkspace: 5 };
  const r = read(profile);
  const p = planImport(r.profile, fresh(), { defaults: D, mode: 'merge', parts: ['preferences', 'workspace', 'symbols', 'standards'] });
  assert.deepEqual(Object.keys(p.set).filter((k) => !MIGRATIE_VLAGGEN.includes(k)), []);
  assert.ok(skippedOf(p.report).length >= 6);
});
