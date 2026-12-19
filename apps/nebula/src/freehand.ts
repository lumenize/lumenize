/**
 * EXPERIMENT CODE — `experiments/freehand-studio/README.md`, on the `experiment-freehand-studio`
 * branch, which never merges. Arm B of that experiment: one `run` tool that runs a script the model
 * writes, a short loop contract, guidance read from files, and a cost meter after each round.
 *
 * Pure: no Workers import, so `codegen-loop.ts` can read the tool's definition and its result's
 * model view. The handle class, which extends `RpcTarget`, lives in `freehand-handle.ts`.
 */

/** Which harness a boot runs: today's loop, the Freehand-shaped one, or B's tools under A's prompt. */
export type StudioArm = 'A' | 'B' | 'B1';

/** The arm a boot's `STUDIO_ARM` names; anything else is A. */
export function studioArm(value: string | undefined): StudioArm {
  return value === 'B' || value === 'B1' ? value : 'A';
}

/** The longest a script may run, in seconds: the turn's generation deadline, 840 s. */
export const RUN_MAX_TIMEOUT_S = 840;

/** A script's bound when the model names none. */
export const RUN_DEFAULT_TIMEOUT_S = 120;

export const RUN_TOOL = {
  type: 'function',
  function: {
    name: 'run',
    description:
      'Run JavaScript: the body of an async function, in plain JavaScript with no TypeScript. ' +
      '`h`, a handle on this app, and `sql`, a SQLite database kept for this turn, are in scope; ' +
      '.platform/handle.d.ts describes both (read it with `return await h.readSource(".platform/handle.d.ts")`). ' +
      'What the body returns is what you read, with what it passed to console.log. A throw is the error you read. ' +
      'The script has no network. It is stopped after timeout_s seconds.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['code'],
      properties: {
        code: { type: 'string', description: 'The body of an async function. `h` and `sql` are in scope. Return what you want to read.' },
        timeout_s: { type: 'number', description: `Seconds before the script is stopped. Default ${RUN_DEFAULT_TIMEOUT_S}, at most ${RUN_MAX_TIMEOUT_S}.` },
      },
    },
  },
} as const;

/**
 * Arm B's loop contract, the whole of its system layer before the chat history: what Lumenize is,
 * where the guidance is, and how a turn ends. It holds no workflow, no order of steps, no
 * instruction to build after writing and no instruction to read a skill.
 */
export const FREEHAND_CONTRACT = `You are Studio. You build one user-developer's web app on Lumenize: Vue 3 single-file components under src/, rooted at src/App.vue, with its data in Lumenize resources that the app's org tree guards.

You act through one tool, run, which runs a script you write. In it, \`h\` is a handle on this app and \`sql\` a SQLite database that is yours for this turn. .platform/handle.d.ts describes both.

Where things are:
- The app's files: src/, docs/, and AGENTS.md, the app's own conventions.
- The platform's guidance: .platform/AGENTS.md, .platform/docs/, .platform/skills/. None of it is in this prompt; read what you need.
- h.grep searches both.

After each round, a meter line reports the tokens, dollars and minutes this turn has used so far.

Several people may post in one chat. Everything you do through h runs under the claims of the person whose post this turn took up. Do only what that person asked for or agreed to. A refusal names the missing permission; say so, and ask someone who holds it.

A turn ends when you call mark_complete. Its message is all the people in the chat see: what a person can now do, what you checked, and what you know is wrong. Name in answers any other post the message answers. When asked to decide what to take up next, call take_up with one waiting post's id, or answer with mark_complete.`;

/** EXPERIMENT: how a boot coaches the model's reading, set by `STUDIO_READS_COACH`. `prose` adds
 *  {@link READS_COACHING} to the prompt; `check` adds nothing to it, and refuses a script whose
 *  value is longer than {@link RUN_RETURN_LIMIT_CHARS} with {@link readsRefusal}. */
export type ReadsCoach = 'off' | 'prose' | 'check' | 'lean';

