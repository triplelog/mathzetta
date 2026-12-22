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
import { canon, display, normal, freeSymbols, add, neg, div, isN, keyOf, termsOf as termsOfForm, CasError, withComplex, settings } from './form.js';
import { readRuleDocs, buildRuleSet, rewrite, codedStep } from './rules.js';
import { withDependent } from '../predicates.js';
import { rewriteInPlace, alignLines, declared, workNumbers } from './inplace.js';
import { stepOptions, selectSteps, asChain, DETAIL } from './steps.js';
import { expand as expandForm, factorForm, drawFactored, cancel as cancelForm, together as togetherForm } from './poly.js';
import { factoringMoves } from './factoring.js';
import { solveSystemOf, Many } from './systems.js';
import { solveEquation, solveLinearSystem, solveInequality, substitute as substituteNode } from './solve.js';
import { findLimit, readLimit, pointOf, limitNode, NoLimit } from './limit.js';
import { trigShapes } from './trig.js';
import { otherShapes } from './shapes.js';

const INEQUALITIES = new Set(['<', '>', '≤', '≥']);
/** The notes of factorForm a factoring step is explained by. */
const HOW_FACTORED = new Set(['factor.kernel', 'factor.grouping', 'factor.square', 'factor.quadratic']);
const TRIG_NAMES = new Set(['sin', 'cos', 'tan', 'sec', 'csc', 'cot']);
const INVERSE_TRIG = new Set(['arcsin', 'arccos', 'arctan', 'arcsec', 'arccsc', 'arccot']);
import { antiderivative, definite, splitAbs } from './integrate.js';
import { approximate as approximateNode, approximateParts } from './approx.js';
import { toText } from './text.js';
import { DEFAULT_RULES, COMPLEX_RULES } from './default-rules.js';

