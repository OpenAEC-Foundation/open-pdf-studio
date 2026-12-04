// The list behind "What's new": which releases it shows, how pages are
// merged, the month of a release and the statistic counted from the notes.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  versionParts, compareTags, isNewSince, isNewerThanInstalled,
  isNightly, shownReleases, mergeReleases,
  monthKey, monthLabel, countNotes, monthStats, monthHeadings, splitLongNotes,
} from './release-notes-overzicht.js';

const raw = (tag, published, extra = {}) => ({
  tag_name: tag, name: `Open PDF Studio ${tag}`, published_at: published, body: `- note of ${tag}`, draft: false, prerelease: false, ...extra,
});
const rel = (tag, publishedAt, bodyMarkdown = '') => ({ tag, name: tag, publishedAt, bodyMarkdown, prerelease: false });

// ── Versions ────────────────────────────────────────────────────────────────

test('a tag is read as a version, also without a patch number or with a suffix', () => {
  assert.deepEqual(versionParts('v2026.49.2'), [2026, 49, 2]);
  assert.deepEqual(versionParts('2026.39'), [2026, 39, 0]);
  assert.deepEqual(versionParts('v1.0.3-tauri'), [1, 0, 3]);
  assert.deepEqual(versionParts('2026.49.2-nightly.20261204.abc1234'), [2026, 49, 2]);
  assert.equal(versionParts('nightly'), null);
  assert.equal(versionParts(''), null);
  assert.ok(compareTags('v2026.49.2', 'v2026.49.1') > 0);
  assert.ok(compareTags('v2026.39', 'v2.5.0') > 0);
  assert.equal(compareTags('v2026.41.0', '2026.41'), 0);
  assert.equal(compareTags('nightly', 'v1.0.0'), 0);
});

test('"new" marks what came after the previous version, up to the running one', () => {
  const since = '2026.48.30';
  const current = '2026.49.2';
  assert.equal(isNewSince('v2026.49.2', since, current), true);
  assert.equal(isNewSince('v2026.49.1', since, current), true);
  assert.equal(isNewSince('v2026.48.30', since, current), false, 'the version the user came from');
  assert.equal(isNewSince('v2026.48.29', since, current), false);
  assert.equal(isNewSince('v2026.50.0', since, current), false, 'published, but not installed');
  // The trigger does not know a previous version: nothing is marked.
  assert.equal(isNewSince('v2026.49.2', '', current), false);
  assert.equal(isNewSince('v2026.49.2', null, current), false);
  assert.equal(isNewSince('nightly', since, current), false);
  // Without a running version only the lower bound counts.
  assert.equal(isNewSince('v2026.49.1', since, ''), true);
});

test('a release newer than the running version is not installed yet', () => {
  assert.equal(isNewerThanInstalled('v2026.50.0', '2026.49.2'), true);
  assert.equal(isNewerThanInstalled('v2026.49.2', '2026.49.2'), false);
  assert.equal(isNewerThanInstalled('v2026.49.2', '2026.49.2-nightly.20261204.abc'), false);
  assert.equal(isNewerThanInstalled('v2026.50.0', ''), false);
});

// ── Filtering and merging ───────────────────────────────────────────────────

test('drafts and the nightly build are never shown, pre-releases only to a pre-release', () => {
  const page = [
    raw('v2026.48.23', null, { draft: true }),
    raw('nightly', '2026-12-04T00:30:10Z', { prerelease: true }),
    raw('v2026.49.2', '2026-12-03T13:22:07Z'),
    raw('v2.5.0', '2026-09-22T14:51:45Z', { prerelease: true }),
    null,
    { name: 'no tag' },
  ];
  assert.equal(isNightly(page[1]), true);
  assert.equal(isNightly(page[2]), false);
  assert.deepEqual(shownReleases(page).map((r) => r.tag), ['v2026.49.2']);
  assert.deepEqual(shownReleases(page, { currentIsPrerelease: true }).map((r) => r.tag), ['v2026.49.2', 'v2.5.0']);
  assert.deepEqual(shownReleases(page)[0], {
    tag: 'v2026.49.2', name: 'Open PDF Studio v2026.49.2', publishedAt: '2026-12-03T13:22:07Z',
    bodyMarkdown: '- note of v2026.49.2', prerelease: false,
  });
  assert.deepEqual(shownReleases(null), []);
  assert.deepEqual(shownReleases({ message: 'API rate limit exceeded' }), []);
});

