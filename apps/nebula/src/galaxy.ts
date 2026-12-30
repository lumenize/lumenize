/**
 * Galaxy — the app-level brain, one DO per galaxy (instanceName = `{u}.{g}`, e.g. "acme.app").
 *
 * The collapse of three former nodes (Galaxy + DevStudio + DevContainer) into one class
 * (tasks/archive/nebula-galaxy-collapse-and-chat.md). It owns:
 *  - the **`.dev` Star's current ontology row**: the build compiles the Workspace's `.d.ts`
 *    to a `validatorBundle` row, and the Galaxy stores it when the build lands; the `.dev`
 *    Star pulls it on a version mismatch ({@link Galaxy.getCurrentOntology}).
 *  - the **git Workspace** (source of truth for the user-developer's app source) — a
 *    `@cloudflare/computer` SQLite-backed VFS in this DO's own storage, with host-side git
 *    (no container involved in fs or git work).
 *  - **Studio's agent**, which answers the chat's posts and writes most of the source. Its turns are
 *    run by the code it shares with an app's agent (`agent-turn.ts`), and what is Studio's alone is in
 *    `studio-agent.ts`: its tools, what its model is sent, and what a turn's reply says.
 *  - the **chat**, as Resources of the composed {@link Resources}.
 *  - the co-located **ephemeral build container** via raw `ctx.container` — a
 *    stateless build-box, never `extends Container` (containers.md).
 *
 * `extends ScopedMeshDO` for the structural tenant isolation its passage step enforces (passage into
 * `{u}.{g}`). Two guard tiers sit on top of it. The source entries — `readSource`,
 * `writeSource`, `buildNow` — carry `@mesh(requireChatFloor)`,
 * the chat floor: DAG `write` at the `messages` node, the same check that creating a post passes
 * at the door, so a collaborator's direct call and the turn their message triggers agree.
 * The resources door is bare `@mesh()` — chat participants are non-admin but
 * DAG-granted, and the per-op check lives inside the plane.
 */

import { addressOf, mesh, rawRpc } from '@lumenize/mesh';
import { debug } from '@lumenize/debug';
import { Workspace } from '@cloudflare/computer';
import { ContainerBackend, WorkspaceContainerAPI } from '@cloudflare/computer/backends/container';
import type { ContainerLaunchSpec } from '@cloudflare/computer/backends/container';
import { createGitClient, type GitIdentity } from '@cloudflare/computer/git';
import {
  getParserValidatorFacet,
  type ParserValidator,
} from '@lumenize/ts-runtime-parser-validator/runtime';
import { NEBULA_SUB, toRecordedClaims } from '@lumenize/mesh/auth';
import type { AuthClaims, HeldName, InviteSummary } from '@lumenize/mesh/auth';
import type { AuthFacade } from '@lumenize/mesh/auth/facade';
import type { Profile } from '@lumenize/mesh/auth/profile';
import { GATEWAY_PREFIX, InvalidArgumentError, ScopedMeshDO, hasDominionOver, requireDominionHere, splitAddress } from '@lumenize/mesh';
// Types only — the COMPILE itself runs in the container build job
// (tasks/archive/nebula-move-compilers-out-of-the-worker.md: the Worker orchestrates and
// stores, and does not build). No value import of the compile half may return here;
// scripts/check-worker-graph.mjs is the tripwire.
import type { OntologyVersionRow } from './ontology-compile';
import { ontologyVersionOf, readOntologyFolder } from '@lumenize/resources/ontology-version';
import { PLATFORM_TYPES_DTS, PLATFORM_TYPES_PATH } from './platform-types';
import { readScopeFile, removeScopeFiles } from './files';
import { FIRST_CALLS_MS, FirstCalls } from './first-calls';
import {
  deleteReference, listFolder, readReferenceFile, searchFiles,
  type FileListing, type GrepAnswer, type GrepOptions, type PictureRead,
} from './file-tools';
import { assertModelPath, isMissing, ONTOLOGY_TYPES_PATH } from './model-paths';
import { clipRunResult } from './tool-output';
import { queryResources, readResource, writeResources, type QueryResourcesArgs, type WriteAnswer } from './resource-tools';
import { runGitCommand, type GitResult } from './git-tool';
import type { AgentSettings } from './app-agent';
import { isTag } from './post-for-agent';
import { ProfileNames, type ProfileNamesNode, type ProfileNamesResults } from './profile-names';
import { PICTURE_MAX_BYTES, storePicture } from './profile-pictures';
import { attachmentKind, readAttachment, shownPicture, type AttachmentRead, type ReadFile } from './attachments';
import { ONTOLOGY_PATH, ONTOLOGY_TYPES_FILE, PLATFORM_TYPES_FILE, REPORT_MARKER, ROW_PATH, WS_ROOT, buildNeverRan, problemsOf, stepOk, wsPath } from './build-report';
import { modelLanes, type ModelLanes } from './model-call';
import { TURN_HEARTBEAT_MS } from '@lumenize/resources/turn-liveness';
import type { BuildReport, JobReport } from './build-report';
import { ABOUT_ID, ABOUT_NODE_ID, AGENT_SETTINGS_ID, ANYONE, isNodeNotFoundError, isOntologyStaleError, picturePath, postsOf, Resources, storedFormOf } from '@lumenize/resources';
import type { InstallOntologyVersionAnswer, NewOntologyVersionContext, NodeInviteOutcome, OntologySource, ResourcesHost, ResourcesRequests, ResourcesResults } from '@lumenize/resources';
import type { NodeGrant, WireOperationDescriptor as OperationDescriptor, _File } from '@lumenize/resources';
import { chatOntologySeedRow } from './chat-ontology';
import { AGENTS_FILES_NODE_ID, CHAT_NODE_ID, MESSAGES_NODE_ID, ROUNDS_NODE_ID, COLLABORATOR_GRANTS, type TurnSummary } from './chat-constants';
import { modelInUse } from './studio-model';
import { parseCast, type CastEntry } from './cast';
import { NO_PREVIEW_ERROR } from './studio-client';
import type { StudioClient } from './studio-client';
import type { Star } from './star';
import type { RunAnswer } from '@lumenize/resources/frontend';
import { serveApp, noAppResponse } from './serve';
import { afterCall, cloudflareCertificateApi, isFinalStatus, nextCall, onWake, packHosts, packNamesGalaxy, teardownSteps } from './certificate';
import type { CertificateAuthority } from './certificate';
import type { CertificateApi, CertificateState } from './certificate';
import { PUBLIC_PREFIX, PUBLIC_SCOPE_HEADER } from './page-forward';
import { LUMENIZE_ORIGIN_META } from '@lumenize/mesh/client';
import { deploymentOrigin, hostOrigin, personaMailDomain } from '@lumenize/mesh/client';
import { actForPost, AgentTurns, Later, postsIn, type CallAt, type EndedTurn, type TurnParts, type TurnReply } from './agent-turn';
import { SCAFFOLD_FILES } from './scaffold-seed';
import type { Snapshot } from '@lumenize/resources/client';
import { TOOL_ARGS_BUNDLE_ID } from './tool-args-constants';
import { TOOL_ARGS_VALIDATOR_MODULE } from './validator-seeds';
import {
  HELD_FOR_FINDINGS, NOT_JSON_ADVICE, STUDIO_TOOLS, studioLaterMessages, studioMessages, studioPostsForAgent, studioReply,
  type AgentProfileChange, type AppSource, type InstallOutcome, type StudioHost,
} from './studio-agent';
import { STEP_PARAMS, type ModelParams } from './model-reply';

// Type-only re-exports survive (erased — no value edge to the compile half); a VALUE re-export of
// `compileOntologyVersion` is the barrel edge that kept tsc in every consumer's bundle — import it
// from `./ontology-compile` directly where a test lane genuinely compiles.
export type { OntologyVersionConfig, OntologyVersionRow } from './ontology-compile';

// ─── Constants ───────────────────────────────────────────────────────

/**
 * Where the `.dev` Star's current row lives: this Galaxy's own storage, copied there when a build
 * lands. Never the mount — the job writes its row at {@link ROW_PATH} after `vite build` has run
 * the Workspace's own code, a root `postcss.config.*` or a Tailwind `@plugin` or `@config` module,
 * which could have written a file there, and nothing a build runs can write this key. One row, replaced by each landing: during development a version
 * nothing runs is never read again.
 */
const DEV_ONTOLOGY_ROW_KEY = 'galaxy:devOntologyRow';

const GIT_AUTHOR = { name: 'Lumenize', email: 'noreply@lumenize.io' };
const GIT_INITED_KEY = 'galaxy:gitInited';
/** The certificate pack's state (`certificate.ts` `CertificateState`), in this Galaxy's own storage. */
const CERTIFICATE_KEY = 'galaxy:certificate';
/** The one alarm id the certificate uses, so a second wake re-arms it rather than adding another. */
const CERTIFICATE_ALARM_ID = 'galaxy-certificate';
/** How long a teardown waits for an order already in flight before listing packs. */
const CERTIFICATE_ORDER_WAIT_MS = 20_000;

/**
 * How long one run of a turn may take. A run past it is ended with a line that says so, so a model or a
 * build that hangs does not hold the chat.
 *
 * It bounds a hang and nothing else, and MUST NOT be read as a bound on what a turn may do: each call
 * runs under the claims on the post it names, whatever has happened to that person's token since. It went
 * from 300 s to 840 s on 2026-09-06, when a turn's rounds went to 32.
 */
const GENERATION_DEADLINE_MS = 840_000;

/**
 * The most rounds a turn may take. It stops a runaway and is no budget: {@link GENERATION_DEADLINE_MS}
 * bounds the time.
 *
 * 32, raised from 8 on 2026-09-06: with the read and edit tools a first build spends rounds on reading the
 * platform docs and the source before it writes, and eight ended real turns with one build behind them.
 * 48, raised on 2026-11-16: a first turn that defines the ontology, builds a cast of three and checks what
 * each persona sees used all 32 in 7.3 minutes, with its last build clean.
 * 64, raised the next day: a later run of the same request took 45, too near 48.
 * 256, raised on 2026-12-14 (Larry): a turn told to read what each persona's tab shows built an admin
 * persona, fixed three faults it found by looking, and used all 64 twice, once with edits left unbuilt.
 * Nothing else bounds such a turn: `run_in_tab` and `build` may repeat, and the deadline starts again at
 * each tab's answer. The prompt was 112,623 tokens at round 64, so 256 rounds fit the model's
 * 1,048,576-token window.
 */
const MAX_ROUNDS = 256;

/** How the model is called right after a round with something to fix: with less variety than a first try. */
const FIX_PARAMS: ModelParams = { ...STEP_PARAMS, temperature: 0.2 };

/** How long a turn waits for a Studio tab to answer `run_in_tab`. The Gateway answers for a silent tab
 *  after 30 s, so this ends the wait only where that answer was lost, as it is when the Galaxy restarts. */
const TAB_ANSWER_BOUND_MS = 40_000;

const BUILD_TIMEOUT_MS = 180_000;

/** Per-cycle job options: the host-computed ontology version, when the `.d.ts` changed. */
type BuildJobOpts = { ontology?: { version: string } };


/** The `.dev` Star's served copy: the build a landing copied out of `/workspace/dist/`. It sits
 *  outside `/workspace`, so the model's paths (`assertModelPath`) never reach it and git never
 *  tracks it; the exec's sync still carries it into each build box, as any root-level write. */
const DEV_SERVED_DIR = '/dist-dev';

/**
 * Whether a build LANDS on `.dev` — the moment `.dev` starts serving it, its compiled types become
 * the `.dev` Star's, and Studio hears of it. The model's call on the preview is part of it: a clean
 * build lands by default, one with type findings only on the model's `{ "preview": true }`, and none
 * on `{ "preview": false }`. What no call overrides is a build the source check refused, and a build
 * that cannot be served: a bundle that failed or never ran, one whose `index.html` digest is missing
 * (its arrival cannot be checked), a `dist` that did not arrive, or types that did not compile. Its result IS the report's `preview`
 * step, so the model reads one reason. Pure and exported so every arm is unit-testable.
 */
export function decideLanding(
  report: BuildReport, opts: { arrived: boolean; ontologyVersion?: string; preview?: boolean },
): BuildReport['preview'] {
  if (!stepOk(report.bundle)) {
    const why = report.bundle.ran
      ? 'bundle failed — there is no dist to serve'
      : `bundle did not run (${(report.bundle as { why: string }).why}) — there is no new dist`;
    return { refreshed: false, why };
  }
  // A refusal is never the model's to judge, so no `preview` lands it. A source refusal skips the
  // bundle and stops above; this arm holds a bundle the source check refused afterwards.
  const problems = problemsOf(report);
  if (problems.refusals.length > 0) return { refreshed: false, why: heldForRefusals(problems.refusals) };
  if (!report.bundle.indexSha256) {
    return { refreshed: false, why: 'the bundle reported no digest of its index.html, so its arrival cannot be checked — build again' };
  }
  if (!opts.arrived) {
    return { refreshed: false, why: 'the built dist did not arrive back from the container (sync pull incomplete) — build again' };
  }
  if (opts.ontologyVersion !== undefined && !stepOk(report.ontology)) {
    return { refreshed: false, why: 'the ontology compile did not succeed' };
  }
  if (opts.preview === false) {
    return { refreshed: false, why: 'held back on the model\'s { "preview": false }, so .dev still serves the last previewed build' };
  }
  if (problems.findings.length > 0 && opts.preview !== true) {
    return { refreshed: false, why: HELD_FOR_FINDINGS };
  }
  return {
    refreshed: true,
    why: problems.findings.length > 0 ? 'landed on the model\'s { "preview": true }' : 'clean build, landed',
  };
}

/** The `why` of a build the source check refused, whatever the model's `preview` said: it names
 *  the first refusal by its first line, as `[vdom-in-bundle] dist/assets/index.js:1  …`. It states
 *  no count, since the report's list can end in `boundRefusals`' note of the refusals left out. */
function heldForRefusals(refusals: string[]): string {
  const more = refusals.length > 1 ? ', among others' : '';
  return `refused by the source check (${refusals[0]!.split('\n')[0]}${more}) — a refused build never lands, whatever preview says; fix each refusal and build again`;
}

/**
 * Whether the node that called is `galaxy`'s own `.dev` Star, read from the LAST hop of the call's
 * chain: the framework appends each hop, and a Client's chain is stamped by its Gateway from the
 * verified socket, so no caller writes it. The binding and the whole name must match, so
 * `acme.crm.devops` does not pass for `acme.crm.dev`, and neither does a Client on its page, whose
 * name always carries a `/` (`acme.crm.dev/alice.x`).
 */
export function isDevStarCall(
  callChain: ReadonlyArray<{ bindingName: string; instanceName?: string }> | undefined,
  galaxy: string,
): boolean {
  const last = callChain?.at(-1);
  return last?.bindingName === 'STAR' && last.instanceName === `${galaxy}.dev`;
}

/** The build box's image: its key in the `images` map of `wrangler.jsonc`'s containers block, which
 *  the `durable_object` scheduling policy exposes as `ctx.container.images`. */
const BUILD_BOX_IMAGE = 'build-box';

