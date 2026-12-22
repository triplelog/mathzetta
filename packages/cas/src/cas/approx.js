// Approximation to any number of digits.
//
// approximate(node, { digits }) gives a decimal correct to `digits` significant
// figures (default 15), so { digits: 100 } really gives 100 digits of π, √2 or
// sin(1). Exact parts stay exact fractions until a function needs a decimal; from
// there on a value carries a bound on its error (Balls), and the whole expression is
// worked out again with more digits when that bound is too wide: for the digits asked
// for, for telling a value from 0 (a pole, the log of 0), or from a whole number
// (floor). What still can't be told from 0 at END_DIGITS digits counts as 0, and the
// answer is then never called exact. Unknowns get values from `scope`; an expression
// with unknowns left keeps them, with each number in it approximated (approximateParts).

import { op, sym, exactNum, isOp } from '../expr.js';
import { Q, CasError, TooLarge, fromToken, intRoot, babs, bitLength, MAX_BITS } from './rational.js';
import { freeSymbols, settings, COMPLEX_NAMES } from './form.js';

// a value beyond this many bits (about 10^120,000) is too large to work out: refused, not attempted
const MAX_RESULT_BITS = 4 * MAX_BITS;
const tooLarge = () => new TooLarge('a number too large to approximate');
const couldNot = () => new TooLarge('could not approximate');
// roots with a larger index go through e^(ln b / q) rather than an integer q-th root
const MAX_ROOT_INDEX = 64n;
// the digits a value is worked out to before one that can't be told from 0 counts as 0
const END_DIGITS = 500;
const BITS_PER_DIGIT = Math.log2(10);
// thrown when more digits are needed to tell; approximate() catches it and starts again
const NEED_MORE = Symbol('more digits');
// what the last digits of a series may be off by, in units of the 64 spare bits it is worked out with
const SLACK = 1n << 20n;

const shifted = (n, by) => (by >= 0 ? n << BigInt(by) : n >> BigInt(-by));

/** Σ of a series whose terms come from next(term, k) until they vanish. */
function series(first, next) {
  let sum = 0n;
  let term = first;
  for (let k = 1; term !== 0n && term !== -1n; k++) {
    sum += term;
    term = next(term, k);
  }
  return sum;
}

/** atan(1/m), or atanh(1/m) with sign 1, for a whole m ≥ 2, times 2^W: by integer division only. */
function inverseSeries(m, W, sign) {
  const m2 = m * m;
  let power = (1n << BigInt(W)) / m;
  let sum = 0n;
  for (let k = 1n, s = 1n; power !== 0n; k += 2n, s *= sign) {
    sum += (s * power) / k;
    power /= m2;
  }
  return sum;
}
const CONSTANT_SERIES = {
  pi: (W) => 16n * inverseSeries(5n, W, -1n) - 4n * inverseSeries(239n, W, -1n),
  ln2: (W) => 2n * inverseSeries(3n, W, 1n),
};
const constants = {};   // name → { W, value }, the most digits worked out so far
/** π or ln 2, times 2^W (off by 2 at most). */
function constant(name, W) {
  let known = constants[name];
  if (!known || known.W < W + 40) known = constants[name] = { W: W + 40, value: CONSTANT_SERIES[name](W + 40) };
  return known.value >> BigInt(known.W - W);
}

const ZERO = { m: 0n, x: 0, e: 0n };
const ONE = { m: 1n, x: 0, e: 0n };
/** Closer to 0 than any number worked out here (e^(-10^20)): an unknown sign, below every digit kept. */
const TINY = { m: 0n, x: -MAX_RESULT_BITS, e: 1n };

/**
 * Real numbers with a bound on their error: { m, x, e } is a number within e·2^x of m·2^x (m and e BigInts, x a
 * number; e = 0n: exactly that). Every operation gives such a bound for its result, so a sign or a whole part is
 * read off only when the bound allows it; otherwise more digits are asked for (NEED_MORE), and with the last
 * digits (`last`) a value that can't be told from 0 counts as 0 (`assumed` is then set).
 */
