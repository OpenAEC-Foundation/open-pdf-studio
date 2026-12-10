import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ONBEKENDE_SLEUTEL, isOnbekendeSleutel, versieUitFout, meldOnbekendeSleutel } from './update-sleutel.js';

const fout = `${ONBEKENDE_SLEUTEL}: version 2027.3.1 is signed with a key this version does not trust`;

test('recognises the unknown key error as a string and as an Error', () => {
  assert.equal(isOnbekendeSleutel(fout), true);
  assert.equal(isOnbekendeSleutel(new Error(fout)), true);
  assert.equal(isOnbekendeSleutel('error sending request'), false);
  assert.equal(isOnbekendeSleutel(null), false);
});

test('reads the announced version from the error', () => {
  assert.equal(versieUitFout(fout), '2027.3.1');
  assert.equal(versieUitFout(new Error(fout)), '2027.3.1');
  assert.equal(versieUitFout('something else'), '');
});

test('a silent check tells the user once per version, an asked check always', () => {
  assert.equal(meldOnbekendeSleutel({ silent: false, versie: '2027.3.1', alGemeld: '2027.3.1' }), true);
  assert.equal(meldOnbekendeSleutel({ silent: true, versie: '2027.3.1', alGemeld: '' }), true);
  assert.equal(meldOnbekendeSleutel({ silent: true, versie: '2027.3.1', alGemeld: '2027.3.1' }), false);
  assert.equal(meldOnbekendeSleutel({ silent: true, versie: '2027.3.2', alGemeld: '2027.3.1' }), true);
});

test('the marker is the same in the backend', async () => {
  const rs = await readFile(new URL('../../../src-tauri/src/updater_controle.rs', import.meta.url), 'utf8');
  assert.ok(rs.includes(`"${ONBEKENDE_SLEUTEL}"`));
  assert.ok(/version \{\} is signed/.test(rs), 'the backend error names the version the way versieUitFout reads it');
});

test('the updater configs of both Windows variants trust the same keys', async () => {
  // The extra keys are compiled in from one file, so both installers get the
  // same list; every entry must be a string and the list may be empty.
  const keys = JSON.parse(await readFile(new URL('../../../src-tauri/updater-trusted-keys.json', import.meta.url), 'utf8'));
  assert.ok(Array.isArray(keys.keys));
  for (const k of keys.keys) assert.equal(typeof k, 'string');
  const config = JSON.parse(await readFile(new URL('../../../src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
  assert.ok(config.plugins.updater.pubkey.length > 40);
  assert.ok(!keys.keys.includes(config.plugins.updater.pubkey), 'the configured key is trusted already and need not be listed again');
});

test('the update check goes through the trusted check, not the plugin check', async () => {
  const js = await readFile(new URL('./updater.js', import.meta.url), 'utf8');
  assert.ok(js.includes("invoke('check_update_trusted')"));
  assert.ok(!/\bcheck\(\)/.test(js), 'no direct call of the plugin check is left');
});
