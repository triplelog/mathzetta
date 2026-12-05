// @mathzetta/cas/cas — a small computer algebra system on @mathzetta/cas's rules.
//
//   import { createCAS } from '@mathzetta/cas';
//   const cas = createCAS();                       // the shipped rules (rules/calculus.yaml, rules/cas/*.yaml)
//   cas.simplify('x x + 2 *').text                  '4x'
//   cas.diff('x 3 ^', 'x').text                     '3x^2'
//   cas.solve('x 2 ^ 5 x * - 6 + 0 =', 'x').text    'x = 2 or x = 3'
//   cas.integrate('x x sin *', 'x').text            '-x·cos(x) + sin(x)'
//   cas.approximate('2 sqrt', { digits: 50 }).text  '1.4142135623730950488016887242096980785696718753769'
//
// Input is MathZetta's postfix (a string, its tokens, or a @mathzetta/cas node); pass
// `read: (text) => parse(text)` (MathZetta's parse) to give it ordinary math.
// Everything is exact (fractions of any size, √2, π stay as they are); ask for
// a decimal with approximate() or { approximate: digits } on any call.
//
// What it knows about functions is rules — YAML anyone can read, change or add
// to: createCAS({ rules: [myYaml] }) adds rules, and replaces the shipped rule
// with the same id. See rules/cas/simplify.yaml for the format.
//
// Each call returns its steps; { steps: 'brief' | false | { show, hide, explain } }
// picks which (see steps.js). The guide: docs/cas.md.

import { parse, fromPostfix, op, sym, isOp, walk, nodeCount, replaceAt, exactNum } from '../expr.js';
import { canon, display, normal, freeSymbols, add, neg, div, isN, keyOf, termsOf as termsOfForm, CasError, withComplex } from './form.js';
import { readRuleDocs, buildRuleSet, rewrite, codedStep } from './rules.js';
import { withDependent } from '../predicates.js';
import { rewriteInPlace, alignLines, declared, workNumbers } from './inplace.js';
import { stepOptions, selectSteps, asChain, DETAIL } from './steps.js';
import { expand as expandForm, factorForm, drawFactored, cancel as cancelForm, together as togetherForm } from './poly.js';
import { solveEquation, solveLinearSystem, solveInequality, substitute as substituteNode } from './solve.js';
import { findLimit, readLimit, pointOf, limitNode, NoLimit } from './limit.js';
import { trigShapes } from './trig.js';

const INEQUALITIES = new Set(['<', '>', '≤', '≥']);
const TRIG_NAMES = new Set(['sin', 'cos', 'tan', 'sec', 'csc', 'cot']);
const INVERSE_TRIG = new Set(['arcsin', 'arccos', 'arctan', 'arcsec', 'arccsc', 'arccot']);
import { antiderivative, definite } from './integrate.js';
import { approximate as approximateNode, approximateParts } from './approx.js';
import { toText } from './text.js';
import { DEFAULT_RULES, COMPLEX_RULES } from './default-rules.js';

