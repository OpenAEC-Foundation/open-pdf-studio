// DWFx naar PDF (#1367).
//
// Elk 2D-blad van een DWFx (een XPS-compatibele FixedPage) wordt een PDF-
// pagina met vectoren: paden met vulling en lijn, tekst als glyph-contouren
// (met onzichtbare tekst eronder zodat zoeken en selecteren werkt), en PNG- of
// JPEG-afbeeldingen. De paginamaat volgt Width/Height van de FixedPage (in
// 1/96 inch).
//
// Wat (nog) niet wordt nagebootst, met een benadering:
//  - verloopkleuren (Linear/RadialGradientBrush): de gemiddelde kleur;
//  - herhalende ImageBrush-tegels boven de 2500 per pad: de tegel een keer;
//  - VisualBrush en OpacityMask: weggelaten;
//  - afbeeldingen anders dan PNG en JPEG (TIFF, HD Photo): weggelaten;
//  - Canvas-doorzichtigheid werkt per element in plaats van als groep.
// Wat wordt weggelaten of benaderd staat in `waarschuwingen` van de uitkomst.
//
// Alleen pdf-lib en @pdf-lib/fontkit (beide MIT), zodat dit ook in de
// webversie mag meedraaien.

import { PDFDocument, PDFRawStream, StandardFonts } from 'pdf-lib';
import { openPakket, zoekBladen, losVerwijzingOp, kinderenMet, sleutelVan, ontsleutelFont } from './pakket.js';
import {
  getallen, leesMatrix, isEenheid, leesKleur, leesPadData, leesPathGeometry,
  omhullende, padOperatoren, g,
} from './geometrie.js';

const PX_NAAR_PT = 72 / 96;
const STANDAARD_BREEDTE = 816; // Letter, 8.5 x 11 inch, als een blad geen maat noemt
const STANDAARD_HOOGTE = 1056;

const STATISCH = /^\{\s*StaticResource\s+([^}\s]+)\s*\}$/;

// ── Bronnen (ResourceDictionary) ─────────────────────────────────────────────

async function leesWoordenboek(el, deel, pakket) {
  const kaart = new Map();
  if (!el) return kaart;
  // Een woordenboek op afstand: Source wijst naar een eigen onderdeel.
  if (el.attrs.Source) {
    const bron = losVerwijzingOp(deel, el.attrs.Source);
    const xml = bron ? await pakket.leesXml(bron) : null;
    if (xml) {
      const binnen = xml.naam === 'ResourceDictionary' ? xml : kinderenMet(xml, 'ResourceDictionary')[0];
      for (const [k, v] of await leesWoordenboek(binnen, bron, pakket)) kaart.set(k, v);
    }
  }
  for (const kind of el.kinderen) {
    const sleutel = sleutelVan(kind);
    if (sleutel) kaart.set(sleutel, { el: kind, deel });
  }
  return kaart;
}

async function bronnenVan(el, eigenschap, deel, pakket) {
  const houder = kinderenMet(el, eigenschap)[0];
  if (!houder) return null;
  const woordenboek = kinderenMet(houder, 'ResourceDictionary')[0];
  const kaart = await leesWoordenboek(woordenboek, deel, pakket);
  return kaart.size ? kaart : null;
}

function zoekBron(ctx, sleutel) {
  for (let i = ctx.bereik.length - 1; i >= 0; i--) {
    const v = ctx.bereik[i].get(sleutel);
    if (v) return v;
  }
  return null;
}

/**
 * Een eigenschap als attribuut of als eigenschapselement (<Path.Fill>...).
 * @returns {{tekst?: string, el?: object, deel: string}|null}
 */
function eigenschap(el, naam, ctx) {
  const attr = el.attrs[naam];
  if (attr != null) {
    const m = STATISCH.exec(attr.trim());
    if (m) {
      const bron = zoekBron(ctx, m[1]);
      return bron ? { el: bron.el, deel: bron.deel } : null;
    }
    return { tekst: attr, deel: ctx.deel };
  }
  const houder = kinderenMet(el, `${el.naam}.${naam}`)[0];
  const kind = houder?.kinderen[0];
  return kind ? { el: kind, deel: ctx.deel } : null;
}

function matrixVan(el, naam, ctx) {
  const e = eigenschap(el, naam, ctx);
  if (!e) return null;
  if (e.tekst != null) return leesMatrix(e.tekst);
  if (e.el?.naam === 'MatrixTransform') {
    const m = eigenschap(e.el, 'Matrix', ctx);
    return m?.tekst != null ? leesMatrix(m.tekst) : null;
  }
  return null;
}

function geometrieVan(el, naam, ctx) {
  const e = eigenschap(el, naam, ctx);
  if (!e) return null;
  if (e.tekst != null) return leesPadData(e.tekst);
  if (e.el?.naam === 'PathGeometry') return leesPathGeometry(e.el, (pg) => matrixVan(pg, 'Transform', ctx));
  return null;
}

