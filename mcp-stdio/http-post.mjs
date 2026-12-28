// One HTTP POST to the app on this computer, read byte by byte.
//
// Some security software and web filters on Windows sit between two programs
// on the same computer and rewrite the answer: the length goes out of the
// header, "transfer-encoding: chunked" comes in, and the body stays plain JSON
// without the chunk sizes that header promises (#1537). fetch() rejects such an
// answer, and sending the message again could run a tool twice. So the bridge
// reads the answer itself: by the rules when it follows them, and otherwise the
// whole body up to the end of the connection, as long as that is JSON.

import net from 'node:net';

const KOP_EINDE = Buffer.from('\r\n\r\n');

/** The body of a chunked message, null while it is incomplete, undefined when it is not chunked at all. */
export function uitStukken(body) {
  const delen = [];
  for (let plek = 0; ;) {
    const eind = body.indexOf('\r\n', plek);
    const regel = body.subarray(plek, eind < 0 ? Math.min(body.length, plek + 18) : eind).toString('latin1');
    if (!/^[0-9a-f]{0,16}[ \t]*(;.*)?\r?$/i.test(regel)) return undefined;
    if (eind < 0) return null;
    const maat = Number.parseInt(regel, 16);
    if (!Number.isSafeInteger(maat)) return undefined;
    plek = eind + 2;
    if (maat === 0) {
      // Trailers, if any, end with an empty line.
      if (body.subarray(plek, plek + 2).equals(KOP_EINDE.subarray(0, 2)) || body.indexOf(KOP_EINDE, plek) >= 0) return Buffer.concat(delen);
      return null;
    }
    if (body.length < plek + maat + 2) return null;
    if (body[plek + maat] !== 13 || body[plek + maat + 1] !== 10) return undefined;
    delen.push(body.subarray(plek, plek + maat));
    plek += maat + 2;
  }
}

function isJson(tekst) {
  try { JSON.parse(tekst); return true; } catch { return false; }
}

/**
 * Read one HTTP answer. Returns the body as text, or null when more bytes are
 * needed. Throws when the answer is over and cannot be understood.
 */
export function leesAntwoord(bytes, voorbij) {
  let begin = 0;
  for (;;) {
    const grens = bytes.indexOf(KOP_EINDE, begin);
    if (grens < 0) {
      if (voorbij) throw new Error('The connection was closed before an answer arrived');
      return null;
    }
    const [status, ...regels] = bytes.subarray(begin, grens).toString('latin1').split('\r\n');
    const code = Number(/^HTTP\/1\.[01] (\d{3})(?: |$)/.exec(status)?.[1]);
    if (!code) throw new Error('No HTTP answer');
    begin = grens + 4;
    if (code >= 100 && code < 200) continue; // interim answer
    const kop = new Map(regels.map((r) => [r.slice(0, r.indexOf(':')).trim().toLowerCase(), r.slice(r.indexOf(':') + 1).trim()]));
    const body = bytes.subarray(begin);
    if (/\bchunked\b/i.test(kop.get('transfer-encoding') || '')) {
      const heel = uitStukken(body);
      if (heel) return heel.toString('utf8');
      if (!voorbij) return null;
      const tekst = body.toString('utf8');
      if (heel === undefined && isJson(tekst)) return tekst;
      throw new Error('Incomplete chunked answer');
    }
    const lengte = kop.has('content-length') ? Number(kop.get('content-length')) : null;
    if (lengte !== null && body.length >= lengte) return body.subarray(0, lengte).toString('utf8');
    if (!voorbij) return null;
    if (lengte !== null) throw new Error('Incomplete answer');
    return body.toString('utf8');
  }
}

/** As fetch() for the one use here: a POST to an http:// address, answer as text. */
export function httpPost(adres, { headers = {}, body = '' } = {}) {
  const url = new URL(adres);
  if (url.protocol !== 'http:') return fetch(adres, { method: 'POST', headers, body });
  const inhoud = Buffer.from(body, 'utf8');
  const kop = [`POST ${url.pathname}${url.search} HTTP/1.1`, `Host: ${url.host}`,
    ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`),
    `Content-Length: ${inhoud.length}`, 'Connection: close', '', ''].join('\r\n');
  return new Promise((klaar, mis) => {
    const delen = [];
    const lijn = net.connect({ host: url.hostname.replace(/^\[|\]$/g, ''), port: Number(url.port || 80) });
    const probeer = (voorbij) => {
      try {
        const tekst = leesAntwoord(Buffer.concat(delen), voorbij);
        if (tekst === null) return;
        klaar({ text: async () => tekst });
      } catch (e) { mis(e); }
      lijn.destroy();
    };
    lijn.on('connect', () => lijn.write(Buffer.concat([Buffer.from(kop, 'latin1'), inhoud])));
    lijn.on('data', (d) => { delen.push(d); probeer(false); });
    lijn.on('end', () => probeer(true));
    lijn.on('error', mis);
    lijn.on('close', () => mis(new Error('The connection was closed before an answer arrived')));
  });
}
