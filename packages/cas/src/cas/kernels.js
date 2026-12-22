// Pieces the integration, limit and equation methods share: a node written from a template, a part replaced
// everywhere, the exponentials of an expression as powers of one of them, and plain numbers to hold an answer to.

import { op, sym, isOp, exactNum, parse } from '../expr.js';
import { N, isN, mul, canon, display, normal, freeSymbols, Q } from './form.js';
import { coefficients } from './poly.js';
import { exactRoot } from './rational.js';

const BINARY = new Set(['+', '-', '*', '/', '^', 'root', 'int', '=']);
const asNode = (p) => (p instanceof Q ? display(N(p)) : typeof p === 'number' ? display(N(Q.of(p))) : p);

/** A node from postfix with named parts: build('c x * r /', { c, x, r }). A part is a node, a Q or a whole number. */
export function build(text, parts = {}) {
  const stack = [];
  for (const token of text.split(' ')) {
    if (Object.hasOwn(parts, token)) stack.push(asNode(parts[token]));
    else if (/^\d+$/.test(token)) stack.push(exactNum(token));
    else if (BINARY.has(token)) { const b = stack.pop(); stack.push(op(token, [stack.pop(), b])); }
    else stack.push(op(token, [stack.pop()]));
  }
  return stack[0];
}

/** Every copy of target in node replaced. */
export function replaceAll(node, target, by) {
  if (node.s === target.s) return by;
  if (!isOp(node)) return node;
  return op(node.op, node.args.map((a) => replaceAll(a, target, by)));
}

/**
 * Steps worked on a part, rewritten as steps of the whole line: `whole(part)` puts a part back in it.
 * before/after stay the part; the path is dropped (null) where the line around it changed.
 */
export function lift(steps, whole) {
  return steps.map((s) => {
    const from = whole(parse(s.from)).s;
    const to = whole(parse(s.to)).s;
    return from === s.from && to === s.to ? s : { ...s, from, to, path: null };
  });
}

// ---- exponentials ---------------------------------------------------------------------------

const gcdOf = (a, b) => (b ? gcdOf(b, a % b) : a < 0n ? -a : a);
/** The largest fraction both are whole multiples of. */
const commonRate = (a, b) => new Q(gcdOf(a.n * b.d, b.n * a.d), a.d * b.d);

/** A number as a whole power of the smallest one it can be: 8 = 2³, 1/9 = 3⁻², 4/9 = (3/2)⁻². */
export function asPower(q) {
  if (q.sign <= 0 || q.isOne) return null;
  const inverse = q.n < q.d;
  if (q.n !== 1n && q.d !== 1n) {
    const over = inverse ? q.inv() : q;
    for (let k = 20; k > 1; k--) {
      const [n, d] = [exactRoot(over.n, k), exactRoot(over.d, k)];
      if (n !== null && d !== null) return { base: new Q(n, d), k: inverse ? BigInt(-k) : BigInt(k) };
    }
    return { base: over, k: inverse ? -1n : 1n };
  }
  const n = inverse ? q.d : q.n;
  for (let root = 2n; root * root <= n && root < 1000n; root++) {
    let [m, k] = [n, 0n];
    while (m % root === 0n) { m /= root; k++; }
    if (m === 1n) return { base: Q.of(root), k: inverse ? -k : k };
  }
  return { base: Q.of(n), k: inverse ? -1n : 1n };
}

/**
 * The exponentials with v in the exponent, all as powers of one: e^(2x) and e^(-x) of e^x, 4^x and 2^(x + 1) of 2^x.
 * { base, rate: Q, kernel: base^(rate·v), count, write(u): the node with the kernel written u }; null when there are
 * none, or they are not powers of one.
 */
export function exponentialsIn(node, v) {
  const found = new Map();   // .s → { rate: Q, rest }: base^(rate·v)·rest
  let base = null;
  const visit = (n) => {
    if (!isOp(n)) return true;
    if (n.op !== '^' || !freeSymbols(n.args[1]).has(v)) return n.args.every(visit);
    const [b, e] = n.args;
    if (freeSymbols(b).has(v)) return false;
    const cs = coefficients(canon(e), v);
    if (!cs || Math.max(...cs.keys()) !== 1 || !isN(cs.get(1))) return false;
    const x = canon(b);
    const power = isN(x) ? asPower(x.q) : { base: null, k: 1n };
    if (!power) return false;
    const root = power.base ? display(N(power.base)) : normal(b);
    if (base && base.s !== root.s) return false;
    base = root;
    found.set(n.s, { rate: cs.get(1).q.mul(new Q(power.k)), rest: cs.has(0) ? canon(op('^', [b, display(cs.get(0))])) : N(Q.ONE) });
    return true;
  };
  if (!visit(node) || !base) return null;
  const rates = [...found.values()].map((f) => f.rate);
  const rate = rates.reduce(commonRate).abs();
  const write = (n, u) => {
    const f = found.get(n.s);
    if (f) return display(mul([f.rest, canon(op('^', [u, display(N(f.rate.div(rate)))]))]));
    return isOp(n) ? op(n.op, n.args.map((a) => write(a, u))) : n;
  };
  return { base, rate, kernel: normal(op('^', [base, display(mul([N(rate), canon(sym(v))]))])), count: found.size, write: (u) => write(node, u) };
}

