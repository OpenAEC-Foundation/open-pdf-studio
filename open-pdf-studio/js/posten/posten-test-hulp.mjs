// Shared by the node tests of js/posten: markups as they reach the estimate.
import { normalizeList } from './model.js';

export const list = (items, columns = [], extra = {}) => normalizeList({ version: 1, currency: 'EUR', columns, items, ...extra });

let n = 0;
export const area = (itemId, value, unit = 'm²', extra = {}) => ({
  id: `a${++n}`, type: 'measureArea', page: 1, itemId, measureValue: value, measureUnit: unit,
  points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }], ...extra,
});
export const distance = (itemId, value, unit = 'm', extra = {}) => ({
  id: `d${++n}`, type: 'measureDistance', page: 1, itemId, measureValue: value, measureUnit: unit,
  startX: 0, startY: 0, endX: 100, endY: 0, ...extra,
});
export const marker = (itemId, extra = {}) => ({ id: `c${++n}`, type: 'count', page: 1, itemId, x: 1, y: 1, ...extra });
