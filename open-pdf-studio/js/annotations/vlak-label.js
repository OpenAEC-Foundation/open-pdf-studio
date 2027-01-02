// Het label van een meetvlak: de oppervlakte, met op verzoek de omtrek erachter
// ("12.00 m² · P 14.00 m", GitHub #1464).
//
// - De omtrek is de gesloten buitenrand inclusief de sluitende zijde, plus de
//   rand van elk gat. Dat is dezelfde berekening als de lengte-kolom van de
//   hoeveelheden (quantities/categories.js, omtrekMeting): de lengteschaal
//   volgt uit de opgeslagen oppervlaktewaarde (√(waarde / pagina-oppervlak)),
//   zodat een hernoemde kopie zonder documentschaal dezelfde omtrek toont.
// - De eenheid volgt die van de oppervlakte: m² geeft m, cm² cm, ft² ft; een
//   eenheid van alleen oppervlakte (ha, ac) valt terug op m.
// - Het aantal decimalen (measurePrecision) geldt voor beide getallen.
// - measureText en dus /Contents blijven de oppervlakte alleen; het label
//   wordt bij het tekenen en bij het schrijven van de appearance samengesteld.
// - Per vlak aan met measureShowPerimeter === true. Bestaande vlakken en
//   bestanden zonder die sleutel tonen de oppervlakte alleen; voor nieuwe
//   vlakken beslist de voorkeur measureAreaShowPerimeter (standaard aan).

import { omtrekMeting } from '../quantities/categories.js';
import { rekenOm, eenheidSoort, isAlleenOppervlakte } from '../quantities/eenheid-omrekening.js';
import { vlakUitkomst } from './oppervlakte-eenheid.js';
import { formatMeasurement } from './measurement.js';
import { formatGetal, eenheidNotatie } from '../core/maat-notatie.js';

/** Scheiding tussen oppervlakte en omtrek in het label. */
export const OMTREK_SCHEIDING = ' · P ';

/** Toont dit meetvlak zijn omtrek in het label? */
export function toontOmtrek(ann) {
  return !!ann && ann.type === 'measureArea' && ann.measureShowPerimeter === true;
}

/**
 * De omtrek van een meetvlak als { value, unit } in de lengte-eenheid die bij
 * de oppervlakte-eenheid van het label past; null zonder gemeten waarde.
 */
export function vlakOmtrekWaarde(ann) {
  if (!ann || ann.type !== 'measureArea') return null;
  const om = omtrekMeting(ann);
  if (!om || !Number.isFinite(om.value) || !om.unit) return null;
  const oppervlakte = vlakUitkomst(ann);
  let doel = null;
  if (oppervlakte && oppervlakte.unit && eenheidSoort(oppervlakte.unit) === 'area') {
    doel = isAlleenOppervlakte(oppervlakte.unit) ? 'm' : oppervlakte.unit.replace(/²$/, '');
  }
  if (doel && doel !== om.unit) {
    const waarde = rekenOm(om.value, om.unit, doel);
    if (waarde != null) return { value: waarde, unit: doel };
  }
  return { value: om.value, unit: om.unit };
}

/** De omtrek als tekst ("14.00 m"), met de precisie van het vlak; null zonder omtrek. */
export function vlakOmtrekTekst(ann) {
  const om = vlakOmtrekWaarde(ann);
  if (!om) return null;
  const precisie = ann.measurePrecision;
  if (Number.isInteger(precisie) && precisie >= 0 && precisie <= 9) {
    return `${formatGetal(om.value, precisie)} ${eenheidNotatie(om.unit)}`;
  }
  return formatMeasurement(om);
}

/** Het label zoals het blad en de appearance het tonen: oppervlakte, en met omtrek "· P …". */
export function vlakLabelTekst(ann) {
  const tekst = ann?.measureText;
  if (!tekst || !toontOmtrek(ann)) return tekst;
  const omtrek = vlakOmtrekTekst(ann);
  return omtrek ? `${tekst}${OMTREK_SCHEIDING}${omtrek}` : tekst;
}

/**
 * Ligt dit punt op het verschoven label van een meetvlak? Een label dat naast
 * zijn vlak gezet is, selecteert het vlak zoals een versleepte maattekst haar
 * maatlijn. Zelfde vak als drawCentroidLabel tekent, met een geschatte
 * tekstbreedte (Arial, ongeveer een halve letterhoogte per teken).
 */
export function raaktVerschovenLabel(ann, x, y, marge = 0) {
  if (ann?.type !== 'measureArea' || ann.labelX == null || ann.labelY == null
    || !ann.measureText || ann.measureShowLabel === false) return false;
  const naam = ann.measureName ? String(ann.measureName) : '';
  const fs = ann.fontSize || 11;
  const half = Math.max(vlakLabelTekst(ann).length * fs, naam.length * (fs + 2)) / 4 + 3;
  return Math.abs(x - ann.labelX) <= half + marge
    && y >= ann.labelY - (fs + 3) * (naam ? 2 : 1) - marge && y <= ann.labelY + 5 + marge;
}
