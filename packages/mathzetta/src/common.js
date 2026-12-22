/**
 * Helpers shared by the renderers.
 */

import { needsParens, operator, NOTATION } from './operators.js';
import { isNumber, FUNCTION_LETTERS, PROBABILITY_NAMES } from './parse/vocabulary.js';

export const GREEK = {
    alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ',
    iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', omicron: 'ο', pi: 'π',
    rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
    Alpha: 'Α', Beta: 'Β', Gamma: 'Γ', Delta: 'Δ', Epsilon: 'Ε', Zeta: 'Ζ', Eta: 'Η', Theta: 'Θ',
    Iota: 'Ι', Kappa: 'Κ', Lambda: 'Λ', Mu: 'Μ', Nu: 'Ν', Xi: 'Ξ', Omicron: 'Ο', Pi: 'Π',
    Rho: 'Ρ', Sigma: 'Σ', Tau: 'Τ', Upsilon: 'Υ', Phi: 'Φ', Chi: 'Χ', Psi: 'Ψ', Omega: 'Ω',
};

const isGreekLetter = (text) => Boolean(GREEK[text]) || /^[ʹ-Ͽ]$/.test(text);

/** The leftmost leaf of a subtree — the first token of its postfix. */
export function firstLeaf(node) {
    while (node.type === 'op' && node.args.length) node = node.args[0];
    return node.type === 'op' ? '' : node.value;
}

/**
 * F x a b evaluated, [F]_a^b, as the difference it stands for: F with x = b minus F with x = a (copies of F;
 * a binding inside F of the same name, ∫ … dx, keeps its own x). Code outputs write this; null for other nodes.
 */
export function evaluationDifference(node) {
    if (node.type !== 'op' || node.op !== 'evaluated') return null;
    const [body, variable, lo, hi] = node.args;
    return { type: 'op', op: '-', args: [substitute(body, variable.value, hi), substitute(body, variable.value, lo)] };
}

/**
 * A copy of `tree` with `value` for the name (where nothing inside binds it again: ∫ … dx keeps its own x).
 * A binding's bounds are outside its scope and do get the value: [∑_{x=1}^{x} x]_0^2 puts 2 and 0 in the upper
 * bound, not in the body; the same for ∫_a^b's a and b, lim's point, d/dx at x = a, [ ]_a^b and {x ∈ S | P}'s S.
 */
export function substitute(tree, name, value) {
    const put = (n) => {
        if (n.type === 'symbol') return n.value === name ? value : n;
        if (n.type !== 'op') return n;
        if (BINDERS.has(n.op) && bindsName(n, name)) return { ...n, id: undefined, args: n.args.map((a, i) => boundsOnly(n.op, a, i, put)) };
        return { ...n, id: undefined, args: n.args.map(put) };
    };
    return put(tree);
}

const BINDERS = new Set(['der', 'int', 'lim', '\\sumidx', '\\prodidx', 'evaluated', 'setbuilder']);

/** Operand `i` of a binder of the name: the body and the bound name stay; what lies outside the scope gets `put`. */
function boundsOnly(op, arg, i, put) {
    if (op === 'setbuilder') {   // {x | P}: nothing outside; {x ∈ S | P}: S is
        return i === 0 && arg.type === 'op' && arg.op === '∈' ? { ...arg, id: undefined, args: [arg.args[0], put(arg.args[1])] } : arg;
    }
    if (i === 0) return arg;                                  // the body
    if (i === 1) {                                            // x, or x = a / x → a: the point is outside
        return arg.type === 'op' && (arg.op === '=' || arg.op === '→') ? { ...arg, id: undefined, args: [arg.args[0], ...arg.args.slice(1).map(put)] } : arg;
    }
    return put(arg);                                          // bounds, lim's side (a constant)
}

/**
 * y ∈ {x | P}, set-builder notation, as the test it stands for: P with y for x (and y ∈ S too, for {x ∈ S | P}).
 * null for anything else. What code outputs and evaluate() work out; a set by a condition alone has nothing to list.
 */
