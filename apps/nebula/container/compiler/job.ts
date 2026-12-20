/**
 * The in-container build job — every build-like step runs HERE, and the Worker only
 * orchestrates and stores (tasks/archive/nebula-move-compilers-out-of-the-worker.md, the prime
 * directive). `./main.ts` is the entry, bundled to `/build/job.cjs` at image build; the Galaxy
 * execs `node /build/job.cjs` against the FUSE-mounted `/workspace` and parses the report
 * line off stdout. This module only exports {@link runJob}, so a test can import it without
 * running a job.
 *
 * Five steps, in order. Two gates: a failed ontology compile skips the bundle, so a page never
 * lands over types that did not compile, and a refusal of the source check skips the bundle and
 * the row, so a build holding what Vapor drops never lands. A type finding never stops the bundle:
 * `@vitejs/plugin-vue` transpiles rather than type-checks, so a `.vue` carrying a real TS2339 still
 * produces a `dist`, and stopping there would make the model's preview override unreachable by
 * construction.
 *
 *   1. ontology    — when the host passed ONTOLOGY_VERSION: read every file of `src/ontology/`
 *                    and compile its `types.d.ts` beside its `_platform.d.ts`. `version` is
 *                    HOST-computed and passed IN, never read back out: it keys the Star's
 *                    Worker Loader cache, and the host checks the row against it, by hashing
 *                    the row's files, before the row lands.
 *   2. typeCheck   — both SFC passes over every `.vue` under `src/`, and a check of every `.ts`
 *                    under `src/ontology/`, under the image's own `tsconfig.json` (see
 *                    ./sfc-check). `checked` lists what tsc actually looked at, so a file
 *                    written, checked and unimplicated is KNOWN CLEAN. No `ok` — advisory by
 *                    type, the model judges the findings.
 *   3. sourceCheck — `./vapor-check` over every source file in the Workspace but `dist/`,
 *                    `node_modules/` and the dot-folders. A refusal, or a check that could not
 *                    run, skips steps 4 and 5.
 *   4. bundle      — `vite build --config` on the image's own `vite.config.ts` (the baked image
 *                    deps at `/node_modules`, per the Dockerfile header), skipped when step 1 ran
 *                    and failed. Then `./render-check` reads the chunks vite's manifest names:
 *                    a chunk holding Vue's virtual-DOM renderer is a `vdom-in-bundle` refusal
 *                    of step 3, and skips step 5.
 *   5. the row     — when step 1 compiled: bundle the folder's `index.ts` alone (./ontology-bundle),
 *                    then write the row JSON at ROW_PATH in the mount, carrying the compile,
 *                    every file the step read and the bundle. The Galaxy reads it back
 *                    host-side with `ws.fs.readFile`; `runtime.exec` returns only stdio, and a
 *                    bulky emitted module has no reader in the model's tool result. A bundle
 *                    that fails turns step 1 into a failure, so the build does not land.
 *
 * The report rides ONE stdout line prefixed REPORT_MARKER; step tails are bounded
 * RAW output (never summarized — line numbers and error codes are what a model
 * reads fluently).
 */
