/**
 * The parser: infix tokens → raw postfix, by precedence climbing (a Pratt
 * parser). Each operator has a binding power (its precedence from
 * vocabulary.js); an expression keeps absorbing operators that bind more
 * tightly than the context it was started in.
 *
 * Raw postfix is postfix with two things left for build.js to settle:
 * commas are still binary "list" operators, and a bracket pair that held
 * commas becomes a group token (`()`, `[]`, `{}`, `(]`, `[)`) — so
 * `max(1,2,3)` comes out as `1 2 , 3 , () max`.
 *
 * The rules that make it read like a person would:
 *
 *   Implicit multiplication. Two things side by side multiply: 2x, xy,
 *   (x+1)(x-2), x sin x, |a||b|. It binds like `*` and `/`, so 1/2x is
 *   (1/2)·x and 2x/3 is (2x)/3.
 *
 *   Function calls and bare functions. `sin(x)` applies to its brackets
 *   only, so sin(x)^2 = (sin x)^2 and sin(x)cos(x) multiplies two calls.
 *   Without brackets, a function takes the product that follows it, up to
 *   the next function or a + - * / or comparison: sin 2x = sin(2x),
 *   sin x^2 = sin(x^2), sin x cos x = sin(x)·cos(x), sin x/x = (sin x)/x.
 *   A power written on the name, sin^2 x, applies to the result.
 *
 *   Signs. `-` and `+` at the start, after `(` or after an operator are
 *   signs; -x^2 = -(x^2), and a minus on a number folds into it (-5).
 *   A lone sign in a bracket or exponent, as in x^+ or {-}, is kept as the
 *   symbol `\+` / `\-`.
 *
 *   Bars. `|` opens an absolute value where an operand is expected and
 *   closes one where an operator is expected. Outside an absolute value it
 *   means "or" — unless an even number of bars remain, in which case it
 *   starts another absolute value: |a||b| = |a|·|b|, a|b = a or b.
 *
 *   `!` is a factorial after an operand and logical not before one, where it binds tightly: !a = b is (!a) = b.
 *   The word `not` takes the comparison after it, as SQL and Python do: not a > b is not (a > b).
 */

import { PARSE_PRECEDENCE, RIGHT_ASSOCIATIVE, OPENERS, CLOSERS, isNumber, isOperatorWord, PAREN_TIMES, SQUARE_TIMES, PAREN_POWER, SQUARE_POWER, SET_OPEN, NORM_BAR, BLANK, EXP_CALL, REMAINDER, FLOOR_DIVIDE, OF_TIMES, NOT_WORD } from './vocabulary.js';
import { isCustomFunction, CUSTOM_PREFIX, operator } from '../operators.js';
import { tokenize } from './tokenize.js';
import { FUNCTION_LETTERS } from './words.js';

// Binding powers that aren't operator tokens of their own.
const IMPLICIT = 70;        // side-by-side multiplication: like * and /
const SIGN = 75;            // unary minus: tighter than *, looser than ^
const NOT = 85;             // logical not
const FUNCTION = 100;

/** `%` between operands: the programming remainder, which binds like * and /. */
const PERCENT_MOD = REMAINDER;

/** A differential as the tokenizer leaves it (the cleaner marked it ⅆ): dx, dθ. */
const DIFFERENTIAL_TOKEN = /^d[A-Za-z\u0370-\u03FF]$/;

/** Raw token for an empty argument list, as in f(): build.js turns it into no arguments. */
export const EMPTY_LIST = '∅';

const isOpener = (t) => OPENERS.includes(t);
const isCloser = (t) => CLOSERS.includes(t);

/** Words that take an argument: sin, log, max, \:f, ... */
const isFunction = (t) => isCustomFunction(t) || (PARSE_PRECEDENCE[t] === FUNCTION && t !== '_');

/** Words written between their operands instead of before them. */
const INFIX_FUNCTIONS = new Set(['\\comb', '\\perm', 'comb', 'perm']);

/** Prefix words that take two {groups}: \frac{a}{b}, \binom{n}{k}. */
const TWO_GROUPS = { frac: '/', '\\binom': '\\binom' };

/** The raw tokens at the top of an expression that is true or false: comparisons, and, or, not, membership. */
const TRUE_OR_FALSE = new Set(['<', '>', '≤', '≥', '=', '==', '===', '≠', '≠=', '!=', '!==', '&', '|', '\\not', '\\xor', '\\implies', '\\iff', '∈', '∉', 'true', 'false']);