export function setCondition(node) {
    if (node.type !== 'op' || (node.op !== '∈' && node.op !== '∉')) return null;
    const [y, set] = node.args;
    if (set.type !== 'op' || set.op !== 'setbuilder') return null;
    let [element, condition] = set.args;
    let domain = null;
    if (element.type === 'op' && element.op === '∈' && element.args[0].type === 'symbol') [element, domain] = element.args;
    if (element.type !== 'symbol') return null;
    const put = substitute(condition, element.value, y);
    const test = domain ? { type: 'op', op: '&', args: [{ type: 'op', op: '∈', args: [y, domain] }, put] } : put;
    return node.op === '∉' ? { type: 'op', op: '\\not', args: [test] } : test;
}

/** Does a calculus node bind `name` (∫ … dx, ∑_{x=…}, lim_{x→…}, d/dx, [ ]_x)? */
function bindsName(n, name) {
    if (n.op === 'setbuilder') {   // {x | P} and {x ∈ S | P} bind x
        const element = n.args[0];
        return (element.type === 'symbol' ? element.value : element.args?.[0]?.value) === name;
    }
    const second = n.args[1];
    if (second?.type === 'symbol') return second.value === name;
    return second?.type === 'op' && ['=', '→'].includes(second.op) && second.args[0]?.type === 'symbol' && second.args[0].value === name;
}

/**
 * arcsec, arccsc and arccot in the functions every language has: arccos(1/u), arcsin(1/u) and π/2 − arctan(u)
 * (arccot's values run from 0 to π, as in calculus books; SymPy's acot and a spreadsheet's ACOT differ for u < 0).
 * null for any other node. Code outputs write the result in brackets, so it binds as the call did.
 */
export function inverseReciprocal(node) {
    if (node.type !== 'op' || !['arcsec', 'arccsc', 'arccot'].includes(node.op)) return null;
    const [u] = node.args;
    const reciprocal = { type: 'op', op: '/', args: [{ type: 'number', value: '1' }, u] };
    if (node.op === 'arcsec') return { type: 'op', op: 'arccos', args: [reciprocal] };
    if (node.op === 'arccsc') return { type: 'op', op: 'arcsin', args: [reciprocal] };
    return { type: 'op', op: '-', args: [{ type: 'op', op: '/', args: [{ type: 'symbol', value: 'pi' }, { type: 'number', value: '2' }] }, { type: 'op', op: 'arctan', args: [u] }] };
}

/**
 * A repeating decimal, '1.333..' or '0.1212..' (MathZetta's own spelling: the repeating block ends the digits, twice
 * if it is longer than one), written out as far as a double holds: '1.3333333333333333'. Code has no such literal, and
 * cutting it at the dots (1.333) would change the value. The block is found as calculate() finds it.
 */
export function repeatingDecimal(text) {
    const parts = repeatingParts(text);
    if (!parts) return text.replace(/\.+$/, '');
    const { sign, whole, prefix, block } = parts;
    const digits = (prefix + block.repeat(Math.ceil(20 / block.length) + 1)).slice(0, Math.max(prefix.length + block.length, 17));
    return `${sign}${whole}.${digits}`;
}

/** '0.1666..' → { sign: '', whole: '0', prefix: '1', block: '6' }: what repeats, written once; null without decimals. */
export function repeatingParts(text) {
    const m = /^(-?)(\d*)\.(\d+)\.\.$/.exec(text);
    if (!m) return null;
    const [, sign, whole, frac] = m;
    let L = 1;
    for (let k = 1; 2 * k <= frac.length; k++) if (frac.slice(-k) === frac.slice(-2 * k, -k)) { L = k; break; }
    const block = frac.slice(-L);
    let prefix = frac;
    while (prefix.endsWith(block)) prefix = prefix.slice(0, -L);
    return { sign, whole: whole || '0', prefix, block };
}

/**
 * A percentage leaf ("20%", "12.5%") as the decimal it stands for ("0.2", "0.125"), the point moved two
 * places so no double rounding creeps in; null for anything else. Code has no % literal (JavaScript reads
 * 50% as a syntax error, SQL as a name), so the code outputs and evaluate() write and read this.
 */
export function percentDecimal(value) {
    const m = typeof value === 'string' && /^(-?)(\d*)(?:\.(\d*))?%$/.exec(value);
    if (!m || !(m[2] || m[3])) return null;
    const digits = (m[2] || '0').padStart(3, '0') + (m[3] ?? '');
    const point = digits.length - (m[3] ?? '').length - 2;
    const text = `${digits.slice(0, point).replace(/^0+(?=\d)/, '')}.${digits.slice(point)}`.replace(/\.?0+$/, '');
    return m[1] + (text === '' ? '0' : text);
}

