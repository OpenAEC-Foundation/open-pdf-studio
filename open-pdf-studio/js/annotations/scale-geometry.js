/**
 * Vergroten/verkleinen (CAD-stijl schalen) — puur, zonder state/DOM.
 *
 * scaleAnnotation(ann, bx, by, f) schaalt alle geometrie-lineair rond het
 * basispunt (bx,by) met factor `f`. Rechthoekvormen schalen via hun
 * MIDDELPUNT, zodat een gedraaide vorm exact op zijn plaats blijft en alleen
 * groter/kleiner wordt (rotatie blijft gelijk).
 *
 * Lijndikte blijft bewust gelijk: een 2× grotere rechthoek met 2× dikkere
 * rand oogt anders dan de gebruiker wil. Tekstgrootte schaalt wél mee.
 *
 * Het rekenwerk per soort staat in figuur-transform.js, gedeeld met draaien en
 * met het gezamenlijke kader om een selectie.
 */

import { transformeerFiguur } from './figuur-transform.js';

const _fin = (v) => Number.isFinite(v);

export function isLineAnnotation(ann) {
  return !!ann && _fin(ann.startX) && _fin(ann.startY) && _fin(ann.endX) && _fin(ann.endY);
}

export function isRectAnnotation(ann) {
  return !!ann && _fin(ann.x) && _fin(ann.y) && _fin(ann.width) && _fin(ann.height);
}

/**
 * @param {object} ann      annotatie die wordt geschaald (gemuteerd)
 * @param {number} bx       basispunt x
 * @param {number} by       basispunt y
 * @param {number} f        schaalfactor (> 0)
 * @returns {boolean}       of er iets is geschaald
 */
export function scaleAnnotation(ann, bx, by, f) {
  return transformeerFiguur(ann, { cx: bx, cy: by, factor: f });
}
