/**
 * Tree → plain text with math symbols: `x^2 + 3 * x`, `√(x)`, `∫ x dx`; limits, definite integrals and sums
 * as the calls MathZetta reads back: `int(x, x, 0, 1)`, `lim(2 * x + 1, x → 3)`, `sum(i^2, i = 1, n)`.
 * Meant for people to read, not for any program to parse.
 */

import { needsParens, isCustomFunction, NOTATION } from '../operators.js';
import { GREEK, bracketOp, unaryNeedsBrackets, negatesProduct, isMinusOneTimes, isVariable, firstLeaf, customName, derivativeOrder, guardLength, MATRICES, matrixRows, conditionNeedsBrackets, writtenBrackets, raisedAsWritten, BLANK, isName, OPERATOR_NAMES, isOperatorName, drawnOpen, endsOpen, subscriptNeedsBrackets } from '../common.js';
import { firstVariable } from '../tree.js';

export function toPlainText(node) {
    const render = (n) => guardLength(n.type === 'op' ? operation(n, render) : leaf(n));
    return render(node);
}

function leaf(node) {
    const v = node.value;
    if (node.type !== 'symbol') return v;
    if (GREEK[v]) return GREEK[v];
    if (v === '\\+' || v === '\\-') return v[1];
    if (v === BLANK) return '';
    if (OPERATOR_NAMES[v]) return OPERATOR_NAMES[v];   // \max_{a ∈ A} is written max_{a ∈ A}: text has no backslashes
    return v;
}

/** The last factor of a product as written: max_x in 2 * max_x. */
const lastFactor = (n) => (n.type === 'op' && n.op === '*' && !n.written ? lastFactor(n.args[1]) : n);

const INFIX = {
    ...Object.fromEntries(Object.keys(NOTATION).map((symbol) => [symbol, symbol])),   // ⊆ ∖ ∼ ↦ ‥ …: the symbol itself
    '+': '+', '-': '-', '*': '*', '/': '/', '^': '^', mod: 'mod', '±': '±',
    '=': '=', '===': '===', '≠': '≠', '≠=': '≠', '<': '<', '>': '>', '≤': '≤', '≥': '≥',
    '∈': '∈', '∉': '∉', '→': '→', '≈': '≈', '∪': '∪', '∩': '∩', '≡': '≡',
    '&': '∧', '|': '∨', '\\xor': '⊕', '\\nand': '↑', '\\nor': '↓', '\\implies': '⇒', '\\iff': '⇔',
};

const GROUPS = { '()': ['(', ')'], '[]': ['[', ']'], '{}': ['{', '}'], '(]': ['(', ']'], '[)': ['[', ')'] };

