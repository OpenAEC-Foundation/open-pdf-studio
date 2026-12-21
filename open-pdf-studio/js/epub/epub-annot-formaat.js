// Het bestandsformaat van aantekeningen in een EPUB: één extra bestand,
// META-INF/org.openaec.annotations.json (zie docs/epub-annotaties-formaat.md).
// Andere lezers negeren onbekende bestanden in META-INF. De vorm lijkt op het
// W3C Web Annotation Data Model: motivation, body, target met een
// TextPositionSelector en een TextQuoteSelector.
//
// Onbekende velden (van een nieuwere versie of een ander programma) blijven
// bewaard en gaan bij het terugschrijven weer mee.
//
// Puur: geen DOM.

export const BESTAND = 'META-INF/org.openaec.annotations.json';
export const VERSIE = 1;
export const KLEUREN = ['yellow', 'green', 'blue', 'pink'];
export const SOORTEN = ['highlight', 'underline', 'note'];

const BEKEND = new Set(['id', 'type', 'created', 'modified', 'creator', 'motivation', 'body', 'target', 'opds:color', 'opds:kind']);
const BEKEND_BODY = new Set(['type', 'value', 'format']);
const BEKEND_DOEL = new Set(['source', 'selector']);

/** Een nieuw, wereldwijd uniek id. */
export function maakId() {
  const u = globalThis.crypto?.randomUUID?.()
    || 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16); });
  return `urn:uuid:${u}`;
}

const isoNu = () => new Date().toISOString();
const geldigeKleur = (k) => (KLEUREN.includes(k) ? k : 'yellow');
const geldigeSoort = (s) => (SOORTEN.includes(s) ? s : 'highlight');

/**
 * Een nieuwe aantekening.
 * @param {object} o  { pad, spine, start, einde, citaat, voor, na, kleur, soort, notitie, auteur, nu }
 */
export function maakAantekening(o) {
  const nu = o.nu || isoNu();
  return {
    id: o.id || maakId(),
    pad: o.pad,
    spine: Number.isInteger(o.spine) ? o.spine : -1,
    start: o.start, einde: o.einde,
    citaat: o.citaat || '', voor: o.voor || '', na: o.na || '',
    kleur: geldigeKleur(o.kleur),
    soort: geldigeSoort(o.soort),
    notitie: o.notitie || '',
    auteur: o.auteur || '',
    gemaakt: o.gemaakt || nu,
    gewijzigd: o.gewijzigd || nu,
    extra: o.extra || {},
  };
}

function naarJson(a) {
  const selectors = [
    { type: 'TextPositionSelector', start: a.start, end: a.einde },
    { type: 'TextQuoteSelector', exact: a.citaat, prefix: a.voor, suffix: a.na },
    ...(a.extraSelectors || []),
  ];
  const uit = {
    id: a.id,
    type: 'Annotation',
    created: a.gemaakt,
    modified: a.gewijzigd,
    ...(a.auteur ? { creator: { type: 'Person', name: a.auteur } } : {}),
    motivation: a.notitie ? 'commenting' : 'highlighting',
    ...(a.notitie ? { body: { type: 'TextualBody', value: a.notitie, format: 'text/plain', ...(a.extraBody || {}) } } : {}),
    target: { source: a.pad, selector: selectors, ...(a.extraDoel || {}) },
    'opds:color': a.kleur,
    'opds:kind': a.soort,
  };
  return { ...(a.extra || {}), ...uit };
}

/**
 * Het document zoals het in het bestand komt.
 * @param {object[]} annotaties
 * @param {{ boekId?: string, titel?: string, extra?: object }} [boek]
 */
export function naarDocument(annotaties, { boekId = '', titel = '', extra = {} } = {}) {
  return {
    ...extra,
    '@context': 'https://www.w3.org/ns/anno.jsonld',
    type: 'AnnotationCollection',
    version: VERSIE,
    book: { identifier: boekId, title: titel },
    annotations: annotaties.map(naarJson),
  };
}