class Balls {
  constructor(digits, last) {
    this.bits = Math.ceil(digits * BITS_PER_DIGIT) + 16;
    this.last = last;
    this.assumed = false;
  }
  /** (m ± e)·2^x with m cut to the bits kept. */
  make(m, x, e) {
    const size = bitLength(m);
    const drop = Math.max(size - this.bits, bitLength(e) - 32);
    if (size + x > 2 ** 45) throw tooLarge();
    if (size + x < -2 * MAX_RESULT_BITS) return TINY;
    return drop > 0 ? { m: m >> BigInt(drop), x: x + drop, e: (e >> BigInt(drop)) + 2n } : { m, x, e };
  }
  fromQ({ n, d }) {
    if (d === 1n) return this.make(n, 0, 0n);
    const up = Math.max(0, this.bits + bitLength(d) - bitLength(n) + 2);
    return this.make((n << BigInt(up)) / d, -up, 1n);
  }
  /** Not enough digits to go on. */
  more() { throw this.last ? couldNot() : NEED_MORE; }
  /** Every number the ball holds is below 2^this. */
  size(a) { return bitLength(babs(a.m) + a.e) + a.x; }
  /** At the last digits: does the ball reach only a hair past 0 (or a whole number), so that it counts as that? */
  assume(radius) {
    if (!this.last) throw NEED_MORE;
    if (radius > -this.bits / 4) throw couldNot();
    this.assumed = true;
  }
  sign(a) {
    if (a.m > a.e) return 1;
    if (a.m < -a.e) return -1;
    if (a.e !== 0n) this.assume(this.size(a));
    return 0;
  }
  neg(a) { return { m: -a.m, x: a.x, e: a.e }; }
  abs(a) { return a.m < 0n ? this.neg(a) : a; }
  add(a, b) {
    if (a.m === 0n && a.e === 0n) return b;
    if (b.m === 0n && b.e === 0n) return a;
    let [hi, lo] = a.x >= b.x ? [a, b] : [b, a];
    if (hi.x - lo.x > 2 * this.bits) {
      // far apart: the small one may be nothing but an error for the large one
      const up = Math.max(0, this.bits - bitLength(hi.m));
      if (hi.m !== 0n) hi = { m: hi.m << BigInt(up), x: hi.x - up, e: hi.e << BigInt(up) };
      if (this.size(lo) <= hi.x) return this.make(hi.m, hi.x, hi.e + 1n);
    }
    if (hi.x < lo.x) [hi, lo] = [lo, hi];
    const by = BigInt(hi.x - lo.x);
    return this.make((hi.m << by) + lo.m, lo.x, (hi.e << by) + lo.e);
  }
  sub(a, b) { return this.add(a, this.neg(b)); }
  mul(a, b) { return this.make(a.m * b.m, a.x + b.x, babs(a.m) * b.e + babs(b.m) * a.e + a.e * b.e); }
  half(a) { return { m: a.m, x: a.x - 1, e: a.e }; }
  double(a) { return { m: a.m, x: a.x + 1, e: a.e }; }
  div(a, b) {
    if (this.sign(b) === 0) throw new CasError('division by zero');
    const up = BigInt(Math.max(0, this.bits + bitLength(b.m) - bitLength(a.m) + 2));
    const q = (a.m << up) / b.m;
    return this.make(q, a.x - b.x - Number(up), ((a.e << up) + babs(q) * b.e) / (babs(b.m) - b.e) + 2n);
  }
  /** The k-th root of a positive number, k = 2 … MAX_ROOT_INDEX. */
  root(a, k) {
    let up = Math.max(0, k * (this.bits + 2) - bitLength(a.m));
    up += (((a.x - up) % k) + k) % k;   // so that the power of 2 has a whole root
    const r = intRoot(a.m << BigInt(up), k);
    return this.make(r, (a.x - up) / k, ((r + 1n) * a.e) / (BigInt(k) * (a.m - a.e)) + 2n);
  }
  sqrt(a) {
    const s = this.sign(a);
    if (s < 0) throw new CasError('the square root of a negative number is not real');
    return s ? this.root(a, 2) : ZERO;
  }
  /** a times 2^W as a BigInt, and what it may be off by. */
  fixed(a, W) { return [shifted(a.m, a.x + W), shifted(a.e, a.x + W) + 1n]; }
  /** A function that is a·(1 + less than 2^-bits) this close to 0 (sin, atan, sinh …). */
  loosen(a) {
    const up = BigInt(Math.max(0, this.bits - bitLength(a.m)));
    return { m: a.m << up, x: a.x - Number(up), e: (a.e << up) + 2n };
  }
  isNearZero(a) { return this.size(a) < -this.bits / 2 - 2; }
  get pi() { return { m: constant('pi', this.bits + 8), x: -this.bits - 8, e: 2n }; }
  get e() { return this.eValue ??= this.exp(ONE); }
  exp(a) {
    if (a.m === 0n && a.e === 0n) return ONE;
    if (babs(a.m) > a.e && bitLength(babs(a.m) - a.e) + a.x > 21) {   // past ±2^20, whatever the error
      if (a.m > 0n) throw tooLarge();
      return TINY;
    }
    if (a.e && bitLength(a.e) + a.x > -2) this.more();
    // a = n ln2 + r with |r| ≤ ln2/2: e^a = 2^n e^r, and e^r = (e^(r/2^h))^(2^h) needs few terms
    const h = Math.floor(Math.sqrt(this.bits / 2));
    const W = this.bits + 64 + h;
    const [X, E] = this.fixed(a, W);
    const ln2 = constant('ln2', W + 32);
    const n = ((X << 33n) + (X >= 0n ? ln2 : -ln2)) / (2n * ln2);
    if (n > BigInt(MAX_RESULT_BITS)) throw tooLarge();
    if (n < -BigInt(MAX_RESULT_BITS)) return TINY;
    const r = (X - ((n * ln2) >> 32n)) >> BigInt(h);
    const w = BigInt(W);
    let er = series(1n << w, (t, k) => ((t * r) >> w) / BigInt(k));
    for (let i = 0; i < h; i++) er = (er * er) >> w;
    return this.make(er, Number(n) - W, ((er * 2n * E) >> w) + (SLACK << BigInt(h)));
  }
  ln(a) {
    if (this.sign(a) <= 0) throw new CasError('the log of a number that is not positive is not real');
    // a = t · 2^n with t from √½ to √2, and ln t = 2 atanh((t - 1)/(t + 1))
    const W = this.bits + 64;
    const S = 1n << BigInt(W);
    const size = bitLength(a.m);
    let t = shifted(a.m, W - size);
    let n = a.x + size;
    if (t < (S * 181n) / 256n) { t <<= 1n; n--; }
    if (n === 0 && t === S && a.e === 0n) return ZERO;
    const z = ((t - S) << BigInt(W)) / (t + S);
    const z2 = (z * z) >> BigInt(W);
    let sum = 0n;
    for (let j = 1n, power = z; power !== 0n && power !== -1n; j += 2n) {
      sum += power / j;
      power = (power * z2) >> BigInt(W);
    }
    const off = a.e ? (a.e << BigInt(W)) / (a.m - a.e) + 1n : 0n;
    return this.make(2n * sum + ((BigInt(n) * constant('ln2', W + 64)) >> 64n), -W, off + SLACK);
  }
  sin(a) { return this.circular(a, false); }
  cos(a) { return this.circular(a, true); }
  circular(a, cosine) {
    if (a.m === 0n && a.e === 0n) return cosine ? ONE : ZERO;
    if (!cosine && this.isNearZero(a)) return this.loosen(a);
    if (a.e && bitLength(a.e) + a.x > -2) this.more();
    // π to as many more bits as the angle has before its point; more after it for a small angle
    const size = this.size(a);
    const K = Math.max(0, size);
    const W = this.bits + 64 + (cosine ? 0 : Math.max(0, -size));
    const pi = constant('pi', W + K);
    let [r, E] = this.fixed(a, W + K);
    if (cosine) r += pi >> 1n;
    r %= 2n * pi;
    if (r > pi) r -= 2n * pi;
    if (r < -pi) r += 2n * pi;
    if (r > pi >> 1n) r = pi - r;
    if (r < -(pi >> 1n)) r = -pi - r;
    r >>= BigInt(K);
    E = (E >> BigInt(K)) + 16n;
    const w = BigInt(W);
    const r2 = (r * r) >> w;
    return this.make(series(r, (t, k) => -((t * r2) >> w) / BigInt((2 * k) * (2 * k + 1))), -W, E + SLACK);
  }
  tan(a) { return this.div(this.sin(a), this.cos(a)); }
  atan(a) {
    if (a.m === 0n && a.e === 0n) return ZERO;
    if (this.isNearZero(a)) return this.loosen(a);
    if (bitLength(a.m) + a.x > 1) {   // from 2 up: atan a = ±π/2 - atan(1/a)
      return this.sub(a.m > 0n ? this.half(this.pi) : this.neg(this.half(this.pi)), this.atan(this.div(ONE, a)));
    }
    const W = this.bits + 64 + Math.max(0, -this.size(a));
    const w = BigInt(W);
    const S = 1n << w;
    const [X, E] = this.fixed(a, W);
    // halve the angle twice: atan y = 2 atan(y / (1 + √(1 + y²)))
    let y = X;
    for (let i = 0; i < 2; i++) y = (y << w) / (S + intRoot((S << w) + y * y, 2));
    const y2 = (y * y) >> w;
    let sum = 0n;
    for (let k = 1n, sign = 1n, power = y; power !== 0n && power !== -1n; k += 2n, sign = -sign) {
      sum += (sign * power) / k;
      power = (power * y2) >> w;
    }
    return this.make(4n * sum, -W, E + SLACK);
  }
  asin(a) {
    const inside = this.mul(this.sub(ONE, a), this.add(ONE, a));   // 1 - a²
    const s = this.sign(inside);
    if (s < 0) throw new CasError('arcsin of a number beyond ±1 is not real');
    if (s === 0) return a.m > 0n ? this.half(this.pi) : this.neg(this.half(this.pi));
    return this.atan(this.div(a, this.sqrt(inside)));
  }
  acos(a) { return this.sub(this.half(this.pi), this.asin(a)); }
  sinh(a) { return this.isNearZero(a) ? this.loosen(a) : this.half(this.sub(this.exp(a), this.exp(this.neg(a)))); }
  cosh(a) { return this.half(this.add(this.exp(a), this.exp(this.neg(a)))); }
  /** a^k for a whole k (a BigInt). */
  whole(a, k) {
    if (k === 0n) {
      if (this.sign(a) === 0) throw new CasError('0^0 is undefined');
      return ONE;
    }
    if (k < 0n) return this.whole(this.div(ONE, a), -k);
    if (bitLength(k) > 45) {
      const size = this.exp(this.mul(this.make(k, 0, 0n), this.ln(this.abs(a))));
      return a.m < 0n && k & 1n ? this.neg(size) : size;
    }
    let result = null;
    for (let b = a; ; b = this.mul(b, b)) {
      if (k & 1n) result = result ? this.mul(result, b) : b;
      k >>= 1n;
      if (k === 0n) return result;
      if (bitLength(b.m) + b.x > 4 * MAX_RESULT_BITS) throw tooLarge();
    }
  }
  /** The greatest whole number up to a, as a BigInt. */
  floor(a) {
    if (a.x >= 0) {
      if (a.e !== 0n) this.more();
      return a.m << BigInt(a.x);
    }
    const by = BigInt(-a.x);
    const [low, high] = [(a.m - a.e) >> by, (a.m + a.e) >> by];
    if (low !== high) this.assume(bitLength(a.e) + a.x);   // the whole number in reach (√2² for 2) is taken to be a
    return high;
  }
  /** Is a's middle above b's? Only to choose between ways that both work. */
  above(a, b) { return this.sub(a, b).m > 0n; }
  /** The angle of the point (x, y), from -π to π. */
  atan2(y, x) {
    if (this.sign(this.add(this.mul(x, x), this.mul(y, y))) === 0) throw new CasError('the argument of 0 is undefined');
    if (this.above(this.abs(y), this.abs(x))) return this.sub(y.m > 0n ? this.half(this.pi) : this.neg(this.half(this.pi)), this.atan(this.div(x, y)));
    const angle = this.atan(this.div(y, x));
    if (this.sign(x) > 0) return angle;
    return this.sign(y) >= 0 ? this.add(angle, this.pi) : this.sub(angle, this.pi);
  }
}

