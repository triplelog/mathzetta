// Solving equations for one unknown, and linear systems.
//
// The order of attack, for L = R:
//   1. everything with the unknown on the left, the rest on the right (move)
//   2. one term with the unknown: divide by its coefficient, then undo the
//      outermost function with an isolate rule (rules/cas/solve.yaml), and repeat
//   3. several terms: a polynomial (factor over the rationals, the quadratic
//      formula, rational roots), a product equal to 0 (each factor), a fraction
//      (clear the denominator), or a polynomial in e^x, sin x … (substitute)
//   4. if allowed (approximate), numeric roots
// Every answer is checked in the original equation; answers that don't fit
// (√ squared, ln of a negative, a zero denominator) are dropped, with a step.

import { op, sym, isOp, walk, replaceAt, exactNum } from '../expr.js';
import {
  N, isN, add, mul, neg, div, pow, powFactor, canon, display, normal, termsOf, splitCoef, factorsOf, freeSymbols, keyOf, Q, CasError, settings, imaginaryUnit,
} from './form.js';
import { coefficients, rationalCoefficients, factorForm, drawFactored, together, mentions, rationalRoots, expand } from './poly.js';
import { rewrite } from './rules.js';
import { approximate } from './approx.js';

const eq = (l, r) => op('=', [l, r]);
const ZERO_NODE = normal(op('+', [sym('x'), op('neg', [sym('x')])]));
const isEquation = (n) => isOp(n) && n.op === '=';

/**
 * @param {object} cas  { set, step(id, name, tags, from, to, values), format }
 * @returns {{ solutions: node[], unsolved: node[], steps }}
 */
export function solveEquation(cas, input, v, options = {}) {
  const steps = [];
  const record = (id, name, tags, from, to, values = {}) => steps.push(cas.step(id, name, tags, from, to, values));
  record.raw = (s) => steps.push(s);
  const original = isEquation(input) ? input : eq(input, ZERO_NODE);
  const start = eq(normal(original.args[0]), normal(original.args[1]));
  if (start.s !== original.s) record('normal', 'Work out each side', ['tidy', 'arithmetic'], original, start);
  const found = [];
  const unsolved = [];
  const numericFound = new Set();
  found.numeric = numericFound;
  solveBranch(cas, start, v, options, record, found, unsolved, 0);

  // Check each answer in the original equation, and keep each once.
  const out = [];
  const seen = new Set();
  // an answer in letters is written as one canceled fraction when that is shorter (b·c/(a - c), not b·c/(a·(1 - c/a)))
  const tidy = (n) => (freeSymbols(n).size && cas.simplify ? cas.simplify(n, { steps: false }).result : rewrite(n, cas.set.view('simplify'), { format: cas.format }).node);
  const periodOf = new Map();   // an answer → how often it repeats (null: not evenly)
  // numeric roots stay as their decimals (the normal form would make them fractions)
  for (const raw of found) {
    const value = numericFound.has(raw) ? raw : tidy(raw);
    const k = value.s;
    if (seen.has(k)) continue;
    seen.add(k);
    // numeric roots are as close as their digits, not exact: they are not checked
    const why = numericFound.has(raw) ? null : check(original, v, value);
    if (why) {
      record('solve.reject', 'Check the answer', ['check'], eq(sym(v), value), eq(sym(v), value), { value, reason: why });
      continue;
    }
    if (found.periodOf?.has(raw)) periodOf.set(value, found.periodOf.get(raw));
    out.push(value);
  }
  out.sort(byValue);
  // on an interval: every answer in it (a repeating one at each of its repeats), and only those
  if (options.interval) {
    const listed = inInterval(cas, out, periodOf, options.interval, (n) => tidy(n), original, v);
    if (listed.uneven) unsolved.push(...listed.uneven);
    // (the step from the answers of one period to these is added by the caller, after the chain's last line)
    return { solutions: listed.values, base: out, unsolved, steps, always: unsolved.some((e) => e.always), periodic: false, period: null,
      interval: [listed.lo, listed.hi] };
  }
  // answers that repeat (a periodic function was undone): one period of them is given, and how often they repeat
  // when every branch agrees on it
  const periods = found.periods ?? [];
  const period = out.length && periods.length && periods.every((p) => p && p.s === periods[0].s) ? periods[0] : null;
  return { solutions: out, unsolved, steps, always: unsolved.some((e) => e.always), periodic: periods.length > 0 && out.length > 0, period };
}

const MAX_IN_INTERVAL = 200;

/**
 * The answers in [lo, hi]: a repeating answer at each of its repeats there (s + k·period), the others if they are in
 * it. An answer that repeats unevenly (sin(x²) = 0) can't be listed: its equation is returned as `uneven`.
 */
function inInterval(cas, answers, periodOf, [loIn, hiIn], tidy, original, v) {
  const lo = normal(cas.node(loIn)), hi = normal(cas.node(hiIn));
  const a = numeric(lo), b = numeric(hi);
  if (!a || !b || Math.abs(a.im) > 1e-12 || Math.abs(b.im) > 1e-12) throw new CasError('the interval is two numbers, lo and hi');
  if (a.re > b.re) throw new CasError('the interval starts after it ends');
  const within = (x) => x >= a.re - 1e-9 && x <= b.re + 1e-9;
  const values = [];
  const seen = new Set();
  const keep = (n) => { if (!seen.has(n.s)) { seen.add(n.s); values.push(n); } };
  let uneven = null;
  for (const s of answers) {
    const at = numeric(s);
    if (!at || Math.abs(at.im) > 1e-12) continue;
    const period = periodOf.get(s);
    if (period === undefined) { if (within(at.re)) keep(s); continue; }
    if (period === null) { uneven = [original]; if (within(at.re)) keep(s); continue; }
    const p = numeric(period).re;
    const first = Math.ceil((a.re - at.re) / p - 1e-9), last = Math.floor((b.re - at.re) / p + 1e-9);
    if (last - first + 1 > MAX_IN_INTERVAL) throw new CasError(`more than ${MAX_IN_INTERVAL} answers in that interval`);
    for (let k = first; k <= last; k++) {
      const n = k === 0 ? s : tidy(display(add([canon(s), mul([N(Q.of(k)), canon(period)])])));
      if (!check(original, v, n)) keep(n);
    }
  }
  values.sort(byValue);
  return { values, lo, hi, uneven };
}

/** Real answers first, smallest first; then complex ones by real part, then imaginary. */
function byValue(a, b) {
  const x = numeric(a);
  const y = numeric(b);
  if (x === null || y === null) return a.s < b.s ? -1 : 1;
  return (Math.abs(x.im) > 0) - (Math.abs(y.im) > 0) || x.re - y.re || x.im - y.im;
}

function numeric(node) {
  if (freeSymbols(node).size) return null;
  try {
    const { re, im } = approximate(node, { digits: 20 });
    return { re, im };
  } catch {
    return null;
  }
}

