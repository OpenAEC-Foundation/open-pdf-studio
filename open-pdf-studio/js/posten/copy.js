// "Save copy without prices": the document as saving would write it, rewritten
// without prices, to a new file. The open file is not touched.

import { state, getActiveDocument } from '../core/state.js';
import { saveFileDialog, writeBinaryFileAtomic } from '../core/platform.js';
import { copyWithoutPrices } from './zonder-prijzen.js';
import { pagesWithAmounts } from './bedragen-op-pagina.js';
import { estimateOf } from './app.js';

const samePath = (a, b) => String(a || '').replace(/\\/g, '/').toLowerCase() === String(b || '').replace(/\\/g, '/').toLowerCase();

/** Pages whose own content (not a markup) shows a price or amount, for example a flattened schedule. */
export async function pagesShowingAmounts(doc = getActiveDocument()) {
  const pdf = doc?.pdfDoc;
  if (!pdf) return [];
  const texts = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const content = await (await pdf.getPage(n)).getTextContent();
    texts.push(content.items.map((i) => i.str ?? '').join('\n'));
  }
  return pagesWithAmounts(texts, estimateOf(doc));
}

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
  const { maakCjkFontKeten } = await import('../pdf/saver/cjk-fonts.js');
  const result = await copyWithoutPrices(await bouwMomentopname(doc, { deelKopie: true }), { cjkFor: maakCjkFontKeten });
  if (!result.ok) return result;
  await writeBinaryFileAtomic(target, result.bytes);
  return { ok: true, path: target };
}
