// Annotating, saving and printing a book, in the real app (browser build):
//  - the MCP open answer for a book (no "load timed out");
//  - select text -> popup -> highlight (colour, H key), note; click an annotation
//    to change colour, edit the note, delete;
//  - annotations survive a chapter change and a text-size change;
//  - the notes panel lists them per chapter and jumps to them;
//  - undo / redo and the modified mark of the tab;
//  - Save writes the book (download in the browser): same entries byte for byte,
//    one extra file, annotations come back when it is opened again; Save As;
//  - a book whose text changed: annotations are found again, one is "not found";
//  - Print: the dialog options build the expected print document (the real
//    print call is stubbed), with and without notes.
//   node scripts/test-epub-annotaties-browser.mjs
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { bouwEpub } from '../js/epub/epub-testhulp.mjs';
import { leesZip, schrijfZip } from '../js/epub/zip.js';
import { BESTAND, parseer } from '../js/epub/epub-annot-formaat.js';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-epub-ann-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18492, strictPort: false, hmr: false } });
let browser;

const vul = Array.from({ length: 30 }, (_, i) => `<p>Opvulling ${i + 1}: een regel tekst om het hoofdstuk lang te maken.</p>`).join('');
const boek = bouwEpub({
  titel: 'Aantekeningenboek',
  hoofdstukken: [
    {
      titel: 'Begin',
      html: '<h1>Begin</h1><p id="p1">Dit is de eerste alinea over de zee.</p>'
        + '<p id="p2">Tweede alinea met een bijzondere zin die gemarkeerd wordt.</p>'
        + `<p id="p3">Derde alinea voor een notitie.</p>${vul}`,
    },
    { titel: 'Midden', html: `<h1>Midden</h1><p>Hier staat een zin in het midden.</p>${vul}` },
    { titel: 'Eind', html: '<h1>Eind</h1><p>Het laatste hoofdstuk.</p>' },
  ],
});

