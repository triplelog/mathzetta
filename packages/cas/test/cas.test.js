// The CAS (src/cas): exact answers, steps, customizing, and property checks
// against MathZetta's evaluate (simplified = original, d/dx by finite differences,
// d/dx ∫ f = f, every solution satisfies its equation).

import { readFileSync } from 'node:fs';
import { suite, test, equal, assert, deepEqual, throws } from './harness.js';
import { parse as mz } from 'mathzetta';
import { evaluate } from 'mathzetta/evaluate';
import { createCAS, approximate } from '../src/cas/index.js';
import { bundle } from '../tools/bundle-rules.mjs';
import { parse } from '../src/index.js';

const cas = createCAS({ read: (t) => mz(t) });
const text = (r) => r.text;

const table = (name, fn, rows) => suite(name, () => {
  for (const [input, want, ...rest] of rows) test(`${input} → ${want}`, () => equal(fn(input, ...rest), want));
});

table('cas: the normal form (exact arithmetic, like terms)', (x) => text(cas.simplify(x, { steps: false })), [
  ['2x + 3x', '5x'],
  ['x x^2', 'x^3'],
  ['sqrt(72)', '6sqrt(2)'],
  ['sqrt(2) sqrt(3)', 'sqrt(6)'],
  ['sqrt(12) + sqrt(27)', '5sqrt(3)'],
  ['\\sqrt[3]{-8}', '-2'],
  ['8^(2/3)', '4'],
  ['1/sqrt(2)', 'sqrt(2)/2'],
  ['1/3 + 1/6', '1/2'],
  ['0.1 + 0.2', '3/10'],
  ['2^100', '1267650600228229401496703205376'],
  ['x/2 + x/3', '5x/6'],
  ['2(x + 1)', '2x + 2'],
  ['a - (a - b)', 'b'],
  ['(2x)^3', '8x^3'],
  ['e^x e^y', 'e^(x + y)'],
  ['|-2x|', '2|x|'],
  ['25!', '15511210043330985984000000'],
  ['log_2(8) + log_10(0.001)', '0'],
  ['log_8(4)', '2/3'],
]);

// matrices and det are carried, not rewritten: they read, and like terms still combine
table('cas: matrices and det', (x) => text(cas.simplify(x, { steps: false })), [
  ['det(A) + det(A)', '2det(A)'],
  ['\\det(A) + 1', 'det(A) + 1'],
  ['det([[1,2],[3,4]])', 'det([[1, 2], [3, 4]])'],
]);

table('cas: simplify with rules', (x) => text(cas.simplify(x, { steps: false })), [
  ['sin(pi/6)', '1/2'],
  ['sin(7pi/6)', '-1/2'],
  ['cos(2pi/3)', '-1/2'],
  ['tan(5pi/4)', '1'],
  ['cos(-pi/3)', '1/2'],
  ['sin(-x)', '-sin(x)'],
  ['sin(x)^2 + cos(x)^2', '1'],
  ['3 sin(x)^2 + 3cos(x)^2 + 1', '4'],
  ['sin(x)^2 + cos(x)^2 + x', 'x + 1'],
  ['ln(e^(2x))', '2x'],
  ['e^(ln x)', 'x'],
  ['sqrt(x^2)', '|x|'],
  ['sin(x)/cos(x)', 'tan(x)'],
  ['arcsin(1/2) + arctan(1)', '5π/12'],
  ['|e - 3|', '-e + 3'],
  ['(x^2 - 1)/(x - 1)', 'x + 1'],
  ['(x + 1)^2 - x^2', '2x + 1'],
]);

table('cas: expand, factor, cancel', (x, how) => text(cas[how](x, { steps: false })), [
  ['(x + 1)^2', 'x^2 + 2x + 1', 'expand'],
  ['(a + b)^3', 'a^3 + 3a^2·b + 3a·b^2 + b^3', 'expand'],
  ['(sqrt(2) + 1)^2', '2sqrt(2) + 3', 'expand'],
  ['x^2 - 5x + 6', '(x - 2)·(x - 3)', 'factor'],
  ['x^2 - 1', '(x - 1)·(x + 1)', 'factor'],
  ['2x^2 + 4x + 2', '2·(x + 1)^2', 'factor'],
  ['6x^2 + 9x', '3x·(2x + 3)', 'factor'],
  ['x^4 - 1', '(x - 1)·(x + 1)·(x^2 + 1)', 'factor'],
  ['x^3 + 8', '(x + 2)·(x^2 - 2x + 4)', 'factor'],
  ['4x^2 - 9y^2', '(2x - 3y)·(2x + 3y)', 'factor'],
  ['2x^2 - x - 1', '(2x + 1)·(x - 1)', 'factor'],
  ['1 - x', '-(x - 1)', 'factor'],
  ['x^2 + 1', 'x^2 + 1', 'factor'],
  ['(x^2 - 1)/(2x - 2)', '(x + 1)/2', 'cancel'],
  ['1/x + 1/y', '(x + y)/(x·y)', 'cancel'],
  ['x/(x^2 + x)', '1/(x + 1)', 'cancel'],
]);

table('cas: derivatives', (x) => text(cas.diff(x, 'x', { steps: false })), [
  ['x^3', '3x^2'],
  ['x^2 sin(x)', 'x^2·cos(x) + 2x·sin(x)'],
  ['e^(2x)', '2e^(2x)'],
  ['ln(x^2 + 1)', '2x/(x^2 + 1)'],
  ['sqrt(x)', '1/(2sqrt(x))'],
  ['1/x', '-1/x^2'],
  ['(x + 1)/(x - 1)', '-2/(x - 1)^2'],
  ['a x^2 + b x', '2a·x + b'],
  ['x^x', 'x^x·(ln(x) + 1)'],
  ['\\sqrt[3]{x}', '1/(3x^(2/3))'],
  ['arctan(2x)', '2/(4x^2 + 1)'],
  // the inverses of sec, csc and cot (MathZetta 1.2 reads \sec^{-1} x as arcsec x)
  ['arcsec(x)', '1/(|x|·sqrt(x^2 - 1))'],
  ['arccsc(x)', '-1/(|x|·sqrt(x^2 - 1))'],
  ['arccot(x)', '-1/(x^2 + 1)'],
  ['\\cot^{-1}(x^2)', '-2x/(x^4 + 1)'],
]);

table('cas: integrals', (x) => text(cas.integrate(x, 'x', { steps: false })), [
  ['x^2', 'x^3/3'],
  ['3x^2 + 2x + 1', 'x^3 + x^2 + x'],
  ['1/x', 'ln(|x|)'],
  ['cos(3x + 1)', 'sin(3x + 1)/3'],
  ['e^(2x)', 'e^(2x)/2'],
  ['x e^x', 'x·e^x - e^x'],
  ['x^2 e^x', 'x^2·e^x - 2x·e^x + 2e^x'],
  ['x sin(x)', '-x·cos(x) + sin(x)'],
  ['ln(x)', 'x·ln(x) - x'],
  ['x ln(x)', 'x^2·ln(x)/2 - x^2/4'],
  ['1/(x^2 + 1)', 'arctan(x)'],
  ['sqrt(x)', '2x^(3/2)/3'],
  ['tan(x)', '-ln(|cos(x)|)'],
  ['\\int_0^1 x^2 dx', '1/3'],
  ['\\int_0^{pi} sin(x) dx', '2'],
  ['\\int_1^e 1/x dx', '1'],
  ['\\int_0^1 x e^x dx', '1'],
]);

table('cas: solving', (x) => text(cas.solve(x, 'x', { steps: false })), [
  ['2x + 3 = 7', 'x = 2'],
  ['3x - 5 = x + 1', 'x = 3'],
  ['x/2 = 3', 'x = 6'],
  ['x^2 = 4', 'x = -2 or x = 2'],
  ['x^2 = 2', 'x = -sqrt(2) or x = sqrt(2)'],
  ['x^2 - 5x + 6 = 0', 'x = 2 or x = 3'],
  ['x^2 + x - 1 = 0', 'x = -sqrt(5)/2 - 1/2 or x = sqrt(5)/2 - 1/2'],
  ['x^2 + 1 = 0', 'no solution'],
  ['x^3 - 6x^2 + 11x - 6 = 0', 'x = 1 or x = 2 or x = 3'],
  ['x^4 - 5x^2 + 4 = 0', 'x = -2 or x = -1 or x = 1 or x = 2'],
  ['x^3 = -8', 'x = -2'],
  ['x^(2/3) = 4', 'x = -8 or x = 8'],
  ['x^(3/2) = 8', 'x = 4'],
  ['e^x = 5', 'x = ln(5)'],
  ['ln(x) = 2', 'x = e^2'],
  ['2^x = 8', 'x = 3'],
  ['sqrt(x) = 3', 'x = 9'],
  ['sqrt(x) = -1', 'no solution'],
  ['sqrt(x + 1) = x - 1', 'x = 3'],
  ['sqrt(x) + x = 6', 'x = 4'],
  ['|x - 1| = 3', 'x = -2 or x = 4'],
  ['|2x - 1| = x + 2', 'x = -1/3 or x = 3'],
  ['sin(x) = 1/2', 'x = π/6 or x = 5π/6'],
  ['1/x = 4', 'x = 1/4'],
  ['3/(x - 1) = 2', 'x = 5/2'],
  ['(x - 1)/(x + 2) = 0', 'x = 1'],
  ['x ln(x) = 0', 'x = 1'],
  ['e^(2x) - 3e^x + 2 = 0', 'x = 0 or x = ln(2)'],
  ['a x + b = 0', 'x = -b/a'],
  ['x = x + 1', 'no solution'],
  ['2(x + 1) = 2x + 2', 'true for every x'],
  ['x^5 + x + 1 = 0', 'no exact solution found for x'],
]);

suite('cas: systems, substitution, equivalence', () => {
  test('a linear system', () => {
    const r = cas.solveSystem(['x + y = 3', 'x - y = 1'], ['x', 'y']);
    equal(r.text, 'x = 2, y = 1');
  });
  test('a system with symbols on the right', () => equal(cas.solveSystem(['x + y = a', 'x - y = b'], ['x', 'y']).text, 'x = a/2 + b/2, y = a/2 - b/2'));
  test('no solution / many', () => {
    equal(cas.solveSystem(['x + y = 1', 'x + y = 2'], ['x', 'y']).status, 'none');
    equal(cas.solveSystem(['x + y = 1', '2x + 2y = 2'], ['x', 'y']).status, 'many');
  });
  test('substitute', () => equal(cas.substitute('x^2 + y', { x: 3, y: 'z + 1' }).text, 'z + 10'));
  test('d/dx x = 1 is folded into the step that left it: sin x goes straight to cos x', () => {
    const names = (f) => cas.diff(f, 'x', { steps: true }).steps.map((s) => s.name);
    equal(names('sin(x)').join(', '), 'Derivative of sin');
    equal(cas.diff('sin(x)', 'x', { steps: true }).steps[0].to, 'x cos');
    equal(cas.diff('sin(x)', 'x', { steps: true }).steps[0].explanation, 'The derivative of sin is cos, times the derivative of x, which is 1.');
    // worked in place, the 3 lands after cos(3x); the tidying puts it in front
    equal(names('sin(3x)').join(', '), 'Derivative of sin, Constant multiple rule, Simplify and combine');
    for (const f of ['e^x', 'ln(x)', 'x^2 sin(x)', 'cos(x)^2']) assert(!names(f).includes('Derivative of the variable'), f);
    equal(names('x').join(', '), 'Derivative of the variable', 'd/dx x alone is still its own step');
  });
  test('a derivative at a point, der(f, x = a), is worked out wherever it is read', () => {
    equal(cas.simplify('der(x^3, x = 2)', { steps: false }).text, '12');
    equal(cas.simplify('der(x^3, x = a, 2) + 1', { steps: false }).text, '6a + 1');   // the second derivative at a
    equal(cas.expand('der((x + 1)^3, x = y)', { steps: false }).text, '3y^2 + 6y + 3');
    throws(() => cas.diff('x^3', 'x = 2'));   // a point is not a variable name
  });
  test('equivalent: exactly and numerically', () => {
    deepEqual(cas.equivalent('(x + 1)^2', 'x^2 + 2x + 1'), { equal: true, how: 'exact' });
    equal(cas.equivalent('sin(2x)', '2 sin(x) cos(x)').equal, true);
    equal(cas.equivalent('sin(2x)', '2 sin(x)').equal, false);
  });
  test('approximately: on a solve, and numeric roots when asked', () => {
    equal(cas.solve('x^2 = 2', 'x', { approximate: 10 }).text, 'x = -1.414213562 or x = 1.414213562');
    equal(cas.solve('x^5 + x + 1 = 0', 'x', { approximate: true }).text, 'x = -0.754877666246693');
  });
});

