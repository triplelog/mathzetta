/**
 * Math for the eye: LaTeX, MathML and text — brackets, piecewise, calculus, ids and hooks — and the entries that
 * give every format at once (convert(), the default export, toUnified() and its id map).
 */
import { suite, test, eq, throws } from '../harness.js';
import mathZetta, {
    MathZetta, calculate, convert, evaluate, fromPostfix, getMathMLIdMap, parse, parseSteps, resetIdTracking, toAudioSpeech,
    toExcel, toGLSL, toJavaScript, toLaTeX, toMathML, toPython, toSQL, toSpeech, toText, toUnified,
} from '../../src/all.js';

suite('all: convert(), every format by name', () => {
    const input = 'x^2+1';
    test('every format and its alias', () => {
        eq(convert(input, 'javascript'), 'Math.pow(x, 2) + 1');
        eq(convert(input, 'js'), 'Math.pow(x, 2) + 1');
        eq(convert(input, 'python'), 'x ** 2 + 1');
        eq(convert(input, 'py'), 'x ** 2 + 1');
        eq(convert(input, 'latex'), 'x^2 + 1');
        eq(convert(input, 'tex'), 'x^2 + 1');
        eq(convert(input, 'mathml'), convert(input, 'mml'));
        eq(convert(input, 'mathml').startsWith('<math>'), true);
        eq(convert(input, 'speech'), 'x squared plus 1');
        eq(convert(input, 'glsl'), 'mz_sq(x) + 1.0');
        eq(convert(input, 'sql'), 'POWER(x, 2) + 1');
        eq(convert(input, 'excel'), '=x^2+1');
        eq(convert(input, 'sheets'), '=x^2+1');
        eq(convert(input, 'text'), 'x^2 + 1');
    });
    test('the same as each renderer', () => {
        eq(convert(input, 'latex'), toLaTeX(input));
        eq(convert(input, 'mathml'), toMathML(input));
        eq(convert(input, 'python'), toPython(input));
        eq(convert(input, 'sql'), toSQL(input));
        eq(convert(input, 'excel'), toExcel(input));
        eq(convert(input, 'glsl'), toGLSL(input));
        eq(convert(input, 'text'), toText(input));
        eq(convert(input, 'speech'), toSpeech(input));
    });
    test('format names are case-insensitive', () => {
        eq(convert(input, 'JS'), convert(input, 'js'));
        eq(convert(input, 'LaTeX'), convert(input, 'latex'));
    });
    test('takes postfix and trees too', () => {
        eq(convert(['x', '1', '+'], 'latex'), 'x + 1');
        eq(convert(fromPostfix(['x', '1', '+']), 'python'), 'x + 1');
    });
    test('an unknown format is refused by name', () => {
        throws(() => convert(input, 'bogus'), /^Unsupported format: bogus$/);
        throws(() => convert(input), /^Unsupported format: undefined$/);
        throws(() => convert(input, 'constructor'), /Unsupported format/);
    });
});

suite('all: the default export', () => {
    test('parses, then JavaScript by default', () => {
        eq(mathZetta('x^2+1'), 'Math.pow(x, 2) + 1');
        eq(mathZetta('x^2+1'), toJavaScript('x^2+1'));
    });
    test('any format convert() takes', () => {
        eq(mathZetta('x^2+1', 'latex'), 'x^2 + 1');
        eq(mathZetta('\\frac{1}{2}', 'py'), '1 / 2');
        throws(() => mathZetta('x', 'bogus'), /Unsupported format/);
    });
    test('MathZetta holds everything, convert included', () => {
        eq(MathZetta.convert, convert);
        eq(MathZetta.toUnified, toUnified);
        eq(MathZetta.resetIdTracking, resetIdTracking);
        eq(typeof MathZetta.parse, 'function');
        eq(typeof MathZetta.calculate, 'function');
        eq(typeof MathZetta.strToFunction, 'function');
    });
});

suite('all: toUnified() and the id map', () => {
    test('every format at once', () => {
        const u = toUnified('x+1');
        eq(Object.keys(u).sort(), ['exp', 'glsl', 'javascript', 'latex', 'mathml', 'op', 'postfix', 'python', 'speech', 'sql']);
        eq(u.latex, 'x + 1');
        eq(u.javascript, 'x + 1');
        eq(u.python, 'x + 1');
        eq(u.sql, 'x + 1');
        eq(u.exp, 'x + 1');
        eq(u.speech, 'x plus 1');
        eq(u.glsl, 'x + 1.0');
        eq(u.op, '+');
        eq(u.postfix, ['x', '1', '+']);
        eq(u.mathml, '<math><mrow id="mz-2"><mi id="mz-0">x</mi><mo>+</mo><mn id="mz-1">1</mn></mrow></math>');
    });
    test('a format that cannot be written is empty, not an error', () => {
        const u = toUnified('d/dx x^2');   // no JavaScript or SQL for a derivative
        eq(u.javascript, '');
        eq(u.sql, '');
        eq(u.latex !== '', true);
    });
    test('the empty postfix array', () => {
        eq(toUnified([]), {
            latex: '', mathml: '<math><mi>empty</mi></math>', javascript: '0', python: '0', sql: '0',
            exp: '', speech: '', glsl: '0.0', op: '', postfix: [],
        });
        eq(getMathMLIdMap().size, 0);
    });
    test('the id map: one entry per node, with every format of that subexpression', () => {
        toUnified('x+1');
        const map = getMathMLIdMap();
        eq([...map.keys()].sort(), ['mz-0', 'mz-1', 'mz-2']);
        eq(map.get('mz-0').latex, 'x');
        eq(map.get('mz-1').postfix, ['1']);
        eq(map.get('mz-2').speech, 'x plus 1');
    });
    test('resetIdTracking() empties it; the next toUnified() replaces it', () => {
        toUnified('x+1');
        eq(getMathMLIdMap().size, 3);
        resetIdTracking();
        eq(getMathMLIdMap().size, 0);
        toUnified('a');
        eq([...getMathMLIdMap().keys()], ['mz-0']);
        resetIdTracking();
    });
});

