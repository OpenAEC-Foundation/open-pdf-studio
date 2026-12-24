// Welke hoekpunten van de ene geselecteerde vorm zijn aangewezen (#1381).
//
// Vluchtige bewerkstand, geen documentgegeven: ze hoort bij een vorm (id) en
// vervalt zodra die een ander aantal hoekpunten heeft. De grepen heten zoals
// findHandleAt ze noemt: polyline_node_<i>, polyline_node_hole_<gat>_<i>.
//
// Puur: geen DOM, geen state.

let _stand = null; // { id, aantal, grepen: Set }

const aantalPunten = (ann) => (ann?.points?.length || 0)
  + (ann?.holes || []).reduce((n, gat) => n + (gat?.length || 0), 0);

/** De aangewezen hoekpunten van deze vorm (leeg als er geen zijn). */
export function gekozenHoekpunten(ann) {
  if (!ann || !_stand || _stand.id !== ann.id || _stand.aantal !== aantalPunten(ann)) return [];
  return [..._stand.grepen];
}

/** Is dit hoekpunt aangewezen? */
export function isHoekpuntGekozen(ann, greep) {
  return gekozenHoekpunten(ann).includes(greep);
}

/** Deze hoekpunten aanwijzen, in plaats van of bij wat al aangewezen was. */
export function kiesHoekpunten(ann, grepen, { erbij = false } = {}) {
  const alles = new Set([...(erbij ? gekozenHoekpunten(ann) : []), ...grepen]);
  _stand = alles.size ? { id: ann.id, aantal: aantalPunten(ann), grepen: alles } : null;
}

/** Een hoekpunt aan- of afwijzen. */
export function wisselHoekpunt(ann, greep) {
  const nu = gekozenHoekpunten(ann);
  kiesHoekpunten(ann, nu.includes(greep) ? nu.filter((g) => g !== greep) : [...nu, greep]);
}

/** Geen hoekpunten meer aangewezen. Waar als er iets te wissen was. */
export function wisHoekpunten(ann = null) {
  const had = !!_stand && (!ann || gekozenHoekpunten(ann).length > 0);
  _stand = null;
  return had;
}
