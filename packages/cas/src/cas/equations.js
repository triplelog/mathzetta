// Ways into an equation the plain methods of solve.js leave: the same thing written so that one of them applies.
//
//   equalPowers      2^(3x) = 4^(x + 1): powers of one number, so the exponents are equal; 3^x = 5^(x + 1): logarithms
//   oneBase          4^x − 2^x = 2, e^x + 2e^(−x) = 3: every exponential as a power of one, then a polynomial in it
//   oneLog           ln x + ln(x − 1) = ln 6, log₂ x + log₄ x = 3: one logarithm
//   square           √(x + 5) + √x = 5: one root alone, both sides squared
//   rootOfX          x^(2/3) − x^(1/3) = 6: a polynomial in x^(1/3)
//   withoutBars      |x − 1| + |x + 2| = 5: the bars off, on each stretch of the line
//   oneAngle         sin 2x = cos x, sec² x = 2 tan x, sin x + cos x = 1, sin 3x = sin x: one angle, one function
//
// Each gives { steps, next } (an equation that every solution of this one solves), { steps, cases } (one of these) or
// { steps, poly, u, kernel } (a polynomial in u, which stands for the kernel). They may let in values that solve only
// the new equation: solve.js holds every answer to the original one.

import { op, sym, isOp, walk, exactNum } from '../expr.js';
import { N, Q, isN, add, mul, neg, div, pow, canon, display, normal, termsOf, factorsOf, splitCoef, freeSymbols, keyOf, settings, TRIG, CasError } from './form.js';
import { coefficients, expand, together } from './poly.js';
import { toSinCos } from './trig.js';
import { signOf } from './approx.js';
import { build, replaceAll, exponentialsIn, asPower, numberAt } from './kernels.js';

const eq = (l, r) => op('=', [l, r]);
const zero = N(Q.ZERO);
const one = N(Q.ONE);
const TWO = N(Q.of(2));
const isZeroForm = (x) => isN(x) && x.q.isZero;
const sign = (node) => { try { return signOf(node); } catch { return NaN; } };

/** E = 0 (E in canonical form) written another way, or null. `equation` is how it reads now. */
export function otherWay(cas, equation, E, v) {
  if (settings.complex) return null;
  const letters = [...freeSymbols(display(E))].some((name) => name !== v);
  const c = { cas, equation, E, node: display(E), v, has: (n) => freeSymbols(n).has(v), hasForm: (x) => freeSymbols(display(x)).has(v) };
  // with other letters about, an answer can't be checked: only what adds none
  for (const way of letters ? [oneBase] : [equalPowers, oneBase, oneLog, square, rootOfX, withoutBars, inverses, oneAngle]) {
    const w = way(c);
    if (w) return w;
  }
  return null;
}

/** What a quick solution leaves out (see steps.js); the others are tagged by what they are about. */
const MINOR = new Set(['solve.move', 'solve.one-side', 'solve.isolate-root']);
const step = (c, id, name, from, to, values = {}, wording = id) => c.cas.step(id, name, MINOR.has(id) ? ['move', 'minor'] : id === 'solve.substitute' ? ['substitute'] : ['rewrite'], from, to, { v: sym(c.v), ...values }, wording);
const another = (c) => (c.v === 'u' ? 'w' : 'u');
/** The terms with v on the left as they are, the rest on the right. */
const total = (items) => display(items.length ? add(items) : zero);

// ---- exponentials --------------------------------------------------------------------------------------

/** A term as c·∏ bᵉ with every b a positive number (or e) and v only in the e's: { sign, c, powers: [{ b, e }] }, or null. */
function exponentialTerm(c, t) {
  const { coef, rest } = splitCoef(t);
  const powers = [];
  const others = [];
  for (const f of rest ? factorsOf(rest) : []) {
    if (!c.hasForm(f)) { if (!(sign(display(f)) > 0)) return null; others.push(f); continue; }
    const n = display(f);
    if (!isOp(n) || n.op !== '^' || c.has(n.args[0]) || !(sign(n.args[0]) > 0)) return null;
    powers.push({ b: canon(n.args[0]), e: canon(n.args[1]) });
  }
  return { sign: coef.sign, c: mul([N(coef.abs()), ...others]), powers };
}

