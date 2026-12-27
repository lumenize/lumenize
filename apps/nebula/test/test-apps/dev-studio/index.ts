/**
 * Galaxy codegen test harness (the `dev-studio` vitest project — its name predates the
 * collapse of DevStudio into Galaxy). Galaxy `extends ScopedMeshDO` (a constructable SQLite
 * DO), so it runs under vitest-plugin — this project exercises the real node: the
 * `@cloudflare/computer` Workspace + host-side git (writeSource / commit / readSource)
 * and the build that lands a compiled row, which the derived `{u}.{g}.dev` star pulls on its
 * next op. Driven via `__executeOperation` envelopes (the
 * interim-dev-loop pattern) — no client/JWT infra.
 *
 * `DevStarOntologyProbe` is the `.dev` data-Star target with a single read hook so a
 * test can confirm the pull installed the compiled version.
 */
import { mesh } from '@lumenize/mesh';
import { Galaxy } from '../../../src/galaxy';
import { Later, asRan, everyPage, postsIn, type RanCall } from '../../../src/agent-turn';
import { MESSAGES_NODE_ID, CHAT_MESSAGE_ONTOLOGY_VERSION, type TurnSummary } from '../../../src/chat-constants';
import type { ModelLanes } from '../../../src/model-call';
import type { StoredRound } from '../../../src/model-reply';
import { TURN_SUMMARIES, roundsOf } from '../../../src/participants';
import { Star } from '../../../src/star';
export { Profile } from '@lumenize/mesh/auth/profile';
import { requireDominionHere } from '@lumenize/mesh';
import type { TransactionResult } from '@lumenize/resources';
import { TOOL_ARGS_BUNDLE_ID } from '../../../src/tool-args-constants';
import { TOOL_ARGS_VALIDATOR_MODULE } from '../../../src/validator-seeds';
import { wsPath } from '../../../src/build-report';
import type { BuildReport } from '../../../src/build-report';
import { fakeBuildJob } from '../fake-build';
import type { BuildFaults } from '../fake-build';
import { streamedReply, type ScriptedReply, type ScriptedRequest } from '../baseline/scripted-reply';
import { getParserValidatorFacet } from '@lumenize/ts-runtime-parser-validator/runtime';
import type { ParseResult } from '@lumenize/ts-runtime-parser-validator/runtime';

/** What came of one turn a probe ran. */
export interface RanTurn {
  /** The body of each request to the model, in order. */
  sent: Array<ScriptedRequest & { temperature: number }>;
  /** The turn's calls, in order, each with what it came to. */
  calls: RanCall[];
  reply: string;
  summary: TurnSummary;
}

/**
 * The GALAXY class under test: a Galaxy whose model answers from a script, and whose builds are faked.
 * It IS-A Galaxy, so the source-of-truth and compile-and-land tests run against it unchanged.
 */
export class GalaxyLoopProbe extends Galaxy {
  #script: ScriptedReply[] = [];
  #sent: RanTurn['sent'] = [];

  protected override modelLanesFor(): ModelLanes {
    return {
      ...super.modelLanesFor(), lane: 'binding',
      ai: {
        run: async (_model, body) => {
          this.#sent.push(structuredClone(body) as RanTurn['sent'][number]);
          const next = this.#script.shift();
          if (next === undefined) throw new Error('fake model script exhausted');
          return streamedReply(next, body as ScriptedRequest);
        },
      },
    };
  }

  /** What a Galaxy's own model calls are sent by, which {@link modelLanesFor} replaces here. */
  realLanesForTest(): ModelLanes { return super.modelLanesFor(); }

