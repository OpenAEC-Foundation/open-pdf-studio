// Draaien van vormen die uit punten bestaan en geen eigen draaihoek hebben:
// een polylijn (points[] + eventueel krommen) en een vrije-handtekening
// ('draw': path[] + strokeStarts + pressures).
//
// Zo'n vorm draait door zijn punten zelf te verplaatsen, om het midden van het
// omhullende vak van die punten. Er komt GEEN rotatiesleutel in het model: het
// bestand krijgt gewoon de nieuwe punten. De drukwaarden (pressures) en de
// streekgrenzen (strokeStarts) staan per puntindex en veranderen dus niet. De
// stuurpunten van een kromme staan relatief aan hun knoop en draaien mee over
// dezelfde hoek (rotateCurves).
//
// Dezelfde berekening dient de draaigreep, het veld Rotatie in het
// eigenschappenpaneel en Rangschikken > Draaien, zodat ze nooit uiteenlopen.
//
// Pure functies zonder app-imports: onder node te testen.

import { hasCurves, rotateCurves } from './curve-path.js';

/** Welke puntenlijst de vorm draagt: 'points' (polylijn), 'path' (vrije hand) of null. */
function puntenSleutel(ann) {
  if (!ann) return null;
  if (ann.type === 'polyline' && Array.isArray(ann.points) && ann.points.length >= 2) return 'points';
  if (ann.type === 'draw' && Array.isArray(ann.path) && ann.path.length >= 2) return 'path';
  return null;
}

/** Is dit een polylijn of vrije-handtekening die via zijn punten draait? */
export function isPuntVorm(ann) {
  return puntenSleutel(ann) !== null;
}

/** Omhullend vak van de punten: { minX, minY, maxX, maxY, cx, cy }, of null. */
export function puntVormVak(ann) {
  const sleutel = puntenSleutel(ann);
  if (!sleutel) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of ann[sleutel]) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
}

/**
 * Draai de vorm `graden` (met de klok mee op het scherm) om het midden van het
 * omhullende vak van zijn punten. Geeft true als er gedraaid is; een
 * vergrendelde vorm (of een andere soort) blijft ongemoeid.
 */
export function rotatePuntVorm(ann, graden) {
  const sleutel = puntenSleutel(ann);
  if (!sleutel || ann.locked) return false;
  if (!Number.isFinite(graden)) return false;
  const vak = puntVormVak(ann);
  const rad = graden * Math.PI / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  ann[sleutel] = ann[sleutel].map((p) => {
    const dx = p.x - vak.cx;
    const dy = p.y - vak.cy;
    return { ...p, x: vak.cx + dx * cos - dy * sin, y: vak.cy + dx * sin + dy * cos };
  });
  if (ann.type === 'polyline' && hasCurves(ann.curves)) ann.curves = rotateCurves(ann.curves, graden);
  // Het opgeslagen vak (selectie, uitvoer) volgt de nieuwe punten.
  if (ann.type === 'polyline' || (typeof ann.x === 'number' && typeof ann.y === 'number')) {
    const nieuw = puntVormVak(ann);
    ann.x = nieuw.minX;
    ann.y = nieuw.minY;
    ann.width = nieuw.maxX - nieuw.minX;
    ann.height = nieuw.maxY - nieuw.minY;
  }
  return true;
}
