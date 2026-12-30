// Echte app: tekstlaag -> selectie -> Ctrl+C, zoekfallback en Office-downloads.
// Geen native IPC gesimuleerd; OS-WebView/installer blijft aparte kwalificatie.
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';

import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright';
import { createServer } from 'vite';
import { meshFixture } from './pdfjs-mesh-fixture.mjs';
import { mappedSpaceFixture, functionShadingFixture, axialFixture, sharedBranchFixture } from './pdfjs-monitor-fixtures.mjs';
import { ACTUAL_TEXT_CASES, ACCENT_CASES, TYPE1_CASES } from './pdfjs-text-fixtures.mjs';

import { unzip } from '../js/bcf/bcf-zip.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const temp = await mkdtemp(path.join(tmpdir(), 'opds-glyph-browser-'));
const server = await createServer({ root, cacheDir: temp, logLevel: 'error', server: { host: '127.0.0.1', port: 18079, strictPort: false, hmr: false } });
const textCase = (name, { pdf, text }) => ({ name, bytes: [...pdf()], expected: text });
const cases = [
  { name: 'mapped-space', bytes: [...mappedSpaceFixture()], expected: 'TRACK TACK' },
  textCase('actual-text', ACTUAL_TEXT_CASES.outside), // #1410
  textCase('overprinted-accent', ACCENT_CASES.dotlessI), // #1462
  { ...textCase('partial-tounicode', TYPE1_CASES.partial), noInk: true }, // #1434; the outlines of the test font have no area
];

