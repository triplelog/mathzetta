/**
 * The parsing pipeline:
 *
 *   text ──clean──▶ cleaned text ──tokenize──▶ tokens ──parse──▶
 *   raw postfix ──build──▶ tree ──▶ standard postfix
 *
 * Each stage lives in its own file in this folder; parseSteps() returns the
 * output of every stage, which is the quickest way to see where an input
 * goes wrong.
 */

import { clean as cleanText } from './clean/index.js';
import { casesToTernary, evaluationBarsLatex, setBuilder } from './clean/latex.js';
import { isOperatorWord, WRITTEN_TIMES, WRITTEN_POWERS, SET_OPEN, EXP_CALL, REMAINDER, FLOOR_DIVIDE, OF_TIMES, NOT_WORD } from './vocabulary.js';
import { restoreStrings, swapInStrings } from './clean/strings.js';
import { tokenize, PROTECTED } from './tokenize.js';
import { toRawPostfix } from './parser.js';
import { givenBars } from './given.js';
import { buildTree } from './build.js';
import { toPostfix, fromPostfix, walk } from '../tree.js';

/** § typed inside a quoted string, until the strings are put back (a private-use character). */
const IN_STRING = '\uE000';

/** The cleaner's marks (· and × as WRITTEN_TIMES, the word not …) shown as what they stand for, in the stages a caller sees. */
const MARKS = new Map([
    ...Object.keys(WRITTEN_TIMES).map((mark) => [mark, '*']), ...Object.keys(WRITTEN_POWERS).map((mark) => [mark, '^']),
    [SET_OPEN, ''], [EXP_CALL, 'exp'], [REMAINDER, '\\mod'], [FLOOR_DIVIDE, '//'], [OF_TIMES, '*'], [NOT_WORD, '\\not'],
]);
const ANY_MARK = new RegExp(`[${[...MARKS.keys()].join('')}]`, 'g');
const plainTimes = (text) => text.replace(ANY_MARK, (mark) => MARKS.get(mark));

/**
 * Names that must stay whole: the ones the caller lists, and the ones the
 * author marked with \text{}, \mathrm{}, \mathit{} or \operatorname{}. Each
 * is swapped for a placeholder like `§0§` before cleaning (which nothing
 * rewrites or splits) and put back afterwards.
 */
const MARKED = /\\(?:text|textrm|textit|mathrm|mathit|operatorname)\{\s*([A-Za-z][A-Za-z0-9 ]*[A-Za-z0-9])\s*\}/g;

function protectNames(text, names = [], values = []) {
    const protectedNames = new Map();
    const ids = new Map();   // one placeholder per name, however often it is written
    const placeholder = (name) => {
        let id = ids.get(name);
        if (id === undefined) {
            id = `${PROTECTED}${protectedNames.size}${PROTECTED}`;
            protectedNames.set(id, name);
            ids.set(name, id);
        }
        return id;
    };
    // \max_{a ∈ A} Q, \arg\max_θ L, \sup_x f: an operator with what it ranges over written under it is a name with a
    // subscript, drawn and read as written (max(a, b) with brackets is still the function)
    text = text.replace(/\\arg\s*\\?(max|min)(?![A-Za-z])|\\(max|min|sup|inf)\s*(?=_)/g, (whole, arg, plain) => placeholder(arg ? 'arg' + arg : /^m/.test(plain) ? '\\' + plain : plain));
    // \text{round}(x, 2), \operatorname{sin} x: a function MathZetta knows stays that function
    text = text.replace(MARKED, (whole, name) => (isFunctionWord(name.trim()) ? ` ${name.trim()}` : placeholder(name.trim())));
    for (const name of [...names].sort((a, b) => b.length - a.length)) {
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        text = text.replace(new RegExp(`(?<![A-Za-z_])${escaped}(?![A-Za-z0-9_])`, 'g'), () => placeholder(name));
    }
    // A value is never a function: `strength (x + 1)` is a product, not a call.
    for (const name of [...values].sort((a, b) => b.length - a.length)) {
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        text = text.replace(new RegExp(`(?<![A-Za-z_])${escaped}(?![A-Za-z0-9_])(\\s*)(\\(?)`, 'g'),
            (whole, space, bracket) => placeholder(name) + (bracket ? ' * (' : space));
    }
    // max_{a ∈ A} Q(a), min_x f(x) written plainly (as toText writes them): the same names. After the caller's own
    // names (max_speed may be one); max(a, b), with brackets, is still the function
    text = text.replace(/(?<![A-Za-z0-9_\\])(max|min)\s*(?=_)/g, (whole, plain) => placeholder('\\' + plain));
    return { text, protectedNames };
}

