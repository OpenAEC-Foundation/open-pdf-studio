// Round 47, text and shapes, in the real app:
//  - Edit Text formats the selected words, not the whole block (#1621);
//  - right-to-left lines open in reading order and are written back readable,
//    or are refused with the reason (#1607);
//  - arcs and splines have shape handles (#1622);
//  - a radio group without /V shows its saved appearance (#1584);
//  - Shift while drawing a box or ellipse gives a square / circle (#1604);
//  - the measurement scale is shown as a ratio (#1583).
//   node scripts/test-round47-text-browser.mjs [screenshot folder]
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { visueleStukken, voorFontkit } from '../js/text/rtl-tekst.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const beelden = process.argv[2] ? path.resolve(process.argv[2]) : null;
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-round47t-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18487, strictPort: false, hmr: false } });
const RTL_FONT = ['C:/Windows/Fonts/arial.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'].find(existsSync);
let browser;

// Text and font names per span, read back by PyMuPDF when it is installed.
async function pymupdf(bytes) {
  const bestand = path.join(cache, 'out.pdf');
  await writeFile(bestand, Buffer.from(bytes));
  const code = 'import fitz,sys,json\nd=fitz.open(sys.argv[1])\nprint(json.dumps([[s["text"],s["font"],round(s["size"],1)] for b in d[0].get_text("dict")["blocks"] for l in b.get("lines",[]) for s in l["spans"]]))';
  for (const python of ['python', 'python3']) {
    try {
      return JSON.parse(execFileSync(python, ['-I', '-X', 'utf8', '-c', code, bestand], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
    } catch { /* next */ }
  }
  console.log('note: PyMuPDF not available, independent read skipped');
  return null;
}

try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1300, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });
  const beeld = async (naam) => { if (beelden) await page.screenshot({ path: path.join(beelden, naam) }); };

  const open = async (naam, bytes) => {
    await page.evaluate(async ({ naam, bytes }) => {
      const { createTab } = await import('/js/ui/chrome/tabs.js');
      const { loadPDF } = await import('/js/pdf/loader.js');
      const { index } = createTab(naam);
      await loadPDF(naam, index, new Uint8Array(bytes));
    }, { naam, bytes: Array.from(bytes) });
    await page.waitForTimeout(1000);
  };
  const gereedschap = (naam) => page.evaluate(async (naam) => (await import('/js/tools/manager.js')).setTool(naam), naam);
  const opslaan = async () => Uint8Array.from(await page.evaluate(async () => {
    const { bouwMomentopname } = await import('/js/pdf/saver.js');
    const { getActiveDocument } = await import('/js/core/state.ts');
    return Array.from(await bouwMomentopname(getActiveDocument()));
  }));
  const spans = () => page.evaluate(() => [...document.querySelectorAll('.textLayer span[data-pdf-transform]')]
    .map((s) => ({ t: s.textContent, bold: s.dataset.pdfBold === 'true' })).filter((s) => s.t.trim()));
  const editor = () => page.evaluate(() => document.querySelector('.pdf-text-editor')?.innerText ?? null);
  const klikTekst = async (deel) => {
    await gereedschap('editText');
    await page.waitForTimeout(500);
    await page.evaluate((deel) => [...document.querySelectorAll('.textLayer span[data-pdf-transform]')]
      .find((s) => s.textContent.includes(deel)).dispatchEvent(new MouseEvent('click', { bubbles: true })), deel);
    await page.waitForTimeout(600);
  };
  const selecteerWoord = (woord) => page.evaluate((woord) => {
    const ed = document.querySelector('.pdf-text-editor');
    const loop = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT);
    for (let n = loop.nextNode(); n; n = loop.nextNode()) {
      const i = n.data.indexOf(woord);
      if (i < 0) continue;
      const r = document.createRange();
      r.setStart(n, i);
      r.setEnd(n, i + woord.length);
      ed.focus();
      getSelection().removeAllRanges();
      getSelection().addRange(r);
      return true;
    }
    return false;
  }, woord);
  const vetKnop = () => page.click('#prop-text-format-section .text-style-btn >> nth=0');
  const bevestig = async () => {
    await page.evaluate(() => document.querySelector('.pdf-text-editor').focus());
    await page.keyboard.press('Control+Enter');
    await page.waitForTimeout(900);
  };

  // ── #1621: one word bold ──
  const tekst = await PDFDocument.create();
  const helv = await tekst.embedFont(StandardFonts.Helvetica);
  const p = tekst.addPage([595, 842]);
  p.drawText('Only one word of this line', { x: 60, y: 720, size: 16, font: helv });
  p.drawText('and the second line stays', { x: 60, y: 701, size: 16, font: helv });
  await open('/r47-bold.pdf', await tekst.save());
  await klikTekst('Only one');
  assert.match(await editor(), /Only one word[\s\S]*second line/, 'the block of two lines opens');
  assert.ok(await selecteerWoord('word'));
  await page.waitForTimeout(100);
  await vetKnop();
  await page.waitForTimeout(400);
  const html = await page.evaluate(() => document.querySelector('.pdf-text-editor').innerHTML);
  assert.match(html, /<b>word<\/b>/, 'the selected word is bold in the editor');
  assert.equal((html.match(/<b>/g) || []).length, 1, 'nothing else is');
  assert.equal(await page.evaluate(() => getSelection().toString()), 'word', 'the selection survives');
  await beeld('r47-tekst-1.png');
  await bevestig();
  const vet = await opslaan();
  const gelezen = await pymupdf(vet);
  if (gelezen) {
    const bold = gelezen.filter(([, font]) => /Bold/i.test(font)).map(([t]) => t.trim());
    assert.deepEqual(bold, ['word'], `PyMuPDF: only the word is bold (${JSON.stringify(gelezen)})`);
    assert.ok(gelezen.some(([t]) => t.includes('second line')), 'the second line is there');
  }
  await open('/r47-bold-terug.pdf', vet);
  await klikTekst('Only one');
  const terugHtml = await page.evaluate(() => document.querySelector('.pdf-text-editor').innerHTML);
  assert.match(terugHtml, /<b>\s*word\s*<\/b>/, `reopened with the word bold (${terugHtml})`);
  // Without a selection the button formats the whole block.
  await page.evaluate(() => {
    const ed = document.querySelector('.pdf-text-editor');
    ed.focus();
    getSelection().collapse(ed.firstElementChild, 0);
  });
  await page.waitForTimeout(100);
  await vetKnop();
  await page.waitForTimeout(400);
  const alles = await page.evaluate(async () => {
    const { parseEditorDom } = await import('/js/text/editor-dom-parse.js');
    return parseEditorDom(document.querySelector('.pdf-text-editor')).flat().every((r) => r.bold);
  });
  assert.equal(alles, true, 'no selection: the whole block');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);

  // ── #1607: right-to-left ──
  if (!RTL_FONT) {
    console.log('note: no system font with Arabic and Hebrew; right-to-left part skipped');
  } else {
    const rtlPdf = await PDFDocument.create();
    rtlPdf.registerFontkit(fontkit);
    const font = await rtlPdf.embedFont(await readFile(RTL_FONT), { subset: true });
    const rp = rtlPdf.addPage([595, 842]);
    const zinnen = ['مرحبا بكم في المكتب', 'الطابق 12 مبنى ABC', 'שלום עולם 2026'];
    zinnen.forEach((zin, i) => {
      // Glyphs in visual order, as PDF writers store them.
      const stukken = visueleStukken([{ text: zin }], 'rtl').map(voorFontkit);
      let x = 450 - stukken.reduce((som, s) => som + font.widthOfTextAtSize(s, 20), 0);
      for (const s of stukken) {
        rp.drawText(s, { x, y: 724 - i * 60, size: 20, font });
        x += font.widthOfTextAtSize(s, 20);
      }
    });
    await open('/r47-rtl.pdf', await rtlPdf.save());
    // Without a font that can write it (web version) the page is left alone.
    await page.evaluate(async () => (await import('/js/text/rtl-font.js')).zetRtlFontBron(async () => null));
    await klikTekst('12');
    assert.equal(await editor(), null, 'no editor without a usable font');
    assert.match(await page.evaluate(() => document.body.innerText), /right-to-left|rechts-naar-links/, 'the reason is shown');
    await page.getByRole('button', { name: 'OK', exact: true }).click();
    // A blur shortly after a click elsewhere commits the editor: leave a gap.
    await page.waitForTimeout(2000);
    const letters = Array.from(await readFile(RTL_FONT));
    await page.evaluate(async (a) => {
      const m = await import('/js/text/rtl-font.js');
      const b = new Uint8Array(a);
      m.zetRtlFontBron(async () => ({ sleutel: 'test', subset: true, laad: async () => b }));
    }, letters);
    await klikTekst('12');
    assert.equal(await editor(), zinnen[1], 'mixed line in reading order');
    assert.equal(await page.evaluate(() => document.querySelector('.pdf-text-editor > div').getAttribute('dir')), 'rtl');
    await page.keyboard.press('End');
    await page.keyboard.type(' جديد 7');
    await page.waitForTimeout(300);
    await beeld('r47-tekst-2.png');
    await bevestig();
    const rtlUit = await opslaan();
    await open('/r47-rtl-terug.pdf', rtlUit);
    await klikTekst('12');
    assert.equal(await editor(), `${zinnen[1]} جديد 7`, 'saved and reopened in reading order');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const onafhankelijk = await pymupdf(rtlUit);
    if (onafhankelijk) {
      const alleTekst = onafhankelijk.map(([t]) => t).join(' ');
      assert.ok(alleTekst.includes('جديد'), `PyMuPDF reads the new word (${alleTekst})`);
      assert.equal(alleTekst.split('الطابق').length - 1, 1, 'the old text is gone, not covered');
    }
  }

  // ── #1622: shape handles of arc, spline and curved arrow ──
  const leeg = await PDFDocument.create();
  leeg.addPage([595, 842]);
  await open('/r47-boog.pdf', await leeg.save());
  const scherm = (x, y) => page.evaluate(async ({ x, y }) => (await import('/js/pdf/weergave-ruimte.js')).paginaNaarClient(1, x, y), { x, y });
  const klik = async (x, y) => {
    const s = await scherm(x, y);
    await page.mouse.move(s.x, s.y, { steps: 3 });
    await page.waitForTimeout(150);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(150);
  };
  const sleep = async (van, naar) => {
    const a = await scherm(van.x, van.y);
    const b = await scherm(naar.x, naar.y);
    await page.mouse.move(a.x, a.y, { steps: 3 });
    await page.waitForTimeout(150);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(300);
  };
  // Escape (used above) makes the next click start a selection frame.
  await page.evaluate(async () => { (await import('/js/core/state.ts')).state.armedMarquee = false; });
  await gereedschap('arc');
  await klik(120, 300);
  await klik(200, 230);
  await klik(280, 300);
  await gereedschap('select');
  const boog = () => page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { boogPunten } = await import('/js/annotations/boog-grepen.js');
    const { getAnnotationHandles } = await import('/js/annotations/handles.js');
    const d = getActiveDocument();
    const a = d.annotations.find((x) => x.type === 'arc');
    return { punten: boogPunten(a), radius: a.radius, grepen: getAnnotationHandles(a, d.scale).length, gekozen: d.selectedAnnotations.includes(a) };
  });
  for (const zoom of [0.6, 1, 2]) {
    await page.evaluate(async (zoom) => {
      const { getActiveDocument } = await import('/js/core/state.ts');
      getActiveDocument().selectedAnnotations = [];
      getActiveDocument().selectedAnnotation = null;
      (await import('/js/pdf/renderer.js')).setZoom(zoom);
    }, zoom);
    await page.waitForTimeout(900);
    const voor = await boog();
    await klik(voor.punten[1].x, voor.punten[1].y);
    const na = await boog();
    assert.ok(na.gekozen && na.grepen === 3, `zoom ${zoom}: a click selects the arc with 3 handles (${JSON.stringify(na)})`);
    const top = na.punten[1];
    await sleep(top, { x: top.x, y: top.y + 20 });
    const anders = await boog();
    assert.ok(Math.abs(anders.punten[1].y - (top.y + 20)) < 4, `zoom ${zoom}: the middle handle reshapes the arc (${JSON.stringify(anders)})`);
    assert.ok(Math.hypot(anders.punten[0].x - na.punten[0].x, anders.punten[0].y - na.punten[0].y) < 1, 'the start stays');
    await sleep(anders.punten[1], { x: top.x, y: top.y });
    if (zoom === 1) await beeld('r47-tekst-3.png');
  }
  const andere = await page.evaluate(async () => {
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { getAnnotationHandles } = await import('/js/annotations/handles.js');
    const { applyResize } = await import('/js/annotations/transforms.js');
    const punten = [{ x: 10, y: 10 }, { x: 60, y: 60 }, { x: 120, y: 10 }];
    const uit = {};
    for (const [naam, props] of [['spline', { type: 'spline', controlPoints: punten }], ['splineArrow', { type: 'splineArrow', points: punten }]]) {
      const a = createAnnotation({ page: 1, ...props });
      const grepen = getAnnotationHandles(a, 1).filter((g) => String(g.type).startsWith('polyline_node'));
      applyResize(a, 'polyline_node_1', 5, 7, structuredClone(a));
      uit[naam] = { grepen: grepen.length, punt: (a.controlPoints || a.points)[1] };
    }
    return uit;
  });
  for (const naam of ['spline', 'splineArrow']) {
    assert.equal(andere[naam].grepen, 3, `${naam}: a handle per point`);
    assert.deepEqual([andere[naam].punt.x, andere[naam].punt.y], [65, 67], `${naam}: dragging moves that point`);
  }

  // Saved and reopened it is still an arc with its handles.
  await open('/r47-boog-terug.pdf', await opslaan());
  const terugBoog = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { getAnnotationHandles } = await import('/js/annotations/handles.js');
    return getActiveDocument().annotations.map((a) => [a.type, getAnnotationHandles(a, 1).filter((g) => String(g.type).startsWith('polyline_node')).length]);
  });
  assert.deepEqual(terugBoog, [['arc', 3]], 'reopened arc');

  // ── #1604: Shift gives a square ──
  await page.evaluate(async () => (await import('/js/pdf/renderer.js')).setZoom(1));
  await page.waitForTimeout(900);
  for (const [tool, shift] of [['box', false], ['box', true], ['ellipse', true], ['cloud', true]]) {
    await gereedschap(tool);
    if (shift) await page.keyboard.down('Shift');
    await sleep({ x: 320, y: 400 }, { x: 440, y: 450 });
    if (shift) await page.keyboard.up('Shift');
    await page.keyboard.press('Escape');
    const laatste = await page.evaluate(async () => {
      const a = (await import('/js/core/state.ts')).getActiveDocument().annotations.at(-1);
      return { type: a.type, b: Math.round(a.width), h: Math.round(a.height) };
    });
    if (shift) assert.ok(Math.abs(laatste.b - laatste.h) <= 1 && laatste.b > 100, `${tool} with Shift is square (${JSON.stringify(laatste)})`);
    else assert.ok(laatste.b - laatste.h > 50, `${tool} without Shift is free (${JSON.stringify(laatste)})`);
  }

  // ── #1583: the scale as a ratio ──
  await gereedschap('select');
  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { showProperties } = await import('/js/ui/panels/properties-panel.js');
    const d = getActiveDocument();
    const a = createAnnotation({ type: 'measureDistance', page: 1, startX: 60, startY: 600, endX: 300, endY: 600, measureUnit: 'mm', measureText: '1', measureValue: 1 });
    d.annotations.push(a);
    d.selectedAnnotation = a;
    d.selectedAnnotations = [a];
    showProperties(a);
  });
  const schaal = page.locator('#prop-measurement-section input[placeholder*="1:500"]');
  await schaal.fill('2:100');
  await schaal.press('Enter');
  await page.waitForTimeout(300);
  assert.equal(await schaal.inputValue(), '1:50', 'reduced ratio in the field');
  const bewaard = await page.evaluate(async () => (await import('/js/core/state.ts')).getActiveDocument().selectedAnnotation.measureScale);
  assert.ok(Math.abs(bewaard - 50 * 25.4 / 72) < 1e-9, 'stored as units per point, as before');

  // ── #1584: radio group without /V ──
  const form = await PDFDocument.create();
  const fp = form.addPage([300, 200]);
  const radio = form.getForm().createRadioGroup('employment');
  radio.addOptionToPage('Hourly', fp, { x: 30, y: 100, width: 15, height: 15 });
  radio.addOptionToPage('Salary', fp, { x: 80, y: 100, width: 15, height: 15 });
  radio.select('Hourly');
  radio.acroField.dict.delete(PDFName.of('V'));
  await open('/r47-radio.pdf', await form.save({ useObjectStreams: false, updateFieldAppearances: false }));
  await page.waitForSelector('.formLayer input[type="radio"]', { timeout: 30000 });
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.formLayer input[type="radio"]')].map((i) => i.checked)), [true, false], 'the saved appearance is selected');
  assert.equal(await page.evaluate(async () => !!(await import('/js/core/state.ts')).getActiveDocument().modified), false, 'loading does not modify the document');

  assert.deepEqual(errors, [], 'no page errors');
  console.log('OK: round 47 text and shapes');
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(cache, { recursive: true, force: true }).catch(() => {});
}
