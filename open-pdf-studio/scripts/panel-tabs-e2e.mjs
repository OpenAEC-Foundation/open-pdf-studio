// Run with the Vite development server URL. Uses a new, empty browser profile.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { PDFDocument } from 'pdf-lib';

const pdf = await PDFDocument.create();
pdf.addPage().drawText('Docking test');
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 960 } });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
  await page.goto(process.argv[2] || 'http://127.0.0.1:5173', { waitUntil: 'domcontentloaded', timeout: 90000 });
  const tab = id => page.locator(`.left-panel-tab[data-panel="${id}"]`);
  const order = () => page.locator('#left-panel .left-panel-tab').evaluateAll(els => els.map(el => el.dataset.panel));
  const open = async () => {
    await page.locator('[data-tab="view"]').waitFor({ timeout: 90000 });
    await page.evaluate(async data => {
      const file = 'panels.pdf';
      (await import('/js/core/platform.js')).cacheWebFile(file, new Uint8Array(data));
      const { index } = (await import('/js/ui/chrome/tabs.js')).createTab(file);
      await (await import('/js/pdf/loader.js')).loadPDFIfNeeded(file, index);
    }, [...await pdf.save()]);
    await tab('thumbnails').waitFor();
  };
  const drag = async (id, x, y, cancel = false) => {
    const box = await tab(id).boundingBox();
    await page.mouse.move(box.x + 14, box.y + 14);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 6 });
    await page.locator('.panel-drop-indicator').waitFor();
    if (cancel) await page.keyboard.press('Escape');
    await page.mouse.up();
    await page.locator('.panel-drop-indicator').waitFor({ state: 'detached' });
  };
  await open();
  const initial = await order();
  const pos = await tab('thumbnails').boundingBox();
  await drag('bookmarks', pos.x + 14, pos.y + 3, true);
  assert.deepEqual(await order(), initial);
  await drag('bookmarks', pos.x + 14, pos.y + 3);
  assert.deepEqual((await order()).slice(0, 2), ['bookmarks', 'thumbnails']);
  await page.locator('#left-panel #thumbnails-panel.active').waitFor();
  await drag('annotations', 1392, pos.y + 65);
  await page.locator('#right-panel #annotations-panel.active').waitFor();
  await page.locator('#left-panel #thumbnails-panel.active').waitFor();
  await tab('bookmarks').click();
  await page.locator('#left-panel #bookmarks-panel.active').waitFor();
  await page.locator('#right-panel #annotations-panel.active').waitFor();
  await tab('thumbnails').click();
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 90000 });
  await open();
  assert.deepEqual((await order()).slice(0, 2), ['bookmarks', 'thumbnails']);
  await page.locator('#right-panel #annotations-panel.active').waitFor();
  await page.locator('#left-panel #thumbnails-panel.active').waitFor();
  const thumbs = await page.locator('#thumbnails-panel').elementHandle();
  await drag('thumbnails', 1392, pos.y + 60);
  await page.locator('#right-panel #thumbnails-panel.active').waitFor();
  assert.ok(await thumbs.evaluate(el => el === document.getElementById('thumbnails-panel')));
  await drag('thumbnails', pos.x + 14, pos.y + 3);
  await page.locator('#left-panel #thumbnails-panel.active').waitFor();
  await tab('annotations').click({ button: 'right' });
  await page.locator('[data-customize="panels"]').click();
  await page.locator('#customize-reset').click();
  assert.deepEqual(await order(), initial);
  assert.equal(await page.locator('#right-panel').isVisible(), false);
  assert.equal(await page.locator('#thumbnails-panel').count(), 1);
  assert.deepEqual(errors, []);
  console.log('Passed: cancel, reorder, dock, click, reload, move both ways, identity and reset');
} finally {
  await browser.close();
}
