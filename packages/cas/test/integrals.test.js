// Integration beyond the first rules (src/cas/methods.js): every antiderivative here is differentiated
// numerically and compared with its integrand, every definite one with a sum.

import { suite, test, equal, assert, deepEqual, throws } from './harness.js';
import { parse as mz } from 'mathzetta';
import { createCAS } from '../src/cas/index.js';
import { parse } from '../src/index.js';
import { numberAt, isAntiderivative, build } from '../src/cas/kernels.js';
import { factorOverQ } from '../src/cas/poly.js';
import { Q } from '../src/cas/form.js';

const cas = createCAS({ read: (t) => mz(t) });
const node = (t) => cas.node(t);
const table = (name, fn, rows) => suite(name, () => {
  for (const [input, want] of rows) test(`${input} → ${want}`, () => equal(fn(input), want));
});
const LETTERS = [{ a: 1.4, b: -0.8, c: 2.1, k: -1.3 }, { a: -1.7, b: 2.2, c: -0.6, k: 0.9 }];

/** The slope of ∫ f at points of both signs against f, for letters of either sign; and its steps read on. */
function checked(f) {
  const r = cas.integrate(f, 'x');
  const g = node(f);
  let points = 0;
  for (const letters of LETTERS) {
    for (const x of [-4.3, -2.7, -1.6, -0.9, -0.45, -0.12, 0.17, 0.33, 0.58, 0.81, 1.24, 1.9, 2.6, 3.4, 5.2]) {
      const at = (n, d = 0) => numberAt(n, { ...letters, x: x + d });
      const slope = (h) => (at(r.result, h) - at(r.result, -h)) / (2 * h);
      const [s1, s2] = [(4 * slope(5e-4) - slope(1e-3)) / 3, (4 * slope(2.5e-4) - slope(5e-4)) / 3];
      const want = at(g);
      if (!Number.isFinite(want) || !Number.isFinite(s2) || Math.abs(s1 - s2) > 1e-5 * Math.max(1, Math.abs(s2))) continue;
      points++;
      assert(Math.abs(s2 - want) < 1e-4 * Math.max(1, Math.abs(want)), `∫ ${f} = ${r.text}: slope ${s2}, not ${want}, at ${x}`);
    }
  }
  assert(points >= 4, `∫ ${f}: only ${points} points to check`);
  let line = null;
  for (const s of r.steps) {
    if (line !== null) equal(s.from, line, `∫ ${f}: "${s.name}" starts where the step before ended`);
    line = s.to;
    assert(s.explanation && !/[{}]|undefined/.test(s.explanation), `∫ ${f}: ${s.id} says "${s.explanation}"`);
  }
  return r;
}
const all = (...fs) => fs.forEach(checked);
const ids = (f) => cas.integrate(f, 'x').steps.map((s) => s.id);

table('integrals: the answers as written', (x) => cas.integrate(x, 'x', { steps: false }).text, [
  ['cos(3x)^4', '3x/8 + sin(12x)/96 + sin(6x)/12'],
  ['tan(x)^2', '-x + tan(x)'],
  ['tan(x)^4', 'tan(x)^3/3 + x - tan(x)'],
  ['sec(x)^4 tan(x)', 'sec(x)^4/4'],
  ['1/cos(x)', 'ln(|sec(x) + tan(x)|)'],
  ['csc(x)^2', '-cot(x)'],
  ['sin(x)^3/cos(x)^4', '-1/cos(x) + 1/(3cos(x)^3)'],
  ['1/(x^2 (x - 2))', 'ln(|x - 2|)/4 - ln(|x|)/4 + 1/(2x)'],
  ['1/(x^2 - 7)', 'sqrt(7)·ln(|(x - sqrt(7))/(x + sqrt(7))|)/14'],
  ['1/(x^2 + 9)^2', 'arctan(x/3)/54 + x/(18x^2 + 162)'],
  ['sqrt(x^2 + 7)', 'x·sqrt(x^2 + 7)/2 + 7ln(|x + sqrt(x^2 + 7)|)/2'],
  ['1/(x^2 sqrt(x^2 - 5))', 'sqrt(x^2 - 5)/(5x)'],
  ['1/(e^x + 3)', 'x/3 - ln(|e^x + 3|)/3'],
  ['cos(sqrt(x))', '2sqrt(x)·sin(sqrt(x)) + 2cos(sqrt(x))'],
  ['arcsin(3x)', 'x·arcsin(3x) + sqrt(-9x^2 + 1)/3'],
  ['cos(3 ln(x))', 'x·(cos(3ln(x)) + 3sin(3ln(x)))/10'],
  ['1/(1 - sin(x))', 'tan(x) + 1/cos(x)'],
  ['1/(1 + 4 sin(x)^2)', 'sqrt(5)·arctan(sqrt(5)·tan(x))/5'],
  ['|x|', 'x·|x|/2'],
  ['1/(x^2 + c^2)', 'arctan(x/c)/c'],
  ['1/sqrt(c^2 - x^2)', 'arcsin(x/|c|)'],
  ['tanh(3x)', 'ln(cosh(3x))/3'],
]);

