// Page objects: list a page's drawing as objects and remove chosen objects
// (or subpaths) from the content, leaving everything else as it was.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, PDFString, StandardFonts, degrees } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { listPageObjects, removePageObjects, removePageObjectsFromBytes, pageSpaceMatrix } from './page-objects.js';
import { apply } from './redaction/geometry.js';
import { streamBytes } from './redaction/pdf-values.js';

// A sheet like a drawing: a window (rectangles and lines), an arrow whose
// line is in the SAME path as a wall line, a two-run text line, a clipping
// path and a form placed twice.
async function fixture({ rotate = 0 } = {}) {
  const pdf = await PDFDocument.create();
  const ctx = pdf.context;
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage([842, 595]);
  if (rotate) page.setRotation(degrees(rotate));
  const fontName = 'F1';
  const formContent = '0 0 1 RG 1 w 0 0 m 50 0 l S BT /F1 9 Tf 0 4 Td (FORMTEXT) Tj ET';
  const form = ctx.register(ctx.flateStream(formContent, {
    Type: 'XObject', Subtype: 'Form', BBox: [0, -5, 60, 20],
    Resources: { Font: { [fontName]: font.ref } },
  }));
  const res = ctx.obj({ Font: { [fontName]: font.ref }, XObject: { Fm1: form } });
  page.node.set(PDFName.of('Resources'), res);
  const content = [
    '0 0 0 RG 0.8 w 120 320 120 12 re S',                          // window frame
    '126 324 m 234 324 l 126 328 m 234 328 l S',                    // window lines: one path, 2 subpaths
    '180 556 m 180 230 l 205 230 l 40 100 m 800 100 l S',           // arrow leader + a wall line in one path
    '0 0 0 rg 175 546 m 180 556 l 185 546 l h f',                   // arrowhead
    'BT /F1 13 Tf 210 226 Td (NOTE ) Tj (KEEPME) Tj ET',            // two runs on one line
    'q 300 300 100 100 re W n 0 1 0 rg 300 300 200 200 re f Q',     // clip-only path + clipped fill
    'q 1 0 0 1 500 500 cm /Fm1 Do Q',                               // form, placement 1
    'q 1 0 0 1 600 500 cm /Fm1 Do Q',                               // form, placement 2
  ].join('\n');
  page.node.set(PDFName.of('Contents'), ctx.register(ctx.flateStream(content)));
  return new Uint8Array(await pdf.save());
}

async function pdfjsItems(bytes) {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0, isEvalSupported: false }).promise;
  const page = await doc.getPage(1);
  const tc = await page.getTextContent();
  return tc.items.filter((i) => i.str.trim()).map((i) => ({ str: i.str, x: i.transform[4], y: i.transform[5] }));
}

const objectsOf = async (bytes) => listPageObjects(await PDFDocument.load(bytes), 0).objects;

test('lists paths with their subpaths and text runs, in app page space', async () => {
  const objs = await objectsOf(await fixture());
  const paths = objs.filter((o) => o.kind === 'path');
  const texts = objs.filter((o) => o.kind === 'text');
  // frame, window lines, leader+wall, arrowhead, clipped fill, 2× form line
  assert.equal(paths.length, 7);
  const leader = paths.find((p) => p.subpaths.length === 2 && p.subpaths[1].segments[0][0] === 40);
  assert.ok(leader, 'leader and wall line form one path with two subpaths');
  // App space: y measured from the top (595 - 556 = 39).
  assert.deepEqual(leader.subpaths[0].segments[0], [180, 39, 180, 365]);
  assert.equal(leader.stroke, true);
  assert.equal(texts.length, 4);   // NOTE, KEEPME, 2× FORMTEXT
  const note = texts.find((t) => t.text === 'NOTE ');
  assert.ok(note.bbox[1] < 369 && note.bbox[3] > 365, 'text box around the baseline at y 369');
  assert.ok(objs.some((o) => o.id.startsWith('x')), 'objects inside the form carry the form prefix');
  // The clip-only path is not an object; the clipped fill is.
  assert.equal(paths.filter((p) => p.fill && !p.stroke).length, 2);
});

