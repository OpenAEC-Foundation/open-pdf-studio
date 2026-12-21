// Een minimale ZIP-lezer voor EPUB-bestanden: centrale map, opgeslagen en
// gedeflate onderdelen (via DecompressionStream('deflate-raw'), aanwezig in
// WebView2, browsers en Node >= 18). Zonder bibliotheek. Zip64 en versleutelde
// onderdelen worden met een duidelijke fout geweigerd; een boek mag niet
// onbeperkt groeien bij het uitpakken.

/** Fout met een sleutel (epub.error.<sleutel> in dialogs.json). */
export class EpubFout extends Error {
  constructor(sleutel, detail) {
    super(detail || sleutel);
    this.name = 'EpubFout';
    this.sleutel = sleutel;
  }
}

export const MAX_ONDERDEEL_BYTES = 256 * 1024 * 1024;
const SIG_EOCD = 0x06054b50;
const SIG_CENTRAAL = 0x02014b50;
const SIG_LOKAAL = 0x04034b50;

const utf8 = new TextDecoder('utf-8');

function zoekEocd(dv, lengte) {
  const laagste = Math.max(0, lengte - 22 - 0xffff);
  for (let i = lengte - 22; i >= laagste; i--) {
    if (dv.getUint32(i, true) === SIG_EOCD) return i;
  }
  return -1;
}

/**
 * Leest de centrale map van een ZIP.
 * @param {Uint8Array} bytes
 * @returns {{ namen: string[], heeft: (naam: string) => boolean, lees: (naam: string) => Promise<Uint8Array> }}
 */
export function leesZip(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new EpubFout('notAZip');
  if (bytes.length < 22) throw new EpubFout('notAZip');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = zoekEocd(dv, bytes.length);
  if (eocd < 0) throw new EpubFout('notAZip');
  const aantal = dv.getUint16(eocd + 10, true);
  const grootte = dv.getUint32(eocd + 12, true);
  const begin = dv.getUint32(eocd + 16, true);
  if (aantal === 0xffff || grootte === 0xffffffff || begin === 0xffffffff) throw new EpubFout('zip64');
  if (begin + grootte > bytes.length) throw new EpubFout('corrupt');

  const onderdelen = new Map();
  const lijst = []; // alle onderdelen in volgorde van de centrale map, ook mappen (voor schrijfZip)
  let p = begin;
  for (let i = 0; i < aantal; i++) {
    if (p + 46 > bytes.length || dv.getUint32(p, true) !== SIG_CENTRAAL) throw new EpubFout('corrupt');
    const vlaggen = dv.getUint16(p + 8, true);
    const methode = dv.getUint16(p + 10, true);
    const gecomprimeerd = dv.getUint32(p + 20, true);
    const oorspronkelijk = dv.getUint32(p + 24, true);
    const naamLengte = dv.getUint16(p + 28, true);
    const extraLengte = dv.getUint16(p + 30, true);
    const opmerkingLengte = dv.getUint16(p + 32, true);
    const lokaal = dv.getUint32(p + 42, true);
    if (p + 46 + naamLengte > bytes.length) throw new EpubFout('corrupt');
    const naamBytes = bytes.slice(p + 46, p + 46 + naamLengte);
    const naam = utf8.decode(naamBytes);
    const kop = {
      versieMaak: dv.getUint16(p + 4, true), tijd: dv.getUint16(p + 12, true), datum: dv.getUint16(p + 14, true),
      crc: dv.getUint32(p + 16, true), intern: dv.getUint16(p + 36, true), extern: dv.getUint32(p + 38, true),
    };
    p += 46 + naamLengte + extraLengte + opmerkingLengte;
    const o = { naam, naamBytes, vlaggen, methode, gecomprimeerd, oorspronkelijk, lokaal, ...kop };
    lijst.push(o);
    if (naam.endsWith('/')) continue;
    onderdelen.set(naam, o);
  }

  /** De ruwe (nog gecomprimeerde) bytes van een onderdeel, zonder iets te veranderen. */
  function ruw(o) {
    if (o.gecomprimeerd === 0) return new Uint8Array(0);
    if (o.lokaal + 30 > bytes.length || dv.getUint32(o.lokaal, true) !== SIG_LOKAAL) throw new EpubFout('corrupt', o.naam);
    const start = o.lokaal + 30 + dv.getUint16(o.lokaal + 26, true) + dv.getUint16(o.lokaal + 28, true);
    if (start + o.gecomprimeerd > bytes.length) throw new EpubFout('corrupt', o.naam);
    return bytes.subarray(start, start + o.gecomprimeerd);
  }

  async function lees(naam) {
    const o = onderdelen.get(naam);
    if (!o) throw new EpubFout('missingEntry', naam);
    if (o.vlaggen & 1) throw new EpubFout('encrypted', naam);
    if (o.gecomprimeerd === 0xffffffff || o.oorspronkelijk === 0xffffffff) throw new EpubFout('zip64', naam);
    if (o.oorspronkelijk > MAX_ONDERDEEL_BYTES) throw new EpubFout('tooLarge', naam);
    if (o.lokaal + 30 > bytes.length || dv.getUint32(o.lokaal, true) !== SIG_LOKAAL) throw new EpubFout('corrupt', naam);
    const start = o.lokaal + 30 + dv.getUint16(o.lokaal + 26, true) + dv.getUint16(o.lokaal + 28, true);
    if (start + o.gecomprimeerd > bytes.length) throw new EpubFout('corrupt', naam);
    const ruw = bytes.subarray(start, start + o.gecomprimeerd);
    if (o.methode === 0) return ruw.slice();
    if (o.methode !== 8) throw new EpubFout('unsupportedMethod', naam);
    const uit = await inflate(ruw, o.oorspronkelijk);
    if (uit.length !== o.oorspronkelijk) throw new EpubFout('corrupt', naam);
    return uit;
  }

  return {
    namen: [...onderdelen.keys()],
    invoeren: lijst,
    ruw,
    heeft: (naam) => onderdelen.has(naam),
    lees,
  };
}

