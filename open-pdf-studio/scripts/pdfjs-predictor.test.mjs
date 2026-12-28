// #1663: the row of a predictor comes from the document. Its size must not make
// the worker work through (or allocate) more than the data can fill.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { deflateSync } from 'node:zlib';
import { patchBoundedLoops } from './pdfjs-bounded-loops.mjs';
import { patchPdfjsWorker } from './pdfjs-postscript-progress.mjs';

const require = createRequire(import.meta.url);
const pad = (build, naam) => require.resolve(`pdfjs-dist/${build === 'legacy' ? 'legacy/' : ''}build/${naam}`);
const EXPORT = '\nexport { PredictorStream as __P, Dict as __D, Stream as __S };\n';

/** Decode `bytes` and note the largest buffer the predictor asked for. */
function decodeer({ __P, __D, __S }, bytes, params) {
  const dict = new __D(null);
  for (const [k, v] of Object.entries(params)) dict.set(k, v);
  let grootste = 0;
  try {
    const s = new __P(new __S(bytes), bytes.length, dict);
    const eigen = s.ensureBuffer;
    s.ensureBuffer = function (n) { grootste = Math.max(grootste, n); return eigen.call(this, n); };
    return { uit: Buffer.from(s.getBytes()).toString('hex'), grootste };
  } catch (e) { return { fout: e.message, grootste }; }
}

