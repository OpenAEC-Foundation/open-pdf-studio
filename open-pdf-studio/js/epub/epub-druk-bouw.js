// Het afdrukdocument van een open boek bouwen en afdrukken.
//
// Route: het document wordt hoofdstuk voor hoofdstuk gebouwd uit dezelfde
// opgeschoonde hoofdstukken als de leesweergave (epub-veilig.js: geen script,
// geen netwerk), in een verborgen iframe gezet (sandbox zonder scripts) en
// afgedrukt met het afdrukvenster van het systeem (contentWindow.print()).
// "Afdrukken naar PDF" werkt daardoor via dat venster.
//
// Grote boeken: één hoofdstuk per keer, met voortgang en annuleren; de
// blob-adressen van afbeeldingen gaan na het afdrukken weer vrij.

import i18next from '../i18n/config.js';
import { maakVeilig, htmlBronnen, cssBronnen, escapeAttr } from './epub-veilig.js';
import { vindAnker } from './epub-anker.js';
import { tekstKaart, tekenAantekeningen, WORTEL_ID } from './epub-annot-dom.js';
import { kiesHoofdstukken, nummerNotities, maakDrukDocument } from './epub-druk.js';
import { sessieVan } from './epub-weergave.js';
import { inhoudsItemVoorSpine } from './epub-boek.js';

const t = (sleutel, opties) => i18next.t(`epub.${sleutel}`, { ns: 'dialogs', ...opties });
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif', bmp: 'image/bmp', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf' };
const RTL = new Set(['ar', 'he', 'fa', 'ur']);

let haak = null;
/** Voor tests: vervangt het echte afdrukken. `fn(html, frame)` krijgt het afdrukdocument. */
export function zetDrukHaak(fn) { haak = fn; }

/** Eén hoofdstuk als veilige HTML, met of zonder de aantekeningen erin. */
async function bouwHoofdstuk(s, index, { metAantekeningen, notenLijst = true }, urls) {
  const { boek } = s;
  const item = boek.spine[index];
  const html = await boek.leesTekst(item.pad);
  const bron = htmlBronnen(html, item.pad);
  const stijlen = new Map();
  const paden = new Set([...bron.afbeeldingen, ...bron.css]);
  for (const p of bron.stijlbladen) {
    if (!boek.heeft(p)) continue;
    const css = await boek.leesTekst(p);
    stijlen.set(p, css);
    for (const q of cssBronnen(css, p)) paden.add(q);
  }
  const lokaal = new Map();
  for (const p of paden) {
    if (boek.verborgen.has(p) || !boek.heeft(p)) continue;
    const ext = p.split('.').pop().toLowerCase();
    const url = URL.createObjectURL(new Blob([await boek.lees(p)], { type: MIME[ext] || boek.mediaTypeVan(p) || 'application/octet-stream' }));
    lokaal.set(p, url);
    urls.push(url);
  }
  const veilig = maakVeilig(html, { basisPad: item.pad, urls: lokaal, stijlen, spineVan: (p) => (s.naarSpine.has(p) ? s.naarSpine.get(p) : -1) });
  let lichaam = veilig.lichaam;
  let noten = [];
  const eigen = metAantekeningen ? s.annotaties.filter((a) => a.spine === index).map((a) => ({ ...a })) : [];
  if (eigen.length) {
    // In een inert document (geen scripts, geen laden van bronnen) markeren.
    const doc = new DOMParser().parseFromString(`<!DOCTYPE html><body><div id="${WORTEL_ID}">${lichaam}</div>`, 'text/html');
    const { tekst } = tekstKaart(doc);
    for (const a of eigen) {
      const r = vindAnker(tekst, a);
      a.status = r.status;
      if (r.status !== 'niet-gevonden') { a.start = r.start; a.einde = r.einde; }
    }
    const genummerd = notenLijst ? nummerNotities(eigen) : [];
    tekenAantekeningen(doc, eigen, { nummers: new Map(genummerd.map((n) => [n.aantekening.id, n.nr])) });
    lichaam = doc.getElementById(WORTEL_ID).innerHTML;
    noten = genummerd.map((n) => ({ nr: n.nr, citaat: n.aantekening.citaat, notitie: n.aantekening.notitie }));
  }
  return { kop: veilig.kop, lichaam, klasse: veilig.lichaamKlasse, noten };
}

/**
 * Bouw het afdrukdocument voor de gekozen hoofdstukken.
 * @param {object} doc  het boektabblad
 * @param {{ bereik: 'boek'|'hoofdstuk'|'reeks', van?: number, tot?: number, aantekeningen: boolean, marge: 'normaal'|'smal' }} opties
 * @param {{ voortgang?: (n: number, totaal: number) => void, geannuleerd?: () => boolean }} [hulp]
 * @returns {Promise<{ html: string, urls: string[], hoofdstukken: number } | null>} null als geannuleerd
 */