export function readsCoach(value: string | undefined): ReadsCoach {
  return value === 'prose' || value === 'check' || value === 'lean' ? value : 'off';
}

/** EXPERIMENT: arm A's coaching under `STUDIO_READS_COACH=lean`, from what the baseline runs' logs
 *  showed: most of a turn's output was reasoning that drafted each file before writing it, reads
 *  came two a round, and an `edit_file` on the scaffold's `AGENTS.md` misquoted its anchor. */
export const LEAN_COACHING = `Working efficiently. The person waits while you think, and every token of reasoning is time they wait.
- Read every file you need in one round: call read_file for all of them together, not two at a time.
- Decide the design in a few short lines, then write. The platform docs' worked examples settle most choices, so take the documented pattern and do not argue it again.
- Never draft a file's code in your reasoning. The write_file call is the draft. Write each file once, directly, and correct it with edit_file when the build or a tab says what is wrong. Code drafted in reasoning is written twice.
- When several files are ready, write them in one round.
- To add a line to AGENTS.md, call edit_file with the anchor "## Conventions" or "## Lessons" alone, and a replacement that is that heading followed by your line. Do not quote the file's sentences as the anchor.`;

/** EXPERIMENT: what `STUDIO_READS_COACH=lean` adds to the scaffold's `AGENTS.md`, so an edit has a short anchor. */
export const LEAN_AGENTS_TAIL = '\n## Conventions\n\n## Lessons\n';

/** Whether a boot asks arm B to keep its own notes, set by `STUDIO_NOTES_COACH=on`. */
export function notesCoach(value: string | undefined): boolean {
  return value === 'on';
}

/** Reading coached as prose, for arm B's contract and for B1's prompt. */
export const READS_COACHING = `Reading: what a run script returns is what you read, and it stays in your context for the rest of the turn. So do the reading inside the script and return only what you need, never a whole file. Find an answer with h.grep and a pattern for the answer itself, not a list of files. For a doc, return its headings first, then the one section you need:
  const t = await h.readSource(".platform/docs/access-control.md");
  return t.match(/^#+ .*$/gm);
and in the next script:
  const t = await h.readSource(".platform/docs/access-control.md");
  const s = t.indexOf("## Drawing the tree"), e = t.indexOf("\\n## ", s + 1);
  return t.slice(s, e < 0 ? undefined : e);
To change a file, read it, edit it and write it in one script, and return only what you need to check.`;

/** Notes coached as prose, for arm B's contract. */
export const NOTES_COACHING = `Notes: keep your own notes in .agents/notes.md, which only you read. At the start of each turn, read it if it exists. Before mark_complete, write down what a later turn would otherwise have to read again: which docs and sections answered what, the app's data shape and its org tree, and the decisions you made. For example:
  - sharing: .platform/docs/access-control.md "Drawing the tree"; a list is a node, invite at its node
  - data: ShoppingList { name }, ShoppingItem { list, text, done }`;

/** A script value's length as the model would read it, in characters of JSON. */
export function jsonLength(value: unknown): number {
  if (value === undefined) return 0;
  try { return (JSON.stringify(value) ?? '').length; } catch { return String(value).length; }
}

/** The longest value, as JSON, that a script may return under `STUDIO_READS_COACH=check`. */
export const RUN_RETURN_LIMIT_CHARS = 30_000;

/** The refusal a script gets for a value past {@link RUN_RETURN_LIMIT_CHARS}, in the where, what,
 *  write-instead and why shape `container/compiler/vapor-check.ts` uses. */
export function readsRefusal(chars: number): string {
  return `run: the script returned ${chars.toLocaleString('en-US')} characters, past the limit of ${RUN_RETURN_LIMIT_CHARS.toLocaleString('en-US')}, so its value was not kept\n` +
    '  Write instead:  return only what you need. h.grep("<glob>", "<a pattern for the answer>"), or a doc\'s headings, (await h.readSource(path)).match(/^#+ .*$/gm), and then one section by its heading. To change a file, read, edit and write it in one script.\n' +
    '  Why: what a script returns stays in your context for the rest of the turn, so a whole file is paid for again on every later round.';
}

