// Factoring a sum in several letters, over the rationals: x² + 5xy + 6y², ax + ay + bx + by, x² - 2x + 1 - y².
//
// The sum is read as a polynomial in its letters (with `kernels`, in e^x, sin x, √x … too) and factored by, in turn:
//   what the coefficients of a power of one letter share    a(x + y) + b(x + y)
//   one letter only                                         factorOverQ (poly.js)
//   every term of one degree in two letters                 x³ - 2xy² + y³, as x³ - 2x + 1
//   a quadratic in a letter (or in a power of it)           two factors when its discriminant is a square
// What none of these splits is left whole: it may have factors only a larger algorithm would find, but what is
// returned always multiplies out to the sum.

import { N, Q, isN, add, mul, pow, powFactor, termsOf, factorsOf, splitCoef, keyOf, display, settings } from './form.js';
import { expand, factorOverQ } from './poly.js';
import { asPower } from './kernels.js';

const ONE = N(Q.ONE);
const MAX_TERMS = 120;
const MAX_LETTERS = 6;
const MAX_TOTAL = 24;

// A polynomial here is a Map: the powers, 'i,j,k' → { e: [i, j, k], c: Q }, no zeros.
const make = (terms) => {
  const out = new Map();
  for (const { e, c } of terms) {
    const k = e.join();
    const had = out.get(k);
    const sum = had ? had.c.add(c) : c;
    if (sum.isZero) out.delete(k); else out.set(k, { e, c: sum });
  }
  return out;
};
const terms = (p) => [...p.values()];
const times = (a, b) => make(terms(a).flatMap((s) => terms(b).map((t) => ({ e: s.e.map((x, i) => x + t.e[i]), c: s.c.mul(t.c) }))));
const minus = (a, b) => make([...terms(a), ...terms(b).map((t) => ({ e: t.e, c: t.c.neg() }))]);
const scaled = (a, k) => make(terms(a).map((t) => ({ e: t.e, c: t.c.mul(k) })));
const compare = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };
const lead = (p) => terms(p).reduce((m, t) => (compare(t.e, m.e) > 0 ? t : m));
const degree = (p, i) => Math.max(0, ...terms(p).map((t) => t.e[i]));
const isNumber = (p) => terms(p).every((t) => t.e.every((x) => x === 0));

/** p / d, or null when it doesn't come out even. */
function over(p, d) {
  const top = lead(d);
  const out = [];
  let rest = p;
  while (rest.size) {
    const t = lead(rest);
    const e = t.e.map((x, i) => x - top.e[i]);
    if (e.some((x) => x < 0) || out.length > MAX_TERMS) return null;
    const q = { e, c: t.c.div(top.c) };
    out.push(q);
    rest = minus(rest, times(make([q]), d));
  }
  return make(out);
}

/** The polynomial whose square p is (leading coefficient positive), or null. */
function squareRoot(p) {
  if (!p.size) return p;
  const top = lead(p);
  const c = rootOf(top.c);
  if (!c || top.e.some((x) => x % 2)) return null;
  let y = make([{ e: top.e.map((x) => x / 2), c }]);
  const first = lead(y);
  let last = first.e;
  for (;;) {
    const rest = minus(p, times(y, y));
    if (!rest.size) return y;
    const t = lead(rest);
    const e = t.e.map((x, i) => x - first.e[i]);
    if (e.some((x) => x < 0) || compare(e, last) >= 0 || y.size > MAX_TERMS) return null;
    last = e;
    y = make([...terms(y), { e, c: t.c.div(first.c.mul(Q.of(2))) }]);
  }
}
const rootOf = (q) => { const r = pow(N(q), N(Q.HALF)); return q.sign >= 0 && isN(r) ? r.q : null; };

/** The coefficients of p in letter i: power → polynomial in the others. */
function inLetter(p, i) {
  const out = new Map();
  for (const t of terms(p)) {
    const list = out.get(t.e[i]) ?? [];
    list.push({ e: t.e.map((x, j) => (j === i ? 0 : x)), c: t.c });
    out.set(t.e[i], list);
  }
  return new Map([...out].map(([d, list]) => [d, make(list)]));
}

/** What several polynomials share, as factors (none: []). */
function shared(list, how) {
  const smallest = list.reduce((a, b) => (b.size < a.size ? b : a));
  if (isNumber(smallest)) return [];
  const out = [];
  let rest = list;
  for (const f of split(smallest, how)) {
    if (isNumber(f)) continue;
    const next = rest.map((p) => over(p, f));
    if (next.every(Boolean)) { out.push(f); rest = next; }
  }
  return out;
}