// ---- complex values (complex mode): [re, im], each with its error -------------------------

const C = {
  add: (F, a, b) => [F.add(a[0], b[0]), F.add(a[1], b[1])],
  sub: (F, a, b) => [F.sub(a[0], b[0]), F.sub(a[1], b[1])],
  neg: (F, a) => [F.neg(a[0]), F.neg(a[1])],
  mul: (F, a, b) => [F.sub(F.mul(a[0], b[0]), F.mul(a[1], b[1])), F.add(F.mul(a[0], b[1]), F.mul(a[1], b[0]))],
  /** |a|² */
  norm: (F, a) => F.add(F.mul(a[0], a[0]), F.mul(a[1], a[1])),
  div(F, a, b) {
    const n = C.norm(F, b);
    const [re, im] = C.mul(F, a, [b[0], F.neg(b[1])]);
    return [F.div(re, n), F.div(im, n)];
  },
  abs: (F, a) => F.sqrt(C.norm(F, a)),
  exp(F, a) {
    const r = F.exp(a[0]);
    return [F.mul(r, F.cos(a[1])), F.mul(r, F.sin(a[1]))];
  },
  ln(F, a) {
    const n = C.norm(F, a);
    if (F.sign(n) === 0) throw new CasError('the log of 0 is undefined');
    return [F.half(F.ln(n)), F.atan2(a[1], a[0])];
  },
  pow(F, a, w, wq) {
    if (F.sign(C.norm(F, a)) === 0) {
      if (F.sign(w[0]) > 0) return [ZERO, ZERO];
      throw new CasError('0 to a power that is not positive is undefined');
    }
    if (wq && wq.isInteger) {
      let k = babs(wq.n);
      if (bitLength(k) > 40) throw tooLarge();
      let result = [ONE, ZERO];
      for (let b = a; k > 0n; b = C.mul(F, b, b), k >>= 1n) if (k & 1n) result = C.mul(F, result, b);
      return wq.n < 0n ? C.div(F, [ONE, ZERO], result) : result;
    }
    return C.exp(F, C.mul(F, w, C.ln(F, a)));
  },
};
const COMPLEX_FUNCTIONS = {
  sin: (F, [a, b]) => [F.mul(F.sin(a), F.cosh(b)), F.mul(F.cos(a), F.sinh(b))],
  cos: (F, [a, b]) => [F.mul(F.cos(a), F.cosh(b)), F.neg(F.mul(F.sin(a), F.sinh(b)))],
  tan: (F, z) => C.div(F, COMPLEX_FUNCTIONS.sin(F, z), COMPLEX_FUNCTIONS.cos(F, z)),
  ln: (F, z) => C.ln(F, z),
  sqrt: (F, z) => C.pow(F, z, [F.half(ONE), ZERO]),
  sinh: (F, [a, b]) => [F.mul(F.sinh(a), F.cos(b)), F.mul(F.cosh(a), F.sin(b))],
  cosh: (F, [a, b]) => [F.mul(F.cosh(a), F.cos(b)), F.mul(F.sinh(a), F.sin(b))],
};