/** How the CAS's own steps are worded. Override any of them with a `messages:` section in a rule file. */
export const MESSAGES = {
  normal: 'Work out the numbers and collect like terms.',
  'normal.numbers': 'Work out the numbers.',
  'normal.collect': 'Collect like terms.',
  'normal.expand-collect': 'Multiply out the brackets and collect like terms.',
  'solve.both-add': 'Add {t} to both sides.',
  'solve.both-subtract': 'Subtract {t} from both sides.',
  'solve.both-divide': 'Divide both sides by {t}.',
  'solve.both-multiply': 'Multiply both sides by {t}.',
  'solve.each-side': 'Work out each side.',
  'simplify.cancel': 'Cancel the factors the top and bottom share.',
  'simplify.expand': 'Multiplying out gives something shorter.',
  'simplify.factor': 'Factoring gives something shorter.',
  expand: 'Multiply out the brackets.',
  factor: 'Write it as a product of factors.',
  'factor.common': 'Take out the common factor {common}.',
  'factor.polynomial': 'Factor what is left: {roots}.',
  'together': 'Write it as one fraction over a common denominator.',
  cancel: 'Cancel the factors the top and bottom share: {canceled}.',
  'solve.move': 'Keep the terms with {v} on the left and move the others to the right.',
  'solve.collect': 'Collect the terms with {v} on the left, where {v} is multiplied by {a} in all, and move the others to the right.',
  'solve.expand': 'Multiply out the brackets.',
  'solve.divide': 'Divide both sides by {by}.',
  'solve.multiply': 'Multiply both sides by {by}.',
  'solve.one-side': 'Move everything to one side, so the equation reads … = 0.',
  'solve.factor': 'Factor the left side.',
  'solve.zero-product': 'A product is 0 exactly when one of its factors is 0.',
  'solve.split': 'There are two cases; solve each.',
  'solve.quadratic': 'The quadratic formula with a = {a}, b = {b}, c = {c}: {v} = (-b ± √(b² - 4ac)) / 2a, and b² - 4ac = {D}.',
  'solve.no-real': 'b² - 4ac = {D} is negative, so there are no real solutions.',
  'solve.quadratic-complex': 'The quadratic formula with a = {a}, b = {b}, c = {c}: {v} = (-b ± √(b² - 4ac)) / 2a. b² - 4ac = {D} is negative, so its square root is imaginary: √({D}) = {root}.',
  'solve.roots': '{v}^{n} = {r} has {n} solutions, spaced evenly round a circle: |{r}|^(1/{n})·(cos θ + i sin θ), with θ = (arg {r} + 2πk)/{n} for k = 0 … {last}.',
  'solve.clear-denominator': 'Multiply both sides by {den} (an answer that makes it 0 is not allowed).',
  'solve.substitute': 'Write {u} for {kernel}: this is a polynomial in {u}.',
  'solve.back': 'Put {kernel} back for {u}.',
  'solve.reject': '{value} is not a solution: {reason}.',
  'solve.always': 'This is true for every {v}.',
  'solve.never': 'This is never true, so there is no solution.',
  'solve.interval': 'In the interval from {lo} to {hi}, that is {count} answer(s): each one, and the same plus or minus a whole number of periods.',
  'solve.never-zero': '{f} is never 0, so the rest must be: divide both sides by it.',
  'solve.sin-cos': 'Divide both sides by cos({u}): sine over cosine is the tangent.',
  'solve.pythagorean': 'Write {from}² as 1 - {to}², so there is only {to}({u}).',
  'simplify.trig': 'Write it with sin and cos, use sin² + cos² = 1 and the double-angle formulas, and cancel.',
  // the same step (id simplify.trig), worded by which identity did the work
  'simplify.trig.sin-cos': 'Write tan, sec, csc and cot with sin and cos, and cancel.',
  'simplify.trig.pythagorean': 'Write it with sin and cos, and use sin² + cos² = 1.',
  'simplify.trig.expand-double': 'Write the double angles out (sin 2u = 2 sin u cos u, cos 2u = cos²u − sin²u), and cancel.',
  'simplify.trig.double-angle': 'Read the double-angle formulas backward: 2 sin u cos u = sin 2u, cos²u − sin²u = cos 2u.',
  'limit.substitute': '{f} is continuous at {v} = {a}: put {a} in.',
  'limit.cancel': '{f} is 0/0 at {v} = {a}: cancel the common factor first.',
  'limit.lhopital': "{f} is {form} as {v} → {a}: by L'Hôpital's rule, take the limit of the top's derivative over the bottom's.",
  'limit.leading': 'As {v} → {a}, the highest powers decide: {f} behaves like {lead}.',
  'limit.zero-times-infinity': '{f} is 0·∞: write it as a quotient.',
  'limit.combine': '{f} is ∞ − ∞: write it as one fraction.',
  'limit.squeeze': '{bounded} stays between two bounds, and what it is multiplied by goes to 0: so does the product (the squeeze theorem).',
  'limit.divide-power': 'Divide the top and the bottom by {power}.',
  'limit.conjugate': '{f} is ∞ − ∞ with a root: multiply top and bottom by the conjugate.',
  'limit.exp-log': '{f} is {form}: write it as e to the power (exponent · ln base), and find the limit of the exponent.',
  'limit.abs': '{inside} is {sign} {where}, so {abs} is {to}.',
  'limit.one-sided': 'From the left {f} goes to {left}, from the right to {right}: the limit does not exist.',
  'solve.sign-chart': 'Where each side minus the other is 0, or has no value: {points}. It keeps one sign between them, so test one {v} in each interval, and each point.',
  'solve.unsolved': 'There is no exact method here for solving for {v}; try { approximate: true }.',
  'solve.numeric': 'Found {count} solution(s) numerically.',
  'system.swap': 'Swap the {row} and {other} equations, so that the {row} one has {v} in it.',
  'system.scale': 'Divide the {row} equation by {by}, so that {v} stands alone in front.',
  'system.subtract': 'Subtract the {from} equation from the {row} one: {v} goes from it.',
  'system.subtract-multiple': 'Subtract {k} times the {from} equation from the {row} one: {v} goes from it.',
  'system.add': 'Add the {from} equation to the {row} one: {v} goes from it.',
  'system.add-multiple': 'Add {k} times the {from} equation to the {row} one: {v} goes from it.',
  'integrate.cancel': 'Write the integrand as one fraction and cancel what the top and bottom share.',
  'integrate.expand': 'Multiply out, then integrate term by term.',
  'integrate.substitute': 'Let {u} = {inside}, so d{u} = {du}.',
  'integrate.back': 'Put {inside} back for {u}.',
  'integrate.term-by-term': 'Integrate term by term: add 1 to each power of {u} and divide by the new power.',
  'integrate.parts': 'By parts with u = {u} and dv = {dv} d{v}: ∫ u dv = u·v - ∫ v du, where v = {V} and du = {du} d{v}.',
  'integrate.constant': 'The number {c} comes out of the integral.',
  'integrate.divide': 'The top has at least the degree of the bottom: divide first.',
  'integrate.partial-fractions': 'Split the fraction into simple fractions, one for each factor below.',
  'integrate.evaluate': 'Evaluate {F} at {b} and at {a}, and subtract.',
  'integrate.improper': 'An improper integral: at an infinite end, the limit of {F} as {v} goes there; then subtract.',
  'integrate.u-substitution': 'Let {u} = {inside}, so d{u} = {du} d{v}: the integral is in {u} alone.',
  'integrate.complete-square': 'Partial fractions, and complete the square in {Q}: the top that is a multiple of its derivative gives a log, the rest an arctangent.',
  'integrate.parts-twice': 'By parts twice: the integral of {e}·{t} comes back, so solve for it.',
  'integrate.product-to-sum': 'Write the product of sines and cosines as a sum.',
  'integrate.odd-power': 'Keep one {f} and write the rest with {other} (sin² + cos² = 1): then {other} is the substitution.',
  'integrate.reduction': 'The reduction formula for {f} to the power {n}.',
  'integrate.trig-substitution': 'Let {x} = {a}·sin θ: the root becomes {a}·cos θ.',
  substitute: 'Put in the values.',
  'implicit.both-sides': 'Differentiate both sides with respect to {v}, with {dependent} as {functions} of {v}: by the chain rule, {example}.',
  'implicit.solve': 'Solve for {d}: its terms on one side, the rest on the other, then divide by what multiplies it.',
};

/** The calls that run in the CAS's number mode (complex or real). */
const CALLS = ['normal', 'rewrite', 'simplify', 'expand', 'factor', 'cancel', 'diff', 'implicit', 'differentiate', 'integrate', 'solve', 'solveSystem', 'substitute', 'approximate', 'equivalent', 'limit'];

class CAS {
  constructor(set, messages, format, read, complex) {
    this.set = set;
    this.messages = messages;
    this.format = format;
    this.read = read;
    this.complex = complex;
    for (const name of CALLS) {
      const call = CAS.prototype[name];
      this[name] = (...args) => withComplex(complex, () => call.apply(this, args));
    }
  }

  /** A string (postfix, or what `read` reads), tokens or a node → a node. */
  node(input) {
    return this.atPoints(this.read_(input));
  }

