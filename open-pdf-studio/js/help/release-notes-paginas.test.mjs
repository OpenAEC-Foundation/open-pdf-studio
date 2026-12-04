// The release list comes from GitHub a page at a time. The anonymous limit is
// 60 requests an hour, so a page is asked for once and then comes from the
// cache; without a connection the cache is all there is.
import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
};

const { fetchReleasePage, PER_PAGE, renderMarkdown } = await import('./release-notes.js');
const { opslagSleutel } = await import('../core/opslag.js');

const echteFetch = globalThis.fetch;
const echteNow = Date.now;
let nu = Date.parse('2026-12-04T10:00:00Z');
let verzoeken = [];
let antwoord = () => { throw new Error('no network in this test'); };

beforeEach(() => {
  store.clear();
  verzoeken = [];
  nu = Date.parse('2026-12-04T10:00:00Z');
  Date.now = () => nu;
  globalThis.fetch = async (url, opts) => {
    verzoeken.push(String(url));
    return antwoord(String(url), opts);
  };
  delete globalThis.window;
});

after(() => {
  globalThis.fetch = echteFetch;
  Date.now = echteNow;
  delete globalThis.window;
});

const json = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const release = (n) => ({
  tag_name: `v1.${n}.0`,
  name: `Open PDF Studio v1.${n}.0`,
  published_at: '2026-11-01T10:00:00Z',
  body: `- note ${n}`,
  draft: false,
  prerelease: false,
  html_url: `https://example.org/v1.${n}.0`,
  assets: [{ name: 'setup.exe', browser_download_url: 'https://example.org/setup.exe', size: 123456 }],
});
// Releases v1.<from>.0 down to v1.<to>.0, newest first.
const reeks = (from, to) => {
  const uit = [];
  for (let n = from; n >= to; n--) uit.push(release(n));
  return uit;
};
const pagina = (url) => Number(new URL(url).searchParams.get('page'));
const UUR = 60 * 60 * 1000;

test('a page is asked for once and then comes from the cache', async () => {
  antwoord = (url) => json(pagina(url) === 1 ? reeks(100, 71) : reeks(70, 61));
  const eerste = await fetchReleasePage(1);
  assert.equal(eerste.raw.length, PER_PAGE);
  assert.equal(eerste.more, true, 'a full page: an older one may follow');
  assert.equal(eerste.offline, false);
  assert.equal(verzoeken.length, 1);
  assert.match(verzoeken[0], /^https:\/\/api\.github\.com\/repos\/OpenAEC-Foundation\/open-pdf-studio\/releases\?per_page=30&page=1$/);

  const weer = await fetchReleasePage(1);
  assert.deepEqual(weer, eerste);
  assert.equal(verzoeken.length, 1, 'no second request within the hour');

  const tweede = await fetchReleasePage(2);
  assert.deepEqual(tweede.raw.map((r) => r.tag_name), reeks(70, 61).map((r) => r.tag_name));
  assert.equal(tweede.more, false, 'a short page is the last one');
  await fetchReleasePage(2);
  await fetchReleasePage(1);
  assert.deepEqual(verzoeken.map(pagina), [1, 2]);
});

test('the cache keeps the notes, not the download list', async () => {
  antwoord = () => json(reeks(3, 1));
  const { raw } = await fetchReleasePage(1);
  assert.deepEqual(Object.keys(raw[0]).sort(), ['body', 'draft', 'name', 'prerelease', 'published_at', 'tag_name']);
  const bewaard = store.get(opslagSleutel('opdfsReleaseNotesPages'));
  assert.ok(bewaard, 'the page is stored under the key of the app');
  assert.doesNotMatch(bewaard, /browser_download_url|html_url/);
});

test('after an hour the page is asked for again', async () => {
  antwoord = () => json(reeks(3, 1));
  await fetchReleasePage(1);
  nu += UUR + 1000;
  antwoord = () => json(reeks(4, 1));
  const later = await fetchReleasePage(1);
  assert.equal(verzoeken.length, 2);
  assert.equal(later.raw[0].tag_name, 'v1.4.0');
});

test('without a connection the cached page is shown, however old', async () => {
  antwoord = (url) => json(pagina(url) === 1 ? reeks(100, 71) : reeks(70, 61));
  await fetchReleasePage(1);
  await fetchReleasePage(2);
  nu += 48 * UUR;
  antwoord = () => { throw new TypeError('Failed to fetch'); };
  const een = await fetchReleasePage(1);
  assert.equal(een.raw.length, PER_PAGE);
  assert.equal(een.offline, true);
  assert.equal(een.more, true);
  const twee = await fetchReleasePage(2);
  assert.equal(twee.raw.length, 10);
  assert.equal(twee.offline, true);
  // A page that was never fetched: nothing, and it says so.
  assert.deepEqual(await fetchReleasePage(3), { raw: [], more: false, offline: true });
});

