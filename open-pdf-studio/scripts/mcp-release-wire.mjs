import assert from 'node:assert/strict';
import net from 'node:net';

// Replay the initialize request supplied in #1537 byte for byte.
export const initializeRequest = Buffer.from('POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:9223\r\nContent-Type: application/json\r\nContent-Length: 58\r\nConnection: close\r\n\r\n{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}');

export function decodeResponse(raw) {
  const boundary = raw.indexOf('\r\n\r\n');
  assert(boundary >= 0, 'Missing HTTP header/body separator');
  const [status, ...lines] = raw.subarray(0, boundary).toString('ascii').split('\r\n');
  assert.match(status, /^HTTP\/1\.[01] 200(?: |$)/, 'Expected HTTP 200');
  const headers = new Map();
  for (const line of lines) {
    const colon = line.indexOf(':');
    assert(colon > 0, 'Malformed response header');
    const name = line.slice(0, colon).toLowerCase();
    assert(!headers.has(name), `Duplicate response header: ${name}`);
    headers.set(name, line.slice(colon + 1).trim());
  }
  assert.match(headers.get('content-type') || '', /^application\/json(?:;|$)/i);
  const body = raw.subarray(boundary + 4);
  const length = headers.get('content-length');
  const transfer = headers.get('transfer-encoding');
  let decoded;
  if (transfer !== undefined) {
    assert.equal(length, undefined, 'Ambiguous Content-Length and Transfer-Encoding');
    assert.equal(transfer.toLowerCase(), 'chunked', 'Unsupported transfer encoding');
    let offset = 0;
    const chunks = [];
    while (true) {
      const end = body.indexOf('\r\n', offset);
      assert(end >= offset, 'Missing chunk-size line');
      const sizeText = body.subarray(offset, end).toString('ascii');
      assert.match(sizeText, /^[0-9a-f]+$/i, 'Invalid chunk size');
      const size = Number.parseInt(sizeText, 16);
      assert(Number.isSafeInteger(size), 'Chunk size exceeds integer range');
      offset = end + 2;
      if (size === 0) {
        assert(body.subarray(offset).equals(Buffer.from('\r\n')), 'Missing final CRLF or unexpected trailers/bytes');
        break;
      }
      assert(size <= body.length - offset - 2, 'Truncated chunk');
      chunks.push(body.subarray(offset, offset + size));
      offset += size;
      assert(body.subarray(offset, offset + 2).equals(Buffer.from('\r\n')), 'Missing chunk CRLF');
      offset += 2;
    }
    decoded = Buffer.concat(chunks);
  } else {
    assert.match(length || '', /^(0|[1-9][0-9]*)$/, 'Missing or invalid Content-Length');
    assert.equal(Number(length), body.length, 'Content-Length does not match socket bytes');
    decoded = body;
  }
  return { headers: Object.fromEntries(headers), body: decoded, json: JSON.parse(decoded.toString('utf8')) };
}

// Never pass through an HTTP client: retain framing exactly as received.
export function captureResponse(port, onPartial = () => {}, timeoutMs = 10_000) {
  return new Promise((resolve, reject) => {
    const parts = [];
    let length = 0;
    let finished = false;
    const socket = net.createConnection({ host: '127.0.0.1', port });
    const timer = setTimeout(() => finish(new Error('TCP exchange exceeded deadline')), timeoutMs);
    function finish(error) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      socket.destroy();
      const raw = Buffer.concat(parts);
      onPartial(raw);
      if (error) reject(error); else resolve(raw);
    }
    socket.once('connect', () => socket.write(initializeRequest));
    socket.on('data', chunk => {
      length += chunk.length;
      if (length > 1024 * 1024) return finish(new Error('Initialize response exceeds 1 MiB'));
      parts.push(chunk);
    });
    socket.once('error', finish);
    socket.once('end', () => finish());
    socket.once('close', () => { if (!finished) finish(new Error('TCP connection closed without EOF')); });
  });
}