import { spawnSync } from 'node:child_process';
import { chownSync, readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { compileOntologyVersion } from '../../src/ontology-compile';
import type { CompiledOntologyVersion, OntologyVersionRow } from '../../src/ontology-compile';
import { readOntologyFolder } from '@lumenize/resources/ontology-version';
// The report SHAPE + marker live in the shared leaf so the Worker side cannot drift.
import { createHash } from 'node:crypto';
import {
  ONTOLOGY_INDEX_FILE, ONTOLOGY_PATH, ONTOLOGY_TYPES_FILE, PLATFORM_TYPES_FILE, ROW_PATH, SKIPPED_FOR_ONTOLOGY,
  SKIPPED_FOR_SOURCE_CHECK, boundRefusals,
} from '../../src/build-report';
import type { JobReport } from '../../src/build-report';
import { appTree, checkOntologyTs, checkVueSfc, requireConfig } from './sfc-check';
import { checkVaporTree, refusalLine, vdomInBundle } from './vapor-check';
import { findRenderer } from './render-check';
import { bundleOntologyIndex } from './ontology-bundle';

const MAX_TAIL = 4000;

/**
 * The chunks this build wrote, read from the manifest `--manifest` has vite write, which is then
 * removed so it is never served. The dist is not emptied first, so a chunk an earlier build wrote
 * is still there, and a refused build's virtual-DOM chunk would refuse every build after it. A
 * chunk's name carries its content's hash, so a chunk this build wrote is named in the manifest.
 * `undefined`, so every chunk is read, when vite wrote none.
 */
function builtChunks(dist: string): Set<string> | undefined {
  try {
    const manifest = JSON.parse(readFileSync(join(dist, '.vite', 'manifest.json'), 'utf8')) as Record<string, { file: string }>;
    return new Set(Object.values(manifest).map((m) => m.file));
  } catch {
    return undefined;
  } finally {
    rmSync(join(dist, '.vite'), { recursive: true, force: true });
  }
}

/** The check's refusals cut once, to the budget of one report (`boundRefusals`). */
function boundedCheck(sourceCheck: NonNullable<JobReport['sourceCheck']>): NonNullable<JobReport['sourceCheck']> {
  return sourceCheck.ran ? { ran: true, refusals: boundRefusals(sourceCheck.refusals) } : sourceCheck;
}

/** The LAST `n` chars — build/exec output is bounded from the tail, where the error is. */
function tail(text: string, n = MAX_TAIL): string {
  return text.length > n ? '…' + text.slice(-n) : text;
}

/** Every file under `rel` whose name `accept` takes, workspace-relative and sorted. */
function walkFiles(dir: string, rel: string, accept: (name: string) => boolean): string[] {
  const out: string[] = [];
  let entries: import('node:fs').Dirent[];
  try {
    entries = readdirSync(join(dir, rel), { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const relPath = `${rel}/${e.name}`;
    if (e.isDirectory()) out.push(...walkFiles(dir, relPath, accept));
    else if (accept(e.name)) out.push(relPath);
  }
  return out;
}

/** The ontology folder read through Node's file system, as the Galaxy reads it through the Workspace's. */
const nodeFolderReader = {
  list: async (path: string) => (await readdir(path, { withFileTypes: true })).map((e) => ({ name: e.name, isDirectory: e.isDirectory() })),
  readFile: (path: string) => readFile(path, 'utf8'),
};

/**
 * Run the build over `workspace`. `configDir` holds the build's `vite.config.ts` and `tsconfig.json`,
 * which the image owns (`/app-config` in the box, `container/app` in the `offline` tests). The
 * Workspace's own copies, if the model wrote any, are never read. It throws when either file is
 * missing, so neither the bundle nor the type check falls back to a default.
 */
export async function runJob(workspace: string, opts: { ontologyVersion?: string; configDir: string }): Promise<JobReport> {
  const viteConfig = requireConfig(opts.configDir, 'vite.config.ts');
  const app = appTree(workspace, opts.configDir);

  // ── 1. ontology ─────────────────────────────────────────────────────────
  let ontology: JobReport['ontology'];
  let compiled: { row: CompiledOntologyVersion; files: Record<string, string> } | undefined;
  if (!opts.ontologyVersion) {
    ontology = { ran: false, why: 'no ontology change (host passed no version)' };
  } else {
    try {
      // The platform's declarations come from the folder, where the Galaxy wrote them before it
      // hashed this version, never from a copy in this image, which may be a deploy behind.
      const files = await readOntologyFolder(nodeFolderReader, join(workspace, ONTOLOGY_PATH));
      const types = files[ONTOLOGY_TYPES_FILE];
      const platformTypes = files[PLATFORM_TYPES_FILE];
      if (types === undefined) throw new Error(`${ONTOLOGY_PATH}/${ONTOLOGY_TYPES_FILE} is missing: the app's types live there`);
      if (platformTypes === undefined) throw new Error(`${ONTOLOGY_PATH}/${PLATFORM_TYPES_FILE} is missing: Lumenize writes it before each build`);
      compiled = { row: compileOntologyVersion({ version: opts.ontologyVersion, types }, platformTypes), files };
      ontology = { ran: true, ok: true, rowPath: ROW_PATH };
    } catch (e) {
      ontology = { ran: true, ok: false, tail: tail(e instanceof Error ? e.message : String(e)) };
    }
  }

  // ── 2. typeCheck (advisory — never gates) ───────────────────────────────
  const checked: string[] = [];
  const findings: string[] = [];
  for (const relPath of walkFiles(workspace, 'src', (name) => name.endsWith('.vue'))) {
    try {
      const source = readFileSync(join(workspace, relPath), 'utf8');
      checked.push(relPath);
      findings.push(...checkVueSfc(app, relPath, source).findings);
    } catch (e) {
      findings.push(`${relPath}: check failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  // The folder's code, its hooks included, in one program: a mistake there reaches this report
  // with its line, rather than throwing when a Star installs the version.
  const ontologyTs = walkFiles(workspace, ONTOLOGY_PATH, (name) => name.endsWith('.ts') && !name.endsWith('.d.ts'));
  if (ontologyTs.length > 0) {
    try {
      findings.push(...checkOntologyTs(app, ontologyTs));
      checked.push(...ontologyTs);
    } catch (e) {
      findings.push(`${ONTOLOGY_PATH}: check failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  // Bound the total like the tails — a runaway diagnostic list must not bloat the
  // tool result or the persisted codegen record.
  let budget = MAX_TAIL;
  const bounded: string[] = [];
  for (const f of findings) {
    if (budget <= 0) {
      bounded.push(`…(${findings.length - bounded.length} more findings truncated)`);
      break;
    }
    bounded.push(f.length > budget ? f.slice(0, budget) + '…' : f);
    budget -= f.length;
  }
  const typeCheck = { ran: true, checked, findings: bounded };

  // ── 3. sourceCheck (a refusal fails the build) ──────────────────────────
  // Every source file in the Workspace, not only `src/`: the build compiles a `lib/Row.vue` that
  // `src/` imports. `dist/`, `node_modules/` and the dot-folders are skipped.
  let sourceCheck: JobReport['sourceCheck'];
  try {
    sourceCheck = { ran: true, refusals: checkVaporTree(workspace, '').map(refusalLine) };
  } catch (e) {
    sourceCheck = { ran: false, why: `the source check failed: ${e instanceof Error ? e.message : String(e)}` };
  }
  // ── 4. bundle ───────────────────────────────────────────────────────────
  // Mount diagnostic, riding a failed bundle's tail: a shim-vs-kernel surprise is
  // otherwise undiagnosable from outside (the report is the only window into the box).
  const mountDiag = (): string => {
    const read = (p: string) => { try { return readFileSync(p, 'utf8'); } catch { return ''; } };
    const mounts = read('/proc/mounts').split('\n').filter((l) => /fuse|workspace/.test(l)).join(' | ') || '(no fuse/workspace mounts)';
    let devFuse = 'absent';
    try { readdirSync('/dev').includes('fuse') && (devFuse = 'present'); } catch { /* unreadable */ }
    let wsEntries = '(unreadable)';
    try { wsEntries = String(readdirSync(workspace).length); } catch { /* unreadable */ }
    return `[mount] /dev/fuse=${devFuse}; ${mounts}; ${workspace} entries=${wsEntries}`;
  };
  let bundle: JobReport['bundle'];
  if (ontology.ran && ontology.ok === false) {
    // The one gate (header).
    bundle = { ran: false, why: SKIPPED_FOR_ONTOLOGY };
    return { ontology, typeCheck, sourceCheck: boundedCheck(sourceCheck), bundle };
  }
  if (!sourceCheck.ran || sourceCheck.refusals.length > 0) {
    // A check that did not run refuses too: an unchecked build never bundles.
    const why = sourceCheck.ran ? SKIPPED_FOR_SOURCE_CHECK : sourceCheck.why;
    bundle = { ran: false, why };
    if (compiled) ontology = { ran: false, why };
    return { ontology, typeCheck, sourceCheck: boundedCheck(sourceCheck), bundle };
  }
  // ⚠️ `--emptyOutDir=false`, and it is load-bearing under local `wrangler dev`: with FUSE
  // absent, computerd materializes the workspace onto disk and pulls changes back after
  // the exec, and its pull LOSES vite's default empty-then-rewrite of an unchanged dist —
  // the deletion lands, the byte-identical re-creation does not, and the app serves 404
  // behind a clean report (`build-box`, 2026-09-06: `sync.status: complete, applied: 0`
  // with the files on the container's disk). Without the empty, an unchanged file is a
  // no-op both sides and a changed one is a fresh write, which the pull has never missed.
  // The host prunes stale entries against `bundle.files` after arrival (galaxy.ts).
  // TEMP → target: Cloudflare owns `/` as root under the `durable_object` scheduling policy.
  // Under that policy `/` belongs to uid 2346 (it is root under the default policy and under
  // `wrangler dev`), and `@swc/core` 1.16.12+ refuses to load its native binding when any
  // ancestor of its cache is writable by another user without the sticky bit
  // (`ERR_SWC_NATIVE_CACHE`), so the decorator transform fails deployed only. Handing `/` back
  // to root fixes it; `SWC_NATIVE_BINDING_CACHE` cannot, since `/` is an ancestor of every
  // path. Measured in experiments/container-snapshot-deps/RESULTS.md § *Findings*.
  try { chownSync('/', 0, 0); } catch { /* not root: swc's own error reaches the bundle tail */ }
  // `--config` names the image's copy, and vite's root stays the Workspace, its working directory.
  // `--manifest` names the chunks this build wrote, which the renderer check reads alone (below).
  const vite = spawnSync('vite', ['build', '--config', viteConfig, '--emptyOutDir=false', '--manifest'], {
    cwd: workspace,
    encoding: 'utf8',
    env: {
      ...process.env,
      // Deps are baked at the image ROOT (never the FUSE mount) — resolve vite from
      // /node_modules/.bin; NODE_ENV pinned so rollup never takes a dev path.
      PATH: `/node_modules/.bin:${process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin'}`,
      NODE_ENV: 'production',
    },
  });
  if (vite.error) {
    bundle = { ran: true, ok: false, tail: tail(`${mountDiag()}\n${String(vite.error)}`) };
  } else if (vite.status === 0) {
    // The digest the host verifies arrival against (build-report.ts) — read back from the
    // disk vite wrote, so it is the bytes the pull is expected to deliver.
    let indexSha256: string | undefined;
    try { indexSha256 = createHash('sha256').update(readFileSync(join(workspace, 'dist', 'index.html'))).digest('hex'); } catch { /* reported as absent */ }
    const built = builtChunks(join(workspace, 'dist'));
    const files: string[] = [];
    const walk = (dir: string, rel: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const r = rel ? `${rel}/${entry.name}` : entry.name;
        if (entry.isDirectory()) walk(join(dir, entry.name), r); else files.push(r);
      }
    };
    try { walk(join(workspace, 'dist'), ''); } catch { /* no dist — reported as absent */ }
    bundle = { ran: true, ok: true, ...(indexSha256 ? { indexSha256 } : {}), files };
    // What the source check cannot see, such as `createApp` through a local module that
    // re-exports `vue`: the renderer in the bundle. A hit is a refusal of the same step.
    sourceCheck = { ran: true, refusals: findRenderer(join(workspace, 'dist'), built).map((hit) => refusalLine(vdomInBundle(`dist/${hit.file}`, hit.markers))) };
  } else {
    bundle = { ran: true, ok: false, tail: tail(`${mountDiag()}\n${vite.stderr ?? ''}\n${vite.stdout ?? ''}`) };
  }

  // ── 5. the row ──────────────────────────────────────────────────────────
  if (compiled && sourceCheck.ran && sourceCheck.refusals.length > 0) {
    ontology = { ran: false, why: SKIPPED_FOR_SOURCE_CHECK };
  } else if (compiled) {
    try {
      const indexBundle = compiled.files[ONTOLOGY_INDEX_FILE] === undefined ? undefined : await bundleOntologyIndex(compiled.files);
      const row: OntologyVersionRow = { ...compiled.row, files: compiled.files, ...(indexBundle === undefined ? {} : { indexBundle }) };
      mkdirSync(join(workspace, '.nebula'), { recursive: true });
      writeFileSync(join(workspace, ROW_PATH), JSON.stringify(row));
    } catch (e) {
      ontology = { ran: true, ok: false, tail: tail(e instanceof Error ? e.message : String(e)) };
    }
  }

  return { ontology, typeCheck, sourceCheck: boundedCheck(sourceCheck), bundle };
}
