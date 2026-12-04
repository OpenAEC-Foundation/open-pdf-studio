// The desktop window may only do what its capability allows. Full screen was
// asked for without the permission, so the button did nothing (#1310).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const lees = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const platform = lees('../js/core/platform.js');
const rechten = JSON.parse(lees('../src-tauri/capabilities/default.json')).permissions
  .map((p) => (typeof p === 'string' ? p : p.identifier));

// Window calls from the page and the permission each one needs.
const NODIG = {
  setFullscreen: 'core:window:allow-set-fullscreen',
  isFullscreen: 'core:window:allow-is-fullscreen',
};

for (const [aanroep, recht] of Object.entries(NODIG)) {
  test(`${aanroep} has its window permission`, () => {
    assert.ok(platform.includes(`getCurrentWindow().${aanroep}(`), `${aanroep} is still called`);
    assert.ok(rechten.includes(recht), `${recht} is missing in capabilities/default.json`);
  });
}
