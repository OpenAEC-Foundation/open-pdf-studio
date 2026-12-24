// Tegenoverliggende pagina's afdrukken (#1586): twee opeenvolgende pagina's
// naast elkaar op één vel, op ware grootte en zonder witruimte ertussen of
// eromheen. Twee staande A4-pagina's worden zo één liggende A3, zoals een
// opengeslagen boek.
//
// Anders dan bij meerdere pagina's per vel (print-meerperblad.js) is er geen
// witrand en geen verkleining tot een cel, en anders dan bij een boekje
// (print-boekje.js) blijft de leesvolgorde gewoon doorlopen.
//
// Het vel:
// - zonder gekozen papier precies zo groot als het paar;
// - met papier dat vel, in de stand waarin het paar het best past. Past het
//   paar op het vel, dan blijft het 100 %, ook als de printer aan de rand een
//   strook niet kan bedrukken (dat meldt de dialoog). Past het niet, dan wordt
//   het paar verkleind tot het bedrukbare gebied.
//
// Is de eerste pagina een kaft, dan staat ze alleen, aan de kant waar ze in een
// opengeslagen boek ligt: rechts, of links bij een rug rechts. Een laatste
// pagina zonder buur staat aan de andere kant. De lege helft is even breed als
// de pagina, zodat elk vel dezelfde maat houdt. Een kleinere pagina naast een
// grotere sluit aan op de rug en staat verticaal gecentreerd.
//
// Werkt net als een boekje op de al gebouwde print-PDF met één pagina per
// bronpagina; het voorbeeld (voorbeeldTegenover) en de afdruk (maakTegenover)
// gebruiken dezelfde volgorde en dezelfde plekken.

import { PDFDocument } from 'pdf-lib';
import { berekenPlaatsing, printPaginaMaat, margesVoor, AFSNIJ_SPELING_MM } from './print-plaatsing.js';
import { CEL_PAGINA_STAND, CEL_PAPIER } from './print-meerperblad.js';
import { paginaFormaat } from './print-pagina-instelling.js';

const PT_PER_MM = 72 / 25.4;
const MM_PER_PT = 25.4 / 72;
const SPELING_PT = AFSNIJ_SPELING_MM * PT_PER_MM;

/** De keuze in "Pagina's per vel" voor tegenoverliggende pagina's. */
export const TEGENOVER = 'facing';

/** Is de keuze voor pagina's per vel "tegenoverliggende pagina's"? */
export function isTegenover(perBlad) {
  return perBlad === TEGENOVER;
}

/**
 * De vellen voor `aantal` pagina's (in printvolgorde, index vanaf 0): per vel
 * de linker- en de rechterpagina, null = leeg. `kaft`: de eerste pagina staat
 * alleen. `binding` 'right' (van rechts naar links lezen) wisselt links en
 * rechts. `omgekeerd`: de vellen van laatste naar eerste; de paren blijven.
 * @returns {[number|null, number|null][]}
 */
export function tegenoverVellen(aantal, { kaft = false, binding = 'left', omgekeerd = false } = {}) {
  const n = Math.max(0, Math.floor(Number(aantal) || 0));
  const vellen = [];
  let i = 0;
  if (kaft && n > 0) {
    vellen.push([null, 0]);
    i = 1;
  }
  for (; i < n; i += 2) vellen.push([i, i + 1 < n ? i + 1 : null]);
  if (binding === 'right') for (const vel of vellen) vel.reverse();
  return omgekeerd ? vellen.reverse() : vellen;
}

/** De maat van een paar ({breedte, hoogte} of null): de lege helft telt even breed mee. */
function paarMaat([links, rechts]) {
  const bL = (links || rechts).breedte;
  const bR = (rechts || links).breedte;
  return { bL, breedte: bL + bR, hoogte: Math.max(links ? links.hoogte : 0, rechts ? rechts.hoogte : 0) };
}

