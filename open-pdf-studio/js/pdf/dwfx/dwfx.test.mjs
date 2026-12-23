// DWF en DWFx openen (#1367): het pakket lezen, de geometrie, de omzetting
// naar PDF en de aansluiting op de open-routes.
//
// De testpakketten worden hier gebouwd (een kleine DWFx met XPS-bladen). De
// PDF wordt gecontroleerd op paginamaat en operatoren, en getekend met pdf.js
// (de lezer van de app) en een tweede PDF-lezer, op vaste meetpunten.

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';
import { PDFDocument, PDFName, PDFArray, PDFRawStream } from 'pdf-lib';

import { zipDeflate, zipStore } from '../../bcf/bcf-zip.js';
import { leesXml, openPakket, zoekBladen, losVerwijzingOp, normaliseerDeel, ontsleutelFont } from './pakket.js';
import { leesPadData, leesKleur, boogNaarKrommen, padOperatoren, leesPathGeometry, g } from './geometrie.js';
import { dwfxNaarPdf, leesGlyphIndices, beeldDpi, tegelPosities, pngDoorgeefbaar, fontMistTekens } from './naar-pdf.js';
import { isDwfBestand, dwfSoort, pdfNaamVoorDwf } from './dwf-soort.js';
import { dwfNaarPdf } from './dwf-openen.js';

const hier = (p) => fileURLToPath(new URL(p, import.meta.url));
const bron = (p) => readFileSync(hier(p), 'utf8');

// ── Hulpjes om een pakket te bouwen ──────────────────────────────────────────

function crc32(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const kop = Buffer.alloc(8);
  kop.writeUInt32BE(data.length, 0);
  kop.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([kop.subarray(4), data])), 0);
  return Buffer.concat([kop, data, crc]);
}

/** Een effen RGB-PNG van b x h pixels. */
function png(b, h, [r, g, bl], dpi = null) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(b, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2;
  const rij = Buffer.alloc(1 + b * 3);
  for (let x = 0; x < b; x++) { rij[1 + x * 3] = r; rij[2 + x * 3] = g; rij[3 + x * 3] = bl; }
  const ruw = Buffer.concat(Array.from({ length: h }, () => rij));
  const delen = [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr)];
  if (dpi) {
    const phys = Buffer.alloc(9);
    const ppm = Math.round(dpi / 0.0254);
    phys.writeUInt32BE(ppm, 0); phys.writeUInt32BE(ppm, 4); phys[8] = 1;
    delen.push(chunk('pHYs', phys));
  }
  delen.push(chunk('IDAT', deflateSync(ruw)), chunk('IEND', Buffer.alloc(0)));
  return new Uint8Array(Buffer.concat(delen));
}

const NS = 'xmlns="http://schemas.openxps.org/oxps/v1.0" xmlns:x="http://schemas.openxps.org/oxps/v1.0/resourcedictionary-key"';
const FONT_GUID = '0F1E2D3C-4B5A-6978-8796-A5B4C3D2E1F0';
const LIBERATION = new Uint8Array(readFileSync(hier('../../../node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf')));

const BLAD1 = `<FixedPage ${NS} Width="960" Height="480" xml:lang="en-US">
  <FixedPage.Resources>
    <ResourceDictionary>
      <SolidColorBrush x:Key="blauw" Color="#FF0000FF"/>
      <PathGeometry x:Key="vierkant" Figures="M 500,50 L 600,50 600,150 500,150 Z"/>
    </ResourceDictionary>
  </FixedPage.Resources>
  <!-- rood vierkant, verkorte padtaal -->
  <Path Data="F1 M 50,50 L 250,50 L 250,250 L 50,250 Z" Fill="#FFFF0000"/>
  <Path Data="{StaticResource vierkant}" Fill="{StaticResource blauw}"/>
  <Path Data="M 50,300 L 450,300" Stroke="#FF00FF00" StrokeThickness="8"/>
  <Canvas RenderTransform="1,0,0,1,700,0" Clip="M 0,0 L 100,0 100,100 0,100 Z">
    <Path Data="M 0,0 L 200,0 200,200 0,200 Z" Fill="#FF000000"/>
  </Canvas>
  <Path Data="M 300,330 L 400,330 400,430 300,430 Z">
    <Path.Fill>
      <ImageBrush ImageSource="../Resources/Images/geel.png" Viewbox="0,0,4,4" ViewboxUnits="Absolute" Viewport="300,330,100,100" ViewportUnits="Absolute"/>
    </Path.Fill>
  </Path>
  <Path Data="M 50,400 L 150,400 150,450 50,450 Z" Fill="#FF000000" Opacity="0.5"/>
  <Glyphs FontUri="../Resources/Fonts/${FONT_GUID}.odttf" FontRenderingEmSize="60" OriginX="500" OriginY="400" UnicodeString="Hallo &amp; co" Fill="#FF000000"/>
</FixedPage>`;