/** A product whose right side is exactly a bracket remembers which: P(c_i), E[X] (buildTree keeps it after a name). */
const BRACKET_TIMES = { '(': PAREN_TIMES, '[': SQUARE_TIMES };
const BRACKET_POWER = { [PAREN_TIMES]: PAREN_POWER, [SQUARE_TIMES]: SQUARE_POWER };

/** Relations that may stand with one side missing, at the start or the end of the input: ≤ 4, ≈ 3.14, x ∈ . */
const ONE_SIDED = new Set(['=', '≠', '<', '>', '≤', '≥', '≈', '≡', '∈', '∉', '∼', '∝', '≪', '≫', '⊆', '⊂', '⊇', '⊃']);

/** Words the parser renames once it has finished. */
const RENAMES = { '\\comb': 'comb', '\\perm': 'perm', 'deg': '°', 'π': 'pi', '∨': '|' };

/**
 * @param {string[]} input infix tokens from tokenize()
 * @returns {string[]} raw postfix
 */
export function toRawPostfix(input, mode = 'plain') {
    return new Parser(expandOperands(input, mode)).parseAll().map((t) => RENAMES[t] ?? t);
}

class Parser {
    constructor(tokens) {
        this.tokens = tokens;
        this.pos = 0;
        this.out = [];
        this.absDepth = 0;
        this.normDepth = 0;
        this.frames = [];   // one per open bracket: did it hold a comma?
    }

    peek(offset = 0) { return this.tokens[this.pos + offset]; }
    next() { return this.tokens[this.pos++]; }
    emit(...tokens) { this.out.push(...tokens); }

    parseAll() {
        if (!this.tokens.length) throw new Error('Empty expression');
        this.parseExpression(0);
        const t = this.peek();
        if (t !== undefined) throw new Error(isCloser(t) ? `Unmatched '${t}'` : `Unexpected '${t === NOT_WORD ? 'not' : t}'`);
        return this.out;
    }

    /** Parse whatever binds more tightly than `rbp`. `bare`: a function's unbracketed argument. */
    parseExpression(rbp, bare = false) {
        // ≤ 4, ≈ 3.14: a relation that opens the input has nothing on its left
        if (this.pos === 0 && ONE_SIDED.has(this.peek()) && this.tokens.length > 1) this.emit(BLANK);
        else this.parseOperand();
        this.absorb(rbp, bare);
    }

    /** After an operand: every operator that binds tighter than `rbp`, with what it takes. */
    absorb(rbp, bare = false) {
        for (;;) {
            const t = this.peek();
            if (t === undefined || isCloser(t)) return;
            const step = this.operatorAt(t, bare);
            if (!step || step.lbp <= rbp) return;
            step.run();
        }
    }

    /** What to do with the token at an operator position, or null to stop. */
    operatorAt(t, bare) {
        if (t === '|') return this.pipe();
        if (t === NORM_BAR) return this.pipe(NORM_BAR);
        if (t === ',') {
            return {
                lbp: 5,
                run: () => {
                    this.next();
                    if (this.frames.length) this.frames[this.frames.length - 1].comma = true;
                    this.parseExpression(5);
                    this.emit(',');
                },
            };
        }
        if (t === '?') return { lbp: 9, run: () => this.ternary() };
        if (t === 'mod') return { lbp: PARSE_PRECEDENCE.mod, run: () => this.modulo() };
        if (t === PERCENT_MOD) {
            return { lbp: IMPLICIT, run: () => { this.next(); this.parseExpression(IMPLICIT); this.emit('mod'); } };
        }
        if (t === FLOOR_DIVIDE) {   // a//b is ⌊a/b⌋
            return { lbp: IMPLICIT, run: () => { this.next(); this.parseExpression(IMPLICIT); this.emit('/', 'floor'); } };
        }
        if (t === OF_TIMES) {
            const lbp = PARSE_PRECEDENCE[OF_TIMES];
            return { lbp, run: () => { this.next(); this.parseExpression(lbp); this.emit('*'); } };
        }
        if (t === 'pmod') return { lbp: PARSE_PRECEDENCE.pmod, run: () => { this.next(); this.parseScript(); this.emit('pmod'); } };
        if (t === '?:') return { lbp: 10, run: () => { throw new Error("Unmatched ':'"); } };
        if (t === '!') return { lbp: 90, run: () => { this.next(); this.emit('!'); } };
        if (t === '_') return { lbp: FUNCTION, run: () => { this.next(); this.parseScript(true); this.emit('_'); } };
        if (INFIX_FUNCTIONS.has(t)) {
            return { lbp: FUNCTION, run: () => { this.next(); this.parseExpression(FUNCTION); this.emit(t); } };
        }
        const prec = PARSE_PRECEDENCE[t];
        if (t === '=' && prec !== undefined) return { lbp: prec, run: () => this.equals(prec) };
        if (prec !== undefined && !isFunction(t) && t !== '\\not' && t !== NOT_WORD && !(t in TWO_GROUPS)) {
            const rbp = RIGHT_ASSOCIATIVE.has(t) ? prec - 1 : prec;
            return {
                lbp: prec,
                run: () => {
                    this.next();
                    // x ≈ , ρ = : a relation that ends the input has nothing on its right
                    if (this.peek() === undefined && ONE_SIDED.has(t) && !this.frames.length) this.emit(BLANK);
                    else this.parseExpression(rbp);
                    this.emit(t);
                },
            };
        }
        if (this.startsOperand(t)) return this.implicit(t, bare);
        return null;
    }

