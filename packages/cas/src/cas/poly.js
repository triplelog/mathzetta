// Polynomials and fractions: expand, factor, cancel, together, and the
// polynomial pieces solve() uses (coefficients in a variable, rational roots).
// All exact. Factoring is over the rationals: x² - 2 stays as it is.

import { op, sym, nodeCount } from '../expr.js';
import {
  N, isN, add, mul, pow, neg, fn, powFactor, splitCoef, display, keyOf, termsOf, factorsOf, canon, freeSymbols, Q, CasError,
} from './form.js';
import { gcd, babs } from './rational.js';
import { factorLetters } from './multi.js';

const ONE = N(Q.ONE);
const isSymbolAtom = (x, v) => x.k === 'atom' && x.node.type === 'sym' && x.node.token === v;
const MAX_EXPAND_POWER = 60;

// ---- expand ---------------------------------------------------------------------------

/** Multiply out every product of sums, and whole powers of sums, everywhere (inside functions too). */
export function expand(x) {
  switch (x.k) {
    case 'num': return x;
    case 'atom': return x.node.type === 'op' ? fn(x.node.op, x.node.args.map((a) => expand(canon(a)))) : x;
    case 'add': return add(termsOf(x).map(expand));
    case 'mul': {
      let acc = [N(x.c)];
      for (const f of x.fs) {
        const b = expand(f.b);
        if (b.k === 'add' && isN(f.e) && f.e.q.isInteger && f.e.q.sign > 0 && f.e.q.n <= BigInt(MAX_EXPAND_POWER)) {
          for (let i = 0n; i < f.e.q.n; i++) acc = distribute(acc, termsOf(b));
        } else {
          acc = distribute(acc, [powFactor(b, f.e)]);
        }
      }
      return add(acc);
    }
    default: return x;
  }
}

function distribute(left, right) {
  const out = [];
  for (const a of left) for (const b of right) out.push(mul([a, b]));
  // Collect as we go, so (x + 1)^20 stays 21 terms.
  return termsOf(add(out));
}

// ---- polynomials in one variable -----------------------------------------------------------

/**
 * x as a polynomial in v: Map degree → coefficient (forms free of v), or null
 * when it isn't one (v under a root, in a function, in a denominator).
 */
export function coefficients(x, v) {
  const out = new Map();
  for (const t of termsOf(expand(x))) {
    const { coef, rest } = splitCoef(t);
    let deg = 0;
    const others = [N(coef)];
    for (const f of rest ? factorsOf(rest) : []) {
      const { b, e } = f.k === 'mul' && f.fs.length === 1 && f.c.isOne ? f.fs[0] : { b: f, e: ONE };
      if (isSymbolAtom(b, v)) {
        if (!isN(e) || !e.q.isInteger || e.q.sign < 0) return null;
        deg += Number(e.q.n);
      } else if (mentions(b, v) || mentions(e, v)) return null;
      else others.push(f);
    }
    out.set(deg, add([out.get(deg) ?? N(Q.ZERO), mul(others)]));
  }
  for (const [d, c] of out) if (isN(c) && c.q.isZero) out.delete(d);
  return out;
}

export const mentions = (x, v) => freeSymbols(display(x)).has(v);

/** Above this degree an expression isn't treated as a polynomial (x^100000000 - 1 stays as it is). */
export const MAX_DEGREE = 256;

/** The coefficients as exact numbers, lowest degree first, or null if one isn't a number (or the degree is past MAX_DEGREE). */
export function rationalCoefficients(map) {
  if (!map) return null;
  const deg = Math.max(0, ...map.keys());
  if (deg > MAX_DEGREE) return null;
  const out = [];
  for (let d = 0; d <= deg; d++) {
    const c = map.get(d) ?? N(Q.ZERO);
    if (!isN(c)) return null;
    out.push(c.q);
  }
  return out;
}

/** Exact numbers, lowest degree first → the polynomial in v. */
export function fromCoefficients(cs, v) {
  const variable = canon(sym(v));
  return add(cs.map((c, d) => mul([N(c), pow(variable, N(Q.of(d)))])));
}

