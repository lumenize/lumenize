/**
 * Node invites — `Star.resources.invite(invitees)` writes BOTH planes at invite time: the DAG
 * grant here (via the traveling result handler) and the membership through the facade → Registry.
 * The invitee's first login finds everything in place; the live submission state rides
 * `_InviteStatus` rows (a platform-fixed Resources type, org-visible at the node per ADR-008).
 *
 * The grant is written by `resourcesResults.onInviteResult`, which the facade's answer reaches at
 * the Star's fire-back door, `__handleResponse` — the path where `onBeforeCall` runs and `@mesh()`
 * is not checked. *Writes the grant at invite time* is that path's witness; a reaper's local path is
 * `reaper-wiring.test.ts`'s.
 *
 * ADR-009 rung 2 (the whole baseline lane): real founding, real invites, real server-issued
 * logins. Every persisted effect is asserted through a real login or the running data plane —
 * never the ack alone. The `/live` twin (`harness/scenarios/node-invite-roundtrip.ts`) walks the
 * same flow on real email.
 *
 * ⚠️ A runtime precondition every test here honors: the node invite's `_InviteStatus` writes ride
 * the ordinary Resources pipeline, so the host Star must hold an INSTALLED ontology (true of every
 * resource write; a production Star always has its app's). `callStarInstallOntology` installs one.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Browser } from '@lumenize/testing';
import { ROOT_NODE_ID } from '@lumenize/resources';
import type { Star } from '@lumenize/nebula';
import type { NodeInviteAck, NebulaClient, OrgNodes } from '@lumenize/resources';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { adminClientAt, createPlatformAdminClient, createInvitedClient, createSubject, uniqueStar } from '../../test-helpers';
import { NebulaClientTest } from './index';

const ONTOLOGY_VERSION = 'v1';
const TEST_TYPES = 'interface TestResource { title: string }';

function em(tag: string): string { return `${tag}-${crypto.randomUUID().slice(0, 8)}@example.com`; }

/** The `callAsync` path a production caller uses (the eventual UI affordance is app code).
 *  `invitees` goes as given, so a test can send what the types refuse. */
function invite(client: NebulaClient, invitees: unknown): Promise<NodeInviteAck> {
  return client.lmz.callAsync(
    'STAR', client.claims.aud,
    client.ctn<Star>().resources.invite(ONTOLOGY_VERSION, invitees as any),
  );
}

/** An invite whose every invitee gets one grant, at `nodeId`. */
function nodeInvite(client: NebulaClient, nodeId: string, invitees: Array<{ email: unknown; permission: unknown }>): Promise<NodeInviteAck> {
  return invite(client, invitees.map(({ email, permission }) => ({ email, grants: [{ nodeId, permission }] })));
}

/** Admin at `star` with the test ontology installed (_InviteStatus rides any version — it is
 *  platform-unioned into every compiled ontology). */
async function starWithOntology(star: string) {
  const browser = new Browser();
  const admin = await adminClientAt(NebulaClientTest, browser, star, star, em('adm'));
  admin.client.callStarInstallOntology(star, { version: ONTOLOGY_VERSION, types: TEST_TYPES });
  await vi.waitFor(() => { expect(admin.client.callCompleted).toBe(true); });
  return { browser, ...admin };
}

/** The current _InviteStatus rows at `nodeId`, as { email → { state, tier, error? } } — read
 *  through the PUBLIC query + read path (what the members panel does). */
/** The `sub` recorded on the current write of each `_InviteStatus` row at `nodeId`. */
async function statusWriters(client: NebulaClient, nodeId: string): Promise<string[]> {
  using sub = client.resources.subscribeCurrent({ typeName: '_InviteStatus', nodeId: ROOT_NODE_ID, filter: { 'value.node': nodeId } });
  await sub.ready;
  const writers: string[] = [];
  for (const id of sub.resourceIds!) {
    const snapshot = await client.resources.read('_InviteStatus', id);
    if (snapshot) writers.push(snapshot.meta.recordedClaims.sub);
  }
  return writers;
}

