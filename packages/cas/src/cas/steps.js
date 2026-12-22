// Which steps to show, and which to explain; and steps worked on a part, as steps of the whole line (asChain).
//
//   steps: false                      no steps (fastest)
//   steps: true                       every step, explained (the default)
//   steps: 'brief'                    only the steps that carry the idea (see DETAIL): the product rule, not the sum
//                                     rule; the substitution, not taking a number out; arithmetic folded in
//   steps: 'full'                     every step: d/dx x = 1 on its own, and a line of arithmetic and collecting
//                                     like terms as two (the numbers worked out first)
//   steps: { show, hide, explain, detail }
//     show:    'all' or a list of rule ids and tags      steps to keep
//     hide:    a list of rule ids and tags                steps to fold away (after show)
//     explain: true | false | a list of ids and tags     which steps get their explanation
//     detail:  'full' | 'normal' | 'brief'               a preset for hide
//
// A hidden step is never lost: its change is folded into the next shown step,
// so each shown step goes from where the last one ended (the `from` of every
// step is the `to` of the one before). A shown step that absorbed hidden ones
// lists them in `also`.

/**
 * Tags each detail level hides. Rules tag themselves (see rules/*.yaml): `minor` is a step a quick solution leaves
 * out (the sum rule, a constant's derivative, moving terms); `detail` one only the full level shows.
 */
export const DETAIL = {
  full: [],
  normal: ['hidden', 'detail'],
  brief: ['hidden', 'detail', 'minor', 'tidy', 'arithmetic', 'value'],
};

const matches = (step, list) => list === 'all' || list === '*' || (Array.isArray(list) && list.some((x) => x === step.id || step.tags?.includes(x)));

/** Normalize the `steps` option. */
export function stepOptions(option) {
  if (option === false) return null;
  if (option === undefined || option === true) return { show: 'all', hide: DETAIL.normal, explain: true, detail: 'normal' };
  if (typeof option === 'string') {
    if (!DETAIL[option]) throw new Error(`steps: "${option}" is not one of ${Object.keys(DETAIL).join(', ')}`);
    return { show: 'all', hide: DETAIL[option], explain: true, detail: option };
  }
  const detail = option.detail ?? 'normal';
  if (!DETAIL[detail]) throw new Error(`steps.detail: "${detail}" is not one of ${Object.keys(DETAIL).join(', ')}`);
  return {
    show: option.show ?? 'all',
    hide: [...DETAIL[detail], ...(option.hide ?? [])],
    explain: option.explain ?? true,
    detail,
  };
}

/**
 * d/dx x = 1 is never a step of its own: where a step leaves a dx/dx factor (the chain rule's inner
 * derivative when the inside is just x: sin x → cos x · dx/dx), the "Derivative of the variable" step that
 * follows is folded into it, so it goes straight to cos x and says why.
 */
function foldVariableDerivatives(raw) {
  const out = [];
  for (const step of raw) {
    const prev = out[out.length - 1];
    const leftover = step.id === 'd-variable' && prev && /^(\S+) \1 der$/.test(step.before ?? '') && ` ${prev.after ?? ''} `.includes(` ${step.before} `);
    if (!leftover) { out.push(step); continue; }
    const folded = { ...prev, to: step.to };
    // what the earlier step wrote, with dx/dx as 1 and the ·1 gone: cos x · dx/dx → cos x, 3 · dx/dx → 3
    if (prev.after) folded.after = ` ${prev.after} `.replace(` ${step.before} `, ' 1 ').replace(/ 1 \*(?= )/g, '').trim();
    if (prev.explanation) {
      const v = step.before.split(' ')[0];
      // said once, however many dx/dx the step left (x^x leaves two)
      const said = ` The derivative of ${v} is 1.`;
      folded.explanation = prev.explanation.endsWith(`the derivative of ${v}.`)
        ? `${prev.explanation.slice(0, -1)}, which is 1.`
        : prev.explanation.endsWith(said) || prev.explanation.endsWith(`the derivative of ${v}, which is 1.`) ? prev.explanation : `${prev.explanation}${said}`;
    }
    out[out.length - 1] = folded;
  }
  return out;
}

