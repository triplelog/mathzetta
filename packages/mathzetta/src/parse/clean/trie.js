/**
 * Longest-match text replacement with a trie.
 *
 * Scanning left to right, at each position the longest table key that
 * starts there is replaced, and scanning resumes after the replacement —
 * so replacements never cascade into each other. A key that ends in a LaTeX
 * command (\ne, \not\in) is that command only: \ne is not read out of the
 * front of \newline, nor \le out of \leadsto. A variable typed against it is
 * let through: \sinx, \alphax, \pir^2.
 */

/**
 * Build a replacer from [from, to, caseSensitive?] entries.
 * @returns {(text: string) => string}
 */
export function makeReplacer(entries) {
    const map = new Map();
    for (const [from, to, caseSensitive] of entries) {
        if (!from || from.trim() === '') continue;
        map.set(from, to);   // a later exact entry overrides an earlier one
        if (caseSensitive) continue;
        for (const variant of caseVariants(from)) {
            if (!map.get(variant)) map.set(variant, to);
        }
    }

    const root = new Map();
    for (const key of map.keys()) {
        let node = root;
        for (let i = 0; i < key.length; i++) {
            if (!node.has(key[i])) node.set(key[i], new Map());
            node = node.get(key[i]);
        }
        node.end = true;
        node.command = COMMAND.test(key);
    }

    return (text) => {
        let out = '';
        let i = 0;
        while (i < text.length) {
            const length = longestMatch(root, text, i);
            if (length) {
                const key = text.slice(i, i + length);
                out += map.get(key);
                i += length;
                if (COMMAND.test(key) && variableAt(text, i)) out += ' ';
            } else {
                out += text[i++];
            }
        }
        return out;
    };
}

const LETTER = /[A-Za-z]/;
const COMMAND = /\\[A-Za-z]+$/;

/** A call typed right against a command, \neqder(y, x), \leqmax(a, b): the command ends where the function's name starts. */
const CALL = /(?:der|dd[a-z]|sqrt|abs|max|min|ln|log|sin|cos|tan)\(/y;
function callAt(text, at) {
    CALL.lastIndex = at;
    return CALL.test(text);
}

/** One variable's letter straight after a command, \sinx, \pir (no command is another one and such a letter; \sinc and \sech are). */
const variableAt = (text, at) => /[rtxyz]/.test(text[at] ?? '') && !LETTER.test(text[at + 1] ?? '');

/** Does the command that ends before `at` go on? */
const goesOn = (text, at) => LETTER.test(text[at] ?? '') && !callAt(text, at) && !variableAt(text, at);

function longestMatch(root, text, start) {
    let node = root;
    let best = 0;
    for (let i = start; i < text.length; i++) {
        node = node.get(text[i]);
        if (!node) break;
        if (node.end && !(node.command && goesOn(text, i + 1))) best = i - start + 1;
    }
    return best;
}

/** `Max` → `max`, `MAX`; `math.pi` → `Math.Pi`: lower, upper and capitalized words. */
function caseVariants(text) {
    const variants = new Set([text.toLowerCase(), text.toUpperCase(), capitalize(text)]);
    variants.delete(text);
    return variants;
}

function capitalize(text) {
    let out = '';
    let afterLetter = false;
    for (const ch of text) {
        const lower = ch >= 'a' && ch <= 'z';
        const upper = ch >= 'A' && ch <= 'Z';
        out += !afterLetter && lower ? ch.toUpperCase() : ch;
        afterLetter = lower || upper;
    }
    return out;
}