async function inviteStatuses(
  client: NebulaClient, nodeId: string,
): Promise<Record<string, { state: string; tier: string; error?: string }>> {
  using sub = client.resources.subscribeCurrent({
    typeName: '_InviteStatus', nodeId: ROOT_NODE_ID, filter: { 'value.node': nodeId },
  });
  await sub.ready;
  const out: Record<string, { state: string; tier: string; error?: string }> = {};
  for (const id of sub.resourceIds!) {
    const snapshot = await client.resources.read('_InviteStatus', id);
    if (snapshot) {
      const v = snapshot.value as { email: string; state: string; tier: string; error?: string };
      out[v.email] = { state: v.state, tier: v.tier, ...(v.error !== undefined ? { error: v.error } : {}) };
    }
  }
  return out;
}

describe('the platform\'s types — the reserved "_" namespace refuses loudly', () => {
  it('an app ontology declaring any _-prefixed type name is refused at compile, never merged', async () => {
    // Pure function, no running system needed: the guard exists because TypeScript would MERGE a
    // duplicate interface silently (declaration merging), and the validator compiler emits despite
    // type errors — so without the explicit check a colliding app type widens the platform type
    // with no signal anywhere. The PREFIX is reserved wholesale, not the current names — hence the
    // second probe, a name on no platform list, which proves the rule is the namespace and a
    // future platform type needs no guard edit. Reds against deleting the underscore check in
    // compileOntologyVersion (the compile then succeeds — the silent merge).
    const { compileOntologyVersion } = await import('../../../src/ontology-compile');
    const { PLATFORM_TYPES_DTS } = await import('../../../src/platform-types');
    for (const name of ['_InviteStatus', '_AnyFutureName']) {
      expect(() => compileOntologyVersion({
        version: 'v-collide', types: `interface ${name} { anything: string }`,
      }, PLATFORM_TYPES_DTS)).toThrow(new RegExp(`"${name}" starts with "_"`));
    }
    // Positive control: a non-colliding config still compiles (the guard refuses names, not apps).
    expect(compileOntologyVersion({ version: 'v-ok', types: TEST_TYPES }, PLATFORM_TYPES_DTS).version).toBe('v-ok');
  });
});