    /** Side by side: multiply. Inside a bare argument, keep going unless a new function starts. */
    implicit(t, bare) {
        // a differential ends a bare argument: du = \cos x\,dx is cos(x)·dx (only a marked one is a single token dx)
        const lbp = bare && !isFunction(t) && !DIFFERENTIAL_TOKEN.test(t) ? IMPLICIT + 1 : IMPLICIT;
        return {
            lbp,
            run: () => {
                const mark = BRACKET_TIMES[this.peek()];
                if (!mark) {
                    this.parseExpression(IMPLICIT);
                    this.emit('*');
                    return;
                }
                // P(c_i), E[X]: when the bracket is the whole right side, the product remembers it was written so
                this.parseOperand();
                if (this.peek() === '^') {   // E[X]^2 is E · X², as x(y)^2 is x · y²: the power keeps the bracket it was written on
                    this.next();
                    this.parseExpression(PARSE_PRECEDENCE['^'] - 1);
                    this.emit(BRACKET_POWER[mark]);
                    this.absorb(IMPLICIT);
                    this.emit('*');
                    return;
                }
                const at = this.pos;
                this.absorb(IMPLICIT);
                this.emit(this.pos === at ? mark : '*');
            },
        };
    }

    startsOperand(t) {
        if (t === undefined || isCloser(t) || t === '|' || t === NORM_BAR) return t === '|' || t === NORM_BAR;
        if (t === PERCENT_MOD) return false;
        if (isOpener(t) || isFunction(t) || t in TWO_GROUPS) return true;
        return !isOperatorWord(t);
    }

    /** A `|` where an operator is expected (or a norm's ‖: the same rules; one bar between operands is ∥). */
    pipe(bar = '|') {
        if ((bar === '|' ? this.absDepth : this.normDepth) > 0) return null;   // it closes the absolute value
        let remaining = 0;
        if (bar === NORM_BAR) remaining = this.normBarsAhead();
        else for (let i = this.pos; i < this.tokens.length; i++) if (this.tokens[i] === bar) remaining++;
        const double = bar === '|' && this.peek(1) === '|';
        // (a sign too, 2|-3|: `a or -b` leaves one bar, and so an odd number)
        if (remaining % 2 === 0 && !double && (this.startsOperand(this.peek(1)) || this.peek(1) === '-')) {
            return this.implicit(bar, false);   // |a||b|: a second absolute value
        }
        if (bar === NORM_BAR) {
            return { lbp: PARSE_PRECEDENCE['∥'], run: () => { this.next(); this.parseExpression(PARSE_PRECEDENCE['∥']); this.emit('∥'); } };
        }
        return {
            lbp: PARSE_PRECEDENCE['|'],
            run: () => {
                this.next();
                if (double && remaining % 2 === 0) this.next();   // `||` written for "or"
                this.parseExpression(PARSE_PRECEDENCE['|']);
                this.emit('|');
            },
        };
    }

    /**
     * The ‖ from here on that could pair with this one: those in the same bracket (D(P ‖ Q) + D(R ‖ S) has one in
     * each, so each is "parallel", not the opening of a norm), and on this side of a relation, "and" or a comma (a
     * norm holds a sum or a product, never a statement: a ‖ b & c ‖ d is two statements).
     */
    normBarsAhead() {
        let count = 0, depth = 0;
        for (let i = this.pos; i < this.tokens.length; i++) {
            const t = this.tokens[i];
            if (isOpener(t)) depth++;
            else if (isCloser(t)) { if (--depth < 0) break; }
            else if (depth > 0) continue;
            else if (t === NORM_BAR) count++;
            else if (PARSE_PRECEDENCE[t] !== undefined && PARSE_PRECEDENCE[t] < PARSE_PRECEDENCE['+'] && !isFunction(t)) break;
        }
        return count;
    }

