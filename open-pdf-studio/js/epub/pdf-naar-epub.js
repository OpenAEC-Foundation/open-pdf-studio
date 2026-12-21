// PDF -> EPUB ("Opslaan als EPUB"). De tekst komt uit dezelfde herkenning als
// de export naar kantoorbestanden (pdf/office-layout.js); de omzetting naar
// alinea's, koppen, hoofdstukken en het pakket staat in pdf-tekst.js,
// pdf-hoofdstukken.js en epub-bouw.js (puur, met tests). Dit bestand haalt
// per pagina de gegevens uit pdf.js en schrijft het resultaat.
//
// Wat niet meekomt: de exacte opmaak (kolommen worden als tabel gelezen),
// formules, rechts-naar-links-tekst en formuliervelden; markeringen alleen als
// het tekstmarkeringen zijn waarvan de tekst terug te vinden is.

import * as pdfjsLib from 'pdfjs-dist';
import i18next from '../i18n/config.js';
import { state, getActiveDocument } from '../core/state.js';
import { saveFileDialog, writeBinaryFileAtomic } from '../core/platform.js';
import { showLoading, hideLoading } from '../ui/chrome/dialogs.js';
import { showMessage } from '../bridge.js';
import { bevestigExportVerlies } from '../ui/chrome/export-verlies-bevestigen.js';
import { textItemsToBoxes } from '../pdf/office-layout.js';
import { loadBookmarksFromPdf } from '../pdf/bladwijzers-lezen.js';
import { pageImage } from '../pdf/office-export.js';
import { bouwElementen, naarXhtml, stijlVanFontNaam, tekstBruikbaar, rtlAandeel, splitsRtlPaginas } from './pdf-tekst.js';
import { splitsHoofdstukken, hoofdstukBestand } from './pdf-hoofdstukken.js';
import { bouwEpub3 } from './epub-bouw.js';
import { markeringenNaarAantekeningen } from './pdf-annot-naar-boek.js';
import { serialiseer } from './epub-annot-formaat.js';

const t = (sleutel, opties) => i18next.t(`epub.${sleutel}`, { ns: 'dialogs', ...opties });
const MAX_BEELD = 1600;

const pauze = () => new Promise((r) => setTimeout(r, 0));

// ── Afbeeldingen uit een pagina ────────────────────────────────────────────

const mul = (m, c) => [
  m[0] * c[0] + m[1] * c[2], m[0] * c[1] + m[1] * c[3],
  m[2] * c[0] + m[3] * c[2], m[2] * c[1] + m[3] * c[3],
  m[4] * c[0] + m[5] * c[2] + c[4], m[4] * c[1] + m[5] * c[3] + c[5],
];

/**
 * De afbeeldingen van een pagina met hun plaats (paginapunten, y naar beneden).
 * De plaats komt uit de operatorlijst (de transformatie op het moment van
 * tekenen); de pixels komen uit een weergave van de pagina waaruit de plaats
 * wordt uitgesneden. pdf.js geeft de beeldgegevens zelf niet vrij zonder te
 * weergeven (de objecten komen pas na het tekenen), en zo hebben kleurruimten,
 * maskers en JPX hetzelfde resultaat als op het scherm.
 */
