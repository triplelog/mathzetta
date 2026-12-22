/**
 * '@mathzetta/inlinemath/markdown' — Markdown with math in it.
 *
 *   import { markdownToHTML } from '@mathzetta/inlinemath/markdown';
 *   el.innerHTML = markdownToHTML('The area is $\\pi r^2$, so for $r = 3$ it is ${{pi r^2}}$.');
 *
 * Math: $…$ inline, $$…$$ (or a ```math fence) on its own, \(…\) and \[…\] too.
 * Each is read by MathZetta (LaTeX, plain text or code all work) and drawn by
 * Inline Math; {{…}} inside is worked out first (MathZetta's calculator, or the CAS:
 * { blocks: casBlocks() } from '@mathzetta/inlinemath/cas'). A definition such as $r = 3$ is
 * remembered, as a number, for the {{…}} after it ({ define: false } turns that off).
 *
 * Saved variables: $A := 2+2$ saves A (and draws A ≔ 2 + 2); $_A := 2+2$ saves it without drawing.
 * After it, A in any math is drawn as its expression and {{A}} is its value: $A = {{A}}$ draws
 * 2 + 2 = 4. $A := [[2+2]]$ is a textbox that sets A, [[2+2 | x^2]] a dropdown, [[1..10]] a slider
 * ([[0..1 step 0.1 = 0.5]]). renderMarkdownInto keeps every part of a page in one store
 * (`variables`), so a variable saved in one part is used in the others, and changing an input
 * redraws everything that uses it.
 *
 * A $ is math only when it looks like it (Pandoc's rule): the opening $ is not
 * followed by a space, the closing $ is not after a space or before a digit, and no other $
 * after a space comes between them, so "$5 and $10" stays text and in "$5 and shipping is $x$"
 * only x is math. \$ is a dollar sign. Code spans and fences are left alone.
 * Math that doesn't read is shown as written, marked, with the reason as its title.
 *
 * The Markdown is a small built-in renderer (headings, emphasis, links, images,
 * lists, quotes, code, tables, rules). Raw HTML is shown as text unless { html: true }.
 * { render: (markdown) => html } uses another renderer (marked, markdown-it …):
 * the math is taken out first and put back into its output.
 */

import { toHTML, treeOf } from './html.js';
import { calculate } from './calculator.js';
import { nameOf, bare, substitute, unexpand, inputOf, EXPRESSIONS, MAX_PARTS_IN_TEXT, variables as pageVariables } from './variables.js';
import { toPostfix, walk } from './mathzetta.js';
import { numberTree, select, pathOf, nodeAt } from './select.js';
import { openEditor, replaceAt } from './edit.js';
import { escape, unescape } from './escape.js';

export { createVariables, variables, Variables } from './variables.js';

// ---- finding the math --------------------------------------------------------------------

const OPEN = '';
const CLOSE = '';
const placeholder = (n) => `${OPEN}${n}${CLOSE}`;
const PLACEHOLDER = new RegExp(`${OPEN}(\\d+)${CLOSE}`, 'g');

/**
 * The math in a Markdown text, and the text with each piece replaced by a
 * placeholder (private-use characters, which no Markdown renderer touches).
 * @returns {{ text: string, math: Array<{ source, display, raw, start, end }> }} (start, end: where the raw text is)
 */
export function extractMath(markdown, { delimiters = ['$$', '$', '\\[', '\\('] } = {}) {
  const math = [];
  let out = '';
  let i = 0;
  // the private-use characters placeholders are made of: typed ones become U+FFFD (same length, so start and end still fit)
  const s = String(markdown).replace(/[\uE000-\uE003]/g, '\uFFFD');
  const atLineStart = (k) => k === 0 || s[k - 1] === '\n';
  const code = indentedCode(s);   // start → end of each indented code block: math there is code too
  let noCloser = -1;   // no $ closes inline math before this index (it doesn't depend on where the math opened)
  const closer = backtickRuns(s);
  let paragraphEnd = -1;
  const unclosed = new Map();   // see fenceAt
  const never = new Set();   // \) or \] found nowhere ahead: looked for once, not at every \( that follows
  const keep = (source, display, raw) => {
    math.push({ source, display, raw, start: i, end: i + raw.length });
    return placeholder(math.length - 1);
  };
  while (i < s.length) {
    if (code.has(i)) {
      out += s.slice(i, code.get(i));
      i = code.get(i);
      continue;
    }
    // a fenced code block: copied as is, except ```math, which is display math
    const fence = atLineStart(i) ? fenceAt(s, i, unclosed) : null;
    if (fence) {
      out += fence.prefix;   // the quote or list it is in goes on
      i += fence.prefix.length;
      const raw = s.slice(i, fence.end);
      out += fence.info.trim() === 'math' ? keep(fence.body, true, raw) : raw;
      i = fence.end;
      continue;
    }
    const c = s[i];
    // a code span: as many backticks to close it as opened it, in the same paragraph
    if (c === '`') {
      let end = i + 1;
      while (s[end] === '`') end++;
      if (paragraphEnd < end) {
        BLANK_LINE.lastIndex = end;
        paragraphEnd = BLANK_LINE.exec(s)?.index ?? s.length;
      }
      const close = closer(end, end - i);
      if (close > -1 && close < paragraphEnd) end = close + end - i;
      out += s.slice(i, end);
      i = end;
      continue;
    }
    if (c === '\\') {
      const two = s.slice(i, i + 2);
      const closer = two === '\\[' ? '\\]' : two === '\\(' ? '\\)' : null;
      if (closer && delimiters.includes(two)) {
        const end = never.has(closer) ? -1 : s.indexOf(closer, i + 2);
        if (end < 0) never.add(closer);
        if (end > -1) {
          out += keep(s.slice(i + 2, end), two === '\\[', s.slice(i, end + 2));
          i = end + 2;
          continue;
        }
      }
      out += two;   // \$ and other escapes stay for the Markdown renderer
      i += 2;
      continue;
    }
    if (c === '$') {
      if (s[i + 1] === '$' && delimiters.includes('$$')) {
        const end = s.indexOf('$$', i + 2);
        if (end > -1) {
          out += keep(s.slice(i + 2, end), true, s.slice(i, end + 2));
          i = end + 2;
          continue;
        }
      } else if (delimiters.includes('$') && s[i + 1] && !/\s/.test(s[i + 1]) && i + 1 >= noCloser) {
        const { end, stop } = closingDollar(s, i + 1);
        if (end > -1) {
          out += keep(s.slice(i + 1, end), false, s.slice(i, end + 1));
          i = end + 1;
          continue;
        }
        noCloser = stop;   // every $ before `stop` opens nothing either: one scan per paragraph, not per $
      }
    }
    out += c;
    i++;
  }
  return { text: out, math };
}

