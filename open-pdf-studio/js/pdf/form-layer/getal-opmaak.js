// Getalopmaak van een formulierveld (#1442).
//
// Een veld voor een bedrag of percentage draagt zijn opmaak als opmaakactie
// (/AA /F): een korte tekst met één standaardaanroep, bijvoorbeeld
// `AFNumber_Format(2, 0, 0, 0, "$", true);`. De app voert nooit tekst uit een
// document uit. Hier wordt die tekst alleen vergeleken met een vast patroon
// voor precies die aanroep (en `AFPercent_Format`); alles anders (extra
// opdrachten, andere functies, geneste aanroepen, ontsnapte tekens) wordt
// genegeerd. De opmaak zelf is eigen code.
//
// Betekenis van de argumenten en van de scheidingsstijlen volgens de
// scriptingimplementatie van PDF.js (pdf.sandbox.mjs, `AFNumber_Format` en
// `printf` met `%,<stijl>.<n>f`):
//   stijl 0: 1,234.56   stijl 1: 1234.56   stijl 2: 1.234,56
//   stijl 3: 1234,56    stijl 4: 1'234.56
// Negatieve stijl: 0 minteken, 1 minteken (rood), 2 haakjes, 3 haakjes (rood).
// De kleur van een negatief getal wordt hier niet overgenomen.

const MAX_DECIMALEN = 20;
const GROEPSTEKEN = { 0: ',', 1: '', 2: '.', 3: '', 4: "'" };
const DECIMAALTEKEN = { 0: '.', 1: '.', 2: ',', 3: ',', 4: '.' };

const GETAL = String.raw`(\d{1,3})`;
const STRING_ARG = String.raw`(?:"([^"'\\\r\n]{0,16})"|'([^"'\\\r\n]{0,16})')`;
const NUMBER_FORMAT = new RegExp(
  String.raw`^\s*AFNumber_Format\(\s*${GETAL}\s*,\s*${GETAL}\s*,\s*${GETAL}\s*,\s*${GETAL}\s*,\s*${STRING_ARG}\s*,\s*(true|false)\s*\)\s*;?\s*$`,
);
const PERCENT_FORMAT = new RegExp(
  String.raw`^\s*AFPercent_Format\(\s*${GETAL}\s*,\s*${GETAL}\s*(?:,\s*(true|false)\s*)?\)\s*;?\s*$`,
);

/**
 * De opmaak uit de tekst van een opmaakactie, of `null` als de tekst niet
 * precies één ondersteunde aanroep is.
 * @param {unknown} tekst
 * @returns {null | { soort: 'getal' | 'percentage', decimalen: number, scheiding: number,
 *   negatief: number, valuta: string, valutaVoor: boolean }}
 */
export function leesOpmaakScript(tekst) {
  if (typeof tekst !== 'string' || tekst.length > 300) return null;
  let m = NUMBER_FORMAT.exec(tekst);
  if (m) {
    const decimalen = Number(m[1]);
    const scheiding = Number(m[2]);
    const negatief = Number(m[3]);
    if (decimalen > MAX_DECIMALEN || scheiding > 4 || negatief > 3) return null;
    return {
      soort: 'getal', decimalen, scheiding, negatief,
      valuta: m[5] ?? m[6] ?? '', valutaVoor: m[7] === 'true',
    };
  }
  m = PERCENT_FORMAT.exec(tekst);
  if (m) {
    const decimalen = Number(m[1]);
    const scheiding = Number(m[2]);
    if (decimalen > MAX_DECIMALEN || scheiding > 4) return null;
    return {
      soort: 'percentage', decimalen, scheiding, negatief: 0,
      valuta: '', valutaVoor: m[3] === 'true',
    };
  }
  return null;
}

const ontsnap = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * De waarde van een tekst als getal, of `null`. Herkent zowel wat de
 * toetsaanslagregel toestaat (`1234.5`, bij stijl 2 en 3 `1234,5`) als de al
 * opgemaakte tekst (`$1,234.00`, `(1.234,00)`, `12,5%`).
 */
