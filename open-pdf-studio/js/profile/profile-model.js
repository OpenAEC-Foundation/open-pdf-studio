// User profile (#1358): the settings of one user in one file, to hand to a
// colleague, to restore on another computer or to put back after an update.
//
// A profile is one JSON document (docs/profiel-bestandsformaat.md):
//
//   {
//     "format": "open-pdf-studio/profile",
//     "version": 1,
//     "app": "Open PDF Studio", "appVersion": "2026.49.2",
//     "exportedAt": "2026-12-04T10:00:00.000Z",
//     "parts": ["preferences", "shortcuts", "workspace", "toolSets", "symbols", "standards"],
//     "data": { "<part>": { ... } }
//   }
//
// Parts:
//   preferences  the settings of the Preferences window and the tool defaults
//   shortcuts    the keyboard shortcuts that differ from the defaults
//   workspace    panel and palette layout, and the named workspaces
//   toolSets     the Tool Sets catalog (all sets with their items)
//   symbols      symbol palette settings, own groups and downloaded catalogs
//   standards    style types, markup status sets and schedule templates
//
// What never travels: personal data (author name unless ticked, feedback
// name and e-mail), what belongs to this computer (AI link, screen
// calibration, default PDF app, installed voices and extensions), what holds
// paths or printer names (print, PDF/X and CAD dialog memory) and state that
// is no setting (recent files, last views, postponed recovery).
//
// Every preference key is on an ALLOWLIST: a key this version does not know
// is left out of an export and reported as skipped by an import, so a profile
// of a newer version imports what this version understands and nothing else.
// Importing only stores data: nothing in a profile is ever run, and symbol
// drawings pass the same sanitizer as a downloaded symbol.
//
// Pure: no app state, no DOM. The app binding is profile-app.js.

import { normalizeWallTypes } from '../plattegrond/wall-type-preferences.js';
import {
  isLayoutSleutel, normaliseerLayout, layoutWijzigingen, normaliseerWerkruimten,
} from '../core/werkruimte.js';
import { sanitizeOverrides } from '../core/keybindings/registry.js';
import { normalizeCatalog, emptyCatalog, newId } from '../annotations/tool-sets.js';
import { saneerSymboolGroepen, saneerTypeOverrides } from '../core/svg-veilig.js';
import { normaliseerStatusSets, normaliseerEigenStatussen } from '../review/status-sets.js';
import { migreerGeladenVoorkeuren, MIGRATIE_VLAGGEN } from '../core/voorkeuren-migratie.js';

export const PROFILE_FORMAT = 'open-pdf-studio/profile';
export const PROFILE_VERSION = 1;
export const PROFILE_EXTENSION = 'opdsprofile';
export const PROFILE_APP = 'Open PDF Studio';

/** The parts of a profile, in the order the dialog lists them. */
export const PROFILE_PARTS = Object.freeze(['preferences', 'shortcuts', 'workspace', 'toolSets', 'symbols', 'standards']);

export const MAX_PROFILE_CHARS = 64 * 1024 * 1024;
const MAX_DEPTH = 24;
const MAX_TEXT = 8 * 1024 * 1024;
const MAX_SHORT_TEXT = 2000;
const MAX_LIST = 5000;

// ── Which preference belongs where ─────────────────────────────────────────

/**
 * Preferences that are never part of a profile. `authorName` is the one
 * exception: it travels when the user ticks it, on export and on import.
 */
export const EXCLUDED_PREFERENCES = Object.freeze([
  // personal
  'authorName', 'feedbackEmail', 'feedbackFullName',
  // the AI link of this computer; switching it on is the user's own choice
  'mcpEnabled', 'mcpPort',
  // this screen
  'screenCalibration', 'zoomDpi',
  // how the app sits in this computer's system
  'dontAskDefaultPdf', 'interceptPrintScreen',
  // what is installed here, and consent to send text to an online voice
  'readAloudVoice', 'readAloudAllowOnline', 'ocrEngine', 'extensionCatalogs', 'extensionSources',
  // state, not a setting
  'recoveryPostponed', 'lastSeenReleaseVersion', 'symbolLibraryIndexCache',
  // dialog memory that can hold printer names and paths
  'printSettings', 'pdfxSettings', 'cadExportSettings', 'cadImportSettings', 'cadImportPresets',
  'pageOrganizerBlankSetup', 'measureScale',
  // folders and work that belong to this user's projects
  'stampTemplateSharedFolder', 'drawingSetRoot', 'drawingSet', 'drawingSetReport',
  'approvalRouting', 'sharedReview', 'documentWorkflows', 'spreadsheetBindings', 'userSchedules',
  // versioned libraries with their own migration and exchange
  'tekeningtypen', 'systeemTypen',
]);
const EXCLUDED = new Set(EXCLUDED_PREFERENCES);

export const AUTHOR_KEY = 'authorName';

const SHORTCUT_KEY = 'keyboardShortcuts';

// Layout keys next to the ones of core/werkruimte.js.
const WORKSPACE_EXTRA = new Set(['paletteTopOrder', 'paletteBottomOrder', 'collapsedPropSections']);
const WORKSPACE_NAMED = new Set(['workspaces', 'activeWorkspace']);

