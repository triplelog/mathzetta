# MathZetta CAS (@mathzetta/cas) — a small computer algebra system

Simplify, expand, factor, cancel, differentiate, integrate, take limits, solve
(one unknown, inequalities, or systems, linear and not), substitute, check
equivalence, and approximate to any number of digits — exactly, with steps, and
with what it knows about functions kept in YAML rules anyone can change.

```js
import { createCAS } from '@mathzetta/cas';
import { parse } from 'mathzetta';                  // optional: read ordinary math

const cas = createCAS({ read: (text) => parse(text) });
cas.simplify('sin(x)^2 + cos(x)^2 + sin(7pi/6)').text   // '1/2'
cas.diff('x^2 sin(3x)', 'x').text                       // '3x^2·cos(3x) + 2x·sin(3x)'
cas.integrate('x e^x', 'x').text                        // 'x·e^x - e^x'
cas.integrate('\\int_0^1 x^2 dx').text                  // '1/3'
cas.solve('sqrt(x + 1) = x - 1', 'x').text              // 'x = 3'  (x = 0 is checked and dropped)
cas.factor('x^4 - 16').text                             // '(x - 2)·(x + 2)·(x^2 + 4)'
cas.solveSystem(['x + y = 3', 'x - y = 1']).text        // 'x = 2, y = 1'
cas.solveSystem(['y = x^2', 'y = x + 2']).text          // 'x = -1, y = 1 or x = 2, y = 4'
cas.implicit('x^2 + y^2 = 25').text                     // 'dy/dx = -x/y'
cas.approximate('e^(pi sqrt(163))', { digits: 30 }).text // '262537412640768743.999999999999'
```

