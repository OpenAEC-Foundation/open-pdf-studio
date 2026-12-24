// The short line sample next to a name in the border style lists (#1613).
// Dashes come from the line type table and symbols from the geometric line
// styles, so a sample always looks like the line that will be drawn.
import { LIJNTYPEN, streepPatroon } from './line-types.js';
import { geometricLinePaths, isGeometricLineStyle } from './geometric-line-styles.js';

export const VOORBEELD_BREEDTE = 76;
export const VOORBEELD_HOOGTE = 14;

const rond = (v) => Math.round(v * 100) / 100;

/**
 * What to draw for `stijl`: { d, streep } with `d` an SVG path in a box of
 * VOORBEELD_BREEDTE x VOORBEELD_HOOGTE and `streep` its dash array ('' for a
 * continuous line). null when there is no line to show ('none', 'mixed').
 */
export function lijnVoorbeeld(stijl) {
  const y = VOORBEELD_HOOGTE / 2;
  if (isGeometricLineStyle(stijl)) {
    const paden = geometricLinePaths({
      type: 'line', borderStyle: stijl, lineWidth: 1,
      startX: 0, startY: y, endX: VOORBEELD_BREEDTE, endY: y,
    }) || [];
    if (!paden.length) return null;
    const d = paden.map((pad) => pad.map((p, i) => `${i ? 'L' : 'M'}${rond(p.x)} ${rond(p.y)}`).join('')).join('');
    return { d, streep: '' };
  }
  const patroon = streepPatroon(stijl);
  if (!patroon && !LIJNTYPEN.some((t) => t.id === stijl)) return null;
  return { d: `M0 ${y}L${VOORBEELD_BREEDTE} ${y}`, streep: (patroon || []).join(' ') };
}
