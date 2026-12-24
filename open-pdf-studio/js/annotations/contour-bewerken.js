// Bewerkingen op de omtrek van een vorm met hoekpunten: een rechte zijde
// evenwijdig verschuiven (#1380), meer hoekpunten tegelijk verplaatsen (#1381)
// en een vlak schalen met een kader eromheen (#1383).
//
// Alle bewerkingen rekenen op de omtrek zoals die op de PAGINA ligt: ringen
// van punten, de buitenrand eerst en daarna de gaten. Hoe een vorm zijn punten
// bewaart (een veelhoek ongedraaid in zijn vak, een vlak rechtstreeks), staat
// alleen in contourVan() en contourNaarModel().
//
// Puur: geen DOM, geen state. De maten van een meetvorm rekent de aanroeper na.

import { isBewerkbareVeelhoek, veelhoekPuntenOpScherm, veelhoekKrommenOpScherm, zetVeelhoekOpScherm } from './veelhoek-punten.js';
import { padOpScherm, padNaarModel } from './curve-shape.js';
import { transformCurves } from './curve-path.js';
import { arcControlPoint, expandArcPoints } from './arc-points.js';
import { zijdeTekstGrootte } from './vlak-zijden.js';
import { schaalRechthoekMetGreep, veiligeVerhouding } from './minimummaat.js';

/** Voorvoegsels van de grepen: edge_move_<ring>_<zijde> en vak_<tl..r>. */
export const ZIJDE_VERPLAATS_VOORVOEGSEL = 'edge_move_';
export const VAK_VOORVOEGSEL = 'vak_';
// Zo ver (schermpixels) staan de schaalgrepen buiten de vorm, vrij van de hoekpunten.
const VAK_AFSTAND_PX = 12;

const VLAKKEN = new Set(['filledArea', 'measureArea']);
const ZIJDE_TYPES = new Set(['polyline', 'polygon', 'filledArea', 'measureArea']);
const PUNT_TYPES = new Set([...ZIJDE_TYPES, 'cloudPolyline', 'measurePerimeter', 'splineArrow', 'systeemraster']);
const KNOOP = /^polyline_node_(?:hole_(\d+)_)?(\d+)$/;

/**
 * De omtrek op de pagina: [{ punten, krommen, gesloten }], de buitenrand
 * eerst. De punten houden hun boogvelden (arc, bulge). Null voor een vorm
 * zonder hoekpunten.
 */
export function contourVan(ann) {
  if (!ann || !PUNT_TYPES.has(ann.type)) return null;
  if (ann.type === 'polygon' && !isBewerkbareVeelhoek(ann)) return null;
  if (ann.type === 'polygon' || ann.type === 'polyline') {
    const pad = padOpScherm(ann);
    return pad && [{ punten: pad.points, krommen: pad.curves || null, gesloten: pad.closed }];
  }
  if (!Array.isArray(ann.points) || ann.points.length < 2) return null;
  const vlak = VLAKKEN.has(ann.type);
  const ringen = [{ punten: ann.points, krommen: null, gesloten: vlak || ann.type === 'systeemraster' || ann.closed === true }];
  if (vlak) for (const gat of ann.holes || []) ringen.push({ punten: gat || [], krommen: null, gesloten: true });
  return ringen;
}

/** De modelvelden bij een omtrek op de pagina; het omhullende vak loopt mee. */
export function contourNaarModel(ann, ringen) {
  const [buiten, ...gaten] = ringen;
  if (ann.type === 'polygon') return zetVeelhoekOpScherm(ann, buiten.punten, buiten.krommen || undefined);
  const uit = ann.type === 'polyline'
    ? padNaarModel(ann, buiten.punten, buiten.krommen || undefined)
    : { points: buiten.punten.map((p) => ({ ...p })) };
  if (VLAKKEN.has(ann.type) && Array.isArray(ann.holes)) uit.holes = gaten.map((r) => r.punten.map((p) => ({ ...p })));
  return Object.assign(uit, vakVan(buiten.punten));
}