// A value is exact { q }, a real number with its error { f }, or (complex mode) a pair { z: [re, im] }.
const exact = (q) => ({ q });
const realOf = (F, v) => (v.q ? F.fromQ(v.q) : v.f);
const pairOf = (F, v) => v.z ?? [realOf(F, v), ZERO];
/** A pair as a value: a real one when its imaginary part is 0 (or, at the last digits, can't be told from it). */
function complexValue(F, [re, im]) {
  const real = babs(im.m) <= im.e && (im.e === 0n || (F.last && F.sign(im) === 0));
  return real ? { f: re } : { z: [re, im] };
}

/** An operation when an argument is complex (or a real one whose answer is: √-2, ln(-1)). */
function complexEvaluate(node, a, F) {
  const z = (i) => pairOf(F, a[i]);
  switch (node.op) {
    case '+': return complexValue(F, C.add(F, z(0), z(1)));
    case '-': return complexValue(F, C.sub(F, z(0), z(1)));
    case 'neg': return complexValue(F, C.neg(F, z(0)));
    case '*': return complexValue(F, C.mul(F, z(0), z(1)));
    case '/': return complexValue(F, C.div(F, z(0), z(1)));
    case '^': return complexValue(F, C.pow(F, z(0), z(1), a[1].q));
    case 'sqrt': return complexValue(F, COMPLEX_FUNCTIONS.sqrt(F, z(0)));
    case 'root': return complexValue(F, C.pow(F, z(1), C.div(F, [ONE, ZERO], z(0)), a[0].q?.inv()));
    case 'abs': return { f: C.abs(F, z(0)) };
    case 'arg': return { f: F.atan2(z(0)[1], z(0)[0]) };
    case 're': return { f: z(0)[0] };
    case 'im': return { f: z(0)[1] };
    case 'conj': return complexValue(F, [z(0)[0], F.neg(z(0)[1])]);
    case 'log': return complexValue(F, C.div(F, C.ln(F, z(1)), C.ln(F, z(0))));
    default: {
      const g = COMPLEX_FUNCTIONS[node.op];
      if (!g || a.length !== 1) {
        // (a number that may yet turn out to be real is looked at with more digits first)
        if (a.some((v) => v.z && babs(v.z[1].m) <= v.z[1].e)) F.more();
        throw new CasError(`no complex value for ${node.op}`);
      }
      return complexValue(F, g(F, z(0)));
    }
  }
}

