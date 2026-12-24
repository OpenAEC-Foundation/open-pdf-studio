import assert from 'node:assert/strict';
import net from 'node:net';
import { once } from 'node:events';
import test from 'node:test';
import { captureResponse, decodeResponse, initializeRequest } from './mcp-release-wire.mjs';

const json = '{"id":1,"jsonrpc":"2.0","result":{"capabilities":{"tools":{"listChanged":false}},"protocolVersion":"2025-03-26","serverInfo":{"name":"open-pdf-studio","version":"2026.51.7"}}}';
const response = (headers, body = json) => Buffer.from(`HTTP/1.1 200 OK\r\ncontent-type: application/json\r\n${headers}\r\n\r\n${body}`);

test('exact reported initialize request has a 58-byte body', () => {
  const offset = initializeRequest.indexOf('\r\n\r\n');
  assert.equal(initializeRequest.subarray(offset + 4).length, 58);
  assert.equal(JSON.parse(initializeRequest.subarray(offset + 4)).method, 'initialize');
});
test('reported 2026.51.7 and 2026.52.4 responses reject missing chunk framing', () => {
  for (const [version, date] of [
    ['2026.51.7', 'Sat, 19 Dec 2026 06:14:56 GMT'],
    ['2026.52.4', 'Thu, 24 Dec 2026 08:15:09 GMT'],
  ]) {
    const body = json.replace('2026.51.7', version);
    const raw = Buffer.from(`HTTP/1.1 200 OK\r\ntransfer-encoding: chunked\r\ncontent-type: application/json\r\nconnection: close\r\ndate: ${date}\r\n\r\n${body}`);
    assert.equal(raw.length, 310);
    assert.equal(Buffer.byteLength(body), 175);
    assert.throws(() => decodeResponse(raw), /Missing chunk-size line/);
  }
});
test('valid Content-Length and chunked responses preserve the same JSON', () => {
  const fixed = decodeResponse(response('content-length: 175'));
  const chunked = decodeResponse(response('transfer-encoding: chunked', `af\r\n${json}\r\n0\r\n\r\n`));
  assert.deepEqual(fixed.json, chunked.json);
  assert.equal(fixed.json.result.serverInfo.version, '2026.51.7');
});
test('reject truncated, ambiguous and unterminated responses', () => {
  assert.throws(() => decodeResponse(response('content-length: 176')), /Content-Length/);
  assert.throws(() => decodeResponse(response('content-length: 175\r\ntransfer-encoding: chunked')), /Ambiguous/);
  assert.throws(() => decodeResponse(response('transfer-encoding: chunked', `af\r\n${json}\r\n`)), /Missing chunk-size/);
  assert.throws(() => decodeResponse(response('transfer-encoding: chunked', 'af\r\nshort\r\n')), /Truncated/);
  assert.throws(() => decodeResponse(response('content-length: 175\r\ncontent-length: 175')), /Duplicate/);
});
test('capture retains bytes across TCP packets without decoding HTTP', async () => {
  const raw = response('transfer-encoding: chunked');
  let sent;
  const server = net.createServer(socket => socket.once('data', request => {
    sent = request;
    socket.write(raw.subarray(0, 40));
    setImmediate(() => socket.end(raw.subarray(40)));
  }));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    assert.deepEqual(await captureResponse(server.address().port), raw);
    assert.deepEqual(sent, initializeRequest);
  } finally { server.close(); }
});
test('timeout preserves a partial capture and fails instead of treating it as complete', async () => {
  const server = net.createServer(socket => socket.once('data', () => socket.write('HTTP/1.1 200 OK\r\n')));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let partial;
  try {
    await assert.rejects(captureResponse(server.address().port, raw => { partial = raw; }, 250), /deadline/);
    assert.equal(partial.toString(), 'HTTP/1.1 200 OK\r\n');
  } finally { server.close(); }
});
