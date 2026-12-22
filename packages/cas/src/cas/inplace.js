// Steps that read in order: a line changes only where a step changes it.
//
//   rewriteInPlace(start, view, { fold, format })  differentiation in place — each rule rewrites its own part of the
//                                                  line and nothing else moves; rules are taken in reading order
//   alignLines(steps, start)                       any steps' lines put in the order of the line before, so terms and
//                                                  factors that a step did not touch stay where they were
//
// The CAS works in its normal form, which sorts terms and factors; worked from it, every line of a solution comes out
// sorted anew and terms jump about from line to line. Differentiation does not need the normal form to find its rules,
// so it is done in place (as written: d/dx of √(x²+1)·ln x starts with √(x²+1)). Everything else is still worked in
// the normal form; alignLines then shows each line in the order of the one before. A step that combines terms (like
// terms collected, a fraction canceled) puts what it made where the first of them was.

import { matchAll } from '../match.js';
import { applyMatch, foldNumeric } from '../apply.js';
import { parse, op, isOp, at, replaceAt, leaf } from '../expr.js';
import { canon, keyOf, normal } from './form.js';
import { isOperator, getOperator } from '../ops.js';
import { explain } from './rules.js';

const within = (path, root) => path.length >= root.length && root.every((k, i) => path[i] === k);
const first = (iterable, test) => { for (const x of iterable) if (test(x)) return x; return null; };

/**
 * What a teacher does without saying so, done in the step that caused it: inside the part a rule just wrote,
 * d/dx x is 1 and the "· 1" that leaves is dropped (sin x goes straight to cos x), and x¹ is x.
 * @returns {{ expr, variable }} variable: the x of a folded dx/dx, or null
 */
function foldTrivial(expr, path, { diff }) {
  let variable = null;
  for (;;) {
    const m = first(matchAll(expr, diff, { order: 'pre' }), (k) => k.rule.id === 'd-variable' && k.path.length > path.length && within(k.path, path));
    if (!m) break;
    variable = at(expr, m.path).args[1];
    expr = applyMatch(expr, m).expr;
  }
  // what that leaves, and what the rule wrote, tidied where it is (its part and the one around it): ·1, x¹, + 0
  const around = path.length ? path.slice(0, -1) : path;
  const tidied = tidyLocal(at(expr, around));
  if (tidied.s !== at(expr, around).s) expr = around.length ? replaceAt(expr, around, tidied) : tidied;
  return { expr, variable };
}

/** A function MathZetta read as a call (x 1 \\:sinc) as the operator a rule file declares, as the normal form does. */
export function declared(n) {
  if (!isOp(n)) return n;
  const args = n.args.map(declared);
  const name = n.op.startsWith('\\:') ? n.op.slice(2) : null;
  if (name && isOperator(name) && getOperator(name).arity === args.length) return op(name, args);
  return args.every((x, i) => x === n.args[i]) ? n : op(n.op, args);
}

const isOne = (n) => n.type !== 'op' && n.s === '1';
const isZero = (n) => n.type !== 'op' && n.s === '0';
/** The trivial leftovers of a rewrite, removed in place: a·1 and 1·a are a, a¹ is a, a + 0 and 0 + a are a, a − 0 is a. */
function tidyLocal(n) {
  if (!isOp(n)) return n;
  const args = n.args.map(tidyLocal);
  const [a, b] = args;
  if (n.op === '*' && args.length === 2) { if (isOne(b)) return a; if (isOne(a)) return b; }
  if (n.op === '^' && args.length === 2 && isOne(b)) return a;
  if (n.op === '+' && args.length === 2) { if (isZero(b)) return a; if (isZero(a)) return b; }
  if (n.op === '-' && args.length === 2 && isZero(b)) return a;
  return args.every((x, i) => x === n.args[i]) ? n : op(n.op, args);
}