function operation(node, render) {
    const { op, args } = node;
    const [a, b] = args;
    const side = (child, s) => (needsParens(op, bracketOp(child), s) ? `(${render(child)})` : render(child));
    const list = () => args.map(render).join(', ');
    // dy/dx, ∑[i] x, ∫ x dx: bracketed before a power, a subscript or a factor, unless written as a call, sum(x, i = 1, 3)
    const apart = (child, needs) => { const text = render(child); return needs(child) && !/^[a-z]+\(/.test(text) ? `(${text})` : text; };
    const unary = (child) => (unaryNeedsBrackets(op, child) ? `(${render(child)})` : render(child));

    // -1·x is written -x, bracketed as -x is; a + (-1·x) is a - x, and a - (-1·x) is a + x
    if (op === '*' && isMinusOneTimes(node)) return operation({ ...node, op: 'neg', args: [b] }, render);
    if (op === '+' && isMinusOneTimes(b)) return operation({ ...node, op: '-', args: [a, b.args[1]] }, render);
    if (op === '-' && isMinusOneTimes(b)) return operation({ ...node, op: '+', args: [a, b.args[1]] }, render);
    if (op === '^') {
        // E[X]^2, P(c_i)^2: the power of a name with its bracket, which is bracket enough
        if (raisedAsWritten(a)) return `${render(a)}^${side(b, 'right')}`;
        const base = drawnOpen(a) ? apart(a, drawnOpen) : side(a, 'left');
        // E[X]^2, P(A)^2: the bracket the power was written on
        if (node.written === '()' || node.written === '[]') return `${node.written[0]}${render(a)}${node.written[1]}^${side(b, 'right')}`;
        return `${base.startsWith('-') ? `(${base})` : base}^${side(b, 'right')}`;
    }
    // max_{a ∈ A} Q(a), argmax_θ L(θ), sup_x f(x): what an operator's name ranges over, then what it is taken of —
    // side by side, as it is written (no sign between them)
    if (op === '*' && !node.written && isOperatorName(lastFactor(a))) return `${side(a, 'left')} ${side(b, 'right')}`;
    // a name written against a bracket keeps it: P(c_i), E[X], d(g, x_i)
    const brackets = writtenBrackets(node);
    if (brackets) return side(a, 'left') + (bracketOp(b) === null && b.type === 'op' ? render(b) : brackets[0] + render(b) + brackets[1]);
    // E[X]^2: the name against its bracketed power, as it reads back
    if (op === '*' && !node.written && b.type === 'op' && b.op === '^' && (b.written === '()' || b.written === '[]') && isName(a)) return side(a, 'left') + render(b);
    // a product typed with · or × keeps it, so the text reads back the same way (parseSteps' written)
    if (op === '*' && node.written) return `${side(a, 'left')} ${node.written === 'cross' ? '×' : '·'} ${side(b, 'right')}`;
    if (op === '*' && endsOpen(a)) return `${apart(a, endsOpen)} ${INFIX[op]} ${side(b, 'right')}`;
    if (INFIX[op]) return `${side(a, 'left')} ${INFIX[op]} ${side(b, 'right')}`.trim();   // (trimmed: ≤ 4 has no left side)
    if (MATRICES[op]) return `${op}(${matrixRows(node).map((r) => `[${r.map(render).join(', ')}]`).join(', ')})`;
    if (GROUPS[op]) return GROUPS[op][0] + list() + GROUPS[op][1];
    if (isCustomFunction(op)) return `${customName(op)}(${list()})`;

    switch (op) {
        case 'neg': return '-' + (negatesProduct(a) ? `(${render(a)})` : unary(a));
        case 'pmod': return `${render(a)} (mod ${render(b)})`;
        case 'pm': return '±' + unary(a);
        case '!': return (drawnOpen(a) ? apart(a, drawnOpen) : unary(a)) + '!';
        case '\\not': return '¬' + unary(a);
        case 'sqrt': return `√(${render(a)})`;
        case 'root': {   // 3√(x) would read as 3 times √(x)
            const index = a.type === 'number' ? { 3: '∛', 4: '∜' }[a.value] : null;
            return index ? `${index}(${render(b)})` : `root(${render(a)}, ${render(b)})`;
        }
        case 'abs': return `|${render(a)}|`;
        case 'norm': return `‖${render(a)}‖`;
        case 'floor': return `⌊${render(a)}⌋`;
        case 'ceil': return `⌈${render(a)}⌉`;
        case 'log': return `log_${a.type === 'op' ? `(${render(a)})` : render(a)}(${render(b)})`;
        case 'loglog': return `ln(ln(${render(a)}))`;
        case 'logloglog': return `ln(ln(ln(${render(a)})))`;
        case 'perm': return `perm(${render(a)}, ${render(b)})`;   // nPk and C(n, k) would read back as products
        case 'comb': return `comb(${render(a)}, ${render(b)})`;
        case '_': {   // x_{i, j}: several subscripts are a list in braces; q_{(1)} keeps its brackets
            const base = apart(a, (n) => n.op !== '_' && subscriptNeedsBrackets(n));   // (a + b)_1; x_1_2 reads back as it is
            if (b.type === 'op' && b.op === '{}') return `${base}_{${b.args.map(render).join(', ')}}`;
            // a compound subscript in braces, or x_{t + 1} would read back as x_t + 1
            return `${base}_${b.type === 'op' && !isCustomFunction(b.op) ? `{${render(b)}}` : render(b)}`;
        }
        case '?:': return `${conditionNeedsBrackets(a) ? `(${render(a)})` : render(a)} ? ${render(b)} : ${render(args[2])}`;   // (y = x > 0) ? …: see conditionNeedsBrackets
        // each term bracketed as + and * would bracket it: prod(a + b, c) is (a + b) * c
        case 'sum': return args.map((x, i) => (needsParens('+', bracketOp(x), i ? 'right' : 'left') ? `(${render(x)})` : render(x))).join(' + ');
        case 'prod': return args.map((x, i) => (needsParens('*', bracketOp(x), i ? 'right' : 'left') ? `(${render(x)})` : render(x))).join(' * ');
        case 'setbuilder':   // {x : x > 2}, read back as written
            return `{${args.map(render).join(' : ')}}`;
        case 'evaluated':   // read back as written
            return `evaluated(${args.map(render).join(', ')})`;
        case 'der': {
            const { n, body, by, at, variable } = derivativeOrder(node);
            // at a point: der(f, x = 2), and der(f, x = 2, n) for the nth derivative (both read back)
            if (at) return `der(${render(body)}, ${render(by)} = ${render(at)}${n > 1 ? `, ${n}` : ''})`;
            const power = n > 1 ? `^${n}` : '';
            return variable
                ? `d${power}${render(body)}/d${render(by)}${power}`
                : `d${power}/d${render(by)}${power}(${render(body)})`;
        }
        case 'int': return integral(args, render);
        case 'lim': return limit(args, render);
        case '\\sumidx': return bigOperator('∑', args, render);
        case '\\prodidx': return bigOperator('∏', args, render);
    }
    return `${op}(${list()})`;   // sin, max, round, ... read fine as calls
}

function integral(args, render) {
    const [f, second] = args;
    // ∫ x dx reads back as written; with bounds, the call does (∫[0, 1] x dx would not, nor show where the body ends)
    // (the body is rendered once, in whichever is returned: twice, and nested integrals took twice as long at each level)
    if (args.length === 1 || (args.length === 2 && isVariable(second))) return `∫ ${render(f)} d${args.length === 2 ? render(second) : firstVariable(f) || 'x'}`;
    return `int(${args.map(render).join(', ')})`;
}

function limit(args, render) {
    const [f, second, third, fourth] = args;
    // lim(f, x → a), lim(f, x, a[, r|l]): the calls MathZetta reads back, the body bracketed by the call itself
    if (args.length === 4) return `lim(${render(f)}, ${render(second)}, ${render(third)}, ${firstLeaf(fourth).toLowerCase().startsWith('r') ? 'r' : 'l'})`;
    return `lim(${args.map(render).join(', ')})`;
}

function bigOperator(symbol, args, render) {
    const [f, from, to] = args;
    const name = symbol === '∑' ? 'sum' : 'prod';
    // sum(f, i = a, b) and prod(f, i ∈ S) read back as indexed (parse/build.js)
    if (args.length === 3 && from.type === 'op' && from.op === '=') return `${name}(${render(f)}, ${render(from)}, ${render(to)})`;
    if (args.length === 2 && from.type === 'op' && from.op === '∈') return `${name}(${render(f)}, ${render(from)})`;
    // ∑_0^3 i^2 names no index: the body's variable is it, written out so it reads back
    const index = firstVariable(f);
    if (args.length === 3 && index) return `${name}(${render(f)}, ${index} = ${render(from)}, ${render(to)})`;
    if (args.length === 1) return `${symbol} ${render(f)}`;
    if (args.length === 2) return `${symbol}[${render(from)}] ${render(f)}`;
    return `${symbol}[${render(from)}, ${render(to)}] ${render(f)}`;
}

// Lookup tables are keyed by what people type: with no prototype, `constructor` or `toString`
// finds nothing rather than Object's own (tested in test/unit/security.test.js).
for (const table of [INFIX, GROUPS]) Object.setPrototypeOf(table, null);
