// "Digitaal ondertekenen" (#374, spec §3.1): het opgeslagen bestand
// ondertekenen met een certificaat uit een .p12/.pfx of uit Windows.
// De cryptografie en de incrementele toevoeging doet Rust. Hier
// staan de stappen eromheen: eerst opslaan, vak kiezen, weergave tekenen,
// doelbestand kiezen, ondertekenen en het resultaat openen.
//
// Ondertekenen werkt op het bestand zoals het op schijf staat. Daarmee zitten
// alle eerder toegevoegde annotaties in het ondertekende bestand, en de bron
// verandert niet. Later gewoon opslaan herschrijft het bestand en maakt de
// handtekening ongeldig; daarvoor waarschuwt verificatie.js al.

export { getSavedSignatures as opgeslagenAfbeeldingen } from '../../annotations/signature-storage.js';
import { getSavedSignatures as opgeslagenAfbeeldingen } from '../../annotations/signature-storage.js';
import { getActiveDocument, state } from '../../core/state.js';
import { invoke, isMobile, isTauri, openFileDialog, saveFileDialog } from '../../core/platform.js';
import { leesOpslagJson, schrijfOpslagJson } from '../../core/opslag.js';
import i18next from '../../i18n/config.js';
import { standaardDoelPad, doelIsGeopend } from '../print-doel.js';
import { heeftBeveiligdeInhoud } from '../wachtwoord-pdf.js';
import { isOpgeslagenVersie } from './opgeslagen-versie.js';
import {
  pdfDatum, foutMelding, isTijdstempelFout, weergaveRegels, vakNaarPdf, weergaveMaat, normaliseerKeuzes,
  bruikbaarWindowsCertificaat,
} from './ondertekenen-regels.js';

const OPSLAG = 'digitalSignOptions';

export const ONDERTEKEND_ACHTERVOEGSEL = ' (signed)';

const t = (sleutel, opties) => i18next.t(`dialogs:digitalSign.${sleutel}`, opties);

/**
 * Het bestand op schijf dat ondertekend wordt, of null.
 *  - Na een paginabewerking rendert het document uit een werkkopie
 *    (`filePath`); het opgeslagen bestand staat dan in `saveTargetPath`.
 *  - Een beveiligd document (wachtwoord of rechten, #378) rendert uit een
 *    ontsleutelde werkkopie en het origineel is versleuteld: niet ondertekenen.
 *  - Een naamloos document heeft geen bestand op schijf.
 */
function bronVoorOndertekenen(doc) {
  if (!doc || doc.isUntitled || heeftBeveiligdeInhoud(doc)) return null;
  return doc.saveTargetPath || doc.filePath || null;
}

async function melding(tekst) {
  const { showMessage } = await import('../../solid/stores/dialogStore.js');
  showMessage(tekst);
}

export function leesKeuzes() {
  return normaliseerKeuzes(leesOpslagJson(OPSLAG, null));
}

export function bewaarKeuzes(keuzes) {
  // Onthouden is een gemak: een volle opslag mag het ondertekenen niet tegenhouden.
  try {
    schrijfOpslagJson(OPSLAG, normaliseerKeuzes(keuzes));
  } catch (e) {
    console.warn('[handtekening] keuzes niet bewaard:', e);
  }
}

/**
 * Knop "Digitaal ondertekenen": controleert het document, laat het zo nodig
 * eerst opslaan en opent de dialoog.
 */
export async function startDigitaalOndertekenen() {
  const doc = getActiveDocument();
  if (!doc?.pdfDoc) return;
  if (!isTauri()) {
    await melding(t('desktopOnly'));
    return;
  }
  if (heeftBeveiligdeInhoud(doc)) {
    await melding(t('errors.encrypted'));
    return;
  }
  if (doc.modified || doc.isUntitled || !doc.filePath) {
    const { showConfirm } = await import('../../ui/chrome/confirm-dialog.js');
    if (getActiveDocument() !== doc || !(await showConfirm({ title: t('title'), message: t('saveFirst') }))) return;
    const { savePDF } = await import('../saver.js');
    if (getActiveDocument() !== doc || !(await savePDF())) return;
  }
  if (!bronVoorOndertekenen(doc) || doc.modified) {
    await melding(t('notSaved'));
    return;
  }
  const { openDialog } = await import('../../solid/stores/dialogStore.js');
  if (getActiveDocument() !== doc) return;
  openDialog('digital-sign', { docId: doc.id ?? null });
}

/** Bestand kiezen; null bij afbreken. */
export async function kiesCertificaatbestand() {
  const r = await openFileDialog(['p12', 'pfx']);
  return Array.isArray(r) ? (r[0] || null) : (r || null);
}

/** Gegevens van het certificaat (pdf_certificate_info); gooit de foutcode van Rust. */
export function leesCertificaat(pad, wachtwoord) {
  return invoke('pdf_certificate_info', { pad, wachtwoord });
}

export function heeftWindowsCertificaten() {
  try {
    return isTauri() && !isMobile() && window.__TAURI__?.os?.type?.() === 'windows';
  } catch {
    return false;
  }
}

