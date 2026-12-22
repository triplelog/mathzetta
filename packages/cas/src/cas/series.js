// The first terms of a Taylor (or Laurent) series with exact fractions for coefficients: where the terms of a limit
// cancel, the first ones left decide it.
//
// Near a finite point x = a + t (from the left x = a − t, so t > 0 either way); at ±∞ x = ±1/t.
// A series is { val, c: [Q, …] }: t^val·(c₀ + c₁t + …), known to as many terms as c is long, c₀ ≠ 0. Exactly 0 is { zero }.
// With roots of x in it, it goes in powers of t^(1/q): seriesAt says which q.

import { isOp } from '../expr.js';
import { Q, isN, canon, freeSymbols } from './form.js';
import { exactRoot, gcd } from './rational.js';

/** Not a series of this kind: ln 0, e to an infinite power, a coefficient that is no fraction (√2, π, a letter). */
class NoSeries extends Error {}

const ZERO = { zero: true };
const no = () => { throw new NoSeries(); };
const constant = (q, n) => (q.isZero ? ZERO : { val: 0, c: [q, ...Array(n - 1).fill(Q.ZERO)] });

/** Drop leading zeros. All of them zero: what is left is past the terms kept. */
function trimmed(val, c) {
  const i = c.findIndex((q) => !q.isZero);
  if (i < 0) no();
  return { val: val + i, c: c.slice(i) };
}
const negated = (s) => (s.zero ? s : { val: s.val, c: s.c.map((q) => q.neg()) });

function sum(a, b) {
  if (a.zero) return b;
  if (b.zero) return a;
  const val = Math.min(a.val, b.val);
  const end = Math.min(a.val + a.c.length, b.val + b.c.length);
  const at = (s, k) => s.c[k - s.val] ?? Q.ZERO;
  return trimmed(val, Array.from({ length: end - val }, (_, i) => at(a, val + i).add(at(b, val + i))));
}

function times(a, b) {
  if (a.zero || b.zero) return ZERO;
  const n = Math.min(a.c.length, b.c.length);
  const c = Array.from({ length: n }, (_, k) => {
    let s = Q.ZERO;
    for (let i = 0; i <= k; i++) if (!a.c[i].isZero && !b.c[k - i].isZero) s = s.add(a.c[i].mul(b.c[k - i]));
    return s;
  });
  return { val: a.val + b.val, c };
}

/** s^r for a fraction r: c₀ must have an exact power. y = (1 + …)^r comes from g·y′ = r·g′·y. */
function toPower(s, r) {
  if (s.zero) return r.sign > 0 ? ZERO : no();
  const val = new Q(BigInt(s.val)).mul(r);
  if (!val.isInteger) no();
  const [c0, k] = [s.c[0], Number(r.d)];
  if (k > 1 && (c0.sign < 0 || k > 60)) no();
  const [n, d] = [exactRoot(c0.n < 0n ? -c0.n : c0.n, k), exactRoot(c0.d, k)];
  if (n === null || d === null) no();
  const first = new Q(c0.n < 0n ? -n : n, d).pow(r.n);
  const g = s.c.map((q) => q.div(c0));
  const y = [Q.ONE];
  for (let m = 1; m < g.length; m++) {
    let total = Q.ZERO;
    for (let i = 1; i <= m; i++) if (!g[i].isZero) total = total.add(g[i].mul(y[m - i]).mul(r.mul(Q.of(i)).sub(Q.of(m - i))));
    y.push(total.div(Q.of(m)));
  }
  return { val: Number(val.n), c: y.map((q) => q.mul(first)) };
}

/** Coefficients of t^0, t^1, … of a series with no negative powers, n of them. */
const dense = (s, n) => (s.zero ? Array(n).fill(Q.ZERO) : s.val < 0 ? no() : [...Array(Math.min(s.val, n)).fill(Q.ZERO), ...s.c].slice(0, n));
const fromDense = (c) => trimmed(0, c);
const derivative = (c) => c.slice(1).map((q, i) => q.mul(Q.of(i + 1)));
/** ∫₀ of a·b, coefficient by coefficient. */
const productAt = (a, b, m) => { let s = Q.ZERO; for (let i = 0; i <= m; i++) if (a[i] && b[m - i]) s = s.add(a[i].mul(b[m - i])); return s; };

/** e^g, or [sin g, cos g] / [sinh g, cosh g], for g with no constant term (theirs would be no fractions). */
function exponential(s, n) {
  const g = dense(s, n);
  if (!g[0].isZero) no();
  const d = derivative(g);
  const y = [Q.ONE];
  for (let m = 1; m < g.length; m++) y.push(productAt(d, y, m - 1).div(Q.of(m)));
  return y;
}
function sineAndCosine(s, n, sign) {
  const g = dense(s, n);
  if (!g[0].isZero) no();
  const d = derivative(g);
  const [sin, cos] = [[Q.ZERO], [Q.ONE]];
  for (let m = 1; m < g.length; m++) {
    const [a, b] = [productAt(d, cos, m - 1), productAt(d, sin, m - 1)];
    sin.push(a.div(Q.of(m)));
    cos.push(b.mul(Q.of(sign)).div(Q.of(m)));
  }
  return [sin, cos];
}
/** c + ∫ g′·h, for the functions whose derivative is an algebraic h(g). */
function integral(s, n, h, start = Q.ZERO) {
  const d = derivative(dense(s, n));
  if (!d.length || d.every((q) => q.isZero)) return s.zero ? ZERO : no();
  const y = times(trimmed(0, d), h);
  const c = dense(y, n);
  return fromDense([start, ...c.slice(0, Math.min(c.length, d.length)).map((q, i) => q.div(Q.of(i + 1)))]);
}

