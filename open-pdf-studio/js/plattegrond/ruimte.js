// Ruimten die zichzelf herkennen: uit de wanden van een blad volgen de
// omsloten ruimten, hun netto-oppervlakte en de plek voor het label.
//
// Het uitgangspunt van #450: een ruimte bewaart geen vaste contour maar een
// ZAADPUNT. Bij elke herberekening worden de wanden opnieuw gelezen en de
// omsluiting opnieuw bepaald. Verschuift een wand, dan verandert de
// oppervlakte mee — dat is precies de meerwaarde.
//
// Werkwijze (puur, zonder app-state):
//   1. Gaten die door een sparing zijn ontstaan overbruggen: twee in elkaars
//      verlengde liggende wandstukken met een gat ertussen horen bij de
//      omsluiting; een deuropening is geen onderbreking van de ruimte.
//   2. De wandbanden samenvoegen (ruimte-contour.js): elk gat in die vereniging
//      is een ruimte, precies wat op het blad gesloten is. Een eiland erin gaat
//      van de oppervlakte af (#1610).
//   3. Sluit niets om het klikpunt, dan zoekt zoekGaten waar het open is.
//
// Alle coördinaten in paginapunten; `pxPerMm` rekent om naar werkelijke maat.

import { rekenOm } from '../quantities/eenheid-omrekening.js';
import { omtrekLussen, wandBand, naarBand, metKader } from './ruimte-contour.js';

const EPS = 1e-9;

/** Shoelace-som van een gesloten ring (paginacoördinaten, y omlaag). */
export function shoelace(poly) {
  let som = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    som += a.x * b.y - b.x * a.y;
  }
  return som;
}

/** Oppervlakte van een ring in paginapunten². */
export function vlak(poly) {
  return Math.abs(shoelace(poly)) / 2;
}

/** Omtrek van een ring in paginapunten. */
export function omtrek(poly) {
  let som = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    som += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return som;
}

/** Ligt p binnen de ring? (even-oddregel, rand telt als binnen.) */
export function puntInPolygoon(p, poly) {
  let binnen = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (Math.abs((b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y)) < 1e-7
      && Math.min(a.x, b.x) - 1e-7 <= p.x && p.x <= Math.max(a.x, b.x) + 1e-7
      && Math.min(a.y, b.y) - 1e-7 <= p.y && p.y <= Math.max(a.y, b.y) + 1e-7) {
      return true;                                   // op de rand
    }
    if ((a.y > p.y) !== (b.y > p.y)
      && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      binnen = !binnen;
    }
  }
  return binnen;
}

/**
 * Plek voor het ruimtelabel: het zwaartepunt, en als dat buiten de ruimte
 * valt (L-vormige ruimte, vide) het midden van de langste horizontale koorde
 * op de hoogte van dat zwaartepunt. Zo staat het label altijd ín de ruimte.
 */
export function labelPunt(poly) {
  if (!poly || poly.length < 3) return null;
  const opp = shoelace(poly);
  let cx = 0, cy = 0;
  if (Math.abs(opp) > EPS) {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const k = a.x * b.y - b.x * a.y;
      cx += (a.x + b.x) * k;
      cy += (a.y + b.y) * k;
    }
    cx /= 3 * opp;
    cy /= 3 * opp;
  } else {
    for (const p of poly) { cx += p.x; cy += p.y; }
    cx /= poly.length; cy /= poly.length;
  }
  const zwaartepunt = { x: cx, y: cy };
  if (puntInPolygoon(zwaartepunt, poly)) return zwaartepunt;

  // Snijpunten van de horizontale lijn y = cy met de ring, op x gesorteerd;
  // de langste binnenkoorde levert het midden.
  const xs = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    if ((a.y > cy) === (b.y > cy)) continue;
    xs.push(a.x + ((cy - a.y) * (b.x - a.x)) / (b.y - a.y));
  }
  xs.sort((p, q) => p - q);
  let beste = null;
  for (let i = 0; i + 1 < xs.length; i += 2) {
    const breedte = xs[i + 1] - xs[i];
    if (breedte > EPS && (!beste || breedte > beste.breedte)) {
      beste = { breedte, x: (xs[i] + xs[i + 1]) / 2 };
    }
  }
  return beste ? { x: beste.x, y: cy } : zwaartepunt;
}