/** Why value doesn't solve the original equation, or null when it does (or can't be told numerically). */
function check(original, v, value) {
  const [L, R] = original.args;
  const others = new Set([...freeSymbols(L), ...freeSymbols(R), ...freeSymbols(value)]);
  others.delete(v);
  if (others.size) return null;
  const at = (n) => substitute(n, v, value);
  try {
    const l = approximate(at(L), { digits: 40 });
    const r = approximate(at(R), { digits: 40 });
    const size = Math.max(1, Math.hypot(l.re, l.im), Math.hypot(r.re, r.im));
    if (Math.hypot(l.re - r.re, l.im - r.im) > 1e-12 * size) return 'it does not make the two sides equal';
    return null;
  } catch (error) {
    return `the original equation has no value there (${error.message})`;
  }
}

export function substitute(node, v, value) {
  if (node.type === 'sym') return node.token === v ? value : node;
  if (!isOp(node)) return node;
  return op(node.op, node.args.map((a) => substitute(a, v, value)));
}

const MAX_DEPTH = 24;

function solveBranch(cas, equation, v, options, record, found, unsolved, depth) {
  if (depth > MAX_DEPTH) return giveUp(cas, equation, v, options, record, found, unsolved);
  // more than one answer written as ± or "or": split them
  const split = splitAnswers(equation);
  if (split.length > 1) {
    record('solve.split', 'Two cases', ['split', 'minor'], equation, split.reduce((acc, e) => (acc ? op('|', [acc, e]) : e), null));
    for (const e of split) solveBranch(cas, e, v, options, record, found, unsolved, depth + 1);
    return;
  }
  // ±0 is one answer, 0: carry on with it (x² = 0 has the solution 0)
  if (split.length === 1 && split[0].s !== equation.s) return solveBranch(cas, split[0], v, options, record, found, unsolved, depth + 1);
  const [L, R] = equation.args;
  // done: x = value
  if (L.type === 'sym' && L.token === v && !mentions(canon(R), v)) {
    found.push(R);
    return;
  }
  const E = add([canon(L), neg(canon(R))]);
  if (!mentions(E, v)) {
    if (isN(E) && E.q.isZero) {
      record('solve.always', 'Always true', ['check'], equation, equation, { v });
      unsolved.push(Object.assign(Object.create(equation), { always: true }));
      return;
    }
    record('solve.never', 'No solution', ['check'], equation, equation, { v });
    return;
  }
  const withV = termsOf(E).filter((t) => mentions(t, v));
  const without = termsOf(E).filter((t) => !mentions(t, v));
  const D = add(withV);
  const F = neg(add(without));

  // complex: a polynomial has as many roots as its degree, so x⁴ = 16 goes to the polynomial methods (±2, ±2i)
  if (settings.complex) {
    const cs = coefficients(E, v);
    if (cs && [...cs.values()].every((c) => !mentions(c, v)) && Math.max(...cs.keys()) >= 2) {
      const zero = eq(display(E), ZERO_NODE);
      if (zero.s !== equation.s) record('solve.one-side', 'Everything on one side', ['move', 'minor'], equation, zero, { v });
      return solvePolynomial(cas, E, cs, v, options, record, found, unsolved, depth, zero);
    }
  }
  if (withV.length === 1) return isolate(cas, equation, D, F, v, options, record, found, unsolved, depth);

  // several terms with the unknown
  const zero = eq(display(E), ZERO_NODE);
  const cs = coefficients(E, v);
  if (cs && [...cs.values()].every((c) => !mentions(c, v)) && Math.max(...cs.keys()) >= 2) {
    if (zero.s !== equation.s) record('solve.one-side', 'Everything on one side', ['move', 'minor'], equation, zero, { v });
    return solvePolynomial(cas, E, cs, v, options, record, found, unsolved, depth, zero);
  }
  // the unknown to the first power in several terms, with letters or π beside it (a·x + b·x = c): collect them
  if (cs && Math.max(...cs.keys()) === 1 && [...cs.values()].every((c) => !mentions(c, v))) {
    const a = cs.get(1);
    const D1 = mul([a, canon(sym(v))]);
    const F1 = neg(cs.get(0) ?? N(Q.ZERO));
    const collected = eq(display(D1), display(F1));
    record('solve.collect', 'Collect the terms', ['move', 'minor'], equation, collected, { v, a: display(a) });
    return isolate(cas, collected, D1, F1, v, options, record, found, unsolved, depth);
  }
  // a product is 0 when a factor is
  const f = factorForm(E);
  const vFactors = f.factors.filter((g) => (mentions(g.base, v) || mentions(g.exp, v)) && !(isN(g.exp) && g.exp.q.sign < 0));
  if (vFactors.length >= 2 || (vFactors.length === 1 && f.factors.length > 1)) {
    const factored = eq(drawFactored(f), ZERO_NODE);
    if (zero.s !== equation.s) record('solve.one-side', 'Everything on one side', ['move', 'minor'], equation, zero, { v });
    if (factored.s !== zero.s) record('solve.factor', 'Factor', ['factor'], zero, factored, {});
    // e^x (any power of a positive number) is never 0: divide it away, the rest must be 0
    const never = vFactors.filter((g) => neverZero(powFactor(g.base, g.exp)));
    if (never.length) {
      const kept = vFactors.filter((g) => !never.includes(g));
      const rest = eq(kept.length ? drawFactored({ coef: Q.ONE, factors: kept }) : display(N(Q.ONE)), ZERO_NODE);
      record('solve.never-zero', 'A factor that is never zero', ['move'], factored, rest, { f: display(mul(never.map((g) => powFactor(g.base, g.exp)))) });
      if (!kept.length) { record('solve.never', 'No solution', ['check'], rest, rest, { v }); return; }
      if (kept.length === 1) return solveBranch(cas, eq(display(kept[0].base), ZERO_NODE), v, options, record, found, unsolved, depth + 1);
      return solveBranch(cas, rest, v, options, record, found, unsolved, depth + 1);
    }
    const cases = vFactors.map((g) => eq(display(g.base), ZERO_NODE));
    if (cases.length > 1) record('solve.zero-product', 'A product is zero when a factor is', ['split'], factored, cases.reduce((acc, e) => (acc ? op('|', [acc, e]) : e), null), {});
    for (const c of cases) solveBranch(cas, c, v, options, record, found, unsolved, depth + 1);
    return;
  }
  // a fraction: multiply out the denominator
  const t = together(E);
  if (mentions(t.den, v)) {
    const cleared = eq(display(t.num), ZERO_NODE);
    record('solve.clear-denominator', 'Clear the denominator', ['move'], equation, cleared, { den: display(t.den) });
    return solveBranch(cas, cleared, v, options, record, found, unsolved, depth + 1);
  }
  // one root (or absolute value) among polynomial terms: get it alone, then undo it
  const algebraic = withV.filter((t) => !isPolynomialIn(t, v));
  if (algebraic.length === 1 && /\b(sqrt|root|abs)\b/.test(display(algebraic[0]).s)) {
    return isolate(cas, equation, algebraic[0], neg(add(termsOf(E).filter((t) => t !== algebraic[0]))), v, options, record, found, unsolved, depth);
  }
  // a·sin u + b·cos u = 0: divide by cos u, tan u = -b/a
  const linear = sinCosLinear(E, v);
  if (linear) {
    const next = eq(op('tan', [linear.u]), display(neg(div(linear.b, linear.a))));
    if (zero.s !== equation.s) record('solve.one-side', 'Everything on one side', ['move', 'minor'], equation, zero, { v });
    record('solve.sin-cos', 'Divide by the cosine', ['trig'], zero, next, { u: linear.u });
    return solveBranch(cas, next, v, options, record, found, unsolved, depth + 1);
  }
  // sin u and even powers of cos u (or the other way round): cos² u = 1 - sin² u makes it one function
  const one = pythagorean(E, v);
  if (one) {
    if (zero.s !== equation.s) record('solve.one-side', 'Everything on one side', ['move', 'minor'], equation, zero, { v });
    record('solve.pythagorean', 'Use sin² + cos² = 1', ['trig'], zero, eq(display(one.E), ZERO_NODE), { u: one.u, from: sym(one.from), to: sym(one.to), fromName: sym(one.from === 'sin' ? 'sine' : 'cosine'), toName: sym(one.to === 'sin' ? 'sine' : 'cosine') });
    return solveBranch(cas, eq(display(one.E), ZERO_NODE), v, options, record, found, unsolved, depth + 1);
  }
  // a polynomial in e^x, sin x, ln x …: substitute
  const sub = substitution(E, v);
  if (sub) {
    const u = sub.symbol;
    record('solve.substitute', 'Substitute', ['substitute'], zero, eq(display(sub.poly), ZERO_NODE), { u: sym(u), kernel: display(sub.kernel) });
    const inner = [];
    solveBranch(cas, eq(display(sub.poly), ZERO_NODE), u, options, record, inner, unsolved, depth + 1);
    for (const value of inner) {
      // back from u to what it stood for, as a step: the lines that follow are about the unknown again
      const back = eq(display(sub.kernel), value);
      record('solve.back', 'Substitute back', ['substitute'], eq(sym(u), value), back, { u: sym(u), kernel: display(sub.kernel) });
      solveBranch(cas, back, v, options, record, found, unsolved, depth + 1);
    }
    return;
  }
  return giveUp(cas, zero, v, options, record, found, unsolved);
}