suite('integrals: powers and products of trig functions', () => {
  test('even powers of sin and cos: power reduction', () => {
    all('sin(x)^6', 'cos(x)^8', 'sin(5x)^4', 'sin(x)^4 cos(x)^2', 'sin(2x)^2 cos(2x)^4');
    deepEqual(ids('sin(x)^4').slice(0, 2), ['integrate.power-reduction', 'integrate.multiple-angles']);
  });
  test('tan and sec, cot and csc', () => {
    all('tan(x)^3', 'tan(4x)^5', 'cot(x)^2', 'cot(x)^5', 'sec(x)^6', 'csc(x)^4', 'sec(x)^3 tan(x)^5', 'sec(x) tan(x)^4', 'csc(x)^2 cot(x)^4', 'csc(x)^3 cot(x)');
    // sec⁹ − 2 sec⁷ + sec⁵ is checked against numbers of its own size
    all('tan(x)^4 sec(x)^5');
  });
  test('one above the other, and both below', () => {
    all('sin(x)^2/cos(x)^3', 'cos(x)^4/sin(x)^2', 'sin(x)^5/cos(x)', 'cos(x)^3/sin(x)^5', '1/(sin(x) cos(x)^2)', '1/(sin(x)^3 cos(x)^3)', '1/cos(x)^5', 'sec(x)/sin(x)', 'tan(x)/cos(x)^3');
  });
  test('different angles, and a power or an exponential beside them', () => {
    all('sin(x) sin(3x) cos(5x)', 'cos(x)^2 sin(3x)', 'sin(x/2)^2 cos(x)', 'x sin(x) cos(2x)', 'e^(3x) cos(x)^2');
  });
  test('powers too high are refused', () => {
    throws(() => cas.integrate('sin(x)^120', 'x'));
    throws(() => cas.integrate('sin(x)^60 cos(x)^2', 'x'));
  });
});

suite('integrals: fractions of polynomials', () => {
  test('repeated and irrational factors, two quadratics', () => {
    all('(x + 4)/((x + 1)^2 (x^2 + 4))', '(2x - 5)/(x + 3)^4', '1/((x - 1)^3 (x + 1))', '(3x + 1)/(x^2 - 7)', '1/(x^2 - 4x + 1)', '1/((x^2 + 1)(x^2 + 5))', '(x^3 + 2)/(x^2 + 3)^2', '1/(x^2 + 2x + 6)^3');
  });
  test('degree four: with rational quadratic factors, with √2 in them, and in x² alone', () => {
    all('1/(x^4 + 4x^2 + 16)', '1/(x^4 + 16)', 'x^2/(x^4 + 1)', '(x^2 + 3)/(x^4 + x^2 + 9)', 'x/(x^4 + 9)', 'x^3/(x^4 - 3)', 'x^7/(1 + x^4)');
    equal(cas.integrate('x/(x^4 + 9)', 'x').text, 'arctan(x^2/3)/6');
    assert(ids('1/(x^4 + 16)').includes('integrate.two-quadratics'));
  });
  test('a long one: each fraction on its own, in one step', () => {
    assert(ids('1/((x - 1)^5 (x + 2)^5)').includes('integrate.each-fraction'));
    checked('1/((x - 1)^5 (x + 2)^5)');
  });
  test('factorOverQ: multiplicities, rational roots, quadratic factors, and what has none', () => {
    const factors = (...cs) => { const { lead, factors: fs } = factorOverQ(cs.map((c) => Q.of(c))); return `${lead}: ${fs.map((f) => `(${f.p.join(' ')})^${f.n}`).join(' ')}`; };
    equal(factors(64, 0, 0, 0, 1), '1: (8 -4 1)^1 (8 4 1)^1');
    equal(factors(0, 0, 12, -12, 3), '3: (0 1)^2 (-2 1)^2');
    equal(factors(1, 0, 0, 0, 1), '1: (1 0 0 0 1)^1');
    equal(factors(4, 0, 4, 0, 1), '1: (2 0 1)^2');
  });
});

