// Borgt de leesbaarheid van de bladwijzerselectie (#1458): elke ingebouwde
// theme moet eigen bladwijzertokens hebben, de selectieachtergrond moet van de
// paneelachtergrond en de hoverkleur verschillen, en de selectierand moet
// minimaal 3:1 contrast halen (WCAG 2.1, non-text contrast).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const hier = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(hier, '../../..');
const themasPad = path.join(app, 'styles/themes.css');
const panelenPad = path.join(app, 'styles/panels.css');

const THEMES = ['default', 'light', 'dark', 'blue', 'amber-navy', 'warm-ember', 'highContrast'];
const TOKENS = [
  '--bookmark-hover-bg',
  '--bookmark-selected-bg',
  '--bookmark-selected-border',
  '--bookmark-current-bg',
];

const themasCss = fs.readFileSync(themasPad, 'utf8');
const panelenCss = fs.readFileSync(panelenPad, 'utf8');

// Leest het blok achter `[data-theme="naam"] {` tot de bijbehorende sluitende
// accolade, zodat geneste regels de grens niet verschuiven.
function themaBlok(naam) {
  const start = themasCss.indexOf(`[data-theme="${naam}"]`);
  assert.notEqual(start, -1, `theme ${naam} ontbreekt in themes.css`);
  const open = themasCss.indexOf('{', start);
  let diepte = 0;
  for (let i = open; i < themasCss.length; i += 1) {
    if (themasCss[i] === '{') diepte += 1;
    else if (themasCss[i] === '}') {
      diepte -= 1;
      if (diepte === 0) return themasCss.slice(open + 1, i);
    }
  }
  throw new Error(`theme ${naam} heeft geen sluitende accolade`);
}

function token(blok, naam) {
  const m = blok.match(new RegExp(`${naam}\\s*:\\s*([^;]+);`));
  return m ? m[1].trim().toLowerCase() : null;
}

function lum(hex) {
  const n = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4]
    .map((i) => parseInt(n.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const [hoog, laag] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hoog + 0.05) / (laag + 0.05);
}

// Geeft de inhoud van de eerste regel met exact deze selector, of null.
function regel(selector) {
  const i = panelenCss.indexOf(`${selector} {`);
  if (i === -1) return null;
  const eind = panelenCss.indexOf('}', i);
  return eind === -1 ? null : panelenCss.slice(i + selector.length + 2, eind);
}

test('elk ingebouwd theme verklaart de vier bladwijzertokens', () => {
  for (const naam of THEMES) {
    const blok = themaBlok(naam);
    for (const tok of TOKENS) {
      assert.ok(token(blok, tok), `theme ${naam} mist ${tok}`);
    }
  }
});

test('selectieachtergrond wijkt af van paneelachtergrond en hover', () => {
  for (const naam of THEMES) {
    const blok = themaBlok(naam);
    const geselecteerd = token(blok, '--bookmark-selected-bg');
    const paneel = token(blok, '--theme-panel-bg');
    const hover = token(blok, '--bookmark-hover-bg');
    assert.notEqual(geselecteerd, paneel, `theme ${naam}: selectie gelijk aan paneel`);
    assert.notEqual(geselecteerd, hover, `theme ${naam}: selectie gelijk aan hover`);
  }
});

test('selectierand haalt 3:1 tegen selectie en paneel', () => {
  for (const naam of THEMES) {
    const blok = themaBlok(naam);
    const rand = token(blok, '--bookmark-selected-border');
    const geselecteerd = token(blok, '--bookmark-selected-bg');
    const paneel = token(blok, '--theme-panel-bg');
    assert.ok(contrast(rand, geselecteerd) >= 3, `theme ${naam}: rand/selectie te laag`);
    assert.ok(contrast(rand, paneel) >= 3, `theme ${naam}: rand/paneel te laag`);
  }
});

test('panelen.css zet de selectieregel na de current-regel', () => {
  const selected = panelenCss.indexOf('.bookmark-item.selected {');
  const current = panelenCss.indexOf('.bookmark-item.current {');
  assert.notEqual(selected, -1, 'regel .bookmark-item.selected ontbreekt');
  assert.notEqual(current, -1, 'regel .bookmark-item.current ontbreekt');
  assert.ok(selected > current, 'selectie staat voor current en verliest de cascade');
});

test('panelen.css geeft de focusring en de focus-visible outline', () => {
  const focused = regel('.bookmark-item.focused');
  assert.ok(focused, 'regel .bookmark-item.focused ontbreekt');
  assert.match(focused, /outline\s*:/, 'focusring mist een outline');
  const focusVisible = regel('.bookmarks-container:focus-visible');
  assert.ok(focusVisible, 'regel .bookmarks-container:focus-visible ontbreekt');
  assert.match(focusVisible, /outline\s*:/, 'focus-visible mist een outline');
});

test('een rij die geselecteerd en zoektreffer is houdt beide strepen', () => {
  const combined = regel('.bookmark-item.selected.found');
  assert.ok(combined, 'regel .bookmark-item.selected.found ontbreekt');
  assert.match(combined, /inset\s+3px\s+0\s+0/, 'linker selectiestreep ontbreekt');
  assert.match(combined, /inset\s+-3px\s+0\s+0/, 'rechter zoekstreep ontbreekt');
});