// ── graaf ────────────────────────────────────────────────────────────────

function halveDikte(wand) {
  const d = Number(wand?.dikteMm);
  return (d > 0 ? d : 100) / 2;
}

function eenheid(dx, dy) {
  const len = Math.hypot(dx, dy);
  if (len < EPS) return null;
  return { x: dx / len, y: dy / len, len };
}

/**
 * Raakt de wand `w` het INWENDIGE van het gat vanaf `p` langs `gat` (eenheid
 * met lengte)? Drie gevallen blokkeren een brug (#552):
 *   - een wandstuk dat in het verlengde ligt en het gat (deels) vult: daar
 *     is massieve wand, geen opening;
 *   - een wand die midden in het gat eindigt (een T-aansluiting in de
 *     opening);
 *   - een wand die het gat dwars doorkruist.
 * Wanden die alleen een eindpunt van het gat raken (de dagkanten, een
 * binnenwand die precies naast de deur aansluit) blokkeren niet.
 */
function blokkeertGat(w, p, gat, tol) {
  const lokaal = (x, y) => {
    const rx = x - p.x, ry = y - p.y;
    return { t: rx * gat.x + ry * gat.y, d: rx * -gat.y + ry * gat.x };
  };
  const a = lokaal(w.startX, w.startY);
  const b = lokaal(w.endX, w.endY);
  const binnen = (t) => t > tol && t < gat.len - tol;
  const opLijn = (q) => Math.abs(q.d) <= tol;
  if (opLijn(a) && opLijn(b)) {
    // In het verlengde: overlapt het wandstuk het open deel van het gat?
    const lo = Math.min(a.t, b.t), hi = Math.max(a.t, b.t);
    return hi > tol && lo < gat.len - tol;
  }
  if ((opLijn(a) && binnen(a.t)) || (opLijn(b) && binnen(b.t))) return true;
  // Kruist de wand de gatlijn binnen het open deel?
  if ((a.d > tol && b.d < -tol) || (a.d < -tol && b.d > tol)) {
    return binnen(a.t + ((b.t - a.t) * a.d) / (a.d - b.d));
  }
  return false;
}

/**
 * Gaten overbruggen die door een sparing zijn ontstaan: twee wandstukken die
 * in elkaars verlengde liggen (richting binnen `hoekTol` radialen) met een
 * vrij uiteinde tegenover elkaar en een gat van hooguit `maxGatPt`. Het gat
 * krijgt een virtuele ribbe met de dikte van de wand ernaast.
 *
 * Een brug ligt alleen in een ECHTE opening: geen ander wandstuk mag het gat
 * vullen, erin eindigen of het doorkruisen (#552). Zonder die eis koppelde de
 * zoeker ook uiteinden over een kort tussenliggend wandstuk of een
 * T-aansluiting heen, en die overlappende ribben braken de vlakdoorloop.
 *
 * `maxGatPt` is een MAAT OP HET BLAD en hangt dus van de schaal af;
 * `ruimtenUitWanden` rekent hem uit `maxGatMm` (standaard 3000 mm — breder
 * dan dat is geen sparing meer maar een echt gat in de contour).
 */
