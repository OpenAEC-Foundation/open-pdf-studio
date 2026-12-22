// The item list to CSV and back. Import merges on code and is previewed
// before anything changes. Headers are fixed English words so a file can be
// read back in any language; own columns use their name.
//
// Pure: no DOM, no app state.

import { parseCsv } from '../quantities/takeoff-tags.js';
import { leesGetalOfNull } from '../core/getal-invoer.js';
import { naarOpslag } from './formule.js';
import { itemByCode, addColumn, putItem, newId, QUANTITY_KINDS, isNewerList, copyOf } from './model.js';

export const HEADERS = Object.freeze(['Code', 'Description', 'Unit', 'Quantity', 'Formula', 'Price', 'Components']);

// A spreadsheet would evaluate a cell that starts like a formula.
const NUMBER = /^-?\d+(?:\.\d+)?$/;
export function csvCell(value) {
  let s = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(s) && !NUMBER.test(s)) s = `'${s}`;
  return /^'|[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const unshield = (s) => (/^'[=+\-@\t\r]/.test(s) ? s.slice(1) : s);

const componentText = (list, item) => item.components
  .map((c) => `${list.items.find((i) => i.id === c.itemId)?.code || c.itemId}: ${c.formula}`)
  .join(' | ');

export function listToCsv(list) {
  const own = list.columns.filter((c) => c.type !== 'formula');
  const lines = [[...HEADERS, ...own.map((c) => c.name)].map(csvCell).join(',')];
  for (const i of list.items) {
    lines.push([i.code, i.description, i.unit, i.quantity, i.formula, i.price ?? '', componentText(list, i),
      ...own.map((c) => i.fields[c.key] ?? '')].map(csvCell).join(','));
  }
  return lines.join('\n');
}

const key = (s) => String(s ?? '').trim().toLowerCase();

/**
 * What importing this file would do.
 * @param {object} list
 * @param {string} source  CSV text
 * @param {{decimal?: ',' | '.'}} [options]  decimal sign for formulas
 * @returns {{ok: false, error: 'empty'|'no-code-column'|'newer-version'} |
 *   {ok: true, list: object, added: object[], changed: {code, fields: string[]}[],
 *    unchanged: number, skipped: {row: number, reason: string}[], newColumns: string[]}}
 */
export function planImport(list, source, { decimal = '.' } = {}) {
  if (isNewerList(list)) return { ok: false, error: 'newer-version' };
  const rows = parseCsv(source);
  if (rows.length < 2) return { ok: false, error: 'empty' };
  const header = rows[0].map(key);
  const at = Object.fromEntries(HEADERS.map((h) => [h.toLowerCase(), header.indexOf(h.toLowerCase())]));
  if (at.code < 0) return { ok: false, error: 'no-code-column' };

  let next = list;
  const columnAt = [];
  const newColumns = [];
  rows[0].forEach((name, i) => {
    if (HEADERS.some((h) => key(h) === key(name)) || !String(name).trim() || key(name) === 'id') return;
    let col = next.columns.find((c) => key(c.name) === key(name) || c.key === key(name));
    if (!col) {
      const values = rows.slice(1).map((r) => String(r[i] ?? '').trim()).filter(Boolean);
      const type = values.length && values.every((v) => leesGetalOfNull(v) !== null) ? 'number' : 'text';
      const r = addColumn(next, { name: String(name).trim(), type });
      next = r.list;
      col = r.column;
      if (col) newColumns.push(col.name);
    }
    if (col && col.type !== 'formula') columnAt.push([col, i]);
  });

  const cell = (row, i) => unshield(String(row[i] ?? '')).trim();
  const skipped = [];
  const seen = new Set();
  const drafts = [];
  rows.slice(1).forEach((row, n) => {
    const code = cell(row, at.code);
    if (!code) { skipped.push({ row: n + 2, reason: 'no-code' }); return; }
    if (seen.has(key(code))) { skipped.push({ row: n + 2, reason: 'duplicate-code' }); return; }
    seen.add(key(code));
    const old = itemByCode(next, code);
    const item = old ? copyOf(old) : { id: newId(), code, quantity: 'count', fields: {}, components: [] };
    if (at.description >= 0) item.description = cell(row, at.description);
    if (at.unit >= 0) item.unit = cell(row, at.unit);
    if (at.quantity >= 0 && QUANTITY_KINDS.includes(key(cell(row, at.quantity)))) item.quantity = key(cell(row, at.quantity));
    if (at.formula >= 0) item.formula = naarOpslag(cell(row, at.formula), decimal);
    if (at.price >= 0) {
      const t = cell(row, at.price);
      const v = t === '' ? null : leesGetalOfNull(t);
      if (t !== '' && v === null) skipped.push({ row: n + 2, reason: 'bad-price' });
      else item.price = v;
    }
    for (const [col, i] of columnAt) {
      const t = cell(row, i);
      if (t === '') delete item.fields[col.key];
      else if (col.type === 'number') {
        const v = leesGetalOfNull(t);
        if (v !== null) item.fields[col.key] = v;
        else skipped.push({ row: n + 2, reason: 'bad-number' });
      } else item.fields[col.key] = t;
    }
    drafts.push({ item, old, row: n + 2, components: at.components >= 0 ? cell(row, at.components) : null });
  });

  // Items first, so that components can point at items of the same file.
  const put = (draft) => {
    const r = putItem(next, draft.item);
    if (r.errors.length) { skipped.push({ row: draft.row, reason: r.errors[0].code }); return false; }
    next = r.list;
    draft.item = r.item;
    return true;
  };
  const ok = drafts.filter((d) => put(d));
  for (const d of ok) {
    if (d.components === null) continue;
    const components = [];
    for (const part of d.components.split('|').map((s) => s.trim()).filter(Boolean)) {
      const sep = part.indexOf(':');
      const child = sep > 0 ? itemByCode(next, part.slice(0, sep)) : null;
      if (!child) { skipped.push({ row: d.row, reason: 'unknown-component' }); continue; }
      components.push({ itemId: child.id, formula: naarOpslag(part.slice(sep + 1), decimal) });
    }
    put({ ...d, item: { ...d.item, components } });
  }

  const added = [];
  const changed = [];
  let unchanged = 0;
  for (const d of ok) {
    const now = itemByCode(next, d.item.code);
    if (!d.old) { added.push(now); continue; }
    const fields = ['description', 'unit', 'quantity', 'formula', 'price', 'fields', 'components']
      .filter((k) => JSON.stringify(now[k]) !== JSON.stringify(d.old[k]));
    if (fields.length) changed.push({ code: now.code, fields, oldPrice: d.old.price, newPrice: now.price });
    else unchanged++;
  }
  return { ok: true, list: next, added, changed, unchanged, skipped, newColumns };
}
