/**
 * Structural DO scope isolation (Fix 1) — tier DOs Star / Galaxy / Universe.
 *
 * `ScopedMeshDO`'s passage step accepts a mesh call iff its `aud` is covered by the
 * scope encoded in the DO's *instance name* (`isAtOrAbove(name, aud)`),
 * replacing the old trust-on-first-use `aud`-lock.
 *
 * Every test here is capable-of-failing: it flips RED if the gate reverts to
 * TOFU (first-caller-wins) or drops the structural check.
 *
 * A Client's call meets `requirePassage` first at its own host's Gateway, which refuses a call with
 * no passage before it leaves, with the message the node would give. So a Client's call refused here
 * for lack of passage is refused by the Gateway, and its target never wakes. The tests that drive
 * `__executeOperation` directly, and the refusals by dominion or by the node's name stamp, still
 * meet the node. The node's own passage step, the authority for a node's call, is tested node to
 * node in `node-chain-passage.test.ts` and Mesh's `passage-step.test.ts`.
 *
 * @see tasks/archive/nebula-do-scope-isolation.md (the test matrix)
 */
import { describe, it, expect, vi } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { preprocess, postprocess, parse } from '@lumenize/structured-clone';
import { setDebugSink, clearDebugSink, type DebugSink } from '@lumenize/debug';
import { Galaxy, Universe, requireChatFloor, CHAT_MESSAGE_ONTOLOGY_VERSION, MESSAGES_NODE_ID, DEFAULT_CHAT_ID } from '@lumenize/nebula';
import { requireDominionHere } from '@lumenize/mesh';
import { ABOUT_ID, ABOUT_NODE_ID, ROOT_NODE_ID } from '@lumenize/resources';
import { isAtOrAbove } from '@lumenize/mesh/auth';
import type { AuthClaims } from '@lumenize/mesh/auth';
import { meshEntries } from '../mesh-surface';
import {
  adminClientAt, universeAdminClient,
  createInvitedClient,
  bootstrapAdmin,
  createSubject,
  refreshToken,
  foundAndLogin,
  foundStarAndLogin,
  uniqueGalaxyScope,
  uniqueStar, ownerOf } from '../../test-helpers';
import { NebulaClientTest, StudioClientTest } from './index';