/** The raw steps → the ones asked for. */
export function selectSteps(raw, options) {
  if (!options) return [];
  // the full level shows what the others do in passing: d/dx x = 1 as a step, a tidy line as two (options.split)
  if (options.detail === 'full') raw = options.split ? raw.flatMap(options.split) : raw;
  else raw = foldVariableDerivatives(raw);
  const out = [];
  let pending = null;   // hidden steps not yet folded into a shown one
  for (const step of raw) {
    const shown = matches(step, options.show) && !matches(step, options.hide);
    if (!shown) {
      pending = pending ?? { from: step.from, ids: [] };
      pending.ids.push(step.id);
      continue;
    }
    const s = { ...step };
    if (pending) {
      s.from = pending.from;
      s.also = pending.ids;
      // The highlighted part belongs to the expression before this step, not before the hidden ones.
      s.path = null;
      pending = null;
    }
    const explain = options.explain === true || (options.explain !== false && matches(step, options.explain));
    if (!explain) delete s.explanation;
    out.push(s);
  }
  // Hidden steps at the end belong to the last shown one (if every step was hidden, there are none).
  if (pending && out.length) {
    const last = out[out.length - 1];
    last.to = raw[raw.length - 1].to;
    last.also = [...(last.also ?? []), ...pending.ids];
  }
  return out;
}

const GONE = new Set(['solve.reject', 'solve.never', 'solve.no-real', 'solve.no-zeros']);

/**
 * Steps worked on parts of a line, as a chain over the whole line: each step's `from` is the `to` before it.
 * A solver works one branch of "… or …" at a time, and a limit one part of its expression, so their own steps name
 * only that part; a list of them cannot be shown line under line. Here each is found in the line so far and put
 * back, and `path` says where it was. A rejected answer, or a branch with no solution (GONE, from = to), leaves the
 * line. A step whose `from` is nowhere in the line (the same thing in another order of terms) starts again from it.
 * @param {object[]} raw steps with `from`/`to` as postfix
 * @param {object} start the line the first step starts from (a node)
 * @param {{ parse, replaceAt }} tools from expr.js (passed in: this file has no imports)
 */
export function asChain(raw, start, { parse, replaceAt }) {
  // -(x - 2)²/4 = 0, solved as x - 2 = 0: the branch it is
  const powered = (n) => (n.token === 'neg' || (n.token === '/' && n.args[1].type === 'num') ? powered(n.args[0]) : n.token === '*' && n.args[0].type === 'num' ? powered(n.args[1]) : n.token === '^' ? n.args[0] : n);
  const findPower = (root, text, path = []) => {
    if (root.type !== 'op') return null;
    if (root.token === '=' && `${powered(root.args[0]).s} ${root.args[1].s} =` === text) return path;
    if (root.token !== '|') return null;
    return findPower(root.args[0], text, path.concat(0)) ?? findPower(root.args[1], text, path.concat(1));
  };
  const find = (root, text, path = []) => {
    if (root.s === text) return path;
    if (root.type !== 'op') return null;
    for (let i = 0; i < root.args.length; i++) {
      const found = find(root.args[i], text, path.concat(i));
      if (found) return found;
    }
    return null;
  };
  const partAt = (root, path) => path.reduce((n, i) => n.args[i], root);
  let line = start;
  const out = [];
  for (const step of raw) {
    let at = find(line, step.from) ?? findPower(line, step.from);
    if (!at) {
      try { line = parse(step.from); } catch { out.push(step); continue; }
      at = [];
    }
    const before = line;
    if (GONE.has(step.id) && step.to === step.from) {
      // the branch that failed its check, or can't be true, goes; the last one standing stays on the line, with the reason beside it
      for (let gone = at; gone?.length && partAt(line, gone.slice(0, -1)).op === '|'; gone = find(line, step.from)) {
        const up = gone.slice(0, -1);
        line = replaceAt(line, up, partAt(line, up).args[1 - gone[gone.length - 1]]);
      }
    } else if (step.to !== step.from) {
      let to;
      try { to = parse(step.to); } catch { out.push(step); continue; }
      line = at.length ? replaceAt(line, at, to) : to;
    }
    out.push({ ...step, from: before.s, to: line.s, path: at.length ? [...at, ...(step.path ?? [])] : step.path });
  }
  return out;
}
