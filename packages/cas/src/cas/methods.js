// More ways to integrate, tried by integrate.js when its rules, simple fractions and substitutions don't fit.
// Each returns { node, steps }, or null when the integrand is not its shape:
//
//   trigPowers       products of powers of sin, cos, tan, sec, csc, cot: a substitution for an odd power (or an even
//                    power of sec), power reduction for even ones, sin² + cos² = 1 for the rest
//   trigSum          sines and cosines of different angles multiplied: a sum of single ones
//   partialFractions any fraction of polynomials whose bottom factors into linear and quadratic factors, repeated too
//   rootOfQuadratic  xᵐ·√(ax² + bx + c)ⁿ: complete the square, then x = a sin θ, a tan θ or a sec θ
//   exponentials     a fraction in e^x: u = e^x
//   roots            fractions in √x, ∛(2x + 1) …: u is the root
//   sineOfLog        sin(ln x): u = ln x, x = e^u
//   conjugate        1/(1 + cos x): times (1 − cos x)/(1 − cos x)
//   halfAngle        any fraction in sin x and cos x: t = tan x where that is enough, else t = tan(x/2)
//
// integrate.js holds what each returns to plain numbers (kernels.js, isAntiderivative) before it is used.

import { op, sym, isOp, walk, exactNum, nodeCount } from '../expr.js';
import { N, isN, add, mul, neg, pow, canon, display, normal, freeSymbols, factorsOf, termsOf, powFactor, Q, CasError } from './form.js';
import {
  expand, coefficients, mentions, together, cancel, drawFactored, rationalCoefficients, fromCoefficients,
  polyDivide, polyMultiply, polyScale, polyAdd, polyInverse, factorOverQ,
} from './poly.js';
import { exponentialsIn, build, replaceAll, lift } from './kernels.js';
import { toSinCos } from './trig.js';

const ONE = N(Q.ONE);
const TWO = Q.of(2);
const integral = (f, v) => op('int', [f, typeof v === 'string' ? sym(v) : v]);
const letterFor = (v) => (v === 'u' ? 't' : 'u');

/** The factors of a form as bases and exponents, { b, e }; its number, when it isn't 1, is one of them. */
const powersOf = (x) => factorsOf(x).map((f) => (f.k === 'mul' && f.c.isOne && f.fs.length === 1 ? f.fs[0] : { b: f, e: ONE }));
const wholeExponent = (e) => (isN(e) && e.q.isInteger && Math.abs(Number(e.q.n)) <= 1000 ? Number(e.q.n) : null);
/** The function (sin x …) a base is, or null. */
const functionOf = (b) => (b.k === 'atom' && isOp(b.node) ? b.node : null);

/**
 * ∫ g dv with u = inside, where the integral in u is a sum of powers of u: the substitution, the powers integrated,
 * and inside put back, each on its own line. terms: [power, coefficient]; inU: how the integrand in u is first written.
 */
export function inPowers(cas, node, v, { inside, du, terms, inU }) {
  const U = sym(letterFor(v));
  const sum = (part) => normal(terms.map(part).reduce((all, t) => op('+', [all, t])));
  const written = normal(integral(inU ?? sum(([d, c]) => build('c u n ^ *', { c, u: U, n: d })), U));
  const powers = (z) => sum(([d, c]) => (d === -1 ? build('c z abs ln *', { c, z }) : build('c z n ^ * n /', { c, z, n: d + 1 })));
  const done = powers(U);
  const result = powers(inside);
  return {
    node: result,
    steps: [
      cas.step('integrate.u-substitution', 'Substitute', ['substitute'], node, written, { u: U, inside, du, v }),
      cas.step('integrate.term-by-term', 'Term by term', ['rewrite'], written, done, { u: U }, terms.some(([d]) => d === -1) ? 'integrate.term-by-term.log' : undefined),
      cas.step('integrate.back', 'Back to ' + v, ['substitute'], done, result, { u: U, inside }),
    ],
  };
}

const binomial = (n) => { const row = [1n]; for (let k = 0; k < n; k++) row.push((row[k] * BigInt(n - k)) / BigInt(k + 1)); return row; };
/** scale·(1 + sign·u²)ᵏ·uᵐ as [power, coefficient] pairs. */
const squarePowers = (sign, k, m, scale = 1) => binomial(k).map((c, i) => [m + 2 * i, Q.of(c).mul(Q.of(sign < 0 && i % 2 ? -scale : scale))]);

// ---- powers of trig functions ------------------------------------------------------------------

const IN_SIN_COS = { sin: [1, 0], cos: [0, 1], tan: [1, -1], cot: [-1, 1], sec: [0, -1], csc: [-1, 0] };
const MAX_TRIG_POWER = 100;

/** Powers of trig functions of v alone, multiplied: { sin: 2, sec: 3 }, or null. */
function trigExponents(x, v) {
  const out = {};
  for (const { b, e } of powersOf(x)) {
    const f = functionOf(b);
    const n = wholeExponent(e);
    if (n === null || !f || !IN_SIN_COS[f.op] || f.args[0].s !== v) return null;
    out[f.op] = (out[f.op] ?? 0) + n;
  }
  return Object.keys(out).length ? out : null;
}

const expanded = (n) => display(expand(canon(n)));

