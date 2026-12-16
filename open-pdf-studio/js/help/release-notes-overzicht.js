// The list behind the "What's new" window: which releases are shown, how
// pages of releases are merged, which month a release belongs to, and the
// monthly statistic.
//
// The statistic is counted from the release notes themselves, so it needs no
// extra request and works from the cache. A wrong number is worse than none:
// whatever the notes do not say clearly is left out.
//
// Pure: no DOM, no app state, no network.

import { parseBilingualBody } from './release-notes.js';
import { notesVoorTaal } from './release-notes-keuze.js';

// ── Versions ────────────────────────────────────────────────────────────────

/**
 * "v2026.49.2", "2026.39" (no patch) or "1.0.3-tauri" as three numbers, null
 * when the tag is not a version (the rolling "nightly" tag).
 */
export function versionParts(tag) {
  const m = /^v?(\d+)\.(\d+)(?:\.(\d+))?(?![\d.])/i.exec(String(tag || '').trim());
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3] || 0)];
}

/** >0 when a is newer than b, <0 when older, 0 when equal or not comparable. */
export function compareTags(a, b) {
  const pa = versionParts(a);
  const pb = versionParts(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

/**
 * A version the user has not seen yet: newer than the version they came from
 * and not newer than the one that runs now. Without a known previous version
 * nothing is marked.
 */
export function isNewSince(tag, sinceVersion, currentVersion) {
  if (!versionParts(tag) || !versionParts(sinceVersion)) return false;
  if (compareTags(tag, sinceVersion) <= 0) return false;
  return !versionParts(currentVersion) || compareTags(tag, currentVersion) <= 0;
}

/** A published version that is newer than the one that runs now. */
export function isNewerThanInstalled(tag, currentVersion) {
  return !!versionParts(tag) && !!versionParts(currentVersion) && compareTags(tag, currentVersion) > 0;
}

// ── Which releases, in which order ──────────────────────────────────────────

/** The rolling interim build: a pre-release that is replaced every night. */
export function isNightly(raw) {
  return /nightly/i.test(String(raw?.tag_name || ''));
}

/**
 * From one page of the GitHub list to the releases the window shows. Drafts
 * and the nightly build never; other pre-releases only for someone who runs a
 * pre-release.
 */
export function shownReleases(rawList, { currentIsPrerelease = false } = {}) {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .filter((r) => r && r.tag_name && !r.draft && !isNightly(r))
    .filter((r) => currentIsPrerelease || !r.prerelease)
    .map((r) => ({
      tag: r.tag_name,
      name: r.name || r.tag_name,
      publishedAt: r.published_at || '',
      bodyMarkdown: r.body || '',
      prerelease: !!r.prerelease,
    }));
}

function newestFirst(a, b) {
  const cmp = compareTags(b.tag, a.tag);
  if (cmp !== 0) return cmp;
  return (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0);
}

/**
 * Add a page to the list. A release that is already there keeps its object
 * (the window keeps its rendered notes), a release that shifted from one page
 * to the next appears once.
 */
export function mergeReleases(existing, incoming) {
  const byTag = new Map();
  for (const r of existing || []) if (r && r.tag && !byTag.has(r.tag)) byTag.set(r.tag, r);
  for (const r of incoming || []) if (r && r.tag && !byTag.has(r.tag)) byTag.set(r.tag, r);
  return [...byTag.values()].sort(newestFirst);
}

// ── Months ──────────────────────────────────────────────────────────────────

const formatters = new Map();
function formatter(locale, options) {
  const key = JSON.stringify([locale, options]);
  if (!formatters.has(key)) {
    let f;
    try {
      f = new Intl.DateTimeFormat(locale, options);
    } catch {
      // An unknown language tag or time zone: the month is still worth showing.
      try {
        f = new Intl.DateTimeFormat('en', options);
      } catch {
        f = new Intl.DateTimeFormat('en', { ...options, timeZone: undefined });
      }
    }
    formatters.set(key, f);
  }
  return formatters.get(key);
}

/**
 * The calendar month of a publication moment, in the user's own time (or in
 * `timeZone`). A release of 31 December 23:30 UTC belongs to January for
 * someone in Amsterdam. "2026-12", or null without a usable date.
 */
export function monthKey(iso, timeZone) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return null;
  const parts = formatter('en-US', { year: 'numeric', month: 'numeric', calendar: 'gregory', timeZone }).formatToParts(d);
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  if (!year || !month) return null;
  return `${year}-${String(month).padStart(2, '0')}`;
}

/** "December 2026" in the language of the app, starting with a capital. */
export function monthLabel(iso, locale = 'en', timeZone) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return '';
  const text = formatter(locale || 'en', { year: 'numeric', month: 'long', calendar: 'gregory', timeZone }).format(d);
  return text.charAt(0).toLocaleUpperCase() + text.slice(1);
}

// ── Counting the notes ──────────────────────────────────────────────────────

