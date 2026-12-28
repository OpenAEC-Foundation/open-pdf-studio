// The bridge's own HTTP reader (#1537): valid answers by the rules, the answer
// a filter on the reporter's computer made of it, and answers that are broken.
import assert from 'node:assert/strict';
import net from 'node:net';
import test from 'node:test';
import { httpPost, leesAntwoord, uitStukken } from './http-post.mjs';
import { maakBrug, NIET_BEREIKBAAR } from './brug.mjs';

const JSONTEKST = '{"id":1,"jsonrpc":"2.0","result":{"naam":"tékst €"}}';
const kop = (...r) => ['HTTP/1.1 200 OK', 'content-type: application/json', ...r, '', ''].join('\r\n');
const stuk = (t) => `${Buffer.byteLength(t).toString(16)}\r\n${t}\r\n`;
const metLengte = kop(`content-length: ${Buffer.byteLength(JSONTEKST)}`, 'connection: close') + JSONTEKST;
const inStukken = kop('transfer-encoding: chunked') + stuk(JSONTEKST.slice(0, 20)) + stuk(JSONTEKST.slice(20)) + '0\r\n\r\n';
// Exactly the shape of the capture in #1537.
const verminkt = 'HTTP/1.1 200 OK\r\ntransfer-encoding: chunked\r\ncontent-type: application/json\r\nconnection: close\r\n'
  + 'date: Fri, 25 Dec 2026 06:01:06 GMT\r\n\r\n' + JSONTEKST;

async function server(antwoord, { perByte = false } = {}) {
  const verzoeken = [];
  const s = net.createServer((lijn) => {
    let in_ = '';
    lijn.on('data', async (d) => {
      in_ += d.toString('utf8');
      const m = /content-length: (\d+)/i.exec(in_);
      const body = in_.split('\r\n\r\n')[1] ?? '';
      if (!m || Buffer.byteLength(body) < Number(m[1])) return;
      verzoeken.push(in_);
      if (perByte) for (const b of Buffer.from(antwoord)) { lijn.write(Buffer.from([b])); await new Promise((r) => setImmediate(r)); }
      else lijn.write(antwoord);
      lijn.end();
    });
    lijn.on('error', () => {});
  });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  return { adres: `http://127.0.0.1:${s.address().port}/mcp`, verzoeken, dicht: () => new Promise((r) => s.close(r)) };
}

for (const [naam, antwoord] of [['a length', metLengte], ['real chunks', inStukken], ['chunked in the header only', verminkt]]) {
  test(`answer with ${naam}, whole and byte by byte`, async () => {
    for (const perByte of [false, true]) {
      const s = await server(antwoord, { perByte });
      try {
        const r = await httpPost(s.adres, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"vraag":"é"}' });
        assert.equal(await r.text(), JSONTEKST);
        assert.equal(s.verzoeken.length, 1, 'the message is sent once');
        assert.match(s.verzoeken[0], /^POST \/mcp HTTP\/1\.1\r\n/);
        assert.ok(s.verzoeken[0].endsWith('{"vraag":"é"}'));
      } finally { await s.dicht(); }
    }
  });
}

test('interim answers are skipped', () => {
  assert.equal(leesAntwoord(Buffer.from('HTTP/1.1 100 Continue\r\n\r\n' + metLengte), false), JSONTEKST);
});

test('a broken answer is an error, never half a message', () => {
  assert.throws(() => leesAntwoord(Buffer.from(metLengte.slice(0, -5)), true), /Incomplete/);
  assert.throws(() => leesAntwoord(Buffer.from(verminkt.slice(0, -5)), true), /Incomplete/);
  assert.throws(() => leesAntwoord(Buffer.from(inStukken.slice(0, -9)), true), /Incomplete/);
  assert.throws(() => leesAntwoord(Buffer.from(''), true), /closed/);
  assert.throws(() => leesAntwoord(Buffer.from('SSH-2.0-x\r\n\r\n'), true), /No HTTP/);
  assert.equal(uitStukken(Buffer.from('5\r\nabc')), null);
});

test('through the bridge: the altered answer arrives, a closed app keeps its message', async () => {
  const s = await server(verminkt);
  const vraag = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'app_list_tabs' } });
  const adres = s.adres;
  try {
    assert.equal(await maakBrug({ endpoint: adres, tools: [], versie: '1' })(vraag), JSONTEKST);
    assert.equal(s.verzoeken.length, 1);
  } finally { await s.dicht(); }
  const uit = JSON.parse(await maakBrug({ endpoint: adres, tools: [], versie: '1' })(vraag));
  assert.equal(uit.result.content[0].text, NIET_BEREIKBAAR);
});