Without `read`, strings are MathZetta postfix (`'x 2 ^ 3 *'`); token arrays and
MathZetta CAS nodes work too. In Inline Math, `@mathzetta/inlinemath/cas` wires this up for you:
`{{solve(x^2 = 4, x)}}` in drawn math, and step lists drawn as math
([inlinemath.com/cas](https://inlinemath.com/cas) is a playground).

## Calls

Every call but the last ones in the table (`equivalent`, `approximate`, `normal`) returns `{ result, text, steps }`
(`result` a MathZetta CAS node, `text` written by `format`), and takes `{ steps, approximate }` (below).

| call | gives |
| --- | --- |
| `simplify(x)` | the normal form, then the simplify rules to a fixed point; then the shortest of a few shapes: canceled, multiplied out, factored, rewritten with the trig identities, with its roots, logs, exponentials or factorials put together (see below) |
| `expand(x)`, `factor(x)`, `cancel(x)` | multiplied out; factored over the rationals, in one letter or several, and as a polynomial in e^x, sin x … (e^(2x) − 1); one fraction with common factors canceled |
| `diff(x, v, { order })` | the differentiate rules (rules/calculus.yaml + rules/cas/derivatives.yaml), then the simplify rules; the answer is canceled or multiplied out when that is shorter (never factored: x²·cos x + 2x·sin x stays) |
| `integrate(x, v, { from, to, constant })` | the antiderivative, by the rules and then the methods listed below. `from`/`to` (or an `int` with limits) gives F(b) − F(a), refused when the integrand has no value somewhere between the limits; where it has none at a limit, F's own limit there, from inside, decides: a number, or the integral diverges. An absolute value is split where it changes its sign, and an antiderivative that jumps between the limits (tan(x/2) at π) is taken in pieces. `{ constant: true }` adds `+ C` (`{ constant: 'k' }` names it); `integrate(x, options)` works too |
| `solve(eq, v)` | `{ solutions, result, text, steps, complete, unsolved, always, periodic, period }` — see below (`complete` is false when there may be more solutions than those listed; a trig equation's `solutions` are those of one period: cos(2x) = 0 gives −π/4 and π/4 with `period` π, so every answer is one of them plus a whole multiple of π; answers that come back by different periods are listed over one they share — sin x·cos 2x = 0 is −π/4, 0 and π/4 every π; `period` is null, with `periodic` true, when there are more answers but no such period, as for (x − 1)·sin x = 0; `solve(eq, v, { interval: ['0', '2pi'] })` lists every answer in the interval instead, and charts an inequality — a trig one too — between its ends; `{ defined: f }` keeps an inequality to where `f` has a real value); an inequality (`<` `>` `≤` `≥`, or a chain `-1 < 2x + 1 < 5`) gives `{ pieces, intervals, text }`: `'x < -2 or x > 2'`, `'(-∞, -2) ∪ (2, ∞)'` |
| `diff(x, v, { dependent })` | with letters that are functions of v: their derivatives stay in the answer — `diff('x y^2', 'x', { dependent: ['y'] })` is 2xy·(dy/dx) + y² (without it y is a constant, and the answer y²) |
| `implicit(eq, { variable, dependent, for })` | implicit differentiation: both sides differentiated, then solved for a derivative: `{ result, derivative, differentiated, variable, dependent, for, text, steps }` — see below |
| `solveSystem(eqs, vars)` | equations in several unknowns: `{ solution, solutions, status, text, steps }`. `solutions` has every one, each `{ x, y }`; `solution` is the only one, or null; `status` is `'one'`, `'several'`, `'none'` or `'many'` (infinitely many) — see below |
| `limit(x, v, to, { side })` | the limit as v → to (a number, `\\infty`, `-\\infty`; or a written `\\lim_{x \\to a} …`, one-sided `a^+`): a number, `∞`, `-∞`, or `does not exist` (`exists: false`, `reason`) — see below |
| `substitute(x, { x: 2, y: 'z + 1' })` | put values in, simplify |
| `equivalent(a, b)` | `{ equal, how: 'exact' \| 'numeric' }`: `'exact'` is a proof, `'numeric'` a comparison at sample points |
| `approximate(x, { digits, scope })` | `{ result, text, number, exact }`: a decimal to `digits` significant figures (15; any number); `exact` only when it is the value itself, proven |
| `rewrite(x, mode)` | one mode's rules only: `'expand-log'`, `'combine-log'`, or a mode of your own |
| `normal(x)` | the normal form alone |

**Integrating**, in order: the integrate rules (rules/cas/integrals.yaml); then, when no rule fits, simpler ways to
write the integrand (one canceled fraction, a polynomial division, multiplied out, a number taken out), a linear
substitution, and

- partial fractions, with linear and quadratic factors, repeated or with roots in them (x² − 2), and x⁴ + 1
- powers and products of the trig functions: an odd power of sin or cos (a substitution), even ones (power reduction),
  tan and sec powers, reduction formulas for secⁿ and cscⁿ, sin A cos B (product to sum)
- √(a − bx²), √(a + bx²), √(bx² − a), and √ of any quadratic (its square completed): x = sin θ, tan θ, sec θ
- fractions in e^x (u = e^x), √x or ∛(2x + 1) (u is the root), sin x and cos x (t = tan(x/2)), 1/(1 + cos x) (the
  conjugate), sin(ln x)
- u-substitution, ∫ f(g)·g′: x e^(x²), ln x / x; and by parts: p·e^x, p·sin x, p·ln x, ln²x, arctan x, eᵃˣ·sin bx

What the last three groups and partial fractions find is differentiated and compared with the integrand, as numbers,
before it is given. An integral no method fits is refused (a CasError) within about three seconds.

```js
cas.integrate('sin(x)^2 cos(x)^2', 'x').text          // 'x/8 - sin(4x)/32'
cas.integrate('1/(x (x + 1)^2)', 'x').text            // '-ln(|x + 1|) + ln(|x|) + 1/(x + 1)'
cas.integrate('1/(1 + e^x)', 'x').text                // 'x - ln(|e^x + 1|)'
cas.integrate('|x - 1|', 'x', { from: 0, to: 3 }).text // '5/2'
```

**Solving**, in order: move the terms with the unknown left; one term left →
divide by its constant factors, then undo its outer function with an isolate
rule (rules/cas/solve.yaml) and repeat; several terms → a polynomial (factor
over the rationals, the quadratic formula, a quadratic in x² + px), a product equal to 0, a fraction
(clear the denominator), one root among polynomial terms (isolate and undo it),
or a polynomial in e^x, sin x, ln x … (substitute); letters beside the unknown are
collected (a·x + b·x = c → x·(a + b) = c), x/(x + 1) = 2 is multiplied by what is
below, and x(x − 2) = 3 is multiplied out. What is left is written another way (src/cas/equations.js):

- exponentials: powers of one number have equal exponents (2^(3x) = 4^(x + 1)), several become powers of one
  (4^x − 2^x = 2, a quadratic in 2^x), and different bases take logarithms (3^x = 5^(x + 1))
- logarithms put together in one (ln x + ln(x − 1) = ln 6), different bases changed to one
- roots: one alone on its side, both sides squared, again if one is left; a polynomial in x^(1/3)
- absolute values: |A| = |B|, or the line cut where each one turns, |x − 1| + |x + 2| = 5
- trig equations brought to one angle and one function: sin 2x = cos x, cos 2x + 3 sin x = 2, sin 3x = sin x,
  sin x + cos x = 1, sec² x = tan x + 1

Every answer is checked in
the original equation, and one that doesn't fit is dropped with a step saying
why; an answer that repeats is checked at its repeats too, so (1 − cos x)/x = 0
gives 2π, not the 0 it has no value at. Trigonometric equations give the
solutions in one turn, and the explanation says to add 2πk.

```js
cas.solve('4^x - 2^x = 2').text                       // 'x = 1'
cas.solve('sqrt(x + 5) + sqrt(x) = 5').text           // 'x = 4'
cas.solve('2^x = 3^(x - 1)').text                     // 'x = ln(3)/ln(3/2)'
cas.solve('sin(2x) = cos(x)', 'x', { interval: ['0', 'pi'] }).text   // 'x = π/6 or x = π/2 or x = 5π/6'
```

**When there is no exact method**, `{ approximate: true }` (or a number of digits) gives decimals. The real roots of a
polynomial with number coefficients are counted (Sturm's theorem), so all of them are there, and `complete` is true.
Any other equation (x = cos x) is searched: the sign of one side minus the other is followed
from −400 to 400, so roots close together, or where the sides only touch, or further out, can be missed.
**`complete: false` says so**: these are solutions, and there may be more. It is false too when a part of the
equation is left in `unsolved`.

```js
cas.solve('x^5 - x - 1 = 0', 'x')                                  // unsolved: [x^5 - x - 1 = 0], complete: false
cas.solve('x^5 - x - 1 = 0', 'x', { approximate: 6 }).text         // 'x = 1.1673'    .complete: true
cas.solve('x = cos(x)', 'x', { approximate: 6 })                   // text 'x = 0.739085', complete: false
```

An equation can hold on a part of the line. Its answer then reads like an
inequality's, with the same `pieces` and `intervals` (`solutions` is empty), and
one true wherever it has a value says where it has none:

```js
cas.solve('|x| = x').text                     // 'x ≥ 0'     .intervals: '[0, ∞)'
cas.solve('(|x| - x)(x + 3) = 0').text        // 'x = -3 or x ≥ 0'
cas.solve('x/x = 1').text                     // 'true for every x except 0'     .always: true, .except: [0]
```

**Systems.** Linear ones by elimination, with a step for each thing done to an equation (two change places, one is divided
by a number, a multiple of one is taken from another). Others by what fits first: an equation in one unknown is solved
and put in the rest, an unknown to the first power is solved for (y = x + 2) and put in, x² + y² and x² − y² (or 1/x and
1/y) are a linear system in those, a product equal to 0 gives a case for each factor, 2^(x + y) = 32 is undone first, and
a term two equations share is eliminated. Every solution is put back in the equations as given. When some may be missing
(what is left has no exact solution, or repeats for ever, like y = sin x with y = 1/2) there is a CasError, not a part of
the answer. Letters not named in `vars` are constants, and the answer holds where nothing in it is divided by 0.

```js
cas.solveSystem(['x^2 + y^2 = 25', 'x + y = 7'])            // status 'several', text 'x = 3, y = 4 or x = 4, y = 3'
cas.solveSystem(['x^2 + y^2 = 1', 'x + y = 3']).text        // 'no solution'
cas.solveSystem(['a x + y = 1', 'x + y = 3'], ['x', 'y']).text   // 'x = -2/(a - 1), y = (3a - 1)/(a - 1)'
```

**Simplifying.** After the rules, `simplify` tries other shapes of the whole, keeps what is shorter, and goes round again:
canceled, multiplied out, factored, the trig identities (next), and

- roots: √(3 + 2√2) = √2 + 1, √(x² + 2x + 1) = |x + 1|, and no root below a line, 1/(1 + √2) = √2 − 1
- logarithms together: ln 6 − ln 2 = ln 3, ln 8/ln 2 = 3, ln(x²) − 2 ln x = 0
- exponentials as powers of one: 2^(x + 1) − 2^x = 2^x, (e^(2x) − 1)/(e^x − 1) = e^x + 1
- factorials: (n + 1)!/n! = n + 1

**Trigonometric identities.** Besides the rules (exact values at multiples of π/12 and π/8, shifts by π/2 and π, the
cofunctions, the angle sums read backward, sin(arccos x) and the other right-triangle compositions), `simplify` tries
three more shapes and keeps the shortest: everything in sin and cos, one fraction, sin² + cos² = 1 used one way, the
other way, or not at all, canceled, with the double angles both ways, and tan, sec, csc, cot named where they are left.
A trig function of an inverse one is written out even when that is a little longer. `equivalent(a, b)` proves an
identity exactly when a − b simplifies to 0.

```js
cas.simplify('sec(x)^2 - tan(x)^2').text                   // '1'
cas.simplify('sin(2x)/(2 sin(x))').text                    // 'cos(x)'
cas.simplify('sin(x)^4 - cos(x)^4').text                   // '-cos(2x)'
cas.simplify('sin(x)/(1 + cos(x)) + (1 + cos(x))/sin(x)').text   // '2csc(x)'
cas.simplify('sin(2 arcsin(x))').text                      // '2x·sqrt(-x^2 + 1)'
cas.equivalent('tan(x) + cot(x)', 'sec(x) csc(x)')          // { equal: true, how: 'exact' }
```

**Limits** go as a calculus course does: put the point in where the function is continuous; otherwise each part's
limit with ±∞ tracked, and for an indeterminate form — 0/0 (cancel a common factor, else L'Hôpital), ∞/∞ (the leading
terms of a fraction of polynomials, dividing by the highest power, else L'Hôpital), 0·∞ (a quotient), ∞ − ∞ (one
fraction, or the conjugate of a root), 1^∞, 0^0, ∞^0 (e^(g·ln f)). Where L'Hôpital's rule would go on and on, the terms that decide are compared instead: the
fastest-growing ones (e^x/x²⁰: an exponential outgrows every power, a power every logarithm, x! every exponential), or
the first terms of a Taylor series left when the rest cancel (1/sin²x − 1/x²). c/0 is ±∞ by the sign on each side; sides that
differ, or something that keeps swinging, have no limit; sin and cos of such stay bounded (times 0, or over ∞: 0, the
squeeze theorem). Each answer is held to numbers near the point, and refused rather than given if they disagree.
Integrals to ±∞ take F's limit at that end, and diverge when it is infinite or there is none.

```js
cas.limit('\\lim_{x \\to 0} \\frac{\\sin x}{x}').text                         // '1'   (L'Hôpital, as a step)
cas.limit('(1 + 1/x)^x', 'x', '\\infty').text                             // 'e'
cas.limit('x^2 ln(x)', 'x', 0, { side: 'right' }).text                    // '0'
cas.limit('e^x/x^20', 'x', '\\infty').text                                 // '∞'
cas.limit('1/sin(x)^2 - 1/x^2', 'x', 0).text                              // '1/3'
cas.limit('\\lim_{x \\to 0} \\frac{1}{x}')                                       // { exists: false, reason: 'from the left it goes to -∞, from the right to ∞' }
cas.limit('1/x', 'x', 0, { side: 'right' }).text                          // '∞'
cas.integrate('\\int_1^{\\infty} \\frac{1}{x^2} dx').text                       // '1'
```

**Inequalities** are solved with a sign chart: the points where one side minus the other is 0 (found by the
equation solver), has no value (a zero denominator) or starts to have one (a root's or a log's argument at 0) cut
the line into intervals, and one number in each, and each point, is tested.

```js
cas.solve('x^2 - 4 > 0').text                 // 'x < -2 or x > 2'     .intervals: '(-∞, -2) ∪ (2, ∞)'
cas.solve('|2x + 1| < 5').text                // '-3 < x < 2'
cas.solve('(x - 1)/(x + 2) >= 0').intervals   // '(-∞, -2) ∪ [1, ∞)'
cas.solve('3 <= 1 - 2x < 7').text             // '-3 < x ≤ -1'
cas.solve('sqrt(x - 1) < 2').text             // '1 ≤ x < 5'
cas.solve('-1/x^2 < 0', 'x', { defined: 'ln(x)' }).text   // 'x > 0': only where ln x has a value (the sign of a derivative, where the function is)
```

**Implicit differentiation** differentiates both sides of an equation, the dependent letters keeping their
derivatives (dy/dx is the node `y x der`; the chain rule is the ordinary rules, which now see that y is not a
constant), and solves the result — always linear in the derivative — for the one asked for.

```js
cas.implicit('x^2 + y^2 = 25').text                                   // 'dy/dx = -x/y'
cas.implicit('x^3 + y^3 = 6 x y').text                                // 'dy/dx = -(x^2 - 2y)/(y^2 - 2x)'
cas.implicit('x^2 + y^2 = 25', { variable: 't' }).text                // 'dy/dt = -x·(dx/dt)/y'      x and y depend on t
cas.implicit('x^2 + y^2 = 25', { variable: 't', for: 'x' }).text      // 'dx/dt = -y·(dy/dt)/x'
cas.implicit('x^2 + y^2 = z^2', { variable: 't', dependent: ['x', 'y', 'z'], for: 'z' }).text   // 'dz/dt = (x·(dx/dt) + y·(dy/dt))/z'
cas.implicit('x y = 1', { variable: 'y', dependent: 'x' }).text       // 'dx/dy = -x/y'
```

- `variable`: what to differentiate by — t when the equation has a t, else x.
- `dependent`: the letters that are functions of it — by t, x and y; by anything else, y. Every other letter is a
  constant (the r of x² + y² = r²).
- `for`: the letter whose derivative is solved for — y when it depends, else the first dependent. Naming it makes
  it depend.
- The steps: `implicit.both-sides`, each side's derivative rules in place (the left side, then the right), then the
  equation solver's own steps with the derivative as the unknown (`solve.move`, `solve.collect`, `solve.divide`).
  At `brief` the solving is one step, `implicit.solve`. The last line is always the answer.
- d/dx(equation) (a `der` of an equation, as MathZetta parses it) is read as that equation by that variable, and an
  expression as "… = 0".

## Exact, unless you ask

Numbers are fractions of any size (BigInt): `2^100`, `1/3 + 1/6 = 1/2`,
`0.1 + 0.2 = 3/10`. Irrational values stay as they are: `√72 = 6√2`,
`√2·√3 = √6`, `∛(-8) = -2`, `log_2 8 = 3`, π, e, ln 5. A decimal only appears
when asked for:

- `approximate(x, { digits: 100 })` — 100 correct digits of π, √2, sin 1 …
  (BigInt arithmetic, Machin's formula for π, series for exp, ln, sin, atan). Every
  value carries a bound on its error, and the whole is worked out again with more digits
  until the digits asked for are sure, and so is whether a value is 0 (a pole) or a
  whole number (`floor`). What still can't be told from 0 at 500 digits is taken for 0:
  sin π is 0, 1/(√2·√3 − √6) a division by zero. `exact` is true only when the decimal
  is the value, proven: for 1/8 and ⌊π⌋, not for 1/3, nor for anything taken for 0.
- `{ approximate: 10 }` on any call — the answer's numbers to 10 digits,
  unknowns kept: `π x` → `3.141592654x`.

## Complex numbers

`createCAS({ complex: true })` makes `i` the imaginary unit (off, `i` is an ordinary
unknown — a sum's index, say — and √-4 is not real):

```js
const cas = createCAS({ complex: true, read: (t) => parse(t, { names: ['Re', 'Im', 'conj', 'arg'] }) });
cas.simplify('(2 + 3i)(1 - i)').text      // '5 + i'
cas.simplify('1/(1 + i)').text            // '1/2 - i/2'
cas.simplify('sqrt(3 + 4i)').text         // '2 + i'   (principal roots, exactly)
cas.simplify('e^(i pi) + 1').text         // '0'
cas.simplify('arg(-1 - i)').text          // '-3π/4'
cas.solve('x^3 = 8', 'x').text            // 'x = 2 or x = -1 - sqrt(3)i or x = -1 + sqrt(3)i'
cas.approximate('cos(1 + i)').text        // '0.833730025131149 - 0.988897705762865i'
```

- Arithmetic is the normal form's: whole powers of i, √ of negative numbers, products
  and quotients of complex numbers multiplied out (a + bi), Re, Im, conj, arg (as
  atan2, then the atan2 rules) and |z|. Square roots of a + bi are exact when b is a
  number.
- Rules (rules/cas/complex/complex.yaml, loaded only in complex mode): Euler's
  formula for constant exponents, ln of negative and complex numbers, iⁱ.
  Principal values throughout.
- **Unknowns count as real**: Re(x + 3i) = x, conj(x) = x. Write a complex unknown as
  a + bi.
- Solving: a polynomial has all its roots (x⁴ = 16 gives ±2 and ±2i); the quadratic
  formula gives complex pairs; xⁿ = r gives all n roots, |r|^(1/n)(cos θ + i sin θ);
  `{ approximate }` finds every root of a polynomial numerically (Durand–Kerner).
- approximate() works with complex values to any number of digits.
- MathZetta reads `Re(z)` as R·e·z unless told: pass `names` (inlinemath's
  `mathCAS({ complex: true })` does). `\operatorname{Re}`, `\overline{z}` and `\bar z` work as written.

## Steps

Every step is `{ id, name, tags, from, to, path, before, after, explanation }`:
`from`/`to` are the whole expression (postfix) before and after, `path` the
part a rule rewrote (an Inline Math `{ path }`; `null` when the step was worked on a
part and put back in the line), `before`/`after` that part. The steps of an
integral or a derivative are a chain: each `from` is the `to` before it, and the
last `to` is the answer (before `+ C`). A linear substitution's 1/a stands in
front from the substitution on: ∫ e^(2x) dx → (∫ e^u du)/2 → e^u/2 → e^(2x)/2.
So are the steps of `solve` (each branch of "… or …" is worked in the whole line, and an answer
that fails its check leaves it) and of `limit` (over the expression inside the lim).
So are the steps of `simplify` (each shorter form it takes is a step: multiplied
out, then factored) and of `solveSystem`, whose lines are the whole system. One
step id can have several wordings: `simplify.trig` is explained by the message
`simplify.trig.sin-cos`, `.pythagorean`, `.expand-double` or `.double-angle`,
whichever identity did the work. A rule file's `messages:` can reword each by
its own key, or all of them at once through `simplify.trig`.

A two-sided limit that does not exist has `left` and `right`: what each side
does on its own (`null` for a side with no limit either). From one side, or out
at ±∞, an absolute value is opened by the sign of what is inside (step
`limit.abs`): the limit of |x|/x from the left is that of −x/x.

```js
cas.diff(f, 'x', { steps: true })        // every step, explained (default: 'normal')
cas.diff(f, 'x', { steps: 'brief' })     // just the steps that carry the idea
cas.solve(eq, 'x', { steps: 'full' })    // every step written out: 2x + 3 - 3 = 7 - 3, then 2x = 4 …
cas.diff(f, 'x', { steps: false })       // none
cas.diff(f, 'x', { steps: { show: ['chain', 'product'], hide: ['tidy'], explain: ['chain'] } })
```

- `show` (default `'all'`) and `hide` take rule ids and tags; `detail` is a preset
  for `hide`: `full` (nothing), `normal` (tagged `hidden` or `detail`), `brief` (also
  `minor` — the sum rule, constants, d/dx x, moving terms, two cases — `tidy`,
  `arithmetic`, `value`). `full` also writes out what the others do in passing: d/dx x = 1
  as a step, a tidy line as the numbers then the like terms (`normal.numbers`: each product's and
  each sum's numbers made one where they stand, 3·(4x³) - 2·1 + 0 → 12x³ - 2; then
  `normal.collect`), and an equation step as the same done to both sides then each side
  worked out (`solve.both-*`, `solve.each-side`). Every level gives the same answer.
- `explain`: `true`, `false`, or the ids/tags whose explanations to keep.
- A hidden step is folded into the next shown one (which lists it in `also`),
  so each shown step starts where the previous one ended. When every step is hidden
  (`brief` on d/dx (3x + 1): the sum rule, a constant, a number carried along) `steps` is
  empty and `result` is the answer all the same: show it as one line.
- In a rule file, `step: hidden` hides a rule's steps unless `detail: 'full'`.

## What is code, and what is rules

**Code** (src/cas): the normal form — exact arithmetic, like terms collected,
like bases combined, roots of numbers simplified, a number multiplied into a
sum, terms ordered x² + 3x + 1 — and the algorithms: polynomial expansion,
rational roots, factoring, canceling, the solver's strategy, numeric roots,
the integration strategies, approximation. Exact folds of functions of numbers
(|−3|, 5!, floor, mod, gcd, max, comb, log_b of a power of b) are code too.

**Rules** (rules/calculus.yaml, rules/cas/*.yaml) — everything about what a
function is: its values (sin π/6 = 1/2), symmetries and turns (sin(7π/6) =
−sin(π/6)), identities (sin² + cos² = 1, ln e^u = u, √(u²) = |u|), derivatives,
integrals, and its inverse for solving (ln u = r → u = e^r). And the wording of
every step: a rule's `explain`, and the code's own steps through `messages`.

## Your own version

```js
const cas = createCAS({ rules: [myYaml] });          // after the shipped rules
const bare = createCAS({ rules: [myYaml], defaults: false });   // instead of them
```

A rule file is MathZetta CAS YAML (see the README), with two more sections:

```yaml
operators:                    # new functions: patterns can use them
  - { symbol: sinc, arity: 1 }
messages:                     # reword the code's steps (keys: MESSAGES in src/cas/index.js)
  solve.divide: "Share both sides out between {by}."
rules:
  - id: d-sinc                # a derivative
    mode: differentiate
    pattern: u sinc v der
    output: u cos u / u sin u 2 ^ / - u v der *
    explain: "…"
  - { id: sinc-0, pattern: 0 sinc, output: "1", tags: [value] }        # a value
  - { id: sinc-definition, mode: define, pattern: u sinc, output: u sin u / }   # for approximate()
  - { id: sin-pi-6, explain: "From the 30-60-90 triangle: sin 30° = 1/2." }   # reword a shipped rule
  - { id: sqrt-of-square, enabled: false }                                    # turn one off
```

- A rule with a shipped rule's id changes only the fields it gives.
- Modes the CAS uses: `simplify`, `differentiate`, `integrate`, `isolate`
  (solving), `define` (definitions, used by approximate and equivalent);
  `expand-log` and `combine-log` ship as opt-in; any other mode name is yours,
  run with `cas.rewrite(x, 'mode')`.
- MathZetta reads a function it doesn't know as a product (s·i·n·c); give
  `read: (t) => parse(t, { names: ['sinc'] })` (or `mathCAS({ names })` in
  Inline Math) and its `\:sinc` becomes your declared `sinc`.

**Patterns see the normal form as drawn**, so write them the way the CAS writes:
x/2 is `x 2 /`, 2x − 3 is `2 x * 3 -`, −x is `x neg`, √x is `x sqrt`, ∛x is
`3 x root`, 1/x is `1 x /`, x⁻² is `1 x 2 ^ /`, e^x is `=e x ^`, π/6 is
`=pi 6 /`, ½ is `1 2 /`. A word is a slot; a fixed symbol is `=pi`, `=e`. Literal
parts are put in normal form when the rule loads (`2 =pi * 3 /` and
`=pi 2 * 3 /` are the same). `cas.normal(x).s` shows how anything is drawn.
Arithmetic happens before and after every rule, and a rule for a sum or product
of two parts also fires on any two parts of a longer one (sin²x + cos²x inside
sin²x + cos²x + 1).

Predicates for `when`, besides MathZetta CAS's own (isNumber, isSymbol, contains …):
`isRational`, `isWhole`, `isEvenWhole`, `isOddWhole`, `isEvenOverOdd` (2/3),
`isPositiveRational`, `isNegativeRational`, `isConstant` (no unknowns),
`isPositiveConstant`, `isNegativeConstant` (e, π, √2 …), `mayBePositive`
(not known to be 0 or less), `notOne`, `notMinusOne`, `hasMinusSign`,
`piMultipleAtLeast/Above/Below/AtMost: [k]` (rational multiples of π),
`hasVariable`/`freeOfVariable` (the unknown being solved for, in isolate rules).
Relations: `sameAs`, `freeOf`, `dependsOn`, `differs`. (`freeOf` and `dependsOn` count a letter that depends on the
variable — `diff`'s `dependent`, or `withDependent(names, fn)` from the engine — as mentioning it.)

## Not (yet) here

- Integrals that need more than the methods above: 1/(x⁴ + 2) and other bottoms whose factors need nested roots, a cubic
  with no rational root, √(tan x). It says "no rule for" those as it does for e^(−x²), which has no elementary answer:
  there is no general algorithm (Risch) here to tell one from the other.
- Equations: cubics and quartics with no rational root, nor a quadratic in x² + px, have decimals only; x = cos x and the
  like are searched by numbers. Systems that come down to such an equation are refused.
- Trigonometric inequalities without an interval (infinitely many pieces); trig solutions beyond one turn, except on an
  interval.
- Factoring: over the rationals only (x² − 2 stays); in several letters, what grouping, one letter, one degree and a
  quadratic in a letter find (x³ + y³ + z³ − 3xyz stays).
- Complex unknowns (in complex mode unknowns are real) and complex calculus; assumptions (x > 0).
- A second derivative found implicitly (d²y/dx²), and an implicit derivative's value at a point.

Simplification is "shortest of a few shapes", not a search.

## Checks

`npm test` runs the CAS tables and property tests: simplified = original,
derivatives against finite differences, d/dx ∫ f = f, every solution satisfies
its equation (values from MathZetta's evaluate), every antiderivative's slope and every definite integral by numbers,
and every step starting where the one before ended. `npm run check:sympy` compares
378 answers (25 of them complex) with real SymPy (needs python3 with sympy). After editing a rule file,
`npm run build:rules` (src/cas/default-rules.js is generated; a test checks it).