async function afbeeldingenVanPagina(page, viewport, paginaNummer, aantalBoxen, lijst) {
  const OPS = pdfjsLib.OPS;
  let ctm = [1, 0, 0, 1, 0, 0];
  const stapel = [];
  const kandidaten = [];
  for (let i = 0; i < lijst.fnArray.length; i++) {
    const fn = lijst.fnArray[i];
    const args = lijst.argsArray[i];
    if (fn === OPS.save) stapel.push(ctm.slice());
    else if (fn === OPS.restore) ctm = stapel.pop() || [1, 0, 0, 1, 0, 0];
    else if (fn === OPS.transform) ctm = mul(args, ctm);
    else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) {
      const punten = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => viewport.convertToViewportPoint(ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]));
      const xs = punten.map((q) => q[0]); const ys = punten.map((q) => q[1]);
      const x = Math.min(...xs); const y = Math.min(...ys);
      const breedte = Math.max(...xs) - x; const hoogte = Math.max(...ys) - y;
      if (breedte < 24 || hoogte < 24) continue;
      // Een afbeelding over de hele pagina naast echte tekst is een achtergrond of een scan met tekstlaag.
      if (aantalBoxen >= 20 && breedte * hoogte > viewport.width * viewport.height * 0.85) continue;
      kandidaten.push({ x, y, breedte, hoogte });
      if (kandidaten.length >= 16) break;
    }
  }
  if (!kandidaten.length) return [];
  const schaal = Math.min(2, 2400 / Math.max(viewport.width, viewport.height));
  const wv = page.getViewport({ scale: schaal, rotation: viewport.rotation });
  const pagina = document.createElement('canvas');
  pagina.width = Math.ceil(wv.width); pagina.height = Math.ceil(wv.height);
  const uit = [];
  try {
    await page.render({ canvasContext: pagina.getContext('2d'), viewport: wv, annotationMode: 0, background: 'white' }).promise;
    let n = 0;
    for (const k of kandidaten) {
      const sx = Math.max(0, Math.floor(k.x * schaal)); const sy = Math.max(0, Math.floor(k.y * schaal));
      const sb = Math.min(pagina.width - sx, Math.ceil(k.breedte * schaal)); const sh = Math.min(pagina.height - sy, Math.ceil(k.hoogte * schaal));
      if (sb < 8 || sh < 8) continue;
      const verklein = Math.min(1, MAX_BEELD / Math.max(sb, sh));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(sb * verklein)); c.height = Math.max(1, Math.round(sh * verklein));
      c.getContext('2d').drawImage(pagina, sx, sy, sb, sh, 0, 0, c.width, c.height);
      // Foto's (groot) als JPEG, tekeningen en kleine beelden als PNG.
      const foto = c.width * c.height > 160000;
      const blob = await new Promise((r) => c.toBlob(r, foto ? 'image/jpeg' : 'image/png', 0.85));
      c.width = 0; c.height = 0;
      if (blob) uit.push({ ...k, naam: `afb/p${paginaNummer}-${++n}.${foto ? 'jpg' : 'png'}`, bytes: new Uint8Array(await blob.arrayBuffer()) });
    }
  } catch (e) {
    console.warn('[pdf-naar-epub] page image not read:', e);
  } finally {
    pagina.width = 0; pagina.height = 0;
  }
  return uit;
}

// ── Links en markeringen ───────────────────────────────────────────────────

// pdf.js 6 heeft alleen convertToViewportPoint (convertToViewportRectangle is weg): twee hoekpunten.
export function rechthoekNaarWeergave(viewport, rect) {
  const [x1, y1] = viewport.convertToViewportPoint(rect[0], rect[1]);
  const [x2, y2] = viewport.convertToViewportPoint(rect[2], rect[3]);
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), breedte: Math.abs(x2 - x1), hoogte: Math.abs(y2 - y1) };
}

function quadsNaarRechthoeken(viewport, a) {
  const q = a.quadPoints;
  const rects = [];
  if (q && q.length) {
    const punten = typeof q[0] === 'object' ? q : null;
    const stappen = punten ? 4 : 8;
    for (let i = 0; i + stappen <= q.length; i += stappen) {
      const hoeken = punten
        ? q.slice(i, i + 4).map((p) => viewport.convertToViewportPoint(p.x, p.y))
        : [0, 2, 4, 6].map((k) => viewport.convertToViewportPoint(q[i + k], q[i + k + 1]));
      const xs = hoeken.map((p) => p[0]); const ys = hoeken.map((p) => p[1]);
      rects.push({ x: Math.min(...xs), y: Math.min(...ys), breedte: Math.max(...xs) - Math.min(...xs), hoogte: Math.max(...ys) - Math.min(...ys) });
    }
  }
  if (!rects.length && a.rect) rects.push(rechthoekNaarWeergave(viewport, a.rect));
  return rects;
}

async function paginaVanBestemming(pdf, dest) {
  try {
    let d = dest;
    if (typeof d === 'string') d = await pdf.getDestination(d);
    if (!Array.isArray(d) || !d.length) return null;
    const ref = d[0];
    if (Number.isInteger(ref)) return ref + 1;
    return (await pdf.getPageIndex(ref)) + 1;
  } catch { return null; }
}

