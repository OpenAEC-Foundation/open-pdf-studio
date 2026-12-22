// "Save copy without prices": the document as saving would write it, rewritten
// without prices, to a new file. The open file is not touched.

import { state, getActiveDocument } from '../core/state.js';
import { saveFileDialog, writeBinaryFileAtomic } from '../core/platform.js';
import { copyWithoutPrices } from './zonder-prijzen.js';

const samePath = (a, b) => String(a || '').replace(/\\/g, '/').toLowerCase() === String(b || '').replace(/\\/g, '/').toLowerCase();

/**
 * @returns {Promise<{ok: boolean, error?: 'cancelled'|'same-file'|'newer-version'|'unreadable-list', path?: string}>}
 */
export async function saveCopyWithoutPrices(doc = getActiveDocument(), { path = null } = {}) {
  if (!doc?.pdfDoc) return { ok: false, error: 'cancelled' };
  const base = String(doc.fileName || 'document').replace(/\.pdf$/i, '');
  const target = path || await saveFileDialog(`${base}-no-prices.pdf`, [{ name: 'PDF', extensions: ['pdf'] }]);
  if (!target) return { ok: false, error: 'cancelled' };
  if (state.documents.some((d) => samePath(d.filePath, target))) return { ok: false, error: 'same-file' };
  const { bouwMomentopname } = await import('../pdf/saver.js');
  const result = await copyWithoutPrices(await bouwMomentopname(doc, { deelKopie: true }));
  if (!result.ok) return result;
  await writeBinaryFileAtomic(target, result.bytes);
  return { ok: true, path: target };
}