const SYMBOL_SCALARS = ['disabledSymbolGroups', 'symbolScale', 'symbolLibraryCountry', 'symbolLibraryIndustry'];
const SYMBOL_COLLECTIONS = ['customSymbolGroups', 'parametricSymbolDefaults', 'symbolTypeOverrides'];
/** Downloaded catalogs: stored by the catalog stores, see planImport(). */
export const CATALOG_KEYS = Object.freeze({ linework: 'lineworkCatalogs', steel: 'steelSectionCatalogs' });
const SYMBOL_KEYS = new Set([...SYMBOL_SCALARS, ...SYMBOL_COLLECTIONS, ...Object.values(CATALOG_KEYS)]);

const STANDARD_KEYS = new Set([
  'customStyleTypes', 'customStyleTypesExtra',
  'markupStatuses', 'markupStatusSets', 'activeMarkupStatusSet',
  'scheduleTemplates',
]);

// Preferences that are not in the defaults but are ordinary settings.
const EXTRA_PREFERENCES = new Set(['dynamicMarkupScaling']);

// "Set as default style" writes <prefix><Field> for each annotation type
// (core/stijl-mapping.js); a type added later is covered by its prefix here.
export const STYLE_PREFIXES = Object.freeze([
  'arrow', 'callout', 'circle', 'cloud', 'cloudPolyline', 'comment', 'draw', 'filledArea',
  'highlight', 'line', 'measureArea', 'measureDist', 'measurePerim', 'polygon', 'polyline',
  'rect', 'redaction', 'textbox', 'splineArrow',
]);
const STYLE_KEY = new RegExp(`^(?:${STYLE_PREFIXES.join('|')})[A-Z][A-Za-z0-9]{0,60}$`);

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isPrimitive = (v) => typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))
  || (typeof v === 'string' && v.length <= MAX_SHORT_TEXT);
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * The part a preference key belongs to, or null for a key that is no part of
 * a profile (excluded or unknown to this version).
 * @param {string} key
 * @param {Record<string, unknown>} defaults  DEFAULT_PREFERENCES
 * @returns {'preferences'|'shortcuts'|'workspace'|'symbols'|'standards'|null}
 */
export function partOfPreference(key, defaults) {
  if (typeof key !== 'string' || !key || UNSAFE_KEYS.has(key) || EXCLUDED.has(key)) return null;
  if (key === SHORTCUT_KEY) return 'shortcuts';
  if (isLayoutSleutel(key) || WORKSPACE_EXTRA.has(key) || WORKSPACE_NAMED.has(key)) return 'workspace';
  if (SYMBOL_KEYS.has(key)) return 'symbols';
  if (STANDARD_KEYS.has(key)) return 'standards';
  if (defaults && hasOwn(defaults, key)) return 'preferences';
  if (EXTRA_PREFERENCES.has(key) || STYLE_KEY.test(key)) return 'preferences';
  return null;
}

/** Why a preference key is not in a profile: 'excluded' or 'unknown'. */
function skipReason(key) {
  return EXCLUDED.has(key) ? 'excluded' : 'unknown';
}

// ── Plain data ─────────────────────────────────────────────────────────────

const INVALID = Symbol('invalid');

/**
 * A deep copy of JSON data, or INVALID for anything that is not: a number
 * that is not finite, a text or nesting beyond the limits, a function.
 * Keys that could reach an object's prototype are left out.
 */
function plain(value, depth = 0) {
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : INVALID;
  if (typeof value === 'string') return value.length <= MAX_TEXT ? value : INVALID;
  if (typeof value !== 'object' || depth >= MAX_DEPTH) return INVALID;
  if (Array.isArray(value)) {
    const out = [];
    for (const v of value) {
      const c = plain(v, depth + 1);
      if (c === INVALID) return INVALID;
      out.push(c);
    }
    return out;
  }
  const out = {};
  for (const k of Object.keys(value)) {
    if (UNSAFE_KEYS.has(k)) continue;
    const c = plain(value[k], depth + 1);
    if (c === INVALID) return INVALID;
    out[k] = c;
  }
  return out;
}

const copy = (v) => {
  const c = plain(v);
  return c === INVALID ? undefined : c;
};

// The same data; the order of the keys of an object does not count.
function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'undefined';
}
const same = (a, b) => stable(a) === stable(b);

// ── Validation of one value ────────────────────────────────────────────────

/** A value of a general preference in the right shape, or INVALID. */
function preferenceValue(key, value, defaults) {
  if (key === 'wallTypes') return isObject(value) ? normalizeWallTypes(value) : INVALID;
  if (defaults && hasOwn(defaults, key)) {
    const d = defaults[key];
    if (typeof d === 'boolean') return typeof value === 'boolean' ? value : INVALID;
    if (typeof d === 'number') return typeof value === 'number' && Number.isFinite(value) ? value : INVALID;
    if (typeof d === 'string') return typeof value === 'string' && value.length <= MAX_SHORT_TEXT ? value : INVALID;
    if (Array.isArray(d)) return Array.isArray(value) ? plain(value) : INVALID;
    if (isObject(d)) return isObject(value) ? plain(value) : INVALID;
    return plain(value);
  }
  // A tool default or a setting outside the defaults: one plain value.
  return isPrimitive(value) ? value : INVALID;
}

