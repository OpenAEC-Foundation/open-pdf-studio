// Counting blocks and repeated shapes in the drawing itself (#1341).
import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, PDFName, PDFString, degrees } from 'pdf-lib';
import { countDrawingParts } from './drawing-parts.js';
import { drawPartHighlight, partAt, setPartHighlight } from './part-highlight.js';

const DOOR = '0 0 m 0 30 l 30 30 16.6 30 30 16.6 0 0 c S 0 0 3 30 re S';   // leaf, swing, frame
const at = (x, y, m = '1 0 0 1') => (body) => `q ${m} ${x} ${y} cm ${body} Q`;

async function sheet(pages, forms = {}) {
  const pdf = await PDFDocument.create();
  const ctx = pdf.context;
  const layers = Object.fromEntries(['Doors', 'Walls', 'Sockets'].map((n, i) => [`L${i}`, ctx.register(ctx.obj({ Type: 'OCG', Name: PDFString.of(n) }))]));
  const xobjects = Object.fromEntries(Object.entries(forms).map(([k, body]) => [k, ctx.register(ctx.stream(body, { Type: 'XObject', Subtype: 'Form', BBox: [-50, -50, 50, 50] }))]));
  for (const content of pages) {
    const page = pdf.addPage([800, 600]);
    page.node.set(PDFName.of('Resources'), ctx.obj({ Properties: layers, XObject: xobjects }));
    page.node.set(PDFName.of('Contents'), ctx.register(ctx.stream(content)));
  }
  return pdf;
}
const layer = (n, ...parts) => `/OC /L${n} BDC\n${parts.join('\n')}\nEMC`;
const cos = 0.8, sin = 0.6;

test('loose shapes: moved, turned and mirrored copies count as one, per layer', async () => {
  const pdf = await sheet([[
    layer(0, at(100, 100)(DOOR), at(300, 100, '0 1 -1 0')(DOOR), at(500, 100, '-1 0 0 1')(DOOR), at(300, 300, `${cos} ${sin} ${-sin} ${cos}`)(DOOR),
      at(600, 400, '2 0 0 2')(DOOR)),          // twice the size: something else
    layer(1, '20 20 m 780 20 l S 20 580 m 780 580 l S', at(100, 400)(DOOR), at(200, 400)(DOOR)),
  ].join('\n')]);
  const { rows } = await countDrawingParts(pdf, [1]);
  assert.deepEqual(rows.map((r) => [r.kind, r.layer, r.count]), [['shape', 'Doors', 4], ['shape', 'Walls', 2]]);
  const [first] = rows[0].places;
  assert.equal(first.page, 1);
  assert.ok(Math.abs(first.bounds.x - 100) < 0.01 && Math.abs(first.bounds.y + first.bounds.height - 500) < 0.01, JSON.stringify(first));
});

test('blocks drawn as forms, over several pages, with one placement drawn loose', async () => {
  const pdf = await sheet([
    [layer(0, at(100, 100)('/Door Do'), at(200, 100)('/Door Do'), at(300, 100)(DOOR)), at(0, 0)('/Sheet Do')].join('\n'),
    layer(0, at(400, 200, '0 1 -1 0')('/Door Do')),
  ], { Door: DOOR, Sheet: `${at(500, 300)('0 0 9 9 re S 2 2 5 5 re S')} ${at(600, 300)('0 0 9 9 re S 2 2 5 5 re S')}` });
  pdf.getPage(1).setRotation(degrees(90));
  const { rows } = await countDrawingParts(pdf, [1, 2]);
  assert.deepEqual(rows.map((r) => [r.kind, r.layer, r.count]), [['block', 'Doors', 4], ['shape', null, 2]]);
  assert.deepEqual(rows[0].places.map((p) => p.page), [1, 1, 1, 2]);
  assert.equal((await countDrawingParts(pdf, [2])).rows.length, 0, 'one on the page is not a repetition');
});

test('separate lines, dashes and page-wide linework are not parts', async () => {
  const lines = Array.from({ length: 50 }, (_, i) => `${20 + i * 10} 50 m ${26 + i * 10} 50 l S`).join('\n');
  const pdf = await sheet([`${lines}\n10 10 780 580 re S 12 12 776 576 re S`]);
  assert.equal((await countDrawingParts(pdf, [1])).rows.length, 0);
});

test('everything of a layer in one path is still counted per piece', async () => {
  const square = (x) => `${x} 100 m ${x + 12} 100 l ${x + 12} 112 l ${x} 112 l h`;
  const pdf = await sheet([layer(2, `${square(100)} ${square(150)} ${square(200)} S`)]);
  const { rows } = await countDrawingParts(pdf, [1]);
  assert.deepEqual(rows.map((r) => [r.layer, r.count, r.width, r.height]), [['Sockets', 3, 12, 12]]);
});

test('a click finds the smallest part; the marks stay on their page and document', () => {
  const place = (page, x, size) => ({ page, bounds: { x, y: 10, width: size, height: size } });
  const door = { id: 'a', places: [place(1, 10, 40), place(2, 10, 40)] }, knob = { id: 'b', places: [place(1, 60, 5), place(1, 20, 5)] };
  assert.deepEqual(partAt([door, knob], 1, 22, 12), { row: knob, index: 1 });
  assert.deepEqual(partAt([door, knob], 2, 22, 12), { row: door, index: 1 });
  assert.equal(partAt([door, knob], 1, 300, 12), null);
  const drawn = [];
  const ctx = { save() {}, restore() {}, setLineDash() {}, fillRect() {}, strokeRect: (...r) => drawn.push(r) };
  setPartHighlight({ documentId: 'd1', places: door.places, focus: 0 });
  drawPartHighlight(ctx, 'd2', 1, 1);
  drawPartHighlight(ctx, 'd1', 3, 1);
  assert.equal(drawn.length, 0);
  drawPartHighlight(ctx, 'd1', 1, 1);
  assert.deepEqual(drawn, [[7, 7, 46, 46]]);
  setPartHighlight(null);
  drawPartHighlight(ctx, 'd1', 1, 1);
  assert.equal(drawn.length, 1);
});