test('a page is added to the list: newest first, nothing twice, known releases keep their object', () => {
  const page1 = shownReleases([raw('v3.0.0', '2026-03-01T10:00:00Z'), raw('v2.0.0', '2026-02-01T10:00:00Z')]);
  const first = mergeReleases([], page1);
  // A release was published between the two requests: v2.0.0 moved to page 2.
  const page2 = shownReleases([raw('v2.0.0', '2026-02-01T10:00:00Z'), raw('v1.0.0', '2026-01-01T10:00:00Z')]);
  const both = mergeReleases(first, page2);
  assert.deepEqual(both.map((r) => r.tag), ['v3.0.0', 'v2.0.0', 'v1.0.0']);
  assert.equal(both[0], first[0], 'the rendered release is not replaced');
  assert.equal(both[1], first[1]);
  // Pages in any order end up in the same order.
  assert.deepEqual(mergeReleases(page2, page1).map((r) => r.tag), ['v3.0.0', 'v2.0.0', 'v1.0.0']);
  assert.deepEqual(mergeReleases(null, null), []);
});

test('equal versions and tags that are no version fall back on the date', () => {
  const list = mergeReleases([], [
    rel('v1.0.3', '2026-01-26T16:08:32Z'),
    rel('v1.0.3-tauri', '2026-01-28T14:40:37Z'),
    rel('v2026.39', '2026-09-23T03:05:47Z'),
    rel('v2.4.1', '2026-09-19T16:49:30Z'),
  ]);
  assert.deepEqual(list.map((r) => r.tag), ['v2026.39', 'v2.4.1', 'v1.0.3-tauri', 'v1.0.3']);
});

// ── Months ──────────────────────────────────────────────────────────────────

test('the month is that of the user, not of UTC, also across the year boundary', () => {
  const nieuwjaar = '2026-12-31T23:30:00Z';
  assert.equal(monthKey(nieuwjaar, 'UTC'), '2026-12');
  assert.equal(monthKey(nieuwjaar, 'Europe/Amsterdam'), '2027-01');
  assert.equal(monthKey(nieuwjaar, 'America/Los_Angeles'), '2026-12');
  const ochtend = '2027-01-01T03:00:00Z';
  assert.equal(monthKey(ochtend, 'UTC'), '2027-01');
  assert.equal(monthKey(ochtend, 'America/Los_Angeles'), '2026-12');
  assert.equal(monthKey(ochtend, 'Pacific/Auckland'), '2027-01');
  // The end of a month inside a year.
  assert.equal(monthKey('2026-11-30T23:50:36Z', 'Europe/Amsterdam'), '2026-12');
  assert.equal(monthKey('2026-11-30T23:50:36Z', 'America/New_York'), '2026-11');
  assert.equal(monthKey('', 'UTC'), null);
  assert.equal(monthKey('not a date', 'UTC'), null);
  assert.equal(monthKey(null), null);
});

test('the month name follows the language of the app', () => {
  const iso = '2026-12-03T13:22:07Z';
  assert.equal(monthLabel(iso, 'en', 'UTC'), 'December 2026');
  assert.equal(monthLabel(iso, 'nl', 'UTC'), 'December 2026');
  assert.equal(monthLabel('2026-03-03T13:22:07Z', 'nl', 'UTC'), 'Maart 2026');
  assert.equal(monthLabel('2026-03-03T13:22:07Z', 'de', 'UTC'), 'März 2026');
  // The same moment, another month for someone further east.
  assert.equal(monthLabel('2026-12-31T23:30:00Z', 'en', 'Europe/Amsterdam'), 'January 2027');
  // The Gregorian month, also where the language has its own calendar: the
  // grouping is by that month.
  assert.match(monthLabel(iso, 'th', 'UTC'), /2026/);
  // An unknown language does not take the month line away.
  assert.equal(monthLabel(iso, 'xx-not-a-language-tag-', 'UTC'), 'December 2026');
  assert.equal(monthLabel('', 'en', 'UTC'), '');
});

// ── Counting ────────────────────────────────────────────────────────────────

const DOWNLOADS = [
  '### Downloads',
  '- **Windows (System)**: Download the `*_x64-setup.exe` installer',
  '- **macOS**: Download the `.dmg` file',
  '',
  '### Features',
  '- PDF viewing and navigation',
  '- Text selection and search',
  '- Session restore',
].join('\n');

