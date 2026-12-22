#!/usr/bin/env node
// The CAS against SymPy: for each case, the CAS's answer and SymPy's own answer
// (from MathZetta's SymPy output of the input) are compared in Python:
//   simplify, expand, factor, cancel   simplify(ours - theirs) == 0
//   diff                               simplify(ours - diff(f)) == 0
//   integrate                          diff(ours) - f simplifies to 0 (any constant is fine)
//   antiderivative                     diff(ours) - f is 0 at points of both signs (what SymPy takes long to simplify)
//   definite                           the number mpmath's quad gives
//   solve                              the same set of real solutions as solveset
//   solutions                          in an interval: each one makes the sides equal, and between them they are not
//   system                             the same real solutions as sympy.solve, as numbers
//
//   npm run check:sympy        (needs python3 with sympy; prints each disagreement)
import { spawnSync } from 'node:child_process';
import { parse } from 'mathzetta';
import { toPython } from 'mathzetta/python';
import { createCAS } from '../src/cas/index.js';

const cas = createCAS({ read: (t) => parse(t) });
const complexCas = createCAS({ complex: true, read: (t) => parse(t, { names: ['Re', 'Im', 'conj', 'arg'] }) });

const CASES = {
  simplify: ['tan(x) cos(x)', 'sec(x)^2 - tan(x)^2', '1 + tan(x)^2', '2 sin(x) cos(x)', 'cos(x)^2 - sin(x)^2', 'sin(2x)/(2 sin(x))', 'sin(x)^2/(1 - cos(x))',
    'sin(x)/(1 + cos(x)) + (1 + cos(x))/sin(x)', 'sin(x)^4 - cos(x)^4', 'cos(2x)/(cos(x) - sin(x))', 'sin(x + pi/2)', 'cos(pi - x)', 'tan(x + pi)', 'sin(pi/12)', 'cos(5pi/12)',
    'cos(pi/8)', 'sin(arccos(x))', 'sin(arctan(x))', 'sin(2 arcsin(x))', 'cos(2 arctan(x))', 'sin(x) cos(y) + cos(x) sin(y)', 'sin(2x) cos(x) + cos(2x) sin(x)',
    '2x + 3x', 'sqrt(72)', 'sin(pi/6) + cos(pi/3)', 'sin(7pi/6)', 'tan(5pi/4)', 'sin(x)^2 + cos(x)^2 + 1', 'ln(e^(2x))', '(x^2 - 1)/(x - 1)',
    '(x + 1)^2 - x^2', 'log_2(8) + log_8(4)', 'sqrt(2) sqrt(6)', '1/3 + 1/6 - 0.25', 'e^x e^(2x)', 'arcsin(1/2) + arccos(1/2)', '(x^3 - 8)/(x - 2)', '2^(1/2) * 2^(2/3)',
    '1/(2 + sqrt(3))', '(3 + sqrt(2))/(3 - sqrt(2))', '1/(1 + sqrt(2) + sqrt(3))', 'sqrt(5 + 2sqrt(6))', 'sqrt(7 - 4sqrt(3))', 'sqrt(x^2 - 6x + 9)', 'sqrt(x^6)', '(x^2)^(1/4)', '9^x/3^x', '3^(x + 1) - 2*3^x', '(e^(2x) - 4)/(e^x - 2)',
    'ln(15) - ln(5)', 'ln(27)/ln(3)', 'log_6(4) + log_6(9)', 'e^(2ln(3) + x)', 'e^(-ln(x))', 'e^(3ln(x)/2)', 'e^(-ln(2)/2)', 'ln(1/e^4)', 'ln(100)/(ln(2) + ln(5))', 'log_8(2^x)', 'csc(x)^2 - 1', 'sin(3x)/sin(x) - cos(3x)/cos(x)', '7!/5!'],
  expand: ['(x + 1)^3', '(x - y)(x + y)', '(2x - 3)^4', '(a + b + c)^2', '(x + 1)(x^2 - x + 1)'],
  factor: ['x^2 - 5x + 6', 'x^3 - x', '6x^2 + 9x', 'x^4 - 16', '2x^2 - x - 1', 'x^3 + 27', '4x^2 - 9y^2', 'x^3 - 6x^2 + 11x - 6',
    'x^2 + 7x y + 12y^2', '9x^2 - 24x y + 16y^2', '3a x + 2b x + 3a y + 2b y', 'x^2 + 8x + 16 - y^2', 'x^4 - 13x^2 y^2 + 36y^4', '2x^2 + 5x y - 3y^2 - x + 11y - 6', 'x^4 + 64', 'x^6 - 64', 'e^(2x) - 9', '2sin(x)^2 + sin(x) - 1'],
  cancel: ['(x^2 - 1)/(2x - 2)', '1/x + 1/y', '(x^2 + 2x + 1)/(x^2 - 1)', 'x/(x^2 + x)'],
  diff: ['x^3', 'x^2 sin(x)', 'e^(2x) cos(3x)', 'ln(x^2 + 1)', 'sqrt(x)', '(x + 1)/(x - 1)', 'sin(x)^2', 'arctan(2x)', 'x^x', 'tan(x)',
    'sec(x)', '\\sqrt[3]{x}', 'log_2(x)', 'arcsin(x)', 'cosh(x^2)', 'e^(-x^2/2)', 'x/(x^2 + 1)', 'ln(sin(x))', '|x|', '2^x'],
  integrate: ['x e^(x^2)', 'ln(x)/x', 'x/(x^2 + 1)', 'sin(x) cos(x)', 'x^2 cos(x^3)', 'cos(x)^3', 'sin(x)^5', 'sec(x)', 'csc(x)', 'sec(x)^3',
    'e^x sin(x)', 'e^(2x) cos(3x)', 'sin(3x) cos(2x)', 'sqrt(4 - x^2)', '1/sqrt(4 - x^2)', '1/(x^2 + 4)', '(x + 3)/(x^2 + 2x + 5)',
    '1/(x (x^2 + 1))', '1/(3x^2 + 2)', 'arctan(x)', 'arcsin(x)',
    'x^2', '3x^2 + 2x + 1', '1/x', 'cos(3x + 1)', 'e^(2x)', 'x e^x', 'x^2 e^x', 'x sin(x)', 'ln(x)', 'x ln(x)', '1/(x^2 + 1)', 'sqrt(x)', 'tan(x)',
    '1/(x^2 - 1)', 'x^2/(x^2 + 1)', '(x^3 + 1)/(x - 1)', 'x arctan(x)', '(2x + 1)^5', '1/(2x + 1)', 'sin(x)^2 + cos(x)^2', 'x cos(2x)', '5^x', '1/sqrt(1 - x^2)', 'sinh(x)'],
  antiderivative: ['sin(x)^4', 'cos(2x)^6', 'sin(x)^2 cos(x)^4', 'tan(x)^5', 'cot(3x)^2', 'sec(x)^6', 'csc(x)^4', 'sec(x)^3 tan(x)^2', 'sin(x)^4/cos(x)^3', 'cos(x)^2/sin(x)^4', '1/(sin(x) cos(x)^2)',
    '1/cos(x)^3', 'sin(x) sin(2x) cos(4x)', 'e^x sin(x)^2', '1/(x^3 (x - 1))', '(2x + 1)/((x - 3)^2 (x^2 + 2))', '1/(x^2 - 6)', '1/(x^2 + 3x + 1)', '1/(x^2 + 2)^2', '(x - 1)/(x^2 + 4x + 7)^2',
    '1/(x^4 + 1)', '1/(x^4 + 5x^2 + 9)', 'x/(x^4 + 5)', '1/(x^6 - 1)', 'sqrt(x^2 + 3)', 'sqrt(2x^2 - 3)', 'x^2/sqrt(7 - x^2)', '1/(x^2 sqrt(x^2 + 3))', '1/(x sqrt(x^2 - 4))', 'sqrt(7 - 6x - x^2)',
    '1/sqrt(x^2 - 4x + 9)', '1/(x sqrt(5 - x^2))', '(x^2 + 2)^(3/2)', '1/(2 + e^x)', '(e^x - e^(-x))/(e^x + 3)', '1/(3^x + 9^x)', '1/(sqrt(x) + 4)', 'x^(1/3)/(x + 8)', 'sqrt(x + 4)/x',
    'e^(sqrt(x + 2))', 'x^3/(x^2 + 5)^2', 'x^3 sqrt(9 - x^2)', 'sec(x)^2/(1 + 4tan(x)^2)', 'sin(2x)/(5 - cos(x)^2)', '1/(1 + sin(2x))', 'sin(x)/(1 - sin(x))', '1/(5 - 3cos(x))', '1/(2sin(x) + 3cos(x))',
    '1/(4cos(x)^2 + sin(x)^2)', 'tan(x)/(2 + cos(x))', 'sqrt(1 - sin(x))', 'ln(x)^3', 'x^3 ln(x)^2', 'ln(x)/sqrt(x)', 'x arcsin(2x)', 'arccos(x)^2', 'x^3 arctan(x)', 'arctan(3 sqrt(x))', 'cos(ln(x))',
    'x sin(x)^2', 'x e^x cos(3x)', 'x sec(2x)^2', '|2x + 3|', 'x |x + 1|', 'x^2 |x|', '1/(a^2 + x^2)', '1/(b^2 - x^2)', 'sqrt(b^2 - x^2)', '1/sqrt(x^2 - a^2)', 'e^(b x) sin(a x)', 'tanh(x)', 'sinh(3x)^2'],
  definite: ['1/(2 + cos(x)) @ 0, 2pi', '1/(5 - 4sin(x)) @ -pi, 2pi', '1/(1 + 3cos(x)^2) @ 0, pi', '1/(2 + sin(x)) @ 3pi, 0', '|x^2 - 2x| @ -1, 3', '|sin(x)| @ 0, 5pi/2', '|x - 1| e^x @ 0, 2', 'x |x - 2| @ 0, 3',
    'sin(x)^6 @ 0, pi', 'tan(x)^3 @ 0, pi/4', '1/(x^2 + 1)^3 @ 0, 1', '1/(x^2 (x + 3)) @ 1, 3', 'sqrt(x^2 + 1) @ 0, 2', 'x^2 sqrt(1 - x^2) @ 0, 1', '1/(1 + e^(2x)) @ 0, 1', '1/(1 + sqrt(x)) @ 0, 9', 'x ln(x)^2 @ 1, 2',
    '1/(x^4 + 1) @ -1, 1', '1/(x^2 + 1)^2 @ -oo, oo', 'e^x/(1 + e^(2x)) @ -oo, 0'],
  // f @ point, with + or - for one side; ∞ as oo
  limit: ['sin(x)/x @ 0', '(x^2 - 1)/(x - 1) @ 1', '(1 + 1/x)^x @ oo', '(1 - cos(x))/x^2 @ 0', '(3x^2 + 1)/(2x^2 - x) @ oo', 'x^3/(x^2 + 1) @ -oo',
    'e^x/x^8 @ oo', 'x^2*ln(x)^3 @ 0 +', '5^x/7^x @ oo', 'ln(ln(x))/ln(x) @ oo', '(3^x + 7^x)^(1/x) @ oo', 'ln(3x + 1) - ln(x) @ oo', 'e^x - x^5 @ oo', 'x*cot(2x) @ 0',
    '1/sin(x)^2 - 1/x^2 @ 0', '(sin(x)/x)^(1/x^2) @ 0', 'csc(2x) - cot(2x) @ 0', 'x^(tan(x)) @ 0 +', '(x^(1/3) - 3)/(x - 27) @ 27', 'x*e^(2/x) - x @ oo', '(arctan(x) - x)/x^3 @ 0', 'sinh(x)/e^x @ oo',
    '(pi - 2x)*tan(x) @ pi/2', 'e^(-1/x)/x^3 @ 0 +', 'sin(x)^2/x @ oo',
    '1/x @ 0', '1/x @ 0 +', '1/x @ 0 -', 'x e^(-x) @ oo', 'e^x/x^2 @ oo', 'x ln(x) @ 0 +', 'x^x @ 0 +', 'ln(x)/x @ oo', 'sqrt(x^2 + x) - x @ oo',
    '(e^x - 1)/x @ 0', 'arctan(x) @ oo', 'tan(3x)/x @ 0', 'sin(5x)/sin(2x) @ 0', '(sqrt(x + 1) - 2)/(x - 3) @ 3', '1/x - 1/sin(x) @ 0',
    '(1 + 2/x)^(3x) @ oo', '|x|/x @ 0', 'x sin(1/x) @ 0', '(2x + sin(x))/x @ oo', 'x^2/(1 - cos(x)) @ 0', '(x - 4)/(sqrt(x) - 2) @ 4', 'tan(x) @ pi/2 -'],
  solve: ['2x + 3 = 7', 'x^2 = 4', 'x^2 - 5x + 6 = 0', 'x^2 + x - 1 = 0', 'x^2 + 1 = 0', 'x^3 - 6x^2 + 11x - 6 = 0', 'e^x = 5', 'ln(x) = 2', 'sqrt(x + 1) = x - 1',
    '|x - 1| = 3', '2^x = 8', '1/x = 4', '3/(x - 1) = 2', 'x ln(x) = 0', 'e^(2x) - 3e^x + 2 = 0', 'x^4 - 5x^2 + 4 = 0', 'sqrt(2x + 3) = x', 'x^3 = -8', '(x - 1)/(x + 2) = 0'],
  system: ['y = x^2 - 3 ; y = 2x', 'x + y = 9 ; x*y = 14', 'x^2 + y^2 = 13 ; y = x + 1', 'x^2 + y^2 = 10 ; x^2 - y^2 = 8', '2/x + 1/y = 5 ; 1/x - 1/y = 1', '(x - 1)*(y + 2) = 0 ; x^2 + y^2 = 5',
    'x^2 + x*y = 6 ; y^2 + x*y = 3', 'x^2 + y^2 = 4 ; x + y = 1', 'y = x^2 ; y = x - 1', 'x*y = 6 ; y*z = 15 ; x*z = 10', 'x + y + z = 7 ; x^2 = 9 ; z = 2', '2x + 3y - z = 1 ; x - y + 2z = 9 ; 3x + y + z = 8',
    'x^3 - y^3 = 26 ; x - y = 2', 'x/y = 4 ; x - y = 6'],
  solutions: ['9^x - 4*3^x = 45 @ -9, 9', '4^x + 6^x = 2*9^x @ -9, 9', '5^x + 5^(1 - x) = 6 @ -9, 9', '7^x = 2^(x + 3) @ -9, 9', 'x^(ln(x)) = e^4 @ 0.01, 20',
    'log_2(x) + log_2(x - 6) = 4 @ 6.01, 40', 'log_3(x) + log_9(x) = 3 @ 0.1, 40', 'ln(x)^2 = ln(x^3) + 4 @ 0.01, 99',
    'sqrt(2x + 5) + sqrt(x + 6) = 6 @ -2.5, 40', 'sqrt(x + 12) - sqrt(x) = 2 @ 0, 40', 'x^(2/3) - 5x^(1/3) + 6 = 0 @ -40, 40', '|x - 4| + |x + 1| = 9 @ -40, 40', '|x^2 - 6x| = 9 @ -20, 20', 'x |x| - 4x = 3 @ -20, 20',
    'sin(2x) = sin(x) @ 0, 12', 'cos(2x) + 3sin(x) = 2 @ 0, 12', 'sin(3x) + sin(x) = 0 @ 0, 12', 'sin(x) - cos(x) = 1 @ 0, 12', '3sin(x) + 4cos(x) = 2 @ 0, 12', 'sec(x)^2 = tan(x) + 1 @ 0, 12', '2cos(x)^2 + 3sin(x) cos(x) = 1 @ 0, 12',
    'cot(x) = 2cos(x) @ 0.1, 12', 'cos(5x) = cos(x) @ 0, 6', 'csc(x)^2 - cot(x) = 3 @ 0.1, 12', 'arcsin(x) - arccos(x) = pi/6 @ -1, 1', '1/(x - 1) + 2/(x + 1) = 1 @ -20, 20', 'x^4 - 2x^3 + x - 1 = 0 @ -20, 20'],
};

