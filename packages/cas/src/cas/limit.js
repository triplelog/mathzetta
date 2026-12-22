// Limits, exactly, with the steps a calculus course shows.
//
//   1. continuous at the point: put it in
//   2. otherwise the limit of each part, with ±∞ tracked (a sum, a product, a quotient, a power, a function);
//      where that meets an indeterminate form:
//        0/0       cancel a common factor (a fraction of polynomials), else L'Hôpital's rule
//        ∞/∞       a fraction of polynomials at ±∞: the leading terms; else L'Hôpital's rule
//        0·∞       written as a quotient, a/(1/b)
//        ∞ − ∞     written as one fraction
//        1^∞, 0^0, ∞^0   e^(g·ln f): the limit of the exponent
//      c/0 is ±∞ by the sign on each side, and a two-sided limit whose sides differ does not exist
//      sin and cos of something that has no limit stay bounded: times 0, or over ∞, that is 0 (squeeze)
//      ∞/∞ at ±∞ with roots or a bounded part: divide top and bottom by the power of x the bottom grows like
//      where L'Hôpital's rule would go on and on (e^x/x^20, x^100/e^x, 1/sin² x − 1/x²): the terms that decide,
//        the fastest-growing ones (growth.js) or the first of a Taylor series (series.js)
//   3. the answer is held to numbers near the point: if they disagree, no answer is given rather than a wrong one.

import { op, sym, isOp, isNum, exactNum } from '../expr.js';
import { N, Q, isN, canon, display, normal, freeSymbols, termsOf, factorsOf, splitCoef, mul, add, pow, CasError, settings, POLES } from './form.js';
import { together, coefficients, rationalCoefficients } from './poly.js';
import { toSinCos } from './trig.js';
import { lift } from './kernels.js';
import { growthOf, order, contest } from './growth.js';
import { quotientLimit } from './quotients.js';
import { substitute } from './solve.js';
import { approximate, signOf } from './approx.js';
import { plainDecimal } from './rational.js';

const MAX_DEPTH = 12;
/** L'Hôpital's rule at most this many times in a row where the deciding terms are known, else MAX_ROUNDS. */
const FEW_ROUNDS = 4;
const MAX_ROUNDS = 6;
/** Parts looked at for one limit: a sum of many indeterminate parts stops here. */
const MAX_WORK = 600;

/** No limit: the sides differ, or it oscillates. */
export class NoLimit extends Error {}

/** A limit value: { fin: node } a number, { inf: 1 | -1 }, or { pole: reason }, ∞ on one side and -∞ on the other. */
const fin = (node) => ({ fin: node });
/** Bounded, with no limit of its own: sin and cos of something that keeps growing or swinging. */
const BOUNDED = { bnd: true };
const inf = (sign) => ({ inf: sign });
const INF = sym('∞');

/** The value of a constant node as a double (NaN when it has none). */
function value(node) {
  try {
    const r = approximate(node, { digits: 15 });
    return Math.abs(r.im ?? 0) > 1e-12 ? NaN : r.re ?? r.number;
  } catch {
    return NaN;
  }
}

/** The sign of a constant node: 1, -1, 0; NaN when it has no real value. (The double of e^(-1000) is 0; this is 1.) */
function sign(node) {
  try { return signOf(node); } catch { return NaN; }
}
const isZero = (l) => Boolean(l.fin) && sign(l.fin) === 0;

/** Does a constant node have a value: a real number, or in complex mode any complex one? */
function hasValue(node) {
  if (!settings.complex) return Number.isFinite(value(node));
  try {
    const r = approximate(node, { digits: 15 });
    return Number.isFinite(r.re ?? r.number) && Number.isFinite(r.im ?? 0);
  } catch {
    return false;
  }
}

/** Is f not real at t (a root of a negative number, ln of one, arcsin past ±1)? Too large to work out is not that. */
function notReal(f, v, t) {
  if (!Number.isFinite(t)) return false;
  try {
    const r = approximate(substitute(f, v, exactNum(plainDecimal(t))), { digits: 15 });
    return Math.abs(r.im ?? 0) > 1e-12;
  } catch (error) {
    return /not real/.test(error.message);
  }
}

/** f at a number t near the point (a double), or NaN. */
function at(f, v, t) {
  if (!Number.isFinite(t)) return NaN;
  return value(substitute(f, v, exactNum(plainDecimal(t))));
}

/** Where f settles as v nears the point from one side (a double), or NaN when it doesn't. */
function settles(f, v, a, side) {
  const ys = approach(a, side, f).map((t) => at(f, v, t)).filter(Number.isFinite);
  if (ys.length < 3) return NaN;
  const [p, q, r] = ys.slice(-3);
  const scale = Math.max(1, Math.abs(r));
  return Math.abs(r - q) < 1e-4 * scale && Math.abs(q - p) < 1e-2 * scale ? r : NaN;
}

/** Numbers approaching the point from one side: side +1 from above, -1 from below; a = ±∞ goes out. */
function approach(a, side, f) {
  if (a.inf && walkNodes(f).some((m) => isOp(m) && m.op === '!')) return [10, 20, 40, 80, 160].map((t) => t * a.inf);   // 1000! is long enough
  if (a.inf) return [1e2, 1e3, 1e4, 1e5, 1e6].map((t) => t * a.inf);
  const c = value(a.fin);
  return [1e-3, 1e-4, 1e-5, 1e-6, 1e-7].map((h) => c + side * h * Math.max(1, Math.abs(c)));
}

/** '∞' or '-∞' where the numbers near the point grow and keep their sign, else ''. */
function grows(f, v, a, side) {
  const ys = approach(a, side, f).map((t) => at(f, v, t));
  const last = ys.findLastIndex((y) => !Number.isNaN(y));
  if (Math.abs(ys[last]) === Infinity) ys.length = last + 1;   // e^1000 is past the largest double (∞ here), e^(10^7) not worked out
  if (!ys.length || ys.some((y, i) => Number.isNaN(y) || (i && Math.sign(y) !== Math.sign(ys[0])) || (i && Number.isFinite(y) && Math.abs(y) <= Math.abs(ys[i - 1])))) return '';
  return ys[0] > 0 ? '∞' : '-∞';
}

