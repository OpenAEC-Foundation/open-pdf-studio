// Real thumbnail menu, table, file picker, CSV download and undo stack (#1675).
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument } from 'pdf-lib';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-page-names-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error',
  server: { host: '127.0.0.1', port: 18392, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
  await page.addInitScript(() => localStorage.setItem('opds:pdfEditorPreferences', JSON.stringify({ language: 'en' })));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('#tool-select', { timeout: 120000 });
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 3; i++) pdf.addPage([210, 297]);
  await page.evaluate(async bytes => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { getActiveDocument } = await import('/js/core/state.ts');
    const tab = createTab('sheets.pdf');
    await loadPDF('sheets.pdf', tab.index, new Uint8Array(bytes));
    window.doc = getActiveDocument();
    window.doc.bookmarks = [{ id: 'a', title: 'Cover', page: 1, parentId: null, sortOrder: 0, bold: true }];
    (await import('/js/solid/stores/leftPanelStore.js')).switchToLeftPanelTab('thumbnails');
  }, Array.from(await pdf.save()));
  const dialog = page.locator('.page-name-table');
  const rows = dialog.locator('tbody tr');
  const field = (i, name) => rows.nth(i).locator('[data-field="' + name + '"]');
  const action = name => dialog.locator('[data-action="' + name + '"]');
  const open = async () => {
    await page.locator('#thumbnails-container .thumbnail-item[data-page="1"]').click({ button: 'right' });
    await page.locator('[data-cmd="menu:thumbnail.pageNameTable"]').click();
    await dialog.waitFor();
  };
  const snapshot = () => page.evaluate(() => JSON.stringify([doc.pageLabels, doc.bookmarks, doc.undoStack.length, doc.modified]));
  const before = await snapshot();
  await open();
  assert.equal(await rows.count(), 3);
  await field(0, 'label').fill('Cancel');
  await dialog.getByText('Cancel', { exact: true }).click();
  assert.equal(await snapshot(), before);
  await open();
  const download = page.waitForEvent('download');
  await action('export').click();
  const csv = await readFile(await (await download).path(), 'utf8');
  assert.equal(csv.charCodeAt(0), 0xfeff);
  async function upload(text) {
    const pending = page.waitForEvent('filechooser');
    await action('import').click();
    await (await pending).setFiles({ name: 'sheets.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
    await page.waitForFunction(() => !document.querySelector('.page-name-table [data-action="import"]').disabled);
  }
  await upload(csv);
  assert.equal(await rows.locator('input[aria-invalid="true"]').count(), 0);
  await action('apply').click();
  assert.equal(await snapshot(), before);
  await open();
  await upload(csv.replace('"1","1","Cover"', '"9","Plan","Étage, A"'));
  assert.ok(await action('apply').isDisabled());
  assert.match(await dialog.locator('[role="alert"]').innerText(), /row 1/);
  assert.equal(await snapshot(), before);
  await field(0, 'page').fill('1');
  await field(1, 'label').evaluate(el => {
    const data = new DataTransfer();
    data.setData('text/plain', 'A-02\tFaçade\t2\r\nA-03\tNotes\t1\r\n');
    el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
  });
  assert.equal(await dialog.locator('tr.changed').count(), 3);
  if (process.env.OPDS_TABLE_SHOT) await dialog.screenshot({ path: process.env.OPDS_TABLE_SHOT });
  await rows.nth(1).getByTitle('Add', { exact: true }).click();
  await field(2, 'title').fill('Details');
  await field(2, 'level').fill('3');
  await rows.nth(3).getByTitle('Delete', { exact: true }).click();
  assert.equal(await snapshot(), before);
  await action('apply').click();
  await dialog.waitFor({ state: 'hidden' });
  assert.deepEqual(await page.evaluate(() => [doc.pageLabels, doc.bookmarks.map(b => b.title), doc.bookmarks[0].bold,
    doc.bookmarks[2].parentId === doc.bookmarks[1].id, doc.undoStack.length, doc.modified]),
  [['Plan', 'A-02', 'A-03'], ['Étage, A', 'Façade', 'Details'], true, true, 1, true]);
  const after = await snapshot();
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => doc.undoStack.length === 0);
  assert.equal(await snapshot(), before);
  await page.keyboard.press('Control+y');
  await page.waitForFunction(() => doc.undoStack.length === 1);
  assert.equal(await snapshot(), after);
  const saved = await page.evaluate(async () => {
    const { bouwMomentopname } = await import('/js/pdf/saver.js');
    return Array.from(await bouwMomentopname(doc));
  });
  await open();
  await page.evaluate(() => { doc.pdfaCompliance = 'PDF/A-2b'; });
  assert.ok(await action('apply').isDisabled());
  await page.evaluate(() => { doc.pdfaCompliance = null; });
  assert.ok(await action('apply').isEnabled());
  await page.evaluate(() => { doc.bookmarks[0].title = 'External edit'; });
  assert.ok(await action('apply').isDisabled());
  await dialog.getByText('Cancel', { exact: true }).click();
  await page.evaluate(async bytes => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { getActiveDocument } = await import('/js/core/state.ts');
    const tab = createTab('reopened.pdf');
    await loadPDF('reopened.pdf', tab.index, new Uint8Array(bytes));
    window.doc = getActiveDocument();
  }, saved);
  await page.waitForFunction(() => doc.bookmarks?.length === 3);
  assert.deepEqual(await page.evaluate(() => [doc.pageLabels, doc.bookmarks.map(b => [b.title, b.page]),
    doc.bookmarks[1].parentId === doc.bookmarks[0].id, doc.bookmarks[2].parentId === doc.bookmarks[1].id]),
  [['Plan', 'A-02', 'A-03'], [['Étage, A', 1], ['Façade', 2], ['Details', 2]], true, true]);
  assert.deepEqual(errors.filter(e => !e.startsWith('WebSocket closed without opened')), []);
  console.log('PASS: CSV, no-op, cancel, validation, Excel paste, nested edits, Ctrl+Z/Y and stale document');
} finally {
  await browser?.close();
  await server.close();
  await rm(cache, { recursive: true, force: true });
}
