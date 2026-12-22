// More shapes for simplify() to choose from, besides canceled, multiplied out, factored and the trig identities
// (trig.js). Each is the same expression written another way:
//
//   rationalized   1/(1 + √2) → √2 - 1: no root below the line, as 1/√2 is √2/2
//   denested       √(3 + 2√2) → √2 + 1
//   square         √(x² + 2x + 1) → |x + 1|: the root of a perfect square
//   logarithms     ln 6 - ln 2 → ln 3, ln 8/ln 2 → 3, ln(x²) - 2 ln x → 0
//   one power      2^(x + 1) - 2^x → 2^x: every exponential a power of one
//   factorials     (n + 1)!/n! → n + 1

import { op, sym, isOp, walk } from '../expr.js';
import { N, Q, isN, add, mul, pow, neg, canon, display, normal, termsOf, factorsOf, splitCoef, freeSymbols, settings, CasError } from './form.js';
import { expand, factorForm, cancel, drawFactored } from './poly.js';
import { rewrite } from './rules.js';
import { signOf } from './approx.js';
import { asPower, exponentialsIn, replaceAll } from './kernels.js';

const ONE = N(Q.ONE);
const TWO = N(Q.of(2));
const isRoot = (x) => x.k === 'mul' && x.fs.some((f) => isN(f.b) && isN(f.e) && f.e.q.equals(Q.HALF));

/** [{ node, id, prefer }]: `prefer` when it is wanted even if it is no shorter. */
export function otherShapes(cas, node) {
  if (settings.complex) return [];
  const out = [];
  const has = (...ops) => walk(node, 'pre').some(({ node: n }) => isOp(n) && ops.includes(n.op));
  const attempt = (id, name, make, prefer = false) => {
    try {
      const n = make();
      if (n && n.s !== node.s) out.push({ node: n, id, name, prefer });
    } catch (error) {
      if (!(error instanceof CasError)) throw error;   // no value on the way: not this shape
    }
  };
  if (has('sqrt')) {
    attempt('simplify.denest', 'A root inside a root', () => everywhere(node, denested), true);
    attempt('simplify.root-of-square', 'The root of a square', () => everywhere(node, rootOfSquare), true);
    attempt('simplify.rationalize', 'No root in the denominator', () => rationalized(node), true);
  }
  if (has('ln', 'log')) attempt('simplify.logs', 'Put the logarithms together', () => logarithms(cas, node));
  if (has('!')) {
    attempt('simplify.factorial', 'Write out the larger factorial', () => factorials(node));
    const last = out.at(-1);   // (n + 2)!/n! = (n + 1)(n + 2) is no shorter, but has no factorial left
    if (last?.id === 'simplify.factorial') last.prefer = !walk(last.node, 'pre').some(({ node: n }) => isOp(n) && n.op === '!');
  }
  if (has('^')) attempt('simplify.one-base', 'One base', () => onePower(node));
  return out;
}

/** node with f(part) in place of each part f changes, the inside ones first. */
function everywhere(node, f) {
  if (!isOp(node)) return node;
  const inside = op(node.op, node.args.map((a) => everywhere(a, f)));
  const changed = f(inside);
  return changed ? normal(changed) : inside;
}

// ---- roots --------------------------------------------------------------------------------------------

/** √(a + b√c) = √((a + r)/2) ± √((a - r)/2), when r = √(a² - b²c) is a fraction. */
function denested(n) {
  if (n.op !== 'sqrt' || freeSymbols(n).size) return null;
  const parts = termsOf(canon(n.args[0]));
  if (parts.length !== 2) return null;
  const [a, b] = isN(parts[0]) ? parts : [parts[1], parts[0]];
  if (!isN(a) || a.q.sign <= 0 || !isRoot(b)) return null;
  const square = mul([b, b]);
  const under = isN(square) ? a.q.mul(a.q).sub(square.q) : null;
  const r = under && under.sign >= 0 ? pow(N(under), N(Q.HALF)) : null;
  if (!r || !isN(r)) return null;
  const [u, v] = [a.q.add(r.q), a.q.sub(r.q)].map((q) => pow(N(q.mul(Q.HALF)), N(Q.HALF)));
  return display(add([u, splitCoef(b).coef.sign < 0 ? neg(v) : v]));
}