export function trigPowers(cas, node, v) {
  const [g, w] = node.args;
  const powers = trigExponents(canon(g), v);
  if (!powers) return null;
  const names = Object.keys(powers);
  const x = sym(v);
  const f = (name) => op(name, [x]);
  let [m, n] = [0, 0];   // sinᵐ·cosⁿ
  for (const name of names) { m += IN_SIN_COS[name][0] * powers[name]; n += IN_SIN_COS[name][1] * powers[name]; }
  if (Math.abs(m) + Math.abs(n) > MAX_TRIG_POWER) throw new CasError(`powers this high (${Math.abs(m) + Math.abs(n)}) are not integrated here`);
  const rewritten = (integrand, identity) => {
    const next = normal(integral(integrand, w));
    return { node: next, steps: [cas.step('integrate.trig-identity', 'A trig identity', ['rewrite'], node, next, { identity })] };
  };
  const reduced = (next, base, k) => ({ node: next, steps: [cas.step('integrate.reduction', 'Reduction formula', ['rewrite'], node, next, { f: base, n: exactNum(String(k)) })] });

  // tan and sec (or cot and csc) as they are written
  for (const [T, S, co, against, sign] of [['tan', 'sec', 'cos', ['sin', 'cot', 'csc'], 1], ['cot', 'csc', 'sin', ['cos', 'tan', 'sec'], -1]]) {
    if (!names.includes(T) || names.some((name) => against.includes(name))) continue;
    const t = powers[T];
    const s = (powers[S] ?? 0) - (powers[co] ?? 0);
    const identity = T === 'tan' ? 'tan² = sec² - 1' : 'cot² = csc² - 1';
    if (s === 0) {
      if (t === 2) return rewritten(build('s 2 ^ 1 -', { s: f(S) }), identity);
      if (t < 2) break;
      // ∫ tanᵗ = tanᵗ⁻¹/(t − 1) − ∫ tanᵗ⁻²; ∫ cotᵗ = −cotᵗ⁻¹/(t − 1) − ∫ cotᵗ⁻²
      const first = build('f n ^ n /', { f: f(T), n: t - 1 });
      return reduced(normal(op('-', [sign > 0 ? first : op('neg', [first]), integral(build('f n ^', { f: f(T), n: t - 2 }), w)])), f(T), t);
    }
    if (s > 0 && s % 2 === 0) {
      // d(tan) = sec²: the other secs in tan (sec² = 1 + tan²)
      const terms = squarePowers(1, s / 2 - 1, t, sign);
      return inPowers(cas, node, v, { inside: f(T), du: normal(build(sign > 0 ? 's 2 ^' : 's 2 ^ neg', { s: f(S) })), terms });
    }
    if (t > 0 && t % 2) {
      // d(sec) = sec tan: the other tans in sec
      const k = (t - 1) / 2;
      const terms = squarePowers(-1, k, s - 1, sign * (k % 2 ? -1 : 1));
      return inPowers(cas, node, v, { inside: f(S), du: normal(build(sign > 0 ? 's t *' : 's t * neg', { s: f(S), t: f(T) })), terms });
    }
    if (t > 0 && s > 0) return rewritten(expanded(build('s 2 ^ 1 - k ^ s n ^ *', { s: f(S), k: t / 2, n: s })), identity);
  }

  const plain = names.every((name) => name === 'sin' || name === 'cos');
  if (plain && (m === 1 || n === 1)) return null;   // a plain substitution does it
  const odd = (k) => k > 0 && k % 2 === 1;
  if (odd(m) && !(odd(n) && n < m)) return inPowers(cas, node, v, { inside: f('cos'), du: op('neg', [f('sin')]), terms: squarePowers(-1, (m - 1) / 2, n, -1) });
  if (odd(n)) return inPowers(cas, node, v, { inside: f('sin'), du: f('cos'), terms: squarePowers(-1, (n - 1) / 2, m) });
  if (m >= 0 && n >= 0) return m + n >= 4 ? powerReduction(cas, node, v, m, n) : m + n > 0 && !plain ? rewritten(build('s m ^ c n ^ *', { s: f('sin'), c: f('cos'), m, n }), 'tan = sin/cos') : null;
  if ((m + n) % 2 === 0 && m + n <= -2) {
    // sinᵐ cosⁿ dx = tanᵐ (1 + tan²)ᵏ d(tan x), k = −(m + n)/2 − 1 (with cot when there is no cos)
    const k = -(m + n) / 2 - 1;
    if (n === 0) return inPowers(cas, node, v, { inside: f('cot'), du: normal(build('1 s 2 ^ / neg', { s: f('sin') })), terms: squarePowers(1, k, 0, -1) });
    return inPowers(cas, node, v, { inside: f('tan'), du: normal(build('1 c 2 ^ /', { c: f('cos') })), terms: squarePowers(1, k, m) });
  }
  // sin² above a cos: in cos alone; cos² above a sin: in sin alone
  if (m > 0) return rewritten(expanded(build('1 c 2 ^ - k ^ c n ^ *', { c: f('cos'), k: m / 2, n })), 'sin² = 1 - cos²');
  if (n > 0) return rewritten(expanded(build('1 s 2 ^ - k ^ s m ^ *', { s: f('sin'), k: n / 2, m })), 'cos² = 1 - sin²');
  if (m && n) return rewritten(build('s a ^ c n ^ * s m ^ c b ^ * +', { s: f('sin'), c: f('cos'), a: m + 2, b: n + 2, m, n }), 'sin² + cos² = 1');
  // 1/cosᵏ, 1/sinᵏ, k odd: ∫ 1/cosᵏ = sin/((k − 1)·cosᵏ⁻¹) + (k − 2)/(k − 1)·∫ 1/cosᵏ⁻²
  const [base, other, k] = n ? [f('cos'), f('sin'), -n] : [f('sin'), op('neg', [f('cos')]), -m];
  if (k < 3) return null;
  return reduced(normal(build('o a b a ^ * / d a / 1 b d ^ / w int * +', { o: other, a: k - 1, b: base, d: k - 2, w })), normal(build('1 b /', { b: base })), k);
}

