/**
 * Tree → LaTeX (KaTeX-compatible).
 */

import { endsOpen, bodyNeedsBrackets, drawnOpen, subscriptNeedsBrackets, writtenBrackets, raisedAsWritten, BLANK, OPERATOR_NAMES, LETTER_STYLES, GREEK, needsBrackets, unaryNeedsBrackets, isMinusOneTimes, isImplicitProduct, isVariable, firstLeaf, customName, bracketOp, derivativeOrder, bracketedSides, piecewise, MATRICES, matrixRows, repeatingParts } from '../common.js';
import { firstVariable } from '../tree.js';
import { isCustomFunction, precedenceOf, NOTATION } from '../operators.js';

/**
 * @param {object} node expression tree
 * @param {object} [options]
 * @param {(node: object, latex: string) => string} [options.wrap] called with
 *   every node and its LaTeX; whatever it returns is used instead. Use it to
 *   tag subexpressions, e.g. `(n, s) => \htmlId{mz-${n.id}}{${s}}`.
 */
export function toLatex(node, options = {}) {
    const plain = (n) => (n.type === 'op' ? operation(n, plain) : leaf(n));
    const render = (n) => {
        const latex = n.type === 'op' ? operation(n, render) : leaf(n);
        return options.wrap ? options.wrap(n, latex) : latex;
    };
    // LaTeX with no command in it is read back as plain math, where a run of three letters is one name (xdx, rate):
    // products of letters are kept apart by a space there (TeX draws it as nothing). With a command, letters multiply.
    // Which it is is decided once, without the wrap hook, so wrap still sees each node once.
    lettersApart = true;
    try {
        const spaced = plain(node);
        lettersApart = !spaced.includes('\\');
        if (lettersApart && !options.wrap) return spaced;
        return render(node);
    } finally {
        lettersApart = false;
    }
}

let lettersApart = false;

const paren = (s) => `\\left(${s}\\right)`;
const PLUS = { op: '+' };    // the parent sum(…) and prod(…) bracket their terms as
const TIMES = { op: '*' };

/** α → alpha, Ω → Omega: Greek letters are written as LaTeX commands. */
const GREEK_NAMES = Object.fromEntries(Object.entries(GREEK).map(([name, letter]) => [letter, name]));

/** ℝ → \\mathbb{R}: the number sets. */
const BLACKBOARD = { 'ℝ': 'R', 'ℕ': 'N', 'ℤ': 'Z', 'ℚ': 'Q', 'ℂ': 'C' };

function leaf(node) {
    const v = node.value;
    if (node.type === 'string') return `\\text{${textEscape(v)}}`;   // typed text: it must not close the \text{} or start a command
    if (node.type === 'number') {
        const r = repeatingParts(v);   // 0.166.. → 0.1\overline{6}
        return r ? `${r.sign}${r.whole}.${r.prefix}\\overline{${r.block}}` : v;
    }
    if (GREEK[v]) return '\\' + v;
    if (GREEK_NAMES[v]) return '\\' + GREEK_NAMES[v];
    if (v === '\\+' || v === '\\-') return v[1];
    if (v === '∞' || v === '-∞') return v.replace('∞', '\\infty');
    if (v === '°') return '^{\\circ}';
    if (/^d[A-Za-z\u03B1-\u03C9]$/.test(v)) return `\\mathrm{d}${leaf({ type: 'symbol', value: v[1] })}`;   // a differential: \mathrm{d}x, \mathrm{d}\theta
    if (v === '⋯') return '\\cdots';
    if (v === BLANK) return '{}';                       // the missing side of ≤ 4
    if (OPERATOR_NAMES[v]) return v;                    // \max_{a \in A}
    if (SIGNS[v]) return SIGNS[v];
    if (BLACKBOARD[v]) return `\\mathbb{${BLACKBOARD[v]}}`;
    return name(v);
}

/**
 * y′′ → y'', Δx → \Delta x, rate → \mathrm{rate}: names as LaTeX writes
 * them. A word in italic would read as a product of letters, so it is upright.
 */
