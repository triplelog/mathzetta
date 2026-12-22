// Ways into an equation (src/cas/equations.js): every answer is put back in the equation, and the line is scanned
// for a solution that was missed; the steps must read on, each from where the one before ended.

import { suite, test, equal, assert } from './harness.js';
import { parse as mz } from 'mathzetta';
import { createCAS } from '../src/cas/index.js';
import { numberAt } from '../src/cas/kernels.js';

const cas = createCAS({ read: (t) => mz(t) });

/** Solutions of l = r between lo and hi, where l - r changes sign (not where it jumps). */
function scanned([l, r], lo, hi) {
  const f = (x) => numberAt(l, { x }) - numberAt(r, { x });
  const out = [];
  const n = 4000;
  let [a, fa] = [lo, f(lo)];
  for (let i = 1; i <= n; i++) {
    const b = lo + ((hi - lo) * (i + 0.137)) / (n + 0.5);
    const fb = f(b);
    if (Number.isFinite(fa) && Number.isFinite(fb) && fa * fb < 0) {
      let [p, q, fp] = [a, b, fa];
      for (let k = 0; k < 60; k++) { const m = (p + q) / 2; const fm = f(m); if (fm * fp > 0) [p, fp] = [m, fm]; else q = m; }
      if (Math.abs(f((p + q) / 2)) < 1e-6 * (1 + Math.abs(fa) + Math.abs(fb))) out.push((p + q) / 2);
    }
    [a, fa] = [b, fb];
  }
  return out;
}

