// PDF to IFCX (#876, beta): builds an IFCX document (IFC5 alpha, JSON) from a
// PDF — one sheet node per page with drawing, text and raster layers, and the
// annotations of the app on a layer of their own. It uses the names of the
// shared OpenAEC IFCX schema (ifcx-schema.js). The design, the mapping and
// what is lossy are in docs/ifcx-export.md.
//
// Pure (pdf-lib, no app state), so it runs under node --test. The app glue
// (dialog, save dialog, menu, MCP) is in ifcx-export.js.
//
// Memory: pages are read one at a time; the nodes of a page are serialised
// to JSON as soon as the page is done, so only the text of the output and one
// page of geometry are in memory together.

import { leesPaginaInhoud, bladKader, ocgStand, STANDAARD_LIMIETEN } from './ifcx-inhoud.js';
import { zetAfbeeldingOm } from './ifcx-afbeelding.js';
import { SCHEMA_URI, SHARED_SCHEMAS, fileSchemas } from './ifcx-schema.js';
import {
  ifcEntityFor, zonderLeeg, annotatieInfo, leiders, statusGeschiedenis, isOpmerking, opmerking,
  meting, schaalMarkering, telGroepInfo, kolomWaarden, afwijkingen,
} from './ifcx-markeringen.js';
import { zonderPrijzenVoorExport } from './ifcx-prijzen.js';
import { schaalTekst } from './cad-export-logica.js';

export const IFCX_VERSIE = 'ifcx_alpha';
export const DATA_VERSIE = '0.1.0';
/** The one import: the release of the shared schema, with IFC and USD in it. */
export const IMPORTS = Object.freeze([SCHEMA_URI]);
/** Attribute namespaces that come from upstream, through the imported release. */
export const GEIMPORTEERDE_NAMESPACES = Object.freeze(['bsi::ifc::', 'usd::']);

/** One point (1/72 inch) in metres. */
export const PT_M = 0.0254 / 72;
/** Gap between sheets laid out side by side, in metres of the composed model. */
const BLAD_TUSSENRUIMTE = 0.05;

export const STANDAARD_OPTIES = Object.freeze({
  raster: true,
  tekst: true,
  annotaties: true,
  limieten: STANDAARD_LIMIETEN,
  maxBeeldBytes: 16 * 1024 * 1024,   // one image, encoded
  maxRasterBytes: 96 * 1024 * 1024,  // all images together, encoded
  // false: only the frame of each page and its markups, not the page content
  // (the IFC report, which embeds the PDF itself).
  inhoud: true,
  // Prices, amounts and confidential columns go along only when asked.
  prijzen: false,
  // The whole file, in characters of JSON. A heavy CAD page gives ~13 MB; the
  // text of the file is one string, and a JS string cannot grow past ~512 M
  // characters (the export then failed with "Invalid string length" after a
  // long wait). Once the file is this large, the remaining pages are left out
  // and reported. One more page (paths, text and the raster budget) still fits.
  maxDocumentTekens: 320 * 1024 * 1024,
});

const IFC_KLASSE_URI = 'https://identifier.buildingsmart.org/uri/buildingsmart/ifc/4.3/class/';

// ── Helpers ──

const r6 = (v) => Math.round(v * 1e6) / 1e6;
const m = (pt) => r6(pt * PT_M);
const p3 = (p) => [m(p[0]), m(p[1]), 0];

function klasse(code) {
  return { code, uri: IFC_KLASSE_URI + code };
}

/** 4x4 transform (row vectors, translation in the last row) as USD writes it. */
function transformatie({ schaal = 1, hoekGraden = 0, tx = 0, ty = 0 }) {
  const a = hoekGraden * Math.PI / 180;
  const c = r6(Math.cos(a) * schaal), s = r6(Math.sin(a) * schaal);
  return [[c, s, 0, 0], [-s, c, 0, 0], [0, 0, r6(schaal), 0], [r6(tx), r6(ty), 0, 1]];
}

/**
 * Unique node paths in UUID form: a random (or seeded) prefix per export
 * and a counter, so paths are unique without a UUID generator per node.
 */
export function padMaker(zaad = null) {
  const hex = (n) => {
    let s = '';
    for (let i = 0; i < n; i++) s += Math.floor(Math.random() * 16).toString(16);
    return s;
  };
  const prefix = zaad
    ? String(zaad).replace(/[^0-9a-f]/gi, '').toLowerCase().padEnd(19, '0').slice(0, 19)
    : hex(19);
  // 8-4-4-4-12, version nibble 4 and variant 8.
  const vast = `${prefix.slice(0, 8)}-${prefix.slice(8, 12)}-4${prefix.slice(12, 15)}-8${prefix.slice(15, 18)}`;
  let teller = 0;
  return () => `${vast}-${(++teller).toString(16).padStart(12, '0')}`;
}

function naamSleutel(prefix, i, breedte = 6) {
  return `${prefix}-${String(i).padStart(breedte, '0')}`;
}

// ── Annotations ──

/** Point of the app (top-left, y down) on the sheet, in metres of paper. */
const opBlad = (hoogtePt) => (x, y) => [m(x), m(hoogtePt - y), 0];

