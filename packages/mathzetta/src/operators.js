/**
 * The operator table — the one place that says what every operator is.
 *
 * Each entry describes one token that can appear in MathZetta postfix:
 *
 *   prec   binding strength, higher binds tighter. Used by the parser
 *          (src/parse/parser.js) and by the renderers to decide on brackets.
 *   assoc  'left' | 'right' | 'none' — how equal-precedence chains group.
 *   arity  how many operands it takes in postfix. VARIADIC means the
 *          operand count is written as a number token just before the
 *          operator: `1 2 3 3 max` is max(1, 2, 3).
 *   fixity 'infix' (a + b), 'prefix' (sin x, -x, ¬p) or 'postfix' (x!).
 *          Only the parser cares; postfix order is the same for all.
 *
 * Adding an operator: add it here, then give it a case in each renderer
 * under src/render/. `test/run.js` checks that every operator in this
 * table renders in every format, so a missing case fails loudly.
 */

export const VARIADIC = -1;

const FUNCTION = 100;   // precedence shared by every named function

/**
 * Notation: infix operators that are only a way of writing something, with no value of their own (a relation
 * between sets, "is distributed as", "maps to", a range of numbers). Each is [precedence, LaTeX command]. The
 * displays (LaTeX, MathML, text, speech, Inline Math) write the symbol between its operands; the code outputs
 * refuse it by name; evaluate() works out only ∖.
 */
export const NOTATION = {
    '‥': [36, ''],             // a range, 0.67\\text{–}0.71: from one number to another
    '∖': [33, 'setminus'],
    '⊆': [32, 'subseteq'], '⊂': [32, 'subset'], '⊇': [32, 'supseteq'], '⊃': [32, 'supset'],
    '⊊': [32, 'subsetneq'], '⊈': [32, 'nsubseteq'], '⊄': [32, 'not\\subset'], '∋': [32, 'ni'],
    '∼': [30, 'sim'],          // X ∼ N(0, 1)
    '∝': [30, 'propto'], '≅': [30, 'cong'], '⊥': [30, 'perp'],
    '∥': [30, 'parallel'],     // also the bar of D(P ∥ Q)
    '≪': [34, 'll'], '≫': [34, 'gg'],
    '↦': [30, 'mapsto'],
    '←': [30, 'leftarrow'],    // θ ← θ − η∇L
    '∣': [6, 'mid'],           // P(A ∣ B), a ∣ b: binds loosest, just above the comma
    '⊗': [70, 'otimes'], '⊙': [70, 'odot'], '∘': [70, 'circ'],
};

