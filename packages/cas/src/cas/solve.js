// Solving equations for one unknown, and linear systems.
//
// The order of attack, for L = R:
//   1. everything with the unknown on the left, the rest on the right (move)
//   2. one term with the unknown: divide by its coefficient, then undo the
//      outermost function with an isolate rule (rules/cas/solve.yaml), and repeat
//   3. several terms: a polynomial (factor over the rationals, the quadratic
//      formula, rational roots), a product equal to 0 (each factor), a fraction
//      (clear the denominator), or a polynomial in e^x, sin x … (substitute)
//   4. the equation written another way (equations.js), and from the start again
//   5. if allowed (approximate), decimals: a polynomial's real roots are counted, so all of them; anything else is
//      searched for sign changes, and the answer is not `complete`
// Every answer is checked in the original equation; answers that don't fit
// (√ squared, ln of a negative, a zero denominator) are dropped, with a step.
// Undoing a periodic function gives the answers of one period: each is marked with
// that period (`found.periods`), and where the equation is more than that function
// (sin(x)/x = 0) its repeats are checked too. An equation that comes down to one
// true for every x (|x| = x, once |x| is x) is charted, for where it really holds.

import { op, sym, isOp, walk, replaceAt, exactNum } from '../expr.js';
import {
  N, isN, add, mul, neg, div, pow, powFactor, canon, display, normal, termsOf, splitCoef, factorsOf, freeSymbols, keyOf, Q, CasError, settings, TRIG, POLES,
} from './form.js';
import { coefficients, rationalCoefficients, fromCoefficients, factorOverQ, factorForm, drawFactored, together, mentions, rationalRoots, realRoots, expand } from './poly.js';
import { rewrite } from './rules.js';
import { factoringMoves } from './factoring.js';
import { stepOptions } from './steps.js';
import { approximate, signOf } from './approx.js';
import { TooLarge, plainDecimal } from './rational.js';
import { otherWay } from './equations.js';
import { rootOfLetters } from './multi.js';

const eq = (l, r) => op('=', [l, r]);
const ZERO_NODE = normal(op('+', [sym('x'), op('neg', [sym('x')])]));
const isEquation = (n) => isOp(n) && n.op === '=';

/**
 * E = 0 factored: the moves that find the factors, a line each and worded as factor()'s are (factor.pair: "two numbers
 * multiply to 6 …"), all of them `solve.factor`. One step in a brief solution, and when no such moves are found.
 */
function recordFactored(cas, record, E, f, zero, factored, options) {
  const moves = options.steps === false || stepOptions(options.steps).detail === 'brief' ? null : factoringMoves(E, f);
  if (!moves) return record('solve.factor', 'Factor', ['factor'], zero, factored, {});
  let from = zero;
  moves.forEach((m, i) => {
    const to = i === moves.length - 1 ? factored : eq(m.to, ZERO_NODE);
    record.raw(cas.step('solve.factor', m.name, ['factor'], from, to, m.values, m.wording));
    from = to;
  });
}

/**
 * @param {object} cas  { set, step(id, name, tags, from, to, values), format }
 * @returns {{ solutions: node[], unsolved: node[], complete: boolean, steps }}
 */
export function solveEquation(cas, input, v, options = {}) {
  const steps = [];
  const record = (id, name, tags, from, to, values = {}) => steps.push(cas.step(id, name, tags, from, to, values));
  record.raw = (s) => steps.push(s);
  const original = isEquation(input) ? input : eq(input, ZERO_NODE);
  const start = eq(normal(original.args[0]), normal(original.args[1]));
  if (start.s !== original.s) record('normal', 'Work out each side', ['tidy', 'arithmetic'], original, start);
  const found = newFound();
  let unsolved = [];
  solveBranch(cas, start, v, options, record, found, unsolved, 0);

  // an answer in letters is written as one canceled fraction when that is shorter (b·c/(a - c), not b·c/(a·(1 - c/a)))
  const tidy = (n) => {
    try {
      return freeSymbols(n).size && cas.simplify ? cas.simplify(n, { steps: false }).result : rewrite(n, cas.set.view('simplify'), { format: cas.format }).node;
    } catch (error) {
      if (error instanceof CasError) return n;   // 1/arcsin(0), from sin(1/x) = 0: it has no value, as the check will say
      throw error;
    }
  };
  // Each answer once, with how often it comes back in every branch that gave it (none: that branch gave it alone).
  // Numeric roots stay as their decimals (the normal form would make them fractions).
  const answers = new Map();
  for (const raw of found) {
    const isNumeric = found.numeric.has(raw);
    const value = isNumeric ? raw : tidy(raw);
    const known = answers.get(value.s) ?? { value, isNumeric: isNumeric && (found.numeric.get(raw) ?? raw), repeats: [], raw: new Set() };
    if (raw.s !== value.s) known.raw.add(raw);
    known.repeats.push(found.periods.get(raw) ?? []);
    answers.set(value.s, known);
  }
  // Check each in the original equation, and the ones a period on where that may come out differently.
  const holds = (n, isNumeric = false) => {
    const why = check(cas, original, v, isNumeric || n, Boolean(isNumeric));
    if (why === UNSURE) unsolved.push(original);
    return why;
  };
  const marks = breakpoints(cas, original, v, answers);
  const out = [];
  const periodOf = new Map();   // an answer → its period (null: it does not come back evenly)
  for (const { value, isNumeric, repeats, raw } of answers.values()) {
    const why = holds(value, isNumeric);
    // what is said of an answer is said of it worked out: π/2, not arccos(0)
    const worked = () => { for (const n of raw) record('normal', 'Work out the answer', ['tidy', 'arithmetic'], eq(sym(v), n), eq(sym(v), value)); };
    const period = repeats.flat().find(Boolean);
    // (on an interval each repeat is checked where it is listed, below)
    if (!period || !marks || (options.interval && !why)) {
      if (why === UNSURE) continue;
      if (why) { worked(); record('solve.reject', 'Check the answer', ['check'], eq(sym(v), value), eq(sym(v), value), { value, reason: why }); continue; }
      if (repeats.every((list) => list.length)) periodOf.set(value, repeats.flat().includes(null) || !marks ? null : period);
      out.push(value);
      continue;
    }
    const at = (k) => (k === 0 ? value : tidy(display(add([canon(value), mul([N(Q.of(k)), canon(period)])]))));
    const kept = comesBack((k) => (k === 0 ? why : check(cas, original, v, at(k))) === null, around(value, period, marks));
    if (kept.far) unsolved.push(original);
    const values = kept.at.map(at);
    if (why && !values.length) { worked(); record('solve.reject', 'Check the answer', ['check'], eq(sym(v), value), eq(sym(v), value), { value, reason: why }); continue; }
    const each = kept.every && (kept.every === 1 ? period : display(mul([N(Q.of(kept.every)), canon(period)])));
    if (values.length > 1 || why) {
      worked();
      record('solve.repeats', 'Check the ones a period on', ['check'], eq(sym(v), value), values.map((n) => eq(sym(v), n)).reduce((acc, e) => op('|', [acc, e])), { value, period, answers: sym(values.map((n) => cas.format(n)).join(', ')) });
    }
    for (const n of values) {
      if (out.some((o) => o.s === n.s)) continue;
      periodOf.set(n, repeats.flat().includes(null) ? null : each);
      out.push(n);
    }
  }
  out.sort(byValue);
  // it came down to something true for every x: where the equation itself holds
  let always = unsolved.some((e) => e.always);
  unsolved = [...new Set(unsolved.filter((e) => !e.always))];
  if (always) {
    const where = whereAlways(cas, original, v, out, options.interval);
    const none = { solutions: [], unsolved: [], steps, always: false, periodic: false, period: null, complete: true };
    if (!where) return { ...none, unsolved: [original], complete: false };
    if (where.pieces) {
      // (only points, no stretch of the line: they are the solutions)
      if (where.pieces.every((p) => p.lo && p.hi && p.lo.s === p.hi.s)) return { ...none, solutions: where.pieces.map((p) => p.lo) };
      return { ...none, pieces: where.pieces, points: where.points };
    }
    return { ...none, solutions: out, unsolved, always, except: where.except };
  }
  // every method above finds all there is, but for a search by numbers
  const complete = () => !record.searched && !unsolved.length;
  // on an interval: every answer in it (a repeating one at each of its repeats), and only those
  if (options.interval) {
    const listed = inInterval(cas, [...answers.values()], options.interval, tidy, original, v);
    if (listed.uneven) unsolved.push(original);
    // (the step from the answers of one period to these is added by the caller, after the chain's last line)
    return { solutions: listed.values, base: out, unsolved: [...new Set(unsolved)], steps, always: false, periodic: false, period: null, complete: complete(),
      interval: [listed.lo, listed.hi] };
  }
  // answers that repeat (a periodic function was undone): one period of them is given, and how often they repeat
  // when that is the same for every one
  const periods = out.map((n) => periodOf.get(n)).filter((p) => p !== undefined);
  const even = periods.length > 0 && periods.every((p) => p && p.s === periods[0].s) && out.every((n) => periodOf.has(n) || out.some((o) => periodOf.has(o) && isRepeat(n, o, periods[0])));
  // an answer that two branches gave comes back as each of them does: 0 every 2π and every 4π/3
  const others = [...answers.values()].filter(({ value }) => periodOf.get(value)).flatMap(({ value, repeats }) =>
    repeats.map((list) => list.find(Boolean)).filter((p) => p && p.s !== periodOf.get(value).s).map((p) => [value, p]));
  const plain = { solutions: out, unsolved, steps, always: false, periodic: periods.length > 0, period: even ? periods[0] : null, complete: complete() };
  if (!periods.length || (even && !others.length)) return plain;
  const spread = out.every((n) => periodOf.get(n)) && marks
    && others.every(([n, p]) => comesBack((k) => check(cas, original, v, tidy(shifted(n, p, k))) === null, around(n, p, marks)).every === 1)
    && inOnePeriod([...out.map((n) => [n, periodOf.get(n)]), ...others], tidy);
  if (!spread) return { ...plain, period: null };
  if (spread.values.length === out.length && spread.values.every((n, i) => n.s === out[i].s)) return { ...plain, period: spread.period };
  // (the step from `base` to these is added by the caller, after the chain's last line)
  return { ...plain, solutions: spread.values, base: out, period: spread.period };
}

