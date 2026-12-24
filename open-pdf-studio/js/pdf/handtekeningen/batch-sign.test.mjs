import test from 'node:test';
import assert from 'node:assert/strict';
import { onthoudOpgeslagenVersie } from './opgeslagen-versie.js';
import { destination, verifyTabs, selectedPages, planBatch, runBatch, signingRequest } from './batch-sign.js';

const box = { width: 144, height: 72, right: 36, bottom: 36 };
const pages = [
  { width: 792, height: 612, convertToPdfPoint: (x, y) => [x + 10, 632 - y] },
  { width: 612, height: 792, convertToPdfPoint: (x, y) => [y, x] },
];
const make = path => ({ path, hash: [1, 2], pages, range: '', boxes: {} });
const rows = [make('C:/a.pdf'), make('C:/b.pdf'), make('C:/c.pdf')];
const ok = async () => {};

test('explicit page selection never silently skips invalid or duplicate sheets', () => {
  assert.deepEqual(selectedPages('3-4, 1', 4), [1, 3, 4]);
  for (const text of ['1-5', '0', '3-1', '1,', 'first', '2,1-2', '1.1']) {
    assert.throws(() => selectedPages(text, 4), /range/);
  }
});

test('fixed physical offsets, rotated CropBox and per-sheet override', async () => {
  const row = make('C:/one.pdf');
  row.boxes[2] = { ...box, bottom: 50 };
  const [job] = await planBatch([row], 'C:/out', box, ok);
  assert.equal(job.doel, 'C:/out/one (signed).pdf');
  assert.deepEqual(job.fields, [
    { pagina: 1, rechthoek: [622, 56, 766, 128] },
    { pagina: 2, rechthoek: [670, 432, 742, 576] },
  ]);
  await assert.rejects(planBatch(rows, 'out', { ...box, right: 500 }, ok), /outsidePage/);
});

test('a mark on the page edge stays inside the page box after rounding', async () => {
  const viewBox = [0.004, 0.006, 595.276, 841.888];
  const [x0, y0, x1, y1] = viewBox;
  const row = make('C:/edge.pdf');
  row.pages = [{ width: x1 - x0, height: y1 - y0, viewBox, convertToPdfPoint: (x, y) => [x0 + x, y1 - y] }];
  const place = async edge => (await planBatch([row], 'C:/out', edge, ok))[0].fields[0].rechthoek;
  const low = await place({ width: 100, height: 50, right: 0, bottom: 0 });
  assert.deepEqual([low[2], low[1]], [595.276, 0.01]);
  const high = await place({ width: 100, height: 50, right: x1 - x0 - 100, bottom: y1 - y0 - 50 });
  assert.deepEqual([high[0], high[3]], [0.004, 841.888]);
});

test('refuse duplicate destinations and collisions with inputs before signing', async () => {
  for (const path of ['C:/other/A.PDF', 'C:/out/a (signed).pdf']) {
    await assert.rejects(planBatch([rows[0], make(path)], 'C:/out', box, ok), /collision/);
  }
});

test('one request per PDF, no password or file credentials in a Windows request', async () => {
  const plan = await planBatch(rows, 'out', box, ok);
  const data = { options: { p12: 'test.p12', tijdstempelUrl: 'https://example.invalid' },
    password: 'fixture', certificate: { vingerafdruk: 'a'.repeat(64) }, image: 'art', date: 'today' };
  const [cmd, args] = signingRequest(plan[0], data);
  assert.equal(cmd, 'pdf_sign_windows');
  assert.equal(args.opties.batch.stempels.length, 1);
  assert.equal(args.opties.zichtbaar.weergaveBase64, 'art');
  assert.deepEqual(args.bronHash, args.opties.batch.bronHash);
  assert.equal('p12' in args || 'wachtwoord' in args, false);
  const [p12, file] = signingRequest(plan[0], { ...data, certificate: {} });
  assert.equal(p12, 'pdf_sign');
  assert.equal(file.wachtwoord, 'fixture');
  assert.equal(file.tijdstempelUrl, data.options.tijdstempelUrl);
});

test('provider errors, timestamp failure, source change and cancel stop the queue without a retry', async () => {
  const plan = await planBatch(rows, 'out', box, ok);
  for (const failure of ['provider', 'timestamp', 'changed', 'cancel', 'none']) {
    const signed = [], calls = [];
    let cancel = false;
    const result = runBatch(plan, {
      cancelled: () => cancel,
      check: async job => {
        if (job !== plan[1]) return;
        if (failure === 'changed') throw new Error(failure);
        cancel = failure === 'cancel';
      },
      sign: async job => {
        calls.push(job);
        if (job === plan[1] && ['provider', 'timestamp'].includes(failure)) throw new Error(failure);
      },
      status: (job, status) => { if (status === 'signed') signed.push(job); },
    });
    if (failure === 'none' || failure === 'cancel') assert.equal(await result, failure === 'none');
    else await assert.rejects(result, new RegExp(failure));
    assert.deepEqual(signed, failure === 'none' ? plan : [plan[0]]);
    assert.equal(calls.length, { provider: 2, timestamp: 2, changed: 1, cancel: 1, none: 3 }[failure]);
  }
});


test('root output stays absolute and every tab must own the reviewed disk bytes', () => {
  assert.equal(destination('/', '/x/a.pdf'), '/a (signed).pdf');
  const a = { filePath: 'C:/a.pdf' }, b = { saveTargetPath: a.filePath };
  const saved = Uint8Array.of(1, 2);
  onthoudOpgeslagenVersie(a, saved);
  verifyTabs([a], a.filePath, saved.slice(), () => saved);
  assert.throws(() => verifyTabs([a], a.filePath, Uint8Array.of(2, 1), () => saved), /changed/);
  onthoudOpgeslagenVersie(b, saved.slice());
  assert.throws(() => verifyTabs([a, b], a.filePath, saved, () => saved), /changed/);
});