/** √(x² + 2x + 1) = |x + 1|. */
function rootOfSquare(n) {
  if (n.op !== 'sqrt' || !freeSymbols(n).size) return null;
  const x = canon(n.args[0]);
  if (x.k !== 'add') return null;
  const f = factorForm(x);
  const coef = f.coef.sign > 0 ? pow(N(f.coef), N(Q.HALF)) : null;
  const halves = f.factors.map((g) => (isN(g.exp) && g.exp.q.isInteger && g.exp.q.n % 2n === 0n ? { base: g.base, n: g.exp.q.mul(Q.HALF) } : null));
  if (!coef || !halves.every(Boolean)) return null;
  // |a|·|b| = |a·b|, and an even power needs no bars
  const odd = halves.filter((h) => h.n.n % 2n !== 0n);
  const even = halves.filter((h) => h.n.n % 2n === 0n);
  const bars = odd.length ? [canon(op('abs', [odd.map((h) => display(pow(h.base, N(h.n)))).reduce((a, b) => op('*', [a, b]))]))] : [];
  return display(mul([coef, ...even.map((h) => pow(h.base, N(h.n))), ...bars]));
}

/** Every denominator that is a number with square roots in it, a + b√c, made whole by its conjugate. */
function rationalized(node) {
  const fix = (x) => {
    if (x.k === 'add') return add(termsOf(x).map(fix));
    if (x.k !== 'mul') return x;
    let changed = false;
    const parts = [N(x.c)];   // the numbers, multiplied out together; what has letters stays as it is
    const others = [];
    for (const f of x.fs) {
      const whole = f.b.k === 'add' && isN(f.e) && f.e.q.isInteger && f.e.q.sign < 0 && f.e.q.n >= -4n && !freeSymbols(display(f.b)).size;
      const over = whole ? inverse(f.b, 4) : null;
      if (over) { changed = true; for (let k = f.e.q.n; k < 0n; k++) parts.push(over); } else (freeSymbols(display(pow(f.b, f.e))).size ? others : parts).push(pow(f.b, f.e));
    }
    if (!changed) return x;
    return mul([expand(mul(parts)), ...others]);
  };
  return display(fix(canon(node)));
}

/** 1/x for a sum of fractions and square roots of them, with a whole denominator; null when it isn't one. */
function inverse(x, depth) {
  if (isN(x)) return x.q.isZero ? null : N(x.q.inv());
  if (depth === 0) return null;
  const terms = termsOf(x);
  const roots = terms.filter((t) => !isN(t));
  if (!roots.length || !roots.every((t) => isRoot(t) && t.fs.length === 1)) return null;
  if (terms.length === 1) return pow(x, N(Q.MINUS_ONE));
  const one = roots[0].fs[0].b;
  const [with1, rest] = [terms.filter((t) => t.k === 'mul' && t.fs[0].b.q.equals(one.q)), terms.filter((t) => !(t.k === 'mul' && t.fs[0].b.q.equals(one.q)))];
  const conjugate = add([...rest, ...with1.map(neg)]);
  const under = inverse(expand(mul([x, conjugate])), depth - 1);
  return under && expand(mul([conjugate, under]));
}

// ---- logarithms, exponentials, factorials ---------------------------------------------------------------------

/**
 * Logarithms worked together: of numbers, by the powers they are (ln 8 = 3 ln 2) and then as one log; ln(x²) as 2 ln x
 * where ln x is there too, so that x is positive.
 */
