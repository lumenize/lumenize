/**
 * Star — singleton per star (e.g., instanceName = "acme.app.tenant-a")
 *
 * Owns a DAG tree for organizing resources and controlling access, and a
 * temporal resource store — both inside the composed
 * {@link Resources} plane (ADR-007 — composition, not reimplementation), which the
 * Galaxy composes the same way. The plane owns the op, the ontology it validates
 * against and the one version rule; the Star keeps only where its ontology comes from
 * (its parent Galaxy's current row for it, asked by fire-back).
 *
 * **Two doors.** `@mesh() get resources` returns the plane's request surface, whose
 * members derive the caller's own address and check each op; the Star has no per-op
 * entries of its own. `@mesh() get chats` opens a chat of the app's.
 *
 * **It runs the app's agent.** A post in a chat is answered by a turn of the agent's, which the Star
 * starts as the post commits, or by the one already in progress there (`agent-turn.ts`, `app-agent.ts`). Once a day it has the agent speak
 * first in the chats that have gone quiet, where the app asks for that (`quiet-chats.ts`).
 */

import { mesh } from '@lumenize/mesh';
import { debug } from '@lumenize/debug';
import { ScopedMeshDO } from '@lumenize/mesh';
import { getParserValidatorFacet, type ParserValidator } from '@lumenize/ts-runtime-parser-validator/runtime';
import { agentOfStar, APP_CHATS_NODE_ID, appOfStar, Resources } from '@lumenize/resources';
import type { Snapshot, OntologySource, ResourcesHost, ResourcesRequests, ResourcesResults, SyncPageFigures } from '@lumenize/resources';
import type { Galaxy } from './galaxy';
import { AgentTurns, type TurnParts } from './agent-turn';
import { APP_AGENT_TOOLS, AppAgentSources, appAgentLaterMessages, appAgentMessages, postsForAgent, type AppAgentHost, type AppAgentNode, type AppAgentResults } from './app-agent';
import { speakInQuietChats } from './quiet-chats';
import { chatsNodeOf, openChat, peopleIn } from './app-chats';
import type { ReadFile } from './attachments';
import { readScopeFile, removeScopeFiles } from './files';
import { modelLanes, type ModelLanes } from './model-call';
import { STEP_PARAMS } from './model-reply';
import { APP_AGENT_TOOL_ARGS_BUNDLE_ID } from './tool-args-constants';
import { APP_AGENT_TOOL_ARGS_VALIDATOR_MODULE } from './validator-seeds';

/** How long a turn may run: inside the 15 minutes `ctx.waitUntil` keeps a Durable Object for. */
const TURN_DEADLINE_MS = 840_000;

/** How long the model may send nothing before its call has failed. */
const MODEL_SILENT_MS = 60_000;

/** How long a turn waits for the answers to its first calls. */
const FIRST_CALLS_MS = 5_000;

/** The job in this Star's alarms that has the agent look for quiet chats. */
const DAILY_RUN_ID = 'quiet-chats';

/** The most rounds a turn may take. One that needs more is going in circles. */
const MAX_ROUNDS = 50;

export class Star extends ScopedMeshDO implements ResourcesHost, AppAgentNode {
  #resources!: Resources
  /** `protected`, so a test's Star can answer a call that waits. */
  protected turns!: AgentTurns<AppAgentHost>
  #sources!: AppAgentSources
  #toolArgs?: ParserValidator