export async function leesWindowsCertificaten() {
  if (!heeftWindowsCertificaten()) return [];
  const lijst = await invoke('pdf_windows_certificates');
  return lijst.filter(bruikbaarWindowsCertificaat);
}

function laadAfbeelding(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('afbeelding'));
    img.src = url;
  });
}

/**
 * De zichtbare weergave als PNG (base64, zonder data-URL-kop): links de
 * handtekeningafbeelding (als gekozen), rechts de tekstregels, in de
 * leesrichting van de pagina. In de browser getekend, zodat elk schrift en
 * elke taal van de labels gewoon werkt.
 */
export async function tekenWeergave({ breedtePt, hoogtePt, regels, afbeeldingUrl = null, rtl = false }) {
  const { breedte, hoogte, schaal } = weergaveMaat(breedtePt, hoogtePt);
  const canvas = document.createElement('canvas');
  canvas.width = breedte;
  canvas.height = hoogte;
  const ctx = canvas.getContext('2d');
  const marge = 2 * schaal;
  let tekstLinks = marge;
  let tekstRechts = breedte - marge;
  if (afbeeldingUrl) {
    const img = await laadAfbeelding(afbeeldingUrl);
    const vakB = regels.length ? breedte * 0.42 : breedte;
    const beschikbaarB = vakB - 2 * marge;
    const beschikbaarH = hoogte - 2 * marge;
    const f = Math.min(beschikbaarB / img.naturalWidth, beschikbaarH / img.naturalHeight);
    const b = img.naturalWidth * f;
    const h = img.naturalHeight * f;
    const x = rtl ? breedte - vakB + marge + (beschikbaarB - b) / 2 : marge + (beschikbaarB - b) / 2;
    ctx.drawImage(img, x, marge + (beschikbaarH - h) / 2, b, h);
    if (rtl) tekstRechts = breedte - vakB;
    else tekstLinks = vakB;
  }
  if (regels.length) {
    const beschikbaarB = Math.max(1, tekstRechts - tekstLinks);
    const beschikbaarH = Math.max(1, hoogte - 2 * marge);
    const familie = '"Segoe UI", Arial, "Noto Sans", sans-serif';
    let grootte = Math.min(beschikbaarH / (regels.length * 1.25), 12 * schaal);
    ctx.font = `${grootte}px ${familie}`;
    const breedst = Math.max(...regels.map((r) => ctx.measureText(r).width), 1);
    if (breedst > beschikbaarB) grootte *= beschikbaarB / breedst;
    ctx.font = `${grootte}px ${familie}`;
    ctx.fillStyle = '#000000';
    ctx.textBaseline = 'top';
    ctx.direction = rtl ? 'rtl' : 'ltr';
    ctx.textAlign = rtl ? 'right' : 'left';
    const totaal = regels.length * grootte * 1.25;
    const boven = marge + Math.max(0, (beschikbaarH - totaal) / 2);
    regels.forEach((regel, i) => ctx.fillText(regel, rtl ? tekstRechts : tekstLinks, boven + i * grootte * 1.25));
  }
  return canvas.toDataURL('image/png').split(',')[1] || '';
}

async function vraag(bericht) {
  if (window.__TAURI__?.dialog?.ask) {
    return window.__TAURI__.dialog.ask(bericht, {
      title: t('title'),
      kind: 'warning',
      okLabel: t('continueWithout'),
      cancelLabel: i18next.t('common:cancel'),
    });
  }
  return window.confirm(bericht);
}

/**
 * Voert de ondertekening uit met de keuzes uit de dialoog.
 * @param {{ doc: object, keuzes: object, wachtwoord?: string, certificaat: object, windows?: boolean }} invoer
 * @returns {Promise<{ok:true, pad:string}|{ok:false, reden:'afgebroken'|'vak-afgebroken'|'fout', tekst?:string}>}
 */
