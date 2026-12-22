// The item list in the quantities schedule: item fields on every markup row,
// and the category "item" with one row per estimate line (issues 1401/1589).
//
// Pure apart from the registration in quantities/categories.js: the texts and
// the list come in from the caller.

import { setExtraFieldProvider, CATEGORY_ORDER } from '../quantities/categories.js';
import { buildEstimate } from './begroting.js';
import { emptyList } from './model.js';
import { priceDecimals } from './bedrag.js';

export const ESTIMATE_CONFIG = Object.freeze({
  categories: ['item'],
  fields: ['itemCode', 'itemDescription', 'itemQuantity', 'itemUnit', 'itemPrice', 'itemAmount', 'itemNote'],
  sort: [],
  itemize: true,
  format: {},
});

/** Does a schedule definition read the item list? */
export function usesItems(config) {
  const hit = (k) => /^(item|col_)/.test(k || '');
  return !!config && ((config.categories || []).includes('item') || (config.fields || []).some(hit)
    || (config.filters || []).some((f) => hit(f?.field)) || (config.sort || []).some((s) => hit(s?.field)));
}

let translate = (key) => key;
let currentList = () => null;

const field = (key, kind, get, extra = {}) => ({
  key, kind, unit: '', get, sum: false, ...extra,
  get label() { return translate(`field.${key}`); },
});
const post = (name) => (el) => (el.__post ? el.__post[name] ?? null : null);
const money = () => currentList()?.currency || '';
// The price column shows as many decimals as the most precise price has.
const decimalsOfPrices = () => Math.max(2, ...(currentList()?.items || []).map((i) => priceDecimals(i.price)));

function itemFields() {
  return [
    field('itemCode', 'text', post('code')),
    field('itemDescription', 'text', post('description')),
    field('itemUnit', 'text', post('unit')),
    field('itemQuantity', 'number', post('quantity')),
    field('itemPrice', 'number', post('price'), { dec: decimalsOfPrices(), unitOf: money }),
    field('itemAmount', 'number', post('amount'), { dec: 2, sum: true, unitOf: money }),
    field('itemNote', 'text', post('note')),
  ];
}

function columnFields() {
  return (currentList()?.columns || []).map((c) => {
    const numeric = c.type === 'number' || c.type === 'formula';
    return {
      key: `col_${c.key}`,
      kind: numeric ? 'number' : 'text',
      unit: '',
      dec: numeric ? c.decimals : undefined,
      sum: numeric && c.total,
      get: (el) => el.__post?.fields?.[c.key] ?? null,
      get label() { return c.name; },
    };
  });
}

function extraFields(category) {
  const fields = [...itemFields(), ...columnFields()];
  if (category === 'item') {
    fields.push(field('itemCount', 'number', post('count'), { dec: 0, sum: true }));
  }
  return fields;
}

/**
 * @param {{t: (key: string, o?: object) => string, list: () => object|null}} hooks
 */
export function registerScheduleFields({ t, list }) {
  translate = t;
  currentList = list;
  if (!CATEGORY_ORDER.includes('item')) CATEGORY_ORDER.push('item');
  setExtraFieldProvider(extraFields);
}

/** The reason text of an empty cell. */
export function problemText(errors, t) {
  return [...new Set((errors || []).map((e) => t(`problem.${e.code}`, { detail: e.detail || e.column || '' })))].join('; ');
}

const lineValues = (line, t) => ({
  code: line.code, description: line.description, unit: line.unit, quantity: line.quantity,
  price: line.price, amount: line.amount, fields: line.fields, count: line.count,
  note: [line.override ? t('deviates') : '',
    line.failed ? t('failedCount', { failed: line.failed, count: line.count }) : '',
    problemText(line.errors, t)].filter(Boolean).join(' · '),
});

/**
 * The rows of a schedule: markups with their item values, plus one row per
 * estimate line and one for markups without an item when the schedule asks for
 * the category "item".
 */
export function scheduleElements(elements, config, list, options, t) {
  const estimate = buildEstimate(list || emptyList(), elements, options);
  const out = elements.map((el) => {
    const per = estimate.perElement.get(el.id);
    if (!per) return el;
    const { line } = per;
    return {
      ...el,
      __post: {
        code: line.code, description: line.description, unit: per.unit || line.unit, quantity: per.value,
        price: line.price, amount: per.amount, fields: line.fields, count: 1,
        note: per.error ? problemText([per.error], t) : (line.override ? t('deviates') : ''),
      },
    };
  });
  if ((config?.categories || []).includes('item')) {
    for (const line of estimate.lines) out.push({ __category: 'item', type: 'itemLine', __post: lineValues(line, t) });
    if (estimate.noItem.count) {
      out.push({
        __category: 'item', type: 'itemLine',
        __post: {
          code: '', description: t('withoutItem'), unit: t('markups'), quantity: estimate.noItem.count,
          price: null, amount: null, fields: {}, count: estimate.noItem.count, note: '',
        },
      });
    }
  }
  return out;
}