function gemiddeldeVerloopkleur(el) {
  const stops = kinderenMet(kinderenMet(el, `${el.naam}.GradientStops`)[0] || el, 'GradientStop')
    .map((s) => leesKleur(s.attrs.Color)).filter(Boolean);
  if (!stops.length) return null;
  const som = [0, 0, 0];
  let alpha = 0;
  for (const s of stops) {
    for (let i = 0; i < 3; i++) som[i] += s.rgb[i];
    alpha += s.alpha;
  }
  return { rgb: som.map((v) => v / stops.length), alpha: alpha / stops.length };
}

/** Een kwast: { soort: 'kleur', rgb, alpha } | { soort: 'beeld', el, deel, alpha } | null */
function kwastVan(el, naam, ctx) {
  const e = eigenschap(el, naam, ctx);
  if (!e) return null;
  if (e.tekst != null) {
    const k = leesKleur(e.tekst);
    if (!k) {
      if (e.tekst.trim()) ctx.waarschuw('kleur');
      return null;
    }
    return { soort: 'kleur', ...k };
  }
  const k = e.el;
  const dekking = k.attrs.Opacity != null ? clamp01(Number(k.attrs.Opacity)) : 1;
  switch (k.naam) {
    case 'SolidColorBrush': {
      const kleur = leesKleur(k.attrs.Color);
      return kleur ? { soort: 'kleur', rgb: kleur.rgb, alpha: kleur.alpha * dekking } : null;
    }
    case 'ImageBrush':
      return { soort: 'beeld', el: k, deel: e.deel, alpha: dekking };
    case 'LinearGradientBrush':
    case 'RadialGradientBrush': {
      ctx.waarschuw('verloop');
      const kleur = gemiddeldeVerloopkleur(k);
      return kleur ? { soort: 'kleur', rgb: kleur.rgb, alpha: kleur.alpha * dekking } : null;
    }
    default:
      ctx.waarschuw('kwast');
      return null;
  }
}

function clamp01(v) {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1;
}

// ── Afbeeldingen ─────────────────────────────────────────────────────────────

/** DPI uit een PNG (pHYs) of JPEG (JFIF); 96 als het er niet in staat. */
export function beeldDpi(bytes) {
  const b = bytes;
  if (b[0] === 0x89 && b[1] === 0x50) {
    let p = 8;
    while (p + 12 <= b.length) {
      const len = ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
      const type = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]);
      if (type === 'pHYs' && len >= 9) {
        const d = p + 8;
        const x = ((b[d] << 24) | (b[d + 1] << 16) | (b[d + 2] << 8) | b[d + 3]) >>> 0;
        const y = ((b[d + 4] << 24) | (b[d + 5] << 16) | (b[d + 6] << 8) | b[d + 7]) >>> 0;
        if (b[d + 8] === 1 && x && y) return [x * 0.0254, y * 0.0254];
        return [96, 96];
      }
      if (type === 'IDAT' || type === 'IEND') break;
      p += 12 + len;
    }
    return [96, 96];
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    // APP0 'JFIF\0', eenheden 1 = dpi, 2 = dots per cm.
    if (b[2] === 0xff && b[3] === 0xe0 && b[6] === 0x4a && b[7] === 0x46 && b[8] === 0x49 && b[9] === 0x46) {
      const eenheid = b[13];
      const x = (b[14] << 8) | b[15];
      const y = (b[16] << 8) | b[17];
      if (x && y && eenheid === 1) return [x, y];
      if (x && y && eenheid === 2) return [x * 2.54, y * 2.54];
    }
  }
  return [96, 96];
}

/**
 * De opbouw van een PNG die ongewijzigd in een PDF kan: 8 bits grijs of RGB,
 * niet geïnterlinieerd, zonder doorzichtigheid. De IDAT-gegevens zijn dan al een
 * Flate-stroom met PNG-voorspellers, die een PDF-lezer zelf kan uitpakken.
 * Anders null (dan pakt pdf-lib de afbeelding uit en opnieuw in).
 */
export function pngDoorgeefbaar(b) {
  if (!(b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47)) return null;
  const lees32 = (p) => ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
  let p = 8;
  let kop = null;
  const idat = [];
  let totaal = 0;
  while (p + 12 <= b.length) {
    const len = lees32(p);
    const type = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]);
    const d = p + 8;
    if (d + len > b.length) return null;
    if (type === 'IHDR') {
      kop = { breedte: lees32(d), hoogte: lees32(d + 4), diepte: b[d + 8], soort: b[d + 9], interlace: b[d + 12] };
    } else if (type === 'tRNS' || type === 'PLTE') {
      return null;
    } else if (type === 'IDAT') {
      idat.push(b.subarray(d, d + len));
      totaal += len;
    } else if (type === 'IEND') {
      break;
    }
    p += 12 + len;
  }
  if (!kop || !idat.length || kop.diepte !== 8 || kop.interlace !== 0 || (kop.soort !== 0 && kop.soort !== 2)) return null;
  const data = new Uint8Array(totaal);
  let o = 0;
  for (const deelData of idat) { data.set(deelData, o); o += deelData.length; }
  return { ...kop, kleuren: kop.soort === 2 ? 3 : 1, data };
}