const BLAD2 = `<FixedPage ${NS} Width="816" Height="1056">
  <Path Stroke="#FF000000" StrokeThickness="2">
    <Path.Data>
      <PathGeometry>
        <PathFigure StartPoint="100,500" IsClosed="false">
          <ArcSegment Point="300,500" Size="100,100" RotationAngle="0" IsLargeArc="false" SweepDirection="Clockwise"/>
          <PolyLineSegment Points="300,600 100,600"/>
        </PathFigure>
      </PathGeometry>
    </Path.Data>
  </Path>
  <Glyphs FontUri="../Resources/Fonts/ontbreekt.ttf" FontRenderingEmSize="20" OriginX="100" OriginY="700" UnicodeString="Plattegrond" Fill="#FF000000"/>
</FixedPage>`;

function pakketBestanden({ metReeks = true } = {}) {
  const lijst = [
    { name: 'Documents/1/Pages/2.fpage', data: BLAD2 },
    { name: 'Documents/1/Pages/1.fpage', data: BLAD1 },
    { name: 'Documents/1/Resources/Images/geel.png', data: png(4, 4, [255, 255, 0]) },
    { name: `Documents/1/Resources/Fonts/${FONT_GUID}.odttf`, data: ontsleutelFont(`/${FONT_GUID}.odttf`, LIBERATION) },
  ];
  if (metReeks) {
    lijst.push(
      { name: '_rels/.rels', data: '<?xml version="1.0" encoding="utf-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="R0" Type="http://schemas.openxps.org/oxps/v1.0/fixedrepresentation" Target="/FixedDocumentSequence.fdseq"/></Relationships>' },
      { name: 'FixedDocumentSequence.fdseq', data: `<FixedDocumentSequence xmlns="http://schemas.openxps.org/oxps/v1.0"><DocumentReference Source="Documents/1/FixedDocument.fdoc"/></FixedDocumentSequence>` },
      { name: 'Documents/1/FixedDocument.fdoc', data: `<FixedDocument xmlns="http://schemas.openxps.org/oxps/v1.0"><PageContent Source="Pages/1.fpage"/><PageContent Source="Pages/2.fpage"/></FixedDocument>` },
    );
  }
  return lijst;
}

const testPakket = (opties) => zipDeflate(pakketBestanden(opties));

// ── XML en pakket ────────────────────────────────────────────────────────────

test('XML: elementen, attributen, entiteiten, commentaar en voorvoegsels', () => {
  const x = leesXml('\ufeff<?xml version="1.0"?><!-- c --><a:Wortel b="1 &lt; 2" c=\'&#65;&#x42;\'><Kind x:Key="k"/><Kind><Klein/></Kind></a:Wortel>');
  assert.equal(x.naam, 'Wortel');
  assert.equal(x.attrs.b, '1 < 2');
  assert.equal(x.attrs.c, 'AB');
  assert.equal(x.kinderen.length, 2);
  assert.equal(x.kinderen[0].attrs['x:Key'], 'k');
  assert.equal(x.kinderen[1].kinderen[0].naam, 'Klein');
});

test('onderdeelnamen en relatieve verwijzingen', () => {
  assert.equal(normaliseerDeel('Documents\\1/./Pages/../Pages/1.fpage'), '/Documents/1/Pages/1.fpage');
  assert.equal(normaliseerDeel('/Res/Mijn%20Font.ttf'), '/Res/Mijn Font.ttf');
  assert.equal(losVerwijzingOp('/Documents/1/Pages/1.fpage', '../Resources/a.png'), '/Documents/1/Resources/a.png');
  assert.equal(losVerwijzingOp('/Documents/1/Pages/1.fpage', '/b.png'), '/b.png');
  assert.equal(losVerwijzingOp('/x.fpage', 'http://elders/a.png'), null);
});

test('bladen volgen de documentreeks, hoofdletterongevoelig', async () => {
  const p = openPakket(await testPakket());
  const bladen = await zoekBladen(p);
  assert.deepEqual(bladen.map((b) => b.deel), ['/Documents/1/Pages/1.fpage', '/Documents/1/Pages/2.fpage']);
  assert.ok(await p.lees('/documents/1/pages/1.FPAGE'));
});