function solved(equation, options = {}) {
  const r = cas.solve(equation, 'x', options);
  let line = null;
  for (const s of r.steps) {
    if (line !== null) equal(s.from, line, `${equation}: "${s.name}" starts where the step before ended`);
    line = s.to;
    assert(s.explanation && !/\{[^ ]|undefined/.test(s.explanation), `${equation}: ${s.id} says "${s.explanation}"`);
  }
  if (r.result && line !== null) equal(line, r.result.s, `${equation}: the last line is the answer`);
  return r;
}

/** The answers as text; each one solves it, and no other is between lo and hi. */
function checked(equation, want, { interval, lo = -30, hi = 30 } = {}) {
  const r = solved(equation, interval ? { interval } : {});
  equal(r.text, want);
  const sides = cas.node(equation).args;
  const at = r.solutions.map((n) => numberAt(n, {}));
  for (const x of at) {
    const [a, b] = sides.map((n) => numberAt(n, { x }));
    assert(Math.abs(a - b) < 1e-7 * (1 + Math.abs(a)), `${equation}: at ${x} the sides are ${a} and ${b}`);
  }
  if (interval) [lo, hi] = interval.map((t) => numberAt(cas.node(t), {}));
  for (const x of scanned(sides, lo, hi)) assert(at.some((y) => Math.abs(x - y) < 1e-5 * (1 + Math.abs(x))), `${equation}: ${x} is a solution too, not in ${r.text}`);
}

const table = (name, rows, options) => suite(name, () => {
  for (const [equation, want, more] of rows) test(`${equation}: ${want}`, () => checked(equation, want, { ...options, ...more }));
});
const ids = (equation, options) => solved(equation, options).steps.map((s) => s.id);
const TURN = { interval: ['0', '2pi'] };

table('equations with exponentials', [
  ['9^x - 4*3^x = 45', 'x = 2'],
  ['4^x = 8^(x - 1)', 'x = 3'],
  ['2^(x^2) = 16^(x - 1)', 'x = 2'],
  ['(1/3)^x = 27^(x + 2)', 'x = -3/2'],
  ['3^(x + 2) + 3^x = 30', 'x = 1'],
  ['5^x + 5^(1 - x) = 6', 'x = 0 or x = 1'],
  ['3e^x + 4e^(-x) = 13', 'x = ln(1/3) or x = ln(4)'],
  ['7^x = 2^(x + 3)', 'x = 3ln(2)/ln(7/2)'],
  ['x^(ln(x)) = e^9', 'x = 1/e^3 or x = e^3'],
  ['4^x + 6^x = 2*9^x', 'x = 0'],
  ['e^(3x) - 7e^x + 6 = 0', 'x = 0 or x = ln(2)'],
  ['2^x = -3', 'no solution'],
]);

table('equations with logarithms', [
  ['ln(x) + ln(x + 3) = ln(10)', 'x = 2'],
  ['log_2(x) + log_2(x - 6) = 4', 'x = 8'],
  ['ln(x + 5) - ln(x) = 2ln(2)', 'x = 5/3'],
  ['log_3(x) + log_9(x) = 3', 'x = 9'],
  ['2ln(x) = ln(3x + 10)', 'x = 5'],
  ['ln(x)^2 = ln(x^5) - 6', 'x = e^2 or x = e^3'],
  ['log_2(x)^2 - 5log_2(x) + 6 = 0', 'x = 4 or x = 8'],
], { lo: 0.001, hi: 40 });

table('equations with roots and absolute values', [
  ['sqrt(x + 12) - sqrt(x) = 2', 'x = 4'],
  ['sqrt(2x + 5) + sqrt(x + 6) = 6', 'x = -12sqrt(79) + 109'],
  ['sqrt(x + 1) = sqrt(x - 4) + 1', 'x = 8'],
  ['x^(2/3) - 5x^(1/3) + 6 = 0', 'x = 8 or x = 27'],
  ['x^4 - 2x^3 + x = 1', 'x = -sqrt(2sqrt(5) + 3)/2 + 1/2 or x = sqrt(2sqrt(5) + 3)/2 + 1/2'],
  ['x - 7sqrt(x) + 10 = 0', 'x = 4 or x = 25'],
  ['|x - 4| + |x + 1| = 9', 'x = -3 or x = 6'],
  ['|2x - 3| = |x + 6|', 'x = -1 or x = 9'],
  ['|x^2 - 6x| = 9', 'x = -3sqrt(2) + 3 or x = 3 or x = 3sqrt(2) + 3'],
  ['|x - 1| + |x + 1| = 1', 'no solution'],
]);

table('trigonometric equations, one turn', [
  ['sin(2x) = sin(x)', 'x = 0 or x = π/3 or x = π or x = 5π/3 or x = 2π'],
  ['cos(2x) + 3sin(x) = 2', 'x = π/6 or x = π/2 or x = 5π/6'],
  ['sin(x) - cos(x) = 1', 'x = π/2 or x = π'],
  ['sec(x)^2 = tan(x) + 1', 'x = 0 or x = π/4 or x = π or x = 5π/4 or x = 2π'],
  ['tan(x) - 3cot(x) = 0', 'x = π/3 or x = 2π/3 or x = 4π/3 or x = 5π/3'],
  ['sin(3x) + sin(x) = 0', 'x = 0 or x = π/2 or x = π or x = 3π/2 or x = 2π'],
  ['sin(x) cos(x) = 1/4', 'x = π/12 or x = 5π/12 or x = 13π/12 or x = 17π/12'],
  ['sin(x)^2 + sin(x) cos(x) - 2cos(x)^2 = 0', 'x = π/4 or x = -arctan(2) + π or x = 5π/4 or x = -arctan(2) + 2π'],
  ['sin(x)^2 + 2sin(x) cos(x) - cos(x)^2 = 1', 'x = π/4 or x = π/2 or x = 5π/4 or x = 3π/2'],
  ['4sin(x)^2 = 3', 'x = π/3 or x = 2π/3 or x = 4π/3 or x = 5π/3'],
  ['csc(x) = 2', 'x = π/6 or x = 5π/6'],
  ['cos(x)^2 = 4', 'no solution'],
], TURN);

suite('equations: which way in, and what it says', () => {
  const uses = (equation, id, options) => test(`${equation}: ${id}`, () => assert(ids(equation, options).includes(id), ids(equation, options).join(' ')));
  uses('2^(3x) = 4^(x + 5)', 'solve.equal-exponents');
  uses('6^x = 11^(x - 2)', 'solve.take-logs');
  uses('ln(x) - ln(2) = ln(x - 4)', 'solve.same-log');
  uses('log_5(x) + log_25(x) = 1', 'solve.change-base');
  uses('sqrt(x + 9) = sqrt(x) + 1', 'solve.square');
  uses('|3x| = |x - 8|', 'solve.abs-equal');
  uses('cos(5x) = cos(x)', 'solve.sum-to-product');
  uses('2sin(x) + 2cos(x) = 1', 'solve.one-sine');
  uses('x^4 - 6x^3 + 7x^2 + 6x - 1 = 0', 'solve.substitute');
  uses('2cos(x)^2 + 3sin(x) cos(x) = 1', 'solve.over-cosine');
  uses('arcsin(x) - arccos(x) = pi/6', 'solve.inverse-identity');

  test('a value the function never takes: said at once, not undone and rejected', () => {
    for (const [equation, says] of [['3sin(x) = 5', 'sin(x) is never above 1 or below -1, so there is no solution here.'],
      ['sec(x) = 1/2', 'sec(x) is never between -1 and 1, so there is no solution here.'],
      ['|x + 2| = -3', '|x + 2| is never negative, so there is no solution here.'],
      ['e^(x + 1) = -2', 'e^(x + 1) is always positive, so there is no solution here.']]) {
      const r = solved(equation);
      equal(r.text, 'no solution');
      equal(r.steps.at(-1).explanation, says);
    }
  });
  test('a branch with no solution leaves the line, the others stay on it', () => {
    const r = solved('(x^2 + 3) (x - 5) = 0');
    equal(r.steps.at(-1).to, 'x 5 =');
    equal(solved('cos(x)^2 = 3cos(x)', TURN).text, 'x = π/2 or x = 3π/2');
  });
  test('a square on the line, -(x - 1)²/4 = 0, is solved where it stands', () => {
    equal(solved('x^3 - 4x^2 + 5x - 2 = 0').text, 'x = 1 or x = 2');
    equal(solved('x + 1 = 2sqrt(x)').text, 'x = 1');
  });
  test('an answer is worked out before it is rejected', () => {
    const steps = solved('1/sin(x) = cot(x)').steps.filter((s) => s.id === 'solve.reject');
    assert(steps.length && steps.every((s) => !/arccos/.test(s.explanation)), steps.map((s) => s.explanation).join(' '));
  });
  test('other letters: only a way that adds no answers', () => {
    equal(solved('4^x + a*2^x = 0').text, 'x = log(2, -a)');
    equal(solved('x^2 + a x = 0').text, 'x = 0 or x = -a');
    equal(cas.solve('sqrt(x + a) = sqrt(x) + b', 'x', {}).unsolved.length, 1);
  });
});

suite('equations: a coefficient, or what is left, that is 0 without looking it', () => {
  for (const equation of ['x + ln(6) = x + ln(2) + ln(3)', 'x + sin(a)^2 + cos(a)^2 = x + 1', '(ln(6) - ln(2) - ln(3))*x = 0']) test(equation, () => {
    const r = cas.solve(equation, 'x');
    assert(r.always, `${equation}: ${r.text}`);
  });
  test('x + ln(6) = x + ln(5)', () => equal(cas.solve('x + ln(6) = x + ln(5)').text, 'no solution'));
  test('(sin(1)^2 + cos(1)^2 - 1)x^2 + 2x = 4', () => equal(cas.solve('(sin(1)^2 + cos(1)^2 - 1)x^2 + 2x = 4').text, 'x = 2'));
  test('x(3 - x) - 3x = 0 says how -x^2 = 0 is solved', () => {
    const r = solved('x(3 - x) - 3x = 0');
    equal(r.text, 'x = 0');
    assert(r.steps.some((s) => s.id === 'solve.expand') && r.steps.some((s) => s.id === 'iso-square'), r.steps.map((s) => s.id).join());
  });
});

suite('equations: are these all the solutions? (complete)', () => {
  const at = (equation, options) => { const r = solved(equation, options); return [r.text, r.complete]; };
  const row = (equation, options, text, complete) => test(`${equation} ${options ? JSON.stringify(options) : ''}: ${complete}`, () => {
    const got = at(equation, options);
    equal(got[0], text);
    equal(got[1], complete);
  });
  row('x^2 = 5x', undefined, 'x = 0 or x = 5', true);
  row('sin(x) = 1/2', undefined, 'x = π/6 or x = 5π/6', true);
  test('answers with different periods are listed over one they share', () => {
    for (const [eq, want, every] of [
      ['sin(2x) = sin(3x)', 'x = -3π/5 or x = -π/5 or x = 0 or x = π/5 or x = 3π/5 or x = π', '2π'],
      ['sin(x) = sin(3x)', 'x = -π/4 or x = 0 or x = π/4', 'π'],
      ['sin(2x) sin(3x) = 0', 'x = -π/3 or x = 0 or x = π/3 or x = π/2', 'π'],
      ['sin(pi x) cos(2pi x) = 0', 'x = -1/4 or x = 0 or x = 1/4', '1'],
      // 0 is an answer of both factors, every 2π of one and every 4π/3 of the other
      ['(cos(x) - 1)(cos(3x/2) - 1) = 0', 'x = -4π/3 or x = 0 or x = 4π/3 or x = 2π', '4π'],
      ['sin(x) (x - 1) = 0', 'x = 0 or x = 1 or x = π', null],
    ]) {
      const r = cas.solve(eq, 'x');
      equal(r.text, want, eq);
      equal(r.period && cas.format(r.period), every, eq);
      if (every) equal(r.steps.at(-1).id, 'solve.one-period', eq);
      assert(r.steps.every((s, i) => i === 0 || s.from === r.steps[i - 1].to) && r.steps.at(-1).to === r.result.s, eq);
    }
  });
  row('x = cos(x)', undefined, 'no exact solution found for x', false);
  row('x = cos(x)', { approximate: true }, 'x = 0.739085133215161', false);
  row('x^3 - 3x = 1', undefined, 'no exact solution found for x', false);
  row('x^3 - 3x = 1', { approximate: true }, 'x = -1.53208888623796 or x = -0.347296355333861 or x = 1.87938524157182', true);
  row('x^3 - 3x = 1', { approximate: 25 }, 'x = -1.532088886237956070404785 or x = -0.3472963553338606977034333 or x = 1.879385241571816768108219', true);
  row('x^3 - 900000x + 2 = 0', { approximate: 8 }, 'x = -948.6833 or x = 0.0000022222222 or x = 948.6833', true);
  row('x^4 + x + 1 = 0', undefined, 'no solution', true);
  row('(x - 2) (e^x - x - 3) = 0', { approximate: true }, 'x = -2.94753090254229 or x = 1.50524149579288 or x = 2', false);
  row('x = cos(x)', { approximate: 4 }, 'x = 0.7391', false);
  row('sin(x)^3 - 3sin(x) + 1 = 0', { approximate: 6 }, 'x = 0.354686 or x = 2.78691', true);
  test('no real zero: said why', () => equal(solved('x^4 + x + 1 = 0').steps.at(-1).explanation, "The left side is 0 for no real x: Sturm's theorem counts the real zeros of a polynomial, and there are none here."));
  test('an inequality with such a polynomial is charted', () => equal(cas.solve('x^4 + x + 1 > 0', 'x').text, 'true for every x'));
  test('inequalities and equations true along a stretch', () => {
    equal(cas.solve('x^2 > 4', 'x').complete, true);
    equal(cas.solve('|x| = x', 'x').complete, true);
    equal(cas.solve('sin(x) > 0', 'x').complete, false);
  });
});