function bedPngIn(pdf, png) {
  const dict = pdf.context.obj({
    Type: 'XObject',
    Subtype: 'Image',
    Width: png.breedte,
    Height: png.hoogte,
    ColorSpace: png.kleuren === 3 ? 'DeviceRGB' : 'DeviceGray',
    BitsPerComponent: 8,
    Filter: 'FlateDecode',
    DecodeParms: { Predictor: 15, Colors: png.kleuren, BitsPerComponent: 8, Columns: png.breedte },
    Length: png.data.length,
  });
  const ref = pdf.context.register(PDFRawStream.of(dict, png.data));
  return { ref, width: png.breedte, height: png.hoogte };
}

async function laadBeeld(staat, deel) {
  if (staat.beelden.has(deel)) return staat.beelden.get(deel);
  const belofte = (async () => {
    const bytes = await staat.pakket.lees(deel);
    if (!bytes) return null;
    try {
      let beeld = null;
      const doorgeefbaar = pngDoorgeefbaar(bytes);
      // Ongewijzigd doorgeven scheelt bij grote tekeningen (honderden tegels) minuten.
      if (doorgeefbaar) beeld = bedPngIn(staat.pdf, doorgeefbaar);
      else if (bytes[0] === 0x89 && bytes[1] === 0x50) beeld = await staat.pdf.embedPng(bytes);
      else if (bytes[0] === 0xff && bytes[1] === 0xd8) beeld = await staat.pdf.embedJpg(bytes);
      if (!beeld) {
        staat.waarschuwingen.add('beeldformaat');
        return null;
      }
      return { beeld, dpi: beeldDpi(bytes) };
    } catch {
      staat.waarschuwingen.add('beeldformaat');
      return null;
    }
  })();
  staat.beelden.set(deel, belofte);
  return belofte;
}

// ── Fonts ────────────────────────────────────────────────────────────────────

let fontkitBelofte = null;
function laadFontkit() {
  fontkitBelofte ??= import('@pdf-lib/fontkit').then((m) => m.default || m);
  return fontkitBelofte;
}

async function laadFont(staat, uri, deel) {
  const index = /#(\d+)$/.exec(uri || '');
  const doel = losVerwijzingOp(deel, uri);
  if (!doel) return null;
  const sleutel = `${doel}#${index ? index[1] : ''}`;
  if (staat.fonts.has(sleutel)) return staat.fonts.get(sleutel);
  const belofte = (async () => {
    try {
      const ruw = await staat.pakket.lees(doel);
      if (!ruw) return null;
      const fontkit = await laadFontkit();
      let font = fontkit.create(ontsleutelFont(doel, ruw));
      if (font?.fonts) font = font.fonts[index ? Number(index[1]) : 0] || font.fonts[0];
      if (!font?.getGlyph) return null;
      return font;
    } catch {
      return null;
    }
  })();
  staat.fonts.set(sleutel, belofte);
  return belofte;
}

// ── Inhoudsstroom per pagina ─────────────────────────────────────────────────

class Pagina {
  constructor(staat, page) {
    this.staat = staat;
    this.page = page;
    this.ops = [];
    this.delen = [];
    this.gsNamen = new Map();
    this.beeldNamen = new Map();
    this.tekstFont = null;
  }

  gs(ca, CA) {
    const sleutel = `${g(ca)}/${g(CA)}`;
    if (!this.gsNamen.has(sleutel)) {
      const ctx = this.staat.pdf.context;
      const ref = ctx.register(ctx.obj({ Type: 'ExtGState', ca: Math.round(ca * 1000) / 1000, CA: Math.round(CA * 1000) / 1000 }));
      this.gsNamen.set(sleutel, this.page.node.newExtGState('GS', ref).toString());
    }
    return `${this.gsNamen.get(sleutel)} gs`;
  }

  beeldNaam(beeld) {
    if (!this.beeldNamen.has(beeld)) this.beeldNamen.set(beeld, this.page.node.newXObject('Im', beeld.ref).toString());
    return this.beeldNamen.get(beeld);
  }

  async helvetica() {
    if (!this.staat.helvetica) this.staat.helvetica = await this.staat.pdf.embedFont(StandardFonts.Helvetica);
    if (!this.tekstFont) this.tekstFont = this.page.node.newFontDictionary('F', this.staat.helvetica.ref).toString();
    return { font: this.staat.helvetica, naam: this.tekstFont };
  }

  /** Grote bladen: de operatoren tussentijds samenvoegen (in dezelfde array). */
  spoel() {
    if (this.ops.length < 50000) return;
    this.delen.push(this.ops.join('\n'));
    this.ops.length = 0;
  }