let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  for (const dpr of [1, 2]) {

    const context = await browser.newContext({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: dpr, permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await context.newPage();
    page.on('console', msg => { if (msg.type() === 'error') console.error('browser:', msg.text()); });
    page.on('pageerror', error => console.error('pageerror:', error.message));
    page.setDefaultTimeout(30000);
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
    await page.waitForSelector('#tool-select', { timeout: 120000 });
    for (const c of cases) {
      const expected = c.expected;
      const result = await page.evaluate(async c => {
        const { createTab } = await import('/js/ui/chrome/tabs.js');
        const { loadPDF } = await import('/js/pdf/loader.js');
        const { index } = createTab(c.name + '.pdf');
        await loadPDF(c.name + '.pdf', index, new Uint8Array(c.bytes));
        const { setViewMode, setZoom } = await import('/js/pdf/renderer.js');
        await setViewMode('single'); await setZoom(1);
        const { getActiveDocument, state } = await import('/js/core/state.ts');
        const doc = getActiveDocument(); state.textSelectMode = true;
        const { extractPageText } = await import('/js/search/find-controller.js');
        const search = await extractPageText(doc.pdfDoc, 1, doc);
        const canvas = document.getElementById('pdf-canvas');
        const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        let ink = 0;
        for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 3] && pixels[i] < 200 && pixels[i + 1] < 200 && pixels[i + 2] < 200) ink++;
        return { search, ink };
      }, c);
      assert.equal(result.search.text ?? result.search.pageText, expected, `${c.name}: search fallback`);
      assert.ok(c.noInk || result.ink > 20, `${c.name}: nonblank render`);


      await page.waitForFunction(() => document.querySelector('#text-layer span, .textLayer span'));
      await page.evaluate(() => {
        const layer = document.getElementById('text-layer') || document.querySelector('.textLayer');
        const range = document.createRange(); range.selectNodeContents(layer);
        const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range);
        document.dispatchEvent(new Event('selectionchange'));
      });
      const selection = await page.evaluate(async () => (await import('/js/text/text-selection.js')).getSelectedText());
      assert.equal(selection.trim(), expected, `${c.name}: app selection`);
      await page.keyboard.press('Control+c');
      assert.equal((await page.evaluate(() => navigator.clipboard.readText())).trim(), expected, `${c.name}: clipboard`);
      for (const format of ['docx', 'odt']) {
        await page.evaluate(async format => (await import('/js/ui/chrome/export-verlies-bevestigen.js')).zetNietMeerVragen(format), format);
        const downloadPromise = page.waitForEvent('download');
        const exported = await page.evaluate(async format => (await import('/js/pdf/office-export.js')).exportOffice({ format, pages: [1] }), format);
        assert.equal(exported, true, `${c.name}: ${format} export`);
        const download = await downloadPromise;
        const files = await unzip(new Uint8Array(await readFile(await download.path())));
        const xml = new TextDecoder().decode(files.get(format === 'docx' ? 'word/document.xml' : 'content.xml'));
        assert.ok(xml.includes(expected), `${c.name}: ${format} exact logical text`);
        assert.ok(!xml.includes('T R A C K'), `${c.name}: ${format} no tracking spaces`);
      }
      console.log(`PASS ${c.name}: fixed DPR ${dpr} copy/search/DOCX/ODT/render`);
    }
    // Use the application's Vite alias and actual Worker in Chromium (no fake IPC).
    for (const c of [
      { name: 'type1', bytes: [...functionShadingFixture()], points: [[10, 50], [50, 50], [90, 50]], expected: [76, 128, 178] },
      { name: 'type2', bytes: [...axialFixture()], points: [[40, 20], [200, 20], [360, 20]], expected: [38, 89, 140] },
      { name: 'type4', bytes: [...sharedBranchFixture()], points: [[30, 55], [80, 55], [130, 55], [180, 55]], expected: [32, 64, 147, 178] },
    ]) {
      const pixels = await page.evaluate(async ({ bytes, points, dpr }) => {
        const source = await (await fetch('/js/pdf/office-export.js')).text();
        const pdfjs = await import(source.match(/import \* as pdfjsLib from "([^"]+)"/)[1]);
        const task = pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false });
        try {
          const document = await task.promise, p = await document.getPage(1);
          const viewport = p.getViewport({ scale: dpr });
          const canvas = window.document.createElement('canvas'); canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
          const ctx = canvas.getContext('2d');
          await p.render({ canvasContext: ctx, viewport }).promise;
          return points.map(([x, y]) => [...ctx.getImageData(Math.floor(x * dpr), Math.floor(y * dpr), 1, 1).data]);
        } finally { await task.destroy(); }
      }, { ...c, dpr });
      pixels.forEach((rgba, i) => assert.ok(Math.abs(rgba[0] - c.expected[i]) <= 4, `${c.name} DPR ${dpr}: ${rgba[0]} vs ${c.expected[i]}`));
      console.log(`PASS ${c.name}: production browser worker/render DPR ${dpr}`);
    }
    // #1702: real app canvas and the PDF.js path used by raster PDF export.
    for (const type of [4, 5, 6, 7]) {
      const samples = await page.evaluate(async ({ bytes, type }) => {
        const { createTab } = await import('/js/ui/chrome/tabs.js');
        const { loadPDF } = await import('/js/pdf/loader.js');
        const { getActiveDocument } = await import('/js/core/state.ts');
        const { setViewMode, setZoom } = await import('/js/pdf/renderer.js');
        const { rasterPaginaCanvas } = await import('/js/pdf/exporter.js');
        const name = 'mesh-' + type + '.pdf';
        await loadPDF(name, createTab(name).index, new Uint8Array(bytes));
        await setViewMode('single');
        await setZoom(2);
        const sample = canvas => [...canvas.getContext('2d').getImageData(
          Math.floor(canvas.width / 2), Math.floor(canvas.height * 0.9), 1, 1).data];
        const shown = sample(document.getElementById('pdf-canvas'));
        const exported = await rasterPaginaCanvas(getActiveDocument(), 1, 2, { motor: 'pdfjs' });
        return [shown, sample(exported.canvas)];
      }, { bytes: [...meshFixture(type)], type });
      for (const [r, g, b, a] of samples) {
        assert.ok(Math.abs(r - 191) <= 4 && g === 0 && Math.abs(b - 64) <= 4 && a === 255,
          `mesh ${type} DPR ${dpr}: ${JSON.stringify(samples)}`);
      }
      console.log(`PASS mesh ${type}: app page and raster export DPR ${dpr}`);
    }
    await context.close();
  }
} finally { await browser?.close(); await server.close(); await rm(temp, { recursive: true, force: true }); }
