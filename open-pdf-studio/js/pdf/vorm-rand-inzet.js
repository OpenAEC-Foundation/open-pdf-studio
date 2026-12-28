// Rand en /RD van een rechthoek of ellips (/Square, /Circle).
//
// PDF 32000-1, 12.5.6.8: /RD geeft per zijde de afstand van /Rect tot de
// vorm, en de rand (/BS /W) ligt BINNEN de vorm. Het model van de app
// (x, y, breedte, hoogte) is de hartlijn van de rand, dus:
//
//   hartlijn = /Rect − /RD − W/2        (lezen, loader/annotation-converter.js)
//   /Rect    = hartlijn + W/2, /RD 0    (schrijven, saver.js en saver/utils.js)
//
// Een bestand zonder /RD houdt de oude regel: /Rect is de hartlijn. Zo
// schreef de app zelf een rechthoek of ellips vóór deze regel; die bestanden
// openen dus precies als voorheen.
//
// Alleen voor een ongedraaide rechthoek of ellips: een gedraaide schrijft de
// app als omhullende met OPS_Rotation (zonder /RD), en een wolk (/BE) houdt
// zijn eigen /RD, die de uitstulpingen bevat.

/** /RD als vier eindige, niet-negatieve getallen, anders null. */
export function geldigeRd(rd) {
  if (!Array.isArray(rd) || rd.length !== 4) return null;
  return rd.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0) ? rd : null;
}

/**
 * De hartlijn van de rand uit /Rect en /RD, in PDF-coördinaten
 * [x1, y1, x2, y2] (x1 < x2, y1 < y2). Null zonder geldige /RD, of als er
 * na de inzet geen vorm overblijft; dan geldt /Rect zelf.
 * @param {number[]} rect  /Rect
 * @param {number[]|null|undefined} rd  /RD: [links, onder, rechts, boven]
 * @param {number} lijndikte  /BS /W zoals in het bestand
 */
export function hartlijnUitRect(rect, rd, lijndikte) {
  const r = geldigeRd(rd);
  if (!r || !Array.isArray(rect) || rect.length < 4) return null;
  const half = Number.isFinite(lijndikte) && lijndikte > 0 ? lijndikte / 2 : 0;
  const x1 = Math.min(rect[0], rect[2]) + r[0] + half;
  const y1 = Math.min(rect[1], rect[3]) + r[1] + half;
  const x2 = Math.max(rect[0], rect[2]) - r[2] - half;
  const y2 = Math.max(rect[1], rect[3]) - r[3] - half;
  if (!(x2 > x1) || !(y2 > y1)) return null;
  return [x1, y1, x2, y2];
}

/**
 * /Rect en /RD voor een hartlijn [x1, y1, x2, y2] in PDF-coördinaten: de
 * rand valt dan binnen /Rect, zoals de specificatie het wil.
 * @param {number[]} hartlijn
 * @param {number} lijndikte  de /BS /W die in het bestand komt
 * @returns {{rect: number[], rd: number[]}}
 */
export function rectRondHartlijn(hartlijn, lijndikte) {
  const half = Number.isFinite(lijndikte) && lijndikte > 0 ? lijndikte / 2 : 0;
  const [x1, y1, x2, y2] = hartlijn;
  return {
    rect: [Math.min(x1, x2) - half, Math.min(y1, y2) - half, Math.max(x1, x2) + half, Math.max(y1, y2) + half],
    rd: [0, 0, 0, 0],
  };
}

/** Schrijft de saver deze annotatie met de rand binnen /Rect en een /RD? */
export function randBinnenRect(ann) {
  return !!ann && (ann.type === 'box' || ann.type === 'circle') && !ann.rotation;
}

// ── Gedraaide rechthoek of ellips (#1330) ───────────────────────────────────
//
// Een gedraaide vorm draait in de appearance (/Matrix) en /Rect is de
// assen-uitgelijnde omhullende. Ook dan valt de rand binnen de appearance: de
// /BBox ligt een halve lijndikte om de hartlijn, [−W/2 −W/2 w+W/2 h+W/2], en
// /Rect is de omhullende van die gedraaide /BBox. Zonder die marge knipte elke
// lezer de buitenste helft van de rand en de hoeken af (de /BBox knipt in de
// ruimte van de vorm). De negatieve oorsprong van de /BBox zegt de lader dat
// de marge erin zit (zie bboxInzet); een bestand van vóór deze regel heeft
// /BBox [0 0 w h] en opent zoals voorheen.

