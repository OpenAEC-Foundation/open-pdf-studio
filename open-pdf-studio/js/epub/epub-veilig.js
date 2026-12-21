// Een hoofdstuk van een boek veilig maken voor weergave. Het boek is
// onbetrouwbare inhoud: er mag geen script uit lopen en niets mag het netwerk
// op. Daarom wordt de HTML hier niet "gefilterd met regexen en dan gebruikt",
// maar opnieuw opgebouwd uit toegestane stukken (tokens): wat niet op de lijst
// staat komt er niet in. Afbeeldingen, stijlbladen en lettertypen binnen het
// boek gaan via blob-adressen die de aanroeper klaarzet (`urls`).
//
// Puur: geen DOM, draait ook in Node.

import { losOp, fragmentVan, isExterneLink } from './epub-pad.js';
import { decodeEntiteiten } from './xml-mini.js';

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
// Elementen die met hun inhoud verdwijnen.
const MET_INHOUD_WEG = new Set(['script', 'iframe', 'object', 'applet', 'frameset', 'noembed', 'template', 'audio', 'video', 'canvas']);
// Elementen waarvan alleen de tag weggaat (de inhoud blijft leesbaar).
const TAG_WEG = new Set(['embed', 'base', 'meta', 'link', 'form', 'input', 'button', 'textarea', 'select', 'option', 'frame', 'source', 'track', 'param', 'noscript', 'html', 'head', 'body']);
const GEEN_URL_ATTR = new Set(['srcdoc', 'formaction', 'ping', 'action', 'background', 'data', 'longdesc', 'cite', 'srcset', 'poster', 'manifest', 'codebase', 'icon']);
const TOEGESTANE_DATA = /^data:(image\/(png|jpe?g|gif|webp|svg\+xml|avif|bmp)|font\/[\w.+-]+|application\/(font[\w.+-]*|x-font[\w.+-]*|vnd\.ms-fontobject))[;,]/i;

export const CSP = "default-src 'none'; img-src blob: data:; style-src 'unsafe-inline' blob:; font-src blob: data:";