test('removing one subpath keeps the other subpaths of the same path', async () => {
  const bytes = await fixture();
  const objs = await objectsOf(bytes);
  const leader = objs.find((o) => o.kind === 'path' && o.subpaths.length === 2 && o.subpaths[1].segments[0][0] === 40);
  const { bytes: out, stats } = await removePageObjectsFromBytes(bytes, 0, [{ id: leader.id, subpaths: [0] }]);
  assert.equal(stats.subpaths, 1);
  const after = await objectsOf(out);
  assert.ok(!after.some((o) => o.kind === 'path' && o.subpaths.some((sp) => sp.segments.some((s) => s[0] === 180 && s[1] === 39 && s[2] === 180 && s[3] === 365))), 'leader gone');
  assert.ok(after.some((o) => o.kind === 'path' && o.subpaths.some((sp) => sp.segments.some((s) => s[0] === 40 && s[2] === 800))), 'wall line kept');
  // Everything else still there.
  assert.equal(after.filter((o) => o.kind === 'path').length, 7);
  assert.equal(after.filter((o) => o.kind === 'text').length, 4);
});

test('removing a text run keeps the position of the run after it', async () => {
  const bytes = await fixture();
  const objs = await objectsOf(bytes);
  const note = objs.find((o) => o.kind === 'text' && o.text === 'NOTE ');
  const keepBefore = objs.find((o) => o.kind === 'text' && o.text === 'KEEPME');
  const { bytes: out } = await removePageObjectsFromBytes(bytes, 0, [{ id: note.id }]);
  const strs = (await pdfjsItems(out)).map((i) => i.str).join(' ');
  assert.ok(!strs.includes('NOTE'), 'NOTE not extractable any more');
  assert.ok(strs.includes('KEEPME'), 'KEEPME still there');
  const keepAfter = (await objectsOf(out)).find((o) => o.kind === 'text' && o.text === 'KEEPME');
  for (let k = 0; k < 4; k++) assert.ok(Math.abs(keepAfter.bbox[k] - keepBefore.bbox[k]) < 0.01, `KEEPME moved: ${keepBefore.bbox} → ${keepAfter.bbox}`);
  // And pdf.js puts it where the line had it: 210 + the width of "NOTE ".
  const it = (await pdfjsItems(out)).find((i) => i.str.includes('KEEPME'));
  assert.ok(Math.abs(it.x - keepBefore.bbox[0]) < 0.01, `pdf.js x ${it.x} vs ${keepBefore.bbox[0]}`);
});

test('removing a whole path, the arrowhead and the text: nothing else changes', async () => {
  const bytes = await fixture();
  const objs = await objectsOf(bytes);
  const head = objs.find((o) => o.kind === 'path' && o.fill && o.subpaths[0].closed && o.bbox[1] === 39);
  const texts = objs.filter((o) => o.kind === 'text' && !o.id.includes('/'));
  const { bytes: out } = await removePageObjectsFromBytes(bytes, 0, [{ id: head.id }, ...texts.map((t) => ({ id: t.id }))]);
  const after = await objectsOf(out);
  assert.ok(!after.some((o) => o.id === head.id && o.bbox[1] === 39));
  const strs = (await pdfjsItems(out)).map((i) => i.str).join(' ');
  assert.ok(!/NOTE|KEEPME/.test(strs));
  assert.equal((strs.match(/FORMTEXT/g) || []).length, 2, 'form text untouched');
  assert.equal(after.filter((o) => o.kind === 'path').length, 6);
});

test('an object inside a form is removed from that placement only', async () => {
  const bytes = await fixture();
  const objs = await objectsOf(bytes);
  const formTexts = objs.filter((o) => o.kind === 'text' && o.id.includes('/'));
  assert.equal(formTexts.length, 2);
  const first = formTexts.sort((a, b) => a.bbox[0] - b.bbox[0])[0];
  const { bytes: out, stats } = await removePageObjectsFromBytes(bytes, 0, [{ id: first.id }]);
  assert.equal(stats.forms, 1);
  const items = await pdfjsItems(out);
  const ft = items.filter((i) => i.str === 'FORMTEXT');
  assert.equal(ft.length, 1, 'one placement keeps its text');
  assert.ok(ft[0].x > 590, 'the second placement (x 600) is the one kept');
});

