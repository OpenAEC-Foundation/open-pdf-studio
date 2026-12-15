// A running number for every improvement in the release notes.
//
// Every item the notes list (see countNotes in release-notes-overzicht.js)
// gets a number that counts on from the very first release: "#1630" is the
// 1630th improvement or fix of the app. An item that a release repeats from
// one of the releases just before it keeps the number it already had.
//
// Where the numbers come from:
// - release-nummers.generated.json holds the numbers of every release that
//   existed when it was made (scripts/genereer-release-nummers.mjs, run at a
//   version bump). Those numbers never change again, also when the app is
//   offline or has loaded only the first page of releases.
// - A release newer than that table is numbered on the spot, counting on from
//   the highest number in the table, with the same rule the script uses. The
//   next table then holds the same numbers.
//
// A wrong number is worse than none: a release whose notes no longer have as
// many items as the table says (edited afterwards) shows no numbers, and so
// does a newer release when the list does not reach back to the table.
//
// Pure: no DOM, no app state, no network.

import { compareTags, countNotes, scanNotes } from './release-notes-overzicht.js';

/** How many earlier releases an item is compared with to spot a repeat. */
export const VENSTER = 20;

const OPEN = '\uE000';
const SLUIT = '\uE001';

/**
 * Number the items of one release.
 * @param {string[]} keys      the item keys of the release, in order
 * @param {Map<string, number>} bekend  key -> number of the releases just before it
 * @param {number} hoogste     the highest number given so far
 * @returns {{nummers: number[], hoogste: number, eigen: Map<string, number>}}
 */
export function nummerRelease(keys, bekend, hoogste) {
  const eigen = new Map();
  const nummers = [];
  let top = hoogste;
  for (const key of keys) {
    let nr = eigen.get(key) ?? bekend.get(key);
    if (nr === undefined) nr = ++top;
    eigen.set(key, nr);
    nummers.push(nr);
  }
  return { nummers, hoogste: top, eigen };
}

function samen(venster) {
  const alle = new Map();
  for (const m of venster) for (const [k, v] of m) alle.set(k, v);
  return alle;
}

/**
 * Number a whole series of releases, oldest first.
 * @param {Array<{tag:string, bodyMarkdown:string}>} oudsteEerst
 * @returns {{numbers: Record<string, number[]>, highest: number, through: string}}
 */
export function nummerReeks(oudsteEerst) {
  const numbers = {};
  const venster = [];
  let hoogste = 0;
  let through = '';
  for (const rel of oudsteEerst || []) {
    const keys = countNotes(rel.bodyMarkdown).items.map((it) => it.key);
    const uit = nummerRelease(keys, samen(venster), hoogste);
    numbers[rel.tag] = uit.nummers;
    hoogste = uit.hoogste;
    through = rel.tag;
    venster.push(uit.eigen);
    if (venster.length > VENSTER) venster.shift();
  }
  return { numbers, highest: hoogste, through };
}

/**
 * The numbers of the releases in the window.
 * @param {Array<{tag:string, bodyMarkdown:string}>} releases  as loaded, newest first
 * @param {{numbers?: Record<string, number[]>, highest?: number, through?: string}} tabel
 * @returns {Map<string, number[]>} only the releases that can be numbered with certainty
 */
export function nummersVoorLijst(releases, tabel) {
  const uit = new Map();
  const numbers = tabel?.numbers || {};
  const through = tabel?.through || '';
  if (!through) return uit;
  const oudsteEerst = [...(releases || [])].reverse();
  const venster = [];
  const nieuwer = [];
  let raaktTabel = false;
  for (const rel of oudsteEerst) {
    const vast = numbers[rel.tag];
    if (vast) {
      raaktTabel = true;
      const keys = countNotes(rel.bodyMarkdown).items.map((it) => it.key);
      // Notes edited after the table was made: no numbers, and no part in
      // spotting repeats.
      if (keys.length !== vast.length) continue;
      uit.set(rel.tag, vast);
      venster.push(new Map(keys.map((k, i) => [k, vast[i]])));
      if (venster.length > VENSTER) venster.shift();
    } else if (compareTags(rel.tag, through) > 0) {
      nieuwer.push(rel);
    }
  }
  // Newer releases count on from the table. That only holds when the list
  // reaches back to a release of the table: then none is missing in between.
  if (!raaktTabel) return uit;
  let hoogste = Number(tabel.highest) || 0;
  for (const rel of nieuwer) {
    const keys = countNotes(rel.bodyMarkdown).items.map((it) => it.key);
    const stap = nummerRelease(keys, samen(venster), hoogste);
    uit.set(rel.tag, stap.nummers);
    hoogste = stap.hoogste;
    venster.push(stap.eigen);
    if (venster.length > VENSTER) venster.shift();
  }
  return uit;
}

/**
 * Put a marker with its number in front of every item of the notes that are
 * shown. The notes are returned unchanged when they do not have exactly as
 * many items as there are numbers (another language half, for instance).
 * @param {string} markdown
 * @param {number[]|undefined} nummers
 */
export function nummerMarkdown(markdown, nummers) {
  const md = String(markdown || '');
  if (!Array.isArray(nummers) || !nummers.length) return md;
  const items = scanNotes(md);
  if (items.length !== nummers.length) return md;
  const lines = md.replace(/\r/g, '').split('\n');
  items.forEach((it, i) => {
    const line = lines[it.line];
    lines[it.line] = `${line.slice(0, it.at)}${OPEN}${nummers[i]}${SLUIT} ${line.slice(it.at)}`;
  });
  return lines.join('\n');
}

/** Turn the markers into the small number labels, after the markdown is rendered. */
export function nummersNaarHtml(html) {
  return String(html || '').replace(
    new RegExp(`${OPEN}(\\d+)${SLUIT}`, 'g'),
    '<span class="wn-nr">#$1</span>'
  );
}

/** Notes without markers, for text that must not carry them. */
export function zonderNummers(tekst) {
  return String(tekst || '').replace(new RegExp(`${OPEN}\\d+${SLUIT} ?`, 'g'), '');
}
