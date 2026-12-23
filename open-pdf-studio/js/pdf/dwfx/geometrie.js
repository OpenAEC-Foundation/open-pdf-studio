// Geometrie en kleuren uit FixedPage-XAML (#1367): de verkorte padtaal
// ("F1 M 0,0 L 10,0 ..."), PathGeometry/PathFigure-elementen, matrices en
// kleurwaarden. Puur rekenwerk, zonder app-afhankelijkheden.
//
// Een figuur is { start: [x, y], gesloten, gevuld, segmenten } met segmenten
// { type: 'L', p: [x, y], getekend } of { type: 'C', c1, c2, p, getekend }.
// Kwadratische krommen en bogen worden bij het lezen al kubisch.

import { kinderenMet } from './pakket.js';

// ── Matrices ─────────────────────────────────────────────────────────────────
// [m11, m12, m21, m22, dx, dy]: (x, y) -> (x*m11 + y*m21 + dx, x*m12 + y*m22 + dy),
// dezelfde volgorde als de PDF-operator cm.

export const EENHEID = Object.freeze([1, 0, 0, 1, 0, 0]);

/** Getallen uit een lijst als "1,0 0,1" of "1 0 0 1". */
export function getallen(tekst) {
  const m = String(tekst || '').match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
  return m ? m.map(Number) : [];
}

/** Matrix uit "m11,m12,m21,m22,dx,dy", of null. */
export function leesMatrix(tekst) {
  const g = getallen(tekst);
  if (g.length !== 6 || g.some((v) => !Number.isFinite(v))) return null;
  return g;
}

export function isEenheid(m) {
  return !m || (m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0);
}

export function pasToe(m, x, y) {
  if (!m) return [x, y];
  return [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]];
}

// ── Kleuren ──────────────────────────────────────────────────────────────────

