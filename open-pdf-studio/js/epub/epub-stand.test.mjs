import assert from 'node:assert/strict';
import test from 'node:test';
import {
  bewaarStand, leesStand, normaliseerInstellingen, normaliseerStand, stapTekst,
  standaardInstellingen, STANDAARD_INSTELLINGEN, TEKST_STAPPEN, STAND_NAAM,
} from './epub-stand.js';
import { leesOpslagJson, schrijfOpslagJson } from '../core/opslag.js';

test('instellingen: ongeldige waarden vallen terug op de standaard', () => {
  assert.deepEqual(normaliseerInstellingen(null), STANDAARD_INSTELLINGEN);
  assert.deepEqual(normaliseerInstellingen({ tekst: 123, breedte: 'enorm', thema: 'neon' }), STANDAARD_INSTELLINGEN);
  assert.deepEqual(normaliseerInstellingen({ tekst: 150, breedte: 'smal', thema: 'donker' }), { tekst: 150, breedte: 'smal', thema: 'donker' });
});

test('tekstgrootte blijft binnen het bereik', () => {
  assert.equal(stapTekst(100, 1), 110);
  assert.equal(stapTekst(100, -1), 90);
  assert.equal(stapTekst(TEKST_STAPPEN.at(-1), 1), TEKST_STAPPEN.at(-1));
  assert.equal(stapTekst(TEKST_STAPPEN[0], -1), TEKST_STAPPEN[0]);
  assert.equal(stapTekst(77, 1), 110);
});

test('stand: hoofdstuk en fractie worden binnen de grenzen gehouden', () => {
  assert.deepEqual(normaliseerStand({ hoofdstuk: 9, fractie: 3 }, 4), { hoofdstuk: 3, fractie: 1 });
  assert.deepEqual(normaliseerStand({ hoofdstuk: -2, fractie: -1 }, 4), { hoofdstuk: 0, fractie: 0 });
  assert.deepEqual(normaliseerStand({ hoofdstuk: 'x', fractie: NaN }, 4), { hoofdstuk: 0, fractie: 0 });
});

test('stand en instellingen worden per bestand bewaard en teruggelezen', () => {
  assert.equal(leesStand('/b/een.epub'), null);
  assert.equal(bewaarStand('/b/een.epub', { hoofdstuk: 3, fractie: 0.42, instellingen: { tekst: 125, breedte: 'breed', thema: 'sepia' } }), true);
  assert.equal(bewaarStand('/b/twee.epub', { hoofdstuk: 1, fractie: 0.1, instellingen: { tekst: 90, breedte: 'smal', thema: 'donker' } }), true);
  assert.deepEqual(leesStand('/b/een.epub'), { hoofdstuk: 3, fractie: 0.42, instellingen: { tekst: 125, breedte: 'breed', thema: 'sepia' } });
  assert.equal(leesStand('/b/twee.epub').instellingen.thema, 'donker');
  // het laatst gelezen boek levert de standaard voor een nieuw boek
  assert.equal(standaardInstellingen().thema, 'donker');
  assert.equal(leesStand(''), null);
});

test('een kapotte opslag geeft geen fout, maar de standaard', () => {
  schrijfOpslagJson(STAND_NAAM, ['onzin']);
  assert.equal(leesStand('/x.epub'), null);
  assert.equal(bewaarStand('/x.epub', { hoofdstuk: 0, fractie: 0.5 }), true);
  assert.equal(leesStand('/x.epub').fractie, 0.5);
});

test('de opslag blijft begrensd: oudste boeken gaan eerst', () => {
  schrijfOpslagJson(STAND_NAAM, {});
  for (let i = 0; i < 205; i++) bewaarStand(`/b/${i}.epub`, { hoofdstuk: 0, fractie: 0 }, 1000 + i);
  const alles = leesOpslagJson(STAND_NAAM, {});
  assert.equal(Object.keys(alles).length, 200);
  assert.equal(alles['/b/0.epub'], undefined);
  assert.ok(alles['/b/204.epub']);
});
