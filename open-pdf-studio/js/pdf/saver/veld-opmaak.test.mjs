// Getalopmaak van een tekstveld bij het opslaan (#1442): opslaan en herladen.
// De waarde (/V) blijft het getal, de weergave (/AP) toont de opgemaakte tekst.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  PDFDocument, PDFDict, PDFName, PDFString, PDFTextField, decodePDFRawStream,
} from 'pdf-lib';
import { leesVeldOpmaak, zetOpgemaaktTekstveld, rondOpgemaakteVeldenAf } from './veld-opmaak.js';
import { werkVeldWeergavenBij } from './veld-lettertype.js';

const N = (naam) => PDFName.of(naam);

async function maakPdf(script, { naam = 'bedrag', stuurScript = true } = {}) {
  const doc = await PDFDocument.create();
  const pagina = doc.addPage([300, 200]);
  const veld = doc.getForm().createTextField(naam);
  veld.addToPage(pagina, { x: 20, y: 100, width: 150, height: 24 });
  if (stuurScript) {
    const ctx = doc.context;
    const f = ctx.obj({ S: 'JavaScript', JS: PDFString.of(script) });
    veld.acroField.dict.set(N('AA'), ctx.obj({ F: f }));
  }
  return new Uint8Array(await doc.save());
}

// Dezelfde stappen als schrijfFormulierWaarden in saver.js voor één veld.
async function slaOp(bytes, naam, getypt) {
  const doc = await PDFDocument.load(bytes);
  const veld = doc.getForm().getField(naam);
  const wachtrij = [];
  if (!zetOpgemaaktTekstveld(veld, getypt, wachtrij)) veld.setText(getypt);
  werkVeldWeergavenBij(doc);
  rondOpgemaakteVeldenAf(doc, wachtrij);
  return new Uint8Array(await doc.save());
}

function weergaveTekst(veld) {
  const widget = veld.acroField.getWidgets()[0];
  const n = widget.getAppearances().normal;
  const inhoud = new TextDecoder('latin1').decode(decodePDFRawStream(n).decode());
  // pdf-lib schrijft de tekst als hexadecimale tekenreeks: terug naar leesbare tekst.
  return inhoud.replace(/<([0-9A-F]+)> Tj/g, (_, hex) => `(${hex.match(/../g).map((b) => String.fromCharCode(parseInt(b, 16))).join('')}) Tj`);
}

const DOLLAR = 'AFNumber_Format(2, 0, 0, 0, "$", true);';

test('het veld leest zijn opmaakactie uit /AA /F', async () => {
  const doc = await PDFDocument.load(await maakPdf(DOLLAR));
  const opmaak = leesVeldOpmaak(doc.getForm().getTextField('bedrag'));
  assert.equal(opmaak.valuta, '$');
  assert.equal(opmaak.decimalen, 2);
});

test('een veld zonder opmaakactie, of met een andere actie, krijgt geen opmaak', async () => {
  const zonder = await PDFDocument.load(await maakPdf('', { stuurScript: false }));
  assert.equal(leesVeldOpmaak(zonder.getForm().getTextField('bedrag')), null);
  const evil = await PDFDocument.load(await maakPdf(`${DOLLAR} app.alert("x");`));
  assert.equal(leesVeldOpmaak(evil.getForm().getTextField('bedrag')), null);
  const ander = await PDFDocument.load(await maakPdf('app.alert("x");'));
  assert.equal(leesVeldOpmaak(ander.getForm().getTextField('bedrag')), null);
});

test('opslaan en herladen: waarde blijft 1234, weergave toont $1,234.00', async () => {
  const uit = await slaOp(await maakPdf(DOLLAR), 'bedrag', '1234');
  const doc = await PDFDocument.load(uit);
  const veld = doc.getForm().getTextField('bedrag');
  assert.equal(veld.getText(), '1234');
  assert.match(weergaveTekst(veld), /\(\$1,234\.00\) Tj/);
  // De opmaakactie blijft staan voor andere programma's.
  assert.ok(veld.acroField.dict.get(N('AA')) instanceof PDFDict);
  assert.equal(leesVeldOpmaak(veld).valuta, '$');
});

test('tweede keer opslaan met dezelfde waarde laat de weergave staan', async () => {
  const eerste = await slaOp(await maakPdf(DOLLAR), 'bedrag', '1234');
  const tweede = await slaOp(eerste, 'bedrag', '1234');
  const veld = (await PDFDocument.load(tweede)).getForm().getTextField('bedrag');
  assert.equal(veld.getText(), '1234');
  assert.match(weergaveTekst(veld), /\(\$1,234\.00\) Tj/);
});

test('een getypte waarde met scheidingstekens wordt het getal in /V', async () => {
  const uit = await slaOp(await maakPdf(DOLLAR), 'bedrag', '1,234.5');
  const veld = (await PDFDocument.load(uit)).getForm().getTextField('bedrag');
  assert.equal(veld.getText(), '1234.5');
  assert.match(weergaveTekst(veld), /\(\$1,234\.50\) Tj/);
});

test('een waarde die geen getal is blijft zoals getypt, ook in de weergave', async () => {
  const uit = await slaOp(await maakPdf(DOLLAR), 'bedrag', 'n.v.t.');
  const veld = (await PDFDocument.load(uit)).getForm().getTextField('bedrag');
  assert.equal(veld.getText(), 'n.v.t.');
  assert.match(weergaveTekst(veld), /\(n\.v\.t\.\) Tj/);
});

test('een veld zonder opmaakactie schrijft zijn tekst zoals voorheen', async () => {
  const uit = await slaOp(await maakPdf('', { stuurScript: false }), 'bedrag', '1234');
  const veld = (await PDFDocument.load(uit)).getForm().getTextField('bedrag');
  assert.equal(veld.getText(), '1234');
  assert.match(weergaveTekst(veld), /\(1234\) Tj/);
});

test('saver.js roept de opmaak aan voor de weergaven en rondt daarna af', () => {
  const bron = readFileSync(new URL('../saver.js', import.meta.url), 'utf8');
  const i = bron.indexOf('zetOpgemaaktTekstveld(field');
  const j = bron.indexOf('werkVeldWeergavenBij(pdfDocLib, { weigerOntbrekend })');
  const k = bron.indexOf('rondOpgemaakteVeldenAf(pdfDocLib, opgemaakt)');
  assert.ok(i > 0 && j > i && k > j);
  assert.ok(PDFTextField);
});
