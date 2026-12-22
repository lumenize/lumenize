#!/usr/bin/env node
/**
 * Apply and restore named mutations, so a mutation check can't corrupt the tree it tests.
 *
 *   node scripts/mutate.mjs list    <table.mjs>
 *   node scripts/mutate.mjs apply   <table.mjs> <name>
 *   node scripts/mutate.mjs restore <table.mjs> <name>
 *   node scripts/mutate.mjs run     <table.mjs> <name> -- <command> [args…]
 *
 * A table is a throwaway module, usually in a session's scratchpad, mapping each mutation's name
 * to one or more exact-match edits, with paths relative to the repo root, and optionally the
 * failure `run` must see to call it caught:
 *
 *   export default {
 *     'no-grace': { edits: [{ file: 'packages/mesh/src/client-gateway.ts',
 *                             from: 'this.#startGracePeriod(name);',
 *                             to: '// MUTATION no-grace' }],
 *                   expect: /✗ limb 2 —/ },
 *   };
 *
 * The safety `.claude/rules/testing.md` asks for:
 * - **Exact counts both ways.** An edit applies only if its `from` occurs exactly once in its file
 *   and its `to` will then occur exactly once, so the restore can find it; a `from` that also ends
 *   some other statement is refused, not half-applied. Neither string may be empty: to delete a
 *   line, replace it with a marker comment. Every edit is checked before any file is written.
 * - **No restore over someone else's change.** Apply records each file's hash; restore refuses a
 *   file whose content changed since, so an edit made under a mutation is never reversed blindly.
 * - **One mutation at a time per repo**, recorded in a state file under the OS temp directory.
 * - **`run` always restores**, when the command fails, when it passes, and on Ctrl-C, which it
 *   forwards to the command and reports as no verdict. The command runs as a child the event loop
 *   waits on, so a signal is handled while it runs rather than after.
 *
 * `run` exits 0 when the command FAILED, meaning the mutation was caught, and 1 when it passed,
 * meaning the mutation survived. It exits 2 when it REFUSED, with no verdict: an edit failed its
 * counts, or the command could not start, as when it exits 126 or 127, a shell's codes for that.
 * It exits 130 when interrupted. A loop around it must tell 2 from 1, or a mutation that never ran
 * reads as a survivor.
 *
 * A command fails for reasons a mutation did not cause: a scenario that cannot load its imports,
 * or vitest run from a directory where it collects no file. So an entry SHOULD name `expect`, a
 * string or a RegExp its output must contain once ANSI colours are stripped. The command's output
 * is then copied through and read, and a failure that never shows it exits 2, with no verdict.
 * Without `expect`, whether the RIGHT test failed is the caller's to read.
 *
 * A vitest run whose `-t` filter matches no test skips every one and passes, which reads as a
 * survivor. With `expect` the output is read for that too, and such a run exits 2.
 */
