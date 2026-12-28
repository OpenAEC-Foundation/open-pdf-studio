// EPUB reader in the real app (browser build):
//  - an EPUB opens through the normal open route (loadPDFIfNeeded with bytes)
//    as a tab without a pdfDoc, with the book text reflowing in the window;
//  - contents, next chapter, find, text size, an embedded image from a blob URL;
//  - script and event handlers in the book do not run, the frame is sandboxed;
//  - position and settings come back after closing and reopening;
//  - PDF-only commands are off for the book tab; a PDF next to it still works;
//  - full-screen reading hides the interface and leaving restores it.
//   node scripts/test-epub-reader-browser.mjs
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument } from 'pdf-lib';
import { bouwEpub } from '../js/epub/epub-testhulp.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-epub-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18491, strictPort: false, hmr: false } });
let browser;

const alinea = (n) => Array.from({ length: n }, (_, i) => `<p>Alinea ${i + 1}: er was eens een lange zin die doorloopt zodat het hoofdstuk hoog genoeg wordt om te kunnen scrollen in de lezer.</p>`).join('');
const boek = bouwEpub({
  titel: 'Het Grote Boek',
  hoofdstukken: [
    {
      titel: 'Begin',
      html: '<h1 id="begin">Begin</h1><p>Dit is de eerste alinea over de zee.</p>'
        + '<p><img id="plaatje" src="../afb/cover.png" alt="omslag"/></p>'
        + '<p><a id="naar2" href="hfd2.xhtml#diep">Naar hoofdstuk twee</a> en <a id="extern" href="https://example.org/pagina">een externe link</a>.</p>'
        + '<script>window.__epubScriptGedraaid = true; parent.__epubScriptGedraaid = true;</script>'
        + '<img src="../afb/bestaat-niet.png" onerror="parent.__epubHandlerGedraaid = true" alt="kapot"/>'
        + '<p onclick="parent.__epubHandlerGedraaid = true">klik</p>'
        + '<a id="js" href="javascript:parent.__epubHandlerGedraaid=true">js</a>'
        + `${alinea(6)}`,
    },
    {
      titel: 'Midden',
      html: `<h1>Midden</h1><p>Hier komt de zee terug, en nog eens de zee.</p>${alinea(80)}<h2 id="diep">Diep</h2><p>Einde van het midden.</p>`,
    },
    { titel: 'Eind', html: '<h1>Eind</h1><p>Het laatste hoofdstuk.</p>' },
  ],
});
const drmBoek = bouwEpub({
  encryption: '<encryption xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/><enc:CipherData><enc:CipherReference URI="OEBPS/tekst/hfd1.xhtml"/></enc:CipherData></enc:EncryptedData></encryption>',
});

