/**
 * Tree → JavaScript or Python source.
 *
 * The output is an expression that evaluates the math, using only the
 * language's standard library (`Math.*`, or Python's `math`) and what can be
 * written inline beside it (JavaScript's factorial, gcd, det, union helpers) or
 * imported by name (numpy, scipy, SymPy). Variables are left as bare identifiers
 * for the caller to supply. What a language can't do — a derivative, a limit or
 * an indefinite integral in JavaScript or numeric Python — is refused with an
 * error naming it, never written as a call to a function that doesn't exist.
 */

import { needsParens, isCustomFunction, operator } from '../operators.js';
import { BLANK, BLANK_REFUSED, notationOnly, bracketOp, isMinusOneTimes, isVariable, smallWhole, customName, substringTest, isStartsWith, startsWithArgs, expandChain, guardLength, MATRICES, matrixRows, percentDecimal, conditionNeedsBrackets , repeatingDecimal, inverseReciprocal, evaluationDifference, setCondition, isListValued, mixedEquality } from '../common.js';
import { firstVariable } from '../tree.js';
import { JS_HELPERS, PY_HELPERS, NP_HELPERS } from '../js-helpers.js';

const JS = {
    name: 'javascript', title: 'JavaScript',
    pi: 'Math.PI', e: 'Math.E', tau: '(2 * Math.PI)', inf: 'Infinity', degree: '(Math.PI/180)',
    true: 'true', false: 'false', null: 'null',
    math: (fn) => `Math.${fn}`,
    abs: 'Math.abs', max: 'Math.max', min: 'Math.min', random: 'Math.random()',
    pow: (b, e) => `Math.pow(${b}, ${e})`,
    both: (a, b) => `(${a} && ${b})`, either: (a, b) => `(${a} || ${b})`, not: (x) => `!${x}`,
    xor: (a, b) => `(!(${a}) !== !(${b}))`,
    oddRoot: (x, n) => (n === 3 ? `Math.cbrt(${x})` : atom(x) ? `(${x} < 0 ? -Math.pow(-${x}, 1 / ${n}) : Math.pow(${x}, 1 / ${n}))` : `${JS_HELPERS.root}(${n}, ${x})`),
    realRoot: (n, x) => `${JS_HELPERS.root}(${n}, ${x})`,
    close: (a, b) => `Math.abs((${a}) - (${b})) < 1e-9`,
    eq: { '=': '==', '===': '===', '≠': '!=', '≠=': '!==' },
    ternary: (c, t, f) => `(${c} ? ${t} : ${f})`,
    list: { '()': ['[', ']'], '[]': ['[', ']'], '{}': ['[', ']'], '(]': ['[', ']'], '[)': ['[', ']'] },
    contains: (list, x, negate) => `${negate ? '!' : ''}${list}.includes(${x})`,
    substring: (within, text, negate) => `${negate ? '!' : ''}${JS_HELPERS.contains}(${within}, ${text})`,
    startsWith: (value, text) => `${JS_HELPERS.startswith}(${value}, ${text})`,
    factorial: (x) => `${JS_HELPERS.factorial}(${x})`,
    perm: (n, k) => `${JS_HELPERS.perm}(${n}, ${k})`,
    comb: (n, k) => `${JS_HELPERS.comb}(${n}, ${k})`,
    gcd: (xs) => `${JS_HELPERS.gcd}([${xs}])`,
    // halves away from zero, as evaluate() and calculate(): Math.round(-2.5) would be -2
    round: (v, d) => {
        const x = simple(v) ? v : `(${v})`;
        if (isUnsigned(v) && atom(d)) return d === '0' ? `Math.round(${v})` : `Math.round(${v} * Math.pow(10, ${d})) / Math.pow(10, ${d})`;   // 3.7: no half below zero
        if (!atom(v) || !atom(d)) return `${JS_HELPERS.round}(${v}, ${d})`;   // an expression: worked out once
        if (d === '0') return `(${x} < 0 ? -Math.round(-${x}) : Math.round(${x}))`;
        const p = `Math.pow(10, ${d})`;
        return `(${x} < 0 ? -Math.round(-${x} * ${p}) : Math.round(${x} * ${p})) / ${p}`;
    },
    fixed: (v, d) => `Number(${v}).toFixed(${d})`,   // a string with exactly d decimals
    matrix: (rows) => `[${rows.map((r) => `[${r.join(', ')}]`).join(', ')}]`,
    det: (m) => `${JS_HELPERS.det}(${m})`,
    union: (a, b) => `${JS_HELPERS.union}(${a}, ${b})`,
    intersection: (a, b) => `${JS_HELPERS.intersection}(${a}, ${b})`,
    // no derivative, integral or limit: JavaScript has none, and none can be written inline
    indexed: (kind, idx, lower, condition, body) => kind === 'sum'
        ? `(()=>{let sum = 0; let loopCount = 0; for (let ${idx}=${lower};${condition};${idx}++) {if (loopCount++ > 1000000){break};sum += ${body};}; return sum;})()`
        : `(()=>{let prod = 1; let loopCount = 0; for (let ${idx}=${lower};${condition};${idx}++) {if (loopCount++ > 1000000){break};prod *= ${body};}; return prod;})()`,
};