  read_(input) {
    if (input && typeof input === 'object' && !Array.isArray(input) && input.type) return input;
    if (Array.isArray(input)) return fromPostfix(input);
    if (typeof input !== 'string') throw new CasError('expected an expression');
    if (this.read) {
      const r = this.read(input);
      return Array.isArray(r) ? fromPostfix(r) : typeof r === 'string' ? parse(r) : r;
    }
    return parse(input);
  }

  /**
   * A derivative at a point, der(f, x = a) (MathZetta's `f x a = der`), worked out as it is read: d/dx f,
   * then a put in for x. Every method then meets an ordinary expression (the derivative rules' variable is
   * a name, never a point).
   */
  atPoints(node) {
    if (!node || !isOp(node) || !node.s.includes('= der')) return node;
    const args = node.args.map((a) => this.atPoints(a));
    const [f, point] = args;
    if (node.op === 'der' && isOp(point) && point.op === '=' && point.args[0].type === 'sym') {
      const x = point.args[0].token;
      return this.substitute(this.diff(f, x).result, { [x]: point.args[1].s }).result;
    }
    return op(node.op, args);
  }

  /** A step of the CAS's own (not a rule's), worded by MESSAGES. `wording`: another message's key, when one step has several wordings (simplify.trig.pythagorean). */
  step(id, name, tags, from, to, values = {}, wording = id) {
    return codedStep(id, name, tags, from, to, this.messages[wording] ?? this.messages[id] ?? '', values, this.format);
  }

  /**
   * The steps a call returns, at its detail level (options.steps), each line in the order of the one before: a line
   * changes only where its step changes it (`start`: the problem as it was given, the first line).
   */
  select(raw, option, start = null) {
    const options = stepOptions(option);
    if (options?.detail === 'full') options.split = (step) => this.splitTidy(step);
    return alignLines(selectSteps(raw, options), start);
  }

  /**
   * A line worked out and collected in one step, as two: the numbers first, where they stand (2·3x + 4 - 1 + 4x →
   * 6x + 3 + 4x: `workNumbers`), then the like terms. One step when only one of them changes anything.
   */
  splitTidy(step) {
    if (['solve.move', 'solve.divide', 'solve.multiply'].includes(step.id)) return this.splitBothSides(step);
    if (step.id !== 'normal') return [step];
    let from, mid;
    try { from = parse(step.from); mid = workNumbers(from); } catch { return [step]; }
    // (nothing but numbers: there are no like terms to collect, so it is one step)
    if (mid.s === from.s || mid.s === step.to || !freeSymbols(mid).size) return [step];
    // a whole power below zero is worked out as a decimal (2⁻¹ is 0.5): the line stays in fractions, as one step
    if (/\d\.\d/.test(mid.s) && !/\d\.\d/.test(step.from)) return [step];
    return [
      this.step('normal.numbers', 'Work out the numbers', ['arithmetic'], from, mid),
      // brackets multiplied out on the way say so
      { ...this.step('normal.collect', 'Collect like terms', ['tidy'], mid, parse(step.to), {},
        walk(mid, 'pre').some(({ node: n }) => isOp(n) && n.op === '*' && n.args.some((a) => isOp(a) && (a.op === '+' || a.op === '-'))) ? 'normal.expand-collect' : 'normal.collect'), path: step.path },
    ];
  }

  /**
   * An equation step that moves terms or divides, as two: the same done to both sides, written out (2x + 3 - 3 =
   * 7 - 3), then each side worked out (2x = 4). Left as it is when it was not one thing done to both sides.
   */
  splitBothSides(step) {
    // anything this can't write out (a side that is 0 divided by 0 …) stays the one step it was
    try { return this.bothSides(step); } catch { return [step]; }
  }

  bothSides(step) {
    let whole, wholeTo;
    try { whole = parse(step.from); wholeTo = parse(step.to); } catch { return [step]; }
    // a step on one branch of "… or …" works on the equation at its path
    const path = step.path ?? [];
    const partAt = (n, p) => p.reduce((m, k) => m?.args?.[k], n);
    const from = partAt(whole, path), to = partAt(wholeTo, path);
    if (!from || !to || from.op !== '=' || to.op !== '=') return [step];
    const put = (eq) => (path.length ? replaceAt(whole, path, eq) : eq);
    const [L, R] = from.args, [L2, R2] = to.args;
    const out = [];
    let line = whole;   // the whole line so far
    const add2 = (id, middle, next, t) => {
      const m = put(middle);
      out.push({ ...this.step(id, 'The same on both sides', ['move'], line, m, { t }), path });
      line = put(next);
      out.push({ ...this.step('solve.each-side', 'Work out each side', ['arithmetic'], m, line), path });
    };
    if (step.id === 'solve.move') {
      const moved = canon(op('-', [L, L2]));
      if (keyOf(moved) !== keyOf(canon(op('-', [R, R2]))) || (isN(moved) && moved.q.isZero)) return [step];
      // one term at a time: the unknown's terms first (they come over to the left), then the numbers
      const terms = termsOfForm(moved).sort((a, b) => Number(freeSymbols(b).size > 0) - Number(freeSymbols(a).size > 0));
      let l = L, r = R;
      terms.forEach((term, k) => {
        const minus = isN(term) ? term.q.sign > 0 : !display(term).s.endsWith(' neg');
        const t = display(minus ? term : neg(term));
        const middle = op('=', [op(minus ? '-' : '+', [l, t]), op(minus ? '-' : '+', [r, t])]);
        const last = k === terms.length - 1;
        const next = last ? to : op('=', [normal(middle.args[0]), normal(middle.args[1])]);
        add2(minus ? 'solve.both-subtract' : 'solve.both-add', middle, next, t);
        [l, r] = next.args;
      });
    } else {
      const by = canon(op('/', [L, L2]));
      // the right sides agree with that: 0 and 0 (2/(3∛x) = 0 → 1/∛x = 0), or in the same ratio
      const zero = (n) => { const c = canon(n); return isN(c) && c.q.isZero; };
      const agree = zero(R) && zero(R2) ? true : !zero(R2) && keyOf(by) === keyOf(canon(op('/', [R, R2])));
      if (!agree || freeSymbols(by).size || (isN(by) && by.q.isZero)) return [step];
      // dividing by a fraction 1/k is multiplying by k
      const times = isN(by) && !by.q.isInteger && (by.q.n === 1n || by.q.n === -1n);
      const t = display(times ? div(canon(sym('1')), by) : by);
      add2(times ? 'solve.both-multiply' : 'solve.both-divide', op('=', [op(times ? '*' : '/', [L, t]), op(times ? '*' : '/', [R, t])]), to, t);
    }
    // the last line is the step's own
    if (!out.length || out.at(-1).to !== step.to) return [step];
    return out;
  }

