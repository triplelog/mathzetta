// Systems that are not linear: y = x², y = x + 2; x² + y² = 25, x + y = 7; 1/x + 1/y = 5, 1/x - 1/y = 1.
//
// The equations are worked on one line, joined by "and", a set of solutions as "… or …". In turn:
//   an equation in one unknown       solved (solve.js), and each answer put in the others
//   an unknown to the first power    y = x + 2: solved for, and put in the others
//   each unknown in one shape only   x² and y², 1/x and 1/y: a linear system in those
//   2^(x + y) = 8, ln x + ln y = 0   undone by a log or a power, one to one, for one of its unknowns
//   a term two equations share       one equation taken from the other
//   a product equal to 0             each factor
// Every solution is held to the equations as they were given, and none is lost on the way: where a method can't be
// sure of that, there is no answer (a CasError).

import { op, sym, isOp, parse } from '../expr.js';
import { N, Q, isN, add, mul, pow, neg, div, canon, display, normal, termsOf, factorsOf, splitCoef, freeSymbols, keyOf, settings, CasError } from './form.js';
import { coefficients, expand, factorForm } from './poly.js';
import { approximate } from './approx.js';
import { substitute, solveLinearSystem, isZero, ORDINALS } from './solve.js';
import { lift } from './kernels.js';

const ZERO = N(Q.ZERO);
const MAX_SOLUTIONS = 32;
const MAX_STEPS = 60;
/** Steps on an equation that lose no solution and add none, whatever the letters in it are. */
const ONE_TO_ONE = new Set(['normal', 'iso-exp', 'iso-exponential', 'iso-ln', 'iso-log', 'iso-log-base', 'iso-sqrt', 'iso-odd-power', 'solve.same-base', 'solve.equal-exponents', 'solve.move', 'solve.one-side', 'solve.collect']);
/** Multiplying or dividing loses none either when it is by a number, and not by a letter that may be 0. */
const losesNone = ({ id, from, to }) => ONE_TO_ONE.has(id)
  || (/^solve\.(divide|multiply)$/.test(id) && isN(div(canon(parse(from).args[0]), canon(parse(to).args[0]))));

/** Not a set of points: infinitely many solutions. */
export class Many extends Error {}

const eq = (l, r) => op('=', [l, r]);
const join = (o, list) => list.reduce((a, b) => op(o, [a, b]));
const and = (list) => join('&', list);
/** (a and b) and c, a and (b and c): the same line, written one way. */
const flat = (n) => {
  if (!isOp(n) || (n.op !== '&' && n.op !== '|')) return n;
  const parts = (m) => (isOp(m) && m.op === n.op ? m.args.flatMap(parts) : [flat(m)]);
  return join(n.op, parts(n));
};

/**
 * @returns {{ solutions: Map<string, node>[], steps }} throws Many, or a CasError when it can't be sure of them all
 */