export function overbrugSparingen(wanden, opties = {}) {
  const maxGat = opties.maxGatPt ?? Infinity;
  const tol = opties.tolerantie ?? 1.5;
  const minGat = Math.max(opties.minGatPt ?? 0, 0);
  const hoekTol = opties.hoekTol ?? 0.05;
  const uiteinden = [];
  const geldig = [];
  for (const w of wanden) {
    const u = eenheid(w.endX - w.startX, w.endY - w.startY);
    if (!u) continue;
    geldig.push(w);
    uiteinden.push({ wand: w, u, punt: { x: w.startX, y: w.startY }, naarBuiten: { x: -u.x, y: -u.y } });
    uiteinden.push({ wand: w, u, punt: { x: w.endX, y: w.endY }, naarBuiten: { x: u.x, y: u.y } });
  }
  const bruggen = [];
  for (let i = 0; i < uiteinden.length; i++) {
    for (let j = i + 1; j < uiteinden.length; j++) {
      const a = uiteinden[i], b = uiteinden[j];
      if (a.wand === b.wand || a.wand.id === b.wand.id) continue;
      const gat = eenheid(b.punt.x - a.punt.x, b.punt.y - a.punt.y);
      if (!gat || gat.len <= Math.max(tol, minGat) || gat.len > maxGat) continue;
      // Beide uiteinden moeten NAAR het gat toe wijzen en de wanden moeten
      // in elkaars verlengde liggen.
      if (a.naarBuiten.x * gat.x + a.naarBuiten.y * gat.y < 1 - hoekTol) continue;
      if (b.naarBuiten.x * -gat.x + b.naarBuiten.y * -gat.y < 1 - hoekTol) continue;
      if (geldig.some((w) => w !== a.wand && w !== b.wand
        && blokkeertGat(w, a.punt, gat, tol))) continue;
      bruggen.push({
        id: `brug:${a.wand.id}:${b.wand.id}`,
        startX: a.punt.x, startY: a.punt.y, endX: b.punt.x, endY: b.punt.y,
        dikteMm: Math.max(Number(a.wand.dikteMm) || 0, Number(b.wand.dikteMm) || 0) || 100,
        brug: true,
      });
    }
  }
  return bruggen;
}

/**
 * T-aansluitingen opknippen. Een binnenwand die halverwege tegen een gevel
 * eindigt maakt daar geen knoop: de gevel loopt gewoon door. Zonder deze stap
 * ziet de vlakzoeker twee kamers als één. Elke ribbe wordt daarom gesplitst
 * op de eindpunten van andere ribben die op haar hartlijn liggen. De
 * deelribben houden de id en de dikte van hun wand.
 */
export function splitsOpAansluitingen(ribben, tol = 1.5) {
  const punten = [];
  for (const r of ribben) {
    punten.push({ x: r.startX, y: r.startY }, { x: r.endX, y: r.endY });
  }
  const uit = [];
  for (const r of ribben) {
    const u = eenheid(r.endX - r.startX, r.endY - r.startY);
    if (!u) continue;
    const langs = [];
    for (const p of punten) {
      const rx = p.x - r.startX, ry = p.y - r.startY;
      const t = rx * u.x + ry * u.y;
      if (Math.abs(rx * -u.y + ry * u.x) > tol) continue;
      if (t <= tol || t >= u.len - tol) continue;
      langs.push(t);
    }
    if (!langs.length) { uit.push(r); continue; }
    langs.sort((a, b) => a - b);
    const grenzen = [0];
    for (const t of langs) if (t - grenzen[grenzen.length - 1] > tol) grenzen.push(t);
    grenzen.push(u.len);
    for (let i = 0; i + 1 < grenzen.length; i++) {
      const a = grenzen[i], b = grenzen[i + 1];
      if (b - a <= tol) continue;
      uit.push({
        ...r,
        startX: r.startX + u.x * a, startY: r.startY + u.y * a,
        endX: r.startX + u.x * b, endY: r.startY + u.y * b,
      });
    }
  }
  return uit;
}

/**
 * Binnencontour: elke hartlijn-ribbe schuift een halve wanddikte naar binnen
 * en de hoekpunten zijn de snijpunten van de verschoven lijnen. Bij
 * evenwijdige buren valt het terug op het verschoven eindpunt.
 */
export function binnenContour(poly, halveDiktesPt) {
  const n = poly.length;
  if (n < 3) return poly.slice();
  const s = shoelace(poly) > 0 ? 1 : -1;
  const lijnen = [];
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    const u = eenheid(b.x - a.x, b.y - a.y);
    if (!u) return poly.slice();
    const nx = -u.y * s, ny = u.x * s;                  // naar binnen
    const d = halveDiktesPt[i] ?? 0;
    lijnen.push({ p: { x: a.x + nx * d, y: a.y + ny * d }, u });
  }
  const uit = [];
  for (let i = 0; i < n; i++) {
    const l1 = lijnen[(i - 1 + n) % n], l2 = lijnen[i];
    const den = l1.u.x * l2.u.y - l1.u.y * l2.u.x;
    if (Math.abs(den) < 1e-7) {
      uit.push({ x: l2.p.x, y: l2.p.y });
      continue;
    }
    const t = ((l2.p.x - l1.p.x) * l2.u.y - (l2.p.y - l1.p.y) * l2.u.x) / den;
    uit.push({ x: l1.p.x + l1.u.x * t, y: l1.p.y + l1.u.y * t });
  }
  return uit;
}

