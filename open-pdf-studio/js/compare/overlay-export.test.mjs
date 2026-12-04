// Save the overlay as a PDF (#1362): which pairs, the page of the overlay, the
// placement of both pages, and the PDF itself: vectors, each side in its
// colour through a soft mask, the old side multiplied over the new one.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PDFDocument, PDFName, PDFDict, PDFArray, PDFStream, PDFString, PDFOperator, rgb, degrees, decodePDFRawStream,
} from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  exportPairs, overlayLook, overlayFileName, overlayPageBox, placementMatrix, rectOnPage, showsOldPage, showsMarkings,
  hexToRgb, mergeLayers, buildOverlayPdf, buildOverlayImagePdf, MARKING_COLOURS, CONTOUR_PT,
} from './overlay-export.js';
import { alignmentMatrix, applyPoint } from './alignment.js';
import { PT_PER_MM } from './detect-plan.js';

const HIER = dirname(fileURLToPath(import.meta.url));
const lees = (p) => readFileSync(join(HIER, p), 'utf8').replace(/\r\n/g, '\n');
const N = (s) => PDFName.of(s);
const near = (a, b, eps = 1e-2) => Math.abs(a - b) <= eps;
const nearAll = (a, b, eps) => a.length === b.length && a.every((v, i) => near(v, b[i], eps));

// --- which pairs ---------------------------------------------------------------------

test('the pair on screen, or every matched pair once in the order of the list', () => {
  const cur = { old: 2, new: 3 };
  const list = [{ old: 1, new: 1 }, { old: 2, new: null }, { old: null, new: 2 }, { old: 3, new: 4 }, { old: 1, new: 1 }];
  assert.deepEqual(exportPairs('current', list, cur), [cur]);
  assert.deepEqual(exportPairs('all', list, cur), [{ old: 1, new: 1 }, { old: 3, new: 4 }]);
  assert.deepEqual(exportPairs('all', [], cur), [cur], 'without a pairing list: the pair on screen');
  assert.deepEqual(exportPairs('all', [{ old: 1, new: null }], cur), [cur]);
  assert.deepEqual(exportPairs('all', null, cur), [cur]);
});

// --- the look ------------------------------------------------------------------------

test('the look follows the view: side by side has no overlay, colours belong to the overlay mode', () => {
  assert.equal(overlayLook({ mode: 'side', colours: true }), null);
  const o = overlayLook({ mode: 'overlay', colours: true, oldColour: '#ff0000', newColour: '#0000ff' });
  assert.deepEqual([o.mode, o.colours, o.oldColour, o.newColour, o.oldHex], ['overlay', true, [1, 0, 0], [0, 0, 1], '#ff0000']);
  assert.equal(showsOldPage(o), true);
  const plain = overlayLook({ mode: 'overlay' });
  assert.equal(plain.colours, false);
  assert.equal(showsOldPage(plain), false, 'the plain overlay shows the new page only');
  const split = overlayLook({ mode: 'split', colours: true, split: 0.3 });
  assert.deepEqual([split.colours, split.split, showsOldPage(split)], [false, 0.3, true]);
  assert.equal(showsOldPage(overlayLook({ mode: 'split', split: 0 })), false);
  assert.equal(overlayLook({ mode: 'split', split: 7 }).split, 1);
  assert.equal(overlayLook({ mode: 'split', split: NaN }).split, 0.5);
  // An unknown mode is the overlay, as in the view; bad colours fall back.
  const d = overlayLook({ mode: 'whatever', colours: true, oldColour: 'red' });
  assert.deepEqual([d.mode, d.oldHex, d.newHex], ['overlay', '#dc2626', '#2563eb']);
  assert.deepEqual(hexToRgb('#2563eb').map((v) => Math.round(v * 255)), [0x25, 0x63, 0xeb]);
  assert.equal(hexToRgb('blue'), null);
});

test('markings show when a style and a kind are on', () => {
  assert.equal(showsMarkings(overlayLook({ mode: 'overlay' })), true);
  assert.equal(showsMarkings(overlayLook({ mode: 'overlay', showBox: false, showContour: false })), false);
  assert.equal(showsMarkings(overlayLook({ mode: 'overlay', visibleTypes: { added: false, removed: false, modified: false } })), false);
  assert.equal(showsMarkings(overlayLook({ mode: 'overlay', showBox: false, visibleTypes: { added: false, removed: true, modified: false } })), true);
  assert.equal(showsMarkings(null), false);
});