/** sinᵐ·cosⁿ, both even: sin² = (1 − cos 2x)/2 and cos² = (1 + cos 2x)/2, until only first powers are left. */
function powerReduction(cas, node, v, m, n) {
  if (m + n > 40) throw new CasError(`powers this high (${m + n}) are not integrated here`);
  const w = node.args[1];
  const double = normal(op('*', [exactNum('2'), sym(v)]));
  const halved = normal(integral(build('1 c - 2 / m ^ 1 c + 2 / n ^ *', { c: op('cos', [double]), m: m / 2, n: n / 2 }), w));
  const sum = normal(integral(waves([{ name: 'sin', rate: Q.ONE, n: m }, { name: 'cos', rate: Q.ONE, n }], v), w));
  return {
    node: sum,
    steps: [
      cas.step('integrate.power-reduction', 'Power reduction', ['rewrite'], node, halved, { v, double }),
      cas.step('integrate.multiple-angles', 'Only first powers', ['rewrite'], halved, sum, { v }),
    ],
  };
}

/** A product of powers of sin(rate·v) and cos(rate·v), as a sum of single sines and cosines. */
function waves(factors, v) {
  // a sum of e^(i·rate·v), kept as rate → its complex coefficient
  let sum = new Map([['0', { r: Q.ZERO, re: Q.ONE, im: Q.ZERO }]]);
  const half = Q.HALF;
  for (const { name, rate, n } of factors) {
    for (let i = 0; i < n; i++) {
      const next = new Map();
      const put = (r, re, im) => { const k = r.toString(); const at = next.get(k); next.set(k, at ? { r, re: at.re.add(re), im: at.im.add(im) } : { r, re, im }); };
      for (const { r, re, im } of sum.values()) {
        // cos = (e⁺ + e⁻)/2, sin = −i(e⁺ − e⁻)/2
        if (name === 'cos') { put(r.add(rate), re.mul(half), im.mul(half)); put(r.sub(rate), re.mul(half), im.mul(half)); }
        else { put(r.add(rate), im.mul(half), re.mul(half).neg()); put(r.sub(rate), im.mul(half).neg(), re.mul(half)); }
      }
      sum = next;
      if (sum.size > 200) throw new CasError('too many terms');
    }
  }
  const parts = [];
  for (const { r, re, im } of sum.values()) {
    if (r.sign < 0) continue;   // e^(−i…) goes with e^(i…): 2·re·cos − 2·im·sin
    if (r.isZero) { parts.push(N(re)); continue; }
    const angle = display(mul([N(r), canon(sym(v))]));
    parts.push(mul([N(re.mul(TWO)), canon(op('cos', [angle]))]), mul([N(im.mul(TWO).neg()), canon(op('sin', [angle]))]));
  }
  return display(add(parts));
}

/** Sines and cosines of different angles multiplied (and e^x or a polynomial beside them): a sum of single ones. */
export function trigSum(cas, node, v) {
  const [g, w] = node.args;
  const factors = [];
  const others = [];
  for (const { b, e } of powersOf(canon(g))) {
    const f = functionOf(b);
    const n = wholeExponent(e);
    const cs = f && (f.op === 'sin' || f.op === 'cos') && n > 0 ? rationalCoefficients(coefficients(canon(f.args[0]), v)) : null;
    if (cs && cs.length === 2 && cs[0].isZero) factors.push({ name: f.op, rate: cs[1], n });
    else others.push(powFactor(b, e));
  }
  const count = factors.reduce((all, f) => all + f.n, 0);
  if (count < 2 || count > 40) return null;
  const linearPower = (o) => { const n = display(o); return isOp(n) && n.op === '^' && !freeSymbols(n.args[0]).has(v) && coefficients(canon(n.args[1]), v); };
  if (others.some((o) => mentions(o, v) && !coefficients(o, v) && !linearPower(o))) return null;
  const sum = canon(waves(factors, v));
  const next = normal(integral(display(add(termsOf(sum).map((t) => mul([...others, t])))), w));
  if (next.s === node.s) return null;
  return { node: next, steps: [cas.step('integrate.product-to-sum', 'Product to sum', ['rewrite'], node, next, { v })] };
}

/** Whatever is free of v in a product, √3 or ln 2 or a letter: out of the integral, below the fraction line too. */
export function constantOut(cas, node, v) {
  const [g, w] = node.args;
  const fs = factorsOf(canon(g));
  const constants = fs.filter((f) => !mentions(f, v));
  if (!constants.length || constants.length === fs.length) return null;
  const c = display(mul(constants));
  const next = op('*', [c, integral(display(mul(fs.filter((f) => !constants.includes(f)))), w)]);
  return { node: next, steps: [cas.step('integrate.constant', 'Take the number out', ['split', 'minor'], node, next, { c })] };
}

// ---- fractions of polynomials -------------------------------------------------------------------