/** Two terms that are exponentials (one may be a number), one plus and one minus: their exponents, or their logarithms. */
function equalPowers(c) {
  const terms = termsOf(c.E);
  if (terms.length === 1 || terms.length > 2) return variableBase(c, terms);
  const parts = terms.map((t) => exponentialTerm(c, t));
  if (parts.some((p) => !p)) return variableBase(c, terms);
  if (parts[0].sign === parts[1].sign) return null;
  const [l, r] = parts[0].powers.length ? parts : [parts[1], parts[0]];
  if (!l.powers.length) return null;
  const side = (p) => display(mul([p.c, ...p.powers.map((k) => pow(k.b, k.e))]));
  const sides = eq(side(l), side(r));
  const steps = sides.s === c.equation.s ? [] : [step(c, 'solve.move', 'Move the terms', c.equation, sides)];
  // powers of one number: the exponents are equal
  const asOne = (p) => {
    const list = [...p.powers.map((k) => ({ q: isN(k.b) ? asPower(k.b.q) : null, e: k.e })), ...(isN(p.c) && p.c.q.isOne ? [] : [{ q: isN(p.c) ? asPower(p.c.q) : null, e: one }])];
    return list.every((k) => k.q) && list;
  };
  const [pl, pr] = [asOne(l), asOne(r)];
  const all = pl && pr && [...pl, ...pr];
  if (all && all.every((k) => k.q.base.equals(all[0].q.base))) {
    const base = display(N(all[0].q.base));
    const exponent = (list) => display(expand(add(list.map((k) => mul([N(new Q(k.q.k)), k.e])))));
    const [el, er] = [exponent(pl), exponent(pr)];
    const same = eq(op('^', [base, el]), op('^', [base, er]));
    if (same.s !== sides.s) steps.push(step(c, 'solve.same-base', 'One base', sides, same, { base }));
    return { steps: [...steps, step(c, 'solve.equal-exponents', 'The exponents are equal', same, eq(el, er), { base })], next: eq(el, er) };
  }
  const log = (p) => display(add([...p.powers.map((k) => mul([k.e, canon(op('ln', [display(k.b)]))])), ...(isN(p.c) && p.c.q.isOne ? [] : [canon(op('ln', [display(p.c)]))])]));
  const logs = eq(log(l), log(r));
  const next = eq(display(expand(canon(logs.args[0]))), display(expand(canon(logs.args[1]))));
  if (next.s !== logs.s) steps.push(step(c, 'solve.take-logs', 'Take logarithms', sides, logs), step(c, 'solve.expand', 'Multiply out', logs, next));
  else steps.push(step(c, 'solve.take-logs', 'Take logarithms', sides, next));
  return { steps, next };
}

/** x^(ln x) = e⁴: ln x in the exponent says x is positive, so (ln x)·(ln x) = 4. */
function variableBase(c, terms) {
  const moving = terms.filter(c.hasForm);
  if (moving.length !== 1) return null;
  const { coef, rest } = splitCoef(moving[0]);
  const f = rest && factorsOf(rest).length === 1 ? display(factorsOf(rest)[0]) : null;
  const K = div(neg(add(terms.filter((t) => t !== moving[0]))), N(coef));
  if (!f || !isOp(f) || f.op !== '^' || !c.has(f.args[0]) || !c.has(f.args[1]) || !(sign(display(K)) > 0)) return null;
  const ln = op('ln', [f.args[0]]);
  if (!walk(f.args[1], 'pre').some(({ node }) => node.s === ln.s)) return null;
  const sides = eq(f, display(K));
  const next = eq(normal(op('*', [f.args[1], ln])), c.cas.simplify(op('ln', [display(K)]), { steps: false }).result);
  return { steps: [...(sides.s === c.equation.s ? [] : [step(c, 'solve.move', 'Move the terms', c.equation, sides)]), step(c, 'solve.take-logs', 'Take logarithms', sides, next)], next };
}

