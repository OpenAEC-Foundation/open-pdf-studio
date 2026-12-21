import assert from 'node:assert/strict';
import test from 'node:test';
import { bouwEpub3, navXhtml, ncxXml, hoofdstukXhtml } from './epub-bouw.js';
import { leesEpub } from './epub-boek.js';
import { leesZip, schrijfNieuweZip } from './zip.js';
import { leesXml, vindEerste, vindAlle } from './xml-mini.js';
import { serialiseer, parseer, maakAantekening } from './epub-annot-formaat.js';
import { maakVeilig } from './epub-veilig.js';

const meta = { titel: 'Mijn <boek> & meer', auteur: 'Kim', taal: 'nl', id: 'urn:uuid:123', gewijzigd: '2026-02-03T04:05:06.789Z' };
const hoofdstukken = [
  { titel: 'Een', lichaam: '<h1 id="k1">Een</h1><p>Eerste <strong>tekst</strong>.</p><p class="afb"><img src="afb/p1-1.png" alt=""/></p>' },
  { titel: 'Twee & drie', lichaam: '<h1>Twee</h1><p>Tweede.</p>' },
];
const toc = [
  { titel: 'Een', hoofdstuk: 0, anker: '', kinderen: [{ titel: 'Deel', hoofdstuk: 0, anker: 'k1', kinderen: [] }] },
  { titel: 'Twee & drie', hoofdstuk: 1, anker: '', kinderen: [] },
];
const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);

test('een geldig pakket: mimetype eerst en opgeslagen, container, OPF, nav en NCX', async () => {
  const bytes = await bouwEpub3({ metadata: meta, hoofdstukken, toc, afbeeldingen: [{ naam: 'afb/p1-1.png', bytes: png }] });
  const zip = leesZip(bytes);
  assert.equal(zip.invoeren[0].naam, 'mimetype');
  assert.equal(zip.invoeren[0].methode, 0);
  assert.equal(new TextDecoder().decode(await zip.lees('mimetype')), 'application/epub+zip');
  for (const n of ['META-INF/container.xml', 'OEBPS/content.opf', 'OEBPS/nav.xhtml', 'OEBPS/toc.ncx', 'OEBPS/stijl.css', 'OEBPS/tekst/h001.xhtml', 'OEBPS/tekst/h002.xhtml', 'OEBPS/afb/p1-1.png']) assert.ok(zip.heeft(n), n);
  const opf = leesXml(new TextDecoder().decode(await zip.lees('OEBPS/content.opf')));
  const pakket = vindEerste(opf, 'package');
  assert.equal(pakket.attrs.version, '3.0');
  assert.equal(vindAlle(opf, 'meta').find((m) => m.attrs.property === 'dcterms:modified').kinderen[0], '2026-02-03T04:05:06Z');
  assert.equal(vindEerste(opf, 'title').kinderen[0], 'Mijn <boek> & meer');
  assert.equal(vindEerste(opf, 'creator').kinderen[0], 'Kim');
  assert.equal(vindEerste(opf, 'language').kinderen[0], 'nl');
  assert.equal(vindEerste(opf, 'identifier').kinderen[0], 'urn:uuid:123');
  assert.equal(vindAlle(opf, 'itemref').length, 2);
  assert.equal(vindAlle(opf, 'item').find((i) => i.attrs.id === 'a1').attrs['media-type'], 'image/png');
  assert.equal(vindEerste(opf, 'spine').attrs.toc, 'ncx');
});

