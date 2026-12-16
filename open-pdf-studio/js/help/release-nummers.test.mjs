import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  VENSTER, nummerRelease, nummerReeks, nummersVoorLijst, nummerMarkdown, nummersNaarHtml, zonderNummers,
} from './release-nummers.js';
import { countNotes } from './release-notes-overzicht.js';
import { renderMarkdown } from './release-notes.js';

const rel = (tag, ...items) => ({ tag, bodyMarkdown: `### What's New in ${tag}\n\n${items.map((i) => `- ${i}`).join('\n')}\n` });

test('one release counts on from the highest number', () => {
  const uit = nummerRelease(['a', 'b', 'c'], new Map(), 10);
  assert.deepEqual(uit.nummers, [11, 12, 13]);
  assert.equal(uit.hoogste, 13);
});

test('an item repeated from an earlier release keeps its number', () => {
  const uit = nummerRelease(['a', 'x', 'b'], new Map([['x', 4]]), 10);
  assert.deepEqual(uit.nummers, [11, 4, 12]);
  assert.equal(uit.hoogste, 12);
});

test('an item listed twice in one release has one number', () => {
  assert.deepEqual(nummerRelease(['a', 'a'], new Map(), 0).nummers, [1, 1]);
});

test('a series is numbered from 1, oldest first', () => {
  const reeks = nummerReeks([rel('v1.0.0', 'Open files', 'Print'), rel('v1.1.0', 'Print', 'Zoom')]);
  assert.deepEqual(reeks.numbers, { 'v1.0.0': [1, 2], 'v1.1.0': [2, 3] });
  assert.equal(reeks.highest, 3);
  assert.equal(reeks.through, 'v1.1.0');
});

test('a repeat is only spotted within the window of earlier releases', () => {
  const lijst = [rel('v1.0.0', 'Same thing')];
  for (let i = 1; i <= VENSTER; i++) lijst.push(rel(`v1.${i}.0`, `Other ${i}`));
  lijst.push(rel(`v1.${VENSTER + 1}.0`, 'Same thing'));
  const reeks = nummerReeks(lijst);
  assert.deepEqual(reeks.numbers[`v1.${VENSTER + 1}.0`], [VENSTER + 2]);
});

test('the window takes the numbers of known releases from the table', () => {
  const alle = [rel('v1.0.0', 'A', 'B'), rel('v1.1.0', 'C')];
  const tabel = nummerReeks(alle);
  const kaart = nummersVoorLijst([...alle].reverse(), tabel);
  assert.deepEqual(kaart.get('v1.0.0'), [1, 2]);
  assert.deepEqual(kaart.get('v1.1.0'), [3]);
});

test('a release newer than the table counts on, and the next table agrees', () => {
  const oud = [rel('v1.0.0', 'A', 'B'), rel('v1.1.0', 'C')];
  const nieuw = [rel('v1.2.0', 'C', 'D'), rel('v1.3.0', 'E')];
  const tabel = nummerReeks(oud);
  const kaart = nummersVoorLijst([...oud, ...nieuw].reverse(), tabel);
  assert.deepEqual(kaart.get('v1.2.0'), [3, 4]);
  assert.deepEqual(kaart.get('v1.3.0'), [5]);
  const volgende = nummerReeks([...oud, ...nieuw]);
  assert.deepEqual(volgende.numbers['v1.2.0'], kaart.get('v1.2.0'));
  assert.deepEqual(volgende.numbers['v1.3.0'], kaart.get('v1.3.0'));
});

test('a newer release gets no number when the list does not reach the table', () => {
  const tabel = nummerReeks([rel('v1.0.0', 'A')]);
  const kaart = nummersVoorLijst([rel('v1.5.0', 'Z')], tabel);
  assert.equal(kaart.has('v1.5.0'), false);
});

test('notes edited after the table was made show no numbers', () => {
  const tabel = nummerReeks([rel('v1.0.0', 'A', 'B')]);
  const kaart = nummersVoorLijst([rel('v1.0.0', 'A', 'B', 'C')], tabel);
  assert.equal(kaart.has('v1.0.0'), false);
});

test('without a table nothing is numbered', () => {
  assert.equal(nummersVoorLijst([rel('v1.0.0', 'A')], {}).size, 0);
  assert.equal(nummersVoorLijst([rel('v1.0.0', 'A')], null).size, 0);
});

test('the numbers land in front of each item and survive the markdown renderer', () => {
  const md = "### What's New\n\n**Viewing**\n- Zoom buttons\n- Split view\n\n**Fixes**\n- A crash\n";
  const html = nummersNaarHtml(renderMarkdown(nummerMarkdown(md, [7, 8, 9])));
  const gevonden = [...html.matchAll(/<span class="wn-nr">#(\d+)<\/span> (\w+)/g)].map((m) => `${m[1]} ${m[2]}`);
  assert.deepEqual(gevonden, ['7 Zoom', '8 Split', '9 A']);
  assert.ok(!/[\uE000\uE001]/.test(html));
});

test('a paragraph with a bold lead gets its number in front', () => {
  const md = '**Compare.** Two drawings on top of each other.\n\n**Print.** Tiles.\n';
  assert.equal(countNotes(md).total, 2);
  const html = nummersNaarHtml(renderMarkdown(nummerMarkdown(md, [1, 2])));
  assert.match(html, /<span class="wn-nr">#1<\/span> <strong>Compare\.<\/strong>/);
});

test('notes with another number of items than numbers stay as they are', () => {
  const md = '- One\n- Two\n';
  assert.equal(nummerMarkdown(md, [1]), md);
  assert.equal(nummerMarkdown(md, undefined), md);
  assert.equal(nummerMarkdown(md, []), md);
});

test('items in skipped sections get no number', () => {
  const md = '- Real item\n\n## Downloads\n- Windows installer\n';
  assert.equal(countNotes(md).total, 1);
  const uit = nummerMarkdown(md, [5]);
  assert.match(uit, /\uE0005\uE001 Real item/);
  assert.doesNotMatch(uit, /\uE000\d+\uE001 Windows/);
});

test('the markers can be taken out again', () => {
  const md = '- One\n- Two\n';
  assert.equal(zonderNummers(nummerMarkdown(md, [1, 2])), md);
});

test('the shipped table is consistent', async () => {
  const tabel = JSON.parse(await readFile(new URL('./release-nummers.generated.json', import.meta.url), 'utf8'));
  assert.equal(typeof tabel.through, 'string');
  assert.ok(tabel.through in tabel.numbers, 'the newest release of the table is in it');
  const alle = Object.values(tabel.numbers).flat();
  assert.ok(alle.every((n) => Number.isInteger(n) && n >= 1));
  assert.equal(Math.max(0, ...alle), tabel.highest);
  // Every number from 1 to the highest is used: nothing skipped.
  assert.equal(new Set(alle).size, tabel.highest);
});
