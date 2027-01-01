import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('../core/app-test-hooks.mjs', import.meta.url, {
  data: { extraStubs: ['/js/pdf/loader.js', '/js/pdf/saver.js'] },
});
const { installeerBrowserStubs } = await import('../core/app-test-hooks.mjs');
installeerBrowserStubs();
const { state, createDocument } = await import('../core/state.ts');
const { startHerstel, noodopslag, MAX_BRON_BYTES } = await import('./herstel.js');
const { meldSchoonAfsluiten, meldOpgeslagen } = await import('./haken.js');

test('only a skipped snapshot shows the size limit, per document and until a successful snapshot or save', async t => {
  const sizes = new Map();
  const logs = [];
  window.__TAURI__ = {
    core: { async invoke(cmd, args) {
      if (cmd === 'herstel_info') return { instantie: { id: 'test' }, headless: true };
      if (cmd === 'herstel_lijst') return [];
      if (cmd === 'herstel_log') logs.push(args.bericht);
    } },
    event: { listen() {} },
  };
  globalThis.__nep = {
    getCachedPdfBytes: path => ({ length: sizes.get(path) }),
    bouwMomentopname: () => new Uint8Array([1, 2, 3]),
  };
  assert.equal(await startHerstel({ hoofd: false }), true);
  t.after(meldSchoonAfsluiten);
  state.documents = [1, 0, -1].map(delta => {
    const doc = createDocument('/test/' + delta + '.pdf');
    sizes.set(doc.filePath, MAX_BRON_BYTES + delta);
    return Object.assign(doc, { pdfDoc: { numPages: 1 }, modified: true });
  });
  const [large, exact, small] = state.documents;
  assert.ok(!large._recoverySizeLimit);
  for (let i = 0; i < 2; i++) {
    assert.equal(await noodopslag('test'), 2);
    assert.equal(large._recoverySizeLimit, true);
    assert.ok(!exact._recoverySizeLimit && !small._recoverySizeLimit);
  }
  assert.equal(logs.filter(msg => msg.includes('above the limit')).length, 1);
  sizes.set(large.filePath, MAX_BRON_BYTES);
  assert.equal(await noodopslag('test'), 3);
  assert.ok(!large._recoverySizeLimit);
  sizes.set(large.filePath, MAX_BRON_BYTES + 1);
  assert.equal(await noodopslag('test'), 2);
  assert.equal(large._recoverySizeLimit, true);
  meldOpgeslagen(large);
  assert.ok(!large._recoverySizeLimit);
});
