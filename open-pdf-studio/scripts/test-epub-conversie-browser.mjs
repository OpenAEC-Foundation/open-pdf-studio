// PDF -> EPUB and EPUB -> PDF in the real app (browser build):
//  - a PDF made here (headings, a paragraph with a hyphenated line end, an image,
//    an outline, a highlight with a note, metadata) becomes an EPUB: chapters from
//    the outline, paragraphs rebuilt, the image embedded, the highlight an
//    annotation of the book; the book opens in the reader;
//  - a generated EPUB becomes a PDF: several pages, text that can be extracted in
//    the right order, an outline that points at the right pages, internal and
//    external links, the highlight as a PDF annotation; a chapter whose text no
//    available font can write falls back to page images;
//  - PDF -> EPUB -> PDF keeps the sentences;
//  - the two dialogs (options, loss warning, "open it now?").
//   node scripts/test-epub-conversie-browser.mjs
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument, StandardFonts, PDFName, PDFHexString, PDFString, rgb } from 'pdf-lib';
import { bouwEpub, PNG_1X1 } from '../js/epub/epub-testhulp.mjs';
import { leesEpub } from '../js/epub/epub-boek.js';
import { leesZip } from '../js/epub/zip.js';
import { BESTAND, parseer, serialiseer, maakAantekening } from '../js/epub/epub-annot-formaat.js';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-epub-conv-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18494, strictPort: false, hmr: false } });
let browser;

// ── De PDF die we zelf maken ──
async function maakPdf() {
  const pdf = await PDFDocument.create();
  const normaal = await pdf.embedFont(StandardFonts.Helvetica);
  const vet = await pdf.embedFont(StandardFonts.HelveticaBold);
  const plaatje = await pdf.embedPng(PNG_1X1);
  const p1 = pdf.addPage([595, 842]);
  const p2 = pdf.addPage([595, 842]);
  const tekst = (p, t, y, { f = normaal, size = 11 } = {}) => p.drawText(t, { x: 72, y, size, font: f, color: rgb(0, 0, 0) });
  tekst(p1, 'Chapter One', 760, { f: vet, size: 24 });
  tekst(p1, 'The old lighthouse stood on a cliff above the rest-', 720);
  tekst(p1, 'less sea and guided every ship safely home.', 705);
  // Een regel in losse stukken, zoals veel programma's het schrijven; twee stukken zijn links.
  {
    let x = 72;
    const stukken = ['A ', 'second paragraph', ' follows ', 'here', ' with other words.'];
    const plek = [];
    for (const st of stukken) {
      p1.drawText(st, { x, y: 670, size: 11, font: normaal });
      plek.push([x, x + normaal.widthOfTextAtSize(st, 11)]);
      x += normaal.widthOfTextAtSize(st, 11);
    }
    var linkExtern = plek[1]; var linkIntern = plek[3];
  }
  tekst(p2, 'Chapter Two', 760, { f: vet, size: 24 });
  tekst(p2, 'Another chapter begins with a short paragraph.', 720);
  p2.drawImage(plaatje, { x: 72, y: 540, width: 200, height: 120 });
  tekst(p2, 'Text after the picture.', 500);
  // Markering met notitie op "lighthouse stood"
  const x1 = 72 + normaal.widthOfTextAtSize('The old ', 11);
  const x2 = x1 + normaal.widthOfTextAtSize('lighthouse stood', 11);
  const ctx = pdf.context;
  const markering = ctx.register(ctx.obj({
    Type: 'Annot', Subtype: 'Highlight', Rect: [x1, 717, x2, 731], QuadPoints: [x1, 731, x2, 731, x1, 717, x2, 717],
    C: [1, 1, 0], F: 4, Contents: PDFHexString.fromText('remember this'), T: PDFHexString.fromText('Kim'),
  }));
  p1.node.addAnnot(markering);
  p1.node.addAnnot(ctx.register(ctx.obj({
    Type: 'Annot', Subtype: 'Link', Rect: [linkExtern[0], 667, linkExtern[1], 681], Border: [0, 0, 0],
    A: ctx.obj({ Type: 'Action', S: 'URI', URI: PDFString.of('https://example.org/uit-de-pdf') }),
  })));
  p1.node.addAnnot(ctx.register(ctx.obj({
    Type: 'Annot', Subtype: 'Link', Rect: [linkIntern[0], 667, linkIntern[1], 681], Border: [0, 0, 0],
    Dest: ctx.obj([p2.ref, PDFName.of('XYZ'), 0, 800, null]),
  })));
  // Outline: Chapter One (p1), Chapter Two (p2) met een kind
  const wortel = ctx.nextRef();
  const [a, b, c] = [ctx.nextRef(), ctx.nextRef(), ctx.nextRef()];
  const dest = (p) => ctx.obj([p.ref, PDFName.of('XYZ'), 0, 800, null]);
  ctx.assign(a, ctx.obj({ Title: PDFHexString.fromText('Chapter One'), Parent: wortel, Next: b, Dest: dest(p1) }));
  ctx.assign(b, ctx.obj({ Title: PDFHexString.fromText('Chapter Two'), Parent: wortel, Prev: a, First: c, Last: c, Count: 1, Dest: dest(p2) }));
  ctx.assign(c, ctx.obj({ Title: PDFHexString.fromText('The picture'), Parent: b, Dest: dest(p2) }));
  ctx.assign(wortel, ctx.obj({ Type: 'Outlines', First: a, Last: b, Count: 3 }));
  pdf.catalog.set(PDFName.of('Outlines'), wortel);
  pdf.setTitle('The Lighthouse');
  pdf.setAuthor('Kim Writer');
  return pdf.save();
}

