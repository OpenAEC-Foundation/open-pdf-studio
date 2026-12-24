// Issue #1579: the shared step buttons must not hide digits in ribbon
// percentages. Exercise the real fields and annotation model in Chromium.
// Run: node scripts/test-ribbon-opacity-browser.mjs
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-ribbon-opacity-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1800, height: 1100 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.locator('#tool-select').waitFor({ timeout: 120000 });
  await page.evaluate(async () => {
    const { createBlankPDF } = await import('/js/pdf/loader.js');
    await createBlankPDF(595, 842, 1);
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const core = await import('/js/core/state.ts');
    const props = await import('/js/ui/panels/properties-panel.js');
    const ribbon = await import('/js/solid/stores/ribbonStore.js');
    const undo = await import('/js/core/undo-manager.js');
    const { pasUiSchaalToe } = await import('/js/core/ui-scale.js');
    const i18next = (await import('/js/i18n/config.js')).default;
    await i18next.changeLanguage('en');
    const doc = core.getActiveDocument();
    for (const x of [50, 250]) doc.annotations.push(createAnnotation({ type: 'box', page: 1,
      x, y: 50, width: 150, height: 100, strokeColor: '#000000', fillColor: '#ff0000',
      opacity: 1, fillOpacity: 1, lineWidth: 2 }));
    doc.selectedAnnotations = [doc.annotations[0]];
    props.showProperties(doc.annotations[0]);
    ribbon.setContextualTabsVisible(true);
    ribbon.setActiveTab('format');
    window.opacityTest = { core, props, undo, pasUiSchaalToe };
  });

  const textField = id => page.locator(`#${id} + input`);
  const waitForLayout = () => page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(resolve))));
  async function checkReadable(id) {
    const result = await textField(id).evaluate(el => {
      const css = getComputedStyle(el);
      const sample = document.createElement('span');
      sample.style.fontFamily = css.fontFamily;
      sample.style.fontSize = css.fontSize;
      sample.style.fontWeight = css.fontWeight;
      sample.style.fontVariantNumeric = css.fontVariantNumeric;
      sample.style.letterSpacing = css.letterSpacing;
      sample.style.position = 'absolute';
      sample.style.whiteSpace = 'pre';
      sample.textContent = '100';
      document.body.append(sample);
      const needed = sample.getBoundingClientRect().width;
      sample.remove();
      return { available: el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight),
        needed, focused: document.activeElement === el, stepping: el.classList.contains('numeric-field-stepping') };
    });
    assert.ok(result.focused && result.stepping, `${id}: focused with shared step controls`);
    assert.ok(result.available >= result.needed + 1, `${id}: three digits and caret fit: ${JSON.stringify(result)}`);
  }
  async function enter(id, value) {
    const input = textField(id);
    // Click the text inset, clear of the shared step buttons.
    await input.dblclick({ position: { x: 3, y: 8 } });
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type(value, { delay: 50 });
    await waitForLayout();
    assert.equal(await input.inputValue(), value, `${id}: complete typed value`);
    await checkReadable(id);
    assert.equal(await page.locator(`#${id}`).inputValue(), value, `${id}: slider follows typing`);
    const property = id === 'fmt-opacity' ? 'opacity' : 'fillOpacity';
    assert.equal(await page.evaluate(property =>
      window.opacityTest.core.getActiveDocument().annotations[0][property], property), Number(value) / 100);
  }

  let flyoutCases = 0;
  for (const singleRow of [false, true]) {
    for (const scale of [100, 150]) {
      console.log('Overflow scenario:', { singleRow, scale });
      await page.setViewportSize({ width: (singleRow ? 600 : 900) * scale / 100, height: 1100 });
      await page.evaluate(({ singleRow, scale }) => {
        window.opacityTest.core.state.preferences.ribbonSingleRow = singleRow;
        window.opacityTest.pasUiSchaalToe(scale);
      }, { singleRow, scale });
      await waitForLayout();
      const more = page.locator('.ribbon-overflow-btn:visible');
      if (!(await more.getAttribute('class')).includes(' open')) await more.click();
      await waitForLayout();
      for (const id of ['fmt-opacity', 'fmt-fill-opacity']) {
        assert.equal(await page.locator(`.ribbon-overflow-flyout #${id}`).count(), 1, `${id}: test the overflow control`);
        for (const value of ['25', '100']) {
          await enter(id, value);
          flyoutCases++;
        }
      }
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('.ribbon-overflow-flyout:visible').count(), 0, 'Escape closes overflow');
    }
  }
  let cases = 0;
  for (const singleRow of [false, true]) {
    for (const scale of [100, 125, 150]) {
      // A wide window isolates text sizing from the separate overflow flyout.
      await page.setViewportSize({ width: 1800 * scale / 100, height: 1100 });
      await page.evaluate(({ singleRow, scale }) => {
        window.opacityTest.core.state.preferences.ribbonSingleRow = singleRow;
        window.opacityTest.pasUiSchaalToe(scale);
      }, { singleRow, scale });
      await waitForLayout();
      for (const id of ['fmt-opacity', 'fmt-fill-opacity']) {
        for (const value of ['25', '100', '0', '75']) {
          await enter(id, value);
          cases++;
        }
      }
    }
  }
  await page.evaluate(() => {
    window.opacityTest.pasUiSchaalToe(100);
    window.opacityTest.core.state.preferences.ribbonSingleRow = false;
  });
  await page.setViewportSize({ width: 1800, height: 1100 });
  await waitForLayout();

  for (const id of ['fmt-opacity', 'fmt-fill-opacity']) {
    await enter(id, '100');
    await page.keyboard.press('ArrowUp');
    assert.equal(await textField(id).inputValue(), '100', 'upper bound');
    await page.keyboard.press('ArrowDown');
    assert.equal(await textField(id).inputValue(), '99', 'keyboard step');
    await checkReadable(id);
    await enter(id, '0');
    await page.keyboard.press('ArrowDown');
    assert.equal(await textField(id).inputValue(), '0', 'lower bound');
    await page.locator('.numeric-field-controls button').first().click();
    assert.equal(await textField(id).inputValue(), '1', 'shared step button');
    await page.locator(`#${id}`).focus();
    await page.keyboard.press('End');
    assert.equal(await textField(id).inputValue(), '100', 'slider still reaches 100');
  }

  // Issue #1579 on Windows: text that arrives through the input method (word
  // suggestions, IME) is committed without the key path of the browser, and
  // then nothing puts back a caret that a handler removed. Each digit used to
  // clear the document selection, so the field kept focus but lost its caret.
  const cdp = await page.context().newCDPSession(page);
  const caret = () => page.evaluate(() => ({
    type: getSelection().type, start: document.activeElement?.selectionStart,
  }));
  await page.evaluate(() => {
    const { core, props } = window.opacityTest;
    const doc = core.getActiveDocument();
    doc.selectedAnnotations = [doc.annotations[0]];
    props.showProperties(doc.annotations[0]);
  });
  const committed = [
    ['#fmt-line-width', '25', 'lineWidth', 25],
    ['#fmt-opacity + input', '100', 'opacity', 1],
    ['#fmt-fill-opacity + input', '35', 'fillOpacity', 0.35],
  ];
  for (const compose of [false, true]) {
    for (const [selector, value, property, expected] of committed) {
      const input = page.locator(selector);
      assert.equal(await input.getAttribute('autocomplete'), 'off', `${selector}: no browser history list`);
      await input.dblclick({ position: { x: 3, y: 8 } });
      await page.keyboard.press('ControlOrMeta+A');
      for (let i = 0; i < value.length; i++) {
        if (compose) await cdp.send('Input.imeSetComposition', { text: value[i], selectionStart: 1, selectionEnd: 1 });
        await cdp.send('Input.insertText', { text: value[i] });
        await waitForLayout();
        assert.deepEqual(await caret(), { type: 'Caret', start: i + 1 }, `${selector}: caret after digit ${i + 1}`);
      }
      assert.equal(await input.inputValue(), value);
      assert.equal(await page.evaluate((p) => window.opacityTest.core.getActiveDocument().annotations[0][p], property), expected);
    }
  }
  await enter('fmt-fill-opacity', '100');
  await enter('fmt-opacity', '100');

  // Existing property undo coalescing remains in charge; wait past its window.
  await page.waitForTimeout(600);
  await enter('fmt-opacity', '25');
  await page.keyboard.press('Tab');
  await page.evaluate(() => window.opacityTest.undo.undo());
  assert.equal(await textField('fmt-opacity').inputValue(), '100', 'undo restores opacity');
  await page.evaluate(() => window.opacityTest.undo.redo());
  assert.equal(await textField('fmt-opacity').inputValue(), '25', 'redo restores opacity');
  await page.evaluate(() => {
    const doc = window.opacityTest.core.getActiveDocument();
    doc.selectedAnnotations = [...doc.annotations];
    window.opacityTest.props.showMultiSelectionProperties();
  });
  await enter('fmt-opacity', '50');
  assert.deepEqual(await page.evaluate(() => window.opacityTest.core.getActiveDocument().annotations.map(a => a.opacity)), [0.5, 0.5]);
  await enter('fmt-fill-opacity', '25');
  assert.deepEqual(await page.evaluate(() => window.opacityTest.core.getActiveDocument().annotations.map(a => a.fillOpacity)), [0.25, 0.25]);
  assert.deepEqual(errors, [], 'no uncaught browser errors');
  if (process.env.OPDS_OPACITY_SCREENSHOT) await page.screenshot({ path: process.env.OPDS_OPACITY_SCREENSHOT });
  console.log(`PASS ${flyoutCases} overflow and ${cases} inline typing/readability cases, normal/single-row ribbon at 100/125/150%, sliders, step buttons, limits, undo/redo and multi-selection`);
} finally {
  await browser?.close();
  await server.close();
  await rm(cache, { recursive: true, force: true });
}
