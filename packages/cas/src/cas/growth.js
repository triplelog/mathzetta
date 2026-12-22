// How fast a part grows near the point of a limit: an exponential outgrows every power, a power every logarithm.
//
// With X = |x| at ±∞ and X = 1/|x − a| at a (so X → ∞ either way), a part is held as
//   k · e^(Σ c·X^p·(ln X)^l) · X^p · (ln X)^l · (ln ln X)^m
// with k a constant that is not 0. A product adds these up; in a sum the fastest-growing terms decide, unless they
// cancel (then the first term of the series that is left, series.js). Anything else is null: not known here.

import { op, sym, isOp, exactNum } from '../expr.js';
import { N, Q, isN, canon, display, normal, freeSymbols, termsOf, factorsOf, mul } from './form.js';
import { expand } from './poly.js';
import { seriesAt } from './series.js';
import { signOf } from './approx.js';
import { substitute } from './solve.js';
import { build } from './kernels.js';

class NotKnown extends Error {}
const no = () => { throw new NotKnown(); };
const ONE = exactNum('1');
const sign = (node) => { try { return signOf(node); } catch { return NaN; } };
const plus = (a, b) => normal(op('+', [a, b]));
const by = (a, b) => normal(op('*', [a, b]));
const NAMES = ['p', 'l', 'm'];

const size = (parts, lead) => ({ k: ONE, e: [], p: Q.ZERO, l: Q.ZERO, m: Q.ZERO, ...parts, lead });

/** Σ c·X^p·(ln X)^l with like terms collected, the fastest first. */
function exponents(list) {
  const out = [];
  for (const t of list) {
    const same = out.find((u) => u.p.equals(t.p) && u.l.equals(t.l));
    if (same) same.c = plus(same.c, t.c);
    else out.push({ ...t });
  }
  return out.filter((t) => sign(t.c) !== 0).sort((a, b) => b.p.compare(a.p) || b.l.compare(a.l));
}

/** g^r for a number r. */
function toPower(g, r) {
  if (r.isZero) return size({}, ONE);
  if (!r.isInteger && !(sign(g.k) > 0)) {   // an odd root of a negative number is real
    if (r.d % 2n === 0n || !(sign(g.k) < 0)) no();
    const minus = size({ k: exactNum('-1') }, exactNum('-1'));
    const h = toPower(times(g, minus), r);
    return r.n % 2n ? times(h, minus) : h;
  }
  const R = display(N(r));
  return size({
    k: normal(op('^', [g.k, R])), e: g.e.map((t) => ({ ...t, c: by(t.c, R) })), p: g.p.mul(r), l: g.l.mul(r), m: g.m.mul(r),
  }, normal(op('^', [g.lead, R])));
}
const times = (g, h) => size({
  k: by(g.k, h.k), e: exponents([...g.e, ...h.e]), p: g.p.add(h.p), l: g.l.add(h.l), m: g.m.add(h.m),
}, by(g.lead, h.lead));

/** 1 when it grows without bound, −1 when it goes to 0, 0 when it settles on k. */
export function order(g) {
  if (g.e.length) return sign(g.e[0].c) || no();
  for (const name of NAMES) if (!g[name].isZero) return g[name].sign;
  return 0;
}
const compare = (g, h) => order(times(g, toPower(h, Q.MINUS_ONE)));

/**
 * The size of f as v → a: a is { fin: node } or { inf: ±1 }, side ±1 (needed at a finite point). null when not known.
 * differentiate(node): f′, for a first term whose coefficient is no fraction (cos(πx/2) at 1).
 */
export function growthOf(f, v, a, side, differentiate) {
  try { return new Growth(v, a, side, differentiate).of(f); } catch (error) {
    if (error instanceof NotKnown || error.name === 'CasError' || error.name === 'ExprError') return null;
    throw error;
  }
}

class Growth {
  constructor(v, a, side, differentiate) {
    const at = a.inf ? null : canon(a.fin);
    Object.assign(this, { v, a, differentiate, side: a.inf || side, point: a.inf ? a : isN(at) ? { fin: at.q } : null, known: new Map() });
  }

  of(f) {
    if (!this.known.has(f.s)) this.known.set(f.s, this.find(f));
    return this.known.get(f.s);
  }

