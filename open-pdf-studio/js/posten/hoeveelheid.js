// The quantity of one markup for one item: what is measured, in m, m² and m³
// (or ft, ft², ft³ in an imperial document) whatever the drawing unit, and
// converted to the unit of the item. A quantity that does not fit is empty
// with a reason, never a wrong number.
//
// Pure: no DOM, no app state.

import { fieldByKey, categoryOf } from '../quantities/categories.js';
import { normaliseerEenheid, eenheidSoort, rekenOm } from '../quantities/eenheid-omrekening.js';
import { depthQuantity } from '../annotations/measure-depth.js';
import { calculate } from './formule.js';

const IMPERIAL = new Set(['ft', 'in', 'yd']);
export const BASE_UNITS = Object.freeze({
  metric: { length: 'm', area: 'm²', volume: 'm³' },
  imperial: { length: 'ft', area: 'ft²', volume: 'ft³' },
});

/** 'imperial' for a document whose scale is in feet, inches or yards. */
export function unitSystem(documentUnit) {
  return IMPERIAL.has(normaliseerEenheid(documentUnit || '')) ? 'imperial' : 'metric';
}

// Ways people write units in a bill of quantities.
const ALIASES = {
  length: { ml: 'm', lm: 'm', m1: 'm', lf: 'ft', lft: 'ft' },
  area: { sf: 'ft²', sqft: 'ft²', sqm: 'm²', sy: 'yd²' },
  volume: { cum: 'm³', cf: 'ft³', cft: 'ft³', cy: 'yd³' },
};

/**
 * The unit of an item as a convertible unit of the wanted kind, or null when
 * it is not one.
 */
export function itemUnitFor(unit, kind) {
  const raw = String(unit ?? '').trim();
  const alias = ALIASES[kind]?.[raw.toLowerCase()];
  if (alias) return alias;
  const n = normaliseerEenheid(raw);
  return eenheidSoort(n) === kind ? n : null;
}

/** The quantity kind that belongs to a unit ('count' when it is no measure). */
export function kindForUnit(unit) {
  for (const kind of ['length', 'area', 'volume']) if (itemUnitFor(unit, kind)) return kind;
  return 'count';
}

function fieldValue(el, key) {
  const f = fieldByKey([categoryOf(el)], key);
  if (!f) return null;
  const value = f.get(el);
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return { value, unit: (f.unitOf ? f.unitOf(el) : f.unit) || '' };
}

function toBase(m, kind, system) {
  if (!m) return null;
  const unit = normaliseerEenheid(m.unit);
  // Without a unit the number could be page points: not a quantity.
  if (eenheidSoort(unit) !== kind) return null;
  return rekenOm(m.value, unit, BASE_UNITS[system][kind]);
}

/**
 * count, length, area and volume of one markup in base units; null where the
 * markup has none. `el` is enriched as for the schedule (its scale).
 */
export function measurements(el, system = 'metric') {
  const out = { count: 1, length: null, area: null, volume: null };
  if (el?.type === 'count') return out;
  out.length = toBase(fieldValue(el, 'length'), 'length', system);
  const depth = depthQuantity(el);
  if (categoryOf(el) === 'area') out.area = toBase(fieldValue(el, 'area'), 'area', system);
  else if (depth?.kind === 'surface') out.area = toBase(depth, 'area', system);
  if (depth?.kind === 'volume') out.volume = toBase(depth, 'volume', system);
  return out;
}

/** Variables of a formula for one markup. */
export function formulaVars(list, item, measure, extra = {}) {
  const vars = { ...measure, price: item.price, ...extra };
  for (const c of list.columns || []) {
    if (c.type !== 'number') continue;
    const v = item.fields?.[c.key];
    vars[c.key] = typeof v === 'number' ? v : null;
  }
  return vars;
}

/** A missing measurement as the reason a cell is empty. */
export function measureProblem(error) {
  if (error.code === 'missing-value' && ['length', 'area', 'volume'].includes(error.detail)) {
    return { code: `no-${error.detail}`, detail: '' };
  }
  return error;
}

/**
 * The quantity of one markup for an item.
 * @returns {{value: number|null, unit: string, error: {code, detail}|null}}
 */
export function quantityFor(list, item, measure, system = 'metric') {
  if (item.quantity === 'formula') {
    const r = calculate(item.formula, formulaVars(list, item, measure));
    return r.ok ? { value: r.value, unit: item.unit, error: null }
      : { value: null, unit: item.unit, error: measureProblem(r.error) };
  }
  if (item.quantity === 'count') return { value: measure.count, unit: item.unit, error: null };
  const kind = item.quantity;
  const base = BASE_UNITS[system][kind];
  const unit = item.unit ? itemUnitFor(item.unit, kind) : base;
  if (!unit) return { value: null, unit: item.unit, error: { code: 'unit-mismatch', detail: item.unit } };
  const v = measure[kind];
  if (v == null) return { value: null, unit: item.unit || base, error: { code: `no-${kind}`, detail: '' } };
  return { value: rekenOm(v, base, unit), unit: item.unit || base, error: null };
}