/** Every exponential a power of one of them. */
function oneBase(c) {
  let { E, equation } = c;
  const steps = [];
  let found = exponentialsIn(display(E), c.v);
  if (!found) {   // 4^x + 6^x = 2·9^x: divided by 9^x they are powers of 2/3
    const parts = termsOf(E).map((t) => exponentialTerm(c, t));
    if (parts.length < 3 || parts.some((p) => !p || p.powers.length !== 1 || !isN(p.powers[0].b) || keyOf(p.powers[0].e) !== keyOf(parts[0].powers[0].e))) return null;
    const by = parts.reduce((a, b) => (b.powers[0].b.q.compare(a.powers[0].b.q) > 0 ? b : a)).powers[0];
    const e = display(by.e);
    const over = parts.map((p) => display(mul([N(Q.of(p.sign)), p.c, canon(op('^', [display(N(p.powers[0].b.q.div(by.b.q))), e]))])));
    const next = eq(over.reduce((a, b) => normal(op('+', [a, b]))), display(zero));
    steps.push(step(c, 'solve.divide-exponential', 'Divide by an exponential', equation, next, { by: op('^', [display(by.b), e]) }));
    [E, equation] = [canon(next.args[0]), next];
    found = exponentialsIn(next.args[0], c.v);
    if (!found) return null;
  }
  const u = another(c);
  const written = found.write(sym(u));
  if (c.has(written)) return null;
  const poly = canon(written);
  const same = eq(replaceAll(written, sym(u), found.kernel), display(zero));
  const plain = eq(display(E), display(zero));
  if (equation.s !== plain.s) steps.push(step(c, 'solve.one-side', 'Everything on one side', equation, plain));
  if (normal(same.args[0]).s !== display(E).s || same.s !== plain.s) steps.push(step(c, 'solve.same-base', 'One base', plain, same, { base: found.kernel }, 'solve.same-base.kernel'));
  steps.push(step(c, 'solve.substitute', 'Substitute', same, eq(display(poly), display(zero)), { u: sym(u), kernel: found.kernel }, coefficients(poly, u) ? 'solve.substitute' : 'solve.substitute.plain'));
  return { steps, poly, u, kernel: canon(found.kernel) };
}

// ---- logarithms -------------------------------------------------------------------------------------------

const isLog = (n) => isOp(n) && (n.op === 'ln' || n.op === 'log');
const insideOf = (n) => n.args[n.args.length - 1];
const withInside = (n, inside) => op(n.op, [...n.args.slice(0, -1), inside]);

function oneLog(c) {
  const list = walk(c.node, 'pre').map(({ node }) => node).filter((n) => isLog(n) && c.has(insideOf(n)) && !(n.op === 'log' && c.has(n.args[0])));
  if (!list.length) return null;
  const base = (n) => (n.op === 'ln' ? 'e' : n.args[0].s);
  // different bases: powers of one number, or all of them ln
  if (new Set(list.map(base)).size > 1) {
    const powers = list.map((n) => { const b = n.op === 'log' && canon(n.args[0]); return b && isN(b) ? asPower(b.q) : null; });
    const root = powers[0] && powers.every((p) => p && p.base.equals(powers[0].base)) ? display(N(powers[0].base)) : null;
    let next = c.node;
    list.forEach((n, i) => {
      if (n.op === 'ln' || (root && n.args[0].s === root.s)) return;
      next = replaceAll(next, n, root ? op('/', [op('log', [root, insideOf(n)]), display(N(new Q(powers[i].k)))]) : op('/', [op('ln', [insideOf(n)]), op('ln', [n.args[0]])]));
    });
    next = eq(normal(next), display(zero));
    return { steps: [step(c, 'solve.change-base', 'One base for the logarithms', c.equation, next, { base: root ?? sym('e') })], next };
  }
  const L = list[0];
  // ln(x³) where ln x is there too, so x is positive: 3 ln x
  const known = new Set(list.map((n) => insideOf(n).s));
  const powered = list.find((n) => { const m = canon(insideOf(n)); const fs = factorsOf(splitCoef(m).rest ?? one); return fs.length === 1 && isOp(display(fs[0])) && display(fs[0]).op === '^' && known.has(display(fs[0]).args[0].s); });
  const terms = termsOf(c.E);
  const logs = [];
  const rest = [];
  for (const t of terms) {
    if (!c.hasForm(t)) { rest.push(t); continue; }
    const { coef, rest: r } = splitCoef(t);
    const n = r && display(r);
    if (!n || !isLog(n) || base(n) !== base(L)) { logs.length = 0; break; }
    logs.push({ coef, inside: canon(insideOf(n)) });
  }
  if (logs.length < 2 && !(logs.length && rest.length)) {
    if (!powered) return null;
    const m = canon(insideOf(powered));
    const { coef, rest: r } = splitCoef(m);
    const [b, n] = display(r).args;
    if (!coef.isOne) return null;
    const next = eq(normal(replaceAll(c.node, powered, op('*', [n, withInside(powered, b)]))), display(zero));
    return { steps: [step(c, 'solve.log-power', 'The logarithm of a power', c.equation, next, { log: powered, base: b, power: normal(op('*', [n, withInside(powered, b)])) })], next };
  }
  // Σ cᵢ·ln(hᵢ) = K: whole coefficients, then one logarithm of the product
  const lcm = logs.reduce((m, l) => (m * l.coef.d) / gcdOf(m, l.coef.d), 1n);
  const product = (list) => display(mul(list.map((l) => pow(l.inside, N(l.coef.abs().mul(new Q(lcm)))))));
  const [plus, minus] = [logs.filter((l) => l.coef.sign > 0), logs.filter((l) => l.coef.sign < 0)];
  if (!plus.length) return null;
  const K = mul([N(new Q(lcm)), neg(add(rest))]);
  // a number of the same kind on the right, ln 6 or 2 ln 3 or nothing at all: what is inside is equal
  const number = isZeroForm(K) ? one : insideNumber(K, L, base);
  if (number) {
    const other = display(mul([number, canon(minus.length ? product(minus) : display(one))]));
    const logsAlike = eq(withInside(L, product(plus)), withInside(L, other));
    const next = eq(logsAlike.args[0].args.at(-1), other);
    const steps = logsAlike.s === c.equation.s ? [] : [step(c, 'solve.combine-logs', 'One logarithm on each side', c.equation, logsAlike)];
    return { steps: [...steps, step(c, 'solve.same-log', 'What is inside is equal', logsAlike, next)], next };
  }
  if (logs.length < 2) return null;
  const inside = minus.length ? normal(op('/', [product(plus), product(minus)])) : product(plus);
  const next = eq(withInside(L, inside), display(K));
  return { steps: [step(c, 'solve.combine-logs', 'One logarithm', c.equation, next)], next };
}