// Het omhullende vak, met de uitstulping van de bogen.
function vakVan(punten) {
  const pts = punten.some((p) => p.arc === true) ? expandArcPoints(punten) : punten;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
    y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

// ── Hoekpunten ──────────────────────────────────────────────────────────────

/** De plek { ring, i } van een hoekpuntgreep, of null. */
export function hoekpuntVanGreep(greep) {
  const m = typeof greep === 'string' ? greep.match(KNOOP) : null;
  return m ? { ring: m[1] === undefined ? 0 : Number(m[1]) + 1, i: Number(m[2]) } : null;
}

/** De greepnaam van hoekpunt `i` van ring `ring`. */
export function greepVanHoekpunt(ring, i) {
  return ring === 0 ? `polyline_node_${i}` : `polyline_node_hole_${ring - 1}_${i}`;
}

/** Het hoekpunt van deze greep op de pagina, of null. */
export function hoekpuntOpPagina(ann, greep) {
  const h = hoekpuntVanGreep(greep);
  const p = h && contourVan(ann)?.[h.ring]?.punten[h.i];
  return p ? { x: p.x, y: p.y } : null;
}

/** De grepen van alle hoekpunten. */
export function alleHoekpunten(ann) {
  return (contourVan(ann) || []).flatMap((r, ring) => r.punten.map((_, i) => greepVanHoekpunt(ring, i)));
}

/** De grepen van de hoekpunten in een rechthoek op de pagina. */
export function hoekpuntenInKader(ann, kader) {
  return (contourVan(ann) || []).flatMap((r, ring) => r.punten.map((p, i) => (
    p.x >= kader.x && p.x <= kader.x + kader.width && p.y >= kader.y && p.y <= kader.y + kader.height
      ? greepVanHoekpunt(ring, i) : null))).filter(Boolean);
}

/** De modelvelden na het verschuiven van deze hoekpunten over (dx, dy), of null. */
export function verplaatsHoekpunten(ann, grepen, dx, dy) {
  const ringen = contourVan(ann);
  if (!ringen) return null;
  const mee = new Set(grepen);
  return contourNaarModel(ann, ringen.map((r, ring) => ({
    ...r,
    punten: r.punten.map((p, i) => (mee.has(greepVanHoekpunt(ring, i)) ? { ...p, x: p.x + dx, y: p.y + dy } : { ...p })),
  })));
}

// ── Een zijde evenwijdig verschuiven ────────────────────────────────────────

const isRecht = (r, i) => !r.krommen?.[i] && !r.punten[(i + 1) % r.punten.length]?.arc;
const aantalZijden = (r) => (r.punten.length < 2 ? 0 : r.gesloten ? r.punten.length : r.punten.length - 1);

/** De zijde { ring, i } van een greep edge_move_<ring>_<i>, of null. */
export function zijdeVanGreep(greep) {
  const m = typeof greep === 'string' ? greep.match(/^edge_move_(\d+)_(\d+)$/) : null;
  return m ? { ring: Number(m[1]), i: Number(m[2]) } : null;
}

/**
 * De greep van de rechte zijde binnen `tol` van het punt op de pagina, of
 * null. Een gebogen zijde doet niet mee.
 */
export function zijdeGreepBij(ann, x, y, tol) {
  if (!ZIJDE_TYPES.has(ann?.type)) return null;
  let beste = null, besteD = tol;
  (contourVan(ann) || []).forEach((r, ring) => {
    for (let i = 0; i < aantalZijden(r); i++) {
      const a = r.punten[i], b = r.punten[(i + 1) % r.punten.length];
      const lx = b.x - a.x, ly = b.y - a.y;
      const l2 = lx * lx + ly * ly;
      if (!(l2 > 0)) continue;
      const t = Math.max(0, Math.min(1, ((x - a.x) * lx + (y - a.y) * ly) / l2));
      const d = Math.hypot(a.x + t * lx - x, a.y + t * ly - y);
      if (d <= besteD) { besteD = d; beste = isRecht(r, i) ? `${ZIJDE_VERPLAATS_VOORVOEGSEL}${ring}_${i}` : null; }
    }
  });
  return beste;
}

/** Het midden en de normaal van een zijde op de pagina, of null. */
export function zijdeMidden(ann, greep) {
  const z = zijdeVanGreep(greep);
  const r = z && contourVan(ann)?.[z.ring];
  if (!r || !(z.i < aantalZijden(r))) return null;
  const a = r.punten[z.i], b = r.punten[(z.i + 1) % r.punten.length];
  const l = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(l > 0)) return null;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, nx: -(b.y - a.y) / l, ny: (b.x - a.x) / l };
}

