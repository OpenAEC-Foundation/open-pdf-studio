// Formulas of the item list (issues 1401/1589): an own tokenizer, parser and
// evaluator. Never eval or Function: a formula comes out of a PDF file and is
// untrusted. Limits on length, nesting depth, number of terms and evaluation
// steps; every failure has its own code, so the cell can say what is wrong.
//
// Stored form: '.' as decimal sign and ',' between function arguments. The
// input form follows the language (naarOpslag/naarInvoer).
//
// Pure: no DOM, no app imports.

export const MAX_FORMULA_LENGTH = 500;
export const MAX_DEPTH = 24;
export const MAX_NODES = 200;
export const MAX_STEPS = 1000;

/** Functions with their minimum and maximum number of arguments. */
const FUNCTIONS = new Map([
  ['round', [1, 2]], ['ceil', [1, 1]], ['floor', [1, 1]],
  ['min', [1, 20]], ['max', [1, 20]], ['abs', [1, 1]], ['if', [3, 3]],
]);
export const FUNCTION_NAMES = Object.freeze([...FUNCTIONS.keys()]);

class Fout extends Error {
  constructor(code, detail = '') { super(detail ? `${code}: ${detail}` : code); this.code = code; this.detail = detail; }
}
const fout = (code, detail) => { throw new Fout(code, detail); };

function tokenize(text) {
  const tokens = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue; }
    const rest = text.slice(i);
    let m = /^(\d+(\.\d*)?|\.\d+)/.exec(rest);
    if (m) { tokens.push({ t: 'num', v: Number(m[0]) }); i += m[0].length; continue; }
    m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest);
    if (m) { tokens.push({ t: 'name', v: m[0].toLowerCase() }); i += m[0].length; continue; }
    m = /^(<=|>=|==|!=|<>|[-+*/(),<>=])/.exec(rest);
    if (m) { tokens.push({ t: 'op', v: m[0] }); i += m[0].length; continue; }
    fout('syntax', c);
  }
  return tokens;
}

function parse(tokens) {
  let pos = 0;
  let nodes = 0;
  let depth = 0;
  const node = (n) => { if (++nodes > MAX_NODES) fout('too-many-terms'); return n; };
  const peek = () => tokens[pos];
  const isOp = (...ops) => peek()?.t === 'op' && ops.includes(peek().v);
  const take = () => tokens[pos++];
  const expect = (v) => { if (!isOp(v)) fout('syntax', `expected ${v}`); take(); };
  const deeper = (fn) => {
    if (++depth > MAX_DEPTH) fout('too-deep');
    try { return fn(); } finally { depth--; }
  };

  const comparison = () => deeper(() => {
    let a = sum();
    if (isOp('<', '>', '<=', '>=', '=', '==', '!=', '<>')) {
      const op = take().v;
      a = node({ k: 'cmp', op, a, b: sum() });
    }
    return a;
  });
  const sum = () => {
    let a = product();
    while (isOp('+', '-')) { const op = take().v; a = node({ k: 'bin', op, a, b: product() }); }
    return a;
  };
  const product = () => {
    let a = unary();
    while (isOp('*', '/')) { const op = take().v; a = node({ k: 'bin', op, a, b: unary() }); }
    return a;
  };
  const unary = () => deeper(() => {
    if (isOp('-')) { take(); return node({ k: 'neg', a: unary() }); }
    if (isOp('+')) { take(); return unary(); }
    return atom();
  });
  const atom = () => {
    const tk = take();
    if (!tk) fout('syntax', 'unexpected end');
    if (tk.t === 'num') {
      if (!Number.isFinite(tk.v)) fout('not-a-number');
      return node({ k: 'num', v: tk.v });
    }
    if (tk.t === 'name') {
      if (isOp('(')) {
        const spec = FUNCTIONS.get(tk.v);
        if (!spec) fout('unknown-function', tk.v);
        take();
        const args = [];
        if (!isOp(')')) {
          args.push(comparison());
          while (isOp(',')) { take(); args.push(comparison()); }
        }
        expect(')');
        if (args.length < spec[0] || args.length > spec[1]) fout('bad-arguments', tk.v);
        return node({ k: 'call', fn: tk.v, args });
      }
      return node({ k: 'name', v: tk.v });
    }
    if (tk.v === '(') {
      const inner = comparison();
      expect(')');
      return inner;
    }
    return fout('syntax', tk.v);
  };

  const ast = comparison();
  if (pos < tokens.length) fout('syntax', String(tokens[pos].v));
  return ast;
}

/**
 * @param {string} text  stored form
 * @returns {{ok: true, ast: object} | {ok: false, error: {code: string, detail: string}}}
 */
