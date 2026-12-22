// Compiling a rule spec into something the matcher can use fast.
//
// A spec looks like:
//
//   id: add-zero
//   pattern: "a 0 +"          # numeric leaves are literals, others are slots
//   when: { a: [isNumber] }   # per-slot predicates
//   require: [[sameAs, a, b]] # cross-slot relations
//   output: "a"
//   explain: "Adding 0 leaves {a} unchanged."
//   commutative: true         # also register the mirrored operand orders
//   fold: true                # evaluate the result numerically where possible
//
// Compilation produces one or more *bindings*. A binding is a structure key
// plus what each `_` position means. Commutativity needs separate bindings
// rather than a flag, because swapping the operands of a nested operation
// changes the shape itself: `a b c + *` is "_ _ _ + *", but its mirror
// `b c + a *` is "_ _ + _ *".

import { parse, op, num, sym, isOp, isNum, depth as exprDepth, ExprError } from './expr.js';
import { getOperator, isOperator } from './ops.js';
import { partKeys, shapeKey, shapeLeaves } from './keys.js';
import { normalizeCheck, getPredicate, getRelation } from './predicates.js';

export const MAX_VARIANTS = 64;

/** Rules with no explicit mode are simplification rules. */
export const DEFAULT_MODE = 'simplify';

export class RuleError extends Error {
  constructor(message, ruleId) {
    super(ruleId ? `rule "${ruleId}": ${message}` : message);
    this.name = 'RuleError';
    this.ruleId = ruleId;
  }
}

const SLOT_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** How a single `_` position in a key is constrained. */
function classifyPatternLeaf(node, id) {
  if (isNum(node)) return { literal: node.value };
  const token = node.token;
  if (token.startsWith('=')) {
    const raw = token.slice(1);
    if (raw === '') throw new RuleError('"=" needs an operand after it', id);
    return { token: raw };
  }
  if (!SLOT_NAME.test(token)) {
    throw new RuleError(`"${token}" is not a usable slot name; use letters, digits and _`, id);
  }
  if (isOperator(token)) {
    throw new RuleError(`slot name "${token}" collides with an operator`, id);
  }
  return { name: token };
}

function cartesian(lists) {
  let out = [[]];
  for (const list of lists) {
    const next = [];
    for (const prefix of out) for (const item of list) next.push(prefix.concat([item]));
    out = next;
    if (out.length > MAX_VARIANTS) return out.slice(0, MAX_VARIANTS);
  }
  return out;
}

/** Every operand ordering of `node` reachable by swapping commutative pairs. */
function orderings(node) {
  if (!isOp(node)) return [node];
  const perChild = node.args.map(orderings);
  const def = getOperator(node.op);
  const out = [];
  for (const args of cartesian(perChild)) {
    out.push(op(node.op, args));
    if (def.commutative && args.length === 2 && args[0].s !== args[1].s) {
      out.push(op(node.op, [args[1], args[0]]));
    }
    if (out.length >= MAX_VARIANTS) break;
  }
  return out;
}

function compileWhen(spec, slotNames, id) {
  const when = [];
  const raw = spec.when || {};
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new RuleError('"when" must map slot names to lists of requirements', id);
  }
  for (const [slot, entries] of Object.entries(raw)) {
    if (!slotNames.has(slot)) {
      throw new RuleError(`"when" mentions "${slot}", which is not a slot in the pattern`, id);
    }
    const list = Array.isArray(entries) ? entries : [entries];
    for (const entry of list) {
      const { name, args } = normalizeCheck(entry);
      const pred = getPredicate(name);
      if (!pred) throw new RuleError(`unknown requirement "${name}"`, id);
      when.push({ slot, name, args, fn: pred.fn });
    }
  }
  return when;
}

function compileRequire(spec, slotNames, id) {
  const out = [];
  const raw = spec.require || [];
  if (!Array.isArray(raw)) throw new RuleError('"require" must be a list of relations', id);
  for (const entry of raw) {
    const { name, args } = normalizeCheck(entry);
    const rel = getRelation(name);
    if (!rel) throw new RuleError(`unknown relation "${name}"`, id);
    if (args.length < 2) throw new RuleError(`relation "${name}" needs at least two operands`, id);
    for (const a of args) {
      if (typeof a === 'string' && !slotNames.has(a) && SLOT_NAME.test(a)) {
        throw new RuleError(`relation "${name}" mentions "${a}", which is not a slot in the pattern`, id);
      }
    }
    out.push({ name, args, fn: rel.fn });
  }
  return out;
}

