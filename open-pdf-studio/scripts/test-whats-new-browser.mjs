// "What's new": the running version first, earlier versions below it in one
// scrolling list that loads a page at a time, a statistic per month counted
// from the notes, and the cached list plus a plain notice without a
// connection. The GitHub API is mocked; nothing leaves the machine.
//
// OPDS_SHOTS=<folder> saves screenshots of the dialog there.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DOWNLOADS = [
  '### Downloads',
  '- **Windows (System)**: Download the `*_x64-setup.exe` installer',
  '- **Linux**: Download the `.deb` package',
  '',
  '### Features',
  '- PDF viewing and navigation',
  '- Text selection and search',
].join('\n');

const release = (tag, published, body, extra = {}) => ({
  tag_name: tag, name: `Open PDF Studio ${tag}`, published_at: published, body, draft: false, prerelease: false,
  assets: [{ name: 'setup.exe', browser_download_url: 'https://example.org/setup.exe' }], ...extra,
});
const dag = (maand, d, uur = 10) => `2026-${String(maand).padStart(2, '0')}-${String(d).padStart(2, '0')}T${String(uur).padStart(2, '0')}:00:00Z`;

// Page 1: a draft, the nightly build, two December releases (one of them
// published on 30 November UTC, which is 1 December in Amsterdam) and 26 of
// November. Thirty entries: a full page, so an older one may follow.
const novemberEen = [];
for (let n = 25; n >= 0; n--) {
  let body = `- Improvement of v5.1.${n}.`;
  if (n === 10) {
    body = [
      "## What's new in v5.1.10",
      '',
      '**1.** Drag a document tab into a new window.',
      '',
      '**2.** Widen the Pages panel.',
      '',
      '## Release history',
      '',
      'Previously integrated improvements.',
      '',
      ...Array.from({ length: 400 }, (_, i) => `**${i + 3}.** An older improvement, number ${i + 3}.\n`),
    ].join('\n');
  }
  if (n === 5) {
    body = [
      '## 🇳🇱 Nederlands', '', '### Wat is nieuw in v5.1.5', '', '**Nieuw**', '- Tekst vergelijken.', '', '**Opgelost**', '- Miniaturen blijven niet leeg.', '',
      '---', '',
      '## 🇬🇧 English', '', "### What's New in v5.1.5", '', '**New**', '- Compare text.', '', '**Fixed**', '- Thumbnails no longer stay blank.',
    ].join('\n');
  }
  if (n === 3) body = `### What's New in v5.1.3\n\nFree, open-source PDF annotation editor built with Tauri.\n\n${DOWNLOADS}`;
  novemberEen.push(release(`v5.1.${n}`, dag(11, n + 2), body));
}
const page1 = [
  release('v5.4.0', null, '- Not published yet.', { draft: true }),
  release('nightly', dag(12, 4, 0), 'Nightly / interim build, not a stable release.', { prerelease: true }),
  release('v5.3.0', dag(12, 3, 13), [
    "### What's New in v5.3.0", '', '**Fixes**', '- The Sign in button in the title bar is aligned.', '',
    '<img src=x onerror="window.__xss=1"><script>window.__xss=2</script>', '',
    '<!-- a marker for tools -->',
  ].join('\n')),
  release('v5.2.0', '2026-11-30T23:30:00Z', [
    "### What's New in v5.2.0", '', '**Viewing and navigation**', '- Zoom buttons in the status bar.', '- Previous and next view.', '- The Split menu lists the open documents.', '',
    '**Fixes**', '- A read-only file shows a bar.', '- The feedback form remembers your name.', '', DOWNLOADS,
  ].join('\n')),
  ...novemberEen,
];
// Page 2: six more of November and six of October. Twelve entries: the last page.
const page2 = [];
for (let n = 11; n >= 6; n--) page2.push(release(`v5.0.${n}`, dag(11, 1, n), `- Improvement of v5.0.${n}.`));
for (let n = 5; n >= 0; n--) page2.push(release(`v5.0.${n}`, dag(10, 15 + n), `**New**\n- Addition of v5.0.${n}.\n\n**Fixed**\n- Fix of v5.0.${n}.`));
assert.equal(page1.length, 30);