// ── Het EPUB-boek dat we zelf maken ──
const vul = Array.from({ length: 40 }, (_, i) => `<p>Zin nummer ${i + 1} van het eerste hoofdstuk over de zee en de wind.</p>`);
const hoofdstuk1 = `<h1 id="begin">Eerste hoofdstuk</h1><p>De eerste zin van het boek staat hier.</p>${vul.join('')}`;
const tekst1 = 'Eerste hoofdstuk' + 'De eerste zin van het boek staat hier.' + vul.map((p) => p.replace(/<[^>]*>/g, '')).join('');
const citaat = 'Zin nummer 3 van het eerste hoofdstuk';
const start = tekst1.indexOf(citaat);
const annotaties = serialiseer([maakAantekening({ pad: 'OEBPS/tekst/hfd1.xhtml', spine: 0, start, einde: start + citaat.length, citaat, kleur: 'blue', notitie: 'Belangrijk', auteur: 'Kim' })], { boekId: 'x', titel: 'Boek' });
const boek = bouwEpub({
  titel: 'Het boek voor PDF', auteur: 'Pat Schrijver', taal: 'nl',
  hoofdstukken: [
    { titel: 'Eerste hoofdstuk', html: hoofdstuk1 },
    { titel: 'Tweede hoofdstuk', html: '<h1>Tweede hoofdstuk</h1><p>Een tweede hoofdstuk met een <a href="hfd1.xhtml#begin">link naar het begin</a> en een <a href="https://example.org/x">externe link</a>.</p><p><img src="../afb/cover.png" alt="plaatje" width="100" height="60"/></p><p>Laatste zin van het tweede hoofdstuk.</p>' },
    { titel: 'Derde hoofdstuk', html: '<h1>Derde hoofdstuk</h1><p>Привет мир, dit is een hoofdstuk met Cyrillisch.</p>' },
    // Een rechts-naar-links-hoofdstuk zoals echte boeken het hebben: een eigen lettertype (@font-face), een
    // naamruimte-attribuut (epub:type), xml:lang, entiteiten en een element met een voorvoegsel, die het
    // omzetten naar paginabeelden eerder liet mislukken.
    { titel: 'Arabisch hoofdstuk', html: '<style>@font-face { font-family: "ToetsFont"; src: url("../fonts/toets.ttf"); } .ar { font-family: "ToetsFont", serif; }</style>'
      + '<section epub:type="chapter" dir="rtl" lang="ar" xml:lang="ar"><h1 id="ar1" epub:type="title">مرحبا بالعالم</h1>'
      + '<p class="ar" dir="rtl">السلام عليكم &nbsp;&copy;&mdash; هذا نص عربي مع <o:p>عنصر</o:p> وبعض الكلمات اللاتينية: Latin words stay searchable.</p></section>' },
  ],
  extra: [{ naam: BESTAND, data: annotaties }, { naam: 'OEBPS/fonts/toets.ttf', data: readFileSync(new URL('../public/pdfjs/web/standard_fonts/LiberationSans-Regular.ttf', import.meta.url)), opslaan: true }],
});

