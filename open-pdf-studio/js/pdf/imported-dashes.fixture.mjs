import { PDFDocument, PDFName } from 'pdf-lib';
export const IMPORTED_DASHES = [[6, 6], [12, 6, 2, 6], [12, 6, 2, 6, 2, 6], [18, 6]];
export async function importedDashPdf(patterns = IMPORTED_DASHES) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([500, 500]);
  const ctx = doc.context;
  page.node.set(PDFName.of('Annots'), ctx.obj(patterns.map((dash, i) => {
    const y = 420 - i * 70;
    const ap = ctx.register(ctx.flateStream(`q 1 0 0 RG 2 w [${dash.join(' ')}] 0 d 10 5 m 410 5 l S Q`, {
      Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 420, 10], Resources: {},
    }));
    return ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Line', Rect: [40, y-5, 460, y+5],
      L: [50, y, 450, y], C: [1, 0, 0], F: 4, BS: { S: 'D', W: 2, D: dash }, AP: { N: ap } }));
  })));
  return doc.save();
}
