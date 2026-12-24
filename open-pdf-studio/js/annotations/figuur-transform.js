// Een annotatie draaien en gelijkmatig schalen rond een punt: de ene plek die
// weet waar elk soort annotatie zijn geometrie bewaart.
//
// Gebruikt door het gezamenlijke kader om een selectie of verzameling (#1384,
// #1632), het draaien met G/RO, Vergroten en de draaiknoppen van het paneel en
// de tabbladen. Omdat elke annotatie dezelfde afbeelding krijgt, blijft een
// groep daarbij een vaste figuur.
//
// - Punten (lijnen, knopen, vrije hand, aanhaallijnen, meetpunten) gaan
//   precies door de afbeelding.
// - Een vak dat om zijn eigen midden draait (tekstvak, stempel, afbeelding,
//   rechthoek, veelhoek) verplaatst zijn midden, krijgt een nieuwe maat en
//   telt de hoek op bij `rotation`.
// - Een vak zonder draaiing (hyperlink, redactie, schaalgebied, viewport,
//   knipsel, losse tekst) kan niet scheef staan: het volgt met zijn midden.
// - Tekst schaalt mee, lijndikte niet. Een pictogram met een vaste maat
//   (notitie, bijlage, telmarkering) verplaatst alleen.
//
// Puur: geen DOM, geen state. De meettekst rekent de aanroeper na.

import { heeftVeelhoekPunten } from './veelhoek-punten.js';
import { isVreemdeTelling } from './telling.js';
import { transformCurves, hasCurves } from './curve-path.js';
import { expandArcPoints } from './arc-points.js';
import { isQuad, markeringUitQuads } from './markering-quads.js';
import { leiderAangepast, zetCalloutLeider } from './callout-draaien.js';

// Soorten waarvan het scherm en het bestand `rotation` tonen.
const DRAAIT = new Set([
  'image', 'stamp', 'signature', 'comment', 'box', 'mask', 'circle', 'highlight',
  'polygon', 'cloud', 'textbox', 'callout', 'parametricSymbol', 'scaleBar', 'scheduleTable',
]);
const VASTE_MAAT = new Set(['comment', 'fileAttachment', 'count']);

const PUNTPAREN = [
  ['startX', 'startY'], ['endX', 'endY'], ['leaderStartX', 'leaderStartY'], ['leaderEndX', 'leaderEndY'],
  ['labelX', 'labelY'], ['cx', 'cy'], ['centerX', 'centerY'],
  ['arrowX', 'arrowY'], ['kneeX', 'kneeY'], ['armOriginX', 'armOriginY'],
];
const PUNTOBJECTEN = ['at', 'vertex', 'point1', 'point2'];
const PUNTLIJSTEN = ['points', 'path', 'controlPoints', 'vertices'];
// Verschuivingen ten opzichte van een punt: draaien en schalen, niet verplaatsen.
const VECTORPAREN = [['textOffsetX', 'textOffsetY'], ['tagOffsetX', 'tagOffsetY']];

const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const isPunt = (p) => !!p && fin(p.x) && fin(p.y);

/** Toont dit soort annotatie een eigen draaiing? */
export function draaitZelf(ann) {
  return DRAAIT.has(ann?.type) && !isVreemdeTelling(ann);
}

/**
 * Draai `ann` over `hoek` graden (met de klok mee op het scherm) en schaal hem
 * met `factor`, allebei rond (cx, cy). Muteert `ann`; objecten en lijsten
 * daarin worden vervangen, niet gewijzigd, zodat een ondiepe kopie van vooraf
 * heel blijft. Een vergrendelde annotatie blijft ongemoeid.
 * @returns {boolean} of er iets veranderd is
 */
