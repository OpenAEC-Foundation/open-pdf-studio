import { inlineHighlightId } from './extra-sleutel.js';
import { preserveDashPattern } from '../../annotations/line-types.js';
import { lijnkleurUitAp, vulkleurUitAp } from './ap-lijnkleur.js';
import { apSomKomtOvereen, daLijnkleur, dsOpmaakLezen, randkleurVoorTekst, TEKSTVAK_RANDSLEUTEL } from '../tekstvak-interop.js';
import { isGeometricLineStyle } from '../../annotations/geometric-line-styles.js';
import { parseEditorDom } from '../../text/editor-dom-parse.js';
import { PDFName, PDFDict, PDFArray, PDFHexString, PDFString, PDFRef } from 'pdf-lib';
import { pdfNum, pdfColorToHex, mapPdfFontName, inflateBytes, rcLettertype, lijnstijlUitStreep } from './pdf-helpers.js';
import { fillAlphaAtFirstFill } from './ap-fill-alpha.js';
import { leesKnipselBronnen, leesKnipselVelden } from './vector-snippet-load.js';
import { bewaar as bewaarKnipsel } from '../../annotations/vector-snippet-store.js';
import { decodePdfTextObject } from '../saver/pdf-text.js';
import { readPluginPdfAnnotation } from '../../plugins/plugin-pdf.js';
import { laagVanOc } from '../saver/annotatie-lagen.js';
import { leesRuweSleutels } from '../saver/ruwe-sleutels.js';
import { dictVingerafdruk } from '../saver/bron-vingerafdruk.js';
import { leesOpgeslagenUiterlijk } from './opgeslagen-uiterlijk.js';
import { leesPlattegrondMeta } from './plattegrond-meta.js';
import { wolkStreekUitAp } from './wolk-ap.js';
import { verouderdeMeettekst, tekstenUitAp } from './meettekst-verouderd.js';
import { LABEL_SLEUTEL } from '../saver/meet-label.js';
import { leesLijnSleutels } from './maatlijn-uit-bestand.js';
import { eenheidFactor } from '../../annotations/vlak-zijden.js';
import { getalopmaakReeks } from '../pdf-viewports.js';
import { opmaakUitGetalopmaken, maatEenheid } from '../../core/maat-opmaak.js';
import { blendUitPdf } from '../../annotations/blend-modes.js';
import { leesStempelAp } from './stempel-ap.js';
import { eigenBBoxInzet } from '../vorm-rand-inzet.js';
import { eldersGedraaid, getekendeInzet } from './elders-gedraaid.js';
import { appearanceNaarPagina, beginCm, kiesGeometrieDraaiing } from './vreemde-draaiing.js';
import { readDynamicStamp } from './dynamic-stamp-load.js';
import { leesInktSleutels } from '../saver/inkt-sleutels.js';
import { leesBijlageAnnotatie } from '../bijlage-annotatie.js';
import { leesEigenLink } from './link-laden.js';
import { bewaarBijlageInhoud, bijlageItem } from '../../annotations/bijlage-store.js';

// Bijlage-annotaties (#376) die al gelezen zijn, op hun /FS-object: een pagina
// kan meer dan eens geëxtraheerd worden, de inhoud hoeft maar één keer in de
// store.
const _bijlagenGelezen = new WeakMap();

function bijlageUitAnnotatie(context, annotDict) {
  const fsRaw = annotDict.get(PDFName.of('FS'));
  const fsObj = context.lookup(fsRaw);
  const eerder = fsObj && typeof fsObj === 'object' ? _bijlagenGelezen.get(fsObj) : null;
  // Een sleutel waarvan de inhoud al is vrijgegeven (het document was dicht,
  // bijlage-store.js) telt niet: dan opnieuw lezen.
  if (eerder && (!eerder.bestand.key || bijlageItem(eerder.bestand.key))) return { ...eerder };
  const gelezen = leesBijlageAnnotatie(context, annotDict);
  if (!gelezen) return null;
  const { bytes, ruw, ...meta } = gelezen.bestand;
  const key = (bytes || ruw) ? bewaarBijlageInhoud(bytes ? { bytes } : { ruw }) : null;
  // Het /FS-object (pdf.js-vorm, `12R`): de saver vindt er het ingesloten
  // bestand mee terug als de inhoud later niet te lezen is.
  const fsRef = fsRaw instanceof PDFRef
    ? `${fsRaw.objectNumber}R${fsRaw.generationNumber ? fsRaw.generationNumber : ''}` : null;
  const uit = { icoon: gelezen.icoon, bestand: { ...meta, key, fsRef } };
  if (fsObj && typeof fsObj === 'object') _bijlagenGelezen.set(fsObj, uit);
  return { ...uit };
}

// Documenten waarvan de knipsel-bronpagina's al in de store staan: dat
// uitpakken gebeurt één keer per document, bij het eerste knipsel dat we zien.
const _knipselBronnenGelezen = new WeakSet();

// Tekst van een eigen sleutel (OPS_*). De saver schrijft niet-ASCII-tekst als
// UTF-16-hex, waarvan `.value` de hex-cijfers is. decodePdfTextObject decodeert
// hex en geeft oude literal strings exact terug zoals ze geschreven zijn, zodat
// JSON-waarden uit eerdere versies heel blijven. Een PDFName (zoals
// OPS_LeaderStyle) gaat via decodeText.
function leesPdfTekst(context, raw) {
  if (!raw) return undefined;
  const v = context.lookup(raw) || raw;
  const tekst = decodePdfTextObject(v);
  if (tekst !== undefined) return tekst;
  return v && typeof v.decodeText === 'function' ? v.decodeText() : undefined;
}

// The bytes of an appearance stream, decoded (handles /FlateDecode).
async function apStreamBytes(stream) {
  let bytes;
  if (typeof stream.getContents === 'function') bytes = stream.getContents();
  else if (typeof stream.contents === 'function') bytes = stream.contents();
  else if (stream.contentsCache?.value) bytes = stream.contentsCache.value;
  if (!bytes) return null;
  const dict = stream.dict || stream;
  if (dict.get(PDFName.of('Filter'))?.toString() === '/FlateDecode') return (await inflateBytes(bytes)) || null;
  return bytes;
}

// Zie meettekst-verouderd.js: de getekende waarde in plaats van een
// /Contents die bij een eerdere opslag achterbleef, of null.
async function leesVerouderdeMeettekst(context, annotDict, eigen) {
  try {
    const ap = context.lookup(annotDict.get(PDFName.of('AP')));
    const stroom = ap instanceof PDFDict ? context.lookup(ap.get(PDFName.of('N'))) : null;
    if (!stroom) return null;
    const bytes = await apStreamBytes(stroom);
    if (!bytes) return null;
    return verouderdeMeettekst({
      soort: leesTekstString(context, annotDict.get(PDFName.of('OPS_Subtype'))),
      contents: leesTekstString(context, annotDict.get(PDFName.of('Contents'))),
      eigen,
      m: leesTekstString(context, annotDict.get(PDFName.of('M'))),
      teksten: tekstenUitAp(new TextDecoder('latin1').decode(bytes)),
    });
  } catch {
    return null;
  }
}

// De inhoud van de appearance en van de vormen die zij aanroept.
async function apInhouden(context, annotDict) {
  const uit = [];
  try {
    const ap = context.lookup(annotDict.get(PDFName.of('AP')));
    const stroom = ap instanceof PDFDict ? context.lookup(ap.get(PDFName.of('N'))) : null;
    if (!stroom?.dict) return uit;
    const vormen = context.lookup(stroom.dict.get(PDFName.of('Resources')))?.get?.(PDFName.of('XObject'));
    const lijst = context.lookup(vormen);
    const stromen = [stroom, ...(lijst instanceof PDFDict ? lijst.values().map((v) => context.lookup(v)) : [])];
    for (const s of stromen) {
      if (!s?.dict || s.dict.get(PDFName.of('Subtype'))?.toString() === '/Image') continue;
      const bytes = await apStreamBytes(s);
      if (bytes) uit.push(new TextDecoder('latin1').decode(bytes));
    }
  } catch {
    // Een kapotte appearance zegt niets.
  }
  return uit;
}

// The keys of the app that say again what the standard keys and the
// appearance say (rotation, border colour, no border). Once another editor
// has rebuilt the appearance of a FreeText they describe the old one: the
// annotation is then read like one from another program.
function vergeetEigenSleutels(colors) {
  delete colors.rotation;
  delete colors.opsRotationKey;
  delete colors.ic;
  delete colors.opsNoStroke;
  // A FreeText of another program has no border colour key: without a border width it has no border.
  colors.geenRandkleur = true;
  colors.randkleurOntbreekt = true;
}

// Een rechthoek, ellips of maskeervlak van de app dat daarna in een ander
// programma gedraaid is (#1439): de hoek en de maat volgen de appearance
// (loader/elders-gedraaid.js). Een symbool of schaalbalk (ook /Square) draait
// in de inhoud, niet met de /Matrix, en doet niet mee.
async function leesEldersGedraaid(context, annotDict, colors) {
  const soort = leesTekstString(context, annotDict.get(PDFName.of('OPS_Subtype')));
  if (colors.rotation === undefined || (soort !== undefined && soort !== 'mask')) return;
  const sleutel = annotDict.get(PDFName.of('Rotation'));
  if (sleutel === undefined) return;
  const ap = context.lookup(annotDict.get(PDFName.of('AP')));
  const vorm = ap instanceof PDFDict ? context.lookup(ap.get(PDFName.of('N')))?.dict : null;
  if (!vorm) return;
  const hoek = eldersGedraaid({
    ops: colors.rotation, rotation: pdfNum(context.lookup(sleutel)),
    matrix: getallenUit(context, vorm.get(PDFName.of('Matrix'))) || [1, 0, 0, 1, 0, 0],
  });
  if (hoek === null) return;
  colors.rotation = hoek;
  const inzet = getekendeInzet({
    bbox: getallenUit(context, vorm.get(PDFName.of('BBox'))), rd: colors.vormRd,
    lijndikte: colors.borderWidth, inhoud: (await apInhouden(context, annotDict))[0],
  }) ?? colors.vormBBoxInzet ?? null;
  if (inzet === null) return;
  colors.vormBBoxInzet = inzet;
  // Rechtop gezet: /Rect is de /BBox, met de hartlijn op dezelfde afstand.
  if (hoek === 0) colors.vormRd = Array(4).fill(Math.max(0, inzet - (colors.borderWidth || 0) / 2));
}

// Een gedraaide rechthoek van een ander programma (#1456): de /BBox is het
// vak met de rand erin, de hartlijn ligt daarbinnen op /RD + een halve
// lijndikte. Dezelfde regel als voor een ongedraaide (hartlijnUitRect), maar
// alleen als de appearance de vorm echt daar tekent.
async function leesVreemdeInzet(context, annotDict, colors) {
  if (!colors.matrixAngle || colors.borderCloudy || annotDict.get(PDFName.of('OPS_Subtype')) !== undefined) return;
  const ap = context.lookup(annotDict.get(PDFName.of('AP')));
  const vorm = ap instanceof PDFDict ? context.lookup(ap.get(PDFName.of('N')))?.dict : null;
  if (!vorm) return;
  const inzet = getekendeInzet({
    bbox: getallenUit(context, vorm.get(PDFName.of('BBox'))), rd: colors.vormRd,
    lijndikte: colors.borderWidth, inhoud: (await apInhouden(context, annotDict))[0],
  });
  if (inzet) colors.vormBBoxInzet = inzet;
}

// Getallen uit een pdf-lib-reeks (null bij iets anders dan getallen).
function getallenUit(context, raw) {
  const arr = raw !== undefined ? (context.lookup(raw) || raw) : null;
  if (!arr || typeof arr.size !== 'function') return null;
  const uit = [];
  for (let j = 0; j < arr.size(); j++) uit.push(pdfNum(context.lookup(arr.get(j)) || arr.get(j)));
  return uit.every((v) => typeof v === 'number' && Number.isFinite(v)) ? uit : null;
}

// De draaiing van de punten van een lijn, polylijn, veelhoek of inktstreek
// van een ander programma (#1330), zie loader/vreemde-draaiing.js.
async function leesVreemdeDraaiing(context, annotDict, subtypeName, rectArr) {
  const rect = getallenUit(context, rectArr);
  if (!rect || rect.length < 4) return null;
  let punten = null;
  if (subtypeName === '/Ink') {
    const lijst = context.lookup(annotDict.get(PDFName.of('InkList')));
    if (lijst && typeof lijst.size === 'function') {
      punten = [];
      for (let j = 0; j < lijst.size(); j++) punten.push(...(getallenUit(context, lijst.get(j)) || []));
    }
  } else {
    punten = getallenUit(context, annotDict.get(PDFName.of(subtypeName === '/Line' ? 'L' : 'Vertices')));
  }
  if (!punten || punten.length < 4) return null;
  const rotate = pdfNum(context.lookup(annotDict.get(PDFName.of('Rotate'))) || annotDict.get(PDFName.of('Rotate')));
  const bs = context.lookup(annotDict.get(PDFName.of('BS')));
  const lijndikte = bs && typeof bs.get === 'function' ? pdfNum(context.lookup(bs.get(PDFName.of('W'))) || bs.get(PDFName.of('W'))) : null;
  let ap = null;
  const apDict = context.lookup(annotDict.get(PDFName.of('AP')));
  const n = apDict && typeof apDict.get === 'function' ? context.lookup(apDict.get(PDFName.of('N'))) : null;
  if (n && n.dict) {
    const bbox = getallenUit(context, n.dict.get(PDFName.of('BBox')));
    const matrix = getallenUit(context, n.dict.get(PDFName.of('Matrix')));
    const inhoud = await decodeApStream(n);
    ap = appearanceNaarPagina({
      rect, bbox, matrix: matrix && matrix.length === 6 ? matrix : undefined, inhoudCm: beginCm(inhoud),
    });
  }
  return kiesGeometrieDraaiing({ punten, rect, ap, rotate, lijndikte: lijndikte ?? 1 });
}

// Een gedraaide veelhoek van de app die een ander programma verder draaide:
// dat laat /Vertices staan en zet zijn eigen hoek in /Rotation en de /Matrix
// van de appearance. De app schrijft /Rotation nooit op een veelhoek. Met
// eigen knopen en stuurpunten (#1169) blijft de vorm zoals hij was.
function eldersVerderGedraaid(context, annotDict, subtypeName) {
  if (subtypeName !== '/Polygon' || annotDict.get(PDFName.of('OPS_CurveNodes')) !== undefined) return false;
  const r = pdfNum(context.lookup(annotDict.get(PDFName.of('Rotation'))));
  const ap = context.lookup(annotDict.get(PDFName.of('AP')));
  const vorm = ap instanceof PDFDict ? context.lookup(ap.get(PDFName.of('N')))?.dict : null;
  const m = vorm ? getallenUit(context, vorm.get(PDFName.of('Matrix'))) : null;
  if (!Number.isFinite(r) || !m || m.length !== 6) return false;
  return Math.abs((((-Math.atan2(m[1], m[0]) * 180 / Math.PI - r) % 360) + 540) % 360 - 180) < 0.05;
}