export function compile(text) {
  try {
    if (typeof text !== 'string' || !text.trim()) fout('empty');
    if (text.length > MAX_FORMULA_LENGTH) fout('too-long');
    return { ok: true, ast: parse(tokenize(text)) };
  } catch (e) {
    if (e instanceof Fout) return { ok: false, error: { code: e.code, detail: e.detail } };
    throw e;
  }
}

/** The variable names a compiled formula reads. */
export function namesOf(ast, out = new Set()) {
  if (!ast) return out;
  if (ast.k === 'name') out.add(ast.v);
  namesOf(ast.a, out);
  namesOf(ast.b, out);
  for (const a of ast.args || []) namesOf(a, out);
  return out;
}

// 4.2 / 0.6 is 7.000000000000001; rounding steps look at the value a person
// means, so ceil() of it stays 7.
const snap = (x) => (Number.isFinite(x) ? Number(x.toPrecision(12)) : x);

/** Round half away from zero on the value as written in decimals. */
export function roundHalfUp(value, digits = 0) {
  if (!Number.isFinite(value)) return NaN;
  const f = 10 ** digits;
  const scaled = Number((Math.abs(value) * f).toPrecision(15));
  const r = Math.round(scaled) / f;
  return value < 0 && r !== 0 ? -r : r;
}

/**
 * @param {object} ast  from compile()
 * @param {Record<string, number|null|undefined>} vars  a name that is present
 *   with a null value is known but missing for this measurement
 * @returns {{ok: true, value: number} | {ok: false, error: {code: string, detail: string}}}
 */
export function evaluate(ast, vars = {}) {
  let steps = 0;
  const run = (n) => {
    if (++steps > MAX_STEPS) fout('too-many-terms');
    switch (n.k) {
      case 'num': return n.v;
      case 'neg': return -run(n.a);
      case 'name': {
        if (!Object.prototype.hasOwnProperty.call(vars, n.v)) fout('unknown-name', n.v);
        const v = vars[n.v];
        if (typeof v !== 'number' || !Number.isFinite(v)) fout('missing-value', n.v);
        return v;
      }
      case 'bin': {
        const a = run(n.a), b = run(n.b);
        if (n.op === '+') return a + b;
        if (n.op === '-') return a - b;
        if (n.op === '*') return a * b;
        if (b === 0) fout('division-by-zero');
        return a / b;
      }
      case 'cmp': {
        const a = snap(run(n.a)), b = snap(run(n.b));
        const r = n.op === '<' ? a < b : n.op === '>' ? a > b : n.op === '<=' ? a <= b
          : n.op === '>=' ? a >= b : (n.op === '=' || n.op === '==') ? a === b : a !== b;
        return r ? 1 : 0;
      }
      case 'call': {
        if (n.fn === 'if') return run(n.args[0]) !== 0 ? run(n.args[1]) : run(n.args[2]);
        const x = n.args.map(run);
        if (n.fn === 'ceil') return Math.ceil(snap(x[0]));
        if (n.fn === 'floor') return Math.floor(snap(x[0]));
        if (n.fn === 'abs') return Math.abs(x[0]);
        if (n.fn === 'min') return Math.min(...x);
        if (n.fn === 'max') return Math.max(...x);
        const d = x.length > 1 ? Math.trunc(x[1]) : 0;
        if (d < 0 || d > 8) fout('bad-arguments', 'round');
        return roundHalfUp(x[0], d);
      }
      default: return fout('syntax');
    }
  };
  try {
    const value = run(ast);
    if (!Number.isFinite(value)) fout('not-a-number');
    return { ok: true, value };
  } catch (e) {
    if (e instanceof Fout) return { ok: false, error: { code: e.code, detail: e.detail } };
    throw e;
  }
}

/** compile + evaluate. */
export function calculate(text, vars) {
  const c = compile(text);
  return c.ok ? evaluate(c.ast, vars) : c;
}

/**
 * A typed formula in the stored form. With a decimal comma, a comma between
 * two digits is the decimal sign and ';' separates arguments.
 * @param {string} text
 * @param {',' | '.'} decimal  the decimal sign of the language
 */
export function naarOpslag(text, decimal = '.') {
  let s = String(text ?? '').trim();
  if (decimal === ',') s = s.replace(/(\d),(?=\d)/g, '$1.');
  return s.replace(/;/g, ',');
}

/** A stored formula as the user of this language types it. */
export function naarInvoer(text, decimal = '.') {
  const s = String(text ?? '');
  if (decimal !== ',') return s;
  return s.replace(/\s*,\s*/g, '; ').replace(/(\d)\.(?=\d)/g, '$1,');
}
