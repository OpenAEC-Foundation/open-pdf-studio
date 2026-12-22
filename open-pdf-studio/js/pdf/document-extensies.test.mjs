// Eén lijst met bestandstypen voor elke openroute (#1602).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DOCUMENT_EXTENSIES, documentSoort } from './document-extensies.js';
import { isOpenableDocumentPath, createFileOpenQueue } from './queued-load.js';
import { isCadTekening } from './cad-import-logica.js';
import { isDwfBestand } from './dwfx/dwf-soort.js';

const bron = (pad) => readFileSync(new URL(pad, import.meta.url), 'utf8');

test('every type File > Open accepts is openable from a path', () => {
  assert.deepEqual([...DOCUMENT_EXTENSIES].sort(), ['dwf', 'dwfx', 'dwg', 'dxf', 'epub', 'pdf']);
  for (const ext of DOCUMENT_EXTENSIES) {
    assert.equal(isOpenableDocumentPath(`C:\\map\\Blad 1.${ext.toUpperCase()}`), true, ext);
  }
  assert.equal(documentSoort('C:/a.b/plan.DWG'), 'cad');
  assert.equal(documentSoort('plan.dwfx'), 'dwf');
  for (const pad of ['notes.txt', 'dwg', 'map/.dxf', '', null]) assert.equal(documentSoort(pad), null, String(pad));
});

test('the list agrees with the CAD and DWF recognisers', () => {
  for (const ext of DOCUMENT_EXTENSIES) {
    assert.equal(isCadTekening(`a.${ext}`), documentSoort(`a.${ext}`) === 'cad', ext);
    assert.equal(isDwfBestand(`a.${ext}`), documentSoort(`a.${ext}`) === 'dwf', ext);
  }
});

test('the queue gives drawings to the converter, in order, and tabs to the rest', async () => {
  const documents = [];
  const log = [];
  const openFiles = createFileOpenQueue({
    documents: () => documents,
    createTab: (filePath) => { documents.push({ filePath }); return { index: documents.length - 1 }; },
    switchToTab: () => {},
    loadPDF: async (filePath) => { log.push(`load:${filePath}`); },
    openConverted: async (filePath) => { log.push(`convert:${filePath}`); },
  });
  await openFiles(['C:/a.dwg', 'C:/b.pdf', 'C:/c.dxf', 'C:/d.dwfx', 'C:/e.txt']);
  assert.deepEqual(documents.map((d) => d.filePath), ['C:/b.pdf'], 'a drawing gets no tab of its own');
  assert.deepEqual(log, ['convert:C:/a.dwg', 'load:C:/b.pdf', 'convert:C:/c.dxf', 'convert:C:/d.dwfx']);
});

test('the open routes use the shared list', () => {
  assert.match(bron('./loader.js'), /openFileDialog\(\[\.\.\.DOCUMENT_EXTENSIES\]/);
  assert.match(bron('../main.js'), /openConverted: openOmzetten,/);
  assert.match(bron('../ui/setup.js'), /documentSoort\(filePath\)/);
  const rust = bron('../../src-tauri/src/document_extensies.rs');
  assert.match(rust, /include_str!\("\.\.\/\.\.\/js\/pdf\/document-extensies\.json"\)/);
  const lib = bron('../../src-tauri/src/lib.rs');
  assert.doesNotMatch(lib, /ends_with\("\.pdf"\)\.then\(\|\| arg/);
  assert.match(lib, /document_extensies::is_document_pad\(arg\)\.then/);
});
