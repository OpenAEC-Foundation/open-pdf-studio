// De verschoven plaats van het label van een meetvlak of omtrekmaat (#1600).
// Eigen sleutel /OPS_LabelOffset [dx dy]: de verschuiving in PDF-punten ten
// opzichte van het gemiddelde van de hoekpunten (/Vertices), de standaardplaats
// van het label. Relatief, zodat het label met het vlak meegaat, ook als een
// ander programma het verplaatst. Zonder verschoven label geen sleutel.

import { PDFName } from 'pdf-lib';

export const LABEL_SLEUTEL = 'OPS_LabelOffset';

function zwaartepunt(punten) {
  let x = 0, y = 0;
  for (const p of punten) { x += p.x; y += p.y; }
  return { x: x / punten.length, y: y / punten.length };
}

/** Zet de sleutel op het woordenboek als het label verschoven is. */
export function schrijfLabelPlaats(context, dict, ann, X, Y) {
  const v = labelVerschuiving(ann, X, Y);
  if (v) dict.set(PDFName.of(LABEL_SLEUTEL), context.obj(v));
}

/** [dx, dy] voor in het woordenboek, of null als het label niet verschoven is. */
export function labelVerschuiving(ann, X, Y) {
  const { labelX, labelY, points } = ann || {};
  if (!Number.isFinite(labelX) || !Number.isFinite(labelY) || !points?.length) return null;
  const c = zwaartepunt(points);
  const rond = (v) => Math.round(v * 10000) / 10000;
  return [rond(X(labelX) - X(c.x)), rond(Y(labelY) - Y(c.y))];
}

/** { labelX, labelY } in de app-ruimte, of een leeg object. */
export function labelUitBestand(verschuiving, punten, convertPoint) {
  if (!Array.isArray(verschuiving) || verschuiving.length !== 2 || !verschuiving.every(Number.isFinite) || !punten?.length) return {};
  const c = zwaartepunt(punten);
  const [x0, y0] = convertPoint(0, 0);
  const [x1, y1] = convertPoint(verschuiving[0], verschuiving[1]);
  return { labelX: c.x + (x1 - x0), labelY: c.y + (y1 - y0) };
}
