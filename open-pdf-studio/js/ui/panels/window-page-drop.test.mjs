import test from 'node:test';
import assert from 'node:assert/strict';
import { receivePageDrop, sendPageDrop } from './window-page-drop.js';

const target = { x: 120, y: 240, pid: process.pid };
test('drop uses physical coordinates and only finishes after a committed insert', async t => {
  globalThis.window = { devicePixelRatio: 2 };
  t.after(() => { delete globalThis.window; });
  let active = true, success = false;
  const events = [];
  const stop = receivePageDrop(target.pid, {
    locate: (x, y) => active && { gap: { x, y } },
    highlight() {},
    insert: ({ gap }, copy) => {
      events.push([gap, [...copy.bytes], copy.pdfDoc, copy.paginas]);
      return success;
    },
  });
  t.after(stop);
  const prepare = () => {
    events.push('prepared');
    return { copy: { bytes: new Uint8Array([5, 6]), pdfDoc: { render() {} }, paginas: [1, 3] },
      finish: () => events.push('finished') };
  };
  assert.equal(await sendPageDrop(target, prepare), false);
  assert.deepEqual(events, ['prepared', [{ x: 60, y: 120 }, [5, 6], undefined, [1, 3]]]);
  active = false;
  assert.equal(await sendPageDrop(target, prepare), false);
  assert.equal(events.length, 2);
  active = success = true;
  assert.equal(await sendPageDrop(target, prepare), true);
  assert.deepEqual(events.slice(2), [...events.slice(0, 2), 'finished']);
  await assert.rejects(sendPageDrop(target, () => { throw Error('cancel'); }), /cancel/);
  assert.equal(events.length, 5);
});