  sluitAf() {
    const ctx = this.staat.pdf.context;
    if (this.ops.length) this.delen.push(this.ops.join('\n'));
    const stroom = ctx.flateStream(this.delen.join('\n'));
    this.page.node.addContentStream(ctx.register(stroom));
  }
}

/** Achteraan toevoegen zonder spreiding: een pad kan honderdduizenden segmenten hebben. */
function voegToe(ops, lijst, slot) {
  for (let i = 0; i < lijst.length; i++) ops.push(lijst[i]);
  if (slot) ops.push(slot);
}

function cm(m) {
  return `${m.map(g).join(' ')} cm`;
}

/** Zet transformatie, uitsnede (Clip) en eigen Opacity voor een element. */
function begin(el, ctx, pagina) {
  const ops = pagina.ops;
  ops.push('q');
  const m = matrixVan(el, 'RenderTransform', ctx);
  if (m && !isEenheid(m)) ops.push(cm(m));
  const clip = geometrieVan(el, 'Clip', ctx);
  if (clip) {
    const pad = padOperatoren(clip.figuren);
    if (pad.length) voegToe(ops, pad, clip.evenOdd ? 'W* n' : 'W n');
    else ops.push('0 0 0 0 re W n');
  }
  if (kinderenMet(el, `${el.naam}.OpacityMask`).length || el.attrs.OpacityMask) ctx.waarschuw('opacitymask');
  const eigen = el.attrs.Opacity != null ? clamp01(Number(el.attrs.Opacity)) : 1;
  return { ...ctx, alpha: ctx.alpha * eigen };
}

function eind(pagina) {
  pagina.ops.push('Q');
}

async function tekenElement(el, ctx, pagina) {
  switch (el.naam) {
    case 'Canvas': return tekenCanvas(el, ctx, pagina);
    case 'Path': return tekenPad(el, ctx, pagina);
    case 'Glyphs': return tekenGlyphs(el, ctx, pagina);
    default: return undefined; // eigenschapselementen en onbekende elementen
  }
}

async function tekenKinderen(el, ctx, pagina) {
  for (const kind of el.kinderen) {
    if (kind.naam.includes('.')) continue;
    await tekenElement(kind, ctx, pagina);
    pagina.spoel();
  }
}

async function tekenCanvas(el, ctx, pagina) {
  const bronnen = await bronnenVan(el, 'Canvas.Resources', ctx.deel, pagina.staat.pakket);
  const binnen = bronnen ? { ...ctx, bereik: [...ctx.bereik, bronnen] } : ctx;
  const sub = begin(el, binnen, pagina);
  if (sub.alpha > 0) await tekenKinderen(el, sub, pagina);
  eind(pagina);
}

const KAPJES = { Flat: 0, Round: 1, Square: 2, Triangle: 1 };
const HOEKEN = { Miter: 0, Round: 1, Bevel: 2 };

async function tekenPad(el, ctx, pagina) {
  const geo = geometrieVan(el, 'Data', ctx);
  if (!geo || !geo.figuren.length) return;
  const vulling = kwastVan(el, 'Fill', ctx);
  const lijn = kwastVan(el, 'Stroke', ctx);
  if (!vulling && !lijn) return;
  const sub = begin(el, ctx, pagina);
  const ops = pagina.ops;
  try {
    if (sub.alpha <= 0) return;
    const vulKleur = vulling?.soort === 'kleur' && vulling.alpha > 0 ? vulling : null;
    const lijnKleur = lijn?.soort === 'kleur' && lijn.alpha > 0 ? lijn : null;
    if (vulling?.soort === 'beeld') await vulMetBeeld(vulling, geo, sub, pagina);
    if (lijn?.soort === 'beeld') ctx.waarschuw('kwast');

    const ca = vulKleur ? sub.alpha * vulKleur.alpha : 1;
    const CA = lijnKleur ? sub.alpha * lijnKleur.alpha : 1;
    if (ca < 1 || CA < 1) ops.push(pagina.gs(ca, CA));
    if (vulKleur) ops.push(`${vulKleur.rgb.map(g).join(' ')} rg`);
    if (lijnKleur) {
      ops.push(`${lijnKleur.rgb.map(g).join(' ')} RG`);
      const dikte = el.attrs.StrokeThickness != null ? Math.max(0, Number(el.attrs.StrokeThickness) || 0) : 1;
      ops.push(`${g(dikte)} w`);
      const kap = KAPJES[el.attrs.StrokeStartLineCap || el.attrs.StrokeEndLineCap] ?? 0;
      if (kap) ops.push(`${kap} J`);
      const hoek = HOEKEN[el.attrs.StrokeLineJoin] ?? 0;
      if (hoek) ops.push(`${hoek} j`);
      // XPS: verhouding tot de halve lijndikte; PDF: tot de hele.
      const miter = el.attrs.StrokeMiterLimit != null ? Number(el.attrs.StrokeMiterLimit) : 10;
      if (hoek === 0 && Number.isFinite(miter)) ops.push(`${g(Math.max(1, miter / 2))} M`);
      const streep = getallen(el.attrs.StrokeDashArray);
      if (streep.length && streep.some((v) => v > 0)) {
        const eenheid = dikte > 0 ? dikte : 1;
        const lijst = (streep.length % 2 ? [...streep, ...streep] : streep).map((v) => g(Math.max(0, v) * eenheid));
        const verschuiving = (Number(el.attrs.StrokeDashOffset) || 0) * eenheid;
        ops.push(`[${lijst.join(' ')}] ${g(verschuiving)} d`);
        const streepKap = KAPJES[el.attrs.StrokeDashCap];
        if (streepKap != null && streepKap !== kap) ops.push(`${streepKap} J`);
      }
    }

    const allesGevuld = geo.figuren.every((f) => f.gevuld);
    const allesGetekend = geo.figuren.every((f) => f.segmenten.every((s) => s.getekend !== false));
    if (vulKleur && lijnKleur && allesGevuld && allesGetekend && geo.figuren.every((f) => f.gesloten)) {
      voegToe(ops, padOperatoren(geo.figuren), geo.evenOdd ? 'B*' : 'B');
      return;
    }
    if (vulKleur) {
      const pad = padOperatoren(geo.figuren, { alleenGevuld: true });
      if (pad.length) voegToe(ops, pad, geo.evenOdd ? 'f*' : 'f');
    }
    if (lijnKleur) voegToe(ops, padOperatoren(geo.figuren, { voorLijn: true }), 'S');
  } finally {
    eind(pagina);
  }
}