export async function voerOndertekeningUit({ doc, keuzes, wachtwoord, certificaat, windows = false }) {
  const afgebroken = { ok: false, reden: 'afgebroken' };
  if (getActiveDocument() !== doc) return afgebroken;
  if (windows && (!heeftWindowsCertificaten() || !bruikbaarWindowsCertificaat(certificaat))) {
    return { ok: false, reden: 'fout', tekst: t('windowsChoose') };
  }
  const bron = bronVoorOndertekenen(doc);
  if (!bron || doc.modified) return { ok: false, reden: 'fout', tekst: t('notSaved') };
  const pdf = doc.pdfDoc;
  const zelfdeDocument = () => getActiveDocument() === doc && doc.pdfDoc === pdf
    && !doc.modified && bronVoorOndertekenen(doc) === bron;
  // Bind beide pogingen aan de opgeslagen versie die in de app is geladen.
  let bronHash;
  let versieKlopt;
  if (windows) {
    const { getCachedPdfBytes } = await import('../loader.js');
    const bytes = getCachedPdfBytes(bron);
    versieKlopt = () => isOpgeslagenVersie(doc, bytes) && getCachedPdfBytes(bron) === bytes;
    if (!versieKlopt()) return { ok: false, reden: 'fout', tekst: t('sourceChanged') };
    try {
      bronHash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
    } catch {
      return { ok: false, reden: 'fout', tekst: t('sourceChanged') };
    }
  }
  const nu = new Date();
  let zichtbaar = null;
  if (keuzes.zichtbaar) {
    const { kiesLabelGebied } = await import('../../tools/tools/label-gebied-tool.js');
    if (!zelfdeDocument()) return afgebroken;
    const keuze = await kiesLabelGebied(t('pickHint'));
    if (!zelfdeDocument()) return afgebroken;
    if (!keuze) return { ok: false, reden: 'vak-afgebroken' };
    const page = await doc.pdfDoc.getPage(keuze.page);
    if (!zelfdeDocument()) return afgebroken;
    const extra = (((doc.pageRotations?.[keuze.page] || 0) % 360) + 360) % 360;
    const viewport = page.getViewport({ scale: 1, rotation: (page.rotate + extra) % 360 });
    const rechthoek = vakNaarPdf(keuze.rect, (x, y) => viewport.convertToPdfPoint(x, y));
    let datum;
    try {
      datum = new Intl.DateTimeFormat(i18next.language || undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(nu);
    } catch {
      datum = nu.toLocaleString();
    }
    const regels = weergaveRegels({ naam: certificaat?.naam, datum, reden: keuzes.reden, plaats: keuzes.plaats }, t);
    const afbeeldingen = opgeslagenAfbeeldingen();
    const afbeeldingUrl = keuzes.afbeelding >= 0 ? afbeeldingen[keuzes.afbeelding]?.dataUrl || null : null;
    let weergaveBase64;
    try {
      // A PDF is the complete appearance. The native writer embeds its vector content.
      const art = keuzes.pdfAppearance;
      weergaveBase64 = art?.vector ? art.base64 : await tekenWeergave({
        breedtePt: keuze.rect.width,
        hoogtePt: keuze.rect.height,
        regels: art ? [] : regels,
        afbeeldingUrl: art?.preview ?? afbeeldingUrl,
        rtl: i18next.dir?.() === 'rtl',
      });
    } catch (e) {
      return { ok: false, reden: 'fout', tekst: t('errors.imageUnreadable', { detail: e?.message || String(e) }) };
    }
    zichtbaar = { pagina: keuze.page, rechthoek, weergaveBase64 };
  }

  if (!zelfdeDocument()) return afgebroken;
  const doel = await saveFileDialog(standaardDoelPad(doc, null, ONDERTEKEND_ACHTERVOEGSEL), [
    { name: 'PDF', extensions: ['pdf'] },
  ]);
  if (!doel) return afgebroken;

  const opties = {
    subfilter: keuzes.subfilter,
    zichtbaar,
    reden: keuzes.reden || null,
    plaats: keuzes.plaats || null,
    contact: keuzes.contact || null,
    tijdstip: pdfDatum(nu),
  };
  const sleutelgegevens = windows ? { vingerafdruk: certificaat.vingerafdruk, bronHash, taal: i18next.language || 'en' } : { p12: keuzes.p12, wachtwoord };
  let tijdstempelUrl = keuzes.tijdstempelUrl || null;
  for (;;) {
    if (!zelfdeDocument()) return afgebroken;
    if (windows && !versieKlopt()) return { ok: false, reden: 'fout', tekst: t('sourceChanged') };
    if (doelIsGeopend(doel, state.documents)) {
      return { ok: false, reden: 'fout', tekst: i18next.t('dialogs:print.targetIsOpenFile') };
    }
    const args = { bron, doel, ...sleutelgegevens, opties, tijdstempelUrl };
    try {
      if (windows) await invoke('pdf_sign_windows', args);
      else await invoke('pdf_sign', args);
      break;
    } catch (e) {
      if (e?.code === 'afgebroken') return afgebroken;
      // Nooit stil zonder tijdstempel (spec §6.4): eerst vragen, hooguit één keer.
      if (isTijdstempelFout(e) && tijdstempelUrl) {
        if (!zelfdeDocument()) return afgebroken;
        const toestemming = await vraag(t('timestampFailed', foutMelding(e).opties));
        if (toestemming !== true) return afgebroken;
        tijdstempelUrl = null;
        continue;
      }
      const { sleutel, opties: o } = foutMelding(e);
      return { ok: false, reden: 'fout', tekst: i18next.t(`dialogs:${sleutel}`, o) };
    }
  }
  // Het ondertekende bestand openen, met zijn verificatiestatus (spec §3.1 stap 6).
  try {
    const { createTab } = await import('../../ui/chrome/tabs.js');
    const { loadPDFIfNeeded } = await import('../loader.js');
    const { index } = createTab(doel);
    await loadPDFIfNeeded(doel, index);
  } catch (e) {
    console.warn('[handtekening] ondertekend bestand openen mislukt:', e);
  }
  return { ok: true, pad: doel };
}