/** n + k·period */
const shifted = (n, period, k) => display(add([canon(n), mul([N(Q.of(k)), canon(period)])]));

const MAX_IN_ONE_PERIOD = 12;

/**
 * Answers that repeat by different periods ([answer, period] …), listed over one stretch in which all of them do:
 * sin(x)·cos(2x) = 0 is 0 and π every 2π, -π/4 and π/4 every π, so -π/4, 0 and π/4 every π. The shortest such period,
 * its answers between minus and plus half of it. null when there is none (periods of 2π and √2·π), or for a long list.
 */
function inOnePeriod(entries, tidy) {
  if (!entries.every((pair) => pair.every((n) => Number.isFinite(numeric(n)?.re)))) return null;   // (letters in it)
  const unit = canon(entries[0][1]);
  const sizes = entries.map(([, p]) => canon(op('/', [p, display(unit)])));
  if (!sizes.every((r) => isN(r) && r.q.sign > 0)) return null;
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  // lcm of the fractions n/d in lowest terms: lcm of the n's over gcd of the d's
  const top = sizes.reduce((acc, { q }) => (acc / gcd(acc, q.n)) * q.n, 1n);
  const bottom = sizes.reduce((acc, { q }) => gcd(acc, q.d), 0n);
  const turns = Q.of(top).div(Q.of(bottom));
  const counts = sizes.map(({ q }) => Number(turns.div(q).n));
  if (counts.reduce((a, b) => a + b, 0) > 6 * MAX_IN_ONE_PERIOD) return null;
  const length = (q) => display(mul([N(q), unit]));
  // each answer once, as a share of the whole stretch
  const whole = numeric(length(turns)).re;
  const share = (n) => { const s = numeric(n).re / whole; return s - Math.floor(s + 1e-9); };
  const near = (a, b) => Math.abs(a - b) < 1e-8 || Math.abs(Math.abs(a - b) - 1) < 1e-8;
  const all = [];
  entries.forEach(([n, p], i) => {
    for (let k = 0; k < counts[i]; k++) {
      const at = share(shifted(n, p, k));
      if (!all.some((a) => near(a.at, at))) all.push({ at, node: shifted(n, p, k) });
    }
  });
  if (!all.length) return null;
  // does the list itself repeat within the stretch? The most times it does
  let times = 1;
  for (let m = all.length; m > 1 && times === 1; m--) {
    if (all.length % m === 0 && all.every(({ at }) => all.some((a) => near(a.at, (at + 1 / m) % 1)))) times = m;
  }
  if (all.length / times > MAX_IN_ONE_PERIOD) return null;
  const period = length(turns.div(Q.of(times)));
  const size = whole / times;
  const values = [];
  for (const { node } of all) {
    const k = -Math.ceil(numeric(node).re / size - 0.5 - 1e-9);   // into (-half, half]
    const value = tidy(shifted(node, period, k));
    if (!values.some((o) => o.s === value.s || isRepeat(value, o, period))) values.push(value);
  }
  return values.length === all.length / times ? { values: values.sort(byValue), period } : null;
}

/**
 * The answers as they are found: an array of nodes, with `periods` (an answer → the period of each periodic function
 * undone on the way to it, the innermost first; null for one whose answers do not come back evenly) and `numeric`
 * (the ones found by numbers, close and not exact: each → the same to more figures, or null, for checking it).
 */
function newFound() {
  return Object.assign([], { periods: new Map(), numeric: new Map() });
}

const MAX_REPEATS_CHECKED = 6;

/**
 * Of an answer and the ones k periods on (holds(k): does that one solve the equation?), which hold? { every, at }:
 * the ones at `at` (k's) and every `every` periods from them; every: null when that is not even (0 is the only
 * repeat that fails sin(x)/x = 0). `near`: the k's where it could change, looked at too.
 */