function lineairNaarSrgb(c) {
  const v = Math.max(0, Math.min(1, c));
  return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

/**
 * Een XPS-kleur als { rgb: [r, g, b] (0..1), alpha (0..1) }, of null.
 * Kent #RRGGBB, #AARRGGBB, sc#r,g,b en sc#a,r,g,b. Een ContextColor (ICC-
 * profiel) wordt benaderd: drie kanalen als RGB, vier als CMYK, anders grijs.
 */
export function leesKleur(tekst) {
  const s = String(tekst || '').trim();
  let m = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.exec(s);
  if (m) {
    const h = m[1];
    const a = h.length === 8 ? parseInt(h.slice(0, 2), 16) / 255 : 1;
    const o = h.length === 8 ? 2 : 0;
    return {
      rgb: [parseInt(h.slice(o, o + 2), 16) / 255, parseInt(h.slice(o + 2, o + 4), 16) / 255, parseInt(h.slice(o + 4, o + 6), 16) / 255],
      alpha: a,
    };
  }
  m = /^sc#(.*)$/i.exec(s);
  if (m) {
    const g = getallen(m[1]);
    if (g.length === 3) return { rgb: g.map(lineairNaarSrgb), alpha: 1 };
    if (g.length === 4) return { rgb: g.slice(1).map(lineairNaarSrgb), alpha: Math.max(0, Math.min(1, g[0])) };
    return null;
  }
  m = /^ContextColor\s+\S+\s+(.*)$/i.exec(s);
  if (m) {
    const g = getallen(m[1]);
    if (!g.length) return null;
    const alpha = Math.max(0, Math.min(1, g[0]));
    const k = g.slice(1).map((v) => Math.max(0, Math.min(1, v)));
    if (k.length === 3) return { rgb: k, alpha };
    if (k.length === 4) return { rgb: k.slice(0, 3).map((c) => (1 - c) * (1 - k[3])), alpha };
    if (k.length >= 1) return { rgb: [1 - k[0], 1 - k[0], 1 - k[0]], alpha };
  }
  return null;
}

// ── Bogen ────────────────────────────────────────────────────────────────────

/**
 * Een elliptische boog (eindpunt-notatie, zoals SVG en XPS) als kubische
 * segmenten. `rechtsom` is de XPS-SweepDirection Clockwise (in de y-omlaag-
 * ruimte van de pagina), gelijk aan de SVG-vlag sweep = 1.
 */
export function boogNaarKrommen(x0, y0, rx, ry, hoekGraden, groot, rechtsom, x, y) {
  if (x0 === x && y0 === y) return [];
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  if (!rx || !ry) return [{ type: 'L', p: [x, y] }];
  const phi = (hoekGraden * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (x0 - x) / 2;
  const dy = (y0 - y) / 2;
  const x1 = cos * dx + sin * dy;
  const y1 = -sin * dx + cos * dy;
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lambda > 1) {
    const s = Math.sqrt(lambda);
    rx *= s;
    ry *= s;
  }
  const rx2 = rx * rx;
  const ry2 = ry * ry;
  let teller = rx2 * ry2 - rx2 * y1 * y1 - ry2 * x1 * x1;
  if (teller < 0) teller = 0;
  let f = Math.sqrt(teller / (rx2 * y1 * y1 + ry2 * x1 * x1));
  if (!Number.isFinite(f)) f = 0;
  if (!!groot === !!rechtsom) f = -f;
  const cxp = (f * rx * y1) / ry;
  const cyp = (-f * ry * x1) / rx;
  const cx = cos * cxp - sin * cyp + (x0 + x) / 2;
  const cy = sin * cxp + cos * cyp + (y0 + y) / 2;
  const hoek = (ux, uy, vx, vy) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return a;
  };
  const t1 = hoek(1, 0, (x1 - cxp) / rx, (y1 - cyp) / ry);
  let dt = hoek((x1 - cxp) / rx, (y1 - cyp) / ry, (-x1 - cxp) / rx, (-y1 - cyp) / ry);
  if (!rechtsom && dt > 0) dt -= 2 * Math.PI;
  else if (rechtsom && dt < 0) dt += 2 * Math.PI;
  const stukken = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9));
  const stap = dt / stukken;
  const k = (4 / 3) * Math.tan(stap / 4);
  const punt = (t) => {
    const ex = rx * Math.cos(t);
    const ey = ry * Math.sin(t);
    return [cos * ex - sin * ey + cx, sin * ex + cos * ey + cy];
  };
  const afgeleide = (t) => {
    const ex = -rx * Math.sin(t);
    const ey = ry * Math.cos(t);
    return [cos * ex - sin * ey, sin * ex + cos * ey];
  };
  const uit = [];
  let t = t1;
  for (let i = 0; i < stukken; i++) {
    const ta = t;
    const tb = t + stap;
    const pa = punt(ta);
    const pb = i === stukken - 1 ? [x, y] : punt(tb);
    const da = afgeleide(ta);
    const db = afgeleide(tb);
    uit.push({
      type: 'C',
      c1: [pa[0] + k * da[0], pa[1] + k * da[1]],
      c2: [pb[0] - k * db[0], pb[1] - k * db[1]],
      p: pb,
    });
    t = tb;
  }
  return uit;
}

// ── Verkorte padtaal ─────────────────────────────────────────────────────────