function rechthoek(tekst) {
  const r = getallen(tekst);
  return r.length >= 4 ? r.slice(0, 4) : null;
}

async function vulMetBeeld(kwast, geo, ctx, pagina) {
  const k = kwast.el;
  const bron = losVerwijzingOp(kwast.deel, k.attrs.ImageSource);
  const geladen = bron ? await laadBeeld(pagina.staat, bron) : null;
  if (!geladen) return;
  const { beeld, dpi } = geladen;
  const natB = (beeld.width * 96) / dpi[0];
  const natH = (beeld.height * 96) / dpi[1];
  let vb = rechthoek(k.attrs.Viewbox) || [0, 0, natB, natH];
  let vp = rechthoek(k.attrs.Viewport);
  if (k.attrs.ViewboxUnits === 'RelativeToBoundingBox') vb = [vb[0] * natB, vb[1] * natH, vb[2] * natB, vb[3] * natH];
  if (!vp || k.attrs.ViewportUnits === 'RelativeToBoundingBox') {
    const box = omhullende(geo.figuren);
    if (!box) return;
    const [x0, y0, x1, y1] = box;
    const r = vp || [0, 0, 1, 1];
    vp = [x0 + r[0] * (x1 - x0), y0 + r[1] * (y1 - y0), r[2] * (x1 - x0), r[3] * (y1 - y0)];
  }
  if (!vb[2] || !vb[3] || !vp[2] || !vp[3]) return;
  const sx = vp[2] / vb[2];
  const sy = vp[3] / vb[3];
  const x = vp[0] - vb[0] * sx;
  const y = vp[1] - vb[1] * sy;
  const b = natB * sx;
  const h = natH * sy;
  const t = matrixVan(k, 'Transform', ctx);
  const tegels = tegelPosities(k.attrs.TileMode, vp, geo.figuren, t);
  if (tegels.ingekort) ctx.waarschuw('tegels');
  const ops = pagina.ops;
  ops.push('q');
  const pad = padOperatoren(geo.figuren, { alleenGevuld: true });
  if (pad.length) voegToe(ops, pad, geo.evenOdd ? 'W* n' : 'W n');
  if (t && !isEenheid(t)) ops.push(cm(t));
  const alpha = ctx.alpha * kwast.alpha;
  if (alpha < 1) ops.push(pagina.gs(alpha, alpha));
  const naam = pagina.beeldNaam(beeld);
  for (const [i, j, spiegel] of tegels.lijst) {
    // Elke tegel tekent alleen binnen zijn eigen Viewport-vak (ook bij TileMode None).
    const tx = vp[0] + i * vp[2];
    const ty = vp[1] + j * vp[3];
    ops.push('q', `${g(tx)} ${g(ty)} ${g(vp[2])} ${g(vp[3])} re W n`);
    if (spiegel) ops.push(cm(spiegel(tx, ty)));
    // De pagina staat met y omlaag: het beeld moet dus gespiegeld geplaatst.
    ops.push(cm([b, 0, 0, -h, x + i * vp[2], y + j * vp[3] + h]), `${naam} Do`, 'Q');
  }
  ops.push('Q');
}