  result(node, raw, options, extra = {}, start = null) {
    let out = node;
    if (options.approximate && out) {
      const digits = typeof options.approximate === 'number' ? options.approximate : 15;
      out = approximateParts(out, { digits });
    }
    return { result: out, text: out ? this.format(out) : '', steps: this.select(raw, options.steps, start), ...extra };
  }

  /** The variable: the one given, or the only unknown, or x. */
  variable(node, v) {
    if (v && !/^\\?[A-Za-z\u0370-\u03FF][A-Za-z0-9_\u0370-\u03FF′]*$/.test(v)) {
      throw new CasError(`"${v}" is not a variable name; for a derivative at a point write der(f, x = a)`);
    }
    if (v) return v;
    const free = [...freeSymbols(node)];
    return free.length === 1 ? free[0] : free.includes('x') ? 'x' : free[0] ?? 'x';
  }

  tidyStep(from, to) {
    return from.s === to.s ? [] : [this.step('normal', 'Work out and collect', ['tidy', 'arithmetic'], from, to)];
  }

  /** The normal form (numbers worked out, like terms collected), no rules. */
  normal(input) {
    return normal(this.node(input));
  }

  /** Rewrite with the rules of one mode ('simplify', 'differentiate', 'expand-log', or your own). */
  rewrite(input, mode, options = {}) {
    const start = this.node(input);
    const view = this.set.view(mode);
    if (!view.size) throw new CasError(`no rules in mode "${mode}" (modes: ${this.set.modes().join(', ')})`);
    const r = rewrite(start, view, { format: this.format, order: options.order, variable: options.variable });
    return this.result(r.node, [...this.tidyStep(start, normal(start)), ...r.steps], options, {}, start);
  }

  simplify(input, options = {}) {
    const start = this.node(input);
    const raw = [...this.tidyStep(start, normal(start))];
    const base = rewrite(start, this.set.view('simplify'), { format: this.format });
    raw.push(...base.steps);
    let best = base.node;
    // other shapes, kept only when shorter: canceled, multiplied out, factored
    const x = canon(best);
    const tries = [];
    // a plain number (1/2 - i/2, √2 + 1) is not factored or canceled
    const plain = freeSymbols(best).size === 0;
    const c = plain ? null : cancelForm(x);
    if (c) tries.push({ node: drawFactored(c), id: 'simplify.cancel', name: 'Cancel' });
    const ex = rewrite(display(expandForm(x)), this.set.view('simplify'), { format: this.format });
    tries.push({ node: ex.node, id: 'simplify.expand', name: 'Multiply out' });
    if (x.k === 'add' && !plain) tries.push({ node: drawFactored(factorForm(x)), id: 'simplify.factor', name: 'Factor' });
    // the trig identities: in sin and cos, sin² + cos² = 1, the double angles, canceled (src/cas/trig.js)
    // a trig function of an inverse one (sin(2 arcsin x)) written out is preferred, even when a little longer
    const nested = (n) => walk(n, 'pre').some(({ node: m }) => isOp(m) && TRIG_NAMES.has(m.op) && walk(m.args[0], 'pre').some(({ node: k }) => isOp(k) && INVERSE_TRIG.has(k.op)));
    for (const shape of trigShapes(this, best)) tries.push({ node: shape.node, id: 'simplify.trig', wording: `simplify.trig.${shape.how}`, name: 'Trigonometric identities', prefer: nested(best) && !nested(shape.node) });
    let unnested = false;   // a preferred shape was taken: none that nests again replaces it
    for (const t of tries) {
      if (unnested && t.id === 'simplify.trig' && !t.prefer) continue;
      if (t.prefer) unnested = true;
      if (nodeCount(t.node) < nodeCount(best) || t.prefer) {
        // a step for each shorter form taken (multiplied out, then factored): each starts where the last ended
        raw.push(this.step(t.id, t.name, ['shorter'], best, t.node, {}, t.wording));
        best = t.node;
      }
    }
    return this.result(best, raw, options, {}, start);
  }

  expand(input, options = {}) {
    const start = this.node(input);
    const out = display(expandForm(canon(start)));
    return this.result(out, start.s === out.s ? [] : [this.step('expand', 'Multiply out', ['expand'], start, out)], options, {}, start);
  }

  factor(input, options = {}) {
    const start = this.node(input);
    const f = factorForm(canon(start));
    const out = drawFactored(f);
    const raw = [];
    const common = f.notes.find((n) => n.id === 'factor.common');
    if (out.s !== normal(start).s) {
      raw.push(this.step(common ? 'factor.common' : 'factor', 'Factor', ['factor'], start, out, common ? { common: display(common.values.common) } : {}));
    }
    return this.result(out, raw, options, {}, start);
  }

  /** One fraction, with common factors canceled: (x² - 1)/(x - 1) → x + 1. */
  cancel(input, options = {}) {
    const start = this.node(input);
    const x = canon(start);
    const c = cancelForm(x);
    if (!c) return this.result(normal(start), this.tidyStep(start, normal(start)), options, {}, start);
    const out = drawFactored(c);
    const t = togetherForm(x);
    const one = op('/', [display(t.num), display(t.den)]);
    const raw = [];
    if (start.op !== '/' || one.s !== normal(start).s) raw.push(this.step('together', 'One fraction', ['together'], start, one));
    if (out.s !== one.s) raw.push(this.step('cancel', 'Cancel', ['cancel'], one, out, { canceled: c.canceled.length ? c.canceled.map((b) => this.format(display(b))).join(', ') : 'numbers' }));
    return this.result(out, raw, options, {}, start);
  }