function annotatieGeometrie(ann, hoogtePt) {
  const P = opBlad(hoogtePt);
  const lijst = (pts) => (Array.isArray(pts) ? pts.filter((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y)) : []);
  const gesloten = ['polygon', 'cloud', 'measureArea', 'filledArea', 'measurePerimeter'].includes(ann.type);
  let punten = null;
  const pts = lijst(ann.points).length ? lijst(ann.points)
    : lijst(ann.path).length ? lijst(ann.path)
      : ann.type === 'measureAngle' ? lijst([ann.point1, ann.vertex, ann.point2]) : [];
  if (pts.length >= 2) {
    punten = pts.map((p) => P(p.x, p.y));
    if (gesloten) punten.push(punten[0]);
  } else if ([ann.startX, ann.startY, ann.endX, ann.endY].every(Number.isFinite)) {
    punten = [P(ann.startX, ann.startY), P(ann.endX, ann.endY)];
  } else if ([ann.x, ann.y, ann.width, ann.height].every(Number.isFinite) && ann.width > 0 && ann.height > 0) {
    const cx = ann.x + ann.width / 2, cy = ann.y + ann.height / 2;
    const rad = (Number(ann.rotation) || 0) * Math.PI / 180;
    const draai = (x, y) => {
      const dx = x - cx, dy = y - cy;
      return P(cx + dx * Math.cos(rad) - dy * Math.sin(rad), cy + dx * Math.sin(rad) + dy * Math.cos(rad));
    };
    if (ann.type === 'circle') {
      punten = [];
      for (let i = 0; i <= 32; i++) {
        const t = i / 32 * 2 * Math.PI;
        punten.push(draai(cx + Math.cos(t) * ann.width / 2, cy + Math.sin(t) * ann.height / 2));
      }
    } else {
      const { x, y, width: w, height: h } = ann;
      punten = [draai(x, y), draai(x + w, y), draai(x + w, y + h), draai(x, y + h), draai(x, y)];
    }
  }
  if (punten) return { 'usd::usdgeom::basiscurves': { points: punten } };
  if (Number.isFinite(ann.x) && Number.isFinite(ann.y)) {
    return { 'usd::xformop': { transform: transformatie({ tx: m(ann.x), ty: m(hoogtePt - ann.y) }) } };
  }
  return {};
}

/**
 * The attributes of one markup node: the IFC class (ifc-entity.js), the
 * markup itself, its leaders, review status and remark, its scale, and the
 * geometry on the sheet. What needs nodes of its own (quantities, count
 * groups, items) is added by the writer.
 * @param {{bladzijde?:number, tijd?:string}} [o]
 */
export function annotatieAttributen(ann, hoogtePt, laagNaam = null, o = {}) {
  const e = ifcEntityFor(ann);
  const P = opBlad(hoogtePt);
  const attributen = {
    'bsi::ifc::class': klasse(e.class || 'IfcAnnotation'),
    'openaec::pdf::annotation': annotatieInfo(ann, e, laagNaam, m, P),
    ...annotatieGeometrie(ann, hoogtePt),
  };
  const lijnen = leiders(ann, P);
  if (lijnen) attributen['openaec::pdf::leaders'] = lijnen;
  const historie = statusGeschiedenis(ann);
  if (historie) attributen['openaec::pdf::statusHistory'] = historie;
  if (isOpmerking(ann)) {
    attributen['openaec::issue'] = opmerking(ann, { bladzijde: o.bladzijde ?? ann.page ?? 1, hoogtePt, tijd: o.tijd || new Date().toISOString() });
  }
  const schaal = schaalMarkering(ann);
  if (schaal) attributen['openaec::pdf::scale'] = schaal;
  return attributen;
}

// ── Writer ──

/** Collects nodes; a page's nodes are serialised as soon as they are added. */
export class IfcxSchrijver {
  constructor({ bron = null, paginaAantal = 0, tijd = new Date().toISOString(), zaad = null, opties = {} } = {}) {
    this.opties = { ...STANDAARD_OPTIES, ...opties, limieten: { ...STANDAARD_LIMIETEN, ...(opties.limieten || {}) } };
    this.nieuwPad = padMaker(zaad);
    this.tijd = tijd;
    this.bron = bron;
    this.paginaAantal = paginaAantal;
    this.stukken = [];
    this.wortel = this.nieuwPad();
    this.bladen = {};
    this.paginas = [];
    this.stijlen = new Map();
    this.beelden = new Map();
    this.rasterBytes = 0;
    this.offsetX = 0;
    this.waarschuwingen = [];
    this.tellingen = { sheets: 0, paths: 0, texts: 0, images: 0, annotations: 0 };
    this.klassen = new Map();
    this.telGroepen = new Map();
    // The item list of the document and the node path of each item.
    this.posten = null;
    this.postPaden = new Map();
    this.schaalOp = null;
    this.pdfBestand = null;
    // Characters of JSON written so far (with the separating commas).
    this.tekens = 0;
  }

  knoop(knoop) {
    const json = JSON.stringify(knoop);
    this.stukken.push(json);
    this.tekens += json.length + 1;
    return knoop.path;
  }

  stijl(sleutel, attributen) {
    let pad = this.stijlen.get(sleutel);
    if (!pad) {
      pad = this.knoop({ path: this.nieuwPad(), attributes: attributen });
      this.stijlen.set(sleutel, pad);
    }
    return pad;
  }