/** Draait de saver deze rechthoek, dit maskeervlak of deze ellips in de appearance? */
export function isGedraaideVorm(ann) {
  return !!ann && (ann.type === 'box' || ann.type === 'mask' || ann.type === 'circle')
    && Number.isFinite(ann.rotation) && ann.rotation % 360 !== 0;
}

/**
 * /Rect van een gedraaide vorm: de omhullende van de hartlijn (breedte w,
 * hoogte h, om middelpunt cx, cy), met de halve lijndikte rondom, gedraaid.
 * @param {{cx:number, cy:number, w:number, h:number}} vorm  in PDF-coördinaten
 * @param {number} rotatie  graden
 * @param {number} half  halve lijndikte (0 zonder rand)
 * @returns {number[]} [x1, y1, x2, y2]
 */
export function gedraaideVormRect({ cx, cy, w, h }, rotatie, half) {
  const rad = rotatie * Math.PI / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const bw = Math.abs(w) + 2 * half;
  const bh = Math.abs(h) + 2 * half;
  const hw = (bw * cos + bh * sin) / 2;
  const hh = (bw * sin + bh * cos) / 2;
  return [cx - hw, cy - hh, cx + hw, cy + hh];
}

/**
 * De marge die de saver om de hartlijn van een gedraaide vorm in de /BBox
 * legde: de negatieve oorsprong [−m −m …] van de /BBox, anders 0.
 * @param {number[]|null|undefined} bbox
 */
export function bboxInzet(bbox) {
  if (!Array.isArray(bbox) || bbox.length < 4 || !bbox.every(Number.isFinite)) return 0;
  const [x0, y0] = bbox;
  return x0 < 0 && Math.abs(x0 - y0) < 1e-6 ? -x0 : 0;
}

/**
 * Dezelfde marge voor een gedraaide vorm van de app in het bestand. Sinds #1439
 * staat de /BBox in paginacoordinaten (saver/vorm-op-pagina.js), dus zegt zijn
 * oorsprong niets meer: hij ligt om het midden van /Rect, en de marge is /RD
 * (die schrijft alleen een ander programma) plus een halve lijndikte. Vanaf nul:
 * [-m -m ...] met marge m, [0 0 w h] van voor #1330 zonder marge.
 * @param {{bbox: number[]|null, rect: number[]|null, rd?: number[], lijndikte?: number}} p
 */
export function eigenBBoxInzet({ bbox, rect, rd, lijndikte }) {
  if (!Array.isArray(bbox) || bbox.length < 4 || !bbox.every(Number.isFinite)) return 0;
  const opPagina = (Number.isFinite(lijndikte) && lijndikte > 0 ? lijndikte / 2 : 0) + (geldigeRd(rd) ? rd[0] : 0);
  const midden = Array.isArray(rect) && rect.length >= 4
    && [0, 1].every((i) => Math.abs(bbox[i] + bbox[i + 2] - rect[i] - rect[i + 2]) < 0.1);
  if (midden) return opPagina;
  const marge = bboxInzet(bbox);
  if (marge > 0 || (bbox[0] === 0 && bbox[1] === 0)) return marge;
  return opPagina;
}

/**
 * De hartlijn uit de maat die de lader uit /Rect en /BBox van een gedraaide
 * vorm haalt: die maat bevat de marge (bboxInzet) aan elke kant.
 * @param {{x:number, y:number, width:number, height:number}} vak  om het midden
 * @param {number} inzet  marge in dezelfde eenheid als het vak
 */
export function zonderBBoxInzet(vak, inzet) {
  if (!(inzet > 0) || !(vak.width > 2 * inzet) || !(vak.height > 2 * inzet)) return vak;
  return { ...vak, x: vak.x + inzet, y: vak.y + inzet, width: vak.width - 2 * inzet, height: vak.height - 2 * inzet };
}
