# Changes

Each package keeps its own version: `mathzetta`, `@mathzetta/inlinemath`, `@mathzetta/cas`.

## mathzetta 1.7.0, @mathzetta/inlinemath 0.6.0 and @mathzetta/cas 0.4.0
Not published yet. Publish mathzetta first: Inline Math 0.6.0 needs mathzetta 1.7 and, for its CAS builds, @mathzetta/cas 0.4.

### mathzetta 1.7.0

Fixes from a review of the whole package: the same input means the same thing in every output, and a number that was
estimated is called exact only when a second estimate agrees. **The postfix of some input changes** (first list);
`test/cases/precedence.tsv`, `ambiguity.tsv` and `calculus.tsv` have the new rows.

New:

- **`20% of 50` is 10**, `20% 50 *`. After a percentage (`20 percent of x`, `20\% \text{ of } 50`, `x% of y`) or a fraction
  (`2/3 of 90`), `of` multiplies, and binds tighter than `*` and `/`: `100 / 20% of 50` is 100/10. It was read as a
  variable named `of`, or as o · f.
- **`7 // 2` is ⌊7/2⌋**, `7 2 / floor`: division rounded down, as in Python, at the strength of `*` and `/`. It was refused.
  It is never a comment: `x // half` is ⌊x/half⌋.

Input that reads differently:

- **`x(y/2)^2` is x · (y/2)²**, `x y 2 / 2 ^ *`, and `a_n(-1)^n` is aₙ · (−1)ⁿ: after a letter that isn't a function's, a
  power on a bracket that holds a value is the bracket's own. (1.6.0 read (x · y/2)², by the rule for `E[X]^2`.) It is still
  of the two together after `f g h u v F G H`, `P p Pr E Var Cov`, `Γ Φ φ Ψ ψ ζ` and script letters (`E[2X]^2`, `P(x/2)^2`), and
  around a name, a list or a statement (`P(c_i)^2`, `r(\theta)^2`, `w_i(g)^2`, `\mu(A \cap B)^2`). `(x(y/2))^2` and
  `(2P(c_i))^2` keep their outer brackets in every display (new export: `raisedAsWritten`); without them they read as the other.
- **`exp(x)^2` is (eˣ)², `e x ^ 2 ^`**, as `\exp(x)^2`, `Math.exp(x)**2` and `=EXP(A1)^2` are; it was e^(x²). So is
  `exp(x)!`. `\exp x^2` is still e^(x²).
- **`100% - 20%` is 0.8**: a number's `%` before a minus is a percentage (it was 100 mod −20%). `2 + 3 % (4)`,
  `a % -b` and `a % f(x)` are the remainder at the strength of `*`, as `2 + 3 % 4` was.
- **The word `not` takes the comparison after it, `not a > b` is `a b > \not`**, as in SQL and Python; `!` and `¬` bind
  tightly as before. `note` and `knot` are names.
- **`p ⇒ q ⇒ r` is p ⇒ (q ⇒ r).**
- **π and τ are numbers, not names, under a power:** `\pi (d/2)^2` is π · (d/2)². `2pi(r+1)` and `mu(x+1)` are read
  whole (they were p · i(r + 1)).
- **A command is read whole.** `\newline` was `\ne` and wline, `\norm{x}` was `\nor` and m, `\coth` was cot · h. A
  command MathZetta doesn't know is a name. One variable's letter run into a command is still let through (`\sinx`,
  `2\pir`), and `\inftyx` is now ∞ · x. `3\vec{v}`,
  `c\ln x`, `x\int_0^1 t\,dt` and `\sin\exp(x)` are products and calls.
- **`\newcommand`, `\def`, `\DeclareMathOperator` and the like are refused by name.**
- **Nested integrals without `\,`:** in `\int_0^1 \int_0^x y dy dx` the dy is the inner integral's and the dx the
  outer's (the limits were swapped, and dx was d · x).
- Now read, and refused before: `\ln^2 x`, `\log_2^3 x`, `2|-3|`, `\int\frac{\mathrm{d}x}{1+x^2}`, `∑_{i=1}^3 i`,
  `\lnot p`.

Outputs:

- **Brackets that were missing:** `-(a * b)` after a `/` in SQL and text; `(∑ i) x`, `(∫ x dx)^2`, `(dy/dx)^2`,
  `(a + b)_1`, `∑ (i + 1)` and `lim (x + 1)` in LaTeX, MathML and text; a rounded number under a `/` in GLSL.
- **An `=` between two truths compares them** in evaluate, calculate and every code output: `(1 < 2) = (2 < 3)` was
  read as a chain. `a < b < c` and `a = b = c` still are chains. A comparison that ends in text and `startswith` are
  truths too: `(team = "NYA") = (HR > 30)`.
- **Logs to base 10 and 2 are the language's own** (`Math.log10(x)`, `math.log2(x)`, `np.log10(x)`): `log10(1000)` was
  2.9999999999999996. `mod` in evaluate keeps the last digit, and `cbrt(-pi)` has a value in calculate.
- **Too deep for a shader is an error in words** (more than 500 levels); it was a stack overflow.

`calculate`:

- **A numeric derivative, integral, limit or infinite sum is `exact` only when two sets of samples agree** on a value
  simple enough not to be chance. Otherwise it is "≈".
- **Narrow peaks, steps and very small answers are found:** a bell curve 1 wide in a range of 1000, `x > 5.3 ? 1 : 0`,
  an integral of size 10⁻³⁰. Derivatives near 0 and of fast waves (`der(ln(x), x=0.001)`, `sin(50x)`) are right.
- **Long sums:** `∑ 1/n` to 100000 goes on in decimals once its fraction is too long to show (it was refused, after a
  second or two of work).

