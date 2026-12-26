/**
 * The build job, faked for the vitest-plugin lane, where no container exists. Both test Galaxies'
 * `build()` seams run this, so the layer above them — the landing decision, the landing and the
 * `ServedBuild` it records — runs unchanged. It mirrors `container/compiler/job.ts` where the Galaxy reads the
 * result: the row lands at ROW_PATH carrying every file of `src/ontology/`, a failed compile skips the
 * bundle, and a bundle that ran writes `dist/index.html` and reports its digest, which the landing's
 * arrival check reads. No esbuild runs in workerd, so a folder holding an `index.ts` gets a stand-in
 * `indexBundle` that exports nothing, unless a test hands one in.
 *
 * A test Worker never deploys, so compiling here is licensed (`ontology-compile.ts`'s header).
 */
import type { Workspace } from '@cloudflare/computer';
import { ONTOLOGY_INDEX_FILE, ONTOLOGY_PATH, ONTOLOGY_TYPES_FILE, PLATFORM_TYPES_FILE, ROW_PATH, SKIPPED_FOR_ONTOLOGY, SKIPPED_FOR_SOURCE_CHECK, wsPath } from '../../src/build-report';
import type { BuildReport } from '../../src/build-report';
import { compileOntologyVersion } from '../../src/ontology-compile';
import { ontologyVersionOf, readOntologyFolder } from '@lumenize/resources/ontology-version';
import { PLATFORM_TYPES_DTS } from '../../src/platform-types';
import { SCAFFOLD_FILES } from '../../src/scaffold-seed';

/** What a test can make the next builds do wrong. */
export interface BuildFaults {
  /** The bundle runs and fails, as a `vite build` error would. */
  failBundle?: boolean;
  /** Compile these types under the version the host passed, as a file a chat write changed
   *  between the host's hash and the job's compile would. */
  compileTypes?: string;
  /** Compile against these platform declarations in place of the Workspace's
   *  `src/ontology/_platform.d.ts`, as a box that overwrote that file after the host's hash would. */
  compilePlatformTypes?: string;
  /** Report the compile as succeeded without writing its row, as a lost pull would leave the
   *  mount: ROW_PATH keeps whatever an earlier build wrote there. */
  loseRow?: boolean;
  /** Fields laid over the row file after the compile, as the build's own `vite.config.ts` could:
   *  the types still hash to the version, while the label and extra keys say otherwise. */
  dressRow?: Record<string, unknown>;
  /** Called once the compile has written its row, so a test can act while this build runs. */
  onCompiled?: () => void;
  /** Then wait this long before the bundle, so a second build can be asked for meanwhile. */
  holdMs?: number;
  /** The type check's findings, as the SFC check would report a real TS error. */
  findings?: string[];
  /**
   * The source check's refusals, each one string as the job's `refusalLine` makes it. As in the
   * job, a refusal skips the bundle and the row, unless it is a `[vdom-in-bundle]` one, which the
   * job finds after the bundle and so skips only the row.
   */
  refusals?: string[];
  /** Report as an image older than the source check does: no `sourceCheck` at all. */
  noSourceCheck?: boolean;
  /** More files the bundle writes under `dist/`, by relative path, as vite copies `public/`. */
  distFiles?: Record<string, string>;
  /** The row's `indexBundle` when the folder holds an `index.ts`, as the job's bundle of it would
   *  be: an ES module exporting the app's hooks. */
  hookBundle?: string;
}

/** The `indexBundle` a folder's `index.ts` gets when a test hands in none: a module exporting
 *  nothing, as `export type * from './types'` bundles to. */
const NO_HOOK_BUNDLE = 'export {};\n';

/**
 * The version a build names for a Workspace whose `src/ontology/` is still the scaffold's but for
 * `types.d.ts`, which holds `types`: the folder's tree id, its `_platform.d.ts` as this deploy writes
 * it, or `platform` standing for another deploy's. The scaffold's `index.ts` is in the folder, so a
 * test that hashed the types alone would name a version no build lands.
 */
export function scaffoldVersionWith(types: string, platform = PLATFORM_TYPES_DTS): Promise<string> {
  const prefix = `${ONTOLOGY_PATH}/`;
  const folder = Object.fromEntries(
    Object.entries(SCAFFOLD_FILES).filter(([path]) => path.startsWith(prefix)).map(([path, text]) => [path.slice(prefix.length), text]),
  );
  return ontologyVersionOf({ ...folder, [ONTOLOGY_TYPES_FILE]: types, [PLATFORM_TYPES_FILE]: platform });
}

