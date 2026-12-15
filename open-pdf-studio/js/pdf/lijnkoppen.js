// Lijnkoppen van pijlen naar /LE (ISO 32000 tabel 176) en terug, op één plek
// voor de saver en de loader (zie lijnkoppen.test.mjs).

const NAAR_LE = {
  open: 'OpenArrow',
  closed: 'ClosedArrow',
  diamond: 'Diamond',
  circle: 'Circle',
  // De holle punt van een maat: /LE kent alleen Circle (zie maatKoppenSleutel).
  openCircle: 'Circle',
  square: 'Square',
  slash: 'Slash',
  butt: 'Butt',
  openReversed: 'ROpenArrow',
  closedReversed: 'RClosedArrow',
  // Geen eigen /LE-naam: de dichtstbijzijnde, plus /OPS_LineHeads.
  stealth: 'OpenArrow',
};
const UIT_LE = {
  OpenArrow: 'open',
  ClosedArrow: 'closed',
  Diamond: 'diamond',
  Circle: 'circle',
  Square: 'square',
  Slash: 'slash',
  Butt: 'butt',
  ROpenArrow: 'openReversed',
  RClosedArrow: 'closedReversed',
};
const BEKEND = new Set(['none', ...Object.keys(NAAR_LE)]);

/** /LE-naam (zonder '/') van een kop van de app. */
export function kopNaarLE(kop) {
  return NAAR_LE[kop] || 'None';
}

/**
 * Waarde voor /OPS_LineHeads ('begin,eind'), of null als /LE beide koppen
 * exact vastlegt.
 */
export function koppenSleutel(startHead, endHead) {
  const exact = (k) => !k || k === 'none' || UIT_LE[kopNaarLE(k)] === k;
  return exact(startHead) && exact(endHead) ? null : `${startHead || 'none'},${endHead || 'none'}`;
}

/**
 * /LE-naam (zonder '/') van een kop van een maat. Een maat zonder kop
 * (oud bestand, model zonder startHead) heeft de standaard: een punt.
 */
export function maatKopNaarLE(kop) {
  return kop ? kopNaarLE(kop) : 'Circle';
}

// Wat een lezer van voor /OPS_LineHeads uit /LE van een maat maakt: de
// standaard is de holle punt, /None bestond niet.
const MAAT_ZONDER_SLEUTEL = new Set(['open', 'closed', 'diamond', 'square', 'slash', 'butt',
  'openReversed', 'closedReversed', 'openCircle']);

/**
 * Waarde voor /OPS_LineHeads van een maat ('begin,eind'), of null als /LE de
 * koppen voor een lezer zonder die sleutel al goed vastlegt (de bestanden die
 * de app altijd schreef blijven zo ongewijzigd). Bewaart 'none', 'circle'
 * (gevuld) en 'stealth' exact.
 */
export function maatKoppenSleutel(startHead, endHead) {
  const s = startHead || 'openCircle';
  const e = endHead || 'openCircle';
  return MAAT_ZONDER_SLEUTEL.has(s) && MAAT_ZONDER_SLEUTEL.has(e) ? null : `${s},${e}`;
}

/**
 * De kop van één uiteinde van een maat uit /OPS_LineHeads, of null als de
 * sleutel ontbreekt of niet meer bij /LE past (een ander programma wijzigde
 * /LE): dan telt /LE.
 * @param {string|null|undefined} sleutel  /OPS_LineHeads
 * @param {number} i  0 = begin, 1 = eind
 * @param {string} leNaam  /LE-naam van dat uiteinde, zoals PDF.js hem geeft
 */
export function maatKopUitSleutel(sleutel, i, leNaam) {
  if (typeof sleutel !== 'string') return null;
  const kop = sleutel.split(',')[i]?.trim();
  return BEKEND.has(kop) && kopNaarLE(kop) === (leNaam || 'None') ? kop : null;
}

/**
 * Koppen bij het inlezen. /OPS_LineHeads geldt per uiteinde, en alleen zolang
 * het nog bij /LE past: een ander programma kan /LE wijzigen en deze sleutel
 * laten staan. Anders telt /LE.
 * @param {string[]} le  /LE-namen zoals PDF.js ze geeft
 * @param {string|null|undefined} sleutel  /OPS_LineHeads
 */