// Kleinste lengte (punten) die de verschoven zijde en haar buren houden.
const MIN_ZIJDE = 0.01;
// Onder deze hoek (sinus) loopt een buur vrijwel evenwijdig aan de zijde: hun
// snijpunt ligt dan ver weg, en het hoekpunt schuift gewoon mee opzij.
const EVENWIJDIG = 0.035;

/**
 * De modelvelden na het evenwijdig verschuiven van een zijde. Alleen het deel
 * van (dx, dy) loodrecht op de zijde telt. De buurzijden houden hun richting:
 * de hoekpunten schuiven over de lijn van hun buur, zodat een rechte hoek
 * recht blijft. De zijde stopt voordat zij of een buur verdwijnt.
 */
export function verschuifZijde(ann, greep, dx, dy) {
  const z = zijdeVanGreep(greep);
  const ringen = z && contourVan(ann);
  const r = ringen?.[z.ring];
  if (!r || !(z.i < aantalZijden(r)) || !isRecht(r, z.i)) return null;
  const n = r.punten.length, j = (z.i + 1) % n;
  const a = r.punten[z.i], b = r.punten[j];
  const l = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(l > 0)) return null;
  const ux = (b.x - a.x) / l, uy = (b.y - a.y) / l;
  const nx = -uy, ny = ux;
  let d = dx * nx + dy * ny;

  // Per eenheid d: de verplaatsing van een hoekpunt over de lijn van de buur
  // die er vanaf `ver` naartoe loopt. `snel` is de lengteverandering daarvan.
  const langs = (p, ver, recht) => {
    const vl = ver ? Math.hypot(p.x - ver.x, p.y - ver.y) : 0;
    if (!recht || !(vl > 0)) return { x: nx, y: ny, snel: 0, lengte: Infinity };
    const vx = (p.x - ver.x) / vl, vy = (p.y - ver.y) / vl;
    const c = vx * nx + vy * ny;
    if (Math.abs(c) < EVENWIJDIG) return { x: nx, y: ny, snel: 0, lengte: Infinity };
    return { x: vx / c, y: vy / c, snel: 1 / c, lengte: vl };
  };
  const heeftVorige = r.gesloten || z.i > 0, heeftVolgende = r.gesloten || j < n - 1;
  const vi = (z.i - 1 + n) % n;
  const la = langs(a, heeftVorige ? r.punten[vi] : null, heeftVorige && isRecht(r, vi));
  const lb = langs(b, heeftVolgende ? r.punten[(j + 1) % n] : null, heeftVolgende && isRecht(r, j));
  // Een driehoek: beide buren delen het verre hoekpunt, dat blijft liggen.
  const grens = (lengte, snel) => {
    if (!Number.isFinite(lengte) || Math.abs(snel) < 1e-9) return;
    const uiterste = (Math.min(MIN_ZIJDE, lengte) - lengte) / snel;
    d = snel > 0 ? Math.max(d, uiterste) : Math.min(d, uiterste);
  };
  grens(la.lengte, la.snel);
  grens(lb.lengte, lb.snel);
  grens(l, (lb.x - la.x) * ux + (lb.y - la.y) * uy);

  const punten = r.punten.map((p) => ({ ...p }));
  punten[z.i] = { ...punten[z.i], x: a.x + la.x * d, y: a.y + la.y * d };
  punten[j] = { ...punten[j], x: b.x + lb.x * d, y: b.y + lb.y * d };
  return contourNaarModel(ann, ringen.map((q, k) => (k === z.ring ? { ...q, punten } : q)));
}

// ── Schalen met een kader ───────────────────────────────────────────────────

/**
 * Het kader waarmee een vlak te schalen is: { x, y, width, height, rotation }
 * met de draaiing om het midden (alleen een veelhoek heeft er een). Null voor
 * een vorm zonder schaalkader.
 */
export function schaalVak(ann) {
  if (isBewerkbareVeelhoek(ann)) {
    return { x: ann.x, y: ann.y, width: ann.width, height: ann.height, rotation: Number(ann.rotation) || 0 };
  }
  if (!VLAKKEN.has(ann?.type) || !Array.isArray(ann.points) || ann.points.length < 3) return null;
  return { ...vakVan(ann.points), rotation: 0 };
}

/**
 * De afstand (punten) van het schaalkader tot de vorm bij deze zoom. Staan de
 * zijdematen erbij, dan komt het kader daar nog buiten: die maten hebben op
 * dezelfde plek hun sleepgreep. Bij een oneindige zoom op de vorm zelf.
 */
