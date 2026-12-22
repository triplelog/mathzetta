/**
 * Plain English for the things that are awkward to type as symbols: comparisons (`x is at least 3`),
 * ranges (`x is between 3 and 5`), properties (`n is even`, `x is a whole number`), and the words
 * MathZetta's own speech output uses (`the square root of x`, `x squared`), so what it says it can
 * read back. A cleaning phase (clean/index.js): text in, symbols out, whole words only; strings are
 * already placeholders. Ordered longest phrase first.
 *
 * Not a grammar: a subject is the word, number or bracketed group just before a phrase; an operand
 * after `of` is one word, number or bracketed group (`the square root of (x + 1)`).
 */

import { OF_TIMES } from '../vocabulary.js';

// one operand: a bracketed group, or a run of name / number characters (with powers and subscripts)
// starts only where a run of name characters starts: a regex that tried every position in a long word would be quadratic
const OPERAND = String.raw`(?:\([^()]*\)|\[[^\[\]]*\]|\{[^{}]*\}|(?<![\w.′^])[\w.′^]+)`;
const W = (s) => s.trim().split(/\s+/).join(String.raw`\s+`);   // a phrase's words, any spacing between them
/** The RegExp of a source written below, made once: building the hundred-odd took most of the time a formula with an `and` in it needs. */
const MADE = new Map();
const rx = (source) => MADE.get(source) ?? MADE.set(source, new RegExp(source, 'gi')).get(source);
const phrase = (words) => rx(String.raw`(?<![\w.])${W(words)}(?![\w.])`);

const COMPARISONS = [
    ['is greater than or equal to', '≥'], ['is more than or equal to', '≥'], ['is at least', '≥'], ['is no less than', '≥'], ['is not less than', '≥'],
    ['is less than or equal to', '≤'], ['is at most', '≤'], ['is no more than', '≤'], ['is not more than', '≤'], ['is not greater than', '≤'],
    ['is greater than', '>'], ['is more than', '>'], ['is bigger than', '>'], ['is larger than', '>'], ['is above', '>'], ['exceeds', '>'],
    ['is less than', '<'], ['is smaller than', '<'], ['is fewer than', '<'], ['is below', '<'],
    ['is not equal to', '≠'], ['does not equal', '≠'], ['doesn\'t equal', '≠'], ['is different from', '≠'],
    ['is approximately equal to', '≈'], ['is approximately', '≈'], ['is about', '≈'], ['is roughly', '≈'], ['is close to', '≈'],
    ['is equal to', '='], ['is the same as', '='], ['equals', '='],
    // the same without `is`, after `and` / `or`: x is at least 3 and at most 7
    ['greater than or equal to', '≥'], ['less than or equal to', '≤'], ['at least', '≥'], ['at most', '≤'],
    ['greater than', '>'], ['more than', '>'], ['less than', '<'], ['not equal to', '≠'], ['equal to', '='],
];
const CMP = '[<>≤≥=≠≈]';
const ORDINALS = { second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 };
Object.setPrototypeOf(ORDINALS, null);
// named functions as speech says them (sine of x, the natural log of x), longest first
const FUNCTION_WORDS = Object.entries({ sine: 'sin', cosine: 'cos', tangent: 'tan', secant: 'sec', cosecant: 'csc', cotangent: 'cot',
    'natural log': 'ln', 'natural logarithm': 'ln', 'arcsine': 'arcsin', 'arccosine': 'arccos', 'arctangent': 'arctan',
    'arcsecant': 'arcsec', 'arccosecant': 'arccsc', 'arccotangent': 'arccot',
    'hyperbolic sine': 'sinh', 'hyperbolic cosine': 'cosh', 'hyperbolic tangent': 'tanh', floor: 'floor', ceiling: 'ceil' })
    .sort((a, b) => b[0].length - a[0].length);

