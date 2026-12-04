// Typing the width of a door or window in a wall (#1363): the keys the
// buffer takes, the text of the field at the pointer, the second unit behind
// an unusually narrow width, and the messages of the tool in every language.
// The status bar shows one line of about a third of the window, so every
// message is short and starts with what matters.

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';

import {
  BREEDTE_EENHEDEN, magBreedteTeken, breedteLezer, breedteMetControle, SMALLE_OPENING_MM,
} from './opening-breedte-invoer.js';
import { leesBreedteMm } from './blad-conventie.js';

/** Type a text key by key; a refused key is left out, as in the app. */
function typ(tekst) {
  let buffer = '';
  const geweigerd = [];
  for (const key of tekst) {
    if (magBreedteTeken(buffer, key)) buffer += key; else geweigerd.push(key);
  }
  return { buffer, geweigerd };
}

test('every way of writing a width with a unit can be typed', () => {
  assert.deepEqual(BREEDTE_EENHEDEN, ['mm', 'cm', 'm', 'in', 'ft']);
  const gevallen = [
    ['72cm', 720], ['72 cm', 720], ['0.72m', 720], ['0,72 m', 720], ['720mm', 720], ['720', 720], ['72 CM', 720],
    ['36in', 914.4], ['36 in', 914.4], ['3ft', 914.4], ['3ft 6in', 1066.8], ['3ft6in', 1066.8],
    [`3'-0"`, 914.4], [`2'-8 1/2"`, 825.5], ['32"', 812.8], [`3'`, 914.4],
  ];
  for (const [tekst, mm] of gevallen) {
    const { buffer, geweigerd } = typ(tekst);
    assert.equal(buffer, tekst, `${tekst}: every key is taken`);
    assert.deepEqual(geweigerd, []);
    assert.equal(leesBreedteMm(buffer, false), mm, `${tekst} reads as ${mm} mm on a metric sheet`);
  }
});

test('a key that cannot follow is left to the app', () => {
  // A unit comes after a number: with nothing typed, letters stay shortcuts.
  for (const key of ['m', 'c', 'i', 'f', 'x', ' ', "'", '"', '/', '-']) {
    assert.equal(magBreedteTeken('', key), false, `"${key}" on an empty field`);
  }
  // Only the letters of a unit, and only as far as they spell one.
  assert.equal(magBreedteTeken('72', 'c'), true);
  assert.equal(magBreedteTeken('72c', 'm'), true);
  assert.equal(magBreedteTeken('72c', 'c'), false);
  assert.equal(magBreedteTeken('72cm', 'm'), false);
  assert.equal(magBreedteTeken('72mm', 'm'), false);
  assert.equal(magBreedteTeken('72', 'x'), false);
  assert.equal(magBreedteTeken('72', 'k'), false);
  assert.equal(magBreedteTeken(`3'`, 'f'), false, 'no unit after the foot sign');
  // One decimal sign per number; a comma is a decimal sign here.
  assert.equal(magBreedteTeken('0', ','), true);
  assert.equal(magBreedteTeken('0,7', ','), false);
  assert.equal(magBreedteTeken('0,7', '.'), false);
  assert.equal(magBreedteTeken('72cm', '.'), false);
  assert.equal(magBreedteTeken('3ft 6', '.'), true, 'the inches have their own decimal sign');
  // Keys that are not one character are never text.
  for (const key of ['Enter', 'Backspace', 'Shift', 'F2', '', null, undefined]) {
    assert.equal(magBreedteTeken('72', key), false, String(key));
  }
  // The coordinate signs of the line tools mean nothing in a width.
  for (const key of ['<', '=', '@', ';']) assert.equal(magBreedteTeken('72', key), false, key);
});

