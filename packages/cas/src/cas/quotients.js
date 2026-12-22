// 0/0 by algebra, the way it is done before L'Hôpital's rule is met (which, for (f(x + h) − f(x))/h, needs the very
// derivative that is being found): multiply out the top and cancel, make it one fraction, multiply by the conjugate,
// or use the sum formula of sin, cos, a power or a logarithm and a limit that is known. limit.js tries this first.
//
// Each way gives its lines and the value: { moves: [{ id, name, wording?, values, to }], value } or null when it does
// not fit. Lines are held as written (a product with its brackets), so they are not in normal form, and a sum that was
// given keeps its order on every one: √(x + h) does not become √(h + x) (inGivenOrder).

import { op, sym, isOp, isNum, walk, exactNum } from '../expr.js';
import { N, Q, isN, add, mul, neg, pow, canon, display, normal, termsOf, splitCoef, freeSymbols, CasError } from './form.js';
import { coefficients, expand, together, mentions } from './poly.js';
import { gcd } from './rational.js';

const ONE = N(Q.ONE), TWO = N(Q.of(2));
const one = exactNum('1');
const has = (node, v) => freeSymbols(node).has(v);
const over = (a, b) => op('/', [a, b]);
const times = (a, b) => (a.s === '1' ? b : b.s === '1' ? a : op('*', [a, b]));

/** `node` with every sum that stands in `given` (a list of nodes) in the order it has there. */
function inGivenOrder(node, given) {
  const sums = new Map();
  for (const from of given) {
    for (const { node: n } of walk(from, 'pre')) {
      if (!isOp(n) || (n.op !== '+' && n.op !== '-')) continue;
      let key;
      try { key = normal(n).s; } catch { continue; }
      if (key !== n.s && !sums.has(key)) sums.set(key, n);
    }
  }
  if (!sums.size) return node;
  const put = (n) => {
    if (!isOp(n)) return n;
    if (n.op === '+' || n.op === '-') {
      const as = sums.get(n.s) ?? sums.get(normal(n).s);
      if (as) return as;
    }
    const args = n.args.map(put);
    return args.some((arg, i) => arg !== n.args[i]) ? op(n.op, args) : n;
  };
  return put(node);
}

/** `node` with v put in as `to`, simplified; null when that divides by zero or is no number. */
function putIn(cas, node, v, to) {
  const swap = (n) => (isOp(n) ? op(n.op, n.args.map(swap)) : n.type === 'sym' && n.token === v ? to : n);
  const raw = swap(node);
  const zero = (n) => { try { const z = cas.simplify(normal(n), { steps: false }).result; return isNum(z) && Number(z.value) === 0; } catch { return true; } };
  if (walk(raw, 'pre').some(({ node: n }) => (isOp(n) && n.op === '/' && zero(n.args[1])) || (isOp(n) && n.op === 'ln' && zero(n.args[0])))) return null;
  try {
    const out = cas.simplify(normal(raw), { steps: false }).result;
    return out && !/∞|undefined|NaN/.test(out.s) ? out : null;
  } catch (error) {
    if (error instanceof CasError) return null;
    throw error;
  }
}