const PROPERTIES = [
    // after the subject: `x is positive` → x > 0
    ['is non-negative', '≥ 0'], ['is nonnegative', '≥ 0'], ['is not negative', '≥ 0'],
    ['is non-positive', '≤ 0'], ['is nonpositive', '≤ 0'], ['is not positive', '≤ 0'],
    ['is positive', '> 0'], ['is negative', '< 0'], ['is non-zero', '≠ 0'], ['is nonzero', '≠ 0'], ['is not zero', '≠ 0'], ['is zero', '= 0'],
    ['is an integer', '∈ ℤ'], ['is not an integer', '∉ ℤ'], ['is a natural number', '∈ ℕ'],
    ['is a real number', '∈ ℝ'], ['is real', '∈ ℝ'], ['is a rational number', '∈ ℚ'], ['is rational', '∈ ℚ'],
    // the sets as speech names them (render/speech.js): n is in the integers, x is not in the real numbers
    ...[['the integers', 'ℤ'], ['the natural numbers', 'ℕ'], ['the real numbers', 'ℝ'], ['the rational numbers', 'ℚ'], ['the complex numbers', 'ℂ']]
        .flatMap(([words, set]) => [[`is not in ${words}`, `∉ ${set}`], [`is in ${words}`, `∈ ${set}`]]),
];

