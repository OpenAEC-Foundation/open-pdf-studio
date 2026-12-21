import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { importedDashPdf, IMPORTED_DASHES } from '../js/pdf/imported-dashes.fixture.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-imported-dashes-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false } });
let browser;
try {
  await server.listen(); browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });
  await page.evaluate(async bytes => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    await loadPDF('/imported-dashes.pdf', createTab('/imported-dashes.pdf').index, new Uint8Array(bytes));
  }, [...await importedDashPdf()]);
  const result = await page.evaluate(async patterns => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { drawAnnotation } = await import('/js/annotations/rendering.js');
    const { showProperties } = await import('/js/ui/panels/properties-panel.js');
    const { bouwMomentopname } = await import('/js/pdf/saver.js');
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { streepPatroon } = await import('/js/annotations/line-types.js');
    const doc = getActiveDocument(), anns = [...doc.annotations];
    const counts = [];
    for (const zoom of [1, 2]) for (let i = 0; i < anns.length; i++) {
      const a = anns[i];
      const actual = document.createElement('canvas'), expected = document.createElement('canvas');
      actual.width = expected.width = 1000; actual.height = expected.height = 1000;
      const c = actual.getContext('2d'), r = expected.getContext('2d');
      c.scale(zoom, zoom); r.scale(zoom, zoom); drawAnnotation(c, a);
      r.strokeStyle = '#ff0000'; r.lineWidth = 2; r.lineCap = 'butt'; r.setLineDash(patterns[i]);
      r.beginPath(); r.moveTo(a.startX, a.startY); r.lineTo(a.endX, a.endY); r.stroke();
      const p = c.getImageData(0,0,1000,1000).data, q = r.getImageData(0,0,1000,1000).data;
      let mismatches = 0, ink = 0;
      for(let j=0;j<p.length;j++) { if(p[j]!==q[j]) mismatches++; if(j%4===3 && p[j]) ink++; }
      counts.push({ zoom, i, mismatches, ink });
    }
    doc.selectedAnnotation = anns[0]; doc.selectedAnnotations = [anns[0]]; showProperties(anns[0]);
    const saved = await bouwMomentopname(doc);
    await loadPDF('/dash-roundtrip.pdf', createTab('/dash-roundtrip.pdf').index, new Uint8Array(saved));
    const current = getActiveDocument(), first = current.annotations[0];
    current.selectedAnnotation = first; current.selectedAnnotations = [first]; showProperties(first);
    const { default: i18n } = await import('/js/i18n/config.js');
    return { customLabel: i18n.t('common:custom'), counts, patterns: current.annotations.map(a => streepPatroon(a.borderStyle)), selectedStyle: first.borderStyle };
  }, IMPORTED_DASHES);
  assert.equal(result.counts.length, 8);
  for(const row of result.counts) { assert.equal(row.mismatches, 0, JSON.stringify(row)); assert.ok(row.ink > 0); }
  assert.deepEqual(result.patterns, IMPORTED_DASHES);
  await page.waitForFunction(style => document.querySelector('#prop-border-style')?.value === style, result.selectedStyle);
  assert.equal(await page.locator('#prop-border-style option:checked').innerText(), result.customLabel);
  await page.click('[data-tab="format"]');
  await page.waitForFunction(style => document.querySelector('#fmt-border-style')?.value === style, result.selectedStyle);
  assert.equal(await page.locator('#fmt-border-style option:checked').innerText(), result.customLabel);
  if(process.env.OPDS_DASH_SCREENSHOT) await page.screenshot({path:process.env.OPDS_DASH_SCREENSHOT});
  await page.selectOption('#fmt-border-style', 'solid');
  const changed = await page.evaluate(async () => (await import('/js/core/state.ts')).getActiveDocument().selectedAnnotation.borderStyle);
  assert.equal(changed, 'solid');
  assert.deepEqual(errors, []);
  console.log('PASS: four imported dash arrays, eight exact Canvas comparisons, save/reload, Properties/Format Custom labels and explicit replacement');
} finally { await browser?.close(); await server.close(); await rm(cache, { recursive:true, force:true }); }
