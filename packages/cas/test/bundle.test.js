// dist/cas.esm.min.js (npm run build): both entries in one file, for a page's import map.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { suite, test, equal, assert, deepEqual } from './harness.js';
import * as cas from '../src/cas/index.js';
import * as engine from '../src/index.js';

const file = fileURLToPath(new URL('../dist/cas.esm.min.js', import.meta.url));
const bundle = existsSync(file) ? await import('../dist/cas.esm.min.js') : null;
const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

suite('the one-file build', () => {
  test('the two entries share no export name (the bundle re-exports both whole)', () => {
    deepEqual(Object.keys(cas).filter((k) => k in engine), []);
  });
  test('dist/cas.esm.min.js is built, at this version', () => {
    assert(bundle, 'dist/cas.esm.min.js is missing: npm run build');
    assert(readFileSync(file, 'utf8').startsWith(`/* MathZetta CAS ${version} `), 'dist/cas.esm.min.js is from another version: npm run build');
  });
  test('it exports everything both entries do', () => {
    if (!bundle) return;
    deepEqual(Object.keys(bundle).sort(), [...Object.keys(cas), ...Object.keys(engine)].sort());
  });
  test('and it works: the CAS and the engine in it are one', () => {
    if (!bundle) return;
    const c = bundle.createCAS();
    equal(c.solve('x 2 ^ 5 x * - 6 + 0 =', 'x').text, 'x = 2 or x = 3');
    equal(c.diff(bundle.fromPostfix('x 3 ^'.split(' ')), 'x').text, cas.createCAS().diff('x 3 ^', 'x').text);
    equal(bundle.op('+', [bundle.sym('x'), bundle.sym('y')]).s, 'x y +');
  });
});