const NAME_KEY = /^[\w.:#=@ /-]{1,200}$/;
const CATALOG_ID = /^[\w.-]{1,120}$/;

function stringList(value, max = MAX_LIST, maxLen = 200) {
  if (!Array.isArray(value) || value.length > max) return INVALID;
  const out = [];
  for (const v of value) {
    if (typeof v !== 'string' || !v || v.length > maxLen) return INVALID;
    if (!out.includes(v)) out.push(v);
  }
  return out;
}

function objectMap(value, valid, keyPattern = NAME_KEY) {
  if (!isObject(value)) return INVALID;
  const out = {};
  for (const k of Object.keys(value)) {
    if (UNSAFE_KEYS.has(k) || !keyPattern.test(k)) continue;
    const v = valid(value[k]);
    if (v !== INVALID) out[k] = v;
  }
  return out;
}

function workspaceExtra(key, value) {
  if (key === 'collapsedPropSections') {
    return objectMap(value, (v) => (typeof v === 'boolean' ? v : INVALID));
  }
  return stringList(value, 50, 100);
}

function symbolGroups(value) {
  if (!Array.isArray(value) || value.length > MAX_LIST) return INVALID;
  const usable = [];
  for (const g of value) {
    if (!isObject(g) || typeof g.id !== 'string' || !g.id || g.id.length > 200) continue;
    if (g.name != null && typeof g.name !== 'string') continue;
    const c = plain(g);
    if (c === INVALID) continue;
    if (!Array.isArray(c.symbols)) c.symbols = [];
    c.symbols = c.symbols.filter((s) => isObject(s));
    if (usable.some((u) => u.id === c.id)) continue;
    usable.push(c);
  }
  // Drawings from a file get the same cleaning as a downloaded symbol.
  return saneerSymboolGroepen(usable).groepen;
}

function symbolValue(key, value) {
  switch (key) {
    case 'customSymbolGroups': return symbolGroups(value);
    case 'symbolTypeOverrides': {
      const c = isObject(value) ? plain(value) : INVALID;
      if (c === INVALID) return INVALID;
      const schoon = saneerTypeOverrides(c).overrides;
      return objectMap(schoon, (v) => (isObject(v) && typeof v.svg === 'string' ? v : INVALID));
    }
    case 'parametricSymbolDefaults':
      return objectMap(value, (v) => objectMap(v, (x) => (isPrimitive(x) ? x : INVALID)));
    case 'disabledSymbolGroups': return stringList(value);
    case 'symbolScale': return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : INVALID;
    case 'symbolLibraryCountry':
    case 'symbolLibraryIndustry':
      return typeof value === 'string' && value.length <= 40 ? value : INVALID;
    default: return INVALID;
  }
}

/** Downloaded catalogs { id: catalog } as plain data; a reference to a file is no catalog. */
function catalogMap(value) {
  return objectMap(value, (v) => {
    if (!isObject(v) || v.extern === true) return INVALID;
    return plain(v);
  }, CATALOG_ID);
}

function withIds(list, idKey = 'id', max = MAX_LIST) {
  if (!Array.isArray(list) || list.length > max) return INVALID;
  const out = [];
  for (const item of list) {
    if (!isObject(item) || typeof item[idKey] !== 'string' || !item[idKey] || item[idKey].length > 200) continue;
    const c = plain(item);
    if (c === INVALID || out.some((o) => o[idKey] === c[idKey])) continue;
    out.push(c);
  }
  return out;
}

function standardValue(key, value) {
  switch (key) {
    case 'customStyleTypes':
      return objectMap(value, (perType) => objectMap(perType, (v) => (isObject(v) ? plain(v) : INVALID)));
    case 'customStyleTypesExtra':
      return objectMap(value, (list) => withIds(list));
    case 'markupStatuses': return Array.isArray(value) ? normaliseerEigenStatussen(value) : INVALID;
    case 'markupStatusSets': return Array.isArray(value) ? normaliseerStatusSets(value) : INVALID;
    case 'activeMarkupStatusSet': return typeof value === 'string' && value.length <= 80 ? value : INVALID;
    case 'scheduleTemplates': return withIds(value, 'name', 500);
    default: return INVALID;
  }
}

// ── Export ─────────────────────────────────────────────────────────────────

/**
 * The profile of the current state.
 *
 * @param {object} source
 * @param {Record<string, unknown>} source.preferences  the user's own stored
 *   values (not a temporary tool set overlay)
 * @param {object} source.toolSets  the Tool Sets catalog
 * @param {Record<string, object>} [source.catalogFiles]  the content of the
 *   linework catalogs that are stored as a file of their own, by id
 * @param {object} options
 * @param {Record<string, unknown>} options.defaults  DEFAULT_PREFERENCES
 * @param {string[]} [options.parts]  default: all
 * @param {boolean} [options.includeAuthor]  default: false
 */
export function buildProfile(source, { defaults, parts = PROFILE_PARTS, includeAuthor = false, appVersion = '', now = null } = {}) {
  const prefs = isObject(source?.preferences) ? source.preferences : {};
  const chosen = PROFILE_PARTS.filter((p) => parts.includes(p));
  const data = {};
  const has = (p) => chosen.includes(p);

  const bucket = { preferences: {}, workspace: {}, symbols: {}, standards: {} };
  for (const key of Object.keys(prefs)) {
    const part = partOfPreference(key, defaults);
    if (!part || part === 'shortcuts' || prefs[key] === undefined) continue;
    bucket[part][key] = prefs[key];
  }

  if (has('preferences')) {
    const values = {};
    for (const [key, raw] of Object.entries(bucket.preferences)) {
      const v = preferenceValue(key, raw, defaults);
      if (v !== INVALID) values[key] = v;
    }
    if (includeAuthor && typeof prefs[AUTHOR_KEY] === 'string' && prefs[AUTHOR_KEY]) {
      values[AUTHOR_KEY] = prefs[AUTHOR_KEY].slice(0, 200);
    }
    data.preferences = { values };
  }

  if (has('shortcuts')) {
    data.shortcuts = { overrides: sanitizeOverrides(prefs[SHORTCUT_KEY]) };
  }

  if (has('workspace')) {
    const layout = normaliseerLayout(bucket.workspace);
    for (const key of WORKSPACE_EXTRA) {
      if (!hasOwn(bucket.workspace, key)) continue;
      const v = workspaceExtra(key, bucket.workspace[key]);
      if (v !== INVALID) layout[key] = v;
    }
    const lijst = normaliseerWerkruimten(prefs.workspaces);
    const actief = typeof prefs.activeWorkspace === 'string' ? prefs.activeWorkspace : '';
    data.workspace = {
      layout,
      workspaces: lijst.map((w) => ({ name: w.naam, layout: w.layout })),
      activeWorkspace: lijst.some((w) => w.naam === actief) ? actief : '',
    };
  }

  if (has('toolSets')) {
    const catalog = normalizeCatalog(source?.toolSets);
    data.toolSets = { version: catalog.version, sets: catalog.sets };
  }

  if (has('symbols')) {
    const values = {};
    for (const key of [...SYMBOL_SCALARS, ...SYMBOL_COLLECTIONS]) {
      if (!hasOwn(bucket.symbols, key)) continue;
      const v = symbolValue(key, bucket.symbols[key]);
      if (v !== INVALID) values[key] = v;
    }
    // A catalog stored as a file of its own travels with its content.
    const linework = {};
    for (const [id, stored] of Object.entries(isObject(prefs[CATALOG_KEYS.linework]) ? prefs[CATALOG_KEYS.linework] : {})) {
      linework[id] = isObject(stored) && stored.extern === true ? source?.catalogFiles?.[id] : stored;
    }
    const catalogs = { linework: catalogMap(linework), steel: catalogMap(prefs[CATALOG_KEYS.steel] || {}) };
    for (const k of Object.keys(catalogs)) if (catalogs[k] === INVALID) catalogs[k] = {};
    data.symbols = { values, catalogs };
  }

  if (has('standards')) {
    const values = {};
    for (const key of STANDARD_KEYS) {
      if (!hasOwn(bucket.standards, key)) continue;
      const v = standardValue(key, bucket.standards[key]);
      if (v !== INVALID) values[key] = v;
    }
    data.standards = { values };
  }

  return {
    format: PROFILE_FORMAT,
    version: PROFILE_VERSION,
    app: PROFILE_APP,
    appVersion: String(appVersion || ''),
    exportedAt: now || new Date().toISOString(),
    parts: chosen,
    data,
  };
}

/** The text of a profile file. */
export function serializeProfile(profile) {
  return `${JSON.stringify(profile, null, 2)}\n`;
}

/** A file name for an exported profile (no path, safe on every OS). */
export function profileFileName(now = new Date(), name = 'profile') {
  const safe = String(name || 'profile').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+/, '').trim().slice(0, 80) || 'profile';
  const day = now instanceof Date && !Number.isNaN(now.getTime()) ? now.toISOString().slice(0, 10) : '';
  return `${safe}${day ? `-${day}` : ''}.${PROFILE_EXTENSION}`;
}

