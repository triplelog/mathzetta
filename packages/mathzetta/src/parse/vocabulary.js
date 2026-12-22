/**
 * The words and symbols the tokenizer recognizes as operators, with the
 * precedence (binding power) the parser gives them.
 *
 * This is deliberately separate from the operator table in ../operators.js.
 * That table describes the *output* (standard postfix); this one describes
 * the *input* the parser accepts, which includes spellings that get rewritten
 * later (`frac`, `pow`, `sqrtpow`, `\binom`, `==`, ...) and the comma that
 * builds argument lists.
 */

import { NOTATION } from '../operators.js';

const FUNCTION = 100;

/**
 * How a product was written, kept beside the postfix (which has only `*`): the cleaner writes
 * \cdot · ⋅ as DOT_TIMES and \times × as CROSS_TIMES, the parser treats both exactly like `*`,
 * and buildTree() makes them `*` nodes with `written: 'dot'` or `'cross'` (parseSteps' `written`).
 * Private-use characters, so nothing typed is mistaken for them.
 */
export const DOT_TIMES = '\uE0B7';
export const CROSS_TIMES = '\uE0D7';
/**
 * A name written against a bracket, P(c_i), E[X], w_i(g): a product like any other (the parser can't know P is a
 * function), but the brackets are part of how it was written. The parser marks the product when its right side is
 * exactly a bracket; buildTree() keeps the mark (`written: '()'` or `'[]'`) only where the left side is a name.
 */
export const PAREN_TIMES = '\uE028';
export const SQUARE_TIMES = '\uE05B';
export const WRITTEN_TIMES = { [DOT_TIMES]: 'dot', [CROSS_TIMES]: 'cross', [PAREN_TIMES]: '()', [SQUARE_TIMES]: '[]' };
/** …and a power on such a bracket, E[X]^2, P(A)^2: the power (of what the bracket holds) remembers the bracket too. */
export const PAREN_POWER = '\uE029';
export const SQUARE_POWER = '\uE05D';
export const WRITTEN_POWERS = { [PAREN_POWER]: '()', [SQUARE_POWER]: '[]' };

/** \{ in LaTeX where the braces hold one thing: a set all the same, \{c_i\} (the cleaner writes it before the {). */
export const SET_OPEN = '\uE07B';

/** ‖, a norm's bar (\|, \lVert, \Vert): opens and closes like the | of an absolute value. */
export const NORM_BAR = '‖';

/** Nothing, where a relation has no left or right side: ≤ 4, ≈ 3.14, x = . (common.js exports it to the renderers.) */
export const BLANK = '\\blank';

/** \left. in the cleaned text: where an evaluation bar \left. … \right|_{x = a} opens (clean/index.js reads it). */
export const BAR_OPEN = '\uE0A6';

/**
 * exp( as the cleaner first writes it, e^( with this mark before it. Where a power or a ! follows the call, exp(x)^2,
 * the mark becomes the function (clean/index.js, wholeExp): e^(x)^2 would be e^(x²). Elsewhere it goes.
 */
export const EXP_CALL = '\uE065';

/** % where it is a program's remainder before a bracket, a sign or a call: a % (b), a % -b. Binds like * and /, as a%b does. */
export const REMAINDER = '\uE025';

/** // between operands: floor division, a//b = ⌊a/b⌋. Binds like * and /. (Marked while spaces still count: 1 / / 2 is a mistake.) */
export const FLOOR_DIVIDE = '\uE02F';

/** The word of after a percentage or a fraction, 20% of 50: a product that binds tighter than * and /, so 100 / 20% of 50 is 100/10. */
export const OF_TIMES = '\uE06F';

/** The word not (NOT): looser than a comparison and tighter than and/or, as in SQL and Python. ! and ¬ bind tightly. */
export const NOT_WORD = '\uE0AC';