/** Het paar op een vel met papier: beide standen proberen, de grootste schaal wint. */
function kiesVel(papier, paar) {
  const kort = Math.min(papier.breedteMm, papier.hoogteMm) * PT_PER_MM;
  const lang = Math.max(papier.breedteMm, papier.hoogteMm) * PT_PER_MM;
  const probeer = (bladB, bladH) => {
    if (paar.breedte <= bladB + 2 * SPELING_PT && paar.hoogte <= bladH + 2 * SPELING_PT) {
      return { bladB, bladH, schaal: 1 };
    }
    // Gecentreerd binnen het bedrukbare gebied, zoals "Passend" (berekenPlaatsing).
    const m = margesVoor(
      papier.bedrukbaar, bladB > bladH ? 'landscape' : 'portrait', bladB * MM_PER_PT, bladH * MM_PER_PT,
    );
    const ruimB = bladB - 2 * Math.max(m.links, m.rechts) * PT_PER_MM;
    const ruimH = bladH - 2 * Math.max(m.boven, m.onder) * PT_PER_MM;
    return { bladB, bladH, schaal: Math.min(1, ruimB / paar.breedte, ruimH / paar.hoogte) };
  };
  const liggend = probeer(lang, kort);
  const staand = probeer(kort, lang);
  // Bij gelijke schaal de stand van het paar zelf.
  const [eerst, dan] = paar.breedte >= paar.hoogte ? [liggend, staand] : [staand, liggend];
  return dan.schaal > eerst.schaal + 1e-9 ? dan : eerst;
}

/**
 * Het vel en de plek van de pagina's van één paar (PDF-coördinaten in pt,
 * oorsprong linksonder). `maten`: links en rechts, {breedte, hoogte} in pt of
 * null; `papier`: {breedteMm, hoogteMm, bedrukbaar?} of null = het vel is het
 * paar. `rug`: waar de twee pagina's elkaar raken. null zonder pagina's.
 * @returns {null | { bladB:number, bladH:number, schaal:number, rug:number,
 *   cellen: {k:number, x:number, y:number, breedte:number, hoogte:number, schaal:number}[] }}
 */
export function tegenoverIndeling({ maten, papier = null }) {
  if (!maten || (!maten[0] && !maten[1])) return null;
  const paar = paarMaat(maten);
  const { bladB, bladH, schaal } = papier && papier.breedteMm > 0 && papier.hoogteMm > 0
    ? kiesVel(papier, paar)
    : { bladB: paar.breedte, bladH: paar.hoogte, schaal: 1 };
  const rug = (bladB - paar.breedte * schaal) / 2 + paar.bL * schaal;
  const cellen = [];
  for (let k = 0; k < 2; k++) {
    const m = maten[k];
    if (!m) continue;
    const breedte = m.breedte * schaal;
    const hoogte = m.hoogte * schaal;
    cellen.push({ k, x: k === 0 ? rug - breedte : rug, y: (bladH - hoogte) / 2, breedte, hoogte, schaal });
  }
  return { bladB, bladH, schaal, rug, cellen };
}

/**
 * Het papierformaat (sleutel uit PAPIERFORMATEN) om bij de printer te vragen
 * als de gebruiker er zelf geen koos: dat van het paar dat het vaakst
 * voorkomt, dus A3 bij A4-pagina's, ook met een enkele uitklappagina ertussen.
 * null als dat paar geen formaat uit de lijst is.
 * @param {{breedtePt:number, hoogtePt:number}[]} paginas in printvolgorde
 */
export function tegenoverFormaat(paginas, opties = {}) {
  const telling = new Map();
  const maat = (i) => (i === null ? null : { breedte: paginas[i].breedtePt, hoogte: paginas[i].hoogtePt });
  for (const vel of tegenoverVellen(paginas.length, opties)) {
    const { breedte, hoogte } = paarMaat(vel.map(maat));
    const formaat = paginaFormaat(breedte, hoogte);
    telling.set(formaat, (telling.get(formaat) || 0) + 1);
  }
  let beste = null;
  for (const [formaat, keer] of telling) if (beste === null || keer > telling.get(beste)) beste = formaat;
  return beste === 'printer' ? null : beste;
}

/** Elke pagina op haar eigen maat en in haar eigen stand (zoals bronKeuzes). */
const CEL_KEUZES = Object.freeze({
  papier: CEL_PAPIER, orientatie: CEL_PAGINA_STAND, schaling: 'fit', zoom: 100, centreren: true,
});

/**
 * Het voorbeeld van één vel, zoals maakTegenover het bouwt. `keuzes.papier`:
 * het vel van de dialoog; alleen een vel met maten telt, anders is het vel
 * het paar. `paginas`: links en rechts ({breedtePt, hoogtePt} of null).
 * Dezelfde vorm als voorbeeldBoekje (mm vanaf linksboven), met daarbij
 * `verkleind` (het paar past niet op ware grootte) en `buitenBedrukbaar` (een
 * pagina steekt buiten het bedrukbare gebied van de printer).
 */
