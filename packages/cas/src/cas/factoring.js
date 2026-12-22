// How a sum is factored, one move at a time, the way it is done on paper: take out what every term shares, find the
// two numbers that multiply to one coefficient and add to another, split the middle term, a difference of squares or
// of cubes, divide out a root. poly.js finds the answer; this only finds a way to it, and what it says is checked
// against that answer: when the two differ (or no move here fits) there is no way, and the caller says it in one step.

import { op, sym } from '../expr.js';
import { N, Q, isN, add, mul, neg, pow, canon, display, keyOf, termsOf, splitCoef, freeSymbols } from './form.js';
import { gcd, babs } from './rational.js';
import { coefficients, rationalCoefficients, fromCoefficients, factorForm, drawFactored, mergeFactors, nthRootOf, rationalRoots, evaluateAt, polyDivide, exactRootQ } from './poly.js';

const ONE = N(Q.ONE), TWO = N(Q.of(2));
const MAX_MOVES = 12;
const whole = (n) => N(new Q(n));
/** Terms added up as written, in this order (a + b - c): a line that is not in normal form. */
const written = (terms) => terms.reduce((sum, t) => {
  if (!sum) return display(t);
  return splitCoef(t).coef.sign < 0 ? op('-', [sum, display(neg(t))]) : op('+', [sum, display(t)]);
}, null);

/** A form as { coef, factors }, to go into a product. */
function pieces(x) {
  if (isN(x)) return { coef: x.q, factors: [] };
  if (x.k === 'mul') return { coef: x.c, factors: x.fs.map((f) => ({ base: f.b, exp: f.e })) };
  return { coef: Q.ONE, factors: [{ base: x, exp: ONE }] };
}
const bases = (...list) => ({ coef: Q.ONE, factors: list.map((base) => ({ base, exp: ONE })) });

/** p and q with p + q = sum and p·q = product, the smaller (then the negative) one first, or null when they are not whole. */
function pair(sum, product) {
  const D = sum * sum - 4n * product;
  if (D < 0n) return null;
  const root = exactRootQ(new Q(D), 2);
  if (!root || root.d !== 1n || (sum + root.n) % 2n) return null;
  const [p, q] = [(sum - root.n) / 2n, (sum + root.n) / 2n];
  return babs(p) < babs(q) || (babs(p) === babs(q) && p < q) ? [p, q] : [q, p];
}

/** One move on a sum: { moves: [{ id, name, wording, values, held? }], coef, factors }, or null when it stays as it is. */
function split(base, kernels) {
  const all = factorForm(base, kernels);
  const [only] = all.factors;
  const twice = all.factors.length === 1 && isN(only.exp) && only.exp.q.isInteger && only.exp.q.n === 2n;
  if (all.factors.length === 1 && all.coef.isOne && isN(only.exp) && only.exp.q.isOne) return null;

  // what every term shares
  const took = all.notes[0]?.id === 'factor.common' ? all.notes[0].took : null;
  if (took) {
    const rest = pieces(took.rest);
    const common = mul([N(took.coef), ...took.shared.map((f) => pow(f.base, f.exp))]);
    return { moves: [{ id: 'factor.common', name: 'Common factor', values: { common: display(common) } }], coef: took.coef.mul(rest.coef), factors: [...took.shared, ...rest.factors] };
  }

  const two = termsOf(base);
  if (two.length === 2) {
    const [a, b] = two;
    for (const [n, last, id, name] of [[2, neg(b), 'factor.squares', 'A difference of squares'], [3, neg(b), 'factor.cubes-difference', 'A difference of cubes'], [3, b, 'factor.cubes-sum', 'A sum of cubes']]) {
      const p = nthRootOf(a, n), q = nthRootOf(last, n);
      if (!p || !q) continue;
      const values = { a: display(p), b: display(q) };
      const linear = id === 'factor.cubes-sum' ? add([p, q]) : add([p, neg(q)]);
      const other = n === 2 ? add([p, q]) : add([pow(p, TWO), id === 'factor.cubes-sum' ? neg(mul([p, q])) : mul([p, q]), pow(q, TWO)]);
      return { moves: [{ id, name, values }], ...bases(linear, other) };
    }
  }
  if (twice && all.coef.isOne && termsOf(only.base).length === 2) {
    const [a, b] = termsOf(only.base);
    const less = splitCoef(b).coef.sign < 0;
    return { moves: [{ id: 'factor.square', wording: less ? 'factor.square.less' : 'factor.square.plus', name: 'A perfect square', values: { a: display(a), b: display(less ? neg(b) : b) } }], coef: Q.ONE, factors: [only] };
  }

  const letters = [...freeSymbols(display(base))];
  const cs = letters.length === 1 ? rationalCoefficients(coefficients(base, letters[0])) : null;
  if (cs && cs.every((c) => c.isInteger) && cs[cs.length - 1].sign > 0) return splitPolynomial(base, cs, letters[0]);

  // (x + 2y)(x + 3y): two terms that multiply to 6y² and add to 5y
  if (all.factors.length === 2 && all.coef.isOne && all.factors.every((f) => isN(f.exp) && f.exp.q.isOne)) {
    for (const v of letters) {
      const x = canon(sym(v));
      const others = all.factors.map((f) => add([f.base, neg(x)]));
      if (!others.every((t) => t.k !== 'add' && !isN(t) && !freeSymbols(display(t)).has(v))) continue;
      const [p, q] = others;
      return { moves: [{ id: 'factor.pair', wording: 'factor.pair.terms', name: 'Two terms', values: { c: display(mul([p, q])), b: display(add([p, q])), p: display(p), q: display(q) } }], ...bases(...all.factors.map((f) => f.base)) };
    }
  }
  return null;
}