  lijnStijl(pad, fill) {
    const kleur = fill ? pad.vulKleur : pad.lijnKleur;
    const stijl = {
      stroke: fill ? undefined : (pad.lijnKleur || undefined),
      fill: fill ? (pad.vulKleur || undefined) : undefined,
      lineWidth: fill ? 0 : m(pad.lijnBreedte),
      dashed: !fill && !!pad.gestippeld,
      fillRule: fill ? (pad.evenOdd ? 'evenodd' : 'nonzero') : undefined,
    };
    const attributen = {
      'bsi::ifc::class': klasse('IfcAnnotation'),
      'openaec::pdf::style': JSON.parse(JSON.stringify(stijl)),
    };
    if (kleur) attributen['bsi::ifc::presentation::diffuseColor'] = kleur;
    return this.stijl(JSON.stringify(attributen), attributen);
  }

  /** A layer node with its children; returns its path. */
  laag(soort, naam, bron, kinderen, zichtbaar = true) {
    const attributen = { 'openaec::pdf::layer': { kind: soort, name: naam, source: bron } };
    if (!zichtbaar) attributen['usd::usdgeom::visibility'] = { visibility: 'invisible' };
    return this.knoop({ path: this.nieuwPad(), children: kinderen, attributes: attributen });
  }

  /**
   * Groups children per PDF layer (OCG): without layers the children stay
   * direct; with layers each OCG gets a group node, with its visibility.
   */
  perOcg(items, ocgUit, soort) {
    const heeftOcg = items.some((it) => it.ocg);
    if (!heeftOcg) return Object.fromEntries(items.map((it) => [it.naam, it.pad]));
    const groepen = new Map();
    for (const it of items) {
      const k = it.ocg || '';
      if (!groepen.has(k)) groepen.set(k, {});
      groepen.get(k)[it.naam] = it.pad;
    }
    const kinderen = {};
    let i = 0;
    for (const [ocg, kids] of groepen) {
      i++;
      kinderen[naamSleutel('pdf-layer', i, 3)] = ocg
        ? this.laag(soort, ocg, 'pdf-ocg', kids, !ocgUit.has(ocg))
        : this.laag(soort, '', 'pdf-content', kids);
    }
    return kinderen;
  }

  /**
   * Adds one sheet.
   * @param {{nummer:number, label?:string|null, schaal?:number|null, inhoud:object,
   *   beelden?:Map<string,object>, annotaties?:object[], annotatieLagen?:object[], ocgUit?:Set<string>}} blad
   */
  voegBladToe(blad) {
    const { inhoud } = blad;
    const kader = inhoud.kader;
    const ocgUit = blad.ocgUit || new Set();
    const kinderen = {};

    // Drawing: one node per stroked subpath, one mesh node per filled path.
    const tekening = [];
    let n = 0;
    for (const pad of inhoud.paden) {
      if (pad.fill) {
        const punten = [];
        const indices = [];
        const tellen = [];
        for (const sp of pad.subpaden) {
          const pts = sp.punten.length > 2 && sp.punten[0][0] === sp.punten.at(-1)[0] && sp.punten[0][1] === sp.punten.at(-1)[1]
            ? sp.punten.slice(0, -1) : sp.punten;
          if (pts.length < 3) continue;
          tellen.push(pts.length);
          for (const p of pts) { indices.push(punten.length); punten.push(p3(p)); }
        }
        if (tellen.length) {
          tekening.push({
            naam: naamSleutel('fill', ++n), ocg: pad.ocg,
            pad: this.knoop({
              path: this.nieuwPad(),
              inherits: { style: this.lijnStijl(pad, true) },
              attributes: { 'usd::usdgeom::mesh': { points: punten, faceVertexIndices: indices, faceVertexCounts: tellen } },
            }),
          });
        }
      }
      if (pad.stroke) {
        const stijl = this.lijnStijl(pad, false);
        for (const sp of pad.subpaden) {
          const punten = sp.punten.map(p3);
          if (sp.gesloten) punten.push(punten[0]);
          tekening.push({
            naam: naamSleutel('path', ++n), ocg: pad.ocg,
            pad: this.knoop({ path: this.nieuwPad(), inherits: { style: stijl }, attributes: { 'usd::usdgeom::basiscurves': { points: punten } } }),
          });
        }
      }
    }
    this.tellingen.paths += tekening.length;
    if (tekening.length) kinderen.drawing = this.laag('drawing', 'Drawing', 'pdf-content', this.perOcg(tekening, ocgUit, 'drawing'));

    // Text runs.
    const teksten = [];
    if (this.opties.tekst) {
      inhoud.teksten.forEach((t, i) => {
        const attributen = { 'bsi::ifc::class': klasse('IfcAnnotation') };
        if (t.kleur) attributen['bsi::ifc::presentation::diffuseColor'] = t.kleur;
        const stijl = this.stijl(JSON.stringify(attributen), attributen);
        teksten.push({
          naam: naamSleutel('text', i + 1), ocg: t.ocg,
          pad: this.knoop({
            path: this.nieuwPad(),
            inherits: { style: stijl },
            attributes: {
              'openaec::pdf::text': zonderLeeg({ value: t.tekst, fontSize: m(t.grootte), font: t.font || undefined, rotation: r6(t.hoek * Math.PI / 180) }),
              'usd::xformop': { transform: transformatie({ hoekGraden: t.hoek, tx: m(t.x), ty: m(t.y) }) },
            },
          }),
        });
      });
    }
    this.tellingen.texts += teksten.length;
    if (teksten.length) kinderen.text = this.laag('text', 'Text', 'pdf-content', this.perOcg(teksten, ocgUit, 'text'));

    // Raster: the image data once per XObject, a placement per use.
    const raster = [];
    if (this.opties.raster) {
      inhoud.afbeeldingen.forEach((a, i) => {
        const beeld = blad.beelden?.get(a.sleutel);
        if (!beeld) return;
        const mat = a.matrix;
        const hoeken = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => p3([u * mat[0] + v * mat[2] + mat[4], u * mat[1] + v * mat[3] + mat[5]]));
        raster.push({
          naam: naamSleutel('image', i + 1, 4), ocg: a.ocg,
          pad: this.knoop({
            path: this.nieuwPad(),
            inherits: { image: this.beeldBron(a.sleutel, beeld) },
            attributes: {
              'openaec::pdf::placement': { matrix: [m(mat[0]), m(mat[1]), m(mat[2]), m(mat[3]), m(mat[4]), m(mat[5])] },
              'usd::usdgeom::mesh': { points: hoeken, faceVertexIndices: [0, 1, 2, 3], faceVertexCounts: [4] },
            },
          }),
        });
      });
    }
    this.tellingen.images += raster.length;
    if (raster.length) kinderen.raster = this.laag('raster', 'Raster', 'pdf-content', this.perOcg(raster, ocgUit, 'raster'));