/** A one-page PDF whose content has these predictor parameters; same length for any /Colors. */
function pdf(colors, inhoud = deflateSync(Buffer.from('q'))) {
  const delen = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 4 0 R >>'];
  let s = '%PDF-1.4\n';
  const plek = [];
  const zet = (t) => { plek.push(s.length); s += `${plek.length} 0 obj\n${t}\nendobj\n`; };
  delen.forEach(zet);
  zet(`<< /Length ${inhoud.length} /Filter /FlateDecode /DecodeParms << /Predictor 2 /Colors ${String(colors).padStart(9)} /Columns 1 /BitsPerComponent 8 >> >>\nstream\n${inhoud.toString('latin1')}\nendstream`);
  const x = s.length;
  s += `xref\n0 5\n0000000000 65535 f \n${plek.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(s, 'latin1');
}

const PROBE = `
import { readFileSync } from 'node:fs';
const [, , display, worker, ...files] = process.argv;
const { getDocument, GlobalWorkerOptions } = await import(display);
GlobalWorkerOptions.workerSrc = worker;
const uit = [];
for (const f of files) {
  const taak = getDocument({ data: new Uint8Array(readFileSync(f)), isEvalSupported: false, verbosity: 0 });
  const page = await (await taak.promise).getPage(1);
  uit.push((await page.getOperatorList()).fnArray.length);
  await taak.destroy();
}
console.log(JSON.stringify(uit));
process.exit(0);
`;

for (const build of ['legacy', 'modern']) {
  test(`${build}: predictor rows stay within the data, and valid rows decode the same (#1663)`, async () => {
    const bron = readFileSync(pad(build, 'pdf.worker.mjs'), 'utf8');
    const map = mkdtempSync(join(tmpdir(), 'opds-predictor-'));
    try {
      writeFileSync(join(map, 'oud.mjs'), bron + EXPORT);
      writeFileSync(join(map, 'nieuw.mjs'), patchPdfjsWorker(bron) + EXPORT);
      writeFileSync(join(map, 'worker.mjs'), patchPdfjsWorker(bron));
      const oud = await import(pathToFileURL(join(map, 'oud.mjs')).href);
      const nieuw = await import(pathToFileURL(join(map, 'nieuw.mjs')).href);

      // Valid parameters: byte for byte the same, complete and cut-off rows.
      let zaad = 7;
      const rnd = (n) => { zaad = (zaad * 1103515245 + 12345) & 0x7fffffff; return zaad % n; };
      let aantal = 0;
      for (const Predictor of [2, 10, 11, 12, 13, 14, 15]) for (const BitsPerComponent of [1, 2, 4, 8, 16]) for (const Colors of [1, 3, 4]) for (const Columns of [1, 5, 32]) {
        const rij = ((Colors * Columns * BitsPerComponent + 7) >> 3) + (Predictor === 2 ? 0 : 1);
        for (const lengte of [rij * 3, rij * 3 - 1, rij + 1]) {
          const b = Uint8Array.from({ length: lengte }, (_, i) => (Predictor !== 2 && i % rij === 0 ? rnd(5) : rnd(256)));
          const p = { Predictor, BitsPerComponent, Colors, Columns };
          assert.deepEqual(decodeer(nieuw, b, p).uit, decodeer(oud, b, p).uit, JSON.stringify([p, lengte]));
          aantal++;
        }
      }
      assert.equal(aantal, 945);

      // Sizes that cannot be a row: refused before any work, for both kinds.
      const een = Uint8Array.of(0, 113);
      for (const Predictor of [2, 12]) {
        for (const [Colors, Columns, BitsPerComponent] of [[536870913, 1, 8], [1, 536870913, 8], [65536, 65536, 1], [1, 1, 536870913],
          [-3, 1, 8], [1, -1, 8], [1.5, 1, 8], [1, 1, 32], [67108865, 1, 8]]) {
          const r = decodeer(nieuw, een, { Predictor, Colors, Columns, BitsPerComponent });
          assert.equal(r.fout, 'Invalid predictor row size', JSON.stringify([Predictor, Colors, Columns, BitsPerComponent]));
          assert.equal(r.grootste, 0);
        }
        // Possible, but far more than there is: the stream ends, no buffer of that size.
        for (const p of [{ Colors: 60000000, Columns: 1, BitsPerComponent: 8 }, { Colors: 1, Columns: 30000000, BitsPerComponent: 16 }, { Colors: 3, Columns: 40000000, BitsPerComponent: 4 }]) {
          const r = decodeer(nieuw, een, { Predictor, ...p });
          assert.equal(r.uit, '', JSON.stringify(p));
          assert.ok(r.grootste <= 1024, `buffer of ${r.grootste}`);
        }
      }
      // A complete row over the limit for incomplete ones still decodes.
      const breed = new Uint8Array(0x400001).fill(1);
      const groot = decodeer(nieuw, breed, { Predictor: 2, Colors: 1, Columns: breed.length, BitsPerComponent: 8 });
      assert.equal(groot.uit.length, breed.length * 2);
      assert.equal(groot.uit.slice(0, 8), '01020304');

      // In a document, with the same file but for /Colors, and a normal one after it.
      // The modern build needs a browser for this part.
      if (build === 'modern') return;
      const slecht = pdf(536870913), goed = pdf(1);
      assert.equal(slecht.length, goed.length);
      writeFileSync(join(map, 'probe.mjs'), PROBE);
      writeFileSync(join(map, 'slecht.pdf'), slecht);
      writeFileSync(join(map, 'goed.pdf'), goed);
      const r = spawnSync(process.execPath, [join(map, 'probe.mjs'), pathToFileURL(pad(build, 'pdf.mjs')).href, pathToFileURL(join(map, 'worker.mjs')).href,
        join(map, 'slecht.pdf'), join(map, 'goed.pdf')], { timeout: 60000, encoding: 'utf8', cwd: map });
      assert.equal(r.status, 0, r.stderr);
      const [a, b] = JSON.parse(r.stdout.trim().split('\n').at(-1));
      assert.equal(a, 0, 'no operators from the invalid stream');
      assert.ok(b >= 1, 'the next document is read');
    } finally {
      rmSync(map, { recursive: true, force: true });
    }
  });
}

test('the patch fails closed when the predictor changes', () => {
  const bron = readFileSync(pad('legacy', 'pdf.worker.mjs'), 'utf8');
  assert.throws(() => patchBoundedLoops(bron.replace('this.pixBytes = colors * bits + 7 >> 3;', 'this.pixBytes = 1;')), /predictor row size.*#1663/);
  const eens = patchBoundedLoops(bron);
  assert.equal(patchBoundedLoops(eens), eens);
});