const gcdOf = (a, b) => (b ? gcdOf(b, a % b) : a < 0n ? -a : a);

/** K as the inside of one logarithm like L: 2 ln 3 → 9; null when it is not one. */
function insideNumber(K, L, base) {
  const parts = [];
  for (const t of termsOf(K)) {
    const { coef, rest } = splitCoef(t);
    const n = rest && display(rest);
    if (!n || !isLog(n) || base(n) !== base(L)) return null;
    parts.push(pow(canon(insideOf(n)), N(coef)));
  }
  return parts.length ? mul(parts) : null;
}

// ---- roots, absolute values ----------------------------------------------------------------------------------

/** One root alone, and both sides raised to its power: with two or three of them, or roots multiplied. */
function square(c) {
  const roots = [];
  const plain = [];
  for (const t of termsOf(c.E)) {
    const parts = factorsOf(splitCoef(t).rest ?? one).filter(c.hasForm).map((f) => {
      const n = display(f);
      return isOp(n) && n.op === 'sqrt' ? 2 : isOp(n) && n.op === 'root' && isN(canon(n.args[0])) ? Number(canon(n.args[0]).q.n) : coefficients(f, c.v) ? 0 : NaN;
    });
    if (parts.some(Number.isNaN)) return null;
    (parts.some(Boolean) ? roots : plain).push({ t, n: Math.max(0, ...parts), several: parts.filter(Boolean).length > 1, mixed: new Set(parts.filter(Boolean)).size > 1 });
  }
  if (!roots.length || roots.length > 4 || roots.some((r) => r.mixed || r.n !== roots[0].n)) return null;
  const n = roots[0].n;
  if (roots.length === 1 && !roots[0].several) return null;
  if (n > 2 && !(roots.length === 2 && !plain.length)) return null;
  if (roots.length === 4 && plain.length) return null;
  // the ones with a plus on the left, one of them (two of three or four)
  const left = roots.length >= 3 && !plain.length ? roots.slice(0, 2) : [roots.find((r) => splitCoef(r.t).coef.sign > 0) ?? roots[0]];
  const right = [...roots.filter((r) => !left.includes(r)), ...plain];
  const alone = eq(total(left.map((r) => r.t)), display(neg(add(right.length ? right.map((r) => r.t) : [zero]))));
  const raised = (side) => display(expand(pow(canon(side), N(Q.of(n)))));
  const next = eq(raised(alone.args[0]), raised(alone.args[1]));
  if (rootsIn(next, c) > roots.length) return null;
  const steps = alone.s === c.equation.s ? [] : [step(c, 'solve.isolate-root', left.length > 1 ? 'Two roots on each side' : 'One root alone', c.equation, alone, {}, left.length > 1 ? 'solve.isolate-root.two' : 'solve.isolate-root')];
  return { steps: [...steps, step(c, 'solve.square', n === 2 ? 'Square both sides' : 'Raise both sides', alone, next, { n: String(n) }, n === 2 ? 'solve.square' : 'solve.square.power')], next };
}
const rootsIn = (n, c) => walk(n, 'pre').filter(({ node }) => isOp(node) && (node.op === 'sqrt' || node.op === 'root') && c.has(node)).length;

