// The estimate: the quantity, price and amount per item over all markups of a
// document. Money is rounded to two decimals per line, and the total adds up
// those rounded amounts, so it agrees with what is shown. A markup with an
// own price (or other deviation) is a line of its own within its item.
//
// Pure: no DOM, no app state.

import { itemById, effectiveItem, normalizeOverrides, isNewerList } from './model.js';
import { measurements, quantityFor, formulaVars, measureProblem, unitSystem } from './hoeveelheid.js';
import { calculate, roundHalfUp } from './formule.js';

export const MAX_COMPONENT_DEPTH = 10;

/** Money: two decimals, half away from zero. */
export const roundMoney = (v) => roundHalfUp(v, 2);
const cents = (v) => Math.round(roundMoney(v) * 100);
const clean = (v) => Number(v.toPrecision(12));

/** Markups that are a quantity: without an item they are reported. */
export const MEASURE_TYPES = new Set(['measureDistance', 'measureArea', 'measurePerimeter', 'count']);

const stable = (o) => JSON.stringify(o, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v)
  ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));

/** Values of the own columns of one line, formula columns calculated. */
export function columnValues(list, item, line) {
  const values = {};
  const errors = [];
  const vars = formulaVars(list, item, { count: line.count, length: null, area: null, volume: null },
    { quantity: line.quantity, price: line.price });
  for (const c of list.columns || []) {
    if (c.type === 'formula') {
      const r = calculate(c.formula, vars);
      values[c.key] = r.ok ? clean(r.value) : null;
      // A value the formula needs and the line does not have (no price yet)
      // leaves the cell empty without a complaint.
      if (!r.ok && r.error.code !== 'missing-value') errors.push({ ...r.error, column: c.key });
    } else {
      const v = item.fields?.[c.key];
      values[c.key] = v === undefined ? (c.type === 'number' ? null : '') : v;
    }
  }
  return { values, errors };
}

/**
 * @param {object} list  the item list of the document
 * @param {object[]} elements  markups, enriched with their scale as for the schedule
 * @param {{documentUnit?: string|null, groups?: Record<string,string>}} [options]
 *   groups: item per count group, for markers that have no item of their own
 * @returns {{lines: object[], total: number, incomplete: boolean,
 *   noItem: {count: number, ids: string[]}, perElement: Map<string, object>}}
 */
export function buildEstimate(list, elements, { documentUnit = null, groups = null } = {}) {
  const system = unitSystem(documentUnit);
  const lines = new Map();
  const noItem = { count: 0, ids: [] };
  const perElement = new Map();

  const lineFor = (item, overrides) => {
    const o = normalizeOverrides(overrides);
    const key = `${item.id}|${o ? stable(o) : ''}`;
    let line = lines.get(key);
    if (!line) {
      const eff = effectiveItem(item, o);
      line = {
        key, itemId: item.id, item: eff, override: !!o,
        code: eff.code, description: eff.description, unit: eff.unit, price: eff.price,
        sum: 0, count: 0, failed: 0, errors: [], parts: [], ids: [],
      };
      lines.set(key, line);
    }
    return line;
  };

  const add = (line, el, q) => {
    line.count++;
    line.ids.push(el.id);
    if (q.unit && !line.unit) line.unit = q.unit;
    if (q.error || q.value == null) {
      line.failed++;
      const e = q.error || { code: 'not-a-number', detail: '' };
      if (!line.errors.some((x) => x.code === e.code && x.detail === e.detail)) line.errors.push(e);
    } else {
      line.sum += q.value;
      line.parts.push({ id: el.id, value: q.value });
    }
  };

  const components = (el, item, measure, parentQuantity, path) => {
    for (const comp of item.components || []) {
      const child = itemById(list, comp.itemId);
      if (!child) continue;
      const line = lineFor(child, null);
      let q;
      if (path.includes(child.id) || path.length >= MAX_COMPONENT_DEPTH) {
        q = { value: null, unit: child.unit, error: { code: 'cycle', detail: child.code } };
        add(line, el, q);
        continue;
      }
      const r = calculate(comp.formula, formulaVars(list, child, measure, { quantity: parentQuantity }));
      q = r.ok ? { value: r.value, unit: child.unit, error: null }
        : { value: null, unit: child.unit, error: measureProblem(r.error) };
      add(line, el, q);
      components(el, child, measure, q.value, [...path, child.id]);
    }
  };

  for (const el of elements || []) {
    const itemId = el.itemId || (el.type === 'count' && groups ? groups[el.categoryId] : null);
    const item = itemId ? itemById(list, itemId) : null;
    if (!item) {
      if (MEASURE_TYPES.has(el.type)) { noItem.count++; noItem.ids.push(el.id); }
      continue;
    }
    const measure = measurements(el, system);
    const eff = effectiveItem(item, el.itemOverrides);
    const q = quantityFor(list, eff, measure, system);
    const line = lineFor(item, el.itemOverrides);
    add(line, el, q);
    perElement.set(el.id, { line, value: q.value, unit: q.unit, error: q.error, amount: null });
    components(el, item, measure, q.value, [item.id]);
  }

  let totalCents = 0;
  let incomplete = false;
  const order = new Map((list.items || []).map((i, n) => [i.id, n]));
  const out = [...lines.values()].sort((a, b) => (order.get(a.itemId) - order.get(b.itemId))
    || (a.override ? 1 : 0) - (b.override ? 1 : 0));
  for (const line of out) {
    // A total over only the measurements that fit would be a wrong number.
    line.quantity = line.failed ? null : clean(line.sum);
    line.amount = line.quantity != null && line.price != null ? roundMoney(line.quantity * line.price) : null;
    if (line.failed) incomplete = true;
    if (line.amount != null) totalCents += cents(line.amount);
    const cv = columnValues(list, line.item, line);
    line.fields = cv.values;
    for (const e of cv.errors) line.errors.push(e);
    // The amount of each markup: the cents of the line spread over its
    // markups, so their sum is the amount of the line.
    if (line.price != null) {
      let cum = 0, given = 0;
      for (const part of line.parts) {
        cum += part.value;
        const upTo = cents(clean(cum) * line.price);
        const entry = perElement.get(part.id);
        if (entry && entry.line === line) entry.amount = (upTo - given) / 100;
        given = upTo;
      }
    }
  }
  return { lines: out, total: totalCents / 100, incomplete, noItem, perElement, readOnly: isNewerList(list) };
}
