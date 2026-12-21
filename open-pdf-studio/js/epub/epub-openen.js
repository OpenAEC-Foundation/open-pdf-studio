// Een EPUB openen in een tabblad. Net als bij een PDF maakt de open-route het
// tabblad (createTab); hier komt het boek erin. Het tabblad krijgt geen
// pdfDoc maar een lichte `doc.epub`; het boek zelf staat in epub-weergave.js.
//
// Alle app-modules gaan via een dynamische import, zodat de open-routes dit
// bestand goedkoop kunnen laden.

import { leesEpub } from './epub-boek.js';
import { EpubFout } from './zip.js';

/** Eindigt het pad of de naam op .epub? */
export function isEpubBestand(pad) {
  return /\.epub$/i.test(String(pad || '').trim());
}

async function leesBytes(pad) {
  const platform = await import('../core/platform.js');
  if (platform.isTauri()) {
    try { await platform.invoke('allow_fs_scope', { path: pad }); } catch { /* het bereik kan al goed staan */ }
  }
  const data = await platform.readBinaryFile(pad);
  if (!data) throw new EpubFout('readFailed');
  return data instanceof Uint8Array ? data : new Uint8Array(data);
}

/**
 * Vul het tabblad `docIndex` met het boek `filePath`.
 * @param {string} filePath  pad (bureaublad) of bestandsnaam (webversie, bytes in de webcache)
 * @param {number} docIndex
 * @param {Uint8Array|null} [bytes]  al gelezen inhoud
 * @returns {Promise<boolean>} true als het boek openstaat
 */
export async function openEpubInTab(filePath, docIndex, bytes = null) {
  const [{ state, getActiveDocument }, { default: i18next }] = await Promise.all([
    import('../core/state.js'),
    import('../i18n/config.js'),
  ]);
  const doc = state.documents[docIndex];
  if (!doc) return false;
  if (doc.epub || doc._isLoading) return !!doc.epub;
  doc._isLoading = true;
  const naam = String(filePath || '').split(/[\\/]/).pop() || 'book.epub';
  const { showLoading, hideLoading } = await import('../ui/chrome/dialogs.js');
  try {
    if (getActiveDocument() === doc) showLoading(i18next.t('epub.loading', { ns: 'dialogs' }));
    const data = bytes || await leesBytes(filePath);
    const boek = await leesEpub(data);
    // Gesloten tijdens het lezen: niets meer te tonen.
    if (!state.documents.includes(doc)) return false;
    const { registreerBoek } = await import('./epub-weergave.js');
    await registreerBoek(doc, boek, data);
    doc.epub = {
      titel: boek.metadata.titel || '',
      auteur: boek.metadata.auteur || '',
      taal: boek.metadata.taal || '',
      hoofdstukken: boek.spine.length,
    };
    if (getActiveDocument() === doc) {
      const { zetEpubWeergaveVoor } = await import('../ui/chrome/tabs.js');
      zetEpubWeergaveVoor(doc);
    }
    document.dispatchEvent(new CustomEvent('epub-loaded', { detail: { id: doc.id } }));
    return true;
  } catch (e) {
    const { showMessage } = await import('../bridge.js');
    const sleutel = e instanceof EpubFout ? e.sleutel : null;
    const bericht = sleutel
      ? i18next.t(`epub.error.${sleutel}`, { ns: 'dialogs', name: naam, defaultValue: i18next.t('epub.error.failed', { ns: 'dialogs', name: naam, error: e.message }) })
      : i18next.t('epub.error.failed', { ns: 'dialogs', name: naam, error: e?.message || String(e) });
    if (!sleutel) console.error('[epub] openen mislukt:', e);
    showMessage(bericht);
    // Een tabblad zonder boek heeft niets te tonen: weer sluiten.
    const index = state.documents.indexOf(doc);
    if (index !== -1) {
      const { closeTab } = await import('../ui/chrome/tabs.js');
      await closeTab(index, true);
    }
    return false;
  } finally {
    doc._isLoading = false;
    hideLoading();
  }
}
