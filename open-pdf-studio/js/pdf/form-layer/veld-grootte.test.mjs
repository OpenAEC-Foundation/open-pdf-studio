import assert from 'node:assert/strict';
import test from 'node:test';
import { autoGrootteEenRegel, isEenRegelHoog } from './veld-grootte.js';

test('een auto-veld van één regel krijgt een grootte die in de hoogte past', () => {
  // 24 hoog: (24 - 2) / 1.35 = 16.3
  assert.equal(autoGrootteEenRegel({ hoogte: 24, breedte: 300 }), 16.3);
  assert.equal(autoGrootteEenRegel({ hoogte: 14, breedte: 300 }), 8.9);
});

test('een lange tekst maakt de grootte kleiner zodat hij in de breedte past', () => {
  // 100 breed, 96 beschikbaar, tekst van 12 eenheden breed: grootte 8
  assert.equal(autoGrootteEenRegel({ hoogte: 24, breedte: 100, tekstBreedte: 12 }), 8);
  // Past de tekst al, dan blijft de hoogte bepalend.
  assert.equal(autoGrootteEenRegel({ hoogte: 24, breedte: 300, tekstBreedte: 5 }), 16.3);
});

test('de grootte wordt nooit onleesbaar klein of onbepaald', () => {
  assert.equal(autoGrootteEenRegel({ hoogte: 24, breedte: 20, tekstBreedte: 1000 }), 4);
  assert.equal(autoGrootteEenRegel({ hoogte: 24, breedte: 2, tekstBreedte: 5 }), 16.3);
});

test('een veld van één regel hoog wordt herkend', () => {
  assert.equal(isEenRegelHoog(14), true);
  assert.equal(isEenRegelHoog(20), true);
  assert.equal(isEenRegelHoog(40), false);
  assert.equal(isEenRegelHoog(40, 30), true);
});
