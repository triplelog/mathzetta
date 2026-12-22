// Integration: the rules in rules/cas/integrals.yaml, and strategies for
// when no rule fits an integral:
//   expand          ∫ (x + 1)² dx → ∫ x² + 2x + 1 dx
//   substitution    ∫ f(ax + b) dx = (1/a) F(ax + b), F from the rules for ∫ f(u) du
//   fractions       division, partial fractions (linear factors, and one irreducible quadratic:
//                   ln and arctan, by completing the square)
//   special shapes  odd powers of sin and cos, secⁿ and cscⁿ (reduction), e^(ax)·sin(bx) (by parts
//                   twice), sin A cos B (product to sum), √(c − kx²) (a trig substitution)
//   u-substitution  ∫ f(g(x))·g′(x) dx = ∫ f(u) du, for any part g of the integrand
//   methods.js      the rest of a first course: powers of trig functions, repeated and irrational factors,
//                   √(ax² + bx + c), fractions in e^x, √x, sin x and cos x
//   by parts        ∫ p·e^x, p·sin x, p·cos x (p a polynomial): p·V − ∫ p′·V;
//                   ∫ p·ln x, p·arctan x (p may be 1): the other way round; ln²x, √x·ln x, x·eˣ·sin x
// What methods.js finds is differentiated and compared with the integrand in plain numbers before it is used.
// A definite integral is the antiderivative's change between the limits, piece by piece where it jumps
// (jumpsOf) or where |…| changes its sign (splitAbs).

import { op, sym, isOp, isNum, walk, replaceAt, exactNum, parse, nodeCount } from '../expr.js';
import { approximate, signOf } from './approx.js';
import { N, isN, add, mul, neg, div, canon, display, normal, termsOf, factorsOf, freeSymbols, powFactor, Q, CasError, POLES, TRIG } from './form.js';
import { expand, coefficients, mentions, together, factorForm, cancel, drawFactored, rationalCoefficients, fromCoefficients, polyDivide, polyDerivative, rationalRoots, evaluateAt, polyMultiply, polyScale, polyAdd } from './poly.js';
import { rewrite } from './rules.js';
import { substitute } from './solve.js';
import { pointOf } from './limit.js';
import { build, lift, replaceAll, isAntiderivative, numberAt, quadrature } from './kernels.js';
import { toSinCos } from './trig.js';
import { inPowers, trigPowers, trigSum, partialFractions, rootOfQuadratic, exponentials, roots, sineOfLog, besideAbs, conjugate, halfAngle, letterSquares, constantOut } from './methods.js';

const MAX_DEPTH = 6;
// one call's work: the integrals it may try on the way (a failed substitution tries others inside it), and the time
const MAX_TRIED = 400;
const MAX_TIME = 3000;
const effort = { tried: 0, until: 0 };
const isOpenIntegral = (n) => isOp(n) && n.op === 'int' && n.args.length === 2;
const integral = (f, v) => op('int', [f, typeof v === 'string' ? sym(v) : v]);

/**
 * ∫ f dv. cas: { set, format, step(...), differentiate(node, v) → node }.
 * @returns {{ node, steps }} the antiderivative (no + C)
 */
export function antiderivative(cas, f, v) {
  Object.assign(effort, { tried: 0, until: Date.now() + MAX_TIME });
  return integralOf(cas, f, v, 0);
}

/** `met`: how often each integral was worked by parts, which can come round to one again and again (∫ x·tan x). */
function integralOf(cas, f, v, depth, met = new Map()) {
  if (depth > MAX_DEPTH) throw new CasError('integration went too deep');
  if (++effort.tried > MAX_TRIED || Date.now() > effort.until) throw new CasError(`no method found for ∫ ${cas.format(f)} d${v}`);
  const steps = [];
  const set = cas.set.view('integrate');
  // the integrand simplified first (sin² + cos² is 1)
  const tidy = rewrite(f, cas.set.view('simplify'), { format: cas.format });
  // every step's from and to are the whole line: the integrand's own steps are shown under the integral sign
  steps.push(...lift(tidy.steps, (n) => normal(integral(n, v))));
  let current = normal(integral(tidy.node, v));
  for (let round = 0; round < 40; round++) {
    const r = rewrite(current, set, { format: cas.format });
    steps.push(...r.steps);
    current = r.node;
    const open = walk(current, 'pre').find(({ node }) => isOpenIntegral(node));
    if (!open) return { node: current, steps };
    const done = (met.get(open.node.s) ?? 0) < 4 ? strategy(cas, open.node, depth, met) : null;
    if (done?.steps[0]?.id === 'integrate.parts') met.set(open.node.s, (met.get(open.node.s) ?? 0) + 1);
    if (!done) {
      throw new CasError(`no rule for ∫ ${cas.format(open.node.args[0])} d${open.node.args[1].token}`);
    }
    // a strategy works on one integral: its steps are put back in the line around it
    const around = current;
    steps.push(...lift(done.steps, (n) => normal(replaceAt(around, open.path, n))));
    current = normal(replaceAt(current, open.path, done.node));
  }
  throw new CasError('integration did not finish');
}

