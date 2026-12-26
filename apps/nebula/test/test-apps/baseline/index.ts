/**
 * Baseline test-app for Nebula e2e tests
 *
 * Re-exports all DO classes for wrangler bindings, defines test subclasses
 * (StarTest, NebulaClientTest), and provides the Worker entrypoint.
 */

import { mesh, NEBULA_SUB, rawRpc, splitAddress, requireDominionHere } from '@lumenize/mesh';
import type { Continuation, RecordedClaims } from '@lumenize/mesh';
import { debug } from '@lumenize/debug';
import type { AuthClaims, InviteSummary } from '@lumenize/mesh/auth';
import type { ProfileChannelSnapshot } from '@lumenize/mesh/client';
import type { AuthFacade } from '@lumenize/mesh/auth/facade';

// Re-export DO classes and entrypoint for wrangler bindings
export {
  Universe,
  NebulaAuthFacade,
  PlatformHost,
  entrypoint as default,
} from '@lumenize/nebula';

// Re-export auth classes (defined in Mesh's auth layer, but wrangler needs them here)
export { AuthRegistry, AuthEmailSender } from '@lumenize/mesh/auth';
import { Profile, type ProfilePublicFields, type ProfileSnapshot } from '@lumenize/mesh/auth/profile';
import { Later, type CallAt, type ChatRecord, type Outcome } from '../../../src/agent-turn';
import { KV_ASKED, KV_MORE_PARTS, moreParts, type MoreParts } from './more-parts';
import type { ModelLanes } from '../../../src/model-call';

/** A profileId that forces `Profile`'s scoped-admin registry read to throw — the fail-closed probe. */
export const FAIL_CLOSED_PROFILE_ID = '__fail_closed_probe__';

/** How a call about a person's notes goes wrong, for {@link ProfileTest}. */
export type NotesFault = 'fails' | 'never answers a read' | 'writes and never answers' | 'two read before either writes';

/**
 * Test subclass of `Profile` (bound at `PROFILE`) — overrides the `lookupProfileScopes` seam to THROW
 * for {@link FAIL_CLOSED_PROFILE_ID}, so a scoped-admin write against that instance exercises the
 * fail-closed path (`#requireOwnerOrAdmin` must catch the throw and DENY). Otherwise transparent.
 */
