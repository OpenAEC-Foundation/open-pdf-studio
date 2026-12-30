// #1667. PDF.js registers an embedded subset under a private family name
// and may remap its glyphs to private code points. Use both or neither.
// Only the disposable drawing instructions change, never the editable text.
import { cssFamilie, wachtOpObject } from '../form-layer/veld-lettertype.js';

function leesTekens({ fnArray, argsArray }, OPS, doelen) {
  let doel;
  for (let i = 0; i < fnArray.length; i++) {
    const op = fnArray[i];
    const waarde = argsArray[i]?.[0];
    if (op === OPS.beginAnnotation) doel = doelen.get(waarde);
    else if (op === OPS.endAnnotation) doel = null;
    else if (doel && !doel.ongeldig) {
      if (op === OPS.setFont) {
        if (doel.font && doel.font !== waarde) doel.ongeldig = true;
        doel.font = waarde;
      } else if (op === OPS.showText) {
        for (const teken of waarde) {
          if (typeof teken === 'number') continue; // TJ spacing
          const { unicode, fontChar, isInFont, accent } = teken;
          const code = unicode === ' ' && !isInFont ? ' ' : fontChar;
          if (!doel.font || !code || !unicode || [...unicode].length !== 1 || accent ||
              (!isInFont && unicode !== ' ') || (doel.map.has(unicode) && doel.map.get(unicode) !== code)) {
            doel.ongeldig = true;
            break;
          }
          doel.map.set(unicode, code);
        }
      }
    }
  }
}

async function laad(page, doelen, { OPS, AnnotationMode }, actueel, herteken) {
  if (!actueel()) return;
  const lijst = await page.getOperatorList({ intent: 'display', annotationMode: AnnotationMode.ENABLE });
  if (!actueel()) return;
  leesTekens(lijst, OPS, doelen);
  const namen = new Set();
  for (const { font, ongeldig } of doelen.values()) {
    if (font && !ongeldig) namen.add(font);
  }
  const objecten = await Promise.all([...namen].map(async naam => [naam, await wachtOpObject(page.commonObjs, naam)]));
  if (!actueel()) return;
  const geladen = new Set([...document.fonts].filter(f => f.status === 'loaded').map(f => f.family));
  const fonts = new Map(objecten.map(([naam, obj]) => [naam, cssFamilie(obj, f => geladen.has(f))]));
  let gewijzigd = false;
  for (const { font, map, items, ongeldig } of doelen.values()) {
    const familie = fonts.get(font);
    if (!familie || ongeldig || items.some(it => [...it.t].some(c => !map.has(c)))) continue;
    for (const it of items) it.pdfFont = { familie, tekst: [...it.t].map(c => map.get(c)).join('') };
    gewijzigd = true;
  }
  if (gewijzigd) await herteken();
}

// The background loader visits every page. Request at most one operator list
// for a page, and only when a qualifying appearance is actually drawn.
export function bereidTekstvakFontsVoor(page, annots, uiterlijken, pdfjs, actueel, herteken) {
  const doelen = new Map();
  for (const a of annots) {
    if (a?.subtype !== 'FreeText') continue;
    const items = uiterlijken.get(a.id)?.items.filter(it => it.s === 'x');
    if (!items?.length || !items.every(it => it.ingebed && it.f === items[0].f)) continue;
    doelen.set(a.id, { items, map: new Map() });
  }
  const start = () => {
    for (const { items } of doelen.values()) for (const it of items) delete it.laadLettertype;
    return laad(page, doelen, pdfjs, actueel, herteken).catch(() => {}); // keep system fallback
  };
  for (const { items } of doelen.values()) for (const it of items) it.laadLettertype = start;
}