/** Kortste afstand van p tot de rand van een ring. */
function afstandTotRand(p, poly) {
  let beste = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const dx = b.x - a.x, dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    beste = Math.min(beste, Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t)));
  }
  return beste;
}

/**
 * Een spouwmuur is getekend als losse wandlussen per laag (buitenblad,
 * isolatie, binnenblad). Elke laaglus sluit een eigen vlak in, maar alleen
 * het binnenste is een ruimte: een vlak dat een kleiner vlak omsluit en er
 * overal vlak langs loopt (hooguit `ringMaxPt`) is de ring van een
 * luchtspouw of isolatielaag en valt af. Een ruimte met een losse schacht
 * erin blijft staan: haar rand ligt ver van de schacht.
 */
function zonderLaagringen(ruimten, ringMaxPt) {
  const ring = (a) => ruimten.some((b) => b !== a
    && vlak(b.polygoon) < vlak(a.polygoon)
    && b.polygoon.every((p) => puntInPolygoon(p, a.polygoon))
    && a.polygoon.every((p) => afstandTotRand(p, b.polygoon) <= ringMaxPt));
  const weg = ruimten.filter(ring);
  for (const r of weg) ruimten.splice(ruimten.indexOf(r), 1);
}

/** Ligt p in de ruimte: binnen de ring en niet in een eiland? */
function inRuimte(p, r) {
  return puntInPolygoon(p, r.polygoon) && !(r.holes || []).some((h) => puntInPolygoon(p, h));
}

// Labelpunt van een ruimte met eilanden: ligt het gewone punt in een eiland,
// dan het midden van de breedste vrije strook op een aantal hoogtes.
function labelPuntMetGaten(poly, holes) {
  const eerste = labelPunt(poly);
  if (!holes.length || !holes.some((h) => puntInPolygoon(eerste, h))) return eerste;
  const ys = poly.map((p) => p.y);
  const onder = Math.min(...ys), hoog = Math.max(...ys) - onder;
  let beste = null;
  for (let k = 1; k < 16; k++) {
    const y = onder + (hoog * k) / 16;
    const xs = [];
    for (const ring of [poly, ...holes]) {
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        if ((a.y > y) === (b.y > y)) continue;
        xs.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y));
      }
    }
    xs.sort((p, q) => p - q);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const breedte = xs[i + 1] - xs[i];
      if (!beste || breedte > beste.breedte) beste = { breedte, x: (xs[i] + xs[i + 1]) / 2, y };
    }
  }
  return beste ? { x: beste.x, y: beste.y } : eerste;
}

// Hoe ver een wandband voorbij zijn uiteinde reikt (pt): een kwart millimeter
// echte maat, zodat wat elkaar raakt gesloten is en 1 mm een gat blijft.
function bereik(pxPerMm) {
  return Math.min(0.5, Math.max(0.004, 0.25 * pxPerMm));
}

// Een collineair gat kleiner dan dit is geen sparing maar een tekenfout.
const MIN_SPARING_MM = 100;

function bereid(wanden, opties) {
  const pxPerMm = opties.pxPerMm > 0 ? opties.pxPerMm : 1;
  const echte = (wanden || []).filter((w) => eenheid(w.endX - w.startX, w.endY - w.startY));
  const bruggen = opties.bruggen ?? overbrugSparingen(echte, {
    maxGatPt: (opties.maxGatMm ?? 3000) * pxPerMm,
    minGatPt: MIN_SPARING_MM * pxPerMm,
    tolerantie: opties.tolerantie ?? 1.5,
  });
  return {
    pxPerMm, echte, bruggen, eps: bereik(pxPerMm),
    halfW: (w) => halveDikte(w) * pxPerMm,
  };
}