suite('integrals: roots, exponentials, substitutions', () => {
  test('the root of a quadratic: sine, tangent and secant substitutions, for x of either sign', () => {
    all('x^2/sqrt(5 - x^2)', '(7 - x^2)^(3/2)', 'sqrt(3 - x^2)/x^2', '1/sqrt(x^2 + 7)', 'x^2 sqrt(x^2 + 2)', '1/(x sqrt(x^2 + 7))', '1/(2x^2 + 5)^(3/2)',
      'sqrt(x^2 - 5)', '1/sqrt(4x^2 - 3)', 'sqrt(x^2 - 3)/x', '1/(x sqrt(x^2 - 5))', 'x^2/sqrt(x^2 - 2)');
    for (const [f, id] of [['x^2 sqrt(6 - x^2)', 'trig'], ['1/sqrt(x^2 + 7)', 'tan'], ['sqrt(x^2 - 5)', 'sec']]) equal(ids(f)[0], `integrate.${id}-substitution`);
  });
  test('completing the square under the root', () => {
    all('sqrt(8 - 2x - x^2)', '1/sqrt(x^2 + 6x + 11)', 'x/sqrt(5 + 2x - x^2)', '1/sqrt(3x - x^2)', '1/(x sqrt(x^2 - 3x + 2))');
    equal(cas.integrate('sqrt(8 - 2x - x^2)', 'x').steps[0].explanation, 'Complete the square: -x^2 - 2x + 8 = -(x + 1)^2 + 9. Let u = x + 1, so du = dx.');
  });
  test('fractions in e^x or 2^x', () => {
    all('1/(e^x + 3)', 'e^(3x)/(e^x + 2)', '1/(e^x - 5e^(-x))', '(e^x - 4)/(e^x + 4)', '5^x/(5^x + 1)^2', '1/(4^x + 2^x)', 'e^x sqrt(9 - e^(2x))');
  });
  test('fractions in a root of ax + b, and functions of one', () => {
    all('1/(3 + sqrt(x))', 'sqrt(x)/(x + 9)', '1/(1 + x^(1/4))', 'x^(1/3)/(x + 1)', '1/(x sqrt(2x + 9))', 'x/(2 + sqrt(x + 1))', 'cos(sqrt(x))', 'e^(sqrt(3x + 1))', '1/(sqrt(x) + x^(1/3))');
  });
  test('u = xⁿ + b with a power of x left over; sec² with tan; sin 2x with sin² or cos²', () => {
    all('x^3 sqrt(4 + x^2)', 'x^5 e^(x^2)', 'x^5/sqrt(x^3 + 2)', 'sec(x)^2/(3 + tan(x))', 'sec(x)^2 e^(2 tan(x))', 'sin(2x)/(3 + cos(x)^2)', '(1 + cos(x))/(x + sin(x))', '(e^x - 1)/(e^x - x)');
  });
  test('fractions in sin and cos: the conjugate, t = tan x, t = tan(x/2)', () => {
    all('1/(1 + cos(2x))', 'cos(x)/(1 + cos(x))', '1/(4 + 5cos(x))', '1/(3 - sin(x))', '1/(sin(x) - 2cos(x))', '1/(9cos(x)^2 + sin(x)^2)', 'tan(x)/(1 + tan(x))', 'sin(2x)/(3 + sin(x) + cos(x))', 'sqrt(1 + sin(2x))', 'sqrt(1 - cos(x))');
    for (const [f, id] of [['1/(1 + cos(x))', 'conjugate'], ['1/(1 + 4 sin(x)^2)', 'tangent'], ['1/(4 + 5cos(x))', 'half-angle']]) equal(ids(f)[0], `integrate.${id}`);
  });
});