try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1300, height: 800 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });
  await page.evaluate(() => {
    window.__geopend = [];
    window.open = (url) => { window.__geopend.push(String(url)); return null; };
  });

  const panelen = () => page.evaluate(() => [...document.querySelector('.content').children]
    .filter((e) => !e.classList.contains('main-view'))
    .map((e) => { const r = e.getBoundingClientRect(); return { klasse: e.className, x: Math.round(r.x), w: Math.round(r.width), h: Math.round(r.height) }; }));
  const voorkeuren = () => page.evaluate(() => JSON.stringify(Object.keys(localStorage).filter((k) => /preferences|palette|panel/i.test(k)).sort().map((k) => [k, localStorage.getItem(k).replace(/"lastSeenReleaseVersion":"[^"]*"/, '')])));  // the app's own start-up note of the release version is not a panel setting
  // The symbol panel is mounted last; on a slow machine well after the ribbon.
  // Measure only once it is there and no panel has moved for a second.
  await page.waitForSelector('.content > .sp-panel', { timeout: 30000 });
  let panelenVoor = await panelen();
  for (let gelijk = 0; gelijk < 5;) {
    await page.waitForTimeout(200);
    const nu = await panelen();
    gelijk = JSON.stringify(nu) === JSON.stringify(panelenVoor) ? gelijk + 1 : 0;
    panelenVoor = nu;
  }
  const voorkeurenVoor = await voorkeuren();
  assert.ok(panelenVoor.some((p) => p.w > 0), 'the side panels are visible before a book is opened');
  const open = (naam, bytes) => page.evaluate(async ({ naam, bytes }) => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDFIfNeeded } = await import('/js/pdf/loader.js');
    const { index } = createTab(naam);
    await loadPDFIfNeeded(naam, index, new Uint8Array(bytes));
    return index;
  }, { naam, bytes: Array.from(bytes) });
  const frame = () => page.frameLocator('.epub-frame');
  const lezer = () => page.evaluate(async () => (await import('/js/epub/epub-weergave.js')).lezerStand());

  // ── Opening through the real route ──
  const index = await open('Het Grote Boek.epub', boek);
  await page.waitForSelector('#epub-view.epub-aan', { timeout: 15000 });
  await frame().locator('#epub-inhoud h1').waitFor();
  const tab = await page.evaluate(async () => {
    const { state, getActiveDocument, noPdf } = await import('/js/core/state.ts');
    const doc = getActiveDocument();
    return { aantal: state.documents.length, pdfDoc: !!doc.pdfDoc, titel: doc.epub?.titel, hoofdstukken: doc.epub?.hoofdstukken, noPdf: noPdf(), placeholder: getComputedStyle(document.getElementById('placeholder')).display, container: document.getElementById('pdf-container').classList.contains('visible') };
  });
  assert.equal(tab.aantal, 1);
  assert.equal(tab.pdfDoc, false, 'an EPUB tab has no pdfDoc');
  assert.equal(tab.titel, 'Het Grote Boek');
  assert.equal(tab.hoofdstukken, 3);
  assert.equal(tab.noPdf, true);
  assert.equal(tab.placeholder, 'none', 'the empty-state placeholder is hidden');
  assert.equal(tab.container, false, 'the page canvas area is hidden');
  assert.match(await frame().locator('#epub-inhoud').innerText(), /Dit is de eerste alinea over de zee/, 'the book text is shown');
  assert.equal(await page.locator('.epub-titel').innerText(), 'Het Grote Boek');
  const breedtes = await page.evaluate(() => ({ rij: document.querySelector('.content').getBoundingClientRect().width, lezer: document.querySelector('.epub-view').getBoundingClientRect().width, frame: document.querySelector('.epub-frame').getBoundingClientRect().width, titel: document.querySelector('.epub-titel').scrollWidth <= document.querySelector('.epub-titel').clientWidth }));
  assert.ok(breedtes.lezer >= breedtes.rij - 2, `the reader uses the full main row (${JSON.stringify(breedtes)})`);
  assert.ok((await panelen()).every((p) => p.w === 0 || p.h === 0), 'the PDF side panels are hidden for a book');
  assert.equal(await page.evaluate(() => document.querySelector('.tp-float, .sp-float') === null || getComputedStyle(document.querySelector('.tp-float, .sp-float')).display === 'none'), true, 'floating palettes are hidden');
  assert.equal(breedtes.titel, true, 'the book title is not truncated when there is room');
  assert.equal(await page.getAttribute('.epub-frame', 'sandbox'), 'allow-same-origin', 'the frame is sandboxed without scripts');

  // ── The book is untrusted: nothing of it ran, nothing sneaks in ──
  const veilig = await page.evaluate(() => {
    const f = document.querySelector('.epub-frame');
    const d = f.contentDocument;
    return {
      scripts: d.querySelectorAll('script').length,
      handlers: [...d.querySelectorAll('*')].filter((e) => [...e.attributes].some((a) => /^on/i.test(a.name))).length,
      jsLinks: [...d.querySelectorAll('a')].filter((a) => /javascript:/i.test(a.getAttribute('href') || '')).length,
      scriptFlag: !!window.__epubScriptGedraaid || !!f.contentWindow.__epubScriptGedraaid,
      handlerFlag: !!window.__epubHandlerGedraaid,
      csp: d.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content || '',
      netwerk: [...d.querySelectorAll('[src],[href]')].map((e) => e.getAttribute('src') || e.getAttribute('href')).filter((u) => /^https?:/i.test(u || '')),
    };
  });
  assert.equal(veilig.scripts, 0, 'no <script> in the shown chapter');
  assert.equal(veilig.handlers, 0, 'no event-handler attributes');
  assert.equal(veilig.jsLinks, 0, 'no javascript: links');
  assert.equal(veilig.scriptFlag, false, 'the <script> in the book did not run');
  assert.equal(veilig.handlerFlag, false, 'no handler in the book ran');
  assert.match(veilig.csp, /default-src 'none'/);
  assert.deepEqual(veilig.netwerk, [], 'no network address in the shown chapter');

  // ── An embedded image comes from a blob URL ──
  await page.waitForFunction(() => { const i = document.querySelector('.epub-frame').contentDocument.getElementById('plaatje'); return i && i.complete && i.naturalWidth > 0; });
  const plaatje = await page.evaluate(() => document.querySelector('.epub-frame').contentDocument.getElementById('plaatje').src);
  assert.match(plaatje, /^blob:/, 'the image is served from a blob URL');

  // ── Reflow: the column follows the window width, no horizontal scrollbar ──
  const breedte = () => page.evaluate(() => {
    const d = document.querySelector('.epub-frame').contentDocument;
    const p = d.querySelector('#epub-inhoud p');
    const r = d.documentElement;
    return { kolom: Math.round(p.getBoundingClientRect().width), scrollBreed: r.scrollWidth, klantBreed: r.clientWidth, frame: Math.round(document.querySelector('.epub-frame').getBoundingClientRect().width) };
  });
  const breed = await breedte();
  assert.ok(breed.kolom <= 700 && breed.kolom > 400, `the column has a maximum line width (${breed.kolom}px)`);
  await page.setViewportSize({ width: 600, height: 800 });
  await page.waitForTimeout(300);
  const smal = await breedte();
  assert.ok(smal.kolom < breed.kolom, `the column narrows with the window (${breed.kolom} -> ${smal.kolom})`);
  assert.ok(smal.scrollBreed <= smal.klantBreed, `no horizontal scrollbar when narrow (${JSON.stringify(smal)})`);
  await page.setViewportSize({ width: 1300, height: 800 });
  await page.waitForTimeout(300);

  // ── Links inside the book and outside it ──
  await frame().locator('#extern').click();
  await page.waitForFunction(() => window.__geopend.length > 0, null, { timeout: 5000 }).catch(() => {});
  assert.deepEqual(await page.evaluate(() => window.__geopend), ['https://example.org/pagina'], 'an external link opens through the app helper');
  await frame().locator('#naar2').click();
  await frame().locator('#epub-inhoud h2#diep').waitFor();
  assert.equal((await lezer()).hoofdstuk, 1, 'an internal link navigates inside the reader');
  const naFragment = await page.evaluate(() => { const d = document.querySelector('.epub-frame').contentDocument; return d.scrollingElement.scrollTop; });
  assert.ok(naFragment > 200, `the #fragment was scrolled to (${naFragment}px)`);

  // ── Table of contents ──
  await page.click('.epub-knop-inhoud');
  assert.equal(await page.locator('.epub-inhoudsitem').count(), 3, 'the contents list the three chapters');
  await page.click('.epub-inhoudsitem[data-spine="2"]');
  await frame().locator('#epub-inhoud h1', { hasText: 'Eind' }).waitFor();
  assert.equal((await lezer()).hoofdstuk, 2);
  await page.click('.epub-inhoudsitem[data-spine="0"]');
  await frame().locator('#epub-inhoud h1', { hasText: 'Begin' }).waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.epub-zijpaneel').isHidden(), true, 'Esc closes the panel');

  // ── Next / previous chapter, keys ──
  await page.click('.epub-knop-volgend');
  await frame().locator('#epub-inhoud h1', { hasText: 'Midden' }).waitFor();
  assert.equal((await lezer()).hoofdstuk, 1, 'next chapter');
  await page.click('.epub-knop-vorig');
  await frame().locator('#epub-inhoud h1', { hasText: 'Begin' }).waitFor();
  await page.keyboard.press('PageDown');
  await page.waitForTimeout(150);
  const naPagina = await page.evaluate(() => document.querySelector('.epub-frame').contentDocument.scrollingElement.scrollTop);
  assert.ok(naPagina > 300, `PageDown scrolls a screen (${naPagina}px)`);
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowRight');
  await frame().locator('#epub-inhoud h1', { hasText: 'Midden' }).waitFor();
  assert.equal((await lezer()).hoofdstuk, 1, 'at the end of a chapter the next screen is the next chapter');
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowLeft');
  await frame().locator('#epub-inhoud h1', { hasText: 'Begin' }).waitFor();
  assert.equal((await lezer()).hoofdstuk, 0, 'at the top of a chapter the previous screen is the previous chapter');

  // ── Find in book ──
  await page.keyboard.press('Control+f');
  assert.equal(await page.evaluate(() => document.activeElement?.className), 'epub-zoekinvoer', 'Ctrl+F focuses the find box');
  await page.keyboard.type('zee');
  await page.waitForSelector('.epub-treffer-item', { timeout: 10000 });
  await page.waitForFunction(() => document.querySelectorAll('.epub-treffer-item').length === 3);
  assert.equal(await page.locator('.epub-treffer-item').count(), 3, 'three hits over the book');
  assert.match(await page.locator('.epub-zoekstatus').innerText(), /3/);
  await page.waitForFunction(() => document.querySelector('.epub-frame').contentDocument.querySelectorAll('mark.epub-treffer').length === 1);
  await page.locator('.epub-treffer-item').nth(2).click();
  await frame().locator('#epub-inhoud h1', { hasText: 'Midden' }).waitFor();
  await page.waitForFunction(() => document.querySelector('.epub-frame').contentDocument.querySelectorAll('mark.epub-treffer').length === 2);
  const actief = await page.evaluate(() => {
    const d = document.querySelector('.epub-frame').contentDocument;
    const marks = [...d.querySelectorAll('mark.epub-treffer')];
    return { n: marks.length, actiefIndex: marks.findIndex((m) => m.classList.contains('epub-actief')), tekst: marks.map((m) => m.textContent) };
  });
  assert.deepEqual(actief.tekst, ['zee', 'zee']);
  assert.equal(actief.actiefIndex, 1, 'the third hit is the second one in chapter two, highlighted');
  assert.equal((await lezer()).hoofdstuk, 1);
  await page.locator('.epub-zoekinvoer').press('Escape');
  assert.equal(await page.locator('.epub-zijpaneel').isHidden(), true);
  assert.equal(await page.evaluate(() => document.querySelector('.epub-frame').contentDocument.querySelectorAll('mark.epub-treffer').length), 0, 'closing the find panel clears the highlights');

  // ── Text size, line width, theme ──
  await page.keyboard.press('Control+=');
  assert.equal((await lezer()).instellingen.tekst, 110);
  await page.click('.epub-knop-groter');
  assert.equal((await lezer()).instellingen.tekst, 125);
  assert.equal(await page.evaluate(() => document.querySelector('.epub-frame').contentDocument.documentElement.style.getPropertyValue('--schaal')), '1.25');
  await page.keyboard.press('Control+-');
  assert.equal((await lezer()).instellingen.tekst, 110);
  await page.click('.epub-knop-groter');
  await page.selectOption('.epub-keuze-thema', 'donker');
  assert.equal(await page.evaluate(() => document.querySelector('.epub-frame').contentDocument.documentElement.dataset.thema), 'donker');
  await page.selectOption('.epub-keuze-breedte', 'smal');
  assert.equal((await lezer()).instellingen.breedte, 'smal');

  // ── Position and settings are remembered per file ──
  await page.click('.epub-inhoudsitem[data-spine="1"]').catch(() => {});
  await page.keyboard.press('Control+Home');
  await frame().locator('#epub-inhoud h1', { hasText: 'Begin' }).waitFor();
  await page.click('.epub-knop-volgend');
  await frame().locator('#epub-inhoud h1', { hasText: 'Midden' }).waitFor();
  for (let i = 0; i < 3; i++) { await page.keyboard.press('PageDown'); await page.waitForTimeout(120); }
  await page.waitForTimeout(700);
  const voor = await lezer();
  assert.equal(voor.hoofdstuk, 1);
  assert.ok(voor.fractie > 0.05 && voor.fractie < 0.95, `scrolled into the chapter (${voor.fractie})`);
  await page.evaluate(async () => {
    const { state } = await import('/js/core/state.ts');
    const { closeTab } = await import('/js/ui/chrome/tabs.js');
    await closeTab(state.documents.length - 1, true);
  });
  assert.equal(await page.locator('#epub-view.epub-aan').count(), 0, 'closing the tab hides the reader');
  await open('Het Grote Boek.epub', boek);
  await page.waitForSelector('#epub-view.epub-aan');
  await frame().locator('#epub-inhoud h1', { hasText: 'Midden' }).waitFor();
  await page.waitForTimeout(500);
  const na = await lezer();
  assert.equal(na.hoofdstuk, 1, 'the chapter is restored');
  assert.ok(Math.abs(na.fractie - voor.fractie) < 0.03, `the scroll position is restored (${voor.fractie} -> ${na.fractie})`);
  assert.deepEqual(na.instellingen, voor.instellingen, 'the reader settings are restored');

  // ── PDF-only commands are off for the book tab; Save and Print are on (annotating, saving, printing) ──
  const uit = await page.evaluate(async () => {
    const { getActiveDocument, noPdf } = await import('/js/core/state.ts');
    const knoppen = [...document.querySelectorAll('.quick-access-btn')];
    return {
      noPdf: noPdf(),
      opslaan: document.querySelector('.quick-save-split .quick-access-btn')?.disabled,
      afdrukken: knoppen.find((b) => /Ctrl\+P/.test(b.title))?.disabled,
      gewijzigd: getActiveDocument().modified,
      exporteren: document.querySelector('#ribbon-fullscreen') !== null,
    };
  });
  assert.equal(uit.noPdf, true, 'a book has no PDF behind it');
  assert.equal(uit.opslaan, false, 'the Save button works for a book');
  assert.equal(uit.afdrukken, false, 'the Print button works for a book');
  assert.equal(uit.gewijzigd, false);

  // ── A book with DRM is refused, with a message, without leaving a tab ──
  const voorTabs = await page.evaluate(async () => (await import('/js/core/state.ts')).state.documents.length);
  await open('beveiligd.epub', drmBoek);
  await page.waitForFunction(async () => (await import('/js/solid/stores/dialogStore.js')).getDialogs().length > 0);
  const melding = await page.evaluate(async () => JSON.stringify((await import('/js/solid/stores/dialogStore.js')).getDialogs()));
  assert.match(melding, /DRM/, 'the refusal names DRM');
  assert.equal(await page.evaluate(async () => (await import('/js/core/state.ts')).state.documents.length), voorTabs, 'no tab is left for the refused book');
  await page.evaluate(async () => { const { closeDialog, getDialogs } = await import('/js/solid/stores/dialogStore.js'); for (const d of [...getDialogs()]) closeDialog(d.name); });
  await page.waitForTimeout(200);

  // ── A PDF next to the book still works ──
  const pdf = await PDFDocument.create();
  pdf.addPage([595, 842]);
  await open('naast.pdf', await pdf.save());
  await page.waitForFunction(async () => !!(await import('/js/core/state.ts')).getActiveDocument()?.pdfDoc, null, { timeout: 15000 });
  await page.waitForTimeout(400);
  const naast = await page.evaluate(() => ({
    lezerZichtbaar: document.getElementById('epub-view').classList.contains('epub-aan'),
    container: document.getElementById('pdf-container').classList.contains('visible'),
    placeholder: getComputedStyle(document.getElementById('placeholder')).display,
  }));
  assert.equal(naast.lezerZichtbaar, false, 'the reader is hidden on a PDF tab');
  assert.equal(naast.container, true, 'the PDF area is shown');
  assert.deepEqual(await panelen(), panelenVoor, 'on a PDF tab every panel is back with its old rectangle');
  assert.equal(await voorkeuren(), voorkeurenVoor, 'stored preferences and panel state did not change');
  await page.keyboard.press('ArrowRight');
  assert.equal((await lezer()), null, 'keys on the PDF tab do not reach the reader');
  await page.evaluate(async () => { const { switchToTab } = await import('/js/ui/chrome/tabs.js'); await switchToTab(0); });
  await page.waitForSelector('#epub-view.epub-aan');
  await frame().locator('#epub-inhoud h1').waitFor();
  assert.equal(await page.evaluate(() => document.getElementById('pdf-container').classList.contains('visible')), false);
  await page.evaluate(async () => { const { switchToTab } = await import('/js/ui/chrome/tabs.js'); await switchToTab(1); });
  await page.waitForFunction(() => !document.getElementById('epub-view').classList.contains('epub-aan'));
  await page.evaluate(async () => { const { switchToTab } = await import('/js/ui/chrome/tabs.js'); await switchToTab(0); });
  await page.waitForSelector('#epub-view.epub-aan');
  await frame().locator('#epub-inhoud h1').waitFor();

  // ── Full-screen reading mode ──
  const chroom = () => page.evaluate(() => {
    const zichtbaar = (sel) => { const e = document.querySelector(sel); if (!e) return null; const s = getComputedStyle(e); const r = e.getBoundingClientRect(); return s.display !== 'none' && r.width > 0 && r.height > 0; };
    return {
      lint: zichtbaar('.ribbon-container'), tabs: zichtbaar('.document-tabs'), status: zichtbaar('.status-bar'), titel: zichtbaar('.title-bar'),
      leesbalk: zichtbaar('.epub-bar'), klasse: document.documentElement.classList.contains('presentation-mode'),
      vol: !!document.fullscreenElement, kader: JSON.stringify(document.querySelector('.main-view').getBoundingClientRect()),
    };
  });
  const voorVol = await chroom();
  assert.equal(voorVol.klasse, false);
  assert.equal(voorVol.leesbalk, true);
  assert.equal(voorVol.lint, true);
  await page.click('.epub-knop-scherm');
  await page.waitForFunction(() => document.documentElement.classList.contains('presentation-mode'), null, { timeout: 8000 });
  await page.waitForTimeout(400);
  const vol = await chroom();
  assert.equal(vol.vol, true, 'the browser is in full screen');
  assert.equal(vol.lint, false, 'ribbon hidden');
  assert.equal(vol.tabs, false, 'tabs hidden');
  assert.equal(vol.status, false, 'status bar hidden');
  assert.equal(vol.leesbalk, false, 'the reader bar is hidden until the pointer is at the top');
  assert.match(await frame().locator('#epub-inhoud').innerText(), /Alinea|Midden|Begin/, 'the text is still shown');
  await page.mouse.move(600, 400);
  await page.mouse.move(600, 100);
  await page.mouse.move(600, 2);
  await page.waitForFunction(() => document.querySelector('.epub-bar').classList.contains('epub-bar-zichtbaar'));
  assert.equal((await chroom()).leesbalk, true, 'the reader bar shows when the pointer is at the top edge');
  await page.keyboard.press('ArrowRight');
  await page.mouse.move(600, 400);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.documentElement.classList.contains('presentation-mode'), null, { timeout: 8000 });
  await page.waitForTimeout(400);
  const na1 = await chroom();
  assert.deepEqual({ ...na1, kader: undefined }, { ...voorVol, kader: undefined }, 'leaving full screen restores the interface exactly');
  assert.equal(na1.kader, voorVol.kader, 'the main view is back at its old size');
  // F11 toggles too
  await page.keyboard.press('F11');
  await page.waitForFunction(() => document.documentElement.classList.contains('presentation-mode'), null, { timeout: 8000 });
  await page.keyboard.press('F11');
  await page.waitForFunction(() => !document.documentElement.classList.contains('presentation-mode'), null, { timeout: 8000 });
  assert.equal((await chroom()).lint, true);

  assert.deepEqual(errors, [], 'no page errors');
  console.log('OK: EPUB opens as a reflowing reader tab with contents, find, settings, remembered position, safe rendering and full-screen reading');
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(cache, { recursive: true, force: true }).catch(() => {});
}