export function vakAfstand(ann, scale) {
  if (!Number.isFinite(scale)) return 0;
  const maten = ann.type === 'measureArea' && ann.measureShowEdgeLengths === true;
  return VAK_AFSTAND_PX / scale + (maten ? zijdeTekstGrootte(ann) * 1.6 : 0);
}

/** De acht grepen van het schaalkader, ongedraaid, `afstand` buiten het vak. */
export function vakGrepen(ann, afstand = 0) {
  const v = schaalVak(ann);
  if (!v || !(v.width > 0) || !(v.height > 0)) return [];
  const x = { l: v.x - afstand, m: v.x + v.width / 2, r: v.x + v.width + afstand };
  const y = { t: v.y - afstand, m: v.y + v.height / 2, b: v.y + v.height + afstand };
  return [['tl', x.l, y.t], ['tr', x.r, y.t], ['bl', x.l, y.b], ['br', x.r, y.b],
    ['t', x.m, y.t], ['b', x.m, y.b], ['l', x.l, y.m], ['r', x.r, y.m]]
    .map(([k, px, py]) => ({ type: VAK_VOORVOEGSEL + k, x: px, y: py }));
}

/** De kale naam (tl, r, ...) van een greep van het schaalkader, of null. */
export function vakGreep(greep) {
  return typeof greep === 'string' && greep.startsWith(VAK_VOORVOEGSEL) ? greep.slice(VAK_VOORVOEGSEL.length) : null;
}

/**
 * De modelvelden na het slepen aan een greep van het schaalkader. `stand` is
 * { vasteVerhouding, vanuitMidden } (hoekGreepStand in transforms.js).
 */
export function schaalMetVak(ann, greep, dx, dy, stand = {}) {
  const v = schaalVak(ann);
  const g = vakGreep(greep);
  if (!v || !g || !(v.width > 0) || !(v.height > 0)) return null;
  const nieuw = schaalRechthoekMetGreep(v, g, dx, dy, {
    ...stand, rotatie: v.rotation, verhouding: veiligeVerhouding(v.width, v.height),
  });
  if (ann.type === 'polygon') {
    // De punten rekken mee met het vak; leg ze meteen op hun nieuwe plek vast.
    const gerekt = { ...ann, x: nieuw.x, y: nieuw.y, width: nieuw.width, height: nieuw.height };
    return zetVeelhoekOpScherm(gerekt, veelhoekPuntenOpScherm(gerekt), veelhoekKrommenOpScherm(gerekt));
  }
  const sx = nieuw.width / v.width, sy = nieuw.height / v.height;
  const beeld = (p) => ({ x: nieuw.x + (p.x - v.x) * sx, y: nieuw.y + (p.y - v.y) * sy });
  const uit = contourNaarModel(ann, contourVan(ann).map((r) => ({
    ...r,
    punten: beeldPuntenAf(r.punten, beeld),
    krommen: r.krommen ? transformCurves(r.krommen, sx, 0, 0, sy) : null,
  })));
  if (Number.isFinite(ann.labelX) && Number.isFinite(ann.labelY)) {
    const p = beeld({ x: ann.labelX, y: ann.labelY });
    uit.labelX = p.x; uit.labelY = p.y;
  }
  return uit;
}

/**
 * Een puntenlijst met bogen door een affiene afbeelding halen. Een boog is
 * bewaard als doorbuiging loodrecht op zijn koorde; bij ongelijk schalen komt
 * het stuurpunt er scheef naast te liggen en telt het loodrechte deel.
 */
export function beeldPuntenAf(punten, beeld) {
  const n = punten.length;
  const nieuw = punten.map((p) => ({ ...p, ...beeld(p) }));
  punten.forEach((p, i) => {
    if (!p.arc || n < 2) return;
    const c = beeld(arcControlPoint(punten[(i - 1 + n) % n], p));
    const a = nieuw[(i - 1 + n) % n], b = nieuw[i];
    const kx = b.x - a.x, ky = b.y - a.y;
    const k2 = kx * kx + ky * ky;
    if (!(k2 > 0)) return;
    nieuw[i].bulge = ((c.x - (a.x + b.x) / 2) * -ky + (c.y - (a.y + b.y) / 2) * kx) / k2;
  });
  return nieuw;
}