function strategy(cas, node, depth, met) {
  const [g, w] = node.args;
  const v = w.token;
  const x = canon(g);
  const recur = (f, u) => integralOf(cas, normal(f), u, depth + 1);
  const letters = attempt(node, v, () => letterSquares(cas, node, v));
  if (letters) return letters;
  // a log to another base, log₂ x: ln x/ln 2, which every method below knows
  const based = walk(g, 'pre').map(({ node: n }) => n).filter((n) => isOp(n) && n.op === 'log' && !freeSymbols(n.args[0]).has(v) && freeSymbols(n.args[1]).has(v));
  if (based.length) {
    const natural = (n) => op('/', [op('ln', [n.args[1]]), op('ln', [n.args[0]])]);
    const next = integral(based.reduce((out, n) => replaceAll(out, n, natural(n)), g), w);
    return { node: next, steps: [cas.step('integrate.change-of-base', 'Change of base', ['log'], node, next, { log: based[0], natural: natural(based[0]) })] };
  }
  // 0. a number hidden in a denominator, 1/(2x² + 2): out of the integral (the rules see only u/c and c·u)
  const content = numberInside(x, v);
  if (content) {
    const next = op('*', [display(N(content.c)), integral(display(content.rest), w)]);
    return { node: next, steps: [cas.step('integrate.constant', 'Take the number out', ['split', 'minor'], node, next, { c: display(N(content.c)) })] };
  }
  // fractions inside a fraction, or factors to cancel: one canceled fraction first, when that is shorter
  const canceled = cancel(x);
  const simpler = canceled && drawFactored(canceled);
  if (simpler && nodeCount(simpler) < nodeCount(g) && freeSymbols(simpler).has(v)) {
    const next = integral(simpler, w);
    return { node: next, steps: [cas.step('integrate.cancel', 'One fraction', ['cancel'], node, next, {})] };
  }
  // a top of at least the bottom's degree, (x + 1)/(x - 1): divided before anything is multiplied out
  const divided = rationalFunction(cas, node, x, v, true);
  if (divided) return divided;
  // (2x + 1)/(x² - 1): simple fractions of the whole, not of each term of its top
  const split = x.k === 'mul' ? rationalFunction(cas, node, x, v) : null;
  if (split?.steps[0].id === 'integrate.partial-fractions' && canon(split.node.args[0]).k === 'add') return split;
  if (split?.steps[0].id === 'integrate.complete-square' && together(x).num.k === 'add') return split;   // (x + 2)/(x² + 2x + 5): a log and an arctangent at once
  // 1. multiply out
  const expanded = expand(x);
  if (display(expanded).s !== g.s && expanded.k === 'add') {
    // (repeated or irrational factors below: the fraction as a whole, not each term of its top)
    const fractions = x.k === 'mul' && !split ? attempt(node, v, () => partialFractions(cas, node, v, recur)) : null;
    if (fractions) return fractions;
    const next = integral(display(expanded), w);
    const opened = { node: next, steps: [cas.step('integrate.expand', 'Multiply out', ['expand'], node, next, {})] };
    // what only holds together, (1 + cos x)/(x + sin x): when the terms on their own lead nowhere, a substitution in the whole
    if (isPolynomial(x, v)) return opened;
    try {
      const apart = integralOf(cas, display(expanded), v, depth, met);
      return { node: apart.node, steps: [...opened.steps, ...apart.steps] };
    } catch (error) {
      if (!(error instanceof CasError)) throw error;
      const together = uSubstitution(cas, node, v, depth) ?? attempt(node, v, () => uSubstitution(cas, node, v, depth, true));
      if (together) return together;
      for (const method of [exponentials, conjugate, halfAngle]) {
        const done = attempt(node, v, () => method(cas, node, v, recur));
        if (done) return done;
      }
      throw error;
    }
  }
  // 2. a linear substitution
  const linear = linearInside(g, v);
  if (linear) {
    const u = v === 'u' ? 't' : 'u';
    const inner = replaceAll(g, linear.node, sym(u));
    if (!freeSymbols(inner).has(v)) {
      const sub = integralOf(cas, normal(inner), u, depth + 1);
      const back = normal(substitute(sub.node, u, linear.node));
      const result = display(div(canon(back), linear.a));
      // dx = du/a: the 1/a stands in front of the integral in u from the substitution on (∫ e^(2x) dx = ½ ∫ e^u du)
      const overA = (n) => display(div(canon(n), linear.a));
      return {
        node: result,
        steps: [
          cas.step('integrate.substitute', 'Substitute', ['substitute'], node, overA(normal(integral(normal(inner), u))), { u: sym(u), inside: linear.node, a: display(linear.a), v, du: differential(cas, linear.a, v) }),
          ...lift(sub.steps, overA),
          cas.step('integrate.back', 'Substitute back', ['substitute'], overA(sub.node), result, { u: sym(u), inside: linear.node }),
        ],
      };
    }
  }
  // 3. a fraction of polynomials: divide, then partial fractions
  const fraction = rationalFunction(cas, node, x, v);
  if (fraction) return fraction;
  // 4. shapes with a method of their own
  const shaped = specialForms(cas, node, v);
  if (shaped) return shaped;
  // 5. u-substitution: the integrand is f(g)·g′
  const substituted = uSubstitution(cas, node, v, depth);
  if (substituted) return substituted;
  // 6. the methods of methods.js, by parts between those that know their shape and those that take what is left
  const tryAll = (methods) => {
    for (const method of methods) {
      const done = attempt(node, v, () => method(cas, node, v, recur));
      if (done) return done;
    }
    return null;
  };
  const rootFirst = !factorsOf(x).some((f) => inverseIn(f)) && !isPowerOfLine(x, v);
  return tryAll([constantOut, trigPowers, partialFractions, rootOfQuadratic, exponentials, () => uSubstitution(cas, node, v, depth, true), sineOfLog, besideAbs, ...(rootFirst ? [roots] : [])])
    ?? byParts(cas, node, x, v, depth)
    ?? attempt(node, v, () => moreParts(cas, node, x, v, depth))
    ?? tryAll([...(rootFirst ? [] : [roots]), conjugate, halfAngle, trigSum]);
}

/** What a method made of an integral, held to plain numbers: null when it found nothing, or something that isn't right. */
function attempt(node, v, method) {
  let done;
  try { done = method(); } catch (error) {
    if (error instanceof CasError) return null;
    throw error;
  }
  if (!done) return null;
  // what is still an integral is counted as it stands: F + ∫ h has the slope F′ + h
  const closed = [];
  const open = [];
  for (const t of termsOf(canon(done.node))) {
    const fs = factorsOf(t);
    const at = fs.findIndex((f) => f.k === 'atom' && isOpenIntegral(f.node));
    if (at < 0) closed.push(t);
    else open.push(mul([...fs.filter((_, i) => i !== at), canon(fs[at].node.args[0])]));
  }
  return isAntiderivative(display(add(closed)), node.args[0], v, display(add(open))) ? done : null;
}

/** A polynomial times one power of a linear expression, x²·√(x + 1): by parts does it. */
function isPowerOfLine(x, v) {
  const rest = factorsOf(x).filter((f) => mentions(f, v) && !isPolynomial(f, v));
  if (rest.length !== 1 || rest[0].k !== 'mul' || rest[0].fs.length !== 1) return false;
  const cs = coefficients(rest[0].fs[0].b, v);
  return Boolean(cs) && Math.max(...cs.keys()) === 1;
}

/** a dx as it is said: dx, -dx, 2 dx. */
const differential = (cas, a, v) => (isN(a) && a.q.isOne ? `d${v}` : isN(a) && a.q.neg().isOne ? `-d${v}` : `${cas.format(display(a))} d${v}`);

const qn = (q) => display(N(q));   // a rational number as a node
const whole = (k) => exactNum(String(k));

/**
 * ∫ f(g(x))·g′(x) dx = ∫ f(u) du with u = g(x): each part g of the integrand (a function's argument, a power's
 * base or exponent, a denominator, a function itself) is tried in turn; it works when the integrand over g′ is
 * made of g alone: ∫ x·e^(x²) dx (u = x²), ∫ ln x / x dx (u = ln x), ∫ x/(x² + 1) dx (u = x² + 1). `loose`: what is
 * left may need rewriting to be so (`inOnly`).
 */