function comesBack(holds, near) {
  const known = new Map();
  const at = (k) => { if (!known.has(k)) known.set(k, holds(k)); return known.get(k); };
  if (at(0) && [1, -1, 2, ...near].every(at)) return { every: 1, at: [0] };
  const all = Array.from({ length: 2 * MAX_REPEATS_CHECKED + 1 }, (_, i) => i - MAX_REPEATS_CHECKED);
  for (let m = 2; m <= 4 && !near.length; m++) {
    const some = all.filter((k) => k >= 0 && k < m && at(k));
    if (some.length && all.every((k) => k + m > MAX_REPEATS_CHECKED || at(k) === at(k + m))) return { every: m, at: some };
  }
  const first = [...all, ...near].sort((a, b) => Math.abs(a) - Math.abs(b) || b - a).find(at);
  // nothing near: it may still hold far out
  return first === undefined ? { every: null, at: [], far: [100, -100, 100000, -100000].some(at) } : { every: null, at: [first] };
}

/** The k's of s + k·p on both sides of each mark (where the equation starts or stops having a value). */
function around(s, p, marks) {
  const [at, step] = [numeric(s)?.re, numeric(p)?.re];
  if (!Number.isFinite(at) || !Number.isFinite(step)) return [];
  return [...new Set(marks.flatMap((x) => { const k = Math.round((x - at) / step); return [k - 1, k, k + 1]; }))];
}

/** Is a the answer b some whole number of periods on? */
function isRepeat(a, b, period) {
  try { return approximate(op('/', [op('-', [a, b]), period]), { digits: 25 }).node.s.match(/^-?\d+$/) !== null; } catch { return false; }
}

/**
 * Where an equation starts or stops having a value, as doubles, apart from what comes back with its periodic
 * functions (0 for sin(x)/x): only for answers that repeat. null when that can't be worked out.
 */
function breakpoints(cas, original, v, answers) {
  if (![...answers.values()].some((a) => a.repeats.flat().some(Boolean))) return [];
  const marks = [];
  for (const expr of restrictions(original, v)) {
    if (isPeriodic(expr, v)) continue;
    const solved = solveEquation(cas, eq(expr, ZERO_NODE), v, { steps: false });
    if (solved.unsolved.length || solved.periodic) return null;
    for (const n of [...solved.solutions, ...(solved.pieces ?? []).flatMap((p) => [p.lo, p.hi]).filter(Boolean)]) {
      const at = numeric(n);
      if (at && at.im === 0) marks.push(at.re);
    }
  }
  return marks;
}

/** Is v only inside sin, cos, tan … of a·v + b? */
function isPeriodic(n, v) {
  if (!freeSymbols(n).has(v)) return true;
  if (!isOp(n)) return false;
  return TRIG.has(n.op) ? Boolean(linearCoefficient(n.args[0], v)) : n.args.every((a) => isPeriodic(a, v));
}

const MAX_IN_INTERVAL = 200;

/**
 * The answers in [lo, hi]: a repeating answer at each of its repeats there (s + k·period), the others if they are in
 * it, each checked. `uneven`: some answers repeat unevenly (sin(x²) = 0), so they can't be listed.
 */
function inInterval(cas, answers, [loIn, hiIn], tidy, original, v) {
  const lo = normal(cas.node(loIn)), hi = normal(cas.node(hiIn));
  const a = numeric(lo), b = numeric(hi);
  if (!a || !b || a.im || b.im) throw new CasError('the interval is two numbers, lo and hi');
  if (a.re > b.re) throw new CasError('the interval starts after it ends');
  const values = new Map();
  let uneven = false;
  const keep = (n, isNumeric) => {
    if (values.has(n.s) || !(compare(lo, n) <= 0 && compare(n, hi) <= 0)) return;
    const why = check(cas, original, v, isNumeric || n, Boolean(isNumeric));
    if (why === UNSURE) uneven = true;
    else if (!why) values.set(n.s, n);
  };
  for (const { value, isNumeric, repeats } of answers) {
    const at = numeric(value);
    if (!at || at.im) continue;
    keep(value, isNumeric);
    if (repeats.flat().includes(null)) uneven = true;
    for (const period of new Map(repeats.flat().filter(Boolean).map((p) => [p.s, p])).values()) {
      const p = numeric(period).re;
      const first = Math.ceil((a.re - at.re) / p - 1e-9), last = Math.floor((b.re - at.re) / p + 1e-9);
      if (last - first + 1 > MAX_IN_INTERVAL) throw new CasError(`more than ${MAX_IN_INTERVAL} answers in that interval`);
      for (let k = first; k <= last; k++) if (k) keep(tidy(display(add([canon(value), mul([N(Q.of(k)), canon(period)])]))));
    }
  }
  return { values: [...values.values()].sort(byValue), lo, hi, uneven };
}

/** Real answers first, smallest first; then complex ones by real part, then imaginary. */
function byValue(a, b) {
  const x = numeric(a);
  const y = numeric(b);
  if (x === null || y === null) return a.s < b.s ? -1 : 1;
  return (Math.abs(x.im) > 0) - (Math.abs(y.im) > 0) || (x.im || y.im ? x.re - y.re || x.im - y.im : compare(a, b));
}

