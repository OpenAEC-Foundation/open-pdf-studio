// App binding of the user profile (#1358): collect the current state for an
// export, write and read the file, apply an import to the running app and
// keep a backup of what was there before. The rules (which key belongs to
// which part, what never travels, merge and replace) are in
// profile-model.js; the backups in profile-backups.js.
//
// Loaded on demand (the profile window, the application menu), never at
// start-up.

import { state, getActiveDocument } from '../core/state.js';
import { DEFAULT_PREFERENCES } from '../core/constants.js';
import { savePreferences } from '../core/preferences.js';
import { appVersion } from '../core/app-version.js';
import {
  isTauri, saveFileDialog, openFileDialog, readBinaryFile, writeBinaryFile, downloadBestand,
  loadCatalogFile, saveCatalogFile, deleteCatalogFile, loadCatalogText, saveCatalogText,
} from '../core/platform.js';
import { leesOpslag, schrijfOpslag, verwijderOpslag } from '../core/opslag.js';
import { prefsForStorage } from '../tools/tool-set-session.js';
import { leesLayout, zelfdeLayout } from '../core/werkruimte.js';
import { catalogusOpslagkeuze, isCatalogusVerwijzing } from '../symbols/catalog-opslagkeuze.js';
import { closeDialog } from '../solid/stores/dialogStore.js';
import {
  buildProfile, serializeProfile, readProfile, planImport, profileFileName,
  PROFILE_PARTS, PROFILE_EXTENSION, CATALOG_KEYS,
} from './profile-model.js';
import { createProfileBackups } from './profile-backups.js';

const plainCopy = (v) => JSON.parse(JSON.stringify(v ?? null));
const toolSetsStore = () => import('../solid/stores/toolSetsStore.js');
const encode = (text) => new TextEncoder().encode(text);

// ── The current state ──────────────────────────────────────────────────────

/**
 * What a profile is made of: the user's own preferences (without the
 * temporary overlay of a tool set item in use), the Tool Sets catalog and
 * the content of the downloaded catalogs that are stored as a file.
 */
export async function currentProfileSource() {
  const store = await toolSetsStore();
  await store.ensureToolSetsLoaded();
  const preferences = plainCopy(prefsForStorage(state.preferences)) || {};
  const catalogFiles = {};
  const linework = preferences[CATALOG_KEYS.linework];
  for (const [id, stored] of Object.entries(linework && typeof linework === 'object' ? linework : {})) {
    if (!isCatalogusVerwijzing(stored)) continue;
    try {
      const catalog = await loadCatalogFile(id);
      if (catalog) catalogFiles[id] = catalog;
    } catch (e) {
      console.warn(`Profile: catalog ${id} could not be read and is left out:`, e);
    }
  }
  return { preferences, toolSets: plainCopy(store.catalog()), catalogFiles };
}

/** The text of a profile of the current state. */
export async function currentProfileText({ parts = PROFILE_PARTS, includeAuthor = false } = {}) {
  const source = await currentProfileSource();
  return serializeProfile(buildProfile(source, {
    defaults: DEFAULT_PREFERENCES, parts, includeAuthor, appVersion: appVersion(),
  }));
}

// ── Files ──────────────────────────────────────────────────────────────────

/**
 * Export the chosen parts to a file the user picks (a download in the web
 * version). Returns { ok: true, path }, { ok: false, cancelled: true } or
 * { ok: false, error }.
 */
export async function exportProfileToFile({ parts = PROFILE_PARTS, includeAuthor = false, fileTypeName = 'Profile' } = {}) {
  const path = await saveFileDialog(profileFileName(), [{ name: fileTypeName, extensions: [PROFILE_EXTENSION] }]);
  if (!path) return { ok: false, cancelled: true };
  try {
    const text = await currentProfileText({ parts, includeAuthor });
    if (await writeBinaryFile(path, encode(text)) === false) throw new Error('Write failed');
    return { ok: true, path: String(path) };
  } catch (e) {
    console.error('Profile export failed:', e);
    return { ok: false, error: String(e?.message || e) };
  }
}

