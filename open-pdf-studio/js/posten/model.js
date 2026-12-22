// The item list of a document (issues 1401/1589): the model with validation
// and versioning. An item ("post") has a code, description, unit, price, own
// columns, and may consist of components that each follow from the
// measurement by a formula. Markups refer to an item by id (`itemId`) and may
// deviate from it (`itemOverrides`).
//
// Unknown fields are kept, and a list of a newer version is shown but never
// rewritten: it goes back into the file as it was read.
//
// The stored form is described in docs/postenlijst-bestandsformaat.md;
// postenlijst-formaat.test.mjs keeps the two equal.
//
// Pure: no DOM, no app imports.

import { compile, namesOf } from './formule.js';

export const LIST_FORMAT = 'open-pdf-studio/item-list';
export const LIST_VERSION = 1;
export const QUANTITY_KINDS = Object.freeze(['count', 'length', 'area', 'volume', 'formula']);
export const COLUMN_TYPES = Object.freeze(['text', 'number', 'choice', 'formula']);
export const MAX_ITEMS = 5000;
export const MAX_COLUMNS = 40;
export const MAX_COMPONENTS = 50;
const MAX_TEXT = 2000;
/** Deep copy that also takes a reactive store proxy (structuredClone does not). */
export const copyOf = (v) => JSON.parse(JSON.stringify(v));
/** Largest stored list text the loader accepts. */
export const MAX_LIST_CHARS = 8 * 1024 * 1024;

// Names a formula already knows; a column key cannot take them.
export const RESERVED_NAMES = Object.freeze([
  'count', 'length', 'area', 'volume', 'depth', 'quantity', 'price',
  'round', 'ceil', 'floor', 'min', 'max', 'abs', 'if',
]);

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v, max = MAX_TEXT) => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, max);
const number = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