describe('Star.resources.invite — scenario 5 end to end', () => {
  it('writes the grant at invite time; the invitee\'s first login resolves the permission with nothing left to apply', async () => {
    const star = uniqueStar();
    const { client: admin } = await starWithOntology(star);
    const invitee = em('node-invitee');
    try {
      const ack = await nodeInvite(admin, ROOT_NODE_ID, [{ email: invitee, permission: 'write' }]);
      expect(ack).toEqual({ accepted: 1, errors: [] });

      // The handler's flip to `sent` is the observable "both planes written" moment.
      await vi.waitFor(async () => {
        const statuses = await inviteStatuses(admin, ROOT_NODE_ID);
        expect(statuses[invitee]?.state).toBe('sent');
      });

      // The invitee's FIRST login (the membership the facade minted admits them), then a WRITE at
      // the node — the grant written at invite time is what authorizes it, with nothing left to
      // apply. Reds on PermissionDeniedError when the grant write is skipped.
      const inviteeSession = await createInvitedClient(NebulaClientTest, new Browser(), star, star, invitee);
      try {
        expect(inviteeSession.payload.access.scopeAdmin).toBeUndefined(); // the node path mints no admin
        // The invite's record names whom its address became, so a page can match it to a grant.
        using invites = admin.resources.subscribeCurrent({ typeName: '_InviteStatus', nodeId: ROOT_NODE_ID, filter: { 'value.node': ROOT_NODE_ID } });
        await invites.ready;
        const rows = await Promise.all(invites.resourceIds!.map((id) => admin.resources.read('_InviteStatus', id)));
        expect(rows.map((row) => row?.value)).toEqual([expect.objectContaining({ email: invitee, sub: inviteeSession.payload.sub })]);
        const outcome = await inviteeSession.client.resources.transaction({
          [crypto.randomUUID()]: {
            op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID,
            value: { title: 'written under the invite-time grant' },
          },
        });
        expect(outcome.kind).toBe('committed');
      } finally {
        inviteeSession.client.disconnect();
      }
    } finally {
      admin.disconnect();
    }
  });

  it('an already-member node invite writes the MISSING grant (the one reachable two-plane inconsistency heals)', async () => {
    const star = uniqueStar();
    const { browser, client: admin, accessToken } = await starWithOntology(star);
    const member = em('member-no-grant');
    try {
      // The honest fixture: a DIRECT scope invite mints the membership — no DAG grant anywhere.
      // (An expired-token-then-re-invite fixture cannot red this: expiry preserves a first node
      // invite's grant, so permission resolves either way.)
      await createSubject(browser, star, accessToken, member);
      const preGrant = await createInvitedClient(NebulaClientTest, new Browser(), star, star, member);
      try {
        const denied = await preGrant.client.resources.transaction({
          [crypto.randomUUID()]: {
            op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'x' },
          },
        }).catch((e: Error) => e);
        // Fixture guard: membership exists, grant does not.
        expect((denied as Error).name).toBe('TransactionRefusedError');

        // Node-invite the SAME address: the summary outcome is `already-member`, and the grant is
        // still written — reds against skipping the grant for already-member outcomes.
        const ack = await nodeInvite(admin, ROOT_NODE_ID, [{ email: member, permission: 'write' }]);
        expect(ack.accepted).toBe(1);
        await vi.waitFor(async () => {
          const outcome = await preGrant.client.resources.transaction({
            [crypto.randomUUID()]: {
              op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID,
              value: { title: 'healed' },
            },
          });
          expect(outcome.kind).toBe('committed');
        });
      } finally {
        preGrant.client.disconnect();
      }
    } finally {
      admin.disconnect();
    }
  });
});

describe('Star.resources.invite — the first-touch gate (no ontology installed)', () => {
  // The pure half of the server-originated first-touch arm: a Star that has NEVER installed
  // an ontology answers an invite with the same `checking` retry contract every data op
  // carries, instead of the raw "No ontology cached" throw from deeper in the plane. The
  // CONVERGENCE half (the pull-current installing the `.dev` Star's landed row and the retry
  // succeeding) is the live tier's: `harness/scenarios/node-invite-roundtrip.ts` limb 1 — this
  // tenant Star's Galaxy answers it no row, so converging is not constructible here.
  // Mutation: comment the gate out of `Star.resources.invite` → the raw plane error (name `Error`)
  // replaces the typed signal → both assertions red.
  it('an invite on a fresh Star answers the checking stale signal, never the raw plane throw', async () => {
    const star = uniqueStar();
    const browser = new Browser();
    const admin = await adminClientAt(NebulaClientTest, browser, star, star, em('fresh'));
    try {
      const err = await nodeInvite(admin.client, ROOT_NODE_ID, [{ email: em('inv'), permission: 'write' }])
        .then(() => { throw new Error('invite on an ontology-less Star must not succeed'); },
          (e: unknown) => e as Error & { checking?: boolean });
      expect(err.name).toBe('OntologyStaleError');
      expect(err.checking).toBe(true);
    } finally {
      admin.client.dispose();
    }
  });
});

