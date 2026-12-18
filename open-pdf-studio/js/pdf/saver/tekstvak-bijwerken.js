// A text box or callout that an earlier version of the app saved, brought up
// to what other PDF editors read (see ../tekstvak-interop.js).
//
// An annotation the user did not change keeps its dictionary on save
// (bron-behoud.js). A text box from before the app wrote the border colour in
// /DA and the direction of the text in /Rotate would so keep turning its text
// and losing its border colour in another editor until somebody changed it.
// Here only the standard keys are added, from what the file itself says:
//
// - /DA   the colour the appearance strokes the box or the callout line with;
//         the font and size stay. Nothing stroked: /DA stays as it is.
// - /DS   text-align, when /Q gives an alignment.
// - /Rotate  from /OPS_Rotation and the rotation of the page.
// - /OPS_APSum  the checksum of the appearance that is there.
//
// And the border colour moves from /IC to the app's own /OPS_BorderColor:
// /IC is the interior colour of a line or shape, and a program that applies
// it to a FreeText fills the box with the border colour. That move does not
// depend on the appearance, so it also happens for a text box that already
// has its checksum.
//
// The appearance, /Rect and every other key stay as they are, so nothing
// changes on screen or in a viewer.
//
// Only pdf-lib: also testable in node.

import { PDFName, PDFDict, PDFArray, PDFNumber, PDFString, PDFHexString, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { tekstvakRotate, apSom, apSomUitBestand, apSomKomtOvereen, randkleurVoorTekst, TEKSTVAK_RANDSLEUTEL } from '../tekstvak-interop.js';
import { lijnkleurUitAp } from '../loader/ap-lijnkleur.js';
import { pdfTextString } from './pdf-text.js';

const N = (n) => PDFName.of(n);
const tekstVan = (o) => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : null);
const getallen = (o) => (o instanceof PDFArray ? o.asArray().map((v) => (v instanceof PDFNumber ? v.asNumber() : NaN)) : null);
// A colour operator of /DA with its operands.
const KLEUR_OP = /(?:-?\d*\.?\d+\s+){1,4}(?:rg|RG|g|G|k|K)(?=\s|$)\s*/g;

/**
 * The decoded appearance of a FreeText the app wrote: /BBox with a /Matrix
 * that moves its corner to the origin. Null for any other appearance.
 */
function eigenAppearance(context, dict) {
  const ap = context.lookup(dict.get(N('AP')));
  const stroom = ap instanceof PDFDict ? context.lookup(ap.get(N('N'))) : null;
  if (!(stroom instanceof PDFRawStream)) return null;
  const bbox = getallen(context.lookup(stroom.dict.get(N('BBox'))));
  const matrix = getallen(context.lookup(stroom.dict.get(N('Matrix'))));
  if (!bbox || bbox.length < 4 || !matrix || matrix.length < 6) return null;
  const dicht = (a, b) => Math.abs(a - b) < 0.01;
  if (!(dicht(matrix[0], 1) && dicht(matrix[1], 0) && dicht(matrix[2], 0) && dicht(matrix[3], 1)
      && dicht(matrix[4], -bbox[0]) && dicht(matrix[5], -bbox[1]))) return null;
  try { return decodePDFRawStream(stroom).decode(); } catch { return null; }
}

/**
 * Bring a FreeText dictionary of an earlier version of the app up to date,
 * in place: the border colour out of /IC, and the standard keys added.
 * @param {import('pdf-lib').PDFContext} context
 * @param {PDFDict} dict
 * @param {number} paginaRotatie  /Rotate of the page
 * @returns {boolean} whether the dictionary changed
 */
export function werkOudTekstvakBij(context, dict, paginaRotatie) {
  if (!(dict instanceof PDFDict) || dict.get(N('Subtype'))?.toString() !== '/FreeText') return false;
  // Only a text box the app wrote: it always carries /OPS_Rotation.
  const rotatie = context.lookup(dict.get(N('OPS_Rotation')));
  if (!(rotatie instanceof PDFNumber)) return false;
  const verplaatst = verplaatsRandkleur(dict);
  const ingekort = zetSomInBereik(context, dict);
  const aangevuld = vulStandaardSleutelsAan(context, dict, paginaRotatie, rotatie);
  return verplaatst || ingekort || aangevuld;
}

/**
 * A checksum of 32 bits, as a build before this wrote it, back into the range
 * of an integer in a PDF file (see apSom).
 */
function zetSomInBereik(context, dict) {
  const som = context.lookup(dict.get(N('OPS_APSum')));
  if (!(som instanceof PDFNumber)) return false;
  let inBereik = apSomUitBestand(som.asNumber());
  // #1520: oudere saves berekenden de checksum vóór de eigen dekkingskop.
  // Herstel ook een ongewijzigd behouden vak, zonder zijn appearance te herschrijven.
  const bytes = eigenAppearance(context, dict);
  if (bytes && apSomKomtOvereen(bytes, inBereik)) inBereik = apSom(bytes);
  if (inBereik === null || inBereik === som.asNumber()) return false;
  dict.set(N('OPS_APSum'), context.obj(inBereik));
  return true;
}

/** The border colour from /IC to the app's own key. */
function verplaatsRandkleur(dict) {
  const ic = dict.get(N('IC'));
  if (ic === undefined) return false;
  if (dict.get(N(TEKSTVAK_RANDSLEUTEL)) === undefined) dict.set(N(TEKSTVAK_RANDSLEUTEL), ic);
  dict.delete(N('IC'));
  return true;
}

/** The standard keys and the checksum, for a text box from before /OPS_APSum. */
function vulStandaardSleutelsAan(context, dict, paginaRotatie, rotatie) {
  if (dict.get(N('OPS_APSum')) !== undefined) return false;
  const bytes = eigenAppearance(context, dict);
  if (!bytes) return false;

  // /DA: the colour of the border and the callout line, as the appearance has it.
  const da = tekstVan(context.lookup(dict.get(N('DA'))));
  const ds = tekstVan(context.lookup(dict.get(N('DS'))));
  const lijn = randkleurVoorTekst(new TextDecoder().decode(bytes), lijnkleurUitAp);
  // The text colour leaves /DA, so /DS has to carry it; and /DA is written as
  // a literal string, without escapes.
  if (lijn && da && !/[()\\]/.test(da) && ds && /(^|[;\s])color\s*:/i.test(ds)) {
    const k = [1, 3, 5].map((i) => Math.round((parseInt(lijn.slice(i, i + 2), 16) / 255) * 1e4) / 1e4).join(' ');
    dict.set(N('DA'), PDFString.of(`${k} RG ${k} rg ${da.replace(KLEUR_OP, '').trim()}`));
  }

  // /DS: the alignment of /Q.
  const q = context.lookup(dict.get(N('Q')));
  const uitlijning = q instanceof PDFNumber ? { 1: 'center', 2: 'right' }[q.asNumber()] : null;
  if (uitlijning && ds && !/text-align\s*:/i.test(ds)) {
    dict.set(N('DS'), pdfTextString(`${ds}${ds.trim().endsWith(';') ? '' : ';'}text-align:${uitlijning};`));
  }

  const rotate = tekstvakRotate(paginaRotatie, rotatie.asNumber());
  if (rotate) dict.set(N('Rotate'), context.obj(rotate));
  else dict.delete(N('Rotate'));

  dict.set(N('OPS_APSum'), context.obj(apSom(bytes)));
  return true;
}