test('an English body: top-level bullets count, downloads and the standard feature list do not', () => {
  const body = [
    "### What's New in v2026.49.1",
    '',
    '**Viewing and navigation**',
    '- Zoom buttons in the status bar.',
    '- Previous and next view.',
    '  - with Alt+Left',
    '  - and Alt+Right',
    '',
    '**Fixes**',
    '- The feedback form remembers your name.',
    '',
    DOWNLOADS,
    '',
    '<!-- openaec-memory-at-rest -->',
    '### OpenAEC Linux',
    '',
    '- Memory at rest: 377 MiB',
  ].join('\n');
  const n = countNotes(body);
  assert.equal(n.total, 3);
  assert.deepEqual(n.items.map((i) => i.kind), [null, null, 'fix']);
  // A fixes section says what the rest is.
  assert.equal(n.split, true);
  assert.equal(n.fixes, 1);
  assert.equal(n.added, 2);
});

test('a release with only the standard text lists nothing', () => {
  const body = `### What's New in v2026.48.8\n\nFree, open-source PDF annotation editor built with Tauri.\n\n${DOWNLOADS}`;
  assert.deepEqual(countNotes(body), { items: [], total: 0, fixes: 0, added: 0, split: false });
  assert.equal(countNotes('').total, 0);
  assert.equal(countNotes(null).total, 0);
});

test('a section "Features" with real news counts', () => {
  const n = countNotes('### Features\n- Poster print across several sheets.\n- Split lines at an intersection.');
  assert.equal(n.total, 2);
});

test('a body with a Dutch and an English half is counted once', () => {
  const body = [
    '## 🇳🇱 Nederlands',
    '',
    '### Wat is nieuw in v2026.46.0',
    '',
    '**Nieuw**',
    '- Documentgegevens bewerken.',
    '- Imperiale schalen.',
    '',
    '**Opgelost**',
    '- Pan-hand werkt weer.',
    '',
    '### Downloads',
    '- **Windows (systeem)**: download de installer',
    '',
    '---',
    '',
    '## 🇬🇧 English',
    '',
    "### What's New in v2026.46.0",
    '',
    '**New**',
    '- Edit document info.',
    '- Imperial scales.',
    '',
    '**Fixed**',
    '- The pan hand works again.',
    '',
    '### Downloads',
    '- **Windows (system)**: download the installer',
  ].join('\n');
  const n = countNotes(body);
  assert.equal(n.total, 3);
  assert.equal(n.added, 2);
  assert.equal(n.fixes, 1);
  assert.equal(n.split, true);
});

test('only a Dutch half: that half is counted, with its Dutch headings', () => {
  const n = countNotes('## Nieuw\n\n- Tekst vergelijken.\n\n## Opgelost\n\n- Miniaturen blijven niet meer leeg.\n- Afdrukken op A3.');
  assert.deepEqual([n.total, n.added, n.fixes, n.split], [3, 1, 2, true]);
});

test('kinds: every item under New, Improved or Fixed splits the count', () => {
  const body = [
    "### What's New in 2026.42.4",
    '',
    '**New**',
    '- **Page labels:** number pages your own way.',
    '',
    '**Improved**',
    '- Faster start.',
    '',
    '**Fixed: Android**',
    '- Saving to a document provider.',
    '',
    '**🐛 Bug fixes**',
    '- Garbled text.',
  ].join('\n');
  const n = countNotes(body);
  assert.deepEqual(n.items.map((i) => i.kind), ['added', 'added', 'fix', 'fix']);
  assert.deepEqual([n.total, n.added, n.fixes, n.split], [4, 2, 2, true]);
  // Only additions is a split too.
  assert.deepEqual(countNotes('**New**\n- One thing.'), {
    items: [{ key: 'one thing.', kind: 'added' }], total: 1, fixes: 0, added: 1, split: true,
  });
});

test('no split when the notes do not say what an item is', () => {
  // A plain list.
  const plat = countNotes("## What's new in 2026.48.2\n\n- Fills keep their colour. (#1201)\n- The tab bar hint follows the language. (#1203)");
  assert.deepEqual([plat.total, plat.split, plat.added, plat.fixes], [2, false, 0, 0]);
  // Headings by subject, no fixes section.
  const thema = countNotes('**Format tab**\n- One.\n\n**Startup**\n- Two.');
  assert.deepEqual([thema.total, thema.split], [2, false]);
  // Something that is neither new nor a fix.
  const weg = countNotes('**Fixed**\n- A crash on exit.\n\n**Removed**\n- The built-in assistant panel.');
  assert.deepEqual(weg.items.map((i) => i.kind), ['fix', 'other']);
  assert.deepEqual([weg.total, weg.split, weg.added, weg.fixes], [2, false, 0, 1]);
});