/** v only as powers v^(p/n): a polynomial in v^(1/n). */
function rootOfX(c) {
  let n = 1n;
  const read = [];
  for (const t of termsOf(c.E)) {
    const { coef, rest } = splitCoef(t);
    let power = Q.ZERO;
    const others = [N(coef)];
    for (const f of rest ? factorsOf(rest) : []) {
      if (!c.hasForm(f)) { others.push(f); continue; }
      const [b, e] = f.k === 'mul' ? [f.fs[0].b, f.fs[0].e] : [f, one];
      if (display(b).s !== c.v || !isN(e)) return null;
      power = power.add(e.q);
      n = (n * e.q.d) / gcdOf(n, e.q.d);
    }
    read.push({ power, c: mul(others) });
  }
  if (n === 1n || n > 12n) return null;
  const u = another(c);
  const poly = add(read.map((t) => mul([t.c, pow(canon(sym(u)), N(t.power.mul(new Q(n))))])));
  const kernel = pow(canon(sym(c.v)), N(new Q(1n, n)));
  const plain = eq(c.node, display(zero));
  return {
    steps: [...(plain.s === c.equation.s ? [] : [step(c, 'solve.one-side', 'Everything on one side', c.equation, plain)]),
      step(c, 'solve.substitute', 'Substitute', plain, eq(display(poly), display(zero)), { u: sym(u), kernel: display(kernel) }, coefficients(poly, u) ? 'solve.substitute' : 'solve.substitute.plain')],
    poly, u, kernel,
  };
}

/** |A| = |B| is A = ±B; other sums of absolute values lose their bars on each stretch between the zeros inside. */
function withoutBars(c) {
  const bars = new Map(walk(c.node, 'pre').filter(({ node }) => isOp(node) && node.op === 'abs' && c.has(node)).map(({ node }) => [node.s, node]));
  if (!bars.size || bars.size > 4) return null;
  const list = [...bars.values()];
  if (list.some((b) => walk(b.args[0], 'pre').some(({ node }) => isOp(node) && node.op === 'abs'))) return null;
  const terms = termsOf(c.E);
  const single = terms.map((t) => { const { coef, rest } = splitCoef(t); const n = rest && display(rest); return n && isOp(n) && n.op === 'abs' ? { coef, inside: canon(n.args[0]) } : null; });
  if (terms.length === 2 && single.every(Boolean) && single[0].coef.sign !== single[1].coef.sign) {
    const [a, b] = single.map((s) => display(mul([N(s.coef.abs()), s.inside])));
    const cases = [eq(a, b), eq(a, normal(op('neg', [b])))];
    return { steps: [step(c, 'solve.abs-equal', 'Equal absolute values', c.equation, cases.reduce((x, y) => op('|', [x, y])), { a, b })], cases };
  }
  // where what is inside changes sign
  const zeros = [];
  for (const b of list) {
    const s = c.cas.solve(eq(b.args[0], display(zero)), c.v, { steps: false });
    if (s.unsolved.length || s.always || s.periodic) return null;
    zeros.push(...s.solutions);
  }
  const at = [...new Set(zeros.map((n) => numberAt(n, {})))].sort((x, y) => x - y);
  if (!at.length || at.some((x) => !Number.isFinite(x))) return null;
  const tests = [at[0] - 1, ...at.slice(1).map((x, i) => (x + at[i]) / 2), at.at(-1) + 1];
  const cases = new Map();
  for (const x of tests) {
    let open = c.node;
    for (const b of list) {
      const value = numberAt(b.args[0], { [c.v]: x });
      if (!Number.isFinite(value)) { open = null; break; }
      open = replaceAll(open, b, value < 0 ? op('neg', [b.args[0]]) : b.args[0]);
    }
    if (open) { const e = eq(normal(open), display(zero)); cases.set(e.s, e); }
  }
  const all = [...cases.values()];
  const points = [...new Map(zeros.map((n) => [n.s, n])).values()].sort((x, y) => numberAt(x, {}) - numberAt(y, {}));
  return { steps: [step(c, 'solve.abs-cases', 'Take the bars off', c.equation, all.reduce((x, y) => op('|', [x, y])), { points: sym(points.map((n) => c.cas.format(n)).join(', ')) })], cases: all };
}

