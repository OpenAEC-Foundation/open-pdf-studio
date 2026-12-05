// Draaiing van een lijn, polylijn, veelhoek of inktstreek die een ander
// PDF-programma heeft gedraaid zonder de punten zelf te draaien (#1330).
//
// Zo'n programma laat /Vertices (of /InkList, /L) ongedraaid staan en zet de
// draaiing in de appearance: een /Matrix, of een `cm` vooraan in de inhoud.
// /Rect is dan de omhullende van de GEDRAAIDE vorm. Een lezer die de
// appearance tekent toont de vorm gedraaid; de app tekent uit de punten en
// toonde hem ongedraaid. Soms staat de hoek alleen in /Rotate op de annotatie
// (tegen de klok in, in de ruimte van de ongedraaide pagina).
//
// Hier: de transformatie die de punten naar de plek brengt waar de appearance
// ze tekent. Uit de appearance volgt hij exact (PDF 32000-1, 12.5.5: /BBox
// door /Matrix, de omhullende daarvan op /Rect); uit /Rotate alleen bij
// benadering (om het midden van de punten, midden op /Rect).
//
// Alleen als de punten na de transformatie in /Rect passen. Uit /Rotate
// alleen als /Rect duidelijk beter past bij de gedraaide punten dan bij de
// punten zoals ze er staan: punten die al gedraaid zijn (een programma dat
// de hoek ook in /Rotate zet) blijven staan, nooit twee keer draaien. Een draaiing in de appearance zegt zelf al dat de punten in de
// ruimte van de appearance staan; de eigen draaiing van de app staat in
// /OPS_Rotation en komt hier niet (color-extraction.js).
//
// Matrices als in PDF: [a b c d e f], punt (x, y) → (a·x + c·y + e, b·x + d·y + f).
// Puur: geen pdf-lib, geen DOM.

const IDENTITEIT = [1, 0, 0, 1, 0, 0];

/** m1 eerst, dan m2. */
export function na(m1, m2) {
  const [a1, b1, c1, d1, e1, f1] = m1;
  const [a2, b2, c2, d2, e2, f2] = m2;
  return [
    a1 * a2 + b1 * c2, a1 * b2 + b1 * d2,
    c1 * a2 + d1 * c2, c1 * b2 + d1 * d2,
    e1 * a2 + f1 * c2 + e2, e1 * b2 + f1 * d2 + f2,
  ];
}