/**
 * ∑_0^3 i^2 names no index: the same sum with its index written, i = 0 (the body's first variable), as
 * the outputs that write a sum as a call do, so it reads back. Anything else comes back unchanged.
 */
export function withIndex(node, firstVariable) {
    if (!['\\sumidx', '\\prodidx'].includes(node.op) || node.args.length !== 3) return node;
    const [body, from, to] = node.args;
    if (from.type === 'op' && from.op === '=') return node;
    const index = firstVariable(body);
    return index ? { ...node, args: [body, { type: 'op', op: '=', args: [{ type: 'symbol', value: index }, from] }, to] } : node;
}

/** `-1 * x`, which every format writes as plain `-x`. */
export function isMinusOneTimes(node) {
    if (node.op !== '*') return false;
    const [left, right] = node.args;
    return left.type === 'number' && left.value === '-1' && firstLeaf(right) !== '-1';
}

/**
 * The operator that decides whether a node needs brackets inside another.
 * `sum(a, b)` behaves like `+`, `prod(a, b)` like `*`, `-1 * x` (written `-x`)
 * like a negation, and a group like {1, 2} never needs them. Leaves have none.
 */
export function bracketOp(node) {
    if (node.type !== 'op') return null;
    if (operator(node.op)?.group) return null;   // (a, b), {1, 2}: already bracketed
    if (node.op === 'sum') return '+';
    if (node.op === 'prod') return '*';
    if (isMinusOneTimes(node)) return 'neg';   // drawn -x, so it brackets like -x: (-x)^2, (-x)!
    return node.op;
}

/** Relations a drawn piecewise function can stand beside without brackets: its brace already groups it. */
const RELATIONS = new Set(['=', '===', '≠', '≠=', '<', '>', '≤', '≥', '≈', '≡', '→']);

/**
 * Does `child` need brackets as the `side` operand of `parent`? For the drawn formats (LaTeX, MathML, Inline Math):
 * f(x) = {cases} needs none — the brace groups the cases — though 2·({cases}) and ({cases}) + 1 keep theirs, or what
 * follows could read as part of the last case. Code outputs do not ask this (there `y === (c ? a : b)` needs them).
 */
export const needsBrackets = (parent, child, side) =>
    child.type === 'op' && child.op === '?:' && RELATIONS.has(parent.op) ? false : needsParens(parent.op, bracketOp(child), side);

/**
 * Does a prefix or postfix operator (neg, !, \not) need brackets around its
 * operand? Anything with an operator weaker than a function call does.
 */
export function unaryNeedsBrackets(parentOp, child) {
    const op = bracketOp(child);
    const childPrec = op && operator(op)?.prec;
    if (!childPrec) return parentOp !== '\\not' && startsWithSign(child);   // a leaf: -(-5), (-5)!
    if (parentOp === '!') return childPrec <= operator('!').prec;   // (5!)! not 5!!
    if (parentOp === '\\not') return childPrec < operator('\\not').prec;
    // A minus sign in front of a product, quotient or power changes nothing:
    // -x^2, -2x, -\frac{1}{x}. Sums and another sign need brackets: -(a + b), -(-x).
    return childPrec < 70 || startsWithSign(child) || op === '\\not';
}

/**
 * After a minus in a language read left to right: -(a * b), in brackets. Beside a / they matter: 6 / -(2 * 3) is -1, and
 * 6 / -2 * 3 is -9. (Drawn math needs none: its fractions hold what they divide.)
 */
export const negatesProduct = (child) => ['*', '/'].includes(bracketOp(child));

/**
 * Should `a * b` be written without a sign, as math is typeset: 2x, xy,
 * 3\sin x, x^2y, \frac{1}{2}x, (x+1)(x-2), 2\sec^2 x? Yes, unless the dot is
 * needed to keep things apart: a digit or sign starting the right side
 * (x · 2, 2 · 3^x, 2 · -3), a multi-letter name (speed · time), a fraction
 * after a number (2 · \frac{1}{3}, which would read as 2⅓), or two fractions.
 */
export function isImplicitProduct(left, right, bracketed = {}) {
    const l = bracketed.left ? 'bracket' : lastDrawn(left);
    const r = bracketed.right ? 'bracket' : firstDrawn(right);
    if (r === 'digit' || r === 'sign' || l === 'word' || r === 'word' || l === 'other') return false;
    if (r === 'frac') return l !== 'digit' && l !== 'frac';
    return true;
}

