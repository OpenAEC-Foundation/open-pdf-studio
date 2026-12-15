// Schrijft de elementdozen van het gewone lint van alle tabbladen weg
// (voor de vergelijking vóór/na).  node scripts/test-lint-meetbasis.mjs <uitvoer.json>
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { openPdf, kies, zetTab, meetDozen, LINT_TABS, CONTEXT_TABS, SOORTEN } from './lint-meting-hulp.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const uitvoer = process.argv[2];
const cache = await mkdtemp(path.join(tmpdir(), 'opds-lintbasis-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18508, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const alles = {};
  for (const breedte of [1280, 1000]) {
    const page = await browser.newPage({ viewport: { width: breedte, height: 800 } });
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
    await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });
    await openPdf(page);
    await page.waitForTimeout(1500);
    for (const tab of LINT_TABS) { await zetTab(page, tab); alles[`${breedte}|${tab}`] = await meetDozen(page); }
    for (const soort of Object.keys(SOORTEN)) {
      await kies(page, soort);
      for (const tab of CONTEXT_TABS) { await zetTab(page, tab); alles[`${breedte}|${soort}|${tab}`] = await meetDozen(page); }
    }
    await page.close();
  }
  await writeFile(uitvoer, JSON.stringify(alles));
  console.log('geschreven:', Object.keys(alles).length, 'standen');
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(cache, { recursive: true, force: true }).catch(() => {});
}