/** Real arguments whose answer is complex: a negative under an even root, the log of a negative. */
function complexFromReal(node, a, F) {
  if (!settings.complex) return false;
  const negative = (v) => (v.q ? v.q.sign < 0 : v.f !== undefined && F.sign(v.f) < 0);
  if (node.op === 'sqrt' || node.op === 'ln') return negative(a[0]);
  if (node.op === 'log') return negative(a[0]) || negative(a[1]);
  if (node.op === '^') return !(a[1].q && a[1].q.d % 2n === 1n) && negative(a[0]);
  if (node.op === 'root') return !(a[0].q && a[0].q.isInteger && a[0].q.n % 2n === 1n) && negative(a[1]);
  return false;
}

/** arcsec and arccsc: the number under 1/x, refused between -1 and 1. */
function outside(F, x, name) {
  if (F.sign(F.sub(F.abs(x), ONE)) < 0) throw new CasError(`${name} of a number between -1 and 1 is not real`);
  return F.div(ONE, x);
}

const FUNCTIONS = {
  sin: (F, x) => F.sin(x),
  cos: (F, x) => F.cos(x),
  tan: (F, x) => F.tan(x),
  sec: (F, x) => F.div(ONE, F.cos(x)),
  csc: (F, x) => F.div(ONE, F.sin(x)),
  cot: (F, x) => F.div(F.cos(x), F.sin(x)),
  arcsin: (F, x) => F.asin(x),
  arccos: (F, x) => F.acos(x),
  arctan: (F, x) => F.atan(x),
  arcsec: (F, x) => F.acos(outside(F, x, 'arcsec')),
  arccsc: (F, x) => F.asin(outside(F, x, 'arccsc')),
  arccot: (F, x) => F.sub(F.half(F.pi), F.atan(x)),   // 0 to π
  sinh: (F, x) => F.sinh(x),
  cosh: (F, x) => F.cosh(x),
  tanh: (F, x) => {
    if (F.isNearZero(x)) return F.loosen(x);
    const t = F.exp(F.neg(F.double(F.abs(x))));   // tanh |x| = 1 - 2t/(1 + t): nothing here grows, however large x is
    const y = F.sub(ONE, F.div(F.double(t), F.add(ONE, t)));
    return x.m < 0n ? F.neg(y) : y;
  },
  arcsinh: (F, x) => {
    if (F.isNearZero(x)) return F.loosen(x);
    const a = F.abs(x);
    const y = F.ln(F.add(a, F.sqrt(F.add(F.mul(a, a), ONE))));
    return x.m < 0n ? F.neg(y) : y;
  },
  arccosh: (F, x) => {
    const s = F.sign(F.sub(x, ONE));
    if (s < 0) throw new CasError('arccosh of a number below 1 is not real');
    return s ? F.ln(F.add(x, F.sqrt(F.mul(F.sub(x, ONE), F.add(x, ONE))))) : ZERO;
  },
  arctanh: (F, x) => {
    if (F.sign(F.sub(ONE, F.abs(x))) <= 0) throw new CasError('arctanh of a number beyond ±1 is not real');
    if (F.isNearZero(x)) return F.loosen(x);
    return F.half(F.ln(F.div(F.add(ONE, x), F.sub(ONE, x))));
  },
  ln: (F, x) => F.ln(x),
  loglog: (F, x) => F.ln(F.ln(x)),
  logloglog: (F, x) => F.ln(F.ln(F.ln(x))),
  expm1: (F, x) => (F.isNearZero(x) ? F.loosen(F.mul(x, F.add(ONE, F.half(x)))) : F.sub(F.exp(x), ONE)),
};