  find(f) {
    const { v, a, side } = this;
    if (!freeSymbols(f).has(v)) return sign(f) === 0 ? no() : size({ k: f }, f);
    if (!isOp(f)) {
      if (a.inf) return size({ k: exactNum(String(a.inf)), p: Q.ONE }, f);
      return sign(a.fin) === 0 ? size({ k: exactNum(String(side)), p: Q.MINUS_ONE }, f) : size({ k: a.fin }, a.fin);
    }
    const [x, y] = f.args;
    switch (f.op) {
      case '+': case '-': return this.sum(f);
      case 'neg': return times(size({ k: exactNum('-1') }, exactNum('-1')), this.of(x));
      case '*': return times(this.of(x), this.of(y));
      case '/': return times(this.of(x), toPower(this.of(y), Q.MINUS_ONE));
      case 'sqrt': return toPower(this.of(x), Q.HALF);
      case 'root': { const n = canon(x); return isN(n) ? toPower(this.of(y), n.q.inv()) : no(); }
      case '^': return this.power(f, x, y);
      case 'ln': return this.log(f, this.of(x));
      case 'abs': { const g = this.of(x); const s = sign(g.k); return s ? { ...g, k: by(g.k, exactNum(String(s))), lead: by(g.lead, exactNum(String(s))) } : no(); }
      case '!': return this.factorial(f, x);
      default: return this.func(f, this.of(x));
    }
  }

  /** The first term of f's series: c·t^k. */
  series(f) {
    const s = this.point && seriesAt(f, this.v, this.point, this.side);
    if (!s) return this.slope(f);
    if (s.zero) no();
    // t = 1/|x| at ±∞, |x − a| at a: written with x again
    const { v, a, side } = this;
    const away = a.inf ? sym(v) : normal(op('-', [sym(v), a.fin]));
    const power = new Q(BigInt(a.inf ? -s.val : s.val), BigInt(s.q));
    if (side < 0 && s.q > 1) no();
    const c = s.val % 2 && side < 0 ? s.c[0].neg() : s.c[0];
    return size({ k: display(N(s.c[0])), p: new Q(BigInt(-s.val), BigInt(s.q)) }, normal(build('c x n ^ *', { c, x: away, n: power })));
  }

  /** f(a) = 0: the first derivative that is not 0 there gives the first term, f⁽ⁿ⁾(a)/n!·(x − a)ⁿ. */
  slope(f) {
    const { v, a, side, differentiate } = this;
    if (a.inf || !differentiate) no();
    let g = f;
    for (let n = 1, factorial = 1; n <= 4; n++, factorial *= n) {
      g = normal(differentiate(g));
      const c = normal(op('/', [substitute(g, v, a.fin), exactNum(String(factorial))]));
      const s = sign(c);
      if (Number.isNaN(s)) no();
      if (s) return size({ k: side < 0 && n % 2 ? normal(op('neg', [c])) : c, p: Q.of(-n) }, normal(build('c x a - n ^ *', { c, x: sym(v), a: a.fin, n })));
    }
    return no();
  }

  /** arctan u as ±π/2 − arctan(1/u) where u grows without bound: π/2 − arctan x is what 1/x is. */
  turned(f) {
    if (!isOp(f)) return f;
    if (f.op !== 'arctan') return op(f.op, f.args.map((m) => this.turned(m)));
    let g;
    try { g = this.of(f.args[0]); } catch { return f; }
    return order(g) > 0 && sign(g.k) ? build('s pi * 2 / 1 u / arctan -', { s: sign(g.k), pi: sym('pi'), u: f.args[0] }) : f;
  }

  sum(f) {
    const turned = f.s.includes('arctan') ? normal(this.turned(f)) : f;
    if (turned.s !== f.s) return this.of(turned);
    let best = [];
    let swings = false;
    try {
      for (const x of termsOf(canon(f))) {
        const t = this.bounded(display(x)) ? null : this.of(display(x));
        if (!t) { swings = true; continue; }
        const c = best.length ? compare(t, best[0]) : 1;
        if (c > 0) best = [t];
        else if (c === 0) best.push(t);
      }
    } catch (error) {
      if (!(error instanceof NotKnown)) throw error;
      return this.series(f);
    }
    if (swings && !(best.length && order(best[0]) > 0)) no();   // x − sin x grows like x
    const k = best.map((g) => g.k).reduce(plus);
    if (sign(k) === 0) return this.series(f);
    return { ...best[0], k, lead: best.map((g) => g.lead).reduce(plus) };
  }

