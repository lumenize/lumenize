/**
 * The build report's SHAPE — a pure-types-plus-constants LEAF (no imports) shared by
 * the two sides of the container build seam, so they cannot drift:
 *  - the container job (`container/compiler/job.ts`) PRODUCES the middle steps
 *    ({@link JobReport}) and prints them on one stdout line behind
 *    {@link REPORT_MARKER};
 *  - the Galaxy (`galaxy.ts`) wraps `container` and `preview`
 *    around them into the full {@link BuildReport} the model reads as a tool result.
 */

/** One raw diagnostic line, e.g. `src/App.vue(42,7): error TS2339: Property 'foo'
 *  does not exist on type 'Store'.` — file and line ride the line itself. A plain
 *  string on purpose: it persists inside a turn's `TurnSummary`, so
 *  anything structured would buy a schema change (ADR-001/typia) in the same breath. */
export type Finding = string;

/** One step of the container build job. A skipped step says `ran: false` WITH a why —
 *  an absent key would read as "fine". A failing step carries a bounded RAW tail of
 *  the tool's own output, never a summary. */
export type StepResult =
  | { ran: true; ok: true }
  | { ran: true; ok: false; tail: string }
  | { ran: false; why: string };

/** The job's slice of the report — what the container itself can know. */
export interface JobReport {
  /** `ran: false` when the host passed no ontology version (nothing in `src/ontology/` changed);
   *  `rowPath` names where the compiled row landed in the mount. */
  ontology: StepResult & { rowPath?: string };
  /** ADVISORY — deliberately no `ok`: a finding never stops the bundle, and it decides only
   *  the landing's default, which the model's `{ "preview": true }` overrides (`decideLanding`).
   *  `checked` is what tsc actually looked at: a file written, checked and unimplicated is
   *  KNOWN CLEAN. */
  typeCheck: { ran: boolean; checked: string[]; findings: Finding[] };
  /** NOT advisory: a refusal fails the build, and a refused build never lands. It reads the
   *  Workspace's source before the bundle, then the bundle itself. Each refusal is one string: its
   *  kind in brackets, then where and what, what to write instead, and why, as
   *  `[v-memo] src/App.vue:12  v-memo\n  Write instead:  …\n  Why: …`. Absent from a report an
   *  image older than the check printed, which every reader takes, through {@link problemsOf}, as a
   *  check that did not run. */
  sourceCheck?: { ran: true; refusals: string[] } | { ran: false; why: string };
  /** `!ok` ⇒ there is no `dist`, so nothing to land on `.dev` (structural, not policy). */
  /** `indexSha256` (hex) is the built `dist/index.html`'s digest when the bundle ran clean —
   *  the host's arrival check compares it against the VFS so a STALE dist from an earlier
   *  build cannot pass for the fresh one (a pull that applied nothing left exactly that). */
  bundle: StepResult & {
    indexSha256?: string;
    /** Every file under `dist/`, relative, as the job left it — the host prunes the VFS's
     *  `dist/` to exactly this set once arrival is verified, because the job no longer lets
     *  vite empty the directory (see the job's `--emptyOutDir=false`). */
    files?: string[];
  };
}

/**
 * What `build` returns — per-step outcomes, and deliberately NO global `ok`: one
 * boolean would force every step to fold into it, and folding in the type check means
 * deciding whether a finding is fatal, which is the judgement this design hands to
 * the model.
 *
 * `container` is the job/exec itself (`!ok` ⇒ infra — but a tail naming the build
 * timeout means retrying unchanged will time out again); `preview` says whether the build
 * landed: `refreshed: true` means `.dev` now serves this build and its Star runs its types, and
 * `false` means the build is served nowhere and `.dev` still serves the last one that landed. It
 * always carries a why, so a build that did not land is never silent. (Named for what the
 * model's call decides — what the dev preview shows; the product's *publish*, the shipped tag
 * served to tenant Stars, is not this.)
 */
export type BuildReport = JobReport & {
  container: StepResult;
  preview: { refreshed: boolean; why: string };
};

/** The bundle's `why` when a failed ontology compile skipped it: the job's one gate, so a page
 *  never lands over types that did not compile. The model reads it, so it says what to do. */
export const SKIPPED_FOR_ONTOLOGY = 'skipped: src/ontology/types.d.ts did not compile — fix it, then build again';

/** The `why` of a step the source check's refusals skipped: the bundle, or the ontology row. */
export const SKIPPED_FOR_SOURCE_CHECK = 'skipped: the source check refused the build — fix each refusal, then build again';

/** True iff a step ran and failed (a skipped step is not a failure). */
export function stepFailed(s: StepResult): boolean {
  return s.ran && s.ok === false;
}

/** True iff a step ran and succeeded. */
export function stepOk(s: StepResult): boolean {
  return s.ran && s.ok === true;
}

/**
 * What every reader of a build's problems reads, from the live report or the stored record: the
 * type check's findings, which the model judges, and the source check's refusals, which it does
 * not. A report from an image older than the source check has no `sourceCheck`, and a record
 * stored before it has no `refusals`; each reads as a check that did not run, so it holds none.
 */
export interface BuildProblems {
  findings: Finding[];
  refusals: string[];
}

/** The problems of a live report, or none when there was no build. A `sourceCheck` absent or not
 *  run holds no refusals. */
export function problemsOf(report: Pick<JobReport, 'typeCheck' | 'sourceCheck'> | undefined): BuildProblems {
  const s = report?.sourceCheck;
  return { findings: report?.typeCheck.findings ?? [], refusals: s?.ran === true ? s.refusals : [] };
}

