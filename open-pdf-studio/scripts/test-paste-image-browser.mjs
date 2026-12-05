// Ctrl+V pastes the most recent copy: an image from the system clipboard or
// the annotations copied in the app (#1353).
//
// Real app in headless Chromium, real key presses and real paste events. The
// headless browser keeps its own clipboard in memory, so the clipboard of the
// machine is not touched. The annotation clipboard of the other windows is
// answered by a broker in this script, over the same call the desktop app
// makes to its Rust side: every answer arrives a task later, exactly the wait
// that emptied the paste event before the image was read.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { PDFDocument } from 'pdf-lib';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cacheDir = await mkdtemp(join(tmpdir(), 'opds-paste-image-'));
const server = await createServer({ root, cacheDir, logLevel: 'error',
  server: { host: '127.0.0.1', port: 18453, strictPort: false, hmr: false, watch: null } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  context.setDefaultNavigationTimeout(120000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);

  // The broker of the desktop app (annotation_clipboard.rs), shared by all windows.
  let latest = null, exchanges = 0;
  await context.exposeFunction('nativeClipboard', (command, { candidate, known }) => {
    assert.equal(command, 'exchange_annotation_clipboard');
    exchanges++;
    if (candidate && (!latest || candidate.at > latest.at)) latest = candidate;
    return { latest: latest && latest.id !== known ? latest : null, empty: !latest };
  });
  await context.route('**/js/annotations/window-clipboard.js*', async (route) => {
    const response = await route.fetch(), text = await response.text();
    assert.ok(text.includes('window.__TAURI__?.core?.invoke'));
    await route.fulfill({ response, body: text.replace('window.__TAURI__?.core?.invoke', 'window.nativeClipboard') });
  });

  const pdf = await PDFDocument.create(); pdf.addPage([600, 800]);
  const bytes = [...await pdf.save()];
  async function open() {
    const page = await context.newPage();
    page.on('pageerror', (e) => { throw e; });
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`);
    await page.locator('[data-tab="drawing"]').waitFor({ timeout: 120000 });
    await page.evaluate(async (bytes) => {
      const { cacheWebFile } = await import('/js/core/platform.js');
      const { createTab } = await import('/js/ui/chrome/tabs.js');
      const { loadPDFIfNeeded } = await import('/js/pdf/loader.js');
      cacheWebFile('paste.pdf', new Uint8Array(bytes));
      const { index } = createTab('paste.pdf');
      await loadPDFIfNeeded('paste.pdf', index);
      window.clipTest = { ...(await import('/js/annotations/clipboard.js')), ...(await import('/js/core/state.ts')) };
      // What an image copied in another application looks like to this page.
      window.copyImageElsewhere = async (color, w, h) => {
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        const x = c.getContext('2d'); x.fillStyle = color; x.fillRect(0, 0, w, h);
        const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      };
      window.clipboardTypes = async () => (await navigator.clipboard.read()).flatMap((i) => [...i.types]);
      window.pause = (ms) => new Promise((r) => setTimeout(r, ms));
    }, bytes);
    return page;
  }
  const marks = (page) => page.evaluate(() => clipTest.getActiveDocument().annotations
    .map((a) => ({ type: a.type, w: a.originalWidth, opacity: a.opacity })));
  const count = (page, n) => page.waitForFunction((n) => clipTest.getActiveDocument().annotations.length === n, n, { timeout: 10000 });
  const press = async (page, keys) => {
    await page.bringToFront();
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press(keys);
  };
  // The user switches to another application and comes back.
  const away = (page, elsewhere = null) => page.evaluate(async (elsewhere) => {
    await pause(5);
    window.dispatchEvent(new Event('blur'));
    await pause(5);
    if (elsewhere) await copyImageElsewhere(...elsewhere);
    window.dispatchEvent(new Event('focus'));
    await pause(5);
  }, elsewhere);
  const select = (page, index) => page.evaluate((index) => {
    const d = clipTest.getActiveDocument(), a = d.annotations[index];
    d.selectedAnnotations = [a]; d.selectedAnnotation = a;
  }, index);

  const a = await open();

  // 1. The report: an image on the clipboard, a PDF open, Ctrl+V.
  await a.evaluate(() => copyImageElsewhere('#ff0000', 40, 30));
  await press(a, 'Control+v');
  await count(a, 1);
  assert.deepEqual(await marks(a), [{ type: 'image', w: 40, opacity: 1 }]);
  console.log('PASS Ctrl+V pastes the image on the clipboard as one image annotation');

  // 2. An annotation copied in the app afterwards is the newer copy.
  await a.evaluate(() => {
    clipTest.getActiveDocument().annotations.push({ id: 'line-1', type: 'line', page: 1,
      startX: 100, startY: 100, endX: 200, endY: 160, color: '#123456', lineWidth: 2, opacity: 1 });
  });
  await select(a, 1);
  await press(a, 'Control+c');
  await a.waitForFunction(() => clipTest.state.clipboardAnnotation?.type === 'line');
  // The copy replaced the image on the system clipboard with the private marker.
  await a.waitForFunction(async () => (await clipboardTypes()).join() === 'web application/x-open-pdf-studio-annotations');
  await press(a, 'Control+v');
  await count(a, 3);
  assert.equal((await marks(a)).at(-1).type, 'line');
  console.log('PASS an annotation copied after the image is pasted, and the copy cleared the image');

  // 3. A new image copied elsewhere after that wins again.
  await away(a, ['#0000ff', 50, 20]);
  await press(a, 'Control+v');
  await count(a, 4);
  assert.deepEqual((await marks(a)).at(-1), { type: 'image', w: 50, opacity: 1 });
  console.log('PASS a new image copied elsewhere after the annotation copy is pasted');

  // 4. The annotation is copied again; leaving the app without copying
  //    anything does not bring the older image back.
  await select(a, 1);
  await press(a, 'Control+c');
  await a.waitForFunction(async () => !(await clipboardTypes()).includes('image/png'));
  await away(a);
  await press(a, 'Control+v');
  await count(a, 5);
  assert.equal((await marks(a)).at(-1).type, 'line');
  console.log('PASS an older image does not win after the app was out of focus');

  // 5. Copying an image annotation puts its picture on the system clipboard;
  //    that picture is not a newer copy: the annotation itself is pasted.
  await a.evaluate(() => { clipTest.getActiveDocument().annotations[3].opacity = 0.5; });
  await select(a, 3);
  await press(a, 'Control+c');
  await a.waitForFunction(async () => (await clipboardTypes()).includes('image/png'));
  await away(a);
  await press(a, 'Control+v');
  await count(a, 6);
  assert.deepEqual((await marks(a)).at(-1), { type: 'image', w: 50, opacity: 0.5 });
  // Another picture of the same size, copied elsewhere, is a newer copy.
  await away(a, ['#00ff00', 50, 20]);
  await press(a, 'Control+v');
  await count(a, 7);
  assert.deepEqual((await marks(a)).at(-1), { type: 'image', w: 50, opacity: 1 });
  console.log('PASS the picture of a copied image annotation pastes the annotation; a different picture of the same size is pasted as a new image');

  // 6. Paste on the ribbon takes the same route.
  await away(a, ['#ffff00', 33, 33]);
  await a.locator('[data-tab="drawing"]').click();
  await a.locator('#dr-paste').click();
  await count(a, 8);
  assert.deepEqual((await marks(a)).at(-1), { type: 'image', w: 33, opacity: 1 });
  await select(a, 1);
  await press(a, 'Control+c');
  await a.waitForFunction(async () => !(await clipboardTypes()).includes('image/png'));
  // Pasting the image selected it, which opened the ribbon tab for images.
  await a.locator('[data-tab="drawing"]').click();
  await a.locator('#dr-paste').click();
  await count(a, 9);
  assert.equal((await marks(a)).at(-1).type, 'line');
  console.log('PASS Paste on the ribbon pastes the image, and the annotations copied after it');

  // 7. A text field keeps its own paste.
  const typed = await a.evaluate(async () => {
    await navigator.clipboard.writeText('outside text');
    const input = document.createElement('input'); input.id = 'paste-probe';
    document.body.append(input); input.focus();
    return true;
  });
  assert.ok(typed);
  await a.keyboard.press('Control+v');
  await a.waitForFunction(() => document.getElementById('paste-probe').value === 'outside text');
  await a.evaluate(() => pause(300));
  assert.equal((await marks(a)).length, 9);
  await a.evaluate(() => document.getElementById('paste-probe').remove());
  console.log('PASS pasting text into a text field is untouched');

  // 8. A second window: a copy made in the first one is pasted there, but an
  //    image copied elsewhere after it wins there too.
  const b = await open();
  await select(a, 1);
  await press(a, 'Control+c');
  await a.waitForFunction(async () => (await clipboardTypes()).join() === 'web application/x-open-pdf-studio-annotations');
  await b.waitForFunction(() => clipTest.state.clipboardAnnotation?.id === 'line-1', null, { timeout: 10000 });
  await press(b, 'Control+v');
  await count(b, 1);
  assert.equal((await marks(b)).at(-1).type, 'line');
  await select(a, 1);
  await press(a, 'Control+c');
  await a.evaluate(() => pause(1500)); // the other window polls once a second
  await b.evaluate(() => copyImageElsewhere('#ff00ff', 21, 13));
  await press(b, 'Control+v');
  await count(b, 2);
  assert.deepEqual((await marks(b)).at(-1), { type: 'image', w: 21, opacity: 1 });
  console.log('PASS a copy from another window is pasted, an image copied after it wins');

  assert.ok(exchanges > 10, `the broker was asked (${exchanges})`);
  console.log('PASS: paste image and annotations, most recent copy wins');
} finally {
  await browser?.close(); await server.close(); await rm(cacheDir, { recursive: true, force: true });
}
