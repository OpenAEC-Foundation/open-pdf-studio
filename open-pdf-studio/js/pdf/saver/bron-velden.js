// Which model fields say nothing about the drawing, and where the first point
// of a shape is. Apart from bron-vingerafdruk.js because the screen needs them
// too (rendering/opgeslagen-uiterlijk.js) and must not load pdf-lib for it.

// Modelvelden die niets aan de tekening veranderen, met de sleutels die de
// saver ervoor schrijft. Status en antwoorden staan in eigen annotaties.
export const META_VELDEN = new Map([
  ['author', ['T']],
  ['subject', ['Contents', 'Subj']],
  ['pdfSubject', ['Subj']],
  ['nm', ['NM']],
  ['locked', ['F']],
  ['readOnly', ['F']],
  ['printable', ['F']],
  ['layerId', ['OC']],
  ['altText', ['OPS_AltText']],
  ['ifcCategory', ['OPS_IfcCategory']],
  // Hidden in the view only: nothing of it goes into the file.
  ['hidden', []],
  ['spatialZone', ['OPS_SpatialZone']],
  ['groupId', ['OPS_Collection']],
  ['locationOverride', ['OPS_LocationOverride']],
  ['itemId', ['OPS_Item', 'OPS_ItemOverrides']],
  ['itemOverrides', ['OPS_ItemOverrides']],
  ['status', []], ['statusBy', []], ['statusAt', []], ['statusHistory', []], ['statusModel', []], ['statusLabel', []], ['marked', []], ['replies', []],
]);

// Het eerste punt van de vorm, in de volgorde waarin we het zoeken.
export const ANKER_PAREN = [['x', 'y'], ['startX', 'startY'], ['endX', 'endY'], ['cx', 'cy'], ['centerX', 'centerY']];
const ANKER_LIJSTEN = ['points', 'path', 'controlPoints', 'vertices', 'rects'];

/** Het eerste punt van de vorm: { veld, x, y } of null. */
export function ankerVan(ann) {
  if (!ann) return null;
  for (const [kx, ky] of ANKER_PAREN) {
    if (typeof ann[kx] === 'number' && typeof ann[ky] === 'number') return { veld: kx, x: ann[kx], y: ann[ky] };
  }
  for (const k of ANKER_LIJSTEN) {
    const p = Array.isArray(ann[k]) ? ann[k][0] : null;
    if (p && typeof p.x === 'number' && typeof p.y === 'number') return { veld: k, x: p.x, y: p.y };
  }
  return null;
}