suite('cas: exact, or as many digits as asked', () => {
  const digits = (x, d) => approximate(parse(mz(x).join(' ')), { digits: d }).text;
  test('π to 60 digits', () => equal(digits('pi', 60), '3.14159265358979323846264338327950288419716939937510582097494'));
  test('√2 to 50', () => equal(digits('sqrt(2)', 50), '1.4142135623730950488016887242096980785696718753769'));
  test('e to 40', () => equal(digits('e', 40), '2.718281828459045235360287471352662497757'));
  test('e^(π√163) is nearly whole', () => equal(digits('e^(pi sqrt(163))', 30), '262537412640768743.999999999999'));
  test('the functions agree with doubles', () => {
    for (const x of ['sin(1)', 'cos(2.5)', 'tan(0.3)', 'ln(10)', 'e^-10', 'arctan(3)', 'arcsin(0.2)', 'arccos(-0.7)', 'sinh(1.5)', 'arctanh(0.5)', 'log_2(10)', '2^0.5', 'sin(100)']) {
      const got = Number(digits(x, 15));
      const want = evaluate(x);
      assert(Math.abs(got - want) <= 1e-14 * Math.max(1, Math.abs(want)), `${x}: ${got} vs ${want}`);
    }
  });
  test('exact stays exact', () => {
    equal(approximate(parse('1 4 /')).exact, true);
    equal(approximate(parse('1 3 /')).exact, false);
  });
  test('not real', () => throws(() => digits('ln(-1)', 10), 'not positive'));
  test('a result with unknowns keeps them', () => equal(cas.approximate('pi x', { digits: 6 }).text, '3.14159x'));
  test('on any call: { approximate }', () => equal(cas.integrate('\\int_0^1 e^x dx', null, { approximate: 8 }).text, '1.7182818'));
});

suite('cas: steps', () => {
  const steps = (s) => cas.diff('x^2 sin(3x)', 'x', { steps: s }).steps;
  test('every step chains: each starts where the last ended', () => {
    for (const option of [true, 'brief', 'full', { hide: ['split'] }, { show: ['chain'] }]) {
      const list = steps(option);
      for (let i = 1; i < list.length; i++) equal(list[i].from, list[i - 1].to, JSON.stringify(option));
      // the last line is the answer, in the steps' own order (terms stay where they were written)
      if (list.length) equal(cas.normal(parse(list[list.length - 1].to)).s, cas.diff('x^2 sin(3x)', 'x', { steps: false }).result.s);
    }
  });
  test('steps: false gives none', () => equal(steps(false).length, 0));
  test("brief hides the routine ones, and says what each shown one absorbed", () => {
    const full = steps(true);
    const brief = steps('brief');
    assert(brief.length < full.length, `${brief.length} vs ${full.length}`);
    assert(brief.some((s) => s.also?.length), 'a merged step lists what it absorbed');
  });
  test('explain: false, or a list', () => {
    assert(steps({ explain: false }).every((s) => s.explanation === undefined));
    const some = steps({ explain: ['chain'] });
    assert(some.some((s) => s.explanation) && some.some((s) => s.explanation === undefined));
  });
  test('explanations fill in the parts', () => {
    const r = cas.solve('3x = 6', 'x');
    equal(r.steps.at(-1).explanation, 'Divide both sides by 3.');
  });
  test('a step has a path into the expression before it (for Inline Math)', () => {
    const first = steps(true)[0];
    assert(Array.isArray(first.path), 'path');
  });
  test('a rejected answer says why', () => {
    const r = cas.solve('sqrt(x + 1) = x - 1', 'x');
    assert(r.steps.some((s) => s.id === 'solve.reject' && /0 is not a solution/.test(s.explanation)));
  });
  test('an unknown detail level is an error', () => throws(() => steps('short'), 'is not one of'));
});

suite('cas: your own rules', () => {
  const mine = `
operators:
  - { symbol: sinc, arity: 1 }
messages:
  solve.divide: "Share both sides between {by}."
rules:
  - id: d-sinc
    mode: differentiate
    pattern: u sinc v der
    output: u cos u / u sin u 2 ^ / - u v der *
  - { id: sinc-0, pattern: 0 sinc, output: "1" }
  - { id: sinc-definition, mode: define, pattern: u sinc, output: u sin u / }
  - { id: sin-pi-6, explain: "From the 30-60-90 triangle: sin 30° = 1/2." }
  - { id: sqrt-of-square, enabled: false }
`;
  // MathZetta reads an unknown function as \:sinc when told its name; the CAS maps it to the declared operator
  const custom = createCAS({ read: (t) => mz(t, { names: ['sinc'] }), rules: [mine] });
  test('a new function: its derivative, a value, a definition for approximating', () => {
    equal(custom.diff('sinc(2x)', 'x', { steps: false }).text, 'cos(2x)/x - sin(2x)/(2x^2)');
    equal(custom.simplify('sinc(0) + 1').text, '2');
    equal(custom.approximate('sinc(1)', { digits: 10 }).text, '0.8414709848');
  });
  test('a shipped rule reworded, by id alone', () => equal(custom.simplify('sin(pi/6)').steps[0].explanation, 'From the 30-60-90 triangle: sin 30° = 1/2.'));
  test('a shipped rule turned off', () => equal(custom.simplify('sqrt(x^2)').text, 'sqrt(x^2)'));
  test('a coded step reworded', () => equal(custom.solve('3x = 6', 'x').steps.at(-1).explanation, 'Share both sides between 3.'));
  test('the shipped CAS is untouched', () => equal(cas.simplify('sqrt(x^2)').text, '|x|'));
  test('a mode of your own', () => {
    const c = createCAS({ rules: ['rules:\n  - { id: swap, mode: mirror, pattern: a b +, output: b a - }\n'], defaults: false });
    // every result is in normal form: y - x is drawn -x + y
    equal(c.rewrite('x y +', 'mirror').text, '-x + y');
  });
  test('a bad rule file says what is wrong', () => throws(() => createCAS({ rules: ['rules:\n  - { id: bad, pattern: u v, output: u }\n'] }), 'rule "bad": bad pattern'));
  test('without defaults, nothing is known but arithmetic', () => equal(createCAS({ defaults: false }).simplify('2 3 + =pi sin +').text, 'sin(=pi) + 5'));
});

// ---- complex numbers ----------------------------------------------------------------------

const complexCas = createCAS({ complex: true, read: (t) => mz(t, { names: ['Re', 'Im', 'conj', 'arg'] }) });

table('cas, complex: arithmetic and functions', (x) => text(complexCas.simplify(x, { steps: false })), [
  ['i^2', '-1'],
  ['i^-1', '-i'],
  ['i^101', 'i'],
  ['(2+3i)(1-i)', '5 + i'],
  ['(1+i)^10', '32i'],
  ['1/(1+i)', '1/2 - i/2'],
  ['(3+4i)/(1-2i)', '-1 + 2i'],
  ['(1+i)/(1-i)', 'i'],
  ['sqrt(-4)', '2i'],
  ['sqrt(-8)', '2sqrt(2)i'],
  ['sqrt(3+4i)', '2 + i'],
  ['sqrt(-3-4i)', '1 - 2i'],
  ['x + 2 + 3i', 'x + 2 + 3i'],
  ['\\operatorname{Re}(3+4i)', '3'],
  ['\\operatorname{Im}(3 - 4i)', '-4'],
  ['conj((1+i)^3)', '-2 - 2i'],
  ['|3+4i|', '5'],
  ['arg(1 + i)', 'π/4'],
  ['arg(-1 - i)', '-3π/4'],
  ['e^(i pi) + 1', '0'],
  ['e^(1 + i pi/2)', 'e·i'],   // ei would read as a name
  ['ln(-1)', 'πi'],
  ['ln(i)', 'πi/2'],
  ['i^i', 'e^(-π/2)'],
]);

table('cas, complex: solving', (x) => text(complexCas.solve(x, 'x', { steps: false })), [
  ['x^2 + 1 = 0', 'x = -i or x = i'],
  ['x^2 + 2x + 5 = 0', 'x = -1 - 2i or x = -1 + 2i'],
  ['x^4 = 16', 'x = -2 or x = 2 or x = -2i or x = 2i'],
  ['x^3 = 1', 'x = 1 or x = -1/2 - sqrt(3)i/2 or x = -1/2 + sqrt(3)i/2'],
  ['x^3 = -8', 'x = -2 or x = 1 - sqrt(3)i or x = 1 + sqrt(3)i'],
  ['x^2 + i = 0', 'x = -sqrt(2)/2 + sqrt(2)i/2 or x = sqrt(2)/2 - sqrt(2)i/2'],
  ['(1+i) x = 2', 'x = 1 - i'],
  ['e^x = -1', 'x = πi'],
  ['x^2 - 5x + 6 = 0', 'x = 2 or x = 3'],
]);

suite('cas, complex: approximation, and real mode untouched', () => {
  const digits = (x, d = 15) => complexCas.approximate(x, { digits: d }).text;
  test('complex decimals', () => {
    equal(digits('e^(i)', 20), '0.5403023058681397174 + 0.84147098480789650665i');
    equal(digits('(1+i)^0.5', 12), '1.09868411347 + 0.455089860562i');
    equal(digits('cos(1+i)'), '0.833730025131149 - 0.988897705762865i');
    equal(digits('1/(1+2i)'), '0.2 - 0.4i');
    equal(digits('i^i'), '0.207879576350762');
    equal(digits('e^(i pi)'), '-1');
  });
  test('{ approximate } on a solve, and numeric complex roots', () => {
    equal(complexCas.solve('x^3 = 2', 'x', { approximate: 6 }).text, 'x = 1.25992 or x = -0.629961 - 1.09112i or x = -0.629961 + 1.09112i');
    const r = complexCas.solve('x^5 + x + 1 = 0', 'x', { approximate: 8 });
    equal(r.solutions.length, 5);
  });
  test('without complex: true, i is an unknown and √-4 is not real', () => {
    equal(cas.simplify('i^2').text, 'i^2');
    equal(cas.simplify('sqrt(-4)').text, 'sqrt(-4)');
    equal(cas.solve('x^2 + 1 = 0', 'x').text, 'no solution');
  });
  test('every complex solution satisfies its equation', () => {
    for (const e of ['x^2 - 2x + 10 = 0', 'x^3 + 27 = 0', 'x^4 - 81 = 0', 'x^2 + (1 - i) x - i = 0', '2 x^2 + 3 = 0']) {
      const r = complexCas.solve(e, 'x', { steps: false });
      assert(r.solutions.length >= 2, `${e}: ${r.text}`);
      const [l, rhs] = e.split('=').map((t) => mz(t));
      for (const s of r.solutions) {
        const at = (side) => complexCas.approximate(complexCas.substitute(side, { x: s }, { steps: false }).result, { digits: 20 });
        const a = at(l);
        const b = at(rhs);
        assert(Math.hypot(a.re - b.re, a.im - b.im) < 1e-9, `${e}: x = ${complexCas.format(s)} gives ${a.text} and ${b.text}`);
      }
    }
  });
});

suite('cas: the shipped rules bundle is current', () => {
  test('src/cas/default-rules.js matches rules/*.yaml (npm run build:rules)', () => {
    equal(readFileSync(new URL('../src/cas/default-rules.js', import.meta.url), 'utf8'), bundle());
  });
});

// ---- properties, against MathZetta's evaluate --------------------------------------------