/** Pakt een raw-deflate-stroom uit, met een bovengrens op de uitvoer. */
async function inflate(ruw, verwacht) {
  const stroom = new Blob([ruw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const lezer = stroom.getReader();
  const delen = [];
  let totaal = 0;
  try {
    for (;;) {
      const { done, value } = await lezer.read();
      if (done) break;
      totaal += value.length;
      if (totaal > verwacht || totaal > MAX_ONDERDEEL_BYTES) {
        await lezer.cancel().catch(() => {});
        throw new EpubFout('corrupt');
      }
      delen.push(value);
    }
  } catch (e) {
    if (e instanceof EpubFout) throw e;
    throw new EpubFout('corrupt');
  }
  const uit = new Uint8Array(totaal);
  let o = 0;
  for (const d of delen) { uit.set(d, o); o += d.length; }
  return uit;
}

// ── Schrijven ──────────────────────────────────────────────────────────────

const CRC_TABEL = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(b) {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC_TABEL[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosTijd(d) {
  const jaar = Math.max(1980, d.getFullYear());
  return {
    tijd: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    datum: ((jaar - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/**
 * Schrijft een ZIP met dezelfde onderdelen als `bytes`, met toevoegingen en
 * vervangingen. Elk ander onderdeel wordt byte voor byte overgenomen met zijn
 * oorspronkelijke compressie (er wordt niet hercomprimeerd); alleen de kopjes
 * worden opnieuw geschreven. Volgorde blijft, behalve dat `mimetype` vooraan
 * komt. Nieuwe onderdelen worden opgeslagen zonder compressie.
 * @param {Uint8Array} bytes  het bestaande archief
 * @param {{ voeg?: Array<{naam: string, data: Uint8Array|string}>, verwijder?: string[], nu?: Date }} [opties]
 * @returns {Uint8Array}
 */
export function schrijfZip(bytes, { voeg = [], verwijder = [], nu = new Date() } = {}) {
  const zip = leesZip(bytes);
  const weg = new Set(verwijder);
  const nieuw = new Map(voeg.map((v) => [v.naam, v]));
  const enc = new TextEncoder();
  const stap = dosTijd(nu);
  const uit = [];
  const gebruikt = new Set();

  const stuk = (e, data) => ({ e, data });
  for (const e of zip.invoeren) {
    if (weg.has(e.naam)) continue;
    if (nieuw.has(e.naam)) {
      gebruikt.add(e.naam);
      const v = nieuw.get(e.naam);
      const d = typeof v.data === 'string' ? enc.encode(v.data) : v.data;
      uit.push(stuk({ naam: e.naam, naamBytes: enc.encode(e.naam), vlaggen: 0x0800, methode: 0, crc: crc32(d), gecomprimeerd: d.length, oorspronkelijk: d.length, ...stap, versieMaak: 20, intern: 0, extern: 0 }, d));
    } else {
      uit.push(stuk(e, zip.ruw(e)));
    }
  }
  for (const v of voeg) {
    if (gebruikt.has(v.naam)) continue;
    const d = typeof v.data === 'string' ? enc.encode(v.data) : v.data;
    uit.push(stuk({ naam: v.naam, naamBytes: enc.encode(v.naam), vlaggen: 0x0800, methode: 0, crc: crc32(d), gecomprimeerd: d.length, oorspronkelijk: d.length, ...stap, versieMaak: 20, intern: 0, extern: 0 }, d));
  }
  const mt = uit.findIndex((u) => u.e.naam === 'mimetype');
  if (mt > 0) uit.unshift(...uit.splice(mt, 1));

  const delen = [];
  const centraal = [];
  let offset = 0;
  for (const { e, data } of uit) {
    const vlaggen = e.vlaggen & ~0x0008; // groottes staan nu in het kopje zelf
    const lok = new DataView(new ArrayBuffer(30));
    lok.setUint32(0, SIG_LOKAAL, true); lok.setUint16(4, 20, true); lok.setUint16(6, vlaggen, true);
    lok.setUint16(8, e.methode, true); lok.setUint16(10, e.tijd, true); lok.setUint16(12, e.datum, true);
    lok.setUint32(14, e.crc, true); lok.setUint32(18, e.gecomprimeerd, true); lok.setUint32(22, e.oorspronkelijk, true);
    lok.setUint16(26, e.naamBytes.length, true);
    const kop = new Uint8Array(lok.buffer);
    delen.push(kop, e.naamBytes, data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, SIG_CENTRAAL, true); cen.setUint16(4, e.versieMaak, true); cen.setUint16(6, 20, true);
    cen.setUint16(8, vlaggen, true); cen.setUint16(10, e.methode, true); cen.setUint16(12, e.tijd, true); cen.setUint16(14, e.datum, true);
    cen.setUint32(16, e.crc, true); cen.setUint32(20, e.gecomprimeerd, true); cen.setUint32(24, e.oorspronkelijk, true);
    cen.setUint16(28, e.naamBytes.length, true); cen.setUint16(36, e.intern, true); cen.setUint32(38, e.extern, true);
    cen.setUint32(42, offset, true);
    centraal.push(new Uint8Array(cen.buffer), e.naamBytes);
    offset += kop.length + e.naamBytes.length + data.length;
  }
  const cenGrootte = centraal.reduce((n, d) => n + d.length, 0);
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, SIG_EOCD, true); eocd.setUint16(8, uit.length, true); eocd.setUint16(10, uit.length, true);
  eocd.setUint32(12, cenGrootte, true); eocd.setUint32(16, offset, true);
  const alles = [...delen, ...centraal, new Uint8Array(eocd.buffer)];
  const totaal = new Uint8Array(alles.reduce((n, d) => n + d.length, 0));
  let o = 0;
  for (const d of alles) { totaal.set(d, o); o += d.length; }
  return totaal;
}

/** Raw deflate van `data` (CompressionStream, aanwezig in WebView2, browsers en Node >= 18). */
async function deflate(data) {
  const stroom = new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stroom).arrayBuffer());
}

/**
 * Een ZIP van niets maken. `opslaan: true` bewaart een onderdeel zonder
 * compressie (mimetype, afbeeldingen die al gecomprimeerd zijn); de rest wordt
 * gedeflate. De volgorde blijft zoals opgegeven: zet `mimetype` vooraan.
 * @param {Array<{ naam: string, data: Uint8Array|string, opslaan?: boolean }>} onderdelen
 * @returns {Promise<Uint8Array>}
 */
export async function schrijfNieuweZip(onderdelen, { nu = new Date() } = {}) {
  const enc = new TextEncoder();
  const stap = dosTijd(nu);
  const delen = [];
  const centraal = [];
  let offset = 0;
  for (const o of onderdelen) {
    const naamBytes = enc.encode(o.naam);
    const data = typeof o.data === 'string' ? enc.encode(o.data) : o.data;
    const klein = data.length < 64;
    const ruw = o.opslaan || klein ? data : await deflate(data);
    const methode = ruw === data ? 0 : 8;
    const crc = crc32(data);
    const lok = new DataView(new ArrayBuffer(30));
    lok.setUint32(0, SIG_LOKAAL, true); lok.setUint16(4, 20, true); lok.setUint16(6, 0x0800, true);
    lok.setUint16(8, methode, true); lok.setUint16(10, stap.tijd, true); lok.setUint16(12, stap.datum, true);
    lok.setUint32(14, crc, true); lok.setUint32(18, ruw.length, true); lok.setUint32(22, data.length, true);
    lok.setUint16(26, naamBytes.length, true);
    const kop = new Uint8Array(lok.buffer);
    delen.push(kop, naamBytes, ruw);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, SIG_CENTRAAL, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true); cen.setUint16(10, methode, true); cen.setUint16(12, stap.tijd, true); cen.setUint16(14, stap.datum, true);
    cen.setUint32(16, crc, true); cen.setUint32(20, ruw.length, true); cen.setUint32(24, data.length, true);
    cen.setUint16(28, naamBytes.length, true); cen.setUint32(42, offset, true);
    centraal.push(new Uint8Array(cen.buffer), naamBytes);
    offset += kop.length + naamBytes.length + ruw.length;
  }
  const cenGrootte = centraal.reduce((n, d) => n + d.length, 0);
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, SIG_EOCD, true); eocd.setUint16(8, onderdelen.length, true); eocd.setUint16(10, onderdelen.length, true);
  eocd.setUint32(12, cenGrootte, true); eocd.setUint32(16, offset, true);
  const alles = [...delen, ...centraal, new Uint8Array(eocd.buffer)];
  const totaal = new Uint8Array(alles.reduce((n, d) => n + d.length, 0));
  let o = 0;
  for (const d of alles) { totaal.set(d, o); o += d.length; }
  return totaal;
}