/** Two real constants: below 0, 0 or above 0 as a < b, a = b or a > b (by their difference when they are close). */
function compare(a, b) {
  const [x, y] = [numeric(a).re, numeric(b).re];
  if (Math.abs(x - y) > 1e-9 * Math.max(1, Math.abs(x))) return x - y;
  try { return signOf(op('-', [a, b])); } catch { return x - y; }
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

/** What check says when the numbers are too large to tell. */
const UNSURE = Symbol('unsure');

/**
 * Why value doesn't solve the original equation; null when it does, or when that can't be worked out (letters, a
 * function with no values); UNSURE when it should be, and can't. A numeric root need only come close.
 */
function check(cas, original, v, value, isNumeric = false) {
  const others = freeSymbols(original);
  for (const name of freeSymbols(value)) others.add(name);
  others.delete(v);
  if (others.size || walk(original, 'pre').some(({ node }) => isOp(node) && node.op.startsWith('\\:') && !settings.complex)) return null;
  const [l, r] = original.args.map((n) => substitute(n, v, value));
  try {
    const right = approximate(r, { digits: 15 });
    const size = Math.hypot(right.re, right.im);
    if (isNumeric) return comesClose(original, v, value, Math.max(1, size)) ? null : 'it does not make the two sides equal';
    // large sides are compared by their ratio
    const difference = size > 1e9 ? op('-', [op('/', [l, r]), ONE()]) : op('-', [l, r]);
    return approximate(difference, { digits: 1 }).text === '0' ? null : 'it does not make the two sides equal';
  } catch (error) {
    // too large to work out: the same by the rules, or not known
    if (error instanceof TooLarge) return cas.simplify?.(op('-', [l, r]), { steps: false }).result.s === '0' ? null : UNSURE;
    return `the original equation has no value there (${error.message})`;
  }
}

/**
 * Is a root found numerically one of the original equation, not only of a squared one? The two sides differ there by
 * next to nothing (for sides of this size), or by no more than the root's last digits explain: than moving it by a
 * millionth changes the difference.
 */
function comesClose(original, v, value, size) {
  const sides = op('-', original.args);
  const difference = (n) => { const { re, im } = approximate(substitute(sides, v, n), { digits: 15 }); return [re, im]; };
  const apart = ([a, b], [c, d] = [0, 0]) => Math.hypot(a - c, b - d);
  const here = difference(value);
  if (apart(here) <= 1e-12 * size) return true;
  if (apart(here) > 1e-3 * size) return false;
  const changes = ['0.999999', '1.000001'].map((k) => {
    try { return apart(difference(op('*', [value, exactNum(k)])), here); } catch { return Infinity; }   // no value beside it: not known
  });
  return apart(here) <= Math.max(...changes);
}

export function substitute(node, v, value) {
  if (node.type === 'sym') return node.token === v ? value : node;
  if (!isOp(node)) return node;
  return op(node.op, node.args.map((a) => substitute(a, v, value)));
}

const MAX_DEPTH = 24;
const MAX_WAYS = 24;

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
    if (isZero(cas, E)) {
      record('solve.always', 'Always true', ['check'], equation, equation, { v });
      unsolved.push({ always: true });
      return;
    }
    record('solve.never', 'No solution', ['check'], equation, equation, { v });
    return;
  }
  // (ln 6 - ln 2 - ln 3)·x is 0, whatever x is: such a term goes before anything is divided by it
  const kept = withoutZeros(cas, E, v);
  if (kept) {
    const next = eq(display(kept), ZERO_NODE);
    record('normal', 'Simplify and combine', ['tidy', 'arithmetic'], equation, next, {});
    return solveBranch(cas, next, v, options, record, found, unsolved, depth + 1);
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
    let a = cs.get(1);
    let b = neg(cs.get(0) ?? N(Q.ZERO));
    if (isNegative(a) && isNegative(b)) [a, b] = [neg(a), neg(b)];   // x·(1 - e) = -e: x·(e - 1) = e
    const D1 = mul([a, canon(sym(v))]);
    const F1 = b;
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
    if (factored.s !== zero.s) recordFactored(cas, record, E, f, zero, factored, options);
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
    return isolate(cas, equation, algebraic[0], neg(add([...withV.filter((t) => t !== algebraic[0]), ...without])), v, options, record, found, unsolved, depth);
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
    if (zero.s !== equation.s) record('solve.one-side', 'Everything on one side', ['move', 'minor'], equation, zero, { v });
    record('solve.substitute', 'Substitute', ['substitute'], zero, eq(display(sub.poly), ZERO_NODE), { u: sym(u), kernel: display(sub.kernel) });
    return solveKernel(cas, sub.poly, u, sub.kernel, v, options, record, found, unsolved, depth);
  }
  return another(cas, equation, zero, E, v, options, record, found, unsolved, depth);
}

/** Is x, which hasn't the unknown in it, 0? Worked out with its letters; a constant by its sign (ln 6 - ln 2 - ln 3). */
export function isZero(cas, x) {
  if (isN(x)) return x.q.isZero;
  const n = cas.simplify(display(x), { steps: false }).result;
  if (freeSymbols(n).size) return false;
  try { return n.s === '0' || signOf(n) === 0; } catch { return false; }
}

/** E without the terms whose coefficient is 0 though it doesn't look it (a sum of constants); null when there are none. */
function withoutZeros(cas, E, v) {
  const nothing = (c) => c.k === 'add' && !mentions(c, v) && isZero(cas, c);
  const cs = coefficients(E, v);
  if (cs) {
    const terms = [...cs.entries()];
    const kept = terms.filter(([, c]) => !nothing(c));
    return kept.length < terms.length ? add(kept.map(([d, c]) => mul([c, pow(canon(sym(v)), N(Q.of(d)))]))) : null;
  }
  const terms = termsOf(E);
  const kept = terms.filter((t) => !factorsOf(t).some(nothing));
  return kept.length < terms.length ? add(kept) : null;
}

/** Another way into the equation (equations.js), when there is one; else numbers, or not solved. */
function another(cas, equation, zero, E, v, options, record, found, unsolved, depth) {
  record.ways = (record.ways ?? 0) + 1;
  const way = record.ways <= MAX_WAYS ? otherWay(cas, equation, E, v) : null;
  if (!way) return giveUp(cas, zero, v, options, record, found, unsolved);
  for (const step of way.steps) record.raw(step);
  if (way.poly) return solveKernel(cas, way.poly, way.u, way.kernel, v, options, record, found, unsolved, depth);
  for (const next of way.cases ?? [way.next]) solveBranch(cas, next, v, options, record, found, unsolved, depth + 1);
}

/** A constant below 0 (no letters in it). */
const isNegative = (x) => { const n = display(x); if (freeSymbols(n).size) return false; try { return signOf(n) < 0; } catch { return false; } };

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
  // a value it never takes, cos(x) = 2: nothing to undo
  const range = settings.complex ? null : neverIs(current, v);
  if (range) {
    record.raw(cas.step('solve.never', 'No solution', ['check'], current, current, { f: current.args[0] }, `solve.never.${range}`));
    return;
  }
  // undo the outermost function with a rule
  const r = rewrite(current, cas.set.view('isolate'), { format: cas.format, maxSteps: 1, variable: v });
  if (r.steps.length) {
    const period = periodUndone(r.steps[0], current, r.node, v);
    for (const step of r.steps) record.raw(step);
    const first = found.length;
    solveBranch(cas, r.node, v, options, record, found, unsolved, depth + 1);
    // each answer of this branch repeats as this function does
    if (period !== undefined) for (const n of found.slice(first)) found.periods.set(n, [...(found.periods.get(n) ?? []), period]);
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
  return another(cas, current, current, add([canon(current.args[0]), neg(canon(current.args[1]))]), v, options, record, found, unsolved, depth);
}