function uSubstitution(cas, node, v, depth, loose = false) {
  if (depth >= 3) return null;
  const [g, w] = node.args;
  const u = v === 'u' ? 't' : 'u';
  const seen = new Set();
  // (x/(x⁴ + 1) is in x² alone but for dx, and has no x² in it)
  const powers = loose ? [2, 3, 4].map((k) => ({ node: op('^', [sym(v), whole(k)]) })) : [];
  for (const { node: c } of [...walk(g, 'pre'), ...powers]) {
    if (c === g || !isOp(c) || c.s === g.s || seen.has(c.s) || !freeSymbols(c).has(v) || ['der', 'int'].includes(c.op)) continue;
    seen.add(c.s);
    let du;
    try { du = normal(cas.differentiate(c, v)); } catch { continue; }
    if (isNum(du) && Number(du.value) === 0) continue;
    let inner;
    try { inner = loose ? inOnly(g, c, du, v, sym(u)) : replaceAll(normal(op('/', [g, du])), c, sym(u)); } catch { continue; }
    if (freeSymbols(inner).has(v)) continue;
    let F;
    try { F = integralOf(cas, normal(inner), u, depth + 1); } catch { continue; }
    const result = normal(substitute(F.node, u, c));
    return {
      node: result,
      steps: [
        cas.step('integrate.u-substitution', 'Substitute', ['substitute'], node, normal(integral(inner, u)), { u: sym(u), inside: c, du, v }),
        ...F.steps,
        cas.step('integrate.back', 'Substitute back', ['substitute'], F.node, result, { u: sym(u), inside: c }),
      ],
    };
  }
  return null;
}

/** The integrand over g′ in u = c alone: with sec² as 1/cos², sin 2x as 2 sin x cos x; and x² as u − 1 when u = x² + 1. */
function inOnly(g, c, du, v, U) {
  let left = op('/', [replaceAll(g, c, U), du]);
  if (walk(left, 'pre').some(({ node: n }) => isOp(n) && TRIG.has(n.op))) left = replaceAll(normal(toSinCos(left)), normal(toSinCos(c)), U);
  left = normal(left);
  // (e^x − 1)/(1 − e^x) is −1 only once it is factored
  const canceled = freeSymbols(left).has(v) ? cancel(canon(left)) : null;
  if (canceled) left = normal(drawFactored(canceled));
  const cs = freeSymbols(left).has(v) ? rationalCoefficients(coefficients(canon(c), v)) : null;
  const k = cs ? cs.length - 1 : 0;
  if (k < 2 || cs.slice(1, k).some((x) => !x.isZero)) return left;
  const power = build('u b - a /', { u: U, b: cs[0], a: cs[k] });   // xᵏ
  const write = (n) => {
    if (n.s === v || !isOp(n)) return n;
    if (n.op === '^' && n.args[0].s === v && isNum(n.args[1])) {
      const e = canon(n.args[1]);
      if (isN(e) && e.q.isInteger && Number(e.q.n) % k === 0) return op('^', [power, whole(Number(e.q.n) / k)]);
    }
    return op(n.op, n.args.map(write));
  };
  return normal(write(left));
}

/** ax + b in v, with a free of it: { a, node }; null otherwise. */
function linear(n, v) {
  if (!n || !freeSymbols(n).has(v)) return null;
  const cs = coefficients(canon(n), v);
  return cs && Math.max(...cs.keys()) === 1 ? { a: display(cs.get(1)), node: n } : null;
}

/** A factor as base and whole power: sin(x)^3 → { base: sin x, n: 3 }. */
function powerOf(f) {
  if (isOp(f) && f.op === '^' && isNum(f.args[1]) && Number.isInteger(Number(f.args[1].value))) return { base: f.args[0], n: Number(f.args[1].value) };
  return { base: f, n: 1 };
}