export async function bouwDrukBron(doc, opties, hulp = {}) {
  const r = await bouwHoofdstukDelen(doc, opties, hulp);
  if (!r) return null;
  // De titel staat in de kop van het afdrukvoorbeeld: de boektitel, en bij één hoofdstuk ook de naam daarvan.
  let titel = r.titel;
  if (r.delen.length === 1) {
    const s = sessieVan(doc);
    const i = s ? inhoudsItemVoorSpine(s.inhoud, r.delen[0].index) : -1;
    const naam = i >= 0 ? s.inhoud[i].label : '';
    if (naam) titel = `${r.titel} – ${naam}`;
  }
  const html = maakDrukDocument({
    titel, taal: r.taal, rtl: r.rtl, marge: opties.marge, notenKop: t('printNotesHeading'), hoofdstukken: r.delen,
  });
  return { html, urls: r.urls, hoofdstukken: r.delen.length, titel };
}

/**
 * De veilige delen van de gekozen hoofdstukken, elk apart (voor het afdrukken
 * in één document en voor "Opslaan als PDF", dat elk hoofdstuk apart uitlegt).
 * `notenLijst: false` laat de genummerde noten weg (de PDF krijgt de notities
 * als annotatie). De blob-adressen in `urls` geeft de aanroeper vrij.
 * @returns {Promise<{ delen: Array<{ index: number, kop: string, lichaam: string, klasse: string, noten: any[] }>, urls: string[], titel: string, taal: string, rtl: boolean } | null>} null als geannuleerd
 */
export async function bouwHoofdstukDelen(doc, opties, { voortgang = () => {}, geannuleerd = () => false } = {}) {
  const s = sessieVan(doc);
  if (!s) throw new Error('no book');
  const lijst = kiesHoofdstukken({ bereik: opties.bereik, huidig: s.hoofdstuk, van: opties.van, tot: opties.tot, aantal: s.boek.spine.length });
  const urls = [];
  const delen = [];
  try {
    for (let i = 0; i < lijst.length; i++) {
      if (geannuleerd()) { for (const u of urls) URL.revokeObjectURL(u); return null; }
      voortgang(i + 1, lijst.length);
      delen.push({ index: lijst[i], ...(await bouwHoofdstuk(s, lijst[i], { metAantekeningen: !!opties.aantekeningen, notenLijst: opties.notenLijst !== false }, urls)) });
      await new Promise((r) => setTimeout(r, 0));
    }
  } catch (e) {
    for (const u of urls) URL.revokeObjectURL(u);
    throw e;
  }
  if (geannuleerd()) { for (const u of urls) URL.revokeObjectURL(u); return null; }
  const taal = s.boek.metadata.taal || 'en';
  return { delen, urls, titel: s.boek.metadata.titel || doc.fileName || '', taal, rtl: RTL.has(taal.split('-')[0].toLowerCase()) };
}

/**
 * Druk het document af in een verborgen, scriptloos iframe.
 * Geeft een belofte terug die klaar is als het afdrukvenster gesloten is
 * (of na een time-out); daarna gaan het iframe en de blob-adressen weg.
 */
export async function drukAf({ html, urls, titel = '' }) {
  // Sommige afdrukvensters (WebView2) zetten de titel van het hoofdvenster in de kop: zolang we afdrukken is die titel die van het boek.
  const vorigeTitel = document.title;
  if (titel) document.title = titel;
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-same-origin allow-modals');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:800px;height:600px;border:0;visibility:hidden';
  document.body.appendChild(frame);
  const opruimen = () => {
    frame.remove();
    for (const u of urls) URL.revokeObjectURL(u);
  };
  try {
    await new Promise((resolve) => { frame.addEventListener('load', resolve, { once: true }); frame.srcdoc = html; });
    const d = frame.contentDocument;
    // Wacht (kort) tot de afbeeldingen er zijn, anders drukt het venster lege vlakken af.
    const plaatjes = [...d.images].filter((i) => !i.complete);
    if (plaatjes.length) {
      await Promise.race([
        Promise.all(plaatjes.map((i) => new Promise((r) => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); }))),
        new Promise((r) => setTimeout(r, 8000)),
      ]);
    }
    if (haak) { await haak(html, frame); opruimen(); return; }
    const w = frame.contentWindow;
    await new Promise((resolve) => {
      const klaar = () => resolve();
      w.addEventListener('afterprint', klaar, { once: true });
      setTimeout(klaar, 120000);
      try { w.focus(); w.print(); } catch (e) { console.warn('[epub] afdrukken mislukt:', e); resolve(); }
    });
  } finally {
    document.title = vorigeTitel;
    opruimen();
  }
}

export { escapeAttr };
