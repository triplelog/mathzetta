// What two reviews (2026-11, 2026-12) found, kept fixed: inputs that ran away, structure keys that
// collided, folds that weren't exact, and CAS answers that were wrong or unexplained. The second one's
// are from random problems checked against numbers (and mpmath): the suites from "powers" on.

import { readFileSync } from 'node:fs';
import { suite, test, equal, assert, deepEqual, throws } from './harness.js';
import { parse as mz } from 'mathzetta';
import { createCAS } from '../src/cas/index.js';
import { toText } from '../src/cas/text.js';
import { numberAt } from '../src/cas/kernels.js';
import {
  RuleSet, parse, fromPostfix, findMatches, simplify, simplifyText, foldNumeric, shapeKey, parseYaml, stringifyYaml,
} from '../src/index.js';

const cas = createCAS({ read: (t) => mz(t) });
const complex = createCAS({ read: (t) => mz(t), complex: true });
const arithmetic = RuleSet.fromYaml(readFileSync(new URL('../rules/arithmetic.yaml', import.meta.url), 'utf8')).view('simplify');

/** fn finishes within `ms` and gives back what it gives back (an answer, or a CasError, never a hang). */
const quick = (label, fn, ms = 2000) => {
  const t0 = Date.now();
  let out;
  try { out = fn(); } catch (error) { out = error; }
  assert(Date.now() - t0 < ms, `${label} took ${Date.now() - t0} ms`);
  assert(!(out instanceof RangeError) && !(out instanceof TypeError), `${label}: ${out?.message}`);
  return out;
};

suite('limits: no short input runs away', () => {
  test('a fraction of a power that would be enormous stays as written', () => {
    equal(quick('2^(99999999/100000000)', () => cas.simplify('2^(99999999/100000000)', { steps: false }).text), '2^(99999999/100000000)');
  });
  test('roots with a huge index: integer roots stop at 1, decimals go through logarithms', () => {
    equal(quick('root', () => cas.approximate('root(1000000000, 2)').text), '1.00000000069315');
    equal(quick('2^(1/1000000)', () => cas.approximate('2^(1/1000000)').text), '1.00000069314742');
  });
  test('polynomials past degree 256 are not expanded into a dense list', () => {
    quick('factor x^100000000 - 1', () => cas.factor('x^100000000 - 1', { steps: false }));
    quick('simplify (x^100000000 - 1)/(x - 1)', () => cas.simplify('(x^100000000 - 1)/(x - 1)', { steps: false }));
    equal(quick('solve', () => cas.solve('x^100000000 = 1', 'x', { steps: false }).text), 'x = -1 or x = 1');
  });
  test('a complex power is multiplied out only up to the 60th', () => {
    equal(quick('(1+i)^100000000', () => complex.simplify('(1+i)^100000000', { steps: false }).text), '(1 + i)^100000000');
    equal(complex.simplify('(1+i)^4', { steps: false }).text, '-4');
  });
  test('e to a huge power, a huge factorial, π to a huge power: a CasError, at once', () => {
    for (const input of ['e^(10^20)', '100000000!', 'pi^1000000000']) {
      const out = quick(input, () => cas.approximate(input));
      assert(out instanceof Error && /too large/.test(out.message), `${input}: ${out?.message ?? out?.text}`);
    }
    equal(quick('e^(-10^20)', () => cas.approximate('e^(-10^20)').text), '0');
  });
});

