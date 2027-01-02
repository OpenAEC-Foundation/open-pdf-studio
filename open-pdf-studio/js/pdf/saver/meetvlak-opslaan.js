// Opslaan van een meetvlak (measureArea) met zijn eigen schaal en zijdematen
// (GitHub #536).
//
// - Schaal (measureScale, eenheden per punt, in de lengte-eenheid van
//   measureUnit, of die van de pagina): een standaard /Measure-woordenboek
//   met /X (lengte), /D en /A (oppervlakte), geschreven door
//   writeDimensionMeasure in dimension-measure.js (#959). De lader leest dat
//   terug (loader/color-extraction.js en annotation-converter.js); een
//   schaal van de pagina is gemarkeerd met OPS_ScaleInherited en blijft de
//   pagina volgen.
// - Zijdematen: de sleutel OPS_EdgeLengths staat in saver/plattegrond-meta.js
//   bij de andere meetvlak-sleutels; de maten zelf komen in de appearance
//   (appearance-vectors.js, buildMeasureAreaAP). De /Rect moet ze omvatten,
//   anders knipt een andere lezer ze weg: meetvlakRect hieronder.

import { vlakRect } from './utils.js';
import { vlakZijden, zijdeLabel, zijdeLabelKader, zijdeTekstGrootte, zijdeOffsets } from '../../annotations/vlak-zijden.js';

// Het vak van het label zoals de appearance het tekent (labelOps in
// appearance-vectors.js: 11 pt, 0,5 em per teken, 2 pt witruimte), zodat een
// lang label ("12.00 m² · P 14.00 m") op een smal vlak niet wordt afgeknipt
// (#1464). Alleen aangeroepen als het label de omtrek toont.
export function labelVak(rect, ann, X, Y, tekst) {
  const pts = ann.points || [];
  if (pts.length === 0) return;
  let cx = 0, cy = 0;
  for (const p of pts) { cx += p.x; cy += p.y; }
  const px = X(ann.labelX != null ? ann.labelX : cx / pts.length);
  const py = Y(ann.labelY != null ? ann.labelY : cy / pts.length);
  const fs = ann.fontSize || 11;
  const halfB = (tekst.length * fs * 0.5) / 2 + 2 + 1;
  const halfH = fs / 2 + 2 + 1;
  rect[0] = Math.min(rect[0], px - halfB);
  rect[1] = Math.min(rect[1], py - halfH);
  rect[2] = Math.max(rect[2], px + halfB);
  rect[3] = Math.max(rect[3], py + halfH);
}

/**
 * De /Rect van een meetvlak: de omhullende van alle ringen (vlakRect) en,
 * met zijdematen, ook het vak van elke maat. `zijdeTeksten` is een lijst
 * { index, tekst } (measurement.js, vlakZijdeTeksten); `draaiing` de
 * paginarotatie in radialen, zoals de appearance hem gebruikt. `labelTekst`
 * (alleen met omtrek in het label) maakt de /Rect ook het label omvattend.
 */
export function meetvlakRect(ann, X, Y, zijdeTeksten, draaiing = 0, labelTekst) {
  const rect = vlakRect(ann, X, Y, 2);
  if (labelTekst) labelVak(rect, ann, X, Y, labelTekst);
  if (!Array.isArray(zijdeTeksten) || zijdeTeksten.length === 0) return rect;
  const tekstVan = new Map(zijdeTeksten.map((z) => [z.index, z.tekst]));
  const marge = 1;
  // Eigen tekstgrootte en verschoven maten (#1529) staan op `ann` zelf.
  const fs = zijdeTekstGrootte(ann);
  const verschoven = zijdeOffsets(ann);
  for (const zijde of vlakZijden(ann.points)) {
    const tekst = tekstVan.get(zijde.index);
    if (!tekst) continue;
    for (const p of zijdeLabelKader(zijdeLabel(zijde, { fontSize: fs, draaiing, offset: verschoven[zijde.index] }), tekst)) {
      const px = X(p.x);
      const py = Y(p.y);
      rect[0] = Math.min(rect[0], px - marge);
      rect[1] = Math.min(rect[1], py - marge);
      rect[2] = Math.max(rect[2], px + marge);
      rect[3] = Math.max(rect[3], py + marge);
    }
  }
  return rect;
}