/**
 * Lees de gekozen pagina's uit.
 * @returns {Promise<{ paginas: object[], markeringen: object[], boxenPerPagina: Map<number, any[]>, afbeeldingen: Map<string, Uint8Array>, bladwijzers: object[], metadata: object }>}
 */
export async function leesPdfVoorBoek(pdf, paginaNummers, { afbeeldingen = true, voortgang = () => {}, geannuleerd = () => false, rotaties = {} } = {}) {
  const paginas = [];
  const markeringen = [];
  const boxenPerPagina = new Map();
  const beelden = new Map();
  const fontStijl = new Map();
  for (let i = 0; i < paginaNummers.length; i++) {
    if (geannuleerd()) throw Object.assign(new Error('cancelled'), { geannuleerd: true });
    voortgang(i, paginaNummers.length);
    const nummer = paginaNummers[i];
    const page = await pdf.getPage(nummer);
    const rotation = (((page.rotate + (rotaties[nummer] || 0)) % 360) + 360) % 360;
    const viewport = page.getViewport({ scale: 1, rotation });
    const content = await page.getTextContent();
    const items = content.items.filter((it) => typeof it.str === 'string' && it.str.trim());
    const boxen = textItemsToBoxes(content.items, viewport);
    // Lettertypestijl: pdf.js kent de echte naam pas na het laden van de pagina-operatoren.
    const operatoren = await page.getOperatorList().catch(() => null);
    boxen.forEach((b, k) => {
      const naam = items[k]?.fontName;
      if (!naam) return;
      if (!fontStijl.has(naam)) {
        let echt = '';
        try { const f = page.commonObjs.has(naam) ? page.commonObjs.get(naam) : null; echt = f?.name || ''; } catch { /* nog niet geladen */ }
        fontStijl.set(naam, stijlVanFontNaam(echt || naam));
      }
      const s = fontStijl.get(naam);
      b.vet = s.vet; b.cursief = s.cursief;
    });
    const paginaLinks = [];
    let annotaties = [];
    try { annotaties = await page.getAnnotations({ intent: 'display' }); } catch { annotaties = []; }
    for (const a of annotaties) {
      if (a.subtype === 'Link' && a.rect) {
        const r = rechthoekNaarWeergave(viewport, a.rect);
        let link = null;
        const url = a.url || a.unsafeUrl;
        if (url) link = { url };
        else if (a.dest) { const p = await paginaVanBestemming(pdf, a.dest); if (p) link = { pagina: p }; }
        if (!link) continue;
        paginaLinks.push({ ...r, link });
      } else if (a.subtype === 'Highlight' || a.subtype === 'Underline') {
        markeringen.push({
          pagina: nummer, soort: a.subtype === 'Underline' ? 'underline' : 'highlight',
          kleur: a.color ? Array.from(a.color) : null,
          notitie: a.contentsObj?.str || a.contents || '', auteur: a.titleObj?.str || a.title || '',
          rects: quadsNaarRechthoeken(viewport, a),
        });
      }
    }
    let plaatjes = [];
    if (afbeeldingen && operatoren) plaatjes = await afbeeldingenVanPagina(page, viewport, nummer, boxen.length, operatoren).catch(() => []);
    for (const p of plaatjes) { beelden.set(p.naam, p.bytes); delete p.bytes; }
    boxenPerPagina.set(nummer, boxen);
    const paginaTekst = items.map((it) => it.str).join(' ');
    paginas.push({ nummer, breedte: viewport.width, hoogte: viewport.height, boxen, links: paginaLinks, afbeeldingen: plaatjes, rtl: paginaTekst.length >= 20 && rtlAandeel(paginaTekst) > 0.3 });
    await pauze();
  }
  const bladwijzers = await loadBookmarksFromPdf(pdf);
  let metadata = {};
  try { metadata = await pdf.getMetadata(); } catch { /* geen metadata */ }
  return { paginas, markeringen, boxenPerPagina, afbeeldingen: beelden, bladwijzers, metadata };
}

// ── Het boek samenstellen ──────────────────────────────────────────────────