const BLANK_LINE = /\n[ \t]*\n/g;

/**
 * Where the code span opened by a run of `length` backticks closes: at the next run just as long, starting at or
 * after `from` (-1: there is none). Asked from left to right, so however many runs a text has, each is passed once.
 */
function backtickRuns(s) {
  const starts = new Map();   // length → where the runs that long start
  for (const m of s.matchAll(/`+/g)) {
    if (!starts.has(m[0].length)) starts.set(m[0].length, { at: 0, list: [] });
    starts.get(m[0].length).list.push(m.index);
  }
  return (from, length) => {
    const runs = starts.get(length);
    if (!runs) return -1;
    while (runs.at < runs.list.length && runs.list[runs.at] < from) runs.at++;
    return runs.list[runs.at] ?? -1;
  };
}

/** An opening code fence: what it stands behind (quotes, list markers, spaces), the marker, the rest of the line. */
const FENCE = /((?:[ \t]*(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t])))*[ \t]*)(`{3,}|~{3,})([^\n]*)/y;

/**
 * The fenced code block that opens on the line starting at `i`, or null. One on its own that is never closed runs to
 * the end of the text; one in a quote or a list has to be closed inside it to count (`unclosed` remembers, for each
 * kind of marker, a search that found nothing and how far it got: the fences after it in that stretch find nothing either).
 * @returns {{ prefix: string, info: string, body: string, end: number } | null}
 */
function fenceAt(s, i, unclosed) {
  FENCE.lastIndex = i;
  const m = FENCE.exec(s);
  if (!m) return null;
  const [line, prefix, marker, info] = m;
  const nested = !/^ {0,3}$/.test(prefix);
  const failed = unclosed.get(marker[0]);
  if (nested && failed && i < failed.until && marker.length >= failed.length) return null;
  const quotes = prefix.split('>').length - 1;
  const inQuotes = new RegExp(`^(?:[ \\t]*>){${quotes}} ?`);
  const closes = new RegExp(`^${nested ? '[ \\t]*' : ' {0,3}'}${marker[0]}{${marker.length},}[ \\t]*$`);
  const body = [];
  let at = i + line.length + 1;
  while (at <= s.length) {
    const newline = s.indexOf('\n', at);
    const end = newline < 0 ? s.length : newline;
    let text = s.slice(at, end);
    if (quotes) {
      const quoted = inQuotes.exec(text);
      if (!quoted) break;   // the quote ends here, and the fence with it
      text = text.slice(quoted[0].length);
    }
    if (closes.test(text)) return { prefix, info, body: body.join('\n'), end };
    body.push(text);
    at = end + 1;
  }
  if (!nested) return { prefix, info, body: body.join('\n'), end: s.length };
  unclosed.set(marker[0], { length: marker.length, until: at });
  return null;
}

/**
 * The $ that closes inline math opened before `from`: not after a space, not before a digit, within the paragraph,
 * and before any $ that has a space in front of it (that one opens math of its own: "$5 and shipping is $x$").
 * @returns {{ end: number, stop: number }} end -1 if none; stop: where the search ended (code, a blank line, such a $, the end)
 */
function closingDollar(s, from) {
  for (let j = from; j < s.length; j++) {
    const c = s[j];
    if (c === '\\') { j++; continue; }
    if (c === '`') return { end: -1, stop: j };   // math doesn't run into code
    if (c === '\n' && /^\n[ \t]*\n/.test(s.slice(j, j + 64))) return { end: -1, stop: j };
    if (c === '$' && /\s/.test(s[j - 1])) return { end: -1, stop: j };
    if (c === '$' && !/\d/.test(s[j + 1] ?? '') && s[j + 1] !== '$') return { end: j, stop: j };
  }
  return { end: -1, stop: s.length };
}

/**
 * Indented code blocks, as the renderer finds them: a line indented four spaces (or a tab) after a blank
 * line or at the start, outside a list, and the indented or blank lines after it. Start → end offsets.
 */
function indentedCode(s) {
  const blocks = new Map();
  const indented = (line) => /^( {4}|\t)/.test(line);
  let at = 0;
  let prevBlank = true;
  let inList = false;
  let start = -1;
  for (const line of s.split('\n')) {
    const blank = !line.trim();
    if (start > -1 && !(blank || indented(line))) {
      blocks.set(start, at - 1);   // up to the newline before this line
      start = -1;
    }
    if (start < 0 && !blank && indented(line) && prevBlank && !inList) start = at;
    if (!blank && !indented(line)) inList = LIST_ITEM.test(line) || (inList && /^\s/.test(line));
    prevBlank = blank;
    at += line.length + 1;
  }
  if (start > -1) blocks.set(start, s.length);
  return blocks;
}

// ---- drawing the math --------------------------------------------------------------------

/** A definition: r = 3, g = 9.81 (a single name on the left) — remembered as a number for {{…}}. */
const DEFINITION = /^\s*([A-Za-z\u0370-\u03ff](?:_\{?\w+\}?)?)\s*=\s*([^=<>≤≥]+)$/;

/**
 * Math that saves a variable: `A := 2+2` (drawn), `_A := 2+2` or `_A = 2+2` (not drawn),
 * `A := [[…]]` (an input). Else null; `{ error }` for a `$_…$` that saves nothing.
 */
function savingOf(source) {
    let s = source.trim();
    const hidden = s.startsWith('_');
    if (hidden) s = s.slice(1).trimStart();
    let at = s.indexOf(':=');
    let width = 2;
    if (at < 0 && hidden) {
        at = s.search(/(?<![<>!≤≥=])=(?!=)/);
        width = 1;
    }
    const nothing = hidden ? { error: 'a hidden $_…$ saves a variable: $_A := 2+2$' } : null;
    if (at <= 0) return nothing;
    const lhs = s.slice(0, at).trim();
    const rhs = s.slice(at + width).trim();
    let name = null;
    try {
        name = /\{\{/.test(lhs) ? null : nameOf(treeOf(lhs));
    } catch {
        // not a name
    }
    if (name === null || !rhs) return nothing;
    return { hidden, lhs, name, rhs, input: inputOf(rhs) };
}

/** `A = …` drawn as `A ≔ …`: the first relation is the definition's. */
function asDefinition(html, prefix = 'mv') {
    return html
        .replace(`<span class="${prefix}-rel">=</span>`, `<span class="${prefix}-rel ${prefix}-rel-def">≔</span>`)
        .replace(/(aria-label="[^"]*?) equals /, '$1 is defined as ')
        .replace('<mo>=</mo>', '<mo>≔</mo>');
}

/** The input a definition's [[…]] asks for, holding `text`. */
function controlHTML(def, text) {
    const { input, name } = def;
    const attrs = `class="mv-md-input mv-md-${input.kind}" data-mv-var="${escape(name)}" aria-label="${escape(name)}"`;
    if (input.kind === 'dropdown') {
        const options = input.options.map((o) => `<option value="${escape(o)}"${o === text ? ' selected' : ''}>${escape(o)}</option>`);
        return `<select ${attrs}>${options.join('')}</select>`;
    }
    if (input.kind === 'slider') {
        return `<input type="range" ${attrs} min="${input.min}" max="${input.max}" step="${input.step}" value="${escape(text)}">`
            + `<output class="mv-md-output" data-mv-out="${escape(name)}">${escape(text)}</output>`;
    }
    return `<input type="text" ${attrs} value="${escape(text)}" size="${Math.max(4, text.length + 1)}" spellcheck="false" autocomplete="off">`;
}

/**
 * Every piece of math drawn, in reading order: a variable is known to the math after it, and
 * the variables already in `store` (the other parts of the page) to all of it.
 */
function drawAll(markdown, options, store, owner) {
    const { text, math } = extractMath(markdown, options);
    const defs = store ? store.definitions(owner) : new Map();
    const textOf = (def) => (store ? store.textOf(def) : def.text);
    const numbers = { ...(options.scope ?? {}) };   // options.scope and $r = 3$
    const scope = {};                                // what {{…}} sees: those and the saved variables' values
    const mine = new Map();
    const inputs = new Set();
    const trees = [];   // each piece's drawn tree, for finding what a double-click landed on
    const room = { left: MAX_PARTS_IN_TEXT };   // for what the saved variables add to all of the drawings
    // the names (re)defined since a {{…}} last looked: only these, and what uses them, are worked out again
    const stale = new Set([...Object.keys(numbers), ...defs.keys()]);
    const refresh = () => {
        for (const name of stale) {   // a Set is walked to the names added on the way
            delete scope[name];
            delete expressions[name];
            written.delete(name);
            if (!defs.has(name)) scope[name] = numbers[name];
            for (const def of defs.values()) if (namesIn(def).has(name)) stale.add(def.name);
        }
        // values: worked out until nothing more can be (B := 2A before A := 3); x^2 has none, so {{A}} draws A, drawn as x^2
        let pending = [...defs.values()].filter((def) => stale.has(def.name));
        stale.clear();
        while (pending.length) {
            const left = pending.filter((def) => {
                try {
                    const r = calculate(textOf(def), scope);
                    // a number, or a matrix (or list): {{M^2}} works it out
                    if (typeof r.value === 'number' || typeof r.value === 'bigint' || Array.isArray(r.value)) {
                        scope[def.name] = r.exact ? r.text : r.value;
                        return false;
                    }
                } catch {
                    // not (yet) a number
                }
                return true;
            });
            if (left.length === pending.length) break;
            pending = left;
        }
    };
    // every name a definition's text holds (A_1 is A, 1 and A_1; f(x) holds f): when one of them changes, so may its value
    const names = new Map();
    const namesIn = (def) => {
        if (!names.has(def)) {
            const found = new Set();
            try {
                walk(treeOf(textOf(def)), (n) => {
                    if (n.type === 'symbol') found.add(n.value);
                    else if (n.type === 'op' && n.op.startsWith('\\:')) found.add(n.op.slice(2));
                    else if (nameOf(n) !== null) found.add(nameOf(n));
                });
            } catch {
                // an input holding something that doesn't read has no value, whatever changes
            }
            names.set(def, found);
        }
        return names.get(def);
    };
    // the saved variables' expressions, for a CAS block: {{diff(f, x)}} differentiates what f stands for. Written when one is read.
    const expressions = {};
    const written = new Set();
    Object.defineProperty(scope, EXPRESSIONS, { enumerable: true, get() {
        const plain = lookupFor({});
        const space = { left: MAX_PARTS_IN_TEXT };
        for (const name of defs.keys()) {
            if (written.has(name)) continue;
            written.add(name);
            const tree = plain(name);
            if (!tree) continue;
            try {
                expressions[name] = toPostfix(substitute(tree, (n) => (n === name ? null : plain(n)), space).tree);
            } catch {
                // an expression that can't be written as postfix, or is too long: the CAS sees the name
            }
        }
        return expressions;
    } });
    const lookupFor = (drawOpts) => {
        const trees = new Map();
        return (name) => {
            const def = defs.get(name);
            if (!def) return null;
            if (!trees.has(name)) {
                let tree = null;
                try {
                    tree = treeOf(textOf(def), drawOpts);
                } catch {
                    // an input holding something that doesn't read: A is drawn as A
                }
                trees.set(name, tree);
            }
            return trees.get(name);
        };
    };

    const drawItem = (item, i) => {
        const { source, display } = item;
        if (stale.size && source.includes('{{')) refresh();   // not before a block will read them
        const cls = display ? 'mv-md-display' : 'mv-md-math';
        const wrap = (html, extra = '') => `<span class="${cls}${extra}" data-mv-md="${i}">${html}</span>`;
        try {
            const drawOpts = { ...options.math, display, blocks: options.blocks, scope };
            const save = savingOf(source);
            if (save && save.error) throw new Error(save.error);
            if (save) {
                const { name, input, hidden } = save;
                const def = input
                    ? { name, text: input.default, input, key: `input:${JSON.stringify(input)}` }
                    : { name, text: save.rhs, input: null, key: `expr:${save.rhs}`, start: item.start, end: item.end };
                let html = '';
                if (input) {
                    const control = controlHTML(def, textOf(def));
                    html = hidden ? control : `${toHTML(save.lhs, drawOpts)}<span class="mv-md-assign" aria-hidden="true">≔</span>${control}`;
                    inputs.add(i);
                } else {
                    const read = treeOf(save.rhs, drawOpts);   // hidden or not, it has to read
                    if (!hidden) {
                        const rhs = substitute(read, lookupFor(drawOpts), room).tree;
                        const tree = numberTree({ type: 'op', op: '=', args: [bare(treeOf(save.lhs)), rhs.id === undefined ? rhs : bare(rhs)] });
                        trees[i] = tree;
                        html = asDefinition(toHTML(tree, drawOpts), drawOpts.prefix);
                    }
                }
                defs.delete(name);
                defs.set(name, def);
                mine.set(name, def);
                stale.add(name);
                if (hidden && !input) return '';
                return wrap(html, input ? ' mv-md-input-def' : '');
            }
            const { tree, changed } = substitute(treeOf(source, drawOpts), lookupFor(drawOpts), room);
            if (changed) numberTree(tree);
            trees[i] = tree;
            const html = toHTML(tree, drawOpts);
            const known = !changed && options.define !== false ? define(source, numbers, defs) : null;
            if (known !== null) stale.add(known);
            return wrap(html);
        } catch (error) {
            return `<span class="mv-md-error" data-mv-md="${i}" title="${escape(error.message)}"><code>${escape(item.raw)}</code></span>`;
        }
    };
    const drawn = math.map(drawItem);
    return { text, math, drawn, defs: mine, inputs, trees };
}

/** $r = 3$ (or $A = \\begin{pmatrix}…$): remember r (exactly, as the calculator's text) for later {{…}} — unless r is a saved variable. Its name, or null. */
function define(source, numbers, saved) {
    const m = DEFINITION.exec(source);
    if (!m || /\{\{/.test(m[2])) return null;
    const name = m[1].replace(/[{}]/g, '');
    if (saved.has(name)) return null;
    try {
        const r = calculate(m[2], numbers);
        // a number, or a matrix (or list), as for saved variables
        if (typeof r.value === 'number' || typeof r.value === 'bigint' || Array.isArray(r.value)) {
            numbers[name] = r.exact ? r.text : r.value;
            return name;
        }
    } catch {
        // not a number (x = y + 1): nothing to remember
    }
    return null;
}

// ---- the Markdown renderer ----------------------------------------------------------------

const SAFE_URL = /^(https?:|mailto:|#|\/|\.{0,2}\/|[^:]*$)/i;
const safeUrl = (u) => (SAFE_URL.test(u.trim()) ? escape(u.trim()) : '#');

const HELD = /\uE002(\d+)\uE003/g;

/**
 * Inline Markdown: code, links, images, emphasis, breaks. Placeholders pass through. `parts` is shared with
 * a link's label (read by the same function), so what was held outside it still resolves inside it.
 */
function inline(text, options, sourceOf, parts = []) {
  const hold = (html) => {
    parts.push(html);
    return `\uE002${parts.length - 1}\uE003`;
  };
  // an attribute or address: what was held there as its text (a\_b is a_b), math as typed — then escaped once
  const plain = (s) => unescape(sourceOf(s).replace(HELD, (_, n) => (parts[Number(n)] ?? '').replace(/<[^>]*>/g, '')));
  // code spans (math placeholders inside are written back as their source) and backslash escapes, together from the left:
  // in code a \ is a \, and \` opens no code
  const closer = backtickRuns(text);
  const next = /\\([\\`*_{}[\]()#+\-.!|~$<>"'])|`+/g;
  let t = '';
  let at = 0;
  for (let m = next.exec(text); m; m = next.exec(text)) {
    let end = next.lastIndex;
    let html = m[1] === undefined ? null : escape(m[1]);
    if (html === null) {
      const close = closer(end, m[0].length);
      if (close < 0) continue;   // backticks nothing closes are backticks
      html = `<code>${escape(sourceOf(text.slice(end, close).trim()))}</code>`;
      end = close + m[0].length;
    }
    t += text.slice(at, m.index) + hold(html);
    at = next.lastIndex = end;
  }
  t += text.slice(at);
  // autolinks
  t = t.replace(/<((?:https?:\/\/|mailto:)[^\s>]+)>/g, (_, url) => hold(`<a href="${safeUrl(url)}">${escape(url)}</a>`));
  // raw HTML (only with { html: true })
  if (options.html) t = t.replace(/<\/?[A-Za-z][^>]*>/g, (tag) => hold(tag));
  // images and links (a label holds no bracket of its own: a run of [[[[… was read again from every one of them)
  // an address may hold balanced brackets: wiki/Function_(mathematics)
  t = t.replace(/!\[([^\[\]]*)\]\(\s*((?:[^\s()]|\([^\s()]*\))+)(?:\s+"([^"]*)")?\s*\)/g, (_, alt, url, title) =>
    hold(`<img src="${safeUrl(plain(url))}" alt="${escape(plain(alt))}"${title ? ` title="${escape(plain(title))}"` : ''}>`));
  t = t.replace(/\[([^\[\]]+)\]\(\s*((?:[^\s()]|\([^\s()]*\))+)(?:\s+"([^"]*)")?\s*\)/g, (_, label, url, title) =>
    hold(`<a href="${safeUrl(plain(url))}"${title ? ` title="${escape(plain(title))}"` : ''}>${inline(label, options, sourceOf, parts)}</a>`));
  // escaped as text, except an entity reference written as one: &copy; &mdash; &#8212;
  t = t.replace(/&(?!#\d{1,7};|#x[0-9a-f]{1,6};|[a-z][a-z0-9]{1,31};)/gi, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  t = t.replace(/(\*\*\*|___)(?=\S)([\s\S]*?\S)\1/g, '<strong><em>$2</em></strong>');   // ***both***, nested the right way round
  // ***a** b* and ***a* b**: the inner run closes first
  t = t.replace(/(\*\*\*|___)(?=\S)([^*_]*?\S)(\*\*|__)(?![*_])([\s\S]*?\S)(\*|_)(?![*_])/g, '<em><strong>$2</strong>$4</em>');
  t = t.replace(/(\*\*\*|___)(?=\S)([^*_]*?\S)(\*|_)(?![*_])([\s\S]*?\S)(\*\*|__)(?![*_])/g, '<strong><em>$2</em>$4</strong>');
  t = t.replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '<strong>$2</strong>');
  t = t.replace(/(^|[^*\w])\*(?=\S)([\s\S]*?\S)\*(?!\*)/g, '$1<em>$2</em>');
  t = t.replace(/(^|[^_\w])_(?=\S)([\s\S]*?\S)_(?![_\w])/g, '$1<em>$2</em>');
  t = t.replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>');
  t = t.replace(/(?<! ) {2,}\n|\\\n/g, '<br>\n');   // looked for from the first space only: a long run was read again from every one
  // a held piece can hold another (a link's label): resolve until none is left
  for (let k = 0; k < 8 && /\uE002\d+\uE003/.test(t); k++) t = t.replace(HELD, (_, n) => parts[Number(n)] ?? '');
  return t;
}

const BLOCK_START = /^( {0,3})(#{1,6}\s|>|```|~~~|([-*+]|\d{1,9}[.)])\s|(\*[ \t]*){3,}$|(-[ \t]*){3,}$|(_[ \t]*){3,}$)/;
const LIST_ITEM = /^( {0,3})([-*+]|\d{1,9}[.)])(\s+|$)/;
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

/** Does this line end a paragraph? A block starts, but an underline is a heading's and only a list from 1 interrupts:
 *  "The year was\n1986. What a year." stays one paragraph. */
const interrupts = (line) => BLOCK_START.test(line) && !/^ {0,3}[-=]+\s*$/.test(line)
    && !/^ {0,3}(?!1[.)])\d{1,9}[.)]\s/.test(line);

const MAX_NESTING = 100;
/** Empty cells a text's tables may add to rows shorter than their heading (16 KB of 2,000 headings and 4,000 bare |s made 72 MB); past it, rows are left short. */
const MAX_EMPTY_CELLS = 100000;

/** The first line at or after `i` that has something on it. */
function nextWithText(lines, i) {
  while (i < lines.length && !lines[i].trim()) i++;
  return i;
}

/**
 * A heading's text: without the spaces around it and a closing run of #s set off by a space (`# Title ##`).
 * By hand: one pattern for all of it (\s+ … \s*#*\s*$) tried every split of a long run of spaces, cubic in its length.
 */
function headingText(rest) {
  const text = rest.trim();
  let end = text.length;
  while (end > 0 && text[end - 1] === '#') end--;
  if (end === text.length) return text;
  if (end === 0) return '';                                   // only #s
  return /[ \t]/.test(text[end - 1]) ? text.slice(0, end).trimEnd() : text;   // a# and \# keep theirs
}

/** Block Markdown → HTML. */
function blocks(lines, options, sourceOf, depth = 0, empty = { left: MAX_EMPTY_CELLS }) {
  const out = [];
  let i = 0;
  const para = (text) => inline(text, options, sourceOf);
  // quotes in quotes, lists in lists: past any depth a person writes, the rest is a paragraph (a line of 2,500 >s overflowed the stack)
  if (depth > MAX_NESTING) return `<p>${para(lines.join('\n'))}</p>`;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    // fenced code
    const fence = /^ {0,3}(`{3,}|~{3,})\s*([^\s`]*)/.exec(line);
    if (fence) {
      const body = [];
      i++;
      while (i < lines.length && !new RegExp(`^ {0,3}${fence[1][0] === '`' ? '`' : '~'}{${fence[1].length},}\\s*$`).test(lines[i])) body.push(lines[i++]);
      i++;
      const lang = fence[2] ? ` class="language-${escape(fence[2])}"` : '';
      out.push(`<pre><code${lang}>${escape(sourceOf(body.join('\n')))}</code></pre>`);
      continue;
    }
    // ATX heading
    const h = /^ {0,3}(#{1,6})[ \t]+/.exec(line);
    if (h) {
      out.push(`<h${h[1].length}>${para(headingText(line.slice(h[0].length)))}</h${h[1].length}>`);
      i++;
      continue;
    }
    // thematic break
    if (/^ {0,3}((\*[ \t]*){3,}|(-[ \t]*){3,}|(_[ \t]*){3,})$/.test(line)) {
      out.push('<hr>');
      i++;
      continue;
    }
    // block quote
    if (/^ {0,3}>/.test(line)) {
      const body = [];
      while (i < lines.length && lines[i].trim() && (/^ {0,3}>/.test(lines[i]) || body.length)) {
        body.push(lines[i].replace(/^ {0,3}> ?/, ''));
        i++;
      }
      out.push(`<blockquote>\n${blocks(body, options, sourceOf, depth + 1, empty)}\n</blockquote>`);
      continue;
    }
    // list
    const item = LIST_ITEM.exec(line);
    if (item) {
      const ordered = /\d/.test(item[2]);
      const start = ordered ? parseInt(item[2], 10) : 1;
      const items = [];
      let loose = false;
      while (i < lines.length) {
        const m = LIST_ITEM.exec(lines[i]);
        if (!m || /\d/.test(m[2]) !== ordered) break;
        const indent = m[0].length;
        const body = [lines[i].slice(indent)];
        i++;
        while (i < lines.length) {
          const next = lines[i];
          if (!next.trim()) {
            // blank lines inside an item, or between items (then the list is loose)
            const after = nextWithText(lines, i);
            const following = lines[after];
            if (following !== undefined && following.startsWith(' '.repeat(Math.min(indent, 4)))) {
              for (; i < after; i++) body.push('');
              loose = true;
              continue;
            }
            if (following !== undefined && LIST_ITEM.test(following)) loose = true;
            break;
          }
          if (next.startsWith(' '.repeat(Math.min(indent, 4)))) body.push(next.slice(Math.min(indent, 4)));
          else if (LIST_ITEM.test(next) || BLOCK_START.test(next)) break;
          else body.push(next);   // a lazy continuation line
          i++;
        }
        items.push(body);
        const after = nextWithText(lines, i);
        if (after < lines.length && LIST_ITEM.test(lines[after])) i = after;
      }
      const tag = ordered ? 'ol' : 'ul';
      const html = items.map((body) => {
        let inner = blocks(body, options, sourceOf, depth + 1, empty);
        if (!loose) inner = inner.replace(/^<p>([\s\S]*?)<\/p>/, '$1').replace(/\n<p>([\s\S]*?)<\/p>/g, '\n$1');
        return `<li>${inner}</li>`;
      });
      out.push(`<${tag}${ordered && start !== 1 ? ` start="${start}"` : ''}>\n${html.join('\n')}\n</${tag}>`);
      continue;
    }
    // table
    if (line.includes('|') && lines[i + 1] !== undefined && TABLE_RULE.test(lines[i + 1]) && lines[i + 1].includes('-')) {
      const cells = (row) => row.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim());
      const align = cells(lines[i + 1]).map((c) => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : c.startsWith(':') ? 'left' : ''));
      const cell = (tag, c, k) => `<${tag}${align[k] ? ` style="text-align:${align[k]}"` : ''}>${c && para(c)}</${tag}>`;
      const head = cells(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) rows.push(cells(lines[i++]));
      const row = (r) => {
        const missing = Math.min(Math.max(0, head.length - r.length), empty.left);
        empty.left -= missing;
        return `<tr>${[...r.slice(0, head.length), ...Array(missing).fill('')].map((c, k) => cell('td', c, k)).join('')}</tr>`;
      };
      out.push(`<table>\n<thead><tr>${head.map((c, k) => cell('th', c, k)).join('')}</tr></thead>\n<tbody>\n${rows.map(row).join('\n')}\n</tbody>\n</table>`);
      continue;
    }
    // indented code
    if (/^( {4}|\t)/.test(line)) {
      const body = [];
      while (i < lines.length && (/^( {4}|\t)/.test(lines[i]) || !lines[i].trim())) body.push(lines[i++].replace(/^( {4}|\t)/, ''));
      while (body.length && !body[body.length - 1].trim()) body.pop();
      out.push(`<pre><code>${escape(sourceOf(body.join('\n')))}</code></pre>`);
      continue;
    }
    // paragraph (or a setext heading)
    const text = [];
    while (i < lines.length && lines[i].trim() && !(text.length && interrupts(lines[i]))) {
      if (text.length && /^ {0,3}(=+|-+)\s*$/.test(lines[i])) {
        const level = lines[i].trim()[0] === '=' ? 1 : 2;
        out.push(`<h${level}>${para(text.join('\n'))}</h${level}>`);
        text.length = 0;
        i++;
        break;
      }
      text.push(lines[i].replace(/^ {0,3}/, ''));
      i++;
    }
    if (text.length) out.push(`<p>${para(text.join('\n'))}</p>`);
  }
  return out.join('\n');
}

/** The built-in renderer: Markdown → HTML, raw HTML escaped unless options.html. */
export function renderMarkdown(markdown, options = {}, sourceOf = (t) => t) {
  // typed U+E002/U+E003 would be read as held pieces: they become U+FFFD
  return blocks(String(markdown).replace(/\r\n?/g, '\n').replace(/[\uE002\uE003]/g, '\uFFFD').split('\n'), options, sourceOf);
}

// ---- together ---------------------------------------------------------------------------

/** The Markdown around the drawn math. */
function assemble({ text, math, drawn }, options) {
    const sourceOf = (t) => t.replace(PLACEHOLDER, (_, n) => math[Number(n)]?.raw ?? '');
    const html = options.render ? options.render(text) : renderMarkdown(text, options, sourceOf);
    return html
        // inside a tag (an image's alt, a title, a fence's language) math is its source: a drawing there would end the
        // attribute. Renderers write an address's characters as %EE%80%80
        .replace(/<[a-z](?:[^"'<>]|"[^"]*"|'[^']*')*>/gi, (tag) => (/\uE000|%EE%80%80/i.test(tag)
            ? tag.replace(PLACEHOLDER, (_, n) => escape(math[Number(n)]?.raw ?? '')).replace(/%EE%80%80(\d+)%EE%80%81/gi, (_, n) => encodeURIComponent(math[Number(n)]?.raw ?? ''))
            : tag))
        // display math alone in a paragraph is a block of its own
        .replace(new RegExp(`<p>\\s*${OPEN}(\\d+)${CLOSE}\\s*</p>`, 'g'), (whole, n) => (math[Number(n)].display && drawn[Number(n)] ? `<div class="mv-md-block">${drawn[Number(n)]}</div>` : whole))
        .replace(PLACEHOLDER, (_, n) => drawn[Number(n)] ?? '')
        // a paragraph that only saved variables ($_A := 2+2$) leaves nothing behind
        .replace(/<p>\s*<\/p>\n?/g, '');
}

/**
 * Markdown with math → HTML.
 * @param {string} markdown
 * @param {object} [options]
 * @param {object} [options.math] options for each drawing (toHTML's: fnParens, colors …)
 * @param {Function} [options.blocks] the {{…}} handler (default the calculator; casBlocks() for the CAS)
 * @param {object} [options.scope] values for {{…}}: { r: 3 }
 * @param {boolean} [options.define] remember $r = 3$ for later {{…}} (default true)
 * @param {object} [options.variables] a store (createVariables()) whose variables the math may use
 * @param {boolean} [options.html] let raw HTML through (default false: it is shown as text)
 * @param {(markdown: string) => string} [options.render] another Markdown renderer
 * @param {string[]} [options.delimiters] which of '$$', '$', '\\[', '\\(' mark math (default all)
 */
export function markdownToHTML(markdown, options = {}) {
    return assemble(drawAll(markdown, options, options.variables || null), options);
}

const bindings = new WeakMap();
const live = new Set();   // every bound element's binding, to notice the ones taken off the page

/** Parts taken off the page take their variables with them. */
function sweep() {
    for (const b of live) if (b.connected() && !b.element.isConnected) b.stop(true);
}

/**
 * Draw Markdown with math into an element, live: its variables join the page's store
 * (options.variables, default `variables`; false for none), its inputs set them, and its math is
 * drawn again whenever a variable it can see changes. Drawing into the element again replaces it all.
 * Double-clicking a part drawn from a textbox variable edits it ({ editable: { toText } }, toText
 * from 'mathzetta/text'); any other part fires 'inlinemath:select' with where its math is in the
 * Markdown ({ index, start, end, raw }).
 */
export function renderMarkdownInto(element, markdown, options = {}) {
    const store = options.variables === undefined ? pageVariables : options.variables || null;
    sweep();
    const old = bindings.get(element);
    if (old) old.stop(old.store !== store);
    let result = drawAll(markdown, options, store, element);
    element.innerHTML = assemble(result, options);
    if (!store) {
        bindings.delete(element);
        return element;
    }
    store.own(element, result.defs);

    let connected = element.isConnected;
    const redraw = () => {
        const next = drawAll(markdown, options, store, element);
        next.drawn.forEach((html, i) => {
            if (html === result.drawn[i] || next.inputs.has(i)) return;
            const at = element.querySelector(`[data-mv-md="${i}"]`);
            if (at) at.outerHTML = html;
        });
        // inputs for the same variable agree; a slider shows its value
        for (const el of element.querySelectorAll('[data-mv-var], [data-mv-out]')) {
            const def = next.defs.get(el.dataset.mvVar ?? el.dataset.mvOut);
            if (!def) continue;
            const text = store.textOf(def);
            if (el.dataset.mvOut !== undefined) el.textContent = text;
            else if (el.value !== text && el !== el.ownerDocument?.activeElement) el.value = text;
        }
        result = next;
    };
    const onInput = (event) => {
        const el = event.target;
        const name = el && el.dataset && el.dataset.mvVar;
        if (name === undefined || !element.contains(el)) return;
        if (el.type === 'text') {
            try {
                treeOf(el.value, { blocks: options.blocks, scope: {} });
                el.removeAttribute('aria-invalid');
            } catch {
                el.setAttribute('aria-invalid', 'true');   // keeps what it held last
                return;
            }
        }
        store.set(name, el.value);
    };
    // double-click a part: a part that came from a textbox variable is edited there (in place,
    // with options.editable = { toText }; else the textbox is focused); anything else tells the
    // page where that math is in the Markdown, as an 'inlinemath:select' event
    const onDoubleClick = (event) => {
        const part = event.target.closest?.('[data-node]');
        const piece = part && part.closest('[data-mv-md]');
        if (!piece || !element.contains(piece)) return;
        const index = Number(piece.dataset.mvMd);
        const tree = result.trees[index];
        if (!tree) return;
        const id = Number(part.dataset.node);
        const path = pathOf(tree, id) || [];
        // the innermost variable the part sits in
        let at = null;
        for (let k = path.length; k >= 0 && !at; k--) {
            const n = nodeAt(tree, path.slice(0, k));
            if (n && n.from !== undefined) at = { node: n, depth: k };
        }
        const def = at && store.definitions().get(at.node.from);
        if (def && def.input && def.input.kind === 'textbox') {
            event.preventDefault();
            const name = def.name;
            const box = element.ownerDocument.querySelector(`[data-mv-var="${CSS.escape(name)}"]`);
            const toText = options.editable && options.editable.toText;
            if (!toText) {
                if (box) { box.focus(); box.select(); }
                return;
            }
            const named = (n) => treeOf(n);
            const node = nodeAt(tree, path);
            openEditor(part, toText(unexpand(node, named)), {
                label: `Edit ${name}`,
                parse: (text) => treeOf(text, { blocks: options.blocks }),
                commit: (typed) => {
                    const whole = replaceAt(unexpand(at.node, named), path.slice(at.depth), typed);
                    store.set(name, toText(whole));
                },
            });
            return;
        }
        // a saved variable defined here: point at its definition rather than where it is used
        const here = def && result.defs.get(def.name);
        const item = here && here.key === def.key && here.start !== undefined
            ? { ...result.math[index], start: here.start, end: here.end, raw: markdown.slice(here.start, here.end) }
            : result.math[index];
        element.dispatchEvent(new CustomEvent('inlinemath:select', {
            bubbles: true,
            detail: { index, start: item.start, end: item.end, raw: item.raw, source: item.source, id, path },
        }));
    };
    element.addEventListener('input', onInput);
    element.addEventListener('change', onInput);
    element.addEventListener('dblclick', onDoubleClick);
    const unsubscribe = store.subscribe((from) => {
        if (from === element) return;
        if (!element.isConnected) {
            if (connected) stop(true);   // taken off the page: its variables go with it
            return;
        }
        connected = true;
        sweep();
        redraw();
    });
    function stop(drop) {
        unsubscribe();
        element.removeEventListener('input', onInput);
        element.removeEventListener('change', onInput);
        element.removeEventListener('dblclick', onDoubleClick);
        live.delete(binding);
        bindings.delete(element);
        if (drop) store.own(element, null);
    }
    const binding = { element, store, stop, connected: () => connected };
    live.add(binding);
    bindings.set(element, binding);
    return element;
}
