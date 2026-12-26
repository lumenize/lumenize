/**
 * Galaxy @mesh surface + resource facet (the `dev-studio` project — its name predates
 * the collapse of DevStudio into Galaxy).
 *
 * Two things, neither needing a client:
 *  1. **Frozen surface, in THREE tiers plus what the door hands back.** Every entry reachable
 *     on the Galaxy's whole prototype chain: the bare `@mesh()` door `resources` and the
 *     ontology read; the source entries, which are every `@mesh()`-decorated entry
 *     `LOOP_TOOL_ENTRIES` names, and `readCast`, at the CHAT FLOOR (`requireChatFloor`, the door
 *     creating a post passes); and nothing at dominion, a tier kept empty so an entry that gains
 *     `requireDominionHere` reds; the inherited `teardown` is `@rawRpc()`, on no tier. Past the door the plane's
 *     `requests` and `results` member lists are frozen, and so is `OrgTree`'s, which `requests`
 *     hands out as `orgTree` — past a gate nothing is checked, so a member added there is on the
 *     wire the moment it is written. The deleted initial-load cue (`warmPreview`) stays deleted
 *     on both ends.
 *  2. **Facet behavior on Galaxy:** the composed chat ontology's provider mounts +
 *     enforces the ADR-006 embed-guard (SC3), coexists with the tool-args facet in
 *     one DO without bundleId cross-wiring (M2), and survives an `onStart` re-init
 *     with an unchanged version (M3).
 */
import { describe, it, expect } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { isMeshCallable } from '@lumenize/mesh';
import { meshEntries } from '../mesh-surface';
import { Galaxy, requireChatFloor, LOOP_TOOL_ENTRIES } from '../../../src/galaxy';
import { NebulaClient } from '@lumenize/resources/client';
import { requireDominionHere } from '@lumenize/mesh';
import { CHAT_MESSAGE_ONTOLOGY_VERSION } from '../../../src/chat-constants';

// ─── driver — direct in-DO call ────────────────────────────────────────────
// These `*ForTest` methods are PURE (they read `this.ctx`/`this.env.LOADER`, no callContext, no
// cross-DO call), so run them directly in-DO to get the RETURN VALUE. Driving them through the mesh
// `__executeOperation` path is no longer usable here: it EARLY-ACKS (returns `{$ack}`) and runs the
// chain in a detached `waitUntil` task, so the result would travel via fire-back, unobservable from
// a bare envelope. The guard on the entry is not what these facet-behavior tests exercise (the
// three-tier *surface* is frozen statically above), so bypassing it is correct.
const uniqueGalaxyScope = () => `u${crypto.randomUUID().slice(0, 8)}.app`;
async function callGalaxy(instance: string, method: string, args: unknown[] = []) {
  const stub = (env as any).GALAXY.getByName(instance);
  return (runInDurableObject as any)(stub, (inst: any) => inst[method](...args));
}
/** Run `fn` inside a Galaxy and return what it returns. */
async function callGalaxyInDO<T>(instance: string, fn: (inst: unknown) => T): Promise<T> {
  return (runInDurableObject as any)((env as any).GALAXY.getByName(instance), fn);
}

type Tier = 'bare' | 'chat' | 'dominion';

/** The Galaxy's mesh entries of one guard tier, over its whole prototype chain. */
function meshMethods(tier: Tier): string[] {
  return meshEntries(Galaxy)
    .filter(({ guard }) => (guard === requireDominionHere ? 'dominion' : guard === requireChatFloor ? 'chat' : 'bare') === tier)
    .map(({ name }) => name);
}

/** Every name a surface object exposes, own and inherited, stopping before Object.prototype. */
function surfaceNames(surface: object): string[] {
  const seen = new Set<string>();
  for (let o: object | null = surface; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) {
    for (const n of Object.getOwnPropertyNames(o)) if (n !== 'constructor') seen.add(n);
  }
  return [...seen].sort();
}