describe('structural scope isolation (Fix 1)', () => {
  // ── T1 — Shared-Galaxy multi-star (RED→GREEN) ──────────────────────────
  // Two sibling stars under ONE galaxy both reach the shared Galaxy DO with
  // their distinct star-level `aud`. TOFU locked the Galaxy to whichever aud
  // arrived first and rejected the sibling; the galaxy-scope pattern
  // (`<galaxy>.*`) covers both descendants.
  it('T1: shared Galaxy serves two sibling stars (not first-caller-wins)', async () => {
    const browser = new Browser();
    const { galaxy, starA, starB } = uniqueGalaxyScope();

    // One admin at the galaxy; two clients at sibling star activeScopes.
    // Both clients share the single Galaxy DO `galaxy` — the collision under test.
    const { client: clientA } = await universeAdminClient(
      NebulaClientTest, browser, galaxy, starA, 'admin@example.com',
    );
    const { client: clientB } = await universeAdminClient(
      NebulaClientTest, browser, galaxy, starB, 'admin@example.com',
    );

    // Sibling A reads the (empty) shared ontology — accepted under both models.
    clientA.callGalaxyGetCurrentOntology(galaxy);
    await vi.waitFor(() => { expect(clientA.callCompleted).toBe(true); });
    expect(clientA.lastError).toBeUndefined();
    expect(clientA.lastResult).toBeNull();

    // Sibling B reads the SAME Galaxy with a different star-level aud.
    // TOFU: refused (RED). Structural: accepted (covered by `<galaxy>.*`).
    clientB.callGalaxyGetCurrentOntology(galaxy);
    await vi.waitFor(() => { expect(clientB.callCompleted).toBe(true); });
    expect(clientB.lastError).toBeUndefined();
    expect(clientB.lastResult).toBeNull();

    clientA[Symbol.dispose]();
    clientB[Symbol.dispose]();
  });

  // Canary for T1 (m3): if the two clients used DIFFERENT galaxies they'd hit
  // different Galaxy DOs, so TOFU never collides and the assertion is vacuously
  // green — proving the *shared* galaxy id is what makes T1 capable-of-failing.
  it('T1-canary: distinct galaxies make the multi-star read vacuously pass', async () => {
    const browser = new Browser();
    const a = uniqueGalaxyScope();
    const b = uniqueGalaxyScope(); // a different galaxy → different Galaxy DO

    const { client: clientA } = await universeAdminClient(
      NebulaClientTest, browser, a.galaxy, a.starA, 'admin@example.com',
    );
    const { client: clientB } = await universeAdminClient(
      NebulaClientTest, browser, b.galaxy, b.starA, 'admin@example.com',
    );

    clientA.callGalaxyGetCurrentOntology(a.galaxy);
    await vi.waitFor(() => { expect(clientA.callCompleted).toBe(true); });
    expect(clientA.lastError).toBeUndefined();

    clientB.callGalaxyGetCurrentOntology(b.galaxy);
    await vi.waitFor(() => { expect(clientB.callCompleted).toBe(true); });
    expect(clientB.lastError).toBeUndefined(); // passes even under TOFU (different DOs)

    clientA[Symbol.dispose]();
    clientB[Symbol.dispose]();
  });

  // ── T3 — Star pre-claim (RED→GREEN) ────────────────────────────────────
  // An attacker authenticated at its own scope addresses a victim's *fresh*
  // Star as the first caller. TOFU would let that first call succeed and pin
  // the Star to the attacker's aud, locking the victim out. Structural derives
  // the scope from the Star's instance name, so the foreign aud is rejected and
  // the victim's later first call still succeeds (no residual lockout, M4).
  it('T3: rejects star pre-claim by a foreign aud; victim not locked out', async () => {
    const attacker = uniqueStar();
    const victimStar = uniqueStar();

    const browserAtk = new Browser();
    const { client: atkClient } = await adminClientAt(
      NebulaClientTest, browserAtk, attacker, attacker, 'attacker@example.com',
    );

    // First-ever call to the fresh victim Star, with the attacker's aud.
    // TOFU: succeeds + pre-claims (RED). Structural: 'No passage from …', at the attacker's own
    // Gateway, so the victim's Star never wakes.
    atkClient.callStarWhoAmI(victimStar);
    await vi.waitFor(() => { expect(atkClient.callCompleted).toBe(true); });
    expect(atkClient.lastError).toContain('No passage from');
    expect(atkClient.lastResult).toBeUndefined();
    atkClient[Symbol.dispose]();

    // The victim's legitimate first call still succeeds — TOFU would have
    // locked the Star to the attacker's aud and rejected this.
    const browserVic = new Browser();
    const { client: vicClient } = await adminClientAt(
      NebulaClientTest, browserVic, victimStar, victimStar, 'victim@example.com',
    );
    vicClient.callStarWhoAmI(victimStar);
    await vi.waitFor(() => { expect(vicClient.callCompleted).toBe(true); });
    expect(vicClient.lastError).toBeUndefined();
    expect(vicClient.lastResult).toContain('You are');
    vicClient[Symbol.dispose]();
  });

  // ── T2 — Cross-galaxy isolation, capable against the `.*` widening (M9) ──
  // The galaxy/universe pattern widens to `<id>.*`. T2 proves the widening is
  // still a *boundary*: a real, genuinely-minted galaxy-X admin reaches its own
  // Galaxy X but is rejected from a foreign Galaxy Y — and the rejection is the
  // tenant boundary (branch e), not the admin guard. onBeforeCall runs before
  // `requireDominionHere`, so calling an admin method on Y surfaces the passage
  // refusal, never the dominion one. Admin-ness is orthogonal.
  it('T2: galaxy admin reaches own Galaxy, rejected from a foreign Galaxy (boundary ≠ admin)', async () => {
    const browser = new Browser();
    const galaxyX = uniqueGalaxyScope().galaxy;
    const galaxyY = uniqueGalaxyScope().galaxy; // a different Galaxy DO

    // Admin at galaxy X (aud = galaxyX, admin = true).
    const { client } = await universeAdminClient(
      NebulaClientTest, browser, galaxyX, galaxyX, 'admin@example.com',
    );

    // Positive: reaches its own Galaxy X (covered by `galaxyX.*`). Mutation: refuse the
    // covering pattern at passage → this reads an error, not 'admitted'.
    client.callGalaxyAdmitted(galaxyX);
    await vi.waitFor(() => { expect(client.callCompleted).toBe(true); });
    expect(client.lastError).toBeUndefined();
    expect(client.lastResult).toBe('admitted');

    // Negative: the SAME admin updates foreign Galaxy Y's `_About`. The Gateway's passage check
    // refuses it before Y wakes, so the tree's check never runs → 'No passage from …'. Nothing is
    // read first, so the version the update names is one no snapshot has.
    client.callUpdateAbout('GALAXY', galaxyY, '2026-01-01T00:00:00.000Z', { name: 'k' });
    await vi.waitFor(() => { expect(client.callCompleted).toBe(true); });
    expect(client.lastError).toContain('No passage from');
    expect(client.lastError).not.toContain('permission required');
    client[Symbol.dispose]();
  });

  // ── T6 — Downward dominion: a galaxy admin reaches a descendant Star ────
  // CHANGED (tasks/nebula-onbeforecall-higher-admin-reach.md): a galaxy admin
  // (authScope `<g>`, aud = galaxy) now REACHES a descendant Star via
  // the dominion clause — no aud narrowing needed. (Was rejected with
  // a passage refusal under the aud-only gate.) Capable-of-failing: delete
  // the dominion clause in requirePassage → this goes RED (galaxy aud no longer
  // covers the star's exact pattern).
  it('T6: a galaxy admin reaches a descendant Star (downward dominion)', async () => {
    const browser = new Browser();
    const { galaxy, starA: star } = uniqueGalaxyScope();

    // Galaxy-level admin (aud = galaxy, admin) addressing a descendant Star.
    const { client: galaxyClient } = await universeAdminClient(
      NebulaClientTest, browser, galaxy, galaxy, 'admin@example.com',
    );
    galaxyClient.callStarWhoAmI(star);
    await vi.waitFor(() => { expect(galaxyClient.callCompleted).toBe(true); });
    expect(galaxyClient.lastError).toBeUndefined();
    expect(galaxyClient.lastResult).toContain('You are');
    galaxyClient[Symbol.dispose]();

    // Positive control: the same admin refreshed to the star activeScope (aud =
    // star) also reaches it — now via the unchanged aud path.
    const { client: starClient } = await universeAdminClient(
      NebulaClientTest, browser, galaxy, star, 'admin@example.com',
    );
    starClient.callStarWhoAmI(star);
    await vi.waitFor(() => { expect(starClient.callCompleted).toBe(true); });
    expect(starClient.lastError).toBeUndefined();
    expect(starClient.lastResult).toContain('You are');
    starClient[Symbol.dispose]();
  });

  // ── Dominion (positive): a universe admin reaches a descendant Galaxy + Star ─
  // The headline capability — one `<u>.*` admin identity reaches everything in
  // its dominion with no per-target aud re-mint. (Previously a universe aud
  // matched no galaxy/star pattern, so every descendant call was rejected.)
  it('Dominion: a universe admin reaches a descendant Galaxy and Star', async () => {
    const browser = new Browser();
    const { universe, galaxy, starA: star } = uniqueGalaxyScope();

    // Universe-level admin (aud = universe, admin).
    const { client } = await universeAdminClient(
      NebulaClientTest, browser, universe, universe, 'admin@example.com',
    );

    // Reaches the descendant Galaxy (covered by `<u>.*`). Mutation: refuse the universe pattern
    // at passage → this reads an error, not 'admitted'.
    client.callGalaxyAdmitted(galaxy);
    await vi.waitFor(() => { expect(client.callCompleted).toBe(true); });
    expect(client.lastError).toBeUndefined();
    expect(client.lastResult).toBe('admitted');

    // Reaches a descendant Star too.
    client.callStarWhoAmI(star);
    await vi.waitFor(() => { expect(client.callCompleted).toBe(true); });
    expect(client.lastError).toBeUndefined();
    expect(client.lastResult).toContain('You are');
    client[Symbol.dispose]();
  });

  // ── Exact-star sibling isolation (the post-T6-rewrite anchor for branch e) ─
  // A star-scoped caller (exact pattern `<u>.<g>.tenant-a`) cannot reach a
  // SIBLING star `<u>.<g>.tenant-b`: the exact pattern doesn't cover the
  // sibling, so the dominion clause is skipped and the aud check also misses →
  // branch (e). A within-galaxy isolation case + a clean (e) anchor independent
  // of T6 (which now reaches). Mutation: blank the isAtOrAbove(aud) reject →
  // this passes.
  //
  // ⚠️ The caller is an INVITED MEMBER, not a scope admin. An exact-star
  // `authScope` can only be minted by an invite (the registry's scope row
  // returns the exact id at star tier); `claim-universe` — the only admin-
  // minting path — always yields a universe-tier `<u>.*`. So the dominion clause
  // here is skipped because the caller is non-admin, whereas the original
  // fixture skipped it because an exact-star *admin* pattern missed the sibling.
  // Branch (e) is reached identically either way. The exact-pattern-ADMIN
  // variant is covered by the confinement tests at the bottom of this file
  // (tasks/archive/nebula-confine-admin-bypass.md), whose `starAdminPrincipal`
  // reaches an exact-star ADMIN pattern through a real `claimStar` login — no
  // narrowing mint needed.
  it('exact-star caller is rejected reaching a sibling Star (branch e)', async () => {
    const { universe, starA, starB } = uniqueGalaxyScope();

    // Admin at the universe — only needed to issue the invite below.
    const adminBrowser = new Browser();
    await bootstrapAdmin(adminBrowser, universe, 'admin@example.com');
    const { accessToken: adminToken } = await refreshToken(adminBrowser, universe);

    // The caller: invited INTO starA, so authScope is the exact star id.
    const browser = new Browser();
    await createSubject(browser, starA, adminToken, 'member@example.com');
    const { client, payload } = await createInvitedClient(
      NebulaClientTest, browser, starA, starA, 'member@example.com',
    );
    // Guard the fixture itself: if this stopped being an exact-star pattern the
    // test would pass for the wrong reason (a `<u>.*` pattern covers starB).
    expect(payload.access?.authScope).toBe(starA);

    client.callStarWhoAmI(starB);
    await vi.waitFor(() => { expect(client.callCompleted).toBe(true); });
    expect(client.lastError).toContain('No passage from');
    client[Symbol.dispose]();
  });

  // ── T-platform — Platform name is not an any-aud sink (M-1) ─────────────
  // `_platform` is the ROOT of the scope tree (covers every name). A tenant DO
  // addressed at that name must be hard-rejected by the isPlatformScope
  // guard (branch b) before the gate could collapse to accept-all.
  // Mutation-validated: remove branch b and this call succeeds. The Gateway runs `requirePassage`
  // before its tier check, which is why the reserved-scope message, not the tier's, comes back.
  it('T-platform: a tenant DO addressed at "_platform" is rejected for a foreign aud', async () => {
    const browser = new Browser();
    const scope = uniqueStar();
    const { client } = await adminClientAt(
      NebulaClientTest, browser, scope, scope, 'user@example.com',
    );
    client.callReadAbout('UNIVERSE', '_platform');
    await vi.waitFor(() => { expect(client.callCompleted).toBe(true); });
    expect(client.lastError).toContain('is the reserved platform scope');
    client[Symbol.dispose]();
  });

  // ── T-malformed — Fail closed on an unparseable tier name (branch d) ────
  // A tier binding addressed with a parseId-rejecting name fails closed because
  // the callee-name parseId throws — observable as a client lastError, not a
  // swallowed 500.
  it('T-malformed: a Star addressed with an unparseable name fails closed', async () => {
    const browser = new Browser();
    const scope = uniqueStar();
    const { client } = await adminClientAt(
      NebulaClientTest, browser, scope, scope, 'user@example.com',
    );

    // 4 dot-segments — parseId rejects (1–3 only).
    client.callStarWhoAmI('a.b.c.d');
    await vi.waitFor(() => { expect(client.callCompleted).toBe(true); });
    expect(client.lastError).toBeDefined();
    expect(client.lastError).toContain('dot-separated segments');

    // Illegal slug characters — parseId rejects.
    client.callStarWhoAmI('Bad.app.tenant');
    await vi.waitFor(() => { expect(client.callCompleted).toBe(true); });
    expect(client.lastError).toContain('Invalid slug');

    client[Symbol.dispose]();
  });
});

