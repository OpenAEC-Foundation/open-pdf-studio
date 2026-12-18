import test from 'node:test';
import assert from 'node:assert/strict';
import { addBeforeSaveHook, runBeforeSaveHooks, hookCount } from './save-hooks.js';

test('hooks run in order, are awaited, and get the save info', async () => {
  const log = [];
  const off1 = addBeforeSaveHook(async (i) => { await new Promise((r) => setTimeout(r, 10)); log.push(['a', i.saveAs]); });
  const off2 = addBeforeSaveHook((i) => { log.push(['b', i.documentId]); });
  await runBeforeSaveHooks({ documentId: 'd1', saveAs: true });
  assert.deepEqual(log, [['a', true], ['b', 'd1']]);
  off1(); off2();
  assert.equal(hookCount(), 0);
});

test('a hook that throws does not stop the others or the save', async () => {
  let ran = false;
  const off1 = addBeforeSaveHook(() => { throw new Error('boom'); });
  const off2 = addBeforeSaveHook(() => { ran = true; });
  const warn = console.warn; console.warn = () => {};
  try { await runBeforeSaveHooks({}); } finally { console.warn = warn; }
  assert.ok(ran);
  off1(); off2();
});

test('a removed hook no longer runs; a non-function is refused', async () => {
  let n = 0;
  const off = addBeforeSaveHook(() => { n++; });
  off();
  await runBeforeSaveHooks({});
  assert.equal(n, 0);
  assert.throws(() => addBeforeSaveHook('x'), TypeError);
});