/** The sign f keeps as it nears the point from that side: +1, -1, or 0 when it can't be told. */
function signNear(f, v, a, side) {
  const ys = approach(a, side, f).map((t) => at(f, v, t)).filter(Number.isFinite);
  if (!ys.length) return 0;
  const s = Math.sign(ys[ys.length - 1]);
  return ys.slice(-3).every((y) => Math.sign(y) === s) ? s : 0;
}

/**
 * lim f as v → a. a: { fin: node } or { inf: ±1 }; side: 0 both, +1 from above, -1 from below.
 * @returns {{ value: { fin } | { inf }, steps }}
 * @throws {NoLimit} when there is none; CasError when it can't be found
 */
export function findLimit(cas, f, v, a, side = 0) {
  const steps = [];
  // two sides that settle on different numbers (|x|/x at 0): no limit, whatever the parts say
  if (!side && !a.inf) {
    const [left, right] = [settles(f, v, a, -1), settles(f, v, a, 1)];
    if (Number.isFinite(left) && Number.isFinite(right) && Math.abs(left - right) > 1e-3 * Math.max(1, Math.abs(left), Math.abs(right))) {
      throw new NoLimit(`from the left it goes to ${+left.toPrecision(6)}, from the right to ${+right.toPrecision(6)}`);
    }
  }
  // a side where f has no real values (√x and ln x left of 0): no limit from there, nor a two-sided one
  if (!a.inf && !settings.complex) {
    for (const s of side ? [side] : [-1, 1]) {
      if (approach(a, s, f).every((t) => notReal(f, v, t))) {
        throw new NoLimit(`it has no real values ${s < 0 ? 'to the left' : 'to the right'} of ${+value(a.fin).toPrecision(6)}`);
      }
    }
  }
  const L = new Limits(cas, v, a, side, steps);
  L.given = f;
  const plain = normal(withoutAbs(L, f));
  const start = isOp(f) && f.op === '/' ? asQuotient(plain, v) : plain;
  const opened = steps.length;
  let result;
  const oneValue = (l) => {
    if (l.bnd) throw new NoLimit('it keeps swinging between bounds');
    if (l.pole) throw new NoLimit(l.pole);
    return l;
  };
  try {
    result = oneValue(L.of(start, 0));
  } catch (error) {
    // "no limit" must agree with the numbers too: sides that settle on one value say otherwise
    if (error instanceof NoLimit) {
      const sides = a.inf ? [a.inf] : side ? [side] : [-1, 1];
      const ends = sides.map((s) => settles(f, v, a, s));
      if (!ends.every(Number.isFinite) || ends.some((e) => Math.abs(e - ends[0]) >= 1e-6 * Math.max(1, Math.abs(e)))) {
        // said of the whole of it: the part found first (1/x in e^(1/x)) may go elsewhere
        const goes = sides.length === 2 && /^from the left/.test(error.message) ? sides.map((s, i) => (Number.isFinite(ends[i]) ? String(+ends[i].toPrecision(6)) : grows(f, v, a, s))) : [];
        throw goes.length && goes.every(Boolean) ? new NoLimit(`from the left it goes to ${goes[0]}, from the right to ${goes[1]}`) : error;
      }
      error = new CasError(`numbers near the point settle on ${+ends[0].toPrecision(6)}: not answered`);
    } else if (!(error instanceof CasError)) throw error;
    // the parts got nowhere: what the whole of it behaves like
    steps.length = opened;
    result = oneValue(L.decide(start, error, error));
  }
  verify(f, v, a, side, result);
  return { value: result, steps };
}

/**
 * From one side (or out at ±∞) what is inside an absolute value keeps one sign, so the bars come off: left of 0,
 * |x| is −x. Otherwise |x|/x from the left is 0/0, and L'Hôpital's rule only gives it back.
 */
function withoutAbs(L, f) {
  const { v, a, side } = L;
  const from = a.inf ? a.inf : side;
  if (!from) return f;
  let out = f;
  const open = (n) => {
    if (!isOp(n)) return n;
    const args = n.args.map(open);
    const m = args.some((arg, i) => arg !== n.args[i]) ? op(n.op, args) : n;
    if (m.op !== 'abs' || !freeSymbols(m.args[0]).has(v)) return m;
    const sign = signNear(m.args[0], v, a, from);
    if (!sign) return m;
    const to = sign > 0 ? m.args[0] : normal(op('neg', [m.args[0]]));
    const next = normal(replacePart(out, m, to));
    L.step('limit.abs', 'Absolute value', out, next, { inside: m.args[0], abs: m, to, sign: sign > 0 ? 'positive' : 'negative', where: a.inf ? 'that far out' : 'on this side' });
    out = next;
    return to;
  };
  open(f);
  return out;
}

/** `root` with every part written like `part` replaced by `to`. */
function replacePart(root, part, to) {
  if (root.s === part.s) return to;
  if (!isOp(root)) return root;
  return op(root.op, root.args.map((arg) => replacePart(arg, part, to)));
}

class Limits {
  constructor(cas, v, a, side, steps) {
    Object.assign(this, { cas, v, a, side, steps });
    this.point = a.inf ? (a.inf > 0 ? INF : sym('-∞')) : a.fin;
    this.rounds = 0;
    this.work = 0;
  }

  step(id, name, from, to, values = {}, wording = id) {
    this.steps.push(this.cas.step(id, name, ['limit'], from, to, { v: sym(this.v), a: this.point, ...values }, wording));
  }