/** One term D with the unknown, = F: divide by its constant factors, then undo its outer function. */
function isolate(cas, equation, D, F, v, options, record, found, unsolved, depth) {
  let current = eq(display(D), display(F));
  if (current.s !== equation.s) record('solve.move', 'Move the terms', ['move', 'minor'], equation, current, { v });
  // divide by everything that doesn't mention the unknown
  const { coef, rest } = splitCoef(D);
  const parts = rest ? factorsOf(rest) : [];
  const constant = mul([N(coef), ...parts.filter((f) => !mentions(f, v))]);
  if (!(isN(constant) && constant.q.isOne)) {
    const g = mul(parts.filter((f) => mentions(f, v)));
    const next = eq(display(g), display(div(F, constant)));
    // x/2 = 3: multiply by 2 (rather than divide by 1/2)
    const byReciprocal = isN(constant) && !constant.q.isInteger && (constant.q.n === 1n || constant.q.n === -1n);
    record(byReciprocal ? 'solve.multiply' : 'solve.divide', byReciprocal ? 'Multiply both sides' : 'Divide both sides', ['move', 'minor'], current, next,
      { by: display(byReciprocal ? N(constant.q.inv()) : constant), v });
    current = next;
    // what is left is a sum, c·(a·x + b) = d with letters (cos(x·y)·(x·y′ + y) = 1): solve that as it stands
    if (g.k === 'add') return solveBranch(cas, current, v, options, record, found, unsolved, depth + 1);
  }
  if (current.args[0].type === 'sym' && current.args[0].token === v) {
    found.push(current.args[1]);
    return;
  }
  // a product (or fraction) equal to 0: each factor on top can be the 0
  const rhs = canon(current.args[1]);
  if (isN(rhs) && rhs.q.isZero) {
    const lhs = canon(current.args[0]);
    const top = factorsOf(lhs).filter((f) => mentions(f, v) && !isDenominator(f) && !neverZero(f));
    const never = factorsOf(lhs).filter((f) => mentions(f, v) && !isDenominator(f) && neverZero(f));
    if (never.length && top.length) {
      const rest = eq(display(mul(top)), ZERO_NODE);
      record('solve.never-zero', 'A factor that is never zero', ['move'], current, rest, { f: display(mul(never)) });
      return solveBranch(cas, rest, v, options, record, found, unsolved, depth + 1);
    }
    if (never.length && !factorsOf(lhs).some((f) => mentions(f, v) && isDenominator(f))) {
      record('solve.never', 'No solution', ['check'], current, current, { v });
      return;
    }
    if (!top.length && factorsOf(lhs).some((f) => mentions(f, v))) {   // 1/x = 0: nothing on top can be 0
      record('solve.never', 'No solution', ['check'], current, current, {});
      return;
    }
    if (top.length > 1 || top.length < factorsOf(lhs).filter((f) => mentions(f, v)).length) {
      const cases = top.map((f) => eq(display(baseOf(f)), ZERO_NODE));
      record('solve.zero-product', 'A product is zero when a factor is', ['split'], current, cases.reduce((acc, e) => (acc ? op('|', [acc, e]) : e), null), {});
      for (const c of cases) solveBranch(cas, c, v, options, record, found, unsolved, depth + 1);
      return;
    }
  }
  // undo the outermost function with a rule
  const r = rewrite(current, cas.set.view('isolate'), { format: cas.format, maxSteps: 1, variable: v });
  if (r.steps.length) {
    const period = notePeriod(r.steps[0], current, v, found);
    steps(record, r.steps);
    const first = found.length;
    solveBranch(cas, r.node, v, options, record, found, unsolved, depth + 1);
    // each answer of this branch repeats as this function does (the innermost periodic function says)
    if (period !== undefined) {
      found.periodOf ??= new Map();
      for (const n of found.slice(first)) if (!found.periodOf.has(n)) found.periodOf.set(n, period);
    }
    return;
  }
  // the unknown above and below, x/(x + 1) = 2: multiply both sides by what is below
  const below = factorsOf(canon(current.args[0])).filter((f) => mentions(f, v) && isDenominator(f));
  if (below.length && !(isN(rhs) && rhs.q.isZero)) {
    const den = pow(mul(below), N(Q.MINUS_ONE));
    const cleared = eq(display(mul([canon(current.args[0]), den])), display(expand(mul([rhs, den]))));
    record('solve.clear-denominator', 'Clear the denominator', ['move'], current, cleared, { den: display(den) });
    return solveBranch(cas, cleared, v, options, record, found, unsolved, depth + 1);
  }
  // brackets round the unknown, x(x - 2) = 3: multiplied out it is a polynomial
  const lhs = canon(current.args[0]);
  const open = expand(lhs);
  const cs = keyOf(open) !== keyOf(lhs) ? coefficients(open, v) : null;
  if (cs && [...cs.values()].every((c) => !mentions(c, v)) && termsOf(open).length > 1) {
    const opened = eq(display(open), current.args[1]);
    record('solve.expand', 'Multiply out', ['expand'], current, opened, { v });
    return solveBranch(cas, opened, v, options, record, found, unsolved, depth + 1);
  }
  // the unknown in a power's exponent and base, inside an unknown function …
  return giveUp(cas, current, v, options, record, found, unsolved);
}