    // Annotations: a layer of their own, grouped per annotation layer of the app.
    let annAantal = 0;
    if (this.opties.annotaties && blad.annotaties?.length) {
      const lagen = blad.annotatieLagen || [];
      const laagVan = (ann) => lagen.find((l) => l.id === (ann.layer || 'default')) || null;
      const metLagen = lagen.length > 1 || blad.annotaties.some((a) => a.layer && a.layer !== 'default');
      const groepen = new Map();
      blad.annotaties.forEach((ann, i) => {
        const laag = laagVan(ann);
        const naam = laag ? (laag.name || (laag.id === 'default' ? 'Default' : laag.id)) : (ann.layer || 'Default');
        const pad = this.markering(ann, kader.hoogte, metLagen ? naam : null, blad.nummer);
        const k = metLagen ? (ann.layer || 'default') : '';
        if (!groepen.has(k)) groepen.set(k, { naam, zichtbaar: laag ? laag.visible !== false : true, kids: {} });
        groepen.get(k).kids[naamSleutel('annotation', i + 1, 5)] = pad;
        annAantal++;
      });
      let annKinderen;
      if (!metLagen) annKinderen = groepen.get('')?.kids || {};
      else {
        annKinderen = {};
        let i = 0;
        for (const g of groepen.values()) {
          annKinderen[naamSleutel('layer', ++i, 3)] = this.laag('annotations', g.naam, 'annotation-layer', g.kids, g.zichtbaar);
        }
      }
      kinderen.annotations = this.laag('annotations', 'Annotations', 'app-annotations', annKinderen);
    }
    this.tellingen.annotations += annAantal;