suite('engine: structure keys, exact folds, rewrites that change nothing', () => {
  test('a variadic operator\'s count is part of its key', () => {
    equal(shapeKey(fromPostfix('a b c d 3 max 2 max'.split(' '))), '_ _ _ _ 3 max 2 max');
    const rules = RuleSet.fromYaml('- id: nested\n  pattern: a b c d 3 max 2 max\n  output: a\n');
    deepEqual(findMatches('1 2 3 4 2 max 3 max', rules).map((m) => m.node.s), [], 'max(a, b, max(c, d)) is another shape');
    deepEqual(findMatches('1 2 3 4 3 max 2 max', rules).map((m) => m.node.s), ['1 2 3 4 3 max 2 max']);
  });
  test('an operator with no operands has a key, and a rule can match it', () => {
    equal(shapeKey(parse('random')), 'random');
    const rules = RuleSet.fromYaml("- id: r\n  pattern: random\n  output: '0'\n");
    deepEqual(findMatches('random 1 +', rules).map((m) => m.node.s), ['random']);
  });
  test('+, -, *, neg and whole powers fold exactly on the decimal tokens', () => {
    const fold = (t) => foldNumeric(parse(t)).s;
    equal(fold('0.1 0.2 +'), '0.3');
    equal(fold('3 40 ^'), '12157665459056928801');
    equal(fold('123456789012345678901 1 +'), '123456789012345678902');
    equal(fold('2 -1 ^'), '0.5');
    equal(fold('3 -1 ^'), '3 -1 ^', '1/3 has no exact decimal');
    equal(fold('2 0.5 ^'), '2 0.5 ^');
    equal(fold('2.5 4 *'), '10');
  });
  test('a fold: true rule that folds nothing is no rewrite: not offered, and no false "cycle"', () => {
    deepEqual(findMatches('1 3 /', arithmetic).map((m) => m.rule.id), []);
    equal(simplify(parse('1 3 /'), arithmetic).stopped, 'fixpoint');
    equal(simplifyText('0.1 0.2 +', arithmetic), '0.3');
  });
});

suite('cas: answers and explanations', () => {
  test('x² = 0 has the solution 0 (±0 is one answer)', () => {
    equal(cas.solve('x^2 = 0', 'x', { steps: false }).text, 'x = 0');
    equal(cas.solve('x x = 0', 'x', { steps: false }).text, 'x = 0');
    equal(cas.solve('(x - 1)^2 = 0', 'x', { steps: false }).text, 'x = 1');
  });
  test('a pole between the limits is found wherever it falls', () => {
    throws(() => cas.integrate('1/x', 'x', { from: -1, to: 2 }), 'no value at x = 0, between the limits');
    throws(() => cas.integrate('1/(x - 0.3)', 'x', { from: 0, to: 1 }), 'between the limits');
    throws(() => cas.integrate('tan(x)', 'x', { from: 0, to: 2 }), 'between the limits');
    throws(() => cas.integrate('1/x^2', 'x', { from: 0, to: 1 }), 'diverges');
    equal(cas.integrate('1/sqrt(x)', 'x', { from: 0, to: 1 }).text, '2', 'a pole at a limit can still converge');
    equal(cas.integrate('1/x^2', 'x', { from: 1, to: 3 }).text, '2/3');
  });
  test('limits can be numbers, text, tokens or nodes', () => {
    equal(cas.integrate('x', 'x', { from: parse('0'), to: parse('1') }).text, '1/2');
    equal(cas.integrate('x', 'x', { from: 0, to: '2' }).text, '2');
  });
  test('a second derivative is taken one derivative at a time', () => {
    const twice = cas.diff('x^3 sin(x)', 'x', { order: 2, steps: 'full' });
    const first = cas.diff('x^3 sin(x)', 'x', { steps: 'full' });
    const second = cas.diff(first.result, 'x', { steps: 'full' });
    equal(twice.text, second.text);
    equal(twice.steps.length, first.steps.length + second.steps.length);
  });
  test('factoring explains itself', () => {
    const steps = cas.factor('x^2 - 5x + 6').steps;
    assert(steps.length && steps.every((s) => s.explanation), JSON.stringify(steps.map((s) => s.explanation)));
  });
  test('approximate: digits apply to whole numbers too, exact means no rounding, list functions work on irrationals', () => {
    equal(cas.approximate('2^200', { digits: 10 }).text, '1.606938044e60');
    equal(cas.approximate('1/8', { digits: 3 }).exact, true);
    equal(cas.approximate('1/1024', { digits: 3 }).exact, false);
    equal(cas.approximate('max(pi, 3)').text, '3.14159265358979');
    equal(cas.approximate('pi mod 3').text, '0.141592653589793');
    equal(cas.approximate('round(pi, 2)').text, '3.14');
  });
  test('exactly 0 is 0, and tiny is tiny', () => {
    equal(cas.approximate('sin(pi)').text, '0');
    equal(cas.approximate('tan(pi/4) - 1').text, '0');
    equal(cas.approximate('1/10^50').text, '1e-50');
    equal(cas.approximate('e^(-100)').text, '3.72007597602084e-44');
  });
  test('cosh, arcsinh, arccosh and arctanh are undone when solving', () => {
    equal(cas.solve('cosh(x) = 2', 'x', { steps: false }).text, 'x = -arccosh(2) or x = arccosh(2)');
    equal(cas.solve('arcsinh(x) = 1', 'x', { steps: false }).text, 'x = sinh(1)');
    equal(cas.solve('arccosh(x) = 2', 'x', { steps: false }).text, 'x = cosh(2)');
    equal(cas.solve('arctanh(x) = 1/2', 'x', { steps: false }).text, 'x = tanh(1/2)');
    equal(cas.solve('cosh(x) = 1/2', 'x', { steps: false }).text, 'no solution');
  });
});

