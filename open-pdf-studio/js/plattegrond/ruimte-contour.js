// The outline of what the walls enclose, as drawn (#1610). Pure module.
//
// A room is a hole in the union of all wall bands: whatever looks closed on
// the sheet is closed here, whatever the location line, drawing direction,
// thickness or angle, also with walls crossing or overshooting each other and
// with a wall stub sticking into the room. An island inside a room comes out
// as an outline of its own, so it can be taken off the area.
//
// Coordinates in page points. `eps` is how far a band reaches past its ends:
// a fraction of a real millimetre, so walls that just touch are joined while a
// gap of 1 mm stays a gap.

const SNAP = 2e-4;      // vertices closer than this are one point
const PROEF = 1e-3;     // offset of the inside/outside probe next to an edge

const punt = (x, y) => ({ x, y });
const kruis = (ax, ay, bx, by) => ax * by - ay * bx;

function richting(w) {
  const dx = w.endX - w.startX, dy = w.endY - w.startY;
  const len = Math.hypot(dx, dy);
  return len < 1e-9 ? null : { x: dx / len, y: dy / len, len };
}

/** The band of one wall as a rectangle, `eps` longer at both ends. */
export function wandBand(w, halfW, eps = 0) {
  const u = richting(w);
  if (!u) return null;
  const h = halfW(w);
  const nx = -u.y * h, ny = u.x * h;
  const sx = w.startX - u.x * eps, sy = w.startY - u.y * eps;
  const ex = w.endX + u.x * eps, ey = w.endY + u.y * eps;
  return [punt(sx + nx, sy + ny), punt(ex + nx, ey + ny), punt(ex - nx, ey - ny), punt(sx - nx, sy - ny)];
}

// The outer corner of two walls ending in the same point: without it the two
// rectangles leave a square notch in a room that goes round that corner.
function hoekvullingen(wanden, halfW, eps) {
  const einden = [];
  for (const w of wanden) {
    const u = richting(w);
    if (!u) continue;
    einden.push({ w, x: w.startX, y: w.startY, d: punt(u.x, u.y) });
    einden.push({ w, x: w.endX, y: w.endY, d: punt(-u.x, -u.y) });
  }
  einden.sort((a, b) => a.x - b.x);
  const uit = [];
  for (let i = 0; i < einden.length; i++) {
    for (let j = i + 1; j < einden.length && einden[j].x - einden[i].x <= 4 * eps; j++) {
      const a = einden[i], b = einden[j];
      if (a.w === b.w || Math.hypot(a.x - b.x, a.y - b.y) > 4 * eps) continue;
      const den = kruis(a.d.x, a.d.y, b.d.x, b.d.y);
      if (Math.abs(den) < 1e-6) continue;
      const ha = halfW(a.w), hb = halfW(b.w);
      // The normal of each wall pointing away from the other one.
      const buiten = (p, q, h) => {
        const n = punt(-p.d.y, p.d.x);
        const s = n.x * q.d.x + n.y * q.d.y > 0 ? -h : h;
        return punt(p.x + n.x * s, p.y + n.y * s);
      };
      const pa = buiten(a, b, ha), pb = buiten(b, a, hb);
      const t = kruis(pb.x - pa.x, pb.y - pa.y, b.d.x, b.d.y) / den;
      const hoek = punt(pa.x + a.d.x * t, pa.y + a.d.y * t);
      if (Math.hypot(hoek.x - a.x, hoek.y - a.y) > 6 * Math.max(ha, hb)) continue;
      uit.push({ ring: [punt(a.x, a.y), pa, hoek, pb], eigenaars: [a.w, b.w] });
    }
  }
  return uit;
}

function binnenConvex(p, vorm) {
  if (p.x < vorm.minX || p.x > vorm.maxX || p.y < vorm.minY || p.y > vorm.maxY) return false;
  let teken = 0;
  const r = vorm.ring;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length];
    const k = kruis(b.x - a.x, b.y - a.y, p.x - a.x, p.y - a.y);
    if (Math.abs(k) < 1e-12) return false;
    if (teken === 0) teken = Math.sign(k);
    else if (Math.sign(k) !== teken) return false;
  }
  return true;
}

