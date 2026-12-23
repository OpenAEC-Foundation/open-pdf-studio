// Exercise the desktop Single Page compositor with a synthetic document.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument } from 'pdf-lib';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const cacheDir = await mkdtemp(path.join(tmpdir(), 'opds-overlays-'));
const server = await createServer({ cacheDir, logLevel: 'error', server: { host: '127.0.0.1', port: 18537, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const pdf = await PDFDocument.create();
  pdf.addPage([600, 600]);
  const bytes = Array.from(await pdf.save());
  for (const dpr of [1, 1.25, 1.5, 2]) {
    const page = await browser.newPage({ deviceScaleFactor: dpr, viewport: { width: 1281, height: 901 } });
    await page.goto(server.resolvedUrls.local[0], { timeout: 120000 });
    await page.waitForSelector('#document-tabs', { timeout: 120000 });
    const results = await page.evaluate(async bytes => {
      const { state, getActiveDocument } = await import('/js/core/state.ts');
      const { createTab } = await import('/js/ui/chrome/tabs.js');
      const { loadPDF } = await import('/js/pdf/loader.js');
      const { redrawAnnotations } = await import('/js/annotations/rendering.js');
      const { applyToolTransform, resolvePointerCoords } = await import('/js/tools/tool-context.js');
      const { findAnnotationAt } = await import('/js/annotations/geometry.js');
      const { initViewport, setPage, viewport, worldToScreen } = await import('/js/pdf/pdf-viewport.js');
      state.preferences.defaultViewMode = 'single';
      const file = '/overlay.pdf';
      const tab = createTab(file);
      await loadPDF(file, tab.index, new Uint8Array(bytes));
      const doc = getActiveDocument();
      await doc._annotationCompletion;
      const pdf = document.getElementById('pdf-canvas');
      const ann = document.getElementById('annotation-canvas');
      const hl = document.getElementById('text-highlight-canvas');
      initViewport(pdf, () => redrawAnnotations(true));
      setPage(file, 1, 600, 600, 0, 0, 0);
      const rect = { x: 260, y: 320, width: 80, height: 20 };
      doc.annotations = [
        { id: 'line', type: 'line', page: 1, startX: 240, endX: 360, startY: 300, endY: 300, color: '#ff0000', lineWidth: 1 },
        { id: 'arrow', type: 'arrow', page: 1, startX: 240, endX: 360, startY: 360, endY: 360, color: '#0000ff', lineWidth: 1 },
        { id: 'mark', type: 'textHighlight', page: 1, ...rect, rects: [rect], color: '#ffff00', opacity: 1 },
      ];
      state.lastSnapResult = { type: 'polar', anchor: { x: 250, y: 270 }, x: 300, y: 270, angle: 0, length: 50 };
      const ctx = ann.getContext('2d');
      const fillText = ctx.fillText;
      // Measure the actual Polar font and the intermediate arrow bitmap.
      const drawImage = ctx.drawImage;
      let polarSize, arrowDensity;
      ctx.drawImage = function (image, ...args) {
        if (args.length === 4) arrowDensity = image.width / args[2];
        return drawImage.call(this, image, ...args);
      };
      ctx.fillText = function (text, ...args) {
        const m = this.getTransform();
        if (text.startsWith('Polar:')) polarSize = parseFloat(this.font) * Math.hypot(m.a, m.b);
        return fillText.call(this, text, ...args);
      };
      const size = c => [c.width, c.height, c.clientWidth, c.clientHeight];
      const pixel = (c, { x, y }) => Array.from(c.getContext('2d').getImageData(x * devicePixelRatio, y * devicePixelRatio, 1, 1).data);
      const results = [];
      for (const [zoom, viewRotation] of [[1, 0], [2.5, 90]]) {
        const offsetX = pdf.clientWidth / 2 - 300 * zoom - 8;
        const offsetY = pdf.clientHeight / 2 - 300 * zoom - 19;
        Object.assign(viewport, { zoom, viewRotation, offsetX, offsetY, dirty: true });
        await new Promise(requestAnimationFrame);
        polarSize = arrowDensity = null;
        redrawAnnotations(true);
        const point = worldToScreen(300, 300);
        const bounds = ann.getBoundingClientRect();
        const p = resolvePointerCoords({ clientX: bounds.left + point.x, clientY: bounds.top + point.y });
        ctx.save();
        applyToolTransform(ctx);
        const preview = ctx.getTransform().transformPoint({ x: 280, y: 300 });
        ctx.restore();
        results.push({ pdf: size(pdf), ann: size(ann), hl: size(hl), polarSize, arrowDensity, zoom, viewRotation,
          hit: findAnnotationAt(p.x, p.y, p.pageNum)?.id, line: pixel(ann, point), mark: pixel(hl, worldToScreen(300, 330)),
          preview: [preview.x, preview.y], target: worldToScreen(280, 300) });
      }
      if (devicePixelRatio === 2) {
        // 2000 × 1200 CSS pixels exceed the blend readback budget at DPR 2.
        for (const c of [pdf, ann]) {
          c.width = 4000;
          c.height = 2400;
          c.style.width = '2000px';
          c.style.height = '1200px';
        }
        pdf.getContext('2d').fillStyle = 'black';
        pdf.getContext('2d').fillRect(0, 0, 4000, 2400);
        Object.assign(viewport, { zoom: 4, viewRotation: 0, offsetX: 0, offsetY: 0 });
        doc.annotations = [{ id: 'blend', type: 'highlight', page: 1, x: 0, y: 0, width: 500, height: 300,
          fillColor: '#ffff00', opacity: 1, blendMode: 'multiply' }];
        redrawAnnotations(true);
        results[0].blend = [1, 1151, 1152, 1199].map(y => pixel(ann, { x: 20, y }));
      }
      return results;
    }, bytes);

    for (const r of results) {
      console.log(`DPR ${dpr}, zoom ${r.zoom}, rotation ${r.viewRotation}: PDF ${r.pdf}, overlays ${r.ann} / ${r.hl}`);
      assert.equal(r.pdf[0], Math.round(r.pdf[2] * dpr));
      assert.equal(r.pdf[1], Math.round(r.pdf[3] * dpr));
      assert.deepEqual(r.ann, r.pdf);
      assert.deepEqual(r.hl, r.pdf);
      for (const sample of r.blend || []) assert.deepEqual(sample, [0, 0, 0, 255]);
      assert.equal(r.hit, 'line');
      assert.ok(r.line[0] === 255 && r.line[3] > 0);
      assert.deepEqual(r.mark, [255, 255, 0, 255]);
      assert.ok(Math.abs(r.arrowDensity - r.zoom * dpr) < 0.01);
      assert.ok(Math.abs(r.polarSize / dpr - 11) < 0.01);
      assert.ok(Math.abs(r.preview[0] - r.target.x * dpr) < 0.01);
      assert.ok(Math.abs(r.preview[1] - r.target.y * dpr) < 0.01);
    }
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
  await rm(cacheDir, { recursive: true, force: true });
}
