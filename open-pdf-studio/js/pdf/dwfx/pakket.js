// Lezen van een DWFx-pakket (#1367).
//
// Een DWFx is een OPC-pakket (ZIP). De 2D-bladen staan erin als XPS-
// compatibele FixedPage-XAML; de volgorde volgt de keten
//   _rels/.rels -> FixedDocumentSequence -> FixedDocument -> PageContent.
// Dit bestand leest de ZIP lui (pas uitpakken als een onderdeel nodig is: een
// DWFx kan ook grote 3D-secties bevatten die we niet gebruiken), zoekt de
// bladen op, lost relatieve verwijzingen op en ontsleutelt ingesloten fonts.
//
// Puur: geen app- of DOM-afhankelijkheden, zodat de unit-tests het onder Node
// kunnen draaien. Uitpakken gaat via de DecompressionStream van het platform
// (WebView en Node 18+), net als js/bcf/bcf-zip.js.

const decoder = new TextDecoder('utf-8');

// ── XML ──────────────────────────────────────────────────────────────────────
// Een kleine, vergevingsgezinde XML-lezer: elementen en attributen, meer heeft
// FixedPage-XAML niet nodig. Tekstinhoud wordt overgeslagen.

const ENTITEITEN = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function ontsnap(waarde) {
  if (waarde.indexOf('&') < 0) return waarde;
  return waarde.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (heel, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(code); } catch { return heel; }
    }
    return ENTITEITEN[e] ?? heel;
  });
}

function isWit(c) {
  return c === 32 || c === 9 || c === 10 || c === 13;
}

/**
 * Leest XML naar een boom van { naam, attrs, kinderen }. `naam` is de lokale
 * naam (zonder voorvoegsel); attributen behouden hun volledige naam.
 * @param {string} tekst
 * @returns {{naam: string, attrs: Record<string, string>, kinderen: Array}|null} het wortelelement
 */
export function leesXml(tekst) {
  const bron = String(tekst || '');
  const wortel = { naam: '#document', attrs: {}, kinderen: [] };
  const stapel = [wortel];
  const n = bron.length;
  let i = bron.charCodeAt(0) === 0xfeff ? 1 : 0;
  while (i < n) {
    const lt = bron.indexOf('<', i);
    if (lt < 0) break;
    const volgend = bron.charCodeAt(lt + 1);
    if (bron.startsWith('<!--', lt)) {
      const eind = bron.indexOf('-->', lt + 4);
      i = eind < 0 ? n : eind + 3;
      continue;
    }
    if (bron.startsWith('<![CDATA[', lt)) {
      const eind = bron.indexOf(']]>', lt + 9);
      i = eind < 0 ? n : eind + 3;
      continue;
    }
    if (volgend === 63 /* ? */) {
      const eind = bron.indexOf('?>', lt + 2);
      i = eind < 0 ? n : eind + 2;
      continue;
    }
    if (volgend === 33 /* ! */) {
      const eind = bron.indexOf('>', lt + 2);
      i = eind < 0 ? n : eind + 1;
      continue;
    }
    if (volgend === 47 /* / */) {
      const eind = bron.indexOf('>', lt + 2);
      const volleNaam = bron.slice(lt + 2, eind < 0 ? n : eind).trim();
      const lokaal = volleNaam.slice(volleNaam.indexOf(':') + 1);
      // Vergevingsgezind: sluit tot en met het passende element.
      for (let s = stapel.length - 1; s > 0; s--) {
        if (stapel[s].naam === lokaal) { stapel.length = s; break; }
      }
      i = eind < 0 ? n : eind + 1;
      continue;
    }
    // Starttag.
    let p = lt + 1;
    while (p < n) {
      const c = bron.charCodeAt(p);
      if (isWit(c) || c === 47 || c === 62) break;
      p++;
    }
    const volleNaam = bron.slice(lt + 1, p);
    const el = { naam: volleNaam.slice(volleNaam.indexOf(':') + 1), attrs: {}, kinderen: [] };
    let leeg = false;
    for (;;) {
      while (p < n && isWit(bron.charCodeAt(p))) p++;
      if (p >= n) break;
      const c = bron.charCodeAt(p);
      if (c === 62 /* > */) { p++; break; }
      if (c === 47 /* / */) {
        leeg = true;
        const eind = bron.indexOf('>', p);
        p = eind < 0 ? n : eind + 1;
        break;
      }
      const start = p;
      while (p < n) {
        const d = bron.charCodeAt(p);
        if (d === 61 || isWit(d) || d === 62 || d === 47) break;
        p++;
      }
      const attrNaam = bron.slice(start, p);
      while (p < n && isWit(bron.charCodeAt(p))) p++;
      if (bron.charCodeAt(p) !== 61 /* = */) {
        if (p === start) p++; // onleesbaar teken: overslaan
        continue;
      }
      p++;
      while (p < n && isWit(bron.charCodeAt(p))) p++;
      const quote = bron[p];
      if (quote !== '"' && quote !== "'") continue;
      const eind = bron.indexOf(quote, p + 1);
      const waarde = bron.slice(p + 1, eind < 0 ? n : eind);
      p = eind < 0 ? n : eind + 1;
      if (attrNaam) el.attrs[attrNaam] = ontsnap(waarde);
    }
    stapel[stapel.length - 1].kinderen.push(el);
    if (!leeg) stapel.push(el);
    i = p;
  }
  return wortel.kinderen[0] || null;
}