  /** The limit of f (a node in normal form). */
  of(f, depth) {
    if (depth > MAX_DEPTH || ++this.work > MAX_WORK) throw new CasError('this limit went too deep');
    const { v, a } = this;
    if (!freeSymbols(f).has(v)) return fin(f);
    if (f.type === 'sym') return a.inf ? inf(a.inf) : fin(a.fin);
    // continuous here: put the point in
    // a polynomial at ±∞: its leading term decides
    if (a.inf) {
      const p = rationalCoefficients(coefficients(canon(f), v));
      if (p && p.length > 1) {
        const n = p.length - 1;
        const sign = p[n].sign * (n % 2 && a.inf < 0 ? -1 : 1);
        if (depth === 0) this.step('limit.leading', 'The leading term', f, normal(op('*', [display(N(p[n])), op('^', [sym(v), exactNum(String(n))])])), { f, lead: normal(op('*', [display(N(p[n])), op('^', [sym(v), exactNum(String(n))])])) });
        return inf(sign);
      }
    }
    if (!a.inf && depth === 0) {
      // tested as written first: the normal form would cancel sin 0 / sin 0 to 1
      const raw = substitute(f, v, a.fin);
      let put = null;
      if (hasValue(raw) && !this.pole(raw) && !zeroBelow(raw)) try { put = normal(raw); } catch { /* 1/0, 0^0: not continuous here */ }
      if (put && hasValue(put)) {
        const done = this.cas.simplify(put, { steps: false }).result;
        this.step('limit.substitute', 'Put the point in', f, done, { f });
        return fin(done);
      }
    }
    if (!isOp(f)) return fin(f);
    switch (f.op) {
      case '+': case '-': return this.sum(f, depth);
      case 'neg': return negate(this.of(f.args[0], depth + 1));
      case '*': return this.product(f, depth);
      case '/': return this.quotient(f, f.args[0], f.args[1], depth);
      case '^': return this.power(f, depth);
      default: return this.func(f, depth);
    }
  }

  /** The sign of a limit's (nonzero) value; a CasError when it has no known sign (a·x as x → ∞, a a letter). */
  signOf(node) {
    const s = sign(node);
    if (!s) throw new CasError(`the sign of ${this.cas.format(node)} is not known`);
    return s;
  }

  /** Does a tan, sec, csc or cot in n (with the point put in) sit where its cos or sin is exactly 0? */
  pole(n) {
    return walkNodes(n).some((m) => isOp(m) && POLES[m.op] && this.isExactZero(op(POLES[m.op], [m.args[0]])));
  }

  isExactZero(n) {
    try { const z = this.cas.simplify(normal(n), { steps: false }).result; return isNum(z) && Number(z.value) === 0; } catch { return false; }
  }

  /** f as one fraction, with the tan, sec, csc and cot that have a pole here written with sin and cos. */
  oneFraction(f, depth) {
    const poles = openParts(f).filter((m) => POLES[m.op] && !this.a.inf && this.isExactZero(op(POLES[m.op], [substitute(m.args[0], this.v, this.a.fin)])));
    const plain = poles.length ? poles.reduce((n, m) => replacePart(n, m, toSinCos(m)), f) : f;
    const parts = together(canon(plain));
    const one = normal(op('/', [display(parts.num), display(parts.den)]));
    if (one.s === f.s) return null;
    if (poles.length) this.step('limit.sin-cos', 'In sines and cosines', f, one, { f });
    else this.step('limit.combine', isOp(f) && f.op === '*' ? 'One fraction' : '∞ − ∞: one fraction', f, one, { f });
    return this.of(one, depth + 1);
  }

  sum(f, depth) {
    const [x, y] = f.args;
    const before = this.steps.length;
    let lx;
    let ly0;
    try {
      lx = this.of(x, depth + 1);
      ly0 = this.of(y, depth + 1);
    } catch (error) {
      // a part with no limit of its own (e^(1/x) at 0): together they may have one
      if (!(error instanceof NoLimit)) throw error;
      this.steps.length = before;
      const one = this.oneFraction(f, depth);
      if (!one) throw error;
      return one;
    }
    const ly = f.op === '-' ? negate(ly0) : ly0;
    const grows = (l) => l.inf || l.pole;
    if (lx.bnd || ly.bnd) return grows(lx) ? lx : grows(ly) ? ly : BOUNDED;   // bounded plus ∞ is ∞
    if (lx.fin && ly.fin) return fin(normal(op('+', [lx.fin, ly.fin])));
    if (!grows(lx)) return ly;
    if (!grows(ly) || (lx.inf && lx.inf === ly.inf)) return lx;
    // ∞ − ∞: the steps that found the two parts are not the way
    this.steps.length = before;
    return this.difference(f, x, y, depth);
  }

  /** ∞ − ∞. */
  difference(f, x, y, depth) {
    // √x − ln x: one part outgrows the other
    const g = this.a.inf && this.growth(f);
    if (g && order(g) > 0 && [x, y].map((t) => this.growth(t)).every(Boolean) && order(this.growth(op('/', [x, y])) ?? g) !== 0) return this.decide(f, null);
    // with a root: times the conjugate over itself, (A − B)(A + B)/(A + B) = (A² − B²)/(A + B)
    const B = f.op === '-' ? y : op('neg', [y]);
    if ([x, y].some((t) => isOp(t) && t.op === 'sqrt') || (isOp(y) && y.op === 'neg' && isOp(y.args[0]) && y.args[0].op === 'sqrt')) {
      const conj = normal(op('/', [op('-', [op('^', [x, exactNum('2')]), op('^', [B, exactNum('2')])]), op('+', [x, B])]));
      this.step('limit.conjugate', '∞ − ∞: the conjugate', f, conj, { f });
      return this.of(conj, depth + 1);
    }
    const logs = this.oneLog(f);
    if (logs) return this.of(logs, depth + 1);
    // otherwise: one fraction
    const one = this.oneFraction(f, depth);
    if (one) return one;
    // a power of x in every term comes out: x·e^(1/x) − x = x(e^(1/x) − 1)
    const terms = termsOf(canon(f));
    const powers = terms.map((t) => { const p = factorsOf(t).find((k) => display(pow(k, N(Q.ONE))).s === this.v); return p ? 1 : 0; });
    if (this.a.inf && powers.every(Boolean)) {
      const inside = display(add(terms.map((t) => mul([t, pow(canon(sym(this.v)), N(Q.MINUS_ONE))]))));
      const li = this.quietly(() => this.of(inside, depth + 1));
      if (li?.fin && isZero(li)) {
        const next = op('*', [sym(this.v), inside]);
        this.step('limit.factor-out', 'Factor', f, next, { f, factor: sym(this.v) });
        return this.product(next, depth + 1);
      }
    }
    return this.decide(f, new CasError('∞ − ∞ that does not become one fraction'));
  }