/**
 * The handle's description, served at `.platform/handle.d.ts`. A script reads it through
 * `h.readSource`, as it reads the rest of the platform's guidance.
 */
export const HANDLE_DTS = `// The handle a run script receives as \`h\`, and the SQLite database it receives as \`sql\`.
// Every call on h runs under the claims of the person whose post this turn took up.

interface Handle {
  /** One file, whole. A Workspace path (src/App.vue, AGENTS.md, docs/personas.md) or a platform
   *  path (.platform/AGENTS.md, .platform/docs/*.md, .platform/skills/<name>/SKILL.md). Throws
   *  "no such file: <path>" when absent. */
  readSource(path: string): Promise<string>;

  /** Write one Workspace file whole; the write is committed at once and nothing is checked.
   *  A path whose first segment starts with a dot is refused, except under .agents/. */
  writeSource(path: string, content: string): Promise<{ path: string; oid: string }>;

  /** Check and bundle the whole app in a clean build box, and land it on the .dev preview.
   *  Takes about 30-90 s. Steps: ontology (compiles src/ontology/ when it changed; a failure
   *  skips the bundle), typeCheck (findings over every .vue and src/ontology/*.ts), bundle
   *  (vite build), preview (whether the build landed on .dev, and why). A build lands only
   *  with no type findings, unless preview is true; preview false holds a clean one back.
   *  When the ontology changed, install is .dev's answer to installing the new version,
   *  which runs the ontology's onNewOntologyVersion hook there. */
  buildForTurn(opts?: { preview?: boolean }): Promise<BuildReport & { install?: unknown }>;

  /** Invite a person into the app by email, as a collaborator or, with scopeAdmin, an admin.
   *  Only an admin of the app can invite. */
  invite(email: string, scopeAdmin?: boolean): Promise<{ invited: string; as: 'collaborator' | 'admin'; note: string }>;

  /** Run JavaScript in a preview tab of the built app, in the dev Star, and wait for its answer
   *  (at most about 30 s). tab is "me", the poster's own page, or a persona's slug from
   *  docs/personas.md. code is the body of an async function with the app's \`client\` and
   *  \`store\` and the page's \`document\` in scope. Needs the person's Studio open and a build
   *  that landed. ok: true says only that the code returned. */
  runInTab(tab: string, code: string): Promise<{ ok: true; value: unknown } | { ok: false; error: string }>;

  // Lines matching pattern (a JavaScript regular expression) in the files glob matches, across the
  // Workspace and .platform/. In glob, "**" crosses directories and "*" does not:
  // "src/**/*.vue", ".platform/**", "**/*.md". At most 200 matches, each line cut at 300 characters.
  grep(glob: string, pattern: string, opts?: { ignoreCase?: boolean }):
    Promise<{ matches: Array<{ path: string; line: number; text: string }>; truncated: boolean; files: number }>;
}

interface BuildReport {
  container: StepResult;
  ontology: StepResult;
  typeCheck: { ran: boolean; checked: string[]; findings: string[] };
  bundle: StepResult;
  preview: { refreshed: boolean; why: string };
}
type StepResult = { ran: false; why: string } | { ran: true; ok: true } | { ran: true; ok: false; tail: string };

/** Cloudflare Durable Object SQLite: sql.exec(query, ...bindings).toArray(). Kept across the
 *  turn's run calls, and deleted when the turn ends. */
interface SqlStorage {
  exec(query: string, ...bindings: unknown[]): { toArray(): Record<string, unknown>[]; one(): Record<string, unknown> };
}

declare const h: Handle;
declare const sql: SqlStorage;
`;

/** One call a script made on the handle, as the `run` call's record keeps it. */
export interface HandleCall {
  fn: 'readSource' | 'writeSource' | 'buildForTurn' | 'invite' | 'runInTab' | 'grep';
  args: Record<string, unknown>;
  result?: unknown;
  error?: string;
  ms: number;
}

