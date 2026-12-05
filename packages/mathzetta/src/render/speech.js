/**
 * Tree → spoken English, the way a teacher reads an expression aloud:
 *
 *   x^2 + 1               "x squared plus 1"
 *   (x+1)^2               "the quantity x plus 1, squared"
 *   \frac{\sin x}{x}      "sine of x, over x"
 *   \int_0^1 x^2 dx       "the integral from 0 to 1 of x squared, d x"
 *   f'(x) = 2x            "f prime of x equals 2 x"
 *
 * Commas are pauses for a text-to-speech voice, and mark where a group
 * ends: "the quantity x plus 1, squared".
 *
 * Changing how something is said
 * ------------------------------
 * Three layers, from the smallest change to the largest:
 *
 *   words   the connecting words — toSpeech(x, { words: { negative: 'minus' } })
 *           turns "negative 3" into "minus 3". See WORDS below.
 *   names   what a function is called — { names: { ln: 'log' } } says
 *           "log of x" for ln(x). See NAMES.
 *   say     a whole phrase — { say: { sqrt: (parts) => `root ${parts[0]}` } }.
 *           The function gets the operands already spoken, the node, and a
 *           `speak(node)` helper for anything else; it returns the phrase.
 *
 * toSpeechSegments() returns the phrase in pieces, each tagged with the id
 * of the node it belongs to, so a karaoke caption can light up the part of
 * the expression being spoken.
 *
 * Two versions
 * ------------
 * toSpeech() is for speech WITH the drawing in view — narration over a video,
 * captions beside the math — where the picture shows what a group holds, so a
 * pause is enough: "the square root of x plus 1" next to a drawn radical.
 *
 * toAudioSpeech() is for speech ALONE — a screen reader, an audio-only lesson —
 * where the words must carry the grouping by themselves:
 *   √(x+1)       "the square root of the quantity x plus 1"
 *   √x + 1       "the square root of x plus 1"
 *   √(x+1) + 2   "the square root of the quantity x plus 1, end root, plus 2"
 * Anything compound inside a radical, exponent, subscript, absolute value,
 * floor, ceiling, fraction, factor, function argument, limit, sum or
 * derivative opens with "the quantity" and closes with an end word ("end
 * root", "end exponent", …, in WORDS). An end word with nothing after it is
 * dropped, so a group at the end of the expression stays short. The two share
 * every rule except these.
 */

import { isMinusOneTimes, derivativeOrder, customName, GREEK, isUnchanged, matrixRows, writtenBrackets, BLANK, OPERATOR_NAMES } from '../common.js';
import { operator, isCustomFunction, precedenceOf, NOTATION } from '../operators.js';
import { firstVariable } from '../tree.js';

/** A factor that is a vector by its look: \vec{v} or \hat{u}. */
const isVector = (node) => node.type === 'op' && isCustomFunction(node.op) && ['vec', 'hat'].includes(customName(node.op));