export function transformeerFiguur(ann, { cx, cy, factor = 1, hoek = 0 }) {
  if (!ann || ann.locked || ![cx, cy, factor, hoek].every(fin) || factor <= 0) return false;
  const rad = hoek * Math.PI / 180;
  // Kwartslagen exact: een rechte lijn blijft recht.
  const kwart = hoek % 90 === 0 ? ((hoek / 90) % 4 + 4) % 4 : -1;
  const c = kwart < 0 ? Math.cos(rad) : [1, 0, -1, 0][kwart];
  const s = kwart < 0 ? Math.sin(rad) : [0, 1, 0, -1][kwart];
  const vec = (x, y) => ({ x: factor * (x * c - y * s), y: factor * (x * s + y * c) });
  const punt = (x, y) => { const v = vec(x - cx, y - cy); return { x: cx + v.x, y: cy + v.y }; };
  const beeld = (p) => (isPunt(p) ? { ...p, ...punt(p.x, p.y) } : p);
  let gedaan = false;

  // Vooraf: is de knik van deze aanhaallijn door de gebruiker geplaatst?
  const eigenKnik = ann.type === 'callout' ? leiderAangepast(ann) : null;
  const maat = VASTE_MAAT.has(ann.type) ? 1 : factor;

  // Een veelhoek bewaart zijn punten ongedraaid in zijn vak: die schuiven en
  // schalen met het vak mee, de hoek zit in `rotation`.
  const inVak = heeftVeelhoekPunten(ann) && !isVreemdeTelling(ann) && fin(ann.width) && fin(ann.height);

  // Het vak, met zijn maat in width/height of (extensies) w/h.
  const [b, h] = fin(ann.w) && fin(ann.h) && !fin(ann.width) ? ['w', 'h'] : ['width', 'height'];
  if (fin(ann.x) && fin(ann.y)) {
    const heeftMaat = fin(ann[b]) && fin(ann[h]);
    // Een tekstvak zonder eigen maat tekent als 150 x 50.
    const tekstvak = ann.type === 'callout' || ann.type === 'textbox';
    const bw = heeftMaat ? ann[b] : tekstvak ? 150 : 0;
    const bh = heeftMaat ? ann[h] : tekstvak ? 50 : 0;
    const oud = { x: ann.x, y: ann.y };
    const m = punt(ann.x + bw / 2, ann.y + bh / 2);
    ann.x = m.x - bw * maat / 2;
    ann.y = m.y - bh * maat / 2;
    if (bw || bh) { ann[b] = bw * maat; ann[h] = bh * maat; }
    if (inVak) {
      ann.points = ann.points.map((p) => ({ ...p, x: ann.x + (p.x - oud.x) * factor, y: ann.y + (p.y - oud.y) * factor }));
      if (hasCurves(ann.curves)) ann.curves = transformCurves(ann.curves, factor, 0, 0, factor);
    }
    gedaan = true;
  }
  if (hoek && draaitZelf(ann)) ann.rotation = ((((ann.rotation || 0) + hoek) % 360) + 360) % 360;
  // Het raster van een plafondsysteem ligt onder een eigen hoek in zijn contour.
  if (hoek && ann.type === 'systeemraster') ann.rasterHoek = ((((Number(ann.rasterHoek) || 0) + hoek) % 360) + 360) % 360;

  for (const [kx, ky] of PUNTPAREN) {
    if (!fin(ann[kx]) || !fin(ann[ky])) continue;
    const p = punt(ann[kx], ann[ky]);
    ann[kx] = p.x; ann[ky] = p.y;
    gedaan = true;
  }
  for (const [kx, ky] of VECTORPAREN) {
    if (!fin(ann[kx]) && !fin(ann[ky])) continue;
    const v = vec(ann[kx] || 0, ann[ky] || 0);
    ann[kx] = v.x; ann[ky] = v.y;
  }
  for (const k of PUNTOBJECTEN) {
    if (isPunt(ann[k])) { ann[k] = beeld(ann[k]); gedaan = true; }
  }
  for (const k of PUNTLIJSTEN) {
    if (!Array.isArray(ann[k]) || (k === 'points' && inVak)) continue;
    // Overige puntvelden blijven staan: een doorbuiging (bulge) is relatief
    // tot haar koorde en klopt dus nog, net als de pendruk.
    ann[k] = ann[k].map(beeld);
    gedaan = true;
  }
  if (!inVak && Array.isArray(ann.points) && hasCurves(ann.curves)) {
    ann.curves = transformCurves(ann.curves, factor * c, factor * s, -factor * s, factor * c);
  }
  if (Array.isArray(ann.holes)) ann.holes = ann.holes.map((ring) => (Array.isArray(ring) ? ring.map(beeld) : ring));
  // Vormen die op hun punten liggen: het bewaarde vak is de omhullende daarvan.
  const eigen = ann.points || ann.path;
  if (!inVak && Array.isArray(eigen) && eigen.length && eigen.every(isPunt) && fin(ann.width) && fin(ann.height)) {
    Object.assign(ann, omhullende(ann.points ? expandArcPoints(eigen) : eigen));
  }
  // Een maat naast een zijde houdt haar plek ten opzichte van die zijde.
  if (ann.measureEdgeLabelOffsets && typeof ann.measureEdgeLabelOffsets === 'object') {
    ann.measureEdgeLabelOffsets = Object.fromEntries(Object.entries(ann.measureEdgeLabelOffsets)
      .map(([i, v]) => [i, isPunt(v) ? { ...v, ...vec(v.x, v.y) } : v]));
  }

  // Boog en cirkel om een middelpunt.
  if (fin(ann.radius)) ann.radius *= factor;
  if (hoek && fin(ann.startAngle) && fin(ann.endAngle)) {
    const rond = 2 * Math.PI;
    const begin = (((ann.startAngle + rad) % rond) + rond) % rond;
    ann.endAngle = begin + (ann.endAngle - ann.startAngle);
    ann.startAngle = begin;
  }
  if (fin(ann.arcRadius)) ann.arcRadius *= factor;

  // Tekstmarkeringen: scheve vakken als vierhoek, rechte vakken op hun midden.
  if (Array.isArray(ann.quads) && ann.quads.length > 0 && ann.quads.every(isQuad)) {
    Object.assign(ann, markeringUitQuads(ann.quads.map((q) => q.map(beeld))));
  } else {
    if (Array.isArray(ann.rects)) {
      ann.rects = ann.rects.map((r) => {
        const m = punt(r.x + (r.width || 0) / 2, r.y + (r.height || 0) / 2);
        const w = (r.width || 0) * factor, hh = (r.height || 0) * factor;
        return { ...r, x: m.x - w / 2, y: m.y - hh / 2, width: w, height: hh };
      });
    }
    if (Array.isArray(ann.quadPoints)) {
      ann.quadPoints = ann.quadPoints.map((q) => {
        if (!Array.isArray(q)) return q;
        const uit = q.slice();
        for (let i = 0; i + 1 < q.length; i += 2) { const p = punt(q[i], q[i + 1]); uit[i] = p.x; uit[i + 1] = p.y; }
        return uit;
      });
    }
  }

  // Aanhaallijnen van een tekstvak.
  if (Array.isArray(ann.leaders)) {
    ann.leaders = ann.leaders.map((l) => {
      const uit = { ...l };
      for (const [kx, ky] of [['tipX', 'tipY'], ['kneeX', 'kneeY']]) {
        if (!fin(l[kx]) || !fin(l[ky])) continue;
        const p = punt(l[kx], l[ky]);
        uit[kx] = p.x; uit[ky] = p.y;
      }
      return uit;
    });
  }
  // De automatische aanhaallijn van een aanhaalvak heeft een arm van vaste
  // lengte en wordt opnieuw bepaald; een zelf geplaatste knik is al mee.
  if (ann.type === 'callout' && !eigenKnik && !ann.leaders?.length) zetCalloutLeider(ann);

  if (gedaan && factor !== 1 && maat !== 1) {
    if (fin(ann.fontSize)) ann.fontSize *= factor;
    if (fin(ann.measureEdgeFontSize)) ann.measureEdgeFontSize *= factor;
  }
  return gedaan;
}

/**
 * Zet `ann` terug op een momentopname, voor een bewerking die elke stap
 * opnieuw vanuit het origineel rekent. Een veld dat pas door de bewerking
 * ontstond (de draaiing van een nog rechte vorm) gaat er weer af; anders
 * stapelt de hoek zich bij elke muisbeweging op. Interne velden (_...) blijven.
 * @param {object} origineel  een eigen kopie: de velden worden overgenomen
 */
export function zetTerug(ann, origineel) {
  for (const k of Object.keys(ann)) {
    if (!k.startsWith('_') && !Object.prototype.hasOwnProperty.call(origineel, k)) delete ann[k];
  }
  return Object.assign(ann, origineel);
}

function omhullende(punten) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of punten) {
    x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
    y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}