/** Wandeinden die geen enkele andere wand raken: daar is de contour open. */
function vrijeEinden({ echte, bruggen, eps, halfW }) {
  const alle = [...echte, ...bruggen];
  const banden = [];
  for (const w of alle) {
    const ring = wandBand(w, halfW, 0);
    if (ring) banden.push({ w, kader: metKader({ ring }) });
  }
  const uit = [];
  for (const w of echte) {
    for (const [x, y] of [[w.startX, w.startY], [w.endX, w.endY]]) {
      let beste = { afstand: Infinity, op: null };
      for (const b of banden) {
        const k = b.kader;
        if (b.w === w || Math.max(k.minX - x, x - k.maxX, k.minY - y, y - k.maxY) >= beste.afstand) continue;
        const n = naarBand({ x, y }, k.ring, k);
        if (n.afstand < beste.afstand) beste = n;
      }
      if (beste.afstand > eps) uit.push({ x, y, wandId: w.id, wand: w, naar: beste.op, afstandPt: beste.afstand });
    }
  }
  return uit;
}

/**
 * De ruimten van een blad.
 *
 * @param {Array} wanden  `{ id, startX, startY, endX, endY, dikteMm }`
 * @param {object} opties `{ pxPerMm, tolerantie, maxGatMm, bruggen }`
 * @returns {{ ruimten: Array<{ polygoon, holes?, oppervlakteM2, omtrekM,
 *   labelPunt, wandIds }>, losseEinden: Array<{x,y,wandId}> }}
 *   `losseEinden` zijn wandeinden die nergens op aansluiten: dáár is de
 *   contour niet gesloten. Melden, niet stilzwijgend half vullen.
 */
export function ruimtenUitWanden(wanden, opties = {}) {
  const basis = bereid(wanden, opties);
  const { pxPerMm, echte, bruggen, eps, halfW } = basis;
  const lussen = omtrekLussen([...echte, ...bruggen], halfW, eps);
  const bruggenSet = new Set(bruggen);
  const binnenste = lussen.filter((l) => l.som > 0);

  // Een eiland is de buitenomtrek van een groep wanden binnen een ruimte; het
  // hoort bij de kleinste ruimte die het omsluit.
  const eilanden = new Map();
  for (const l of lussen) {
    if (l.som > 0) continue;
    let om = null;
    for (const k of binnenste) {
      if (k.som > -l.som && puntInPolygoon(l.ring[0], k.ring) && (!om || k.som < om.som)) om = k;
    }
    if (om) eilanden.set(om, [...(eilanden.get(om) || []), l]);
  }

  const ruimten = [];
  // Kleiner dan 10 x 10 cm is een kier tussen wanden, geen ruimte.
  const minPt = (100 * pxPerMm) ** 2;
  for (const l of binnenste) {
    const erin = eilanden.get(l) || [];
    const holes = erin.map((e) => e.ring);
    const oppPt = vlak(l.ring) - holes.reduce((som, h) => som + vlak(h), 0);
    if (oppPt <= minPt) continue;
    const ids = new Set();
    for (const lus of [l, ...erin]) for (const w of lus.wanden) if (!bruggenSet.has(w)) ids.add(w.id);
    ruimten.push({
      polygoon: l.ring,
      ...(holes.length ? { holes } : {}),
      oppervlakteM2: oppPt / (pxPerMm * pxPerMm) / 1e6,
      omtrekM: omtrek(l.ring) / pxPerMm / 1000,
      labelPunt: labelPuntMetGaten(l.ring, holes),
      wandIds: [...ids],
    });
  }
  ruimten.sort((a, b) => b.oppervlakteM2 - a.oppervlakteM2);
  zonderLaagringen(ruimten, (opties.ringMaxMm ?? 600) * pxPerMm);

  const losseEinden = vrijeEinden(basis).map(({ x, y, wandId }) => ({ x, y, wandId }));
  return { ruimten, losseEinden };
}

/**
 * Waarom ligt er geen ruimte om `zaad`?
 *
 * @returns {{reden: 'opWand'|'gat'|'open', gaten: Array<{x1,y1,x2,y2,mm}>}}
 *   'gat': met het dichtmaken van deze gaten ontstaat de ruimte;
 *   'open': geen sluiting gevonden, `gaten` zijn de dichtstbijzijnde losse
 *   einden.
 */