// Meer tegels dan dit wordt niet herhaald (de tegel komt dan een keer).
const MAX_TEGELS = 2500;

/**
 * Welke tegels van een ImageBrush het pad bedekken, als [i, j, spiegel] met de
 * tegel op Viewport + (i, j) maal de Viewport-maat in de ruimte van de kwast.
 * TileMode FlipX/FlipY/FlipXY spiegelt de oneven tegels; `spiegel(tx, ty)` geeft
 * dan de matrix die de tegel om zijn eigen midden spiegelt. Het pad (in de
 * ruimte van het element) gaat met de inverse van de kwast-Transform naar de
 * ruimte van de kwast.
 */
export function tegelPosities(modus, vp, figuren, t) {
  const een = { lijst: [[0, 0, null]], ingekort: false };
  if (!modus || modus === 'None') return een;
  const box = omhullende(figuren);
  if (!box) return een;
  const m = t || [1, 0, 0, 1, 0, 0];
  const det = m[0] * m[3] - m[1] * m[2];
  if (!det) return een;
  const inv = [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
  const hoeken = [[box[0], box[1]], [box[2], box[1]], [box[0], box[3]], [box[2], box[3]]]
    .map(([px, py]) => [inv[0] * px + inv[2] * py + inv[4], inv[1] * px + inv[3] * py + inv[5]]);
  const xs = hoeken.map((p) => p[0]);
  const ys = hoeken.map((p) => p[1]);
  // Een kleine marge tegen afrondingsfouten op de randen van tegels.
  const eps = 1e-9;
  const i0 = Math.floor((Math.min(...xs) - vp[0]) / vp[2] + eps);
  const i1 = Math.ceil((Math.max(...xs) - vp[0]) / vp[2] - eps) - 1;
  const j0 = Math.floor((Math.min(...ys) - vp[1]) / vp[3] + eps);
  const j1 = Math.ceil((Math.max(...ys) - vp[1]) / vp[3] - eps) - 1;
  if (!Number.isFinite(i0 + i1 + j0 + j1) || i1 < i0 || j1 < j0) return een;
  if ((i1 - i0 + 1) * (j1 - j0 + 1) > MAX_TEGELS) return { lijst: [[0, 0, null]], ingekort: true };
  const flipX = modus === 'FlipX' || modus === 'FlipXY';
  const flipY = modus === 'FlipY' || modus === 'FlipXY';
  const lijst = [];
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const sxi = flipX && Math.abs(i) % 2 === 1;
      const syj = flipY && Math.abs(j) % 2 === 1;
      const spiegel = sxi || syj
        ? (tx, ty) => [sxi ? -1 : 1, 0, 0, syj ? -1 : 1, sxi ? 2 * tx + vp[2] : 0, syj ? 2 * ty + vp[3] : 0]
        : null;
      lijst.push([i, j, spiegel]);
    }
  }
  return { lijst, ingekort: false };
}

// ── Tekst ────────────────────────────────────────────────────────────────────

/**
 * De glyphs van een Glyphs-element: index (of null), voortgang, verschuiving
 * (in eenheden van 1/100 em, zoals in Indices) en het teken.
 */
export function leesGlyphIndices(indices, unicode) {
  let tekens = String(unicode || '');
  if (tekens.startsWith('{}')) tekens = tekens.slice(2);
  const glyphs = [];
  let ui = 0;
  let clusterRest = 0;
  const num = (v) => (v != null && v.trim() !== '' ? Number(v) : null);
  const items = indices ? String(indices).split(';') : [];
  for (const item of items) {
    let rest = item.trim();
    const cluster = /^\((\d+)(?::(\d+))?\)/.exec(rest);
    if (cluster) rest = rest.slice(cluster[0].length);
    const velden = rest.split(',');
    let teken = null;
    let tekst = '';
    if (cluster) {
      // Een cluster: zoveel tekens horen bij zoveel glyphs; de eerste glyph
      // draagt de tekens.
      const eenheden = Number(cluster[1]);
      teken = ui < tekens.length ? tekens.codePointAt(ui) : null;
      tekst = tekens.slice(ui, ui + eenheden);
      ui += eenheden;
      clusterRest = Math.max(0, (cluster[2] != null ? Number(cluster[2]) : 1) - 1);
    } else if (clusterRest > 0) {
      clusterRest--;
    } else if (ui < tekens.length) {
      teken = tekens.codePointAt(ui);
      tekst = String.fromCodePoint(teken);
      ui += teken > 0xffff ? 2 : 1;
    }
    glyphs.push({ index: num(velden[0]), voortgang: num(velden[1]), u: num(velden[2]) || 0, v: num(velden[3]) || 0, teken, tekst });
  }
  // Meer tekens dan Indices-items: de rest met standaardwaarden.
  while (ui < tekens.length) {
    const cp = tekens.codePointAt(ui);
    glyphs.push({ index: null, voortgang: null, u: 0, v: 0, teken: cp, tekst: String.fromCodePoint(cp) });
    ui += cp > 0xffff ? 2 : 1;
  }
  return glyphs;
}

