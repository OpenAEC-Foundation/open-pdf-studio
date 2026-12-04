// Round 31 in the real app:
//  - the status bar has 100%, fit page and fit width (#1311);
//  - with "the wheel zooms" on, Ctrl+wheel scrolls; a pinch (Ctrl without the
//    key held) still zooms; "automatic" zooms on a drawing (#1313, #1337, #1338);
//  - a text box and a callout take a cloud border (#1342);
//  - a file opened read-only shows a bar, not a window (#1346).
//   node scripts/test-round31-browser.mjs
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument } from 'pdf-lib';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-round31-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18441, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1300, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });

  // A text document (A4 portrait, three pages) and a drawing (A1 landscape).
  const maak = async (w, h, n) => {
    const pdf = await PDFDocument.create();
    for (let i = 0; i < n; i++) pdf.addPage([w, h]).drawText(`Page ${i + 1}`, { x: 40, y: h - 60, size: 24 });
    return Array.from(await pdf.save());
  };
  await page.evaluate(async ([tekst, tekening]) => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const a = createTab('/tekst.pdf');
    await loadPDF('/tekst.pdf', a.index, new Uint8Array(tekst));
    const b = createTab('/tekening.pdf');
    await loadPDF('/tekening.pdf', b.index, new Uint8Array(tekening));
  }, [await maak(595, 842, 3), await maak(2384, 1684, 1)]);
  await page.waitForTimeout(800);

  const doc = () => page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const d = getActiveDocument();
    const c = document.getElementById('pdf-container');
    return { name: d.fileName, scale: d.scale, top: c.scrollTop, page: d.currentPage, vpZoom: window.__pdfViewport?.zoom ?? null, oy: window.__pdfViewport?.offsetY ?? null };
  });
  const naarTab = (naam) => page.evaluate(async (naam) => {
    const { state } = await import('/js/core/state.ts');
    const { switchToTab } = await import('/js/ui/chrome/tabs.js');
    switchToTab(state.documents.findIndex((d) => d.fileName === naam));
  }, naam);
  const voorkeur = (v) => page.evaluate(async (v) => Object.assign((await import('/js/core/state.ts')).state.preferences, v), v);

  // ── Status bar: 100%, fit page, fit width ──
  await naarTab('tekst.pdf');
  await page.waitForTimeout(500);
  for (const id of ['#status-zoom-actual', '#status-zoom-fit-page', '#status-zoom-fit-width']) {
    assert.equal(await page.locator(id).count(), 1, `${id} is in the status bar`);
  }
  await page.click('#status-zoom-fit-page');
  await page.waitForTimeout(500);
  const passend = (await doc()).scale;
  await page.click('#status-zoom-fit-width');
  await page.waitForTimeout(500);
  const breedte = (await doc()).scale;
  assert.ok(breedte > passend * 1.1, `fit width zooms further than fit page on a portrait page (${passend} -> ${breedte})`);
  await page.click('#status-zoom-actual');
  await page.waitForTimeout(500);
  const werkelijk = (await doc()).scale;
  assert.ok(Math.abs(werkelijk - breedte) > 0.01, `100% sets its own scale (${werkelijk})`);

  // ── The wheel ──
  const wiel = async ({ ctrl = false, toets = false, deltaY = -120 } = {}) => {
    await page.evaluate(async ({ ctrl, toets, deltaY }) => {
      const target = document.getElementById('pdf-container');
      const r = target.getBoundingClientRect();
      if (toets) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true }));
      target.dispatchEvent(new WheelEvent('wheel', {
        clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, deltaY, deltaMode: 0,
        ctrlKey: ctrl, bubbles: true, cancelable: true,
      }));
      if (toets) window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control', ctrlKey: false }));
    }, { ctrl, toets, deltaY });
    await page.waitForTimeout(450);
  };
  const zoomde = (a, b) => Math.abs(a.scale - b.scale) > 1e-6 || (a.vpZoom != null && Math.abs(a.vpZoom - b.vpZoom) > 1e-6);

  await page.click('#status-zoom-fit-width');
  await page.waitForTimeout(400);
  // "Zoom" on: the plain wheel zooms, Ctrl+wheel (key held) does not zoom.
  await voorkeur({ wheelZoomWithoutCtrl: true, wheelAutoZoom: false });
  let voor = await doc();
  await wiel({ ctrl: true, toets: true, deltaY: 120 });
  let na = await doc();
  assert.equal(zoomde(voor, na), false, `with the wheel zooming, Ctrl+wheel does not zoom (#1338): ${JSON.stringify([voor, na])}`);
  voor = na;
  await wiel({ ctrl: false, deltaY: -120 });
  na = await doc();
  assert.equal(zoomde(voor, na), true, 'the plain wheel zooms');
  // A pinch: Ctrl in the event, the key not held.
  voor = na;
  await wiel({ ctrl: true, toets: false, deltaY: 120 });
  na = await doc();
  assert.equal(zoomde(voor, na), true, 'a touchpad pinch still zooms');

  // "Scroll" (the default): the plain wheel does not zoom, Ctrl+wheel does.
  await voorkeur({ wheelZoomWithoutCtrl: false, wheelAutoZoom: false });
  voor = await doc();
  await wiel({ ctrl: false, deltaY: 120 });
  na = await doc();
  assert.equal(zoomde(voor, na), false, 'by default the plain wheel does not zoom');
  voor = na;
  await wiel({ ctrl: true, toets: true, deltaY: -120 });
  na = await doc();
  assert.equal(zoomde(voor, na), true, 'by default Ctrl+wheel zooms');

  // "Automatic": the text document does not zoom on the plain wheel, the drawing does.
  await voorkeur({ wheelZoomWithoutCtrl: false, wheelAutoZoom: true });
  voor = await doc();
  await wiel({ ctrl: false, deltaY: 120 });
  na = await doc();
  assert.equal(zoomde(voor, na), false, 'automatic: a text document scrolls');
  await naarTab('tekening.pdf');
  await page.waitForTimeout(600);
  voor = await doc();
  assert.equal(voor.name, 'tekening.pdf');
  await wiel({ ctrl: false, deltaY: -120 });
  na = await doc();
  assert.equal(zoomde(voor, na), true, 'automatic: a drawing zooms');

  // ── Previous and next view (#1326) ──
  await voorkeur({ wheelZoomWithoutCtrl: false, wheelAutoZoom: false });
  await naarTab('tekst.pdf');
  await page.evaluate(async () => (await import('/js/pdf/renderer.js')).setViewMode('single'));
  await page.waitForTimeout(500);
  await page.evaluate(async () => { const r = await import('/js/pdf/renderer.js'); await r.goToPage(1); await r.fitPage(); });
  await page.waitForTimeout(1200);
  const plan = await doc();
  // The detail: page 3, zoomed in.
  await page.evaluate(async () => { const r = await import('/js/pdf/renderer.js'); await r.goToPage(3); });
  await page.waitForTimeout(400);
  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    await (await import('/js/pdf/renderer.js')).setZoom(getActiveDocument().scale * 2.5);
  });
  await page.waitForTimeout(1200);
  const detail = await doc();
  // The zoom of the view: the viewport when it shows the page, else the scale.
  const zoomVan = (d) => (d.vpZoom != null && d.vpZoom !== plan.vpZoom ? d.vpZoom : d.scale);
  assert.equal(detail.page, 3);
  assert.ok(detail.scale > plan.scale * 1.3 || detail.vpZoom > plan.vpZoom * 1.3, `zoomed in on the detail (${JSON.stringify([plan, detail])})`);
  assert.equal(await page.locator('#previous-view').isDisabled(), false, 'previous view is available');
  if (process.env.DBG) console.log('DBG', JSON.stringify(await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const g = (await import('/js/pdf/weergave-geschiedenis.js')).weergaveLijstVan(getActiveDocument());
    return { index: g.index, w: g.weergaven.map((v) => [v.modus, v.pagina, Math.round(v.zoom * 1000) / 1000, Math.round(v.x), Math.round(v.y)]) };
  })));
  // Wait until the active document shows this page (restoring a view is async).
  const wachtOpPagina = (n) => page.waitForFunction(async (n) => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    return getActiveDocument()?.currentPage === n;
  }, n, { timeout: 15000 }).then(() => page.waitForTimeout(400));
  await page.click('#previous-view');
  await wachtOpPagina(1);
  const terugNaar = await doc();
  assert.equal(terugNaar.page, 1, 'back on the plan page');
  assert.ok(Math.abs(terugNaar.scale - plan.scale) < 1e-3 && Math.abs((terugNaar.vpZoom ?? 0) - (plan.vpZoom ?? 0)) < 1e-3,
    `at the zoom of the plan (${JSON.stringify([plan, terugNaar])})`);
  assert.equal(await page.locator('#next-view').isDisabled(), false, 'next view is available');
  await page.keyboard.press('Alt+ArrowRight');
  await wachtOpPagina(3);
  const weer = await doc();
  assert.equal(weer.page, 3, 'Alt+Right goes forward to the detail');
  assert.ok(Math.abs(weer.scale - detail.scale) < 1e-3 && Math.abs((weer.vpZoom ?? 0) - (detail.vpZoom ?? 0)) < 1e-3,
    `at the zoom of the detail (${JSON.stringify([detail, weer])})`);
  await page.keyboard.press('Alt+ArrowLeft');
  await wachtOpPagina(1);
  assert.equal((await doc()).page, 1, 'Alt+Left goes back again');

  // ── A spline is a curved polyline (#1321) ──
  await page.evaluate(async () => { const r = await import('/js/pdf/renderer.js'); await r.goToPage(1); await r.fitPage(); });
  await page.waitForTimeout(600);
  await page.evaluate(async () => (await import('/js/tools/manager.js')).setTool('spline'));
  const vak = await page.evaluate(() => { const b = document.getElementById('annotation-canvas').getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; });
  const punten = [[0.25, 0.3], [0.45, 0.2], [0.6, 0.35], [0.75, 0.25]].map(([fx, fy]) => ({ x: vak.x + vak.w * fx, y: vak.y + vak.h * fy }));
  for (const p of punten.slice(0, -1)) { await page.mouse.click(p.x, p.y); await page.waitForTimeout(120); }
  const laatste = punten[punten.length - 1];
  await page.mouse.click(laatste.x, laatste.y);
  await page.mouse.dblclick(laatste.x, laatste.y);
  await page.waitForTimeout(500);
  const spline = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const a = getActiveDocument().annotations.at(-1);
    return a ? { type: a.type, punten: a.points?.length, krommen: a.curves?.filter(Boolean).length, cp: a.controlPoints } : null;
  });
  assert.ok(spline, 'the spline is there');
  assert.equal(spline.type, 'polyline', 'a spline is a polyline');
  assert.ok(spline.punten >= 4, `with the clicked points as nodes (${spline.punten})`);
  assert.equal(spline.krommen, spline.punten - 1, 'and a curve on every segment');
  assert.equal(spline.cp, undefined);
  await page.evaluate(async () => (await import('/js/tools/manager.js')).setTool('select'));

  // ── Corner handles keep the ratio, as a preference (#1323) ──
  const hoek = await page.evaluate(async () => {
    const { state } = await import('/js/core/state.ts');
    const { applyResize } = await import('/js/annotations/transforms.js');
    const vak = () => ({ id: 'h', type: 'box', page: 1, x: 100, y: 100, width: 200, height: 100 });
    const sleep = (shift, ctrl) => { const a = vak(); applyResize(a, 'br', 60, 10, vak(), shift, ctrl); return a; };
    state.preferences.cornerHandlesKeepRatio = false;
    const uit = sleep(false, false);
    state.preferences.cornerHandlesKeepRatio = true;
    const aan = sleep(false, false);
    const shift = sleep(true, false);
    const ctrl = sleep(false, true);
    const zijde = (() => { const a = vak(); applyResize(a, 'r', 60, 0, vak(), false, false); return a; })();
    state.preferences.cornerHandlesKeepRatio = false;
    const r = (a) => ({ x: a.x, y: a.y, w: a.width, h: a.height });
    return { uit: r(uit), aan: r(aan), shift: r(shift), ctrl: r(ctrl), zijde: r(zijde) };
  });
  assert.deepEqual(hoek.uit, { x: 100, y: 100, w: 260, h: 110 }, 'off (default): the corner stretches freely, as before');
  assert.ok(Math.abs(hoek.aan.w / hoek.aan.h - 2) < 1e-9, `on: the ratio stays 2:1 (${JSON.stringify(hoek.aan)})`);
  assert.deepEqual(hoek.shift, { x: 100, y: 100, w: 260, h: 110 }, 'on, with Shift: free');
  assert.ok(Math.abs(hoek.ctrl.x + hoek.ctrl.w / 2 - 200) < 1e-9 && Math.abs(hoek.ctrl.y + hoek.ctrl.h / 2 - 150) < 1e-9,
    `on, with Ctrl: from the centre (${JSON.stringify(hoek.ctrl)})`);
  assert.deepEqual(hoek.zijde, { x: 100, y: 100, w: 260, h: 100 }, 'side handles stretch as before');

  // ── A cloud border on a text box and a callout (#1342) ──
  await naarTab('tekst.pdf');
  await page.waitForTimeout(300);
  const tekstwolk = (id) => page.evaluate(async (id) => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const a = getActiveDocument().annotations.find((x) => x.id === id);
    return a ? { effect: a.borderEffect || null, boog: a.cloudArcSize ?? null, w: a.width, h: a.height } : null;
  }, id);
  const kies = (id, type) => page.evaluate(async ({ id, type }) => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { showProperties } = await import('/js/ui/panels/properties-panel.js');
    const { redrawAnnotations } = await import('/js/annotations/rendering.js');
    const doc = getActiveDocument();
    doc.annotations.push(createAnnotation({
      id, type, page: 1, x: 100, y: 200, width: 180, height: 60, text: 'Check', fontSize: 12,
      strokeColor: '#ff0000', color: '#ff0000', textColor: '#000000', lineWidth: 1,
      ...(type === 'callout' ? { arrowX: 60, arrowY: 330, kneeX: 80, kneeY: 280, armOriginX: 100, armOriginY: 230 } : {}),
    }));
    const ann = doc.annotations.find((x) => x.id === id);
    doc.selectedAnnotation = ann;
    doc.selectedAnnotations = [ann];
    showProperties(ann);
    redrawAnnotations();
  }, { id, type });
  for (const [id, type] of [['wolk-tekstvak', 'textbox'], ['wolk-callout', 'callout']]) {
    await kies(id, type);
    await page.waitForSelector('#prop-border-effect');
    await page.selectOption('#prop-border-effect', 'cloudy');
    await page.waitForSelector('#prop-cloud-arc');
    await page.waitForTimeout(200);
    assert.equal(await page.inputValue('#prop-cloud-arc'), '15', `${type}: the arc size of a rectangular cloud is shown`);
    await page.fill('#prop-cloud-arc', '24');
    await page.locator('#prop-cloud-arc').blur();
    await page.waitForTimeout(200);
    let w = await tekstwolk(id);
    assert.deepEqual(w, { effect: 'cloudy', boog: 24, w: 180, h: 60 }, `${type}: cloud border on, the box unchanged`);
    await page.selectOption('#prop-border-effect', 'none');
    await page.waitForTimeout(200);
    w = await tekstwolk(id);
    assert.equal(w.effect, null, `${type}: and off again`);
  }

  // ── Opened read-only: a bar above the document, no window (#1346) ──
  const balk = await page.evaluate(async () => {
    const { state, getActiveDocument } = await import('/js/core/state.ts');
    state.preferences.showReadOnlyNotice = true;
    const d = getActiveDocument();
    d.bestandAlleenLezen = { reden: 'kenmerk' };
    for (let i = 0; i < 30 && !document.querySelector('.alleen-lezen-bar'); i++) await new Promise((r) => setTimeout(r, 50));
    const tekst = document.querySelector('.alleen-lezen-bar')?.textContent || '';
    const venster = !!document.querySelector('.message-dialog, [data-dialog="message"]');
    document.querySelector('.alleen-lezen-bar .pdfa-bar-close')?.click();
    await new Promise((r) => setTimeout(r, 100));
    const naKruisje = !!document.querySelector('.alleen-lezen-bar');
    d._alleenLezenBalkVerborgen = false;
    state.preferences.showReadOnlyNotice = false;
    await new Promise((r) => setTimeout(r, 100));
    const naVoorkeur = !!document.querySelector('.alleen-lezen-bar');
    state.preferences.showReadOnlyNotice = true;
    d.bestandAlleenLezen = null;
    return { tekst, venster, naKruisje, naVoorkeur };
  });
  assert.match(balk.tekst, /tekst\.pdf/, `the bar names the file (${balk.tekst})`);
  assert.match(balk.tekst, /Save As|Opslaan als/, 'and the way out');
  assert.equal(balk.venster, false, 'no message window');
  assert.equal(balk.naKruisje, false, 'the cross hides the bar for this tab');
  assert.equal(balk.naVoorkeur, false, 'switched off in the preferences: no bar');

  // ── Another open document in the split, from the View ribbon (#1316) ──
  await naarTab('tekst.pdf');
  await page.click('[data-tab="view"]');
  await page.waitForSelector('#split-view-btn');
  const splits = await page.evaluate(async () => {
    const { state, getActiveDocument } = await import('/js/core/state.ts');
    const knoppen = [...document.querySelectorAll('.split-menu-document')];
    const namen = knoppen.map((k) => k.textContent.trim());
    knoppen.find((k) => /tekening\.pdf/.test(k.textContent))?.click();
    const { hefSplitsingOp, splitStaatVan } = await import('/js/pdf/split-view/split-view.js');
    for (let i = 0; i < 60 && !splitStaatVan(getActiveDocument())?.documentIds; i++) await new Promise((r) => setTimeout(r, 100));
    const paar = splitStaatVan(getActiveDocument())?.documentIds || null;
    await hefSplitsingOp();
    return { namen, paar: paar ? paar.length : 0, open: state.documents.length };
  });
  assert.ok(splits.namen.some((n) => /tekening\.pdf/.test(n)), `the split menu lists the other open document (${splits.namen})`);
  assert.ok(!splits.namen.some((n) => /tekst\.pdf/.test(n)), 'and not the active one');
  assert.equal(splits.paar, 2, 'choosing it opens the two documents side by side');

  // ── A text highlight takes the highlight colour of the preferences (#1348) ──
  const kleur = await page.evaluate(async () => {
    const { state } = await import('/js/core/state.ts');
    const { markeerKleur } = await import('/js/text/tekst-markeren.js');
    const oud = state.preferences.highlightColor;
    state.preferences.highlightColor = '#00ff00';
    const k = markeerKleur(state.preferences);
    state.preferences.highlightColor = oud;
    return k;
  });
  assert.equal(kleur, '#00ff00');

  // The preference is a choice of three.
  const keuzes = await page.evaluate(async () => {
    const { openDialog } = await import('/js/solid/stores/dialogStore.js');
    openDialog('preferences');
    for (let i = 0; i < 50 && !document.querySelector('.preferences-dialog'); i++) await new Promise((r) => setTimeout(r, 100));
    const tab = [...document.querySelectorAll('.preferences-dialog [role="tab"], .preferences-dialog .pref-tab, .preferences-dialog button')]
      .find((b) => /gedrag|behaviou?r/i.test(b.textContent || ''));
    tab?.click();
    for (let i = 0; i < 30 && !document.getElementById('pref-wheel-mode'); i++) await new Promise((r) => setTimeout(r, 100));
    const sel = document.getElementById('pref-wheel-mode');
    return sel ? [...sel.options].map((o) => o.value) : null;
  });
  assert.deepEqual(keuzes, ['scroll', 'zoom', 'auto'], 'the wheel preference offers scroll, zoom and automatic');

  assert.deepEqual(errors, [], 'no uncaught browser errors');
  console.log('PASS: status bar 100%/fit page/fit width; Ctrl turns the wheel round, a pinch zooms, automatic zooms on a drawing and scrolls a text document; previous and next view; a spline is a curved polyline; corner handles keep the ratio with the preference on; a cloud border on a text box and a callout; the read-only bar; another open document in the split from the ribbon');
} finally {
  await browser?.close();
  await server.close();
  await rm(cache, { recursive: true, force: true });
}