/**
 * Maak het boek uit de uitgelezen pagina's.
 * @returns {Promise<{ bytes: Uint8Array, hoofdstukken: number, soort: string, aantekeningen: number, markeringenGemist: number, aantalTekens: number }>}
 */
export async function bouwBoekUitPdf(gelezen, { titel, auteur = '', taal = '', fallbackTitel = 'Book', paginaNummers, eenBeeldPerPagina = false, beeldBytes = null, auteurStandaard = '' }) {
  const { paginas, markeringen, boxenPerPagina, afbeeldingen, bladwijzers } = gelezen;
  const id = `urn:uuid:${(globalThis.crypto?.randomUUID?.() || String(Date.now()))}`;
  const boekTitel = titel || fallbackTitel;
  const label = { voorwerk: t('pdfFrontMatter'), paginas: (a, b) => t('pdfPages', { from: a, to: b }) };
  let elementen;
  let aantalTekens = 0;
  // Pagina's in rechts-naar-links-schrift worden paginabeelden in een eigen hoofdstuk (zie splitsRtlPaginas).
  const rtlDeel = eenBeeldPerPagina ? { tekstPaginas: paginaNummers, rtlPaginas: [], omgekeerd: false, titel: '' } : splitsRtlPaginas(paginas, bladwijzers);
  const rtlSet = new Set(rtlDeel.rtlPaginas);
  const tekstNummers = rtlDeel.tekstPaginas;
  const rtlElementen = rtlDeel.rtlPaginas.map((n, k) => ({ soort: 'beeld', naam: `afb/pagina-${n}.png`, pagina: n, paginaStart: n, rtlVolgorde: k }));
  if (eenBeeldPerPagina) {
    elementen = paginas.map((p) => ({ soort: 'beeld', naam: `afb/pagina-${p.nummer}.png`, pagina: p.nummer, paginaStart: p.nummer }));
  } else {
    const koppen = bladwijzers.map((b) => ({ titel: b.title, niveau: 1 + depth(bladwijzers, b) }));
    const r = bouwElementen(paginas.filter((p) => !rtlSet.has(p.nummer)), { koppen });
    elementen = r.elementen;
    aantalTekens = r.aantalTekens;
  }
  const splitsBron = rtlSet.size ? bladwijzers.filter((b) => !rtlSet.has(b.page)) : bladwijzers;
  let { hoofdstukken, toc, soort } = tekstNummers.length
    ? splitsHoofdstukken(elementen, { bladwijzers: splitsBron, aantalPaginas: tekstNummers.length, paginaNummers: tekstNummers, titel: boekTitel, label, perN: eenBeeldPerPagina ? 20 : 10 })
    : { hoofdstukken: [], toc: [], soort: 'rtl' };
  if (rtlElementen.length) {
    const titelRtl = rtlDeel.titel || t('pdfRtlPages');
    hoofdstukken = [...hoofdstukken, { titel: titelRtl, elementen: rtlElementen, vanPagina: Math.min(...rtlDeel.rtlPaginas), totPagina: Math.max(...rtlDeel.rtlPaginas) }];
    toc = [...toc, { titel: titelRtl, hoofdstuk: hoofdstukken.length - 1, anker: '', kinderen: [] }];
  }
  const bestandVan = (i) => hoofdstukBestand(i).replace('tekst/', '');
  const paginaHoofdstuk = (p) => hoofdstukken.findIndex((h) => p >= h.vanPagina && p <= h.totPagina);
  const bestaandeAnkers = new Set([...elementen, ...rtlElementen].filter((e) => e.paginaStart).map((e) => e.paginaStart));
  const ankerPagina = (p) => [...bestaandeAnkers].sort((a, b) => a - b).find((x) => x >= p) ?? null;
  const hrefVoorPagina = (p) => {
    const a = ankerPagina(p);
    const h = a === null ? -1 : paginaHoofdstuk(a);
    return h < 0 ? null : `${bestandVan(h)}#p${a}`;
  };
  const gemaakt = hoofdstukken.map((h, i) => {
    const r = naarXhtml(h.elementen, { hrefVoorPagina, afbeeldingPad: (n) => `../${n}` });
    return { titel: h.titel, lichaam: r.html, tekst: r.tekst, paginaStart: r.paginaStart, h, i };
  });
  const herlabel = (items) => items.map((it) => ({
    ...it, anker: /^p\d+$/.test(it.anker) ? `p${ankerPagina(Number(it.anker.slice(1))) ?? ''}` : it.anker, kinderen: herlabel(it.kinderen || []),
  }));
  const tocFinaal = herlabel(toc);
  // Aantekeningen uit tekstmarkeringen
  const hoofdstukInfo = gemaakt.map((g) => ({ pad: `OEBPS/${hoofdstukBestand(g.i)}`, spine: g.i, vanPagina: g.h.vanPagina, totPagina: g.h.totPagina, tekst: g.tekst, paginaStart: g.paginaStart }));
  const { aantekeningen, gemist } = eenBeeldPerPagina ? { aantekeningen: [], gemist: markeringen.length }
    : markeringenNaarAantekeningen(markeringen, boxenPerPagina, hoofdstukInfo, { auteur: auteurStandaard });
  const beelden = [];
  if (eenBeeldPerPagina) {
    for (const p of paginas) beelden.push({ naam: `afb/pagina-${p.nummer}.png`, bytes: await beeldBytes(p.nummer) });
  } else {
    const gebruikt = new Set(elementen.filter((e) => e.soort === 'beeld').map((e) => e.naam));
    for (const naam of gebruikt) if (afbeeldingen.has(naam)) beelden.push({ naam, bytes: afbeeldingen.get(naam) });
    for (const e of rtlElementen) beelden.push({ naam: e.naam, bytes: await beeldBytes(e.pagina) });
  }
  const bytes = await bouwEpub3({
    metadata: { titel: boekTitel, auteur, taal: taal || 'en', id, gewijzigd: new Date().toISOString() },
    hoofdstukken: gemaakt.map((g) => ({ titel: g.titel, lichaam: g.lichaam })),
    toc: tocFinaal, afbeeldingen: beelden,
    aantekeningen: aantekeningen.length ? serialiseer(aantekeningen, { boekId: id, titel: boekTitel }) : null,
    inhoudLabel: t('contents'),
  });
  return { bytes, hoofdstukken: hoofdstukken.length, soort, aantekeningen: aantekeningen.length, markeringenGemist: gemist, aantalTekens, rtlPaginas: rtlDeel.rtlPaginas.length, omgekeerd: rtlDeel.omgekeerd };
}