/**
 * A name from a postfix array or tree can hold anything: LaTeX's command characters are written as
 * characters, so `\href{…}` in a name stays text (parse() never makes such names).
 */
const MATH_SPECIAL = { '\\': '\\backslash ', '~': '\\sim ', '^': '\\hat{}', '_': '\\_' };
const texEscape = (v) => v.replace(/[\\{}$#&~%^_]/g, (c) => MATH_SPECIAL[c] ?? `\\${c}`);
/** The same for text mode (a string's \text{…}), whose commands differ. */
const TEXT_SPECIAL = { '\\': '\\textbackslash{}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}' };
const textEscape = (v) => v.replace(/[\\{}$#&~%^_]/g, (c) => TEXT_SPECIAL[c] ?? `\\${c}`);

function name(v) {
    if (/[\\{}$#&~^_]/.test(v)) return `\\mathrm{${texEscape(v)}}`;
    const greek = GREEK_NAMES[v[0]];
    if (greek && v.length > 1) return `\\${greek} ${name(v.slice(1))}`;
    if (/^[A-Za-z]{2,}$/.test(v)) return `\\mathrm{${v}}`;
    return v.replace(/′/g, "'").replace('⁻¹', '^{-1}').replace(/%/g, '\\%');   // % starts a comment in LaTeX
}

/** The signs that stand where a letter does. */
const SIGNS = { '∂': '\\partial ', '∇': '\\nabla ', '∀': '\\forall ', '∃': '\\exists ', 'ℓ': '\\ell ', '⊤': '\\top ', '⋃': '\\bigcup ', '⋂': '\\bigcap ', '△': '\\triangle ' };
/** Marks and alphabets written as a command around one argument: \hat{p}, \mathcal{L}. */
const WRAPPERS = new Set([...LETTER_STYLES, 'hat', 'widehat', 'tilde', 'widetilde', 'bar', 'overline', 'underline', 'vec', 'dot', 'ddot', 'boxed', 'cancel']);
const COMPARISONS = {
    ...Object.fromEntries(Object.entries(NOTATION).map(([symbol, [, command]]) => [symbol, command ? '\\' + command : '\\text{–}'])),   // ⊆ ∖ ∼ ↦ …
    '=': '=', '===': '=', '≠': '\\neq', '≠=': '\\neq', '<': '<', '>': '>', '≤': '\\leq', '≥': '\\geq',
    '∈': '\\in', '∉': '\\notin', '±': '\\pm', '≈': '\\approx', '∪': '\\cup', '∩': '\\cap', '≡': '\\equiv',
    '&': '\\land', '|': '\\lor', '\\xor': '\\oplus', '\\nand': '\\barwedge', '\\nor': '\\downarrow',
    '\\implies': '\\Rightarrow', '\\iff': '\\iff',
};

/** Functions written as a named operator applied to bracketed arguments. */
const NAMED = {
    sin: '\\sin', cos: '\\cos', tan: '\\tan', csc: '\\csc', sec: '\\sec', cot: '\\cot',
    sinh: '\\sinh', cosh: '\\cosh', tanh: '\\tanh',
    arcsin: '\\arcsin', arccos: '\\arccos', arctan: '\\arctan',
    arcsec: '\\operatorname{arcsec}', arccsc: '\\operatorname{arccsc}', arccot: '\\operatorname{arccot}',
    arcsinh: '\\sinh^{-1}', arccosh: '\\cosh^{-1}', arctanh: '\\tanh^{-1}',
    ln: '\\ln', max: '\\max', min: '\\min', gcd: '\\gcd', det: '\\det',
    round: '\\text{round}', fixed: '\\text{fixed}', atan2: '\\text{atan2}',
    random: '\\text{random}',
};

const GROUPS = { '()': ['(', ')'], '[]': ['[', ']'], '{}': ['\\{', '\\}'], '(]': ['(', ']'], '[)': ['[', ')'] };

function operation(node, render) {
    const { op, args } = node;
    const [a, b] = args;
    // A fraction is its own bracket: a \cdot \frac{b}{c} needs none.
    const side = (child, s) => (needsBrackets(node, child, s) && child.op !== '/' ? paren(render(child)) : render(child));
    const list = () => args.map(render).join(', ');

    if (op === '‥') return `${side(a, 'left')}\\text{–}${side(b, 'right')}`;
    if (COMPARISONS[op]) return `${side(a, 'left')} ${COMPARISONS[op]} ${side(b, 'right')}`.trim();
    if (NAMED[op]) return `${NAMED[op]}${paren(list())}`;
    if (MATRICES[op]) return `\\begin{${op}}${matrixRows(node).map((r) => r.map(render).join(' & ')).join(' \\\\ ')}\\end{${op}}`;
    if (GROUPS[op]) return GROUPS[op][0] + list() + GROUPS[op][1];
    if (isCustomFunction(op)) {
        const fn = customName(op);
        if (args.length === 1 && WRAPPERS.has(fn)) return `\\${fn}{${render(a)}}`;
        return (/^.(′*|⁻¹)$/.test(fn) ? name(fn) : `\\operatorname{${texEscape(fn)}}`) + paren(list());
    }

    switch (op) {
        case '→':
            return `${side(a, 'left')}\\to ${side(b, 'right')}`;
        // -1·x is written -x, bracketed as -x is; a + (-1·x) is a - x, and a - (-1·x) is a + x
        case '+':
            if (isMinusOneTimes(b)) return operation({ ...node, op: '-', args: [a, b.args[1]] }, render);
            return side(a, 'left') + ' + ' + side(b, 'right');
        case '-':
            if (isMinusOneTimes(b)) return operation({ ...node, op: '+', args: [a, b.args[1]] }, render);
            return side(a, 'left') + ' - ' + side(b, 'right');
        case '*': {
            if (isMinusOneTimes(node)) return operation({ ...node, op: 'neg', args: [b] }, render);
            const open = endsOpen(a);   // (∑ i) x
            const l = open ? paren(render(a)) : side(a, 'left');
            // a name written against a bracket, P(c_i), E[X]: the bracket as written
            const brackets = writtenBrackets(node);
            if (brackets) return l + (bracketOp(b) === null && b.type === 'op' ? render(b) : `\\left${brackets[0]}${render(b)}\\right${brackets[1]}`);
            const r = side(b, 'right');
            if (node.written) return `${l} ${node.written === 'cross' ? '\\times' : '\\cdot'} ${r}`;   // as typed: · or ×
            const sides = bracketedSides(node);
            if (!isImplicitProduct(a, b, { ...sides, left: sides.left || open })) return `${l} \\cdot ${r}`;
            if (r.startsWith('\\mathrm{d}')) return `${l}\\,${r}`;   // a differential: f'(x)\,\mathrm{d}x
            // \pi followed by a letter would read as one command: \pir
            if (/\\[a-zA-Z]+$/.test(l) && /^[a-zA-Z]/.test(r)) return `${l} ${r}`;
            // letters that would run into a word of three or more (x·d·x as xdx, r·a·t·e as rate) are kept apart by a
            // space, which TeX draws as nothing: MathZetta reads a long run of letters with no command as one name
            const run = (/[a-zA-Z]+$/.exec(l)?.[0].length ?? 0) + (/^[a-zA-Z]+/.exec(r)?.[0].length ?? 0);
            return lettersApart && run >= 3 && /[a-zA-Z]$/.test(l) && /^[a-zA-Z]/.test(r) && !/\\[a-zA-Z]*$/.test(l) ? `${l} ${r}` : l + r;
        }
        case '/':
            return `\\frac{${render(a)}}{${render(b)}}`;
        case '^': {
            const base = render(a);
            const exponent = render(b);
            const bracketBase = (needsBrackets(node, a, 'left') && !raisedAsWritten(a)) || base.startsWith('-') || drawnOpen(a);   // E[X]^2: its own bracket
            if (node.written === '[]') return `\\left[${base}\\right]^${exponent.length > 1 ? `{${exponent}}` : exponent}`;   // E[X]^2, as written
            return `${bracketBase || node.written === '()' ? paren(base) : base}^${exponent.length > 1 ? `{${exponent}}` : exponent}`;
        }
        case 'mod':
            return `${side(a, 'left')} \\bmod ${side(b, 'right')}`;
        case '_':   // x_{i, j}: several subscripts are a list with no brackets
            return `${subscriptNeedsBrackets(a) ? paren(render(a)) : render(a)}_{${b.type === 'op' && b.op === '{}' ? b.args.map(render).join(', ') : render(b)}}`;
        case 'neg':
            return '-' + (unaryNeedsBrackets(op, a) ? paren(render(a)) : render(a));
        case 'pmod':
            return `${render(a)} \\pmod{${render(b)}}`;
        case 'pm':
            return '\\pm ' + (unaryNeedsBrackets(op, a) ? paren(render(a)) : render(a));
        case '!':
            return (unaryNeedsBrackets(op, a) || drawnOpen(a) ? paren(render(a)) : render(a)) + '!';
        case '\\not':
            return '\\neg ' + (unaryNeedsBrackets(op, a) ? paren(render(a)) : render(a));
        case 'sqrt':
            return `\\sqrt{${render(a)}}`;
        case 'root':
        {
            const index = render(a);   // a ] inside the index ((0, 5]) would end it: \sqrt[{…}]
            return `\\sqrt[${index.includes(']') ? `{${index}}` : index}]{${render(b)}}`;
        }
        case 'abs':
            return `\\left|${render(a)}\\right|`;
        case 'norm':
            return `\\left\\|${render(a)}\\right\\|`;
        case 'floor':
            return `\\lfloor ${render(a)} \\rfloor`;
        case 'ceil':
            return `\\lceil ${render(a)} \\rceil`;
        case 'log':
            if (a.type === 'symbol' && a.value === 'e') return `\\ln${paren(render(b))}`;
            return `\\log_{${render(a)}}${paren(render(b))}`;
        case 'expm1':
            return `\\left(e^{${render(a)}}-1\\right)`;
        case 'loglog':
            return `\\ln${paren(`\\ln${paren(render(a))}`)}`;
        case 'logloglog':
            return `\\ln${paren(`\\ln${paren(`\\ln${paren(render(a))}`)}`)}`;
        case 'perm':
            return `{}^{${render(a)}}\\mathrm{P}_{${render(b)}}`;
        case 'comb':
            return `\\binom{${render(a)}}{${render(b)}}`;
        case '?:': {
            // a piecewise function: one line per branch, an else-chain flattened into one block
            const lines = piecewise(node).map(({ value, when }) => `${render(value)} & ${when ? `\\text{if } ${render(when)}` : '\\text{otherwise}'}`);
            return `\\begin{cases}${lines.join(' \\\\ ')} \\end{cases}`;
        }
        case 'sum':   // written out as a + b + c: each term bracketed as a + would bracket it
            return args.map((x, i) => (needsBrackets(PLUS, x, i ? 'right' : 'left') ? paren(render(x)) : render(x))).join(' + ');
        case 'mean':
            return `\\frac{${args.map(render).join(' + ')}}{${args.length}}`;
        case 'prod':   // prod(a + b, c) is (a + b) · c
            return args.map((x, i) => (needsBrackets(TIMES, x, i ? 'right' : 'left') || (i < args.length - 1 && endsOpen(x)) ? paren(render(x)) : render(x))).join(' \\cdot ');
        case 'der': {
            // dy/dx, d²y/dx²; d/dx [x^2 + 1] gets brackets, d/dx sin x doesn't; at a point, a bar: \left. … \right|_{x=2}
            const { n, body, by, at, variable } = derivativeOrder(node);
            const power = n > 1 ? `^{${n}}` : '';
            const inner = bracketOp(body) && precedenceOf(bracketOp(body)) < 100 ? `\\left[${render(body)}\\right]` : `{${render(body)}}`;
            const d = variable
                ? `\\frac{\\mathrm{d}${power}${render(body)}}{\\mathrm{d}${render(by)}${power}}`
                : `\\frac{\\mathrm{d}${power}}{\\mathrm{d}${render(by)}${power}}${inner}`;
            return at ? `\\left.${d}\\right|_{${render(by)}=${render(at)}}` : d;
        }
        case 'setbuilder':   // {x | x > 2}
            return `\\left\\{ ${render(a)} \\mid ${render(b)} \\right\\}`;
        case 'evaluated':   // [F]_a^b
            return `\\left[${render(a)}\\right]_{${render(args[2])}}^{${render(args[3])}}`;
        case 'int':
            return integral(args, render);
        case 'lim':
            return limit(args, render);
        case '\\sumidx':
            return bigOperator('\\sum', args, render);
        case '\\prodidx':
            return bigOperator('\\prod', args, render);
    }
    throw new Error(`No LaTeX for '${op}'`);
}

/** int(f), int(f, x), int(f, a), int(f, x, a), int(f, a, b), int(f, x, a, b). */
function integral(args, render) {
    const [f, second, third, fourth] = args;
    const body = `{${render(f)}}`;
    const d = (v) => `\\mathrm{d}${v}`;
    const guess = () => render({ type: 'symbol', value: firstVariable(f) || 'x' });   // a Greek letter as its command: \mathrm{d}\alpha
    switch (args.length) {
        case 1: return `\\int${body}${d(guess())}`;
        case 2: return isVariable(second)
            ? `\\int${body}${d(render(second))}`
            : `\\int_{${render(second)}}${body}${d(guess())}`;
        case 3: return isVariable(second)
            ? `\\int_{${render(third)}}${body}${d(render(second))}`
            : `\\int_{${render(second)}}^{${render(third)}}${body}${d(guess())}`;
        default: return `\\int_{${render(third)}}^{${render(fourth)}}${body}${d(render(second))}`;
    }
}

/** lim(f), lim(f, x→a), lim(f, a), lim(f, x, a), lim(f, x, a, side). */
function limit(args, render) {
    const [f, second, third, fourth] = args;
    const body = `{${bodyNeedsBrackets(f) ? paren(render(f)) : render(f)}}`;
    switch (args.length) {
        case 1: return `\\lim${body}`;
        case 2: {
            const v = firstVariable(f);
            const approaches = second.type === 'number' || (second.type === 'symbol' && second.value.includes('∞'));
            return v && approaches ? `\\lim_{${v}\\to ${render(second)}}${body}` : `\\lim_{${render(second)}}${body}`;
        }
        case 3: return `\\lim_{${render(second)}\\to ${render(third)}}${body}`;
        default: {
            const side = firstLeaf(fourth).toLowerCase().startsWith('r') ? '^+' : '^-';
            return `\\lim_{${render(second)}\\to ${render(third)}${side}}${body}`;
        }
    }
}

/** \sumidx(f, i=1, n) → \sum_{i = 1}^{n}{f}, and \prod likewise. */
function bigOperator(symbol, args, render) {
    const [f, from, to] = args;
    const body = `{${bodyNeedsBrackets(f) ? paren(render(f)) : render(f)}}`;
    if (args.length === 1) return `${symbol} ${body}`;
    if (args.length === 2) return `${symbol}_{${render(from)}}${body}`;
    return `${symbol}_{${render(from)}}^{${render(to)}}${body}`;
}

// Lookup tables are keyed by what people type: with no prototype, `constructor` or `toString`
// finds nothing rather than Object's own (tested in test/unit/security.test.js).
for (const table of [SIGNS, BLACKBOARD, COMPARISONS, NAMED, GROUPS, GREEK_NAMES, MATH_SPECIAL, TEXT_SPECIAL]) Object.setPrototypeOf(table, null);
