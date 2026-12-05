// Typing the width of a door or window in a wall (#1363).
//
// The width is typed into the key buffer of the drawing tools
// (tools/type-length-input.js). Here is what that buffer needs for a width:
// which keys may follow what is already typed (a unit may be typed along:
// `72cm`, `0.72m`, `36in`, `3ft`), what the field at the pointer shows while
// typing, and how a width is named in the hint when it is unusually narrow.
//
// Reading the text itself is leesBreedteMm (blad-conventie.js): one parser
// for the tool, the field at the pointer and the tests.
//
// Pure: no app state. The caller says whether the sheet is imperial.

import { leesBreedteMm, breedteLabel, BREEDTE_EENHEDEN_METRISCH } from './blad-conventie.js';
import { magVoetInchTeken } from '../tools/voet-inch-toets.js';
import { rekenOm } from '../quantities/eenheid-omrekening.js';

/** The units that may be typed after the number. */
export const BREEDTE_EENHEDEN = Object.freeze([...BREEDTE_EENHEDEN_METRISCH, 'in', 'ft']);

/**
 * May this key follow what is typed so far?
 *
 * Digits always; one decimal sign (point or comma) per number; the signs of
 * a feet-inch length where they fit (voet-inch-toets.js); and the letters of
 * a unit directly after a number, with at most one space in between. Any
 * other key is left to the app, so shortcuts keep working.
 * @param {string} buffer  the text typed so far
 * @param {string} key     KeyboardEvent.key
 * @returns {boolean}
 */
export function magBreedteTeken(buffer, key) {
  const b = String(buffer ?? '');
  if (typeof key !== 'string' || key.length !== 1) return false;
  if (/\d/.test(key)) return true;
  if (key === '.' || key === ',') {
    // Not a second one in the same number, and not straight after a unit.
    return !/[.,]/.test(/[\d.,]*$/.exec(b)[0]) && !/[a-z'"]$/i.test(b);
  }
  if (/[a-z]/i.test(key)) {
    const woord = /[a-z]*$/i.exec(b)[0];
    if (!/\d ?$/.test(b.slice(0, b.length - woord.length))) return false;
    const begin = (woord + key).toLowerCase();
    return BREEDTE_EENHEDEN.some((eenheid) => eenheid.startsWith(begin));
  }
  // 3 ft 6 in: a space after the foot unit, as after the foot sign.
  if (key === ' ' && /ft$/i.test(b)) return true;
  return magVoetInchTeken(b, key);
}

/**
 * The reader of the key buffer for a width (setTypeLengthReader in
 * type-length-input.js): the keys it takes and, for the field at the
 * pointer, the width as it will be read with its unit.
 * @param {() => boolean} imperiaal  is the sheet under the pointer in feet or inches?
 * @param {(breedte: string) => string} [tekst]  puts the width in a label ("Width: 720 mm")
 */
export function breedteLezer(imperiaal, tekst = (breedte) => breedte) {
  return {
    acceptsKey: magBreedteTeken,
    read(buffer) {
      const imp = imperiaal() === true;
      const mm = leesBreedteMm(buffer, imp);
      if (mm === null) return { valid: false, label: '' };
      return { valid: true, label: tekst(breedteLabel(mm, imp)) };
    },
  };
}

/**
 * Below this width a door or window is unusually narrow: the number was
 * probably meant in another unit (72 for 72 cm on a sheet in millimetres).
 */
export const SMALLE_OPENING_MM = 300;

/**
 * A width for the hint. An unusually narrow one gets the same size in a
 * second unit behind it, so a mix-up of units shows: `72 mm (7.2 cm)` on a
 * metric sheet, `3" (0.25 ft)` on a sheet in feet or inches.
 * @param {number} breedteMm
 * @param {boolean} imperiaal
 * @returns {string}
 */
export function breedteMetControle(breedteMm, imperiaal) {
  const label = breedteLabel(breedteMm, imperiaal);
  const mm = Number(breedteMm);
  if (!label || !(mm > 0) || mm >= SMALLE_OPENING_MM) return label;
  const tweede = imperiaal
    ? `${Number(rekenOm(mm, 'mm', 'ft').toFixed(3))} ft`
    : `${Number(rekenOm(mm, 'mm', 'cm').toFixed(2))} cm`;
  return `${label} (${tweede})`;
}