const trim = (p) => {
  const out = p.slice();
  while (out.length > 1 && out[out.length - 1].isZero) out.pop();
  return out;
};
export const evaluateAt = (p, x) => p.reduceRight((acc, c) => acc.mul(x).add(c), Q.ZERO);

/** p / (v - r), when r is a root. */
function deflate(p, r) {
  const n = p.length - 1;
  const out = new Array(n);
  let carry = Q.ZERO;
  for (let i = n; i >= 1; i--) {
    carry = p[i].add(carry.mul(r));
    out[i - 1] = carry;
  }
  return out;
}


/** Positive divisors of n, or null when n is too big to factor by trial division quickly. */
function divisors(n) {
  n = babs(n);
  if (n === 0n) return null;
  if (n > 10n ** 14n) return null;
  const primes = [];
  let m = n;
  for (let p = 2n; p * p <= m; p += p === 2n ? 1n : 2n) {
    if (m % p) continue;
    let e = 0;
    while (m % p === 0n) { m /= p; e++; }
    primes.push([p, e]);
  }
  if (m > 1n) primes.push([m, 1]);
  let out = [1n];
  for (const [p, e] of primes) {
    const next = [];
    for (const d of out) for (let k = 0, pk = 1n; k <= e; k++, pk *= p) next.push(d * pk);
    out = next;
    if (out.length > 20000) return null;
  }
  return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * The rational roots of an exact polynomial (with multiplicity) and what is left
 * once they are divided out. Roots come smallest first.
 */
export function rationalRoots(cs) {
  let p = trim(cs);
  const roots = [];
  while (p.length > 1 && p[0].isZero) {
    roots.push(Q.ZERO);
    p = p.slice(1);
  }
  if (p.length <= 1) return { roots, rest: p };
  // Whole-number coefficients, for the candidates ±(divisor of a0)/(divisor of an).
  const lcm = p.reduce((l, c) => (l * c.d) / gcd(l, c.d), 1n);
  const ints = p.map((c) => (c.n * lcm) / c.d);
  const top = divisors(ints[0]);
  const bottom = divisors(ints[ints.length - 1]);
  if (!top || !bottom) return { roots, rest: p };
  const candidates = new Map();
  for (const a of top) for (const b of bottom) {
    for (const s of [1n, -1n]) {
      const r = new Q(s * a, b);
      candidates.set(r.toString(), r);
    }
  }
  const sorted = [...candidates.values()].sort((a, b) => a.compare(b));
  for (const r of sorted) {
    while (p.length > 1 && evaluateAt(p, r).isZero) {
      roots.push(r);
      p = deflate(p, r);
    }
  }
  return { roots: roots.sort((a, b) => a.compare(b)), rest: p };
}

/** a = q·b + r for exact polynomials (lowest degree first). */
export function polyDivide(a, b) {
  const den = trim(b);
  let r = trim(a);
  const lead = den[den.length - 1];
  if (lead.isZero) throw new CasError('division by the zero polynomial');
  const q = new Array(Math.max(1, r.length - den.length + 1)).fill(Q.ZERO);
  while (r.length >= den.length && !(r.length === 1 && r[0].isZero)) {
    const shift = r.length - den.length;
    const c = r[r.length - 1].div(lead);
    q[shift] = c;
    r = trim(r.map((x, i) => (i >= shift && i - shift < den.length ? x.sub(c.mul(den[i - shift])) : x)));
    if (r.length - 1 < shift + den.length - 1 && r[r.length - 1].isZero) break;
    if (r.length < den.length) break;
  }
  return { q: trim(q), r };
}

/** p′ for exact coefficients. */
export const polyDerivative = (p) => (p.length <= 1 ? [Q.ZERO] : p.slice(1).map((c, i) => c.mul(Q.of(i + 1))));

export function polyMultiply(a, b) {
  const out = Array.from({ length: a.length + b.length - 1 }, () => Q.ZERO);
  a.forEach((x, i) => b.forEach((y, j) => { out[i + j] = out[i + j].add(x.mul(y)); }));
  return trim(out);
}
export const polyScale = (a, k) => a.map((x) => x.mul(k));
export const polyAdd = (a, b) => trim(Array.from({ length: Math.max(a.length, b.length) }, (_, i) => (a[i] ?? Q.ZERO).add(b[i] ?? Q.ZERO)));
const isZeroPoly = (p) => p.every((c) => c.isZero);
const monic = (p) => polyScale(p, p[p.length - 1].inv());

/** The common factor of two polynomials, its leading coefficient 1. */
function polyGcd(a, b) {
  [a, b] = [trim(a), trim(b)];
  while (!isZeroPoly(b)) [a, b] = [b, polyDivide(a, b).r];
  return monic(a);
}

/** The polynomial h with a·h = 1 (mod m), for a and m with no common factor. */
export function polyInverse(a, m) {
  let [r0, r1] = [trim(m), polyDivide(a, m).r];
  let [t0, t1] = [[Q.ZERO], [Q.ONE]];
  while (r1.length > 1) {
    const { q, r } = polyDivide(r0, r1);
    [r0, r1, t0, t1] = [r1, r, t1, polyAdd(t0, polyScale(polyMultiply(q, t1), Q.MINUS_ONE))];
  }
  if (r1[0].isZero) throw new CasError('the polynomials share a factor');
  return polyDivide(polyScale(t1, r1[0].inv()), m).r;
}

/**
 * A polynomial with exact coefficients as lead·∏ pⁿ, each p with leading coefficient 1: linear factors, quadratic
 * ones with no rational root (x⁴ + 4 is (x² - 2x + 2)(x² + 2x + 2)), and what is left with neither.
 */
export function factorOverQ(cs) {
  const whole = trim(cs);
  const lead = whole[whole.length - 1];
  const factors = [];
  // Yun: the part of each multiplicity on its own
  const p = monic(whole);
  let shared = p.length > 1 ? polyGcd(p, polyDerivative(p)) : [Q.ONE];
  let once = polyDivide(p, shared).q;
  for (let n = 1; once.length > 1; n++) {
    const next = polyGcd(once, shared);
    const here = polyDivide(once, next).q;
    if (here.length > 1) {
      const { roots, rest } = rationalRoots(here);
      for (const r of roots) factors.push({ p: [r.neg(), Q.ONE], n });
      if (rest.length > 1) for (const f of quadraticFactors(monic(rest))) factors.push({ p: f, n });
    }
    once = next;
    shared = polyDivide(shared, next).q;
  }
  return { lead, factors };
}

const MAX_TRIES = 4000;
/** The factors of a polynomial with no rational roots: its quadratic factors with rational coefficients, and the rest. */
function quadraticFactors(p) {
  const out = [];
  let rest = p;
  while (rest.length > 4) {
    const f = quadraticFactor(rest);
    if (!f) break;
    out.push(f);
    rest = polyDivide(rest, f).q;
  }
  return rest.length > 1 ? [...out, rest] : out;
}

/** One factor lx² + mx + c (Kronecker): with whole coefficients, l, c and its values at ±1 divide the polynomial's. */
function quadraticFactor(p) {
  const lcm = p.reduce((l, c) => (l * c.d) / gcd(l, c.d), 1n);
  const ints = p.map((c) => (c.n * lcm) / c.d);
  const at = (x) => ints.reduceRight((all, c) => all * x + c, 0n);
  const [plus, minus] = [at(1n), at(-1n)];
  const [cs, ls, ps] = [divisors(ints[0]), divisors(ints[ints.length - 1]), divisors(plus)];
  if (!cs || !ls || !ps || !minus || cs.length * ls.length * ps.length * 4 > MAX_TRIES) return null;
  const signed = (list) => list.flatMap((d) => [d, -d]);
  for (const l of ls) for (const c of signed(cs)) for (const value of signed(ps)) {
    const m = value - l - c;
    if (l - m + c === 0n || minus % (l - m + c)) continue;
    const f = [new Q(c, l), new Q(m, l), Q.ONE];
    if (isZeroPoly(polyDivide(p, f).r)) return f;
  }
  return null;
}

/**
 * The real roots of a polynomial with exact coefficients, each once and in order, by Sturm's theorem: one interval
 * [lo, hi] for each, with nothing else in it (lo = hi: the root itself), narrowed by halving until `enough(lo, hi)`.
 */
export function realRoots(cs, enough = () => true) {
  const p = trim(cs);
  if (p.length < 2) return [];
  // whole coefficients (a positive multiple), so a sign at m/2ᵏ is worked out in whole numbers
  const whole = (q) => {
    const lcm = q.reduce((l, c) => (l * c.d) / gcd(l, c.d), 1n);
    const ints = q.map((c) => (c.n * lcm) / c.d);
    const g = ints.reduce((a, c) => gcd(a, c), 0n) || 1n;
    return ints.map((c) => c / g);
  };
  const signAt = (ints, x) => {
    let all = 0n, power = 1n;
    for (let i = ints.length - 1; i >= 0; i--) { all = all * x.n + ints[i] * power; power *= x.d; }
    return all > 0n ? 1 : all < 0n ? -1 : 0;
  };
  const once = polyDivide(p, polyGcd(p, polyDerivative(p))).q;
  const chain = [once, polyDerivative(once)];
  while (chain.at(-1).length > 1) {
    const { r } = polyDivide(chain.at(-2), chain.at(-1));
    if (isZeroPoly(r)) break;
    chain.push(whole(r).map((c) => new Q(-c)));
  }
  const ints = chain.map(whole);
  const changes = (x) => {
    let n = 0, last = 0;
    for (const q of ints) { const s = signAt(q, x); if (s && last && s !== last) n++; if (s) last = s; }
    return n;
  };
  const lead = once[once.length - 1];
  const size = once.reduce((m, c) => { const a = c.div(lead).abs(); return a.compare(m) > 0 ? a : m; }, Q.ZERO).add(Q.ONE);
  let bound = 1n;
  while (new Q(bound).compare(size) < 0) bound *= 2n;
  const out = [];
  // the roots in (lo, hi]
  const look = (lo, hi, before, after) => {
    if (before === after) return;
    const [l, h] = [signAt(ints[0], lo), signAt(ints[0], hi)];
    if (before - after === 1 && h === 0) { out.push([hi, hi]); return; }
    if (before - after === 1 && l !== 0) {
      while (!enough(lo, hi)) {
        const mid = lo.add(hi).mul(Q.HALF);
        const s = signAt(ints[0], mid);
        if (s === 0) { out.push([mid, mid]); return; }
        if (s === l) lo = mid; else hi = mid;
      }
      out.push([lo, hi]);
      return;
    }
    const mid = lo.add(hi).mul(Q.HALF);
    const at = changes(mid);
    look(lo, mid, before, at);
    look(mid, hi, at, after);
  };
  const [lo, hi] = [new Q(-bound), new Q(bound)];
  look(lo, hi, changes(lo), changes(hi));
  return out;
}

// ---- factoring ---------------------------------------------------------------------------------

/**
 * Factored form, held (not put back into normal form, which would multiply a
 * number back into a sum): { coef: Q, factors: [{ base, exp }], notes } with
 * notes saying what was done, for the steps. `kernels`: e^(2x) - 1 is factored too, as a polynomial in e^x (and
 * sin(x)² - 1 in sin(x), x - 1 in √x when there is a √x).
 */
export function factorForm(x, kernels = false) {
  if (x.k === 'num') return { coef: x.q, factors: [], notes: [] };
  if (x.k === 'atom') return { coef: Q.ONE, factors: [{ base: x, exp: ONE }], notes: [] };
  if (x.k === 'mul') {
    let coef = x.c;
    const factors = [];
    const notes = [];
    for (const f of x.fs) {
      if (f.b.k === 'add' && isN(f.e) && f.e.q.isInteger) {
        const inner = factorForm(f.b, kernels);
        coef = coef.mul(inner.coef.pow(f.e.q.n));
        for (const g of inner.factors) factors.push({ base: g.base, exp: mul([g.exp, f.e]) });
        notes.push(...inner.notes);
      } else factors.push({ base: f.b, exp: f.e });
    }
    return mergeFactors(coef, factors, notes);
  }
  return factorSum(x, kernels);
}

export function mergeFactors(coef, factors, notes) {
  const by = new Map();
  for (const f of factors) {
    const k = keyOf(f.base);
    const g = by.get(k);
    if (g) g.exp = add([g.exp, f.exp]);
    else by.set(k, { ...f });
  }
  const list = [...by.values()].filter((f) => !(isN(f.exp) && f.exp.q.isZero));
  return { coef, factors: list, notes };
}

/** The leading term's coefficient sign, so (1 - x) is written -(x - 1). */
const leadingSign = (s) => splitCoef(termsOf(s)[0]).coef.sign;

function factorSum(s, kernels) {
  const terms = termsOf(s);
  const notes = [];
  // 1. what every term shares: a number and powers of the same bases
  const parts = terms.map((t) => {
    const { coef, rest } = splitCoef(t);
    return { coef, fs: rest ? factorsOf(rest).map(asFactor) : [] };
  });
  const num = parts.reduce((g, p) => ({ n: gcd(g.n, p.coef.n), d: (g.d * p.coef.d) / gcd(g.d, p.coef.d) }), { n: 0n, d: 1n });
  let common = new Q(num.n || 1n, num.d);
  if (leadingSign(s) < 0) common = common.neg();
  const shared = [];
  for (const f of parts[0].fs) {
    // a power with a symbolic exponent (e^x, 2^(x + 1)) is shared when every term has it with that same exponent
    if (!isN(f.e)) {
      const k = keyOf(f.b), ke = keyOf(f.e);
      if (parts.slice(1).every((p) => p.fs.some((h) => keyOf(h.b) === k && keyOf(h.e) === ke))) shared.push({ base: f.b, exp: f.e });
      continue;
    }
    if (f.e.q.sign <= 0) continue;
    let min = f.e.q;
    const k = keyOf(f.b);
    let everywhere = true;
    for (const p of parts.slice(1)) {
      const g = p.fs.find((h) => keyOf(h.b) === k && isN(h.e) && h.e.q.sign > 0);
      if (!g) { everywhere = false; break; }
      if (g.e.q.compare(min) < 0) min = g.e.q;
    }
    if (everywhere) shared.push({ base: f.b, exp: N(min) });
  }
  let rest = s;
  if (!common.isOne || shared.length) {
    const divisor = mul([N(common), ...shared.map((f) => powFactor(f.base, f.exp))]);
    // divided by one factor at a time: -(x + 1) is held as -x - 1, which cancels nothing in (x + 1)²
    const over = [N(Q.ONE.div(common)), ...shared.map((f) => powFactor(f.base, neg(f.exp)))];
    rest = add(terms.map((t) => mul([t, ...over])));
    notes.push({ id: 'factor.common', values: { common: divisor }, took: { coef: common, shared, rest } });
  }
  // dividing can collapse the sum (x(2x + 3) - x² over -x is x - (2x + 3) = -x - 3): what is left is then
  // factored from the start, so its own sign and common factors come out too (x(x + 3), not -x(-x - 3))
  const again = rest.k === 'add' && keyOf(rest) !== keyOf(s);
  const tail = rest.k !== 'add' ? factorForm(rest, kernels) : again ? factorSum(rest, kernels) : factorPolynomial(rest, notes, kernels);
  if (again && notes.length) {   // one note for all that came out: x, not -x and then -1
    const more = tail.notes.findIndex((n) => n.id === 'factor.common');
    if (more >= 0) {
      const [{ values, took }] = tail.notes.splice(more, 1);
      notes[0].values.common = mul([notes[0].values.common, values.common]);
      notes[0].took = { coef: common.mul(took.coef), shared: [...shared, ...took.shared], rest: took.rest };
    }
  }
  return mergeFactors(common.mul(tail.coef), [...shared, ...tail.factors], [...notes, ...tail.notes.filter((n) => !notes.includes(n))]);
}

const asFactor = (f) => (f.k === 'mul' && f.c.isOne && f.fs.length === 1 ? { b: f.fs[0].b, e: f.fs[0].e } : { b: f, e: ONE });

const symbolsOf = (x) => freeSymbols(display(x));

/** A sum with nothing in common left: rational roots in one variable, a difference of squares/cubes, or factors in several letters. */
function factorPolynomial(s, notes, kernels) {
  const vars = [...symbolsOf(s)];
  for (const v of vars) {
    const cs = rationalCoefficients(coefficients(s, v));
    if (!cs || cs.length < 3) continue;
    if (vars.length !== 1) break;
    const { roots, rest } = rationalRoots(cs);
    if (!roots.length) break;
    // v - p/q → (q v - p), whole numbers, so the factors read (2x - 1)
    const factors = [];
    let coef = rest[rest.length - 1] ?? Q.ONE;
    const restMonic = rest.map((c) => c.div(coef));
    // (x - 1)(x + 1), (x - 2)(x - 3): smaller roots first, a positive one before its negative
    const ordered = [...roots].sort((a, b) => a.abs().compare(b.abs()) || b.sign - a.sign);
    for (const r of ordered) {
      const base = fromCoefficients([new Q(-r.n), new Q(r.d)], v);
      factors.push({ base, exp: ONE });
      coef = coef.div(new Q(r.d));
      notes.push({ id: 'factor.root', values: { root: N(r), factor: base } });
    }
    if (restMonic.length > 1) {
      // make the leftover's coefficients whole, and move the number out
      const lcm = restMonic.reduce((l, c) => (l * c.d) / gcd(l, c.d), 1n);
      const whole = restMonic.map((c) => c.mul(new Q(lcm)));
      const g = whole.reduce((acc, c) => gcd(acc, c.n), 0n) || 1n;
      coef = coef.mul(new Q(g, lcm));
      const left = fromCoefficients(whole.map((c) => c.div(new Q(g))), v);
      const more = whole.length > 4 ? factorLetters(left) : null;   // x⁶ - 1 = (x - 1)(x + 1)(x² - x + 1)(x² + x + 1)
      if (more) coef = coef.mul(more.coef);
      factors.push(...(more?.factors ?? [left]).map((base) => ({ base, exp: ONE })));
    }
    return mergeFactors(coef, factors, []);
  }
  // a² - b², a³ ± b³ (in any variables)
  const two = termsOf(s);
  if (two.length === 2) {
    const [a, b] = two;
    for (const n of [2, 3]) {
      const ra = nthRootOf(a, n);
      const rb = nthRootOf(neg(b), n);
      const rbPlus = n === 3 ? nthRootOf(b, n) : null;
      if (ra && rb && n === 2) {
        notes.push({ id: 'factor.squares', values: { a: ra, b: rb } });
        const f1 = factorForm(add([ra, neg(rb)]), kernels);
        const f2 = factorForm(add([ra, rb]), kernels);
        return mergeFactors(f1.coef.mul(f2.coef), [...f1.factors, ...f2.factors], [...f1.notes, ...f2.notes]);
      }
      if (n === 3 && ra && (rb || rbPlus)) {
        const r = rb ?? rbPlus;
        const sign = rb ? -1 : 1;   // a³ - b³ = (a - b)(a² + ab + b²); a³ + b³ = (a + b)(a² - ab + b²)
        notes.push({ id: sign < 0 ? 'factor.cubes-difference' : 'factor.cubes-sum', values: { a: ra, b: r } });
        const lin = sign < 0 ? add([ra, neg(r)]) : add([ra, r]);
        const quad = add([pow(ra, N(Q.of(2))), sign < 0 ? mul([ra, r]) : neg(mul([ra, r])), pow(r, N(Q.of(2)))]);
        const f1 = factorForm(lin);
        return mergeFactors(f1.coef, [...f1.factors, { base: quad, exp: ONE }], f1.notes);
      }
    }
  }
  const several = factorLetters(s, { kernels });
  if (several) {
    notes.push(...several.how.map(({ id, ...values }) => ({ id: `factor.${id}`, values })));
    return mergeFactors(several.coef, several.factors.map((base) => ({ base, exp: ONE })), []);
  }
  return { coef: Q.ONE, factors: [{ base: s, exp: ONE }], notes: [] };
}

/** x^(1/n) when x is a perfect n-th power term (4x² → 2x), else null. */
export function nthRootOf(x, n) {
  const { coef, rest } = splitCoef(x);
  if (coef.sign < 0) return null;
  const top = exactRootQ(coef, n);
  if (!top) return null;
  const parts = [N(top)];
  for (const f of rest ? factorsOf(rest).map(asFactor) : []) {
    if (!isN(f.e)) return null;
    const e = f.e.q.div(Q.of(n));
    if (!e.isInteger) return null;
    parts.push(powFactor(f.b, N(e)));
  }
  return mul(parts);
}

export function exactRootQ(q, n) {
  const r = (x) => {
    if (x < 0n) return null;
    let lo = 0n;
    let hi = 1n;
    while (hi ** BigInt(n) <= x) hi *= 2n;
    while (lo < hi - 1n) {
      const mid = (lo + hi) / 2n;
      if (mid ** BigInt(n) <= x) lo = mid;
      else hi = mid;
    }
    return lo ** BigInt(n) === x ? lo : null;
  };
  const a = r(q.n);
  const b = r(q.d);
  return a !== null && b !== null ? new Q(a, b) : null;
}

/** A factored form drawn as is: 2(x - 1)(x + 1), -(x - 1), (x + 1)²/3. */
export function drawFactored({ coef, factors }) {
  const top = [];
  const bottom = [];
  for (const f of factors) {
    const negative = isN(f.exp) && f.exp.q.sign < 0;
    const e = negative ? N(f.exp.q.neg()) : f.exp;
    const node = f.held ?? display(powFactor(f.base, e));   // `held`: a base written another way (factoring.js)
    (negative ? bottom : top).push(node);
  }
  const product = (nodes) => nodes.reduce((acc, n) => (acc ? op('*', [acc, n]) : n), null);
  const n = coef.n < 0n ? -coef.n : coef.n;
  let numer = top.length ? product(n === 1n ? top : [display(N(new Q(n))), ...top]) : display(N(new Q(n)));
  if (coef.n < 0n) numer = op('neg', [numer]);
  if (coef.d !== 1n) bottom.unshift(display(N(new Q(coef.d))));
  return bottom.length ? op('/', [numer, product(bottom)]) : numer;
}

// ---- fractions -------------------------------------------------------------------------------

/** Split into numerator and denominator (factors with negative exponents go below). */
export function numerDenom(x) {
  if (x.k !== 'mul') return { num: x, den: ONE };
  const top = [N(new Q(x.c.n))];
  const bottom = [N(new Q(x.c.d))];
  for (const f of x.fs) {
    if (isN(f.e) && f.e.q.sign < 0) bottom.push(powFactor(f.b, N(f.e.q.neg())));
    else top.push(powFactor(f.b, f.e));
  }
  return { num: mul(top), den: mul(bottom) };
}

/**
 * A term as one fraction, fractions inside its sums too: (1 + 1/x)/(1 - 1/x) is ((x + 1)/x) / ((x - 1)/x),
 * so num (x + 1)·x and den x·(x - 1), for cancel to finish.
 */
function fractionOf(x) {
  if (x.k !== 'mul' || !x.fs.some((f) => f.b.k === 'add' && isN(f.e) && f.e.q.isInteger)) return numerDenom(x);
  const top = [N(new Q(x.c.n))];
  const bottom = [N(new Q(x.c.d))];
  for (const f of x.fs) {
    const below = isN(f.e) && f.e.q.sign < 0;
    const e = below ? N(f.e.q.neg()) : f.e;
    const inner = f.b.k === 'add' && isN(f.e) && f.e.q.isInteger ? together(f.b) : null;
    if (inner && !(isN(inner.den) && inner.den.q.isOne)) {
      (below ? bottom : top).push(powFactor(inner.num, e));
      (below ? top : bottom).push(powFactor(inner.den, e));
    } else (below ? bottom : top).push(powFactor(f.b, e));
  }
  return { num: mul(top), den: mul(bottom) };
}

/** One fraction over a common denominator: 1/x + 1/y → (x + y)/(x y). Held as num/den. */
export function together(x) {
  if (x.k !== 'add') return fractionOf(x);
  const parts = termsOf(x).map(fractionOf);
  // least common denominator: each base with its largest power
  const lcd = new Map();
  let lcdCoef = 1n;
  for (const p of parts) {
    const { coef, rest } = splitCoef(p.den);
    lcdCoef = (lcdCoef * coef.n) / gcd(lcdCoef, coef.n);
    for (const f of rest ? factorsOf(rest).map(asFactor) : []) {
      const k = keyOf(f.b);
      const g = lcd.get(k);
      if (!g || (isN(f.e) && isN(g.e) && f.e.q.compare(g.e.q) > 0)) lcd.set(k, f);
    }
  }
  const den = mul([N(new Q(lcdCoef)), ...[...lcd.values()].map((f) => powFactor(f.b, f.e))]);
  if (isN(den) && den.q.isOne) return { num: x, den: ONE };
  const num = expand(add(parts.map((p) => mul([p.num, den, pow(p.den, N(Q.MINUS_ONE))]))));
  return { num, den };
}

/** The roots of what is in some forms, for x - 1 over √x - 1 to be factored in √x: a base's key → 2 for its √, 3 for its ∛ (6 for both). */
function rootsIn(list) {
  const out = new Map();
  for (const x of list) for (const t of termsOf(x)) for (const f of factorsOf(splitCoef(t).rest ?? ONE).map(asFactor)) {
    for (const g of f.b.k === 'add' ? termsOf(f.b).flatMap((s) => factorsOf(splitCoef(s).rest ?? ONE)).map(asFactor) : [f]) {
      if (!isN(g.e) || g.e.q.isInteger || isN(g.b)) continue;
      const k = keyOf(g.b);
      const d = out.get(k) ?? 1n;
      out.set(k, (d * g.e.q.d) / gcd(d, g.e.q.d));
    }
  }
  return out;
}

/**
 * A fraction with common factors canceled: (x² - 1)/(x - 1) → x + 1.
 * Returns the held factored form (and notes), or null when nothing cancels.
 */
export function cancel(x, kernels = false) {
  const { num, den } = together(x);
  if (kernels) kernels = rootsIn([num, den]);
  if (isN(den) && den.q.isOne) return null;
  const b = factorForm(den, kernels);
  const over = (a) => {
    const keysA = new Set(a.factors.map((f) => keyOf(f.base)));
    const shared = b.factors.filter((f) => keysA.has(keyOf(f.base)));
    const factors = [...a.factors, ...b.factors.map((f) => ({ base: f.base, exp: neg(f.exp) }))];
    const merged = mergeFactors(a.coef.div(b.coef), factors, [...a.notes, ...b.notes]);
    return { ...merged, canceled: shared.map((f) => f.base) };
  };
  const held = over(factorForm(num, kernels));
  // a top with brackets among its terms, (2x + 3)² - 2x² - 6x: multiplied out and collected, when that is shorter
  const open = num.k === 'add' ? expand(num) : num;
  if (keyOf(open) === keyOf(num)) return held;
  const opened = over(factorForm(open, kernels));
  return nodeCount(drawFactored(opened)) < nodeCount(drawFactored(held)) ? opened : held;
}