test('zonder documentreeks: elke FixedPage op natuurlijke volgorde', async () => {
  const bestanden = [
    { name: 'p/10.fpage', data: `<FixedPage ${NS} Width="96" Height="96"/>` },
    { name: 'p/9.fpage', data: `<FixedPage ${NS} Width="96" Height="96"/>` },
  ];
  const bladen = await zoekBladen(openPakket(zipStore(bestanden)));
  assert.deepEqual(bladen.map((b) => b.deel), ['/p/9.fpage', '/p/10.fpage']);
});

test('een onderdeel in stukken wordt weer een geheel', async () => {
  const p = openPakket(zipStore([
    { name: 'a.fpage/[1].last.piece', data: 'wereld' },
    { name: 'a.fpage/[0].piece', data: 'hallo ' },
  ]));
  assert.equal(await p.leesTekst('/a.fpage'), 'hallo wereld');
});

test('een verborgen font is terug te lezen en de sleutel volgt de GUID-bytevolgorde', () => {
  const naam = `/F/${FONT_GUID}.odttf`;
  const verborgen = ontsleutelFont(naam, LIBERATION);
  assert.notDeepEqual(verborgen.subarray(0, 32), LIBERATION.subarray(0, 32));
  assert.deepEqual(verborgen.subarray(32, 64), LIBERATION.subarray(32, 64));
  assert.deepEqual(ontsleutelFont(naam, verborgen), LIBERATION);
  // Byte 0 gaat met de laatste GUID-byte (F0), byte 12 met de eerste (0F).
  assert.equal(verborgen[0] ^ LIBERATION[0], 0xf0);
  assert.equal(verborgen[12] ^ LIBERATION[12], 0x0f);
  assert.equal(verborgen[8] ^ LIBERATION[8], 0x69);
  // Geen .odttf: ongemoeid.
  assert.equal(ontsleutelFont('/F/a.ttf', LIBERATION), LIBERATION);
});

// ── Geometrie ────────────────────────────────────────────────────────────────

test('verkorte padtaal: vulregel, absolute en relatieve opdrachten, sluiten', () => {
  const p = leesPadData('F1 M 10,10 L 20,10 h 5 v 5 Z m 1,1 l 2,0 2,2');
  assert.equal(p.evenOdd, false);
  assert.equal(p.figuren.length, 2);
  assert.deepEqual(p.figuren[0].start, [10, 10]);
  assert.deepEqual(p.figuren[0].segmenten.map((s) => s.p), [[20, 10], [25, 10], [25, 15]]);
  assert.equal(p.figuren[0].gesloten, true);
  // Na Z begint m bij het startpunt van de vorige figuur.
  assert.deepEqual(p.figuren[1].start, [11, 11]);
  assert.deepEqual(p.figuren[1].segmenten.map((s) => s.p), [[13, 11], [15, 13]]);
  assert.equal(leesPadData('M0,0L1,1').evenOdd, true, 'standaard EvenOdd');
});

test('krommen: C, S, Q en compacte getallen', () => {
  const p = leesPadData('M0,0 C 0,10 10,10 10,0 S 20,-10 20,0 Q 25,10 30,0 L-5-5');
  const s = p.figuren[0].segmenten;
  assert.equal(s[0].type, 'C');
  assert.deepEqual(s[1].c1, [10, -10], 'S spiegelt het vorige controlepunt');
  assert.deepEqual(s[2].p, [30, 0]);
  assert.ok(Math.abs(s[2].c1[0] - (20 + (2 / 3) * 5)) < 1e-9, 'Q wordt kubisch');
  assert.deepEqual(s[3].p, [-5, -5]);
});

test('bogen: eindpunt klopt en de tussenpunten liggen op de cirkel', () => {
  const k = boogNaarKrommen(100, 500, 100, 100, 0, false, true, 300, 500);
  assert.ok(k.length >= 2);
  assert.deepEqual(k.at(-1).p, [300, 500]);
  // Rechtsom met y omlaag: de boog gaat via (200, 400).
  const midden = k[0].p;
  assert.ok(Math.abs(Math.hypot(midden[0] - 200, midden[1] - 500) - 100) < 1e-6);
  assert.ok(midden[1] < 500);
  const via = leesPadData('M 100,500 A 100,100 0 0 1 300,500').figuren[0].segmenten;
  assert.deepEqual(via.map((s) => s.p.map(Math.round)), k.map((s) => s.p.map(Math.round)));
});

