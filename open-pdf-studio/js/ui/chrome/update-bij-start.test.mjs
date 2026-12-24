// Checking for updates at startup (#1276): opt-in, quiet, and within the rules
// for managed installations, Flatpak and portable copies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { zoekUpdateBijStart } from './update-bij-start.js';

const lees = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const basis = (extra) => ({
  mag: async () => true, vanBuiten: async () => false, draagbaar: async () => false,
  controleer: async () => ({ version: '2027.1.0' }), onbekendeSleutel: () => null,
  overgeslagen: () => null, ...extra,
});

test('a newer version gives a notice, a portable copy its own kind', async () => {
  assert.deepEqual(await zoekUpdateBijStart(basis()), { versie: '2027.1.0', soort: 'eigen', update: { version: '2027.1.0' } });
  assert.equal((await zoekUpdateBijStart(basis({ draagbaar: async () => true }))).soort, 'draagbaar');
});

test('nothing new, offline or a skipped version: silence', async () => {
  assert.equal(await zoekUpdateBijStart(basis({ controleer: async () => null })), null);
  assert.equal(await zoekUpdateBijStart(basis({ controleer: async () => { throw new Error('offline'); } })), null);
  assert.equal(await zoekUpdateBijStart(basis({ overgeslagen: () => '2027.1.0' })), null);
});

test('managed installation and Flatpak: no request at all', async () => {
  let gevraagd = 0;
  const controleer = async () => { gevraagd++; return { version: '2027.1.0' }; };
  assert.equal(await zoekUpdateBijStart(basis({ controleer, mag: async () => false })), null);
  assert.equal(await zoekUpdateBijStart(basis({ controleer, vanBuiten: async () => true })), null);
  assert.equal(gevraagd, 0);
});

test('an update with an unknown key leads to the download page', async () => {
  const v = basis({ controleer: async () => { throw new Error('key'); }, onbekendeSleutel: () => '2027.2.0' });
  assert.deepEqual(await zoekUpdateBijStart(v), { versie: '2027.2.0', soort: 'download', update: null });
});

test('off by default, only with the preference, and without a window', () => {
  assert.match(lees('../../core/constants.ts'), /checkUpdatesOnStartup: false,/);
  assert.match(lees('../../main.js'), /state\.preferences\.checkUpdatesOnStartup === true && taakToegestaan\('update-bij-start', rol\)/);
  const bron = lees('./updater.js');
  const start = bron.indexOf('export async function checkForUpdatesAtStartup');
  assert.ok(start > 0);
  const romp = bron.slice(start, bron.indexOf('\n}', start));
  assert.doesNotMatch(romp, /openDialog|\bask\b|message\(/);
});