describe('Star.resources.invite — the validation boundary', () => {
  it('a malformed email joins the per-invitee errors without failing the batch', async () => {
    const star = uniqueStar();
    const { client: admin } = await starWithOntology(star);
    const good = em('good');
    try {
      const grants = [{ nodeId: ROOT_NODE_ID, permission: 'read' }];
      const ack = await invite(admin, [{ email: good, grants }, { email: 'not-an-email', grants }, 42]);
      expect(ack.accepted).toBe(1);
      expect(ack.errors).toHaveLength(2);
      expect(ack.errors[0].error).toBe('Invalid email format');
    } finally {
      admin.disconnect();
    }
  });

  it('an out-of-vocabulary tier is refused BEFORE any mint or send side effect, distinguishably from the DAG refusal', async () => {
    const star = uniqueStar();
    const { client: admin } = await starWithOntology(star);
    const victim = em('never-minted');
    try {
      const refused = await nodeInvite(admin, ROOT_NODE_ID, [{ email: victim, permission: 'owner' }]).then(() => undefined, (e: Error) => e);
      expect(refused?.message).toContain('Invalid node invite: permission "owner" is not one of admin | write | read');
      expect(refused?.name).toBe('InvalidArgumentError');

      // BEFORE any side effect: no pending row was written for the refused batch…
      const statuses = await inviteStatuses(admin, ROOT_NODE_ID);
      expect(statuses[victim]).toBeUndefined();
      // …and the positive control: the SAME entry with a legal tier goes all the way through, so
      // the refusal above was the tier gate, not a broken path.
      const probe = await nodeInvite(admin, ROOT_NODE_ID, [{ email: victim, permission: 'read' }]);
      expect(probe.accepted).toBe(1);
      await vi.waitFor(async () => {
        expect((await inviteStatuses(admin, ROOT_NODE_ID))[victim]?.state).toBe('sent');
      });
    } finally {
      admin.disconnect();
    }
  });

  it('a caller without admin at the node is refused with the DAG refusal, distinguishable from a facade refusal', async () => {
    const star = uniqueStar();
    const { browser, client: admin, accessToken } = await starWithOntology(star);
    const memberEmail = em('plain-member');
    try {
      await createSubject(browser, star, accessToken, memberEmail);
      const member = await createInvitedClient(NebulaClientTest, new Browser(), star, star, memberEmail);
      try {
        // A member with no DAG grant: `requirePermission(nodeId, 'admin')` refuses with ITS
        // message — never a facade wording (mutation: collapse the messages → reds).
        await expect(nodeInvite(member.client, ROOT_NODE_ID, [{ email: em('x'), permission: 'read' }]))
          .rejects.toThrow(`admin permission required on node ${ROOT_NODE_ID}`);
      } finally {
        member.client.disconnect();
      }
    } finally {
      admin.disconnect();
    }
  });
});