function specialForms(cas, node, v) {
  const [g, w] = node.args;
  const factors = factorsOf(canon(g)).map(display).map(powerOf);
  const trig = (f, ...names) => isOp(f.base) && names.includes(f.base.op);
  const step = (id, name, next, values = {}) => ({ node: next, steps: [cas.step(id, name, ['rewrite'], node, next, { v, ...values })] });

  // e^(ax+p)·sin(bx+q), e^(ax+p)·cos(bx+q): by parts twice, the integral comes back, and is solved for
  if (factors.length === 2 && factors.every((f) => f.n === 1)) {
    const e = factors.find((f) => isOp(f.base) && f.base.op === '^' && f.base.args[0].type === 'sym' && f.base.args[0].token === 'e');
    const t = factors.find((f) => trig(f, 'sin', 'cos'));
    const A = e && linear(e.base.args[1], v);
    const B = t && linear(t.base.args[0], v);
    if (A && B) {
      const parts = { a: A.a, b: B.a, s: op('sin', [B.node]), c: op('cos', [B.node]), e: e.base };
      const result = normal(build(t.base.op === 'sin' ? 'e a s * b c * - * a 2 ^ b 2 ^ + /' : 'e a c * b s * + * a 2 ^ b 2 ^ + /', parts));
      return step('integrate.parts-twice', 'By parts twice', result, { e: e.base, t: t.base });
    }
  }

  // sin A·cos B, cos A·cos B, sin A·sin B with A ≠ B: product to sum
  if (factors.length === 2 && factors.every((f) => f.n === 1 && trig(f, 'sin', 'cos') && linear(f.base.args[0], v)) && factors[0].base.args[0].s !== factors[1].base.args[0].s) {
    const [s, c] = factors[0].base.op === 'sin' ? factors : [factors[1], factors[0]];
    const [A, B] = [s.base.args[0], c.base.args[0]];
    const both = (f, sign) => op(f, [op(sign, [A, B])]);
    let sum;
    if (s.base.op === 'sin' && c.base.op === 'cos') sum = op('+', [both('sin', '+'), both('sin', '-')]);
    else if (s.base.op === 'cos') sum = op('+', [both('cos', '-'), both('cos', '+')]);
    else sum = op('-', [both('cos', '-'), both('cos', '+')]);
    const next = normal(integral(op('/', [sum, whole(2)]), w));
    return step('integrate.product-to-sum', 'Product to sum', next);
  }

  // sinᵐ x·cosⁿ x with an odd power of 3 or more: keep one, and write the rest in the other (cos² = 1 − sin²)
  const sin = factors.find((f) => trig(f, 'sin'));
  const cos = factors.find((f) => trig(f, 'cos'));
  const sameArg = sin && cos ? sin.base.args[0].s === cos.base.args[0].s : true;
  if ((sin || cos) && sameArg && factors.every((f) => f === sin || f === cos) && [sin, cos].every((f) => !f || f.n >= 0)) {
    for (const [odd, other] of [[cos, 'sin'], [sin, 'cos']]) {
      if (!odd || odd.n < 3 || odd.n % 2 === 0) continue;
      const arg = odd.base.args[0];
      const k = (odd.n - 1) / 2;
      const rest = factors.filter((f) => f !== odd).map((f) => op('^', [f.base, whole(f.n)]));
      const parts = [...rest, op('^', [op('-', [whole(1), op('^', [op(other, [arg]), whole(2)])]), whole(k)]), op(odd.base.op, [arg])];
      const rewritten = parts.reduce((all, f) => op('*', [all, f]));
      const next = normal(integral(rewritten, w));
      const first = step('integrate.odd-power', 'An odd power', next, { f: odd.base, other: op(other, [arg]) });
      if (!(arg.type === 'sym' && arg.token === v)) return first;
      // the substitution at once, u = cos x (or sin x): a polynomial in u, integrated term by term
      // (left to the rules, sin⁴¹ x was 21 integrals and 40 rounds of rewriting)
      const u = v === 'u' ? 't' : 'u';
      const m = rest.length ? factors.find((f) => f !== odd).n : 0;
      // a polynomial of degree 2k + m: past 100 its working (and its answer) runs long
      if (2 * k + m > 100) throw new CasError(`a power this high (${odd.n + m}) is not integrated here`);
      const sign = odd.base.op === 'sin' ? -1 : 1;   // d(cos x) = −sin x dx
      const poly = build('1 u 2 ^ - k ^ u m ^ *', { u: sym(u), k, m });
      const cs = coefficients(expand(canon(poly)), u);
      if (!cs) return first;
      const inU = inPowers(cas, next, v, {
        inside: op(other, [arg]), du: sign < 0 ? op('neg', [odd.base]) : odd.base,
        terms: [...cs].map(([d, c]) => [d, c.q.mul(Q.of(sign))]), inU: sign < 0 ? op('neg', [poly]) : poly,
      });
      return { node: inU.node, steps: [...first.steps, ...inU.steps] };
    }
  }

  // secⁿ x, cscⁿ x (n ≥ 3): the reduction formula, down to sec² or sec
  if (factors.length === 1 && factors[0].n >= 3 && trig(factors[0], 'sec', 'csc') && factors[0].base.args[0].type === 'sym' && factors[0].base.args[0].token === v) {
    const { base, n } = factors[0];
    const x = base.args[0];
    const partner = base.op === 'sec' ? op('tan', [x]) : op('cot', [x]);
    // ∫ secⁿ = secⁿ⁻² tan/(n − 1) + (n − 2)/(n − 1) ∫ secⁿ⁻²;  ∫ cscⁿ = −cscⁿ⁻² cot/(n − 1) + (n − 2)/(n − 1) ∫ cscⁿ⁻²
    const first = op('/', [op('*', [op('^', [base, whole(n - 2)]), partner]), whole(n - 1)]);
    const again = op('*', [op('/', [whole(n - 2), whole(n - 1)]), integral(op('^', [base, whole(n - 2)]), w)]);
    const next = normal(op('+', [base.op === 'sec' ? first : op('neg', [first]), again]));
    return step('integrate.reduction', 'Reduction formula', next, { f: base, n: whole(n) });
  }

  // √(c − kx²) and 1/√(c − kx²) (c, k > 0): x = √(c/k)·sin θ
  const radical = (r) => {
    if (!isOp(r) || r.op !== 'sqrt') return null;
    const cs = coefficients(canon(r.args[0]), v);
    if (!cs || cs.size !== 2 || !cs.has(2) || !cs.has(0)) return null;
    const [k, c] = [cs.get(2), cs.get(0)];
    if (!isN(k) || !isN(c) || k.q.sign >= 0 || c.q.sign <= 0) return null;
    return { k: k.q.neg(), c: c.q, root: r };
  };
  const x = sym(v);
  const sqrtOf = (q) => op('sqrt', [qn(q)]);
  const top = radical(g);
  const below = isOp(g) && g.op === '/' && isNum(g.args[0]) && g.args[0].value === 1 ? radical(g.args[1]) : null;
  if (top || below) {
    const { k, c, root } = top ?? below;
    const arcsin = op('arcsin', [op('*', [x, sqrtOf(k.div(c))])]);
    const result = top
      ? normal(op('+', [op('/', [op('*', [x, root]), whole(2)]), op('*', [op('/', [qn(c), op('*', [whole(2), sqrtOf(k)])]), arcsin])]))
      : normal(op('/', [arcsin, sqrtOf(k)]));
    return step('integrate.trig-substitution', 'A trig substitution', result, { x, a: normal(sqrtOf(c.div(k))) });
  }
  return null;
}

/**
 * p/q with exact coefficients: when deg p ≥ deg q, long division (x²/(x² + 1) = 1 - 1/(x² + 1));
 * when q has distinct rational roots, partial fractions (1/(x² - 1) = ½/(x - 1) - ½/(x + 1)).
 */
