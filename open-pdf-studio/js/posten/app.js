// The item list in the running app (issues 1401/1589): the list of the active
// document, changes as undo steps, and the hooks of posten/haken.js. Loaded
// only for a document with items or when the user opens them.

import { getActiveDocument } from '../core/state.js';
import { execute, beginUndoTransaction, endUndoTransaction } from '../core/undo-manager.js';
import { haken, meldStaat } from './haken.js';
import {
  emptyList, copyOf, itemById, itemByCode, putItem, addColumn, normalizeItem, newId, itemLabel,
  normalizeOverrides, removeItems,
} from './model.js';
import { buildEstimate } from './begroting.js';
import { cloneAnnotation } from '../annotations/factory.js';
import { metSchaalBronnen } from '../annotations/schaal-bronnen.js';
import { recordBulkModify } from '../core/undo-manager.js';
import { subsetFor, mergeItems } from './samenvoegen.js';
import { registerScheduleFields, scheduleElements, ESTIMATE_CONFIG } from './staat.js';
import { readItemList } from '../pdf/saver/posten-catalog.js';
import { mergePageItems, writeItemsForPages } from './paginas.js';
import { csvItemChange } from './csv-regel.js';
import { documentEenheid, verrijkVoorStaat } from '../solid/stores/staatElementen.js';
import { laadPostenTeksten, tp } from './teksten.js';

const textsReady = laadPostenTeksten().then(() => meldStaat());

export { emptyList, itemById, itemLabel, ESTIMATE_CONFIG };
export const ready = () => textsReady;
/** The name a new estimate gets, in the app language. */
export const estimateName = () => tp('estimate');

registerScheduleFields({ t: tp, list: () => getActiveDocument()?.postenlijst || null });

/** The list of a document; an empty one when it has none. */
export function listOf(doc = getActiveDocument()) {
  return doc?.postenlijst ? copyOf(doc.postenlijst) : emptyList();
}

/** Take the list of the file into the model, once. */
export function neemLijstUitBestand(doc, pdfLibDoc) {
  if (!doc || doc.postenlijst !== undefined || !pdfLibDoc) return;
  const list = readItemList(pdfLibDoc);
  if (!list) return;
  doc.postenlijst = list;
  meldStaat();
}

/** Wait until the file's list is in the model. Call before changing it. */
export async function ensureList(doc = getActiveDocument()) {
  await textsReady;
  if (!doc || doc.postenlijst !== undefined) return;
  const { getSharedPdfLibDoc } = await import('../pdf/loader.js');
  neemLijstUitBestand(doc, await getSharedPdfLibDoc(doc));
}

/** Change the list of the active document as one undo step. */
export function setList(doc, next) {
  if (!doc || doc !== getActiveDocument()) return false;
  const oldState = doc.postenlijst ? copyOf(doc.postenlijst) : emptyList(next.currency);
  if (JSON.stringify(oldState) === JSON.stringify(next)) return false;
  doc.postenlijst = copyOf(next);
  execute({ type: 'modifyItemList', oldState, newState: copyOf(next) });
  meldStaat();
  return true;
}

/** Run several changes as one undo step. */
export function asOneStep(fn) {
  beginUndoTransaction();
  try { return fn(); } finally { endUndoTransaction(); }
}

// ── Markups ────────────────────────────────────────────────────────────────

/** Markups that can carry an item. */
export const ITEM_TYPES = new Set([
  'measureDistance', 'measureArea', 'measurePerimeter', 'count', 'line', 'arrow', 'polyline', 'polygon',
  'box', 'circle', 'ellipse', 'cloud', 'cloudPolyline', 'filledArea', 'wall', 'arc', 'spline', 'draw',
  'stamp', 'image', 'parametricSymbol',
]);

// ── Count groups ───────────────────────────────────────────────────────────

/** The item of a count group: that of its markers, else the one chosen for
 *  the group while it is still empty. */
export function groupItemId(groupId, doc = getActiveDocument()) {
  if (!doc || !groupId) return null;
  const members = (doc.annotations || []).filter((a) => a.type === 'count' && a.categoryId === groupId);
  if (members.length) return members.find((a) => a.itemId)?.itemId || null;
  return doc.countGroupItems?.[groupId] || null;
}

export function rememberGroupItem(groupId, itemId, doc = getActiveDocument()) {
  if (doc && groupId) doc.countGroupItems = { ...(doc.countGroupItems || {}), [groupId]: itemId || null };
}

// ── Assigning ──────────────────────────────────────────────────────────────

const editable = (a) => !a.locked && !a.readOnly;

function modify(annotations, change) {
  const done = annotations.filter(editable);
  if (!done.length) return 0;
  const before = done.map((a) => cloneAnnotation(a));
  const now = new Date().toISOString();
  for (const a of done) { change(a); a.modifiedAt = now; }
  recordBulkModify(done, before);
  return done.length;
}