/** A power of a positive number (e^x, 2^(x + 1)): never 0, so it can be divided away. */
function neverZero(f) {
  const d = display(f);
  if (!isOp(d) || d.op !== '^') return false;
  const base = canon(d.args[0]);
  return (base.type === 'sym' && (base.token === 'e' || base.token === '=e')) || (isN(base) && base.q.sign > 0) || display(base).s === 'e';
}

const isDenominator = (f) => f.k === 'mul' && f.c.isOne && f.fs.length === 1 && isN(f.fs[0].e) && f.fs[0].e.q.sign < 0;
const baseOf = (f) => (f.k === 'mul' && f.c.isOne && f.fs.length === 1 && isN(f.fs[0].e) && f.fs[0].e.q.sign > 0 ? f.fs[0].b : f);
const isPolynomialIn = (x, v) => {
  const cs = coefficients(x, v);
  return Boolean(cs) && [...cs.values()].every((c) => !mentions(c, v));
};

/**
 * A rule that undid a periodic function (its tags say how often the function repeats: `period-2pi`, `period-pi`)
 * gives the answers of one period only. How often they repeat in the unknown is noted on `found.periods`: the
 * function's period over |a| when its argument is a·v + b, or null when the argument is anything else (sin(x²) = 0:
 * the answers do not repeat evenly).
 */
function notePeriod(step, equation, v, found) {
  const tag = (step.tags ?? []).find((t) => t === 'period-2pi' || t === 'period-pi');
  if (!tag) return;
  found.periods ??= [];
  const inside = equation.args[0].args?.[0];
  let period = null;
  try {
    const cs = inside ? coefficients(expand(canon(inside)), v) : null;
    const a = cs && [...cs.keys()].every((d) => d === 0 || d === 1) ? cs.get(1) : null;
    if (a && !mentions(a, v) && isN(a) && !a.q.isZero) {
      period = display(mul([N(new Q(tag === 'period-2pi' ? 2n : 1n, 1n).div(a.q.abs())), canon(sym('pi'))]));
    }
  } catch { /* not a·v + b: no even period */ }
  found.periods.push(period);
  return period;
}

function steps(record, list) {
  for (const s of list) record.raw(s);
}

function splitAnswers(equation) {
  const out = [];
  const visit = (e) => {
    if (isOp(e) && e.op === '|') { e.args.forEach(visit); return; }
    if (!isEquation(e)) { out.push(e); return; }
    // the first ± on the right gives two equations
    const R = e.args[1];
    const at = walk(R, 'pre').find(({ node }) => isOp(node) && node.op === 'pm');
    if (!at) { out.push(e); return; }
    const inside = at.node.args[0];
    const plus = normal(replaceAt(R, at.path, inside));
    const minus = normal(replaceAt(R, at.path, op('neg', [inside])));
    visit(eq(e.args[0], plus));
    if (minus.s !== plus.s) visit(eq(e.args[0], minus));
  };
  visit(equation);
  return out;
}

function solvePolynomial(cas, E, cs, v, options, record, found, unsolved, depth, zero) {
  const degree = Math.max(...cs.keys());
  const rational = rationalCoefficients(cs);
  // complex: a xⁿ + b = 0 has n roots, |r|^(1/n)·(cos θ + i sin θ) with θ = (arg r + 2πk)/n
  if (settings.complex && degree >= 3 && degree <= 64 && rational && rational.every((c, d) => d === 0 || d === degree || c.isZero) && !rational[0].isZero) {
    const r = rational[0].neg().div(rational[degree]);
    const size = pow(N(r.abs()), N(new Q(1n, BigInt(degree))));
    const roots = [];
    for (let k = 0; k < degree; k++) {
      // θ = (arg r + 2πk)/n, as a multiple of π: (0 or 1 + 2k)/n
      const turn = N(new Q(BigInt((r.sign < 0 ? 1 : 0) + 2 * k), BigInt(degree)));
      const angle = mul([turn, canon(sym('pi'))]);
      const value = op('*', [display(size), op('+', [op('cos', [display(angle)]), op('*', [sym('i'), op('sin', [display(angle)])])])]);
      roots.push(rewrite(value, cas.set.view('simplify'), { format: cas.format }).node);
    }
    record('solve.roots', 'All n roots', ['complex'], zero, roots.map((x) => eq(sym(v), x)).reduce((acc, e) => (acc ? op('|', [acc, e]) : e)), { v, n: String(degree), last: String(degree - 1), r: display(N(r)) });
    found.push(...roots);
    return;
  }
  // a quadratic in x^k (x⁴ - 5x² + 4, x⁶ - 9x³ + 8): let u = x^k first
  if (polynomialInPower(cs) === degree / 2 && degree >= 4) return substitutePower(cas, cs, degree / 2, v, options, record, found, unsolved, depth, zero);
  // factor when the rationals allow it
  if (rational) {
    const { roots } = rationalRoots(rational);
    if (roots.length) {
      const f = factorForm(E);
      const factored = eq(drawFactored(f), ZERO_NODE);
      if (f.factors.length > 1 || f.factors.some((g) => !(isN(g.exp) && g.exp.q.isOne))) {
        record('solve.factor', 'Factor', ['factor'], zero, factored, {});
        const cases = f.factors.filter((g) => mentions(g.base, v)).map((g) => eq(display(g.base), ZERO_NODE));
        if (cases.length > 1) record('solve.zero-product', 'A product is zero when a factor is', ['split'], factored, cases.reduce((acc, e) => (acc ? op('|', [acc, e]) : e), null), {});
        for (const c of cases) solveBranch(cas, c, v, options, record, found, unsolved, depth + 1);
        return;
      }
    }
  }
  // a polynomial in x^k (3x⁴ + 2x² - 1): write u for x^k, solve for u, then x^k = each u
  const k = polynomialInPower(cs);
  if (k >= 2 && degree > 2 && degree / k <= 4) return substitutePower(cas, cs, k, v, options, record, found, unsolved, depth, zero);
  if (degree === 2) {
    const a = cs.get(2);
    const b = cs.get(1) ?? N(Q.ZERO);
    const c = cs.get(0) ?? N(Q.ZERO);
    const D = add([pow(b, N(Q.of(2))), mul([N(Q.of(-4)), a, c])]);
    if (isN(D) && D.q.sign < 0 && !settings.complex) {
      record('solve.no-real', 'No real solutions', ['quadratic'], zero, zero, { D: display(D) });
      return;
    }
    const twoA = mul([N(Q.of(2)), a]);
    const root = pow(D, N(Q.HALF));
    const plus = display(div(add([neg(b), root]), twoA));
    const minus = display(div(add([neg(b), neg(root)]), twoA));
    const answers = plus.s === minus.s ? eq(sym(v), plus) : op('|', [eq(sym(v), plus), eq(sym(v), minus)]);
    const imaginary = settings.complex && isN(D) && D.q.sign < 0;
    record(imaginary ? 'solve.quadratic-complex' : 'solve.quadratic', 'The quadratic formula', ['quadratic'], zero, answers, { a: display(a), b: display(b), c: display(c), D: display(D), root: display(root), v });
    found.push(plus);
    if (minus.s !== plus.s) found.push(minus);
    return;
  }
  return giveUp(cas, zero, v, options, record, found, unsolved);
}