    /**
     * `mod` as written in math: everything to its left (back to an = or a
     * comparison) and one factor to its right. 2 + 3 mod 4 = (2+3) mod 4,
     * c = m^e mod n, a mod 2n = a mod (2n), (2 mod 3)·4, (3 mod tan x) + 4.
     */
    modulo() {
        this.next();
        this.parseExpression(IMPLICIT, true);
        this.emit('mod');
    }

    /**
     * `=`, which binds tighter than ? : (x = 1 ? a : b tests x = 1), except where it is a definition of a
     * conditional: when what follows the = is itself true or false (a comparison, and/or, not) and a ? comes
     * after it in the same brackets, the whole conditional is the right side. f(x) = x < 0 ? x^2 : 2x is
     * f(x) = (x < 0 ? x^2 : 2x): comparing f(x) with a true/false value is never what is meant. `==` arrives
     * here as `=` (the cleaner reads it so) and follows the same rule; `===` stays a test, and so does
     * anything bracketed: (y = x > 0) ? 1 : 2.
     */
    equals(prec) {
        this.next();
        if (this.peek() === undefined && !this.frames.length) return this.emit(BLANK, '=');   // x = : nothing on the right
        this.parseExpression(prec);
        if (TRUE_OR_FALSE.has(this.out[this.out.length - 1]) && this.questionAhead()) {
            this.absorb(8);   // on, below ?'s binding power (9): the conditional and all it holds (read on, not
                              // again: reading the right side twice doubled the work at every nested definition)
        }
        this.emit('=');
    }

    /** Is there a ? ahead, before the brackets around this point close (or a comma ends the item)? */
    questionAhead() {
        let depth = 0;
        for (let i = this.pos; i < this.tokens.length; i++) {
            const t = this.tokens[i];
            if (isOpener(t)) depth++;
            else if (isCloser(t)) { if (depth-- === 0) return false; }
            else if (depth === 0 && t === ',') return false;
            else if (depth === 0 && t === '?') return true;
        }
        return false;
    }

    ternary() {
        this.next();                       // ?
        this.parseExpression(10);          // the cleaner has bracketed the middle part
        if (this.next() !== '?:') throw new Error("Unmatched '?'");
        this.parseExpression(8);
        this.emit('?:');
    }

    /** Something that stands on its own: a number, a bracket, a function call, ... */
    parseOperand() {
        const t = this.next();
        const prev = this.tokens[this.pos - 2];
        const after = this.peek();

        if (t === undefined) throw new Error('An operator is missing an operand at the end');
        // After ∈ or ∉, {…} is a set even with one element: x ∉ {0}.
        if (isOpener(t)) return this.bracket(t, t === '{' && (prev === '∈' || prev === '∉'));
        if (t === SET_OPEN && isOpener(after)) return this.bracket(this.next(), true);   // \{c_i\}: a set of one
        if (t === '|') return this.absolute();
        if (t === NORM_BAR) return this.norm();
        if (t === '-' || t === '+') {
            const lone = (prev === '^' && (after === undefined || isCloser(after))) || (isOpener(prev) && isCloser(after));
            if (lone) return this.emit('\\' + t);
            if (t === '+') return this.parseExpression(SIGN);
            return this.negate();
        }
        if (t === '±') {   // ±√3
            this.parseExpression(SIGN);
            return this.emit('pm');
        }
        if (t === '!' || t === '\\not') {
            this.parseExpression(NOT);
            return this.emit('\\not');
        }
        if (t === NOT_WORD) {
            this.parseExpression(PARSE_PRECEDENCE[NOT_WORD]);
            return this.emit('\\not');
        }
        if (t in TWO_GROUPS) {
            this.parseScript();
            this.parseScript();
            return this.emit(TWO_GROUPS[t]);
        }
        if (t === 'log') return this.logarithm();
        if (t === EXP_CALL) return this.exponential();
        if (t === 'lim' && after === '_') return this.limit();
        if ((t === '\\sumidx' || t === '\\prodidx') && after === '_') return this.bigOperator(t);
        if (isFunction(t)) return this.functionCall(t);
        if (t === PERCENT_MOD) throw new Error("'%' is missing an operand");
        if (t === FLOOR_DIVIDE) throw new Error("'//' is missing an operand");
        if (isCloser(t) || isOperatorWord(t)) {
            throw new Error(`'${t}' is missing an operand`);
        }
        this.emit(t);
    }