/**
 * Give markups an item (null takes it off). A count marker shares its item
 * with its group, so the whole group follows. A changed item drops the
 * overrides of the old one.
 */
export function assignItem(annotations, itemId, doc = getActiveDocument()) {
  const all = new Set(annotations || []);
  for (const a of annotations || []) {
    if (a.type !== 'count' || !a.categoryId) continue;
    rememberGroupItem(a.categoryId, itemId, doc);
    for (const b of doc.annotations) if (b.type === 'count' && b.categoryId === a.categoryId) all.add(b);
  }
  const changed = [...all].filter((a) => (a.itemId || null) !== (itemId || null));
  return modify(changed, (a) => {
    if (itemId) a.itemId = itemId;
    else delete a.itemId;
    delete a.itemOverrides;
  });
}

/** Choose the item of a count group, also of an empty one. */
export function setGroupItem(groupId, itemId, doc = getActiveDocument()) {
  rememberGroupItem(groupId, itemId, doc);
  const members = (doc?.annotations || []).filter((a) => a.type === 'count' && a.categoryId === groupId);
  meldStaat();
  return members.length ? assignItem(members, itemId, doc) : 0;
}

/**
 * Set or clear one deviating value on markups. `name` is code, description,
 * unit, price or `col_<key>`; a value equal to the item's own clears it.
 */
export function setOverride(annotations, name, value, doc = getActiveDocument()) {
  return modify((annotations || []).filter((a) => a.itemId), (a) => {
    const item = itemById(doc.postenlijst, a.itemId);
    if (!item) return;
    const o = copyOf(a.itemOverrides || {});
    const column = name.startsWith('col_') ? name.slice(4) : null;
    const own = column ? item.fields[column] : item[name];
    const clear = value === undefined || value === null || value === (own ?? '');
    if (column) {
      o.fields = { ...(o.fields || {}) };
      if (clear || value === '') delete o.fields[column];
      else o.fields[column] = value;
    } else if (clear || (name !== 'description' && value === '')) delete o[name];
    else o[name] = value;
    const next = normalizeOverrides(o);
    if (next) a.itemOverrides = next;
    else delete a.itemOverrides;
  });
}

/** The markups and count groups that use an item. */
export function usesOfItem(itemId, doc = getActiveDocument()) {
  const markups = (doc?.annotations || []).filter((a) => a.itemId === itemId);
  const parents = (doc?.postenlijst?.items || []).filter((i) => i.components.some((c) => c.itemId === itemId));
  return { markups, parents };
}

/** Delete an item and take it off the markups, as one step. */
export function deleteItem(itemId, doc = getActiveDocument()) {
  asOneStep(() => {
    assignItem(usesOfItem(itemId, doc).markups, null, doc);
    setList(doc, removeItems(listOf(doc), [itemId]));
  });
}

// ── The estimate ───────────────────────────────────────────────────────────

/** The estimate of the markups of a document (or of some of them). */
export function estimateOf(doc = getActiveDocument(), annotations = doc?.annotations) {
  const elements = metSchaalBronnen(() => (annotations || []).map((a) => verrijkVoorStaat(a)));
  return buildEstimate(doc?.postenlijst || emptyList(), elements, { documentUnit: documentEenheid(doc) });
}

// ── Hooks ──────────────────────────────────────────────────────────────────

haken.staatElementen = (doc, elements, config) => scheduleElements(elements, config, doc?.postenlijst,
  { documentUnit: documentEenheid(doc) }, tp);

// Count markers placed in a group with an item get it.
haken.telVelden = (groupId) => {
  const id = groupItemId(groupId);
  return id && itemById(getActiveDocument()?.postenlijst, id) ? { itemId: id } : {};
};
haken.groepItem = (groupId) => groupItemId(groupId);

// Copied markups carry the definition of their item along.
haken.bijKopie = (clones, doc = getActiveDocument()) => {
  for (const a of clones || []) {
    if (!a?.itemId) continue;
    const subset = subsetFor(doc?.postenlijst, [a.itemId]);
    if (subset) a._itemSource = subset;
  }
};

// Pasted markups: their items are merged into this document on code; the
// markups and the list change in one undo step.
haken.metPosten = (annotations, record) => {
  const doc = getActiveDocument();
  let list = doc?.postenlijst ? copyOf(doc.postenlijst) : null;
  let changed = false;
  for (const a of annotations) {
    const source = a._itemSource;
    delete a._itemSource;
    if (!source || !a.itemId) continue;
    const r = mergeItems(list, source);
    if (r.added.length) { list = r.list; changed = true; }
    const id = r.idMap.get(a.itemId);
    if (id) a.itemId = id;
  }
  if (!changed) return record();
  return asOneStep(() => { setList(doc, list); return record(); });
};