async function sha256Hex(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function fakeBuildJob(
  fs: Workspace['fs'],
  opts: { ontology?: { version: string } },
  faults: BuildFaults = {},
): Promise<BuildReport> {
  let ontology: BuildReport['ontology'] = { ran: false, why: 'no ontology change (host passed no version)' };
  const refusals = faults.refusals ?? [];
  const sourceRefused = refusals.some((r) => !r.startsWith('[vdom-in-bundle]'));
  if (opts.ontology && refusals.length > 0) {
    ontology = { ran: false, why: SKIPPED_FOR_SOURCE_CHECK };
  } else if (opts.ontology) {
    try {
      const folder = await readOntologyFolder(
        { list: (path) => fs.readdir(path), readFile: (path) => fs.readFile(path, 'utf8') },
        wsPath(ONTOLOGY_PATH),
      );
      const types = faults.compileTypes ?? folder[ONTOLOGY_TYPES_FILE];
      const platformTypes = faults.compilePlatformTypes ?? folder[PLATFORM_TYPES_FILE];
      if (types === undefined || platformTypes === undefined) throw new Error(`${ONTOLOGY_PATH} holds no ${types === undefined ? ONTOLOGY_TYPES_FILE : PLATFORM_TYPES_FILE}`);
      const row = {
        ...compileOntologyVersion({ version: opts.ontology.version, types }, platformTypes),
        files: { ...folder, [ONTOLOGY_TYPES_FILE]: types, [PLATFORM_TYPES_FILE]: platformTypes },
        ...(folder[ONTOLOGY_INDEX_FILE] !== undefined ? { indexBundle: faults.hookBundle ?? NO_HOOK_BUNDLE } : {}),
      };
      if (!faults.loseRow) {
        await fs.mkdir(wsPath('.nebula'), { recursive: true });
        await fs.writeFile(wsPath(ROW_PATH), JSON.stringify({ ...row, ...faults.dressRow }));
      }
      ontology = { ran: true, ok: true, rowPath: ROW_PATH };
    } catch (e) {
      ontology = { ran: true, ok: false, tail: e instanceof Error ? e.message : String(e) };
    }
  }
  faults.onCompiled?.();
  if (faults.holdMs) await new Promise((r) => setTimeout(r, faults.holdMs));
  const typeCheck = { ran: true, checked: ['src/App.vue'], findings: faults.findings ?? [] };
  let bundle: BuildReport['bundle'];
  if (ontology.ran && ontology.ok === false) {
    bundle = { ran: false, why: SKIPPED_FOR_ONTOLOGY };
  } else if (sourceRefused) {
    bundle = { ran: false, why: SKIPPED_FOR_SOURCE_CHECK };
  } else if (faults.failBundle) {
    bundle = { ran: true, ok: false, tail: 'injected bundle failure (test)' };
  } else {
    // The page changes with the app's source, as a real `vite build`'s output does.
    let app = '';
    try { app = await fs.readFile(wsPath('src/App.vue'), 'utf8'); } catch { /* no App.vue yet */ }
    const html = `<!doctype html><html><head></head><body>${await sha256Hex(app)}</body></html>`;
    await fs.mkdir(wsPath('dist'), { recursive: true });
    await fs.writeFile(wsPath('dist/index.html'), html);
    const extra = Object.entries(faults.distFiles ?? {});
    for (const [rel, content] of extra) {
      if (rel.includes('/')) await fs.mkdir(wsPath(`dist/${rel.slice(0, rel.lastIndexOf('/'))}`), { recursive: true });
      await fs.writeFile(wsPath(`dist/${rel}`), content);
    }
    bundle = { ran: true, ok: true, indexSha256: await sha256Hex(html), files: ['index.html', ...extra.map(([rel]) => rel)] };
  }
  return {
    container: { ran: true, ok: true },
    ontology,
    typeCheck,
    ...(faults.noSourceCheck ? {} : { sourceCheck: { ran: true as const, refusals } }),
    bundle,
    preview: { refreshed: false, why: 'not decided at the build layer' },
  };
}