const solved = (input, options) => cas.solve(input, 'x', { steps: false, ...options });
/** One test a row: input, the answer's text (and, for solve, its period: null when the answers don't all repeat). */
const answers = (name, fn, rows) => test(name, () => {
  for (const [input, expected, ...rest] of rows) equal(fn(input, ...rest), expected, input);
});
const refusals = (name, fn, rows) => test(name, () => {
  for (const [input, why, ...rest] of rows) throws(() => fn(input, ...rest), why, input);
});

suite('powers: a decimal exponent, a power of a sum', () => {
  answers('a fractional power past 1 is worked out once, not forever', (x) => cas.simplify(x, { steps: false }).text, [
    ['2^(1.0001)', '2root(10000, 2)'],
    ['1.05^(1.2345)', '21·21^(469/2000)/20^(2469/2000)'],
    ['10^(3.14159)', '1000·10^(14159/100000)'],
    ['(-4)^(3/2)', '(-4)^(3/2)'],
    ['2^(1.0001) * 2^(0.9999)', '4'],
  ]);
  test('… wherever one comes up', () => {
    equal(cas.substitute('2^x', { x: '1.2345' }, { steps: false }).text, '2·2^(469/2000)');
    equal(solved('(x+1)^(2/3) = -1').text, 'no solution');
    equal(solved('(-3x+3)^(2/3) >= -1').text, 'true for every x');
    equal(cas.integrate('x^1.23456', 'x', { from: 0, to: 2, steps: false }).text, '12500·2^(733/3125)/6983');
    equal(complex.simplify('(-4)^(3/2)', { steps: false }).text, '-8i');
    equal(complex.simplify('(-1)^(1.2345)', { steps: false }).text, '(-1)^(2469/2000)');
  });
  answers('a bracket shared by every term comes out when the first one is negative', (x) => cas.factor(x, { steps: false }).text, [
    ['(x+1)^2 - (x+1)y', '(x + 1)·(x - y + 1)'],
    ['(a+b)^2 - c(a+b)', '(a + b)·(a + b - c)'],
    ['(x+1)y - (x+1)^3', '-(x + 1)·((x + 1)^2 - y)'],
    ['(x+1)sin(x) - (x+1)^2', '-(x + 1)·(x - sin(x) + 1)'],
  ]);
  test('… and simplify, which tries it, comes back', () => {
    equal(cas.simplify('(x+5)/sin(x) - (x+5)^3', { steps: false }).text, '-(x + 5)^3 + (x + 5)/sin(x)');
  });
});