/** The problems of a turn's last build, as its `TurnSummary` stores them, which leaves out each that is empty. */
export interface BuildRecord {
  findings?: Finding[];
  refusals?: string[];
}

/** The problems of a stored `TurnSummary.build`. */
export function problemsOfRecord(record: BuildRecord | undefined): BuildProblems {
  return { findings: record?.findings ?? [], refusals: record?.refusals ?? [] };
}

/** True when a build has nothing to fix or judge: no step failed, no type finding, no refusal. */
export function buildIsClean(report: BuildReport): boolean {
  const p = problemsOf(report);
  return !stepFailed(report.container) && !stepFailed(report.ontology) && !stepFailed(report.bundle)
    && p.findings.length === 0 && p.refusals.length === 0;
}

/** The most the refusals of one report may add up to, in characters. */
export const REFUSALS_BUDGET = 6000;

/**
 * `refusals` cut to {@link REFUSALS_BUDGET}, never inside one: each listed refusal keeps its
 * *Write instead* and *Why*, and a last line says how many were left out. The first refusal is
 * always listed, whatever its length.
 */
export function boundRefusals(refusals: string[], budget = REFUSALS_BUDGET): string[] {
  const kept: string[] = [];
  let used = 0;
  for (const r of refusals) {
    if (kept.length > 0 && used + r.length > budget) break;
    kept.push(r);
    used += r.length;
  }
  const left = refusals.length - kept.length;
  return left === 0 ? kept : [...kept, `…(${left} more ${left === 1 ? 'refusal' : 'refusals'} left out — fix these and build again to see ${left === 1 ? 'it' : 'them'})`];
}

/**
 * The problems as the model reads them after a build: the refusals under their own heading,
 * marked as not the model's to judge, then the type findings. Empty when there are none.
 */
export function formatProblems(p: BuildProblems): string[] {
  const parts: string[] = [];
  if (p.refusals.length > 0) {
    parts.push(`Refused by the source check — the build cannot land until each is fixed:\n\`\`\`\n${p.refusals.join('\n')}\n\`\`\``);
  }
  if (p.findings.length > 0) parts.push(`Type findings:\n\`\`\`\n${p.findings.join('\n')}\n\`\`\``);
  return parts;
}

/** The problems on one line, as the chat history carries a turn's last build: `findings=…`, then
 *  `refusals=…`, each item joined by ` | `. A refusal gives only its first line, its kind, file,
 *  line and construct, since every later turn carries the history. Empty when none. */
export function formatProblemsInline(p: BuildProblems): string {
  return [
    p.findings.length > 0 ? `findings=${p.findings.join(' | ')}` : '',
    p.refusals.length > 0 ? `refusals=${p.refusals.map((r) => r.split('\n')[0]).join(' | ')}` : '',
  ].filter(Boolean).join(' ');
}

/** Where the compiled `OntologyVersionRow` lands in the mount, workspace-relative. Outside
 *  `dist/`, which the build writes after the ontology step. Never committed: git tracks only
 *  what `git.add` is handed. The Galaxy reads it back when the build lands, checks it against
 *  the version it asked for, and keeps its own copy. */
export const ROW_PATH = '.nebula/ontology-row.json';

/** The app's ontology folder, workspace-relative. Every file in it is part of the app's ontology
 *  version, which is the id git gives the folder's tree, so `git rev-parse HEAD:src/ontology`
 *  prints it for a commit of the same files. */
export const ONTOLOGY_PATH = 'src/ontology';

/** The files of {@link ONTOLOGY_PATH} the platform names, each by its path within the folder: the
 *  app's types, the module bundled alone into the row's `indexBundle`, and the platform's own
 *  declarations, which the Galaxy writes before each build. */
export const ONTOLOGY_TYPES_FILE = 'types.d.ts';
export const ONTOLOGY_INDEX_FILE = 'index.ts';
export const PLATFORM_TYPES_FILE = '_platform.d.ts';

/**
 * The HOST-side root of the served tree. The container's FUSE mount serves the VFS's
 * `/workspace` SUBTREE, not the VFS root — computerd mirrors the mount at the SAME
 * absolute path inside the VFS, so a host write at `/src/App.vue` syncs into
 * computerd's store but is never served, which presents as a mount that is up and
 * empty while the exec bracket reports entries pushed (bisected 2026-08-29,
 * `experiments/fuse-bisect`: the same seed at `/workspace/...` serves immediately).
 * Every host-side `ws.fs` path and every `ws.git` op's `dir` goes through this;
 * container-side paths are real `/workspace/...` paths and line up by construction.
 */
export const WS_ROOT = '/workspace';

/** A workspace-relative path (`src/App.vue`, {@link ROW_PATH}) → its host-side VFS
 *  path under {@link WS_ROOT}. */
export function wsPath(rel: string): string {
  return `${WS_ROOT}/${rel.replace(/^\/+/, '')}`;
}

/** The report's stdout marker — the one line the host parses out of the job's
 *  output; everything else on stdio is human/debug noise. */
export const REPORT_MARKER = '__NEBULA_BUILD_REPORT__';

/** The report of a build whose job never ran. `tail` says why, as the box's own output would. */
export function buildNeverRan(tail: string): BuildReport {
  const why = 'the build job did not run';
  return {
    container: { ran: true, ok: false, tail },
    ontology: { ran: false, why }, typeCheck: { ran: false, checked: [], findings: [] }, sourceCheck: { ran: false, why },
    bundle: { ran: false, why }, preview: { refreshed: false, why },
  };
}