const PY = {
    name: 'python', title: 'Python', python: true,
    pi: 'math.pi', e: 'math.e', tau: 'math.tau', inf: 'math.inf', degree: '(math.pi/180)',
    true: 'True', false: 'False', null: 'None',
    math: (fn) => `math.${fn}`,
    abs: 'abs', max: 'max', min: 'min', random: 'random.random()',
    pow: null,   // Python has `**`, see '^' below
    both: (a, b) => `(${a} and ${b})`, either: (a, b) => `(${a} or ${b})`, not: (x) => `not ${x}`,
    xor: (a, b) => `((not (${a})) != (not (${b})))`,
    oddRoot: (x, n) => (n === 3 ? `math.cbrt(${x})` : once(x, (v) => `(-(-${v}) ** (1 / ${n}) if ${v} < 0 else ${v} ** (1 / ${n}))`)),   // math.cbrt: Python 3.11
    // an index known only as it runs: real when it is odd (Python's % takes the divisor's sign: -3 % 2 is 1)
    realRoot: (n, x) => once(x, (v) => `(-(-${v}) ** (1 / ${bracketed(n)}) if ${v} < 0 and ${bracketed(n)} % 2 == 1 else ${v} ** (1 / ${bracketed(n)}))`),
    close: (a, b) => `abs((${a}) - (${b})) < 1e-9`,   // as JavaScript and SQL: math.isclose has no absolute tolerance, so x ≈ 0 never held
    eq: { '=': '==', '===': '==', '≠': '!=', '≠=': '!=' },
    ternary: (c, t, f) => `(${t} if ${c} else ${f})`,
    list: { '()': ['(', ')'], '[]': ['[', ']'], '{}': ['{', '}'], '(]': ['(', ')'], '[)': ['(', ')'] },
    emptySet: 'set()',
    contains: (list, x, negate) => `${x} ${negate ? 'not in' : 'in'} ${list}`,
    // inline helpers (js-helpers.js): A to Z fold as in JavaScript and SQLite, None is empty text
    substring: (within, text, negate) => (negate ? `(not ${PY_HELPERS.contains}(${within}, ${text}))` : `${PY_HELPERS.contains}(${within}, ${text})`),
    startsWith: (value, text) => `${PY_HELPERS.startswith}(${value}, ${text})`,
    factorial: (x) => `math.factorial(${x})`,
    perm: (n, k) => `math.perm(${n}, ${k})`,
    comb: (n, k) => `math.comb(${n}, ${k})`,
    gcd: (xs) => `math.gcd(${xs})`,
    // halves away from zero: Python's round(2.5) is 2 (to even), evaluate()'s 3. math.floor raises on NaN and ±∞, which
    // stay as they are (abs(x) < math.inf is false for both), as in JavaScript and evaluate()
    round: (v, d) => {
        if (d === '0') {
            if (isUnsigned(v)) return `math.floor(${v} + 0.5)`;
            return once(v, (x) => finite(v, `(math.floor(${x} + 0.5) if ${x} >= 0 else -math.floor(-${x} + 0.5))`, x));
        }
        const p = `10 ** ${simple(d) ? d : `(${d})`}`;
        if (isUnsigned(v) && atom(d)) return `math.floor(${v} * ${p} + 0.5) / ${p}`;
        const body = (x, q) => finite(v, `(math.floor(${x} * ${q} + 0.5) if ${x} >= 0 else -math.floor(-${x} * ${q} + 0.5)) / ${q}`, x);
        return atom(v) && atom(d) ? body(simple(v) ? v : `(${v})`, p) : `(lambda _v, _p: ${body('_v', '_p')})(${v}, ${p})`;
    },
    // a string with exactly d decimals; rounded first, as format() alone takes 2.5 to '2' and 0.125 to '0.12'
    // (in double quotes: checkGeneratedPython takes only "…" strings)
    fixed: (v, d, literal) => (literal === null ? `format(${PY.round(v, d)}, "." + str(${d}) + "f")` : `format(${PY.round(v, literal)}, ".${literal}f")`),
    matrix: (rows) => `[${rows.map((r) => `[${r.join(', ')}]`).join(', ')}]`,
    det: (m) => `np.linalg.det(${m})`,   // imported as numpy is everywhere: import numpy as np
    union: (a, b) => `sorted(set(${a}) | set(${b}))`,
    intersection: (a, b) => `sorted(set(${a}) & set(${b}))`,
    // a definite integral is a number (scipy's quad); a derivative, a limit or an integral with no bounds is
    // math about a function, which numbers can't hold: the SymPy flavor ({ sympy: true }) has them
    integral: (parts, f, v, bounds) => `scipy.integrate.quad(lambda ${v}: ${f}, ${bounds.join(', ')})[0]`,
    symbolic: 'the SymPy flavour, { sympy: true }, has it',
    indexed: (kind, idx, lower, condition, body, upper) => kind === 'sum'
        ? `sum(${body} for ${idx} in range(${lower}, ${upper} + 1))`
        : `math.prod(${body} for ${idx} in range(${lower}, ${upper} + 1))`,
};

/**
 * Python over numpy arrays: element-wise throughout, so `x > 0 ? 1 : 2` is
 * np.where, `and` np.logical_and, max np.maximum. Both branches of a where
 * are worked out; whoever runs the code decides what 1/0 does (np.errstate).
 */
const NP_NAMES = { asin: 'arcsin', acos: 'arccos', atan: 'arctan', asinh: 'arcsinh', acosh: 'arccosh', atanh: 'arctanh', atan2: 'arctan2', pow: 'power' };
const chain = (fn, xs) => xs.reduce((acc, x) => `${fn}(${acc}, ${x})`);
const COMPARISONS = { '<': '<', '>': '>', '≤': '<=', '≥': '>=', '=': '==', '===': '==', '≠': '!=', '≠=': '!=' };
/** a < b < c: Python chains it with `and`, which arrays can't do; each link on its own, joined element-wise. */
const comparison = ([, right], node, render) => {
    const [a, b] = node.args;
    // a comparison inside a link is bracketed: Python would chain y == x > 0 as (y == x) and (x > 0)
    const own = (n, text) => (n.type === 'op' && PY_COMPARISONS.has(n.op) ? `(${text})` : text);
    const link = (l) => `${l} ${COMPARISONS[node.op]} ${own(b, right)}`;
    if (a.type === 'op' && COMPARISONS[a.op]) return `np.logical_and(${render(a)}, ${link(own(a.args[1], render(a.args[1])))})`;
    return link(own(a, render(a)));
};
const NP = {
    ...PY,
    name: 'numpy', title: 'numpy',
    union: (a, b) => `np.union1d(${a}, ${b})`,
    intersection: (a, b) => `np.intersect1d(${a}, ${b})`,
    pi: 'np.pi', e: 'np.e', tau: '(2 * np.pi)', inf: 'np.inf', degree: '(np.pi/180)',
    math: (fn) => `np.${NP_NAMES[fn] ?? fn}`,
    list: { ...PY.list, '{}': ['[', ']'] },   // np.isin reads a set as one object
    abs: 'np.abs', random: 'np.random.random()',
    matrix: (rows) => `np.array(${PY.matrix(rows)})`,
    det: (m) => `np.linalg.det(${m})`,
    both: (a, b) => `np.logical_and(${a}, ${b})`, either: (a, b) => `np.logical_or(${a}, ${b})`, not: (x) => `np.logical_not(${x})`,
    close: (a, b) => `np.isclose(${a}, ${b})`,
    ternary: (c, t, f) => `np.where(${c}, ${t}, ${f})`,
    contains: (list, x, negate) => (negate ? `np.logical_not(np.isin(${x}, ${list}))` : `np.isin(${x}, ${list})`),
    // element by element over arrays (np.vectorize of Python's helpers)
    substring: (within, text, negate) => (negate ? `np.logical_not(${NP_HELPERS.contains}(${within}, ${text}))` : `${NP_HELPERS.contains}(${within}, ${text})`),
    startsWith: (value, text) => `${NP_HELPERS.startswith}(${value}, ${text})`,
    factorial: (x) => `scipy.special.factorial(${x})`,
    perm: (n, k) => `scipy.special.perm(${n}, ${k})`,
    comb: (n, k) => `scipy.special.comb(${n}, ${k})`,
    // halves away from zero: np.round rounds them to even
    round: (v, d) => {
        if (d === '0') return once(v, (x) => `np.where(${x} >= 0, np.floor(${x} + 0.5), -np.floor(-${x} + 0.5))`);
        const p = `10.0 ** ${simple(d) ? d : `(${d})`}`;
        const body = (x, q) => `np.where(${x} >= 0, np.floor(${x} * ${q} + 0.5), -np.floor(-${x} * ${q} + 0.5)) / ${q}`;
        return atom(v) && atom(d) ? body(simple(v) ? v : `(${v})`, p) : `(lambda _v, _p: ${body('_v', '_p')})(${v}, ${p})`;
    },
    oddRoot: (x, n) => (n === 3 ? `np.cbrt(${x})` : once(x, (v) => `np.where(${v} < 0, -np.power(-${v}, 1 / ${n}), np.power(${v}, 1 / ${n}))`)),
    realRoot: (n, x) => once(x, (v) => `np.where((${v} < 0) & (np.mod(${n}, 2) == 1), -np.power(-${v}, 1 / ${bracketed(n)}), np.power(${v}, 1 / ${bracketed(n)}))`),
    fixed: (v, d, literal) => (literal === null ? `np.char.mod("%." + str(${d}) + "f", ${NP.round(v, d)})` : `np.char.mod("%.${literal}f", ${NP.round(v, literal)})`),   // strings, element-wise
    /**
     * Operators written differently from Python's: (args rendered, node, render) → code, or null for Python's.
     * With one argument, max, min, sum, mean and prod are over an array (a column): max(HR) is
     * np.nanmax(HR), skipping missing values; with more they are element-wise.
     */
    ops: {
        ...Object.fromEntries(Object.keys(COMPARISONS).map((op) => [op, comparison])),
        max: (xs) => (xs.length === 1 ? `np.nanmax(${xs[0]})` : chain('np.maximum', xs)),
        min: (xs) => (xs.length === 1 ? `np.nanmin(${xs[0]})` : chain('np.minimum', xs)),
        sum: (xs) => (xs.length === 1 ? `np.nansum(${xs[0]})` : null),
        prod: (xs) => (xs.length === 1 ? `np.nanprod(${xs[0]})` : null),
        mean: (xs) => (xs.length === 1 ? `np.nanmean(${xs[0]})` : null),
        '\\:median': (xs) => (xs.length === 1 ? `np.nanmedian(${xs[0]})` : null),
        '\\:stdev': (xs) => (xs.length === 1 ? `np.nanstd(${xs[0]})` : null),
        '\\:std': (xs) => (xs.length === 1 ? `np.nanstd(${xs[0]})` : null),
        gcd: (xs) => chain('np.gcd', xs),
        '\\xor': ([a, b]) => `np.logical_xor(${a}, ${b})`,
        '\\nand': ([a, b]) => `np.logical_not(np.logical_and(${a}, ${b}))`,
        '\\implies': ([a, b]) => `np.logical_or(np.logical_not(${a}), ${b})`,
        '\\iff': ([a, b]) => `np.logical_not(np.logical_xor(${a}, ${b}))`,
        '\\nor': ([a, b]) => `np.logical_not(np.logical_or(${a}, ${b}))`,
    },
};

