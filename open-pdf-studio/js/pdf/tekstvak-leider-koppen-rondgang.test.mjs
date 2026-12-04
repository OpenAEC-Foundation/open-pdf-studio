// Line endings of the leaders of a text box (#1349) through the real saver
// and loader. A leader is a /PolyLine linked to its box: the endings go into
// /LE (both ends), /OPS_LineHeads (the exact styles) and /OPS_HeadSize, and
// into its appearance; opened again the box has them back.

import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFName, PDFString, PDFHexString, PDFArray, PDFNumber } from 'pdf-lib';

import { opslaan, laad, leegBlad, woordenboeken } from './rondgang.testhulp.mjs';

const leider = (extra = {}) => ({ id: 'ld1', kneeX: 330, kneeY: 240, tipX: 420, tipY: 330, endStyle: 'arrow', ...extra });
const vak = (extra = {}) => ({
  id: 'tb', type: 'textbox', page: 1, x: 100, y: 200, width: 170, height: 60, rotation: 0, text: 'Note',
  fontSize: 12, fontFamily: 'Arial', textColor: '#000000', strokeColor: '#ff0000', color: '#ff0000', fillColor: '#ffffff',
  lineWidth: 2, borderStyle: 'solid', opacity: 1, leaders: [leider()], ...extra,
});
const callout = (extra = {}) => ({
  ...vak(), id: 'co', type: 'callout', x: 300, y: 380, arrowX: 120, arrowY: 560, kneeX: 270, kneeY: 415,
  armOriginX: 300, armOriginY: 415, leaders: [leider({ id: 'tak', anchorNode: 'callout_knee', kneeX: 240, kneeY: 470, tipX: 200, tipY: 600 })], ...extra,
});

const tekst = (o) => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : undefined);

/** The leaders (/PolyLine) of a saved file. */
async function leiders(bytes) {
  const lijst = await woordenboeken(bytes);
  const ctx = lijst.doc.context;
  return lijst.map((l) => l.dict).filter((d) => String(d.get(PDFName.of('Subtype'))) === '/PolyLine').map((d) => {
    const zoek = (naam) => ctx.lookup(d.get(PDFName.of(naam)));
    const ap = ctx.lookup(ctx.lookup(d.get(PDFName.of('AP'))).get(PDFName.of('N')));
    const kopgrootte = zoek('OPS_HeadSize');
    return {
      le: zoek('LE').asArray().map((n) => n.decodeText()),
      sleutel: tekst(zoek('OPS_LineHeads')),
      kopgrootte: kopgrootte instanceof PDFNumber ? kopgrootte.asNumber() : undefined,
      rect: zoek('Rect').asArray().map((n) => n.asNumber()),
      vertices: zoek('Vertices') instanceof PDFArray ? zoek('Vertices').asArray().map((n) => n.asNumber()) : [],
      ap: new TextDecoder().decode(ap.getContents()),
      dict: d,
    };
  });
}

const koppen = (m) => [m.startHead, m.endHead, m.headSize];

test('a leader without endings of the box is saved as it always was', async () => {
  const bytes = await opslaan(await leegBlad(), [vak()]);
  const [ld] = await leiders(bytes);
  assert.deepEqual(ld.le, ['None', 'ClosedArrow']);
  assert.equal(ld.sleutel, undefined);
  assert.equal(ld.kopgrootte, undefined);
  // The appearance of before: the full line, then the filled head of 7.
  assert.doesNotMatch(ld.ap, /^q\n/);
  assert.match(ld.ap, /\[\] 0 d/);
  assert.equal((ld.ap.match(/\nB\n/g) || []).length, 1);
  const [terug] = (await laad(bytes)).filter((m) => m.type === 'textbox');
  assert.deepEqual(koppen(terug), [undefined, undefined, undefined], 'the box gets no endings it did not have');
  assert.equal(terug.leaders.length, 1);
  assert.equal(terug.leaders[0].endStyle, 'arrow');
});