const shots = process.env.OPDS_SHOTS || '';
if (shots) mkdirSync(shots, { recursive: true });
const cache = mkdtempSync(join(tmpdir(), 'opds-whats-new-'));
let server, browser;
try {
  server = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false } });
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: 'en-US', timezoneId: 'Europe/Amsterdam' });
  const page = await context.newPage();
  const fouten = [];
  page.on('pageerror', (e) => fouten.push(String(e)));

  // The mocked GitHub API.
  let online = true;
  const verzoeken = [];
  await page.route('https://api.github.com/**', async (route) => {
    const url = new URL(route.request().url());
    assert.equal(url.pathname, '/repos/OpenAEC-Foundation/open-pdf-studio/releases');
    const nr = Number(url.searchParams.get('page') || 1);
    verzoeken.push(nr);
    if (!online) return route.abort('internetdisconnected');
    const body = nr === 1 ? page1 : nr === 2 ? page2 : [];
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  });

  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}`, { timeout: 120000 });
  await page.waitForSelector('#tool-select', { timeout: 120000 });
  // The check at start-up (first run: nothing to show, no request) is over.
  await page.waitForTimeout(2500);
  assert.deepEqual(verzoeken, [], 'a first run asks GitHub nothing');

  const dialoog = page.locator('.whats-new-dialog');
  const lijst = page.locator('.whats-new-dialog .wn-content');
  const tags = () => page.$$eval('.whats-new-dialog .wn-release', (l) => l.map((a) => a.dataset.tag));
  const maanden = () => page.$$eval('.whats-new-dialog .wn-month', (l) => l.map((m) => [m.dataset.month, m.querySelector('.wn-month-name').textContent, m.querySelector('.wn-month-stat').textContent]));
  const scrollTop = () => lijst.evaluate((el) => el.scrollTop);
  const overlays = () => page.locator('.modal-overlay').count();
  const geenDialoog = await overlays();
  const wacht = async (klaar, wat) => {
    for (let i = 0; i < 200; i++) {
      if (klaar()) return;
      await page.waitForTimeout(50);
    }
    assert.fail(`timed out waiting for ${wat}`);
  };
  const foto = async (naam) => { if (shots) await dialoog.screenshot({ path: join(shots, naam) }); };
  const sluit = async () => {
    await page.locator('.whats-new-footer .wn-close-btn').click();
    await dialoog.waitFor({ state: 'detached' });
  };
  const openViaLint = async () => {
    await page.evaluate(async () => {
      const { setActiveTab } = await import('/js/solid/stores/ribbonStore.js');
      setActiveTab('help');
    });
    await page.locator('#ribbon-whats-new').click();
    await dialoog.waitFor();
    await page.waitForSelector('.whats-new-dialog .wn-loading', { state: 'detached' });
  };

  // ── After an update: the dialog opens by itself ──────────────────────────
  await page.evaluate(async () => {
    const { state } = await import('/js/core/state.ts');
    window.__APP_VERSION__ = '5.3.0';
    state.preferences.lastSeenReleaseVersion = '5.1.20';
    const { checkForNewReleaseOnStartup } = await import('/js/help/whats-new-trigger.js');
    await checkForNewReleaseOnStartup();
  });
  await dialoog.waitFor();
  const eerste = await tags();
  assert.equal(eerste[0], 'v5.3.0', 'the running version comes first');
  assert.equal(eerste.length, 28, 'the first page, without the draft and the nightly build');
  assert.ok(!eerste.includes('v5.4.0') && !eerste.includes('nightly'));
  assert.deepEqual(eerste, [...eerste].sort((a, b) => b.localeCompare(a, 'en', { numeric: true })), 'newest first');
  assert.deepEqual(verzoeken, [1], 'one request for the first page');

  // The release list, not the title bar, absorbs the vertical constraint.
  const titleHeight = await dialoog.locator('.modal-header').evaluate(el => el.getBoundingClientRect().height);
  assert.equal(titleHeight, 30, 'long release notes must keep the standard dialog header height');
  assert.ok(await lijst.evaluate(el => el.scrollHeight > el.clientHeight));

  // The statistic: v5.2.0 came out on 1 December in the user's time zone.
  assert.deepEqual(await maanden(), [
    ['2026-12', 'December 2026', '2 releases, 3 new or improved, 3 fixes'],
    // November continues on the next page: its name, no numbers yet.
    ['2026-11', 'November 2026', ''],
  ]);
  assert.equal(await page.locator('.whats-new-dialog .wn-month').first().evaluate((m) => m.nextElementSibling.dataset.tag), 'v5.3.0');

  // "New" on what came after the previous version, and only there.
  assert.deepEqual(await page.$$eval('.whats-new-dialog .wn-release', (l) => l.filter((a) => a.querySelector('.wn-release-new')).map((a) => a.dataset.tag)),
    ['v5.3.0', 'v5.2.0', 'v5.1.25', 'v5.1.24', 'v5.1.23', 'v5.1.22', 'v5.1.21']);
  assert.equal(await page.locator('.whats-new-dialog .wn-release-new').first().textContent(), 'New');
  assert.equal(await page.locator('.whats-new-dialog .wn-release-pending').count(), 0);

  // Markup in the notes stays text; a comment is not shown.
  const v530 = page.locator('.whats-new-dialog .wn-release[data-tag="v5.3.0"] .wn-release-body');
  assert.match(await v530.textContent(), /<img src=x onerror="window\.__xss=1"><script>window\.__xss=2<\/script>/);
  assert.doesNotMatch(await v530.textContent(), /marker for tools/);
  assert.equal(await page.locator('.whats-new-dialog .wn-release-body img, .whats-new-dialog .wn-release-body script').count(), 0);
  assert.equal(await page.evaluate(() => window.__xss), undefined);

  // Long notes stop at a section boundary until asked.
  const lang = page.locator('.whats-new-dialog .wn-release[data-tag="v5.1.10"]');
  assert.match(await lang.locator('.wn-release-body').textContent(), /Widen the Pages panel/);
  assert.doesNotMatch(await lang.locator('.wn-release-body').textContent(), /An older improvement/);
  assert.equal(await lang.locator('.wn-full-btn').textContent(), 'Show the full notes');
  await foto('1-after-update-top.png');

  // ── Keyboard and loading the earlier versions ────────────────────────────
  assert.equal(await lijst.evaluate((el) => el === document.activeElement), true, 'the list has the focus');
  assert.equal(await scrollTop(), 0);
  await page.keyboard.press('PageDown');
  await page.waitForFunction(() => document.querySelector('.whats-new-dialog .wn-content').scrollTop > 100);
  assert.deepEqual(verzoeken, [1], 'not near the end yet: no request');
  await page.keyboard.press('PageUp');
  await page.waitForFunction(() => document.querySelector('.whats-new-dialog .wn-content').scrollTop === 0);
  assert.equal(await page.locator('.whats-new-dialog .wn-older-btn').textContent(), 'Show older versions');

  await page.keyboard.press('End');
  await page.waitForSelector('.whats-new-dialog .wn-release[data-tag="v5.0.0"]');
  assert.equal((await tags()).length, 40);
  assert.deepEqual(verzoeken, [1, 2], 'the second page is asked for once');
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('End');
    await page.waitForTimeout(150);
  }
  assert.deepEqual(verzoeken, [1, 2], 'at the end of the last page nothing more is asked');
  assert.equal(await page.locator('.whats-new-dialog .wn-older').count(), 0, 'nothing older to show');
  assert.equal((await tags()).at(-1), 'v5.0.0');
  // All of November and October are there now. November: 23 plain releases
  // with one item each, two numbered items (the history does not count), two
  // in the bilingual release (one language), none in the standard text, and
  // six on the second page.
  assert.deepEqual(await maanden(), [
    ['2026-12', 'December 2026', '2 releases, 3 new or improved, 3 fixes'],
    ['2026-11', 'November 2026', '32 releases, 33 improvements and fixes'],
    ['2026-10', 'October 2026', '6 releases, 6 new or improved, 6 fixes'],
  ]);
  await foto('2-end-of-list.png');

  // From the footer the keys still move the list.
  await page.locator('.whats-new-footer .wn-close-btn').focus();
  await page.keyboard.press('Home');
  await page.waitForFunction(() => document.querySelector('.whats-new-dialog .wn-content').scrollTop === 0);
  await page.keyboard.press('PageDown');
  await page.waitForFunction(() => document.querySelector('.whats-new-dialog .wn-content').scrollTop > 100);
  await page.keyboard.press('End');
  await page.waitForFunction(() => { const el = document.querySelector('.whats-new-dialog .wn-content'); return el.scrollHeight - el.scrollTop - el.clientHeight < 2; });

  // The month line stays at the top of the list while its releases scroll by.
  const plek = await page.evaluate(() => {
    const el = document.querySelector('.whats-new-dialog .wn-content');
    const kop = document.querySelector('.whats-new-dialog .wn-month[data-month="2026-10"]');
    return { lijst: el.getBoundingClientRect().top, kop: kop.getBoundingClientRect().top };
  });
  assert.ok(Math.abs(plek.kop - plek.lijst) < 2, `the October line sticks to the top (${plek.kop} vs ${plek.lijst})`);

  // The full notes on request.
  await lang.locator('.wn-full-btn').click();
  assert.match(await lang.locator('.wn-release-body').textContent(), /An older improvement, number 402\./);
  assert.equal(await lang.locator('.wn-full-btn').count(), 0);

  // ── A Windows-style dialog: stays open on a click outside, can be moved ──
  await page.mouse.click(20, 880);
  assert.equal(await dialoog.count(), 1, 'a click outside does not close it');
  const voor = await dialoog.boundingBox();
  await page.mouse.move(voor.x + 120, voor.y + 12);
  await page.mouse.down();
  await page.mouse.move(voor.x + 40, voor.y + 52, { steps: 4 });
  await page.mouse.up();
  const na = await dialoog.boundingBox();
  assert.ok(Math.abs(na.x - (voor.x - 80)) < 3 && Math.abs(na.y - (voor.y + 40)) < 3, 'dragging the title bar moves it');
  assert.equal(await dialoog.evaluate((d) => getComputedStyle(d).borderRadius), '0px');
  assert.equal(await page.locator('.whats-new-dialog .modal-header').evaluate((h) => getComputedStyle(h).cursor), 'default');
  await sluit();

  // ── From Help: the same list from the cache, nothing marked as new ───────
  await openViaLint();
  assert.equal((await tags())[0], 'v5.3.0');
  assert.equal((await tags()).length, 28);
  assert.deepEqual(verzoeken, [1, 2], 'within the hour the list comes from the cache');
  assert.equal(await page.locator('.whats-new-dialog .wn-release-new').count(), 0, 'closing marked this version as seen');
  await sluit();

  // An older version runs: what is newer is not installed yet.
  await page.evaluate(() => { window.__APP_VERSION__ = '5.1.24'; });
  await openViaLint();
  assert.deepEqual(await page.$$eval('.whats-new-dialog .wn-release', (l) => l.filter((a) => a.querySelector('.wn-release-pending')).map((a) => a.dataset.tag)),
    ['v5.3.0', 'v5.2.0', 'v5.1.25']);
  assert.equal(await page.locator('.whats-new-dialog .wn-release-pending').first().textContent(), 'Not installed yet');
  await page.locator('.whats-new-footer .wn-dont-show input').uncheck();
  await sluit();
  await page.evaluate(() => { window.__APP_VERSION__ = '5.3.0'; });

  // ── The app language: month names and labels in Dutch ────────────────────
  await page.evaluate(async () => {
    const { changeLanguage } = await import('/js/i18n/useTranslation.js');
    await changeLanguage('nl');
  });
  await openViaLint();
  await lijst.focus();
  await page.keyboard.press('End');
  await page.waitForSelector('.whats-new-dialog .wn-release[data-tag="v5.0.0"]');
  assert.deepEqual(await maanden(), [
    ['2026-12', 'December 2026', '2 releases, 3 nieuw of verbeterd, 3 opgelost'],
    ['2026-11', 'November 2026', '32 releases, 33 verbeteringen en oplossingen'],
    ['2026-10', 'Oktober 2026', '6 releases, 6 nieuw of verbeterd, 6 opgelost'],
  ]);
  // The notes themselves are shown in the language there is.
  assert.match(await page.locator('.whats-new-dialog .wn-release[data-tag="v5.1.5"] .wn-release-body').textContent(), /Tekst vergelijken/);
  assert.match(await page.locator('.whats-new-dialog .wn-release[data-tag="v5.3.0"] .wn-release-body').textContent(), /The Sign in button/);
  await foto('3-dutch.png');
  await sluit();
  await page.evaluate(async () => {
    const { changeLanguage } = await import('/js/i18n/useTranslation.js');
    await changeLanguage('en');
  });
  assert.deepEqual(verzoeken, [1, 2], 'still no further request');

  // ── Without a connection: the cached list and a plain notice ─────────────
  // The first page is in the cache but older than an hour; the second is not.
  await page.evaluate(async () => {
    const { leesOpslagJson, schrijfOpslagJson } = await import('/js/core/opslag.js');
    const bewaard = leesOpslagJson('opdfsReleaseNotesPages');
    bewaard.pages['1'].fetchedAt = 0;
    delete bewaard.pages['2'];
    schrijfOpslagJson('opdfsReleaseNotesPages', bewaard);
  });
  online = false;
  verzoeken.length = 0;
  await openViaLint();
  assert.equal((await tags())[0], 'v5.3.0', 'the cached list is shown');
  assert.equal((await tags()).length, 28);
  assert.equal(await page.locator('.whats-new-dialog .wn-error').count(), 0);
  assert.equal(await page.locator('.whats-new-dialog .wn-older-offline').count(), 0);
  await lijst.focus();
  await page.keyboard.press('End');
  await page.waitForSelector('.whats-new-dialog .wn-older-offline');
  assert.equal(await page.locator('.whats-new-dialog .wn-older-offline').textContent(), 'Older release notes need an internet connection.');
  assert.equal((await tags()).length, 28);
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Home');
    await page.keyboard.press('End');
    await page.waitForTimeout(150);
  }
  assert.deepEqual(verzoeken, [1, 2], 'scrolling does not ask again without a connection');
  assert.equal(await overlays(), geenDialoog + 1, 'no error dialog');
  await foto('4-offline.png');
  // The button asks once more, and works again with a connection.
  await page.locator('.whats-new-dialog .wn-older-btn').click();
  await wacht(() => verzoeken.length === 3, 'the retry');
  await page.waitForSelector('.whats-new-dialog .wn-older-offline');
  assert.deepEqual(verzoeken, [1, 2, 2]);
  online = true;
  await page.locator('.whats-new-dialog .wn-older-btn').click();
  await page.waitForSelector('.whats-new-dialog .wn-release[data-tag="v5.0.0"]');
  assert.equal(await page.locator('.whats-new-dialog .wn-older-offline').count(), 0);
  assert.deepEqual(verzoeken, [1, 2, 2, 2]);
  await sluit();

  // Nothing in the cache and no connection: one plain line in the dialog.
  await page.evaluate(async () => {
    const { verwijderOpslag } = await import('/js/core/opslag.js');
    verwijderOpslag('opdfsReleaseNotesPages');
  });
  online = false;
  await openViaLint();
  assert.equal(await page.locator('.whats-new-dialog .wn-error').textContent(), 'Release notes need an internet connection.');
  assert.equal((await tags()).length, 0);
  assert.equal(await page.locator('.whats-new-dialog .wn-month').count(), 0);
  assert.equal(await overlays(), geenDialoog + 1, 'no error dialog');
  await foto('5-offline-empty.png');
  await sluit();

  assert.deepEqual(fouten, [], 'no script errors');
  console.log("PASS: What's new shows the running version first, loads earlier versions a page at a time (each page once), counts the month from the notes in the user's time zone and language, keeps notes free of markup, and shows the cached list with a plain notice without a connection.");
} finally { await browser?.close(); await server?.close(); rmSync(cache, { recursive: true, force: true }); }