// Build a minimal mesh envelope to drive onBeforeCall below the public API
// (which cannot produce a no-aud or no-callee call). The chain is never
// executed — onBeforeCall throws first — so an empty preprocessed chain is fine.
function makeEnvelope(opts: { instanceName?: string; aud?: string }) {
  const callContext: any = { callChain: [] };
  if (opts.aud) callContext.originAuth = { sub: 'sys', claims: { aud: opts.aud } };
  const metadata: any = {};
  if (opts.instanceName) {
    metadata.callee = { type: 'LumenizeDO', bindingName: 'STAR', instanceName: opts.instanceName };
  }
  return { version: 1, chain: preprocess({}), callContext, metadata };
}

describe('onBeforeCall fail-closed branches (below the public API)', () => {
  // ── T5 — Missing aud / missing callee ──────────────────────────────────
  it('T5: rejects a call with no access claim (branch c)', async () => {
    const name = uniqueStar();
    const stub = (env as any).STAR.getByName(name);
    // Valid callee name (branches a/b/d pass) but no originAuth → no claim, no passage.
    // ⚠️ RE-DERIVED: this used to assert `Missing active scope` on an absent `aud`. That branch
    // died with the `aud` read that justified it — passage is computed from the caller's own
    // `authScope` now, and `hasPassageInto` fails closed by RETURNING false rather than throwing,
    // so an absent claim lands as the ordinary refusal.
    const r = await stub.__executeOperation(makeEnvelope({ instanceName: name }));
    const err = postprocess(r.$error);
    expect(err.message).toContain('No passage from');
  });

  it('T5: rejects an envelope missing metadata.callee — instanceName absent (branch a, M7)', async () => {
    const stub = (env as any).STAR.getByName(uniqueStar());
    // No callee metadata → __init never stamps instanceName → branch a, even
    // though an aud is present.
    const r = await stub.__executeOperation(makeEnvelope({ aud: 's-x.app.tenant' }));
    const err = postprocess(r.$error);
    expect(err.message).toContain('missing callee instance name');
  });
});