/** A fraction of polynomials: simple fractions for the bottom's factors, repeated or not; and one quadratic's integral. */
export function partialFractions(cas, node, v, recur) {
  const [g, w] = node.args;
  const { num, den } = together(canon(g));
  if (!mentions(den, v)) return null;
  const p = rationalCoefficients(coefficients(num, v));
  const bottom = rationalCoefficients(coefficients(den, v));
  if (!p || !bottom || bottom.length < 3 || bottom.length > 40 || p.length >= bottom.length) return null;
  const { lead, factors } = factorOverQ(bottom);
  const top = polyScale(p, lead.inv());
  if (factors.length === 1) {
    const [{ p: only, n }] = factors;
    if (only.length === 3 && p.length < 3) return overQuadratic(cas, node, v, top, only, n);
    if (n === 1) return overQuartic(cas, node, v, top, only);
  }
  const terms = [];
  for (const { p: base, n } of factors) {
    const power = polyPower(base, n);
    const rest = polyDivide(bottom, power).q;
    // the part over baseⁿ is p·rest⁻¹ (mod baseⁿ), written in powers of base
    let part = polyDivide(polyMultiply(p, polyInverse(rest, power)), power).r;
    for (let k = n; k > 0; k--) {
      const { q: quotient, r } = polyDivide(part, base);
      if (r.some((c) => !c.isZero)) terms.push(mul([fromCoefficients(r, v), pow(fromCoefficients(base, v), N(Q.of(-k)))]));
      part = quotient;
    }
  }
  if (terms.length < 2) return null;
  const next = integral(display(add(terms)), w);
  const split = cas.step('integrate.partial-fractions', 'Partial fractions', ['partial-fractions'], node, next, {});
  if (terms.length <= 8) return { node: next, steps: [split] };
  const done = normal(display(add(terms.map((t) => canon(recur(display(t), v).node)))));
  return { node: done, steps: [split, cas.step('integrate.each-fraction', 'Each on its own', ['rewrite'], next, done, { n: exactNum(String(terms.length)) })] };
}

function polyPower(p, n) {
  let out = [Q.ONE];
  for (let i = 0; i < n; i++) out = polyMultiply(out, p);
  return out;
}

/** (Bx + C)/(x² + bx + c)ⁿ: n > 1 by the reduction formula; n = 1 with two irrational roots as logs. */
function overQuadratic(cas, node, v, [C, B = Q.ZERO], [c, b], n) {
  const w = node.args[1];
  const h = B.div(TWO);             // (Bx + C)/Q = (B/2)·Q′/Q + (C − Bb/2)/Q
  const K = C.sub(h.mul(b));
  const quad = display(fromCoefficients([c, b, Q.ONE], v));
  const slope = display(fromCoefficients([b, TWO], v));
  if (K.isZero) return inPowers(cas, node, v, { inside: quad, du: slope, terms: [[-n, h]] });   // a multiple of Q′
  const D = Q.of(4).mul(c).sub(b.mul(b));
  const middle = display(fromCoefficients([b.div(TWO), Q.ONE], v));   // x + b/2
  if (n > 1) {
    const next = normal(build('h m Q m ^ * / neg K s * m D * Q m ^ * / + K k * m D * / 1 Q m ^ / w int * +', { h, m: n - 1, Q: quad, K, s: middle, D: D.div(TWO), k: 2 * n - 3, w }));
    return { node: next, steps: [cas.step('integrate.reduction', 'Reduction formula', ['rewrite'], node, next, { f: normal(build('1 Q /', { Q: quad })), n: exactNum(String(n)) })] };
  }
  if (D.sign >= 0) return null;
  // the roots are −b/2 ± √(b²/4 − c), or in whole numbers (−b ± √(b² − 4c))/2
  const [twice, s] = b.div(TWO).isInteger ? [TWO, middle] : [Q.ONE, slope];
  const R = normal(op('sqrt', [display(N(D.neg().div(twice.mul(twice))))]));
  const next = normal(build('h Q abs ln * K t R * / s R - s R + / abs ln * +', { h, Q: quad, K, t: twice, R, s }));
  return { node: next, steps: [cas.step('integrate.irrational-roots', 'Partial fractions with roots', ['partial-fractions'], node, next, { Q: quad, R })] };
}

/** (αx² + β)/(x⁴ + bx² + c) where c is a square: x⁴ + 1 = (x² + √2 x + 1)(x² − √2 x + 1). */
function overQuartic(cas, node, v, top, p) {
  if (p.length !== 5 || !p[1].isZero || !p[3].isZero || (top[1] && !top[1].isZero) || (top[3] && !top[3].isZero)) return null;
  const root = canon(op('sqrt', [display(N(p[0]))]));
  if (!isN(root) || root.q.sign <= 0) return null;
  const [r, b] = [root.q, p[2]];
  const [square, D] = [r.mul(TWO).sub(b), r.mul(TWO).add(b)];
  if (square.sign <= 0 || D.sign <= 0) return null;
  // (Ax + B)/(x² + px + r) + (−Ax + B)/(x² − px + r), with B = β/2r, A = a/p for a = B − α/2, and K = B − Ap/2
  const B = top[0].div(r.mul(TWO));
  const a = B.mul(TWO).sub(top[2] ?? Q.ZERO).div(TWO);
  const parts = { x: sym(v), r, a, p: normal(op('sqrt', [display(N(square))])), d: normal(op('sqrt', [display(N(D))])), K: B.sub(a.div(TWO)) };
  parts.plus = normal(build('x 2 ^ p x * + r +', parts));
  parts.minus = normal(build('x 2 ^ p x * - r +', parts));
  [parts.up, parts.down] = ['2 x * p + d /', '2 x * p - d /'].map((text) => expanded(build(text, parts)));
  const next = normal(build('a 2 p * / plus ln minus ln - * 2 K * d / up arctan down arctan + * +', parts));
  return { node: next, steps: [cas.step('integrate.two-quadratics', 'Two quadratic factors', ['partial-fractions'], node, next, { Q: display(fromCoefficients(p, v)), one: parts.plus, two: parts.minus })] };
}

// ---- the square root of a quadratic -------------------------------------------------------------------

