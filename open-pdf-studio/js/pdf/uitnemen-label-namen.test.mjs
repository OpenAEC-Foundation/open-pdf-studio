// Uitgenomen pagina's en gesplitste delen krijgen de naam van het paginalabel (#1470).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  labelNaamVoorPaginas, bestandsnamenVoorUittreksels, bestandsnamenVoorDelen, vulPatroon,
} from './splits-logica.js';

const labels = ['S101 - Ground floor', '2', 'S103: Roof/Sections?', 'CON', 'S101 - Ground floor', 'x'.repeat(300), '7', 'A.  '];
const terugval = () => 'plan_extracted';

test('one page with its own label is named after it', () => {
  assert.equal(labelNaamVoorPaginas(labels, [1]), 'S101 - Ground floor');
});

test('a page whose label is just its number gives no label name', () => {
  assert.equal(labelNaamVoorPaginas(labels, [2]), null);
  assert.equal(labelNaamVoorPaginas(labels, [7]), null);
  assert.equal(labelNaamVoorPaginas(null, [1]), null);
  assert.equal(labelNaamVoorPaginas([], [1]), null);
});

test('several pages use the first and the last label', () => {
  assert.equal(labelNaamVoorPaginas(labels, [1, 2, 3]), 'S101 - Ground floor - S103: Roof/Sections?');
  assert.equal(labelNaamVoorPaginas(labels, [1, 5]), 'S101 - Ground floor');
});

test('file names: forbidden characters, reserved names, trailing dots, long labels', () => {
  const namen = bestandsnamenVoorUittreksels([[3], [4], [6], [8]], { labels, terugval });
  assert.equal(namen[0], 'S103_ Roof_Sections_.pdf');
  assert.equal(namen[1], '_CON.pdf');
  assert.ok(namen[2].length <= 120 + 4 && namen[2].endsWith('.pdf'));
  assert.equal(namen[3], 'A.pdf');
});

test('no own label: the fallback name as before', () => {
  assert.deepEqual(bestandsnamenVoorUittreksels([[2]], { labels, terugval }), ['plan_extracted.pdf']);
  assert.deepEqual(bestandsnamenVoorUittreksels([[1]], { labels: null, terugval }), ['plan_extracted.pdf']);
});

test('the same label twice in one run gets a number', () => {
  assert.deepEqual(bestandsnamenVoorUittreksels([[1], [5], [1]], { labels, terugval }), [
    'S101 - Ground floor.pdf', 'S101 - Ground floor (2).pdf', 'S101 - Ground floor (3).pdf',
  ]);
});

test('split: {label} in the pattern; page number(s) without an own label', () => {
  const delen = [{ start: 1, eind: 1 }, { start: 2, eind: 2 }, { start: 2, eind: 3 }];
  const namen = bestandsnamenVoorDelen(delen, { patroon: '{label}', naam: 'plan.pdf', labels });
  assert.deepEqual(namen, ['S101 - Ground floor.pdf', '2.pdf', '2 - S103_ Roof_Sections_.pdf']);
  assert.equal(vulPatroon('{label}', { naam: 'p', n: 1, aantal: 1, start: 4, eind: 6 }), '4-6');
});

test('split: patterns without {label} are unchanged', () => {
  assert.deepEqual(bestandsnamenVoorDelen([{ start: 1, eind: 2 }], { patroon: '{name}-{n}', naam: 'plan.pdf', labels }), ['plan-1.pdf']);
});
