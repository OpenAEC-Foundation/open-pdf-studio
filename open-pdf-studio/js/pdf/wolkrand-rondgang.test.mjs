// Cloud border on a polygon and the arc size of clouds, through the real
// saver and loader (#1334).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, PDFArray, PDFDict, PDFNumber } from 'pdf-lib';
import { opslaan, laad, leegBlad } from './rondgang.testhulp.mjs';

const N = (s) => PDFName.of(s);

async function annotDicts(bytes) {
  const doc = await PDFDocument.load(bytes);
  const annots = doc.getPages()[0].node.lookup(N('Annots'), PDFArray);
  const uit = [];
  for (let i = 0; i < annots.size(); i++) uit.push(annots.lookup(i));
  return uit;
}
const getal = (d, sleutel) => { const v = d.lookup(N(sleutel)); return v instanceof PDFNumber ? v.asNumber() : undefined; };
const rect = (d) => d.lookup(N('Rect'), PDFArray).asArray().map((n) => n.asNumber());
const hoekpunten = (d) => d.lookup(N('Vertices'), PDFArray).asArray().map((n) => n.asNumber());

const vijfhoek = [{ x: 200, y: 100 }, { x: 320, y: 180 }, { x: 280, y: 320 }, { x: 120, y: 320 }, { x: 80, y: 180 }];
const veelhoek = (extra = {}) => ({
  id: 'p', type: 'polygon', page: 1, x: 80, y: 100, width: 240, height: 220, sides: 5,
  points: vijfhoek.map((p) => ({ ...p })), strokeColor: '#ff0000', color: '#ff0000', lineWidth: 2, ...extra,
});

test('a polygon with a cloud border keeps its vertices and comes back as that polygon', async () => {
  const bytes = await opslaan(await leegBlad(), [veelhoek({ borderEffect: 'cloudy', cloudArcSize: 24 })]);
  const [d] = await annotDicts(bytes);
  assert.equal(String(d.get(N('Subtype'))), '/Polygon');
  const be = d.lookup(N('BE'), PDFDict);
  assert.equal(String(be.get(N('S'))), '/C', 'other programs see a cloud border');
  assert.equal(getal(d, 'OPS_CloudArc'), 24);
  assert.equal(hoekpunten(d).length, 10, 'the five vertices, not the arcs');
  // The arcs bulge outside the polygon: /Rect is wider than the vertices.
  const v = hoekpunten(d);
  const xs = v.filter((_, i) => i % 2 === 0);
  const [x1, , x2] = rect(d);
  assert.ok(Math.min(...xs) - x1 > 4 && x2 - Math.max(...xs) > 4, `rect ${x1}..${x2} around ${Math.min(...xs)}..${Math.max(...xs)}`);
  assert.ok(d.lookup(N('AP'), PDFDict), 'with an appearance, so other programs draw the arcs');

  const [terug] = await laad(bytes);
  assert.equal(terug.type, 'polygon');
  assert.equal(terug.borderEffect, 'cloudy');
  assert.equal(terug.cloudArcSize, 24);
  assert.equal(terug.points.length, 5);
  for (let i = 0; i < 5; i++) {
    assert.ok(Math.abs(terug.points[i].x - vijfhoek[i].x) < 0.01 && Math.abs(terug.points[i].y - vijfhoek[i].y) < 0.01, `vertex ${i}`);
  }
  // A second round changes nothing.
  const [weer] = await laad(await opslaan(bytes, [terug]));
  assert.equal(weer.borderEffect, 'cloudy');
  assert.equal(weer.cloudArcSize, 24);
  assert.ok(Math.abs(weer.width - terug.width) < 0.01 && Math.abs(weer.x - terug.x) < 0.01);
});

test('switching the cloud border off gives the plain polygon back', async () => {
  const bytes = await opslaan(await leegBlad(), [veelhoek()]);
  const [d] = await annotDicts(bytes);
  assert.equal(d.get(N('BE')), undefined);
  assert.equal(d.get(N('OPS_CloudArc')), undefined);
  assert.equal(d.get(N('OPS_Subtype')), undefined, 'a plain polygon is written as before');
  const [terug] = await laad(bytes);
  assert.equal(terug.type, 'polygon');
  assert.equal(terug.borderEffect, undefined);
  assert.equal(terug.cloudArcSize, undefined);
});

test('a cloud border without an own arc size writes none', async () => {
  const [d] = await annotDicts(await opslaan(await leegBlad(), [veelhoek({ borderEffect: 'cloudy' })]));
  assert.equal(d.get(N('OPS_CloudArc')), undefined);
});

test('the arc size of a rectangular and of a free cloud survives saving', async () => {
  const wolk = { id: 'c', type: 'cloud', page: 1, x: 100, y: 400, width: 200, height: 120, sides: 4,
    strokeColor: '#ff0000', color: '#ff0000', lineWidth: 2, cloudArcSize: 30 };
  const vrij = { id: 'v', type: 'cloudPolyline', page: 1, points: [{ x: 350, y: 400 }, { x: 500, y: 400 }, { x: 500, y: 520 }, { x: 350, y: 520 }],
    x: 350, y: 400, width: 150, height: 120, strokeColor: '#ff0000', color: '#ff0000', lineWidth: 2, cloudArcSize: 8 };
  const bytes = await opslaan(await leegBlad(), [wolk, vrij]);
  const terug = await laad(bytes);
  const c = terug.find((a) => a.type === 'cloud');
  const v = terug.find((a) => a.type === 'cloudPolyline');
  assert.equal(c.cloudArcSize, 30);
  assert.equal(v.cloudArcSize, 8);
  assert.ok(Math.abs(c.width - 200) < 0.01 && Math.abs(c.height - 120) < 0.01, 'the box of the cloud is unchanged');
  // A larger arc bulges further: the /Rect of the cloud with arcs of 30 is
  // wider than the same cloud with the standard arcs.
  const [standaard] = await annotDicts(await opslaan(await leegBlad(), [{ ...wolk, cloudArcSize: undefined }]));
  const [groot] = await annotDicts(bytes);
  assert.ok(rect(groot)[2] - rect(groot)[0] > rect(standaard)[2] - rect(standaard)[0] + 2);
});

test('clouds without an own arc size are written exactly as before', async () => {
  const wolk = { id: 'c', type: 'cloud', page: 1, x: 100, y: 400, width: 200, height: 120, sides: 4,
    strokeColor: '#ff0000', color: '#ff0000', lineWidth: 2 };
  const [d] = await annotDicts(await opslaan(await leegBlad(), [wolk]));
  assert.equal(d.get(N('OPS_CloudArc')), undefined);
  const [terug] = await laad(await opslaan(await leegBlad(), [wolk]));
  assert.equal(terug.cloudArcSize, undefined);
});