/** The same for whole coefficients in one letter, lowest degree first, which share nothing. */
function splitPolynomial(base, cs, v) {
  const n = cs.length - 1;
  const at = (d) => cs[d].n;
  // a quadratic in v, or in a power of it: x⁴ - 5x² + 4
  if (n % 2 === 0 && at(n / 2) && at(0) && cs.every((c, d) => c.isZero || d % (n / 2) === 0)) {
    const k = n / 2;
    const z = pow(canon(sym(v)), N(Q.of(k)));
    const [C, B, A] = [at(0), at(k), at(n)];
    const found = pair(B, A * C);
    if (found) {
      const [p, q] = found;
      const values = { a: whole(A), c: whole(C), b: whole(B), p: whole(p), q: whole(q), ac: whole(A * C), z: z };
      const shown = Object.fromEntries(Object.entries(values).map(([key, x]) => [key, display(x)]));
      if (A === 1n) return { moves: [{ id: 'factor.pair', wording: k > 1 ? 'factor.pair.in' : 'factor.pair', name: 'Two numbers', values: shown }], ...bases(add([z, whole(p)]), add([z, whole(q)])) };
      // A·z² + p·z + q·z + C, in two groups: g·z·(A'z + p') + h·(A'z + p')
      const g = gcd(A, babs(p));
      const shared = add([mul([whole(A / g), z]), whole(p / g)]);
      const other = add([mul([whole(g), z]), whole((q * g) / A)]);
      return {
        moves: [
          { id: 'factor.split-middle', name: 'Split the middle term', values: shown, held: written([mul([whole(A), pow(z, TWO)]), mul([whole(p), z]), mul([whole(q), z]), whole(C)]) },
          { id: 'factor.grouping', name: 'Group the terms', values: { common: display(shared) } },
        ],
        ...bases(shared, other),
      };
    }
  }
  // x³ + 2x² + 3x + 6, whose first two terms and last two share a factor
  if (n === 3 && cs.every((c) => !c.isZero) && at(3) * at(0) === at(2) * at(1)) {
    const g = gcd(at(3), babs(at(2)));
    const shared = fromCoefficients([new Q(at(2) / g), new Q(at(3) / g)], v);
    const { q, r } = polyDivide(cs, [new Q(at(2) / g), new Q(at(3) / g)]);
    if (r.every((c) => c.isZero)) return { moves: [{ id: 'factor.grouping', name: 'Group the terms', values: { common: display(shared) } }], ...bases(shared, fromCoefficients(q, v)) };
  }
  if (n < 3) return null;
  const roots = rationalRoots(cs).roots.sort((a, b) => a.abs().compare(b.abs()) || b.sign - a.sign);
  if (!roots.length || !evaluateAt(cs, roots[0]).isZero) return null;
  const [r] = roots;
  const linear = [new Q(-r.n), new Q(r.d)];
  const factor = fromCoefficients(linear, v);
  return { moves: [{ id: 'factor.root', name: 'A root gives a factor', values: { v, root: display(N(r)), factor: display(factor) } }], ...bases(factor, fromCoefficients(polyDivide(cs, linear).q, v)) };
}

/** The factors as text, in no order: to compare two ways of writing a product. */
const same = (f, g) => {
  const text = ({ coef, factors }) => `${coef} ${factors.map((x) => `${keyOf(x.base)}^${keyOf(x.exp)}`).sort().join(' ')}`;
  return text(f) === text(g);
};

/**
 * The moves from a form to its factored form `f` (factorForm's): [{ id, name, wording, values, to }], `to` the whole
 * line after each. null when they do not end at `f`: it is one step then.
 */
export function factoringMoves(x, f, kernels = false) {
  let state = mergeFactors(pieces(x).coef, pieces(x).factors, []);
  const out = [], done = new Set();
  for (let guard = 0; guard < MAX_MOVES; guard++) {
    const at = state.factors.findIndex((g) => g.base.k === 'add' && isN(g.exp) && g.exp.q.isInteger && !done.has(keyOf(g.base)));
    if (at < 0) return out.length && same(state, f) ? out : null;
    const { base, exp } = state.factors[at];
    const found = split(base, kernels);
    if (!found) { done.add(keyOf(base)); continue; }
    const alone = state.factors.length === 1 && isN(exp) && exp.q.isOne;   // "It is a difference of squares"; else the part is named
    const after = mergeFactors(state.coef.mul(found.coef.pow(exp.q.n)), [
      ...state.factors.slice(0, at), ...found.factors.map((g) => ({ base: g.base, exp: mul([g.exp, exp]) })), ...state.factors.slice(at + 1),
    ], []);
    for (const { held, ...move } of found.moves) {
      // a part held as written goes in where its factor is
      const line = held ? { ...state, factors: state.factors.map((g, i) => (i === at ? { ...g, held } : g)) } : after;
      out.push({ wording: move.id, ...move, values: { it: alone ? 'It' : display(base), ...move.values }, to: drawFactored(line) });
    }
    state = after;
  }
  return null;
}