export class ProfileTest extends Profile {
  /** Test-only: whether `read` never answers, as a Profile that restarts after it takes a call. */
  #silent = false;
  setSilentForTest(silent: boolean): void { this.#silent = silent; }
  #reads = 0;
  /** Test-only: how many times `read` was called since this Profile started. */
  readsForTest(): number { return this.#reads; }

  @mesh()
  override read(): ProfileSnapshot {
    this.#reads++;
    return this.#silent ? new Promise(() => {}) as never : super.read();
  }

  #refusesChanges = false;
  /** Test-only: have this Profile fail each change to its public fields. */
  refuseChangesForTest(): void { this.#refusesChanges = true; }

  @mesh()
  override async patchProfile(...args: Parameters<Profile['patchProfile']>): Promise<void> {
    if (this.#refusesChanges) throw new Error('injected profile failure (test)');
    return super.patchProfile(...args);
  }

  #notesFault?: NotesFault;
  #notesReads: Array<() => void> = [];
  #writesRefused = 0;
  /** Test-only: how each later call about the notes goes wrong, or right again with none named. */
  setNotesFaultForTest(fault?: NotesFault): void { this.#notesFault = fault; }
  /** Test-only: how many writes of notes found another's write in the way. */
  notesRefusedForTest(): number { return this.#writesRefused; }

  @mesh()
  override async readPrivateNotes(): ReturnType<Profile['readPrivateNotes']> {
    if (this.#notesFault === 'fails') throw new Error('injected notes failure (test)');
    if (this.#notesFault === 'never answers a read') await new Promise(() => {});
    const notes = await super.readPrivateNotes();
    if (this.#notesFault === 'two read before either writes') {
      await new Promise<void>((resolve) => {
        this.#notesReads.push(resolve);
        if (this.#notesReads.length === 2) for (const go of this.#notesReads.splice(0)) go();
      });
    }
    return notes;
  }

  @mesh()
  override async writePrivateNotes(...args: Parameters<Profile['writePrivateNotes']>): ReturnType<Profile['writePrivateNotes']> {
    const answer = await super.writePrivateNotes(...args);
    if (!answer.written) this.#writesRefused++;
    if (this.#notesFault === 'writes and never answers') {
      debug('nebula.ProfileTest.notes').info('written, and never answered');
      await new Promise(() => {});
    }
    return answer;
  }

  protected override async lookupProfileScopes(profileId: string): Promise<string[]> {
    if (profileId === FAIL_CLOSED_PROFILE_ID) throw new Error('injected registry failure (test)');
    return super.lookupProfileScopes(profileId);
  }

  /** Test-only: the Profile of an agent whose app is named `*.explode` fails its reset, the failure
   *  the scope lifecycle hooks must log while the other targets still run. */
  @rawRpc()
  override async reset(fields?: ProfilePublicFields): Promise<void> {
    if (this.ctx.id.name?.endsWith('.explode')) throw new Error('injected reset failure (test)');
    await super.reset(fields);
  }

  /** Test-only: call `admitted` at `binding`/`target` on a FRESH chain this Profile starts,
   *  keeping the outcome. Driven in-DO through `runInDurableObject`, outside any mesh call. */
  callFreshChain(binding: string, target: string): void {
    this.ctx.storage.kv.delete('fresh_chain_outcome');
    const self = this.ctn() as any;
    this.lmz.call(binding, target, self.admitted(), self.recordFreshChainOutcome(), { newChain: true });
  }

  /** The handler: the value `admitted`, or the refusal's message. */
  recordFreshChainOutcome(result?: unknown): void {
    this.ctx.storage.kv.put('fresh_chain_outcome', result instanceof Error ? `Error: ${result.message}` : String(result));
  }
}

// Import classes needed for test subclasses
import {
  CHAT_NODE_ID, Star, Galaxy, StudioClient,
} from '@lumenize/nebula';
import { ABOUT_ID, ABOUT_NODE_ID, END_OF_TIME, InstallerRequiredError, NebulaClient, ORG_TREE_QUERY, storedHashOf } from '@lumenize/resources';
import { parse } from '@lumenize/structured-clone';
// The compile fn left the barrel with the Worker's compilers — a test Worker may
// still carry it (this app never deploys), imported from the leaf directly.
import { compileOntologyVersion } from '../../../src/ontology-compile';
import { PLATFORM_TYPES_DTS } from '../../../src/platform-types';
import { fakeBuildJob } from '../fake-build';
import type { BuildFaults } from '../fake-build';
import type { ResourcesRequests, ResourcesResults, SyncPageFigures } from '@lumenize/resources';
import type { NebulaClientConfig, OrgNodes, OrgNodeValue, PermissionTier, WireOperationDescriptor as OperationDescriptor, TransactionResult, Snapshot, OntologyVersionConfig, OntologyVersionRow, SubscriberRow, QuerySubscriberRow, PushMessage, SubscriberEntry, SubscriberRosterPayload, ResourceDenied } from '@lumenize/resources';
import type { StudioClientConfig, MessageSnapshot } from '@lumenize/nebula';
import { MESSAGES_NODE_ID, CHAT_MESSAGE_ONTOLOGY_VERSION, type TurnSummary } from '../../../src/chat-constants';
import type { BuildReport, BuildOutcome, LoopToolDeps, RoundStore } from '../../../src/codegen-loop';
import { runCodegenLoop, assembleCodegenPrompt } from '../../../src/codegen-loop';
import { ModelRefusedError } from '../../../src/model-stream';
import { TURN_ROW_KEY } from '../../../src/galaxy';
import { removeScopeFiles } from '../../../src/files';
import type { TurnRow } from '../../../src/galaxy';
import type { CertificateApi, CertificatePack, CertificateResult } from '../../../src/certificate';

/**
 * A Galaxy's fake certificate-packs API, registered by instance name: the test and the Durable
 * Object share one isolate in this lane, so the test reads `calls` directly. `https` stands in for
 * an `https` origin, which the local stack never has.
 */
export interface FakeCertificates {
  https: boolean;
  /** Every call in order — `order`, `order-returned`, `get:{id}`, `list`, `delete:{id}`. */
  calls: string[];
  packs: CertificatePack[];
  /** What an order answers; by default a pending pack, at once. */
  order?: () => Promise<CertificateResult>;
  /** What a poll answers; by default the pack, still pending. */
  get?: (packId: string) => Promise<CertificateResult>;
  /** Runs as the wake arrives, before the Galaxy handles it — where a test lands a deletion in the
   *  gap between the Registry's answer and the wake. The test and the Galaxy share one isolate. */
  onWake?: () => Promise<void>;
  listDelayMs?: number;
  failDelete?: boolean;
  orderWaitMs?: number;
}
export const certificateFakes = new Map<string, FakeCertificates>();

/** Test-only: the Galaxies, by scope, whose chat validator holds every parse this many ms. Set it
 *  before the Galaxy's first touch, which installs the validator; the test and the Galaxy share one
 *  isolate. */
export const heldGalaxyParses = new Map<string, number>();

// ============================================
// Test subclass: StarTest — adds callClient for mesh→client testing
// ============================================

/**
 * `row` with a validator whose `parseBatch` waits `ms` first — the seam that holds a transaction at
 * the validator's await, so a test can land a wipe inside it. The module is the generated one with
 * its class renamed and a subclass exported under the name the loader asks for.
 */
/** The folder a test's row says it was compiled from. The plane that installs these rows never
 *  reads `files`, so they only keep the row whole. */
function ontologyFiles(versionConfig: OntologyVersionConfig): Record<string, string> {
  return { 'types.d.ts': versionConfig.types, '_platform.d.ts': PLATFORM_TYPES_DTS };
}

function holdingParse(row: OntologyVersionRow, ms: number): OntologyVersionRow {
  const declaration = 'export class ParserValidator extends DurableObject';
  if (row.validatorBundle.split(declaration).length !== 2) throw new Error('the generated validator changed shape');
  const renamed = row.validatorBundle.replace(declaration, 'class HeldParserValidator extends DurableObject');
  return {
    ...row,
    validatorBundle: `${renamed}
export class ParserValidator extends HeldParserValidator {
  async parseBatch(items) { await new Promise((r) => setTimeout(r, ${ms})); return super.parseBatch(items); }
}
`,
  };
}

/** Set by {@link StarTest.refuseInstallForTest}. */
const KV_REFUSE_INSTALL = 'test:refuseInstall';
/** How many of the next batches {@link StarTest} refuses. A test writes it in the Star with
 *  `runInDurableObject`: no host of ours refuses a well-formed batch on demand. */
export const KV_REFUSE_BATCHES = 'test:refuseBatches';
/** The figures a batch's pages use at {@link StarTest}. A test writes them in the Star with
 *  `runInDurableObject`, so a page ends on a handful of rows: no running system does. */
export const KV_SYNC_PAGE = 'test:syncPage';

/** The Stars whose teardown is handed a bucket that refuses every `delete`, by name. */
export const failingFileBuckets = new Set<string>();

/** The Galaxies, by scope, that refuse every read a mesh node makes, as one that fails would. */
export const failingGalaxyReads = new Set<string>();

/** One thing the scripted model of an app's agent does: send a piece of its reasoning, of its text
 *  or a whole tool call, stay silent, wait until the test says, or refuse the request.
 *
 *  A real model names the post that each call is for, so this one adds it to `args` where the turn has
 *  one post to answer. A test that wants it left out there gives `args` as JSON text, which goes as it is. */
export type ModelStep =
  | { reasoning: string } | { text: string } | { tool: string; args: unknown }
  | { waitMs: number } | { hold: true } | { status: number };

/** What a script has Clef 2 do with one question: answer with the chance that the post is for the
 *  agent, wait until the test says and then answer it, or fail. */
export type ClefStep = number | { hold: number } | { status: number };

const KV_CLEF_SCRIPT = 'test:clefScript';
const KV_CLEF_ASKED = 'test:clefAsked:';
const KV_STAR_SCRIPT = 'test:starScript';
const KV_STAR_REQUEST = 'test:starRequest:';
const KV_STAR_TEMPERATURE = 'test:starTemperature:';
const KV_STAR_TOOLS = 'test:starTools';
const KV_STAR_DEADLINE = 'test:starDeadline';
const KV_TOOL_RUNS = 'test:toolRuns';
const KV_WAIT = 'test:wait';
const KV_KEEP_INVITES = 'test:keepInvites';
const KV_KEPT_INVITES = 'test:keptInvites';
const KV_HOLD_SETTINGS = 'test:holdSettings';
const KV_DRAWS = 'test:draws';
const KV_HOLD_ARGS = 'test:holdArgs';

/** The arguments of a tool as the model was sent it, and which of them it has to give. */
export interface OfferedTool { takes: string[]; needs: string[] }

/** What the Registry answered an invite, and the call that waits for it. */
export interface KeptInvite { chat: string; call: string; answer: InviteSummary }

export class StarTest extends Star {
  /** What each held step or tool waits on. In memory, so a restart ends the wait and what it held. */
  #held: Array<() => void> = [];
  #hold(): Promise<void> {
    debug('nebula.StarTest.hold').info('held', { instanceName: this.lmz.instanceName });
    return new Promise((resolve) => this.#held.push(resolve));
  }

  /** Test-only: what the model does with each of its next requests, one list to a request. */
  scriptModelForTest(...replies: ModelStep[][]): void { this.ctx.storage.kv.put(KV_STAR_SCRIPT, replies); }
  /** Test-only: what Clef 2 does with each of its next questions. With none left, a post is the agent's. */
  scriptClefForTest(...answers: ClefStep[]): void { this.ctx.storage.kv.put(KV_CLEF_SCRIPT, answers); }
  /** Test-only: the chat each question was about, as Clef 2 was sent it, oldest first. */
  clefAskedForTest(): string[] { return this.#sent<string>(KV_CLEF_ASKED); }
  releaseForTest(): void { for (const release of this.#held.splice(0)) release(); }

  #notesAsked = new Map<string, (answer: unknown) => void>();
  /** Test-only: read what this Star's agent noted on a Profile, or write it, on a chain that this Star
   *  starts under `claims`, as a turn does. A refusal is answered as `{ refused }`. */
  @rawRpc() // stamps the Star's name, as a mesh call does, for a Star that nothing has called yet
  notesForTest(profileId: string, claims: RecordedClaims, write?: Parameters<Profile['writePrivateNotes']>): Promise<unknown> {
    const id = crypto.randomUUID();
    const profile = this.ctn<Profile>();
    return new Promise((resolve) => {
      this.#notesAsked.set(id, resolve);
      this.lmz.actFor(claims, 'agent:in.a-test', () => {
        this.lmz.call('PROFILE', profileId, (write ? profile.writePrivateNotes(...write) : profile.readPrivateNotes()) as Continuation<unknown>,
          this.ctn<StarTest>().onNotesForTest(id));
      });
    });
  }
  onNotesForTest(id: string, answer?: unknown): void {
    this.#notesAsked.get(id)!(answer instanceof Error ? { refused: answer.message } : answer);
  }

  /** Test-only: hold the next check of a tool's arguments until {@link releaseForTest}. */
  holdArgsForTest(): void { this.ctx.storage.kv.put(KV_HOLD_ARGS, true); }
  setTurnDeadlineForTest(ms: number): void { this.ctx.storage.kv.put(KV_STAR_DEADLINE, ms); }
  /** Test-only: how long a turn waits for an answer that comes later. */
  setWaitForTest(ms: number): void {
    const { kv } = this.ctx.storage;
    kv.put(KV_WAIT, ms);
    for (const [key, record] of [...kv.list<ChatRecord>({ prefix: 'chat:' })]) {
      if (record.turn?.waiting) kv.put(key, { ...record, turn: { ...record.turn, waiting: { ...record.turn.waiting, waitMs: ms } } });
    }
  }

  /** Test-only: keep each answer to an invite from its turn until {@link deliverInviteForTest}. The
   *  invite itself is made. */
  keepInvitesForTest(): void { this.ctx.storage.kv.put(KV_KEEP_INVITES, true); }
  keptInvitesForTest(): KeptInvite[] { return this.ctx.storage.kv.get<KeptInvite[]>(KV_KEPT_INVITES) ?? []; }
  /** Test-only: hand the oldest kept answer to its turn, or `instead` in its place. */
  deliverInviteForTest(instead?: InviteSummary | Error): void {
    const [{ chat, call, answer }, ...rest] = this.keptInvitesForTest() as [KeptInvite, ...KeptInvite[]];
    this.ctx.storage.kv.put(KV_KEPT_INVITES, rest);
    super.agentResults.onInvited(chat, call, instead ?? answer);
  }
  /** Test-only: keep the next answer about the settings until {@link releaseForTest}. */
  holdSettingsForTest(): void { this.ctx.storage.kv.put(KV_HOLD_SETTINGS, true); }
  override get agentResults(): Star['agentResults'] {
    const results = super.agentResults;
    const { kv } = this.ctx.storage;
    return {
      ...results,
      onSettings: (wait, answer) => {
        if (!kv.delete(KV_HOLD_SETTINGS)) results.onSettings(wait, answer);
        else void this.#hold().then(() => results.onSettings(wait, answer));
      },
      ...(kv.get(KV_KEEP_INVITES) ? { onInvited: (chat, call, answer) => {
        kv.put(KV_KEPT_INVITES, [...this.keptInvitesForTest(), { chat, call, answer: answer as InviteSummary }]);
      } } : {}),
    };
  }

  /** Test-only: what each of the next draws comes to. With none left, no reply gets a suggestion. */
  scriptDrawsForTest(...draws: number[]): void { this.ctx.storage.kv.put(KV_DRAWS, draws); }
  protected override drawForSuggestion(): number {
    return this.#shift<number>(KV_DRAWS) ?? 0.999;
  }

  /** Test-only: the jobs in this Star's alarms, and when each is next due, in ms. */
  jobsForTest(): Array<{ id: string; due: number }> { return this.svc.alarms.getSchedules().map(({ id, time }) => ({ id, due: time * 1000 })); }
  /** Test-only: run each job that is due, as the runtime's alarm does. Answers their ids. */
  runDueJobsForTest(): Promise<string[]> { return this.svc.alarms.triggerAlarms(); }
  /** Test-only: the messages of each request the model was sent, oldest first. */
  modelRequestsForTest(): Array<Array<{ role: string; content: string }>> {
    return this.#sent(KV_STAR_REQUEST);
  }
  /** Test-only: the temperature of each request the model was sent, oldest first. */
  temperaturesForTest(): number[] { return this.#sent<number>(KV_STAR_TEMPERATURE); }
  /** Test-only: the arguments of each tool the model was last offered, by the tool's name. */
  toolsOfferedForTest(): Record<string, OfferedTool> { return this.ctx.storage.kv.get(KV_STAR_TOOLS) ?? {}; }

  /** The agent's own parts, but for the deadline and the wait a test sets, and one tool more, which
   *  counts its runs in storage and waits to be released: a restart during it leaves a call that
   *  took effect and has no outcome. */
  protected override turnParts(): ReturnType<Star['turnParts']> {
    const { kv } = this.ctx.storage;
    const own = super.turnParts();
    const parts = kv.get(KV_MORE_PARTS) ? { ...own, ...moreParts(own, kv, () => this.turns) } : own;
    const [read] = parts.tools;
    return {
      ...parts,
      get deadlineMs() { return kv.get<number>(KV_STAR_DEADLINE) ?? parts.deadlineMs; },
      toolArgs: () => {
        const validator = parts.toolArgs();
        if (!kv.delete(KV_HOLD_ARGS)) return validator;
        return { ...validator, parse: async (...given) => { await this.#hold(); return validator.parse(...given); } };
      },
      tools: [...parts.tools.map((tool): typeof tool => ({
        ...tool,
        run: (...given) => {
          const result = tool.run(...given);
          return result instanceof Later ? new Later(kv.get<number>(KV_WAIT) ?? result.waitMs, result.unanswered, result.more) : result;
        },
      })), {
        ...read!, line: 'Waiting for the test',
        definition: { ...read!.definition, function: { ...read!.definition.function, name: 'wait_for_test' } },
        run: async () => {
          kv.put(KV_TOOL_RUNS, this.toolRunsForTest() + 1);
          await this.#hold();
          return 'released';
        },
      }],
    };
  }
  /** Test-only: hand the turns what only some agents hand them, from the Star's next start. */
  giveMorePartsForTest(parts: MoreParts): void { this.ctx.storage.kv.put(KV_MORE_PARTS, parts); }
  /** Test-only: the call a tool of those sent off last. */
  askedForTest(): CallAt { return this.ctx.storage.kv.get<CallAt>(KV_ASKED)!; }
  /** Test-only: answer it, once with each of these, in one synchronous step. */
  answerForTest({ chat, call }: CallAt, ...outcomes: Outcome[]): void {
    for (const outcome of outcomes) this.turns.answered(chat, call, outcome);
  }
  waitsForTest({ chat, call }: CallAt): ReturnType<Star['turns']['waitsFor']> { return this.turns.waitsFor(chat, call); }
  waitAgainForTest({ chat, call }: CallAt): void { this.turns.waitAgain(chat, call); }
  /** Test-only: put a chat's record back as it was. */
  putChatRecordForTest(chat: string, record: ChatRecord): void { this.ctx.storage.kv.put(`chat:${chat}`, record); }
  toolRunsForTest(): number { return this.ctx.storage.kv.get<number>(KV_TOOL_RUNS) ?? 0; }

  /** Everything the models were sent, by the prefix it is kept under. */
  #sent<T>(prefix: string): T[] { return [...this.ctx.storage.kv.list<T>({ prefix })].map(([, sent]) => sent); }
  /** The next of what a test scripted, or `undefined` once there is none. */
  #shift<T>(script: string): T | undefined {
    const [step, ...rest] = this.ctx.storage.kv.get<T[]>(script) ?? [];
    this.ctx.storage.kv.put(script, rest);
    return step;
  }
  /** Keep what a model was sent, and answer what its script says to do next. */
  #next<T>(script: string, prefix: string, sent: unknown): T | undefined {
    this.#keepSent(prefix, sent);
    return this.#shift(script);
  }
  #keepSent(prefix: string, sent: unknown): void {
    this.ctx.storage.kv.put(`${prefix}${String(this.#sent(prefix).length).padStart(4, '0')}`, sent);
  }

  async #clef(state: string): Promise<Response> {
    const step = this.#next<ClefStep>(KV_CLEF_SCRIPT, KV_CLEF_ASKED, state) ?? 1;
    if (typeof step === 'object' && 'status' in step) return new Response('refused by the script', { status: step.status });
    if (typeof step === 'object') await this.#hold();
    const assistant = typeof step === 'object' ? step.hold : step;
    return Response.json({ model: 'clef-2', answers: { whom: { type: 'choice', probabilities: { assistant, people: 1 - assistant } } } });
  }

  /** The model, answered from the script as the service streams a reply: one event for each step,
   *  sent when the step comes. The call to it, its retries and its reader are the real ones. */
  protected override modelLanesFor(chat: string): ModelLanes {
    const run = async (model: string, body: unknown): Promise<Response> => {
      if (model.endsWith('/clef-2')) return this.#clef((body as { state: string }).state);
      const { messages, temperature } = body as { messages: unknown; temperature: number };
      this.#keepSent(KV_STAR_TEMPERATURE, temperature);
      const steps = this.#next<ModelStep[]>(KV_STAR_SCRIPT, KV_STAR_REQUEST, messages);
      const toAnswer = [...new Set([...JSON.stringify(messages).matchAll(/- the post `([^`]+)`/g)].map(([, id]) => id))];
      const named = toAnswer.length === 1 ? { post: toAnswer[0] } : {};
      const { tools = [] } = body as { tools?: Array<{ function: { name: string; parameters: { properties: object; required?: string[] } } }> };
      this.ctx.storage.kv.put(KV_STAR_TOOLS, Object.fromEntries(tools.map(({ function: { name, parameters } }) => [name, { takes: Object.keys(parameters.properties), needs: parameters.required ?? [] }])));
      if (!steps) return new Response('the script is over', { status: 400 });
      const refusal = steps.find((step) => 'status' in step);
      if (refusal) return new Response('refused by the script', { status: (refusal as { status: number }).status });
      const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
      const writer = writable.getWriter();
      const send = (event: object | '[DONE]') => writer.write(new TextEncoder().encode(`data: ${typeof event === 'string' ? event : JSON.stringify(event)}\n\n`));
      const delta = (part: object, finish_reason: string | null = null) => send({ choices: [{ index: 0, delta: part, finish_reason }] });
      const stream = async () => {
        let calls = 0;
        for (const step of steps) {
          if ('waitMs' in step) await new Promise((r) => setTimeout(r, step.waitMs));
          else if ('hold' in step) await this.#hold();
          else if ('reasoning' in step) await delta({ reasoning_content: step.reasoning });
          else if ('text' in step) await delta({ content: step.text });
          else if ('tool' in step) {
            const takesPost = tools.some(({ function: { name, parameters } }) => name === step.tool && 'post' in parameters.properties);
            const args = typeof step.args === 'string' ? step.args : JSON.stringify({ ...(takesPost ? named : {}), ...(step.args as object) });
            const index = calls++;
            await delta({ tool_calls: [{ index, id: `call-${crypto.randomUUID()}`, type: 'function', function: { name: step.tool, arguments: '' } }] });
            await delta({ tool_calls: [{ index, function: { arguments: args.slice(0, 5) } }] });
            await delta({ tool_calls: [{ index, function: { arguments: args.slice(5) } }] });
          }
        }
        await delta({}, calls > 0 ? 'tool_calls' : 'stop');
        await send('[DONE]');
        await writer.close();
      };
      stream().catch(() => { /* the reader gave up on the stream */ });
      return new Response(readable, { headers: { 'content-type': 'text/event-stream' } });
    };
    return {
      lane: 'binding', headers: { 'x-session-affinity': chat }, ai: { run },
      restFetch: () => Promise.reject(new Error('the scripted model takes the binding lane')),
    };
  }

  /** The figures {@link KV_SYNC_PAGE} holds, or none, and the plane's own serve. */
  protected override syncPageFigures(): SyncPageFigures | undefined {
    return this.ctx.storage.kv.get(KV_SYNC_PAGE);
  }

  @mesh()
  whoAmI(): string {
    return `You are ${this.lmz.callContext.originAuth!.sub}`;
  }

  /** Refuse the next `installOntologyVersion` call with the installer check's error, whoever makes it. */
  @mesh(requireDominionHere)
  refuseInstallForTest(): void {
    this.ctx.storage.kv.put(KV_REFUSE_INSTALL, true);
  }

  /** The Star's door, but for an install {@link refuseInstallForTest} asked to refuse, and for the
   *  batches `KV_REFUSE_BATCHES` counts. */
  @mesh() // any member with passage: each member behind the door checks itself
  override get resources(): ResourcesRequests {
    const requests = super.resources;
    const refuseInstall = this.ctx.storage.kv.get<boolean>(KV_REFUSE_INSTALL);
    const refuseBatches = this.ctx.storage.kv.get<number>(KV_REFUSE_BATCHES) ?? 0;
    if (!refuseInstall && refuseBatches === 0) return requests;
    return {
      ...requests,
      ...(refuseInstall ? {
        installOntologyVersion: async () => {
          this.ctx.storage.kv.delete(KV_REFUSE_INSTALL);
          throw new InstallerRequiredError();
        },
      } : {}),
      ...(refuseBatches > 0 ? {
        sync: () => {
          this.ctx.storage.kv.put(KV_REFUSE_BATCHES, refuseBatches - 1);
          throw new Error('batch refused for the test');
        },
      } : {}),
    };
  }

  /** Test-only: a call target that checks nothing past the passage step. */
  @mesh()
  admitted(): string {
    return 'admitted';
  }

  /** Test-only: call `admitted` at `binding`/`target` on a FRESH chain this node starts, keeping
   *  the outcome. Driven in-DO through `runInDurableObject`, outside any mesh call. */
  callFreshChain(binding: string, target: string): void {
    this.ctx.storage.kv.delete('fresh_chain_outcome');
    const self = this.ctn() as any;
    this.lmz.call(binding, target, self.admitted(), self.recordFreshChainOutcome(), { newChain: true });
  }

  /** The handler: the value `admitted`, or the refusal's message. */
  recordFreshChainOutcome(result?: unknown): void {
    this.ctx.storage.kv.put('fresh_chain_outcome', result instanceof Error ? `Error: ${result.message}` : String(result));
  }

  /**
   * Test-only (T-migration): seed the legacy TOFU key to an arbitrary (stale)
   * value so a test can prove the structural gate ignores it. The new
   * onBeforeCall never reads this key — it's inert dead data left in place.
   */
  @mesh(requireDominionHere)
  seedScopeKeyForTest(value: string): void {
    this.ctx.storage.kv.put('__nebula_universeGalaxyStarId', value);
  }

  /** Test-only: a Star named `*.explode` fails its teardown before it wipes anything — the
   *  failure the scope lifecycle hooks must log by name while the other targets still wipe. One
   *  named `*.slow` waits a second before it wipes, as a Galaxy waits on its certificate order.
   *  One named in {@link failingFileBuckets} removes its files from a bucket whose `delete` throws. */
  protected override async beforeScopeTeardown(): Promise<void> {
    if (this.lmz.instanceName?.endsWith('.explode')) throw new Error('injected teardown failure (test)');
    if (this.lmz.instanceName?.endsWith('.slow')) await new Promise((r) => setTimeout(r, 1000));
    if (!failingFileBuckets.has(this.lmz.instanceName ?? '')) return super.beforeScopeTeardown();
    const bucket = this.env.BLOBS;
    const refusing = { list: bucket.list.bind(bucket), delete: () => Promise.reject(new Error('the bucket refused the delete')) };
    await removeScopeFiles(refusing as unknown as R2Bucket, this.lmz.instanceName!);
  }

  /**
   * Test-only (T-local-skip): schedule a self-continuation via the mesh alarm
   * service. It is delivered through the *local* chain executor (not
   * executeEnvelope), so it must NOT run the passage step.
   */
  @mesh()
  scheduleSelfPing(): void {
    this.svc.alarms.schedule(1, (this.ctn() as any).selfPingHandler());
  }

  /** Test-only: the alarm-delivered self-continuation. No @mesh — runs locally. */
  selfPingHandler(): void {
    debug('nebula.test.Star.selfPing').debug('fired', { instanceName: this.lmz.instanceName });
  }

  @mesh(requireDominionHere)
  callClient(clientAddress: string, clientMethod: string, ...args: any[]): void {
    const ctn = this.ctn() as any;
    const { bindingName, instanceName } = splitAddress(clientAddress);
    this.lmz.call(
      bindingName,
      instanceName,
      ctn[clientMethod](...args),
      ctn.recordClientCallOutcome(),
      { onErrorOnly: true },
    );
  }

  /** Test-only: `callClient`, keeping a refusal so a test can match it by its message. */
  @mesh(requireDominionHere)
  callClientReporting(clientAddress: string, clientMethod: string, ...args: any[]): void {
    const ctn = this.ctn() as any;
    this.ctx.storage.kv.delete('client_call_outcome');
    const { bindingName, instanceName } = splitAddress(clientAddress);
    this.lmz.call(bindingName, instanceName, ctn[clientMethod](...args), ctn.recordClientCallOutcome());
  }

  /** The handler, at this node's fire-back door. The client's host node fires back a refusal's Error or the
   *  Client's answer, and this records refusals only. */
  recordClientCallOutcome(result?: unknown): void {
    if (result instanceof Error) this.ctx.storage.kv.put('client_call_outcome', result.message);
  }

  @mesh(requireDominionHere)
  clientCallOutcome(): string | undefined {
    return this.ctx.storage.kv.get<string>('client_call_outcome');
  }

  /** Test-only: have the connection of the tab at `clientAddress` closed from this Star, keeping a
   *  refusal for {@link clientCallOutcome}. The plane closes only a tab it sent to, so no product
   *  path sends the close a sibling Star's tab meets. */
  @mesh(requireDominionHere)
  closeClientForTest(clientAddress: string): void {
    this.ctx.storage.kv.delete('client_call_outcome');
    this.lmz.closeClient(splitAddress(clientAddress), (this.ctn() as any).recordClientCallOutcome());
  }

  /** Test-only: call a `NebulaAuthFacade` method on a FRESH chain, so no client's claims ride it —
   *  the shape no page can produce — keeping the outcome for {@link facadeCallOutcome}. */
  @mesh(requireDominionHere)
  callFacadeFreshChain(method: string, ...args: any[]): void {
    this.ctx.storage.kv.delete('facade_call_outcome');
    const facade = this.ctn<AuthFacade>() as any;
    this.lmz.call('AUTH_FACADE', undefined, facade[method](...args),
      (this.ctn() as any).recordFacadeCallOutcome(), { newChain: true });
  }

  /** The handler: an admission refusal answers inside the ack, so it runs here with the Error. */
  recordFacadeCallOutcome(result?: unknown): void {
    this.ctx.storage.kv.put('facade_call_outcome', result instanceof Error ? `error: ${result.message}` : 'ok');
  }

  @mesh(requireDominionHere)
  facadeCallOutcome(): string | undefined {
    return this.ctx.storage.kv.get<string>('facade_call_outcome');
  }

  /**
   * Test-only: dump the ontology-related KV keys so tests can verify the
   * single-row invariant (the lifecycle checks). Returns the ordered
   * `_index` plus the list of `ontology:<version>` rows actually present. A key whose name after
   * the prefix starts with `_` is the plane's bookkeeping, `_index` or the install record, not a row.
   */
  @mesh(requireDominionHere)
  inspectOntologyKv(): { index: string[]; rowVersions: string[] } {
    const index = this.ctx.storage.kv.get<string[]>('ontology:_index') ?? [];
    const rowVersions: string[] = [];
    for (const [key] of this.ctx.storage.kv.list({ prefix: 'ontology:' })) {
      if (key.startsWith('ontology:_')) continue;
      rowVersions.push(key.slice('ontology:'.length));
    }
    rowVersions.sort();
    return { index, rowVersions };
  }

  /**
   * Test-only (smoke/browser harness): compile an ontology version and hand it to this Star the
   * way its Galaxy's answer arrives — `resourcesResults.onOntologyPulled`, the path a production
   * install takes — so a test pins a Star's ontology without a Galaxy loop. An installed version
   * is skipped, exactly as a pulled row is. It takes SOURCE and compiles here, in the test Worker,
   * because the only alternative is a remote entry taking a compiled row — a caller handing a Star
   * a validator bundle from outside its Galaxy, which
   * the undecorated `resourcesResults` gate refuses. It is NOT an import limit: `ontology-compile.ts`
   * loads in plain Node, so the Node-side callers could compile. It does keep the compiler, which
   * is not browser-safe, out of the chromium lane's bundle (`test/chromium/ontology-admin.ts`).
   */
  @mesh(requireDominionHere)
  applyOntologyForTest(versionConfig: OntologyVersionConfig, holdParseMs?: number): void {
    const row = { ...compileOntologyVersion(versionConfig, PLATFORM_TYPES_DTS), files: ontologyFiles(versionConfig) };
    super.resourcesResults.onOntologyPulled(holdParseMs ? holdingParse(row, holdParseMs) : row);
  }

  /** The answers this Star's ontology asks got while held, in order; `undefined` when not holding. */
  #heldOntologyAnswers: unknown[] | undefined;

  /**
   * Test-only: hold the answers this Star's ontology asks get, or release the held ones in order.
   * While one ask's answer is outstanding, every op that mismatches should wait on it rather than
   * ask again, and only a held answer keeps it outstanding long enough to count. The answer is held
   * at this Star's fire-back door, so the Galaxy has already answered and logged the ask.
   */
  @mesh(requireDominionHere)
  holdOntologyAnswersForTest(hold: boolean): void {
    if (hold) { this.#heldOntologyAnswers ??= []; return; }
    const held = this.#heldOntologyAnswers ?? [];
    this.#heldOntologyAnswers = undefined;
    for (const answer of held) super.resourcesResults.onOntologyPulled(answer);
  }

  override get resourcesResults(): ResourcesResults {
    const results = super.resourcesResults;
    return {
      ...results,
      onOntologyPulled: (result?: unknown) => {
        if (this.#heldOntologyAnswers) this.#heldOntologyAnswers.push(result);
        else results.onOntologyPulled(result);
      },
    };
  }

  /** Hand `resourcesResults.onOntologyPulled` an answer that is not a row — the Galaxy's `null`
   *  (no row for this Star) or a delivered Error — the two shapes a real pull can come back as.
   *  Delivered directly, past any hold {@link holdOntologyAnswersForTest} keeps. */
  @mesh(requireDominionHere)
  deliverOntologyAnswerForTest(answer: 'null' | 'error'): void {
    super.resourcesResults.onOntologyPulled(answer === 'null' ? null : new Error('the pull failed'));
  }

  /** Re-run `onStart` — a re-initialized DO, whose plane rebuilds every cache from storage. */
  @mesh(requireDominionHere)
  reInitForTest(): void {
    this.onStart();
  }

  /**
   * Test-only: dump the resource rows of the `Subscriptions` table so tests can verify
   * idempotency and row content. PK-ordered. Admin-gated to avoid client tests leaking
   * the registry shape unintentionally.
   */
  @mesh(requireDominionHere)
  inspectSubscribers(): SubscriberRow[] {
    return this.ctx.storage.sql.exec<SubscriberRow>(
      `SELECT topic AS resourceId, clientAddress
       FROM Subscriptions WHERE kind = 'resource' ORDER BY topic, clientAddress`,
    ).toArray();
  }

  /** Test-only: dump the query rows — idempotency / single-row checks + content.
   *  PK-ordered. Admin-gated. */
  @mesh(requireDominionHere)
  inspectQuerySubscribers(): QuerySubscriberRow[] {
    return this.ctx.storage.sql.exec<QuerySubscriberRow>(
      `SELECT topic AS queryHash, query, clientAddress, sub, profileId, dominionOverHost
       FROM Subscriptions WHERE kind = 'query' ORDER BY topic, clientAddress`,
    ).toArray();
  }

  /** Test-only: the rows of the tabs holding the tree, each a query row of the tree's query. */
  @mesh(requireDominionHere)
  inspectTreeSubscribers(): Array<{ clientAddress: string }> {
    const rows = this.ctx.storage.sql.exec(
      `SELECT clientAddress FROM Subscriptions WHERE kind = 'query' AND topic = ? ORDER BY clientAddress`,
      storedHashOf('current', ORG_TREE_QUERY),
    ).toArray();
    return rows as unknown as Array<{ clientAddress: string }>;
  }

  /**
   * Test-only: delete every resource row, so a reconnect test can show that the client's
   * re-subscribe walk is what re-inserts them — a row that simply survived the socket would
   * otherwise hide a missing walk. Admin-gated.
   */
  @mesh(requireDominionHere)
  clearSubscribersForTest(): void {
    this.ctx.storage.sql.exec(`DELETE FROM Subscriptions WHERE kind = 'resource'`);
  }

  /**
   * Test-only: bench WS-leg baseline. Bounces a one-byte payload back to the
   * client via the same mesh-callback mechanism as transaction(); the bench
   * subtracts this round-trip from transaction latency to isolate in-Worker
   * cost from network round-trip.
   */
  @mesh()
  ping(): void {
    const origin = this.lmz.callContext.callChain[0];
    if (!origin?.instanceName) {
      throw new Error('ping requires a client origin with instanceName in callChain[0]');
    }
    this.lmz.call(origin.bindingName, origin.instanceName,
      (this.ctn() as any).handlePingResult(1), (this.ctn() as any).recordClientCallOutcome(), { onErrorOnly: true });
  }

  /**
   * Test-only (cold-start anatomy, 2026-07-22): the PURE mesh round-trip — returns
   * its argument straight back, touching neither the ontology nor the resources plane. The
   * 4-arg fire-back delivers the value to the client's `handleResult`. A COLD echo on
   * a fresh Star therefore isolates fresh-Star cold-wake (placement + onStart schema/
   * ROOT + onBeforeCall scope-check) from any data-plane operation —
   * the clean counterpart to `transaction`'s cold path.
   */
  @mesh()
  echo(value: unknown): unknown {
    return value;
  }

  /**
   * Test-only: spike handler for the ws.send flush experiment in
   * `tasks/gateway-hop-benchmark.md`. Forces a known-duration await on the
   * Star side; the host node's invocation is paused at
   * `await stub.__executeOperation(envelope)` for at least `delayMs`. The
   * spike test pairs this with a `BENCH_MARKER` frame emitted from the
   * host node's `onBeforeCallToMesh` hook (before that await) to measure
   * whether the marker reaches the client mid-invocation (~delayMs ahead
   * of the response) or coincident with it.
   *
   * Returns the delay value directly (rather than via mesh callback) so the
   * response arrives via the normal fire-back path. Wall-clock billing
   * is acceptable in this test-only handler.
   */
  @mesh()
  async delay(delayMs: number): Promise<number> {
    await new Promise((r) => setTimeout(r, delayMs));
    return delayMs;
  }

  /**
   * Test-only: returns the Cloudflare colo this Star DO is running in,
   * via the cdn-cgi/trace endpoint. Used by the cross-region bench
   * (the gateway-hop benchmark) to verify same-DC vs
   * cross-region placement empirically.
   *
   * Each first call costs one outbound HTTP fetch (~5–50 ms wall-clock);
   * subsequent calls return a cached value.
   */
  @mesh()
  async getColo(): Promise<string> {
    if (this.#cachedColo === undefined) {
      const res = await fetch('https://workers.cloudflare.com/cdn-cgi/trace');
      const text = await res.text();
      const match = text.match(/^colo=(.+)$/m);
      this.#cachedColo = match?.[1].trim() ?? 'unknown';
    }
    return this.#cachedColo;
  }

  #cachedColo?: string;

  // --- Dev-data lifecycle inspection (moved off the deleted DevStarTest).
  //     The plane's `resetDevData` refuses off `.dev` — these
  //     hooks run against a StarTest at a {u}.{g}.dev instance. ---

  /**
   * Test-only (P3 reset effect): post-reset SQL census. `snapshotCount` /
   * `nodeCount` confirm the wipe (Nodes re-seeds ROOT only → 1); `orphanCount`
   * proves no `Snapshots.nodeId → Nodes` FK orphans survive the wipe + re-init.
   */
  @mesh(requireDominionHere)
  inspectReset(): { snapshotCount: number; nodeCount: number; orphanCount: number } {
    const one = (sql: string): number =>
      (this.ctx.storage.sql.exec(sql).toArray()[0] as { c: number }).c;
    return {
      // The tree's nodes are snapshots too, counted apart: `snapshotCount` is every other resource's.
      snapshotCount: one(`SELECT COUNT(*) AS c FROM Snapshots WHERE typeName != '_OrgNode'`),
      nodeCount: one(`SELECT COUNT(*) AS c FROM Snapshots WHERE typeName = '_OrgNode' AND validTo = '9999-01-01T00:00:00.000Z'`),
      orphanCount: one(
        `SELECT COUNT(*) AS c FROM Snapshots s WHERE s.typeName != '_OrgNode' AND NOT EXISTS (
           SELECT 1 FROM Snapshots n WHERE n.resourceId = s.nodeId AND n.typeName = '_OrgNode' AND n.validTo = '9999-01-01T00:00:00.000Z')`,
      ),
    };
  }
}

// (DevStarTest deleted with the DevStar→Star collapse. The dev Star is now a
// StarTest at a {u}.{g}.dev instance; its lifecycle inspection hooks moved onto StarTest.)

// ============================================
// Test subclass: GalaxyTest — the GALAXY binding's class. IS-A Galaxy (ontology
// registry + chat data-plane + codegen seams), plus the protected data-plane seams
// exposed for tests that can't run the wrangler-dev-only `chat` codegen loop.
// ============================================

/** The keys the test Galaxy keeps its levers under, which a reset leaves. */
const KV_SCRIPT = 'test:chatScript';
const KV_SEEN_MESSAGES = 'test:seenMessages:';
const KV_SEEN_TOOLS = 'test:seenTools:';
const KV_MODEL_CALLS = 'test:modelCalls';
const KV_HOLD_MODEL_CALL = 'test:holdModelCall';
const KV_HOLD_BUILD = 'test:holdBuild';
const KV_BUILD_FAULTS = 'test:buildFaults';
const KV_STORE_FAULTS = 'test:storeFaults';
const KV_DEADLINE = 'test:deadline';
const KV_LAST_TAB_ANSWER = 'test:lastTabAnswer';
const KV_INSTALL_ANSWER = 'test:installAnswer';
const KV_LAST_INSTALL_ANSWER = 'test:lastInstallAnswer';
const KV_ABORT_BEFORE_INSTALL = 'test:abortBeforeInstall';
const KV_HOLD_ROUND_READ = 'test:holdRoundRead';
/** What a probe's model call throws to end an invocation between rounds. */
const PAUSED = 'paused between rounds (test)';

export class GalaxyTest extends Galaxy {
  /** Test-only: `nebula.GalaxyTest.committed` logs whether the agent may write at `chat`, as the
   *  Galaxy's own hearing of a commit returns and before anything awaits. */
  protected override onChatCommitted(mutations: Map<string, Snapshot>): void {
    super.onChatCommitted(mutations);
    debug('nebula.GalaxyTest.committed').debug('heard', {
      name: this.ctx.id.name, ids: [...mutations.keys()], agentHolds: this.grantsForTest(NEBULA_SUB).find(({ nodeId }) => nodeId === CHAT_NODE_ID)?.permission,
    });
  }

  @mesh()
  override get resources(): Galaxy['resources'] {
    if (failingGalaxyReads.has(this.lmz.instanceName!)) throw new Error('a Galaxy that fails, in a test');
    return super.resources;
  }

  /** What each model request since the last take recorded under `prefix`, oldest first, then cleared. */
  #takeSeen<T>(prefix: string): T[] {
    const kv = this.ctx.storage.kv;
    const entries = [...kv.list<T>({ prefix })];
    for (const [key] of entries) kv.delete(key);
    return entries.map(([, seen]) => seen);
  }

  /** Test-only: a call target that checks nothing past the passage step. */
  @mesh()
  admitted(): string {
    return 'admitted';
  }

  /** Test-only: call `admitted` at `binding`/`target` on a FRESH chain this node starts, keeping
   *  the outcome. Driven in-DO through `runInDurableObject`, outside any mesh call. */
  callFreshChain(binding: string, target: string): void {
    this.ctx.storage.kv.delete('fresh_chain_outcome');
    const self = this.ctn() as any;
    this.lmz.call(binding, target, self.admitted(), self.recordFreshChainOutcome(), { newChain: true });
  }

  /** The handler: the value `admitted`, or the refusal's message. */
  recordFreshChainOutcome(result?: unknown): void {
    this.ctx.storage.kv.put('fresh_chain_outcome', result instanceof Error ? `Error: ${result.message}` : String(result));
  }

  /** Test-only: the wake, after the fake's `onWake` has run. */
  @rawRpc()
  override async orderCertificate(operationId: string): Promise<void> {
    await certificateFakes.get(this.lmz.instanceName ?? '')?.onWake?.();
    return super.orderCertificate(operationId);
  }

  protected override ordersCertificates(): boolean {
    return certificateFakes.get(this.lmz.instanceName ?? '')?.https ?? super.ordersCertificates();
  }

  protected override certificateApi(): CertificateApi | undefined {
    const fake = certificateFakes.get(this.lmz.instanceName ?? '');
    if (!fake) return super.certificateApi();
    if (fake.orderWaitMs !== undefined) this.certificateOrderWaitMs = fake.orderWaitMs;
    return {
      order: async () => {
        fake.calls.push('order');
        const result = await (fake.order?.() ?? Promise.resolve<CertificateResult>({ ok: true, packId: 'p-ordered', status: 'pending_validation' }));
        fake.calls.push('order-returned');
        return result;
      },
      get: async (id) => {
        fake.calls.push(`get:${id}`);
        return fake.get?.(id) ?? { ok: true, packId: id, status: 'pending_validation' };
      },
      list: async () => {
        fake.calls.push('list');
        if (fake.listDelayMs) await new Promise((r) => setTimeout(r, fake.listDelayMs));
        return [...fake.packs];
      },
      delete: async (id) => {
        fake.calls.push(`delete:${id}`);
        if (fake.failDelete) throw new Error('injected delete failure (test)');
      },
    };
  }

  /** Test-only: a directed call from this Galaxy to a client, keeping a refusal by its message. */
  @mesh(requireDominionHere)
  callClientReporting(clientAddress: string, clientMethod: string, ...args: any[]): void {
    const ctn = this.ctn() as any;
    this.ctx.storage.kv.delete('client_call_outcome');
    const { bindingName, instanceName } = splitAddress(clientAddress);
    this.lmz.call(bindingName, instanceName, ctn[clientMethod](...args), ctn.recordClientCallOutcome());
  }

  /** The handler, at this node's fire-back door. The client's host node fires back a refusal's Error or the
   *  Client's answer, and this records refusals only. */
  recordClientCallOutcome(result?: unknown): void {
    if (result instanceof Error) this.ctx.storage.kv.put('client_call_outcome', result.message);
  }

  @mesh(requireDominionHere)
  clientCallOutcome(): string | undefined {
    return this.ctx.storage.kv.get<string>('client_call_outcome');
  }

  // Scripted chat support: a fake model script (per-round responses, consumed by the
  // shared `runModel` router — the loop's every round rides it) + an always-ok build, so the
  // trigger pipeline is drivable in-lane. A `{ __delayMs }`
  // entry sleeps then falls through — the lever for spanning a generation across
  // commits (the single-flight tests). A `{ __throws }` entry fails the call, as a transport does. The REAL container drive is the build-box /live
  // scenario; nothing here reaches ctx.container (absent under vitest-plugin anyway).
  //
  // The script, the build faults, the deadline, the holds and the write faults live in
  // `ctx.storage.kv`, which `ctx.abort()` leaves, so a test resets the Galaxy mid-turn and the
  // next run reads them. Only a held call's own wait is in memory, which a reset ends.
  /** Every model call this Galaxy has made, counted across resets. */
  #modelCalls(): number { return this.ctx.storage.kv.get<number>(KV_MODEL_CALLS) ?? 0; }
  /** The waits held calls and builds are parked on, each with the model call it holds, released
   *  by {@link releaseForTest}. */
  #held: Array<{ call?: number; release: () => void }> = [];
  protected override async runModel(_model: string, body: Record<string, unknown>): Promise<unknown> {
    const kv = this.ctx.storage.kv;
    const n = this.#modelCalls() + 1;
    kv.put(KV_MODEL_CALLS, n);
    if (Array.isArray(body.messages)) {
      const tools = Array.isArray(body.tools) ? body.tools as Array<{ function?: { name?: string } }> : [];
      const at = String(n).padStart(6, '0');
      kv.put(`${KV_SEEN_MESSAGES}${at}`, body.messages.map((m) => ({ ...(m as object) })));
      kv.put(`${KV_SEEN_TOOLS}${at}`, tools.map((t) => t.function?.name ?? '?'));
    }
    if (kv.get<number>(KV_HOLD_MODEL_CALL) === n) {
      debug('nebula.GalaxyTest.hold').info('model call held', { instanceName: this.lmz.instanceName, call: n });
      await new Promise<void>((resolve) => this.#held.push({ call: n, release: resolve }));
    }
    for (;;) {
      const script = kv.get<unknown[]>(KV_SCRIPT) ?? [];
      const next = script.shift();
      kv.put(KV_SCRIPT, script);
      if (next === undefined) throw new Error('GalaxyTest chat script exhausted');
      const delay = (next as { __delayMs?: number }).__delayMs;
      if (typeof delay === 'number') {
        await new Promise((r) => setTimeout(r, delay));
        continue;
      }
      const failure = (next as { __throws?: { refused: boolean; message: string } }).__throws;
      if (failure) throw failure.refused ? new ModelRefusedError(failure.message) : new Error(failure.message);
      return next;
    }
  }
  /** The build job, faked as the real one behaves where the Galaxy reads it (`fake-build.ts`),
   *  so the landing decision and the landing above it run unchanged. A held build waits here,
   *  as a long build would, until {@link releaseForTest}. */
  protected override async build(opts: { ontology?: { version: string } } = {}): Promise<BuildReport> {
    if (this.ctx.storage.kv.get<boolean>(KV_HOLD_BUILD)) {
      this.ctx.storage.kv.delete(KV_HOLD_BUILD);
      debug('nebula.GalaxyTest.hold').info('build held', { instanceName: this.lmz.instanceName });
      await new Promise<void>((resolve) => this.#held.push({ release: resolve }));
    }
    // Each build takes the first of the queued faults, and the last stays for every build after.
    const queue = this.ctx.storage.kv.get<BuildFaults[]>(KV_BUILD_FAULTS) ?? [{}];
    if (queue.length > 1) this.ctx.storage.kv.put(KV_BUILD_FAULTS, queue.slice(1));
    return fakeBuildJob(this.workspaceFs(), opts, queue[0]!);
  }

  /** What the next builds do wrong, until set again. A list is one entry per build, and its last
   *  entry holds for every build after, so one turn can build refused, then clean. */
  @mesh(requireDominionHere)
  setBuildFaultsForTest(faults: BuildFaults | BuildFaults[]): void {
    this.ctx.storage.kv.put(KV_BUILD_FAULTS, Array.isArray(faults) ? faults : [faults]);
  }

  /** Hold the model call this Galaxy makes `n`th, counted across resets, until released. */
  @mesh(requireDominionHere)
  holdModelCallForTest(n: number): void {
    this.ctx.storage.kv.put(KV_HOLD_MODEL_CALL, n);
  }

  /** Hold the next build until released. */
  @mesh(requireDominionHere)
  holdNextBuildForTest(): void {
    this.ctx.storage.kv.put(KV_HOLD_BUILD, true);
  }

  /** Release the held model call this Galaxy made `call`th, or every held call and build. */
  @mesh(requireDominionHere)
  releaseForTest(call?: number): void {
    const released = this.#held.filter((h) => call === undefined || h.call === call);
    this.#held = this.#held.filter((h) => !released.includes(h));
    for (const { release } of released) release();
  }

  /** How many model calls this Galaxy has made, across resets. */
  @mesh(requireDominionHere)
  modelCallsForTest(): number {
    return this.#modelCalls();
  }

  /** Make a round write or a blob read throw, until set again. */
  @mesh(requireDominionHere)
  setStoreFaultsForTest(faults: { roundWrite?: boolean; blobRead?: boolean }): void {
    this.ctx.storage.kv.put(KV_STORE_FAULTS, faults);
  }

  /** A turn's round store is what writes through here, so a round write fault fails each of them. */
  protected override writeAsAgent(ops: Record<string, OperationDescriptor>): Promise<TransactionResult> {
    if (this.ctx.storage.kv.get<{ roundWrite?: boolean }>(KV_STORE_FAULTS)?.roundWrite) {
      return Promise.reject(new Error('injected round write failure (test)'));
    }
    return super.writeAsAgent(ops);
  }

  protected override readBlob(oid: string): Promise<string> {
    if (this.ctx.storage.kv.get<{ blobRead?: boolean }>(KV_STORE_FAULTS)?.blobRead) {
      return Promise.reject(new Error('injected blob read failure (test)'));
    }
    return super.readBlob(oid);
  }

  /** The running turn's row, as stored. */
  @mesh(requireDominionHere)
  turnRowForTest(): ReturnType<Galaxy['turnRow']> {
    return this.turnRow();
  }

  /** Every tab answer, kept as its handler was called, so a test can deliver the last one again,
   *  as a repeated fire-back would. */
  override async onTabAnswer(...args: Parameters<Galaxy['onTabAnswer']>): Promise<void> {
    this.ctx.storage.kv.put(KV_LAST_TAB_ANSWER, args);
    return super.onTabAnswer(...args);
  }

  /** Deliver the last tab answer to its handler again. */
  @mesh(requireDominionHere)
  async replayTabAnswerForTest(): Promise<void> {
    const args = this.ctx.storage.kv.get<Parameters<Galaxy['onTabAnswer']>>(KV_LAST_TAB_ANSWER);
    if (!args) throw new Error('no tab has answered yet');
    await super.onTabAnswer(...args);
  }

  /** A `.dev` install answer, which a test can have dropped, as a lost fire-back leaves it, or held
   *  until {@link releaseForTest}. A dropped answer is kept as its handler was called, so a test can
   *  deliver it later. */
  override async onInstallAnswer(...args: Parameters<Galaxy['onInstallAnswer']>): Promise<void> {
    const kv = this.ctx.storage.kv;
    const mode = kv.get<'drop' | 'hold'>(KV_INSTALL_ANSWER);
    kv.delete(KV_INSTALL_ANSWER);
    const log = debug('nebula.GalaxyTest.hold');
    if (mode === 'drop') {
      kv.put(KV_LAST_INSTALL_ANSWER, args);
      log.info('install answer dropped', { instanceName: this.lmz.instanceName });
      return;
    }
    if (mode === 'hold') {
      log.info('install answer held', { instanceName: this.lmz.instanceName });
      await new Promise<void>((resolve) => this.#held.push({ release: resolve }));
    }
    return super.onInstallAnswer(...args);
  }

  /** What the next `.dev` install answer does: `drop`, or `hold` until {@link releaseForTest}. */
  @mesh(requireDominionHere)
  setInstallAnswerForTest(mode: 'drop' | 'hold'): void {
    this.ctx.storage.kv.put(KV_INSTALL_ANSWER, mode);
  }

  /** Deliver the install answer the last drop kept to its handler. */
  @mesh(requireDominionHere)
  async replayInstallAnswerForTest(): Promise<void> {
    const args = this.ctx.storage.kv.get<Parameters<Galaxy['onInstallAnswer']>>(KV_LAST_INSTALL_ANSWER);
    if (!args) throw new Error('no install answer has been dropped yet');
    await super.onInstallAnswer(...args);
  }

  /** The answer jobs of installs that have not fired or been cancelled, by id. */
  @mesh(requireDominionHere)
  installJobsForTest(): string[] {
    return this.svc.alarms.getSchedules().map((s) => s.id).filter((id) => id.startsWith('install:'));
  }

  /** Fire the earliest alarm job now, as its time coming would. It must be an install's answer job. */
  @mesh(requireDominionHere)
  async fireInstallJobForTest(): Promise<void> {
    const [first] = this.svc.alarms.getSchedules().sort((a, b) => a.time - b.time || (a.id < b.id ? -1 : 1));
    if (!first?.id.startsWith('install:')) throw new Error(`the earliest alarm job is not an install's: ${first?.id}`);
    await this.svc.alarms.triggerAlarms(1);
  }

  /** Reset this Galaxy, as an eviction would, once the next turn's build report is on its call and
   *  before its install is sent. */
  @mesh(requireDominionHere)
  abortBeforeInstallForTest(): void {
    this.ctx.storage.kv.put(KV_ABORT_BEFORE_INSTALL, true);
  }

  override async buildForTurn(opts: { preview?: boolean } = {}): Promise<BuildOutcome> {
    const outcome = await super.buildForTurn(opts);
    if (!outcome.install || !this.ctx.storage.kv.get<boolean>(KV_ABORT_BEFORE_INSTALL)) return outcome;
    return {
      ...outcome,
      install: () => {
        const kv = this.ctx.storage.kv;
        kv.delete(KV_ABORT_BEFORE_INSTALL);
        debug('nebula.GalaxyTest.hold').info('reset before the install was sent', { instanceName: this.lmz.instanceName });
        // The run's next read parks until the reset ends it, so it never goes on past the send.
        kv.put(KV_HOLD_ROUND_READ, 'read');
        // A macrotask first, so the report's write persists, as one does before a real eviction;
        // an abort in the same task drops it (`durable-objects.md` § *Persist before `ctx.abort()`*).
        setTimeout(() => this.ctx.abort('an eviction, in a test'), 0);
      },
    };
  }

  /** Hold the next read of a turn's rounds that reaches `at` until {@link releaseForTest}:
   *  `read` before the read, `interrupted` after it and before the run rebuilds the turn. */
  @mesh(requireDominionHere)
  holdRoundReadForTest(at: 'read' | 'interrupted'): void {
    this.ctx.storage.kv.put(KV_HOLD_ROUND_READ, at);
  }

  /** The round store, with the hold {@link holdRoundReadForTest} sets. Only the loop asks
   *  `interrupted`, so a hold there parks a run and never a result handler's write. */
  protected override roundStore(message: string): RoundStore {
    const store = super.roundStore(message);
    const hold = async (at: 'read' | 'interrupted'): Promise<void> => {
      const kv = this.ctx.storage.kv;
      if (kv.get<string>(KV_HOLD_ROUND_READ) !== at) return;
      kv.delete(KV_HOLD_ROUND_READ);
      debug('nebula.GalaxyTest.hold').info('round read held', { instanceName: this.lmz.instanceName, at });
      await new Promise<void>((resolve) => this.#held.push({ release: resolve }));
    };
    return {
      ...store,
      read: async () => { await hold('read'); return store.read(); },
      interrupted: async () => { await hold('interrupted'); return store.interrupted(); },
    };
  }

  /** Store a row naming `message`, for the post `post`, as a turn writes one. */
  @mesh(requireDominionHere)
  seedTurnRowForTest(message: string, post: MessageSnapshot): void {
    const initial = assembleCodegenPrompt({ systemBundles: ['sys'], userRequest: 'a seeded turn' });
    const row: TurnRow = { prompt: [initial.system, initial.user], messageSnapshot: post, message, shown: [], interrupted: [] };
    this.ctx.storage.kv.put(TURN_ROW_KEY, row);
  }

  /**
   * Run the loop over this Galaxy's own round store and blob store, with the scripted model and
   * the real tools under the claims of a post this caller writes: straight through, or as a fresh
   * invocation per round, each answering one model call and stopping at its next. A row naming
   * `message` stands in for the one a turn writes, since the store writes only for the turn a row
   * names, and goes when the run ends. No trigger is involved, so no commit follows, and a build's
   * install is not sent, since its answer would find no row to continue.
   */
  @mesh(requireDominionHere)
  async runOverStoreForTest(message: string, request: string, script: unknown[], perRound: boolean): Promise<{ stop: string; invocations: number; params: unknown[] }> {
    const post = await this.postAsCallerForTest(crypto.randomUUID(), request);
    this.ctx.storage.kv.put(KV_SCRIPT, script);
    const initial = assembleCodegenPrompt({ systemBundles: ['sys'], userRequest: request });
    const row: TurnRow = { prompt: [initial.system, initial.user], messageSnapshot: post, message, shown: [], interrupted: [] };
    this.ctx.storage.kv.put(TURN_ROW_KEY, row);
    const entries = this.loopToolDeps();
    const under = <T>(run: () => T): T => this.actUnder(post, run);
    const tools: LoopToolDeps = {
      read_file: (path, offset) => under(() => entries.read_file(path, offset)),
      write_file: (path, content) => under(() => entries.write_file(path, content)),
      edit_file: (path, anchor, replacement) => under(() => entries.edit_file(path, anchor, replacement)),
      build: (opts) => under(async () => ({ report: (await entries.build(opts)).report })),
      invite: (email, scopeAdmin) => under(() => entries.invite(email, scopeAdmin)),
      set_agent_profile: (change) => under(() => entries.set_agent_profile(change)),
      run_in_tab: (tab, code, at) => under(() => entries.run_in_tab(tab, code, at)),
      read_attachment: (id) => under(() => entries.read_attachment(id)),
      keep_attachment: (id, path) => under(() => entries.keep_attachment(id, path)),
      git: (args) => under(() => entries.git(args)),
      list_files: (path) => under(() => entries.list_files(path)),
      grep: (pattern, path, options) => under(() => entries.grep(pattern, path, options)),
      remove_reference: (name) => under(() => entries.remove_reference(name)),
      read_resource: (id) => under(() => entries.read_resource(id)),
      query_resources: (query) => under(() => entries.query_resources(query)),
      write_resources: (ops) => under(() => entries.write_resources(ops)),
    };
    const params: unknown[] = [];
    for (let invocations = 1; ; invocations++) {
      let answered = false;
      const result = await runCodegenLoop(initial, {
        rounds: this.roundStore(message),
        blobs: { write: (content) => this.writeBlob(content), read: (oid) => this.readBlob(oid) },
        callModel: async (messages, modelParams) => {
          if (perRound && answered) throw new Error(PAUSED);
          answered = true;
          params.push(modelParams);
          return this.callModel(messages, modelParams);
        },
        tools,
        validateToolArgs: async () => ({ ok: true }),
      });
      if (!(result.error instanceof Error && result.error.message === PAUSED)) {
        this.ctx.storage.kv.delete(TURN_ROW_KEY);
        return { stop: result.stop, invocations, params };
      }
    }
  }

  /** Hold the next message the agent commits, until the Galaxy is reset. */
  @mesh(requireDominionHere)
  holdNextAgentCommitForTest(): void { this.#holdCommit = true; }
  #holdCommit = false;

  protected override async commitAgentMessage(...args: Parameters<Galaxy['commitAgentMessage']>): Promise<void> {
    if (this.#holdCommit) {
      debug('nebula.GalaxyTest.commit').info('agent commit held', { instanceName: this.lmz.instanceName });
      await new Promise<never>(() => { /* the reset ends it */ });
    }
    return super.commitAgentMessage(...args);
  }

  /** The deadline a test set, read again after a reset, before `super.onStart()` wakes a turn
   *  whose run would read it. */
  override async onStart(): Promise<void> {
    const deadline = this.ctx.storage.kv.get<number>(KV_DEADLINE);
    if (deadline !== undefined) this.generationDeadlineMs = deadline;
    await super.onStart();
  }

  /** No script seeded → NO turn. Tests that post user Messages without a script assert on
   *  their own messages alone; until 2026-09-06 an unscripted turn threw script-exhausted
   *  and died silently, which those tests leaned on without saying so. A failed model call
   *  now commits an error reply (the controlled `error` stop), so the no-turn is explicit. */
  protected override async runTriggeredTurn(post: MessageSnapshot, message: string): Promise<void> {
    if (this.#probePosting) return;
    if ((this.ctx.storage.kv.get<unknown[]>(KV_SCRIPT) ?? []).length === 0) {
      debug('nebula.GalaxyTest.trigger').debug('no script seeded — the turn is a no-op', { userMessageId: post.id });
      return;
    }
    await super.runTriggeredTurn(post, message);
  }

  /** Set while a probe writes a post of its own, so the commit hook starts no turn on it. */
  #probePosting = false;

  /**
   * Put a person's post in the chat, at `id`, as this probe's caller, and answer the snapshot a
   * turn would take up. The probe is called by a real Client, so the post's record is the one the
   * server stamps from that Client's verified claims, which is what a turn then acts under. A post
   * already at `id` is taken as it stands.
   */
  protected async postAsCallerForTest(id: string, content: string): Promise<MessageSnapshot> {
    const existing = await Promise.resolve().then(() => this.resources.read(CHAT_MESSAGE_ONTOLOGY_VERSION, id)).catch(() => null);
    if (existing) return { id, validFrom: (existing as Snapshot).meta.validFrom };
    this.#probePosting = true;
    try {
      const written = await this.resources.transaction(CHAT_MESSAGE_ONTOLOGY_VERSION, {
        [id]: { op: 'create', typeName: '_ChatMessage', nodeId: MESSAGES_NODE_ID, value: { content } },
      }) as TransactionResult;
      if (!written.ok) throw new Error(`probe post failed: ${JSON.stringify(written.errors)}`);
      return { id, validFrom: written.validFrom };
    } finally {
      this.#probePosting = false;
    }
  }

  /** Run ONE real TRIGGERED turn against the scripted model (the whole pipeline:
   *  loop → commit → build-completion reload trigger).
   *  Drives `runTriggeredTurn` — the same runner the commit hook invokes. */
  @mesh(requireDominionHere)
  async chatScriptedForTest(userMessageId: string, message: string, script: unknown[]): Promise<void> {
    // The post is written first, as this caller, so the turn's tools run under the claims the
    // server recorded for it, as they do for any poster.
    const post = await this.postAsCallerForTest(userMessageId, message);
    this.ctx.storage.kv.put(KV_SCRIPT, script);
    await this.runTriggeredTurn(post, message);
  }

  /** Seed the fake-model script for turns the REAL commit hook will trigger (a
   *  `postUserMessage` commit fires `onChatCommitted` in the same isolate, so the
   *  seeded script is what its generation consumes). Ephemeral by design. */
  @mesh(requireDominionHere)
  seedChatScriptForTest(script: unknown[]): void {
    this.ctx.storage.kv.put(KV_SCRIPT, [...script]);
  }

  /** Send every model call to the alternate model at `effort`, or back to Studio's with none.
   *  `runModel`'s script does not cover that model, and its own calls are refused here. */
  @mesh(requireDominionHere)
  setAltModelEffortForTest(effort?: string): void {
    this.env.STUDIO_ALT_MODEL_EFFORT = effort ?? '';
  }
  protected override restFetch(): Promise<Response> {
    return Promise.resolve(new Response('no model is called here', { status: 400 }));
  }

  /** Whom the Workspace's newest commit names. */
  @mesh(requireDominionHere)
  async headCommitForTest(): Promise<{ oid: string; author: string; committer: string } | undefined> {
    const head = await this.headCommit();
    return head && { oid: head.oid, author: head.author.email, committer: head.committer.email };
  }

  /** The people's posts the Galaxy reads as still waiting for an answer. */
  @mesh(requireDominionHere)
  waitingPostsForTest(): string[] {
    return this.waitingPostIds();
  }

  /** Shorten the generation deadline, so a scripted hang is cut off within a test. */
  @mesh(requireDominionHere)
  setGenerationDeadlineForTest(ms: number): void {
    this.generationDeadlineMs = ms;
    this.ctx.storage.kv.put(KV_DEADLINE, ms);
  }

  /** The prompts the model saw since the last read (one `messages` array per model call),
   *  then cleared. */
  @mesh(requireDominionHere)
  takeSeenMessagesForTest(): unknown[][] {
    return this.#takeSeen<unknown[]>(KV_SEEN_MESSAGES);
  }

  /** The tool names each model call carried since the last read, then cleared. */
  @mesh(requireDominionHere)
  takeSeenToolNamesForTest(): string[][] {
    return this.#takeSeen<string[]>(KV_SEEN_TOOLS);
  }

  /** The row the chat-ontology source answers instead of the platform seed, when a test set one. */
  #sourceRow: OntologyVersionRow | undefined;
  protected override ontologySource(): OntologyVersionRow {
    const row = this.#sourceRow ?? super.ontologySource();
    // The name the object was addressed by, where none is stamped yet: `onStart` asks for the row.
    const holdMs = heldGalaxyParses.get(this.lmz.instanceName ?? this.ctx.id.name ?? '');
    return holdMs ? holdingParse(row, holdMs) : row;
  }

  /** Make the chat-ontology source answer `versionConfig`'s row — the way a newer platform seed
   *  would arrive — or the platform seed again when none is given. Nothing installs until an op
   *  finds its pinned version differs. */
  @mesh(requireDominionHere)
  setChatSourceForTest(versionConfig?: OntologyVersionConfig): void {
    this.#sourceRow = versionConfig ? { ...compileOntologyVersion(versionConfig, PLATFORM_TYPES_DTS), files: ontologyFiles(versionConfig) } : undefined;
  }

  /** Re-run `onStart` — a re-initialized DO, whose plane rebuilds every cache from storage. */
  @mesh(requireDominionHere)
  async reInitForTest(): Promise<void> {
    await this.onStart();
  }

  /** The installed chat ontology's version, read from the plane. */
  @mesh(requireDominionHere)
  installedChatVersionForTest(): string {
    return this.chatOntology().version;
  }

  /** Test-only: the address of every query subscriber row, so a test can assert a closed tab's
   *  row is still there when the code under test reads the rows. */
  @mesh(requireDominionHere)
  querySubscriberAddressesForTest(): string[] {
    return this.ctx.storage.sql.exec<{ clientAddress: string }>(
      `SELECT clientAddress FROM Subscriptions WHERE kind = 'query' ORDER BY clientAddress`,
    ).toArray().map((r) => r.clientAddress);
  }

  /** Test-only: copy one query subscriber's row under another address and `sub`, for a row no
   *  client of this lane can make: one held by another node's Client under a Galaxy member's `sub`. */
  @mesh(requireDominionHere)
  copyQuerySubscriberForTest(fromAddress: string, toAddress: string, toSub: string): number {
    this.ctx.storage.sql.exec(
      `INSERT INTO Subscriptions (kind, topic, clientAddress, sub, profileId, dominionOverHost, query, typeName, nodeId)
       SELECT kind, topic, ?, ?, profileId, dominionOverHost, query, typeName, nodeId
       FROM Subscriptions WHERE kind = 'query' AND clientAddress = ?`, toAddress, toSub, fromAddress,
    );
    // The rows copied, counted, since `rowsWritten` also counts each index entry the insert wrote.
    return this.ctx.storage.sql.exec<{ n: number }>(
      `SELECT COUNT(*) AS n FROM Subscriptions WHERE kind = 'query' AND clientAddress = ?`, toAddress,
    ).one().n;
  }

  /** Test-only: delete every query row — the reconnect test's server-side amnesia, so the
   *  client's re-subscribe walk is what restores fanout (without it the walk's absence would
   *  be invisible: rows would just still exist). */
  @mesh(requireDominionHere)
  clearQuerySubscribersForTest(): void {
    this.ctx.storage.sql.exec(`DELETE FROM Subscriptions WHERE kind = 'query'`);
  }

  /** Write `ops` as the agent, through the plane's own transaction, as a turn writes its rounds. */
  @mesh(requireDominionHere)
  writeAsAgentForTest(ops: Record<string, OperationDescriptor>): Promise<TransactionResult> {
    return this.writeAsAgent(ops);
  }

  /** Every stored snapshot of `resourceId`, oldest first, with who wrote it. The plane answers only
   *  a resource's current snapshot, so a test that needs an earlier one reads storage. */
  @mesh(requireDominionHere)
  snapshotRowsForTest(resourceId: string): Array<{ validFrom: string; validTo: string; nodeId: string; sub: string; value: unknown }> {
    return this.ctx.storage.sql.exec<{ validFrom: string; validTo: string; nodeId: string; recordedClaims: string; value: string }>(
      'SELECT validFrom, validTo, nodeId, recordedClaims, value FROM Snapshots WHERE resourceId = ? ORDER BY validFrom', resourceId,
    ).toArray().map((r) => ({
      validFrom: r.validFrom, validTo: r.validTo, nodeId: r.nodeId,
      sub: (JSON.parse(r.recordedClaims) as { sub: string }).sub, value: r.value,
    }));
  }

  /** The grants `sub` holds in this Galaxy's tree, by node id. */
  @mesh(requireDominionHere)
  grantsForTest(sub: string): Array<{ nodeId: string; permission: string }> {
    return this.ctx.storage.sql.exec<{ resourceId: string; value: string }>(
      `SELECT resourceId, value FROM Snapshots WHERE typeName = '_OrgNode' AND validTo = '9999-01-01T00:00:00.000Z' ORDER BY resourceId`,
    ).toArray().flatMap((r) => {
      const grants = (JSON.parse(r.value) as OrgNodeValue).grants;
      return Object.hasOwn(grants, sub) ? [{ nodeId: r.resourceId, permission: grants[sub]!.permission }] : [];
    });
  }

  /** The `state` of each `_InviteStatus` row at `nodeId`, read from storage. */
  @mesh(requireDominionHere)
  inviteStatesForTest(nodeId: string): string[] {
    return this.#inviteRowsForTest(nodeId).map((row) => row.state);
  }

  /** The `error` of each `_InviteStatus` row at `nodeId` that reads `submission-failed`. */
  @mesh(requireDominionHere)
  inviteFailuresForTest(nodeId: string): string[] {
    return this.#inviteRowsForTest(nodeId).filter((row) => row.state === 'submission-failed').map((row) => row.error ?? '');
  }

  #inviteRowsForTest(nodeId: string): Array<{ state: string; error?: string }> {
    return this.ctx.storage.sql.exec<{ value: string }>(
      `SELECT value FROM Snapshots WHERE typeName = '_InviteStatus' AND nodeId = ? AND validTo = ? AND deleted = 0`, nodeId, END_OF_TIME,
    ).toArray().map((r) => parse(r.value) as { state: string; error?: string });
  }

  /** The agent's `invite` tool, under this caller's own claims. */
  @mesh(requireDominionHere)
  inviteForTest(email: string): ReturnType<Galaxy['invite']> {
    return this.invite(email);
  }

  @mesh(requireDominionHere)
  writeBlobForTest(content: string): Promise<string> {
    return this.writeBlob(content);
  }

  @mesh(requireDominionHere)
  readBlobForTest(oid: string): Promise<string> {
    return this.readBlob(oid);
  }

  /** The row count of each of the Workspace's own tables, the `vfs_` ones `@cloudflare/computer` keeps its files and git store in. */
  @mesh(requireDominionHere)
  workspaceRowsForTest(): Record<string, number> {
    const tables = this.ctx.storage.sql.exec<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name GLOB 'vfs_*' ORDER BY name`,
    ).toArray().map((r) => r.name);
    return Object.fromEntries(tables.map((name) => [name,
      this.ctx.storage.sql.exec<{ n: number }>(`SELECT count(*) AS n FROM "${name}"`).one().n]));
  }

  /** Store a post of the agent's, written by the agent as itself whoever calls this, with
   *  `summary` where it is a turn's reply. */
  @mesh(requireDominionHere)
  async commitAgentForTest(messageId: string, content: string, answers: string[], summary?: Omit<TurnSummary, 'message'>): Promise<void> {
    await this.commitAgentMessage(messageId, content, answers, summary);
  }
}

// ============================================
// Test subclasses: NebulaClientTest and StudioClientTest — add @mesh methods + test initiators
// ============================================

// Guard for client-side methods
function requireAdminCaller(instance: NebulaClient) {
  const claims = instance.lmz.callContext.originAuth?.claims as unknown as AuthClaims;
  if (!claims?.access?.scopeAdmin) {
    throw new Error('Admin caller required');
  }
}

/**
 * The captures and initiators every test client carries, over whichever class the test builds:
 * `NebulaClient` for the Resources suites, which a generated app's client is, and `StudioClient`
 * for the files that post to chat.
 */
const withClientTestCaptures = <TBase extends new (...args: any[]) => NebulaClient>(Base: TBase) => class extends Base {
  // --- Result storage for test assertions ---
  lastResult: any = undefined;
  lastError: string | undefined = undefined;
  /** The delivered Error object itself (structured-clone reconstructs it as a plain
   *  Error with `name` + custom props preserved — `instanceof` does not survive).
   *  Lets a test assert the *typed* error that crossed the capability's delivery,
   *  e.g. distinct `NodeNotFoundError` vs `PermissionDeniedError` (review m6). */
  lastErrorObject: Error | undefined = undefined;
  callCompleted = false;
  lastEchoMessage: string | undefined = undefined;
  lastAdminEchoMessage: string | undefined = undefined;

  // --- applyResourceUpdate capture (separate from lastResult so multi-arg
  //     payload remains inspectable in subscribe tests) ---
  lastResourceUpdate: { resourceType: string; resourceId: string; snapshot: Snapshot | null } | undefined = undefined;
  /** The raw `result` of the latest resource update — a snapshot, the denied answer or `null` —
   *  so a test can assert one exactly, including keys the client drops. */
  lastResourceResult: Snapshot | ResourceDenied | null | undefined = undefined;
  resourceUpdateCount = 0;

  // --- handleProfileUpdate capture (the DEDICATED global-Profile channel — tasks/nebula-subscriber-lists.md).
  //     Separate from resourceUpdate so a dev-user `Profile` resource and a platform profile never share a
  //     counter. CUMULATIVE count. ---
  lastProfileUpdate: { profileId: string; snapshot: ProfileChannelSnapshot } | undefined = undefined;
  profileUpdateCount = 0;

  // --- the tree, which a tab holds as the query of its nodes ---
  /** The batch steps that changed the tree {@link holdTree} holds: a node moved in or out, or a
   *  node's value changed. CUMULATIVE until `resetResults`. */
  treeUpdateCount = 0;
  #treeHandle: ReturnType<NebulaClient['resources']['subscribeCurrent']> | undefined;

  /** Hold the tree's query, as a page's factory does at its start. Resolves once its first read
   *  is in. It resets nothing, so a count taken before it stands. */
  holdTree(): Promise<void> {
    if (!this.#treeHandle) {
      this.#treeHandle = this.resources.subscribeCurrent(ORG_TREE_QUERY);
      this.#treeHandle.onChange(() => { this.treeUpdateCount++; });
    }
    return this.#treeHandle.ready;
  }

  /** The tree this client holds, keyed by node id, or `undefined` before {@link holdTree}. */
  get tree(): OrgNodes | undefined {
    if (!this.#treeHandle) return undefined;
    const nodes: OrgNodes = {};
    for (const nodeId of this.#treeHandle.resourceIds ?? []) {
      const held = this._heldForTest(nodeId);
      if (held) nodes[nodeId] = { value: held.value as OrgNodeValue };
    }
    return nodes;
  }

  /** The messages this client was sent, in order. CUMULATIVE. */
  pushes: PushMessage[] = [];

  // --- handleQuerySubscribersUpdate capture (the STANDALONE subscriber-list roster channel —
  //     tasks/nebula-subscriber-lists.md). CUMULATIVE count. Server-integration tests assert on THIS
  //     override (raw push args); a factory test asserts the store landing. `roster` is undefined on the
  //     fail-closed Error push. ---
  lastQuerySubscribersUpdate: { queryHash: string; roster?: SubscriberEntry[]; error?: Error } | undefined = undefined;
  querySubscribersUpdateCount = 0;

  // --- handleStreamChunk capture (the transient progress stream). CUMULATIVE —
  //     count of chunks received; read `streamingProgress(id)` for the accumulated text. ---
  lastStreamChunk: { messageId: string; progress: string } | undefined = undefined;
  streamChunkCount = 0;
  /** The attribution the last chunk carried — the id of the USER message whose turn is streaming. */
  lastStreamReplyTo: string | undefined;
  /** Every push as it arrived: which handler, whose `originAuth.sub` rode it (none when the chain
   *  started fresh), and the call chain's binding names. CUMULATIVE — the identity probe's surface. */
  pushOrigins: Array<{ handler: string; originSub?: string; chain: string[] }> = [];

  /** Every refusal the one-way initiators below heard, in order. */
  callFailures: string[] = [];

  /** The result handler for a one-way initiator, sent `onErrorOnly`: keeps any refusal. */
  recordCallFailure(result?: unknown): void {
    if (result instanceof Error) this.callFailures.push(result.message);
  }

  // Handler for call results (no @mesh needed — local chain executor)
  handleResult(value: any): void {
    if (value instanceof Error) {
      this.lastError = value.message;
      this.lastErrorObject = value;
      this.lastResult = undefined;
    } else {
      this.lastResult = value;
      this.lastError = undefined;
    }
    this.callCompleted = true;
  }

  resetResults(): void {
    this.lastResult = undefined;
    this.lastError = undefined;
    this.lastErrorObject = undefined;
    this.callCompleted = false;
    this.lastResourceUpdate = undefined;
    this.lastResourceResult = undefined;
    this.resourceUpdateCount = 0;
    this.treeUpdateCount = 0;
  }

  // --- Mesh-callable methods (DOs call these through the client's host node) ---

  @mesh()
  echo(message: string): string {
    this.lastEchoMessage = message;
    return `Client echoed: ${message}`;
  }

  @mesh(requireAdminCaller)
  adminEcho(message: string): string {
    this.lastAdminEchoMessage = message;
    return `Admin client echoed: ${message}`;
  }

  // --- Test initiators (tests call these to trigger outbound mesh calls) ---
  // Uses this.lmz.call() with this.ctn<TargetType>().method(args) continuation pattern

  callStarWhoAmI(starInstanceName: string): void {
    this.resetResults();
    const remote = this.ctn<StarTest>().whoAmI();
    this.lmz.call('STAR', starInstanceName, remote, this.ctn().handleResult(remote));
  }

  /** Read the `_About` of a mesh node, which its `about` node lets anyone with passage read: a
   *  passage probe that writes nothing. */
  callReadAbout(binding: 'STAR' | 'GALAXY' | 'UNIVERSE', instanceName: string): void {
    this.resetResults();
    const remote = this.ctn<{ resources: ResourcesRequests }>().resources.read(undefined, ABOUT_ID);
    this.lmz.call(binding, instanceName, remote, this.ctn().handleResult(remote));
  }

  /** Update a mesh node's `_About` to `value` from the version the caller read: a dominion probe at a
   *  Galaxy or the Universe, where only an admin or a grant of `write` at `about` lands it. The
   *  tree's refusal is the result's `errors`, never a throw; passage's refusal is a throw. */
  callUpdateAbout(binding: 'GALAXY' | 'UNIVERSE', instanceName: string, ifUnchangedSince: string, value: Record<string, unknown>): void {
    this.resetResults();
    const remote = this.ctn<{ resources: ResourcesRequests }>().resources.transaction(undefined, {
      [ABOUT_ID]: { op: 'update', ifUnchangedSince, value },
    });
    this.lmz.call(binding, instanceName, remote, this.ctn().handleResult(remote));
  }

  /** Relabel a Star's `about` node: its dominion probe, which needs `write` there and no ontology.
   *  An update of a Star's `_About` would not do: a Star with no built app refuses it on its ontology
   *  before any permission check, so an admin and a member would get the same error. */
  callStarRelabelAbout(starInstanceName: string, label: string): void {
    this.resetResults();
    const remote = this.ctn<Star>().resources.orgTree().relabelNode(ABOUT_NODE_ID, label);
    this.lmz.call('STAR', starInstanceName, remote, this.ctn().handleResult(remote));
  }

  /** Drive the plane's `resetDevData` through a Star's `resources` door, so its two refusals can
   *  be exercised: a caller with no dominion, and a Star that is not `.dev`. */
  callStarResetDevData(starInstanceName: string): void {
    this.resetResults();
    const remote = this.ctn<Star>().resources.resetDevData();
    this.lmz.call('STAR', starInstanceName, remote, this.ctn().handleResult(remote));
  }

  callStarSeedScopeKey(starName: string, value: string): void {
    this.resetResults();
    const remote = this.ctn<StarTest>().seedScopeKeyForTest(value);
    this.lmz.call('STAR', starName, remote, this.ctn().handleResult(remote));
  }

  callStarScheduleSelfPing(starName: string): void {
    this.resetResults();
    const remote = this.ctn<StarTest>().scheduleSelfPing();
    this.lmz.call('STAR', starName, remote, this.ctn().handleResult(remote));
  }

  /** Reach `GalaxyTest.admitted`, which checks nothing past the passage step: a positive control
   *  for "this caller reaches that Galaxy" that reads no stored state. */
  callGalaxyAdmitted(instanceName: string): void {
    this.resetResults();
    const remote = this.ctn<GalaxyTest>().admitted();
    this.lmz.call('GALAXY', instanceName, remote, this.ctn().handleResult(remote));
  }

  // --- OrgTree test initiators ---

  callStarOrgTreeGetState(starName: string): void {
    this.resetResults();
    const remote = this.ctn<Star>().resources.orgTree().getState();
    this.lmz.call('STAR', starName, remote, this.ctn().handleResult(remote));
  }

  callStarEnsureNode(starName: string, parentId: string, slug: string, label: string): void {
    // The client mints the id, a v4 UUID, as a page does. Use `callStarEnsureNodeWithId` when a
    // test must control the id, to repeat a create or to name starting grants.
    this.callStarEnsureNodeWithId(starName, crypto.randomUUID(), parentId, slug, label);
  }

  /** What the last `ensureNode` resolved with: whether it created the node, and the node. */
  lastEnsured: { created: boolean; node: { value: OrgNodeValue } } | undefined = undefined;

  callStarEnsureNodeWithId(
    starName: string, nodeId: string, parentId: string, slug: string, label: string,
    grants?: Array<{ sub: string; permission: 'read' | 'write' | 'admin' }>,
  ): void {
    this.resetResults();
    this.lastEnsured = undefined;
    const remote = this.ctn<Star>().resources.orgTree().ensureNode(nodeId, parentId, slug, label, grants);
    this.lmz.call('STAR', starName, remote, this.ctn().handleEnsureNode(nodeId, remote));
  }

  /** Keeps the id this client minted as `lastResult`, as the tests read it, and the answer beside it. */
  handleEnsureNode(nodeId: string, value: any): void {
    this.handleResult(value instanceof Error ? value : nodeId);
    this.lastEnsured = value instanceof Error ? undefined : value;
  }

  /**
   * Test-only: fire `callAsync` at Star's `delay(delayMs)` with a short `timeoutMs`, so the RESULT
   * (arriving at ~delayMs) loses the race to `callAsync`'s timeout. Proves the `orgTree.*` mutation
   * path (which delegates to `callAsync`) rejects on a lost/slow RESULT instead of hanging — on
   * the timer-free client path, with NO engine-level timer to confound the rejection (m1). Returns the
   * `callAsync` Promise directly so a test can await/assert its rejection.
   */
  callAsyncStarDelay(starName: string, delayMs: number, timeoutMs: number): Promise<number> {
    return this.lmz.callAsync('STAR', starName, (this.ctn<Star>() as any).delay(delayMs), { timeoutMs });
  }

  callStarAddEdge(starName: string, parentId: string, childId: string): void {
    this.resetResults();
    const remote = this.ctn<Star>().resources.orgTree().addEdge(parentId, childId);
    this.lmz.call('STAR', starName, remote, this.ctn().handleResult(remote));
  }

  callStarRemoveEdge(starName: string, parentId: string, childId: string): void {
    this.resetResults();
    const remote = this.ctn<Star>().resources.orgTree().removeEdge(parentId, childId);
    this.lmz.call('STAR', starName, remote, this.ctn().handleResult(remote));
  }

  callStarReparentNode(starName: string, childId: string, oldParentId: string, newParentId: string): void {
    this.resetResults();
    const remote = this.ctn<Star>().resources.orgTree().reparentNode(childId, oldParentId, newParentId);
    this.lmz.call('STAR', starName, remote, this.ctn().handleResult(remote));
  }

  callStarDeleteNode(starName: string, nodeId: string): void {
    this.resetResults();
    const remote = this.ctn<Star>().resources.orgTree().deleteNode(nodeId);
    this.lmz.call('STAR', starName, remote, this.ctn().handleResult(remote));
  }

  callStarUndeleteNode(starName: string, nodeId: string): void {
    this.resetResults();
    const remote = this.ctn<Star>().resources.orgTree().undeleteNode(nodeId);
    this.lmz.call('STAR', starName, remote, this.ctn().handleResult(remote));
  }

  callStarRenameNode(starName: string, nodeId: string, newSlug: string): void {
    this.resetResults();
    const remote = this.ctn<Star>().resources.orgTree().renameNode(nodeId, newSlug);
    this.lmz.call('STAR', starName, remote, this.ctn().handleResult(remote));
  }

  callStarRelabelNode(starName: string, nodeId: string, newLabel: string): void {
    this.resetResults();
    const remote = this.ctn<Star>().resources.orgTree().relabelNode(nodeId, newLabel);
    this.lmz.call('STAR', starName, remote, this.ctn().handleResult(remote));
  }

  callStarSetPermission(starName: string, nodeId: string, targetSub: string, level: PermissionTier): void {
    this.resetResults();
    const remote = this.ctn<Star>().resources.orgTree().setPermission(nodeId, targetSub, level);
    this.lmz.call('STAR', starName, remote, this.ctn().handleResult(remote));
  }

  callStarRevokePermission(starName: string, nodeId: string, targetSub: string): void {
    this.resetResults();
    const remote = this.ctn<Star>().resources.orgTree().revokePermission(nodeId, targetSub);
    this.lmz.call('STAR', starName, remote, this.ctn().handleResult(remote));
  }

  callStarCheckPermission(starName: string, nodeId: string, tier: PermissionTier, targetSub?: string): void {
    this.resetResults();
    const remote = targetSub
      ? this.ctn<Star>().resources.orgTree().checkPermission(nodeId, tier, targetSub)
      : this.ctn<Star>().resources.orgTree().checkPermission(nodeId, tier);
    this.lmz.call('STAR', starName, remote, this.ctn().handleResult(remote));
  }

  /** Drive the non-throwing batch eval (explicit sub + stored
   *  hasDominionOverHost). Returns `{ allowed: Set, denied: Set }` — structured-clone
   *  preserves the Sets across the mesh. */
  callStarEvaluatePermissions(
    starName: string, nodeIds: string[], tier: PermissionTier, sub: string, hasDominionOverHost: boolean,
  ): void {
    this.resetResults();
    const remote = this.ctn<Star>().resources.orgTree().evaluatePermissions(nodeIds, tier, sub, hasDominionOverHost);
    this.lmz.call('STAR', starName, remote, this.ctn().handleResult(remote));
  }

  callStarGetEffectivePermission(starName: string, nodeId: string, targetSub?: string): void {
    this.resetResults();
    const remote = targetSub
      ? this.ctn<Star>().resources.orgTree().getEffectivePermission(nodeId, targetSub)
      : this.ctn<Star>().resources.orgTree().getEffectivePermission(nodeId);
    this.lmz.call('STAR', starName, remote, this.ctn().handleResult(remote));
  }

  callStarGetNodeAncestors(starName: string, nodeId: string): void {
    this.resetResults();
    const remote = this.ctn<Star>().resources.orgTree().getNodeAncestors(nodeId);
    this.lmz.call('STAR', starName, remote, this.ctn().handleResult(remote));
  }

  callStarGetNodeDescendants(starName: string, nodeId: string): void {
    this.resetResults();
    const remote = this.ctn<Star>().resources.orgTree().getNodeDescendants(nodeId);
    this.lmz.call('STAR', starName, remote, this.ctn().handleResult(remote));
  }

  // --- Resources test initiators (fire-and-forget — Star delivers result via callback) ---

  async callStarTransaction(
    starName: string,
    ontologyVersion: string,
    ops: Record<string, OperationDescriptor>,
  ): Promise<void> {
    this.resetResults();
    // Transactions now return via `callAsync`: a `TransactionResult` on success, an
    // `OntologyStaleError` as a VALUE on stale, or a rejection on infra error. Capture into the legacy
    // `lastResult` / `lastError` / `callCompleted` fields the `callStarTransaction` tests assert on.
    try {
      const result = await this.lmz.callAsync('STAR', starName,
        this.ctn<Star>().resources.transaction(ontologyVersion, ops));
      if (result instanceof Error) {
        this.lastErrorObject = result;
        this.lastError = result.message;
        this.lastResult = undefined;
      } else {
        this.lastResult = result;
        this.lastError = undefined;
      }
    } catch (err) {
      this.lastErrorObject = err instanceof Error ? err : new Error(String(err));
      this.lastError = this.lastErrorObject.message;
      this.lastResult = undefined;
    }
    this.callCompleted = true;
  }

  /** Test-only: in-flight `callAsync` count (the transient surface — proves the retired submit-gate
   *  lets concurrent independent-resource transactions run; a re-added serial gate would keep this 1). */
  getPendingAsyncCallCount(): number {
    return this.pendingAsyncCallCount();
  }

  async callStarRead(starName: string, ontologyVersion: string, resourceId: string): Promise<void> {
    this.resetResults();
    // Reads now return via `callAsync`; capture into the legacy `lastResult` /
    // `lastError` / `callCompleted` fields that the `callStarRead` tests assert on (via `waitForResult`).
    try {
      this.lastResult = await this.lmz.callAsync('STAR', starName,
        this.ctn<Star>().resources.read(ontologyVersion, resourceId));
      this.lastError = undefined;
    } catch (err) {
      this.lastErrorObject = err instanceof Error ? err : new Error(String(err));
      this.lastError = this.lastErrorObject.message;
      this.lastResult = undefined;
    }
    this.callCompleted = true;
  }

  callStarInspectSubscribers(starName: string): void {
    this.resetResults();
    const remote = this.ctn<StarTest>().inspectSubscribers();
    this.lmz.call('STAR', starName, remote, this.ctn().handleResult(remote));
  }

  /** Store a post of the agent's (result-handler form to await). */
  callGalaxyCommitAgent(scope: string, messageId: string, content: string, answers: string[], summary?: Omit<TurnSummary, 'message'>): void {
    this.resetResults();
    const remote = this.ctn<GalaxyTest>().commitAgentForTest(messageId, content, answers, summary);
    this.lmz.call('GALAXY', scope, remote, this.ctn().handleResult(remote));
  }

  callStarInspectQuerySubscribers(starName: string): void {
    this.resetResults();
    const remote = this.ctn<StarTest>().inspectQuerySubscribers();
    this.lmz.call('STAR', starName, remote, this.ctn().handleResult(remote));
  }

  callStarInspectTreeSubscribers(starName: string): void {
    this.resetResults();
    const remote = this.ctn<StarTest>().inspectTreeSubscribers();
    this.lmz.call('STAR', starName, remote, this.ctn().handleResult(remote));
  }

  /** One scripted TRIGGERED turn (fake model + always-ok build — the reload-trigger drive). */
  callGalaxyChatScripted(scope: string, message: string, script: unknown[], userMessageId = crypto.randomUUID()): void {
    this.resetResults();
    const remote = this.ctn<GalaxyTest>().chatScriptedForTest(userMessageId, message, script);
    this.lmz.call('GALAXY', scope, remote, this.ctn().handleResult(remote));
  }

  /** Read (and clear) the prompts the GALAXY's scripted model saw — `lastResult` holds them. */
  callGalaxyTakeSeenMessages(scope: string): void {
    this.resetResults();
    const remote = this.ctn<GalaxyTest>().takeSeenMessagesForTest();
    this.lmz.call('GALAXY', scope, remote, this.ctn().handleResult(remote));
  }

  /** Read (and clear) the tool names each model call carried — `lastResult` holds them. */
  callGalaxyTakeSeenToolNames(scope: string): void {
    this.resetResults();
    const remote = this.ctn<GalaxyTest>().takeSeenToolNamesForTest();
    this.lmz.call('GALAXY', scope, remote, this.ctn().handleResult(remote));
  }

  /** Clear the GALAXY's query rows (the reconnect test's server-side amnesia). */
  callGalaxyClearQuerySubscribers(scope: string): void {
    this.resetResults();
    const remote = this.ctn<GalaxyTest>().clearQuerySubscribersForTest();
    this.lmz.call('GALAXY', scope, remote, this.ctn().handleResult(remote));
  }

  /** Seed the fake-model script ahead of a REAL `postUserMessage` (the commit-hook
   *  trigger consumes it). Result-handler form so a test can await the seed landing. */
  callGalaxySeedChatScript(scope: string, script: unknown[]): void {
    this.resetResults();
    const remote = this.ctn<GalaxyTest>().seedChatScriptForTest(script);
    this.lmz.call('GALAXY', scope, remote, this.ctn().handleResult(remote));
  }

  callStarClearSubscribersForTest(starName: string): void {
    this.resetResults();
    const remote = this.ctn<StarTest>().clearSubscribersForTest();
    this.lmz.call('STAR', starName, remote, this.ctn().handleResult(remote));
  }

  // --- Resource result handlers (override base class) ---

  /** Every resource update the client applies is counted: a batch step makes one for each
   *  resource its batch names by id. */
  override applyResourceUpdate(resourceType: string, resourceId: string, result: Snapshot | ResourceDenied | null, from?: Parameters<NebulaClient['applyResourceUpdate']>[3]): void {
    super.applyResourceUpdate(resourceType, resourceId, result, from);
    this.resourceUpdateCount++;
    this.lastResourceResult = result;
    if (result !== null && 'deniedNodes' in result) {
      // A denied frame is not a snapshot: `lastResourceResult` carries it.
      this.lastResourceUpdate = undefined;
      this.lastError = undefined;
    } else {
      this.lastResourceUpdate = { resourceType, resourceId, snapshot: result };
      this.lastError = undefined;
    }
    this.callCompleted = true;
  }

  /** Capture pushes on the DEDICATED global-Profile channel (tasks/nebula-subscriber-lists.md). Delegates
   *  to base for pending-settle + the factory `#profileListener`, then records the latest snapshot + counts
   *  pushes. Kept SEPARATE from resourceUpdate so a dev-user `Profile` resource can't inflate this counter. */
  @mesh()
  override handleProfileUpdate(profileId: string, result: ProfileChannelSnapshot | Error): void {
    super.handleProfileUpdate(profileId, result);
    this.profileUpdateCount++;
    if (result instanceof Error) {
      this.lastError = result.message;
      this.lastErrorObject = result;
      this.lastProfileUpdate = undefined;
    } else {
      this.lastProfileUpdate = { profileId, snapshot: result };
      this.lastError = undefined;
    }
    this.callCompleted = true;
  }

  /** How many of the next messages to drop on arrival, as a send lost before delivery is. */
  dropPushes = 0;

  /** Capture each message, then hand it to the base, which starts a batch at its sender when the
   *  moment it names is later than the tab's. */
  @mesh()
  override handlePush(message: PushMessage): void {
    if (this.dropPushes > 0) { this.dropPushes--; return; }
    super.handlePush(message);
    this.recordPush('handlePush');
    this.pushes.push(message);
  }

  /** Capture roster pushes. Delegates to base so the roster still reaches its handle, then records
   *  the latest roster or error and counts pushes, the surface a test reads when its subscribe came
   *  from an initiator rather than a handle. */
  @mesh()
  override handleQuerySubscribersUpdate(queryHash: string, result: SubscriberRosterPayload | Error): void {
    super.handleQuerySubscribersUpdate(queryHash, result);
    this.recordPush('handleQuerySubscribersUpdate');
    this.querySubscribersUpdateCount++;
    this.lastQuerySubscribersUpdate = result instanceof Error
      ? { queryHash, error: result }
      : { queryHash, roster: result };
  }

  /** Capture transient progress chunks. Delegates to base so the ephemeral
   *  `#streamingMessages` accumulation + reconcile still run (assert via the public
   *  `streamingProgress(id)` getter); the counter proves a chunk reached this client. */
  @mesh()
  override handleStreamChunk(messageId: string, progress: string, replyTo?: string): void {
    super.handleStreamChunk(messageId, progress, replyTo);
    this.recordPush('handleStreamChunk');
    this.lastStreamReplyTo = replyTo;
    this.streamChunkCount++;
    this.lastStreamChunk = { messageId, progress };
  }

  /** Record a push as it arrives, for {@link pushOrigins}. */
  protected recordPush(handler: string): void {
    const cc = this.lmz.callContext;
    this.pushOrigins.push({ handler, originSub: cc.originAuth?.sub, chain: cc.callChain.map((n) => n.bindingName) });
  }

  // --- Galaxy test initiators ---

  /** Seed a Star with an ontology for a test — via the test subclass's
   *  `applyOntologyForTest` entry, which compiles server-side (a test Worker may carry
   *  the compiler; the deployed Worker never does) and hands the row to `resourcesResults.onOntologyPulled`,
   *  where a Galaxy's answer lands. This initiator exists so a test can pin a Star's ontology
   *  without a Galaxy loop, and goes through the test-app door rather than any production entry. */
  callStarInstallOntology(starName: string, versionConfig: OntologyVersionConfig): void {
    this.resetResults();
    const remote = this.ctn<StarTest>().applyOntologyForTest(versionConfig);
    this.lmz.call('STAR', starName, remote, this.ctn().handleResult(remote));
  }

  callGalaxyGetCurrentOntology(galaxyName: string): void {
    this.resetResults();
    const remote = this.ctn<Galaxy>().getCurrentOntology();
    this.lmz.call('GALAXY', galaxyName, remote, this.ctn().handleResult(remote));
  }

  callStarInspectOntologyKv(starName: string): void {
    this.resetResults();
    const remote = this.ctn<StarTest>().inspectOntologyKv();
    this.lmz.call('STAR', starName, remote, this.ctn().handleResult(remote));
  }

  // --- Dev-data lifecycle initiators (the .dev Star is the STAR binding at a
  //     {u}.{g}.dev instance — these inspect hooks live on StarTest, and the plane's
  //     `resetDevData` refuses off `.dev` at runtime). ---

  callStarInspectReset(starName: string): void {
    this.resetResults();
    const remote = this.ctn<StarTest>().inspectReset();
    this.lmz.call('STAR', starName, remote, this.ctn().handleResult(remote));
  }

};

/** The Resources suites' client: the class a generated app builds, plus the test captures. */
export class NebulaClientTest extends withClientTestCaptures(NebulaClient) {
  constructor(config: NebulaClientConfig) {
    super(config);
  }
}

/** The client for the files that post to chat: Studio's class, plus the captures. */
export class StudioClientTest extends withClientTestCaptures(StudioClient) {
  constructor(config: StudioClientConfig) {
    super(config);
  }
}