  onStart() {
    // Construction is observable: `ctx.id.name`, since `onStart` runs before any identity is
    // stamped. A route that refuses a binding before routing proves itself by this never appearing.
    debug('nebula.Star.onStart').debug('started', { name: this.ctx.id.name })
    // Before the plane, which asks it for a Profile as it writes its first grants.
    this.#sources = new AppAgentSources({
      kv: this.ctx.storage.kv, lmz: () => this.lmz, app: appOfStar(this.ctx.id.name!), log: 'nebula.Star', waitMs: FIRST_CALLS_MS,
      answered: (chat, call, outcome) => this.turns.answered(chat, call, outcome),
    })
    this.#resources = new Resources(this.ctx, () => this.lmz, this.#ontologySource(), (mutations) => this.#takeUpPosts(mutations), {
      syncPage: () => this.syncPageFigures(), hostNode: chatsNodeOf(this.ctx.id.name!), profileIdOf: (sub) => this.#sources.invitedProfile(sub),
    })
    this.turns = new AgentTurns(this.turnParts())
    this.turns.resume()
  }

  // ─── The app's agent ───────────────────────────────────────────────

  /** How the agent's calls to a model leave the Worker. `protected`, so a test's Star can hand in a
   *  scripted model. */
  protected modelLanesFor(chat: string): ModelLanes {
    return modelLanes(this.env, `${this.lmz.instanceName}:${chat}`)
  }

  /** What the turns of this app's agent have of their own. `protected`, so a test's Star can add a tool. */
  protected turnParts(): TurnParts<AppAgentHost> {
    const plane = this.#resources
    const sources = this.#sources
    const agent = () => agentOfStar(this.lmz.instanceName!)
    // Read under this Star's own name, never one a file or the model gives.
    const fileBytes: ReadFile = (id, first) => readScopeFile(this.env.BLOBS, this.lmz.instanceName!, id, first)
    return {
      ctx: this.ctx, lmz: () => this.lmz, plane, log: 'nebula.Star', agent,
      // No person holds a grant on `chats` itself, so nobody in a chat reads what the agent looked up.
      roundsOn: APP_CHATS_NODE_ID,
      tools: APP_AGENT_TOOLS, host: { plane, sources, lmz: () => this.lmz, fileBytes }, toolArgs: () => this.#toolArgsFacet(),
      postsForAgent: (asked) => postsForAgent({ ...asked, plane, sources, agent: agent() }, {
        env: this.env, lanes: this.modelLanesFor(asked.chat), log: 'nebula.Star', about: { instanceName: this.lmz.instanceName, chat: asked.chat },
      }),
      firstMessages: (turn) => appAgentMessages({ ...turn, plane, sources, agent: agent(), fileBytes, draw: this.drawForSuggestion() }),
      laterMessages: (turn) => appAgentLaterMessages({ ...turn, plane, sources, agent: agent(), fileBytes }),
      // Every picture on a Star is a stored file. Only a Galaxy's Workspace keeps one by its `oid`.
      pictureBytes: (picture) => fileBytes((picture as { fileId: string }).fileId),
      // With two people in a chat, the words may say what the agent read for one of them, and until
      // a tool call follows them nothing tells them from the reply.
      sendsWords: (chat) => peopleIn(plane, chat).length === 1,
      model: (chat) => ({
        env: this.env, lanes: this.modelLanesFor(chat), silentMs: MODEL_SILENT_MS, params: STEP_PARAMS,
      }),
      maxRounds: MAX_ROUNDS, deadlineMs: TURN_DEADLINE_MS,
    }
  }

  /** A number from 0 up to 1, drawn for each reply. `protected`, so a test's Star can choose it. */
  protected drawForSuggestion(): number { return Math.random() }

  /** After each commit: a new post in one of the app's chats begins a turn, unless one that answers posts is
   *  in progress there. A page may create a post on any orgTree node its person may write, and one on a node that
   *  is no chat begins none. */
  #takeUpPosts(mutations: Map<string, Snapshot>): void {
    const nodes = new Set([...mutations.values()]
      .filter(({ meta }) => meta.typeName === '_ChatMessage' && !meta.deleted).map(({ meta }) => meta.nodeId));
    for (const nodeId of nodes) {
      try {
        if (!this.#isChat(nodeId)) continue;
        this.turns.start(nodeId);
        this.#runDaily();
      } catch (error) {
        debug('nebula.Star.turn').error('a post was not taken up', { instanceName: this.lmz.instanceName, chat: nodeId, error });
      }
    }
  }

  /** Have {@link dailyRun} run once a day from now on, at a minute this Star picks, so that the Stars
   *  of one app don't all call their Galaxy at once. Its id is fixed, so there is only ever one. */
  #runDaily(): void {
    if (this.svc.alarms.getSchedule(DAILY_RUN_ID)) return;
    const [minute, hour] = [Math.floor(Math.random() * 60), Math.floor(Math.random() * 24)];
    this.svc.alarms.schedule(`${minute} ${hour} * * *`, this.ctn<Star>().dailyRun(), { id: DAILY_RUN_ID });
  }

  /** Reached only from this Star's own alarm, so it carries no `@mesh()`. */
  async dailyRun(): Promise<void> {
    const star = this.lmz.instanceName!;
    await this.lmz.asAgentPrincipal(agentOfStar(star), () => speakInQuietChats({ star, plane: this.#resources, sources: this.#sources, turns: this.turns }));
  }

  #isChat(nodeId: string): boolean {
    return this.lmz.asAgentPrincipal(agentOfStar(this.lmz.instanceName!), () => {
      const node = this.#resources.doRead(nodeId)?.value as { parents: string[] } | undefined;
      return node?.parents.includes(APP_CHATS_NODE_ID) ?? false;
    });
  }

  #toolArgsFacet(): ParserValidator {
    return this.#toolArgs ??= getParserValidatorFacet(this.ctx, this.env.LOADER, APP_AGENT_TOOL_ARGS_BUNDLE_ID, () => APP_AGENT_TOOL_ARGS_VALIDATOR_MODULE);
  }

  /**
   * Where the answers to the agent's own calls land. No `@mesh()`, as {@link resourcesResults} has
   * none and for its reason: a page that could call `onFiles` would choose what the agent is told.
   */
  get agentResults(): AppAgentResults {
    return this.#sources.results
  }

  /**
   * The figures a batch's pages use here where they differ from the plane's own, read at each
   * page: none on a running system. The baseline test app's Star answers smaller ones, so a test
   * can end a page on a handful of rows.
   */
  protected syncPageFigures(): SyncPageFigures | undefined {
    return undefined
  }

  /** Before a teardown wipes this Star, remove the files stored under its scope (`files.ts`). */
  protected override async beforeScopeTeardown(): Promise<void> {
    await removeScopeFiles(this.env.BLOBS, this.lmz.instanceName!);
  }

  /**
   * The Star's ontology source: its parent Galaxy's CURRENT row for this Star, asked by a call
   * whose answer lands at `resourcesResults.onOntologyPulled`, so `current()` answers `null` and
   * the op is told `checking`. The call rides the asking op's context — an upward call every
   * member has passage for — and asks for CURRENT, never for the version the op pinned: a Star
   * serves the version its Galaxy chooses for it (ADR-024), so a tab on an older bundle is told to
   * refresh rather than installed back onto.
   *
   * The `.dev` Star keys its validator bundle on its own name, and the Galaxy's other Stars share
   * one per version, keyed on the Galaxy. The `.dev` Star's row comes from a build that runs code a
   * chat collaborator can shape, a root `postcss.config.*` or a Tailwind `@plugin` module, so no
   * bundle it cached may ever be the one a tenant loads under the same version.
   */
  #ontologySource(): OntologySource {
    return {
      current: () => {
        this.lmz.call('GALAXY', this.galaxyId,
          this.ctn<Galaxy>().getCurrentOntology(),
          this.ctn<Star>().resourcesResults.onOntologyPulled());
        return null
      },
      bundleId: (version) => this.lmz.instanceName === `${this.galaxyId}.dev`
        ? `${this.lmz.instanceName}/${version}`
        : `${this.galaxyId}/${version}`,
      // The Galaxy above, as its own system principal, hands a Star the row it just landed.
      installer: () => `system:${this.galaxyId}`,
    }
  }

  // ─── Helpers ───────────────────────────────────────────────────────

  /**
   * Universe-scoped galaxy identifier — the first two dot-segments of Star's
   * instanceName (e.g. `acme.app.tenant-a` → `acme.app`). Both segments
   * together form a globally unique galaxy address: the leading segment is
   * the universe, the second is the galaxy slug, and identical galaxy slugs
   * in different universes produce different identifiers. Used as the
   * Galaxy DO instance name AND as the prefix of a tenant Star's Worker Loader
   * `bundleId` (`<universe.galaxy>/<version>`); the `.dev` Star keys on its own name.
   *
   * `protected` (historically so a subclass could reach it; the `DevStar` subclass
   * is gone now, so it's effectively Star-internal). A pure accessor over
   * `instanceName`, not dev logic — leaving it `protected` adds no misusable surface.
   */
  protected get galaxyId(): string {
    return appOfStar(this.lmz.instanceName!);
  }

  /**
   * The one `@mesh()` door onto the resource plane — its request surface, whose members derive
   * the caller's own address and check each op themselves. A getter, so a chain reads
   * `ctn<Star>().resources.transaction(…)`, the spelling `client.resources.*` already uses.
   */
  @mesh() // any member with passage: each member behind the door checks itself
  get resources(): ResourcesRequests {
    return this.#resources.requests
  }

  /**
   * What a page calls to open a chat: `open(others)` answers the orgTree node of the chat of its
   * caller and the people named, created where there is none (`app-chats.ts`). A Galaxy and a
   * Universe have no such getter, so the call is refused there.
   */
  @mesh() // any member with passage: `open` puts its caller in the chat it answers
  get chats(): { open(others: string[]): string } {
    return {
      open: (others) => openChat(this.lmz, this.#resources, others),
    }
  }

  /**
   * The plane's response-leg surface — where a failed update's reaper, the node invite's facade
   * answer and this Star's ontology pull land. Deliberately NOT `@mesh()`: those answers arrive
   * locally or at the fire-back door, and neither checks for `@mesh()`. `@mesh()` would let any
   * caller with passage call `onOntologyPulled`, which checks no permission and installs whatever
   * row it is handed: a validator of their own, and an `onNewOntologyVersion` hook this Star runs
   * as its system principal.
   */
  get resourcesResults(): ResourcesResults {
    return this.#resources.results
  }
}