const gcdNumber = (a, b) => (b ? gcdNumber(b, a % b) : a);
/** The largest k with every power a multiple of k (x⁴ - 5x² + 4: 2). */
const polynomialInPower = (cs) => [...cs.keys()].filter((d) => d > 0).reduce((g, d) => gcdNumber(g, d), 0);

/** A polynomial in x^k: write u for x^k, solve for u, then x^k = each u. */
function substitutePower(cas, cs, k, v, options, record, found, unsolved, depth, zero) {
  const u = v === 'u' ? 'w' : 'u';
  const kernel = pow(canon(sym(v)), N(Q.of(k)));
  const poly = add([...cs.entries()].map(([d, c]) => mul([c, pow(canon(sym(u)), N(Q.of(d / k)))])));
  record('solve.substitute', 'Substitute', ['substitute'], zero, eq(display(poly), ZERO_NODE), { u: sym(u), kernel: display(kernel) });
  const inner = [];
  solveBranch(cas, eq(display(poly), ZERO_NODE), u, options, record, inner, unsolved, depth + 1);
  for (const value of inner) {
    const back = eq(display(kernel), value);
    record('solve.back', 'Substitute back', ['substitute'], eq(sym(u), value), back, { u: sym(u), kernel: display(kernel) });
    solveBranch(cas, back, v, options, record, found, unsolved, depth + 1);
  }
}

/** E as a polynomial in one kernel: e^x (e^(2x) = (e^x)²), sin x, ln x, √x … */
function substitution(E, v) {
  const node = display(E);
  const kernels = new Map();
  for (const { node: n } of walk(node, 'pre')) {
    if (!isOp(n) || !freeSymbols(n).has(v)) continue;
    if (n.op === '^' && !freeSymbols(n.args[0]).has(v)) {
      // b^(k·x) → kernel b^x
      const x = canon(n.args[1]);
      const { coef, rest } = splitCoef(x);
      if (rest && coef.isInteger && display(rest).s === v) {
        const k = display(pow(canon(n.args[0]), canon(sym(v))));
        kernels.set(k.s, k);
      }
    } else if (['ln', 'sqrt', 'abs'].includes(n.op) && n.args[0].s === v) kernels.set(n.s, n);
    else if (['sin', 'cos', 'tan'].includes(n.op) && freeSymbols(n.args[0]).has(v)) kernels.set(n.s, n);
  }
  const u = v === 'u' ? 'w' : 'u';
  for (const kernel of kernels.values()) {
    const replaced = replaceKernel(node, kernel, v, u);
    if (!replaced || freeSymbols(replaced).has(v)) continue;
    const poly = canon(replaced);
    const cs = coefficients(poly, u);
    if (cs && Math.max(...cs.keys()) >= 1) return { kernel: canon(kernel), poly, symbol: u };
  }
  return null;
}

function replaceKernel(node, kernel, v, u) {
  if (node.s === kernel.s) return sym(u);
  if (!isOp(node)) return node;
  // b^(k x) with kernel b^x → u^k
  if (node.op === '^' && kernel.op === '^' && node.args[0].s === kernel.args[0].s) {
    const x = canon(node.args[1]);
    const { coef, rest } = splitCoef(x);
    if (rest && display(rest).s === v && coef.isInteger) return op('^', [sym(u), display(N(coef))]);
  }
  return op(node.op, node.args.map((a) => replaceKernel(a, kernel, v, u)));
}

/** The terms as c·sin(u) and c·cos(u) only, both there, the same u and c free of v: { a, b, u } for a·sin u + b·cos u. */
function sinCosLinear(E, v) {
  let a = null, b = null, u = null;
  for (const t of termsOf(E)) {
    const parts = factorsOf(t).map(display);
    const trig = parts.filter((f) => mentions(canon(f), v));
    if (trig.length !== 1 || !isOp(trig[0]) || !['sin', 'cos'].includes(trig[0].op)) return null;
    const arg = trig[0].args[0];
    if (u && arg.s !== u.s) return null;
    u = arg;
    const c = mul(parts.filter((f) => f !== trig[0]).map(canon));
    if (trig[0].op === 'sin') a = a ? add([a, c]) : c; else b = b ? add([b, c]) : c;
  }
  return a && b && !(isN(a) && a.q.isZero) ? { a, b, u } : null;
}