/** The build box's size, chosen at each `start()` — the `durable_object` scheduling policy has no
 *  `instance_type` in config. 1 vCPU / 6 GiB. Do not drop back to `standard-1` (½ vCPU): measured on
 *  real Cloudflare 2026-07-20 (`experiments/container-cold-start-probe`), a small app with one
 *  charting library built in 21–26 s on `standard-1` against 7.7–8.7 s on `standard-4`, colo held
 *  constant. That is a hedge, not an optimum: colo dominated (one colo took ~28 s at both sizes), and
 *  n was 3–5 per cell, so revisit with a powered experiment before spending more here. */
const BUILD_BOX_INSTANCE = 'standard-2';

/** The launch spec `ContainerBackend.connect()` passes with our options (no `containerPort`, no
 *  `containerEnv`, no `egress`), so the warm and the backend's start agree and the container is
 *  reused: computer relaunches a running container whose env, internet, image or size differ. */
const BUILD_BOX_LAUNCH_SPEC: ContainerLaunchSpec = {
  env: { PORT: '8080', MOUNT_POINT: '/workspace' },
  enableInternet: false,
  name: BUILD_BOX_IMAGE,
  instance: BUILD_BOX_INSTANCE,
};

/** The env the in-container `vite build` runs under. Deps are baked at the image
 *  ROOT (never the FUSE mount — containers.md), so `vite` resolves from
 *  `/node_modules/.bin`; NODE_ENV pinned so rollup never takes a dev path. */
const BUILD_ENV = {
  PATH: '/node_modules/.bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
  NODE_ENV: 'production',
};

/**
 * The cloud-only STUCK signature: a `500` whose body carries a runtime proxy phrase that a
 * stale `running=true` container flag produces. The ephemeral build-box model designs the
 * stuck state away (a container never outlives its build), so nothing acts on this — it is
 * kept purely as EVIDENCE: the build drive logs any match via `@lumenize/debug` and expects
 * zero, and only real occurrences would reopen the `ctx.abort()` recovery question
 * (bar: "a lot of convincing"). Pure. [[cf-container-stuck-flag-cloud]]
 */
export function isStuckFlagResponse(status: number, body: string): boolean {
  if (status !== 500) return false;
  return isStuckFlagText(body);
}

/**
 * The phrase set alone — the ONE place the signature is written. A thrown error carries
 * only a `message` (no `status`/`body`), so the drive needs the phrases without the
 * status guard; spelling them inline there instead made two copies of one answer, and
 * only the exported pair had tests, so the inline copy could drift silently — on the
 * very branch that decides whether the evidence marker fires at all.
 */
export function isStuckFlagText(text: string): boolean {
  return /not running|suddenly disconnected|proxying request to container/i.test(text);
}

/** The LAST `n` chars — build/exec output is bounded from the tail, where the error is. */
function tail(text: string, n: number): string {
  return text.length > n ? text.slice(-n) : text;
}

/** The SHA-256 of `bytes`, as lowercase hex — the form the build job reports `indexSha256` in. */
async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** True when two byte arrays hold the same bytes. */
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// ─── The chat floor + the path rule (the source entries' own guards) ────────

/**
 * Guard: the CHAT FLOOR — DAG `write` at the `messages` node, the check that creating a post runs
 * at the door. Every source entry (`readSource`, `writeSource`, `buildNow`) carries
 * `@mesh(requireChatFloor)`, so a collaborator who can
 * post — and whose post therefore triggers a turn that writes and builds under their own
 * claims — can make the same calls directly. A Galaxy admin passes through the confined
 * scope-admin bypass inside `requirePermission`, so nothing changes for the owner.
 *
 * Distinct from `requireDominionHere`, which the plane's `resetDevData` calls: this guard reads
 * the DAG grant, so it inherits `OrgTree.requirePermission`'s
 * obligations — the host-confined dominion bypass and the `PermissionDeniedError` message
 * a boundary refusal is told apart by (`security.md`).
 */
export function requireChatFloor(instance: Galaxy): void {
  instance.resources.orgTree().requirePermission(MESSAGES_NODE_ID, 'write');
}

/** The `chat` orgTree node as this Galaxy hands it to its plane, which writes it wherever it builds a
 *  tree, and puts it right again before the agent reads the chat. */
const CHAT_NODE = { nodeId: CHAT_NODE_ID, slug: 'chat', label: 'Chat', grants: [{ sub: NEBULA_SUB, permission: 'write' as const }] };

/** The chat's other nodes, each after its parent: the ones this Galaxy creates at its start and never
 *  leaves deleted. */
const OWN_NODES: ReadonlyArray<{ nodeId: string; parentId: string; slug: string; label: string; grants?: NodeGrant[] }> = [
  { nodeId: MESSAGES_NODE_ID, parentId: CHAT_NODE_ID, slug: 'messages', label: 'Messages' },
  { nodeId: ROUNDS_NODE_ID, parentId: CHAT_NODE_ID, slug: 'rounds', label: 'Rounds' },
  { nodeId: AGENTS_FILES_NODE_ID, parentId: MESSAGES_NODE_ID, slug: 'agents-files', label: 'Agent files', grants: [{ sub: ANYONE, permission: 'read' }] },
];

/** The query for the chat's posts as a Studio tab's subscription stores it, which the lookup of
 *  a person's Studio tabs names. */
const CHAT_POSTS_STORED = storedFormOf('current', postsOf(MESSAGES_NODE_ID));

/** Where an app's cast is written: Studio's tabs and `run_in_tab` read it through {@link Galaxy.readCast}. */
const CAST_FILE = 'docs/personas.md';

/** What `run_in_tab` tells the model when whoever wrote the post has no Studio tab to ask. */
export const NO_STUDIO_TAB = 'Whoever wrote the post this call names has no Studio tab open, so there is no tab to run code in. Say so, and ask them to open Studio and ask again.';

/** What `run_in_tab` tells the model when a Studio tab held its connection and did not answer. */
export const TAB_STAYED_SILENT = 'The Studio tab did not answer in 30 s. The code may still run there, so look at what it left before running it again.';

/** How long a turn waits for `.dev`'s answer to a build's install: the hook's own 10 s bound, with
 *  room for a cold Star and the hop. */
const INSTALL_ANSWER_BOUND_S = 60;

/** What a `build` call's install records when `.dev` did not answer in {@link INSTALL_ANSWER_BOUND_S}. */
export const INSTALL_STAYED_SILENT = 'No answer about the new ontology version arrived from .dev in 60 s. It may still install there: a page that calls .dev installs it if it has not.';

/** A `run_in_tab` call that is out: its id, and what each tab it is sent to is asked. */
interface TabCall { call: string; tab: string; code: string }

/** Whether the tab ran none of the code: its host reports it gone, or it shows no preview. */
function ranNothing(answer: unknown): answer is Error {
  return answer instanceof Error && (answer.name === NO_PREVIEW_ERROR
    || (answer.name === 'ClientDisconnectedError' && !(answer as { unanswered?: boolean }).unanswered));
}

/** A Studio tab's answer as a {@link RunAnswer}, or a throw of what the model reads in its place. The tab is
 *  the person's own browser, so its answer is read as data and checked for the two forms the page gives. */
function runAnswerOf(answer: unknown): RunAnswer {
  if (answer instanceof Error) throw answer.name === 'ClientDisconnectedError' ? new Error(TAB_STAYED_SILENT) : answer;
  const a = answer as { ok?: unknown; value?: unknown; error?: unknown } | null | undefined;
  if (a?.ok === true) return { ok: true, value: a.value };
  if (a?.ok === false && typeof a.error === 'string') return { ok: false, error: a.error };
  throw new Error('the Studio tab answered in a form run_in_tab does not read');
}

/** {@link isStuckFlagResponse} over a thrown error carrying `(status, body)` — defensive
 *  against a plain Error (no `status`/`body` → not stuck). Pure. */
export function isStuckFlagError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const e = err as { status?: unknown; body?: unknown };
  if (typeof e.status !== 'number' || typeof e.body !== 'string') return false;
  return isStuckFlagResponse(e.status, e.body);
}

// ─── Galaxy DO ───────────────────────────────────────────────────────

export class Galaxy extends ScopedMeshDO implements ResourcesHost, ProfileNamesNode {
  // Cache over `ctx.storage` (the durable Workspace VFS) — reconstructed in onStart,
  // never the source of truth. `!`-asserted: onStart runs (inside the base
  // blockConcurrencyWhile) before any @mesh method. Read it through `#workspace()`,
  // which seeds the scaffold first; only that seed and the test seam touch it directly.
  #ws!: Workspace;
  // The scaffold seed in flight, so concurrent first uses share one (coordination, not data).
  #seeding?: Promise<void>;
  // Re-derivable cache (loss acceptable) — the tool-args typia validator facet
  // (durable-objects.md "ephemeral caches").
  #toolArgsFacet?: ParserValidator;
  // The composed resources plane, which holds the chat.
  #resources!: Resources;
  // The container transport — the backend object is cheap coordination state (no
  // container starts until a build's exec connects); the API wrapper is constructed
  // LAZILY because its ctor throws where `ctx.container` is absent (vitest-plugin).
  #buildBackend!: ContainerBackend;
  #containerApi?: WorkspaceContainerAPI;
  // The promise-chain build latch — overlapping builds QUEUE on the one container
  // (never `blockConcurrencyWhile`, which would deafen the hub for the probe's
  // seconds — containers.md). In-memory coordination state, not business data.
  #buildChain: Promise<unknown> = Promise.resolve();
  // The same latch one level up, around the whole build-and-land, so each build compares the file
  // with the row only after the build before it has landed.
  #landChain: Promise<unknown> = Promise.resolve();
  /** The turns of Studio's agent. */
  protected turns!: AgentTurns<StudioHost>;
  // The run of a turn at work, and whether it has started the build box. In memory, since a box is
  // destroyed as its run ends, and an eviction ends both.
  #run?: { id: string; warmed: boolean };

  /** Reconstruct the Workspace (fs + host-side git over this DO's own SQLite) and register the
   *  container BACKEND (an inert object until a build's exec connects — no container is started
   *  here). The scaffold is seeded on first use instead, by {@link #workspace}. Async — runs
   *  inside the base `blockConcurrencyWhile`, so requests block until it completes
   *  (durable-objects.md § Initialization).
   *
   *  ⚠️ **No git here.** A deletion constructs every Galaxy it tears down, and a teardown needs
   *  nothing from the tree. The isomorphic-git `@cloudflare/computer` bundles (measured on 0.3.2) serializes
   *  index and ref writes through module-level locks keyed by path and ref name, so every Galaxy
   *  in one isolate shares them (`/workspace/.git/index`, `refs/heads/main`). With the seed here,
   *  deleting an account holding two cold apps seeded both at once under `wrangler dev`, and in
   *  two runs on 2026-10-03 one stopped inside `git.add` while the other finished, until the
   *  runtime reset it at 30 s, so its teardown never ran and its storage was never wiped. */
  override async onStart(): Promise<void> {
    // Construction is observable: `ctx.id.name`, since `onStart` runs before any identity is
    // stamped. A Gateway that refuses a frame proves itself by this never appearing.
    debug('nebula.Galaxy.onStart').debug('started', { name: this.ctx.id.name });
    this.#constructWorkspace();
    // Compose the resources plane, which holds the chat. The plane installs the chat
    // ontology from the source below on first touch, the way a Star installs its app ontology.
    // The hook after each commit is where a person's post starts a turn.
    this.#resources = new Resources(
      this.ctx,
      () => this.lmz,
      this.#chatOntologySource(),
      (mutations) => this.onChatCommitted(mutations),
      { onInviteOutcome: (outcome) => this.#onNodeInviteOutcome(outcome), hostNode: CHAT_NODE },
    );
    // The chat seed is installed before the nodes beneath `chat` are, so they carry the version of the
    // deploy that wrote them. The root and `chat`, written when the plane was built, carry none.
    try { this.#resources.installedOntology(); } catch (error) {
      debug('nebula.Galaxy.onStart').error('chat ontology install failed', { name: this.ctx.id.name, error });
    }
    this.#restoreChatNode();
    await this.#buildTree();
    this.turns = new AgentTurns(this.turnParts());
    this.turns.resume();
  }