Also: a formula with `and`, `is` or `between` in it takes about 40% less time to parse, and `mathzetta.min.js` is 3%
larger. The tests' time limits count processor time, so a busy machine doesn't fail them. docs/how-it-works.md ("Known
gaps") lists what still differs between outputs.

### @mathzetta/inlinemath 0.6.0

Needs mathzetta ^1.7.0, and @mathzetta/cas ^0.4.0 where the CAS is used (both are inside the builds that carry them). With the
larger CAS, `inlinemath-cas.global.min.js` is 190 KB gzipped (it was 142); the builds without it grow by 2 or 3 KB.

- **Math in a line of Markdown sits on the text's baseline** (it was 0.1 to 0.4 em off for a fraction, a root or a sum).
- **∪ ∩ ∈ ≤ ≥ ≈ ≠ ∇ ∂ come from the math font on every system**; some fell back to the page's own font, at another size.
- **Brackets that were missing are drawn:** `(dy/dx)^2`, `sin(x * 2)`, `(a + b)_1^2`.
- **Markdown:** a `$` after a space never closes math ("$5 and $10" stays text), a code span doesn't run across a blank
  line, and list items with several blank lines between them stay one list.
- **The keyboard:** arrow keys, Home and Escape that a formula has no use for reach the page, so it still scrolls.
- **Limits, so a few short lines can't fill a page's memory:** saved variables written out may add 10,000 parts to one
  formula and 100,000 to a text (a formula past that is marked like math that doesn't read, with the reason), and a
  text's tables may add 100,000 empty cells to rows shorter than their heading.
- **Faster:** redrawing a text whose variables change, and texts with many code spans.

### @mathzetta/cas 0.4.0

**Much more of a first course in algebra and calculus**, with steps. Every new method checks its own answer (an
antiderivative by its slope, a limit near the point, a solution in the equations as given) and gives none rather than
one that fails. One test expectation changed (sin x·cos 2x = 0, below).

- **Integrals:** partial fractions with repeated factors and with roots (1/(x²(x − 1)²), 1/(x² − 2), 1/(x⁴ + 1)); every
  product of powers of sin and cos, tan and sec (sin⁴x, sin²x·cos²x, tan³x·sec x); √ of any quadratic, with x = a sin θ,
  a tan θ or a sec θ; fractions in e^x (1/(1 + e^x)), in √x or ∛x, in sin x and cos x (t = tan(x/2)); 1/(1 + cos x),
  sin(ln x), √(1 + cos x), |x|·xⁿ. A definite integral splits |x − 1| where it turns, and takes an antiderivative that
  jumps (tan(x/2) at π) in pieces. A log to another base is changed to natural logs (log₂ x, `integrate.change-of-base`),
  and the inverse hyperbolic functions go by parts.
- **Limits** where L'Hôpital's rule goes on and on: e^x/x²⁰, x!/xˣ, ln x/x^0.1 by which grows faster (steps `limit.growth`,
  `limit.dominant`), 1/sin²x − 1/x² by the first terms of a series (`limit.series`); x²·ln x at 0⁺, sec, csc and cot at
  their poles, differences of logs.
- **0/0 is worked by algebra before L'Hôpital's rule**, as a course does it: the top multiplied out and canceled
  (((x + h)² − x²)/h, steps `limit.expand` and `limit.cancel`), made one fraction ((1/(x + h) − 1/x)/h, `limit.one-fraction`),
  a root's conjugate ((√(x + 1) − 1)/x, `limit.conjugate`), and the sum formulas with a limit that is known, for the
  derivative of sin, cos, bˣ and ln from its definition (`limit.angle-sum`, `limit.power-sum`, `limit.known`). On
  these lines a sum keeps the order it was typed in: √(x + h), not √(h + x). The answers are the same; these limits had one step, and for a derivative from its definition that step used the derivative.
- **Equations:** exponentials with one base (4^x − 2^x = 2) or with different ones, by logs (3^x = 5^(x + 1)); several
  logs, of different bases too; √(x + 5) + √x = 5; x^(2/3) − x^(1/3) = 6; |x − 1| + |x + 2| = 5; quadratics in x² + px;
  trig equations with several angles or functions (sin 2x = cos x, sin x + cos x = 1, sec²x = tan x + 1, sin 3x = sin x),
  and those of sec, csc and cot. cos x = 2 and 2^x = −1 say why there is no solution.
- **Trig answers with different periods are listed over one they share** (step `solve.one-period`): sin 2x = sin 3x is −3π/5,
  −π/5, 0, π/5, 3π/5 and π, every 2π; sin x·cos 2x = 0 is −π/4, 0 and π/4, every π (`period` was null, and nothing said how
  they come back). Answers of two factors at once keep both periods: (cos x − 1)(cos(3x/2) − 1) = 0 lost 2π. `period` is still
  null where they share none.
- **`solve(...).complete`:** are these all the solutions? `false` when a part is unsolved, or when some were found by a
  search by numbers (x = cos x). The real roots of a polynomial are now counted, so `{ approximate }` gives them all, to any
  number of digits, and `complete` is true.
- **`solveSystem` solves systems that aren't linear** (y = x² with y = x + 2, x² + y² = 25 with xy = 12, three unknowns)
  and with letters in the coefficients. New: `solutions`, every one, and **the status `'several'`** (`solution` is
  null then). Code that takes any status but `'one'` and `'many'` for "no solution" must be told about it. These systems
  threw a CasError; those with some solution that can't be found still do.
- **`factor`** in several letters (ax + ay + bx + by, x² + 5xy + 6y², x² − 2x + 1 − y²), of polynomials with no rational
  root (x⁴ + 4, x⁴ + x² + 1), and in e^x, sin x … (e^(2x) − 1).
- **`factor` shows how**, a step for each move, where it had one step from the problem to the answer: the common factor,
  the two numbers that multiply to 6 and add to −5 (`factor.pair`), the middle term split and the terms grouped
  (`factor.split-middle`, `factor.grouping`), a perfect square, a difference of squares, a sum or difference of cubes, a
  root and the factor it gives (`factor.root`). **`solve` factors the same way**, its `solve.factor` steps worded so.
  `{ steps: 'brief' }` keeps the one step. The messages are `factor.*`, to reword like any other.
- **`simplify`:** √(3 + 2√2), √(x² + 2x + 1) = |x + 1|, 1/(1 + √2) = √2 − 1, ln 6 − ln 2 = ln 3, ln 8/ln 2 = 3, e^(−ln x) = 1/x,
  ln(1/e²) = −2, 2^(x + 1) − 2^x, (n + 1)!/n!, sec²x − 1.
- **Some answers are shorter than before:** ∫ of a fraction with a repeated factor (3 ln|x − 1| − 8/(x − 1): it had −3x/(x − 1)
  − 5/(x − 1)), ln(x²) = 4 (±e², not ±√(e⁴)), 2 cos²x = 1 (multiples of π/4, not arccos(√2/2)), and what `simplify` and `factor` can
  now do. A line of the steps writes a − 1/y, not a + (−1/y).
- `dist/cas.esm.min.js` is 343 KB, 108 KB gzipped (it was 225 and 70).

**Fixes** from some 200,000 random problems checked against numbers (and mpmath). The steps of a problem that was
answered correctly are the same but where a shorter way was found.

- **x + ln 6 = x + ln 2 + ln 3 is true for every x** (it had "no solution"): what is left without the unknown is worked
  out, not read. So for a coefficient that is 0 without looking it, and in linear systems.
- **`approximate` gives right digits everywhere, and `exact` is proven.** Every value carries a bound on its error, and
  more digits are taken until the ones shown are sure. `1/e^(-90)` was 1.25e39 (it is 1.22…e39), `1/e^(-100)` was refused,
  `sin(10^30)` was wrong from its ninth digit on, √(10⁻⁵⁰) was an "exact" 0 and ⌊(√2)²⌋ an "exact" 1. tan(π/2), 1/(√2·√3 − √6) and 0⁰ have
  no value and say so. `floor(pi)` is exact; a value taken for 0 because 500 digits can't tell it from 0 never is.
- **A power such as 2^1.0001 or 1.05^1.2345 no longer overflows the stack**, wherever it comes up (`substitute`, `solve`,
  `integrate`). Nor does factoring or simplifying (x + 1)² − (x + 1)·y, or any sum whose terms share a bracket and whose
  first term is negative.
- **Definite integrals find every pole between the limits** (sec²x from π to 2π, tan x from 4 to 5, 2x·tan(x²) from 2 to
  3 were given numbers), and one at a limit: tan x from 0 to π/2 diverges.
- **Equations that hold on part of the line say where:** |x| = x is `x ≥ 0` (it was "true for every x"), with the `pieces`
  and `intervals` an inequality has and a step, `solve.where`. x/x = 1 is `true for every x except 0`, with `except`.
- **Equations that lost answers:** a number in front of an absolute value or a root (−|x| = x − 4, x − 3√x = 4), a power
  with an even top (x^(2/3) = 4 is −8 or 8: the new rule `iso-even-fractional-power`, with the predicates `isEvenOverOdd`
  and `mayBePositive`), very large or small answers (ln(3x) = −200).
- **Answers that repeat are checked at their repeats** (step `solve.repeats`): (1 − cos x)/x = 0 is 2π, … (it was "no
  solution"), and x·sin x = 0 on [0, 7] has 2π too. `period` is set only when every answer repeats by it: null for
  (x − 1)·sin x = 0, 2 for sin(πx) = 0, 2π for sin(cos x) = 0. Answers on an interval that may not be all of them leave the
  equation in `unsolved`.
- **Inequalities:** |x| > x is x < 0 (it was "no solution"); a tangent's poles are points of the chart, so tan x > 1 on an
  interval is right; an end is included only when the inequality holds at it, compared exactly (x·ln x ≥ 0 is x ≥ 1).
- **Numeric roots:** none that only the squared equation has (√(x + 1) = x³ − 2 has one, not two), none twice, small ones to
  every digit and each right to its last; when none is found the equation is `unsolved`, not without solution.
- **No tolerance decides that a number is 0:** √x = −10⁻¹³ has no solution, (1 + 10⁻¹³)^x goes to ∞, and
  `equivalent('10^(-26)', '0')` is false.
- `diff` of a function whose inside is a number (arccos(x/x)) no longer throws "division by zero".
- **Faster:** `(x + sin(x) + 1)^10` takes half a second (it was 8 to 13), a trig equation on an interval 10 to 40 ms (2 s),
  numeric roots 50 ms (6 s).
- **A percentage is a number:** `20% of 50` simplifies to 10, and `15% of x = 45` has the answer 300 (`20%` was a letter).
- **Limits with another letter in them:** (sin(x + h) − sin(x))/h as h → 0 is cos x; so for ln, tan, eˣ. They threw a CasError.
- **Shorter work:** (2x + 1)/(x² − 1) is split into simple fractions once, not term by term of its top; 1/(x³ + x) shows
  1/x − x/(x² + 1) as a line; (x + 2)/(x² + 2x + 5) takes its log and its arctangent at once; u = eˣ leaves no ln(e); a limit
  divided by its highest power is not left over 1.
- The explanation of an answer dropped because the equation has no value there now says that ("the original equation has
  no value there"); it said the two sides were not equal.

## mathzetta 1.6.0 and @mathzetta/inlinemath 0.5.0

Published 2026-12-05 (Inline Math's CAS builds carry @mathzetta/cas 0.3.6). Notation from papers and blog posts — set theory, norms,
ranges, probability — that was read as products of unknown names, or drawn without the brackets it was written with.
`test/cases/notation.tsv` has what now reads; docs/how-it-works.md ("Known gaps") what still doesn't. Existing input
reads as it did, with two exceptions (a bar in a probability's brackets, and a power on a name's bracket, both below):
no other test expectation changed.

- **A name against a bracket keeps the bracket: `P(c_i)`, `L(\gamma)`, `w_i(g)`, `\hat{p}_s(g)`, `E[X]`,
  `E[X]^2`, `d(g, x_i)`.** MathZetta can't know P is a function, so these stay products (`P c i _ *`), but they were
  drawn Pcᵢ and Lγ. The bracket is now kept beside the postfix (`parseSteps().written`: `'()'` or `'[]'`, as `'dot'` and
  `'cross'` are for · and ×), and LaTeX, MathML, text, speech ("P of c sub i") and Inline Math write it. Not after a
  number or a bracket, not around a sum (`x(x + 1)` is as it was). A bracket after a subscript belongs to the whole
  name: `w_i(g)` was read as w with the subscript i(g).
- **A power on a name's bracket is of the two together: `E[X]^2` is (E · X)², `E X * 2 ^`** — it was E · X²
  (`E X 2 ^ *`), the same as `E[X^2]`, so `E[X^2] - E[X]^2` came to 0. `P(c_i)^2`, `L(\gamma)^2` and `w_i(g)^2`
  likewise; speech says "the quantity E of X, squared". Only the name takes the bracket (`2P(c_i)^2` is
  2 · (P · cᵢ)²), and a bracket that is not a name's is as it was (`2(x)^3`, `x(x + 1)^2`, `e(x)^2`). This and the
  bar in a probability's brackets are the two readings that change for existing input.
- **Sets:** `\setminus` (`∖`, with a value for written-out sets), `\subseteq` `\subset` `\supseteq` `\supset`
  `\subsetneq` `\nsubseteq` `\not\subset` `\ni`; `\{c_i\}` is a set of one (it lost its braces); `\mid` outside
  set braces is "given" (`∣`), and so is a bar in the brackets of `P`, `p`, `Pr`, `E`, `Var`, `Cov` or `H` — in LaTeX
  or not, with a subscript or a mark on the name, whatever the brackets hold: `P(A | B)`, `E[f(X) | Y = y]`,
  `p_\theta(x | y)`, `P(|X| > 2 | Y)` (paired bars are still absolute values). The word reads too: `P(A given B)`.
  After any other name a bar is "or" as before (`q(z | x)`: write `\mid` or `given`). `P(A | B)` typed without LaTeX
  was P · (A or B): with the power on a name's bracket, below, the other reading that changes for existing input.
- **Norms:** `\|x\|`, `\lVert x \rVert`, `\left\| x \right\|`, `‖x‖` are `x norm` (|x| for a number, a vector's
  length); they were a stray backslash and an absolute value. One bar between two operands is ∥ (`D(P \| Q)`); bars
  pair up only inside their own bracket and on one side of a relation, so `D(P \| Q) + D(R \| S)` is two
  divergences. A norm that is opened and never closed is refused.
- **Ranges and dashes:** `0.67\text{–}0.71`, `0.67\text{-}0.71` and `0.67 to 0.71` (the word between two numbers)
  are the range `0.67 0.71 ‥`. An en or em dash between operands is a minus:
  `5 – 3` was read as 5 · (−3).
- **Notation with no value** (`NOTATION`, a new export; `operator(op).notation`): `∼ ∝ ≅ ⊥ ∥ ≪ ≫ ↦ ← ⊗ ⊙ ∘` and the
  set relations. Displays write the symbol; the code outputs and `evaluate` refuse it by name.
- **One-sided relations** at the start or the end of the input: `\le 4`, `\approx 3.14`, `x =` (the missing side is
  the symbol `\blank`, drawn as nothing). The outputs that need a value refuse one in words ("No SQL for a relation
  with one side missing"), `evaluate` and `calculate` too.
- **Subscripts:** `x_{i,j}` (a list under `_`; it was refused), `q_{(1)}` keeps its brackets, and text writes a
  compound subscript in braces (`w_{t + 1}`: it wrote `w_t + 1`).
- **Letters:** `\mathcal{L}`, `\mathbb{E}`, `\mathfrak{g}`, `\boldsymbol{\beta}` are written back by LaTeX as they
  were (as are `\hat{p}`, `\bar{x}`, `\vec{v}`: they were `\operatorname{hat}(p)`), drawn by MathML with
  `mathvariant` and by Inline Math as Unicode's letters; `∂ ∇ ∀ ∃ ℓ ⊤ ⋃ ⋂ △` are read as letters; `\max_{a \in A}`,
  `\arg\max_\theta`, `\sup_x` are names with a subscript (text writes `max_{a ∈ A} Q(a)`, without a backslash or a
  sign, and that reads back). `\leftarrow` is no longer read as `\le` and `ftarrow`.
- **Inline Math:** all of the above drawn (double bars for a norm, `.mv-alt` for the other alphabets, a space instead
  of a dot between a number and a unit, `85 mi`); a LaTeX command MathZetta doesn't know is shown as typed
  (`.mv-unknown`) instead of as an upright word between dots.
- **Speech:** the norm of a vector written `(3, 4)` or `[3, 4]` is "the norm of the vector 3, 4" (two entries in
  brackets are an interval anywhere else); a LaTeX command MathZetta doesn't know is said by its name (`\foo` is
  "foo").
- **MathZetta CAS:** the new operators are in its table (`src/ops.js`), carried and not rewritten, and its own text
  format writes them as they are on paper (`a ∥ b`, `A ⊆ B`, `‖x‖`, `≤ 4`).
- Sizes: `mathzetta.min.js` 273.9 → 283.4 KB (+3.5%), `mathzetta.core.min.js` 85.7 → 91.0 KB;
  `inlinemath.global.min.js` 216.7 → 227.4 KB (+4.9%; 73.7 → 77.5 KB gzipped), `inlinemath.css` 11.5 → 12.4 KB.

## @mathzetta/cas 0.3.6

Published 2026-12-05. Found by reading the steps of some nine hundred worked problems (calcvidnew's `test/sound.test.mjs`).

- **Implicit differentiation: `implicit(equation, { variable, dependent, for })`.** Both sides are differentiated,
  the dependent letters keeping their derivatives, and the result is solved for the one asked for:
  `implicit('x^2 + y^2 = 25')` is dy/dx = -x/y, with the steps (both sides, each rule in place, the terms with dy/dx
  collected, divided). By default y depends on x; with a t in the equation — or `{ variable: 't' }` — x and y depend
  on t (related rates: dy/dt = -x·(dx/dt)/y), and every other letter is a constant. `dependent` names the letters,
  `for` the derivative wanted (dz/dt, dx/dy). d/dx(equation) is read the same way.
- **`diff(f, v, { dependent: ['y'] })`:** letters that are functions of v, whose derivatives stay in the answer
  (d/dx of x·y² is 2xy·(dy/dx) + y²). The engine's `freeOf` and `dependsOn` relations take such letters into account
  inside `withDependent(names, fn)`, a new export of `@mathzetta/cas/engine`.
- A letter's own derivative is written dy/dx by the built-in text format (it was d/dx (y)).
- **An equation linear in the unknown inside brackets, with letters, is solved:** cos(a)·(b·x + c) = 1 was "no
  exact solution" (after dividing by cos a, the sum was left as it stood).
- **`solve(inequality, v, { defined: f })`:** the inequality only where `f` has a real value too. The sign of a
  derivative counts only where the function is: -1/x² < 0 holds for every x but 0, yet ln x is concave down only
  for x > 0 — `solve('-1/x^2 < 0', 'x', { defined: 'ln(x)' })` is x > 0. The ends of f's domain are points of the
  chart; with `interval` as well, both apply.
- **An odd power of sine or cosine shows its integral in u.** ∫ sin³x dx went from ∫ (u² - 1) du straight to
  cos³x/3 - cos x; the line u³/3 - u is now a step of its own (`integrate.term-by-term`), before cos x goes back.
- **`full`: "Work out the numbers" works them out.** The numbers of a line are made one where they stand, through a
  product and across a sum (3·(4x³) - 2·1 + 0 is 12x³ - 2; it was 3·4x³ - 2 + 0, the rest left to "Collect like
  terms"), with ·1, + 0 and a first power gone (`workNumbers` in src/cas/inplace.js). When that is the whole of the
  tidying, or only a fraction is left to reduce, it stays one step; a line is never turned into decimals (2⁻¹).
- A limit divided through by x says "by x" (it said "by x^1").
- Removed a scratch file (`_t3.mjs`) that 0.3.5's repository carried; it was never in the published package.

## @mathzetta/inlinemath 0.4.2

The CAS builds (`dist/cas.js`, `cas.external.js`, `inlinemath-cas.global.min.js`,
`inlinemath-cas.external.global.min.js`) carry @mathzetta/cas 0.3.5 — 0.4.1's carried 0.3.1 — so steps shown with
`stepsHTML` read in order and the derivative rules explain themselves in sentences. Nothing else changes; a page that
imports `@mathzetta/inlinemath/cas` from source already uses whatever @mathzetta/cas it installs (any 0.3).

## @mathzetta/cas 0.3.5

What a derivative gives, solved: f′ = 0 and f′ > 0 for the functions a calculus course uses.

- **Steps read in order: a line changes only where its step changes it.** The CAS works in its normal form, which
  sorts terms and factors, and every line of a solution used to come out sorted anew — terms swapping places from one
  line to the next. Now:
  - `diff` differentiates in place, as written: each rule rewrites its own part of the line, in reading order
    (outermost first, left to right), and its leftovers are tidied where they are (d/dx x = 1, ·1, x¹, + 0; at the
    `full` level d/dx x = 1 is a step of its own). d/dx √(x²+1)·ln x starts with the square root, as typed. Then the
    tidying: what is left worked out and collected, the one point where a term may be written its usual way
    (cos(3x)·3 is 3cos(3x)) — terms still keep their places.
  - Every other call's steps keep each line in the order of the one before (`alignLines`): a term or factor a step
    did not touch stays where it was, and what a step made goes where what it replaced was. A step that only
    reordered is dropped. The problem as given is the first line (simplify, expand, factor, cancel, solve,
    integrate): 5 + 2x = 9 - x stays that way round, and ∫ (x + 3cos(3x + 1)) dx is split in that order.
  - `result` and `text` are the normal form as before; the steps' last line is the same answer in the steps' order.
- **The derivative rules explain themselves in sentences** (they read aloud): "A square root differentiates to 1 over
  twice the square root of {u}, times the derivative of {u}" (it was "The derivative of {u}, over twice the square
  root of {u}"); the quotient rule, ln, tan, cot, the inverse and hyperbolic functions, log, root and x^x likewise.
- Arithmetic tidying rules (`fold`, `identity`, `sign`, `collect` in rules/arithmetic.yaml) are tagged `minor`.
- **The three levels of detail mean something now** (`steps: 'brief' | 'normal' | 'full'`).
  - `brief` keeps the steps that carry the idea and folds the rest into them: the product, quotient and chain
    rules and each function's derivative stay; the sum rule, constants, d/dx x = 1, taking a number out of an
    integral, moving terms and splitting into cases go (rules and steps tagged `minor`), and so do tidying and
    known values. It no longer hides identities or factoring (sin² + cos² = 1 was left with no step at all), nor the
    product rule (it hid every step tagged `split`).
  - `full` writes out what the others do in passing: d/dx x = 1 as its own step; a line worked out and collected
    as two (`normal.numbers`, then `normal.collect` — "Multiply out the brackets and collect like terms" when it
    did); and an equation step as the same done to both sides, then each side worked out (`solve.both-subtract`,
    `-add`, `-divide`, `-multiply`, `solve.each-side`): 2x + 3 = 7 → 2x + 3 - 3 = 7 - 3 → 2x = 4 → 2x/2 = 4/2 → x = 2,
    moving one term at a time, inside "… or …" branches too.
  - `normal` hides what is tagged `detail` (nothing in the shipped rules yet). Every level gives the same answer.

- **A shared power with a symbolic exponent is factored out:** `factor('x e^x + e^x')` is e^x·(x + 1) (it was left
  alone), 2^x likewise.
- **A factor that is never 0 is divided away** (any power of a positive number: e^x, 2^(x + 1)), with the step
  `solve.never-zero` ("e^x is never 0, so the rest must be"). x·e^x + e^x = 0 is x = -1 and x²e^(-x) - 2x·e^(-x) = 0
  is x = 0 or 2 (both were "no exact solution"); e^x = 0 has no solution. Inequalities follow: x·e^x + e^x > 0 is x > -1.
- **A polynomial in x^k is solved with u = x^k** (`solve.substitute`): 3x⁴ + 2x² - 1 = 0 (no rational roots: it was
  unsolved), x⁶ - 9x³ + 8 = 0. A quadratic in x^k is substituted before rational roots are tried.
- **a·sin u + b·cos u = 0 is tan u = -b/a** (`solve.sin-cos`): cos x - sin x = 0 is x = π/4, repeating every π.
- **sin u and even powers of cos u together** (or the other way round) are written in one function with
  sin² + cos² = 1 (`solve.pythagorean`): 2cos²x + sin x - 1 = 0, cos²x - sin²x = 0. A trig function of any angle in
  the unknown (sin 2x) can be the u of a substitution.
- **`solve(eq, v, { interval: [lo, hi] })`:** only the answers in it, each repeating answer at every repeat there
  (sin 2x = 1/2 on [0, 2π] has four), with the step `solve.interval`; the result has `interval`. An inequality is
  charted between the two ends, so a trig inequality — on the whole line still unsolved — is solved on an interval:
  cos x - sin x > 0 on [0, 2π] is [0, π/4) ∪ (5π/4, 2π].

## @mathzetta/cas 0.3.4

- **One file for a page: `dist/cas.esm.min.js`** (`npm run build`; about 186 KB, 58 KB gzipped). It holds both
  entries, `@mathzetta/cas` and `@mathzetta/cas/engine`, so a buildless page maps both names to it in its import
  map and makes one request where the sources took about 35. Node and bundlers still get the sources. It is the
  package's `jsdelivr` file.
- **`solve` says how often a trig equation's answers repeat.** cos(2x) = 0 gave x = −π/4 or π/4, and its step said
  "add 2πk for the rest" — true of the angle 2x, not of x, whose answers repeat every π. The result now has
  `periodic` (a sine, cosine or tangent was undone: `solutions` are one period's) and `period` (2π or π over the
  unknown's coefficient; null when the answers do not repeat evenly, as in sin(x²) = 0, or the branches differ).
  The three rules' explanations name the angle ("2x is ±arccos 0, and any whole number of turns more"), and carry
  the tags `period-2pi` / `period-pi`, which is how a rule of your own says the same.

## @mathzetta/cas 0.3.3, mathzetta 1.5.1

More of what a consumer drawing the steps on a board ran into.

### @mathzetta/cas 0.3.3

- **A system's steps are one for each thing done to an equation.** `solveSystem` gave one step for a whole
  elimination ("Use one equation to remove x from the others"); now two equations change places (`system.swap`),
  one is divided by a number (`system.scale`), and a multiple of one is taken from another (`system.subtract`,
  `system.subtract-multiple`, `system.add`, `system.add-multiple`), each a line of the whole system and each naming
  its equations: "Subtract 3/2 times the second equation from the first one: y goes from it." The message
  `system.eliminate` is gone.
- **The trig step says which identity did the work.** `simplify.trig` (the id is unchanged) is worded by one of four
  messages: `simplify.trig.sin-cos` (tan, sec, csc, cot written with sin and cos), `.pythagorean` (sin² + cos² = 1
  changed something), `.expand-double` (a double angle written out) and `.double-angle` (read backward). A rule file
  that rewords `simplify.trig` still rewords all four.
- **`simplify` shows each shorter form it took.** 2x² + 2x(2x + 3) is multiplied out and then factored; only the
  second step was reported, starting from an expression the caller never saw. Its steps are a chain now.
- **The steps of `solve` and `limit` are a chain too.** After "a product is zero when a factor is", each branch's
  steps named only that branch (`x - 3 = 0` → `x = 3`), and a limit worked on a part (the exponent of 1^∞) named
  only the part; now every `from`/`to` is the whole line (`x = 2 or x - 3 = 0` → `x = 2 or x = 3`), `path` says
  which part, an answer that fails its check (`solve.reject`) takes its branch out of the line, and the last `to`
  is the answer. A substitution (e^(2x) − 3e^x + 2 = 0 in u) now has its step back (`solve.back`: "Put e^x back for
  u"), and answers left unworked (x = ln 1) get a closing line. (Inequalities keep their one sign-chart step.)
- d/dx x^x: its explanation said "The derivative of x is 1." twice (the step leaves two dx/dx).
- **One-sided limits through an absolute value:** |x|/x from the left threw "this limit went too deep" (0/0, and
  L'Hôpital's rule gives |x|/x back). From one side, or out at ±∞, the bars come off by the sign of what is inside
  (step `limit.abs`: "x is negative on this side, so |x| is -x").
- **A two-sided limit that does not exist has `left` and `right`:** the limit from each side as a node (∞ and -∞
  too), null for a side with none. They were only in the words of `reason`, as rounded decimals.

### mathzetta 1.5.1

- Speech: an exponent that starts with "the" takes "to the power of": e^(ln 5) is "e to the power of the natural log
  of 5" (it was "e to the the natural log of 5"), x^√2 "x to the power of the square root of 2".

## @mathzetta/cas 0.3.2

Fixes, most of them found by a consumer drawing the steps on a board:

- **A linear substitution keeps its 1/a in the steps.** ∫ e^(2x) dx went to ∫ e^u du, and the ½ only came back with
  x; now it is (∫ e^u du)/2 → e^u/2 → e^(2x)/2. Its explanation says `du = dx` and `du = -dx` for a = ±1.
- **The steps of an integral are a chain.** A strategy's steps (a substitution, by parts, partial fractions …) were
  written for the one integral they worked on; now every `from`/`to` is the whole line, each `from` is the `to`
  before it, and the last `to` is the answer. Such a step's `path` is `null`. A definite integral ends with a
  "work out" step from F(b) − F(a) to the value.
- **`integrate(…, { constant: true })` adds `+ C`** (it added a symbol named `true`); c, then K, when the integrand
  has a C. `integrate(f, { constant: true })`, options second, works (it was read as the variable).
- **Solving:** `x/(x + 1) = 2` (the unknown above and below: multiply by what is below), `x(x − 2) = 3` (multiply
  out; new step `solve.expand`), and the unknown to the first power in several terms with letters or π beside it —
  `a·x + b·x = c`, `2x + πx = 1`, `x·y + x = y` for y (new step `solve.collect`) — all came back unsolved. An answer
  in letters is one canceled fraction (`b·c/(a − c)`).
- **Factoring takes the sign out of what is left:** `x(2x + 3) − x²` is `x(x + 3)` (it was `−x(−x − 3)`, which
  simplify and cancel then showed as `−x²(−2x − 3)`-style answers).
- **One fraction reaches fractions inside:** `cancel` and `simplify` give (x + 1)/(x − 1) for (1 + 1/x)/(1 − 1/x), and
  a top with brackets among its terms is multiplied out when that is shorter ((2x + 3)² − 2x² − 6x over (2x + 3)²).
- **`diff` cancels or multiplies out its answer when that is shorter:** d/dx (2x + 3)/x² is −2(x + 3)/x³ (it was
  (2x² − 2x(2x + 3))/x⁴), d/dx x²(2x + 3) is 6x² + 6x. It does not factor a sum.
- **Integrals:** fractions inside a fraction are canceled first (new step `integrate.cancel`), and a top of at least
  the bottom's degree is divided before anything is multiplied out: ∫ (x + 1)/(x − 1) dx is two lines shorter.

## mathzetta 1.5.0, @mathzetta/inlinemath 0.4.1, @mathzetta/cas 0.3.1

### @mathzetta/cas 0.3.1

- Steps: d/dx x = 1 is never a step of its own. Where the chain rule leaves a dx/dx factor (sin x → cos x · dx/dx),
  it is folded into that step, which goes straight to cos x and says the derivative of x is 1.
- README: limits, inequalities and improper integrals; x^x is differentiated by the CAS's `diff`.

### @mathzetta/inlinemath 0.4.1

- Brackets around one line sit from the baseline, as typed brackets do (0.25em below it to 0.75em above), whatever the
  font's line box; around taller content they still fill it.
- README: CDN pins at `@0.4` (a 0.x range never reaches the next minor version), measured bundle sizes, `limit(…)`
  blocks, and evaluation bars no longer listed as missing.

### mathzetta 1.5.0

- **`away` in filter shaders** (`mathzetta/glsl`'s `filterShader`): how far this pixel is from the selection, in
  pixels — 0 inside it, and everywhere without one. It is read from a frame-sized picture the caller binds as
  `mz_img_away` (red = 1 − min(d, 255)/255, green = 1 − min(d, 1020)/1020, so white — a picture not given — is 0),
  declared only when the expression uses `away`. `FILTER_VALUES` has it, so it is protected like `selected` (and
  is no longer free as a parameter name). qblur makes the picture from the selection.

- **Numbers with a space are one number only in threes** (`1 000`, `12 345 678`): `2 3` is 2·3 and `1 23` is 1·23
  (they were the numbers 23 and 123), `x^2 3` is x²·3 (it was x^23), and `1 3/2` is 1·3/2 (it was 13/2). TeX's own
  `\frac 1 2` still takes its digits; `\sqrt 2 3` is √2·3.
- `toLaTeX` keeps letters of a product apart with a space where three would run into a word and the LaTeX has no
  command (`xd x` for x·d·x, `ra te` for r·a·t·e; TeX draws the space as nothing): `xdx` and `rate` read back as one name.
- docs/how-it-works.md: "When math can be read two ways", checked by test/cases/ambiguity.tsv.

Fixes from a review of the test suite (the tests had hidden them):

Outputs that ran but meant something else, found by checking the table tests' expected values. No change to the postfix.

- **The matrix product in code.** `[[1, 2], [3, 4]] * [[5, 6], [7, 8]]` was written as `*` between two lists: NaN in
  JavaScript, a TypeError in Python, entry by entry in numpy and spreadsheets, and no SQL at all. Now it is the
  product `evaluate` and `calculate` give: JavaScript an inline helper (`JS_HELPERS.times`: matrix times matrix, a list
  as a column or a row, anything else entry by entry), Python and numpy `np.dot` (`np.multiply` between flat lists),
  SymPy `Matrix * Matrix`, spreadsheets `MMULT`, GLSL `mat2 * mat2` (a list of rows is a matrix there, as `bmatrix` is;
  a list of lists that isn't one is refused). SQL refuses it: "No SQL for a matrix product". `=` between lists is entry
  by entry in JavaScript (`JS_HELPERS.same`; `==` only asked if they were the same object) and `np.array_equal` where
  numpy's answer is an array. The reader reads all of them back (`np.dot`, `np.matmul`, `np.multiply`,
  `np.array_equal`, `MMULT`, GLSL's `mat2`…`mat4`); `checkGeneratedPython` allows `np.dot`, `np.multiply`, `np.array_equal`.
- **`===` between literals of two kinds** (`0 === false`, `"1" === 1`) is `false` in every output, as in `evaluate` and
  `calculate`: Python wrote `0 == False` (True), SQLite `0 = FALSE` (true), PostgreSQL refused it. A loose `=` between
  them (`1 == true`, `"" == 0`) is refused by name outside JavaScript ("No Python for = between a number and true or
  false"): only JavaScript's `==` converts, Python's `"1" == 1` is False, PostgreSQL rejects `1 = TRUE`, a spreadsheet's
  `=1=TRUE` is FALSE.
- **`x ∈ ℚ` and `x ∈ ℂ`** are refused by name in JavaScript, Python, numpy and SQL (a double is always a fraction, and
  never complex); they were `ℚ.includes(x)`, `x in ℚ` and `x IN (ℚ)`. SymPy keeps `S.Rationals`.
- **`gcd` of three or more numbers in PostgreSQL** is `GCD(GCD(a, b), c)` (its GCD takes two), and `gcd(a)` is `ABS(a)`.
  SQLite still refuses gcd.
- **GLSL conditions are bools**: a number where a condition goes is "not 0" (`if a then 1` is `(a != 0.0 ? 1.0 : …)`,
  `not a` is `!(a != 0.0)`); `&&` and `||` with a number keep JavaScript's value through two new helpers, `mz_both` and
  `mz_either` (`a & b | c` is `mz_either(mz_both(a, b), c)`), a bool beside a number written `float(…)`. They were
  `(a ? …)` and `(a && b)` on floats, which no GLSL compiler takes.
- **`Math.log10` and `Math.log2` without a call** are log base 10 and 2 of what follows (`Math.log10 5`); they were read
  as `ln(10)` and `ln(2)` (and `Math.log10 5` as ln 105). `3Math.log10` alone is refused. `Math.LN10` stays ln 10.
- **"n is a whole number"** is `n ∈ ℤ ∧ n ≥ 0` (0, 1, 2, …, as US schools use the words), not `n ∈ ℤ`; "is not a whole
  number" is the opposite. What `toSpeech` says for a set ("is in the integers", "is not in the real numbers") now
  reads back as ℤ, ℝ, ℕ, ℚ, ℂ.
- **LaTeX**: the differential of an integral whose variable is guessed is a command for a Greek letter
  (`\mathrm{d}\alpha`, was `\mathrm{d}α`). **MathML**: `-∞` is a minus and ∞ (`<mrow><mo>−</mo><mi>∞</mi></mrow>`),
  not `<mi>-∞</mi>`.
- **Audio speech**: a denominator said with "times" opens a quantity, so 1/(2√x) is "1 over the quantity 2 times the
  square root of x" (it was the same words as (1/2)·√x). The video wording (`toSpeech`) is unchanged.
- **`{{≈ 1/3}}` and `{{~ 1/3}}`** are a third as a decimal (0.333333333333): the places touch the sign (`{{≈3 1/3}}`);
  after a space a number is the question. `calculateBlock('≈ 1/3')` read the 1 as places and threw on `/3`.
- **A binding's bounds are substituted** (common.js `substitute`): `[\sum_{x=1}^{x} x]_0^2` is 3 in JavaScript and
  Python too (they wrote `x` for both upper bounds: 0), and `[\int_0^x x\,dx]_0^2` puts 2 and 0 in the upper bound.
  The body and the bound name keep their own x, as before; lim's point, d/dx at x = a and `{x ∈ S | P}`'s S get the value.
- **`x \int_0^1 x\,dx`** is x times the integral: the squeeze phase keeps a space between a name and a command, so
  the text is no longer `xint(…)`, read as ξ·n·t. (`x \cdot y` cleans to `x * y`; same postfix.)
- **`f^{(10)}(x)` and up** are the tenth derivative and on, as `f^{(4)}`…`f^{(9)}` were: f with n primes (`\:f′′′′′′′′′′`,
  spoken "f 10 prime of x"), for any whole n up to 100; more is refused. They were the power f¹⁰ times x.
- **`isNumeric`** (and the tree's number leaves) take only numbers: `'.'`, `'-.'`, `'1.2.3'` are not (`1.`, `.5`,
  `-3`, `1.333..` are). `fromPostfix(['.'])` is a name, then refused by the code outputs.
- **Names that are no names are refused in JavaScript and Python** (all four flavors): a custom function or name
  from a postfix array, `['x', '1', '\\:a);b(']`, was pasted as `a);b((x)`. "No JavaScript for the name …".
- **`toUnified([])`** has `latex` and `exp` `''`, as `toLaTeX([])` and `toText([])` (they were `'[empty]'`).
- **SQL membership of a column or expression gives JavaScript's answer for NULL**: `team in {"NYA", "BOS"}` is
  `("team" IN ('NYA', 'BOS')) IS TRUE` and `∉` `… IS NOT TRUE`, so a missing team is in no set (it was NULL, and
  `NOT IN` NULL too). A literal on the left keeps the plain `IN`.
- **`calculate` refuses a polynomial power with too many terms before working it out**: `(a+b+c+d+e+f)^40`
  (1,221,759 terms) took 3.3 s to reach the 5000-term limit; the count is estimated first (C(n+k−1, k), or each
  unknown's span of powers). `(x+1)^20`, `(a+b)^10`, `(1+x+…+x⁹)^10` stay exact.
- **`1 = true` is true in `calculate` too**, as in `evaluate` and JavaScript's `==` (loose `=` takes true and false
  as 1 and 0 beside a number); `===` keeps them apart. It was false in `calculate` alone.
- **types**: `convert()`'s format takes `'excel'` and `'sheets'`, as the code does.
- Tests by subject: the unit tests are one file each for reading, the tree, evaluate, calculate, display, speech, code,
  GLSL, formulas, security, agreement, round trips and operators (the review and fixes suites split by subject; shared
  helpers in test/helpers.js); the table tests add code-spellings.tsv and english.tsv (from reading.tsv), take
  functions-and-sets.tsv into every-output.tsv and the precedence rows into precedence.tsv. The operator sweep checks the
  names each output calls (it was a second sweep in agreement.test.js). Exact duplicates were dropped.
- Tests: a formula table's number is compared to the decimals it is written with (it was within 0.01 of anything, so
  5.932 passed for √35.2 = 5.93296), true / false / null only to themselves (Number() made them 0 and 1), and a row
  with more cells than its header fails.

## mathzetta 1.4.0

Text search in formulas over table columns.

- **`"ab" in name`** (or `"ab" ∈ name`, `contains(name, "ab")`): is the text somewhere in the value?
  **`startswith(name, "ab")`**: does the value start with it? Both ignore the case of the letters A to Z, and
  only those, so JavaScript and SQLite give the same answer for every text; nothing in the text is a pattern
  (`%`, `_`, `*`, `?` are themselves); a number is read by its digits and a missing value is empty text. `∉` and
  `not` give the opposite. `=` and membership in a written set (`team in {"NYA", "BOS"}`) are exact, as before.
- Written by `strToFunction` / `toJavaScript` (two inline helpers, which `checkGeneratedJs` knows and the parser
  reads back), `strToSQL` / `toSQL` (`INSTR(LOWER(…), LOWER(…))` in SQLite, `STRPOS` in PostgreSQL, whose
  `LOWER` folds what its locale says), `toExcel` (`FIND` and `LEFT` over `LOWER`: no wildcards) and `toPython`
  (inline helpers, below). SymPy and GLSL refuse text, as before; the other outputs show them as written.
- **Membership in a column is a text search.** In the formula functions (`strToFunction`, `strToSQL`, `strToExcel`)
  a column holds one value, never a list, so `team in name` and `contains(name, team)` with both columns search the
  text, as `"ab" in name` does (it was `name.includes(team)`, case-sensitive, and `team IN (name)`, exact: the
  table's backends disagreed). A quoted text on the right (`team in "NYA BOS"`) is a text search everywhere, and
  `evaluate` searches a name whose value in the scope is a text. Outside the formula functions a name may be a
  list, so `toJavaScript('team in name')` still tests membership.
- **A root whose index is only known as it runs** (`root(n, x)`, n a column or a variable, or a negative odd number)
  is real for an odd index in every output, as `evaluate` takes it: `root(n, x)` with n = 3, x = −8 is −2 in
  JavaScript (the `root` helper checks the index), Python and numpy, SQL, spreadsheets and GLSL (a new `mz_root`
  helper, also used for constant odd indexes past 3, where `pow` is undefined below 0). It was `x^(1/n)`: NaN.
- No new operator and no change to the postfix: `"ab" name ∈` and `name "ab" 2 \:startswith` are what these
  inputs already parsed to (docs/postfix.md). `startswith` is no longer reported among a formula's unknown names.
- `evaluate` and `calculate` give the same answers as the code (`"ab" in "CAB"` is true, `startswith("Abc", "ab")`
  too; a list in the scope is still searched for a member); test/unit/agreement.test.js holds all of them to one answer.
- Python and numpy write two inline helpers (in `js-helpers.js`, beside JavaScript's) that fold A to Z only, as
  JavaScript and SQLite do, read `None` and NaN as empty text and a whole float by its digits (62.0 is "62");
  numpy's work element by element (`np.vectorize`), and a numpy function keeps a searched parameter as text.
  `checkGeneratedPython` (so `toPythonFunction`) knows them as exact text, as `checkGeneratedJs` knows JavaScript's;
  nothing inside them (`.lower`, `.join`, a lambda's default) is allowed anywhere else. The parser reads the
  JavaScript, Python and numpy helpers back (they hold no string literal: JavaScript's empty text is `String()`).
- SQL: a missing searched text (a NULL column in `startswith(name, prefix)`) is empty text too, so the answer is
  never NULL. A spreadsheet's `startswith` is bracketed, so it nests in a larger formula.
- **Behavior change:** `"ab" in name` used to compile to JavaScript's `name.includes("ab")` (which told the
  case of letters apart) and to SQL's `'ab' IN ("name")` (equality).

## mathzetta 1.3.0, @mathzetta/inlinemath 0.4.0, @mathzetta/cas 0.3.0

Calculus II notation that was misread or refused (a survey of precalculus through Calculus II inputs).

### mathzetta

- **New operators** (docs/postfix.md): `arcsec`, `arccsc`, `arccot` (values of arccot from 0 to π), and `evaluated`,
  an evaluation bar: `F x a b evaluated` is F at x = b minus F at x = a. Every output has them; code writes
  `acos(1/x)`, `asin(1/x)`, `π/2 − atan(x)` and the difference with the limits put in.
- **Read now:** `\sec^{-1} x`, `\csc^{-1}`, `\cot^{-1}` (1.2 read them as 1/sec x), `arcsec(x)`, `asec(x)`;
  evaluation bars `\left[F\right]_a^b`, `\left.F\right|_a^b`, `F\Big|_a^b` (any size), `_{x=a}^{x=b}`,
  `evaluated(F, a, b)`; degrees `30^\circ`, `30^{\circ}`, `\degree`, with a value in `evaluate` and `calculate`
  (`sin(30°)` is 1/2); `\big`, `\Big`, `\bigg`, `\Bigg`; `\cdots`, `\ldots`, `...` as ⋯ (code refuses it by
  name); the empty set `\emptyset`, `\varnothing`, `∅`, `\{\}`; `_5C_2`, `{}_nC_r`, `_nP_r`; `f^{(4)}(x)` as
  f′′′′(x); repeating decimals `0.1\overline{6}`; `(f \circ g)(x)`; `cases` rows with a comma before the
  condition; a brace of equations as a system (all hold).
- **Misreads fixed:** a name, a space and a number are two factors (`n 3^n` was a name `n3`).
- **`calculate` does complex numbers and polynomials.** `i` is the imaginary unit (unless the scope or a ∑ gives
  it a value): `(3 + 2i)(1 - i)` is `5 - i` (value `{ re: 5, im: -1 }`), `e^{i\pi} + 1 = 0` is true, `|3 + 4i|` is 5;
  with an i in the input or `{ complex: true }`, `\sqrt{-4}` is `2*i` and `\ln(-1)` is `pi*i` (odd roots of
  negatives stay real). Unknowns that are only added, multiplied, raised to whole powers or divided exactly stay
  as a polynomial: `(x+1)^2` is `x^2 + 2*x + 1`, `(x^2-1)/(x-1)` is `x + 1`, a determinant of letters is
  `a*d - b*c`, `(x+1)^2 = x^2 + 2x + 1` is true. **Behavior change:** `calculate('x + 1')` returns `x + 1`
  where it threw "no value for 'x'"; anything that needs a value (`sin x`, `x < 3`, `x^2 = 4`) still throws that.
- **More notation:** differentials `dy = f'(x)\,dx`, `du = 2x\,dx`, `r\,d\theta`, `\mathrm{d}x` as one quantity each
  (written `\mathrm{d}x`, with a thin space before it); `arcsine(x)`, `sine(x)`, `cotangent x` (`arcsine(x)` was
  arcsin times e); `x = t^2, y = t^3` (equations side by side: each holds); new operators `\implies` and `\iff`
  (`\Rightarrow`, `⇒`, `\iff`, `\Leftrightarrow`) and `setbuilder` (`\{x \mid x > 2\}`, `\{x \in \mathbb{R} : P\}`;
  `y ∈ {x | P}` is P with y for x in every output).
- **Values:** a repeating decimal keeps its value in every code output (`0.33..` was written `0.33`) and in
  `evaluate` (it was NaN); `calculate` takes a sample that underflows to 0 as 0 inside limits and integrals
  (`\lim_{x\to-\infty} e^x` is 0, ∫ e^(−x²) over ℝ is √π; both were "too small to calculate").
- LaTeX writes `30^{\circ}`, `\cdots` and `0.1\overline{6}`; the GLSL reader reads `radians(x)` and `degrees(x)`.

### @mathzetta/cas

- `arcsec`, `arccsc`, `arccot` and `evaluated` in the operator table; derivative rules and approximations for the
  three inverses.
- **Integration:** u-substitution (∫ f(g)·g′: `x e^(x^2)`, `ln(x)/x`, `x/(x^2 + 1)`, `sin x cos x`); partial
  fractions with an irreducible quadratic, by completing the square (`1/(x^2 + 4)`, `(x + 3)/(x^2 + 2x + 5)`,
  `1/(x(x^2 + 1))`); odd powers of sin and cos; secⁿ and cscⁿ by reduction; `sec`, `csc`, `cot`, `sec·tan`,
  `csc·cot` in the table; `e^(ax) sin(bx)` (by parts twice); `sin A cos B` (product to sum); `√(c − kx²)` and
  `1/√(c − kx²)` (a trig substitution); `arctan x` and `arcsin x` alone by parts. Each new method has a step.
  `npm run check:sympy` covers the new integrals (142/142 agree).
- **Inequalities:** `solve` takes `<`, `>`, `≤`, `≥` and chains (`-1 < 2x + 1 < 5`) by a sign chart, with roots,
  logs, fractions and absolute values; the answer as conditions (`x < -2 or x > 2`) and as `intervals`
  (`(-∞, -2) ∪ (2, ∞)`), with `pieces` for code. Trig inequalities are left unsolved.
- `solve('1/x = 0')` says "no solution" (it crashed).
- **Limits:** `cas.limit(…)`, from a written `\lim_{x \to a} f` (one-sided `a^+`, `a^-`) or `limit(f, 'x', a, { side })`:
  substitution where continuous; for 0/0, ∞/∞, 0·∞, ∞ − ∞, 1^∞, 0^0 and ∞^0, cancelling, leading terms, dividing by the
  highest power, the conjugate of a root, one fraction, e^(g·ln f) and L'Hôpital's rule, each a step; ±∞ by the
  sign on each side; "does not exist" with the reason (sides that differ, swinging); the squeeze theorem for a
  bounded factor. Every answer is checked against numbers near the point and refused rather than given wrong.
  28 limits in `npm run check:sympy` (170/170 agree).
- **Trigonometric identities in `simplify`:** a trig shape (everything in sin and cos, sin² + cos² = 1 used either
  way or not at all, canceled, the double angles both ways, tan/sec/csc/cot named) kept when shorter:
  `tan x cos x → sin x`, `sec²x − tan²x → 1`, `sin 2x/(2 sin x) → cos x`, `sin⁴x − cos⁴x → −cos 2x`,
  `sin x/(1 + cos x) + (1 + cos x)/sin x → 2 csc x`, `cos 2x/(cos x − sin x) → cos x + sin x`; rules for shifts by π/2
  and π and the cofunctions, the angle sums read backward (`sin x cos y + cos x sin y → sin(x + y)`), exact values at
  π/12 and π/8, and sin(arccos x) and the other right-triangle compositions (`sin(2 arcsin x) → 2x√(1 − x²)`).
  `equivalent` proves such identities exactly. 22 identities in `npm run check:sympy` (192/192 agree).
- **Improper integrals:** an integral to ±∞ takes the antiderivative's limit at that end
  (`\int_1^{\infty} 1/x^2 dx = 1`, `\int_{-\infty}^{\infty} 1/(1+x^2) dx = π`), and diverges when it is infinite or has none.
- Before release (a review): a limit from a side where the function has no real values does not exist (`ln x` and
  `√x` from the left of 0, and so two-sided; both gave an answer); `log_b` keeps its base (`\log_{1/2} x → -∞`,
  `\log_{10}(100 sin x/x) → 2`); a letter of unknown sign is refused (`a·x` at ∞ gave an empty answer); 2^∞, (1/2)^∞,
  0^∞ and ∞^c are answered directly, and only 1^∞, 0^0 and ∞^0 are called indeterminate; `(1 + x)^(1/x)` at 0 is e
  (it said "does not exist"); `limit` runs in complex mode; a limit inside an expression returns `exists`, and an
  infinite one there is refused (`∞ + 1`). Inequalities: chains of any length, test points written without an
  exponent (`ln x < 100`, `x(x − 10⁻⁷) < 0` gave no solution), no snapping of small values to 0, and where arcsin,
  arccos, arctanh, arcsec, arccsc, arccosh, a log's base and fractional powers start to have values. `sin^41 x`
  integrates at once (it took 4 s and failed), up to degree 100; an improper integral from ∞ down to a finite end
  nears that end from inside.

### mathzetta (more)

- `\lim_{x \to \pi/2^-}`: the side marker belongs to the whole point (it was read as π/(2^-)).
- The CAS call words (`simplify`, `expand`, `factor`, `cancel`, `diff`, `integrate`, `solve`, `approx`, `limit`) are
  read whole next to LaTeX: `\frac{1}{2} + diff(x^3, x)` was d·i·f·f(…).
- Before release (a review): evaluation bars written without LaTeX (`[x^2]_0^1` was x^(2_0^1)) or with a Greek
  variable (`[\sin\theta]_{\theta=0}^{\theta=\pi}`); a differential ends a bare function's argument
  (`du = \cos x\,dx` is cos(x)·dx, not cos(x·dx)); a ternary in braces (`{x > 0 ? 1 : 0}`) is not set-builder;
  Python writes the empty set `set()` (`{}` is a dict) and reads it back; `calculate` takes a complex power whose
  exact value would pass 20,000 bits in polar form (`(3/5 + 4/5 i)^100000` took 3 s); `getSupportedOperations()`
  puts every operator in a group (new groups `sets` and `matrices`).

### @mathzetta/inlinemath

- CAS blocks read calls with LaTeX in them (`{{simplify(\sec^2 x - \tan^2 x)}}`): the call names are kept whole.
- Scope values reach CAS blocks, except the variable a call works in: with `a = 2`, `{{diff(x^3, x = a)}}` is 12
  (it was 3a²) and `{{solve(x^2 = a, x)}}` is x = ±√2, while with `x = 2` the x of `{{diff(x^3, x)}}` stays a variable.
- CAS blocks work out limits (`{{\lim_{x \to 0} \frac{\sin x}{x}}}`, `{{limit(f, x, a)}}`): a number, ∞, or "does not exist";
  one-sided as `{{limit(1/x, x, 0, right)}}` (or `left`, `r`, `l`) or `{{limit(1/x, x -> 0^+)}}`.
- Draws evaluation bars (`[F]` with both limits), the empty set as ∅, a repeating decimal with a bar over its
  block, and the new inverses (as sec⁻¹ with `inverseTrig: 'power'`).

## mathzetta 1.2.0, @mathzetta/inlinemath 0.3.0, @mathzetta/cas 0.2.0

### Changes in behavior

These change what an existing call returns:

- **Derivatives at a point.** `der(f, x = a)` is the derivative at a point (postfix `f x a = der`). It is read from
  `der(f, x = a)`, `der(f, x = a, n)` and `\left.\frac{d}{dx} f\right|_{x=a}`, and drawn with an evaluation bar.
  `calculate` works out a plain `der(f, x)` only where an enclosing ∫, ∑, lim or d/dx varies x. A value the
  caller gives x makes x a constant, so `calculate('der(x^2, x)', { x: 3 })` (6 in 1.1) now throws "a derivative
  needs a point". Write `calculate('der(x^2, x = 3)')` instead.
- **No output calls a function its language lacks.** JavaScript, numeric Python, PostgreSQL and GLSL now refuse
  derivatives, limits, integrals (and in SQL and GLSL, set union and intersection) with an error naming what is
  missing. In 1.1 they wrote calls such as `derivative(…)`, which don't exist. The SymPy flavor still has all of them.
- **One meaning in every output.** `mod` takes the divisor's sign (-7 mod 3 is 2) and `round` takes a half away
  from zero in every language. JavaScript, SQL and Python are written to match, so their results differ from 1.1
  for negative numbers.
- **PostgreSQL strings are in single quotes.** `"Bob"` was an identifier there.
- **A conditional after `=` is a definition.** `f(x) = x < 0 ? x^2 : 2x` reads as `f(x) = (x < 0 ? x^2 : 2x)`, no
  brackets needed: when what follows an `=` is true or false and a `?` comes after it, the conditional is the
  right side. A test is unchanged (`x = 1 ? a : b`, `Status = "Active" ? Value : 0`), and so is anything bracketed
  (`(y = x > 0) ? 1 : 2`). In 1.1 the first form compared f(x) with `x < 0`.
- **A numeric answer shows only the digits it knows.** `calculate('int(abs(x), x, -1, 2)')` is `2.5`, not `2.49999985339`.
- **`2^-3^2` is 2^(-(3^2)).** A minus before a number in an exponent takes the power that follows, as it already
  did for a name (`2^-x^2`): 1/512, where 1.1 read `2^((-3)^2)`, 512. `2^-3`, `x^-1/2` and `10^-2.5` are unchanged.
- **`x (mod n)` alone is `x mod n` in code.** JavaScript and SQL wrote their own remainder for it (`-7 (mod 8)` was
  -7); now it takes the divisor's sign there too, as `evaluate` and `calculate` always did. A congruence
  (`a ≡ b (mod n)`) is unchanged.
- **GLSL refuses text.** A quoted string was written into the shader as it stood; now it is "No GLSL for text".
- **PostgreSQL `mean`** divides by `3.0`, not `3`: `mean(1, 2)` was 1.
- **The code checkers are stricter.** `checkGeneratedJs` with `keywords: false` (what `createRowEvaluator` uses)
  refuses assignments (`=`, `+=`, `++` …), and no code may assign to a member (`Math.abs = …`).
  `checkGeneratedPython` refuses text in SymPy code other than a limit's `"+"`/`"-"` (SymPy evaluates strings),
  a called `sympy.S`, and a lambda or generator that binds the name of a Python built-in. None of this is code
  the renderers write; it matters to callers who check code that came from somewhere else.
- **Mixed numbers.** A whole number with a proper fraction right after it is their sum: `1½`, `2 ¾`, `1 1/2`,
  `3\frac{1}{4}` (1.1 read a product, and `1 1/2` as 11/2). An improper fraction (`2\frac{3}{2}`), a fraction with
  no number on top (`2\frac{x}{3}`), and anything after `^`, `_` or a name stay products; `1 000` and `1 234/567`
  still group digits. LaTeX output already wrote the product as `2 \cdot \frac{1}{3}`.
- **Small characters are one script.** `x₁` is `x_1` and `x₁₂` is `x_{12}` (1.1: x times a name `₁`); `x¹²` is
  `x^{12}` (1.1: `(x^1)^2`), `2⁻ⁿ` is `2^{-n}`. One small character reads as before (`x²`, `x⁻¹`).
- **`1e5` is 1·10⁵**, like `1e+5` and `1e-9` (1.1: 1 times a name `e5`). `2e`, `2e^3` and the name `e5` are unchanged.
- **`\sqrt` without braces** takes one letter, number or command, as TeX does: `\sqrt x`, `\sqrt 2`, `\sqrt\pi`,
  `\sqrt\frac{1}{2}`; `\sqrt 2x` is √2 · x (the plain word still reads on: `sqrt 2x` is √(2x)). 1.1 read a
  name called `\sqrt`.
- **One letter set upright is that letter:** `\mathrm{e}^x`, `\operatorname{f}(x)` (1.1: a function called `mathrm`).
  `\cfrac` is a fraction. `\int dx` is ∫ 1 dx (it was refused).
- **American spelling.** The GLSL constants are `NEIGHBORHOOD`, `COLOR_SPACES` and `COLOR_FUNCTIONS`. The 1.1
  names `NEIGHBOURHOOD`, `COLOUR_SPACES` and `COLOUR_FUNCTIONS` still work (the same arrays) but are deprecated.
  Error messages and docs say "color" and "math". The build flavors keep their file names (`mathzetta.maths.min.js`).

### Fixes

- Nothing runs for long (found in a second review before this release):
  - `log(8,2` with its bracket still open doubled the text until memory ran out (a 12-character input could end
    the process); it is an ordinary error now.
  - A definition of a conditional nested in another (`a=(a=(…)<2?3:4)<2?3:4`) was read twice per level: 24 levels
    took 9 seconds. Read once.
  - `(lambda x: x+x+…)(…)` nested six deep grew to a gigabyte; it stops at 100,000 characters like the other
    rewrites.
  - A `blocks` handler whose answer holds `{{…}}` was asked again for ever.
  - Every code output wrote some operands two to four times before choosing a rule, so `x/y/y/…` in SymPy,
    `x mod y mod y …` in JavaScript and nested `ceil(` in Excel doubled at each level (25 levels: 10 seconds).
    Each node is now written once.
  - `calculate` charges factorials, `perm`, `comb` and matrix products to its step budget: a sum of a thousand
    `0*20000!` ran for half a minute (and so did `parse` on a `{{…}}` block holding it), `identity(100)^(2^300)`
    for 16 seconds. `evaluate` charges matrix products too.
- `strToFunction` answers `{ success: false }` for a limit, derivative or integral instead of throwing.
- `calculate`: a root of a number past the largest double has its value (`root(12, 3^2000 + 2)` was ∞, and its
  reciprocal NaN); the reciprocal of a root with a large radicand is a number instead of 75 ms of exact work.
- `evaluate`: a sum or product whose index is past 2⁵³ is refused at once (it spun until the step budget ran out).
- Types: `derivativeOrder` returns `at`, `filterPictureCalls` takes `{ whole }`, `ParseOptions` has `maxLength`.
- Output size: round, odd roots and mod write an expression once (a JavaScript helper, or a Python
  `lambda`), so nesting no longer doubles the code at each level, and `x mod random()` draws one number.
- One-argument `max`/`min` keep their brackets in Python, SQLite, Excel and GLSL: `max(a + b) * 2` was `a + b * 2`.
- Plain Python `round` and `fixed` pass NaN and ±∞ through instead of raising.
- Python and numpy bracket a comparison inside another: `y = (x > 0)` is `y == (x > 0)`, which Python would
  otherwise chain as `(y == x) and (x > 0)`. A chain written as one (`3 < x < 7`) stays one.
- `§` inside a quoted string is text again (`name = "§3"`). Outside strings it is still refused.
- `strToSQL` and `strToExcel` take percentages (`50% * a`) as numbers, as `toSQL` writes them.
- Python and SymPy set operations take a number as a set of one: `{1,2} ∪ 3`.
- `calculate` of a tiny negative fraction (`-1/10^400`) is a tiny negative number, not `-1.09e-301`.
- From the review on 2026-11-11: security holes in the code checkers (comments, prefixed strings), escaping in
  LaTeX and MathML, cases that took far too long (§ loops, `(mod` and `%` chains), and a plain-English phase that
  runs only when needed (parsing is about 6× faster).

### Inline Math 0.3.0

- Needs mathzetta 1.2 (its peer range is `^1.2.0`): it draws the point form of derivatives.
- Greek letters in the TeX style: an "Inline Math Greek" font cut from New Computer Modern, fetched only
  where Greek appears.
- Accents placed by measurement. `·` and `×` are drawn as typed. Equations joined by "or" or "and" are read in words.
- Markdown fixes: links containing code, nested emphasis, entities, list starts, indented code blocks.
- View fixes: `on()` unsubscribes, `destroy()`, and one live region per view.

- Markdown from a reader can't stall or crash the page: a heading line with a long run of spaces took cubic time
  (4,000 spaces: 20 seconds), a line of 2,400 `>` or 1,300 `- ` overflowed the stack (nesting now stops at 100
  levels; the rest is a paragraph), and long runs of unclosed `\(`, `[` or `![` were quadratic.
- Headings: `# a#` keeps its `#` (a closing run of #s needs a space before it).
- `view.set()` with something that can't be drawn leaves the view as it was (its tree had already changed).
- The `attributes` hook: a `class` value is escaped, and a key that isn't an attribute name is left out.

### MathZetta CAS 0.2.0

- `der(f, x = a)` is worked out as it is read; `diff()` refuses a point as its variable.
