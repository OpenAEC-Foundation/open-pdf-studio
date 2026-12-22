// How the item list shows money: at least two decimals in the notation of the
// app, more when the value has them; a standalone amount carries the currency.

import { formatGetal } from '../core/maat-notatie.js';

/** The decimals of a stored number: at least 2, at most 6. */
export function priceDecimals(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 2;
  const [mantissa, exponent = '0'] = String(value).split('e');
  const decimals = (mantissa.split('.')[1] || '').length - Number(exponent);
  return Math.min(6, Math.max(2, decimals));
}

/** A price as shown in a field or a list; empty without a value. */
export const priceText = (value) => (typeof value === 'number' && Number.isFinite(value)
  ? formatGetal(value, priceDecimals(value)) : '');

/** An amount of money on its own. */
export const moneyText = (value, currency) => (priceText(value) ? `${priceText(value)} ${currency}` : '');

/** A typed price; grouping spaces of the notation are allowed. */
export const priceInput = (text) => String(text ?? '').replace(/[\s\u00a0\u202f]/g, '');