// ── Reading a file ─────────────────────────────────────────────────────────

/** -1, 0 or 1: version `a` against `b`, on the leading numbers ("2026.49.2"). */
export function compareVersions(a, b) {
  const nums = (v) => (String(v ?? '').match(/^\d+(?:\.\d+)*/)?.[0] || '').split('.').filter(Boolean).map(Number);
  const x = nums(a);
  const y = nums(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

function partSummary(part, block) {
  switch (part) {
    case 'preferences': return { keys: Object.keys(block.values).filter((k) => k !== AUTHOR_KEY && !MIGRATIE_VLAGGEN.includes(k)).length };
    case 'shortcuts': return { commands: Object.keys(block.overrides).length };
    case 'workspace': return { workspaces: block.workspaces.length, settings: Object.keys(block.layout).length };
    case 'toolSets': return { sets: block.sets.length, items: block.sets.reduce((n, s) => n + s.items.length, 0) };
    case 'symbols': return {
      groups: Array.isArray(block.values.customSymbolGroups) ? block.values.customSymbolGroups.length : 0,
      catalogs: Object.keys(block.catalogs.linework).length + Object.keys(block.catalogs.steel).length,
    };
    case 'standards': return {
      styleTypes: Object.values(block.values.customStyleTypes || {}).reduce((n, m) => n + Object.keys(m).length, 0)
        + Object.values(block.values.customStyleTypesExtra || {}).reduce((n, l) => n + l.length, 0),
      statusSets: (block.values.markupStatusSets || []).length,
      scheduleTemplates: (block.values.scheduleTemplates || []).length,
    };
    default: return {};
  }
}

// A part of the file in a fixed shape, or null when it is unusable. Values
// are checked later, per key, in planImport(): here only the frame.
function readPart(part, raw) {
  if (!isObject(raw)) return null;
  switch (part) {
    case 'preferences':
    case 'standards':
      return isObject(raw.values) ? { values: raw.values } : null;
    case 'shortcuts':
      return isObject(raw.overrides) ? { overrides: sanitizeOverrides(raw.overrides) } : null;
    case 'workspace': {
      const lijst = Array.isArray(raw.workspaces)
        ? normaliseerWerkruimten(raw.workspaces.filter(isObject).map((w) => ({ naam: w.name ?? w.naam, layout: w.layout })))
        : [];
      return {
        layout: isObject(raw.layout) ? raw.layout : {},
        workspaces: lijst,
        activeWorkspace: typeof raw.activeWorkspace === 'string' ? raw.activeWorkspace : '',
      };
    }
    case 'toolSets':
      return Array.isArray(raw.sets) ? normalizeCatalog({ sets: raw.sets }) : null;
    case 'symbols': {
      const c = isObject(raw.catalogs) ? raw.catalogs : {};
      const linework = catalogMap(c.linework || {});
      const steel = catalogMap(c.steel || {});
      return {
        values: isObject(raw.values) ? raw.values : {},
        catalogs: { linework: linework === INVALID ? {} : linework, steel: steel === INVALID ? {} : steel },
      };
    }
    default: return null;
  }
}

/**
 * Read a profile file.
 *
 * Returns { ok: false, error } with error one of 'empty' | 'too-large' |
 * 'not-json' | 'wrong-format' | 'newer-format' | 'no-parts', or
 * { ok: true, profile, info } where
 *   info.appVersion, info.exportedAt  where the file comes from
 *   info.newerApp        made by a newer version of the app than this one
 *   info.parts           [{ id, summary }] of the parts this version reads
 *   info.unknownParts    names of parts in the file this version does not know
 *   info.hasAuthor       the file holds an author name
 * A file of a newer app version with the same format version is read: what
 * this version does not know is skipped and reported. A higher format
 * version is refused, that one changed in a way this version cannot read.
 */
export function readProfile(text, { appVersion = '' } = {}) {
  if (typeof text !== 'string' || !text.trim()) return { ok: false, error: 'empty' };
  if (text.length > MAX_PROFILE_CHARS) return { ok: false, error: 'too-large' };
  let data;
  try {
    data = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    return { ok: false, error: 'not-json' };
  }
  if (!isObject(data) || data.format !== PROFILE_FORMAT) return { ok: false, error: 'wrong-format' };
  if (!Number.isInteger(data.version) || data.version < 1) return { ok: false, error: 'wrong-format' };
  if (data.version > PROFILE_VERSION) return { ok: false, error: 'newer-format' };
  if (!isObject(data.data)) return { ok: false, error: 'wrong-format' };

  const parts = {};
  const unknownParts = [];
  for (const name of Object.keys(data.data)) {
    if (UNSAFE_KEYS.has(name)) continue;
    if (!PROFILE_PARTS.includes(name)) { unknownParts.push(name.slice(0, 80)); continue; }
    let block = null;
    try {
      block = readPart(name, data.data[name]);
    } catch {
      block = null;
    }
    if (block) parts[name] = block;
  }
  for (const name of Array.isArray(data.parts) ? data.parts : []) {
    if (typeof name === 'string' && !PROFILE_PARTS.includes(name) && !unknownParts.includes(name.slice(0, 80))) {
      unknownParts.push(name.slice(0, 80));
    }
  }
  const present = PROFILE_PARTS.filter((p) => parts[p]);
  if (present.length === 0) return { ok: false, error: 'no-parts' };

  const fileVersion = typeof data.appVersion === 'string' ? data.appVersion.slice(0, 60) : '';
  return {
    ok: true,
    profile: { version: data.version, parts },
    info: {
      appVersion: fileVersion,
      exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt.slice(0, 40) : '',
      newerApp: !!fileVersion && !!appVersion && compareVersions(fileVersion, appVersion) > 0,
      parts: present.map((id) => ({ id, summary: partSummary(id, summaryBlock(id, parts[id])) })),
      unknownParts,
      hasAuthor: typeof parts.preferences?.values?.[AUTHOR_KEY] === 'string' && !!parts.preferences.values[AUTHOR_KEY],
    },
  };
}

// The counts the dialog shows are of what would really be imported.
function summaryBlock(part, block) {
  if (part === 'symbols') {
    const groups = symbolValue('customSymbolGroups', block.values.customSymbolGroups ?? []);
    return { ...block, values: { customSymbolGroups: groups === INVALID ? [] : groups } };
  }
  if (part === 'standards') {
    const values = {};
    for (const key of STANDARD_KEYS) {
      if (!hasOwn(block.values, key)) continue;
      const v = standardValue(key, block.values[key]);
      if (v !== INVALID) values[key] = v;
    }
    return { values };
  }
  return block;
}

// ── Import: what changes ───────────────────────────────────────────────────

function newReport() {
  return { parts: {}, unknownParts: [] };
}

function partReport() {
  return { applied: 0, added: 0, kept: 0, removed: 0, skipped: [] };
}

/**
 * What an import changes. Nothing is applied here: the result says which
 * preferences to set and to remove, the Tool Sets catalog to store and the
 * downloaded catalogs to add and to remove.
 *
 * mode 'replace': every chosen part becomes what the file holds; what the
 *   file does not mention goes back to the default.
 * mode 'merge': the file is added to what is there. A setting in the file
 *   is applied, a setting it does not mention stays. Of things with a name
 *   (tool sets, workspaces, symbol groups, style types, status sets,
 *   schedule templates, catalogs) the ones that are new are added and the
 *   ones that already exist are kept as they are.
 *
 * @param {object} profile  from readProfile()
 * @param {{ preferences: Record<string, unknown>, toolSets: object }} current
 * @param {object} options
 * @param {string[]} [options.parts]  default: every part in the file
 * @param {'merge'|'replace'} [options.mode]  default 'merge'
 * @param {boolean} [options.includeAuthor]  also take the author name
 * @param {Record<string, unknown>} options.defaults  DEFAULT_PREFERENCES
 * @returns {{
 *   set: Record<string, unknown>, remove: string[],
 *   toolSets: object | null,
 *   catalogs: { linework: { add: object, remove: string[] }, steel: { add: object, remove: string[] } },
 *   report: object,
 * }}
 */
export function planImport(profile, current, { parts = null, mode = 'merge', includeAuthor = false, defaults } = {}) {
  const replace = mode === 'replace';
  const prefs = isObject(current?.preferences) ? current.preferences : {};
  const file = isObject(profile?.parts) ? profile.parts : {};
  const chosen = PROFILE_PARTS.filter((p) => file[p] && (!parts || parts.includes(p)));
  const report = newReport();
  const set = {};
  const remove = [];
  const catalogs = { linework: { add: {}, remove: [] }, steel: { add: {}, remove: [] } };
  let toolSets = null;

  const put = (key, value) => {
    if (same(prefs[key], value)) return false;
    set[key] = value;
    return true;
  };
  // Back to the default: the default value, or gone for a key without one.
  const reset = (key) => {
    if (defaults && hasOwn(defaults, key)) put(key, copy(defaults[key]));
    else if (hasOwn(prefs, key)) remove.push(key);
  };
  const currentKeysOf = (part) => {
    const keys = new Set(Object.keys(prefs).filter((k) => partOfPreference(k, defaults) === part));
    for (const k of Object.keys(defaults || {})) if (partOfPreference(k, defaults) === part) keys.add(k);
    return keys;
  };

  for (const part of chosen) {
    const r = partReport();
    report.parts[part] = r;
    const block = file[part];

    if (part === 'preferences') {
      const raw = {};
      for (const key of Object.keys(block.values)) {
        if (UNSAFE_KEYS.has(key)) continue;
        const c = plain(block.values[key]);
        if (c === INVALID) r.skipped.push({ key: key.slice(0, 120), reason: 'invalid' });
        else raw[key] = c;
      }
      const present = Object.keys(raw);
      // The same migrations as the preferences file gets when it is read.
      // Only the keys the file names are taken from the result: a value the
      // migration adds for a missing key is no setting of this profile.
      const migrated = migreerGeladenVoorkeuren({ ...raw });
      const taken = new Set();
      for (const key of present) {
        if (MIGRATIE_VLAGGEN.includes(key)) continue;
        if (key === AUTHOR_KEY) {
          if (includeAuthor && typeof migrated[key] === 'string' && migrated[key].trim() && migrated[key].length <= 200) {
            if (put(key, migrated[key])) r.applied++;
          }
          continue;
        }
        if (partOfPreference(key, defaults) !== 'preferences') {
          r.skipped.push({ key: key.slice(0, 120), reason: partOfPreference(key, defaults) ? 'other-part' : skipReason(key) });
          continue;
        }
        const v = preferenceValue(key, migrated[key], defaults);
        if (v === INVALID) { r.skipped.push({ key, reason: 'invalid' }); continue; }
        taken.add(key);
        if (put(key, v)) r.applied++;
      }
      if (replace) {
        for (const key of currentKeysOf('preferences')) {
          if (taken.has(key) || MIGRATIE_VLAGGEN.includes(key)) continue;
          const before = Object.keys(set).length + remove.length;
          reset(key);
          if (Object.keys(set).length + remove.length > before) r.removed++;
        }
      }
      // The values above are migrated: the flags say so, whatever the file
      // said, or the next start would migrate the user's choices once more.
      for (const flag of MIGRATIE_VLAGGEN) put(flag, true);
      continue;
    }

    if (part === 'shortcuts') {
      const own = sanitizeOverrides(prefs[SHORTCUT_KEY]);
      const incoming = sanitizeOverrides(block.overrides);
      let next = incoming;
      if (!replace) {
        // The file wins a combination that both use; own changes of other
        // commands stay.
        const claimed = new Set(Object.values(incoming).flat());
        next = { ...incoming };
        for (const [id, list] of Object.entries(own)) {
          if (hasOwn(incoming, id)) continue;
          next[id] = list.filter((c) => !claimed.has(c));
          r.kept++;
        }
        next = sanitizeOverrides(next);
      } else {
        r.removed = Object.keys(own).filter((id) => !hasOwn(incoming, id)).length;
      }
      r.applied = Object.keys(incoming).length;
      put(SHORTCUT_KEY, next);
      continue;
    }

    if (part === 'workspace') {
      const layout = normaliseerLayout(block.layout);
      const extra = {};
      for (const key of WORKSPACE_EXTRA) {
        if (!hasOwn(block.layout, key)) continue;
        const v = workspaceExtra(key, block.layout[key]);
        if (v === INVALID) r.skipped.push({ key, reason: 'invalid' });
        else extra[key] = v;
      }
      for (const key of Object.keys(block.layout)) {
        if (hasOwn(layout, key) || WORKSPACE_EXTRA.has(key)) continue;
        r.skipped.push({ key: key.slice(0, 120), reason: isLayoutSleutel(key) ? 'invalid' : skipReason(key) });
      }
      if (replace) {
        // A fixed key the file does not name gets its default, as when
        // switching to a named workspace.
        for (const [key, value] of Object.entries(layoutWijzigingen(prefs, layout, defaults))) {
          set[key] = value;
        }
        for (const key of WORKSPACE_EXTRA) {
          if (hasOwn(extra, key)) put(key, extra[key]);
          else reset(key);
        }
        r.applied = Object.keys(layout).length + Object.keys(extra).length;
        const own = normaliseerWerkruimten(prefs.workspaces);
        r.removed = own.filter((w) => !block.workspaces.some((f) => f.naam.toLocaleLowerCase() === w.naam.toLocaleLowerCase())).length;
        r.added = block.workspaces.length;
        put('workspaces', block.workspaces);
        const actief = block.workspaces.some((w) => w.naam === block.activeWorkspace) ? block.activeWorkspace : '';
        put('activeWorkspace', actief);
      } else {
        for (const [key, value] of Object.entries({ ...layout, ...extra })) {
          if (put(key, value)) r.applied++;
        }
        const own = normaliseerWerkruimten(prefs.workspaces);
        const merged = [...own];
        for (const w of block.workspaces) {
          if (merged.some((m) => m.naam.toLocaleLowerCase() === w.naam.toLocaleLowerCase())) { r.kept++; continue; }
          merged.push(w);
          r.added++;
        }
        const next = normaliseerWerkruimten(merged);
        if (r.added > 0) put('workspaces', next);
      }
      continue;
    }

    if (part === 'toolSets') {
      const own = normalizeCatalog(current?.toolSets);
      const incoming = normalizeCatalog(block);
      const usedItemIds = new Set();
      const freshItems = (s) => ({
        ...s,
        items: s.items.map((i) => {
          const item = usedItemIds.has(i.id) ? { ...i, id: newId('tsi') } : i;
          usedItemIds.add(item.id);
          return item;
        }),
      });
      if (replace) {
        toolSets = { ...emptyCatalog(), sets: incoming.sets.map(freshItems) };
        r.added = incoming.sets.length;
        r.removed = own.sets.filter((o) => !incoming.sets.some((s) => s.name.toLowerCase() === o.name.toLowerCase())).length;
      } else {
        for (const s of own.sets) for (const i of s.items) usedItemIds.add(i.id);
        const sets = [...own.sets];
        const lower = (n) => String(n).toLowerCase();
        for (const s of incoming.sets) {
          if (sets.some((o) => o.id === s.id || lower(o.name) === lower(s.name))) { r.kept++; continue; }
          sets.push(freshItems(s));
          r.added++;
        }
        const next = normalizeCatalog({ sets });
        // The catalog has a ceiling; what does not fit is not added.
        const dropped = sets.length - next.sets.length;
        if (dropped > 0) {
          r.added -= dropped;
          r.skipped.push({ key: `${dropped}`, reason: 'too-many' });
        }
        toolSets = r.added > 0 ? next : null;
      }
      continue;
    }

    if (part === 'symbols') {
      const values = {};
      for (const key of Object.keys(block.values)) {
        if (!SYMBOL_SCALARS.includes(key) && !SYMBOL_COLLECTIONS.includes(key)) {
          r.skipped.push({ key: key.slice(0, 120), reason: partOfPreference(key, defaults) ? 'other-part' : skipReason(key) });
          continue;
        }
        const v = symbolValue(key, block.values[key]);
        if (v === INVALID) r.skipped.push({ key, reason: 'invalid' });
        else values[key] = v;
      }
      for (const key of SYMBOL_SCALARS) {
        if (hasOwn(values, key)) { if (put(key, values[key])) r.applied++; } else if (replace) reset(key);
      }
      for (const key of SYMBOL_COLLECTIONS) {
        if (replace) {
          if (hasOwn(values, key)) { if (put(key, values[key])) r.applied++; } else reset(key);
          continue;
        }
        if (!hasOwn(values, key)) continue;
        if (key === 'customSymbolGroups') {
          const own = Array.isArray(prefs[key]) ? prefs[key] : [];
          const fresh = values[key].filter((g) => !own.some((o) => o && o.id === g.id));
          r.added += fresh.length;
          r.kept += values[key].length - fresh.length;
          if (fresh.length) put(key, [...(copy(own) || []), ...fresh]);
        } else {
          const own = isObject(prefs[key]) ? prefs[key] : {};
          const next = { ...(copy(own) || {}) };
          let added = 0;
          for (const [k, v] of Object.entries(values[key])) {
            if (hasOwn(own, k)) { r.kept++; continue; }
            next[k] = v;
            added++;
          }
          r.added += added;
          if (added) put(key, next);
        }
      }
      for (const kind of Object.keys(CATALOG_KEYS)) {
        const own = isObject(prefs[CATALOG_KEYS[kind]]) ? prefs[CATALOG_KEYS[kind]] : {};
        const incoming = block.catalogs[kind] || {};
        for (const [id, catalog] of Object.entries(incoming)) {
          if (hasOwn(own, id) && !replace) { r.kept++; continue; }
          catalogs[kind].add[id] = catalog;
          r.added++;
        }
        if (replace) {
          for (const id of Object.keys(own)) {
            if (!hasOwn(incoming, id)) { catalogs[kind].remove.push(id); r.removed++; }
          }
        }
      }
      continue;
    }

    if (part === 'standards') {
      const values = {};
      for (const key of Object.keys(block.values)) {
        if (!STANDARD_KEYS.has(key)) {
          r.skipped.push({ key: key.slice(0, 120), reason: partOfPreference(key, defaults) ? 'other-part' : skipReason(key) });
          continue;
        }
        const v = standardValue(key, block.values[key]);
        if (v === INVALID) r.skipped.push({ key, reason: 'invalid' });
        else values[key] = v;
      }
      if (replace) {
        for (const key of STANDARD_KEYS) {
          if (hasOwn(values, key)) { if (put(key, values[key])) r.applied++; } else reset(key);
        }
        continue;
      }
      if (hasOwn(values, 'customStyleTypes')) {
        const own = isObject(prefs.customStyleTypes) ? prefs.customStyleTypes : {};
        const next = copy(own) || {};
        let added = 0;
        for (const [type, entries] of Object.entries(values.customStyleTypes)) {
          for (const [id, entry] of Object.entries(entries)) {
            if (isObject(own[type]) && hasOwn(own[type], id)) { r.kept++; continue; }
            (next[type] ||= {})[id] = entry;
            added++;
          }
        }
        r.added += added;
        if (added) put('customStyleTypes', next);
      }
      if (hasOwn(values, 'customStyleTypesExtra')) {
        const own = isObject(prefs.customStyleTypesExtra) ? prefs.customStyleTypesExtra : {};
        const next = copy(own) || {};
        let added = 0;
        for (const [type, list] of Object.entries(values.customStyleTypesExtra)) {
          const have = Array.isArray(own[type]) ? own[type] : [];
          for (const entry of list) {
            if (have.some((e) => e && e.id === entry.id)) { r.kept++; continue; }
            (next[type] ||= []).push(entry);
            added++;
          }
        }
        r.added += added;
        if (added) put('customStyleTypesExtra', next);
      }
      const ownSets = normaliseerStatusSets(prefs.markupStatusSets);
      const ownFlat = normaliseerEigenStatussen(prefs.markupStatuses);
      if (hasOwn(values, 'markupStatusSets') && values.markupStatusSets.length) {
        const next = [...ownSets];
        let added = 0;
        for (const s of values.markupStatusSets) {
          if (next.some((o) => o.name.toLowerCase() === s.name.toLowerCase())) { r.kept++; continue; }
          next.push(s);
          added++;
        }
        r.added += added;
        if (added) put('markupStatusSets', normaliseerStatusSets(next));
      }
      // The flat list is the old form of one set: only taken where there is
      // nothing of the user's own yet.
      if (hasOwn(values, 'markupStatuses') && values.markupStatuses.length) {
        if (ownSets.length === 0 && ownFlat.length === 0) { if (put('markupStatuses', values.markupStatuses)) r.added++; } else r.kept++;
      }
      if (hasOwn(values, 'activeMarkupStatusSet') && values.activeMarkupStatusSet
          && !(typeof prefs.activeMarkupStatusSet === 'string' && prefs.activeMarkupStatusSet)) {
        if (put('activeMarkupStatusSet', values.activeMarkupStatusSet)) r.applied++;
      }
      if (hasOwn(values, 'scheduleTemplates')) {
        const own = Array.isArray(prefs.scheduleTemplates) ? prefs.scheduleTemplates : [];
        const fresh = values.scheduleTemplates.filter((t) => !own.some((o) => o && o.name === t.name));
        r.added += fresh.length;
        r.kept += values.scheduleTemplates.length - fresh.length;
        if (fresh.length) put('scheduleTemplates', [...(copy(own) || []), ...fresh]);
      }
    }
  }

  // A key that is both set and removed: the value wins.
  const removeFinal = [...new Set(remove)].filter((k) => !hasOwn(set, k));
  return { set, remove: removeFinal, toolSets, catalogs, report };
}

/** The preferences after a plan (a new object; `prefs` is not changed). */
export function applyPlanToPreferences(prefs, plan) {
  const next = { ...(prefs || {}) };
  for (const key of plan?.remove || []) delete next[key];
  for (const [key, value] of Object.entries(plan?.set || {})) next[key] = value;
  return next;
}

/** Every key an import of `part` could not use, as [{ part, key, reason }]. */
export function skippedOf(report) {
  const out = [];
  for (const [part, r] of Object.entries(report?.parts || {})) {
    for (const s of r.skipped || []) out.push({ part, ...s });
  }
  return out;
}
