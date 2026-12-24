// De markeerstand en de lade van de mobiele weergave (#593, #1501): elk
// gereedschap bestaat, elk label bestaat in alle talen, en pen en stift houden
// elk hun eigen stijl.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';

import {
  BREEDTES, KLEUREN, MARKEER_GEREEDSCHAPPEN, PENSOORTEN, huidigePen, kiesPen, stijlSleutels,
} from './markeerstijl.js';
import { DEFAULT_PREFERENCES } from '../core/constants.ts';

const bron = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const LOCALES = new URL('../i18n/locales/', import.meta.url);
const talen = readdirSync(LOCALES);
const json = (taal, ns) => JSON.parse(readFileSync(new URL(`${taal}/${ns}.json`, LOCALES), 'utf8'));
const waarde = (obj, sleutel) => sleutel.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);

test('elk mobiel gereedschap staat in het gereedschapsregister', () => {
  const register = bron('../tools/tools/index.js');
  for (const { tool } of MARKEER_GEREEDSCHAPPEN) {
    assert.match(register, new RegExp(`registerTool\\('${tool}',`), `${tool} is geen geregistreerd gereedschap`);
  }
});

test('geen dubbele gereedschappen in het menu', () => {
  const namen = MARKEER_GEREEDSCHAPPEN.map((g) => g.id);
  assert.equal(new Set(namen).size, namen.length);
});

test('elk label is vertaald in alle 40 talen', () => {
  assert.equal(talen.length, 40);
  for (const taal of talen) {
    const ribbon = json(taal, 'ribbon');
    for (const { label } of MARKEER_GEREEDSCHAPPEN) {
      const [ns, sleutel] = label.split(':');
      const tekst = waarde(json(taal, ns), sleutel);
      assert.equal(typeof tekst, 'string', `${taal}: ${label} ontbreekt`);
      assert.ok(tekst.trim().length > 0, `${taal}: ${label} is leeg`);
    }
    for (const sleutel of ['help.about']) {
      assert.ok(waarde(ribbon, sleutel), `${taal}: ribbon.${sleutel} ontbreekt`);
    }
    const common = json(taal, 'common');
    for (const sleutel of ['sendFeedback', 'preferences', 'open', 'save', 'saveAs']) {
      assert.ok(common[sleutel], `${taal}: common.${sleutel} ontbreekt`);
    }
  }
});

test('MobileApp verstuurt geen events waar niemand naar luistert', () => {
  const mobiel = bron('../solid/MobileApp.jsx');
  // 'set-tool', 'save-document', 'print-document', 'show-about': nooit
  // opgevangen, dus elke knop erachter deed niets.
  assert.doesNotMatch(mobiel, /dispatchEvent\(/);
  assert.match(mobiel, /savePDF\(\)/);
  assert.match(mobiel, /savePDFAs\(\)/);
});

test('feedback en "over" zijn op mobiel bereikbaar (#593)', () => {
  const mobiel = bron('../solid/MobileApp.jsx');
  assert.match(mobiel, /openDialog\('feedback'\)/);
  assert.match(mobiel, /openDialog\('about'\)/);
  // Zonder DialogHost opent openDialog() niets.
  assert.match(mobiel, /<DialogHost \/>/);
  // Dezelfde gastregel als de titelbalk van het bureaublad (#548).
  assert.match(mobiel, /knopUit\('send-feedback', \{ inTauri: isTauri\(\) \}\)/);
  const host = bron('../solid/components/DialogHost.jsx');
  assert.match(host, /'feedback': FeedbackDialog,/);
  assert.match(host, /'about': AboutDialog,/);
});

test('de onderbalk schuift zijwaarts, met knoppen die een vinger raakt (#1504)', () => {
  const css = bron('../../styles/mobile.css');
  const regel = (selector) => {
    const i = css.indexOf(`${selector} {`);
    assert.notEqual(i, -1, selector);
    return css.slice(i, css.indexOf('}', i));
  };
  assert.match(regel('.mobile-toolbar-btn'), /flex: 0 0 44px;/);
  assert.match(regel('.mobile-toolbar-content'), /min-width: 0;/);
  assert.match(regel('.mobile-toolbar-content'), /overflow-x: auto;/);
});

test('pen en stift bewaren elk hun kleur en breedte', () => {
  const prefs = { ...PENSOORTEN.pen, drawStrokeColor: '#123456' };
  assert.equal(huidigePen(prefs), 'pen');
  kiesPen(prefs, 'marker');
  assert.equal(prefs.drawOpacity, 45);
  assert.equal(prefs.drawLineWidth, 14);
  prefs.drawStrokeColor = '#00FF00';
  kiesPen(prefs, 'pen');
  assert.equal(prefs.drawStrokeColor, '#123456');
  assert.equal(prefs.drawOpacity, 100);
  kiesPen(prefs, 'marker');
  assert.equal(prefs.drawStrokeColor, '#00FF00');
  // Nogmaals dezelfde pen kiezen verandert niets.
  const voor = JSON.stringify(prefs);
  kiesPen(prefs, 'marker');
  assert.equal(JSON.stringify(prefs), voor);
});

test('kleur en breedte zijn bestaande voorkeuren van het gereedschap', () => {
  for (const { id } of MARKEER_GEREEDSCHAPPEN) {
    const { kleur, breedte } = stijlSleutels(id);
    for (const sleutel of [kleur, breedte].filter(Boolean)) {
      assert.ok(sleutel in DEFAULT_PREFERENCES, `${id}: ${sleutel}`);
    }
    assert.equal(!!breedte, id in BREEDTES, id);
  }
  assert.deepEqual(stijlSleutels('pen'), { kleur: 'drawStrokeColor', breedte: 'drawLineWidth' });
  assert.ok(stijlSleutels('highlight').kleur && stijlSleutels('cloud').kleur && stijlSleutels('textbox').kleur);
  for (const k of KLEUREN) assert.match(k, /^#[0-9A-F]{6}$/);
});