// ---- plain numbers, to hold an answer to ---------------------------------------------------------

const UNARY = {
  neg: (x) => -x, abs: Math.abs, sqrt: Math.sqrt, ln: (x) => (x > 0 ? Math.log(x) : NaN), sin: Math.sin, cos: Math.cos, tan: Math.tan,
  sec: (x) => 1 / Math.cos(x), csc: (x) => 1 / Math.sin(x), cot: (x) => 1 / Math.tan(x), sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan, arcsec: (x) => Math.acos(1 / x), arccsc: (x) => Math.asin(1 / x), arccot: (x) => Math.PI / 2 - Math.atan(x),
  arcsinh: Math.asinh, arccosh: Math.acosh, arctanh: Math.atanh,
};

/** node as an ordinary number, its letters from env; NaN where it has no real value, or is not known here. */
export function numberAt(node, env) {
  if (node.type === 'num') { const c = canon(node); return isN(c) ? c.q.toNumber() : NaN; }
  if (node.type === 'sym') return node.token === 'e' ? Math.E : node.token === 'pi' || node.token === 'π' ? Math.PI : env[node.token] ?? NaN;
  const [a, b] = node.args.map((x) => numberAt(x, env));
  switch (node.op) {
    case '+': return a + b;
    case '-': return a - b;
    case '*': return a * b;
    case '/': return b === 0 ? NaN : a / b;
    case 'log': return a > 0 && a !== 1 && b > 0 ? Math.log(b) / Math.log(a) : NaN;
    case 'root': return b < 0 && a % 2 ? -((-b) ** (1 / a)) : b ** (1 / a);
    case '^': {
      if (a >= 0 || Number.isInteger(b)) return a === 0 && b < 0 ? NaN : a ** b;
      const e = canon(node.args[1]);   // (-8)^(2/3) = 4: an odd root of a negative number is real
      return isN(e) && e.q.d % 2n ? (e.q.n % 2n ? -1 : 1) * (-a) ** b : NaN;
    }
    default: return UNARY[node.op]?.(a) ?? NaN;
  }
}

const POINTS = [-3.31, -2.63, -1.71, -1.13, -0.71, -0.37, -0.083, 0.057, 0.23, 0.41, 0.62, 0.87, 1.31, 1.73, 2.21, 2.93, 3.77, 4.42];
const FAR = [5.9, 7.7, 11.3, 17.9, 31.7, 57.3, 103.9, 311.7, 1013.3].flatMap((x) => [x, -x]);

/** Is F′ + h = f, at every point of a spread where all have a number? false where too few points can tell. */
export function isAntiderivative(F, f, v, h = exactNum('0')) {
  const letters = [...new Set([...freeSymbols(F), ...freeSymbols(f), ...freeSymbols(h)])].filter((name) => name !== v);
  // the letters positive, then of mixed signs: √(a²) is |a|, not a
  const rounds = letters.length ? [1, -1] : [1];
  return rounds.every((sign) => {
    const env = Object.fromEntries(letters.map((name, i) => [name, (i % 2 ? 1 : sign) * (1.37 + 0.61 * i)]));
    const at = (n, x) => numberAt(n, { ...env, [v]: x });
    let good = 0;
    for (const points of [POINTS, FAR]) {
      for (const x of points) {
        const whole = at(f, x);
        const want = whole - at(h, x);
        if (!Number.isFinite(want)) continue;
        const slope = (d) => (at(F, x + d) - at(F, x - d)) / (2 * d);
        const d = 1e-3 * Math.max(1, Math.abs(x) / 4);
        const [s1, s2, s3] = [slope(d), slope(d / 2), slope(d / 4)];
        const [r1, r2] = [(4 * s2 - s1) / 3, (4 * s3 - s2) / 3];
        const size = Math.max(1e-3, Math.abs(want), 1e-5 * Math.abs(whole));
        if (!Number.isFinite(r2) || Math.abs(r1 - r2) > 1e-6 * size) continue;   // no slope to be had here
        if (Math.abs(r2 - want) > 1e-5 * size) return false;
        good++;
      }
      if (good >= 4) return true;
    }
    return good >= 3;
  });
}

/** ∫ f from a to b in plain numbers (tanh-sinh), for f with no pole between them. */
export function quadrature(f, v, a, b) {
  const sum = (h) => {
    let total = 0;
    for (let t = -4; t <= 4 + h / 2; t += h) {
      const u = (Math.PI / 2) * Math.sinh(t);
      const x = a + (b - a) / (1 + Math.exp(-2 * u));
      const y = x <= a || x >= b ? 0 : numberAt(f, { [v]: x });
      if (Number.isFinite(y)) total += y * (Math.PI / 2) * Math.cosh(t) / Math.cosh(u) ** 2;
    }
    return (total * h * (b - a)) / 2;
  };
  const [rough, fine] = [sum(1 / 16), sum(1 / 32)];
  return Math.abs(rough - fine) <= 1e-6 * Math.max(1, Math.abs(fine)) ? fine : NaN;
}
