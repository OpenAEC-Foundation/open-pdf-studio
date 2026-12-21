// Een EPUB-boek opslaan: de aantekeningen gaan als één extra bestand in het
// boek zelf (META-INF/org.openaec.annotations.json, epub-annot-formaat.js);
// al het andere in het archief blijft byte voor byte zoals het was
// (zip.js, schrijfZip). Het schrijven loopt via dezelfde veilige route als
// het opslaan van een PDF: eerst een tijdelijk bestand, dan vervangen
// (writeBinaryFileAtomic). In de browser is opslaan een download.
//
// Deze module is het ingangspunt voor opslaan en opslaan als van een boek;
// de PDF-saver komt er niet aan te pas (pdf/save-commands.js stuurt hierheen).

import i18next from '../i18n/config.js';
import { BESTAND, serialiseer } from './epub-annot-formaat.js';
import { leesZip, schrijfZip } from './zip.js';
import { sessieVan } from './epub-weergave.js';

const t = (sleutel, opties) => i18next.t(`epub.${sleutel}`, { ns: 'dialogs', ...opties });

/**
 * De bytes van het boek zoals opslaan ze zou schrijven.
 * Zonder aantekeningen en zonder bestaand aantekeningbestand blijft het boek
 * ongewijzigd: er komt dan geen extra bestand in.
 * @param {{ bytes: Uint8Array, boek: any, annotaties: object[], boekId: string, bestandExtra: object }} s
 */
export function bouwBoekBytes(s) {
  // Kijk in de bytes zoals ze nu zijn: na een eerdere keer opslaan staat het bestand er misschien in.
  const heeftBestand = leesZip(s.bytes).heeft(BESTAND);
  if (s.annotaties.length === 0) {
    return heeftBestand ? schrijfZip(s.bytes, { verwijder: [BESTAND] }) : s.bytes;
  }
  const tekst = serialiseer(s.annotaties, {
    boekId: s.boekId || s.boek.metadata.identifier || '',
    titel: s.boek.metadata.titel || '',
    extra: s.bestandExtra || {},
  });
  return schrijfZip(s.bytes, { voeg: [{ naam: BESTAND, data: tekst }] });
}

const naamUitPad = (pad) => String(pad || '').split(/[\\/]/).pop() || 'book.epub';

function standaardNaam(doc) {
  const naam = naamUitPad(doc.filePath || doc.fileName);
  return /\.epub$/i.test(naam) ? naam : `${naam}.epub`;
}

/**
 * Sla het boek op.
 * @param {object} doc  het tabblad
 * @param {{ opslaanAls?: boolean, pad?: string|null }} [opties]
 *   opslaanAls: altijd een doel kiezen (Opslaan als); pad: een vast doel (geen venster)
 * @returns {Promise<boolean>}
 */
export async function slaEpubOp(doc, { opslaanAls = false, pad = null } = {}) {
  const s = sessieVan(doc);
  if (!s || !s.bytes) return false;
  const platform = await import('../core/platform.js');
  const { showMessage } = await import('../bridge.js');
  const { opslaanNaarOpslaanAls } = await import('../pdf/bestand-openen.js');

  let doel = pad;
  const eigenPad = doc.filePath;
  // Een boek wordt nooit onder een .pdf-naam (of een andere naam dan .epub) als EPUB geschreven:
  // een .pdf-pad wordt een omzetting met de standaardinstellingen, de rest wordt geweigerd.
  if (pad && !/\.epub$/i.test(pad)) {
    if (!/\.pdf$/i.test(pad)) { showMessage(t('saveBadExtension', { path: pad })); return false; }
    const { schrijfBoekAlsPdf } = await import('./epub-naar-pdf.js');
    const r = await schrijfBoekAlsPdf(doc, pad);
    if (!r.ok) showMessage(t('saveFailed', { path: pad, error: r.error }));
    return r.ok;
  }
  // Alleen-lezen of zonder eigen bestand: een doel laten kiezen, nooit stil overschrijven.
  const kies = !doel && (opslaanAls || !eigenPad || opslaanNaarOpslaanAls(doc));
  if (kies) {
    doel = await platform.saveFileDialog(standaardNaam(doc), [{ name: 'EPUB', extensions: ['epub'] }, { name: 'PDF', extensions: ['pdf'] }]);
    if (!doel) return false;
    // Een PDF als doel: het boek wordt omgezet (papier en marges in een venster), niet als EPUB geschreven.
    if (/\.pdf$/i.test(doel)) {
      (await import('../solid/stores/dialogStore.js')).openDialog('epub-pdf', { pad: doel });
      return false;
    }
    if (!/\.epub$/i.test(doel)) doel += '.epub';
  }
  doel = doel || eigenPad;
  if (!doel) return false;

  let bytes;
  try {
    bytes = bouwBoekBytes(s);
  } catch (e) {
    console.error('[epub] boek niet samen te stellen:', e);
    showMessage(t('saveFailed', { path: doel, error: e?.message || String(e) }));
    return false;
  }
  try {
    await platform.writeBinaryFileAtomic(doel, bytes);
  } catch (e) {
    const msg = e?.message || String(e);
    if (/access is denied|permission denied|os error 5\b/i.test(msg)) {
      showMessage(i18next.t('fileWriteDenied', { path: doel }));
    } else {
      showMessage(t('saveFailed', { path: doel, error: msg }));
    }
    return false;
  }

  const verhuisd = doel !== doc.filePath;
  if (verhuisd) {
    doc.filePath = doel;
    doc.fileName = naamUitPad(doel);
    s.sleutel = doel;
    doc.bestandAlleenLezen = null;
  }
  s.bytes = bytes;
  s.geschiedenis.markeerOpgeslagen();
  const tabs = await import('../ui/chrome/tabs.js');
  tabs.markDocumentSaved(doc);
  tabs.updateWindowTitle();
  return true;
}