function veiligeTekst(font, tekst) {
  let uit = '';
  for (const ch of tekst) {
    try {
      font.encodeText(ch);
      uit += ch;
    } catch {
      uit += '?';
    }
  }
  return uit;
}

function glyphPad(glyph, schaal, x, y, schuin, ops) {
  const cmds = glyph?.path?.commands;
  if (!cmds?.length) return false;
  const t = (gx, gy) => `${g(x + gx * schaal + gy * schaal * schuin)} ${g(y - gy * schaal)}`;
  let huidig = [0, 0];
  for (const c of cmds) {
    const a = c.args;
    switch (c.command) {
      case 'moveTo': ops.push(`${t(a[0], a[1])} m`); huidig = [a[0], a[1]]; break;
      case 'lineTo': ops.push(`${t(a[0], a[1])} l`); huidig = [a[0], a[1]]; break;
      case 'quadraticCurveTo': {
        const c1 = [huidig[0] + (2 / 3) * (a[0] - huidig[0]), huidig[1] + (2 / 3) * (a[1] - huidig[1])];
        const c2 = [a[2] + (2 / 3) * (a[0] - a[2]), a[3] + (2 / 3) * (a[1] - a[3])];
        ops.push(`${t(c1[0], c1[1])} ${t(c2[0], c2[1])} ${t(a[2], a[3])} c`);
        huidig = [a[2], a[3]];
        break;
      }
      case 'bezierCurveTo': ops.push(`${t(a[0], a[1])} ${t(a[2], a[3])} ${t(a[4], a[5])} c`); huidig = [a[4], a[5]]; break;
      case 'closePath': ops.push('h'); break;
      default: break;
    }
  }
  return true;
}

/**
 * True als een ingebed font geen enkel teken van de tekst bevat en het blad
 * ook geen glyph-nummers geeft. Sommige bladen bevatten uitgeklede fonts met
 * alleen het blokje voor een ontbrekend teken; dan is zichtbare tekst in een
 * standaardfont leesbaarder dan een rij blokjes.
 */
export function fontMistTekens(font, glyphs) {
  let tekens = 0;
  for (const gl of glyphs) {
    if (gl.index != null) return false;
    if (gl.teken == null || /\s/.test(String.fromCodePoint(gl.teken))) continue;
    tekens++;
    let heeft = false;
    try { heeft = font.hasGlyphForCodePoint(gl.teken); } catch { heeft = false; }
    if (heeft) return false;
  }
  return tekens > 0;
}

async function tekenGlyphs(el, ctx, pagina) {
  const grootte = Number(el.attrs.FontRenderingEmSize);
  if (!Number.isFinite(grootte) || grootte <= 0) return;
  const kwast = kwastVan(el, 'Fill', ctx);
  if (kwast?.soort !== 'kleur' || kwast.alpha <= 0) {
    if (kwast?.soort === 'beeld') ctx.waarschuw('kwast');
    return;
  }
  const glyphs = leesGlyphIndices(el.attrs.Indices, el.attrs.UnicodeString);
  if (!glyphs.length) return;
  const font = el.attrs.FontUri ? await laadFont(pagina.staat, el.attrs.FontUri, ctx.deel) : null;
  const ox = Number(el.attrs.OriginX) || 0;
  const oy = Number(el.attrs.OriginY) || 0;
  const rtl = (Number(el.attrs.BidiLevel) || 0) % 2 === 1;
  const simulatie = el.attrs.StyleSimulations || '';
  const schuin = /Italic/.test(simulatie) ? 0.2 : 0;
  const vet = /Bold/.test(simulatie);

  const sub = begin(el, ctx, pagina);
  const ops = pagina.ops;
  try {
    if (sub.alpha <= 0) return;
    const alpha = sub.alpha * kwast.alpha;
    if (alpha < 1) ops.push(pagina.gs(alpha, alpha));
    const kleur = kwast.rgb.map(g).join(' ');
    ops.push(`${kleur} rg`);
    const tekst = glyphs.map((gl) => gl.tekst).join('');

    if (!font || fontMistTekens(font, glyphs)) {
      // Geen bruikbaar font: zichtbare tekst in een standaardfont.
      if (!tekst.trim()) return;
      ctx.waarschuw('font');
      const { font: helv, naam } = await pagina.helvetica();
      const veilig = veiligeTekst(helv, tekst);
      const breedte = helv.widthOfTextAtSize(veilig, grootte);
      const gewenst = glyphs.every((gl) => gl.voortgang != null)
        ? glyphs.reduce((s, gl) => s + (gl.voortgang * grootte) / 100, 0) : breedte;
      const tz = breedte > 0 && gewenst > 0 ? (100 * gewenst) / breedte : 100;
      ops.push('BT', `${naam} ${g(grootte)} Tf`);
      if (Math.abs(tz - 100) > 0.5) ops.push(`${g(tz)} Tz`);
      ops.push(`1 0 ${g(schuin)} -1 ${g(rtl ? ox - gewenst : ox)} ${g(oy)} Tm`, `${helv.encodeText(veilig).toString()} Tj`, 'ET');
      return;
    }

    // Glyph-contouren: precies zoals het blad ze plaatst.
    const schaal = grootte / (font.unitsPerEm || 1000);
    let x = ox;
    const pad = [];
    for (const gl of glyphs) {
      let glyph = null;
      try {
        glyph = gl.index != null ? font.getGlyph(gl.index) : (gl.teken != null ? font.glyphForCodePoint(gl.teken) : null);
      } catch { glyph = null; }
      const voortgang = gl.voortgang != null ? (gl.voortgang * grootte) / 100 : (glyph?.advanceWidth || 0) * schaal;
      if (rtl) x -= voortgang;
      const gx = x + (gl.u * grootte) / 100;
      const gy = oy - (gl.v * grootte) / 100;
      if (glyph) glyphPad(glyph, schaal, gx, gy, schuin, pad);
      if (!rtl) x += voortgang;
    }
    if (pad.length) {
      voegToe(ops, pad);
      if (vet) ops.push(`${kleur} RG`, `${g(grootte / 40)} w`, '1 j', 'B');
      else ops.push('f');
    }

    // Onzichtbare tekst erboven, zodat zoeken en selecteren werkt.
    if (tekst.trim()) {
      const { font: helv, naam } = await pagina.helvetica();
      const veilig = veiligeTekst(helv, tekst);
      const breedte = helv.widthOfTextAtSize(veilig, grootte);
      const gewenst = Math.abs(x - ox);
      const tz = breedte > 0 && gewenst > 0 ? (100 * gewenst) / breedte : 100;
      ops.push('BT', '3 Tr', `${naam} ${g(grootte)} Tf`);
      if (Math.abs(tz - 100) > 0.5) ops.push(`${g(tz)} Tz`);
      ops.push(`1 0 0 -1 ${g(Math.min(ox, x))} ${g(oy)} Tm`, `${helv.encodeText(veilig).toString()} Tj`, 'ET');
    }
  } finally {
    eind(pagina);
  }
}