/** The top and the bottom as polynomials in v (letters may stand in them): multiplied out or put together, then canceled. */
function canceling(cas, f, top, bottom, v, a) {
  const { num, den } = together(canon(f));
  if (!coefficients(num, v) || !coefficients(den, v)) return null;
  let canceled = cas.cancel(f, { steps: false }).result;
  if (canceled.s === f.s) return null;
  const value = putIn(cas, canceled, v, a);
  if (!value) return null;
  const moves = [];
  const t = together(canon(top));
  if (!isN(t.den)) {
    // in whole numbers: (2 - x)/(2x), not (1 - x/2)/x
    const up = expand(t.num);
    const k = N(Q.of(termsOf(up).reduce((m, term) => { const { d } = splitCoef(term).coef; return (m * d) / gcd(m, d); }, 1n)));
    const one = over(over(display(expand(mul([k, up]))), display(mul([k, t.den]))), bottom);
    if (one.s !== f.s && isOp(top) && (top.op === '+' || top.op === '-')) moves.push({ id: 'limit.one-fraction', name: 'One fraction on top', to: one });
  } else if (isOp(top) && (top.op === '+' || top.op === '-') && walk(top, 'pre').some(({ node: n }) => isOp(n) && (n.op === '^' || n.op === '*') && n.args.some((m) => isOp(m) && (m.op === '+' || m.op === '-') && has(m, v)))) {
    const up = expand(canon(top));
    const out = over(display(up), bottom);
    // over a power of v each term is divided on its own: 3x² + 3hx + h², not some product of factors
    if (termsOf(canon(bottom)).length === 1) canceled = display(expand(mul([up, pow(canon(bottom), N(Q.MINUS_ONE))])));
    if (out.s !== f.s) moves.push({ id: 'limit.expand', name: 'Multiply out the top', to: out });
  }
  if ((moves.at(-1)?.to.s ?? f.s) !== canceled.s) moves.push({ id: 'limit.cancel', name: 'Cancel the common factor', wording: moves.length ? 'limit.cancel.then' : 'limit.cancel', to: canceled });
  return { moves, value };
}

const isRoot = (t) => { const { rest } = splitCoef(t); return Boolean(rest) && walk(display(rest), 'pre').some(({ node: n }) => isOp(n) && n.op === 'sqrt'); };

/** A square root in a sum of two terms, above or below: times the conjugate over itself. */
function conjugate(cas, f, top, bottom, v, a) {
  for (const [part, other, above] of [[top, bottom, true], [bottom, top, false]]) {
    const two = termsOf(canon(part));
    if (two.length !== 2 || !two.some((t) => isRoot(t) && mentions(t, v))) continue;
    // the root with a plus first, and the sign between them turned: √(x + 1) − 1 → √(x + 1) + 1
    const first = (t) => (splitCoef(t).coef.sign > 0 ? 0 : 2) + (isRoot(t) ? 0 : 1);
    const [A, B] = first(two[0]) <= first(two[1]) ? two : [two[1], two[0]];
    const plain = display(add([A, neg(B)]));
    const sum = splitCoef(A).coef.sign < 0 ? plain : op(splitCoef(B).coef.sign < 0 ? '+' : '-', [display(A), display(splitCoef(B).coef.sign < 0 ? neg(B) : B)]);
    const squares = display(expand(add([pow(A, TWO), neg(pow(B, TWO))])));
    if (walk(squares, 'pre').some(({ node: n }) => isOp(n) && n.op === 'sqrt' && has(n, v))) continue;
    const line = above ? over(squares, times(other, sum)) : over(times(other, sum), squares);
    const canceled = cas.cancel(line, { steps: false }).result;
    const value = putIn(cas, canceled, v, a);
    if (!value) continue;
    const moves = [{ id: 'limit.conjugate', name: 'The conjugate', wording: above ? 'limit.conjugate.top' : 'limit.conjugate.bottom', values: { conjugate: sum }, to: line }];
    if (canceled.s !== line.s) moves.push({ id: 'limit.cancel', name: 'Cancel the common factor', wording: 'limit.cancel.then', to: canceled });
    return { moves, value };
  }
  return null;
}

/**
 * (g(u + kv) − g(u))/v as v → 0, for g = sin, cos, a power of a number, or ln: the sum formula, the terms grouped
 * round a limit that is known (sin(v)/v → 1), and what is left.
 */
