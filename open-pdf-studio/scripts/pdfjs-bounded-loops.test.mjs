// #1428 and #1466: loops whose count comes from the document must end. Every
// case runs in a child process with a deadline, because the unpatched engine
// never returns.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { patchBoundedLoops } from './pdfjs-bounded-loops.mjs';
import { patchPdfjsWorker } from './pdfjs-postscript-progress.mjs';

const require = createRequire(import.meta.url);
const EXPORT = '\nexport { PartialEvaluator as __PE, buildPostScriptJsFunction as __build };\n';

const PROBE = `
const [, , url, what] = process.argv;
const { __PE, __build } = await import(url);
const [kind, ...args] = JSON.parse(what);
if (kind === 'W' || kind === 'W2') {
  const dict = { get: k => (k === kind ? args[0] : undefined), getArray: () => undefined };
  const p = { composite: true, vertical: kind === 'W2' };
  __PE.prototype.extractWidths.call({ xref: { fetchIfRef: x => x } }, dict, { }, p);
  const a = kind === 'W' ? p.widths : p.vmetrics;
  console.log(JSON.stringify(Object.keys(a).length + ':' + Object.keys(a).slice(0, 3)));
} else {
  const f = __build(args[0], [0, 1], args[1] ?? [0, 10]);
  const out = new Float64Array((args[1] ?? [0, 10]).length / 2);
  f(new Float64Array([1]), 0, out, 0);
  console.log(JSON.stringify([...out]));
}
`;

function run(dir, url, what, deadline = 20000) {
  const r = spawnSync(process.execPath, ['--max-old-space-size=256', join(dir, 'probe.mjs'), url, JSON.stringify(what)], { timeout: deadline, encoding: 'utf8' });
  if (r.error?.code === 'ETIMEDOUT') return 'never ends';
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split('\n').at(-1));
}

for (const build of ['legacy', 'modern']) {
  test(`the ${build} worker ends on malformed counts and keeps valid ones (#1428, #1466)`, () => {
    const file = require.resolve(`pdfjs-dist/${build === 'legacy' ? 'legacy/' : ''}build/pdf.worker.mjs`);
    const original = readFileSync(file, 'utf8');
    const dir = mkdtempSync(join(tmpdir(), 'opds-bounded-'));
    try {
      writeFileSync(join(dir, 'probe.mjs'), PROBE);
      writeFileSync(join(dir, 'old.mjs'), original + EXPORT);
      writeFileSync(join(dir, 'new.mjs'), patchPdfjsWorker(original) + EXPORT);
      const old = pathToFileURL(join(dir, 'old.mjs')).href;
      const patched = pathToFileURL(join(dir, 'new.mjs')).href;
      const R3 = [0, 10, 0, 10, 0, 10];
      const valid = [
        ['W', [1, 3, 500]],
        ['W', [0, 65535, 500]],
        ['W', [5, [100, 200], 9, 9, 300]],
        ['W2', [1, 3, 880, 500, -1000]],
        ['ps', '{ 1 add dup pop }'],
        ['ps', '{ 2 3 0 copy }', R3],
        ['ps', '{ 2 3 3 1 roll }', R3],
        ['ps', '{ 2 3 3 -1 roll }', R3],
        ['ps', '{ 2 3 3 -301 roll }', R3],
        ['ps', '{ 2 1 index }', R3],
      ];
      for (const what of valid) assert.deepEqual(run(dir, patched, what), run(dir, old, what), JSON.stringify(what));
      const endless = [
        ['W', [9007199254740992, 9007199254740996, 500]],
        ['W2', [9007199254740992, 9007199254740996, 880, 500, -1000]],
        ['ps', '{ 1 add 100000000000 copy }'],
        ['ps', '{ 1 add 100000000000 1 roll }'],
      ];
      for (const what of endless) {
        if (build === 'legacy') assert.equal(run(dir, old, what, 4000), 'never ends', `control ${JSON.stringify(what)}`);
        assert.notEqual(run(dir, patched, what), 'never ends', JSON.stringify(what));
      }
      // A safe integer is not enough: this range has nine quadrillion steps.
      assert.equal(run(dir, patched, ['W', [10, 9007199254740991, 500]]), '65526:10,11,12');
      assert.equal(run(dir, patched, ['W', [-9007199254740991, 2, 500]]), '3:0,1,2');
      // A skipped operator leaves the values below it alone.
      assert.deepEqual(run(dir, patched, ['ps', '{ 1 add 100000000000 copy }']), [2]);
      assert.deepEqual(run(dir, patched, ['ps', '{ 1 add 100000000000 1 roll }']), [2]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test('the backport is idempotent and refuses a worker it does not know', () => {
  const source = readFileSync(require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs'), 'utf8');
  const once = patchBoundedLoops(source);
  assert.notEqual(once, source);
  assert.equal(patchBoundedLoops(once), once);
  assert.throws(() => patchBoundedLoops('something else'), /bounded-loop backport/);
});
