import assert from 'node:assert/strict';
import test from 'node:test';
import { vulKleurVan, zetVulKleur } from './vulkleur.js';
import { marksFromAnnotations } from '../pdf/redaction/marks.js';

test('a redaction mark shows and takes its own cover colour, used when it is applied (#1443)', () => {
  const mark = { id: 'a', type: 'redaction', page: 1, x: 10, y: 10, width: 40, height: 20, rotation: 30 };
  assert.equal(vulKleurVan(mark), '#000000');
  zetVulKleur(mark, '#ffffff');
  assert.equal(mark.overlayColor, '#ffffff');
  zetVulKleur(mark, null);
  assert.equal(vulKleurVan(mark), '#ffffff', 'a cover cannot be without a colour');
  assert.ok(!('fillColor' in mark));
  const { marks } = marksFromAnnotations([mark], () => ({ rotation: 0, cropBox: { x: 0, y: 0, width: 200, height: 200 } }));
  assert.deepEqual(marks[0].fill, [1, 1, 1]);
});

test('other types keep using fillColor', () => {
  const box = { type: 'box', fillColor: '#00ff00' };
  assert.equal(vulKleurVan(box), '#00ff00');
  zetVulKleur(box, null);
  assert.equal(box.fillColor, null);
});