test('the proposed file name comes from both file names', () => {
  assert.equal(overlayFileName('plan-A.pdf', 'plan-B.pdf', 'overlay'), 'plan-A - plan-B-overlay.pdf');
  assert.equal(overlayFileName('plan.pdf', 'plan.PDF', 'overlay'), 'plan-overlay.pdf', 'two versions of one file');
  assert.equal(overlayFileName('', 'new.pdf'), 'new-overlay.pdf');
  assert.equal(overlayFileName(null, null), 'compare-overlay.pdf');
  assert.equal(overlayFileName('a:b.pdf', 'c/d.pdf', 'x'), 'a_b - c_d-x.pdf', 'no characters a file name cannot have');
  assert.equal(overlayFileName('dir\\old.pdf', 'new?.pdf'), 'dir_old - new_-overlay.pdf');
});

// --- page and placement -------------------------------------------------------------

const A = { width: 400, height: 300 };
const colours = overlayLook({ mode: 'overlay', colours: true });

test('the page is the new page, and with coloured sides the union with the old page as shown', () => {
  const identity = alignmentMatrix({}, A, A);
  assert.deepEqual(overlayPageBox(A, A, identity, colours), { x: 0, y: 0, width: 400, height: 300 });
  // The old page 10 mm to the right and 5 mm up sticks out on those sides.
  const shifted = alignmentMatrix({ dx: 10, dy: -5 }, A, A);
  const box = overlayPageBox(A, A, shifted, colours);
  assert.ok(nearAll([box.x, box.y, box.width, box.height], [0, -5 * PT_PER_MM, 400 + 10 * PT_PER_MM, 300 + 5 * PT_PER_MM]));
  // A larger old sheet about the same centre.
  const big = overlayPageBox(A, { width: 600, height: 500 }, alignmentMatrix({}, { width: 600, height: 500 }, A), colours);
  assert.deepEqual(big, { x: -100, y: -100, width: 600, height: 500 });
  // Half scale: the old page lies inside the new one.
  assert.deepEqual(overlayPageBox(A, A, alignmentMatrix({ scale: 0.5 }, A, A), colours), { x: 0, y: 0, width: 400, height: 300 });
  // A quarter turn about the centre.
  const turned = overlayPageBox(A, A, alignmentMatrix({ rotation: 90 }, A, A), colours);
  assert.ok(nearAll([turned.x, turned.y, turned.width, turned.height], [0, -50, 400, 400]));
  // Without coloured sides the old page never widens the page.
  assert.deepEqual(overlayPageBox(A, A, shifted, overlayLook({ mode: 'overlay' })), { x: 0, y: 0, width: 400, height: 300 });
  assert.deepEqual(overlayPageBox(A, A, shifted, overlayLook({ mode: 'split' })), { x: 0, y: 0, width: 400, height: 300 });
  assert.deepEqual(overlayPageBox(A, null, null, colours), { x: 0, y: 0, width: 400, height: 300 });
});

// The same point through the view: form -> view (y down) -> new page -> overlay page (y up).
function expected(box, srcHeight, matrix, x, y) {
  const [vx, vy] = matrix ? applyPoint(matrix, x, srcHeight - y) : [x, srcHeight - y];
  return [vx - box.x, box.height - (vy - box.y)];
}