const isE = (node) => node.type === 'sym' && node.token === 'e';

function evaluate(node, F, scope) {
  if (node.type === 'num') return exact(fromToken(node.token));
  if (node.type === 'sym') {
    if (node.token === 'pi' || node.token === 'π') return { f: F.pi };
    if (node.token === 'e') return { f: F.e };
    if (node.token === 'i' && settings.complex) return { z: [ZERO, ONE] };
    if (scope && node.token in scope) {
      const v = scope[node.token];
      const q = typeof v === 'number' || typeof v === 'string' || typeof v === 'bigint' ? fromToken(String(v)) : null;
      if (!q) throw new CasError(`the value of ${node.token} is not a number`);
      return exact(q);
    }
    throw new CasError(`${node.token} has no value`);
  }
  // MathZetta's \:Re(z), \:conj(z) … are re, conj …
  if (settings.complex && node.op.startsWith('\\:') && COMPLEX_NAMES[node.op.slice(2)]) node = op(COMPLEX_NAMES[node.op.slice(2)], node.args);
  const a = node.args.map((x) => evaluate(x, F, scope));
  if (a.some((v) => v.z) || ['re', 'im', 'conj', 'arg'].includes(node.op) || complexFromReal(node, a, F)) return complexEvaluate(node, a, F);
  const allExact = a.every((v) => v.q);
  const f = (i) => realOf(F, a[i]);
  const all = () => a.map((_, i) => f(i));
  switch (node.op) {
    case '+': return allExact ? exact(a[0].q.add(a[1].q)) : { f: F.add(f(0), f(1)) };
    case '-': return allExact ? exact(a[0].q.sub(a[1].q)) : { f: F.sub(f(0), f(1)) };
    case 'neg': return a[0].q ? exact(a[0].q.neg()) : { f: F.neg(a[0].f) };
    case '*': return allExact ? exact(a[0].q.mul(a[1].q)) : { f: F.mul(f(0), f(1)) };
    case '/': return allExact ? exact(a[0].q.div(a[1].q)) : { f: F.div(f(0), f(1)) };
    case '^': return isE(node.args[0]) && !a[1].q?.isZero ? { f: F.exp(f(1)) } : power(F, a[0], a[1]);
    case 'sqrt': return power(F, a[0], exact(Q.HALF));
    case 'root': return power(F, a[1], a[0].q ? exact(a[0].q.inv()) : { f: F.div(ONE, a[0].f) });
    case 'abs': return a[0].q ? exact(a[0].q.abs()) : { f: F.abs(a[0].f) };
    case 'floor': return exact(a[0].q ? a[0].q.floor() : new Q(F.floor(a[0].f)));
    case 'ceil': return exact(a[0].q ? a[0].q.ceil() : new Q(-F.floor(F.neg(a[0].f))));
    case 'log': return { f: F.div(F.ln(f(1)), F.ln(f(0))) };   // log(base, x)
    case 'atan2': return { f: F.atan2(f(0), f(1)) };
    // the list functions and mod, with irrational arguments too (max(π, 3))
    case 'max': case 'min': {
      if (!a.length) throw new CasError(`${node.op} of nothing`);
      if (allExact) return exact(a.map((v) => v.q).reduce((m, q) => ((node.op === 'max' ? q.sub(m).sign > 0 : q.sub(m).sign < 0) ? q : m)));
      // the middle one is off by no more than the least sure of the two
      return { f: all().reduce((m, x) => {
        const [one, other] = F.above(x, m) === (node.op === 'max') ? [x, m] : [m, x];
        return F.add(one, { m: 0n, x: other.x, e: other.e });
      }) };
    }
    case 'sum': return allExact ? exact(a.reduce((s, v) => s.add(v.q), Q.ZERO)) : { f: all().reduce((s, x) => F.add(s, x)) };
    case 'prod': return allExact ? exact(a.reduce((s, v) => s.mul(v.q), Q.ONE)) : { f: all().reduce((s, x) => F.mul(s, x)) };
    case 'mean': {
      if (!a.length) throw new CasError('mean of nothing');
      const n = new Q(BigInt(a.length));
      return allExact ? exact(a.reduce((s, v) => s.add(v.q), Q.ZERO).div(n)) : { f: F.div(all().reduce((s, x) => F.add(s, x)), F.fromQ(n)) };
    }
    case 'mod': {
      if (a[1].q ? a[1].q.isZero : F.sign(a[1].f) === 0) throw new CasError('mod 0 is undefined');
      if (allExact) return exact(a[0].q.sub(a[1].q.mul(a[0].q.div(a[1].q).floor())));
      const times = F.floor(F.div(f(0), f(1)));
      return { f: F.sub(f(0), F.mul(f(1), F.fromQ({ n: times, d: 1n }))) };
    }
    case 'round': {   // round(x, d): to d decimal places
      if (!a[1].q?.isInteger) throw new CasError('round needs a whole number of places');
      const scale = Q.of(10).pow(a[1].q.n);
      // half rounds up, as Math.round
      const nearest = a[0].q ? a[0].q.mul(scale).add(Q.HALF).floor() : new Q(F.floor(F.add(F.mul(a[0].f, F.fromQ(scale)), F.half(ONE))));
      return exact(nearest.div(scale));
    }
    case '!': {
      if (!a[0].q?.isInteger || a[0].q.sign < 0) throw new CasError('factorial is only worked out for whole numbers');
      let r = 1n;
      for (let i = 2n; i <= a[0].q.n; i++) {
        r *= i;
        if ((i & 255n) === 0n && bitLength(r) > MAX_RESULT_BITS) throw tooLarge();
      }
      return exact(new Q(r));
    }
    default: {
      const g = FUNCTIONS[node.op];
      if (!g || a.length !== 1) throw new CasError(`no numeric value for ${node.op}`);
      return { f: g(F, f(0)) };
    }
  }
}