  /**
   * One derivative of `node` by `variable`, as steps: differentiated in place, as written — each rule rewrites its own
   * part of the line, in reading order — then the tidying: the identities the rules leave (adding 0, times 1) one at
   * a time where they are, then what is left worked out and collected, the one point where terms may move.
   * @returns {{ node, raw }} raw steps from d/dv(node) to the tidied derivative
   */
  derivativeSteps(node, variable, level) {
    const views = { diff: this.set.view('differentiate'), simp: this.set.view('simplify') };
    const r = rewriteInPlace(op('der', [node, sym(variable)]), views.diff, { fold: level === 'full' ? null : views, format: this.format });
    const identities = rewriteInPlace(r.node, views.simp, { format: this.format, order: 'post', maxSteps: 40 });
    const worked = normal(identities.node);
    const tidy = rewrite(worked, views.simp, { format: this.format });
    return { node: tidy.node, raw: [...r.steps, ...identities.steps, ...this.tidyStep(identities.node, worked), ...tidy.steps] };
  }

  /** The names in a `dependent` option (a name, or a list), without the variable itself. */
  dependentNames(option, variable) {
    const names = option === undefined || option === null ? [] : [].concat(option).map(String);
    for (const name of names) this.variable(null, name);   // each is a variable name
    return [...new Set(names)].filter((name) => name !== variable);
  }

  /**
   * d/dv, order times. `{ dependent: ['y'] }`: letters that are functions of v — their derivatives stay in the answer
   * (d/dx of x·y² is y² + 2xy·dy/dx); without it every other letter is a constant.
   */
  diff(input, v, options = {}) {
    const start = this.node(input);
    const variable = this.variable(start, v);
    // one derivative at a time, tidied before the next: the outer derivative's rules then see a
    // finished expression (d/dx x is 1 before the product rule meets it)
    const level = typeof options.steps === 'string' ? options.steps : options.steps?.detail;
    const given = declared(start);
    const dependent = this.dependentNames(options.dependent, variable);
    let node = given;
    const raw = [];
    for (let i = 0; i < (options.order ?? 1); i++) {
      const r = withDependent(dependent, () => this.derivativeSteps(node, variable, level));
      raw.push(...r.raw);
      node = r.node;
    }
    // a quotient rule's answer canceled, a product rule's multiplied out, when that is shorter
    // ((2x² - 2x(2x + 3))/x⁴ is -2(x + 3)/x³); sums are not factored: x²·cos x + 2x·sin x stays
    const x = canon(node);
    const c = freeSymbols(node).size ? cancelForm(x) : null;
    const shorter = [
      c && { node: drawFactored(c), id: 'simplify.cancel', name: 'Cancel' },
      { node: display(expandForm(x)), id: 'simplify.expand', name: 'Multiply out' },
    ].find((t) => t && nodeCount(t.node) < nodeCount(node));
    if (shorter) {
      raw.push(this.step(shorter.id, shorter.name, ['shorter'], node, shorter.node));
      node = shorter.node;
    }
    return this.result(node, raw, options, { variable, ...(dependent.length ? { dependent } : {}) }, op('der', [start, sym(variable)]));
  }