test('both pages land where the view shows them', () => {
  const cases = [
    { old: A, new: A, align: {} },
    { old: A, new: A, align: { dx: 10, dy: -5 } },
    { old: { width: 600, height: 500 }, new: A, align: { dx: 3, dy: 4, rotation: 12, scale: 0.75 } },
    { old: { width: 300, height: 400 }, new: A, align: { rotation: 90 } },
    { old: A, new: { width: 842, height: 595 }, align: { rotation: -33, scale: 1.4, dx: -20 } },
  ];
  for (const c of cases) {
    const matrix = alignmentMatrix(c.align, c.old, c.new);
    const box = overlayPageBox(c.new, c.old, matrix, colours);
    const mNew = placementMatrix(box, c.new.height);
    const mOld = placementMatrix(box, c.old.height, matrix);
    for (const [x, y] of [[0, 0], [c.old.width, 0], [0, c.old.height], [c.old.width, c.old.height], [37, 91]]) {
      const [px, py] = applyPoint(mOld, x, y);
      assert.ok(nearAll([px, py], expected(box, c.old.height, matrix, x, y)), `old ${JSON.stringify(c.align)} ${x},${y}`);
      // Everything of the old page lies on the overlay page.
      assert.ok(px >= -0.01 && py >= -0.01 && px <= box.width + 0.01 && py <= box.height + 0.01, `old page inside ${JSON.stringify(c.align)}`);
    }
    for (const [x, y] of [[0, 0], [c.new.width, c.new.height], [12, 34]]) {
      assert.ok(nearAll(applyPoint(mNew, x, y), expected(box, c.new.height, null, x, y)), `new ${x},${y}`);
    }
  }
  // Identity on equal pages: both placements are the identity.
  const box = overlayPageBox(A, A, alignmentMatrix({}, A, A), colours);
  assert.deepEqual(placementMatrix(box, 300), [1, 0, 0, 1, 0, 0]);
  assert.deepEqual(placementMatrix(box, 300, alignmentMatrix({}, A, A)), [1, 0, 0, 1, 0, 0]);
});

test('a change of the new page lands on the overlay page, y up', () => {
  const box = { x: -20, y: -10, width: 500, height: 400 };
  assert.deepEqual(rectOnPage(box, { x: 100, y: 50, width: 30, height: 20 }), { x: 120, y: 400 - 10 - 50 - 20, width: 30, height: 20 });
  assert.deepEqual(rectOnPage({ x: 0, y: 0, width: 400, height: 300 }, { x: 0, y: 0, width: 400, height: 300 }), { x: 0, y: 0, width: 400, height: 300 });
});

// --- the PDF -------------------------------------------------------------------------

async function source(pages) {
  const doc = await PDFDocument.create();
  for (const p of pages) {
    const page = doc.addPage([p.width, p.height]);
    if (p.rotate) page.setRotation(degrees(p.rotate));
    if (p.unit) page.node.set(N('UserUnit'), doc.context.obj(p.unit));
    page.drawRectangle({ x: 50, y: p.height - 100, width: 100, height: 40, color: rgb(0, 0, 0) });
    if (p.text) page.drawText(p.text, { x: 50, y: 60, size: 20 });
  }
  return new Uint8Array(await doc.save());
}

const OLD = () => source([{ width: 400, height: 300, text: 'OLD first' }, { width: 400, height: 300, text: 'OLD second' }]);
const NEW = () => source([{ width: 400, height: 300, text: 'NEW first' }, { width: 420, height: 300, text: 'NEW second' }]);

async function text(bytes) {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0, isEvalSupported: false }).promise;
  const out = [];
  for (let p = 1; p <= doc.numPages; p++) {
    out.push((await (await doc.getPage(p)).getTextContent()).items.map((i) => i.str).join(' '));
  }
  return out;
}

const content = (stream) => new TextDecoder().decode(decodePDFRawStream(stream).decode());
function pageContent(page) {
  const c = page.node.Contents();
  const streams = c instanceof PDFArray ? c.asArray().map((r) => page.doc.context.lookup(r)) : [c];
  return streams.map(content).join('\n');
}
function xobjects(page) {
  const x = page.node.Resources().lookup(N('XObject'), PDFDict);
  return Object.fromEntries(x.entries().map(([k, v]) => [k.decodeText(), page.doc.context.lookup(v, PDFStream)]));
}