function rationalFunction(cas, node, x, v, divideOnly = false) {
  const { num, den } = together(x);
  if (!mentions(den, v)) return null;
  const p = rationalCoefficients(coefficients(num, v));
  const q = rationalCoefficients(coefficients(den, v));
  if (!p || !q || q.length < 2) return null;
  const variable = canon(sym(v));
  const poly = (cs) => fromCoefficients(cs, v);
  if (p.length >= q.length) {
    const { q: quotient, r } = polyDivide(p, q);
    const next = integral(display(add([poly(quotient), div(poly(r), poly(q))])), sym(v));
    return { node: next, steps: [cas.step('integrate.divide', 'Divide the polynomials', ['divide'], node, next, {})] };
  }
  if (divideOnly) return null;
  const { roots, rest } = rationalRoots(q);
  const distinct = new Set(roots.map(String)).size === roots.length;
  // what is left after the rational roots: nothing, or one quadratic with no real roots
  const quadratic = rest.length === 3 && rest[1].mul(rest[1]).sub(Q.of(4).mul(rest[0]).mul(rest[2])).sign < 0;
  if (!distinct || (rest.length !== 1 && !quadratic) || (!roots.length && !quadratic)) return null;
  // A_i = p(r_i) / q′(r_i), for each simple root
  const dq = polyDerivative(q);
  const A = roots.map((r) => evaluateAt(p, r).div(evaluateAt(dq, r)));
  const terms = roots.map((r, i) => div(N(A[i]), add([variable, N(r.neg())])));
  if (!quadratic) {
    const next = integral(display(add(terms)), sym(v));
    return { node: next, steps: [cas.step('integrate.partial-fractions', 'Partial fractions', ['partial-fractions'], node, next, {})] };
  }
  // the rest of p/q is (Bx + C)/Q: p − Σ A_i·q/(x − r_i), divided by the linear factors
  let numerator = p;
  roots.forEach((r, i) => { numerator = polyAdd(numerator, polyScale(polyDivide(q, [r.neg(), Q.of(1)]).q, A[i].neg())); });
  const L = roots.reduce((acc, r) => polyMultiply(acc, [r.neg(), Q.of(1)]), [Q.of(1)]);
  const { q: BC } = polyDivide(numerator, L);
  const [C, B] = [BC[0] ?? Q.ZERO, BC[1] ?? Q.ZERO];
  // with linear factors too, 1/(x(x² + 1)): the simple fractions first, 1/x - x/(x² + 1); then each on its own
  if (terms.length) {
    const next = integral(display(add([...terms, div(fromCoefficients([C, B], v), fromCoefficients(polyDivide(q, L).q, v))])), sym(v));
    return { node: next, steps: [cas.step('integrate.partial-fractions', 'Partial fractions', ['partial-fractions'], node, next, {})] };
  }
  // Q = ax² + bx + c = a((x + b/2a)² + D/4a²) with D = 4ac − b²: (Bx + C)/Q = (B/2a)·Q′/Q + (C − Bb/2a)/Q
  const [c0, b0, a0] = polyDivide(q, L).q;   // the quadratic: q over its linear factors, exactly
  const D = Q.of(4).mul(a0).mul(c0).sub(b0.mul(b0));
  const Qnode = fromCoefficients([c0, b0, a0], v);
  const logPart = B.div(Q.of(2).mul(a0));
  const arcPart = C.sub(B.mul(b0).div(Q.of(2).mul(a0)));
  const root = op('sqrt', [qn(D)]);
  const lnTerm = op('*', [qn(logPart), op('ln', [op('abs', [display(Qnode)])])]);
  const arctanTerm = op('*', [op('/', [op('*', [whole(2), qn(arcPart)]), root]), op('arctan', [op('/', [display(fromCoefficients([b0, a0.mul(Q.of(2))], v)), root])])]);
  const next = normal(op('+', [lnTerm, arctanTerm]));
  return { node: next, steps: [cas.step('integrate.complete-square', 'Complete the square', ['partial-fractions'], node, next, { Q: display(Qnode) })] };
}

/** x = c · rest with c a number that isn't 1, counting the number inside a sum below (1/(2x + 2) = ½ · 1/(x + 1)). */
function numberInside(x, v) {
  const { num, den } = together(x);
  const top = factorForm(num);
  const bottom = factorForm(den);
  const c = top.coef.div(bottom.coef);
  if (c.isOne || !mentions(x, v)) return null;
  const rest = mul([...top.factors.map((f) => powFactor(f.base, f.exp)), ...bottom.factors.map((f) => powFactor(f.base, neg(f.exp)))]);
  return { c, rest };
}

/** The linear expression ax + b (not x itself) that every x in g sits inside, or null. */
function linearInside(g, v) {
  const candidates = new Map();
  for (const { node } of walk(g, 'pre')) {
    if (!isOp(node)) continue;
    // inside a function, a power (base or exponent), a root, or a denominator
    const parts = node.op === '^' ? node.args : node.op === '/' ? [node.args[1]] : node.op === 'der' || node.op === 'int' ? []
      : node.args.length === 1 || node.op === 'root' ? [node.args[node.args.length - 1]] : [];
    for (const p of parts) {
      if (p.type === 'sym' || !freeSymbols(p).has(v)) continue;
      const cs = coefficients(canon(p), v);
      if (!cs || Math.max(...cs.keys()) !== 1) continue;
      const a = cs.get(1);
      if (mentions(a, v) || (isN(a) && a.q.isZero)) continue;
      candidates.set(p.s, { node: p, a });
    }
  }
  for (const c of candidates.values()) {
    const left = replaceAll(g, c.node, sym('§'));
    if (!freeSymbols(left).has(v)) return c;
  }
  return null;
}

const isPolynomial = (x, v) => {
  const cs = coefficients(x, v);
  return Boolean(cs) && [...cs.values()].every((c) => !mentions(c, v)) && Math.max(...cs.keys()) >= 1;
};

function byParts(cas, node, x, v, depth) {
  if (depth >= MAX_DEPTH) return null;
  const fs = factorsOf(x);
  const poly = fs.filter((f) => isPolynomial(f, v) || !mentions(f, v));
  const rest = fs.filter((f) => !poly.includes(f));
  if (rest.length !== 1) return null;
  const p = mul(poly);
  const h = rest[0];
  const hNode = display(h);
  const kind = isOp(hNode) ? hNode.op : '';
  // ∫ arctan x dx: u = arctan x, dv = dx (p is 1, and only an inverse function is worth it)
  if (!mentions(p, v) && !INVERSES.has(kind)) return null;
  // a fraction or a root (x/(x⁴ + 1)) is not made simpler by its integral, unless it is a power of ax + b
  if (isAlgebraic(hNode, v) && !isPowerOfLine(x, v)) return null;
  if (kind === '^' && inverseIn(h)) return null;   // x·ln²x: the log is what goes, a power at a time (moreParts)
  let u;
  let dv;
  if (INVERSES.has(kind)) {
    u = h;
    dv = p;
  } else {
    u = p;
    dv = h;
  }
  let V;
  try {
    V = integralOf(cas, display(dv), v, depth + 1);
  } catch {
    return null;
  }
  const du = canon(cas.differentiate(display(u), v));
  const uV = mul([u, canon(V.node)]);
  const remaining = integral(display(mul([du, canon(V.node)])), sym(v));
  const next = normal(op('-', [display(uV), remaining]));
  return {
    node: next,
    steps: [cas.step('integrate.parts', 'Integration by parts', ['parts'], node, next, { u: display(u), dv: display(dv), V: V.node, du: display(du), v })],
  };
}

