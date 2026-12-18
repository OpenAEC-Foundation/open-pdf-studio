// Real legacy/modern production assets, full worker/display patch chain,
// before/after control and actual partial PNG export against independent MuPDF.
import assert from 'node:assert/strict';
import { build, preview } from 'vite';
import { chromium } from 'playwright';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { createRequire } from 'node:module';
import * as mupdf from 'mupdf';
import { fillCases, evenOddFixture } from './pdfjs-even-odd-fixture.mjs';
import { patchKnockoutBounds } from './pdfjs-knockout-bounds.mjs';
import { patchSoftMaskBounds } from './pdfjs-soft-mask-bounds.mjs';
const require = createRequire(import.meta.url);
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const temp = mkdtempSync(join(tmpdir(), 'opds-even-odd-'));
const refs = new Map(), errors = [];
let renders = 0, exports = 0, reproduced = 0;
const browser = await chromium.launch({ headless: true });
try {
  for (const options of fillCases) for (const scale of [1, 3]) {
    const doc = mupdf.Document.openDocument(evenOddFixture(options), 'application/pdf');
    const page = doc.loadPage(0), pix = page.toPixmap(mupdf.Matrix.scale(scale,scale), mupdf.ColorSpace.DeviceRGB, false, false);
    refs.set(`${options.name}/${scale}`, await loadImage(pix.asPNG()));
    pix.destroy(); page.destroy(); doc.destroy();
  }
  for (const target of ['app','web-unit']) {
    const outDir = join(temp,target), configFile = resolve(target === 'app' ? 'vite.config.js' : 'vite.web-unit.config.js');
    const built = await build({ configFile, cacheDir: join(temp,'cache-'+target), logLevel: 'warn', build: { outDir, rollupOptions: {
      input: { main: resolve(target === 'app' ? 'index.html' : 'web-unit/src/index.js'), probe: resolve(`scripts/pdfjs-even-odd-${target === 'app' ? 'export' : 'browser'}-probe.mjs`) },
      preserveEntrySignatures: 'exports-only',
    } } });
    const probe = (Array.isArray(built) ? built[0] : built).output.find(c => c.type === 'chunk' && c.isEntry && c.name === 'probe');
    assert.ok(probe);
    // Same production display chain before #1521, never edits node_modules.
    writeFileSync(join(outDir,'control-pdfjs.mjs'), patchSoftMaskBounds(patchKnockoutBounds(readFileSync(require.resolve(`pdfjs-dist/${target === 'app' ? 'legacy/' : ''}build/pdf.mjs`),'utf8'))));
    writeFileSync(join(outDir,'fill-test.html'), '<!doctype html><title>Fill regression</title>');
    const server = await preview({ configFile, build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
    try {
      const page = await browser.newPage(); page.on('pageerror', e => errors.push(e.message));
      await page.goto(server.resolvedUrls.local[0]+'fill-test.html');
      for (const options of fillCases) for (const scale of [1,3]) for (const cropped of [false,true]) {
        const args = { url: '/'+probe.fileName, options, scale, cropped };
        const got = await page.evaluate(async a => (await import(a.url)).renderFill(a.options,a.scale,a.cropped),args);
        assert.deepEqual(got.center, options.hole ? [255,255,255,255] : [0,0,0,255], `${target}/${options.name}/${scale}/${cropped}`);
        await compare(got.png,refs.get(`${options.name}/${scale}`),scale,cropped,`${target}/${options.name}`); renders++;
        if (options.name === 'clipped') {
          const before = await page.evaluate(async a => (await import(a.url)).renderFill(a.options,a.scale,a.cropped,true),args);
          assert.deepEqual(before.center,cropped ? [255,255,255,255] : [0,0,0,255], 'baseline reproduces cropped hole');
          if (cropped) reproduced++;
        }
        if (target === 'app' && scale === 3) {
          const bytes = await page.evaluate(async a => (await import(a.url)).exportFill(a.options,a.scale,a.cropped),args);
          await compare(Buffer.from(bytes),refs.get(`${options.name}/${scale}`),scale,cropped,`export/${options.name}`); exports++;
        }
      }
      await page.close(); console.log(`PASS ${target}: ${renders} renders, ${exports} PNG exports, ${reproduced} before-fix failures reproduced`);
    } finally { await new Promise(resolve => server.httpServer.close(resolve)); }
  }
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({renders,exports,reproduced,reference:'MuPDF',pageErrors:errors}));
} finally { await browser.close(); rmSync(temp,{recursive:true,force:true}); }
async function compare(png, reference, scale, cropped, label) {
  const actual = await loadImage(png), w=(cropped?80:100)*scale, h=100*scale;
  assert.equal(actual.width,w); assert.equal(actual.height,h);
  const canvas=createCanvas(w,h),ctx=canvas.getContext('2d');ctx.drawImage(actual,0,0);
  const got=ctx.getImageData(0,0,w,h).data;
  ctx.clearRect(0,0,w,h);ctx.drawImage(reference,cropped?-20*scale:0,0);
  const expected=ctx.getImageData(0,0,w,h).data;
  let count=0;
  for(let y=2;y<h-2;y++) for(let x=2;x<w-2;x++) {
    const i=(y*w+x)*4;
    if ([-8,8,-8*w,8*w].some(offset => [0,1,2,3].some(c=>expected[i+offset+c]!==expected[i+c]))) continue;
    for(let c=0;c<4;c++) assert.ok(Math.abs(got[i+c]-expected[i+c])<=2,`${label}: (${x},${y}) channel${c}: ${got[i+c]} vs ${expected[i+c]}`);
    count++;
  }
  assert.ok(count > w*h*0.65,`${label}: sufficient interior coverage`);
}