const POINTS = [0.37, 0.81, 1.3, 2.2];
const near = (a, b) => Math.abs(a - b) <= 1e-7 * Math.max(1, Math.abs(a), Math.abs(b));
const valueAt = (postfix, x) => evaluate(postfix.split(' '), { x, a: 1.7, b: -0.6, y: 0.9 });

suite('cas: properties', () => {
  const functions = ['x^3 - 2x', 'x^2 sin(x)', 'e^(2x) cos(x)', 'ln(x^2 + 1)', 'sqrt(x + 1)', '(x + 1)/(x - 3)', 'sin(x)^2', 'arctan(x/2)', 'x^x',
    'tan(x) + sec(x)', 'e^(-x^2)', '\\sqrt[3]{x^2 + 1}', '1/(x^2 + 2x + 2)', 'x ln(x)', 'arcsin(x/3)', 'cosh(x) sinh(x)', 'log_2(x + 3)', '|x - 1|'];
  test('simplify keeps the value', () => {
    for (const f of [...functions, '(x^2 - 1)/(x - 1)', 'sin(x)^2 + cos(x)^2 + x', '(x + 1)^3 - (x - 1)^3', 'sqrt(8x^2)/x']) {
      const r = cas.simplify(f, { steps: false }).result.s;
      const original = mz(f).join(' ');
      for (const x of POINTS) assert(near(valueAt(r, x), valueAt(original, x)), `${f} → ${cas.simplify(f).text} at ${x}`);
    }
  });
  test('derivatives match finite differences', () => {
    const h = 1e-5;
    for (const f of functions) {
      const d = cas.diff(f, 'x', { steps: false }).result.s;
      const original = mz(f).join(' ');
      for (const x of POINTS) {
        if (f === '|x - 1|' && Math.abs(x - 1) < 0.01) continue;
        const fd = (valueAt(original, x + h) - valueAt(original, x - h)) / (2 * h);
        assert(Math.abs(valueAt(d, x) - fd) < 1e-4 * Math.max(1, Math.abs(fd)), `d/dx ${f} = ${cas.diff(f, 'x').text} at ${x}: ${valueAt(d, x)} vs ${fd}`);
      }
    }
  });
  test('differentiating an antiderivative gives the integrand', () => {
    for (const f of ['x^4 - 3x + 2', 'sin(2x)', 'cos(x/3)', 'e^(3x - 1)', 'x^2 e^x', 'x cos(x)', '1/(2x + 1)', '(3x + 2)^4', 'x^2 ln(x)', 'sqrt(4x + 1)', '1/sqrt(x)', 'x arctan(x)', '5^x', 'sinh(2x)']) {
      const F = cas.integrate(f, 'x', { steps: false }).result;
      const back = cas.diff(F, 'x', { steps: false }).result.s;
      const original = mz(f).join(' ');
      for (const x of POINTS) assert(near(valueAt(back, x), valueAt(original, x)), `∫ ${f} = ${cas.format(F)}; its derivative at ${x}: ${valueAt(back, x)} vs ${valueAt(original, x)}`);
    }
  });
  test('every solution satisfies its equation', () => {
    for (const e of ['x^2 - 3x - 10 = 0', '2x^2 + 3x - 4 = 0', 'x^3 - 7x + 6 = 0', 'e^(x + 1) = 7', 'ln(2x - 1) = 1', 'sqrt(3x + 1) = x - 1', '5/(x + 1) = x - 3', 'cos(x) = 1/3', '10^x = 50', 'x^4 = 81']) {
      const r = cas.solve(e, 'x', { steps: false });
      assert(r.solutions.length > 0, `${e}: no solutions`);
      const [l, rhs] = e.split('=').map((s) => mz(s).join(' '));
      for (const s of r.solutions) {
        const x = approximate(s, { digits: 20 }).number;
        assert(near(valueAt(l, x), valueAt(rhs, x)), `${e}: x = ${cas.format(s)}`);
      }
    }
  });
});

// ---- integration methods and inequalities (2026-11-20) -------------------------------------------
suite('cas: more integration methods', () => {
  // each antiderivative is checked by differentiating it numerically, at points inside the integrand's domain
  const checked = (f, points = [0.31, 0.77, 1.21]) => {
    const F = cas.integrate(f, 'x', { steps: false }).result.s;
    const original = mz(f).join(' ');
    const h = 1e-5;
    for (const x of points) {
      const slope = (valueAt(F, x + h) - valueAt(F, x - h)) / (2 * h);
      assert(Math.abs(slope - valueAt(original, x)) < 1e-5 * Math.max(1, Math.abs(slope)), `∫ ${f} = ${cas.integrate(f, 'x').text}: slope ${slope} vs ${valueAt(original, x)} at ${x}`);
    }
  };
  test('u-substitution: ∫ f(g)·g′', () => {
    for (const f of ['x e^(x^2)', 'ln(x)/x', 'x/(x^2 + 1)', 'sin(x) cos(x)', 'sin(x)^2 cos(x)', 'x^2 cos(x^3)', 'e^(sqrt(x))/sqrt(x)', 'cos(x)/(1 + sin(x))', 'tan(x) sec(x)^2', 'x sqrt(x^2 + 1)']) checked(f);
    equal(cas.integrate('x e^(x^2)', 'x').text, 'e^x^2/2');
    equal(cas.integrate('ln(x)/x', 'x').text, 'ln(x)^2/2');
    const steps = cas.integrate('x e^(x^2)', 'x').steps.map((s) => s.id);
    assert(steps.includes('integrate.u-substitution') && steps.includes('integrate.back'), steps.join(', '));
  });
  test('odd powers of sin and cos, secⁿ and cscⁿ, sec, csc, cot', () => {
    for (const f of ['cos(x)^3', 'sin(x)^3', 'sin(x)^2 cos(x)^3', 'sin(x)^5', 'sec(x)', 'csc(x)', 'cot(x)', 'sec(x)^3', 'sec(x)^4', 'csc(x)^3', 'sec(x) tan(x)']) checked(f);
    equal(cas.integrate('sec(x)', 'x').text, 'ln(|sec(x) + tan(x)|)');
  });
  test('high odd powers: the substitution at once (sin⁴¹ x took 4 s), and a cap past degree 100', () => {
    for (const f of ['sin(x)^7', 'cos(x)^9 sin(x)^2', 'sin(x)^5 cos(x)^4']) checked(f);
    const start = Date.now();
    equal(cas.integrate('sin(x)^41', 'x', { steps: false }).text.startsWith('-cos(x)^41/41 + 20cos(x)^39/39'), true);
    assert(Date.now() - start < 1000, `sin^41 took ${Date.now() - start} ms`);
    const ids = cas.integrate('sin(x)^3', 'x').steps.map((s) => s.id);
    deepEqual(ids, ['integrate.odd-power', 'integrate.u-substitution', 'integrate.term-by-term', 'integrate.back']);
    // the integral in u is worked on a line of its own before cos x goes back: no line jumps from ∫ (u² − 1) du to the answer
    const inU = cas.integrate('sin(x)^3', 'x').steps[2];
    deepEqual([inU.from, inU.to], ['u 2 ^ 1 - u 2 int', 'u 3 ^ 3 / u -']);
    equal(inU.explanation, 'Integrate term by term: add 1 to each exponent of u and divide by the new exponent.');
    throws(() => cas.integrate('sin(x)^103', 'x'));
  });
  test('e^(ax)·sin(bx) by parts twice; products of sines and cosines', () => {
    for (const f of ['e^x sin(x)', 'e^(2x) cos(3x)', 'sin(3x) cos(2x)', 'cos(3x) cos(x)', 'sin(2x) sin(5x)']) checked(f);
    equal(cas.integrate('e^x sin(x)', 'x').text, 'e^x·(-cos(x) + sin(x))/2');
  });
  test('√(c − kx²) and 1/√(c − kx²): a trig substitution', () => {
    for (const f of ['sqrt(1 - x^2)', 'sqrt(4 - x^2)', '1/sqrt(4 - x^2)', 'sqrt(9 - 4x^2)']) checked(f, [0.2, 0.5, 0.7]);
    equal(cas.integrate('1/sqrt(4 - x^2)', 'x').text, 'arcsin(x/2)');
  });
  test('fractions with an irreducible quadratic: ln and arctan', () => {
    for (const f of ['1/(x^2 + 4)', '1/(x^2 + 2x + 5)', '(x + 3)/(x^2 + 2x + 5)', '1/(x (x^2 + 1))', 'x^3/(x^2 + 1)', '(2x^2 + 1)/((x - 1)(x^2 + 1))', '1/(3x^2 + 2)']) checked(f, [0.31, 0.77, 1.71]);
    equal(cas.integrate('1/(x^2 + 4)', 'x').text, 'arctan(x/2)/2');
    equal(cas.integrate('x/(x^2 + 1)', 'x').text, 'ln(|x^2 + 1|)/2');
  });
  test('arctan x and arcsin x alone, by parts', () => {
    checked('arctan(x)');
    checked('arcsin(x)', [0.2, 0.5, 0.7]);
    equal(cas.integrate('arctan(x)', 'x').text, 'x·arctan(x) - ln(|x^2 + 1|)/2');
  });
  test('what has no elementary antiderivative is refused quickly', () => {
    for (const f of ['e^(x^2)', 'sin(x)/x', 'x^x', 'sqrt(1 + x^3)', 'sin(x^2)', '1/(x^5 + x + 1)']) {
      const start = Date.now();
      throws(() => cas.integrate(f, 'x'));
      assert(Date.now() - start < 500, `${f} took ${Date.now() - start} ms`);
    }
  });
  test('the methods already there give the same answers', () => {
    equal(cas.integrate('(2x + 3)/(x^2 + 3x + 2)', 'x').text, 'ln(|x + 1|) + ln(|x + 2|)');
    equal(cas.integrate('x^2 e^x', 'x').text, 'x^2·e^x - 2x·e^x + 2e^x');
    equal(cas.integrate('1/(x^2 - 1)', 'x').text, '-ln(|x + 1|)/2 + ln(|x - 1|)/2');
  });
});

