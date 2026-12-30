// Print dialog (#1360): everything is visible without scrolling, the Pages
// field selects the custom range by itself, and the page range and the number
// of copies start again at "All" and 1 every time the dialog opens.
//
// Runs in a headless browser. There is no native side: the printer list and
// the print commands are answered by a stub on the page, so nothing reaches a
// printer or the spooler.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument } from 'pdf-lib';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-print-dialog-'));
const server = await createServer({
  root, cacheDir: cache, logLevel: 'error',
  server: { host: '127.0.0.1', port: 18377, strictPort: false, hmr: false },
});

// A long printer name: the name used to push the two buttons beside it out of
// the settings column.
const PRINTERS = [
  { Name: 'Office-Inkjet-7740 (Office Inkjet Pro 7740 series, second floor)', DriverName: 'Office Inkjet Pro 7740 series PCL-3', Status: 'Ready', Default: true },
  { Name: 'Plotter A0', DriverName: 'Wide format plotter', Status: 'Ready', Default: false },
];
const VIEWPORTS = [{ width: 1280, height: 720 }, { width: 1920, height: 1080 }];
const LANGUAGES = ['en', 'nl', 'fr'];
const MODES = ['normal', 'multiple', 'facing', 'flyer', 'booklet', 'poster'];

let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: VIEWPORTS[0] });
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('#tool-select', { timeout: 120000 });
  await page.waitForTimeout(1000);

  const pdf = await PDFDocument.create();
  for (let i = 0; i < 16; i++) pdf.addPage(i === 14 ? [1191, 842] : i === 11 ? [400, 400] : [595, 842]).drawText(`Print dialog ${i + 1}`);
  await page.evaluate(async ({ bytes, printers }) => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const tab = createTab('/print-dialog.pdf');
    await loadPDF('/print-dialog.pdf', tab.index, new Uint8Array(bytes));
    // The native side, answered on the page.
    window.printCalls = [];
    window.tempPdf = null;
    window.__TAURI__ = { core: { invoke: async (cmd, args) => {
      if (cmd === 'get_printers') return JSON.stringify(printers);
      if (cmd === 'write_temp_pdf') { window.tempPdf = Array.from(args); window.tempPdfs?.push(window.tempPdf); return 'print-dialog-output.pdf'; }
      // A slow driver must not hold up the preview or printing.
      if (cmd === 'printer_bedrukbaar' && args.papier === 'a3') return new Promise(() => {});
      if (cmd === 'printer_papier' && args.printer === printers[1].Name && args.papier === 'a3') {
        return { papier: 'a4', breedteMm: 210, hoogteMm: 297 };
      }
      // One call per copy and consecutive run of the same size.
      if (cmd === 'print_pdf') window.printCalls.push({ printer: args.printer, duplex: args.duplex, papier: args.papier, orientatie: args.orientatie, plaatsing: args.plaatsing });
      return null;
    } } };
    const { state } = await import('/js/core/state.ts');
    state.preferences.printSettings = null;
  }, { bytes: Array.from(await pdf.save()), printers: PRINTERS });

  const setLanguage = (language) => page.evaluate(async (lng) => {
    const { default: i18n, loadLocale } = await import('/js/i18n/config.js');
    const { state } = await import('/js/core/state.ts');
    await loadLocale(lng);
    state.preferences.language = lng;
    await i18n.changeLanguage(lng);
  }, language);
  const openPrint = async () => {
    await page.evaluate(async () => (await import('/js/bridge.ts')).openDialog('print'));
    await page.waitForSelector('.print-dialog');
    // The printer list arrives after the dialog is mounted.
    await page.waitForFunction(() => document.querySelectorAll('#print-printer option').length > 1);
  };
  const cancel = async () => {
    await page.locator('.print-footer-right .pref-btn-secondary').click();
    await page.waitForSelector('.print-dialog', { state: 'detached' });
  };
  // What the dialog looks like: its box, every scrolling element in it, and
  // the two printer buttons.
  const measure = () => page.evaluate(() => {
    const dialog = document.querySelector('.print-dialog');
    const box = (e) => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
    const name = (e) => `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''}${typeof e.className === 'string' && e.className ? `.${e.className.trim().split(/\s+/).join('.')}` : ''}`;
    const scrolling = [];
    for (const e of dialog.querySelectorAll('*')) {
      if (e.tagName === 'SELECT' || e.tagName === 'INPUT' || e.tagName === 'OPTION') continue;
      const style = getComputedStyle(e);
      const x = /auto|scroll/.test(style.overflowX) && e.scrollWidth > e.clientWidth;
      const y = /auto|scroll/.test(style.overflowY) && e.scrollHeight > e.clientHeight;
      if (x || y) scrolling.push(`${name(e)} ${x ? `x:${e.scrollWidth}>${e.clientWidth}` : ''} ${y ? `y:${e.scrollHeight}>${e.clientHeight}` : ''}`);
    }
    // Content that sticks out of the settings column without a scrollbar.
    const settings = dialog.querySelector('.print-settings');
    const column = box(settings);
    const outside = [];
    for (const e of settings.querySelectorAll('button, input, select, label, legend')) {
      const r = box(e);
      if (r.right - r.left < 1) continue;
      if (r.left < column.left - 0.5 || r.right > column.right + 0.5) outside.push(name(e));
    }
    // A group whose content is wider than the group itself.
    for (const group of settings.querySelectorAll('fieldset')) {
      const g = box(group);
      for (const e of group.querySelectorAll('button, input, select, label')) {
        const r = box(e);
        if (r.right - r.left >= 1 && r.right > g.right + 0.5) outside.push(`${name(e)} out of its group`);
      }
    }
    return {
      viewport: { width: innerWidth, height: innerHeight },
      dialog: box(dialog),
      settings: column,
      buttons: [...dialog.querySelectorAll('.print-printer-action-btn')].map(box),
      scrolling,
      outside,
    };
  });
  const inside = (inner, outer) => inner.left >= outer.left - 0.5 && inner.top >= outer.top - 0.5
    && inner.right <= outer.right + 0.5 && inner.bottom <= outer.bottom + 0.5;

  // Inspect the sheet, not the print scale (#1672). A larger backing bitmap
  // distinguishes a fresh render from merely stretching the fitted image.
  const preview = page.locator('#print-preview-canvas');
  const zoomPreview = async () => {
    await page.waitForFunction(() => document.querySelector('#print-preview-canvas')?.style.width);
    const fit = await preview.boundingBox();
    const pixels = await preview.evaluate(c => c.width);
    const x = fit.x + fit.width * 0.65, y = fit.y + fit.height * 0.4;
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, -500);
    await page.waitForFunction(w => document.querySelector('#print-preview-canvas').width >= w * 2, pixels, { timeout: 10000 });
    const enlarged = await preview.boundingBox();
    assert.ok(enlarged.width > fit.width);
    assert.ok(Math.abs(enlarged.x + enlarged.width * 0.65 - x) < 1, 'horizontal cursor anchor');
    assert.ok(Math.abs(enlarged.y + enlarged.height * 0.4 - y) < 1, 'vertical cursor anchor');
    return { fit, pixels, enlarged, x, y };
  };
  const inspectPreview = async (mode) => {
    const values = () => page.locator('.print-zoom-row input').evaluateAll(inputs => inputs.map(i => i.value));
    const before = await values();
    const { fit, pixels, enlarged, x, y } = await zoomPreview();
    for (const button of ['left', 'middle']) {
      await page.mouse.move(x, y);
      await page.mouse.down({ button });
      await page.mouse.move(x + 12, y - 10);
      await page.mouse.up({ button });
    }
    const moved = await preview.boundingBox();
    assert.ok(Math.abs(moved.x - enlarged.x - 24) < 1 && Math.abs(moved.y - enlarged.y + 20) < 1, mode + ': both buttons pan');
    await page.mouse.down();
    await page.mouse.move(0, 0);
    await page.mouse.up();
    const edge = await preview.boundingBox();
    assert.ok(edge.x + edge.width >= fit.x + fit.width - 1 && edge.y + edge.height >= fit.y + fit.height - 1, 'bounded pan');
    assert.deepEqual(await values(), before, mode + ': print settings stay unchanged');
    await page.mouse.dblclick(x, y);
    await page.waitForFunction(w => document.querySelector('#print-preview-canvas').width === w, pixels);
    assert.deepEqual(await preview.boundingBox(), fit, mode + ': double-click fits the sheet');
    if (mode === 'normal') {
      await zoomPreview();
      await page.mouse.wheel(0, 1000);
      await page.waitForFunction(w => document.querySelector('#print-preview-canvas').width === w, pixels);
      assert.deepEqual(await preview.boundingBox(), fit, 'wheel zoom stops at fit');
    }
  };

  // 1. Nothing scrolls and nothing is clipped, in every print mode.
  // OPDS_UI_SCREENSHOT_DIR: a folder that gets one picture per case.
  const shots = process.env.OPDS_UI_SCREENSHOT_DIR;
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    for (const language of LANGUAGES) {
      await setLanguage(language);
      await openPrint();
      const modes = page.locator('.print-mode-btns button');
      for (let i = 0; i < MODES.length; i++) {
        await modes.nth(i).click();
        // The poster overview is drawn once the page sizes are known.
        if (MODES[i] === 'poster') await page.waitForSelector('.print-dialog .poster-overview');
        await page.waitForTimeout(150);
        if (viewport === VIEWPORTS[0] && language === 'en') await inspectPreview(MODES[i]);
        const m = await measure();
        const where = `${viewport.width}x${viewport.height} ${language} ${MODES[i]}`;
        if (shots) await page.locator('.print-dialog').screenshot({ path: path.join(shots, `${viewport.width}-${language}-${MODES[i]}.png`) });
        const window_ = { left: 0, top: 0, right: m.viewport.width, bottom: m.viewport.height };
        assert.ok(inside(m.dialog, window_), `${where}: the dialog fits in the window`);
        assert.deepEqual(m.scrolling, [], `${where}: no scroll bars inside the dialog`);
        assert.deepEqual(m.outside, [], `${where}: no control sticks out of the settings column`);
        assert.equal(m.buttons.length, 2, `${where}: Properties and Page setup`);
        for (const button of m.buttons) {
          assert.ok(inside(button, m.settings), `${where}: printer button inside the settings column`);
          assert.ok(inside(button, m.dialog) && inside(button, window_), `${where}: printer button inside dialog and window`);
        }
      }
      await modes.nth(0).click();
      await cancel();
    }
  }

  // 2. The dialog can be made larger and never opens larger than the window.
  await page.setViewportSize(VIEWPORTS[0]);
  await setLanguage('en');
  await openPrint();
  const resize = await page.evaluate(() => getComputedStyle(document.querySelector('.print-dialog')).resize);
  assert.equal(resize, 'both', 'the print dialog can be resized');
  await page.setViewportSize({ width: 900, height: 520 });
  await page.waitForTimeout(200);
  const small = await measure();
  assert.ok(small.dialog.right - small.dialog.left <= 900 && small.dialog.bottom - small.dialog.top <= 520,
    'in a small window the dialog is no larger than the window');
  await page.setViewportSize(VIEWPORTS[0]);
  await cancel();

  // 3. The Pages field: usable straight away, and it selects Custom.
  await openPrint();
  const active = () => page.locator('.print-pages-row .print-page-btn.active').evaluateAll((list) => list.map((e) => e.textContent.trim()));
  const pagesField = page.locator('#print-custom-pages');
  const copiesField = page.locator('#print-copies');
  assert.deepEqual(await active(), ['All'], 'the range starts at All');
  assert.equal(await copiesField.inputValue(), '1', 'copies start at 1');
  assert.equal(await pagesField.inputValue(), '', 'the Pages field starts empty');
  assert.equal(await pagesField.isDisabled(), false, 'the Pages field can be clicked while All is chosen');
  // Clicking in and leaving again without typing changes nothing.
  await pagesField.click();
  assert.deepEqual(await active(), ['Custom'], 'clicking in the Pages field selects Custom');
  await copiesField.click();
  assert.deepEqual(await active(), ['All'], 'leaving the empty Pages field goes back to the range before');
  // Typing keeps Custom.
  await pagesField.click();
  await page.keyboard.type('2-4, 7');
  assert.deepEqual(await active(), ['Custom']);
  await copiesField.click();
  assert.deepEqual(await active(), ['Custom'], 'a typed range stays chosen');
  assert.match(await page.locator('.print-page-info').textContent(), /^4 /, 'four pages to print');
  // Another range and back into the field: Custom again, the text is kept.
  await page.locator('.print-pages-row .print-page-btn').first().click();
  assert.deepEqual(await active(), ['All']);
  await pagesField.click();
  assert.deepEqual(await active(), ['Custom']);
  assert.equal(await pagesField.inputValue(), '2-4, 7');

  // 4. Cancel: the next dialog starts at All and 1 copy.
  await copiesField.fill('5');
  await cancel();
  await openPrint();
  assert.deepEqual(await active(), ['All'], 'after Cancel the range is All again');
  assert.equal(await copiesField.inputValue(), '1', 'after Cancel copies is 1 again');
  assert.equal(await pagesField.inputValue(), '');

  // 5. Print: the job gets the copies and the range, the next dialog starts
  // at All and 1 copy, and the other choices are remembered.
  await pagesField.click();
  await page.keyboard.type('3-5');
  await copiesField.fill('5');
  await page.locator('.print-subset-btns .print-subset-btn').nth(1).click();
  await page.locator('#print-duplex').selectOption('long-edge');
  const reverse = page.locator('.print-subset-btns + .print-checkbox-label input');
  await reverse.check();
  await page.locator('.print-footer-right .pref-btn-primary').click();
  await page.waitForSelector('.print-dialog', { state: 'detached' });
  await page.waitForFunction(() => window.printCalls.length >= 5);
  await page.waitForTimeout(300);
  const calls = await page.evaluate(() => window.printCalls);
  assert.equal(calls.length, 5, 'this job sends five copies');
  assert.ok(calls.every((c) => c.printer === PRINTERS[0].Name && c.duplex === 'long-edge'));
  const kept = await page.evaluate(async () => (await import('/js/core/state.ts')).state.preferences.printSettings);
  assert.equal('copies' in kept, false, 'the number of copies is not remembered');
  assert.equal('range' in kept, false, 'the page range is not remembered');
  assert.equal('customPages' in kept, false, 'the typed pages are not remembered');
  assert.equal(kept.duplex, 'long-edge');
  assert.equal(kept.printer, PRINTERS[0].Name);
  await openPrint();
  assert.deepEqual(await active(), ['All'], 'after printing the range is All again');
  assert.equal(await copiesField.inputValue(), '1', 'after printing copies is 1 again');
  assert.equal(await pagesField.inputValue(), '', 'after printing the Pages field is empty again');
  assert.equal(await page.locator('#print-duplex').inputValue(), 'long-edge', 'the sides are remembered');
  assert.equal(await reverse.isChecked(), true, 'reverse order is remembered');
  assert.deepEqual(await page.locator('.print-subset-btns .print-subset-btn.active').evaluateAll((l) => l.length), 1);
  assert.equal(await page.locator('.print-subset-btns .print-subset-btn').nth(1).evaluate((e) => e.classList.contains('active')), true, 'the subset is remembered');
  assert.equal(await page.locator('#print-printer').inputValue(), PRINTERS[0].Name, 'the printer is remembered');
  // An old preferences file with copies and a range in it: ignored.
  await cancel();
  await page.evaluate(async () => {
    const { state } = await import('/js/core/state.ts');
    state.preferences.printSettings = { ...state.preferences.printSettings, copies: 12, range: 'custom', customPages: '1-9' };
  });
  await openPrint();
  assert.deepEqual(await active(), ['All'], 'an old remembered range is ignored');
  assert.equal(await copiesField.inputValue(), '1', 'an old remembered number of copies is ignored');
  assert.equal(await pagesField.inputValue(), '');
  await cancel();

  // 6. Facing pages (#1586): the printer is asked for A3 for a pair of A4
  // pages, the preview shows the pairs, and the job is 1:1 on that sheet. The
  // choice is remembered.
  await page.evaluate(async () => {
    (await import('/js/core/state.ts')).state.preferences.printSettings = null;
    window.printCalls = [];
  });
  await openPrint();
  await page.locator('.print-mode-btns button').nth(MODES.indexOf('facing')).click();
  await pagesField.click();
  await page.keyboard.type('1-4');
  const header = async (needle) => {
    await page.waitForFunction((n) => document.querySelector('.print-preview-header').textContent.includes(n), needle);
    return page.locator('.print-preview-header').textContent();
  };
  assert.match(await header('Pages: 1 | 2'), /A3 landscape \(420 × 297 mm\).*Scale: 100%/);
  await page.locator('#print-facing-cover').check();
  await header('Pages: blank | 1');
  await page.locator('.print-preview-nav-btn').nth(2).click();
  await header('Pages: 2 | 3');
  await page.waitForTimeout(500);
  if (shots) await page.locator('.print-dialog').screenshot({ path: path.join(shots, 'facing-cover-2-3.png') });
  const printButton = page.locator('.print-footer-right .pref-btn-primary');
  await page.waitForFunction(() => !document.querySelector('.print-footer-right .pref-btn-primary').disabled);
  await zoomPreview(); // Print while zoomed and check the actual sheet sizes below.
  await printButton.click();
  await page.waitForSelector('.print-dialog', { state: 'detached' });
  await page.waitForFunction(() => window.printCalls.length >= 1);
  const [facing] = await page.evaluate(() => window.printCalls);
  assert.deepEqual([facing.papier, facing.orientatie, facing.plaatsing], ['a3', 'auto', 'vel']);
  const sheets = (await PDFDocument.load(new Uint8Array(await page.evaluate(() => window.tempPdf)))).getPages();
  assert.deepEqual(sheets.map((s) => [s.getWidth(), s.getHeight()].map((n) => Math.round((n * 25.4) / 72))), [[420, 297], [420, 297], [420, 297]]);
  const keptFacing = await page.evaluate(async () => (await import('/js/core/state.ts')).state.preferences.printSettings);
  assert.deepEqual([keptFacing.perSheet, keptFacing.facingCover, keptFacing.facingBinding], ['facing', true, 'left']);
  // Remembered; paper chosen in Page Setup that is too small: scaled down, with a warning.
  await page.evaluate(async () => {
    const setup = await import('/js/solid/components/dialogs/PageSetupDialog.jsx');
    const { getActiveDocument } = await import('/js/core/state.ts');
    setup.stelPaginaInstellingIn({ docId: getActiveDocument().id, size: 'a4', orientation: 'portrait', handmatig: true });
  });
  await openPrint();
  assert.equal(await page.locator('#print-facing-cover').isChecked(), true, 'the cover is remembered');
  assert.match(await header('A4 landscape'), /Scale: 71%/);
  await page.waitForSelector('.print-preview-warning');
  assert.match(await page.locator('.print-preview-warning').textContent(), /scaled down/);
  if (shots) await page.locator('.print-dialog').screenshot({ path: path.join(shots, 'facing-too-small.png') });
  await cancel();

  // 7. A manual A4 setup is overridden only when matching PDF pages (#1704).
  await page.evaluate(async () => {
    (await import('/js/core/state.ts')).state.preferences.printSettings = null;
    window.printCalls = [];
    window.tempPdfs = [];
  });
  await openPrint();
  const match = page.locator('#print-match-paper');
  assert.equal(await match.isChecked(), false);
  await pagesField.click();
  await page.keyboard.type('13-16');
  await copiesField.fill('2');
  await match.check();
  await header('A4 portrait');
  await page.locator('.print-preview-nav-btn').nth(2).click();
  await page.locator('.print-preview-nav-btn').nth(2).click();
  await header('A3 landscape');
  await match.uncheck();
  await header('A4 landscape');
  await match.check();
  await header('A3 landscape');
  await printButton.click();
  await page.waitForFunction(() => window.printCalls.length >= 6);
  assert.deepEqual(await page.evaluate(() => window.printCalls.map(c => c.papier)),
    ['a4', 'a3', 'a4', 'a4', 'a3', 'a4'], 'copies preserve paper changes in selection order');
  const outputs = await page.evaluate(() => window.tempPdfs);
  const sizes = [];
  for (const data of outputs) {
    const output = await PDFDocument.load(new Uint8Array(data));
    sizes.push(output.getPages().map(p => [Math.round(p.getWidth()), Math.round(p.getHeight())]));
  }
  assert.deepEqual(sizes, [[[595, 842], [595, 842]], [[1191, 842]], [[595, 842]]]);
  await openPrint();
  assert.equal(await match.isChecked(), true);
  await pagesField.click();
  await pagesField.fill('12,15');
  await header('Printer default');
  await page.locator('.print-preview-nav-btn').nth(2).click();
  await header('A3 landscape');
  await page.selectOption('#print-printer', PRINTERS[1].Name);
  await header('A3 is not available on this printer');
  await page.selectOption('#print-printer', 'opds:opslaan-als-pdf');
  assert.equal(await match.count(), 0);
  await page.selectOption('#print-printer', PRINTERS[0].Name);
  await header('A3 landscape');
  await page.locator('.print-mode-btns button').nth(MODES.indexOf('multiple')).click();
  assert.equal(await match.count(), 0);
  await cancel();

  assert.deepEqual(errors, [], 'no uncaught browser errors');
  console.log('PASS: print dialog fits at 1280x720 and 1920x1080 in en/nl/fr in every mode, resizable, Pages field selects Custom, range and copies reset, paper follows PDF pages across copies and printer changes');
} finally {
  await browser?.close();
  await server.close();
  await rm(cache, { recursive: true, force: true });
}
