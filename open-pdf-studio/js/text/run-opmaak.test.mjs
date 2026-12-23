// Opmaak op een deel van de tekst bij PDF-tekst bewerken (#1621).
//   node --test js/text/run-opmaak.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { zetOpmaak, heeftOveral, omvatAlles, runVeld, runsNaarHtml, isAfwijkendeRun } from './run-opmaak.js';
import { normalizeRuns, opmaakGewijzigd, splitRunsIntoSegments } from './text-edit-appearance.js';
import { parseEditorDom } from './editor-dom-parse.js';

const regels = [[{ text: 'first line here', bold: false, italic: false }], [{ text: 'second line', bold: false, italic: false }]];
const woord = { start: { line: 0, offset: 6 }, end: { line: 0, offset: 10 } };

test('vet op één woord laat de rest van het blok ongemoeid', () => {
  const uit = zetOpmaak(regels, woord, 'bold', true);
  assert.deepEqual(uit[0].map(r => [r.text, r.bold]), [['first ', false], ['line', true], [' here', false]]);
  assert.deepEqual(uit[1].map(r => [r.text, r.bold]), [['second line', false]]);
  assert.equal(heeftOveral(uit, woord, 'bold'), true);
  assert.equal(heeftOveral(uit, { start: { line: 0, offset: 0 }, end: { line: 0, offset: 10 } }, 'bold'), false);
  assert.deepEqual(zetOpmaak(uit, woord, 'bold', false)[0].map(r => r.text), ['first line here']);
});

test('grootte, lettertype, kleur en strepen per run, over regels heen', () => {
  const bereik = { start: { line: 0, offset: 11 }, end: { line: 1, offset: 6 } };
  let uit = zetOpmaak(regels, bereik, 'size', 18);
  uit = zetOpmaak(uit, bereik, 'font', 'TimesRoman');
  uit = zetOpmaak(uit, bereik, 'underline', true);
  uit = zetOpmaak(uit, bereik, 'color', '#ff0000');
  const stijl = { text: 'here', bold: false, italic: false, color: '#ff0000', underline: true, size: 18, font: 'TimesRoman' };
  assert.deepEqual(uit[0].at(-1), stijl);
  assert.deepEqual(uit[1][0], { ...stijl, text: 'second' });
  assert.equal(uit[1][1].size, undefined);
  assert.equal(isAfwijkendeRun(uit[1][0], false, false), true);
  assert.equal(isAfwijkendeRun(uit[1][1], false, false), false);
});

test('omvatAlles en het run-veld per paneeleigenschap', () => {
  assert.equal(omvatAlles(regels, { start: { line: 0, offset: 0 }, end: { line: 1, offset: 11 } }), true);
  assert.equal(omvatAlles(regels, woord), false);
  assert.equal(runVeld('textFontSize'), 'size');
  assert.equal(runVeld('textColor'), 'color');
  assert.equal(runVeld('rotation'), null);
});

test('size en font overleven samenvoegen, vergelijken en splitsen op tabs', () => {
  const runs = [{ text: 'a\tb', bold: false, italic: false, size: 18, font: 'Courier', underline: true, strikethrough: true }];
  assert.equal(normalizeRuns(runs)[0].size, 18);
  assert.equal(opmaakGewijzigd(runs, [{ text: 'a\tb', underline: true, strikethrough: true }]), true);
  const segmenten = splitRunsIntoSegments(runs, 2);
  assert.deepEqual(segmenten[1], [{ text: 'b', bold: false, italic: false, underline: true, strikethrough: true, size: 18, font: 'Courier' }]);
});

test('de editor-HTML draagt grootte en lettertype terug naar de parser', () => {
  const html = runsNaarHtml([{ text: 'x', size: 18, font: 'Courier' }], { pxPerPt: 2 });
  assert.match(html, /data-run-size="18" style="font-size: 36px"/);
  assert.match(html, /data-run-font="Courier"/);
  // Nagebootste DOM: een span met beide gegevens.
  const tekst = { nodeType: 3, data: 'x' };
  const span = {
    nodeType: 1, tagName: 'SPAN', childNodes: [tekst], style: {},
    getAttribute: (n) => ({ 'data-run-size': '18', 'data-run-font': 'Courier' }[n] ?? null),
  };
  assert.deepEqual(parseEditorDom({ childNodes: [span] })[0], [{ text: 'x', bold: false, italic: false, size: 18, font: 'Courier' }]);
});