import { createHash } from 'node:crypto';
import { execSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = execSync('git rev-parse --show-toplevel', { encoding: 'utf8' }).trim();
const STATE = join(tmpdir(), 'lumenize-mutate', `${createHash('sha256').update(ROOT).digest('hex').slice(0, 16)}.json`);

const sha = (text) => createHash('sha256').update(text).digest('hex');
const count = (text, needle) => text.split(needle).length - 1;

function fail(message) {
  const what = command === 'run' && name ? `"${name}" was REFUSED, with no verdict` : 'REFUSED';
  console.error(`mutate: ${what}: ${message}`);
  process.exit(2);
}

/** @returns {Promise<Record<string, { edits: Array<{ file: string, from: string, to: string }>, expect?: string | RegExp }>>} */
async function loadTable(path) {
  if (!path) fail('name a table module');
  const table = (await import(pathToFileURL(resolve(path)).href)).default;
  if (!table || typeof table !== 'object') fail(`${path} has no default export`);
  return table;
}

function mutationOf(table, name) {
  const m = table[name];
  if (!m || !Array.isArray(m.edits) || m.edits.length === 0) {
    fail(`no mutation "${name}"; the table has: ${Object.keys(table).join(', ')}`);
  }
  if (m.expect !== undefined && !(m.expect instanceof RegExp) && (typeof m.expect !== 'string' || m.expect === '')) {
    fail(`"${name}": expect must be a non-empty string or a RegExp`);
  }
  return m;
}

/** Whether `output`, with ANSI colours stripped, shows `expect`. */
function shows(output, expect) {
  const plain = output.replace(/\x1b\[[0-9;]*m/g, '');
  if (typeof expect === 'string') return plain.includes(expect);
  expect.lastIndex = 0;
  return expect.test(plain);
}

/** Rewrite every edit's file, checking every count before writing anything. */
function rewrite(edits, direction) {
  const files = new Map();
  for (const edit of edits) {
    const path = join(ROOT, edit.file);
    if (!files.has(path)) {
      if (!existsSync(path)) fail(`${edit.file} does not exist`);
      files.set(path, readFileSync(path, 'utf8'));
    }
    const [needle, replacement] = direction === 'apply' ? [edit.from, edit.to] : [edit.to, edit.from];
    if (!edit.from || !edit.to) fail(`${edit.file}: an edit's from and to must both be non-empty`);
    const text = files.get(path);
    const n = count(text, needle);
    if (n !== 1) {
      fail(`${direction}: ${edit.file} has ${n} matches for ${JSON.stringify(needle.slice(0, 80))}, ` +
        'and needs exactly 1. Nothing was written.');
    }
    const next = text.replace(needle, () => replacement);
    if (direction === 'apply' && count(next, replacement) !== 1) {
      fail(`apply: ${edit.file} would hold ${JSON.stringify(replacement.slice(0, 80))} ` +
        `${count(next, replacement)} times, so the restore could not find it. Nothing was written.`);
    }
    files.set(path, next);
  }
  for (const [path, text] of files) writeFileSync(path, text);
  return [...files.keys()];
}

function apply(table, name) {
  if (existsSync(STATE)) {
    const state = JSON.parse(readFileSync(STATE, 'utf8'));
    fail(`"${state.name}" is still applied; restore it first`);
  }
  const written = rewrite(mutationOf(table, name).edits, 'apply');
  mkdirSync(join(tmpdir(), 'lumenize-mutate'), { recursive: true });
  const hashes = Object.fromEntries(written.map((p) => [p, sha(readFileSync(p, 'utf8'))]));
  writeFileSync(STATE, JSON.stringify({ name, hashes }));
  console.error(`mutate: applied "${name}" to ${written.map((p) => p.slice(ROOT.length + 1)).join(', ')}`);
}

function restore(table, name) {
  if (!existsSync(STATE)) fail(`nothing is applied`);
  const state = JSON.parse(readFileSync(STATE, 'utf8'));
  if (state.name !== name) fail(`"${state.name}" is applied, not "${name}"`);
  for (const [path, hash] of Object.entries(state.hashes)) {
    if (sha(readFileSync(path, 'utf8')) !== hash) {
      fail(`${path.slice(ROOT.length + 1)} changed after "${name}" was applied; restore it by hand`);
    }
  }
  const written = rewrite(mutationOf(table, name).edits, 'restore');
  rmSync(STATE);
  console.error(`mutate: restored "${name}" in ${written.map((p) => p.slice(ROOT.length + 1)).join(', ')}`);
}

const [command, tablePath, name, ...rest] = process.argv.slice(2);
const table = await loadTable(tablePath);
switch (command) {
  case 'list':
    for (const [n, m] of Object.entries(table)) {
      console.log(`${n}\t${m.edits.map((e) => e.file).join(', ')}${m.expect === undefined ? '' : `\texpects ${m.expect}`}`);
    }
    break;
  case 'apply':
    apply(table, name);
    break;
  case 'restore':
    restore(table, name);
    break;
  case 'run': {
    const argv = rest[0] === '--' ? rest.slice(1) : rest;
    if (argv.length === 0) fail('run needs a command after --');
    const { expect } = mutationOf(table, name);
    apply(table, name);
    // With `expect`, the output is copied through as it arrives and kept, so it can be read.
    const child = spawn(argv[0], argv.slice(1), { stdio: expect === undefined ? 'inherit' : ['inherit', 'pipe', 'pipe'] });
    let output = '';
    if (expect !== undefined) {
      child.stdout.on('data', (chunk) => { output += chunk; process.stdout.write(chunk); });
      child.stderr.on('data', (chunk) => { output += chunk; process.stderr.write(chunk); });
    }
    let interrupted;
    for (const signal of ['SIGINT', 'SIGTERM']) {
      process.on(signal, () => { interrupted = signal; child.kill(signal); });
    }
    let notStarted;
    const status = await new Promise((done) => {
      // `close` comes once the piped output has drained. A grandchild still holding the pipe
      // would delay it for good, so the exit's code is taken a few seconds later regardless.
      child.on('exit', (code) => { setTimeout(() => done(code), 5_000); });
      child.on('close', (code) => done(code));
      child.on('error', (e) => { notStarted = `could not start ${argv[0]}: ${e.message}`; done(null); });
    });
    restore(table, name);
    if (notStarted) fail(notStarted);
    if (interrupted) {
      console.error(`mutate: "${name}" was interrupted by ${interrupted}; restored, with no verdict`);
      process.exit(130);
    }
    if (status === 126 || status === 127) fail(`the command exited ${status}, as a shell does for a command it could not run`);
    const caught = status !== 0;
    if (!caught && shows(output, /^\s*Tests\s+\d+ skipped \(\d+\)\s*$/m)) fail('the command passed, but it skipped every test, so its filter matches none');
    if (caught && expect !== undefined && !shows(output, expect)) {
      fail(`the command exited ${status}, but its output never showed ${expect}, so something else failed it`);
    }
    console.error(`mutate: "${name}" ${caught ? `was CAUGHT (the command exited ${status}${expect === undefined ? '' : ` and showed ${expect}`})` : 'SURVIVED (the command passed)'}`);
    process.exit(caught ? 0 : 1);
  }
  default:
    fail('usage: mutate.mjs list|apply|restore <table.mjs> [name] | run <table.mjs> <name> -- <command…>');
}
