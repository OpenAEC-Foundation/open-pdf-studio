// Gedeeld door de twee omzettingen (PDF -> EPUB en EPUB -> PDF): na het
// schrijven vragen of het resultaat meteen geopend moet worden.

import { isTauri, cacheWebFile } from '../core/platform.js';

/**
 * @param {{ titel: string, melding: string, doel: string, bytes: Uint8Array }} o
 *   doel: het pad (bureaublad) of de bestandsnaam (webversie, de bytes gaan in de webcache)
 * @returns {Promise<boolean>} true als het resultaat geopend is
 */
export async function vraagOpenen({ titel, melding, doel, bytes }) {
  const { showConfirm } = await import('../ui/chrome/confirm-dialog.js');
  if (!(await showConfirm({ title: titel, message: melding }))) return false;
  const { createTab } = await import('../ui/chrome/tabs.js');
  const { loadPDFIfNeeded } = await import('../pdf/loader.js');
  const naam = String(doel).split(/[\\/]/).pop();
  const pad = isTauri() ? doel : naam;
  if (!isTauri()) cacheWebFile(naam, bytes);
  const { index } = createTab(pad);
  await loadPDFIfNeeded(pad, index, isTauri() ? null : bytes);
  return true;
}
