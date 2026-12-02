// The OpenAEC account by the standard of every OpenAEC tool.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_CLOUD, UITGELOGD, accountVan, initialen, korteNaam, omgevingUrl, aanmeldUrl, foutSleutel, toontAccount,
} from './account-model.js';

test('every tool signs in at the same cloud', () => {
  assert.equal(DEFAULT_CLOUD, 'https://cloud.open-aec.eu');
  assert.equal(UITGELOGD.signedIn, false);
});

test('the answer of the Rust side is made safe to show', () => {
  assert.deepEqual(accountVan(null), { ...UITGELOGD });
  assert.deepEqual(accountVan({ signedIn: false, cloud: 'http://localhost:8000' }).cloud, 'http://localhost:8000');
  const a = accountVan({ signedIn: true, name: ' Sam de Vries ', email: 'sam@example.org',
    environments: [{ host: '3bm', soort: 'klant' }, { host: '' }, null, { host: 'demo.example.org' }], cloud: DEFAULT_CLOUD });
  assert.equal(a.name, 'Sam de Vries');
  assert.deepEqual(a.environments, [{ host: '3bm', soort: 'klant' }, { host: 'demo.example.org', soort: null }]);
  assert.equal(accountVan({ signedIn: true }).cloud, DEFAULT_CLOUD);
});

test('initials and the short name', () => {
  assert.equal(initialen({ name: 'Maarten de Vries' }), 'MV');
  assert.equal(initialen({ name: 'Sam' }), 'SA');
  assert.equal(initialen({ email: 'sam@example.org' }), 'S');
  assert.equal(initialen({}), '?');
  assert.equal(korteNaam({ name: 'Maarten de Vries' }), 'Maarten');
  assert.equal(korteNaam({ email: 'sam@example.org' }), 'sam@example.org');
  assert.equal(korteNaam(null), '');
});

test('the address of an environment and of the sign-up page', () => {
  assert.equal(omgevingUrl({ cloud: DEFAULT_CLOUD }, '3bm'), 'https://3bm.cloud.open-aec.eu');
  assert.equal(omgevingUrl({ cloud: 'http://localhost:8000' }, 'demo'), 'http://demo.localhost:8000');
  assert.equal(omgevingUrl({ cloud: DEFAULT_CLOUD }, 'werk.example.org'), 'https://werk.example.org');
  assert.equal(aanmeldUrl({ cloud: DEFAULT_CLOUD }), 'https://cloud.open-aec.eu/aanmelden');
  assert.equal(aanmeldUrl({ cloud: 'http://localhost:8000/' }), 'http://localhost:8000/aanmelden');
  assert.equal(aanmeldUrl(null), 'https://cloud.open-aec.eu/aanmelden');
});

test('every error code has its sentence', () => {
  assert.equal(foutSleutel('cancelled'), 'errorCancelled');
  assert.equal(foutSleutel('timeout'), 'errorTimeout');
  assert.equal(foutSleutel('port_in_use'), 'errorPort');
  assert.equal(foutSleutel('access_denied'), 'errorDenied');
  assert.equal(foutSleutel('offline: dns'), 'errorOffline');
  assert.equal(foutSleutel('credential store: locked'), 'errorStore');
  assert.equal(foutSleutel('anything else'), 'errorGeneric');
  const en = JSON.parse(readFileSync(new URL('../i18n/locales/en/common.json', import.meta.url), 'utf8')).account;
  for (const s of ['errorCancelled', 'errorTimeout', 'errorPort', 'errorDenied', 'errorOffline', 'errorStore', 'errorGeneric',
    'title', 'signIn', 'signOut', 'noAccount', 'createAccount', 'statusSignedIn', 'statusSignedOut', 'openCloud']) {
    assert.ok(en[s], `text ${s}`);
  }
});

test('only the desktop app shows the account button', () => {
  assert.equal(toontAccount({ inTauri: true, mobiel: false, gehost: false }), true);
  assert.equal(toontAccount({ inTauri: false, mobiel: false, gehost: false }), false, 'the browser version');
  assert.equal(toontAccount({ inTauri: true, mobiel: true, gehost: false }), false, 'the mobile app');
  assert.equal(toontAccount({ inTauri: true, mobiel: false, gehost: true }), false, 'inside a host');
});

test('the Rust side takes the shared crate and registers the standard commands', () => {
  const lib = readFileSync(new URL('../../src-tauri/src/lib.rs', import.meta.url), 'utf8');
  for (const c of ['account_status', 'account_sign_in', 'account_cancel', 'account_sign_out', 'account_access_token']) {
    assert.ok(lib.includes(`account::${c},`), c);
  }
  assert.ok(lib.includes('.manage(account::AccountState::default())'));
  const cargo = readFileSync(new URL('../../src-tauri/Cargo.toml', import.meta.url), 'utf8');
  assert.match(cargo, /openaec-account = \{ path = "\.\.\/\.\.\/openaec-account" \}/);
});

test('Save in the SuperCloud is in the File menu, greyed out as coming soon', () => {
  const menu = readFileSync(new URL('../solid/components/app-menu/AppMenu.jsx', import.meta.url), 'utf8');
  assert.match(menu, /id="menu-save-supercloud"/);
  assert.match(menu, /binnenkort=\{SUPERCLOUD_OPSLAG_AAN \? undefined : t\('comingSoon'\)\}/);
  assert.match(menu, /<Show when=\{heeftAccount\(\)\}>/);
  const model = readFileSync(new URL('./account-model.js', import.meta.url), 'utf8');
  assert.match(model, /export const SUPERCLOUD_OPSLAG_AAN = false;/);
  for (const taal of ['en', 'nl']) {
    const d = JSON.parse(readFileSync(new URL(`../i18n/locales/${taal}/appMenu.json`, import.meta.url), 'utf8'));
    assert.ok(d.saveSuperCloud && d.comingSoon, taal);
  }
});