suite('cas: inequalities', () => {
  const both = (s) => { const r = cas.solve(s); return `${r.text} | ${r.intervals}`; };
  test('polynomials, absolute values, fractions', () => {
    equal(both('x^2 - 4 > 0'), 'x < -2 or x > 2 | (-∞, -2) ∪ (2, ∞)');
    equal(both('x^2 - 4 <= 0'), '-2 ≤ x ≤ 2 | [-2, 2]');
    equal(both('|2x + 1| < 5'), '-3 < x < 2 | (-3, 2)');
    equal(both('|x - 3| >= 2'), 'x ≤ 1 or x ≥ 5 | (-∞, 1] ∪ [5, ∞)');
    equal(both('(x - 1)/(x + 2) >= 0'), 'x < -2 or x ≥ 1 | (-∞, -2) ∪ [1, ∞)', 'where the bottom is 0: never included');
    equal(both('1/x > 0'), 'x > 0 | (0, ∞)');
    equal(both('(x^2 - 9)/x <= 0'), 'x ≤ -3 or 0 < x ≤ 3 | (-∞, -3] ∪ (0, 3]');
    equal(both('x^3 - x >= 0'), '-1 ≤ x ≤ 0 or x ≥ 1 | [-1, 0] ∪ [1, ∞)');
    equal(both('(x - 1)(x - 2)(x - 3) < 0'), 'x < 1 or 2 < x < 3 | (-∞, 1) ∪ (2, 3)');
    equal(both('x^2 > 2'), 'x < -sqrt(2) or x > sqrt(2) | (-∞, -sqrt(2)) ∪ (sqrt(2), ∞)');
  });
  test('{ defined }: only where another expression has a real value (the sign of a derivative, where the function is)', () => {
    const on = (t, f, o = {}) => { const r = cas.solve(t, 'x', { defined: f, ...o }); return `${r.text} | ${r.intervals}`; };
    equal(on('-1/x^2 < 0', 'ln(x)'), 'x > 0 | (0, ∞)', 'ln x is concave down where it is, not for x < 0');
    equal(on('1/x > 0', 'ln(x)'), 'x > 0 | (0, ∞)');
    equal(on('-x < 0', 'sqrt(1 - x^2)'), '0 < x ≤ 1 | (0, 1]', 'the end of the domain is a point of the chart');
    equal(on('2x > 0', 'x^2'), both('2x > 0'), 'a function with values everywhere changes nothing');
    equal(on('-1/x^2 < 0', 'ln(x)', { interval: ['-2', '3'] }), '0 < x ≤ 3 | (0, 3]', 'on an interval too');
    equal(on('-1/x^2 > 0', 'ln(x)'), 'no solution | ∅');
    // the chart names the point the domain adds
    assert(cas.solve('x^2 + 1 > 0', 'x', { defined: 'sqrt(x - 2)' }).steps.some((s) => s.id === 'solve.sign-chart' && s.explanation.includes('2')));
    equal(on('x^2 + 1 > 0', 'sqrt(x - 2)'), 'x ≥ 2 | [2, ∞)');
  });
  test('linear, chains, roots, logs and exponentials', () => {
    equal(both('2x + 3 > 7'), 'x > 2 | (2, ∞)');
    equal(both('-1 < 2x + 1 < 5'), '-1 < x < 2 | (-1, 2)');
    equal(both('3 <= 1 - 2x < 7'), '-3 < x ≤ -1 | (-3, -1]');
    equal(both('sqrt(x - 1) < 2'), '1 ≤ x < 5 | [1, 5)', 'only where the root has a value');
    equal(both('ln(x) > 1'), 'x > e | (e, ∞)');
    equal(both('e^x > 2'), 'x > ln(2) | (ln(2), ∞)');
    equal(both('1 < x < 3 < 5'), '1 < x < 3 | (1, 3)', 'a chain of any length');
    equal(both('0 < x < 2 < 1'), 'no solution | ∅', 'a link with no x that fails');
    equal(both('ln(x) < 100'), '0 < x < e^100 | (0, e^100)', 'a test point near e^100 (it was written 1.3e+43, unread)');
  });
  test('small numbers: no exponent in test points, no snapping to 0 between the points', () => {
    equal(both('x (x - 1/10000000) < 0'), '0 < x < 1/10000000 | (0, 1/10000000)');
    equal(both('x^2 + 1/10^15 > 0'), 'true for every x | (-∞, ∞)');
    equal(both('x^2 - 1/10^15 < 0'), '-sqrt(10)/100000000 < x < sqrt(10)/100000000 | (-sqrt(10)/100000000, sqrt(10)/100000000)');
  });
  test('where the functions have values: arcsin, arccos, arctanh, arccosh, fractional powers', () => {
    equal(both('arcsin(x) > -2'), '-1 ≤ x ≤ 1 | [-1, 1]');
    equal(both('arccos(x) > -1'), '-1 ≤ x ≤ 1 | [-1, 1]');
    equal(both('arctanh(x) < 0'), '-1 < x < 0 | (-1, 0)');
    equal(both('arccosh(x) > -1'), 'x ≥ 1 | [1, ∞)');
    equal(both('x^(1/2) > -1'), 'x ≥ 0 | [0, ∞)');
  });
  test('always, never, a single point, a touching root', () => {
    equal(both('x^2 + 1 > 0'), 'true for every x | (-∞, ∞)');
    equal(both('x^2 + 1 < 0'), 'no solution | ∅');
    equal(both('x^2 <= 0'), 'x = 0 | {0}');
    equal(both('(x - 1)^2 > 0'), 'x < 1 or x > 1 | (-∞, 1) ∪ (1, ∞)');
  });
  test('trig inequalities are left unsolved; other unknowns are refused', () => {
    const r = cas.solve('sin(x) > 1/2');
    equal(r.pieces, null);
    equal(r.text, 'no exact solution found for x');
    throws(() => cas.solve('x < y', 'x'));
  });
  test('1/x = 0 has no solution (it was a crash)', () => equal(cas.solve('1/x = 0').text, 'no solution'));
  test('the sign chart is a step', () => {
    const steps = cas.solve('|2x + 1| < 5').steps.map((s) => s.id);
    assert(steps.includes('solve.sign-chart'), steps.join(', '));
  });
});

suite('cas: limits', () => {
  const L = (s, ...rest) => cas.limit(s, ...rest).text;
  test('continuous: put the point in', () => {
    equal(L('\\lim_{x \\to 2} x^2 + 1'), '5');
    equal(L('\\lim_{x \\to 0} \\frac{\\arctan x}{x}'), '1');
  });
  test('0/0: cancel, or L\'Hôpital', () => {
    equal(L('\\lim_{x \\to 1} \\frac{x^2-1}{x-1}'), '2');
    equal(L('\\lim_{h \\to 0} \\frac{(2+h)^2 - 4}{h}'), '4');
    equal(L('\\lim_{x \\to 0} \\frac{\\sin x}{x}'), '1');
    equal(L('\\lim_{x \\to 0} \\frac{1 - \\cos x}{x^2}'), '1/2');
    equal(L('\\lim_{x \\to 0} \\frac{x^2}{1 - \\cos x}'), '2', 'the decimal value of 0/0 is not taken for 0');
    equal(L('\\lim_{x \\to 0} \\frac{\\sin 5x}{\\sin 2x}'), '5/2', 'sin 0 / sin 0 is not canceled to 1');
    equal(L('\\lim_{x \\to 3} \\frac{\\sqrt{x+1} - 2}{x - 3}'), '1/4');
    equal(L('\\lim_{x \\to 0} \\frac{\\tan 3x}{x}'), '3');
    const ids = cas.limit('\\lim_{x \\to 0} \\frac{\\sin x}{x}').steps.map((s) => s.id);
    assert(ids.includes('limit.lhopital'), ids.join(', '));
  });
  test('at ±∞: leading terms, highest powers, the conjugate', () => {
    equal(L('\\lim_{x\\to\\infty} \\frac{3x^2 + 1}{2x^2 - x}'), '3/2');
    equal(L('\\lim_{x\\to\\infty} \\frac{x^3}{x^2 + 1}'), '∞');
    equal(L('\\lim_{x\\to -\\infty} \\frac{x^3}{x^2 + 1}'), '-∞');
    equal(L('\\lim_{x\\to\\infty} \\frac{x}{x^2 + 1}'), '0');
    equal(L('\\lim_{x\\to\\infty} \\left(\\sqrt{x^2 + x} - x\\right)'), '1/2');
    equal(L('\\lim_{x\\to\\infty} \\left(x - \\sqrt{x^2 - 3x}\\right)'), '3/2');
    // divided by x, said as x (not "x to the first")
    assert(cas.limit('\\lim_{x\\to\\infty} \\left(\\sqrt{x^2 + x} - x\\right)').steps.some((s) => s.explanation === 'Divide numerator and denominator by x.'));
    equal(L('\\lim_{n\\to\\infty} \\frac{n}{n+1}'), '1');
    equal(L('\\lim_{x\\to\\infty} \\arctan x'), 'π/2');
  });
  test('exponentials and logs: 0·∞, ∞/∞, 1^∞, 0^0, ∞^0', () => {
    equal(L('\\lim_{x\\to\\infty} x e^{-x}'), '0');
    equal(L('\\lim_{x\\to\\infty} \\frac{e^x}{x^2}'), '∞');
    equal(L('\\lim_{x \\to 0^+} x \\ln x'), '0');
    equal(L('\\lim_{x \\to 0^+} x^x'), '1');
    equal(L('\\lim_{x\\to\\infty} \\frac{\\ln x}{x}'), '0');
    equal(L('\\lim_{x\\to\\infty} \\left(1 + \\frac{1}{x}\\right)^x'), 'e');
    equal(L('\\lim_{x\\to\\infty} \\left(1 + \\frac{2}{x}\\right)^{3x}'), 'e^6');
    equal(L('\\lim_{x\\to\\infty} x^{1/x}'), '1');
    equal(L('\\lim_{x \\to 0} \\frac{e^x - 1}{x}'), '1');
    equal(L('\\lim_{x\\to -\\infty} e^x'), '0');
  });
  test('∞ − ∞ and the squeeze theorem', () => {
    equal(L('\\lim_{x \\to 0} \\left(\\frac{1}{x} - \\frac{1}{\\sin x}\\right)'), '0');
    equal(L('\\lim_{x \\to 1} \\left(\\frac{1}{x-1} - \\frac{2}{x^2-1}\\right)'), '1/2');
    equal(L('\\lim_{x \\to 0} x \\sin(1/x)'), '0');
    equal(L('\\lim_{x\\to\\infty} \\frac{2x + \\sin x}{x}'), '2');
  });
  test('one-sided limits, infinite limits, and none', () => {
    equal(L('\\lim_{x \\to 0^+} \\frac{1}{x}'), '∞');
    equal(L('\\lim_{x \\to 0^-} \\frac{1}{x}'), '-∞');
    equal(L('\\lim_{x \\to 0} \\frac{1}{x^2}'), '∞');
    equal(L('\\lim_{x \\to \\pi/2^-} \\tan x'), '∞');
    equal(L('1/x', 'x', 0, { side: 'right' }), '∞');
    const none = cas.limit('\\lim_{x \\to 0} \\frac{1}{x}');
    deepEqual([none.exists, none.text, none.reason], [false, 'does not exist', 'from the left it goes to -∞, from the right to ∞']);
    equal(cas.limit('\\lim_{x \\to 0} \\frac{|x|}{x}').exists, false);
    equal(cas.limit('\\lim_{x\\to\\infty} \\sin x').exists, false);
    equal(cas.limit('\\lim_{x \\to 0} \\sin(1/x)').exists, false);
  });
  test('a side with no real values: no limit from there, nor a two-sided one', () => {
    equal(L('ln(x)', 'x', 0, { side: 'left' }), 'does not exist');
    equal(L('ln(x)', 'x', 0), 'does not exist');
    equal(L('ln(x)', 'x', 0, { side: 'right' }), '-∞');
    equal(L('sqrt(x)', 'x', 0), 'does not exist');
    equal(L('sqrt(x)', 'x', 0, { side: 'right' }), '0');
    equal(L('sqrt(1 - x^2)', 'x', 1, { side: 'left' }), '0');
    equal(L('cbrt(x)', 'x', 0), '0', 'an odd root is real on both sides');
    equal(L('e^(1/x)', 'x', 0, { side: 'right' }), '∞', 'too large is not "not real"');
    equal(createCAS({ read: (t) => mz(t), complex: true }).limit('sqrt(-x)', 'x', 1).text, 'i', 'complex mode: values off the line are values');
  });
  test('logs to any base; letters of unknown sign are refused', () => {
    equal(L('\\log_{1/2} x', 'x', '∞'), '-∞');
    equal(L('\\log_{10}(100 \\sin(x) / x)', 'x', 0), '2');
    equal(L('\\log_2 x', 'x', 0, { side: 'right' }), '-∞');
    throws(() => cas.limit('a x', 'x', '∞'), 'sign of a');
    throws(() => cas.limit('x / a', 'x', '∞'), 'sign of a');
  });
  test('powers: only 1^∞, 0^0 and ∞^0 are indeterminate', () => {
    equal(L('(2 + 1/x)^x', 'x', '∞'), '∞');
    equal(L('(1/2 + 1/x)^x', 'x', '∞'), '0');
    equal(L('x^(1/x)', 'x', 0, { side: 'right' }), '0');
    equal(L('0^x', 'x', '∞'), '0');
    equal(cas.limit('0^x', 'x', '-∞').reason, '0 to a negative power has no value');
    equal(L('(1 + x)^(1/x)', 'x', 0), 'e', 'the exponent has no two-sided limit, the power has');
    deepEqual(cas.limit('(2 + 1/x)^x', 'x', '∞').steps.map((s) => s.id), []);
    const forms = (f, ...rest) => cas.limit(f, ...rest).steps.filter((s) => s.id === 'limit.exp-log').map((s) => s.explanation.match(/form (\S+):/)[1]);
    deepEqual(forms('(1 + 1/x)^x', 'x', '∞'), ['1^∞']);
    deepEqual(forms('x^x', 'x', 0, { side: 'right' }), ['0^0']);
    deepEqual(forms('(1 + x)^(1/x)', 'x', 0).length, 1, 'the abandoned try leaves no steps');
  });
  test('limits inside an expression: the full answer, and ∞ refused', () => {
    const r = cas.limit('\\lim_{x \\to 2} x^2 + 1');
    deepEqual([r.text, r.exists, r.infinite], ['5', true, false]);
    throws(() => cas.limit('\\lim_{x \\to 0^+} (1/x) + 1'), 'infinite');
  });
  test('a wrong answer is refused, not given: the check against numbers near the point', async () => {
    const { verify, pointOf } = await import('../src/cas/limit.js');
    const { sym, exactNum } = await import('../src/expr.js');
    const check = (f, to, claim, side = 0) => { try { verify(cas.node(f), 'x', pointOf(to), side, claim); return 'accepted'; } catch { return 'refused'; } };
    equal(check('-1/ln(x)', sym('∞'), { fin: cas.node('0') }), 'accepted', 'slow, but closing in');
    equal(check('1 + 9/x', sym('∞'), { fin: cas.node('0') }), 'refused');
    equal(check('100/x + 1', sym('∞'), { fin: cas.node('0') }), 'refused');
    equal(check('sin(x)/x', exactNum('0'), { fin: cas.node('2') }), 'refused');
    equal(check('1/x', exactNum('0'), { inf: -1 }, 1), 'refused');
  });
  test('improper integrals', () => {
    equal(cas.integrate('\\int_1^{\\infty} \\frac{1}{x^2} dx').text, '1');
    equal(cas.integrate('\\int_0^{\\infty} e^{-x} dx').text, '1');
    equal(cas.integrate('\\int_0^{\\infty} x e^{-x} dx').text, '1');
    equal(cas.integrate('\\int_{-\\infty}^{\\infty} \\frac{1}{1+x^2} dx').text, 'π');
    equal(cas.integrate('\\int_2^{\\infty} \\frac{1}{x \\ln(x)^2} dx').text, '1/ln(2)');
    throws(() => cas.integrate('\\int_1^{\\infty} \\frac{1}{x} dx'));   // diverges
    throws(() => cas.integrate('\\int_0^{\\infty} \\sin x \\, dx'));   // no limit
    equal(cas.integrate('\\int_0^1 \\ln x \\, dx').text, '-1');
  });
});

