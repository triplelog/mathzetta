/**
 * What more than one test file needs: within() and quick() (an answer or a refusal, within a time) and SQLite
 * (node:sqlite, Node 22.5+; older Nodes skip the tests that run SQL).
 */
import { test, skip, eq } from './harness.js';

/**
 * What `fn` answers (or its error, thrown), which must take less than `ms` on an idle machine. Counted in processor
 * time, the work done: the clock also counts the wait for a turn, so tests failed on a busy machine that had nothing
 * wrong with them. A busy machine's slower cores get three times the limit (what these tests guard against took many
 * times it), and a run over that is tried twice more: the first may have been compiling.
 */
export function within(ms, fn) {
    const most = 3 * ms;
    for (let run = 1; ; run++) {
        const start = process.cpuUsage();
        let answer, error;
        let failed = false;
        try { answer = fn(); } catch (e) { error = e; failed = true; }
        const { user, system } = process.cpuUsage(start);
        const took = Math.round((user + system) / 1000);
        if (took < most) {
            if (failed) throw error;
            return answer;
        }
        if (run === 3 || took > 3 * most) throw new Error(`took ${took} ms of processor time (the limit is ${most})`);
    }
}

/** `fn` holds its own assertion (an answer, or a refusal with `throws`): it must pass, and within `ms`. */
export const quick = (fn, ms = 1500) => { within(ms, fn); };

// node:sqlite prints an ExperimentalWarning on first load: keep it out of the test output.
async function loadSqlite() {
    const emit = process.emitWarning;
    process.emitWarning = (warning, ...rest) => {
        const text = typeof warning === 'string' ? warning : warning?.message;
        if (/SQLite is an experimental feature/.test(text ?? '')) return;
        emit.call(process, warning, ...rest);
    };
    try {
        return (await import('node:sqlite')).DatabaseSync;
    } catch {
        return null;
    } finally {
        process.emitWarning = emit;
    }
}

/** node:sqlite's DatabaseSync, or null where Node has none. */
export const DatabaseSync = await loadSqlite();

/** `test` where node:sqlite is there, else a skip (counted as skipped, not passed). */
export const sqliteTest = DatabaseSync ? test : (name) => skip(name, 'node:sqlite is missing (Node before 22.5)');