// ── The schedule CSV ───────────────────────────────────────────────────────

haken.csvPost = (ann, fields) => {
  const doc = getActiveDocument();
  const current = ann.itemId || (ann.type === 'count' ? groupItemId(ann.categoryId, doc) : null);
  return csvItemChange(doc?.postenlijst, ann, fields, current);
};

// ── Tool Sets ──────────────────────────────────────────────────────────────

/** The item of a markup as a tool set item carries it: code plus definition. */
export function toolDefinition(itemId, doc = getActiveDocument()) {
  const list = doc?.postenlijst;
  const item = itemById(list, itemId);
  if (!item) return null;
  const subset = subsetFor(list, [itemId]);
  const codeOf = (id) => itemById(subset, id)?.code || id;
  const strip = (i) => ({
    code: i.code, description: i.description, unit: i.unit, quantity: i.quantity, formula: i.formula,
    price: i.price, fields: copyOf(i.fields),
    components: i.components.map((c) => ({ code: codeOf(c.itemId), formula: c.formula })),
  });
  return {
    ...strip(item),
    columns: copyOf(subset.columns),
    parts: subset.items.filter((i) => i.id !== itemId).map(strip),
  };
}

/** The list with this definition in it; an item the list has under the code wins. */
export function listWithDefinition(list, def) {
  let next = list ? copyOf(list) : emptyList();
  const existing = itemByCode(next, def?.code);
  if (existing) return { list: next, itemId: existing.id };
  for (const col of def.columns || []) {
    if (!next.columns.some((c) => c.key === col.key)) next = { ...next, columns: [...next.columns, col] };
  }
  const idByCode = new Map(next.items.filter((i) => i.code).map((i) => [i.code.toLowerCase(), i.id]));
  const fresh = [];
  for (const d of [...(def.parts || []), def]) {
    const key = String(d.code || '').toLowerCase();
    if (d !== def && key && idByCode.has(key)) continue;
    const item = normalizeItem({ ...d, id: newId(), components: [], columns: undefined, parts: undefined });
    delete item.columns;
    delete item.parts;
    if (key) idByCode.set(key, item.id);
    fresh.push([item, d.components || []]);
  }
  next = { ...next, items: [...next.items, ...fresh.map(([item]) => item)] };
  for (const [item, components] of fresh) {
    const withParts = {
      ...item,
      components: components.map((c) => ({ itemId: idByCode.get(String(c.code).toLowerCase()), formula: c.formula }))
        .filter((c) => c.itemId),
    };
    const r = putItem(next, withParts);
    if (!r.errors.length) next = r.list;
  }
  return { list: next, itemId: fresh.length ? fresh[fresh.length - 1][0].id : null };
}

/**
 * A new markup drawn with a tool set item that carries an item. Returns the
 * list change to record together with the added markup.
 */
haken.gereedschapPost = (ann, def) => {
  const doc = getActiveDocument();
  if (!doc || !def) return null;
  const oldState = doc.postenlijst ? copyOf(doc.postenlijst) : emptyList();
  const r = listWithDefinition(doc.postenlijst, def);
  if (!r.itemId) return null;
  // Through the store first: a view may already have read the (empty) item of
  // the new markup, and only a write through the store tells it.
  const live = doc.annotations.find((a) => a.id === ann.id);
  if (live) live.itemId = r.itemId;
  ann.itemId = r.itemId;
  if (JSON.stringify(r.list) === JSON.stringify(oldState)) return null;
  doc.postenlijst = copyOf(r.list);
  meldStaat();
  return { type: 'modifyItemList', oldState, newState: r.list };
};

haken.definitie = (itemId, doc) => toolDefinition(itemId, doc);

// ── Pages between documents ────────────────────────────────────────────────

/** Pages from `srcDoc` were copied into `doc`: their items come along. */
export async function neemPostenMee(doc, srcDoc, pages) {
  const source = readItemList(srcDoc);
  if (!source) return;
  await ensureList(doc);
  const before = doc.postenlijst ? copyOf(doc.postenlijst) : null;
  const merged = mergePageItems(source, pages, before);
  if (!merged) return;
  doc._postenVoorPaginas = before || emptyList(merged.currency);
  doc.postenlijst = merged;
  meldStaat();
}

export { readItemList, writeItemsForPages, addColumn };

/** A new "estimate" schedule definition. */
export async function estimateSchedule(name) {
  await textsReady;
  const { addScheduleWithConfig } = await import('../solid/stores/schedulesStore.js');
  return addScheduleWithConfig({ name: name || tp('estimate'), templateId: 'estimate', config: copyOf(ESTIMATE_CONFIG) });
}
