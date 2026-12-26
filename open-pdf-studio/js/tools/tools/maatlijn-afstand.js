// Where the dimension line of a distance dimension goes (#1650).
//
// The third click places the line: its side of the measured points and its
// distance to them, as CAD programs do. The measured length does not depend
// on it, because the line only shifts parallel to the measured points.
//
// The preference measureDistFixedOffset (PDF points) keeps the older
// behaviour: the click only picks the side and the distance is fixed.

/**
 * Signed distance from the measured points to the dimension line, along the
 * normal (-sin, cos) of the direction p1 -> p2.
 * @param {{x: number, y: number}} p1
 * @param {{x: number, y: number}} p2
 * @param {{x: number, y: number}} cursor
 * @param {number | null | undefined} vasteAfstand - measureDistFixedOffset
 * @returns {number}
 */
export function maatlijnAfstand(p1, p2, cursor, vasteAfstand) {
  const hoek = Math.atan2(p2.y - p1.y, p2.x - p1.x);
  const langs = (cursor.x - p1.x) * -Math.sin(hoek) + (cursor.y - p1.y) * Math.cos(hoek);
  if (Number.isFinite(vasteAfstand) && vasteAfstand > 0) return (langs >= 0 ? 1 : -1) * vasteAfstand;
  return langs;
}