/** Punt door een matrix. */
export function pasToe(m, x, y) {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/** Een platte lijst [x0, y0, x1, y1, …] door een matrix. */
export function pasToeOpLijst(m, lijst) {
  const uit = [];
  for (let i = 0; i + 1 < lijst.length; i += 2) uit.push(...pasToe(m, lijst[i], lijst[i + 1]));
  return uit;
}

const geldig = (m) => Array.isArray(m) && m.length === 6 && m.every(Number.isFinite);

/**
 * De `cm`'s vóór de eerste tekenopdracht van een inhoudsstroom, samen. Een
 * `cm` binnen een q…Q die vóór de eerste tekenopdracht al sluit telt niet.
 * @param {string} inhoud  de gedecodeerde stroom
 * @returns {number[]} matrix (identiteit als er niets is)
 */
export function beginCm(inhoud) {
  if (typeof inhoud !== 'string') return IDENTITEIT;
  const stapel = [IDENTITEIT];
  const getallen = [];
  const re = /(-?(?:\d+\.?\d*|\.\d+))|([A-Za-z*'"]+)|(\/[^\s/<>[\]()]+)|(\(|\[|<)/g;
  let m;
  while ((m = re.exec(inhoud))) {
    if (m[1] !== undefined) { getallen.push(Number(m[1])); continue; }
    if (m[3] !== undefined || m[4] !== undefined) {
      // Een naam (kleurruimte, gs) mag tussen de getallen staan; een tekenreeks of
      // reeks niet vóór de eerste tekenopdracht in een vorm als deze.
      if (m[4] !== undefined) break;
      getallen.length = 0;
      continue;
    }
    const op = m[2];
    if (op === 'q') stapel.push(stapel[stapel.length - 1]);
    else if (op === 'Q') { if (stapel.length > 1) stapel.pop(); }
    else if (op === 'cm') {
      if (getallen.length >= 6) {
        const cm = getallen.slice(-6);
        stapel[stapel.length - 1] = na(cm, stapel[stapel.length - 1]);
      }
    } else if (op === 'm' || op === 're') break;
    // Eerst tekst, een beeld of een verloop: een `cm` daarvoor hoort daarbij.
    else if (['Do', 'BT', 'sh', 'BI'].includes(op)) return IDENTITEIT;
    getallen.length = 0;
  }
  return stapel[stapel.length - 1];
}

/**
 * Van de ruimte van de appearance naar de pagina (12.5.5): /Matrix, dan de
 * omhullende van de getransformeerde /BBox op /Rect.
 * @returns {number[]|null}
 */
export function appearanceNaarPagina({ rect, bbox, matrix = IDENTITEIT, inhoudCm = IDENTITEIT }) {
  if (!Array.isArray(rect) || rect.length < 4 || !Array.isArray(bbox) || bbox.length < 4) return null;
  const M = geldig(matrix) ? matrix : IDENTITEIT;
  const hoeken = [[bbox[0], bbox[1]], [bbox[2], bbox[1]], [bbox[2], bbox[3]], [bbox[0], bbox[3]]]
    .map(([x, y]) => pasToe(M, x, y));
  const xs = hoeken.map((p) => p[0]), ys = hoeken.map((p) => p[1]);
  const bx1 = Math.min(...xs), by1 = Math.min(...ys), bx2 = Math.max(...xs), by2 = Math.max(...ys);
  const rx1 = Math.min(rect[0], rect[2]), ry1 = Math.min(rect[1], rect[3]);
  const rx2 = Math.max(rect[0], rect[2]), ry2 = Math.max(rect[1], rect[3]);
  if (!(bx2 - bx1 > 0) || !(by2 - by1 > 0)) return null;
  const sx = (rx2 - rx1) / (bx2 - bx1);
  const sy = (ry2 - ry1) / (by2 - by1);
  const A = [sx, 0, 0, sy, rx1 - bx1 * sx, ry1 - by1 * sy];
  return na(na(geldig(inhoudCm) ? inhoudCm : IDENTITEIT, M), A);
}

/**
 * Hoek (graden, tegen de klok in) van een draaiing zonder scheefstand of
 * spiegeling, met vrijwel gelijke schaal; anders null.
 */
export function draaihoek(m) {
  if (!geldig(m)) return null;
  const [a, b, c, d] = m;
  const s = Math.hypot(a, b);
  if (!(s > 0)) return null;
  if (Math.abs(a - d) > 0.01 * s || Math.abs(b + c) > 0.01 * s) return null;
  return Math.atan2(b, a) * 180 / Math.PI;
}

function omhullende(lijst) {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (let i = 0; i + 1 < lijst.length; i += 2) {
    x1 = Math.min(x1, lijst[i]); x2 = Math.max(x2, lijst[i]);
    y1 = Math.min(y1, lijst[i + 1]); y2 = Math.max(y2, lijst[i + 1]);
  }
  return [x1, y1, x2, y2];
}

/** Hoe ver de punten buiten /Rect steken (de grootste overschrijding). */
export function overschot(lijst, rect) {
  const [x1, y1, x2, y2] = omhullende(lijst);
  const rx1 = Math.min(rect[0], rect[2]), ry1 = Math.min(rect[1], rect[3]);
  const rx2 = Math.max(rect[0], rect[2]), ry2 = Math.max(rect[1], rect[3]);
  return Math.max(0, rx1 - x1, ry1 - y1, x2 - rx2, y2 - ry2);
}

/** Hoeveel breedte en hoogte van /Rect afwijken van de omhullende van de punten. */
export function maatVerschil(lijst, rect) {
  const [x1, y1, x2, y2] = omhullende(lijst);
  return Math.max(Math.abs(Math.abs(rect[2] - rect[0]) - (x2 - x1)), Math.abs(Math.abs(rect[3] - rect[1]) - (y2 - y1)));
}

/**
 * Draaiing om het midden van de punten, met dat midden op het midden van
 * /Rect: de benadering als alleen /Rotate de hoek geeft.
 * @param {number} hoek  graden, tegen de klok in
 */
export function draaiingOmMidden(lijst, rect, hoek) {
  const [x1, y1, x2, y2] = omhullende(lijst);
  const r = hoek * Math.PI / 180;
  const cos = Math.cos(r), sin = Math.sin(r);
  const R = [cos, sin, -sin, cos, 0, 0];
  const gedraaid = omhullende(pasToeOpLijst(R, lijst));
  const doelX = (rect[0] + rect[2]) / 2, doelY = (rect[1] + rect[3]) / 2;
  return [cos, sin, -sin, cos,
    doelX - (gedraaid[0] + gedraaid[2]) / 2, doelY - (gedraaid[1] + gedraaid[3]) / 2];
}

/**
 * De transformatie voor de punten van een annotatie van een ander programma,
 * of null als ze blijven zoals ze zijn.
 * @param {object} p
 * @param {number[]} p.punten  alle punten, plat, in PDF-ruimte
 * @param {number[]} p.rect  /Rect
 * @param {number[]|null} [p.ap]  appearanceNaarPagina(...)
 * @param {number|null} [p.rotate]  /Rotate van de annotatie
 * @param {number} [p.lijndikte]
 * @returns {{matrix:number[], hoek:number}|null}  hoek: graden tegen de klok in (PDF)
 */
export function kiesGeometrieDraaiing({ punten, rect, ap = null, rotate = null, lijndikte = 1 }) {
  if (!Array.isArray(punten) || punten.length < 4 || !punten.every(Number.isFinite)) return null;
  if (!Array.isArray(rect) || rect.length < 4) return null;
  const tol = Math.max(1, Number.isFinite(lijndikte) ? lijndikte : 1);
  const past = (m) => overschot(pasToeOpLijst(m, punten), rect) <= tol;
  const apHoek = draaihoek(ap);
  if (apHoek !== null && Math.abs(Math.sin(apHoek * Math.PI / 180)) > 1e-3 && past(ap)) {
    return { matrix: ap, hoek: apHoek };
  }
  const r = Number(rotate);
  if (Number.isFinite(r) && r % 360 !== 0) {
    const matrix = draaiingOmMidden(punten, rect, r);
    // /Rect moet duidelijk beter bij de gedraaide punten passen dan bij de
    // punten zoals ze er staan.
    if (past(matrix) && maatVerschil(pasToeOpLijst(matrix, punten), rect) + tol < maatVerschil(punten, rect)) {
      return { matrix, hoek: r };
    }
  }
  return null;
}

/**
 * De annotatie van pdf.js en de extra gegevens van de lader met de punten
 * door `extra.geometrieTransform`: /Vertices, /InkList en /L.
 * @returns {{annot: object, extraColors: object}}
 */
export function metGeometrieTransform(annot, extraColors) {
  const m = extraColors?.geometrieTransform;
  if (!geldig(m)) return { annot, extraColors };
  const lijst = (l) => (l && typeof l.length === 'number' ? pasToeOpLijst(m, Array.from(l)) : l);
  const nieuw = { ...annot };
  if (annot.vertices) nieuw.vertices = lijst(annot.vertices);
  if (Array.isArray(annot.inkLists)) nieuw.inkLists = annot.inkLists.map(lijst);
  if (annot.lineCoordinates) nieuw.lineCoordinates = lijst(annot.lineCoordinates);
  const extra = { ...extraColors };
  if (extra.lineCoords) extra.lineCoords = lijst(extra.lineCoords);
  return { annot: nieuw, extraColors: extra };
}
