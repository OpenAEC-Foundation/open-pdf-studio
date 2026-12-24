// "None" as a border style (#1626). The absence of a border is stored in one
// place only, the stroke colour 'none' (fill-utils.js): the renderer, the
// saver and the loader all read it there. The border style list shows that
// state as an extra choice; it is never a value of `borderStyle`.
import { hasStroke, kanZonderRand, colorWithoutStroke } from './fill-utils.js';

export const GEEN_RAND = 'none';

/** The entry the border style list shows for these values. */
export function randstijlKeuze(borderStyle, strokeColor, zonderRandMag) {
  return zonderRandMag && !hasStroke(strokeColor) ? GEEN_RAND : (borderStyle || 'solid');
}

/**
 * Choosing a line type for a shape without a border brings the border back,
 * in the shape's own colour; otherwise the choice would show nothing.
 */
export function herstelRand(ann) {
  if (!ann || !kanZonderRand(ann.type) || hasStroke(ann.strokeColor)) return false;
  ann.strokeColor = colorWithoutStroke(ann);
  return true;
}
