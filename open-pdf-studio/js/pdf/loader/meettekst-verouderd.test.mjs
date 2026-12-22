import { test } from 'node:test';
import { register } from 'node:module';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, PDFHexString } from 'pdf-lib';
import { verouderdeMeettekst, tekstenUitAp } from './meettekst-verouderd.js';

// bron-behoud.js pulls TypeScript modules in through annotations/transforms.js.
register('../../core/app-test-hooks.mjs', import.meta.url);
const { installeerBrowserStubs } = await import('../../core/app-test-hooks.mjs');
installeerBrowserStubs();
const { bewaarBronSleutels } = await import('../saver/bron-behoud.js');

const m = 'D:20260101120000Z';
const lees = (extra) => verouderdeMeettekst({ soort: 'measureDistance', contents: '2500 mm', eigen: '1500', m, teksten: ['1500'], ...extra });

test('the drawn value replaces a /Contents that stayed behind (#1585)', () => {
  assert.equal(lees(), '1500');
  assert.equal(lees({ soort: 'measureArea', contents: '12.00 m²', eigen: undefined, teksten: ['4.00 m² · P 8.00 m', '2.00 m'] }), '4.00 m²');
  assert.equal(lees({ soort: 'measurePerimeter', contents: '8.00 m', eigen: undefined, teksten: ['5.00 m'] }), '5.00 m');
});

test('any other /Contents stays', () => {
  assert.equal(lees({ contents: '1500 mm' }), null); // what the app wrote itself
  assert.equal(lees({ m: "D:20260101120000+01'00'" }), null); // another program edited it
  assert.equal(lees({ contents: 'c.t.c. 600' }), null);
  assert.equal(lees({ contents: '3 rooms' }), null);
  assert.equal(lees({ teksten: [] }), null);
  assert.equal(lees({ soort: 'polygon' }), null);
  // Hidden label: the first drawn text is an edge length, not the area.
  assert.equal(lees({ soort: 'measureArea', contents: '12.00 m²', eigen: undefined, teksten: ['4.00 m'] }), null);
});

test('drawn texts are read from the appearance, with WinAnsi escapes', () => {
  assert.deepEqual(tekstenUitAp('BT (12.00 m\\262 \\267 P \\(x\\)) Tj ET BT (5) Tj ET'), ['12.00 m² · P (x)', '5']);
});

test('a rewritten measurement does not keep the old /Contents when its text changed', async () => {
  const { context } = await PDFDocument.create();
  const woordenboek = (t) => context.obj({ Contents: PDFHexString.fromText(t) });
  const inhoud = (d) => d.get(PDFName.of('Contents')).decodeText();
  const nieuw = woordenboek('1500 mm');
  bewaarBronSleutels(context, woordenboek('2500 mm'), nieuw, null, { gewijzigd: ['measureText', 'measureValue'] });
  assert.equal(inhoud(nieuw), '1500 mm');
  const gelijk = woordenboek('1500 mm');
  bewaarBronSleutels(context, woordenboek('other'), gelijk, null, { gewijzigd: ['color'] });
  assert.equal(inhoud(gelijk), 'other');
});
