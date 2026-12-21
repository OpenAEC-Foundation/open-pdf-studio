// Een geldige EPUB 3 maken: mimetype eerst en opgeslagen, container.xml, een
// pakketbestand (OPF) met titel, auteur, taal, identifier en wijzigingsdatum,
// een nav-document en voor oude lezers een toc.ncx. Puur: geen DOM.

import { esc } from './pdf-tekst.js';
import { schrijfNieuweZip } from './zip.js';
import { hoofdstukBestand } from './pdf-hoofdstukken.js';

const escA = (s) => esc(s).replace(/"/g, '&quot;');

export const STIJL = `body { font-family: serif; line-height: 1.5; margin: 0 1em; }
h1, h2, h3 { line-height: 1.25; font-family: sans-serif; }
p { margin: 0 0 0.8em; text-align: left; }
p.afb { text-align: center; margin: 1em 0; }
img { max-width: 100%; height: auto; }
table { border-collapse: collapse; margin: 1em 0; max-width: 100%; }
td { border: 1px solid #999; padding: 0.2em 0.4em; vertical-align: top; }
`;

const xhtmlKop = '<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n';

/** Een hoofdstukbestand. */
export function hoofdstukXhtml({ titel, taal, lichaam }) {
  return `${xhtmlKop}<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${escA(taal)}" xml:lang="${escA(taal)}">`
    + `<head><meta charset="utf-8"/><title>${esc(titel)}</title><link rel="stylesheet" type="text/css" href="../stijl.css"/></head><body>${lichaam}</body></html>`;
}

const naarHref = (bestand, anker) => `${bestand}${anker ? `#${anker}` : ''}`;

function navLijst(items, bestanden, diepte = 0) {
  if (!items.length) return '';
  return `<ol>${items.map((t) => `<li><a href="${escA(naarHref(bestanden[t.hoofdstuk], t.anker))}">${esc(t.titel || '—')}</a>${navLijst(t.kinderen || [], bestanden, diepte + 1)}</li>`).join('')}</ol>`;
}

export function navXhtml({ titel, taal, toc, bestanden, inhoudLabel }) {
  return `${xhtmlKop}<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${escA(taal)}" xml:lang="${escA(taal)}">`
    + `<head><meta charset="utf-8"/><title>${esc(titel)}</title></head><body><nav epub:type="toc" id="toc"><h1>${esc(inhoudLabel)}</h1>${navLijst(toc, bestanden)}</nav></body></html>`;
}

export function ncxXml({ id, titel, toc, bestanden }) {
  let teller = 0;
  const punten = (items) => items.map((t) => {
    const n = ++teller;
    return `<navPoint id="n${n}" playOrder="${n}"><navLabel><text>${esc(t.titel || '—')}</text></navLabel><content src="${escA(naarHref(bestanden[t.hoofdstuk], t.anker))}"/>${punten(t.kinderen || [])}</navPoint>`;
  }).join('');
  const diepte = (items) => 1 + Math.max(0, ...items.map((t) => (t.kinderen?.length ? diepte(t.kinderen) : 0)));
  return `<?xml version="1.0" encoding="utf-8"?>\n<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${escA(id)}"/>`
    + `<meta name="dtb:depth" content="${diepte(toc)}"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head>`
    + `<docTitle><text>${esc(titel)}</text></docTitle><navMap>${punten(toc)}</navMap></ncx>`;
}

const TYPE = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif' };

/**
 * @param {{
 *   metadata: { titel: string, auteur?: string, taal?: string, id: string, gewijzigd?: string },
 *   hoofdstukken: Array<{ titel: string, lichaam: string }>,
 *   toc: Array<{ titel: string, hoofdstuk: number, anker: string, kinderen: any[] }>,
 *   afbeeldingen?: Array<{ naam: string, bytes: Uint8Array }>,
 *   aantekeningen?: string|null,
 *   inhoudLabel?: string,
 * }} o
 * @returns {Promise<Uint8Array>}
 */
export async function bouwEpub3({ metadata, hoofdstukken, toc, afbeeldingen = [], aantekeningen = null, inhoudLabel = 'Contents' }) {
  const taal = metadata.taal || 'en';
  const gewijzigd = (metadata.gewijzigd || new Date().toISOString()).replace(/\.\d+Z$/, 'Z');
  const bestanden = hoofdstukken.map((_, i) => hoofdstukBestand(i));
  const items = [
    ...hoofdstukken.map((_, i) => `<item id="h${i + 1}" href="${bestanden[i]}" media-type="application/xhtml+xml"/>`),
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
    '<item id="stijl" href="stijl.css" media-type="text/css"/>',
    ...afbeeldingen.map((a, i) => `<item id="a${i + 1}" href="${escA(a.naam)}" media-type="${TYPE[a.naam.split('.').pop().toLowerCase()] || 'application/octet-stream'}"/>`),
  ];
  const opf = `<?xml version="1.0" encoding="utf-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="${escA(taal)}">`
    + `<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">${esc(metadata.id)}</dc:identifier><dc:title>${esc(metadata.titel)}</dc:title>`
    + `${metadata.auteur ? `<dc:creator>${esc(metadata.auteur)}</dc:creator>` : ''}<dc:language>${esc(taal)}</dc:language>`
    + `<meta property="dcterms:modified">${esc(gewijzigd)}</meta></metadata><manifest>${items.join('')}</manifest>`
    + `<spine toc="ncx">${hoofdstukken.map((_, i) => `<itemref idref="h${i + 1}"/>`).join('')}</spine></package>`;
  const onderdelen = [
    { naam: 'mimetype', data: 'application/epub+zip', opslaan: true },
    { naam: 'META-INF/container.xml', data: '<?xml version="1.0"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>' },
    { naam: 'OEBPS/content.opf', data: opf },
    { naam: 'OEBPS/nav.xhtml', data: navXhtml({ titel: metadata.titel, taal, toc, bestanden, inhoudLabel }) },
    { naam: 'OEBPS/toc.ncx', data: ncxXml({ id: metadata.id, titel: metadata.titel, toc, bestanden }) },
    { naam: 'OEBPS/stijl.css', data: STIJL },
    ...hoofdstukken.map((h, i) => ({ naam: `OEBPS/${bestanden[i]}`, data: hoofdstukXhtml({ titel: h.titel, taal, lichaam: h.lichaam }) })),
    ...afbeeldingen.map((a) => ({ naam: `OEBPS/${a.naam}`, data: a.bytes, opslaan: true })),
  ];
  if (aantekeningen) onderdelen.push({ naam: 'META-INF/org.openaec.annotations.json', data: aantekeningen });
  return schrijfNieuweZip(onderdelen);
}