/**
 * Rewrite with `view`'s rules in place until none applies: the first match in reading order (outermost first, left
 * to right), its part of the line replaced and nothing else touched. `fold` ({ diff, simp } views): the trivial
 * leftovers of each step folded into it (left out at the full level, where d/dx x = 1 is a step of its own).
 * @returns {{ node, steps }} steps as the CAS's rewrite gives them
 */
export function rewriteInPlace(start, view, { fold = null, format, maxSteps = 200, order = 'pre' } = {}) {
  let current = start;
  const seen = new Set([current.s]);
  const steps = [];
  for (let i = 0; i < maxSteps; i++) {
    let moved = null;
    for (const m of matchAll(current, view, { order })) {
      const a = applyMatch(current, m);
      let expr = a.expr, variable = null;
      if (fold) ({ expr, variable } = foldTrivial(expr, m.path, fold));
      if (expr.s === current.s || seen.has(expr.s)) continue;
      moved = { m, a, expr, variable };
      break;
    }
    if (!moved) break;
    const { m, a, expr, variable } = moved;
    // what the rule wrote (its place, or the one around it when tidying folded it away: x·1 is x)
    let place = m.path;
    for (;;) { try { at(expr, place); break; } catch { place = place.slice(0, -1); } }
    const after = at(expr, place);
    let explanation = explain(m.rule, m.bound, normal(after), format);
    // the step went straight past a dx/dx: say so once, as the CAS's folded steps do
    if (variable && explanation && !explanation.endsWith('is 1.')) {
      explanation = explanation.endsWith(`the derivative of ${format(variable)}.`)
        ? `${explanation.slice(0, -1)}, which is 1.` : `${explanation} The derivative of ${format(variable)} is 1.`;
    }
    steps.push({
      id: m.rule.id, name: m.rule.name, tags: m.rule.tags,
      from: current.s, to: expr.s, path: place, before: a.before.s, after: after.s, explanation,
    });
    current = expr;
    seen.add(current.s);
  }
  return { node: current, steps };
}

// ---- lines in the order of the line before ----------------------------------------------------------------------

/** Operators that split over a sum, term by term (∫ (u + v) = ∫ u + ∫ v): their pieces keep the inside's order. */
const SPLITS = new Set(['int', 'der', 'lim']);
const isSum = (n) => isOp(n) && (n.op === '+' || n.op === '-');
const isProduct = (n) => isOp(n) && n.op === '*';

/** A sum as its signed terms: a − b + c → [+a, −b, +c]. */
function termsOfLine(n, sign = 1, out = []) {
  if (isOp(n) && n.op === '+') { termsOfLine(n.args[0], sign, out); termsOfLine(n.args[1], sign, out); return out; }
  if (isOp(n) && n.op === '-' && n.args.length === 2) { termsOfLine(n.args[0], sign, out); termsOfLine(n.args[1], -sign, out); return out; }
  if (isOp(n) && n.op === 'neg') { termsOfLine(n.args[0], -sign, out); return out; }
  out.push({ sign, node: n });
  return out;
}
const factorsOfLine = (n, out = []) => {
  if (isProduct(n)) { factorsOfLine(n.args[0], out); factorsOfLine(n.args[1], out); return out; }
  out.push(n);
  return out;
};
/** -1/y → 1/y, -2x → 2x: what is taken away where a term with a number below 0 in front comes after another; else null. */
function without(n) {
  if (n.type === 'num') return n.token.startsWith('-') ? leaf(n.token.slice(1)) : null;
  if (!isOp(n) || (n.op !== '*' && n.op !== '/')) return null;
  const lead = without(n.args[0]);
  if (!lead) return null;
  return n.op === '*' && lead.s === '1' ? n.args[1] : op(n.op, [lead, n.args[1]]);
}
const sumOf = (terms) => terms.reduce((acc, t) => {
  if (acc === null) return t.sign < 0 ? op('neg', [t.node]) : t.node;
  const less = t.sign > 0 && without(t.node);
  return less ? op('-', [acc, less]) : op(t.sign < 0 ? '-' : '+', [acc, t.node]);
}, null);
const productOf = (factors) => factors.reduce((acc, f) => (acc === null ? f : op('*', [acc, f])), null);

