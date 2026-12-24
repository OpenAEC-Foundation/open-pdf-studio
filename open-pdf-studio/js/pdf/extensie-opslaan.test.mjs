// Een annotatie van een extensie overleeft een fout in die extensie (#621).
//
// Gooit serializeToPdf, dan schreef de saver niets: het origineel was al uit
// /Annots gehaald, dus de markering van de gebruiker was weg. Nu gaat ze als
// /Square met de gegevens van de extensie het bestand in, zoals bij een
// extensie die alleen tekent.
//
// plugin-pdf.js wordt hier vóór de testhaken geladen, zodat de saver de echte
// versie gebruikt (de haken vervangen alleen modules die nog niet geladen zijn).

import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, PDFHexString, PDFName, PDFString, decodePDFRawStream } from 'pdf-lib';
import { createPluginPdfAnnotation, readPluginPdfAnnotation } from '../plugins/plugin-pdf.js';
import { leegBlad, opslaan } from './rondgang.testhulp.mjs';

const extensieAnnotatie = {
  id: 'ext1', type: 'plafondsysteem', page: 1, x: 100, y: 100, width: 200, height: 80,
  author: 'User', subject: 'plafond', opacity: 1, printable: true,
};

test('een extensie die bij opslaan een fout geeft, kost de markering niet', async () => {
  const handler = {
    getBounds: (a) => ({ x: a.x, y: a.y, width: a.width, height: a.height }),
    serializeToPdf: () => { throw new Error('kapot'); },
  };
  const bytes = await opslaan(await leegBlad(), [extensieAnnotatie], {
    impl: {
      getAnnotationType: (type) => (type === 'plafondsysteem' ? handler : undefined),
      createPluginPdfAnnotation,
      readPluginPdfAnnotation,
    },
  });
  const doc = await PDFDocument.load(bytes);
  const annots = doc.getPage(0).node.Annots()?.asArray() || [];
  assert.equal(annots.length, 1, 'de markering staat er nog');
  const dict = doc.context.lookup(annots[0]);
  assert.equal(dict.get(PDFName.of('Subtype')).toString(), '/Square');
  const terug = readPluginPdfAnnotation(dict, doc.context);
  assert.equal(terug.type, 'plafondsysteem');
  assert.equal(terug.width, 200);
  assert.equal(dict.get(PDFName.of('AP')), undefined, 'zonder render geen afbeelding');
});

test('createPluginPdfAnnotation zonder afbeelding bewaart alleen de gegevens', async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage([400, 300]);
  const dict = await createPluginPdfAnnotation(pdf, extensieAnnotatie, [20, 210, 120, 270], null);
  assert.equal(readPluginPdfAnnotation(dict, pdf.context).id, 'ext1');
  assert.equal(dict.get(PDFName.of('AP')), undefined);
});

// serializeToPdf may return the annotation dictionary itself (#1596).
const eigenBouw = (extra = {}) => ({
  getBounds: (a) => ({ x: a.x, y: a.y, width: a.width, height: a.height }),
  ...extra,
});
const bewaar = async (handler, annotaties = [extensieAnnotatie]) => PDFDocument.load(await opslaan(await leegBlad(), annotaties, {
  impl: {
    getAnnotationType: (type) => (type === 'plafondsysteem' ? handler : undefined),
    createPluginPdfAnnotation, readPluginPdfAnnotation,
  },
}));
const annotsVan = (doc) => (doc.getPage(0).node.Annots()?.asArray() || []).map((r) => doc.context.lookup(r));

test('a dictionary returned by serializeToPdf goes on the page with its own appearance', async () => {
  let gedeeld = null;
  const handler = eigenBouw({
    async serializeToPdf({ pdfDoc, annotation: a, convertX, convertY }) {
      const ctx = pdfDoc.context;
      gedeeld ||= ctx.register(ctx.stream('0 0 m 200 80 l S', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 200, 80] }));
      const dict = ctx.obj({
        Type: 'Annot', Subtype: 'Square', F: 4, AP: { N: gedeeld },
        Rect: [convertX(a.x), convertY(a.y + a.height), convertX(a.x + a.width), convertY(a.y)],
      });
      dict.set(ctx.obj('OPS_Subtype'), PDFString.of('plugin'));
      dict.set(ctx.obj('OPS_PluginData'), PDFHexString.fromText(JSON.stringify(a)));
      return dict;
    },
  });
  // Two markups share one appearance; the opacity of one must not reach the other.
  const doc = await bewaar(handler, [{ ...extensieAnnotatie, opacity: 0.5 }, { ...extensieAnnotatie, id: 'ext2', y: 300 }]);
  const annots = annotsVan(doc);
  assert.equal(annots.length, 2);
  assert.deepEqual(annots.map((d) => readPluginPdfAnnotation(d, doc.context).id), ['ext1', 'ext2']);
  for (const d of annots) {
    const ap = d.lookup(PDFName.of('AP')).lookup(PDFName.of('N'));
    assert.equal(new TextDecoder().decode(decodePDFRawStream(ap).decode()).trim(), '0 0 m 200 80 l S');
  }
});

test('serializeToPdf that returns nothing adds no annotation, as before', async () => {
  assert.equal(annotsVan(await bewaar(eigenBouw({ serializeToPdf: async () => undefined }))).length, 0);
});

test('a returned dictionary without /Rect does not cost the markup', async () => {
  const doc = await bewaar(eigenBouw({ serializeToPdf: async ({ pdfDoc }) => pdfDoc.context.obj({ Type: 'Annot', Subtype: 'Square' }) }));
  const annots = annotsVan(doc);
  assert.equal(annots.length, 1);
  assert.equal(readPluginPdfAnnotation(annots[0], doc.context).id, 'ext1');
});