test('a stale or unknown id is refused, nothing is written', async () => {
  const bytes = await fixture();
  await assert.rejects(removePageObjectsFromBytes(bytes, 0, [{ id: 'p:99999' }]), (e) => e.code === 'PAGE_OBJECTS_NOT_FOUND');
  await assert.rejects(removePageObjectsFromBytes(bytes, 0, [{ id: 'nonsense' }]), (e) => e.code === 'PAGE_OBJECTS_BAD_ID');
});

test('rotated page: geometry is in the page as shown', async () => {
  const bytes = await fixture({ rotate: 90 });
  const pdf = await PDFDocument.load(bytes);
  const M = pageSpaceMatrix(pdf.getPages()[0]);
  // Rotated 90°: shown 595 wide, 842 tall; PDF (0,0) lands at the top-left.
  assert.deepEqual(apply(M, 0, 0).map(Math.round), [0, 0]);
  assert.deepEqual(apply(M, 0, 595).map(Math.round), [595, 0]);
  assert.deepEqual(apply(M, 842, 0).map(Math.round), [0, 842]);
});

test('saved file opens and renders the remaining text in pdf.js', async () => {
  const bytes = await fixture();
  const pdf = await PDFDocument.load(bytes);
  const objs = listPageObjects(pdf, 0).objects;
  removePageObjects(pdf, 0, objs.filter((o) => o.kind === 'path' && !o.id.includes('/')).map((o) => ({ id: o.id })));
  const out = new Uint8Array(await pdf.save());
  const after = await objectsOf(out);
  assert.equal(after.filter((o) => o.kind === 'path' && !o.id.includes('/')).length, 0);
  const strs = (await pdfjsItems(out)).map((i) => i.str).join(' ');
  for (const w of ['NOTE', 'KEEPME']) assert.ok(strs.includes(w), w);
  assert.equal((strs.match(/FORMTEXT/g) || []).length, 2);
});

test('moving a text run moves only it; the run after it stays put', async () => {
  const { movePageObjectsFromBytes } = await import('./page-objects.js');
  const bytes = await fixture();
  const objs = await objectsOf(bytes);
  const note = objs.find((o) => o.kind === 'text' && o.text === 'NOTE ');
  const keep = objs.find((o) => o.kind === 'text' && o.text === 'KEEPME');
  const { bytes: out, stats } = await movePageObjectsFromBytes(bytes, 0, [{ id: note.id, dx: 30, dy: -12 }]);
  assert.equal(stats.moved, 1);
  const after = await objectsOf(out);
  const n2 = after.find((o) => o.kind === 'text' && o.text === 'NOTE ');
  const k2 = after.find((o) => o.kind === 'text' && o.text === 'KEEPME');
  assert.ok(Math.abs(n2.bbox[0] - (note.bbox[0] + 30)) < 0.01 && Math.abs(n2.bbox[1] - (note.bbox[1] - 12)) < 0.01, `NOTE at ${n2.bbox}`);
  for (let k = 0; k < 4; k++) assert.ok(Math.abs(k2.bbox[k] - keep.bbox[k]) < 0.01, `KEEPME moved: ${k2.bbox}`);
  const items = await pdfjsItems(out);
  const it = items.find((i) => i.str.includes('NOTE'));
  assert.ok(Math.abs(it.x - (210 + 30)) < 0.01 && Math.abs(it.y - (226 + 12)) < 0.01, `pdf.js NOTE at ${it.x},${it.y}`);
});

test('moving a path moves all its subpaths', async () => {
  const { movePageObjectsFromBytes } = await import('./page-objects.js');
  const bytes = await fixture({ rotate: 90 });
  const objs = await objectsOf(bytes);
  const frame = objs.find((o) => o.kind === 'path' && o.subpaths.length === 1 && o.subpaths[0].segments.length === 4 && o.stroke && !o.fill);
  const { bytes: out } = await movePageObjectsFromBytes(bytes, 0, [{ id: frame.id, dx: 10, dy: 5 }]);
  // Ids are for one revision: the moved frame is found by its shape again.
  const f2 = (await objectsOf(out)).find((o) => o.kind === 'path' && o.subpaths.length === 1 && o.subpaths[0].segments.length === 4 && o.stroke && !o.fill);
  assert.deepEqual(f2.bbox.map((v) => Math.round(v * 100) / 100), [frame.bbox[0] + 10, frame.bbox[1] + 5, frame.bbox[2] + 10, frame.bbox[3] + 5].map((v) => Math.round(v * 100) / 100));
});

