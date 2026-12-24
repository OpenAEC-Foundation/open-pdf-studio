// De markeerstand van de mobiele weergave (#1501): welke gereedschappen erin
// staan en welke stijl elk gereedschap bewaart. De gereedschappen en hun
// stijlvoorkeuren zijn die van het bureaublad; de stift is de vrije hand met
// een brede, doorschijnende lijn en houdt zijn eigen stijl naast die van de pen.

import { getStyleMapping } from '../core/stijl-mapping.js';

export const MARKEER_GEREEDSCHAPPEN = Object.freeze([
  Object.freeze({ id: 'select', tool: 'select', label: 'ribbon:home.select' }),
  Object.freeze({ id: 'pen', tool: 'draw', label: 'ribbon:comment.freehand' }),
  Object.freeze({ id: 'marker', tool: 'draw', label: 'common:mobileMore.marker' }),
  Object.freeze({ id: 'highlight', tool: 'highlight', label: 'ribbon:comment.highlight' }),
  Object.freeze({ id: 'cloud', tool: 'cloud', label: 'ribbon:comment.cloud' }),
  Object.freeze({ id: 'textbox', tool: 'textbox', label: 'ribbon:comment.textBox' }),
  Object.freeze({ id: 'comment', tool: 'comment', label: 'ribbon:comment.note' }),
  Object.freeze({ id: 'eraser', tool: 'eraser', label: 'ribbon:drawing.eraser' }),
]);

export const KLEUREN = Object.freeze(['#FF0000', '#0078D4', '#107C10', '#FFB900', '#000000']);
export const BREEDTES = Object.freeze({
  pen: Object.freeze([1, 2, 4, 8]),
  marker: Object.freeze([8, 14, 20]),
  cloud: Object.freeze([1, 2, 4]),
});

const PEN_VELDEN = ['drawStrokeColor', 'drawLineWidth', 'drawOpacity', 'drawBlendMode'];
export const PENSOORTEN = Object.freeze({
  pen: Object.freeze({ drawStrokeColor: '#FF0000', drawLineWidth: 2, drawOpacity: 100, drawBlendMode: 'normal' }),
  marker: Object.freeze({ drawStrokeColor: '#FFB900', drawLineWidth: 14, drawOpacity: 45, drawBlendMode: 'multiply' }),
});

/** Welke pen er nu in de voorkeuren staat. */
export const huidigePen = (prefs) => (prefs?.mobilePen === 'marker' ? 'marker' : 'pen');

/**
 * Wissel tussen pen en stift: de stijl van de vorige gaat apart, die van de
 * nieuwe komt in de tekenvoorkeuren.
 */
export function kiesPen(prefs, soort) {
  const vorige = huidigePen(prefs);
  if (vorige === soort) return;
  const bewaard = { ...(prefs.mobilePenStyles || {}) };
  bewaard[vorige] = Object.fromEntries(PEN_VELDEN.map((k) => [k, prefs[k]]));
  Object.assign(prefs, PENSOORTEN[soort], bewaard[soort] || {});
  prefs.mobilePenStyles = bewaard;
  prefs.mobilePen = soort;
}

/** De voorkeurssleutels voor kleur en lijnbreedte van een knop in de markeerstand. */
export function stijlSleutels(id) {
  const g = MARKEER_GEREEDSCHAPPEN.find((x) => x.id === id);
  const m = g && getStyleMapping(g.tool);
  if (!m) return { kleur: null, breedte: null };
  const kleur = g.tool === 'textbox' ? m.textColor : (m.stroke || m.color);
  return {
    kleur: kleur ? m.prefix + kleur : null,
    breedte: BREEDTES[id] && m.width ? m.prefix + m.width : null,
  };
}