test('a refusal of GitHub is handled like no connection, never an error', async () => {
  antwoord = () => json({ message: 'API rate limit exceeded' }, 403);
  assert.deepEqual(await fetchReleasePage(1), { raw: [], more: false, offline: true });
  antwoord = () => json({ message: 'not a list' });
  assert.deepEqual(await fetchReleasePage(1), { raw: [], more: false, offline: true });
  antwoord = () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token'); } });
  assert.deepEqual(await fetchReleasePage(1), { raw: [], more: false, offline: true });
});

test('a new release drops the older pages from the cache, so no version falls between two pages', async () => {
  antwoord = (url) => json(pagina(url) === 1 ? reeks(100, 71) : reeks(70, 41));
  await fetchReleasePage(1);
  await fetchReleasePage(2);
  // v1.101.0 is published: everything moves one place down.
  nu += UUR + 1000;
  antwoord = (url) => json(pagina(url) === 1 ? reeks(101, 72) : reeks(71, 42));
  const een = await fetchReleasePage(1);
  assert.equal(een.raw[0].tag_name, 'v1.101.0');
  const twee = await fetchReleasePage(2);
  assert.equal(twee.raw[0].tag_name, 'v1.71.0', 'page 2 is asked for again, not taken from the old cache');
  assert.deepEqual(verzoeken.map(pagina), [1, 2, 1, 2]);
});

test('an unchanged first page keeps the older pages', async () => {
  antwoord = (url) => json(pagina(url) === 1 ? reeks(100, 71) : reeks(70, 41));
  await fetchReleasePage(1);
  nu += 50 * 60 * 1000;
  await fetchReleasePage(2);
  nu += 20 * 60 * 1000; // page 1 is 70 minutes old, page 2 only 20
  await fetchReleasePage(1);
  await fetchReleasePage(2);
  assert.deepEqual(verzoeken.map(pagina), [1, 2, 1]);
});

test('as a guest nothing is requested: only what the cache holds', async () => {
  antwoord = () => json(reeks(3, 1));
  await fetchReleasePage(1);
  nu += 2 * UUR;
  globalThis.window = { __OPDS_HOST__: {} };
  const gast = await fetchReleasePage(1);
  assert.equal(gast.raw.length, 3);
  assert.equal(gast.offline, true);
  assert.deepEqual(await fetchReleasePage(2), { raw: [], more: false, offline: true });
  assert.equal(verzoeken.length, 1, 'no request as a guest');
});

test('an unreadable cache is ignored', async () => {
  store.set(opslagSleutel('opdfsReleaseNotesPages'), '{"pages":{"1":{"fetchedAt":"x","releases":"nope"}}}');
  antwoord = () => json(reeks(2, 1));
  const een = await fetchReleasePage(1);
  assert.equal(een.raw.length, 2);
  store.set(opslagSleutel('opdfsReleaseNotesPages'), 'not json');
  antwoord = () => { throw new TypeError('Failed to fetch'); };
  assert.deepEqual(await fetchReleasePage(1), { raw: [], more: false, offline: true });
});

test('the cache of before the pages is cleared away', async () => {
  store.set(opslagSleutel('opdfsReleaseNotesCache'), JSON.stringify({ fetchedAt: 1, releases: reeks(30, 1) }));
  antwoord = () => json(reeks(2, 1));
  await fetchReleasePage(1);
  assert.equal(store.has(opslagSleutel('opdfsReleaseNotesCache')), false);
});

test('an HTML comment in the notes is not shown as text', () => {
  const html = renderMarkdown('- Real note.\n\n<!-- openaec-memory-at-rest -->\n### OpenAEC Linux\n\nMemory at rest: 377 MiB');
  assert.doesNotMatch(html, /openaec-memory-at-rest|&lt;!--/);
  assert.match(html, /<h3>OpenAEC Linux<\/h3>/);
  // Anything else that looks like markup stays text.
  assert.match(renderMarkdown('<img src=x onerror=alert(1)> <script>x</script>'), /&lt;img src=x onerror=alert\(1\)&gt; &lt;script&gt;x&lt;\/script&gt;/);
});