function power(F, base, exponent) {
  if (exponent.q && exponent.q.isInteger) {
    const { q } = base;
    if (q?.isZero && exponent.q.isZero) throw new CasError('0^0 is undefined');
    // (too long to keep every digit of, (1 + 1/10^30)^(10^30): like any other number)
    if (q && BigInt(Math.max(bitLength(q.n), bitLength(q.d))) * babs(exponent.q.n) <= BigInt(MAX_BITS)) return exact(q.pow(exponent.q.n));
    if (q && (q.isZero || q.abs().isOne)) return exact(q.pow(exponent.q.n));
    return { f: F.whole(realOf(F, base), exponent.q.n) };
  }
  if (base.q?.isOne) return exact(Q.ONE);
  const b = realOf(F, base);
  const sign = F.sign(b);
  if (sign === 0) {
    if ((exponent.q ? exponent.q.sign : F.sign(exponent.f)) > 0) return exact(Q.ZERO);
    throw new CasError('0 to a power that is not positive is undefined');
  }
  if (sign < 0) {
    // a negative number to p/q with q odd is real: (-8)^(1/3) = -2
    if (exponent.q && exponent.q.d % 2n === 1n) {
      const magnitude = power(F, { f: F.neg(b) }, exponent).f;
      return { f: exponent.q.n % 2n === 0n ? magnitude : F.neg(magnitude) };
    }
    throw new CasError('a negative number to a fractional power is not real');
  }
  if (exponent.q && babs(exponent.q.n) === 1n && exponent.q.d <= MAX_ROOT_INDEX) {
    // b^(±1/q): a q-th root by integer arithmetic
    const root = F.root(b, Number(exponent.q.d));
    return { f: exponent.q.n < 0n ? F.div(ONE, root) : root };
  }
  return { f: F.exp(F.mul(realOf(F, exponent), F.ln(b))) };
}

// ---- decimals ------------------------------------------------------------------------------

/** 10^k as { up, down }: multiply by one, divide by the other. */
const tens = (k) => (k >= 0 ? { up: 10n ** BigInt(k), down: 1n } : { up: 1n, down: 10n ** BigInt(-k) });

/**
 * A value that isn't 0 → { sign, digits, point }: its figures rounded to `digits` significant ones, and where the
 * decimal point stands in them.
 */
function decimal(v, F, digits) {
  const { q, f } = v;
  const size = q ? bitLength(q.n) - bitLength(q.d) : bitLength(f.m) + f.x;
  const places = digits + 4 - Math.floor(size / BITS_PER_DIGIT);   // so that a few more figures than asked for are left before the point
  let a;
  if (q) {
    const { up, down } = tens(places);
    a = (babs(q.n) * up) / (q.d * down);
  } else {
    // (its upper end: a 5 that ends the number exactly rounds up, as it would written out)
    const top = { m: babs(f.m) + f.e, x: f.x, e: 0n };
    if (Math.abs(f.x) < 20000) {
      const { up, down } = tens(places);
      a = f.x >= 0 ? ((top.m << BigInt(f.x)) * up) / down : (top.m * up) / (down << BigInt(-f.x));
    } else {
      const scaled = F.mul(top, F.whole({ m: 10n, x: 0, e: 0n }, BigInt(places)));
      a = shifted(scaled.m + scaled.e, scaled.x);
    }
  }
  const s = a.toString();
  let point = s.length - places;
  let kept = s.slice(0, digits);
  if (s.length > digits && s[digits] >= '5') kept = (BigInt(kept) + 1n).toString();
  if (kept.length > digits) { kept = kept.slice(0, digits); point++; }
  return { sign: (q ? q.n : f.m) < 0n ? '-' : '', digits: kept.replace(/0+$/, '') || '0', point };
}