let seq = 0;
export function newId(prefix = 'it') {
  seq = (seq + 1) % 1e6;
  return `${prefix}-${Date.now().toString(36)}${seq.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function emptyList(currency = 'EUR') {
  return { format: LIST_FORMAT, version: LIST_VERSION, currency, columns: [], items: [] };
}

/** Is this list made by a newer version? Then it is read-only. */
export function isNewerList(list) {
  return Number(list?.version) > LIST_VERSION;
}

export function hasListContent(list) {
  return !!list && (isNewerList(list) || (list.items?.length > 0) || (list.columns?.length > 0));
}

/** A column key from a name: letters, digits and '_', usable in formulas. */
export function columnKey(name, taken = []) {
  let base = text(name, 60).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30);
  if (!base || !/^[a-z]/.test(base)) base = `c_${base}`.replace(/_+$/, '') || 'c';
  const used = new Set([...taken, ...RESERVED_NAMES]);
  let key = base;
  for (let n = 2; used.has(key); n++) key = `${base}_${n}`;
  return key;
}

export function normalizeColumn(raw) {
  if (!isObject(raw)) return null;
  const key = typeof raw.key === 'string' && /^[a-z][a-z0-9_]{0,40}$/.test(raw.key) && !RESERVED_NAMES.includes(raw.key)
    ? raw.key : null;
  if (!key) return null;
  const type = COLUMN_TYPES.includes(raw.type) ? raw.type : 'text';
  const d = Number(raw.decimals);
  return {
    ...raw,
    key,
    name: text(raw.name, 120) || key,
    type,
    choices: Array.isArray(raw.choices) ? raw.choices.map((c) => text(c, 200)).filter(Boolean).slice(0, 200) : [],
    decimals: Number.isInteger(d) && d >= 0 && d <= 6 ? d : 2,
    total: raw.total === true,
    confidential: raw.confidential === true,
    formula: type === 'formula' ? text(raw.formula, 600) : '',
  };
}

function normalizeFieldValues(raw) {
  const out = {};
  if (!isObject(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (k === '__proto__' || k === 'constructor') continue;
    if (typeof v === 'string') out[k] = v.slice(0, MAX_TEXT);
    else if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'boolean') out[k] = v;
  }
  return out;
}

export function normalizeItem(raw) {
  if (!isObject(raw)) return null;
  const id = typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 80) : newId();
  return {
    ...raw,
    id,
    code: text(raw.code, 120).trim(),
    description: text(raw.description),
    unit: text(raw.unit, 40).trim(),
    quantity: QUANTITY_KINDS.includes(raw.quantity) ? raw.quantity : 'count',
    formula: text(raw.formula, 600),
    price: number(raw.price),
    fields: normalizeFieldValues(raw.fields),
    components: (Array.isArray(raw.components) ? raw.components : [])
      .filter((c) => isObject(c) && typeof c.itemId === 'string' && c.itemId)
      .slice(0, MAX_COMPONENTS)
      .map((c) => ({ ...c, itemId: c.itemId, formula: text(c.formula, 600) })),
  };
}

/**
 * The list from stored data. A newer version keeps its original text in
 * `newerText` and is returned read-only.
 * @param {unknown} raw  parsed JSON
 * @param {string} [source]  the original text
 * @returns {object|null}
 */
export function normalizeList(raw, source = '') {
  if (!isObject(raw)) return null;
  const version = Number.isInteger(raw.version) && raw.version >= 1 ? raw.version : LIST_VERSION;
  const columns = [];
  const keys = new Set();
  for (const c of (Array.isArray(raw.columns) ? raw.columns : []).slice(0, MAX_COLUMNS)) {
    const col = normalizeColumn(c);
    if (col && !keys.has(col.key)) { keys.add(col.key); columns.push(col); }
  }
  const items = [];
  const ids = new Set();
  for (const r of (Array.isArray(raw.items) ? raw.items : []).slice(0, MAX_ITEMS)) {
    const item = normalizeItem(r);
    if (item && !ids.has(item.id)) { ids.add(item.id); items.push(item); }
  }
  const list = { ...raw, format: LIST_FORMAT, version, currency: text(raw.currency, 8) || 'EUR', columns, items };
  if (version > LIST_VERSION) list.newerText = source || JSON.stringify({ ...raw, format: LIST_FORMAT });
  return list;
}

/** Read the stored text. Returns null for anything unusable, also for another format. */
export function parseList(source) {
  if (typeof source !== 'string' || !source || source.length > MAX_LIST_CHARS) return null;
  try {
    const raw = JSON.parse(source);
    return raw?.format === LIST_FORMAT ? normalizeList(raw, source) : null;
  } catch {
    return null;
  }
}

/** The keys of the stored form, in the order they are written. */
export const LIST_KEYS = Object.freeze(['format', 'version', 'currency', 'columns', 'items']);
export const COLUMN_KEYS = Object.freeze(['key', 'name', 'type', 'choices', 'decimals', 'total', 'confidential', 'formula']);
export const ITEM_KEYS = Object.freeze(['id', 'code', 'description', 'unit', 'quantity', 'formula', 'price', 'fields', 'components']);
export const COMPONENT_KEYS = Object.freeze(['itemId', 'formula']);

// Known keys first and in a fixed order, then the unknown ones as they came.
const ordered = (o, keys) => ({
  ...Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]])),
  ...Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k))),
});

export function serializeList(list) {
  if (isNewerList(list) && typeof list.newerText === 'string') return list.newerText;
  const { newerText: _n, ...rest } = list;
  return JSON.stringify(ordered({
    ...rest,
    format: LIST_FORMAT,
    columns: (rest.columns || []).map((c) => ordered(c, COLUMN_KEYS)),
    items: (rest.items || []).map((i) => ordered({
      ...i, components: (i.components || []).map((c) => ordered(c, COMPONENT_KEYS)),
    }, ITEM_KEYS)),
  }, LIST_KEYS));
}

export function itemById(list, id) {
  return (list?.items || []).find((i) => i.id === id) || null;
}

const codeKey = (code) => String(code ?? '').trim().toLowerCase();

export function itemByCode(list, code) {
  const k = codeKey(code);
  return k ? (list?.items || []).find((i) => codeKey(i.code) === k) || null : null;
}

/** "code description" for choice lists. */
export function itemLabel(item) {
  return [item?.code, item?.description].filter(Boolean).join(' · ') || item?.id || '';
}

/**
 * The path of a component cycle through `id`, or null.
 * @param {object[]} items
 */
export function componentCycle(items, id) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const done = new Set();
  const path = [];
  const walk = (cur) => {
    if (path.includes(cur)) return [...path.slice(path.indexOf(cur)), cur];
    if (done.has(cur)) return null;
    path.push(cur);
    for (const c of byId.get(cur)?.components || []) {
      const found = walk(c.itemId);
      if (found) return found;
    }
    path.pop();
    done.add(cur);
    return null;
  };
  return walk(id);
}

function formulaError(formula, allowed) {
  const c = compile(formula);
  if (!c.ok) return c.error;
  for (const n of namesOf(c.ast)) if (!allowed.has(n)) return { code: 'unknown-name', detail: n };
  return null;
}

/** The names a formula of an item or column may use. */
export function formulaNames(list, { column = null } = {}) {
  const out = new Set(['count', 'length', 'area', 'volume', 'price', 'quantity']);
  for (const c of list?.columns || []) {
    if (c.type === 'number' && c.key !== column) out.add(c.key);
  }
  return out;
}

/**
 * What is wrong with an item within its list: {field, code, detail}[].
 */
export function validateItem(list, item) {
  const errors = [];
  if (item.code && (list.items || []).some((o) => o.id !== item.id && codeKey(o.code) === codeKey(item.code))) {
    errors.push({ field: 'code', code: 'duplicate-code', detail: item.code });
  }
  if (item.quantity === 'formula') {
    const allowed = formulaNames(list);
    allowed.delete('quantity');
    const e = formulaError(item.formula, allowed);
    if (e) errors.push({ field: 'formula', ...e });
  }
  for (const comp of item.components || []) {
    if (!itemById(list, comp.itemId) && comp.itemId !== item.id) {
      errors.push({ field: 'components', code: 'unknown-item', detail: comp.itemId });
      continue;
    }
    const e = formulaError(comp.formula, formulaNames(list));
    if (e) errors.push({ field: 'components', ...e });
  }
  const items = [...(list.items || []).filter((o) => o.id !== item.id), item];
  const cycle = componentCycle(items, item.id);
  if (cycle) {
    const names = cycle.map((id) => items.find((i) => i.id === id)?.code || id);
    errors.push({ field: 'components', code: 'cycle', detail: names.join(' > ') });
  }
  return errors;
}

/** Add or replace an item. Refuses a cycle and a duplicate code. */
export function putItem(list, raw) {
  if (isNewerList(list)) return { list, errors: [{ field: '', code: 'newer-version', detail: '' }] };
  const item = normalizeItem(raw);
  const errors = validateItem(list, item).filter((e) => e.code === 'cycle' || e.code === 'duplicate-code');
  if (errors.length) return { list, errors };
  const at = list.items.findIndex((i) => i.id === item.id);
  if (at < 0 && list.items.length >= MAX_ITEMS) return { list, errors: [{ field: '', code: 'too-many', detail: '' }] };
  const items = at < 0 ? [...list.items, item] : list.items.map((i, n) => (n === at ? item : i));
  return { list: { ...list, items }, item, errors: [] };
}

/** A copy of an item under a free code, added after it. */
export function duplicateItem(list, id) {
  const src = itemById(list, id);
  if (!src || isNewerList(list)) return { list, item: null };
  let code = src.code;
  if (code) {
    for (let n = 2; itemByCode(list, code); n++) code = `${src.code}-${n}`;
  }
  const item = { ...copyOf(src), id: newId(), code };
  const items = [...list.items];
  items.splice(items.indexOf(src) + 1, 0, item);
  return { list: { ...list, items }, item };
}

/** Remove items; components that pointed at them go too. */
export function removeItems(list, ids) {
  if (isNewerList(list)) return list;
  const gone = new Set(ids);
  return {
    ...list,
    items: list.items.filter((i) => !gone.has(i.id))
      .map((i) => (i.components.some((c) => gone.has(c.itemId))
        ? { ...i, components: i.components.filter((c) => !gone.has(c.itemId)) } : i)),
  };
}

export function addColumn(list, { name, type = 'text', ...rest }) {
  if (isNewerList(list) || list.columns.length >= MAX_COLUMNS) return { list, column: null };
  const column = normalizeColumn({ ...rest, name, type, key: columnKey(name, list.columns.map((c) => c.key)) });
  return { list: { ...list, columns: [...list.columns, column] }, column };
}

export function updateColumn(list, key, patch) {
  if (isNewerList(list)) return list;
  return { ...list, columns: list.columns.map((c) => (c.key === key ? normalizeColumn({ ...c, ...patch, key }) : c)) };
}

export function removeColumn(list, key) {
  if (isNewerList(list)) return list;
  return {
    ...list,
    columns: list.columns.filter((c) => c.key !== key),
    items: list.items.map((i) => {
      if (!(key in i.fields)) return i;
      const fields = { ...i.fields };
      delete fields[key];
      return { ...i, fields };
    }),
  };
}

/** Overrides an item accepts on a markup. */
export const OVERRIDE_KEYS = Object.freeze(['code', 'description', 'unit', 'price', 'fields']);

/** Only the deviating, usable fields; undefined when nothing deviates. */
export function normalizeOverrides(raw) {
  if (!isObject(raw)) return undefined;
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (k === '__proto__' || k === 'constructor') continue;
    if (k === 'price') { if (number(v) !== null) out.price = v; continue; }
    if (k === 'fields') {
      const f = normalizeFieldValues(v);
      if (Object.keys(f).length) out.fields = f;
      continue;
    }
    if (k === 'code' || k === 'description' || k === 'unit') { if (typeof v === 'string') out[k] = v.slice(0, MAX_TEXT); continue; }
    out[k] = v; // unknown keys of a newer version stay
  }
  return Object.keys(out).length ? out : undefined;
}

/** The item as it holds for one markup: its overrides win. */
export function effectiveItem(item, overrides) {
  const o = normalizeOverrides(overrides);
  if (!o) return item;
  const out = { ...item };
  for (const k of ['code', 'description', 'unit', 'price']) if (o[k] !== undefined) out[k] = o[k];
  if (o.fields) out.fields = { ...item.fields, ...o.fields };
  return out;
}