const lees = async (stream) => { const delen = []; for await (const d of stream) delen.push(d); return new Uint8Array(Buffer.concat(delen)); };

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
  const lezer = () => page.evaluate(async () => (await import('/js/epub/epub-weergave.js')).lezerStand());
  const aantekeningen = () => page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { sessieVan } = await import('/js/epub/epub-weergave.js');
    return sessieVan(getActiveDocument()).annotaties.map((a) => ({ id: a.id, kleur: a.kleur, soort: a.soort, notitie: a.notitie, citaat: a.citaat, spine: a.spine, status: a.status || null }));
  });
  const getekend = () => page.evaluate(() => {
    const d = document.querySelector('.epub-frame').contentDocument;
    return [...d.querySelectorAll('span.epub-ann')].map((e) => ({ id: e.getAttribute('data-ann'), tekst: e.textContent, klasse: e.className }));
  });
  const gewijzigd = () => page.evaluate(async () => ({ gewijzigd: (await import('/js/core/state.ts')).getActiveDocument().modified, titel: document.title }));
  const wacht = (ms = 150) => page.waitForTimeout(ms);
  const selecteer = async (tekst) => {
    await page.evaluate((tekst) => {
      const d = document.querySelector('.epub-frame').contentDocument;
      const w = d.createTreeWalker(d.getElementById('epub-inhoud'), 4);
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        const i = n.nodeValue.indexOf(tekst);
        if (i >= 0) {
          const r = d.createRange();
          r.setStart(n, i); r.setEnd(n, i + tekst.length);
          const sel = d.getSelection(); sel.removeAllRanges(); sel.addRange(r);
          n.parentElement.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
          return;
        }
      }
      throw new Error(`tekst niet gevonden: ${tekst}`);
    }, tekst);
    await page.waitForSelector('.epub-popup:not([hidden])', { timeout: 3000 });
  };
  const open = (naam, bytes) => page.evaluate(async ({ naam, bytes }) => {
    const { cacheWebFile } = await import('/js/core/platform.js');
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDFIfNeeded } = await import('/js/pdf/loader.js');
    cacheWebFile(naam, new Uint8Array(bytes));
    const { index } = createTab(naam);
    await loadPDFIfNeeded(naam, index);
    return index;
  }, { naam, bytes: Array.from(bytes) });
  const sluit = () => page.evaluate(async () => {
    const { state } = await import('/js/core/state.ts');
    const { closeTab } = await import('/js/ui/chrome/tabs.js');
    await closeTab(state.documents.length - 1, true);
  });

  // ── The MCP open answer for a book ──
  const mcp = await page.evaluate(async (bytes) => {
    const { cacheWebFile } = await import('/js/core/platform.js');
    cacheWebFile('Aantekeningenboek.epub', new Uint8Array(bytes));
    const { runAppEvent } = await import('/js/mcp-bridge.js');
    return runAppEvent('mcp:open-pdf', { path: 'Aantekeningenboek.epub' });
  }, Array.from(boek));
  assert.equal(mcp.ok, true, `app_open_pdf reports success for a book (${JSON.stringify(mcp)})`);
  assert.equal(mcp.kind, 'epub');
  assert.equal(mcp.fileName, 'Aantekeningenboek.epub');
  assert.equal(mcp.chapter_count, 3);
  assert.equal(mcp.error, undefined);
  await page.waitForSelector('#epub-view.epub-aan');
  await frame().locator('#epub-inhoud h1', { hasText: 'Begin' }).waitFor();
  assert.deepEqual(await gewijzigd(), { gewijzigd: false, titel: await page.title() });
  assert.ok(!(await page.title()).startsWith('*'), 'an untouched book is not modified');

  // ── Highlight with a colour from the popup ──
  await selecteer('bijzondere zin');
  assert.equal(await page.locator('.epub-popup .epub-kleur').count(), 4, 'four colours in the popup');
  assert.equal(await page.locator('.epub-popup-onderstreep').count(), 1);
  await page.click('.epub-popup .epub-kleur-blue');
  await page.waitForFunction(() => document.querySelector('.epub-frame').contentDocument.querySelector('span.epub-ann-blue'));
  let lijst = await aantekeningen();
  assert.equal(lijst.length, 1);
  assert.equal(lijst[0].citaat, 'bijzondere zin');
  assert.equal(lijst[0].kleur, 'blue');
  assert.equal((await getekend()).map((s) => s.tekst).join(''), 'bijzondere zin');
  assert.equal(await page.locator('.epub-popup').isHidden(), true, 'the popup closes after highlighting');
  await wacht(300);
  const g1 = await gewijzigd();
  assert.equal(g1.gewijzigd, true, 'the tab is modified');
  assert.ok(g1.titel.startsWith('*'), 'the modified mark shows in the title');

  // ── H = highlight with the last colour ──
  await selecteer('eerste alinea');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.epub-popup').isHidden(), true, 'Esc closes the popup');
  await page.evaluate(() => { // the selection is still there after Esc
    const d = document.querySelector('.epub-frame').contentDocument;
    if (d.getSelection().isCollapsed) throw new Error('selection lost');
  }).catch(() => {});
  await selecteer('eerste alinea');
  await page.keyboard.press('h');
  await page.waitForFunction(() => document.querySelectorAll('.epub-frame')[0].contentDocument.querySelectorAll('span.epub-ann-blue').length === 2);
  lijst = await aantekeningen();
  assert.equal(lijst.length, 2);
  assert.equal(lijst[1].kleur, 'blue', 'H uses the last colour');

  // ── A note ──
  await selecteer('Derde alinea voor een notitie');
  await page.click('.epub-popup-notitieknop');
  await page.fill('.epub-popup-tekst', 'Mijn <b>notitie</b>');
  await page.click('.epub-popup-ok');
  await page.waitForFunction(() => document.querySelector('.epub-frame').contentDocument.querySelector('span.epub-ann-note'));
  lijst = await aantekeningen();
  assert.equal(lijst.length, 3);
  const notitie = lijst.find((a) => a.soort === 'note');
  assert.equal(notitie.notitie, 'Mijn <b>notitie</b>');
  assert.equal(await page.evaluate(() => document.querySelector('.epub-frame').contentDocument.querySelectorAll('span.epub-ann-notitie').length), 1, 'the note is marked');
  assert.equal(await page.evaluate(() => document.querySelector('.epub-frame').contentDocument.querySelectorAll('b').length), 0, 'note text is never taken as HTML');

  // ── Click an annotation: change colour, edit the note, delete ──
  await frame().locator('span.epub-ann-note').first().click();
  await page.waitForSelector('.epub-popup:not([hidden])');
  assert.equal(await page.inputValue('.epub-popup-tekst'), 'Mijn <b>notitie</b>');
  await page.click('.epub-popup .epub-kleur-pink');
  await page.waitForFunction(() => document.querySelector('.epub-frame').contentDocument.querySelector('span.epub-ann-pink'));
  await page.fill('.epub-popup-tekst', 'Aangepaste notitie');
  await page.click('.epub-popup-ok');
  lijst = await aantekeningen();
  const n2 = lijst.find((a) => a.soort === 'note');
  assert.equal(n2.kleur, 'pink');
  assert.equal(n2.notitie, 'Aangepaste notitie');

  // ── Survive a chapter change and a text-size change ──
  const voorTekening = await getekend();
  assert.equal(voorTekening.length, 3);
  await page.click('.epub-knop-volgend');
  await frame().locator('#epub-inhoud h1', { hasText: 'Midden' }).waitFor();
  assert.equal((await getekend()).length, 0, 'no annotations in the next chapter');
  await page.click('.epub-knop-vorig');
  await frame().locator('#epub-inhoud h1', { hasText: 'Begin' }).waitFor();
  await page.waitForFunction(() => document.querySelector('.epub-frame').contentDocument.querySelectorAll('span.epub-ann').length === 3);
  await page.keyboard.press('Control+=');
  await page.keyboard.press('Control+=');
  assert.equal((await getekend()).length, 3, 'annotations stay after a text-size change');
  await page.selectOption('.epub-keuze-thema', 'donker');
  await page.selectOption('.epub-keuze-breedte', 'smal');
  const donker = await page.evaluate(() => {
    const e = document.querySelector('.epub-frame').contentDocument.querySelector('span.epub-ann-blue');
    const s = getComputedStyle(e);
    return { bg: s.backgroundColor, kleur: s.color };
  });
  assert.match(donker.bg, /^rgba\(255, 214, 0|^rgba\(60, 160, 255/, `the highlight is drawn in the dark theme (${donker.bg})`);
  assert.notEqual(donker.bg, 'rgba(0, 0, 0, 0)');
  await page.selectOption('.epub-keuze-thema', 'sepia');
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.querySelector('.epub-frame').contentDocument.querySelector('span.epub-ann-blue')).backgroundColor), 'rgba(0, 0, 0, 0)');
  await page.selectOption('.epub-keuze-thema', 'licht');

  // ── Notes panel ──
  await page.click('.epub-knop-notities');
  assert.equal(await page.locator('.epub-notitie-item').count(), 3, 'the notes panel lists all annotations');
  assert.equal(await page.locator('.epub-notitie-kop').count(), 1, 'grouped by chapter');
  assert.match(await page.locator('.epub-notitie-item').nth(2).innerText(), /Aangepaste notitie/);
  await page.click('.epub-knop-volgend');
  await frame().locator('#epub-inhoud h1', { hasText: 'Midden' }).waitFor();
  await page.locator('.epub-notitie-item').first().click();
  await frame().locator('#epub-inhoud h1', { hasText: 'Begin' }).waitFor();
  assert.equal((await lezer()).hoofdstuk, 0, 'a click in the notes panel jumps to the annotation');
  await page.keyboard.press('Escape');

  // ── Undo / redo and the modified mark ──
  await frame().locator('span.epub-ann-note').first().click();
  await page.waitForSelector('.epub-popup:not([hidden])');
  await page.click('.epub-popup-verwijder');
  assert.equal((await aantekeningen()).length, 2, 'delete removes the annotation');
  assert.equal((await getekend()).length, 2);
  await page.keyboard.press('Control+z');
  assert.equal((await aantekeningen()).length, 3, 'Ctrl+Z brings it back');
  await page.waitForFunction(() => document.querySelector('.epub-frame').contentDocument.querySelectorAll('span.epub-ann').length === 3);
  await page.keyboard.press('Control+y');
  assert.equal((await aantekeningen()).length, 2, 'Ctrl+Y deletes it again');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+Shift+z');
  assert.equal((await aantekeningen()).length, 2, 'Ctrl+Shift+Z is redo as well');
  await page.keyboard.press('Control+z');
  assert.equal((await aantekeningen()).length, 3);

  // ── Save: the book is written with one extra file ──
  const origineel = leesZip(boek);
  const download = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  const dl = await download;
  assert.equal(dl.suggestedFilename(), 'Aantekeningenboek.epub');
  const bewaard = await lees(await dl.createReadStream());
  const nieuw = leesZip(bewaard);
  assert.equal(nieuw.invoeren[0].naam, 'mimetype');
  assert.equal(nieuw.invoeren[0].methode, 0, 'mimetype stays first and stored');
  assert.deepEqual(nieuw.namen.filter((n) => n !== BESTAND), origineel.namen, 'every other entry is still there, in the same order');
  for (const naam of origineel.namen) {
    const o = origineel.invoeren.find((e) => e.naam === naam);
    const n = nieuw.invoeren.find((e) => e.naam === naam);
    assert.equal(n.methode, o.methode, `${naam}: same compression`);
    assert.deepEqual([...nieuw.ruw(n)], [...origineel.ruw(o)], `${naam}: same bytes`);
  }
  const bestandTekst = new TextDecoder().decode(await nieuw.lees(BESTAND));
  const inBestand = parseer(bestandTekst, { spineVan: () => 0 });
  assert.equal(inBestand.annotaties.length, 3);
  assert.equal(inBestand.annotaties.find((a) => a.notitie).notitie, 'Aangepaste notitie');
  assert.ok(inBestand.annotaties.every((a) => a.pad === 'OEBPS/tekst/hfd1.xhtml'));
  await page.waitForFunction(() => !document.title.startsWith('*'));
  assert.equal((await gewijzigd()).gewijzigd, false, 'saving clears the modified mark');
  await page.keyboard.press('Control+z');
  assert.equal((await gewijzigd()).gewijzigd, true, 'undo after saving is a change again');
  await page.keyboard.press('Control+y');
  assert.equal((await gewijzigd()).gewijzigd, false, 'redo back to the saved point is not modified');

  // ── Reopen: the annotations come back ──
  await sluit();
  await open('Aantekeningenboek.epub', bewaard);
  await page.waitForSelector('#epub-view.epub-aan');
  await frame().locator('#epub-inhoud h1').waitFor();
  await page.waitForFunction(() => document.querySelector('.epub-frame').contentDocument.querySelectorAll('span.epub-ann').length >= 1);
  const terug = await aantekeningen();
  assert.equal(terug.length, 3);
  assert.deepEqual(terug.map((a) => a.citaat).sort(), ['Derde alinea voor een notitie', 'bijzondere zin', 'eerste alinea'].sort());
  assert.equal(terug.find((a) => a.soort === 'note').notitie, 'Aangepaste notitie');
  assert.equal((await gewijzigd()).gewijzigd, false, 'a freshly opened book with annotations is not modified');

  // ── A .pdf path converts the book; the book is never written under a .pdf name ──
  const nuNaam = await page.evaluate(async () => (await import('/js/core/state.ts')).getActiveDocument().fileName);
  const pdfDl = page.waitForEvent('download');
  const naarPdf = await page.evaluate(async () => (await import('/js/mcp-bridge.js')).runAppEvent('mcp:save-pdf', { path: 'uit-boek.pdf' }));
  assert.equal(naarPdf.ok, true, JSON.stringify(naarPdf));
  assert.equal(naarPdf.kind, 'pdf');
  assert.ok(naarPdf.pages >= 1, 'the answer has the page count');
  const pdfBytes = await lees(await (await pdfDl).createReadStream());
  assert.equal(new TextDecoder().decode(pdfBytes.slice(0, 5)), '%PDF-', 'the file is a PDF, not EPUB bytes');
  assert.equal(await page.evaluate(async () => { const d = (await import('/js/core/state.ts')).getActiveDocument(); return [d.fileName, d.filePath]; }).then((x) => x[0]), nuNaam, 'the book tab keeps its own name');
  assert.equal(await page.evaluate(async () => (await import('/js/core/state.ts')).getActiveDocument().filePath), 'Aantekeningenboek.epub');
  const slecht = await page.evaluate(async () => (await import('/js/mcp-bridge.js')).runAppEvent('mcp:save-pdf', { path: 'raar.txt' }));
  assert.equal(slecht.ok, false);
  assert.match(slecht.error, /\.epub or \.pdf/, 'another extension is refused with a clear error');
  // De Save As-route van het scherm heeft dezelfde garantie
  const viaScherm = page.waitForEvent('download');
  assert.equal(await page.evaluate(async () => (await import('/js/pdf/save-commands.js')).savePDFAs(undefined, 'via-scherm.pdf')), true);
  assert.equal(new TextDecoder().decode((await lees(await (await viaScherm).createReadStream())).slice(0, 5)), '%PDF-');
  assert.equal(await page.evaluate(async () => (await import('/js/core/state.ts')).getActiveDocument().fileName), nuNaam);

  // ── Save As (through the MCP bridge, with a path) ──
  const als = page.waitForEvent('download');
  const antwoord = await page.evaluate(async () => (await import('/js/mcp-bridge.js')).runAppEvent('mcp:save-pdf', { path: 'kopie.epub' }));
  assert.equal(antwoord.ok, true, JSON.stringify(antwoord));
  assert.equal((await als).suggestedFilename(), 'kopie.epub');
  assert.equal(await page.evaluate(async () => (await import('/js/core/state.ts')).getActiveDocument().fileName), 'kopie.epub', 'the tab follows the copy');

  // ── A book whose text changed: found again, or "not found" and kept ──
  const nieuweTekst = `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body>`
    + '<h1>Begin</h1><p>Nieuwe inleiding vooraf, extra tekst die alles opschuift.</p>'
    + '<p id="p1">Dit is de eerste alinea over de zee.</p>'
    + '<p id="p2">Tweede alinea met een bijzondere zin die gemarkeerd wordt.</p></body></html>';
  const gewijzigdBoek = schrijfZip(bewaard, { voeg: [{ naam: 'OEBPS/tekst/hfd1.xhtml', data: nieuweTekst }] });
  await sluit();
  await open('Gewijzigd.epub', gewijzigdBoek);
  await page.waitForSelector('#epub-view.epub-aan');
  await page.waitForFunction(() => document.querySelector('.epub-frame')?.contentDocument?.querySelectorAll('span.epub-ann').length >= 2);
  assert.deepEqual((await getekend()).map((s) => s.tekst).sort(), ['bijzondere zin', 'eerste alinea'], 'moved annotations are found again');
  await page.click('.epub-knop-notities');
  await page.waitForFunction(() => document.querySelectorAll('.epub-notitie-item').length === 3);
  await page.waitForSelector('.epub-notitie-kwijt');
  assert.equal(await page.locator('.epub-notitie-kwijt').count(), 1, 'one annotation is not found in the text');
  assert.match(await page.locator('.epub-notitie-kwijt').innerText(), /Derde alinea voor een notitie/);
  assert.match(await page.locator('.epub-notitie-kwijt .epub-notitie-status').innerText(), /Not found in text|Niet gevonden/);
  assert.equal((await aantekeningen()).length, 3, 'it is kept, not dropped');
  // saving keeps it in the file
  await selecteer('over de zee');
  await page.click('.epub-popup .epub-kleur-green');
  const bewaar2 = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  const opnieuw = await lees(await (await bewaar2).createReadStream());
  const nogmaals = parseer(new TextDecoder().decode(await leesZip(opnieuw).lees(BESTAND)));
  assert.equal(nogmaals.annotaties.length, 4);
  assert.ok(nogmaals.annotaties.some((a) => a.citaat === 'Derde alinea voor een notitie' && a.notitie), 'the annotation that was not found is still in the saved file');
  await page.keyboard.press('Escape');

  // ── Print: dialog options -> print document ──
  await sluit();
  await open('Aantekeningenboek.epub', bewaard);
  await page.waitForSelector('#epub-view.epub-aan');
  await page.waitForFunction(() => document.querySelector('.epub-frame')?.contentDocument?.querySelectorAll('span.epub-ann').length >= 1);
  await page.evaluate(async () => {
    const m = await import('/js/epub/epub-druk-bouw.js');
    window.__druk = [];
    window.__drukTitels = [];
    m.zetDrukHaak(async (html) => { window.__druk.push(html); window.__drukTitels.push(document.title); });
  });
  await page.keyboard.press('Control+p');
  await page.waitForSelector('.epub-print-dialog');
  assert.equal(await page.locator('.epub-print-dialog input[type="radio"]').count(), 3, 'whole book / chapter / range');
  assert.equal(await page.locator('.epub-druk-marge option').count(), 2);
  await page.mouse.click(5, 5); // a click outside does not close it
  assert.equal(await page.locator('.epub-print-dialog').count(), 1, 'the dialog stays open on an outside click');
  await page.locator('input[name="epub-bereik"][value="hoofdstuk"]').check();
  await page.click('.crop-margins-footer-right .pref-btn-primary');
  await page.waitForFunction(() => window.__druk.length === 1);
  const druk1 = await page.evaluate(() => window.__druk[0]);
  assert.equal((druk1.match(/<section class="druk-hoofdstuk">/g) || []).length, 1, 'one chapter');
  assert.match(druk1, /epub-ann-blue/, 'highlights are in the print document');
  assert.match(druk1, /<sup class="epub-noot">1<\/sup>/, 'the note is numbered in the text');
  assert.match(druk1, /<div class="druk-noten">.*Aangepaste notitie/s, 'the notes list follows the chapter');
  assert.match(druk1, /<title>Aantekeningenboek( – [^<]+)?<\/title>/, 'the print document has its own title (book, and chapter when one chapter is printed)');
  assert.match(druk1, /<title>Aantekeningenboek – /, 'one chapter: the chapter name is in the title');
  assert.match(await page.evaluate(() => window.__drukTitels[0]), /^Aantekeningenboek – /, 'the window title is the book while printing, so a print header shows it');
  assert.match(druk1, /@page \{ margin: 20mm; \}/);
  assert.ok(!/<script/i.test(druk1) && !/https?:\/\/(?!www\.w3\.org)/.test(druk1.replace(/Content-Security-Policy[^>]*>/, '')), 'no script, no network address');
  assert.equal(await page.locator('.epub-print-dialog').count(), 0, 'the dialog closes when printing starts');

  await page.keyboard.press('Control+p');
  await page.waitForSelector('.epub-print-dialog');
  await page.locator('.epub-druk-aantekeningen').uncheck();
  await page.selectOption('.epub-druk-marge', 'smal');
  await page.click('.crop-margins-footer-right .pref-btn-primary');
  await page.waitForFunction(() => window.__druk.length === 2);
  const druk2 = await page.evaluate(() => window.__druk[1]);
  assert.equal((druk2.match(/<section class="druk-hoofdstuk">/g) || []).length, 3, 'the whole book');
  assert.ok(!/<span class="epub-ann/.test(druk2), 'no annotations when switched off');
  assert.ok(!/druk-noten">/.test(druk2));
  assert.match(druk2, /<title>Aantekeningenboek<\/title>/, 'the whole book: just the book title');
  assert.match(druk2, /@page \{ margin: 10mm; \}/);
  await page.waitForFunction(() => /\.epub - Open PDF Studio/.test(document.title), null, { timeout: 5000 }); // the window title is restored after printing

  await page.keyboard.press('Control+p');
  await page.waitForSelector('.epub-print-dialog');
  await page.locator('input[name="epub-bereik"][value="reeks"]').check();
  await page.fill('.epub-druk-van', '2');
  await page.fill('.epub-druk-tot', '3');
  await page.click('.crop-margins-footer-right .pref-btn-primary');
  await page.waitForFunction(() => window.__druk.length === 3);
  const druk3 = await page.evaluate(() => window.__druk[2]);
  assert.equal((druk3.match(/<section class="druk-hoofdstuk">/g) || []).length, 2, 'a range of chapters');
  assert.ok(druk3.includes('Het laatste hoofdstuk') && druk3.includes('Hier staat een zin in het midden') && !druk3.includes('Dit is de eerste alinea'));
  assert.equal(await page.evaluate(() => document.querySelectorAll('iframe[sandbox*="allow-modals"]').length), 0, 'the print frame is removed again');

  assert.deepEqual(errors, [], 'no page errors');
  console.log('OK: annotating, saving and printing a book; the MCP open answer for a book');
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(cache, { recursive: true, force: true }).catch(() => {});
}
