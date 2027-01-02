// "Save copy without prices" (issues 1401/1589): a fully rewritten copy of the
// saved bytes without prices, amounts, confidential columns or overrides of
// those, also in placed schedule tables. Works on the file itself, so it
// covers pages whose markups were never loaded. Unreachable objects (older
// states of the list and of annotations) are not written.
//
// Only pdf-lib and pure modules.

import { PDFDocument, PDFName, PDFDict, PDFArray, PDFStream, PDFString, PDFHexString } from 'pdf-lib';
import { parseList, serializeList, isNewerList } from './model.js';
import { compile, namesOf } from './formule.js';
import { readItemsText, ITEMS_KEY } from '../pdf/saver/posten-catalog.js';
import { ruimOngebruikteObjectenOp } from '../pdf/saver/objecten-opruimen.js';
import { setTableAppearance } from '../pdf/saver/staat-tabel-ap.js';

const N = (s) => PDFName.of(s);

const reads = (formula, keys) => {
  if (!formula) return false;
  const c = compile(formula);
  // A formula that does not parse could hold anything: treat it as sensitive.
  return !c.ok || [...namesOf(c.ast)].some((n) => keys.has(n));
};

/** The names whose values must not leave: price, confidential columns and
 *  everything calculated from them. */
export function sensitiveNames(list) {
  const out = new Set(['price', 'amount']);
  for (const c of list?.columns || []) if (c.confidential) out.add(c.key);
  for (const c of list?.columns || []) if (c.type === 'formula' && reads(c.formula, out)) out.add(c.key);
  return out;
}

/** The list without prices. Only known fields survive. */
export function listWithoutPrices(list) {
  const secret = sensitiveNames(list);
  const formula = (f) => (reads(f, secret) ? '' : f || '');
  return {
    version: list.version,
    currency: list.currency,
    columns: list.columns.filter((c) => !secret.has(c.key)).map((c) => ({
      key: c.key, name: c.name, type: c.type, choices: c.choices, decimals: c.decimals,
      total: c.total, confidential: false, formula: formula(c.formula),
    })),
    items: list.items.map((i) => ({
      id: i.id, code: i.code, description: i.description, unit: i.unit, quantity: i.quantity,
      formula: formula(i.formula), price: null,
      fields: Object.fromEntries(Object.entries(i.fields)
        .filter(([k]) => !secret.has(k) && list.columns.some((c) => c.key === k))),
      components: i.components.map((c) => ({ itemId: c.itemId, formula: formula(c.formula) })),
    })),
  };
}

/** Overrides of a markup without prices and confidential values; null when nothing is left. */
export function overridesWithoutPrices(overrides, secret, columns) {
  const out = {};
  for (const k of ['code', 'description', 'unit']) if (typeof overrides?.[k] === 'string') out[k] = overrides[k];
  const fields = Object.fromEntries(Object.entries(overrides?.fields || {})
    .filter(([k]) => !secret.has(k) && columns.some((c) => c.key === k)));
  if (Object.keys(fields).length) out.fields = fields;
  return Object.keys(out).length ? out : null;
}

/** A placed table without the sensitive columns, or null when it cannot be told what its columns hold. */
export function tableWithoutPrices(table, secret) {
  if (!Array.isArray(table?.columns) || !Array.isArray(table?.columnKeys) || !Array.isArray(table?.rows)
      || table.columns.length !== table.columnKeys.length) return null;
  const hidden = (key) => key === 'itemPrice' || key === 'itemAmount'
    || (String(key).startsWith('col_') && secret.has(String(key).slice(4)));
  const keep = table.columnKeys.map((k, i) => (hidden(k) ? -1 : i)).filter((i) => i >= 0);
  const hideGroups = table.groupField != null && hidden(table.groupField);
  const rows = table.rows.map((row) => {
    const cells = Array.isArray(row?.cells) ? row.cells : [];
    if (row?.group) return { ...row, cells: [hideGroups ? '' : cells[0] ?? ''] };
    const kept = keep.map((i) => cells[i] ?? '');
    // The label of a total row sits in the first column.
    if (row?.total && keep[0] !== 0 && kept.length) kept[0] = cells[0] ?? '';
    return { ...row, cells: kept };
  });
  return {
    scheduleId: table.scheduleId, title: table.title,
    columns: keep.map((i) => table.columns[i]), columnKeys: keep.map((i) => table.columnKeys[i]),
    ...(table.groupField && !hideGroups ? { groupField: table.groupField } : {}),
    rows,
  };
}

