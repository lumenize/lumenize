/**
 * Galaxy @mesh surface + resource facet (the `dev-studio` project — its name predates
 * the collapse of DevStudio into Galaxy).
 *
 * Two things, neither needing a client:
 *  1. **Frozen surface, in THREE tiers plus what the door hands back.** Every entry reachable
 *     on the Galaxy's whole prototype chain: the bare `@mesh()` door `resources` and the
 *     ontology read; the source entries and `readCast`, at the CHAT FLOOR (`requireChatFloor`, the
 *     door creating a post passes); and nothing at dominion, a tier kept empty so an entry that gains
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
import { Galaxy, requireChatFloor } from '../../../src/galaxy';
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

  // MUTATION: restore `requireDominionHere` on `writeSource` → it leaves the list.
  it('the CHAT FLOOR list holds what a person in the chat may do to the app by a call of their own', () => {
    expect(meshMethods('chat')).toEqual(['buildNow', 'keepAttachment', 'readAttachment', 'readCast', 'readSource', 'writeSource']);
  });

  // A tool is handed an object with these alone, so what its arguments say can call nothing else of the
  // Galaxy. MUTATION: hand the tools the Galaxy itself → the list is every method there is.
  it('the tools of a turn may call these methods and no others', async () => {
    expect(await callGalaxy(uniqueGalaxyScope(), 'toolHostKeysForTest')).toEqual([
      'buildForTurn', 'grepFiles', 'invite', 'keepAttachment', 'listFiles', 'queryResources', 'readAttachment', 'readBlob', 'readReference',
      'readResource', 'readSource', 'removeReference', 'requireChatFloor', 'runGit', 'runInTab', 'setAgentProfile', 'warmBuildBox', 'writeBlob',
      'writeResources', 'writeSource',
    ]);
  });

  // The first of these a turn alone calls, under the claims on the post its call is for, and it records the
  // call on a round, which a direct call would not. A person builds with `buildNow` and invites with
  // `resources.invite`. The rest are result handlers, the Galaxy's own alarm, and what stores the agent's
  // posts and starts its turns. MUTATION: decorate `buildForTurn` or `onTabAnswer` with `@mesh()` → it is callable.
  it.each([
    'readReference', 'buildForTurn', 'invite', 'setAgentProfile', 'runInTab', 'runGit', 'listFiles', 'grepFiles', 'removeReference',
    'readResource', 'queryResources', 'writeResources', 'writeBlob', 'readBlob',
    'onTabAnswer', 'onInstallAnswer', 'installAnswerOverdue', 'onAgentProfileSet',
    'onChatCommitted', 'turnParts', 'modelLanesFor',
  ])('no Client can call `%s`, which has no `@mesh()`', (name) => {
    const method = (Galaxy.prototype as unknown as Record<string, unknown>)[name];
    expect(typeof method).toBe('function');
    expect(meshEntries(Galaxy).map((entry) => entry.name)).not.toContain(name);
    expect(isMeshCallable(method as (...a: unknown[]) => unknown)).toBe(false);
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
      'files', 'heldName', 'installOntologyVersion', 'invite', 'orgTree', 'queryCurrent', 'queryDeleted', 'queryLatest', 'querySnapshots',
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

  it('onInviteResult is gone from the Galaxy, and `resourcesResults`, where it now lives, has no `@mesh()`', () => {
    // The invite's fire-back lands through `resourcesResults.onInviteResult`. A host forward,
    // decorated or not, would be a second route to that body; `@mesh()` on the getter would also
    // open `onOntologyPulled`, which installs whatever row it is handed.
    expect('onInviteResult' in Galaxy.prototype).toBe(false);
    const d = Object.getOwnPropertyDescriptor(Galaxy.prototype, 'resourcesResults')!;
    expect(typeof d.get).toBe('function'); // positive control: the fence exists, as a getter
    expect(isMeshCallable(d.get as (...a: unknown[]) => unknown)).toBe(false);
  });

  // A person's committed post starts a turn, and the check on that write is the only door. A `chat`
  // method, even with a bare `@mesh()`, would let someone with passage alone run one.
  it('the mesh surface has no `chat` method: the commit is the trigger', () => {
    expect((Galaxy.prototype as unknown as Record<string, unknown>).chat).toBeUndefined();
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
