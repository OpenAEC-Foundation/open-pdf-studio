import test from 'node:test';
import assert from 'node:assert/strict';
import { bereidTekstvakFontsVoor } from './tekstvak-lettertype.js';

const OPS = { beginAnnotation: 1, setFont: 2, showText: 3, endAnnotation: 4 };
const pdfjs = { OPS, AnnotationMode: { ENABLE: 1 } };
const glyph = (unicode, fontChar) => ({ unicode, fontChar, isInFont: true });
const text = (t = 'AB') => ({ s: 'x', t, ingebed: true, f: 'Example' });
const ops = [[1, 'a'], [2, 'font'], [3, [glyph('A', 'α'), 20, glyph('B', 'β')]], [4]];

function fixture(t, commands = ops, current = () => true) {
  const original = globalThis.document;
  globalThis.document = { fonts: [{ family: 'loaded', status: 'loaded' }] };
  t.after(() => { globalThis.document = original; });
  const calls = { lists: 0, fonts: 0, draws: 0 };
  const page = {
    getOperatorList: async () => {
      calls.lists++;
      return { fnArray: commands.map(c => c[0]), argsArray: commands.map(c => c.slice(1)) };
    },
    commonObjs: { has: () => true, get: () => { calls.fonts++; return { loadedName: 'loaded' }; } },
  };
  const a = text(), b = text('A'), c = text(), d = { ...text(), ingebed: false };
  const items = { a, b, c, d };
  const annots = Object.keys(items).map(id => ({ id, subtype: id === 'c' ? 'Widget' : 'FreeText' }));
  const lists = new Map(Object.entries(items).map(([id, it]) => [id, { items: [it] }]));
  bereidTekstvakFontsVoor(page, annots, lists, pdfjs, current, () => calls.draws++);
  return { ...items, calls, page };
}

test('first draw shares one lookup across boxes and keeps source text intact', async t => {
  const { a, b, c, d, calls } = fixture(t, [...ops, [1, 'b'], [2, 'font'], [3, [glyph('A', 'γ')]], [4]]);
  assert.equal(calls.lists, 0);
  assert.equal(c.laadLettertype, undefined);
  assert.equal(d.laadLettertype, undefined);
  const ready = a.laadLettertype();
  assert.equal(b.laadLettertype, undefined);
  await ready;
  assert.equal(a.t, 'AB');
  assert.deepEqual(a.pdfFont, { familie: 'loaded', tekst: 'αβ' });
  assert.equal(b.pdfFont.tekst, 'γ');
  assert.deepEqual(calls, { lists: 1, fonts: 1, draws: 1 });
});

for (const [name, extra] of [
  ['multiple fonts', [2, 'another']],
  ['ambiguous glyphs', [3, [glyph('B', 'x')]]],
  ['missing glyph', [3, [{ ...glyph('B', 'β'), isInFont: false }]]],
]) test(name + ' keep the system fallback', async t => {
  const { a, calls } = fixture(t, [...ops.slice(0, -1), extra, [4]]);
  await a.laadLettertype();
  assert.equal(a.pdfFont, undefined);
  assert.equal(calls.draws, 0);
});

test('do not partially remap a run', async t => {
  const { a, calls } = fixture(t);
  a.t = 'ABC';
  await a.laadLettertype();
  assert.equal(a.pdfFont, undefined);
  assert.equal(calls.draws, 0);
});

test('unregistered fonts keep the system fallback', async t => {
  const { a, calls } = fixture(t);
  document.fonts.length = 0;
  await a.laadLettertype();
  assert.equal(a.pdfFont, undefined);
  assert.equal(calls.draws, 0);
});

test('closing a document during lookup cancels the update', async t => {
  let open = true;
  const { a, calls } = fixture(t, ops, () => open);
  const ready = a.laadLettertype();
  open = false;
  await ready;
  assert.equal(a.pdfFont, undefined);
  assert.equal(calls.fonts, 0);
  assert.equal(calls.draws, 0);
});