/** f(x) = a number outside the values f has: which kind of value it is not (a wording of solve.never), or null. */
function neverIs({ args: [f, value] }, v) {
  if (!isOp(f) || freeSymbols(value).size) return null;
  const above = (n) => { try { return signOf(n); } catch { return NaN; } };
  const size = (k) => above(op('-', [op('abs', [value]), display(N(Q.of(k)))]));
  if (f.op === 'sin' || f.op === 'cos') return size(1) > 0 ? 'wave' : null;
  if (f.op === 'sec' || f.op === 'csc') return size(1) < 0 ? 'outside' : null;
  if (!(above(value) < 0)) return null;
  if (f.op === 'abs' || f.op === 'sqrt') return 'negative';
  if (f.op !== '^') return null;
  const e = canon(f.args[1]);
  // (x² = -1 goes on to x = ±√-1, which is not real: that says more; cos(x)² = -1 would go on to arccos(√-1))
  if (isN(e)) return e.q.isInteger && e.q.sign > 0 && e.q.n % 2n === 0n && !isPolynomialIn(canon(f.args[0]), v) ? 'negative' : null;
  return !mentions(canon(f.args[0]), v) && neverZero(canon(f)) ? 'positive' : null;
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
 * gives the answers of one period only. How often they repeat in the unknown: the function's period over |a| when its
 * argument is a·v + b; null when the argument is anything else (sin(x²) = 0: the answers do not repeat evenly);
 * undefined when there are no more (no periodic function was undone, or its argument stays within the one period:
 * sin(cos(x)) = 0).
 */
function periodUndone(step, equation, undone, v) {
  const tag = (step.tags ?? []).find((t) => t === 'period-2pi' || t === 'period-pi');
  if (!tag) return undefined;
  const turn = mul([N(Q.of(tag === 'period-2pi' ? 2 : 1)), canon(sym('pi'))]);
  const inside = equation.args[0].args[0];
  const a = linearCoefficient(inside, v);
  if (a) return display(mul([turn, pow(signOf(display(a)) < 0 ? neg(a) : a, N(Q.MINUS_ONE))]));
  // c·sin(w) + d (or cos) stays between d - |c| and d + |c|: does another repeat of the answers reach into that?
  const terms = termsOf(canon(inside)).filter((t) => mentions(t, v));
  const swing = terms.length === 1 && splitCoef(terms[0]);
  const wave = swing && display(swing.rest);
  if (!wave || !isOp(wave) || !['sin', 'cos'].includes(wave.op)) return null;
  const c = Math.abs(swing.coef.toNumber());
  const d = numeric(display(add(termsOf(canon(inside)).filter((t) => !mentions(t, v)))));
  const answers = splitAnswers(undone).map((e) => numeric(e.args[1]));
  const T = numeric(display(turn)).re;
  if (!d || answers.some((x) => !x)) return null;
  const others = answers.some(({ re }) => Math.ceil((d.re - c - re) / T - 1e-9) < 0 || Math.floor((d.re + c - re) / T + 1e-9) > 0);
  return others ? null : undefined;
}

/** a when n is a·v + b with a a constant that isn't 0; else null. */
function linearCoefficient(n, v) {
  let cs = null;
  try { cs = coefficients(expand(canon(n)), v); } catch { /* not a polynomial in v */ }
  const a = cs && [...cs.keys()].every((d) => d === 0 || d === 1) ? cs.get(1) : null;
  if (!a) return null;
  try { return freeSymbols(display(a)).size || !signOf(display(a)) ? null : a; } catch { return null; }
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
      if (f.factors.length === 1 && display(f.factors[0].base).s === v && factored.s !== zero.s) {
        // y·(2 - y) - 2y is only -y² when multiplied out
        record('solve.expand', 'Multiply out', ['expand', 'minor'], zero, factored, {});
        return solveBranch(cas, factored, v, options, record, found, unsolved, depth + 1);
      }
      if (f.factors.length > 1 || f.factors.some((g) => !(isN(g.exp) && g.exp.q.isOne))) {
        recordFactored(cas, record, E, f, zero, factored, options);
        const cases = f.factors.filter((g) => mentions(g.base, v)).map((g) => eq(display(g.base), ZERO_NODE));
        if (cases.length > 1) record('solve.zero-product', 'A product is zero when a factor is', ['split'], factored, cases.reduce((acc, e) => (acc ? op('|', [acc, e]) : e), null), {});
        for (const c of cases) solveBranch(cas, c, v, options, record, found, unsolved, depth + 1);
        return;
      }
    }
  }
  // letters, and no constant term, x² + a·x = 0: x·(x + a), not √(a²) in the quadratic formula
  if (!rational && !cs.has(0)) {
    const lowest = Math.min(...cs.keys());
    const rest = add([...cs.entries()].map(([d, c]) => mul([c, pow(canon(sym(v)), N(Q.of(d - lowest)))])));
    const power = pow(canon(sym(v)), N(Q.of(lowest)));
    const cases = [eq(sym(v), ZERO_NODE), eq(display(rest), ZERO_NODE)];
    const factored = eq(op('*', [display(power), display(rest)]), ZERO_NODE);
    record.raw(cas.step('solve.factor', 'Common factor', ['factor'], zero, factored, { common: display(power) }, 'factor.common'));
    record('solve.zero-product', 'A product is zero when a factor is', ['split'], factored, op('|', cases), {});
    for (const c of cases) solveBranch(cas, c, v, options, record, found, unsolved, depth + 1);
    return;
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
    // with letters, a square comes out whole: x² - (a + b)x + ab gives √((a - b)²), and ± needs no bars
    const root = (!isN(D) && !settings.complex && rootOfLetters(D)) || pow(D, N(Q.HALF));
    const plus = display(div(add([neg(b), root]), twoA));
    const minus = display(div(add([neg(b), neg(root)]), twoA));
    const answers = plus.s === minus.s ? eq(sym(v), plus) : op('|', [eq(sym(v), plus), eq(sym(v), minus)]);
    const imaginary = settings.complex && isN(D) && D.q.sign < 0;
    record(imaginary ? 'solve.quadratic-complex' : 'solve.quadratic', 'The quadratic formula', ['quadratic'], zero, answers, { a: display(a), b: display(b), c: display(c), D: display(D), root: display(root), v });
    found.push(plus);
    if (minus.s !== plus.s) found.push(minus);
    return;
  }
  // no rational root, but quadratic factors: x⁴ + 4x³ + 3x² - 2x - 1 = (x² + x - 1)(x² + 3x + 1)
  const parts = rational && degree > 3 && degree <= 12 ? factorOverQ(rational).factors : [];
  if (parts.length > 1) {
    const cases = parts.map((f) => eq(display(fromCoefficients(f.p, v)), ZERO_NODE));
    const factored = eq(drawFactored({ coef: rational[degree], factors: parts.map((f) => ({ base: fromCoefficients(f.p, v), exp: N(Q.of(f.n)) })) }), ZERO_NODE);
    record('solve.factor', 'Factor', ['factor'], zero, factored, {});
    record('solve.zero-product', 'A product is zero when a factor is', ['split'], factored, cases.reduce((acc, e) => op('|', [acc, e])), {});
    for (const c of cases) solveBranch(cas, c, v, options, record, found, unsolved, depth + 1);
    return;
  }
  // x⁴ - 2x³ + x - 1 = (x² - x)² - (x² - x) - 1: a quadratic in x² + p·x
  if (rational && degree === 4) {
    const [d, c, b, a, lead] = rational;
    const p = a.div(lead.mul(Q.of(2)));
    const q = b.sub(lead.mul(p).mul(p));
    if (p.mul(q).equals(c)) {
      const u = v === 'u' ? 'w' : 'u';
      const kernel = fromCoefficients([Q.ZERO, p, Q.ONE], v);
      const poly = fromCoefficients([d, q, lead], u);
      // written with the brackets on: the normal form would take them off
      const K = display(kernel);
      const times = (k, x) => (k.isOne ? x : op('*', [display(N(k)), x]));
      const plus = (sum, k, x) => (k.isZero ? sum : op(k.sign < 0 ? '-' : '+', [sum, x ? times(k.abs(), x) : display(N(k.abs()))]));
      const grouped = plus(plus(times(lead, op('^', [K, exactNum('2')])), q, K), d);
      record.raw(cas.step('solve.substitute', 'Substitute', ['substitute'], zero, eq(display(poly), ZERO_NODE), { u: sym(u), kernel: K, grouped }, 'solve.substitute.grouped'));
      return solveKernel(cas, poly, u, kernel, v, options, record, found, unsolved, depth);
    }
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
  solveKernel(cas, poly, u, kernel, v, options, record, found, unsolved, depth);
}

