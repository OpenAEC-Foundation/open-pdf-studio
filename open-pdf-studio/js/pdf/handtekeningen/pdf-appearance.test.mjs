import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { PDFDocument, PDFName, degrees } from 'pdf-lib';
import * as mupdf from 'mupdf';
// Installeer de Node-polyfills (DOMMatrix, toHex) voor de gewone app-build.
import 'pdfjs-dist/legacy/build/pdf.mjs';
import { cacheWebFile } from '../../core/platform.js';
import { leesOpslagJson, schrijfOpslagJson } from '../../core/opslag.js';
import {
  importPdfAppearance, previewPdfAppearance, savedPdfAppearances,
  savePdfAppearance, deletePdfAppearance, MAX_LIBRARY_BYTES,
} from './pdf-appearance.js';

const canvas = await import('@napi-rs/canvas').catch(() => null);
const storageKey = 'digitalSignPdfAppearances';
const store = new Map();
const storage = {
  getItem: key => store.get(key) ?? null,
  setItem: (key, value) => store.set(key, value),
  removeItem: key => store.delete(key),
};
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
beforeEach(() => store.clear());

async function artwork(edit = () => {}) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([200, 120]);
  page.setCropBox(20, 20, 160, 80);
  page.setRotation(degrees(90));
  page.node.set(PDFName.of('UserUnit'), pdf.context.obj(2));
  page.drawRectangle({ x: 90, y: 50, width: 20, height: 20 });
  edit(pdf, page);
  return pdf.save();
}

function entry(bytes, name = 'mark.pdf') {
  return { name, base64: Buffer.from(bytes).toString('base64') };
}

test('de originele bytes blijven behouden, de gedraaide uitsnede krijgt een transparante PNG',
  { skip: !canvas && 'geen optionele canvasmodule' }, async () => {
    globalThis.document = { createElement: tag => {
      assert.equal(tag, 'canvas');
      return canvas.createCanvas(1, 1);
    } };
    const bytes = await artwork();
    const blank = await artwork((pdf, page) => page.setCropBox(0, 0, 20, 20));
    await assert.rejects(previewPdfAppearance(entry(blank)), { code: 'empty' });
    const original = entry(bytes);
    const result = await importPdfAppearance(cacheWebFile('C:\\folder\\mark.pdf', bytes));
    assert.deepEqual(savedPdfAppearances(), []);
    assert.equal(result.name, original.name);
    assert.equal(result.base64, original.base64);
    assert.deepEqual(entry(bytes), original);
    assert.deepEqual([result.width, result.height], [160, 320]);
    assert.match(result.preview, /^data:image\/png;base64,/);
    const image = await canvas.loadImage(result.preview);
    assert.deepEqual([image.width, image.height], [512, 1024]);
    const ctx = canvas.createCanvas(512, 1024).getContext('2d');
    ctx.drawImage(image, 0, 0);
    assert.equal(ctx.getImageData(0, 0, 1, 1).data[3], 0);
    assert.equal(ctx.getImageData(256, 512, 1, 1).data[3], 255);
    assert.deepEqual(savePdfAppearance(result), [original]);
    assert.deepEqual(leesOpslagJson(storageKey), [original]);
    assert.deepEqual(await previewPdfAppearance({ ...original, preview: 'https://invalid.example' }), result);
  });

test('weigert ontbrekende, ongeldige en te grote bronnen voor gebruik', async () => {
  await assert.rejects(importPdfAppearance('missing'), { code: 'invalid' });
  for (const text of ['', ' %PDF-1.7', '%PDF-no-document']) {
    await assert.rejects(importPdfAppearance(cacheWebFile('bad', Buffer.from(text))), { code: 'invalid' });
  }
  const huge = new Uint8Array(2 * 1024 * 1024 + 1).fill(32);
  huge.set(await artwork());
  const limit = entry(huge.subarray(0, -1));
  // De bron zelf mag (alleen te groot voor de lijst), één byte meer niet.
  assert.throws(() => savePdfAppearance(limit), { code: 'libraryFull' });
  await assert.rejects(importPdfAppearance(cacheWebFile('big', huge)), { code: 'tooLarge' });
  // Bij deze grens hebben de twee base64-tekenreeksen dezelfde lengte.
  assert.throws(() => savePdfAppearance(entry(huge)), { code: 'tooLarge' });
});

