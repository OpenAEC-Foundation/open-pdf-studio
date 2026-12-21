// Een kleine XML-lezer voor de bestanden van een EPUB (container.xml, OPF,
// nav-document, toc.ncx). Bewust klein en zonder DOM, zodat hij ook in Node
// draait. Voorvoegsels van namespaces worden weggelaten (dc:title -> title);
// onbekende entiteiten (bv. &nbsp; in een nav-document) blijven staan als
// spatie of als hun tekst. Geen DTD-verwerking: nooit een externe entiteit.

const ENTITEITEN = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

export function decodeEntiteiten(tekst) {
  return String(tekst).replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);/g, (m, naam) => {
    if (naam[0] === '#') {
      const code = naam[1] === 'x' || naam[1] === 'X' ? parseInt(naam.slice(2), 16) : parseInt(naam.slice(1), 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return '';
      try { return String.fromCodePoint(code); } catch { return ''; }
    }
    return Object.prototype.hasOwnProperty.call(ENTITEITEN, naam) ? ENTITEITEN[naam] : m;
  });
}

const lokaleNaam = (n) => { const i = n.indexOf(':'); return i >= 0 ? n.slice(i + 1) : n; };

function leesAttributen(tekst) {
  const attrs = {};
  const re = /([^\s=/"'<>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(tekst))) attrs[lokaleNaam(m[1])] = decodeEntiteiten(m[2] ?? m[3] ?? '');
  return attrs;
}

/**
 * @typedef {{ naam: string, attrs: Record<string,string>, kinderen: Array<XmlKnoop|string>, ouder: XmlKnoop|null }} XmlKnoop
 * @param {string} bron
 * @returns {XmlKnoop} een kunstmatige wortel; de echte root is wortel.kinderen[0]
 */
export function leesXml(bron) {
  let tekst = String(bron || '').replace(/^\uFEFF/, '');
  tekst = tekst.replace(/<!--[\s\S]*?-->/g, '').replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!DOCTYPE[^>[]*(\[[\s\S]*?\])?\s*>/gi, '');
  const wortel = { naam: '#wortel', attrs: {}, kinderen: [], ouder: null };
  let huidig = wortel;
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([^\s/>!?]+)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(tekst))) {
    if (m[1] !== undefined) { huidig.kinderen.push(m[1]); continue; }
    if (m[6] !== undefined) { huidig.kinderen.push(decodeEntiteiten(m[6])); continue; }
    const sluit = m[2] === '/';
    const naam = lokaleNaam(m[3]);
    if (sluit) {
      // Naar boven tot de passende open tag; een losse sluit-tag wordt genegeerd.
      let k = huidig;
      while (k && k !== wortel && k.naam !== naam) k = k.ouder;
      if (k && k !== wortel) huidig = k.ouder || wortel;
      continue;
    }
    const knoop = { naam, attrs: leesAttributen(m[4]), kinderen: [], ouder: huidig };
    huidig.kinderen.push(knoop);
    if (m[5] !== '/') huidig = knoop;
  }
  return wortel;
}

/** Alle afstammelingen (diepte eerst) met deze lokale naam. */
export function vindAlle(knoop, naam, uit = []) {
  for (const k of knoop.kinderen) {
    if (typeof k === 'string') continue;
    if (k.naam === naam) uit.push(k);
    vindAlle(k, naam, uit);
  }
  return uit;
}

export function vindEerste(knoop, naam) {
  for (const k of knoop.kinderen) {
    if (typeof k === 'string') continue;
    if (k.naam === naam) return k;
    const r = vindEerste(k, naam);
    if (r) return r;
  }
  return null;
}

/** De directe kinderelementen, eventueel gefilterd op naam. */
export function kinderen(knoop, naam = null) {
  return knoop.kinderen.filter((k) => typeof k !== 'string' && (!naam || k.naam === naam));
}

/** Alle tekst binnen de knoop, samengevoegd en met witruimte ingekort. */
export function tekstVan(knoop) {
  if (typeof knoop === 'string') return knoop;
  return knoop.kinderen.map(tekstVan).join('');
}

export const compact = (s) => String(s).replace(/\s+/g, ' ').trim();
