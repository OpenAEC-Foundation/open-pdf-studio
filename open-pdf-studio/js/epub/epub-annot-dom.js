// Aantekeningen tekenen in en lezen uit een hoofdstuk-document (de iframe van
// de lezer, of een inert document voor het afdrukken). Elke aantekening wordt
// als reeks <span class="epub-ann ..."> om de tekstknopen van haar bereik
// gezet; de tekst zelf verandert niet, dus tekenposities blijven kloppen.
//
// De "tekst van het hoofdstuk" is hier: alle tekstknopen binnen
// #epub-inhoud achter elkaar. Dat is dezelfde tekst waarop epub-anker.js
// werkt en waarin de zoekmarkering telt.

export const WORTEL_ID = 'epub-inhoud';

/** De tekst van het hoofdstuk en per tekstknoop waar die begint. */
export function tekstKaart(d) {
  const wortel = d.getElementById(WORTEL_ID);
  const knopen = [];
  let tekst = '';
  if (!wortel) return { tekst, knopen, wortel: null };
  const lopen = d.createTreeWalker(wortel, 4 /* NodeFilter.SHOW_TEXT */);
  for (let n = lopen.nextNode(); n; n = lopen.nextNode()) {
    const naam = n.parentNode && n.parentNode.nodeName;
    if (naam === 'SCRIPT' || naam === 'STYLE') continue;
    knopen.push({ n, start: tekst.length });
    tekst += n.nodeValue;
  }
  return { tekst, knopen, wortel };
}

/** Haal alle aantekening-omhulsels weg; de tekst blijft staan. */
export function wisAantekeningen(d) {
  for (const s of [...d.querySelectorAll('span.epub-ann')]) {
    const ouder = s.parentNode;
    if (!ouder) continue;
    while (s.firstChild) ouder.insertBefore(s.firstChild, s);
    ouder.removeChild(s);
    ouder.normalize();
  }
  for (const s of [...d.querySelectorAll('sup.epub-noot')]) s.remove();
}

function omhul(d, a, kaart) {
  const lijst = [];
  for (const { n, start } of kaart.knopen) {
    const eind = start + n.nodeValue.length;
    if (eind <= a.start || start >= a.einde) continue;
    lijst.push({ n, van: Math.max(0, a.start - start), tot: Math.min(n.nodeValue.length, a.einde - start) });
  }
  const spans = [];
  for (const { n, van, tot } of lijst) {
    if (tot <= van) continue;
    const r = d.createRange();
    r.setStart(n, van);
    r.setEnd(n, tot);
    const s = d.createElement('span');
    s.className = `epub-ann epub-ann-${a.kleur} epub-ann-${a.soort}`;
    s.setAttribute('data-ann', a.id);
    r.surroundContents(s);
    spans.push(s);
  }
  if (spans.length) {
    const laatste = spans[spans.length - 1];
    laatste.classList.add('epub-ann-laatste');
    if (a.notitie) laatste.classList.add('epub-ann-notitie');
  }
  return spans;
}

/**
 * Teken de aantekeningen van dit hoofdstuk. Eerder getekende worden eerst
 * weggehaald. Aantekeningen zonder bruikbaar bereik (status 'niet-gevonden')
 * worden overgeslagen.
 * @param {Document} d
 * @param {Array<{id: string, start: number, einde: number, kleur: string, soort: string, notitie: string, status?: string}>} lijst
 * @param {{ nummers?: Map<string, number> }} [opties]  nootnummers voor het afdrukken
 */
export function tekenAantekeningen(d, lijst, { nummers = null } = {}) {
  wisAantekeningen(d);
  const op = [...lijst].filter((a) => a.status !== 'niet-gevonden' && a.einde > a.start).sort((x, y) => x.start - y.start);
  for (const a of op) {
    const spans = omhul(d, a, tekstKaart(d));
    if (nummers && nummers.has(a.id) && spans.length) {
      const sup = d.createElement('sup');
      sup.className = 'epub-noot';
      sup.textContent = String(nummers.get(a.id));
      spans[spans.length - 1].after(sup);
    }
  }
}

/**
 * De huidige selectie als bereik in de hoofdstuktekst, of null. Witruimte aan
 * de randen valt eraf; een selectie buiten #epub-inhoud telt niet.
 * @returns {{ start: number, einde: number, tekst: string, rect: {left: number, top: number, right: number, bottom: number} } | null}
 */
export function selectieBereik(d) {
  const sel = d.getSelection && d.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
  const r = sel.getRangeAt(0);
  const wortel = d.getElementById(WORTEL_ID);
  if (!wortel || !wortel.contains(r.startContainer) || !wortel.contains(r.endContainer)) return null;
  const voor = d.createRange();
  voor.selectNodeContents(wortel);
  voor.setEnd(r.startContainer, r.startOffset);
  let start = voor.toString().length;
  const ruw = r.toString();
  let einde = start + ruw.length;
  const { tekst } = tekstKaart(d);
  while (start < einde && /\s/.test(tekst[start])) start++;
  while (einde > start && /\s/.test(tekst[einde - 1])) einde--;
  if (einde <= start) return null;
  const rects = r.getClientRects();
  const b = rects.length ? rects[rects.length - 1] : r.getBoundingClientRect();
  return { start, einde, tekst: tekst.slice(start, einde), rect: { left: b.left, top: b.top, right: b.right, bottom: b.bottom } };
}

/** Selecteer het bereik [start, einde) in het document (voor "spring naar"). */
export function rectVanBereik(d, start, einde) {
  const kaart = tekstKaart(d);
  const eerste = kaart.knopen.find(({ n, start: s }) => s + n.nodeValue.length > start);
  if (!eerste) return null;
  const r = d.createRange();
  r.setStart(eerste.n, Math.max(0, start - eerste.start));
  r.setEnd(eerste.n, Math.min(eerste.n.nodeValue.length, Math.max(1, einde - eerste.start)));
  const b = r.getBoundingClientRect();
  return { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
}