table('cas: trigonometric identities', (x) => text(cas.simplify(x, { steps: false })), [
  ['tan(x) cos(x)', 'sin(x)'],
  ['cot(x) sin(x)', 'cos(x)'],
  ['sec(x) cos(x)', '1'],
  ['tan(x)/sin(x)', 'sec(x)'],
  ['sec(x)/csc(x)', 'tan(x)'],
  ['1/sec(x)', 'cos(x)'],
  ['sec(x)^2 - tan(x)^2', '1'],
  ['1 + tan(x)^2', 'sec(x)^2'],
  ['csc(x)^2 - cot(x)^2', '1'],
  ['1 + cot(x)^2', 'csc(x)^2'],
  ['2 sin(x) cos(x)', 'sin(2x)'],
  ['cos(x)^2 - sin(x)^2', 'cos(2x)'],
  ['2 cos(x)^2 - 1', 'cos(2x)'],
  ['1 - 2 sin(x)^2', 'cos(2x)'],
  ['sin(2x)/(2 sin(x))', 'cos(x)'],
  ['sin(x)^2/(1 - cos(x))', 'cos(x) + 1'],
  ['(sin(x) + cos(x))^2', 'sin(2x) + 1'],
  ['sin(x)^4 - cos(x)^4', '-cos(2x)'],
  ['cos(x)^4 - sin(x)^4', 'cos(2x)'],
  ['sin(x)/(1 + cos(x)) + (1 + cos(x))/sin(x)', '2csc(x)'],
  ['cos(x)/(1 - sin(x)) - cos(x)/(1 + sin(x))', '2tan(x)'],
  ['(1 - cos(2x))/sin(x)', '2sin(x)'],
  ['cos(2x)/(cos(x) - sin(x))', 'cos(x) + sin(x)'],
  ['sin(x + pi/2)', 'cos(x)'],
  ['cos(x - pi/2)', 'sin(x)'],
  ['sin(pi - x)', 'sin(x)'],
  ['cos(pi + x)', '-cos(x)'],
  ['tan(x + pi)', 'tan(x)'],
  ['sin(pi/2 - x)', 'cos(x)'],
  ['tan(pi/2 - x)', 'cot(x)'],
  ['sin(pi/12)', '-sqrt(2)/4 + sqrt(6)/4'],
  ['sin(7pi/12)', 'sqrt(2)/4 + sqrt(6)/4'],
  ['tan(pi/12)', '-sqrt(3) + 2'],
  ['cos(pi/8)', 'sqrt(sqrt(2) + 2)/2'],
  ['sin(arccos(x))', 'sqrt(-x^2 + 1)'],
  ['tan(arcsin(x))', 'x/sqrt(-x^2 + 1)'],
  ['cos(arctan(x))', '1/sqrt(x^2 + 1)'],
  ['sin(2 arcsin(x))', '2x·sqrt(-x^2 + 1)'],
  ['cos(2 arctan(x))', '(-x^2 + 1)/(x^2 + 1)'],
  ['sin(x) cos(y) + cos(x) sin(y)', 'sin(x + y)'],
  ['sin(x) cos(y) - cos(x) sin(y)', 'sin(x - y)'],
  ['cos(x) cos(y) - sin(x) sin(y)', 'cos(x + y)'],
  ['sin(2x) cos(x) + cos(2x) sin(x)', 'sin(3x)'],
  // left as they are: nothing shorter
  ['sin(x) cos(x)', 'cos(x)·sin(x)'],
  ['tan(x)', 'tan(x)'],
  ['sin(x)^2', 'sin(x)^2'],
]);

suite('cas: trig identities hold', () => {
  test('every simplified form has its input\'s value', () => {
    for (const f of ['tan(x) + cot(x)', 'sin(x)^2 cos(x)^2', 'sin(x)^3 + sin(x) cos(x)^2', 'sin(x)/csc(x) + cos(x)/sec(x)', '(sec(x) - cos(x))/tan(x)', 'cos(3x)', 'sin(x + y) - sin(x - y)']) {
      const back = cas.simplify(f, { steps: false }).result.s;
      const original = mz(f).join(' ');
      for (const x of POINTS) assert(near(valueAt(back, x), valueAt(original, x)), `${f} → ${cas.simplify(f).text} at ${x}`);
    }
  });
  test('identities are proved exactly', () => {
    for (const [a, b] of [['sec(x)^2 - tan(x)^2', '1'], ['tan(x) + cot(x)', 'sec(x) csc(x)'], ['sin(x)^2/(1 - cos(x))', '1 + cos(x)'], ['cos(x)^4 - sin(x)^4', 'cos(2x)']]) {
      deepEqual(cas.equivalent(a, b), { equal: true, how: 'exact' }, `${a} = ${b}`);
    }
  });
  test('the trig shape is a step', () => {
    const ids = cas.simplify('sec(x)^2 - tan(x)^2').steps.map((s) => s.id);
    assert(ids.includes('simplify.trig'), ids.join(', '));
  });
});

// Found by calcvidnew (its README's "worked around" list) and by a sweep of ordinary course problems.
suite('cas: steps are a chain, and the answers a board can show', () => {
  const chain = (steps) => steps.every((s, i) => i === 0 || s.from === steps[i - 1].to);
  const shown = (s) => cas.format(parse(s));

  test('a linear substitution keeps its 1/a: ∫ e^(2x) dx = ½ ∫ e^u du', () => {
    const r = cas.integrate('e^(2x)', 'x');
    const sub = r.steps.find((s) => s.id === 'integrate.substitute');
    equal(shown(sub.to), '(∫ e^u du)/2');
    equal(sub.explanation, 'Let u = 2x, so du = 2 dx.');
    equal(shown(r.steps[r.steps.length - 1].from), 'e^u/2');
    equal(r.text, 'e^(2x)/2');
    equal(cas.integrate('1/(x - 3)', 'x').steps[0].explanation, 'Let u = x - 3, so du = dx.');
  });

  test('every integration step starts where the one before ended, and the last ends at the answer', () => {
    for (const f of ['e^(2x)', '3cos(3x + 1) + x', 'x sqrt(x + 1)', 'sin(x)^2 + cos(x)^2 + e^(-x)', 'x e^(x^2)', 'sin(x)^3', '1/(x^2 - 1)', 'x^2/(x^2 + 1)',
      '\\int_0^1 (2x + 1)^2 dx', '\\int_0^1 e^(2x) dx', '(1 + 1/x)/(1 - 1/x)']) {
      const r = cas.integrate(f);
      assert(chain(r.steps), `${f}: ${r.steps.map((s) => `${shown(s.from)} → ${shown(s.to)}`).join(' | ')}`);
      equal(cas.normal(parse(r.steps[r.steps.length - 1].to)).s, cas.normal(r.result).s, f);
    }
  });

  test('{ constant: true } adds + C, a name adds that name, and the options may come second', () => {
    equal(cas.integrate('e^(2x)', 'x', { constant: true }).text, 'e^(2x)/2 + C');
    equal(cas.integrate('e^(2x)', { constant: true }).text, 'e^(2x)/2 + C');
    equal(cas.integrate('x', 'x', { constant: 'k' }).text, 'x^2/2 + k');
    equal(cas.integrate('C x', 'x', { constant: true }).text, 'C·x^2/2 + c');
    equal(cas.integrate('x', { from: 0, to: 2 }).text, '2');
  });

  test('factoring takes the sign out of what is left: x(2x + 3) - x² is x(x + 3)', () => {
    equal(cas.factor('x(2x + 3) - x^2').text, 'x·(x + 3)');
    equal(cas.factor('x(2x + 3) - x^2').steps[0].explanation, 'Factor out x.');
    equal(cas.simplify('(x(2x + 3) - x^2)/(2x + 3)^2').text, 'x·(x + 3)/(2x + 3)^2');
    equal(cas.factor('2x^3 + 3x^2').text, 'x^2·(2x + 3)');
  });

  test('integrals: a fraction is canceled, and divided, before anything is multiplied out', () => {
    equal(cas.integrate('(1 + 1/x)/(1 - 1/x)', 'x').text, 'x + 2ln(|x - 1|)');
    equal(cas.integrate('(x + 1)/(x^2 + x)', 'x').steps[0].id, 'integrate.cancel');
    equal(cas.integrate('(x + 1)/(x - 1)', 'x').steps[0].id, 'integrate.divide');
  });
});

table('cas: solving a fraction, brackets, and letters beside the unknown', (x, v) => cas.solve(x, v, { steps: false }).text, [
  ['x/(x + 1) = 2', 'x = -2'],
  ['(x - 1)/(x + 2) = 3', 'x = -7/2'],
  ['x/(x - 1) = 1', 'no solution'],
  ['x/(x - 2) = 2/(x - 2)', 'no solution'],
  ['sqrt(x)/(x + 1) = 1/2', 'x = 1'],
  ['1/(1 + 1/x) = 2', 'x = -2'],
  ['x(x - 2) = 3', 'x = -1 or x = 3'],
  ['(x + 1)(x - 1) = 8', 'x = -3 or x = 3'],
  ['x(x + 1)(x + 2) = 6', 'x = 1'],
  ['a x + b x = c', 'x = c/(a + b)', 'x'],
  ['a x + b = c x + d', 'x = (-b + d)/(a - c)', 'x'],
  ['2x + pi x = 1', 'x = 1/(π + 2)'],
  ['x y + x = y', 'y = -x/(x - 1)', 'y'],
  ['a x/(x + b) = c', 'x = b·c/(a - c)', 'x'],
  ['x - c x/a = 1', 'x = a/(a - c)', 'x'],
]);