    // The sheet itself: frame, size, scale and placement.
    const schaal = Number.isFinite(blad.schaal) && blad.schaal > 0 ? blad.schaal : null;
    const factor = schaal ?? 1;
    const afgekapt = {};
    if (inhoud.totaal.paden > this.opties.limieten.maxPaden) afgekapt.paths = inhoud.totaal.paden;
    if (inhoud.totaal.teksten > inhoud.teksten.length) afgekapt.texts = inhoud.totaal.teksten;
    if (this.opties.raster && inhoud.totaal.afbeeldingen > inhoud.afbeeldingen.length) afgekapt.images = inhoud.totaal.afbeeldingen;
    for (const [soort, totaal] of Object.entries(afgekapt)) {
      const bewaard = soort === 'paths' ? Math.min(totaal, this.opties.limieten.maxPaden)
        : soort === 'texts' ? inhoud.teksten.length : inhoud.afbeeldingen.length;
      this.waarschuwingen.push({ code: 'cap', page: blad.nummer, kind: soort, kept: bewaard, total: totaal });
    }
    const w = kader.breedte, h = kader.hoogte;
    const bladPad = this.knoop({
      path: this.nieuwPad(),
      children: kinderen,
      attributes: {
        'openaec::pdf::sheet': zonderLeeg({
          pageNumber: blad.nummer,
          label: blad.label || undefined,
          widthPt: r6(w),
          heightPt: r6(h),
          rotationDeg: kader.rotatie,
          cropBoxPt: kader.cropBox.map(r6),
          scaleDenominator: schaal ?? undefined,
          scale: schaal ? schaalTekst(schaal, '.') : undefined,
          origin: [r6(this.offsetX), 0, 0],
          counts: { paths: tekening.length, texts: teksten.length, images: raster.length, annotations: annAantal },
          truncated: Object.keys(afgekapt).length ? afgekapt : undefined,
          skipped: {
            inlineImages: inhoud.overgeslagen.inlineAfbeeldingen,
            shadings: inhoud.overgeslagen.verlopen,
            invisibleText: inhoud.overgeslagen.onzichtbareTekst,
            undecodableText: inhoud.overgeslagen.onleesbareTekst,
            nestedForms: inhoud.overgeslagen.formDiepte,
          },
        }),
        'usd::xformop': { transform: transformatie({ schaal: factor, tx: this.offsetX }) },
        'usd::usdgeom::basiscurves': { points: [[0, 0, 0], [m(w), 0, 0], [m(w), m(h), 0], [0, m(h), 0], [0, 0, 0]] },
      },
    });
    this.offsetX += m(w) * factor + BLAD_TUSSENRUIMTE;
    this.bladen[naamSleutel('sheet', blad.nummer, 3)] = bladPad;
    this.paginas.push(blad.nummer);
    this.tellingen.sheets++;
    return bladPad;
  }

  /** The image resource node of one XObject (written once, inherited by placements). */
  beeldBron(sleutel, beeld) {
    let pad = this.beelden.get(sleutel);
    if (pad) return pad;
    let omitted = beeld.reden || null;
    let data = null;
    if (beeld.bytes && !omitted) {
      if (beeld.bytes.length > this.opties.maxBeeldBytes) omitted = 'imageTooLarge';
      else if (this.rasterBytes + beeld.bytes.length > this.opties.maxRasterBytes) omitted = 'rasterBudget';
      else {
        data = base64(beeld.bytes);
        this.rasterBytes += beeld.bytes.length;
      }
    }
    if (omitted) this.waarschuwingen.push({ code: 'image', image: sleutel, reason: omitted });
    const attributen = {
      'openaec::pdf::image': zonderLeeg({
        widthPx: beeld.breedte || 0,
        heightPx: beeld.hoogte || 0,
        omitted: omitted || undefined,
      }),
    };
    if (data) {
      attributen['openaec::source::embeddedFile'] = zonderLeeg({
        encoding: 'base64', data, mediaType: beeld.mimeType || undefined, byteLength: beeld.bytes.length,
      });
    }
    pad = this.knoop({ path: this.nieuwPad(), attributes: attributen });
    this.beelden.set(sleutel, pad);
    return pad;
  }

  /** The node of one markup, with the quantities and groups it belongs to. */
  markering(ann, hoogtePt, laagNaam, bladzijde) {
    const pad = this.nieuwPad();
    const attributen = annotatieAttributen(ann, hoogtePt, laagNaam, { bladzijde, tijd: this.tijd });
    const code = attributen['bsi::ifc::class'].code;
    this.klassen.set(code, (this.klassen.get(code) || 0) + 1);
    if (attributen['openaec::issue']) attributen['openaec::links'] = [{ relation: 'remarks', target: this.wortel }];

    const kinderen = {};
    const gemeten = meting(ann, m, this.schaalOp);
    if (gemeten) {
      attributen['openaec::pdf::measurement'] = gemeten.info;
      gemeten.hoeveelheden.forEach((q, i) => {
        kinderen[naamSleutel('quantity', i + 1, 2)] = this.hoeveelheid(q, pad);
      });
    }

    if (ann.type === 'count') {
      const info = telGroepInfo(ann);
      let groep = null;
      if (info) {
        groep = this.telGroepen.get(info.id);
        if (!groep) this.telGroepen.set(info.id, groep = { pad: this.nieuwPad(), info, aantal: 0 });
        groep.aantal++;
      }
      attributen['openaec::pdf::countMark'] = zonderLeeg({
        group: groep?.pad, number: Number.isInteger(ann.number) ? ann.number : undefined,
      });
    }

    const post = ann.itemId ? this.postPaden.get(ann.itemId) : null;
    if (post) {
      attributen['openaec::pdf::itemAssignment'] = zonderLeeg({ item: post, overrides: afwijkingen(ann.itemOverrides) });
    }

    const knoop = { path: pad, attributes: attributen };
    if (Object.keys(kinderen).length) knoop.children = kinderen;
    return this.knoop(knoop);
  }

  /** One openaec::quantity node about `element`. */
  hoeveelheid(q, element) {
    return this.knoop({ path: this.nieuwPad(), attributes: { 'openaec::quantity': zonderLeeg({ ...q, element }) } });
  }

  /**
   * Takes the item list of the document along; call before the sheets, so
   * the markups can refer to their item.
   * @param {{lijst:object, regels?:object[]}|null} posten  the list and the
   *   lines of the estimate (posten/begroting.js)
   */
  zetPosten(posten) {
    if (!posten?.lijst?.items?.length && !posten?.lijst?.columns?.length) return;
    this.posten = posten;
    for (const item of posten.lijst.items || []) this.postPaden.set(item.id, this.nieuwPad());
  }

  /** The item list with its items and estimate lines; returns its path. */
  postenKnoop() {
    const { lijst, regels = [] } = this.posten;
    const kinderen = {};
    (lijst.items || []).forEach((item, i) => {
      const velden = kolomWaarden(item.fields);
      kinderen[naamSleutel('item', i + 1, 4)] = this.knoop({
        path: this.postPaden.get(item.id),
        attributes: {
          'openaec::label': [item.code, item.description].filter(Boolean).join(' ') || item.id,
          'openaec::pdf::item': zonderLeeg({
            id: item.id,
            code: item.code || '',
            description: item.description || '',
            unit: item.unit || '',
            quantityFrom: item.quantity || 'count',
            formula: item.formula || undefined,
            price: Number.isFinite(item.price) ? item.price : undefined,
            fields: velden,
            components: (item.components || [])
              .filter((c) => this.postPaden.has(c.itemId))
              .map((c) => ({ item: this.postPaden.get(c.itemId), formula: c.formula || '' })),
          }),
        },
      });
    });
    let n = 0;
    for (const regel of regels) {
      const item = this.postPaden.get(regel.itemId);
      if (!item || !Number.isFinite(regel.quantity)) continue;
      const pad = this.nieuwPad();
      const hoeveelheid = this.hoeveelheid({
        name: regel.description || regel.code || regel.itemId,
        value: regel.quantity,
        unit: regel.unit || '',
        formula: `sum over ${regel.count} markups`,
        status: 'measured',
      }, pad);
      const attributen = {
        'openaec::label': [regel.code, regel.description].filter(Boolean).join(' ') || regel.itemId,
        'openaec::links': [{ relation: 'item', target: item }],
      };
      if (Number.isFinite(regel.price) && Number.isFinite(regel.amount)) {
        attributen['openaec::cost::estimateItem'] = {
          assumption: regel.override ? 'item with deviating values on these markups' : 'item list of the PDF',
          currency: lijst.currency || 'EUR',
          quantity: hoeveelheid,
          rate: regel.price,
          status: 'calculated',
          total: regel.amount,
          unit: regel.unit || '',
        };
      }
      kinderen[naamSleutel('line', ++n, 4)] = this.knoop({ path: pad, children: { quantity: hoeveelheid }, attributes: attributen });
    }
    return this.knoop({
      path: this.nieuwPad(),
      children: kinderen,
      attributes: {
        'openaec::pdf::itemList': {
          version: Number.isInteger(lijst.version) ? lijst.version : 1,
          currency: lijst.currency || 'EUR',
          columns: (lijst.columns || []).map((k) => zonderLeeg({
            key: k.key, name: k.name, type: k.type, choices: k.choices || [], decimals: k.decimals ?? 2,
            total: k.total === true, confidential: k.confidential === true, formula: k.formula || undefined,
          })),
        },
      },
    });
  }

  /** The whole document as JSON text. */
  afronden() {
    const kinderen = { ...this.bladen };
    let n = 0;
    for (const { pad, info, aantal } of this.telGroepen.values()) {
      const hoeveelheid = this.hoeveelheid({
        name: info.name, value: aantal, unit: 'st', formula: 'number of count marks', status: 'measured',
      }, pad);
      kinderen[naamSleutel('count-group', ++n, 3)] = this.knoop({
        path: pad,
        children: { quantity: hoeveelheid },
        attributes: { 'openaec::label': info.name, 'openaec::pdf::countGroup': info },
      });
    }
    if (this.posten) kinderen['item-list'] = this.postenKnoop();

    const attributen = {
      'bsi::ifc::class': klasse('IfcProject'),
      'openaec::document': zonderLeeg({ file: this.bron || undefined, title: this.bron || undefined, kind: 'pdf' }),
      'openaec::pdf::document': zonderLeeg({
        generator: 'open-pdf-studio',
        createdAt: this.tijd,
        pageCount: this.paginaAantal,
        exportedPages: this.paginas,
        beta: true,
        classCounts: this.klassen.size ? [...this.klassen].map(([c, count]) => ({ class: c, count })) : undefined,
      }),
    };
    if (this.pdfBestand) attributen['openaec::source::embeddedFile'] = this.pdfBestand;
    this.knoop({ path: this.wortel, children: kinderen, attributes: attributen });

    const kop = {
      header: {
        id: `opds-ifcx-${this.wortel}`,
        ifcxVersion: IFCX_VERSIE,
        dataVersion: DATA_VERSIE,
        author: 'Open PDF Studio',
        timestamp: this.tijd,
      },
      // Before `data`: a reader finds the schema version without reading it all.
      imports: IMPORTS.map((uri) => ({ uri })),
      schemas: fileSchemas(),
    };
    const begin = JSON.stringify(kop).slice(0, -1);
    return `${begin},"data":[${this.stukken.join(',')}]}`;
  }
}