/** poly = 0 for u, then the kernel (what u stands for) = each answer, for v. */
function solveKernel(cas, poly, u, kernel, v, options, record, found, unsolved, depth) {
  const inner = newFound();
  solveBranch(cas, eq(display(poly), ZERO_NODE), u, options, record, inner, unsolved, depth + 1);
  for (const value of inner) {
    // back from u to what it stood for, as a step: the lines that follow are about the unknown again
    const back = eq(display(kernel), value);
    record('solve.back', 'Substitute back', ['substitute'], eq(sym(u), value), back, { u: sym(u), kernel: display(kernel) });
    const first = found.length;
    solveBranch(cas, back, v, options, record, found, unsolved, depth + 1);
    // what comes from a numeric root is as close as that is, not exact
    if (inner.numeric.has(value)) for (const n of found.slice(first)) found.numeric.set(n, null);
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
    else if (n.op === 'log' && n.args[1].s === v && !freeSymbols(n.args[0]).has(v)) kernels.set(n.s, n);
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

/** Past this degree the roots of a polynomial are looked for like any other equation's, not counted (realRoots). */
const MAX_COUNTED = 24;

/**
 * No exact method: numbers when they are asked for, else not solved. The real roots of a polynomial are counted, so
 * none is missed (and none may be all there is to say); any other equation is searched, and a solution can be missed:
 * `record.searched` says so.
 */
function giveUp(cas, equation, v, options, record, found, unsolved) {
  const cs = rationalCoefficients(coefficients(canon(op('-', [equation.args[0], equation.args[1]])), v));
  const counted = cs && cs.length > 2 && !settings.complex && cs.length <= MAX_COUNTED + 1;
  if (counted && !realRoots(cs).length) {
    record('solve.no-zeros', 'No real solutions', ['check'], equation, equation, { v });
    return;
  }
  if (options.approximate) {
    // (never fewer than 15 here, for what is worked out from them; the answer is rounded at the end)
    const digits = Math.max(15, typeof options.approximate === 'number' ? options.approximate : 15);
    const finer = new Map();   // a root as it is written → to more figures
    const roots = counted ? decimalRoots(cs, Math.min(digits, MAX_ROOT_DIGITS), finer) : cs && cs.length > 2 && settings.complex ? complexRoots(cs.map((c) => c.toNumber()), Math.min(digits, 14)) : numericRoots(equation, v, digits);
    if (roots) {
      if (!counted && !(cs && cs.length > 2 && settings.complex)) record.searched = true;
      for (const r of roots) found.numeric.set(r, finer.get(r) ?? null);
      record('solve.numeric', 'Numeric solutions', ['numeric'], equation, roots.length ? roots.map((r) => eq(sym(v), r)).reduce((acc, e) => (acc ? op('|', [acc, e]) : e)) : equation, { v, count: String(roots.length) });
      found.push(...roots);
      // none found is not none: a root that touches 0 without crossing it, or lies past the range looked at, is missed
      if (!roots.length) unsolved.push(equation);
      return;
    }
  }
  record('solve.unsolved', 'No exact method', ['unsolved'], equation, equation, { v });
  unsolved.push(equation);
}

const MAX_ROOT_DIGITS = 100;
/** Every real root of a polynomial with exact coefficients, to `digits` figures: each is narrowed until both ends round to the same. */
function decimalRoots(cs, digits, finer) {
  const round = (q) => approximate(display(N(q)), { digits }).node;
  return realRoots(cs, (lo, hi) => {
    const width = hi.add(lo.neg()).abs();
    if (width.mul(new Q(10n ** BigInt(digits - 1))).compare(lo.abs()) > 0) return false;   // far from the last figure still
    return round(lo).s === round(hi).s || width.mul(new Q(10n ** BigInt(2 * digits + 20))).compare(lo.abs()) < 0;
  }).map(([, hi]) => { const root = round(hi); finer.set(root, display(N(hi))); return root; });
}

/**
 * Real roots of L - R = 0 by scanning [-400, 400] for sign changes, then narrowing each down (Ridders' method)
 * to the digits asked for, 15 at most. Roots that touch 0 without crossing are missed. null when it is 0 along a
 * stretch (floor(x) = 2): no list of numbers says that.
 */
function numericRoots(equation, v, digits) {
  const node = display(canon(op('-', [equation.args[0], equation.args[1]])));
  const atNode = (x) => {
    try { return approximate(substitute(node, v, x), { digits: 17 }).number; } catch { return NaN; }
  };
  const at = (x) => atNode(decimal(x));
  // to `figures` figures: a double is itself off in its 16th or 17th, so near a half the sign on each side of the
  // rounded root tells whether it, or the next one up or down, is the nearest
  const figures = Math.min(digits, 15);
  const rounded = (root) => {
    const r = Number(root.toPrecision(figures));
    const place = Number(r.toExponential(figures - 1).split('e')[1]) - figures;
    const beside = (n) => atNode(op('+', [decimal(r), decimal(Number(`${n}e${place}`))]));   // n tenths of the last figure away
    for (const n of [0, -10, 10]) {
      if (Math.sign(beside(n - 5)) * Math.sign(beside(n + 5)) < 0) return decimal(Number((r + Number(`${n}e${place}`)).toPrecision(figures)));
    }
    return decimal(r);
  };
  const xs = [];
  for (let k = -400; k <= 400; k++) xs.push(Math.sign(k) * (Math.abs(k) / 20) ** 2);
  const ys = xs.map(at);
  if (ys.some((y, i) => y === 0 && ys[i + 1] === 0)) return null;
  const out = [];
  for (let i = 0; i < xs.length; i++) {
    if (ys[i] === 0) out.push(decimal(xs[i]));
    else if (ys[i] * ys[i + 1] < 0) {
      const root = narrow(at, xs[i], xs[i + 1], ys[i], ys[i + 1]);
      // poles change sign too, and jumps: keep only points where the function is small
      if (Math.abs(at(root)) < 1e-6) out.push(rounded(root));
    }
  }
  return out;
}

/** The root of f between a and b, where f has the values fa and fb of opposite signs (Ridders' method). */
function narrow(f, a, b, fa, fb) {
  for (let k = 0; k < 200 && b - a > Math.abs(a) * 1e-16; k++) {
    const m = (a + b) / 2;
    if (m <= a || m >= b) break;
    const fm = f(m);
    if (Number.isNaN(fm)) break;
    if (fm === 0) return m;
    // a line through the values, bent by an exponential: at worst it halves the interval
    const x = m + ((m - a) * Math.sign(fa) * fm) / Math.sqrt(fm * fm - fa * fb);
    for (const [t, ft] of [[m, fm], [x, x > a && x < b && x !== m ? f(x) : NaN]]) {
      if (ft === 0) return t;
      if (Number.isNaN(ft) || t <= a || t >= b) continue;
      if (Math.sign(ft) === Math.sign(fa)) { a = t; fa = ft; } else { b = t; fb = ft; }
    }
  }
  return (a + b) / 2;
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
      const reNode = decimal(re);
      if (im === 0) return reNode;
      const imNode = op('*', [decimal(Math.abs(im)), sym('i')]);
      return re === 0 ? (im < 0 ? op('neg', [imNode]) : imNode) : op(im < 0 ? '-' : '+', [reNode, imNode]);
    });
}

/** A double as a decimal leaf, with the digits it is written with and no exponent: 1e-7 is 0.0000001. */
function decimal(x) {
  const [digits, exponent] = String(x).split('e');
  if (!exponent || exponent > 0) return exactNum(exponent ? BigInt(x).toString() : digits);
  const [, sign, whole, rest = ''] = /^(-?)(\d+)\.?(\d*)$/.exec(digits);
  return exactNum(`${sign}0.${'0'.repeat(-exponent - 1)}${whole}${rest}`);
}