suite('display: piecewise, a ?: is a cases block in every math display', () => {
    test('a case nobody wrote (unchanged) is not drawn or read out; code keeps it', () => {
        const input = 'f(x)=\\begin{cases}x & x>0\\\\-x & x\\le 0\\end{cases}';
        eq(toLaTeX(parse(input)), 'f\\left(x\\right) = \\begin{cases}x & \\text{if } x > 0 \\\\ -x & \\text{if } x \\leq 0 \\end{cases}');
        eq(toMathML(parse(input)).includes('otherwise'), false);
        eq(toMathML(parse(input)).includes('unchanged'), false);
        eq(toSpeech(parse('if x > 0 then 1')), 'if x is greater than 0, then 1');
        eq(toJavaScript(parse('if x > 0 then 1')), '(x > 0 ? 1 : unchanged)');
        // a written otherwise row stays
        eq(toLaTeX(parse('x > 0 ? 1 : 0')).includes('\\text{otherwise}'), true);
    });
    test('beside = or another relation it needs no brackets (the brace groups it); in a sum or product it keeps them', () => {
        const mml = (x) => toMathML(parse(x)).replace(/ id="mz-\d+"/g, '');
        eq(toLaTeX(parse('y = (x > 0 ? 1 : 0)')), 'y = \\begin{cases}1 & \\text{if } x > 0 \\\\ 0 & \\text{otherwise} \\end{cases}');
        eq(mml('y = (x > 0 ? 1 : 0)').startsWith('<math><mrow><mi>y</mi><mo>=</mo><mrow><mo>{</mo>'), true);
        eq(toLaTeX(parse('y < (x > 0 ? 1 : 0)')).includes('\\left('), false);
        eq(toLaTeX(parse('2 \\cdot (x > 0 ? 1 : 0)')), '2\\left(\\begin{cases}1 & \\text{if } x > 0 \\\\ 0 & \\text{otherwise} \\end{cases}\\right)');
        eq(toLaTeX(parse('(x > 0 ? 1 : 0) + 1')).startsWith('\\left(\\begin{cases}'), true);
        // code still needs them: y == x > 0 ? 1 : 0 would mean (y == x > 0) ? 1 : 0
        eq(toJavaScript(parse('y = (x > 0 ? 1 : 0)')), 'y == (x > 0 ? 1 : 0)');
        eq(toPython(parse('y = (x > 0 ? 1 : 0)')), 'y == (1 if x > 0 else 0)');
    });
    const cases = 'x > 0 ? 1 : x < 0 ? -1 : 0';
    test('LaTeX flattens an else-chain into one cases', () => {
        eq(toLaTeX(cases), '\\begin{cases}1 & \\text{if } x > 0 \\\\ -1 & \\text{if } x < 0 \\\\ 0 & \\text{otherwise} \\end{cases}');
    });
    test('MathML draws a brace and a table', () => {
        const out = toMathML(cases).replace(/ id="mz-\d+"/g, '');
        eq(out.includes('<mo>{</mo><mtable'), true);
        eq((out.match(/<mtr>/g) || []).length, 3);
        eq(out.includes('<mtext>otherwise</mtext>'), true);
    });
    test('text and code keep the ternary', () => {
        eq(toText(cases), 'x > 0 ? 1 : x < 0 ? -1 : 0');
        eq(toJavaScript('x > 0 ? x : -x'), '(x > 0 ? x : -x)');
    });
});

suite('display: strict equality shows as = in every math display', () => {
    test('LaTeX, MathML and speech write =; text and JavaScript keep ===', () => {
        eq(toLaTeX('a === b'), 'a = b');
        eq(toMathML('a === b').replace(/ id="mz-\d+"/g, ''), '<math><mrow><mi>a</mi><mo>=</mo><mi>b</mi></mrow></math>');
        eq(toSpeech('a === b'), 'a equals b');
        eq(toText('a === b'), 'a === b');
        eq(toJavaScript('a === b'), 'a === b');
    });
});

suite('display: a derivative of a sum is bracketed in every display', () => {
    test('LaTeX, MathML and text bracket x² + 1; sin x needs none', () => {
        eq(toLaTeX('d/dx(x^2+1)'), '\\frac{\\mathrm{d}}{\\mathrm{d}x}\\left[x^2 + 1\\right]');
        eq(toMathML('d/dx(x^2+1)').replace(/ id="mz-\d+"/g, ''), '<math><mrow><mfrac><mi>d</mi><mrow><mi>d</mi><mi>x</mi></mrow></mfrac><mrow><mo>[</mo><mrow><msup><mi>x</mi><mn>2</mn></msup><mo>+</mo><mn>1</mn></mrow><mo>]</mo></mrow></mrow></math>');
        eq(toMathML('d/dx(sin(x))').replace(/ id="mz-\d+"/g, '').includes('<mo>['), false);   // a function call needs none; a product does, like LaTeX
        eq(toText('d/dx(x^2+1)'), 'd/dx(x^2 + 1)');
    });
});

suite('LaTeX: products, Greek letters, brackets, %, ln from postfix', () => {
    test('implicit products never glue a sign or a digit', () => {
        eq(toLaTeX('2*(-3)'), '2 \\cdot -3');
        eq(toLaTeX('3*2^x'), '3 \\cdot 2^x');
        eq(toLaTeX('2x'), '2x');
        eq(toLaTeX('5 sin(x)'), '5\\sin\\left(x\\right)');
    });
    test('a Greek command is separated from a following letter', () => eq(toLaTeX('2*pi*r'), '2\\pi r'));
    test('Greek letters become commands', () => eq(toLaTeX('α+β'), '\\alpha + \\beta'));
    test('comparisons bracket weaker operators', () => eq(toLaTeX('(a|b)>c'), '\\left(a \\lor b\\right) > c'));
    test('compound derivatives are bracketed', () => {
        eq(toLaTeX('der(x^2+1,x)'), '\\frac{\\mathrm{d}}{\\mathrm{d}x}\\left[x^2 + 1\\right]');
        eq(toLaTeX('der(sin(x),x)'), '\\frac{\\mathrm{d}}{\\mathrm{d}x}{\\sin\\left(x\\right)}');
    });
    test('% is escaped in LaTeX (it starts a comment there)', () => {
        eq(toLaTeX('12%+23%=35%'), '12\\% + 23\\% = 35\\%');
    });
    test('log base e renders as ln from postfix too', () => eq(toLaTeX(['e', 'x', 'log']), '\\ln\\left(x\\right)'));
    test('prod(a + b, c) and sum terms are bracketed in the drawn formats', () => {
        const pf = ['a', 'b', '+', 'c', '2', 'prod'];
        eq(toLaTeX(pf), '\\left(a + b\\right) \\cdot c');
        eq(toText(pf), '(a + b) * c');
    });
});

