// Zijdematen van een meetvlak (GitHub #536): de lengte van elke rechte zijde
// van de buitenring, midden op die zijde, langs de zijde en rechtop leesbaar,
// aan de buitenkant van het vlak.
//
// Puur, zonder canvas of app-state: het scherm (rendering/measurements.js) en
// de opgeslagen appearance (saver/appearance-vectors.js) plaatsen de maten met
// dezelfde regels. De tekst zelf (schaal, eenheid, afronding) komt uit
// measurement.js (vlakZijdeTeksten), zodat hij precies de schaal van de
// oppervlaktetekst volgt.
//
// Alleen de buitenring (`points`) krijgt maten; gaten en extra delen niet.
// Boogsegmenten (een punt met `arc`) zijn geen rechte zijde en krijgen geen
// maat, net als een zijde zonder lengte.

import { leesbareHoek } from './maat-label.js';
import { HOOFDLETTER_HOOGTE } from './maatlijn-inline.js';

/** Tekstgrootte van een zijdemaat, gelijk aan het oppervlaktelabel (pt). */
export const ZIJDE_TEKST_GROOTTE = 11;

// Onderlengte en gemiddelde cijferbreedte van Helvetica/Arial, als fractie van
// de tekstgrootte (zelfde schatting als maatLabelOps in de saver).
const ONDERLENGTE = 0.21;
const TEKEN_BREEDTE = 0.55;
const MIN_LENGTE = 1e-6;

/** Millimeters per lengte-eenheid; pixels hebben geen vaste maat. */
const MM_PER_EENHEID = Object.freeze({
  mm: 1,
  cm: 10,
  dm: 100,
  m: 1000,
  km: 1e6,
  in: 25.4,
  ft: 304.8,
  yd: 914.4,
  pt: 25.4 / 72,
});

/**
 * De lengte-eenheid bij een (oppervlakte-)eenheid: 'mm²' → 'mm',
 * 'sq ft' → 'ft', 'cm' → 'cm'. Leeg of onbekend → null.
 */
export function lengteEenheid(eenheid) {
  if (typeof eenheid !== 'string') return null;
  const kaal = eenheid.trim().replace(/²$/, '').replace(/^sq\.?\s+/i, '').trim();
  return kaal || null;
}

/** Factor van `van` naar `naar` (1 van = factor naar), of null als dat niet kan. */
export function eenheidFactor(van, naar) {
  const a = MM_PER_EENHEID[van];
  const b = MM_PER_EENHEID[naar];
  if (!a || !b) return null;
  return a / b;
}

/**
 * Een schaal in eenheden per punt, omgerekend naar een andere eenheid zodat
 * de echte maat gelijk blijft. Zonder vaste verhouding (pixels, onbekend)
 * blijft het getal staan.
 */
export function schaalInEenheid(schaal, van, naar) {
  const f = eenheidFactor(van, naar);
  return f == null ? schaal : schaal * f;
}

/**
 * De eigen schaal van een meetvlak uit een /Measure-woordenboek (de lader).
 * `schaal` en `xEenheid` komen uit /X: de factoren van de hele reeks
 * vermenigvuldigd, dus in de eenheid van het LAATSTE element (bij voet + inch
 * is dat de inch). `aEenheid` is de eenheid van /A ('m²', 'sq ft').
 *
 * Het meetvlak rekent measureScale in de lengte-eenheid van measureUnit
 * (lengteEenheid), dus die twee moeten bij elkaar passen. Kan de schaal naar
 * de lengte-eenheid van /A, dan wordt hij omgerekend en blijft de eenheid van
 * /A staan; anders volgt de eenheid de schaal (het kwadraat van /X). Zonder
 * eenheid in /X blijft de eenheid van /A, zoals voorheen.
 */
export function vlakSchaalUitMeasure(schaal, xEenheid, aEenheid) {
  const x = lengteEenheid(xEenheid);
  const a = typeof aEenheid === 'string' && aEenheid.trim() ? aEenheid : null;
  if (!x) return { measureScale: schaal, measureUnit: a || 'mm²' };
  const doel = lengteEenheid(a);
  if (doel === x) return { measureScale: schaal, measureUnit: a };
  if (doel && eenheidFactor(x, doel) != null) {
    return { measureScale: schaalInEenheid(schaal, x, doel), measureUnit: a };
  }
  return { measureScale: schaal, measureUnit: `${x}²` };
}