/** A `run` call's result as its round stores it. */
export interface RunCallResult {
  ok: boolean;
  value?: unknown;
  error?: string;
  logs?: string[];
  timeout_s: number;
  ms: number;
  calls: HandleCall[];
  /** Whether the script ran past its bound and was stopped. */
  timedOut?: boolean;
  /** EXPERIMENT: whether its value was refused under `STUDIO_READS_COACH=check`. */
  refused?: boolean;
}

/** The most of a script's returned value, as JSON, that its record keeps and the model reads. */
export const RUN_VALUE_MAX_CHARS = 60_000;

/** A script's outcome with its value, error and console cut to what a round keeps: a value past
 *  {@link RUN_VALUE_MAX_CHARS} becomes its JSON's head and a note saying how long it was. */
export function clipRunValue(r: { ok: boolean; value?: unknown; error?: string; logs?: string[] }): { ok: boolean; value?: unknown; error?: string; logs?: string[] } {
  const logs = r.logs?.map((l) => (l.length > 2_000 ? `${l.slice(0, 2_000)}… (${l.length} characters)` : l));
  if (!r.ok) {
    const error = r.error ?? 'the script failed';
    return { ok: false, error: error.length > 8_000 ? `${error.slice(0, 8_000)}…` : error, ...(logs ? { logs } : {}) };
  }
  let text: string;
  try { text = JSON.stringify(r.value) ?? 'undefined'; } catch { text = String(r.value); }
  const value = text.length <= RUN_VALUE_MAX_CHARS ? r.value
    : { clipped: text.slice(0, RUN_VALUE_MAX_CHARS), note: `the value was ${text.length} characters of JSON; this is the first ${RUN_VALUE_MAX_CHARS}` };
  return { ok: true, ...(r.value !== undefined ? { value } : {}), ...(logs ? { logs } : {}) };
}

/** What the model reads of a `run` call: the script's outcome and its console, never the record of
 *  its handle calls, which the round keeps for the harness. */
export function runModelView(result: RunCallResult): Record<string, unknown> {
  return {
    ok: result.ok,
    ...(result.ok ? { value: result.value } : { error: result.error }),
    ...(result.logs && result.logs.length > 0 ? { logs: result.logs } : {}),
  };
}

/**
 * The module a script runs in: a Durable Object class whose `run` calls the model's body with the
 * handle and the facet's own SQLite. A Worker cannot `eval`, so the body is spliced into the
 * module's source, and each script is a module of its own. A body that does not parse fails the
 * module's load, which the caller reports as the script's error.
 */
export function runModuleSource(code: string): string {
  return `import { DurableObject } from 'cloudflare:workers';
const __wire = (v) => {
  if (v === undefined) return undefined;
  try { return structuredClone(v); } catch {}
  try { return JSON.parse(JSON.stringify(v)); } catch {}
  return String(v);
};
const __text = (a) => a.map((x) => typeof x === 'string' ? x : (() => { try { return JSON.stringify(x); } catch { return String(x); } })()).join(' ');
export class FreehandRun extends DurableObject {
  async run(h) {
    const sql = this.ctx.storage.sql;
    const __logs = [];
    const console = { log: (...a) => __logs.push(__text(a)), info: (...a) => __logs.push(__text(a)), warn: (...a) => __logs.push(__text(a)), error: (...a) => __logs.push(__text(a)), debug: (...a) => __logs.push(__text(a)) };
    const __body = async (h, sql, console) => {
${code}
    };
    try {
      const value = await __body(h, sql, console);
      return { ok: true, value: __wire(value), logs: __logs.slice(-200) };
    } catch (e) {
      return { ok: false, error: e && e.stack ? String(e.stack) : String(e), logs: __logs.slice(-200) };
    }
  }
  markTable() {
    this.ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS FreehandDeleteProbe (at TEXT)");
    this.ctx.storage.sql.exec("INSERT INTO FreehandDeleteProbe (at) VALUES (?)", new Date().toISOString());
  }
  probeTables() {
    return this.ctx.storage.sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'sqlite_%'").toArray().map((r) => r.name);
  }
}
`;
}