// A tier DO's mesh entries over its WHOLE prototype chain, by guard. `requireDominionHere` and
// `requireChatFloor` are authorization walls of their own — dominion over the host, and DAG `write`
// at the `messages` node (the door a Message passes; `security.md`) — so the widening concern is the rest.
// Walking the chain is what sees an inherited entry such as `ScopedMeshDO.teardownScope`.
const nonAdminMeshMethods = (ctor: { prototype: object }) => meshEntries(ctor)
  .filter(({ guard }) => guard !== requireDominionHere && guard !== requireChatFloor).map(({ name }) => name);
const chatFloorMeshMethods = (ctor: { prototype: object }) => meshEntries(ctor)
  .filter(({ guard }) => guard === requireChatFloor).map(({ name }) => name);
const dominionMeshMethods = (ctor: { prototype: object }) => meshEntries(ctor)
  .filter(({ guard }) => guard === requireDominionHere).map(({ name }) => name);

/**
 * Why a stranger from a descendant Star may reach each member behind the Galaxy's and the Universe's
 * doors, which are one plane's door on two hosts. The
 * widening is sound only if every such member either checks the caller itself or shows only what
 * passage already shows, so a new member fails the classification test below until its reason is
 * written here. Past a gate nothing is checked, which is why the door's members — not the host's —
 * are the population that needs it.
 */
const REQUESTS_REASONS: Record<string, string> = {
  transaction: 'each op checks a DAG grant at its node; no grant is told `permission`',
  read: 'checks `read` at the resource\'s node',
  queryCurrent: 'checks `read` at the query\'s node before it reads; a denied caller is told only which node',
  queryLatest: 'checks `read` at the query\'s node, as `queryCurrent` does; a denied caller is told only which node',
  queryDeleted: 'checks `read` at the query\'s node, as `queryCurrent` does; a denied caller is told only which node',
  querySnapshots: 'checks `read` at the query\'s node, as `queryCurrent` does; a denied caller is told only which node',
  subscribe: 'checks `read` per update; a denied subscriber is told only which nodes',
  unsubscribe: 'drops only the caller\'s own row, by the id the door derives',
  subscribeCurrent: 'checks `read` per update; a denied subscriber is told only which nodes',
  subscribeLatest: 'checks `read` per update, as `subscribeCurrent` does; a denied subscriber is told only which node',
  subscribeDeleted: 'checks `read` per update, as `subscribeCurrent` does; a denied subscriber is told only which node',
  catchUp: 'checks `read` at each query\'s node before it reads; a denied query is told only its node',
  sync: 'checks `read` at each query\'s node on every page, and at each resource\'s node as of the end moment; a denied subscription is told only its node',
  unsubscribeQuery: 'drops only the caller\'s own row, by the id the door derives',
  subscribeCurrentSubscribers: 'the roster is visible to anyone with passage (ADR-008, up the hierarchy)',
  unsubscribeCurrentSubscribers: 'drops only the caller\'s own row, by the id the door derives',
  invite: 'requires `admin` at the node',
  resetDevData: 'requires dominion over the host, and refuses any host but a `.dev` Star',
  installOntologyVersion: 'admits only the installer the host\'s source names, and the chat source the Galaxy and the Universe hand the plane names none',
  orgTree: 'each OrgTree method checks itself — classified below',
};
const ORG_TREE_REASONS: Record<string, string> = {
  requirePermission: 'answers only about the caller\'s own grants',
  ensureNode: 'requires `write` at the parent', addEdge: 'requires `write` at the parent and `admin` at the child',
  removeEdge: 'requires `write` at the parent', reparentNode: 'requires `write` at both parents and `admin` at the child',
  deleteNode: 'requires `write`', undeleteNode: 'requires `write`', renameNode: 'requires `write`',
  relabelNode: 'requires `write`', setPermission: 'requires `admin`', revokePermission: 'requires `admin`',
  checkPermission: 'a verdict over the tree passage already shows', evaluatePermissions: 'a verdict over the tree passage already shows',
  getEffectivePermission: 'a verdict over the tree passage already shows', getState: 'the tree passage already shows, as a copy',
  getNodeAncestors: 'a traversal of the tree passage already shows', getNodeDescendants: 'a traversal of the tree passage already shows',
  nodesAtOrBelow: 'a traversal of the tree passage already shows', nodesAtOrAbove: 'a traversal of the tree passage already shows',
};
/** Every `results` member is refused on the request leg, because `resourcesResults` has no `@mesh()`. */
const UNDECORATED = 'unreachable from a request: `resourcesResults` has no `@mesh()`';
const RESULTS_REASONS: Record<string, string> = {
  onInviteResult: UNDECORATED, onOntologyPulled: UNDECORATED, onPushResult: UNDECORATED,
  onPushUndelivered: UNDECORATED,
};