export function leesGetal(tekst, opmaak) {
  let t = String(tekst ?? '').trim();
  if (!t) return null;
  let negatief = false;
  if (t.startsWith('(') && t.endsWith(')')) {
    negatief = true;
    t = t.slice(1, -1).trim();
  }
  let tekenGezien = negatief;
  const teken = () => {
    if (!tekenGezien && (t[0] === '-' || t[0] === '+')) {
      tekenGezien = true;
      if (t[0] === '-') negatief = !negatief;
      t = t.slice(1).trim();
    }
  };
  teken();
  const valuta = opmaak.valuta.trim();
  if (valuta) {
    if (t.startsWith(valuta)) t = t.slice(valuta.length).trim();
    else if (t.endsWith(valuta)) t = t.slice(0, -valuta.length).trim();
    teken();
  }
  let procent = false;
  if (opmaak.soort === 'percentage') {
    if (t.startsWith('%')) { procent = true; t = t.slice(1).trim(); }
    else if (t.endsWith('%')) { procent = true; t = t.slice(0, -1).trim(); }
    teken();
  }
  const d = DECIMAALTEKEN[opmaak.scheiding];
  const g = GROEPSTEKEN[opmaak.scheiding];
  const D = ontsnap(d);
  let schoon;
  if (new RegExp(`^(\\d+(${D}\\d*)?|${D}\\d+)$`).test(t)) {
    schoon = t;
  } else if (g) {
    const G = ontsnap(g);
    if (!new RegExp(`^\\d{1,3}(${G}\\d{3})+(${D}\\d*)?$`).test(t)) return null;
    schoon = t.split(g).join('');
  } else {
    return null;
  }
  let n = parseFloat(schoon.replace(d, '.'));
  if (!Number.isFinite(n)) return null;
  if (procent) n = Number((n / 100).toPrecision(12));
  return negatief ? -n : n;
}

function groepeer(cijfers, opmaak) {
  const [heel, deel] = cijfers.split('.');
  const g = GROEPSTEKEN[opmaak.scheiding];
  const heelTekst = g ? heel.replace(/\B(?=(\d{3})+(?!\d))/g, g) : heel;
  return deel === undefined ? heelTekst : heelTekst + DECIMAALTEKEN[opmaak.scheiding] + deel;
}

/** Een getal als opgemaakte tekst, of `null` bij een getal buiten bereik. */
export function maakOpgemaaktGetal(n, opmaak) {
  if (!Number.isFinite(n)) return null;
  const waarde = opmaak.soort === 'percentage' ? n * 100 : n;
  if (Math.abs(waarde) >= 1e15) return null;
  const afgerond = Math.abs(waarde).toFixed(opmaak.decimalen);
  const negatief = waarde < 0 && /[1-9]/.test(afgerond);
  let tekst = groepeer(afgerond, opmaak);
  if (opmaak.soort === 'percentage') {
    tekst = opmaak.valutaVoor ? `%${tekst}` : `${tekst}%`;
  } else if (opmaak.valuta) {
    tekst = opmaak.valutaVoor ? opmaak.valuta + tekst : tekst + opmaak.valuta;
  }
  if (!negatief) return tekst;
  return opmaak.negatief === 2 || opmaak.negatief === 3 ? `(${tekst})` : `-${tekst}`;
}

/** De tekst zoals het veld hem toont als het niet bewerkt wordt. Geen getal: ongewijzigd. */
export function formatteerWaarde(tekst, opmaak) {
  const s = String(tekst ?? '');
  const n = leesGetal(s, opmaak);
  if (n === null) return s;
  return maakOpgemaaktGetal(n, opmaak) ?? s;
}

const RUW_PATROON = (opmaak) => {
  const D = ontsnap(DECIMAALTEKEN[opmaak.scheiding]);
  return new RegExp(`^[+-]?(\\d+(${D}\\d*)?|${D}\\d+)$`);
};

/**
 * De waarde zoals het veld hem bewaart en tijdens het bewerken toont: een
 * getal in de vorm die de toetsaanslagregel verwacht (`1234`, bij stijl 2 en 3
 * `1234,5`). Wat al zo is, blijft zoals getypt. Geen getal: ongewijzigd.
 */
export function ruweWaarde(tekst, opmaak) {
  const s = String(tekst ?? '');
  if (RUW_PATROON(opmaak).test(s.trim())) return s.trim();
  const n = leesGetal(s, opmaak);
  if (n === null) return s;
  const uit = String(n);
  if (/e/i.test(uit)) return s;
  return uit.replace('.', DECIMAALTEKEN[opmaak.scheiding]);
}

/**
 * Wat opslaan voor een getypte waarde schrijft: `waarde` voor /V en `getoond`
 * voor de weergave. `null` als de tekst geen getal is (dan blijft alles zoals
 * getypt).
 */
export function opgemaakteVeldTekst(tekst, opmaak) {
  const n = leesGetal(tekst, opmaak);
  if (n === null) return null;
  const getoond = maakOpgemaaktGetal(n, opmaak);
  if (getoond === null) return null;
  return { waarde: ruweWaarde(tekst, opmaak), getoond };
}
