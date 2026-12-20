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
    const naam = utf8.decode(bytes.subarray(p + 46, p + 46 + naamLengte));
    p += 46 + naamLengte + extraLengte + opmerkingLengte;
    if (naam.endsWith('/')) continue;
    onderdelen.set(naam, { naam, vlaggen, methode, gecomprimeerd, oorspronkelijk, lokaal });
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
