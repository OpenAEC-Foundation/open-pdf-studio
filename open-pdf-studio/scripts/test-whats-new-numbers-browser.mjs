// The running number of every improvement in the What's New window (see
// js/help/release-nummers.js): a release of the shipped table shows the
// numbers of the table, a newer release counts on from it, and a release
// whose notes were edited afterwards shows none.
//   node scripts/test-whats-new-numbers-browser.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const tabel = JSON.parse(readFileSync(new URL('../js/help/release-nummers.generated.json', import.meta.url), 'utf8'));
const bekend = Object.keys(tabel.numbers).filter((t) => tabel.numbers[t].length > 0);
const laatste = bekend.at(-1);          // a release of the table, shown with its own numbers
const bewerkt = bekend.at(-2);          // a release of the table whose notes were edited afterwards
const deel = tabel.through.replace(/^v/, '').split('.').map(Number);
const nieuwer = `v${deel[0]}.${deel[1]}.${deel[2] + 1}`;
const lopend = nieuwer.replace(/^v/, '');

const punten = (n, naam) => Array.from({ length: n }, (_, i) => `- ${naam} improvement ${i + 1}`).join('\n');
const release = (tag, published, body) => ({ tag_name: tag, name: `Open PDF Studio ${tag}`, published_at: published, body, draft: false, prerelease: false });
const lijst = [
  release(nieuwer, '2026-12-10T10:00:00Z', `### What's New in ${nieuwer}\n\n**Viewing**\n${punten(2, 'New')}\n\n**Fixes**\n- New fix 1\n`),
  release(laatste, '2026-12-03T10:00:00Z', `### What's New in ${laatste}\n\n${punten(tabel.numbers[laatste].length, 'Known')}\n`),
  release(bewerkt, '2026-12-02T10:00:00Z', `### What's New in ${bewerkt}\n\n${punten(tabel.numbers[bewerkt].length + 1, 'Edited')}\n`),
];

const cache = mkdtempSync(join(tmpdir(), 'opds-whats-new-nr-'));
let server, browser;
try {
  server = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18477, strictPort: false, hmr: false } });
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: 'en-US', timezoneId: 'Europe/Amsterdam' });
  const page = await context.newPage();
  const fouten = [];
  page.on('pageerror', (e) => fouten.push(String(e)));
  await page.route('https://api.github.com/**', async (route) => {
    const nr = Number(new URL(route.request().url()).searchParams.get('page') || 1);
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(nr === 1 ? lijst : []) });
  });

  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}`, { timeout: 120000 });
  await page.waitForSelector('#tool-select', { timeout: 120000 });
  await page.waitForTimeout(2500);

  await page.evaluate(async (lopend) => {
    const { state } = await import('/js/core/state.ts');
    window.__APP_VERSION__ = lopend;
    state.preferences.lastSeenReleaseVersion = '2026.1.0';
    const { checkForNewReleaseOnStartup } = await import('/js/help/whats-new-trigger.js');
    await checkForNewReleaseOnStartup();
  }, lopend);
  const dialoog = page.locator('.whats-new-dialog');
  await dialoog.waitFor();
  await page.waitForSelector('.whats-new-dialog .wn-loading', { state: 'detached' });

  const nummersVan = (tag) => page.$$eval(`.whats-new-dialog .wn-release[data-tag="${tag}"] .wn-nr`, (l) => l.map((n) => n.textContent));
  const hekje = (l) => l.map((n) => `#${n}`);

  assert.deepEqual(await nummersVan(laatste), hekje(tabel.numbers[laatste]), 'a release of the table shows the numbers of the table');
  assert.deepEqual(await nummersVan(nieuwer), hekje([tabel.highest + 1, tabel.highest + 2, tabel.highest + 3]), 'a newer release counts on from the table');
  assert.deepEqual(await nummersVan(bewerkt), [], 'notes edited afterwards show no numbers');

  // The number stands in front of the text of its own item.
  const eerste = await page.locator(`.whats-new-dialog .wn-release[data-tag="${nieuwer}"] li`).first().textContent();
  assert.match(eerste.trim(), new RegExp(`^#${tabel.highest + 1} New improvement 1$`));
  const tekst = await page.locator('.whats-new-dialog .wn-content').textContent();
  assert.ok(!/[\uE000\uE001]/.test(tekst), 'no marker is left in the text');
  const stijl = await page.locator('.whats-new-dialog .wn-nr').first().evaluate((n) => getComputedStyle(n).fontSize);
  assert.equal(stijl, '10px');
  if (process.env.OPDS_UI_SCREENSHOT_DIR) await dialoog.screenshot({ path: join(process.env.OPDS_UI_SCREENSHOT_DIR, 'whats-new-numbers.png') });

  assert.deepEqual(fouten, [], 'no page errors');
  console.log(`OK: running numbers in What's New (${nieuwer}: #${tabel.highest + 1} to #${tabel.highest + 3})`);
} finally {
  if (browser) await browser.close();
  if (server) await server.close();
  rmSync(cache, { recursive: true, force: true });
}