test('plain overlay: the new page as vectors on a page of its size, with the markings of the view', async () => {
  const changes = [
    { type: 'added', x: 200, y: 170, width: 120, height: 40 },
    { type: 'removed', x: 10, y: 20, width: 30, height: 15 },
    { type: 'modified', x: 300, y: 250, width: 20, height: 10 },
    { type: 'added', x: NaN, y: 0, width: 1, height: 1 },
  ];
  const look = overlayLook({ mode: 'overlay', visibleTypes: { added: true, removed: false, modified: true } });
  const r = await buildOverlayPdf({
    oldSource: { key: 'old', bytes: await OLD() }, newSource: { key: 'new', bytes: await NEW() },
    pairs: [{ oldPage: 1, newPage: 1, alignment: { dx: 10 }, changes }], look, meta: { title: 'T', subject: 'S' },
  });
  assert.deepEqual(r.pages, [{ width: 400, height: 300, markings: 2 }]);
  const doc = await PDFDocument.load(r.bytes);
  assert.equal(doc.getPageCount(), 1);
  assert.deepEqual(doc.getPage(0).getSize(), { width: 400, height: 300 });
  assert.equal(doc.getTitle(), 'T');
  assert.equal(doc.getSubject(), 'S');
  // Text stays text, and only the new page is there.
  assert.deepEqual(await text(r.bytes), ['NEW first']);
  const page = doc.getPage(0);
  const x = xobjects(page);
  assert.equal(Object.keys(x).length, 1);
  assert.match(Object.keys(x)[0], /^OPSNew/);
  // The markings: a fill and a contour per visible change, at their place.
  const c = pageContent(page).replace(/\s+/g, ' ');
  assert.equal((c.match(/ re f/g) || []).length, 1 + 2, 'white paper and two filled markings');
  assert.match(c, / 200 90 120 40 re f/, 'the added change, y up: 300 - 170 - 40');
  assert.match(c, / 300 40 20 10 re f/);
  assert.doesNotMatch(c, / 10 265 30 15 re/, 'removed is switched off');
  // The contour lies inside the rectangle, half its width from the edge.
  const i = CONTOUR_PT / 2;
  const contour = / (\S+) w (\S+) (\S+) (\S+) (\S+) re S/.exec(c);
  assert.ok(contour, c);
  assert.ok(nearAll(contour.slice(1).map(Number), [CONTOUR_PT, 200 + i, 90 + i, 120 - 2 * i, 40 - 2 * i], 1e-3));
  assert.equal((c.match(/ re S/g) || []).length, 2);
  // Colours and coverage as on screen.
  const g = page.node.Resources().lookup(N('ExtGState'), PDFDict).entries().map(([, v]) => doc.context.lookup(v, PDFDict));
  const alphas = g.map((d) => (d.get(N('ca')) || d.get(N('CA'))).asNumber()).sort();
  assert.deepEqual(alphas, [0.28, 0.95], 'one state per coverage, shared by the markings');
  assert.deepEqual(MARKING_COLOURS.added.fill.rgb.map((v) => Math.round(v * 255)), [22, 163, 74]);
  assert.deepEqual([MARKING_COLOURS.removed.fill.alpha, MARKING_COLOURS.modified.stroke.alpha], [0.28, 0.95]);
});

test('markings switched off leave none', async () => {
  const r = await buildOverlayPdf({
    oldSource: { key: 'old', bytes: await OLD() }, newSource: { key: 'new', bytes: await NEW() },
    pairs: [{ oldPage: 1, newPage: 1, changes: [{ type: 'added', x: 1, y: 1, width: 5, height: 5 }] }],
    look: overlayLook({ mode: 'overlay', showBox: false, showContour: false }),
  });
  assert.equal(r.pages[0].markings, 0);
  const doc = await PDFDocument.load(r.bytes);
  assert.equal(doc.getPage(0).node.Resources().lookupMaybe(N('ExtGState'), PDFDict)?.entries().length || 0, 0);
});

