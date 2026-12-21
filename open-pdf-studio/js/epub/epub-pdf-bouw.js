// Het PDF-bestand van een boek samenstellen met pdf-lib, uit paginabeschrijvingen:
// tekst met ingebedde lettertypen, afbeeldingen, lijnen, markeringen als echte
// PDF-annotaties (met de notitie als /Contents), links en een outline.
//
// Lettertypen: de drie standaardfamilies van pdf-lib (Times, Courier) in
// gewoon, vet, cursief en vet-cursief; die dekken Latijn (WinAnsi). Een teken
// dat daar niet in zit gaat naar het reservelettertype als de aanroeper er een
// geeft (op het bureaublad het meegeleverde Noto-lettertype, zie
// epub-naar-pdf.js), anders wordt het een vraagteken en geteld.
//
// Puur pdf-lib, geen DOM: draait ook in Node (tests).

import {
  PDFDocument, PDFName, PDFString, PDFHexString, StandardFonts, rgb, setCharacterSpacing, setTextRenderingMode, TextRenderingMode,
} from 'pdf-lib';

const FAMILIES = {
  times: { n: StandardFonts.TimesRoman, v: StandardFonts.TimesRomanBold, c: StandardFonts.TimesRomanItalic, vc: StandardFonts.TimesRomanBoldItalic },
  courier: { n: StandardFonts.Courier, v: StandardFonts.CourierBold, c: StandardFonts.CourierOblique, vc: StandardFonts.CourierBoldOblique },
};

const VERVANGING = new Map([
  ['\u00a0', ' '], ['\u2009', ' '], ['\u202f', ' '], ['\u2002', ' '], ['\u2003', ' '], ['\u2011', '-'], ['\u2010', '-'],
  ['\u2212', '-'], ['\u2215', '/'], ['\u00ad', ''], ['\u200b', ''], ['\u200c', ''], ['\u200d', ''], ['\ufeff', ''],
]);

/** Maak een tekst geschikt voor een lettertype: vervang wat kan, markeer de rest. */
function schoonVoorFont(tekst, dekking) {
  let uit = '';
  const ontbreekt = [];
  for (const ch of tekst) {
    const cp = ch.codePointAt(0);
    if (dekking.has(cp)) { uit += ch; continue; }
    if (VERVANGING.has(ch)) { uit += VERVANGING.get(ch); continue; }
    const basis = ch.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    if (basis && [...basis].every((c) => dekking.has(c.codePointAt(0)))) { uit += basis; continue; }
    uit += '\u0000';
    ontbreekt.push(ch);
  }
  return { tekst: uit, ontbreekt };
}

let standaardDekkingBelofte = null;
/** De tekens die de standaardlettertypen (Times, Courier) kunnen schrijven. */
export function standaardDekking() {
  standaardDekkingBelofte ??= (async () => {
    const pdf = await PDFDocument.create();
    return new Set((await pdf.embedFont(StandardFonts.TimesRoman)).getCharacterSet());
  })();
  return standaardDekkingBelofte;
}

/** Hoeveel tekens (zonder witruimte) kan dit lettertype niet schrijven, ook niet na vervanging? */
export function telOnbekend(tekst, dekking) {
  const { ontbreekt } = schoonVoorFont(tekst, dekking);
  return ontbreekt.filter((c) => c.trim()).length;
}

