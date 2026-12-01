// Angle snap (Shift) for the segments of a polyline, a polygon or an area
// (#1314).
//
// While drawing, the line and polygon tools snapped the new segment to the
// angle steps; the polyline tool did not. While dragging a vertex, Shift
// constrained the movement from the old place of the vertex, so the result
// followed the slope the line already had instead of the page axes.
//
// Here both use one rule: the segment from a neighbouring vertex to the point
// snaps to the nearest angle step, measured from the page axes, and keeps its
// length. A vertex with two neighbours takes the one that asks for the
// smallest correction, so the horizontal and vertical through either
// neighbour attract.
//
// Pure: no DOM, no app state.

const RAD = Math.PI / 180;

/**
 * The point (x, y) with the segment from `van` snapped to a multiple of
 * `graden` degrees; the length stays.
 * @returns {{x:number, y:number}}
 */
export function hoekSnapVanaf(van, x, y, graden) {
  const stap = Number(graden) > 0 ? Number(graden) : 45;
  const dx = x - van.x;
  const dy = y - van.y;
  const len = Math.hypot(dx, dy);
  if (!(len > 0)) return { x, y };
  const hoek = Math.round((Math.atan2(dy, dx) / RAD) / stap) * stap * RAD;
  return { x: van.x + len * Math.cos(hoek), y: van.y + len * Math.sin(hoek) };
}

/**
 * Where vertex `index` of `punten` lands when it is dragged to (x, y) with
 * angle snap on.
 * @param {Array<{x:number,y:number}>} punten  the vertices before the drag
 * @param {number} index  the dragged vertex
 * @param {boolean} gesloten  a closed ring (polygon, area, hole)
 * @returns {{x:number, y:number}}
 */
export function knoopHoekSnap(punten, index, x, y, graden, gesloten) {
  const n = Array.isArray(punten) ? punten.length : 0;
  const buren = [];
  const rond = gesloten && n > 2;
  if (index > 0) buren.push(punten[index - 1]);
  else if (rond) buren.push(punten[n - 1]);
  if (index < n - 1) buren.push(punten[index + 1]);
  else if (rond) buren.push(punten[0]);

  let beste = null;
  let besteAfstand = Infinity;
  for (const buur of buren) {
    if (!buur || buur === punten[index]) continue;
    const p = hoekSnapVanaf(buur, x, y, graden);
    const afstand = Math.hypot(p.x - x, p.y - y);
    if (afstand < besteAfstand) { beste = p; besteAfstand = afstand; }
  }
  return beste || { x, y };
}
