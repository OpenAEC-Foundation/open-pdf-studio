// EPUB -> PDF ("Opslaan als PDF"). Zonder het afdrukvenster van het systeem:
// elk hoofdstuk wordt in een verborgen, scriptloos iframe op de gekozen
// papierbreedte uitgelegd (dezelfde opgeschoonde hoofdstukken als bij het
// afdrukken), de regels worden opgemeten (epub-pdf-meet.js), de pagina's
// breken op regelgrenzen (epub-pdf-pagina.js) en pdf-lib schrijft het bestand
// (epub-pdf-bouw.js): echte tekst met ingebedde lettertypen, afbeeldingen,
// markeringen als PDF-annotaties, links en een outline uit de inhoudsopgave.
//
// Route 1 (tekst): elk hoofdstuk waarvan de tekst met de beschikbare
// lettertypen te schrijven is. Route 2 (terugval, per hoofdstuk, als
// afbeeldingen van de pagina's): rechts-naar-links-tekst, SVG/formules, en
// tekens die in geen enkel beschikbaar lettertype zitten. Daar is de tekst niet
// selecteerbaar; markeringen en links blijven wel annotaties.

import i18next from '../i18n/config.js';
import { getActiveDocument } from '../core/state.js';
import { saveFileDialog, writeBinaryFileAtomic, isTauri } from '../core/platform.js';
import { showLoading, hideLoading } from '../ui/chrome/dialogs.js';
import { showMessage } from '../bridge.js';
import { maakDrukDocument } from './epub-druk.js';
import { bouwHoofdstukDelen } from './epub-druk-bouw.js';
import { sessieVan } from './epub-weergave.js';
import { vlakInhoud } from './epub-boek.js';
import { meetCss, meetHoofdstuk, vraagtBeeldTerugval } from './epub-pdf-meet.js';
import {
  paginaMaten, bepaalPaginaGrenzen, paginaVan, pxNaarPt, eerstePaginas,
} from './epub-pdf-pagina.js';
import { bouwPdf, standaardDekking, telOnbekend } from './epub-pdf-bouw.js';

const t = (sleutel, opties) => i18next.t(`epub.${sleutel}`, { ns: 'dialogs', ...opties });
const KLEUR = { yellow: [1, 0.83, 0.23], green: [0.41, 0.86, 0.49], blue: [0.45, 0.75, 0.99], pink: [1, 0.55, 0.75] };
const MAX_ONBEKEND_AANDEEL = 0.02;

const pauze = () => new Promise((r) => setTimeout(r, 0));

async function wachtOpBeelden(d) {
  const lijst = [...d.images].map((i) => (i.complete ? null : new Promise((r) => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); })));
  await Promise.race([Promise.all(lijst), new Promise((r) => setTimeout(r, 8000))]);
}

async function maakFrame(html, breedtePx) {
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = `position:fixed;left:-100000px;top:0;width:${breedtePx}px;height:900px;border:0;visibility:hidden`;
  document.body.appendChild(frame);
  await new Promise((resolve) => { frame.addEventListener('load', resolve, { once: true }); frame.srcdoc = html; });
  await wachtOpBeelden(frame.contentDocument);
  return frame;
}

const bytesVanUrl = async (url) => new Uint8Array(await (await fetch(url)).arrayBuffer());
const isPng = (b) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
const isJpg = (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

/** De bytes van een afbeelding in het hoofdstuk, als PNG of JPEG (andere soorten via een canvas). */
async function beeldGegevens(img, schaal = 2) {
  try {
    const bytes = await bytesVanUrl(img.currentSrc || img.src);
    if (isPng(bytes)) return { bytes, type: 'png' };
    if (isJpg(bytes)) return { bytes, type: 'jpg' };
  } catch { /* via het canvas */ }
  if (!img.naturalWidth) return null;
  const c = document.createElement('canvas');
  const w = Math.min(2400, Math.ceil((img.width || img.naturalWidth) * schaal));
  const h = Math.max(1, Math.round(w * (img.naturalHeight / img.naturalWidth)));
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  return blob ? { bytes: new Uint8Array(await blob.arrayBuffer()), type: 'png' } : null;
}

async function naarDataUrl(url) {
  const blob = await (await fetch(url)).blob();
  return new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(f.result); f.onerror = rej; f.readAsDataURL(blob); });
}

/**
 * Terugval: elke pagina van het hoofdstuk als afbeelding, via een
 * SVG-<foreignObject> van het uitgelegde document (geen scripts, geen netwerk).
 */