/** One-letter variables, Greek letters, Δx, a differential dx, f′, π, e: names that can sit side by side (f′(x) dx). */
function isShortName(value) {
    return value.length === 1 || Boolean(GREEK[value]) || /^Δ.$/.test(value) || /^d[A-Za-z\u03B1-\u03C9]$/.test(value) || /^.′+$/.test(value);
}

/** Drawn as a bracket at its edges when it is a factor: x + 1 inside a product. */
function isBracketed(node) {
    return node.type === 'op' && !operator(node.op)?.group && (operator(node.op)?.prec ?? 100) < 70 && !['sum', 'prod'].includes(node.op);
}

/** What the left edge of a node looks like when drawn. */
function firstDrawn(node) {
    if (node.type === 'number') return node.value.startsWith('-') ? 'sign' : 'digit';
    if (node.type !== 'op') return node.type === 'symbol' && isShortName(node.value) ? 'name' : 'word';
    const op = node.op;
    if (op === 'neg' || op === 'pm' || isMinusOneTimes(node)) return 'sign';
    if (op === '/') return 'frac';
    if (operator(op)?.group || isBracketed(node)) return 'bracket';
    if (isFunctionCall(node) || ['der', 'int', 'lim', 'comb'].includes(op)) return 'call';
    if (['^', '!', '_'].includes(op)) return isBracketed(node.args[0]) ? 'bracket' : firstDrawn(node.args[0]);
    if (['*', 'sum', 'prod', 'perm'].includes(op)) return firstDrawn(node.args[0]);
    return 'other';
}

/** What the right edge of a node looks like when drawn. */
function lastDrawn(node) {
    if (node.type === 'number') return 'digit';
    if (node.type !== 'op') return node.type === 'symbol' && isShortName(node.value) ? 'name' : 'word';
    const op = node.op;
    if (op === '/') return 'frac';
    if (op === '^' || op === '_') return 'script';
    if (operator(op)?.group || isBracketed(node) || isFunctionCall(node) || ['der', 'int', 'lim', 'comb', 'perm'].includes(op)) return 'bracket';
    if (['*', 'neg', 'pm', 'sum', 'prod'].includes(op)) return lastDrawn(node.args[node.args.length - 1]);
    return 'other';
}

/** Which operands of a product will be drawn in brackets (a fraction never is). */
export function bracketedSides(node) {
    const [a, b] = node.args;
    return {
        left: needsBrackets(node, a, 'left') && a.op !== '/',
        right: needsBrackets(node, b, 'right') && b.op !== '/',
    };
}

/** Drawn as a sign and a body that nothing closes: what follows is read into the body. (An integral's ends at its dx.) */
const OPEN_ENDED = new Set(['lim', '\\sumidx', '\\prodidx']);

/**
 * Does a drawn node end with the body of a ∑, ∏ or lim? As the left factor of a product it needs brackets then:
 * (∑ i) x is not ∑ i x, and neither is (2 ∑ i) x.
 */
export function endsOpen(node) {
    if (node.type !== 'op') return false;
    if (OPEN_ENDED.has(node.op)) return true;
    if (node.op === 'neg' || node.op === 'pm') return !unaryNeedsBrackets(node.op, node.args[0]) && endsOpen(node.args[0]);
    if (node.op === 'prod') return endsOpen(node.args[node.args.length - 1]);
    return node.op === '*' && !writtenBrackets(node) && !bracketedSides(node).right && endsOpen(node.args[1]);
}

/** The body of a ∑, ∏ or lim: a sum (or anything looser) in brackets, ∑ (i + 1), or its end would read as standing beside it. */
export const bodyNeedsBrackets = (body) => (operator(bracketOp(body))?.prec ?? 100) < 70;

/**
 * Does the base of a power, a ! or a subscript need brackets because of how it is drawn, though it is a function to the
 * operator table: (∑ i)², (∫ x dx)², (dy/dx)² (a fraction, as (a/b)² is), ([F]_a^b)²?
 */
export const drawnOpen = (node) => node.type === 'op' && (OPEN_ENDED.has(node.op) || ['int', 'der', 'evaluated', 'mean'].includes(node.op));

/** The base of a subscript, x_1: a name, a call or a bracket as it is, anything else (a + b, a², a/b, x₁) in brackets. */
export const subscriptNeedsBrackets = (base) => drawnOpen(base) || (base.type === 'op' && (base.op === '_' || (operator(bracketOp(base))?.prec ?? 100) < 100));