  /** What fn finds, leaving no steps; null when it finds nothing. */
  quietly(fn) {
    const before = this.steps.length;
    try { return fn(); } catch (error) {
      if (error instanceof NoLimit || error instanceof CasError) return null;
      throw error;
    } finally { this.steps.length = before; }
  }

  /**
   * ln A − ln B as ln(A/B), number coefficients going into the powers; ln(e^x + 1) − x as ln((e^x + 1)/e^x).
   * null when the sum has no two logs.
   */
  oneLog(f) {
    const [logs, rest] = [[], []];
    for (const t of termsOf(canon(f))) {
      const node = display(t);
      const [c, l] = [factorsOf(t).filter(isN), factorsOf(t).filter((k) => !isN(k))];
      const ln = l.length === 1 ? display(l[0]) : null;
      if (ln && isOp(ln) && ln.op === 'ln' && freeSymbols(ln).has(this.v)) logs.push(pow(canon(ln.args[0]), c[0] ?? N(Q.ONE)));
      else rest.push(node);
    }
    if (logs.length === 1 && rest.length && growthOf(display(logs[0]), this.v, this.a, this.side)?.e.length) {
      logs.push(...rest.map((node) => canon(op('^', [sym('e'), node]))));
      rest.length = 0;
    }
    if (logs.length < 2) return null;
    const { num, den } = together(mul(logs));
    const one = op('ln', [normal(op('/', [display(num), display(den)]))]);
    const next = rest.length ? op('+', [one, rest.reduce((a, b) => op('+', [a, b]))]) : one;
    this.step('limit.combine-logs', 'One logarithm', f, next, { f });
    return next;
  }

  product(f, depth) {
    const { v } = this;
    // a letter that does not change stays outside: only its sign could matter, and it has none known
    const [still, moving] = [[], []];
    for (const k of factorsOf(canon(f))) (freeSymbols(display(k)).has(v) ? moving : still).push(k);
    if (moving.length && still.some((k) => freeSymbols(display(k)).size)) {
      const c = display(mul(still));
      const rest = display(mul(moving));
      const before = this.steps.length;
      const l = this.of(rest, depth + 1);
      this.steps.push(...lift(this.steps.splice(before), (part) => (part.s === rest.s ? f : op('*', [c, part]))));
      if (l.fin) return fin(this.cas.simplify(normal(op('*', [c, l.fin])), { steps: false }).result);
      if (!l.inf) return l;
      const known = value(c);
      if (!known) throw new CasError(`the sign of ${[...freeSymbols(c)].join('·')} is not known`);
      return inf(l.inf * Math.sign(known));
    }
    const [x, y] = f.args;
    const before = this.steps.length;
    const lx = this.of(x, depth + 1);
    const ly = this.of(y, depth + 1);
    if (lx.bnd || ly.bnd) {
      const other = lx.bnd ? ly : lx;
      if (isZero(other)) {   // bounded times something going to 0: 0, by the squeeze theorem
        this.step('limit.squeeze', 'The squeeze theorem', f, exactNum('0'), { f, bounded: lx.bnd ? x : y });
        return fin(exactNum('0'));
      }
      if (other.inf || other.pole) throw new NoLimit('a growing factor times one that keeps swinging');
      return BOUNDED;
    }
    if (lx.fin && ly.fin) return fin(normal(op('*', [lx.fin, ly.fin])));
    if (isZero(lx) || isZero(ly)) {
      // 0·∞: a quotient, a/(1/b), with whichever turned over is simpler below (x·e^-x = x/e^x, x·ln x = ln x/(1/x));
      // a logarithm stays on top, and a tan, sec, csc or cot is written with sin and cos
      this.steps.length = before;
      const [small, big] = isZero(lx) ? [x, y] : [y, x];
      if (openParts(big).some((m) => POLES[m.op])) {
        const one = this.oneFraction(f, depth);
        if (one) return one;
      }
      const log = (n) => openParts(n).some((m) => m.op === 'ln');
      const exp = (n) => factorsOf(canon(n)).some((k) => { const m = display(k); return isOp(m) && m.op === '^' && freeSymbols(m.args[1]).has(v); });
      const [overSmall, overBig] = [normal(op('/', [exactNum('1'), small])), normal(op('/', [exactNum('1'), big]))];
      const bigOnTop = log(big) !== log(small) ? log(big) : exp(big) || exp(small) || count(overSmall) <= count(overBig);
      const q = bigOnTop ? op('/', [big, overSmall]) : op('/', [small, overBig]);
      this.step('limit.zero-times-infinity', '0·∞: a quotient', f, q, { f });
      return this.quotient(q, q.args[0], q.args[1], depth + 1);
    }
    if (lx.pole || ly.pole) return this.blowUp(f);
    const sign = (l) => (l.inf ? l.inf : this.signOf(l.fin));
    return inf(sign(lx) * sign(ly));
  }