test('PathGeometry-element met figuren, segmenten en IsFilled/IsStroked', () => {
  const xml = leesXml(`<PathGeometry FillRule="NonZero"><PathFigure StartPoint="0,0" IsClosed="true" IsFilled="false">
    <PolyLineSegment Points="10,0 10,10" IsStroked="false"/><PolyBezierSegment Points="5,15 0,15 0,10"/></PathFigure></PathGeometry>`);
  const geo = leesPathGeometry(xml, () => [2, 0, 0, 2, 1, 1]);
  assert.equal(geo.evenOdd, false);
  const f = geo.figuren[0];
  assert.equal(f.gevuld, false);
  assert.deepEqual(f.start, [1, 1], 'Transform toegepast');
  assert.deepEqual(f.segmenten[0].p, [21, 1]);
  assert.equal(f.segmenten[0].getekend, false);
  // Voor de lijn wordt een niet-getekend segment een sprong.
  const ops = padOperatoren(geo.figuren, { voorLijn: true });
  assert.equal(ops[1], '21 1 m');
  assert.deepEqual(padOperatoren(geo.figuren, { alleenGevuld: true }), []);
});

test('kleuren: #RRGGBB, #AARRGGBB en scRGB', () => {
  assert.deepEqual(leesKleur('#FF0000'), { rgb: [1, 0, 0], alpha: 1 });
  const k = leesKleur('#800000FF');
  assert.ok(Math.abs(k.alpha - 128 / 255) < 1e-9);
  assert.deepEqual(k.rgb, [0, 0, 1]);
  const sc = leesKleur('sc#1,1,0.2140,0');
  assert.ok(Math.abs(sc.rgb[1] - 0.5) < 0.01, 'lineair naar sRGB');
  assert.equal(leesKleur('rood'), null);
});

test('Glyphs-indices: indexen, voortgang, verschuiving en clusters', () => {
  const g = leesGlyphIndices(';,50;12,60,5,-3;(2:1)40', 'abcde');
  assert.equal(g.length, 4);
  assert.deepEqual(g.slice(0, 3).map((x) => [x.index, x.voortgang, x.tekst]), [[null, null, 'a'], [null, 50, 'b'], [12, 60, 'c']]);
  assert.equal(g[2].u, 5);
  assert.equal(g[2].v, -3);
  assert.equal(g[3].tekst, 'de');
  assert.equal(g[3].index, 40);
  assert.deepEqual(leesGlyphIndices('', '{}{x}').map((x) => x.tekst), ['{', 'x', '}']);
});

test('beeld-DPI uit pHYs', () => {
  assert.deepEqual(beeldDpi(png(2, 2, [0, 0, 0])), [96, 96]);
  const [x] = beeldDpi(png(2, 2, [0, 0, 0], 300));
  assert.ok(Math.abs(x - 300) < 0.1);
});

// ── De omzetting ─────────────────────────────────────────────────────────────

function inhoudVan(pdf, index) {
  const page = pdf.getPage(index);
  let contents = page.node.get(PDFName.of('Contents'));
  contents = pdf.context.lookup(contents);
  const stromen = contents instanceof PDFArray ? contents.asArray().map((r) => pdf.context.lookup(r)) : [contents];
  return stromen.map((s) => {
    assert.ok(s instanceof PDFRawStream);
    const filter = s.dict.get(PDFName.of('Filter'));
    return filter ? inflateSync(s.contents).toString('latin1') : Buffer.from(s.contents).toString('latin1');
  }).join('\n');
}

test('DWFx wordt een PDF met een pagina per blad op de juiste maat, met vectoren', async () => {
  const { pdfBytes, paginas, waarschuwingen } = await dwfxNaarPdf(await testPakket(), { titel: 'Plan.dwfx' });
  assert.deepEqual(paginas, [{ breedtePt: 720, hoogtePt: 360 }, { breedtePt: 612, hoogtePt: 792 }]);
  assert.deepEqual(waarschuwingen, ['font'], 'alleen het ontbrekende font van blad 2');
  const pdf = await PDFDocument.load(pdfBytes);
  assert.equal(pdf.getPageCount(), 2);
  assert.deepEqual(pdf.getPage(0).getSize(), { width: 720, height: 360 });
  assert.deepEqual(pdf.getPage(1).getSize(), { width: 612, height: 792 });
  assert.equal(pdf.getTitle(), 'Plan.dwfx');

  const een = inhoudVan(pdf, 0);
  assert.match(een, /^0\.75 0 0 -0\.75 0 360 cm/, 'van 1/96 inch met y omlaag naar punten');
  assert.match(een, /50 50 m\n250 50 l\n250 250 l\n50 250 l\nh\nf\n/, 'rood vierkant, NonZero');
  assert.match(een, /1 0 0 rg/);
  assert.match(een, /500 50 m\n600 50 l\n600 150 l\n500 150 l\nh\nf\*/, 'geometrie uit de bronnen, EvenOdd');
  assert.match(een, /0 0 1 rg/);
  assert.match(een, /0 1 0 RG\n8 w\n5 M\n50 300 m\n450 300 l\nS/);
  assert.match(een, /1 0 0 1 700 0 cm\n0 0 m\n100 0 l\n100 100 l\n0 100 l\nh\nW\* n/, 'Canvas: transformatie en uitsnede');
  assert.match(een, /\/Im-?\d* Do/, 'afbeelding');
  assert.match(een, /\/GS-?\d* gs/, 'doorzichtigheid');
  assert.match(een, / c\n/, 'glyph-contouren als krommen');
  assert.match(een, /BT\n3 Tr\n/, 'onzichtbare tekst om te zoeken');

  const twee = inhoudVan(pdf, 1);
  assert.match(twee, /100 500 m\n(?:[-\d. ]+ c\n)+300 600 l\n100 600 l\nS/, 'boog en polylijn, open figuur');
  assert.match(twee, /BT\n\/F-?\d* 20 Tf/, 'zonder font: zichtbare tekst in een standaardfont');
});