  /**
   * Put the `chat` orgTree node right: the node itself where someone deleted it, and the agent's
   * `write` on it where an admin removed or lowered it. The agent can hear no request to restore
   * either without them, so the plane does it, at each start, before a turn reads the chat and as the
   * node is deleted. It is synchronous, so nothing comes between it and the read that follows.
   *
   * A throw is logged and goes no further: one from `onStart` would fail every call to this Galaxy.
   */
  #restoreChatNode(): void {
    try { this.#resources.restoreHostNode(); } catch (error) {
      debug('nebula.Galaxy.onStart').error('tree restore failed', { name: this.ctx.id.name, nodeId: CHAT_NODE_ID, error });
    }
  }

  /**
   * Create the nodes beneath `chat`, and bring back any of them someone deleted, on every start, as
   * this Galaxy's own system principal (`system:acme.crm`, with dominion over the app). Each node
   * is created through the call a page makes, and only where it is absent, so a start after the
   * first writes nothing and an admin's rename or move stands. A delete does not stand: without
   * these nodes every post, source read and landing would throw, the owner's included
   * ({@link #restoreOwnNode}).
   *
   * Each step is caught by itself and logged at `error`, so one that throws leaves the rest to
   * run: a slug an admin has since given another node refuses that node's create at every start
   * until someone moves one of the two. Nothing may escape, since a throw from `onStart` fails
   * every call to this Galaxy. The calls are the ones an app's `onNewOntologyVersion` makes
   * ({@link #ownTree}); in-process they settle with no I/O, so `onStart` waits no longer for them.
   */
  async #buildTree(): Promise<void> {
    const step = async (run: () => Promise<void>): Promise<void> => {
      try { await run(); } catch (error) {
        debug('nebula.Galaxy.onStart').error('tree setup failed', { name: this.ctx.id.name, error });
      }
    };
    await step(() => this.lmz.asSystemPrincipal(async () => {
      const tree = this.#ownTree();
      // A node renamed or moved stands as it is. One someone deleted makes `ensureNode` reject
      // naming it, and an undelete brings it back; a deleted parent names the parent, which the
      // step before brought back already, so that is rethrown.
      for (const { nodeId, parentId, slug, label, grants } of OWN_NODES) {
        await step(async () => {
          try {
            await tree.ensureNode(nodeId, parentId, slug, label, grants);
          } catch (err) {
            if (!isNodeNotFoundError(err) || err.nodeId !== nodeId) throw err;
            await tree.undeleteNode(nodeId);
          }
          if (nodeId === AGENTS_FILES_NODE_ID) this.#resources.ensurePlatformResource(AGENT_SETTINGS_ID, nodeId, '_AgentSettings', {});
        });
      }
    }));
  }

  /**
   * The tree calls an app's `onNewOntologyVersion` is handed, at the chat ontology's version, so
   * the chat's nodes come from the calls an app's come from. Each runs as this Galaxy's system
   * principal, and one that rejects is logged with the call's name.
   */
  #ownTree(): NewOntologyVersionContext['orgTree'] {
    return this.#resources.newOntologyVersionContext(this.ontologySource().version).orgTree;
  }

  /**
   * Bring back one of the chat's own nodes ({@link OWN_NODES}) that someone deleted.
   * A collaborator holds `write` at `messages` and may delete it, as `deleteNode` asks no more,
   * and nothing in a tree is closed to an admin. So the Galaxy writes the node back, at once when
   * it is deleted ({@link onChatCommitted}) and at each start, and each restore is one snapshot
   * recorded as this Galaxy's system principal.
   */
  async #restoreOwnNode(nodeId: string): Promise<void> {
    try {
      await this.lmz.asSystemPrincipal(() => this.#ownTree().undeleteNode(nodeId));
    } catch (error) {
      debug('nebula.Galaxy.onStart').error('tree restore failed', { name: this.ctx.id.name, nodeId, error });
    }
  }

  /**
   * The Workspace, with the framework scaffold seeded the first time anything here reads or writes
   * it (`container/app/`, embedded at generation time), so the tree is a COMPLETE vite project
   * before its first use — the build box mounts this very tree at /workspace, so seeding the VFS
   * is the whole delivery (no push step). Concurrent first uses share one seed, and a failed seed
   * is retried by the next use. Every host-side path lives under WS_ROOT: the mount serves that
   * SUBTREE of the VFS, never its root (build-report.ts § WS_ROOT). The repo roots there too, so
   * `.git` rides the mount like a normal checkout.
   */
  async #workspace(): Promise<Workspace> {
    if (!this.ctx.storage.kv.get(GIT_INITED_KEY)) {
      await (this.#seeding ??= this.#seedScaffold().finally(() => { this.#seeding = undefined; }));
    }
    return this.#ws;
  }

  async #seedScaffold(): Promise<void> {
    if (this.ctx.storage.kv.get(GIT_INITED_KEY)) return;
    await this.#ws.fs.mkdir(WS_ROOT, { recursive: true });
    for (const [rel, content] of Object.entries(SCAFFOLD_FILES)) {
      if (rel.includes('/')) {
        await this.#ws.fs.mkdir(wsPath(rel.slice(0, rel.lastIndexOf('/'))), { recursive: true });
      }
      await this.#ws.fs.writeFile(wsPath(rel), content);
    }
    await this.#ws.git.init({ dir: WS_ROOT, defaultBranch: 'main' });
    await this.#ws.git.add({ dir: WS_ROOT, paths: Object.keys(SCAFFOLD_FILES) });
    await this.#ws.git.commit({ dir: WS_ROOT, message: 'scaffold' });
    this.ctx.storage.kv.put(GIT_INITED_KEY, true);
  }

  /**
   * The Galaxy's chat-ontology source for its plane. It answers at once, so a Galaxy's op is never
   * told `checking`. The loader `bundleId` embeds the chat version, which is generated with the
   * seed row and moves whenever it does (`scripts/gen-validator-seeds.ts`), so a new version
   * never reuses a warm bundle. Its `{u}.{g}/chat/{label}` form has two slashes, so it collides
   * neither with a Star's app bundle (`{u}.{g}/{version}`, or `{u}.{g}.dev/{version}` on `.dev`)
   * nor with the slash-less tool-args id.
   */
  #chatOntologySource(): OntologySource {
    return {
      current: () => this.ontologySource(),
      bundleId: (version) => `${this.lmz.instanceName ?? this.ctx.id.name}/chat/${version}`,
      // The chat ontology changes only with a deploy, so nobody hands the Galaxy a row.
      installer: () => undefined,
    };
  }

  /**
   * The chat ontology's current row — the platform seed. `protected` so a test subclass can answer
   * a newer row, the way a Star's Galaxy would.
   */
  protected ontologySource(): OntologyVersionRow {
    return chatOntologySeedRow();
  }

  /** The installed chat ontology, read from the plane; `protected` lets a test subclass assert
   *  the installed facet directly. */
  protected chatOntology(): { version: string; facet: ParserValidator; relationships: OntologyVersionRow['relationships'] } {
    return this.#resources.installedOntology();
  }

  // ─── The ontology each Star runs ────────────────────────────────────

  /**
   * The row the asking Star should run, chosen by which Star asks (ADR-024). The `.dev` Star gets
   * the last landed build's row ({@link isDevStarCall}). Every other caller gets the last
   * published row, and nothing is published until `publish()` exists, so a tenant Star installs
   * nothing and runs no data operation until then; tenant-Star tests come back with `publish()`.
   * A call with no context, such as a direct in-DO test call, gets the published answer too.
   * Bare `@mesh()`: an upward read every member of a descendant scope has passage for.
   */
  @mesh() // open to a descendant Star's member: the Star's own ontology pull reads it
  getCurrentOntology(): OntologyVersionRow | null {
    let callChain: CallContextLike['callChain'] | undefined;
    try { callChain = this.lmz.callContext.callChain; } catch { callChain = undefined; }
    const dev = isDevStarCall(callChain, this.lmz.instanceName ?? '');
    const row = dev ? this.#devOntologyRow() : null;
    // One marker per ask, stamped with the asking node, so a test can count asks per Star.
    debug('nebula.Galaxy.ontology').debug('current asked', {
      instanceName: this.lmz.instanceName, caller: callChain?.at(-1)?.instanceName, dev, version: row?.version,
    });
    return row;
  }

  /** The `.dev` Star's current row, copied here when its build landed — the one reader for
   *  {@link getCurrentOntology}, the served page's version, and personas' hand-off. */
  #devOntologyRow(): OntologyVersionRow | null {
    return this.ctx.storage.kv.get<OntologyVersionRow>(DEV_ONTOLOGY_ROW_KEY) ?? null;
  }

  // ─── Source of truth: the git Workspace ─────────────────────────────

  /**
   * The engine's core write: persist one edit to the working copy + `git commit`
   * (local, durable — the source-of-truth write). Returns the commit oid. There is
   * NO push step: the container's `/workspace` IS this tree via the FUSE mount
   * (containers.md § There is NO source-push step), and the built `dist/` is served
   * from this same VFS.
   *
   * Guarded at the chat floor ({@link requireChatFloor}), and the path rule runs FIRST
   * ({@link assertModelPath}): only the user-owned tree is writable. Each commit logs the
   * claims it ran under, the ADR-016 record of the edit: a person's own for a direct call, and
   * for a turn's write the poster's with the agent as actor, since each of its calls runs
   * under the claims on the post it names. A direct call also logs its client's address.
   * The commit itself names them too ({@link commitIdentities}), so a repo that leaves this
   * Durable Object still says whose authority each commit used.
   */
  @mesh(requireChatFloor) // refused without `write` at the `messages` node, which no descendant holds by default
  async writeSource(path: string, content: string): Promise<{ oid: string; path: string }> {
    const rel = assertModelPath(path, { write: true });
    return this.#commitSource(rel, content, `edit ${rel}`);
  }

  /** Write `content` at `rel`, a path the write rule already passed, and commit it as `message`,
   *  logging the claims it ran under ({@link writeSource}). */
  async #commitSource(rel: string, content: string | Uint8Array, message: string): Promise<{ oid: string; path: string }> {
    if (rel.includes('/')) {
      await (await this.#workspace()).fs.mkdir(wsPath(rel.slice(0, rel.lastIndexOf('/'))), { recursive: true });
    }
    await (await this.#workspace()).fs.writeFile(wsPath(rel), content);
    await (await this.#workspace()).git.add({ dir: WS_ROOT, paths: [rel] });
    const claims = this.#claimsIfAny();
    const { oid } = await (await this.#workspace()).git.commit({ dir: WS_ROOT, message, ...commitIdentities(claims) });
    const origin = this.#clientOrigin();
    debug('nebula.Galaxy.writeSource').debug('commit', {
      instanceName: this.lmz.instanceName,
      path: rel,
      oid,
      ...(origin ? { clientAddress: origin.clientAddress } : {}),
      ...(claims ? { recordedClaims: toRecordedClaims(claims) } : {}),
    });
    return { oid, path: rel };
  }

  /**
   * A file a post in this chat holds, as the model reads it: its text, or the picture it is shown,
   * as its display copy when it has one. Refuses a file the model cannot read, and an id no post in
   * this chat holds: the bytes are read under this Galaxy's own name, never one a post gives.
   * Chat floor, as the other file tools are. `read_attachment` is this method.
   */
  @mesh(requireChatFloor) // refused without `write` at the `messages` node, which no descendant holds by default
  async readAttachment(id: string): Promise<AttachmentRead> {
    return readAttachment(this.#attachment(id), this.#readFile);
  }

  /**
   * Copy a text, Markdown or SVG file a post in this chat holds into the Workspace at `path`, its
   * bytes unchanged, and commit it. The path rule runs first, as for {@link writeSource}. Refuses a
   * picture, a file the model cannot read, and an id no post in this chat holds. Chat floor.
   * `keep_attachment` is this method.
   */
  @mesh(requireChatFloor) // refused without `write` at the `messages` node, which no descendant holds by default
  async keepAttachment(id: string, path: string): Promise<{ oid: string; path: string }> {
    const rel = assertModelPath(path, { write: true });
    const file = this.#attachment(id);
    const kind = attachmentKind(file);
    if (kind !== 'text') {
      throw new InvalidArgumentError(`keep_attachment copies a text, Markdown or SVG file, and ${file.name} is ${kind === 'picture' ? 'a picture' : 'a file you cannot read'}`);
    }
    return this.#commitSource(rel, await this.#readFile(file.id), `keep ${file.name} as ${rel}`);
  }

  /** The names of the people who post in Studio's chat, as their Profiles last had them. */
  readonly #names = new ProfileNames({
    kv: this.ctx.storage.kv, lmz: () => this.lmz, firstCalls: new FirstCalls('nebula.Galaxy.firstCalls', FIRST_CALLS_MS),
  });

  /** A file's bytes, read only under this Galaxy's own name, never one a post or the model gives. */
  #readFile: ReadFile = (id, first) => readScopeFile(this.env.BLOBS, this.lmz.instanceName!, id, first);

  /** The file `id` among the attachments of this chat's posts. */
  #attachment(id: string): _File {
    const posts = this.lmz.asAgentPrincipal(NEBULA_SUB, () => postsIn(this.#resources, MESSAGES_NODE_ID));
    const found = posts.flatMap(({ value }) => value.attachments ?? []).find((file) => file.id === id);
    if (found) return found;
    throw new InvalidArgumentError(`no post in this chat holds the file ${id}`);
  }

  /**
   * Run one git command for the model's `git` tool, in the workspace or in a reference
   * (`git-tool.ts`). A commit it makes names the person it acts for, with the agent as committer
   * ({@link commitIdentities}). No `@mesh()`: a member at the chat floor could otherwise move the
   * head or push straight from a client, and no turn's round would hold the call.
   */
  async runGit(args: string[]): Promise<GitResult> {
    return runGitCommand(await this.#workspace(), args, commitIdentities(this.#claimsIfAny()));
  }

  /** A file of a reference: a picture, or its whole text. No `@mesh()` here or on the
   *  three below, as on {@link runGit}: only a turn calls them, and its round records each. */
  async readReference(path: string): Promise<string | PictureRead> {
    return readReferenceFile((await this.#workspace()).fs, path);
  }

  /** One folder's entries, in the workspace or a reference ({@link listFolder}). */
  async listFiles(path: string): Promise<FileListing> {
    return listFolder((await this.#workspace()).fs, path);
  }

  /** The lines that hold `pattern`, in the workspace or a reference ({@link searchFiles}). */
  async grepFiles(pattern: string, path: string, options: GrepOptions): Promise<GrepAnswer> {
    return searchFiles((await this.#workspace()).fs, pattern, path, options);
  }

  /** Delete a reference ({@link deleteReference}). */
  async removeReference(name: string): Promise<{ removed: string }> {
    return deleteReference((await this.#workspace()).fs, name);
  }

  /** One resource of this Galaxy's by its id ({@link readResource}). No `@mesh()` here or on the two
   *  below, as on {@link runGit}: a page has the same calls on `client.resources`. */
  async readResource(id: string, offset?: number): Promise<unknown> {
    return readResource(this.#resources, id, offset);
  }

  /** The resources of this Galaxy's a query names ({@link queryResources}). */
  async queryResources(query: QueryResourcesArgs): Promise<unknown> {
    return queryResources(this.#resources, query);
  }

  /** One transaction on this Galaxy's resources ({@link writeResources}). It passes no ontology
   *  version, so it writes the platform's types alone: a `TurnSummary` and a `ServedBuild` are the
   *  chat ontology's, which the chat's own code writes. */
  async writeResources(ops: Record<string, OperationDescriptor>): Promise<WriteAnswer> {
    return writeResources(this.#resources, undefined, ops);
  }

  /** The Workspace's newest commit, or `undefined` in a repo with none. `protected` so a test
   *  probe can read whom a commit names. */
  protected async headCommit(): Promise<{ oid: string; author: { name: string; email: string }; committer: { name: string; email: string } } | undefined> {
    try { return (await (await this.#workspace()).git.log({ dir: WS_ROOT, depth: 1 }))[0]; } catch { return undefined; /* fresh repo */ }
  }

  /**
   * Keep `content` in the Workspace's git store as a blob, and answer its id, the `oid` a round
   * records for a file the model read. A blob the repo already holds, a committed file's, say, is
   * found and written again for nothing. A blob no commit points at stays: nothing here ever
   * collects one. No `@mesh()`: only a turn's own code keeps what its model was sent.
   */
  protected async writeBlob(content: string | Uint8Array): Promise<string> {
    return (await this.#workspace()).git.hashObject({ dir: WS_ROOT, content, write: true });
  }

  /** The content of the blob `oid`, which {@link writeBlob} answered. Throws for an id the store
   *  does not hold. No `@mesh()`, as there. */
  protected async readBlob(oid: string): Promise<string> {
    return new TextDecoder().decode(await this.#blobBytes(oid));
  }

  async #blobBytes(oid: string): Promise<Uint8Array> {
    return (await (await this.#workspace()).git.catFile({ dir: WS_ROOT, oid })).bytes;
  }

  /** Local read — the LLM hot path (read relevant files into context). Chat floor;
   *  the path rule runs first (a read of a dot path is allowed — see
   *  {@link assertModelPath}). */
  @mesh(requireChatFloor) // refused without `write` at the `messages` node, which no descendant holds by default
  async readSource(path: string): Promise<string> {
    const rel = assertModelPath(path, { write: false });
    return (await this.#workspace()).fs.readFile(wsPath(rel), 'utf8');
  }

  /**
   * The cast `docs/personas.md` names, for Studio's tabs and the agent's `run_in_tab`: each
   * persona's slug and name ({@link parseCast}). The file is the one place a cast is written, so
   * this reads it each time and stores nothing. An app whose file names no cast, or has no such
   * file, answers an empty list. Chat floor, as everyone who sees the tabs is there.
   */
  @mesh(requireChatFloor) // refused without `write` at the `messages` node, which no descendant holds by default
  async readCast(): Promise<CastEntry[]> {
    let text: string;
    try {
      text = await (await this.#workspace()).fs.readFile(wsPath(CAST_FILE), 'utf8');
    } catch (e) {
      // Only a missing file is an empty cast. Studio takes an empty answer as the cast, and drops
      // the tabs it holds, so any other failure is thrown for it to log.
      if (isMissing(e)) return [];
      throw e;
    }
    return parseCast(text);
  }

  /**
   * The client that made this call and the verified claims it rides, or `undefined` when
   * there is no client origin — a server-internal call, or a direct in-DO test call with
   * no mesh call context at all (reading `lmz.callContext` outside a call throws, and
   * that is the one case this tolerates).
   */
  #clientOrigin(): { clientAddress: string; claims: AuthClaims } | undefined {
    let cc: CallContextLike | undefined;
    try { cc = this.lmz.callContext; } catch { return undefined; }
    const origin = cc?.callChain[0];
    const claims = cc?.originAuth?.claims as AuthClaims | undefined;
    return origin?.type === 'LumenizeClient' && origin.instanceName && claims
      ? { clientAddress: addressOf(origin), claims }
      : undefined;
  }

  /**
   * The Workspace's ontology version: the tree id of its `src/ontology/` folder (ADR-024), so
   * `git rev-parse HEAD:src/ontology` prints it once the folder is committed. It first writes
   * `src/ontology/_platform.d.ts` from the types this deploy carries whenever the file differs,
   * and commits that one path as Lumenize, naming no person ({@link commitIdentities}). So a build hashes the declarations it compiles with, whatever a box or a chat write
   * left there. A build that finds the file unchanged commits nothing. The SINGLE source of the
   * version a build lands with, so a Star's lazy-pull and the client's pinned version agree by
   * construction. `undefined` when the folder holds no
   * `types.d.ts`; a failed write or commit throws, so no build lands on a version git never recorded.
   */
  async #readOntology(): Promise<{ version: string } | undefined> {
    const ws = await this.#workspace();
    const files = await readOntologyFolder(
      { list: (path) => ws.fs.readdir(path), readFile: (path) => ws.fs.readFile(path, 'utf8') },
      wsPath(ONTOLOGY_PATH),
    );
    if (files[ONTOLOGY_TYPES_FILE] === undefined) return undefined;
    if (files[PLATFORM_TYPES_FILE] !== PLATFORM_TYPES_DTS) {
      await ws.fs.writeFile(wsPath(PLATFORM_TYPES_PATH), PLATFORM_TYPES_DTS);
      await ws.git.add({ dir: WS_ROOT, paths: [PLATFORM_TYPES_PATH] });
      await ws.git.commit({ dir: WS_ROOT, message: `update ${PLATFORM_TYPES_PATH}`, ...commitIdentities(undefined) });
      files[PLATFORM_TYPES_FILE] = PLATFORM_TYPES_DTS;
    }
    return { version: await ontologyVersionOf(files) };
  }

  // ─── HTTP surface: the built app's serve + the build-box dial-back ──

  /** The paths {@link onRequest} dispatches on, and the only ones: `npm run audit:do-http` holds it to these. */
  static override readonly HTTP_PREFIXES: readonly string[] = [GATEWAY_PREFIX, PUBLIC_PREFIX, '/api'];

  /**
   * The Galaxy's HTTP surface: two tracks, each on a prefix its own caller alone produces.
   *
   *  - **Pages, under `/_public/`.** The Worker's page step forwards a Star's or persona's host here
   *    through the page track (`page-forward.ts`), naming the Star in its own header, so a page on
   *    `dev.crm.acme.lumenize.dev` reaches the built app and nothing else.
   *  - **The build box, at `/api`.** The in-container `computerd` daemon dials back over the
   *    workspace proxy on the path `@cloudflare/computer` fixes, whose upgrade it refuses without
   *    the client secret it minted. No page forward produces it.
   *
   * Everything else goes to `ScopedMeshDO`'s, which accepts a Client's upgrade under `/gateway/` and
   * answers 404 to the rest — the data plane rides the mesh, never HTTP.
   */
  override async onRequest(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api') {
      return this.#buildBackend.handleFetch(request);
    }
    if (url.pathname === PUBLIC_PREFIX || url.pathname.startsWith(`${PUBLIC_PREFIX}/`)) {
      return this.#serveBuiltApp(request, url);
    }
    return super.onRequest(request);
  }

  /**
   * The app's picture, for the page of a visitor nobody has named: a page loads without a session. It is
   * read as the agent, which holds nothing at `about` but the read `anyone` has there, so an app whose
   * admin takes that away shows no picture.
   */
  #publicPicture(): string | undefined {
    return this.lmz.asAgentPrincipal(NEBULA_SUB, () => {
      if (!this.#resources.requests.orgTree().checkPermission(ABOUT_NODE_ID, 'read')) return undefined;
      return picturePath((this.#resources.doRead(ABOUT_ID)?.value as { picture?: unknown } | undefined)?.picture);
    });
  }

  /**
   * Serve the built app from this DO's own VFS to a page on one of this Galaxy's Star hosts. The
   * page track names the Star in {@link PUBLIC_SCOPE_HEADER}, and it must be one of this Galaxy's:
   * `.dev` serves {@link DEV_SERVED_DIR}, the copy the last landing made, so a build the model held
   * back is served nowhere; any other star is the published `dist-prod/` tier (deferred — 404 until
   * it exists). `serve.ts` owns the match-first/SPA/caching/containment contract; the page meta is
   * injected here because only this side knows the routed identity (never request-supplied — the
   * wrong-Star footgun guard).
   */
  async #serveBuiltApp(request: Request, url: URL): Promise<Response> {
    const star = request.headers.get(PUBLIC_SCOPE_HEADER) ?? '';
    const segs = star.split('.');
    const galaxy = this.lmz.instanceName;
    if (segs.length !== 3 || segs.some((s) => s.length === 0) || `${segs[0]}.${segs[1]}` !== galaxy) {
      return new Response('Not Found', { status: 404 });
    }
    const shows = {
      platformOrigin: hostOrigin({ kind: 'platform' }, deploymentOrigin(this.env), url.origin),
      icon: this.#publicPicture(),
    };
    if (segs[2] !== 'dev') {
      // The published tier (dist-prod/, one copy for every tenant star) is the
      // fast-follow's; answering 404 rather than serving the dev tree is the pin
      // that keeps "same homogeneous path" from meaning one-dist-for-all. Home links
      // here, so the answer is a page with a way back.
      return noAppResponse(request, 'unpublished', shows);
    }
    // The page's own path, served at the root of its host.
    const pagePath = url.pathname.slice(PUBLIC_PREFIX.length) || '/';
    const page = new Request(new URL(`${pagePath}${url.search}`, url), request);
    // The bytes of the `index.html` this serve read, kept for its build version.
    let indexBytes = null as Uint8Array<ArrayBuffer> | null;
    const res = await serveApp(
      page,
      { directory: DEV_SERVED_DIR, not_found_handling: 'single-page-application', base: '/', ...shows },
      async (path) => {
        const bytes = await this.#readBytes(path); // an absolute VFS path, outside `/workspace`
        if (path === `${DEV_SERVED_DIR}/index.html`) indexBytes = bytes;
        return bytes; // a miss is null — the SPA fallback owns it
      },
    );
    if (res === null) return new Response('Not Found', { status: 404 });
    // The page meta, injected only into a served app's HTML; an asset passes through untouched,
    // and so does the page that says nothing is built yet, which runs no client.
    if (res.status === 200 && (res.headers.get('Content-Type') ?? '').includes('text/html')) {
      const deployment = deploymentOrigin(this.env);
      const scopeMeta = JSON.stringify({
        // Whether this page is the dev Star, which Studio frames as the as-you dev tab.
        dev: true,
        // The origin a framed page posts its auth state to: this galaxy's Studio, the only page
        // allowed to frame it (`frame-ancestors`, set by the Worker's page step).
        parentOrigin: hostOrigin({ kind: 'scope', scope: galaxy }, deployment, url.origin),
        // The row getCurrentOntology answers the `.dev` Star with — one definition of
        // "current", so the version a client pins here is the one its Star will install.
        //
        // ⚠️ ABSENT rather than empty when no build has landed, and `JSON.stringify` drops it.
        // Every landed build carries a row, an app whose types declare nothing included, since
        // its version still covers the platform's declarations; only the page served before the
        // first build holds none. A `?? ''` made that case indistinguishable from a real version
        // to every reader, and the scaffold's `createNebulaClient` threw on it.
        ontologyVersion: this.#devOntologyRow()?.version,
        // The build version (ADR-024): the digest of the `index.html` this page was served, the
        // same digest the build job reported as `bundle.indexSha256`. Computed from the file
        // rather than stored, so it names exactly what the page received.
        buildVersion: indexBytes ? await sha256Hex(indexBytes) : undefined,
        // Where this deployment's personas receive mail, so the page can spell a persona's
        // address from its own host (`client.personaAddress`). Absent where it names none.
        personaMailDomain: personaMailDomain(this.env),
      }).replace(/'/g, '&#39;'); // the meta rides a single-quoted attribute
      return new HTMLRewriter()
        .on('head', {
          element(el) {
            el.prepend(`<meta name="${LUMENIZE_ORIGIN_META}" content="${deployment}">`, { html: true });
            el.prepend(`<meta name="nebula-scope" content='${scopeMeta}'>`, { html: true });
          },
        })
        .transform(res);
    }
    return res;
  }

  // ─── The build box (ephemeral — fresh container per build) ──────────

  /**
   * One serialized build cycle — a turn's `build` tool. The promise-chain latch
   * queues overlapping builds on the one `ctx.container` (each caller gets its own
   * report; a predecessor's failure never poisons the chain).
   *
   * This is the overridable SEAM (a test double fakes the container here), so it owns
   * the build and nothing else — {@link #buildAndLand} owns the landing, one level up,
   * where a faked success lands exactly like a real one. The seam's report
   * carries a placeholder `preview` the layer above overwrites.
   */
  protected build(opts: BuildJobOpts = {}): Promise<BuildReport> {
    const run = this.#buildChain.then(() => this.#buildOnce(opts));
    this.#buildChain = run.catch(() => { /* the next cycle starts clean */ });
    return run;
  }

  /**
   * A build plus its landing, queued — **the only way callers should build.** A turn's
   * `build` tool (through the `buildForTurn` entry) and a direct `buildNow()` both go through here. A
   * build that lands records `.dev`'s newest `ServedBuild`, and every Studio subscribed to the
   * `ServedBuild` query hears every landing, whoever asked for the build.
   *
   * When the `src/ontology/` folder's version differs from the `.dev` Star's current row, it rides
   * the job, and the row the job compiles becomes current when the build lands
   * ({@link decideLanding}). So the `.dev` Star runs the last build the model previewed, and
   * nothing a build compiles reaches any other Star.
   *
   * Queued whole: a build compared before the one ahead of it landed would read the old row, so a
   * file reverted between two builds would leave the newer row current over the older source.
   *
   * ⚠️ Deliberately ABOVE {@link build}, which is the test seam, so a faked build lands exactly
   * as a real one does.
   */
  #queueBuild(opts: { preview?: boolean } = {}): Promise<Landed> {
    const run = this.#landChain.then(() => this.#buildAndLand(opts));
    this.#landChain = run.catch(() => { /* the next build starts clean */ });
    return run;
  }

  async #buildAndLand(opts: { preview?: boolean }): Promise<Landed> {
    const jobOpts: BuildJobOpts = { ontology: await this.#pendingOntology() };
    // Marker: the cycle's start — "the warm precedes the build" is asserted on the order
    // of this marker and the warm's, within one Galaxy (`instanceName` is the discriminator
    // `testing.md` asks every marker to carry).
    debug('nebula.Galaxy.build').debug('cycle start', { instanceName: this.lmz.instanceName, ontology: Boolean(jobOpts.ontology) });
    const report = await this.build(jobOpts);
    // A clean report does not prove the dist ARRIVED: the vendor's post-exec pull
    // swallows its own failure (outcome resolves `status: "pending"`, applied 0, no
    // throw), and local materialize-mode change detection can miss vite's last writes
    // on the bracket — either way the landing would copy a stale or empty dist. The
    // DELIVERY fix is upstream: the job never empties `dist` (job.ts says why the pull
    // lost the empty-then-rewrite), and {@link #buildOnce} verifies arrival by digest
    // before its teardown. This check is the backstop that keeps the residual loss loud,
    // and the landing reads it. It runs whether or not a container ran, so the test seams
    // write the dist they report.
    const arrived = stepOk(report.bundle)
      && await this.#distArrived(report.bundle.indexSha256);
    const ontologyVersion = jobOpts.ontology?.version;
    let preview = decideLanding(report, { arrived, ontologyVersion, preview: opts.preview });
    let row: OntologyVersionRow | undefined;
    if (preview.refreshed) ({ preview, row } = await this.#land(report, preview, ontologyVersion));
    debug('nebula.Galaxy.landing').info('decided', {
      instanceName: this.lmz.instanceName, lands: preview.refreshed, why: preview.why, version: ontologyVersion,
    });
    return { report: { ...report, preview }, ...(row ? { row } : {}) };
  }

  /**
   * The Workspace's pending ontology change, if any: its version ({@link #readOntology}) when it
   * differs from the `.dev` Star's current row. A build that changed no file of the folder, the
   * platform's declarations included, compiles nothing.
   */
  async #pendingOntology(): Promise<{ version: string } | undefined> {
    const read = await this.#readOntology();
    return read === undefined || read.version === this.#devOntologyRow()?.version ? undefined : read;
  }

  /**
   * Land a build {@link decideLanding} let through, in an order that leaves `.dev` serving one
   * whole build at every moment: check the compiled row, copy the build's files from
   * `/workspace/dist/` to {@link DEV_SERVED_DIR} with `index.html` last, make the row the `.dev`
   * Star's at once after it, record the build as `.dev`'s newest `ServedBuild`, then remove what
   * the build no longer has. A page served mid-copy gets
   * the old `index.html`, whose hashed assets are still there, or the new one, and the row follows
   * `index.html` immediately, so no page is served old code pinned at the new ontology version.
   *
   * The row is stored only when its own files hash to the version the host asked for: a stale row
   * file from an earlier build, or one whose types a chat write or the box changed between the
   * host's hash and the job's compile, would otherwise land a validator under the wrong version,
   * and the Star's Worker Loader cache keys on the version. The hash is the whole check, since a
   * version IS the tree id of the files it was compiled from, so the label the file carries is
   * never read; the stored row is built from its named fields, never spread from the file. A
   * refused step lands nothing and returns why. It returns the row it stored, and sends nothing:
   * each caller of {@link #queueBuild} sends `.dev` the row itself ({@link #sendInstall}).
   */
  async #land(
    report: BuildReport, landed: BuildReport['preview'], ontologyVersion: string | undefined,
  ): Promise<{ preview: BuildReport['preview']; row?: OntologyVersionRow }> {
    const log = debug('nebula.Galaxy.landing');
    const instanceName = this.lmz.instanceName;
    let row: OntologyVersionRow | undefined;
    if (ontologyVersion !== undefined) {
      try {
        const file = JSON.parse(await (await this.#workspace()).fs.readFile(wsPath(ROW_PATH), 'utf8')) as OntologyVersionRow;
        const oid = await ontologyVersionOf(file.files);
        if (oid !== ontologyVersion) {
          log.warn('refused: the compiled row does not match the version asked for', {
            instanceName, expected: ontologyVersion, typesHash: oid,
          });
          return { preview: { refreshed: false, why: 'the compiled types do not match the version the build was asked for — build again' } };
        }
        row = {
          version: ontologyVersion, files: file.files, validatorBundle: file.validatorBundle,
          relationships: file.relationships, fields: file.fields, indexes: file.indexes,
          ...(file.indexBundle === undefined ? {} : { indexBundle: file.indexBundle }),
        };
      } catch (e) {
        log.error('refused: the compiled row could not be read', { instanceName, expected: ontologyVersion, error: e });
        return { preview: { refreshed: false, why: 'the compiled ontology row could not be read — build again' } };
      }
    }
    // The file list comes from a box that runs the Workspace's own code in its build, a root
    // `postcss.config.*` or a Tailwind `@plugin` or `@config` module, so a path that leaves `dist/`
    // is refused before anything is copied.
    const files = report.bundle.files ?? ['index.html'];
    if (files.some((f) => f.startsWith('/') || f.split('/').includes('..'))) {
      log.warn('refused: the build reported a file outside dist/', { instanceName });
      return { preview: { refreshed: false, why: 'the build reported a file outside dist/ — build again' } };
    }
    let index: Uint8Array<ArrayBuffer>;
    try {
      for (const f of files) if (f !== 'index.html') await this.#copyToServed(f);
      index = await this.#copyToServed('index.html');
    } catch (e) {
      log.error('refused: the build could not be copied', { instanceName, error: e });
      return { preview: { refreshed: false, why: 'the build could not be copied to where .dev serves it — build again' } };
    }
    if (row) this.ctx.storage.kv.put(DEV_ONTOLOGY_ROW_KEY, row);
    // Named from the bytes `.dev` now serves, the digest the page's meta carries, so the record
    // and the page agree even if `dist/index.html` changed after the build reported its digest.
    await this.#recordServedBuild(await sha256Hex(index));
    // A report with no file list says nothing of what to keep, so nothing is removed.
    if (report.bundle.files) await this.#pruneServed(files);
    log.info('landed', { instanceName, version: ontologyVersion, files: files.length });
    return { preview: landed, ...(row ? { row } : {}) };
  }

  /**
   * Record a landed build as `.dev`'s newest `ServedBuild`, which every Studio on the app hears
   * through its query on the chat. A fresh id each time, so a row a participant forged or deleted
   * never keeps the next landing from being the newest. The agent writes it, as itself and on its
   * own `write` at `chat`, whoever asked for the build: `.dev` has already moved, so no
   * change to a person's grant may refuse the record. An admin can revoke the agent's own grant, and
   * the next turn or start of this Galaxy puts it back (`restoreHostNode`), so a write between the two
   * is refused. Who asked is {@link buildNow}'s log line. A failure is logged and the landing stands:
   * `.dev` serves the build either way.
   */
  async #recordServedBuild(buildVersion: string): Promise<void> {
    try {
      await this.lmz.asAgentPrincipal(NEBULA_SUB, () =>
        this.#resources.ensureResources({ [crypto.randomUUID()]: { typeName: 'ServedBuild', nodeId: MESSAGES_NODE_ID, value: { star: 'dev', buildVersion } } }));
    } catch (e) {
      debug('nebula.Galaxy.landing').error('served build not recorded', { instanceName: this.lmz.instanceName, buildVersion, error: e });
    }
  }

  /** Copy one built file, workspace-relative under `dist/`, to {@link DEV_SERVED_DIR} when it is
   *  absent there or its bytes differ, and return the bytes now served. Compared by content, never
   *  by name: vite copies `public/` files unchanged, and a name that merely looks hashed can carry
   *  new bytes. */
  async #copyToServed(rel: string): Promise<Uint8Array<ArrayBuffer>> {
    const fs = (await this.#workspace()).fs;
    const bytes = await this.#readBytes(wsPath(`dist/${rel}`));
    if (bytes === null) throw new Error(`built file missing: dist/${rel}`);
    const target = `${DEV_SERVED_DIR}/${rel}`;
    const served = await this.#readBytes(target);
    if (served && sameBytes(served, bytes)) return bytes;
    if (rel.includes('/')) await fs.mkdir(target.slice(0, target.lastIndexOf('/')), { recursive: true });
    else await fs.mkdir(DEV_SERVED_DIR, { recursive: true });
    await fs.writeFile(target, bytes);
    return bytes;
  }

  /** Remove from {@link DEV_SERVED_DIR} every file the landed build does not have. */
  async #pruneServed(files: string[]): Promise<void> {
    const keep = new Set(files);
    const fs = (await this.#workspace()).fs;
    const walk = async (rel: string): Promise<void> => {
      let entries: Array<{ name: string; isDirectory: boolean }>;
      try { entries = await fs.readdir(rel ? `${DEV_SERVED_DIR}/${rel}` : DEV_SERVED_DIR); } catch { return; }
      for (const e of entries) {
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory) { await walk(r); continue; }
        if (!keep.has(r)) {
          try { await fs.rm(`${DEV_SERVED_DIR}/${r}`, { force: true }); } catch { /* best effort */ }
        }
      }
    };
    await walk('');
  }

  /** A file's bytes from this Galaxy's VFS, by absolute path, or `null` when it cannot be read. */
  async #readBytes(path: string): Promise<Uint8Array<ArrayBuffer> | null> {
    try {
      const stream = await (await this.#workspace()).fs.readFile(path);
      return new Uint8Array(await new Response(stream).arrayBuffer());
    } catch {
      return null;
    }
  }

  /**
   * One ephemeral container cycle running the BUILD JOB (`node /build/job.cjs` — the
   * image-bundled `container/compiler/job.ts`): ontology compile, SFC type check and
   * `vite build`, every step reported, and the bundle skipped when the compile it ran
   * failed, so a page never lands over types that did not compile. Then destroy — a fresh
   * container per build, so the stuck state is designed away rather than recovered
   * from. The backend owns start + readiness (health-probed, never `.running`-gated)
   * + the `monitor()` attach on every start (`WorkspaceContainerAPI.start` installs
   * it — the homework `containers.md` demands, done by the vendor). Liveness is
   * bounded twice: the backend's health probe at connect, and `timeoutMs` on the exec
   * itself.
   *
   * The job prints its steps on one `REPORT_MARKER` stdout line and exits 0 even when
   * steps failed (step outcomes ride the report) — so the exec's own failure IS the
   * `container` step: exit 1–127 means the job itself crashed; a kill (>= 128,
   * `cancelled`, or no exit event) is the box or the {@link BUILD_TIMEOUT_MS} budget,
   * and the tail SAYS so, because a model that reads "timed out" must not rebuild
   * unchanged until the turn deadline kills it.
   *
   * Teardown ordering: `handle.result()` resolves the post-exec sync bracket (dist is
   * normally in this DO's VFS at that moment), then — because a failed pull resolves
   * SILENTLY as pending, and the data is only recoverable while this container lives —
   * arrival is verified by digest against the job's report before the container is
   * destroyed. Destroying earlier fails the request with a capnweb 1006; the destroy
   * itself tolerates that same 1006 shape on the way out (the session it tears is the
   * one being discarded).
   */
  async #buildOnce(opts: BuildJobOpts): Promise<BuildReport> {
    if (!this.ctx.container) {
      return buildNeverRan('no build container attached (local test config)');
    }
    try {
      // `cwd` is the mount root: the workspace IS the app project. `version` is
      // HOST-computed and passed IN via env; the landing checks the row against it.
      const handle = await (await this.#workspace()).runtime.exec('node /build/job.cjs', {
        cwd: '/workspace',
        encoding: 'utf8',
        env: {
          ...BUILD_ENV,
          ...(opts.ontology ? { ONTOLOGY_VERSION: opts.ontology.version } : {}),
        },
        timeoutMs: BUILD_TIMEOUT_MS,
      });
      const result = await handle.result();
      if (result.status === 'completed' && result.exitCode === 0) {
        const line = result.stdout.split('\n').find((l: string) => l.startsWith(REPORT_MARKER));
        if (!line) {
          this.#destroyBuildContainer();
          return buildNeverRan(`job printed no report: ${tail(`${result.stderr}\n${result.stdout}`, 1000)}`);
        }
        // An image older than the source check sends no `sourceCheck`, which every reader takes
        // as a check that did not run (`problemsOf`).
        const steps = JSON.parse(line.slice(REPORT_MARKER.length)) as JobReport;
        // Arrival is verified by DIGEST, not presence: the job reports the sha256 of the
        // `index.html` it wrote and the VFS must hold those bytes — a stale dist from an
        // earlier build passed a presence check on 2026-09-06 while the pull applied 0.
        // There is deliberately NO re-pull. Every exec's sync bracket PUSHES the VFS to
        // the container before it runs, so a no-op exec on a miss overwrote the container's
        // dist with the dist-less VFS and then found nothing (measured that day: `ls` on
        // the miss showed an empty directory). The miss is designed away in the job
        // (`--emptyOutDir=false` — job.ts says why); what remains is this record and the
        // landing in {@link #buildAndLand} refusing a dist that did not arrive, loudly.
        if (stepOk(steps.bundle)) {
          if (await this.#distArrived(steps.bundle.indexSha256)) {
            await this.#pruneDist(steps.bundle.files);
          } else {
            debug('nebula.Galaxy.build').warn('dist did not arrive in the VFS after the bracket', {
              instanceName: this.lmz.instanceName, expected: steps.bundle.indexSha256,
              pulled: result.pulled, skipped: result.skipped, sync: result.sync,
            });
          }
        }
        this.#destroyBuildContainer();
        const problems = problemsOf(steps);
        debug('nebula.Galaxy.build').info('job report', {
          instanceName: this.lmz.instanceName,
          ontology: steps.ontology.ran, findings: problems.findings.length, refusals: problems.refusals.length,
          bundleOk: stepOk(steps.bundle),
          pushed: result.pushed, pulled: result.pulled, skipped: result.skipped, sync: result.sync,
          // "pending" = the pull attempt THREW and is over (misleading name; retried
          // only under the opt-in retryScheduler). "complete" + pulled 0 is ambiguous:
          // nothing-to-sync AND detection-missed-everything both look like it — which
          // is why arrival is verified by reading the file, not by this field.
          syncStatus: (result as { sync?: { status?: string; error?: string } }).sync?.status,
          syncError: (result as { sync?: { status?: string; error?: string } }).sync?.error,
        });
        // `#buildAndLand` puts the landing's outcome in place of this `preview`.
        return { container: { ran: true, ok: true }, ...steps, preview: { refreshed: false, why: 'not decided at the build layer' } };
      }
      this.#destroyBuildContainer();
      // The job exits 0 by design, so any other exit is the CONTAINER step's failure.
      // A kill (>= 128 / cancelled / no exit event) is most likely the build-timeout
      // budget — say so, or the model blind-retries the same code until the turn dies.
      const killed = result.exitCode >= 128 || result.exitCode === -1 || result.status === 'cancelled';
      const why = killed
        ? `build job killed (${result.status}, exit ${result.exitCode}) — likely the ${BUILD_TIMEOUT_MS} ms build timeout; retrying the same code will time out again`
        : `build job crashed (exit ${result.exitCode})`;
      return buildNeverRan(`${why}: ${tail(`${result.stderr}\n${result.stdout}`, 1000)}`);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      // The cloud-only stuck signature — EVIDENCE only (expect zero); never a recovery
      // trigger (the ephemeral model designs the state away).
      if (isStuckFlagError(e) || isStuckFlagText(message)) {
        debug('nebula.Galaxy.build').error('stuck-flag signature observed', { error: e });
      }
      this.#destroyBuildContainer();
      return buildNeverRan(message);
    }
  }

  /** Did the built `dist` arrive in this DO's VFS? The delivery check behind the
   *  pre-teardown arrival check in {@link #buildOnce} and the landing in
   *  {@link #buildAndLand}. With `expectedSha256` (the job's digest of the
   *  `index.html` it wrote) the check is for THAT dist: a stale one from an earlier
   *  build reads as not arrived, which a presence check let through on 2026-09-06
   *  (a pull that applied nothing, and the previous build's dist answering for it). */
  async #distArrived(expectedSha256?: string): Promise<boolean> {
    try {
      // Read as text, the way every other host-side read of this VFS is: vite's index.html
      // is UTF-8, so re-encoding is byte-exact and the digest matches the job's.
      const text = await (await this.#workspace()).fs.readFile(wsPath('dist/index.html'), 'utf8');
      if (!expectedSha256) return true;
      return await sha256Hex(new TextEncoder().encode(text)) === expectedSha256;
    } catch {
      return false;
    }
  }

  /** Make the VFS's `dist/` exactly what the job built. The job no longer lets vite empty
   *  the directory (job.ts says why), so a rebuild leaves the previous build's stale hashed
   *  assets behind; they are deleted HERE, host-side, after arrival is verified — where a
   *  deletion cannot be lost. No `files` in the report → nothing is pruned. */
  async #pruneDist(files: string[] | undefined): Promise<void> {
    if (!files || files.length === 0) return;
    const keep = new Set(files);
    const walk = async (rel: string): Promise<void> => {
      let entries: Array<{ name: string; isDirectory: boolean }>;
      try { entries = await (await this.#workspace()).fs.readdir(wsPath(rel ? `dist/${rel}` : 'dist')); } catch { return; }
      for (const e of entries) {
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory) { await walk(r); continue; }
        if (!keep.has(r)) {
          try { await (await this.#workspace()).fs.rm(wsPath(`dist/${r}`), { force: true }); } catch { /* best effort */ }
        }
      }
    };
    await walk('');
  }

  /**
   * Construct the container backend + the Workspace over this DO's storage. Called at
   * `onStart` AND after every build teardown: the backend caches its capnweb session
   * handle, and the vendor's transport-failure detector does not match capnweb's
   * `"Peer closed WebSocket: 1006"` phrasing — so after a destroy the DEAD session
   * would stay cached and poison every later exec (verified 2026-08-28, build-box
   * limb 2; package feedback: their `TRANSPORT_PATTERNS` should cover it).
   * Reconstruction drops the cache; the storage-backed fs/git surfaces are stateless
   * over the same SQLite, so nothing else observes the swap.
   */
  #constructWorkspace(): void {
    this.#buildBackend = new ContainerBackend({
      // Lazy thunks all the way down: `WorkspaceContainerAPI`'s ctor throws where
      // `ctx.container` is absent (vitest-plugin), so nothing constructs it until the
      // backend actually connects for a build.
      container: () => ({
        getWorkspaceContainer: () => (this.#containerApi ??= new WorkspaceContainerAPI(this.ctx)),
      }),
      workspace: { binding: 'GALAXY', id: this.ctx.id.toString() },
      name: BUILD_BOX_IMAGE,
      instance: BUILD_BOX_INSTANCE,
    });
    this.#ws = new Workspace({
      storage: this.ctx.storage,
      git: createGitClient(),
      defaultGitIdentity: GIT_AUTHOR,
      backends: [this.#buildBackend],
      // Exec output stays whole and is stored nowhere. The default (0.5+) keeps each
      // stream's last 64 KiB, which would cut the REPORT_MARKER off a long report line,
      // and writes the full output into this DO's SQLite on every build.
      output: false,
    });
  }

  /**
   * Before a teardown wipes this Galaxy, destroy its build container, awaited and whatever its
   * state: a container still running could otherwise name the fresh object. Unlike
   * {@link #destroyBuildContainer}, which is deliberately not awaited, and gating on nothing,
   * since `running` can be stale (`containers.md`). Every failure is tolerated and no build marker
   * is logged. Last, remove the files stored under this Galaxy's scope (`files.ts`).
   */
  protected override async beforeScopeTeardown(): Promise<void> {
    // The certificate's steps lead (certificate.ts `teardownSteps`): `disarm` runs before any
    // `await`, so a wake or an alarm arriving mid-teardown orders nothing. `wipe` is the base
    // teardown's own, after this returns.
    const steps = teardownSteps(this.ordersCertificates(), this.#certificateOrder !== undefined);
    for (const step of steps) {
      if (step === 'disarm') this.#disarmCertificate();
      else if (step === 'awaitOrder') await this.#awaitCertificateOrder();
      else if (step === 'deletePacksNamingHost') await this.#deletePacksNamingHost();
    }
    try { await this.ctx.container?.destroy(); } catch { /* nothing running, or the 1006 */ }
    await removeScopeFiles(this.env.BLOBS, this.lmz.instanceName!);
  }

  // ─── The certificate pack (certificate.ts) ──────────────────────────────────
  // Coordination, not data (`containers.md`'s latch): the order in flight, and whether a teardown
  // has begun. Both die with the DO instance, which the teardown aborts anyway.
  #certificateOrder?: Promise<void>;
  #tearingDown = false;
  /** How long a teardown waits for an order in flight before listing packs. `protected` so a test
   *  can shorten it. */
  protected certificateOrderWaitMs = CERTIFICATE_ORDER_WAIT_MS;

  /** Whether this deployment orders certificates: only an `https` origin does. A seam for tests. */
  protected ordersCertificates(): boolean {
    return new URL(deploymentOrigin(this.env)).protocol === 'https:';
  }

  /** Cloudflare's certificate-packs API for this deployment's zone, or `undefined` where no token
   *  or zone is configured, which the deploy preflight refuses for an `https` origin. A seam for
   *  tests. */
  protected certificateApi(): CertificateApi | undefined {
    // The token is a deployed Worker's secret, empty on a local stack; the zone id is a var.
    const { CERTIFICATE_API_TOKEN, CERTIFICATE_ZONE_ID, CERTIFICATE_AUTHORITY } = this.env;
    if (!CERTIFICATE_API_TOKEN || !CERTIFICATE_ZONE_ID) return undefined;
    return cloudflareCertificateApi(CERTIFICATE_ZONE_ID, CERTIFICATE_API_TOKEN, CERTIFICATE_AUTHORITY as CertificateAuthority);
  }

  /** This galaxy's own host, which its pack names beside its wildcard: `crm.acme.lumenize.dev`. */
  #galaxyHost(): string {
    return new URL(hostOrigin({ kind: 'scope', scope: this.lmz.instanceName ?? '' }, deploymentOrigin(this.env))).hostname;
  }

  #certificateState(): CertificateState {
    return (this.ctx.storage.kv.get(CERTIFICATE_KEY) as CertificateState | undefined) ?? { wanted: false };
  }

  /**
   * Wake this galaxy's certificate order — the auth layer's `orderCertificate` hook, after a create, or
   * once an account is founded. `@rawRpc()`, never `@mesh()`: no client may make a Galaxy spend a pack, so a
   * Galaxy nobody created never orders one (ADR-023). It records that a pack is wanted and arms the
   * alarm, which is the one caller of Cloudflare's API, so two wakes order once.
   *
   * Logs its marker first, with `this.lmz.instanceName` read with no fallback, so an entry that
   * stamped nothing shows as a missing name. An `http` origin orders nothing.
   */
  @rawRpc()
  async orderCertificate(operationId: string): Promise<void> {
    debug('nebula.Galaxy.orderCertificate').info('wake', { instanceName: this.lmz.instanceName, operationId });
    if (!this.ordersCertificates()) return;
    const { state, arm } = onWake(this.#certificateState(), this.#tearingDown);
    this.ctx.storage.kv.put(CERTIFICATE_KEY, state);
    if (arm) this.svc.alarms.schedule(0, this.ctn<Galaxy>().certificateAlarm(), { id: CERTIFICATE_ALARM_ID });
  }

  /**
   * Keep the name its founder typed for this app on the signup form — the auth layer's `holdName`
   * hook. `@rawRpc()`, never `@mesh()`: any collaborator could otherwise leave a name for another to
   * save as theirs.
   */
  @rawRpc()
  holdName(held: HeldName): void {
    this.#resources.holdName(held);
  }

  /**
   * Put this Galaxy back as it was founded: its chat, turns, source, builds and grants go, and its
   * certificate state stays, so the next start builds the tree a new Galaxy has under the pack it
   * already holds. Only a deployment whose `GALAXY_RESET` is `"on"` runs it, which is the test target
   * alone, where a `/live` run reuses its apps rather than ordering a pack for each scenario.
   *
   * `@mesh()`-decorated rather than `@rawRpc()` like {@link ScopedMeshDO.teardownScope}, since the
   * harness resets as the app's owner, through a Client, and a Client cannot call that bridge. The
   * var is what keeps any admin from wiping a live app by a call.
   *
   * Refuses while a pack is pending, since its poll is a Mesh job `deleteAll` drops, and on a pack
   * that ended anywhere but `active`, which no later wake orders again. The abort that ends it rejects
   * the call in flight, so a caller confirms the reset by a fresh read, never by this resolving.
   */
  @mesh(requireDominionHere)
  async resetToClaimed(): Promise<void> {
    if ((this.env.GALAXY_RESET as string) !== 'on') {
      throw new InvalidArgumentError('resetToClaimed: this deployment does not enable the Galaxy reset');
    }
    const certificate = this.#certificateState();
    if (certificate.wanted && certificate.status !== 'active') {
      throw new InvalidArgumentError(`resetToClaimed: the certificate pack is ${certificate.status ?? 'not ordered yet'}, and a reset needs it active`);
    }
    const claims = this.lmz.callContext.originAuth?.claims as AuthClaims | undefined;
    debug('nebula.Galaxy.resetToClaimed').info('reset', {
      instanceName: this.lmz.instanceName, recordedClaims: claims ? toRecordedClaims(claims) : null,
    });
    try { await this.ctx.container?.destroy(); } catch { /* nothing running, or the 1006 */ }
    await this.ctx.storage.deleteAll();
    this.ctx.storage.kv.put(CERTIFICATE_KEY, certificate);
    // A write just before an abort is dropped unless a macrotask runs between (`durable-objects.md`).
    await new Promise((resolve) => setTimeout(resolve, 0));
    this.ctx.abort('galaxy-reset');
  }

  /**
   * The certificate alarm: makes the one API call {@link nextCall} names, stores what it answered,
   * and re-arms as {@link afterCall} says. Reached only from this Galaxy's own alarm, so it carries no
   * `@mesh()`. The call runs in the latch a teardown waits on.
   */
  async certificateAlarm(): Promise<void> {
    const call = nextCall(this.#certificateState(), this.#certificateOrder !== undefined, this.#tearingDown);
    if (call.kind === 'none') return;
    const log = debug('nebula.Galaxy.certificate');
    const api = this.certificateApi();
    if (!api) {
      log.error('no certificate token or zone is configured; nothing ordered', { host: this.#galaxyHost() });
      return;
    }
    const run = (async () => {
      const result = call.kind === 'order'
        ? await api.order(packHosts(new URL(deploymentOrigin(this.env)).hostname, this.#galaxyHost()))
        : await api.get(call.packId);
      // A teardown under way lists packs by host, so an order that lands now is still found.
      if (this.#tearingDown) return;
      const { state, rearmSeconds } = afterCall(this.#certificateState(), result);
      this.ctx.storage.kv.put(CERTIFICATE_KEY, state);
      // A pack that ended anywhere but `active` leaves the host without a certificate.
      const failed = result.ok && result.status !== 'active' && isFinalStatus(result.status);
      log[failed ? 'error' : 'info'](call.kind === 'order' ? 'ordered' : 'polled', {
        host: this.#galaxyHost(), ok: result.ok, ...(result.ok ? { packId: result.packId, status: result.status } : {}),
      });
      if (rearmSeconds !== undefined) {
        this.svc.alarms.schedule(rearmSeconds, this.ctn<Galaxy>().certificateAlarm(), { id: CERTIFICATE_ALARM_ID });
      }
    })();
    this.#certificateOrder = run;
    try { await run; } finally { if (this.#certificateOrder === run) this.#certificateOrder = undefined; }
  }

  /** Teardown's first step, synchronous: no wake or alarm after it orders, and none is pending. */
  #disarmCertificate(): void {
    this.#tearingDown = true;
    this.svc.alarms.cancelSchedule(CERTIFICATE_ALARM_ID);
    this.ctx.storage.kv.put(CERTIFICATE_KEY, { wanted: false } satisfies CertificateState);
  }

  /** Wait, with a bound, for an order already in flight, so the listing after it sees its pack. */
  async #awaitCertificateOrder(): Promise<void> {
    const order = this.#certificateOrder;
    if (!order) return;
    const outcome = await Promise.race([
      order.then(() => 'returned', () => 'returned'),
      new Promise<string>((resolve) => setTimeout(() => resolve('outlived'), this.certificateOrderWaitMs)),
    ]);
    if (outcome === 'outlived') {
      debug('nebula.Galaxy.certificate').error('an order outlived the teardown wait; its pack may survive', { host: this.#galaxyHost() });
    }
  }

  /**
   * Delete every pack naming this galaxy's host, found by host through the API rather than by the id
   * in storage, so an order that returned during teardown is found too. A failed list or delete is
   * logged at error, naming the pack and host, and the wipe goes ahead: a deleted scope's data never
   * waits on Cloudflare's API.
   */
  async #deletePacksNamingHost(): Promise<void> {
    const log = debug('nebula.Galaxy.certificate');
    const host = this.#galaxyHost();
    const api = this.certificateApi();
    if (!api) {
      log.error('no certificate token or zone is configured; no pack deleted', { host });
      return;
    }
    let packs;
    try { packs = await api.list(); } catch (e) {
      log.error('certificate packs could not be listed; none deleted', { host, error: e });
      return;
    }
    for (const pack of packs.filter((p) => packNamesGalaxy(p.hosts, host))) {
      try {
        await api.delete(pack.id);
        log.info('pack deleted', { packId: pack.id, host });
      } catch (e) {
        log.error('certificate pack delete failed', { packId: pack.id, host, error: e });
      }
    }
  }

  /**
   * Lets both validators' facets go just before the box does. Each starts again at its next call:
   * `getParserValidatorFacet` asks for it anew, and repeats a call that this cuts off.
   *
   * ⚠️ TEMP, for local stacks. A facet that began while the box ran has a call of its own waiting
   * for the box to end. `workerd` drops a facet after ten idle seconds. When that falls inside the
   * box's `destroy`, the waiting call is cancelled and never hands on its turn in the local
   * container client's queue. From then on this Galaxy starts no facet and no box until it
   * restarts, and its turn dies on an `internal error`. `experiments/facet-dropped-with-its-box`
   * shows it, and says when to delete this.
   */
  #releaseValidators(): void {
    const reset = Object.assign(new Error('The validators start again, since the build box is going'), { durableObjectReset: true });
    this.ctx.facets.abort(TOOL_ARGS_BUNDLE_ID, reset);
    this.ctx.facets.abort(this.#chatOntologySource().bundleId(this.chatOntology().version), reset);
  }

  /** Fresh-container teardown — tolerate every failure shape (nothing running, the
   *  capnweb 1006 from tearing the session being discarded), then drop the cached
   *  transport (see {@link #constructWorkspace}).
   *
   *  ⚠️ `destroy()` returns a PROMISE, so the tolerance has to be a `.catch` on it —
   *  a bare `try/catch` around an un-awaited call catches only a synchronous throw and
   *  lets the rejection escape as an unhandled one, which is the very 1006 this is
   *  written to swallow. Deliberately not awaited: teardown must not extend the turn. */
  #destroyBuildContainer(run?: string): void {
    // The marker precedes the container guard, like the warm's: "exactly one teardown
    // follows a warm" is asserted on it in-lane, where there is no container to destroy. A run's
    // own teardown names the run; a build's names none.
    debug('nebula.Galaxy.teardown').info('build container destroyed', { instanceName: this.lmz.instanceName, ...(run ? { run } : {}) });
    if (this.ctx.container) this.#releaseValidators();
    try {
      void this.ctx.container?.destroy()?.catch(() => { /* tolerated — incl. the 1006 */ });
    } catch { /* a synchronous throw from destroy() itself */ }
    this.#containerApi = undefined;
    this.#constructWorkspace();
  }

  /**
   * The Workspace's raw fs — the container's side of the build seam, for TEST doubles:
   * a probe's faked `build()` writes the compiled row exactly where the real job does
   * (an fs write into the mount — never `writeSource`, which git-commits; the mount
   * does not). `protected` like the other seams; production code outside this class
   * never touches it.
   */
  protected workspaceFs(): Workspace['fs'] {
    return this.#ws.fs;
  }

  /** The Workspace's git, for TEST probes that read what the Galaxy committed, as `workspaceFs`
   *  is for what it wrote. `protected`; production code outside this class never touches it. */
  protected workspaceGit(): Workspace['git'] {
    return this.#ws.git;
  }

  /**
   * Run one build cycle on demand: the manual-rebuild affordance (a participant recovering from an
   * infra failure without spending a model turn) and the drive-verification surface
   * (`harness/scenarios/build-box.ts` proves the sequential/overlap/teardown contract through it —
   * the model's own `build` calls are not deterministically drivable). A turn's `build` tool
   * calls {@link buildForTurn} instead, through the same latch and the same ephemeral cycle. The
   * report returns to the caller's `callAsync`. `preview` decides whether a build with type findings
   * lands, or whether a clean one is held back ({@link decideLanding}); a changed `src/ontology/`
   * folder rides the job, and its row becomes the `.dev` Star's when the build lands. `preview` is
   * the only option passed on, so nothing a caller sends decides how its landing is recorded.
   *
   * A landing that stored a new row sends it to `.dev` at once ({@link #sendInstall}). No turn waits
   * on this build, so `.dev`'s answer is only logged. Each call logs the
   * claims it ran under ({@link #logBuildAsked}).
   */
  @mesh(requireChatFloor) // refused without `write` at the `messages` node, which no descendant holds by default
  async buildNow(opts: { preview?: boolean } = {}): Promise<BuildReport> {
    this.#logBuildAsked(opts);
    const { report, row } = await this.#queueBuild({ preview: opts.preview });
    // No turn waits on this one: `.dev`'s answer is only logged ({@link onInstallAnswer}).
    if (row) {
      try { this.#sendInstall(row); } catch { /* logged where it threw; `.dev` installs at its next page call */ }
    }
    return report;
  }

  /**
   * One build cycle for a turn's `build` tool. It builds and lands as {@link buildNow} does. When the
   * landing stored a new ontology row for `.dev`, the report is stored on the call at once, and `.dev` is
   * then sent the row ({@link #sendInstall}). What it says joins the report ({@link onInstallAnswer}).
   *
   * It has no `@mesh()`: a turn calls it in-process, under the claims on the post its call is for, once
   * the chat floor is checked (`STUDIO_TOOLS`). A Client builds through `buildNow`, whose answer no turn
   * reads.
   */
  async buildForTurn(opts: { preview?: boolean }, { call }: CallAt): Promise<BuildReport | Later> {
    this.#logBuildAsked(opts);
    const { report, row } = await this.#queueBuild({ preview: opts.preview });
    if (!row) return report;
    // The alarm ends this wait, since it outlasts a restart. The wait's own limit is for an alarm that fails.
    return new Later(2 * INSTALL_ANSWER_BOUND_S * 1000, { result: { install: { error: INSTALL_STAYED_SILENT } } },
      { first: report, ask: () => this.#sendInstall(row, call) });
  }

  /** The record of who asked for a build (ADR-016), since the `ServedBuild` a landing writes is
   *  the agent's: a person's own for a direct call, the poster's with the agent as actor for a turn's.
   *  Both entries log it under one namespace, so one filter finds every asker. */
  #logBuildAsked(opts: { preview?: boolean }): void {
    const origin = this.#clientOrigin();
    const claims = this.#claimsIfAny();
    debug('nebula.Galaxy.build').debug('build asked for', {
      instanceName: this.lmz.instanceName,
      preview: opts.preview,
      ...(origin ? { clientAddress: origin.clientAddress } : {}),
      ...(claims ? { recordedClaims: toRecordedClaims(claims) } : {}),
    });
  }

  /**
   * Hand `.dev` the row a landing stored, so it installs at once rather than at its next page call.
   * It calls the Star's `installOntologyVersion` as this Galaxy's system principal, the installer
   * the Star's source names. The answer goes to {@link onInstallAnswer}. For a turn's `build` call,
   * `call` is its id, and an alarm ends the turn's wait if no answer comes ({@link installAnswerOverdue}).
   * Throws, after logging why, when the row cannot be sent: no answer is then coming.
   */
  #sendInstall(row: OntologyVersionRow, call?: string): void {
    const dev = `${this.lmz.instanceName}.dev`;
    try {
      this.lmz.asSystemPrincipal(() => this.lmz.call('STAR', dev,
        this.ctn<Star>().resources.installOntologyVersion(row),
        this.ctn<Galaxy>().onInstallAnswer({ version: row.version, ...(call ? { call } : {}) })));
    } catch (error) {
      debug('nebula.Galaxy.install').error('the install could not be sent', { instanceName: this.lmz.instanceName, version: row.version, error });
      throw error;
    }
    if (call) this.svc.alarms.schedule(INSTALL_ANSWER_BOUND_S, this.ctn<Galaxy>().installAnswerOverdue(call), { id: installJobId(call) });
    debug('nebula.Galaxy.install').info('sent', { instanceName: this.lmz.instanceName, version: row.version, ...(call ? { call } : {}) });
  }

  /**
   * `.dev`'s answer to an install {@link #sendInstall} sent, as the result handler it named: the
   * Star's answer, or the Error it rejected with. It has no `@mesh()`: it runs at the fire-back
   * door, on a chain this Galaxy started as its system principal.
   *
   * No turn waits on an install that a direct `buildNow` sent, so its answer is only logged. A turn's
   * goes on its `build` call beside the report, and the turn goes on. One that comes after the turn went
   * on without it is logged: at `error`, or at `warn` for a version another build replaced. The whole body
   * is wrapped, since a throw in a fire-back handler vanishes.
   */
  onInstallAnswer({ version, call }: { version: string; call?: string }, answer?: unknown): void {
    const log = debug('nebula.Galaxy.install');
    const about = { instanceName: this.lmz.instanceName, version, ...(call ? { call } : {}) };
    try {
      const level = installLogLevel(answer);
      if (!call) {
        log[level]('.dev answered a landing\'s install', { ...about, ...installLogFields(answer) });
        return;
      }
      if (!this.turns.waitsFor(MESSAGES_NODE_ID, call)) {
        log[level === 'warn' ? 'warn' : 'error']('.dev answered an install whose turn had gone on', { ...about, ...installLogFields(answer) });
        return;
      }
      this.turns.answered(MESSAGES_NODE_ID, call, { result: { install: answer instanceof Error ? { error: answer } : answer as InstallOutcome } });
      // Cancelled only once the answer is stored: an eviction between leaves the alarm, which then finds
      // nothing waiting.
      this.svc.alarms.cancelSchedule(installJobId(call));
      log[level]('.dev answered a turn\'s install', { ...about, ...installLogFields(answer) });
    } catch (error) {
      log.error('an install answer could not be stored', { ...about, error });
    }
  }

  /** `.dev` has not answered a turn's install in {@link INSTALL_ANSWER_BOUND_S} seconds, so the turn goes on
   *  with {@link INSTALL_STAYED_SILENT} on its `build` call, unless it already has. Only this Galaxy's own
   *  alarm calls it, so it has no `@mesh()`. */
  installAnswerOverdue(call: string): void {
    if (!this.turns.waitsFor(MESSAGES_NODE_ID, call)) return;
    debug('nebula.Galaxy.install').warn('no answer from .dev', { instanceName: this.lmz.instanceName, call });
    this.turns.answered(MESSAGES_NODE_ID, call, { result: { install: { error: INSTALL_STAYED_SILENT } } });
  }

  // ─── The agent invites ──────────────────────────────────────────────

  /**
   * Invite a person into the app, for a turn's `invite` tool: as a collaborator, with `write`
   * at the `messages` node, or with `scopeAdmin` as an admin of the app. It has NO `@mesh()`, on
   * purpose: a turn calls it in-process, under the claims on the post its call is for, and a client
   * already has `resources.invite`, so a decorated entry here would only be a second door.
   *
   * It first checks that the claims it runs under hold dominion over the app. The facade
   * enforces the same rule and stays the authority, as the impersonation mint stays the
   * authority behind `assertCanImpersonate`. But the facade's refusal arrives in a result
   * handler, after the turn has ended, so checking here lets the agent hear it within the turn
   * and ask someone who can.
   *
   * Each kind goes where its collaborator does. A collaborator goes through the Resources
   * plane's node invite, naming {@link COLLABORATOR_GRANTS}: it writes the pending rows, calls the
   * facade, and when it answers grants `write` at the `messages` node and `read` at `chat`. An admin
   * goes straight to the facade, with the bit. Either way the membership, and whether the mail went
   * out, land after the turn, so what the turn could not know is posted to the chat by the handler: a
   * failure on either path, and an admin invite's result ({@link onAdminInviteResult}, {@link #onNodeInviteOutcome}).
   */
  async invite(email: string, scopeAdmin?: boolean): Promise<{ invited: string; as: 'collaborator' | 'admin'; note: string }> {
    const scope = this.lmz.instanceName!;
    this.#requireAdminPoster('Inviting into this app needs one of its admins, and whoever wrote the post this call names is not one. Say so, and ask an admin in the chat to ask for the invite.');
    if (scopeAdmin === true) {
      this.lmz.call(
        'AUTH_FACADE', undefined,
        this.ctn<AuthFacade>().invite(scope, [{ email, scopeAdmin: true }]),
        this.ctn<Galaxy>().onAdminInviteResult(email),
      );
      return { invited: email, as: 'admin', note: 'The invite is being sent. Its result will be posted to the chat.' };
    }
    const ack = await this.#resources.invite([{ email, grants: COLLABORATOR_GRANTS }]);
    if (ack.errors.length > 0) throw new Error(`could not invite ${email}: ${ack.errors.map((e) => e.error).join('; ')}`);
    return { invited: email, as: 'collaborator', note: 'The invite is being sent. A failure will be posted to the chat.' };
  }

  /** Refuse, in words for the model, a turn whose poster does not hold dominion over this app. A
   *  tool asks where what it calls would answer only after the turn has ended. */
  #requireAdminPoster(refusal: string): void {
    const claims = this.#claimsIfAny();
    if (!claims || !hasDominionOver(claims, this.lmz.instanceName!)) throw new Error(refusal);
  }

  /**
   * The facade's answer to an admin invite, as the result handler {@link invite} named. It has no
   * `@mesh()`: it runs at the fire-back door, under the inviter's claims, and posts as the agent
   * what the turn could not know, the invite's result or why it failed.
   */
  async onAdminInviteResult(email: string, result?: unknown): Promise<void> {
    const summary = result instanceof Error ? undefined : result as InviteSummary;
    const failure = result instanceof Error ? result.message : summary?.errors[0]?.error;
    const outcome = summary?.results[0]?.outcome;
    await this.#postAfterTurn(failure !== undefined ? `I could not invite ${email} as an admin: ${failure}`
      : outcome === 'already-member' ? `${email} is already an admin of this app, so I sent a fresh link and changed nothing.`
      : outcome === 'promoted' ? `${email} was already a member of this app and is now an admin of it.`
      : `${email} is invited as an admin of this app. The email is on its way.`);
  }

  /**
   * How a node invite on this Galaxy ended, from the Resources plane, which cannot name the chat.
   * A collaborator's invite that went through needs no post: the turn already said it was being
   * sent. One that failed does, since the turn has ended and nobody is waiting on the answer.
   * It covers every node invite here, a person's direct `resources.invite` included.
   */
  async #onNodeInviteOutcome(outcome: NodeInviteOutcome): Promise<void> {
    if (outcome.failed.length === 0) return;
    await this.#postAfterTurn(outcome.failed.map((f) => `I could not invite ${f.email}: ${f.error}`).join('\n'));
  }

  /** Post as the agent what a turn that has ended could not know. The post answers none, and
   *  belongs to no turn. It never throws, since nobody hears a throw in a fire-back handler. */
  async #postAfterTurn(text: string): Promise<void> {
    try {
      await this.#postAsAgent(text);
    } catch (error) {
      debug('nebula.Galaxy.afterTurn').error('an outcome was not posted', { instanceName: this.lmz.instanceName, error });
    }
  }

  // ─── The agent inside the app ───────────────────────────────────────

  /**
   * Give the app's agent a name, a picture or both, for a turn's `set_agent_profile` tool. A new name
   * joins its tags, so `@basil` works from then on. It has NO `@mesh()`, for {@link invite}'s reason,
   * and it checks dominion over the app first, for the same one: the Profile makes the check that
   * counts, and answers after the turn has ended. Without this one a collaborator's call would leave
   * its tag behind.
   *
   * The Profile's answer goes to {@link onAgentProfileSet}, which posts a failure to the chat.
   */
  async setAgentProfile({ name, pictureId }: AgentProfileChange): Promise<{ tags?: string[]; note: string }> {
    this.#requireAdminPoster('Changing the app\'s agent needs one of the app\'s admins, and whoever wrote the post this call names is not one. Nothing was changed. Say so, and ask an admin in the chat to ask for it.');
    const named = name?.trim();
    if (!named && !pictureId) throw new InvalidArgumentError('set_agent_profile changes a name or a picture, and was given neither');
    const agent = `agent:${this.lmz.instanceName}`;
    const picture = pictureId ? await this.#storeAttachedPicture(pictureId, agent) : undefined;
    const tags = named ? await this.#tagAgent(named) : undefined;
    this.lmz.call('PROFILE', agent,
      this.ctn<Profile>().patchProfile({ ...(named ? { name: named } : {}), ...(picture ? { picture } : {}) }),
      this.ctn<Galaxy>().onAgentProfileSet());
    return { ...(tags ? { tags } : {}), note: 'The change is being saved. A failure will be posted to the chat.' };
  }

  /** The Profile's answer to {@link setAgentProfile}. */
  async onAgentProfileSet(result?: unknown): Promise<void> {
    if (result instanceof Error) await this.#postAfterTurn(`I could not change the name or the picture of your app's agent: ${result.message}`);
  }

  /** Store the picture `id`, attached to a post in this chat, as the picture of `profileId`. A file
   *  over the limit is read no further than shows that it is. */
  async #storeAttachedPicture(id: string, profileId: string): Promise<string> {
    const file = this.#attachment(id);
    const stored = await storePicture(this.env, await this.#readFile(shownPicture(file).fileId, PICTURE_MAX_BYTES + 1), profileId);
    if ('refused' in stored) throw new InvalidArgumentError(`${file.name} cannot be a picture: ${stored.refused.description}. Nothing was changed.`);
    return stored.url;
  }

  /** Add `name` to the tags of the app's agent, unless they answer to it already. */
  async #tagAgent(name: string): Promise<string[]> {
    const { value, meta: { validFrom } } = this.#resources.doRead(AGENT_SETTINGS_ID)!;
    const { tags = [] } = value as AgentSettings;
    if (isTag(name, tags)) return tags;
    const more = [...tags, name.toLowerCase()];
    await this.writeResources({ [AGENT_SETTINGS_ID]: { op: 'update', ifUnchangedSince: validFrom, value: { ...(value as AgentSettings), tags: more } } });
    return more;
  }

  // ─── The agent runs code in a tab ───────────────────────────────────

  /**
   * Run `code` in a preview tab of the person these claims name, for the `run_in_tab` tool: `tab` is
   * "me", their own page on the dev Star, or a persona's slug. It has no `@mesh()`, on purpose: a turn
   * calls it in-process, under the claims on the post its call is for, and records the call on its round.
   * Decorated, it would be a second way for a person to run code in their own tabs, and one that leaves
   * no such record.
   *
   * The preview's frames live in Studio, so the request goes to a Studio tab: one this Galaxy
   * hosts, whose chat subscription was made under that person's own `sub`. The code then runs
   * with their session, or a persona's they opened. Of several such tabs it asks the first by
   * address, and passes over one that ran nothing for the next: one its host reports gone, or
   * one that shows no preview.
   *
   * A post written while impersonating runs like the person's own. Its recorded claims name the
   * person acted as, so the code runs in that person's own Studio, where the rows under their
   * `sub` are, and never in the impersonator's client, which shows no preview. Nothing here reads
   * `act` (ADR-016): the impersonation mint already requires dominion over the subject's whole
   * scope, so their tab gives the impersonator nothing they lack. The call's record names both.
   *
   * The answer goes to {@link onTabAnswer}. A tab it asks is a Client this Galaxy hosts, so the Gateway's
   * own timer answers for a silent tab in 30 s.
   */
  runInTab(tab: string, code: string, { call }: CallAt): Later {
    return new Later(TAB_ANSWER_BOUND_MS, { error: TAB_STAYED_SILENT }, { ask: () => this.#askNextTab({ call, tab, code }) });
  }

  /** The Studio tabs this Galaxy hosts whose chat subscription was made under `sub`, in the order
   *  the plane lists them. */
  #studioTabsOf(sub: string): string[] {
    const hosted = `${this.lmz.bindingName}/${this.lmz.instanceName}/`;
    return this.#resources.subscriberAddresses(CHAT_POSTS_STORED, sub).filter((address) => address.startsWith(hosted));
  }

  /** Send a `run_in_tab` call to a Studio tab of the person these claims name: their first after `after`,
   *  or the first of all. Throws {@link NO_STUDIO_TAB} when none is left. */
  #askNextTab(asked: TabCall, after?: string): void {
    const claims = this.#claimsIfAny();
    if (!claims) throw new Error('run_in_tab runs in a tab of whoever wrote the post a call names, and this one names nobody');
    const tabs = this.#studioTabsOf(claims.sub);
    const address = tabs[after === undefined ? 0 : tabs.indexOf(after) + 1];
    if (address === undefined) throw new Error(NO_STUDIO_TAB);
    const { bindingName, instanceName } = splitAddress(address);
    this.lmz.call(bindingName, instanceName, this.ctn<StudioClient>().runInTab(asked.tab, asked.code), this.ctn<Galaxy>().onTabAnswer(asked, address));
  }

  /**
   * A Studio tab's answer to a turn's `run_in_tab` call, as the result handler {@link #askNextTab} named:
   * the page's answer, or the Error the tab or its host gave. It has no `@mesh()`: it runs at the
   * fire-back door, on a chain this Galaxy started. It stores only the outcome of the call its
   * continuation names, and the turn then goes on. An answer that no turn waits on is dropped, before any
   * other tab is asked.
   *
   * A tab that ran nothing, one its host reports gone or one that shows no preview, is passed over
   * for the person's next tab, chosen under the claims of the post the call is for. A tab that held its
   * socket and stayed silent may still run the code, so it is not passed over.
   */
  onTabAnswer(asked: TabCall, address: string, answer?: unknown): void {
    const log = debug('nebula.Galaxy.runInTab');
    const about = { instanceName: this.lmz.instanceName, call: asked.call, address };
    try {
      const waits = this.turns.waitsFor(MESSAGES_NODE_ID, asked.call);
      if (!waits) {
        log.warn('a tab answered a call that no turn waits on', about);
        return;
      }
      log.info('a tab answered', about);
      if (ranNothing(answer)) {
        log.debug('passed over a tab that ran nothing', { ...about, why: answer.name });
        actForPost(this.#resources, NEBULA_SUB, waits.post, () => this.#askNextTab(asked, address));
        this.turns.waitAgain(MESSAGES_NODE_ID, asked.call);
        return;
      }
      this.turns.answered(MESSAGES_NODE_ID, asked.call, { result: clipRunResult(runAnswerOf(answer)) });
    } catch (error) {
      try {
        this.turns.answered(MESSAGES_NODE_ID, asked.call, { error: error instanceof Error ? error.message : String(error) });
      } catch (failed) {
        log.error('a tab\'s answer could not be stored', { ...about, error: failed });
      }
    }
  }

  // ─── The agent's turns ──────────────────────────────────────────────

  /**
   * After each commit, start a turn where a person posted, and bring back at once any of the chat's own
   * nodes that was deleted, so that a turn that is running goes on and the next post finds it.
   *
   * This is the only thing that starts a turn, and there is no `@mesh()`-decorated entry that does, on
   * purpose: whoever's post the orgTree lets them create may start one, and nobody else can make the model
   * run. {@link AgentTurns.start} takes in each post that waits, and starts none while a turn is running,
   * which takes them in itself. The agent's own posts never start one.
   *
   * The start is in the same synchronous step as the post's commit, so no restart comes between them. A
   * throw of it is logged and goes no further, since the post is stored and everyone can read it. That post
   * then waits for the next one. `protected`, so a test's Galaxy can read what is stored as it returns.
   */
  protected onChatCommitted(mutations: Map<string, Snapshot>): void {
    for (const [resourceId, snap] of mutations) {
      if (snap.meta.typeName !== '_OrgNode' || !snap.meta.deleted) continue;
      if (resourceId === CHAT_NODE_ID) this.#restoreChatNode();
      else if (OWN_NODES.some((node) => node.nodeId === resourceId)) this.ctx.waitUntil(this.#restoreOwnNode(resourceId));
    }
    if (![...mutations.values()].some(({ meta }) => meta.typeName === '_ChatMessage')) return;
    try { this.turns.start(MESSAGES_NODE_ID); } catch (error) {
      debug('nebula.Galaxy.trigger').error('a post was not taken up', { name: this.ctx.id.name, error });
    }
  }

  /** How calls to the model leave this Galaxy. They share the cached prefix `{u}.{g}:main`: the Galaxy's
   *  name, and the conversation's, which is `main` until there are threads. `protected`, so a test can
   *  answer in the model's place. */
  protected modelLanesFor(): ModelLanes {
    return modelLanes(this.env, `${this.lmz.instanceName ?? this.ctx.id.name}:main`);
  }

  /** What Studio's agent hands the turn code it shares with an app's agent. */
  protected turnParts(): TurnParts<StudioHost> {
    const plane = this.#resources;
    const readFile = this.#readFile;
    const names = this.#names;
    return {
      ctx: this.ctx, lmz: () => this.lmz, plane, log: 'nebula.Galaxy', agent: () => NEBULA_SUB,
      roundsOn: ROUNDS_NODE_ID,
      tools: STUDIO_TOOLS, host: this.#studioHost(), toolArgs: () => this.#ensureToolArgsFacet(),
      postsForAgent: (asked) => studioPostsForAgent({ ...asked, plane, names, app: this.lmz.instanceName!.split('.')[1]! }, {
        env: this.env, lanes: this.modelLanesFor(), log: 'nebula.Galaxy', about: { instanceName: this.lmz.instanceName, chat: asked.chat },
      }),
      firstMessages: async (turn) => studioMessages({ ...turn, plane, readFile, names }, await this.#appSource()),
      laterMessages: (turn) => studioLaterMessages({ ...turn, plane, readFile, names }),
      pictureBytes: (picture) => ('oid' in picture ? this.#blobBytes(picture.oid) : this.#readFile(picture.fileId)),
      // Everyone who can read the chat can read its rounds, so the model's words tell nobody more.
      sendsWords: () => true, sendsReasoning: true,
      // A model that says nothing for a while is not ended, so a hung one runs until the turn's deadline.
      model: () => ({ env: this.env, lanes: this.modelLanesFor(), params: STEP_PARAMS, fixParams: FIX_PARAMS }),
      maxRounds: MAX_ROUNDS, deadlineMs: GENERATION_DEADLINE_MS,
      keepWithPrompt: async () => (await this.headCommit())?.oid,
      stopsRepeats: true, notJsonAdvice: NOT_JSON_ADVICE,
      replyFor: (turn) => this.#replyFor(turn),
      // A run's first write starts the build box, and the end of the run destroys it, however it ends: a run
      // can end with no build, and a box left up is billed until the next build. After a build that already
      // destroyed it, the second destroy does nothing. A run past its deadline ends with a tool still at
      // work, and what that tool does later starts no box that is left up.
      eachRun: () => {
        const run = { id: crypto.randomUUID(), warmed: false };
        this.#run = run;
        return () => {
          if (this.#run === run) this.#run = undefined;
          this.#destroyBuildContainer(run.id);
        };
      },
      signalMs: TURN_HEARTBEAT_MS,
    };
  }

  /** What the tools of Studio's agent may call here, and nothing more. */
  #studioHost(): StudioHost {
    return {
      requireChatFloor: () => requireChatFloor(this),
      readSource: (path) => this.readSource(path),
      readReference: (path) => this.readReference(path),
      writeSource: (path, content) => this.writeSource(path, content),
      readAttachment: (id) => this.readAttachment(id),
      keepAttachment: (id, path) => this.keepAttachment(id, path),
      runGit: (args) => this.runGit(args),
      listFiles: (path) => this.listFiles(path),
      grepFiles: (pattern, path, options) => this.grepFiles(pattern, path, options),
      removeReference: (name) => this.removeReference(name),
      readResource: (id, offset) => this.readResource(id, offset),
      queryResources: (query) => this.queryResources(query),
      writeResources: (ops) => this.writeResources(ops),
      invite: (email, scopeAdmin) => this.invite(email, scopeAdmin),
      setAgentProfile: (change) => this.setAgentProfile(change),
      runInTab: (tab, code, at) => this.runInTab(tab, code, at),
      buildForTurn: (options, at) => this.buildForTurn(options, at),
      writeBlob: (content) => this.writeBlob(content),
      readBlob: (oid) => this.readBlob(oid),
      warmBuildBox: () => {
        if (!this.#run || this.#run.warmed) return;
        this.#run.warmed = true;
        this.#warmBuildBox(this.#run.id);
      },
    };
  }

  /** The files a turn's prompt holds, read as each turn starts, so an edit takes effect at the next one. One
   *  that is not there is left out. */
  async #appSource(): Promise<AppSource> {
    const { fs } = await this.#workspace();
    const read = (path: string): Promise<string | undefined> => fs.readFile(wsPath(path), 'utf8').catch(() => undefined);
    const [agentsFile, ontologyTypes, rootComponent] = await Promise.all([read('AGENTS.md'), read(ONTOLOGY_TYPES_PATH), read('src/App.vue')]);
    return { agentsFile, ontologyTypes, rootComponent };
  }

  /** The reply that ends a turn, and the `TurnSummary` that is stored with it. */
  #replyFor(turn: EndedTurn): TurnReply {
    const { content, summary } = studioReply(turn);
    const { build } = summary;
    const badly = build?.refusals.length ? 'source check refusals' : build?.findings.length ? 'type findings' : undefined;
    // A turn that could not finish raises an issue where it gives up. This is for one that says it is done.
    if (turn.reply !== undefined && badly) {
      debug('nebula.Galaxy.turn').error(`a turn ended badly: ${badly}`, {
        instanceName: this.lmz.instanceName, message: turn.message, stop: summary.stop, rounds: summary.rounds,
        findings: build!.findings.length, refusals: build!.refusals.length,
      });
    }
    const value: TurnSummary = {
      message: turn.message, model: modelInUse(this.env.STUDIO_ALT_MODEL_EFFORT),
      ...(turn.kept !== undefined ? { sourceCommit: turn.kept as string } : {}), ...summary,
    };
    return { content, creates: { [crypto.randomUUID()]: { typeName: 'TurnSummary', nodeId: ROUNDS_NODE_ID, value: { ...value } } } };
  }

  /**
   * Start the build container ahead of the build that a turn's first write leads to, once for each run
   * of the turn. The cold start and mount then hide behind the generation, and the `build` tool's exec
   * finds the box up. Fire-and-forget: a warm failure costs nothing (the exec's own connect starts it)
   * and must never delay the model. An environment with no container (vitest-plugin) is a silent no-op.
   */
  #warmBuildBox(run: string): void {
    // The marker precedes the container guard ON PURPOSE: "exactly one warm per run" is
    // asserted on this marker's count, in-lane included (where ctx.container is absent
    // and the start below is a no-op).
    debug('nebula.Galaxy.warm').info('container warm fired', { instanceName: this.lmz.instanceName, run });
    if (!this.ctx.container) return;
    try {
      // The spec MUST equal the backend's own: `WorkspaceContainerAPI.start` reuses a running
      // container only when it was launched with the same spec, and relaunches otherwise, so a
      // mismatch would turn the warm into a wasted boot. The backend's defaults are port 8080 and
      // egress `{ mode: 'none' }`, hence no internet — deps are fully baked.
      void (this.#containerApi ??= new WorkspaceContainerAPI(this.ctx)).start(BUILD_BOX_LAUNCH_SPEC).catch((e: unknown) => {
        debug('nebula.Galaxy.warm').warn('warm start failed (non-fatal — exec will retry)', { error: e });
      });
    } catch (e) {
      debug('nebula.Galaxy.warm').warn('warm start threw (non-fatal)', { error: e });
    }
  }

  // ─── Resource plane (the chat) ─────────
  //
  // The passage step (ScopedMeshDO base) enforces passage into `{u}.{g}`; the per-op DAG read/write
  // check lives inside the plane, exactly as on Star. (The source entries above put that same
  // chat-node `write` check ON the decorator — `requireChatFloor` — because they do no per-op
  // check of their own.)

  /**
   * Post as the agent something that came of a turn after it ended, such as what came of an invite. The
   * post answers none, and no `TurnSummary` goes with it.
   *
   * The agent posts as itself. The write runs as the Galaxy's agent principal `agent:lumenize`, so the
   * snapshot records it as the subject with no `act`, and the DAG check passes on the agent's own `write`
   * at `chat`, whatever has happened since to the grant of whoever asked (ADR-025). Its `profileId` is its
   * own name, so a post of the agent's never needs a `sub`→`profileId` Registry lookup.
   */
  async #postAsAgent(content: string): Promise<void> {
    await this.lmz.asAgentPrincipal(NEBULA_SUB, () => this.#resources.ensureResources({
      [crypto.randomUUID()]: { typeName: '_ChatMessage', nodeId: MESSAGES_NODE_ID, value: { content } },
    }));
  }

  /**
   * The one `@mesh()` door onto the resource plane — its request surface, whose members derive
   * the caller's own address and check each op themselves. Chat participants are non-admin, so
   * there is no guard on the door: each op's DAG check at the `messages` node is the gate. A write
   * records the claims its call carries and nothing a caller sends, so no client can write as
   * the agent: only host code runs as the Galaxy's agent principal.
   */
  @mesh() // open to a descendant Star's member: each member behind the door checks itself
  get resources(): ResourcesRequests {
    return this.#resources.requests;
  }

  /**
   * The plane's response-leg surface — where a failed update's reaper and the node invite's
   * facade answer land. Deliberately NOT `@mesh()`: those answers arrive locally or at the
   * fire-back door, and neither checks for `@mesh()`. Every host's surface also carries
   * `onOntologyPulled`, which checks no permission and installs whatever row it is handed, so
   * `@mesh()` would let any caller with passage load a validator of their own onto this Galaxy,
   * and an `onNewOntologyVersion` hook it runs as its system principal.
   */
  get resourcesResults(): ResourcesResults {
    return this.#resources.results;
  }

  /** Where a Profile's answer about its name lands. No `@mesh()`: a page that could call it would choose
   *  what Studio's agent calls people. */
  get agentResults(): ProfileNamesResults {
    return this.#names;
  }

  /** Mount (or reuse) the tool-args typia validator facet — the COMMITTED precompiled
   *  module (`validator-seeds.ts`, generated from `TOOL_ARGS_TYPES`; ADR-001: TS types
   *  are the schema — the generator compiled them, the Worker never does). Shared
   *  bundle id across tenants (the tool surface is not tenant data). */
  #ensureToolArgsFacet(): ParserValidator {
    if (!this.#toolArgsFacet) {
      this.#toolArgsFacet = getParserValidatorFacet(
        this.ctx,
        this.env.LOADER,
        TOOL_ARGS_BUNDLE_ID,
        () => TOOL_ARGS_VALIDATOR_MODULE,
      );
    }
    return this.#toolArgsFacet;
  }

  /** The verified claims of the current mesh call, or `undefined` outside one (see
   *  {@link #clientOrigin}). */
  #claimsIfAny(): AuthClaims | undefined {
    try { return this.lmz.callContext.originAuth?.claims as AuthClaims | undefined; } catch { return undefined; }
  }
}

/** A queued build's report, and the ontology row its landing stored for `.dev`, when it stored one. */
interface Landed { report: BuildReport; row?: OntologyVersionRow }

/** The alarm that ends a turn's wait for `.dev`, by the id of the `build` call that waits. */
const installJobId = (call: string): string => `install:${call}`;

/** The level a `.dev` install answer is logged at: `error` for a hook that failed or a refusal,
 *  `warn` for a version another build replaced, and `info` for an install. */
function installLogLevel(answer: unknown): 'error' | 'warn' | 'info' {
  if (!(answer instanceof Error)) return 'info';
  return isOntologyStaleError(answer) ? 'warn' : 'error';
}

/** An install answer as its log line carries it. */
function installLogFields(answer: unknown): Record<string, unknown> {
  if (answer instanceof Error) return { error: answer };
  const { outcome, differs, refused } = answer as InstallOntologyVersionAnswer;
  return { outcome, differs, refused };
}

/**
 * Who a source commit names, from the claims it ran under. The author is the person whose
 * authority the write used, at an address built from their `profileId`: the display stamp a
 * write pins (ADR-013), on a domain that can never receive mail. The committer is the agent
 * when the agent made the write for them, and the person again for their own direct call. A
 * write with no claims is the platform's own and names Lumenize. A commit names both every time,
 * since git prefers the repo's own `user.name`, which the model's `git config` can set, over the
 * client's default.
 */
function commitIdentities(claims: AuthClaims | undefined): { author: GitIdentity; committer: GitIdentity } {
  if (!claims) return { author: GIT_AUTHOR, committer: GIT_AUTHOR };
  const person = { name: claims.profileId, email: `${claims.profileId}@profiles.lumenize.invalid` };
  const byAgent = (claims.act as { sub?: string } | undefined)?.sub === NEBULA_SUB;
  return { author: person, committer: byAgent ? { name: 'Lumenize', email: 'agent@lumenize.invalid' } : person };
}

/** The shape `#clientOrigin` reads off a call context. */
type CallContextLike = { callChain: Array<{ type?: string; bindingName: string; instanceName?: string }>; originAuth?: { claims?: unknown } };