  quotient(f, N, D, depth) {
    const { a } = this;
    if (a.inf) {   // a fraction of polynomials at ±∞: the leading terms, before the parts' ∞ − ∞
      const rational = this.rational(f, depth);
      if (rational) return rational;
    }
    const before = this.steps.length;
    // (a 0 with letters in it, (x − 1)/x² + (1 − x)/x², may not look it: it is simplified to tell)
    const plain = (l) => (l.fin && freeSymbols(l.fin).size && this.isExactZero(l.fin) ? fin(exactNum('0')) : l);
    const ln = plain(this.of(N, depth + 1));
    const ld = plain(this.of(D, depth + 1));
    if (ln.bnd && (ld.inf || ld.pole)) {   // bounded over ∞: 0, by the squeeze theorem
      this.step('limit.squeeze', 'The squeeze theorem', f, exactNum('0'), { f, bounded: N });
      return fin(exactNum('0'));
    }
    if (ln.bnd && ld.fin && !isZero(ld)) return BOUNDED;
    if (ln.bnd && ld.fin) throw new NoLimit('it swings ever wider');
    if (ld.bnd) throw new CasError('a quotient over something that keeps swinging is not worked out here');
    const grows = (l) => l.inf || l.pole;
    if (ln.inf && ld.inf) this.steps.length = before;
    if (ln.inf && ld.inf && a.inf) {   // ∞/∞ with roots or a bounded part: divide by the power of x the bottom grows like
      const divided = this.dividePower(f, N, D, depth);
      if (divided) return divided;
    }
    if (ld.fin && !isZero(ld)) {
      if (ln.fin) return fin(this.cas.simplify(normal(op('/', [ln.fin, ld.fin])), { steps: false }).result);
      return ln.pole ? this.blowUp(f) : inf(ln.inf * this.signOf(ld.fin));
    }
    if (grows(ld) && ln.fin) return fin(exactNum('0'));
    if (isZero(ld) && !isZero(ln)) {
      // c/0: ±∞, by the sign on each side
      return this.blowUp(f);
    }
    // 0/0 or ∞/∞: the steps that found the two parts are not the way
    this.steps.length = before;
    const algebra = isZero(ln) && !a.inf ? this.algebra(f, N, D) : null;
    if (algebra) return algebra;
    const rational = this.rational(f, depth);
    if (rational) return rational;
    return this.lhopital(f, N, D, isZero(ln) ? '0/0' : '∞/∞', depth);
  }

  /** 0/0 by algebra (quotients.js), when some way fits: its lines, and the value. */
  algebra(f, N, D) {
    const found = quotientLimit(this.cas, f, N, D, this.v, this.a.fin, this.given ?? f);
    if (!found) return null;
    let from = f;
    for (const { id, name, to, values, wording } of found.moves) { this.step(id, name, from, to, { f, ...values }, wording ?? id); from = to; }
    if (found.known) this.step('limit.known', 'A limit worth knowing', from, found.value, found.known.values, found.known.wording);
    return fin(found.value);
  }

  /** L'Hôpital's rule; where that would take many rounds, what the top and the bottom behave like. */
  lhopital(f, N, D, form, depth) {
    const { v } = this;
    const known = this.growth(f);
    const before = this.steps.length;
    const [rounds, work] = [this.rounds, this.work];
    if (!rounds) this.enough = known ? Math.min(FEW_ROUNDS, form === '0/0' ? roundsFor(this.growth(N), this.growth(D)) : FEW_ROUNDS) : MAX_ROUNDS;
    let why = new CasError('this limit went too deep');
    if (rounds < this.enough) {
      try {
        this.rounds++;
        const next = asQuotient(normal(op('/', [normal(this.cas.differentiate(N, v)), normal(this.cas.differentiate(D, v))])), v);
        this.step('limit.lhopital', "L'Hôpital's rule", f, next, { f, form: sym(form) });
        if (known && count(next) > 2 * count(f) + 20) throw why;   // each round longer than the last
        return this.of(next, depth + 1);
      } catch (error) {
        if (!(error instanceof CasError) && !(error instanceof NoLimit)) throw error;
        why = error;   // the derivatives' quotient having no limit says nothing about f
      } finally { this.rounds = rounds; }
    }
    // inside another round: that one is better off with its own parts compared
    if (!known || rounds) throw why;
    this.steps.length = before;
    this.work = work;
    return this.decide(f, why);
  }

  /** How f grows near the point, the same from both sides (growth.js); null when that is not known. */
  growth(f) {
    const { v, a, side, cas } = this;
    const from = (s) => growthOf(f, v, a, s, (n) => cas.differentiate(n, v));
    if (a.inf || side) return from(side);
    const [right, left] = [from(1), from(-1)];
    return right && left && order(right) === order(left) && (order(right) < 0 || normal(op('-', [right.k, left.k])).s === '0') ? right : null;
  }

  /** The limit from what f behaves like: the fastest-growing terms of a sum, the first terms of a Taylor series. */
  decide(f, why, first = null) {
    const { v, a, side } = this;
    const g = this.growth(f);
    if (!g && !a.inf && !side) {   // each side grows, one up and one down
      const signs = [-1, 1].map((s) => growthOf(f, v, a, s, (n) => this.cas.differentiate(n, v))).map((h) => (h && order(h) > 0 ? sign(h.k) : 0));
      if (signs[0] * signs[1] < 0) return this.blowUp(f);
    }
    if (!g) throw why;
    const way = order(g);
    if (first && way > 0 && !sign(g.k)) throw first;
    const value = way > 0 ? inf(this.signOf(g.k)) : fin(way < 0 ? exactNum('0') : this.cas.simplify(g.k, { steps: false }).result);
    const answer = limitNode(value);
    const parts = isOp(f) && f.op === '/' ? f.args.map((n) => this.growth(n)) : [];
    const split = parts.length > 0 && parts.every(Boolean);
    const lead = split ? op('/', parts.map((p) => p.lead)) : g.lead;
    if (normal(lead).s !== normal(f).s) {
      const small = parts.length ? parts.every((p) => p && order(p) <= 0) : way <= 0;
      const [id, name] = small ? ['limit.series', 'The first terms of the series'] : ['limit.dominant', 'The terms that decide'];
      // said of the parts that change: the bottom of (x − sin x)/x³ is its own first term
      const changed = split ? [0, 1].filter((i) => lead.args[i].s !== f.args[i].s) : [];
      const [was, is] = changed.length === 1 ? [f.args[changed[0]], lead.args[changed[0]]] : [f, lead];
      const both = changed.length === 2 ? { top: f.args[0], bottom: f.args[1], t: lead.args[0], b: lead.args[1] } : null;
      this.steps.push(this.cas.step(id, name, ['limit'], f, lead, { v: sym(v), a: this.point, f: was, lead: is, ...both }, both ? `${id}.parts` : id));
    }
    const against = contest(g.lead, v, a, side || 1);
    if (against) {
      const { fast, slow, kind } = against;
      this.steps.push(this.cas.step('limit.growth', 'Growth', ['limit'], lead, answer, { v: sym(v), a: this.point, f: lead, fast, slow, limit: answer }, `limit.growth.${kind}`));
    }
    return value;
  }

