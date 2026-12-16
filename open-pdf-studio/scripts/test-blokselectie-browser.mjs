// Blokselectie en Kopieer als tabel in de echte app (#1448).
//   node scripts/test-blokselectie-browser.mjs
// Met het selectiegereedschap en Ctrl+Alt ingedrukt trekt een sleep een
// rechthoek; de tekst waarvan het midden erin ligt is geselecteerd. Ctrl+C en
// "Kopieer als tabel" in het rechtsklikmenu zetten die tekst op het klembord;
// de schrijfactie wordt onderschept, zodat tekst/plain én tekst/html te lezen zijn.
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-blok-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18507, strictPort: false, hmr: false } });

const KOLOMMEN = [
  { kop: 'Description', x: 50, uitlijning: 'links' },
  { kop: 'Qty', x: 330, uitlijning: 'rechts' },
  { kop: 'Price', x: 430, uitlijning: 'rechts' },
  { kop: 'Total', x: 520, uitlijning: 'rechts' },
];
const RIJEN = [
  ['Concrete slab C30/37', '12', '1.234,50', '14.814,00'],
  ['Rebar B500B', '1500', '', '3.000,00'],
  ['Formwork for walls,|including stripping', '40', '25,00', '1.000,00'],
  ['Insulation 100 mm', '007', '-12,50', '=1+1'],
];

// Een pagina in weergavecoordinaten (u naar rechts, v naar beneden). Op een
// /Rotate 90-blad staat de inhoud gedraaid in het bestand en rechtop op het scherm.
async function bouwBestand() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const MAAT = 11;
  const zet = (p, rot, tekst, u, v) => {
    if (!rot) p.drawText(tekst, { x: u, y: 792 - v - MAAT * 0.8, size: MAAT, font });
    else p.drawText(tekst, { x: v + MAAT * 0.8, y: u, size: MAAT, font, rotate: degrees(90) });
  };
  const breed = (t) => font.widthOfTextAtSize(t, MAAT);
  const tabel = (p, rot, lijnen) => {
    const top = 100;
    KOLOMMEN.forEach((k) => zet(p, rot, k.kop, k.uitlijning === 'rechts' ? k.x + 30 - breed(k.kop) : k.x, top));
    let v = top + 22;
    for (const rij of RIJEN) {
      const regels = rij[0].split('|');
      rij.forEach((cel, i) => {
        if (!cel) return;
        const k = KOLOMMEN[i];
        const delen = i === 0 ? regels : [cel];
        // de gewone cellen staan op de eerste regel van de rij
        delen.forEach((deel, r) => zet(p, rot, deel, k.uitlijning === 'rechts' ? k.x + 30 - breed(deel) : k.x, v + r * 13));
      });
      v += (regels.length > 1 ? 13 : 0) + 26;
    }
    if (lijnen && !rot) {
      const lijn = (x1, y1, x2, y2) => p.drawLine({ start: { x: x1, y: 792 - y1 }, end: { x: x2, y: 792 - y2 }, thickness: 0.6 });
      for (let y = top - 6; y <= v - 8; y += 26) lijn(40, y, 575, y);
      for (const x of [40, 320, 420, 510, 575]) lijn(x, top - 6, x, v - 8 - ((v - 8 - top + 6) % 26));
    }
  };
  // 1: twee kolommen lopende tekst
  const p1 = doc.addPage([612, 792]);
  for (let i = 0; i < 8; i++) {
    zet(p1, false, `Left column line ${i + 1} of the text`, 50, 100 + i * 16);
    zet(p1, false, `Right column line ${i + 1} of the text`, 330, 100 + i * 16);
  }
  // 2: tabel met lijnen, 3: zonder lijnen, 4: zonder lijnen op een /Rotate 90-blad
  const p2 = doc.addPage([612, 792]); tabel(p2, false, true);
  const p3 = doc.addPage([612, 792]); tabel(p3, false, false);
  const p4 = doc.addPage([612, 792]); p4.setRotation(degrees(90)); tabel(p4, true, false);
  doc.addPage([612, 792]); // 5: een pagina zonder tekst (zoals een scan)
  return Array.from(await doc.save());
}

