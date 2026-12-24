// The page objects calls on an open document: revision check, read-only
// documents, one undo step, and nothing written when the document changed.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, PDFName } from 'pdf-lib';
import { maakPageObjectsApi } from './page-objects-api.js';

async function opstelling(over = {}) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([200, 100]);
  page.node.set(PDFName.of('Contents'), pdf.context.register(pdf.context.stream('0 0 m 10 10 l S 20 20 m 30 30 l S')));
  const s = {
    doc: { id: 'd', pdfDoc: { numPages: 1 }, currentPage: 1, pageRotations: {}, annotations: [{ id: 'a', page: 1 }] },
    bytes: new Uint8Array(await pdf.save()), revision: 'd0', steps: [], reloads: 0,
  };
  s.api = maakPageObjectsApi({
    activeDocument: () => s.doc,
    revisionOf: () => s.revision,
    rotationOf: () => 0,
    bytesOf: () => s.bytes,
    readOnlyReason: () => null,
    async reloadFromBytes(bytes) { s.bytes = bytes; s.reloads++; },
    recordPageStructure(...args) { s.steps.push(args); s.revision = `d${s.steps.length}`; },
    ...over,
  });
  return s;
}

test('remove and move: one undo step each, with the old and the new bytes', async () => {
  const s = await opstelling();
  const oud = s.bytes;
  const { revision, objects } = await s.api.read(1);
  assert.equal(objects.length, 2);
  const r = await s.api.remove(1, [{ id: objects[0].id }], { revision });
  assert.deepEqual(r, { paths: 1, subpaths: 1, texts: 0, forms: 0, revision: 'd1' });
  assert.equal(s.steps.length, 1);
  assert.equal(s.steps[0][0], oud);
  assert.equal(s.steps[0][4], s.bytes);
  const over = await s.api.read(1);
  assert.equal(over.objects.length, 1);
  const m = await s.api.move(1, [{ id: over.objects[0].id, dx: 5, dy: 5 }], { revision: over.revision });
  assert.deepEqual(m, { moved: 1, forms: 0, revision: 'd2' });
  assert.deepEqual((await s.api.read(1)).objects[0].bbox, [25, 75, 35, 85]);
});

test('an old revision, a read-only document or a change in between: nothing is written', async () => {
  const s = await opstelling();
  const { objects } = await s.api.read(1);
  await assert.rejects(s.api.remove(1, [{ id: objects[0].id }], { revision: 'd9' }), (e) => e.code === 'PAGE_OBJECTS_STALE');
  const bezig = s.api.remove(1, [{ id: objects[0].id }]);
  s.revision = 'd5';
  await assert.rejects(bezig, (e) => e.code === 'PAGE_OBJECTS_STALE');
  assert.equal(s.reloads + s.steps.length, 0);
  const dicht = await opstelling({ readOnlyReason: () => 'The document is protected' });
  await assert.rejects(dicht.api.remove(1, [{ id: objects[0].id }]), /protected/);
  assert.equal(dicht.reloads, 0);
  await assert.rejects(s.api.read(2), (e) => e.code === 'PAGE_OBJECTS_NO_PAGE');
});