const INVERSES = new Set(['ln', 'arctan', 'arcsin', 'arccos', 'arcsec', 'arccsc', 'arccot', 'arcsinh', 'arccosh', 'arctanh']);
/** ln x, arctan x … or a whole power of one, among a form's factors: what is differentiated by parts. */
function inverseIn(f) {
  const n = display(f);
  const base = isOp(n) && n.op === '^' && /^\d+$/.test(n.args[1].s) ? n.args[0] : n;
  return isOp(base) && INVERSES.has(base.op);
}
const ALGEBRAIC = new Set(['+', '-', '*', '/', 'neg', 'sqrt', 'root', '^', 'abs']);
/** Made of v by + − × ÷, powers and roots alone. */
const isAlgebraic = (n, v) => !freeSymbols(n).has(v) || !isOp(n) || (ALGEBRAIC.has(n.op) && (n.op !== '^' || !freeSymbols(n.args[1]).has(v)) && n.args.every((a) => isAlgebraic(a, v)));

/**
 * By parts, further: ∫ ln²x, √x·ln x, x·arcsin x (the log or inverse function differentiated, the rest algebraic and
 * integrated), and ∫ x·eˣ·sin x, x·sec²x (a polynomial differentiated, the rest a product integrated).
 */
function moreParts(cas, node, x, v, depth) {
  const fs = factorsOf(x);
  const inverse = fs.filter(inverseIn);
  const others = fs.filter((f) => !inverseIn(f));
  const parts = (u, dv) => {
    const V = integralOf(cas, display(dv), v, depth + 1).node;
    const du = canon(cas.differentiate(display(u), v));
    const next = normal(op('-', [display(mul([u, canon(V)])), integral(display(mul([du, canon(V)])), sym(v))]));
    return { V, next, steps: [cas.step('integrate.parts', 'Integration by parts', ['parts'], node, next, { u: display(u), dv: display(dv), V, du: display(du), v })] };
  };
  if (inverse.length === 1 && others.every((f) => isAlgebraic(display(f), v))) {
    const done = parts(inverse[0], mul(others));
    // (a log in V would come back as ln x·ln(x + 1): round and round)
    return isAlgebraic(done.V, v) ? { node: done.next, steps: done.steps } : null;
  }
  const poly = fs.filter((f) => isPolynomial(f, v) || !mentions(f, v));
  const rest = fs.filter((f) => !poly.includes(f));
  const wave = (f) => { const n = display(f); return walk(n, 'pre').every(({ node: m }) => !isOp(m) || TRIG.has(m.op) || ALGEBRAIC.has(m.op)) && !isAlgebraic(n, v); };
  if (inverse.length || rest.length < 2 || !poly.some((f) => mentions(f, v)) || !rest.every((f) => wave(f) || /^e .* \^$/.test(display(f).s))) return null;
  const done = parts(mul(poly), mul(rest));
  return { node: done.next, steps: done.steps };
}

/** Does a constant node have a real value? */
function hasRealValue(node) {
  try { return Number.isFinite(approximate(node, { digits: 15 }).number); } catch { return false; }
}

const isZeroAt = (x, v, bound) => { try { return signOf(substitute(display(x), v, bound)) === 0; } catch { return false; } };

const SMOOTH = new Set(['+', '-', '*', 'neg', 'sin', 'cos', 'sinh', 'cosh', 'tanh', 'arctan']);
/**
 * Has x (a form) a power series at bound? Then where it is 0 there it goes to 0 as fast as a power of the distance, which
 * wins against a log of another such function. False when that isn't plain from how x is written.
 */
function isSmoothAt(x, v, bound) {
  const smooth = (n) => {
    if (!isOp(n) || !freeSymbols(n).has(v)) return true;
    if (SMOOTH.has(n.op)) return n.args.every(smooth);
    const [a, b] = n.args;
    if (n.op === '/') return smooth(a) && smooth(b) && !isZeroAt(canon(b), v, bound);
    if (n.op === '^') return (smooth(a) && /^\d+$/.test(b.s)) || (smooth(b) && !freeSymbols(a).has(v) && signOf(a) > 0);
    return false;
  };
  return smooth(display(x));
}

/** The p of ln(p) or ln|p|, when p is a smooth function that is 0 at bound; else null. */
function logInside(x, v, bound) {
  const node = display(x);
  if (!isOp(node) || node.op !== 'ln') return null;
  const p = canon(isOp(node.args[0]) && node.args[0].op === 'abs' ? node.args[0].args[0] : node.args[0]);
  return isSmoothAt(p, v, bound) && isZeroAt(p, v, bound) ? p : null;
}

/** x²·ln x at 0, sin(x)·ln(sin x) at π, (x - 1)·ln(1 - x)² at 1: a log going to -∞ times a power going to 0, which wins. */
function logGoesToZero(t, v, bound) {
  const algebraic = (x) => (x.k === 'mul' && x.c.isOne && x.fs.length === 1 && isN(x.fs[0].e) && x.fs[0].e.q.sign > 0 ? x.fs[0].b : x);
  const kinds = factorsOf(t).map((f) => {
    const base = algebraic(f);
    if (logInside(base, v, bound)) return 'log';
    if (isSmoothAt(base, v, bound) && isZeroAt(base, v, bound)) return 'zero';
    return hasRealValue(substitute(display(f), v, bound)) ? 'number' : 'other';
  });
  return kinds.includes('log') && kinds.includes('zero') && !kinds.includes('other');
}

/**
 * What F's terms come to at an end where some have no value, when those are logs that a power going to 0 takes with it:
 * each alone (x²·ln x at 0), or those of one log together (x⁴·ln(x + 1) - ln|x + 1| at -1). null when they are not.
 */
function valueBesideLogs(F, v, bound) {
  const rest = [];
  const logs = new Map();   // p → what multiplies ln p, summed (inside the interval ln p and ln|p| are the same)
  for (const t of termsOf(canon(F))) {
    if (hasRealValue(substitute(display(t), v, bound))) { rest.push(t); continue; }
    if (logGoesToZero(t, v, bound)) continue;
    const factors = factorsOf(t);
    const at = factors.findIndex((f) => logInside(f, v, bound));
    if (at < 0) return null;
    const p = logInside(factors[at], v, bound);
    const key = [display(p).s, display(neg(p)).s].sort()[0];
    logs.set(key, add([logs.get(key) ?? canon(exactNum('0')), mul(factors.filter((_, i) => i !== at))]));
  }
  for (const c of logs.values()) if (!(isSmoothAt(c, v, bound) && isZeroAt(c, v, bound))) return null;
  return normal(substitute(display(add(rest)), v, bound));
}

/**
 * F at an end of the integral: its value there, or its limit from inside where it has none (x·ln x at 0). Throws when
 * there is no such number: the integral diverges.
 */