test('Start, End and size of the box go into /LE, the own keys and the appearance, and come back', async () => {
  const model = vak({ startHead: 'circle', endHead: 'open', headSize: 16 });
  const bytes = await opslaan(await leegBlad(), [model]);
  const [ld] = await leiders(bytes);
  assert.deepEqual(ld.le, ['Circle', 'OpenArrow']);
  assert.equal(ld.sleutel, 'circle,open');
  assert.equal(ld.kopgrootte, 16);
  // The appearance: the line and heads of a callout leader, in the border colour.
  assert.match(ld.ap, /^q\n1 0 0 RG 2 w\n/);
  assert.equal((ld.ap.match(/\nB\n/g) || []).length, 1, 'the filled circle at the box');
  assert.ok((ld.ap.match(/(^|\s)S\n/g) || []).length >= 2, 'the line and the open head');
  // The /Rect holds the head of 16 around the tip (420, 842 - 330).
  const kop = 16 / Math.cos(Math.PI / 6);
  assert.ok(ld.rect[2] >= 420 + kop && ld.rect[1] <= 512 - kop, `rect ${ld.rect}`);

  const [terug] = (await laad(bytes)).filter((m) => m.type === 'textbox');
  assert.deepEqual(koppen(terug), ['circle', 'open', 16]);
  assert.equal(terug.leaders.length, 1);
  assert.deepEqual([terug.leaders[0].kneeX, terug.leaders[0].kneeY, terug.leaders[0].tipX, terug.leaders[0].tipY], [330, 240, 420, 330]);

  // Saved and opened again: the same file content for the leader, the same model.
  const tweede = await opslaan(await leegBlad(), [structuredClone(terug)]);
  const [ld2] = await leiders(tweede);
  assert.deepEqual([ld2.le, ld2.sleutel, ld2.kopgrootte, ld2.ap], [ld.le, ld.sleutel, ld.kopgrootte, ld.ap]);
  const [nogEens] = (await laad(tweede)).filter((m) => m.type === 'textbox');
  assert.deepEqual(koppen(nogEens), ['circle', 'open', 16]);
});

test('every ending of the arrow tools survives saving, also one /LE has no name for', async () => {
  for (const [eind, le] of [['closed', 'ClosedArrow'], ['stealth', 'OpenArrow'], ['diamond', 'Diamond'], ['square', 'Square'],
    ['slash', 'Slash'], ['butt', 'Butt'], ['openReversed', 'ROpenArrow'], ['closedReversed', 'RClosedArrow'], ['none', 'None']]) {
    const bytes = await opslaan(await leegBlad(), [vak({ endHead: eind })]);
    const [ld] = await leiders(bytes);
    assert.deepEqual(ld.le, ['None', le], eind);
    assert.equal(ld.sleutel, `none,${eind}`);
    assert.equal(ld.kopgrootte, 7, 'the size the screen draws');
    const [terug] = (await laad(bytes)).filter((m) => m.type === 'textbox');
    assert.deepEqual(koppen(terug), ['none', eind, 7], eind);
  }
});

test('End none: no head in the appearance', async () => {
  const [ld] = await leiders(await opslaan(await leegBlad(), [vak({ endHead: 'none' })]));
  assert.doesNotMatch(ld.ap, /\nB\n|\nf\n/);
  assert.equal((ld.ap.match(/(^|\s)S\n/g) || []).length, 1, 'only the line');
});

test('every leader of the box carries the endings; opened again the box has them once', async () => {
  const model = vak({ endHead: 'diamond', headSize: 10, leaders: [leider(), leider({ id: 'ld2', kneeX: 60, kneeY: 300, tipX: 40, tipY: 400 })] });
  const bytes = await opslaan(await leegBlad(), [model]);
  const lds = await leiders(bytes);
  assert.equal(lds.length, 2);
  for (const ld of lds) assert.deepEqual([ld.le, ld.sleutel, ld.kopgrootte], [['None', 'Diamond'], 'none,diamond', 10]);
  const [terug] = (await laad(bytes)).filter((m) => m.type === 'textbox');
  assert.equal(terug.leaders.length, 2);
  assert.deepEqual(koppen(terug), ['none', 'diamond', 10]);
});

test('a branch shows no Start, and the Start of the box still comes back when a branch is all there is', async () => {
  const model = vak({ startHead: 'circle', endHead: 'open', headSize: 9,
    leaders: [leider({ id: 'tak', anchorNode: 'leader_tip_weg' })] });
  const bytes = await opslaan(await leegBlad(), [model]);
  const [ld] = await leiders(bytes);
  assert.deepEqual(ld.le, ['None', 'OpenArrow']);
  assert.equal(ld.sleutel, 'circle,open');
  assert.doesNotMatch(ld.ap, /\nB\n/, 'no circle at the start of a branch');
  const [terug] = (await laad(bytes)).filter((m) => m.type === 'textbox');
  assert.deepEqual(koppen(terug), ['circle', 'open', 9]);
  assert.equal(terug.leaders[0].anchorNode, 'leader_tip_weg');
});