test('pdf.js tekent het resultaat en vindt de tekst', async () => {
  const { pdfBytes } = await dwfxNaarPdf(await testPakket());
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: pdfBytes.slice(), isEvalSupported: false, verbosity: 0 }).promise;
  try {
    const tekst = async (n) => (await (await doc.getPage(n)).getTextContent()).items.map((i) => i.str).join('');
    assert.match(await tekst(1), /Hallo & co/);
    assert.match(await tekst(2), /Plattegrond/);

    let canvasMod = null;
    try { canvasMod = await import('@napi-rs/canvas'); } catch { canvasMod = null; }
    if (!canvasMod) return;
    const page = await doc.getPage(1);
    const schaal = 96 / 72;
    const canvas = canvasMod.createCanvas(960, 480);
    await page.render({ canvas, viewport: page.getViewport({ scale: schaal }), background: '#ffffff', annotationMode: 0 }).promise;
    const ctx = canvas.getContext('2d');
    const px = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3));
    assert.deepEqual(px(150, 150), [255, 0, 0], 'rood');
    assert.deepEqual(px(550, 100), [0, 0, 255], 'blauw uit de bronnen');
    assert.deepEqual(px(250, 300), [0, 255, 0], 'groene lijn');
    assert.deepEqual(px(750, 50), [0, 0, 0], 'Canvas binnen de uitsnede');
    assert.deepEqual(px(850, 50), [255, 255, 255], 'buiten de uitsnede blijft leeg');
    assert.deepEqual(px(350, 380), [255, 255, 0], 'gele afbeelding');
    const grijs = px(100, 425);
    assert.ok(grijs.every((c) => c > 100 && c < 155), `halfdoorzichtig zwart: ${grijs}`);
    let donker = 0;
    for (let x = 500; x < 800; x += 2) for (let y = 350; y < 400; y += 2) if (px(x, y)[0] < 100) donker++;
    assert.ok(donker > 50, `tekst getekend (${donker})`);
  } finally {
    await doc.loadingTask.destroy();
  }
});

test('een groot blad: tienduizenden paden en een pad met honderdduizenden punten', async () => {
  const paden = [];
  for (let i = 0; i < 60000; i++) paden.push(`<Path Data="M ${i % 900},${(i / 900) | 0} l 1,0 0,1 z" Fill="#FF000000"/>`);
  const punten = Array.from({ length: 150000 }, (_, i) => `${(i % 1000) / 1.3},${i / 200}`).join(' ');
  const blad = `<FixedPage ${NS} Width="1000" Height="800">${paden.join('')}<Path Data="M 0,0 L ${punten}" Stroke="#FF000000"/></FixedPage>`;
  const pakket = await zipDeflate([{ name: 'groot/1.fpage', data: blad }]);
  const begin = Date.now();
  const { pdfBytes, paginas } = await dwfxNaarPdf(pakket);
  assert.equal(paginas.length, 1);
  const inhoud = inhoudVan(await PDFDocument.load(pdfBytes), 0);
  assert.equal(inhoud.match(/\nf\*\nQ/g)?.length, 60000, 'standaard EvenOdd');
  assert.ok(inhoud.endsWith('S\nQ'));
  assert.equal(inhoud.match(/ l\n/g)?.length, 60000 * 2 + 150000, 'elk punt van de lange lijn');
  assert.ok(Date.now() - begin < 60000, `${Date.now() - begin} ms`);
});