describe('Galaxy @mesh surface freeze — three guard tiers, and what the door hands back', () => {
  // Freeze the bare surface: a resource method accidentally shipped with a guard LEAVES
  // this set (→ red); a source method accidentally shipped bare ENTERS it (→ red).
  it('bare @mesh surface == the resource + ontology-read surface, exactly', () => {
    expect(meshMethods('bare')).toEqual(
      [
        // The passage-gated read a Star's pull makes: every member of a descendant scope reaches
        // it, and only the `.dev` Star is answered a row.
        'getCurrentOntology',
        // The one door onto the resource plane — every op, the org tree and the node invite
        // behind it check themselves (chat participants are non-admin but DAG-granted).
        'resources',
      ].sort(),
    );
  });

  it('every `@mesh()`-decorated entry LOOP_TOOL_ENTRIES names sits at the CHAT FLOOR, and the turn-only entries and their result handlers have no `@mesh()` at all', () => {
    // Mutations: restore `requireDominionHere` on `writeSource` → it leaves the chat set → red;
    // decorate `invite` or `buildForTurn` with `@mesh()` → the undecorated list reds.
    const chat = meshMethods('chat');
    const callable = new Set(meshEntries(Galaxy).map(({ name }) => name));
    const named = [...new Set(Object.values(LOOP_TOOL_ENTRIES).flat())] as string[];
    expect(named.length).toBeGreaterThan(0); // the table is not empty (positive control)
    for (const entry of named.filter((name) => callable.has(name))) expect(chat).toContain(entry);
    // The exact chat-floor set: the table's decorated entries, and the ones no loop tool reaches:
    // `readCast`, which Studio's tab strip reads, and `buildNow`, a person's own build.
    expect(chat).toEqual(['buildNow', 'keepAttachment', 'readAttachment', 'readCast', 'readSource', 'writeSource']);
    // `invite` is on no wire: a loop tool calls it in-process, under the claims recorded on its turn's post, and a
    // client already has `resources.invite`, so a decorated entry would only be a second door.
    // Every other name in the list likewise: the loop calls each under the claims recorded on
    // the post its turn took up, and records the call on the turn's round, which a direct call
    // would not. A person builds through `buildNow`, whose answer reaches no round.
    expect(named.filter((name) => !callable.has(name))).toEqual([
      'readReference', 'buildForTurn', 'invite', 'setAgentProfile', 'runInTab', 'runGit', 'listFiles', 'grepFiles', 'removeReference',
      'readResource', 'queryResources', 'writeResources',
    ]);
    // Each exists, undecorated.
    for (const entry of named) expect(typeof (Galaxy.prototype as unknown as Record<string, unknown>)[entry], entry).toBe('function');
    // `onTabAnswer` and `onInstallAnswer`, the result handlers a turn's calls name, run at the
    // fire-back door and write on a turn's round as the agent, and `installAnswerOverdue` runs from
    // the Galaxy's own alarm. `onAgentProfileSet` posts to the chat. A request naming any of them
    // must be refused.
    // Mutation: decorate one with `@mesh()` → it joins the callable set → red.
    for (const name of ['onTabAnswer', 'onInstallAnswer', 'installAnswerOverdue', 'onAgentProfileSet']) {
      const handler = (Galaxy.prototype as unknown as Record<string, unknown>)[name];
      expect(typeof handler).toBe('function');
      expect(callable.has(name)).toBe(false);
      expect(isMeshCallable(handler as (...a: unknown[]) => unknown)).toBe(false);
    }
  });

  it('the DOMINION list holds only `resetToClaimed`', () => {
    // A source entry accidentally shipped with requireDominionHere ENTERS this set → red. The plane's
    // `resetDevData` calls the guard from behind the door, and `ScopedMeshDO.teardownScope` carries
    // `@rawRpc()`, never `@mesh()`, so the walk up the whole chain finds neither. `resetToClaimed`
    // is the test target's reset, which production's `GALAXY_RESET` refuses.
    expect(meshMethods('dominion')).toEqual(['resetToClaimed']);
  });

  it('what the door hands back is frozen: `requests`, `results`, and the `OrgTree` behind `requests.orgTree()`', async () => {
    // Past the gate nothing is checked, so every member here is wire-reachable (`requests`) or
    // reached by the node's own answers (`results`, behind an undecorated getter). Read off a live
    // Galaxy, since both are closures built per plane.
    const surfaces = await callGalaxyInDO(uniqueGalaxyScope(), (inst: any) => ({
      requests: surfaceNames(inst.resources),
      results: surfaceNames(inst.resourcesResults),
      orgTreeOwn: Object.getOwnPropertyNames(inst.resources.orgTree()),
      orgTreeMethods: Object.getOwnPropertyNames(Object.getPrototypeOf(inst.resources.orgTree()))
        .filter((n) => n !== 'constructor').sort(),
    }));
    // `installOntologyVersion` admits only the installer its source names, and the Galaxy's chat
    // source names none, so on this door it refuses every caller (`install-answer.test.ts`).
    expect(surfaces.requests).toEqual([
      'files', 'installOntologyVersion', 'invite', 'orgTree', 'queryCurrent', 'queryDeleted', 'queryLatest', 'querySnapshots',
      'read', 'resetDevData', 'subscribeCurrentSubscribers', 'sync', 'transaction', 'unsubscribeCurrentSubscribers',
    ]);
    expect(surfaces.results).toEqual([
      'onInviteResult', 'onOntologyPulled', 'onPushResult', 'onPushUndelivered',
    ]);
    // The OrgTree's own state is `#` fields only: a TypeScript-`private` field is an own property,
    // walked like any other, and would put the tree's cache on the wire.
    expect(surfaces.orgTreeOwn).toEqual([]);
    // Every public method is wire-reachable as `resources.orgTree().<name>`; each checks itself.
    expect(surfaces.orgTreeMethods).toEqual([
      'addEdge', 'checkPermission', 'deleteNode', 'ensureNode', 'evaluatePermissions', 'getEffectivePermission',
      'getNodeAncestors', 'getNodeDescendants', 'getState', 'grantsOf', 'nodesAtOrAbove', 'nodesAtOrBelow', 'relabelNode', 'removeEdge', 'renameNode',
      'reparentNode', 'requirePermission', 'revokePermission', 'setPermission', 'undeleteNode',
    ]);
  });

  it('warmPreview is gone on BOTH ends — the Galaxy and the NebulaClient prototypes', () => {
    // The initial-load cue did nothing the client had not already done (the iframe src is
    // set before connecting; dist serves from the Galaxy's VFS) and was refused silently
    // on every collaborator's load.
    expect((Galaxy.prototype as unknown as Record<string, unknown>).warmPreview).toBeUndefined();
    expect((NebulaClient.prototype as unknown as Record<string, unknown>).warmPreview).toBeUndefined();
  });

  it('the entry-reaching deps runCodegenTurn builds have EXACTLY the table\'s keys', async () => {
    // Mutation: add a dep the table does not list (or drop `build`) → red. The probe reads
    // `loopToolDeps()`, `runCodegenTurn`'s only source of tool deps (one call site), so the
    // literal list is the assertion — comparing against `Object.keys(LOOP_TOOL_ENTRIES)`
    // would compare the value with its own source.
    const keys = await callGalaxy(uniqueGalaxyScope(), 'loopToolDepKeysForTest') as string[];
    expect(keys).toEqual([
      'build', 'edit_file', 'git', 'grep', 'invite', 'keep_attachment', 'list_files', 'query_resources', 'read_attachment', 'read_file',
      'read_resource', 'remove_reference', 'run_in_tab', 'set_agent_profile', 'write_file', 'write_resources',
    ]);
  });

  it('onInviteResult is gone from the Galaxy, and `resourcesResults`, where it now lives, has no `@mesh()`', () => {
    // The invite's fire-back lands through `resourcesResults.onInviteResult`. A host forward,
    // decorated or not, would be a second route to that body; `@mesh()` on the getter would also
    // open `onOntologyPulled`, which installs whatever row it is handed.
    expect('onInviteResult' in Galaxy.prototype).toBe(false);
    const d = Object.getOwnPropertyDescriptor(Galaxy.prototype, 'resourcesResults')!;
    expect(typeof d.get).toBe('function'); // positive control: the fence exists, as a getter
    expect(isMeshCallable(d.get as (...a: unknown[]) => unknown)).toBe(false);
  });

  it('the mesh surface offers NO `chat` method at all — the commit IS the trigger', () => {
    // Since the Galaxy collapse, the committed human `_ChatMessage` triggers codegen; an invocable
    // `chat` husk — even bare-@mesh — would let a mere passage-holder run the loop with
    // no door (the DAG write check on that commit is the ONLY door). The runner
    // survives as the non-mesh `runTriggeredTurn`, unreachable remotely.
    const proto = Galaxy.prototype as unknown as Record<string, unknown>;
    expect(proto.chat).toBeUndefined();
    const runner = proto.runTriggeredTurn;
    expect(typeof runner).toBe('function');
    expect(isMeshCallable(runner as (...a: unknown[]) => unknown)).toBe(false);
  });
});