/** node as a series in t with n terms. */
function read(node, v, point, n) {
  const go = (m) => {
    if (!freeSymbols(m).has(v)) {
      const x = canon(m);
      return isN(x) ? constant(x.q, n) : no();
    }
    if (!isOp(m)) return point(n);
    const [a, b] = m.args;
    const one = constant(Q.ONE, n);
    switch (m.op) {
      case '+': return sum(go(a), go(b));
      case '-': return sum(go(a), negated(go(b)));
      case 'neg': return negated(go(a));
      case '*': return times(go(a), go(b));
      case '/': return times(go(a), toPower(go(b), Q.MINUS_ONE));
      case 'sqrt': return toPower(go(a), Q.HALF);
      case 'root': { const k = canon(a); return isN(k) ? toPower(go(b), k.q.inv()) : no(); }
      case '^': {
        const e = canon(b);
        if (isN(e)) return toPower(go(a), e.q);
        if (a.type === 'sym' && a.token === 'e') return fromDense(exponential(go(b), n));
        const base = go(a);
        return fromDense(exponential(times(go(b), logarithm(base, n)), n));
      }
      case 'ln': return logarithm(go(a), n);
      case 'sin': case 'cos': case 'tan': case 'sec': case 'csc': case 'cot':
      case 'sinh': case 'cosh': case 'tanh': {
        const [s, c] = sineAndCosine(go(a), n, m.op.endsWith('h') ? 1 : -1);
        if (m.op === 'cos' || m.op === 'cosh') return fromDense(c);
        if (m.op === 'sec') return toPower(fromDense(c), Q.MINUS_ONE);
        const sine = s.every((q) => q.isZero) ? no() : fromDense(s);
        if (m.op === 'sin' || m.op === 'sinh') return sine;
        if (m.op === 'csc') return toPower(sine, Q.MINUS_ONE);
        return m.op === 'cot' ? times(fromDense(c), toPower(sine, Q.MINUS_ONE)) : times(sine, toPower(fromDense(c), Q.MINUS_ONE));
      }
      case 'arctan': case 'arcsin': {
        const g = go(a);
        if (g.zero || g.val < 1) no();
        const square = times(g, g);
        return integral(g, n, m.op === 'arctan' ? toPower(sum(one, square), Q.MINUS_ONE) : toPower(sum(one, negated(square)), Q.HALF.neg()));
      }
      default: return no();
    }
  };
  return go(node);
}
function logarithm(s, n) {
  if (s.zero || s.val !== 0 || !s.c[0].isOne) no();
  return integral(s, n, toPower(s, Q.MINUS_ONE));
}

/** The series of v near the point: a: { fin: Q } or { inf: ±1 }; side ±1 (0: t of either sign, no odd roots of it). */
const seriesOfV = (a, side, q) => (n) => {
  const alone = (val, k) => ({ val, c: [Q.of(k), ...Array(n - 1).fill(Q.ZERO)] });
  return a.inf ? alone(-q, a.inf) : sum(constant(a.fin, n), alone(q, side || 1));
};

/** The denominator the powers of t have: 2 with a √ in it, 6 with a cube root too. */
function rootsIn(node, v) {
  if (!isOp(node) || !freeSymbols(node).has(v)) return 1;
  const k = node.op === 'sqrt' ? 2n : node.op === 'root' ? canon(node.args[0]).q?.n ?? 1n : node.op === '^' ? canon(node.args[1]).q?.d ?? 1n : 1n;
  return node.args.reduce((q, m) => { const r = rootsIn(m, v); return (q * r) / Number(gcd(BigInt(q), BigInt(r))); }, Number(k));
}

/**
 * node near the point as { val, c, q }: its first `terms` (or more) terms, c[i]·t^((val + i)/q); null when it has no such series.
 * Terms that cancel are looked for further out, up to the 24th.
 */
export function seriesAt(node, v, a, side = 0, terms = 1) {
  const twoSided = !a.inf && !side;
  // √(t²) is |t|, not t: from both sides at once a fractional power only has a series over a constant
  if (twoSided && hasRootOfZero(node, v, a)) return null;
  const roots = twoSided ? 1 : rootsIn(node, v);
  for (const q of roots === 1 || roots > 12 ? [1] : [1, roots]) {
    for (const n of [terms * q + 7, terms * q + 23]) {
      try {
        const s = read(node, v, seriesOfV(a, side, q), n);
        if (s.zero || s.c.length >= terms) return { ...s, q };
      } catch (error) {
        if (!(error instanceof NoSeries) && error.name !== 'CasError') throw error;
      }
    }
  }
  return null;
}

function hasRootOfZero(node, v, a) {
  if (!isOp(node)) return false;
  const inside = node.op === 'sqrt' ? node.args[0] : node.op === 'root' ? node.args[1]
    : node.op === '^' && isN(canon(node.args[1])) && !canon(node.args[1]).q.isInteger ? node.args[0] : null;
  if (inside && freeSymbols(inside).has(v)) {
    const s = seriesAt(inside, v, a, 0);
    if (!s || s.zero || s.val !== 0) return true;
  }
  return node.args.some((m) => hasRootOfZero(m, v, a));
}