function endValue(cas, F, v, bound, side) {
  const atEnd = !pointOf(bound).inf;
  if (atEnd && hasRealValue(substitute(F, v, bound))) return normal(substitute(F, v, bound));
  const beside = atEnd ? valueBesideLogs(F, v, bound) : null;
  if (beside) return beside;
  let L;
  try {
    L = cas.limit(F, v, bound, { steps: false, side: atEnd ? side : undefined });
  } catch (error) {
    if (!(error instanceof CasError)) throw error;
    throw new CasError(`the integral is not worked out here: ${cas.format(F)} has no value at ${v} = ${cas.format(bound)}, and its limit there was not found (${error.message})`);
  }
  if (!L.exists) throw new CasError(`the integral diverges: as ${v} → ${cas.format(bound)}, ${cas.format(F)} has no limit (${L.reason})`);
  if (L.infinite) throw new CasError(`the integral diverges: as ${v} → ${cas.format(bound)}, ${cas.format(F)} goes to ${L.text}`);
  return L.result;
}

/**
 * Where a denominator of f is 0 (1/x at 0, tan x at π/2) in [lo, hi] (nodes, lo ≤ hi), found by solving, so that a
 * pole is caught wherever it falls. `open`: the denominators that could not be solved.
 */
function poles(cas, f, v, lo, hi, everywhere = false) {
  const found = [];
  const open = [];
  for (const d of denominators(f, v)) {
    let r;
    try {
      r = cas.solve(op('=', [d, exactNum('0')]), v, everywhere ? { steps: false } : { steps: false, interval: [lo, hi] });
    } catch (error) {
      if (/^more than/.test(error.message)) throw new CasError(`the integrand has no value at ${error.message.replace(/ answers in that interval$/, '')} points between the limits, so F(b) - F(a) would be wrong`);
      open.push(d);
      continue;
    }
    found.push(...r.solutions, ...(r.pieces ?? []).map((p) => p.lo));
    if (r.unsolved.length) open.push(d);
  }
  return { found, open };
}

/**
 * ∫ from a to b: F(b) − F(a), which is wrong across a point where f has no value (∫ 1/x from -1 to 1): between numeric
 * limits its poles are looked for first, and f is sampled for the rest (ln of a negative).
 */
export function definite(cas, F, v, a, b, f) {
  if ([a, b].some((bound) => pointOf(bound).inf)) return improper(cas, F, v, a, b, f);
  let at = (bound) => normal(substitute(F, v, bound));
  if (f && !freeSymbols(a).size && !freeSymbols(b).size && [...freeSymbols(f)].every((s) => s === v)) {
    const [low, high] = signOf(op('-', [b, a])) >= 0 ? [a, b] : [b, a];
    at = (bound) => endValue(cas, F, v, bound, bound === low ? 'right' : 'left');
    const { found, open } = poles(cas, f, v, low, high);
    for (const root of found) {
      if (signOf(op('-', [root, low])) > 0 && signOf(op('-', [high, root])) > 0) {
        throw new CasError(`the integrand has no value at ${v} = ${cas.format(root)}, between the limits, so F(b) - F(a) would be wrong`);
      }
      // (at a limit the integral may still converge, ∫ 1/√x from 0 to 1 = 2: when F has a value there, below)
    }
    const signs = open.map(() => 0);
    for (let i = 0; i <= 64 && signOf(op('-', [high, low])); i++) {
      const t = op('+', [low, op('*', [op('-', [high, low]), op('/', [exactNum(String(100 * i + 41)), exactNum('6500')])])]);   // (not the middle, where cos(x)^0 may be 0^0)
      const near = () => approximate(t, { digits: 6 }).text;
      if (!hasRealValue(substitute(f, v, t))) {
        throw new CasError(`the integrand has no value at ${v} = ${near()}, between the limits, so F(b) - F(a) would be wrong`);
      }
      // a denominator that could not be solved: one that changes sign has been 0
      open.forEach((d, k) => {
        const sign = signOf(substitute(d, v, t));
        if (sign * signs[k] < 0) throw new CasError(`the integrand has no value near ${v} = ${near()}, between the limits, so F(b) - F(a) would be wrong`);
        signs[k] = sign;
      });
    }
  }
  const shown = op('-', [at(b), at(a)]);
  const value = normal(shown);
  const jumps = f ? jumpsOf(cas, F, v, a, b, at, f) : null;
  if (jumps) return jumps;
  return { value, shown, step: cas.step('integrate.evaluate', 'Between the limits', ['evaluate'], F, shown, { a, b, F, v }) };
}

/**
 * F may have no value where f has one: tan(x/2)'s arctangent at π, for ∫ 1/(2 + cos x) from 0 to 2π. Each side is then
 * worked on its own, with F's limits there; null when there is no such point. Held to a sum of f in plain numbers.
 */
function jumpsOf(cas, F, v, a, b, at, f) {
  const [p, q] = [a, b].map((x) => numberAt(normal(x), {}));
  if (!Number.isFinite(p) || !Number.isFinite(q)) return null;
  const [low, high] = p < q ? [a, b] : [b, a];
  const { found, open } = poles(cas, F, v, low, high);
  const inside = found.map((x) => ({ x, n: numberAt(x, {}) })).filter(({ n }) => n > Math.min(p, q) + 1e-9 && n < Math.max(p, q) - 1e-9).sort((x, y) => x.n - y.n)
    .filter(({ n }, i, all) => !i || n - all[i - 1].n > 1e-9);
  if (!inside.length && !open.length) return null;
  const sum = quadrature(f, v, Math.min(p, q), Math.max(p, q));
  const hold = (value) => {
    if (Number.isFinite(sum) && !(Math.abs(numberAt(value, {}) - (p < q ? sum : -sum)) <= 1e-4 * Math.max(1, Math.abs(sum)))) {
      throw new CasError(`${cas.format(F)} jumps between the limits, so F(b) - F(a) would be wrong`);
    }
  };
  if (!inside.length) { hold(normal(op('-', [at(b), at(a)]))); return null; }
  let shown = null;
  let from = at(low);
  for (const { x } of [...inside, { x: null }]) {
    const to = x ? endValue(cas, F, v, x, 'left') : at(high);
    const piece = op('-', [to, from]);
    shown = shown ? op('+', [shown, piece]) : piece;
    if (x) from = endValue(cas, F, v, x, 'right');
  }
  if (p > q) shown = op('neg', [shown]);
  const value = normal(shown);
  hold(value);
  return { value, shown, step: cas.step('integrate.jumps', 'Each side of a gap', ['evaluate'], F, shown, { F, v, points: inside.map(({ x }) => `${v} = ${cas.format(x)}`).join(', ') }) };
}

/**
 * ∫ₐᵇ of something with |…| in it that has no antiderivative here in one piece (|x² − 1|, |sin x|): split where what is
 * inside changes its sign, each piece without the bars. null when there is no such split.
 */