const textOf = (v) => (v instanceof PDFString || v instanceof PDFHexString ? v.decodeText() : null);
const jsonOf = (v) => { try { return JSON.parse(textOf(v)); } catch { return null; } };

/** Every dictionary of the document, direct ones included. */
function* dictionaries(context) {
  const seen = new Set();
  const stack = context.enumerateIndirectObjects().map(([, o]) => o);
  while (stack.length) {
    let o = stack.pop();
    if (o instanceof PDFStream) o = o.dict;
    if (seen.has(o)) continue;
    if (o instanceof PDFDict) {
      seen.add(o);
      yield o;
      for (const [, v] of o.entries()) stack.push(v);
    } else if (o instanceof PDFArray) {
      seen.add(o);
      for (const v of o.asArray()) stack.push(v);
    }
  }
}

/**
 * @param {Uint8Array} bytes  the document as saving would write it
 * @param {{cjkFor?: (pdfDoc: object) => object}} [options]  the fallback fonts
 *   for redrawing placed tables
 * @returns {Promise<{ok: true, bytes: Uint8Array} | {ok: false, error: 'newer-version'|'unreadable-list'}>}
 */
export async function copyWithoutPrices(bytes, { cjkFor = null } = {}) {
  const pdfDoc = await PDFDocument.load(bytes, { updateMetadata: false });
  const context = pdfDoc.context;
  const stored = pdfDoc.catalog.get(N(ITEMS_KEY)) !== undefined;
  const list = stored ? parseList(readItemsText(pdfDoc)) : null;
  if (stored && !list) return { ok: false, error: 'unreadable-list' };
  if (list && isNewerList(list)) return { ok: false, error: 'newer-version' };
  const secret = sensitiveNames(list);
  const columns = list?.columns || [];
  if (list) {
    // A fresh object: the old one becomes unreachable and is not written.
    const stream = context.flateStream(new TextEncoder().encode(serializeList(listWithoutPrices(list))));
    pdfDoc.catalog.set(N(ITEMS_KEY), context.register(stream));
  }

  // The /Rotate of the page each annotation is on, for redrawing tables.
  const rotations = new Map();
  for (const page of pdfDoc.getPages()) {
    const annots = page.node.lookup(N('Annots'));
    if (!(annots instanceof PDFArray)) continue;
    for (let i = 0; i < annots.size(); i++) rotations.set(annots.lookup(i), page.getRotation().angle);
  }
  const cjk = cjkFor ? cjkFor(pdfDoc) : null;

  for (const dict of [...dictionaries(context)]) {
    const overrides = dict.lookup(N('OPS_ItemOverrides'));
    if (overrides !== undefined) {
      const out = overridesWithoutPrices(jsonOf(overrides), secret, columns);
      if (out) dict.set(N('OPS_ItemOverrides'), PDFHexString.fromText(JSON.stringify(out)));
      else dict.delete(N('OPS_ItemOverrides'));
    }
    const table = dict.lookup(N('OPS_ScheduleTable'));
    if (table !== undefined) {
      const before = jsonOf(table);
      // Freeze the copy: a linked config can include price filters even
      // when the displayed columns contain no prices.
      if (before?.linkedQuantities) {
        delete before.linkedQuantities;
        dict.set(N('OPS_ScheduleTable'), PDFHexString.fromText(JSON.stringify(before)));
      }
      // A table without item columns holds no prices and stays as it is.
      if (Array.isArray(before?.columnKeys) && !before.columnKeys.some((k) => /^(item|col_)/.test(k))) continue;
      const out = tableWithoutPrices(before, secret);
      // The old drawing still shows the old columns: draw it anew.
      dict.delete(N('AP'));
      if (!out) { dict.delete(N('OPS_ScheduleTable')); continue; }
      dict.set(N('OPS_ScheduleTable'), PDFHexString.fromText(JSON.stringify(out)));
      const rect = dict.lookup(N('Rect')).asArray().map((v) => context.lookup(v).asNumber());
      const rotate = rotations.get(dict) || 0;
      const opacity = dict.lookup(N('CA'))?.asNumber?.() ?? 1;
      const width = rotate % 180 ? rect[3] - rect[1] : rect[2] - rect[0];
      await setTableAppearance(pdfDoc, dict, { ...out, width }, { rect, rotate, opacity, cjk });
    }
  }

  ruimOngebruikteObjectenOp(pdfDoc);
  return { ok: true, bytes: new Uint8Array(await pdfDoc.save({ updateFieldAppearances: false, addDefaultPage: false })) };
}
