// Opmaak op een deel van de tekst bij PDF-tekst bewerken (#1621).
//
// Een regel is een reeks runs { text, bold, italic, color?, underline?,
// strikethrough?, script?, size?, font? }. `size` (punten) en `font`
// (Helvetica, TimesRoman of Courier) staan alleen op een run die afwijkt van
// de stijl van zijn regel. Vet en cursief zijn absoluut; onder- en
// doorstrepen kan ook voor het hele record gelden. Puur, behalve de twee
// DOM-helpers onderaan.

import { normalizeRuns, cssFamilyForFontName } from './text-edit-appearance.js';

const VELD = {
  fontBold: 'bold', fontItalic: 'italic', fontUnderline: 'underline', fontStrikethrough: 'strikethrough',
  textColor: 'color', color: 'color', textFontSize: 'size', fontSize: 'size', fontFamily: 'font',
};

/** Het run-veld dat bij een paneeleigenschap hoort, of null. */
export function runVeld(sleutel) {
  return VELD[sleutel] || null;
}

export function isSchakelVeld(veld) {
  return veld === 'bold' || veld === 'italic' || veld === 'underline' || veld === 'strikethrough';
}

/** Wijkt deze run af van de stijl van zijn regel (en moet hij bewaard)? */
export function isAfwijkendeRun(run, basisVet, basisCursief) {
  if (!run) return false;
  return !!run.bold !== !!basisVet || !!run.italic !== !!basisCursief
    || !!run.color || !!run.underline || !!run.strikethrough || !!run.size || !!run.font;
}

const lengte = (runs) => (runs || []).reduce((s, r) => s + String(r?.text ?? '').length, 0);

// De grenzen van `bereik` op regel i, of null als die regel er niet in valt.
function opRegel(lijnen, bereik, i) {
  const { start, end } = bereik;
  if (i < start.line || i > end.line) return null;
  const van = i === start.line ? start.offset : 0;
  const tot = i === end.line ? end.offset : lengte(lijnen[i]);
  return tot > van ? [van, tot] : null;
}

/** Beslaat het bereik alle tekst? */
export function omvatAlles(lijnen, bereik) {
  return (lijnen || []).every((runs, i) => {
    const n = lengte(runs);
    if (!n) return true;
    const grens = opRegel(lijnen, bereik, i);
    return !!grens && grens[0] <= 0 && grens[1] >= n;
  });
}

/** Heeft elk teken in het bereik de eigenschap al? (witruimte telt niet) */
export function heeftOveral(lijnen, bereik, veld) {
  let gezien = false;
  for (let i = 0; i < lijnen.length; i++) {
    const grens = opRegel(lijnen, bereik, i);
    if (!grens) continue;
    let pos = 0;
    for (const run of lijnen[i]) {
      const tekst = String(run?.text ?? '');
      const deel = tekst.slice(Math.max(0, grens[0] - pos), Math.max(0, grens[1] - pos));
      pos += tekst.length;
      if (!deel.trim()) continue;
      gezien = true;
      if (!run[veld]) return false;
    }
  }
  return gezien;
}

/**
 * Zet `veld` op `waarde` voor het bereik (null = overal). Een lege waarde
 * (false, null) haalt het veld weg; vet en cursief blijven als vlag staan.
 * Retour: nieuwe regels, aangrenzende gelijke runs samengevoegd.
 */
export function zetOpmaak(lijnen, bereik, veld, waarde) {
  return (lijnen || []).map((runs, i) => {
    const grens = bereik ? opRegel(lijnen, bereik, i) : [0, lengte(runs)];
    if (!grens) return normalizeRuns(runs);
    const uit = [];
    let pos = 0;
    for (const run of runs || []) {
      const tekst = String(run?.text ?? '');
      const a = Math.min(tekst.length, Math.max(0, grens[0] - pos));
      const b = Math.min(tekst.length, Math.max(0, grens[1] - pos));
      pos += tekst.length;
      if (a > 0) uit.push({ ...run, text: tekst.slice(0, a) });
      if (b > a) {
        const midden = { ...run, text: tekst.slice(a, b) };
        if (waarde) midden[veld] = waarde;
        else if (veld === 'bold' || veld === 'italic') midden[veld] = false;
        else delete midden[veld];
        uit.push(midden);
      }
      if (b < tekst.length) uit.push({ ...run, text: tekst.slice(Math.max(a, b)) });
    }
    return normalizeRuns(uit);
  });
}