test('on a rotated page the endings come back the same', async () => {
  for (const rotatie of [90, 180, 270]) {
    const bytes = await opslaan(await leegBlad({ rotatie }), [vak({ startHead: 'square', endHead: 'closed', headSize: 12 })]);
    const [terug] = (await laad(bytes)).filter((m) => m.type === 'textbox');
    assert.deepEqual(koppen(terug), ['square', 'closed', 12], `blad ${rotatie}`);
    const [l] = terug.leaders;
    assert.ok(Math.abs(l.tipX - 420) < 0.01 && Math.abs(l.tipY - 330) < 0.01, `blad ${rotatie}: tip ${l.tipX}, ${l.tipY}`);
  }
});

test('the round end of a leader from a file of before stays round', async () => {
  const bytes = await opslaan(await leegBlad(), [vak({ leaders: [leider({ endStyle: 'circle' })] })]);
  const [ld] = await leiders(bytes);
  assert.deepEqual(ld.le, ['None', 'Circle']);
  assert.equal(ld.sleutel, undefined);
  assert.match(ld.ap, /\bc\b/, 'the dot');
  const [terug] = (await laad(bytes)).filter((m) => m.type === 'textbox');
  assert.equal(terug.leaders[0].endStyle, 'circle');
  assert.deepEqual(koppen(terug), [undefined, undefined, undefined]);
  // With an End of the box the dot gives way, also in the file.
  terug.endHead = 'open';
  const [nieuw] = await leiders(await opslaan(await leegBlad(), [structuredClone(terug)]));
  assert.deepEqual(nieuw.le, ['None', 'OpenArrow']);
  assert.equal(nieuw.sleutel, 'none,open');
});

test('/LE changed on the leader by another program wins over the old own key', async () => {
  const bytes = await opslaan(await leegBlad(), [vak({ endHead: 'stealth', headSize: 12 })]);
  const lijst = await woordenboeken(bytes);
  const ld = lijst.map((l) => l.dict).find((d) => String(d.get(PDFName.of('Subtype'))) === '/PolyLine');
  ld.set(PDFName.of('LE'), lijst.doc.context.obj([PDFName.of('None'), PDFName.of('Diamond')]));
  const [terug] = (await laad(await lijst.doc.save())).filter((m) => m.type === 'textbox');
  assert.deepEqual(koppen(terug), ['none', 'diamond', 12]);
});

test('a branch of a callout follows the End and size of the callout, which keeps its own endings', async () => {
  const bytes = await opslaan(await leegBlad(), [callout({ startHead: 'circle', endHead: 'open', headSize: 14 })]);
  const [tak] = await leiders(bytes);
  assert.deepEqual(tak.le, ['None', 'OpenArrow'], 'no Start on a branch');
  assert.equal(tak.sleutel, undefined, 'the endings are on the callout itself');
  assert.match(tak.ap, /^q\n/);
  assert.doesNotMatch(tak.ap, /\nB\n/, 'an open head, no circle at the start of the branch');
  const [terug] = (await laad(bytes)).filter((m) => m.type === 'callout');
  assert.deepEqual(koppen(terug), ['circle', 'open', 14]);
  assert.equal(terug.leaders.length, 1);
  // A callout without endings of its own: the branch as it always was.
  const [oud] = await leiders(await opslaan(await leegBlad(), [callout()]));
  assert.deepEqual(oud.le, ['None', 'ClosedArrow']);
  assert.doesNotMatch(oud.ap, /^q\n/);
});

test('a box with endings that is saved again unchanged keeps its leader as it is in the file', async () => {
  const eerste = await opslaan(await leegBlad(), [vak({ startHead: 'square', endHead: 'stealth', headSize: 11 })]);
  const tweede = await opslaan(eerste, await laad(eerste));
  const [a] = await leiders(eerste);
  const [b] = await leiders(tweede);
  assert.equal((await leiders(tweede)).length, 1);
  assert.equal(b.dict.toString(), a.dict.toString());
  assert.equal(b.ap, a.ap);
});

test('changing the End of a box that was opened from a file rewrites its leaders', async () => {
  const eerste = await opslaan(await leegBlad(), [vak()]);
  const modellen = await laad(eerste);
  const box = modellen.find((m) => m.type === 'textbox');
  box.endHead = 'circle';
  box.headSize = 9;
  const tweede = await opslaan(eerste, modellen);
  const lds = await leiders(tweede);
  assert.equal(lds.length, 1, 'one leader, not a second one next to the old');
  assert.deepEqual([lds[0].le, lds[0].sleutel, lds[0].kopgrootte], [['None', 'Circle'], 'none,circle', 9]);
  const [terug] = (await laad(tweede)).filter((m) => m.type === 'textbox');
  assert.deepEqual(koppen(terug), ['none', 'circle', 9]);
  assert.equal(terug.leaders[0].endStyle, 'arrow', 'a circle the box chose is no round end of before');
});
