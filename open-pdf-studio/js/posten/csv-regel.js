// What an edited row of a schedule CSV changes of the item of a markup
// (issues 1401/1589). Pure: no DOM, no app state.

import { itemById, itemByCode, effectiveItem, normalizeOverrides, copyOf } from './model.js';
import { leesGetalOfNull } from '../core/getal-invoer.js';
import { formatGetal } from '../core/maat-notatie.js';

/**
 * What an edited CSV row changes of the item of a markup: another item by its
 * code, or own values of price, description and columns. A value equal to the
 * item's own, or an empty cell, removes the deviation.
 */
export function csvItemChange(list, ann, fields, currentId = ann.itemId) {
  const keys = Object.keys(fields).filter((k) => /^(itemCode|itemDescription|itemPrice)$|^col_/.test(k));
  if (!keys.length || !list) return null;
  let item = itemById(list, currentId);
  let overrides = copyOf(ann.itemOverrides || {});
  const set = {};
  const code = fields.itemCode;
  if (code && code.toLowerCase() !== String(effectiveItem(item || {}, overrides).code || '').toLowerCase()) {
    const target = itemByCode(list, code);
    if (!target) return { set: {}, unknown: code };
    item = target;
    set.itemId = target.id;
    overrides = {};
  }
  if (!item) return null;
  const own = overrides.fields || {};
  const same = (value, text) => text === '' || text === String(value ?? '')
    || (typeof value === 'number' && (leesGetalOfNull(text) === value || formatGetal(value, 2) === text));
  if ('itemPrice' in fields) {
    const t = fields.itemPrice;
    const v = leesGetalOfNull(t);
    if (same(item.price, t)) delete overrides.price;
    else if (v !== null) overrides.price = v;
  }
  if ('itemDescription' in fields) {
    if (same(item.description, fields.itemDescription)) delete overrides.description;
    else overrides.description = fields.itemDescription;
  }
  for (const k of keys.filter((x) => x.startsWith('col_'))) {
    const column = list.columns.find((c) => `col_${c.key}` === k);
    if (!column || column.type === 'formula') continue;
    const t = fields[k];
    const current = item.fields[column.key];
    if (same(current, t)) delete own[column.key];
    else if (column.type !== 'number') own[column.key] = t;
    else if (leesGetalOfNull(t) !== null) own[column.key] = leesGetalOfNull(t);
  }
  overrides.fields = own;
  const next = normalizeOverrides(overrides);
  if (set.itemId || JSON.stringify(next) !== JSON.stringify(normalizeOverrides(ann.itemOverrides))) {
    set.itemOverrides = next;
    set.itemId = set.itemId || currentId;
  }
  return Object.keys(set).length ? { set } : null;
}