/**
 * Python over SymPy: symbolic and exact. Numbers stay exact (0.07 is
 * Rational(7, 100), 1/3 Rational(1, 3)); = is Eq (== in SymPy only compares how
 * two expressions are written); choices are Piecewise; sets are FiniteSet,
 * Interval and S.Reals; derivatives, integrals, limits and sums are diff,
 * integrate, limit, summation. Variables are left for the caller to make
 * symbols (x, y = sympy.symbols("x y")); toPythonFunction makes them.
 */
const S = (name) => `sympy.${name}`;
/** A whole number, or minus one: 1/2 and -5/0 must be exact, not Python's float (or ZeroDivisionError). */
const isInteger = (n) => (n.type === 'number' && /^-?\d+$/.test(n.value)) || (n.type === 'op' && n.op === 'neg' && isInteger(n.args[0]));
const SY_SETS = { 'ℝ': 'sympy.S.Reals', 'ℤ': 'sympy.S.Integers', 'ℕ': 'sympy.S.Naturals', 'ℚ': 'sympy.S.Rationals', 'ℂ': 'sympy.S.Complexes' };
const SY_INTERVALS = { '[]': 'sympy.Interval', '()': 'sympy.Interval.open', '(]': 'sympy.Interval.Lopen', '[)': 'sympy.Interval.Ropen' };
/** A set: {1, 2} → FiniteSet, [0, 1) → Interval.Ropen, ℝ → S.Reals; anything else as it is (a set-valued name). */
function symSet(node, render) {
    if (node.type === 'symbol' && SY_SETS[node.value]) return SY_SETS[node.value];
    if (node.type === 'op' && SY_INTERVALS[node.op] && node.args.length === 2) return `${SY_INTERVALS[node.op]}(${node.args.map(render).join(', ')})`;
    if (node.type === 'op' && operator(node.op)?.group) return `sympy.FiniteSet(${node.args.map(render).join(', ')})`;
    // a number is a set of one, as evaluate() takes it: sympy.Union(S, 3) is a TypeError
    if (node.type === 'number' || (node.op === 'neg' && node.args[0].type === 'number')) return `sympy.FiniteSet(${render(node)})`;
    return render(node);
}
/** a and b and c: one And, not And(And(a, b), c). */
function flatten(op, node, render, name) {
    const items = [];
    (function visit(n) { if (n.type === 'op' && n.op === op) n.args.forEach(visit); else items.push(render(n)); })(node);
    return `${name}(${items.join(', ')})`;
}
/** The variable a calculus operator binds, as written for the integral (int(f) uses f's first variable, or x). */
export function boundVariables(node) {
    const out = [];
    (function visit(n) {
        if (n.type !== 'op') return;
        const [f, second] = n.args;
        if (n.op === 'der') {
            if (second?.type === 'symbol') out.push(second.value);
            else if (second?.type === 'op' && second.op === '=' && second.args[0].type === 'symbol') out.push(second.args[0].value);   // der(f, x = a)
        }
        else if (n.op === 'lim') {
            if (second?.type === 'op' && second.op === '→') out.push(second.args[0].value);
            else out.push(n.args.length === 2 ? firstVariable(f) || 'x' : second?.value);
        }
        else if (n.op === 'evaluated' && second?.type === 'symbol') out.push(second.value);
        else if (n.op === 'int') out.push(n.args.length >= 2 && isVariable(second) ? second.value : firstVariable(f) || 'x');
        else if ((n.op === '\\sumidx' || n.op === '\\prodidx') && second?.type === 'op' && second.op === '=' && second.args[0].type === 'symbol') out.push(second.args[0].value);
        n.args.forEach(visit);
    })(node);
    return [...new Set(out)];
}
const SY = {
    ...PY,
    name: 'sympy', title: 'SymPy', symbolic: null,
    noStrings: true,
    pi: S('pi'), e: S('E'), tau: '(2*sympy.pi)', inf: S('oo'), degree: '(sympy.pi/180)',
    true: S('true'), false: S('false'), null: 'None',
    math: (fn) => S({ log: 'log', asin: 'asin', acos: 'acos', atan: 'atan', asinh: 'asinh', acosh: 'acosh', atanh: 'atanh', atan2: 'atan2', expm1: 'expm1', ceil: 'ceiling' }[fn] ?? fn),
    abs: S('Abs'), random: 'random.random()',
    matrix: (rows) => `sympy.Matrix(${PY.matrix(rows)})`,
    det: (m) => `sympy.det(${m})`,   // the function, not Matrix(…).det(): a method on a result is no name the checker can see
    both: (a, b) => `sympy.And(${a}, ${b})`, either: (a, b) => `sympy.Or(${a}, ${b})`, not: (x) => `sympy.Not(${x})`,
    close: (a, b) => `sympy.Abs((${a}) - (${b})) < sympy.Rational(1, 10**9)`,
    exactNumber: (v) => {
        const m = /^(\d*)\.(\d+)$/.exec(v);
        if (!m) return v;
        const scale = 10n ** BigInt(m[2].length);
        let [n, d] = [BigInt(m[1] || '0') * scale + BigInt(m[2]), scale];
        const g = (a, b) => (b ? g(b, a % b) : a);
        const k = g(n, d);
        [n, d] = [n / k, d / k];
        return d === 1n ? String(n) : `sympy.Rational(${n}, ${d})`;
    },
    factorial: (x) => `sympy.factorial(${x})`,
    perm: (n, k) => `sympy.ff(${n}, ${k})`,
    comb: (n, k) => `sympy.binomial(${n}, ${k})`,
    ops: {
        '/': (parts, node) => (isInteger(node.args[0]) && isInteger(node.args[1]) ? `sympy.Rational(${parts[0]}, ${parts[1]})` : null),
        '^': (parts, node) => (node.args[0].type === 'symbol' && node.args[0].value === 'e' ? `sympy.exp(${parts[1]})` : null),
        '=': (parts) => `sympy.Eq(${parts[0]}, ${parts[1]})`,
        '===': (parts) => `sympy.Eq(${parts[0]}, ${parts[1]})`,
        '≡': (parts) => `sympy.Eq(${parts[0]}, ${parts[1]})`,
        '≠': (parts) => `sympy.Ne(${parts[0]}, ${parts[1]})`,
        '≠=': (parts) => `sympy.Ne(${parts[0]}, ${parts[1]})`,
        mod: (parts) => `sympy.Mod(${parts[0]}, ${parts[1]})`,
        pmod: (parts, node, render) => {
            const [statement] = node.args;
            return statement.type === 'op' && ['≡', '='].includes(statement.op)
                ? `sympy.Eq(sympy.Mod((${render(statement.args[0])}) - (${render(statement.args[1])}), ${parts[1]}), 0)`
                : `sympy.Mod(${parts[0]}, ${parts[1]})`;
        },
        '!': (parts) => `sympy.factorial(${parts[0]})`,
        perm: (parts) => `sympy.ff(${parts[0]}, ${parts[1]})`,
        comb: (parts) => `sympy.binomial(${parts[0]}, ${parts[1]})`,
        gcd: (parts) => (parts.length === 2 ? `sympy.gcd(${parts.join(', ')})` : `sympy.gcd_list([${parts.join(', ')}])`),
        max: (parts) => `sympy.Max(${parts.join(', ')})`,
        min: (parts) => `sympy.Min(${parts.join(', ')})`,
        floor: (parts) => `sympy.floor(${parts[0]})`,
        ceil: (parts) => `sympy.ceiling(${parts[0]})`,
        csc: (parts) => `sympy.csc(${parts[0]})`,
        sec: (parts) => `sympy.sec(${parts[0]})`,
        cot: (parts) => `sympy.cot(${parts[0]})`,
        ln: (parts) => `sympy.log(${parts[0]})`,
        log: (parts, node) => (node.args[0].type === 'symbol' && node.args[0].value === 'e' ? `sympy.log(${parts[1]})` : `sympy.log(${parts[1]}, ${parts[0]})`),
        loglog: (parts) => `sympy.log(sympy.log(${parts[0]}))`,
        logloglog: (parts) => `sympy.log(sympy.log(sympy.log(${parts[0]})))`,
        expm1: (parts) => `(sympy.exp(${parts[0]}) - 1)`,
        // the real root of a negative number for an odd index: sympy.root(-8, 3) is the complex 1 + √3·i. Of a
        // symbol, SymPy's own root stays (its real_root is piecewise, and differentiates as such)
        root: (parts, node) => (node.args[0].type === 'number' && /^\d*[13579]$/.test(node.args[0].value)
            && (node.args[1].type === 'number' || (node.args[1].op === 'neg' && node.args[1].args[0].type === 'number'))
            ? `sympy.real_root(${parts[1]}, ${parts[0]})` : `sympy.root(${parts[1]}, ${parts[0]})`),
        // halves away from zero, written so it works on symbols too (Python's round does not)
        // (an expression is bound once, as in Python: written out, nesting would triple it each level)
        round: (parts, node) => {
            const zero = node.args[1].type === 'number' && node.args[1].value === '0';
            const body = (x, d) => {
                const scaled = zero ? `(${x})` : `(${x}) * 10**(${d})`;
                const up = `sympy.floor(${scaled} + sympy.Rational(1, 2))`;
                const down = `-sympy.floor(-${scaled} + sympy.Rational(1, 2))`;
                const rounded = `sympy.Piecewise((${up}, ${x} >= 0), (${down}, True))`;
                return zero ? rounded : `${rounded} / 10**(${d})`;
            };
            if (zero) return once(parts[0], (x) => body(x));
            return atom(parts[0]) && atom(parts[1]) ? body(parts[0], parts[1]) : `(lambda _v, _p: ${body('_v', '_p')})(${parts[0]}, ${parts[1]})`;
        },
        '&': (parts, node, render) => flatten('&', node, render, 'sympy.And'),
        '|': (parts, node, render) => flatten('|', node, render, 'sympy.Or'),
        '\\not': (parts) => `sympy.Not(${parts[0]})`,
        '\\xor': (parts) => `sympy.Xor(${parts.join(', ')})`,
        '\\nand': (parts) => `sympy.Nand(${parts.join(', ')})`,
        '\\implies': (parts) => `sympy.Implies(${parts.join(', ')})`,
        '\\iff': (parts) => `sympy.Equivalent(${parts.join(', ')})`,
        '\\nor': (parts) => `sympy.Nor(${parts.join(', ')})`,
        '?:': (parts) => `sympy.Piecewise((${parts[1]}, ${parts[0]}), (${parts[2]}, True))`,
        '∈': (parts, node, render) => `sympy.Contains(${parts[0]}, ${symSet(node.args[1], render)})`,
        '∉': (parts, node, render) => `sympy.Not(sympy.Contains(${parts[0]}, ${symSet(node.args[1], render)}))`,
        '∪': (parts, node, render) => `sympy.Union(${node.args.map((a) => symSet(a, render)).join(', ')})`,
        '∩': (parts, node, render) => `sympy.Intersection(${node.args.map((a) => symSet(a, render)).join(', ')})`,
        '{}': (parts) => `sympy.FiniteSet(${parts.join(', ')})`,
        der: (parts, node, render) => {
            // at a point, der(f, x = a): differentiate, then put a in for x
            const point = node.args[1];
            if (point.type === 'op' && point.op === '=') return `sympy.diff(${parts[0]}, ${render(point.args[0])}).subs(${render(point.args[0])}, ${render(point.args[1])})`;
            return `sympy.diff(${parts.join(', ')})`;
        },
        int: (parts, node, render) => {
            const [f, second, third, fourth] = node.args;
            const hasVariable = node.args.length >= 2 && isVariable(second);
            const v = hasVariable ? render(second) : firstVariable(f) || 'x';
            let bounds = [];
            if (node.args.length === 4) bounds = [third, fourth];
            else if (node.args.length === 3) bounds = hasVariable ? [third] : [second, third];
            else if (node.args.length === 2 && !hasVariable) bounds = [second];
            bounds = bounds.map(render);
            if (!bounds.length) return `sympy.integrate(${render(f)}, ${v})`;
            return `sympy.integrate(${render(f)}, (${v}, ${bounds[0]}, ${bounds[1] ?? 'sympy.oo'}))`;
        },
        lim: (parts, node, render) => {
            // lim(f, x → a), lim(f, x, a[, side]), or lim(f, a) with the variable read from f
            const [f, second] = node.args;
            const arrow = second?.type === 'op' && second.op === '→';
            if (node.args.length < 2) throw new Error('A limit needs a point: lim(f, x → a)');
            const [variable, to] = arrow ? second.args.map(render)
                : node.args.length === 2 ? [firstVariable(f) || 'x', parts[1]] : [parts[1], parts[2]];
            const side = node.args[3]?.type === 'symbol' ? LIMIT_SIDES[node.args[3].value] ?? '' : '';
            return `sympy.limit(${parts[0]}, ${variable}, ${to}${side})`;
        },
        '\\sumidx': (parts, node, render) => symbolicIndexed('summation', node, render),
        '\\prodidx': (parts, node, render) => symbolicIndexed('product', node, render),
    },
};