describe('_InviteStatus — org-visible live state', () => {
  it('a second admin\'s re-invite converges on ONE row, in a defined state', async () => {
    const star = uniqueStar();
    const { client: adminA } = await starWithOntology(star);
    // A SECOND admin over the node: the platform bootstrap admin — the one production path to a
    // second scope-admin here (the universe admin IS the star founder's own identity), and its
    // dominion covers the node via the root scope.
    const { client: adminB } = await createPlatformAdminClient(NebulaClientTest, new Browser(), star);
    const target = em('twice-invited');
    try {
      await nodeInvite(adminA, ROOT_NODE_ID, [{ email: target, permission: 'read' }]);
      await vi.waitFor(async () => {
        expect((await inviteStatuses(adminA, ROOT_NODE_ID))[target]?.state).toBe('sent');
      });

      await nodeInvite(adminB, ROOT_NODE_ID, [{ email: target, permission: 'write' }]);
      await vi.waitFor(async () => {
        const statuses = await inviteStatuses(adminB, ROOT_NODE_ID);
        expect(statuses[target]?.state).toBe('sent');
        expect(statuses[target]?.tier).toBe('write'); // the re-invite's tier won the converged row
      });

      // Exactly ONE row for the address — reds against INSERTing a second (the convergence rule).
      using sub = adminB.resources.subscribeCurrent({
        typeName: '_InviteStatus', nodeId: ROOT_NODE_ID, filter: { 'value.node': ROOT_NODE_ID },
      });
      await sub.ready;
      let matches = 0;
      for (const id of sub.resourceIds!) {
        const snapshot = await adminB.resources.read('_InviteStatus', id);
        if ((snapshot?.value as { email?: string } | undefined)?.email === target) matches++;
      }
      expect(matches).toBe(1);
    } finally {
      adminA.disconnect();
      adminB.disconnect();
    }
  });

  it('pending → sent arrives via subscription to a SECOND admin, and the rows survive the inviter\'s disconnect', async () => {
    const star = uniqueStar();
    const { client: adminA } = await starWithOntology(star);
    const { client: adminB } = await createPlatformAdminClient(NebulaClientTest, new Browser(), star);
    const invitee = em('watched');
    try {
      // B subscribes FIRST (org-visible, ADR-008): the whole lifecycle arrives on B's channel.
      using sub = adminB.resources.subscribeCurrent({
        typeName: '_InviteStatus', nodeId: ROOT_NODE_ID, filter: { 'value.node': ROOT_NODE_ID },
      });
      await sub.ready;

      await nodeInvite(adminA, ROOT_NODE_ID, [{ email: invitee, permission: 'read' }]);
      // Membership push reaches B…
      await vi.waitFor(() => { expect(sub.resourceIds!.length).toBeGreaterThan(0); });
      // …and the row reaches `sent` (reds against never flipping from `pending`).
      await vi.waitFor(async () => {
        expect((await inviteStatuses(adminB, ROOT_NODE_ID))[invitee]?.state).toBe('sent');
      });

      // The rows are DO state, not session state: the INVITER disconnecting loses nothing.
      adminA.disconnect();
      expect((await inviteStatuses(adminB, ROOT_NODE_ID))[invitee]?.state).toBe('sent');
    } finally {
      adminB.disconnect();
    }
  });
});

