// Afdrukken op Android (#1505): het bestand voor het afdrukvenster en de
// aanroep van de brug. Het venster zelf bestaat alleen op een toestel.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFArray, PDFDocument, PDFName, degrees } from 'pdf-lib';
import { afdrukBestand, drukAfOpAndroid, kanAfdrukken } from './android-afdrukken.js';

const N = (s) => PDFName.of(s);

async function pdfMet(vlaggen, { maat = [595, 842], draai = 0 } = {}) {
  const pdf = await PDFDocument.create();
  const pagina = pdf.addPage(maat);
  pagina.setRotation(degrees(draai));
  pdf.addPage(maat);
  const { context } = pdf;
  const annots = vlaggen.map((F, i) => {
    const ap = context.register(context.stream('1 0 0 rg 0 0 50 50 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 50, 50] }));
    return context.register(context.obj({
      Type: 'Annot', Subtype: 'Square', Rect: [10 + i * 60, 10, 60 + i * 60, 60], F, AP: { N: ap },
    }));
  });
  pagina.node.set(N('Annots'), context.obj(annots));
  return pdf.save();
}

const aantal = (pdf) => {
  const a = pdf.context.lookup(pdf.getPage(0).node.get(N('Annots')));
  return a instanceof PDFArray ? a.size() : 0;
};
const vormen = (pdf) => pdf.context.enumerateIndirectObjects()
  .filter(([, o]) => o?.dict?.get(N('Subtype')) === N('Form')).length;

test('markeringen komen in de pagina, wat niet afgedrukt mag worden blijft weg', async () => {
  // Afdrukbaar, niet afdrukbaar, afdrukbaar maar verborgen.
  const r = await afdrukBestand(await pdfMet([4, 0, 6]));
  assert.equal(r.paginas, 2);
  const pdf = await PDFDocument.load(r.bytes);
  assert.equal(aantal(pdf), 0);
  const metEen = await PDFDocument.load((await afdrukBestand(await pdfMet([4]))).bytes);
  const zonder = await PDFDocument.load((await afdrukBestand(await pdfMet([0]))).bytes);
  const inhoud = (p) => String(p.getPage(0).node.Resources()?.get(N('XObject')) || '');
  assert.notEqual(inhoud(metEen), '');
  assert.equal(inhoud(zonder), '');
  assert.ok(vormen(metEen) >= 1);
});

test('de stand van het papier volgt de eerste pagina zoals ze getoond wordt', async () => {
  const stand = async (o) => (await afdrukBestand(await pdfMet([], o))).liggend;
  assert.equal(await stand({}), false);
  assert.equal(await stand({ maat: [842, 595] }), true);
  assert.equal(await stand({ draai: 90 }), true);
  assert.equal(await stand({ maat: [842, 595], draai: 270 }), false);
});

const omgeving = (print) => {
  const roepen = [];
  return {
    roepen,
    brug: { print: (...a) => { roepen.push(a); return print; } },
    huidigeBytes: () => pdfMet([4]),
    schrijfKopie: async (naam, bytes) => { assert.ok(bytes.length > 100); return `/cache/verzenden/${naam}`; },
    naam: () => 'tekening.pdf',
  };
};

test('de brug krijgt pad, naam, aantal pagina\'s en stand', async () => {
  const o = omgeving('');
  await drukAfOpAndroid({}, o);
  assert.deepEqual(o.roepen, [['/cache/verzenden/tekening.pdf', 'tekening.pdf', 2, false]]);
});

test('een fout van de brug bereikt de gebruiker', async () => {
  await assert.rejects(drukAfOpAndroid({}, omgeving('no print service')), /no print service/);
  await assert.rejects(drukAfOpAndroid({}, { ...omgeving(''), brug: {} }), /not available/);
  assert.equal(kanAfdrukken(undefined), false);
  assert.equal(kanAfdrukken({ print() {} }), true);
});