async function paginaAfbeeldingen(frame, starts, hoogtePx, breedtePx, paginaHoogtePx, schaal = 2) {
  const d = frame.contentDocument;
  const kloon = d.documentElement.cloneNode(true);
  for (const img of kloon.querySelectorAll('img')) {
    const src = img.getAttribute('src');
    if (src && src.startsWith('blob:')) { try { img.setAttribute('src', await naarDataUrl(src)); } catch { img.removeAttribute('src'); } }
  }
  const xhtml = new XMLSerializer().serializeToString(kloon);
  const uit = [];
  for (let i = 0; i < starts.length; i++) {
    const van = starts[i];
    const tot = i + 1 < starts.length ? starts[i + 1] : Math.max(hoogtePx, van + 1);
    const h = Math.min(paginaHoogtePx, tot - van);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${breedtePx * schaal}" height="${h * schaal}" viewBox="0 ${van} ${breedtePx} ${h}">`
      + `<foreignObject x="0" y="0" width="${breedtePx}" height="${Math.max(hoogtePx, van + h)}">${xhtml}</foreignObject></svg>`;
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('page image')); img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`; });
    const c = document.createElement('canvas');
    c.width = Math.ceil(breedtePx * schaal); c.height = Math.ceil(h * schaal);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    uit.push({ bytes: blob ? new Uint8Array(await blob.arrayBuffer()) : null, hoogtePx: h });
    c.width = 0; c.height = 0;
  }
  return uit;
}

/** Het reservelettertype (op het bureaublad het meegeleverde Noto) voor tekens die Times niet heeft. */
async function reserveLettertype() {
  if (!isTauri()) return null;
  try {
    const { loadDefaultOcrFontBytes, embedOcrFont } = await import('../pdf/saver/ocr-text-layer.js');
    const bytes = await loadDefaultOcrFontBytes();
    return (pdf) => embedOcrFont(pdf, bytes);
  } catch { return null; }
}

/** De inhoudsopgave van het boek als plat/niet-plat lijstje voor de outline. */
function uitlijnBron(s) {
  if (s.boek.toc.length) return s.boek.toc;
  return s.boek.spine.map((_, i) => ({ label: t('untitledChapter', { n: i + 1 }), spine: i, fragment: '', kinderen: [] }));
}

/**
 * Zet het boek van dit tabblad om in een PDF.
 * @param {object} doc
 * @param {{ papier?: 'A4'|'Letter'|'A5', marge?: 'normaal'|'smal', aantekeningen?: boolean }} opties
 * @param {{ voortgang?: (i: number, n: number) => void, geannuleerd?: () => boolean }} [hulp]
 * @returns {Promise<{ bytes: Uint8Array, paginas: number, hoofdstukken: number, terugval: Array<{ hoofdstuk: number, reden: string }>, ontbrekendeTekens: number, markeringen: number }>}
 */
export async function converteerBoekNaarPdf(doc, { papier = 'A4', marge = 'normaal', aantekeningen = true } = {}, { voortgang = () => {}, geannuleerd = () => false } = {}) {
  const s = sessieVan(doc);
  if (!s) throw new Error('no book');
  const maten = paginaMaten({ papier, marge });
  const afbreken = () => Object.assign(new Error('cancelled'), { geannuleerd: true });
  const r = await bouwHoofdstukDelen(doc, { bereik: 'boek', aantekeningen, notenLijst: false }, { geannuleerd });
  if (!r) throw afbreken();
  const urls = r.urls;
  try {
    const dekking = await standaardDekking();
    const maakReserveFont = await reserveLettertype();
    const hoofdstukken = [];
    const beelden = new Map();
    const terugval = [];
    const n = r.delen.length;
    for (let i = 0; i < n; i++) {
      if (geannuleerd()) throw afbreken();
      voortgang(i, n);
      const del = r.delen[i];
      const html = maakDrukDocument({
        titel: r.titel, taal: r.taal, rtl: r.rtl, marge, hoofdstukken: [{ kop: del.kop, lichaam: del.lichaam, klasse: del.klasse, noten: [] }],
        extraCss: meetCss(maten.inhoudBreedtePx, maten.inhoudHoogtePx),
      });
      const frame = await maakFrame(html, maten.inhoudBreedtePx);
      try {
        const d = frame.contentDocument;
        const meting = meetHoofdstuk(d, frame.contentWindow);
        let reden = vraagtBeeldTerugval(d, meting);
        if (!reden && !maakReserveFont) {
          const tekens = meting.runs.reduce((a, x) => a + x.tekst.replace(/\s/g, '').length, 0);
          const onbekend = meting.runs.reduce((a, x) => a + telOnbekend(x.tekst, dekking), 0);
          if (tekens && onbekend / tekens > MAX_ONBEKEND_AANDEEL) reden = 'glyphs';
        }
        const items = [
          ...meting.runs.map((x) => ({ top: x.top, bottom: x.bottom })),
          ...meting.beelden.map((x) => ({ top: x.top, bottom: x.bottom })),
          ...meting.lijnen.map((x) => ({ top: x.top, bottom: x.bottom })),
        ];
        const starts = bepaalPaginaGrenzen(items, maten.inhoudHoogtePx);
        const aantal = starts.length;
        const paginas = Array.from({ length: aantal }, () => ({ breedte: maten.breedtePt, hoogte: maten.hoogtePt, ops: [], links: [], markeringen: [] }));
        const lokaal = (top) => { const p = paginaVan(starts, top); return { p, y: maten.margePt + pxNaarPt(top - starts[p]) }; };
        const xPt = (x) => maten.margePt + pxNaarPt(x);

        if (reden) {
          terugval.push({ hoofdstuk: del.index, reden });
          const plaatjes = await paginaAfbeeldingen(frame, starts, meting.hoogte, maten.inhoudBreedtePx, maten.inhoudHoogtePx);
          plaatjes.forEach((pl, k) => {
            if (!pl.bytes) return;
            const id = `h${i}-p${k}`;
            beelden.set(id, { bytes: pl.bytes, type: 'png' });
            paginas[k].ops.push({ t: 'beeld', x: maten.margePt, y: maten.margePt, b: maten.inhoudBreedtePt, h: pxNaarPt(pl.hoogtePx), id });
          });
        } else {
          for (const x of meting.runs) {
            const { p } = lokaal(x.top);
            paginas[p].ops.push({
              t: 'tekst', x: xPt(x.x), y: maten.margePt + pxNaarPt(x.basislijn - starts[p]), tekst: x.tekst, fs: x.fs,
              familie: x.familie, vet: x.vet, cursief: x.cursief, kleur: x.kleur, breedte: pxNaarPt(x.breedte), onderstreept: x.onderstreept,
            });
          }
          for (const l of meting.lijnen) {
            const { p, y } = lokaal(l.y);
            paginas[p].ops.push({ t: 'lijn', x1: xPt(l.x1), y1: y, x2: xPt(l.x2), y2: y, dikte: 0.5 });
          }
          for (let k = 0; k < meting.beelden.length; k++) {
            const b = meting.beelden[k];
            const g = await beeldGegevens(b.element);
            if (!g) continue;
            const id = `h${i}-b${k}`;
            beelden.set(id, g);
            const { p, y } = lokaal(b.top);
            paginas[p].ops.push({ t: 'beeld', x: xPt(b.x), y, b: pxNaarPt(b.breedte), h: pxNaarPt(b.hoogte), id });
          }
        }
        // Links (de bestemming van een interne link volgt als alle hoofdstukken bekend zijn)
        const linkAanvragen = [];
        for (const l of meting.links) {
          const { p, y } = lokaal(l.top);
          const basis = { x: xPt(l.x), y, b: pxNaarPt(l.breedte), h: pxNaarPt(l.hoogte) };
          if (l.url) paginas[p].links.push({ ...basis, url: l.url });
          else linkAanvragen.push({ pagina: p, basis, spine: l.spine ?? del.index, frag: l.frag });
        }
        // Markeringen en notities als echte annotaties
        let aantalMarkeringen = 0;
        if (aantekeningen) {
          for (const [id, rects] of meting.markeringen) {
            const a = s.annotaties.find((x) => x.id === id);
            if (!a || !rects.length) continue;
            aantalMarkeringen++;
            const perPagina = new Map();
            for (const rc of rects) {
              const { p, y } = lokaal(rc.top);
              if (!perPagina.has(p)) perPagina.set(p, []);
              perPagina.get(p).push({ x: xPt(rc.x), y, b: pxNaarPt(rc.breedte), h: pxNaarPt(rc.hoogte) });
            }
            let eerste = true;
            for (const [p, lijst] of perPagina) {
              paginas[p].markeringen.push({
                soort: a.soort === 'underline' ? 'underline' : 'highlight', rects: lijst, kleur: KLEUR[a.kleur] || KLEUR.yellow,
                notitie: eerste ? a.notitie : '', auteur: a.auteur,
              });
              eerste = false;
            }
          }
        }
        hoofdstukken.push({ index: del.index, starts, paginas, ankers: meting.ankers, linkAanvragen, aantalMarkeringen, hoogte: meting.hoogte });
      } finally {
        frame.remove();
      }
      await pauze();
    }

    // Alle pagina's achter elkaar, en de bestemmingen oplossen.
    const eerste = eerstePaginas(hoofdstukken.map((h) => h.paginas.length));
    const allePaginas = hoofdstukken.flatMap((h) => h.paginas);
    const hoofdstukBij = new Map(hoofdstukken.map((h, k) => [h.index, k]));
    const plek = (spine, frag) => {
      const k = hoofdstukBij.get(spine);
      if (k === undefined) return null;
      const h = hoofdstukken[k];
      const top = frag && h.ankers.has(frag) ? h.ankers.get(frag) : 0;
      const p = paginaVan(h.starts, top);
      return { pagina: eerste[k] + p, y: maten.margePt + pxNaarPt(top - h.starts[p]) - maten.margePt };
    };
    hoofdstukken.forEach((h, k) => {
      for (const l of h.linkAanvragen) {
        const doel = plek(l.spine, l.frag);
        if (doel) h.paginas[l.pagina].links.push({ ...l.basis, doel: { pagina: doel.pagina, y: Math.max(0, doel.y + maten.margePt - 6) } });
      }
    });
    const uitlijn = [];
    const maakUitlijn = (lijst) => lijst.map((it) => {
      const doel = it.spine >= 0 ? plek(it.spine, it.fragment) : null;
      const kinderen = maakUitlijn(it.kinderen || []);
      if (!doel && !kinderen.length) return null;
      return { titel: it.label || t('untitledChapter', { n: (it.spine ?? 0) + 1 }), pagina: doel ? doel.pagina : (kinderen[0]?.pagina ?? 0), y: doel ? Math.max(0, doel.y + maten.margePt - 6) : 0, kinderen };
    }).filter(Boolean);
    uitlijn.push(...maakUitlijn(uitlijnBron(s)));
    void vlakInhoud;

    voortgang(n, n);
    const { bytes, ontbrekendeTekens } = await bouwPdf({
      metadata: { titel: s.boek.metadata.titel || doc.fileName, auteur: s.boek.metadata.auteur, taal: s.boek.metadata.taal },
      paginas: allePaginas, beelden, uitlijn, maakReserveFont,
    });
    return {
      bytes, paginas: allePaginas.length, hoofdstukken: n, terugval, ontbrekendeTekens,
      markeringen: hoofdstukken.reduce((a, h) => a + h.aantalMarkeringen, 0),
    };
  } finally {
    for (const u of urls) URL.revokeObjectURL(u);
  }
}

/**
 * "Opslaan als PDF": kies het bestand, zet om, schrijf, en bied aan het te openen.
 * @param {{ doc?: object, papier?: string, marge?: string, aantekeningen?: boolean, pad?: string|null }} o
 * @returns {Promise<boolean>}
 */
export async function exportBoekAlsPdf({ doc = getActiveDocument(), papier = 'A4', marge = 'normaal', aantekeningen = true, pad = null } = {}) {
  if (!doc?.epub) return false;
  const basis = String(doc.fileName || 'book.epub').replace(/\.epub$/i, '');
  const gekozen = pad || await saveFileDialog(`${basis}.pdf`, [{ name: 'PDF', extensions: ['pdf'] }]);
  if (!gekozen) return false;
  const doel = /\.pdf$/i.test(gekozen) ? gekozen : `${gekozen}.pdf`;
  let stopt = false;
  const stop = () => { stopt = true; };
  showLoading(t('toPdfConverting'), { voortgang: 0, annuleren: stop });
  try {
    const r = await converteerBoekNaarPdf(doc, { papier, marge, aantekeningen }, {
      geannuleerd: () => stopt,
      voortgang: (i, n) => showLoading(t('toPdfConverting'), { voortgang: n ? i / n : 0, annuleren: stop }),
    });
    await writeBinaryFileAtomic(doel, r.bytes);
    hideLoading();
    const regels = [t('toPdfDone', { name: String(doel).split(/[\\/]/).pop(), pages: r.paginas })];
    if (r.terugval.length) regels.push(t('toPdfFallback', { count: r.terugval.length }));
    if (r.ontbrekendeTekens) regels.push(t('toPdfMissingChars', { count: r.ontbrekendeTekens }));
    regels.push(t('toPdfOpenNow'));
    const { vraagOpenen } = await import('./epub-conversie-hulp.js');
    await vraagOpenen({ titel: t('toPdfDoneTitle'), melding: regels.join('\n'), doel, bytes: r.bytes });
    return true;
  } catch (e) {
    if (e?.geannuleerd) return false;
    console.error('[epub-naar-pdf]', e);
    showMessage(`${t('toPdfFailed')}\n${e?.message || String(e)}`);
    return false;
  } finally {
    hideLoading();
  }
}