test('numbered bold paragraphs count; history and repeated sections do not', () => {
  const body = [
    "## What's new in Open PDF Studio 2026.48.29",
    '',
    '**1.** Drag a document tab into a new window.',
    '',
    '**2.** Attach a note to a revision cloud. (#1279)',
    '',
    '### Android upgrades',
    '',
    'Users upgrading from an earlier APK should export their data first.',
    '',
    '## Improvements included from version 2026.48.27',
    '',
    '**3.** Preserve vector snippets when flattening. (#1259, #1261)',
    '',
    '## Other changes since v2026.48.8',
    '',
    '**4.** Recover PDFs with blank generation fields. (#1250)',
    '',
    '## Four-month release history',
    '',
    'Previously integrated improvements.',
    '',
    '### July',
    '',
    '**5.** Navigate from the comments list.',
    '',
    '**6.** Draw consecutive concrete beams.',
    '',
    '[Commit history](https://example.org/compare)',
  ].join('\n');
  const n = countNotes(body);
  assert.deepEqual(n.items.map((i) => i.key), [
    'drag a document tab into a new window.',
    'attach a note to a revision cloud.',
    'recover pdfs with blank generation fields.',
  ]);
  assert.equal(n.split, false);
});

test('bold leads are items, remarks are not', () => {
  const body = [
    "### What's New in v2.0.0",
    '',
    '**AI link for everyone.** Settings > General now has a switch.',
    '',
    '**Vector snippet** — cut a detail from one PDF and paste it into another.',
    '',
    '**Note:** the macOS download follows later.',
    '',
    '**Full Changelog**: https://example.org/compare/v1...v2',
    '',
    'Also: every ribbon feature is reachable.',
  ].join('\n');
  assert.equal(countNotes(body).total, 2);
});

test('text inside a code block is not a list', () => {
  assert.equal(countNotes('- Real item.\n\n```\n- not an item\n- nor this\n```\n').total, 1);
});

// ── The statistic per month ─────────────────────────────────────────────────

test('releases and their items are counted per month, in the user\'s time', () => {
  const list = mergeReleases([], [
    rel('v3.1.0', '2027-01-02T09:00:00Z', '**New**\n- A.\n- B.\n\n**Fixed**\n- C.'),
    rel('v3.0.0', '2026-12-31T23:30:00Z', '**Fixed**\n- D.'),
    rel('v2.9.0', '2026-12-10T09:00:00Z', '**New**\n- E.'),
    rel('v2.8.0', '2026-12-01T00:20:00Z', "### What's New in v2.8.0\n\nFree, open-source PDF annotation editor."),
  ]);
  const utc = monthStats(list, { timeZone: 'UTC' });
  assert.deepEqual([...utc.keys()].sort(), ['2026-12', '2027-01']);
  assert.deepEqual(pick(utc.get('2026-12')), { releases: 3, total: 2, added: 1, fixes: 1, split: true, firstTag: 'v3.0.0' });
  assert.deepEqual(pick(utc.get('2027-01')), { releases: 1, total: 3, added: 2, fixes: 1, split: true, firstTag: 'v3.1.0' });

  // In Amsterdam v3.0.0 came out on 1 January.
  const ams = monthStats(list, { timeZone: 'Europe/Amsterdam' });
  assert.deepEqual(pick(ams.get('2026-12')), { releases: 2, total: 1, added: 1, fixes: 0, split: true, firstTag: 'v2.9.0' });
  assert.deepEqual(pick(ams.get('2027-01')), { releases: 2, total: 4, added: 2, fixes: 2, split: true, firstTag: 'v3.1.0' });

  // In Los Angeles v2.8.0 still belongs to November.
  const la = monthStats(list, { timeZone: 'America/Los_Angeles' });
  assert.deepEqual([...la.keys()].sort(), ['2026-11', '2026-12', '2027-01']);
  assert.deepEqual(pick(la.get('2026-11')), { releases: 1, total: 0, added: 0, fixes: 0, split: false, firstTag: 'v2.8.0' });
});

function pick(m) {
  const { releases, total, added, fixes, split, firstTag } = m;
  return { releases, total, added, fixes, split, firstTag };
}

test('one release that does not separate its fixes takes the split from the month', () => {
  const list = mergeReleases([], [
    rel('v2.2.0', '2026-11-20T09:00:00Z', '**New**\n- A.\n\n**Fixed**\n- B.'),
    rel('v2.1.0', '2026-11-10T09:00:00Z', '- C.\n- D.'),
    rel('v2.0.0', '2026-11-05T09:00:00Z', 'Free, open-source PDF annotation editor.'),
  ]);
  const m = monthStats(list, { timeZone: 'UTC' }).get('2026-11');
  assert.deepEqual(pick(m), { releases: 3, total: 4, added: 0, fixes: 0, split: false, firstTag: 'v2.2.0' });
});