test('ook bij hergebruik geen extra pagina, verborgen annotatie of script', async () => {
  const cases = [
    ['multiplePages', pdf => pdf.addPage()],
    ['annotations', (pdf, page) => {
      const note = pdf.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [10, 10, 20, 20], F: 2 });
      page.node.addAnnot(pdf.context.register(note));
    }],
    ['invalid', pdf => pdf.addJavaScript('test', 'throw Error()')],
  ];
  for (const [code, edit] of cases) {
    const bytes = await artwork(edit);
    await assert.rejects(importPdfAppearance(cacheWebFile('test.pdf', bytes)), { code });
    await assert.rejects(previewPdfAppearance(entry(bytes)), { code });
  }
});

test('weigert versleuteling met en zonder openingswachtwoord', async () => {
  const pdf = mupdf.Document.openDocument(await artwork(), 'application/pdf').asPDF();
  for (const password of ['', 'secret']) {
    const data = pdf.saveToBuffer('encrypt=aes-256,user-password=' + password + ',owner-password=owner');
    await assert.rejects(importPdfAppearance(cacheWebFile('encrypted.pdf', data.asUint8Array().slice())),
      { code: 'encrypted' });
  }
});

test('de lijst bevat alleen namen en PDF-bytes, zonder pad, URL of duplicaten', async () => {
  const item = entry(await artwork());
  const bad = [
    null, { ...item, name: 'C:\\folder\\file.pdf' }, { ...item, name: 'https://invalid.example/file.pdf' },
    { ...item, base64: 'https://invalid.example' }, { ...item, base64: item.base64 + '!' },
    { ...item, base64: 'data:application/pdf;base64,' + item.base64 }, entry(Buffer.from('other')),
  ];
  schrijfOpslagJson(storageKey, [...bad, item, { ...item, preview: 'https://invalid.example' }]);
  assert.deepEqual(savedPdfAppearances(), [item]);
  for (const invalid of bad) assert.throws(() => savePdfAppearance(invalid));
  const renamed = { ...item, name: 'new.pdf' };
  assert.deepEqual(savePdfAppearance(renamed), [renamed]);
  const other = entry(await artwork((pdf, page) => page.setRotation(degrees(0))), renamed.name);
  assert.deepEqual(savePdfAppearance(other), [renamed, other]);
  assert.deepEqual(deletePdfAppearance(item), [other]);
  assert.deepEqual(savedPdfAppearances(), [other]);
});

test('de opgeslagen PDF-bestanden blijven samen onder de grens', async () => {
  const source = await artwork();
  const sized = (length, fill) => {
    const bytes = new Uint8Array(length).fill(fill);
    bytes.set(source);
    return entry(bytes, 'mark ' + fill + '.pdf');
  };
  // Lengtes met verschillende base64-opvulling, samen precies de grens.
  const first = sized(MAX_LIBRARY_BYTES / 2 + 1, 32), second = sized(MAX_LIBRARY_BYTES / 2 - 1, 10);
  savePdfAppearance(first);
  assert.throws(() => savePdfAppearance(sized(MAX_LIBRARY_BYTES / 2, 10)), { code: 'libraryFull' });
  assert.deepEqual(savedPdfAppearances(), [first]);
  assert.deepEqual(savePdfAppearance(second), [first, second]);
  // Hernoemen kost geen ruimte, ook niet in een oude lijst boven de grens.
  const large = sized(MAX_LIBRARY_BYTES, 9);
  schrijfOpslagJson(storageKey, [first, large]);
  const renamed = { ...first, name: 'new.pdf' };
  assert.deepEqual(savePdfAppearance(renamed), [large, renamed]);
  assert.throws(() => savePdfAppearance(entry(source)), { code: 'libraryFull' });
  assert.deepEqual(deletePdfAppearance(large), [renamed]);
});

test('een vol quotum geeft een fout en verdringt geen eerder opgeslagen PDF', async t => {
  const item = entry(await artwork());
  schrijfOpslagJson('andere-instelling', { taal: 'nl' });
  savePdfAppearance(item);
  t.mock.method(storage, 'setItem', () => { throw new Error('quota'); });
  assert.throws(() => savePdfAppearance({ ...item, name: 'changed.pdf' }), { code: 'storageFailed' });
  assert.throws(() => deletePdfAppearance(item), { code: 'storageFailed' });
  assert.deepEqual(savedPdfAppearances(), [item]);
  assert.deepEqual(leesOpslagJson('andere-instelling'), { taal: 'nl' });
});