  /** sin or cos of something that keeps growing, times a constant: no size of its own, and never large. */
  bounded(f) {
    if (!isOp(f)) return false;
    if (['*', '/', 'neg'].includes(f.op)) return f.args.some((m) => this.bounded(m)) && f.args.every((m) => !freeSymbols(m).has(this.v) || this.bounded(m));
    if (f.op !== 'sin' && f.op !== 'cos') return false;
    try { return order(this.of(f.args[0])) > 0; } catch { return false; }
  }

  /** e^(scale·E): the terms of E that grow must be known exactly; a constant one goes into k, one that dies out goes. */
  exponential(E, scale, lead) {
    const e = [];
    let k = ONE;
    const constant = (c) => { k = by(k, op('^', [sym('e'), by(c, scale)])); };
    const add = (part) => {
      const s = this.point && seriesAt(part, this.v, this.point, this.side);
      if (s?.zero) return;
      if (s && -s.val <= 12 * s.q) {
        const full = s.val < 0 ? seriesAt(part, this.v, this.point, this.side, 1 - s.val) ?? no() : s;
        full.c.forEach((q, i) => {
          const power = full.val + i;
          if (power < 0 && !q.isZero) e.push({ c: by(display(N(q)), scale), p: new Q(BigInt(-power), BigInt(full.q)), l: Q.ZERO });
          else if (power === 0) constant(display(N(q)));
        });
        return;
      }
      const g = this.of(part);
      const way = order(g);
      if (way < 0) return;
      if (way === 0) constant(g.k);
      else if (!g.e.length && g.m.isZero && this.exact(part)) e.push({ c: by(g.k, scale), p: g.p, l: g.l });
      else no();
    };
    const whole = this.point && seriesAt(E, this.v, this.point, this.side);
    if (whole) add(E);
    else for (const t of termsOf(expand(canon(E)))) add(display(t));
    return size({ k, e: exponents(e) }, lead);
  }

  /** Only constants, powers of v and powers of ln v. */
  exact(part) {
    const { v, a } = this;
    const powerOf = (n) => !freeSymbols(n).has(v) || n.s === v || (n.op === 'ln' && n.args[0].s === v)
      || (n.op === '^' && !freeSymbols(n.args[1]).has(v) && powerOf(n.args[0])) || (n.op === 'sqrt' && powerOf(n.args[0])) || (n.op === 'root' && powerOf(n.args[1]))
      || (['*', '/', 'neg'].includes(n.op) && n.args.every(powerOf));
    return (Boolean(a.inf) || sign(a.fin) === 0) && powerOf(part);
  }

  power(f, x, y) {
    const { v } = this;
    if (!freeSymbols(y).has(v)) {
      const r = canon(y);
      const g = this.of(x);
      if (isN(r)) return toPower(g, r.q);
      return order(g) === 0 ? size({ k: normal(op('^', [g.k, y])) }, normal(op('^', [g.lead, y]))) : no();
    }
    if (freeSymbols(x).has(v)) return this.exponential(normal(op('*', [y, op('ln', [x])])), ONE, f);
    return sign(x) > 0 ? this.exponential(y, normal(op('ln', [x])), f) : no();
  }

  log(f, g) {
    const { v, a } = this;
    if (g.e.length) {
      const { c, p, l } = g.e[0];
      return size({ k: c, p, l }, this.write(c, p, l));
    }
    if (!g.p.isZero) return size({ k: display(N(g.p)), l: Q.ONE }, this.write(display(N(g.p)), Q.ZERO, Q.ONE));
    if (!g.l.isZero) {
      const lnln = op('ln', [op('ln', [a.inf ? sym(v) : op('/', [ONE, sym(v)])])]);
      return size({ k: display(N(g.l)), m: Q.ONE }, by(display(N(g.l)), lnln));
    }
    if (!g.m.isZero) no();
    const k = normal(op('ln', [g.k]));
    if (sign(k) !== 0) return size({ k }, k);
    try { return this.series(f); } catch (error) {
      if (!(error instanceof NotKnown)) throw error;
      return this.of(normal(op('-', [f.args[0], ONE])));   // ln(1 + u) ~ u as u → 0
    }
  }

