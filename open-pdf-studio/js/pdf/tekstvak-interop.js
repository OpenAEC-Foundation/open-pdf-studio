// The dictionary of a text box, callout or typewriter text (a FreeText
// annotation) as other PDF editors read it.
//
// The appearance stream is what every viewer paints. An editor rebuilds that
// appearance from the dictionary as soon as the user touches the annotation,
// so the dictionary has to say the same as the appearance. What the keys mean
// (ISO 32000-1, 12.5.6.6 and table 174, and what other editors write in
// practice):
//
// - /C   the background of the box. Absent: no fill.
// - /DA  the default appearance. Its colour is the colour of the border and
//        of the callout line; the text colour is in /DS (and /RC).
// - /DS  the default style of the text: font, size, colour, alignment.
// - /BS  width and dash of the border, /RD the box inside /Rect, /CL the
//        callout line (tip, knee, box), /LE the ending at the tip, /Q the
//        alignment.
// - /Rotate  how far the text is turned, counter-clockwise in the space of
//        the unrotated page, in steps of 90. On a page that is itself
//        rotated, upright text therefore has /Rotate equal to the page's.
//
// The app keeps what the standard keys cannot say in keys of its own
// (/OPS_Rotation for any angle, /OPS_BorderColor, /OPS_NoStroke ...). Those
// describe the appearance the app wrote. Once another editor has rebuilt the
// appearance they may be out of date; /OPS_APSum tells whether the appearance
// is still the one the app wrote.
//
// Earlier versions kept the border colour in /IC. That is a standard key:
// the interior colour of a line, square, circle, polygon or polyline. A
// program that applies it to a FreeText fills the box with the border
// colour, so a FreeText no longer gets /IC; the loader still reads it from
// files of before.
//
// Pure: no pdf-lib, no DOM, no app state.

/** The app's own key for the border colour of a FreeText: [r g b], 0..1. */
export const TEKSTVAK_RANDSLEUTEL = 'OPS_BorderColor';

const mod360 = (v) => ((v % 360) + 360) % 360;

/**
 * /Rotate of a FreeText: the direction of its text, counter-clockwise in
 * unrotated page space, as the nearest quarter turn.
 * @param {number} paginaRotatie  /Rotate of the page
 * @param {number} rotatie  rotation of the box on screen (clockwise)
 * @returns {0|90|180|270}
 */
export function tekstvakRotate(paginaRotatie, rotatie) {
  const hoek = mod360((Number(paginaRotatie) || 0) - (Number(rotatie) || 0));
  return mod360(Math.round(hoek / 90) * 90);
}

/**
 * The colour operators of /DA.
 * @param {number[]|null} lijnkleur  [r, g, b] (0..1) of the border and the
 *   callout line, or null when there is neither
 * @param {number[]} tekstkleur  [r, g, b] (0..1)
 * @returns {string} e.g. `1 0 0 RG 1 0 0 rg`
 */
export function daKleuren(lijnkleur, tekstkleur) {
  if (!lijnkleur) return `${tekstkleur.join(' ')} rg`;
  const k = lijnkleur.join(' ');
  // Non-stroking is where other editors look; stroking says the same for a
  // reader that takes the border from the stroking colour.
  return `${k} RG ${k} rg`;
}

const SOM_BEREIK = 0x80000000;

/**
 * Checksum of an appearance stream (FNV-1a over its bytes), as a number of
 * 31 bits: an integer in a PDF file goes up to 2^31 - 1, and a program that
 * reads a larger one may wrap or round it.
 * @param {string|Uint8Array} inhoud  the decoded content stream
 * @returns {number} 0 .. 2^31 - 1
 */
export function apSom(inhoud) {
  let h = 0x811c9dc5;
  const n = inhoud.length;
  const tekst = typeof inhoud === 'string';
  for (let i = 0; i < n; i++) {
    h ^= tekst ? inhoud.charCodeAt(i) & 0xff : inhoud[i];
    h = Math.imul(h, 0x01000193);
  }
  return h & 0x7fffffff;
}

/**
 * /OPS_APSum as apSom gives it. A build before this wrote the full 32 bits;
 * such a value, also after another program wrapped it to a negative number,
 * is the same checksum.
 * @param {number} opgeslagen  the value in the file
 * @returns {number|null} 0 .. 2^31 - 1, or null when it is no whole number
 */
export function apSomUitBestand(opgeslagen) {
  if (!Number.isInteger(opgeslagen)) return null;
  return ((opgeslagen % SOM_BEREIK) + SOM_BEREIK) % SOM_BEREIK;
}

/** Herken ook saves van vóór #1520: alleen de eigen dekkingskop ontbrak
 * in de checksum. De volledige resterende inhoud moet exact overeenkomen;
 * een door een andere editor gewijzigde appearance blijft ongeldig. */
