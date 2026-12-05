// Een DWF- of DWFx-tekening openen (#1367).
//
// Een DWFx wordt bij het openen een PDF: een nieuw, nog niet bewaard document
// op een tabblad met de naam van de tekening (Opslaan vraagt dus om een plek
// en schrijft een PDF). Dat werkt op het bureaublad en in de webversie, want
// de omzetting draait helemaal in JavaScript (naar-pdf.js).
//
// Een klassiek DWF-bestand (W2D-tekenstromen) wordt nog niet gelezen: dan
// komt er een duidelijke melding in plaats van stilte.
//
// Alle app-modules gaan via een dynamische import, zodat de open-routes dit
// bestand goedkoop kunnen laden.

import { isDwfBestand, dwfSoort, pdfNaamVoorDwf } from './dwf-soort.js';

export { isDwfBestand };

/** Fout met een sleutel uit dialogs.json (dwfOpen.*). */
class DwfFout extends Error {
  constructor(sleutel, detail) {
    super(detail || sleutel);
    this.sleutel = sleutel;
  }
}

async function leesBytes(pad) {
  const platform = await import('../../core/platform.js');
  if (platform.isTauri()) {
    try { await platform.invoke('allow_fs_scope', { path: pad }); } catch { /* het bereik kan al goed staan */ }
  }
  const data = await platform.readBinaryFile(pad);
  if (!data) throw new Error('file not found');
  return data instanceof Uint8Array ? data : new Uint8Array(data);
}

/**
 * Zet de bytes van een DWF/DWFx om naar PDF-bytes.
 * @returns {Promise<{pdfBytes: Uint8Array, paginas: Array<{breedtePt: number, hoogtePt: number}>, waarschuwingen: string[]}>}
 */
export async function dwfNaarPdf(bytes, naam) {
  const soort = dwfSoort(bytes);
  if (soort === 'klassiek') throw new DwfFout('classicNotSupported');
  if (soort !== 'pakket') throw new DwfFout('notADrawing');
  const { dwfxNaarPdf } = await import('./naar-pdf.js');
  try {
    return await dwfxNaarPdf(bytes, { titel: naam });
  } catch (e) {
    // Een ZIP zonder 2D-bladen is een DWF 6-pakket (W2D) of alleen 3D.
    if (e?.message === 'NO_SHEETS') throw new DwfFout(/\.dwf$/i.test(naam || '') ? 'classicNotSupported' : 'noSheets');
    throw e;
  }
}

/**
 * Opent een DWF- of DWFx-tekening als nieuw PDF-document.
 * @param {string} pad    pad (bureaublad) of bestandsnaam (webversie)
 * @param {{bytes?: Uint8Array, melden?: boolean}} [opties]
 *   bytes: al gelezen inhoud (slepen in de browser);
 *   melden: fouten aan de gebruiker tonen (standaard), of alleen teruggeven.
 * @returns {Promise<{ok: true, pages: number, warnings: string[]} | {ok: false, error: string}>}
 */
export async function openDwfBestand(pad, { bytes = null, melden = true } = {}) {
  const naam = String(pad || '').split(/[\\/]/).pop() || 'drawing.dwfx';
  const { showLoading, hideLoading } = await import('../../ui/chrome/dialogs.js');
  let uitkomst;
  try {
    showLoading('Converting drawing...');
    const data = bytes || await leesBytes(pad);
    uitkomst = await dwfNaarPdf(data, naam);
  } catch (e) {
    hideLoading();
    const { default: i18next } = await import('../../i18n/config.js');
    const bericht = e instanceof DwfFout
      ? i18next.t(`dwfOpen.${e.sleutel}`, { ns: 'dialogs', name: naam })
      : i18next.t('dwfOpen.failed', { ns: 'dialogs', name: naam, error: e?.message || String(e) });
    if (!(e instanceof DwfFout)) console.error('[dwfx] omzetten mislukt:', e);
    if (melden) {
      const { showMessage } = await import('../../bridge.js');
      showMessage(bericht);
    }
    return { ok: false, error: bericht };
  }
  if (uitkomst.waarschuwingen.length) {
    console.warn('[dwfx] benaderd of weggelaten:', uitkomst.waarschuwingen.join(', '));
  }
  const eerste = uitkomst.paginas[0];
  const { createBlankPDF } = await import('../loader.js');
  const gelukt = await createBlankPDF(eerste.breedtePt, eerste.hoogtePt, uitkomst.paginas.length, uitkomst.pdfBytes, {
    fileName: pdfNaamVoorDwf(naam) || null,
  });
  if (!gelukt) return { ok: false, error: 'the converted document could not be opened' };
  return { ok: true, pages: uitkomst.paginas.length, warnings: uitkomst.waarschuwingen };
}