const MAX_ANSWER = 90;   // nodes: √(x² + 4x + 5)/x would come to 400
const SUBSTITUTIONS = {
  // √(c − kx²): x = a sin θ, dx = a cos θ dθ; √(c + kx²): x = a tan θ, dx = a sec²θ dθ; √(kx² − c): x = a sec θ, dx = a sec θ tan θ dθ
  sin: { root: 'cos', dx: 'c', id: 'integrate.trig-substitution', name: 'A trig substitution' },
  tan: { root: 'sec', dx: 's 2 ^', id: 'integrate.tan-substitution', name: 'A tangent substitution' },
  sec: { root: 'tan', dx: 's t *', id: 'integrate.sec-substitution', name: 'A secant substitution' },
};

/** Powers of √(ax² + bx + c) times a fraction in x, most often a power of it. */
export function rootOfQuadratic(cas, node, v, recur) {
  const [g] = node.args;
  let bracket = null;   // { b: the quadratic, n }
  const others = [];
  for (const { b, e } of powersOf(canon(g))) {
    if (!bracket && isN(e) && e.q.d === 2n) bracket = { b, n: Number(e.q.n) };
    else if (wholeExponent(e) !== null && Math.abs(wholeExponent(e)) <= 24 && (!mentions(b, v) || coefficients(b, v))) others.push({ b, e });
    else return null;
  }
  const cs = bracket && rationalCoefficients(coefficients(bracket.b, v));
  if (!cs || cs.length !== 3 || Math.abs(bracket.n) > 24) return null;
  const [c0, b, k] = cs;
  const rest = display(mul(others.map((f) => powFactor(f.b, f.e))));
  if (!b.isZero) return squareInside(cas, node, v, recur, cs, rest, bracket);
  if (c0.isZero || (c0.sign < 0 && k.sign < 0)) return null;
  const kind = k.sign < 0 ? 'sin' : c0.sign > 0 ? 'tan' : 'sec';
  const { root: rootName, dx, id, name } = SUBSTITUTIONS[kind];
  const x = sym(v);
  const theta = sym(v === 'θ' ? 'φ' : 'θ');
  const root = (n) => normal(op('sqrt', [n]));
  const R = root(display(bracket.b));               // √(…) itself
  const s = root(display(N(k.abs())));
  const r = root(display(N(c0.abs())));             // √(…) = r·cos θ, r·sec θ or r·tan θ
  const a = normal(op('/', [r, s]));                // x = a·sin θ, a·tan θ or a·sec θ
  const T = (fn) => op(fn, [theta]);
  const inTheta = replaceAll(rest, x, op('*', [a, T(kind)]));
  const integrand = inOnePair(build(`f r G * h ^ * a * ${dx} *`, { a, f: inTheta, r, G: T(rootName), h: bracket.n, c: T('cos'), s: T('sec'), t: T('tan') }), theta);
  const F = recur(integrand, theta.token);
  // back: every function of θ from the right triangle with those sides (√(kx² − c) = r·tan θ for x < 0 too, with θ past π)
  const parts = { x, R, r, s, a };
  const side = (text) => normal(build(text, parts));
  const sides = {
    sin: { sin: side('x a /'), cos: side('R r /'), tan: side('s x * R /') },
    tan: { sin: side('s x * R /'), cos: side('r R /'), tan: side('x a /') },
    sec: { sin: side('R s x * /'), cos: side('a x /'), tan: side('R r /') },
  }[kind];
  const angle = kind === 'sin' ? op('arcsin', [side('x s r / *')]) : op('arctan', [sides.tan]);
  const result = normal(tidyLogs(fromAngle(singleAngles(F.node, theta), theta, sides, angle), v));
  if (nodeCount(result) > MAX_ANSWER) throw new CasError('the answer runs too long to be of use');
  return {
    node: result,
    steps: [
      cas.step(id, name, ['rewrite'], node, normal(integral(integrand, theta)), { x, a, v, root: R, r }),
      ...F.steps,
      cas.step('integrate.angle-back', 'Back to ' + v, ['substitute'], F.node, result, { v, theta, angle, sin: sides.sin, cos: sides.cos }),
    ],
  };
}

/** √(ax² + bx + c) with b: complete the square, a·u² + (c − b²/4a) with u = x + b/2a. */
function squareInside(cas, node, v, recur, [c0, b, k], rest, bracket) {
  const shift = b.div(k.mul(TWO));
  const c = c0.sub(b.mul(shift).div(TWO));
  if (c.isZero) return null;
  const U = sym(letterFor(v));
  const inside = display(fromCoefficients([shift, Q.ONE], v));
  const inner = display(expand(canon(build('f k u 2 ^ * c + h ^ *', { f: replaceAll(rest, sym(v), build('u s -', { u: U, s: shift })), u: U, k, c, h: new Q(BigInt(bracket.n), 2n) }))));
  const square = op(c.sign < 0 ? '-' : '+', [normal(build('k i 2 ^ *', { k, i: inside })), display(N(c.abs()))]);
  return substituted(cas, node, v, U, inner, recur, { id: 'integrate.square-inside', name: 'Complete the square', values: { Q: display(bracket.b), square } }, inside);
}

/** The trig powers of a product in the pair they are integrated in: tan and sec (or cot and csc) with a cos (sin) below, else sin and cos. */
function inOnePair(f, theta) {
  const others = [];
  let [m, n] = [0, 0];
  for (const { b, e } of powersOf(canon(f))) {
    const t = functionOf(b);
    if (t && IN_SIN_COS[t.op] && t.args[0].s === theta.s) {
      m += IN_SIN_COS[t.op][0] * wholeExponent(e);
      n += IN_SIN_COS[t.op][1] * wholeExponent(e);
    } else others.push(powFactor(b, e));
  }
  const pair = m >= 0 && n < 0 && m + n <= 0 ? ['tan', m, 'sec', -(m + n)] : m < 0 && n >= 0 && m + n <= 0 ? ['cot', n, 'csc', -(m + n)] : ['sin', m, 'cos', n];
  const [A, a, B, b] = pair;
  return display(mul([...others, canon(build('A a ^ B b ^ *', { A: op(A, [theta]), a, B: op(B, [theta]), b }))]));
}

