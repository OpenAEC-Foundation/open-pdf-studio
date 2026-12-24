// Het gezamenlijke kader om een selectie van meer annotaties of een
// verzameling (#1384, #1632): vier hoekgrepen die alles met dezelfde factor
// schalen en een draaigreep die alles als een figuur om het midden draait.
//
// Het kader zelf is de omhullende van de leden op de pagina en staat niet in
// het document: na elke bewerking volgt het opnieuw uit de leden. De
// geometrie van de leden loopt via figuur-transform.js.
//
import { annotationBounds } from './spatial-index.js';
import { isTextAnchored } from './corrections/model.js';

/** Afstand (schermpixels) van het kader tot de leden. */
export const GROEP_MARGE_PX = 8;
/** Afstand (schermpixels) van de draaigreep boven het kader. */
export const GROEP_DRAAI_PX = 25;
export const GROEP_VOORVOEGSEL = 'groep_';

const HOEKEN = { tl: [0, 0], tr: [1, 0], bl: [0, 1], br: [1, 1] };
const MIN_FACTOR = 0.01;

const fin = Number.isFinite;

/** De leden die een bewerking als geheel mag veranderen: niet vergrendeld en niet aan tekst verankerd. */
export function groepLeden(selectie) {
  return (selectie || []).filter((a) => a && !a.locked && !isTextAnchored(a));
}

/** Is de selectie een hele verzameling: meer annotaties met hetzelfde groupId? */
export function isVerzameling(selectie) {
  const id = selectie?.[0]?.groupId;
  return !!id && selectie.length > 1 && selectie.every((a) => a.groupId === id) && groepLeden(selectie).length > 0;
}

// De omhullende van een lid, ook voor vormen om een middelpunt en krommen door
// punten, die de zoekindex niet kent. De steunpunten van een maat tellen mee.
function ledenVak(a) {
  if (Array.isArray(a.controlPoints) && a.controlPoints.length) return omPunten(a.controlPoints);
  if (fin(a.centerX) && fin(a.centerY) && a.radius > 0) {
    return { x: a.centerX - a.radius, y: a.centerY - a.radius, width: 2 * a.radius, height: 2 * a.radius };
  }
  const vak = annotationBounds(a);
  if (!vak || ![a.leaderStartX, a.leaderStartY, a.leaderEndX, a.leaderEndY].every(fin)) return vak;
  return omPunten([{ x: vak.x, y: vak.y }, { x: vak.x + vak.width, y: vak.y + vak.height },
    { x: a.leaderStartX, y: a.leaderStartY }, { x: a.leaderEndX, y: a.leaderEndY }]);
}

function omPunten(punten) {
  const xs = punten.map((p) => p.x), ys = punten.map((p) => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/**
 * Het kader om de selectie: { page, x, y, width, height }, of null als er geen
 * gezamenlijk kader hoort (een enkele annotatie, leden op meer pagina's, of
 * geen enkel lid dat bewerkt mag worden).
 */
export function groepsvak(selectie) {
  if (!selectie || selectie.length < 2) return null;
  const leden = groepLeden(selectie);
  if (!leden.length || selectie.some((a) => a.page !== selectie[0].page)) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const lid of leden) {
    const v = ledenVak(lid);
    if (!v || ![v.x, v.y, v.width, v.height].every(fin)) continue;
    x0 = Math.min(x0, v.x); y0 = Math.min(y0, v.y);
    x1 = Math.max(x1, v.x + v.width); y1 = Math.max(y1, v.y + v.height);
  }
  if (!(x1 > x0) && !(y1 > y0)) return null;
  return { page: leden[0].page, x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** De grepen als middelpunten: [{ type, x, y }]; `schaal` = schermpixels per punt. */
export function groepGrepen(vak, schaal = 1) {
  const m = GROEP_MARGE_PX / schaal;
  const uit = Object.entries(HOEKEN).map(([naam, [u, v]]) => ({
    type: GROEP_VOORVOEGSEL + naam,
    x: vak.x + u * vak.width + (u ? m : -m),
    y: vak.y + v * vak.height + (v ? m : -m),
  }));
  uit.push({ type: `${GROEP_VOORVOEGSEL}rotate`, x: vak.x + vak.width / 2, y: vak.y - m - GROEP_DRAAI_PX / schaal });
  return uit;
}

/** De greep onder (x, y), of null. */
export function groepGreepBij(vak, x, y, schaal = 1) {
  if (!vak) return null;
  const bereik = 7 / schaal;
  let beste = null, afstand = Infinity;
  for (const g of groepGrepen(vak, schaal)) {
    if (Math.abs(g.x - x) > bereik || Math.abs(g.y - y) > bereik) continue;
    const d = Math.hypot(g.x - x, g.y - y);
    if (d < afstand) { afstand = d; beste = g.type; }
  }
  return beste;
}

export function isGroepGreep(greep) {
  return typeof greep === 'string' && greep.startsWith(GROEP_VOORVOEGSEL);
}

/** Het midden van het kader: daar draait de groep om. */
export function groepMidden(vak) {
  return { cx: vak.x + vak.width / 2, cy: vak.y + vak.height / 2 };
}

/**
 * Wat een sleep aan een greep met de groep doet, als argument voor
 * transformeerFiguur.
 * @param {object} vak    het kader bij het begin van de sleep
 * @param {string} greep  groep_tl | groep_tr | groep_bl | groep_br | groep_rotate
 * @param {{x:number,y:number}} van  waar de sleep begon
 * @param {{x:number,y:number}} naar waar de aanwijzer nu is
 * @param {{ stap?: number, vanuitMidden?: boolean }} opties  hoekstap in graden
 *   (0 = vrij, met een magneet op veelvouden van 45); schalen vanuit het midden
 * @returns {{cx:number, cy:number, factor:number, hoek:number}}
 */
export function groepBeweging(vak, greep, van, naar, { stap = 0, vanuitMidden = false } = {}) {
  const midden = groepMidden(vak);
  if (greep === `${GROEP_VOORVOEGSEL}rotate`) {
    const hoekVan = (p) => Math.atan2(p.y - midden.cy, p.x - midden.cx) * 180 / Math.PI;
    let hoek = Math.round(hoekVan(naar) - hoekVan(van));
    if (stap > 0) hoek = Math.round(hoek / stap) * stap;
    else if (Math.abs(hoek - Math.round(hoek / 45) * 45) <= 3) hoek = Math.round(hoek / 45) * 45;
    hoek = ((hoek % 360) + 360) % 360;
    return { ...midden, factor: 1, hoek: hoek > 180 ? hoek - 360 : hoek };
  }
  const [u, v] = HOEKEN[greep.slice(GROEP_VOORVOEGSEL.length)] || HOEKEN.br;
  const hoekpunt = { x: vak.x + u * vak.width, y: vak.y + v * vak.height };
  const vast = vanuitMidden ? midden
    : { cx: vak.x + (1 - u) * vak.width, cy: vak.y + (1 - v) * vak.height };
  // De verschuiving langs de diagonaal bepaalt de ene factor voor alles.
  const dx = hoekpunt.x - vast.cx, dy = hoekpunt.y - vast.cy;
  const factor = 1 + ((naar.x - van.x) * dx + (naar.y - van.y) * dy) / (dx * dx + dy * dy);
  return { ...vast, factor: Math.max(MIN_FACTOR, factor), hoek: 0 };
}