table('cas: fractions inside fractions are one fraction', (x, how) => text(cas[how](x, { steps: false })), [
  ['(1 + 1/x)/(1 - 1/x)', '(x + 1)/(x - 1)', 'cancel'],
  ['(1 + 1/x)/(1 - 1/x)', '(x + 1)/(x - 1)', 'simplify'],
  ['1/(1 - 1/x)', 'x/(x - 1)', 'simplify'],
  ['b c/(a(1 - c/a))', 'b·c/(a - c)', 'simplify'],
  ['((2x + 3)^2 - 2x^2 - 6x)/(2x + 3)^2', '(2x^2 + 6x + 9)/(2x + 3)^2', 'cancel'],
  ['((x^2 + 1)^3 + (x^2 + 1)^2)/(x^2 + 1)', '(x^2 + 1)·(x^2 + 2)', 'cancel'],
]);

table('cas: a derivative is canceled or multiplied out when that is shorter, never factored', (x) => text(cas.diff(x, 'x', { steps: false })), [
  ['(2x + 3)/x^2', '-2·(x + 3)/x^3'],
  ['x^3/(1 - x)', '-x^2·(2x - 3)/(x - 1)^2'],
  ['(x^2 + 3x)/(2x + 3)', '(2x^2 + 6x + 9)/(2x + 3)^2'],
  ['(x^3 + x^2)/(x + 1)^2', 'x·(x + 2)/(x + 1)^2'],
  ['x^2(2x + 3)', '6x^2 + 6x'],
  ['x^2 sin(3x)', '3x^2·cos(3x) + 2x·sin(3x)'],
  ['x^2 e^(-x)', '-x^2·e^(-x) + 2x·e^(-x)'],
]);

// More of what a board needs (0.3.3): every row operation of a system, the identity a trig step used, each shorter
// form simplify took, and one-sided limits through an absolute value.
suite('cas: systems a row at a time, named identities, sides of a limit', () => {
  const chain = (steps) => steps.every((s, i) => i === 0 || s.from === steps[i - 1].to);

  test('a system: one step for each thing done to an equation', () => {
    const r = cas.solveSystem(['x + y = 3', 'x - y = 1']);
    deepEqual(r.steps.map((s) => s.id), ['system.subtract', 'system.scale', 'system.subtract']);
    deepEqual(r.steps.map((s) => s.to), ['x y + 3 = -2 y * -2 = &', 'x y + 3 = y 1 = &', 'x 2 = y 1 = &']);
    equal(r.steps[0].explanation, 'Subtract the first equation from the second equation to eliminate x.');
    equal(r.steps[1].explanation, 'Divide the second equation by -2 so the coefficient of y is 1.');
    assert(chain(r.steps));
    equal(r.text, 'x = 2, y = 1');
  });
  test('a multiple is named, added when its sign is minus, and equations change places when they must', () => {
    const multiple = cas.solveSystem(['2x + 3y = 7', 'x - y = 1']);
    equal(multiple.steps.at(-1).explanation, 'Subtract 3/2 times the second equation from the first equation to eliminate y.');
    assert(chain(multiple.steps));
    const added = cas.solveSystem(['x + y = 3', '-x + y = 1']);
    equal(added.steps[0].id, 'system.add');
    equal(added.steps[0].explanation, 'Add the first equation to the second equation to eliminate x.');
    const swapped = cas.solveSystem(['y = 2', 'x + y = 3'], ['x', 'y']);
    equal(swapped.steps[0].id, 'system.swap');
    equal(swapped.steps[0].to, 'x y + 3 = y 2 = &');
    equal(swapped.text, 'x = 1, y = 2');
    const three = cas.solveSystem(['2x + 3y = 7', 'x - y = 1', 'x + z = 5']);
    equal(three.text, 'x = 2, y = 1, z = 3');
    assert(chain(three.steps) && three.steps.every((s) => s.from !== s.to && s.explanation));
  });
  test('a system with no solution, or many, still shows its working', () => {
    equal(cas.solveSystem(['x + y = 1', 'x + y = 2']).steps.at(-1).to, 'x y + 1 = 0 1 = &');
    assert(cas.solveSystem(['x + y = 1', '2x + 2y = 2']).steps.length > 0);
  });
  test('the trig step says which identity did the work', () => {
    const why = (x) => cas.simplify(x).steps.filter((s) => s.id === 'simplify.trig').map((s) => s.explanation);
    deepEqual(why('tan(x) cos(x)'), ['Rewrite tan, sec, csc, and cot in terms of sin and cos, then cancel.']);
    deepEqual(why('sec(x)^2 - tan(x)^2'), ['Rewrite in terms of sin and cos, and apply sin² + cos² = 1.']);
    assert(why('sin(2x)/(2 sin(x))')[0].startsWith('Expand the double angles'));
    assert(why('2 sin(x) cos(x)')[0].startsWith('Apply the double-angle formulas in reverse'));
  });
  test('a rule file can still word the trig step in one go, or each identity by itself', () => {
    const one = createCAS({ read: (t) => mz(t), rules: [{ messages: { 'simplify.trig.pythagorean': 'Pythagoras.' } }] });
    equal(one.simplify('sec(x)^2 - tan(x)^2').steps.at(-1).explanation, 'Pythagoras.');
    equal(one.simplify('tan(x) cos(x)').steps.at(-1).explanation, 'Rewrite tan, sec, csc, and cot in terms of sin and cos, then cancel.');
    const all = createCAS({ read: (t) => mz(t), rules: [{ messages: { 'simplify.trig': 'An identity.' } }] });
    equal(all.simplify('sec(x)^2 - tan(x)^2').steps.at(-1).explanation, 'An identity.');
    equal(all.simplify('tan(x) cos(x)').steps.at(-1).explanation, 'An identity.');
  });
  test('simplify shows each shorter form it took: multiplied out, then factored', () => {
    const r = cas.simplify('2x^2 + 2x(2x + 3)');
    deepEqual(r.steps.map((s) => s.id), ['simplify.expand', 'simplify.factor']);
    deepEqual(r.steps.map((s) => s.to), ['6 x 2 ^ * 6 x * +', '6 x * x 1 + *']);
    assert(chain(r.steps));
    for (const x of ['sin(x)^4 - cos(x)^4', '(x^2 - 1)/(x - 1) + 3', 'x^2(2x + 3) - x^2', 'sin(x)/(1 + cos(x)) + (1 + cos(x))/sin(x)']) {
      const steps = cas.simplify(x).steps;
      assert(chain(steps), `${x}: ${steps.map((s) => `${s.from} → ${s.to}`).join(' | ')}`);
      if (steps.length) equal(steps.at(-1).to, cas.simplify(x).result.s, x);
    }
  });
  test('from one side, an absolute value is opened by the sign inside: |x|/x', () => {
    const left = cas.limit('|x|/x', 'x', 0, { side: 'left' });
    equal(left.text, '-1');
    equal(left.steps[0].id, 'limit.abs');
    equal(left.steps[0].explanation, 'x is negative on this side, so |x| simplifies to -x.');
    equal(cas.limit('|x|/x', 'x', 0, { side: 'right' }).text, '1');
    equal(cas.limit('\\lim_{x \\to 2^-} \\frac{|x - 2|}{x - 2}').text, '-1');
    equal(cas.limit('|x|/x', 'x', '-\\infty').text, '-1');
    equal(cas.limit('|x|', 'x', 0).text, '0');                      // two-sided, and continuous: as before
    equal(cas.limit('x |x - 3|', 'x', 1, { side: 'left' }).text, '2');
  });
  test('a limit that does not exist says what each side does', () => {
    const jump = cas.limit('|x|/x', 'x', 0);
    equal(jump.exists, false);
    deepEqual([jump.left.s, jump.right.s], ['-1', '1']);
    const pole = cas.limit('1/x', 'x', 0);
    deepEqual([pole.left.s, pole.right.s], ['-∞', '∞']);
    const root = cas.limit('sqrt(x)', 'x', 0);
    deepEqual([root.left, root.right.s], [null, '0']);
    const swing = cas.limit('sin(1/x)', 'x', 0);
    deepEqual([swing.left, swing.right], [null, null]);
    equal('left' in cas.limit('sin(x)', 'x', '\\infty'), false);   // no sides out at ∞
  });
});

suite('cas: the steps of solve and limit are a chain over the whole line', () => {
  const chain = (steps) => steps.every((s, i) => i === 0 || s.from === steps[i - 1].to);

  test('each branch of "… or …" is worked in the line, and the last line is the answer', () => {
    const r = cas.solve('x^2 - 5x + 6 = 0', 'x');
    deepEqual(r.steps.map((s) => s.to), ['x 2 - x 3 - * 0 =', 'x 2 - 0 = x 3 - 0 = |', 'x 2 = x 3 - 0 = |', 'x 2 = x 3 = |']);
    equal(r.steps[0].from, 'x 2 ^ 5 x * - 6 + 0 =');
    deepEqual(r.steps[2].path, [0]);          // the first branch is where "move the terms" worked
    assert(chain(r.steps));
    equal(r.steps.at(-1).to, r.result.s);
  });
  test('an answer that fails its check leaves the line', () => {
    const r = cas.solve('sqrt(x + 1) = x - 1', 'x');
    assert(chain(r.steps), r.steps.map((s) => `${s.from} → ${s.to}`).join(' | '));
    const reject = r.steps.find((s) => s.id === 'solve.reject');
    equal(reject.from, 'x 0 = x 3 = |');
    equal(reject.to, 'x 3 =');
    equal(r.steps.at(-1).to, r.result.s);
  });
  test('every kind of equation the tables solve keeps the chain', () => {
    for (const eq of ['2x + 3 = 7', '|x - 1| = 3', 'x^2 + x - 1 = 0', 'x^3 - x = 0', 'e^(2x) - 3e^x + 2 = 0', 'x/(x + 1) = 2', 'x(x - 2) = 3', '1/x = 4', 'x^4 - 5x^2 + 4 = 0', 'sqrt(x) = -1', 'x^2 = 2', 'a x + b x = c']) {
      const r = cas.solve(eq, 'x');
      assert(chain(r.steps), `${eq}: ${r.steps.map((s) => `${s.from} → ${s.to}`).join(' | ')}`);
      if (r.result && r.steps.length) equal(r.steps.at(-1).to, r.result.s, eq);
    }
  });
  test('a limit worked on a part is a step of the whole expression', () => {
    const r = cas.limit('(1 + 1/x)^x', 'x', '\\infty');
    equal(r.text, 'e');
    assert(chain(r.steps), r.steps.map((s) => `${s.from} → ${s.to}`).join(' | '));
    for (const f of ['sin(x)/x', '(x^2 - 1)/(x - 1)', '(e^x - 1)/x', 'x sin(1/x)']) assert(chain(cas.limit(f, 'x', f.includes('- 1)/(x') ? 1 : 0).steps), f);
  });
  test('a trig equation says how often its answers repeat', () => {
    const period = (text) => { const r = cas.solve(text, 'x'); return [r.text, r.periodic, r.period && cas.format(r.period)]; };
    deepEqual(period('cos(2x) = 0'), ['x = -π/4 or x = π/4', true, 'π']);      // not 2π: the angle is 2x
    deepEqual(period('sin(x) = 1/2'), ['x = π/6 or x = 5π/6', true, '2π']);
    deepEqual(period('tan(3x) = 1'), ['x = π/12', true, 'π/3']);
    deepEqual(period('sin(x/2) = 0'), ['x = 0 or x = 2π', true, '4π']);
    deepEqual(period('sin(x^2) = 0').slice(1), [true, null]);                    // periodic, but not evenly
    deepEqual(period('sin(x) cos(2x) = 0'), ['x = -π/4 or x = 0 or x = π/4', true, 'π']);   // the branches differ: one period they share
    deepEqual(period('sin(x) cos(sqrt(2) x) = 0').slice(1), [true, null]);       // …and here they share none
    deepEqual(period('x^2 = 4').slice(1), [false, null]);
    deepEqual(period('sin(x) = 2'), ['no solution', false, null]);
  });
  test('d/dx x^x says the derivative of x is 1 once', () => {
    const why = cas.diff('x^x', 'x').steps[0].explanation;
    equal(why.split('The derivative of x is 1.').length - 1, 1, why);
  });
});

