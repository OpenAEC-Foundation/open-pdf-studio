// Makes js/help/release-nummers.generated.json: the running number of every
// improvement in the release notes, for all published releases (see
// js/help/release-nummers.js). Run it at a version bump, so the numbers of
// the releases so far are fixed in the next version:
//   node scripts/genereer-release-nummers.mjs
// Reads the public release list of the repository; GITHUB_TOKEN is optional
// (only a higher request limit). --check compares without writing.
import { readFile, writeFile } from 'node:fs/promises';
import { shownReleases, compareTags } from '../js/help/release-notes-overzicht.js';
import { nummerReeks } from '../js/help/release-nummers.js';

const REPO = 'OpenAEC-Foundation/open-pdf-studio';
const doel = new URL('../js/help/release-nummers.generated.json', import.meta.url);
const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'release-number-table' };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

const ruw = [];
for (let page = 1; page <= 50; page++) {
  const r = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=100&page=${page}`, { headers });
  if (!r.ok) throw new Error(`GitHub answered ${r.status} for page ${page}`);
  const lijst = await r.json();
  ruw.push(...lijst);
  if (lijst.length < 100) break;
}

const releases = shownReleases(ruw).sort((a, b) => compareTags(a.tag, b.tag) || (Date.parse(a.publishedAt) || 0) - (Date.parse(b.publishedAt) || 0));
const tabel = nummerReeks(releases);
const tekst = `${JSON.stringify({ through: tabel.through, highest: tabel.highest, numbers: tabel.numbers })}\n`;

if (process.argv.includes('--check')) {
  const nu = await readFile(doel, 'utf8').catch(() => '');
  if (nu !== tekst) { console.error('release-nummers.generated.json is not up to date'); process.exit(1); }
  console.log('up to date');
} else {
  await writeFile(doel, tekst);
  console.log(`${releases.length} releases, ${tabel.highest} numbered items, through ${tabel.through}`);
}