test('onze eigen lezer leest het resultaat: metadata, hoofdstukken, inhoudsopgave, ncx-terugval', async () => {
  const bytes = await bouwEpub3({ metadata: meta, hoofdstukken, toc, afbeeldingen: [{ naam: 'afb/p1-1.png', bytes: png }] });
  const boek = await leesEpub(bytes);
  assert.equal(boek.metadata.titel, 'Mijn <boek> & meer');
  assert.equal(boek.metadata.auteur, 'Kim');
  assert.equal(boek.metadata.taal, 'nl');
  assert.equal(boek.metadata.identifier, 'urn:uuid:123');
  assert.equal(boek.spine.length, 2);
  assert.deepEqual(boek.toc.map((t) => [t.label, t.spine]), [['Een', 0], ['Twee & drie', 1]]);
  assert.deepEqual(boek.toc[0].kinderen.map((t) => [t.label, t.fragment, t.spine]), [['Deel', 'k1', 0]]);
  // De NCX alleen (oude lezers): zonder nav-eigenschap leest de lezer die.
  const zonderNav = await schrijfNieuweZip(await Promise.all(leesZip(bytes).namen.map(async (naam) => ({
    naam, data: naam === 'OEBPS/content.opf' ? new TextDecoder().decode(await leesZip(bytes).lees(naam)).replace(' properties="nav"', '') : await leesZip(bytes).lees(naam), opslaan: naam === 'mimetype',
  }))));
  const oud = await leesEpub(zonderNav);
  assert.deepEqual(oud.toc.map((t) => [t.label, t.spine]), [['Een', 0], ['Twee & drie', 1]]);
  assert.deepEqual(oud.toc[0].kinderen.map((t) => t.label), ['Deel']);
});

test('de hoofdstukken zijn goed gevormde XML en komen door de opschoning van de lezer heen', async () => {
  const x = hoofdstukXhtml({ titel: 'T & U', taal: 'nl', lichaam: hoofdstukken[0].lichaam });
  const xml = leesXml(x);
  assert.equal(vindAlle(xml, 'p').length, 2);
  const veilig = maakVeilig(x, { basisPad: 'OEBPS/tekst/h001.xhtml' });
  assert.match(veilig.lichaam, /<h1 id="k1">Een<\/h1>/);
  assert.match(veilig.lichaam, /<strong>tekst<\/strong>/);
});

test('aantekeningen komen in het eigen bestand en lezen terug', async () => {
  const a = maakAantekening({ pad: 'OEBPS/tekst/h001.xhtml', spine: 0, start: 3, einde: 8, citaat: 'Eerste', kleur: 'green', notitie: 'let op' });
  const bytes = await bouwEpub3({ metadata: meta, hoofdstukken, toc, aantekeningen: serialiseer([a], { boekId: meta.id, titel: meta.titel }) });
  const zip = leesZip(bytes);
  const gelezen = parseer(new TextDecoder().decode(await zip.lees('META-INF/org.openaec.annotations.json')));
  assert.equal(gelezen.annotaties.length, 1);
  assert.equal(gelezen.annotaties[0].notitie, 'let op');
});

test('nav en ncx: escapen en volgorde', () => {
  const bestanden = ['tekst/h001.xhtml', 'tekst/h002.xhtml'];
  const nav = navXhtml({ titel: 't', taal: 'nl', toc, bestanden, inhoudLabel: 'Inhoud' });
  assert.match(nav, /<nav epub:type="toc"/);
  assert.match(nav, /<a href="tekst\/h002.xhtml">Twee &amp; drie<\/a>/);
  assert.match(nav, /<a href="tekst\/h001.xhtml#k1">Deel<\/a>/);
  const ncx = ncxXml({ id: 'x', titel: 't', toc, bestanden });
  assert.match(ncx, /playOrder="3"/);
  assert.match(ncx, /dtb:depth" content="2"/);
});

test('schrijfNieuweZip: gedeflate onderdelen lezen terug, opgeslagen blijven opgeslagen', async () => {
  const lang = 'abc '.repeat(2000);
  const zip = leesZip(await schrijfNieuweZip([
    { naam: 'mimetype', data: 'application/epub+zip', opslaan: true },
    { naam: 'a.txt', data: lang },
    { naam: 'b.bin', data: Uint8Array.from([1, 2, 3]), opslaan: true },
  ]));
  assert.equal(zip.invoeren[1].methode, 8);
  assert.ok(zip.invoeren[1].gecomprimeerd < lang.length / 4);
  assert.equal(zip.invoeren[2].methode, 0);
  assert.equal(new TextDecoder().decode(await zip.lees('a.txt')), lang);
});