export function apSomKomtOvereen(inhoud, opgeslagen) {
  const som = apSomUitBestand(opgeslagen);
  if (som === null || !inhoud) return false;
  if (apSom(inhoud) === som) return true;
  const kop = '/GSo gs\n';
  const tekst = typeof inhoud === 'string';
  if (inhoud.length <= kop.length) return false;
  for (let i = 0; i < kop.length; i++) {
    if ((tekst ? inhoud.charCodeAt(i) : inhoud[i]) !== kop.charCodeAt(i)) return false;
  }
  return apSom(inhoud.slice(kop.length)) === som;
}

const hex2 = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');
function naarHex(delen) {
  const n = delen.map(Number);
  if (!n.length || n.some((v) => !Number.isFinite(v))) return null;
  if (n.length === 1) return `#${hex2(n[0])}${hex2(n[0])}${hex2(n[0])}`;
  if (n.length === 3) return `#${hex2(n[0])}${hex2(n[1])}${hex2(n[2])}`;
  const [c, m, y, k] = n;
  return `#${hex2((1 - c) * (1 - k))}${hex2((1 - m) * (1 - k))}${hex2((1 - y) * (1 - k))}`;
}

const AANTAL = { g: 1, rg: 3, k: 4 };

/**
 * The colours a /DA string sets.
 * @param {string} da
 * @returns {{vul: string|null, lijn: string|null}} `#rrggbb`: the
 *   non-stroking colour (g, rg, k) and the stroking colour (G, RG, K)
 */
export function daKleurenLezen(da) {
  const uit = { vul: null, lijn: null };
  if (typeof da !== 'string') return uit;
  const delen = da.trim().split(/\s+/);
  for (let i = 0; i < delen.length; i++) {
    const n = AANTAL[delen[i].toLowerCase()];
    if (!n || i < n) continue;
    const kleur = naarHex(delen.slice(i - n, i));
    if (!kleur) continue;
    if (delen[i] === delen[i].toLowerCase()) uit.vul = kleur; else uit.lijn = kleur;
  }
  return uit;
}

/** The colour of the border and callout line a /DA string gives, or null. */
export function daLijnkleur(da) {
  const { vul, lijn } = daKleurenLezen(da);
  return lijn || vul;
}

const NAMEN = { black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff' };

/**
 * What a /DS string says about colour and alignment.
 * @param {string} ds
 * @returns {{kleur?: string, textAlign?: 'left'|'center'|'right', textVAlign?: 'top'|'middle'|'bottom'}}
 */
export function dsOpmaakLezen(ds) {
  const uit = {};
  if (typeof ds !== 'string') return uit;
  const kleur = ds.match(/(?:^|[;\s])color\s*:\s*([^;]+)/i);
  if (kleur) {
    const k = kleur[1].trim().toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(k)) uit.kleur = k;
    else if (/^#[0-9a-f]{3}$/.test(k)) uit.kleur = `#${k[1]}${k[1]}${k[2]}${k[2]}${k[3]}${k[3]}`;
    else if (NAMEN[k]) uit.kleur = NAMEN[k];
    else {
      const rgb = k.match(/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/);
      if (rgb) uit.kleur = `#${rgb.slice(1).map((v) => hex2(Number(v) / 255)).join('')}`;
    }
  }
  const lijn = ds.match(/(?:^|[;\s])text-align\s*:\s*([a-z]+)/i);
  if (lijn) {
    const a = lijn[1].toLowerCase();
    if (a === 'left' || a === 'center' || a === 'right') uit.textAlign = a;
  }
  const hoog = ds.match(/(?:^|[;\s])text-valign\s*:\s*([a-z]+)/i);
  if (hoog) {
    const v = hoog[1].toLowerCase();
    if (v === 'top' || v === 'middle' || v === 'bottom') uit.textVAlign = v;
  }
  return uit;
}

/**
 * The stroking colour in effect at the first stroke before the text of an
 * appearance: the border of the box or the callout line. Null when nothing
 * is stroked before the text (a box without border).
 * @param {string} inhoud  the decoded content stream
 * @param {(inhoud: string) => string|null} lijnkleurUitAp
 */
export function randkleurVoorTekst(inhoud, lijnkleurUitAp) {
  if (typeof inhoud !== 'string' || !inhoud) return null;
  const bt = inhoud.search(/(?:^|\s)BT(?=\s|$)/);
  const voor = bt >= 0 ? inhoud.slice(0, bt) : inhoud;
  if (!/(?:^|[\s\]>)])(S|s|B\*?|b\*?)(?=\s|$)/.test(voor)) return null;
  return lijnkleurUitAp(voor);
}
