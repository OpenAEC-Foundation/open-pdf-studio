// De streepstijl van een maat komt na opslaan en heropenen terug (#1374, deel 2).
// Het woordenboek van de lader: /BS met /D, zoals buildBorderStyle het schrijft.
import assert from 'node:assert/strict';
import test from 'node:test';
import { maatlijnUitBestand } from './maatlijn-uit-bestand.js';
import { mapBorderStyle } from './pdf-helpers.js';
import { LIJNTYPEN } from '../../annotations/line-types.js';

const annot = { color: [1, 0, 0], lineEndings: ['OpenArrow', 'OpenArrow'], borderStyle: { width: 1, style: 1 } };
const lees = (extra) => maatlijnUitBestand({ annot, extra: { lineCoords: [0, 0, 100, 0], ...extra }, convertPoint: (x, y) => [x, y] });

test('een maat met een gestreepte /BS wordt gestreept geladen, voor elk lijntype', () => {
  for (const t of LIJNTYPEN) {
    assert.equal(lees({ borderStyle: t.id }).borderStyle, t.id, t.id);
  }
});

test('een maat zonder streep laadt doorgetrokken, zoals voorheen', () => {
  assert.equal(lees({}).borderStyle, 'solid');
  assert.equal(lees({ borderStyle: undefined }).borderStyle, 'solid');
});

test('zonder eigen streepanalyse valt de lader terug op de stijl die pdf.js leest', () => {
  assert.equal(mapBorderStyle({ borderStyle: { style: 2 } }, {}), 'dashed');
});