function writeDecimal({ sign, digits, point }) {
  if (digits === '0') return '0';
  if (point > 21 || point < -6) {
    const mant = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
    return `${sign}${mant}e${point - 1}`;
  }
  if (point <= 0) return `${sign}0.${'0'.repeat(-point)}${digits}`;
  if (point >= digits.length) return `${sign}${digits}${'0'.repeat(point - digits.length)}`;
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
}

/** Is q the decimal itself, with nothing rounded off? */
function isDecimal(q, { digits, point }) {
  const { up, down } = tens(digits.length - point);
  return babs(q.n) * up === BigInt(digits) * q.d * down;
}

/** A decimal string → a node: 3.14 as is, 1.5e-9 as 1.5 · 10^-9 (MathZetta's own reading). */
export function decimalNode(text) {
  const m = /^(-?[\d.]+)e(-?\d+)$/.exec(text);
  if (!m) return exactNum(text);
  return op('*', [exactNum(m[1]), op('^', [exactNum('10'), exactNum(m[2])])]);
}

/**
 * A constant expression to `digits` significant figures.
 * @returns {{ text: string, node, number: number, exact: boolean }} exact: no rounding happened, and nothing was
 *   taken to be 0 (or a whole number) because it could not be told from it
 */
export function approximate(node, { digits = 15, scope } = {}) {
  if (!Number.isInteger(digits) || digits < 1 || digits > 100000) throw new CasError('digits must be a whole number from 1 to 100000');
  let P = digits + 20;
  const end = Math.max(END_DIGITS, 2 * P);
  for (let attempt = 0; attempt < 10; attempt++) {
    const F = new Balls(P, P >= end);
    let missing;
    try {
      const v = evaluate(node, F, scope);
      const [re, im] = v.z ?? [v, ZERO];
      const parts = v.z ? [{ f: re }, { f: im }] : [v];
      // which parts are 0, and how many digits short of what was asked the others are
      const zero = parts.map((p) => (p.q ? p.q.isZero : F.sign(p.f) === 0));
      missing = Math.max(...parts.map((p, i) => (zero[i] ? 0 : digits + 3 - known(p))));
      if (missing <= 0) return v.z && !zero[1] ? complexResult(parts, zero[0], F, digits) : decimalResult(parts[0], zero[0], F, digits);
    } catch (error) {
      if (error !== NEED_MORE) throw error;
      P = Math.min(end, Math.ceil(P * 3.5));
      continue;
    }
    P += Math.ceil(missing) + 5;
  }
  throw couldNot();
}

/** How many figures of a value (not 0) are sure. */
const known = ({ q, f }) => (q || f.e === 0n ? Infinity : (bitLength(f.m) - bitLength(f.e)) / BITS_PER_DIGIT);

function decimalResult(v, zero, F, digits) {
  if (zero) return { text: '0', node: exactNum('0'), number: 0, re: 0, im: 0, exact: v.q ? !F.assumed : v.f.e === 0n && !F.assumed };
  const { q } = v;
  const d = decimal(v, F, digits);
  // a whole number with no more figures than asked for is given in full
  const text = q?.isInteger && d.point <= digits ? q.n.toString() : writeDecimal(d);
  return { text, node: decimalNode(text), number: Number(text), re: Number(text), im: 0, exact: Boolean(q) && !F.assumed && isDecimal(q, d) };
}

/** [re, im], im not 0, as "a + bi". */
function complexResult([re, im], realZero, F, digits) {
  const imText = writeDecimal(decimal(im, F, digits));
  const negative = imText.startsWith('-');
  const size = imText.replace(/^-/, '');
  const unit = size === '1' ? 'i' : `${size}i`;
  const unitNode = size === '1' ? sym('i') : op('*', [decimalNode(size), sym('i')]);
  if (realZero) return { text: `${negative ? '-' : ''}${unit}`, node: negative ? op('neg', [unitNode]) : unitNode, number: NaN, re: 0, im: Number(imText), exact: false };
  const reText = writeDecimal(decimal(re, F, digits));
  return {
    text: `${reText} ${negative ? '-' : '+'} ${unit}`,
    node: op(negative ? '-' : '+', [decimalNode(reText), unitNode]),
    number: NaN, re: Number(reText), im: Number(imText), exact: false,
  };
}

/**
 * The sign of a constant: 1, -1 or 0 (0 too for what can't be told from it); NaN when it has no real value. Good for
 * numbers no double holds (e^(-1000)).
 */
export function signOf(node) {
  const { number, text } = approximate(node, { digits: 1 });
  return Number.isNaN(number) ? NaN : text === '0' ? 0 : text.startsWith('-') ? -1 : 1;
}

/** Approximate every constant part, keeping the unknowns: π x → 3.14159 x. */
export function approximateParts(node, options = {}) {
  const constant = (n) => freeSymbols(n).size === 0;
  const visit = (n) => {
    if (constant(n)) {
      if (n.type === 'num' && /^-?\d+$/.test(n.token)) return n;
      return approximate(n, options).node;
    }
    return isOp(n) ? op(n.op, n.args.map(visit)) : n;
  };
  return visit(node);
}
