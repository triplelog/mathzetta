// Systems that are not linear, or have letters beside the unknowns (src/cas/systems.js): every solution is put back in
// the equations as they were given, none of the ones known to be there may be missing, and the steps read on.

import { suite, test, equal, assert, throws } from './harness.js';
import { parse as mz } from 'mathzetta';
import { createCAS } from '../src/cas/index.js';
import { numberAt } from '../src/cas/kernels.js';

const cas = createCAS({ read: (t) => mz(t) });
const LETTERS = { a: 1.7, b: 0.6, c: -1.3, k: 2.2 };

function solved(equations, vars, want, status, id) {
  const r = cas.solveSystem(equations, vars);
  const label = equations.join(', ');
  equal(r.text, want);
  equal(r.status, status, label);
  equal(r.solutions.length, status === 'none' || status === 'many' ? 0 : status === 'one' ? 1 : r.solutions.length);
  assert(status !== 'several' || r.solutions.length > 1, label);
  equal(r.solution, status === 'one' ? r.solutions[0] : null);
  for (const s of r.solutions) {
    const at = { ...LETTERS, ...Object.fromEntries(Object.entries(s).map(([v, n]) => [v, numberAt(n, LETTERS)])) };
    for (const e of equations) {
      const [l, right] = cas.node(e).args.map((side) => numberAt(side, at));
      assert(Math.abs(l - right) < 1e-9 * Math.max(1, Math.abs(l)), `${label}: ${e} is ${l} = ${right} at ${JSON.stringify(at)}`);
    }
  }
  let line = null;
  for (const s of r.steps) {
    if (line !== null) equal(s.from, line, `${label}: "${s.name}" starts where the step before ended`);
    line = s.to;
    assert(s.explanation && !/\{[^ ]|undefined/.test(s.explanation), `${label}: ${s.id} says "${s.explanation}"`);
  }
  if (id) assert(r.steps.some((s) => s.id === id), `${label}: ${id} is not among ${r.steps.map((s) => s.id)}`);
  return r;
}
const table = (name, vars, rows) => suite(name, () => {
  for (const [equations, want, status, id] of rows) test(`${equations} → ${want}`, () => solved(equations.split(', '), vars, want, status, id));
});

table('systems: one unknown put in the other equation', ['x', 'y'], [
  ['y = x^2 - 3, y = 2x', 'x = -1, y = -2 or x = 3, y = 6', 'several', 'system.substitute'],
  ['x + y = 9, x*y = 14', 'x = 2, y = 7 or x = 7, y = 2', 'several', 'system.back'],
  ['x^2 + y^2 = 13, y = x + 1', 'x = -3, y = -2 or x = 2, y = 3', 'several'],
  ['y = x^2 + 4, y = x', 'no solution', 'none', 'solve.no-real'],
  ['y = x^2, y = 6x - 9', 'x = 3, y = 9', 'one'],
  ['x*y - x + y = 1, 3x - 3y = 6', 'x = -1, y = -3 or x = 3, y = 1', 'several'],
  ['x*y + x - y = 2, -2x - 2y = -4', 'x = 2, y = 0', 'one', 'solve.expand'],
  ['x/y = 4, x - y = 6', 'x = 8, y = 2', 'one'],
  ['sqrt(x) = y, x = y + 6', 'x = 9, y = 3', 'one'],
]);
table('systems: each unknown in one shape', ['x', 'y'], [
  ['x^2 + y^2 = 10, x^2 - y^2 = 8', 'x = -3, y = -1 or x = -3, y = 1 or x = 3, y = -1 or x = 3, y = 1', 'several', 'system.subtract'],
  ['2/x + 1/y = 5, 1/x - 1/y = 1', 'x = 1/2, y = 1', 'one', 'iso-reciprocal'],
  ['3 - x^2 = y^2 - 2, 2x^2 = 3y^2 - 10', 'x = -1, y = -2 or x = -1, y = 2 or x = 1, y = -2 or x = 1, y = 2', 'several', 'system.shapes'],
  ['x^2 + y^2 = 1, x^2 - y^2 = 5', 'no solution', 'none'],
]);
table('systems: a product, an equation taken away', ['x', 'y'], [
  ['(x - 1)*(y + 2) = 0, x^2 + y^2 = 5', 'x = -1, y = -2 or x = 1, y = -2 or x = 1, y = 2', 'several', 'system.product'],
  ['x^2 = y^2, x + y = 6', 'x = 3, y = 3', 'one', 'system.no-case'],
  ['x^2 + x*y = 6, y^2 + x*y = 3', 'x = -2, y = -1 or x = 2, y = 1', 'several'],
  ['x*y = 0, x + y = 0', 'x = 0, y = 0', 'one'],
]);
table('systems: exponentials and logs', ['x', 'y'], [
  ['2^(x + y) = 32, 3^(x - y) = 3', 'x = 3, y = 2', 'one', 'iso-exponential'],
  ['2^x*3^y = 12, 2^(x + y) = 8', 'x = 2, y = 1', 'one', 'solve.take-logs'],
  ['ln(x) + ln(y) = ln(10), x - y = 3', 'x = 5, y = 2', 'one'],
  ['9^x = 3^y, x + y = 6', 'x = 2, y = 4', 'one'],
  ['4*e^(x - 2y) = 4*e^(-6), 5^(2y - x) = 15625', 'infinitely many solutions', 'many'],
]);
table('systems: three unknowns', ['x', 'y', 'z'], [
  ['x*y = 6, y*z = 15, x*z = 10', 'x = -2, y = -3, z = -5 or x = 2, y = 3, z = 5', 'several'],
  ['x + y + z = 7, x^2 = 9, z = 2', 'x = -3, y = 8, z = 2 or x = 3, y = 2, z = 2', 'several', 'system.put-in'],
  ['x*y*z = 0, x + y = 4, z = 1', 'x = 0, y = 4, z = 1 or x = 4, y = 0, z = 1', 'several'],
]);
table('systems: letters as constants', ['x', 'y'], [
  ['a*x + y = 1, x + y = 3', 'x = -2/(a - 1), y = (3a - 1)/(a - 1)', 'one'],
  ['x + y = k, x - y = a', 'x = a/2 + k/2, y = -a/2 + k/2', 'one'],
]);
table('systems: infinitely many, and constants that are 0 without looking it', ['x', 'y'], [
  ['x^2 + y^2 = 4, 2x^2 + 2y^2 = 8', 'infinitely many solutions', 'many'],
  ['x*y = 0, x = 0', 'infinitely many solutions', 'many'],
  ['x + y = ln(6), x + y = ln(2) + ln(3)', 'infinitely many solutions', 'many'],
  ['ln(6)*x + y = 1, (ln(2) + ln(3))*x + y = 1', 'infinitely many solutions', 'many'],
]);

suite('systems: which equation is meant', () => {
  test('one already solved stands first on the line', () => {
    const said = cas.solveSystem(['x*y*z = 0', 'x + y = 4', 'z = 1']).steps.find((s) => s.id === 'system.product').explanation;
    assert(/second equation/.test(said), said);
  });
});

suite('systems: refused rather than guessed', () => {
  for (const [equations, vars] of [
    [['x^2 + y = 3', 'y^2 + x = 5'], ['x', 'y']],                  // comes down to a quartic with no rational root
    [['y = sin(x)', 'y = 1/2'], ['x', 'y']],                       // repeats for ever
    [['y = x^2', 'x + y = 6 - z', 'z = 2x'], ['x', 'y']],          // only for some z
  ]) test(equations.join(', '), () => throws(() => cas.solveSystem(equations, vars)));
});