/**
 * @typedef {{ t: 'tekst', x: number, y: number, tekst: string, fs: number, familie?: 'times'|'courier', vet?: boolean, cursief?: boolean, kleur?: number[], breedte?: number, onderstreept?: boolean }} TekstOp
 * @typedef {{ t: 'beeld', x: number, y: number, b: number, h: number, id: string }} BeeldOp
 * @typedef {{ t: 'lijn', x1: number, y1: number, x2: number, y2: number, dikte?: number }} LijnOp
 * Alle plaatsen zijn in punten, y naar beneden vanaf de bovenkant van de pagina; y bij tekst is de basislijn.
 *
 * @param {{
 *   metadata: { titel?: string, auteur?: string, taal?: string },
 *   paginas: Array<{ breedte: number, hoogte: number, ops: Array<TekstOp|BeeldOp|LijnOp>, volPaginaBeeld?: string,
 *     links?: Array<{ x: number, y: number, b: number, h: number, url?: string, doel?: { pagina: number, y: number } }>,
 *     markeringen?: Array<{ soort: 'highlight'|'underline', rects: Array<{x: number, y: number, b: number, h: number}>, kleur?: number[], notitie?: string, auteur?: string }> }>,
 *   beelden?: Map<string, { bytes: Uint8Array, type: 'png'|'jpg' }>,
 *   uitlijn?: Array<{ titel: string, pagina: number, y?: number, kinderen?: any[] }>,
 *   maakReserveFont?: (pdf: PDFDocument) => Promise<any>,
 * }} o
 * @returns {Promise<{ bytes: Uint8Array, ontbrekendeTekens: number }>}
 */
export async function bouwPdf({ metadata = {}, paginas, beelden = new Map(), uitlijn = [], maakReserveFont = null, nu = new Date() }) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(metadata.titel || '');
  if (metadata.auteur) pdf.setAuthor(metadata.auteur);
  if (metadata.taal) pdf.setLanguage(metadata.taal);
  pdf.setProducer('Open PDF Studio');
  pdf.setCreator('Open PDF Studio');
  pdf.setCreationDate(nu);
  pdf.setModificationDate(nu);

  const fonts = new Map();
  const font = async (familie, vet, cursief) => {
    const sleutel = `${familie}${vet ? 'v' : ''}${cursief ? 'c' : ''}`;
    if (!fonts.has(sleutel)) {
      const f = FAMILIES[familie] || FAMILIES.times;
      const naam = vet && cursief ? f.vc : vet ? f.v : cursief ? f.c : f.n;
      const ingebed = await pdf.embedFont(naam);
      fonts.set(sleutel, { font: ingebed, dekking: new Set(ingebed.getCharacterSet()) });
    }
    return fonts.get(sleutel);
  };
  let reserve; // undefined = nog niet geprobeerd; null = er is er geen
  const reserveFont = async () => {
    if (reserve === undefined) {
      try { reserve = maakReserveFont ? await maakReserveFont(pdf) : null; } catch { reserve = null; }
      if (reserve) reserve = { font: reserve, dekking: new Set(reserve.getCharacterSet?.() || []) };
    }
    return reserve;
  };

  const ingebedBeeld = new Map();
  const beeld = async (id) => {
    if (!ingebedBeeld.has(id)) {
      const b = beelden.get(id);
      if (!b) return null;
      ingebedBeeld.set(id, b.type === 'jpg' ? await pdf.embedJpg(b.bytes) : await pdf.embedPng(b.bytes));
    }
    return ingebedBeeld.get(id);
  };

  let ontbrekendeTekens = 0;
  const paginaObjecten = paginas.map((p) => pdf.addPage([p.breedte, p.hoogte]));

  for (let i = 0; i < paginas.length; i++) {
    const p = paginas[i];
    const page = paginaObjecten[i];
    if (p.volPaginaBeeld) {
      const b = await beeld(p.volPaginaBeeld);
      if (b) page.drawImage(b, { x: 0, y: 0, width: p.breedte, height: p.hoogte });
    }
    for (const op of p.ops) {
      if (op.t === 'tekst') {
        ontbrekendeTekens += await tekenTekst(page, p.hoogte, op, font, reserveFont);
      } else if (op.t === 'beeld') {
        const b = await beeld(op.id);
        if (b) page.drawImage(b, { x: op.x, y: p.hoogte - op.y - op.h, width: op.b, height: op.h });
      } else if (op.t === 'lijn') {
        page.drawLine({ start: { x: op.x1, y: p.hoogte - op.y1 }, end: { x: op.x2, y: p.hoogte - op.y2 }, thickness: op.dikte || 0.5, color: rgb(0, 0, 0) });
      }
    }
  }

  // Annotaties: links en markeringen
  for (let i = 0; i < paginas.length; i++) {
    const p = paginas[i];
    const page = paginaObjecten[i];
    const ctx = pdf.context;
    for (const l of p.links || []) {
      const rect = [l.x, p.hoogte - l.y - l.h, l.x + l.b, p.hoogte - l.y];
      const dict = { Type: 'Annot', Subtype: 'Link', Rect: rect, Border: [0, 0, 0], F: 4 };
      if (l.url) dict.A = ctx.obj({ Type: 'Action', S: 'URI', URI: PDFString.of(l.url) });
      else if (l.doel && paginaObjecten[l.doel.pagina]) {
        const doel = paginas[l.doel.pagina];
        dict.Dest = ctx.obj([paginaObjecten[l.doel.pagina].ref, PDFName.of('XYZ'), 0, doel.hoogte - (l.doel.y || 0), null]);
      } else continue;
      page.node.addAnnot(ctx.register(ctx.obj(dict)));
    }
    for (const m of p.markeringen || []) {
      if (!m.rects.length) continue;
      const kleur = (m.kleur || [1, 0.83, 0.23]).map((c) => Math.min(1, Math.max(0, c)));
      const quads = [];
      let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
      for (const r of m.rects) {
        const x1 = r.x; const x2 = r.x + r.b; const yTop = p.hoogte - r.y; const yBot = p.hoogte - r.y - r.h;
        quads.push(x1, yTop, x2, yTop, x1, yBot, x2, yBot);
        minX = Math.min(minX, x1); maxX = Math.max(maxX, x2); minY = Math.min(minY, yBot); maxY = Math.max(maxY, yTop);
      }
      const dict = {
        Type: 'Annot', Subtype: m.soort === 'underline' ? 'Underline' : 'Highlight', Rect: [minX, minY, maxX, maxY],
        QuadPoints: quads, C: kleur, F: 4, CA: m.soort === 'underline' ? 1 : 0.5,
      };
      if (m.notitie) dict.Contents = PDFHexString.fromText(m.notitie);
      if (m.auteur) dict.T = PDFHexString.fromText(m.auteur);
      page.node.addAnnot(ctx.register(ctx.obj(dict)));
    }
  }

  if (uitlijn.length) bouwUitlijn(pdf, uitlijn, paginaObjecten, paginas);
  const bytes = await pdf.save();
  return { bytes, ontbrekendeTekens };
}