  /** N/D as v → ±∞, divided top and bottom by x^p, p the power D grows like (when it grows like a power). */
  dividePower(f, N, D, depth) {
    const { v, a } = this;
    const special = walkNodes(f).some((m) => isOp(m) && (['sqrt', 'root', 'sin', 'cos'].includes(m.op) || (m.op === '^' && !freeSymbols(m.args[1]).size && !Number.isInteger(value(m.args[1])))));
    if (!special || this.divided?.has(f.s)) return null;
    const [x1, x2] = [1e4 * a.inf, 1e6 * a.inf];
    const p = Math.log(Math.abs(at(D, v, x2) / at(D, v, x1))) / Math.log(100);
    const half = Math.round(p * 2) / 2;
    if (!Number.isFinite(p) || Math.abs(p - half) > 0.05 || half <= 0 || (a.inf < 0 && !Number.isInteger(half))) return null;
    const xp = op('^', [sym(v), exactNum(String(half))]);
    const scale = (n) => {
      if (isOp(n) && (n.op === '+' || n.op === '-')) return op(n.op, n.args.map(scale));
      if (isOp(n) && n.op === 'neg') return op('neg', [scale(n.args[0])]);
      if (isOp(n) && n.op === 'sqrt') {   // √P/x^p = √(P/x^2p) for x > 0; times (−1)^p for x < 0
        const inside = op('sqrt', [normal(op('/', [n.args[0], op('^', [sym(v), exactNum(String(2 * half))])]))]);
        return a.inf < 0 && half % 2 ? op('neg', [inside]) : inside;
      }
      return normal(op('/', [n, xp]));
    };
    const [top, bottom] = [normal(scale(N)), normal(scale(D))];
    const next = bottom.s === '1' ? top : op('/', [top, bottom]);   // (x + sin x)/x is 1 + sin(x)/x, not that over 1
    (this.divided ??= new Set()).add(f.s);
    this.step('limit.divide-power', 'Divide by the highest power', f, next, { f, power: half === 1 ? sym(v) : xp });   // x, not x to the first
    if (next === top) return this.of(next, depth + 1);
    return this.quotient(next, next.args[0], next.args[1], depth + 1);
  }

  /** A fraction of polynomials: cancel the common factor (0/0), or the leading terms (at ±∞). */
  rational(f, depth) {
    const { v, a } = this;
    const { num, den } = together(canon(f));
    const p = rationalCoefficients(coefficients(num, v));
    const q = rationalCoefficients(coefficients(den, v));
    if (!p || !q || q.length < 2) return null;
    if (a.inf) {
      const [n, d] = [p.length - 1, q.length - 1];
      const lead = normal(op('/', [op('*', [display(N(p[n])), op('^', [sym(v), exactNum(String(n))])]), op('*', [display(N(q[d])), op('^', [sym(v), exactNum(String(d))])])]));
      if (lead.s !== f.s) this.step('limit.leading', 'The leading terms', f, lead, { f, lead });
      if (n < d) return fin(exactNum('0'));
      if (n === d) return fin(display(N(p[n].div(q[d]))));
      const sign = p[n].div(q[d]).sign * ((n - d) % 2 && a.inf < 0 ? -1 : 1);
      return inf(sign);
    }
    const canceled = this.cas.cancel(f, { steps: false }).result;
    if (canceled.s === f.s) return null;
    this.step('limit.cancel', 'Cancel the common factor', f, canceled, { f });
    const raw = substitute(canceled, v, a.fin);
    if (Number.isFinite(value(raw))) return fin(this.cas.simplify(normal(raw), { steps: false }).result);
    return this.blowUp(canceled);
  }

  /** f grows without bound near the point: ±∞ on each side, or a pole (∞ on one, -∞ on the other). */
  blowUp(f) {
    const { v, a, side } = this;
    const sides = side ? [side] : [-1, 1];
    const signs = sides.map((s) => signNear(f, v, a, s));
    if (signs.includes(0)) throw new CasError('the sign near the point could not be told');
    if (signs.length === 2 && signs[0] !== signs[1]) {
      return { pole: `from the left it goes to ${signs[0] > 0 ? '∞' : '-∞'}, from the right to ${signs[1] > 0 ? '∞' : '-∞'}` };
    }
    return inf(signs[0]);
  }

  power(f, depth) {
    const { v } = this;
    const [B, E] = f.args;
    const start = this.steps.length;
    const lb = this.of(B, depth + 1);
    if (lb.bnd && !freeSymbols(E).has(v) && sign(E) > 0) return BOUNDED;   // sin² x
    if (lb.pole) {   // (1/x)^2, (1/x)^3
      if (freeSymbols(E).has(v) || !Number.isInteger(value(E))) throw new CasError('a power of this shape is not worked out here');
      return sign(E) < 0 ? fin(exactNum('0')) : this.blowUp(f);
    }
    let le;
    try {
      le = this.of(E, depth + 1);
    } catch (error) {
      // (1 + x)^(1/x) at 0: the exponent has no two-sided limit (or, b·x, an unknown sign), but E·ln B may have one
      if (!(error instanceof NoLimit || error instanceof CasError) || !isOne(lb)) throw error;
      return this.expLog(f, B, E, '1^∞', depth, start);
    }
    if (le.pole && isOne(lb)) return this.expLog(f, B, E, '1^∞', depth, start);
    if (le.pole) throw new NoLimit(le.pole);   // e^(1/x) at 0: 0 on one side, ∞ on the other
    if (lb.bnd || le.bnd) throw new CasError('a power of something that keeps swinging is not worked out here');
    const signOfLimit = (l) => (l.fin ? sign(l.fin) : l.inf);
    const b = signOfLimit(lb);
    const e = signOfLimit(le);
    if (lb.fin && le.fin) {
      if (b === 0 && e < 0) return this.blowUp(f);   // 1/x²: 0 to a negative power
      if (!(b === 0 && e === 0)) return fin(this.cas.simplify(normal(op('^', [lb.fin, le.fin])), { steps: false }).result);
    }
    const constantBase = !freeSymbols(B).has(v);
    const constantExponent = !freeSymbols(E).has(v);
    const zeroB = lb.fin && b === 0;
    const one = isOne(lb);
    if (lb.fin && le.inf && !(one && !constantBase)) {   // 2^x, e^-x, (2 + 1/x)^x, x^(1/x) at 0⁺: no indeterminate form
      if (one) return fin(exactNum('1'));
      if (zeroB) {
        if (le.inf < 0) {
          if (constantBase) throw new NoLimit('0 to a negative power has no value');
          return inf(1);   // a base going to 0 (from above: it is real) to a power going to -∞
        }
        return fin(exactNum('0'));
      }
      if (b > 0 && sign(op('-', [lb.fin, exactNum('1')])) > 0) return le.inf > 0 ? inf(1) : fin(exactNum('0'));
      if (b > 0) return le.inf > 0 ? fin(exactNum('0')) : inf(1);
      throw new NoLimit('a negative number to a growing power swings between signs');
    }
    if (lb.inf < 0 && !constantExponent) throw new CasError('a power of something going to -∞ is not worked out here');
    if (lb.inf && (constantExponent || (le.fin && e !== 0) || le.inf)) {   // x², x^(1 + 1/x), x^x at ∞
      if (e > 0) return inf(lb.inf > 0 ? 1 : constantExponent && Math.abs(value(E) % 2) === 1 ? -1 : 1);
      if (e < 0) return fin(exactNum('0'));
    }
    if (constantExponent && zeroB && e > 0) return fin(exactNum('0'));
    // 1^∞, 0^0, ∞^0: e^(E ln B)
    const form = one ? '1^∞' : zeroB ? '0^0' : lb.inf && le.fin ? '∞^0' : null;
    if (!form) throw new CasError('a power of this shape is not worked out here');
    return this.expLog(f, B, E, form, depth, start);
  }