// complex mode (i is the imaginary unit; unknowns real)
const COMPLEX_CASES = {
  simplify: ['(2+3i)(1-i)', '(1+i)^10', '1/(1+i)', '(3+4i)/(1-2i)', 'sqrt(-8)', 'e^(i pi/3)', 'e^(i pi) + 1', 'ln(-2)', 'sqrt(3+4i)', 'sqrt(i)', '|3+4i|', 'i^i', 'Re((1+2i)/(3-i))', 'conj((1+i)^3)', 'arg(-1-i)'],
  solve: ['x^2 + 1 = 0', 'x^2 + 2x + 5 = 0', 'x^4 = 16', 'x^3 = 1', 'x^3 = -8', 'x^4 + 1 = 0', 'x^6 = 64', 'x^2 + i = 0', '(1+i) x = 2', 'x^3 - x^2 + x - 1 = 0'],
};

const lines = ['import sympy', 'i = sympy.I', 'X = sympy.Symbol("X")', 'x, y, z, a, b, c = sympy.symbols("x y z a b c", real=True)', 'out = []',
  'def same_roots(a, b):\n    na = sorted((complex(sympy.N(v, 30)) for v in a), key=lambda z: (round(z.real, 9), round(z.imag, 9)))\n    nb = sorted((complex(sympy.N(v, 30)) for v in b), key=lambda z: (round(z.real, 9), round(z.imag, 9)))\n    return len(na) == len(nb) and all(abs(p - q) < 1e-9 for p, q in zip(na, nb))',
  'def numeric(e):\n    pts = [-2.3, -0.7, 0.4, 1.9, 3.1]\n    vals = [complex(e.subs({x: p, y: 0.6, a: 1.3, b: -0.4, c: 2.2}).evalf()) for p in pts]\n    return all(abs(v) < 1e-9 for v in vals if v == v)'];
