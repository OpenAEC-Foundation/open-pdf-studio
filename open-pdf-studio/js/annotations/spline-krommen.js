// A spline becomes a curved polyline (#1321).
//
// The spline tool draws a Catmull-Rom curve through the clicked points. As its
// own kind of annotation it could not be edited afterwards. Each piece of a
// uniform Catmull-Rom curve is exactly a cubic Bezier curve, so the spline is
// stored as a polyline with curves (curve-path.js): the clicked points are the
// nodes and the curves follow from their neighbours. The shape is the same,
// and nodes and handles can be moved, added and removed like on any curved
// polyline.
//
// For the piece from P1 to P2 with neighbours P0 and P3:
//   first handle  = P1 + (P2 - P0) / 6
//   second handle = P2 - (P3 - P1) / 6
// At the ends a mirrored point stands in for the missing neighbour, as the
// spline tool always drew it.
//
// Pure: no DOM, no app state.

const isPunt = (p) => !!p && Number.isFinite(p.x) && Number.isFinite(p.y);

/**
 * The nodes and curves of the polyline that draws the same curve as the
 * spline through `punten`.
 * @param {Array<{x:number,y:number}>} punten  the clicked points (at least 2)
 * @returns {{ points: Array<{x:number,y:number}>, curves?: Array<object> } | null}
 */
export function splineAlsKrommen(punten) {
  if (!Array.isArray(punten) || punten.length < 2 || !punten.every(isPunt)) return null;
  const points = punten.map((p) => ({ x: p.x, y: p.y }));
  if (points.length === 2) return { points };
  const n = points.length;
  const ext = [
    { x: 2 * points[0].x - points[1].x, y: 2 * points[0].y - points[1].y },
    ...points,
    { x: 2 * points[n - 1].x - points[n - 2].x, y: 2 * points[n - 1].y - points[n - 2].y },
  ];
  const curves = [];
  for (let i = 0; i < n - 1; i++) {
    const p0 = ext[i];
    const p1 = ext[i + 1];
    const p2 = ext[i + 2];
    const p3 = ext[i + 3];
    // Handles relative to their own node (curve-path.js).
    curves.push({
      c1x: (p2.x - p0.x) / 6, c1y: (p2.y - p0.y) / 6,
      c2x: -(p3.x - p1.x) / 6, c2y: -(p3.y - p1.y) / 6,
    });
  }
  return { points, curves };
}

/** The fields of a curved polyline for a spline annotation (`controlPoints`). */
export function splineAlsPolylijn(spline) {
  const pad = splineAlsKrommen(spline?.controlPoints);
  if (!pad) return null;
  const { controlPoints, ...rest } = spline;
  const xs = pad.points.map((p) => p.x);
  const ys = pad.points.map((p) => p.y);
  return {
    ...rest,
    type: 'polyline',
    points: pad.points,
    ...(pad.curves ? { curves: pad.curves } : {}),
    x: Math.min(...xs), y: Math.min(...ys),
    width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys),
  };
}