suite('integrals: by parts, |x| and letters', () => {
  test('powers of ln x, roots beside it, inverse functions', () => {
    all('x^4 ln(x)^2', 'ln(5x)^3', 'ln(x)/x^4', 'x^(2/3) ln(x)', 'ln(x + 3)/x^2', 'x arcsin(x)', 'x arccos(2x)', 'arcsin(x)^2', 'x^2 arctan(x)', 'arctan(sqrt(x))', 'sin(ln(x))', 'x cos(2 ln(x))');
  });
  test('a polynomial with a product or a power of trig functions', () => {
    all('x cos(x)^2', 'x e^(-x) cos(x)', 'x^2 e^x sin(2x)', 'x sec(x)^2', 'x tan(x)^2', 'x csc(x) cot(x)', '(x + 2) sin(x) cos(x)');
  });
  test('|ax + b|, and a polynomial beside it', () => all('|3x + 1|', 'x |x - 2|', 'x^2 |5 - x|', 'x^3 |x|', '(x^2 + 1) |2x - 3|'));
  test('letters of either sign', () => {
    all('1/(x^2 + c^2)', '1/(c^2 - x^2)', '1/(x^2 - 9c^2)', 'sqrt(c^2 - x^2)', 'sqrt(x^2 - b^2)', '1/sqrt(x^2 + b^2)', 'e^(k x) sin(3x)', 'e^(a x) cos(b x)');
  });
  test('hyperbolic functions', () => all('tanh(3x)', 'cosh(2x)^2', 'sinh(x)^2', '1/cosh(x)^2', 'x cosh(x)'));
});

suite('integrals: definite', () => {
  /** A sum with 4000 panels of Gauss's two points: good to 1e-6 with a corner or two in f. */
  const sum = (f, a, b) => { const [n, g] = [4000, node(f)]; const h = (b - a) / n; let s = 0; for (let i = 0; i < n; i++) for (const d of [-1, 1]) s += numberAt(g, { x: a + (i + 0.5 + d / (2 * Math.sqrt(3))) * h }); return (s * h) / 2; };
  const value = (f, from, to) => {
    const r = cas.integrate(f, 'x', { from, to });
    const [got, want] = [numberAt(r.result, {}), sum(f, numberAt(node(from), {}), numberAt(node(to), {}))];
    assert(Math.abs(got - want) < 1e-5 * Math.max(1, Math.abs(want)), `∫ ${f} from ${from} to ${to} = ${r.text} = ${got}, not ${want}`);
    return r;
  };
  test('an antiderivative that jumps where the integrand does not: each side on its own', () => {
    // F(b) − F(a) alone would say 0 for the first
    const r = value('1/(3 + cos(x))', '0', '2pi');
    equal(r.text, 'sqrt(2)·π/2');
    assert(r.steps.some((s) => s.id === 'integrate.jumps' && /x = π/.test(s.explanation)), r.steps.map((s) => s.id).join(', '));
    value('1/(3 + cos(x))', '-pi/2', '3pi');
    value('1/(3 + cos(x))', '2pi', '0');
    value('1/(1 + 4 sin(x)^2)', '0', '2pi');
  });
  test('|…| split where its inside changes sign', () => {
    const r = value('|x^2 - 3x|', '-1', '4');
    deepEqual(r.steps.map((s) => s.id), ['integrate.split-abs', 'integrate.piece', 'integrate.piece', 'integrate.piece', 'normal']);
    value('|cos(x)|', '0', '3pi');
    value('|cos(x)|', '3pi', '0');
    value('e^x |x|', '-1', '1');
    value('|x - 2|', '0', '5');
  });
  test('the new antiderivatives between limits', () => {
    for (const [f, a, b] of [['sin(x)^4', '0', 'pi/2'], ['1/(x^2 + 9)^2', '0', '3'], ['sqrt(x^2 + 7)', '-1', '3'], ['1/(x^2 (x + 2))', '1', '4'], ['x^2 sqrt(4 - x^2)', '0', '1'], ['1/(e^x + 3)', '0', 'ln(3)'], ['1/(3 + sqrt(x))', '1', '4'], ['ln(x)^2', '1', 'e'], ['1/(x^4 + 16)', '-2', '2']]) value(f, a, b);
  });
  test('across a pole it is still refused', () => {
    throws(() => cas.integrate('1/(1 + cos(x))', 'x', { from: '0', to: '2pi' }));
    throws(() => cas.integrate('1/(x^2 - 7)', 'x', { from: '0', to: '4' }));
    throws(() => cas.integrate('tan(x)^2', 'x', { from: '0', to: 'pi' }));
  });
});