  /**
   * Implicit differentiation: both sides of an equation differentiated by `variable`, with the `dependent` letters as
   * functions of it, then solved for one of their derivatives.
   *   implicit('x^2 + y^2 = 25')                          dy/dx = -x/y
   *   implicit('x^2 + y^2 = r^2', { variable: 't' })      x and y depend on t: dy/dt = -x·(dx/dt)/y   (r a constant)
   *   implicit(eq, { variable: 't', dependent: ['x', 'y', 'r'], for: 'r' })
   * Defaults: the variable is t when the equation has a t, else x; by t, x and y depend on it; by anything else, y
   * does. `for`: the letter whose derivative is solved for (y when it depends, else the first dependent); naming it
   * makes it depend, whatever `dependent` lists. An
   * expression is read as "… = 0", and d/dx(equation) (a `der` of an equation) as the equation, by that variable.
   * @returns {{ result, derivative, differentiated, variable, dependent, for, text, steps }} result: the equation
   *   dy/dx = …; derivative: its right side; differentiated: the equation after differentiating, before solving
   */
  implicit(input, options = {}) {
    let start = this.read_(input);
    let { variable } = options;
    if (isOp(start) && start.op === 'der' && start.args.length === 2 && start.args[1].type === 'sym') {
      variable ??= start.args[1].token;
      start = start.args[0];
    }
    if (!isOp(start) || start.op !== '=') start = op('=', [start, exactNum('0')]);
    if (start.args.length !== 2 || start.args.some((side) => isOp(side) && (side.op === '=' || INEQUALITIES.has(side.op)))) throw new CasError('implicit differentiation takes one equation');
    const letters = freeSymbols(start);
    variable = this.variable(null, variable ?? (letters.has('t') ? 't' : 'x'));
    const given = options.dependent !== undefined && options.dependent !== null;
    // (a derivative asked for by name, dA/dt, makes its letter depend too)
    const dependent = this.dependentNames([
      ...(given ? [].concat(options.dependent) : (variable === 't' ? ['x', 'y'] : ['y']).filter((name) => letters.has(name))),
      ...(options.for ? [options.for] : []),
    ], variable);
    const target = options.for ?? (dependent.includes('y') ? 'y' : dependent[0]);
    if (!dependent.length) throw new CasError(`no letter here depends on ${variable}: name one with { dependent }`);
    if (!dependent.includes(target)) throw new CasError(`${target} does not depend on ${variable}: it is not one of { dependent }`);
    if (!letters.has(target)) throw new CasError(`there is no ${target} in the equation`);
    const level = typeof options.steps === 'string' ? options.steps : options.steps?.detail;
    const x = sym(variable);
    const d = (n) => op('der', [n, x]);

    // 1. differentiate both sides, the left then the right, each in place
    const [L, R] = start.args.map(declared);
    const here = dependent.filter((name) => letters.has(name));
    const raw = [this.step('implicit.both-sides', 'Differentiate both sides', ['implicit'], start, op('=', [d(L), d(R)]), {
      v: x, dependent: here.map((name) => this.format(sym(name))).join(here.length > 2 ? ', ' : ' and '), functions: here.length > 1 ? 'functions' : 'a function',
      example: `${this.format(d(op('^', [sym(target), exactNum('2')])))} is ${this.format(op('*', [op('*', [exactNum('2'), sym(target)]), d(sym(target))]))}`,
    })];
    const side = (k, whole) => (step) => ({ ...step, from: whole(parse(step.from)).s, to: whole(parse(step.to)).s, path: step.path ? [k, ...step.path] : step.path });
    const left = withDependent(dependent, () => this.derivativeSteps(L, variable, level));
    raw.push(...left.raw.map(side(0, (n) => op('=', [n, d(R)]))));
    const right = withDependent(dependent, () => this.derivativeSteps(R, variable, level));
    raw.push(...right.raw.map(side(1, (n) => op('=', [left.node, n]))));
    const differentiated = op('=', [left.node, right.node]);
    const first = this.select(raw, options.steps, start);
    const line = first.length ? parse(first[first.length - 1].to) : differentiated;

    // 2. solve for the derivative asked for: a letter stands in for each derivative while the equation solver works
    // (y′ for dy/dx; it is linear in it), and every step is written back with the derivative
    const temps = new Map();   // 'y x der' → { name: 'y′', node: dy/dx }
    for (const name of dependent) {
      let temp = `${name}′`;
      while (letters.has(temp)) temp += '′';
      temps.set(d(sym(name)).s, { name: temp, node: d(sym(name)) });
    }
    const hide = (n) => (temps.has(n.s) ? sym(temps.get(n.s).name) : isOp(n) ? op(n.op, n.args.map(hide)) : n);
    const byName = new Map([...temps.values()].map((t) => [t.name, t.node]));
    const show = (n) => (n.type === 'sym' && byName.has(n.token) ? byName.get(n.token) : isOp(n) ? op(n.op, n.args.map(show)) : n);
    const showText = (s) => (typeof s === 'string' ? s.split(' ').map((token) => (byName.has(token) ? byName.get(token).s : token)).join(' ') : s);
    const wanted = temps.get(d(sym(target)).s);
    const hidden = hide(line);
    if (!freeSymbols(hidden).has(wanted.name)) throw new CasError(`differentiating leaves no ${this.format(wanted.node)} to solve for`);
    const format = this.format;
    let solved;
    this.format = (n) => format(show(n));
    try {
      solved = this.solve(hidden, wanted.name, { steps: options.steps ?? true });
    } finally {
      this.format = format;
    }
    if (solved.solutions.length !== 1 || solved.unsolved.length) throw new CasError(`could not solve for ${this.format(wanted.node)}`);
    const derivative = show(solved.solutions[0]);
    const result = op('=', [wanted.node, derivative]);
    if (options.steps === false) return { result, derivative, differentiated, variable, dependent, for: target, text: this.format(result), steps: [] };
    const steps = [...first, ...solved.steps.map((step) => ({
      ...step, from: showText(step.from), to: showText(step.to), before: showText(step.before), after: showText(step.after),
      // (a message that names the unknown as text, not as a part)
      explanation: step.explanation?.split(wanted.name).join(this.format(wanted.node)),
    }))];
    // the solving folded away (brief: moving terms and dividing are minor steps), or already done (y = x²): the
    // last line is still the answer
    const end = steps.length ? parse(steps[steps.length - 1].to) : start;
    if (keyOf(canon(end.args[1])) !== keyOf(canon(derivative)) || end.args[0].s !== wanted.node.s) {
      steps.push(this.step('implicit.solve', `Solve for ${toText(wanted.node)}`, ['implicit'], end, result, { d: wanted.node }));
    } else if (end.s !== result.s) steps[steps.length - 1] = { ...steps[steps.length - 1], to: result.s, after: steps[steps.length - 1].after === end.s ? result.s : steps[steps.length - 1].after };
    return { result, derivative, differentiated, variable, dependent, for: target, text: this.format(result), steps };
  }

  /** The derivative node alone (for by-parts and other internal use). */
  differentiate(node, v) {
    const r = rewrite(op('der', [node, sym(v)]), this.set.view('differentiate'), { format: this.format, order: 'pre' });
    return rewrite(r.node, this.set.view('simplify'), { format: this.format }).node;
  }

  /**
   * ∫ input dv; { from, to } for a definite integral, { constant: true } (or a name, 'C') to add + C.
   * An `int` node (∫ x² dx as MathZetta writes it, with or without limits) is read as such.
   */
  integrate(input, v, options = {}) {
    // integrate(f, { constant: true }): the options may come second
    if (v && typeof v === 'object') { options = v; v = undefined; }
    let start = this.node(input);
    const given = start;   // the problem as it was typed: the first line of the steps
    // a limit is a number, postfix text, tokens or a node
    const limit = (x) => (x === undefined ? null : this.node(typeof x === 'number' ? String(x) : x));
    let from = limit(options.from);
    let to = limit(options.to);
    if (isOp(start) && start.op === 'int') {
      const [f, w, a, b] = start.args;
      v = w.token;
      if (a && b) { from = a; to = b; }
      start = f;
    }
    const variable = this.variable(start, v);
    const F = antiderivative(this, start, variable);
    const tidy = rewrite(F.node, this.set.view('simplify'), { format: this.format });
    const raw = [...F.steps, ...tidy.steps];
    if (from && to) {
      const d = definite(this, tidy.node, variable, from, to, start);
      raw.push(d.step);
      const value = rewrite(d.value, this.set.view('simplify'), { format: this.format });
      raw.push(...this.tidyStep(d.shown, d.value), ...value.steps);
      return this.result(value.node, raw, options, { antiderivative: tidy.node, variable }, isOp(given) && given.op === 'int' ? given : null);
    }
    let out = tidy.node;
    // { constant: true } is + C (c, then K, when the integrand has a C of its own); { constant: 'k' } names it
    if (options.constant) {
      const taken = new Set([...freeSymbols(start), variable]);
      const name = options.constant === true ? ['C', 'c', 'K'].find((k) => !taken.has(k)) ?? 'C' : String(options.constant);
      out = op('+', [out, sym(name)]);
    }
    return this.result(out, raw, options, { variable }, isOp(given) && given.op === 'int' ? given : op('int', [given, sym(variable)]));
  }

