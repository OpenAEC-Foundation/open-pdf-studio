// #1639: gebouwde app (legacy) en webonderdeel (modern) in Chromium, met de
// echte worker, de weergaveroute en de rasterexport van de app.
import assert from 'node:assert/strict';
import { build, preview } from 'vite';
import { chromium } from 'playwright';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { PAGE_RULES, TILE_RULES, measureThinRules } from './pdfjs-thin-rule-fixture.mjs';
const temp = mkdtempSync(join(tmpdir(), 'opds-thin-browser-')), errors = [];
const browser = await chromium.launch({ headless: true });
let checks = 0;
function check(label, line, shape, scale, strength = 1, fitted = true) {
  // De weergave past de pagina in hele pixels; de export houdt de schaal zelf aan.
  assert.ok(Math.abs(line.length - shape.height * scale) < 1, `${label}: canvas height`);
  const m = measureThinRules(line, { ...shape, scale: fitted ? line.length / shape.height : scale, strength });
  assert.equal(m.bands, m.count, `${label}: bands`);
  assert.ok(m.shift < 0.25, `${label}: shift ${m.shift}`);
  for (const width of [m.minWidth, m.maxWidth]) assert.ok(Math.abs(width - m.expectedWidth) <= m.expectedWidth * 0.12, `${label}: width ${width} vs ${m.expectedWidth}`);
  checks++;
  return `${m.bands}/${m.count} shift ${m.shift.toFixed(2)} width ${m.minWidth.toFixed(2)}..${m.maxWidth.toFixed(2)} (${m.expectedWidth})`;
}
try {
  for (const target of ['app', 'web-unit']) {
    const outDir = join(temp, target), configFile = resolve(target === 'app' ? 'vite.config.js' : 'vite.web-unit.config.js');
    const input = { main: resolve(target === 'app' ? 'index.html' : 'web-unit/src/index.js'), probe: resolve(`scripts/pdfjs-thin-rule-${target === 'app' ? 'export' : 'browser'}-probe.mjs`) };
    const built = await build({ configFile, cacheDir: join(temp, 'cache-' + target), logLevel: 'error', build: { outDir, rollupOptions: { input, preserveEntrySignatures: 'exports-only' } } });
    const probe = (Array.isArray(built) ? built[0] : built).output.find(c => c.type === 'chunk' && c.isEntry && c.name === 'probe'); assert.ok(probe);
    writeFileSync(join(outDir, 'rules-test.html'), '<!doctype html><title>Thin rules</title>');
    const server = await preview({ configFile, build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
    try {
      const page = await browser.newPage(); page.on('pageerror', e => errors.push(e.message));
      await page.goto(server.resolvedUrls.local[0] + 'rules-test.html');
      const url = '/' + probe.fileName;
      for (const [name, route, shape, scale, dpr, strength] of [
        ['page', 'mask', PAGE_RULES, 1.5, 1], ['page', 'mask', PAGE_RULES, 2, 1], ['page', 'mask', PAGE_RULES, 2, 2], ['page', 'mask', PAGE_RULES, 1.5, 1.25],
        ['tile', 'mask', TILE_RULES, 1.5, 1], ['tile', 'mask', TILE_RULES, 2, 1],
        ['form', 'form', PAGE_RULES, 2, 1], ['pattern', 'pattern', PAGE_RULES, 2, 1], ['isolated', 'isolated', PAGE_RULES, 2, 1, 0.5],
      ]) {
        const { line, ms } = await page.evaluate(async a => (await import(a.url)).renderRules(a.route, a.shape, a.scale, a.dpr), { url, route, shape, scale, dpr });
        console.log(`PASS ${target}/${name}@${scale} dpr ${dpr}: ${check(`${target}/${name}@${scale}`, line, shape, scale, strength)} ${Math.round(ms)} ms`);
      }
      if (target === 'app') for (const scale of [1.5, 2]) {
        const line = await page.evaluate(async a => (await import(a.url)).exportRules('mask', a.shape, a.scale), { url, shape: PAGE_RULES, scale });
        console.log(`PASS export@${scale}: ${check(`export@${scale}`, line, PAGE_RULES, scale, 1, false)}`);
      }
      await page.close();
    } finally { await new Promise(r => server.httpServer.close(r)); }
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ checks, pageErrors: errors }));
} finally { await browser.close(); rmSync(temp, { recursive: true, force: true }); }
