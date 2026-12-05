// Lijnkoppen van pijlen naar /LE en terug. Een stijl die /LE niet kent
// ('stealth') gaat als de dichtstbijzijnde /LE-naam het bestand in, plus de
// exacte stijl in /OPS_LineHeads, zodat de kop na heropenen dezelfde is.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  kopNaarLE, koppenUitBestand, koppenSleutel,
  lintZetLijnkoppen, koppenVan, calloutKoppenNaarBestand, calloutKoppenUitBestand,
} from './lijnkoppen.js';

test('elke kop van het lint heeft een /LE-naam', () => {
  assert.equal(kopNaarLE('open'), 'OpenArrow');
  assert.equal(kopNaarLE('closed'), 'ClosedArrow');
  assert.equal(kopNaarLE('stealth'), 'OpenArrow');
  assert.equal(kopNaarLE('openReversed'), 'ROpenArrow');
  assert.equal(kopNaarLE('none'), 'None');
  assert.equal(kopNaarLE(undefined), 'None');
});

test('alleen een kop die /LE niet exact kent, krijgt de eigen sleutel', () => {
  assert.equal(koppenSleutel('none', 'open'), null);
  assert.equal(koppenSleutel('none', 'stealth'), 'none,stealth');
});

test('de eigen sleutel gaat voor /LE', () => {
  assert.deepEqual(koppenUitBestand(['None', 'OpenArrow'], 'none,stealth'), { startHead: 'none', endHead: 'stealth' });
  assert.deepEqual(koppenUitBestand(['ClosedArrow', 'Circle'], null), { startHead: 'closed', endHead: 'circle' });
  assert.deepEqual(koppenUitBestand([], undefined), { startHead: 'none', endHead: 'none' });
});

test('een onbekende waarde in de eigen sleutel valt terug op /LE', () => {
  assert.deepEqual(koppenUitBestand(['None', 'OpenArrow'], 'none,raket'), { startHead: 'none', endHead: 'open' });
});

test('een /LE die een ander programma wijzigde, gaat voor een oude sleutel', () => {
  assert.deepEqual(koppenUitBestand(['None', 'ClosedArrow'], 'none,stealth'), { startHead: 'none', endHead: 'closed' });
  assert.deepEqual(koppenUitBestand(['Circle', 'OpenArrow'], 'none,stealth'), { startHead: 'circle', endHead: 'stealth' });
  assert.deepEqual(koppenUitBestand(['None', 'None'], 'stealth,stealth'), { startHead: 'none', endHead: 'none' });
});

// ── Lint en paneel: welke typen hun koppen daar instellen (#612) ──────────

test('het lint zet de koppen van een pijl, een gebogen pijl en een callout', () => {
  for (const type of ['arrow', 'splineArrow', 'callout']) assert.equal(lintZetLijnkoppen(type), true, type);
  // Een lijn tekent geen koppen; maatlijnen hebben hun eigen koppen.
  for (const type of ['line', 'textbox', 'box', 'cloud', 'measureDistance', 'measurePerimeter', undefined]) {
    assert.equal(lintZetLijnkoppen(type), false, String(type));
  }
});

test('zonder eigen koppen: wat het scherm tekent', () => {
  assert.deepEqual(koppenVan({ type: 'callout' }), { startHead: 'none', endHead: 'closed', headSize: 7 });
  assert.deepEqual(koppenVan({ type: 'arrow' }), { startHead: 'none', endHead: 'open', headSize: 8 });
  assert.deepEqual(koppenVan({ type: 'splineArrow' }), { startHead: 'none', endHead: 'open', headSize: 8 });
  assert.deepEqual(koppenVan({ type: 'callout', startHead: 'circle', endHead: 'diamond', headSize: 26 }),
    { startHead: 'circle', endHead: 'diamond', headSize: 26 });
  assert.equal(koppenVan({ type: 'callout', endHead: 'none' }).endHead, 'none');
});

// ── Callout: /LE is bij een FreeText één naam, voor de punt (ISO 32000) ────

test('callout: /LE is de naam van de punt, de eigen sleutel draagt beide koppen', () => {
  assert.deepEqual(calloutKoppenNaarBestand('none', 'diamond'), { le: 'Diamond', sleutel: 'none,diamond' });
  assert.deepEqual(calloutKoppenNaarBestand('circle', 'stealth'), { le: 'OpenArrow', sleutel: 'circle,stealth' });
  assert.deepEqual(calloutKoppenNaarBestand('square', 'none'), { le: 'None', sleutel: 'square,none' });
});