test('coloured overlay: each side a group in its colour through a luminosity mask, the old one multiplied', async () => {
  const look = overlayLook({ mode: 'overlay', colours: true, oldColour: '#dc2626', newColour: '#2563eb' });
  const r = await buildOverlayPdf({
    oldSource: { key: 'old', bytes: await OLD() }, newSource: { key: 'new', bytes: await NEW() },
    pairs: [{ oldPage: 1, newPage: 1, alignment: { dx: 10 }, changes: [] }], look,
  });
  // The page is the union: the old page lies 10 mm to the right.
  assert.ok(near(r.pages[0].width, 400 + 10 * PT_PER_MM) && r.pages[0].height === 300);
  const doc = await PDFDocument.load(r.bytes);
  const page = doc.getPage(0);
  const ctx = doc.context;
  const x = xobjects(page);
  const names = Object.keys(x);
  const sideNew = x[names.find((n) => n.startsWith('OPSNew'))];
  const sideOld = x[names.find((n) => n.startsWith('OPSOld'))];
  assert.ok(sideNew && sideOld);
  // The page: white, the new side, then the old side with Multiply.
  const c = pageContent(page).replace(/\s+/g, ' ');
  assert.match(c, /\/OPSNew\S* Do q \/OPSMultiply\S* gs \/OPSOld\S* Do Q/);
  const gs = page.node.Resources().lookup(N('ExtGState'), PDFDict);
  const multiply = gs.entries().map(([, v]) => ctx.lookup(v, PDFDict)).find((d) => d.get(N('BM')));
  assert.equal(String(multiply.get(N('BM'))), '/Multiply');
  assert.equal(multiply.get(N('SMask')), undefined, 'the blend mode is not on a masked fill');

  for (const [side, colour, dx] of [[sideNew, [0x25, 0x63, 0xeb], 0], [sideOld, [0xdc, 0x26, 0x26], 10 * PT_PER_MM]]) {
    const group = side.dict.lookup(N('Group'), PDFDict);
    assert.equal(String(group.get(N('S'))), '/Transparency');
    // White, then the colour through the mask.
    const m1 = /^1 1 1 rg 0 0 \S+ 300 re f \/M gs (\S+) (\S+) (\S+) rg 0 0 \S+ 300 re f$/.exec(content(side));
    assert.ok(m1, content(side));
    assert.deepEqual(m1.slice(1).map((v) => Math.round(Number(v) * 255)), colour);
    const mask = side.dict.lookup(N('Resources'), PDFDict).lookup(N('ExtGState'), PDFDict).lookup(N('M'), PDFDict).lookup(N('SMask'), PDFDict);
    assert.equal(String(mask.get(N('S'))), '/Luminosity');
    assert.deepEqual(mask.lookup(N('BC'), PDFArray).asArray().map((v) => v.asNumber()), [1, 1, 1], 'outside the page is paper');
    // Darkness becomes coverage: 1 - x.
    const tr = mask.lookup(N('TR'), PDFDict);
    assert.deepEqual(tr.lookup(N('C0'), PDFArray).asArray().map((v) => v.asNumber()), [1]);
    assert.deepEqual(tr.lookup(N('C1'), PDFArray).asArray().map((v) => v.asNumber()), [0]);
    assert.equal(tr.get(N('N')).asNumber(), 1);
    // The mask is the page itself, as vectors, on white, at its place.
    const g = mask.lookup(N('G'), PDFStream);
    const m2 = /q (\S+) (\S+) (\S+) (\S+) (\S+) (\S+) cm \/P Do Q$/.exec(content(g));
    assert.ok(m2, content(g));
    assert.ok(nearAll(m2.slice(1).map(Number), [1, 0, 0, 1, dx, 0]));
    const form = g.dict.lookup(N('Resources'), PDFDict).lookup(N('XObject'), PDFDict).lookup(N('P'), PDFStream);
    assert.equal(String(form.dict.get(N('Subtype'))), '/Form');
    assert.match(content(form), /BT[\s\S]*ET/, 'the page content, text included');
  }
});

test('split line: the old page left of the line, clipped, the new page right of it', async () => {
  const look = overlayLook({ mode: 'split', split: 0.25 });
  const r = await buildOverlayPdf({
    oldSource: { key: 'old', bytes: await OLD() }, newSource: { key: 'new', bytes: await NEW() },
    pairs: [{ oldPage: 2, newPage: 2, alignment: {}, changes: [] }], look,
  });
  assert.deepEqual(r.pages, [{ width: 420, height: 300, markings: 0 }]);
  const doc = await PDFDocument.load(r.bytes);
  const c = pageContent(doc.getPage(0)).replace(/\s+/g, ' ');
  // 0.25 x 420 = 105: the clip, white under the old page, the old page about the centres (10 pt to the right).
  assert.match(c, /q 0 0 105 300 re W n 1 1 1 rg 0 0 105 300 re f 1 0 0 1 10 0 cm \/OPSOld\S* Do Q/);
  assert.match(c, / 105 0 m 105 300 l S/, 'the line itself');
  assert.deepEqual((await text(r.bytes))[0].split(/\s+/).sort(), ['NEW', 'OLD', 'second', 'second']);
});

