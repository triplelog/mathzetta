#!/usr/bin/env node
/**
 * `npm run build` — MathZetta CAS as one file, for a page:
 *
 *   dist/cas.esm.min.js   an ES module, minified, with both entries inside: everything '@mathzetta/cas' exports
 *                         (createCAS, CasError, MESSAGES …) and everything '@mathzetta/cas/engine' exports (op, sym,
 *                         fromPostfix, RuleSet, parseYaml …). A buildless page maps both names to it with an import
 *                         map, and gets one request in place of one per source file:
 *
 *     <script type="importmap">{ "imports": {
 *       "@mathzetta/cas": "https://cdn.jsdelivr.net/npm/@mathzetta/cas@0.3/dist/cas.esm.min.js",
 *       "@mathzetta/cas/engine": "https://cdn.jsdelivr.net/npm/@mathzetta/cas@0.3/dist/cas.esm.min.js"
 *     } }</script>
 *
 * Node and bundlers keep importing the sources (package.json "exports"); the rule files (rules/) are not inside:
 * the CAS's own are (src/cas/default-rules.js), and a page that wants the YAML fetches it.
 */
import { rollup } from 'rollup';
import terser from '@rollup/plugin-terser';
import { readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIST = join(ROOT, 'dist');
const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'));
const ENTRY = '\0cas-bundle';
// the two entries share no export name (test/bundle.test.js holds them to that), so both can be re-exported whole
const both = {
    name: 'both-entries',
    resolveId: (id) => (id === ENTRY ? id : null),
    load: (id) => (id === ENTRY ? `export * from ${JSON.stringify(join(ROOT, 'src/cas/index.js'))};\nexport * from ${JSON.stringify(join(ROOT, 'src/index.js'))};\n` : null),
};

await rm(DIST, { recursive: true, force: true });
const bundle = await rollup({ input: ENTRY, plugins: [both], onwarn: (w, warn) => { if (w.code !== 'CIRCULAR_DEPENDENCY') warn(w); } });
await bundle.write({
    file: join(DIST, 'cas.esm.min.js'), format: 'es',
    banner: `/* MathZetta CAS ${pkg.version} — MIT license; @mathzetta/cas and @mathzetta/cas/engine in one file */`,
    plugins: [terser({ format: { comments: /MIT license/ } })],
});
await bundle.close();
console.log(`dist/cas.esm.min.js: ${Math.round((await stat(join(DIST, 'cas.esm.min.js'))).size / 1024)} KB`);