// ── Het geheel ───────────────────────────────────────────────────────────────

/**
 * Zet een DWFx-pakket om naar een PDF.
 * @param {Uint8Array|ArrayBuffer} bytes
 * @param {{titel?: string}} [opties]
 * @returns {Promise<{pdfBytes: Uint8Array, paginas: Array<{breedtePt: number, hoogtePt: number}>, waarschuwingen: string[]}>}
 */
export async function dwfxNaarPdf(bytes, { titel } = {}) {
  const pakket = openPakket(bytes);
  const bladen = await zoekBladen(pakket);
  if (!bladen.length) throw new Error('NO_SHEETS');
  const pdf = await PDFDocument.create();
  if (titel) pdf.setTitle(titel);
  pdf.setCreator('Open PDF Studio');
  pdf.setProducer('Open PDF Studio');
  const staat = {
    pakket, pdf, beelden: new Map(), fonts: new Map(), helvetica: null, waarschuwingen: new Set(),
  };
  const paginas = [];
  for (const blad of bladen) {
    // Tussen de bladen de app even laten tekenen, zodat het venster bij grote
    // sets niet vastloopt.
    await new Promise((klaar) => setTimeout(klaar, 0));
    const xml = await pakket.leesXml(blad.deel);
    if (!xml || xml.naam !== 'FixedPage') continue;
    const breedte = Number(xml.attrs.Width) || blad.breedte || STANDAARD_BREEDTE;
    const hoogte = Number(xml.attrs.Height) || blad.hoogte || STANDAARD_HOOGTE;
    const breedtePt = breedte * PX_NAAR_PT;
    const hoogtePt = hoogte * PX_NAAR_PT;
    const page = pdf.addPage([breedtePt, hoogtePt]);
    const pagina = new Pagina(staat, page);
    const bronnen = await bronnenVan(xml, 'FixedPage.Resources', blad.deel, pakket);
    const ctx = {
      deel: blad.deel,
      bereik: bronnen ? [bronnen] : [],
      alpha: 1,
      waarschuw: (code) => staat.waarschuwingen.add(code),
    };
    // Van 1/96 inch met y omlaag naar PDF-punten met y omhoog.
    pagina.ops.push(cm([PX_NAAR_PT, 0, 0, -PX_NAAR_PT, 0, hoogtePt]));
    await tekenKinderen(xml, ctx, pagina);
    pagina.sluitAf();
    paginas.push({ breedtePt, hoogtePt });
  }
  if (!paginas.length) throw new Error('NO_SHEETS');
  const pdfBytes = await pdf.save();
  return { pdfBytes, paginas, waarschuwingen: [...staat.waarschuwingen] };
}