/** Turn output postfix into a template tree with slot holes punched in it. */
function compileOutput(text, slotNames, id) {
  let tree;
  try {
    tree = parse(text);
  } catch (err) {
    throw new RuleError(`bad output "${text}": ${err.message}`, id);
  }
  const convert = (node) => {
    if (isOp(node)) return { kind: 'op', op: node.op, args: node.args.map(convert) };
    if (isNum(node)) return { kind: 'const', node };
    if (slotNames.has(node.token)) return { kind: 'slot', name: node.token };
    if (node.token.startsWith('=')) return { kind: 'const', node: sym(node.token.slice(1)) };
    // Not a slot and not a number: a free symbol such as `pi`. Legal, but the
    // editor surfaces it since it is usually a typo'd slot name.
    return { kind: 'const', node, free: true };
  };
  return convert(tree);
}

export function freeSymbols(template, out = []) {
  if (template.kind === 'op') template.args.forEach((a) => freeSymbols(a, out));
  else if (template.kind === 'const' && template.free) out.push(template.node.token);
  return out;
}

/**
 * @param {object} spec raw rule, straight out of YAML
 * @returns compiled rule with `bindings` ready for indexing
 */
export function compileRule(spec) {
  if (!spec || typeof spec !== 'object') throw new RuleError('rule must be a mapping');
  const id = spec.id || spec.name;
  if (!id) throw new RuleError('rule needs an id');
  if (!spec.pattern) throw new RuleError('rule needs a pattern', id);
  if (spec.output === undefined || spec.output === null) throw new RuleError('rule needs an output', id);

  let pattern;
  try {
    pattern = parse(String(spec.pattern));
  } catch (err) {
    if (err instanceof ExprError) throw new RuleError(`bad pattern: ${err.message}`, id);
    throw err;
  }

  const positions = shapeLeaves(pattern).map((leafNode) => classifyPatternLeaf(leafNode, id));
  const slotNames = new Set(positions.filter((p) => p.name).map((p) => p.name));

  const when = compileWhen(spec, slotNames, id);
  const require = compileRequire(spec, slotNames, id);
  const output = compileOutput(String(spec.output), slotNames, id);

  const trees = spec.commutative ? orderings(pattern) : [pattern];
  const bindings = [];
  const seen = new Set();
  for (const tree of trees) {
    const key = shapeKey(tree);
    const slots = shapeLeaves(tree).map((leafNode) => classifyPatternLeaf(leafNode, id));
    const sig = key + '\0' + slots.map((s) => (s.name ?? (s.literal !== undefined ? `#${s.literal}` : `=${s.token}`))).join(',');
    if (seen.has(sig)) continue;
    seen.add(sig);
    bindings.push({ key, slots, parts: partKeys(tree) });
  }

  const rule = {
    id: String(id),
    name: spec.name ? String(spec.name) : String(id),
    pattern: String(spec.pattern),
    patternTree: pattern,
    output: String(spec.output),
    outputTemplate: output,
    explain: spec.explain ? String(spec.explain).trim() : '',
    // Which mode this rule belongs to. Rules are not mixed across modes:
    // differentiating breaks derivatives down, simplifying tidies up, and
    // interleaving them makes traces hard to follow.
    mode: spec.mode ? String(spec.mode) : DEFAULT_MODE,
    tags: Array.isArray(spec.tags) ? spec.tags.map(String) : [],
    priority: Number.isFinite(spec.priority) ? spec.priority : 0,
    fold: !!spec.fold,
    commutative: !!spec.commutative,
    enabled: spec.enabled === undefined ? true : !!spec.enabled,
    when,
    require,
    slots: [...slotNames],
    depth: exprDepth(pattern),
    bindings,
    freeSymbols: freeSymbols(output),
    source: spec,
  };
  for (const b of bindings) b.rule = rule;
  return rule;
}

/** Round-trip a compiled rule back to a plain object for YAML output. */
export function ruleToSpec(rule) {
  const when = {};
  for (const w of rule.when) {
    (when[w.slot] ||= []).push(w.args.length ? [w.name, ...w.args] : w.name);
  }
  const spec = { id: rule.id };
  if (rule.name !== rule.id) spec.name = rule.name;
  if (rule.mode !== DEFAULT_MODE) spec.mode = rule.mode;
  spec.pattern = rule.pattern;
  if (Object.keys(when).length) spec.when = when;
  if (rule.require.length) spec.require = rule.require.map((r) => [r.name, ...r.args]);
  spec.output = rule.output;
  if (rule.explain) spec.explain = rule.explain;
  if (rule.fold) spec.fold = true;
  if (rule.commutative) spec.commutative = true;
  if (rule.priority) spec.priority = rule.priority;
  if (rule.tags.length) spec.tags = rule.tags;
  if (!rule.enabled) spec.enabled = false;
  return spec;
}

export { num, sym };