describe('Galaxy/Universe widening invariant (B5)', () => {
  // The `.*` widening is sound only if every NON-admin @mesh entry on Galaxy/Universe holds
  // shared data any descendant Star may read, or checks the caller itself. The host's own bare
  // set is frozen here; what the `resources` door hands back is classified member by member.
  it('B5: Galaxy non-admin @mesh surface equals the frozen shared-data allow-list', () => {
    // The ontology read serves a Star's upward pull; the door is where every resource op, the
    // tree and the node invite live, each checking itself.
    expect(nonAdminMeshMethods(Galaxy)).toEqual(['getCurrentOntology', 'resources']);
    // One entry carries the dominion guard: `resetToClaimed`, the test target's reset of a kept app,
    // refused wherever `GALAXY_RESET` is not "on". The plane's `resetDevData` calls the guard from
    // behind the door. Dominion runs downward only (ADR-015), so a Star's admin, who has passage
    // into the Galaxy, gets no reset of it.
    expect(dominionMeshMethods(Galaxy)).toEqual(['resetToClaimed']);
  });

  it('B5: the Galaxy CHAT-FLOOR surface (requireChatFloor) equals the frozen source-entry list', () => {
    // The source entries a chat participant reaches — the chat floor (`.claude/rules/security.md`) moved
    // them from dominion to the chat floor (DAG `write` at the `messages` node). A `.dev`-scoped
    // member has no grant on the Galaxy's tree by construction, so the `.*` widening does not
    // reach them either. Mutation: restore requireDominionHere on one → it leaves this set.
    // `readCast` reads one source file, `docs/personas.md`, for Studio's tab strip.
    expect(chatFloorMeshMethods(Galaxy)).toEqual(['buildNow', 'readCast', 'readSource', 'writeSource']);
    expect(chatFloorMeshMethods(Universe)).toEqual([]);
  });

  it('B5: the Universe exposes one door — no `teardown`, which is `@rawRpc()` only', () => {
    // Every mesh entry over the whole prototype chain, by name and guard: the bare `resources` getter.
    expect(meshEntries(Universe)).toEqual([{ name: 'resources', guard: undefined }]);
    expect(nonAdminMeshMethods(Universe)).toEqual(['resources']);
    expect(dominionMeshMethods(Universe)).toEqual([]);
  });

  it.each([
    { host: 'Galaxy', stub: () => (env as any).GALAXY.getByName(uniqueGalaxyScope().galaxy) },
    { host: 'Universe', stub: () => (env as any).UNIVERSE.getByName(uniqueGalaxyScope().universe) },
  ])('B5: every member behind the $host\'s door carries a written reason a descendant Star may reach it', async ({ stub }) => {
    const names = await (runInDurableObject as any)(stub(), (inst: any) => {
      const own = (o: object) => {
        const seen = new Set<string>();
        for (let x: object | null = o; x && x !== Object.prototype; x = Object.getPrototypeOf(x)) {
          for (const n of Object.getOwnPropertyNames(x)) if (n !== 'constructor') seen.add(n);
        }
        return [...seen].sort();
      };
      return { requests: own(inst.resources), results: own(inst.resourcesResults), orgTree: own(inst.resources.orgTree()) };
    });
    expect(names.requests).toEqual(Object.keys(REQUESTS_REASONS).sort());
    expect(names.orgTree).toEqual(Object.keys(ORG_TREE_REASONS).sort());
    expect(names.results).toEqual(Object.keys(RESULTS_REASONS).sort());
  });

  it('B5 positive control: a door member\'s DAG refusal reaches a descendant\'s caller THROUGH the door, by message', async () => {
    // Without this the lists above could shrink to nothing and stay green. A Star-tier caller — the
    // galaxy invite's co-minted `.dev` admin, whose dominion stops at the `.dev` Star — passes the
    // Galaxy's passage check and the door, and is refused by the op's own grant check.
    const scope = `b5-${crypto.randomUUID().slice(0, 8)}.app`;
    const { client: owner, accessToken } = await universeAdminClient(
      StudioClientTest, new Browser(), scope, scope, 'admin@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION,
    );
    const posted = await owner.postUserMessage('behind the door');
    const adminBrowser = new Browser();
    await createSubject(adminBrowser, scope, accessToken, 'descendant@example.com');
    const { client: descendant } = await createInvitedClient(
      NebulaClientTest, new Browser(), `${scope}.dev`, `${scope}.dev`, 'descendant@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION,
    );
    let refusal = '';
    try {
      await descendant.lmz.callAsync('GALAXY', scope, descendant.ctn<Galaxy>().resources.read(CHAT_MESSAGE_ONTOLOGY_VERSION, posted));
    } catch (e) { refusal = (e as Error).message; }
    expect(refusal).toMatch(/read permission required on node/);
    // The same caller through the Universe's door: passage admits them, and the tree's own check
    // refuses a node they hold no `write` above.
    const universe = scope.split('.')[0]!;
    let atUniverse = '';
    try {
      await descendant.lmz.callAsync('UNIVERSE', universe,
        descendant.ctn<Universe>().resources.orgTree(CHAT_MESSAGE_ONTOLOGY_VERSION).ensureNode(crypto.randomUUID(), ROOT_NODE_ID, 'n', 'N'));
    } catch (e) { atUniverse = (e as Error).message; }
    expect(atUniverse).toBe(`write permission required on node ${ROOT_NODE_ID}`);
    owner[Symbol.dispose](); descendant[Symbol.dispose]();
  });
});


/**
 * Why each open entry on the Galaxy and Universe may answer a caller from a descendant's host. A new
 * open entry fails the sweep below until its reason is written here (ADR-015 § *Deliberately open*).
 */
const OPEN_REASONS: Record<string, string> = {
  getCurrentOntology: 'a descendant Star pulls its row upward; only the `.dev` Star gets one',
};