test('the field at the pointer shows the width with the unit it is read in', () => {
  const tekst = (breedte) => `Width: ${breedte}`;
  const metrisch = breedteLezer(() => false, tekst);
  assert.deepEqual(metrisch.read('72'), { valid: true, label: 'Width: 72 mm' }, 'a bare number is millimetres');
  assert.deepEqual(metrisch.read('72cm'), { valid: true, label: 'Width: 720 mm' });
  assert.deepEqual(metrisch.read('0,72m'), { valid: true, label: 'Width: 720 mm' });
  assert.deepEqual(metrisch.read('36in'), { valid: true, label: 'Width: 914.4 mm' });
  const imperiaal = breedteLezer(() => true, tekst);
  assert.deepEqual(imperiaal.read('32'), { valid: true, label: 'Width: 32"' }, 'a bare number is inches');
  assert.deepEqual(imperiaal.read(`2'-8"`), { valid: true, label: 'Width: 32"' });
  assert.deepEqual(imperiaal.read('3ft'), { valid: true, label: 'Width: 36"' });
  assert.deepEqual(imperiaal.read('32,5in'), { valid: true, label: 'Width: 32-1/2"' });
  // Half typed or nonsense: no label, the field marks the entry as unreadable.
  for (const half of ['72c', '72 c', '0', '7 2', `3'-6 3/`]) {
    assert.deepEqual(metrisch.read(half), { valid: false, label: '' }, half);
  }
  // The sheet under the pointer is asked at every read.
  let blad = false;
  const wisselend = breedteLezer(() => blad, tekst);
  assert.equal(wisselend.read('36').label, 'Width: 36 mm');
  blad = true;
  assert.equal(wisselend.read('36').label, 'Width: 36"');
  // Without a label function the width itself is the text.
  assert.equal(breedteLezer(() => false).read('90cm').label, '900 mm');
  assert.equal(metrisch.acceptsKey, magBreedteTeken);
});

test('an unusually narrow width is also named in a second unit', () => {
  assert.equal(SMALLE_OPENING_MM, 300);
  assert.equal(breedteMetControle(72, false), '72 mm (7.2 cm)', '72 typed for 72 cm on a sheet in millimetres');
  assert.equal(breedteMetControle(299.9, false), '299.9 mm (29.99 cm)');
  assert.equal(breedteMetControle(300, false), '300 mm');
  assert.equal(breedteMetControle(720, false), '720 mm');
  assert.equal(breedteMetControle(900, false), '900 mm');
  assert.equal(breedteMetControle(3 * 25.4, true), '3" (0.25 ft)', '3 typed for 3 feet on a sheet in feet');
  assert.equal(breedteMetControle(8 * 25.4, true), '8" (0.667 ft)');
  assert.equal(breedteMetControle(36 * 25.4, true), '36"');
  assert.equal(breedteMetControle(NaN, false), '');
});

// ── the tool and its messages ───────────────────────────────────────────