describe('Star.resources.invite — one invite names every grant it gives', () => {
  const warned: Array<{ namespace: string; message: string; data?: Record<string, unknown> }> = [];
  beforeEach(() => { warned.length = 0; setDebugSink((entry) => { warned.push(entry as never); }); });
  afterEach(() => clearDebugSink());

  const treeOf = (client: NebulaClient): Promise<OrgNodes> =>
    client.lmz.callAsync('STAR', client.claims.aud, client.ctn<Star>().resources.orgTree().getState());
  /** A node under the root, created by `admin`. */
  async function node(admin: NebulaClient, slug: string, parent: string = ROOT_NODE_ID): Promise<string> {
    const id = crypto.randomUUID();
    expect((await admin.orgTree.ensureNode(id, parent, slug, slug)).created).toBe(true);
    return id;
  }
  /** Every grant `sub` holds in the tree, as `nodeId → tier`. */
  async function grantsOf(admin: NebulaClient, sub: string): Promise<Record<string, string>> {
    const tree = await treeOf(admin);
    return Object.fromEntries(Object.entries(tree).flatMap(([nodeId, { value }]) => Object.hasOwn(value.grants, sub) ? [[nodeId, value.grants[sub]!.permission]] : []));
  }
  /** The `sub` the invite minted for `address`, read from the one grantee at `nodeId` the tree gained. */
  async function mintedAt(admin: NebulaClient, nodeId: string, known: string[] = []): Promise<string> {
    return vi.waitFor(async () => {
      const subs = Object.keys((await treeOf(admin))[nodeId]?.value.grants ?? {}).filter((sub) => !known.includes(sub));
      expect(subs).toHaveLength(1);
      return subs[0]!;
    });
  }
  /** A member of `star` who holds only the DAG grants `admin` gives them. */
  async function memberOf(star: string, browser: Browser, accessToken: string) {
    const address = em('member');
    await createSubject(browser, star, accessToken, address);
    const session = await createInvitedClient(NebulaClientTest, new Browser(), star, star, address);
    return { client: session.client as NebulaClient, sub: session.payload.sub as string };
  }

  // MUTATIONS: write only the first grant, and the invitee holds nothing at the second node. Flip
  // only the first node's rows, and the second stays `pending`.
  it('writes a row and a grant at each node one address is given', async () => {
    const star = uniqueStar();
    const { client: admin } = await starWithOntology(star);
    try {
      const [list, items] = [await node(admin, 'list'), await node(admin, 'items')];
      const invitee = em('two-nodes');
      expect(await invite(admin, [{ email: invitee, grants: [{ nodeId: list, permission: 'read' }, { nodeId: items, permission: 'write' }] }]))
        .toEqual({ accepted: 1, errors: [] });
      await vi.waitFor(async () => {
        expect((await inviteStatuses(admin, list))[invitee]).toEqual({ state: 'sent', tier: 'read' });
        expect((await inviteStatuses(admin, items))[invitee]).toEqual({ state: 'sent', tier: 'write' });
      });
      expect(await grantsOf(admin, await mintedAt(admin, list))).toEqual({ [list]: 'read', [items]: 'write' });
    } finally {
      admin.disconnect();
    }
  });

  // MUTATION: give every invitee the first invitee's grants, and both hold `read`.
  it('gives two addresses in one call each their own tier', async () => {
    const star = uniqueStar();
    const { client: admin } = await starWithOntology(star);
    try {
      const [a, b] = [await node(admin, 'a'), await node(admin, 'b')];
      const [reader, writer] = [em('reader'), em('writer')];
      expect(await invite(admin, [
        { email: reader, grants: [{ nodeId: a, permission: 'read' }] },
        { email: writer, grants: [{ nodeId: b, permission: 'write' }] },
      ])).toEqual({ accepted: 2, errors: [] });
      expect(await grantsOf(admin, await mintedAt(admin, a))).toEqual({ [a]: 'read' });
      expect(await grantsOf(admin, await mintedAt(admin, b))).toEqual({ [b]: 'write' });
    } finally {
      admin.disconnect();
    }
  });

  // MUTATION: check `admin` for the first invitee's nodes only, and the invite lands.
  it('refuses the whole invite when the inviter lacks admin at any node it names, and writes no row', async () => {
    const star = uniqueStar();
    const { browser, client: admin, accessToken } = await starWithOntology(star);
    const inviter = await memberOf(star, browser, accessToken);
    try {
      const [mine, theirs] = [await node(admin, 'mine'), await node(admin, 'theirs')];
      await admin.orgTree.setPermission(mine, inviter.sub, 'admin');
      await admin.orgTree.setPermission(theirs, inviter.sub, 'write');
      const [first, second] = [em('first'), em('second')];
      const refused = await invite(inviter.client, [
        { email: first, grants: [{ nodeId: mine, permission: 'read' }] },
        { email: second, grants: [{ nodeId: theirs, permission: 'read' }] },
      ]).then(() => undefined, (error: Error) => error);
      expect(refused?.name).toBe('PermissionDeniedError');
      expect(refused?.message).toBe(`admin permission required on node ${theirs}`);
      expect(await inviteStatuses(admin, mine)).toEqual({});
      expect(await inviteStatuses(admin, theirs)).toEqual({});
    } finally {
      admin.disconnect();
      inviter.client.disconnect();
    }
  });

  // The inviter gives up `admin` at the second node on the same socket, right behind the invite.
  // The invite's door has passed by then, and its facade call has not gone out, so the answer
  // finds the grant gone. MUTATIONS: let a refused grant end the handler, and the `kept` row stays
  // `pending`. Flip only under the inviter's claims, and the `lost` row stays `pending`. Flip
  // every row as the Star, and the `kept` row's record names the Star.
  it('writes the grants it can when the inviter loses admin at one node before the facade answers', async () => {
    const star = uniqueStar();
    const { browser, client: admin, accessToken } = await starWithOntology(star);
    const inviter = await memberOf(star, browser, accessToken);
    try {
      // `lost` is named first, so a handler that stopped at its refusal would never reach `kept`.
      const [lost, kept] = [await node(admin, 'lost'), await node(admin, 'kept')];
      await admin.orgTree.setPermission(kept, inviter.sub, 'admin');
      await admin.orgTree.setPermission(lost, inviter.sub, 'admin');
      const invitee = em('half');
      const sent = invite(inviter.client, [{ email: invitee, grants: [{ nodeId: lost, permission: 'read' }, { nodeId: kept, permission: 'read' }] }]);
      const revoked = inviter.client.orgTree.revokePermission(lost, inviter.sub);
      expect(await sent).toEqual({ accepted: 1, errors: [] });
      await revoked;
      await vi.waitFor(async () => {
        expect((await inviteStatuses(admin, kept))[invitee]).toEqual({ state: 'sent', tier: 'read' });
      });
      // The inviter holds nothing at `lost` now and could not write its row, so the Star flips
      // it as its own system principal, and the row's record names the Star, not the inviter.
      await vi.waitFor(async () => {
        expect((await inviteStatuses(admin, lost))[invitee]?.state).toBe('submission-failed');
      });
      expect((await inviteStatuses(admin, lost))[invitee]?.error).toMatch(/admin/);
      expect(await statusWriters(admin, lost)).toEqual([`system:${star}`]);
      expect(await statusWriters(admin, kept)).toEqual([inviter.sub]);
      expect(await grantsOf(admin, await mintedAt(admin, kept, [inviter.sub]))).toEqual({ [kept]: 'read' });
      expect(warned.filter((e) => e.namespace === 'nebula.Resources.invite' && e.message === 'a node invite grant was refused')
        .map((e) => e.data?.nodeId)).toEqual([lost]);
    } finally {
      admin.disconnect();
      inviter.client.disconnect();
    }
  });

  // The inviter lowers their own grant at the second node to `write`, right behind the invite.
  // `write` cannot grant, so that node's grant is refused, and it can still write the node's row,
  // so the row says what happened. MUTATION: flip a refused grant's row to `sent`, and the `lost`
  // row reads `sent` with no error.
  it('flips a refused grant\'s row to submission-failed, with the refusal, when the inviter can still write it', async () => {
    const star = uniqueStar();
    const { browser, client: admin, accessToken } = await starWithOntology(star);
    const inviter = await memberOf(star, browser, accessToken);
    try {
      const [lost, kept] = [await node(admin, 'lost'), await node(admin, 'kept')];
      await admin.orgTree.setPermission(kept, inviter.sub, 'admin');
      await admin.orgTree.setPermission(lost, inviter.sub, 'admin');
      const invitee = em('demoted');
      const sent = invite(inviter.client, [{ email: invitee, grants: [{ nodeId: lost, permission: 'read' }, { nodeId: kept, permission: 'read' }] }]);
      const lowered = inviter.client.orgTree.setPermission(lost, inviter.sub, 'write');
      expect(await sent).toEqual({ accepted: 1, errors: [] });
      await lowered;
      await vi.waitFor(async () => {
        expect((await inviteStatuses(admin, kept))[invitee]).toEqual({ state: 'sent', tier: 'read' });
        expect((await inviteStatuses(admin, lost))[invitee]?.state).toBe('submission-failed');
      });
      const row = (await inviteStatuses(admin, lost))[invitee] as { state: string; tier: string; error?: string };
      expect(row.tier).toBe('read');
      expect(row.error).toMatch(/admin/);
      expect(await grantsOf(admin, await mintedAt(admin, kept, [inviter.sub]))).toEqual({ [kept]: 'read' });
    } finally {
      admin.disconnect();
      inviter.client.disconnect();
    }
  });

  // MUTATIONS: write every grant unconditionally, and the first re-invite lowers `admin` to `read`.
  // Compare against the grant at the node alone, and the invite at `child` writes a row there.
  it('never lowers a grant, raises one, and writes none that an ancestor already covers', async () => {
    const star = uniqueStar();
    const { client: admin } = await starWithOntology(star);
    try {
      const parent = await node(admin, 'parent');
      const child = await node(admin, 'child', parent);
      const person = em('held');
      const settled = async (nodeId: string, tier: string) => vi.waitFor(async () =>
        expect((await inviteStatuses(admin, nodeId))[person]).toEqual({ state: 'sent', tier }));

      await nodeInvite(admin, parent, [{ email: person, permission: 'read' }]);
      const sub = await mintedAt(admin, parent);
      await nodeInvite(admin, parent, [{ email: person, permission: 'write' }]);
      await settled(parent, 'write');
      expect(await grantsOf(admin, sub)).toEqual({ [parent]: 'write' });

      await nodeInvite(admin, parent, [{ email: person, permission: 'admin' }]);
      await settled(parent, 'admin');
      await nodeInvite(admin, parent, [{ email: person, permission: 'read' }]);
      await settled(parent, 'read');
      expect(await grantsOf(admin, sub)).toEqual({ [parent]: 'admin' });

      await nodeInvite(admin, child, [{ email: person, permission: 'write' }]);
      await settled(child, 'write');
      expect(await grantsOf(admin, sub)).toEqual({ [parent]: 'admin' });
    } finally {
      admin.disconnect();
    }
  });

  // MUTATION: drop any one check, and its row's invite lands or fails on another message.
  // The two-cases row names the upper-case spelling first: compare the addresses as they were sent,
  // and only that order gets past the check.
  const g = (nodeId: string, permission: unknown = 'read') => ({ nodeId, permission });
  it.each([
    ['invitees that are no array', (a: string) => ({ email: a, grants: [g(ROOT_NODE_ID)] }), /invitees must be an array/],
    ['a node id where the invitees go, as the call was before', () => ROOT_NODE_ID, /invite now takes only invitees, each naming its grants/],
    ['an invitee with no grants', (a: string) => [{ email: a }], /each invitee names its grants/],
    ['an invitee with an empty grants list', (a: string) => [{ email: a, grants: [] }], /each invitee names its grants/],
    ['a grant whose node is no string', (a: string) => [{ email: a, grants: [g(42 as never)] }], /each grant names its node/],
    ['a tier outside the vocabulary', (a: string) => [{ email: a, grants: [g(ROOT_NODE_ID, 'owner')] }], /permission "owner" is not one of/],
    ['one address named twice, in two cases', (a: string) => [{ email: a.toUpperCase(), grants: [g(ROOT_NODE_ID)] }, { email: a, grants: [g(ROOT_NODE_ID)] }], /is named twice/],
    ['one node named twice for one address', (a: string) => [{ email: a, grants: [g(ROOT_NODE_ID), g(ROOT_NODE_ID, 'write')] }], /names node .* twice/],
  ])('refuses the whole call for %s, before any row is written', async (_what, build, message) => {
    const star = uniqueStar();
    const { client: admin } = await starWithOntology(star);
    try {
      const address = em('shape');
      const refused = await invite(admin, build(address)).then(() => undefined, (e: Error) => e);
      expect(refused?.message).toMatch(message);
      // ADR-026: the host names its refusal, so a page tells it apart without reading the message.
      expect(refused?.name).toBe('InvalidArgumentError');
      // A well-formed invite afterwards lands, and its row is the address's first.
      expect(await inviteStatuses(admin, ROOT_NODE_ID)).toEqual({});
      expect(await nodeInvite(admin, ROOT_NODE_ID, [{ email: address, permission: 'read' }])).toEqual({ accepted: 1, errors: [] });
      await vi.waitFor(async () => expect((await inviteStatuses(admin, ROOT_NODE_ID))[address]?.state).toBe('sent'));
    } finally {
      admin.disconnect();
    }
  });
});