test('every pair gets its own page, with its own alignment, and a page used twice is embedded once', async () => {
  const bytes = await NEW();
  const r = await buildOverlayPdf({
    // Both sides from the same file.
    oldSource: { key: 'same', bytes }, newSource: { key: 'same', bytes },
    pairs: [
      { oldPage: 1, newPage: 2, alignment: {} },
      { oldPage: 1, newPage: 1, alignment: { dy: 20 } },
    ],
    look: overlayLook({ mode: 'overlay', colours: true }),
  });
  assert.equal(r.pages.length, 2);
  assert.deepEqual([r.pages[0].width, r.pages[0].height], [420, 300], 'the smaller old page lies inside the new one');
  assert.ok(near(r.pages[1].height, 300 + 20 * PT_PER_MM) && r.pages[1].width === 400);
  const doc = await PDFDocument.load(r.bytes);
  assert.equal(doc.getPageCount(), 2);
  // Page 1 of the source is on both pages, once in the file.
  const forms = doc.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFStream
    && String(o.dict.get(N('Subtype'))) === '/Form' && /BT/.test(content(o)));
  assert.equal(forms.length, 2, 'two source pages, not three');
});

test('a turned source page and a user unit come out as the view shows them', async () => {
  const turned = await source([{ width: 400, height: 300, rotate: 90, text: 'turned' }]);
  const r = await buildOverlayPdf({
    oldSource: { key: 'o', bytes: await OLD() }, newSource: { key: 'n', bytes: turned },
    pairs: [{ oldPage: 1, newPage: 1 }], look: overlayLook({ mode: 'overlay' }),
  });
  assert.deepEqual(r.pages[0], { width: 300, height: 400, markings: 0 });
  const doc = await PDFDocument.load(r.bytes);
  assert.equal(doc.getPage(0).getRotation().angle, 0, 'upright, without /Rotate');
  const form = Object.values(xobjects(doc.getPage(0)))[0];
  // A quarter turn clockwise in the form matrix.
  assert.deepEqual(form.dict.lookup(N('Matrix'), PDFArray).asArray().map((v) => v.asNumber()), [0, -1, 1, 0, 0, 400]);

  const scaled = await source([{ width: 200, height: 150, unit: 2, text: 'unit' }]);
  const u = await buildOverlayPdf({
    oldSource: { key: 'o', bytes: await OLD() }, newSource: { key: 'n', bytes: scaled },
    pairs: [{ oldPage: 1, newPage: 1 }], look: overlayLook({ mode: 'overlay', colours: true }),
  });
  assert.deepEqual([u.pages[0].width, u.pages[0].height], [400, 300], 'a user unit of 2 doubles the page, which then equals the old one');
});

test('a markup stored in a source file is part of the page', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 300]);
  page.drawText('page', { x: 20, y: 20, size: 12 });
  const ap = doc.context.register(doc.context.stream('1 0 0 rg 0 0 50 20 re f', {
    Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 50, 20],
  }));
  const annot = doc.context.register(doc.context.obj({
    Type: 'Annot', Subtype: 'Square', Rect: [100, 100, 150, 120], F: 4, AP: { N: ap },
  }));
  page.node.set(N('Annots'), doc.context.obj([annot]));
  const r = await buildOverlayPdf({
    oldSource: { key: 'o', bytes: await OLD() }, newSource: { key: 'n', bytes: new Uint8Array(await doc.save()) },
    pairs: [{ oldPage: 1, newPage: 1 }], look: overlayLook({ mode: 'overlay' }),
  });
  const out = await PDFDocument.load(r.bytes);
  assert.equal(out.getPage(0).node.Annots()?.size() || 0, 0, 'no annotation on the overlay page');
  const form = Object.values(xobjects(out.getPage(0)))[0];
  assert.match(content(form), /1 0 0 1 100 100 cm \/OPSFlat\S* Do/, 'the appearance is drawn at its rectangle');
  const inner = form.dict.lookup(N('Resources'), PDFDict).lookup(N('XObject'), PDFDict);
  assert.equal(inner.entries().length, 1);
});

