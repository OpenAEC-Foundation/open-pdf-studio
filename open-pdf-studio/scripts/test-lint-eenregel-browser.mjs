// Lint van één regel (#1477), Bewerken op het tabblad Opmaak (#1386) en het
// lettertype van een stempel (#1472) en gelijke werkbalkpictogrammen (#1540) in de echte app.
//   node scripts/test-lint-eenregel-browser.mjs [map-voor-schermafbeeldingen]
// Met de map: schermafbeeldingen van het lint van één regel per tabblad.
// Met LINT_BASIS=<bestand.json> (gemeten vóór de wijziging met
// scripts/test-lint-meetbasis.mjs): het gewone lint is vergeleken met die meting.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtemp, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { openPdf, kies, zetTab, meetDozen, LINT_TABS, CONTEXT_TABS, SOORTEN } from './lint-meting-hulp.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const schermMap = process.argv[2] || null;
if (schermMap) await mkdir(schermMap, { recursive: true });
const basisBestand = process.env.LINT_BASIS || null;
const cache = await mkdtemp(path.join(tmpdir(), 'opds-lint-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18508, strictPort: false, hmr: false } });
let browser;
const fouten = [];
const zetEenRegel = (page, aan) => page.evaluate(async (aan) => {
  const { state } = await import('/js/core/state.ts');
  state.preferences.ribbonSingleRow = aan;
}, aan);
// LINT_DEEL=2 (of 1, 3, 4, 23): alleen die delen draaien.
const aan = (n) => !process.env.LINT_DEEL || process.env.LINT_DEEL.includes(n);
const wacht = (page, ms = 500) => page.waitForTimeout(ms);

async function nieuwePagina(breedte) {
  const page = await browser.newPage({ viewport: { width: breedte, height: 800 } });
  page.on('pageerror', (e) => fouten.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });
  await openPdf(page);
  await page.waitForTimeout(1500);
  return page;
}

// Zelfde meting, zelfde sleutels: een boom van dozen vergelijken.
function vergelijk(voor, na, naam, { negeer = () => false } = {}) {
  let gemeten = 0;
  for (const sleutel of Object.keys(voor)) {
    if (negeer(sleutel)) continue;
    gemeten++;
    assert.deepEqual(na[sleutel], voor[sleutel], `${naam}: ${sleutel} is verschoven (voor ${JSON.stringify(voor[sleutel])}, na ${JSON.stringify(na[sleutel])})`);
  }
  return gemeten;
}

// De eigenschappen van het lint van één regel, op het open tabblad.
async function eenRegelControle(page) {
  return page.evaluate(() => {
    const zichtbaar = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    const houder = document.querySelector('.ribbon-container');
    const inhoud = houder.querySelector(':scope > .ribbon-content');
    const uit = { klasse: houder.classList.contains('ribbon-eenregel'), inhoudHoogte: inhoud ? inhoud.getBoundingClientRect().height : null,
      totaalHoogte: houder.getBoundingClientRect().height, slecht: [], zonderTooltip: [], horizontaalScrollen: false, knoppen: 0, pictogrammen: 0, overflowKnop: !!houder.querySelector('.ribbon-overflow-btn') };
    const breedte = houder.getBoundingClientRect().right;
    for (const el of houder.querySelectorAll('.ribbon-overflow-flyout *')) void el;
    // Geen schuifbalk: niets met overflow-x scroll/auto in het lint dat ook echt scrolt.
    for (const el of houder.querySelectorAll('*')) {
      const s = getComputedStyle(el);
      if ((s.overflowX === 'scroll' || s.overflowX === 'auto') && el.scrollWidth > el.clientWidth + 1) uit.horizontaalScrollen = true;
    }
    for (const g of houder.querySelectorAll('.ribbon-group-label')) if (zichtbaar(g)) uit.slecht.push('groepsnaam zichtbaar: ' + g.textContent);
    for (const b of houder.querySelectorAll(':scope > .ribbon-content .ribbon-btn')) {
      if (!zichtbaar(b)) continue;
      uit.knoppen++;
      const r = b.getBoundingClientRect();
      if (Math.round(r.width) !== 24 || Math.round(r.height) !== 24) uit.slecht.push(`knop ${b.id || b.title} is ${r.width}x${r.height}`);
      if (!b.title && !b.getAttribute('aria-label')) uit.zonderTooltip.push(b.id || b.className);
      const ic = b.querySelector('.ribbon-btn-icon');
      if (ic && zichtbaar(ic)) { uit.pictogrammen++; const ir = ic.getBoundingClientRect(); if (Math.round(ir.width) !== 18 || Math.round(ir.height) !== 18) uit.slecht.push(`pictogram van ${b.id} is ${ir.width}x${ir.height}`); }
      if (r.right > breedte + 1) uit.slecht.push(`knop ${b.id} valt buiten het lint`);
    }
    for (const c of houder.querySelectorAll(':scope > .ribbon-content select, :scope > .ribbon-content input:not([type=hidden]), :scope > .ribbon-content .ribbon-row-btn')) {
      if (!zichtbaar(c) || getComputedStyle(c).opacity === '0') continue;
      if (!c.title && !c.getAttribute('aria-label') && !c.placeholder && !(c.id && document.querySelector(`label[for="${c.id}"]`)) && !c.closest('label') && !c.closest('[title]') && !c.closest('.ribbon-font-size-row, .ribbon-input-row')) uit.zonderTooltip.push(`${c.tagName.toLowerCase()}#${c.id}.${c.className} in ${c.parentElement?.className}/${c.closest('.ribbon-content')?.id}`);
      if (c.getBoundingClientRect().right > breedte + 1) uit.slecht.push(`besturing ${c.id} valt buiten het lint`);
    }
    return uit;
  });
}

try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const verslag = {};

  // #1540: de compacte actiepictogrammen volgen de werkbalk bovenin,
  // ook na interfaceschaling. Keuzepijltjes zijn geen actiepictogrammen.
  if (aan('4')) {
    const page = await nieuwePagina(1280);
    await zetEenRegel(page, true);
    for (const schaal of [100, 125, 150, 200]) {
      await page.evaluate(async schaal => (await import('/js/core/ui-scale.js')).pasUiSchaalToe(schaal), schaal);
      for (const tab of ['organize', 'home', 'drawing']) {
        await zetTab(page, tab);
        const maten = await page.evaluate(() => {
          const maat = el => { const r = el.getBoundingClientRect(); return { width: r.width, height: r.height }; };
          const boven = document.querySelector('.quick-access-btn:not(.quick-save-arrow) svg');
          const pictogrammen = [...document.querySelectorAll('.ribbon-container > .ribbon-content .ribbon-btn-icon svg, .ribbon-container > .ribbon-content .ribbon-row-btn svg:not(.dropdown-arrow)')]
            .filter(el => el.getClientRects().length && el.getBoundingClientRect().width > 0);
          return { boven: maat(boven), knoppen: pictogrammen.map(el => {
            const knop = el.closest('button'); const r = el.getBoundingClientRect(), b = knop.getBoundingClientRect();
            return { id: knop.id || knop.title, maat: maat(el), past: r.left >= b.left && r.right <= b.right && r.top >= b.top && r.bottom <= b.bottom };
          }) };
        });
        assert.deepEqual(maten.boven, { width: 18 * schaal / 100, height: 18 * schaal / 100 });
        assert.ok(maten.knoppen.length > 0, `${tab}: zichtbare pictogrammen`);
        for (const knop of maten.knoppen) {
          assert.deepEqual(knop.maat, maten.boven, `${tab}/${knop.id} bij ${schaal}%: gelijke pictogramgrootte`);
          assert.ok(knop.past, `${tab}/${knop.id} bij ${schaal}%: pictogram past in zijn knop`);
        }
        if (schermMap && tab === 'organize' && schaal === 125) await page.screenshot({ path: path.join(schermMap, 'toolbar-icons-125.png'), clip: { x: 0, y: 0, width: 900, height: 160 } });
      }
    }
    await page.close();
    verslag.pictogramSchalen = [100, 125, 150, 200];
  }

  // ── Deel 1a: het gewone lint is niet veranderd (dozen van elk tabblad) ──
  const basis = basisBestand ? JSON.parse(fs.readFileSync(basisBestand, 'utf8')) : null;
  let vergeleken = 0;
  for (const breedte of aan('1') ? [1280, 1000] : []) {
    const page = await nieuwePagina(breedte);
    const nu = {};
    for (const tab of LINT_TABS) { await zetTab(page, tab); nu[`${breedte}|${tab}`] = await meetDozen(page); }
    // De nieuwe Bewerken-groep op Opmaak (deel 2) hoort niet bij de vergelijking van deel 1.
    await page.addStyleTag({ content: '#tab-format .ribbon-group:has(#dr-align) { display: none !important; }' });
    for (const soort of Object.keys(SOORTEN)) {
      await kies(page, soort);
      for (const tab of CONTEXT_TABS) { await zetTab(page, tab); nu[`${breedte}|${soort}|${tab}`] = await meetDozen(page, { zonderBewerken: true }); }
    }
    // Aan- en weer uitzetten laat geen sporen na.
    await zetTab(page, 'home');
    await kies(page, null);
    const voorAanUit = await meetDozen(page);
    await zetEenRegel(page, true); await wacht(page);
    const metEenRegel = await meetDozen(page);
    assert.notDeepEqual(metEenRegel, voorAanUit, 'het lint van één regel ziet er anders uit');
    await zetEenRegel(page, false); await wacht(page, 800);
    const naAanUit = await meetDozen(page);
    vergeleken += vergelijk(voorAanUit, naAanUit, `${breedte}: na aan en uit`);
    if (basis) {
      for (const sleutel of Object.keys(nu)) vergeleken += vergelijk(basis[sleutel], nu[sleutel], sleutel);
    }
    await page.close();
  }
  verslag.vergeleken = vergeleken;

  // ── Deel 1b: elk tabblad in de stand van één regel, op 1280 en 1000, donker en licht ──
  const controles = [];
  for (const [breedte, thema] of aan('1') ? [[1280, 'dark'], [1000, 'dark'], [1280, 'light'], [1000, 'light']] : []) {
    const page = await nieuwePagina(breedte);
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), thema);
    await zetEenRegel(page, true); await wacht(page, 700);
    const nm = (x) => path.join(schermMap || '.', `eenregel-${breedte}-${thema}-${x}.png`);
    const klem = { x: 0, y: 0, width: breedte, height: 96 };
    const teller = { stappen: 0 };
    const stap = async (naam, tab) => {
      await zetTab(page, tab);
      await wacht(page, 400);
      const c = await eenRegelControle(page);
      controles.push({ breedte, thema, naam, ...c });
      assert.ok(c.klasse, `${naam}: klasse ribbon-eenregel`);
      assert.ok(c.inhoudHoogte >= 28 && c.inhoudHoogte <= 32, `${naam}: inhoud ${c.inhoudHoogte}px hoog (rond 30)`);
      assert.ok(c.totaalHoogte <= 62, `${naam}: lint ${c.totaalHoogte}px hoog`);
      assert.equal(c.horizontaalScrollen, false, `${naam}: geen horizontale schuifbalk`);
      assert.deepEqual(c.slecht, [], `${naam}: ${c.slecht.join('; ')}`);
      if (schermMap) await page.screenshot({ path: nm(naam), clip: klem });
      teller.stappen++;
    };
    for (const tab of LINT_TABS) await stap(tab, tab);
    for (const soort of ['box', 'maat', 'text']) {
      await kies(page, soort);
      for (const tab of CONTEXT_TABS) await stap(`${soort}-${tab}`, tab);
    }
    // Wat niet past staat achter »; een klik opent de rest, zonder schuifbalk.
    await kies(page, null);
    await zetTab(page, 'drawing'); await wacht(page, 500);
    const overflow = page.locator('.ribbon-overflow-btn');
    if (breedte === 1000) {
      assert.ok(await overflow.count(), 'op 1000 px past Tekenen niet: een »-knop');
      assert.equal((await overflow.first().innerText()).trim(), '', 'de »-knop toont geen tekst, het teken komt uit het stijlblad');
      await overflow.first().click(); await wacht(page, 400);
      const flyout = await page.evaluate(() => {
        const f = document.querySelector('.ribbon-overflow-flyout');
        const r = f?.getBoundingClientRect();
        return f ? { knoppen: f.querySelectorAll('.ribbon-btn').length, binnen: r.left >= 0 && r.right <= window.innerWidth, teken: getComputedStyle(document.querySelector('.ribbon-overflow-btn'), '::before').content } : null;
      });
      assert.ok(flyout && flyout.knoppen > 3 && flyout.binnen, `de rest opent in een paneel (${JSON.stringify(flyout)})`);
      assert.match(flyout.teken, /»/, 'het teken »');
      if (schermMap) await page.screenshot({ path: nm('drawing-overflow'), clip: { x: 0, y: 0, width: breedte, height: 190 } });
      await page.keyboard.press('Escape');
    }
    await page.close();
  }
  verslag.controles = controles.length;
  verslag.zonderTooltip = [...new Set(controles.flatMap((c) => c.zonderTooltip))];
  if (aan('1')) assert.deepEqual(verslag.zonderTooltip, [], `besturingen zonder tooltip: ${verslag.zonderTooltip.join(', ')}`);

  // ── Deel 1c: kiezen via het contextmenu en via Voorkeuren; blijft na een herstart ──
  if (aan('1')) {
    const page = await nieuwePagina(1280);
    const stand = () => page.evaluate(async () => { const { state } = await import('/js/core/state.ts'); return { ingeklapt: state.preferences.ribbonCollapsed, eenregel: state.preferences.ribbonSingleRow, klasse: document.querySelector('.ribbon-container').classList.contains('ribbon-eenregel') }; });
    assert.deepEqual(await stand(), { ingeklapt: false, eenregel: false, klasse: false }, 'standaard: normaal lint');
    await page.click('.ribbon-tab[data-tab="view"]', { button: 'right' });
    await wacht(page, 200);
    const items = await page.$$eval('.ribbon-stand-menu [data-stand]', (els) => els.map((e) => [e.dataset.stand, e.getAttribute('aria-checked'), e.textContent.trim()]));
    assert.deepEqual(items.map((i) => i[0]), ['normaal', 'eenregel', 'ingeklapt']);
    assert.equal(items[0][1], 'true');
    await page.click('.ribbon-stand-menu [data-stand="eenregel"]');
    await wacht(page, 600);
    assert.deepEqual(await stand(), { ingeklapt: false, eenregel: true, klasse: true });
    // Rechts-klik in de inhoud (op een knop) opent hetzelfde menu; Esc sluit het.
    await page.click('#tab-home .ribbon-btn >> nth=0', { button: 'right' });
    assert.ok(await page.locator('.ribbon-stand-menu').count(), 'menu ook in de inhoud');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.ribbon-stand-menu').count(), 0, 'Esc sluit het menu');
    // Herstart: de voorkeur is bewaard.
    await page.reload({ timeout: 120000 });
    await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });
    await wacht(page, 1500);
    assert.deepEqual(await stand(), { ingeklapt: false, eenregel: true, klasse: true }, 'na herladen nog steeds één regel');
    // Het pijltje klapt in; uitklappen geeft één regel terug, niet het gewone lint.
    await page.click('#ribbon-collapse-toggle'); await wacht(page, 300);
    assert.equal((await stand()).ingeklapt, true);
    assert.equal(await page.locator(':scope .ribbon-container > .ribbon-content').count(), 0, 'ingeklapt: alleen de tabstrook');
    await page.click('#ribbon-collapse-toggle'); await wacht(page, 400);
    assert.deepEqual(await stand(), { ingeklapt: false, eenregel: true, klasse: true });
    // Voorkeuren: de keuzelijst staat erin en schrijft naar de twee voorkeuren.
    await page.evaluate(async () => { const { openDialog } = await import('/js/solid/stores/dialogStore.js'); openDialog('preferences', { tab: 'behavior' }); });
    await page.waitForSelector('#pref-ribbon-stand', { timeout: 20000 });
    assert.equal(await page.inputValue('#pref-ribbon-stand'), 'eenregel');
    await page.selectOption('#pref-ribbon-stand', 'normaal');
    await page.click('.pref-btn-primary');
    await wacht(page, 800);
    assert.deepEqual(await stand(), { ingeklapt: false, eenregel: false, klasse: false }, 'Voorkeuren zet het lint weer normaal');
    await page.close();
  }

  // ── Deel 2: Bewerken op het tabblad Opmaak ──
  if (aan('2')) {
    const page = await nieuwePagina(1600);
    const dr = await page.evaluate(async () => {
      const { getActiveDocument } = await import('/js/core/state.ts');
      const { createAnnotation } = await import('/js/annotations/factory.js');
      const { updateContextualTabs } = await import('/js/annotations/rendering/ui-state.js');
      const doc = getActiveDocument();
      const a = createAnnotation({ id: 'bw-a', type: 'box', page: 1, x: 80, y: 80, width: 100, height: 50, strokeColor: '#ff0000', color: '#ff0000', lineWidth: 2 });
      const b = createAnnotation({ id: 'bw-b', type: 'box', page: 1, x: 260, y: 200, width: 100, height: 50, strokeColor: '#0000ff', color: '#0000ff', lineWidth: 2 });
      doc.annotations.push(a, b);
      doc.selectedAnnotation = a; doc.selectedAnnotations = [a, b];
      updateContextualTabs();
      return true;
    });
    assert.ok(dr);
    await zetTab(page, 'drawing');
    const drawing = await page.$$eval('#dr-trim, #dr-extend, #dr-offset, #dr-enlarge, #dr-align, #dr-explode', (els) => els.map((e) => [e.id, e.disabled, e.className, e.title]));
    await zetTab(page, 'format');
    const format = await page.$$eval('#dr-trim, #dr-extend, #dr-offset, #dr-enlarge, #dr-align, #dr-explode', (els) => els.map((e) => [e.id, e.disabled, e.className, e.title]));
    assert.equal(format.length, 6, `de zes knoppen staan op Opmaak (${JSON.stringify(format.map((f) => f[0]))})`);
    assert.deepEqual(format, drawing, 'dezelfde knoppen, zelfde titel, klasse en uitgeschakeld-stand als op Tekenen');
    const groepen = await page.$$eval('#tab-format .ribbon-group:has(#dr-align) .ribbon-group-label', (els) => els.map((e) => e.textContent));
    assert.equal(groepen.length, 1);
    assert.ok(groepen[0].length > 0, 'de groep heeft een naam');
    // Uitlijnen: beide vakken links op de meest linkse x.
    await page.click('#dr-align'); await wacht(page, 300);
    const xs = await page.evaluate(async () => { const { getActiveDocument } = await import('/js/core/state.ts'); return getActiveDocument().annotations.filter((a) => a.id.startsWith('bw-')).map((a) => a.x); });
    assert.equal(xs[0], xs[1], `Uitlijnen vanaf Opmaak werkt op de selectie (${xs})`);
    assert.equal(xs[0], 80);
    assert.equal(await page.evaluate(async () => (await import('/js/core/state.ts')).getActiveDocument().selectedAnnotations.length), 2, 'de selectie blijft staan');
    // Vergroten start zijn gereedschap met de selectie.
    await page.click('#dr-enlarge'); await wacht(page, 300);
    const gereedschap = await page.evaluate(async () => { const { state, getActiveDocument } = await import('/js/core/state.ts'); return { tool: state.currentTool, geselecteerd: getActiveDocument().selectedAnnotations.length }; });
    assert.equal(gereedschap.tool, 'enlarge', 'Vergroten is gestart');
    // Het gereedschap werkt op de selectie van toen: typ de factor 2 en Enter.
    await page.keyboard.type('2'); await wacht(page, 200);
    await page.keyboard.press('Enter'); await wacht(page, 400);
    const breedtes = await page.evaluate(async () => (await import('/js/core/state.ts')).getActiveDocument().annotations.filter((a) => a.id === 'bw-a' || a.id === 'bw-b').map((a) => a.width));
    assert.deepEqual(breedtes, [200, 200], `Vergroten vanaf Opmaak schaalt de geselecteerde objecten (${breedtes})`);
    await page.evaluate(async () => { const { setTool } = await import('/js/tools/manager.js'); setTool('select'); });
    // Exploderen: een polylijn wordt losse lijnen.
    await page.evaluate(async () => {
      const { getActiveDocument } = await import('/js/core/state.ts');
      const { createAnnotation } = await import('/js/annotations/factory.js');
      const { updateContextualTabs } = await import('/js/annotations/rendering/ui-state.js');
      const doc = getActiveDocument();
      const p = createAnnotation({ id: 'bw-poly', type: 'polyline', page: 1, points: [{ x: 100, y: 400 }, { x: 160, y: 440 }, { x: 220, y: 400 }], strokeColor: '#0000ff', color: '#0000ff', lineWidth: 2 });
      doc.annotations.push(p);
      doc.selectedAnnotation = p; doc.selectedAnnotations = [p];
      updateContextualTabs();
    });
    await wacht(page, 400);
    await zetTab(page, 'format'); await wacht(page, 400);
    const voor = await page.evaluate(async () => (await import('/js/core/state.ts')).getActiveDocument().annotations.filter((a) => a.type === 'polyline' || a.type === 'line').length);
    await page.click('#dr-explode'); await wacht(page, 400);
    const na = await page.evaluate(async () => { const { getActiveDocument } = await import('/js/core/state.ts'); const d = getActiveDocument(); return { polylijnen: d.annotations.filter((a) => a.id === 'bw-poly').length, lijnen: d.annotations.filter((a) => a.type === 'line').length }; });
    assert.equal(na.polylijnen, 0, 'de polylijn is geëxplodeerd');
    assert.ok(na.lijnen >= 2, `in losse lijnen (${na.lijnen}, eerst ${voor})`);
    // In de stand van één regel en op 1280 bereikbaar (direct of achter »).
    await page.setViewportSize({ width: 1280, height: 800 });
    await zetEenRegel(page, true); await wacht(page, 600);
    await page.evaluate(async () => {
      const { getActiveDocument } = await import('/js/core/state.ts');
      const { updateContextualTabs } = await import('/js/annotations/rendering/ui-state.js');
      const doc = getActiveDocument();
      const a = doc.annotations.find((x) => x.id === 'bw-a');
      doc.selectedAnnotation = a; doc.selectedAnnotations = [a];
      updateContextualTabs();
    });
    await zetTab(page, 'format'); await wacht(page, 1500);
    const zienIk = () => page.evaluate(() => { const e = document.querySelector('#dr-align'); const r = e?.getBoundingClientRect(); return !!r && r.width > 0; });
    verslag.bewerkenDirectZichtbaarOp1280EenRegel = await zienIk();
    if (schermMap) await page.screenshot({ path: path.join(schermMap, 'eenregel-1280-dark-opmaak-met-bewerken.png'), clip: { x: 0, y: 0, width: 1280, height: 96 } });
    if (!verslag.bewerkenDirectZichtbaarOp1280EenRegel) {
      // Past het niet naast de rest, dan staat het achter » (geen schuifbalk).
      await page.locator('.ribbon-overflow-btn').first().click(); await wacht(page, 400);
      assert.ok(await zienIk(), 'Bewerken staat in het lint van één regel op 1280 px in beeld, direct of achter »');
      if (schermMap) await page.screenshot({ path: path.join(schermMap, 'eenregel-1280-dark-opmaak-bewerken-achter-overflow.png'), clip: { x: 0, y: 0, width: 1280, height: 190 } });
      await page.keyboard.press('Escape');
    }
    // Zonder selectie (opmaak voor het volgende object) geen Bewerken.
    await page.close();
  }

  // ── Deel 3: lettertype van een stempel ──
  if (aan('3')) {
    const page = await nieuwePagina(1280);
    await page.evaluate(async () => { const { openDialog } = await import('/js/solid/stores/dialogStore.js'); openDialog('stamp-templates'); });
    await page.waitForSelector('#stpl-font', { timeout: 20000 });
    await wacht(page, 800);
    const opties = await page.$$eval('#stpl-font option', (els) => els.map((e) => e.value));
    const lijst = await page.evaluate(async () => (await import('/js/solid/stores/fontStore.js')).systemFontList());
    assert.deepEqual(opties.slice(1), lijst, 'dezelfde lettertypelijst als bij de tekst-eigenschappen');
    assert.equal(opties[0], '', 'de eerste keuze is het standaardlettertype');
    assert.equal(await page.inputValue('#stpl-font'), '', 'een bestaande stempel zonder lettertype toont de standaard');
    const kiesFont = ['Courier New', 'Georgia', 'Consolas'].find((f) => lijst.includes(f)) || lijst[lijst.length - 1];
    assert.equal(await page.isDisabled('#stpl-font'), true, 'een ingebouwde stempel is alleen-lezen: ook het lettertype');
    // Nieuwe stempel: het lettertype kiezen verandert het voorbeeld.
    await page.click('.stamp-templates-side-buttons .pref-btn >> nth=0');
    await wacht(page, 400);
    const voorBeeld = (await page.locator('.stamp-templates-preview .stamp-template-preview').screenshot()).toString('base64');
    await page.selectOption('#stpl-font', kiesFont);
    await wacht(page, 500);
    const naBeeld = (await page.locator('.stamp-templates-preview .stamp-template-preview').screenshot()).toString('base64');
    assert.notEqual(naBeeld, voorBeeld, `het voorbeeld toont het lettertype (${kiesFont})`);
    await page.fill('#stpl-name', 'Lettertype-proef');
    await page.click('.pref-btn-primary'); await wacht(page, 800);
    const bewaard = await page.evaluate(async () => {
      const { stampTemplates } = await import('/js/annotations/stamp-template-backend.js');
      const store = await stampTemplates();
      const lijst = store.list();
      const oud = lijst.find((t) => t.scope === 'builtin');
      return { nieuw: lijst.find((t) => t.name === 'Lettertype-proef'), oudZonderFont: oud && !('fontFamily' in oud) };
    });
    assert.equal(bewaard.nieuw?.fontFamily, kiesFont, 'het lettertype staat in de stempeldefinitie');
    assert.ok(bewaard.oudZonderFont, 'een ingebouwde stempel heeft geen lettertype');
    await page.evaluate(async () => { const { closeDialog } = await import('/js/solid/stores/dialogStore.js'); closeDialog('stamp-templates'); });
    // Plaatsen, opslaan, heropenen: lettertype en tekening blijven.
    const terug = await page.evaluate(async (kiesFont) => {
      const { stampTemplates } = await import('/js/annotations/stamp-template-backend.js');
      const { placeDynamicStamp } = await import('/js/annotations/dynamic-stamp-place.js');
      const { getActiveDocument } = await import('/js/core/state.ts');
      const { bouwMomentopname } = await import('/js/pdf/saver.js');
      const { createTab } = await import('/js/ui/chrome/tabs.js');
      const { loadPDF } = await import('/js/pdf/loader.js');
      const store = await stampTemplates();
      const doc = getActiveDocument();
      const eigen = store.list().find((t) => t.name === 'Lettertype-proef');
      const oud = store.list().find((t) => t.scope === 'builtin');
      await placeDynamicStamp(eigen, 300, 200);
      await placeDynamicStamp(oud, 300, 400);
      await new Promise((r) => setTimeout(r, 400));
      const geplaatst = doc.annotations.filter((a) => a.dynamicStamp);
      const lettertypen = geplaatst.map((a) => a.dynamicStamp.template.fontFamily ?? null);
      const opgeslagen = await bouwMomentopname(doc);
      const { index } = createTab('/lint-stempel.pdf');
      await loadPDF('/lint-stempel.pdf', index, new Uint8Array(opgeslagen));
      await new Promise((r) => setTimeout(r, 800));
      const na = getActiveDocument().annotations.filter((a) => a.dynamicStamp).map((a) => a.dynamicStamp.template.fontFamily ?? null);
      return { lettertypen, na };
    }, kiesFont);
    assert.deepEqual(terug.lettertypen, [kiesFont, null], 'bij het plaatsen: het gekozen lettertype, en geen bij een oude stempel');
    assert.deepEqual(terug.na, [kiesFont, null], 'na opslaan en heropenen blijft het zo');
    await page.close();
  }

  assert.deepEqual(fouten, [], 'geen paginafouten');
  console.log(`OK: gewoon lint ongewijzigd (${verslag.vergeleken} dozen vergeleken${basis ? ', incl. de meting vóór de wijziging' : ', zonder meting vooraf'}); één regel gecontroleerd op ${verslag.controles} standen; Bewerken op Opmaak; lettertype van de stempel`);
  console.log(JSON.stringify(verslag));
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(cache, { recursive: true, force: true }).catch(() => {});
}