const bron = (pad) => readFileSync(new URL(pad, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const LOCALES = new URL('../i18n/locales/', import.meta.url);
const ribbon = (taal) => JSON.parse(readFileSync(new URL(`${taal}/ribbon.json`, LOCALES), 'utf8')).drawing;
const variabelen = (tekst) => [...new Set(tekst.match(/\{\{\w+\}\}/g) || [])].sort();

const SLEUTELS = [
  'wallOpeningHint', 'wallOpeningHintImperial', 'wallOpeningTyped', 'wallOpeningPointerDoor',
  'wallOpeningPointerWindow', 'wallOpeningBadWidth', 'wallOpeningNoWall', 'wallOpeningNoWalls',
  'wallOpeningOverlap', 'wallOpeningNoFit', 'wallOpeningNoFitNoScale', 'wallOpeningLayered', 'wallOpeningNoScale',
];

// What the variables become in the app, to measure a message as it is shown.
const INGEVULD = {
  width: '900 mm', example: '90cm', text: '72c', wallTool: 'Wall', tab: 'Drawing', calibrate: 'Calibrate',
};
const ingevuld = (tekst) => tekst.replace(/\{\{(\w+)\}\}/g, (_, naam) => INGEVULD[naam] ?? `{{${naam}}}`);

test('every language has the messages of the tool, with the same variables', () => {
  const en = ribbon('en');
  const talen = readdirSync(LOCALES);
  assert.ok(talen.length >= 40);
  for (const taal of talen) {
    const t = ribbon(taal);
    for (const k of SLEUTELS) {
      assert.ok(typeof t[k] === 'string' && t[k].trim(), `${taal} ${k} is missing`);
      assert.deepEqual(variabelen(t[k]), variabelen(en[k]), `${taal} ${k} has other variables`);
    }
  }
  const nl = ribbon('nl');
  for (const k of SLEUTELS) assert.notEqual(nl[k], en[k], `nl ${k} is translated`);
});

test('the messages say what to do: an existing wall, the Wall tool, the scale', () => {
  const en = ribbon('en');
  for (const k of ['wallOpeningHint', 'wallOpeningHintImperial']) {
    assert.match(en[k], /^Width \{\{width\}\}: click on an existing wall\./, k);
    assert.match(en[k], /type it \(e\.g\. \{\{example\}\}, bare number = (mm|inches)\) \+ Enter$/, k);
  }
  assert.match(en.wallOpeningHint, /bare number = mm/);
  assert.match(en.wallOpeningHintImperial, /bare number = inches/);
  assert.match(en.wallOpeningPointerDoor, /^Width \{\{width\}\}: click on a wall; the door swings to the side you click$/);
  assert.equal(en.wallOpeningPointerWindow, 'Width {{width}}: click on a wall');
  assert.match(en.wallOpeningNoWall, /^No wall here\. Click on a wall, or draw one first: \{\{wallTool\}\} tool on the \{\{tab\}\} tab$/);
  assert.match(en.wallOpeningNoWalls, /^This page has no walls yet\. Draw one first: \{\{wallTool\}\} tool on the \{\{tab\}\} tab$/);
  assert.match(en.wallOpeningNoScale, /^This page has no measurement scale\. Set it first: \{\{calibrate\}\} on the \{\{tab\}\} tab$/);
  assert.match(en.wallOpeningNoFitNoScale, /does not fit in this wall\. No scale set: use \{\{calibrate\}\} on the \{\{tab\}\} tab$/);
  assert.match(en.wallOpeningNoFit, /an opening of \{\{width\}\} does not fit/);
  assert.match(en.wallOpeningBadWidth, /^Not a width: \{\{text\}\}\. Type e\.g\. \{\{example\}\}/);
  assert.equal(en.wallOpeningTyped, 'Width: {{width}}');
  // The names the messages point to exist on the ribbon.
  const lint = JSON.parse(bron('../i18n/locales/en/ribbon.json'));
  assert.equal(lint.tabs.drawing, 'Drawing');
  assert.equal(lint.comment.calibrate, 'Calibrate');
  assert.equal(JSON.parse(bron('../i18n/locales/en/properties.json')).quantities.type.wall, 'Wall');
  const tab = bron('../solid/components/ribbon/DrawingTab.jsx');
  assert.match(tab, /id="dr-wall" title=\{tProperties\('quantities\.type\.wall'\)\}/, 'the Wall tool is on the Drawing tab');
  assert.match(tab, /id="btn-calibrate-scale"[\s\S]{0,200}label=\{t\('comment\.calibrate'\)/, 'and so is Calibrate');
});

test('the messages fit the status bar: short, and the point comes first', () => {
  // The message area is about a third of the window and shows one line: a
  // long text wraps and is cut off. 110 characters is one line on a full HD
  // window and two on a small one; three lines would show the middle one.
  for (const taal of ['en', 'nl']) {
    const t = ribbon(taal);
    for (const k of SLEUTELS) {
      const tekst = ingevuld(t[k]);
      assert.doesNotMatch(tekst, /\{\{/, `${taal} ${k}: every variable is known here`);
      assert.ok(tekst.length <= 110, `${taal} ${k} is ${tekst.length} characters: ${tekst}`);
    }
  }
  // The first 45 characters of the English texts carry the message.
  const en = ribbon('en');
  assert.match(ingevuld(en.wallOpeningHint).slice(0, 45), /Width 900 mm: click on an existing wall\./);
  assert.match(ingevuld(en.wallOpeningNoWall).slice(0, 45), /No wall here\. Click on a wall/);
  assert.match(ingevuld(en.wallOpeningNoWalls).slice(0, 45), /This page has no walls yet\. Draw one first/);
  assert.match(ingevuld(en.wallOpeningNoScale).slice(0, 45), /This page has no measurement scale\./);
});

test('the tool uses the shared rules and every message key', () => {
  const tool = bron('../tools/tools/wall-opening-tool.js');
  const en = ribbon('en');
  // Each message: the key exists and the fallback in the code is the English text.
  const paren = [...tool.matchAll(/\['drawing\.(wallOpening\w+)', '((?:[^'\\]|\\.)*)'\]/g)];
  assert.deepEqual(paren.map((m) => m[1]).sort(), SLEUTELS.filter((k) => k !== 'wallOpeningTyped').sort());
  for (const [, sleutel, tekst] of paren) {
    assert.equal(tekst.replace(/\\'/g, "'"), en[sleutel], `fallback of ${sleutel}`);
  }
  assert.match(tool, /i18next\.t\('drawing\.wallOpeningTyped', \{\s*ns: 'ribbon', defaultValue: 'Width: \{\{width\}\}', width,/);
  // The typed text is read by the one parser, and the buffer gets the reader of a width.
  assert.match(tool, /breedteLezer\(_imperial, /);
  assert.match(tool, /enterTypeLengthMode\(0, 0\);\s+setTypeLengthReader\(_widthReader\);/);
  // A click that hits no wall changes nothing and says why; without any wall on the page it says that.
  assert.match(tool, /if \(!hit\) \{ _refuse\('wall', kind\); return; \}/);
  assert.match(tool, /_refusal\(_pageHasWalls\(_page\(\)\) \? 'wall' : 'noWalls', kind\)/);
  assert.match(tool, /_refusal\(_hasScale\(\) \? 'outside' : 'outsideNoScale', kind,/);
  // A refusal is in the status bar and, in red, under the field at the pointer.
  assert.match(tool, /function _refusal\(code, kind, values = \{\}\) \{\s+_message\(code, values\);[\s\S]{0,120}setTypeLengthNote\(_lastMessage, \{ warn: true \}\);/);
  // The standing note: the width and where to click, or that the page has no walls.
  assert.match(tool, /_session\.walls = _pageHasWalls\(_page\(\)\);\s+if \(!_session\.walls\) \{ setTypeLengthNote\(_text\('noWalls'\), \{ warn: true \}\); return; \}/);
  assert.match(tool, /setTypeLengthNote\(_text\(kind === 'window' \? 'pointerWindow' : 'pointerDoor', \{\s+width: breedteMetControle\(_widthMm\(kind, imperial\), imperial\),/);
  // The names of the ribbon come from the translations of the ribbon itself.
  for (const naam of ["'quantities.type.wall', { ns: 'properties'", "'tabs.drawing'", "'comment.calibrate'"]) {
    assert.ok(tool.includes(naam), naam);
  }
  // Leaving the tool takes its note and its timer along.
  assert.match(tool, /onDeactivate\(\) \{[\s\S]{0,300}clearTimeout\(_noteTimer\);[\s\S]{0,80}exitTypeLengthMode\(\);/);
});

test('the field at the pointer shows the text of the tool instead of "len"', () => {
  const hud = bron('../solid/components/TypeLengthHUD.jsx');
  assert.match(hud, /case 'custom':\s+return \{ text: typeLengthLabel\(\), color: '#1c6dd0' \};/);
  // The other tools keep their texts.
  assert.match(hud, /case 'length':\s+return \{ text: 'len',/);
  assert.match(hud, /case 'polar':\s+return \{ text: '@d<θ',/);
  // The note of the tool hangs under the field, wraps and is red for a refusal.
  assert.match(hud, /<Show when=\{typeLengthNote\(\)\}>\s+<div\s+class="type-length-note"/);
  assert.match(hud, /'white-space': 'normal',/);
  assert.match(hud, /color: typeLengthNote\(\)\?\.warn \? '#c0382c' : '#444444',/);
  assert.match(hud, /\{typeLengthNote\(\)\?\.text\}/);
});