describe('the upward arm is bounded by the callee, not by the barrier (the host rule)', () => {
  // A token whose `aud` is a galaxy's `.dev` Star — the host Studio frames — held by the two callers
  // the host rule creates: a galaxy admin and a universe admin, each on the `.dev` page. Passage lets
  // both call up into the Galaxy and the Universe, so everything they can reach there is derived and
  // held to a refusal by message, a grant, or a written reason it is open. A plain `.dev` member is
  // refused the same way, so it adds nothing. The door's and the OrgTree's members carry their
  // reasons in the B5 tables above; a representative of each is called here.
  for (const holder of ['galaxy admin', 'universe admin'] as const) {
    it(`a ${holder} on the .dev page: dominion refused, the chat floor and the door held to grants, the rest open`, async () => {
      const { universe, galaxy, dev } = uniqueGalaxyScope();
      const { accessToken: ownerToken } = await universeAdminClient(
        NebulaClientTest, new Browser(), galaxy, galaxy, 'owner@example.com');
      let c: NebulaClientTest;
      let authScope: string;
      if (holder === 'universe admin') {
        // The owner's own membership, logged in again on the `.dev` page.
        ({ client: c } = await createInvitedClient(NebulaClientTest, new Browser(), universe, dev, 'owner@example.com'));
        authScope = universe;
      } else {
        await createSubject(new Browser(), galaxy, ownerToken, 'gadmin@example.com', { scopeAdmin: true });
        ({ client: c } = await createInvitedClient(NebulaClientTest, new Browser(), galaxy, dev, 'gadmin@example.com'));
        authScope = galaxy;
      }
      expect(c.claims?.aud).toBe(dev); // fixture guard: the token is the `.dev` page's
      const outcome = async (p: Promise<unknown>) => { try { await p; return '(admitted)'; } catch (e) { return (e as Error).message; } };
      const g = () => c.ctn<Galaxy>() as any;
      const call = (binding: 'GALAXY' | 'UNIVERSE', node: string, remote: unknown) =>
        outcome(c.lmz.callAsync(binding, node, remote as never));
      const dominionRefusal = (node: string) =>
        `Admin access required for ${node} — the calling host's scope is ${dev}, and the token rests on the membership at ${authScope}`;

      // Dominion: refused on both hosts. The one call that asks it, the plane's wipe, is refused
      // by the message naming the host and the membership, before it looks at what the host is.
      expect(await call('GALAXY', galaxy, g().resources.resetDevData())).toBe(dominionRefusal(galaxy));
      expect(await call('UNIVERSE', universe, (c.ctn<Universe>() as any).resources.resetDevData())).toBe(dominionRefusal(universe));
      // An update of each host's `_About` reads first, as a page does, and the tree refuses it: no
      // dominion here, and no grant of `write` at `about`.
      for (const [binding, node] of [['GALAXY', galaxy], ['UNIVERSE', universe]] as const) {
        const about = await c.lmz.callAsync(binding, node, (c.ctn() as any).resources.read(undefined, ABOUT_ID)) as { meta: { validFrom: string } };
        const update = await c.lmz.callAsync(binding, node, (c.ctn() as any).resources.transaction(undefined, {
          [ABOUT_ID]: { op: 'update', typeName: '_About', ifUnchangedSince: about.meta.validFrom, value: { name: 'pwned' } },
        }));
        expect(update).toEqual({ ok: false, errors: { [ABOUT_ID]: { type: 'permission', requiredTier: 'write', nodeId: ABOUT_NODE_ID } } });
      }
      // The chat floor: held to a DAG grant above the page, never waved through by the membership.
      for (const name of chatFloorMeshMethods(Galaxy)) {
        expect(await call('GALAXY', galaxy, g()[name]())).toBe(`write permission required on node ${MESSAGES_NODE_ID}`);
      }
      // Open: each carries a written reason, and answers.
      const open = [...nonAdminMeshMethods(Galaxy), ...nonAdminMeshMethods(Universe)].filter((n) => n !== 'resources');
      expect(open.sort()).toEqual(Object.keys(OPEN_REASONS).sort());
      expect(await call('GALAXY', galaxy, g().getCurrentOntology())).toBe('(admitted)');
      // The door: `transaction` is callable at all (the positive control), and answers each op by
      // grant; the node invite needs `admin` at the node before the facade ever sees it, and the
      // facade bounds a holder who has one; the tree's writes need their grants.
      const tx = await c.lmz.callAsync('GALAXY', galaxy, g().resources.transaction(CHAT_MESSAGE_ONTOLOGY_VERSION, {
        [crypto.randomUUID()]: { op: 'create', typeName: 'Message', nodeId: MESSAGES_NODE_ID, value: { chat: DEFAULT_CHAT_ID, content: 'x' } },
      }));
      expect(JSON.stringify(tx)).toContain('"permission"');
      expect(await call('GALAXY', galaxy, g().resources.invite(CHAT_MESSAGE_ONTOLOGY_VERSION, [{ email: 'x@example.com', grants: [{ nodeId: ROOT_NODE_ID, permission: 'read' }] }])))
        .toBe(`admin permission required on node ${ROOT_NODE_ID}`);
      expect(await call('GALAXY', galaxy, g().resources.orgTree().ensureNode(crypto.randomUUID(), ROOT_NODE_ID, 'n', 'N')))
        .toBe(`write permission required on node ${ROOT_NODE_ID}`);
      // The response leg's door is unreachable from a request at all.
      for (const name of Object.keys(RESULTS_REASONS)) {
        expect(await call('GALAXY', galaxy, g().resourcesResults[name]())).toMatch(/is not mesh-callable/);
      }
      c[Symbol.dispose]();
    });
  }
});


describe('gate ignores the inert stored value (T-migration, B2)', () => {
  // The new onBeforeCall never reads `__nebula_universeGalaxyStarId`; the stale
  // value is inert dead data, left in place. Seeding it to the *foreign* aud is
  // the worst case: under a reintroduced compare-and-reject the legit caller
  // would be locked out (i) AND the foreign caller would be pre-claimed in (ii)
  // — so both assertions flip RED if TOFU returns.
  it('name-derived check wins over a stale stored scope; mismatched aud still rejected', async () => {
    const star = uniqueStar();
    const foreign = uniqueStar();

    const browser = new Browser();
    const { client } = await adminClientAt(
      NebulaClientTest, browser, star, star, 'admin@example.com',
    );

    // Seed the legacy TOFU key to the foreign aud (the value that would grant
    // the foreign caller access under TOFU). The seeding call itself is legit
    // (aud === star) so it passes the structural gate.
    client.callStarSeedScopeKey(star, foreign);
    await vi.waitFor(() => { expect(client.callCompleted).toBe(true); });
    expect(client.lastError).toBeUndefined();

    // (i) aud matches the instance name → accepted, despite the stale stored
    // value mismatching. (Reintroduced TOFU would reject: stored !== aud.)
    client.callStarWhoAmI(star);
    await vi.waitFor(() => { expect(client.callCompleted).toBe(true); });
    expect(client.lastError).toBeUndefined();
    expect(client.lastResult).toContain('You are');
    client[Symbol.dispose]();

    // (ii) the foreign aud is still rejected, even though the stored value
    // equals it. (Reintroduced TOFU would accept — a pre-claim hijack.)
    const browserF = new Browser();
    const { client: fClient } = await adminClientAt(
      NebulaClientTest, browserF, foreign, foreign, 'evil@example.com',
    );
    fClient.callStarWhoAmI(star);
    await vi.waitFor(() => { expect(fClient.callCompleted).toBe(true); });
    expect(fClient.lastError).toContain('No passage from');
    fClient[Symbol.dispose]();
  });
});

