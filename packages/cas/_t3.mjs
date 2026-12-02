import { parse } from 'mathzetta';
import { createCAS } from './src/cas/index.js';
const cas = createCAS(); const P = (t) => parse(t).join(' ');
const I = ['0', '2 pi *'];
const eqs = (t, o = {}) => { try { const r = cas.solve(P(t), 'x', o); return `${r.text}  ${r.interval ? '[on ' + r.interval.map((n) => cas.format(n)).join(', ') + ']' : ''}${r.unsolved?.length ? ' UNSOLVED' : ''}  {${r.steps.map((s) => s.id).slice(-3).join(', ')}}`; } catch (e) { return 'ERR ' + e.message; } };
const ineq = (t, o = {}) => { try { const r = cas.solve(P(t), 'x', o); return `${r.intervals || r.text}`; } catch (e) { return 'ERR ' + e.message; } };
console.log('cos(x) - sin(x) = 0 on [0, 2π]:', eqs('cos(x) - sin(x) = 0', { interval: I }));
console.log('sin(x) = 1/2 on [0, 2π]:', eqs('sin(x) = 1/2', { interval: I }));
console.log('sin(2x) = 1/2 on [0, 2π]:', eqs('sin(2x) = 1/2', { interval: I }));
console.log('2cos(x)^2 + sin(x) - 1 = 0 on [0, 2π]:', eqs('2cos(x)^2 + sin(x) - 1 = 0', { interval: I }));
console.log('x^2 - 4 = 0 on [0, 5]:', eqs('x^2 - 4 = 0', { interval: ['0', '5'] }));
console.log('tan(x) = 1 on [-π, π]:', eqs('tan(x) = 1', { interval: ['pi neg', 'pi'] }));
console.log("incr sin+cos on [0,2π] (cos x - sin x > 0):", ineq('cos(x) - sin(x) > 0', { interval: I }));
console.log("concave up sin+cos ( -sin x - cos x > 0):", ineq('-sin(x) - cos(x) > 0', { interval: I }));
console.log("x e^x + e^x > 0:", ineq('x e^x + e^x > 0'));
console.log("-x^2 e^(-x) + 2x e^(-x) > 0:", ineq('-x^2 e^(-x) + 2x e^(-x) > 0'));
console.log("x^3 - 3x ≥ 0 on [0, 3]:", ineq('x^3 - 3x ≥ 0', { interval: ['0', '3'] }));
console.log("x^2 - 1 < 0 on [0, 3]:", ineq('x^2 - 1 < 0', { interval: ['0', '3'] }));
console.log("cos x > 2 on [0,2π]:", ineq('cos(x) > 2', { interval: I }));
console.log("sin x > 0 (no interval):", ineq('sin(x) > 0'));
// the derivative applications from the probe
for (const f of ['x e^x', 'x^2 e^(-x)', '(x^2 - 1)/(x^2 + 1)', 'sin(x) + cos(x)', 'x/(x^2+1)', 'sin(x) cos(x)', 'x - 2 sin(x)']) {
  const d1 = cas.diff(P(f), 'x').result, d2 = cas.diff(d1.s, 'x').result;
  const o = /sin|cos/.test(f) ? { interval: I } : {};
  const g = (s, rel) => { try { const r = cas.solve(`${s} 0 ${rel}`, 'x', o); return rel === '=' ? r.text : (r.intervals || r.text); } catch (e) { return 'ERR ' + e.message; } };
  console.log(f.padEnd(20), '| crit:', g(d1.s, '=').padEnd(30), '| incr:', g(d1.s, '>').padEnd(30), '| infl:', g(d2.s, '=').padEnd(34), '| up:', g(d2.s, '>'));
}