  /** B^E as e^(E ln B): the limit of the exponent. */
  expLog(f, B, E, form, depth, start) {
    this.steps.length = start;   // the steps that found the form are not the way
    const exponent = normal(op('*', [E, op('ln', [B])]));
    this.step('limit.exp-log', 'Take logs', f, op('^', [sym('e'), exponent]), { f, form: sym(form) });
    const le2 = this.of(exponent, depth + 1);
    if (le2.bnd) throw new CasError('a power of something that keeps swinging is not worked out here');
    if (le2.pole) throw new NoLimit(le2.pole);
    if (le2.inf) return le2.inf > 0 ? inf(1) : fin(exactNum('0'));
    return fin(this.cas.simplify(normal(op('^', [sym('e'), le2.fin])), { steps: false }).result);
  }

  func(f, depth) {
    const name = f.op;
    const args = f.args;
    if (args.length !== 1) {
      // log(b, x), root(n, x): the argument that varies
      // log_b f = ln f / ln b (a base below 1 turns ∞ into -∞)
      if (name === 'log' && !freeSymbols(args[0]).has(this.v)) {
        const l = this.of(args[1], depth + 1);
        if (l.fin) {
          const put = normal(op('log', [args[0], l.fin]));
          if (Number.isFinite(value(put))) return fin(this.cas.simplify(put, { steps: false }).result);
        }
        return this.of(normal(op('/', [op('ln', [args[1]]), op('ln', [args[0]])])), depth + 1);
      }
      if (name === 'root' && !freeSymbols(args[0]).has(this.v)) {
        const l = this.of(args[1], depth + 1);
        const odd = Math.abs(value(args[0]) % 2) === 1;
        if (l.inf) return l.inf > 0 || odd ? l : no('a root has no value as what is inside goes to -∞');
        if (l.pole && odd) return l;
        const put = l.fin && normal(op('root', [args[0], l.fin]));
        if (put && hasValue(put)) return fin(this.cas.simplify(put, { steps: false }).result);
      }
      throw new CasError(`a limit of ${name} is not worked out here`);
    }
    let l;
    try {
      l = this.of(args[0], depth + 1);
    } catch (error) {
      // sin(1/x) at 0: the argument has no limit, but sin and cos stay between -1 and 1
      if (error instanceof NoLimit && (name === 'sin' || name === 'cos')) return BOUNDED;
      throw error;
    }
    if (l.pole) {
      if (name === 'sin' || name === 'cos') return BOUNDED;
      if (name === 'abs') return inf(1);
      throw new NoLimit(l.pole);
    }
    if (l.bnd) {
      if (name === 'sin' || name === 'cos' || name === 'arctan' || name === 'abs') return BOUNDED;
      throw new CasError(`${name} of something that keeps swinging is not worked out here`);
    }
    if (l.fin) {
      if (POLES[name] && this.isExactZero(op(POLES[name], [l.fin]))) return this.blowUp(f);   // tan at π/2
      const put = normal(op(name, [l.fin]));
      // (sin(x + h) as h → 0 is sin(x): another letter stands for a number the function has a value at)
      if (hasValue(put) || freeSymbols(put).size) return fin(this.cas.simplify(put, { steps: false }).result);
      if (name === 'ln' && isZero(l)) return inf(-1);   // ln of something going to 0⁺
      if (['tan', 'sec', 'csc', 'cot'].includes(name)) return this.blowUp(f);
      throw new CasError(`${name} has no value at the limit of its argument`);
    }
    const s = l.inf;
    switch (name) {
      case 'sqrt': case 'ln': case 'cosh':
        if (s < 0 && name !== 'cosh') throw new NoLimit(`${name} has no value as its argument goes to -∞`);
        return inf(1);
      case 'abs': return inf(1);
      case '!':
        if (s < 0) throw new CasError('a limit of ! at -∞ is not worked out here');
        return inf(1);
      case 'sinh': return inf(s);
      case 'tanh': return fin(exactNum(String(s)));
      case 'arctan': return fin(normal(op('/', [s > 0 ? sym('pi') : op('neg', [sym('pi')]), exactNum('2')])));
      case 'arccot': return fin(s > 0 ? exactNum('0') : sym('pi'));
      case 'arcsec': case 'arccsc': return fin(name === 'arcsec' ? normal(op('/', [sym('pi'), exactNum('2')])) : exactNum('0'));
      case 'sin': case 'cos': return BOUNDED;   // between -1 and 1: no limit of its own, but bounded
      case 'tan': case 'sec': case 'csc': case 'cot':
        throw new NoLimit(`${name} keeps swinging as its argument grows`);
      default: throw new CasError(`a limit of ${name} at ∞ is not worked out here`);
    }
  }
}

