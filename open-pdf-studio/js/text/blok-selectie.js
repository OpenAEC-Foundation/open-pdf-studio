// ── Blokselectie en "Kopieer als tabel" (#1448) ──
//
// Zonder DOM, zodat het onder node te toetsen is. blok-selectie-dom.js meet de
// tekstlaag en levert "fragmenten": stukken tekst met hun vak in schermpixels
// (client-ruimte, zoals de gebruiker de pagina ziet, dus ook op een /Rotate-
// blad en bij elke zoom). Hier staat wat daarna met die fragmenten gebeurt:
//  - welke tekens binnen de sleeprechthoek vallen (het midden telt);
//  - de tekst in leesvolgorde, een regel per regel;
//  - de rijen en kolommen van een tabel, tab-gescheiden tekst en HTML.
//
// De tabelherkenning is die van de Word- en Excel-export (pdf/office-layout.js,
// recoverLayout): rijen op hoogte, cellen op de gaten tussen de woorden, de
// kolommen volgens de rij met de meeste cellen. Er is geen tweede algoritme;
// alleen de samenvoeging van een afgebroken cel (hieronder) komt erbij.

import { recoverLayout, spreadsheetNumber, spreadsheetCurrency } from '../pdf/office-layout.js';

/** Een rechthoek uit twee hoekpunten, ongeacht de sleeprichting. */
export function normaliseerRechthoek(x1, y1, x2, y2) {
  return { left: Math.min(x1, x2), top: Math.min(y1, y2), right: Math.max(x1, x2), bottom: Math.max(y1, y2) };
}

