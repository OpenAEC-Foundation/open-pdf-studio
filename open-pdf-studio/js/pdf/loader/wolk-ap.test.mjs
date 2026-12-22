import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wolkStreekUitAp, wolkStreek } from './wolk-ap.js';

test('width and colour of the stroke in the appearance of a cloud (#1598)', () => {
  assert.deepEqual(wolkStreekUitAp(['1 0 0 RG 2 w 0 0 10 10 re S']), { breedte: 2, kleur: '#ff0000' });
  assert.equal(wolkStreekUitAp(['0 0 10 10 re f']), null);
  assert.equal(wolkStreekUitAp(['BT (S) Tj ET']), null);
  // The line may be in a form the appearance calls.
  assert.equal(wolkStreekUitAp(['/Fm0 Do', '0 0 1 RG 0 0 m 5 5 l h S']).kleur, '#0000ff');
});

test('only what the dictionary leaves open is taken from the appearance', () => {
  const ap = { breedte: 2, kleur: '#ff0000' };
  assert.deepEqual(wolkStreek({ borderWidth: 1 }, '#000000'), {});
  assert.deepEqual(wolkStreek({ borderWidth: 0, wolkApStreek: ap }, '#00ff00'), { lineWidth: 2, strokeColor: '#ff0000' });
  assert.deepEqual(wolkStreek({ borderWidth: 3, wolkApStreek: { ...ap, zonderC: true } }, '#000000'), { strokeColor: '#ff0000', color: '#ff0000' });
});
