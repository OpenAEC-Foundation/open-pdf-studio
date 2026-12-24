// Een gedraaide rechthoek of ellips waar een ander programma aan was (#1439,
// #1456): welke hoek geldt, en waar in de /BBox de hartlijn van de rand ligt.
//
// De hoek. De app bewaart hem in /OPS_Rotation en schrijft voor andere
// programma's /Rotation (saver/draaiing-sleutel.js). Draait iemand de vorm
// daarna in zo'n programma, dan zet dat /Rotation en de /Matrix van de
// appearance om, maar laat het de eigen sleutel van de app staan. Zeggen die
// twee samen hetzelfde en /OPS_Rotation iets anders, dan is de vorm elders
// gedraaid en geldt de hoek die een lezer toont. In elk ander geval wint
// /OPS_Rotation, zoals altijd; /Rotation alleen telt nooit.
//
// De hartlijn. Het andere programma tekent de rand binnen de /BBox, op
// /RD + een halve lijndikte van de kant (zonder /RD een halve lijndikte). De
// lader gelooft dat alleen als de appearance de vorm ook echt daar tekent:
// een oude rechthoek van de app vult zijn /BBox tot de rand.
//
// Dat geldt ook voor een gedraaide rechthoek die daar gemaakt is (#1456).
//
// Puur: geen pdf-lib, geen DOM.

import { geldigeRd } from '../vorm-rand-inzet.js';

const HOEK_TOL = 0.05; // graden
const MAAT_TOL = 0.02; // punten: programma's ronden af op 2 tot 4 decimalen

/** Verschil tussen twee hoeken, 0 tot 180. */
const hoekVerschil = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180);

/** Draaiing van een /Matrix in graden met de klok mee; null als hij meer doet dan draaien. */
function matrixDraaiing(m) {
  if (!Array.isArray(m) || m.length !== 6 || !m.every(Number.isFinite)) return null;
  const [a, b, c, d] = m;
  if (Math.abs(a - d) > 1e-3 || Math.abs(b + c) > 1e-3 || Math.abs(Math.hypot(a, b) - 1) > 1e-3) return null;
  return -Math.atan2(b, a) * 180 / Math.PI;
}

/**
 * De hoek [0, 360) van een vorm van de app die elders gedraaid is, anders null.
 * @param {{ops?: number, rotation?: number|null, matrix?: number[]|null}} p
 *   /OPS_Rotation, /Rotation en de /Matrix van de appearance
 */
export function eldersGedraaid({ ops, rotation, matrix }) {
  if (!Number.isFinite(ops) || !Number.isFinite(rotation)) return null;
  const getekend = matrixDraaiing(matrix);
  if (getekend === null || hoekVerschil(getekend, rotation) > HOEK_TOL || hoekVerschil(rotation, ops) <= HOEK_TOL) return null;
  const r = ((rotation % 360) + 360) % 360;
  return hoekVerschil(r, 0) < 1e-3 ? 0 : r;
}

/**
 * Omhullende [x1, y1, x2, y2] van de paden in een appearance, in haar eigen
 * ruimte. Null bij iets anders dan gewone paden (een `cm`, clip, tekst, beeld).
 */
export function padOmhullende(inhoud) {
  if (typeof inhoud !== 'string') return null;
  const getallen = [];
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  const punt = (x, y) => { x1 = Math.min(x1, x); x2 = Math.max(x2, x); y1 = Math.min(y1, y); y2 = Math.max(y2, y); };
  const re = /\[[^\]]*\]|\/[^\s/<>[\]()]+|([-+]?(?:\d+\.?\d*|\.\d+))|([A-Za-z*'"]+)|[(<]/g;
  let m;
  while ((m = re.exec(inhoud))) {
    if (m[1] !== undefined) { getallen.push(Number(m[1])); continue; }
    if (m[0] === '(' || m[0] === '<') return null;
    if (m[2] === undefined) continue; // een naam of streeppatroon
    const g = getallen.splice(0);
    if (['cm', 'W', 'W*', 'Do', 'BT', 'sh', 'BI'].includes(m[2])) return null;
    if (m[2] === 're' && g.length >= 4) {
      const [x, y, w, h] = g.slice(-4);
      punt(x, y);
      punt(x + w, y + h);
    } else if (['m', 'l', 'c', 'v', 'y'].includes(m[2]) && g.length >= 2) punt(g[g.length - 2], g[g.length - 1]);
  }
  return x2 > x1 && y2 > y1 ? [x1, y1, x2, y2] : null;
}

/**
 * Afstand van de /BBox tot de hartlijn van de rand, aan elke kant gelijk; null
 * als de appearance de vorm niet op /RD + een halve lijndikte tekent.
 * @param {{bbox: number[]|null, rd?: number[], lijndikte?: number, inhoud?: string}} p
 */
export function getekendeInzet({ bbox, rd, lijndikte, inhoud }) {
  if (!Array.isArray(bbox) || bbox.length < 4 || !bbox.every(Number.isFinite)) return null;
  if (rd !== undefined && !geldigeRd(rd)) return null;
  const pad = padOmhullende(inhoud);
  if (!pad) return null;
  const half = Number.isFinite(lijndikte) && lijndikte > 0 ? lijndikte / 2 : 0;
  const verwacht = (rd ? rd[0] : 0) + half;
  const kanten = [
    pad[0] - Math.min(bbox[0], bbox[2]), pad[1] - Math.min(bbox[1], bbox[3]),
    Math.max(bbox[0], bbox[2]) - pad[2], Math.max(bbox[1], bbox[3]) - pad[3],
  ];
  if (kanten.some((k) => Math.abs(k - verwacht) > MAAT_TOL) || rd?.some((v) => Math.abs(v - rd[0]) > MAAT_TOL)) return null;
  return verwacht;
}