/** TeX that defines something rather than writing it. */
const DEFINES = /\\(?:(?:re)?newcommand|providecommand|(?:re)?newenvironment|DeclareMathOperator|[egx]?def|let|newtheorem)(?![A-Za-z])/;

const isFunctionWord = (name) => /^[a-z][a-z0-9]*$/.test(name) && isOperatorWord(name);

/**
 * LaTeX notation to rewrite before names are protected, because it uses
 * \text{} for words that are not names: \begin{cases} … \text{if } …, and
 * {}^{n}\mathrm{P}_{k} for permutations.
 */
function beforeProtecting(text) {
    // no LaTeX, but maybe a bar written plainly: [x^2]_0^1
    if (!text.includes('\\')) return /[\]|]\s*_/.test(text) ? evaluationBarsLatex(text) : text;
    const defines = DEFINES.exec(text);
    if (defines) throw new Error(`${defines[0]} defines a command, and MathZetta reads one expression: write out what the command stands for`);
    text = casesToTernary(text);
    text = latexNotation(text);
    return text.replace(/\{\}\^\{([^{}]*)\}\s*\\mathrm\{P\}\s*_\{([^{}]*)\}/g, '\\perm($1,$2)');
}

/**
 * Notation that is only a way of writing something MathZetta already has (and evaluation bars, [F]_a^b):
 *   \big( \Bigg] \bigl| …     the delimiter alone (a size is how it is drawn, not what it means)
 *   30^\circ, 30^{\circ}, \degree    30°
 *   \cdots \ldots \dots \dotsb       ⋯, the "and so on" of a written-out sum
 *   0.1\overline{6}             0.166.. (MathZetta's repeating decimal: the block, written twice)
 *   \emptyset, \varnothing      \{\}, the empty set
 *   (f \circ g)(x)              f(g(x))
 */
function latexNotation(text) {
    text = evaluationBarsLatex(text);   // first: a size can be part of the bar (F \Big|_0^1)
    text = setBuilder(text);
    text = text.replace(/\\(?:[Bb]igg?)[lrm]?(?![A-Za-z])\s*/g, '');
    text = text.replace(/\^\s*(?:\\circ\b|\{\s*\\circ\s*\})|\\degree\b|\\textdegree\b/g, '°');
    text = text.replace(/\\(?:cdots|ldots|dotsb|dotsc|dots)(?![A-Za-z])/g, '⋯');
    text = text.replace(/(\d*)\.(\d*)\\overline\s*\{\s*(\d+)\s*\}/g, (_, whole, prefix, block) => `${whole || '0'}.${prefix}${block}${block}..`);
    text = text.replace(/\\(?:emptyset|varnothing)(?![A-Za-z])/g, '\\{\\}');
    // 0.67\text{–}0.71, 3\text{ to }5, 2\textendash 4: a range (a bare dash between numbers is a minus)
    text = text.replace(/(?<=[\d)}%])\s*(?:\\text\s*\{\s*(?:–|—|--?|to)\s*\}|\\text(?:en|em)dash(?![A-Za-z]))\s*(?=[\d.(\\+-])/g, '‥');
    text = text.replace(/(?<=%\s*|\\frac\s*\{[^{}]*\}\s*\{[^{}]*\}\s*)\\text\s*\{\s*of\s*\}/g, ' of ');   // 20\% \text{ of } 50: the word, not a name
    text = setsOfOne(text);
    // (f \circ g)(x): f of g of x, as far as the brackets go
    text = text.replace(/\(\s*([A-Za-z])\s*\\circ\s*([A-Za-z])\s*\)\s*\(([^()]*)\)/g, '$1($2($3))');
    return text;
}

/**
 * \{c_i\}: escaped braces are a set whatever they hold. With a comma inside they already read as one; around one
 * thing the opening brace is marked (SET_OPEN), or the tokenizer would see a plain group.
 */
