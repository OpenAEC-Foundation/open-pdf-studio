// Een EPUB lezen: container -> OPF -> metadata, manifest, ruggengraat (spine)
// en inhoudsopgave (EPUB 3 nav, anders EPUB 2 toc.ncx), plus het weigeren van
// boeken met kopieerbeveiliging (DRM). Puur: werkt op bytes, geen DOM.
//
// Een boek met DRM wordt nooit ontsleuteld; we weigeren met een duidelijke
// melding. Alleen het verhullen van lettertypen (IDPF-/Adobe-algoritme) is
// geen DRM: die lettertypen laden we niet en het boek valt terug op de
// lettertypen van de lezer.

import { EpubFout, leesZip } from './zip.js';
import { leesXml, vindAlle, vindEerste, kinderen, tekstVan, compact } from './xml-mini.js';
import { losOp, fragmentVan } from './epub-pad.js';

const LETTERTYPE_VERHULLING = new Set([
  'http://www.idpf.org/2008/embedding',
  'http://ns.adobe.com/pdf/enc#RC',
]);

const HTML_TYPEN = new Set(['application/xhtml+xml', 'text/html', 'application/xml', 'text/xml']);

/** Decodeert de bytes van een tekstbestand met oog voor BOM en declaratie. */
export function decodeTekst(bytes) {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  const kop = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 512)));
  const m = /<\?xml[^>]*encoding\s*=\s*["']([\w.:-]+)["']/i.exec(kop) || /<meta[^>]*charset\s*=\s*["']?([\w.:-]+)/i.exec(kop);
  const label = m ? m[1].toLowerCase() : 'utf-8';
  if (label !== 'utf-8' && label !== 'utf8') {
    try { return new TextDecoder(label).decode(bytes); } catch { /* onbekend label: utf-8 */ }
  }
  return new TextDecoder('utf-8').decode(bytes);
}

/** Zoekt DRM; geeft de paden van verhulde lettertypen terug of gooit EpubFout('drm'). */
async function controleerBeveiliging(zip) {
  if (zip.heeft('META-INF/rights.xml')) throw new EpubFout('drm');
  const verborgen = new Set();
  if (!zip.heeft('META-INF/encryption.xml')) return verborgen;
  const xml = leesXml(decodeTekst(await zip.lees('META-INF/encryption.xml')));
  for (const data of vindAlle(xml, 'EncryptedData')) {
    const methode = vindEerste(data, 'EncryptionMethod');
    const algoritme = methode?.attrs.Algorithm || '';
    if (!LETTERTYPE_VERHULLING.has(algoritme)) throw new EpubFout('drm');
    const bron = vindEerste(data, 'CipherReference');
    const pad = bron ? losOp('/', bron.attrs.URI || '') : null;
    if (pad) verborgen.add(pad);
  }
  return verborgen;
}

function leesMetadata(opf) {
  const meta = vindEerste(opf, 'metadata');
  const lijst = (naam) => (meta ? kinderen(meta, naam).map((k) => compact(tekstVan(k))).filter(Boolean) : []);
  return {
    titel: lijst('title')[0] || '',
    auteur: lijst('creator').join(', '),
    taal: lijst('language')[0] || '',
    identifier: lijst('identifier')[0] || '',
  };
}

function leesManifest(opf, opfPad) {
  const manifest = new Map();
  const man = vindEerste(opf, 'manifest');
  for (const item of man ? kinderen(man, 'item') : []) {
    const id = item.attrs.id;
    const pad = losOp(opfPad, item.attrs.href);
    if (!id || !pad) continue;
    manifest.set(id, {
      id, pad, mediaType: (item.attrs['media-type'] || '').toLowerCase(),
      eigenschappen: (item.attrs.properties || '').split(/\s+/).filter(Boolean),
    });
  }
  return manifest;
}

function leesNavLijst(ol, basisPad, naarSpine) {
  const uit = [];
  for (const li of kinderen(ol, 'li')) {
    const a = vindEerste(li, 'a');
    const sp = kinderen(li).find((k) => k.naam === 'span');
    const label = compact(tekstVan(a || sp || { kinderen: [] }));
    const href = a?.attrs.href || '';
    const pad = losOp(basisPad, href);
    const sub = kinderen(li, 'ol')[0];
    const kind = sub ? leesNavLijst(sub, basisPad, naarSpine) : [];
    if (!label && kind.length === 0) continue;
    uit.push({ label, pad, fragment: fragmentVan(href), spine: pad !== null && naarSpine.has(pad) ? naarSpine.get(pad) : -1, kinderen: kind });
  }
  return uit;
}

function leesNcxPunten(knoop, basisPad, naarSpine) {
  const uit = [];
  for (const punt of kinderen(knoop, 'navPoint')) {
    const label = compact(tekstVan(vindEerste(punt, 'navLabel') || { kinderen: [] }));
    const src = kinderen(punt, 'content')[0]?.attrs.src || '';
    const pad = losOp(basisPad, src);
    uit.push({ label, pad, fragment: fragmentVan(src), spine: pad !== null && naarSpine.has(pad) ? naarSpine.get(pad) : -1, kinderen: leesNcxPunten(punt, basisPad, naarSpine) });
  }
  return uit;
}