  /**
   * Solve an equation (or expression = 0) for v.
   * @returns {{ solutions: node[], result: node|null, text, steps, unsolved }}
   *   result: x = 2 (or x = 2 or x = 3), null when there are none
   */
  solve(input, v, options = {}) {
    const start = this.node(input);
    const variable = this.variable(start, v);
    if (isOp(start) && INEQUALITIES.has(start.op)) return this.inequality(start, variable, options);
    const s = solveEquation(this, start, variable, options);
    let solutions = s.solutions;
    if (options.approximate) {
      const digits = typeof options.approximate === 'number' ? options.approximate : 15;
      solutions = solutions.map((n) => approximateParts(n, { digits }));
    }
    const line = (xs) => (xs.length ? xs.map((n) => op('=', [sym(variable), n])).reduce((acc, e) => (acc ? op('|', [acc, e]) : e), null) : null);
    const eqs = (s.base ?? solutions).map((n) => op('=', [sym(variable), n]));
    // on an interval the chain ends first at the answers of one period (`base`), then lists those in the interval
    const result = line(s.base ?? solutions);
    // each branch's steps as steps of the whole "… or …" line; the last line is the answer, in the answer's order
    const chain = asChain(s.steps, start, { parse, replaceAt });
    const branches = (n) => (isOp(n) && n.op === '|' ? n.args.flatMap(branches) : [n.s]);
    const last = chain[chain.length - 1];
    if (last && result && !options.approximate) {
      let end = null;
      try { end = parse(last.to); } catch { /* left as it is */ }
      if (end && end.s !== result.s && branches(end).sort().join('\n') === branches(result).sort().join('\n')) last.to = result.s;
      else if (end && end.s !== result.s) {
        // the answers are there but not worked out (x = ln 1): one more line, when the line is answers and nothing else
        const parts = (n) => (isOp(n) && n.op === '|' ? n.args.flatMap(parts) : [n]);
        const answers = parts(end);
        if (answers.length >= eqs.length && answers.every((e) => isOp(e) && e.op === '=' && e.args[0].s === variable)) chain.push(this.step('normal', 'Work out and collect', ['tidy', 'arithmetic'], end, result));
      }
    }
    const final = s.base ? line(solutions) : result;
    if (s.base && result && !options.approximate) {
      const from = chain.length ? parse(chain[chain.length - 1].to) : result;
      if (!final || final.s !== from.s) chain.push(this.step('solve.interval', 'The answers in the interval', ['interval'], from, final ?? from, { lo: s.interval[0], hi: s.interval[1], v: sym(variable), count: String(solutions.length) }));
    }
    s.steps = chain;
    return {
      solutions, result: final, variable,
      text: s.always ? `true for every ${variable}` : final ? this.format(final) : s.unsolved.length ? `no exact solution found for ${variable}` : 'no solution',
      unsolved: s.unsolved.filter((e) => !e.always), always: s.always,
      // a trig equation: `solutions` are those of one period; they repeat every `period` (null: not evenly, or the branches differ)
      periodic: Boolean(s.periodic), period: s.period ?? null,
      ...(s.interval ? { interval: s.interval } : {}),
      steps: this.select(s.steps, options.steps, start),
    };
  }

  /**
   * An inequality, or a chain: where it holds, as conditions ('x < -2 or x > 2', '-3 < x < 2') and as intervals
   * ('(-∞, -2) ∪ (2, ∞)'); pieces: { lo, hi, loClosed, hiClosed } with null for an end at infinity.
   */
  inequality(start, variable, options) {
    const s = solveInequality(this, start, variable, options);
    const base = { solutions: [], variable, unsolved: [], always: false, steps: this.select(s.steps, options.steps, start) };
    if (!s.pieces) return { ...base, pieces: null, intervals: '', result: null, unsolved: [start], text: `no exact solution found for ${variable}` };
    const x = sym(variable);
    const always = s.pieces.length === 1 && !s.pieces[0].lo && !s.pieces[0].hi;
    const condition = ({ lo, hi, loClosed, hiClosed }) => {
      if (lo && hi && lo.s === hi.s) return op('=', [x, lo]);
      if (!lo && !hi) return null;
      if (!lo) return op(hiClosed ? '≤' : '<', [x, hi]);
      if (!hi) return op(loClosed ? '≥' : '>', [x, lo]);
      return op(hiClosed ? '≤' : '<', [op(loClosed ? '≤' : '<', [lo, x]), hi]);
    };
    const interval = ({ lo, hi, loClosed, hiClosed }) => (lo && hi && lo.s === hi.s
      ? `{${this.format(lo)}}`
      : `${loClosed ? '[' : '('}${lo ? this.format(lo) : '-∞'}, ${hi ? this.format(hi) : '∞'}${hiClosed ? ']' : ')'}`);
    const result = s.pieces.map(condition).filter(Boolean).reduce((acc, c) => (acc ? op('|', [acc, c]) : c), null);
    const intervals = s.pieces.length ? s.pieces.map(interval).join(' ∪ ') : '∅';
    const text = always ? `true for every ${variable}` : result ? this.format(result) : 'no solution';
    return { ...base, pieces: s.pieces, intervals, result, always, text };
  }

