// #1410/#1411/#1434/#1462: the text (and for #1411 the widths) that the patched
// PDF.js workers really give for generated PDFs, against the unpatched ones.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { patchActualText } from './pdfjs-actual-text.mjs';
import { patchOverprintedAccents } from './pdfjs-overprinted-accents.mjs';
import { patchType1Unicode } from './pdfjs-type1-unicode.mjs';
import { patchCidUnicode } from './pdfjs-cid-unicode.mjs';
import { patchGbkWidths } from './pdfjs-gbk-widths.mjs';
import { patchPdfjsWorker } from './pdfjs-postscript-progress.mjs';
import { ACTUAL_TEXT_CASES, ACCENT_CASES, TYPE1_CASES, CID_CASES, GBK_CASES } from './pdfjs-text-fixtures.mjs';

const require = createRequire(import.meta.url);
const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 0.05, `${message}: ${actual} != ${expected}`);
const PATCHES = [
  [patchActualText, 'function beginActualText(props) {'],
  [patchOverprintedAccents, 'lastGlyph.gap = gapBeforeGlyph;'],
  [patchType1Unicode, 'opdsFillToUnicodeFromGlyphNames(properties, mapping, font);'],
  [patchCidUnicode, 'extractionMap.set(charCode, value.length > 1 ? value : unicodeCharCode);'],
  [patchGbkWidths, 'if (newProperties.opdsGbkFallback) {'],
];

for (const build of ['legacy', 'modern']) {
  const worker = readFileSync(require.resolve(`pdfjs-dist/${build === 'legacy' ? 'legacy/' : ''}build/pdf.worker.mjs`), 'utf8');
  test(`${build}: every patch is idempotent and refuses a partial patch or another PDF.js`, () => {
    for (const [patch, mark] of PATCHES) {
      const fixed = patch(worker);
      assert.notEqual(fixed, worker);
      assert.equal(patch(fixed), fixed);
      assert.equal(fixed.split(mark).length, 2, mark);
      assert.throws(() => patch(fixed.replace(mark, 'DRIFT')), /no longer matches/, mark);
    }
    assert.throws(() => patchActualText(worker.replace('case OPS.endText:', 'case OPS.closeText:')), /no longer matches/);
    assert.throws(() => patchOverprintedAccents(worker.replace('const glyphUnicode = glyph.unicode;', '')), /no longer matches/);
    assert.throws(() => patchType1Unicode(worker.replace('t.vextendsingle = 0x2223;', '')), /no longer matches/);
    assert.throws(() => patchGbkWidths(worker.replace('chineseFontNames.includes(fontName)', 'names.has(fontName)')), /no longer matches/);
    const all = patchPdfjsWorker(worker);
    assert.equal(patchPdfjsWorker(all), all);
  });

  test(`${build}: extraction, widths and pixels before and after the patches`, () => {
    const run = mode => {
      const p = spawnSync(process.execPath, [fileURLToPath(new URL('./pdfjs-text-probe.mjs', import.meta.url)), mode, build], { encoding: 'utf8', timeout: 120000, maxBuffer: 8 * 1024 * 1024 });
      assert.equal(p.status, 0, p.stdout + p.stderr);
      return JSON.parse(p.stdout.trim().split('\n').filter(l => l.startsWith('{')).at(-1));
    };
    const before = run('original'), after = run('fixed');

    // #1730: the PDF's own strings survive fallback. The glyphs still
    // occupy the same space and draw the same pixels as before.
    assert.equal(before.cid.arial.text, '36 1" f');
    for (const [name, { text }] of Object.entries(CID_CASES)) {
      const current = after.cid[name], original = before.cid[name];
      assert.equal(current.raw, text, name);
      assert.equal(current.text, text, name);
      assert.equal(current.marked, text, name);
      assert.equal(current.pixels, original.pixels, name);
      assert.deepEqual(current.glyphs.map(g => g[1]), original.glyphs.map(g => g[1]), name);
      near(current.items[0].width, original.items[0].width, name);
    }
    for (const name of ['plain', 'tahoma', 'embedded']) assert.deepEqual(after.cid[name], before.cid[name]);
    assert.match(after.cid.arial.docx, /36 1\/2&quot; ffi/);

    // The reported failures exist without the patches.
    assert.equal(before.actual.outside.text, 'WRONG', '#1410 baseline');
    assert.equal(before.accent.dotlessI.text, 'na\u00a8\u0131ve word', '#1462 baseline');
    assert.match(before.type1.partial.text, /^\u0000\u0001\u0003/, '#1434 baseline');
    assert.deepEqual(before.gbk.descriptor.glyphs.map(g => g[1]), [1000, 1000, 1000], '#1411 baseline');

    for (const [group, cases] of Object.entries({ actual: ACTUAL_TEXT_CASES, accent: ACCENT_CASES, type1: TYPE1_CASES })) {
      for (const [name, { text }] of Object.entries(cases)) {
        assert.equal(after[group][name].text, text, `${group} ${name}`);
        assert.equal(after[group][name].marked, text, `${group} ${name}: with marked content`);
        assert.equal(after[group][name].levels, 0, `${group} ${name}: marked content is balanced`);
        assert.equal(after[group][name].pixels, before[group][name].pixels, `${group} ${name}: same drawing`);
      }
    }
    for (const [group, names] of [['actual', ['ordinary', 'formKeepsText', 'softHyphen']], ['accent', ['noOverlap', 'punctuation', 'otherFont', 'lineAbove', 'precomposed']], ['type1', ['explicitWins', 'absent']]]) {
      for (const name of names) assert.deepEqual(after[group][name], before[group][name], `${name}: unchanged`);
    }

    // One item, on the place of the drawn glyphs.
    const [right] = after.actual.outside.items, [wrong] = before.actual.outside.items;
    for (const key of ['x', 'y', 'width', 'height']) near(right[key], wrong[key], `ActualText ${key}`);
    assert.equal(after.actual.arabic.items.length, 1);
    assert.equal(after.actual.arabic.items[0].dir, 'rtl', 'logical text keeps its direction');
    assert.equal(after.actual.ligature.raw, '\ufb01n', 'normalization stays optional');

    // na + dotless i + "ve word" in the declared widths: the accent takes no room.
    near(after.accent.dotlessI.items[0].x, 40, 'item start');
    near(after.accent.dotlessI.items[0].width, 105.64, 'item width without the accent');
    near(after.accent.rotated.items[0].width, (556 * 4 + 278) * 0.02 * 0.9, 'rotated and condensed width');

    for (const [name, { glyphs }] of Object.entries(GBK_CASES)) assert.deepEqual(after.gbk[name].glyphs, glyphs, `gbk ${name}`);
    assert.notEqual(after.gbk.descriptor.pixels, before.gbk.descriptor.pixels, 'the widths are used for drawing');
    for (const name of ['noWidths', 'latinName']) assert.deepEqual(after.gbk[name], before.gbk[name], `gbk ${name}: unchanged`);
  });
}
