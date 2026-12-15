// Extra line types in the real app: the border style select offers the six new
// types, and lines, polylines, shapes, freehand and arcs keep them after
// save and reopen (annotations/line-types.js).
//   node scripts/test-lijntypen-browser.mjs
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
const cache = await mkdtemp(path.join(tmpdir(), 'opds-lijntypen-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18502, strictPort: false, hmr: false } });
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
    const { index } = createTab('/lijntypen.pdf');
    await loadPDF('/lijntypen.pdf', index, new Uint8Array(bytes));
  }, bytes);
  await page.waitForTimeout(800);

  const uit = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { showProperties } = await import('/js/ui/panels/properties-panel.js');
    const { bouwMomentopname } = await import('/js/pdf/saver.js');
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const wacht = (ms) => new Promise((r) => setTimeout(r, ms));
    const doc = getActiveDocument();
    const nieuw = ['dash-2-2', 'dash-3-3', 'dash-4-4', 'dash-4-3-2-3', 'dash-4-3-16-3', 'dash-8-4-4-4'];
    const stijl = { page: 1, color: '#cc0000', strokeColor: '#cc0000', lineWidth: 2 };
    const vormen = [
      { type: 'line', startX: 60, startY: 60, endX: 400, endY: 60 },
      { type: 'polyline', points: [{ x: 60, y: 120 }, { x: 200, y: 120 }, { x: 200, y: 200 }] },
      { type: 'box', x: 60, y: 240, width: 140, height: 70 },
      { type: 'draw', path: [{ x: 60, y: 360 }, { x: 160, y: 360 }, { x: 260, y: 370 }] },
      { type: 'arc', centerX: 200, centerY: 440, radius: 60, startAngle: 0.2, endAngle: 2.4 },
      { type: 'circle', x: 400, y: 240, width: 100, height: 70 },
    ];
    // The select in the properties panel offers every new type.
    const eerste = createAnnotation({ id: 'lt-sel', ...stijl, ...vormen[2], borderStyle: 'dash-4-4' });
    doc.annotations.push(eerste);
    doc.selectedAnnotation = eerste; doc.selectedAnnotations = [eerste];
    showProperties(eerste);
    await wacht(300);
    const opties = [...document.querySelectorAll('#prop-border-style option')].map((o) => ({ v: o.value, t: o.textContent }));
    doc.annotations.length = 0;

    const verwacht = [];
    vormen.forEach((vorm, i) => {
      const bs = nieuw[i % nieuw.length];
      const id = `lt-${i}`;
      doc.annotations.push(createAnnotation({ id, ...stijl, ...vorm, borderStyle: bs }));
      verwacht.push({ type: vorm.type, borderStyle: bs });
    });
    const opgeslagen = await bouwMomentopname(doc);
    const { index } = createTab('/lijntypen-terug.pdf');
    await loadPDF('/lijntypen-terug.pdf', index, new Uint8Array(opgeslagen));
    await wacht(600);
    const terug = getActiveDocument().annotations.map((a) => ({ type: a.type, borderStyle: a.borderStyle }));
    return { opties, verwacht, terug };
  });
  for (const id of ['solid', 'dashed', 'dotted', 'dash-dot', 'long-dash-dot-dot', 'dash-2-2', 'dash-3-3', 'dash-4-4', 'dash-4-3-2-3', 'dash-4-3-16-3', 'dash-8-4-4-4']) {
    assert.ok(uit.opties.some((o) => o.v === id), `the select offers ${id} (${JSON.stringify(uit.opties.map((o) => o.v))})`);
  }
  assert.ok(uit.opties.find((o) => o.v === 'dash-4-3-16-3').t.includes('4-3-16-3'), 'the new types have a readable name');
  for (const v of uit.verwacht) {
    const gevonden = uit.terug.find((a) => a.type === v.type);
    assert.ok(gevonden, `${v.type} comes back`);
    assert.equal(gevonden.borderStyle, v.borderStyle, `${v.type} keeps ${v.borderStyle}`);
  }
  assert.deepEqual(errors, [], 'no page errors');
  console.log('OK: the new line types are offered and survive a save for lines, polylines, shapes, freehand and arcs');
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(cache, { recursive: true, force: true }).catch(() => {});
}