/** Only sin u and even powers of cos u (or cos u and even powers of sin u), the same u: written in one of them. */
function pythagorean(E, v) {
  const node = display(E);
  const uses = { sin: new Set(), cos: new Set() };
  let u = null, ok = true;
  const visit = (n, parent) => {
    if (!isOp(n)) return;
    if ((n.op === 'sin' || n.op === 'cos') && freeSymbols(n).has(v)) {
      if (u && n.args[0].s !== u.s) ok = false;
      u = n.args[0];
      const power = parent && parent.op === '^' && parent.args[0] === n ? display(canon(parent.args[1])) : null;
      uses[n.op].add(power && isN(canon(power)) && canon(power).q.isInteger && canon(power).q.n % 2n === 0n ? 'even' : 'odd');
      return;
    }
    if (['tan', 'sec', 'csc', 'cot'].includes(n.op) && freeSymbols(n).has(v)) ok = false;
    for (const a of n.args) visit(a, n);
  };
  visit(node, null);
  if (!ok || !u || !uses.sin.size || !uses.cos.size) return null;
  // the function that only comes in even powers is written with the other one
  const from = !uses.cos.has('odd') ? 'cos' : !uses.sin.has('odd') ? 'sin' : null;
  if (!from) return null;
  const to = from === 'cos' ? 'sin' : 'cos';
  const swap = (n) => {
    if (!isOp(n)) return n;
    if (n.op === '^' && isOp(n.args[0]) && n.args[0].op === from && n.args[0].args[0].s === u.s) {
      const half = canon(n.args[1]).q.div(Q.of(2));
      return op('^', [op('-', [display(N(Q.ONE)), op('^', [op(to, [u]), display(N(Q.of(2)))])]), display(N(half))]);
    }
    return op(n.op, n.args.map(swap));
  };
  return { E: expand(canon(swap(node))), u, from, to };
}

function giveUp(cas, equation, v, options, record, found, unsolved) {
  if (options.approximate) {
    const digits = typeof options.approximate === 'number' ? options.approximate : 15;
    const E = canon(op('-', [equation.args[0], equation.args[1]]));
    const cs = settings.complex ? rationalCoefficients(coefficients(E, v)) : null;
    const roots = cs && cs.length > 2 ? complexRoots(cs.map((c) => c.toNumber()), Math.min(digits, 14)) : numericRoots(equation, v, digits);
    for (const r of roots) found.numeric?.add(r);
    record('solve.numeric', 'Numeric solutions', ['numeric'], equation, roots.length ? roots.map((r) => eq(sym(v), r)).reduce((acc, e) => (acc ? op('|', [acc, e]) : e)) : equation, { v, count: String(roots.length) });
    found.push(...roots);
    return;
  }
  record('solve.unsolved', 'No exact method', ['unsolved'], equation, equation, { v });
  unsolved.push(equation);
}

/**
 * Real roots of L - R = 0 by scanning [-1000, 1000] for sign changes, then bisection
 * to the digits asked for. Roots that touch 0 without crossing are missed.
 */
function numericRoots(equation, v, digits) {
  const f = canon(op('-', [equation.args[0], equation.args[1]]));
  const node = display(f);
  const at = (x) => {
    try { return approximate(substitute(node, v, decimal(x)), { digits: 30 }).number; } catch { return NaN; }
  };
  const out = [];
  const xs = [];
  for (let k = -400; k <= 400; k++) xs.push(Math.sign(k) * (Math.abs(k) / 20) ** 2);
  for (let i = 0; i + 1 < xs.length; i++) {
    let a = xs[i];
    let b = xs[i + 1];
    let fa = at(a);
    const fb = at(b);
    if (Number.isNaN(fa) || Number.isNaN(fb)) continue;
    if (fa === 0) { out.push(decimal(a)); continue; }
    if (fa * fb > 0) continue;
    for (let k = 0; k < 200 && b - a > Math.abs(a) * 1e-16; k++) {
      const m = (a + b) / 2;
      const fm = at(m);
      if (Number.isNaN(fm)) break;
      if (fa * fm <= 0) b = m;
      else { a = m; fa = fm; }
    }
    const root = (a + b) / 2;
    // poles change sign too: keep only points where the function is small
    if (Math.abs(at(root)) < 1e-6) out.push(decimal(Number(root.toPrecision(Math.min(digits, 15)))));
  }
  return out;
}

/**
 * Every root of a polynomial (coefficients lowest degree first), complex ones too,
 * by the Durand–Kerner iteration in doubles: nodes re + im·i to `digits` figures.
 */
function complexRoots(cs, digits) {
  const n = cs.length - 1;
  const lead = cs[n];
  const a = cs.map((c) => c / lead);
  // p(z) for the monic polynomial, by Horner's rule in complex doubles
  const horner = (re, im) => {
    let pr = 1;
    let pi = 0;
    for (let k = n - 1; k >= 0; k--) [pr, pi] = [pr * re - pi * im + a[k], pr * im + pi * re];
    return [pr, pi];
  };
  let z = Array.from({ length: n }, (_, k) => [Math.cos((2 * Math.PI * k) / n + 0.4) * 1.3, Math.sin((2 * Math.PI * k) / n + 0.4) * 1.3]);
  for (let iter = 0; iter < 500; iter++) {
    let moved = 0;
    z = z.map(([re, im], k) => {
      let [nr, ni] = horner(re, im);
      for (let j = 0; j < n; j++) {
        if (j === k) continue;
        const dr = re - z[j][0];
        const di = im - z[j][1];
        const d = dr * dr + di * di;
        [nr, ni] = [(nr * dr + ni * di) / d, (ni * dr - nr * di) / d];
      }
      moved = Math.max(moved, Math.hypot(nr, ni));
      return [re - nr, im - ni];
    });
    if (moved < 1e-15) break;
  }
  const round = (x) => (Math.abs(x) < 1e-12 ? 0 : Number(x.toPrecision(digits)));
  return z.map(([re, im]) => [round(re), round(im)])
    .sort((p, q) => (p[1] !== 0) - (q[1] !== 0) || p[0] - q[0] || p[1] - q[1])
    .map(([re, im]) => {
      const reNode = decimalSigned(re);
      if (im === 0) return reNode;
      const imNode = op('*', [decimalSigned(Math.abs(im)), sym('i')]);
      return re === 0 ? (im < 0 ? op('neg', [imNode]) : imNode) : op(im < 0 ? '-' : '+', [reNode, imNode]);
    });
}

const decimalSigned = (x) => exactNum(String(x).includes('e') ? x.toFixed(20) : String(x));

/** A double in [-1000, 1000] as an exact decimal leaf. */
const decimal = (x) => exactNum(Number.isInteger(x) ? String(x) : x.toFixed(17));

// ---- linear systems ---------------------------------------------------------------------

/**
 * Linear equations in several unknowns, by elimination with exact fractions.
 * Coefficients of the unknowns must be numbers; the right sides may be anything.
 * @returns {{ solution: Map<string, node> | null, steps, status: 'one'|'none'|'many' }}
 */
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];

