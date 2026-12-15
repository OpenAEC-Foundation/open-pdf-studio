// De sessie overleeft het afsluiten (#1463): sluiten leegt de tabbladen een
// voor een, en dat mag de bewaarde sessie niet leegmaken.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { maakSessieBewaarder } from './sessie-bewaren.js';

const lees = (rel) => readFileSync(fileURLToPath(new URL(`../../${rel}`, import.meta.url)), 'utf8').replace(/\r\n/g, '\n');

function opstelling(bestanden) {
  const documenten = [...bestanden];
  const schijf = [];
  const bewaarder = maakSessieBewaarder({
    maakSessie: () => ({ openFiles: [...documenten], activeIndex: 0 }),
    schrijf: async (s) => { schijf.push(s); },
  });
  return { documenten, schijf, bewaarder };
}

test('gewoon bewaren schrijft de sessie zoals ze is', async () => {
  const { schijf, bewaarder } = opstelling(['a.pdf', 'b.pdf']);
  assert.equal(await bewaarder.bewaar(), true);
  assert.deepEqual(schijf.at(-1).openFiles, ['a.pdf', 'b.pdf']);
});

test('afsluiten: tabbladen een voor een sluiten laat de laatste schrijfactie met de documenten staan', async () => {
  const { documenten, schijf, bewaarder } = opstelling(['a.pdf', 'b.pdf']);
  await bewaarder.beginAfsluiten();
  // Elk gesloten tabblad plant een bewaarronde; ze komen na het sluiten aan.
  while (documenten.length) { documenten.pop(); await bewaarder.bewaar(); }
  await bewaarder.bewaar(); // het sluitverzoek of de geplande ronde na het laatste tabblad
  assert.deepEqual(schijf.at(-1).openFiles, ['a.pdf', 'b.pdf'], 'de laatste schrijfactie is de sessie van voor het afsluiten');
  assert.equal(schijf.length, 1, 'tijdens het afsluiten wordt er niet meer geschreven');
});

test('afsluiten afgebroken: weer bewaren, met wat er nog open staat', async () => {
  const { documenten, schijf, bewaarder } = opstelling(['a.pdf', 'b.pdf']);
  await bewaarder.beginAfsluiten();
  documenten.shift(); // a.pdf gesloten zonder opslaan, bij b.pdf kiest de gebruiker Annuleren
  await bewaarder.annuleerAfsluiten();
  assert.deepEqual(schijf.at(-1).openFiles, ['b.pdf']);
  assert.equal(bewaarder.bevroren, false);
  documenten.push('c.pdf');
  await bewaarder.bewaar();
  assert.deepEqual(schijf.at(-1).openFiles, ['b.pdf', 'c.pdf']);
});

test('een tweede begin (dubbel klikken op sluiten) houdt de eerste vastlegging', async () => {
  const { documenten, schijf, bewaarder } = opstelling(['a.pdf']);
  await bewaarder.beginAfsluiten();
  documenten.pop();
  await bewaarder.beginAfsluiten();
  assert.equal(schijf.length, 1);
  assert.deepEqual(schijf[0].openFiles, ['a.pdf']);
});

test('geen documenten open bij het afsluiten: een lege sessie is dan juist', async () => {
  const { schijf, bewaarder } = opstelling([]);
  await bewaarder.beginAfsluiten();
  assert.deepEqual(schijf.at(-1).openFiles, []);
});

test('het sluitverzoek legt de sessie vast vóór de tabbladen sluiten en schrijft daarna niets meer', () => {
  const main = lees('js/main.js');
  const handler = main.match(/onCloseRequested\(async \(event\) => \{[\s\S]*?\n        \}\);/);
  assert.ok(handler, 'sluitverzoek gevonden');
  const tekst = handler[0];
  assert.ok(tekst.indexOf('beginAfsluiten') > -1 && tekst.indexOf('beginAfsluiten') < tekst.indexOf('closeActiveTab()'), 'eerst vastleggen, dan sluiten');
  assert.match(tekst, /annuleerAfsluiten/, 'afgebroken sluiten bewaart weer');
  assert.doesNotMatch(tekst, /saveSessionData\(\)/, 'na het laatste tabblad geen lege sessie schrijven');
});

test('de sluitknop van de titelbalk legt de sessie ook vast vóór de tabbladen sluiten', () => {
  const balk = lees('js/solid/components/TitleBar.jsx');
  const functie = balk.match(/async function handleClose\(\) \{[\s\S]*?\n\}/)[0];
  assert.ok(functie.indexOf('__OPDS_SESSIE_AFSLUITEN__?.begin()') > -1);
  assert.ok(functie.indexOf('__OPDS_SESSIE_AFSLUITEN__?.begin()') < functie.indexOf('closeActiveTab()'));
  assert.match(functie, /__OPDS_SESSIE_AFSLUITEN__\?\.annuleer\(\)/);
});
