// Limits where L'Hôpital's rule alone goes nowhere: growth (src/cas/growth.js), series (src/cas/series.js), and the
// indeterminate forms with trig poles, logarithms and exponentials.

import { suite, test, equal, assert, deepEqual, throws } from './harness.js';
import { parse as mz } from 'mathzetta';
import { createCAS } from '../src/cas/index.js';
import { parse } from '../src/index.js';
import { normal, Q } from '../src/cas/form.js';
import { seriesAt } from '../src/cas/series.js';
import { growthOf, order } from '../src/cas/growth.js';

const cas = createCAS({ read: (t) => mz(t) });
const limit = (f, to) => {
  const [, point, side] = /^(.*?)([⁺⁻]?)$/.exec(to);
  return cas.limit(f, 'x', point, side ? { side: side === '⁺' ? 'right' : 'left' } : {});
};
const ids = (f, to) => limit(f, to).steps.map((s) => s.id);

/** The answers, each with steps that follow one another and an explanation with nothing left unfilled. */
const answers = (name, rows) => suite(`limits: ${name}`, () => {
  for (const [f, to, want] of rows) {
    test(`${f} as x → ${to}: ${want}`, () => {
      const r = limit(f, to);
      equal(r.text, want);
      r.steps.forEach((s, i) => {
        if (i) equal(s.from, r.steps[i - 1].to, `${s.id} starts where the step before ended`);
        assert(s.explanation && !/[{}]|undefined/.test(s.explanation), `${s.id} says "${s.explanation}"`);
      });
    });
  }
});

answers('one part outgrows the other', [
  ['e^x/x^8', '∞', '∞'], ['x^15 e^(-2x)', '∞', '0'], ['x^3 e^x', '-∞', '0'], ['x^2 ln(x)^3', '0⁺', '0'],
  ['ln(x)^5/x', '∞', '0'], ['sqrt(x) ln(x)', '0⁺', '0'], ['ln(ln(x))/ln(x)', '∞', '0'], ['e^(-1/x)/x^3', '0⁺', '0'],
  ['e^(-1/x^2)/x^4', '0', '0'], ['5^x/7^x', '∞', '0'], ['e^(x^2)/e^(5x)', '∞', '∞'], ['4^x/x!', '∞', '0'],
  ['x^(1^x - 1)', '0', '1'], ['x!/x^x', '∞', '0'], ['e^(sqrt(x))/x^3', '∞', '∞'],
]);
answers('the fastest-growing terms', [
  ['(e^x - 2x)/(3e^x + x^2)', '∞', '1/3'], ['(e^(2x) - e^(-2x))/(e^(2x) + e^(-2x))', '-∞', '-1'], ['(3^x + 4^x)/(4^x - 5)', '∞', '1'],
  ['e^x - x^5', '∞', '∞'], ['x - 3ln(x)', '∞', '∞'], ['ln(x) - sqrt(x)', '∞', '-∞'], ['(x^2 + ln(x))/(2x^2 - x)', '∞', '1/2'],
  ['sinh(x)/e^x', '∞', '1/2'], ['(3^x + 7^x)^(1/x)', '∞', '7'], ['(x + sin(x))/(x - cos(x))', '∞', '1'], ['x!/(x! + 3^x)', '∞', '1'],
]);
answers('the first terms of a series', [
  ['1/sin(x)^2 - 1/x^2', '0', '1/3'], ['1/x^2 - cot(x)^2', '0', '2/3'], ['(x cos(x) - sin(x))/(x^2 sin(x))', '0', '-1/3'],
  ['(sin(x)/x)^(1/x^2)', '0', '1/root(6, e)'], ['cos(x)^(1/x^2)', '0', '1/sqrt(e)'], ['(arctan(x) - x)/x^3', '0', '-1/3'],
  ['(e^(x^2) - 1 - x^2)/x^4', '0', '1/2'],
]);
answers('tan, cot, sec and csc at a pole', [
  ['x cot(2x)', '0', '1/2'], ['sin(3x) csc(4x)', '0', '3/4'], ['csc(2x) - cot(2x)', '0', '0'], ['sec(x) - tan(x)', 'pi/2', '0'],
  ['(pi - 2x) tan(x)', 'pi/2', '2'], ['1/x - cot(x)', '0', '0'], ['(1 + sin(2x))^(cot(x))', '0⁺', 'e^2'], ['cot(x)', 'pi/2', '0'],
]);
answers('logarithms, roots, powers', [
  ['ln(3x + 1) - ln(x)', '∞', 'ln(3)'], ['ln(x) - ln(sin(2x))', '0⁺', 'ln(1/2)'], ['2ln(x) - ln(x^2 + 5)', '∞', '0'], ['ln(e^x + 4) - x', '∞', '0'],
  ['(x^(1/3) - 3)/(x - 27)', '27', '1/27'], ['ln(x)/x^(1/4)', '∞', '0'], ['x^(1/3) - x', '-∞', '∞'],
  ['x^(tan(x))', '0⁺', '1'], ['sin(x)^(sin(x))', '0⁺', '1'], ['(1 + a/x)^(b x)', '∞', 'e^(a·b)'], ['x e^(2/x) - x', '∞', '2'],
  ['sin(x)^2/x', '∞', '0'], ['cos(x)^3/(x^2 + 1)', '∞', '0'],
]);