export const PARSE_PRECEDENCE = {
    // functions
    'ln': FUNCTION, 'log': FUNCTION, 'loglog': FUNCTION, 'logloglog': FUNCTION,
    'sqrt': FUNCTION, 'sqrtpow': FUNCTION, 'pow': FUNCTION, 'expm1': FUNCTION, [EXP_CALL]: FUNCTION,
    'der': FUNCTION, 'lim': FUNCTION, 'int': FUNCTION,
    'round': FUNCTION, 'fixed': FUNCTION, 'floor': FUNCTION, 'ceil': FUNCTION, 'abs': FUNCTION, 'random': FUNCTION,
    'sum': FUNCTION, 'prod': FUNCTION, '\\sumidx': FUNCTION, '\\prodidx': FUNCTION,
    'perm': FUNCTION, 'comb': FUNCTION, '\\perm': FUNCTION, '\\comb': FUNCTION, '\\binom': FUNCTION,
    'max': FUNCTION, 'min': FUNCTION, 'gcd': FUNCTION, 'mean': FUNCTION,
    'pmatrix': FUNCTION, 'bmatrix': FUNCTION, 'vmatrix': FUNCTION, 'det': FUNCTION,
    'sin': FUNCTION, 'cos': FUNCTION, 'tan': FUNCTION, 'csc': FUNCTION, 'sec': FUNCTION, 'cot': FUNCTION,
    'sinh': FUNCTION, 'cosh': FUNCTION, 'tanh': FUNCTION,
    'evaluated': FUNCTION, 'setbuilder': FUNCTION, 'norm': FUNCTION,
    'arcsin': FUNCTION, 'arccos': FUNCTION, 'arctan': FUNCTION, 'arcsec': FUNCTION, 'arccsc': FUNCTION, 'arccot': FUNCTION,
    'arcsinh': FUNCTION, 'arccosh': FUNCTION, 'arctanh': FUNCTION, 'atan2': FUNCTION,
    '_': FUNCTION,

    // operators, tightest first
    '!': 90,
    '\\not': 85,
    '^': 80,
    '*': 70, '/': 70, 'frac': 70, [REMAINDER]: 70, [FLOOR_DIVIDE]: 70, [OF_TIMES]: 72,
    [DOT_TIMES]: 70, [CROSS_TIMES]: 70,   // · and ×, read as * but remembered (WRITTEN_TIMES)
    ...Object.fromEntries(Object.entries(NOTATION).map(([symbol, [prec]]) => [symbol, prec])),   // ⊆ ∖ ∼ ↦ ‥ …
    [NORM_BAR]: 30,   // as an operator (one bar between two operands, D(P ‖ Q)) it is ∥; see parser.js
    'mod': 45,      // see parser.js: takes all of its left side, one factor on the right
    '+': 50, '-': 50, '±': 50,
    '→': 38,
    '<': 34, '>': 34, '≤': 34, '≥': 34,
    '∈': 32, '∉': 32, '∪': 33, '∩': 33,
    '=': 30, '==': 30, '===': 30, '≠': 30, '≠=': 30, '!==': 30, '≈': 30, '≡': 30,
    'pmod': 2,      // a ≡ b (mod n): applies to the whole statement
    [NOT_WORD]: 25,
    '&': 20,
    '\\xor': 19,
    '|': 18, '∨': 18,   // ∨ is "or" written so it can't be mistaken for an absolute value bar
    '\\nor': 17, '\\nand': 17,
    '\\implies': 15, '\\iff': 14,
    '?:': 10,
    '?': 9,
    ',': 5,
};

/** Single letters that name functions when written f(x): f, g, h, u, v. */
export const FUNCTION_LETTERS = new Set(['f', 'g', 'h', 'u', 'v', 'F', 'G', 'H']);
/** Names of probability and expectation, P(A | B), E[X | Y]: a bar in their brackets is "given" (given.js). */
export const PROBABILITY_NAMES = new Set(['P', 'p', 'Pr', 'E', 'Var', 'Cov', 'H']);

/** Is `text` a word the tokenizer should cut out as an operator? */
export const isOperatorWord = (text) =>
    Object.prototype.hasOwnProperty.call(PARSE_PRECEDENCE, text);

/** Operators that group right-to-left: 2^3^4 = 2^(3^4), and p ⇒ q ⇒ r = p ⇒ (q ⇒ r), as logic writes it and every output's brackets say. */
export const RIGHT_ASSOCIATIVE = new Set(['^', '?:', '?', 'log', '\\implies']);

export const OPENERS = ['(', '{', '['];
export const CLOSERS = [')', '}', ']'];

/**
 * A number as written: 3, 0.5, .5, 1., and a repeating decimal 1.333.. (the block ends the digits) — no exponent.
 * With `allowSign`, a leading minus too (-3, -.5). Not '.', '-.' or '1.2.3'.
 */
export function isNumber(text, allowSign = false) {
    return typeof text === 'string' && (allowSign ? SIGNED_NUMBER : NUMBER).test(text);
}
const NUMBER = /^(?:\d+\.?\d*|\.\d+|\d*\.\d+\.\.)$/;
const SIGNED_NUMBER = /^-?(?:\d+\.?\d*|\.\d+|\d*\.\d+\.\.)$/;

// Lookup tables are keyed by what people type: with no prototype, `constructor` or `toString`
// finds nothing rather than Object's own (tested in test/unit/security.test.js).
for (const table of [PARSE_PRECEDENCE, WRITTEN_TIMES, WRITTEN_POWERS]) Object.setPrototypeOf(table, null);