test('callout: elke kop van het lint komt via /LE en de eigen sleutel terug', () => {
  const lint = ['none', 'open', 'closed', 'stealth', 'diamond', 'circle', 'square', 'slash'];
  for (const start of lint) {
    for (const eind of lint) {
      const { le, sleutel } = calloutKoppenNaarBestand(start, eind);
      assert.deepEqual(calloutKoppenUitBestand(le, sleutel), { startHead: start, endHead: eind }, `${start},${eind}`);
    }
  }
});

test('callout van een ander programma: /LE als losse naam of als rij', () => {
  assert.deepEqual(calloutKoppenUitBestand('OpenArrow', undefined), { startHead: 'none', endHead: 'open' });
  assert.deepEqual(calloutKoppenUitBestand(['ClosedArrow'], undefined), { startHead: 'none', endHead: 'closed' });
  // De eerste naam hoort bij het eerste punt van /CL: de punt.
  assert.deepEqual(calloutKoppenUitBestand(['Circle', 'None'], undefined), { startHead: 'none', endHead: 'circle' });
  // Zonder /LE: geen kop (de standaardwaarde van de specificatie).
  assert.deepEqual(calloutKoppenUitBestand(undefined, undefined), { startHead: 'none', endHead: 'none' });
});

test('callout: een /LE die een ander programma wijzigde, gaat voor de eigen sleutel', () => {
  assert.deepEqual(calloutKoppenUitBestand('Square', 'circle,stealth'), { startHead: 'circle', endHead: 'square' });
  assert.deepEqual(calloutKoppenUitBestand('OpenArrow', 'raket,stealth'), { startHead: 'none', endHead: 'stealth' });
});

test('callout die de app vóór #612 opsloeg: de dichte kop die het scherm toonde', () => {
  // Toen schreef de app altijd /LE /OpenArrow en geen /OPS_LineHeads.
  assert.deepEqual(calloutKoppenUitBestand('OpenArrow', undefined, { eigenBestand: true }), { startHead: 'none', endHead: 'closed' });
  // Heeft een ander programma /LE daarna gewijzigd, dan telt die.
  assert.deepEqual(calloutKoppenUitBestand('Diamond', undefined, { eigenBestand: true }), { startHead: 'none', endHead: 'diamond' });
});

// ── Aanhaallijnen van een tekstvak en vertakkingen van een callout (#1349) ──

test('a text box sets its line endings in the ribbon and the panel once it has a leader', async () => {
  const { zetLijnkoppen } = await import('./lijnkoppen.js');
  assert.equal(zetLijnkoppen({ type: 'textbox', leaders: [{ id: 'a' }] }), true);
  assert.equal(zetLijnkoppen({ type: 'textbox', leaders: [] }), false);
  assert.equal(zetLijnkoppen({ type: 'textbox' }), false);
  for (const type of ['arrow', 'splineArrow', 'callout']) assert.equal(zetLijnkoppen({ type }), true, type);
  for (const type of ['line', 'box', 'measureDistance']) assert.equal(zetLijnkoppen({ type, leaders: [{ id: 'a' }] }), false, type);
  assert.equal(zetLijnkoppen(null), false);
});

test('the leader of a text box without endings of its own: the closed head of 7 the screen always drew', async () => {
  const { leiderKoppen, heeftEigenKoppen } = await import('./lijnkoppen.js');
  assert.deepEqual(koppenVan({ type: 'textbox' }), { startHead: 'none', endHead: 'closed', headSize: 7 });
  assert.deepEqual(leiderKoppen({ type: 'textbox' }, { endStyle: 'arrow' }),
    { startHead: 'none', endHead: 'closed', headSize: 7, hol: false, oudRondje: false });
  assert.equal(heeftEigenKoppen({ type: 'textbox' }), false);
  assert.equal(heeftEigenKoppen({ type: 'textbox', endHead: 'closed' }), true);
  assert.equal(heeftEigenKoppen({ type: 'textbox', headSize: 12 }), true);
});

test('the leader of a text box follows the Start, End and size of the box', async () => {
  const { leiderKoppen } = await import('./lijnkoppen.js');
  assert.deepEqual(leiderKoppen({ type: 'textbox', startHead: 'circle', endHead: 'stealth', headSize: 14, headFill: false }, {}),
    { startHead: 'circle', endHead: 'stealth', headSize: 14, hol: true, oudRondje: false });
  assert.equal(leiderKoppen({ type: 'textbox', endHead: 'none' }, {}).endHead, 'none');
});