/** sin(..), sqrt(..), |..|: written with a name or bracket in front. */
function isFunctionCall(node) {
    if (node.type !== 'op') return false;
    const def = operator(node.op);
    return def?.fixity === 'prefix' && def.prec === 100;
}

/** Will this node render with a leading minus sign? */
export function startsWithSign(node) {
    if (node.type === 'number') return node.value.startsWith('-');
    if (node.type !== 'op') return false;
    if (node.op === 'neg' || isMinusOneTimes(node)) return true;
    const def = operator(node.op);
    return def?.fixity === 'infix' && !needsBrackets(node, node.args[0], 'left') && startsWithSign(node.args[0]);
}

/** Single letters and Greek letters: the things integrals and limits range over. */
export const isVariable = (node) =>
    node.type === 'symbol' && node.value.length === 1 && /[a-zA-Zʹ-Ͽ]/.test(node.value);

/** Letters with a mark or in another alphabet: \hat{p}, \vec{v}, \mathcal{L}, \mathbf{x} (custom functions of one name). */
export const LETTER_STYLES = ['mathcal', 'mathscr', 'mathfrak', 'mathbb', 'mathbf', 'boldsymbol', 'bm', 'mathsf', 'mathtt'];
const DECORATED = new Set([...LETTER_STYLES, 'hat', 'widehat', 'tilde', 'widetilde', 'bar', 'overline', 'vec', 'dot', 'ddot']);

/**
 * Is this node a name — what a bracket written against it could be an argument of? A letter or word, one with a
 * subscript (w_i, x_{i,j}), or one with a mark or in another alphabet (\hat{p}_s, \mathcal{L}). Not a number.
 */
export function isName(node) {
    if (node.type === 'symbol') return !/^[-\d.∞°⋯\\]/.test(node.value) && !node.value.endsWith('%');
    if (node.type !== 'op') return false;
    if (node.op === '_') return isName(node.args[0]);
    if (node.op === '^') return isName(node.args[0]) && node.args[0].type === 'op';   // \hat{p}_s^{\text{blue}}, not x^2
    return node.op.startsWith('\\:') && DECORATED.has(node.op.slice(2)) && node.args.length === 1;
}

/**
 * What a code output calls an operator that is only notation, when it refuses it ("No SQL for ⊆ (it is notation, with no value)"): the
 * NOTATION operators and a norm. null for everything else.
 */
export function notationOnly(node) {
    if (node.type !== 'op') return null;
    return node.op === 'norm' ? 'a norm' : NOTATION[node.op] ? `${node.op} (it is notation, with no value)` : null;
}

/** The brackets a product was written with, P(c_i) or E[X] (node.written, see parse/vocabulary.js): ['(', ')'], or null. */
export function writtenBrackets(node) {
    return node.type === 'op' && node.op === '*' && (node.written === '()' || node.written === '[]') ? [...node.written] : null;
}

/** Names a bracket is an argument of whatever it holds: the function letters, probabilities, and Greek letters that are mostly functions. */
const CALLED = new Set([...FUNCTION_LETTERS, ...PROBABILITY_NAMES, 'Γ', 'Φ', 'φ', 'Ψ', 'ψ', 'ζ']);
const ALPHABETS = new Set(['mathcal', 'mathscr', 'mathfrak', 'mathbb']);

/**
 * Is a power after a name's bracket a power of the two together? P(c_i)^2 and E[2X]^2 are (P · cᵢ)² and (E · 2X)², as
 * f(x)^2 is f(x) squared. x(y/2)^2 and a_n(-1)^n are products, x · (y/2)² and aₙ · (−1)ⁿ: a name that isn't a
 * function's, against a value (a number, a product, a power, a call). Against another name (r(θ)^2, w_i(g)^2), a
 * list or a statement (d(a, b)^2, μ(A ∩ B)^2) even a variable's bracket is its argument.
 */
export function powerOfBoth(name, inside) {
    let letter = name;
    while (letter.type === 'op') {
        if (ALPHABETS.has(letter.op.slice(2))) return true;   // \mathcal{L}(2θ)^2, \mathbb{E}[2X]^2
        letter = letter.args[0];
    }
    if (CALLED.has(letter.value) || isName(inside)) return true;
    if (inside.type !== 'op') return false;
    const op = bracketOp(inside);
    return op === null || op in NOTATION || op === '\\not' || operator(op).prec < 45;
}