// F'(x) by differences, 30 digits, wherever f is real; ∫ f by quad, in 24 pieces (a corner of |x| falls near a cut)
lines.push(`import mpmath
def value(e, p, s=1):
    return mpmath.mpmathify(sympy.N(e.subs({a: sympy.Rational(13, 10) * s, b: -sympy.Rational(7, 10) * s, x: p}), 40))
def slope_off(F, f):
    seen = 0
    for s in (1, -1):
        for p in [sympy.Rational(n, 100) for n in (-431, -272, -163, -91, -44, -12, 17, 33, 58, 81, 124, 192, 261, 343)]:
            want = value(f, p, s)
            if not mpmath.isfinite(want) or abs(mpmath.im(want)) > 1e-20:
                continue
            h = sympy.Rational(1, 10**8)
            slope = (value(F, p + h, s) - value(F, p - h, s)) / (2 * mpmath.mpf(10)**-8)
            seen += 1
            if abs(slope - want) > 1e-9 * max(1, abs(want)):
                return True
    return seen < 4
def roots_off(e, lo, hi, ours):
    f = sympy.lambdify(x, e, "mpmath")
    at = [mpmath.mpmathify(sympy.N(o, 40)) for o in ours]
    with mpmath.workdps(40):
        if not ours or any(abs(f(p)) > 1e-25 for p in at):
            return True
        lo, hi = mpmath.mpmathify(sympy.N(lo, 40)), mpmath.mpmathify(sympy.N(hi, 40))
        def g(p):
            try:
                v = f(p)
                return v if mpmath.isfinite(v) and mpmath.im(v) == 0 else None
            except (ZeroDivisionError, ValueError):
                return None
        n = 3000
        last = None
        for k in range(n + 1):
            p = lo + (hi - lo) * (k + mpmath.mpf(1) / 7) / (n + 1)
            v = g(p)
            if last and v is not None and last[1] * v < 0 and not any(last[0] - 1e-9 <= q <= p + 1e-9 for q in at):
                a, b, s = last[0], p, last[1]
                for _ in range(80):
                    m = (a + b) / 2
                    w = g(m)
                    if w is None:
                        break
                    if w * s > 0: a = m
                    else: b = m
                w = g(a)
                if w is not None and abs(w) < 1e-9:
                    return True
            last = (p, v) if v is not None else None
    return False
def same_points(sides, names, ours):
    number = lambda p: [complex(sympy.N(v, 20)) for v in p]
    theirs = [number([s[n] for n in names]) for s in sympy.solve(sides, names, dict=True)]
    real = [p for p in theirs if all(abs(v.imag) < 1e-12 for v in p)]
    ours = [number(p) for p in ours]
    near = lambda p, q: all(abs(a - b) < 1e-9 for a, b in zip(p, q))
    return len(real) == len(ours) and all(any(near(p, q) for q in ours) for p in real)
def far_off(f, lo, hi, ours):
    g = lambda t: mpmath.re(mpmath.mpmathify(sympy.N(f.subs(x, t), 20)))
    lo, hi = mpmath.mpmathify(lo), mpmath.mpmathify(hi)
    cuts = [lo, 0, hi] if mpmath.isinf(lo) and mpmath.isinf(hi) else [lo, hi] if mpmath.isinf(lo) or mpmath.isinf(hi) else [lo + (hi - lo) * k / 24 for k in range(25)]
    return abs(mpmath.quad(g, cuts, maxdegree=6) - mpmath.mpmathify(sympy.N(ours, 20))) > 1e-4`);