export function solveLinearSystem(cas, equations, vars) {
  const steps = [];
  const rows = equations.map((e) => {
    const E = isEquation(e) ? add([canon(e.args[0]), neg(canon(e.args[1]))]) : canon(e);
    const coeffs = vars.map((v) => {
      const cs = coefficients(E, v);
      if (!cs || Math.max(0, ...cs.keys()) > 1) throw new CasError(`not linear in ${v}`);
      const c = cs.get(1) ?? N(Q.ZERO);
      if (!isN(c)) throw new CasError(`the coefficient of ${v} must be a number (it is ${cas.format(display(c))})`);
      return c.q;
    });
    let constant = E;
    for (let i = 0; i < vars.length; i++) constant = add([constant, mul([N(coeffs[i].neg()), canon(sym(vars[i]))])]);
    for (const v of vars) if (mentions(constant, v)) throw new CasError(`not linear in ${v}`);
    return { coeffs, rhs: neg(constant) };
  });
  const system = () => rows.map((r) => eq(display(add(r.coeffs.map((c, i) => mul([N(c), canon(sym(vars[i]))])))), display(r.rhs))).reduce((acc, e) => (acc ? op('&', [acc, e]) : e), null);
  // one step for each thing done to an equation, so every line of the working can be shown:
  // equations change places, one is divided by a number, a multiple of one is taken from another
  const nth = (i) => ORDINALS[i] ?? `${i + 1}th`;
  const record = (id, name, before, values) => {
    const after = system();
    if (after.s !== before.s) steps.push(cas.step(id, name, ['eliminate'], before, after, values));
  };
  let pivotRow = 0;
  const pivots = [];
  for (let col = 0; col < vars.length && pivotRow < rows.length; col++) {
    const p = rows.findIndex((r, i) => i >= pivotRow && !r.coeffs[col].isZero);
    if (p < 0) continue;
    const v = sym(vars[col]);
    if (p !== pivotRow) {
      const before = system();
      [rows[pivotRow], rows[p]] = [rows[p], rows[pivotRow]];
      record('system.swap', 'Swap', before, { v, row: nth(pivotRow), other: nth(p) });
    }
    const pr = rows[pivotRow];
    const lead = pr.coeffs[col];
    if (!lead.equals(Q.ONE)) {
      const before = system();
      pr.coeffs = pr.coeffs.map((c) => c.div(lead));
      pr.rhs = mul([N(lead.inv()), pr.rhs]);
      record('system.scale', 'Divide', before, { v, row: nth(pivotRow), by: display(N(lead)) });
    }
    for (let i = 0; i < rows.length; i++) {
      if (i === pivotRow || rows[i].coeffs[col].isZero) continue;
      const before = system();
      const factor = rows[i].coeffs[col];
      rows[i].coeffs = rows[i].coeffs.map((c, j) => c.sub(factor.mul(pr.coeffs[j])));
      rows[i].rhs = add([rows[i].rhs, mul([N(factor.neg()), pr.rhs])]);
      // "subtract 3 times …", "add 3 times …" for −3, and plain "subtract" / "add" for ±1
      const times = factor.sign < 0 ? factor.neg() : factor;
      const once = times.equals(Q.ONE);
      const id = `system.${factor.sign < 0 ? 'add' : 'subtract'}${once ? '' : '-multiple'}`;
      record(id, 'Eliminate', before, { v, row: nth(i), from: nth(pivotRow), k: display(N(times)) });
    }
    pivots.push(col);
    pivotRow++;
  }
  for (const r of rows.slice(pivotRow)) {
    if (!(isN(r.rhs) && r.rhs.q.isZero)) return { solution: null, steps, status: 'none' };
  }
  if (pivots.length < vars.length) return { solution: null, steps, status: 'many' };
  const solution = new Map();
  pivots.forEach((col, i) => solution.set(vars[col], display(rows[i].rhs)));
  return { solution, steps, status: 'one' };
}

export { keyOf };

// ---- inequalities ------------------------------------------------------------------------

/** A double as a decimal with no exponent (the number reader takes none): 5e-8 → '0.00000005000000000000000', 1e43 → digits. */
function plainDecimal(t) {
  if (Math.abs(t) >= 1e21) return BigInt(Math.round(t)).toString();
  return t.toFixed(Math.min(100, Math.max(0, 17 - Math.floor(Math.log10(Math.abs(t) || 1)))));
}

const ONE = () => exactNum('1');

const RELATIONS = { '<': (d) => d < 0, '>': (d) => d > 0, '≤': (d) => d <= 0, '≥': (d) => d >= 0 };
const TRIG = new Set(['sin', 'cos', 'tan', 'csc', 'sec', 'cot']);

/**
 * An inequality (or a chain, -1 < 2x + 1 < 5) in one unknown, by a sign chart: the points where a side minus the other
 * is 0 (the equation solver finds them), has no value (a denominator is 0) or starts to have one (a root's or a log's
 * argument is 0) cut the line into intervals; one number tested in each interval, and each point itself, says where
 * it holds. Trigonometric inequalities hold on infinitely many intervals: not done here (unsolved).
 * `options.defined` (an expression): it holds only where that has a real value too — the sign
 * of a derivative counts only where the function is (1/x > 0 with { defined: ln x } has nothing left of 0 to lose,
 * but -1/x² < 0 does: only x > 0 is left).
 * @returns {{ pieces: {lo, hi, loClosed, hiClosed}[] | null, steps }} pieces as exact nodes (null: −∞ or ∞)
 */