function logarithms(cas, node) {
  const logs = walk(node, 'pre').map(({ node: n }) => n).filter((n) => isOp(n) && (n.op === 'ln' || n.op === 'log'));
  const inside = (n) => n.args.at(-1);
  const base = (n) => (n.op === 'ln' ? 'e' : n.args[0].s);
  const same = (n, u) => op(n.op, [...n.args.slice(0, -1), u]);
  if (logs.length < 2) return null;   // ln(1/2) on its own stays
  if (logs.some((n) => !freeSymbols(n).size)) {
    // 3 ln 2/ln 2; then ln 6 - ln 2, all the terms that are one number times a log
    let out = node;
    for (const n of logs) {
      const x = freeSymbols(n).size ? null : canon(inside(n));
      const p = x && isN(x) ? asPower(x.q) : null;
      if (p && p.k !== 1n) out = replaceAll(out, n, op('*', [display(N(new Q(p.k))), same(n, display(N(p.base)))]));
    }
    out = rewrite(normal(out), cas.set.view('simplify'), { format: cas.format }).node;
    if (out.s.split(' ').length < node.s.split(' ').length) return out;
    const joined = rewrite(normal(sumsOfLogs(node)), cas.set.view('simplify'), { format: cas.format }).node;
    if (joined.s !== node.s) return joined;
  }
  const known = new Set(logs.map((n) => `${base(n)} ${inside(n).s}`));
  let out = node;
  for (const n of logs) {
    const { coef, rest } = splitCoef(canon(inside(n)));
    if (!rest || rest.k !== 'mul' || coef.sign <= 0) continue;
    const parts = rest.fs.map((f) => ({ u: display(f.b), e: f.e }));
    if (!parts.every((p) => known.has(`${base(n)} ${p.u.s}`) || (!freeSymbols(p.u).size && signOf(p.u) > 0))) continue;
    out = replaceAll(out, n, display(add([...(coef.isOne ? [] : [canon(same(n, display(N(coef))))]), ...parts.map((p) => mul([p.e, canon(same(n, p.u))]))])));
  }
  return out === node ? null : normal(out);
}

/** ln 6 - ln 2 → ln 3 in every sum: the terms that are a whole number times the log of a number. */
function sumsOfLogs(n) {
  if (!isOp(n)) return n;
  if (n.op !== '+' && n.op !== '-') return op(n.op, n.args.map(sumsOfLogs));
  const numbers = [];
  const rest = [];
  for (const t of termsOf(canon(n))) {
    const { coef, rest: r } = splitCoef(t);
    const log = r && display(r);
    const x = log && isOp(log) && (log.op === 'ln' || log.op === 'log') && canon(log.args.at(-1));
    const alike = numbers[0]?.log;
    if (x && isN(x) && coef.isInteger && coef.abs().n <= 12n && (!alike || (alike.op === log.op && (log.op === 'ln' || alike.args[0].s === log.args[0].s)))) numbers.push({ log, q: x.q, k: coef.n });
    else rest.push(t);
  }
  if (numbers.length < 2) return op(n.op, n.args.map(sumsOfLogs));
  const { log } = numbers[0];
  const q = numbers.reduce((all, { q: x, k }) => all.mul(x.pow(k)), Q.ONE);
  return display(add([...rest, canon(op(log.op, [...log.args.slice(0, -1), display(N(q))]))]));
}

/** The exponentials as powers of one of them, u, and the expression worked out in u. */
function onePower(node) {
  for (const v of freeSymbols(node)) {
    const found = exponentialsIn(node, v);
    if (!found || found.count < 2) continue;
    const u = ['u', 'w', 'z'].find((name) => !freeSymbols(node).has(name));
    if (!u) return null;
    const x = canon(found.write(sym(u)));
    const c = cancel(x);
    const shape = normal(c ? drawFactored(c) : display(expand(x)));
    return normal(replaceAll(shape, sym(u), found.kernel));
  }
  return null;
}

/** n! and (n + 2)!, whole numbers apart: every one by the smallest, (n + 2)! = (n + 2)(n + 1)·n!. */
function factorials(node) {
  const all = [...new Map(walk(node, 'pre').filter(({ node: n }) => isOp(n) && n.op === '!' && freeSymbols(n).size).map(({ node: n }) => [n.s, n])).values()];
  if (all.length < 2) return null;
  const apart = all.map((n) => { const d = add([canon(n.args[0]), neg(canon(all[0].args[0]))]); return isN(d) && d.q.isInteger ? Number(d.q.n) : NaN; });
  const least = Math.min(...apart);
  if (!Number.isFinite(least) || apart.some((d) => d - least > 12)) return null;
  const small = all[apart.indexOf(least)];
  const m = canon(small.args[0]);
  const u = ['u', 'w', 'z'].find((name) => !freeSymbols(node).has(name));
  if (!u) return null;
  let out = node;
  all.forEach((n, i) => {
    const parts = Array.from({ length: apart[i] - least }, (_, k) => display(add([m, N(Q.of(apart[i] - least - k))])));
    out = replaceAll(out, n, parts.reduceRight((acc, p) => op('*', [p, acc]), sym(u)));
  });
  const x = canon(out);
  const c = cancel(x);
  return replaceAll(c ? drawFactored(c) : display(x), sym(u), small);
}
