// Het afdrukdocument van een boek: gekozen hoofdstukken achter elkaar, elk op
// een nieuwe pagina, in zwart op wit ongeacht het leesthema, met de
// aantekeningen als gemarkeerde tekst en genummerde noten onder elk hoofdstuk.
//
// Puur: stelt tekst samen uit al veilig gemaakte stukken (epub-veilig.js).
// Het markeren van de aantekeningen in de hoofdstuktekst gebeurt in de
// weergave (epub-annot-dom.js) op een inert document; hier komt het resultaat
// binnen als HTML.

import { CSP, escapeAttr } from './epub-veilig.js';

/**
 * Welke hoofdstukken (spine-indices) afgedrukt worden.
 * @param {{ bereik: 'boek'|'hoofdstuk'|'reeks', huidig: number, van?: number, tot?: number, aantal: number }} o
 *   `van` en `tot` zijn hoofdstuknummers vanaf 1, zoals de gebruiker ze ziet.
 */
export function kiesHoofdstukken({ bereik, huidig, van = 1, tot = 1, aantal }) {
  const n = Math.max(0, aantal | 0);
  if (n === 0) return [];
  if (bereik === 'hoofdstuk') return [Math.min(Math.max(0, huidig | 0), n - 1)];
  if (bereik === 'reeks') {
    let a = Math.min(Math.max(1, van | 0), n);
    let b = Math.min(Math.max(1, tot | 0), n);
    if (a > b) [a, b] = [b, a];
    return Array.from({ length: b - a + 1 }, (_, i) => a - 1 + i);
  }
  return Array.from({ length: n }, (_, i) => i);
}

/**
 * Nummer de aantekeningen met een notitie per hoofdstuk (1, 2, 3, ... opnieuw
 * per hoofdstuk), in tekstvolgorde.
 * @param {Array<{id: string, start: number, notitie: string, status?: string}>} lijst  aantekeningen van één hoofdstuk
 * @returns {Array<{nr: number, aantekening: object}>}
 */
export function nummerNotities(lijst) {
  return [...lijst]
    .filter((a) => a.notitie && a.status !== 'niet-gevonden')
    .sort((x, y) => x.start - y.start)
    .map((aantekening, i) => ({ nr: i + 1, aantekening }));
}

export const MARGES = { normaal: '20mm', smal: '10mm' };

const MARKERING = { yellow: '#fff1a8', green: '#c8f2c2', blue: '#c4e3ff', pink: '#ffd1e6' };
const LIJN = { yellow: '#d4a900', green: '#2e9e3a', blue: '#1c7ed6', pink: '#d6336c' };

export function drukCss({ marge = 'normaal' } = {}) {
  const m = MARGES[marge] || MARGES.normaal;
  const kleuren = Object.keys(MARKERING).map((k) => `
#druk .epub-ann-${k}.epub-ann-highlight { background-color: ${MARKERING[k]} !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
#druk .epub-ann-${k}.epub-ann-underline { text-decoration: underline !important; text-decoration-color: ${LIJN[k]}; text-decoration-thickness: 2px; }
#druk .epub-ann-${k}.epub-ann-note { border-bottom: 2px dotted ${LIJN[k]}; }`).join('');
  return `
@page { margin: ${m}; }
html, body { background: #ffffff !important; color: #000000 !important; }
body { margin: 0; font-family: serif; font-size: 11pt; line-height: 1.45; }
#druk * { color: #000000 !important; background-color: transparent !important; box-sizing: border-box; }
#druk img, #druk svg { max-width: 100% !important; height: auto; page-break-inside: avoid; break-inside: avoid; }
#druk table { max-width: 100%; }
#druk pre { white-space: pre-wrap; }
#druk h1, #druk h2, #druk h3 { break-after: avoid; page-break-after: avoid; }
#druk .druk-hoofdstuk { overflow-wrap: anywhere; }
#druk .druk-hoofdstuk + .druk-hoofdstuk { break-before: page; page-break-before: always; }
#druk sup.epub-noot { font-size: 0.7em; font-weight: bold; }
#druk .druk-noten { margin-top: 1.5em; padding-top: 0.5em; border-top: 1px solid #000000; font-size: 9.5pt; break-inside: avoid; }
#druk .druk-noten h2 { font-size: 10pt; margin: 0 0 0.3em; }
#druk .druk-noten ol { margin: 0; padding-inline-start: 1.6em; }
#druk .druk-noten blockquote { margin: 0 0 0.2em; font-style: italic; }
${kleuren}
`;
}

/**
 * @param {{
 *   titel: string, taal?: string, rtl?: boolean, marge?: 'normaal'|'smal', notenKop?: string, extraCss?: string,
 *   hoofdstukken: Array<{ kop?: string, lichaam: string, klasse?: string, noten?: Array<{nr: number, citaat: string, notitie: string}> }>
 * }} o
 * @returns {string} een compleet HTML-document
 */
export function maakDrukDocument({ titel, taal = 'en', rtl = false, marge = 'normaal', notenKop = '', hoofdstukken, extraCss = '' }) {
  const delen = hoofdstukken.map((h) => {
    const noten = h.noten && h.noten.length
      ? `<div class="druk-noten">${notenKop ? `<h2>${escapeAttr(notenKop)}</h2>` : ''}<ol>${h.noten.map((n) => `<li value="${n.nr}"><blockquote>${escapeAttr(n.citaat)}</blockquote>${escapeAttr(n.notitie)}</li>`).join('')}</ol></div>`
      : '';
    return `<section class="druk-hoofdstuk"><div class="epub-druk-inhoud${h.klasse ? ` ${escapeAttr(h.klasse)}` : ''}">${h.lichaam}</div>${noten}</section>`;
  });
  const koppen = hoofdstukken.map((h) => h.kop || '').filter(Boolean).join('\n');
  return `<!DOCTYPE html><html lang="${escapeAttr(taal)}"${rtl ? ' dir="rtl"' : ''}><head><meta charset="utf-8">`
    + `<meta http-equiv="Content-Security-Policy" content="${CSP}"><title>${escapeAttr(titel)}</title>`
    + `${koppen}<style>${drukCss({ marge })}${extraCss}</style></head><body><div id="druk">${delen.join('\n')}</div></body></html>`;
}
