/**
 * The self-correcting codegen loop driver (tasks/archive/nebula-codegen-loop.md; per-write
 * compiling removed by tasks/archive/nebula-move-compilers-out-of-the-worker.md; `read_file` +
 * `edit_file` and the `preview` rename by tasks/archive/nebula-guidance-file-tree.md).
 * The model emits `tool_calls`, this driver runs them, and repeats until
 * `mark_complete` or a bound trips. A `write_file` is a PURE WRITE — every build-like
 * step (ontology compile, SFC type check, `vite build`) runs in the container when the
 * model calls `build`, whose {@link BuildReport} comes back as the tool result and, on
 * findings or a failed step, as a user-layer fix prompt.
 *
 * **Standalone + dependency-injected** so the loop is testable with a synthetic (fake)
 * model and no AI binding (vitest-plugin), and so the offline prompt harness can
 * drive it too. The driver imports nothing from the Galaxy: the entries a tool reaches
 * arrive as {@link CodegenLoopDeps.tools}, built by the Galaxy from its `LOOP_TOOL_ENTRIES`
 * table, and it holds **no reference** to the `.dev` Star binding, the wipe (`resetDevData`) or
 * the ontology pull's answer (`onOntologyPulled`). That absence is the secure-by-default line:
 * an autonomous tool reads, writes and builds. A build that lands changes the types the `.dev`
 * Star runs, which touches only test data. Only a person wipes. Nothing a build compiles reaches
 * a Star with real users (ADR-024). Path safety is the ENTRY's rule (`assertModelPath`, in
 * `model-paths.ts`), so a refused path reaches the loop as a thrown tool dep and is captured like any
 * other tool error.
 *
 * @see tasks/archive/nebula-codegen-loop.md
 */
import type { RecordedClaims } from '@lumenize/mesh/auth';
import { isOntologyHookError } from '@lumenize/resources/errors';
import type { InstallOntologyVersionAnswer } from '@lumenize/resources';
import type { MessageSnapshot } from './chat-constants';
import { buildIsClean, formatProblems, formatProblemsInline, problemsOf, problemsOfRecord, stepFailed } from './build-report';
import { stepLine } from './turn-liveness';
import { attachmentLabel, pastTurnLimit, type NamedFile } from './attachments';
import type { FileListing, GrepAnswer, GrepOptions, PictureRead } from './file-tools';
import { GREP_LIMIT } from './tool-output';
import { gitSubcommand, type GitResult } from './git-tool';
import type { BuildRecord, BuildReport, Finding, StepResult } from './build-report';

// Re-exported for the loop's consumers (tests, the Galaxy record) — the shapes live in
// the `./build-report` leaf so the container job can share them.
export { stepFailed } from './build-report';
export type { BuildReport, Finding, StepResult } from './build-report';

/** One model tool call as the loop's result lists it, worked out from the turn's rounds: the
 *  call, and its result or error. A `read_file` records `{ path, bytes, oid }`, or for a picture
 *  `{ path, bytes, picture: { type, mediaType, bytes, oid } }`, never the content, which is kept in
 *  the Workspace's git store under `oid`: the record reaches every subscribed client. */
export interface ToolCall {
  name: string;
  args: unknown;
  result?: unknown;
  error?: string;
  /** The person's message a loop tool acted for, the one its turn took up, by its whole key. */
  messageSnapshot?: MessageSnapshot;
  /** The claims that call ran under, whole. */
  claims?: CallClaims;
}

/** The claims a tool call ran under, whole, as a snapshot's `meta.recordedClaims` holds them
 *  (ADR-016). Every subscriber of the chat reads them. */
export type CallClaims = RecordedClaims;

// ─── Tool surface (read_file + write_file + edit_file + build + mark_complete) ───
// The tool-args TYPES + bundle id live in the Node-safe leaf `./tool-args-constants`,
// shared with `scripts/gen-validator-seeds.ts` (which compiles them to the committed
// validator literal under tsx) without either dragging the other's graph.

/** Map a tool name → the typia type name its args validate against. */
export const TOOL_ARG_TYPE: Record<string, string> = {
  read_file: 'ReadFileArgs',
  write_file: 'WriteFileArgs',
  edit_file: 'EditFileArgs',
  build: 'BuildArgs',
  mark_complete: 'MarkCompleteArgs',
  take_up: 'TakeUpArgs',
  invite: 'InviteArgs',
  run_in_tab: 'RunInTabArgs',
  read_attachment: 'ReadAttachmentArgs',
  keep_attachment: 'KeepAttachmentArgs',
  git: 'GitArgs',
  list_files: 'ListFilesArgs',
  grep: 'GrepArgs',
  remove_reference: 'RemoveReferenceArgs',
};

/**
 * The tool definitions handed to the model (an OpenAI-shaped `tools` array, converted to JSON for
 * the model). This is a **prompt artifact**, not the
 * validation authority — typia (derived from `tool-args-constants.ts`'s
 * `TOOL_ARGS_TYPES`) is — but its `parameters.properties` ARE the authority for
 * {@link unknownToolArgKeys}. Kept in sync with those types by hand (the surface is
 * tiny + frozen). Tool MECHANICS live here, in each description — what a tool does and
 * when to pick it over its sibling — never in the prompt's prose (`.claude/rules/
 * studio-guidance.md` places each kind of guidance).
 */