// ---- angles ---------------------------------------------------------------------------------------------------

/** arcsin u and arccos u of the same u: arccos u = π/2 − arcsin u. */
function inverses(c) {
  const all = walk(c.node, 'pre').map(({ node }) => node).filter((n) => isOp(n) && (n.op === 'arcsin' || n.op === 'arccos') && c.has(n));
  const cosine = all.find((n) => n.op === 'arccos' && all.some((m) => m.op === 'arcsin' && m.args[0].s === n.args[0].s));
  if (!cosine) return null;
  const next = eq(normal(replaceAll(c.node, cosine, build('pi 2 / u arcsin -', { pi: sym('pi'), u: cosine.args[0] }))), display(zero));
  return { steps: [step(c, 'solve.inverse-identity', 'Write the arccosine with the arcsine', c.equation, next, { u: cosine.args[0] })], next };
}

const half = (x) => mul([N(Q.HALF), x]);
const func = (name, x) => op(name, [display(x)]);

/** Trig functions of multiples of one angle, brought to one function of one angle. */
function oneAngle(c) {
  const uses = [...new Map(walk(c.node, 'pre').filter(({ node }) => isOp(node) && TRIG.has(node.op) && c.has(node)).map(({ node }) => [node.s, node])).values()];
  if (!uses.length) return null;
  const blank = uses.reduce((n, m) => replaceAll(n, m, sym('?')), c.node);
  if (c.has(blank)) return null;
  // the angles as whole multiples of one, w
  const first = canon(uses[0].args[0]);
  const ratios = uses.map((n) => { const r = div(canon(n.args[0]), first); return isN(r) ? r.q : isN(canon(c.cas.simplify(display(r), { steps: false }).result)) ? canon(c.cas.simplify(display(r), { steps: false }).result).q : null; });
  if (ratios.some((r) => !r)) return null;
  const unit = ratios.reduce((a, b) => new Q(gcdOf(a.n * b.d, b.n * a.d), a.d * b.d)).abs();
  const w = mul([N(unit), first]);
  const k = (n) => Number(ratios[uses.indexOf(uses.find((m) => m.s === n.s))].div(unit).n);
  const angles = new Set(uses.map(k));
  const names = new Set(uses.map((n) => n.op));
  const only = (...allowed) => [...names].every((n) => allowed.includes(n));
  const go = (id, name, next, values = {}, wording = id) => ({ steps: [step(c, id, name, c.equation, eq(next, display(zero)), { u: display(w), ...values }, wording)], next: eq(next, display(zero)) });
  if (angles.size === 1 && angles.has(1)) return sameAngle(c, uses, names, only, w, go);
  if ([...angles].some((a) => a < 1)) return null;
  // sin p ± sin q, cos p ± cos q
  const terms = termsOf(c.E).map((t) => { const { coef, rest } = splitCoef(t); const n = rest && display(rest); return n && isOp(n) && (n.op === 'sin' || n.op === 'cos') ? { coef, name: n.op, x: canon(n.args[0]) } : null; });
  const doubled = angles.size === 2 && angles.has(1) && angles.has(2);
  if (terms.length === 2 && terms.every(Boolean) && terms[0].coef.abs().equals(terms[1].coef.abs()) && !doubled && terms[0].name === terms[1].name) {
    const [p, q] = splitCoef(terms[0].x).coef.compare(splitCoef(terms[1].x).coef) >= 0 ? terms : [terms[1], terms[0]];
    const [mean, off] = [half(add([p.x, q.x])), half(add([p.x, neg(q.x)]))];
    const plus = p.coef.sign === q.coef.sign;
    const [f, g, two] = p.name === 'sin' ? (plus ? ['sin', 'cos', 2] : ['cos', 'sin', 2]) : plus ? ['cos', 'cos', 2] : ['sin', 'sin', -2];
    const product = op('*', [display(N(p.coef.mul(Q.of(two)))), op('*', [func(f, mean), func(g, off)])]);
    return go('solve.sum-to-product', 'A sum as a product', normal(product));
  }
  if (!only('sin', 'cos', 'tan') || Math.max(...angles) > 3) {
    if (!only('sin', 'cos')) return Math.max(...angles) <= 3 ? inSineAndCosine(c, uses, go) : null;
    return null;
  }
  // the multiple angles written out, in what the rest of the equation is in
  const odd = (name) => uses.some((n) => n.op === name && k(n) === 1) && !evenOnly(c.node, func(name, w));
  const [s, co, t] = ['sin', 'cos', 'tan'].map((name) => func(name, w));
  let next = c.node;
  for (const n of uses.filter((m) => k(m) > 1)) {
    const parts = { s, c: co, t };
    const to = k(n) === 3
      ? (n.op === 'sin' ? build('3 s * 4 s 3 ^ * -', parts) : n.op === 'cos' ? build('4 c 3 ^ * 3 c * -', parts) : null)
      : n.op === 'sin' ? build('2 s * c *', parts) : n.op === 'tan' ? build('2 t * 1 t 2 ^ - /', parts)
        : odd('cos') && !odd('sin') ? build('2 c 2 ^ * 1 -', parts) : odd('sin') && !odd('cos') ? build('1 2 s 2 ^ * -', parts) : build('c 2 ^ s 2 ^ -', parts);
    if (!to) return null;
    next = replaceAll(next, n, to);
  }
  return go('solve.multiple-angle', 'Write out the multiple angle', display(expand(canon(next))));
}