// Het bestand zoals een andere lezer het tekent (het desktoppad tekent het
// bestand zelf): dezelfde meetpunten.
let mupdf = null;
try { mupdf = await import('mupdf'); } catch { mupdf = null; }

test('een tweede PDF-lezer tekent hetzelfde', { skip: mupdf ? false : 'mupdf ontbreekt' }, async () => {
  const { pdfBytes } = await dwfxNaarPdf(await testPakket());
  const doc = mupdf.Document.openDocument(pdfBytes, 'application/pdf');
  let page;
  let pix;
  try {
    page = doc.loadPage(0);
    pix = page.toPixmap(mupdf.Matrix.scale(96 / 72, 96 / 72), mupdf.ColorSpace.DeviceRGB, false, true);
    assert.equal(pix.getWidth(), 960);
    assert.equal(pix.getHeight(), 480);
    const data = pix.getPixels();
    const px = (x, y) => Array.from(data.slice((y * 960 + x) * 3, (y * 960 + x) * 3 + 3));
    assert.deepEqual(px(150, 150), [255, 0, 0]);
    assert.deepEqual(px(550, 100), [0, 0, 255]);
    assert.deepEqual(px(250, 300), [0, 255, 0]);
    assert.deepEqual(px(750, 50), [0, 0, 0]);
    assert.deepEqual(px(850, 50), [255, 255, 255]);
    assert.deepEqual(px(350, 380), [255, 255, 0]);
    let donker = 0;
    for (let x = 500; x < 800; x += 2) for (let y = 350; y < 400; y += 2) if (px(x, y)[0] < 100) donker++;
    assert.ok(donker > 50, `tekst getekend (${donker})`);
  } finally {
    pix?.destroy();
    page?.destroy();
    doc.destroy();
  }
});

// ── DWF, herkenning en foutmeldingen ─────────────────────────────────────────

test('herkennen van DWF en DWFx', async () => {
  assert.equal(isDwfBestand('C:\\a\\Plan.DWFx'), true);
  assert.equal(isDwfBestand('plan.dwf'), true);
  assert.equal(isDwfBestand('plan.dwg'), false);
  assert.equal(pdfNaamVoorDwf('C:\\a\\Plan.v2.dwfx'), 'Plan.v2.pdf');
  assert.equal(dwfSoort(new TextEncoder().encode('(DWF V06.00)PK..')), 'klassiek');
  assert.equal(dwfSoort(await testPakket()), 'pakket');
  assert.equal(dwfSoort(new Uint8Array([1, 2, 3, 4])), 'onbekend');
});

test('klassiek DWF of een pakket zonder bladen: een duidelijke fout, geen stilte', async () => {
  await assert.rejects(dwfNaarPdf(new TextEncoder().encode('(DWF V06.00)PK\u0003\u0004'), 'a.dwf'), (e) => e.sleutel === 'classicNotSupported');
  const zonderBladen = zipStore([{ name: 'descriptor.xml', data: '<x/>' }, { name: 'a.w2d', data: 'w' }]);
  await assert.rejects(dwfNaarPdf(zonderBladen, 'b.dwf'), (e) => e.sleutel === 'classicNotSupported');
  await assert.rejects(dwfNaarPdf(zonderBladen, 'b.dwfx'), (e) => e.sleutel === 'noSheets');
  await assert.rejects(dwfNaarPdf(new Uint8Array([1, 2, 3, 4]), 'c.dwfx'), (e) => e.sleutel === 'notADrawing');
  const ok = await dwfNaarPdf(await testPakket(), 'd.dwfx');
  assert.equal(ok.paginas.length, 2);
});

