// Mirroring an arc in the real app (#1423): the Arrange buttons "Flip
// horizontally" and "Flip vertically" turn an arc over within its own
// bounding box, and the drawing on the canvas follows.
//   node scripts/test-arc-mirror-browser.mjs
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
const cache = await mkdtemp(path.join(tmpdir(), 'opds-arc-mirror-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18476, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1300, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });

  const pdf = await PDFDocument.create();
  pdf.addPage([842, 595]);
  const bytes = Array.from(await pdf.save());
  await page.evaluate(async (bytes) => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { index } = createTab('/boog.pdf');
    await loadPDF('/boog.pdf', index, new Uint8Array(bytes));
  }, bytes);
  await page.waitForTimeout(800);

  // An arc that bulges downwards: the lower half of a circle, minus a bit.
  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { showProperties } = await import('/js/ui/panels/properties-panel.js');
    const { redrawAnnotations } = await import('/js/annotations/rendering.js');
    const doc = getActiveDocument();
    const ann = createAnnotation({ id: 'boog-1', type: 'arc', page: 1, centerX: 300, centerY: 200, radius: 60, startAngle: 0.3, endAngle: 2.2, color: '#ff0000', strokeColor: '#ff0000', lineWidth: 3 });
    doc.annotations.push(ann);
    doc.selectedAnnotation = ann;
    doc.selectedAnnotations = [ann];
    showProperties(ann);
    redrawAnnotations();
  });
  await page.waitForTimeout(300);

  const lees = () => page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { boogKader } = await import('/js/annotations/boog-spiegelen.js');
    const a = getActiveDocument().annotations.find((x) => x.id === 'boog-1');
    const mid = (a.startAngle + (a.endAngle < a.startAngle ? a.endAngle + Math.PI * 2 : a.endAngle)) / 2;
    return { kader: boogKader(a), topY: a.centerY + a.radius * Math.sin(mid), topX: a.centerX + a.radius * Math.cos(mid) };
  });
  const bijna = (a, b, wat) => assert.ok(Math.abs(a - b) < 1e-6, `${wat}: ${a} != ${b}`);

  const voor = await lees();
  await page.click('.ribbon-tab[data-tab="arrange"]');
  await page.waitForSelector('#arr-flip-v');

  await page.click('#arr-flip-v');
  await page.waitForTimeout(200);
  const verticaal = await lees();
  for (const k of ['minX', 'maxX', 'minY', 'maxY']) bijna(verticaal.kader[k], voor.kader[k], `the arc stays in its box after a vertical flip (${k})`);
  bijna(verticaal.topY, voor.kader.minY + voor.kader.maxY - voor.topY, 'the middle of the arc moved to the other side');
  assert.ok(Math.abs(verticaal.topY - voor.topY) > 20, 'the arc really turned over');
  bijna(verticaal.topX, voor.topX, 'a vertical flip does not move the arc sideways');

  await page.click('#arr-flip-h');
  await page.waitForTimeout(200);
  const horizontaal = await lees();
  for (const k of ['minX', 'maxX', 'minY', 'maxY']) bijna(horizontaal.kader[k], voor.kader[k], `the arc stays in its box after a horizontal flip (${k})`);
  bijna(horizontaal.topX, voor.kader.minX + voor.kader.maxX - verticaal.topX, 'the middle of the arc moved to the other side horizontally');

  assert.deepEqual(errors, [], 'no page errors');
  console.log('OK: an arc mirrors horizontally and vertically within its own box');
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(cache, { recursive: true, force: true }).catch(() => {});
}