describe('the Galaxy\'s chat ontology (composed provider)', () => {
  const valid = {
    message: 'reply-1', model: 'test-model', rounds: 1, stop: 'complete', appliedPaths: [],
  };

  it('accepts a TurnSummary whose message is an id string (both facets mounted → no cross-wiring)', async () => {
    const g = uniqueGalaxyScope();
    const r = await callGalaxy(g, 'parseChatMessageForTest', ['TurnSummary', valid]);
    expect(r.valid).toBe(true);
  });

  it('rejects an embedded message with the ADR-006 by-id (embed) guard', async () => {
    const g = uniqueGalaxyScope();
    const embedded = { ...valid, message: { content: 'embedded not an id' } };
    const r = await callGalaxy(g, 'parseChatMessageForTest', ['TurnSummary', embedded]);
    expect(r.valid).toBe(false);
    const err = r.errors.find((e: { path: string }) => e.path === '$input.message');
    expect(err).toBeDefined();
    // The loud warning explains the by-id relationship contract (names field + target).
    expect(err.description).toMatch(/reference by id/i);
  });

  it('the getOntology() seam carries relationships (TurnSummary.message is to-one)', async () => {
    const g = uniqueGalaxyScope();
    const rels = await callGalaxy(g, 'resourceRelationshipsForTest') as
      Record<string, Record<string, { target: string; cardinality: string }>>;
    // Capable-of-failing: drop `relationships` from the provider closure → this is
    // `undefined` and the `.TurnSummary.message` access throws (red). subscribeCurrent field
    // validation has nothing to check without this.
    expect(rels.TurnSummary.message).toMatchObject({ target: '_ChatMessage', cardinality: 'one' });
  });

  it('M3: ontology version is the fixed constant and survives an onStart re-init', async () => {
    const g = uniqueGalaxyScope();
    expect(await callGalaxy(g, 'resourceOntologyVersionForTest')).toBe(CHAT_MESSAGE_ONTOLOGY_VERSION);
    await callGalaxy(g, 'reInitForTest');
    // Re-derivable from the platform constant — a write still validates, version unchanged.
    const r = await callGalaxy(g, 'parseChatMessageForTest', ['TurnSummary', valid]);
    expect(r.valid).toBe(true);
    expect(await callGalaxy(g, 'resourceOntologyVersionForTest')).toBe(CHAT_MESSAGE_ONTOLOGY_VERSION);
  });
});