test('elke taal heeft de meldingen, met de plaatshouders van het Engels', () => {
  const map = hier('../../i18n/locales/');
  const talen = readdirSync(map);
  assert.ok(talen.length >= 40);
  const en = JSON.parse(readFileSync(`${map}en/dialogs.json`, 'utf8')).dwfOpen;
  const ph = (s) => [...String(s).matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();
  for (const taal of talen) {
    const t = JSON.parse(readFileSync(`${map}${taal}/dialogs.json`, 'utf8')).dwfOpen;
    for (const k of ['classicNotSupported', 'notADrawing', 'noSheets', 'failed']) {
      assert.equal(typeof t?.[k], 'string', `${taal}: ${k}`);
      assert.deepEqual(ph(t[k]), ph(en[k]), `${taal}: ${k}`);
    }
  }
  assert.match(en.classicNotSupported, /DWF files are not supported yet; DWFx files are/);
});

// ── Aansluiting op de open-routes ────────────────────────────────────────────

test('Openen, slepen en de automatiseringskoppeling sturen DWF/DWFx naar de omzetting', () => {
  const loader = bron('../loader.js');
  const open = loader.slice(loader.indexOf('export async function openPDFFile('));
  // De lijst en de verdeling staan op één plek (#1602): document-extensies.js
  // en open-omzetten.js.
  assert.match(open, /openFileDialog\(\[\.\.\.DOCUMENT_EXTENSIES\]/);
  assert.match(open, /await openOmzetten\(path\)/);
  assert.match(bron('../open-omzetten.js'), /soort === 'dwf'[\s\S]{0,150}openDwfBestand\(pad\)/);
  const setup = bron('../../ui/setup.js');
  assert.match(setup, /await openOmzetten\(filePath\)/);
  assert.match(setup, /openDwf: async \(naam, bytes\) => \{[\s\S]{0,150}openDwfBestand\(naam, \{ bytes \}\)/);
  const mcp = bron('../../mcp-bridge.js');
  assert.match(mcp, /dwfMod\.isDwfBestand\(path\)[\s\S]{0,120}openDwfBestand\(path, \{ melden: false \}\)/);
  // De omzetter staat niet in de startbundel: alleen dynamisch geladen.
  for (const [naam, tekst] of [['loader', loader], ['setup', setup], ['mcp', mcp], ['omzetten', bron('../open-omzetten.js')]]) {
    assert.doesNotMatch(tekst, /^import .*dwfx\//m, naam);
  }
  assert.doesNotMatch(bron('./dwf-openen.js'), /^import .*naar-pdf/m);
});

test('slepen in de browser: een DWFx gaat met zijn bytes naar de omzetting', async () => {
  const { openGesleepteBestanden, soortVanBestand } = await import('../../ui/setup/gesleept-bestand.js');
  assert.equal(soortVanBestand('Plan.DWFX'), 'dwf');
  const geopend = [];
  const uit = await openGesleepteBestanden(
    [{ name: 'Plan.dwfx', arrayBuffer: async () => Uint8Array.from([1, 2]).buffer }],
    { openPdf: async () => {}, openAfbeelding: async () => {}, openDwf: async (n, b) => { geopend.push([n, [...b]]); } },
  );
  assert.deepEqual(geopend, [['Plan.dwfx', [1, 2]]]);
  assert.deepEqual(uit, [{ naam: 'Plan.dwfx', soort: 'dwf', gelukt: true }]);
});

// ── Wat echte DWFx-bladen vragen ─────────────────────────────────────────────

/** Tekent pagina 1 met pdf.js; null als er geen canvas is in deze omgeving. */
async function tekenEerste(pdfBytes, breedte, hoogte) {
  let canvasMod = null;
  try { canvasMod = await import('@napi-rs/canvas'); } catch { canvasMod = null; }
  if (!canvasMod) return null;
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: pdfBytes.slice(), isEvalSupported: false, verbosity: 0 }).promise;
  try {
    const canvas = canvasMod.createCanvas(breedte, hoogte);
    await (await doc.getPage(1)).render({ canvas, viewport: (await doc.getPage(1)).getViewport({ scale: 96 / 72 }), background: '#ffffff', annotationMode: 0 }).promise;
    const ctx = canvas.getContext('2d');
    return (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3));
  } finally {
    await doc.loadingTask.destroy();
  }
}

test('getallen houden genoeg cijfers voor kleine schaalfactoren en nooit een exponent', () => {
  assert.equal(g(9.8353198630431752e-7), '0.000000983532');
  assert.equal(g(-1.23456), '-1.235');
  assert.equal(g(15965817), '15965817');
  assert.equal(g(0.5), '0.5');
  assert.equal(g(1e-13), '0');
  assert.equal(g(-0), '0');
  for (const v of [1e-7, 2.5e-9, 123456789.5, -0.0004, 1 / 3]) assert.doesNotMatch(g(v), /e/i, String(v));
});

test('een blad in grote eenheden met een schaal rond 1e-6 tekent zijn inhoud', async () => {
  // Zo tekenen bladen uit CAD-programma's: coördinaten rond 1e8, schaal 1e-6.
  const blad = `<FixedPage ${NS} Width="400" Height="300"><Canvas RenderTransform="1e-006,0,0,1e-006,0,0">`
    + '<Path Data="M100000000,100000000h200000000v100000000h-200000000z" Fill="#FFFF0000"/></Canvas></FixedPage>';
  const { pdfBytes } = await dwfxNaarPdf(await zipDeflate([{ name: 'cad/1.fpage', data: blad }]));
  assert.match(inhoudVan(await PDFDocument.load(pdfBytes), 0), /0\.000001 0 0 0\.000001 0 0 cm/);
  const px = await tekenEerste(pdfBytes, 400, 300);
  if (!px) return;
  assert.deepEqual(px(200, 150), [255, 0, 0], 'het vlak staat er');
  assert.deepEqual(px(50, 50), [255, 255, 255]);
});

test('herhalende ImageBrush-tegels: het pad krijgt de tegels die het bedekt', async () => {
  const figuren = leesPadData('M0,0 L20,0 L20,10 L0,10 Z').figuren;
  assert.deepEqual(tegelPosities('None', [0, 0, 10, 10], figuren, null).lijst.map((t) => t.slice(0, 2)), [[0, 0]]);
  const flip = tegelPosities('FlipX', [0, 0, 10, 10], figuren, null).lijst;
  assert.deepEqual(flip.map((t) => t.slice(0, 2)), [[0, 0], [1, 0]]);
  assert.equal(flip[0][2], null);
  assert.deepEqual(flip[1][2](10, 0), [-1, 0, 0, 1, 30, 0], 'de oneven tegel gespiegeld om zijn eigen midden');
  // Het pad ligt een tegel boven de Viewport, na de Transform van de kwast.
  assert.deepEqual(tegelPosities('Tile', [0, 0, 100, 100], leesPadData('M100,100 h100 v100 h-100 z').figuren, [1, 0, 0, 1, 100, 200]).lijst.map((t) => t.slice(0, 2)), [[0, -1]]);
  const veel = tegelPosities('Tile', [0, 0, 1, 1], leesPadData('M0,0 h1000 v1000 h-1000 z').figuren, null);
  assert.equal(veel.ingekort, true, 'te veel tegels: een keer, met een waarschuwing');

  const blad = (modus) => `<FixedPage ${NS} Width="400" Height="400"><Path Data="M100,100 h100 v100 h-100 z">`
    + `<Path.Fill><ImageBrush ImageSource="/geel.png" Viewbox="0,0,100,100" ViewboxUnits="Absolute" Viewport="0,0,100,100" ViewportUnits="Absolute" TileMode="${modus}" Transform="1,0,0,1,100,200"/></Path.Fill></Path></FixedPage>`;
  for (const [modus, verwacht] of [['Tile', [255, 255, 0]], ['None', [255, 255, 255]]]) {
    const { pdfBytes } = await dwfxNaarPdf(await zipDeflate([
      { name: 'b/1.fpage', data: blad(modus) }, { name: 'geel.png', data: png(100, 100, [255, 255, 0]) },
    ]));
    const px = await tekenEerste(pdfBytes, 400, 400);
    if (!px) return;
    assert.deepEqual(px(150, 150), verwacht, modus);
  }
});

test('een gewone PNG gaat ongewijzigd de PDF in, andere soorten via het uitpakken', () => {
  const rgb = png(4, 3, [1, 2, 3]);
  const d = pngDoorgeefbaar(rgb);
  assert.equal(d.breedte, 4);
  assert.equal(d.hoogte, 3);
  assert.equal(d.kleuren, 3);
  assert.equal(inflateSync(Buffer.from(d.data)).length, 3 * (1 + 4 * 3), 'de IDAT-stroom met voorspellerbytes');
  const interlaced = rgb.slice();
  interlaced[28] = 1;
  assert.equal(pngDoorgeefbaar(interlaced), null);
  const metTrns = new Uint8Array(Buffer.concat([Buffer.from(rgb.subarray(0, 33)), chunk('tRNS', Buffer.alloc(6)), Buffer.from(rgb.subarray(33))]));
  assert.equal(pngDoorgeefbaar(metTrns), null, 'doorzichtigheid gaat via het uitpakken');
  assert.equal(pngDoorgeefbaar(Uint8Array.from([0xff, 0xd8, 0xff])), null, 'JPEG niet');
});

test('een ingebed font zonder de tekens van de tekst valt terug op een standaardfont', () => {
  const zonder = { hasGlyphForCodePoint: () => false };
  const met = { hasGlyphForCodePoint: () => true };
  assert.equal(fontMistTekens(zonder, leesGlyphIndices(null, 'BEDROOM 103')), true);
  assert.equal(fontMistTekens(met, leesGlyphIndices(null, 'BEDROOM 103')), false);
  assert.equal(fontMistTekens(zonder, leesGlyphIndices('36;40', 'AB')), false, 'met glyph-nummers bepaalt het blad de glyphs');
  assert.equal(fontMistTekens(zonder, leesGlyphIndices(null, '  ')), false, 'alleen spaties');
});
