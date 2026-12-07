// The mouse wheel: scroll or zoom, and Ctrl turns it round (#1313, #1337, #1338).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { wielModus, wielVoorkeuren, isTekening, wielZoomt, wielZoomtBij, volgCtrlToets, ctrlIngedrukt } from './wiel-beleid.js';

test('the setting comes from two preferences, the older one unchanged', () => {
  assert.equal(wielModus({}), 'scroll');
  assert.equal(wielModus({ wheelZoomWithoutCtrl: true }), 'zoom');
  assert.equal(wielModus({ wheelAutoZoom: true }), 'auto');
  assert.equal(wielModus({ wheelAutoZoom: true, wheelZoomWithoutCtrl: true }), 'auto');
  for (const m of ['scroll', 'zoom', 'auto']) assert.equal(wielModus(wielVoorkeuren(m)), m);
});

test('Ctrl always does the opposite of the plain wheel', () => {
  for (const modus of ['scroll', 'zoom']) {
    const zonder = wielZoomt({ ctrl: false, modus });
    const met = wielZoomt({ ctrl: true, modus });
    assert.notEqual(zonder, met, modus);
  }
  assert.equal(wielZoomt({ ctrl: false, modus: 'scroll' }), false);
  assert.equal(wielZoomt({ ctrl: true, modus: 'scroll' }), true);
  // #1338: with "zoom" on, Ctrl+wheel scrolls through a text document.
  assert.equal(wielZoomt({ ctrl: false, modus: 'zoom' }), true);
  assert.equal(wielZoomt({ ctrl: true, modus: 'zoom' }), false);
});

test('automatic: zoom on a drawing, scroll in a text document, Ctrl turns it round', () => {
  assert.equal(wielZoomt({ ctrl: false, modus: 'auto', tekening: true }), true);
  assert.equal(wielZoomt({ ctrl: false, modus: 'auto', tekening: false }), false);
  assert.equal(wielZoomt({ ctrl: true, modus: 'auto', tekening: true }), false);
  assert.equal(wielZoomt({ ctrl: true, modus: 'auto', tekening: false }), true);
});

test('a touchpad pinch always zooms', () => {
  for (const modus of ['scroll', 'zoom', 'auto']) {
    assert.equal(wielZoomt({ ctrl: true, ctrlIngedrukt: false, modus, tekening: false }), true, modus);
  }
});

test('which pages are drawings', () => {
  assert.equal(isTekening({ breedte: 595, hoogte: 842 }), false, 'A4 portrait');
  assert.equal(isTekening({ breedte: 612, hoogte: 792 }), false, 'Letter');
  assert.equal(isTekening({ breedte: 420, hoogte: 595 }), false, 'A5');
  assert.equal(isTekening({ breedte: 842, hoogte: 595 }), true, 'A4 landscape');
  assert.equal(isTekening({ breedte: 842, hoogte: 1191 }), true, 'A3 portrait');
  assert.equal(isTekening({ breedte: 3370, hoogte: 2384 }), true, 'A0 landscape');
  assert.equal(isTekening(null), false, 'unknown');
});

test('the Ctrl key is followed, so Ctrl+wheel and a pinch differ', () => {
  assert.equal(ctrlIngedrukt(), true, 'without following, every Ctrl counts as held');
  const luisteraars = {};
  volgCtrlToets({ addEventListener: (n, f) => { luisteraars[n] = f; } });
  assert.equal(ctrlIngedrukt(), false);
  luisteraars.keydown({ ctrlKey: true });
  assert.equal(ctrlIngedrukt(), true);
  assert.equal(wielZoomtBij({ ctrlKey: true }, { wheelZoomWithoutCtrl: true }, { breedte: 595, hoogte: 842 }), false, 'Ctrl held: scroll');
  luisteraars.keyup({ ctrlKey: false });
  assert.equal(wielZoomtBij({ ctrlKey: true }, { wheelZoomWithoutCtrl: true }, { breedte: 595, hoogte: 842 }), true, 'pinch: zoom');
  luisteraars.keydown({ metaKey: true });
  luisteraars.blur();
  assert.equal(ctrlIngedrukt(), false, 'leaving the window lets go');
});

test('every wheel handler over a page asks the same rule', () => {
  for (const pad of ['../../ui/setup/navigation-events.js', '../../pdf/split-view/split-view.js', '../../solid/components/compare/CompareView.jsx']) {
    const bron = readFileSync(new URL(pad, import.meta.url), 'utf8');
    assert.match(bron, /wielZoomtBij\(/, pad);
    assert.doesNotMatch(bron, /e\.ctrlKey \|\| e\.metaKey \|\| (!!)?state\.preferences\??\.wheelZoomWithoutCtrl/, pad);
  }
});

test('a horizontal wheel pans sideways in every setting, a pinch still zooms (#1405)', () => {
  const maat = { breedte: 842, hoogte: 595 };
  // The Ctrl key is followed by now (earlier test) and not held.
  assert.equal(ctrlIngedrukt(), false);
  for (const v of [{}, { wheelZoomWithoutCtrl: true }, { wheelAutoZoom: true }]) {
    assert.equal(wielZoomtBij({ deltaX: 40, deltaY: 0 }, v, maat), false, JSON.stringify(v));
    assert.equal(wielZoomtBij({ deltaX: -40, deltaY: 3 }, v, maat), false, JSON.stringify(v));
  }
  // Vertical or diagonal-vertical keeps the setting.
  assert.equal(wielZoomtBij({ deltaX: 0, deltaY: 40 }, { wheelZoomWithoutCtrl: true }, maat), true);
  assert.equal(wielZoomtBij({ deltaX: 10, deltaY: 40 }, { wheelZoomWithoutCtrl: true }, maat), true);
  assert.equal(wielZoomtBij({ deltaX: 10, deltaY: 10 }, { wheelZoomWithoutCtrl: true }, maat), true, 'equal: not horizontal');
  // A pinch with a sideways component still zooms.
  assert.equal(wielZoomtBij({ ctrlKey: true, deltaX: 40, deltaY: 0 }, {}, maat), true);
});