/** Does f appear in n only squared (or to another even power)? */
function evenOnly(n, f) {
  if (n.s === f.s) return false;
  if (!isOp(n)) return true;
  if (n.op === '^' && n.args[0].s === f.s) { const e = canon(n.args[1]); return isN(e) && e.q.isInteger && e.q.n % 2n === 0n; }
  return n.args.every((a) => evenOnly(a, f));
}

function inSineAndCosine(c, uses, go) {
  let next = c.node;
  for (const n of uses) if (n.op !== 'sin' && n.op !== 'cos') next = replaceAll(next, n, toSinCos(n));
  return go('solve.in-sin-cos', 'In sines and cosines', normal(next));
}

/** One angle w, several functions of it. */
function sameAngle(c, uses, names, only, w, go) {
  const f = (name) => func(name, w);
  const kernel = (name, next, id, title, wording) => {
    const u = another(c);
    const poly = canon(replaceAll(display(next), f(name), sym(u)));
    if (freeSymbols(display(poly)).has(c.v)) return null;
    const plain = eq(display(next), display(zero));
    const steps = plain.s === c.equation.s ? [] : [step(c, id, title, c.equation, plain, { u: display(w) }, wording)];
    return { steps: [...steps, step(c, 'solve.substitute', 'Substitute', plain, eq(display(poly), display(zero)), { u: sym(u), kernel: f(name) }, coefficients(poly, u) ? 'solve.substitute' : 'solve.substitute.plain')], poly, u, kernel: canon(f(name)) };
  };
  if (names.size === 1) {
    const [name] = names;
    if (['sin', 'cos', 'tan'].includes(name)) return null;   // solve.js has these
    if (termsOf(c.E).filter(c.hasForm).length === 1 && keyOf(c.E) === keyOf(canon(f(name)))) {   // sec u = 0: 1/cos u is never 0
      return { steps: [step(c, 'solve.never', 'No solution', c.equation, c.equation)], cases: [] };
    }
    return kernel(name, c.E, 'solve.one-side', 'Everything on one side');
  }
  if (only('tan', 'cot')) return kernel('tan', canon(replaceAll(c.node, f('cot'), build('1 t /', { t: f('tan') }))), 'solve.reciprocal', 'The cotangent is one over the tangent');
  for (const [a, b] of [['tan', 'sec'], ['cot', 'csc']]) {   // sec² = 1 + tan², csc² = 1 + cot²
    if (!only(a, b)) continue;
    for (const [from, to, by] of [[b, a, '1 f 2 ^ +'], [a, b, 'f 2 ^ 1 -']]) {
      if (!evenOnly(c.node, f(from))) continue;
      const inside = build(by, { f: f(to) });
      const swap = (n) => (isOp(n) ? (n.op === '^' && n.args[0].s === f(from).s ? op('^', [inside, display(N(canon(n.args[1]).q.div(Q.of(2))))]) : op(n.op, n.args.map(swap))) : n);
      return kernel(to, expand(canon(swap(c.node))), 'solve.square-identity', 'One function', `solve.square-identity.${b}`);
    }
  }
  if (!only('sin', 'cos')) return inSineAndCosine(c, uses, go);
  // a·sin w + b·cos w + d = 0, with a number d: R·sin(w + φ)
  const [s, co] = [canon(f('sin')), canon(f('cos'))];
  const parts = { sin: [], cos: [], both: [], rest: [] };
  for (const t of termsOf(c.E)) {
    if (!c.hasForm(t)) { parts.rest.push(t); continue; }
    const over = (x) => mul([t, pow(x, N(Q.MINUS_ONE))]);
    if (!c.hasForm(over(s))) parts.sin.push(over(s));
    else if (!c.hasForm(over(co))) parts.cos.push(over(co));
    else if (!c.hasForm(over(mul([s, co])))) parts.both.push(over(mul([s, co])));
    else return homogeneous(c, f, go, kernel);
  }
  if (parts.both.length && !parts.sin.length && !parts.cos.length) {   // sin w·cos w = d: half of sin 2w
    return go('solve.half-double-angle', 'Half the sine of the double angle', display(add([mul([N(Q.HALF), add(parts.both), canon(func('sin', mul([TWO, w])))]), ...parts.rest])));
  }
  if (parts.both.length || !parts.sin.length || !parts.cos.length) return null;
  let [a, b, d] = [add(parts.sin), add(parts.cos), neg(add(parts.rest.length ? parts.rest : [zero]))];
  const sa = sign(display(a));
  if (!sa) return null;
  if (sa < 0) [a, b, d] = [neg(a), neg(b), neg(d)];
  const tidy = (x) => c.cas.simplify(display(x), { steps: false }).result;
  const R = tidy(pow(add([pow(a, TWO), pow(b, TWO)]), N(Q.HALF)));
  const angle = tidy(canon(op('arctan', [tidy(div(b, a))])));
  const lined = eq(display(add([mul([a, s]), mul([b, co])])), display(d));
  const next = eq(op('sin', [normal(op('+', [display(w), angle]))]), tidy(div(d, canon(R))));
  return {
    steps: [...(lined.s === c.equation.s ? [] : [step(c, 'solve.move', 'Move the terms', c.equation, lined)]),
      step(c, 'solve.one-sine', 'One sine', lined, next, { a: display(a), b: display(b), R, angle, u: display(w) })],
    next,
  };
}