let browser;
const fouten = [];
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1300, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  page.on('pageerror', (e) => fouten.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });
  const bytes = await bouwBestand();
  await page.evaluate(async (bytes) => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { index } = createTab('/blok.pdf');
    await loadPDF('/blok.pdf', index, new Uint8Array(bytes));
  }, bytes);
  await page.waitForTimeout(1500);

  // ── hulpmiddelen in de pagina ──
  await page.evaluate(() => {
    // Onderschep de schrijfactie van het klembord: tekst/plain en tekst/html worden bewaard.
    window.__klem = null;
    const echt = navigator.clipboard.write.bind(navigator.clipboard);
    navigator.clipboard.write = async (items) => {
      const uit = {};
      for (const item of items) for (const type of item.types) uit[type] = await (await item.getType(type)).text();
      window.__klem = uit;
      return echt(items).catch(() => {});
    };
    // Ctrl+C: wat het copy-event meegeeft.
    window.__kopie = null;
    document.addEventListener('copy', (e) => {
      window.__kopie = { plain: e.clipboardData.getData('text/plain'), html: e.clipboardData.getData('text/html'), voorkomen: e.defaultPrevented };
    });
  });
  const rust = (ms = 150) => page.waitForTimeout(ms);
  const stand = (fn, arg) => page.evaluate(fn, arg);

  async function open(modus, paginaNr, zoom) {
    await page.evaluate(async ({ modus, paginaNr, zoom }) => {
      const r = await import('/js/pdf/renderer.js');
      const { setTool } = await import('/js/tools/manager.js');
      await r.setViewMode(modus);
      if (zoom) await r.setZoom(zoom);
      await r.goToPage(paginaNr);
      setTool('select');
      document.activeElement?.blur();
    }, { modus, paginaNr, zoom });
    await page.waitForTimeout(1200);
  }

  // Het vak (schermpixels) om alle spans van laag `paginaNr` die aan `kies` voldoen.
  async function vakOm(paginaNr, kies) {
    return page.evaluate(({ paginaNr, kies }) => {
      const test = new Function('t', 'r', `return (${kies})(t, r)`);
      const lagen = [...document.querySelectorAll('.textLayer')].filter((l) => String(l.dataset.page || '1') === String(paginaNr));
      let vak = null;
      for (const l of lagen) {
        for (const s of l.querySelectorAll('span')) {
          if (s.querySelector('span') || !s.textContent.trim()) continue;
          const r = s.getBoundingClientRect();
          if (!r.width || !r.height || !test(s.textContent.trim(), r.toJSON())) continue;
          vak = vak ? { l: Math.min(vak.l, r.left), t: Math.min(vak.t, r.top), r: Math.max(vak.r, r.right), b: Math.max(vak.b, r.bottom) }
            : { l: r.left, t: r.top, r: r.right, b: r.bottom };
        }
      }
      return vak;
    }, { paginaNr, kies });
  }

  async function sleep(van, naar, { toets = true, rechtsOnder = false } = {}) {
    if (toets) { await page.keyboard.down('Control'); await page.keyboard.down('Alt'); }
    const [a, b] = rechtsOnder ? [naar, van] : [van, naar];
    // Twee bewegingen: de doorval naar de tekstlaag (select-doorval.js) volgt de eerste.
    await page.mouse.move(a.x - 3, a.y - 3); await rust(80);
    await page.mouse.move(a.x, a.y); await rust(80);
    await page.mouse.down(); await rust(80);
    for (let i = 1; i <= 6; i++) { await page.mouse.move(a.x + (b.x - a.x) * i / 6, a.y + (b.y - a.y) * i / 6); await rust(40); }
    await page.mouse.up(); await rust();
    if (toets) { await page.keyboard.up('Alt'); await page.keyboard.up('Control'); }
    await rust(200);
  }
  const blokTekst = () => stand(async () => (await import('/js/core/state.ts')).state.textSelection.selectedText);
  const heeftBlok = () => stand(async () => (await import('/js/text/blok-selectie-dom.js')).heeftBlokSelectie());
  const gemarkeerd = () => stand(() => (CSS.highlights.get('opds-blok') ? [...CSS.highlights.get('opds-blok')].map((r) => r.toString()) : []));

  async function menuKopieerAlsTabel(punt) {
    await page.evaluate(() => { window.__klem = null; });
    await page.mouse.move(punt.x - 4, punt.y); await rust(100);
    await page.mouse.move(punt.x, punt.y); await rust(100);
    await page.mouse.click(punt.x, punt.y, { button: 'right' }); await rust(300);
    await page.locator('.context-menu-item', { hasText: /^(Copy as Table|Kopieer als tabel)$/ }).first().click({ timeout: 5000 });
    await rust(400);
    return page.evaluate(() => window.__klem);
  }
  const tabelUitHtml = (html) => [...html.matchAll(/<tr>(.*?)<\/tr>/g)].map((m) => [...m[1].matchAll(/<td>(.*?)<\/td>/g)].map((c) => c[1]));
  const VERWACHT = [
    ['Description', 'Qty', 'Price', 'Total'],
    ['Concrete slab C30/37', '12', '1.234,50', '14.814,00'],
    ['Rebar B500B', '1500', '', '3.000,00'],
    ['Formwork for walls, including stripping', '40', '25,00', '1.000,00'],
    ['Insulation 100 mm', '007', '-12,50', "&#39;=1+1"],
  ];
  const VERWACHT_TSV = VERWACHT.map((r) => r.map((c) => c.replace('&#39;', "'")).join('\t')).join('\n');

  async function tabelProef(naam, modus, paginaNr, zoom) {
    await open(modus, paginaNr, zoom);
    const vak = await vakOm(paginaNr, '(t) => true');
    assert.ok(vak, `${naam}: tekst gevonden`);
    // De rechthoek om de hele tabel: onder de eerste regel boven de tabel begint hij niet, daarom alleen de tabelspans.
    const kop = await vakOm(paginaNr, "(t) => t === 'Description'");
    const laatste = await vakOm(paginaNr, "(t) => t === '=1+1'");
    assert.ok(kop && laatste, `${naam}: kop en laatste cel`);
    const pad = 8;
    const van = { x: kop.l - pad, y: kop.t - pad };
    const naar = { x: Math.max(laatste.r, kop.r) + pad, y: laatste.b + pad };
    // De gereedschapsbalk links ligt over de pagina: dan begint de sleep rechtsonder.
    const onderBalk = await stand(({ x, y }) => document.elementsFromPoint(x, y).some((q) => q.closest?.('#tp-docked, .tp-docked')), van);
    await sleep(van, naar, { rechtsOnder: onderBalk });
    assert.equal(await heeftBlok(), true, `${naam}: blokselectie staat`);
    const gekleurd = await gemarkeerd();
    assert.ok(gekleurd.length >= 10, `${naam}: de selectie is zichtbaar (${gekleurd.length} stukken)`);
    const tekst = await blokTekst();
    assert.match(tekst, /Concrete slab C30\/37/, `${naam}: tekst in selectie`);
    // een punt midden in de selectie voor het menu
    const mid = { x: (van.x + naar.x) / 2, y: (van.y + naar.y) / 2 };
    const klem = await menuKopieerAlsTabel(mid);
    assert.ok(klem, `${naam}: het klembord is geschreven`);
    assert.deepEqual(Object.keys(klem).sort(), ['text/html', 'text/plain'], `${naam}: beide formaten in een schrijfactie`);
    assert.equal(klem['text/plain'], VERWACHT_TSV, `${naam}: tab-gescheiden tekst`);
    assert.deepEqual(tabelUitHtml(klem['text/html']), VERWACHT, `${naam}: HTML-tabel`);
    return { tekst, klem };
  }

  // ── 2. een gewone sleep blijft de tekstselectie van de browser ──
  {
    await open('single', 1);
    const links = await vakOm(1, "(t, r) => t.startsWith('Left column line 1')");
    await sleep({ x: links.l + 2, y: links.t + 3 }, { x: links.r - 2, y: links.t + 4 }, { toets: false });
    assert.equal(await heeftBlok(), false, 'zonder toets geen blokselectie');
    const nat = await stand(() => getSelection().toString());
    assert.ok(nat.includes('Left column'), `gewone selectie: ${nat}`);
  }

  // ── 1. twee kolommen: alleen de linker ──
  await open('single', 1);
  {
    const links = await vakOm(1, "(t, r) => t.startsWith('Left')");
    const rechts = await vakOm(1, "(t) => t.startsWith('Right')");
    assert.ok(links && rechts);
    const naar = { x: (links.r + rechts.l) / 2, y: links.b + 6 };
    await sleep({ x: links.l - 10, y: links.t - 6 }, naar);
    const t = await blokTekst();
    const verwacht = Array.from({ length: 8 }, (_, i) => `Left column line ${i + 1} of the text`).join('\n');
    assert.equal(t, verwacht, 'twee kolommen: alleen de linker kolom, per regel');
    assert.ok(!/Right/.test(t));
    // Ctrl+C: dezelfde tekst
    await page.evaluate(() => { window.__kopie = null; });
    await page.keyboard.press('Control+c'); await rust(300);
    const kopie = await page.evaluate(() => window.__kopie);
    assert.equal(kopie?.plain, verwacht, 'Ctrl+C geeft de blokselectie');
    assert.equal(kopie?.voorkomen, true);
    // het echte klembord
    const echt = await page.evaluate(() => navigator.clipboard.readText().catch(() => null));
    if (echt !== null) assert.equal(echt, verwacht, 'het systeemklembord heeft de tekst');
    console.log('twee kolommen ok; echt klembord gelezen:', echt !== null);
    // van rechtsonder naar linksboven slepen geeft hetzelfde
    await sleep({ x: links.l - 10, y: links.t - 6 }, naar, { rechtsOnder: true });
    assert.equal(await blokTekst(), verwacht, 'twee kolommen: sleep in de andere richting');
    // Escape heft op
    await page.keyboard.press('Escape'); await rust();
    assert.equal(await heeftBlok(), false);
    assert.deepEqual(await gemarkeerd(), []);
    // Alleen de tweede en derde regel van de rechterkolom, beginnend op de tekst zelf
    const r2 = await vakOm(1, "(t) => t.startsWith('Right column line 2') || t.startsWith('Right column line 3')");
    await sleep({ x: r2.l + 30, y: r2.t - 2 }, { x: r2.r - 30, y: r2.b + 2 });
    const t2 = await blokTekst();
    assert.ok(/line 2/.test(t2) && /line 3/.test(t2), `deel van de regels: ${t2}`);
    assert.ok(!/Right column line 1/.test(t2) && !/line 4/.test(t2));
    assert.ok(!/^Right column line 2/.test(t2) || t2.length < 'Right column line 2 of the text\nRight column line 3 of the text'.length, 'het midden telt: de uiteinden vallen af');
  }

  // ── 3. de tabel: met lijnen, zonder lijnen, gedraaid blad ──
  await tabelProef('tabel met lijnen', 'single', 2);
  await tabelProef('tabel zonder lijnen', 'single', 3);
  await tabelProef('/Rotate 90-blad', 'single', 4);
  // ── 4. ingezoomd ──
  await tabelProef('ingezoomd', 'single', 3, 2.2);
  await tabelProef('uitgezoomd', 'single', 3, 0.8);
  // ── 5. doorlopende weergave ──
  await tabelProef('doorlopend', 'continuous', 3, 0.9);
  await tabelProef('doorlopend, gedraaid blad', 'continuous', 4, 0.9);

  // ── 6. Kopieer als tabel bij een gewone selectie ──
  await open('single', 3, 1);
  {
    const kop = await vakOm(3, "(t) => t === 'Description'");
    const laatste = await vakOm(3, "(t) => t === '=1+1'");
    await page.evaluate(({ a, b }) => {
      const laag = document.querySelector('.textLayer');
      const spans = [...laag.querySelectorAll('span')].filter((s) => !s.querySelector('span') && s.textContent.trim());
      const eerste = spans.find((s) => s.textContent.trim() === 'Description');
      const laatste = spans.find((s) => s.textContent.trim() === '=1+1');
      const r = document.createRange();
      r.setStartBefore(eerste); r.setEndAfter(laatste);
      getSelection().removeAllRanges(); getSelection().addRange(r);
    }, { a: kop, b: laatste });
    await rust(600);
    const rebar = await vakOm(3, "(t) => t === 'Rebar B500B'");
    const punt = { x: (rebar.l + rebar.r) / 2, y: (rebar.t + rebar.b) / 2 };
    const klem = await menuKopieerAlsTabel(punt);
    assert.ok(klem, 'gewone selectie: klembord geschreven');
    assert.equal(klem['text/plain'], VERWACHT_TSV, 'gewone selectie: tab-gescheiden tekst');
  }

  // ── 7. de schakelaar zonder toets ──
  await open('single', 1, 1);
  {
    await page.evaluate(async () => { (await import('/js/core/state.ts')).state.blokSelectieAan = true; });
    const knop = await page.evaluate(() => document.getElementById('tool-block-select')?.className || null);
    assert.ok(knop !== null, 'de knop Blokselectie staat in het lint');
    const links = await vakOm(1, "(t) => t.startsWith('Left')");
    const rechts = await vakOm(1, "(t) => t.startsWith('Right')");
    await sleep({ x: links.l - 10, y: links.t - 6 }, { x: (links.r + rechts.l) / 2, y: links.b + 6 }, { toets: false });
    const t = await blokTekst();
    assert.ok(t.startsWith('Left column line 1') && !/Right/.test(t), 'schakelaar: blok zonder toets');
    await page.evaluate(async () => { (await import('/js/core/state.ts')).state.blokSelectieAan = false; });
  }
  // ── 8. na een blokselectie werkt de gewone tekstselectie weer ──
  await open('single', 1, 1);
  {
    await page.evaluate(() => { getSelection().removeAllRanges(); });
    const links = await vakOm(1, "(t) => t.startsWith('Left column line 1')");
    await sleep({ x: links.l + 2, y: links.t + 3 }, { x: links.r - 2, y: links.t + 4 }, { toets: false });
    assert.equal(await heeftBlok(), false, 'na het blok: weer een gewone sleep');
    assert.ok((await stand(() => getSelection().toString())).includes('Left column'), 'na het blok: gewone selectie');
  }
  // ── 9. een pagina zonder tekst: er valt niets te selecteren, zoals bij de gewone selectie ──
  await open('single', 5, 1);
  {
    await sleep({ x: 400, y: 250 }, { x: 600, y: 450 });
    assert.equal(await heeftBlok(), false, 'pagina zonder tekst: geen blokselectie');
    assert.equal(await blokTekst(), '');
    assert.deepEqual(await gemarkeerd(), []);
  }
  assert.deepEqual(fouten, [], 'geen paginafouten');
  console.log('alles ok');

} finally {
  await browser?.close();
  await server.close();
}
console.log('fouten:', fouten);