// KaTeX is not a dependency here (it is not in node_modules), so this checks the LaTeX's shape, not a KaTeX run
suite('LaTeX: a root index KaTeX can read', () => {
    test('a root index holding ] is braced, so it does not end the index', () => {
        eq(toLaTeX(['x', '0', '5', '2', '(]', '∈', '3', '2', '?:', 'y', 'root']).startsWith('\\sqrt[{'), true);
        eq(toLaTeX('root(3, x)'), '\\sqrt[3]{x}');
    });
});

suite('LaTeX: the wrap hook', () => {
    test('wrap tags every node', () => {
        const tagged = toLaTeX(parse('x+1'), { wrap: (n, s) => `\\htmlId{mz-${n.id}}{${s}}` });
        eq(tagged, '\\htmlId{mz-2}{\\htmlId{mz-0}{x} + \\htmlId{mz-1}{1}}');
    });
});

suite('LaTeX: what it writes reads back to the same postfix', () => {
    // Rendering to LaTeX and parsing it back should give the same postfix.
    const inputs = [
        '3x^2+2x-1', 'sin(x)^2', 'sqrt(x^2+1)', '\\sqrt[3]{x}', 'e^(3x)', 'ln(x^2+1)', 'x/(x+1)',
        '(x^2+1)^5', 'abs(x-1)', 'floor(x)+ceil(y)', 'max(1,2,3)', 'log_2(x)', 'a-(b-c)', '(a^b)^c',
        'x ≤ 3', '2 ∈ {1, 2, 3}', 'x_1+x_2', 'n!', '\\binom{5}{2}', 'cos(2x)', 'tan(x)', '-x^2',
    ];
    for (const input of inputs) {
        test(input, () => eq(parse(toLaTeX(input)), parse(input)));
    }
});

suite('display: calculus', () => {
    test('Leibniz derivatives', () => {
        eq(toLaTeX('dy/dx'), '\\frac{\\mathrm{d}y}{\\mathrm{d}x}');
        eq(toLaTeX('\\frac{d^2y}{dx^2}'), '\\frac{\\mathrm{d}^{2}y}{\\mathrm{d}x^{2}}');
        eq(toText('dy/dx'), 'dy/dx');
    });
    test('primes and inverses', () => {
        eq(toLaTeX("f'(x)"), "f'\\left(x\\right)");
        eq(toLaTeX("y''"), "y''");
        eq(toLaTeX('f^{-1}(x)'), 'f^{-1}\\left(x\\right)');
        eq(toJavaScript("f'(x)"), 'f_prime(x)');
    });
    test('no needless signs or brackets', () => {
        eq(toLaTeX('-x^2'), '-x^2');
        eq(toLaTeX('-(a+b)'), '-\\left(a + b\\right)');
        eq(toLaTeX('-\\frac{1}{x}'), '-\\frac{1}{x}');
        eq(toLaTeX('x^2 + 2xy + y^2'), 'x^2 + 2xy + y^2');
        eq(toLaTeX('2\\sec^2(2x)'), '2\\sec\\left(2x\\right)^2');
        eq(toLaTeX('\\frac{a}{b}\\cdot\\frac{c}{d}'), '\\frac{a}{b} \\cdot \\frac{c}{d}');
    });
    test('Δx and ∞', () => {
        eq(toLaTeX('\\frac{\\Delta y}{\\Delta x}'), '\\frac{\\Delta y}{\\Delta x}');
        eq(toLaTeX('\\lim_{x\\to\\infty} 1/x'), '\\lim_{x\\to \\infty}{\\frac{1}{x}}');
    });
});

suite('MathML ids', () => {
    test('every token has one element, id = postfix index', () => {
        const postfix = parse('x^2+3x');   // x 2 ^ 3 x * +
        const mathml = toMathML(postfix);
        for (let i = 0; i < postfix.length; i++) {
            eq(mathml.split(`id="mz-${i}"`).length, 2, `mz-${i}`);
        }
    });
    test('variadic counts get no element', () => {
        const mathml = toMathML('max(1,2)');   // 1 2 2 max
        eq(mathml.includes('id="mz-2"'), false);
        eq(mathml.includes('id="mz-3"'), true);
    });
    test('text is escaped', () => eq(toMathML('a<b').includes('&lt;'), true));
    test('toUnified fills the id map', () => {
        toUnified(parse('x+1'));
        eq(getMathMLIdMap().get('mz-0').latex, 'x');
        eq(getMathMLIdMap().get('mz-2').latex, 'x + 1');
    });
});

suite('MathML decorations', () => {
    test('\\boxed, \\cancel, bars and accents are drawn as what they are, not as functions', () => {
        const m = (s) => toMathML(parse(s)).replace(/ id="mz-\d+"/g, '');
        eq(m('\\boxed{x}'), '<math><mrow><menclose notation="box"><mi>x</mi></menclose></mrow></math>');
        eq(m('\\cancel{x}'), '<math><mrow><menclose notation="updiagonalstrike"><mi>x</mi></menclose></mrow></math>');
        eq(m('\\overline{x}'), '<math><mrow><mover accent="true"><mi>x</mi><mo>¯</mo></mover></mrow></math>');
        eq(m('\\underline{x}'), '<math><mrow><munder accentunder="true"><mi>x</mi><mo>_</mo></munder></mrow></math>');
        eq(m('\\vec{v}'), '<math><mrow><mover accent="true"><mi>v</mi><mo>→</mo></mover></mrow></math>');
        eq(m('\\hat{x} + 1').includes('<mover accent="true"><mi>x</mi><mo>^</mo></mover>'), true);
    });
    test('a function that happens to have no decoration name is still a call', () => {
        eq(toMathML(parse('f(x)')).replace(/ id="mz-\d+"/g, ''), '<math><mrow><mi>f</mi><mo>(</mo><mi>x</mi><mo>)</mo></mrow></math>');
    });
});