const lees = async (stream) => { const delen = []; for await (const d of stream) delen.push(d); return new Uint8Array(Buffer.concat(delen)); };
const norm = (s) => s.replace(/\s+/g, ' ').trim();

try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1300, height: 800 }, acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });
  const frame = () => page.frameLocator('.epub-frame');
  const open = (naam, bytes) => page.evaluate(async ({ naam, bytes }) => {
    const { cacheWebFile } = await import('/js/core/platform.js');
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDFIfNeeded } = await import('/js/pdf/loader.js');
    cacheWebFile(naam, new Uint8Array(bytes));
    const { index } = createTab(naam);
    await loadPDFIfNeeded(naam, index);
    return index;
  }, { naam, bytes: Array.from(bytes) });
  const wachtOpPdf = () => page.waitForFunction(async () => !!(await import('/js/core/state.ts')).getActiveDocument()?.pdfDoc, null, { timeout: 30000 });
  const wachtOpBoek = () => page.waitForSelector('#epub-view.epub-aan', { timeout: 30000 });
  const tekstPerPagina = (naam) => page.evaluate(async (naam) => {
    const { state } = await import('/js/core/state.ts');
    const d = state.documents.find((x) => x.fileName === naam);
    const uit = [];
    for (let i = 1; i <= d.pdfDoc.numPages; i++) uit.push((await (await d.pdfDoc.getPage(i)).getTextContent()).items.map((x) => x.str).join(' '));
    return uit;
  }, naam);

  // ═════ A. PDF -> EPUB ═════
  const pdfBytes = await maakPdf();
  await open('lighthouse.pdf', pdfBytes);
  await wachtOpPdf();
  const conv = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const m = await import('/js/epub/pdf-naar-epub.js');
    const r = await m.converteerPdfNaarEpub({ doc: getActiveDocument(), pages: [1, 2], afbeeldingen: true });
    return { ...r, bytes: Array.from(r.bytes) };
  });
  const epubBytes = Uint8Array.from(conv.bytes);
  assert.equal(conv.hoofdstukken, 2, 'two chapters, from the outline');
  assert.equal(conv.soort, 'bladwijzers');
  const zip = leesZip(epubBytes);
  assert.equal(zip.invoeren[0].naam, 'mimetype');
  assert.equal(zip.invoeren[0].methode, 0);
  const b = await leesEpub(epubBytes);
  assert.equal(b.metadata.titel, 'The Lighthouse');
  assert.equal(b.metadata.auteur, 'Kim Writer');
  assert.equal(b.spine.length, 2);
  assert.deepEqual(b.toc.map((t) => t.label), ['Chapter One', 'Chapter Two']);
  assert.deepEqual(b.toc[1].kinderen.map((t) => t.label), ['The picture']);
  const h1 = await b.leesTekst(b.spine[0].pad);
  assert.match(h1, /<h1[^>]*>(<span id="p1"><\/span>)?Chapter One<\/h1>/);
  assert.match(h1, /restless sea and guided every ship safely home\./, 'the hyphenated line end is joined');
  assert.ok(!/rest-/.test(h1));
  assert.match(h1, /<a href="https:\/\/example\.org\/uit-de-pdf">second paragraph<\/a>/, 'an external link of the PDF is kept (pdf.js 6 has no convertToViewportRectangle)');
  assert.match(h1, /<a href="h002\.xhtml#p2">here<\/a>/, 'an internal link points at the right chapter and page anchor');
  assert.equal((h1.match(/<p>/g) || []).length, 2, 'two paragraphs');
  const h2 = await b.leesTekst(b.spine[1].pad);
  assert.match(h2, /<img src="\.\.\/afb\/p2-1\.png"/);
  const png = await zip.lees('OEBPS/afb/p2-1.png');
  assert.deepEqual([...png.slice(0, 4)], [137, 80, 78, 71]);
  assert.ok(zip.heeft(BESTAND), 'the highlight became an annotation of the book');
  const gelezen = parseer(new TextDecoder().decode(await zip.lees(BESTAND)));
  assert.equal(gelezen.annotaties.length, 1);
  assert.equal(gelezen.annotaties[0].citaat, 'lighthouse stood');
  assert.equal(gelezen.annotaties[0].notitie, 'remember this');
  assert.equal(gelezen.annotaties[0].auteur, 'Kim');
  assert.equal(conv.aantekeningen, 1);

  // Het resultaat opent in de lezer
  await open('lighthouse-uit-pdf.epub', epubBytes);
  await wachtOpBoek();
  await frame().locator('#epub-inhoud h1', { hasText: 'Chapter One' }).waitFor();
  assert.equal(await page.evaluate(async () => (await import('/js/core/state.ts')).getActiveDocument().epub.hoofdstukken), 2);
  assert.equal(await frame().locator('#epub-inhoud p').count(), 2, 'reflowable paragraphs');
  assert.match(await frame().locator('#epub-inhoud').innerText(), /restless sea/);
  await page.waitForFunction(() => document.querySelector('.epub-frame').contentDocument.querySelector('span.epub-ann'));
  assert.equal(await frame().locator('span.epub-ann').first().innerText(), 'lighthouse stood', 'the highlight is drawn in the book');
  await page.click('.epub-knop-volgend');
  await frame().locator('#epub-inhoud h1', { hasText: 'Chapter Two' }).waitFor();
  await page.waitForFunction(() => { const i = document.querySelector('.epub-frame').contentDocument.querySelector('img'); return i && i.complete && i.naturalWidth > 0; });

  // ── Het venster: opties, verliesmelding, "nu openen?" ──
  await page.evaluate(async () => {
    const { state } = await import('/js/core/state.ts');
    const { switchToTab } = await import('/js/ui/chrome/tabs.js');
    await switchToTab(state.documents.findIndex((d) => d.fileName === 'lighthouse.pdf'));
  });
  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    (await import('/js/solid/stores/dialogStore.js')).openDialog('epub-export', { doc: getActiveDocument() });
  });
  await page.waitForSelector('.epub-export-dialog');
  assert.equal(await page.locator('.epub-export-geen-tekst').count(), 0, 'text was found: no warning');
  assert.equal(await page.locator('.epub-export-een-per-pagina').isChecked(), false);
  await page.locator('input[name="epub-export-paginas"]').nth(1).check();
  await page.fill('.epub-export-bereik', '1');
  const download = page.waitForEvent('download');
  await page.click('.epub-export-ok');
  await page.waitForSelector('.confirm-dialog');
  assert.match(await page.locator('.confirm-dialog').innerText(), /layout|columns|Layout|opmaak/i, 'the loss warning says what does not carry over');
  await page.click('.confirm-dialog-btn-yes');
  const gedownload = await download;
  assert.equal(gedownload.suggestedFilename(), 'lighthouse.epub');
  const enkel = await leesEpub(await lees(await gedownload.createReadStream()));
  assert.equal(enkel.spine.length, 1, 'only the chosen page range');
  await page.waitForSelector('.confirm-dialog');
  assert.match(await page.locator('.confirm-dialog').innerText(), /lighthouse\.epub/);
  await page.click('.confirm-dialog-btn-yes');
  await wachtOpBoek();
  await frame().locator('#epub-inhoud h1', { hasText: 'Chapter One' }).waitFor();

  // Een scan zonder tekst: het venster zegt het en kiest "één afbeelding per pagina"
  const scan = await PDFDocument.create();
  scan.addPage([300, 400]).drawImage(await scan.embedPng(PNG_1X1), { x: 0, y: 0, width: 300, height: 400 });
  await open('scan.pdf', await scan.save());
  await wachtOpPdf();
  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    (await import('/js/solid/stores/dialogStore.js')).openDialog('epub-export', { doc: getActiveDocument() });
  });
  await page.waitForSelector('.epub-export-geen-tekst');
  assert.equal(await page.locator('.epub-export-een-per-pagina').isChecked(), true, 'one image per page is preselected for a scan');
  await page.evaluate(async () => (await import('/js/solid/stores/dialogStore.js')).closeDialog('epub-export'));
  const scanBoek = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const r = await (await import('/js/epub/pdf-naar-epub.js')).converteerPdfNaarEpub({ doc: getActiveDocument(), pages: [1], eenBeeldPerPagina: true });
    return Array.from(r.bytes);
  });
  const sb = await leesEpub(Uint8Array.from(scanBoek));
  assert.equal(sb.spine.length, 1);
  assert.match(await sb.leesTekst(sb.spine[0].pad), /<img src="\.\.\/afb\/pagina-1\.png"/);
  assert.ok(leesZip(Uint8Array.from(scanBoek)).heeft('OEBPS/afb/pagina-1.png'));

  // Een tekening (groot blad met een paar labels) geeft ook de melding, geen rommelig boek
  const tekening = await PDFDocument.create();
  const tp = tekening.addPage([2384, 1684]);
  const hv = await tekening.embedFont(StandardFonts.Helvetica);
  for (const [i, label] of ['Woonkamer', 'Keuken', 'Slaapkamer 1', 'Gang'].entries()) tp.drawText(label, { x: 200 + i * 400, y: 800, size: 40, font: hv });
  await open('tekening.pdf', await tekening.save());
  await wachtOpPdf();
  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    (await import('/js/solid/stores/dialogStore.js')).openDialog('epub-export', { doc: getActiveDocument() });
  });
  await page.waitForSelector('.epub-export-geen-tekst');
  assert.equal(await page.locator('.epub-export-een-per-pagina').isChecked(), true, 'a drawing with a few labels gets the "no usable text" message and page images');
  await page.evaluate(async () => (await import('/js/solid/stores/dialogStore.js')).closeDialog('epub-export'));

  // ═════ B. EPUB -> PDF ═════
  await open('boek.epub', boek);
  await wachtOpBoek();
  await frame().locator('#epub-inhoud h1', { hasText: 'Eerste hoofdstuk' }).waitFor();
  const pdfUit = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const r = await (await import('/js/epub/epub-naar-pdf.js')).converteerBoekNaarPdf(getActiveDocument(), { papier: 'A4', marge: 'normaal', aantekeningen: true });
    return { ...r, bytes: Array.from(r.bytes) };
  });
  assert.ok(pdfUit.paginas > 2, `several pages (${pdfUit.paginas})`);
  assert.equal(pdfUit.hoofdstukken, 4);
  assert.deepEqual(pdfUit.terugval.map((t) => [t.hoofdstuk, t.reden]), [[2, 'glyphs'], [3, 'rtl']], 'the Cyrillic and the Arabic chapter fall back to page images');
  assert.equal(pdfUit.terugval[1].fonts, 1, 'the font of the book is embedded in the page images');
  assert.equal(pdfUit.terugval[1].fontsMislukt, 0);
  assert.deepEqual(pdfUit.plaatshouders, [], 'no chapter had to be replaced by a placeholder page');
  assert.equal(pdfUit.markeringen, 1);
  const metPdf = await PDFDocument.load(Uint8Array.from(pdfUit.bytes));
  assert.equal(metPdf.getTitle(), 'Het boek voor PDF');
  assert.equal(metPdf.getAuthor(), 'Pat Schrijver');
  const g = metPdf.getPage(0).getSize();
  assert.ok(Math.abs(g.width - 595.28) < 0.1 && Math.abs(g.height - 841.89) < 0.1, 'A4');

  await open('boek.pdf', Uint8Array.from(pdfUit.bytes));
  await wachtOpPdf();
  const paginas = await tekstPerPagina('boek.pdf');
  const alles = norm(paginas.join(' '));
  const volgorde = ['Eerste hoofdstuk', 'De eerste zin van het boek staat hier.', 'Zin nummer 20 van het eerste hoofdstuk over de zee en de wind.', 'Zin nummer 40 van het eerste hoofdstuk', 'Tweede hoofdstuk', 'Een tweede hoofdstuk met een link naar het begin en een externe link.', 'Laatste zin van het tweede hoofdstuk.'];
  let vorige = -1;
  for (const z of volgorde) {
    const i = alles.indexOf(z, vorige + 1);
    assert.ok(i > vorige, `"${z}" is in the PDF text, after the previous one`);
    vorige = i;
  }
  assert.ok(!alles.includes('Привет'), 'characters no font has are not in the text layer');
  assert.ok(alles.includes('dit is een hoofdstuk met Cyrillisch'), 'the Latin text of a page-image chapter stays searchable (invisible text under the image)');
  assert.ok(alles.includes('Latin words stay searchable'));
  assert.ok(!/[\u0600-\u06ff]/.test(alles), 'no Arabic in the text layer, it is in the page image');

  const info = await page.evaluate(async () => {
    const { state } = await import('/js/core/state.ts');
    const d = state.documents.find((x) => x.fileName === 'boek.pdf');
    const uitlijn = await d.pdfDoc.getOutline();
    const index = async (o) => d.pdfDoc.getPageIndex(o.dest[0]);
    const titels = [];
    for (const o of uitlijn) titels.push([o.title, await index(o)]);
    const annots = [];
    for (let i = 1; i <= d.pdfDoc.numPages; i++) {
      for (const a of await (await d.pdfDoc.getPage(i)).getAnnotations()) {
        annots.push({ pagina: i - 1, soort: a.subtype, url: a.url || null, notitie: a.contentsObj?.str || a.contents || '', doel: a.dest ? await d.pdfDoc.getPageIndex(a.dest[0]) : null });
      }
    }
    return { titels, annots, aantal: d.pdfDoc.numPages };
  });
  assert.deepEqual(info.titels.map((t) => t[0]), ['Eerste hoofdstuk', 'Tweede hoofdstuk', 'Derde hoofdstuk', 'Arabisch hoofdstuk']);
  assert.equal(info.titels[0][1], 0);
  assert.ok(info.titels[1][1] > 0 && info.titels[2][1] > info.titels[1][1] && info.titels[3][1] > info.titels[2][1], `the outline points at later pages (${JSON.stringify(info.titels)})`);
  assert.match(paginas[info.titels[1][1]], /Tweede hoofdstuk/, 'the outline entry for chapter two points at the page with its heading');
  assert.ok(info.annots.some((a) => a.soort === 'Link' && a.url === 'https://example.org/x'), 'the external link works');
  assert.ok(info.annots.some((a) => a.soort === 'Link' && a.doel === 0), 'the internal link points at the first page');
  const markering = info.annots.find((a) => a.soort === 'Highlight');
  assert.ok(markering && markering.notitie === 'Belangrijk', 'the highlight is a PDF annotation with its note');
  assert.equal(markering.pagina, 0);
  // Ook de app zelf leest de markering terug
  await page.waitForFunction(async () => (await import('/js/core/state.ts')).state.documents.find((x) => x.fileName === 'boek.pdf')?.annotations?.some((a) => /highlight/i.test(a.type)), null, { timeout: 15000 });

  // De SVG-bron voor de paginabeelden: goed gevormd, zonder blob-adressen, een lettertype dat niet te lezen is wordt geteld
  const svgBron = await page.evaluate(async () => {
    const { maakSvgBron } = await import('/js/epub/epub-naar-pdf.js');
    const goed = URL.createObjectURL(new Blob(['font'], { type: 'font/ttf' }));
    const kapot = URL.createObjectURL(new Blob(['font'], { type: 'font/ttf' }));
    URL.revokeObjectURL(kapot);
    const f = document.createElement('iframe');
    f.setAttribute('sandbox', 'allow-same-origin');
    document.body.appendChild(f);
    f.srcdoc = `<!DOCTYPE html><html><head><style>@font-face { font-family: A; src: url("${goed}"); } @font-face { font-family: B; src: url('${kapot}'); } .x { background: url(${goed}); }</style></head>`
      + '<body><section epub:type="chapter" xml:lang="ar" onclick="x()"><o:p>iets</o:p><p class="x" style="color:red" data-x="1">a &nbsp; b<br>c<script>alert(1)</script></p></section></body></html>';
    await new Promise((r) => { f.onload = r; });
    const r = await maakSvgBron(f.contentDocument);
    f.remove();
    return r;
  });
  assert.ok(!/blob:/.test(svgBron.xhtml), 'no blob address is left in the page-image source');
  assert.ok(!/epub:type|onclick|<script|<o:p/.test(svgBron.xhtml), 'namespace attributes, handlers, scripts and prefixed elements are gone');
  assert.deepEqual([svgBron.hulp.fonts, svgBron.hulp.fontsMislukt], [1, 1], 'one font embedded, one that could not be read is counted');
  assert.match(svgBron.xhtml, /data:font\/ttf;base64/);

  // Het venster in de lezer: Letter, smalle marges, "nu openen?" -> nee
  await page.evaluate(async () => {
    const { state } = await import('/js/core/state.ts');
    const { switchToTab } = await import('/js/ui/chrome/tabs.js');
    await switchToTab(state.documents.findIndex((d) => d.fileName === 'boek.epub'));
  });
  await page.waitForSelector('#epub-view.epub-aan');
  await page.click('.epub-knop-pdf');
  await page.waitForSelector('.epub-pdf-dialog');
  assert.equal(await page.locator('.epub-pdf-papier option').count(), 3);
  await page.selectOption('.epub-pdf-papier', 'Letter');
  await page.selectOption('.epub-pdf-marge', 'smal');
  const dlPdf = page.waitForEvent('download');
  await page.click('.epub-pdf-ok');
  const geschreven = await dlPdf;
  assert.equal(geschreven.suggestedFilename(), 'boek.pdf');
  const letter = await PDFDocument.load(await lees(await geschreven.createReadStream()));
  assert.deepEqual([letter.getPage(0).getSize().width, letter.getPage(0).getSize().height], [612, 792]);
  await page.waitForSelector('.confirm-dialog');
  assert.match(await page.locator('.confirm-dialog').innerText(), /boek\.pdf/);
  await page.click('.confirm-dialog-btn-no');

  // ═════ C. PDF -> EPUB -> PDF ═════
  await open('rondje.epub', epubBytes);
  await wachtOpBoek();
  await frame().locator('#epub-inhoud h1', { hasText: 'Chapter One' }).waitFor();
  const rond = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const r = await (await import('/js/epub/epub-naar-pdf.js')).converteerBoekNaarPdf(getActiveDocument(), { papier: 'A4', marge: 'normaal', aantekeningen: false });
    return { ...r, bytes: Array.from(r.bytes) };
  });
  assert.deepEqual(rond.terugval, []);
  await open('rondje.pdf', Uint8Array.from(rond.bytes));
  await wachtOpPdf();
  const rondTekst = norm((await tekstPerPagina('rondje.pdf')).join(' '));
  let v = -1;
  for (const z of ['Chapter One', 'The old lighthouse stood on a cliff above the restless sea and guided every ship safely home.', 'A second paragraph follows here with other words.', 'Chapter Two', 'Another chapter begins with a short paragraph.', 'Text after the picture.']) {
    const i = rondTekst.indexOf(z, v + 1);
    assert.ok(i > v, `round trip keeps "${z}"`);
    v = i;
  }

  assert.deepEqual(errors, [], 'no page errors');
  console.log('OK: PDF -> EPUB and EPUB -> PDF, with chapters, annotations, outline, links and a page-image fallback');
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(cache, { recursive: true, force: true }).catch(() => {});
}