suite('integrals: what a method finds is held to numbers', () => {
  const F = (text) => cas.normal(text);
  test('isAntiderivative: right up to a constant, wrong in a sign, a branch or a letter\'s sign', () => {
    assert(isAntiderivative(F('ln(|x|) + 3'), F('1/x'), 'x'));
    assert(!isAntiderivative(F('ln(x^2)'), F('1/x'), 'x'));
    // right for x > 0 only
    assert(!isAntiderivative(F('x^2/2'), F('|x|'), 'x'));
    // right for a > 0 only
    assert(!isAntiderivative(F('arcsin(x/a)'), F('1/sqrt(a^2 - x^2)'), 'x'));
    assert(isAntiderivative(F('arcsin(x/|a|)'), F('1/sqrt(a^2 - x^2)'), 'x'));
    // a function it has no numbers for cannot be vouched for
    assert(!isAntiderivative(node('x + g(x)'), node('1 + h(x)'), 'x'));
  });
  test('build: a node from postfix with named parts', () => {
    equal(build('c x * n ^', { c: 3, x: parse('y'), n: Q.HALF }).s, '3 y * 1 2 / ^');
  });
  test('no elementary answer, or none here: refused, and soon', () => {
    for (const f of ['x tan(x)', 'x/sin(x)', 'x^2/(e^x + 1)', 'ln(sin(x))', 'e^x ln(x)', 'sin(x)/(x^2 + 1)', 'sqrt(x^3 + x)', 'sqrt(sin(x))', '1/(x^3 + x + 1)', 'e^x tan(x)', 'arctan(x)^2', 'x^2 e^(x^2)', 'ln(x) ln(x + 1)', '1/(x + sin(x))']) {
      const start = Date.now();
      throws(() => cas.integrate(f, 'x'));
      assert(Date.now() - start < 1500, `${f} took ${Date.now() - start} ms`);
    }
  });
});

suite('integrals: found while making the videos', () => {
  const ids = (f) => cas.integrate(f, 'x').steps.map((s) => s.id);
  test('partial fractions of the whole fraction, not of each term of its top', () => {
    const r = cas.integrate('(2x + 1)/(x^2 - 1)', 'x');
    equal(r.steps[0].id, 'integrate.partial-fractions');
    equal(ids('(2x + 1)/(x^2 - 1)').filter((id) => id === 'integrate.partial-fractions').length, 1);
    assert(!ids('(x + 3)/(x^2 + x)').includes('integrate.expand'));
  });
  test('linear factors beside a quadratic: the simple fractions are a line of their own', () => {
    const r = cas.integrate('1/(x^3 + x)', 'x');
    equal(r.steps[0].id, 'integrate.partial-fractions');
    equal(r.steps[0].to, cas.normal('int(1/x - x/(x^2 + 1), x)').s);
    assert(cas.equivalent(cas.diff(r.result, 'x').result, '1/(x^3 + x)'));
  });
  test('a sum over a quadratic with no real roots: its log and its arctangent at once', () => {
    deepEqual(ids('(x + 2)/(x^2 + 2x + 5)'), ['integrate.complete-square']);
  });
  test('a log to another base is changed to natural logs; an inverse hyperbolic function goes by parts', () => {
    all('log_2(x)', 'x log_3(x)', 'log_2(3x + 1)', 'log_2(x)^2', 'log_3(x)/x', 'arcsinh(x)', 'x arcsinh(x)', 'arcsinh(2x)');
    equal(ids('log_2(x)')[0], 'integrate.change-of-base');
    equal(cas.integrate('log_2(x)', 'x').text, '(x·ln(x) - x)/ln(2)');
    equal(ids('arcsinh(x)')[0], 'integrate.parts');
    // (real only beyond 1, and only inside ±1: by the derivative)
    for (const f of ['arccosh(x)', 'arctanh(x)']) assert(cas.equivalent(cas.diff(cas.integrate(f, 'x').result, 'x').result, f), f);
  });
  test('u = e^x: ln(e) is not written', () => {
    for (const step of cas.integrate('1/(1 + e^x)', 'x').steps) assert(!step.to.includes('e ln'), step.to);
    assert(cas.integrate('1/(1 + 2^x)', 'x').steps.some((step) => step.to.includes('2 ln')));
  });
});