suite('approximate: every digit shown is right, and exact is proven', () => {
  answers('large and small powers of e keep their digits', (x) => cas.approximate(x).text, [
    ['1/e^(-100)', '2.68811714181614e43'],
    ['ln(e^(-100))', '-100'],
    ['log_2(e^(-90))', '-129.842553680007'],
    ['e^(-80) e^(80)', '1'],
    ['sqrt(10^(-50))', '1e-25'],
    ['sin(10^30)', '-0.0901169019121381'],
    ['sin(10^300)', '-0.985750425160377'],
    ['ln(1 + 10^(-60))', '1e-60'],
    ['(1 + 1/10^30)^(10^30)', '2.71828182845905'],
    ['(1 - 10^(-30))^(10^20)', '0.9999999999'],
    ['pi^(-1000000000)', '0'],
  ]);
  answers('a value that is a whole number, or 0, is not taken for the one beside it', (x) => cas.approximate(x).text, [
    ['floor(sqrt(2)^2)', '2'],
    ['2^floor(sqrt(2)^2)', '4'],
    ['floor(log_10(1000))', '3'],
    ['sin(pi) * 10^50', '0'],
    ['sqrt(sin(pi))', '0'],
    ['arcsin(sin(pi/2))', '1.5707963267949'],
    ['arccosh(sqrt(2)^2/2)', '0'],
  ]);
  refusals('no value is no value', (x) => cas.approximate(x), [
    ['tan(pi/2)', 'division by zero'],
    ['1/(sqrt(2) sqrt(3) - sqrt(6))', 'division by zero'],
    ['ln(abs(cos(pi/2)))', 'not positive'],
    ['0^0', '0^0 is undefined'],
  ]);
  test('exact: only when nothing was rounded, and nothing taken for 0', () => {
    for (const x of ['1/8', 'floor(pi)', 'round(pi, 2)', '1/10^50']) equal(cas.approximate(x).exact, true, x);
    for (const x of ['1/3', 'sqrt(10^(-50))', 'floor(sqrt(2)^2)', 'sin(pi)', 'tan(pi/4) - 1', 'e^(-10^20)', 'e^(pi sqrt(163))']) {
      equal(cas.approximate(x).exact, false, x);
    }
  });
  test('the digits asked for, and no others, of a number close to a whole one', () => {
    equal(cas.approximate('e^(pi sqrt(163))', { digits: 40 }).text, '262537412640768743.9999999999992500725972');
  });
  answers('a number is 0 only when it is', (x, y) => cas.equivalent(x, y).equal, [
    ['10^(-26)', false, '0'],
    ['e^(-1000)', false, '0'],
    ['x', false, 'x + 10^(-21)'],
    ['|x + 1|', false, 'x + 1'],
    ['|x - 1000|', false, 'x - 1000'],
    ['ln(6)', true, 'ln(2) + ln(3)'],
    ['sqrt(3 + 2sqrt(2))', true, '1 + sqrt(2)'],
    ['sin(3x)', true, '3sin(x) - 4sin(x)^3'],
  ]);
  test('a base close to 1 is not 1 in a limit', () => {
    equal(cas.limit('(1 + 10^(-13))^x', 'x', '\\infty', { steps: false }).text, '∞');
  });
});

suite('integrals: every pole between the limits, and at them', () => {
  const between = (x, from, to) => cas.integrate(x, 'x', { from, to, steps: false }).text;
  refusals('a pole past the first period is found', between, [
    ['sec(x)^2', 'no value at x = 3π/2, between the limits', 'pi', '2pi'],
    ['tan(x)', 'no value at x = 3π/2, between the limits', 4, 5],
    ['tan(x)', 'no value at x = 3π/2, between the limits', 2, 5],
    ['csc(x)', 'no value at x = 2π, between the limits', 4, 7],
    ['cot(x)', 'no value at x = 2π, between the limits', 4, 7],
    ['sec(2x)^2', 'no value at x = 3π/4, between the limits', 1, 3],
    ['csc(x - 5)', 'between the limits', -1, 2],
    ['2x tan(x^2)', 'no value near x = 2.17', 2, 3],
    ['tan(10x)', 'no value at x = π/20, between the limits', 0, 100],
    ['sec(x)^2', 'no value at x = π/2, between the limits', 0, '\\infty'],
  ]);
  refusals('a pole at a limit: the integral diverges', between, [
    ['tan(x)', 'diverges: as x → π/2, -ln(|cos(x)|) goes to ∞', 0, 'pi/2'],
    ['sec(x)', 'diverges', 0, 'pi/2'],
    ['sec(x)^2', 'diverges: as x → π/2, tan(x) goes to ∞', 0, 'pi/2'],
    ['ln(x)/x', 'diverges', 0, 1],
    ['1/(x^2 - 1)', 'diverges', 1, 3],
  ]);
  answers('… or converges', between, [
    ['ln(x)', '-1', 0, 1],
    ['x ln(x)', '-1/4', 0, 1],
    ['1/sqrt(1 - x^2)', 'π', -1, 1],
    ['1/x^(2/3)', '6', 0, 8],
    ['cot(x)', '-ln(sqrt(2)/2)', 'pi/4', 'pi/2'],
    ['sin(x)^3 cos(x)^0', '4/3', '0', 'pi'],
    ['x^3 ln(x + 1)', '20ln(4) - 8/3', -1, 3],
    ['x^2 ln(1 - x)', '-11/18', 0, 1],
    ['cos(x) ln(sin(x))', '1', 'pi/2', 'pi'],
  ]);
});