// Getekende oppervlakte (schoenveter) van de hoekpunten; het teken geeft de
// draairichting. Voor de buitennormaal is alleen dat teken nodig.
function getekendOppervlak(punten) {
  let som = 0;
  for (let i = 0; i < punten.length; i++) {
    const a = punten[i];
    const b = punten[(i + 1) % punten.length];
    som += a.x * b.y - b.x * a.y;
  }
  return som / 2;
}

/**
 * De rechte zijden van de buitenring, met de sluitende zijde (laatste punt
 * terug naar het eerste). Elke zijde: { index, x1, y1, x2, y2, lengte, buiten }
 * met `index` het nummer van haar beginpunt en `buiten` de eenheidsnormaal
 * naar de buitenkant van het vlak. Minder dan drie punten → [].
 */
export function vlakZijden(points) {
  if (!Array.isArray(points) || points.length < 3) return [];
  // Positief getekend oppervlak: binnen ligt links van elke zijde.
  const draai = getekendOppervlak(points) >= 0 ? 1 : -1;
  const zijden = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const j = (i + 1) % points.length;
    const b = points[j];
    // Een boog loopt NAAR het punt met `arc` (zie arc-points.js).
    if (b.arc === true) continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengte = Math.hypot(dx, dy);
    if (!(lengte > MIN_LENGTE)) continue;
    zijden.push({
      index: i,
      x1: a.x, y1: a.y, x2: b.x, y2: b.y,
      lengte,
      buiten: { x: (draai * dy) / lengte, y: (-draai * dx) / lengte },
    });
  }
  return zijden;
}

/**
 * Plaats van de maat bij een zijde: het midden van de basislijn (x, y), de
 * hoek (radialen, y omlaag) waaronder de tekst staat, de leesrichting en
 * "boven" van de tekst. De tekst staat langs de zijde, nooit op zijn kop
 * (zoals een maatlijn, maat-label.js) en met `marge` ruimte tussen zijde en
 * tekst aan de buitenkant van het vlak.
 *
 * `draaiing` (radialen) is de paginarotatie wanneer de punten in het
 * ongedraaide paginaframe staan (de saver): de tekst leest dan rechtop op de
 * gedraaide pagina, net als op het scherm.
 *
 * `offset` ({ x, y }, paginaeenheden in dezelfde ruimte als de punten) is de
 * verschuiving die de gebruiker aan dit label gaf, ten opzichte van de
 * standaardplaats; zonder offset staat het label zoals altijd.
 */
export function zijdeLabel(zijde, { fontSize = ZIJDE_TEKST_GROOTTE, marge, draaiing = 0, offset } = {}) {
  const fs = fontSize > 0 ? fontSize : ZIJDE_TEKST_GROOTTE;
  const ox = Number(offset?.x) || 0;
  const oy = Number(offset?.y) || 0;
  const ruimte = marge ?? Math.max(3, fs * 0.35);
  const d = Number(draaiing) || 0;
  const lijnhoek = Math.atan2(zijde.y2 - zijde.y1, zijde.x2 - zijde.x1);
  const hoek = leesbareHoek(lijnhoek + d) - d;
  const richting = { x: Math.cos(hoek), y: Math.sin(hoek) };
  const boven = { x: Math.sin(hoek), y: -Math.cos(hoek) };
  const mx = (zijde.x1 + zijde.x2) / 2;
  const my = (zijde.y1 + zijde.y2) / 2;
  const buitenIsBoven = zijde.buiten.x * boven.x + zijde.buiten.y * boven.y >= 0;
  // Boven de zijde: de onderkant van de tekst (onderlengte) op `ruimte`.
  // Eronder: de bovenkant van de cijfers (hoofdletterhoogte) op `ruimte`.
  const afstand = buitenIsBoven ? ruimte + fs * ONDERLENGTE : -(ruimte + fs * HOOFDLETTER_HOOGTE);
  return {
    x: mx + boven.x * afstand + ox,
    y: my + boven.y * afstand + oy,
    hoek,
    richting,
    boven,
    fontSize: fs,
  };
}

/** Geschatte breedte van een zijdemaat (Helvetica/Arial, cijfers). */
export function zijdeTekstBreedte(tekst, fontSize = ZIJDE_TEKST_GROOTTE) {
  return String(tekst ?? '').length * fontSize * TEKEN_BREEDTE;
}

/**
 * De vier hoeken van het vak dat de tekst inneemt, in dezelfde ruimte als de
 * zijde: de opgeslagen /Rect moet ze omvatten, anders knipt een andere lezer
 * de maten weg.
 */