export function serialiseer(annotaties, boek) {
  return `${JSON.stringify(naarDocument(annotaties, boek), null, 2)}\n`;
}

/**
 * Leest het bestand. Wat niet te lezen is wordt overgeslagen en geteld; het
 * geheel faalt nooit.
 * @param {string} tekst
 * @param {{ spineVan?: (pad: string) => number }} [opties]
 * @returns {{ annotaties: object[], boekId: string, titel: string, versie: number, extra: object, overgeslagen: number }}
 */
export function parseer(tekst, { spineVan = () => -1 } = {}) {
  let doc;
  try { doc = JSON.parse(tekst); } catch { doc = null; }
  const leeg = { annotaties: [], boekId: '', titel: '', versie: 0, extra: {}, overgeslagen: 0 };
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { ...leeg, overgeslagen: doc === null ? 0 : 1 };
  const { '@context': _c, type: _t, version, book, annotations, ...extra } = doc;
  const lijst = Array.isArray(annotations) ? annotations : [];
  const uit = [];
  let overgeslagen = 0;
  for (const j of lijst) {
    const a = leesAantekening(j, spineVan);
    if (a) uit.push(a); else overgeslagen++;
  }
  return {
    annotaties: uit,
    boekId: typeof book?.identifier === 'string' ? book.identifier : '',
    titel: typeof book?.title === 'string' ? book.title : '',
    versie: Number.isInteger(version) ? version : 0,
    extra, overgeslagen,
  };
}

function leesAantekening(j, spineVan) {
  if (!j || typeof j !== 'object') return null;
  const doel = j.target;
  const bron = typeof doel?.source === 'string' ? doel.source : null;
  const selectors = Array.isArray(doel?.selector) ? doel.selector : [];
  const pos = selectors.find((s) => s?.type === 'TextPositionSelector');
  const citaat = selectors.find((s) => s?.type === 'TextQuoteSelector');
  if (!bron || (!pos && !citaat)) return null;
  const start = Number.isInteger(pos?.start) ? pos.start : 0;
  const einde = Number.isInteger(pos?.end) ? pos.end : start + String(citaat?.exact || '').length;
  const extra = {};
  for (const [k, v] of Object.entries(j)) if (!BEKEND.has(k)) extra[k] = v;
  const extraBody = {};
  for (const [k, v] of Object.entries(j.body && typeof j.body === 'object' ? j.body : {})) if (!BEKEND_BODY.has(k)) extraBody[k] = v;
  const extraDoel = {};
  for (const [k, v] of Object.entries(doel)) if (!BEKEND_DOEL.has(k)) extraDoel[k] = v;
  const extraSelectors = selectors.filter((s) => s !== pos && s !== citaat);
  const a = maakAantekening({
    id: typeof j.id === 'string' && j.id ? j.id : undefined,
    pad: bron, spine: spineVan(bron),
    start, einde,
    citaat: typeof citaat?.exact === 'string' ? citaat.exact : '',
    voor: typeof citaat?.prefix === 'string' ? citaat.prefix : '',
    na: typeof citaat?.suffix === 'string' ? citaat.suffix : '',
    kleur: j['opds:color'], soort: j['opds:kind'] || (j.motivation === 'commenting' ? 'note' : 'highlight'),
    notitie: typeof j.body?.value === 'string' ? j.body.value : '',
    auteur: typeof j.creator?.name === 'string' ? j.creator.name : '',
    gemaakt: typeof j.created === 'string' ? j.created : undefined,
    gewijzigd: typeof j.modified === 'string' ? j.modified : undefined,
    extra,
  });
  if (Object.keys(extraBody).length) a.extraBody = extraBody;
  if (Object.keys(extraDoel).length) a.extraDoel = extraDoel;
  if (extraSelectors.length) a.extraSelectors = extraSelectors;
  return a;
}

/** Een diepe kopie, voor de geschiedenis. */
export function kopieer(lijst) {
  return lijst.map((a) => structuredClone(a));
}