/** Teken één stuk tekst; geeft het aantal tekens dat nergens in een lettertype zat. */
async function tekenTekst(page, hoogte, op, font, reserveFont) {
  const { font: f, dekking } = await font(op.familie || 'times', !!op.vet, !!op.cursief);
  const kleur = op.kleur ? rgb(op.kleur[0], op.kleur[1], op.kleur[2]) : rgb(0, 0, 0);
  const y = hoogte - op.y;
  const { tekst, ontbreekt } = schoonVoorFont(op.tekst, dekking);
  let ontbrekend = 0;
  // Onzichtbare tekst onder een paginabeeld (doorzoekbaar en te selecteren): wat het lettertype niet kan schrijven, laten we weg.
  if (op.onzichtbaar) {
    // Wat het lettertype niet kent (Arabisch, Hebreeuws, Cyrillisch) wordt een spatie: het Latijnse deel blijft op zijn plaats.
    const leesbaar = tekst.replace(/\u0000/g, ' ');
    if (!leesbaar.trim()) return 0;
    page.pushOperators(setTextRenderingMode(TextRenderingMode.Invisible));
    const natuurlijk = f.widthOfTextAtSize(leesbaar, op.fs);
    const aantal = [...leesbaar].length;
    const verschil = op.breedte && aantal > 1 ? op.breedte - natuurlijk : 0;
    const spatie = Math.abs(verschil) / (op.breedte || 1) < 0.25 ? verschil / (aantal - 1) : 0;
    if (spatie) page.pushOperators(setCharacterSpacing(spatie));
    page.drawText(leesbaar, { x: op.x, y, size: op.fs, font: f, color: kleur });
    if (spatie) page.pushOperators(setCharacterSpacing(0));
    page.pushOperators(setTextRenderingMode(TextRenderingMode.Fill));
    return 0;
  }
  if (!ontbreekt.length) {
    if (!tekst.trim()) return 0;
    const natuurlijk = f.widthOfTextAtSize(tekst, op.fs);
    const aantal = [...tekst].length;
    const verschil = op.breedte && aantal > 1 ? op.breedte - natuurlijk : 0;
    // Het lettertype van de pagina en het lettertype in het bestand zijn nooit precies even breed:
    // een kleine afwijking wordt over de tekens verdeeld, zodat de regel op zijn plaats blijft.
    const spatie = Math.abs(verschil) / (op.breedte || 1) < 0.1 ? verschil / (aantal - 1) : 0;
    if (spatie) page.pushOperators(setCharacterSpacing(spatie));
    page.drawText(tekst, { x: op.x, y, size: op.fs, font: f, color: kleur });
    if (spatie) page.pushOperators(setCharacterSpacing(0));
    if (op.onderstreept) page.drawLine({ start: { x: op.x, y: y - op.fs * 0.12 }, end: { x: op.x + (op.breedte || natuurlijk), y: y - op.fs * 0.12 }, thickness: Math.max(0.4, op.fs / 20), color: kleur });
    return 0;
  }
  // Delen met en zonder dekking apart tekenen; wat nergens zit wordt een vraagteken.
  const res = await reserveFont();
  let x = op.x;
  let rij = '';
  let rijReserve = false;
  const spoel = () => {
    if (!rij) return;
    const gebruik = rijReserve ? res.font : f;
    page.drawText(rij, { x, y, size: op.fs, font: gebruik, color: kleur });
    x += gebruik.widthOfTextAtSize(rij, op.fs);
    rij = '';
  };
  for (const ch of op.tekst) {
    const cp = ch.codePointAt(0);
    const mogelijk = schoonVoorFont(ch, dekking);
    let teken = ch;
    let metReserve = false;
    if (!mogelijk.ontbreekt.length) teken = mogelijk.tekst;
    else if (res && res.dekking.has(cp)) metReserve = true;
    else { teken = '?'; ontbrekend++; }
    if (metReserve !== rijReserve) { spoel(); rijReserve = metReserve; }
    rij += teken;
  }
  spoel();
  return ontbrekend;
}

