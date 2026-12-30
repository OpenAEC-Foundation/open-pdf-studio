import test from 'node:test';
import assert from 'node:assert/strict';
import { createPageClipboard } from './window-page-clipboard.js';

test('native transfer keeps bytes and metadata, excludes the live proxy, and refreshes on paste', async () => {
  let latest;
  const exchange = async (packet, known) => {
    if (packet) latest = structuredClone(packet);
    return { latest: latest?.id !== known ? latest : null, empty: !latest };
  };
  const proxy = { render() {} };
  const copy = { bytes: new Uint8Array([0, 255, 254, 1]), paginas: [3, 5], pdfDoc: proxy,
    pageScales: [null, { unit: 'mm' }], layers: [{ name: 'Étage' }], linkDoelen: [{ doel: 1 }] };
  let fromB, fromA;
  const a = createPageClipboard({ exchange, receive: v => { fromB = v; } });
  const b = createPageClipboard({ exchange, receive: v => { fromA = v; } });
  await a.publish(copy);
  assert.equal(latest.data.pdfDoc, undefined);
  assert.equal(latest.data.linkDoelen, undefined);
  await b.refresh();
  assert.deepEqual(fromA, { ...copy, pdfDoc: null, linkDoelen: [] });
  fromA.bytes[0] = 4;
  assert.equal(copy.bytes[0], 0);
  await b.publish({ ...copy, paginas: [2] });
  await a.refresh();
  assert.deepEqual(fromB.paginas, [2]);
  assert.equal(copy.pdfDoc, proxy);
});

test('only one matching receipt can finish a cut, and a superseding copy cancels it', async () => {
  const bus = { postMessage() {}, close() {} };
  const channel = createPageClipboard({ bus, receive() {} });
  const copy = { bytes: new Uint8Array([1]), paginas: [1], moveId: 'original' };
  let count = 0;
  const ack = moveId => bus.onmessage({ data: { kind: 'pasted', moveId } });
  await channel.publish(copy, () => count++);
  ack('older');
  assert.equal(count, 0);
  ack('original');
  ack('original');
  assert.equal(count, 1);
  await channel.publish({ ...copy, moveId: 'next' }, () => count++);
  await channel.publish({ ...copy, moveId: null });
  ack('next');
  assert.equal(count, 1);
  channel.close();
});

test('a failed publication allows local paste but never confirms a move', async t => {
  t.mock.method(console, 'warn', () => {});
  let finished = false;
  const channel = createPageClipboard({
    exchange: async () => { throw Error('broker unavailable'); },
    receive: () => assert.fail('should keep local pages'),
  });
  await channel.publish({ bytes: new Uint8Array([5]), paginas: [1], moveId: 'local' }, () => { finished = true; });
  await channel.refresh();
  await channel.pasted('local');
  assert.equal(finished, false);
  channel.close();
});