/** p as a list of factors (a number may be among them). `how` collects what was seen on the way, for the steps. */
function split(p, how) {
  const letters = lead(p).e.map((_, i) => i).filter((i) => degree(p, i) > 0);
  if (!letters.length) return [p];
  // a letter in every term
  const low = lead(p).e.map((_, i) => Math.min(...terms(p).map((t) => t.e[i])));
  if (low.some((x) => x)) {
    const rest = make(terms(p).map((t) => ({ e: t.e.map((x, i) => x - low[i]), c: t.c })));
    return [...low.flatMap((n, i) => Array.from({ length: n }, () => make([{ e: low.map((_, j) => (j === i ? 1 : 0)), c: Q.ONE }]))), ...split(rest, how)];
  }
  if (letters.length === 1) return oneLetter(p, letters[0], (d, i, n) => d.map((c, k) => ({ e: n.map((_, j) => (j === i ? k : 0)), c })));
  // what the coefficients of the powers of a letter share: the grouping
  const byDegree = letters.map((i) => ({ i, d: degree(p, i) })).sort((a, b) => a.d - b.d);
  for (const { i } of byDegree) {
    const common = shared([...inLetter(p, i).values()], []);
    if (common.length) {
      how.push({ id: 'grouping', common: common.reduce(times) });
      return [...common, ...split(common.reduce(over, p), how)];
    }
  }
  if (byDegree[0].d === 1) return [p];   // a·x + b, where a and b share nothing
  // the same degree in every term, two letters: with the second as 1 it is a polynomial in the first
  const total = (t) => t.e.reduce((a, b) => a + b, 0);
  const n = total(lead(p));
  if (letters.length === 2 && terms(p).every((t) => total(t) === n)) {
    const [a, b] = letters;
    const flat = make(terms(p).map((t) => ({ e: t.e.map((x, i) => (i === b ? 0 : x)), c: t.c })));
    return oneLetter(flat, a, (d, i, zero) => d.map((c, k) => ({ e: zero.map((_, j) => (j === i ? k : j === b ? d.length - 1 - k : 0)), c })));
  }
  // a quadratic in xᵏ
  for (const { i, d } of byDegree) {
    const cs = inLetter(p, i);
    if (d % 2 || [...cs.keys()].some((x) => x % (d / 2))) continue;
    const [A, B, C] = [d, d / 2, 0].map((x) => cs.get(x) ?? make([]));
    const root = squareRoot(minus(times(B, B), scaled(times(A, C), Q.of(4))));
    if (!root) { if (d === 2) return [p]; continue; }
    const power = make([{ e: lead(p).e.map((_, j) => (j === i ? d / 2 : 0)), c: Q.ONE }]);
    let f = minus(times(scaled(A, Q.of(2)), power), minus(root, B));   // 2A·xᵏ + B - √D
    const common = shared([...inLetter(f, i).values()], []);
    f = common.reduce(over, f);
    const other = over(p, f);
    if (!other) continue;
    how.push(root.size ? { id: 'quadratic', letter: i, power: d / 2 } : { id: 'square' });
    return [...split(f, how), ...split(other, how)];
  }
  return [p];
}

function oneLetter(p, i, back) {
  const cs = Array.from({ length: degree(p, i) + 1 }, () => Q.ZERO);
  for (const t of terms(p)) cs[t.e[i]] = t.c;
  const { factors } = factorOverQ(cs);
  const zero = lead(p).e.map(() => 0);
  return factors.flatMap((f) => Array.from({ length: f.n }, () => make(back(f.p, i, zero))));
}

// ---- to and from the normal form ---------------------------------------------------------------------

const gcdOf = (a, b) => (b ? gcdOf(b, a % b) : a < 0n ? -a : a);
const lcmOf = (a, b) => (a * b) / gcdOf(a, b);

/**
 * The letters of a sum: { base, rate } for each, a base and what its powers are multiples of. Only plain letters, or
 * with `kernels` any base: e^(2x) is (e^x)², x^(3/2) is (√x)³. null when a term is no product of whole powers of them.
 */