export function voorbeeldTegenover({ keuzes, paginas }) {
  if (!keuzes || !paginas) return null;
  const plaatsingen = [0, 1].map((k) => (paginas[k] ? berekenPlaatsing({ ...CEL_KEUZES, pagina: paginas[k] }) : null));
  const maten = plaatsingen.map((p) => {
    if (!p) return null;
    const [breedte, hoogte] = printPaginaMaat(p);
    return { breedte, hoogte };
  });
  const { papier: vel = null } = keuzes;
  const papier = vel && typeof vel === 'object' ? vel : null;
  const indeling = tegenoverIndeling({ maten, papier });
  if (!indeling) return null;
  const { bladB, bladH, schaal, rug } = indeling;
  const velB = bladB * MM_PER_PT;
  const velH = bladH * MM_PER_PT;
  const orientatie = bladB > bladH ? 'landscape' : 'portrait';
  const marges = margesVoor(papier && papier.bedrukbaar, orientatie, velB, velH);
  const cellen = indeling.cellen.map((c) => ({
    k: c.k,
    plaatsing: plaatsingen[c.k],
    schaal: c.schaal,
    opVel: {
      x: c.x * MM_PER_PT,
      y: (bladH - c.y - c.hoogte) * MM_PER_PT,
      breedte: c.breedte * MM_PER_PT,
      hoogte: c.hoogte * MM_PER_PT,
    },
  }));
  const buiten = ({ x, y, breedte, hoogte }) => x < marges.links - AFSNIJ_SPELING_MM
    || y < marges.boven - AFSNIJ_SPELING_MM
    || x + breedte > velB - marges.rechts + AFSNIJ_SPELING_MM
    || y + hoogte > velH - marges.onder + AFSNIJ_SPELING_MM;
  return {
    // Bekend als de dialoog papier heeft (een maat, of het paar zelf).
    bekend: vel != null,
    vel: { breedteMm: velB, hoogteMm: velH, orientatie },
    marges,
    bedrukbaar: {
      x: marges.links,
      y: marges.boven,
      breedte: velB - marges.links - marges.rechts,
      hoogte: velH - marges.boven - marges.onder,
    },
    rand: false,
    schaal: cellen[0].plaatsing.schaal * schaal,
    cellen,
    vouw: rug * MM_PER_PT,
    verkleind: schaal < 1,
    buitenBedrukbaar: cellen.some((c) => buiten(c.opVel)),
  };
}

/**
 * Bouw de print-PDF met tegenoverliggende pagina's uit `pdf` (één pagina per
 * bronpagina op haar eigen maat, in printvolgorde). Zonder pagina's komt `pdf`
 * zelf terug. `kaft`, `binding` en `omgekeerd`: zie tegenoverVellen.
 * @param {PDFDocument} pdf
 * @param {{ papier?: {breedteMm:number, hoogteMm:number, bedrukbaar?:object}|null,
 *           kaft?: boolean, binding?: 'left'|'right', omgekeerd?: boolean }} opties
 */
export async function maakTegenover(pdf, {
  papier = null, kaft = false, binding = 'left', omgekeerd = false,
} = {}) {
  const bron = pdf.getPages();
  if (bron.length === 0) return pdf;
  const maten = bron.map((p) => {
    const { width, height } = p.getSize();
    return { breedte: width, hoogte: height };
  });
  // Zoals maakMeerPerBlad: pas na flush staan lui ingebedde beelden en fonts
  // echt in het document, anders kopieert embedPdf lege verwijzingen.
  await pdf.flush();
  const uit = await PDFDocument.create();
  const ingebed = await uit.embedPdf(pdf, bron.map((_, i) => i));
  for (const vel of tegenoverVellen(bron.length, { kaft, binding, omgekeerd })) {
    const { bladB, bladH, cellen } = tegenoverIndeling({
      maten: vel.map((i) => (i === null ? null : maten[i])), papier,
    });
    const blad = uit.addPage([bladB, bladH]);
    for (const c of cellen) {
      blad.drawPage(ingebed[vel[c.k]], { x: c.x, y: c.y, width: c.breedte, height: c.hoogte });
    }
  }
  return uit;
}