suite('solving: absolute values and roots', () => {
  answers('true on part of the line: where', (x) => solved(x).text, [
    ['|x| = x', 'x ≥ 0'],
    ['|x| = -x', 'x ≤ 0'],
    ['|x - 1| = x - 1', 'x ≥ 1'],
    ['|2x - 4| = 2x - 4', 'x ≥ 2'],
    ['|x|/x = 1', 'x > 0'],
    ['sqrt(x^2) = x', 'x ≥ 0'],
    ['sqrt(x)^2 = x', 'x ≥ 0'],
    ['|x^2 - 1| = x^2 - 1', 'x ≤ -1 or x ≥ 1'],
    ['(|x| - x)(x + 3) = 0', 'x = -3 or x ≥ 0'],
    ['ln(x) = ln(x)', 'x > 0'],
    ['x/x = 1', 'true for every x except 0'],
    ['(x^2 - 1)/(x - 1) = x + 1', 'true for every x except 1'],
  ]);
  test('… with the pieces an inequality has, and a step that says how', () => {
    const r = cas.solve('|x| = x');
    equal(r.intervals, '[0, ∞)');
    equal(r.always, false);
    equal(r.result.s, 'x 0 ≥');
    deepEqual(r.pieces.map((p) => [p.lo?.s ?? null, p.hi, p.loClosed]), [['0', null, true]]);
    equal(r.steps.at(-1).id, 'solve.where');
    const every = solved('x/x = 1');
    equal(every.always, true);
    deepEqual(every.except.map((n) => n.s), ['0']);
  });
  answers('a number in front of the bars or the root', (x) => solved(x).text, [
    ['-|x| = x - 4', 'x = 2'],
    ['-2|2x + 5| - 2 = 4x + 6', 'x = -9/4'],
    ['x - 3sqrt(x) = 4', 'x = 16'],
    ['2sqrt(x) = x - 3', 'x = 9'],
    ['2|x - 3| = x', 'x = 2 or x = 6'],
  ]);
  test('… leaves nothing unsolved', () => {
    for (const x of ['2|x - 3| = x', '2sqrt(x) = x - 3']) equal(solved(x).unsolved.length, 0, x);
  });
  answers('a power with an even top has two roots', (x) => solved(x).text, [
    ['x^(2/3) = 4', 'x = -8 or x = 8'],
    ['x^(4/5) = 16', 'x = -32 or x = 32'],
    ['x^(-2/3) = 1/4', 'x = -8 or x = 8'],
    ['(x - 1)^(2/3) = 4', 'x = -7 or x = 9'],
    ['x^(3/5) = -8', 'x = -32'],
    ['x^(2/3) = -4', 'no solution'],
  ]);
  answers('a small number is not 0, a large answer is an answer', (x) => solved(x).text, [
    ['sqrt(x) = -10^(-13)', 'no solution'],
    ['|x| = -10^(-14)', 'no solution'],
    ['ln(3x) = -200', 'x = 1/(3e^200)'],
    ['ln(x) = 10^6', 'x = e^1000000'],
    ['x + f(2) = 3', 'x = -f(2) + 3'],
  ]);
});

suite('solving: inequalities', () => {
  answers('absolute values and roots', (x) => solved(x).text, [
    ['|x| > x', 'x < 0'],
    ['|x| <= x', 'x ≥ 0'],
    ['|x - 1| <= x - 1', 'x ≥ 1'],
    ['|x + 2| - x <= 2', 'x ≥ -2'],
    ['sqrt(x)^2 > -1', 'x ≥ 0'],
    ['x/x > 0', 'x < 0 or x > 0'],
    ['(x + 4)^(2/3) >= 5', 'x ≤ -5sqrt(5) - 4 or x ≥ 5sqrt(5) - 4'],
    ['|x| + 10^(-16) <= 0', 'no solution'],
    ['(x - 1)(x - 1 - 10^(-13)) < 0', '1 < x < 10000000000001/10000000000000'],
    ['x^2 + 10^(-40) > 0', 'true for every x'],
  ]);
  answers('an end is in when the inequality holds at it, and only then', (x) => solved(x).intervals, [
    ['x ln(x) >= 0', '[1, ∞)'],
    ['x ln(x) <= 0', '(0, 1]'],
    ['x/ln(x) >= 0', '(1, ∞)'],
    ['sqrt(x^2 - 6x - 4) <= 1/2', '[-sqrt(53)/2 + 3, -sqrt(13) + 3] ∪ [sqrt(13) + 3, sqrt(53)/2 + 3]'],
    ['(x^2 - 2x - 3)/(-x^2 + 6x + 6) > 0', '(-1, -sqrt(15) + 3) ∪ (3, sqrt(15) + 3)'],
  ]);
  answers('a tangent changes sign at its poles too', (x, lo, hi) => solved(x, { interval: [lo, hi] }).intervals, [
    ['tan(x) > 1', '(π/4, π/2) ∪ (5π/4, 3π/2)', '0', '2pi'],
    ['tan(x) < 0', '(π/2, π)', '0', 'pi'],
    ['1/cos(x) > 2', '(π/3, π/2) ∪ (3π/2, 5π/3)', '0', '2pi'],
    ['1/sin(x) > 0', '(0, π)', '0', '2pi'],
  ]);
});