// Decode an appearance stream to text (handles /FlateDecode).
async function decodeApStream(stream) {
  let bytes;
  if (typeof stream.getContents === 'function') bytes = stream.getContents();
  else if (typeof stream.contents === 'function') bytes = stream.contents();
  else if (stream.contentsCache?.value) bytes = stream.contentsCache.value;
  if (!bytes) return null;
  const dict = stream.dict || stream;
  const filterRaw = dict.get(PDFName.of('Filter'));
  if (filterRaw?.toString() === '/FlateDecode') {
    const dec = await inflateBytes(bytes);
    return dec ? new TextDecoder().decode(dec) : null;
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Alfa's uit de graphics-state van een appearance-stream.
 *
 * PDF kent twee soorten doorzichtigheid voor een annotatie. De annotatie-dict
 * heeft /CA, maar dat is één waarde voor het geheel. Fijnmaziger — en heel
 * gebruikelijk bij GIS- en kaart-exports — zet de appearance-stream zelf een
 * ExtGState met /ca (vulling) en /CA (lijn), bijvoorbeeld een vlak op 20%
 * met een volledig dekkende rand. Die staat NIET in de annotatie-dict.
 *
 * De app tekent annotaties op een eigen overlay (PDF.js-annotatierendering is
 * uitgeschakeld), dus zo'n ExtGState wordt nooit vanzelf toegepast: zonder
 * deze functie kwam zo'n vlak volledig dekkend op het scherm en verdween de
 * kaart eronder.
 *
 * Alleen de ExtGStates die de stream ook echt met `gs` aanroept tellen mee;
 * ongebruikte resources mogen het beeld niet beïnvloeden. Vindt de stream
 * meerdere verschillende lijn-alfa's, dan is er geen enkele waarde die de
 * annotatie als geheel beschrijft en geven we niets terug. Bij meerdere
 * vul-alfa's telt de alfa van het eerste vlak (zie fillAlphaAtFirstFill).
 *
 * Uit dezelfde graphics-states komt de mengmodus (/BM, #614): één modus als
 * alle geactiveerde states dezelfde zetten, anders geen.
 *
 * @returns {Promise<{fillAlpha: number|null, strokeAlpha: number|null, blendMode: string|null}>}
 */
async function extractApAlphas(context, nStream) {
  const empty = { fillAlpha: null, strokeAlpha: null, blendMode: null };
  try {
    const nDict = nStream.dict || nStream;
    const resRaw = nDict.get(PDFName.of('Resources'));
    if (!resRaw) return empty;
    const res = context.lookup(resRaw) || resRaw;
    const egsRaw = res?.get?.(PDFName.of('ExtGState'));
    if (!egsRaw) return empty;
    const egs = context.lookup(egsRaw) || egsRaw;
    if (!egs || typeof egs.get !== 'function') return empty;

    const content = await decodeApStream(nStream);
    if (!content) return empty;

    // Namen die de stream daadwerkelijk activeert: `/Naam gs`.
    const used = new Set();
    const gsRe = /\/([^\s/<>[\]()]+)\s+gs(?![A-Za-z0-9])/g;
    let m;
    while ((m = gsRe.exec(content)) !== null) used.add(m[1]);
    if (used.size === 0) return empty;

    const fills = new Set();
    const strokes = new Set();
    const modi = new Set();
    const fillAlphaByName = new Map();
    for (const name of used) {
      const gsRefRaw = egs.get(PDFName.of(name));
      if (!gsRefRaw) continue;
      const gs = context.lookup(gsRefRaw) || gsRefRaw;
      if (!gs || typeof gs.get !== 'function') continue;
      const caRaw = gs.get(PDFName.of('ca'));
      const CARaw = gs.get(PDFName.of('CA'));
      const ca = caRaw !== undefined ? pdfNum(context.lookup(caRaw) || caRaw) : null;
      const CA = CARaw !== undefined ? pdfNum(context.lookup(CARaw) || CARaw) : null;
      if (ca !== null && ca >= 0 && ca <= 1) {
        fills.add(ca);
        fillAlphaByName.set(name, ca);
      }
      if (CA !== null && CA >= 0 && CA <= 1) strokes.add(CA);
      const modus = leesBlendMode(context, gs.get(PDFName.of('BM')));
      if (modus) modi.add(modus);
    }
    // Meerdere vul-alfa's: geen enkele /ca geldt voor de hele stream. Gangbaar
    // bij meetvlakken — het vlak op 30%, het maatlabel in een eigen
    // graphics-state op 100%. Dan telt de alfa van het eerste vlak: dat is de
    // vulling (/IC) van de annotatie; het label tekent de app zelf.
    let fillAlpha = null;
    if (fills.size === 1) fillAlpha = [...fills][0];
    else if (fills.size > 1) fillAlpha = fillAlphaAtFirstFill(content, fillAlphaByName);
    return {
      fillAlpha,
      strokeAlpha: strokes.size === 1 ? [...strokes][0] : null,
      blendMode: modi.size === 1 ? [...modi][0] : null,
    };
  } catch (_) {
    return empty;
  }
}

/** De mengmodus uit een /BM-waarde (naam of array), of null. */
function leesBlendMode(context, raw) {
  if (raw === undefined || raw === null) return null;
  const v = context.lookup(raw) || raw;
  if (v instanceof PDFArray) return blendUitPdf(v.asArray().map((x) => String(context.lookup(x) || x)), 'normal');
  return blendUitPdf(String(v), 'normal');
}

const TEKSTCORRECTIE_SOORTEN = new Set(['/Caret', '/Highlight', '/Underline', '/StrikeOut', '/Squiggly']);

// Een gewone tekst-string uit een ander programma (/NM, /Subj, /Contents):
// met escapes en UTF-16 gedecodeerd, zoals pdf.js dat ook doet.
function leesTekstString(context, raw) {
  if (!raw) return undefined;
  const v = context.lookup(raw) || raw;
  return (v instanceof PDFString || v instanceof PDFHexString) ? v.decodeText() : undefined;
}

// /Sy, /RD, de rauwe /QuadPoints (bestandsvolgorde),
// /OPS_TextDir en /OPS_MarkedText; bij een /Caret ook de eigen /Contents (als
// kind in een groep geeft pdf.js die van de ouder).
function leesTekstcorrectieExtra(context, annotDict, subtypeName, colors) {
  const getallen = (raw) => {
    const arr = raw !== undefined ? (context.lookup(raw) || raw) : null;
    if (!arr || typeof arr.size !== 'function') return null;
    const uit = [];
    for (let j = 0; j < arr.size(); j++) uit.push(pdfNum(context.lookup(arr.get(j)) || arr.get(j)));
    return uit.every((v) => typeof v === 'number' && Number.isFinite(v)) ? uit : null;
  };
  const syRaw = annotDict.get(PDFName.of('Sy'));
  if (syRaw) {
    const sy = String(context.lookup(syRaw) || syRaw).replace('/', '');
    if (sy) colors.sy = sy;
  }
  const rd = getallen(annotDict.get(PDFName.of('RD')));
  if (rd && rd.length === 4) colors.rd = rd;
  const quads = getallen(annotDict.get(PDFName.of('QuadPoints')));
  if (quads && quads.length >= 8) colors.rawQuadPoints = quads;
  const tdRaw = annotDict.get(PDFName.of('OPS_TextDir'));
  if (tdRaw !== undefined) {
    const td = pdfNum(context.lookup(tdRaw) || tdRaw);
    if (typeof td === 'number' && Number.isFinite(td)) colors.opsTextDir = td;
  }
  const gemarkeerd = leesPdfTekst(context, annotDict.get(PDFName.of('OPS_MarkedText')));
  if (gemarkeerd) colors.opsMarkedText = gemarkeerd;
  if (subtypeName === '/Caret') {
    const eigen = leesTekstString(context, annotDict.get(PDFName.of('Contents')));
    if (eigen !== undefined) colors.ownContents = eigen;
  }
}

// Extract colors (IC, appearance stream) from annotations using pdf-lib
// Returns Map<rectKey, { ic, apStrokeColor }> where ic = Interior Color hex, apStrokeColor = stroke from appearance stream
export async function extractAnnotationColors(pageNum, pdfDoc) {
  const colorMap = new Map();
  const perRect = new Map(); // rauwe /Rect -> [[@ref-sleutel, gegevens], …]
  try {
    const page = pdfDoc.getPages()[pageNum - 1];
    if (!page) return colorMap;
    const context = pdfDoc.context;
    const annotsRaw = page.node.get(PDFName.of('Annots'));
    if (!annotsRaw) return colorMap;
    const annots = context.lookup(annotsRaw);
    if (!annots) return colorMap;

    // Per annotatie een vingerafdruk van het woordenboek, op pdf.js-id: zo
    // weet de saver of het object nog is wat de lader las (saver/bron-behoud.js).
    const bronnen = new Map();
    colorMap.bronnen = bronnen;
    // The appearance another program stored, on the same id (#1636).
    const uiterlijken = new Map();
    colorMap.uiterlijken = uiterlijken;
    for (let i = 0; i < annots.size(); i++) {
      const annotDict = context.lookup(annots.get(i));
      if (!annotDict) continue;
      const bronRef = annots.get(i);
      let uiterlijk = null;
      let bronId;
      if (Number.isInteger(bronRef?.objectNumber)) {
        bronId = `${bronRef.objectNumber}R${bronRef.generationNumber || ''}`;
      } else if (annotDict.get(PDFName.of('Subtype'))?.toString() === '/Highlight') {
        bronId = inlineHighlightId(i);
        (colorMap.inlineHighlights ??= []).push(bronId);
      }
      if (bronId) {
        bronnen.set(bronId, dictVingerafdruk(annotDict));
        uiterlijk = leesOpgeslagenUiterlijk(context, annotDict);
        if (uiterlijk) uiterlijken.set(bronId, uiterlijk);
      }
      const subtype = annotDict.get(PDFName.of('Subtype'));
      if (!subtype) continue;
      const subtypeName = subtype.toString();

      // Get rect key for matching
      const rectRaw = annotDict.get(PDFName.of('Rect'));
      if (!rectRaw) continue;
      const rect = context.lookup(rectRaw);
      if (!rect || typeof rect.size !== 'function') continue;
      const key = `${pdfNum(rect.get(0))},${pdfNum(rect.get(1))},${pdfNum(rect.get(2))},${pdfNum(rect.get(3))}`;

      const colors = {};
      if (uiterlijk?.kopmaat) colors.apKopmaat = uiterlijk.kopmaat;
      if (uiterlijk?.apVak) colors.apVak = uiterlijk.apVak;
      // Het pictogram van een notitie: zo groot als het bestand het tekent
      // (#1636), of als de app het zelf bewaarde.
      if (uiterlijk?.notitie) colors.notitie = uiterlijk.notitie;
      if (subtypeName === '/Text') {
        const maat = pdfNum(context.lookup(annotDict.get(PDFName.of('OPS_IconSize'))));
        if (maat > 0) colors.icoonMaat = maat;
      }
      // Links (#953): alleen een link van de app wordt een annotatie in het
      // model (loader/link-laden.js). Een link van een ander programma (een
      // inhoudsopgave met honderden) slaat de rest van het lezen over.
      if (subtypeName === '/Link') {
        const link = leesEigenLink(context, annotDict, pdfDoc);
        if (!link) continue;
        colors.link = link;
      }
      const pluginAnnotation = readPluginPdfAnnotation(annotDict, context);
      if (pluginAnnotation) {
        // Rectangles are not unique: overlapping plugin objects may have
        // identical geometry. PDF.js exposes the indirect reference as id.
        const ref = annots.get(i);
        const refId = Number.isInteger(ref?.objectNumber)
          ? `${ref.objectNumber}R${ref.generationNumber || ''}` : null;
        const pluginExtra = { pluginAnnotation };
        // Annotatielaag (#468), net als hieronder voor de andere soorten.
        const pluginLaag = laagVanOc(context, annotDict.get(PDFName.of('OC')));
        if (pluginLaag) pluginExtra.layer = pluginLaag;
        colorMap.set(refId ? `@ref:${refId}` : key, pluginExtra);
        continue;
      }

      // Read /CA (opacity) entry for ALL annotation types - PDF.js doesn't always expose this
      const caRaw = annotDict.get(PDFName.of('CA'));
      if (caRaw) {
        const caVal = pdfNum(context.lookup(caRaw) || caRaw);
        if (caVal !== null && caVal >= 0 && caVal <= 1) {
          colors.opacity = caVal;
        }
      }

      // Doorzichtigheid uit de graphics-state van de appearance-stream — zie
      // extractApAlphas(). Geldt voor ALLE annotatiesoorten. De annotatie-dict
      // /CA hierboven wint: die is expliciet voor deze annotatie gezet.
      try {
        const apForAlpha = annotDict.get(PDFName.of('AP'));
        if (apForAlpha) {
          const apDict = context.lookup(apForAlpha) || apForAlpha;
          const nForAlpha = apDict?.get?.(PDFName.of('N'));
          const nStreamForAlpha = nForAlpha ? context.lookup(nForAlpha) : null;
          if (nStreamForAlpha) {
            const { fillAlpha, strokeAlpha, blendMode } = await extractApAlphas(context, nStreamForAlpha);
            if (blendMode) colors.blendMode = blendMode;
            // Gelijk aan /CA is het de algehele doorzichtigheid die ook in de
            // appearance staat (#512), geen aparte vul-alfa.
            if (fillAlpha !== null && fillAlpha !== colors.opacity) colors.fillOpacity = fillAlpha;
            if (strokeAlpha !== null && colors.opacity === undefined) colors.opacity = strokeAlpha;
          }
        }
      } catch (_) { /* appearance zonder bruikbare graphics-state */ }

      // Mengmodus (#614): uit de appearance hierboven; anders /BM op de
      // annotatie zelf (PDF 2.0). Bij een tekstmarkering is vermenigvuldigen
      // gewoon haar uiterlijk (zie correction-dicts.js), geen keuze.
      if (!colors.blendMode) {
        const bmDict = leesBlendMode(context, annotDict.get(PDFName.of('BM')));
        if (bmDict) colors.blendMode = bmDict;
      }
      if (colors.blendMode === (subtypeName === '/Highlight' ? 'multiply' : 'normal')) delete colors.blendMode;

      // /FillOpacity: niet-standaard sleutel die externe tekenpakketten naast de
      // appearance zetten. Alleen terugval: de appearance hierboven is wat andere
      // lezers werkelijk tonen. Zonder (bruikbare) appearance is dit de enige
      // bron voor de vul-alfa.
      if (colors.fillOpacity === undefined) {
        const foRaw = annotDict.get(PDFName.of('FillOpacity'));
        if (foRaw !== undefined) {
          const fo = pdfNum(context.lookup(foRaw) || foRaw);
          if (fo !== null && fo >= 0 && fo <= 1) colors.fillOpacity = fo;
        }
      }
      // /ca op de annotatie (PDF 2.0): de vul-dekking als een lezer de
      // appearance zelf opbouwt (#685). Ook alleen terugval.
      if (colors.fillOpacity === undefined) {
        const caVulRaw = annotDict.get(PDFName.of('ca'));
        if (caVulRaw !== undefined) {
          const caVul = pdfNum(context.lookup(caVulRaw) || caVulRaw);
          if (caVul !== null && caVul >= 0 && caVul <= 1 && caVul !== colors.opacity) colors.fillOpacity = caVul;
        }
      }

      // Annotatielaag (#468): /OC naar een eigen OCG (herkenbaar aan
      // /OPS_LayerId, zie saver/annotatie-lagen.js). Een OCG van een ander
      // programma is geen annotatielaag van deze app.
      const laagId = laagVanOc(context, annotDict.get(PDFName.of('OC')));
      if (laagId) colors.layer = laagId;

      // Eigen sleutel van deze app (zie saver.js): wint van de afgeleide
      // waarde hierboven, want die is expliciet bij het opslaan bewaard.
      const ofoRaw = annotDict.get(PDFName.of('OPS_FillOpacity'));
      if (ofoRaw !== undefined) {
        const ofo = pdfNum(context.lookup(ofoRaw) || ofoRaw);
        if (ofo !== null && ofo >= 0 && ofo <= 1) {
          colors.fillOpacity = ofo;
          // Uitdrukkelijk door de app bewaard: een schaalgebied (#611) neemt
          // alleen deze over, niet de alfa die uit zijn appearance volgt.
          colors.opsFillOpacity = ofo;
        }
      }

      // Read /BE (border effect) — { /S /C } = cloudy border ("wolkjes", zoals
      // externe editors om FreeText-ballonnen en Squares zetten). PDF.js
      // exposeert dit niet.
      const beRaw = annotDict.get(PDFName.of('BE'));
      if (beRaw) {
        const be = context.lookup(beRaw) || beRaw;
        if (be && typeof be.get === 'function') {
          const beS = be.get(PDFName.of('S'));
          const beSName = beS ? String(context.lookup(beS) || beS) : '';
          if (beSName === '/C') {
            colors.borderCloudy = true;
            const beI = be.get(PDFName.of('I'));
            const iv = beI !== undefined ? pdfNum(context.lookup(beI) || beI) : null;
            if (iv !== null) colors.cloudIntensity = iv;
          }
        }
      }

      // Bijlage-annotatie (#376): het bestand achter het pictogram.
      if (subtypeName === '/FileAttachment') {
        try {
          const bijlage = bijlageUitAnnotatie(context, annotDict);
          if (bijlage) colors.bijlage = bijlage;
        } catch (e) {
          console.warn('[loader] file attachment could not be read:', e?.message || e);
        }
      }

      // Read stamp-specific entries (PDF.js doesn't expose /Name for stamps)
      if (subtypeName === '/Stamp') {
        const nameRaw = annotDict.get(PDFName.of('Name'));
        if (nameRaw) {
          const n = context.lookup(nameRaw) || nameRaw;
          const nameStr = n.toString().replace('/', '');
          if (nameStr) colors.stampPdfName = nameStr;
        }
        const opsNameRaw = annotDict.get(PDFName.of('OPS_StampName'));
        if (opsNameRaw) {
          const on = leesPdfTekst(context, opsNameRaw);
          if (on !== undefined) colors.stampName = on;
        }
        const opsTekstRaw = annotDict.get(PDFName.of('OPS_StampText'));
        if (opsTekstRaw) {
          const tekst = leesPdfTekst(context, opsTekstRaw);
          if (tekst) colors.opsStampText = tekst;
        }
        // Dynamic stamp (#629): template + field values.
        const dynStamp = await readDynamicStamp(context, annotDict);
        if (dynStamp) colors.opsDynamicStamp = dynStamp;
        // Vak en draaiing van een stempel of afbeelding komen uit de
        // appearance (stempel-geometrie.js).
        const stempelAp = await leesStempelAp(context, annotDict);
        if (stempelAp) colors.stempelAp = stempelAp;
        // Read /OPS_CropLeft.. (non-destructive image crop, fractions 0-1
        // per side — issue #212). The AP embeds the FULL bitmap, so these
        // fractions re-apply the crop after the image round-trips.
        for (const [pdfKey, prop] of [
          ['OPS_CropLeft', 'cropLeft'], ['OPS_CropTop', 'cropTop'],
          ['OPS_CropRight', 'cropRight'], ['OPS_CropBottom', 'cropBottom'],
        ]) {
          const cRaw = annotDict.get(PDFName.of(pdfKey));
          if (cRaw) {
            const cv = pdfNum(context.lookup(cRaw) || cRaw);
            if (cv !== null && cv > 0 && cv < 1) colors[prop] = cv;
          }
        }
        // Word-style image adjustments (grayscale / brightness / contrast).
        const gsRaw = annotDict.get(PDFName.of('OPS_Grayscale'));
        if (gsRaw) {
          const gv = context.lookup(gsRaw) || gsRaw;
          if (gv === true || (gv && typeof gv.value === 'boolean' && gv.value)) colors.grayscale = true;
        }
        for (const [pdfKey, prop] of [['OPS_Brightness', 'brightness'], ['OPS_Contrast', 'contrast']]) {
          const aRaw = annotDict.get(PDFName.of(pdfKey));
          if (aRaw) {
            const av = pdfNum(context.lookup(aRaw) || aRaw);
            if (av !== null && av >= 0 && av !== 1) colors[prop] = av;
          }
        }
      }

      // Een afbeelding als /Square met /IT /SquareImage (ander programma):
      // vak en draaiing ook uit de appearance, zoals bij een stempel.
      if (subtypeName === '/Square' && annotDict.get(PDFName.of('IT'))?.toString() === '/SquareImage') {
        const stempelAp = await leesStempelAp(context, annotDict);
        if (stempelAp) colors.stempelAp = stempelAp;
      }

      // Kruis in een rechthoek of cirkel/ellips (OPS_Cross, zie saver).
      const opsCrossRaw = annotDict.get(PDFName.of('OPS_Cross'));
      if (opsCrossRaw) {
        const cv = context.lookup(opsCrossRaw) || opsCrossRaw;
        if (cv === true || (cv && typeof cv.value === 'boolean' && cv.value)) colors.cross = true;
      }

      // Read /OPS_Rotation (our custom rotation key) for ALL annotation types.
      // For stamps and images it is only a legacy fallback: their rotation
      // lives in the appearance and the saver no longer writes the key
      // (stempel-geometrie.js, kiesStempelWeergave).
      const opsRotRaw = annotDict.get(PDFName.of('OPS_Rotation'));
      if (opsRotRaw) {
        const rv = pdfNum(context.lookup(opsRotRaw) || opsRotRaw);
        if (rv !== null) colors.rotation = rv;
      }

      // Naam, onderwerp en alternatieve tekst, voor ELKE soort (#619; zie
      // loader/annotatie-algemeen.js). /NM en /Subj zijn standaard; voor een
      // alternatieve tekst naast /Contents kent de specificatie geen sleutel.
      const vertex = pdfNum(context.lookup(annotDict.get(PDFName.of('OPS_CloudVertex'))));
      if (Number.isInteger(vertex) && vertex >= 0) colors.cloudVertex = vertex;
      const nm = leesTekstString(context, annotDict.get(PDFName.of('NM')));
      if (nm) colors.nm = nm;
      const subj = leesTekstString(context, annotDict.get(PDFName.of('Subj')));
      if (subj !== undefined) colors.subj = subj;
      // De opmerking van een telmarkering of maat (#1452, saver/telling.js en
      // saver/maatlijn-opslaan.js); /Contents is daar het onderwerp of de meettekst.
      const opmerking = leesPdfTekst(context, annotDict.get(PDFName.of('OPS_Comment')));
      if (opmerking) colors.opsComment = opmerking;
      const altTekst = leesPdfTekst(context, annotDict.get(PDFName.of('OPS_AltText')));
      if (altTekst) colors.opsAltText = altTekst;
      const zoneText = leesPdfTekst(context, annotDict.get(PDFName.of('OPS_SpatialZone')));
      if (zoneText && zoneText.length < 2000) { try { colors.spatialZone = JSON.parse(zoneText); } catch {} }
      const collection = leesPdfTekst(context, annotDict.get(PDFName.of('OPS_Collection')));
      if (typeof collection === 'string' && collection) colors.collection = collection.slice(0, 256);
      const locationOverride = leesPdfTekst(context, annotDict.get(PDFName.of('OPS_LocationOverride')));
      if (typeof locationOverride === 'string') colors.locationOverride = locationOverride.slice(0, 1000);
      const itemId = leesPdfTekst(context, annotDict.get(PDFName.of('OPS_Item')));
      if (typeof itemId === 'string' && itemId) colors.itemId = itemId.slice(0, 80);
      const itemOverrides = leesPdfTekst(context, annotDict.get(PDFName.of('OPS_ItemOverrides')));
      if (itemOverrides && itemOverrides.length < 20000) { try { colors.itemOverrides = JSON.parse(itemOverrides); } catch {} }

      // Drukgevoelige inkt (#385): druk per punt, minimale breedte, gladheid.
      if (subtypeName === '/Ink') Object.assign(colors, leesInktSleutels(annotDict, context));

      // Boog: middelpunt, straal en hoeken in de app-ruimte van de ongedraaide
      // pagina (zie de 'arc'-tak van saver.js). /Vertices is de benadering
      // voor andere lezers (#619).
      if (subtypeName === '/PolyLine') {
        for (const [sleutel, veld] of [['OPS_CenterX', 'opsCenterX'], ['OPS_CenterY', 'opsCenterY'],
          ['OPS_Radius', 'opsRadius'], ['OPS_StartAngle', 'opsStartAngle'], ['OPS_EndAngle', 'opsEndAngle']]) {
          const raw = annotDict.get(PDFName.of(sleutel));
          const v = raw !== undefined ? pdfNum(context.lookup(raw) || raw) : null;
          if (typeof v === 'number' && Number.isFinite(v)) colors[veld] = v;
        }
      }

      // /OPS_LineHeads: exacte lijnkoppen die /LE niet kent (lijnkoppen.js).
      const opsKoppenRaw = annotDict.get(PDFName.of('OPS_LineHeads'));
      if (opsKoppenRaw) {
        const koppen = leesPdfTekst(context, opsKoppenRaw);
        if (koppen) colors.opsLineHeads = koppen;
      }

      // Read /OPS_HeadSize (our custom arrowhead size for dimension annotations)
      const opsHsRaw = annotDict.get(PDFName.of('OPS_HeadSize'));
      if (opsHsRaw) {
        const hs = pdfNum(context.lookup(opsHsRaw) || opsHsRaw);
        if (hs !== null) colors.opsHeadSize = hs;
      }

      // Read /OPS_Precision (our custom decimal precision for measurement annotations)
      const opsPrecRaw = annotDict.get(PDFName.of('OPS_Precision'));
      if (opsPrecRaw) {
        const prec = pdfNum(context.lookup(opsPrecRaw) || opsPrecRaw);
        if (prec !== null) colors.opsPrecision = prec;
      }
      // /OPS_DimDecimal: de maat is uitdrukkelijk decimaal (core/maat-opmaak.js).
      const opsDecRaw = annotDict.get(PDFName.of('OPS_DimDecimal'));
      if (opsDecRaw !== undefined && String(context.lookup(opsDecRaw) ?? opsDecRaw) === 'true') colors.opsDimDecimal = true;

      // Metingen (#959): een schaal van de pagina die alleen voor andere
      // programma's in /Measure staat (saver/dimension-measure.js), en de
      // meettekst van de app als /Contents er de eenheid bij kreeg.
      const opsErfRaw = annotDict.get(PDFName.of('OPS_ScaleInherited'));
      if (opsErfRaw && String(context.lookup(opsErfRaw) || opsErfRaw) === 'true') colors.opsScaleInherited = true;
      const opsMeettekst = leesPdfTekst(context, annotDict.get(PDFName.of('OPS_MeasureText')));
      if (typeof opsMeettekst === 'string' && opsMeettekst) colors.opsMeasureText = opsMeettekst;

      // Verschoven label van een meetvlak of omtrekmaat (#1600).
      const labelRaw = annotDict.get(PDFName.of(LABEL_SLEUTEL));
      if (labelRaw !== undefined) {
        const labelOffset = getallenUit(context, labelRaw);
        if (labelOffset) colors.opsLabelOffset = labelOffset;
      }

      // Een achtergebleven /Contents van een eigen meting (#1585).
      if (annotDict.get(PDFName.of('OPS_Subtype')) !== undefined && annotDict.get(PDFName.of('Measure')) !== undefined) {
        const vervanging = await leesVerouderdeMeettekst(context, annotDict, opsMeettekst);
        if (vervanging !== null) colors.opsVervangendeMeettekst = vervanging;
      }

      // Read /OPS_TextOffsetX/Y (user-dragged dimension-text offset from the
      // dimension-line midpoint, stored in the visual annotation frame)
      const opsToxRaw = annotDict.get(PDFName.of('OPS_TextOffsetX'));
      if (opsToxRaw) {
        const tox = pdfNum(context.lookup(opsToxRaw) || opsToxRaw);
        if (tox !== null) colors.opsTextOffsetX = tox;
      }
      const opsToyRaw = annotDict.get(PDFName.of('OPS_TextOffsetY'));
      if (opsToyRaw) {
        const toy = pdfNum(context.lookup(opsToyRaw) || opsToyRaw);
        if (toy !== null) colors.opsTextOffsetY = toy;
      }

      // Read /OPS_Subtype (our custom subtype for cloud/cloudPolyline/measurements)
      const opsSubRaw = annotDict.get(PDFName.of('OPS_Subtype'));
      if (opsSubRaw) {
        const sub = leesPdfTekst(context, opsSubRaw);
        if (sub !== undefined) colors.opsSubtype = sub;
      }

      // Plattegrond: maat zonder eenheid, meetvlak zonder label, zaadpunt en
      // naam van een ruimte (zie saver/plattegrond-meta.js).
      Object.assign(colors, leesPlattegrondMeta(annotDict, context));

      // Vectorknipsel: de knipsel-velden van de stempel, en bij het eerste
      // knipsel in dit document de bronpagina's van de catalogus in de store.
      // Zie loader/vector-snippet-load.js; de converter maakt er weer een
      // verplaatsbaar knipsel van.
      if (colors.opsSubtype === 'vectorSnippet' && subtypeName === '/Stamp') {
        try {
          const velden = await leesKnipselVelden(annotDict, context);
          if (velden) {
            if (!_knipselBronnenGelezen.has(pdfDoc)) {
              _knipselBronnenGelezen.add(pdfDoc);
              await leesKnipselBronnen(pdfDoc, bewaarKnipsel);
            }
            colors.vectorSnippet = velden;
          }
        } catch (err) {
          console.warn('[loader] knipsel niet leesbaar, blijft een stempel:', err?.message || err);
        }
      }

      // Callout curved leader flag: /OPS_LeaderStyle ('curved' = ronde aanhaallijn)
      const opsLeaderStyleRaw = annotDict.get(PDFName.of('OPS_LeaderStyle'));
      if (opsLeaderStyleRaw) {
        const ls = leesPdfTekst(context, opsLeaderStyleRaw);
        if (ls !== undefined) colors.opsLeaderStyle = ls;
      }
      // Callout leader side: /OPS_LeaderSide (left, right, top, bottom); no key = automatic.
      const opsLeaderSideRaw = annotDict.get(PDFName.of('OPS_LeaderSide'));
      if (opsLeaderSideRaw) {
        const lz = leesPdfTekst(context, opsLeaderSideRaw);
        if (['left', 'right', 'top', 'bottom'].includes(lz)) colors.opsLeaderSide = lz;
      }

      // Textbox leaders: /OPS_LeaderId + /IRT (in-reply-to parent textbox Rect)
      const opsLidRaw = annotDict.get(PDFName.of('OPS_LeaderId'));
      if (opsLidRaw) {
        const lv = leesPdfTekst(context, opsLidRaw);
        if (lv !== undefined) colors.opsLeaderId = lv;
        const anchor = annotDict.get(PDFName.of('OPS_LeaderAnchor'));
        if (anchor) colors.opsLeaderAnchor = leesPdfTekst(context, anchor);
      }
      const irtRaw = annotDict.get(PDFName.of('IRT'));
      if (irtRaw) {
        if (Number.isInteger(irtRaw.objectNumber)) colors.irtId = `${irtRaw.objectNumber}R${irtRaw.generationNumber || ''}`;
        const irt = context.lookup(irtRaw);
        if (irt && typeof irt.get === 'function') {
          const irtRectRaw = irt.get(PDFName.of('Rect'));
          if (irtRectRaw) {
            const irtRect = context.lookup(irtRectRaw) || irtRectRaw;
            if (irtRect && typeof irtRect.size === 'function' && irtRect.size() >= 4) {
              colors.irtRectKey = `${pdfNum(irtRect.get(0))},${pdfNum(irtRect.get(1))},${pdfNum(irtRect.get(2))},${pdfNum(irtRect.get(3))}`;
            }
          }
        }
      }

      // Read /OPS_PixelsPerUnit, /OPS_Unit, /OPS_ScaleRatio, /OPS_Divisions, /OPS_TotalUnits (viewport/scaleBar)
      const opsPpuRaw = annotDict.get(PDFName.of('OPS_PixelsPerUnit'));
      if (opsPpuRaw) {
        const ppu = pdfNum(context.lookup(opsPpuRaw) || opsPpuRaw);
        if (ppu !== null) colors.opsPixelsPerUnit = ppu;
      }
      const opsUnitRaw = annotDict.get(PDFName.of('OPS_Unit'));
      if (opsUnitRaw) {
        const u = leesPdfTekst(context, opsUnitRaw);
        if (u !== undefined) colors.opsUnit = u;
      }
      const opsSrRaw = annotDict.get(PDFName.of('OPS_ScaleRatio'));
      if (opsSrRaw) {
        const sr = leesPdfTekst(context, opsSrRaw);
        if (sr !== undefined) colors.opsScaleRatio = sr;
      }
      const opsDivRaw = annotDict.get(PDFName.of('OPS_Divisions'));
      if (opsDivRaw) {
        const div = pdfNum(context.lookup(opsDivRaw) || opsDivRaw);
        if (div !== null) colors.opsDivisions = div;
      }
      const opsTuRaw = annotDict.get(PDFName.of('OPS_TotalUnits'));
      if (opsTuRaw) {
        const tu = pdfNum(context.lookup(opsTuRaw) || opsTuRaw);
        if (tu !== null) colors.opsTotalUnits = tu;
      }
      // Scale region custom keys
      const opsScaleStringRaw = annotDict.get(PDFName.of('OPS_ScaleString'));
      if (opsScaleStringRaw) {
        const ss = leesPdfTekst(context, opsScaleStringRaw);
        if (ss !== undefined) colors.opsScaleString = ss;
      }
      const opsTekeningtypeRaw = annotDict.get(PDFName.of('OPS_Tekeningtype'));
      if (opsTekeningtypeRaw) {
        const tt = leesPdfTekst(context, opsTekeningtypeRaw);
        if (tt !== undefined) colors.opsTekeningtype = tt;
      }
      const opsUnitsRaw = annotDict.get(PDFName.of('OPS_Units'));
      if (opsUnitsRaw) {
        const u = leesPdfTekst(context, opsUnitsRaw);
        if (u !== undefined) colors.opsUnits = u;
      }
      const opsLabelRaw = annotDict.get(PDFName.of('OPS_Label'));
      if (opsLabelRaw) {
        const l = leesPdfTekst(context, opsLabelRaw);
        if (l !== undefined) colors.opsLabel = l;
      }

      const opsLwRaw = annotDict.get(PDFName.of('OPS_LineWidth'));
      if (opsLwRaw) {
        const lw = pdfNum(context.lookup(opsLwRaw) || opsLwRaw);
        if (lw !== null) colors.opsLineWidth = lw;
      }

      const opsScheduleRaw = annotDict.get(PDFName.of('OPS_ScheduleData'));
      if (opsScheduleRaw) {
        const sd = leesPdfTekst(context, opsScheduleRaw);
        if (sd !== undefined) colors.opsScheduleData = sd;
      }
      const opsTableRaw = annotDict.get(PDFName.of('OPS_ScheduleTable'));
      if (opsTableRaw) {
        const table = leesPdfTekst(context, opsTableRaw);
        if (table !== undefined) colors.opsScheduleTable = table;
      }
      const opsGroupByRaw = annotDict.get(PDFName.of('OPS_GroupBy'));
      if (opsGroupByRaw) {
        const gb = leesPdfTekst(context, opsGroupByRaw);
        if (gb !== undefined) colors.opsGroupBy = gb;
      }

      // Parametric symbol metadata
      const opsSymRaw = annotDict.get(PDFName.of('OPS_SymbolId'));
      if (opsSymRaw) {
        const s = leesPdfTekst(context, opsSymRaw);
        if (s !== undefined) colors.opsSymbolId = s;
      }
      const opsParamsRaw = annotDict.get(PDFName.of('OPS_Params'));
      if (opsParamsRaw) {
        const p = leesPdfTekst(context, opsParamsRaw);
        if (p !== undefined) colors.opsParams = p;
      }
      const opsIfcRaw = annotDict.get(PDFName.of('OPS_IfcCategory'));
      if (opsIfcRaw) {
        const c = leesPdfTekst(context, opsIfcRaw);
        if (c !== undefined) colors.opsIfcCategory = c;
      }
      const opsIfcPreRaw = annotDict.get(PDFName.of('OPS_IfcPredefined'));
      if (opsIfcPreRaw) {
        const c = leesPdfTekst(context, opsIfcPreRaw);
        if (c !== undefined) colors.opsIfcPredefined = c;
      }
      const opsTwoPointRaw = annotDict.get(PDFName.of('OPS_TwoPoint'));
      if (opsTwoPointRaw) {
        const arr = context.lookup(opsTwoPointRaw) || opsTwoPointRaw;
        if (arr && typeof arr.size === 'function' && arr.size() === 4) {
          const points = [];
          for (let i = 0; i < 4; i++) {
            const value = arr.get(i);
            const number = pdfNum(context.lookup(value) || value);
            if (number !== null) points.push(number);
          }
          if (points.length === 4) colors.opsTwoPoint = points;
        }
      }
      // Ongedraaide maat [w h] (PDF-ruimte) van een gedraaide vorm waarvan
      // /Rect alleen de omhullende is — zie gedraaide-vorm-maat.js.
      const opsMaatRaw = annotDict.get(PDFName.of('OPS_Maat'));
      if (opsMaatRaw) {
        const arr = context.lookup(opsMaatRaw) || opsMaatRaw;
        if (arr && typeof arr.size === 'function' && arr.size() === 2) {
          const mw = pdfNum(context.lookup(arr.get(0)) || arr.get(0));
          const mh = pdfNum(context.lookup(arr.get(1)) || arr.get(1));
          if (mw > 0 && mh > 0) colors.opsMaat = { width: mw, height: mh };
        }
      }
      const opsTwoPointBandRaw = annotDict.get(PDFName.of('OPS_TwoPointBand'));
      if (opsTwoPointBandRaw) {
        const band = pdfNum(context.lookup(opsTwoPointBandRaw) || opsTwoPointBandRaw);
        if (band !== null && band > 0) colors.opsTwoPointBand = band;
      }

      // ── Stavenreeks (wapeningsstaven-reeks) ─────────────────────────────
      // Onze eigen parameters + de reekslijn-coördinaten. `OPS_SRRect` is de
      // /Rect zoals WIJ hem schreven: wijkt de actuele /Rect daarvan af, dan
      // heeft een andere editor het object verplaatst en past de converter die
      // verschuiving toe op de geometrie. Ontbreken deze keys, dan blijft het
      // een gewone stamp (tonen-zoals-de-appearance) — nooit crashen.
      {
        const srNum = (k) => {
          const raw = annotDict.get(PDFName.of(k));
          if (!raw) return null;
          return pdfNum(context.lookup(raw) || raw);
        };
        const srStr = (k) => leesPdfTekst(context, annotDict.get(PDFName.of(k))) ?? null;
        const srArr = (k) => {
          const raw = annotDict.get(PDFName.of(k));
          if (!raw) return null;
          const arr = context.lookup(raw) || raw;
          if (!arr || typeof arr.size !== 'function') return null;
          const out = [];
          for (let ai = 0; ai < arr.size(); ai++) {
            const val = arr.get(ai);
            const num = pdfNum(context.lookup(val) || val);
            if (num !== null) out.push(num);
          }
          return out;
        };
        const srCount = srNum('OPS_SRCount');
        if (srCount !== null) colors.srCount = srCount;
        const srDia = srNum('OPS_SRDiameter');
        if (srDia !== null) colors.srDiameter = srDia;
        const srBl = srNum('OPS_SRBarLengthMm');
        if (srBl !== null) colors.srBarLengthMm = srBl;
        const srLl = srNum('OPS_SRLegLength');
        if (srLl !== null) colors.srLegLength = srLl;
        const srLt = srNum('OPS_SRLineTail');
        if (srLt !== null) colors.srLineTail = srLt;
        const srFs = srNum('OPS_SRFontSize');
        if (srFs !== null) colors.srFontSize = srFs;
        const srLw = srNum('OPS_SRLineWidth');
        if (srLw !== null) colors.srLineWidth = srLw;
        const srLd = srStr('OPS_SRLegDir');
        if (srLd) colors.srLegDir = srLd;
        const srLs = srStr('OPS_SRLabelSide');
        if (srLs) colors.srLabelSide = srLs;
        const srBm = srStr('OPS_SRBarMark');
        if (srBm) colors.srBarMark = srBm;
        const srSg = srStr('OPS_SRSteelGrade');
        if (srSg) colors.srSteelGrade = srSg;
        const srGeom = srArr('OPS_SRGeom');
        if (srGeom && srGeom.length === 4) colors.srGeom = srGeom;
        const srRect = srArr('OPS_SRRect');
        if (srRect && srRect.length === 4) colors.srRect = srRect;

        // ── Betonbalk ─────────────────────────────────────────────────────
        // Eigen parameters + de hartlijn-coördinaten. `OPS_BbRect` is de
        // /Rect zoals WIJ hem schreven: wijkt de actuele /Rect daarvan af,
        // dan heeft een ander programma het object verplaatst en past de
        // converter die verschuiving toe op de hartlijn. Ontbreken deze
        // keys, dan blijft het een gewone polygon — nooit crashen.
        const bbBreedte = srNum('OPS_BreedteMm');
        if (bbBreedte !== null) colors.bbBreedteMm = bbBreedte;
        const bbHoogte = srNum('OPS_HoogteMm');
        if (bbHoogte !== null) colors.bbHoogteMm = bbHoogte;
        const bbStijl = srStr('OPS_Lijnstijl');
        if (bbStijl) colors.bbLijnstijl = bbStijl;
        const bbLw = srNum('OPS_BbLineWidth');
        if (bbLw !== null) colors.bbLineWidth = bbLw;
        const bbHl = srNum('OPS_BbHartlijnTonen');
        if (bbHl !== null) colors.bbHartlijnTonen = bbHl === 1;
        const bbTagT = srNum('OPS_BbTagTonen');
        if (bbTagT !== null) colors.bbTagTonen = bbTagT === 1;
        const bbTagS = srStr('OPS_BbTagTekst');
        if (bbTagS) colors.bbTagTekst = bbTagS;
        const bbTagDx = srNum('OPS_BbTagDx');
        if (bbTagDx !== null) colors.bbTagDx = bbTagDx;
        const bbTagDy = srNum('OPS_BbTagDy');
        if (bbTagDy !== null) colors.bbTagDy = bbTagDy;
        // Huidige vorm: lijnstuk [x1,y1,x2,y2].
        const bbGeom = srArr('OPS_BbGeom');
        if (bbGeom && bbGeom.length === 4) colors.bbGeom = bbGeom;

        // ── Systeemraster ─────────────────────────────────────────────────
        // Rasterparameters; de contour zelf komt uit /Vertices (dus een
        // verplaatsing in een ander programma reist vanzelf mee). Ontbreken
        // de keys, dan blijft het een gewone polygon — nooit crashen.
        const sgPlB = srNum('OPS_SgPlaatB');
        if (sgPlB !== null) colors.sgPlaatBreedteMm = sgPlB;
        const sgPlH = srNum('OPS_SgPlaatH');
        if (sgPlH !== null) colors.sgPlaatHoogteMm = sgPlH;
        const sgOx = srNum('OPS_SgOrigX');
        if (sgOx !== null) colors.sgOriginXMm = sgOx;
        const sgOy = srNum('OPS_SgOrigY');
        if (sgOy !== null) colors.sgOriginYMm = sgOy;
        const sgEqX = srNum('OPS_SgEqX');
        if (sgEqX !== null) colors.sgEqualizeX = sgEqX === 1;
        const sgEqY = srNum('OPS_SgEqY');
        if (sgEqY !== null) colors.sgEqualizeY = sgEqY === 1;
        const sgRand = srStr('OPS_SgRand');
        if (sgRand) colors.sgRandConditie = sgRand;
        const sgMinR = srNum('OPS_SgMinRand');
        if (sgMinR !== null) colors.sgMinRandMm = sgMinR;
        const sgHoek = srNum('OPS_SgHoek');
        if (sgHoek !== null) colors.sgRasterHoek = sgHoek;
        const sgTag = srNum('OPS_SgTagTonen');
        if (sgTag !== null) colors.sgTagTonen = sgTag === 1;
        const sgFs = srNum('OPS_SgFontSize');
        if (sgFs !== null) colors.sgTagFontSize = sgFs;
        const sgLw = srNum('OPS_SgLineWidth');
        if (sgLw !== null) colors.sgLineWidth = sgLw;
        // Systeem (v1: systeemplafond): type, randprofiel, boogsegmenten
        // (parallelle arrays per contour-node) en paneel-overrides (JSON).
        const sgSys = srStr('OPS_SgSysType');
        if (sgSys) colors.sgSysType = sgSys;
        const sgEdge = srStr('OPS_SgEdge');
        if (sgEdge) colors.sgEdgeProfiel = sgEdge;
        const sgArcF = srArr('OPS_SgArcFlags');
        if (sgArcF) colors.sgArcFlags = sgArcF;
        const sgArcB = srArr('OPS_SgArcBulges');
        if (sgArcB) colors.sgArcBulges = sgArcB;
        const sgPanels = srStr('OPS_SgPanels');
        if (sgPanels) colors.sgPanelsJson = sgPanels;
        const sgEdges = srStr('OPS_SgEdges');
        if (sgEdges) colors.sgEdgesJson = sgEdges;
        const sgSpar = srStr('OPS_SgSparingen');
        if (sgSpar) colors.sgSparingenJson = sgSpar;
        // Systeemtype: verwijzing + meegereisd JSON-snapshot van de definitie.
        const sgTypeId = srStr('OPS_SgTypeId');
        if (sgTypeId) colors.sgTypeId = sgTypeId;
        const sgTypeDef = srStr('OPS_SgTypeDef');
        if (sgTypeDef) colors.sgTypeDefJson = sgTypeDef;
        // Koppelingen van extensies (#574): JSON per extensie-id.
        const sgLinks = srStr('OPS_SgExtLinks');
        if (sgLinks) colors.sgExtLinksJson = sgLinks;
        // Legacy (eerste vorm): hartlijn-polyline [x1,y1,...] — de converter
        // splitst meerpunts-exemplaren in losse tweepunts-balken.
        const bbHart = srArr('OPS_Hartlijn');
        if (bbHart && bbHart.length >= 4) colors.bbHartlijn = bbHart;
        const bbRect = srArr('OPS_BbRect');
        if (bbRect && bbRect.length === 4) colors.bbRect = bbRect;
      }

      // Eigen booggrootte van een wolkrand (#1334).
      const opsWolkBoogRaw = annotDict.get(PDFName.of('OPS_CloudArc'));
      if (opsWolkBoogRaw) {
        const wb = pdfNum(context.lookup(opsWolkBoogRaw) || opsWolkBoogRaw);
        if (wb !== null && wb > 0) colors.opsCloudArc = wb;
      }

      const opsArRaw = annotDict.get(PDFName.of('OPS_ArcRadius'));
      if (opsArRaw) {
        const ar = pdfNum(context.lookup(opsArRaw) || opsArRaw);
        if (ar !== null) colors.opsArcRadius = ar;
      }

      // Krommen van een polylijn of veelhoek (#1169, pdf/curve-pdf.js): de
      // knopen en de stuurpunten per krom segment, als platte getallenlijsten.
      for (const [sleutel, veld] of [['OPS_CurveNodes', 'opsCurveNodes'], ['OPS_Curves', 'opsCurves']]) {
        const ruw = annotDict.get(PDFName.of(sleutel));
        if (!ruw) continue;
        const lijst = context.lookup(ruw) || ruw;
        if (!lijst || typeof lijst.size !== 'function') continue;
        const getallen = [];
        let geldig = true;
        for (let pi = 0; pi < lijst.size(); pi++) {
          const val = lijst.get(pi);
          const num = pdfNum(context.lookup(val) || val);
          if (num === null) { geldig = false; break; }
          getallen.push(num);
        }
        if (geldig && getallen.length) colors[veld] = getallen;
      }

      // Read /OPS_Points (our custom control points for spline annotations)
      const opsPointsRaw = annotDict.get(PDFName.of('OPS_Points'));
      if (opsPointsRaw) {
        const pointsArr = context.lookup(opsPointsRaw) || opsPointsRaw;
        if (pointsArr && typeof pointsArr.size === 'function') {
          const flatPoints = [];
          for (let pi = 0; pi < pointsArr.size(); pi++) {
            const val = pointsArr.get(pi);
            const num = pdfNum(context.lookup(val) || val);
            if (num !== null) flatPoints.push(num);
          }
          // >= 4 (2 points): spline arrows (issue #267) can have as few as two
          // control points; the spline loader still self-gates on >= 6.
          if (flatPoints.length >= 4) colors.opsPoints = flatPoints;
        }
      }

      // Read /OPS_Holes (our custom holes data for measureArea with cutouts)
      const opsHolesRaw = annotDict.get(PDFName.of('OPS_Holes'));
      if (opsHolesRaw) {
        const holesArr = context.lookup(opsHolesRaw) || opsHolesRaw;
        if (holesArr && typeof holesArr.size === 'function') {
          const holes = [];
          for (let hi = 0; hi < holesArr.size(); hi++) {
            const holeRaw = context.lookup(holesArr.get(hi)) || holesArr.get(hi);
            if (holeRaw && typeof holeRaw.size === 'function') {
              const holePoints = [];
              for (let pi = 0; pi + 1 < holeRaw.size(); pi += 2) {
                const hx = pdfNum(context.lookup(holeRaw.get(pi)) || holeRaw.get(pi));
                const hy = pdfNum(context.lookup(holeRaw.get(pi + 1)) || holeRaw.get(pi + 1));
                if (hx !== null && hy !== null) {
                  holePoints.push({ x: hx, y: hy });
                }
              }
              if (holePoints.length >= 3) holes.push(holePoints);
            }
          }
          if (holes.length > 0) colors.holes = holes;
        }
      }

      // Telmarkering van de app (#621, saver/telling.js).
      if (subtypeName === '/Circle') {
        const nr = annotDict.get(PDFName.of('OPS_CountNumber'));
        const nv = nr !== undefined ? pdfNum(context.lookup(nr) || nr) : null;
        if (nv !== null) colors.opsCountNumber = nv;
        // Grootte van de markering (#1235).
        const ms = annotDict.get(PDFName.of('OPS_MarkerScale'));
        const mv = ms !== undefined ? pdfNum(context.lookup(ms) || ms) : null;
        if (mv !== null) colors.opsMarkerScale = mv;
        for (const [sleutel, veld] of [['OPS_CountCategory', 'opsCountCategory'],
          ['OPS_CountCategoryName', 'opsCountCategoryName'],
          ['OPS_MarkerStyle', 'opsMarkerStyle'], ['OPS_SymbolId', 'opsSymbolId']]) {
          const t = leesPdfTekst(context, annotDict.get(PDFName.of(sleutel)));
          if (t) colors[veld] = t;
        }
      }

      // Read /OPS_HatchPattern, /OPS_HatchColor, /OPS_HatchScale, /OPS_HatchAngle
      // (used by 'filledArea' annotations to persist user-controlled hatch fill).
      const hpRaw = annotDict.get(PDFName.of('OPS_HatchPattern'));
      if (hpRaw) {
        const hp = context.lookup(hpRaw) || hpRaw;
        if (typeof hp.decodeText === 'function') colors.opsHatchPattern = hp.decodeText();
        else if (typeof hp.value === 'string') colors.opsHatchPattern = hp.value;
      }
      const hcRaw = annotDict.get(PDFName.of('OPS_HatchColor'));
      if (hcRaw) {
        const hc = context.lookup(hcRaw) || hcRaw;
        if (typeof hc.decodeText === 'function') colors.opsHatchColor = hc.decodeText();
        else if (typeof hc.value === 'string') colors.opsHatchColor = hc.value;
      }
      // Own hatch background of one wall (#1608).
      const hbRaw = annotDict.get(PDFName.of('OPS_HatchBg'));
      if (hbRaw) {
        const hb = context.lookup(hbRaw) || hbRaw;
        if (typeof hb.decodeText === 'function') colors.opsHatchBg = hb.decodeText();
        else if (typeof hb.value === 'string') colors.opsHatchBg = hb.value;
      }
      const hsRaw = annotDict.get(PDFName.of('OPS_HatchScale'));
      if (hsRaw) {
        const hs = pdfNum(context.lookup(hsRaw) || hsRaw);
        if (hs !== null) colors.opsHatchScale = hs;
      }
      const haRaw = annotDict.get(PDFName.of('OPS_HatchAngle'));
      if (haRaw) {
        const ha = pdfNum(context.lookup(haRaw) || haRaw);
        if (ha !== null) colors.opsHatchAngle = ha;
      }
      // Tegelpatroon van een ander programma (#621): de naam in /PatternName
      // (tekst of naam) en de kleur in /PatternColor. Het patroon zelf staat
      // in de appearance; een bekende naam wordt een arcering van de app
      // (saver/hatch-meta.js), de sleutels zelf reizen ongewijzigd mee.
      const pnRaw = annotDict.get(PDFName.of('PatternName'));
      if (pnRaw !== undefined) {
        const pn = context.lookup(pnRaw) || pnRaw;
        const naam = pn instanceof PDFName ? pn.decodeText() : leesTekstString(context, pn);
        if (naam) colors.pdfPatternName = naam;
      }
      const pcRaw = annotDict.get(PDFName.of('PatternColor'));
      if (pcRaw !== undefined) {
        const pc = pdfColorToHex(context.lookup(pcRaw) || pcRaw, context);
        if (pc) colors.pdfPatternColor = pc;
      }

      // Read /OPS_DikteMm — wall thickness in real-world mm (wall round-trip)
      const dkRaw = annotDict.get(PDFName.of('OPS_DikteMm'));
      if (dkRaw) {
        const dk = pdfNum(context.lookup(dkRaw) || dkRaw);
        if (dk !== null) colors.opsDikteMm = dk;
      }

      // Read /OPS_IsolatieType — insulation sub-material for walls
      const isoTypeRaw = annotDict.get(PDFName.of('OPS_IsolatieType'));
      if (isoTypeRaw) {
        const isoType = context.lookup(isoTypeRaw) || isoTypeRaw;
        if (typeof isoType.decodeText === 'function') colors.opsIsolatieType = isoType.decodeText();
        else if (typeof isoType.value === 'string') colors.opsIsolatieType = isoType.value;
      }

      // Read /OPS_NoJoin — wall end(s) whose automatic join is off (#476)
      const noJoinRaw = annotDict.get(PDFName.of('OPS_NoJoin'));
      if (noJoinRaw) {
        const noJoin = context.lookup(noJoinRaw) || noJoinRaw;
        if (typeof noJoin.decodeText === 'function') colors.opsNoJoin = noJoin.decodeText();
        else if (typeof noJoin.value === 'string') colors.opsNoJoin = noJoin.value;
      }

      // Read /OPS_LinkedPath — source file of a LINKED image annotation
      const lpRaw = annotDict.get(PDFName.of('OPS_LinkedPath'));
      if (lpRaw) {
        const lp = context.lookup(lpRaw) || lpRaw;
        if (typeof lp.decodeText === 'function') colors.opsLinkedPath = lp.decodeText();
        else if (typeof lp.value === 'string') colors.opsLinkedPath = lp.value;
      }

      // Read /OPS_TintColor — colour tint of an image compare-overlay
      const tcRaw = annotDict.get(PDFName.of('OPS_TintColor'));
      if (tcRaw) {
        const tc = context.lookup(tcRaw) || tcRaw;
        if (typeof tc.decodeText === 'function') colors.opsTintColor = tc.decodeText();
        else if (typeof tc.value === 'string') colors.opsTintColor = tc.value;
      }

      // Read /OPS_ArcFlags + /OPS_ArcBulges (parallel arrays, one entry per
      // outer vertex). Used to round-trip arc-segment metadata for filledArea.
      const afRaw = annotDict.get(PDFName.of('OPS_ArcFlags'));
      if (afRaw) {
        const arr = context.lookup(afRaw) || afRaw;
        if (arr && typeof arr.size === 'function') {
          const flags = [];
          for (let i = 0; i < arr.size(); i++) {
            const v = pdfNum(context.lookup(arr.get(i)) || arr.get(i));
            flags.push(v ? 1 : 0);
          }
          colors.opsArcFlags = flags;
        }
      }
      const abRaw = annotDict.get(PDFName.of('OPS_ArcBulges'));
      if (abRaw) {
        const arr = context.lookup(abRaw) || abRaw;
        if (arr && typeof arr.size === 'function') {
          const bulges = [];
          for (let i = 0; i < arr.size(); i++) {
            const v = pdfNum(context.lookup(arr.get(i)) || arr.get(i));
            bulges.push(v != null ? v : 0);
          }
          colors.opsArcBulges = bulges;
        }
      }

      // Read /OPS_HoleArcFlags + /OPS_HoleArcBulges (array of sub-arrays,
      // one sub-array per hole, parallel to /OPS_Holes). Round-trip arc
      // metadata for vertices inside hole contours.
      const hafRaw = annotDict.get(PDFName.of('OPS_HoleArcFlags'));
      if (hafRaw) {
        const arr = context.lookup(hafRaw) || hafRaw;
        if (arr && typeof arr.size === 'function') {
          const out = [];
          for (let i = 0; i < arr.size(); i++) {
            const sub = context.lookup(arr.get(i)) || arr.get(i);
            const flags = [];
            if (sub && typeof sub.size === 'function') {
              for (let j = 0; j < sub.size(); j++) {
                const v = pdfNum(context.lookup(sub.get(j)) || sub.get(j));
                flags.push(v ? 1 : 0);
              }
            }
            out.push(flags);
          }
          colors.opsHoleArcFlags = out;
        }
      }
      const habRaw = annotDict.get(PDFName.of('OPS_HoleArcBulges'));
      if (habRaw) {
        const arr = context.lookup(habRaw) || habRaw;
        if (arr && typeof arr.size === 'function') {
          const out = [];
          for (let i = 0; i < arr.size(); i++) {
            const sub = context.lookup(arr.get(i)) || arr.get(i);
            const bulges = [];
            if (sub && typeof sub.size === 'function') {
              for (let j = 0; j < sub.size(); j++) {
                const v = pdfNum(context.lookup(sub.get(j)) || sub.get(j));
                bulges.push(v != null ? v : 0);
              }
            }
            out.push(bulges);
          }
          colors.opsHoleArcBulges = out;
        }
      }

      // Read /IT (Intent) for measurement annotations
      const itRaw = annotDict.get(PDFName.of('IT'));
      if (itRaw) {
        const it = context.lookup(itRaw) || itRaw;
        const itStr = it.toString();
        if (itStr) colors.intent = itStr.replace('/', '');
      }

      // Proefleescorrecties (#508) en tekstmarkeringen: pdf.js geeft /Sy, /RD,
      // /NM, /Subj, de rauwe /QuadPoints en de eigen sleutels niet door (zie
      // loader/correction-load.js). Alleen gezet als het bestand ze heeft.
      if (TEKSTCORRECTIE_SOORTEN.has(subtypeName)) {
        leesTekstcorrectieExtra(context, annotDict, subtypeName, colors);
      }

      // Check for /Measure dictionary (PDF measurement annotations)
      const measureRaw = annotDict.get(PDFName.of('Measure'));
      if (measureRaw) {
        colors.hasMeasure = true;
        // Extract scale, unit, and precision from Measure NumberFormat dictionaries
        const measureDict = context.lookup(measureRaw);
        if (measureDict) {
          // Helper: read a single NumberFormat dict, extract C (scale), U (unit), D (precision)
          const readOneNF = (dict) => {
            if (!dict || typeof dict.get !== 'function') return null;
            const result = {};
            const cRaw = dict.get(PDFName.of('C'));
            const cVal = pdfNum(context.lookup(cRaw) || cRaw);
            if (cVal !== null && cVal > 0) result.scale = cVal;
            const uRaw = dict.get(PDFName.of('U'));
            if (uRaw) {
              const uStr = (context.lookup(uRaw) || uRaw);
              if (typeof uStr.decodeText === 'function') result.unit = uStr.decodeText();
              else if (typeof uStr.value === 'string') result.unit = uStr.value;
              else result.unit = uStr.toString().replace(/[()\/]/g, '');
            }
            const dRaw = dict.get(PDFName.of('D'));
            if (dRaw) {
              const dVal = pdfNum(context.lookup(dRaw) || dRaw);
              if (dVal !== null && dVal >= 0) result.precision = dVal;
            }
            return Object.keys(result).length > 0 ? result : null;
          };

          // Read a NumberFormat array: multiply C values across the chain,
          // take U and D from the last element (the display unit/precision).
          const readNumberFormat = (nfRaw) => {
            if (!nfRaw) return null;
            const arr = context.lookup(nfRaw);
            if (!arr) return null;
            // Single dict (not array)
            if (typeof arr.size !== 'function') return readOneNF(arr);
            const count = arr.size();
            if (count === 0) return null;
            // Read all elements: cumulative scale, last element's unit and precision
            let cumulativeScale = 1;
            let unit = null;
            let precision = undefined;
            for (let ei = 0; ei < count; ei++) {
              const nf = readOneNF(context.lookup(arr.get(ei)));
              if (nf) {
                if (nf.scale) cumulativeScale *= nf.scale;
                if (nf.unit) unit = nf.unit;
                if (nf.precision !== undefined) precision = nf.precision;
              }
            }
const result = {};
            if (cumulativeScale > 0) result.scale = cumulativeScale;
            if (unit) result.unit = unit;
            if (precision !== undefined) result.precision = precision;
            return Object.keys(result).length > 0 ? result : null;
          };

          // /X = per-pixel scale factor and unit
          const xFmt = readNumberFormat(measureDict.get(PDFName.of('X')));
          if (xFmt && xFmt.scale) {
            colors.measureScale = xFmt.scale;
            if (xFmt.unit) colors.measureUnit = xFmt.unit;
          }
          // /D = distance display format — its D value is a denominator (e.g. 100000 = 5 decimals)
          // Fallback to /X precision for annotations without /D (e.g. simple Line dimensions)
          const dFmt = readNumberFormat(measureDict.get(PDFName.of('D')));
          // /D rekent verder vanuit de eenheid van /X (ISO 32000-1, 12.9.1):
          // /X in m en /D in mm (C 1000) toont millimeters. De schaal van de
          // app staat dan in de eenheid die de lezer toont (#959). Alleen als
          // /D een zuivere omrekening is: een /D met een andere eenheid maar
          // C 1 is een slordig etiket, daar blijft /X gelden.
          // Voet → inch (/D met twee opmaken, ' en "): de maat blijft in voet
          // en wordt als voet-inch getoond, niet omgerekend naar inches
          // (core/maat-opmaak.js). ' en " heten voortaan ft en in.
          const dReeks = getalopmaakReeks(measureDict.get(PDFName.of('D')), (v) => context.lookup(v) ?? v);
          const voetInchReeks = dReeks.length >= 2 && maatEenheid(dReeks[0].U) === 'ft'
            && maatEenheid(dReeks[dReeks.length - 1].U) === 'in';
          if (colors.measureUnit) colors.measureUnit = maatEenheid(colors.measureUnit);
          const dFactor = dFmt?.unit && !voetInchReeks ? eenheidFactor(colors.measureUnit, maatEenheid(dFmt.unit)) : null;
          if (colors.measureScale && dFactor && maatEenheid(dFmt.unit) !== colors.measureUnit
              && Math.abs((dFmt.scale || 1) - dFactor) <= 1e-3 * dFactor) {
            colors.measureScale *= dFactor;
            colors.measureUnit = maatEenheid(dFmt.unit);
          }
          if (dFmt && dFmt.precision !== undefined && dFmt.precision > 1) {
            colors.measurePrecision = Math.round(Math.log10(dFmt.precision));
          } else if (xFmt && xFmt.precision !== undefined) {
            colors.measurePrecision = xFmt.precision;
          }
          // Een breuk (/F /F): voet-inch met die kleinste breuk; /D 1 is hele inches.
          const opmaakD = opmaakUitGetalopmaken(dReeks);
          if (opmaakD?.fractie) colors.measureFraction = opmaakD.fractie;
          // /A = area display format — D is a denominator; 1 means zero decimals (#1443).
          const aFmt = readNumberFormat(measureDict.get(PDFName.of('A')));
          if (aFmt && aFmt.unit) {
            colors.measureAreaUnit = aFmt.unit;
          }
          if (aFmt && aFmt.precision !== undefined && aFmt.precision >= 1) {
            colors.measureAreaPrecision = Math.round(Math.log10(aFmt.precision));
          }
        }
      }

      // Read BS/D (dash array) to distinguish dashed from dotted
      const bsRaw = annotDict.get(PDFName.of('BS'));
      if (bsRaw) {
        const bsDict = context.lookup(bsRaw);
        if (bsDict) {
          const dRaw = bsDict.get(PDFName.of('D'));
          if (dRaw) {
            const dArr = context.lookup(dRaw) || dRaw;
            if (dArr && typeof dArr.size === 'function' && dArr.size() >= 1) {
              // The app's own patterns (saver/utils.js buildBorderStyle) give
              // their own style, also dash-dot and long-dash; otherwise short
              // dashes and gaps (<= 3, older [2 2]) are dotted and the rest is
              // dashed (older [8 4]). Preserve the literal array if that
              // classification would change the pattern drawn.
              const d = [];
              for (let i = 0; i < dArr.size(); i++) d.push(pdfNum(dArr.get(i)));
              // /W (line width) and the private /OPS_LineType key help to
              // tell the extra line types apart (annotations/line-types.js).
              const bsW = pdfNum(context.lookup(bsDict.get(PDFName.of('W'))) || bsDict.get(PDFName.of('W')));
              const sleutelRaw = bsDict.get(PDFName.of('OPS_LineType'));
              const sleutel = sleutelRaw ? String(context.lookup(sleutelRaw) || sleutelRaw).replace(/^\//, '') : null;
              colors.borderStyle = preserveDashPattern(d, lijnstijlUitStreep(d, bsW, sleutel));
            }
          }
        }
      }

      // Standard /BS cannot encode these symbols; /AP carries portable vector
      // geometry, this validated key restores the editable pattern in OPDS.
      if (subtypeName === '/Line' || subtypeName === '/PolyLine') {
        const pattern = decodePdfTextObject(context.lookup(annotDict.get(PDFName.of('OPS_LinePattern'))));
        if (isGeometricLineStyle(pattern)) colors.borderStyle = pattern;
      }

      // IC and type-specific extraction only for shape/text annotations
      const needsIcTypes = ['/FreeText', '/Square', '/Circle', '/Line', '/PolyLine', '/Polygon'];
      if (needsIcTypes.includes(subtypeName)) {
        // Read IC (Interior Color) entry
        const icRaw = annotDict.get(PDFName.of('IC'));
        if (icRaw) {
          const ic = context.lookup(icRaw);
          colors.ic = pdfColorToHex(ic, context);
        }
        // The border colour of a FreeText is in the app's own key
        // (/OPS_BorderColor, see tekstvak-interop.js); files of earlier
        // versions have it in /IC, read above. Both end up in `colors.ic`.
        const eigenRandRaw = subtypeName === '/FreeText' ? annotDict.get(PDFName.of(TEKSTVAK_RANDSLEUTEL)) : undefined;
        if (eigenRandRaw) {
          const eigenRand = pdfColorToHex(context.lookup(eigenRandRaw) || eigenRandRaw, context);
          if (eigenRand) colors.ic = eigenRand;
        }

        // Randkleur aanwezig? Bij FreeText is /OPS_BorderColor (vroeger /IC) de
        // rand, anders /C. Ontbreekt
        // hij of is hij leeg, dan is de vorm met /W 0 randloos (loader/geen-rand.js)
        // — als er zonder rand iets te zien blijft: tekst of een vulling. Een vlak
        // zonder vulling én zonder rand is onzichtbaar (zoals de doorzoekbare
        // tekstvlakken die CAD-programma's meeschrijven); de app tekent dat met
        // een dunne hulplijn, zodat het vindbaar blijft, en dat blijft zo.
        const rkRaw = subtypeName === '/FreeText' ? (eigenRandRaw ?? icRaw) : annotDict.get(PDFName.of('C'));
        const rk = rkRaw ? (context.lookup(rkRaw) || rkRaw) : null;
        const geenRandkleur = !rk || (typeof rk.size === 'function' && rk.size() === 0);
        colors.geenRandkleur = geenRandkleur && (subtypeName === '/FreeText' || !!colors.ic);
        // De kale vraag "staat er een randkleur in het bestand?" blijft apart
        // bewaard: samen met een uitdrukkelijke lijndikte 0 en zonder vulling
        // is de vorm onzichtbaar (#435, zie loader/geen-rand.js).
        colors.randkleurOntbreekt = geenRandkleur;
        // Eigen sleutel van een vorm zonder rand (zie markeerZonderRand in saver/utils.js).
        const nsRaw = annotDict.get(PDFName.of('OPS_NoStroke'));
        if (nsRaw !== undefined) {
          const ns = context.lookup(nsRaw) || nsRaw;
          const bewaard = {};
          if (ns instanceof PDFDict) {
            const nsW = ns.get(PDFName.of('W'));
            const w = nsW !== undefined ? pdfNum(context.lookup(nsW) || nsW) : null;
            if (w !== null) bewaard.lijndikte = w;
            const nsC = ns.get(PDFName.of('C'));
            const kleur = nsC ? pdfColorToHex(context.lookup(nsC) || nsC, context) : null;
            if (kleur) bewaard.kleur = kleur;
          }
          colors.opsNoStroke = bewaard;
        }

        // Lijndikte-, punt- en bijschriftsleutels van een lijn of polylijn
        // zoals ze in het woordenboek staan (zie maatlijn-uit-bestand.js).
        if (subtypeName === '/Line' || subtypeName === '/PolyLine') {
          colors.lijn = leesLijnSleutels(annotDict, context);
        }

        // For Line annotations, read original /L array (PDF.js normalizeRect destroys direction)
        if (subtypeName === '/Line') {
          const lRaw = annotDict.get(PDFName.of('L'));
          if (lRaw) {
            const lArr = context.lookup(lRaw) || lRaw;
            if (lArr && typeof lArr.size === 'function' && lArr.size() >= 4) {
              colors.lineCoords = [
                pdfNum(lArr.get(0)),
                pdfNum(lArr.get(1)),
                pdfNum(lArr.get(2)),
                pdfNum(lArr.get(3))
              ];
            }
          }
          // Read leader line properties for dimension annotations
          const llRaw = annotDict.get(PDFName.of('LL'));
          if (llRaw) {
            const llVal = pdfNum(context.lookup(llRaw) || llRaw);
            if (llVal !== null) colors.leaderLength = llVal;
          }
          const lleRaw = annotDict.get(PDFName.of('LLE'));
          if (lleRaw) {
            const lleVal = pdfNum(context.lookup(lleRaw) || lleRaw);
            if (lleVal !== null) colors.leaderExtension = lleVal;
          }
          const lloRaw = annotDict.get(PDFName.of('LLO'));
          if (lloRaw) {
            const lloVal = pdfNum(context.lookup(lloRaw) || lloRaw);
            if (lloVal !== null) colors.leaderOffset = lloVal;
          }
          // Read caption properties
          const capRaw = annotDict.get(PDFName.of('Cap'));
          if (capRaw) colors.hasCaption = true;
          const cpRaw = annotDict.get(PDFName.of('CP'));
          if (cpRaw) {
            const cpVal = (context.lookup(cpRaw) || cpRaw).toString();
            colors.captionPosition = cpVal.replace('/', '');
          }
          const coRaw = annotDict.get(PDFName.of('CO'));
          if (coRaw) {
            const coArr = context.lookup(coRaw) || coRaw;
            if (coArr && typeof coArr.size === 'function' && coArr.size() >= 2) {
              colors.captionOffset = [pdfNum(coArr.get(0)), pdfNum(coArr.get(1))];
            }
          }
        }
      }

      // Extract border width from /BS or /Border for ALL annotation types.
      // PDF.js's annot.borderStyle?.width sometimes returns 1 (default) when the
      // PDF actually has /BS<</W 4>> or /Border [0 0 4]. Reading the raw dict
      // here gives the real value.
      const bwBsRaw = annotDict.get(PDFName.of('BS'));
      if (bwBsRaw) {
        const bwBs = context.lookup(bwBsRaw);
        if (bwBs) {
          const wRaw = bwBs.get(PDFName.of('W'));
          if (wRaw !== undefined && wRaw !== null) {
            const w = pdfNum(context.lookup(wRaw) || wRaw);
            if (w !== null) colors.borderWidth = w;
          }
        }
      }
      // Fallback: /Border array [H V W] - third element is width
      if (colors.borderWidth === undefined) {
        const borderRaw = annotDict.get(PDFName.of('Border'));
        if (borderRaw) {
          const border = context.lookup(borderRaw) || borderRaw;
          if (border && typeof border.size === 'function' && border.size() >= 3) {
            const w = pdfNum(border.get(2));
            if (w !== null) colors.borderWidth = w;
          }
        }
      }

      // /RD van een rechthoek of ellips: de vorm ligt zoveel binnen /Rect,
      // de rand daar weer binnen (pdf/vorm-rand-inzet.js).
      // Zonder /BS en /Border is de rand 1 (PDF 32000-1: /Border [0 0 1]).
      // pdf.js geeft dan 0: op het scherm een haarlijn, bij opslaan /W 0
      // (onzichtbaar in andere lezers), en geen inzet bij /RD. Ook voor een
      // veelhoek, polylijn en inktstreek van een ander programma (#1598).
      if (['/Square', '/Circle', '/Polygon', '/PolyLine', '/Ink'].includes(subtypeName)
          && colors.borderWidth === undefined && !bwBsRaw && !annotDict.get(PDFName.of('Border'))) {
        colors.borderWidth = 1;
      }

      // Een wolk van een ander programma zonder rand of randkleur die in haar
      // appearance wel een lijn trekt (#1598), zie wolk-ap.js.
      if (colors.borderCloudy && ['/Square', '/Polygon'].includes(subtypeName)
          && annotDict.get(PDFName.of('OPS_Subtype')) === undefined
          && annotDict.get(PDFName.of('OPS_NoStroke')) === undefined) {
        const randkleur = context.lookup(annotDict.get(PDFName.of('C')));
        const zonderC = !(randkleur instanceof PDFArray) || randkleur.size() === 0;
        if (zonderC || colors.borderWidth === 0) {
          const streek = wolkStreekUitAp(await apInhouden(context, annotDict));
          if (streek) colors.wolkApStreek = { ...streek, zonderC };
        }
      }

      // Ondergeschikt lid van een groep (/RT /Group): pdf.js geeft dan /C van de
      // hoofdannotatie, maar de lezers tekenen de eigen kleur (#1598: bij een
      // wolk met tekstballon werd de wolk zo wit, de vulkleur van de ballon).
      if (annotDict.get(PDFName.of('IRT')) !== undefined && String(annotDict.get(PDFName.of('RT'))) === '/Group') {
        const hex = pdfColorToHex(context.lookup(annotDict.get(PDFName.of('C'))), context);
        colors.eigenGroepKleur = hex ? [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) : [];
      }

      // /Path (PDF 2.0) in plaats van /Vertices: de punten van elk segment.
      if (subtypeName === '/Polygon' && annotDict.get(PDFName.of('Vertices')) === undefined) {
        const pad = context.lookup(annotDict.get(PDFName.of('Path')));
        if (pad instanceof PDFArray) {
          const punten = [];
          for (let j = 0; j < pad.size(); j++) {
            const deel = getallenUit(context, pad.get(j));
            if (deel && deel.length >= 2) punten.push(...deel.slice(-2));
          }
          if (punten.length >= 6) colors.padVertices = punten;
        }
      }

      if (subtypeName === '/Square' || subtypeName === '/Circle') {
        const rdRaw = annotDict.get(PDFName.of('RD'));
        const rdArr = rdRaw !== undefined ? (context.lookup(rdRaw) || rdRaw) : null;
        if (rdArr && typeof rdArr.size === 'function' && rdArr.size() === 4) {
          const rd = [];
          for (let j = 0; j < 4; j++) rd.push(pdfNum(context.lookup(rdArr.get(j)) || rdArr.get(j)));
          if (rd.every((v) => typeof v === 'number' && Number.isFinite(v))) colors.vormRd = rd;
        }
      }

      // For FreeText, extract additional FreeText-specific properties
      if (subtypeName === '/FreeText') {
        // Read standard /Rotate key (externe referentie-editor writes this for 90/180/270 rotations)
        const stdRotRaw = annotDict.get(PDFName.of('Rotate'));
        if (stdRotRaw) {
          const sr = pdfNum(context.lookup(stdRotRaw) || stdRotRaw);
          if (sr !== null) {
            // PDF spec: /Rotate is CCW degrees in PDF space; we negate for canvas (Y-down)
            colors.stdRotation = -sr;
          }
        }

        // Extract font family from /DR (default resources) → /Font → /BaseFont
        const daRaw = annotDict.get(PDFName.of('DA'));
        const drRaw = annotDict.get(PDFName.of('DR'));
        // The colour in /DA: the border and the callout line of a FreeText
        // (see tekstvak-interop.js).
        if (daRaw) {
          const daKleur = daLijnkleur(decodePdfTextObject(context.lookup(daRaw) || daRaw));
          if (daKleur) colors.daLijnkleur = daKleur;
        }
        if (daRaw && drRaw) {
          try {
            const daStr = daRaw.toString?.() || '';
            // Get font reference name from DA string, e.g. "/Helv 12 Tf" → "Helv"
            const daFontMatch = daStr.match(/\/([^\s)]+)\s+[\d.]+\s+Tf/);
            if (daFontMatch) {
              const fontRef = daFontMatch[1];
              const dr = context.lookup(drRaw);
              if (dr) {
                const fontDictRaw = dr.get(PDFName.of('Font'));
                if (fontDictRaw) {
                  const fontDict = context.lookup(fontDictRaw);
                  if (fontDict) {
                    const fontObjRaw = fontDict.get(PDFName.of(fontRef));
                    if (fontObjRaw) {
                      const fontObj = context.lookup(fontObjRaw);
                      if (fontObj) {
                        const baseFont = fontObj.get(PDFName.of('BaseFont'));
                        if (baseFont) {
                          const fontInfo = mapPdfFontName(baseFont.toString());
                          if (fontInfo) {
                            colors.fontFamily = fontInfo.family;
                            if (fontInfo.bold) colors.fontBold = true;
                            if (fontInfo.italic) colors.fontItalic = true;
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          } catch (e) { /* ignore font extraction errors */ }
        }

        // Extract text styles from /RC (Rich Content) XHTML string
        const rcRaw = annotDict.get(PDFName.of('RC'));
        if (rcRaw) {
          try {
            // Een hex-/RC (UTF-16) gaf via toString() '<FEFF...>', waarin de
            // regexen hieronder niets vinden: dan eerst decoderen.
            const rcObj = context.lookup(rcRaw) || rcRaw;
            const rcStr = rcObj instanceof PDFHexString ? rcObj.decodeText() : (rcRaw.toString?.() || '');
            if (rcStr) {
              // Lettertype uit /RC: telt als /DR en /DS er geen geven (#765).
              const rcFont = rcLettertype(rcObj instanceof PDFHexString ? rcStr
                : (typeof rcRaw.decodeText === 'function' ? rcRaw.decodeText() : rcStr));
              if (rcFont) colors.rcFontFamily = rcFont;
              // Check for text-decoration in style attributes
              const decoMatch = rcStr.match(/text-decoration\s*:\s*([^;"']+)/i);
              if (decoMatch) {
                const deco = decoMatch[1].toLowerCase();
                if (deco.includes('underline')) colors.fontUnderline = true;
                if (deco.includes('line-through')) colors.fontStrikethrough = true;
              }
              // Also check for bold/italic in RC if not already detected from font name
              if (!colors.fontBold) {
                const weightMatch = rcStr.match(/font-weight\s*:\s*([^;"']+)/i);
                if (weightMatch && /bold|[7-9]00/i.test(weightMatch[1])) {
                  colors.fontBold = true;
                }
              }
              if (!colors.fontItalic) {
                const styleMatch = rcStr.match(/font-style\s*:\s*([^;"']+)/i);
                if (styleMatch && /italic|oblique/i.test(styleMatch[1])) {
                  colors.fontItalic = true;
                }
              }
              // Inline opmaak (deels vet/cursief) als runs per regel: <p>/<div>
              // zijn regels, <b>/<i>/font-weight/font-style de opmaak. Alleen
              // bewaren als er echt gemengde opmaak in zit.
              try {
                if (typeof DOMParser !== 'undefined' && /<(b|i|strong|em|span|p|div)\b/i.test(rcStr)) {
                  // toString() van een PDFString bevat de haakjes/escapes van
                  // de PDF-notatie; voor het parsen de gedecodeerde tekst.
                  const rcDecoded = (typeof rcRaw.decodeText === 'function') ? rcRaw.decodeText()
                    : (typeof rcRaw.asString === 'function') ? rcRaw.asString() : rcStr.replace(/^\(|\)$/g, '');
                  // Some authoring tools (XFA-style RC) end every
                  // paragraph with BOTH a trailing \r AND its own <p>/<div>
                  // block — belt-and-suspenders encoding of the same line
                  // break. parseEditorDom (shared with the live editor, where
                  // a lone trailing \r is meaningful — see its own contract
                  // comment) counts each independently, doubling every blank
                  // line between paragraphs. Drop the redundant \r right
                  // before a block closes; it carries no information the
                  // block boundary doesn't already provide.
                  const rcCleaned = String(rcDecoded).replace(/^\s*<\?xml[^>]*\?>/i, '')
                    .replace(/(?:&#(?:13|10);|[\r\n])+(?=<\/(?:span|p|div)>)/gi, '');
                  const rcDoc = new DOMParser().parseFromString(rcCleaned, 'text/html');
                  const rcBody = rcDoc.body;
                  if (rcBody) {
                    const rcLines = parseEditorDom(rcBody);
                    const eersteRun = rcLines.flat()[0];
                    const gemengd = rcLines.flat().some(r =>
                      r.bold !== !!eersteRun?.bold || r.italic !== !!eersteRun?.italic ||
                      !!r.underline !== !!eersteRun?.underline || !!r.strikethrough !== !!eersteRun?.strikethrough || r.script);
                    if (gemengd) {
                      colors.textRuns = rcLines;
                    } else {
                      // Uniform styling: trust the actual parsed run over the
                      // naive whole-blob regex above, which matches the FIRST
                      // "text-decoration:" it finds anywhere in the RC string —
                      // typically the <body>'s own "text-decoration:none"
                      // default, appearing before a <p>'s own override. That
                      // silently dropped an underline/strikethrough applying
                      // to the whole (single-style) annotation.
                      colors.fontUnderline = !!eersteRun?.underline;
                      colors.fontStrikethrough = !!eersteRun?.strikethrough;
                    }
                  }
                }
              } catch (_) { /* RC zonder bruikbare structuur */ }
              // Extract line-height from RC (stored as absolute pt value, convert to multiplier)
              const lhMatch = rcStr.match(/line-height\s*:\s*([\d.]+)/i);
              if (lhMatch) {
                colors.rawLineHeight = parseFloat(lhMatch[1]);
              }
            }
          } catch (e) { /* ignore RC parsing errors */ }
        }

        // Extract /DS (Default Style) for font-size, font-family, font-weight
        // and line-height. The DS string is a CSS-like declaration used by
        // reference desktop editors' FreeText annotations to encode rich styling:
        //   /DS (font-family:Segoe UI;font-size:22pt;font-weight:bold;color:#FFFFFF;)
        // Without parsing font-family here we silently fall back to Arial,
        // which is wider per glyph than Segoe UI Bold → text wraps to
        // additional lines that fit fine in reference viewers.
        // Concrete victim: "CONSTRUCTIE OVERZICHT" at Segoe UI Bold 22pt
        // measures ~272pt → fits in a 275.9pt box. In Arial Bold 22pt the
        // same string measures ~290pt → wraps to two lines.
        const dsRaw = annotDict.get(PDFName.of('DS'));
        if (dsRaw) {
          try {
            // Hex-/DS (UTF-16, bijv. een niet-ASCII-fontnaam): eerst decoderen.
            const dsObj = context.lookup(dsRaw) || dsRaw;
            // Gedecodeerd, zonder de haakjes van de PDF-notatie: anders mist
            // een /DS die met 'margin:' begint zijn eerste declaratie.
            const dsStr = decodePdfTextObject(dsObj) ?? (dsRaw.toString?.() || '');
            const fsSizeMatch = dsStr.match(/font-size\s*:\s*([\d.]+)\s*pt/i);
            if (fsSizeMatch) {
              colors.dsFontSize = parseFloat(fsSizeMatch[1]);
            }
            // Text colour and alignment: some programs keep the alignment
            // here and write no /Q.
            const dsOpmaak = dsOpmaakLezen(dsStr);
            if (dsOpmaak.kleur) colors.dsKleur = dsOpmaak.kleur;
            if (dsOpmaak.textAlign) colors.dsTextAlign = dsOpmaak.textAlign;
            if (dsOpmaak.textVAlign) colors.dsTextVAlign = dsOpmaak.textVAlign;
            // font-family — capture until ';' or end of string; trim quotes/spaces.
            // DS uses CSS syntax so the value may be a comma-separated stack
            // ("Arial, sans-serif"). We take the first family — that's what
            // the authoring editor actually used for the box.
            if (!colors.fontFamily) {
              const ffMatch = dsStr.match(/font-family\s*:\s*([^;]+)/i);
              if (ffMatch) {
                const fam = ffMatch[1].trim().split(',')[0].trim().replace(/^['"]|['"]$/g, '');
                if (fam) colors.fontFamily = fam;
              }
            }
            // font-weight — bold/600+ → fontBold. Anything else leaves the
            // existing value (which may have been set from BaseFont parsing).
            if (!colors.fontBold) {
              const fwMatch = dsStr.match(/font-weight\s*:\s*([^;]+)/i);
              if (fwMatch) {
                const w = fwMatch[1].trim().toLowerCase();
                if (w === 'bold' || w === 'bolder' || /^[6-9]\d{2}$/.test(w)) {
                  colors.fontBold = true;
                }
              }
            }
            // font-style — italic
            if (!colors.fontItalic) {
              const fsMatch = dsStr.match(/font-style\s*:\s*([^;]+)/i);
              if (fsMatch && /italic|oblique/i.test(fsMatch[1])) {
                colors.fontItalic = true;
              }
            }
            // Binnenmarge van het tekstvak. De app kent één gelijke marge;
            // bij meerdere CSS-waarden telt de eerste.
            const marginMatch = dsStr.match(/(?:^|[;\s])margin\s*:\s*(\d+(?:\.\d+)?|\.\d+)\s*pt/i);
            if (marginMatch) {
              const marge = parseFloat(marginMatch[1]);
              if (Number.isFinite(marge)) colors.dsMargin = marge;
            }
            // text-decoration (onderstreept, doorgehaald) van het hele vak
            // (#619). /RC hierboven wint: die beschrijft de tekst zelf.
            const dsDecoMatch = dsStr.match(/text-decoration\s*:\s*([^;]+)/i);
            if (dsDecoMatch) {
              const deco = dsDecoMatch[1].toLowerCase();
              colors.dsUnderline = deco.includes('underline');
              colors.dsStrikethrough = deco.includes('line-through');
            }
            if (!colors.rawLineHeight) {
              const lhMatch = dsStr.match(/line-height\s*:\s*([\d.]+)/i);
              if (lhMatch) {
                colors.rawLineHeight = parseFloat(lhMatch[1]);
              }
            }
          } catch (e) { /* ignore DS parsing errors */ }
        }
        if (!colors.fontFamily && colors.rcFontFamily) colors.fontFamily = colors.rcFontFamily;

        // /Q: uitlijning van de tekst (0 links, 1 midden, 2 rechts) (#619).
        const qRaw = annotDict.get(PDFName.of('Q'));
        if (qRaw !== undefined) {
          const q = pdfNum(context.lookup(qRaw) || qRaw);
          if (q === 0 || q === 1 || q === 2) colors.q = q;
        }

        // Extract /OPS_Rotation (our custom key only — ignore standard /Rotation
        // which other tools use for text orientation, not whole-annotation rotation).
        // It is dropped again below when the appearance is no longer the one
        // the app wrote (/OPS_APSum).
        const opsRotRaw = annotDict.get(PDFName.of('OPS_Rotation'));
        if (opsRotRaw) {
          const rv = pdfNum(context.lookup(opsRotRaw) || opsRotRaw);
          if (rv !== null) colors.rotation = rv;
          // De app schrijft deze sleutel bij elke FreeText: een eigen bestand.
          colors.opsRotationKey = true;
        }

        // Another program's callout around a number: a round box (#1637).
        if (annotDict.get(PDFName.of('Shape'))?.toString() === '/Circle') colors.boxShape = 'ellipse';

        // De vorm van het vak (afgerond of ovaal), zie rendering/textbox-vorm.js.
        const opsVormRaw = annotDict.get(PDFName.of('OPS_BoxShape'));
        if (opsVormRaw) {
          const vv = context.lookup(opsVormRaw) || opsVormRaw;
          const naam = typeof vv?.asString === 'function' ? vv.asString().replace(/^\//, '') : '';
          if (naam === 'rounded' || naam === 'ellipse') colors.boxShape = naam;
        }

        // Verticale uitlijning van de tekst (midden of onder; boven is de standaard).
        const opsVUitRaw = annotDict.get(PDFName.of('OPS_TextVAlign'));
        if (opsVUitRaw) {
          const vu = context.lookup(opsVUitRaw) || opsVUitRaw;
          const vnaam = typeof vu?.asString === 'function' ? vu.asString().replace(/^\//, '') : '';
          if (vnaam === 'middle' || vnaam === 'bottom') colors.textVAlign = vnaam;
        }

        // /LE van een callout (#612): volgens de specificatie één naam, sommige
        // programma's schrijven een rij. pdf.js geeft /LE alleen voor lijnen.
        const ftLeRaw = annotDict.get(PDFName.of('LE'));
        if (ftLeRaw) {
          const ftLe = context.lookup(ftLeRaw) || ftLeRaw;
          const naam = (o) => (o instanceof PDFName ? o.decodeText() : null);
          if (ftLe instanceof PDFName) colors.calloutLE = naam(ftLe);
          else if (ftLe && typeof ftLe.size === 'function') {
            colors.calloutLE = Array.from({ length: ftLe.size() }, (_, i) => naam(context.lookup(ftLe.get(i)) || ftLe.get(i)) || 'None');
          }
        }

        // Extract /C (Color) entry directly for FreeText — needed for callout stroke detection
        const cRaw = annotDict.get(PDFName.of('C'));
        if (cRaw) {
          colors.cColor = pdfColorToHex(context.lookup(cRaw) || cRaw, context);
        }

        // Extract /CL (Callout Line) array — pdf.js doesn't expose this
        const clRaw = annotDict.get(PDFName.of('CL'));
        if (clRaw) {
          const cl = context.lookup(clRaw) || clRaw;
          if (cl && typeof cl.size === 'function') {
            const clArr = [];
            for (let ci = 0; ci < cl.size(); ci++) {
              const v = pdfNum(cl.get(ci));
              if (v !== null) clArr.push(v);
            }
            if (clArr.length >= 4) colors.calloutLine = clArr;
          }
        }

        // Extract /RD (Rectangle Differences) — insets from Rect to actual text box
        const rdRaw = annotDict.get(PDFName.of('RD'));
        if (rdRaw) {
          const rd = context.lookup(rdRaw) || rdRaw;
          if (rd && typeof rd.size === 'function' && rd.size() >= 4) {
            colors.rectDiff = [pdfNum(rd.get(0)), pdfNum(rd.get(1)), pdfNum(rd.get(2)), pdfNum(rd.get(3))];
          }
        }

        const apRaw = annotDict.get(PDFName.of('AP'));
        if (apRaw) {
          const ap = context.lookup(apRaw);
          if (ap) {
            const nRaw = ap.get(PDFName.of('N'));
            if (nRaw) {
              const nStream = context.lookup(nRaw);
              if (nStream) {
                const nDict = nStream.dict || nStream;

                // Extract rotation from /Matrix [a, b, c, d, e, f]
                // The Matrix maps form BBox to annotation Rect (includes page rotation)
                const matrixRaw = nDict.get(PDFName.of('Matrix'));
                if (matrixRaw) {
                  const matrix = context.lookup(matrixRaw) || matrixRaw;
                  if (matrix && typeof matrix.size === 'function' && matrix.size() >= 4) {
                    const a = pdfNum(matrix.get(0));
                    const b = pdfNum(matrix.get(1));
                    if (a !== null && b !== null) {
                      colors.matrixAngle = Math.round(Math.atan2(b, a) * 180 / Math.PI * 100) / 100;
                    }
                  }
                }

                // Extract font from AP/N Resources → Font → BaseFont (fallback when /DR is missing)
                if (!colors.fontFamily) {
                  try {
                    const resRaw = nDict.get(PDFName.of('Resources'));
                    if (resRaw) {
                      const res = context.lookup(resRaw);
                      if (res) {
                        const apFontDictRaw = res.get(PDFName.of('Font'));
                        if (apFontDictRaw) {
                          const apFontDict = context.lookup(apFontDictRaw);
                          if (apFontDict) {
                            // Get the font reference name from DA string
                            const daRawForAP = annotDict.get(PDFName.of('DA'));
                            const daStrForAP = daRawForAP?.toString?.() || '';
                            const daFontRef = daStrForAP.match(/\/([^\s)]+)\s+[\d.]+\s+Tf/);
                            const refName = daFontRef ? daFontRef[1] : null;

                            // Try specific font ref first, then iterate all fonts
                            const fontKeysToTry = refName ? [refName] : [];
                            if (apFontDict.entries) {
                              for (const [key] of apFontDict.entries()) {
                                const k = key.toString().replace(/^\//, '');
                                if (k !== refName) fontKeysToTry.push(k);
                              }
                            }

                            for (const fk of fontKeysToTry) {
                              const fObjRaw = apFontDict.get(PDFName.of(fk));
                              if (fObjRaw) {
                                const fObj = context.lookup(fObjRaw);
                                if (fObj) {
                                  const bf = fObj.get(PDFName.of('BaseFont'));
                                  if (bf) {
                                    const fontInfo = mapPdfFontName(bf.toString());
                                    if (fontInfo) {
                                      colors.fontFamily = fontInfo.family;
                                      if (fontInfo.bold) colors.fontBold = true;
                                      if (fontInfo.italic) colors.fontItalic = true;
                                      break;
                                    }
                                  }
                                }
                              }
                            }
                          }
                        }
                      }
                    }
                  } catch (e) { /* ignore AP font extraction errors */ }
                }

                // Extract BBox - original unrotated dimensions of the textbox
                const bboxRaw = nDict.get(PDFName.of('BBox'));
                if (bboxRaw) {
                  const bbox = context.lookup(bboxRaw) || bboxRaw;
                  if (bbox && typeof bbox.size === 'function' && bbox.size() >= 4) {
                    colors.bboxWidth = Math.abs(pdfNum(bbox.get(2)) - pdfNum(bbox.get(0)));
                    colors.bboxHeight = Math.abs(pdfNum(bbox.get(3)) - pdfNum(bbox.get(1)));
                  }
                }

                // Decode the AP/N content once — used for the stroke-color
                // fallback below AND for the legacy-appearance detection.
                const decodeStream = async (stream) => {
                  let bytes;
                  if (typeof stream.getContents === 'function') bytes = stream.getContents();
                  else if (typeof stream.contents === 'function') bytes = stream.contents();
                  else if (stream.contentsCache?.value) bytes = stream.contentsCache.value;
                  if (!bytes) return null;
                  const dict = stream.dict || stream;
                  const filterRaw = dict.get(PDFName.of('Filter'));
                  const filterName = filterRaw?.toString();
                  if (filterName === '/FlateDecode') {
                    const dec = await inflateBytes(bytes);
                    return dec ? new TextDecoder().decode(dec) : null;
                  }
                  return new TextDecoder().decode(bytes);
                };
                const content = await decodeStream(nStream);

                // Is this still the appearance the app wrote (/OPS_APSum, see
                // tekstvak-interop.js)? Another editor rebuilds it from the
                // standard keys once the user touches the annotation there.
                const somRaw = annotDict.get(PDFName.of('OPS_APSum'));
                if (somRaw !== undefined) {
                  const som = pdfNum(context.lookup(somRaw) || somRaw);
                  const apBytes = await apStreamBytes(nStream);
                  colors.apVanApp = apSomKomtOvereen(apBytes, som);
                  if (!colors.apVanApp) vergeetEigenSleutels(colors);
                }

                // Inner box rectangle from the AP content stream — the TRUE,
                // UNROTATED textbox dimensions.
                //
                // The appearance stream draws the textbox plane (the coloured
                // background) with a single `x y w h re` operator, in the local
                // space *inside* the rotation `cm`. Its w/h are therefore the
                // unrotated box dims, written literally by the saver.
                //
                // The /BBox above is NOT that: it is the axis-aligned bounding
                // box of the ROTATED result. Reconstructing the box dims from
                // /Rect + angle (as the converter used to do) is lossy — it is
                // singular at 45° (cos²−sin² = 0) and swaps W/H at 90°. Reading
                // the `re` operator instead gives the exact values.
                //
                // Robustness: only accept an UNAMBIGUOUS result — exactly one
                // DISTINCT rectangle with a substantial area. The same
                // rectangle may legitimately appear more than once: the
                // appearance paints the box (`re B`/`re f`) and then reuses the
                // identical rect as a text clip (`re W n`). Genuinely different
                // rectangles mean we cannot tell which one is the textbox, so
                // we leave apInnerRect unset and the converter keeps to its
                // previous reconstruction path.
                if (content) {
                  const reOpRe = /(-?\d*\.?\d+)\s+(-?\d*\.?\d+)\s+(-?\d*\.?\d+)\s+(-?\d*\.?\d+)\s+re(?![A-Za-z0-9])/g;
                  const distinct = new Map();
                  let reMatch;
                  while ((reMatch = reOpRe.exec(content)) !== null) {
                    const rx = parseFloat(reMatch[1]);
                    const ry = parseFloat(reMatch[2]);
                    const rw = Math.abs(parseFloat(reMatch[3]));
                    const rh = Math.abs(parseFloat(reMatch[4]));
                    // Skip degenerate/hairline rects (separators, zero-area ops).
                    if (rw > 1 && rh > 1) {
                      const k = `${rx.toFixed(2)},${ry.toFixed(2)},${rw.toFixed(2)},${rh.toFixed(2)}`;
                      if (!distinct.has(k)) distinct.set(k, { x: rx, y: ry, w: rw, h: rh });
                    }
                  }
                  if (distinct.size === 1) colors.apInnerRect = distinct.values().next().value;
                }

                // Legacy-appearance detection (self-healing for files saved by
                // an older version of this app). Those appearances contain our
                // exact text-state signature but NO rotation in any cm/Tm
                // operator and a translation-only /Matrix: on a page with
                // /Rotate the text then renders sideways, and the loader's
                // matrix heuristic misreads the page rotation as annotation
                // rotation. Flag them so the converter can treat the
                // annotation as visually unrotated; the next save rewrites the
                // appearance with proper page-rotation compensation. Only for
                // annotations WITHOUT our explicit /OPS_Rotation key.
                // Does the appearance bake in ANY rotation/skew? b or c ≠ 0 in a
                // cm/Tm matrix means it rotates/skews (identity, translation and
                // pure scaling all have b = c = 0). This is what every PDF engine
                // actually paints, so it is the authority on whether the label
                // sits rotated on the page.
                // Een halve slag (a en d allebei negatief, b = c = 0) is ook
                // een rotatie: de saver schrijft `-1 0 0 -1 0 0 cm` voor een
                // vak dat 180 graden ten opzichte van de pagina staat. Eén
                // negatieve as is een spiegeling en telt niet mee.
                let apHasRotationOp = false;
                if (content) {
                  const opRe = /(-?\d*\.?\d+)\s+(-?\d*\.?\d+)\s+(-?\d*\.?\d+)\s+(-?\d*\.?\d+)\s+(-?\d*\.?\d+)\s+(-?\d*\.?\d+)\s+(cm|Tm)\b/g;
                  let opMatch;
                  while ((opMatch = opRe.exec(content)) !== null) {
                    if (Math.abs(parseFloat(opMatch[2])) > 0.001 ||
                        Math.abs(parseFloat(opMatch[3])) > 0.001 ||
                        (parseFloat(opMatch[1]) < 0 && parseFloat(opMatch[4]) < 0)) {
                      apHasRotationOp = true;
                      break;
                    }
                  }
                  colors.apHasRotationOp = apHasRotationOp;
                }

                if (colors.rotation === undefined && content &&
                    content.includes('0 Tc 0 Tw 100 Tz 0 Tr') &&
                    (colors.matrixAngle === undefined || Math.abs(colors.matrixAngle) <= 0.01) &&
                    !apHasRotationOp) {
                  colors.apLegacyUnrotated = true;
                }

                // Extract stroke color from content stream (or referenced XObjects)
                {
                  // Elke vorm waarin een programma de lijnkleur schrijft (ap-lijnkleur.js).
                  let lijnkleur = lijnkleurUitAp(content);
                  // What the box or the callout line is stroked with, to
                  // check the own border colour key against (see annotation-converter.js).
                  const randVoorTekst = randkleurVoorTekst(content, lijnkleurUitAp);
                  if (randVoorTekst) colors.apRandVoorTekst = randVoorTekst;

                  // If not found, follow XObject form references (e.g. /Fm0 Do)
                  if (!lijnkleur && content) {
                    const xobjMatch = content.match(/\/(\S+)\s+Do/);
                    if (xobjMatch) {
                      try {
                        const resRaw = nDict.get(PDFName.of('Resources'));
                        const res = resRaw ? context.lookup(resRaw) : null;
                        const xobjDictRaw = res ? res.get(PDFName.of('XObject')) : null;
                        const xobjDict = xobjDictRaw ? context.lookup(xobjDictRaw) : null;
                        const fmRaw = xobjDict ? xobjDict.get(PDFName.of(xobjMatch[1])) : null;
                        const fmStream = fmRaw ? context.lookup(fmRaw) : null;
                        if (fmStream) {
                          const fmContent = await decodeStream(fmStream);
                          if (fmContent) {
                            lijnkleur = lijnkleurUitAp(fmContent);
                          }
                        }
                      } catch (e) { /* ignore XObject extraction errors */ }
                    }
                  }

                  if (lijnkleur) colors.apStrokeColor = lijnkleur;
                }

                // Achtergrond die alleen in de appearance staat (#1348): een
                // tekstvak zonder /C waarvan de appearance wel een vak vult.
                if (!colors.cColor) {
                  const vulkleur = vulkleurUitAp(content);
                  if (vulkleur) colors.apFillColor = vulkleur;
                }
              }
            }
          }
        }
        // /OPS_APSum without the appearance it belongs to: not the app's any more.
        if (colors.apVanApp === undefined && annotDict.get(PDFName.of('OPS_APSum')) !== undefined) {
          colors.apVanApp = false;
          vergeetEigenSleutels(colors);
        }
      }

      // For non-FreeText annotations, extract rotation Matrix and BBox from AP/N stream
      if (subtypeName !== '/FreeText' && colors.matrixAngle === undefined) {
        const apRaw2 = annotDict.get(PDFName.of('AP'));
        if (apRaw2) {
          const ap2 = context.lookup(apRaw2);
          if (ap2) {
            const nRaw2 = ap2.get(PDFName.of('N'));
            if (nRaw2) {
              const nStream2 = context.lookup(nRaw2);
              if (nStream2) {
                const nDict2 = nStream2.dict || nStream2;

                // Extract rotation from /Matrix [a, b, c, d, e, f]
                const matrixRaw2 = nDict2.get(PDFName.of('Matrix'));
                if (matrixRaw2) {
                  const matrix2 = context.lookup(matrixRaw2) || matrixRaw2;
                  if (matrix2 && typeof matrix2.size === 'function' && matrix2.size() >= 4) {
                    const a2 = pdfNum(matrix2.get(0));
                    const b2 = pdfNum(matrix2.get(1));
                    if (a2 !== null && b2 !== null) {
                      colors.matrixAngle = Math.round(Math.atan2(b2, a2) * 180 / Math.PI * 100) / 100;
                    }
                  }
                }

                // Extract BBox - original unrotated dimensions
                const bboxRaw2 = nDict2.get(PDFName.of('BBox'));
                if (bboxRaw2) {
                  const bbox2 = context.lookup(bboxRaw2) || bboxRaw2;
                  if (bbox2 && typeof bbox2.size === 'function' && bbox2.size() >= 4) {
                    colors.bboxWidth = Math.abs(pdfNum(bbox2.get(2)) - pdfNum(bbox2.get(0)));
                    colors.bboxHeight = Math.abs(pdfNum(bbox2.get(3)) - pdfNum(bbox2.get(1)));
                    // Gedraaide rechthoek of ellips van de app (#1330): de
                    // halve rand om de hartlijn, zie vorm-rand-inzet.js.
                    if ((subtypeName === '/Square' || subtypeName === '/Circle') && colors.rotation !== undefined) {
                      const inzet = eigenBBoxInzet({
                        bbox: [0, 1, 2, 3].map((j) => pdfNum(bbox2.get(j))), rect: getallenUit(context, rect),
                        rd: colors.vormRd, lijndikte: colors.borderWidth,
                      });
                      if (inzet > 0) colors.vormBBoxInzet = inzet;
                    }
                  }
                }
              }
            }
          }
        }
      }

      if (subtypeName === '/Square' || subtypeName === '/Circle') await leesEldersGedraaid(context, annotDict, colors);
      if (subtypeName === '/Square' && colors.rotation === undefined) await leesVreemdeInzet(context, annotDict, colors);

      // Een lijn, polylijn, veelhoek of inktstreek die een ander programma
      // draaide zonder de punten te draaien (#1330): de transformatie naar
      // waar de appearance ze tekent (loader/vreemde-draaiing.js). Niet bij
      // een eigen draaiing (/OPS_Rotation): die punten staan al goed, behalve
      // van een veelhoek die daarna elders verder gedraaid is (#1439).
      if (['/Polygon', '/PolyLine', '/Ink', '/Line'].includes(subtypeName) && (colors.rotation === undefined || eldersVerderGedraaid(context, annotDict, subtypeName))) {
        try {
          const draaiing = await leesVreemdeDraaiing(context, annotDict, subtypeName, rect);
          if (draaiing) {
            colors.geometrieTransform = draaiing.matrix;
            // Met de klok mee, bovenop de hoek die de punten al hadden.
            if (colors.rotation !== undefined) colors.rotation = (((Math.round((colors.rotation - draaiing.hoek) * 100) / 100) % 360) + 360) % 360;
            else colors.vreemdeHoek = draaiing.hoek;
          }
        } catch (_) { /* geen draaiing */ }
      }
      // Een rechthoek of ellips van een ander programma met de hoek alleen in
      // /Rotate (#1330); een /Matrix-draaiing leest matrixAngle hierboven.
      if ((subtypeName === '/Square' || subtypeName === '/Circle') && colors.rotation === undefined) {
        const rot = pdfNum(context.lookup(annotDict.get(PDFName.of('Rotate'))) || annotDict.get(PDFName.of('Rotate')));
        if (Number.isFinite(rot) && rot % 360 !== 0) colors.annotRotate = rot;
      }

      // Convert absolute line-height (pt) to multiplier using font size
      if (colors.rawLineHeight) {
        // Get font size from DA string
        const daRawForLH = annotDict.get(PDFName.of('DA'));
        const daStrLH = daRawForLH?.toString?.() || '';
        const fsSizeMatch = daStrLH.match(/([\d.]+)\s+Tf/);
        const fsVal = fsSizeMatch ? parseFloat(fsSizeMatch[1]) : (colors.dsFontSize || 12);
        if (fsVal > 0) {
          const ratio = Math.round(colors.rawLineHeight / fsVal * 100) / 100;
          if (ratio >= 0.5 && ratio <= 5) colors.lineSpacing = ratio;
        }
        delete colors.rawLineHeight;
      }

      // Sleutels die het model niet kent, ruw bewaard voor de saver (#621).
      const ruw = leesRuweSleutels(context, annotDict);
      if (ruw) colors.pdfRaw = ruw;

      if (Object.keys(colors).length > 0) colorMap.set(key, colors);
      // Invoegteken en tekstmarkeringen ook op objectverwijzing, ook zonder
      // gegevens: markeringen op dezelfde woorden hebben dezelfde /Rect, en de
      // latere gaf anders haar /IT, /NM en /Subj aan de eerdere. Zie
      // extra-sleutel.js.
      const refSleutel = bronId ? `@ref:${bronId}` : null;
      if (refSleutel && TEKSTCORRECTIE_SOORTEN.has(subtypeName)) colorMap.set(refSleutel, colors);
      if (refSleutel) {
        const zelfde = perRect.get(key);
        if (zelfde) zelfde.push([refSleutel, colors]);
        else perRect.set(key, [[refSleutel, colors]]);
      }
    }
    // Ook elke andere annotatie die haar /Rect met een andere deelt, krijgt
    // haar gegevens op objectverwijzing: een reviewstatus, markering of
    // antwoord neemt de /Rect van zijn annotatie over en wiste zo de
    // draaiing, vulling en eigen sleutels van een rechthoek met een status
    // (#619).
    for (const zelfde of perRect.values()) {
      if (zelfde.length > 1) for (const [refSleutel, gegevens] of zelfde) colorMap.set(refSleutel, gegevens);
    }
  } catch (e) {
    console.warn('Failed to extract annotation colors:', e);
  }
  return colorMap;
}