// ---- linear systems ---------------------------------------------------------------------

/**
 * Linear equations in several unknowns, by elimination with exact fractions.
 * Coefficients of the unknowns must be numbers; the right sides may be anything. `shape`: what an unknown stands for
 * in the steps (x² for x, when the system is linear in x²: systems.js); `before`: how many equations stand before
 * these on the line, for "the second equation".
 * @returns {{ solution: Map<string, node> | null, steps, status: 'one'|'none'|'many' }}
 */
export const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];

export function solveLinearSystem(cas, equations, vars, shape = (v) => canon(sym(v)), before = 0) {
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
  const system = () => rows.map((r) => eq(display(add(r.coeffs.map((c, i) => mul([N(c), shape(vars[i])])))), display(r.rhs))).reduce((acc, e) => (acc ? op('&', [acc, e]) : e), null);
  // one step for each thing done to an equation, so every line of the working can be shown:
  // equations change places, one is divided by a number, a multiple of one is taken from another
  const nth = (i) => ORDINALS[i + before] ?? `${i + before + 1}th`;
  const record = (id, name, before, values) => {
    const after = system();
    if (after.s !== before.s) steps.push(cas.step(id, name, ['eliminate'], before, after, values));
  };
  let pivotRow = 0;
  const pivots = [];
  for (let col = 0; col < vars.length && pivotRow < rows.length; col++) {
    const p = rows.findIndex((r, i) => i >= pivotRow && !r.coeffs[col].isZero);
    if (p < 0) continue;
    const v = display(shape(vars[col]));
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
    if (!isZero(cas, r.rhs)) return { solution: null, steps, status: 'none' };
  }
  if (pivots.length < vars.length) return { solution: null, steps, status: 'many' };
  const solution = new Map();
  pivots.forEach((col, i) => solution.set(vars[col], display(rows[i].rhs)));
  return { solution, steps, status: 'one' };
}

// ---- inequalities ------------------------------------------------------------------------

const ONE = () => exactNum('1');

const RELATIONS = { '<': (d) => d < 0, '>': (d) => d > 0, '≤': (d) => d <= 0, '≥': (d) => d >= 0, '=': (d) => d === 0 };

/**
 * What must not be 0, or is 0 where a function starts to have a value, as expressions in v: a denominator, a root's
 * or a log's argument, cos u for tan u … `corners`: |u| too, where it turns.
 */
function restrictions(expr, v, { corners = false } = {}) {
  const out = new Map();
  const zero = (...ns) => { for (const n of ns) if (freeSymbols(n).has(v)) out.set(n.s, n); };
  for (const { node: n } of walk(expr, 'pre')) {
    if (!isOp(n) || !freeSymbols(n).has(v)) continue;
    const [a, b] = n.args;
    if (n.op === '/') zero(b);
    if (n.op === 'sqrt' || n.op === 'ln' || (corners && n.op === 'abs')) zero(a);
    if (n.op === 'root') zero(b);
    if (n.op === 'log') zero(b, a, op('-', [a, ONE()]));   // a varying base: 0 and 1 too
    // where the function starts to have a value: arcsin, arccos, arctanh on [-1, 1], arcsec and arccsc outside it, arccosh from 1
    if (['arcsin', 'arccos', 'arctanh', 'arcsec', 'arccsc'].includes(n.op)) zero(op('-', [a, ONE()]), op('+', [a, ONE()]));
    if (n.op === 'arccosh') zero(op('-', [a, ONE()]));
    if (POLES[n.op]) zero(op(POLES[n.op], [a]));
    if (n.op === '^') {
      // a power below 0 has a denominator; a fractional one (x^(1/2)), or one that varies, is real from where its base is 0
      const power = canon(b);
      if (!isN(power) || power.q.sign < 0 || !power.q.isInteger) zero(a);
    }
  }
  return [...out.values()];
}

/**
 * The line (or an interval of it) cut where conditions can change: { l, r, op } each, l op r. The points where l - r is
 * 0 (the equation solver finds them; not for op '=', which is for equations that hold along whole stretches), has no
 * value or starts to have one cut it; a number tested in each interval between them, and each point itself, says
 * where all the conditions hold.
 * @returns {{ pieces: {lo, hi, loClosed, hiClosed}[], points: node[], gaps: node[] }} pieces as exact nodes (null: −∞
 *   or ∞); points: where it was cut; gaps: the single points left out of the pieces. null when it can't be charted.
 */
function chart(cas, conditions, v, { interval = null, defined = [], also = [] } = {}) {
  // `quiet`: a cut is listed only when something changes there: one that only the way it was written brings in (√(x²)
  // for |x|), a pole of tan u, the end of a stretch where l = r
  const cuts = new Map();
  const cut = (n, quiet) => { if (!cuts.has(n.s)) cuts.set(n.s, { expr: n, quiet }); };
  const isPole = (n) => isOp(n) && (n.op === 'sin' || n.op === 'cos');
  for (const { l, r, op: rel } of conditions) {
    if (rel === '=') continue;
    const h = normal(op('-', [l, r]));
    cut(h, false);
    for (const n of restrictions(h, v)) cut(n, isPole(n));
  }
  for (const d of defined) for (const n of restrictions(d, v)) cut(n, isPole(n));
  for (const { l, r, op: rel } of conditions) for (const side of [l, r]) for (const n of restrictions(side, v, { corners: rel === '=' })) cut(n, true);
  const points = new Map();
  const mark = (node, quiet) => {
    const at = numeric(node);
    if (!at || at.im) return;   // complex: not on the line
    if (!points.has(node.s) || !quiet) points.set(node.s, { node, x: at.re, quiet });
  };
  for (const n of also) mark(n, false);
  for (const { expr, quiet } of cuts.values()) {
    const solved = solveEquation(cas, eq(expr, ZERO_NODE), v, { steps: false, ...(interval ? { interval } : {}) });
    if (solved.unsolved.length || solved.periodic) return null;
    for (const n of solved.solutions) mark(n, quiet);
    for (const p of solved.pieces ?? []) for (const n of [p.lo, p.hi]) if (n) mark(n, true);
    for (const n of solved.except ?? []) mark(n, true);
  }
  let sorted = [...points.values()].sort((a, b) => compare(a.node, b.node) || a.quiet - b.quiet).filter((p, i, all) => i === 0 || compare(all[i - 1].node, p.node) !== 0);
  if (interval) sorted = sorted.filter((p) => compare(interval[0], p.node) < 0 && compare(p.node, interval[1]) < 0);

  // do they all hold there? false where a side has no real value
  const holds = (n) => [...defined.map((d) => ({ of: d, test: (d2) => !Number.isNaN(d2) })), ...conditions.map((c) => ({ of: op('-', [c.l, c.r]), test: RELATIONS[c.op] }))].every(({ of, test }) => {
    try { return test(signOf(substitute(of, v, n))); } catch (error) {
      if (error instanceof TooLarge) throw error;
      return false;
    }
  });
  const at = (x) => exactNum(plainDecimal(x));
  // a number between two points (null: none on that side); others when it is too large to work out there
  const between = (a, b) => {
    if (!a && !b) return [at(0), at(1), at(-1)];
    if (!a || !b) { const [p, out] = a ? [a, 1] : [b, -1]; return [1, 0.1, 0.001].map((k) => at(p.x + out * k * Math.max(1, Math.abs(p.x)))); }
    if (b.x - a.x > 1e-6 * Math.max(1, Math.abs(a.x))) return [0.5, 0.1, 0.9].map((k) => at(a.x + k * (b.x - a.x)));
    return [op('/', [op('+', [a.node, b.node]), exactNum('2')])];
  };
  const holdsBetween = (a, b) => {
    const tests = between(a, b);
    for (const [i, n] of tests.entries()) {
      try { return holds(n); } catch (error) { if (i === tests.length - 1) throw error; }
    }
    return false;
  };
  // the line as cells: an interval, a point, an interval … (an interval's ends are points too)
  const ends = interval?.map((node) => ({ node, x: numeric(node).re }));
  const stops = ends ? [ends[0], ...sorted, ...(compare(...interval) ? [ends[1]] : [])] : [null, ...sorted, null];
  const cells = [];
  try {
    stops.forEach((p, i) => {
      if (p) cells.push({ lo: p.node, hi: p.node, point: true, quiet: p.quiet, holds: holds(p.node) });
      if (i < stops.length - 1) cells.push({ lo: p?.node ?? null, hi: stops[i + 1]?.node ?? null, point: false, holds: holdsBetween(p, stops[i + 1]) });
    });
  } catch (error) {
    if (error instanceof TooLarge) return null;
    throw error;
  }
  const pieces = [];
  cells.forEach((c, i) => {
    if (!c.holds) return;
    if (i && cells[i - 1].holds) Object.assign(pieces[pieces.length - 1], { hi: c.hi, hiClosed: c.point });
    else pieces.push({ lo: c.lo, hi: c.hi, loClosed: c.point, hiClosed: c.point });
  });
  const same = (i) => cells[i - 1]?.holds === cells[i].holds && cells[i + 1]?.holds === cells[i].holds;
  return {
    pieces,
    points: cells.filter((c, i) => c.point && !(c.quiet && same(i)) && !(ends && ends.some((e) => e.node === c.lo))).map((c) => c.lo),
    gaps: cells.filter((c, i) => c.point && !c.holds && (cells[i - 1] ?? cells[i + 1])?.holds && (cells[i + 1] ?? cells[i - 1])?.holds).map((c) => c.lo),
  };
}