function setsOfOne(text) {
    let from = 0;
    for (let guard = 0; guard < 200; guard++) {
        const start = text.indexOf('\\{', from);
        if (start < 0) break;
        from = start + 2;
        if (text[start - 1] === '\\' || text[start - 1] === SET_OPEN) continue;
        let depth = 0;
        let end = -1;
        let plain = true;   // no comma, bar or colon at the top level: one element, not a list or a condition
        for (let i = start + 2; i < text.length; i++) {
            const c = text[i];
            if (c === '\\' && text[i + 1] === '}' && depth === 0) { end = i; break; }
            if (c === '\\') { if (text[i + 1] === '{') depth++; else if (text[i + 1] === '}') depth--; i++; continue; }
            if ('([{'.includes(c)) depth++;
            else if (')]}'.includes(c)) depth--;
            else if (depth === 0 && (c === ',' || c === '|' || c === ':')) plain = false;
        }
        if (end < 0) break;
        if (plain && text.slice(start + 2, end).trim()) {
            text = text.slice(0, start) + SET_OPEN + text.slice(start);
            from = start + 3;
        }
    }
    return text;
}

/** LaTeX input (anything with a \command) reads letters side by side as a product; see words.js. */
const modeOf = (text) => (/\\[A-Za-z]/.test(text) ? 'latex' : 'plain');

/**
 * How `{{…}}` blocks are filled when parse() isn't told: nothing, until a
 * handler is set. Loading 'mathzetta/calculate' sets calculateBlock, so
 * `2+2={{2+2}}` reads as `2+2=4`; without it the braces are a plain group.
 * @param {((expression: string, scope?: object) => string) | null} handler
 */
export function setBlockHandler(handler) {
    defaultBlocks = handler;
}
let defaultBlocks = null;

/**
 * The cleaner on its own: the text the tokenizer will see.
 * @param {object} [options] { blocks, scope } as for parse()
 * @returns {{ cleaned: string, stringMap: Map, steps: Array }} see clean/index.js
 */
export const clean = (expression, options = {}) => {
    const result = cleanMarked(expression, options);
    return { ...result, cleaned: plainTimes(result.cleaned), steps: result.steps.map(([name, text]) => [name, plainTimes(text)]) };
};

/** The cleaner as the tokenizer needs it: · and × still told apart (WRITTEN_TIMES). */
function cleanMarked(expression, options = {}) {
    const blocks = options.blocks === undefined ? defaultBlocks : options.blocks;
    return cleanText(expression, { evaluate: blocks ? (text) => blocks(text, options.scope) : undefined });
}

/**
 * Run the whole pipeline and keep every intermediate result.
 * Never throws: on failure the result has an `error` message and whatever
 * stages completed.
 *
 * @param {object} [options] see parse()
 * @returns {{ original, mode, cleaned, cleanSteps, tokens, rawPostfix, tree, postfix, written, error }}
 *   written: { postfix index: 'dot' | 'cross' } for each product typed as · (\cdot) or × (\times); the
 *   tree's nodes carry it too (node.written). The postfix itself has only `*`.
 */
/** The longest expression read by default: far more than math needs, and a bound on the work. */
export const MAX_LENGTH = 5000;

