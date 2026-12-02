// The arc size of a cloud border, and a cloud border on a polygon (#1334).
//
// A cloud is drawn as a row of arcs along its outline. The size of those arcs
// was fixed: 15 pt along a rectangular cloud (9 pt for the "small cloud" of
// another program) and 18 pt along a free cloud. `cloudArcSize` on the
// annotation sets it, independent of the line width; without it the old sizes
// stay, so existing files look the same.
//
// A polygon can carry the cloud as a border effect (`borderEffect: 'cloudy'`):
// its vertices stay what they are and the arcs run along its edges. Switching
// the effect off gives the straight polygon back.
//
// Pure: no DOM, no app state.

/** Limits of the arc size (page points). */
export const WOLK_BOOG_MIN = 2;
export const WOLK_BOOG_MAX = 300;

/** The arc sizes used when the annotation sets none. */
export const BOOG_RECHTE_WOLK = 15;
export const BOOG_RECHTE_WOLK_KLEIN = 9;
export const BOOG_VRIJE_WOLK = 18;

/** A usable arc size, or null. */
export function begrensBoog(waarde) {
  const n = Number(waarde);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(WOLK_BOOG_MAX, Math.max(WOLK_BOOG_MIN, n));
}

/** The arc size the annotation sets itself, or null. */
export function eigenBoog(ann) {
  return ann ? begrensBoog(ann.cloudArcSize) : null;
}

/** Arc size along a rectangular cloud (type 'cloud', a cloudy text box). */
export function boogRechteWolk(ann) {
  const eigen = eigenBoog(ann);
  if (eigen) return eigen;
  return ann && ann.cloudIntensity !== undefined && ann.cloudIntensity <= 1
    ? BOOG_RECHTE_WOLK_KLEIN : BOOG_RECHTE_WOLK;
}

/** Arc size along a free outline (a free cloud, a polygon with a cloud border). */
export function boogVrijeWolk(ann) {
  return eigenBoog(ann) || BOOG_VRIJE_WOLK;
}

/** Is this a polygon drawn with a cloud border? Not one with curved sides. */
export function isWolkVeelhoek(ann) {
  return !!ann && ann.type === 'polygon' && ann.borderEffect === 'cloudy'
    && !(Array.isArray(ann.curves) && ann.curves.length > 0);
}

/** Text box types that can carry a cloud border (#1342). */
const WOLK_TEKSTVAK_TYPES = new Set(['textbox', 'callout']);

/** Is this a text box or callout drawn with a cloud border (#1342)? */
export function isWolkTekstvak(ann) {
  return !!ann && WOLK_TEKSTVAK_TYPES.has(ann.type) && ann.borderEffect === 'cloudy';
}

/** Can the cloud border be switched on and off for this annotation? */
export function kanWolkrand(ann) {
  if (!ann) return false;
  if (WOLK_TEKSTVAK_TYPES.has(ann.type)) return true;
  return ann.type === 'polygon' && !(Array.isArray(ann.curves) && ann.curves.length > 0);
}

/** Does the annotation have its cloud border switched on (polygon, text box, callout)? */
export function heeftWolkeffect(ann) {
  return isWolkVeelhoek(ann) || isWolkTekstvak(ann);
}

/** Does the annotation have a cloud outline whose arc size can be set? */
export function heeftWolkrand(ann) {
  return !!ann && (ann.type === 'cloud' || ann.type === 'cloudPolyline' || isWolkVeelhoek(ann) || isWolkTekstvak(ann));
}

/** The arc size shown in the properties panel. */
export function getoondeBoog(ann) {
  return ann && (ann.type === 'cloud' || WOLK_TEKSTVAK_TYPES.has(ann.type)) ? boogRechteWolk(ann) : boogVrijeWolk(ann);
}

/**
 * The points in the order that puts the arcs on the outside: clockwise on the
 * screen (y pointing down). A polygon drawn the other way round would get its
 * arcs on the inside.
 * @param {Array<{x:number,y:number}>} punten
 */
export function buitenom(punten) {
  if (!Array.isArray(punten) || punten.length < 3) return punten || [];
  let som = 0;
  for (let i = 0; i < punten.length; i++) {
    const a = punten[i];
    const b = punten[(i + 1) % punten.length];
    som += a.x * b.y - b.x * a.y;
  }
  return som < 0 ? [...punten].reverse() : punten;
}

/** How many arcs fit on an edge of this length. */
export function aantalBogen(lengte, boog) {
  return Math.max(1, Math.round(lengte / (begrensBoog(boog) || BOOG_VRIJE_WOLK)));
}