/**
 * Let the user pick a profile file and read it. Returns null when nothing
 * was picked, else { name, read } with read from readProfile().
 */
export async function pickProfileFile() {
  let path = await openFileDialog([PROFILE_EXTENSION, 'json']);
  if (Array.isArray(path)) path = path[0];
  if (!path) return null;
  const name = String(path).split(/[\\/]/).pop();
  let text = '';
  try {
    const bytes = await readBinaryFile(path);
    if (bytes) text = new TextDecoder('utf-8').decode(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
  } catch (e) {
    console.error('Profile file not read:', e);
    return { name, read: { ok: false, error: 'file-read' } };
  }
  return { name, read: readProfile(text, { appVersion: appVersion() }) };
}

// ── Backups ────────────────────────────────────────────────────────────────

// Desktop: a file per backup next to the preferences (the catalogs folder of
// the app data). Web: the browser storage of the app.
function backupStorage() {
  if (isTauri()) {
    return {
      read: (id) => loadCatalogText(id),
      write: async (id, text) => { await saveCatalogText(id, text); },
      remove: async (id) => { await deleteCatalogFile(id); },
    };
  }
  return {
    read: async (id) => leesOpslag(id),
    write: async (id, text) => { schrijfOpslag(id, text); },
    remove: async (id) => { verwijderOpslag(id); },
  };
}

const backups = () => createProfileBackups(backupStorage());

/** The kept backups, newest first: [{ id, createdAt, appVersion, reason }]. */
export function listProfileBackups() {
  return backups().list();
}

// The current state as a backup. In the browser the storage can be full:
// older backups make room first, and when even one does not fit the backup
// is handed to the user as a download, so the import can still be undone.
async function keepBackup(reason) {
  const text = await currentProfileText({ parts: PROFILE_PARTS, includeAuthor: false });
  const store = backups();
  let lastError = null;
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      return { entry: await store.add(text, { appVersion: appVersion(), reason }) };
    } catch (e) {
      lastError = e;
      if (isTauri()) break;
      let dropped = false;
      try { dropped = await store.dropOldest(); } catch { dropped = false; }
      if (!dropped) break;
    }
  }
  if (!isTauri()) {
    try {
      const name = profileFileName(new Date(), 'profile-backup');
      if (downloadBestand(name, encode(text)) !== false) return { downloaded: name };
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError || new Error('The backup could not be written');
}

// ── Applying an import ─────────────────────────────────────────────────────

const statusPrefs = () => JSON.stringify([state.preferences.markupStatusSets, state.preferences.activeMarkupStatusSet,
  state.preferences.markupStatuses, state.preferences.showStatusBadges]);
const lengthPrefs = () => `${state.preferences.imperialLengthFormat}|${state.preferences.imperialFractionPrecision}`;

function effectsState() {
  return {
    thinLines: state.preferences.thinLines,
    pageSharpen: state.preferences.pageSharpen,
    layout: leesLayout(state.preferences),
    length: lengthPrefs(),
    status: statusPrefs(),
  };
}

const SYMBOL_PREFS = ['customSymbolGroups', 'disabledSymbolGroups', 'symbolTypeOverrides',
  'symbolLibraryCountry', 'symbolLibraryIndustry'];
const quiet = (what) => (e) => console.warn(`Profile: ${what} not refreshed:`, e);

// What does not follow the preferences by itself. The same steps as Save in
// the Preferences window (PreferencesDialog.jsx, handleSave), plus the
// stores that only read the preferences when they start.
function applyEffects(before, changed) {
  import('../solid/stores/propertiesStore.js').then((m) => {
    m.setPanelVisible(state.preferences.propertiesPanelVisible);
    if (changed.has('collapsedPropSections')) m.hydrateCollapsedSections();
  }).catch(quiet('properties panel'));
  import('../solid/components/ToolPalette.jsx').then((m) => m.initToolPalette()).catch(quiet('tool palette'));
  if (!zelfdeLayout(before.layout, leesLayout(state.preferences))) {
    // Every panel and palette follows the new layout (also the symbol palette).
    import('../ui/panels/werkruimte-toepassen.js').then((m) => m.pasHuidigeLayoutToe()).catch(quiet('layout'));
  } else {
    if (changed.has('paletteTopOrder') || changed.has('paletteBottomOrder')) {
      import('../solid/stores/paletteOrder.js').then((m) => m.initPaletteOrder()).catch(quiet('palette order'));
    }
    if (SYMBOL_PREFS.some((k) => changed.has(k))) {
      import('../solid/stores/symbolStore.js').then((m) => m.initSymbolPalette()).catch(quiet('symbol palette'));
    }
  }
  if (changed.has('symbolScale')) {
    import('../symbols/symbol-scale-store.js').then((m) => m.setSymboolSchaal(state.preferences.symbolScale)).catch(quiet('symbol scale'));
  }
  if (lengthPrefs() !== before.length) {
    import('../annotations/measurement.js').then((m) => m.recalculateAllMeasurements()).catch(quiet('measurements'));
  }
  // Tool defaults, handles, grid and status badges are read when drawing.
  if (getActiveDocument()) {
    import('../annotations/rendering.js').then((m) => {
      if (getActiveDocument()?.viewMode === 'continuous') m.redrawContinuous();
      else m.redrawAnnotations();
    }).catch(quiet('page'));
  }
  if (statusPrefs() !== before.status) {
    import('../ui/panels/annotations-list.js').then((m) => m.updateAnnotationsList()).catch(quiet('annotations list'));
  }
  if (changed.has('reopenAtLastView') && !state.preferences.reopenAtLastView) {
    import('../pdf/last-view-app.js').then((m) => m.forgetAllLastViews()).catch(quiet('last views'));
  }
  if (state.preferences.thinLines !== before.thinLines) {
    import('../pdf/thin-lines.js').then((m) => m.refreshAfterThinLinesChange()).catch(quiet('thin lines'));
  }
  if (state.preferences.pageSharpen !== before.pageSharpen && getActiveDocument()?.pdfDoc) {
    Promise.all([
      import('../pdf/page-bitmap-cache.js'),
      import('../pdf/tile-cache.js'),
      import('../pdf/renderer.js'),
    ]).then(([pbc, tc, renderer]) => {
      pbc.clearAllBitmaps();
      tc.tileCacheClearAll();
      const doc = getActiveDocument();
      if (doc?.viewMode === 'continuous') renderer.renderContinuous();
      else renderer.renderPage(doc?.currentPage || 1);
    }).catch(quiet('page sharpening'));
  }
}

// Downloaded catalogs: registered with the symbol registry and stored the
// way the catalog stores do it (a large linework catalog as a file of its
// own on the desktop). A catalog that cannot be registered is not stored.
async function applyCatalogs(catalogs) {
  const failed = [];
  const lw = catalogs.linework;
  const steel = catalogs.steel;
  if (lw.remove.length || Object.keys(lw.add).length) {
    const m = await import('../symbols/linework-catalog-store.js');
    for (const id of lw.remove) {
      try { await m.removeLineworkCatalog(id); } catch (e) { console.warn(`Profile: catalog ${id} not removed:`, e); }
    }
    const all = { ...(plainCopy(state.preferences[CATALOG_KEYS.linework]) || {}) };
    for (const [id, catalog] of Object.entries(lw.add)) {
      try {
        m.registerLineworkCatalog(id, catalog, { persist: false });
      } catch (e) {
        console.warn(`Profile: catalog ${id} is not usable:`, e);
        failed.push(id);
        continue;
      }
      const hadFile = isCatalogusVerwijzing(all[id]);
      all[id] = catalog;
      if (catalogusOpslagkeuze(JSON.stringify(catalog).length, isTauri()) === 'bestand') {
        try {
          await saveCatalogFile(id, catalog);
          all[id] = { extern: true };
        } catch (e) {
          console.warn(`Profile: catalog ${id} not stored as a file, kept with the preferences:`, e);
        }
      } else if (hadFile) {
        deleteCatalogFile(id);
      }
    }
    if (Object.keys(lw.add).length) state.preferences[CATALOG_KEYS.linework] = all;
  }
  if (steel.remove.length || Object.keys(steel.add).length) {
    const m = await import('../symbols/steel-catalog-store.js');
    for (const id of steel.remove) {
      try { m.removeSteelCatalog(id); } catch (e) { console.warn(`Profile: catalog ${id} not removed:`, e); }
    }
    const all = { ...(plainCopy(state.preferences[CATALOG_KEYS.steel]) || {}) };
    for (const [id, catalog] of Object.entries(steel.add)) {
      try {
        m.registerSteelCatalog(id, catalog, { persist: false });
        all[id] = catalog;
      } catch (e) {
        console.warn(`Profile: catalog ${id} is not usable:`, e);
        failed.push(id);
      }
    }
    if (Object.keys(steel.add).length) state.preferences[CATALOG_KEYS.steel] = all;
  }
  return failed;
}

async function applyPlan(plan) {
  const before = effectsState();
  const changed = new Set([...Object.keys(plan.set), ...plan.remove]);
  for (const key of plan.remove) delete state.preferences[key];
  for (const [key, value] of Object.entries(plan.set)) state.preferences[key] = value;
  const failedCatalogs = await applyCatalogs(plan.catalogs);
  if (plan.toolSets) {
    const store = await toolSetsStore();
    await store.replaceToolSetsCatalog(plan.toolSets);
  }
  // Saves the file and applies theme, language, shortcuts and page background.
  savePreferences();
  applyEffects(before, changed);
  // An open Preferences window holds a copy of the old values and would
  // write them back on Save.
  closeDialog('preferences');
  return failedCatalogs;
}

/**
 * Import the chosen parts of a profile (from readProfile()). The current
 * state is kept as a backup first; without a backup nothing is imported.
 *
 * Returns { ok: true, report, backup } or { ok: false, error: 'backup-failed', detail }.
 * backup is { entry } (kept in the app data) or { downloaded: name } (web,
 * when the browser storage is full).
 */
export async function importProfile(profile, { parts = null, mode = 'merge', includeAuthor = false, reason = 'import' } = {}) {
  const store = await toolSetsStore();
  // A tool set item in use overlays the preferences with its style: end it,
  // so the import works on the user's own values.
  await store.stopActiveItem();
  let backup;
  try {
    backup = await keepBackup(reason);
  } catch (e) {
    console.error('Profile backup failed, nothing imported:', e);
    return { ok: false, error: 'backup-failed', detail: String(e?.message || e) };
  }
  const source = await currentProfileSource();
  const plan = planImport(profile, { preferences: source.preferences, toolSets: source.toolSets }, {
    parts, mode, includeAuthor, defaults: DEFAULT_PREFERENCES,
  });
  const failedCatalogs = await applyPlan(plan);
  for (const id of failedCatalogs) {
    (plan.report.parts.symbols ||= { applied: 0, added: 0, kept: 0, removed: 0, skipped: [] })
      .skipped.push({ key: id, reason: 'invalid' });
  }
  return { ok: true, report: plan.report, backup };
}

/**
 * Put a backup back: every part becomes what the backup holds. The state
 * of this moment is kept as a backup first, so a restore can be undone too.
 * Returns the result of importProfile(), or { ok: false, error:
 * 'backup-missing' | 'backup-unreadable' }.
 */
export async function restoreProfileBackup(id) {
  // Read before anything is written: the new backup may reuse this slot.
  const text = await backups().read(id);
  if (!text) return { ok: false, error: 'backup-missing' };
  const read = readProfile(text, { appVersion: appVersion() });
  if (!read.ok) return { ok: false, error: 'backup-unreadable' };
  return importProfile(read.profile, { mode: 'replace', reason: 'restore' });
}