/** The connecting words. Override any of them with the `words` option. */
export const WORDS = {
    plus: 'plus', minus: 'minus', times: 'times', over: 'over', negative: 'negative', plusOrMinus: 'plus or minus',
    quantity: 'the quantity', of: 'of', and: 'and', or: 'or', not: 'not', xor: 'exclusive or', nand: 'nand', nor: 'nor', implies: 'implies', iff: 'if and only if',
    squared: 'squared', cubed: 'cubed', toThe: 'to the', toThePowerOf: 'to the power of', power: 'power',
    sub: 'sub', factorial: 'factorial', prime: 'prime', doublePrime: 'double prime', triplePrime: 'triple prime',
    inverse: 'inverse', mod: 'mod', percent: 'percent', degrees: 'degrees',
    dot: 'dot', cross: 'cross', vector: 'vector', hat: 'hat',   // u · v, u × v between vectors; vector u, u hat
    at: 'at',   // a derivative at a point: …, at x equals 2
    equals: 'equals', notEqual: 'is not equal to', lessThan: 'is less than', greaterThan: 'is greater than',
    lessOrEqual: 'is less than or equal to', greaterOrEqual: 'is greater than or equal to',
    approx: 'is approximately', congruent: 'is congruent to', approaches: 'approaches', tendsTo: 'approaches',
    isIn: 'is in', isNotIn: 'is not in', union: 'union', intersect: 'intersect',
    squareRoot: 'the square root of', cubeRoot: 'the cube root of', nthRoot: (n) => `the ${n} root of`,
    absoluteValue: 'the absolute value of', floor: 'the floor of', ceiling: 'the ceiling of',
    logBase: 'log base', naturalLog: 'the natural log of', choose: 'choose', permute: 'permute',
    derivative: 'the derivative', secondDerivative: 'the second derivative',
    nthDerivative: (n) => `the ${n} derivative`, withRespectTo: 'with respect to', d: 'd',
    integralOf: 'the integral of', integralFrom: 'the integral from', to: 'to', evaluatedFrom: 'evaluated from', setOf: 'the set of', suchThat: 'such that',
    limitAs: 'the limit as', fromTheRight: 'from the right', fromTheLeft: 'from the left',
    sumFrom: 'the sum from', sumOver: 'the sum over', sumOf: 'the sum of',
    productFrom: 'the product from', productOver: 'the product over', productOf: 'the product of',
    matrix: (rows, columns) => `the ${rows} by ${columns} matrix`, row: (n) => `row ${n}`, determinantOf: 'the determinant of',
    theSet: 'the set', theList: 'the list', openInterval: 'the open interval from', closedInterval: 'the closed interval from',
    halfOpenInterval: 'the half-open interval from', comma: ',', if: 'if', then: 'then', otherwise: 'otherwise',
    infinity: 'infinity', pi: 'pi', e: 'e', delta: 'delta', randomNumber: 'a random number',
    rounded: 'rounded to', decimalPlaces: 'decimal places', nearestWholeNumber: 'the nearest whole number',
    writtenTo: 'written to', asWholeNumber: 'written as a whole number',
    reals: 'the real numbers', integers: 'the integers', naturals: 'the natural numbers', rationals: 'the rational numbers',
    complexes: 'the complex numbers', repeating: 'repeating', andSoOn: 'dot dot dot', emptySet: 'the empty set', eToThe: 'e to the',
    // where a group ends, said by toAudioSpeech() only (and dropped at the end of the expression)
    endQuantity: 'end quantity', endFraction: 'end fraction', endRoot: 'end root', endExponent: 'end exponent',
    endSub: 'end sub', endAbsoluteValue: 'end absolute value', endFloor: 'end floor', endCeiling: 'end ceiling',
    endLimit: 'end limit', endSum: 'end sum', endMatrix: 'end matrix', endProduct: 'end product', endDerivative: 'end derivative',
    norm: 'the norm of', endNorm: 'end norm', theVector: 'the vector',
    // notation (operators.js NOTATION), keyed by its symbol
    '‥': 'to', '∖': 'set minus', '⊆': 'is a subset of or equal to', '⊂': 'is a subset of', '⊇': 'is a superset of or equal to',
    '⊃': 'is a superset of', '⊊': 'is a proper subset of', '⊈': 'is not a subset of or equal to', '⊄': 'is not a subset of',
    '∋': 'contains', '∼': 'tilde', '∝': 'is proportional to', '≅': 'is congruent to', '⊥': 'is perpendicular to',
    '∥': 'is parallel to', '≪': 'is much less than', '≫': 'is much greater than', '↦': 'maps to', '←': 'gets',
    '∣': 'given', '⊗': 'tensor', '⊙': 'circled dot', '∘': 'composed with',
    // the signs that stand where a letter does, and letters in another alphabet (\mathcal{L}: "script L")
    '∂': 'partial', '∇': 'del', '∀': 'for all', '∃': 'there exists', 'ℓ': 'ell', '⊤': 'T', '⋃': 'the union', '⋂': 'the intersection', '△': 'triangle',
    divides: 'divides',   // a ∣ b outside any bracket (inside one, P(A ∣ B), it is "given")
    mathcal: 'script', mathscr: 'script', mathfrak: 'fraktur', mathbb: 'double-struck',
    // "one half", "two thirds": numerators 1–9 and denominators 2–10 (ordinals[d] names 1/d)
    half: 'half', halves: 'halves', ordinals: ['', '', 'half', 'third', 'quarter', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'],
    numerators: ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'],
    powers: ['', 'first', 'squared', 'cubed', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'],
};

/** What functions are called. Override with the `names` option. */
export const NAMES = {
    sin: 'sine', cos: 'cosine', tan: 'tangent', csc: 'cosecant', sec: 'secant', cot: 'cotangent',
    sinh: 'hyperbolic sine', cosh: 'hyperbolic cosine', tanh: 'hyperbolic tangent',
    arcsin: 'inverse sine', arccos: 'inverse cosine', arctan: 'inverse tangent',
    arcsec: 'inverse secant', arccsc: 'inverse cosecant', arccot: 'inverse cotangent',
    arcsinh: 'inverse hyperbolic sine', arccosh: 'inverse hyperbolic cosine', arctanh: 'inverse hyperbolic tangent',
    ln: 'the natural log', log: 'log', loglog: 'the log of the log', logloglog: 'the log of the log of the log',
    expm1: 'e to the power, minus 1, of', max: 'the maximum', min: 'the minimum', gcd: 'the greatest common divisor',
    mean: 'the mean', det: 'the determinant', atan2: 'the arctangent', round: 'round', fixed: 'fixed', random: 'random',
};

/** Greek letters by name: α → "alpha". */
const GREEK_NAMES = Object.fromEntries(Object.entries(GREEK).map(([name, letter]) => [letter, name]));

/**
 * @param {object} node expression tree
 * @param {object} [options] { words, names, say } — see the top of this file
 * @returns {string}
 */
export function toSpeech(node, options = {}) {
    return join(toSpeechSegments(node, options));
}

/**
 * The phrase in pieces: [{ text, id }], where id is the node the words
 * belong to (the operator's own id for "plus", "squared", "the integral
 * from"; a leaf's id for its name).
 */
export function toSpeechSegments(node, options = {}) {
    return segmentsOf(node, options, false);
}

/** The expression for a listener who cannot see it (a screen reader, audio only): groups opened and closed in words. */
export function toAudioSpeech(node, options = {}) {
    return join(toAudioSpeechSegments(node, options));
}

/** toAudioSpeech() in pieces, [{ text, id }], like toSpeechSegments(). */
export function toAudioSpeechSegments(node, options = {}) {
    return segmentsOf(node, options, true);
}

function segmentsOf(node, options, audio) {
    const speaker = new Speaker({ ...WORDS, ...options.words }, { ...NAMES, ...options.names }, options.say || {}, audio);
    return tidy(speaker.speak(node));
}

/**
 * Pauses are emitted as their own ',' pieces while speaking; attach each to
 * the piece before it, drop doubled, leading and trailing ones, and drop
 * empty pieces, so every segment is a word or phrase.
 */
function tidy(segments) {
    // an end word with nothing after it says nothing: drop the trailing ones (and their pauses)
    let end = segments.length;
    while (end > 0 && (segments[end - 1].close || !segments[end - 1].text.replace(/,/g, '').trim())) end--;
    const out = [];
    for (const { text, id } of segments.slice(0, end)) {
        const trimmed = text.trim();
        if (!trimmed) continue;
        const pause = trimmed.startsWith(',');
        const rest = pause ? trimmed.slice(1).trim() : trimmed;
        if (pause && out.length && !out[out.length - 1].text.endsWith(',')) out[out.length - 1].text += ',';
        if (rest) out.push({ text: rest, id });
    }
    if (out.length) out[out.length - 1].text = out[out.length - 1].text.replace(/,$/, '');
    return out;
}

/** Segments → one string: spaces between words, pauses tidied. */
function join(segments) {
    return segments.map((s) => s.text).join(' ')
        .replace(/\s+/g, ' ')
        .replace(/ ,/g, ',')
        .replace(/,(\s*,)+/g, ',')
        .replace(/^,\s*/, '')
        .replace(/,\s*$/, '')
        .trim();
}

const COMPARISONS = {
    '=': 'equals', '===': 'equals', '≠': 'notEqual', '≠=': 'notEqual', '<': 'lessThan', '>': 'greaterThan',
    '≤': 'lessOrEqual', '≥': 'greaterOrEqual', '≈': 'approx', '≡': 'congruent', '→': 'tendsTo',
    '∈': 'isIn', '∉': 'isNotIn', '∪': 'union', '∩': 'intersect', '±': 'plusOrMinus',
    '&': 'and', '|': 'or', '\\xor': 'xor', '\\nand': 'nand', '\\nor': 'nor', '\\implies': 'implies', '\\iff': 'iff',
    ...Object.fromEntries(Object.keys(NOTATION).map((symbol) => [symbol, symbol])),
};
/** Alphabets that change nothing a listener needs: \mathbf{x} is "x". */
const UNSPOKEN = ['mathbf', 'boldsymbol', 'bm', 'mathsf', 'mathtt'];

const SETS = { 'ℝ': 'reals', 'ℤ': 'integers', 'ℕ': 'naturals', 'ℚ': 'rationals', 'ℂ': 'complexes' };

class Speaker {
    constructor(words, names, say, audio = false) {
        this.w = words;
        this.names = names;
        this.say = say;
        this.audio = audio;
    }

    /** Speak a node as segments. */
    speak(node) {
        const custom = this.say[node.type === 'op' ? node.op : node.type];
        if (custom) {
            const parts = node.type === 'op' ? node.args.map((a) => join(this.speak(a))) : [node.value];
            return [{ text: custom(parts, node, (n) => join(this.speak(n))), id: node.id }];
        }
        if (node.type === 'number') return [this.seg(node, this.number(node.value))];
        if (node.type === 'string') return [this.seg(node, node.value.slice(1, -1))];
        if (node.type === 'symbol') return [this.seg(node, this.symbol(node.value))];
        return this.operation(node);
    }

    seg(node, text) { return { text, id: node.id }; }

    number(v) {
        const w = this.w;
        if (v.endsWith('..')) return `${v.replace(/\.+$/, '')} ${w.repeating}`;
        return v.startsWith('-') ? `${w.negative} ${v.slice(1)}` : v;
    }

    symbol(v) {
        const w = this.w;
        if (v === '∞') return w.infinity;
        if (v === '-∞') return `${w.negative} ${w.infinity}`;
        if (v === 'pi' || v === 'π') return w.pi;
        if (v === 'tau' || v === 'τ') return 'tau';
        if (v === '\\+') return w.plus;
        if (v === '\\-') return w.minus;
        if (v === '°') return w.degrees;
        if (v === '⋯') return w.andSoOn;
        if (v === BLANK) return '';
        if (OPERATOR_NAMES[v]) return OPERATOR_NAMES[v];
        if (v.length === 1 && '∂∇∀∃ℓ⊤⋃⋂△'.includes(v)) return w[v];
        if (SETS[v]) return w[SETS[v]];
        if (GREEK_NAMES[v]) return GREEK_NAMES[v].toLowerCase();
        if (/^Δ.+$/.test(v)) return `${w.delta} ${this.symbol(v.slice(1))}`;
        if (/^d[A-Za-z\u03B1-\u03C9]$/.test(v)) return `d ${this.symbol(v[1])}`;   // a differential: d x, d theta
        const primes = /′+$/.exec(v);
        if (primes) return `${this.symbol(v.slice(0, -primes[0].length))} ${this.primes(primes[0].length)}`;
        if (v.endsWith('⁻¹')) return `${this.symbol(v.slice(0, -2))} ${w.inverse}`;
        if (/^\\[A-Za-z]+$/.test(v)) return v.slice(1);   // a LaTeX command MathZetta doesn't know (\foo): its name, without the backslash
        return v;
    }

    primes(n) {
        const w = this.w;
        return [w.prime, w.doublePrime, w.triplePrime][n - 1] ?? `${n} ${w.prime}`;
    }

    // ---- grouping -------------------------------------------------------------

    /** Would this node, spoken, run into what follows? Sums, comparisons, conditions. */
    isCompound(node) {
        if (node.type !== 'op') return false;
        if (node.op === 'sum' || node.op === '?:') return true;
        const prec = precedenceOf(node.op);
        return prec !== undefined && prec <= 50 && !operator(node.op).group;
    }

    /** "the quantity x plus 1," — a compound node fenced off with words. `end` names the
     *  end word toAudioSpeech() says after it (null where the next word already closes it, like "over"). */
    quantity(node, end = 'endQuantity') {
        if (!this.isCompound(node)) return this.speak(node);
        return [this.seg(node, this.w.quantity), ...this.speak(node), ...this.closer(node, end)];
    }

    /** quantity(), and in toAudioSpeech() also when `tight`: a part the ear can't otherwise tell where it ends
     *  (a/(bc) against (a/b)·c, (2x)! against 2·x!). */
    grouped(node, end, tight) {
        if (this.isCompound(node) || (this.audio && tight)) return [this.seg(node, this.w.quantity), ...this.speak(node), ...this.closer(node, end)];
        return this.speak(node);
    }

    /** The pause after a group, and in toAudioSpeech() its end word: ", end root,". */
    closer(node, end) {
        const pause = this.seg(node, this.w.comma);
        if (!this.audio || !end) return [pause];
        return [pause, { text: this.w[end], id: node.id, close: true }, pause];
    }

    /** What a radical, |…|, limit or sum holds. Spoken plain with a pause after it
     *  for toSpeech(); in toAudioSpeech() a compound one is "the quantity …, end <word>". */
    contents(node, end) {
        if (!this.audio || !this.isCompound(node)) return [...this.speak(node), ...this.pauseAfter(node)];
        return this.quantity(node, end);
    }

    /** A function's argument: "x", "2 x", or "the quantity x plus 1,". */
    argument(node) {
        return this.quantity(node);
    }

    // ---- operators --------------------------------------------------------------

    operation(node) {
        const { op, args } = node;
        const [a, b] = args;
        const w = this.w;
        const me = (text) => this.seg(node, text);
        // max(1, 2 + 3) is not max(1, 2) + 3: alone, the ear needs the last argument's end
        const list = () => args.flatMap((x, i) => (i ? [me(w.comma), ...this.listed(x)] : this.listed(x)));

        if (op === '∣' && !this.inBrackets) return [...this.speak(a), me(w.divides), ...this.speak(b)];
        if (COMPARISONS[op]) return [...this.speak(a), me(w[COMPARISONS[op]]), ...this.speak(b)];
        if (isCustomFunction(op)) {
            // \vec{u} is "vector u" and \hat{u} "u hat" (a letter; anything longer keeps "vec of …")
            if (args.length === 1 && a.type === 'symbol' && customName(op) === 'vec') return [me(w.vector), ...this.speak(a)];
            if (args.length === 1 && a.type === 'symbol' && customName(op) === 'hat') return [...this.speak(a), me(w.hat)];
            // \mathcal{L} is "script L", \mathbb{E} "double-struck E"; \mathbf{x} is "x"
            if (args.length === 1 && UNSPOKEN.includes(customName(op))) return this.speak(a);
            if (args.length === 1 && a.type !== 'op' && ['mathcal', 'mathscr', 'mathfrak', 'mathbb'].includes(customName(op))) return [me(w[customName(op)]), ...this.speak(a)];
            const name = this.symbol(customName(op));
            this.inBrackets = (this.inBrackets ?? 0) + 1;
            const spoken = args.length ? [me(`${name} ${w.of}`), ...this.arguments(args)] : [me(name)];
            this.inBrackets--;
            return spoken;
        }
        if (this.names[op] && !['log', 'round', 'fixed', 'atan2', 'random', 'expm1'].includes(op)) {
            return [me(`${this.names[op]} ${w.of}`), ...this.arguments(args)];
        }

        switch (op) {
            case '+':   // a + (-1·b) reads a minus b, b grouped as after any minus
                if (isMinusOneTimes(b)) return [...this.leftSide(a), me(w.minus), ...this.quantityIfSum(b.args[1])];
                return [...this.leftSide(a), me(w.plus), ...this.speak(b)];
            case '-':
                if (isMinusOneTimes(b)) return [...this.leftSide(a), me(w.plus), ...this.speak(b.args[1])];
                return [...this.leftSide(a), me(w.minus), ...this.quantityIfSum(b)];
            case '*':
                return this.product(node);
            case '/':
                return this.fraction(node);
            case '^':
                return this.power(node);
            case '_':   // x_{1^2} is not (x_1)^2
                // x_{i, j}: several subscripts, "x sub i, j"
                if (b.type === 'op' && b.op === '{}') return [...this.speak(a), me(w.sub), ...b.args.flatMap((x, i) => (i ? [me(w.comma), ...this.speak(x)] : this.speak(x)))];
                return [...this.speak(a), me(w.sub), ...(this.audio ? this.grouped(b, 'endSub', b.type === 'op') : this.speak(b))];
            case 'neg':
                return this.isCompound(a) || a.type === 'op' && a.op === 'neg'
                    ? [me(`${w.negative} ${w.quantity}`), ...this.speak(a), ...this.closer(a, 'endQuantity')]
                    : [me(w.negative), ...this.speak(a)];
            case 'pm':
                return [me(w.plusOrMinus), ...this.speak(a)];
            case '!':   // (2x)! is not 2·x!, (-3)! not -(3!)
                return [...this.grouped(a, 'endQuantity', a.type === 'op' || (a.type === 'number' && a.value.startsWith('-'))), me(w.factorial)];
            case '\\not':
                return [me(w.not), ...this.quantity(a)];
            case 'sqrt':
                return [me(w.squareRoot), ...this.contents(a, 'endRoot')];
            case 'root': {
                const n = a.type === 'number' ? Number(a.value) : NaN;
                const root = n === 3 ? w.cubeRoot : n === 2 ? w.squareRoot : w.nthRoot(n ? this.ordinal(n) : join(this.speak(a)) + 'th');
                return [me(root), ...this.contents(b, 'endRoot')];
            }
            case 'abs':
                return [me(w.absoluteValue), ...this.contents(a, 'endAbsoluteValue')];
            case 'norm':
                // ‖(3, 4)‖, ‖[3, 4]‖: a vector's entries (two of them in brackets are an interval anywhere else)
                if (a.type === 'op' && (a.op === '()' || (a.op === '[]' && !matrixRows(a))) && a.args.length >= 2) {
                    return [me(w.norm), this.seg(a, w.theVector), ...this.arguments(a.args), ...(this.audio ? this.closer(a, 'endNorm') : this.pauseAfter(a))];
                }
                return [me(w.norm), ...this.contents(a, 'endNorm')];
            case 'floor':
                return [me(w.floor), ...this.contents(a, 'endFloor')];
            case 'ceil':
                return [me(w.ceiling), ...this.contents(a, 'endCeiling')];
            case 'log':
                if (a.type === 'symbol' && a.value === 'e') return [me(`${this.names.ln} ${w.of}`), ...this.argument(b)];
                return [me(`${w.logBase}`), ...this.speak(a), me(w.of), ...this.argument(b)];
            case 'mod':
                return [...this.quantity(a), me(w.mod), ...this.quantity(b)];
            case 'pmod':
                return [...this.speak(a), me(`${w.comma} ${w.mod}`), ...this.speak(b)];
            case 'perm':
                return [...this.quantity(a), me(w.permute), ...this.quantity(b)];
            case 'comb':
                return [...this.quantity(a), me(w.choose), ...this.quantity(b)];
            case 'round': {
                const digits = b.type === 'number' ? Number(b.value) : NaN;
                const places = digits === 0 ? w.nearestWholeNumber : `${join(this.speak(b))} ${w.decimalPlaces}`;
                return [...this.speak(a), me(`${w.comma} ${w.rounded} ${places}`)];
            }
            case 'fixed': {
                const digits = b.type === 'number' ? Number(b.value) : NaN;
                return digits === 0
                    ? [...this.speak(a), me(`${w.comma} ${w.asWholeNumber}`)]
                    : [...this.speak(a), me(`${w.comma} ${w.writtenTo}`), ...this.speak(b), me(w.decimalPlaces)];
            }
            case 'atan2':
                return [me(`${this.names.atan2} ${w.of}`), ...this.speak(a), me(w.over), ...this.speak(b)];
            case 'random':
                return [me(w.randomNumber)];
            case 'expm1':
                return [me(w.eToThe), ...this.speak(a), me(`${w.comma} ${w.minus} 1`)];
            case '?:': {
                const branch = [me(w.if), ...this.speak(a), me(`${w.comma} ${w.then}`), ...this.speak(b)];
                // a case nobody wrote is not read out: "if x is greater than 0, then 1", not "…, otherwise unchanged"
                return isUnchanged(args[2]) ? branch : [...branch, me(`${w.comma} ${w.otherwise}`), ...this.speak(args[2])];
            }
            case 'sum':
                return args.flatMap((x, i) => (i ? [me(w.plus), ...this.speak(x)] : this.speak(x)));
            case 'prod':
                return args.flatMap((x, i) => (i ? [me(w.times), ...this.quantity(x)] : this.quantity(x)));
            case 'mean': case 'max': case 'min': case 'gcd':
                return [me(`${this.names[op]} ${w.of}`), ...list()];
            case '()':
                if (args.length === 2) return [me(w.openInterval), ...this.speak(a), me(w.to), ...this.speak(b)];
                return list();
            case 'pmatrix': case 'bmatrix':
                return this.matrix(node);
            case 'vmatrix':
                return [me(w.determinantOf), ...this.matrix(node)];
            case '[]':
                if (matrixRows(node)) return this.matrix(node);   // [[1, 2], [3, 4]]
                if (args.length === 2) return [me(w.closedInterval), ...this.speak(a), me(w.to), ...this.speak(b)];
                return [me(w.theList), ...list()];
            case '(]': case '[)':
                return [me(w.halfOpenInterval), ...this.speak(a), me(w.to), ...this.speak(b)];
            case '{}':
                if (!args.length) return [me(w.emptySet)];
                return [me(w.theSet), ...list()];
            case 'setbuilder':   // the set of x such that x is greater than 2
                return [me(w.setOf), ...(args[0].type === 'op' && args[0].op === '∈'   // the set of x in the real numbers such that …
                    ? [...this.speak(args[0].args[0]), me('in'), ...this.speak(args[0].args[1])] : this.speak(args[0])), me(w.suchThat), ...this.speak(args[1])];
            case 'evaluated':   // x cubed over 3, evaluated from 0 to 1
                return [...this.speak(args[0]), me(`${w.comma} ${w.evaluatedFrom}`), ...this.speak(args[2]), me(w.to), ...this.speak(args[3])];
            case 'der':
                return this.derivative(node);
            case 'int':
                return this.integral(node);
            case 'lim':
                return this.limit(node);
            case '\\sumidx':
                return this.bigOperator(node, w.sumFrom, w.sumOver, w.sumOf, 'endSum');
            case '\\prodidx':
                return this.bigOperator(node, w.productFrom, w.productOver, w.productOf, 'endProduct');
        }
        throw new Error(`No speech for '${op}'`);
    }

    /** "the 2 by 2 matrix, row 1: 1, 2, row 2: 3, 4" (and ", end matrix" for a listener). */
    matrix(node) {
        const w = this.w;
        const rows = matrixRows(node);
        const out = [this.seg(node, w.matrix(rows.length, rows[0].length))];
        rows.forEach((cells, i) => {
            const row = node.args[i];
            out.push(this.seg(node, w.comma), this.seg(row.type === 'op' && row.op === '[]' ? row : node, `${w.row(i + 1)}:`));
            cells.forEach((c, k) => out.push(...(k ? [this.seg(node, w.comma)] : []), ...this.speak(c)));
        });
        return [...out, ...this.closer(node, 'endMatrix')];
    }

    /** The arguments of a call: "x", "2 x", "the quantity x plus 1,", or "a, b, c". */
    arguments(args) {
        if (args.length === 1) return this.argument(args[0]);
        return args.flatMap((x, i) => (i ? [{ text: this.w.comma, id: x.id }, ...this.listed(x)] : this.listed(x)));
    }

    /** One of several arguments: as it is, or in toAudioSpeech() fenced if compound. */
    listed(node) {
        return this.audio ? this.quantity(node) : this.speak(node);
    }

    /** A pause after a compound argument so the next words don't join it. */
    pauseAfter(node) {
        return this.isCompound(node) ? [this.seg(node, this.w.comma)] : [];
    }

    /** The left of + or −: a condition there is fenced in toAudioSpeech() ((c ? 1 : -1) + 2 is not c ? 1 : -1 + 2). */
    leftSide(node) {
        if (!this.audio || node.type !== 'op' || node.op !== '?:') return this.speak(node);
        return [this.seg(node, this.w.quantity), ...this.speak(node), ...this.closer(node, 'endQuantity')];
    }

    quantityIfSum(node) {
        return this.quantity(node);
    }

    /** "2 x", "2 pi r", "x squared sine of x" — or "times" where juxtaposing would mislead. */
    product(node) {
        const [a, b] = node.args;
        const w = this.w;
        if (isMinusOneTimes(node)) return this.speak({ ...node, op: 'neg', args: [b] });   // -1·(a + b): negative the quantity a plus b
        if (b.type === 'symbol' && b.value === '°') return [...this.speak(a), this.seg(node, w.degrees)];
        // a name written against a bracket, P(c_i), E[X], d(g, x_i): "P of c sub i"
        if (writtenBrackets(node)) {
            const head = this.quantity(a);
            this.inBrackets = (this.inBrackets ?? 0) + 1;
            const inside = b.type === 'op' && b.op === node.written ? this.arguments(b.args) : this.argument(b);
            this.inBrackets--;
            return [...head, this.seg(node, w.of), ...inside];
        }
        // (a/b)·c is not a/(bc): alone, a fraction before another factor is fenced ("one half x" needs nothing)
        const wordFraction = (n) => n.args.every((x) => x.type === 'number' && /^\d$|^10$/.test(x.value));
        const left = this.audio && a.type === 'op' && a.op === '/' && !wordFraction(a)
            ? [this.seg(a, w.quantity), ...this.speak(a), ...this.closer(a, 'endFraction')]
            : this.quantity(a);
        // 2^x·y is not 2^{xy}: alone, the exponent needs its end before the next factor
        if (this.audio && a.type === 'op' && a.op === '^' && a.args[1].type !== 'number') left.push(...this.closer(a.args[1], 'endExponent'));
        const right = this.quantity(b);
        // u · v and u × v between vectors (typed with \cdot or \times: MathZetta's node.written) are "dot" and "cross"
        if (node.written && [a, b].some(isVector)) return [...left, this.seg(node, w[node.written]), ...right];
        // "2 x", "2 pi r", "x squared sine of x" read fine; "2 the square root of x",
        // "rate time" and "x 2" don't. A sign the writer typed (a · b, a × b) is always read.
        const needsTimes = Boolean(node.written) || this.isCompound(a) || this.isCompound(b) || this.isWord(a) || this.isWord(b)
            || this.startsWithNumber(b) || (b.type === 'op' && b.op === '/') || this.isCall(a)
            || right[0].text.startsWith('the ');
        return needsTimes ? [...left, this.seg(node, w.times), ...right] : [...left, ...right];
    }

    /** A multi-letter name that is a word (rate, speed), not a constant or Greek letter. */
    isWord(node) { return node.type === 'symbol' && /^[A-Za-z]{2,}$/.test(node.value) && !GREEK[node.value] && !['pi', 'tau'].includes(node.value); }
    isCall(node) { return node.type === 'op' && (isCustomFunction(node.op) || (operator(node.op)?.fixity === 'prefix' && precedenceOf(node.op) === 100)); }
    startsWithNumber(node) {
        let n = node;
        while (n.type === 'op' && n.args.length) n = n.args[0];
        return n.type === 'number';
    }

    /** "one half", "x over 2", "the quantity x plus 1, over x minus 1,". */
    fraction(node) {
        const [a, b] = node.args;
        const w = this.w;
        const me = (text) => this.seg(node, text);
        if (a.type === 'number' && b.type === 'number' && /^[1-9]$/.test(a.value) && /^([2-9]|10)$/.test(b.value)) {
            const n = Number(a.value);
            const d = Number(b.value);
            const unit = d === 2 ? (n === 1 ? w.half : w.halves) : w.ordinals[d] + (n === 1 ? '' : 's');
            return [me(`${w.numerators[n]} ${unit}`)];
        }
        const isOp = (n, ...ops) => n.type === 'op' && ops.includes(n.op) && !isMinusOneTimes(n);
        const top = this.grouped(a, null, isOp(a, '/'));   // "over" closes the numerator; (a/b)/c is not a/(b/c)
        const pause = this.isCall(a) ? [me(w.comma)] : [];
        // a/(b/c) is not (a/b)/c; and alone, 1/(2·√x) is not (1/2)·√x: a denominator said with "times" is fenced
        // ("1 over the quantity 2 times the square root of x"), where "1 over 2 x" needs nothing
        const bottom = this.speak(b);
        const tight = isOp(b, '/') || (this.audio && isOp(b, '*') && bottom.some((s) => s.id === b.id && s.text === w.times));
        const fenced = this.isCompound(b) || (this.audio && tight);
        return [...top, ...pause, me(w.over), ...(fenced ? [this.seg(b, w.quantity), ...bottom, ...this.closer(b, 'endFraction')] : bottom)];
    }

    /** "x squared", "e to the 2 x", "x to the n minus 1, power", "the quantity x plus 1, squared". */
    power(node) {
        const [base, exp] = node.args;
        const w = this.w;
        const me = (text) => this.seg(node, text);
        // a power of a power is fenced off for the ear: (e^-x)^2 is not e^(-x^2)
        // …and so is a name with its bracket, as a call is: E[X]^2 is "the quantity E of X, squared", E[X^2] "E of X squared"
        const fenceBase = this.isCompound(base) || this.isCall(base) || Boolean(writtenBrackets(base)) || (base.type === 'number' && base.value.startsWith('-')) || base.type === 'op' && base.op === '/'
            || (this.audio && base.type === 'op' && (base.op === '^' || base.op === 'neg' || isMinusOneTimes(base)));   // (-x)^2 is not -x^2
        const spokenBase = fenceBase ? [me(w.quantity), ...this.speak(base), ...this.closer(base, 'endQuantity')] : this.speak(base);
        // sin^2 x: "sine squared of x"
        if (this.isCall(base) && this.names[base.op] && exp.type === 'number' && /^[2-3]$/.test(exp.value) && base.args.length === 1) {
            const word = Number(exp.value) === 2 ? w.squared : w.cubed;
            return [me(`${this.names[base.op]} ${word} ${w.of}`), ...this.argument(base.args[0])];
        }
        if (exp.type === 'number' && /^(?:[1-9]|10)$/.test(exp.value)) {
            const n = Number(exp.value);
            if (n === 2 || n === 3) return [...spokenBase, me(w.powers[n])];
            return [...spokenBase, me(`${w.toThe} ${w.powers[n]}`)];
        }
        if (exp.type === 'number' && /^\d+$/.test(exp.value)) return [...spokenBase, me(`${w.toThe} ${this.ordinal(Number(exp.value))}`)];
        const simpleExponent = !this.isCompound(exp) && !(exp.type === 'op' && exp.op === '/' && this.isCompound(exp.args[0]));
        if (simpleExponent) {
            const spoken = this.speak(exp);
            // "to the the quantity negative 2, squared", "e to the the natural log of 5": an exponent that opens a
            // quantity, or starts with the word "to the" ends on, takes "to the power of"
            const first = spoken[0] ? spoken[0].text.split(' ')[0] : '';
            const opens = spoken[0] && (spoken[0].text.startsWith(w.quantity) || first === w.toThe.split(' ').pop());
            return [...spokenBase, me(opens ? w.toThePowerOf : w.toThe), ...spoken];
        }
        if (this.audio) return [...spokenBase, me(w.toThePowerOf), me(w.quantity), ...this.speak(exp), ...this.closer(exp, 'endExponent')];
        return [...spokenBase, me(w.toThePowerOf), ...this.speak(exp), me(w.comma)];
    }

    ordinal(n) {
        if (n <= 10 && n >= 1) return this.w.powers[n] === 'squared' ? 'second' : this.w.powers[n] === 'cubed' ? 'third' : this.w.powers[n];
        const suffix = (n % 100 >= 11 && n % 100 <= 13) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
        return `${n}${suffix}`;
    }

    /** "d y d x", "d squared y d x squared", "the derivative of f with respect to x". */
    derivative(node) {
        const { n, body, by, at, variable } = derivativeOrder(node);
        const w = this.w;
        const me = (text) => this.seg(node, text);
        // at a point: "…, at x equals 2"
        const point = at ? [me(`${w.comma} ${w.at}`), ...this.speak(by), me(w.equals), ...this.speak(at)] : [];
        if (variable) {
            const d = n === 1 ? w.d : `${w.d} ${n === 2 ? w.squared : n === 3 ? w.cubed : `${w.toThe} ${this.ordinal(n)}`}`;
            const spoken = [me(d), ...this.speak(body), me(w.d), ...this.speak(by), me(n === 1 ? '' : (n === 2 ? w.squared : n === 3 ? w.cubed : `${w.toThe} ${this.ordinal(n)}`))];
            return [...spoken, ...point];
        }
        const which = n === 1 ? w.derivative : n === 2 ? w.secondDerivative : w.nthDerivative(this.ordinal(n));
        return [me(`${which} ${w.withRespectTo}`), ...this.speak(by), me(w.of), ...this.contents(body, 'endDerivative'), ...point];
    }

    /** "the integral from 0 to 1 of x squared, d x". */
    integral(node) {
        const { args } = node;
        const [f, second, third, fourth] = args;
        const w = this.w;
        const me = (text) => this.seg(node, text);
        const variableGiven = args.length >= 2 && second.type === 'symbol' && second.value.length === 1;
        const variable = variableGiven ? this.speak(second) : [me(firstVariable(f) || 'x')];
        let bounds = [];
        if (args.length === 4) bounds = [third, fourth];
        else if (args.length === 3) bounds = variableGiven ? [third] : [second, third];
        else if (args.length === 2 && !variableGiven) bounds = [second];
        const head = bounds.length === 2
            ? [me(w.integralFrom), ...this.speak(bounds[0]), me(w.to), ...this.speak(bounds[1]), me(w.of)]
            : bounds.length === 1 ? [me(w.integralFrom), ...this.speak(bounds[0]), me(w.of)] : [me(w.integralOf)];
        return [...head, ...this.speak(f), me(`${w.comma} ${w.d}`), ...variable];
    }

    /** "the limit as x approaches 0 of sine of x, over x". */
    limit(node) {
        const { args } = node;
        const [f, second, third, fourth] = args;
        const w = this.w;
        const me = (text) => this.seg(node, text);
        let approach;
        if (args.length >= 3) {
            approach = [...this.speak(second), me(w.approaches), ...this.speak(third)];
            if (args.length === 4) {
                const right = String(fourth.value ?? '').toLowerCase().startsWith('r');
                approach.push(me(right ? w.fromTheRight : w.fromTheLeft));
            }
        } else if (args.length === 2 && second.type === 'op' && second.op === '→') {
            approach = [...this.speak(second.args[0]), me(w.approaches), ...this.speak(second.args[1])];
        } else if (args.length === 2) {
            const v = firstVariable(f);
            approach = v ? [me(v), me(w.approaches), ...this.speak(second)] : this.speak(second);
        } else {
            return [me(`${w.limitAs.replace(/ as$/, '')} ${w.of}`), ...this.speak(f)];
        }
        // alone, a fraction after "of" has no visible end: lim (sin x)/x is not (lim sin x)/x
        if (this.audio && f.type === 'op' && f.op === '/') return [me(w.limitAs), ...approach, me(w.of), ...this.grouped(f, 'endLimit', true)];
        return [me(w.limitAs), ...approach, me(w.of), ...this.contents(f, 'endLimit')];
    }

    /** "the sum from i equals 1 to n of i squared". */
    bigOperator(node, from, over, of, end) {
        const { args } = node;
        const [f, lower, upper] = args;
        const w = this.w;
        const me = (text) => this.seg(node, text);
        let head;
        if (args.length === 3) head = [me(from), ...this.speak(lower), me(w.to), ...this.speak(upper), me(w.of)];
        else if (args.length === 2) head = [me(over), ...this.speak(lower), me(w.of)];
        else head = [me(of)];
        return [...head, ...this.contents(f, end)];
    }
}

// Lookup tables are keyed by what people type: with no prototype, `constructor` or `toString`
// finds nothing rather than Object's own (tested in test/unit/security.test.js).
for (const table of [WORDS, NAMES, COMPARISONS, SETS, GREEK_NAMES]) Object.setPrototypeOf(table, null);