const TOKEN = /([MmLlHhVvCcQqSsAaZzFf])|([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g;

function kwadratischNaarKubisch(p0, q, p) {
  return {
    type: 'C',
    c1: [p0[0] + (2 / 3) * (q[0] - p0[0]), p0[1] + (2 / 3) * (q[1] - p0[1])],
    c2: [p[0] + (2 / 3) * (q[0] - p[0]), p[1] + (2 / 3) * (q[1] - p[1])],
    p,
  };
}

/**
 * Leest de verkorte padtaal van XPS.
 * @returns {{evenOdd: boolean, figuren: Array}}
 */
export function leesPadData(tekst) {
  const tokens = [];
  TOKEN.lastIndex = 0;
  let m;
  const bron = String(tekst || '');
  while ((m = TOKEN.exec(bron))) tokens.push(m[1] ? m[1] : Number(m[2]));
  let i = 0;
  let evenOdd = true;
  const figuren = [];
  let fig = null;
  let huidig = [0, 0];
  let start = [0, 0];
  let laatsteC2 = null;
  let cmd = null;
  const getal = () => (typeof tokens[i] === 'number' ? tokens[i++] : NaN);
  const heeftGetal = () => typeof tokens[i] === 'number';
  const nieuweFiguur = (p) => {
    fig = { start: p.slice(), gesloten: false, gevuld: true, segmenten: [] };
    figuren.push(fig);
    start = p.slice();
  };
  const zorgFiguur = () => { if (!fig) nieuweFiguur(huidig); };

  while (i < tokens.length) {
    if (typeof tokens[i] === 'string') {
      cmd = tokens[i++];
      if (cmd === 'F' || cmd === 'f') {
        evenOdd = getal() !== 1;
        cmd = null;
        continue;
      }
      if (cmd === 'Z' || cmd === 'z') {
        if (fig) { fig.gesloten = true; fig = null; }
        huidig = start.slice();
        laatsteC2 = null;
        cmd = null;
        continue;
      }
    } else if (!cmd) {
      i++; // los getal zonder opdracht: overslaan
      continue;
    }
    const rel = cmd === cmd.toLowerCase();
    const bx = rel ? huidig[0] : 0;
    const by = rel ? huidig[1] : 0;
    switch (cmd.toUpperCase()) {
      case 'M': {
        const x = getal() + bx;
        const y = getal() + by;
        if (!Number.isFinite(x) || !Number.isFinite(y)) { i = tokens.length; break; }
        huidig = [x, y];
        nieuweFiguur(huidig);
        laatsteC2 = null;
        cmd = rel ? 'l' : 'L'; // volgende paren zijn lijnen
        break;
      }
      case 'L': {
        const x = getal() + bx;
        const y = getal() + by;
        if (!Number.isFinite(x) || !Number.isFinite(y)) { i = tokens.length; break; }
        zorgFiguur();
        huidig = [x, y];
        fig.segmenten.push({ type: 'L', p: huidig.slice(), getekend: true });
        laatsteC2 = null;
        break;
      }
      case 'H': {
        const x = getal() + bx;
        if (!Number.isFinite(x)) { i = tokens.length; break; }
        zorgFiguur();
        huidig = [x, huidig[1]];
        fig.segmenten.push({ type: 'L', p: huidig.slice(), getekend: true });
        laatsteC2 = null;
        break;
      }
      case 'V': {
        const y = getal() + by;
        if (!Number.isFinite(y)) { i = tokens.length; break; }
        zorgFiguur();
        huidig = [huidig[0], y];
        fig.segmenten.push({ type: 'L', p: huidig.slice(), getekend: true });
        laatsteC2 = null;
        break;
      }
      case 'C': {
        const g = [getal(), getal(), getal(), getal(), getal(), getal()];
        if (g.some((v) => !Number.isFinite(v))) { i = tokens.length; break; }
        zorgFiguur();
        const c1 = [g[0] + bx, g[1] + by];
        const c2 = [g[2] + bx, g[3] + by];
        const p = [g[4] + bx, g[5] + by];
        fig.segmenten.push({ type: 'C', c1, c2, p, getekend: true });
        huidig = p;
        laatsteC2 = c2;
        break;
      }
      case 'S': {
        const g = [getal(), getal(), getal(), getal()];
        if (g.some((v) => !Number.isFinite(v))) { i = tokens.length; break; }
        zorgFiguur();
        const c1 = laatsteC2 ? [2 * huidig[0] - laatsteC2[0], 2 * huidig[1] - laatsteC2[1]] : huidig.slice();
        const c2 = [g[0] + bx, g[1] + by];
        const p = [g[2] + bx, g[3] + by];
        fig.segmenten.push({ type: 'C', c1, c2, p, getekend: true });
        huidig = p;
        laatsteC2 = c2;
        break;
      }
      case 'Q': {
        const g = [getal(), getal(), getal(), getal()];
        if (g.some((v) => !Number.isFinite(v))) { i = tokens.length; break; }
        zorgFiguur();
        const q = [g[0] + bx, g[1] + by];
        const p = [g[2] + bx, g[3] + by];
        fig.segmenten.push({ ...kwadratischNaarKubisch(huidig, q, p), getekend: true });
        huidig = p;
        laatsteC2 = null;
        break;
      }
      case 'A': {
        const g = [getal(), getal(), getal(), getal(), getal(), getal(), getal()];
        if (g.some((v) => !Number.isFinite(v))) { i = tokens.length; break; }
        zorgFiguur();
        const p = [g[5] + bx, g[6] + by];
        for (const s of boogNaarKrommen(huidig[0], huidig[1], g[0], g[1], g[2], g[3] !== 0, g[4] !== 0, p[0], p[1])) {
          fig.segmenten.push({ ...s, getekend: true });
        }
        huidig = p;
        laatsteC2 = null;
        break;
      }
      default:
        i++;
    }
    if (!heeftGetal() && typeof tokens[i] !== 'string') break;
  }
  return { evenOdd, figuren };
}

// ── PathGeometry-elementen ───────────────────────────────────────────────────

function punten(tekst) {
  const g = getallen(tekst);
  const uit = [];
  for (let i = 0; i + 1 < g.length; i += 2) uit.push([g[i], g[i + 1]]);
  return uit;
}

function waar(v, standaard) {
  if (v == null) return standaard;
  return String(v).trim().toLowerCase() === 'true';
}

/**
 * Een PathGeometry-element als geometrie. `transformVan(el)` levert de matrix
 * van PathGeometry.Transform (of null), zodat dit bestand de bronnen niet hoeft
 * te kennen.
 */
export function leesPathGeometry(el, transformVan = () => null) {
  const evenOdd = (el.attrs.FillRule || 'EvenOdd') !== 'NonZero';
  const figuren = [];
  if (el.attrs.Figures) for (const f of leesPadData(el.attrs.Figures).figuren) figuren.push(f);
  for (const pf of kinderenMet(el, 'PathFigure')) {
    const sp = getallen(pf.attrs.StartPoint);
    if (sp.length < 2) continue;
    let huidig = [sp[0], sp[1]];
    const fig = {
      start: huidig.slice(),
      gesloten: waar(pf.attrs.IsClosed, false),
      gevuld: waar(pf.attrs.IsFilled, true),
      segmenten: [],
    };
    for (const seg of pf.kinderen) {
      const getekend = waar(seg.attrs.IsStroked, true);
      if (seg.naam === 'PolyLineSegment') {
        for (const p of punten(seg.attrs.Points)) {
          fig.segmenten.push({ type: 'L', p, getekend });
          huidig = p;
        }
      } else if (seg.naam === 'PolyBezierSegment') {
        const p = punten(seg.attrs.Points);
        for (let i = 0; i + 2 < p.length; i += 3) {
          fig.segmenten.push({ type: 'C', c1: p[i], c2: p[i + 1], p: p[i + 2], getekend });
          huidig = p[i + 2];
        }
      } else if (seg.naam === 'PolyQuadraticBezierSegment') {
        const p = punten(seg.attrs.Points);
        for (let i = 0; i + 1 < p.length; i += 2) {
          fig.segmenten.push({ ...kwadratischNaarKubisch(huidig, p[i], p[i + 1]), getekend });
          huidig = p[i + 1];
        }
      } else if (seg.naam === 'ArcSegment') {
        const p = getallen(seg.attrs.Point);
        const r = getallen(seg.attrs.Size);
        if (p.length < 2 || r.length < 2) continue;
        const bogen = boogNaarKrommen(
          huidig[0], huidig[1], r[0], r[1], Number(seg.attrs.RotationAngle) || 0,
          waar(seg.attrs.IsLargeArc, false), seg.attrs.SweepDirection === 'Clockwise', p[0], p[1],
        );
        for (const s of bogen) fig.segmenten.push({ ...s, getekend });
        huidig = [p[0], p[1]];
      }
    }
    figuren.push(fig);
  }
  const m = transformVan(el);
  return { evenOdd, figuren: m && !isEenheid(m) ? transformeerFiguren(figuren, m) : figuren };
}

export function transformeerFiguren(figuren, m) {
  const t = (p) => pasToe(m, p[0], p[1]);
  return figuren.map((f) => ({
    ...f,
    start: t(f.start),
    segmenten: f.segmenten.map((s) => (s.type === 'C' ? { ...s, c1: t(s.c1), c2: t(s.c2), p: t(s.p) } : { ...s, p: t(s.p) })),
  }));
}

/** Omhullende rechthoek [x0, y0, x1, y1] (met controlepunten), of null. */
export function omhullende(figuren) {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  const neem = (p) => {
    if (p[0] < x0) x0 = p[0];
    if (p[1] < y0) y0 = p[1];
    if (p[0] > x1) x1 = p[0];
    if (p[1] > y1) y1 = p[1];
  };
  for (const f of figuren) {
    neem(f.start);
    for (const s of f.segmenten) {
      if (s.type === 'C') { neem(s.c1); neem(s.c2); }
      neem(s.p);
    }
  }
  return Number.isFinite(x0) ? [x0, y0, x1, y1] : null;
}

// ── PDF-padoperatoren ────────────────────────────────────────────────────────

/**
 * Een getal compact voor een inhoudsstroom, zonder exponentnotatie (die kent
 * PDF niet). Kleine getallen houden genoeg significante cijfers: bladen die in
 * grote eenheden tekenen schalen met factoren rond 1e-6, en afronden op drie
 * decimalen maakte die factor 0, waardoor het hele blad wegviel.
 */
export function g(v) {
  if (!Number.isFinite(v) || v === 0) return '0';
  const a = Math.abs(v);
  const decimalen = a >= 1 ? 3 : Math.min(12, Math.max(3, Math.ceil(-Math.log10(a)) + 6));
  let s = v.toFixed(decimalen);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  return s === '-0' || s === '0' ? '0' : s;
}

/**
 * De padoperatoren (m, l, c, h) voor de figuren.
 * @param {Array} figuren
 * @param {{alleenGevuld?: boolean, voorLijn?: boolean}} opties
 *   alleenGevuld: figuren met IsFilled=false overslaan (voor vullen);
 *   voorLijn: niet-getekende segmenten worden een sprong (voor omlijnen).
 */
export function padOperatoren(figuren, { alleenGevuld = false, voorLijn = false } = {}) {
  const uit = [];
  for (const f of figuren) {
    if (alleenGevuld && !f.gevuld) continue;
    uit.push(`${g(f.start[0])} ${g(f.start[1])} m`);
    let alleGetekend = true;
    for (const s of f.segmenten) {
      if (voorLijn && s.getekend === false) {
        alleGetekend = false;
        uit.push(`${g(s.p[0])} ${g(s.p[1])} m`);
      } else if (s.type === 'C') {
        uit.push(`${g(s.c1[0])} ${g(s.c1[1])} ${g(s.c2[0])} ${g(s.c2[1])} ${g(s.p[0])} ${g(s.p[1])} c`);
      } else {
        uit.push(`${g(s.p[0])} ${g(s.p[1])} l`);
      }
    }
    // Vullen sluit altijd; omlijnen alleen een gesloten figuur.
    if ((!voorLijn || f.gesloten) && alleGetekend) uit.push('h');
    else if (voorLijn && f.gesloten) uit.push(`${g(f.start[0])} ${g(f.start[1])} l`);
  }
  return uit;
}