/**
 * Where an equation that came down to "always true" holds itself: |x| = x from 0 up. { except } when that is
 * everywhere (but for single points where a side has no value), { pieces, points } when it isn't, null when that
 * can't be charted. `found`: answers other branches gave.
 */
function whereAlways(cas, original, v, found, interval) {
  const [l, r] = original.args;
  const partial = walk(original, 'pre').some(({ node: n }) => isOp(n) && freeSymbols(n).has(v)
    && !['+', '-', '*', 'neg', '=', 'sin', 'cos', 'arctan', 'arccot', 'sinh', 'cosh', 'tanh', 'arcsinh', 'sum', 'mean', 'prod'].includes(n.op)
    && !(n.op === '^' && isN(canon(n.args[1])) && canon(n.args[1]).q.isInteger && canon(n.args[1]).q.sign > 0));
  if (!partial) return { except: [] };
  if ([...freeSymbols(original)].some((name) => name !== v)) return null;
  if (settings.complex) {
    // no chart of the plane: it is always true when it is at numbers all round it
    const samples = [[2, 0], [-3, 0], [0.5, 3], [-2, 0.3], [-0.3, -2], [5, -1]].map(([re, im]) => op('+', [exactNum(String(re)), op('*', [exactNum(String(im)), sym('i')])]));
    return samples.every((n) => { const why = check(cas, original, v, n); return why === null || (why !== UNSURE && /no value/.test(why)); }) ? { except: [] } : null;
  }
  const c = chart(cas, [{ l, r, op: '=' }], v, { interval: interval?.map((x) => normal(cas.node(x))), also: found });
  if (!c) return null;
  const whole = (lo, hi) => (interval ? compare(lo, normal(cas.node(interval[0]))) === 0 && compare(hi, normal(cas.node(interval[1]))) === 0 : !lo && !hi);
  if (c.pieces.length && whole(c.pieces[0].lo, c.pieces[c.pieces.length - 1].hi) && c.pieces.length === c.gaps.length + 1) return { except: c.gaps };
  return { pieces: c.pieces, points: c.points };
}

/**
 * An inequality (or a chain, -1 < 2x + 1 < 5) in one unknown, by a sign chart (`chart`). Trigonometric inequalities
 * hold on infinitely many intervals: only on an interval (else unsolved).
 * `options.defined` (an expression): it holds only where that has a real value too — the sign
 * of a derivative counts only where the function is (1/x > 0 with { defined: ln x } has nothing left of 0 to lose,
 * but -1/x² < 0 does: only x > 0 is left).
 * @returns {{ pieces: {lo, hi, loClosed, hiClosed}[] | null, steps }} pieces as exact nodes (null: −∞ or ∞)
 */
export function solveInequality(cas, input, v, options = {}) {
  // a < E < b is a < E and E < b; a chain of any length, each link
  const links = [];
  let first = input;
  while (isOp(first.args[0]) && RELATIONS[first.args[0].op]) {
    links.unshift({ op: first.op, right: first.args[1] });
    first = first.args[0];
  }
  const terms = [first.args[0], first.args[1], ...links.map((l) => l.right)];
  const conditions = [first.op, ...links.map((l) => l.op)].map((rel, i) => ({ l: terms[i], r: terms[i + 1], op: rel }));
  const others = new Set(conditions.flatMap((c) => [...freeSymbols(normal(op('-', [c.l, c.r])))]));
  others.delete(v);
  if (others.size) throw new CasError(`an inequality in ${v} with other unknowns (${[...others].join(', ')}) can't be charted`);
  const interval = options.interval ? options.interval.map((x) => normal(cas.node(x))) : null;
  if (interval) {
    const [lo, hi] = interval.map(numeric);
    if (!lo || !hi || lo.im || hi.im || lo.re > hi.re) throw new CasError('the interval is two numbers, lo then hi');
  }
  // on the whole line a trigonometric inequality holds on infinitely many intervals: only on an interval
  const swings = (n) => walk(normal(n), 'pre').some(({ node }) => isOp(node) && TRIG.has(node.op) && freeSymbols(node).has(v));
  if (!interval && conditions.some((c) => swings(op('-', [c.l, c.r])))) return { pieces: null, steps: [], unsolved: true };
  const defined = options.defined === undefined || options.defined === null ? [] : [cas.node(options.defined)];
  const c = chart(cas, conditions, v, { interval, defined });
  if (!c) return { pieces: null, steps: [], unsolved: true };
  const listed = c.points.length ? c.points.map((n) => cas.format(n)).join(', ') : 'none';
  return {
    pieces: c.pieces,
    steps: [cas.step('solve.sign-chart', 'A sign chart', ['inequality'], input, input, { points: sym(listed), v })],
    ...(interval ? { interval } : {}),
  };
}
