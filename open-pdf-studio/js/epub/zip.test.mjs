import assert from 'node:assert/strict';
import test from 'node:test';
import { EpubFout, leesZip, schrijfZip } from './zip.js';
import { bouwZip } from './epub-testhulp.mjs';

const tekst = (b) => new TextDecoder().decode(b);

test('leest opgeslagen en gedeflate onderdelen', async () => {
  const lang = 'abc '.repeat(5000);
  const zip = leesZip(bouwZip([
    { naam: 'a.txt', data: 'hallo', opslaan: true },
    { naam: 'map/b.txt', data: lang },
  ]));
  assert.deepEqual(zip.namen, ['a.txt', 'map/b.txt']);
  assert.equal(tekst(await zip.lees('a.txt')), 'hallo');
  assert.equal(tekst(await zip.lees('map/b.txt')), lang);
  assert.equal(zip.heeft('a.txt'), true);
  assert.equal(zip.heeft('nergens'), false);
});

test('een onbekend onderdeel is een duidelijke fout', async () => {
  const zip = leesZip(bouwZip([{ naam: 'a', data: 'x', opslaan: true }]));
  await assert.rejects(() => zip.lees('b'), (e) => e instanceof EpubFout && e.sleutel === 'missingEntry');
});

test('geen zip: duidelijke fout', () => {
  assert.throws(() => leesZip(new Uint8Array(100)), (e) => e.sleutel === 'notAZip');
  assert.throws(() => leesZip(new Uint8Array(3)), (e) => e.sleutel === 'notAZip');
  assert.throws(() => leesZip('tekst'), (e) => e.sleutel === 'notAZip');
});

test('versleutelde onderdelen worden geweigerd', async () => {
  const zip = leesZip(bouwZip([{ naam: 'geheim', data: 'x', opslaan: true, vlaggen: 1 }]));
  await assert.rejects(() => zip.lees('geheim'), (e) => e.sleutel === 'encrypted');
});

test('zip64 wordt geweigerd', () => {
  const b = bouwZip([{ naam: 'a', data: 'x', opslaan: true }]);
  const dv = new DataView(b.buffer);
  dv.setUint16(b.length - 22 + 10, 0xffff, true); // aantal = 0xFFFF
  assert.throws(() => leesZip(b), (e) => e.sleutel === 'zip64');
});

test('een afgekapt archief of kapotte centrale map geeft een fout, geen crash', () => {
  const b = bouwZip([{ naam: 'a', data: 'x', opslaan: true }]);
  assert.throws(() => leesZip(b.subarray(0, b.length - 5)), EpubFout);
  const kapot = b.slice();
  new DataView(kapot.buffer).setUint32(kapot.length - 22 + 16, 9999999, true);
  assert.throws(() => leesZip(kapot), (e) => e.sleutel === 'corrupt');
});

test('een onderdeel dat groter uitpakt dan opgegeven wordt afgebroken', async () => {
  const b = bouwZip([{ naam: 'a', data: 'x'.repeat(10000) }]);
  const dv = new DataView(b.buffer);
  // de centrale map zegt 10 bytes, de stroom geeft er 10000
  const eocd = b.length - 22;
  const cen = dv.getUint32(eocd + 16, true);
  dv.setUint32(cen + 24, 10, true);
  const zip = leesZip(b);
  await assert.rejects(() => zip.lees('a'), (e) => e.sleutel === 'corrupt');
});

test('een onderdeel boven de grens wordt niet uitgepakt', async () => {
  const b = bouwZip([{ naam: 'a', data: 'x' }]);
  const dv = new DataView(b.buffer);
  const cen = dv.getUint32(b.length - 22 + 16, true);
  dv.setUint32(cen + 24, 300 * 1024 * 1024, true);
  await assert.rejects(() => leesZip(b).lees('a'), (e) => e.sleutel === 'tooLarge');
});

// ── schrijfZip ──

test('schrijfZip: voegt een onderdeel toe en laat de rest byte voor byte staan', async () => {
  const { crc32 } = await import('./zip.js');
  const bron = bouwZip([
    { naam: 'mimetype', data: 'application/epub+zip', opslaan: true },
    { naam: 'map/', data: '', opslaan: true },
    { naam: 'a.txt', data: 'abc '.repeat(3000) },
    { naam: 'b.bin', data: Uint8Array.from([0, 1, 2, 255]), opslaan: true },
  ]);
  const uit = schrijfZip(bron, { voeg: [{ naam: 'META-INF/x.json', data: '{"a":1}' }] });
  const oud = leesZip(bron);
  const nieuw = leesZip(uit);
  assert.deepEqual(nieuw.namen, [...oud.namen, 'META-INF/x.json']);
  assert.equal(nieuw.invoeren[0].naam, 'mimetype');
  assert.equal(nieuw.invoeren[0].methode, 0, 'mimetype blijft opgeslagen');
  for (const naam of oud.namen) {
    const o = oud.invoeren.find((e) => e.naam === naam);
    const n = nieuw.invoeren.find((e) => e.naam === naam);
    assert.equal(n.methode, o.methode, `${naam}: dezelfde compressie`);
    assert.deepEqual([...nieuw.ruw(n)], [...oud.ruw(o)], `${naam}: dezelfde ruwe bytes`);
    assert.deepEqual([...await nieuw.lees(naam)], [...await oud.lees(naam)]);
  }
  assert.ok(nieuw.invoeren.some((e) => e.naam === 'map/'), 'lege mappen blijven');
  assert.equal(tekst(await nieuw.lees('META-INF/x.json')), '{"a":1}');
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('schrijfZip: vervangt een bestaand onderdeel op zijn plaats en verwijdert op verzoek', async () => {
  const bron = bouwZip([
    { naam: 'mimetype', data: 'application/epub+zip', opslaan: true },
    { naam: 'x.json', data: 'oud' },
    { naam: 'y.txt', data: 'blijft' },
  ]);
  const vervangen = leesZip(schrijfZip(bron, { voeg: [{ naam: 'x.json', data: 'nieuw' }] }));
  assert.deepEqual(vervangen.namen, ['mimetype', 'x.json', 'y.txt']);
  assert.equal(tekst(await vervangen.lees('x.json')), 'nieuw');
  const weg = leesZip(schrijfZip(bron, { verwijder: ['x.json'] }));
  assert.deepEqual(weg.namen, ['mimetype', 'y.txt']);
});

test('schrijfZip: mimetype komt vooraan, ook als het ergens anders stond', () => {
  const bron = bouwZip([{ naam: 'a', data: 'x' }, { naam: 'mimetype', data: 'application/epub+zip', opslaan: true }]);
  assert.equal(leesZip((schrijfZip(bron))).invoeren[0].naam, 'mimetype');
});