function read(x, kernels) {
  const found = new Map();
  const list = [];
  for (const t of termsOf(expand(x))) {
    const { coef, rest } = splitCoef(t);
    const parts = [];
    for (const f of rest ? factorsOf(rest) : []) {
      let { b, e } = f.k === 'mul' && f.c.isOne && f.fs.length === 1 ? f.fs[0] : { b: f, e: ONE };
      const node = display(b);
      const plain = node.type === 'sym' && !(settings.complex && node.token === 'i');
      let k;   // how many of the letter: a fraction
      let unit = ONE;
      if (isN(e)) k = e.q;
      else {
        const s = splitCoef(e);
        if (!kernels || !s.rest) return null;
        k = s.coef;
        unit = s.rest;
        if (isN(b)) { const p = asPower(b.q); if (!p) return null; k = k.mul(new Q(p.k)); b = N(p.base); }
      }
      if (k.sign < 0 || (!kernels && (!plain || !k.isInteger)) || (isN(b) && isN(e))) return null;
      const key = `${keyOf(b)} ^ ${keyOf(unit)}`;
      const letter = found.get(key) ?? { b, unit, d: (unit === ONE && kernels instanceof Map && kernels.get(keyOf(b))) || 1n };
      letter.d = lcmOf(letter.d, k.d);
      found.set(key, letter);
      parts.push({ letter, k });
    }
    list.push({ coef, parts });
  }
  const letters = [...found.values()];
  if (!letters.length || letters.length > MAX_LETTERS || list.length > MAX_TERMS) return null;
  const p = make(list.map(({ coef, parts }) => ({
    e: letters.map((l) => Number(parts.filter((q) => q.letter === l).reduce((s, q) => s.add(q.k.mul(new Q(l.d))), Q.ZERO).n)), c: coef,
  })));
  if (!p.size || terms(p).some((t) => t.e.reduce((a, b) => a + b, 0) > MAX_TOTAL)) return null;
  const forms = letters.map((l) => (n) => powFactor(l.b, mul([N(new Q(BigInt(n), l.d)), l.unit])));
  const write = (q) => add(terms(q).map((t) => mul([N(t.c), ...t.e.flatMap((n, i) => (n ? [forms[i](n)] : []))])));
  return { p, write, letter: (i) => display(forms[i](1)), plain: letters.every((l) => l.d === 1n && isN(l.unit) && display(l.b).type === 'sym') };
}

/**
 * A sum as { coef, factors: [form], how }, each factor with whole coefficients that share nothing, or null when it is
 * no polynomial or does not split. `kernels` may be a Map, from cancel(): the roots to take of a base. how: { id: 'grouping' | 'square' | 'quadratic' | 'kernel', … } as forms.
 */
export function factorLetters(x, { kernels = false } = {}) {
  const r = read(x, kernels);
  if (!r) return null;
  const how = [];
  const parts = split(r.p, how).filter((f) => !isNumber(f));
  if (parts.length < 2) return null;
  const whole = parts.map((f) => {
    const d = terms(f).reduce((m, t) => lcmOf(m, t.c.d), 1n);
    const g = terms(f).reduce((m, t) => gcdOf(m, (t.c.n * d) / t.c.d), 0n);
    const form = r.write(scaled(f, new Q(d, g)));
    // written with its first term positive
    return splitCoef(termsOf(form)[0]).coef.sign < 0 ? { p: scaled(f, new Q(-d, g)), form: r.write(scaled(f, new Q(-d, g))) } : { p: scaled(f, new Q(d, g)), form };
  });
  const product = whole.map((f) => f.p).reduce(times);
  const coef = lead(r.p).c.div(lead(product).c);
  if (minus(r.p, scaled(product, coef)).size) return null;   // (never: a check of all of the above)
  // the simple ones first; (x - y) before (x + y), (x + 2y) before (x + 3y), (a + b) before (x + y)
  const total = (f) => Math.max(...terms(f.p).map((t) => t.e.reduce((a, b) => a + b, 0)));
  const ordered = (f) => terms(f.p).sort((s, t) => compare(t.e, s.e)).map((t, i, all) => t.c.div(all[0].c));
  const bySize = (f, g) => { const [a, b] = [ordered(f), ordered(g)]; for (let i = 1; i < a.length; i++) { const d = a[i].abs().compare(b[i].abs()) || a[i].sign - b[i].sign; if (d) return d; } return 0; };
  whole.sort((a, b) => total(a) - total(b) || a.p.size - b.p.size || (compare(lead(a.p).e, lead(b.p).e) ? (display(a.form).s < display(b.form).s ? -1 : 1) : bySize(a, b)));
  const notes = how.map((h) => (h.common ? { id: h.id, common: r.write(h.common) } : h.id === 'quadratic' ? { id: h.id, v: r.letter(h.letter), power: h.power } : { id: h.id }));
  return { coef, factors: whole.map((f) => f.form), how: r.plain ? notes : [{ id: 'kernel', kernels: r.p.size ? lead(r.p).e.map((_, i) => r.letter(i)) : [] }, ...notes] };
}

/** The square root of a polynomial in letters, x² - 2xy + y² → x - y, or null. */
export function rootOfLetters(x) {
  const r = read(x, false);
  const y = r && squareRoot(r.p);
  return y ? r.write(y) : null;
}