/** \sum_{i=1}^{n} f → sympy.summation(f, (i, 1, n)). */
function symbolicIndexed(name, node, render) {
    const [f, from, to] = node.args;
    if (node.args.length < 3 || from.type !== 'op' || from.op !== '=' || from.args[0].type !== 'symbol') return null;
    return `sympy.${name}(${render(f)}, (${render(from.args[0])}, ${render(from.args[1])}, ${render(to)}))`;
}

const LANGUAGES = { javascript: JS, python: PY, numpy: NP, sympy: SY };

/** @param {'javascript'|'python'|'numpy'|'sympy'} language */
export function toCode(node, language = 'javascript') {
    const lang = LANGUAGES[language] ?? JS;
    // each node is written once, however often a rule asks for it: a rule that reads its operands, then falls back
    // to another that reads them again, doubled the work at every level (x/y/y/… 25 deep took seconds)
    const written = new Map();
    const render = (n) => {
        let text = written.get(n);
        if (text === undefined && notationOnly(n)) throw new Error(`No ${lang.title} for ${notationOnly(n)}`);
        if (text === undefined && n.type === 'op' && n.op === 'setbuilder') throw new Error(`No ${lang.title} for a set described by a condition (only a test of membership in one)`);
        const test = text === undefined ? setCondition(n) : null;   // y ∈ {x | P}: P with y for x
        if (test) written.set(n, text = `(${render(test)})`);
        if (text === undefined) written.set(n, text = guardLength(n.type === 'op' ? operation(n, render, lang) : leaf(n, lang)));
        return text;
    };
    return render(node);
}