suite('solving: answers that repeat', () => {
  const within = (x, lo, hi) => solved(x, { interval: [lo, hi] }).text;
  answers('on an interval: every repeat, each checked', within, [
    ['x sin(x) = 0', 'x = 0 or x = π or x = 2π', '0', '7'],
    ['sin(pi x) = 0', 'x = 0 or x = 1 or x = 2 or x = 3 or x = 4 or x = 5', '0', '5'],
    ['sin(cos(x)) = 0', 'x = π/2 or x = 3π/2', '0', '2pi'],
    ['sin(2x)/(1 + cos(x)) = 0', 'x = 0 or x = π/2 or x = 3π/2 or x = 2π', '0', '2pi'],
  ]);
  test('a list that may not be all of them says so', () => {
    const r = solved('sin(5cos(x)) = 0', { interval: ['0', '2pi'] });
    equal(r.text, 'x = arccos(π/5) or x = π/2 or x = 3π/2 or x = -arccos(π/5) + 2π');
    equal(r.unsolved.length, 1);
  });
  answers('a period only when every answer repeats by it', (x) => { const r = solved(x); return `${r.text}, ${r.period ? toText(r.period) : r.period}`; }, [
    ['sin(x) = 1/2', 'x = π/6 or x = 5π/6, 2π'],
    ['sin(pi x) = 0', 'x = 0 or x = 1, 2'],
    ['sin(cos(x)) = 0', 'x = -π/2 or x = π/2, 2π'],
    ['x sin(x) = 0', 'x = 0 or x = π, 2π'],
    ['(x - 1)sin(x) = 0', 'x = 0 or x = 1 or x = π, null'],
    ['sin(x)/(x - 6pi) = 0', 'x = 0 or x = π, null'],
    ['sqrt(x - 10)sin(x) = 0', 'x = 10 or x = 4π or x = 5π, null'],
    ['(1 - cos(x))/x = 0', 'x = 2π, null'],
    ['sin(x)/x = 0', 'x = π or x = 2π, null'],
    ['sin(1/x) = 0', 'x = 1/π, null'],
  ]);
  test('… and the step that looks past the first period', () => {
    const r = cas.solve('(1 - cos(x))/x = 0');
    assert(r.periodic, 'there are more');
    assert(r.steps.some((s) => s.id === 'solve.repeats' && /every 2π starting from 0/.test(s.explanation)), r.steps.map((s) => s.id).join());
  });
});

suite('solving: numbers when there is no exact way', () => {
  const near = (x) => solved(x, { approximate: true });
  test('each root once, to the last digit', () => {
    equal(near('sin(x) = x/3').text, 'x = -2.27886266007583 or x = 0 or x = 2.27886266007583');
    assert(near('tan(x) = x').text.includes('or x = 4.49340945790906 or'), 'the root is 4.493409457909064…, between two doubles');
    equal(near('x^5 + x = 10^(-6)').text, 'x = 0.000001');
    equal(near('x^5 + x = 10^(-20)').text, 'x = 1·10^(-20)');
  });
  test('a root of the squared equation that only comes near is not one of the equation', () => {
    equal(near('sqrt(x + 1) = x^3 - 2').text, 'x = 1.53134340430033');   // at 0.86 the sides are 1.364 and -1.364
    equal(near('8x^5 - 5sqrt(x) = 10^(-8)').text, 'x = 0.900824115749036');   // at 4·10^(-18) the left side is -10^(-8)
  });
  test('true all along an interval is not a list of points, and none found is not none', () => {
    for (const x of ['floor(x) = 2', 'e^x + x^2 = 0']) {
      const r = near(x);
      equal(r.solutions.length, 0, x);
      equal(r.unsolved.length, 1, x);
      assert(!/no solution/.test(r.text), `${x}: ${r.text}`);
    }
  });
});