// Derivative applications (0.3.5): f' = 0 and f' > 0 for the functions a calculus course uses — a factor that is never
// zero (e^x), polynomials in x², a·sin + b·cos, sin² and cos² together, and trig answers listed on an interval.
suite('cas: solving what derivatives give', () => {
  const chain = (steps) => steps.every((s, i) => i === 0 || s.from === steps[i - 1].to);
  const solved = (text, interval) => cas.solve(text, 'x', interval ? { interval } : {});

  test('a shared power with a symbolic exponent is factored out', () => {
    equal(cas.factor('x e^x + e^x').text, 'e^x·(x + 1)');
    equal(cas.factor('x^2 2^x - 4 2^x').text, '2^x·(x - 2)·(x + 2)');
  });
  test('e^x is never 0: it is divided away, with a step that says so', () => {
    for (const [eq, want] of [['x e^x + e^x = 0', 'x = -1'], ['x e^x = 0', 'x = 0'], ['-x^2 e^(-x) + 2x e^(-x) = 0', 'x = 0 or x = 2'],
      ['x^2 e^x - 4 e^x = 0', 'x = -2 or x = 2'], ['e^x = 0', 'no solution']]) {
      const r = solved(eq);
      equal(r.text, want, eq);
      assert(r.steps.some((s) => s.id === 'solve.never-zero' || s.id === 'solve.never'), `${eq}: ${r.steps.map((s) => s.id)}`);
      assert(chain(r.steps), `${eq}: ${r.steps.map((s) => `${s.from} → ${s.to}`).join(' | ')}`);
    }
    equal(solved('x e^x + e^x = 0').steps.find((s) => s.id === 'solve.never-zero').explanation, 'e^x is never 0, so divide both sides by it.');
  });
  test('a polynomial in x^k: u = x^k first', () => {
    equal(solved('3x^4 + 2x^2 - 1 = 0').text, 'x = -sqrt(3)/3 or x = sqrt(3)/3');
    equal(solved('x^4 - 5x^2 + 4 = 0').text, 'x = -2 or x = -1 or x = 1 or x = 2');
    const r = solved('x^6 - 9x^3 + 8 = 0');
    equal(r.text, 'x = 1 or x = 2');
    deepEqual(r.unsolved, []);
    equal(r.steps[0].id, 'solve.substitute');
  });
  test('a·sin u + b·cos u = 0 is tan u = -b/a', () => {
    for (const [eq, want] of [['cos(x) - sin(x) = 0', 'x = π/4'], ['2 sin(x) + 2 sqrt(3) cos(x) = 0', 'x = -π/3'], ['sin(2x) + cos(2x) = 0', 'x = -π/8']]) {
      const r = solved(eq);
      equal(r.text, want, eq);
      assert(r.steps.some((s) => s.id === 'solve.sin-cos'), eq);
    }
    equal(cas.format(solved('sin(2x) + cos(2x) = 0').period), 'π/2');
  });
  test('sin² and cos² together: written in one of them', () => {
    const r = solved('2cos(x)^2 + sin(x) - 1 = 0');
    equal(r.text, 'x = -π/6 or x = π/2 or x = 7π/6');
    assert(r.steps.some((s) => s.id === 'solve.pythagorean'));
    equal(solved('cos(x)^2 - sin(x)^2 = 0').text, 'x = -π/4 or x = π/4');
  });
  test('on an interval: every answer in it, each repeat of a repeating one', () => {
    const r = solved('sin(2x) = 1/2', ['0', '2pi']);
    equal(r.text, 'x = π/12 or x = 5π/12 or x = 13π/12 or x = 17π/12');
    deepEqual(r.interval.map((n) => cas.format(n)), ['0', '2π']);
    equal(r.periodic, false);
    assert(r.steps.some((s) => s.id === 'solve.interval'));
    assert(chain(r.steps), r.steps.map((s) => `${s.from} → ${s.to}`).join(' | '));
    equal(solved('cos(x) - sin(x) = 0', ['0', '2pi']).text, 'x = π/4 or x = 5π/4');
    equal(solved('tan(x) = 1', ['-pi', 'pi']).text, 'x = -3π/4 or x = π/4');
    equal(solved('x^2 - 4 = 0', ['0', '5']).text, 'x = 2');                          // not periodic: only filtered
    throws(() => solved('sin(x) = 0', ['0', '10000pi']), 'more than 200');
    throws(() => solved('sin(x) = 0', ['1', '0']), 'starts after it ends');
  });
  test('an inequality on an interval: a sign chart between its ends, trig too', () => {
    equal(solved('cos(x) - sin(x) > 0', ['0', '2pi']).intervals, '[0, π/4) ∪ (5π/4, 2π]');
    equal(solved('-sin(x) - cos(x) > 0', ['0', '2pi']).intervals, '(3π/4, 7π/4)');
    equal(solved('x^3 - 3x ≥ 0', ['0', '3']).intervals, '{0} ∪ [sqrt(3), 3]');
    equal(solved('x^2 - 1 < 0', ['0', '3']).intervals, '[0, 1)');
    equal(solved('cos(x) > 2', ['0', '2pi']).intervals, '∅');
    equal(solved('sin(x) > 0').text, 'no exact solution found for x');              // no interval: as before
  });
  test("f' and f'' of a course's functions: critical points, increasing, inflection, concave up", () => {
    const study = (f, interval) => {
      const d1 = cas.diff(f, 'x').result, d2 = cas.diff(d1, 'x').result;
      const o = interval ? { interval } : {};
      return [cas.solve(cas.format(d1) + ' = 0', 'x', o).text, cas.solve(cas.format(d1) + ' > 0', 'x', o).intervals,
        cas.solve(cas.format(d2) + ' = 0', 'x', o).text, cas.solve(cas.format(d2) + ' > 0', 'x', o).intervals];
    };
    deepEqual(study('x e^x'), ['x = -1', '(-1, ∞)', 'x = -2', '(-2, ∞)']);
    deepEqual(study('x^2 e^(-x)'), ['x = 0 or x = 2', '(0, 2)', 'x = -sqrt(2) + 2 or x = sqrt(2) + 2', '(-∞, -sqrt(2) + 2) ∪ (sqrt(2) + 2, ∞)']);
    deepEqual(study('(x^2 - 1)/(x^2 + 1)'), ['x = 0', '(0, ∞)', 'x = -sqrt(3)/3 or x = sqrt(3)/3', '(-sqrt(3)/3, sqrt(3)/3)']);
    deepEqual(study('sin(x) + cos(x)', ['0', '2pi']), ['x = π/4 or x = 5π/4', '[0, π/4) ∪ (5π/4, 2π]', 'x = 3π/4 or x = 7π/4', '(3π/4, 7π/4)']);
    deepEqual(study('x - 2 sin(x)', ['0', '2pi']), ['x = π/3 or x = 5π/3', '(π/3, 5π/3)', 'x = 0 or x = π or x = 2π', '(0, π)']);
  });
});

// Detail levels (0.3.5): brief keeps the steps that carry the idea, normal is the default, full writes out what the
// others do in passing — d/dx x = 1, the numbers before the like terms, the same done to both sides of an equation.
suite('cas: three levels of detail', () => {
  const chain = (steps) => steps.every((s, i) => i === 0 || s.from === steps[i - 1].to);
  const ids = (r) => r.steps.map((s) => s.id);
  const at = (f, d) => f(d);
  test('brief keeps the product rule and leaves out the sum rule and constants', () => {
    const d = (detail) => cas.diff('sqrt(x^2+1) ln(x)', 'x', { steps: detail });
    // in reading order: the square root's inside before the log
    deepEqual(ids(d('brief')), ['d-product', 'd-sqrt', 'd-power-of-variable', 'd-ln']);
    assert(ids(d('normal')).includes('d-sum') && ids(d('normal')).includes('d-constant'));
    equal(d('brief').text, d('normal').text);
    assert(chain(d('brief').steps));
    deepEqual(ids(cas.diff('3x^4 - 2x + 7', 'x', { steps: 'brief' })).length, 1);
  });
  test('brief keeps an identity (sin² + cos² = 1 is the whole point) and the factoring', () => {
    assert(cas.simplify('sin(x)^2 + cos(x)^2', { steps: 'brief' }).steps.length >= 1);
    deepEqual(ids(cas.solve('x^2 - 5x + 6 = 0', 'x', { steps: 'brief' })), ['solve.factor', 'solve.zero-product']);
    deepEqual(ids(cas.solve('2x + 3 = 7', 'x', { steps: 'brief' })), []);          // moving terms: nothing to see
  });
  test('full writes out what the others do in passing', () => {
    deepEqual(ids(cas.solve('2x + 3 = 7', 'x', { steps: 'full' })), ['solve.both-subtract', 'solve.each-side', 'solve.both-divide', 'solve.each-side']);
    deepEqual(cas.solve('2x + 3 = 7', 'x', { steps: 'full' }).steps.map((s) => s.explanation), ['Subtract 3 from both sides.', 'Simplify each side.', 'Divide both sides by 2.', 'Simplify each side.']);
    // one term at a time: the unknown's first
    deepEqual(cas.solve('3x - 6 = 2x + 5', 'x', { steps: 'full' }).steps.filter((s) => s.id.startsWith('solve.both')).map((s) => s.explanation), ['Subtract 2x from both sides.', 'Add 6 to both sides.']);
    // inside "… or …" too
    const q = cas.solve('x^2 - 5x + 6 = 0', 'x', { steps: 'full' });
    deepEqual(ids(q).filter((id) => id.startsWith('solve.both')), ['solve.both-add', 'solve.both-add']);
    // the numbers, then the like terms
    deepEqual(ids(cas.simplify('2*3x + 4x - 1 + 5', { steps: 'full' })), ['normal.numbers', 'normal.collect']);
    equal(cas.solve('3(x - 2) + 4 = 2x + 2*3', 'x', { steps: 'full' }).steps[1].explanation, 'Expand the parentheses and combine like terms.');
    // the numbers where they stand: through a product (2·3x), across a sum (4 − 1), like terms left for the next step
    equal(cas.simplify('2*3x + 4 - 1 + 4x', { steps: 'full' }).steps[0].to, '6 x * 3 + 4 x * +');
    // …and one step when working out the numbers is all there is (3·4x³ − 2·1 + 0), or only a fraction is left to reduce
    deepEqual(ids(cas.diff('3x^4 - 2x + 7', 'x', { steps: 'full' })).slice(-2), ['d-constant', 'normal']);
    deepEqual(ids(cas.diff('(2x+1)/4', 'x', { steps: 'full' })).slice(-2), ['d-constant', 'normal']);
    // ·1 and a first power go with the numbers: with nothing to collect after them, that is the one closing step
    deepEqual(ids(cas.diff('x^2 sin(x)', 'x', { steps: 'full' })).slice(-2), ['d-variable', 'normal.numbers']);
    equal(cas.diff('x^2 sin(x)', 'x', { steps: 'full' }).steps.at(-1).to, '2 x * x sin * x 2 ^ x cos * +');
    // no line turns a fraction into a decimal (2⁻¹ is not written 0.5)
    assert(cas.simplify('2^(-1) x + 2*3x', { steps: 'full' }).steps.every((s) => !/\d\.\d/.test(s.to)));
    // d/dx x = 1 on its own
    assert(cas.diff('x^2 sin(x)', 'x', { steps: 'full' }).steps.length > cas.diff('x^2 sin(x)', 'x').steps.length);
    for (const r of [q, cas.solve('3(x - 2) + 4 = 2x + 2*3', 'x', { steps: 'full' }), cas.solve('2sin(x) - 1 = 0', 'x', { steps: 'full' })]) assert(chain(r.steps));
    // a side that is 0 on both lines: divided all the same, no division by zero (2/(3∛x) = 0)
    equal(cas.solve('2/(3 root(3, x)) = 0', 'x', { steps: 'full' }).text, 'no solution');
  });
  test('every level gives the same answer', () => {
    for (const [f, call] of [['x^2 - 5x + 6 = 0', (d) => cas.solve('x^2 - 5x + 6 = 0', 'x', { steps: d })], ['int', (d) => cas.integrate('1/(x^2-1)', 'x', { steps: d })],
      ['lim', (d) => cas.limit('(1 + 1/x)^x', 'x', 'infinity', { steps: d })], ['simp', (d) => cas.simplify('2*3x + 4x - 1 + 5', { steps: d })]]) {
      equal(new Set(['brief', 'normal', 'full'].map((d) => at(call, d).text)).size, 1, f);
    }
  });
});