// Sections that are not about what changed in this release.
const SKIPPED_SECTION = [
  /^downloads?\b/,
  /^install(ation|ing|atie|eren)?\b/,
  /^verification\b/,
  /^verificatie\b/,
  /^openaec linux\b/,
  /^known (issues|problems)\b/,
  /^bekende problemen\b/,
  /^(note|notes|let op)$/,
  /\brelease history\b/,
  /\breleasegeschiedenis\b/,
  // Listed again from an earlier version: counted with that version.
  /^improvements included from\b/,
];

// The standard feature list that the release workflow puts under every
// release. A section "Features" with other items is real news.
const STANDARD_FEATURES_HEADING = /^(features|functies)$/;
const STANDARD_FEATURES_FIRST = /^pdf('s)? (viewing and navigation|bekijken en navigeren)$/;

const FIX_SECTION = /^(fix(ed|es)?|bug ?fix(es)?|bugs|opgelost|opgeloste (fouten|problemen)|herstel(d)?)\b/;
const ADDED_SECTION = /^(new|nieuw|added|toegevoegd|improved|improvements|verbeterd|verbeteringen|changed|gewijzigd|faster|sneller|performance|prestaties)\b/;
// Listed, but neither an addition nor a fix.
const OTHER_SECTION = /^(removed|verwijderd|deprecated|cleanup|clean-up|maintenance|onderhoud)\b/;

/** Heading text without emphasis marks, emoji and case. */
function plainHeading(text) {
  return String(text)
    .replace(/[*_`]/g, '')
    .replace(/[^\p{L}\p{N}\s'.:&/-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function sectionKind(heading) {
  if (FIX_SECTION.test(heading)) return 'fix';
  if (ADDED_SECTION.test(heading)) return 'added';
  if (OTHER_SECTION.test(heading)) return 'other';
  return null;
}

/** The same improvement in two releases is recognised by its text. */
function itemKey(text) {
  return String(text)
    .replace(/^\*\*\d+[.)]\*\*\s*/, '')
    .replace(/\(\s*(issue\s+)?#\d+(\s*,\s*#\d+)*\s*\)/gi, '')
    .replace(/[*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * The improvements and fixes that the notes of one release list: top-level
 * bullets and numbered items, and paragraphs that open with a bold lead
 * ("**1.** ...", "**Vector snippet.** ...", "**Compare** - ..."). Downloads,
 * the standard feature list and history sections do not count. In a body with
 * a Dutch and an English half one half is counted.
 *
 * `kind` is 'fix', 'added' or 'other' for an item under a heading that says
 * so ("Fixed", "New", "Improved", "Removed"), null under any other heading.
 * `split` says whether the release separates fixes from the rest: every item
 * has a kind, or the release has a fixes section and so everything outside it
 * is new or improved. A release that also lists something else (removed,
 * maintenance) is not split.
 *
 * @param {string} bodyMarkdown
 * @returns {{items: Array<{key:string, kind:('fix'|'added'|'other'|null)}>, total:number, fixes:number, added:number, split:boolean}}
 */
export function countNotes(bodyMarkdown) {
  const items = scanNotes(notesVoorTaal(parseBilingualBody(bodyMarkdown), 'en'))
    .map(({ key, kind }) => ({ key, kind }));
  const fixes = items.filter((it) => it.kind === 'fix').length;
  const other = items.some((it) => it.kind === 'other');
  const allKnown = items.every((it) => it.kind !== null);
  const split = items.length > 0 && !other && (allKnown || fixes > 0);
  return { items, total: items.length, fixes, added: split ? items.length - fixes : 0, split };
}

/**
 * The items of notes in one language, each with the line it starts on and
 * the column where its own text begins. Code blocks and comments are blanked,
 * not removed, so `line` counts in the text as given (a line end may be
 * "\r\n"). See countNotes for what counts as an item.
 *
 * @param {string} notes
 * @returns {Array<{key:string, kind:('fix'|'added'|'other'|null), line:number, at:number}>}
 */
export function scanNotes(notes) {
  const blank = (m) => m.replace(/[^\n]/g, '');
  const text = String(notes || '')
    .replace(/\r/g, '')
    .replace(/```[\s\S]*?```/g, blank)
    .replace(/<!--[\s\S]*?-->/g, blank);
  const lines = text.split('\n');
  const stack = []; // open sections: { level, skipped, kind }
  const items = [];
  let previousBlank = true;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) { previousBlank = true; continue; }

    const hash = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    const bold = hash ? null : /^\*\*([^*]+)\*\*:?\s*$/.exec(line);
    if (hash || bold) {
      const level = hash ? hash[1].length : 7;
      const heading = plainHeading(hash ? hash[2] : bold[1]);
      while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
      const parent = stack[stack.length - 1];
      let skipped = !!parent?.skipped || SKIPPED_SECTION.some((re) => re.test(heading));
      if (!skipped && STANDARD_FEATURES_HEADING.test(heading)) {
        const next = lines.slice(i + 1).find((l) => l.trim());
        const first = /^ ?[-*+]\s+(.+)$/.exec(next || '');
        skipped = !!first && STANDARD_FEATURES_FIRST.test(plainHeading(first[1]));
      }
      stack.push({ level, skipped, kind: sectionKind(heading) || parent?.kind || null });
      previousBlank = true;
      continue;
    }

    const section = stack[stack.length - 1];
    const bullet = /^ ?[-*+]\s+(\S.*)$/.exec(line) || /^ ?\d+[.)]\s+(\S.*)$/.exec(line);
    // "**Note:** ..." and "**Full Changelog**: ..." are remarks, not items.
    const lead = !bullet && previousBlank ? /^(\*\*[^*]*[^*:]\*\*\s+[^\s:].*)$/.exec(line) : null;
    previousBlank = false;
    const found = bullet || lead;
    if (!found || section?.skipped) continue;
    const key = itemKey(found[1]);
    if (!key) continue;
    items.push({ key, kind: section?.kind || null, line: i, at: line.length - found[1].length });
  }
  return items;
}

/**
 * The statistic per calendar month over the releases that are loaded:
 * how many releases were published, and how many improvements and fixes
 * their notes list. An improvement that two releases of one month both list
 * counts once.
 *
 * `split` is true when every release of the month separates its fixes, so
 * `added` and `fixes` can be shown; otherwise only `total` means something.
 *
 * @param {Array<{tag:string, publishedAt:string, bodyMarkdown:string}>} releases
 * @param {{timeZone?: string}} [opts]
 * @returns {Map<string, {key:string, iso:string, firstTag:string, releases:number, total:number, added:number, fixes:number, split:boolean}>}
 */
export function monthStats(releases, { timeZone } = {}) {
  const months = new Map();
  // Oldest first, so a repeated improvement belongs to the release that
  // listed it first. The list itself is newest first.
  const oldestFirst = [...(releases || [])].reverse();
  for (const rel of oldestFirst) {
    const key = monthKey(rel.publishedAt, timeZone);
    if (!key) continue;
    let m = months.get(key);
    if (!m) {
      m = { key, iso: rel.publishedAt, firstTag: rel.tag, releases: 0, total: 0, added: 0, fixes: 0, split: true, seen: new Set() };
      months.set(key, m);
    }
    m.releases += 1;
    // The newest release of the month carries the month line in the window.
    m.firstTag = rel.tag;
    const notes = countNotes(rel.bodyMarkdown);
    if (notes.total > 0 && !notes.split) m.split = false;
    for (const it of notes.items) {
      if (m.seen.has(it.key)) continue;
      m.seen.add(it.key);
      m.total += 1;
      if (it.kind === 'fix') m.fixes += 1;
    }
  }
  for (const m of months.values()) {
    m.split = m.split && m.total > 0;
    m.added = m.split ? m.total - m.fixes : 0;
    if (!m.split) m.fixes = 0;
    delete m.seen;
  }
  return months;
}

/**
 * The month line above the newest release of each month. The oldest loaded
 * month is not complete while older pages can still follow: it gets its name
 * but no numbers.
 *
 * @returns {Map<string, {key:string, iso:string, complete:boolean, releases:number, total:number, added:number, fixes:number, split:boolean}>} by release tag
 */
export function monthHeadings(releases, { timeZone, moreToLoad = false } = {}) {
  const stats = monthStats(releases, { timeZone });
  const list = releases || [];
  let oldestKey = null;
  for (let i = list.length - 1; i >= 0 && !oldestKey; i--) oldestKey = monthKey(list[i].publishedAt, timeZone);
  const byTag = new Map();
  for (const m of stats.values()) {
    byTag.set(m.firstTag, { ...m, complete: !(moreToLoad && m.key === oldestKey) });
  }
  return byTag;
}

// ── Long notes ──────────────────────────────────────────────────────────────

/**
 * Notes that run to many screens are shown up to a section boundary, with the
 * rest behind a button, so the versions below stay within reach. The cut is
 * at the last main heading inside the budget (never the first heading of the
 * notes: that would leave only an introduction), else at a paragraph.
 *
 * @returns {{head: string, rest: string}} `rest` is '' when nothing is held back
 */
export function splitLongNotes(markdown, budget = 6000) {
  const md = String(markdown || '');
  if (md.length <= budget) return { head: md, rest: '' };
  const lastMatch = (re, after) => {
    let at = -1;
    for (const m of md.matchAll(re)) {
      if (m.index > budget) break;
      if (m.index > after) at = m.index;
    }
    return at;
  };
  const firstHeading = md.search(/^#{1,6}\s/m);
  let cut = -1;
  if (firstHeading >= 0) {
    cut = lastMatch(/^#{1,2}\s/gm, firstHeading);
    if (cut < 0) cut = lastMatch(/^#{1,6}\s/gm, firstHeading);
  }
  if (cut < 0) cut = lastMatch(/\n\s*\n/g, Math.floor(budget / 4));
  if (cut < 0) return { head: md, rest: '' };
  return { head: md.slice(0, cut).trimEnd(), rest: md.slice(cut) };
}