export function zijdeLabelKader(label, tekst) {
  const fs = label.fontSize || ZIJDE_TEKST_GROOTTE;
  const half = zijdeTekstBreedte(tekst, fs) / 2;
  const { x, y, richting: r, boven: b } = label;
  const op = fs;                   // boven de basislijn (ruim)
  const neer = fs * ONDERLENGTE;   // onder de basislijn
  return [
    { x: x - r.x * half + b.x * op, y: y - r.y * half + b.y * op },
    { x: x + r.x * half + b.x * op, y: y + r.y * half + b.y * op },
    { x: x + r.x * half - b.x * neer, y: y + r.y * half - b.y * neer },
    { x: x - r.x * half - b.x * neer, y: y - r.y * half - b.y * neer },
  ];
}

// --- Eigen tekstgrootte en handmatig verschoven maten (#1529) ---------------

/** Kleinste en grootste tekstgrootte (pt) die een zijdemaat kan krijgen. */
export const ZIJDE_TEKST_MIN = 4;
export const ZIJDE_TEKST_MAX = 72;

/**
 * De tekstgrootte van de zijdematen van een meetvlak: `measureEdgeFontSize`,
 * of zonder (geldige) waarde de standaard van 11 pt, zodat bestaande vlakken
 * er precies hetzelfde uitzien.
 */
export function zijdeTekstGrootte(ann) {
  const v = Number(ann?.measureEdgeFontSize);
  if (!Number.isFinite(v) || v <= 0) return ZIJDE_TEKST_GROOTTE;
  return Math.min(ZIJDE_TEKST_MAX, Math.max(ZIJDE_TEKST_MIN, v));
}

/**
 * De verschuivingen van de zijdematen als schone kaart { zijde-index: { x, y } }.
 * Wat geen eindig getal is, geen index heeft of geen verschuiving is (0, 0),
 * valt weg. Een index van een zijde die niet meer bestaat blijft staan maar
 * doet niets: zijdeOffset zoekt per bestaande zijde.
 */
export function zijdeOffsets(ann) {
  const bron = ann?.measureEdgeLabelOffsets;
  const uit = {};
  if (!bron || typeof bron !== 'object') return uit;
  for (const [sleutel, v] of Object.entries(bron)) {
    const i = Number(sleutel);
    const x = Number(v?.x);
    const y = Number(v?.y);
    if (!Number.isInteger(i) || i < 0 || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (x === 0 && y === 0) continue;
    uit[i] = { x, y };
  }
  return uit;
}

/** De verschuiving van de zijde met deze index (nul zonder). */
export function zijdeOffset(ann, index) {
  return zijdeOffsets(ann)[index] || { x: 0, y: 0 };
}

/**
 * De kaart na het verschuiven van het label van zijde `index` met (dx, dy)
 * vanaf `basis` (de kaart zoals hij vóór de sleep was). Ongewijzigd: de basis
 * zelf wordt niet aangepast. Een label dat terug op de standaardplaats staat
 * verdwijnt uit de kaart; een lege kaart geeft undefined.
 */
export function verschuifZijdeLabel(basis, index, dx, dy) {
  const uit = { ...zijdeOffsets({ measureEdgeLabelOffsets: basis }) };
  const huidig = uit[index] || { x: 0, y: 0 };
  const x = Math.round((huidig.x + dx) * 1000) / 1000;
  const y = Math.round((huidig.y + dy) * 1000) / 1000;
  if (x === 0 && y === 0) delete uit[index];
  else uit[index] = { x, y };
  return Object.keys(uit).length ? uit : undefined;
}

/**
 * Plaats van het sleephandvat van een zijdemaat: het midden van de tekst,
 * met de eigen grootte en verschuiving van de annotatie. `zijde` komt uit
 * vlakZijden(points).
 */
export function zijdeLabelMidden(zijde, ann) {
  const fs = zijdeTekstGrootte(ann);
  const l = zijdeLabel(zijde, { fontSize: fs, offset: zijdeOffset(ann, zijde.index) });
  const op = fs * HOOFDLETTER_HOOGTE / 2;
  return { x: l.x + l.boven.x * op, y: l.y + l.boven.y * op };
}

/** Het naamvoorvoegsel van het sleephandvat van een zijdemaat (handles.js). */
export const ZIJDE_GREEP_VOORVOEGSEL = 'edge_label_';

/** Index van de zijde achter een grepennaam ('edge_label_3' -> 3), anders null. */
export function zijdeIndexUitGreep(naam) {
  if (typeof naam !== 'string' || !naam.startsWith(ZIJDE_GREEP_VOORVOEGSEL)) return null;
  const i = Number(naam.slice(ZIJDE_GREEP_VOORVOEGSEL.length));
  return Number.isInteger(i) && i >= 0 ? i : null;
}