// Implicit differentiation (0.3.6): letters that depend on the variable, both sides differentiated, solved for a derivative.
suite('cas: implicit differentiation', () => {
  const chain = (steps) => steps.every((s, i) => i === 0 || s.from === steps[i - 1].to);
  const plain = createCAS();   // postfix in: for working with the steps' lines
  /** A number for an expression in x and y (postfix), at a point. */
  const at = (node, x, y) => Number(plain.approximate(plain.substitute(node, { x: String(x), y: String(y) }).result, { digits: 12 }).text.replace('−', '-'));
  /** dy/dx found is -F_x/F_y, with F = left - right (at points off the curve too: nothing uses the equation itself). */
  function agrees(text, r) {
    const [L, R] = mz(text).join(' ').split(' ').at(-1) === '=' ? cas.node(text).args : [cas.node(text), plain.node('0')];
    const F = `${L.s} ${R.s} -`;
    const Fx = plain.diff(F, 'x', { steps: false }).result, Fy = plain.diff(F, 'y', { steps: false }).result;
    for (const [x, y] of [[0.7, 1.3], [1.9, 0.4]]) {
      const want = -at(Fx, x, y) / at(Fy, x, y), got = at(r.derivative, x, y);
      if (Number.isNaN(want) && Number.isNaN(got)) continue;
      assert(Math.abs(want - got) <= 1e-8 * Math.max(1, Math.abs(want)), `${text}: ${r.text} is ${got} at (${x}, ${y}), -Fx/Fy is ${want}`);
    }
  }
  const CURVES = ['x^2 + y^2 = 25', 'x^3 + y^3 = 6 x y', 'x^2 y + y^3 = x', 'sin(x y) = x', 'e^(x y) = x + y', 'ln(y) = x^2', 'sqrt(x) + sqrt(y) = 1', 'y = x^2', 'x = y^2',
    'y/x + x/y = 3', 'cos(x + y) = y', 'x e^y = y', 'ln(x y) = x + y', 'x^2 y^2 = 1', 'sqrt(x y) = x', 'y sin(x) = x cos(y)', '(x + y)^2 = x', '1/x + 1/y = 1', 'y^2 = x^3',
    'tan(x y) = y', 'e^y = x', 'x^(2/3) + y^(2/3) = 4', 'y^5 + x y = 3', 'sin(y) = x', 'x = sec(y)', 'y^y = x', 'x^y = y^x', 'arctan(y/x) = x'];

  test('diff with dependent letters: their derivatives stay, every other letter is a constant', () => {
    equal(cas.diff('x y^2', 'x').text, 'y^2');
    equal(cas.diff('x y^2', 'x', { dependent: 'y' }).text, '2x·y·(dy/dx) + y^2');
    equal(cas.diff('x^2 + y^2', 't', { dependent: ['x', 'y'] }).text, '2x·(dx/dt) + 2y·(dy/dt)');
    equal(cas.diff('a y^2', 'x', { dependent: ['y'] }).text, '2a·y·(dy/dx)');            // a is still a constant
    deepEqual(cas.diff('sin(y)', 'x', { dependent: ['y', 'x'] }).dependent, ['y']);       // the variable is not its own dependent
    equal(cas.diff('x y^2', 'x').dependent, undefined);
    // the setting does not outlive the call
    equal(cas.diff('y^2', 'x').text, '0');
    throws(() => cas.diff('y^2', 'x', { dependent: ['x + 1'] }));
  });
  test('dy/dx from an equation, the same at every level, each a chain to the answer', () => {
    equal(cas.implicit('x^2 + y^2 = 25').text, 'dy/dx = -x/y');
    equal(cas.implicit('x^3 + y^3 = 6 x y').text, 'dy/dx = -(x^2 - 2y)/(y^2 - 2x)');
    equal(cas.implicit('ln(y) = x^2').text, 'dy/dx = 2x·y');
    equal(cas.implicit('sin(y) = x').text, 'dy/dx = sec(y)');
    for (const text of CURVES) {
      const texts = new Set();
      for (const steps of ['brief', 'normal', 'full']) {
        const r = cas.implicit(text, { steps });
        agrees(text, r);
        assert(chain(r.steps), `${text} (${steps}): the steps are not a chain`);
        equal(r.steps[0].id, 'implicit.both-sides', text);
        equal(r.steps.at(-1).to, r.result.s, `${text} (${steps}): the last line is the answer`);
        equal(r.result.args[0].s, 'y x der');
        texts.add(r.text);
      }
      equal(texts.size, 1, `${text}: ${[...texts].join(' | ')}`);
      equal(cas.implicit(text, { steps: false }).steps.length, 0);
    }
  });
  test('the steps: both sides, each rule in place, then the terms with dy/dx collected and divided', () => {
    const r = cas.implicit('x^2 + y^2 = 25');
    deepEqual(r.steps.map((s) => s.id), ['implicit.both-sides', 'd-sum', 'd-power-of-variable', 'd-power-chain', 'd-constant', 'solve.move', 'solve.divide']);
    deepEqual(r.steps.map((s) => plain.format(plain.node(s.to))), ['d/dx (x^2 + y^2) = d/dx (25)', 'd/dx (x^2) + d/dx (y^2) = d/dx (25)', '2x + d/dx (y^2) = d/dx (25)',
      '2x + 2y·(dy/dx) = d/dx (25)', '2x + 2y·(dy/dx) = 0', '2y·(dy/dx) = -2x', 'dy/dx = -x/y']);
    equal(r.steps[0].explanation, 'Differentiate both sides with respect to x, treating y as a function of x (by the chain rule, d/dx (y^2) is 2y·(dy/dx)).');
    equal(r.steps[3].explanation, 'Bring down 2, subtract 1 from the exponent, and multiply by the derivative of y.');
    equal(r.steps[5].explanation, 'Move the dy/dx terms to the left and everything else to the right.');   // the stand-in letter is never seen
    equal(plain.format(r.differentiated), '2y·(dy/dx) + 2x = 0');
    assert(r.steps.every((s) => !/′/.test(`${s.from} ${s.to} ${s.explanation}`)));
    // brief: the solving is folded away, and the answer still has its line
    deepEqual(cas.implicit('x^2 + y^2 = 25', { steps: 'brief' }).steps.map((s) => s.id), ['implicit.both-sides', 'd-power-of-variable', 'd-power-chain', 'implicit.solve']);
    equal(cas.implicit('x^2 + y^2 = 25', { steps: 'brief' }).steps.at(-1).explanation, 'Solve for dy/dx: move its terms to one side, move the rest to the other, and divide by its coefficient.');
    // nothing to solve: y = x² is done when both sides are differentiated
    deepEqual(cas.implicit('y = x^2').steps.map((s) => s.id), ['implicit.both-sides', 'd-power-of-variable']);
    // full: the same done to both sides, written out
    assert(cas.implicit('x^2 + y^2 = 25', { steps: 'full' }).steps.some((s) => s.id === 'solve.both-divide'));
  });
  test('which letters depend, on what, and which derivative is wanted', () => {
    const told = (text, options) => { const r = cas.implicit(text, options); return [r.text, r.variable, r.dependent.join(','), r.for].join(' | '); };
    equal(told('x^2 + y^2 = 25'), 'dy/dx = -x/y | x | y | y');
    // a t in the equation: by t, with x and y depending on it
    equal(told('x^2 + y^2 = t'), 'dy/dt = (-2x·(dx/dt) + 1)/(2y) | t | x,y | y');
    // related rates: by t when asked, the radius a constant unless it is named
    equal(told('x^2 + y^2 = r^2', { variable: 't' }), 'dy/dt = -x·(dx/dt)/y | t | x,y | y');
    equal(told('x^2 + y^2 = r^2', { variable: 't', dependent: ['x', 'y', 'r'], for: 'r' }), 'dr/dt = (x·(dx/dt) + y·(dy/dt))/r | t | x,y,r | r');
    equal(told('x^2 + y^2 = 25', { variable: 't', for: 'x' }), 'dx/dt = -y·(dy/dt)/x | t | x,y | x');
    equal(told('A = pi r^2', { variable: 't', dependent: ['A', 'r'] }), 'dA/dt = 2π·r·(dr/dt) | t | A,r | A');
    // a derivative asked for by name makes its letter depend, beside the defaults
    equal(told('A = pi r^2', { variable: 't', for: 'A' }), 'dA/dt = 0 | t | A | A');                       // r was not said to change
    equal(told('x^2 + y^2 = z^2', { variable: 't', for: 'z' }), 'dz/dt = (x·(dx/dt) + y·(dy/dt))/z | t | x,y,z | z');
    equal(told('A = pi r^2', { variable: 't', dependent: ['r'], for: 'A' }), 'dA/dt = 2π·r·(dr/dt) | t | r,A | A');   // …and beside the letters given
    // x as a function of y
    equal(told('x y = 1', { variable: 'y', dependent: 'x' }), 'dx/dy = -x/y | y | x | x');
    // the forms it reads: d/dx(equation), an expression (= 0)
    equal(told('d/dx(x^2 + y^2 = 25)'), 'dy/dx = -x/y | x | y | y');
    equal(told('d/dt(x^2 + y^2 = 25)'), 'dy/dt = -x·(dx/dt)/y | t | x,y | y');
    equal(told('x^2 + y^2 - 25'), 'dy/dx = -x/y | x | y | y');
    // a letter already named like the stand-in is no trouble
    equal(cas.implicit('y′ x + y^2 = 1').text, 'dy/dx = -y′/(2y)');
  });
  test('what cannot be done says why', () => {
    throws(() => cas.implicit('x^2 = 4'), 'no letter here depends on x');
    throws(() => cas.implicit('x^2 + y^2 = 25', { for: 'x' }), 'x does not depend on x');
    throws(() => cas.implicit('x^2 + y^2 = 25', { dependent: ['y', 'z'], for: 'z' }), 'no z in the equation');
    throws(() => cas.implicit('x^2 + y^2 = 25', { variable: 'x + 1' }), 'not a variable name');
    throws(() => cas.implicit('x + y > 2'), 'one equation');
    throws(() => cas.implicit('x = 2', { dependent: ['y'], for: 'y' }), 'no y in the equation');
  });
  test('a sum left in brackets is solved as it stands: c·(a·x + b) = d with letters', () => {
    equal(cas.solve('cos(a) (b x + c) = 1', 'x').text, 'x = (-c + 1/cos(a))/b');
    equal(cas.solve('a (x + 1) = b', 'x').text, 'x = b/a - 1');
  });
});

// The notation MathZetta 1.6 reads and the CAS carries without working out: its own text format writes it as it is written.
suite('cas: notation carried, written as it is on paper', () => {
  test('relations, set operations and a range between their operands; a norm in its bars', () => {
    for (const [input, want] of [['a \\parallel b', 'a ∥ b'], ['A \\subseteq B', 'A ⊆ B'], ['A \\setminus B', 'A ∖ B'], ['f \\circ g', 'f ∘ g'], ['x \\sim N', 'x ∼ N'],
      ['(a + b) \\otimes c', '(a + b) ⊗ c'], ['a \\ll b + 1', 'a ≪ b + 1'], ['P(A \\mid B)', 'P·(A ∣ B)'], ['0.67 to 0.71', '67/100‥71/100'],
      ['\\|x\\|', '‖x‖'], ['\\|x - y\\|^2', '‖x - y‖^2'], ['2 \\|x\\| + 1', '2‖x‖ + 1']]) {
      equal(cas.simplify(input).text, want, input);
    }
  });
  test('a relation with a side missing is written without it', () => {
    equal(cas.simplify('\\le 4').text, '≤ 4');
    equal(cas.simplify('x =').text, 'x =');
  });
});