  /**
   * lim input as v → to: limit('\\lim_{x \\to 0} \\frac{\\sin x}{x}'), or limit('sin(x)/x', 'x', 0); { side: 'left' | 'right' }.
   * text is the value (a number, ∞, -∞) or 'does not exist' (exists: false, with the reason).
   */
  limit(input, v, to, options = {}) {
    if (to !== undefined && to !== null && typeof to === 'object' && !Array.isArray(to) && !to.type) { options = to; to = undefined; }
    const start = this.node(input);
    const written = readLimit(start);
    // limits inside an expression (\lim_{x→2} x^2 + 1 is (lim x²) + 1): each worked out in place
    if (!written && walk(start, 'pre').some(({ node }) => readLimit(node))) {
      let out = start;
      for (const { node, path } of walk(start, 'post').filter(({ node: n }) => readLimit(n)).reverse()) {
        const inner = this.limit(node, undefined, undefined, { steps: false });
        if (!inner.exists) return inner;
        // ∞ inside a sum or product is not a number to simplify with
        if (inner.infinite) throw new CasError('a limit inside an expression that is infinite is not worked out here');
        out = replaceAt(out, path, inner.result);
      }
      return { ...this.simplify(out, options), exists: true, infinite: false };
    }
    const f = written ? written.f : start;
    const variable = written ? written.v : this.variable(start, v);
    const point = written ? written.to : typeof to === 'number' ? exactNum(String(to)) : this.node(to ?? '0');
    const side = options.side === 'right' || options.side === '+' ? 1 : options.side === 'left' || options.side === '-' ? -1 : written ? written.side : 0;
    try {
      const { value, steps } = findLimit(this, f, variable, pointOf(point), side);
      // a limit worked on a part (the exponent of 1^∞, one factor) is a step of the whole expression
      return { ...this.result(limitNode(value), asChain(steps, normal(f), { parse, replaceAt }), options), exists: true, infinite: Boolean(value.inf) };
    } catch (error) {
      if (!(error instanceof NoLimit)) throw error;
      const none = { result: null, text: 'does not exist', exists: false, reason: error.message, steps: [] };
      // a two-sided limit at a point: what each side does on its own (null where that side has none either)
      if (!side && !pointOf(point).inf) {
        const from = (s) => {
          try { return limitNode(findLimit(this, f, variable, pointOf(point), s).value); } catch { return null; }
        };
        none.left = from(-1);
        none.right = from(1);
      }
      return none;
    }
  }

  /** Linear equations in several unknowns. */
  solveSystem(equations, vars, options = {}) {
    const nodes = equations.map((e) => this.node(e));
    const unknowns = vars ?? [...new Set(nodes.flatMap((n) => [...freeSymbols(n)]))].sort();
    const s = solveLinearSystem(this, nodes, unknowns);
    const solution = s.solution ? Object.fromEntries([...s.solution].map(([k, n]) => [k, n])) : null;
    const text = s.status === 'one' ? unknowns.map((k) => `${k} = ${this.format(solution[k])}`).join(', ') : s.status === 'none' ? 'no solution' : 'infinitely many solutions';
    return { solution, status: s.status, text, steps: this.select(s.steps, options.steps) };
  }

  /** Put values in ({ x: 2 } or { x: 'y 1 +' }) and simplify. */
  substitute(input, values, options = {}) {
    const start = this.node(input);
    let node = start;
    for (const [k, v] of Object.entries(values)) node = substituteNode(node, k, typeof v === 'number' ? this.node(String(v)) : this.node(v));
    const r = this.simplify(node, options);
    const raw = [this.step('substitute', 'Substitute', ['substitute'], start, node)];
    return { ...r, steps: [...this.select(raw, options.steps), ...r.steps] };
  }

  /** Functions defined by rules (mode: define, e.g. sinc u → sin u / u) written out, so they have values. */
  defined(node) {
    const view = this.set.view('define');
    return view.size ? rewrite(node, view, { format: this.format }).node : node;
  }

  /** A decimal to `digits` significant figures (default 15; any number of digits). */
  approximate(input, options = {}) {
    const node = this.defined(this.node(input));
    if (freeSymbols(node).size && !options.scope) {
      const out = approximateParts(normal(node), options);
      return { result: out, text: this.format(out), number: null, exact: false };
    }
    const r = approximateNode(node, options);
    return { result: r.node, text: r.text, number: r.number, re: r.re, im: r.im, exact: r.exact };
  }

  /** Are a and b the same? { equal, how: 'exact' | 'numeric' }. */
  equivalent(a, b) {
    const A = this.node(a);
    const B = this.node(b);
    const difference = this.defined(op('-', [A, B]));
    const s = this.simplify(difference, { steps: false }).result;
    if (s.type === 'num' && s.token === '0') return { equal: true, how: 'exact' };
    const vars = [...freeSymbols(difference)];
    if (!vars.length) {
      try { return { equal: Math.abs(approximateNode(difference, { digits: 30 }).number) < 1e-25, how: 'numeric' }; } catch { return { equal: false, how: 'numeric' }; }
    }
    const points = [0.31, 1.7, 2.9, -0.83, 0.57];
    let tested = 0;
    for (let i = 0; i < points.length; i++) {
      const scope = Object.fromEntries(vars.map((v, j) => [v, String(points[(i + j) % points.length] + j / 7)]));
      let d;
      try { d = approximateNode(difference, { digits: 30, scope }).number; } catch { continue; }
      tested++;
      if (Math.abs(d) > 1e-20) return { equal: false, how: 'numeric' };
    }
    return { equal: tested > 0, how: 'numeric' };
  }

  /** Mode names in the rule set. */
  modes() {
    return this.set.modes();
  }
}

/**
 * @param {object} [options]
 * @param {boolean} [options.complex] i is the imaginary unit: √-4 = 2i, x² + 1 = 0 has solutions,
 *   Re, Im, conj, arg, Euler's formula (unknowns still count as real)
 * @param {Array<string|object>} [options.rules] rule files (YAML text or parsed) added after the shipped ones
 * @param {boolean} [options.defaults] include the shipped rules (default true)
 * @param {(node) => string} [options.format] how parts are written in explanations and `text`
 * @param {(text: string) => string[]|object} [options.read] how a string input is read (default: postfix)
 */
export function createCAS(options = {}) {
  const shipped = options.defaults === false ? [] : [...DEFAULT_RULES, ...(options.complex ? COMPLEX_RULES : [])];
  const { specs, messages } = readRuleDocs([...shipped, ...(options.rules ?? [])]);
  const set = withComplex(options.complex, () => buildRuleSet(specs));
  // a step with several wordings (simplify.trig.pythagorean …): rewording the step itself (simplify.trig) rewords
  // them all, unless a rule file words one by its own key
  const worded = { ...MESSAGES };
  for (const key of Object.keys(messages)) {
    for (const k of Object.keys(worded)) if (k.startsWith(`${key}.`) && !(k in messages)) delete worded[k];
  }
  return new CAS(set, { ...worded, ...messages }, options.format ?? toText, options.read ?? null, Boolean(options.complex));
}

export { CasError, DETAIL, toText, DEFAULT_RULES, COMPLEX_RULES };
export { approximateNode as approximate };