describe('framework first-write-wins instanceName guard (T-stamp, m-3 — defense-in-depth)', () => {
  // Soundness rests on name == routing key. The runtime backstop for a name
  // diverging from the address is the framework's setInstanceName guard (not an
  // onBeforeCall branch), reachable only below the public API. Feed an
  // already-stamped DO an envelope whose callee.instanceName diverges and
  // confirm setInstanceName throws (it runs in __init, before onBeforeCall).
  it('a divergent callee.instanceName is rejected by setInstanceName', async () => {
    const routingKey = uniqueStar();
    const stub = (env as any).STAR.getByName(routingKey);

    // First envelope stamps the instance name. ⚠️ It carries NO `access`, so `hasPassageInto` is
    // false and admission would throw — this passes only because `__init`/`setInstanceName` runs
    // BEFORE `onBeforeCall`. Stated because it is a real ordering dependency, not an accident.
    await stub.__executeOperation(makeEnvelope({ instanceName: routingKey, aud: routingKey }));

    // Second envelope to the same DO with a DIVERGENT callee name → the
    // framework's first-write-wins guard (setInstanceName) rejects it. The error
    // is returned wrapped as { $error } (executeEnvelope wraps the whole
    // lifecycle, incl. __init); callRaw would unwrap+rethrow it on the mesh path.
    const divergent = uniqueStar();
    const { $error } = await stub.__executeOperation(
      makeEnvelope({ instanceName: divergent, aud: divergent }),
    );
    expect($error).toBeDefined();
    expect(postprocess($error).message).toMatch(/instance name mismatch/);
  });
});

/** What `ScopedMeshDO`'s passage step logs on entry, with the node's `instanceName`. */
const PASSAGE_MARKER = 'lmz.mesh.ScopedMeshDO.passage';

describe('local-executor path does not run the passage step (T-local-skip, B3)', () => {
  // Alarm-delivered self-continuations run via __localChainExecutor, not executeEnvelope, so the
  // passage step must NOT fire. Asserted directly via the step's entry marker — NOT merely "the
  // continuation completed", which would pass even if the gate fired (the self-continuation carries
  // the star's own aud and would isAtOrAbove-PASS). Every marker for the star from the scheduling
  // call up to `selfPing` is counted, and exactly one is the scheduling call's own: that one is the
  // positive control, and a second is the alarm's run. The window is never cleared, because the
  // alarm can fire before the scheduling call's result reaches the client, and a clear then threw
  // away the `selfPing` it waits for.
  it('an alarm-delivered self-continuation runs without the passage step', async () => {
    const star = uniqueStar();
    const entries: Array<{ namespace: string; data?: { instanceName?: string } }> = [];
    const sink: DebugSink = (e) => { entries.push(e as any); };
    setDebugSink(sink);
    try {
      const browser = new Browser();
      const { client } = await adminClientAt(
        NebulaClientTest, browser, star, star, 'admin@example.com',
      );

      // Scheduling is a mesh entry → the passage step fires for the star here.
      const from = entries.length;
      client.callStarScheduleSelfPing(star);
      await vi.waitFor(() => { expect(client.callCompleted).toBe(true); });

      const selfPingAt = (): number =>
        entries.findIndex((e, i) => i >= from && e.namespace === 'nebula.test.Star.selfPing');
      await vi.waitFor(() => {
        expect(selfPingAt()).toBeGreaterThanOrEqual(0);
        // 15s (not the default): this waits on real CF-alarm DELIVERY, whose
        // latency balloons under workerd-zombie CPU starvation in a full parallel
        // run. See .claude/rules/testing.md (alarm-gated waits are contention-fragile).
      }, { timeout: 15000 }).catch(async (err: Error) => {
        // On 2026-12-02 each miss found the Star with no job and no alarm: the alarm had run, and the
        // window was cleared after `selfPing` landed. The test no longer clears it. A miss now says
        // what the Star held: the job with no alarm armed, an alarm armed late, or neither.
        const held = await (runInDurableObject as any)((env as any).STAR.getByName(star), async (_i: unknown, ctx: DurableObjectState) => ({
          now: Date.now(),
          alarmAt: await ctx.storage.getAlarm(),
          jobs: ctx.storage.sql.exec('SELECT time, type FROM __lmz_alarms').toArray(),
        }));
        throw new Error(`${err.message}\nThe Star at the miss: ${JSON.stringify(held)}`);
      });

      // The scheduling call ran the passage step once, and the local-executor path did not run it.
      const passageForStar = entries.slice(from, selfPingAt()).filter(
        (e) => e.namespace === PASSAGE_MARKER && e.data?.instanceName === star,
      );
      expect(passageForStar).toHaveLength(1);

      client[Symbol.dispose]();
    } finally {
      clearDebugSink();
    }
  });
});