// A source with two layers, one of them off by default.
async function layered(name) {
  const doc = await PDFDocument.create();
  const p = doc.addPage([200, 200]);
  const hidden = doc.context.register(doc.context.obj({ Type: 'OCG', Name: PDFString.of(`${name} hidden`) }));
  const shown = doc.context.register(doc.context.obj({ Type: 'OCG', Name: PDFString.of(`${name} shown`) }));
  p.node.normalizedEntries().Resources.set(N('Properties'), doc.context.obj({ OCv: hidden, OCz: shown }));
  p.pushOperators(PDFOperator.of('BDC', [N('OC'), N('OCv')]));
  p.drawRectangle({ x: 20, y: 20, width: 60, height: 60, color: rgb(0, 0, 1) });
  p.pushOperators(PDFOperator.of('EMC'), PDFOperator.of('BDC', [N('OC'), N('OCz')]));
  p.drawRectangle({ x: 120, y: 120, width: 60, height: 60, color: rgb(1, 0, 0) });
  p.pushOperators(PDFOperator.of('EMC'));
  doc.catalog.set(N('OCProperties'), doc.context.obj({ OCGs: [hidden, shown], D: { Order: [hidden, shown], OFF: [hidden] } }));
  return new Uint8Array(await doc.save());
}

const layerNames = (doc, refs) => refs.map((r) => doc.context.lookup(r, PDFDict).lookup(N('Name'), PDFString).decodeText()).sort();

test('layers that a source leaves off stay off, for both sources', async () => {
  const look = overlayLook({ mode: 'overlay', colours: true });
  const r = await buildOverlayPdf({
    oldSource: { key: 'o', bytes: await layered('old') }, newSource: { key: 'n', bytes: await layered('new') },
    pairs: [{ oldPage: 1, newPage: 1 }], look,
  });
  const doc = await PDFDocument.load(r.bytes);
  const props = doc.catalog.lookup(N('OCProperties'), PDFDict);
  assert.deepEqual(layerNames(doc, props.lookup(N('OCGs'), PDFArray).asArray()), ['new hidden', 'new shown', 'old hidden', 'old shown']);
  const d = props.lookup(N('D'), PDFDict);
  assert.deepEqual(layerNames(doc, d.lookup(N('OFF'), PDFArray).asArray()), ['new hidden', 'old hidden']);
  assert.equal(d.lookup(N('Order'), PDFArray).size(), 4);

  // One source with layers: its own /OCProperties; none: none.
  const one = await PDFDocument.load((await buildOverlayPdf({
    oldSource: { key: 'o', bytes: await OLD() }, newSource: { key: 'n', bytes: await layered('new') },
    pairs: [{ oldPage: 1, newPage: 1 }], look,
  })).bytes);
  assert.deepEqual(layerNames(one, one.catalog.lookup(N('OCProperties'), PDFDict).lookup(N('D'), PDFDict).lookup(N('OFF'), PDFArray).asArray()), ['new hidden']);
  const none = await PDFDocument.load((await buildOverlayPdf({
    oldSource: { key: 'o', bytes: await OLD() }, newSource: { key: 'n', bytes: await NEW() },
    pairs: [{ oldPage: 1, newPage: 1 }], look,
  })).bytes);
  assert.equal(none.catalog.get(N('OCProperties')), undefined);
  // The plain overlay does not touch the old source at all.
  const plain = await PDFDocument.load((await buildOverlayPdf({
    oldSource: { key: 'o', bytes: await layered('old') }, newSource: { key: 'n', bytes: await NEW() },
    pairs: [{ oldPage: 1, newPage: 1 }], look: overlayLook({ mode: 'overlay' }),
  })).bytes);
  assert.equal(plain.catalog.get(N('OCProperties')), undefined);
});

test('a source with base state OFF: all layers off but those it turns on', async () => {
  const doc = await PDFDocument.create();
  const a = doc.context.register(doc.context.obj({ Type: 'OCG', Name: PDFString.of('a') }));
  const b = doc.context.register(doc.context.obj({ Type: 'OCG', Name: PDFString.of('b') }));
  const c = doc.context.register(doc.context.obj({ Type: 'OCG', Name: PDFString.of('c') }));
  const first = doc.context.obj({ OCGs: [a, b], D: { BaseState: 'OFF', ON: [b] } });
  const second = doc.context.obj({ OCGs: [c], D: { OFF: [c], AS: [c] } });
  const merged = mergeLayers(doc.context, [first, second]);
  assert.deepEqual(merged.lookup(N('OCGs'), PDFArray).asArray(), [a, b, c]);
  const d = merged.lookup(N('D'), PDFDict);
  assert.deepEqual(d.lookup(N('OFF'), PDFArray).asArray(), [a, c]);
  assert.deepEqual(d.lookup(N('AS'), PDFArray).asArray(), [c]);
  assert.equal(d.get(N('BaseState')), undefined);
  assert.equal(mergeLayers(doc.context, []), null);
});