test('an improvement that two releases of a month list counts once', () => {
  const list = mergeReleases([], [
    rel('v2.1.0', '2026-11-26T09:00:00Z', '**1.** New in this one.\n\n## Other changes since v2.0.0\n\n**2.** Recover PDFs with blank fields. (#1250)'),
    rel('v2.0.1', '2026-11-25T09:00:00Z', '**1.** Recover PDFs with blank fields. (#1250)\n\n**2.** Resize the panel.'),
  ]);
  assert.equal(monthStats(list, { timeZone: 'UTC' }).get('2026-11').total, 3);
});

test('the month line sits above the newest release of the month; the oldest loaded month waits for its numbers', () => {
  const list = mergeReleases([], [
    rel('v3.0.0', '2026-12-03T09:00:00Z', '- A.'),
    rel('v2.9.0', '2026-12-02T09:00:00Z', '- B.'),
    rel('v2.8.0', '2026-11-27T09:00:00Z', '- C.'),
    rel('v2.7.0', '2026-11-20T09:00:00Z', '- D.'),
  ]);
  const meer = monthHeadings(list, { timeZone: 'UTC', moreToLoad: true });
  assert.deepEqual([...meer.keys()], ['v2.8.0', 'v3.0.0']);
  assert.equal(meer.get('v3.0.0').complete, true);
  assert.equal(meer.get('v3.0.0').releases, 2);
  assert.equal(meer.get('v2.8.0').complete, false, 'the next page may hold more of November');
  const alles = monthHeadings(list, { timeZone: 'UTC', moreToLoad: false });
  assert.equal(alles.get('v2.8.0').complete, true);
  assert.equal(alles.get('v2.8.0').total, 2);
  assert.equal(monthHeadings([], { timeZone: 'UTC' }).size, 0);
});

// ── Long notes ──────────────────────────────────────────────────────────────

test('notes within the budget are shown whole', () => {
  assert.deepEqual(splitLongNotes('- short', 100), { head: '- short', rest: '' });
  assert.deepEqual(splitLongNotes('', 100), { head: '', rest: '' });
  assert.deepEqual(splitLongNotes(null), { head: '', rest: '' });
});

test('long notes stop at the last main section inside the budget', () => {
  const nieuw = `## What's new\n\n${'- An item of this release.\n'.repeat(30)}\n`;
  const historie = `## Release history\n\n### July\n\n${'- An older item.\n'.repeat(400)}`;
  const md = nieuw + historie;
  const { head, rest } = splitLongNotes(md, 2000);
  assert.equal(head, nieuw.trimEnd());
  assert.ok(rest.startsWith('## Release history'));
  assert.equal(head.length + rest.length <= md.length, true);
  assert.ok(md.endsWith(rest));
  // Also when this release itself has little to say.
  const kort = splitLongNotes(`## What's new\n\n- One fix.\n\n${historie}`, 2000);
  assert.equal(kort.head, "## What's new\n\n- One fix.");
  // Sub-headings are used when there is no second main heading.
  const sub = splitLongNotes(`### What's new\n\n- One.\n\n### History\n\n${'- An older item.\n'.repeat(400)}`, 2000);
  assert.equal(sub.head, "### What's new\n\n- One.");
});

test('long notes are never cut at their first heading', () => {
  const md = `This release follows 2026.39.\n\n### What's New in 2026.41\n\n${'- An item of this release, with some words.\n\n'.repeat(200)}`;
  const { head, rest } = splitLongNotes(md, 2000);
  assert.ok(head.includes('An item of this release'), 'more than the introduction is shown');
  assert.ok(head.length > 500 && head.length <= 2000);
  assert.ok(rest.length > 0);
});

test('long notes without a heading stop at a paragraph', () => {
  const md = `${'word '.repeat(200)}\n\n${'more '.repeat(600)}`;
  const { head, rest } = splitLongNotes(md, 1500);
  assert.equal(head, 'word '.repeat(200).trimEnd());
  assert.ok(rest.includes('more more'));
  // One unbroken block: nothing sensible to cut.
  assert.deepEqual(splitLongNotes('x'.repeat(5000), 1000), { head: 'x'.repeat(5000), rest: '' });
});