suite('limits: which method, and what it says', () => {
  test('a few rounds of L\'Hôpital\'s rule as before, growth where it would take many', () => {
    deepEqual(ids('x^2/e^x', '∞'), ['limit.lhopital', 'limit.lhopital']);
    deepEqual(ids('x^9/e^x', '∞'), ['limit.growth']);
    deepEqual(ids('(x - sin(x))/x^3', '0'), ['limit.lhopital', 'limit.lhopital', 'limit.lhopital']);
    deepEqual(ids('1/sin(x)^2 - 1/x^2', '0'), ['limit.combine', 'limit.series']);
  });
  test('a quotient typed as one stays one', () => {
    equal(cas.limit('x^2/e^x', 'x', '∞').steps[0].from, 'x 2 ^ e x ^ /');
  });
  test('each kind of growth in its own words', () => {
    const last = (f) => limit(f, '∞').steps.at(-1).explanation;
    equal(last('e^x/x^8'), 'As x → ∞, e^x outgrows x^8, as an exponential outgrows every power: e^x/x^8 goes to ∞.');
    equal(last('ln(x)^6/x'), 'As x → ∞, x outgrows ln(x)^6, as a power outgrows every logarithm: ln(x)^6/x goes to 0.');
    equal(last('4^x/x!'), 'As x → ∞, x! outgrows 4^x, as a factorial outgrows every exponential: 4^x/x! goes to 0.');
    equal(last('5^x/7^x'), 'As x → ∞, 7^x outgrows 5^x: its exponent grows faster. So 5^x/7^x goes to 0.');
    equal(last('(3^x + 4^x)/(4^x - 5)'), 'As x → ∞, the terms that grow fastest decide: 3^x + 4^x behaves like 4^x, and 4^x - 5 like 4^x.');
  });
  test('∞ − ∞ whose parts have a pole: no word of a side that is not the answer\'s', () => {
    deepEqual(ids('1/x - 1/sin(x)', '0').slice(0, 1), ['limit.combine']);
  });
  test('sides that differ, said of the whole of it', () => {
    equal(limit('e^(1/x)', '0').reason, 'from the left it goes to 0, from the right to ∞');
    equal(limit('1/x', '0').reason, 'from the left it goes to -∞, from the right to ∞');
    equal(limit('sin(x)/|x^3|', '0').exists, false);
  });
  test('refused rather than guessed: a letter whose sign decides, an oscillation that grows', () => {
    throws(() => limit('e^(a x)', '∞'), '');
    equal(limit('x sin(x)', '∞').exists, false);
  });
});

suite('limits: the series and the sizes behind them', () => {
  const terms = (f, a, side = 0) => { const s = seriesAt(normal(cas.node(f)), 'x', a, side, 4); return s && (s.zero ? '0' : `t^${s.val}${s.q > 1 ? `/${s.q}` : ''}: ${s.c.slice(0, 4).join(', ')}`); };
  const zero = { fin: Q.ZERO };
  test('Taylor and Laurent series with exact coefficients', () => {
    equal(terms('sin(x)', zero), 't^1: 1, 0, -1/6, 0');
    equal(terms('tan(x) - x', zero), 't^3: 1/3, 0, 2/15, 0');
    equal(terms('ln(1 + x)', zero), 't^1: 1, -1/2, 1/3, -1/4');
    equal(terms('cot(x)', zero), 't^-1: 1, 0, -1/3, 0');
    equal(terms('arcsin(x)', zero), 't^1: 1, 0, 1/6, 0');
    equal(terms('sqrt(1 + x)', zero), 't^0: 1, 1/2, -1/8, 1/16');
    equal(terms('sqrt(x^2 + x) - x', { inf: 1 }), 't^0: 1/2, -1/8, 1/16, -5/128');
    equal(terms('sqrt(x + 1) - sqrt(x)', { inf: 1 }), 't^1/2: 1/2, 0, -1/8, 0');
  });
  test('none where there is none: ln x at 0, |x| written as a root from both sides, coefficients that are no fractions', () => {
    equal(terms('ln(x)', zero), null);
    equal(terms('sqrt(x^2)', zero), null);
    equal(terms('sqrt(x^2)', zero, 1), 't^1: 1, 0, 0, 0');
    equal(terms('2^x', zero), null);
  });
  test('sizes: exponentials, powers, logarithms, in that order', () => {
    const at = (f) => order(growthOf(normal(cas.node(f)), 'x', { inf: 1 }, 1));
    deepEqual(['e^x/x^100', 'x/ln(x)^100', 'ln(x)/ln(ln(x))^9', 'x^2/(3x^2 + 1)', 'x^x/x!', '2^x/x!', 'e^(-x) x^7'].map(at), [1, 1, 1, 0, 1, -1, -1]);
    equal(growthOf(normal(cas.node('sin(x)')), 'x', { inf: 1 }, 1), null);
  });
});
