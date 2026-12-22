# The postfix format

`parse()` turns any input into **standard postfix**: an array of string
tokens in reverse Polish order. It is the one representation everything
else reads — the renderers, `evaluate()`, and (eventually) MathZetta CAS.

```
3x^2 + 2x - 1     →  3 x 2 ^ * 2 x * + 1 -
\sin^2 x          →  x sin 2 ^
max(a, b, c)      →  a b c 3 max
```

To learn the algorithm by hand, mathzetta.com has a [quiz](https://mathzetta.com/quiz): an expression becomes
postfix one move at a time, with an operator stack, and every answer is checked against `parse()`.

## Reading it

Walk the tokens left to right with a stack:

- an **operand** is pushed;
- an **operator** with arity *n* pops *n* values and pushes one result;
- a **variadic** operator first pops a count — a whole-number token pushed
  just before it — and then that many values.

A well-formed postfix leaves exactly one value. `fromPostfix()` does this
and returns a tree; `toPostfix()` writes a tree back. A node's `id` is the
index of its token, so `x 2 ^` has `x` = 0, `2` = 1 and `^` = 2. Renderers
put that id on what they draw (`<mi id="mz-0">`), which is how a display can
highlight exactly the part an explanation is talking about.

## Operands

| Kind | Examples | Notes |
| --- | --- | --- |
| number | `3` `-2` `0.5` `.5` `1.333..` | digits and dots, optional leading `-`. A minus written directly on a number is folded in: `-5`, not `5 neg`. A trailing `..` marks a repeating decimal (kept as written; code output drops the dots). |
| symbol | `x` `theta` `θ` `pi` `e` `∞` `-∞` `°` `true` `speed` | anything that isn't a number, string or operator. Greek letters arrive as unicode (`\alpha` → `α`); `π` arrives as `pi`. |
| string | `"abc"` `'abc'` | quotes included. |
| percentage | `50%` `12.5%` | a number with `%`: its value is the number / 100. Code outputs write the decimal (`0.5`); spreadsheets keep `50%`. |
| sign | `\+` `\-` | a lone sign, as in `x^+` or `{-}`. |

Names can carry primes: `y′′` is the symbol for y″, and `\:f′` is the
function f′, as in `x 1 \:f′` = f′(x). The inverse of f is `\:f⁻¹`.
`Δx` is a single symbol, and so is a differential, `dx` (`dθ`): read from `\mathrm{d}x`, a `d` after a thin space (`\,dx`), or two or more side by side (`dy = 2x\,dx`) — outside integrals and d/dx, whose own readers take their d. A bare `d x` is still d times x.

## Operators

Fixed arity — no count token:

| Token | Arity | Meaning | Example postfix |
| --- | --- | --- | --- |
| `+` `-` `*` `/` `^` | 2 | arithmetic | `a b ^` = a<sup>b</sup> |
| `mod` | 2 | remainder, with the divisor's sign (floored, as in math): `-7 mod 3` is 2. JavaScript and SQL, whose `%`/`MOD` take the dividend's, are written to match | `a n mod` |
| `≡` | 2 | congruent | `a b ≡` |
| `pmod` | 2 | a statement taken mod n | `a b ≡ n pmod` = a ≡ b (mod n) |
| `±` | 2 | plus or minus | `a b ±` |
| `neg` | 1 | unary minus | `x neg` = −x |
| `pm` | 1 | unary ± | `3 sqrt pm` = ±√3 |
| `!` | 1 | factorial | `n !` |
| `_` | 2 | subscript | `x 1 _` = x<sub>1</sub> |
| `sqrt` `abs` `floor` `ceil` | 1 | | `x sqrt` |
| `root` | 2 | n-th root: index, radicand. An odd root of a negative number is real: `3 -8 root` is −2 | `3 x root` = ∛x |
| `ln` | 1 | natural log | `x ln` |
| `log` | 2 | log with a base: base, value | `2 8 log` = log₂ 8 |
| `loglog` `logloglog` | 1 | ln ln x, ln ln ln x | |
| `expm1` | 1 | eˣ − 1 | |
| `sin` `cos` `tan` `csc` `sec` `cot` | 1 | | `x sin` |
| `sinh` `cosh` `tanh` | 1 | | |
| `arcsin` `arccos` `arctan` `arcsinh` `arccosh` `arctanh` | 1 | inverses | |
| `arcsec` `arccsc` `arccot` | 1 | inverses of sec, csc, cot: arccos(1/x), arcsin(1/x), and π/2 − arctan x (values 0 to π). Read from `\sec^{-1} x`, `arcsec(x)`, `asec(x)`; code outputs write those formulas | `x arcsec` |
| `atan2` | 2 | y, x | `y x atan2` |
| `round` | 2 | value, decimal places; a half goes away from zero (`round(-2.5)` is −3) in every output | `x 0 round` |
| `fixed` | 2 | value, decimal places: rounded, then written with exactly that many decimals — a text (`2.500`); code outputs give a string, GLSL rounds | `x 2 fixed` |
| `perm` `comb` | 2 | ⁿPₖ, (n choose k) | `5 2 comb` |
| `random` | 0 | | `random` |
| `setbuilder` | 2 | set-builder notation: the element (a name, or `x ∈ S`) and the condition. Read from `\{x \mid P\}`, `\{x : P\}`, `\left\{ … \middle\| … \right\}`, and `{x : P}` in plain text, which is what text writes. `y ∈ {x \| P}` is P with y for x in every output; the set alone has nothing to list, so code outputs refuse it | `x x 2 > setbuilder` = {x \| x > 2} |
| `evaluated` | 4 | an evaluation bar: expression, variable, lower, upper — F at x = upper minus F at x = lower. Read from `\left[F\right]_a^b`, `\left.F\right|_a^b`, `F\Big|_a^b` (any size), `_{x=a}^{x=b}`, and `evaluated(F, a, b)` (the variable is F's first) or `evaluated(F, x, a, b)`, which is what text writes. Code outputs write the difference, F with b put in for x minus F with a | `x 3 ^ 3 / x 0 1 evaluated` = [x³/3]₀¹ |
| `der` | 2 | derivative: expression, variable — or, at a point, expression and `x = a` (an `=` node, as `lim` takes `x → a`): `x 3 ^ x 2 = der` is d/dx x³ at x = 2, drawn with a bar \|ₓ₌₂ and read from `der(f, x = a)` or `\left.\frac{d}{dx} f\right|_{x=a}`. `calculate` works out the point form, and a plain `der(f, x)` only where an enclosing ∫, ∑, lim or d/dx varies x (a value the caller gives x makes it a constant). Drawn and spoken everywhere; worked out by `calculate` (at a point) and SymPy. JavaScript, numeric Python, SQL, GLSL and spreadsheets refuse it by name, as they refuse `int` (without numeric bounds in Python), `lim` and, in SQL and GLSL, indexed sums and products | `x 2 ^ x der` = d/dx x² |
| `=` `≠` `<` `>` `≤` `≥` | 2 | comparison. `=` and `≠` compare as JavaScript's `==` does a number with true or false (1 and 0): `1 = true` is true in evaluate, calculate and JavaScript; the other code outputs, which have no such conversion, refuse a written number beside a written true or false by name | |
| `===` `≠=` | 2 | strict (in)equality, from `===` and `!==`: `1 === true` is false | |
| `∈` `∉` | 2 | membership; the right side is usually a group. With a text on the left and no written-out set on the right it is a text search — `"ab" name ∈`, from `"ab" in name` or `contains(name, "ab")`: is the text somewhere in the value, whatever the case of the letters A to Z. JavaScript, Python, numpy, SQL and a spreadsheet write that test, and evaluate and calculate work it out (as they do `name "ab" 2 \:startswith`, from `startswith(name, "ab")`); no operator was added for either | `x 0 1 2 [] ∈` |
| `→` | 2 | "tends to", inside limits | `x 0 →` |
| `≈` | 2 | approximately equal | `x 1.414 ≈` |
| `∪` `∩` | 2 | union, intersection | `-∞ 0 2 () 0 ∞ 2 () ∪` |
| `∖` | 2 | set difference, from `\setminus`, `\smallsetminus`, `\backslash` or `∖`. `evaluate` and `calculate` work it out for written-out sets; the code outputs refuse it | `A B ∖` |
| `⊆` `⊂` `⊇` `⊃` `⊊` `⊈` `⊄` `∋` | 2 | relations between sets (`\subseteq`, `\subset`, `\supseteq`, `\supset`, `\subsetneq`, `\nsubseteq` or `\not\subseteq`, `\not\subset`, `\ni`). Notation only: drawn and spoken, never worked out | `A B ⊆` |
| `∼` `∝` `≅` `⊥` `∥` `≪` `≫` `↦` `←` | 2 | relations with no value: `\sim`, `\propto`, `\cong` (and `\simeq`), `\perp`, `\parallel`, `\ll`, `\gg`, `\mapsto`, `\leftarrow` (`\gets`). `∥` is also one `\|` between two operands, as in D(P ∥ Q). Notation only | `X 0 1 2 \:N ∼` |
| `∣` | 2 | "given", or "divides": `\mid` outside set braces, P(A ∣ B), a ∣ b. It binds loosest of all but the comma, so P(A ∣ B, C) reads A ∣ B and then C. In LaTeX a plain bar inside the brackets of `P`, `p`, `E` or `\Pr` is read as it too. Notation only | `A B ∣` |
| `⊗` `⊙` `∘` | 2 | `\otimes`, `\odot`, `\circ` between operands (binding like `*`). Notation only | `A B ⊗` |
| `‥` | 2 | a range of numbers, from `0.67\text{–}0.71` (`\text{-}`, `\text{--}`, `\text{ to }`, `\textendash`) or the word `to` between two numbers (`0.67 to 0.71`): drawn 0.67–0.71, said "0.67 to 0.71". A bare dash between operands, `5 – 3`, is a minus. Notation only | `0.67 0.71 ‥` |
| `norm` | 1 | ‖x‖, from `\|x\|`, `\lVert x \rVert`, `\left\| x \right\|`, `‖x‖`: \|x\| for a number, the length of a vector (`evaluate`, `calculate`); the code outputs refuse it | `x norm` |
| `&` `\|` `\not` `\xor` `\nand` `\nor` | 2 (`\not`: 1) | logic. The word `not` takes the comparison after it, `not a > b`; `!` and `¬` only what is next to them, `!a > b` is `a \not b >` | `a b > \not` |
| `\implies` `\iff` | 2 | p ⇒ q (not p, or q) and p ⇔ q (both or neither), looser than every other logic operator. `\implies` groups to the right: `p q r \implies \implies` is p ⇒ q ⇒ r. Read from `\Rightarrow`, `\implies`, `⇒`, `\iff`, `\Leftrightarrow`, `⇔` | `p q \implies` |
| `?:` | 3 | condition, then, else | `c a b ?:` |

`=` binds tighter than `?:`, so `x = 1 ? a : b` tests x = 1 (`x 1 = a b ?:`). One exception reads a definition: when
what follows an `=` is itself true or false (a comparison, and, or, not) and a `?` comes after it within the same
brackets, the whole conditional is the right side. `f(x) = x < 0 ? x^2 : 2x` is `f(x) = (x < 0 ? x^2 : 2x)`
(`x 1 \:f x 0 < x 2 ^ 2 x * ?: =`), since comparing f(x) with a true/false value is never what is meant.
Brackets keep the test: `(y = x > 0) ? 1 : 2` is `y x 0 > = 1 2 ?:`, and the text, JavaScript and GLSL outputs
write that bracket so it reads back the same.

The "notation only" operators are listed in `NOTATION` (exported: symbol → [precedence, LaTeX command]); an
operator's definition has `notation: true`. Every display writes the symbol between its operands; JavaScript, Python,
SQL, a spreadsheet and GLSL refuse it by name ("No SQL for ⊆ (it is notation, with no value)"), and so does `evaluate`.

Variadic — a count token comes first:

| Token | Meaning | Example postfix |
| --- | --- | --- |
| `max` `min` `gcd` `mean` | | `1 2 3 3 max` |
| `sum` `prod` | a + b + …, a · b · … | `a b c 3 sum` |
| `int` | integral; see below | `x 2 ^ x 0 1 4 int` = ∫₀¹ x² dx |
| `lim` | limit; see below | `1 x / x 0 → 2 lim` |
| `\sumidx` `\prodidx` | ∑ / ∏ with an index: body, from, to | `i 2 ^ i 1 = n 3 \sumidx` |
| `()` `[]` `{}` | tuple, list, set | `1 2 3 3 {}` |
| `(]` `[)` | half-open intervals | `0 1 2 (]` = (0, 1] |
| `det` | the determinant of a matrix | `A det` |
| `pmatrix` `bmatrix` `vmatrix` | a matrix in ( ), [ ] or \| \| (the determinant); each operand is a row, a `[]` list (an operand that isn't one is a row of one entry) | `1 2 2 [] 3 4 2 [] 2 bmatrix` |
| `\:name` | a function the parser didn't know | `x y 2 \:f` = f(x, y) |

`int` arguments, by count: `(f)`, `(f, x)` or `(f, a)`, `(f, x, a)` or
`(f, a, b)`, `(f, x, a, b)` — the second argument is the variable when it
is a single letter. `lim`: `(f)`, `(f, x→a)`, `(f, x, a)`, `(f, x, a, side)`
where side `r`/`l` means from the right/left (`x→0^+` becomes `x, 0, r`).
A matrix written as a list of equally long lists, `[[1, 2], [3, 4]]`, stays `[]` of `[]`
(`1 2 2 [] 3 4 2 [] 2 []`); `calculate` and `evaluate` treat it as a matrix all the same
(`*` is the matrix product, `^ n` a power, `^ T` the transpose), and drawings show it as one.
The code outputs write that product too: JavaScript an inline helper, Python and numpy `np.dot`, SymPy
`Matrix * Matrix`, spreadsheets `MMULT`, GLSL `mat2 * mat2`; SQL refuses it by name.
`det` is the determinant (`A det`; `\det A` and `det(A)` read as it). `inv(A)`, `transpose(A)`,
`trace(A)`, `rank(A)`, `rref(A)`, `identity(n)`, `dot(u, v)`, `cross(u, v)` and `linsolve(A, b)` are
`\:name` functions the calculator knows; `A^T` (also `A^{\top}`) is the transpose there.
`der(f, x, n)` is `der` applied n times; Leibniz notation `dy/dx` is
`y x der`.

The full table, with precedences, is `src/operators.js`; `operator(token)`
looks one up at run time.

## What is kept beside the postfix

The postfix says what an expression means. Three things about how it was written are kept beside it, by postfix
index, in `parseSteps().written` (and as `node.written` on the tree `parseTree()` returns); postfix input carries none:

| `written` | On | From | The displays |
| --- | --- | --- | --- |
| `'dot'` `'cross'` | a `*` | `a \cdot b`, `a \times b` | write the sign |
| `'()'` `'[]'` | a `*` | a name against a bracket that would otherwise lose it: `P(c_i)`, `L(\gamma)`, `w_i(g)`, `E[X]`, `d(g, x_i)`, `P(A \mid B)`, `T(n/2)` | write the bracket, and say "P of c sub i" |
| `'()'` `'[]'` | a `^` | a power written on a bracket that is not a name's own: `e(x)^2` is `e x 2 ^ *` | write `e(x)^2` |

A power on a name's bracket is a power of the two together: `E[X]^2` is `E X * 2 ^` (the `*` marked `'[]'`), and
`E[X^2]` is `E X 2 ^ *` — different expressions, as they are on paper (`E[X^2] - E[X]^2` is not 0). Only the name
takes the bracket: `2P(c_i)^2` is `2 P c i _ * 2 ^ *`.

A name here is a letter or word, one with a subscript, or one with a mark or in another alphabet (`\hat{p}_s`,
`\mathcal{L}`). The bracket is not kept after a number or another bracket (`2(x)`, `(a + b)(c)`), around a sum
(`x(x + 1)` is bracketed anyway, and is the product it always was), or for `x(x)` and `e(x)`. `x(t)` and `f(x + 1)`
are calls, as before. Nothing about the value changes: `evaluate`, `calculate` and the code outputs see a product.

A few symbols stand for things that have no token of their own: `\blank` is the missing side of a relation at the
start or the end of the input (`≤ 4` is `\blank 4 ≤`, `x ≈` is `x \blank ≈`), drawn as nothing; `\max` and `\min`
are the names in `\max_{a ∈ A} Q` (a name with a subscript, times Q: with brackets, `max(a, b)` is the function);
`∂ ∇ ∀ ∃ ℓ ⊤ ⋃ ⋂ △` are read as letters (`\partial f` is `∂ f *`). Several subscripts are a `{}` list under the
`_` (`x_{i,j}` is `x i j 2 {} _`, written back without braces), and round brackets written inside a subscript's
braces are kept as a `()` of one (`q_{(1)}` is `q 1 1 () _`). `\mathcal{L}`, `\mathbb{E}`, `\mathfrak{g}`,
`\boldsymbol{\beta}` are one-argument `\:name` functions, like `\hat{p}`; LaTeX writes them back as they were.

## Compared with MathZetta CAS

MathZetta CAS (`../cas`) uses the same idea — whitespace-separated postfix
— with a smaller vocabulary. Where they differ:

| | MathZetta | MathZetta CAS |
| --- | --- | --- |
| unary minus | `neg` | `neg` (same) |
| eˣ | `e x ^` | `x exp` |
| derivative | `f x der` | `f x D` |
| natural log | `x ln` | `x ln` (same) |
| sin, sqrt, abs | `x sin` (no count) | `x sin` (same) |
| everything else in its table | same token, same order | |

Making MathZetta CAS read MathZetta postfix directly means renaming `D` to
`der` (or mapping it on input) and treating `e x ^` as `x exp`.

## Changes from MathZetta 1

- Unary minus is `neg` (was `0-`).
- One-argument functions no longer carry a count: `x sin` (was `x 1 sin`);
  `atan2` likewise.
- `\:name` custom functions do carry one: `x y 2 \:f` (they used to lose
  their arguments).
- Natural log is `ln`, whatever the input spelling (was sometimes `e x log`).
- `sqrtpow` is `root`.
- Membership is composed from a group: `x 0 1 2 (] ∈` (was `x 0 1 2 ∈(]`),
  and works with any right-hand side: `x S ∈`.
- `der(f, x, n)` is `der` applied n times (was a malformed 3-operand `der`).
- `≡` and `pmod` are new, for congruences.
