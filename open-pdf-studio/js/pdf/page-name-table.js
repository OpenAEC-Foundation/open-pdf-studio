import { boomVolgorde } from '../ui/panels/bladwijzer-boom.js';
import { labelVan, zijnGewoneNummers } from './pagina-labels.js';
import { parseCsv } from '../quantities/takeoff-tags.js';

export const fields = ['page', 'label', 'title', 'level'];
const header = ['Page', 'Page label', 'Bookmark', 'Level', 'Row ID'];

// Keep outline order even when destinations run backwards. Insert sheets that
// have no bookmark in the gaps. Row IDs let a sorted CSV keep destination/style.
export function tableRows(bookmarks, labels, count) {
  const byId = new Map(bookmarks.map(b => [b.id, b]));
  const order = boomVolgorde(bookmarks);
  if (order.length !== bookmarks.length) throw new Error('Invalid bookmark tree');
  const pages = new Set(bookmarks.map(b => b.page));
  const rows = [], depths = new Map();
  function add(page, b) {
    const level = b ? (depths.get(b.parentId) || 0) + 1 : '';
    if (b) depths.set(b.id, level);
    rows.push({ key: 'r' + (rows.length + 1), bookmarkId: b?.id ?? null,
      page: String(page), label: labelVan(labels, page), title: b?.title ?? '', level: String(level) });
  }
  let next = 1;
  function gaps(before) {
    while (next < before && next <= count) {
      if (!pages.has(next)) add(next);
      next++;
    }
  }
  for (const id of order) {
    const b = byId.get(id);
    gaps(b.page);
    add(b.page, b);
  }
  gaps(count + 1);
  return rows;
}

export function changed(row, initial) {
  return !initial || row.key !== initial.key || fields.some(k => row[k] !== initial[k]);
}

// A single label belongs to all rows for that page. Conflicting labels in
// one block stay visible for correction instead of silently taking the last.
export function editBlock(rows, start, column, cells) {
  if (start + cells.length > rows.length || cells.some(c => column + c.length > fields.length)) {
    throw new Error('Block outside table');
  }
  const next = rows.slice();
  const labels = new Map();
  cells.forEach((values, i) => {
    const row = { ...rows[start + i] };
    values.forEach((value, j) => { row[fields[column + j]] = value; });
    if (column <= 2 && column + values.length === 3) row.level = row.title.trim() ? row.level || '1' : '';
    if (column <= 1 && column + values.length > 1) {
      const prior = labels.get(row.page);
      labels.set(row.page, prior === undefined || prior === row.label ? row.label : null);
    }
    next[start + i] = row;
  });
  return next.map(r => labels.get(r.page) != null && labels.get(r.page) !== r.label
    ? { ...r, label: labels.get(r.page) } : r);
}

export function pasteBlock(rows, start, column, text) {
  return editBlock(rows, start, column, parseCsv(text, { delimiter: '\t', keepEmpty: true, strict: true }));
}

export function checkRows(rows, count) {
  const errors = new Map(), labels = new Map();
  let depth = 0;
  rows.forEach((r, i) => {
    const page = Number(r.page), level = Number(r.level);
    if (!/^[1-9]\d*$/.test(r.page) || page > count) { errors.set(i, 'page'); return; }
    if (labels.has(page) && labels.get(page) !== r.label) errors.set(i, 'label');
    labels.set(page, r.label);
    if (!r.title.trim()) {
      if (r.level) errors.set(i, 'title');
    } else if (!/^[1-9]\d*$/.test(r.level) || level > depth + 1 || level > 256) {
      errors.set(i, 'level');
    } else depth = level;
  });
  let missing = null;
  for (let p = 1; p <= count; p++) if (!labels.has(p)) { missing = p; break; }
  return { errors, missing, valid: !errors.size && !missing };
}

export function tableResult(rows, bookmarks, labels, count) {
  if (!checkRows(rows, count).valid) throw new Error('Invalid rows');
  const byId = new Map(bookmarks.map(b => [b.id, b]));
  const names = [], outline = [], stack = [], orders = new Map();
  let serial = 0;
  for (const r of rows) {
    const page = Number(r.page);
    names[page - 1] = r.label.trim() ? r.label : r.page;
    if (!r.title.trim()) continue;
    const existing = byId.get(r.bookmarkId);
    let id = existing?.id;
    if (!existing) {
      do { id = 'bm_table_' + (++serial); } while (byId.has(id));
    }
    stack.length = Number(r.level) - 1;
    const parentId = stack.at(-1) ?? null;
    const sortOrder = orders.get(parentId) ?? 0;
    orders.set(parentId, sortOrder + 1);
    stack.push(id);
    const base = existing ?? { top: null, left: null, zoom: null, expanded: true,
      bold: false, italic: false, color: null, fromPdf: false };
    outline.push({ ...base, id, page, title: r.title, parentId, sortOrder });
  }
  // An unchanged outline may be stored in a different array order, with
  // gaps in sortOrder. Leave the entire original model alone in that case.
  const order = boomVolgorde(bookmarks);
  const same = outline.length === bookmarks.length && outline.every((b, i) => {
    const old = byId.get(b.id);
    return old && b.id === order[i] && b.page === old.page && b.title === old.title && b.parentId === (old.parentId ?? null);
  });
  const sameLabels = names.every((name, i) => name === labelVan(labels, i + 1));
  return { bookmarks: same ? bookmarks : outline, labels: sameLabels ? labels : zijnGewoneNummers(names) ? null : names };
}

// Always quote fields, including semicolons used as delimiters by Excel.
// Escape spreadsheet formulas and literal leading apostrophes reversibly.
const shield = /^(?:'|[\t\r\n]|\s*[=+@-])/;
function cell(value) {
  const text = shield.test(value) ? "'" + value : value;
  return '"' + text.replaceAll('"', '""') + '"';
}
function decode(value) {
  return value.startsWith("'") && shield.test(value.slice(1)) ? value.slice(1) : value;
}
export function tableCsv(rows) {
  return [header.join(','), ...rows.map(r => [...fields.map(k => r[k]), r.key].map(cell).join(','))].join('\r\n');
}

export function readTableCsv(text, initial) {
  const [head, ...data] = parseCsv(text, { strict: true });
  if (!head || head.length !== header.length || head.some((s, i) => s !== header[i])) throw new Error('Invalid header');
  const remaining = new Map(initial.map(r => [r.key, r]));
  const rows = data.map(cells => {
    const [page, label, title, level, key] = cells.map(decode);
    if (cells.length !== header.length || (key && !remaining.has(key))) throw new Error('Invalid row ID or fields');
    const bookmarkId = remaining.get(key)?.bookmarkId ?? null;
    remaining.delete(key);
    return { page, label, title, level, key, bookmarkId };
  });
  // Clearing a title removes that bookmark. A truncated file must never
  // silently remove all the bookmarks after the last complete record.
  if (remaining.size) throw new Error('Incomplete file');
  return rows;
}
