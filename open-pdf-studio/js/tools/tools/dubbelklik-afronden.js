// Dubbelklik als afronding van een meerpuntsvorm (#1375).
//
// Een dubbelklik bestaat uit twee gewone klikken; de tweede zet al een tweede
// hoekpunt op (vrijwel) dezelfde plek. Voor het afronden vervalt dat dubbele
// laatste punt, zodat de vorm er geen extra hoekpunt aan overhoudt.

/** Afstand (in pagina-eenheden bij schaal 1, schermpixels) waarbinnen twee klikken één punt zijn. */
export const DUBBELKLIK_PUNT_PX = 5;

/**
 * De punten zonder het dubbele laatste punt. Geeft een nieuwe lijst; de
 * invoer blijft ongemoeid.
 * @param {{x:number,y:number}[]|null|undefined} punten
 * @param {number} [schaal] scherm-schaal (pixels per eenheid)
 */
export function zonderDubbelEindpunt(punten, schaal = 1) {
  const lijst = Array.isArray(punten) ? [...punten] : [];
  if (lijst.length < 2) return lijst;
  const a = lijst[lijst.length - 2];
  const b = lijst[lijst.length - 1];
  const tol = DUBBELKLIK_PUNT_PX / (schaal > 0 ? schaal : 1);
  if (Math.hypot(b.x - a.x, b.y - a.y) <= tol) lijst.pop();
  return lijst;
}