// One page with the given content; `setup(ctx)` returns extra resources.
async function sheet(content, setup = () => ({})) {
  const pdf = await PDFDocument.create();
  const ctx = pdf.context;
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage([400, 300]);
  page.node.set(PDFName.of('Resources'), ctx.obj({ Font: { F1: font.ref }, ...setup(ctx, font) }));
  page.node.set(PDFName.of('Contents'), ctx.register(ctx.stream(content)));
  return { pdf, page, ctx };
}
const contentOf = (pdf) => {
  const s = pdf.context.lookup(pdf.getPage(0).node.get(PDFName.of('Contents')));
  return new TextDecoder('latin1').decode(streamBytes(s));
};
const code = (c) => (e) => e.code === c;

test('an id of the wrong kind, a form or subpath that is not there: refused and unchanged', async () => {
  const { pdf } = await sheet('0 0 m 10 10 l S BT /F1 9 Tf (A) Tj ET');
  const before = contentOf(pdf);
  const { objects } = listPageObjects(pdf, 0);
  const path = objects.find((o) => o.kind === 'path'), text = objects.find((o) => o.kind === 'text');
  const op = (o) => o.id.split(':')[1];
  for (const id of [`t:${op(path)}`, `p:${op(text)}`, `x${op(path)}/p:1`]) {
    assert.throws(() => removePageObjects(pdf, 0, [{ id }]), code('PAGE_OBJECTS_NOT_FOUND'), id);
  }
  assert.throws(() => removePageObjects(pdf, 0, [{ id: path.id, subpaths: [3] }]), code('PAGE_OBJECTS_NOT_FOUND'));
  assert.throws(() => removePageObjects(pdf, 0, [{ id: path.id, subpaths: [] }]), code('PAGE_OBJECTS_BAD_ID'));
  assert.equal(contentOf(pdf), before);
});

test('removing an object leaves every other byte alone; a clipping path keeps its clip', async () => {
  const { pdf } = await sheet('q  1 0 0 RG\n0 0 m 10 10 l S % note\n5 5 20 20 re W S Q');
  const [line, clip] = listPageObjects(pdf, 0).objects;
  assert.equal(clip.clip, true);
  removePageObjects(pdf, 0, [{ id: line.id }, { id: clip.id }]);
  const after = contentOf(pdf);
  assert.ok(after.startsWith('q  1 0 0 RG\n'));
  assert.match(after, /% note\n5 5 20 20 re W\s+n\s+Q/);
  assert.ok(!after.includes('10 10 l'));
});

test('unknown font widths: refused when later text on the line depends on them', async () => {
  const { movePageObjects } = await import('./page-objects.js');
  const make = () => sheet('BT /X 9 Tf 10 10 Td (AB) Tj (CD) Tj ET');
  for (const change of [
    (pdf, id) => removePageObjects(pdf, 0, [{ id }]),
    (pdf, id) => movePageObjects(pdf, 0, [{ id, dx: 1, dy: 1 }]),
  ]) {
    const { pdf } = await make();
    const [first, last] = listPageObjects(pdf, 0).objects;
    assert.equal(first.knownWidths, false);
    assert.throws(() => change(pdf, first.id), code('PAGE_OBJECTS_FONT_UNKNOWN'));
    change(pdf, last.id);
  }
});

test('the layer of an object, and the page space with a crop box and a user unit', async () => {
  const { pdf, page, ctx } = await sheet('/OC /L0 BDC 20 40 m 30 40 l S EMC 0 0 m 1 1 l S', (c) => ({
    Properties: { L0: c.register(c.obj({ Type: 'OCG', Name: PDFString.of('Doors') })) },
  }));
  page.setCropBox(10, 20, 200, 100);
  page.node.set(PDFName.of('UserUnit'), ctx.obj(2));
  const [door, loose] = listPageObjects(pdf, 0).objects;
  assert.equal(door.layer, 'Doors');
  assert.equal(loose.layer, null);
  assert.deepEqual(door.subpaths[0].segments[0], [20, 160, 40, 160]);
  const { getDocument: open } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const shown = await (await open({ data: new Uint8Array(await pdf.save()), verbosity: 0 }).promise).getPage(1);
  assert.deepEqual([...shown.getViewport({ scale: 1 }).convertToViewportPoint(20, 40)], [20, 160]);
});