test('what cannot be saved is refused', async () => {
  const base = { oldSource: { key: 'o', bytes: await OLD() }, newSource: { key: 'n', bytes: await NEW() } };
  await assert.rejects(buildOverlayPdf({ ...base, pairs: [{ oldPage: 1, newPage: 1 }], look: overlayLook({ mode: 'side' }) }), /no overlay/);
  await assert.rejects(buildOverlayPdf({ ...base, pairs: [], look: overlayLook({ mode: 'overlay' }) }), /no page pairs/);
  await assert.rejects(buildOverlayPdf({ ...base, pairs: [{ oldPage: 1, newPage: 9 }], look: overlayLook({ mode: 'overlay' }) }), /page 9 does not exist/);
  // The old page only counts when it is drawn.
  const ok = await buildOverlayPdf({ ...base, pairs: [{ oldPage: 9, newPage: 1 }], look: overlayLook({ mode: 'overlay' }) });
  assert.equal(ok.pages.length, 1);
  await assert.rejects(buildOverlayPdf({ ...base, pairs: [{ oldPage: 9, newPage: 1 }], look: overlayLook({ mode: 'split' }) }), /page 9 does not exist/);
});

// A 2 x 2 px PNG.
const PNG = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==',
  'base64',
));

test('page images: one page per image, at the size of the overlay page', async () => {
  const bytes = await buildOverlayImagePdf({
    pages: [{ image: PNG, width: 428.3, height: 300 }, { image: PNG, width: 842, height: 595 }], meta: { title: 'T' },
  });
  const doc = await PDFDocument.load(bytes);
  assert.equal(doc.getPageCount(), 2);
  assert.deepEqual(doc.getPage(0).getSize(), { width: 428.3, height: 300 });
  assert.deepEqual(doc.getPage(1).getSize(), { width: 842, height: 595 });
  assert.equal(doc.getTitle(), 'T');
});

// --- the view ------------------------------------------------------------------------

test('the view offers the pair on screen and all pairs, and loads the export code on demand', () => {
  const view = lees('../solid/components/compare/CompareView.jsx');
  assert.match(view, /await import\('\.\.\/\.\.\/\.\.\/compare\/overlay-export-run\.js'\)/);
  assert.doesNotMatch(view, /^import .*overlay-export/m, 'no static import of the export code');
  assert.match(view, /saveOverlay\('current'\)/);
  assert.match(view, /saveOverlay\('all'\)/);
  // Side by side has no overlay: the button is off there.
  assert.match(view, /disabled=\{!!overlayBusy\(\) \|\| !singlePane\(\)\}/);
  // The app side writes through the usual save dialog.
  const run = lees('./overlay-export-run.js');
  assert.match(run, /saveFileDialog\(overlayFileName\(/);
  assert.match(run, /await writeBinaryFile\(path, bytes\)/);
});

test('every language has the texts of the export, with the page count in "all"', () => {
  const keys = ['button', 'hint', 'needOverlay', 'current', 'all', 'saved', 'savedImages', 'failed', 'fileSuffix'];
  for (const taal of readdirSync(join(HIER, '../i18n/locales'))) {
    const o = JSON.parse(lees(`../i18n/locales/${taal}/ribbon.json`)).compare.overlayExport;
    assert.deepEqual(Object.keys(o).sort(), [...keys].sort(), taal);
    assert.ok(o.all.includes('{{count}}'), `${taal} keeps {{count}}`);
    assert.ok(o.fileSuffix && !/[\\/:*?"<>|\s]/.test(o.fileSuffix), `${taal} file suffix is usable in a file name`);
  }
  const nl = JSON.parse(lees('../i18n/locales/nl/ribbon.json')).compare.overlayExport;
  assert.equal(nl.button, 'Overlay opslaan als PDF');
});