suite('derivatives: a function whose inside is a number', () => {
  answers('arccos(x/x) is arccos(1)', (x) => cas.diff(x, 'x', { steps: false }).text, [
    ['-(arccos(x/x))', '0'],
    ['((x - x))^(1/2)', '0'],
    ['|x - x|^4', '0'],
  ]);
  refusals('… and one with no value anywhere has no derivative', (x) => cas.diff(x, 'x'), [['ln(x - x)', 'division by zero']]);
});

suite('limits: what took seconds', () => {
  test('a power of a sum of functions', () => {
    equal(quick('(x + sin(x) + 1)^10', () => cas.simplify('(x + sin(x) + 1)^10', { steps: false }).text, 5000), '(x + sin(x) + 1)^10');
    quick('a product squared', () => cas.simplify('(((cot(x)+(sqrt(3)-x)))*(((6+x))*((pi+x))))^2', { steps: false }), 8000);
  });
  test('a trig equation on an interval, a numeric root beside poles', () => {
    quick('cos(x) tan(3x) = 0', () => solved('cos(x) tan(3x) = 0', { interval: ['0', '2pi'] }));
    quick('tan(x) = x', () => solved('tan(x) = x', { approximate: true }));
  });
});

suite('yaml and text: round trips and readable output', () => {
  test('multiline text survives in lists, at the top level and in one-line lists', () => {
    for (const value of [['a\nb'], 'a\nb', { k: ['x\ny', 'z'] }, [{ id: 'r', explain: 'one\ntwo' }], { t: ['tab\there'] }, ['a, b', 'x]y', '{z}']]) {
      deepEqual(parseYaml(stringifyYaml(value)), value, JSON.stringify(value));
    }
    deepEqual(parseYaml('- |-\n  hand\n  written\n- plain\n'), ['hand\nwritten', 'plain']);
  });
  test('toText: no brackets an associative sum or product doesn\'t need; subscripts and groups as written', () => {
    const t = (p) => toText(parse(p));
    equal(t('a b c + +'), 'a + b + c');
    equal(t('a b c + -'), 'a - (b + c)');
    equal(t('a b neg +'), 'a + (-b)');
    equal(t('2 x y * *'), '2x·y');
    equal(t('x 1 _'), 'x_1');
    equal(t('1 2 2 []'), '[1, 2]');
    equal(t('0 1 2 (]'), '(0, 1]');
  });
});

suite('found while making the videos', () => {
  test('a derivative from its definition: the other letter stands for a number', () => {
    for (const [f, d] of [['(sin(x + h) - sin(x))/h', 'cos(x)'], ['(ln(x + h) - ln(x))/h', '1/x'], ['(e^(x + h) - e^x)/h', 'e^x'], ['(sqrt(x + h) - sqrt(x))/h', '1/(2sqrt(x))']]) {
      assert(cas.equivalent(cas.limit(f, 'h', '0').result, d), f);
    }
  });
  test('divided by the highest power: nothing is left over 1', () => {
    for (const step of cas.limit('(x + sin(x))/x', 'x', 'infinity').steps) assert(!/ 1 \/$/.test(step.to), step.to);
  });
  test('a percentage is a number', () => {
    equal(cas.simplify('20% of 50').text, '10');
    equal(cas.simplify('100/20% of 50').text, '10');
    equal(cas.simplify('12.5%').text, '1/8');
    equal(cas.solve('15% of x = 45', 'x').text, 'x = 300');
    equal(cas.approximate('20% + 1').text, '1.2');
    equal(parse('20%').value, 0.2);
  });
});