    negate() {
        const start = this.out.length;
        this.parseExpression(SIGN);
        const operand = this.out.slice(start);
        if (operand.length === 1 && (isNumber(operand[0]) || operand[0] === '∞')) {
            this.out[start] = '-' + operand[0];
        } else {
            this.emit('neg');
        }
    }

    /** ( ... ) [ ... ] { ... }: a grouping, or a tuple/list/set/interval if it has commas. */
    bracket(opener, alwaysGroup = false) {
        if (isCloser(this.peek())) {   // (): an empty list, for calls like f()
            this.emit(EMPTY_LIST, opener + this.next());
            return;
        }
        this.frames.push({ comma: false });
        this.parseExpression(0);
        const { comma } = this.frames.pop();
        const closer = this.peek();
        if (isCloser(closer)) {
            this.next();
            if (comma) this.emit(opener + closer);
            else if (alwaysGroup) this.emit(opener + closer);
        }
    }

    /** ‖x‖ */
    norm() {
        this.normDepth++;
        this.parseExpression(0);
        this.normDepth--;
        if (this.peek() !== NORM_BAR) throw new Error('A norm opened with ‖ is not closed');
        this.next();
        this.emit('norm');
    }

    absolute() {
        this.absDepth++;
        this.parseExpression(0);
        this.absDepth--;
        if (this.peek() === '|') this.next();
        this.emit('abs');
    }

    /** A single token or a bracketed group: exponents, subscripts, \frac's parts. `sub`: a subscript. */
    parseScript(sub = false) {
        const t = this.peek();
        // q_{(1)}: round brackets written inside a subscript's braces are part of the name (an order statistic)
        if (sub && t === '{' && this.peek(1) === '(' && this.closes(this.pos + 1) === this.closes(this.pos) - 1) {
            this.next();
            this.bracket(this.next(), true);
            this.next();
            return;
        }
        if (isOpener(t)) return this.parseOperand();
        if (t === '-' || t === '+') return this.parseOperand();
        if (isFunction(t)) return this.parseOperand();
        this.next();
        if (t === undefined || isCloser(t) || isOperatorWord(t)) throw new Error('Missing a sub- or superscript');
        this.emit(t);
    }

    /** Where the bracket opened at token `i` closes, or -1. */
    closes(i) {
        let depth = 0;
        for (let k = i; k < this.tokens.length; k++) {
            if (isOpener(this.tokens[k])) depth++;
            else if (isCloser(this.tokens[k]) && --depth === 0) return k;
        }
        return -1;
    }

    /** log_b x, log_b(x), log x (base e); log^2 x is (log x)^2, as sin^2 x is. */
    logarithm() {
        if (this.peek() === '_') {
            this.next();
            this.parseScript();
        } else {
            this.emit('e');
        }
        const power = this.powerOnName();
        this.argument();
        this.emit('log');
        if (power) this.emit(...power, '^');
    }

    /** exp(x) where a power or a ! follows: e^x, whole, before the power is read. */
    exponential() {
        this.emit('e');
        this.argument();
        this.emit('^');
    }

    /** The ^2 of sin^2 x, taken off the output to be put after the call; null when there is none. */
    powerOnName() {
        if (this.peek() !== '^') return null;
        this.next();
        const start = this.out.length;
        this.parseScript();
        return this.out.splice(start);
    }

    /**
     * lim_{x→a} f: the subscript, then f — everything up to the next + or -
     * (or weaker), so lim (x²-4)/(x-2) is the limit of the whole quotient.
     * Comes out as lim(f, x→a), the same as the call lim(f, x→a).
     */
    limit() {
        this.next();   // _
        const start = this.out.length;
        this.parseScript();
        const approach = this.out.splice(start);
        this.parseExpression(PARSE_PRECEDENCE['+'], true);
        this.emit(...approach, ',', '()', 'lim');
    }

    /**
     * \sum_{i=1}^{n} f and \prod: the bounds, then f — everything up to the
     * next + or -, so \sum f(x_i)Δx sums the whole product.
     * Comes out as \sumidx(f, i=1, n).
     */
    bigOperator(name) {
        this.next();   // _
        const start = this.out.length;
        this.parseScript();
        let bounds = this.out.splice(start);
        if (this.peek() === '^') {
            this.next();
            this.parseScript();
            bounds = [...bounds, ...this.out.splice(start), ','];
        }
        this.parseExpression(PARSE_PRECEDENCE['+'], true);
        this.emit(...bounds, ',', '()', name);
    }