function leaf(node, lang) {
    const v = node.value;
    const percent = node.type === 'symbol' && percentDecimal(v);
    if (percent) return leaf({ type: 'number', value: percent }, lang);   // 50% is 0.5
    if (node.type === 'number') {
        const n = v.endsWith('..') ? repeatingDecimal(v) : v;   // 0.33.. is a third, not 0.33
        return lang.exactNumber ? lang.exactNumber(n) : n;
    }
    // Re-quoted as a JSON literal ("…", escaped): a template literal or a stray quote in the
    // user's text could otherwise become code. Valid JavaScript and Python alike.
    if (node.type === 'string' && lang.noStrings) throw new Error(`No SymPy for text (${v}): SymPy compares numbers and symbols, not strings`);
    if (node.type === 'string') return JSON.stringify(/^(["'`]).*\1$/s.test(v) ? v.slice(1, -1) : v);
    if (v === '⋯') throw new Error(`No ${lang.python ? 'Python' : 'JavaScript'} for ⋯: a sum written out with "and so on" has no value to work out (write it with ∑)`);
    switch (v) {
        case 'pi': case 'π': return lang.pi;
        case 'e': return lang.e;
        case 'tau': case 'τ': return lang.tau;
        case '∞': return lang.inf;
        case '-∞': return '-' + lang.inf;
        case '°': return lang.degree;
        case 'true': return lang.true;
        case 'false': return lang.false;
        case 'null': case 'undefined': return lang.null;
        case '\\+': case '\\-': return v[1];
    }
    return identifier(v, lang);
}

/** Python keywords a variable might be called: `lambda` the rate, `in` the inflow. */
const PYTHON_KEYWORDS = new Set(['and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del',
    'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'nonlocal',
    'not', 'or', 'pass', 'raise', 'return', 'try', 'while', 'with', 'yield']);

/**
 * A name as the language writes it: f′ → f_prime, f⁻¹ → f_inverse, and in
 * Python a keyword gets a trailing underscore (lambda → lambda_).
 */
function identifier(name, lang = JS) {
    if (name === BLANK) throw new Error(`No ${lang.title} for ${BLANK_REFUSED}`);   // ≤ 4: nothing to compare with
    const id = name.replace(/′/g, '_prime').replace('⁻¹', '_inverse');
    // a name from a postfix array or tree is anything at all: one that isn't a name in the language is refused
    if (!IDENTIFIER.test(id)) throw new Error(`No ${lang.title} for the name ${JSON.stringify(name)}: not a name in ${lang.title}`);
    return lang.python && PYTHON_KEYWORDS.has(id) ? id + '_' : id;
}
/** A name both JavaScript and Python accept: a letter or _, then letters, digits and _ (θ, Δx and x_1 included). */
const IDENTIFIER = /^[\p{L}_][\p{L}\p{N}_]*$/u;

/** A variable's name in generated Python: what a template's parameters must be called. */
export const pythonName = (name) => identifier(name, PY);

/**
 * The operator that decides brackets in code, which can differ from the
 * math: a small factorial is written out as a product, csc x as 1 / sin x,
 * and some operators already come wrapped in their own brackets.
 */
const SELF_BRACKETED = new Set(['&', '|', '\\xor', '\\nand', '\\nor', '\\implies', '\\iff', '?:', 'mean', 'log']);

/** What SymPy always writes as a call (sympy.factorial(n), sympy.Eq(a, b)): never bracketed again. */
const SY_CALLS = new Set(['!', 'perm', 'comb', 'mod', 'pmod', '=', '===', '≡', '≠', '≠=', '&', '|', '\\not', '\\xor', '\\nand', '\\nor', '\\implies', '\\iff',
    '?:', '∈', '∉', '∪', '∩', 'der', 'int', 'lim', '\\sumidx', '\\prodidx', 'floor', 'ceil', 'ln', 'log', 'loglog', 'logloglog', 'root', 'max', 'min', 'gcd', 'csc', 'sec', 'cot', '{}', 'pmatrix', 'bmatrix', 'vmatrix']);

function codeBracketOp(node, lang = JS) {
    if (lang === SY && SY_CALLS.has(node.op)) return null;
    // Python's `not` binds looser than + and ==: (not a) + 1 keeps its brackets, as an and/or does
    if (lang === PY && node.op === '\\not') return '&';
    // sum(x) of one item is written as the item (numpy: a function call)
    if ((node.op === 'sum' || node.op === 'prod') && node.args.length === 1) {
        return node.args[0].type === 'op' ? codeBracketOp(node.args[0], lang) : null;
    }
    if (node.op === '!' || node.op === 'perm') return '*';
    if (['comb', 'csc', 'sec', 'cot'].includes(node.op)) return '/';
    if (node.op === 'round' && !(node.args[1].type === 'number' && node.args[1].value === '0')) return '/';
    if (SELF_BRACKETED.has(node.op)) return null;
    return bracketOp(node);
}

const MATH_FUNCTIONS = {
    sqrt: 'sqrt', floor: 'floor', ceil: 'ceil', ln: 'log', expm1: 'expm1',
    sin: 'sin', cos: 'cos', tan: 'tan', sinh: 'sinh', cosh: 'cosh', tanh: 'tanh',
    arcsin: 'asin', arccos: 'acos', arctan: 'atan', arcsinh: 'asinh', arccosh: 'acosh', arctanh: 'atanh',
    atan2: 'atan2',
};

const RECIPROCALS = { csc: 'sin', sec: 'cos', cot: 'tan' };

/** A number written without a sign: 3.7 */
const isUnsigned = (text) => /^\d+(\.\d+)?$/.test(text);

/** A name, a number or a call: needs no brackets as a factor. */
/**
 * Short code with no call in it (x, -x, 1 / 3): fine to write more than once (x < 0 ? -f(-x) : f(x)). Anything
 * longer is bound once instead, or nesting would double or triple it each level; a call (Math.random()) is never
 * repeated, as each would run again.
 */
const atom = (text) => text.length <= 16 && !/[\w.$]\s*\(/.test(text);

/** Python: `body(x)` for short code (bracketed unless simple), else `(lambda _v: body(_v))(x)`: x written and worked out once. */
/** Python: `rounded`, kept from math.floor's error on NaN and ±∞ (which stay as they are) unless the code is numbers only. */
const finite = (code, rounded, x) => (/[A-Za-z_]/.test(code) ? `(${rounded} if abs(${x}) < math.inf else ${x})` : rounded);

const once = (x, body) => (atom(x) ? body(simple(x) ? x : `(${x})`) : `(lambda _v: ${body('_v')})(${x})`);

/** Code standing alone as an operand: a name, a number or a call as it is, anything else in brackets. */
const bracketed = (text) => (simple(text) ? text : `(${text})`);

function simple(text) {
    if (/^[\w.]+$/.test(text)) return true;
    const m = /^[\w.$]+\(/.exec(text);
    if (!m) return false;
    for (let i = m[0].length - 1, depth = 0; i < text.length; i++) {   // the call's bracket closes at the very end
        if (text[i] === '(') depth++;
        else if (text[i] === ')' && --depth === 0) return i === text.length - 1;
    }
    return false;
}

/** lim(f, x, a, r): SymPy's side of a one-sided limit */
const LIMIT_SIDES = { r: ', "+"', l: ', "-"' };

/** After a minus: -(-5), never --5 (a syntax error in JavaScript, a decrement in GLSL, a comment in SQL). */
export const noSign = (text) => (text.startsWith('-') ? `(${text})` : text);

/** The operators Python writes as comparisons, which it chains: <, >, <=, >=, ==, !=, in, not in. */
const PY_COMPARISONS = new Set(['<', '>', '≤', '≥', '=', '===', '≠', '≠=', '∈', '∉']);

function operation(node, render, lang) {
    const chained = lang.python && lang.name !== 'sympy' ? null : expandChain(node);   // Python chains comparisons itself
    if (chained) return render(chained);
    const { op, args } = node;
    const [a, b] = args;
    const sideOf = (parentOp, child, s) => {
        // Python chains every comparison (and in, not in): y == x > 0 is (y == x) and (x > 0). A comparison inside
        // another is bracketed, except the left link of a chain written as one (3 < x < 7: 3 x < 7 <)
        if (lang.python && lang.name !== 'sympy' && PY_COMPARISONS.has(parentOp) && child.type === 'op'
            && PY_COMPARISONS.has(child.op) && !(s === 'left' && expandChain(node))) return `(${render(child)})`;
        const childOp = child.type === 'op' ? codeBracketOp(child, lang) : null;
        return needsParens(parentOp, childOp, s) ? `(${render(child)})` : render(child);
    };
    const side = (child, s) => sideOf(op, child, s);
    // a number in a set operation is a set of one, as evaluate() and JavaScript take it: Python's set(3) is an error
    const asSet = (child) => (lang.python && (child.type === 'number' || (child.op === 'neg' && child.args[0].type === 'number')) ? `[${render(child)}]` : render(child));
    const list = () => args.map(render).join(', ');
    const binary = (symbol) => `${side(a, 'left')} ${symbol} ${side(b, 'right')}`;
    const unary = (child) => {
        const childOp = child.type === 'op' ? codeBracketOp(child, lang) : null;
        const childPrec = childOp ? operator(childOp)?.prec : undefined;
        const bracket = childPrec !== undefined && childPrec < (op === '\\not' ? operator('\\not').prec : 100);
        return bracket ? `(${render(child)})` : render(child);
    };

    // 0 === false is false in every language (Python's 0 == False is True); 1 == true only JavaScript converts
    const mixed = lang !== JS && mixedEquality(node);
    if (mixed && !mixed.strict) throw new Error(`No ${lang.title} for ${mixed.refusal}`);
    if (mixed && !(lang.noStrings && args.some((n) => n.type === 'string'))) return mixed.answer ? lang.true : lang.false;
    // a list or a matrix: the matrix product, and = entry by entry, as evaluate() takes them ([[1, 2]] * [[3], [4]] is [[11]])
    if (op === '*' && args.length === 2 && !isMinusOneTimes(node) && args.some(isListValued)) return listProduct(node, render, lang, side);
    if ((op === '=' || op === '≠') && args.some(isListValued)) {
        const same = listEquality(node, render, lang);
        if (same) return op === '=' ? same : lang.not(same);
    }

    const special = lang.ops?.[op]?.(args.map(render), node, render);
    if (special != null) return special;
    const inverse = inverseReciprocal(node) ?? evaluationDifference(node);   // [F]_a^b: F(b) - F(a)
    if (inverse) return `(${render(inverse)})`;   // arcsec u: acos(1 / u)
    if (MATH_FUNCTIONS[op]) return `${lang.math(MATH_FUNCTIONS[op])}(${list()})`;
    if (RECIPROCALS[op]) return `1 / ${lang.math(RECIPROCALS[op])}(${render(a)})`;
    if (op === 'det') {   // det([[1, 2], [3, 4]]): the list of rows written as the language's matrix (sympy.Matrix(…).det())
        const rows = matrixRows(a);
        return lang.det(rows ? lang.matrix(rows.map((r) => r.map(render))) : render(a));
    }
    if (MATRICES[op]) {
        const m = lang.matrix(matrixRows(node).map((r) => r.map(render)));
        return op === 'vmatrix' ? lang.det(m) : m;
    }
    // Python's {} is an empty dict: its empty set is set()
    if (op === '{}' && !node.args.length && lang.emptySet && lang.list['{}'][0] === '{') return lang.emptySet;
    if (lang.list[op]) return lang.list[op][0] + list() + lang.list[op][1];
    if (lang.eq[op]) return binary(lang.eq[op]);
    if (isStartsWith(op) && lang.startsWith) return lang.startsWith(...startsWithArgs(node).map(render));
    if (isCustomFunction(op)) return `${identifier(customName(op), lang)}(${list()})`;

    switch (op) {
        case '+': case '-': case '*': case '/': case 'mod':
            if (op === '*' && isMinusOneTimes(node)) return operation({ ...node, op: 'neg', args: [b] }, render, lang);   // -x, bracketed as -x is
            // mod takes the divisor's sign, as in math (and Python's %): -7 mod 3 is 2, where JavaScript's % gives -1
            if (op === 'mod' && !lang.python && !(isUnsigned(render(a)) && isUnsigned(render(b)))) {   // 7 % 3 needs no more
                if (!atom(render(b))) return `${JS_HELPERS.mod}(${render(a)}, ${render(b)})`;   // the divisor is written three times: once
                const r = sideOf('mod', b, 'right');
                return `((${sideOf('mod', a, 'left')} % ${r}) + ${r}) % ${r}`;
            }
            return binary(op === 'mod' ? '%' : op);
        case '<': case '>':
            return binary(op);
        case '≤':
            return binary('<=');
        case '≥':
            return binary('>=');
        case '^': {
            const base = render(a);
            const bracketBase = needsParens('^', codeBracketOp(a, lang), 'left') || base.startsWith('-');
            const b0 = bracketBase ? `(${base})` : base;
            return lang.pow ? lang.pow(b0, render(b)) : `${b0} ** ${side(b, 'right')}`;
        }
        case 'neg':
            return '-' + noSign(unary(a));
        case 'pm':   // both values
            return `${lang.list['[]'][0]}${render(a)}, -${noSign(unary(a))}${lang.list['[]'][1]}`;
        case '≈':
            return lang.close(render(a), render(b));
        case '≡':   // without a modulus, congruent just means equal
            return binary(lang.eq['=']);
        case 'pmod':
            return congruence(node, render, lang);
        case '∪':
            return lang.union(asSet(a), asSet(b));
        case '∩':
            return lang.intersection(asSet(a), asSet(b));
        case '\\not':
            return lang.not(unary(a));
        case '!': {
            const n = smallWhole(a, 13);
            if (n <= 1) return '1';
            if (n) return Array.from({ length: n }, (_, i) => n - i).join(' * ');
            return lang.factorial(render(a));
        }
        case 'perm': case 'comb': {
            const n = smallWhole(a, 21);
            const k = smallWhole(b, 21);
            if (n >= k) {
                if (k === 0) return '1';
                const top = Array.from({ length: k }, (_, i) => n - i).join(' * ');
                if (op === 'perm') return top;
                return `(${top}) / (${Array.from({ length: k }, (_, i) => i + 1).join(' * ')})`;
            }
            return lang[op](render(a), render(b));
        }
        case 'abs':
            return `${lang.abs}(${render(a)})`;
        case 'root': {
            // an odd root of a negative number is real: cbrt(-8) is -2, where pow(-8, 1/3) is NaN
            const n = a.type === 'number' && /^\d+$/.test(a.value) ? Number(a.value) : 0;
            if (n > 1 && n % 2 === 1 && lang.oddRoot) {
                const x = render(b);
                return lang.oddRoot(simple(x) ? x : `(${x})`, n);
            }
            // an index known only as it runs (or a negative odd one): real when it is odd, as evaluate() takes it
            if (lang.realRoot && (a.type !== 'number' || /^-\d*[13579]$/.test(a.value))) return lang.realRoot(render(a), render(b));
            return `${lang.math('pow')}(${render(b)}, 1 / (${render(a)}))`;
        }
        case 'log':
            if (a.type === 'symbol' && a.value === 'e') return `${lang.math('log')}(${render(b)})`;
            return `(${lang.math('log')}(${render(b)}) / ${lang.math('log')}(${render(a)}))`;
        case 'loglog':
            return `${lang.math('log')}(${lang.math('log')}(${render(a)}))`;
        case 'logloglog':
            return `${lang.math('log')}(${lang.math('log')}(${lang.math('log')}(${render(a)})))`;
        case 'round':
            return lang.round(render(a), render(b));
        case 'fixed':
            return lang.fixed(render(a), render(b), b.type === 'number' && /^\d+$/.test(b.value) ? b.value : null);
        case 'random':
            return lang.random;
        case 'max': case 'min':   // Python's max(x) of one number is an error: the number is its own max
            return lang.python && args.length === 1 ? bracketed(render(a)) : `${lang[op]}(${list()})`;
        case 'gcd':
            return lang.gcd(list());
        case 'mean':   // written out as a sum, so bracket like +
            return `((${args.map((x, i) => sideOf('+', x, i ? 'right' : 'left')).join(' + ')}) / ${args.length})`;
        case 'sum':   // written out as a + b + c, so bracket like +
            return args.map((x, i) => sideOf('+', x, i ? 'right' : 'left')).join(' + ');
        case 'prod':
            return args.map((x, i) => sideOf('*', x, i ? 'right' : 'left')).join(' * ');
        case '&':
            return lang.both(render(a), render(b));
        case '|':
            return lang.either(render(a), render(b));
        case '\\xor': {
            if (lang.xor) return lang.xor(render(a), render(b));   // a true or false, not one of the operands
            const l = side(a, 'left');
            const r = side(b, 'right');
            return lang.either(lang.both(l, lang.not(`(${r})`)), lang.both(lang.not(`(${l})`), r));
        }
        case '\\nand':
            return lang.not(lang.both(side(a, 'left'), side(b, 'right')));
        case '\\implies': {   // not p, or q
            const l = side(a, 'left');
            return lang.either(lang.not(`(${l})`), side(b, 'right'));
        }
        case '\\iff': {   // both, or neither
            const l = side(a, 'left');
            const r = side(b, 'right');
            return lang.either(lang.both(l, r), lang.both(lang.not(`(${l})`), lang.not(`(${r})`)));
        }
        case '\\nor':
            return lang.not(lang.either(side(a, 'left'), side(b, 'right')));
        case '?:':
            return lang.ternary(conditionNeedsBrackets(a) ? `(${render(a)})` : render(a), render(b), render(args[2]));   // (y == x > 0) ? …
        case '∈': case '∉':
            return membership(node, render, lang);
        case '±':
            return `${lang.list['[]'][0]}${render(a)} + ${side(b, 'right')}, ${render(a)} - ${side(b, 'right')}${lang.list['[]'][1]}`;
        case '→':
            return `${render(a)}, ${render(b)}`;
        case '_':
            return b.type === 'op' ? `${render(a)}[${render(b)}]` : `${render(a)}_${render(b)}`;
        case 'der':
            if (!lang.derivative) refuse(lang, 'a derivative');
            return lang.derivative(render(a), render(b));
        case 'int':
            return integral(args, render, lang);
        case 'lim':   // a 4th argument says which side: "r" or "l"
            if (!lang.limit) refuse(lang, 'a limit');
            // the side is r or l and nothing else: it is written inside quotes, so text there could close them
            return lang.limit(args.map((x, i) => {
                if (i !== 3) return render(x);
                const side = x.type === 'symbol' || x.type === 'string' ? x.value.replace(/^["'`]|["'`]$/g, '') : '';
                if (side !== 'r' && side !== 'l') throw new Error(`A limit's side is r or l, not ${JSON.stringify(side || x.value || x.op)}`);
                return `"${side}"`;
            }));
        case '\\sumidx':
            return indexed('sum', args, render, lang);
        case '\\prodidx':
            return indexed('prod', args, render, lang);
    }
    throw new Error(`No ${lang.name} for '${op}'`);
}

/** A flat list written out, [1, 2]: entry by entry in a product (a list of rows is a matrix). */
const isFlatList = (n) => n.type === 'op' && n.op === '[]' && n.args.length > 1 && !matrixRows(n);

/**
 * A product with a list or a matrix in it. JavaScript: an inline helper (js-helpers.js), as evaluate() works it out.
 * Python and numpy: np.dot, the matrix product (a list as a column, or a row; a number scales), or np.multiply
 * between flat lists, entry by entry — Python's own * repeats a list, and numpy's multiplies matrices entry by entry.
 * SymPy: its Matrix product.
 */
function listProduct(node, render, lang, side) {
    const [a, b] = node.args;
    if (lang === JS) return `${JS_HELPERS.times}(${render(a)}, ${render(b)})`;
    if (lang === SY) {
        if ([a, b].some(isFlatList)) throw new Error('No SymPy for a product with a list (write the list as a matrix, bmatrix(…))');
        const matrix = (n, s) => (n.type === 'op' && n.op === '[]' ? `sympy.Matrix(${render(n)})` : side(n, s));
        return `${matrix(a, 'left')} * ${matrix(b, 'right')}`;
    }
    const flat = [a, b].every((n) => !isListValued(n) || isFlatList(n));
    return `np.${flat ? 'multiply' : 'dot'}(${render(a)}, ${render(b)})`;
}

/** a = b between lists, entry by entry: JavaScript's == asks whether they are the same object, and numpy's compares
 *  entry by entry into an array. Null where the language's own = already does it (Python's lists, SymPy's matrices). */
function listEquality(node, render, lang) {
    const [a, b] = node.args;
    if (lang === JS) return `${JS_HELPERS.same}(${render(a)}, ${render(b)})`;
    if (lang === SY) {   // a list of rows compared with a Matrix is a Matrix: Eq(Matrix, list) is not
        const matrix = (n) => (n.type === 'op' && n.op === '[]' && matrixRows(n) ? `sympy.Matrix(${render(n)})` : render(n));
        return `sympy.Eq(${matrix(a)}, ${matrix(b)})`;
    }
    const product = (n) => n.type === 'op' && n.op === '*' && isListValued(n);   // np.dot's answer is an array
    if (lang === NP ? node.args.some(isListValued) : node.args.some(product)) return `np.array_equal(${render(a)}, ${render(b)})`;
    return null;
}

/** x ∈ ℝ, ℤ, ℕ as code: is it a (whole, positive whole) number? */
const NUMBER_SETS = {
    'ℝ': { javascript: (v) => `Number.isFinite(${v})`, python: (v) => `math.isfinite(${v})`, numpy: (v) => `np.isfinite(${v})` },
    'ℤ': { javascript: (v) => `Number.isInteger(${v})`, python: (v) => `float(${v}).is_integer()`, numpy: (v) => `(np.mod(${v}, 1) == 0)` },
    'ℕ': {
        javascript: (v) => `(Number.isInteger(${v}) && ${v} > 0)`,
        python: (v) => `(float(${v}).is_integer() and ${v} > 0)`,
        numpy: (v) => `np.logical_and(np.mod(${v}, 1) == 0, ${v} > 0)`,
    },
};

/** Sets a test in code can't decide (SymPy's flavour writes them as S.Rationals, S.Complexes). */
const UNDECIDABLE_SETS = {
    'ℚ': 'a number in code is a double, always a fraction, so whether it is rational can\'t be told ({ sympy: true } can)',
    'ℂ': 'a number in code is never complex',
};

function membership(node, render, lang) {
    const [x, set] = node.args;
    const search = lang.substring && substringTest(node);   // "ab" ∈ name: is the text in the value?
    if (search) return lang.substring(render(search.within), render(search.text), node.op === '∉');
    // a double is always a fraction, and never complex: whether it is in ℚ can't be told (SymPy, exact, can)
    if (set.type === 'symbol' && UNDECIDABLE_SETS[set.value]) throw new Error(`No ${lang.title} for ∈ ${set.value}: ${UNDECIDABLE_SETS[set.value]}`);
    const v = render(x);
    const numbers = set.type === 'symbol' && NUMBER_SETS[set.value];
    if (numbers) {
        const test = numbers[lang.name](v);
        return node.op === '∈' ? test : lang.not(test.startsWith('(') ? test : `(${test})`);
    }
    const interval = set.type === 'op' && ['()', '[]', '(]', '[)'].includes(set.op) && set.args.length === 2;
    if (interval) {
        const [lo, hi] = set.args.map(render);
        const lower = set.op[0] === '[' ? '>=' : '>';
        const upper = set.op[1] === ']' ? '<=' : '<';
        const test = lang.both(`${v} ${lower} ${lo}`, `${v} ${upper} ${hi}`);
        return node.op === '∈' ? test : lang.not(test);
    }
    return lang.contains(render(set), v, node.op === '∉');
}

/** a ≡ b (mod n) as code: is a - b a multiple of n? Anything else: its remainder mod n. */
function congruence(node, render, lang) {
    const [statement, n] = node.args;
    const zero = lang === JS ? '=== 0' : '== 0';
    if (statement.type === 'op' && ['≡', '='].includes(statement.op)) {
        const [l, r] = statement.args.map(render);
        return `((${l}) - (${r})) % (${render(n)}) ${zero}`;
    }
    return operation({ ...node, op: 'mod' }, render, lang);   // x (mod n) alone is x mod n: the divisor's sign, as everywhere
}

/** int(f[, x][, a[, b]]) — which argument is which depends on the count. */
function integral(args, render, lang) {
    const [f, second, third, fourth] = args;
    const hasVariable = args.length >= 2 && isVariable(second);
    const v = hasVariable ? render(second) : firstVariable(f) || 'x';
    // The bounds actually written; a single bound is a lower bound.
    let bounds = [];
    if (args.length === 4) bounds = [third, fourth];
    else if (args.length === 3) bounds = hasVariable ? [third] : [second, third];
    else if (args.length === 2 && !hasVariable) bounds = [second];
    bounds = bounds.map(render);

    if (!lang.integral) refuse(lang, 'an integral');
    if (!lang.python) return lang.integral([render(f), hasVariable ? v : JSON.stringify(v), ...bounds]);
    const definite = bounds.length ? [bounds[0], bounds[1] ?? lang.inf] : null;
    if (!definite && lang.symbolic) refuse(lang, 'an integral with no bounds');
    return lang.integral(null, render(f), v, definite);
}

/** No such thing in this language, and nothing to write in its place: an error, never a call to a function it lacks. */
function refuse(lang, what) {
    const symbolic = lang.symbolic && /derivative|limit|integral/.test(what);   // what SymPy does and numbers can't
    throw new Error(`No ${lang.title} for ${what}${symbolic ? ` (${lang.symbolic})` : ''}`);
}

/** \sumidx(f, i=1, n): a loop from the lower bound up to n. */
function indexed(kind, args, render, lang) {
    const [f, from, to] = args;
    // \sum_{i ∈ [3, 10]}: an interval with numbers at its ends is a loop between them
    if (args.length === 2 && from.type === 'op' && from.op === '∈' && from.args[0].type === 'symbol'
        && ['[]', '(]', '[)', '()'].includes(from.args[1].op) && from.args[1].args.every((e) => e.type === 'number' && Number.isFinite(Number(e.value)))) {
        const idx = from.args[0].value;
        const [lo, hi] = from.args[1].args.map((e) => Number(e.value));
        const first = from.args[1].op[0] === '[' ? Math.ceil(lo) : Math.floor(lo) + 1;
        const last = from.args[1].op[1] === ']' ? Math.floor(hi) : Math.ceil(hi) - 1;
        return lang.indexed(kind, idx, String(first), `${idx}<=${last}`, render(f), String(last));
    }
    if (args.length < 3) refuse(lang, `a ${kind === 'sum' ? 'sum' : 'product'} with no bounds to count between`);
    let idx;
    let lower;
    if (from.type === 'op' && from.op === '=' && from.args[0].type === 'symbol') {
        idx = from.args[0].value;
        lower = render(from.args[1]);
    } else {
        idx = firstVariable(from) || firstVariable(f) || 'i';
        lower = render(from);
    }
    // The upper bound is usually a value (n, 2n+1); \sum_{i in [3,10]} gives a condition instead.
    const isCondition = to.type === 'op' && (operator(to.op)?.prec ?? 100) < 50;
    const condition = isCondition ? render(to) : `${idx}<=${render(to)}`;
    return lang.indexed(kind, idx, lower, condition, render(f), render(to));
}

// Lookup tables are keyed by what people type: with no prototype, `constructor` or `toString`
// finds nothing rather than Object's own (tested in test/unit/security.test.js).
for (const table of [JS, PY, NP_NAMES, COMPARISONS, NP, SY_SETS, SY_INTERVALS, SY, LANGUAGES, MATH_FUNCTIONS, RECIPROCALS, NUMBER_SETS, UNDECIDABLE_SETS, LIMIT_SIDES]) Object.setPrototypeOf(table, null);
