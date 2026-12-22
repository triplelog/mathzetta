# Roadmap

What MathZetta does today, and what it doesn't yet. The changelog (in the repository) has the history;
[how-it-works.md](how-it-works.md) lists the known gaps in detail.

## Done

| | |
| --- | --- |
| Reading | plain text, LaTeX, unicode, plain English, spreadsheet formulas, SQL, Python and numpy, SymPy, JavaScript, GLSL |
| Displays | MathML, LaTeX, plain text, speech; as interactive HTML in [@mathzetta/inlinemath](https://www.npmjs.com/package/@mathzetta/inlinemath) |
| Code | JavaScript (checked before it runs), Python, numpy, SymPy, SQL (PostgreSQL and SQLite), Excel and Google Sheets, GLSL |
| Calculating | `evaluate` in doubles; `calculate` exactly where possible, with numeric derivatives, integrals, limits and series; `{{…}}` blocks in text (`2+2={{2+2}}`) |
| Tables | a formula over the columns of a table, as JavaScript or SQL |
| Image filters | whole fragment shaders from a formula or a parameter spec |
| Python templates | programs with slots that a formula fills |
| Simplifying, solving, derivatives with steps | in [@mathzetta/cas](https://www.npmjs.com/package/@mathzetta/cas) |

## Not yet

- Partial derivatives as derivatives (they are drawn right, and read as products of ∂).
- `\max_x`, `\arg\max`, `\bigcup` as operators over a set.
- Inner products `\langle x, y \rangle`, function signatures `f : A \to B`, quantified statements.
- `\coth`, `\sech`, `\csch`, and the factorial of a fraction in `evaluate` and JavaScript.
- A warning for a LaTeX command MathZetta doesn't know (it becomes a name).

## Ideas

- Code for more languages.