export function koppenUitBestand(le, sleutel) {
  const uitLe = { startHead: UIT_LE[le?.[0]] || 'none', endHead: UIT_LE[le?.[1]] || 'none' };
  if (typeof sleutel !== 'string') return uitLe;
  const koppen = sleutel.split(',').map((s) => s.trim());
  const kies = (i) => (BEKEND.has(koppen[i]) && kopNaarLE(koppen[i]) === (le?.[i] || 'None') ? koppen[i] : null);
  return { startHead: kies(0) || uitLe.startHead, endHead: kies(1) || uitLe.endHead };
}

// ── Lint en eigenschappenpaneel ───────────────────────────────────────────

/**
 * Typen waarvan het lint (Start/Einde) en het eigenschappenpaneel de koppen
 * instellen: de typen die ze ook tekenen en opslaan. Een gewone lijn tekent
 * geen koppen, maatlijnen hebben hun eigen koppen en voorkeuren.
 */
export const LINT_LIJNKOP_TYPES = new Set(['arrow', 'splineArrow', 'callout']);

export function lintZetLijnkoppen(type) {
  return LINT_LIJNKOP_TYPES.has(type);
}

/**
 * Whether the ribbon and the properties panel set line endings on this
 * annotation: the types above, and a text box that has leaders (#1349). A
 * text box without a leader has no line to end.
 */
export function zetLijnkoppen(ann) {
  if (!ann) return false;
  if (LINT_LIJNKOP_TYPES.has(ann.type)) return true;
  return ann.type === 'textbox' && Array.isArray(ann.leaders) && ann.leaders.length > 0;
}

/**
 * Maatlijnen en omtrekken hebben eigen koppen (Eigenschappen: "Lijneinden").
 * Het lint (Start/Einde) stelt ze op een geselecteerde maat ook in (#1443).
 */
export const MAAT_KOPPEN_TYPES = new Set(['measureDistance', 'measurePerimeter']);

export function maatKoppen(ann) {
  return !!ann && MAAT_KOPPEN_TYPES.has(ann.type);
}

/** De koppen van een maat of omtrek zoals het scherm ze tekent (zonder eigen kop: de standaard van het type). */
export function maatKoppenVan(ann) {
  const maat = ann?.type === 'measureDistance';
  return {
    startHead: ann?.startHead || (maat ? 'openCircle' : 'none'),
    endHead: ann?.endHead || (maat ? 'openCircle' : 'open'),
  };
}

/**
 * De koppen en kopgrootte zoals het scherm ze tekent: die van de annotatie,
 * anders de standaard van het type (een callout of de aanhaallijn van een
 * tekstvak: dichte punt van 7, een pijl: open punt van 8).
 */
export function koppenVan(ann) {
  const vak = ann?.type === 'callout' || ann?.type === 'textbox';
  return {
    startHead: ann?.startHead || 'none',
    endHead: ann?.endHead || (vak ? 'closed' : 'open'),
    headSize: ann?.headSize || (vak ? 7 : 8),
  };
}

// ── Aanhaallijnen van een tekstvak en vertakkingen van een callout (#1349) ──
// Een tekstvak kan aanhaallijnen hebben (`leaders`), een callout extra
// aanhaallijnen naast zijn eigen. Ze volgen de koppen van hun vak: End op de
// punt, Start waar de lijn het tekstvak verlaat. Een vertakking (`anchorNode`)
// begint op een andere aanhaallijn of op een hoek en heeft daar geen kop.

/**
 * The line endings of one leader of a text box, or one branch of a callout.
 * @param {object} ann  the text box or callout
 * @param {object} [leader]  the leader; `endStyle: 'circle'` is the round end
 *   of a file from before a box had line endings of its own, `anchorNode`
 *   the node a branch starts from
 * @returns {{startHead:string, endHead:string, headSize:number, hol:boolean, oudRondje:boolean}}
 *   oudRondje: draw the round end of before (a filled dot of radius 4 on the
 *   tip) and no end head; only while the box has no line endings of its own
 */
export function leiderKoppen(ann, leader) {
  const k = koppenVan(ann);
  const oudRondje = !heeftEigenKoppen(ann) && leader?.endStyle === 'circle';
  return {
    startHead: leader?.anchorNode ? 'none' : k.startHead,
    endHead: oudRondje ? 'none' : k.endHead,
    headSize: k.headSize,
    hol: ann?.headFill === false,
    oudRondje,
  };
}