function depth(lijst, b) {
  let d = 0;
  let huidig = b;
  while (huidig?.parentId) { huidig = lijst.find((x) => x.id === huidig.parentId); d++; if (d > 5) break; }
  return d;
}

/**
 * Het hele werk voor één PDF: lezen en samenstellen (zonder vensters).
 */
export async function converteerPdfNaarEpub({ doc = getActiveDocument(), pages, afbeeldingen = true, eenBeeldPerPagina = false, voortgang = () => {}, geannuleerd = () => false } = {}) {
  const pdf = doc.pdfDoc;
  const nummers = [...new Set(pages)].filter((p) => Number.isInteger(p) && p >= 1 && p <= pdf.numPages).sort((a, b) => a - b);
  const gelezen = eenBeeldPerPagina
    ? { paginas: nummers.map((n) => ({ nummer: n, breedte: 0, hoogte: 0, boxen: [] })), markeringen: [], boxenPerPagina: new Map(), afbeeldingen: new Map(), bladwijzers: await loadBookmarksFromPdf(pdf), metadata: await pdf.getMetadata().catch(() => ({})) }
    : await leesPdfVoorBoek(pdf, nummers, { afbeeldingen, voortgang, geannuleerd, rotaties: doc.pageRotations || {} });
  const info = gelezen.metadata?.info || {};
  const meta = gelezen.metadata?.metadata;
  const taal = (meta && typeof meta.get === 'function' && meta.get('dc:language')) || info.Language || '';
  const basis = (doc.fileName || 'document.pdf').replace(/\.pdf$/i, '');
  const beeldBytes = async (n) => {
    if (geannuleerd()) throw Object.assign(new Error('cancelled'), { geannuleerd: true });
    voortgang(nummers.indexOf(n), nummers.length);
    const page = await pdf.getPage(n);
    const rotation = (((page.rotate + (doc.pageRotations?.[n] || 0)) % 360) + 360) % 360;
    return pageImage(page, rotation);
  };
  return bouwBoekUitPdf(gelezen, {
    titel: String(info.Title || '').trim(), auteur: String(info.Author || '').trim(), taal: String(taal).trim(),
    fallbackTitel: basis, paginaNummers: nummers, eenBeeldPerPagina, beeldBytes,
    auteurStandaard: String(state.preferences?.authorName || ''),
  });
}

