// Factoring in several letters (src/cas/multi.js) and the shapes simplify() chooses from (src/cas/shapes.js): each
// answer is compared with what was given at points of both signs, and the steps read on.

import { suite, test, equal, assert } from './harness.js';
import { parse as mz } from 'mathzetta';
import { createCAS } from '../src/cas/index.js';
import { numberAt } from '../src/cas/kernels.js';
import { parse as readPostfix } from '../src/index.js';

const cas = createCAS({ read: (t) => mz(t) });
const POINTS = [[0.37, 1.31, 0.83, 2.6], [1.13, 0.42, -1.2, 0.7], [1.9, -2.2, 0.4, -1.1], [3.3, 0.71, 2.9, 1.7], [-0.61, 1.43, 1.1, -0.3], [-2.4, -0.77, -0.9, 0.2]];

function same(how, input, want, id = null) {
  const r = cas[how](input);
  equal(r.text, want);
  const given = cas.node(input);
  let seen = 0;
  for (const [x, y, a, b] of POINTS) {
    const [p, q] = [given, r.result].map((n) => numberAt(n, { x, y, a, b, c: 1.9, n: 6 }));
    if (!Number.isFinite(p)) continue;
    seen++;
    assert(Math.abs(p - q) < 1e-8 * Math.max(1, Math.abs(p)), `${how} ${input} = ${r.text}: ${q}, not ${p}, at x = ${x}, y = ${y}`);
  }
  assert(seen || /!/.test(input), `${how} ${input}: no point to check`);
  let line = null;
  for (const s of r.steps) {
    if (line !== null) equal(s.from, line, `${input}: "${s.name}" starts where the step before ended`);
    line = s.to;
    assert(s.explanation && !/\{[^ ]|undefined/.test(s.explanation), `${input}: ${s.id} says "${s.explanation}"`);
  }
  if (id) assert(r.steps.some((s) => s.id === id), `${input}: ${id} is not among ${r.steps.map((s) => s.id)}`);
  return r;
}
const table = (name, how, rows) => suite(name, () => {
  for (const [input, want, id] of rows) test(`${how} ${input} → ${want}`, () => same(how, input, want, id));
});

table('factor: one letter, factors with no rational root', 'factor', [
  ['x^4 + 3x^2 + 4', '(x^2 - x + 2)·(x^2 + x + 2)'],
  ['x^4 + 64', '(x^2 - 4x + 8)·(x^2 + 4x + 8)'],
  ['x^4 + 7x^2 + 10', '(x^2 + 2)·(x^2 + 5)'],
  ['x^6 - 64', '(x - 2)·(x + 2)·(x^2 - 2x + 4)·(x^2 + 2x + 4)'],
  ['2x^4 - 32', '2·(x - 2)·(x + 2)·(x^2 + 4)'],
  ['x^4 + 1', 'x^4 + 1'],
]);

table('factor: several letters', 'factor', [
  ['x^2 + 7x y + 12y^2', '(x + 3y)·(x + 4y)'],
  ['9x^2 - 24x y + 16y^2', '(3x - 4y)^2'],
  ['3a x + 2b x + 3a y + 2b y', '(3a + 2b)·(x + y)'],
  ['x y + 4x - 3y - 12', '(x - 3)·(y + 4)'],
  ['x^2 + 8x + 16 - y^2', '(x - y + 4)·(x + y + 4)'],
  ['x^2 y^2 - 3x y - 10', '(x·y + 2)·(x·y - 5)'],
  ['x^4 - 13x^2 y^2 + 36y^4', '(x - 2y)·(x + 2y)·(x - 3y)·(x + 3y)'],
  ['a^2 + b^2 + c^2 + 2a b + 2b c + 2a c', '(a + b + c)^2'],
  ['4(a + b)^2 - 2(a + b)c', '2·(a + b)·(2a + 2b - c)'],
  ['2x^2 + 5x y - 3y^2 - x + 11y - 6', '(2x - y + 3)·(x + 3y - 2)'],
  ['x^2 + y^2', 'x^2 + y^2'],
  ['x^2 + x y + y^2', 'x^2 + x·y + y^2'],
]);

table('factor: a polynomial in something else', 'factor', [
  ['e^(2x) - 9', '(e^x - 3)·(e^x + 3)'],
  ['e^(2x) + 2e^x - 8', '(e^x - 2)·(e^x + 4)'],
  ['2sin(x)^2 + sin(x) - 1', '(2sin(x) - 1)·(sin(x) + 1)'],
  ['x - 5sqrt(x) + 4', '(sqrt(x) - 1)·(sqrt(x) - 4)'],
  ['ln(x)^2 - 4ln(x) + 4', '(ln(x) - 2)^2'],
  ['9^x - 3^x - 6', '(3^x + 2)·(3^x - 3)'],
]);

suite('factor: how it was done', () => {
  const says = (input, explanation) => test(`${input}: ${explanation}`, () => equal(cas.factor(input).steps[0].explanation, explanation));
  says('a x + 2a + b x + 2b', 'Group the terms so each group shares the factor x + 2.');
  says('x^2 y^2 - 3x y - 10', 'Treat this as a quadratic in x: its discriminant is a perfect square, so it splits into two factors.');
  says('e^(2x) - 9', 'Treat this as a polynomial in e^x, and factor it.');
  says('6x y + 9y', 'Factor out 3y.');
  test('letters in the quadratic formula: a square under the root comes out', () => {
    equal(cas.solve('x^2 - (a + b) x + a b = 0', 'x').text, 'x = a or x = b');
    equal(cas.solve('x^2 + 4a x + 3a^2 = 0', 'x').text, 'x = -3a or x = -a');
  });
});

// each move on the way to the factors: what it is, and a line equal to the one given
suite('factor: the moves', () => {
  const moves = (input, ids, options) => test(`${input}: ${ids.join(', ')}`, () => {
    const r = cas.factor(input, options);
    equal(r.steps.map((s) => s.id).join(', '), ids.join(', '));
    const given = cas.node(input);
    for (const s of r.steps) for (const [x, y, a, b] of POINTS) {
      const [p, q] = [given, readPostfix(s.to)].map((n) => numberAt(n, { x, y, a, b }));
      if (Number.isFinite(p)) assert(Math.abs(p - q) < 1e-8 * Math.max(1, Math.abs(p)), `${input}: the line ${cas.format(readPostfix(s.to))} is not equal to it`);
    }
  });
  moves('x^2 - 5x + 6', ['factor.pair']);
  moves('x^2 - 9', ['factor.squares']);
  moves('4x^2 - 9y^2', ['factor.squares']);
  moves('sin(x)^2 - 1', ['factor.squares']);
  moves('x^2 + 6x + 9', ['factor.square']);
  moves('2x^2 + 4x + 2', ['factor.common', 'factor.square']);
  moves('6x^2 + 5x - 6', ['factor.split-middle', 'factor.grouping']);
  moves('12x^2 - 10x - 12', ['factor.common', 'factor.split-middle', 'factor.grouping']);
  moves('2x^4 - 7x^2 + 3', ['factor.split-middle', 'factor.grouping']);
  moves('x^3 + 8', ['factor.cubes-sum']);
  moves('27x^3 - 8', ['factor.cubes-difference']);
  moves('x^4 - 1', ['factor.squares', 'factor.squares']);
  moves('x^4 - 5x^2 + 4', ['factor.pair', 'factor.squares', 'factor.squares']);
  moves('x^3 + 2x^2 + 3x + 6', ['factor.grouping']);
  moves('x^3 - 6x^2 + 11x - 6', ['factor.root', 'factor.pair']);
  moves('-x^2 + 5x - 6', ['factor.common', 'factor.pair']);
  moves('x^2 + 5x y + 6y^2', ['factor.pair']);
  moves('(x^2 - 1)^2', ['factor.squares']);
  moves('(x^2 - 5x + 6)/(x + 1)', ['factor.pair']);
  // no move here fits: one step, as before
  moves('x^4 + 4', ['factor']);
  moves('x^2 + x - 1', []);
  // and a quick solution is one step
  moves('x^3 - 6x^2 + 11x - 6', ['factor'], { steps: 'brief' });
  const says = (input, explanation) => test(`${input}: ${explanation}`, () => equal(cas.factor(input).steps[0].explanation, explanation));
  says('x^2 - 5x + 6', 'Find two numbers that multiply to 6 and add to -5: -2 and -3.');
  says('x^4 - 5x^2 + 4', 'Treat this as a quadratic in x^2. Find two numbers that multiply to 4 and add to -5: -1 and -4.');
  says('9x^2 - 24x y + 16y^2', 'It is a perfect square: the squares of 3x and 4y, minus twice their product.');
  says('6x^2 + 5x - 6', 'The leading and constant coefficients multiply to -36. Split the middle term using -4 and 9, which multiply to -36 and add to 5.');
  says('x^3 - 6x^2 + 11x - 6', 'It equals 0 when x = 1, so x - 1 is a factor. Divide it out.');
  test('with other factors beside it, the part is named', () => {
    equal(cas.factor('2x^3 - 8x').steps[1].explanation, 'x^2 - 4 is a difference of squares: a² - b² = (a - b)·(a + b) with a = x and b = 2.');
  });
  test('solve says how it factored, a line for each move', () => {
    const r = cas.solve('x^3 - 6x^2 + 11x - 6 = 0', 'x');
    equal(r.steps.filter((s) => s.id === 'solve.factor').map((s) => `${s.explanation} ${cas.format(readPostfix(s.to))}`).join(' | '),
      'It equals 0 when x = 1, so x - 1 is a factor. Divide it out. (x - 1)·(x^2 - 5x + 6) = 0 | Find two numbers that multiply to 6 and add to -5: -2 and -3. (x - 1)·(x - 2)·(x - 3) = 0');
    equal(cas.solve('x^3 - 6x^2 + 11x - 6 = 0', 'x', { steps: 'brief' }).steps.filter((s) => s.id === 'solve.factor').length, 1);
  });
});

table('simplify: roots', 'simplify', [
  ['1/(2 + sqrt(3))', '-sqrt(3) + 2', 'simplify.rationalize'],
  ['1/(sqrt(5) - sqrt(3))', 'sqrt(3)/2 + sqrt(5)/2', 'simplify.rationalize'],
  ['(3 + sqrt(2))/(3 - sqrt(2))', '6sqrt(2)/7 + 11/7', 'simplify.rationalize'],
  ['x/(1 + sqrt(2))', 'x·(sqrt(2) - 1)', 'simplify.rationalize'],
  ['sqrt(5 + 2sqrt(6))', 'sqrt(2) + sqrt(3)', 'simplify.denest'],
  ['sqrt(7 - 4sqrt(3))', '-sqrt(3) + 2', 'simplify.denest'],
  ['sqrt(2 + sqrt(2))', 'sqrt(sqrt(2) + 2)'],
  ['sqrt(x^2 - 6x + 9)', '|x - 3|', 'simplify.root-of-square'],
  ['sqrt(x^6)', '|x|^3', 'sqrt-of-even-power'],
  ['sqrt(x^8)', 'x^4', 'sqrt-of-even-power'],
  ['(27x^6)^(1/3)', '3x^2', 'odd-root-of-power'],
  ['(16x^4)^(1/4)', '2|x|', 'even-root-of-power'],
  ['(x - 9)/(sqrt(x) - 3)', 'sqrt(x) + 3', 'simplify.cancel'],
]);

table('simplify: logarithms and exponentials', 'simplify', [
  ['ln(15) - ln(5)', 'ln(3)', 'simplify.logs'],
  ['2ln(3) + ln(2)', 'ln(18)', 'simplify.logs'],
  ['ln(27)/ln(3)', '3', 'simplify.logs'],
  ['log_6(4) + log_6(9)', '2', 'simplify.logs'],
  ['ln(x^3) - 3ln(x)', '0', 'simplify.logs'],
  ['ln(x y) - ln(x) - ln(y)', '0', 'simplify.logs'],
  ['ln(x^2)', 'ln(x^2)'],
  ['e^(ln(x) + 1)', 'e·x', 'exp-sum-ln'],
  ['e^(2ln(x) - ln(y))', 'x^2/y'],
  ['9^x/3^x', '3^x', 'simplify.one-base'],
  ['3^(x + 1) - 2*3^x', '3^x', 'simplify.one-base'],
  ['(e^(2x) - 4)/(e^x - 2)', 'e^x + 2', 'simplify.cancel'],
  ['ln(100)/(ln(2) + ln(5))', '2', 'simplify.logs'],
  ['ln(1/e^4)', '-4', 'ln-one-over-exp'],
  ['3ln(1/e)', '-3', 'ln-one-over-e'],
  ['e^(-ln(x))', '1/x', 'exp-minus-ln'],
  ['e^(ln(x)/2)', 'sqrt(x)', 'exp-part-of-ln'],
  ['e^(-ln(9)/2)', '1/3', 'exp-minus-part-of-ln'],
  ['e^(3ln(x)/2)', 'x^(3/2)', 'exp-fraction-of-ln'],
  ['log_9(3^x)', 'x/2', 'log-of-another-power'],
]);

table('simplify: factorials and trigonometry', 'simplify', [
  ['(n + 2)!/n!', '(n + 1)·(n + 2)', 'simplify.factorial'],
  ['n!/(n - 1)!', 'n', 'simplify.factorial'],
  ['csc(x)^2 - 1', 'cot(x)^2', 'simplify.trig'],
  ['sin(3x)/sin(x) - cos(3x)/cos(x)', '2', 'simplify.trig'],
]);