/** How the CAS's own steps are worded. Override any of them with a `messages:` section in a rule file. */
export const MESSAGES = {
  normal: 'Simplify the numbers and combine like terms.',
  'normal.numbers': 'Simplify the numbers.',
  'normal.collect': 'Combine like terms.',
  'normal.expand-collect': 'Expand the parentheses and combine like terms.',
  'solve.both-add': 'Add {t} to both sides.',
  'solve.both-subtract': 'Subtract {t} from both sides.',
  'solve.both-divide': 'Divide both sides by {t}.',
  'solve.both-multiply': 'Multiply both sides by {t}.',
  'solve.each-side': 'Simplify each side.',
  'simplify.cancel': 'Cancel common factors from the numerator and denominator.',
  'simplify.expand': 'Expanding makes this shorter.',
  'simplify.denest': '√(a + b√c) splits into two square roots when a² - b²c is a perfect square.',
  'simplify.root-of-square': 'The inside of the root is a perfect square, and √(u²) = |u|.',
  'simplify.rationalize': 'Multiply numerator and denominator by the conjugate (flip the sign of the root) to clear the root from the denominator.',
  'simplify.logs': 'Combine the logarithms: ln(a) + ln(b) = ln(a·b), ln(a) - ln(b) = ln(a/b), and ln(aⁿ) = n·ln(a).',
  'simplify.one-base': 'Rewrite every exponential with the same base and combine.',
  'simplify.factorial': 'Expand the larger factorial down to the smaller one using n! = n·(n - 1)!, then cancel.',
  'simplify.factor': 'Factoring makes this shorter.',
  expand: 'Expand the parentheses.',
  factor: 'Write as a product of factors.',
  'factor.common': 'Factor out {common}.',
  'factor.grouping': 'Group the terms so each group shares the factor {common}.',
  'factor.square': 'This is a perfect square.',
  'factor.square.plus': '{it} is a perfect square: the squares of {a} and {b}, plus twice their product.',
  'factor.square.less': '{it} is a perfect square: the squares of {a} and {b}, minus twice their product.',
  'factor.squares': '{it} is a difference of squares: a² - b² = (a - b)·(a + b) with a = {a} and b = {b}.',
  'factor.cubes-difference': '{it} is a difference of cubes: a³ - b³ = (a - b)·(a² + a·b + b²) with a = {a} and b = {b}.',
  'factor.cubes-sum': '{it} is a sum of cubes: a³ + b³ = (a + b)·(a² - a·b + b²) with a = {a} and b = {b}.',
  'factor.pair': 'Find two numbers that multiply to {c} and add to {b}: {p} and {q}.',
  'factor.pair.in': 'Treat this as a quadratic in {z}. Find two numbers that multiply to {c} and add to {b}: {p} and {q}.',
  'factor.pair.terms': 'Find two terms that multiply to {c} and add to {b}: {p} and {q}.',
  'factor.split-middle': 'The leading and constant coefficients multiply to {ac}. Split the middle term using {p} and {q}, which multiply to {ac} and add to {b}.',
  'factor.root': '{it} equals 0 when {v} = {root}, so {factor} is a factor. Divide it out.',
  'factor.quadratic': 'Treat this as a quadratic in {v}: its discriminant is a perfect square, so it splits into two factors.',
  'factor.kernel': 'Treat this as a polynomial in {kernel}, and factor it.',
  'factor.polynomial': 'Factor the remaining polynomial: {roots}.',
  'together': 'Combine into one fraction over a common denominator.',
  cancel: 'Cancel common factors from the numerator and denominator: {canceled}.',
  'solve.move': 'Move the {v} terms to the left and everything else to the right.',
  'solve.collect': 'Collect the {v} terms on the left (total coefficient {a}) and move everything else to the right.',
  'solve.expand': 'Expand the parentheses.',
  'solve.divide': 'Divide both sides by {by}.',
  'solve.multiply': 'Multiply both sides by {by}.',
  'solve.one-side': 'Move everything to one side so the equation equals 0.',
  'solve.factor': 'Factor the left side.',
  'solve.zero-product': 'A product equals 0 when at least one factor equals 0.',
  'solve.split': 'Split into two cases and solve each.',
  'solve.quadratic': 'Use the quadratic formula with a = {a}, b = {b}, c = {c}: {v} = (-b ± √(b² - 4ac)) / 2a, with b² - 4ac = {D}.',
  'solve.no-real': 'b² - 4ac = {D} is negative, so there are no real solutions.',
  'solve.no-zeros': "The left side is never 0 for real {v}. Sturm's theorem counts a polynomial's real zeros, and there are none here.",
  'solve.quadratic-complex': 'Use the quadratic formula with a = {a}, b = {b}, c = {c}: {v} = (-b ± √(b² - 4ac)) / 2a. Since b² - 4ac = {D} is negative, √({D}) = {root}.',
  'solve.roots': '{v}^{n} = {r} has {n} solutions spaced evenly around a circle: |{r}|^(1/{n})·(cos θ + i sin θ), where θ = (arg {r} + 2πk)/{n} for k = 0 … {last}.',
  'solve.clear-denominator': 'Multiply both sides by {den} (any solution that makes it 0 is invalid).',
  'solve.substitute': 'Let {u} = {kernel} to get a polynomial in {u}.',
  'solve.back': 'Substitute {kernel} back for {u}.',
  'solve.substitute.grouped': 'The left side is {grouped}. Let {u} = {kernel} to get a polynomial in {u}.',
  'solve.substitute.plain': 'Let {u} = {kernel} so only {u} remains.',
  'solve.same-base': 'Rewrite both sides as powers of {base}.',
  'solve.same-base.kernel': 'Rewrite every exponential as a power of {base}.',
  'solve.equal-exponents': 'Equal powers of {base} must have equal exponents.',
  'solve.take-logs': 'Take ln of both sides to bring the exponents down: ln(bᵘ) = u·ln b.',
  'solve.divide-exponential': 'Divide both sides by {by}, which is never 0.',
  'solve.change-base': 'Convert every logarithm to base {base} using the change-of-base formula.',
  'solve.log-power': '{base} must be positive because its logarithm appears in the equation: {log} = {power}.',
  'solve.combine-logs': 'Combine the logarithms: sums become products, differences become quotients, and coefficients become exponents.',
  'solve.same-log': 'Equal logarithms have equal arguments.',
  'solve.isolate-root': 'Isolate one root on one side.',
  'solve.isolate-root.two': 'Move two roots to one side and everything else to the other.',
  'solve.square': 'Square both sides. This can introduce extra solutions, so we check each one at the end.',
  'solve.square.power': 'Raise both sides to the power {n} to remove the roots.',
  'solve.abs-equal': '|{a}| = |{b}| when {a} equals {b} or -{b}.',
  'solve.abs-cases': 'The expressions inside the absolute values change sign at {points}. Test each interval and drop the bars (flipping the sign where negative).',
  'solve.inverse-identity': 'Use arccos {u} = π/2 - arcsin {u} so only arcsin remains.',
  'solve.sum-to-product': 'Rewrite the sum as a product using the sum-to-product formula.',
  'solve.multiple-angle': 'Rewrite the multiple angle in terms of {u}.',
  'solve.in-sin-cos': 'Rewrite everything in terms of sin({u}) and cos({u}).',
  'solve.reciprocal': 'Use cot({u}) = 1/tan({u}).',
  'solve.square-identity.sec': 'Use sec² = 1 + tan² so only one function of {u} remains.',
  'solve.square-identity.csc': 'Use csc² = 1 + cot² so only one function of {u} remains.',
  'solve.half-double-angle': 'Rewrite 2·sin({u})·cos({u}) as sin of twice the angle.',
  'solve.sum-of-squares': 'Use sin²({u}) + cos²({u}) = 1 to rewrite the constant and combine terms.',
  'solve.over-cosine': 'Divide by cos²({u}): sin/cos = tan and 1/cos² = 1 + tan².',
  'solve.one-sine': 'Combine a·sin({u}) + b·cos({u}) = R·sin({u} + φ) with a = {a}, b = {b}, R = √(a² + b²) = {R}, and φ = arctan(b/a) = {angle}. Then divide by R.',
  'solve.reject': '{value} is not a solution: {reason}.',
  'solve.always': 'This holds for every {v}.',
  'solve.repeats': 'Candidates repeat every {period} starting from {value}. Checking them in the original equation leaves {answers}.',
  'solve.where': 'One case holds for every {v}, but the original equation might not. It can change at {points}. Test one {v} in each interval and at each point.',
  'solve.never': 'This is never true, so there is no solution.',
  'solve.never.wave': '{f} stays between -1 and 1, so there is no solution here.',
  'solve.never.outside': '{f} is never between -1 and 1, so there is no solution here.',
  'solve.never.negative': '{f} is never negative, so there is no solution here.',
  'solve.never.positive': '{f} is always positive, so there is no solution here.',
  'solve.one-period': 'The solutions have different periods, and all of them repeat together every {period}. These are the solutions in one period.',
  'solve.interval': 'On the interval from {lo} to {hi}, that gives {count} solution(s) after adding or subtracting whole periods.',
  'solve.never-zero': '{f} is never 0, so divide both sides by it.',
  'solve.sin-cos': 'Divide both sides by cos({u}) to turn sine over cosine into tangent.',
  'solve.pythagorean': 'Replace {from}² with 1 - {to}² so only {to}({u}) remains.',
  'simplify.trig': 'Rewrite in terms of sin and cos, apply sin² + cos² = 1 and double-angle formulas, and cancel.',
  // the same step (id simplify.trig), worded by which identity did the work
  'simplify.trig.sin-cos': 'Rewrite tan, sec, csc, and cot in terms of sin and cos, then cancel.',
  'simplify.trig.pythagorean': 'Rewrite in terms of sin and cos, and apply sin² + cos² = 1.',
  'simplify.trig.expand-double': 'Expand the double angles (sin 2u = 2 sin u cos u, cos 2u = cos²u − sin²u) and cancel.',
  'simplify.trig.double-angle': 'Apply the double-angle formulas in reverse: 2 sin u cos u = sin 2u and cos²u − sin²u = cos 2u.',
  'limit.substitute': '{f} is continuous at {v} = {a}, so plug in {a}.',
  'limit.cancel': '{f} gives 0/0 at {v} = {a}: cancel the common factor first.',
  'limit.cancel.then': 'Cancel the factor that equals 0 at {v} = {a}.',
  'limit.expand': 'This gives 0/0 at {v} = {a}: expand the numerator and combine like terms.',
  'limit.one-fraction': 'This gives 0/0 at {v} = {a}: combine the numerator into one fraction.',
  'limit.angle-sum.sin': 'Use the angle-sum formula: sin(a + b) = sin(a)·cos(b) + cos(a)·sin(b).',
  'limit.angle-sum.cos': 'Use the angle-sum formula: cos(a + b) = cos(a)·cos(b) - sin(a)·sin(b).',
  'limit.power-sum': 'Split the sum in the exponent into a product of powers.',
  'limit.group': 'Group the {common} terms and split the fraction.',
  'limit.group.factor': 'Factor out {common}, which stays constant as {v} → {a}.',
  'limit.group.inside': 'Match the denominator to {t} (what is inside the log) and adjust the coefficient in front.',
  'limit.known': 'As {v} → {a}, {known} → {k} (a standard limit).',
  'limit.known.trig': 'As {v} → {a}, {swing} → {k} and {rest} → 0 (standard limits).',
  'limit.lhopital': "{f} is {form} as {v} → {a}: apply L'Hôpital's rule by differentiating the numerator and denominator separately.",
  'limit.leading': 'As {v} → {a}, the highest powers dominate: {f} behaves like {lead}.',
  'limit.zero-times-infinity': '{f} has the form 0·∞: rewrite it as a fraction.',
  'limit.combine': '{f} has the form ∞ − ∞: combine into one fraction.',
  'limit.squeeze': '{bounded} stays bounded while the other factor goes to 0, so the product goes to 0 by the squeeze theorem.',
  'limit.divide-power': 'Divide numerator and denominator by {power}.',
  'limit.conjugate': '{f} has the form ∞ − ∞ with a root: multiply numerator and denominator by the conjugate.',
  'limit.conjugate.top': '0/0 with a root: multiply numerator and denominator by {conjugate}, the conjugate of the numerator.',
  'limit.conjugate.bottom': '0/0 with a root: multiply numerator and denominator by {conjugate}, the conjugate of the denominator.',
  'limit.exp-log': '{f} has the form {form}: rewrite as e^(exponent · ln base) and take the limit of the exponent.',
  'limit.abs': '{inside} is {sign} {where}, so {abs} simplifies to {to}.',
  'limit.sin-cos': '{f} is indeterminate as {v} → {a}: rewrite using sin and cos as one fraction.',
  'limit.combine-logs': '{f} is ∞ − ∞ with logarithms: rewrite the difference as the log of a quotient.',
  'limit.combine-logs.quotient': 'Rewrite the difference of logs as the log of a quotient.',
  'limit.factor-out': '{f} is ∞ − ∞: factor out {factor}.',
  'limit.series': 'As {v} → {a}, {f} behaves like {lead}, the leading terms of its series.',
  'limit.series.parts': 'As {v} → {a}, the leading series terms decide: {top} behaves like {t}, and {bottom} behaves like {b}.',
  'limit.dominant': 'As {v} → {a}, the fastest-growing terms dominate: {f} behaves like {lead}.',
  'limit.dominant.parts': 'As {v} → {a}, the fastest-growing terms dominate: {top} behaves like {t}, and {bottom} behaves like {b}.',
  'limit.growth.exponential': 'As {v} → {a}, {fast} outgrows {slow} (exponentials outgrow every power), so {f} → {limit}.',
  'limit.growth.logarithm': 'As {v} → {a}, {fast} outgrows {slow} (powers outgrow every logarithm), so {f} → {limit}.',
  'limit.growth.factorial': 'As {v} → {a}, {fast} outgrows {slow} (factorials outgrow every exponential), so {f} → {limit}.',
  'limit.growth.rate': 'As {v} → {a}, {fast} outgrows {slow} because its exponent grows faster, so {f} → {limit}.',
  'limit.growth.power': 'As {v} → {a}, {fast} outgrows {slow}, so {f} → {limit}.',
  'solve.sign-chart': 'The difference between the two sides can change sign only at {points} (where it is 0 or undefined). Test one {v} in each interval and at each point.',
  'solve.unsolved': 'No exact method solved this for {v}. Try { approximate: true }.',
  'solve.decimals': 'Rounded to {digits} significant figures.',
  'solve.numeric': 'Found {count} solution(s) numerically.',
  'system.solve-for': 'Solve the {row} equation for {v}.',
  'system.substitute': 'Substitute {value} for {v} in the remaining equations.',
  'system.put-in': 'Substitute this value of {v} into the remaining equations.',
  'system.put-in.each': 'Substitute each value of {v} into the remaining equations as a separate case.',
  'system.back': 'Substitute the result back into {v} = {value}.',
  'system.collect': 'That gives the solutions for this case.',
  'system.product': 'The {row} equation is a product equal to 0, so split into one case per factor.',
  'system.shapes': 'This is a linear system in {shapes}.',
  'system.solutions': 'These are the solutions.',
  'system.always': 'Drop the equation that is always true.',
  'system.no-case': 'With {v} = {value}, the remaining equations have no solution.',
  'system.no-case.factor': 'This case has no solution.',
  'system.swap': 'Swap the {row} and {other} equations so the {row} equation contains {v}.',
  'system.scale': 'Divide the {row} equation by {by} so the coefficient of {v} is 1.',
  'system.subtract': 'Subtract the {from} equation from the {row} equation to eliminate {v}.',
  'system.subtract-multiple': 'Subtract {k} times the {from} equation from the {row} equation to eliminate {v}.',
  'system.add': 'Add the {from} equation to the {row} equation to eliminate {v}.',
  'system.add-multiple': 'Add {k} times the {from} equation to the {row} equation to eliminate {v}.',
  'integrate.cancel': 'Combine into one fraction and cancel common factors.',
  'integrate.expand': 'Expand first, then integrate term by term.',
  'integrate.substitute': 'Let {u} = {inside}, so d{u} = {du}.',
  'integrate.back': 'Put {inside} back for {u}.',
  'integrate.term-by-term': 'Integrate term by term: add 1 to each exponent of {u} and divide by the new exponent.',
  'integrate.parts': 'Integrate by parts with u = {u} and dv = {dv} d{v}: ∫ u dv = u·v - ∫ v du, where v = {V} and du = {du} d{v}.',
  'integrate.change-of-base': 'Change the base: {log} = {natural}.',
  'integrate.constant': 'Factor the constant {c} out of the integral.',
  'integrate.divide': 'The numerator degree is at least the denominator degree, so do polynomial division first.',
  'integrate.partial-fractions': 'Split into partial fractions, one per factor in the denominator.',
  'integrate.each-fraction': 'Integrate each of the {n} fractions separately (as a power, log, or arctan).',
  'integrate.evaluate': 'Evaluate {F} at {b} and {a}, then subtract.',
  'integrate.improper': 'This is an improper integral: take the limit of {F} at the infinite endpoint, then subtract.',
  'integrate.u-substitution': 'Let {u} = {inside}, so d{u} = {du} d{v}, rewriting the integral in terms of {u}.',
  'integrate.complete-square': 'Use partial fractions and complete the square in {Q}: the derivative part gives a log and the constant part gives an arctan.',
  'integrate.parts-twice': 'Integrate by parts twice so the integral of {e}·{t} reappears, then solve for it.',
  'integrate.product-to-sum': 'Rewrite the product of sines and cosines as a sum.',
  'integrate.odd-power': 'Save one {f} and rewrite the rest using {other} (sin² + cos² = 1), then substitute u = {other}.',
  'integrate.reduction': 'Apply the reduction formula for {f} to the power {n}.',
  'integrate.trig-substitution': 'Let {x} = {a}·sin θ so the root becomes {a}·cos θ.',
  'integrate.tan-substitution': 'Let {x} = {a}·tan θ so {root} becomes {r}·sec θ (using 1 + tan² = sec²).',
  'integrate.sec-substitution': 'Let {x} = {a}·sec θ so {root} becomes {r}·tan θ (using sec² - 1 = tan²).',
  'integrate.angle-back': 'Substitute back to {v}: {theta} = {angle}, with sin {theta} = {sin} and cos {theta} = {cos}.',
  'integrate.square-inside': 'Complete the square: {Q} = {square}. Let {u} = {inside}, so d{u} = d{v}.',
  'integrate.term-by-term.log': 'Integrate term by term: add 1 to each exponent of {u} and divide by the new exponent (and 1/{u} gives ln|{u}|).',
  'integrate.trig-identity': 'Use {identity}.',
  'integrate.power-reduction': 'Reduce the powers using sin² {v} = (1 - cos {double})/2 and cos² {v} = (1 + cos {double})/2.',
  'integrate.multiple-angles': 'Expand and keep reducing any remaining squares until only first powers remain.',
  'integrate.irrational-roots': '{Q} has two irrational roots involving {R}; partial fractions over them give two logs.',
  'integrate.two-quadratics': 'Factor {Q} = ({one})({two}) and use partial fractions to get logs and arctangents.',
  'integrate.exponential-substitution': 'Let {u} = {inside}, so d{v} = {dx} d{u}, turning this into a rational function of {u}.',
  'integrate.root-substitution': 'Let {u} = {inside}, so {v} = {x} and d{v} = {dx} d{u}, clearing the root.',
  'integrate.log-substitution': 'Let {u} = {inside}, so {v} = {x} and d{v} = {x} d{u}.',
  'integrate.conjugate': 'Multiply numerator and denominator by {by} so the denominator becomes {square}.',
  'integrate.tangent': 'Let {t} = {inside}, so cos² {v} = {square} and d{v} = {square} d{t}, giving a rational function of {t}.',
  'integrate.standard-form': 'This matches a standard form: substitute {x} = {a}·t to reduce it to the {a} = 1 case.',
  'integrate.jumps': '{F} is undefined at {points} even though the integrand is defined there, so evaluate one-sided limits around each break.',
  'integrate.split-abs': 'The expression inside {bars} changes sign at {points}. Split the integral there and drop the bars (negating where negative).',
  'integrate.split-abs.one': 'The expression inside {bars} keeps the same sign on this interval. Drop the bars (negating if negative).',
  'integrate.turn-round': 'The lower limit is larger than the upper limit, so swap them and negate the integral.',
  'integrate.piece': 'On [{a}, {b}], an antiderivative is {F}, giving {value}.',
  'integrate.half-angle': 'Let {t} = {inside}, so sin {v} = {sin}, cos {v} = {cos}, and d{v} = {dx} d{t}, giving a rational function of {t}.',
  substitute: 'Substitute the values.',
  'implicit.both-sides': 'Differentiate both sides with respect to {v}, treating {dependent} as {functions} of {v} (by the chain rule, {example}).',
  'implicit.solve': 'Solve for {d}: move its terms to one side, move the rest to the other, and divide by its coefficient.',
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
    return from.s === to.s ? [] : [this.step('normal', 'Simplify and combine', ['tidy', 'arithmetic'], from, to)];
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
    // other shapes, kept only when shorter: canceled, multiplied out, factored …; and again from there
    let unnested = false;   // a preferred trig shape was taken: none that nests again replaces it
    for (let round = 0; round < 4; round++) {
      const before = best.s;
      // (the ones wanted anyway first, each from where the last ended: no root in a root, or below the line)
      for (let t; (t = otherShapes(this, best).find((shape) => shape.prefer));) {
        raw.push(this.step(t.id, t.name, ['shorter'], best, t.node));
        best = t.node;
      }
      for (const t of this.shapes(best)) {
        if (unnested && t.id === 'simplify.trig' && !t.prefer) continue;
        if (this.format(t.node) === this.format(best)) continue;   // the same thing on paper
        if (nodeCount(t.node) < nodeCount(best) || t.prefer) {
          if (t.id === 'simplify.trig' && t.prefer) unnested = true;
          // a step for each shorter form taken (multiplied out, then factored): each starts where the last ended
          raw.push(this.step(t.id, t.name, ['shorter'], best, t.node, {}, t.wording));
          best = t.node;
        }
      }
      if (best.s === before) break;
    }
    return this.result(best, raw, options, {}, start);
  }

  /** The same expression in other shapes: { node, id, name, prefer } each; `prefer`: wanted even when it is no shorter. */
  shapes(node) {
    const x = canon(node);
    const tries = [];
    // a plain number (1/2 - i/2, √2 + 1) is not factored or canceled
    const plain = freeSymbols(node).size === 0;
    const c = plain ? null : cancelForm(x, true);
    if (c) tries.push({ node: drawFactored(c), id: 'simplify.cancel', name: 'Cancel' });
    const ex = rewrite(display(expandForm(x)), this.set.view('simplify'), { format: this.format });
    tries.push({ node: ex.node, id: 'simplify.expand', name: 'Multiply out' });
    if (x.k === 'add' && !plain) tries.push({ node: drawFactored(factorForm(x)), id: 'simplify.factor', name: 'Factor' });
    // the trig identities: in sin and cos, sin² + cos² = 1, the double angles, canceled (src/cas/trig.js)
    // a trig function of an inverse one (sin(2 arcsin x)) written out is preferred, even when a little longer
    const nested = (n) => walk(n, 'pre').some(({ node: m }) => isOp(m) && TRIG_NAMES.has(m.op) && walk(m.args[0], 'pre').some(({ node: k }) => isOp(k) && INVERSE_TRIG.has(k.op)));
    for (const shape of trigShapes(this, node)) tries.push({ node: shape.node, id: 'simplify.trig', wording: `simplify.trig.${shape.how}`, name: 'Trigonometric identities', prefer: nested(node) && !nested(shape.node) });
    return [...tries, ...otherShapes(this, node)];
  }
  expand(input, options = {}) {
    const start = this.node(input);
    const out = display(expandForm(canon(start)));
    return this.result(out, start.s === out.s ? [] : [this.step('expand', 'Multiply out', ['expand'], start, out)], options, {}, start);
  }

  /** Factored over the rationals; the steps are the moves made on paper (src/cas/factoring.js), or one step when none fits. */
  factor(input, options = {}) {
    const start = this.node(input);
    const f = factorForm(canon(start), true);
    const out = drawFactored(f);
    const raw = [];
    const common = f.notes.find((n) => n.id === 'factor.common');
    const moves = options.steps === false || stepOptions(options.steps).detail === 'brief' ? null : factoringMoves(canon(start), f, true);
    if (moves) {
      let from = start;
      moves.forEach((m, i) => { const to = i === moves.length - 1 ? out : m.to; raw.push(this.step(m.id, m.name, ['factor'], from, to, m.values, m.wording)); from = to; });
    } else if (out.s !== normal(start).s) {
      const how = common ?? f.notes.find((n) => HOW_FACTORED.has(n.id));
      const { common: shared, v, power, kernels } = how?.values ?? {};
      const values = {
        ...(shared ? { common: display(shared) } : {}),
        ...(v ? { v: normal(op('^', [v, exactNum(String(power))])) } : {}),
        ...(kernels ? { kernel: sym(kernels.map((n) => this.format(n)).join(kernels.length > 2 ? ', ' : ' and ')) } : {}),
      };
      raw.push(this.step(common ? 'factor.common' : 'factor', 'Factor', ['factor'], start, out, values, how?.id));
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
    const start = op('der', [node, sym(variable)]);
    let r;
    try {
      r = rewriteInPlace(start, views.diff, { fold: level === 'full' ? null : views, format: this.format });
    } catch (error) {
      // a rule's answer divides by 0 as it stands: arccos(x/x), |x - x|. Worked out first, it is a number.
      const worked = normal(node);
      if (!(error instanceof CasError) || worked.s === node.s || !this.hasSomeValue(node)) throw error;
      const rest = this.derivativeSteps(worked, variable, level);
      return { node: rest.node, raw: [...this.tidyStep(start, op('der', [worked, sym(variable)])), ...rest.raw] };
    }
    const identities = rewriteInPlace(r.node, views.simp, { format: this.format, order: 'post', maxSteps: 40 });
    const worked = normal(identities.node);
    const tidy = rewrite(worked, views.simp, { format: this.format });
    return { node: tidy.node, raw: [...r.steps, ...identities.steps, ...this.tidyStep(identities.node, worked), ...tidy.steps] };
  }

  /** Does it have a value anywhere (ln(x - x) has none): at one of a few values of its letters? */
  hasSomeValue(node) {
    const names = [...freeSymbols(node)];
    return [0.7, 2.3, -1.4, 11.2].some((at) => {
      try { approximateNode(node, { digits: 5, scope: Object.fromEntries(names.map((name, i) => [name, at + i / 7])) }); return true; } catch { return false; }
    });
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
    let F;
    try { F = antiderivative(this, start, variable); } catch (error) {
      if (!from || !to || !(error instanceof CasError)) throw error;
      const line = op('int', [start, sym(variable), from, to]);
      const split = splitAbs(this, start, variable, from, to, line);
      if (!split) throw error;
      const value = rewrite(split.value, this.set.view('simplify'), { format: this.format });
      return this.result(value.node, [...split.steps, ...this.tidyStep(split.shown, split.value), ...value.steps], options, { variable }, line);
    }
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
    const { chain, ...answer } = this.solved(start, variable, options);
    return chain ? { ...answer, steps: this.select(chain, options.steps, start) } : answer;
  }

  /** solve() for an equation, with every step of the working as a `chain` over the whole line, none picked out yet. */
  solved(start, variable, options = {}) {
    const s = solveEquation(this, start, variable, options);
    if (s.pieces) return this.holdsOn(start, variable, s, options);
    // (ln 6 - 2 ln 2)/(ln 3 - ln 2) is 1: logarithms put together, where that is shorter
    const joined = !options.approximate && s.solutions.some((n) => (n.s.match(/\b(ln|log)\b/g) ?? []).length > 1);
    let solutions = joined ? s.solutions.map((n) => this.simplify(n, { steps: false }).result) : s.solutions;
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
    if (last && result) {
      let end = null;
      try { end = parse(last.to); } catch { /* left as it is */ }
      if (end && end.s !== result.s && branches(end).sort().join('\n') === branches(result).sort().join('\n')) last.to = result.s;
      else if (end && end.s !== result.s) {
        // the answers are there but not worked out (x = ln 1): one more line, when the line is answers and nothing else
        const parts = (n) => (isOp(n) && n.op === '|' ? n.args.flatMap(parts) : [n]);
        const answers = parts(end);
        if (answers.length >= eqs.length && answers.every((e) => isOp(e) && e.op === '=' && e.args[0].s === variable)) {
          chain.push(options.approximate
            ? this.step('solve.decimals', 'As decimals', ['tidy', 'arithmetic'], end, result, { digits: String(typeof options.approximate === 'number' ? options.approximate : 15) })
            : joined ? this.step('simplify.logs', 'Put the logarithms together', ['tidy'], end, result)
              : this.step('normal', 'Simplify and combine', ['tidy', 'arithmetic'], end, result));
        }
      }
    }
    const final = s.base ? line(solutions) : result;
    if (s.base && result && !options.approximate) {
      const from = chain.length ? parse(chain[chain.length - 1].to) : result;
      if (!s.interval) chain.push(this.step('solve.one-period', 'List them over one period', ['periodic'], from, final, { period: s.period }));
      else if (!final || final.s !== from.s) chain.push(this.step('solve.interval', 'The answers in the interval', ['interval'], from, final ?? from, { lo: s.interval[0], hi: s.interval[1], v: sym(variable), count: String(solutions.length) }));
    }
    return {
      solutions, result: final, variable, chain,
      text: s.always ? `true for every ${variable}${s.except.length ? ` except ${s.except.map((n) => this.format(n)).join(', ')}` : ''}` : final ? this.format(final) : s.unsolved.length ? `no exact solution found for ${variable}` : 'no solution',
      // false: there may be solutions that are not listed (some came from a search by numbers, or a part is unsolved)
      unsolved: s.unsolved, complete: s.complete, always: s.always, ...(s.always ? { except: s.except } : {}),
      // a trig equation: `solutions` are those of one period; they repeat every `period` (null: not evenly, or by no period they share)
      periodic: Boolean(s.periodic), period: s.period ?? null,
      ...(s.interval ? { interval: s.interval } : {}),
    };
  }

  /** An equation that is true along stretches of the line and not all of it, |x| = x: where, as for an inequality. */
  holdsOn(start, variable, s, options) {
    const { pieces, intervals, result, text } = this.regions(s.pieces, variable);
    const chain = asChain(s.steps, start, { parse, replaceAt });
    const from = chain.length ? parse(chain[chain.length - 1].to) : start;
    const points = s.points.length ? s.points.map((n) => this.format(n)).join(', ') : 'none';
    chain.push(this.step('solve.where', 'Where it holds', ['check'], from, result ?? from, { v: sym(variable), points: sym(points) }));
    return {
      solutions: [], result, variable, text, pieces, intervals, unsolved: [], complete: true, always: false, periodic: false, period: null,
      steps: this.select(chain, options.steps, start),
    };
  }

  /**
   * An inequality, or a chain: where it holds, as conditions ('x < -2 or x > 2', '-3 < x < 2') and as intervals
   * ('(-∞, -2) ∪ (2, ∞)'); pieces: { lo, hi, loClosed, hiClosed } with null for an end at infinity.
   */
  inequality(start, variable, options) {
    const s = solveInequality(this, start, variable, options);
    const base = { solutions: [], variable, unsolved: [], complete: Boolean(s.pieces), always: false, steps: this.select(s.steps, options.steps, start) };
    if (!s.pieces) return { ...base, pieces: null, intervals: '', result: null, unsolved: [start], text: `no exact solution found for ${variable}` };
    return { ...base, ...this.regions(s.pieces, variable) };
  }

  /** Pieces of the line as conditions on v (`result`, `text`) and as intervals. */
  regions(pieces, variable) {
    const x = sym(variable);
    const always = pieces.length === 1 && !pieces[0].lo && !pieces[0].hi;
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
    const result = pieces.map(condition).filter(Boolean).reduce((acc, c) => (acc ? op('|', [acc, c]) : c), null);
    const intervals = pieces.length ? pieces.map(interval).join(' ∪ ') : '∅';
    const text = always ? `true for every ${variable}` : result ? this.format(result) : 'no solution';
    return { pieces, intervals, result, always, text };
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
    let s;
    try {
      const linear = solveLinearSystem(this, nodes, unknowns);
      s = { ...linear, solutions: linear.solution ? [linear.solution] : [] };
    } catch (error) {
      if (!(error instanceof CasError) || settings.complex) throw error;
      s = this.otherSystem(nodes, unknowns);
    }
    const solutions = s.solutions.map((one) => Object.fromEntries(one));
    const written = solutions.map((one) => unknowns.map((k) => `${k} = ${this.format(one[k])}`).join(', '));
    const text = written.length ? written.join(' or ') : s.status === 'none' ? 'no solution' : 'infinitely many solutions';
    return { solution: s.status === 'one' ? solutions[0] : null, solutions, status: s.status, text, steps: this.select(s.steps, options.steps) };
  }

  /** A system that is not linear (systems.js), or has letters beside its unknowns: { solutions: Map[], status, steps }. */
  otherSystem(nodes, unknowns) {
    try {
      const { solutions, steps, line } = solveSystemOf(this, nodes, unknowns);
      const last = steps.at(-1);
      if (last && line && last.to !== line.s) steps.push(this.step('system.solutions', 'The solutions', ['tidy'], parse(last.to), line));
      return { solutions, steps, status: solutions.length > 1 ? 'several' : solutions.length ? 'one' : 'none' };
    } catch (error) {
      if (error instanceof Many) return { solutions: [], steps: [], status: 'many' };
      throw error;
    }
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

  /**
   * Are a and b the same? { equal, how }: 'exact' when their difference works out to 0; 'numeric' when that was decided
   * by numbers: the difference is 0 (to 500 digits), or not, at a dozen values of the unknowns.
   */
  equivalent(a, b) {
    const difference = this.defined(op('-', [this.node(a), this.node(b)]));
    const s = this.simplify(difference, { steps: false }).result;
    if (s.type === 'num' && s.token === '0') return { equal: true, how: 'exact' };
    const vars = [...freeSymbols(difference)];
    // (some either side of 0 and of each number in it, so that |x + 9| is not taken for x + 9)
    const points = [0.31, 1.7, 2.9, -0.83, 0.57, -3.4, 14.2, -21.6];
    for (const { node: n } of walk(difference, 'pre')) if (n.type === 'num' && points.length < 14) points.push(Math.abs(n.value) + 0.7, -Math.abs(n.value) - 0.7);
    let tested = 0;
    for (let i = 0; i < (vars.length ? points.length : 1); i++) {
      const scope = Object.fromEntries(vars.map((v, j) => [v, String(points[(i + j) % points.length] + j / 7)]));
      let zero;
      try { zero = approximateNode(difference, { digits: 1, scope }).text === '0'; } catch { continue; }
      tested++;
      if (!zero) return { equal: false, how: 'numeric' };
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