async function leesInhoud(zip, manifest, opf, naarSpine) {
  const nav = [...manifest.values()].find((i) => i.eigenschappen.includes('nav'));
  if (nav && zip.heeft(nav.pad)) {
    try {
      const xml = leesXml(decodeTekst(await zip.lees(nav.pad)));
      const navs = vindAlle(xml, 'nav');
      const toc = navs.find((n) => /(^|\s)toc(\s|$)/.test(n.attrs.type || '')) || navs[0];
      const ol = toc ? vindEerste(toc, 'ol') : null;
      if (ol) {
        const lijst = leesNavLijst(ol, nav.pad, naarSpine);
        if (lijst.length) return lijst;
      }
    } catch { /* val terug op de NCX */ }
  }
  const spineKnoop = vindEerste(opf, 'spine');
  const ncx = (spineKnoop?.attrs.toc && manifest.get(spineKnoop.attrs.toc))
    || [...manifest.values()].find((i) => i.mediaType === 'application/x-dtbncx+xml');
  if (ncx && zip.heeft(ncx.pad)) {
    try {
      const xml = leesXml(decodeTekst(await zip.lees(ncx.pad)));
      const map = vindEerste(xml, 'navMap');
      if (map) return leesNcxPunten(map, ncx.pad, naarSpine);
    } catch { /* geen bruikbare inhoudsopgave */ }
  }
  return [];
}

/**
 * Leest een EPUB.
 * @param {Uint8Array} bytes
 * @returns {Promise<Book>}
 *
 * @typedef {{ id: string, pad: string, mediaType: string, lineair: boolean }} SpineItem
 * @typedef {{ label: string, pad: string|null, fragment: string, spine: number, kinderen: TocItem[] }} TocItem
 * @typedef {{
 *   metadata: {titel: string, auteur: string, taal: string},
 *   opfPad: string, spine: SpineItem[], toc: TocItem[], omslagPad: string|null,
 *   verborgen: Set<string>,
 *   heeft: (pad: string) => boolean,
 *   lees: (pad: string) => Promise<Uint8Array>,
 *   leesTekst: (pad: string) => Promise<string>,
 *   mediaTypeVan: (pad: string) => string,
 * }} Book
 */
export async function leesEpub(bytes) {
  const zip = leesZip(bytes);
  const verborgen = await controleerBeveiliging(zip);
  if (!zip.heeft('META-INF/container.xml')) throw new EpubFout('notAnEpub');
  const container = leesXml(decodeTekst(await zip.lees('META-INF/container.xml')));
  const root = vindAlle(container, 'rootfile').find((r) => r.attrs['full-path']) || null;
  const opfPad = root ? losOp('/', root.attrs['full-path']) : null;
  if (!opfPad || !zip.heeft(opfPad)) throw new EpubFout('notAnEpub');
  const opf = leesXml(decodeTekst(await zip.lees(opfPad)));
  const manifest = leesManifest(opf, opfPad);

  const spineKnoop = vindEerste(opf, 'spine');
  const spine = [];
  for (const ref of spineKnoop ? kinderen(spineKnoop, 'itemref') : []) {
    const item = manifest.get(ref.attrs.idref);
    if (!item || !zip.heeft(item.pad) || !HTML_TYPEN.has(item.mediaType)) continue;
    spine.push({ id: item.id, pad: item.pad, mediaType: item.mediaType, lineair: ref.attrs.linear !== 'no' });
  }
  if (spine.length === 0) throw new EpubFout('empty');
  const naarSpine = new Map(spine.map((s, i) => [s.pad, i]));

  let omslagPad = null;
  const omslagItem = [...manifest.values()].find((i) => i.eigenschappen.includes('cover-image'))
    || manifest.get(vindAlle(opf, 'meta').find((m) => m.attrs.name === 'cover')?.attrs.content || '');
  if (omslagItem && zip.heeft(omslagItem.pad)) omslagPad = omslagItem.pad;

  const toc = await leesInhoud(zip, manifest, opf, naarSpine);
  const typen = new Map([...manifest.values()].map((i) => [i.pad, i.mediaType]));

  return {
    metadata: leesMetadata(opf),
    opfPad, spine, toc, omslagPad, verborgen,
    heeft: (pad) => zip.heeft(pad),
    lees: (pad) => zip.lees(pad),
    leesTekst: async (pad) => decodeTekst(await zip.lees(pad)),
    mediaTypeVan: (pad) => typen.get(pad) || '',
  };
}

/** Vlakke lijst van de inhoudsopgave met niveau, voor weergave in een lijst. */
export function vlakInhoud(toc, niveau = 0, uit = []) {
  for (const t of toc) {
    uit.push({ ...t, niveau });
    vlakInhoud(t.kinderen, niveau + 1, uit);
  }
  return uit;
}

/**
 * Hoeveel hoofdstukken (vanaf het begin van de ruggengraat) staan vóór het
 * eerste item van de inhoudsopgave: een omslag, een titelpagina. Zonder
 * (bruikbare) inhoudsopgave 0.
 */
export function aantalVoorInhoud(vlak) {
  const eerste = vlak.filter((v) => v.spine >= 0).map((v) => v.spine);
  return eerste.length ? Math.max(0, Math.min(...eerste)) : 0;
}

/**
 * Wat is een hoofdstuk dat niet in de inhoudsopgave staat? 'cover' voor het
 * eerste als het boek een omslag heeft, 'title' voor een titelpagina daarna,
 * anders null (dan een nummer).
 */
export function voorInhoudSoort(vlak, index, { heeftOmslag = false } = {}) {
  if (index >= aantalVoorInhoud(vlak)) return null;
  return index === 0 && heeftOmslag ? 'cover' : 'title';
}

/** Index in de inhoudsopgave van het hoofdstuk dat bij deze spine-positie hoort (laatste item <= spine), of -1. */
export function inhoudsItemVoorSpine(vlak, spineIndex) {
  let gevonden = -1;
  for (let i = 0; i < vlak.length; i++) {
    if (vlak[i].spine !== -1 && vlak[i].spine <= spineIndex) gevonden = i;
  }
  return gevonden;
}