/** De kindelementen met deze lokale naam. */
export function kinderenMet(el, naam) {
  return (el?.kinderen || []).filter((k) => k.naam === naam);
}

/** De waarde van x:Key (of een ander voorvoegsel). */
export function sleutelVan(el) {
  if (!el) return null;
  for (const [k, v] of Object.entries(el.attrs)) {
    if (k === 'Key' || k.endsWith(':Key')) return v;
  }
  return null;
}

// ── ZIP ──────────────────────────────────────────────────────────────────────

async function inflateRaw(bytes, verwacht) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('DecompressionStream unavailable');
  }
  const lezer = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const stukken = [];
  let lengte = 0;
  try {
    for (;;) {
      const { done, value } = await lezer.read();
      if (done) break;
      lengte += value.length;
      // Een onderdeel dat veel groter uitpakt dan het opgeeft, is kapot of
      // kwaadaardig: stoppen in plaats van het geheugen vol te laten lopen.
      if (verwacht >= 0 && lengte > verwacht + 1024) throw new Error('ZIP entry larger than declared');
      stukken.push(value);
    }
  } finally {
    try { await lezer.cancel(); } catch { /* al klaar */ }
  }
  const uit = new Uint8Array(lengte);
  let op = 0;
  for (const s of stukken) { uit.set(s, op); op += s.length; }
  return uit;
}

function zoekEocd(view, len) {
  const min = Math.max(0, len - 22 - 65535);
  for (let i = len - 22; i >= min; i--) {
    if (view.getUint32(i, true) === 0x06054b50) return i;
  }
  return -1;
}

function leesZipInhoud(buf) {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const eocd = zoekEocd(view, buf.length);
  if (eocd < 0) throw new Error('not a ZIP package');
  let aantal = view.getUint16(eocd + 10, true);
  let ptr = view.getUint32(eocd + 16, true);
  // ZIP64: de echte waarden staan in het ZIP64-eindrecord.
  if ((aantal === 0xffff || ptr === 0xffffffff) && eocd >= 20 && view.getUint32(eocd - 20, true) === 0x07064b50) {
    const rec = Number(view.getBigUint64(eocd - 20 + 8, true));
    if (rec + 56 <= buf.length && view.getUint32(rec, true) === 0x06064b50) {
      aantal = Number(view.getBigUint64(rec + 32, true));
      ptr = Number(view.getBigUint64(rec + 48, true));
    }
  }
  const items = [];
  for (let i = 0; i < aantal; i++) {
    if (ptr + 46 > buf.length || view.getUint32(ptr, true) !== 0x02014b50) break;
    const vlaggen = view.getUint16(ptr + 8, true);
    const methode = view.getUint16(ptr + 10, true);
    const gepakt = view.getUint32(ptr + 20, true);
    const grootte = view.getUint32(ptr + 24, true);
    const naamLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const lokaal = view.getUint32(ptr + 42, true);
    const naam = decoder.decode(buf.subarray(ptr + 46, ptr + 46 + naamLen));
    ptr += 46 + naamLen + extraLen + commentLen;
    if (naam.endsWith('/')) continue;
    items.push({ naam, methode, gepakt, grootte, lokaal, versleuteld: (vlaggen & 1) === 1 });
  }
  return items;
}