suite('MathML: without ids', () => {
    test('ids: false leaves out the id attributes', () => {
        eq(toMathML('x^2', { ids: false }), toMathML('x^2').replace(/ id="mz-\d+"/g, ''));
        eq(toMathML('x^2', { ids: false }).includes('id='), false);
    });
});

suite('MathML: expm1, and ids on calculus, piecewise, binomials and roots', () => {
    test('expm1 is drawn as (eˣ − 1) in MathML, as in LaTeX', () => {
        eq(toMathML('expm1(x)').replace(/ id="mz-\d+"/g, ''), '<math><mrow><mo>(</mo><msup><mi>e</mi><mrow><mi>x</mi></mrow></msup><mo>−</mo><mn>1</mn><mo>)</mo></mrow></math>');
    });
    test('MathML ids are postfix indexes, on calculus, piecewise, binomials and roots too', () => {
        for (const input of ['d/dx(x^2+1)', 'x > 0 ? x : -x', 'comb(5, 2)', 'root(3, x)', '\\int_0^1 x dx']) {
            const ids = [...toMathML(input).matchAll(/id="mz-(\d+)"/g)].map((m) => Number(m[1]));
            const n = parse(input).length;
            eq(ids.includes(n - 1), true, `${input}: the root node is tagged`);
            eq(ids.every((i) => i >= 0 && i < n), true, `${input}: ids are postfix indexes`);
        }
    });
});

suite('display: hooks, text that reads back, compound variables', () => {
    test('toLaTeX wrap is called on every node, innermost first', () => {
        const seen = [];
        const out = toLaTeX('x^2+1', { wrap: (node, latex) => { seen.push(latex); return `{\\color{red}${latex}}`; } });
        eq(seen[0], 'x');
        eq(out.startsWith('{\\color{red}'), true);
        eq(seen.length, 5);   // x, 2, x^2, 1, the sum
    });
    test("LaTeX's wrap hook keeps its own backslashes (a - (-1·x) was sliced)", () => {
        eq(toLaTeX('a - (-1*x)', { wrap: (n, s) => `\\htmlId{mz-${n.id}}{${s}}` }), '\\htmlId{mz-4}{\\htmlId{mz-0}{a} + \\htmlId{mz-2}{x}}');
    });
    test('a derivative by a compound variable is drawn once, not for ever', () => {
        for (const write of [toLaTeX, toText, toSpeech, toMathML]) eq(typeof write('der(x^2, x+1)'), 'string', write.name);
    });
    test('text writes limits, definite integrals and sums as calls that read back', () => {
        for (const input of ['\\lim_{x\\to 3}(2x+1)', '\\lim_{x\\to 0^+} f', '\\int_0^1 x^2 dx', 'int(t^5,t,0)<=0']) {
            eq(parse(toText(input)), parse(input), `${input} → ${toText(input)}`);
        }
        eq(evaluate(parse(toText('\\sum_0^3 i^2'))), 14);   // written with its index: sum(i^2, i = 0, 3)
        eq(toText('\\lim_{x\\to 3}(2x+1)'), 'lim(2 * x + 1, x → 3)');
    });
    test('indexed sums in text read back as indexed', () => {
        eq(toText('\\sum_{i=1}^{n} i^2'), 'sum(i^2, i = 1, n)');
        eq(parse(toText('\\sum_{i=1}^{n} i^2')).join(' '), 'i 2 ^ i 1 = n 3 \\sumidx');
    });
    test('the id map is lazy but complete', () => {
        toUnified(parse('x^2+1'));
        const part = getMathMLIdMap().get('mz-2');
        eq(Object.keys(part), ['latex', 'mathml', 'javascript', 'python', 'sql', 'exp', 'speech', 'glsl', 'op', 'postfix']);
        eq(JSON.parse(JSON.stringify(part)).javascript, 'Math.pow(x, 2)');
    });
});

suite('display: a product typed with · or × keeps its sign where the output can show it', () => {
    test('LaTeX writes \\cdot and \\times as typed, even where the product would read without a sign', () => {
        eq(toLaTeX('a \\times b'), 'a \\times b');
        eq(toLaTeX('u \\times v \\cdot w'), 'u \\times v \\cdot w');
        eq(toLaTeX('2 \\cdot x'), '2 \\cdot x');
        eq(toLaTeX('3 × 10^8'), '3 \\times 10^8');
        eq(toLaTeX('2x'), '2x', 'a product typed without a sign is unchanged');
        eq(toLaTeX(parse('a \\times b')), 'ab', 'plain postfix has no marks: an ordinary product');
    });
    test('MathML: × and ⋅ as typed; invisible times otherwise', () => {
        eq(toMathML('a \\times b').includes('<mo>×</mo>'), true);
        eq(toMathML('a \\cdot b').includes('<mo>⋅</mo>'), true);
        eq(toMathML('a b').includes('<mo>\u2062</mo>'), true);
    });
    test('text writes · and ×, and reads back with the same marks', () => {
        eq(toText('u \\times v \\cdot w'), 'u × v · w');
        eq(parseSteps(toText('u \\times v \\cdot w')).written, parseSteps('u \\times v \\cdot w').written);
        eq(toText('a*b'), 'a * b');
    });
    test('speech: dot and cross between vectors, times for any other typed sign', () => {
        eq(toSpeech('\\vec{u} \\times \\vec{v}'), 'vector u cross vector v');
        eq(toAudioSpeech('\\vec{u} \\cdot \\vec{v}'), 'vector u dot vector v');
        eq(toSpeech('\\hat{u} \\times \\vec{v}'), 'u hat cross vector v');
        eq(toSpeech('3 \\times 10^8'), '3 times 10 to the eighth', 'numbers: times, not cross');
        eq(toSpeech('u \\times v'), 'u times v');
        eq(toSpeech('u v'), 'u v', 'no sign typed: none read');
        eq(toSpeech('\\vec{u} \\times \\vec{v}', { words: { cross: 'cross product' } }), 'vector u cross product vector v');
    });
    test('code outputs ignore the marks: a product is a product', () => {
        eq(toJavaScript('a \\times b'), toJavaScript('a*b'));
        eq(toPython('a \\cdot b'), toPython('a*b'));
        eq(toSQL('a \\times b'), toSQL('a*b'));
    });
});

