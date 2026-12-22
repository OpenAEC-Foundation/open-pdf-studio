// Amounts of the estimate that are part of a page itself, for example of a
// schedule that was flattened. "Save copy without prices" cannot take page
// content out, so it warns first.
//
// Pure: no DOM, no app state.

// A price or amount as it can be written, with either decimal separator and
// without the thousands separators: 1250 -> 1250,00 and 1250.00.
function spellings(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value === 0) return [];
  const two = Math.abs(value).toFixed(2);
  return [two, two.replace('.', ',')];
}

// "1.250,00", "1,250.00" and "1 250,00" -> without their separators.
const plainNumbers = (text) => (String(text || '').match(/\d[\d.,'\u00a0\u202f ]*\d/g) || [])
  .map((n) => n.replace(/[.,'\u00a0\u202f ](?=\d{3}(?:\D|$))/g, ''));

/**
 * @param {string[]} pageTexts  the text of each page, without its markups
 * @param {{lines: {price: number|null, amount: number|null}[], total: number}} estimate
 * @returns {number[]} page numbers (from 1) where a price or amount is written
 */
export function pagesWithAmounts(pageTexts, estimate) {
  const wanted = new Set([
    ...(estimate?.lines || []).flatMap((l) => [...spellings(l.price), ...spellings(l.amount)]),
    ...spellings(estimate?.total),
  ]);
  if (!wanted.size) return [];
  return (pageTexts || []).flatMap((text, i) => (plainNumbers(text).some((n) => wanted.has(n)) ? [i + 1] : []));
}