/** Rounds of L'Hôpital's rule 0/0 takes: as many as the smaller power of the two first terms, when they are whole powers. */
function roundsFor(top, bottom) {
  const powers = [top, bottom].map((g) => (g && !g.e.length && g.l.isZero && g.m.isZero && g.p.isInteger ? -g.p.toNumber() : FEW_ROUNDS));
  return Math.max(1, ...[Math.min(...powers)]);
}

/** x²·e^(-x) as x²/e^x: the exponentials with a negative exponent below, where the normal form writes them on top. */
function asQuotient(f, v) {
  if (!isOp(f) || !['*', '^'].includes(f.op)) return f;
  const [top, below] = [[], []];
  for (const k of factorsOf(canon(f))) {
    const m = display(k);
    const E = isOp(m) && m.op === '^' && freeSymbols(m.args[1]).has(v) ? m.args[1] : null;
    const x = E && canon(E);
    if (x && x.k !== 'add' && splitCoef(x).coef.sign < 0) below.push(canon(op('^', [m.args[0], normal(op('neg', [E]))])));
    else top.push(k);
  }
  return below.length ? op('/', [display(mul(top)), display(mul(below))]) : f;
}

/** A denominator (or a base to a negative power) that is 0: the decimal value of 0/0 can come out 0. */
const zeroBelow = (n) => walkNodes(n).some((m) => isOp(m) && ((m.op === '/' && sign(m.args[1]) === 0)
  || (m.op === '^' && sign(m.args[1]) < 0 && sign(m.args[0]) === 0)));

const no = (message) => { throw new NoLimit(message); };

/** How long an expression is, in tokens. */
const count = (n) => n.s.split(' ').length;

/** The functions and powers a sum, product or quotient is made of, not what is inside a logarithm or an exponent. */
const openParts = (n) => (!isOp(n) ? [] : ['+', '-', '*', '/', 'neg'].includes(n.op) ? n.args.flatMap(openParts) : n.op === '^' ? [n, ...openParts(n.args[0])] : [n]);

const walkNodes = (n, out = []) => { out.push(n); if (isOp(n)) n.args.forEach((a) => walkNodes(a, out)); return out; };

const isOne = (l) => Boolean(l.fin) && sign(op('-', [l.fin, exactNum('1')])) === 0;

const flipped = { '∞': '-∞', '-∞': '∞' };
const negate = (l) => (l.bnd ? l : l.pole ? { pole: l.pole.replace(/-?∞/g, (m) => flipped[m]) } : l.inf ? inf(-l.inf) : fin(normal(op('neg', [l.fin]))));

const FURTHER = [1e6, 1e12, 1e24, 1e48, 1e96, 1e192];

/** The answer against numbers near the point: a wrong answer is refused rather than given (exported for the tests). */
export function verify(f, v, a, side, result, far = false) {
  const sides = side ? [side] : a.inf ? [-1] : [-1, 1];
  for (const s of sides) {
    const ys = (far ? FURTHER.map((t) => (a.inf ? t * a.inf : value(a.fin) + s / t)) : approach(a, s, f)).map((t) => at(f, v, t));
    const close = ys.filter(Number.isFinite);
    if (close.length < 3) continue;   // no numbers there to hold it to
    const last = close[close.length - 1];
    if (result.inf) {
      if (Math.sign(last) !== result.inf || Math.abs(last) < Math.abs(close[0])) throw new CasError(`numbers near the point don't go to ${result.inf > 0 ? '∞' : '-∞'}: not answered`);
    } else {
      const want = value(result.fin);
      if (!Number.isFinite(want)) continue;
      // close, or closing in steadily (−1/ln x goes to 0 slowly: 0.22, 0.14, 0.11, 0.09, 0.07)
      const gaps = close.map((y) => Math.abs(y - want));
      // and still moving: the last gap within ten of the last step (numbers that have settled elsewhere move far less)
      const step = Math.abs(close[close.length - 1] - close[close.length - 2]);
      const closing = gaps.every((g, i) => i === 0 || g < gaps[i - 1]) && gaps[gaps.length - 1] < 0.5 * gaps[0] && gaps[gaps.length - 1] < 10 * step;
      const near = gaps[gaps.length - 1] <= 1e-2 * Math.max(1, Math.abs(want)) || closing;
      if (!near && !far && (a.inf || sign(a.fin) === 0)) return verify(f, v, a, side, result, true);   // ln(ln x)/ln x gets there, slowly
      if (!near) throw new CasError(`numbers near the point go to ${last.toPrecision(6)}, not ${want.toPrecision(6)}: not answered`);
    }
  }
}

/** A limit as written by MathZetta: lim(f, x → a) or lim(f, x, a, side). */
export function readLimit(node) {
  if (!isOp(node) || node.op !== 'lim') return null;
  const [f, second, third, fourth] = node.args;
  if (isOp(second) && second.op === '→') return { f, v: second.args[0].token, to: second.args[1], side: 0 };
  if (second?.type === 'sym' && third) {
    const side = fourth?.token === 'r' ? 1 : fourth?.token === 'l' ? -1 : 0;
    return { f, v: second.token, to: third, side };
  }
  return null;
}

/** A point as written (a number, ∞, -∞) → { fin } or { inf }. */
export function pointOf(node) {
  if (node.type === 'sym' && (node.token === '∞' || node.token === 'oo' || node.token === 'infinity')) return inf(1);
  if (node.type === 'sym' && node.token === '-∞') return inf(-1);
  if (isOp(node) && node.op === 'neg' && node.args[0].type === 'sym' && node.args[0].token === '∞') return inf(-1);
  return fin(normal(node));
}

/** The answer as a node: a number, ∞ or -∞. */
export const limitNode = (l) => (l.inf ? (l.inf > 0 ? INF : sym('-∞')) : l.fin);
