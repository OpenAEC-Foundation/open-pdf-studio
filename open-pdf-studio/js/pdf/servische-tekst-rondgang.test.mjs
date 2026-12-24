// Letters buiten WinAnsi (Servisch Latijn en Cyrillisch, #1624) in een callout
// en een tekstvak, met de echte saver en lader.
//
// Ze kwamen als lege vakjes in de appearance en na het heropenen als U+0000 in
// de tekst; de volgende bewerking schreef dat ook in /Contents.

import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import * as mupdf from 'mupdf';
import { leegBlad, opslaan, laad } from './rondgang.testhulp.mjs';
import { kiesTekstvakTekst } from './loader/tekstvak-tekst.js';

const FONTS = new URL('../../public/pdfjs/web/standard_fonts/', import.meta.url);
const gevraagd = [];
globalThis.fetch = async (url) => {
  const bestand = String(url).split('/').pop();
  gevraagd.push(bestand);
  const pad = new URL(bestand, FONTS);
  if (!existsSync(pad)) return { ok: false, status: 404 };
  const bytes = readFileSync(pad);
  return { ok: true, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) };
};

const LATIJN = 'ČĆŽŠĐ čćžšđ';
const CYRILLISCH = 'Ћ Ђ ћ ђ њ Ч Ж Ш';
const vak = (id, extra) => ({
  id, page: 1, type: 'textbox', x: 60, y: 60, width: 300, height: 60, rotation: 0,
  fontSize: 14, fontFamily: 'Arial', color: '#000000', strokeColor: '#000000', fillColor: null,
  textColor: '#000000', lineWidth: 1, borderStyle: 'solid', opacity: 1, ...extra,
});

/** De tekst zoals een andere lezer hem uit de appearances haalt. */
function getoond(bytes) {
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  const tekst = doc.loadPage(0).toStructuredText().asText();
  doc.destroy();
  return tekst.replace(/\s+/g, ' ').trim();
}

test('Servische letters blijven staan na opslaan, heropenen en opnieuw bewerken', async () => {
  const bron = await leegBlad();
  const bytes = await opslaan(bron, [
    vak('c', { type: 'callout', text: LATIJN, y: 200, arrowX: 400, arrowY: 500, kneeX: 380, kneeY: 300, armOriginX: 360, armOriginY: 230 }),
    vak('t', { text: CYRILLISCH, fontBold: true }),
  ]);
  const terug = await laad(bytes);
  assert.equal(terug.find((a) => a.type === 'callout').text, LATIJN);
  assert.ok(terug.every((a) => a.fontFamily === 'Arial'), terug.map((a) => a.fontFamily).join());
  assert.equal(terug.find((a) => a.type === 'textbox').text, CYRILLISCH);
  assert.ok(gevraagd.includes('LiberationSans-Bold.ttf'), 'de stijl van het vak');
  assert.ok(!getoond(bytes).includes('\u0000') && !getoond(bytes).includes('\uFFFD'), getoond(bytes));

  const callout = terug.find((a) => a.type === 'callout');
  callout.text += ' љ';
  const nogEens = await laad(await opslaan(bytes, terug));
  assert.equal(nogEens.find((a) => a.type === 'callout').text, `${LATIJN} љ`);
});

test('een lettertype dat op deze computer staat, gaat voor; ook een standaardletter', async () => {
  const zoek = [];
  const data = new Uint8Array(readFileSync(new URL('LiberationSans-Italic.ttf', FONTS)));
  const bytes = await opslaan(await leegBlad(), [vak('t', { text: LATIJN, fontFamily: 'Times New Roman' })], { impl: {
    isTauri: () => true,
    invoke: async (command, args) => {
      if (command === 'systeem_lettertype_zoeken') { zoek.push(args.familie); return { pad: '/f/x.ttf', gezicht: 0, exact: true, insluitbaar: true, subset: true }; }
      if (command === 'systeem_lettertype_lezen') return data;
    },
  } });
  assert.deepEqual(zoek, ['Times New Roman']);
  const [terug] = await laad(bytes);
  assert.equal(terug.text, LATIJN);
  assert.match(terug.fontFamily, /Times/, 'het gekozen lettertype blijft');
});

test('een al beschadigd bestand krijgt zijn letters terug uit /Contents', () => {
  assert.equal(kiesTekstvakTekst({ appearanceTekst: '\u0000\u0000\u0000\u0000Đ \u0000\u0000\u0000\u0000đ', contents: LATIJN }), LATIJN);
  assert.equal(kiesTekstvakTekst({ appearanceTekst: '\u0000bc', contents: 'heel iets anders' }), '\u0000bc');
  assert.equal(kiesTekstvakTekst({ appearanceTekst: 'a.(\u0000', contents: 'a.(č' }), 'a.(č');
});