/** Does a power sit on this product as it is written, with no brackets round it: P(c_i)^2, not (x(y/2))^2 or (2P(c_i))^2? */
export const raisedAsWritten = (node) => writtenBrackets(node) !== null && isName(node.args[0]) && powerOfBoth(node.args[0], node.args[1]);

/** \max and \min as names: the max of \max_{a ∈ A} Q, with what it ranges over as its subscript. */
export const OPERATOR_NAMES = { '\\max': 'max', '\\min': 'min' };
/** max, min, argmax, argmin, sup, inf as a name (with what it ranges over under it: \max_{a ∈ A}), not the function. */
export const isOperatorName = (node) => (node.type === 'op' && node.op === '_' ? isOperatorName(node.args[0])
    : node.type === 'symbol' && (node.value in OPERATOR_NAMES || /^(argmax|argmin|sup|inf)$/.test(node.value)));
Object.setPrototypeOf(OPERATOR_NAMES, null);   // looked up by what an expression holds: `constructor` finds nothing

/** The symbol that stands for a missing side of a relation: ≤ 4 is `\blank 4 ≤`. Drawn as nothing. */
export const BLANK = '\\blank';
/** What an output that needs a value says of it: "No JavaScript for a relation with one side missing (≤ 4)". */
export const BLANK_REFUSED = 'a relation with one side missing';

/** Small non-negative whole number literal, as a number, else NaN. */
export function smallWhole(node, limit) {
    if (node.type !== 'number' || !/^\d+$/.test(node.value)) return NaN;
    const n = Number(node.value);
    return n < limit ? n : NaN;
}

/** The name of a custom function: `\:myFunc` → `myFunc`. */
export const customName = (op) => op.slice(2);

// ---- text search ----
// Two tests on text, written without operators of their own. `"ab" in name` (or contains(name, "ab")) is
// membership with a text on the left and no written-out set on the right: is the text somewhere in the
// value? `startswith(name, "ab")` is a function by that name. Both ignore the case of the letters A to Z
// (only those: the same answer in JavaScript, SQLite and a column store that folds bytes) and read a
// number by its digits. The outputs that can run them (JavaScript, Python, SQL, a spreadsheet) write
// them out; the rest show them as they were written.
const WRITTEN_SETS = new Set(['{}', '()', '[]', '(]', '[)', 'setbuilder', '∪', '∩']);

/** For `x ∈ y` / `x ∉ y` that is a text search: { text, within }; else null. */
export function substringTest(node) {
    if (node.type !== 'op' || (node.op !== '∈' && node.op !== '∉') || node.args.length !== 2) return null;
    const [text, within] = node.args;
    // a text is never a list, and a table's column holds one value (the formula functions mark those: textSearch)
    if (within.type === 'string' || node.textSearch) return { text, within };
    if (text.type !== 'string') return null;
    if (within.type === 'op' ? WRITTEN_SETS.has(within.op) : within.type === 'symbol' && /^[ℝℤℕℚℂ∅]$/u.test(within.value)) return null;
    return { text, within };
}

/** Is this token the function startswith(value, text)? (Any capitals: startsWith, STARTSWITH.) */
export const isStartsWith = (op) => typeof op === 'string' && op.startsWith('\\:') && op.slice(2).toLowerCase() === 'startswith';

/** A value as the text searches read it: A to Z in small letters (only those), a missing value empty, a number its digits. */
export const foldText = (x) => (x == null ? '' : String(x)).replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));

/** startswith's two arguments, or an error that says how it is written. */
export function startsWithArgs(node) {
    if (node.args.length !== 2) throw new Error('startswith takes a value and the text it starts with: startswith(name, "Mc")');
    return node.args;
}

/**
 * d/dx applied n times: { n, body, by } for der(der(f, x), x) etc., `at` for a derivative at a point
 * (der(f, x = a): the point's value, else null), and whether the body is a plain variable, written dy/dx.
 */
