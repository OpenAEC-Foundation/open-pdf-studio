// Start/Einde in het lint stelt ook de koppen van een maat of omtrek in (#1443).
import assert from 'node:assert/strict';
import test from 'node:test';
import { maatKoppen, maatKoppenVan, zetLijnkoppen } from './lijnkoppen.js';

test('a dimension and a perimeter have line endings of their own; an arrow keeps its path', () => {
  assert.equal(maatKoppen({ type: 'measureDistance' }), true);
  assert.equal(maatKoppen({ type: 'measurePerimeter' }), true);
  assert.equal(maatKoppen({ type: 'measureArea' }), false);
  assert.equal(maatKoppen(null), false);
  assert.equal(zetLijnkoppen({ type: 'measureDistance' }), false);
});

test('without own endings the ribbon shows the default of the type', () => {
  assert.deepEqual(maatKoppenVan({ type: 'measureDistance' }), { startHead: 'openCircle', endHead: 'openCircle' });
  assert.deepEqual(maatKoppenVan({ type: 'measurePerimeter' }), { startHead: 'none', endHead: 'open' });
  assert.deepEqual(maatKoppenVan({ type: 'measureDistance', startHead: 'diamond', endHead: 'none' }), { startHead: 'diamond', endHead: 'none' });
});
