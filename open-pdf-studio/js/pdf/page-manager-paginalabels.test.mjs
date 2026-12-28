import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { PDFDocument } from 'pdf-lib';

// Paginalabels (#580) en paginabewerkingen: een naam verhuist mee met zijn
// pagina, en ongedaan maken / opnieuw doen zetten de labels van die stand
// terug. De app-modules eromheen zijn vervangen (page-manager-test-hooks.mjs);
// page-manager.js, pagina-labels(-app).js en pdf-lib zijn echt.
register('./page-manager-test-hooks.mjs', import.meta.url);
const pm = await import('./page-manager.js');

const SLEUTEL = 'geheugen/bladen.pdf';

async function bytesMet(aantal) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < aantal; i++) doc.addPage([200, 200]);
  return new Uint8Array(await doc.save());
}

async function opstelling(aantal, labels, { dirty = true } = {}) {
  const bytes = await bytesMet(aantal);
  const cache = new Map([[SLEUTEL, bytes]]);
  const doc = {
    id: 'doc-labels',
    filePath: SLEUTEL,
    pdfDoc: { numPages: aantal, destroy() {} },
    annotations: [],
    pageRotations: {},
    currentPage: 1,
    pageLabels: labels,
    pageLabelsDirty: dirty,
  };
  const undo = [];
  globalThis.window = { __TAURI__: {} };
  globalThis.__pmTest = {
    impl: {
      getActiveDocument: () => doc,
      getCachedPdfBytes: (k) => cache.get(k),
      setCachedPdfBytes: (k, b) => { cache.set(k, b); },
      isTauri: () => false,
      getDocument: ({ data }) => ({
        promise: PDFDocument.load(data).then((d) => ({ numPages: d.getPageCount(), destroy() {} })),
      }),
      recordPageStructure: (...a) => { undo.push(a); },
    },
  };
  return { doc, undo };
}

const ongedaan = (stap) => pm.restorePageState(stap[0], stap[1], stap[2], stap[3]);
const opnieuw = (stap) => pm.restorePageState(stap[4], stap[5], stap[6], stap[7]);

test('verwijderen: de namen schuiven mee, ongedaan maken en opnieuw doen zetten ze terug', async () => {
  const o = await opstelling(4, ['Cover', 'S-101', 'S-102', 'S-103']);
  await pm.deletePages([2]);
  assert.deepEqual(o.doc.pageLabels, ['Cover', 'S-102', 'S-103']);
  assert.equal(o.doc.pageLabelsDirty, true, 'de bytes dragen de oude labels: opnieuw schrijven bij opslaan');
  await ongedaan(o.undo[0]);
  assert.deepEqual(o.doc.pageLabels, ['Cover', 'S-101', 'S-102', 'S-103']);
  await opnieuw(o.undo[0]);
  assert.deepEqual(o.doc.pageLabels, ['Cover', 'S-102', 'S-103']);
});

test('verplaatsen: elke naam blijft bij zijn pagina, ook na ongedaan maken', async () => {
  const o = await opstelling(3, ['A-1', 'A-2', 'A-3']);
  await pm.reorderPages([3, 1, 2]);
  assert.deepEqual(o.doc.pageLabels, ['A-3', 'A-1', 'A-2']);
  await ongedaan(o.undo[0]);
  assert.deepEqual(o.doc.pageLabels, ['A-1', 'A-2', 'A-3']);
});

test('lege pagina invoegen: de nieuwe pagina krijgt haar nummer', async () => {
  const o = await opstelling(2, ['Cover', 'S-101']);
  await pm.insertBlankPages('after', 1, 1, 100, 100);
  assert.deepEqual(o.doc.pageLabels, ['Cover', '2', 'S-101']);
});

test('zonder labels blijft alles bij paginanummers en wordt niets bewerkt', async () => {
  const o = await opstelling(3, null, { dirty: false });
  await pm.deletePages([1]);
  assert.equal(o.doc.pageLabels, null);
  assert.equal(o.doc.pageLabelsDirty, false);
});

test('paste keeps selected labels and bookmark targets in clipboard order, including repeated pastes (#1674)', async () => {
  const source = await opstelling(4, ['Cover', '2', 'Plan', 'Detail']);
  source.doc.bookmarks = [
    { id: 'a', title: 'Plan', page: 3, parentId: null, sortOrder: 0 },
    { id: 'b', title: 'Cover', page: 1, parentId: 'a', sortOrder: 0, top: 70, bold: true },
    { id: 'c', title: 'Excluded', page: 4, parentId: null, sortOrder: 1 },
    { id: 'd', title: 'Notes', page: 2, parentId: 'c', sortOrder: 0 },
  ];
  await pm.copyPages([3, 1, 2]);
  source.doc.pageLabels[2] = 'Changed';
  source.doc.bookmarks[0].title = 'Changed';

  const { doc, undo } = await opstelling(2, ['Start', 'End']);
  const original = [{ id: 'a', title: 'End', page: 2, parentId: null, sortOrder: 0 }];
  doc.bookmarks = original;
  await pm.pastePage(1);
  assert.deepEqual(doc.pageLabels, ['Start', 'Plan', 'Cover', '4', 'End']);
  assert.equal(doc.bookmarks.length, 4);
  const byTitle = title => doc.bookmarks.find(b => b.title === title);
  assert.equal(byTitle('End').page, 5);
  assert.equal(byTitle('Plan').page, 2);
  assert.equal(byTitle('Notes').page, 4);
  assert.equal(byTitle('Notes').parentId, null);
  const child = byTitle('Cover');
  assert.equal(child.page, 3);
  assert.equal(child.parentId, byTitle('Plan').id);
  assert.equal(child.top, 70);
  assert.equal(child.bold, true);
  assert.equal(undo.length, 1);
  const step = undo[0];
  const snapshot = structuredClone(doc.bookmarks);
  await pm.restorePageState(...step.slice(0, 4), { bookmarks: step[8].bookmarks.old });
  assert.deepEqual(doc.pageLabels, ['Start', 'End']);
  assert.deepEqual(doc.bookmarks, original);
  await pm.restorePageState(...step.slice(4, 8), { bookmarks: step[8].bookmarks.new });
  assert.deepEqual(doc.pageLabels, ['Start', 'Plan', 'Cover', '4', 'End']);
  assert.deepEqual(doc.bookmarks, snapshot);

  await pm.pastePage(0);
  assert.deepEqual(doc.pageLabels, ['Plan', 'Cover', '3', 'Start', 'Plan', 'Cover', '7', 'End']);
  assert.equal(new Set(doc.bookmarks.map(b => b.id)).size, 7);
  for (const b of doc.bookmarks.filter(b => b.title === 'Cover')) {
    assert.equal(doc.bookmarks.find(p => p.id === b.parentId).page, b.page - 1);
  }
});

test('pasting an unlabelled page shifts existing bookmarks without creating labels (#1674)', async () => {
  const { doc } = await opstelling(2, null);
  doc.bookmarks = [{ id: 'end', title: 'End', page: 2, parentId: null }];
  await pm.copyPage(1);
  await pm.pastePage(1);
  assert.equal(doc.pageLabels, null);
  assert.deepEqual(doc.bookmarks.map(b => b.page), [3]);
});