export function parseSteps(expression, options = {}) {
    const steps = { original: expression };
    try {
        if (typeof expression !== 'string') throw new Error('Expression must be a string');
        // a bound on the work: some cleaning and tokenizing steps grow faster than the length
        const maxLength = options.maxLength ?? MAX_LENGTH;
        if (expression.length > maxLength) throw new Error(`Longer than ${maxLength} characters (options.maxLength)`);
        // § marks the names kept whole (§0§): a typed one would be taken for a mark, or never end. Inside a quoted string
        // it is only text: held as a private-use character until the strings are back ("§3" in a filter on text)
        if (expression.includes(IN_STRING)) throw new Error('The character U+E000 can\'t be read: MathZetta uses it to hold § in strings');
        expression = swapInStrings(expression, PROTECTED, IN_STRING);
        if (expression.includes(PROTECTED)) throw new Error(`The character ${PROTECTED} can't be read: MathZetta uses it to mark names`);
        // =B2*2: a spreadsheet formula, whose cells (B2, $C$3) and ranges (B2:B9) are names
        const sheet = /^\s*=(?!=)/.test(expression);
        // $B$1 is B1 (absolute or not, the same cell); outside strings only
        if (sheet) expression = expression.replace(/("(?:[^"]|"")*")|\$(?=[A-Za-z]{0,3}\d|[A-Za-z]{1,3}\$?\d)/g, (m, string) => string ?? '');
        const cells = sheet ? [...new Set(expression.replace(/"(?:[^"]|"")*"/g, '')
            .match(/(?<![\w.])[A-Za-z]{1,3}\d+(?::[A-Za-z]{1,3}\d+)?(?![\w.(])/g) ?? [])] : [];
        const { text, protectedNames } = protectNames(beforeProtecting(expression), options.names, [...(options.values ?? []), ...cells]);
        const mode = modeOf(text);
        const { cleaned, stringMap, steps: cleanSteps } = cleanMarked(text, { blocks: options.blocks, scope: options.scope });
        const restore = (tokens) => restoreStrings(restoreStrings(tokens, stringMap), protectedNames)
            .map((t) => (typeof t === 'string' ? t.replaceAll(IN_STRING, PROTECTED) : t));
        steps.mode = mode;
        steps.cleaned = plainTimes(restore([cleaned])[0]);
        steps.cleanSteps = cleanSteps.map(([name, text]) => [name, plainTimes(text)]);
        // P(A | B), E[X | Y]: a bar in the brackets of a probability is "given" (parse/given.js)
        const tokens = givenBars(tokenize(cleaned, mode), (t) => protectedNames.get(t) ?? t);
        steps.tokens = tokens.map(plainTimes);
        const raw = restore(toRawPostfix(tokens, mode));
        steps.rawPostfix = raw.map(plainTimes);
        // how each product was written (· or ×), by postfix index: the postfix has only *
        const written = {};
        const postfix = toPostfix(buildTree(raw), written);
        steps.postfix = postfix;
        steps.written = written;
        steps.tree = fromPostfix(postfix);   // re-read so node ids are postfix indexes
        if (Object.keys(written).length) walk(steps.tree, (node) => { if (written[node.id]) node.written = written[node.id]; });
    } catch (error) {
        steps.error = error instanceof RangeError ? 'Nested too deeply' : error.message;   // the call stack, on absurd nesting
    }
    return steps;
}

/**
 * Parse an expression to standard postfix.
 *
 * @param {string} expression anything from `2x+1` to `\frac{1}{2}` or `Math.sqrt(x)`
 * @param {object} [options]
 * @param {boolean} [options.keepIntermediateSteps] return parseSteps() output instead
 * @param {boolean} [options.allowUnvalidated] on a malformed expression,
 *   return the raw postfix instead of throwing
 * @param {string[]} [options.names] multi-letter names to keep whole, e.g.
 *   ['cost', 'rate'] — otherwise runs of letters may be read as products
 * @param {string[]} [options.values] names kept whole that are never
 *   functions: `rate (x + 1)` is a product, where `f (x + 1)` is a call
 * @param {(expression: string, scope?: object) => string | null} [options.blocks]
 *   fills each `{{...}}` block with the text to read instead; `null` leaves
 *   blocks as plain groups. Default: the handler set by setBlockHandler()
 *   (calculateBlock once 'mathzetta/calculate' is loaded).
 * @param {number} [options.maxLength] longest input read, in characters (default 5000)
 * @param {object} [options.scope] variable values passed to `blocks`:
 *   parse('x = {{a/b}}', { scope: { a: 1, b: 3 } })
 * @returns {string[]} postfix tokens
 */
/** The input as an error message quotes it: the start of a long one. */
const shown = (text) => (typeof text === 'string' && text.length > 80 ? `${text.slice(0, 77)}…` : text);

export function parse(expression, options = {}) {
    const steps = parseSteps(expression, options);
    if (options.keepIntermediateSteps) return steps;
    if (!steps.error) return steps.postfix;
    if (options.allowUnvalidated && steps.rawPostfix) return steps.rawPostfix;
    throw new Error(`Failed to parse expression "${shown(expression)}": ${steps.error}`);
}

/** Parse an expression to a tree whose node ids are postfix indexes. Options as for parse(). */
export function parseTree(expression, options = {}) {
    const steps = parseSteps(expression, options);
    if (steps.error) throw new Error(`Failed to parse expression "${shown(expression)}": ${steps.error}`);
    return steps.tree;
}