function base64(bytes) {
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  return btoa(bin);
}

/** A page without its content: only the frame. */
function alleenKader(page) {
  return {
    kader: bladKader(page), paden: [], teksten: [], afbeeldingen: [],
    totaal: { paden: 0, teksten: 0, afbeeldingen: 0 },
    overgeslagen: { inlineAfbeeldingen: 0, verlopen: 0, onzichtbareTekst: 0, onleesbareTekst: 0, formDiepte: 0 },
  };
}

/** The PDF itself as openaec::source::embeddedFile. */
async function ingeslotenPdf(bytes, naam) {
  const hash = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes));
  return zonderLeeg({
    encoding: 'base64',
    data: base64(bytes),
    fileName: naam || undefined,
    mediaType: 'application/pdf',
    byteLength: bytes.length,
    sha256: [...hash].map((b) => b.toString(16).padStart(2, '0')).join(''),
  });
}

/**
 * Builds the IFCX text of a PDF, page by page.
 * @param {import('pdf-lib').PDFDocument} pdfDoc  pdf-lib document
 * @param {{paginas?:number[], labels?:(string|null)[], schaalVoor?:(nr:number, kader:object)=>number|null,
 *   annotaties?:object[], annotatieLagen?:object[], opties?:object, bron?:string|null, tijd?:string,
 *   posten?:{lijst:object, regelsVoor?:(lijst:object, annotaties:object[])=>object[]}|null, schaalOp?:(ann:object)=>number|null,
 *   pdfBytes?:Uint8Array|null, zaad?:string, voortgang?:(klaar:number, totaal:number)=>void, afgebroken?:()=>boolean,
 *   wacht?:()=>Promise<void>}} [o]
 * @returns {Promise<{tekst:string|null, verslag:{pages:number[], counts:object, warnings:object[], cancelled:boolean}}>}
 */
