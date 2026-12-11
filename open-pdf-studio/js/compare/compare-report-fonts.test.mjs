// Compare PDF report with text the standard font cannot show (#1431):
// Japanese/Chinese/Korean/Cyrillic text must stay readable in the PDF, the
// headings follow the interface language when a font can show them, and
// without any font the report says that characters are missing.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { buildReportRows, buildReportPdf, dekkingVoor, pdfSafeLabels } from './change-report.js';
import { laadRapportFontBytes, tekensZonderStandaardFont } from './report-fonts.js';
import { PT_PER_MM } from './detect-plan.js';

const mm = (v) => v * PT_PER_MM;
const LIBERATION = readFileSync(new URL('../../public/pdfjs/web/standard_fonts/LiberationSans-Regular.ttf', import.meta.url));
const NOTO_URL = new URL('../../src-tauri/resources/fonts/NotoSansTC-Regular.ttf', import.meta.url);
const zonderNoto = existsSync(NOTO_URL) ? false : 'NotoSansTC-Regular.ttf missing: run npm run prepare:ocr-runtime';

const LABELS = {
  title: 'Compare report', generated: 'Generated', oldDoc: 'Old', newDoc: 'New', changes: 'Changes',
  settings: 'Settings', page: 'Page', none: 'No changes', no: 'No.', oldPage: 'Old page', newPage: 'New page',
  sheet: 'Sheet', type: 'Type', xMm: 'X (mm)', yMm: 'Y (mm)', widthMm: 'Width (mm)', heightMm: 'Height (mm)',
  oldText: 'Text before', newText: 'Text after',
  charsMissing: 'Some characters could not be shown in this report. The CSV report has the full text.',
};

function rowsMet(oldText, newText, sheet = 'A-101') {
  return buildReportRows([{
    pair: 1, oldPage: 1, newPage: 1, sheet,
    changes: [{ type: 'modified', source: 'text', x: mm(10), y: mm(10), width: mm(10), height: mm(4), oldText, newText }],
  }]);
}

async function leesTekst(bytes) {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0, isEvalSupported: false }).promise;
  let text = '';
  for (let p = 1; p <= doc.numPages; p++) {
    text += (await (await doc.getPage(p)).getTextContent()).items.map((i) => i.str).join('') + '\n';
  }
  await doc.loadingTask?.destroy?.();
  // Runs of different fonts are separate items: compare without spaces.
  return text.replace(/ /g, '');
}

const meta = (oldName, newName) => ({ oldName, newName, date: '2026-12-11', settings: 'line' });

test('Cyrillic text in names and cells is shown through an embedded font, not as question marks', async () => {
  const rows = rowsMet('до 5,000', 'после 4,000', 'Лист');
  const bytes = await buildReportPdf({
    rows, labels: LABELS, typeNames: { modified: 'Modified' }, meta: meta('старый.pdf', 'новый.pdf'), fontBytes: [LIBERATION],
  });
  const text = await leesTekst(bytes);
  for (const s of ['старый.pdf', 'новый.pdf', 'до 5,000', 'после 4,000', 'Лист']) assert.ok(text.includes(s.replace(/ /g, '')), `contains ${s}`);
  assert.ok(!text.includes('?'), 'no question marks');
  assert.ok(!text.includes('couldnotbeshown'), 'no notice when everything is shown');
});

test('Japanese text and file names are shown with a covering CJK font', { skip: zonderNoto }, async () => {
  const noto = readFileSync(NOTO_URL);
  const rows = rowsMet('before 前 5,000', 'after 後 4,000', '平面');
  const bytes = await buildReportPdf({
    rows, labels: LABELS, typeNames: { modified: 'Modified' }, meta: meta('日本語.pdf', '前後.pdf'), fontBytes: [noto],
  });
  const text = await leesTekst(bytes);
  for (const s of ['前', '後', '日本語.pdf', '前後.pdf', '平面']) assert.ok(text.includes(s.replace(/ /g, '')), `contains ${s}`);
  assert.ok(text.includes('5,000') && text.includes('4,000'));
  assert.ok(!text.includes('?'), 'no question marks');
  assert.ok(!text.includes('couldnotbeshown'));
});

test('Japanese headings stay Japanese when a font can show them', { skip: zonderNoto }, async () => {
  const noto = readFileSync(NOTO_URL);
  const ja = { ...LABELS, title: '比較レポート', oldText: '前後のテキスト', charsMissing: '表示できません。' };
  const kan = await dekkingVoor([noto]);
  assert.equal(pdfSafeLabels(ja, LABELS, kan), ja);
  assert.equal(pdfSafeLabels(ja, LABELS, await dekkingVoor([])), LABELS);
  const bytes = await buildReportPdf({ rows: rowsMet('a', 'b'), labels: ja, meta: meta('a.pdf', 'b.pdf'), fontBytes: [noto] });
  const text = await leesTekst(bytes);
  assert.ok(text.includes('比較レポート') && text.includes('前後のテキスト'));
});

test('without a covering font the characters are replaced and the report says so', async () => {
  const rows = rowsMet('before 前 5,000', 'after 後 4,000');
  const bytes = await buildReportPdf({ rows, labels: LABELS, meta: meta('日本語.pdf', 'new.pdf'), fontBytes: [] });
  const text = await leesTekst(bytes);
  assert.ok(text.includes('Some characters could not be shown in this report. The CSV report has the full text.'.replace(/ /g, '')));
  assert.ok(text.includes('before?5,000'));
});

test('Latin-only reports carry no notice and need no font', async () => {
  const bytes = await buildReportPdf({ rows: rowsMet('2350', 'café 2400'), labels: LABELS, meta: meta('a.pdf', 'b.pdf') });
  const text = await leesTekst(bytes);
  assert.ok(!text.includes('couldnotbeshown'));
  assert.ok(text.includes('café2400'));
});

test('font lookup: Latin text loads nothing; the first font that has the characters wins; gaps go on to system fonts', async () => {
  let geladen = 0;
  const leeg = { bundeld: async () => { geladen++; return LIBERATION; }, zoek: async () => { geladen++; return null; }, lees: async () => LIBERATION };
  assert.deepEqual(await laadRapportFontBytes(['plain', 'café'], leeg), []);
  assert.equal(geladen, 0);
  assert.deepEqual([...tekensZonderStandaardFont(['aб前', 'café'])].sort(), [0x431, 0x524d]);

  // Bundled font has Cyrillic only, a system font is asked for the rest.
  const vragen = [];
  const bytes = await laadRapportFontBytes(['б 前'], {
    bundeld: async () => LIBERATION,
    bestanden: ['bundled.ttf'],
    families: ['No Such Font', 'Not Exact', 'Installed'],
    zoek: async (f) => { vragen.push(f); return f === 'Installed' ? { pad: '/f', exact: true, insluitbaar: true, gezicht: 0 } : f === 'Not Exact' ? { pad: '/x', exact: false, insluitbaar: true } : null; },
    lees: async () => LIBERATION,
  });
  // Liberation has no 前, so the system fonts are tried but add nothing.
  assert.equal(bytes.length, 1);
  assert.deepEqual(vragen, ['No Such Font', 'Not Exact', 'Installed']);

  const geen = await laadRapportFontBytes(['前'], { bundeld: async () => { throw new Error('no file'); }, zoek: async () => null, lees: async () => LIBERATION });
  assert.deepEqual(geen, []);
});
