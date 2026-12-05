/**
 * A bar in the brackets of a probability or an expectation is "given": P(A | B), E[X | Y], p_θ(x | y),
 * Var(X | Y), H(X | Y), \Pr(A | B). Everywhere else a bar stays what it was — "or" between two operands, and in
 * pairs an absolute value. Done on the tokens, so the brackets may hold brackets (P(f(x) | θ)) and the input need not
 * be LaTeX.
 *
 * The names are the ones this notation is written with: P, p, Pr, E, Var, Cov, H — bare, with a subscript (P_i, p_θ,
 * E_{x ∼ p}) or under a mark or another alphabet (\hat{p}, \mathbb{E}). For any other name write \mid or "given".
 *
 * Inside such a bracket (not inside the brackets it holds), a bar after an operand, with no absolute value open, is
 * the "given"; a bar where an operand is expected opens an absolute value, and the next one after an operand closes
 * it: P(|X| > 2 | Y) and E[|X|] read as they are meant. The bar is rewritten only when there is exactly one such bar
 * and every absolute value is closed; P(A || B) (a doubled bar is "or": its second bar would open an absolute value
 * that never closes) and P(A | B | C) are left as they were.
 */
import { PARSE_PRECEDENCE, OPENERS, CLOSERS } from './vocabulary.js';

const NAMES = new Set(['P', 'p', 'Pr', 'E', 'Var', 'Cov', 'H']);
/** Marks and alphabets a name may be written under: \hat{p}, \tilde{P}, \mathbb{E}, \mathcal{P}. */
const MARKS = new Set(['hat', 'bar', 'tilde', 'widehat', 'widetilde', 'overline', 'mathbb', 'mathcal', 'mathbf', 'mathrm', 'mathsf', 'mathit', 'boldsymbol', 'bm', 'operatorname']);
const GIVEN = '∣';
const called = (token) => (typeof token === 'string' && token.startsWith('\\:') ? token.slice(2) : token);

/**
 * @param {string[]} tokens the tokenizer's
 * @param {(token: string) => string} nameOf a protected name's own text (§0§ → Var), anything else as it is
 * @returns {string[]} the same tokens, with the bar of each such bracket as ∣
 */
export function givenBars(tokens, nameOf = (t) => t) {
    if (!tokens.includes('|')) return tokens;
    const isOpener = (t) => OPENERS.includes(t), isCloser = (t) => CLOSERS.includes(t);
    const closes = (i) => {
        let depth = 0;
        for (let k = i; k < tokens.length; k++) {
            if (isOpener(tokens[k])) depth++;
            else if (isCloser(tokens[k]) && --depth === 0) return k;
        }
        return -1;
    };
    const named = (token) => NAMES.has(nameOf(called(token)));
    /** Where the bracket of a name that starts at token i opens, or -1: the name, its mark, a subscript, then ( or [. */
    const bracketAfterName = (i) => {
        let k;
        if (tokens[i] === 'P' && tokens[i + 1] === 'r' && (tokens[i + 2] === '(' || tokens[i + 2] === '[')) k = i + 2;   // Pr typed plainly: two letters
        else if (named(tokens[i])) k = i + 1;
        else if (MARKS.has(called(tokens[i])) && tokens[i + 1] === '{' && named(tokens[i + 2]) && tokens[i + 3] === '}') k = i + 4;
        else return -1;
        if (tokens[k] === '_') {
            if (tokens[k + 1] === '{') { const end = closes(k + 1); if (end < 0) return -1; k = end + 1; } else k += 2;
        }
        return tokens[k] === '(' || tokens[k] === '[' ? k : -1;
    };
    /** Does this token leave the reader with an operand in hand (a number, a name, a closed bracket), not waiting for one? */
    const endsOperand = (t) => !(PARSE_PRECEDENCE[t] !== undefined && t !== '!') && !(typeof t === 'string' && t.startsWith('\\:')) && t !== ',' && t !== ';';

    let out = tokens;
    for (let i = 0; i < tokens.length; i++) {
        // (not the second letter of a longer run: aP(…) is a·P(…), but that P is still the name; a call's own letter is)
        const open = bracketAfterName(i);
        if (open < 0) continue;
        const close = closes(open);
        if (close < 0) continue;
        let operand = false, absolute = 0, plain = true;
        const given = [];
        for (let k = open + 1; k < close && plain; k++) {
            const t = tokens[k];
            if (isOpener(t)) { k = closes(k); if (k < 0) { plain = false; break; } operand = true; continue; }
            if (t !== '|') { operand = endsOperand(t); continue; }
            if (absolute && operand) { absolute--; operand = true; }                      // closes an absolute value
            else if (operand) { given.push(k); operand = false; }
            else { absolute++; operand = false; }                                             // opens one
        }
        if (!plain || absolute !== 0 || given.length !== 1) continue;
        if (out === tokens) out = [...tokens];
        out[given[0]] = GIVEN;
    }
    return out;
}