const table = {
    // ---- arithmetic -------------------------------------------------------
    '+':   { prec: 50, assoc: 'left', arity: 2, fixity: 'infix' },
    '-':   { prec: 50, assoc: 'left', arity: 2, fixity: 'infix' },
    '±':   { prec: 50, assoc: 'left', arity: 2, fixity: 'infix' },
    '*':   { prec: 70, assoc: 'left', arity: 2, fixity: 'infix' },
    '/':   { prec: 70, assoc: 'left', arity: 2, fixity: 'infix' },
    '^':   { prec: 80, assoc: 'right', arity: 2, fixity: 'infix' },
    'mod': { prec: 45, assoc: 'left', arity: 2, fixity: 'infix' },   // see needsParens
    'neg': { prec: 75, assoc: 'none', arity: 1, fixity: 'prefix' },   // unary minus
    'pm':  { prec: 75, assoc: 'none', arity: 1, fixity: 'prefix' },   // unary ±, as in x = ±√3
    '!':   { prec: 90, assoc: 'none', arity: 1, fixity: 'postfix' },  // factorial
    '_':   { prec: FUNCTION, assoc: 'none', arity: 2, fixity: 'infix' },  // subscript x_1

    // ---- named functions of one argument ------------------------------------
    'sqrt': fn(1), 'abs': fn(1), 'floor': fn(1), 'ceil': fn(1),
    'det': fn(1),       // the determinant of a matrix: det A, \\det A, |A| for a matrix written out (vmatrix)
    'ln': fn(1), 'loglog': fn(1), 'logloglog': fn(1), 'expm1': fn(1),
    'sin': fn(1), 'cos': fn(1), 'tan': fn(1), 'csc': fn(1), 'sec': fn(1), 'cot': fn(1),
    'sinh': fn(1), 'cosh': fn(1), 'tanh': fn(1),
    'arcsin': fn(1), 'arccos': fn(1), 'arctan': fn(1),
    'arcsec': fn(1), 'arccsc': fn(1), 'arccot': fn(1),   // arccos(1/x), arcsin(1/x), π/2 − arctan x (values 0 to π)
    'arcsinh': fn(1), 'arccosh': fn(1), 'arctanh': fn(1),

    // ---- named functions with a fixed number of arguments -------------------
    'random': fn(0),
    'log':   fn(2),     // base x log      log_base(x)
    'root':  fn(2),     // n x root        n-th root of x
    'atan2': fn(2),     // y x atan2
    'round': fn(2),     // x digits round
    'fixed': fn(2),     // x digits fixed   round, then write exactly that many decimals (text)
    'perm':  fn(2),     // n k perm        nPk
    'comb':  fn(2),     // n k comb        n choose k
    'der':   fn(2),     // f x der         d/dx f
    'evaluated': fn(4), // F x a b evaluated   [F]_a^b: F at x = b minus F at x = a
    'setbuilder': fn(2), // x P setbuilder     {x | P}: the set of x for which P holds (x may be x ∈ S)
    'norm': fn(1),       // x norm             ‖x‖: |x| for a number, the length of a vector

    // ---- named functions with any number of arguments -----------------------
    'max': fn(VARIADIC), 'min': fn(VARIADIC), 'gcd': fn(VARIADIC), 'mean': fn(VARIADIC),
    'sum': fn(VARIADIC),       // sum(a, b, c)      a + b + c
    'prod': fn(VARIADIC),      // prod(a, b, c)     a · b · c
    'int': fn(VARIADIC),       // int(f, x, lo, hi) and shorter forms
    'lim': fn(VARIADIC),       // lim(f, x→a) and longer forms
    '\\sumidx': fn(VARIADIC),  // ∑ with index:   body, from, to
    '\\prodidx': fn(VARIADIC), // ∏ with index:   body, from, to

    // ---- matrices: each argument is a row, a [] list of its entries (or one entry) ----
    'pmatrix': fn(VARIADIC),   // ( )   1 2 2 [] 3 4 2 [] 2 pmatrix
    'bmatrix': fn(VARIADIC),   // [ ]
    'vmatrix': fn(VARIADIC),   // | |   the determinant

    // ---- groups: tuples, lists, sets, intervals ----------------------------
    '()': group(), '[]': group(), '{}': group(), '(]': group(), '[)': group(),

    // ---- comparison and sets ------------------------------------------------
    '=':   { prec: 30, assoc: 'left', arity: 2, fixity: 'infix' },
    '===': { prec: 30, assoc: 'left', arity: 2, fixity: 'infix' },
    '≠':   { prec: 30, assoc: 'left', arity: 2, fixity: 'infix' },
    '≠=':  { prec: 30, assoc: 'left', arity: 2, fixity: 'infix' },   // strict not-equal (!==)
    '<':   { prec: 34, assoc: 'left', arity: 2, fixity: 'infix' },
    '>':   { prec: 34, assoc: 'left', arity: 2, fixity: 'infix' },
    '≤':   { prec: 34, assoc: 'left', arity: 2, fixity: 'infix' },
    '≥':   { prec: 34, assoc: 'left', arity: 2, fixity: 'infix' },
    '∈':   { prec: 32, assoc: 'left', arity: 2, fixity: 'infix' },
    '∉':   { prec: 32, assoc: 'left', arity: 2, fixity: 'infix' },
    '∪':   { prec: 33, assoc: 'left', arity: 2, fixity: 'infix' },   // union, for domains
    '∩':   { prec: 33, assoc: 'left', arity: 2, fixity: 'infix' },
    '≈':   { prec: 30, assoc: 'left', arity: 2, fixity: 'infix' },
    '≡':   { prec: 30, assoc: 'left', arity: 2, fixity: 'infix' },   // congruent
    'pmod': { prec: 2, assoc: 'left', arity: 2, fixity: 'infix' },   // statement n pmod: a ≡ b (mod n)
    '→':   { prec: 38, assoc: 'left', arity: 2, fixity: 'infix' },   // x → a, inside limits

    // ---- logic ----------------------------------------------------------------
    '\\not':  { prec: 85, assoc: 'none', arity: 1, fixity: 'prefix' },
    '&':      { prec: 20, assoc: 'left', arity: 2, fixity: 'infix' },
    '\\xor':  { prec: 19, assoc: 'left', arity: 2, fixity: 'infix' },
    '|':      { prec: 18, assoc: 'left', arity: 2, fixity: 'infix' },
    '\\nor':  { prec: 17, assoc: 'left', arity: 2, fixity: 'infix' },
    '\\nand': { prec: 17, assoc: 'left', arity: 2, fixity: 'infix' },
    '\\implies': { prec: 15, assoc: 'right', arity: 2, fixity: 'infix' },   // p ⇒ q: not p, or q
    '\\iff':     { prec: 14, assoc: 'left', arity: 2, fixity: 'infix' },    // p ⇔ q: both true or both false
    '?:':     { prec: 10, assoc: 'right', arity: 3, fixity: 'infix' }, // cond a b ?:
};