export function derivativeOrder(node) {
    // der(f, x = a): the derivative at a point, drawn with a bar |ₓ₌ₐ after it
    const point = node.args[1].type === 'op' && node.args[1].op === '=' ? node.args[1] : null;
    const by = point ? point.args[0] : node.args[1];
    const at = point ? point.args[1] : null;
    // the first derivative is always this node's; more are counted while the variable is the same leaf
    // (with a compound "variable", d/d(x+1), the body must still be peeled once, or it is drawn for ever)
    let n = 1;
    let body = node.args[0];
    while (body.type === 'op' && body.op === 'der' && sameLeaf(body.args[1], by)) {
        n++;
        body = body.args[0];
    }
    return { n, body, by, at, variable: body.type === 'symbol' && isShortName(body.value) };
}

const sameLeaf = (a, b) => a.type === b.type && a.value === b.value && a.type !== 'op';

/** The value of a case nobody wrote (`if … then` with no else, cases with no otherwise row, IF(c, a)). */
export const isUnchanged = (node) => node.type === 'symbol' && node.value === 'unchanged';

/**
 * A `?:` as the branches of a piecewise function: [{ value, when }, …, { value, when: null }],
 * an else-chain (a ? b : c ? d : e) flattened into one list. The display renderers (LaTeX,
 * MathML, Inline Math) draw this as a cases block; code and text keep the ternary. A final
 * branch nobody wrote (its value `unchanged`) is left out: the drawing shows the cases written.
 */
export function piecewise(node) {
    const branches = [];
    let n = node;
    while (n.type === 'op' && n.op === '?:' && n.args.length === 3) {
        branches.push({ value: n.args[1], when: n.args[0] });
        n = n.args[2];
    }
    if (!isUnchanged(n)) branches.push({ value: n, when: null });
    return branches;
}

const TRUE_OR_FALSE = new Set(['<', '>', '≤', '≥', '=', '===', '≠', '≠=', '&', '|', '\\not', '\\xor', '\\nand', '\\nor', '\\implies', '\\iff', '∈', '∉', '≈', '≡']);
const isTrueOrFalse = (n) => (n.type === 'op' && (TRUE_OR_FALSE.has(n.op) || isStartsWith(n.op))) || (n.type === 'symbol' && (n.value === 'true' || n.value === 'false'));

/**
 * Must the condition of a ?: be written in brackets? Yes when it holds an `=` comparing something with a
 * true/false value (y = (x > 0)): unbracketed, y = x > 0 ? 1 : 2 is read as the definition y = (x > 0 ? 1 : 2)
 * (parser.js, equals()). Brackets more often than strictly needed (inside a call), which reads back the same.
 */
export function conditionNeedsBrackets(node) {
    if (node.type !== 'op') return false;
    if (node.op === '=' && isTrueOrFalse(node.args[1])) return true;
    return node.args.some(conditionNeedsBrackets);
}

const ORDERING = new Set(['<', '>', '≤', '≥', '=', '≠']);
/**
 * A chain of comparisons, 3 < x < 7, read as math: (3 < x) and (x < 7). The postfix keeps the
 * chain as written (3 x < 7 <, so displays show 3 < x < 7); languages that would read it as
 * (3 < x) < 7 — JavaScript, SQL, spreadsheets, GLSL, evaluate() — get the links joined with `&`.
 * Returns the `&` tree, or null when the node isn't a chain. (1 < 2) = (2 < 3), whose postfix is written the same way,
 * is none: an = that compares a comparison with a true/false value asks whether both hold or both fail.
 */
export function expandChain(node) {
    if (node.type !== 'op' || !ORDERING.has(node.op) || node.args.length !== 2) return null;
    const [left, right] = node.args;
    if (left.type !== 'op' || !ORDERING.has(left.op) || left.args.length !== 2) return null;
    if (comparesTruth(node.op, left, right)) return null;
    const inner = expandChain(left) ?? left;
    return { type: 'op', op: '&', args: [inner, { type: 'op', op: node.op, args: [left.args[1], right] }] };
}

/**
 * Is this = (or ≠) between a comparison and a true/false value, not a link of a chain? Yes when its right side is true or
 * false and what the comparison ends with can't be: a < b = true, (1 = 1) = (2 < 3), (t = "a") = (2 < 3). x = y = true stays a chain: y may be true.
 */
function comparesTruth(op, left, right) {
    if ((op !== '=' && op !== '≠') || !isTrueOrFalse(right)) return false;
    const middle = left.args[1];
    return (left.op !== '=' && left.op !== '≠') || middle.type === 'number' || middle.type === 'string' || (middle.type === 'op' && !isTrueOrFalse(middle));
}