export function metKader(vorm) {
  const xs = vorm.ring.map((p) => p.x), ys = vorm.ring.map((p) => p.y);
  return { ...vorm, minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

// "Is this point inside any shape?" with a grid, so a large plan stays quick.
function unieToets(vormen) {
  let maat = 0;
  for (const v of vormen) maat += Math.max(v.maxX - v.minX, v.maxY - v.minY);
  maat = Math.max(1, maat / Math.max(1, vormen.length) / 2);
  const vakken = new Map();
  for (const v of vormen) {
    for (let i = Math.floor(v.minX / maat); i <= Math.floor(v.maxX / maat); i++) {
      for (let j = Math.floor(v.minY / maat); j <= Math.floor(v.maxY / maat); j++) {
        const sleutel = `${i},${j}`;
        if (!vakken.has(sleutel)) vakken.set(sleutel, []);
        vakken.get(sleutel).push(v);
      }
    }
  }
  return (p) => (vakken.get(`${Math.floor(p.x / maat)},${Math.floor(p.y / maat)}`) || []).some((v) => binnenConvex(p, v));
}

// Split every edge at crossings and at corners of other shapes lying on it.
function knip(randen) {
  randen.sort((p, q) => p.minX - q.minX);
  for (let i = 0; i < randen.length; i++) {
    const p = randen[i];
    for (let j = i + 1; j < randen.length && randen[j].minX <= p.maxX + SNAP; j++) {
      const q = randen[j];
      if (q.minY > p.maxY + SNAP || q.maxY < p.minY - SNAP) continue;
      const den = kruis(p.dx, p.dy, q.dx, q.dy);
      if (Math.abs(den) > 1e-9 * p.len * q.len) {
        const t = kruis(q.a.x - p.a.x, q.a.y - p.a.y, q.dx, q.dy) / den;
        const s = kruis(q.a.x - p.a.x, q.a.y - p.a.y, p.dx, p.dy) / den;
        const mt = SNAP / p.len, ms = SNAP / q.len;
        if (t >= -mt && t <= 1 + mt && s >= -ms && s <= 1 + ms) { p.snede.push(t); q.snede.push(s); }
      } else {
        for (const [r, o] of [[p, q], [q, p]]) {
          for (const e of [o.a, o.b]) {
            const d = Math.abs(kruis(r.dx, r.dy, e.x - r.a.x, e.y - r.a.y)) / r.len;
            const t = ((e.x - r.a.x) * r.dx + (e.y - r.a.y) * r.dy) / (r.len * r.len);
            if (d <= SNAP && t > 0 && t < 1) r.snede.push(t);
          }
        }
      }
    }
  }
}

function puntenNet() {
  const punten = [], vakken = new Map();
  const vak = (v) => Math.floor(v / (SNAP * 4));
  return {
    punten,
    index(p) {
      for (let i = vak(p.x) - 1; i <= vak(p.x) + 1; i++) {
        for (let j = vak(p.y) - 1; j <= vak(p.y) + 1; j++) {
          for (const k of vakken.get(`${i},${j}`) || []) {
            if (Math.hypot(punten[k].x - p.x, punten[k].y - p.y) <= SNAP * 2) return k;
          }
        }
      }
      const k = punten.push({ x: p.x, y: p.y }) - 1;
      const sleutel = `${vak(p.x)},${vak(p.y)}`;
      if (!vakken.has(sleutel)) vakken.set(sleutel, []);
      vakken.get(sleutel).push(k);
      return k;
    },
  };
}

// Drop the points that split a straight side.
function zonderTussenpunten(lus) {
  const uit = [];
  for (let i = 0; i < lus.length; i++) {
    const a = lus[(i - 1 + lus.length) % lus.length], b = lus[i], c = lus[(i + 1) % lus.length];
    const k = kruis(b.x - a.x, b.y - a.y, c.x - b.x, c.y - b.y);
    if (Math.abs(k) > 1e-7 * Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(c.x - b.x, c.y - b.y)) uit.push(b);
  }
  return uit;
}

/**
 * The outlines of the union of the wall bands.
 *
 * @param {object[]} wanden  { id, startX, startY, endX, endY, dikteMm }
 * @param {(w: object) => number} halfW  half thickness in points
 * @param {number} eps  reach past a wall end, in points
 * @returns {{ring: {x,y}[], som: number, wanden: Set<object>}[]} `som` is the
 *   shoelace sum: positive round an enclosed space, negative round a group of
 *   walls (its outer side).
 */
export function omtrekLussen(wanden, halfW, eps) {
  const vormen = [];
  for (const w of wanden) {
    const ring = wandBand(w, halfW, eps);
    if (ring) vormen.push(metKader({ ring, eigenaars: [w] }));
  }
  for (const v of hoekvullingen(wanden, halfW, eps)) vormen.push(metKader(v));

  const randen = [];
  for (const vorm of vormen) {
    for (let i = 0; i < vorm.ring.length; i++) {
      const a = vorm.ring[i], b = vorm.ring[(i + 1) % vorm.ring.length];
      const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
      if (len <= SNAP) continue;
      randen.push({
        a, b, dx, dy, len, vorm, snede: [0, 1],
        minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x), minY: Math.min(a.y, b.y), maxY: Math.max(a.y, b.y),
      });
    }
  }
  knip(randen);

  const inUnie = unieToets(vormen);
  const net = puntenNet();
  const halve = new Map();        // "from:to" → directed edge, empty on its left
  for (const r of randen) {
    const ts = r.snede.map((t) => Math.min(1, Math.max(0, t))).sort((a, b) => a - b);
    for (let i = 0; i + 1 < ts.length; i++) {
      if ((ts[i + 1] - ts[i]) * r.len <= SNAP) continue;
      const p = punt(r.a.x + r.dx * ts[i], r.a.y + r.dy * ts[i]);
      const q = punt(r.a.x + r.dx * ts[i + 1], r.a.y + r.dy * ts[i + 1]);
      let van = net.index(p), naar = net.index(q);
      if (van === naar) continue;
      const m = punt((p.x + q.x) / 2, (p.y + q.y) / 2);
      const nx = -r.dy / r.len * PROEF, ny = r.dx / r.len * PROEF;
      const links = inUnie(punt(m.x + nx, m.y + ny)), rechts = inUnie(punt(m.x - nx, m.y - ny));
      if (links === rechts) continue;
      if (links) [van, naar] = [naar, van];
      const sleutel = `${van}:${naar}`;
      let rand = halve.get(sleutel);
      if (!rand) {
        rand = { van, naar, wanden: new Set(), gebruikt: false };
        halve.set(sleutel, rand);
      }
      for (const w of r.vorm.eigenaars) rand.wanden.add(w);
    }
  }

  const uit = new Map();
  for (const h of halve.values()) {
    if (!uit.has(h.van)) uit.set(h.van, []);
    uit.get(h.van).push(h);
  }
  const hoek = (a, b) => Math.atan2(net.punten[b].y - net.punten[a].y, net.punten[b].x - net.punten[a].x);
  const lussen = [];
  for (const start of halve.values()) {
    if (start.gebruikt) continue;
    const ring = [], eigenaars = new Set();
    let h = start;
    while (h && !h.gebruikt) {
      h.gebruikt = true;
      ring.push(net.punten[h.van]);
      for (const w of h.wanden) eigenaars.add(w);
      // The sharpest turn towards the empty side keeps to this outline.
      const terug = hoek(h.naar, h.van);
      let beste = null, kleinste = Infinity;
      for (const k of uit.get(h.naar) || []) {
        if (k.gebruikt && k !== start) continue;
        let d = terug - hoek(k.van, k.naar);
        while (d <= 1e-9) d += 2 * Math.PI;
        while (d > 2 * Math.PI + 1e-9) d -= 2 * Math.PI;
        if (d < kleinste) { kleinste = d; beste = k; }
      }
      h = beste;
    }
    const schoon = zonderTussenpunten(ring);
    if (h !== start || schoon.length < 3) continue;
    let som = 0;
    for (let i = 0; i < schoon.length; i++) {
      const a = schoon[i], b = schoon[(i + 1) % schoon.length];
      som += a.x * b.y - b.x * a.y;
    }
    lussen.push({ ring: schoon.map((p) => punt(p.x, p.y)), som, wanden: eigenaars });
  }
  return lussen;
}

/** Shortest distance from p to a convex band, with the nearest point on it. */
export function naarBand(p, ring, kader = metKader({ ring })) {
  if (binnenConvex(p, kader)) return { afstand: 0, op: punt(p.x, p.y) };
  let beste = { afstand: Infinity, op: null };
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    const op = punt(a.x + dx * t, a.y + dy * t);
    const afstand = Math.hypot(p.x - op.x, p.y - op.y);
    if (afstand < beste.afstand) beste = { afstand, op };
  }
  return beste;
}
