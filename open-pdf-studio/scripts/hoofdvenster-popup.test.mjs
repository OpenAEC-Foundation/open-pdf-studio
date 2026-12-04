// The main window is built in code, so it can answer window.open() with one
// blank pop-up (#1331). The pieces have to stay together: the window is not
// made from the configuration file as well, it is built first in setup, and
// the pop-up is not remembered by the window-state plugin.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const lees = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const lib = lees('../src-tauri/src/lib.rs');
const venster = lees('../src-tauri/src/hoofdvenster.rs');
const toestand = lees('../src-tauri/src/venstertoestand.rs');

test('the main window is made once: in code, not from the configuration file too', () => {
  assert.match(lib, /#\[cfg\(desktop\)\]\s*mod hoofdvenster;/);
  const uit = lib.indexOf('venster.create = false;');
  assert.ok(uit > 0, 'the configuration entry of "main" is switched off');
  assert.ok(lib.slice(uit - 200, uit).includes('venster.label == "main"'), 'only for the main window');
  assert.ok(lib.indexOf('startup_window::prepare(&mut context);') < uit, 'after the start-up preparation of that entry');
});

test('the main window is the first thing setup makes', () => {
  const setup = lib.indexOf('.setup(move |app| {');
  const maak = lib.indexOf('hoofdvenster::maak(app.handle())?;');
  assert.ok(setup > 0 && maak > setup, 'built in setup');
  const tussen = lib.slice(setup, maak);
  assert.ok(!/get_webview_window\("main"\)/.test(tussen), 'nothing asks for the window before it exists');
  assert.ok(tussen.split('\n').length < 8, 'first in setup');
});

test('only one blank pop-up is allowed, and it is built from the configuration of main', () => {
  assert.match(venster, /WebviewWindowBuilder::from_config\(app, &config\)/);
  assert.match(venster, /url\.as_str\(\) != "about:blank" \|\| handle\.get_webview_window\(POPUP_LABEL\)\.is_some\(\)/);
  assert.match(venster, /return NewWindowResponse::Deny;/);
  assert.match(venster, /\.decorations\(false\)/);
});

test('the pop-up keeps no remembered size or position', () => {
  assert.match(toestand, /\.with_denylist\(&\[crate::hoofdvenster::POPUP_LABEL\]\)/);
});

test('the pop-up can be resized by its edges, down to a minimum size (#1343)', () => {
  assert.match(venster, /\.resizable\(true\)/);
  assert.match(venster, /\.min_inner_size\(POPUP_MIN_BREEDTE, POPUP_MIN_HOOGTE\)/);
});
