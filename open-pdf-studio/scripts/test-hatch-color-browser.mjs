// #1483: echte eigenschappeninvoer -> PDF -> heropenen. De native Windows
// kleurenkiezer wordt niet geopend; diens color-inputgebeurtenis wordt gebruikt.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument, PDFName, decodePDFRawStream } from 'pdf-lib';
const root = fileURLToPath(new URL('../', import.meta.url));
const cache = await mkdtemp(path.join(tmpdir(), 'opds-hatch-color-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  for (const inherited of [true, false]) {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    page.setDefaultTimeout(30000);
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
    await page.waitForSelector('#tool-select', { timeout: 120000 });
    await page.evaluate(async inherited => {
      const { getActiveDocument } = await import('/js/core/state.ts');
      await (await import('/js/pdf/loader.js')).createBlankPDF(595, 842, 1);
      const doc = getActiveDocument();
      const { buildAnnotationProps } = await import('/js/tools/annotation-creators.js');
      const { createAnnotation } = await import('/js/annotations/factory.js');
      const shape = buildAnnotationProps('box', 100, 100, 300, 240);
      // Een rechthoek met een oranje lijnstijl, zonder eigen arceringskleur.
      if (inherited) shape.color = shape.strokeColor = '#ff4600';
      doc.annotations = [createAnnotation(shape)];
      const ann = doc.annotations[0]; doc.selectedAnnotation = ann; doc.selectedAnnotations = [ann];
      const props = await import('/js/solid/stores/propertiesStore.js');
      props.storeShowProperties(ann); props.updateAnnotProp('hatchPattern', 'diagonal-left');
    }, inherited);
    const field = label => page.locator('.property-group').filter({ has: page.locator('label', { hasText: label }) });
    const hatch = () => field(/Hatch Color|Arceringkleur/i);
    const colorInput = field(inherited ? /Stroke Color|Lijnkleur/i : /Hatch Color|Arceringkleur/i).locator('input[type="color"]');
    await colorInput.evaluate(e => { e.value = '#ff4600'; e.dispatchEvent(new Event('input', { bubbles: true })); });
    assert.equal(await hatch().locator('.color-hex').innerText(), '#FF4600');
    const raw = await page.evaluate(async () => {
      const a = (await import('/js/core/state.ts')).getActiveDocument().annotations[0];
      return { hatch: a.hatchColor ?? null, stroke: a.strokeColor };
    });
    assert.equal(raw.hatch, inherited ? null : '#ff4600');
    for (let cycle = 0; cycle < 2; cycle++) {
      const saved = await page.evaluate(async () => [...await (await import('/js/pdf/saver.js'))
        .bouwMomentopname((await import('/js/core/state.ts')).getActiveDocument())]);
      const pdf = await PDFDocument.load(new Uint8Array(saved));
      const ann = pdf.getPage(0).node.lookup(PDFName.of('Annots')).lookup(0);
      assert.equal(ann.lookup(PDFName.of('OPS_HatchColor')).decodeText(), '#ff4600');
      const ap = ann.lookup(PDFName.of('AP')).lookup(PDFName.of('N'));
      const content = Buffer.from(decodePDFRawStream(ap).decode()).toString('latin1');
      const colors = [...content.matchAll(/([\d.]+) ([\d.]+) ([\d.]+) RG/g)]
        .map(m => m.slice(1).map(v => Math.round(Number(v) * 255)));
      assert.ok(colors.some(c => c.join(',') === '255,70,0'), 'orange hatch in saved appearance');
      const reopened = await page.evaluate(async ({ bytes, cycle }) => {
        const { createTab } = await import('/js/ui/chrome/tabs.js');
        const { getActiveDocument } = await import('/js/core/state.ts');
        const file = `/hatch-color-${cycle}.pdf`;
        const { index } = createTab(file);
        await (await import('/js/pdf/loader.js')).loadPDF(file, index, new Uint8Array(bytes));
        await getActiveDocument()._annotationCompletion;
        const doc = getActiveDocument(); const a = doc.annotations.find(a => a.type === 'box');
        doc.selectedAnnotation = a; doc.selectedAnnotations = [a];
        (await import('/js/solid/stores/propertiesStore.js')).storeShowProperties(a);
        return { color: a.hatchColor, pattern: a.hatchPattern };
      }, { bytes: saved, cycle });
      assert.deepEqual(reopened, { color: '#ff4600', pattern: 'diagonal-left' });
      assert.equal(await hatch().locator('.color-hex').innerText(), '#FF4600');
    }
    console.log(`${inherited ? 'Inherited' : 'Explicit'} hatch color: Properties input, PDF metadata/AP, two reopen cycles passed.`);
    await page.close();
  }
} finally {
  await browser?.close(); await server.close(); await rm(cache, { recursive: true, force: true });
}