/** Staat er selecteerbare tekst op de eerste pagina's? (voor de melding in het venster) */
export async function heeftPdfTekst(pdf, maxPaginas = 5) {
  const paginas = [];
  for (let i = 1; i <= Math.min(pdf.numPages, maxPaginas); i++) {
    const page = await pdf.getPage(i);
    const c = await page.getTextContent();
    const [x1, y1, x2, y2] = page.view;
    paginas.push({ tekens: c.items.reduce((n, it) => n + (typeof it.str === 'string' ? it.str.trim().length : 0), 0), breedte: Math.abs(x2 - x1), hoogte: Math.abs(y2 - y1) });
  }
  return tekstBruikbaar(paginas).bruikbaar;
}

/**
 * "Opslaan als EPUB": vraag wat niet meekomt, kies het bestand, zet om en schrijf.
 * @returns {Promise<boolean>}
 */
export async function exportEpub({ pages, afbeeldingen = true, eenBeeldPerPagina = false, doc = getActiveDocument(), pad = null }) {
  if (!doc?.pdfDoc) return false;
  if (doc.textEdits?.some((e) => !e.baked && !e._pendingNew)) {
    showMessage(i18next.t('appMenu:exportPanel.officeSaveEditsFirst'));
    return false;
  }
  if (!(await bevestigExportVerlies('epub', doc, { afbeeldingen: afbeeldingen || eenBeeldPerPagina })).ok) return false;
  const basis = (doc.fileName || 'document.pdf').replace(/\.pdf$/i, '');
  const gekozen = pad || await saveFileDialog(`${basis}.epub`, [{ name: 'EPUB', extensions: ['epub'] }]);
  if (!gekozen) return false;
  const doel = /\.epub$/i.test(gekozen) ? gekozen : `${gekozen}.epub`;
  let geannuleerd = false;
  const stop = () => { geannuleerd = true; };
  showLoading(t('pdfConverting'), { voortgang: 0, annuleren: stop });
  try {
    const r = await converteerPdfNaarEpub({
      doc, pages, afbeeldingen, eenBeeldPerPagina, geannuleerd: () => geannuleerd,
      voortgang: (i, n) => showLoading(t('pdfConverting'), { voortgang: n ? i / n : 0, annuleren: stop }),
    });
    await writeBinaryFileAtomic(doel, r.bytes);
    hideLoading();
    await vraagOpenen(doel, r.bytes, r);
    return true;
  } catch (e) {
    if (e?.geannuleerd) return false;
    console.error('[pdf-naar-epub]', e);
    showMessage(`${t('pdfFailed')}\n${e?.message || String(e)}`);
    return false;
  } finally {
    hideLoading();
  }
}

async function vraagOpenen(doel, bytes, r) {
  const melding = [t('pdfDone', { name: String(doel).split(/[\\/]/).pop(), count: r.hoofdstukken })];
  if (r.aantekeningen) melding.push(t('pdfAnnotationsKept', { count: r.aantekeningen }));
  if (r.markeringenGemist) melding.push(t('pdfAnnotationsMissed', { count: r.markeringenGemist }));
  if (r.rtlPaginas) melding.push(t(r.omgekeerd ? 'pdfRtlReversed' : 'pdfRtlImages', { count: r.rtlPaginas }));
  melding.push(t('pdfOpenNow'));
  const { vraagOpenen: open } = await import('./epub-conversie-hulp.js');
  await open({ titel: t('pdfDoneTitle'), melding: melding.join('\n'), doel, bytes });
}