const labels = [];
const runs = [...Object.entries(CASES).map(([op, inputs]) => ({ op, inputs, cas, complex: false })),
  ...Object.entries(COMPLEX_CASES).map(([op, inputs]) => ({ op, inputs, cas: complexCas, complex: true }))];
for (const { op, inputs, cas, complex } of runs) {
  const py = (postfix) => toPython(typeof postfix === 'string' ? postfix.split(' ') : postfix, { sympy: true })
    // MathZetta writes Re/Im/conj/arg as user functions; SymPy has them
    .replace(/\b(Re|re)\(/g, 'sympy.re(').replace(/\b(Im|im)\(/g, 'sympy.im(').replace(/\bconj\(/g, 'sympy.conjugate(').replace(/\barg\(/g, 'sympy.arg(');
  const read = (text) => (complex ? parse(text, { names: ['Re', 'Im', 'conj', 'arg'] }) : parse(text));
  for (const input of inputs) {
    let ours;
    let at = null;
    if (op === 'solutions') {
      const [, equation, from, to] = /^(.*) @ (.*), (.*)$/.exec(input);
      at = { f: equation, from, to };
    }
    if (op === 'definite') {
      const [, f, from, to] = /^(.*) @ (.*), (.*)$/.exec(input);
      at = { f, from, to };
    }
    if (op === 'limit') {
      const [, f, to, side] = /^(.*) @ (\S+)(?: ([+-]))?$/.exec(input);
      at = { f, to: to === 'oo' ? '\\infty' : to === '-oo' ? '-\\infty' : to, side, py: to, dir: side ?? '+-' };
    }
    try {
      const end = (x) => (x === 'oo' ? '\\infty' : x === '-oo' ? '-\\infty' : x);
      ours = op === 'system' ? cas.solveSystem(input.split(' ; '), undefined, { steps: false }) : op === 'definite' ? cas.integrate(at.f, 'x', { steps: false, from: end(at.from), to: end(at.to) }) : op === 'antiderivative' ? cas.integrate(input, 'x', { steps: false }) : op === 'limit' ? cas.limit(at.f, 'x', at.to, { steps: false, side: at.side === '+' ? 'right' : at.side === '-' ? 'left' : undefined }) : op === 'solutions' ? cas.solve(at.f, 'x', { steps: false, interval: [at.from, at.to] }) : op === 'solve' ? cas.solve(input, 'x', { steps: false }) : op === 'diff' || op === 'integrate' ? cas[op](input, 'x', { steps: false }) : cas[op](input, { steps: false });
    } catch (error) {
      labels.push(`${op} ${input}: the CAS failed: ${error.message}`);
      lines.push('out.append("skip")');
      continue;
    }
    labels.push(`${complex ? 'complex ' : ''}${op} ${input} → ${ours.text}`);
    const f = py(read((at ? at.f : input).split('=')[0]));
    let check;
    if (op === 'antiderivative' || op === 'definite') {
      const point = (x) => (x.endsWith('oo') ? x.replace('oo', 'mpmath.inf') : `sympy.N(${py(read(x))}, 30)`);
      const wrong = op === 'definite' ? `far_off(${f}, ${point(at.from)}, ${point(at.to)}, ${py(ours.result.s)})` : `slope_off(${py(ours.result.s)}, ${f})`;
      lines.push(`try:\n    out.append("differs" if ${wrong} else "ok")\nexcept Exception as e:\n    out.append("error: " + (str(e).splitlines() or [repr(e)])[0])`);
      continue;
    }
    if (op === 'solutions') {
      const [l, r] = at.f.split('=').map((s) => py(read(s)));
      lines.push(`try:\n    out.append("differs" if roots_off((${l}) - (${r}), ${py(read(at.from))}, ${py(read(at.to))}, [${ours.solutions.map((s) => py(s.s)).join(', ')}]) else "ok")\nexcept Exception as e:\n    out.append("error: " + (str(e).splitlines() or [repr(e)])[0])`);
      continue;
    }
    if (op === 'system') {
      const vars = /z/.test(input) ? 'x, y, z' : 'x, y';
      const sides = input.split(' ; ').map((e) => { const [l, r] = e.split('=').map((s) => py(read(s))); return `(${l}) - (${r})`; });
      const mine = ours.solutions.map((s) => `[${vars.split(', ').map((v) => py(s[v].s)).join(', ')}]`);
      lines.push(`try:\n    out.append("ok" if same_points([${sides.join(', ')}], [${vars}], [${mine.join(', ')}]) else "differs")\nexcept Exception as e:\n    out.append("error: " + (str(e).splitlines() or [repr(e)])[0])`);
      continue;
    }
    if (op === 'limit') {
      const A = at.py === 'oo' ? 'sympy.oo' : at.py === '-oo' ? '-sympy.oo' : py(read(at.py));
      const them = `sympy.limit(${f}, x, ${A}${at.py.endsWith('oo') ? '' : `, "${at.dir}"`})`;
      check = ours.exists
        ? `(lambda T, O: T == O or sympy.simplify(T - O) == 0)(${them}, ${py(ours.result.s)})`   // == for ±∞ (∞ − ∞ is nan)
        // "does not exist": SymPy's sides differ, or it gives only bounds
        : `(lambda L, R: L != R or isinstance(L, sympy.AccumBounds))(sympy.limit(${f}, x, ${A}, "-"), sympy.limit(${f}, x, ${A}, "+"))`;
      lines.push(`try:\n    out.append("ok" if ${check} else "differs")\nexcept Exception as e:\n    out.append("error: " + str(e).splitlines()[0])`);
      continue;
    }
    if (op === 'solve') {
      const [l, r] = input.split('=').map((s) => py(read(s)));
      const mine = `sympy.FiniteSet(${ours.solutions.map((s) => py(s.s)).join(', ')})`;
      // compared as numbers (SymPy writes complex roots in its own shapes)
      check = complex
        ? `same_roots(sympy.solveset(((${l}) - (${r})).subs(x, X), X, domain=sympy.S.Complexes), ${mine})`
        : `sympy.simplify(sympy.solveset(sympy.Eq(${l}, ${r}), x, domain=sympy.S.Reals).symmetric_difference(${mine})) == sympy.S.EmptySet`;
    } else if (op === 'diff') check = `sympy.simplify(${py(ours.result.s)} - sympy.diff(${f}, x)) == 0`;
    else if (op === 'integrate') check = `sympy.simplify(sympy.diff(${py(ours.result.s)}, x) - (${f})) == 0`;
    else check = `sympy.simplify(${py(ours.result.s)} - (${f})) == 0`;
        // SymPy can't always simplify |x| away (d/dx ln|x| - 1/x): then compare at a few points
    const numeric = op === 'solve' ? 'False' : `numeric(${op === 'integrate' ? `sympy.diff(${py(ours.result.s)}, x) - (${f})` : op === 'diff' ? `${py(ours.result.s)} - sympy.diff(${f}, x)` : `${py(ours.result.s)} - (${f})`})`;
    lines.push(`try:\n    out.append("ok" if ${check} else "ok (numeric)" if ${numeric} else "differs")\nexcept Exception as e:\n    out.append("error: " + str(e).splitlines()[0])`);
  }
}
lines.push('print("\\n".join(out))');

const r = spawnSync('python3', ['-c', lines.join('\n')], { encoding: 'utf8' });
if (r.status !== 0) {
  console.error(r.stderr);
  process.exit(2);
}
const results = r.stdout.trim().split('\n');
let bad = 0;
results.forEach((res, i) => {
  if (res.startsWith('ok')) return;
  bad++;
  console.log(`${res.padEnd(8)} ${labels[i]}`);
});
console.log(`${results.length - bad}/${results.length} agree with SymPy`);
process.exitCode = bad ? 1 : 0;