/** a·sin² w + b·sin w·cos w + c·cos² w = d·(sin² w + cos² w): over cos² w, a polynomial in the tangent. */
function homogeneous(c, f, go, kernel) {
  const [s, co, t] = ['sin', 'cos', 'tan'].map((name) => canon(f(name)));
  let next = [];
  for (const term of termsOf(c.E)) {
    if (!c.hasForm(term)) { next.push(mul([term, add([one, pow(t, TWO)])])); continue; }
    const found = [[2, 0], [1, 1], [0, 2]].map(([i, j]) => ({ i, k: mul([term, pow(s, N(Q.of(-i))), pow(co, N(Q.of(-j)))]) })).find(({ k }) => !c.hasForm(k));
    if (!found) return null;
    next.push(mul([found.k, pow(t, N(Q.of(found.i)))]));
  }
  next = expand(add(next));
  // cos w = 0 must not be lost: it solves this where the squared tangent cancels, and is then a factor
  if (!coefficients(canon(replaceAll(display(next), f('tan'), sym('?'))), '?')?.has(2)) {
    const squares = add([pow(s, TWO), pow(co, TWO)]);
    const even = display(expand(add(termsOf(c.E).map((t) => (c.hasForm(t) ? t : mul([t, squares]))))));
    return c.has(even) && even.s !== c.node.s ? go('solve.sum-of-squares', 'Write the number with sin² + cos²', even) : null;
  }
  return isN(coefficients(canon(replaceAll(display(next), f('tan'), sym('?'))), '?')?.get(2) ?? null) ? kernel('tan', next, 'solve.over-cosine', 'Divide by the squared cosine') : null;
}