function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Atomische tab-spacer: representeert een TAB-teken in de contenteditable.
// contenteditable="false" maakt hem 1 caret-eenheid (Backspace/Delete
// verwijdert de hele tab); de breedte wordt per spacer berekend zodat elke
// kolom exact op zijn eigen doel-x ligt (data-stop, in editor-px vanaf de
// regelrand) - het uniforme CSS-tab-size-raster kon maar 1 kolomafstand aan.
export function tabSpacerHtml(stop) {
  const stopAttr = Number.isFinite(stop) ? ` data-stop="${Math.round(stop * 100) / 100}"` : '';
  return `<span class="pdf-tab-spacer" contenteditable="false"`
    + ` style="display:inline-block;min-width:4px"${stopAttr}></span>`;
}

/**
 * De runs van één regel als editor-HTML.
 * @param {{stops?: number[]|null, pxPerPt?: number}} [opties]
 */
export function runsNaarHtml(runs, { stops = null, pxPerPt = 1 } = {}) {
  let tab = 0;
  return (runs || []).map((r) => {
    let h = '';
    String(r?.text ?? '').split('\t').forEach((deel, k) => {
      if (k > 0) {
        h += tabSpacerHtml(stops ? stops[tab] : null);
        tab += 1;
      }
      h += escapeHtml(deel);
    });
    if (r?.italic) h = `<i>${h}</i>`;
    if (r?.bold) h = `<b>${h}</b>`;
    if (r?.underline) h = `<u>${h}</u>`;
    if (r?.strikethrough) h = `<s>${h}</s>`;
    if (r?.color) h = `<span style="color: ${escapeHtml(r.color)}">${h}</span>`;
    if (r?.size) h = `<span data-run-size="${Number(r.size)}" style="font-size: ${Number(r.size) * pxPerPt}px">${h}</span>`;
    if (r?.font) h = `<span data-run-font="${escapeHtml(r.font)}" style="font-family: ${escapeHtml(cssFamilyForFontName(r.font))}">${h}</span>`;
    return h;
  }).join('');
}

// ── DOM: selectie <-> (regel, teken) ──

/**
 * Het bereik van een DOM-Range in de editor als { start, end } van (regel,
 * teken), met dezelfde telling als parseEditorDom (die wordt meegegeven).
 */
export function bereikUitRange(editor, range, parse) {
  const positie = (node, offset) => {
    const voor = editor.ownerDocument.createRange();
    voor.selectNodeContents(editor);
    voor.setEnd(node, offset);
    const lijnen = parse(voor.cloneContents());
    return { line: lijnen.length - 1, offset: lengte(lijnen[lijnen.length - 1]) };
  };
  return {
    start: positie(range.startContainer, range.startOffset),
    end: positie(range.endContainer, range.endOffset),
  };
}

// Knoop en offset van teken `offset` op een regel-div.
function domPositie(regel, offset) {
  const doc = regel.ownerDocument;
  let rest = offset;
  const loop = (node) => {
    if (node.nodeType === 3) {
      if (rest <= node.data.length) return [node, rest];
      rest -= node.data.length;
      return null;
    }
    if (node.classList?.contains('pdf-tab-spacer')) {
      const i = Array.prototype.indexOf.call(node.parentNode.childNodes, node);
      if (rest === 0) return [node.parentNode, i];
      rest -= 1;
      return rest === 0 ? [node.parentNode, i + 1] : null;
    }
    for (const kind of node.childNodes) {
      const uit = loop(kind);
      if (uit) return uit;
    }
    return null;
  };
  return loop(regel) || [regel, doc ? regel.childNodes.length : 0];
}

/** Zet (regel, teken)-grenzen terug als DOM-Range op de regel-divs. */
export function rangeUitBereik(editor, bereik) {
  const regels = editor.children;
  const range = editor.ownerDocument.createRange();
  const bij = (p) => domPositie(regels[Math.min(p.line, regels.length - 1)] || editor, p.offset);
  range.setStart(...bij(bereik.start));
  range.setEnd(...bij(bereik.end));
  return range;
}