export function solveSystemOf(cas, equations, vars) {
  if (settings.complex) throw new CasError('only linear systems are solved in complex mode');
  const steps = [];
  const named = new Set(vars);
  const unknownsOf = (x) => vars.filter((v) => freeSymbols(display(x)).has(v));
  const inNode = (n) => vars.filter((v) => freeSymbols(n).has(v));
  const tidy = (n) => cas.simplify(n, { steps: false }).result;
  const zeroOf = (e) => add([canon(e.args[0]), neg(canon(e.args[1]))]);
  const emit = (id, name, tags, from, to, values = {}, wording = id) => {
    if (steps.length > MAX_STEPS) throw new CasError('no exact method for this system');
    if (from.s !== to.s) put(cas.step(id, name, tags, from, to, values, wording));
  };
  const put = (...more) => {
    for (const s of more) {
      const [from, to] = [flat(parse(s.from)).s, flat(parse(s.to)).s];
      if (from !== to || s.from === s.to) steps.push({ ...s, from, to, path: null });   // (a check changes nothing: solve.no-real)
    }
  };
  /** The line as it is now (a case worked on until nothing is left of it is no longer as it was). */
  const here = (otherwise) => (steps.length ? parse(steps.at(-1).to) : otherwise);
  const lineOf = (list) => join('|', list.map((s) => and([...s].map(([v, n]) => eq(sym(v), n)))));
  /** e with values put in, each side worked out. */
  const filled = (e, values) => {
    let n = e;
    for (const [v, value] of values) n = substitute(n, v, value);
    return eq(normal(n.args[0]), normal(n.args[1]));
  };
  // "the second equation" counts those already solved, which stand before the ones worked on (`whole.before` of them)
  const nth = (i, whole) => sym(ORDINALS[i + whole.before] ?? `${i + whole.before + 1}th`);
  const inside = (whole, more, f) => Object.assign(f, { before: whole.before + more });

  /** Every solution of the equations, as Maps; `whole` puts their line back in the line of the whole system. */
  function solve(given, open, whole) {
    let list = given;
    // what is always true goes; what never is ends it
    const sums = list.map(zeroOf);
    const fixed = sums.map((x) => !unknownsOf(x).length);
    const never = sums.filter((x, i) => fixed[i] && !isZero(cas, x));
    if (never.some((x) => freeSymbols(display(x)).size)) throw new CasError('this system has a solution only for some values of its letters');
    if (never.length) return [];
    if (fixed.some(Boolean)) {
      const kept = list.filter((_, i) => !fixed[i]);
      if (!kept.length) { if (open.length) throw new Many(); return [new Map()]; }
      emit('system.always', 'Always true', ['tidy'], whole(and(list)), whole(and(kept)));
      list = kept;
    }
    if (!open.length) return [new Map()];
    if (open.some((v) => !list.some((e) => freeSymbols(e).has(v)))) {
      // an unknown nothing is said about: infinitely many, if there are any at all
      if (solve(list, open.filter((v) => list.some((e) => freeSymbols(e).has(v))), whole).length) throw new Many();
      return [];
    }
    return single(list, open, whole) ?? product(list, open, whole) ?? direct(list, open, whole, false) ?? inShapes(list, open, whole)
      ?? undone(list, open, whole) ?? eliminate(list, open, whole) ?? direct(list, open, whole, true) ?? fail();
  }
  const fail = () => { throw new CasError('no exact method for this system'); };

  /** An equation in one unknown: solved, and each answer put in the others. */
  function single(list, open, whole) {
    const at = list.map((e, i) => ({ i, names: inNode(e), done: e.args[0].type === 'sym' && named.has(e.args[0].token) && !inNode(e.args[1]).length }))
      .filter((x) => x.names.length === 1).sort((a, b) => b.done - a.done)[0];
    if (!at) return null;
    const v = at.names[0];
    const others = list.filter((_, i) => i !== at.i);
    const r = cas.solved(list[at.i], v);
    if (r.always || r.pieces) throw new Many();
    if (r.unsolved.length || r.periodic || !r.complete) fail();
    const inLine = (line) => whole(and(list.map((e, i) => (i === at.i ? line : e))));
    put(...lift(r.chain, inLine));
    if (!r.solutions.length) return [];
    if (!others.length) return r.solutions.map((n) => new Map([[v, n]]));
    const rest = open.filter((name) => name !== v);
    const branches = r.solutions.map((n) => ({ value: n, others: others.map((e) => filled(e, [[v, n]])) }));
    const branchLine = (b) => and([eq(sym(v), b.value), ...b.others]);
    emit('system.put-in', 'Put it in the others', ['substitute'], inLine(r.result), whole(join('|', branches.map(branchLine))), { v: sym(v) }, branches.length > 1 ? 'system.put-in.each' : 'system.put-in');
    const lines = branches.map(branchLine);
    const out = [];
    branches.forEach((b, k) => {
      const now = (line) => whole(join('|', lines.map((l, j) => (j === k ? line : l)).filter(Boolean)));
      const found = solve(b.others, rest, inside(whole, 1, (inner) => now(and([eq(sym(v), b.value), inner]))));
      if (!found.length) {
        const left = lines.filter((l, j) => j !== k && l);
        if (left.length) emit('system.no-case', 'A case with no solution', ['check'], here(now(lines[k])), whole(join('|', left)), { v: sym(v), value: b.value });
        lines[k] = null;
        return;
      }
      const full = found.map((s) => new Map([[v, b.value], ...s]));
      emit('system.collect', 'The solutions so far', ['tidy'], here(now(and([eq(sym(v), b.value), lineOf(found)]))), now(lineOf(full)));
      lines[k] = lineOf(full);
      out.push(...full);
      if (out.length > MAX_SOLUTIONS) fail();
    });
    return out;
  }

  /** x·(y - 2) = 0: each factor with the others. */
  function product(list, open, whole) {
    for (const [i, e] of list.entries()) {
      const x = expand(zeroOf(e));
      const f = x.k === 'add' ? factorForm(x) : { factors: factorsOf(splitCoef(x).rest ?? ZERO).map((g) => (g.k === 'mul' && g.fs.length === 1 && g.c.isOne ? { base: g.fs[0].b, exp: g.fs[0].e } : { base: g, exp: N(Q.ONE) })) };
      const cases = f.factors.filter((g) => unknownsOf(g.base).length);
      if (cases.some((g) => !isN(g.exp) || g.exp.q.sign <= 0) || cases.length < 2 && !(cases.length === 1 && !cases[0].exp.q.isOne)) continue;
      const branches = cases.map((g) => list.map((o, j) => (j === i ? eq(display(g.base), display(ZERO)) : o)));
      const lines = branches.map(and);
      emit('system.product', 'A product is zero when a factor is', ['split'], whole(and(list)), whole(join('|', lines)), { row: nth(i, whole) });
      const out = [];
      branches.forEach((b, k) => {
        const now = (line) => whole(join('|', lines.map((l, j) => (j === k ? line : l)).filter(Boolean)));
        const found = solve(b, open, inside(whole, 0, now));
        if (!found.length) {
          const left = lines.filter((l, j) => j !== k && l);
          if (left.length) emit('system.no-case', 'A case with no solution', ['check'], here(now(lines[k])), whole(join('|', left)), {}, 'system.no-case.factor');
        }
        lines[k] = found.length ? lineOf(found) : null;
        out.push(...found);
        if (out.length > MAX_SOLUTIONS) fail();
      });
      return out;
    }
    return null;
  }

  /** An unknown to the first power, solved for and put in the others. `dividing`: by another unknown, y = 6/x, too. */
  function direct(list, open, whole, dividing) {
    let best = null;
    for (const [i, e] of list.entries()) {
      const E = zeroOf(e);
      for (const v of inNode(e)) {
        const cs = coefficients(E, v);
        if (!cs || Math.max(...cs.keys()) !== 1) continue;
        const [a, b] = [cs.get(1), cs.get(0) ?? ZERO];
        const inA = unknownsOf(a);
        if (inA.length) {
          // a = 0 and b = 0 together would be lost: not when b is a number, nor when they share no zero (one letter, no factor)
          if (!dividing || !(isN(b) || (new Set([...inA, ...unknownsOf(b)]).size === 1 && [a, b].every((x) => coefficients(x, inA[0])) && factorForm(expand(E)).factors.length === 1))) continue;
        }
        const value = normal(display(div(neg(b), a)));
        const cost = (inA.length ? 100 : 0) + (isN(a) ? (a.q.abs().isOne ? 0 : 5) : 10) + value.s.split(' ').length + (e.args[0].s === v && !inNode(e.args[1]).includes(v) ? -20 : 0);
        if (!best || cost < best.cost) best = { i, v, value, cost };
      }
    }
    if (!best) return null;
    const { i, v, value } = best;
    const definition = eq(sym(v), value);
    const solvedFor = list.map((e, j) => (j === i ? definition : e));
    emit('system.solve-for', 'Solve for one unknown', ['move'], whole(and(list)), whole(and(solvedFor)), { v: sym(v), row: nth(i, whole) });
    const others = list.filter((_, j) => j !== i).map((e) => filled(e, [[v, value]]));
    const line = inside(whole, 1, (inner) => whole(and([definition, inner])));
    if (!others.length) throw new Many();   // one equation, more unknowns than it can settle
    emit('system.substitute', 'Substitute', ['substitute'], whole(and(solvedFor)), line(and(others)), { v: sym(v), value });
    const found = solve(others, open.filter((name) => name !== v), line);
    if (!found.length) return [];
    const full = found.map((s) => { const m = new Map(s); m.set(v, tidy([...s].reduce((n, [name, x]) => substitute(n, name, x), value))); return m; });
    emit('system.back', 'Put it back', ['substitute'], here(line(lineOf(found))), whole(lineOf(full)), { v: sym(v), value });
    return full;
  }

  /** x² + y² = 10, x² - y² = 8: linear in x² and y², one shape for each unknown. */
  function inShapes(list, open, whole) {
    const shapes = new Map();   // unknown → its shape
    for (const e of list) for (const t of termsOf(expand(zeroOf(e)))) {
      const names = unknownsOf(t);
      if (!names.length) continue;
      const { rest } = splitCoef(t);
      if (names.length > 1 || (shapes.has(names[0]) && keyOf(shapes.get(names[0])) !== keyOf(rest)) || freeSymbols(display(rest)).size > 1) return null;
      shapes.set(names[0], rest);
    }
    if (shapes.size !== open.length || list.length < open.length || ![...shapes].some(([v, x]) => display(x).s !== v)) return null;
    const s = solveLinearSystem(cas, list.map((e) => eq(display(add(termsOf(expand(zeroOf(e))).map((t) => { const [v] = unknownsOf(t); return v ? mul([N(splitCoef(t).coef), canon(sym(v))]) : t; }))), display(ZERO))), open, (v) => shapes.get(v), whole.before);
    const shown = open.map((v) => display(shapes.get(v)));
    if (s.steps.length) {
      const first = s.steps[0].from;
      if (whole(and(list)).s !== first) put(cas.step('system.shapes', 'Linear in these', ['tidy'], whole(and(list)), whole(cas.node(first.split(' '))), { shapes: sym(shown.map((n) => cas.format(n)).join(open.length > 2 ? ', ' : ' and ')) }));
      put(...lift(s.steps, whole));
    }
    if (s.status === 'many') throw new Many();
    if (s.status === 'none') return [];
    return solve(open.map((v) => eq(display(shapes.get(v)), s.solution.get(v))), open, whole);
  }

  /** 2^(x + y) = 8: solved for x as if y were a number, when every step on the way holds whatever y is. */
  function undone(list, open, whole) {
    for (const [i, e] of list.entries()) for (const v of inNode(e)) {
      if (coefficients(zeroOf(e), v)) continue;
      let r;
      try { r = cas.solved(e, v); } catch { continue; }
      if (r.always || r.pieces || r.unsolved.length || r.periodic || !r.complete || r.solutions.length !== 1 || !r.chain.length || !r.chain.every(losesNone)) continue;
      put(...lift(r.chain, (line) => whole(and(list.map((o, j) => (j === i ? line : o))))));
      return solve(list.map((o, j) => (j === i ? eq(sym(v), r.solutions[0]) : o)), open, whole);
    }
    return null;
  }

  /** A term two equations share, taken away: what is left of one is simpler. */
  function eliminate(list, open, whole) {
    const sums = list.map((e) => expand(zeroOf(e)));
    const hard = (x) => termsOf(x).filter((t) => unknownsOf(t).length && !(unknownsOf(t).length === 1 && display(splitCoef(t).rest).type === 'sym')).length;
    let best = null;
    for (const [i, a] of sums.entries()) for (const [j, b] of sums.entries()) {
      if (i === j) continue;
      for (const t of termsOf(a)) {
        const { coef, rest } = splitCoef(t);
        if (!rest || !unknownsOf(rest).length) continue;
        const other = termsOf(b).find((u) => { const s = splitCoef(u); return s.rest && keyOf(s.rest) === keyOf(rest); });
        if (!other) continue;
        const k = coef.div(splitCoef(other).coef);
        const left = expand(add([a, mul([N(k.neg()), b])]));
        const cost = hard(left) * 10 + termsOf(left).length;
        if (hard(left) < hard(a) && (!best || cost < best.cost)) best = { i, j, k, left, rest, cost };
      }
    }
    if (!best) return null;
    const { i, j, k, left, rest } = best;
    const constant = add(termsOf(left).filter((t) => !unknownsOf(t).length));
    const next = list.map((e, n) => (n === i ? eq(display(add(termsOf(left).filter((t) => unknownsOf(t).length))), display(neg(constant))) : e));
    const times = k.abs();
    emit(`system.${k.sign < 0 ? 'add' : 'subtract'}${times.isOne ? '' : '-multiple'}`, 'Eliminate', ['eliminate'], whole(and(list)), whole(and(next)), { v: display(rest), row: nth(i, whole), from: nth(j, whole), k: display(N(times)) });
    return solve(next, open, whole);
  }

  const start = equations.map((e) => (isOp(e) && e.op === '=' ? e : eq(e, display(ZERO))));
  const worked = start.map((e) => eq(normal(e.args[0]), normal(e.args[1])));
  emit('normal', 'Work out each side', ['tidy', 'arithmetic'], and(start), and(worked));
  const found = solve(worked, vars, inside({ before: 0 }, 0, (line) => line));
  // each held to the equations as given
  const unique = [...new Map(found.map((s) => [vars.map((v) => s.get(v)?.s).join(' , '), s])).values()];
  const solutions = unique.map((s) => new Map(vars.map((v) => [v, s.get(v)]))).filter((s) => {
    for (const e of start) {
      const difference = [...s].reduce((n, [v, x]) => substitute(n, v, x), op('-', e.args));
      if (freeSymbols(difference).size) { if (tidy(difference).s !== '0') fail(); continue; }
      try { if (approximate(difference, { digits: 1 }).text !== '0') return false; } catch { return false; }
    }
    return true;
  });
  const at = (n) => { try { return approximate(n, { digits: 12 }).number ?? NaN; } catch { return NaN; } };
  solutions.sort((s, t) => vars.map((v) => at(s.get(v)) - at(t.get(v))).find((d) => Math.abs(d) > 1e-9) ?? 0);
  return { solutions, steps, line: solutions.length ? flat(lineOf(solutions)) : null };
}