/** Is this node text — a string, or + joining texts? (+ on text is joining: SQL writes ||, spreadsheets &.) */
export const isText = (node) => node.type === 'string' || (node.type === 'op' && node.op === '+' && node.args.some(isText));

// Lookup tables are keyed by what people type: with no prototype, `constructor` or `toString`
// finds nothing rather than Object's own (tested in test/unit/security.test.js).
for (const table of [GREEK]) Object.setPrototypeOf(table, null);

/**
 * Some outputs write an operand twice (x ∈ [a, b] is x ≥ a and x ≤ b), so nesting can double
 * the text at every level. Renderers pass each piece through this: past a million characters
 * the output is refused rather than built.
 */
export const MAX_OUTPUT = 1000000;
export function guardLength(text) {
    if (text.length > MAX_OUTPUT) throw new Error('The output would be too long');
    return text;
}

/** The matrix operators and the brackets each is written with. */
export const MATRICES = { pmatrix: ['(', ')'], bmatrix: ['[', ']'], vmatrix: ['|', '|'] };

/**
 * A matrix's rows, each an array of entry nodes — for a pmatrix, bmatrix or vmatrix node (an
 * argument that isn't a [] list is a row of one entry), or for a list of equally long lists
 * written as one, [[1, 2], [3, 4]] (two rows or more, or one row of two or more). Else null.
 */
/**
 * Is this node's value a list or a matrix, as written: [1, 2], [[1, 2], [3, 4]], bmatrix(…), or a product
 * with one in it. (A name may hold one too; only what is written can be told.) Code outputs write a product
 * or an equality of these as the language's matrix product and entry-by-entry comparison.
 */
export function isListValued(node) {
    if (!node || node.type !== 'op') return false;
    // a lone [x] is brackets, not a list of one
    if ((node.op === '[]' && (node.args.length > 1 || matrixRows(node))) || (Object.prototype.hasOwnProperty.call(MATRICES, node.op) && node.op !== 'vmatrix')) return true;
    return node.op === '*' && node.args.length === 2 && node.args.some(isListValued);
}

/** What kind of value a literal is: 'number', 'boolean' (true, false) or 'text'; null for anything else. */
export function literalKind(node) {
    if (node.type === 'number' || (node.type === 'op' && node.op === 'neg' && node.args[0]?.type === 'number')) return 'number';
    if (node.type === 'symbol' && (node.value === 'true' || node.value === 'false')) return 'boolean';
    if (node.type === 'string') return 'text';
    return null;
}

const KIND_WORDS = { __proto__: null, number: 'a number', boolean: 'true or false', text: 'text' };
/**
 * `1 == true`, `"1" = 1`, `0 === false`: an equality between literals of two different kinds, or null.
 * Strictly (=== and !==) the answer is known, `false` and `true`, in every language. Loosely, only
 * JavaScript's == converts one kind to the other (and calculate() never does): Python says "1" == 1 is
 * False, PostgreSQL refuses 1 = TRUE, a spreadsheet says =1=TRUE is FALSE. So a code output that isn't
 * JavaScript refuses it by name (`refusal`), and writes the known answer for a strict one.
 * @returns {{ strict: boolean, answer: boolean, refusal: string } | null}
 */
export function mixedEquality(node) {
    if (node.type !== 'op' || !['=', '===', '≠', '≠='].includes(node.op) || node.args.length !== 2) return null;
    const [k1, k2] = node.args.map(literalKind);
    if (!k1 || !k2 || k1 === k2) return null;
    const strict = node.op === '===' || node.op === '≠=';
    return {
        strict, answer: node.op === '≠=',
        refusal: `= between ${KIND_WORDS[k1]} and ${KIND_WORDS[k2]} (only JavaScript's loose == converts one to the other; === compares them strictly)`,
    };
}

export function matrixRows(node) {
    if (!node || node.type !== 'op') return null;
    if (Object.prototype.hasOwnProperty.call(MATRICES, node.op)) {
        return node.args.map((r) => (r.type === 'op' && r.op === '[]' ? r.args : [r]));
    }
    if (node.op !== '[]' || !node.args.length || !node.args.every((r) => r.type === 'op' && r.op === '[]')) return null;
    const n = node.args[0].args.length;
    if (!n || !node.args.every((r) => r.args.length === n) || (node.args.length < 2 && n < 2)) return null;
    return node.args.map((r) => r.args);
}