export function zoekGaten(wanden, zaad, opties = {}) {
  const basis = bereid(wanden, opties);
  const { pxPerMm, echte, bruggen, eps, halfW } = basis;
  if ([...echte, ...bruggen].some((w) => {
    const ring = wandBand(w, halfW, 0);
    return ring && naarBand(zaad, ring).afstand === 0;
  })) return { reden: 'opWand', gaten: [] };

  const kandidaten = vrijeEinden(basis).filter((e) => e.naar).map((e) => {
    const lengte = Math.hypot(e.naar.x - e.x, e.naar.y - e.y);
    const u = { x: (e.naar.x - e.x) / lengte, y: (e.naar.y - e.y) / lengte };
    return {
      e,
      vulling: {
        id: 'gat', dikteMm: e.wand.dikteMm,
        startX: e.x, startY: e.y, endX: e.naar.x + u.x * eps, endY: e.naar.y + u.y * eps,
      },
      uit: { x1: e.x, y1: e.y, x2: e.naar.x, y2: e.naar.y, mm: e.afstandPt / pxPerMm },
    };
  }).sort((a, b) => a.uit.mm - b.uit.mm).slice(0, 24);

  const sluit = (lijst) => ruimtenUitWanden(echte, { ...opties, bruggen: [...bruggen, ...lijst.map((k) => k.vulling)] })
    .ruimten.some((r) => inRuimte(zaad, r));

  let nodig = [];
  // Closing them all gives no room either: nothing to try one by one.
  for (const k of kandidaten.length && sluit(kandidaten) ? kandidaten : []) {
    nodig.push(k);
    if (!sluit(nodig)) continue;
    // Alleen de gaten houden zonder welke de ruimte weer open is.
    for (const weg of [...nodig]) {
      const zonder = nodig.filter((n) => n !== weg);
      if (sluit(zonder)) nodig = zonder;
    }
    return { reden: 'gat', gaten: nodig.map((n) => n.uit) };
  }
  const afstand = (g) => Math.hypot(g.x1 - zaad.x, g.y1 - zaad.y);
  return { reden: 'open', gaten: kandidaten.map((k) => k.uit).sort((a, b) => afstand(a) - afstand(b)).slice(0, 4) };
}

/** De ruimte waarin `zaad` ligt — de kleinste, zodat een ruimte binnen een
 *  ruimte (vide) het wint van de omhullende. */
export function ruimteBijZaad(ruimten, zaad) {
  let beste = null;
  for (const r of ruimten || []) {
    if (!inRuimte(zaad, r)) continue;
    if (!beste || r.oppervlakteM2 < beste.oppervlakteM2) beste = r;
  }
  return beste;
}

/**
 * De netto oppervlakte van een ruimte als tekst. Metrisch in m² met
 * `decimalen` decimalen (`24.5 m²`); met eenheid 'ft²' zoals een Amerikaanse
 * plattegrond hem schrijft: hele vierkante voet, `264 SF` (#1230).
 * @param {number} oppervlakteM2
 * @param {number} [decimalen]  alleen voor m²
 * @param {string} [eenheid]    'm²' (standaard) of 'ft²'
 */
export function ruimteOppervlakteTekst(oppervlakteM2, decimalen = 1, eenheid = 'm²') {
  const opp = Number(oppervlakteM2);
  const m2 = Number.isFinite(opp) ? opp : 0;
  if (eenheid === 'ft²') return `${Math.round(rekenOm(m2, 'm²', 'ft²'))} SF`;
  return `${m2.toFixed(decimalen)} m²`;
}

/** Labeltekst zoals op een bouwtekening: naam boven, netto oppervlakte eronder. */
export function ruimteLabel(naam, oppervlakteM2, decimalen = 1, eenheid = 'm²') {
  const opp = ruimteOppervlakteTekst(oppervlakteM2, decimalen, eenheid);
  return naam ? `${naam}\n${opp}` : opp;
}

/**
 * Hoe een ruimte op een plattegrond staat (#477): ingetogen, geen arcering,
 * geen vulling, een dunne grijze rand, en zonder eigen label - naam en
 * oppervlakte staan in de ruimtetag. Het vlak blijft een meetvlak, zodat de
 * oppervlakte in de hoeveelheden meetelt.
 */
export const RUIMTE_VLAKSTIJL = Object.freeze({
  color: '#808080',
  strokeColor: '#808080',
  lineWidth: 0.35,
  borderStyle: 'solid',
  fillColor: 'none',
  hatchPattern: 'none',
  opacity: 1,
  measureShowLabel: false,
});