function bouwUitlijn(pdf, items, paginaObjecten, paginas) {
  const ctx = pdf.context;
  const wortelRef = ctx.nextRef();
  const maak = (lijst, ouderRef) => {
    const refs = lijst.map(() => ctx.nextRef());
    let totaal = lijst.length;
    lijst.forEach((it, i) => {
      const pagina = Math.min(Math.max(0, it.pagina | 0), paginaObjecten.length - 1);
      const dict = {
        Title: PDFHexString.fromText(String(it.titel || ' ')),
        Parent: ouderRef,
        Dest: ctx.obj([paginaObjecten[pagina].ref, PDFName.of('XYZ'), 0, paginas[pagina].hoogte - (it.y || 0), null]),
      };
      if (i > 0) dict.Prev = refs[i - 1];
      if (i + 1 < lijst.length) dict.Next = refs[i + 1];
      if (it.kinderen?.length) {
        const k = maak(it.kinderen, refs[i]);
        dict.First = k.eerste; dict.Last = k.laatste; dict.Count = k.totaal;
        totaal += k.totaal;
      }
      ctx.assign(refs[i], ctx.obj(dict));
    });
    return { eerste: refs[0], laatste: refs.at(-1), totaal };
  };
  const k = maak(items, wortelRef);
  ctx.assign(wortelRef, ctx.obj({ Type: 'Outlines', First: k.eerste, Last: k.laatste, Count: k.totaal }));
  pdf.catalog.set(PDFName.of('Outlines'), wortelRef);
  pdf.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
}