/** sin(kθ) and cos(kθ), k whole, as sin θ and cos θ (Chebyshev: cos((k+1)θ) = 2 cos θ cos(kθ) − cos((k−1)θ)). */
function singleAngles(n, theta) {
  if (!isOp(n)) return n;
  if (n.op === 'sin' || n.op === 'cos') {
    const cs = rationalCoefficients(coefficients(canon(n.args[0]), theta.token));
    if (cs && cs.length === 2 && cs[0].isZero && cs[1].isInteger && cs[1].n > 1n && cs[1].n <= 40n) {
      let [a, b] = n.op === 'sin' ? [[Q.ZERO], [Q.ONE]] : [[Q.ONE], [Q.ZERO, Q.ONE]];
      for (let i = 1n; i < cs[1].n; i++) [a, b] = [b, polyAdd(polyScale([Q.ZERO, ...b], TWO), polyScale(a, Q.MINUS_ONE))];
      const poly = replaceAll(display(fromCoefficients(b, '§')), sym('§'), op('cos', [theta]));
      return n.op === 'sin' ? op('*', [op('sin', [theta]), poly]) : poly;
    }
  }
  return op(n.op, n.args.map((a) => singleAngles(a, theta)));
}

/** θ and its functions written back in x; tan(θ/2) is sin θ/(1 + cos θ). */
function fromAngle(n, theta, sides, angle) {
  if (n.s === theta.s) return angle;
  if (!isOp(n)) return n;
  if (n.op === 'tan' && n.args[0].s === `${theta.s} 2 /`) return normal(build('s 1 c + /', { s: sides.sin, c: sides.cos }));
  if (n.args[0].s === theta.s && IN_SIN_COS[n.op]) return sides[n.op] ?? normal(op('/', [exactNum('1'), sides[{ sec: 'cos', csc: 'sin', cot: 'tan' }[n.op]]]));
  return op(n.op, n.args.map((a) => fromAngle(a, theta, sides, angle)));
}

/** ln|x/2 + √(x² + 4)/2| as ln|x + √(x² + 4)|: one fraction inside, and a number that divides it goes (into the + C). */
function tidyLogs(n, v) {
  if (!isOp(n)) return n;
  if (n.op !== 'ln' || !isOp(n.args[0]) || n.args[0].op !== 'abs') return op(n.op, n.args.map((a) => tidyLogs(a, v)));
  const { num, den } = together(canon(n.args[0].args[0]));
  const withV = (x) => mul(powersOf(x).map(({ b, e }) => powFactor(b, e)).filter((f) => mentions(f, v)));
  const [top, bottom] = [num, den].map((x) => {
    if (x.k !== 'add') return withV(x);
    // what every term shares and has no x in it: 2x + 2√(…), or √5·x + √5·√(…)
    const terms = termsOf(x);
    const lead = mul(factorsOf(terms[0]).filter((f) => !mentions(f, v)));
    const divided = add(terms.map((t) => mul([t, pow(lead, N(Q.MINUS_ONE))])));
    return nodeCount(display(divided)) <= nodeCount(display(x)) ? divided : x;
  });
  return op('ln', [op('abs', [display(mul([top, pow(bottom, N(Q.MINUS_ONE))]))])]);
}

// ---- substitutions for one kind of function ----------------------------------------------------------------

/** A step of substitution, the integral in the new letter (over a constant that stands in front), and the way back. */
function substituted(cas, node, v, U, inner, recur, start, inside) {
  const F = recur(inner, U.token);
  const front = (n) => normal(start.over ? op('/', [n, start.over]) : n);
  const done = front(F.node);
  const result = normal(replaceAll(start.logOfU ? replaceAll(done, build('u abs ln', { u: U }), start.logOfU) : done, U, inside));
  return {
    node: result,
    steps: [
      cas.step(start.id, start.name, ['substitute'], node, front(integral(inner, U)), { u: U, v, inside, ...start.values }),
      ...(start.over ? lift(F.steps, front) : F.steps),
      cas.step('integrate.back', 'Substitute back', ['substitute'], done, result, { u: U, inside }),
    ],
  };
}

/** One canceled fraction (or the node itself where that is shorter). */
function oneFraction(node) {
  const plain = normal(node);
  const c = cancel(canon(node));
  const drawn = c && drawFactored(c);
  return drawn && nodeCount(drawn) <= nodeCount(plain) ? drawn : plain;
}

/** An integrand made of e^x (2^x …) alone: u = e^x, dx = du/u. */
export function exponentials(cas, node, v, recur) {
  const [g] = node.args;
  const found = exponentialsIn(g, v);
  if (!found) return null;
  const U = sym(letterFor(v));
  const inU = found.write(U);
  if (freeSymbols(inU).has(v)) return null;
  // du = rate·ln(base)·u dx, and ln(e) is 1
  const speed = normal(build(found.base.s === 'e' ? 'r' : 'r b ln *', { r: found.rate, b: found.base }));
  const inner = oneFraction(op('/', [inU, U]));   // (1/(rate·ln base) stands in front)
  return substituted(cas, node, v, U, inner, recur, { over: speed, logOfU: normal(op('*', [speed, sym(v)])), id: 'integrate.exponential-substitution', name: 'Substitute the exponential', values: { dx: normal(op('/', [exactNum('1'), op('*', [speed, U])])) } }, found.kernel);
}