export async function bouwIfcx(pdfDoc, o = {}) {
  const totaalPaginas = pdfDoc.getPageCount();
  const paginas = (o.paginas?.length ? o.paginas : Array.from({ length: totaalPaginas }, (_, i) => i + 1))
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= totaalPaginas);
  const schrijver = new IfcxSchrijver({ bron: o.bron ?? null, paginaAantal: totaalPaginas, tijd: o.tijd, zaad: o.zaad, opties: o.opties || {} });
  const { opties } = schrijver;
  const { uit: ocgUit } = ocgStand(pdfDoc);
  let annotaties = Array.isArray(o.annotaties) ? o.annotaties : [];
  let lijst = o.posten?.lijst ?? null;
  if (!opties.prijzen) {
    const zonder = zonderPrijzenVoorExport(lijst, annotaties);
    ({ lijst, annotaties } = zonder);
    if (zonder.weggelaten) schrijver.waarschuwingen.push({ code: 'list' });
  }
  schrijver.schaalOp = o.schaalOp ?? null;
  // The lines are calculated from the list that leaves, so nothing that
  // follows from a price comes along.
  if (opties.annotaties && lijst) schrijver.zetPosten({ lijst, regels: o.posten.regelsVoor?.(lijst, annotaties) ?? [] });
  if (o.pdfBytes?.length) schrijver.pdfBestand = await ingeslotenPdf(o.pdfBytes, o.bron);

  for (let i = 0; i < paginas.length; i++) {
    if (o.afgebroken?.()) return { tekst: null, verslag: { pages: schrijver.paginas, counts: schrijver.tellingen, warnings: schrijver.waarschuwingen, cancelled: true } };
    const nr = paginas[i];
    if (schrijver.tekens >= opties.maxDocumentTekens) {
      // Full: the rest of the pages stays out, and the user is told from which page.
      schrijver.waarschuwingen.push({ code: 'size', page: nr, skipped: paginas.length - i });
      break;
    }
    const page = pdfDoc.getPage(nr - 1);
    const inhoud = opties.inhoud ? leesPaginaInhoud(pdfDoc, page, { tekst: opties.tekst, raster: opties.raster, limieten: opties.limieten })
      : alleenKader(page);
    const beelden = new Map();
    if (opties.inhoud && opties.raster) {
      for (const a of inhoud.afbeeldingen) {
        if (beelden.has(a.sleutel) || schrijver.beelden.has(a.sleutel)) {
          if (!beelden.has(a.sleutel)) beelden.set(a.sleutel, {});
          continue;
        }
        try {
          beelden.set(a.sleutel, await zetAfbeeldingOm(pdfDoc.context, a.stream));
        } catch {
          beelden.set(a.sleutel, { mimeType: null, breedte: 0, hoogte: 0, bytes: null, reden: 'decodeFailed' });
        }
      }
    }
    schrijver.voegBladToe({
      nummer: nr,
      label: o.labels?.[nr - 1] ?? null,
      schaal: o.schaalVoor ? o.schaalVoor(nr, inhoud.kader) : null,
      inhoud,
      beelden,
      annotaties: annotaties.filter((a) => (a?.page ?? 1) === nr),
      annotatieLagen: o.annotatieLagen || [],
      ocgUit,
    });
    o.voortgang?.(i + 1, paginas.length);
    if (o.wacht) await o.wacht();
  }
  return {
    tekst: schrijver.afronden(),
    verslag: { pages: schrijver.paginas, counts: schrijver.tellingen, warnings: schrijver.waarschuwingen, cancelled: false },
  };
}

/**
 * The warnings of an export as translated lines.
 * @param {(key:string, opts?:object)=>string} t  translator for the dialogs namespace
 */
export function waarschuwingTeksten(t, verslag) {
  const regels = [];
  let beelden = 0;
  for (const w of verslag?.warnings || []) {
    if (w.code === 'cap') {
      const key = w.kind === 'texts' ? 'ifcxExport.capTexts' : w.kind === 'images' ? 'ifcxExport.capImages' : 'ifcxExport.capPaths';
      regels.push(t(key, { page: w.page, kept: w.kept, total: w.total }));
    } else if (w.code === 'image') {
      beelden++;
    } else if (w.code === 'list') {
      regels.push(t('ifcxExport.listLeftOut'));
    } else if (w.code === 'size') {
      regels.push(t('ifcxExport.sizeLimit', { page: w.page }));
    }
  }
  if (beelden) regels.push(t('ifcxExport.imagesOmitted', { count: beelden }));
  return regels;
}