function difference(cas, top, bottom, v, a) {
  if (bottom.s !== v || !isNum(a) || Number(a.value) !== 0) return null;
  const terms = termsOf(canon(top));
  if (terms.length !== 2) return null;
  const [moving, still] = mentions(terms[0], v) ? terms : [terms[1], terms[0]];
  if (mentions(still, v) || !splitCoef(moving).coef.isOne || !splitCoef(still).coef.neg().isOne) return null;
  const g = display(moving), g0 = display(neg(still));
  if (!isOp(g)) return null;
  const inner = ['sin', 'cos', 'ln'].includes(g.op) ? g.args[0] : g.op === '^' && !has(g.args[0], v) ? g.args[1] : null;
  if (!inner) return null;
  // the inside: u + k·v
  const cs = coefficients(canon(inner), v);
  if (!cs || Math.max(...cs.keys()) !== 1 || !cs.has(0)) return null;
  const k = cs.get(1), u = cs.get(0);
  if (!isN(k) || (k.q.sign < 0 && g.op !== '^')) return null;
  const w = display(mul([k, canon(sym(v))])), U = display(u), K = display(k);
  const V = sym(v);
  const value = (x) => cas.simplify(normal(x), { steps: false }).result;
  const checked = (out) => {
    // the formula is of what was given: g(u) is the other term
    const at0 = g.op === '^' ? op('^', [g.args[0], U]) : op(g.op, [U]);
    return normal(at0).s === normal(g0).s ? out : null;
  };
  if (g.op === 'sin' || g.op === 'cos') {
    const [S, C, Sw, Cw] = [op('sin', [U]), op('cos', [U]), op('sin', [w]), op('cos', [w])];
    const swing = over(Sw, V), rest = over(op('-', [Cw, one]), V);
    const sine = g.op === 'sin';
    return checked({
      moves: [
        { id: 'limit.angle-sum', name: 'The sum formula', wording: `limit.angle-sum.${g.op}`, to: over(op('-', [sine ? op('+', [op('*', [S, Cw]), op('*', [C, Sw])]) : op('-', [op('*', [C, Cw]), op('*', [S, Sw])]), sine ? S : C]), V) },
        { id: 'limit.group', name: 'Group the terms', values: { common: sine ? S : C }, to: op(sine ? '+' : '-', [op('*', [sine ? S : C, rest]), op('*', [sine ? C : S, swing])]) },
      ],
      value: value(sine ? op('*', [K, C]) : op('neg', [op('*', [K, S])])),
      known: { wording: 'limit.known.trig', values: { swing, rest, k: K } },
    });
  }
  if (g.op === '^') {
    const b = g.args[0], B0 = op('^', [b, U]), Bw = op('^', [b, w]);
    if (!isNum(b) && b.s !== 'e') return null;
    const known = over(op('-', [Bw, one]), V);
    const slope = b.s === 'e' ? K : value(op('*', [K, op('ln', [b])]));
    return checked({
      moves: [
        { id: 'limit.power-sum', name: 'A sum in the power', to: over(op('-', [op('*', [B0, Bw]), B0]), V) },
        { id: 'limit.group', name: 'Take out the common factor', wording: 'limit.group.factor', values: { common: B0 }, to: op('*', [B0, known]) },
      ],
      value: value(op('*', [B0, slope])),
      known: { wording: 'limit.known', values: { known, k: slope } },
    });
  }
  const t = display(mul([k, canon(sym(v)), pow(u, N(Q.MINUS_ONE))]));
  const log = op('ln', [op('+', [one, t])]);
  const known = over(log, t), slope = value(over(K, U));
  return checked({
    moves: [
      { id: 'limit.combine-logs', name: 'One logarithm', wording: 'limit.combine-logs.quotient', to: over(log, V) },
      { id: 'limit.group', name: 'The same inside and below', wording: 'limit.group.inside', values: { t }, to: op('*', [slope, known]) },
    ],
    value: slope,
    known: { wording: 'limit.known', values: { known, k: one } },
  });
}

/** 0/0 at v = a (a number, or letters) by algebra, or null. f = top/bottom in normal form; `given`: as it was typed. */
export function quotientLimit(cas, f, top, bottom, v, a, given = f) {
  const found = difference(cas, top, bottom, v, a) ?? canceling(cas, f, top, bottom, v, a) ?? conjugate(cas, f, top, bottom, v, a);
  if (!found) return null;
  const order = [given, ...found.moves.map((m) => m.values?.conjugate).filter(Boolean).map((n) => inGivenOrder(n, [given]))];
  const same = (n) => (n?.type ? inGivenOrder(n, order) : n);
  return { ...found, moves: found.moves.map((m) => ({ ...m, to: same(m.to), ...(m.values ? { values: Object.fromEntries(Object.entries(m.values).map(([k, n]) => [k, same(n)])) } : {}) })) };
}