/** Ligt het punt in de rechthoek (randen inbegrepen)? */
export function middenBinnen(x, y, r) {
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

/** Raken twee rechthoeken elkaar? */
export function rechthoekenRaken(a, b) {
  return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top;
}

/** Ligt rechthoek `a` helemaal in `b`? */
export function rechthoekBinnen(a, b) {
  return a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom;
}

/**
 * De reeksen opeenvolgende tekens van één span waarvan het midden in de
 * rechthoek ligt, als halfopen [begin, eind)-paren. Tekens zonder meetbaar
 * midden (null) breken een reeks niet; witruimte aan de uiteinden wordt
 * weggelaten.
 * @param {string} tekst
 * @param {Array<{x:number,y:number}|null>} middens  per teken
 * @param {{left:number,top:number,right:number,bottom:number}} rechthoek
 * @returns {Array<[number, number]>}
 */
export function tekenReeksenBinnen(tekst, middens, rechthoek) {
  const reeksen = [];
  let begin = -1;
  const sluit = (eind) => {
    if (begin < 0) return;
    let a = begin, b = eind;
    while (a < b && /\s/.test(tekst[a])) a++;
    while (b > a && /\s/.test(tekst[b - 1])) b--;
    if (b > a) reeksen.push([a, b]);
    begin = -1;
  };
  for (let i = 0; i < tekst.length; i++) {
    const m = middens[i];
    const binnen = m ? middenBinnen(m.x, m.y, rechthoek) : (begin >= 0 && /\s/.test(tekst[i]));
    if (binnen) { if (begin < 0) begin = i; } else sluit(i);
  }
  sluit(tekst.length);
  return reeksen;
}

/** Fragmenten (schermpixels) naar vakken in paginapunten, zoals recoverLayout ze wil. */
export function vakkenUitFragmenten(fragmenten, zoom = 1) {
  const z = zoom > 0 ? zoom : 1;
  return (fragmenten || [])
    .filter((f) => f && typeof f.text === 'string' && f.text.trim())
    .map((f) => ({
      text: f.text, x: f.left / z, y: f.top / z,
      width: Math.max(0.01, (f.right - f.left) / z), height: Math.max(0.01, (f.bottom - f.top) / z),
    }));
}

/** De tekst in leesvolgorde, een regel per regel. Cellen op één regel staan met twee spaties ertussen. */
export function blokRegels(fragmenten, zoom = 1) {
  const regels = [];
  for (const blok of recoverLayout(vakkenUitFragmenten(fragmenten, zoom))) {
    if (blok.type === 'table') for (const rij of blok.rows) regels.push(rij.filter(Boolean).join('  '));
    else regels.push(blok.text);
  }
  return regels;
}

export function blokTekst(fragmenten, zoom = 1) {
  return blokRegels(fragmenten, zoom).join('\n');
}

// Een afgebroken cel: een regel met maar één gevulde cel, onder een gegevensrij
// waarvan dezelfde kolom gevuld is, op regelafstand. Verder is het een nieuwe rij.
const REGELAFSTAND = 0.5; // van de regelhoogte

function voegAfgebrokenSamen(rijen, meta) {
  const uit = [];
  const uitMeta = [];
  rijen.forEach((rij, i) => {
    const m = meta[i];
    const vorige = uit.at(-1);
    const vorigeMeta = uitMeta.at(-1);
    const gevuld = rij.map((c, k) => (c ? k : -1)).filter((k) => k >= 0);
    if (vorige && m && vorigeMeta && gevuld.length === 1) {
      const k = gevuld[0];
      const vorigGevuld = vorige.filter(Boolean).length;
      const gat = m.y - vorigeMeta.bottom;
      if (vorige[k] && vorigGevuld >= 2 && gat <= Math.max(m.height, vorigeMeta.height) * REGELAFSTAND) {
        vorige[k] += `${/-$/.test(vorige[k]) ? '' : ' '}${rij[k]}`;
        vorigeMeta.bottom = Math.max(vorigeMeta.bottom, m.bottom);
        return;
      }
    }
    uit.push(rij.slice());
    uitMeta.push(m ? { ...m } : null);
  });
  return uit;
}

/**
 * De rijen en kolommen van de fragmenten. Elke rij heeft evenveel cellen;
 * een lege cel is ''. Tekst buiten een tabel (een kop) komt als rij met alleen
 * de eerste cel.
 * @returns {string[][]}
 */
export function tabelRijen(fragmenten, zoom = 1) {
  const blokken = recoverLayout(vakkenUitFragmenten(fragmenten, zoom), { meta: true });
  const rijen = [];
  const meta = [];
  for (const blok of blokken) {
    if (blok.type === 'table') {
      blok.rows.forEach((r, i) => { rijen.push(r.slice()); meta.push(blok.meta?.[i] || null); });
    } else {
      // Een enkele regel is voor de herkenning geen tabel, maar haar cellen zijn dat wel.
      const m = blok.meta?.[0] || null;
      rijen.push(m?.cells?.length ? m.cells.slice() : [blok.text]);
      meta.push(m);
    }
  }
  const samen = voegAfgebrokenSamen(rijen, meta);
  const kolommen = samen.reduce((n, r) => Math.max(n, r.length), 0);
  return samen.map((r) => [...r, ...Array(kolommen - r.length).fill('')]);
}

// Een veld dat zo begint leest een spreadsheet als formule; zelfde regel als de
// CSV-export van de opmerkingen (annotations/opmerkingen-export.js, csvVeld):
// een apostrof ervoor houdt het tekst. Een getal zoals "-12,50" blijft zoals
// het staat, want dat is geen formule.
const FORMULE_START = /^[=+\-@\t\r]/;

/** Eén cel als veilige platte tekst: geen tab of regeleinde, geen formule. */
export function celTekst(waarde) {
  let tekst = String(waarde ?? '').replace(/[\t\r\n\v\f\u2028\u2029]+/g, ' ').trim();
  if (FORMULE_START.test(tekst)) {
    const getal = spreadsheetNumber(tekst, '.') !== null || spreadsheetNumber(tekst, ',') !== null
      || spreadsheetCurrency(tekst, '.') !== null || spreadsheetCurrency(tekst, ',') !== null;
    if (!getal) tekst = "'" + tekst;
  }
  return tekst;
}

export function tabelNaarTsv(rijen) {
  return rijen.map((r) => r.map(celTekst).join('\t')).join('\n');
}

export function htmlEscape(tekst) {
  return String(tekst).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function tabelNaarHtml(rijen) {
  const body = rijen.map((r) => `<tr>${r.map((c) => `<td>${htmlEscape(celTekst(c))}</td>`).join('')}</tr>`).join('');
  return `<table><tbody>${body}</tbody></table>`;
}
