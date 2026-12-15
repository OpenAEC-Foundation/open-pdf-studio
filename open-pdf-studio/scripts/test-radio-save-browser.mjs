// Radioknoppen via de echte formulierlaag bewaren en opnieuw openen (#1487).
// Optioneel: node scripts/test-radio-save-browser.mjs /pad/naar/permit.pdf
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';

const sample = process.argv[2];
const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-radio-save-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18487, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1300, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });
  let bytes;
  let name;
  if (sample) {
    bytes = new Uint8Array(await readFile(sample));
    name = 'TypeofBldg';
  } else {
    const pdf = await PDFDocument.create();
    const sheet = pdf.addPage([595, 842]);
    const group = pdf.getForm().createRadioGroup('choice');
    for (const [i, option] of ['first', 'second', 'third'].entries()) {
      group.addOptionToPage(option, sheet, { x: 60 + i * 70, y: 700, width: 20, height: 20 });
    }
    // Verschillende aan-waarden met dezelfde exporttekst, zoals het meldersbestand.
    group.acroField.dict.set(PDFName.of('Opt'), pdf.context.obj(['same', 'same', 'third'].map(PDFString.of)));
    group.acroField.setValue(group.acroField.getWidgets()[0].getOnValue());
    bytes = await pdf.save();
    name = 'choice';
  }
  async function open(bytes) {
    await page.evaluate(async bytes => {
      const { createTab } = await import('/js/ui/chrome/tabs.js');
      const { loadPDF } = await import('/js/pdf/loader.js');
      const file = `/radio-${Date.now()}.pdf`;
      const { index } = createTab(file);
      await loadPDF(file, index, new Uint8Array(bytes));
    }, Array.from(bytes));
    await page.waitForSelector('.formLayer input[type="radio"]', { timeout: 30000 });
  }
  await open(bytes);
  const radios = () => page.locator(`.formLayer input[type="radio"][name="${name}"]`).filter({visible:true});
  assert.equal(await radios().nth(0).isChecked(), true, 'initial selection is the first raw PDF widget, despite duplicate export text');
  assert.equal(await radios().nth(1).isChecked(), false, 'the second duplicate is not selected on opening');
  for (const index of [2, 1, 0, 2]) {
    await radios().nth(index).check();
    assert.equal(await radios().nth(index).isChecked(), true);
    const saved = await page.evaluate(async () => {
      const { getActiveDocument } = await import('/js/core/state.ts');
      const { bouwMomentopname } = await import('/js/pdf/saver.js');
      return Array.from(await bouwMomentopname(getActiveDocument()));
    });
    const pdf = await PDFDocument.load(new Uint8Array(saved));
    const group = pdf.getForm().getRadioGroup(name);
    const widgets = group.acroField.getWidgets();
    console.log(JSON.stringify({ index, value: group.acroField.getValue().decodeText(), states: widgets.map(w => w.getAppearanceState()?.decodeText()) }));
    assert.equal(group.acroField.getValue().decodeText(), widgets[index].getOnValue().decodeText(), 'saved /V identifies the clicked widget, also with duplicate export text');
    assert.deepEqual(widgets.map(w => w.getAppearanceState()?.decodeText()), widgets.map((w, i) => i === index ? w.getOnValue().decodeText() : 'Off'), 'only the clicked widget is on');
    await open(new Uint8Array(saved));
    assert.deepEqual(await radios().evaluateAll(inputs => inputs.map(i => i.checked)), widgets.map((_, i) => i === index), 'reopened controls keep the clicked widget');
  }
  assert.deepEqual(errors, [], 'no page errors');
  console.log('OK: radio selections survive save/reopen, including duplicate export text');
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(cache, { recursive: true, force: true });
}