export const CODEGEN_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'read_file',
      description:
        'Read one file. A Workspace path (src/App.vue, AGENTS.md, docs/vision.md, ' +
        'src/components/X.vue) reads the app\'s own tree. A path under .references/<name>/ reads a ' +
        'file of a reference, a repo you cloned with git, and a picture there is shown to you in a ' +
        'message after this round\'s results. A path under .platform/ reads the ' +
        'platform\'s reference and skills: .platform/docs/resources.md, ' +
        '.platform/docs/coding-your-ui.md, and every .platform/skills/<name>/SKILL.md the ' +
        'skills catalog in the platform guidance lists. Read a file before you edit it. ' +
        'A long file answers its first lines, and a last line that says which offset to read on from. ' +
        'An absent path is an error naming it.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['path'],
        properties: {
          path: { type: 'string', description: 'Relative path, e.g. "src/App.vue" or ".platform/docs/resources.md".' },
          offset: { type: 'integer', description: 'The line to start from, counted from 1, such as one grep answered. Left out, the start.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_attachment',
      description:
        'Open a file a person attached to a post in this chat, by the id its line gives. ' +
        'A text, Markdown or SVG file answers as its text. A picture is shown to you in a ' +
        'message after this round\'s results. A file you cannot read, such as a .docx or a PDF, answers ' +
        'an error that says so. Only a file a post in this chat holds opens. The post this ' +
        'turn took up already carries its files, so call this for a file of an earlier post.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['id'],
        properties: {
          id: { type: 'string', description: 'The file\'s id, from the line that names it.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'keep_attachment',
      description:
        'Copy a text, Markdown or SVG file a person attached to a post in this chat into the ' +
        'workspace at path, byte for byte, so you write none of its words out. It refuses a ' +
        'picture, a file you cannot read, and a path write_file refuses. Change the copy with ' +
        'edit_file.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'path'],
        properties: {
          id: { type: 'string', description: 'The file\'s id, from the line that names it.' },
          path: { type: 'string', description: 'Relative path, e.g. "docs/spec/requirements.md".' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description:
        'Save the COMPLETE contents of one file — for a NEW file, or a deliberate rewrite ' +
        'of a whole file. For a change inside a file that exists, use edit_file instead. ' +
        'The write is immediate and nothing is checked here — call build to check and ' +
        'bundle the app. Path is relative to the project root; only the app\'s own tree is ' +
        'writable: a path whose first segment starts with a dot (.env, .gitignore, .git/, ' +
        '.nebula/, .platform/, .universe/) is refused, except under .agents/.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['path', 'content'],
        properties: {
          path: { type: 'string', description: 'Relative path, e.g. "src/App.vue".' },
          content: { type: 'string', description: 'The full new file contents.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'edit_file',
      description:
        'Change one span of a file that exists: anchor is an exact substring of the file ' +
        'that must occur EXACTLY ONCE, and it is replaced by replacement. Refused, with ' +
        'nothing written, when the anchor is absent or matches more than once — read the ' +
        'file, quote it exactly, widen the anchor, and retry. Prefer this to write_file for ' +
        'any change to an existing file: it can only change what it names.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['path', 'anchor', 'replacement'],
        properties: {
          path: { type: 'string', description: 'Relative path of an existing file, e.g. "AGENTS.md".' },
          anchor: { type: 'string', description: 'An exact substring of the file, occurring once.' },
          replacement: { type: 'string', description: 'What replaces the anchor (may be several lines, or empty to delete it).' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'build',
      description:
        'Check and bundle the whole app in a clean build box — one call runs the ' +
        'steps and reports each: ontology (compiles src/ontology/types.d.ts when the folder ' +
        'src/ontology/ changed; if it does not compile, the bundle is skipped, so fix it first), ' +
        'typeCheck (advisory findings over every .vue and every .ts in src/ontology/ — a checked file with no findings ' +
        'is clean), sourceCheck (refusals of what a Vapor app may not write, each with its file and line, ' +
        'what to write instead and why; it runs before the bundle, and a refusal skips the bundle), ' +
        'bundle (vite build), and preview (whether the build landed on the .dev ' +
        'preview, and why). A failed container step is infrastructure: read its tail, which says ' +
        'whether retrying the same code can help. Fix code problems and call build again. ' +
        'A build lands on the .dev preview, where every Studio on the app sees it, by default ' +
        'only when it has no type findings; a build you do not preview is served nowhere, and .dev ' +
        'keeps the last one you did. Pass { "preview": true } to land a build whose findings you ' +
        'judge harmless (never possible when bundle failed — there is no dist). A build the source ' +
        'check refused never lands, whatever preview says: fix each refusal and build again.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          preview: {
            type: 'boolean',
            description:
              'Your call on the .dev preview: true lands this build even with type findings you ' +
              'judge harmless, false holds a clean one back. A build you do not preview is served nowhere. ' +
              'A build the source check refused never lands, whatever this says.',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'invite',
      description:
        'Invite a person into this app by email. Like every tool, it runs under the claims of ' +
        'the person whose post this turn took up: only an admin of the app can invite, so ' +
        'when that person is not one the call is refused, and you should say so and ask an ' +
        'admin in the chat. By default the invitee becomes a collaborator, who can post here ' +
        'and work in the preview. Pass { "scopeAdmin": true } only when you were asked to make ' +
        'them an admin of the app. The email goes out after this call returns: a failure, and ' +
        'the result of an admin invite, is posted to the chat for everyone.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['email'],
        properties: {
          email: { type: 'string', description: 'The address to invite.' },
          scopeAdmin: { type: 'boolean', description: 'true makes the invitee an admin of the app. Leave it out for a collaborator.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_in_tab',
      description:
        'Run JavaScript in one of the preview\'s tabs and get back what it returns. The tabs are ' +
        'pages of the built app in the dev Star: "me" is the own page of the person whose post ' +
        'this turn took up, and each persona that docs/personas.md names has a tab under its ' +
        'slug, such as "gerry". The code is the body of an async function, in plain JavaScript ' +
        'with no TypeScript, with the app\'s own `client` and `store` in scope. It runs in the ' +
        'tab\'s own page, so `document` is in scope too, and `document.body.innerText` returns ' +
        'what the tab shows. `log` is in scope too: the page\'s recent log entries, oldest ' +
        'first, each { timestamp, level, namespace, message, data }, and an Error the page ' +
        'threw is among them with namespace "page". When someone says the preview is blank or ' +
        'broken, return `log` from their tab before anything else. It can do what that tab\'s ' +
        'person can do in the app, and nothing more. Use "me" to build the cast and to wipe, and a persona\'s tab to make what that ' +
        'persona would make or to see what they see. ' +
        'Before the first run of a turn, read .platform/skills/define-the-cast/SKILL.md, which ' +
        'has the calls to copy. The result is { ok: true, value }, shown to you as text with a ' +
        'Map as an array of its entries, or { ok: false, error } when the code threw. ok: true ' +
        'says only that the code returned, not that what it tried worked, so return what tells ' +
        'you, such as a transaction\'s outcome. The tool needs the person\'s Studio open and an ' +
        'app that has been built, and a persona\'s tab opens a few seconds after its invite.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['tab', 'code'],
        properties: {
          tab: { type: 'string', description: '"me", or a persona\'s slug from docs/personas.md.' },
          code: { type: 'string', description: 'The body of an async function. `client`, `store` and the page\'s `document` are in scope. Return what you want to read.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'git',
      description:
        'Run one git command and get back what it printed and its exit code. args is a list, one ' +
        'argument each, with no quoting: ["log", "-n", "5"]. It runs in the workspace, whose every ' +
        'write_file and edit_file is already a commit. To go back, find the commit with log and run ' +
        '["reset", "--hard", "<commit>"]. ' +
        'To read a repo from outside Lumenize, clone it as a reference, into a folder of its own ' +
        'under .references/: ["clone", "--depth", "1", "<url>", ".references/<name>"]. Leave ' +
        '--depth out only when you mean to read its history, since a full clone keeps every earlier ' +
        'version of every file. Then run git in it with -C: ["-C", ".references/<name>", "pull"]. ' +
        'remove_reference deletes a reference. An address that carries a user or a token is ' +
        'refused. Run ["help"] for the commands and options this git has.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['args'],
        properties: {
          args: { type: 'array', items: { type: 'string' }, description: 'The command and its arguments, without the word git, e.g. ["status", "--short"].' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_files',
      description:
        'List one folder: each file with its size, and each folder with the number of files beneath ' +
        'it. "." is the workspace, and ".references" lists the references. .git is left out, and a ' +
        'symbolic link shows its target.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['path'],
        properties: {
          path: { type: 'string', description: 'The folder, e.g. "src" or ".references/<name>/docs".' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'grep',
      description:
        'Search the text files under a folder, or one file. Each matching line answers as ' +
        'path:line:text, and read_file takes the path, and the line as its offset. .git and files ' +
        'that are not text are left out.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['pattern', 'path'],
        properties: {
          pattern: { type: 'string', description: 'The text to find, taken literally unless regex is true.' },
          path: { type: 'string', description: 'A folder or a file, e.g. "src" or ".references/<name>".' },
          regex: { type: 'boolean', description: 'Read pattern as a JavaScript regular expression.' },
          ignoreCase: { type: 'boolean', description: 'Match upper and lower case alike.' },
          limit: { type: 'integer', description: `The most matches to answer. Left out, ${GREP_LIMIT}.` },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'remove_reference',
      description:
        'Delete a reference, its history included. To have it again, clone it again.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['name'],
        properties: {
          name: { type: 'string', description: 'The reference\'s folder under .references/, by its name alone.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'mark_complete',
      description:
        'Call when the app is finished and the last build report is acceptable — ' +
        'bundle ok, no source check refusals, and any remaining type findings are ones you have judged harmless. A build ' +
        'you did not preview is served nowhere. Pass message: what everyone in the chat reads, ' +
        'and the only part of your work they see. After a build, write a few short paragraphs: what a ' +
        'person can now do, each persona in the cast and their role, what you tried in the app and ' +
        'what you fixed because of it, and what is wrong or untried. Say each as someone using the ' +
        'app would see it; a clean build needs no mention. For an answer ' +
        'that changed nothing, the message is the answer. Pass answers: the ids of the OTHER ' +
        'posts that message answers, each done, refused or asked back; the post this turn took ' +
        'up is counted without being named.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          message: {
            type: 'string',
            description: 'The message everyone in the chat reads. Never empty.',
          },
          answers: {
            type: 'array',
            items: { type: 'string' },
            description: 'Ids of the posts your message answers. Never a post you only promise to get to.',
          },
        },
        required: ['message'],
      },
    },
  },
] as const;

/** What a `mark_complete` whose message is blank is told. */
export const EMPTY_MESSAGE = 'mark_complete\'s message is empty. Write the message everyone in the chat reads, then call mark_complete again.';

/**
 * The message a `mark_complete` call carries, or `undefined` when it carries none or a blank one.
 * It is the turn's reply whatever text the model wrote beside the call.
 */
export function markCompleteMessage(args: unknown): string | undefined {
  const message = (args as { message?: unknown } | undefined)?.message;
  return typeof message === 'string' && message.trim().length > 0 ? message : undefined;
}

/** `mark_complete`'s definition, the one tool every step is offered. */
const MARK_COMPLETE_TOOL = CODEGEN_TOOLS.find((tool) => tool.function.name === 'mark_complete')!;

/**
 * A decision's pick. It reaches no Galaxy entry, as `mark_complete` reaches none, so it is no
 * loop tool: the Galaxy checks the post and then runs the rest of the turn under the claims
 * recorded on it.
 */
export const TAKE_UP_TOOL = {
  type: 'function',
  function: {
    name: 'take_up',
    description:
      'Take up one waiting post: the rest of this turn works on it, under its poster\'s claims, ' +
      'and must end with a message that answers it. Only a post listed as waiting can be taken up.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['postId'],
      properties: {
        postId: { type: 'string', description: 'The id of the waiting post to take up.' },
      },
    },
  },
} as const;

/** What a decision is offered: a pick, or a message. No loop tool, since nothing is taken up yet. */
export const DECISION_TOOLS = [TAKE_UP_TOOL, MARK_COMPLETE_TOOL] as const;

/** What a step that may not act is offered: a message, and nothing else. */
export const MESSAGE_ONLY_TOOLS = [MARK_COMPLETE_TOOL] as const;

/** Every tool definition the model can be sent, for a lookup by name. */
const ALL_TOOLS = [...CODEGEN_TOOLS, TAKE_UP_TOOL] as const;

/**
 * The TOOL CONTRACT — the first system bundle of every turn, beside the tool definitions
 * it describes so the two change in one place: the identity line and the cross-turn
 * harness policy (findings are advisory and the model judges; tools, not prose; every
 * file, then one build; a turn that changes nothing answers in prose; working efficiently,
 * which was measured with the effort `studio-model.ts` sets and belongs with it). Tool MECHANICS
 * live in each tool's description above; platform conventions live in the platform
 * layer of the guidance tree (`apps/nebula/platform/AGENTS.md`), the bundle after this
 * one. Byte-identical until a deploy, which is what lets the prefix cache hold across
 * rounds and turns. Model-agnostic (`studio-model-agnostic-naming`) — no vendor name.
 */
export const TOOL_CONTRACT = `You are Studio, an assistant that builds one user-developer's web app inside Nebula — Vue 3 Vapor single-file components under src/, with src/App.vue as the root.
How you work:
- Act with the tools; never put code in your reply. Read a file before you change it. Write every file the change needs, then check them all with ONE build; read its per-step report and fix what it names.
- sourceCheck refusals are NOT yours to judge: a refused build never lands, so fix each one as its message says.
- typeCheck findings are ADVISORY and you are the judge: a finding may be a real bug a user would hit, or something the checker cannot see is safe. Fixing is not always the right call — finishing with findings you have judged harmless is a legitimate outcome. A build you do not preview is served nowhere; the build tool says how to preview one.
- When the app is done and the last build report is acceptable, call mark_complete. When the request needs no change — a question, a conversation — answer it in prose and call no tool.
- mark_complete's message is what the people in the chat read; the files and your steps are not shown to them. When you call no tool, your reply is that message.
Several people may post in one chat:
- You post as yourself. Everything else you do in a turn, you do under the claims of the person whose post the turn took up: every tool runs under them, and you cannot choose another's.
- So do in a turn only what that person asked for or said yes to, and say in your reply whose authority you used. Work another person asked for waits for a turn that takes up their post. Ask before acting on what nobody asked for.
- A tool is refused when that person lacks the permission it needs, and the refusal says which. Say so in your reply, and ask someone who holds it.
- End every turn with a message that answers the post it took up, in mark_complete's message. If that message also answers other posts, name them in mark_complete's answers; name a post only when the message answers it, done, refused or asked back, never for work you only promise.
- When you are asked to decide what to take up next, call take_up with one waiting post's id, or answer with mark_complete.

Working efficiently. The person waits while you think, and every token of reasoning is time they wait.
- Read every file you need in one round: call read_file for all of them together, not two at a time.
- Decide the design in a few short lines, then write. The platform docs' worked examples settle most choices, so take the documented pattern and do not argue it again.
- Never draft a file's code in your reasoning. The write_file call is the draft. Write each file once, directly, and correct it with edit_file when the build or a tab says what is wrong. Code drafted in reasoning is written twice.
- When several files are ready, write them in one round.
- To add a line to AGENTS.md, call edit_file with the anchor "## Conventions" or "## Lessons" alone, and a replacement that is that heading followed by your line. Do not quote the file's sentences as the anchor.`;

/**
 * The keys of `args` that `toolName` does not declare in its `parameters.properties`,
 * or `[]` — pure, so the refusal is testable without a facet. The typia facet is
 * `createValidate`, which ignores excess keys, so a stale `{ "publish": true }` would
 * otherwise be silently dropped and the build would run WITHOUT the override the model
 * asked for. An unknown tool has no declared keys and reports every key. Non-object
 * args have no keys to judge (the typia shape check owns that refusal).
 */
export function unknownToolArgKeys(toolName: string, args: unknown): string[] {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) return [];
  const tool = ALL_TOOLS.find((t) => t.function.name === toolName);
  const declared = new Set(Object.keys(tool?.function.parameters.properties ?? {}));
  return Object.keys(args as Record<string, unknown>).filter((k) => !declared.has(k)).sort();
}

/** The most a `run_in_tab` value may add to the transcript, in characters of the text the model reads. */
export const RUN_RESULT_MAX_CHARS = 20_000;
/** The most of a thrown error's text a `run_in_tab` result keeps. */
export const RUN_ERROR_MAX_CHARS = 2_000;

/**
 * A `run_in_tab` result as the record keeps it. The value is kept whole, as what it is: a `Map`
 * stays a `Map` (ADR-002), and only the model's copy is text ({@link modelText}). One whose text
 * runs past {@link RUN_RESULT_MAX_CHARS} is replaced by the first characters of that text and a
 * note, since a value cannot be cut as text can; an error's text is cut at
 * {@link RUN_ERROR_MAX_CHARS}. Either goes into every later round's request and into a record
 * every chat subscriber receives.
 */
export function clipRunResult(
  result: { ok: true; value: unknown } | { ok: false; error: string },
): { ok: true; value: unknown } | { ok: false; error: string } | { ok: true; clipped: true; text: string; note: string } {
  if (!result.ok) {
    return result.error.length <= RUN_ERROR_MAX_CHARS ? result
      : { ok: false, error: `${result.error.slice(0, RUN_ERROR_MAX_CHARS)}… (${result.error.length} characters in all)` };
  }
  const text = modelText(result.value);
  if (text.length <= RUN_RESULT_MAX_CHARS) return { ok: true, value: result.value };
  return {
    ok: true, clipped: true, text: text.slice(0, RUN_RESULT_MAX_CHARS),
    note: `The value was ${text.length} characters as text and only the first ${RUN_RESULT_MAX_CHARS} are here. Return less.`,
  };
}

/**
 * A value as the text a model reads, which is the one place a tool's result stops being the value
 * it is. JSON's own rendering turns a `Map`, a `Set` or an `Error` into `{}`, which a model reads
 * as an empty one, and throws on a cycle. So a `Map` is an array of its entries, a `Set` an array
 * of its members, an `Error` its name, message and own fields, a `bigint` its digits, a number
 * JSON has no word for its name (`"NaN"`), and an object met again inside itself `"[cycle]"`.
 * Plain data comes out exactly as `JSON.stringify` has it.
 */
export function modelText(value: unknown): string {
  const within = new Set<object>();
  const plain = (v: unknown): unknown => {
    if (typeof v === 'bigint') return v.toString();
    if (typeof v === 'number') return Number.isFinite(v) ? v : String(v);
    if (v === null || typeof v !== 'object') return v;
    if (within.has(v)) return '[cycle]';
    within.add(v);
    try {
      // What JSON itself asks first: a `Date` is its ISO string, a `URL` its href.
      const toJSON = (v as { toJSON?: unknown }).toJSON;
      if (typeof toJSON === 'function') return plain(toJSON.call(v));
      if (v instanceof Map) return [...v].map(([key, item]) => [plain(key), plain(item)]);
      if (v instanceof Set) return [...v].map(plain);
      if (Array.isArray(v)) return v.map(plain);
      const fields = Object.fromEntries(Object.entries(v).map(([key, item]) => [key, plain(item)]));
      return v instanceof Error ? { ...fields, name: v.name, message: v.message } : fields;
    } finally {
      within.delete(v);
    }
  };
  return JSON.stringify(plain(value)) ?? 'undefined';
}

/** Tools EXEMPT from the identical-call loop detector: `build` because fix-then-rebuild
 *  legitimately repeats it; `read_file` because a read is idempotent, and the retro's
 *  read → edit → read would otherwise end the turn `loop-detected`. `mark_complete`
 *  ends the turn before the detector runs. `run_in_tab` because the same code is rightly
 *  run again: a persona's tab opens a few seconds after its invite, and a read of a page is
 *  worth repeating after a change. `read_attachment`, `list_files` and `grep` for the reason
 *  `read_file` is, and `git` because a second `git status` is how a model sees what changed since
 *  the first. */
const LOOP_DETECTOR_EXEMPT: ReadonlySet<string> = new Set(['build', 'read_file', 'read_attachment', 'run_in_tab', 'git', 'list_files', 'grep']);

// ─── Message + model-turn shapes ─────────────────────────────────────────

/** A picture as a turn keeps it, in its row and on its rounds, never its bytes: `fileId` names a
 *  file under the Galaxy's own prefix in R2, and `oid` a blob in the Workspace's git store, which
 *  holds a reference's picture as it was when it was read. `bytes` is its size, which counts
 *  toward what one turn is shown. */
export type StoredImagePart = { type: 'image'; mediaType: string; bytes: number } & ({ fileId: string } | { oid: string });

/** A picture as a model call sends it, its bytes in base64, read in just before the call. */
export interface SentImagePart { type: 'image'; mediaType: string; data: string }

/** The text of a user message that carries a picture. */
export interface TextPart { type: 'text'; text: string }

/** One part of a user message that carries a picture: text, or the picture. */
export type ContentPart = TextPart | StoredImagePart | SentImagePart;

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  /** Parts only on a user message, which is where a picture rides; text on every other. */
  content: string | ContentPart[];
  /** OpenAI tool_calls echoed on an assistant turn (opaque — for protocol continuity). */
  tool_calls?: unknown;
  /** Correlates a `role: 'tool'` result to its call. */
  tool_call_id?: string;
}

/** A message as a model call sends it: every picture's bytes read in, so neither lane meets an id. */
export type SentMessage = Omit<ChatMessage, 'content'> & { content: string | (TextPart | SentImagePart)[] };

export interface ParsedToolCall {
  id: string;
  name: string;
  /** Raw JSON arguments string from the model. */
  rawArgs: string;
  /** Parsed args, or `undefined` when `rawArgs` was not valid JSON (m2a). */
  args?: unknown;
  argsParseError?: string;
}

export interface ParsedModelTurn {
  toolCalls: ParsedToolCall[];
  /** The raw OpenAI tool_calls array (echoed back on the assistant message). */
  rawToolCalls: unknown;
  /** Assistant text content (chain-of-thought stripped into `reasoning`). */
  text: string;
  reasoning: string;
}

export interface ModelParams {
  temperature: number;
  max_tokens: number;
}

/** A tool's throw that means the post the turn took up changed under it: told by `name`, as the
 *  Resources plane's errors are. Nothing ran, and nothing more may run under the old snapshot. */
const postMoved = (e: unknown): boolean => e instanceof Error && e.name === 'ResourceMovedOnError';
/** A refusal for want of a grant, by `name`. */
const permissionDenied = (e: unknown): boolean => e instanceof Error && e.name === 'PermissionDeniedError';
/** The error a call records when the post its turn took up moved on before it ran, which ends the
 *  turn `post-moved` when the turn is rebuilt. Exported for a host that records a call's outcome
 *  itself, as the Galaxy does for a tab's answer. */
export const POST_MOVED_DETAIL = 'the post this turn took up was edited or deleted while it ran';

export type StopReason =
  | 'complete'        // mark_complete
  | 'max-depth'       // maxToolDepth cap
  | 'loop-detected'   // identical tool-call repeat OR repeated model text
  | 'no-tool-calls'   // model replied with text only (m2c) — safe termination
  | 'build-unavailable' // the container step failed TWICE in one turn — nothing the model writes changes that
  | 'post-moved'      // the post the turn took up was edited or deleted while it ran
  | 'conflict'        // another writer changed a round of this turn
  | 'interrupted'     // a wake found the same model call cut off twice
  | 'deadline'        // the run passed the generation deadline, and our own code ended the turn
  | 'model-refused'   // the model service refused the request itself, and would refuse it again
  | 'error';          // the model service did not answer, or a run threw (never an uncaught crash)

/** What {@link CodegenLoopDeps.callModel} throws when the service refused the request itself, such
 *  as one past its size limit, so the same request would be refused again. Any other throw means
 *  the service did not answer, which may pass. */
export class ModelRefusedError extends Error {
  override name = 'ModelRefusedError';
}

export interface LoopResult {
  /** How the turn stopped, or how this invocation paused: `waiting` for a call that left the
   *  Galaxy or a build's install that is out, `not-this-turn` when the turn's row names another turn. */
  stop: StopReason | 'waiting' | 'not-this-turn';
  /** The turn's stored rounds, the closing step's not counted: the whole turn's, however many
   *  invocations it took. A model call that failed left no round and is not counted. */
  rounds: number;
  /** Every call of the turn with its result or error, worked out from its rounds: what the
   *  agent `Message`'s thought panel shows of what was written. */
  toolCalls: ToolCall[];
  /** The full assembled transcript (system + user + assistant/tool/user rounds). */
  messages: ChatMessage[];
  /** Paths the turn wrote (normalized), worked out from its rounds — `write_file` and `edit_file` alike. */
  appliedPaths: string[];
  /** The last container build's report (the codegen record's `build` source). */
  lastBuild?: BuildReport;
  /** Final assistant text (the recorder's `output`). */
  output: string;
  /** Accumulated chain-of-thought across rounds (the recorder's `reasoning`). */
  reasoning: string;
  /** What stopped the turn, for our logs. It may quote the model service's own error, so a stop
   *  with a line of ours shows a person that line instead. */
  detail?: string;
  /** The posts `mark_complete` named as answered by the final message, as the model wrote them. */
  answers?: string[];
  /** The closing step's round, once one is stored. */
  closing?: StoredRound;
}

/**
 * The entry-reaching tool deps, keyed by TOOL NAME — one per loop tool that reaches a
 * Galaxy entry (`mark_complete` reaches nothing and is not here). None names a post: the Galaxy
 * runs every one under the claims recorded on the post the turn took up. The Galaxy builds this
 * from its `LOOP_TOOL_ENTRIES` table, which is what makes "a tool cannot reach an entry the
 * table does not name" a property of the table rather than of the loop. Every dep may
 * throw; the loop captures the throw as that call's tool error and the turn continues, except a
 * `ResourceMovedOnError`, which means the post itself changed and ends the loop `post-moved`.
 */
export interface LoopToolDeps {
  /** Read one file from line `offset`, as `readLines` cuts it — a Workspace path through
   *  `readSource`, a reference's through `readReference`, a `.platform/` path from the embed;
   *  throws naming the path when absent (and the reserved error for `.universe/`). A picture in a
   *  reference answers its bytes. */
  read_file(path: string, offset?: number): Promise<string | PictureRead>;
  /** Persist one file (Galaxy.writeSource → Workspace + git commit). PURE — no
   *  compile, no check; the container `build` is where checking happens. A throw
   *  (the entry's path rule, say) is captured as the call's tool error. */
  write_file(path: string, content: string): Promise<{ oid: string; path: string }>;
  /** Replace the one occurrence of `anchor` in the file at `path` — reads, counts,
   *  refuses zero or two-plus matches with nothing written, then writes through
   *  `writeSource`. */
  edit_file(path: string, anchor: string, replacement: string): Promise<{ oid: string; path: string }>;
  /**
   * One ephemeral container build cycle — the job runs each step (ontology compile,
   * SFC type check, `vite build`, which a failed compile skips) against the FUSE-mounted
   * workspace and reports each
   * (Galaxy's `buildForTurn`, serialized by its promise-chain latch). `preview` is the
   * model's override (BuildArgs). A throw is captured by the loop into a report whose
   * `container` step failed; it never aborts the turn. When the build's landing stored a new
   * ontology row, the outcome carries `install`, which the loop calls once the report is on the
   * call ({@link BuildOutcome}).
   */
  build(opts?: { preview?: boolean }): Promise<BuildOutcome>;
  /**
   * Invite a person into the app, as a collaborator or, with `scopeAdmin`, as an admin of it.
   * Throws when the poster of the post the turn took up lacks
   * dominion over the app, which reaches the model as the call's tool error within the turn.
   */
  invite(email: string, scopeAdmin?: boolean): Promise<{ invited: string; as: 'collaborator' | 'admin'; note: string }>;
  /**
   * Ask a preview tab of the person whose post the turn took up, "me" or a persona's, to run
   * `code`. The call leaves the host: this returns once it is sent, and the tab's answer reaches
   * the host's result handler, which writes it on the round at `at` and continues the turn, so the
   * loop ends its invocation `waiting`. Throws when no tab can be asked, which is the call's error.
   */
  run_in_tab(tab: string, code: string, at: CallPlace): void;
  /** Open a file a post in this chat holds: its text, or the picture the model is shown. Throws
   *  for a file the model cannot read, and for an id no post in the chat holds. */
  read_attachment(id: string): Promise<AttachmentRead>;
  /** Copy a text file a post in this chat holds into the Workspace at `path`, its bytes unchanged.
   *  Throws for a picture, a file the model cannot read, and a path the write rule refuses. */
  keep_attachment(id: string, path: string): Promise<{ oid: string; path: string }>;
  /** Run one git command, in the workspace or in a reference. What git answers is the result, a
   *  failure included. Throws for a folder it may not run in or write, and for an address that
   *  carries a user or a token. */
  git(args: string[]): Promise<GitResult>;
  /** One folder's entries, in the workspace or a reference. Throws naming the path when absent. */
  list_files(path: string): Promise<FileListing>;
  /** The lines under `path` that hold `pattern`. Throws naming the path when absent. */
  grep(pattern: string, path: string, options: GrepOptions): Promise<GrepAnswer>;
  /** Delete the reference `name`. Throws for a name that is not one folder under the mount. */
  remove_reference(name: string): Promise<{ removed: string }>;
}

/** What `read_attachment` answers: the file, and its text or the picture the model is shown. */
export type AttachmentRead = { file: NamedFile } & ({ text: string } | { picture: StoredImagePart });

/** Where a call that leaves the host is answered: its round, the version of the round it was sent
 *  from, its place in the round, and the provider's id for it. */
export interface CallPlace { roundId: string; version: string; index: number; call: number; callId: string }

/**
 * What the `build` tool resolves. `install` is present only when the build's landing stored a new
 * ontology row for `.dev`. It sends `.dev` that row for the call at `at`, and `.dev`'s answer lands
 * on the call beside the report and continues the turn. The loop's next read finds the install out
 * and ends its invocation `waiting`, or finds the answer already there and goes on.
 */
export interface BuildOutcome { report: BuildReport; install?: (at: CallPlace) => void }

/**
 * What became of the install a build's landing sent `.dev`, as the build call's result carries it
 * beside the report: `.dev`'s answer, or `error`, the Error `.dev` rejected the install with or
 * the Galaxy's line for an answer that never arrived.
 */
export type InstallOutcome = InstallOntologyVersionAnswer | { error: unknown };

/** A `build` call's result as its round stores it: the report, and once `.dev` answers, `install`. */
export type BuildCallResult = BuildReport & { install?: InstallOutcome };

/** The loop tools that reach an entry — the keys of {@link LoopToolDeps}. */
export type LoopToolName = keyof LoopToolDeps;

export interface CodegenLoopDeps {
  /** One model call. It throws {@link ModelRefusedError} for a request the service refuses, and
   *  any other Error when the service does not answer. Fake (a script) in tests. */
  callModel(messages: ChatMessage[], params: ModelParams): Promise<unknown>;
  /** Where the turn's rounds are kept: read before every step, written as each reply and each
   *  call's outcome arrives ({@link RoundStore}). */
  rounds: RoundStore;
  /** Where the content of each file the model reads is kept, by blob id ({@link BlobStore}). */
  blobs: BlobStore;
  /**
   * Set on a run a wake starts once the constructor has run again, where whatever the turn had in
   * flight is gone, so
   * the step its rounds say is next is the one the eviction cut off. A call with no outcome is
   * answered as interrupted and never run again, and the calls after it run. A model call is
   * recorded on the turn's row and made again, or ends the turn `interrupted` when the row already
   * records it.
   */
  woken?: boolean;
  /**
   * Asked before each read of the rounds: which `build` calls' installs are out at that moment, as
   * a test of a call's `index` and `call`. A run that reads such a call without its answer ends
   * `waiting`, since the answer continues the turn. Asked before the read, never after, since an
   * answer landing between the two would leave the call read as answered by its report alone, and
   * the model would never read what the install did. Absent, no answer is ever outstanding.
   */
  installsOut?: () => (index: number, call: number) => boolean;
  /** The entry-reaching tools, keyed by tool name ({@link LoopToolDeps}). */
  tools: LoopToolDeps;
  /**
   * The person's message the latest loop tool call acted for and the claims it ran under, or
   * `undefined` when it ran under none. Asked after the call, whether it returned or threw, and
   * written on the call's record. The turn copied both when it took the message up, and the call
   * ran only once its block found that message still current, so they are what it ran under.
   * Before the first call it is what the turn's row holds: a call an eviction cut off is recorded
   * first, and it may have run under those (ADR-016).
   */
  attribution?: () => { messageSnapshot: MessageSnapshot; claims: CallClaims } | undefined;
  /** typia shape validation of tool args (+ the unknown-key refusal). Async — the validator is a facet. */
  validateToolArgs(toolName: string, args: unknown): Promise<{ ok: true } | { ok: false; error: string }>;
  /**
   * Progress/thought emit seam. Called per round with the model's
   * reasoning and per file with `wrote <path>` — the coarse, step-level content the
   * assistant progress stream fans to session subscribers (NOT model tokens; `callModel`
   * is non-streaming). Optional + synchronous fire-and-forget: a slow/throwing sink must
   * not perturb the loop, so callers keep it cheap (Galaxy buffers + broadcasts). Only
   * exercised under `wrangler dev` (real `chat`); vitest-plugin tests drive the downstream
   * push directly via the test harness.
   */
  onProgress?: (step: string) => void;
  /** Present when `callModel` streams its text live through `onProgress` — the loop then
   *  emits only its own steps (`building…`, `wrote …`), never the round's thinking again. */
  onDelta?: (text: string) => void;
}

export interface CodegenLoopConfig {
  /** Max model inferences per turn (the runaway stop). */
  maxToolDepth: number;
  /** Per-call params: full temp for the first/generate pass. */
  generateParams: ModelParams;
  /** Lower temp once self-correcting on a compile error. */
  fixParams: ModelParams;
}

export const DEFAULT_LOOP_CONFIG: CodegenLoopConfig = {
  // 32, raised from 8 on 2026-09-06: with the read and edit tools in the loop a first
  // build spends rounds on reading the platform docs and the source before it writes,
  // and eight ended real turns at the cap with one build behind them (`first-app-built`'s
  // manifest line: `max-depth`, eight rounds, one build). The cap is the runaway stop, not
  // a budget; the generation deadline is the wall-clock bound.
  // 48, raised on 2026-11-16: a first turn that defines the ontology, builds a cast of three and
  // checks what each persona sees used all 32 in 7.3 minutes, with its last build clean.
  // 64, raised the next day: a later run of the same request finished cleanly in 45 rounds,
  // too near 48 for a cap that is only the runaway stop.
  // 256, raised on 2026-12-14 (Larry): a turn told to read what each persona's tab shows built an
  // admin persona, fixed three faults it found by looking, and used all 64 twice, once with
  // edits left unbuilt. It is the only bound on such a turn: `run_in_tab` and `build` are exempt
  // from the repeat detector, and the generation deadline starts again at each tab's answer. The
  // prompt was 112,623 tokens at round 64, so 256 rounds fit the model's 1,048,576-token window.
  maxToolDepth: 256,
  // 32768, raised from 8192 on 2026-11-20: reasoning counts against the budget, and GLM-5.3 spent
  // all 8192 thinking before the round that writes `App.vue`, which then ended `length` with no tool
  // call. 8192 had been raised from 4096 on 2026-11-16, when a 15 KB `App.vue` (about 4,000 tokens)
  // was cut off mid-string. It is a cap, so a round pays only for what it uses. The model since
  // 2026-12-14 used about 20,000 in its largest round, so the cap stays.
  generateParams: { temperature: 0.7, max_tokens: 32768 },
  fixParams: { temperature: 0.2, max_tokens: 32768 },
};

// ─── Prompt assembly ─────────────────────────────────────────────────────

/**
 * Assemble the layered codegen prompt. The system layer is the guidance tree's layers
 * as an ORDERED list of bundles, stable first — the tool contract, the platform
 * layer, the app's own `AGENTS.md`, the chat history — joined by blank lines; a later
 * layer (the Universe's) is an insertion into that list, never a named slot. The
 * cache reuses the longest unchanged prefix, so what never changes comes first and
 * nothing non-deterministic rides it. The user message is the DYNAMIC tail: the
 * ontology (`src/ontology/types.d.ts`), the current `src/App.vue`, then the request marked
 * with its poster's label — the ontology left the system block because it changes
 * most turns and every cached token after it would be invalidated with it.
 */
export function assembleCodegenPrompt(opts: {
  systemBundles: string[];
  ontologyDts?: string;
  userRequest: string;
  currentSource?: string;
  /** The poster's label in the history bundle (`human 2`), so the request reads as one
   *  more message from someone the history already names. */
  posterLabel?: string;
  /** The post's attachments: a block after the request, and its pictures after the text. */
  attached?: { text: string; pictures: StoredImagePart[] };
}): { system: ChatMessage; user: ChatMessage } {
  const userParts: string[] = [];
  if (opts.ontologyDts) {
    userParts.push(`The current ontology (src/ontology/types.d.ts) is:\n\`\`\`ts\n${opts.ontologyDts}\n\`\`\``);
  }
  if (opts.currentSource) {
    userParts.push(`Current src/App.vue:\n\`\`\`vue\n${opts.currentSource}\n\`\`\``);
  }
  userParts.push(`User request${opts.posterLabel ? ` (${opts.posterLabel})` : ''}: ${opts.userRequest}`);
  if (opts.attached?.text) userParts.push(opts.attached.text);
  const text = userParts.join('\n\n');
  const pictures = opts.attached?.pictures ?? [];
  return {
    system: { role: 'system', content: opts.systemBundles.join('\n\n') },
    user: { role: 'user', content: pictures.length > 0 ? [{ type: 'text', text }, ...pictures] : text },
  };
}

/** The history bundle's first line — a stable header, so a turn with history and one
 *  without are told apart by a string a test can look for. */
export const HISTORY_HEADER = 'Chat history — each post in this thread with the reply it got, oldest first; a post with no reply stands alone. A person\'s post carries its id, and a reply names the posts it answers. The current request follows separately.';

/** One message of the chat as the history bundle carries it: who said it, what they
 *  said, and — for an agent turn — the manifest of what that turn changed. Never the
 *  tool calls (whole files ride in their args) and never the thought panel. */
export interface HistoryEntry {
  /** `agent`, or a stable per-person label in first-appearance order (`human 1`). */
  speaker: string;
  content: string;
  /** A person's post: its id, which `take_up` and `answers` name it by. */
  postId?: string;
  /** An agent message: the posts it answers. */
  answers?: string[];
  /** A person's post: the files it carries, each named on a line of its own. */
  attachments?: NamedFile[];
  /** Present on an agent message that carries a codegen record. */
  manifest?: {
    stop: string;
    rounds: number;
    appliedPaths: string[];
    sourceCommit?: string;
  } & BuildRecord;
}

/** Render the history bundle from its entries — the exclusive projection, as text. */
export function renderHistoryBundle(entries: HistoryEntry[]): string {
  const lines = entries.map((e) => {
    const m = e.manifest;
    const tail = m
      ? ` [${[
          `stop=${m.stop}`,
          `rounds=${m.rounds}`,
          m.appliedPaths.length > 0 ? `applied=${m.appliedPaths.join(',')}` : '',
          m.sourceCommit ? `sourceCommit=${m.sourceCommit}` : '',
          formatProblemsInline(problemsOfRecord(m)),
        ].filter(Boolean).join(' ')}]`
      : '';
    const who = e.postId ? `${e.speaker} (post ${e.postId})`
      : e.answers && e.answers.length > 0 ? `${e.speaker} (answers ${e.answers.join(', ')})`
      : e.speaker;
    return [`- ${who}: ${e.content}${tail}`, ...(e.attachments ?? []).map((f) => `  - attached ${attachmentLabel(f)}`)].join('\n');
  });
  return `${HISTORY_HEADER}\n${lines.join('\n')}`;
}

/**
 * A decision's request, the dynamic tail of its prompt: the posts still waiting, oldest first,
 * and the two things the agent can do about them.
 */
export function renderDecisionRequest(waiting: Array<{ postId: string; speaker: string; content: string }>): string {
  const posts = waiting.map((w) => `- post ${w.postId} (${w.speaker}): ${w.content}`);
  return [
    'No turn is running, and these posts are still waiting for an answer, oldest first:',
    ...posts,
    'Decide what to do next. Call take_up with the id of one of them to work on it now, under ' +
    'its poster\'s claims. Or call mark_complete with a message that answers one or more of ' +
    'them, and name each post it answers in its answers.',
  ].join('\n');
}

/**
 * A closing step's request, appended last to a finished turn's transcript: the posts that
 * arrived while the turn ran, and a request for the message that ends it. It comes after
 * everything the turn already sent, so the provider's cache still holds the whole prefix.
 */
export function renderClosingRequest(arrived: Array<{ postId: string; speaker: string; content: string }>): string {
  return [
    'While you worked, these posts arrived, oldest first:',
    ...arrived.map((a) => `- post ${a.postId} (${a.speaker}): ${a.content}`),
    'Call mark_complete with the message that ends this turn now. It replaces your message ' +
    'above, so it must still answer the post this turn took up, and it may also answer any of ' +
    'these: name each one it answers in mark_complete\'s answers. A post you do not answer waits, and you can take it up ' +
    'next. No tool that acts is offered in this step.',
  ].join('\n');
}

/**
 * The value of an agent message, built in one place so `replyTo` and `answers` stay consistent:
 * `answers` is every post the message answers, the post its turn took up (`replyTo`) always
 * among them, each once. `answers` is absent when the message answers nothing, as a result
 * handler's outcome post does.
 */
export function agentMessageValue(input: {
  chat: string; content: string; replyTo?: string; answers?: readonly string[];
  thought?: string; codegen?: Record<string, unknown>;
}): Record<string, unknown> {
  const answers = [...new Set([...(input.replyTo ? [input.replyTo] : []), ...(input.answers ?? [])])];
  return {
    chat: input.chat, content: input.content, status: 'complete',
    ...(input.replyTo ? { replyTo: input.replyTo } : {}),
    ...(answers.length > 0 ? { answers } : {}),
    ...(input.thought !== undefined ? { thought: input.thought } : {}),
    ...(input.codegen !== undefined ? { codegen: input.codegen } : {}),
  };
}


/** The user-layer self-correction message after a build with failures or findings
 *  (the per-write compile feedback's successor): the report's tails + findings plus the files written this
 *  turn, pushed back so the model fixes and rebuilds. A per-build findings list is not
 *  attached to one file, so no single file's source is re-echoed — the diagnostics
 *  carry file and line themselves. It says "fix and call build again" and nothing
 *  else: how to read a failed step lives on the step (the report's own tail), and how
 *  to override the preview lives on the tool. */
/** The user-layer message after a build whose CONTAINER step failed — the box did not
 *  run, so no step ran and nothing the model writes can change it this turn. Unlike
 *  {@link buildReportFeedback} it says NOT to call build again: finish the edits, tell
 *  the user the preview could not be refreshed. The loop ends the turn on a second
 *  failed container step regardless. */
function buildUnavailableFeedback(report: BuildReport, touchedPaths: string[]): string {
  const tail = stepFailed(report.container) ? (report.container as { tail: string }).tail : '';
  const files = [...new Set(touchedPaths)];
  return (
    `The build box did not run, so nothing was built:\n\`\`\`\n${tail}\n\`\`\`\n\n` +
    `Files written this turn: ${files.join(', ') || '(none)'}\n\n` +
    `This is not something the code can fix. Do not call build again this turn: finish any edits ` +
    `you still need, then reply to the user with what you changed and that nothing was built this turn.`
  );
}

function buildReportFeedback(report: BuildReport, touchedPaths: string[]): string {
  const parts: string[] = [];
  for (const [name, step] of [
    ['container', report.container], ['ontology', report.ontology], ['bundle', report.bundle],
  ] as const) {
    if (stepFailed(step)) parts.push(`${name} step failed:\n\`\`\`\n${(step as { tail: string }).tail}\n\`\`\``);
  }
  parts.push(...formatProblems(problemsOf(report)));
  const files = [...new Set(touchedPaths)];
  return (
    `The build reported problems.\n\n${parts.join('\n\n')}\n\n` +
    `Files written this turn: ${files.join(', ') || '(none)'}\n\n` +
    `Fix and call build again.`
  );
}

/**
 * The user-layer message after a build whose install `.dev` answered with something the app's
 * source can fix, or `undefined` when it answered nothing to fix. A hook that threw or outlasted
 * its bound left `.dev` on its old version. A create the host refused, such as one that met a slug
 * another node holds under the same parent, made nothing while the version installed. A version
 * another build replaced, a refusal of the install itself and an answer that never arrived are
 * nothing the source can change, so the model reads them on the call and no fix round follows.
 */
export function installFeedback(install: InstallOutcome): string | undefined {
  if ('error' in install) {
    const { error } = install;
    if (!isOntologyHookError(error)) return undefined;
    return (
      `The build landed, but .dev did not install its ontology version: the onNewOntologyVersion hook ` +
      `in src/ontology/index.ts failed, so .dev still runs the version before it.\n\`\`\`\n${error.message}\n\`\`\`\n\n` +
      `Fix the hook and call build again.`
    );
  }
  if (install.refused.length === 0) return undefined;
  return (
    `.dev installed ontology version ${install.version}, but the host refused some of its hook's calls, ` +
    `so they changed nothing:\n\`\`\`\n${modelText(install.refused)}\n\`\`\`\n\n` +
    `Fix them in src/ontology/index.ts and call build again.`
  );
}

// ─── Model-response parsing ──────────────────────────────────────────────

/**
 * Extract tool_calls + text from a raw `env.AI.run` response, defensively (m2):
 * handles the OpenAI shape (`choices[0].message.tool_calls`), the `{ response }`
 * shape (no tool_calls → empty), and malformed per-call `arguments` JSON (the
 * call survives with `args: undefined` so the loop reports it rather than crashing).
 */
export function parseModelTurn(raw: unknown): ParsedModelTurn {
  const out = (raw ?? {}) as any;
  const msg = out?.choices?.[0]?.message ?? {};
  const text: string =
    typeof msg.content === 'string'
      ? msg.content
      : typeof out?.response === 'string'
        ? out.response
        : typeof out === 'string'
          ? out
          : '';
  const reasoning: string = typeof msg.reasoning_content === 'string' ? msg.reasoning_content : '';
  const rawToolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
  const toolCalls: ParsedToolCall[] = rawToolCalls.map((tc: any, i: number) => parseToolCall(tc, i));
  return { toolCalls, rawToolCalls, text, reasoning };
}

/** A value's canonical text, its object keys sorted, so logically identical values give the same
 *  text: the identical-call detector hashes it with FNV-1a, and the Galaxy compares a tab's answer
 *  with what its round already holds. */
export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'undefined';
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  const keys = Object.keys(v as Record<string, unknown>).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify((v as any)[k])}`).join(',')}}`;
}
function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return h.toString(16);
}

/** A message's text, its text parts joined where it has parts. */
export function contentText(content: ChatMessage['content']): string {
  return typeof content === 'string' ? content : content.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('\n');
}

function toolResultMessage(id: string, payload: unknown): ChatMessage {
  return { role: 'tool', tool_call_id: id, content: modelText(payload) };
}

// ─── A turn's stored rounds ──────────────────────────────────────────────

/** One tool call as a round stores it: the provider's call whole, and once it has run, what it
 *  came to. `post`, `claims`, `result` and `error` are all absent until then. */
export interface StoredCall {
  /** The call as the provider returned it, `{ id, type, function: { name, arguments } }`, with
   *  the argument text as the model wrote it. The arguments are stored here once and parsed when read. */
  raw: unknown;
  /** The person's message the call acted for, the one its turn took up, by its whole key. */
  messageSnapshot?: MessageSnapshot;
  /** The claims the call ran under, whole. */
  claims?: CallClaims;
  result?: unknown;
  error?: string;
}

/** One round of a turn as it is stored: what the model returned, and what each call came to. */
export interface StoredRound {
  /** 1 for the turn's first model call, one more for each after it. */
  index: number;
  text: string;
  reasoning?: string;
  calls: StoredCall[];
  /** The closing step's round only: each post it was shown, with the `validFrom` it read. */
  closing?: Array<{ id: string; validFrom: string }>;
}

/** What a round write answers: written, or a repeat of a write already made; refused because
 *  another writer changed the round; or refused because the turn's row names another turn. */
export type RoundWriteOutcome = 'ok' | 'conflict' | 'not-this-turn';

/**
 * Where a turn's rounds are kept, and the one place the loop reads what the turn has done. Each
 * write after a round's first names the version it read, so a write over a round someone else
 * changed answers `conflict` and writes nothing.
 */
export interface RoundStore {
  /** The turn's rounds, each with its id and the version a later write of it names. */
  read(): Promise<Array<{ id: string; version: string; round: StoredRound }>>;
  /** Store a new round, as the model's reply arrives. */
  create(round: StoredRound): Promise<RoundWriteOutcome>;
  /** Store `round` again, building on `version`, as one of its calls' results lands. */
  update(id: string, round: StoredRound, version: string): Promise<RoundWriteOutcome>;
  /** The indexes of the rounds whose model call a wake found cut off, from the turn's row. */
  interrupted(): Promise<number[]>;
  /** Record on the turn's row that the model call for round `index` was cut off: `again` when the
   *  row records it already, `not-this-turn` when the row names another turn. The write is
   *  synchronous, so it lands before the call is made again. */
  recordInterrupted(index: number): Promise<'recorded' | 'again' | 'not-this-turn'>;
  /** Whether the turn's row still names this turn. A run asks before each dispatch, since a turn
   *  our own code ended may still be running. */
  isCurrent(): Promise<boolean>;
}

/** Where the content of a file the model read is kept, by its git blob id (`oid`). */
export interface BlobStore {
  write(content: string | Uint8Array): Promise<string>;
  /** A blob's text. Throws for an `oid` the store does not hold. A picture's bytes are read only
   *  as a request is sent. */
  read(oid: string): Promise<string>;
}

/** The error a call a wake found in flight is answered with, in place of running it again. */
export const INTERRUPTED_CALL_ERROR =
  'This call was cut off when the server restarted, and it was not run again. It may have run, so ' +
  'files may have changed: read what you need before you rely on it. A git command may have moved ' +
  'the head, so read git log -n 1 before you repeat one.';

/** The note a rebuild puts after the round before one whose model call was cut off. */
export const INTERRUPTED_ROUND_NOTE =
  'The server restarted while your next reply was being written, so it was lost. Continue from here.';

/** What a call the identical-call detector stopped at records as its result. */
const REPEATED_CALL = 'loop-detected';

/** The error a `take_up` inside a turn records. */
const TAKE_UP_IN_TURN = 'take_up picks a post when you are asked to decide; this turn has already taken one up, and every tool in it runs under that post. Another person\'s work waits for a turn that takes up their post.';

/** A store kept in memory, for the loop's own tests: the Galaxy keeps a turn's rounds as `Round`
 *  Resources. A write names the version it read, as the real store's does, and a later write over
 *  a changed round answers `conflict`. */
export function memoryRoundStore(interrupted: number[] = []): RoundStore {
  const rows = new Map<string, { version: number; round: StoredRound }>();
  let ids = 0;
  return {
    read: async () => [...rows].map(([id, row]) => ({ id, version: String(row.version), round: structuredClone(row.round) })),
    create: async (round) => { rows.set(`round-${++ids}`, { version: 1, round: structuredClone(round) }); return 'ok'; },
    update: async (id, round, version) => {
      const row = rows.get(id);
      if (!row || String(row.version) !== version) return 'conflict';
      rows.set(id, { version: row.version + 1, round: structuredClone(round) });
      return 'ok';
    },
    interrupted: async () => [...interrupted],
    recordInterrupted: async (index) => {
      if (interrupted.includes(index)) return 'again';
      interrupted.push(index);
      return 'recorded';
    },
    isCurrent: async () => true,
  };
}

/** Blobs kept in a map, ids made up, for the loop's own tests: the Galaxy keeps them in the
 *  Workspace's git store. */
export function memoryBlobs(): BlobStore {
  const byOid = new Map<string, string>();
  return {
    write: async (written) => {
      const content = typeof written === 'string' ? written : new TextDecoder('latin1').decode(written);
      const oid = `blob-${fnv1a(content)}-${content.length}`;
      byOid.set(oid, content);
      return oid;
    },
    read: async (oid) => {
      const content = byOid.get(oid);
      if (content === undefined) throw new Error(`no blob ${oid}`);
      return content;
    },
  };
}

// ─── Rebuilding a turn from its rounds ───────────────────────────────────

/** What a turn does next, read from its rounds. */
export type NextStep =
  | { kind: 'model'; index: number }
  | { kind: 'dispatch'; index: number; call: number }
  /** A `build` call's install is out, and `.dev`'s answer continues the turn. */
  | { kind: 'waiting'; index: number; call: number }
  | { kind: 'stop'; stop: StopReason; detail: string };

/** Everything the loop once held in locals between rounds, worked out from the rounds. */
export interface TurnState {
  messages: ChatMessage[];
  /** The params of the next model call: the fix params after a round that saw an error. */
  params: ModelParams;
  appliedPaths: string[];
  lastBuild?: BuildReport;
  /** The identical-call detector's memory: every hashed call so far. */
  callHashes: Set<string>;
  /** The repeated-text detector's memory. */
  textHashes: Set<string>;
  containerFailures: number;
  /** The bytes of pictures the next request carries, its post's included. */
  pictureBytes: number;
  /** The model calls the loop has made, the closing step's excluded. */
  rounds: number;
  toolCalls: ToolCall[];
  output: string;
  reasoning: string;
  answers?: string[];
  /** The closing step's round, when one is stored. */
  closing?: StoredRound;
  next: NextStep;
}

/** One stored call parsed as {@link parseModelTurn} parses a fresh one. */
function parseToolCall(tc: any, i: number): ParsedToolCall {
  const fn = tc?.function ?? tc ?? {};
  const name = String(fn?.name ?? tc?.name ?? '');
  const rawArgs = typeof fn?.arguments === 'string'
    ? fn.arguments
    : fn?.arguments !== undefined
      ? JSON.stringify(fn.arguments)
      : '{}';
  let args: unknown;
  let argsParseError: string | undefined;
  try {
    args = JSON.parse(rawArgs);
  } catch (e) {
    argsParseError = e instanceof Error ? e.message : String(e);
  }
  return { id: String(tc?.id ?? `call_${i}`), name, rawArgs, args, argsParseError };
}

/** Whether a call's outcome is on record. */
const ran = (call: StoredCall): boolean => call.result !== undefined || call.error !== undefined;

/** The identical-call detector's key for a call. */
const callHash = (tc: ParsedToolCall): string => `${tc.name}:${fnv1a(stableStringify(tc.args))}`;

/** Whether the identical-call detector counts this call: one whose arguments parsed, of a tool
 *  that exists, past the two that end or refuse before it, and not exempt. A call refused for its
 *  shape is counted too, which changes nothing: the same call again is refused for the same shape
 *  before the detector is asked. */
const detected = (tc: ParsedToolCall): boolean =>
  tc.args !== undefined && tc.name in TOOL_ARG_TYPE && tc.name !== 'mark_complete' && tc.name !== 'take_up'
  && !LOOP_DETECTOR_EXEMPT.has(tc.name);

/**
 * Work out from the opening prompt and a turn's rounds what the loop's locals held, and what is
 * next. Pure: a call's result becomes the model's text through {@link modelText}, a text file's
 * content comes from `blobs` by its `oid`, a picture stays a reference to its blob until a request
 * is sent, and build feedback is computed from the report and the
 * files written before it, so the same rounds always give the same `messages`.
 *
 * What is next, in this order: a stop recorded in a round ends the turn (a `mark_complete`, the
 * call the identical-call detector stopped at, a second failed container step, a post that moved
 * on), as do repeated text and a reply with no call; then the first call with no outcome is
 * dispatched; then, with every call run, the round cap stops the turn or the next model call is
 * made. Rounds whose indexes skip or repeat end it as a `conflict`, since another writer changed
 * them. A cut-off model call leaves no round, so the note for it goes after the round before.
 */
export function rebuildTurn(input: {
  prompt: ChatMessage[];
  rounds: StoredRound[];
  interrupted: readonly number[];
  blobs: ReadonlyMap<string, string>;
  config: CodegenLoopConfig;
  /** Whether the install of the `build` call at `index` and `call` was out before the rounds
   *  were read ({@link CodegenLoopDeps.installsOut}). */
  awaitingInstall?: (index: number, call: number) => boolean;
}): TurnState {
  const { config, blobs } = input;
  const messages: ChatMessage[] = [...input.prompt];
  const toolCalls: ToolCall[] = [];
  const appliedPaths: string[] = [];
  const callHashes = new Set<string>();
  const textHashes = new Set<string>();
  const reasoningParts: string[] = [];
  let lastBuild: BuildReport | undefined;
  let containerFailures = 0;
  let pictureBytes = input.prompt.flatMap((m) => (typeof m.content === 'string' ? [] : m.content))
    .reduce((sum, p) => sum + ('bytes' in p ? p.bytes : 0), 0);
  let output = '';
  let sawError = false;
  let answers: string[] | undefined;
  let next: NextStep | undefined;

  const sorted = [...input.rounds].sort((a, b) => a.index - b.index);
  const closing = sorted.at(-1)?.closing ? sorted.at(-1) : undefined;
  const loopRounds = closing ? sorted.slice(0, -1) : sorted;
  const state = (): TurnState => ({
    messages, params: sawError ? config.fixParams : config.generateParams, appliedPaths, lastBuild,
    callHashes, textHashes, containerFailures, pictureBytes, rounds: loopRounds.length, toolCalls, output,
    reasoning: reasoningParts.join('\n\n— — —\n\n'), ...(answers ? { answers } : {}),
    ...(closing ? { closing } : {}), next: next!,
  });
  if (sorted.some((r, i) => r.index !== i + 1) || loopRounds.some((r) => r.closing)) {
    next = { kind: 'stop', stop: 'conflict', detail: 'this turn\'s stored rounds skip or repeat an index' };
    return state();
  }
  const cutOff = new Set(input.interrupted);
  const note = (index: number): void => {
    if (cutOff.has(index)) messages.push({ role: 'user', content: INTERRUPTED_ROUND_NOTE });
  };

  // What a round adds as user messages, held until every tool result of the round is in: both
  // lanes refuse a user message between the results answering one assistant message's calls.
  const after: ChatMessage[] = [];
  // A tool's result is text, so the picture rides a user message after the round's results.
  const showPicture = (id: string, label: string, picture: StoredImagePart, named: object) => {
    pictureBytes += picture.bytes;
    messages.push(toolResultMessage(id, { ...named, shown: 'as the picture in a message after the results' }));
    after.push({ role: 'user', content: [{ type: 'text', text: `The picture ${label}:` }, picture] });
  };
  const flush = (): void => { messages.push(...after.splice(0)); };

  rounds: for (const round of loopRounds) {
    note(round.index);
    output = round.text;
    if (round.reasoning !== undefined && round.reasoning.trim().length > 0) reasoningParts.push(round.reasoning);
    const text = round.text.trim();
    if (text.length > 0) {
      const th = fnv1a(text);
      if (textHashes.has(th)) { next = { kind: 'stop', stop: 'loop-detected', detail: 'repeated model text' }; break; }
      textHashes.add(th);
    }
    if (round.calls.length === 0) {
      messages.push({ role: 'assistant', content: round.text });
      next = { kind: 'stop', stop: 'no-tool-calls', detail: 'model returned no tool calls' };
      break;
    }
    const parsed = round.calls.map((c, i) => parseToolCall(c.raw, i));
    // A call whose arguments did not parse goes back with `{}` in their place: the provider parses
    // every tool call in the history it is sent, and refuses the whole next request with a 400 over
    // one it cannot. The tool message that answers it still quotes what the model wrote.
    const echoed = round.calls.map((c, i) => {
      const raw = c.raw as any;
      return parsed[i]!.args === undefined ? { ...raw, function: { ...(raw?.function ?? {}), arguments: '{}' } } : raw;
    });
    messages.push({ role: 'assistant', content: round.text, tool_calls: echoed });
    sawError = false;

    for (let i = 0; i < round.calls.length; i++) {
      const call = round.calls[i]!;
      const tc = parsed[i]!;
      if (!ran(call)) { next = { kind: 'dispatch', index: round.index, call: i }; break rounds; }
      const acted = { ...(call.messageSnapshot !== undefined ? { messageSnapshot: call.messageSnapshot } : {}), ...(call.claims !== undefined ? { claims: call.claims } : {}) };
      const result = call.result as { stopped?: string; detail?: string } | undefined;
      if (result?.stopped === REPEATED_CALL) {
        next = { kind: 'stop', stop: 'loop-detected', detail: result.detail ?? `repeated tool call ${tc.name}` };
        break rounds;
      }
      // A call a wake answered as interrupted may not have run, and its error tells the model so,
      // so the same call again is a retry, and the detector does not count the first.
      if (detected(tc) && call.error !== INTERRUPTED_CALL_ERROR) callHashes.add(callHash(tc));
      if (call.error !== undefined) {
        toolCalls.push({ name: tc.name, args: tc.args ?? tc.rawArgs, error: call.error, ...acted });
        if (call.error === POST_MOVED_DETAIL) { next = { kind: 'stop', stop: 'post-moved', detail: POST_MOVED_DETAIL }; break rounds; }
        messages.push(toolResultMessage(tc.id, { error: call.error }));
        sawError = true;
        continue;
      }
      if (tc.name === 'mark_complete') {
        const named = (tc.args as { answers?: string[] }).answers;
        toolCalls.push({ name: tc.name, args: named ? { answers: named } : {} });
        messages.push(toolResultMessage(tc.id, call.result));
        if (named) answers = named;
        output = markCompleteMessage(tc.args) ?? output;
        next = { kind: 'stop', stop: 'complete', detail: 'mark_complete' };
        break rounds;
      }
      toolCalls.push({ name: tc.name, args: tc.args, result: call.result, ...acted });
      if (tc.name === 'build') {
        const { install, ...report } = call.result as BuildCallResult;
        // An install still out: its answer continues the turn, and the model reads the two together.
        if (install === undefined && input.awaitingInstall?.(round.index, i)) {
          next = { kind: 'waiting', index: round.index, call: i };
          break rounds;
        }
        lastBuild = report;
        messages.push(toolResultMessage(tc.id, call.result));
        const fix = install === undefined ? undefined : installFeedback(install);
        if (fix !== undefined) {
          sawError = true;
          after.push({ role: 'user', content: fix });
        }
        if (stepFailed(report.container)) {
          containerFailures++;
          if (containerFailures >= 2) { next = { kind: 'stop', stop: 'build-unavailable', detail: 'the container step failed twice in one turn' }; break rounds; }
          sawError = true;
          after.push({ role: 'user', content: buildUnavailableFeedback(report, appliedPaths) });
          continue;
        }
        if (!buildIsClean(report)) {
          sawError = true;
          after.push({ role: 'user', content: buildReportFeedback(report, appliedPaths) });
        }
        continue;
      }
      if (tc.name === 'read_file') {
        const { path, oid, picture } = call.result as { path: string; oid: string; picture?: StoredImagePart };
        if (picture) {
          showPicture(tc.id, path, picture, { path });
          continue;
        }
        const content = blobs.get(oid);
        if (content === undefined) throw new Error(`rebuilding the turn needs the blob ${oid}, which was not read`);
        messages.push(toolResultMessage(tc.id, { path, content }));
        continue;
      }
      if (tc.name === 'read_attachment') {
        const read = call.result as NamedFile & { oid?: string; picture?: StoredImagePart };
        if (read.picture) {
          showPicture(tc.id, attachmentLabel(read), read.picture, { id: read.id, name: read.name });
          continue;
        }
        const content = blobs.get(read.oid!);
        if (content === undefined) throw new Error(`rebuilding the turn needs the blob ${read.oid}, which was not read`);
        messages.push(toolResultMessage(tc.id, { id: read.id, name: read.name, content }));
        continue;
      }
      if (tc.name === 'keep_attachment') appliedPaths.push((call.result as { kept: string }).kept);
      if (tc.name === 'write_file') appliedPaths.push((call.result as { written: string }).written);
      if (tc.name === 'edit_file') appliedPaths.push((call.result as { edited: string }).edited);
      messages.push(toolResultMessage(tc.id, call.result));
    }
    flush();
  }
  flush();

  if (!next) {
    note(loopRounds.length + 1);
    next = loopRounds.length >= config.maxToolDepth
      ? { kind: 'stop', stop: 'max-depth', detail: `reached maxToolDepth ${config.maxToolDepth}` }
      : { kind: 'model', index: loopRounds.length + 1 };
  }
  return state();
}

/** The file tools that write the workspace. A git command may too (`gitWroteWorkspace`). */
export const WRITE_TOOLS: ReadonlySet<string> = new Set(['write_file', 'edit_file', 'keep_attachment']);

/** The `oid` of every `read_file` and `read_attachment` result in `rounds`, which a rebuild reads back. */
const READS_A_BLOB: ReadonlySet<string> = new Set(['read_file', 'read_attachment']);
function readOids(rounds: StoredRound[]): string[] {
  const out: string[] = [];
  for (const round of rounds) {
    for (const call of round.calls) {
      const oid = (call.result as { oid?: unknown } | undefined)?.oid;
      if (typeof oid === 'string' && READS_A_BLOB.has(parseToolCall(call.raw, 0).name)) out.push(oid);
    }
  }
  return out;
}

// ─── The loop ────────────────────────────────────────────────────────────

/** A turn's state as a result: the loop's own, with how this invocation ended. */
function resultOf(state: TurnState, stop: LoopResult['stop'], detail: string): LoopResult {
  return {
    stop, detail, rounds: state.rounds, toolCalls: state.toolCalls, messages: state.messages,
    appliedPaths: state.appliedPaths, lastBuild: state.lastBuild, output: state.output,
    reasoning: state.reasoning, ...(state.answers ? { answers: state.answers } : {}),
    ...(state.closing ? { closing: state.closing } : {}),
  };
}

/**
 * A turn's result as its stored rounds leave it, for a turn our own code ends without its run: one
 * past its deadline, or one whose run threw. It reads no blob, since nothing is sent to the model,
 * so the files the turn read stand empty in its `messages`.
 */
export function stoppedTurn(input: {
  prompt: ChatMessage[]; rounds: StoredRound[]; interrupted: readonly number[]; stop: StopReason; detail: string;
}): LoopResult {
  const blobs = new Map(readOids(input.rounds).map((oid) => [oid, '']));
  const state = rebuildTurn({ prompt: input.prompt, rounds: input.rounds, interrupted: input.interrupted, blobs, config: DEFAULT_LOOP_CONFIG });
  return resultOf(state, input.stop, input.detail);
}

/**
 * Run a turn from its stored rounds until it ends or waits. It holds nothing between steps:
 * before each model call and each dispatch it reads the turn's rounds and works out where the
 * turn stands ({@link rebuildTurn}), so a second invocation on the same store continues the turn
 * where the first left it. A reply is stored as it arrives, before its calls run, and each call's
 * outcome joins its round as it lands, with the post the call acted for and the claims it ran
 * under. Only a model call cut off before it returned is paid for again.
 *
 * It returns, never throws, on model or tool misbehaviour: a call that cannot run records why as
 * its error, and the turn goes on. It returns `error` when a model call throws, `post-moved` when
 * the post the turn took up changed under a tool, `conflict` when a round write finds another
 * writer changed the round, `not-this-turn` when the turn's row names another turn, `interrupted`
 * when a woken run finds a model call cut off where one was cut off before, and `waiting` when a
 * call leaves the Galaxy or a build's install is out, whose answer continues the turn. A store or blob read that
 * throws propagates.
 *
 * Per call, in order: a call a wake found in flight is answered as interrupted; malformed
 * arguments, an unknown tool and a shape or unknown-key refusal each record that call's error
 * (`mark_complete` included); a valid `mark_complete` records that it ends the turn; the
 * identical-call detector runs for every tool not in {@link LOOP_DETECTOR_EXEMPT}; then the tool
 * runs through its dep.
 */
export async function runCodegenLoop(
  initial: { system: ChatMessage; user: ChatMessage },
  deps: CodegenLoopDeps,
  config: CodegenLoopConfig = DEFAULT_LOOP_CONFIG,
): Promise<LoopResult> {
  const prompt = [initial.system, initial.user];
  // Each blob read once in an invocation: its bytes are named by their content.
  const blobs = new Map<string, string>();
  // A woken run's first step is the one the eviction cut off; every step after it is ordinary.
  let woken = deps.woken === true;
  let inFlight: { index: number; call: number } | undefined;
  for (;;) {
    const awaitingInstall = deps.installsOut?.();
    const stored = await deps.rounds.read();
    const interrupted = await deps.rounds.interrupted();
    for (const oid of readOids(stored.map((s) => s.round))) {
      if (!blobs.has(oid)) blobs.set(oid, await deps.blobs.read(oid));
    }
    const state = rebuildTurn({
      prompt, rounds: stored.map((s) => s.round), interrupted, blobs, config,
      ...(awaitingInstall ? { awaitingInstall } : {}),
    });
    const next = state.next;
    if (next.kind === 'waiting') return resultOf(state, 'waiting', 'a build\'s install is out and its answer will continue the turn');
    if (woken) {
      woken = false;
      if (next.kind === 'model') {
        // Recorded before the call is made again, so a second cut finds it.
        const recorded = await deps.rounds.recordInterrupted(next.index);
        if (recorded === 'again') return resultOf(state, 'interrupted', `the model call for round ${next.index} was cut off twice`);
        if (recorded === 'not-this-turn') return resultOf(state, recorded, 'the turn\'s row names another turn');
        continue;
      }
      if (next.kind === 'dispatch') inFlight = { index: next.index, call: next.call };
    }
    if (next.kind === 'stop') return resultOf(state, next.stop, next.detail);

    if (next.kind === 'model') {
      let raw: unknown;
      try {
        raw = await deps.callModel(state.messages, state.params);
      } catch (e) {
        // A refused or broken model call is a CONTROLLED end, never an uncaught throw: the
        // turn still commits a reply, so nobody waits on a turn that already died (2026-09-06: a
        // Workers AI 429 threw out of the turn and no reply landed).
        // `rounds` stays the count of the turn's stored rounds: a failed call left none.
        return resultOf(state, e instanceof ModelRefusedError ? 'model-refused' : 'error', `the model call failed: ${e instanceof Error ? e.message : String(e)}`);
      }
      const turn = parseModelTurn(raw);
      // Emit this round's thinking as a progress step (coarse, not tokens) — unless it
      // already streamed live through `onDelta`, in which case only a line break separates rounds.
      const step = turn.reasoning.trim() || turn.text.trim();
      if (step.length > 0) deps.onProgress?.(deps.onDelta ? '\n' : step);
      const written = await deps.rounds.create({
        index: next.index, text: turn.text,
        ...(turn.reasoning.trim().length > 0 ? { reasoning: turn.reasoning } : {}),
        calls: (turn.rawToolCalls as unknown[]).map((raw) => ({ raw })),
      });
      if (written !== 'ok') return resultOf(state, written, `the round's write answered ${written}`);
      continue;
    }

    if (!(await deps.rounds.isCurrent())) return resultOf(state, 'not-this-turn', 'the turn\'s row names another turn');
    const entry = stored.find((s) => s.round.index === next.index)!;
    const cut = inFlight?.index === next.index && inFlight.call === next.call;
    inFlight = undefined;
    const outcome = await dispatch(entry, next.call, state, deps, blobs, cut);
    if (outcome === 'waiting') return resultOf(state, 'waiting', 'a call left the Galaxy and its answer will continue the turn');
    if (outcome !== 'ok') return resultOf(state, outcome, `the round's write answered ${outcome}`);
  }
}

/**
 * Run one stored call, and store what it came to on its round, naming the version the round was
 * read at. Answers the write's outcome, or `waiting` for a call sent off the Galaxy. A call `cut`
 * off by an eviction is answered as interrupted and not run.
 */
async function dispatch(
  entry: { id: string; version: string; round: StoredRound },
  i: number,
  state: TurnState,
  deps: CodegenLoopDeps,
  blobs: Map<string, string>,
  cut: boolean,
): Promise<RoundWriteOutcome | 'waiting'> {
  const { round } = entry;
  const tc = parseToolCall(round.calls[i]!.raw, i);
  const record = (outcome: Omit<StoredCall, 'raw'>): Promise<RoundWriteOutcome> =>
    deps.rounds.update(entry.id, {
      ...round, calls: round.calls.map((c, j) => (j === i ? { raw: c.raw, ...outcome } : c)),
    }, entry.version);
  const acted = (): Omit<StoredCall, 'raw'> => deps.attribution?.() ?? {};
  /** A tool's throw as the call's outcome. A moved post is recorded with no claims: nothing ran. */
  const failed = (e: unknown): Promise<RoundWriteOutcome> => postMoved(e)
    ? record({ error: POST_MOVED_DETAIL })
    : record({ error: e instanceof Error ? e.message : String(e), ...acted() });
  /** Throw when a picture would take the turn past what it may be shown. */
  const requireRoom = (label: string, bytes: number): void => {
    const refused = pastTurnLimit(bytes, state.pictureBytes);
    if (refused !== undefined) throw new Error(`${label}: ${refused}`);
  };
  /** Record what `call` answers as it is, and show `step`. */
  const answered = async <T>(call: () => Promise<T>, step: (result: T) => string) => {
    try {
      const result = await call();
      const by = acted();
      deps.onProgress?.(stepLine(step(result)));
      return record({ result, ...by });
    } catch (e) { return failed(e); }
  };

  if (cut) return record({ error: INTERRUPTED_CALL_ERROR, ...acted() });
  if (tc.args === undefined) {
    // A reply that reaches its length limit ends mid-string, which is what this most often is.
    return record({ error: `malformed tool arguments: ${tc.argsParseError ?? 'not JSON'}. If they were cut off, your reply reached its length limit: write a smaller file, moving part of it into \`src/components/*.vue\`, and add the rest with edit_file.` });
  }
  if (!(tc.name in TOOL_ARG_TYPE)) return record({ error: `unknown tool '${tc.name}'` });
  // typia shape validation (+ the unknown-key refusal) of untrusted model output BEFORE dispatch,
  // for every tool alike, `mark_complete` included.
  const shape = await deps.validateToolArgs(tc.name, tc.args);
  if (!shape.ok) return record({ error: shape.error });
  if (tc.name === 'mark_complete') {
    return markCompleteMessage(tc.args) === undefined
      ? record({ error: EMPTY_MESSAGE })
      : record({ result: { ok: true } });
  }
  // A pick belongs to a decision, which is not this loop.
  if (tc.name === 'take_up') return record({ error: TAKE_UP_IN_TURN });
  // The identical-call detector: the same name and arguments as an earlier call. A write_file
  // with new content is not identical, so a fix is never stopped.
  if (detected(tc) && state.callHashes.has(callHash(tc))) {
    return record({ result: { stopped: REPEATED_CALL, detail: `repeated tool call ${tc.name}` } });
  }
  const args = tc.args as Record<string, any>;
  switch (tc.name) {
    case 'build': {
      // One ephemeral container cycle running every step; its per-step report is the result,
      // and a failed step or a finding makes the next round a fix round, never an abort.
      deps.onProgress?.(stepLine('building…'));
      let report: BuildReport;
      let install: BuildOutcome['install'];
      try {
        ({ report, install } = await deps.tools.build({ preview: args.preview }));
      } catch (e) {
        if (postMoved(e)) return failed(e);
        // A refusal at the chat floor is the poster's, not the box's: the model reads it as this
        // call's error, where a container failure would tell it not to build again.
        if (permissionDenied(e)) return failed(e);
        // The job never ran at all: a container-step failure, every other step honestly not run.
        const tail = e instanceof Error ? e.message : String(e);
        report = {
          container: { ran: true, ok: false, tail },
          ontology: { ran: false, why: 'the build job did not run' },
          typeCheck: { ran: false, checked: [], findings: [] },
          sourceCheck: { ran: false, why: 'the build job did not run' },
          bundle: { ran: false, why: 'the build job did not run' },
          preview: { refreshed: false, why: 'the build job did not run' },
        };
      }
      const written = await record({ result: report, ...acted() });
      if (written !== 'ok' || install === undefined) return written;
      // The install is sent only once the report is on the call, so its answer always finds the
      // report there. It names the version the round holds after that write, which it builds on.
      // The loop's next read then finds the install out and ends the run `waiting`, or finds
      // `.dev`'s answer already on the call and goes on.
      const after = (await deps.rounds.read()).find((s) => s.id === entry.id);
      if (!after) return 'conflict';
      try {
        install({ roundId: entry.id, version: after.version, index: round.index, call: i, callId: tc.id });
      } catch {
        // A send that threw leaves no answer coming, so the model reads the report alone, as after
        // an eviction before the send. The entry logs why.
      }
      return 'ok';
    }
    case 'invite':
      return answered(() => deps.tools.invite(args.email, args.scopeAdmin), () => `invited ${args.email}`);
    case 'run_in_tab':
      // The call leaves the host, and its answer continues the turn, so this invocation ends.
      try {
        deps.tools.run_in_tab(args.tab, args.code, { roundId: entry.id, version: entry.version, index: round.index, call: i, callId: tc.id });
      } catch (e) { return failed(e); }
      deps.onProgress?.(stepLine(`asked the ${args.tab} tab to run code`));
      return 'waiting';
    case 'read_file':
      try {
        const content = await deps.tools.read_file(args.path, args.offset);
        if (typeof content !== 'string') requireRoom(args.path, content.bytes.length);
        const by = acted();
        deps.onProgress?.(stepLine(`read ${args.path}`));
        if (typeof content !== 'string') {
          // The id sits inside `picture`, never at the result's own `oid`, which is read as text.
          const picture: StoredImagePart = { type: 'image', mediaType: content.mediaType, bytes: content.bytes.length, oid: await deps.blobs.write(content.bytes) };
          return record({ result: { path: args.path, bytes: content.bytes.length, picture }, ...by });
        }
        // The model gets the content; the round records its size in UTF-8 bytes and the blob id
        // the content is kept under, never the content, which reaches every reader of the round.
        const oid = await deps.blobs.write(content);
        blobs.set(oid, content);
        return record({ result: { path: args.path, bytes: new TextEncoder().encode(content).length, oid }, ...by });
      } catch (e) { return failed(e); }
    case 'read_attachment':
      try {
        const read = await deps.tools.read_attachment(args.id);
        if ('picture' in read) requireRoom(attachmentLabel(read.file), read.picture.bytes);
        const by = acted();
        deps.onProgress?.(stepLine(`opened ${read.file.name}`));
        if ('picture' in read) return record({ result: { ...read.file, picture: read.picture }, ...by });
        // The text is kept as `read_file` keeps a file's, under a blob id the round records.
        const oid = await deps.blobs.write(read.text);
        blobs.set(oid, read.text);
        return record({ result: { ...read.file, bytes: new TextEncoder().encode(read.text).length, oid }, ...by });
      } catch (e) { return failed(e); }
    case 'keep_attachment':
      try {
        const kept = await deps.tools.keep_attachment(args.id, args.path);
        const by = acted();
        deps.onProgress?.(stepLine(`kept ${kept.path}`));
        return record({ result: { kept: kept.path, oid: kept.oid }, ...by });
      } catch (e) { return failed(e); }
    case 'edit_file':
      try {
        const written = await deps.tools.edit_file(args.path, args.anchor, args.replacement);
        const by = acted();
        deps.onProgress?.(stepLine(`edited ${written.path}`));
        return record({ result: { edited: written.path, oid: written.oid }, ...by });
      } catch (e) { return failed(e); }
    case 'git':
      // The step names the subcommand alone: an argument can be anything a person typed.
      return answered(() => deps.tools.git(args.args), () => `git ${gitSubcommand(args.args)}`.trimEnd());
    case 'list_files':
      return answered(() => deps.tools.list_files(args.path), () => `listed ${args.path}`);
    case 'grep': {
      const { pattern, path, ...options } = args;
      return answered(() => deps.tools.grep(pattern, path, options), () => `searched ${path}`);
    }
    case 'remove_reference':
      return answered(() => deps.tools.remove_reference(args.name), ({ removed }) => `removed ${removed}`);
    case 'write_file': {
      // A PURE write. The path rule is the entry's, so a refused path arrives here as
      // a throw and is recorded as the call's error.
      try {
        const written = await deps.tools.write_file(args.path, args.content);
        const by = acted();
        deps.onProgress?.(stepLine(`wrote ${written.path}`));
        return record({ result: { written: written.path, oid: written.oid }, ...by });
      } catch (e) { return failed(e); }
    }
    default:
      return record({ error: `no code runs the tool '${tc.name}'` });
  }
}
