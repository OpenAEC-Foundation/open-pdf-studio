// The cover page in the house style (#1628).
import assert from 'node:assert/strict';
import test from 'node:test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { makeCoverPage } from './cover-page.js';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const style = { name: 'Bouwbureau De Hoek', colors: { primary: '#0055aa', text_dark: '#202020' }, fonts: {}, fontFiles: {}, logos: [] };

async function read(bytes) {
  const pdf = await getDocument({ data: bytes.slice(), useSystemFonts: false, verbosity: 0 }).promise;
  const page = await pdf.getPage(1);
  const items = (await page.getTextContent()).items.filter((i) => i.str.trim());
  return { pages: pdf.numPages, view: page.view, items, text: items.map((i) => i.str).join('|') };
}

test('title, files, date and company, on the size of the drawings', async () => {
  const size = [1190.55, 841.89];
  const r = await read(await makeCoverPage({ style, title: 'Bestek en tekeningen', files: ['A-101', 'A-102'], date: '24 december 2026', size, logo: { dataUrl: PNG } }));
  assert.equal(r.pages, 1);
  assert.deepEqual(r.view.slice(2), size);
  for (const t of ['Bestek en tekeningen', '1. A-101', '2. A-102', '24 december 2026', 'Bouwbureau De Hoek']) assert.ok(r.text.includes(t), `${t} in ${r.text}`);
});

test('a long title wraps, a long list ends with a number, all inside the page', async () => {
  const files = Array.from({ length: 80 }, (_, i) => `Drawing ${i + 1} ${'long name '.repeat(20)}`);
  const r = await read(await makeCoverPage({ style, title: 'Very long title of a merged set of drawings and specifications', files }));
  assert.match(r.text, /\+ \d+/);
  const shown = r.items.filter((i) => /^\d+\. Drawing/.test(i.str)).length;
  assert.equal(shown + Number(/\+ (\d+)/.exec(r.text)[1]), 80);
  for (const i of r.items) {
    assert.ok(i.transform[4] + i.width <= r.view[2], `${i.str} runs off the page`);
    assert.ok(i.transform[5] > 40, `${i.str} too low`);
  }
});