test('the round end of a leader of before stays until the box gets line endings of its own', async () => {
  const { leiderKoppen } = await import('./lijnkoppen.js');
  const oud = leiderKoppen({ type: 'textbox' }, { endStyle: 'circle' });
  assert.equal(oud.oudRondje, true);
  assert.equal(oud.endHead, 'none', 'no arrow head next to the dot');
  const eigen = leiderKoppen({ type: 'textbox', endHead: 'open' }, { endStyle: 'circle' });
  assert.deepEqual([eigen.oudRondje, eigen.endHead], [false, 'open']);
  // Any ending of the box's own: then the box says what the end is.
  const start = leiderKoppen({ type: 'textbox', startHead: 'circle' }, { endStyle: 'circle' });
  assert.deepEqual([start.oudRondje, start.startHead, start.endHead], [false, 'circle', 'closed']);
});

test('a branch takes the End and size of its box, and no Start: it does not start at the box', async () => {
  const { leiderKoppen } = await import('./lijnkoppen.js');
  const callout = { type: 'callout', startHead: 'square', endHead: 'diamond', headSize: 20 };
  assert.deepEqual(leiderKoppen(callout, { anchorNode: 'callout_knee' }),
    { startHead: 'none', endHead: 'diamond', headSize: 20, hol: false, oudRondje: false });
  // An extra leader of a callout that leaves the box has the Start of the callout there.
  assert.equal(leiderKoppen(callout, {}).startHead, 'square');
  assert.deepEqual(leiderKoppen({ type: 'callout' }, {}), { startHead: 'none', endHead: 'closed', headSize: 7, hol: false, oudRondje: false });
  // The same for a branch on the leader of a text box.
  assert.equal(leiderKoppen({ type: 'textbox', startHead: 'circle' }, { anchorNode: 'leader_tip_a' }).startHead, 'none');
});

test('a leader in the file: /LE for both ends, the own keys only with endings of the box', async () => {
  const { leiderKoppenNaarBestand, leiderKoppenUitBestand } = await import('./lijnkoppen.js');
  // Of before: exactly what the saver always wrote.
  assert.deepEqual(leiderKoppenNaarBestand({ type: 'textbox' }, {}), { le: ['None', 'ClosedArrow'], sleutel: null, kopgrootte: null });
  assert.deepEqual(leiderKoppenNaarBestand({ type: 'textbox' }, { endStyle: 'circle' }), { le: ['None', 'Circle'], sleutel: null, kopgrootte: null });
  // With endings of its own.
  const eigen = { type: 'textbox', startHead: 'circle', endHead: 'stealth', headSize: 12 };
  assert.deepEqual(leiderKoppenNaarBestand(eigen, {}), { le: ['Circle', 'OpenArrow'], sleutel: 'circle,stealth', kopgrootte: 12 });
  // A branch shows no Start, the own key still carries that of the box.
  assert.deepEqual(leiderKoppenNaarBestand(eigen, { anchorNode: 'leader_tip_a' }), { le: ['None', 'OpenArrow'], sleutel: 'circle,stealth', kopgrootte: 12 });
  assert.deepEqual(leiderKoppenUitBestand(['None', 'OpenArrow'], 'circle,stealth', 12, { tak: true }), { startHead: 'circle', endHead: 'stealth', headSize: 12 });
  assert.deepEqual(leiderKoppenUitBestand(['None', 'OpenArrow'], 'raket,stealth', 12, { tak: true }).startHead, 'none');
  // The endings of a callout are on the callout itself: its leaders carry /LE only.
  assert.deepEqual(leiderKoppenNaarBestand({ type: 'callout', startHead: 'circle', endHead: 'open', headSize: 14 }, { anchorNode: 'callout_knee' }),
    { le: ['None', 'OpenArrow'], sleutel: null, kopgrootte: null });
  // And back.
  assert.deepEqual(leiderKoppenUitBestand(['Circle', 'OpenArrow'], 'circle,stealth', 12), { startHead: 'circle', endHead: 'stealth', headSize: 12 });
  assert.deepEqual(leiderKoppenUitBestand(['None', 'None'], 'none,none', 7), { startHead: 'none', endHead: 'none', headSize: 7 });
  // A leader of before gives the box nothing.
  assert.equal(leiderKoppenUitBestand(['None', 'ClosedArrow'], undefined, undefined), null);
  assert.equal(leiderKoppenUitBestand(['None', 'Circle'], null, undefined), null);
  // /LE changed by another program wins over the old key.
  assert.deepEqual(leiderKoppenUitBestand(['None', 'Diamond'], 'circle,stealth', 12), { startHead: 'none', endHead: 'diamond', headSize: 12 });
});