for (const [symbol, [prec]] of Object.entries(NOTATION)) {
    table[symbol] = { prec, assoc: 'left', arity: 2, fixity: 'infix', notation: true };
}

function fn(arity) {
    return { prec: FUNCTION, assoc: 'none', arity, fixity: 'prefix' };
}

function group() {
    return { prec: 5, assoc: 'left', arity: VARIADIC, fixity: 'none', group: true };
}

/** Prefix for user-defined functions: `f(x, y)` becomes `x y 2 \:f`. */
export const CUSTOM_PREFIX = '\\:';

export const isCustomFunction = (token) =>
    typeof token === 'string' && token.startsWith(CUSTOM_PREFIX) && token.length > CUSTOM_PREFIX.length;

/** The definition for an operator token, or undefined for operands. */
export function operator(token) {
    if (Object.prototype.hasOwnProperty.call(table, token)) return table[token];
    if (isCustomFunction(token)) return CUSTOM;
    return undefined;
}

const CUSTOM = fn(VARIADIC);

export const isOperator = (token) => operator(token) !== undefined;

/** Every built-in operator name, for docs and the test that checks renderers. */
export const operatorNames = () => Object.keys(table);

export const precedenceOf = (token) => operator(token)?.prec;

/**
 * Does a child expression need brackets inside its parent?
 * `side` is 'left' or 'right' for binary parents.
 */
export function needsParens(parentOp, childOp, side) {
    // mod reads differently in math (everything to its left) and in code
    // (like *), so it gets brackets wherever a reader could hesitate: around
    // any compound operand, (a + b) mod n, (a·b) mod n, a mod (2n); inside a
    // product, (a mod n)·2; and on the right of + or -, 1 + (a mod n).
    // Only `a mod n + 1` reads the same every way and needs none.
    if (parentOp === 'mod' && childOp) return precedenceOf(childOp) <= 70;
    if (childOp === 'mod' && ['*', '/'].includes(parentOp)) return true;
    if (childOp === 'mod' && ['+', '-', '±'].includes(parentOp)) return side === 'right';
    const parent = precedenceOf(parentOp);
    const child = precedenceOf(childOp);
    if (!parent || !child) return false;
    if (child !== parent) return child < parent;
    const assoc = operator(parentOp).assoc;
    if (assoc === 'left') return side === 'right';
    if (assoc === 'right') return side === 'left';
    return false;
}

// Lookup tables are keyed by what people type: with no prototype, `constructor` or `toString`
// finds nothing rather than Object's own (tested in test/unit/security.test.js).
Object.setPrototypeOf(NOTATION, null);