async function pakUit(buf, item) {
  if (item.versleuteld) throw new Error('encrypted ZIP entries are not supported');
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (view.getUint32(item.lokaal, true) !== 0x04034b50) throw new Error(`broken ZIP entry ${item.naam}`);
  const start = item.lokaal + 30 + view.getUint16(item.lokaal + 26, true) + view.getUint16(item.lokaal + 28, true);
  const ruw = buf.subarray(start, Math.min(buf.length, start + item.gepakt));
  if (item.methode === 0) return ruw.slice();
  if (item.methode === 8) return inflateRaw(ruw, item.grootte);
  throw new Error(`unsupported ZIP compression method ${item.methode}`);
}

// ── Onderdeelnamen ───────────────────────────────────────────────────────────

/** '/Documents/1/Pages/1.fpage' voor elke schrijfwijze van een onderdeelnaam. */
export function normaliseerDeel(naam) {
  let s = String(naam || '').replace(/\\/g, '/');
  s = s.replace(/[?#].*$/, '');
  try { s = decodeURIComponent(s); } catch { /* laat staan */ }
  const delen = [];
  for (const d of s.split('/')) {
    if (!d || d === '.') continue;
    if (d === '..') delen.pop();
    else delen.push(d);
  }
  return '/' + delen.join('/');
}

/**
 * Lost een verwijzing op ten opzichte van het onderdeel waarin ze staat.
 * Absolute verwijzingen ('/...') blijven absoluut.
 */
export function losVerwijzingOp(basisDeel, uri) {
  const u = String(uri || '').trim();
  if (!u) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return null; // pack://, http:// en zo: niet in dit pakket
  if (u.startsWith('/')) return normaliseerDeel(u);
  const basis = String(basisDeel || '/');
  const map = basis.slice(0, basis.lastIndexOf('/') + 1);
  return normaliseerDeel(map + u);
}

/** Het relatie-onderdeel van een onderdeel: /a/b.x -> /a/_rels/b.x.rels */
function relsVan(deel) {
  const i = deel.lastIndexOf('/');
  return `${deel.slice(0, i)}/_rels/${deel.slice(i + 1)}.rels`;
}

const STUK = /^(.*)\/\[(\d+)\](\.last)?\.piece$/i;

/**
 * Opent een DWFx- (of XPS-)pakket.
 * @param {Uint8Array|ArrayBuffer} bytes
 */
export function openPakket(bytes) {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const items = leesZipInhoud(buf);
  // naam (kleine letters) -> lijst van stukken in volgorde. OPC-namen zijn
  // hoofdletterongevoelig; een groot onderdeel mag in stukken staan.
  const onderdelen = new Map();
  for (const item of items) {
    let naam = normaliseerDeel(item.naam);
    let volgorde = 0;
    const stuk = STUK.exec(naam);
    if (stuk) { naam = stuk[1]; volgorde = Number(stuk[2]); }
    const sleutel = naam.toLowerCase();
    if (!onderdelen.has(sleutel)) onderdelen.set(sleutel, { naam, stukken: [] });
    onderdelen.get(sleutel).stukken.push({ volgorde, item });
  }
  for (const o of onderdelen.values()) o.stukken.sort((a, b) => a.volgorde - b.volgorde);

  const cache = new Map();
  const xmlCache = new Map();

  const pakket = {
    /** Alle onderdeelnamen. */
    namen: () => [...onderdelen.values()].map((o) => o.naam),
    bestaat: (deel) => onderdelen.has(normaliseerDeel(deel).toLowerCase()),
    /** De bytes van een onderdeel, of null als het er niet is. */
    async lees(deel) {
      const sleutel = normaliseerDeel(deel).toLowerCase();
      const o = onderdelen.get(sleutel);
      if (!o) return null;
      if (!cache.has(sleutel)) {
        cache.set(sleutel, (async () => {
          const delen = [];
          for (const s of o.stukken) delen.push(await pakUit(buf, s.item));
          if (delen.length === 1) return delen[0];
          const totaal = delen.reduce((t, d) => t + d.length, 0);
          const uit = new Uint8Array(totaal);
          let op = 0;
          for (const d of delen) { uit.set(d, op); op += d.length; }
          return uit;
        })());
      }
      return cache.get(sleutel);
    },
    async leesTekst(deel) {
      const b = await pakket.lees(deel);
      if (!b) return null;
      // UTF-16 met BOM komt in XPS voor.
      if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
      if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
      return decoder.decode(b);
    },
    /** Het wortelelement van een XML-onderdeel (gecachet). */
    async leesXml(deel) {
      const sleutel = normaliseerDeel(deel).toLowerCase();
      if (!xmlCache.has(sleutel)) {
        xmlCache.set(sleutel, pakket.leesTekst(deel).then((t) => (t == null ? null : leesXml(t))));
      }
      return xmlCache.get(sleutel);
    },
    /** De relaties van een onderdeel ('/' voor het pakket zelf). */
    async relaties(deel) {
      const relsDeel = deel === '/' ? '/_rels/.rels' : relsVan(normaliseerDeel(deel));
      const xml = await pakket.leesXml(relsDeel);
      if (!xml) return [];
      return kinderenMet(xml, 'Relationship').map((r) => ({
        type: r.attrs.Type || '',
        doel: r.attrs.TargetMode === 'External' ? null : losVerwijzingOp(deel === '/' ? '/' : deel, r.attrs.Target),
      })).filter((r) => r.doel);
    },
  };
  return pakket;
}

function natuurlijk(a, b) {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/**
 * De bladen van het pakket, in documentvolgorde.
 * @returns {Promise<Array<{deel: string, breedte?: number, hoogte?: number}>>}
 */
export async function zoekBladen(pakket) {
  const bladen = [];
  const rels = await pakket.relaties('/');
  const reeksen = rels.filter((r) => /\/fixedrepresentation$/i.test(r.type)).map((r) => r.doel);
  for (const reeks of reeksen) {
    const fds = await pakket.leesXml(reeks);
    if (!fds) continue;
    // Soms wijst de relatie direct naar een FixedDocument.
    const documenten = fds.naam === 'FixedDocument'
      ? [reeks]
      : kinderenMet(fds, 'DocumentReference').map((d) => losVerwijzingOp(reeks, d.attrs.Source)).filter(Boolean);
    for (const docDeel of documenten) {
      const fdoc = await pakket.leesXml(docDeel);
      if (!fdoc) continue;
      for (const pc of kinderenMet(fdoc, 'PageContent')) {
        const deel = losVerwijzingOp(docDeel, pc.attrs.Source);
        if (!deel || !pakket.bestaat(deel)) continue;
        const breedte = parseFloat(pc.attrs.Width);
        const hoogte = parseFloat(pc.attrs.Height);
        bladen.push({
          deel,
          ...(Number.isFinite(breedte) ? { breedte } : {}),
          ...(Number.isFinite(hoogte) ? { hoogte } : {}),
        });
      }
    }
  }
  if (bladen.length) return bladen;
  // Geen (bruikbare) documentreeks: elk FixedPage-onderdeel, op naam.
  return pakket.namen().filter((n) => /\.fpage$/i.test(n)).sort(natuurlijk).map((deel) => ({ deel }));
}

/**
 * Een verborgen ("obfuscated") font uit een XPS-pakket terugzetten: de eerste
 * 32 bytes zijn ge-XOR'd met de GUID uit de bestandsnaam (ECMA-388, 9.1.7.3).
 * Andere fonts komen ongewijzigd terug.
 */
export function ontsleutelFont(deel, bytes) {
  if (!/\.odttf$/i.test(deel || '') || !bytes || bytes.length < 32) return bytes;
  const naam = deel.slice(deel.lastIndexOf('/') + 1).replace(/\.[^.]*$/, '');
  const hex = naam.replace(/[^0-9a-fA-F]/g, '');
  if (hex.length !== 32) return bytes;
  const guid = [];
  for (let i = 0; i < 16; i++) guid.push(parseInt(hex.slice(i * 2, i * 2 + 2), 16));
  // Bytevolgorde van de GUID-structuur, omgekeerd.
  const volgorde = [15, 14, 13, 12, 11, 10, 9, 8, 6, 7, 4, 5, 0, 1, 2, 3];
  const uit = bytes.slice();
  for (let i = 0; i < 16; i++) {
    uit[i] ^= guid[volgorde[i]];
    uit[i + 16] ^= guid[volgorde[i]];
  }
  return uit;
}