export function solveInequality(cas, input, v, options = {}) {
  const steps = [];
  const conditions = [];
  // a < E < b is a < E and E < b; a chain of any length, each link
  const links = [];
  let first = input;
  while (isOp(first.args[0]) && RELATIONS[first.args[0].op]) {
    links.unshift({ op: first.op, right: first.args[1] });
    first = first.args[0];
  }
  const terms = [first.args[0], first.args[1], ...links.map((l) => l.right)];
  const ops = [first.op, ...links.map((l) => l.op)];
  ops.forEach((rel, i) => conditions.push({ h: normal(op('-', [terms[i], terms[i + 1]])), op: rel }));
  const others = new Set(conditions.flatMap((c) => [...freeSymbols(c.h)]));
  others.delete(v);
  if (others.size) throw new CasError(`an inequality in ${v} with other unknowns (${[...others].join(', ')}) can't be charted`);
  // on the whole line a trigonometric inequality holds on infinitely many intervals: only on an interval
  const bounded = options.interval ? options.interval.map((x) => normal(cas.node(x))) : null;
  if (!bounded && conditions.some((c) => walk(c.h, 'pre').some(({ node }) => isOp(node) && TRIG.has(node.op) && freeSymbols(node).has(v)))) {
    return { pieces: null, steps, unsolved: true };
  }
  const defined = options.defined === undefined || options.defined === null ? [] : [cas.node(options.defined)];
  // the critical points
  const where = [];
  for (const h of [...conditions.map((c) => c.h), ...defined]) {
    if (!defined.includes(h)) where.push(h);
    for (const { node: n } of walk(h, 'pre')) {
      if (!isOp(n) || !freeSymbols(n).has(v)) continue;
      if (n.op === '/') where.push(n.args[1]);
      if (n.op === 'sqrt' || n.op === 'ln') where.push(n.args[0]);
      if (n.op === 'root') where.push(n.args[1]);
      if (n.op === 'log') where.push(n.args[1], n.args[0], op('-', [n.args[0], ONE()]));   // a varying base: 0 and 1 too
      // where the function starts to have a value: arcsin, arccos, arctanh on [-1, 1], arcsec and arccsc outside it, arccosh from 1
      if (['arcsin', 'arccos', 'arctanh', 'arcsec', 'arccsc'].includes(n.op)) where.push(op('-', [n.args[0], ONE()]), op('+', [n.args[0], ONE()]));
      if (n.op === 'arccosh') where.push(op('-', [n.args[0], ONE()]));
      if (n.op === '^' && isN(canon(n.args[1])) && canon(n.args[1]).q.sign < 0) where.push(n.args[0]);
      // a fractional power (x^(1/2)): real from where its base is 0
      if (n.op === '^' && isN(canon(n.args[1])) && !canon(n.args[1]).q.isInteger) where.push(n.args[0]);
    }
  }
  const points = new Map();
  for (const expr of where) {
    const solved = solveEquation(cas, eq(expr, ZERO_NODE), v, { steps: false, ...(bounded ? { interval: bounded } : {}) });
    if (solved.unsolved.length && !solved.always) return { pieces: null, steps, unsolved: true };
    if (solved.always) continue;
    for (const s of solved.solutions) {
      const at = numeric(s);
      if (!at || Math.abs(at.im) > 1e-12) continue;   // complex: not on the line
      points.set(s.s, { node: s, x: at.re });
    }
  }
  let sorted = [...points.values()].sort((a, b) => a.x - b.x).filter((p, i, all) => i === 0 || Math.abs(p.x - all[i - 1].x) > 1e-12);
  let ends = null;
  if (bounded) {
    const [lo, hi] = bounded.map((n) => ({ node: n, x: numeric(n)?.re }));
    if (!Number.isFinite(lo.x) || !Number.isFinite(hi.x) || lo.x > hi.x) throw new CasError('the interval is two numbers, lo then hi');
    ends = { lo, hi };
    sorted = sorted.filter((p) => p.x > lo.x + 1e-12 && p.x < hi.x - 1e-12);
  }
  // is `defined` a real number there?
  const real = (put, digits) => defined.every((d) => {
    try {
      const x = approximate(put(d), { digits });
      return Number.isFinite(x.re) && Math.abs(x.im) <= 1e-12;
    } catch { return false; }
  });
  // does it hold at t (a number)? false where a side has no value
  const holds = (t) => real((d) => substitute(d, v, exactNum(plainDecimal(t))), 20) && conditions.every(({ h, op: rel }) => {
    try {
      const d = approximate(substitute(h, v, exactNum(plainDecimal(t))), { digits: 20 });
      if (!Number.isFinite(d.re) || Math.abs(d.im) > 1e-12) return false;
      // strictly between the points, so not 0 unless it is 0 all along (|x| − x for x > 0): only rounding is snapped
      return RELATIONS[rel](Math.abs(d.re) < 1e-30 ? 0 : d.re);
    } catch {
      return false;
    }
  });
  const holdsAt = (p) => real((d) => normal(substitute(d, v, p.node)), 30) && conditions.every(({ h, op: rel }) => {
    try {
      const d = approximate(normal(substitute(h, v, p.node)), { digits: 30 });
      if (!Number.isFinite(d.re) || Math.abs(d.im) > 1e-12) return false;
      return RELATIONS[rel](Math.abs(d.re) < 1e-15 ? 0 : d.re);
    } catch {
      return false;
    }
  });
  // test points: one in each interval
  if (ends) return boundedChart(cas, input, v, steps, sorted, ends, holds, holdsAt);
  const xs = sorted.map((p) => p.x);
  const inside = [];
  if (!xs.length) inside.push(0);
  else {
    inside.push(xs[0] - Math.max(1, Math.abs(xs[0])));
    for (let i = 0; i + 1 < xs.length; i++) inside.push((xs[i] + xs[i + 1]) / 2);
    inside.push(xs[xs.length - 1] + Math.max(1, Math.abs(xs[xs.length - 1])));
  }
  const intervalHolds = inside.map(holds);
  const pointHolds = sorted.map(holdsAt);
  // join: interval 0, point 0, interval 1, point 1, … into pieces
  const pieces = [];
  let open = null;
  const close = (hi, hiClosed) => { pieces.push({ ...open, hi, hiClosed }); open = null; };
  for (let i = 0; i <= sorted.length; i++) {
    const lo = i === 0 ? null : sorted[i - 1].node;
    if (intervalHolds[i]) open ??= { lo, loClosed: false };
    else if (open) close(lo, i > 0 && pointHolds[i - 1]);
    if (i === sorted.length) break;
    const p = sorted[i];
    if (pointHolds[i]) {
      if (open) continue;                     // the interval goes on through the point
      if (intervalHolds[i + 1]) open = { lo: p.node, loClosed: true };
      else pieces.push({ lo: p.node, hi: p.node, loClosed: true, hiClosed: true });   // a point alone
    } else if (open) close(p.node, false);
  }
  if (open) close(null, false);
  const chart = sorted.length ? sorted.map((p) => cas.format(p.node)).join(', ') : 'none';
  steps.push(cas.step('solve.sign-chart', 'A sign chart', ['inequality'], input, input, { points: sym(chart), v }));
  return { pieces, steps };
}

/**
 * The sign chart on [lo, hi]: the ends are points too (where it holds there they are in), and nothing outside counts.
 */
function boundedChart(cas, input, v, steps, sorted, { lo, hi }, holds, holdsAt) {
  const points = [lo, ...sorted, hi];
  const pointHolds = points.map(holdsAt);
  const intervalHolds = points.slice(1).map((p, i) => holds((points[i].x + p.x) / 2));
  const pieces = [];
  let open = null;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    // the point itself
    if (pointHolds[i] && !open) open = { lo: p.node, loClosed: true };
    else if (!pointHolds[i] && open) { pieces.push({ ...open, hi: p.node, hiClosed: false }); open = null; }
    if (i === points.length - 1) break;
    // the interval after it
    if (intervalHolds[i]) open ??= { lo: p.node, loClosed: false };
    else if (open) { pieces.push({ ...open, hi: p.node, hiClosed: pointHolds[i] }); open = null; }
  }
  if (open) pieces.push({ ...open, hi: hi.node, hiClosed: pointHolds[points.length - 1] });
  // a piece that is one point and was closed off at it: lo = hi
  for (const piece of pieces) if (piece.lo.s === piece.hi.s) { piece.loClosed = true; piece.hiClosed = true; }
  const chart = sorted.length ? sorted.map((p) => cas.format(p.node)).join(', ') : 'none';
  steps.push(cas.step('solve.sign-chart', 'A sign chart', ['inequality'], input, input, { points: sym(chart), v }));
  return { pieces, steps, interval: [lo.node, hi.node] };
}