const gcdOf = (a, b) => (b ? gcdOf(b, a % b) : a);
/** A power or root as { inside, e: Q }: √x is { x, 1/2 }; null when it is neither, or the exponent is no number. */
function rootOf(n) {
  if (!isOp(n)) return null;
  const e = n.op === 'sqrt' ? N(Q.HALF) : n.op === 'root' ? pow(canon(n.args[0]), N(Q.MINUS_ONE)) : n.op === '^' ? canon(n.args[1]) : null;
  return e && isN(e) ? { inside: n.op === 'root' ? n.args[1] : n.args[0], e: e.q } : null;
}

/** Roots of one linear expression, ∜(ax + b): u is the root that all of them are powers of. */
export function roots(cas, node, v, recur) {
  const [g] = node.args;
  let line = null;
  let order = 1n;
  const visit = (n) => {
    if (!isOp(n)) return true;
    const r = rootOf(n);
    if (r && !r.e.isInteger && freeSymbols(r.inside).has(v)) {
      if (line && line.s !== r.inside.s) return false;
      line = r.inside;
      order = (order * r.e.d) / gcdOf(order, r.e.d);
      return true;
    }
    return n.args.every(visit);
  };
  if (!visit(g) || !line || order > 12n) return null;
  const cs = rationalCoefficients(coefficients(canon(line), v));
  if (!cs || cs.length !== 2) return null;
  const U = sym(letterFor(v));
  const [[b, a], k] = [cs, Q.of(order)];
  const x = normal(build('u k ^ b - a /', { u: U, k, b, a }));   // x = (uᵏ − b)/a
  const write = (n) => {
    if (n.s === v) return x;
    if (!isOp(n)) return n;
    const r = rootOf(n);
    if (r && r.inside.s === line.s) return build('u k ^', { u: U, k: r.e.mul(k) });
    return op(n.op, n.args.map(write));
  };
  const dx = normal(build('k u j ^ * a /', { k, u: U, j: k.sub(Q.ONE), a }));
  const inside = normal(op('^', [line, display(N(new Q(1n, order)))]));
  const inner = oneFraction(op('*', [write(g), dx]));
  if (freeSymbols(inner).has(v)) return null;
  return substituted(cas, node, v, U, inner, recur, { id: 'integrate.root-substitution', name: 'Substitute the root', values: { x, dx } }, inside);
}

/** A polynomial times |ax + b|: in u = ax + b, a sum of uⁿ·|u|. */
export function besideAbs(cas, node, v, recur) {
  const fs = powersOf(canon(node.args[0]));
  const bar = fs.find(({ b, e }) => functionOf(b)?.op === 'abs' && isN(e) && e.q.isOne);
  const line = bar && functionOf(bar.b).args[0];
  const cs = line && line.s !== v ? rationalCoefficients(coefficients(canon(line), v)) : null;
  const rest = mul(fs.filter((f) => f !== bar).map(({ b, e }) => powFactor(b, e)));
  if (!cs || cs.length !== 2 || !coefficients(rest, v)) return null;
  const U = sym(letterFor(v));
  const [b, a] = cs;
  const x = normal(build('u b - a /', { u: U, b, a }));
  const inner = display(expand(canon(build('p u abs * a /', { p: replaceAll(display(rest), sym(v), x), u: U, a }))));
  const du = a.isOne ? `d${v}` : a.equals(Q.MINUS_ONE) ? `-d${v}` : `${cas.format(display(N(a)))} d${v}`;
  return substituted(cas, node, v, U, inner, recur, { id: 'integrate.substitute', name: 'Substitute', values: { a: display(N(a)), du } }, line);
}

/** sin(ln x), x·cos(2 ln x): u = ln x, so x = e^u. */
export function sineOfLog(cas, node, v, recur) {
  const [g] = node.args;
  const x = sym(v);
  const log = op('ln', [x]);
  if (!walk(g, 'pre').some(({ node: n }) => isOp(n) && (n.op === 'sin' || n.op === 'cos') && walk(n, 'pre').some(({ node: m }) => m.s === log.s))) return null;
  const U = sym(letterFor(v));
  const power = op('^', [sym('e'), U]);
  const inner = normal(op('*', [replaceAll(replaceAll(g, log, U), x, power), power]));
  return substituted(cas, node, v, U, inner, recur, { id: 'integrate.log-substitution', name: 'Substitute the log', values: { x: power } }, log);
}

// ---- fractions in sin and cos ----------------------------------------------------------------------------------

/** 1/(1 ± cos x), 1/(1 ± sin x): times 1 ∓ cos x above and below, which leaves sin² below. */
export function conjugate(cas, node, v) {
  const [g, w] = node.args;
  const fs = powersOf(canon(g));
  const at = fs.findIndex(({ b, e }) => b.k === 'add' && isN(e) && e.q.equals(Q.MINUS_ONE) && termsOf(b).length === 2);
  if (at < 0) return null;
  const terms = termsOf(fs[at].b);
  const number = terms.find(isN);
  const wave = terms.find((t) => !isN(t));
  if (!number || !wave) return null;
  const fsOfWave = powersOf(wave);
  const last = fsOfWave[fsOfWave.length - 1];
  const f = functionOf(last.b);
  const c = fsOfWave.length === 2 && isN(fsOfWave[0].b) ? fsOfWave[0].b.q : fsOfWave.length === 1 ? Q.ONE : null;
  if (!c || !f || !isN(last.e) || !last.e.q.isOne || (f.op !== 'sin' && f.op !== 'cos') || f.args[0].s !== v) return null;
  if (!number.q.mul(number.q).equals(c.mul(c))) return null;
  const others = fs.filter((_, i) => i !== at).map(({ b, e }) => powFactor(b, e));
  if (others.some((o) => mentions(o, v) && !trigExponents(o, v))) return null;
  const by = add([number, neg(wave)]);
  const other = op(f.op === 'sin' ? 'cos' : 'sin', f.args);
  const below = normal(build('c o 2 ^ *', { c: c.mul(c), o: other }));
  const next = normal(integral(display(expand(mul([...others, by, pow(canon(below), N(Q.MINUS_ONE))]))), w));
  return { node: next, steps: [cas.step('integrate.conjugate', 'Times the conjugate', ['rewrite'], node, next, { by: display(by), square: below })] };
}