/** The same expression up to the order of terms and factors. */
const key = (n) => { try { return keyOf(canon(n)); } catch { return n.s; } };
const termKey = (t) => key(t.sign < 0 ? op('neg', [t.node]) : t.node);

/** `items` in the order of `ref`: those it shares in ref's order, the new ones where the first one it lost was. */
function inOrder(items, ref, keyOf_, refKey = keyOf_) {
  const left = items.map((x, i) => ({ x, i, k: keyOf_(x) }));
  const placed = [];     // [{ x, from: ref item it matches, or null }]
  let fresh = null;      // where the new ones go: the slot of the first ref item that is gone
  for (const r of ref) {
    const j = left.findIndex((l) => l.k === refKey(r));
    if (j >= 0) { placed.push({ x: left[j].x, from: r }); left.splice(j, 1); }
    else if (fresh === null) { fresh = placed.length; placed.push(null); }
  }
  const news = left.map((l) => ({ x: l.x, from: null }));
  if (fresh === null) return [...placed, ...news];
  return [...placed.slice(0, fresh), ...news, ...placed.slice(fresh + 1)];
}

/**
 * `node` in the order of `ref` (the line before), as far as they share terms and factors. `tidy`: a step that
 * tidies (works out and collects, cancels …) keeps the terms where they were but writes each one its usual way —
 * the number first (cos(3x)·3 is 3cos(3x)): the one place a line is put in order.
 */
export function alignTo(node, ref, { tidy = false } = {}) {
  if (!ref || node.s === ref.s) return ref && node.s === ref.s ? ref : node;
  if (isSum(node) && isSum(ref)) {
    const placed = inOrder(termsOfLine(node), termsOfLine(ref), termKey);
    const gone = termsOfLine(ref).filter((r) => !placed.some((p) => p.from === r));
    return sumOf(placed.map(({ x, from }) => ({ sign: x.sign, node: alignTo(x.node, (from ?? (gone.length === 1 ? gone[0] : null))?.node, { tidy }) })));
  }
  // a sum that a rule made from what one operator held (∫ (u + v) dx → ∫ u dx + ∫ v dx): in the order of the inside
  if (isSum(node) && isOp(ref) && SPLITS.has(ref.op) && isSum(ref.args[0])) {
    const unwrap = (t) => (isOp(t.node) && t.node.op === ref.op ? termKey({ sign: t.sign, node: t.node.args[0] }) : termKey(t));
    const placed = inOrder(termsOfLine(node), termsOfLine(ref.args[0]), unwrap, termKey);
    return sumOf(placed.map(({ x }) => x));
  }
  if (isProduct(node) && isProduct(ref)) {
    if (tidy) return node;
    const placed = inOrder(factorsOfLine(node), factorsOfLine(ref), key);
    return productOf(placed.map(({ x, from }) => alignTo(x, from)));
  }
  if (isOp(node) && isOp(ref) && node.op === ref.op && node.args.length === ref.args.length) {
    const args = node.args.map((a, i) => alignTo(a, ref.args[i], { tidy }));
    return args.every((a, i) => a === node.args[i]) ? node : op(node.op, args);
  }
  return node;
}

const isNumber = (n) => n.type === 'num';
/**
 * The numbers of a line worked out where they stand, and nothing else: 3·(4x³) is 12x³, 2x + 4 − 1 is 2x + 3, a
 * product with 1 or a sum with 0 loses it, x¹ is x. The numbers of a product or a sum are made one, where the first of them
 * was; like terms are left for the step after (2x + 3x stays).
 */
