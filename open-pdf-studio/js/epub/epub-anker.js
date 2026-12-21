// Verankeren van aantekeningen in de tekst van een hoofdstuk. Een aantekening
// hangt aan tekst, niet aan een plek op het scherm: een plaats in de
// tekstinhoud van het hoofdstuk (tekenposities) plus de geciteerde tekst met
// een stukje ervoor en erna. Verschuift de tekst (een ander uitgave van het
// boek, een nieuwe vertaling van de opmaak), dan zoekt `vindAnker` de
// aantekening terug aan de hand van het citaat. Lukt dat niet, dan is de
// uitkomst 'niet-gevonden' en blijft de aantekening bestaan (de lezer toont
// haar dan in het notitiepaneel, niet in de tekst).
//
// Puur: werkt op strings. De tekst is de tekstinhoud van het hoofdstuk zoals
// de weergave haar ziet (epub-annot-dom.js: alle tekstknopen achter elkaar).

export const CONTEXT = 32;

/** Het anker voor de tekst [start, einde) van `tekst`. */
export function maakAnker(tekst, start, einde) {
  const s = Math.max(0, Math.min(start, einde));
  const e = Math.min(tekst.length, Math.max(start, einde));
  return {
    start: s,
    einde: e,
    citaat: tekst.slice(s, e),
    voor: tekst.slice(Math.max(0, s - CONTEXT), s),
    na: tekst.slice(e, e + CONTEXT),
  };
}

const gemeenschappelijkEinde = (a, b) => {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
  return n;
};
const gemeenschappelijkBegin = (a, b) => {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
};

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Alle plaatsen waar het citaat staat; witruimte in het citaat past op elke witruimte. */
function kandidaten(tekst, citaat) {
  const uit = [];
  let i = tekst.indexOf(citaat);
  while (i !== -1) { uit.push({ start: i, einde: i + citaat.length }); i = tekst.indexOf(citaat, i + 1); }
  if (uit.length || !/\s/.test(citaat)) return uit;
  const re = new RegExp(citaat.trim().split(/\s+/).map(escapeRe).join('\\s+'), 'g');
  let m;
  while ((m = re.exec(tekst))) {
    if (m[0].length === 0) { re.lastIndex++; continue; }
    uit.push({ start: m.index, einde: m.index + m[0].length });
  }
  return uit;
}

/**
 * Zoekt het anker terug in `tekst`.
 * @param {string} tekst
 * @param {{start: number, einde: number, citaat: string, voor?: string, na?: string}} anker
 * @returns {{status: 'exact'|'verplaatst'|'niet-gevonden', start: number, einde: number}}
 */
export function vindAnker(tekst, anker) {
  const { start, einde, citaat } = anker;
  if (!citaat) return { status: 'niet-gevonden', start, einde };
  if (Number.isInteger(start) && Number.isInteger(einde) && tekst.slice(start, einde) === citaat) {
    return { status: 'exact', start, einde };
  }
  const lijst = kandidaten(tekst, citaat);
  if (lijst.length === 0) return { status: 'niet-gevonden', start, einde };
  let beste = null;
  for (const k of lijst) {
    const score = gemeenschappelijkEinde(tekst.slice(Math.max(0, k.start - CONTEXT), k.start), anker.voor || '')
      + gemeenschappelijkBegin(tekst.slice(k.einde, k.einde + CONTEXT), anker.na || '');
    const afstand = Math.abs(k.start - (Number.isFinite(start) ? start : 0));
    if (!beste || score > beste.score || (score === beste.score && afstand < beste.afstand)) beste = { ...k, score, afstand };
  }
  return { status: 'verplaatst', start: beste.start, einde: beste.einde };
}

/** Raken twee bereiken elkaar (gedeelde tekst)? Bereiken die alleen aansluiten raken niet. */
export function overlappen(a, b) {
  return a.start < b.einde && b.start < a.einde;
}

/**
 * De aantekeningen die tekenpositie `pos` bedekken, kleinste bereik eerst: bij
 * een klik op overlappende aantekeningen wint de binnenste.
 */
export function aantekeningenOp(lijst, pos) {
  return lijst
    .filter((a) => a.start <= pos && pos < a.einde)
    .sort((x, y) => (x.einde - x.start) - (y.einde - y.start) || y.start - x.start);
}

/** Groepen van aantekeningen die elkaar (ook via anderen) overlappen, in tekstvolgorde. */
export function overlapGroepen(lijst) {
  const gesorteerd = [...lijst].sort((a, b) => a.start - b.start || a.einde - b.einde);
  const groepen = [];
  let huidig = null;
  for (const a of gesorteerd) {
    if (huidig && a.start < huidig.einde) { huidig.leden.push(a); huidig.einde = Math.max(huidig.einde, a.einde); }
    else { huidig = { start: a.start, einde: a.einde, leden: [a] }; groepen.push(huidig); }
  }
  return groepen;
}