/** A path glob as a regular expression: `**` crosses directories, `*` and `?` do not. */
export function globRegExp(glob: string): RegExp {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === '*') {
      if (glob[i + 1] === '*') {
        i++;
        if (glob[i + 1] === '/') { i++; re += '(?:.*/)?'; } else re += '.*';
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

/** List prices per million tokens, as `experiments/freehand-studio/RESULTS.md` records them. */
export interface Prices { input: number; cacheRead: number; cacheWrite: number; output: number }

/** The prices of the model a boot calls: the OpenAI model when `STUDIO_OPENAI_EFFORT` is set, Fable 5.2
 *  when `STUDIO_FABLE_EFFORT` is, Opus 5.5 when `STUDIO_ALT_MODEL_EFFORT` is, else DeepSeek. The OpenAI
 *  rates are GPT-6.3 Astra's short-context ones. */
export function pricesFor(model: 'deepseek' | 'opus' | 'fable' | 'openai'): Prices {
  if (model === 'openai') return { input: 8, cacheRead: 0.4, cacheWrite: 10, output: 40 };
  if (model === 'fable') return { input: 8, cacheRead: 0.2, cacheWrite: 10, output: 40 };
  return model === 'opus'
    ? { input: 4, cacheRead: 0.2, cacheWrite: 5, output: 20 }
    : { input: 0.3, cacheRead: 0.006, cacheWrite: 0.3, output: 1.2 };
}

/** One model call's usage, as the meter counts it. `prompt` includes the cached and written tokens. */
export interface RoundUsage { prompt: number; cached: number; write: number; completion: number }

/** What one call cost at `prices`. */
export function costOf(u: RoundUsage, prices: Prices): number {
  const plain = Math.max(0, u.prompt - u.cached - u.write);
  return (plain * prices.input + u.cached * prices.cacheRead + u.write * prices.cacheWrite + u.completion * prices.output) / 1e6;
}

/** The meter line after round `n`, from the usage of rounds 1 through n. It reports state only. */
export function meterLine(n: number, all: Array<RoundUsage | undefined>, prices: Prices, minutes: number): string {
  // A run woken after an eviction has no usage for the rounds before it, so those count as nothing.
  const upTo = all.slice(0, n).filter((u): u is RoundUsage => u !== undefined);
  const last = all[n - 1];
  const sum = (k: keyof RoundUsage) => upTo.reduce((s, u) => s + u[k], 0);
  const input = sum('prompt');
  const cached = sum('cached');
  const cost = upTo.reduce((s, u) => s + costOf(u, prices), 0);
  const fmt = (x: number) => x.toLocaleString('en-US');
  return `[meter] round ${n} · context ${fmt((last?.prompt ?? 0) + (last?.completion ?? 0))} tokens`
    + ` · input so far ${fmt(input)} (${input > 0 ? Math.round((100 * cached) / input) : 0}% cached)`
    + ` · cache writes ${fmt(sum('write'))} · output ${fmt(sum('completion'))}`
    + ` · $${cost.toFixed(4)} · ${minutes.toFixed(1)} min`;
}

/**
 * The messages a B turn's model call is sent: the loop's, with each round's meter line appended to
 * that round's last tool result. A line once placed never changes, so the prompt's prefix stays the
 * same from one call to the next. A round with no tool result gets no line.
 */
export function withMeterLines<M extends { role: string; content?: unknown }>(
  messages: M[], line: (round: number) => string | undefined,
): M[] {
  const out = messages.slice();
  let round = 0;
  let lastTool = -1;
  const close = (): void => {
    if (round === 0 || lastTool < 0) return;
    const text = line(round);
    const m = out[lastTool]!;
    if (text && typeof m.content === 'string') out[lastTool] = { ...m, content: `${m.content}\n\n${text}` };
  };
  for (let i = 0; i < out.length; i++) {
    const m = out[i]!;
    if (m.role === 'assistant') { close(); round++; lastTool = -1; }
    else if (m.role === 'tool' && round > 0) lastTool = i;
  }
  close();
  return out;
}