suite('display: a derivative at a point, der(f, x = a), the bar and the point', () => {
    test('LaTeX: \\left. … \\right|_{x=a}, and it reads back', () => {
        eq(toLaTeX('der(x^3, x = 2)'), '\\left.\\frac{\\mathrm{d}}{\\mathrm{d}x}\\left[x^3\\right]\\right|_{x=2}');
        eq(toLaTeX('der(y, x = 0)'), '\\left.\\frac{\\mathrm{d}y}{\\mathrm{d}x}\\right|_{x=0}');
        for (const s of ['der(x^3, x = 2)', 'der(x^3 + 2x, x = a)', 'der(x^3, x = 2, 2)', 'der(y, x = 0)']) eq(parse(toLaTeX(s)), parse(s), s);
    });
    test('text writes der(f, x = a) (and der(f, x = a, n)), which reads back', () => {
        eq(toText('der(x^3, x = 2)'), 'der(x^3, x = 2)');
        eq(toText('der(x^3, x = a, 2)'), 'der(x^3, x = a, 2)');
        eq(parse(toText('der(x^3, x = a, 2)')), parse('der(x^3, x = a, 2)'));
    });
    test('MathML: a bar with the point below it; the copied variable carries no id', () => {
        const m = toMathML('der(x^3, x = 2)');
        eq(m.includes('<mo stretchy="true">|</mo>'), true);
        eq(new Set(m.match(/id="[^"]*"/g)).size, m.match(/id="[^"]*"/g).length, 'no id twice');
    });
    test('speech: ", at x equals a"', () => {
        eq(toSpeech('der(x^3, x = 2)'), 'the derivative with respect to x of x cubed, at x equals 2');
        eq(toSpeech('der(x^3, x = 2, 2)'), 'the second derivative with respect to x of x cubed, at x equals 2');
    });
    test('SymPy differentiates, then puts the point in; JavaScript still refuses a derivative', () => {
        eq(toPython('der(x^3, x = 2)', { sympy: true }), 'sympy.diff(x ** 3, x).subs(x, 2)');
        throws(() => toJavaScript('der(x^3, x = 2)'));
    });
});

suite('display: LaTeX letters that would run into a word', () => {
    test('with no command, a product of letters keeps a space where three would run together (TeX draws it as nothing)', () => {
        eq(toLaTeX('x d x'), 'xd x');
        eq(toLaTeX('r a t e'), 'ra te');
        eq(toLaTeX('x y'), 'xy', 'two letters read back as a product already');
        for (const t of ['x d x', 'r a t e', '2 a b c', 'a*b*c*d']) eq(parse(toLaTeX(t)), parse(t), `${t} reads back`);
    });
    test('with a command, letters multiply anyway: no spaces', () => {
        eq(toLaTeX('\\frac{rate}{time}'), '\\frac{rate}{time}');
        eq(parse(toLaTeX('\\frac{rate}{time}')), parse('\\frac{rate}{time}'));
    });
});

suite('as written: a name against a bracket keeps the bracket (beside the postfix, like · and ×)', () => {
    const shown = (input) => [toLaTeX(input), toText(input), toSpeech(input)];
    test('P(c_i), L(γ), w_i(g), E[X]: a product in the postfix, the bracket in every display', () => {
        eq(parse('P(c_i)'), ['P', 'c', 'i', '_', '*']);
        eq(parseSteps('P(c_i)').written, { 4: '()' });
        eq(shown('P(c_i)'), ['P\\left(c_{i}\\right)', 'P(c_i)', 'P of c sub i']);
        eq(shown('L(\\gamma)'), ['L\\left(\\gamma\\right)', 'L(γ)', 'L of gamma']);
        eq(shown('w_i(g)'), ['w_{i}\\left(g\\right)', 'w_i(g)', 'w sub i of g']);   // the bracket follows w_i, not i
        eq(shown('\\hat{p}_s(g)'), ['\\hat{p}_{s}\\left(g\\right)', 'hat(p)_s(g)', 'p hat sub s of g']);
        eq(shown('E[X]'), ['E\\left[X\\right]', 'E[X]', 'E of X']);
        eq(parseSteps('E[X]').written, { 2: '[]' });
        eq(shown('d(g, x_i)'), ['d(g, x_{i})', 'd(g, x_i)', 'd of g, x sub i']);
        eq(shown('\\mathcal{L}(\\gamma)')[0], '\\mathcal{L}\\left(\\gamma\\right)');
        eq(toMathML('P(c_i)').includes('<mo>⁡</mo><mrow><mo>(</mo>'), true);
    });
    test('what is in the bracket: a relation, a condition, a fraction, a product — not a sum', () => {
        eq(toText('P(X \\ge t)'), 'P(X ≥ t)');
        eq(toText('P(A \\mid B)'), 'P(A ∣ B)');
        eq(toSpeech('P(A \\mid B)'), 'P of the quantity A given B');
        eq(toText('T(n/2)'), 'T(n / 2)');
        eq(parseSteps('x(x+1)').written, {});      // a product, bracketed anyway: x * (x + 1)
        eq(toText('x(x+1)'), 'x * (x + 1)');
        eq(parseSteps('a[b-c]').written, {});
    });
    test('not after a number or a bracket, and x(x), e(x) stay the products they were', () => {
        for (const input of ['2(x)', '(a+b)(c)', 'x(x)', 'e(x)']) eq(parseSteps(input).written, {}, input);
        eq(toText('2P(c_i)'), '2 * P(c_i)');   // the name is the last factor
    });
    test('a power on a name\'s bracket is of the two together: E[X]^2 is (E · X)², written E[X]^2', () => {
        eq(parse('E[X]^2'), ['E', 'X', '*', '2', '^']);
        eq(parseSteps('E[X]^2').written, { 2: '[]' });
        eq(shown('E[X]^2'), ['E\\left[X\\right]^2', 'E[X]^2', 'the quantity E of X, squared']);
        // …so it is not E[X^2], in the postfix or to the ear, and their difference is not 0
        eq(parse('E[X^2]'), ['E', 'X', '2', '^', '*']);
        eq(toSpeech('E[X^2]'), 'E of X squared');
        eq(parse('E[X^2] - E[X]^2'), ['E', 'X', '2', '^', '*', 'E', 'X', '*', '2', '^', '-']);
        eq(evaluate('E[X^2] - E[X]^2', { E: 2, X: 3 }), 18 - 36);
        eq(shown('P(c_i)^2'), ['P\\left(c_{i}\\right)^2', 'P(c_i)^2', 'the quantity P of c sub i, squared']);
        eq(parse('P(c_i)^2'), ['P', 'c', 'i', '_', '*', '2', '^']);
        // only the name takes the bracket: what stands before it is a factor in front, what follows the power one beside it
        eq(parse('2P(c_i)^2'), ['2', 'P', 'c', 'i', '_', '*', '2', '^', '*']);
        eq(toText('2P(c_i)^2'), '2 * P(c_i)^2');
        eq(parse('E[X]^2 y'), ['E', 'X', '*', '2', '^', 'y', '*']);
        eq(toMathML('E[X]^2').includes('<mo>[</mo>') && !toMathML('E[X]^2').includes('<mo>(</mo>'), true);
        // a bracket that is not a name's is as it was: the power on the bracket alone
        eq(parse('2(x)^3'), ['2', 'x', '3', '^', '*']);
        eq(parse('x(a+b)^2'), ['x', 'a', 'b', '+', '2', '^', '*']);
        eq(parse('e(x)^2'), ['e', 'x', '2', '^', '*']);
        eq(parse('f(x)^2'), ['x', '1', '\\:f', '2', '^']);   // a call, as before
        eq(toText('P(A)^2'), 'P(A)^2');
        eq(parseSteps('x(a+b)^2').written, {});   // a sum keeps its own brackets
    });
    test('a power after a variable\'s bracket is the bracket\'s own when it holds a value: x(y/2)^2 is x · (y/2)²', () => {
        eq(shown('x(y/2)^2'), ['x\\left(\\frac{y}{2}\\right)^2', 'x * (y / 2)^2', 'x times the quantity y over 2, squared']);
        eq(evaluate('x(y/2)^2', { x: 3, y: 4 }), 12);
        eq(evaluate('a(-1)^n', { a: 5, n: 3 }), -5);
        eq(toText('a_n(-1)^n'), 'a_n(-1)^n');
        // the other one needs its brackets, or it would read as the first
        eq(shown('(x(y/2))^2'), ['\\left(x\\left(\\frac{y}{2}\\right)\\right)^2', '(x(y / 2))^2', 'the quantity x of y over 2, squared']);
        eq(evaluate('(x(y/2))^2', { x: 3, y: 4 }), 36);
        eq(shown('(2P(c_i))^2').slice(0, 2), ['\\left(2P\\left(c_{i}\\right)\\right)^2', '(2 * P(c_i))^2']);
        eq((toMathML('(x(y/2))^2').match(/<mo>\(<\/mo>/g) ?? []).length, 2);
        eq((toMathML('x(y/2)^2').match(/<mo>\(<\/mo>/g) ?? []).length, 1);
        // of the two together after a function's name, and around a name, a list or a statement
        for (const input of ['E[2X]^2', 'P(x/2)^2', 'H(x/2)^2', 'f_1(2x)^2', '\\mathbb{E}[2X]^2', '\\Gamma(n/2)^2', 'r(\\theta)^2', 'w_i(g)^2', 'd(x_i, y_i)^2', '\\mu(A \\cap B)^2']) {
            eq(parse(input).slice(-2).concat(parse(input.replace(/\^2$/, '')).length), ['2', '^', parse(input).length - 2], input);
        }
    });
    test('the text reads back the same, marks and all', () => {
        for (const input of ['P(c_i)', 'w_i(g)', 'E[X]', 'E[X]^2', 'E[X^2] - E[X]^2', 'P(c_i)^2', '2P(c_i)^2', 'E[X]^2 y', 'E[X]^{n+1}', 'e(x)^2', 'd(g, x_i)', 'x(y/2)^2', '(x(y/2))^2', '(2P(c_i))^2', 'a_n(-1)^n', 'E[2X]^2', '\\Gamma(n/2)^2', 'r(\\theta)^2', '2P(c_i)', 'P(A \\mid B)',
            '\\max_{a \\in A} Q(s, a)', '2 \\max_x f(x)', '\\arg\\max_\\theta L(\\theta)', '\\sup_x f(x)', 'D(P \\| Q) + D(R \\| S)']) {
            const first = parseSteps(input);
            const again = parseSteps(toText(input));
            eq([again.postfix, again.written], [first.postfix, first.written], input);
        }
    });
    test('postfix alone carries no mark: the product is drawn as a product', () => {
        eq(toText(['P', 'c', 'i', '_', '*']), 'P * c_i');
        eq(toLaTeX(['E', 'X', '*']), 'EX');
    });
});

suite('notation: sets of one, norms, ranges, one-sided relations', () => {
    test('escaped braces are a set whatever they hold; plain braces around one thing are a group', () => {
        eq(parse('\\{c_i\\}'), ['c', 'i', '_', '1', '{}']);
        eq(parse('A \\cup \\{x\\}'), ['A', 'x', '1', '{}', '∪']);
        eq(parse('{x}'), ['x']);
        eq(parse('\\{\\}'), ['0', '{}']);
        eq(parse('\\{x \\mid x > 0\\}'), ['x', 'x', '0', '>', 'setbuilder']);
    });
    test('a norm opens and closes like |x|; one bar between operands is ∥', () => {
        eq(parse('\\|x\\|'), ['x', 'norm']);
        eq(parse('\\|a\\|\\|b\\|'), ['a', 'norm', 'b', 'norm', '*']);
        eq(parse('\\left\\| x - y \\right\\|^2'), ['x', 'y', '-', 'norm', '2', '^']);
        // a vector in a norm is its entries: two of them in brackets are an interval anywhere else
        eq(toSpeech('\\|(3, 4)\\|'), 'the norm of the vector 3, 4');
        eq(toSpeech('\\|[3, 4, 12]\\|'), 'the norm of the vector 3, 4, 12');
        eq(toAudioSpeech('\\|(3, 4)\\|^2'), 'the quantity the norm of the vector 3, 4, end norm, end quantity, squared');
        eq(toSpeech('\\|x\\|'), 'the norm of x');
        eq([toSpeech('(3, 4)'), toSpeech('[3, 4]')], ['the open interval from 3 to 4', 'the closed interval from 3 to 4']);
        // bars pair up inside their own bracket: two divergences are two ∥ (they were D · P · ‖Q‖ and D(R ∥ S))
        eq(parse('D(P \\| Q) + D(R \\| S)'), ['D', 'P', 'Q', '∥', '*', 'D', 'R', 'S', '∥', '*', '+']);
        eq(parse('D(P \\| Q) + \\|x\\|'), ['D', 'P', 'Q', '∥', '*', 'x', 'norm', '+']);
        // …and on one side of a relation or an "and": a norm holds a sum or a product, never a statement
        eq(parse('a \\| b & c \\| d'), ['a', 'b', '∥', 'c', 'd', '∥', '&']);
        eq(parse('\\|x - y\\| \\le \\|x\\| + \\|y\\|'), ['x', 'y', '-', 'norm', 'x', 'norm', 'y', 'norm', '+', '≤']);
        eq(parse('\\|x\\| = \\|y\\|'), ['x', 'norm', 'y', 'norm', '=']);
        // a number or a letter against a norm is still a product
        eq(parse('\\lambda \\|w\\|^2'), ['λ', 'w', 'norm', '2', '^', '*']);
        eq(parse('a \\|x\\| b \\|y\\|'), ['a', 'x', 'norm', '*', 'b', '*', 'y', 'norm', '*']);
        eq(parse('\\| \\|x\\| y \\|'), ['x', 'norm', 'y', '*', 'norm']);
        eq(parse('f(\\|x\\|, \\|y\\|)'), ['x', 'norm', 'y', 'norm', '2', '\\:f']);
        // a norm that is opened is closed
        throws(() => parse('\\| x'), /A norm opened with ‖ is not closed/);
        eq(parse('D(P \\| Q)'), ['D', 'P', 'Q', '∥', '*']);
        eq(evaluate('\\|[3, 4]\\|'), 5);
        eq(evaluate('\\|-3\\|'), 3);
        eq(calculate('\\|[3, 4]\\|').text, '5');
    });
    test('set difference has a value; relations between sets and other notation are refused by name', () => {
        eq(evaluate('\\{1, 2, 3\\} \\setminus \\{2\\}'), [1, 3]);
        throws(() => evaluate('A \\subseteq B', { A: [1], B: [1, 2] }), /Can't evaluate ⊆ \(it is notation/);
        throws(() => evaluate('0.67\\text{–}0.71'), /Can't evaluate ‥ /);
        throws(() => toJavaScript('X \\sim N'), /^No JavaScript for ∼ \(it is notation/);
        throws(() => toSQL('A \\setminus B'), /^No SQL for ∖ /);
        throws(() => toExcel('\\|x\\|'), /^No spreadsheet formula for a norm/);
    });
    test('a dash between operands is a minus; \\text{–} is a range', () => {
        eq(parse('5 – 3'), ['5', '3', '-']);
        eq(parse('x — 2'), ['x', '2', '-']);
        eq(evaluate('5–3'), 2);
        eq(parse('0.67\\text{–}0.71'), ['0.67', '0.71', '‥']);
        eq(parse('3\\text{ to }5'), ['3', '5', '‥']);
        eq(toLaTeX('0.67\\text{--}0.71'), '0.67\\text{–}0.71');
        eq(parse(toLaTeX('\\rho = 0.67\\text{–}0.71')), parse('\\rho = 0.67\\text{–}0.71'));
    });
    test('a relation may open or close the input with a side missing; inside it is still refused', () => {
        eq(parse('\\le 4'), ['\\blank', '4', '≤']);
        eq(parse('x \\approx'), ['x', '\\blank', '≈']);
        eq(parse('x ='), ['x', '\\blank', '=']);
        eq([toLaTeX('\\le 4'), toText('\\le 4'), toSpeech('\\le 4')], ['{} \\leq 4', '≤ 4', 'is less than or equal to 4']);
        throws(() => parse('(\\le 4)'), /missing an operand/);
        throws(() => parse('x + \\le 4'), /missing an operand/);
        throws(() => parse('\\le'), /missing an operand/);
        // an output that needs a value says what is wrong, in words: never the private name of the missing side
        throws(() => evaluate('\\le 4'), /^Can't evaluate a relation with one side missing$/);
        throws(() => calculate('\\le 4'), /^no value for a relation with one side missing$/);
        throws(() => calculate('x ='), /one side missing/);
        eq(calculate('2 + 3').text, '5');   // (the refusal leaves the calculator as it was)
        for (const [write, name] of [[toJavaScript, 'JavaScript'], [toPython, 'Python'], [toSQL, 'SQL'], [toExcel, 'spreadsheet formula'], [toGLSL, 'GLSL']]) {
            for (const input of ['\\le 4', 'x =', 'x \\approx']) {
                let said = '';
                try { write(input); } catch (e) { said = e.message; }
                eq(said, `No ${name} for a relation with one side missing`, `${name}: ${input}`);
            }
        }
    });
    test('a LaTeX command MathZetta does not know is said by its name', () => {
        eq(toSpeech('\\foo + 1'), 'foo plus 1');
        eq(toAudioSpeech('\\foo + 1'), 'foo plus 1');
        eq(toSpeech('\\alpha + \\foo_1'), 'alpha plus foo sub 1');
        eq(toText('\\foo + 1'), '\\foo + 1');   // text and LaTeX keep it as typed: it reads back
        eq(parse(toText('\\foo + 1')), parse('\\foo + 1'));
    });
    test('several subscripts are a list; brackets written inside the braces stay', () => {
        eq(parse('x_{i,j}'), ['x', 'i', 'j', '2', '{}', '_']);
        eq([toLaTeX('x_{i,j}'), toText('x_{i,j}'), toSpeech('x_{i,j}')], ['x_{i, j}', 'x_{i, j}', 'x sub i, j']);
        eq(parse(toText('x_{i,j}')), parse('x_{i,j}'));
        eq(parse('q_{(1)}'), ['q', '1', '1', '()', '_']);
        eq(parse('q_(1)'), ['q', '1', '_']);
        eq(toText('w_{t+1}'), 'w_{t + 1}');
        eq(parse(toText('w_{t+1}')), parse('w_{t+1}'));
    });
    test('a bar in the brackets of P, p, Pr, E, Var, Cov or H is "given", in LaTeX or not; after any other name | is still "or"', () => {
        eq(parse('P(A | B) = \\frac{1}{2}'), ['P', 'A', 'B', '∣', '*', '1', '2', '/', '=']);
        eq(parse('\\Pr(X | Y)').includes('∣'), true);
        eq(parse('P(A | B)'), ['P', 'A', 'B', '∣', '*']);                     // no LaTeX needed
        eq([toLaTeX('P(A | B)'), toText('P(A | B)'), toSpeech('P(A | B)')], ['P\\left(A \\mid B\\right)', 'P(A ∣ B)', 'P of the quantity A given B']);
        eq(parse('E[X | Y]'), ['E', 'X', 'Y', '∣', '*']);
        for (const input of ['p_\\theta(x | y)', 'P_i(A | B)', 'H(X | Y)', 'Var(X | Y)', '\\mathrm{Var}(X | Y)', 'Cov(X, Y | Z)', '\\mathbb{E}[X | Y]', '\\hat{p}(x | y)', 'Pr(A | B)',
            'E_{x \\sim p}[f(x) | y]', 'P\\left(A | B\\right)', '2P(A | B)']) {
            eq([parse(input).includes('∣'), parse(input).includes('|')], [true, false], input);
        }
        // whatever the brackets hold: brackets of their own, a relation
        eq(parse('P(f(x) | \\theta)'), ['P', 'x', '1', '\\:f', 'θ', '∣', '*']);
        eq(parse('E[f(X) | Y = y]'), ['E', 'X', '1', '\\:f', 'Y', 'y', '=', '∣', '*']);
        eq(parse('P(A | B) = \\frac{P(B | A) P(A)}{P(B)}').filter((t) => t === '∣').length, 2);
        // bars in pairs are still absolute values; the one left over is the "given"
        eq(parse('E[|X|]'), ['E', 'X', 'abs', '*']);
        eq(parse('P(|X| > 2 | Y)'), ['P', 'X', 'abs', '2', '>', 'Y', '∣', '*']);
        eq(parse('P(A | |X| > 2)'), ['P', 'A', 'X', 'abs', '2', '>', '∣', '*']);
        eq(parse('E[|X| | |Y|]'), ['E', 'X', 'abs', 'Y', 'abs', '∣', '*']);
        // the word, which is what speech says: it reads back
        eq(parse('P(A given B)'), ['P', 'A', 'B', '∣', '*']);
        eq(parse('E[X given Y = y]'), parse('E[X | Y = y]'));
        eq(parse('given + 1'), ['given', '1', '+']);                          // alone it is a name
        // not after another name, not doubled, not outside the bracket: "or", as everywhere
        eq(parse('\\frac{1}{2} f(a | b)').includes('|'), true);
        eq(parse('q(z | x)'), ['q', 'z', 'x', '|', '*']);
        eq(parse('q(z \\mid x)'), ['q', 'z', 'x', '∣', '*']);
        eq(parse('P(A || B)'), ['P', 'A', 'B', '|', '*']);
        eq(parse('P(A or B)'), ['P', 'A', 'B', '|', '*']);
        eq(parse('P(A | B) | C'), ['P', 'A', 'B', '∣', '*', 'C', '|']);
        eq(parse('a | b'), ['a', 'b', '|']);
        eq(parse('if(a | b, 1, 2)'), ['a', 'b', '|', '1', '2', '?:']);
        eq(toSpeech('a \\mid b'), 'a divides b');
        // text reads back
        for (const input of ['P(A | B)', 'E[X | Y]', 'P(|X| > 2 | Y)', 'p_\\theta(x | y)', 'H(X | Y)', 'Cov(X, Y | Z)', 'P(f(x) | \\theta)']) eq(parse(toText(input)), parse(input), input);
    });
    test('\\max and \\arg\\max with what they range over are names; with brackets max is the function', () => {
        eq(parse('\\max_{a \\in A} Q(s, a)'), ['\\max', 'a', 'A', '∈', '_', 'Q', '*', 's', 'a', '2', '()', '*']);
        // text has no backslash and no sign between the name and what it is taken of — and reads back
        eq(toText('\\max_{a \\in A} Q(s, a)'), 'max_{a ∈ A} Q(s, a)');
        eq(toText('\\min_x f(x)'), 'min_x f(x)');
        eq(toText('\\arg\\max_\\theta L(\\theta)'), 'argmax_θ L(θ)');
        eq(toText('2 \\max_x f(x)'), '2 * max_x f(x)');
        eq(parse('max_{a ∈ A} Q(s, a)'), parse('\\max_{a \\in A} Q(s, a)'));
        eq(parse('min_x f(x)'), ['\\min', 'x', '_', 'x', '1', '\\:f', '*']);
        eq(parse('max(a_1, b)'), ['a', '1', '_', 'b', '2', 'max']);                    // with brackets, the function
        eq(parse('max_speed + 1', { names: ['max_speed'] }), ['max_speed', '1', '+']);   // a name of the caller's comes first
        eq(parse('\\max(a, b)'), ['a', 'b', '2', 'max']);
        eq(toLaTeX('\\arg\\max_\\theta L'), '\\mathrm{argmax}_{\\theta}L');
        eq(toSpeech('\\min_x f(x)'), 'min sub x f of x');
    });
});