// 0/0 worked by algebra before L'Hôpital's rule (src/cas/quotients.js): the moves, the answer, and every line equal to
// the one given near the point (a letter beside the variable is a number there)
suite('0/0 by algebra: the derivative from its definition, roots, fractions', () => {
  const LETTERS = { x: 1.3, a: 0.7, b: 2.1 };
  const works = (f, v, to, want, ids) => test(`lim ${v}→${to} ${f} = ${want}: ${ids.join(', ')}`, () => {
    const r = cas.limit(f, v, to);
    equal(r.text, want);
    equal(r.steps.map((s) => s.id.replace('limit.', '')).join(', '), ids.join(', '));
    const at = Number(cas.approximate(to.replace(/^a$/, String(LETTERS.a))).text) + 1e-3;
    const letters = { ...LETTERS, [v]: at };
    const given = numberAt(cas.node(f), letters);
    for (const s of r.steps) {
      assert(!/\{/.test(s.explanation), s.explanation);
      if (/known|lhopital/.test(s.id)) continue;   // the value, or the limit of something else: not another way of writing it
      const here = numberAt(parse(s.to), letters);
      assert(Math.abs(here - given) < 1e-7 * Math.max(1, Math.abs(given)), `${f}: ${s.id} gives ${here}, not ${given}`);
    }
  });
  works('((x + h)^2 - x^2)/h', 'h', '0', '2x', ['expand', 'cancel']);
  works('((x + h)^3 - 2(x + h) - (x^3 - 2x))/h', 'h', '0', '3x^2 - 2', ['expand', 'cancel']);
  works('((2 + h)^2 - 4)/h', 'h', '0', '4', ['expand', 'cancel']);
  works('(a (x + h)^2 + b (x + h) - a x^2 - b x)/h', 'h', '0', '2a·x + b', ['expand', 'cancel']);
  works('(1/(x + h) - 1/x)/h', 'h', '0', '-1/x^2', ['one-fraction', 'cancel']);
  works('((x + h)/(x + h + 1) - x/(x + 1))/h', 'h', '0', '1/(x + 1)^2', ['one-fraction', 'cancel']);
  works('((x + h - 1)/(x + h)^2 - (x - 1)/x^2)/h', 'h', '0', '-(x - 2)/x^3', ['one-fraction', 'cancel']);
  works('(1/x - 1/2)/(x - 2)', 'x', '2', '-1/4', ['one-fraction', 'cancel']);
  works('(sqrt(x + h) - sqrt(x))/h', 'h', '0', '1/(2sqrt(x))', ['conjugate', 'cancel']);
  works('(sqrt(x + 1) - 1)/x', 'x', '0', '1/2', ['conjugate', 'cancel']);
  works('(x - 4)/(sqrt(x) - 2)', 'x', '4', '4', ['conjugate', 'cancel']);
  works('x/(sqrt(1 + x) - sqrt(1 - x))', 'x', '0', '1', ['conjugate', 'cancel']);
  works('(sin(x + h) - sin(x))/h', 'h', '0', 'cos(x)', ['angle-sum', 'group', 'known']);
  works('(cos(2(x + h)) - cos(2x))/h', 'h', '0', '-2sin(2x)', ['angle-sum', 'group', 'known']);
  works('(e^(x + h) - e^x)/h', 'h', '0', 'e^x', ['power-sum', 'group', 'known']);
  works('(2^(x + h) - 2^x)/h', 'h', '0', '2^x·ln(2)', ['power-sum', 'group', 'known']);
  // sums keep the order they were typed in, on every line
  test('a limit by algebra keeps √(x + h) as it was typed', () => {
    const lines = (f) => cas.limit(f, 'h', '0').steps.map((s) => s.to);
    const root = lines('(sqrt(x + h) - sqrt(x))/h');
    assert(root[0].includes('x h + sqrt x sqrt +'), root[0]);
    assert(root[1].includes('x h + sqrt x sqrt +'), root[1]);
    assert(lines('(1/(x + h) - 1/x)/h').slice(0, 2).every((s) => s.includes('x h +') && !s.includes('h x +')), lines('(1/(x + h) - 1/x)/h').join(' | '));
  });
  works('(e^(-(x + h)) - e^(-x))/h', 'h', '0', '-e^(-x)', ['power-sum', 'group', 'known']);
  works('(ln(x + h) - ln(x))/h', 'h', '0', '1/x', ['combine-logs', 'group', 'known']);
  // a common factor there already is canceled at once, and what no algebra here undoes keeps L'Hôpital's rule
  works('(x^2 - 4)/(x - 2)', 'x', '2', '4', ['cancel']);
  works('(x^3 - a^3)/(x - a)', 'x', 'a', '3a^2', ['cancel']);
  works('sin(x)/x', 'x', '0', '1', ['lhopital']);
  works('(1 - cos(x))/x', 'x', '0', '0', ['lhopital']);
});
