import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, PDFArray } from 'pdf-lib';
import { verzamelLinkDoelen, zetLinkDoelen } from './pagina-kopie-links.js';

// Drie pagina's; pagina 1 heeft een link naar pagina 3 (/Dest) en een naar pagina 2 (GoTo).
async function maak() {
  const doc = await PDFDocument.create();
  const [p1, p2, p3] = [doc.addPage([200, 200]), doc.addPage([200, 200]), doc.addPage([200, 200])];
  const ctx = doc.context;
  const link = (extra) => ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 10, 10], ...extra }));
  const naar = (p) => ctx.obj([p.ref, 'XYZ', 0, 100, null]);
  const l1 = link({ Dest: naar(p3) });
  const l2 = link({ A: ctx.obj({ S: 'GoTo', D: naar(p2) }) });
  const l3 = link({ A: ctx.obj({ S: 'URI', URI: ctx.obj('https://example.org') }) });
  p1.node.set(PDFName.of('Annots'), ctx.obj([l1, l2, l3]));
  return { doc, p1, p2, p3 };
}

const doelVan = (pagina, j) => {
  const dict = pagina.node.lookup(PDFName.of('Annots'), PDFArray).lookup(j);
  const dest = dict.lookup(PDFName.of('Dest')) || dict.lookup(PDFName.of('A')).lookup(PDFName.of('D'));
  return dest.get(0);
};

test('verzamelt alleen links naar een pagina van het document, met hun plek', async () => {
  const { doc } = await maak();
  assert.deepEqual(verzamelLinkDoelen(doc, [0]), [
    { kopie: 0, annot: 0, doel: 2 },
    { kopie: 0, annot: 1, doel: 1 },
  ]);
  assert.deepEqual(verzamelLinkDoelen(doc, [1]), []);
});

test('zet de doelen van gekopieerde pagina’s terug op een pagina van het document', async () => {
  const { doc, p2, p3 } = await maak();
  const doelen = verzamelLinkDoelen(doc, [0]);
  // De kopie via een ander document, zoals het klembord: de doelpagina's komen als losse objecten mee.
  const klem = await PDFDocument.create();
  const [kopie] = await klem.copyPages(doc, [0]);
  klem.addPage(kopie);
  const bestemming = await PDFDocument.load(await klem.save());
  const ontvanger = await PDFDocument.create();
  const [nieuw] = await ontvanger.copyPages(bestemming, [0]);
  const naarPaginas = [ontvanger.addPage(), ontvanger.addPage()];
  ontvanger.insertPage(0, nieuw);
  assert.equal(doelVan(nieuw, 0) instanceof Object, true);
  const refs = [naarPaginas[0].ref, naarPaginas[1].ref, naarPaginas[1].ref];
  const gezet = zetLinkDoelen([nieuw], doelen, (t) => refs[t]);
  assert.equal(gezet, 2);
  assert.equal(doelVan(nieuw, 0), naarPaginas[1].ref);
  assert.equal(doelVan(nieuw, 1), naarPaginas[1].ref);
  void p2; void p3;
});

test('een doel zonder pagina laat de link ongemoeid', async () => {
  const { doc } = await maak();
  const doelen = verzamelLinkDoelen(doc, [0]);
  const klem = await PDFDocument.create();
  const [kopie] = await klem.copyPages(doc, [0]);
  klem.addPage(kopie);
  const voor = doelVan(kopie, 0);
  assert.equal(zetLinkDoelen([kopie], doelen, () => null), 0);
  assert.equal(doelVan(kopie, 0), voor);
});