const ATTR_RE = /([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

export function escapeAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function leesAttrs(tekst) {
  const uit = [];
  let m;
  ATTR_RE.lastIndex = 0;
  while ((m = ATTR_RE.exec(tekst))) {
    const naam = m[1];
    if (!/^[a-zA-Z_:][\w:.-]*$/.test(naam)) continue;
    const waarde = m[2] ?? m[3] ?? m[4];
    uit.push([naam, waarde === undefined ? null : decodeEntiteiten(waarde)]);
  }
  return uit;
}

const TAG_RE = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([a-zA-Z][\w:.-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|<![^>]*>|<\?[^>]*>/g;

/** Doorloopt de HTML als tokens: { soort: 'tekst'|'open'|'sluit', ... }. */
function* tokens(html) {
  let pos = 0;
  TAG_RE.lastIndex = 0;
  let m;
  while ((m = TAG_RE.exec(html))) {
    if (m.index > pos) yield { soort: 'tekst', tekst: html.slice(pos, m.index) };
    pos = TAG_RE.lastIndex;
    if (m[3] === undefined) {
      if (m[1] !== undefined) yield { soort: 'tekst', tekst: escapeTekst(m[1]) };
      continue; // commentaar, doctype, PI
    }
    const naam = m[3].toLowerCase();
    const zelfsluitend = /\/\s*$/.test(m[4]);
    if (m[2] === '/') { yield { soort: 'sluit', naam }; continue; }
    const token = { soort: 'open', naam, naamRuw: m[3], attrs: leesAttrs(m[4].replace(/\/\s*$/, '')), zelfsluitend, einde: pos };
    // Rauwe-tekst-elementen: de inhoud is geen markup.
    if ((naam === 'script' || naam === 'style') && !zelfsluitend) {
      const sluit = new RegExp(`</${naam}\\s*>`, 'i');
      const rest = html.slice(pos);
      const s = sluit.exec(rest);
      token.inhoud = s ? rest.slice(0, s.index) : rest;
      pos = s ? pos + s.index + s[0].length : html.length;
      TAG_RE.lastIndex = pos;
    }
    yield token;
  }
  if (pos < html.length) yield { soort: 'tekst', tekst: html.slice(pos) };
}

function escapeTekst(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
}

/** Verwijzingen naar bronnen in een stuk CSS: interne paden. */
export function cssBronnen(css, basisPad) {
  const uit = new Set();
  const re = /url\(\s*(["']?)([^)"']*)\1\s*\)/gi;
  let m;
  while ((m = re.exec(String(css || '')))) {
    const pad = losOp(basisPad, m[2]);
    if (pad) uit.add(pad);
  }
  return uit;
}

/**
 * Maakt CSS veilig: geen @import, geen netwerk, geen script-achtige
 * constructies; url()'s verwijzen alleen naar blob-adressen uit `urls`.
 * @param {string} css
 * @param {string} basisPad  pad van het bestand dat deze CSS bevat
 * @param {Map<string,string>} urls  archiefpad -> blob- of data-adres
 */
export function schoonCss(css, basisPad, urls) {
  let s = String(css || '').replace(/\/\*[\s\S]*?\*\//g, '');
  s = s.replace(/@import\b[^;{}]*;?/gi, '').replace(/@charset\b[^;]*;?/gi, '');
  s = s.replace(/url\(\s*(["']?)([^)"']*)\1\s*\)/gi, (m, q, waarde) => {
    const w = waarde.trim();
    if (/^data:/i.test(w)) return TOEGESTANE_DATA.test(w) ? `url("${w.replace(/"/g, '%22')}")` : 'url("")';
    const pad = losOp(basisPad, w);
    const doel = pad && urls ? urls.get(pad) : null;
    return doel ? `url("${doel}")` : 'url("")';
  });
  s = s.replace(/expression\s*\(/gi, 'blocked(').replace(/-moz-binding/gi, 'x-blocked').replace(/behaviou?r\s*:/gi, 'x-blocked:');
  s = s.replace(/<\//g, '<\\/');
  return s;
}

/**
 * Welke bronnen heeft dit hoofdstuk nodig? (om ze vooraf in te lezen)
 * @returns {{ afbeeldingen: Set<string>, stijlbladen: Set<string>, css: Set<string> }}
 *   css: bronnen die inline <style>-blokken en style-attributen noemen
 */
export function htmlBronnen(html, basisPad) {
  const afbeeldingen = new Set();
  const stijlbladen = new Set();
  const css = new Set();
  for (const t of tokens(String(html || ''))) {
    if (t.soort !== 'open') continue;
    const a = Object.fromEntries(t.attrs);
    if (t.naam === 'style' && t.inhoud) for (const p of cssBronnen(t.inhoud, basisPad)) css.add(p);
    if (a.style) for (const p of cssBronnen(a.style, basisPad)) css.add(p);
    if (t.naam === 'link' && /(^|\s)stylesheet(\s|$)/i.test(a.rel || '')) {
      const p = losOp(basisPad, a.href);
      if (p) stijlbladen.add(p);
    }
    if (t.naam === 'img' || t.naam === 'image') {
      const p = losOp(basisPad, a.src ?? a.href ?? a['xlink:href']);
      if (p) afbeeldingen.add(p);
    }
  }
  return { afbeeldingen, stijlbladen, css };
}

function schrijfTag(naam, attrs, zelfsluitend) {
  const delen = attrs.map(([n, w]) => (w === null ? n : `${n}="${escapeAttr(w)}"`)).join(' ');
  const open = `<${naam}${delen ? ' ' + delen : ''}>`;
  if (VOID.has(naam)) return open;
  return zelfsluitend ? `${open}</${naam}>` : open;
}

/**
 * Bouwt de veilige delen van een hoofdstuk.
 * @param {string} html  de bron van het hoofdstuk
 * @param {object} o
 * @param {string} o.basisPad  pad van het hoofdstuk in het archief
 * @param {Map<string,string>} o.urls    archiefpad -> blob-adres (afbeeldingen, lettertypen)
 * @param {Map<string,string>} o.stijlen archiefpad -> CSS-tekst van gekoppelde stijlbladen
 * @param {(pad: string) => number} [o.spineVan]  spine-index van een pad, of -1
 * @returns {{ kop: string, lichaam: string, titel: string, lichaamKlasse: string }}
 */
export function maakVeilig(html, { basisPad, urls = new Map(), stijlen = new Map(), spineVan = () => -1 }) {
  const heeftBody = /<body[\s>]/i.test(html);
  let inLichaam = !heeftBody;
  const kop = [];
  let lichaam = '';
  let titel = '';
  let lichaamKlasse = '';
  let inTitel = false;
  let overslaanTot = null; // naam van een element dat met inhoud verdwijnt
  let overslaanDiepte = 0;

  for (const t of tokens(String(html || ''))) {
    if (overslaanTot) {
      if (t.soort === 'open' && t.naam === overslaanTot && !t.zelfsluitend) overslaanDiepte++;
      else if (t.soort === 'sluit' && t.naam === overslaanTot && --overslaanDiepte === 0) overslaanTot = null;
      continue;
    }
    if (t.soort === 'tekst') {
      if (inTitel) titel += decodeEntiteiten(t.tekst);
      else if (inLichaam) lichaam += t.tekst.replace(/</g, '&lt;');
      continue;
    }
    if (t.soort === 'sluit') {
      if (t.naam === 'title') { inTitel = false; continue; }
      if (!inLichaam || TAG_WEG.has(t.naam) || MET_INHOUD_WEG.has(t.naam) || VOID.has(t.naam)) continue;
      lichaam += `</${t.naam}>`;
      continue;
    }
    // open
    if (t.naam === 'script') continue; // de inhoud is al door de tokenizer overgeslagen
    if (t.naam === 'body') {
      inLichaam = true;
      lichaamKlasse = (t.attrs.find(([n]) => n === 'class') || [])[1] || '';
      continue;
    }
    if (t.naam === 'title' && !inLichaam) { inTitel = !t.zelfsluitend; continue; }
    if (t.naam === 'style') {
      kop.push(`<style>${schoonCss(t.inhoud || '', basisPad, urls)}</style>`);
      continue;
    }
    if (t.naam === 'link') {
      const a = Object.fromEntries(t.attrs);
      if (/(^|\s)stylesheet(\s|$)/i.test(a.rel || '')) {
        const pad = losOp(basisPad, a.href);
        const tekst = pad ? stijlen.get(pad) : null;
        if (tekst != null) kop.push(`<style>${schoonCss(tekst, pad, urls)}</style>`);
      }
      continue;
    }
    if (!inLichaam) continue;
    if (MET_INHOUD_WEG.has(t.naam)) {
      if (!t.zelfsluitend) { overslaanTot = t.naam; overslaanDiepte = 1; }
      continue;
    }
    if (TAG_WEG.has(t.naam)) continue;
    lichaam += schrijfTag(t.naamRuw, veiligeAttrs(t, basisPad, urls, spineVan), t.zelfsluitend);
  }
  return { kop: kop.join('\n'), lichaam, titel: titel.trim(), lichaamKlasse };
}

function veiligeAttrs(t, basisPad, urls, spineVan) {
  const uit = [];
  const naam = t.naam;
  for (const [n, w] of t.attrs) {
    const ln = n.toLowerCase();
    // Eigen data-attributen van de lezer (links) mag een boek niet voorwenden.
    if (ln.startsWith('on') || ln.startsWith('data-') || GEEN_URL_ATTR.has(ln)) continue;
    if (ln === 'style') { uit.push([n, schoonCss(w || '', basisPad, urls)]); continue; }
    if (ln === 'href' || ln === 'xlink:href' || ln === 'src') {
      const waarde = (w || '').trim();
      if (naam === 'a' && ln === 'href') {
        const l = linkAttrs(waarde, basisPad, spineVan);
        for (const x of l) uit.push(x);
        continue;
      }
      if (naam === 'img' || naam === 'image') {
        if (/^data:/i.test(waarde)) { if (TOEGESTANE_DATA.test(waarde)) uit.push([n, waarde]); continue; }
        const pad = losOp(basisPad, waarde);
        const doel = pad ? urls.get(pad) : null;
        if (doel) uit.push([n, doel]);
        continue;
      }
      if ((naam === 'use') && waarde.startsWith('#')) { uit.push([n, waarde]); continue; }
      continue; // elke andere bron valt weg
    }
    if (/^(javascript|vbscript):/i.test((w || '').trim())) continue;
    uit.push([n, w]);
  }
  return uit;
}

function linkAttrs(href, basisPad, spineVan) {
  if (!href) return [];
  if (href.startsWith('#')) return [['href', '#'], ['data-frag', fragmentVan(href)]];
  if (isExterneLink(href)) return [['href', '#'], ['data-extern', href]];
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(href) || href.startsWith('//')) return [];
  const pad = losOp(basisPad, href);
  if (!pad) return [];
  return [['href', '#'], ['data-pad', pad], ['data-frag', fragmentVan(href)], ...(spineVan(pad) >= 0 ? [['data-spine', String(spineVan(pad))]] : [])];
}

/** Platte tekst van een hoofdstuk, voor zoeken. Blokgrenzen worden regeleinden. */
export function htmlNaarTekst(html) {
  let uit = '';
  let overslaan = null;
  for (const t of tokens(String(html || ''))) {
    if (overslaan) {
      if (t.soort === 'sluit' && t.naam === overslaan) overslaan = null;
      continue;
    }
    if (t.soort === 'tekst') uit += decodeEntiteiten(t.tekst);
    else if (t.soort === 'open' && (t.naam === 'head' || t.naam === 'title') && !t.zelfsluitend) overslaan = t.naam;
    else if (t.naam === 'br' || BLOK.has(t.naam)) uit += '\n';
  }
  return uit;
}

const BLOK = new Set(['p', 'div', 'li', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'section', 'article', 'ul', 'ol', 'table', 'pre', 'dd', 'dt', 'figure', 'figcaption']);
