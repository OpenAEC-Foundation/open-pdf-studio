// Hulp voor tests en het browserscenario: schrijft zelf een ZIP/EPUB.
// Geen testbestand (geen .test.mjs); wordt alleen geïmporteerd.
import { deflateRawSync } from 'node:zlib';

const tabel = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(b) {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = tabel[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const naarBytes = (v) => (typeof v === 'string' ? new TextEncoder().encode(v) : Uint8Array.from(v));

/**
 * @param {Array<{naam: string, data: string|Uint8Array|number[], opslaan?: boolean, vlaggen?: number}>} onderdelen
 * @returns {Uint8Array}
 */
export function bouwZip(onderdelen) {
  const delen = [];
  const centraal = [];
  let offset = 0;
  for (const o of onderdelen) {
    const naam = new TextEncoder().encode(o.naam);
    const data = naarBytes(o.data);
    const methode = o.opslaan ? 0 : 8;
    const ruw = methode === 0 ? data : new Uint8Array(deflateRawSync(data));
    const vlaggen = o.vlaggen || 0;
    const lok = new DataView(new ArrayBuffer(30));
    lok.setUint32(0, 0x04034b50, true); lok.setUint16(4, 20, true); lok.setUint16(6, vlaggen, true);
    lok.setUint16(8, methode, true); lok.setUint32(14, crc32(data), true);
    lok.setUint32(18, ruw.length, true); lok.setUint32(22, data.length, true);
    lok.setUint16(26, naam.length, true);
    const kop = new Uint8Array(lok.buffer);
    delen.push(kop, naam, ruw);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true);
    cen.setUint16(8, vlaggen, true); cen.setUint16(10, methode, true); cen.setUint32(16, crc32(data), true);
    cen.setUint32(20, ruw.length, true); cen.setUint32(24, data.length, true);
    cen.setUint16(28, naam.length, true); cen.setUint32(42, offset, true);
    centraal.push(new Uint8Array(cen.buffer), naam);
    offset += kop.length + naam.length + ruw.length;
  }
  const cenGrootte = centraal.reduce((s, d) => s + d.length, 0);
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true); eocd.setUint16(8, onderdelen.length, true);
  eocd.setUint16(10, onderdelen.length, true); eocd.setUint32(12, cenGrootte, true); eocd.setUint32(16, offset, true);
  const alles = [...delen, ...centraal, new Uint8Array(eocd.buffer)];
  const uit = new Uint8Array(alles.reduce((s, d) => s + d.length, 0));
  let o = 0;
  for (const d of alles) { uit.set(d, o); o += d.length; }
  return uit;
}

// Een klein 1x1 PNG (rood) voor de afbeeldingstests.
export const PNG_1X1 = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64'));

const XHTML = (titel, body) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${titel}</title>
<link rel="stylesheet" type="text/css" href="stijl.css"/></head><body>${body}</body></html>`;

/**
 * Bouwt een kleine, geldige EPUB 3 (met nav) of EPUB 2 (met toc.ncx).
 * @param {{titel?: string, auteur?: string, taal?: string, versie?: 2|3, hoofdstukken?: Array<{titel: string, html: string}>, extra?: Array<object>, zonderCover?: boolean, encryption?: string, rights?: boolean}} [opties]
 */
export function bouwEpub(opties = {}) {
  const {
    titel = 'Testboek', auteur = 'A. Schrijver', taal = 'nl', versie = 3, extra = [],
    zonderCover = false, encryption = null, rights = false,
  } = opties;
  const hoofdstukken = opties.hoofdstukken || [
    { titel: 'Eerste hoofdstuk', html: '<h1 id="begin">Eerste hoofdstuk</h1><p>Dit is de eerste alinea over de zee.</p>' },
    { titel: 'Tweede hoofdstuk', html: '<h1>Tweede hoofdstuk</h1><p>Hier komt de zee terug, en nog eens de zee.</p>' },
  ];
  const nummer = (i) => `OEBPS/tekst/hfd${i + 1}.xhtml`;
  const manifest = [
    ...hoofdstukken.map((h, i) => `<item id="h${i + 1}" href="tekst/hfd${i + 1}.xhtml" media-type="application/xhtml+xml"/>`),
    '<item id="css" href="stijl.css" media-type="text/css"/>',
    versie === 3 ? '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>' : '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
  ];
  if (!zonderCover) manifest.push('<item id="cover-img" href="afb/cover.png" media-type="image/png" properties="cover-image"/>');
  const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="${versie}.0" unique-identifier="uid">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
<dc:identifier id="uid">urn:test:1</dc:identifier><dc:title>${titel}</dc:title><dc:creator>${auteur}</dc:creator><dc:language>${taal}</dc:language>
${zonderCover ? '' : '<meta name="cover" content="cover-img"/>'}
</metadata><manifest>${manifest.join('')}</manifest>
<spine${versie === 2 ? ' toc="ncx"' : ''}>${hoofdstukken.map((_, i) => `<itemref idref="h${i + 1}"/>`).join('')}</spine></package>`;
  const nav = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Inhoud</title></head><body>
<nav epub:type="toc"><ol>${hoofdstukken.map((h, i) => `<li><a href="tekst/hfd${i + 1}.xhtml">${h.titel}</a></li>`).join('')}</ol></nav></body></html>`;
  const ncx = `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><navMap>${hoofdstukken.map((h, i) => `<navPoint id="n${i + 1}" playOrder="${i + 1}"><navLabel><text>${h.titel}</text></navLabel><content src="tekst/hfd${i + 1}.xhtml"/></navPoint>`).join('')}</navMap></ncx>`;
  const onderdelen = [
    { naam: 'mimetype', data: 'application/epub+zip', opslaan: true },
    { naam: 'META-INF/container.xml', data: '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>' },
    { naam: 'OEBPS/content.opf', data: opf },
    { naam: versie === 3 ? 'OEBPS/nav.xhtml' : 'OEBPS/toc.ncx', data: versie === 3 ? nav : ncx },
    { naam: 'OEBPS/stijl.css', data: 'body { color: red; background: url(afb/cover.png); } p { margin: 1em; }' },
    ...hoofdstukken.map((h, i) => ({ naam: nummer(i), data: XHTML(h.titel, h.html) })),
  ];
  if (!zonderCover) onderdelen.push({ naam: 'OEBPS/afb/cover.png', data: PNG_1X1, opslaan: true });
  if (encryption) onderdelen.push({ naam: 'META-INF/encryption.xml', data: encryption });
  if (rights) onderdelen.push({ naam: 'META-INF/rights.xml', data: '<rights/>' });
  onderdelen.push(...extra);
  return bouwZip(onderdelen);
}
