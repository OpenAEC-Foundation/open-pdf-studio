// Text highlight mode on running text, in the real app: a drag from the
// middle of one line to the middle of a line further down gives ONE
// highlight that covers the whole selection, line ends included, as
// "Highlight Selection" does.
//   node scripts/test-text-highlight-prose-browser.mjs
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument, StandardFonts } from 'pdf-lib';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-highlight-prose-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18479, strictPort: false, hmr: false } });
const shotDir = process.env.OPDS_UI_SCREENSHOT_DIR || '';
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1300, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });

  const pdf = await PDFDocument.create();
  // Two fonts in turn, so that every word is its own span in the text layer,
  // as in a justified or mixed-style paragraph.
  const fonts = [await pdf.embedFont(StandardFonts.Helvetica), await pdf.embedFont(StandardFonts.HelveticaOblique)];
  const blad = pdf.addPage([595, 842]);
  const regels = [
    'The contractor shall verify all dimensions on site before any work starts',
    'and report every difference to the engineer in writing. No part of the',
    'structure may be loaded before the concrete has reached its design strength,',
    'unless the engineer has agreed to an earlier date in writing.',
  ];
  regels.forEach((regel, i) => {
    let x = 60;
    regel.split(' ').forEach((woord, k) => {
      const font = fonts[(i + k) % 2];
      blad.drawText(woord, { x, y: 760 - i * 18, size: 12, font });
      x += font.widthOfTextAtSize(woord, 12) + 3.4;
    });
  });
  const bytes = Array.from(await pdf.save());
  await page.evaluate(async (bytes) => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { index } = createTab('/proza.pdf');
    await loadPDF('/proza.pdf', index, new Uint8Array(bytes));
    (await import('/js/tools/highlight-mode.js')).kiesMarkering('text');
  }, bytes);
  await page.waitForFunction(() => [...document.querySelectorAll('.textLayer span')].some((s) => s.textContent.includes('contractor')), null, { timeout: 30000 });
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(async () => !!(await import('/js/core/state.ts')).state.textHighlightMode), true, 'text highlight mode is on');

  const midden = (woord) => page.evaluate((woord) => {
    const s = [...document.querySelectorAll('.textLayer span')].find((x) => !x.querySelector('span') && x.textContent.includes(woord));
    const knoop = [...s.childNodes].find((n) => n.nodeType === 3 && n.data.includes(woord));
    const bereik = document.createRange();
    bereik.setStart(knoop, knoop.data.indexOf(woord));
    bereik.setEnd(knoop, knoop.data.indexOf(woord) + woord.length);
    const r = bereik.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, woord);
  const markeringen = () => page.evaluate(async () => {
    const d = (await import('/js/core/state.ts')).getActiveDocument();
    return d.annotations.filter((a) => a.type === 'textHighlight').map((a) => ({ tekst: (a.selectedText || a.text || a.contents || '').replace(/\s+/g, ' ').trim(), vakken: (a.rects || a.quads || []).length }));
  });
  const sleep = async (van, naar) => {
    const a = await midden(van), b = await midden(naar);
    // Approach in steps, as a hand does: the app decides on each move whether
    // the next press goes to the text or to the annotations.
    await page.mouse.move(a.x - 30, a.y - 12, { steps: 4 });
    await page.mouse.move(a.x, a.y, { steps: 6 });
    await page.waitForTimeout(150);
    await page.mouse.down();
    await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 6 });
    await page.mouse.move(b.x, b.y, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(600);
  };

  // From "dimensions" (line 1) to "design" (line 3): the straight line
  // between them misses the end of line 1 and the start of line 3.
  await sleep('dimensions', 'design');
  let m = await markeringen();
  if (shotDir) { await mkdir(shotDir, { recursive: true }); await page.screenshot({ path: path.join(shotDir, 'highlight-prose.png') }); }
  assert.equal(m.length, 1, `one highlight for a drag over three lines (${JSON.stringify(m)})`);
  if (m[0].tekst) {
    for (const woord of ['starts', 'report', 'writing.', 'structure', 'reached'])
      assert.ok(m[0].tekst.includes(woord), `the highlight covers "${woord}" (${m[0].tekst})`);
  }
  assert.ok(m[0].vakken >= 3, `the highlight has a box on each of the three lines (${m[0].vakken})`);

  // One line: still one highlight.
  await sleep('unless', 'earlier');
  m = await markeringen();
  assert.equal(m.length, 2, `one more highlight for a drag on one line (${JSON.stringify(m)})`);

  assert.deepEqual(errors, [], 'no page errors');
  console.log('PASS: text highlight mode gives one highlight over several lines of running text, and one on a single line');
} finally {
  await browser?.close();
  await server.close();
  await rm(cache, { recursive: true, force: true });
}