// ── Validation (used by the tests, and cheap enough for a sanity check) ──

function controleerWaarde(waarde, beschrijving, pad, fouten, paden) {
  if (waarde === undefined || waarde === null) {
    if (!beschrijving.optional) fouten.push(`${pad}: missing`);
    return;
  }
  switch (beschrijving.dataType) {
    case 'String': case 'DateTime': if (typeof waarde !== 'string') fouten.push(`${pad}: not a string`); break;
    case 'Reference': if (!paden.has(waarde)) fouten.push(`${pad}: reference does not resolve`); break;
    case 'Enum':
      if (!beschrijving.enumRestrictions.options.includes(waarde)) fouten.push(`${pad}: not one of the options`);
      break;
    case 'Integer': if (!Number.isInteger(waarde)) fouten.push(`${pad}: not an integer`); break;
    case 'Real': if (typeof waarde !== 'number' || !Number.isFinite(waarde)) fouten.push(`${pad}: not a number`); break;
    case 'Boolean': if (typeof waarde !== 'boolean') fouten.push(`${pad}: not a boolean`); break;
    case 'Array': {
      if (!Array.isArray(waarde)) { fouten.push(`${pad}: not an array`); break; }
      const r = beschrijving.arrayRestrictions;
      if (r?.min !== undefined && (waarde.length < r.min || waarde.length > (r.max ?? Infinity))) fouten.push(`${pad}: ${waarde.length} values`);
      if (r?.value) waarde.forEach((v, i) => controleerWaarde(v, r.value, `${pad}[${i}]`, fouten, paden));
      break;
    }
    case 'Object': {
      if (typeof waarde !== 'object' || Array.isArray(waarde)) { fouten.push(`${pad}: not an object`); break; }
      const velden = beschrijving.objectRestrictions?.values;
      if (!velden) break;
      for (const k of Object.keys(waarde)) if (!velden[k]) fouten.push(`${pad}.${k}: not in the schema`);
      for (const [k, b] of Object.entries(velden)) controleerWaarde(waarde[k], b, `${pad}.${k}`, fouten, paden);
      break;
    }
    default: fouten.push(`${pad}: unknown dataType ${beschrijving.dataType}`);
  }
}

/**
 * Checks the structure of an IFCX document: header fields, imports, unique
 * paths, children and inherits that resolve, no cycles, every attribute from
 * upstream (bsi::, usd::) or defined — declared in the file or a shared name
 * of the imported release — and then matching its definition.
 * @returns {string[]} problems (empty = valid)
 */
export function valideerIfcx(doc) {
  const fouten = [];
  if (!doc || typeof doc !== 'object') return ['not an object'];
  const h = doc.header || {};
  for (const k of ['id', 'ifcxVersion', 'dataVersion', 'author', 'timestamp']) {
    if (typeof h[k] !== 'string' || !h[k]) fouten.push(`header.${k} missing`);
  }
  if (!Array.isArray(doc.imports) || doc.imports.some((i) => typeof i?.uri !== 'string')) fouten.push('imports must be [{uri}]');
  if (!Array.isArray(doc.data)) return [...fouten, 'data must be an array'];
  const schemas = { ...SHARED_SCHEMAS, ...doc.schemas };
  const paden = new Map();
  for (const n of doc.data) {
    if (typeof n?.path !== 'string' || !n.path) { fouten.push('node without path'); continue; }
    if (paden.has(n.path)) fouten.push(`duplicate path ${n.path}`);
    paden.set(n.path, n);
  }
  for (const n of doc.data) {
    for (const veld of ['children', 'inherits']) {
      if (n[veld] === undefined) continue;
      if (typeof n[veld] !== 'object' || Array.isArray(n[veld])) { fouten.push(`${n.path}.${veld} must be an object`); continue; }
      for (const [k, doel] of Object.entries(n[veld])) {
        if (doel !== null && !paden.has(doel)) fouten.push(`${n.path}.${veld}.${k} -> ${doel} does not resolve`);
      }
    }
    for (const [naam, waarde] of Object.entries(n.attributes || {})) {
      if (GEIMPORTEERDE_NAMESPACES.some((ns) => naam.startsWith(ns))) continue;
      const s = schemas[naam];
      if (!s) { fouten.push(`${n.path}: attribute ${naam} has no schema`); continue; }
      controleerWaarde(waarde, s.value, `${n.path}:${naam}`, fouten, paden);
    }
  }
  // No cycles through children.
  const status = new Map();
  const bezoek = (pad) => {
    if (status.get(pad) === 2) return;
    if (status.get(pad) === 1) { fouten.push(`cycle at ${pad}`); return; }
    status.set(pad, 1);
    for (const doel of Object.values(paden.get(pad)?.children || {})) if (paden.has(doel)) bezoek(doel);
    status.set(pad, 2);
  };
  for (const pad of paden.keys()) bezoek(pad);
  return fouten;
}