export function workNumbers(n) {
  if (!isOp(n)) return n;
  const args = n.args.map(workNumbers);
  const out = foldNumeric(args.every((x, i) => x === n.args[i]) ? n : op(n.op, args));
  if (out.op === '^' && out.args.length === 2 && isOne(out.args[1])) return out.args[0];   // x¹ is x
  if (isProduct(out)) {
    const factors = factorsOfLine(out);
    const at = factors.findIndex(isNumber);
    const numbers = factors.filter(isNumber);
    if (numbers.length < 2 && !numbers.some(isOne) && !numbers.some(isZero)) return out;
    const product = numbers.reduce((a, b) => foldNumeric(op('*', [a, b])));
    if (!isNumber(product)) return out;
    if (isZero(product)) return product;
    const rest = factors.filter((f) => !isNumber(f));
    if (!rest.length) return product;
    return productOf(isOne(product) ? rest : [...factors.slice(0, at).filter((f) => !isNumber(f)), product, ...factors.slice(at).filter((f) => !isNumber(f))]);
  }
  if (isSum(out)) {
    const terms = termsOfLine(out);
    const numeric = (t) => isNumber(t.node);
    const at = terms.findIndex(numeric);
    const numbers = terms.filter(numeric);
    if (numbers.length < 2 && !numbers.some((t) => isZero(t.node))) return out;
    const total = numbers.map((t) => (t.sign < 0 ? foldNumeric(op('neg', [t.node])) : t.node)).reduce((a, b) => foldNumeric(op('+', [a, b])));
    if (!isNumber(total)) return out;
    const before = terms.slice(0, at).filter((t) => !numeric(t)), after = terms.slice(at).filter((t) => !numeric(t));
    if (isZero(total)) return before.length + after.length ? sumOf([...before, ...after]) : total;
    const minus = total.token.startsWith('-');
    return sumOf([...before, { sign: minus ? -1 : 1, node: minus ? foldNumeric(op('neg', [total])) : total }, ...after]);
  }
  return out;
}

/** The steps that tidy a line: where its terms may be written their usual way. */
const TIDY = new Set(['normal', 'normal.collect', 'normal.expand-collect', 'simplify.cancel', 'simplify.expand', 'cancel', 'expand', 'together']);
const tidies = (step) => TIDY.has(step.id) || (step.tags ?? []).includes('tidy');

/** Where `part` (a postfix string) is in `line`, up to the order of terms and factors; null when it is not there. */
function find(line, part) {
  const k = key(parse(part));
  const visit = (n, path) => {
    if (n.s === part || key(n) === k) return path;
    if (!isOp(n)) return null;
    for (let i = 0; i < n.args.length; i++) {
      const p = visit(n.args[i], path.concat(i));
      if (p) return p;
    }
    return null;
  };
  return visit(line, []);
}

/**
 * Each step's lines in the order of the line before it (the first, of `start`: the problem as it was given), and its
 * path found again in the line it now starts from.
 */
export function alignLines(steps, start) {
  if (!steps.length) return steps;
  let line = start ?? parse(steps[0].from);
  return steps.map((step) => {
    let from = line ?? parse(step.from), to;
    try {
      if (key(parse(step.from)) !== key(line)) from = parse(step.from);   // a step that starts afresh (a new branch)
      to = step.to === step.from ? from : alignTo(parse(step.to), from, { tidy: tidies(step) });
    } catch (e) {
      // a line that does not read back is left as the CAS wrote it; a mistake in this code is not hidden
      if (e instanceof ReferenceError || e instanceof TypeError) throw e;
      line = null;
      return step;
    }
    // a step that changes nothing to see once its line keeps the order of the one before (terms only reordered)
    if (to.s === from.s && step.to !== step.from && tidies(step)) return null;
    line = to;
    // the part the step rewrote, found again (a step on a whole line, or a branch of one, keeps its path)
    let path = step.path;
    if (step.before && step.before !== step.from) path = find(from, step.before) ?? null;
    return { ...step, from: from.s, to: to.s, path };
  }).filter(Boolean);
}