/** Whether a text box carries line endings of its own (set in the app or read from a file). */
export function heeftEigenKoppen(ann) {
  return !!(ann && (ann.startHead || ann.endHead || ann.headSize));
}

/**
 * A leader in the file: /LE (two names without '/') for the heads this
 * leader shows, and for a text box with line endings of its own
 * /OPS_LineHeads ('start,end' of the box) and /OPS_HeadSize. By the own keys
 * the loader tells such a leader from one of before, and reads what /LE
 * cannot say: the exact style, the size, and the Start of the box on a branch.
 * @returns {{le: string[], sleutel: string|null, kopgrootte: number|null}}
 */
export function leiderKoppenNaarBestand(ann, leader) {
  const koppen = leiderKoppen(ann, leader);
  if (koppen.oudRondje) return { le: ['None', 'Circle'], sleutel: null, kopgrootte: null };
  const eigen = ann?.type === 'textbox' && heeftEigenKoppen(ann);
  const k = koppenVan(ann);
  return {
    le: [kopNaarLE(koppen.startHead), kopNaarLE(koppen.endHead)],
    sleutel: eigen ? `${k.startHead},${k.endHead}` : null,
    kopgrootte: eigen ? k.headSize : null,
  };
}

/**
 * The line endings a leader in the file gives to its text box, or null for a
 * leader of before (no /OPS_LineHeads): then the box keeps its defaults.
 * Each end follows the own key while that still fits /LE (another program
 * can change /LE and leave the key). A branch has no head at its start, so
 * there the key alone says what the box has.
 * @param {string[]} le  /LE as PDF.js gives it
 * @param {string|null|undefined} sleutel  /OPS_LineHeads
 * @param {number|undefined} kopgrootte  /OPS_HeadSize
 * @param {{tak?: boolean}} [opties]  tak: the leader is a branch (/OPS_LeaderAnchor)
 */
export function leiderKoppenUitBestand(le, sleutel, kopgrootte, { tak = false } = {}) {
  if (typeof sleutel !== 'string') return null;
  const uitLe = koppenUitBestand(le, sleutel);
  const start = sleutel.split(',')[0].trim();
  return {
    startHead: tak ? (BEKEND.has(start) ? start : 'none') : uitLe.startHead,
    endHead: uitLe.endHead,
    ...(kopgrootte > 0 ? { headSize: kopgrootte } : {}),
  };
}

// ── Callout (FreeText met /CL) ────────────────────────────────────────────
// Bij een FreeText is /LE één naam, voor het eerste punt van /CL: de punt
// (ISO 32000-1, tabel 174). Voor de kop aan de kant van het tekstvak bestaat
// geen standaardsleutel; beide koppen gaan daarom ook in /OPS_LineHeads.

/** /LE (naam zonder '/') en /OPS_LineHeads van een callout. */
export function calloutKoppenNaarBestand(startHead, endHead) {
  return { le: kopNaarLE(endHead), sleutel: `${startHead || 'none'},${endHead || 'none'}` };
}

/**
 * Koppen van een callout bij het inlezen.
 * @param {string|string[]|undefined} le  /LE: een naam, of (ander programma) een rij namen
 * @param {string|null|undefined} sleutel  /OPS_LineHeads
 * @param {{eigenBestand?: boolean}} opties  eigenBestand: de app schreef de
 *   callout (/OPS_Rotation). Zonder /OPS_LineHeads is dat een bestand van vóór
 *   #612: /LE was toen altijd /OpenArrow, het scherm toonde een dichte punt.
 */
export function calloutKoppenUitBestand(le, sleutel, { eigenBestand = false } = {}) {
  const naam = (Array.isArray(le) ? le[0] : le) || 'None';
  const uitLe = UIT_LE[naam] || 'none';
  if (typeof sleutel !== 'string') {
    return { startHead: 'none', endHead: eigenBestand && naam === 'OpenArrow' ? 'closed' : uitLe };
  }
  const [start, eind] = sleutel.split(',').map((s) => s.trim());
  return {
    // Het tekstvak-einde heeft geen /LE om tegen te toetsen.
    startHead: BEKEND.has(start) ? start : 'none',
    // De punt alleen zolang hij nog bij /LE past (een ander programma kan
    // /LE wijzigen en deze sleutel laten staan).
    endHead: BEKEND.has(eind) && kopNaarLE(eind) === naam ? eind : uitLe,
  };
}