  /** c·X^p·(ln X)^l with x in it. */
  write(c, p, l) {
    const { v, a, side } = this;
    if (!a.inf && sign(a.fin) !== 0) return normal(op('*', [c, op('*', [op('^', [build('x a -', { x: sym(v), a: a.fin }), display(N(p.neg()))]), op('^', [op('ln', [op('abs', [build('x a -', { x: sym(v), a: a.fin })])]), display(N(l))])])]));
    const X = side < 0 ? op('neg', [sym(v)]) : sym(v);
    const log = a.inf ? op('ln', [X]) : op('neg', [op('ln', [X])]);
    return normal(op('*', [c, op('*', [op('^', [X, display(N(a.inf ? p : p.neg()))]), op('^', [log, display(N(l))])])]));
  }

  /** (αx + c)! at ∞, by Stirling: ln n! = n·ln n − n + ln √(2πn), and what is left dies out. */
  factorial(f, x) {
    const s = this.a.inf > 0 && seriesAt(x, this.v, this.point, 1, 2);
    if (!s || s.zero || s.q !== 1 || s.val !== -1 || s.c[0].sign < 0 || s.c.slice(2).some((q) => !q.isZero)) no();
    const [rate, c] = [display(N(s.c[0])), display(N(s.c[1]))];
    return size({
      k: normal(build('r c ^ 2 pi * r * sqrt *', { r: rate, c, pi: sym('pi') })),
      e: exponents([{ c: rate, p: Q.ONE, l: Q.ONE }, { c: normal(build('r r ln * r -', { r: rate })), p: Q.ONE, l: Q.ZERO }]),
      p: s.c[1].add(Q.HALF),
    }, f);
  }

  func(f, g) {
    const way = order(g);
    const name = f.op;
    if (way < 0) {   // sin u ~ u as u → 0, and the like
      if (['sin', 'tan', 'arcsin', 'arctan', 'sinh', 'tanh'].includes(name)) return g;
      if (['csc', 'cot'].includes(name)) return toPower(g, Q.MINUS_ONE);
      if (['cos', 'sec', 'cosh'].includes(name)) return size({}, ONE);
      no();
    }
    if (way === 0) {
      const k = normal(op(name, [g.k]));
      const s = sign(k);
      return Number.isNaN(s) ? no() : s === 0 ? this.series(f) : size({ k }, k);
    }
    const s = sign(g.k);
    if (!s) no();
    if (name === 'arctan') { const k = normal(build('s pi * 2 /', { s, pi: sym('pi') })); return size({ k }, k); }
    if (name === 'tanh') return size({ k: exactNum(String(s)) }, exactNum(String(s)));
    if (name === 'sinh' || name === 'cosh') {
      const E = s > 0 ? f.args[0] : normal(op('neg', [f.args[0]]));
      const half = display(N(name === 'sinh' && s < 0 ? Q.HALF.neg() : Q.HALF));
      const lead = normal(op('^', [sym('e'), E]));
      return times(size({ k: half }, half), this.exponential(E, ONE, lead));
    }
    return no();
  }
}

/**
 * What a product or quotient sets against each other: the parts that grow on top, those that grow below, and which
 * kind decides. null when only one side grows.
 */
export function contest(lead, v, a, side) {
  const G = new Growth(v, a, side);
  const groups = { top: [], below: [] };
  try {
    for (const factor of factorsOf(canon(lead))) {
      const g = G.of(display(factor));
      const way = order(g);
      if (way > 0) groups.top.push(factor);
      if (way < 0) groups.below.push(factor);
    }
    if (!groups.top.length || !groups.below.length) return null;
    const top = display(mul(groups.top));
    const below = normal(op('/', [ONE, display(mul(groups.below))]));
    const [t, b] = [G.of(top), G.of(below)];
    const way = compare(t, b);
    if (!way) return null;
    const [fast, slow] = way > 0 ? [t, b] : [b, t];
    const kind = fast.e.some((u) => !u.l.isZero) && !slow.e.some((u) => !u.l.isZero) ? 'factorial'
      : fast.e.length && !slow.e.length ? 'exponential' : fast.e.length ? 'rate' : !fast.p.isZero && slow.p.isZero ? 'logarithm' : 'power';
    return { fast: way > 0 ? top : below, slow: way > 0 ? below : top, kind };
  } catch (error) {
    if (error instanceof NotKnown || error.name === 'CasError') return null;
    throw error;
  }
}