/** Any fraction in sin x, cos x (tan, sec …): t = tan x when that is enough, else t = tan(x/2). */
export function halfAngle(cas, node, v, recur) {
  const [g] = node.args;
  const x = sym(v);
  const [S, C, c] = [op('sin', [x]), op('cos', [x]), sym('§')];
  const T = sym(v === 't' ? 'u' : 't');
  const sc = toSinCos(g);
  const only = (n) => n.s === S.s || n.s === C.s || (isOp(n)
    ? ['+', '-', '*', '/', 'neg'].includes(n.op) ? n.args.every(only) : n.op === '^' && rootOf(n)?.e.isInteger && only(n.args[0])
    : n.s !== v);
  if (!only(sc) || !freeSymbols(sc).has(v)) return null;
  const square = build('1 t 2 ^ +', { t: T });
  // sin = t·cos: when only even powers of cos are left (or only odd ones, above and below), cos² = 1/(1 + t²) is enough
  const { num, den } = together(canon(replaceAll(replaceAll(sc, S, op('*', [T, c])), C, c)));
  const [top, bottom] = [coefficients(num, '§'), coefficients(den, '§')];
  const degrees = top && bottom ? [...top.keys(), ...bottom.keys()] : [99];
  const degree = Math.max(...degrees);
  if (degree > 12) return null;
  if (degrees.every((d) => d % 2 === degree % 2)) {
    // times (1 + t²)^(degree/2) above and below: cosᵈ is (1 + t²)^((degree − d)/2)
    const lifted = (p) => display(expand(add([...p].map(([d, k]) => mul([k, canon(build('q n ^', { q: square, n: (degree - d) / 2 }))])))));
    const inner = oneFraction(build('a b q * /', { a: lifted(top), b: lifted(bottom), q: square }));
    return substituted(cas, node, v, T, inner, recur, { id: 'integrate.tangent', name: 'Everything in tan', values: { t: T, square: normal(build('1 q /', { q: square })) } }, op('tan', [x]));
  }
  const [sin, cos, dx] = ['2 t * q /', '1 t 2 ^ - q /', '2 q /'].map((text) => build(text, { t: T, q: square }));
  const inner = oneFraction(op('*', [replaceAll(replaceAll(sc, S, sin), C, cos), dx]));
  return substituted(cas, node, v, T, inner, recur, { id: 'integrate.half-angle', name: 'The half-angle substitution', values: { t: T, sin: normal(sin), cos: normal(cos), dx: normal(dx) } }, op('tan', [normal(op('/', [x, exactNum('2')]))]));
}

// ---- letters ---------------------------------------------------------------------------------------------------

/** What a² (4a²b²) is the square of, for a product of letters and numbers; else null. */
function squareRoot(x) {
  const fs = powersOf(x).map(({ b, e }) => {
    if (isN(b)) { const r = pow(b, N(Q.HALF)); return isN(e) && e.q.isOne && isN(r) ? r : null; }
    return isN(e) && e.q.isInteger && e.q.n % 2n === 0n ? powFactor(b, N(e.q.div(TWO))) : null;
  });
  return fs.every(Boolean) ? mul(fs) : null;
}

const WITH_LETTERS = {
  // [power of the bracket, the sign of x² in it, the sign of a²]
  '-1 + +': 'x a / arctan a /', '-1 + -': 'x a - x a + / abs ln 2 a * /', '-1 - +': 'a x + a x - / abs ln 2 a * /',
  '-1/2 - +': 'x a abs / arcsin', '-1/2 + +': 'x R + abs ln', '-1/2 + -': 'x R + abs ln',
  '1/2 - +': 'x R * 2 / a 2 ^ x a abs / arcsin * 2 / +', '1/2 + +': 'x R * 2 / a 2 ^ x R + abs ln * 2 / +', '1/2 + -': 'x R * 2 / a 2 ^ x R + abs ln * 2 / -',
};
/** 1/(x² ± a²), √(a² − x²), 1/√(x² + a²) … with a letter for a: |a| where its sign matters. */
export function letterSquares(cas, node, v) {
  const fs = powersOf(canon(node.args[0]));
  if (fs.length !== 1 || !isN(fs[0].e)) return null;
  const cs = coefficients(fs[0].b, v);
  if (!cs || cs.size !== 2 || !cs.has(2) || !cs.has(0) || !isN(cs.get(2)) || !cs.get(2).q.abs().isOne || isN(cs.get(0))) return null;
  const c = cs.get(0);
  for (const sign of ['+', '-']) {
    const a = squareRoot(sign === '+' ? c : neg(c));
    const answer = a && WITH_LETTERS[`${fs[0].e.q} ${cs.get(2).q.sign > 0 ? '+' : '-'} ${sign}`];
    if (!answer) continue;
    const parts = { x: sym(v), a: display(a), R: normal(op('sqrt', [display(fs[0].b)])) };
    const next = normal(build(answer, parts));
    return { node: next, steps: [cas.step('integrate.standard-form', 'A standard form', ['rewrite'], node, next, parts)] };
  }
  return null;
}