// Every rewrite below needs one of these words (`and`/`or`: `x > 3 and < 7`). Most input has none, and
// the hundred-odd regexes are most of the time parse() takes: test once, skip them all. A new phrase
// needs one of its words here (parse.test.js checks every phrase in the tables does).
export const TRIGGER = /(?<![A-Za-z])(?:is|between|exceeds|equals?|does|doesn't|least|most|than|divides|and|or|of|to|squared|cubed|twice|percent|by|over|times|plus|minus|modulo|given)(?![A-Za-z])/i;

/** Every phrase the rewrites below read (test/unit/parse.test.js checks each has a TRIGGER word). */
export const PHRASES = [
    ...COMPARISONS.map(([w]) => w), ...PROPERTIES.map(([w]) => w), ...FUNCTION_WORDS.map(([w]) => `${w} of`),
    'is not strictly between', 'is not between', 'is strictly between', 'is between', 'between', 'is in the closed interval from',
    'is within', 'is a whole number', 'is not a whole number', 'is a multiple of', 'is divisible by', 'divides', 'is even', 'is odd', 'is not in', 'is in', 'is an element of',
    'is not', 'is', 'and <', 'or >', 'the absolute value of', 'the square root of', 'the cube root of', 'to the power of',
    'to the third', 'to the n', 'squared', 'cubed', 'half of', '% of', 'twice', 'percent', 'divided by', 'over', 'multiplied by',
    'times', 'plus', 'minus', 'modulo', 'given',
];

export function englishRewrites(text) {
    if (!TRIGGER.test(text)) return text;
    let t = text;
    // a rewrite whose first and last words are nowhere in the text is skipped (rewrites only take words away)
    const low = text.toLowerCase();
    const has = (words) => { const all = words.split(' '); return low.includes(all[0]) && low.includes(all[all.length - 1]); };
    const swap = (words, by) => { if (has(words)) t = t.replace(phrase(words), by); };
    /** `needs`: the words the RegExp can't match without. */
    const rewrite = (needs, source, by) => { if (has(needs)) t = t.replace(rx(source), by); };

    // ranges first: they contain `and`, which must not split them
    const range = (words, open, close, op = '∈') => {
        rewrite(words, String.raw`(?<![\w.])${W(words)}\s+(${OPERAND})\s+(?:and|to)\s+(${OPERAND})(?:\s+(inclusive|exclusive))?(?![\w.])`,
            (whole, a, b, mode) => {
                const [o, c] = mode?.toLowerCase() === 'exclusive' ? ['(', ')'] : mode?.toLowerCase() === 'inclusive' ? ['[', ']'] : [open, close];
                return ` ${op} ${o}${a}, ${b}${c} `;
            });
    };
    range('is not strictly between', '(', ')', '∉');
    range('is not between', '[', ']', '∉');
    range('is strictly between', '(', ')');
    range('is between', '[', ']');
    range('between', '[', ']');
    // what speech writes for intervals: x is in the closed interval from 3 to 5
    rewrite('is interval', String.raw`(?<![\w.])is\s+(not\s+)?in\s+the\s+(open|closed|half-open)\s+interval\s+from\s+(${OPERAND})\s+to\s+(${OPERAND})`,
        (whole, not, kind, a, b) => {
            const [o, c] = { open: ['(', ')'], closed: ['[', ']'], 'half-open': ['[', ')'] }[kind.toLowerCase()];
            return ` ${not ? '∉' : '∈'} ${o}${a}, ${b}${c} `;
        });

    const SUBJECT = String.raw`(${OPERAND})\s+`;
    // tolerances: x is within 0.001 of 7 → |x − 7| ≤ 0.001; x is within 1% of 7 → |x − 7| ≤ 1/100 · |7|
    rewrite('is within', SUBJECT + String.raw`is\s+(not\s+)?within\s+(${OPERAND})\s*(%|\s+percent)?\s+of\s+(${OPERAND})`,
        (w, x, not, d, pct, c) => `(abs((${x}) - (${c})) ${not ? '>' : '≤'} ${pct ? `(${d})/100 * ${/^\d+(\.\d+)?$/.test(c) ? c : `abs(${c})`}` : `(${d})`})`);

    // divisibility and parity: n is even, n is a multiple of 3, 3 divides n
    rewrite('is multiple', SUBJECT + String.raw`is\s+(?:a\s+)?multiple\s+of\s+(${OPERAND})`, '(($1) mod ($2) = 0)');
    rewrite('is divisible', SUBJECT + String.raw`is\s+(not\s+)?divisible\s+by\s+(${OPERAND})`, (w, x, not, n) => `((${x}) mod (${n}) ${not ? '≠' : '='} 0)`);
    rewrite('divides', String.raw`(${OPERAND})\s+divides\s+(${OPERAND})`, '(($2) mod ($1) = 0)');
    rewrite('is', SUBJECT + String.raw`is\s+(not\s+)?(even|odd)(?![\w.])`,
        (w, x, not, kind) => `((${x}) mod 2 ${(kind.toLowerCase() === 'even') !== Boolean(not) ? '=' : '≠'} 0)`);

    // a whole number is 0, 1, 2, … (as US schools use the words): an integer that is not negative. (ℕ is 1, 2, 3, …)
    rewrite('is whole', SUBJECT + String.raw`is\s+(not\s+)?a\s+whole\s+number(?![\w.])`,
        (w, x, not) => (not ? `((${x}) ∉ ℤ ∨ (${x}) < 0)` : `((${x}) ∈ ℤ & (${x}) ≥ 0)`));
    for (const [words, symbol] of PROPERTIES) swap(words, ` ${symbol} `);
    swap('is not in', ' ∉ ');
    swap('is in', ' ∈ ');
    swap('is an element of', ' ∈ ');
    for (const [words, symbol] of COMPARISONS) swap(words, ` ${symbol} `);
    swap('is not', ' ≠ ');
    t = t.replace(/(?<=[\w.)\]}′]\s+)is(?=\s+[\w.(\[{-])/gi, ' = ');   // x is 7

    // `x > 3 and < 7`: a comparison with no subject takes the one before
    for (let again = true; again;) {
        const before = t;
        t = t.replace(rx(String.raw`(${OPERAND})\s*(${CMP})\s*(${OPERAND})\s+(and|or)\s+(${CMP})`), '$1 $2 $3 $4 $1 $5');
        again = t !== before;
    }

    // the words speech uses for operations, so what MathZetta says it can read back
    rewrite('absolute of', String.raw`(?<![\w.])(?:the\s+)?absolute\s+value\s+of\s+(${OPERAND})`, 'abs($1)');
    rewrite('square of', String.raw`(?<![\w.])(?:the\s+)?square\s+root\s+of\s+(${OPERAND})`, 'sqrt($1)');
    rewrite('cube of', String.raw`(?<![\w.])(?:the\s+)?cube\s+root\s+of\s+(${OPERAND})`, 'root(3, $1)');
    rewrite('to power', String.raw`(${OPERAND})\s+to\s+the\s+power\s+of\s+(${OPERAND})`, '($1)^($2)');
    rewrite('to the', String.raw`(${OPERAND})\s+to\s+the\s+(${Object.keys(ORDINALS).join('|')}|(\d+|n)(?:st|nd|rd|th))(?:\s+power)?(?![\w.])`,
        (w, x, ord, n) => `(${x})^(${ORDINALS[ord.toLowerCase()] ?? n})`);
    rewrite('to the', String.raw`(${OPERAND})\s+to\s+the\s+(${OPERAND})(?![\w.])`, '($1)^($2)');   // x to the n
    for (const [words, fn] of FUNCTION_WORDS) {
        rewrite(`${words} of`, String.raw`(?<![\w.])(?:the\s+)?${W(words)}\s+of\s+(${OPERAND})`, `${fn}($1)`);
    }
    rewrite('squared', String.raw`(${OPERAND})\s+squared(?![\w.])`, '($1)^2');
    rewrite('cubed', String.raw`(${OPERAND})\s+cubed(?![\w.])`, '($1)^3');
    rewrite('half of', String.raw`(?<![\w.])half\s+of\s+(${OPERAND})`, '($1)/2');
    rewrite('twice', String.raw`(?<![\w.])twice\s+(${OPERAND})`, '2*($1)');
    rewrite('percent', String.raw`(\d+(?:\.\d+)?)\s+percent(?![\w.])`, '$1%');
    // 20% of 50, x% of y, 2/3 of 90, (a + b)% of c: a product of the two (OF_TIMES, so 100 / 20% of 50 is 100/10)
    if (has('of')) {
        const operand = String.raw`(?=[\w.(\[{\\|√§$-])`;
        t = t.replace(rx(String.raw`(?<![\w.])(\d+\.?\d*|\.\d+)\s*\\?%\s*of(?![\w.])\s*${operand}`), `$1%${OF_TIMES}`);
        t = t.replace(rx(String.raw`(\\[A-Za-z]+|(?<!\\)${OPERAND})\s*\\?%\s*of(?![\w.])\s*${operand}`), `(($1)/100)${OF_TIMES}`);
        t = t.replace(rx(String.raw`(?<![\w.^/)\]}]\s*)(\d+\s*\/\s*\d+)\s+of\s+${operand}`), `($1)${OF_TIMES}`);
        t = t.replace(rx(String.raw`(\\frac\s*\{[^{}]*\}\s*\{[^{}]*\})\s*of(?![\w.])\s*${operand}`), `$1${OF_TIMES}`);
    }
    // 0.67 to 0.71, 3 to 5: a range between two numbers (x to the n is a power, above; a to b stays three letters)
    t = t.replace(/(?<![\w.])(\d+(?:\.\d+)?%?)\s+to\s+(?=-?\.?\d)/gi, '$1‥');
    // between two operands only, so a name like `times` or `plus` alone stays a name
    const between = (words) => rx(String.raw`(?<=[\w.′)\]}]\s+)${W(words)}(?=\s+[\w.(\[{-])`);
    for (const [words, symbol] of [['divided by', '/'], ['over', '/'], ['multiplied by', '*'], ['times', '*'], ['plus', '+'], ['minus', '-'], ['modulo', 'mod'],
        ['given', '∣']]) {   // P(A given B), as speech says it: the same ∣ as \mid
        if (has(words)) t = t.replace(between(words), ` ${symbol} `);
    }
    return t;
}
