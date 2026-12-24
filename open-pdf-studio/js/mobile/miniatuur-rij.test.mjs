// De tekenrij van het paginaoverzicht (#1500).
import assert from 'node:assert/strict';
import test from 'node:test';
import { maakMiniatuurRij } from './miniatuur-rij.js';

const maak = () => {
  const open = [];
  const rij = maakMiniatuurRij((pagina) => new Promise((ok, fout) => open.push({ pagina, ok, fout })));
  return { open, rij };
};
const tik = () => new Promise((r) => setTimeout(r));

test('één tegelijk, en wat het laatst in beeld kwam gaat voor', async () => {
  const { open, rij } = maak();
  const een = rij.vraag(1); rij.vraag(2); rij.vraag(3);
  assert.deepEqual(open.map((o) => o.pagina), [1]);
  open[0].ok('beeld');
  assert.equal(await een, 'beeld');
  await tik();
  assert.deepEqual(open.map((o) => o.pagina), [1, 3]);
});

test('een pagina die uit beeld gaat, vervalt', async () => {
  const { open, rij } = maak();
  const een = rij.vraag(1); const twee = rij.vraag(2);
  rij.laatVallen(2); rij.laatVallen(1);
  assert.equal(await twee, null);
  open[0].ok('beeld');
  assert.equal(await een, null);
  assert.equal(open.length, 1);
});

test('een mislukte pagina houdt de rij niet op', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const { open, rij } = maak();
  const een = rij.vraag(1); const twee = rij.vraag(2);
  open[0].fout(new Error('kapot'));
  assert.equal(await een, null);
  await tik();
  open[1].ok('beeld');
  assert.equal(await twee, 'beeld');
});
