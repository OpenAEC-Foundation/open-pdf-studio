// Een meting waarvan /Contents achterbleef (#1585): eerdere versies hielden
// bij het opnieuw opslaan de oude /Contents vast als alleen de meettekst
// veranderde (na een andere schaal of een versleept punt). De appearance die
// de app toen schreef, toont wel de juiste waarde.
//
// Die waarde wint alleen als alles wijst op een eigen, achtergebleven tekst:
// - de annotatie is een meting van de app (/OPS_Subtype);
// - /M heeft de schrijfwijze van de app (UTC met 'Z'): een ander programma dat
//   /Contents aanpast, zet er zijn eigen tijdstip bij;
// - /Contents en de getekende tekst zijn allebei een meetwaarde (getal met
//   eventueel een eenheid) en verschillen;
// - nergens in de appearance staat de tekst van /Contents.
// Elke andere /Contents blijft zoals hij is.
//
// Puur: geen app-imports.

const EENHEID = '(?:(?:mm|cm|dm|km|m|in|inch|ft|yd|mi|pt|px|µm|nm)(?:²|\\^2)?|ha|ac|acres?|°|\'|")';
const METING = new RegExp(`^\\s*[-+]?\\d[\\d.,\\s'"/-]*?\\s*${EENHEID}?\\s*$`);
const OPPERVLAKTE = /(?:²|\^2|\bha|\bac|\bacres?)\s*$/;
const SOORTEN = new Set(['measureDistance', 'measureArea', 'measurePerimeter']);

/** De getekende teksten ('(…) Tj') van een appearance-stroom, in volgorde. */
export function tekstenUitAp(inhoud) {
  const uit = [];
  const re = /\(((?:\\[\s\S]|[^\\)])*)\)\s*Tj/g;
  const windows = new TextDecoder('windows-1252');
  for (let m = re.exec(inhoud || ''); m; m = re.exec(inhoud)) {
    const bytes = [];
    const s = m[1];
    for (let i = 0; i < s.length; i++) {
      if (s[i] !== '\\') { bytes.push(s.charCodeAt(i) & 0xff); continue; }
      const octaal = /^[0-7]{1,3}/.exec(s.slice(i + 1, i + 4));
      if (octaal) { bytes.push(parseInt(octaal[0], 8) & 0xff); i += octaal[0].length; }
      else bytes.push(s.charCodeAt(++i) & 0xff);
    }
    uit.push(windows.decode(new Uint8Array(bytes)));
  }
  return uit;
}

// /Contents hoort bij de getekende tekst: gelijk, of dezelfde tekst met de
// eenheid erachter (meetContents), of zonder de omtrek van het label.
function hoortBij(contents, getekend) {
  const c = contents.trim();
  for (const deel of [getekend, getekend.split(' · ')[0]]) {
    const t = deel.trim();
    if (c === t) return true;
    if (c.startsWith(t) && /^\s+[^\d\s]+$/.test(c.slice(t.length))) return true;
  }
  return false;
}

/**
 * De tekst die in de plaats van een achtergebleven /Contents komt, of null.
 * @param {object} gegevens
 * @param {string} gegevens.soort     /OPS_Subtype
 * @param {string} gegevens.contents  /Contents
 * @param {string} [gegevens.eigen]   /OPS_MeasureText (maat zonder eenheid)
 * @param {string} gegevens.m         /M
 * @param {string[]} gegevens.teksten getekende teksten van /AP /N
 */
export function verouderdeMeettekst({ soort, contents, eigen, m, teksten }) {
  if (!SOORTEN.has(soort) || typeof contents !== 'string' || !METING.test(contents)) return null;
  if (typeof m !== 'string' || !m.endsWith('Z') || !teksten?.length) return null;
  if (teksten.some((t) => hoortBij(contents, t))) return null;
  // Bij een meetvlak is het label de eerste getekende tekst; de rest zijn zijdematen.
  const getekend = teksten[0].split(' · ')[0];
  if (soort === 'measureArea' && OPPERVLAKTE.test(contents) !== OPPERVLAKTE.test(getekend)) return null;
  if (typeof eigen === 'string' && eigen) return eigen === getekend ? eigen : null;
  return METING.test(getekend) ? getekend : null;
}
