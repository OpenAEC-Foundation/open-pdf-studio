// Exercise the real viewport compositor with known renderer pixels. Native
// PDFium is outside this test: rotation must preserve an already sharp bitmap.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const cache = await mkdtemp(path.join(tmpdir(), 'opds-rotation-sharpness-'));
const server = await createServer({
  root, cacheDir: cache, logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false },
  plugins: [{ name: 'sharpness-fixture', configureServer(server) {
    server.middlewares.use('/sharpness-test', (_, res) => {
      res.setHeader('Content-Type', 'text/html');
      res.end('<div id="pdf-container" style="width:600px;height:600px"><canvas id="pdf-canvas"></canvas></div>');
    });
  } }],
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  for (const dpr of [1, 1.25, 2]) {
    const page = await browser.newPage({ deviceScaleFactor: dpr });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/sharpness-test`);
    const results = await page.evaluate(async () => {
      const mod = await import('/js/pdf/pdf-viewport.js');
      const { viewportGeometrie } = await import('/js/pdf/weergave-rotatie.js');
      const vp = mod.viewport;
      const canvas = document.getElementById('pdf-canvas');
      mod.initViewport(canvas);
      mod.markAnchored();
      const results = [];
      const w = 200, h = 160, data = new Uint8ClampedArray(w * h * 4);
      // Thin strokes plus gray antialiased edges: both must survive unchanged.
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        data[i] = data[i + 1] = data[i + 2] = x % 4 === 0 ? 0 : x % 4 === 1 ? 128 : 255;
        if (y % 7 === 0) data[i] = data[i + 1] = data[i + 2] = 0;
        data[i + 3] = 255;
      }
      const bitmap = await createImageBitmap(new ImageData(data, w, h));
      for (const tile of [false, true]) for (const zoom of [4, 8.3]) {
        for (const rot of [0, 90, 180, 270]) for (const fraction of [0, 0.4, 0.75]) {
          const scale = zoom * devicePixelRatio;
          const x = tile ? (3000 + fraction) / scale : 0;
          const y = tile ? (3100 + fraction) / scale : 0;
          Object.assign(vp, {
            filePath: 'compositor-fixture.pdf', active: true, pageType: 'raster',
            pageW: tile ? 6000 / scale : w / scale, pageH: tile ? 6000 / scale : h / scale,
            zoom, rotation: 0, viewRotation: rot, offsetX: 0, offsetY: 0,
            currentBitmap: tile ? null : bitmap, currentTile: tile ? bitmap : null,
            currentTileMeta: tile ? { regionXpt: x, regionYpt: y, regionWpt: w / scale,
              regionHpt: h / scale, renderScale: scale } : null,
          });
          if (tile) {
            const m = viewportGeometrie(vp).matrix;
            const corners = [[x,y],[x+w/scale,y+h/scale]].map(([u,v]) =>
              [m[0]*u+m[2]*v+m[4], m[1]*u+m[3]*v+m[5]]);
            vp.offsetX = 180.25 / devicePixelRatio - Math.min(...corners.map(p => p[0]));
            vp.offsetY = 180.25 / devicePixelRatio - Math.min(...corners.map(p => p[1]));
          }
          vp.dirty = true;
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const m = viewportGeometrie(vp).matrix;
          const a = m[0] / zoom, b = m[1] / zoom, c = m[2] / zoom, d = m[3] / zoom;
          const tx = Math.round(m[4] * devicePixelRatio), ty = Math.round(m[5] * devicePixelRatio);
          const ox = Math.round(x * scale), oy = Math.round(y * scale);
          const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
          let mismatches = 0;
          for (let sy = 1; sy < h - 1; sy++) for (let sx = 1; sx < w - 1; sx++) {
            const dx = Math.floor(a*(ox+sx+0.5)+c*(oy+sy+0.5)+tx);
            const dy = Math.floor(b*(ox+sx+0.5)+d*(oy+sy+0.5)+ty);
            if (pixels[(dy * canvas.width + dx) * 4] !== data[(sy * w + sx) * 4]) mismatches++;
          }
          results.push({ tile, zoom, rot, fraction, mismatches });
        }
      }
      mod.destroyViewport(); bitmap.close();
      return results;
    });
    for (const result of results) assert.equal(result.mismatches, 0,
      `Renderer pixels must survive composition: ${JSON.stringify({ dpr, ...result })}`);
    assert.deepEqual(errors, []);
    console.log(`PASS DPR ${dpr}: ${results.length} whole-page/tile, zoom, rotation and fractional-origin cases`);
    await page.close();
  }
} finally {
  await browser?.close(); await server.close(); await rm(cache, { recursive: true, force: true });
}