// ── The `access.scopeAdmin` confinement (tasks/archive/nebula-confine-admin-bypass.md) ──
// The escalation this closes, end to end, with a REAL principal:
//   1. `requirePassage`'s TENANT branch admits a caller whose `aud` sits BELOW this node —
//      intended (a member of a child may reach its parent).
//   2. A dominion check that keyed on the bare `access.scopeAdmin` bit, with no reference to which
//      node it ran in, would let that admitted descendant-scope admin act as admin on the ANCESTOR.
//      `requireDominionHere` once did. The check under test here is the tree's, which an update of the
//      Universe's `_About` meets at its `about` node, and which reads dominion from the host.
//
// The principal is a **real star-scoped admin** (`claimStar` stamps `scopeAdmin=1` at the full 3-segment id),
// whose exact-star `authScope` is inert at every ancestor (ADR-015): admitted-but-not-admin at
// the Universe DO, which is the host `driveUniverse` drives. That is exactly the shape the escalation
// needed — reached by a real login rather than by a mint.
//
// ⚠️ This fixture used to narrow a universe admin to `{u}.{g}` through the narrower-token mint,
// passing its OWN `sub`. That is SELF-narrowing, which the mint refuses — and it never needed the
// mint at all: `foundStarAndLogin` yields the same principal via a real path.
describe('access.scopeAdmin is confined to the node it covers', () => {
  async function starAdminPrincipal() {
    const browser = new Browser();
    const universe = `conf-${crypto.randomUUID().slice(0, 8)}`;
    const star = `${universe}.app.tenant`;
    const starAdmin = await foundStarAndLogin(browser, star, 'admin@example.com');
    return { universe, star, starAdmin };
  }

  // Drive the Universe DO directly with the star-scoped admin token's REAL claims. Isolated-DO tier: the claims
  // come from a real login; only the transport is synthetic (a NebulaClient refreshes from a
  // Path-scoped cookie at the STAR, so it cannot drive the Universe DO under these claims). The
  // chain is an update of the Universe's `_About` through its door, from the version it holds now. The
  // plane serves only a Client's call, so the chain opens on a Client the Universe would host. Given
  // a `callId`, the call asks for its answer, which the Universe fires back to that Client once the
  // chain has run; the Client has no socket, so the Gateway drops it and logs the `callId`.
  const driveUniverse = (universe: string, claims: AuthClaims, ifUnchangedSince: string, value: Record<string, unknown>, callId?: string) =>
    (env as any).UNIVERSE.getByName(universe).__executeOperation({
      version: 1,
      chain: preprocess([
        { type: 'get', key: 'resources' }, { type: 'get', key: 'transaction' },
        { type: 'apply', args: [undefined, { [ABOUT_ID]: { op: 'update', ifUnchangedSince, value } }] },
      ]),
      callContext: {
        callChain: [{ type: 'LumenizeClient', bindingName: 'UNIVERSE', instanceName: `${universe}/${claims.sub}.drive` }],
        originAuth: { sub: claims.sub, claims },
      },
      metadata: { callee: { type: 'LumenizeDO', bindingName: 'UNIVERSE', instanceName: universe } },
      ...(callId ? {
        response: {
          kind: 'mesh',
          returnAddr: { type: 'LumenizeClient', bindingName: 'UNIVERSE', instanceName: `${universe}/${claims.sub}.drive` },
          handler: preprocess([{ type: 'get', key: 'answered' }]),
          callId,
          loadId: 'drive',
        },
      } : {}),
    });

  it('the star-scoped admin really is a sub-universe admin (fixture guard)', async () => {
    const { universe, star, starAdmin } = await starAdminPrincipal();
    // If any of these drift the escalation tests below stop testing an escalation at all.
    expect(starAdmin.payload.aud).toBe(star);
    expect(starAdmin.payload.access?.scopeAdmin).toBe(true);
    expect(starAdmin.payload.access?.authScope).toBe(star); // the star itself — never an ancestor
    // ...and it does NOT cover the Universe DO — the whole point.
    expect(isAtOrAbove(star, universe)).toBe(false);
  });

  // ⚠️ Assert the EFFECT, not the returned error. The chain runs POST-ack, so a refusal is never in
  // the synchronous response — that silence is the hazard this task documents. Reading the DO's own
  // storage is both the only way to see it and the stronger assertion: it proves no privileged
  // mutation occurred, not merely that a message was produced.
  const readAbout = (universe: string) =>
    (runInDurableObject as any)(
      (env as any).UNIVERSE.getByName(universe),
      (_inst: unknown, ctx: DurableObjectState) => {
        const row = ctx.storage.sql.exec(
          `SELECT value, validFrom FROM Snapshots WHERE resourceId = ? ORDER BY validFrom DESC LIMIT 1`, ABOUT_ID,
        ).toArray()[0];
        return row ? { value: parse(row.value as string) as Record<string, unknown>, validFrom: row.validFrom as string } : undefined;
      },
    ) as Promise<{ value: Record<string, unknown>; validFrom: string } | undefined>;

  it('a star-scoped admin CANNOT update the Universe\'s _About (was: full admin)', async () => {
    const { universe, starAdmin } = await starAdminPrincipal();

    // Control: the covering universe admin CAN write — so the DO is reachable and the update works.
    const browser = new Browser();
    const { payload: uniAdmin } = await foundAndLogin(browser, universe, ownerOf('admin@example.com'), universe);
    const empty = await readAbout(universe);
    expect(empty?.value).toEqual({}); // fixture guard: the plane wrote the empty `_About`
    await driveUniverse(universe, uniAdmin, empty!.validFrom, { name: 'universe-admin' });
    await vi.waitFor(async () => expect((await readAbout(universe))?.value).toEqual({ name: 'universe-admin' }));
    const named = (await readAbout(universe))!;

    // The escalation: same DO, descendant-scope admin, admitted by the tenant branch, putting from
    // the version it would have read. The chain runs after the ack, so the barrier is its answer:
    // the Universe fires it back only once the chain has run, and the Gateway logs the drop.
    const callId = crypto.randomUUID();
    const answered: Parameters<DebugSink>[0][] = [];
    setDebugSink((entry) => {
      if (entry.namespace === 'lmz.mesh.ClientGateway.receiveFireBack' && entry.data?.callId === callId) answered.push(entry);
    });
    try {
      await driveUniverse(universe, starAdmin.payload, named.validFrom, { name: 'star-admin' }, callId);
      await vi.waitFor(() => expect(answered, 'the update was answered').toHaveLength(1));
    } finally {
      clearDebugSink();
    }
    // A bare-bit check would have written the descendant's value; the tree's reads the host, and the
    // star admin holds no dominion over the Universe.
    expect(await readAbout(universe)).toEqual(named);
  });
});
