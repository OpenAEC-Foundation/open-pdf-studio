// Print dialog (#1360), read from the source: the rules that keep every
// control in view and that start each print action at one copy and all
// pages. The dialog itself is exercised in a browser by
// scripts/test-print-dialog-browser.mjs; that scenario runs on one platform
// only, so the rules are also checked here.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const lees = (pad) => readFileSync(new URL(pad, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const dialog = lees('./PrintDialog.jsx');
const css = lees('../../../../styles/dialogs.css');

/** The declarations of the first rule with exactly this selector. */
function regel(selector) {
  const start = css.indexOf(`\n${selector} {`);
  assert.ok(start >= 0, `${selector} not found in dialogs.css`);
  return css.slice(start, css.indexOf('}', start));
}

test('the dialog is resizable and never larger than the window', () => {
  const r = regel('.print-dialog');
  assert.match(r, /resize:\s*both/);
  assert.match(r, /max-width:\s*calc\(100vw - \d+px\)/);
  assert.match(r, /max-height:\s*calc\(100vh - \d+px\)/);
  // A minimum that is itself capped by the window: on a small window the
  // minimum must not win from the maximum.
  assert.match(r, /min-width:\s*min\(\d+px, calc\(100vw - \d+px\)\)/);
  assert.match(r, /min-height:\s*min\(\d+px, calc\(100vh - \d+px\)\)/);
  assert.ok(Number(/\bwidth:\s*(\d+)px/.exec(r)[1]) >= 900, 'wider than the 820 pixels of before');
});

test('a long printer name cannot push the printer buttons out of the column', () => {
  // A fieldset is at least as wide as its content unless it is told otherwise.
  assert.match(regel('.print-group'), /min-width:\s*0/);
  assert.match(regel('.print-settings'), /min-width:\s*0/);
  // The settings column can shrink with the dialog and scrolls as a last resort.
  assert.match(regel('.print-body'), /min-height:\s*0/);
  assert.match(regel('.print-settings'), /overflow-y:\s*auto/);
});

test('the Pages field is always usable and chooses the custom range', () => {
  const veld = /<input\s+id="print-custom-pages"[\s\S]*?\/>/.exec(dialog)?.[0];
  assert.ok(veld, 'the Pages field');
  assert.doesNotMatch(veld, /disabled/, 'not disabled while another range is chosen');
  assert.match(veld, /onFocus=\{onCustomPagesFocus\}/);
  assert.match(veld, /onBlur=\{onCustomPagesBlur\}/);
  const focus = /function onCustomPagesFocus\(\) \{[\s\S]*?\n  \}/.exec(dialog)[0];
  assert.match(focus, /onRangeChange\('custom'\)/);
  const typen = /function onCustomPagesChange\(value\) \{[\s\S]*?\n  \}/.exec(dialog)[0];
  assert.match(typen, /setActiveRange\('custom'\)/);
});

test('copies and the page range are not written to the preferences', () => {
  const start = dialog.indexOf('state.preferences.printSettings = {');
  assert.ok(start >= 0);
  const bewaard = dialog.slice(start, dialog.indexOf('\n    };', start));
  for (const sleutel of ['copies', 'range', 'customPages']) {
    assert.doesNotMatch(bewaard, new RegExp(`^\\s*${sleutel}\\b`, 'm'), `${sleutel} is not remembered`);
  }
  // The other choices still are.
  for (const sleutel of ['printer', 'duplex', 'collate', 'subset', 'scaling', 'zoom', 'colorMode', 'perSheet']) {
    assert.match(bewaard, new RegExp(`^\\s*${sleutel}\\b`, 'm'), `${sleutel} is remembered`);
  }
});