export function splitAbs(cas, f, v, a, b, start) {
  const [p, q] = [a, b].map((x) => numberAt(normal(x), {}));
  if (!Number.isFinite(p) || !Number.isFinite(q) || p === q) return null;
  if (p > q) {
    const other = splitAbs(cas, f, v, b, a, op('int', [f, sym(v), b, a]));
    const minus = (n) => op('neg', [n]);
    return other && { value: normal(minus(other.value)), shown: minus(other.shown), steps: [cas.step('integrate.turn-round', 'Turn the limits round', ['split', 'minor'], start, minus(op('int', [f, sym(v), b, a])), {}), ...lift(other.steps, minus)] };
  }
  const bars = [...new Map(walk(f, 'pre').filter(({ node: n }) => isOp(n) && n.op === 'abs' && freeSymbols(n).has(v)).map(({ node: n }) => [n.s, n])).values()];
  if (!bars.length || [...freeSymbols(f)].some((s) => s !== v)) return null;
  const cuts = new Map();
  for (const bar of bars) {
    const r = cas.solve(op('=', [bar.args[0], exactNum('0')]), v, { steps: false, interval: [a, b] });
    if (r.unsolved.length || r.pieces) return null;
    for (const x of r.solutions) { const n = numberAt(x, {}); if (n > p + 1e-9 && n < q - 1e-9) cuts.set(n.toFixed(9), { x, n }); }
  }
  const ends = [{ x: a, n: p }, ...[...cuts.values()].sort((x, y) => x.n - y.n), { x: b, n: q }];
  const pieces = ends.slice(1).map((end, i) => {
    const middle = { [v]: (ends[i].n + end.n) / 2 };
    const g = bars.reduce((n, bar) => replaceAll(n, bar, numberAt(bar.args[0], middle) < 0 ? op('neg', [bar.args[0]]) : bar.args[0]), f);
    return { g: normal(g), from: ends[i].x, to: end.x };
  });
  const line = (values) => values.reduce((all, x) => (all ? op('+', [all, x]) : x), null);
  const values = pieces.map(({ g, from, to }) => op('int', [g, sym(v), from, to]));
  const split = line(values);
  const inside = ends.slice(1, -1).map(({ x }) => `${v} = ${cas.format(x)}`).join(', ');
  const steps = [cas.step('integrate.split-abs', 'Split where the sign changes', ['split'], start, split, { bars: bars.map(cas.format).join(', '), points: inside }, inside ? 'integrate.split-abs' : 'integrate.split-abs.one')];
  pieces.forEach(({ g, from, to }, i) => {
    const before = line(values);
    const r = cas.integrate(g, v, { from, to, steps: false });
    values[i] = r.result;
    steps.push(cas.step('integrate.piece', 'One piece', ['evaluate'], before, line(values), { F: r.antiderivative, a: from, b: to, value: r.result }));
  });
  const value = normal(line(values));
  const sum = pieces.reduce((all, { g, from, to }) => all + quadrature(g, v, numberAt(normal(from), {}), numberAt(normal(to), {})), 0);
  if (!(Math.abs(numberAt(value, {}) - sum) <= 1e-5 * Math.max(1, Math.abs(sum)))) return null;
  return { value, shown: line(values), steps };
}

/**
 * ∫ to ±∞: an improper integral, F's limit at each infinite end (and its value, or limit from inside, at a finite
 * one). It converges when every such limit is a number; a pole between the limits is refused, as for finite ones.
 */
function improper(cas, F, v, a, b, f) {
  const ends = [a, b].map((bound) => pointOf(bound));
  const number = (p) => (p.inf ? p.inf * Infinity : approximate(p.fin, { digits: 20 }).number);
  const [lo, hi] = ends.map(number).sort((x, y) => x - y);
  for (const d of f ? denominators(f, v) : []) {
    let r;
    try { r = cas.solve(op('=', [d, exactNum('0')]), v, { steps: false }); } catch { continue; }
    let roots = [...r.solutions, ...(r.pieces ?? []).flatMap((p) => [p.lo, p.hi]).filter(Boolean)];
    // a pole that repeats (tan x, 1/(1 + sin x)) comes on any stretch that is long enough
    if (r.periodic) {
      const from = Number.isFinite(lo) ? Math.ceil(lo) : Number.isFinite(hi) ? Math.floor(hi) - 100 : 0;
      try { roots = roots.concat(cas.solve(op('=', [d, exactNum('0')]), v, { steps: false, interval: [String(from), String(from + 100)].map((x) => normal(exactNum(x))) }).solutions); } catch { /* the ones of one period will do */ }
    }
    for (const root of roots) {
      const at = approximate(root, { digits: 20 });
      if (Number.isFinite(at.number) && !at.im && at.number > lo && at.number < hi) {
        throw new CasError(`the integrand has no value at ${v} = ${cas.format(root)}, between the limits: split the integral there`);
      }
    }
  }
  // F must have no gap of its own on the way (it may jump there)
  const gap = f ? poles(cas, F, v, ...(number(ends[0]) < number(ends[1]) ? [a, b] : [b, a]), true).found.find((x) => { const n = numberAt(x, {}); return n > lo + 1e-9 && n < hi - 1e-9; }) : null;
  if (gap) throw new CasError(`${cas.format(F)} has no value at ${v} = ${cas.format(gap)}, between the limits: split the integral there`);
  // a finite end is neared from inside the interval: from the right at its lower end (the order may be b < a: ∫ from ∞ to 0)
  const ascending = number(ends[0]) < number(ends[1]);
  const [Fa, Fb] = [endValue(cas, F, v, a, ascending ? 'right' : 'left'), endValue(cas, F, v, b, ascending ? 'left' : 'right')];
  const value = normal(op('-', [Fb, Fa]));
  const shown = op('-', [Fb, Fa]);
  return { value, shown, step: cas.step('integrate.improper', 'Limits at the ends', ['evaluate'], F, shown, { a, b, F, v }) };
}

/** The parts of f that divide (a denominator, a negative power's base, tan's cos …) and mention v. */
function denominators(f, v) {
  const out = [];
  walk(f, 'pre').forEach(({ node: n }) => {
    if (!isOp(n)) return;
    let d = null;
    if (n.op === '/') d = n.args[1];
    else if (n.op === '^' && n.args[1].type === 'num' && n.args[1].value < 0) d = n.args[0];
    else if (n.op === '^' && isOp(n.args[1]) && n.args[1].op === 'neg') d = n.args[0];
    else if (POLES[n.op]) d = op(POLES[n.op], [n.args[0]]);
    if (d && freeSymbols(d).has(v) && !out.some((x) => x.s === d.s)) out.push(d);
  });
  return out;
}