  /**
   * The BUILD SEAM, faked as the real job behaves where the Galaxy reads it (`fake-build.ts`):
   * no container exists under vitest-plugin, so the probe compiles in place, writes the row at
   * ROW_PATH and the `dist` it reports, through `workspaceFs()` — never `writeSource`, since
   * the mount does not git-commit. The landing decision and the landing above it then run
   * unchanged.
   */
  protected override async build(opts: { ontology?: { version: string } } = {}): Promise<BuildReport> {
    if (this.#boxFails !== undefined) throw new Error(this.#boxFails);
    return fakeBuildJob(this.workspaceFs(), opts, this.#buildFaults);
  }

  /**
   * A turn's build, with no install sent, so that no turn here waits for `.dev`. The baseline lane's
   * `install-answer.test.ts` drives the install.
   */
  override async buildForTurn(...given: Parameters<Galaxy['buildForTurn']>): Promise<BuildReport> {
    const outcome = await super.buildForTurn(...given);
    return outcome instanceof Later ? outcome.more.first as BuildReport : outcome;
  }

  #boxFails?: string;
  /** Have the box of every build after this fail to run, saying `why`. */
  failBoxForTest(why: string): void { this.#boxFails = why; }

  #buildFaults: BuildFaults = {};
  /** What the next builds do wrong, until set again. Ephemeral, as the fake is. */
  @mesh(requireDominionHere)
  setBuildFaultsForTest(faults: BuildFaults): void {
    this.#buildFaults = faults;
  }

  /** Post `text` in the chat as this probe's caller, let the turn that starts run against `script`, and
   *  answer what came of it once its reply is stored. */
  async runTurnForTest(text: string, script: ScriptedReply[]): Promise<RanTurn> {
    this.#script = [...script];
    this.#sent = [];
    const post = crypto.randomUUID();
    const written = await this.resources.transaction(CHAT_MESSAGE_ONTOLOGY_VERSION, {
      [post]: { op: 'create', typeName: '_ChatMessage', nodeId: MESSAGES_NODE_ID, value: { content: text } },
    }) as TransactionResult;
    if (!written.ok) throw new Error(`probe post failed: ${JSON.stringify(written.errors)}`);
    while (this.turns.idle().length === 0) await new Promise((resolve) => setTimeout(resolve, 5));
    const { plane } = this.turnParts();
    const reply = postsIn(plane, MESSAGES_NODE_ID).find(({ value }) => value.answers?.includes(post));
    if (!reply) throw new Error('the turn stored no reply');
    const rounds = everyPage(plane, roundsOf(reply.id)).map(({ value }) => value as unknown as StoredRound).sort((a, b) => a.index - b.index);
    const summary = everyPage(plane, TURN_SUMMARIES).map(({ value }) => value as unknown as TurnSummary).find(({ message }) => message === reply.id)!;
    return { sent: this.#sent, calls: rounds.flatMap(({ calls }) => calls.map(asRan)), reply: reply.value.content, summary };
  }

  // --- Chat-ontology facet hooks ---
  // These exercise the INSTALLED chat ontology exactly the way the composed data-plane's
  // provider does — through the protected `chatOntology()` accessor (the same
  // self-seeding install + loader mount), without needing a client.

  /** Parse a value through the INSTALLED chat ontology's facet, with the tool-args facet
   *  ALSO mounted in THIS DO first — a passing parse therefore proves no Worker-Loader
   *  bundleId cross-wiring (M2) on top of the ADR-006 embed-guard (SC3). */
  @mesh(requireDominionHere)
  async parseChatMessageForTest(typeName: string, value: unknown): Promise<ParseResult> {
    // If the chat bundleId collided with the tool-args id, the facet below would serve
    // THIS validator and a valid `TurnSummary` would fail to parse.
    getParserValidatorFacet(this.ctx, this.env.LOADER, TOOL_ARGS_BUNDLE_ID, () => TOOL_ARGS_VALIDATOR_MODULE);
    return this.chatOntology().facet.parse(value, typeName);
  }

  /** The INSTALLED chat-ontology version (server-sourced) — for the wipe/re-init check. */
  @mesh(requireDominionHere)
  resourceOntologyVersionForTest(): string {
    return this.chatOntology().version;
  }

  /** The relationship metadata the `getOntology()` seam carries — exercises the REAL
   *  installed row, so dropping `relationships` from the accessor returns `undefined`
   *  here (red). */
  @mesh(requireDominionHere)
  resourceRelationshipsForTest(): unknown {
    return this.chatOntology().relationships;
  }

  /** Re-run onStart to simulate a DO restart / re-init (M3 wipe-recovery). */
  @mesh(requireDominionHere)
  async reInitForTest(): Promise<void> {
    await this.onStart();
  }

  /** The names of all that the tools of Studio's agent may call of this Galaxy. */
  toolHostKeysForTest(): string[] {
    return Object.keys(this.turnParts().host).sort();
  }

  /** Remove a Workspace file — e.g. `AGENTS.md`, so a turn runs on a Workspace without
   *  the Galaxy layer (the shape of a Galaxy seeded before the layer existed). */
  async removeFileForTest(path: string): Promise<void> {
    await this.workspaceFs().rm(wsPath(path));
  }
}

// The `.dev` data-Star target — a plain `Star` at a `{u}.{g}.dev` instance.
export class DevStarOntologyProbe extends Star {
  /** Test-only: the ontology version index (proves the pull installed). */
  @mesh(requireDominionHere)
  inspectOntologyIndex(): string[] {
    return this.ctx.storage.kv.get<string[]>('ontology:_index') ?? [];
  }
}

export default {
  fetch(): Response {
    return new Response('galaxy codegen test harness');
  },
};