    /** sin x, sin(x), sin^2 x, max(1, 2), \:f(x, y), random(). */
    functionCall(name) {
        if (this.peek() === undefined) return this.emit(name);
        const power = this.powerOnName();
        // A function of no arguments (random) only takes brackets, never a bare argument.
        if (operator(name)?.arity === 0 && !isOpener(this.peek())) return this.emit(name);
        this.argument();
        this.emit(name);
        if (power) this.emit(...power, '^');
    }

    /** A function's argument: its brackets if it has them, else the bare product that follows. */
    argument() {
        const t = this.peek();
        if (isOpener(t)) {
            this.next();
            return this.bracket(t);
        }
        this.parseExpression(IMPLICIT, true);
    }
}

/**
 * Split operand tokens the tokenizer left whole: `4x` → 4 x, `10%3` →
 * 10 mod 3, `xy` → x y, `xsinx` → x sin x (see words.js). Multiplication
 * between the pieces is implicit.
 */
function expandOperands(tokens, mode) {
    tokens = functionsOfOneVariable(tokens);
    const out = [];
    for (const t of tokens) {
        if (isOperatorWord(t) || isOpener(t) || isCloser(t) || t === '_' || isCustomFunction(t) || isNumber(t)) {
            out.push(t);
            continue;
        }
        out.push(...splitOperand(t, mode));
    }
    return out;
}

/**
 * x(t), a(t), y(0): a letter applied to a single other letter or a number
 * reads as a function, as in a(t) = v'(t) and y(0) = 1. Anything with more
 * inside the brackets is a product — x(x+1), a(b+c) — as is e(…) and a
 * letter applied to itself, x(x). And f^{-1}(x) is the inverse function f⁻¹.
 */
function functionsOfOneVariable(tokens) {
    const out = [];
    for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i];
        const oneLetter = (s) => typeof s === 'string' && /^[a-zA-Z]$/.test(s);
        // f^{-1}(x): the inverse function
        if (FUNCTION_LETTERS.has(t) && tokens.slice(i + 1, i + 7).join(' ') === '^ { - 1 } (') {
            out.push(CUSTOM_PREFIX + t + '⁻¹');
            i += 5;
            continue;
        }
        const [open, arg, close] = tokens.slice(i + 1, i + 4);
        const simple = oneLetter(arg) ? arg !== t : isNumber(arg);
        // (not a subscript: in w_i(g) the bracket follows w_i, not i)
        if (oneLetter(t) && t !== 'e' && open === '(' && simple && close === ')' && tokens[i - 1] !== '_') {
            out.push(CUSTOM_PREFIX + t);
            continue;
        }
        out.push(t);
    }
    return out;
}

function splitOperand(token, mode) {
    if (token === '%') return [PERCENT_MOD];   // nothing on either side: parseOperand refuses it
    if (!token.includes('%')) return splitPiece(token, mode);
    // 10%3, x%y%z: every % between pieces is mod — split in one pass (re-reading the tail each time was cubic)
    const pieces = token.split('%');
    if (pieces.length > 1 && pieces[pieces.length - 1] === '') {   // a closing % is a percentage: 1%2% → 1 mod 2%
        pieces.pop();
        pieces[pieces.length - 1] += '%';
    }
    const out = [];
    pieces.forEach((piece, k) => {
        if (k > 0) out.push(PERCENT_MOD);
        if (piece !== '') out.push(...splitPiece(piece, mode));
    });
    return out;
}

/** One piece with no % inside it (perhaps a closing one): `4x` → 4 x, `10%` stays whole. */
function splitPiece(token, mode) {
    const again = (text) => expandOperands(tokenize(text, mode), mode);
    let end = 0;   // length of a numeric prefix
    while (end < token.length && isNumber(token.slice(0, end + 1))) end++;
    if (end === 0 || end === token.length) return [token];
    const rest = token.slice(end);
    return rest === '%' ? [token] : [token.slice(0, end), ...again(rest)];
}

// Lookup tables are keyed by what people type: with no prototype, `constructor` or `toString`
// finds nothing rather than Object's own (tested in test/unit/security.test.js).
for (const table of [TWO_GROUPS, RENAMES, BRACKET_TIMES, BRACKET_POWER]) Object.setPrototypeOf(table, null);
