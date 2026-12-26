/**
 * DAG Tree access control tests
 *
 * Tests OrgTree operations, authorization enforcement, permission resolution,
 * and Star DO integration through the baseline test-app.
 */
import { describe, it, expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import { ANYONE, ROOT_NODE_ID } from '@lumenize/resources';
import type { OrgNodes } from '@lumenize/resources';
import type { Star } from '@lumenize/nebula';
import {
  adminClientAt, universeAdminClient, createInvitedClient, foundAndLogin, createSubject, uniqueGalaxyScope, ownerOf,
  STAR_NODE_IDS,
} from '../../test-helpers';
import { NebulaClientTest } from './index';

/** Each universe's founder has its own address: one address may own at most MAX_GALAXIES_PER_OWNER
 *  galaxies, and every founding's claim writes one, so a shared address hits the cap mid-file. */
const adminOf = (scope: string) => `admin-${scope.split('.')[0]}@example.com`;

// Helper: create a unique star scope per test to avoid cross-test interference
function uniqueStar(): string {
  return `acme-${crypto.randomUUID().slice(0, 8)}.app.tenant-a`;
}

// Helper: create admin client connected to a star
async function adminClient(star: string) {
  const browser = new Browser();
  return adminClientAt(NebulaClientTest, browser, star, star, adminOf(star));
}

// A tree write sent as the wire call, with no ontology version. `client.orgTree` sends the Client's
// version, and a Star with nothing installed answers that with OntologyStaleError.
async function treeCall(client: NebulaClientTest, star: string, op: (tree: any) => unknown): Promise<unknown> {
  return client.lmz.callAsync('STAR', star, op((client.ctn() as any).resources.orgTree()) as any);
}

// Helper: create a non-admin user client
async function userClient(star: string, adminToken: string, email = 'user@example.com') {
  const adminBrowser = new Browser();
  // Need a browser with the admin's cookies for createSubject
  const { accessToken } = await foundAndLogin(adminBrowser, star, ownerOf(adminOf(star)));
  const userBrowser = new Browser();
  await createSubject(adminBrowser, star, accessToken, email);
  return createInvitedClient(NebulaClientTest, userBrowser, star, star, email);
}

describe('org-tree', () => {

  // ─── Schema & Root Node ───────────────────────────────────────────

  describe('schema and root node', () => {
    it('root node exists with the root sentinel id, slug root, label Root after onStart', async () => {
      const star = uniqueStar();
      const { client, payload } = await adminClient(star);

      client.callStarOrgTreeGetState(star);
      await vi.waitFor(() => {
        expect(client.lastResult).toBeDefined();
      });

      const state = client.lastResult as OrgNodes;
      // The tree is its `_OrgNode` resources keyed by node id, and a new host's holds the root, with
      // no parent, the about node every tree holds and the chats node every Star's does. The connecting admin acts
      // through the scope-admin bypass and holds no grant in it.
      expect(Object.keys(state).sort()).toEqual(STAR_NODE_IDS);
      expect(state[ROOT_NODE_ID]!.value).toEqual({ slug: 'root', label: 'Root', parents: [], grants: {} });
      // Each node comes with its snapshot's `meta`, and the root's records the Star's own system principal.
      expect(state[ROOT_NODE_ID]!.meta).toMatchObject({ nodeId: ROOT_NODE_ID, typeName: '_OrgNode', deleted: false });
      expect(state[ROOT_NODE_ID]!.meta!.recordedClaims.sub).toBe(`system:${star}`);
      expect(payload.sub).toBeTruthy();

      client[Symbol.dispose]();
    });

    it('deleteNode throws on root', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      client.callStarDeleteNode(star, ROOT_NODE_ID);
      await vi.waitFor(() => {
        expect(client.lastError).toContain('Cannot delete root node');
        expect(client.lastErrorObject?.name).toBe('InvalidArgumentError');
      });

      client[Symbol.dispose]();
    });

    it('renameNode throws on root', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      client.callStarRenameNode(star, ROOT_NODE_ID, 'new-root');
      await vi.waitFor(() => {
        expect(client.lastError).toContain('Cannot rename root node');
        expect(client.lastErrorObject?.name).toBe('InvalidArgumentError');
      });

      client[Symbol.dispose]();
    });

    it('relabelNode is allowed on root', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      client.callStarRelabelNode(star, ROOT_NODE_ID, 'My Root');
      await vi.waitFor(() => {
        expect(client.callCompleted).toBe(true);
        expect(client.lastError).toBeUndefined();
      });

      client.callStarOrgTreeGetState(star);
      await vi.waitFor(() => {
        const state = client.lastResult as OrgNodes;
        expect(state[ROOT_NODE_ID]!.value.label).toBe('My Root');
      });

      client[Symbol.dispose]();
    });
  });

  // ─── A star-level scopeAdmin acts through the bypass ──

  describe('a star-level scopeAdmin acts on its own tree with no DAG grant', () => {
    // The admin is the `.dev` one a galaxy invite co-mints with `scopeAdmin`, so their dominion is
    // exactly this Star: the bypass in `requirePermission` admits them on equality with the host.
    it('the co-minted .dev admin creates a node on its own Star, holding no grant there', async () => {
      const { galaxy, dev } = uniqueGalaxyScope();
      const adminBrowser = new Browser();
      const { accessToken } = await foundAndLogin(adminBrowser, galaxy, ownerOf(adminOf(galaxy)), galaxy);
      await createSubject(adminBrowser, galaxy, accessToken, 'devadmin@example.com');
      const { client: devAdmin, payload } = await createInvitedClient(
        NebulaClientTest, new Browser(), dev, dev, 'devadmin@example.com');
      // Fixture guard: the bit at exactly this Star, so only the equality arm can admit them.
      expect(payload.access).toEqual({ authScope: dev, scopeAdmin: true });

      devAdmin.callStarOrgTreeGetState(dev);
      await vi.waitFor(() => expect(Object.values(devAdmin.lastResult as OrgNodes).flatMap((node) => Object.keys(node.value.grants)).sort()).toEqual([`agent:${galaxy}`, ANYONE]));

      // Mutation: confine the bypass to an admin strictly above the host, and this is refused by
      // the DAG's message.
      devAdmin.callStarEnsureNode(dev, ROOT_NODE_ID, 'own-tree', 'Own Tree');
      await vi.waitFor(() => expect(devAdmin.callCompleted).toBe(true));
      expect(devAdmin.lastError).toBeUndefined(); // a refusal shows its message here
      expect(devAdmin.lastResult).toBeDefined();

      devAdmin[Symbol.dispose]();
    });
  });

  // ─── Tree Construction ────────────────────────────────────────────

  describe('tree construction', () => {
    it('ensureNode stores the node under the id the caller minted, with its slug and label', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      client.callStarEnsureNode(star, ROOT_NODE_ID, 'engineering', 'Engineering');
      await vi.waitFor(() => {
        expect(client.lastResult).toBeDefined();
        expect(client.lastError).toBeUndefined();
      });
      const engId = client.lastResult as string;
      // nodeId is now a client-supplied UUID — the old numeric-ordering assert
      // (`> ROOT_NODE_ID`) is type-invalid and meaningless; identity is verified by
      // the getState lookup below.
      expect(engId).not.toBe(ROOT_NODE_ID);
      expect(engId).toMatch(/^[0-9a-f-]{36}$/);

      // Verify via getState
      client.callStarOrgTreeGetState(star);
      await vi.waitFor(() => {
        const state = client.lastResult as OrgNodes;
        const eng = state[engId]?.value;
        expect(eng).toBeDefined();
        expect(eng!.slug).toBe('engineering');
        expect(eng!.label).toBe('Engineering');
        expect((state[engId]?.value.parents.includes(ROOT_NODE_ID) ?? false)).toBe(true);
      });

      client[Symbol.dispose]();
    });

    it('builds a multi-level tree and verifies structure via getState', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      // root → A → C, root → B → C (diamond)
      client.callStarEnsureNode(star, ROOT_NODE_ID, 'dept-a', 'Department A');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const aId = client.lastResult as string;

      client.callStarEnsureNode(star, ROOT_NODE_ID, 'dept-b', 'Department B');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const bId = client.lastResult as string;

      client.callStarEnsureNode(star, aId, 'team-c', 'Team C');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const cId = client.lastResult as string;

      // Add second parent edge: B → C (making a diamond)
      client.callStarAddEdge(star, bId, cId);
      await vi.waitFor(() => {
        expect(client.callCompleted).toBe(true);
        expect(client.lastError).toBeUndefined();
      });

      // Verify structure
      client.callStarOrgTreeGetState(star);
      await vi.waitFor(() => {
        const state = client.lastResult as OrgNodes;
        expect((state[aId]?.value.parents.includes(ROOT_NODE_ID) ?? false)).toBe(true);
        expect((state[bId]?.value.parents.includes(ROOT_NODE_ID) ?? false)).toBe(true);
        expect((state[cId]?.value.parents.includes(aId) ?? false)).toBe(true);
        expect((state[cId]?.value.parents.includes(bId) ?? false)).toBe(true);
      });

      client[Symbol.dispose]();
    });
  });

  // ─── ensureNode idempotency & client-supplied ids ────────────────

  describe('ensureNode idempotency & id-supply', () => {
    it('replays a client-supplied id: same id twice → one node, second returns it (idempotent)', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      const nodeId = crypto.randomUUID();

      client.callStarEnsureNodeWithId(star, nodeId, ROOT_NODE_ID, 'eng', 'Engineering');
      await vi.waitFor(() => expect(client.lastEnsured?.created).toBe(true));

      // The same call again resolves with the node it finds, with no error. An implementation that
      // inserted again would fail on the slug or the primary key.
      client.callStarEnsureNodeWithId(star, nodeId, ROOT_NODE_ID, 'eng', 'Engineering');
      await vi.waitFor(() => {
        expect(client.lastEnsured?.created).toBe(false);
        expect(client.lastError).toBeUndefined();
      });

      // Exactly ONE node with that slug — the replay created no duplicate.
      client.callStarOrgTreeGetState(star);
      await vi.waitFor(() => {
        const state = client.lastResult as OrgNodes;
        expect(Object.hasOwn(state, nodeId)).toBe(true);
        expect(Object.values(state).filter((n) => n.value.slug === 'eng')).toHaveLength(1);
      });

      client[Symbol.dispose]();
    });

    it('B1 security gate: a replay by a caller who has LOST write fails — permission runs BEFORE the id-presence check', async () => {
      const star = uniqueStar();
      const { client: admin } = await adminClient(star);

      // Admin creates parent P.
      const parentId = crypto.randomUUID();
      admin.callStarEnsureNodeWithId(star, parentId, ROOT_NODE_ID, 'dept', 'Dept');
      await vi.waitFor(() => expect(admin.lastResult).toBe(parentId));

      // A non-admin writer, granted 'write' on P.
      const adminBrowser = new Browser();
      const { accessToken } = await foundAndLogin(adminBrowser, star, ownerOf(adminOf(star)));
      const writerBrowser = new Browser();
      await createSubject(adminBrowser, star, accessToken, 'writer@example.com');
      const { client: writer, payload: writerPayload } =
        await createInvitedClient(NebulaClientTest, writerBrowser, star, star, 'writer@example.com');
      admin.callStarSetPermission(star, parentId, writerPayload.sub, 'write');
      await vi.waitFor(() => expect(admin.callCompleted).toBe(true));

      // Writer creates a child under P (succeeds — has write).
      const childId = crypto.randomUUID();
      writer.callStarEnsureNodeWithId(star, childId, parentId, 'child', 'Child');
      await vi.waitFor(() => expect(writer.lastResult).toBe(childId));

      // Admin revokes the writer's write on P.
      admin.callStarRevokePermission(star, parentId, writerPayload.sub);
      await vi.waitFor(() => expect(admin.callCompleted).toBe(true));

      // Writer RETRIES the identical create (same childId). Because ensureNode runs
      // requirePermission BEFORE the id-presence replay short-circuit, this must FAIL
      // with PermissionDenied — NOT return the existing node (which would leak its
      // slug/label content to a now-unauthorized caller). Mutation: move the
      // id-presence short-circuit before requirePermission → replay-success → red.
      writer.callStarEnsureNodeWithId(star, childId, parentId, 'child', 'Child');
      await vi.waitFor(() => expect(writer.lastError).toContain('write permission required'));

      admin[Symbol.dispose]();
      writer[Symbol.dispose]();
    });

    it('shape: a malformed id and a missing label are refused', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      // Malformed (non-UUID) id → validateNodeId rejects it (the server does not trust
      // the client to send a well-formed id). Mutation: drop validateNodeId → no error → red.
      client.callStarEnsureNodeWithId(star, 'not-a-uuid', ROOT_NODE_ID, 'slug-c', 'C');
      await vi.waitFor(() => expect(client.lastError).toContain('Invalid nodeId'));
      expect(client.lastErrorObject?.name).toBe('InvalidArgumentError');

      // A node with no label is refused by name. Mutation: drop the label check → no error → red.
      client.callStarEnsureNodeWithId(star, crypto.randomUUID(), ROOT_NODE_ID, 'slug-d', undefined as unknown as string);
      await vi.waitFor(() => expect(client.lastError).toContain('A node needs a label'));
      expect(client.lastErrorObject?.name).toBe('InvalidArgumentError');

      client[Symbol.dispose]();
    });
  });

  // ─── ensureNode resolves with what it found ───────────────────────

  describe('ensureNode resolves with the node as it stands, and writes only when the id is absent', () => {
    /** Run one create and answer what came back, once the call has completed. */
    async function create(
      client: NebulaClientTest, star: string, nodeId: string, parentId: string, slug: string,
      grants?: Array<{ sub: string; permission: 'read' | 'write' | 'admin' }>,
    ) {
      client.callStarEnsureNodeWithId(star, nodeId, parentId, slug, slug.toUpperCase(), grants);
      await vi.waitFor(() => expect(client.callCompleted).toBe(true));
      return { created: client.lastEnsured?.created, node: client.lastEnsured?.node, error: client.lastError, name: client.lastErrorObject?.name };
    }
    async function settle(client: NebulaClientTest) {
      await vi.waitFor(() => expect(client.callCompleted).toBe(true));
      expect(client.lastError).toBeUndefined();
    }
    async function treeOf(client: NebulaClientTest, star: string): Promise<OrgNodes> {
      client.callStarOrgTreeGetState(star);
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      return client.lastResult as OrgNodes;
    }

    // MUTATIONS: write the asked slug over a node that exists, and the rename case's tree changes;
    // resolve for a deleted node, and the delete case resolves.
    it('a repeat leaves the tree as it stands, whatever an admin has done to the node since', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      const other = crypto.randomUUID();
      expect((await create(client, star, other, ROOT_NODE_ID, 'other')).created).toBe(true);

      const node = crypto.randomUUID();
      expect((await create(client, star, node, ROOT_NODE_ID, 'team')).created).toBe(true);
      const asCreated = await treeOf(client, star);
      expect((await create(client, star, node, ROOT_NODE_ID, 'team')).created).toBe(false);
      expect(await treeOf(client, star)).toEqual(asCreated);

      client.callStarRelabelNode(star, node, 'The Team');
      await settle(client);
      const relabeled = await treeOf(client, star);
      expect(relabeled[node]?.value.label).toBe('The Team');
      expect((await create(client, star, node, ROOT_NODE_ID, 'team')).created).toBe(false);
      expect(await treeOf(client, star)).toEqual(relabeled);

      client.callStarRenameNode(star, node, 'crew');
      await settle(client);
      const renamed = await treeOf(client, star);
      const afterRename = await create(client, star, node, ROOT_NODE_ID, 'team');
      expect([afterRename.created, afterRename.node?.value.slug]).toEqual([false, 'crew']);
      expect(await treeOf(client, star)).toEqual(renamed);

      // Named as it was again, then moved under another parent.
      client.callStarRenameNode(star, node, 'team');
      await settle(client);
      client.callStarReparentNode(star, node, ROOT_NODE_ID, other);
      await settle(client);
      const moved = await treeOf(client, star);
      const afterMove = await create(client, star, node, ROOT_NODE_ID, 'team');
      expect([afterMove.created, afterMove.node?.value.parents]).toEqual([false, [other]]);
      expect(await treeOf(client, star)).toEqual(moved);
      expect((await create(client, star, node, other, 'team')).created).toBe(false);

      client.callStarDeleteNode(star, node);
      await settle(client);
      const deleted = await treeOf(client, star);
      // No node can be there while a deleted one holds the id: only an undelete brings it back.
      expect((await create(client, star, node, other, 'team')).name).toBe('NodeNotFoundError');
      expect(await treeOf(client, star)).toEqual(deleted);

      client[Symbol.dispose]();
    });

    // MUTATION: keep the plain Error for a taken slug, and both names red.
    it('a slug a sibling holds is refused by name, on a create and on a rename', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      const first = crypto.randomUUID();
      expect((await create(client, star, first, ROOT_NODE_ID, 'sales')).created).toBe(true);

      const second = crypto.randomUUID();
      const taken = await create(client, star, second, ROOT_NODE_ID, 'sales');
      expect(taken.name).toBe('SlugTakenError');
      expect(Object.hasOwn((await treeOf(client, star)), second)).toBe(false);

      expect((await create(client, star, second, ROOT_NODE_ID, 'support')).created).toBe(true);
      client.callStarRenameNode(star, second, 'sales');
      await vi.waitFor(() => expect(client.callCompleted).toBe(true));
      expect(client.lastErrorObject?.name).toBe('SlugTakenError');

      client[Symbol.dispose]();
    });

    // MUTATIONS: ask only `write` when grants are given, and the writer's node lands with its
    // grant. Ask for `admin` only once the node is found absent, and the refusal for a node that
    // exists turns into `created: false`. Write `grants` for a node that exists, and the revoked grant
    // comes back.
    it('starting grants take admin at the parent, and are written only with the node', async () => {
      const star = uniqueStar();
      const { client: admin } = await adminClient(star);
      const { client: user, payload } = await userClient(star, '', 'grantor@example.com');
      const GRANTEE = 'agent:helper';
      const parent = crypto.randomUUID();
      expect((await create(admin, star, parent, ROOT_NODE_ID, 'dept')).created).toBe(true);
      const there = crypto.randomUUID();
      expect((await create(admin, star, there, parent, 'there')).created).toBe(true);

      // No grant at all: refused whether or not the id exists.
      for (const id of [there, crypto.randomUUID()]) {
        const refused = await create(user, star, id, parent, 'there');
        expect(refused.name).toBe('PermissionDeniedError');
        expect(refused.error).toContain('write permission required');
      }

      admin.callStarSetPermission(star, parent, payload.sub, 'write');
      await settle(admin);
      const withGrant = crypto.randomUUID();
      for (const [id, slug] of [[withGrant, 'granted'], [there, 'there']]) {
        const refused = await create(user, star, id, parent, slug, [{ sub: GRANTEE, permission: 'read' }]);
        expect(refused.name).toBe('PermissionDeniedError');
        expect(refused.error).toContain('admin permission required');
      }
      expect(Object.hasOwn((await treeOf(admin, star)), withGrant)).toBe(false);
      expect((await create(user, star, crypto.randomUUID(), parent, 'plain', [])).created).toBe(true);

      admin.callStarSetPermission(star, parent, payload.sub, 'admin');
      await settle(admin);
      expect((await create(user, star, withGrant, parent, 'granted', [{ sub: GRANTEE, permission: 'read' }])).created).toBe(true);
      expect((await treeOf(admin, star))[withGrant]?.value.grants[GRANTEE]?.permission).toBe('read');

      admin.callStarRevokePermission(star, withGrant, GRANTEE);
      await settle(admin);
      expect((await create(user, star, withGrant, parent, 'granted', [{ sub: GRANTEE, permission: 'read' }])).created).toBe(false);
      expect((await treeOf(admin, star))[withGrant]?.value.grants[GRANTEE]).toBeUndefined();

      admin[Symbol.dispose]();
      user[Symbol.dispose]();
    });

    // MUTATION: drop any one shape check, and its row creates the node or fails on another message.
    it.each([
      ['grants that are no array', 'everyone', /this is no array/],
      ['a grant with no sub', [{ permission: 'read' }], /names who holds it/],
      ['a grant with an empty sub', [{ sub: '', permission: 'read' }], /names who holds it/],
      ['a permission outside the vocabulary', [{ sub: 'agent:helper', permission: 'owner' }], /"owner" is none of them/],
    ])('refuses %s, and creates no node', async (_what, grants, message) => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      const node = crypto.randomUUID();
      const refused = await create(client, star, node, ROOT_NODE_ID, 'team', grants as any);
      expect(refused.error).toMatch(message);
      expect(refused.name).toBe('InvalidArgumentError');
      expect(Object.hasOwn((await treeOf(client, star)), node)).toBe(false);
      client[Symbol.dispose]();
    });

    // Each call is the client's own `lmz.call`, since `client.orgTree` drops what it does not know.
    // MUTATIONS: take a fourth argument on `setPermission`, or a `profileId` from a starting grant,
    // and the stored grant holds the forged id.
    it('a page cannot choose whose Profile a grant names', async () => {
      const star = uniqueStar();
      const { client: admin, payload: owner } = await adminClient(star);
      const stranger = crypto.randomUUID();
      const forged = crypto.randomUUID();
      const node = crypto.randomUUID();

      await treeCall(admin, star, (tree) => tree.setPermission(ROOT_NODE_ID, stranger, 'read', forged));
      await treeCall(admin, star, (tree) => tree.setPermission(ROOT_NODE_ID, owner.sub, 'write', forged));
      await treeCall(admin, star, (tree) => tree.ensureNode(node, ROOT_NODE_ID, 'team', 'Team', [
        { sub: stranger, permission: 'write', profileId: forged }, { sub: owner.sub, permission: 'admin', profileId: forged },
      ]));

      const tree = await treeOf(admin, star);
      // The Star has never met the stranger, and the owner made the calls.
      expect(tree[ROOT_NODE_ID]!.value.grants, 'grants set with a forged argument').toStrictEqual({
        [stranger]: { permission: 'read' }, [owner.sub]: { permission: 'write', profileId: owner.profileId },
      });
      expect(tree[node]!.value.grants, 'starting grants that carried a forged id').toStrictEqual({
        [stranger]: { permission: 'write' }, [owner.sub]: { permission: 'admin', profileId: owner.profileId },
      });
      admin[Symbol.dispose]();
    });

    // MUTATION: write the grants after the node's transaction, and the node is left behind.
    it('grants that name one sub twice fail the whole create', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      const node = crypto.randomUUID();
      const refused = await create(client, star, node, ROOT_NODE_ID, 'team',
        [{ sub: 'agent:helper', permission: 'read' }, { sub: 'agent:helper', permission: 'write' }]);
      expect(refused.error).toContain('name "agent:helper" twice');
      expect(refused.name).toBe('InvalidArgumentError');
      const tree = await treeOf(client, star);
      expect(Object.hasOwn(tree, node)).toBe(false);
      client[Symbol.dispose]();
    });
  });

  // ─── Node-Not-Found ───────────────────────────────────────────────

  describe('node-not-found', () => {
    it('operations on non-existent nodeId throw', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      const bogusId = crypto.randomUUID(); // a valid-shaped but non-existent nodeId

      client.callStarDeleteNode(star, bogusId);
      await vi.waitFor(() => {
        expect(client.lastError).toContain(`Node ${bogusId} not found`);
        expect(client.lastErrorObject?.name).toBe('NodeNotFoundError');
      });

      client.callStarRenameNode(star, bogusId, 'nope');
      await vi.waitFor(() => {
        expect(client.lastError).toContain(`Node ${bogusId} not found`);
        expect(client.lastErrorObject?.name).toBe('NodeNotFoundError');
      });

      client.callStarEnsureNode(star, bogusId, 'child', 'Child');
      await vi.waitFor(() => {
        expect(client.lastError).toContain(`Node ${bogusId} not found`);
        expect(client.lastErrorObject?.name).toBe('NodeNotFoundError');
      });

      client[Symbol.dispose]();
    });
  });

  // ─── Slug Validation ──────────────────────────────────────────────

  describe('slug validation', () => {
    it('rejects empty, too long, uppercase, underscores, leading/trailing hyphens', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      // empty
      client.callStarEnsureNode(star, ROOT_NODE_ID, '', 'Empty');
      await vi.waitFor(() => expect(client.lastError).toContain('empty'));
      expect(client.lastErrorObject?.name).toBe('InvalidArgumentError');

      // too long (31 chars)
      client.callStarEnsureNode(star, ROOT_NODE_ID, 'northwind-traders-international', 'Long');
      await vi.waitFor(() => expect(client.lastError).toContain('30 characters or fewer'));
      expect(client.lastErrorObject?.name).toBe('InvalidArgumentError');

      // uppercase
      client.callStarEnsureNode(star, ROOT_NODE_ID, 'MyNode', 'Upper');
      await vi.waitFor(() => expect(client.lastError).toContain('lowercase'));
      expect(client.lastErrorObject?.name).toBe('InvalidArgumentError');

      // underscores
      client.callStarEnsureNode(star, ROOT_NODE_ID, 'my_node', 'Underscore');
      await vi.waitFor(() => expect(client.lastError).toContain('lowercase'));
      expect(client.lastErrorObject?.name).toBe('InvalidArgumentError');

      // leading hyphen
      client.callStarEnsureNode(star, ROOT_NODE_ID, '-leading', 'Leading');
      await vi.waitFor(() => expect(client.lastError).toContain('leading'));
      expect(client.lastErrorObject?.name).toBe('InvalidArgumentError');

      // trailing hyphen
      client.callStarEnsureNode(star, ROOT_NODE_ID, 'trailing-', 'Trailing');
      await vi.waitFor(() => expect(client.lastError).toContain('trailing'));
      expect(client.lastErrorObject?.name).toBe('InvalidArgumentError');

      client[Symbol.dispose]();
    });

    it('accepts valid slugs: single char, max length, hyphens in middle', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      // Single character
      client.callStarEnsureNode(star, ROOT_NODE_ID, 'a', 'A');
      await vi.waitFor(() => {
        expect(client.lastResult).toBeDefined();
        expect(client.lastError).toBeUndefined();
      });

      // Max length (30 chars)
      const maxSlug = 'a' + 'b'.repeat(28) + 'c';
      client.callStarEnsureNode(star, ROOT_NODE_ID, maxSlug, 'Max');
      await vi.waitFor(() => {
        expect(client.lastResult).toBeDefined();
        expect(client.lastError).toBeUndefined();
      });

      // Hyphens in middle
      client.callStarEnsureNode(star, ROOT_NODE_ID, 'my-cool-node', 'Cool');
      await vi.waitFor(() => {
        expect(client.lastResult).toBeDefined();
        expect(client.lastError).toBeUndefined();
      });

      client[Symbol.dispose]();
    });

    it('caps a node slug at 30 characters, the scope grammar', async () => {
      // In-lane: the cap is the shared slug predicate, run before the tree is touched.
      const star = uniqueStar();
      const { client } = await adminClient(star);

      client.callStarEnsureNode(star, ROOT_NODE_ID, 'northwind-traders-international', 'Northwind'); // 31
      await vi.waitFor(() => expect(client.lastError).toContain('30 characters or fewer'));
      expect(client.lastErrorObject?.name).toBe('InvalidArgumentError');

      // Positive control. The initiator clears the previous error, so this cannot pass on it.
      client.callStarEnsureNode(star, ROOT_NODE_ID, 'warehouse-management-system', 'Warehouse'); // 27
      await vi.waitFor(() => {
        expect(client.lastResult).toBeDefined();
        expect(client.lastError).toBeUndefined();
      });

      client[Symbol.dispose]();
    });
  });

  // ─── Slug Uniqueness ──────────────────────────────────────────────

  describe('slug uniqueness', () => {
    it('rejects duplicate slugs under same parent, allows same slug under different parents', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      client.callStarEnsureNode(star, ROOT_NODE_ID, 'sales', 'Sales');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const salesId = client.lastResult as string;

      // Duplicate under same parent → rejected
      client.callStarEnsureNode(star, ROOT_NODE_ID, 'sales', 'Sales 2');
      await vi.waitFor(() => expect(client.lastError).toContain("Slug 'sales' already exists"));
      expect(client.lastErrorObject?.name).toBe('SlugTakenError');

      // Same slug under different parent → allowed
      client.callStarEnsureNode(star, salesId, 'sales', 'Sub-Sales');
      await vi.waitFor(() => {
        expect(client.lastResult).toBeDefined();
        expect(client.lastError).toBeUndefined();
      });

      client[Symbol.dispose]();
    });
  });

  // ─── Cycle Detection ──────────────────────────────────────────────

  describe('cycle detection', () => {
    it('rejects cycles, allows diamonds', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      // Build: root → A → B
      client.callStarEnsureNode(star, ROOT_NODE_ID, 'node-a', 'A');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const aId = client.lastResult as string;

      client.callStarEnsureNode(star, aId, 'node-b', 'B');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const bId = client.lastResult as string;

      // B → A would create a cycle → rejected
      client.callStarAddEdge(star, bId, aId);
      await vi.waitFor(() => expect(client.lastError).toContain('cycle'));
      expect(client.lastErrorObject?.name).toBe('InvalidArgumentError');

      // Diamond is fine: root → B (B already exists under A, adding from root is fine)
      client.callStarAddEdge(star, ROOT_NODE_ID, bId);
      await vi.waitFor(() => {
        expect(client.callCompleted).toBe(true);
        expect(client.lastError).toBeUndefined();
      });

      client[Symbol.dispose]();
    });
  });

  // ─── Edge Idempotency ─────────────────────────────────────────────

  describe('edge idempotency', () => {
    it('addEdge on existing edge is a no-op', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      client.callStarEnsureNode(star, ROOT_NODE_ID, 'child', 'Child');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const childId = client.lastResult as string;

      // Add same edge again → no-op, no error
      client.callStarAddEdge(star, ROOT_NODE_ID, childId);
      await vi.waitFor(() => {
        expect(client.callCompleted).toBe(true);
        expect(client.lastError).toBeUndefined();
      });

      client[Symbol.dispose]();
    });

    it('removeEdge on non-existent edge is a no-op', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      client.callStarEnsureNode(star, ROOT_NODE_ID, 'node-x', 'X');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const xId = client.lastResult as string;

      client.callStarEnsureNode(star, ROOT_NODE_ID, 'node-y', 'Y');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const yId = client.lastResult as string;

      // No edge between X and Y → no-op
      client.callStarRemoveEdge(star, xId, yId);
      await vi.waitFor(() => {
        expect(client.callCompleted).toBe(true);
        expect(client.lastError).toBeUndefined();
      });

      client[Symbol.dispose]();
    });
  });

  // ─── Reparent ─────────────────────────────────────────────────────

  describe('reparentNode', () => {
    it('moves a node from one parent to another', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      client.callStarEnsureNode(star, ROOT_NODE_ID, 'old-parent', 'Old');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const oldId = client.lastResult as string;

      client.callStarEnsureNode(star, ROOT_NODE_ID, 'new-parent', 'New');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const newId = client.lastResult as string;

      client.callStarEnsureNode(star, oldId, 'child', 'Child');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const childId = client.lastResult as string;

      client.callStarReparentNode(star, childId, oldId, newId);
      await vi.waitFor(() => {
        expect(client.callCompleted).toBe(true);
        expect(client.lastError).toBeUndefined();
      });

      // Verify: child now under newId, not oldId
      client.callStarOrgTreeGetState(star);
      await vi.waitFor(() => {
        const state = client.lastResult as OrgNodes;
        expect((state[childId]?.value.parents.includes(newId) ?? false)).toBe(true);
        expect((state[childId]?.value.parents.includes(oldId) ?? false)).toBe(false);
      });

      client[Symbol.dispose]();
    });

    it('throws if old edge does not exist', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      client.callStarEnsureNode(star, ROOT_NODE_ID, 'node-p', 'P');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const pId = client.lastResult as string;

      client.callStarEnsureNode(star, ROOT_NODE_ID, 'node-q', 'Q');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const qId = client.lastResult as string;

      client.callStarEnsureNode(star, ROOT_NODE_ID, 'node-r', 'R');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const rId = client.lastResult as string;

      // pId → qId edge doesn't exist, and Q is not under R either. A move whose node is already
      // under the new parent resolves instead, as a repeat does.
      client.callStarReparentNode(star, qId, pId, rId);
      await vi.waitFor(() => {
        expect(client.lastError).toContain('does not exist');
        expect(client.lastErrorObject?.name).toBe('InvalidArgumentError');
      });

      client[Symbol.dispose]();
    });
  });

  // ─── Soft Delete ──────────────────────────────────────────────────

  describe('soft delete', () => {
    // MUTATION: keep a deleted node in the tree's view → the node is still in the state.
    it('deleteNode takes the node out of the tree, and undeleteNode brings it back', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      client.callStarEnsureNode(star, ROOT_NODE_ID, 'temp', 'Temp');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const tempId = client.lastResult as string;

      // Delete
      client.callStarDeleteNode(star, tempId);
      await vi.waitFor(() => {
        expect(client.callCompleted).toBe(true);
        expect(client.lastError).toBeUndefined();
      });

      client.callStarOrgTreeGetState(star);
      await vi.waitFor(() => {
        const state = client.lastResult as OrgNodes;
        expect(Object.hasOwn(state, ROOT_NODE_ID)).toBe(true);
        expect(Object.hasOwn(state, tempId)).toBe(false);
      });

      // Undelete
      client.callStarUndeleteNode(star, tempId);
      await vi.waitFor(() => {
        expect(client.callCompleted).toBe(true);
        expect(client.lastError).toBeUndefined();
      });

      client.callStarOrgTreeGetState(star);
      await vi.waitFor(() => {
        const state = client.lastResult as OrgNodes;
        expect(Object.hasOwn(state, tempId)).toBe(true);
      });

      client[Symbol.dispose]();
    });

    it('deleteNode is idempotent — already deleted is a no-op', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      client.callStarEnsureNode(star, ROOT_NODE_ID, 'idem', 'Idem');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const id = client.lastResult as string;

      client.callStarDeleteNode(star, id);
      await vi.waitFor(() => expect(client.callCompleted).toBe(true));

      // Delete again → no-op, no error
      client.callStarDeleteNode(star, id);
      await vi.waitFor(() => {
        expect(client.callCompleted).toBe(true);
        expect(client.lastError).toBeUndefined();
      });

      client[Symbol.dispose]();
    });

    it('undeleteNode is idempotent — not deleted is a no-op', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      client.callStarEnsureNode(star, ROOT_NODE_ID, 'alive', 'Alive');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const id = client.lastResult as string;

      // Undelete a non-deleted node → no-op
      client.callStarUndeleteNode(star, id);
      await vi.waitFor(() => {
        expect(client.callCompleted).toBe(true);
        expect(client.lastError).toBeUndefined();
      });

      client[Symbol.dispose]();
    });

    it('undeleteNode throws on root', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      client.callStarUndeleteNode(star, ROOT_NODE_ID);
      await vi.waitFor(() => {
        expect(client.lastError).toContain('Cannot undelete root node');
        expect(client.lastErrorObject?.name).toBe('InvalidArgumentError');
      });

      client[Symbol.dispose]();
    });

    // A deleted node is no node of the tree until it is undeleted, so a call naming it is told
    // what a call naming a node the tree never held is told.
    // MUTATION: keep a deleted node in the tree's view → each call succeeds.
    it('a create under a deleted node, and a rename and a relabel of one, answer that the node was not found', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      client.callStarEnsureNode(star, ROOT_NODE_ID, 'parent-del', 'Parent');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const parentId = client.lastResult as string;

      client.callStarDeleteNode(star, parentId);
      await vi.waitFor(() => expect(client.callCompleted).toBe(true));
      expect(client.lastError).toBeUndefined();

      client.callStarEnsureNode(star, parentId, 'child-of-del', 'Child');
      await vi.waitFor(() => expect(client.lastError).toContain(`Node ${parentId} not found`));
      expect(client.lastErrorObject?.name).toBe('NodeNotFoundError');

      client.callStarRenameNode(star, parentId, 'renamed-del');
      await vi.waitFor(() => expect(client.lastError).toContain(`Node ${parentId} not found`));
      expect(client.lastErrorObject?.name).toBe('NodeNotFoundError');

      client.callStarRelabelNode(star, parentId, 'Renamed Label');
      await vi.waitFor(() => expect(client.lastError).toContain(`Node ${parentId} not found`));
      expect(client.lastErrorObject?.name).toBe('NodeNotFoundError');

      client[Symbol.dispose]();
    });

    // MUTATION: climb through a deleted node → the grant at A still reaches B.
    it('a grant on a deleted node stops applying beneath it, and applies again once the node is back', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      // Someone who holds nothing but the grant: an admin of the Star reads everything regardless.
      const member = `member-${crypto.randomUUID()}`;

      // Build: root → A → B
      client.callStarEnsureNode(star, ROOT_NODE_ID, 'node-a', 'A');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const aId = client.lastResult as string;

      client.callStarEnsureNode(star, aId, 'node-b', 'B');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const bId = client.lastResult as string;

      const holdsWriteAtB = async (): Promise<boolean> =>
        await client.lmz.callAsync('STAR', star, (client.ctn() as any).resources.orgTree().checkPermission(bId, 'write', member)) as boolean;

      await treeCall(client, star, (t) => t.setPermission(aId, member, 'write'));
      expect(await holdsWriteAtB()).toBe(true);

      await treeCall(client, star, (t) => t.deleteNode(aId));
      expect(await holdsWriteAtB()).toBe(false);

      await treeCall(client, star, (t) => t.undeleteNode(aId));
      expect(await holdsWriteAtB()).toBe(true);

      client[Symbol.dispose]();
    });
  });

  // ─── Label Validation ─────────────────────────────────────────────

  describe('relabelNode validation', () => {
    it('rejects empty and >500 char labels', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      client.callStarEnsureNode(star, ROOT_NODE_ID, 'labeled', 'Label');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const nodeId = client.lastResult as string;

      client.callStarRelabelNode(star, nodeId, '');
      await vi.waitFor(() => expect(client.lastError).toContain('empty'));
      expect(client.lastErrorObject?.name).toBe('InvalidArgumentError');

      client.callStarRelabelNode(star, nodeId, 'x'.repeat(501));
      await vi.waitFor(() => expect(client.lastError).toContain('500'));
      expect(client.lastErrorObject?.name).toBe('InvalidArgumentError');

      client[Symbol.dispose]();
    });
  });

  // ─── Permission CRUD ──────────────────────────────────────────────

  describe('permission CRUD', () => {
    it('setPermission, checkPermission, getEffectivePermission, revokePermission', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      // Resolve for a distinct, non-admin subject, so the tier under test is the grant this test
      // sets and nothing else. The Star's admin (caller) performs the grants, passing the DAG
      // through the dominion bypass rather than a grant of its own.
      const testSub = crypto.randomUUID();

      client.callStarEnsureNode(star, ROOT_NODE_ID, 'secured', 'Secured');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const nodeId = client.lastResult as string;

      // Grant read
      client.callStarSetPermission(star, nodeId, testSub, 'read');
      await vi.waitFor(() => {
        expect(client.callCompleted).toBe(true);
        expect(client.lastError).toBeUndefined();
      });

      client.callStarCheckPermission(star, nodeId, 'read', testSub);
      await vi.waitFor(() => expect(client.lastResult).toBe(true));

      client.callStarCheckPermission(star, nodeId, 'write', testSub);
      await vi.waitFor(() => expect(client.lastResult).toBe(false));

      client.callStarGetEffectivePermission(star, nodeId, testSub);
      await vi.waitFor(() => expect(client.lastResult).toBe('read'));

      // Upgrade to write via upsert
      client.callStarSetPermission(star, nodeId, testSub, 'write');
      await vi.waitFor(() => expect(client.callCompleted).toBe(true));

      client.callStarCheckPermission(star, nodeId, 'write', testSub);
      await vi.waitFor(() => expect(client.lastResult).toBe(true));

      // Revoke
      client.callStarRevokePermission(star, nodeId, testSub);
      await vi.waitFor(() => expect(client.callCompleted).toBe(true));

      // No grant → checkPermission resolves false (it delegates to
      // resolvePermission and does NOT use the scope-admin bypass).
      client.callStarCheckPermission(star, nodeId, 'admin', testSub);
      await vi.waitFor(() => expect(client.lastResult).toBe(false));

      client[Symbol.dispose]();
    });

    it('revokePermission is idempotent — no grant is a no-op', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      client.callStarEnsureNode(star, ROOT_NODE_ID, 'no-perm', 'No Perm');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const nodeId = client.lastResult as string;

      // Revoke non-existent grant → no-op
      client.callStarRevokePermission(star, nodeId, 'nobody-sub');
      await vi.waitFor(() => {
        expect(client.callCompleted).toBe(true);
        expect(client.lastError).toBeUndefined();
      });

      client[Symbol.dispose]();
    });

    it('setPermission replaces existing tier (upsert)', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      // Distinct subject — see the CRUD test above.
      const testSub = crypto.randomUUID();

      client.callStarEnsureNode(star, ROOT_NODE_ID, 'upsert-test', 'Upsert');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const nodeId = client.lastResult as string;

      // Grant admin, then downgrade to read
      client.callStarSetPermission(star, nodeId, testSub, 'admin');
      await vi.waitFor(() => expect(client.callCompleted).toBe(true));

      client.callStarSetPermission(star, nodeId, testSub, 'read');
      await vi.waitFor(() => expect(client.callCompleted).toBe(true));

      client.callStarGetEffectivePermission(star, nodeId, testSub);
      await vi.waitFor(() => expect(client.lastResult).toBe('read'));

      client[Symbol.dispose]();
    });
  });

  // ─── Permission Rolldown ──────────────────────────────────────────

  describe('permission rolldown', () => {
    it('grant on root → all descendants, highest from any path wins', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      // Resolve for a distinct subject, holding only the grants this test writes.
      const sub = crypto.randomUUID();

      // Build: root → A → C, root → B → C (diamond), C → D
      client.callStarEnsureNode(star, ROOT_NODE_ID, 'branch-a', 'A');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const aId = client.lastResult as string;

      client.callStarEnsureNode(star, ROOT_NODE_ID, 'branch-b', 'B');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const bId = client.lastResult as string;

      client.callStarEnsureNode(star, aId, 'team-c', 'C');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const cId = client.lastResult as string;

      client.callStarAddEdge(star, bId, cId); // diamond
      await vi.waitFor(() => expect(client.callCompleted).toBe(true));

      client.callStarEnsureNode(star, cId, 'project-d', 'D');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const dId = client.lastResult as string;

      // Grant write on A, read on B
      client.callStarSetPermission(star, aId, sub, 'write');
      await vi.waitFor(() => expect(client.callCompleted).toBe(true));

      client.callStarSetPermission(star, bId, sub, 'read');
      await vi.waitFor(() => expect(client.callCompleted).toBe(true));

      // C: write via A (highest), read via B → effective: write
      client.callStarGetEffectivePermission(star, cId, sub);
      await vi.waitFor(() => expect(client.lastResult).toBe('write'));

      // D: write rolls down from A through C
      client.callStarGetEffectivePermission(star, dId, sub);
      await vi.waitFor(() => expect(client.lastResult).toBe('write'));

      // Grant on root → all descendants
      client.callStarSetPermission(star, ROOT_NODE_ID, sub, 'admin');
      await vi.waitFor(() => expect(client.callCompleted).toBe(true));

      client.callStarGetEffectivePermission(star, dId, sub);
      await vi.waitFor(() => expect(client.lastResult).toBe('admin'));

      client[Symbol.dispose]();
    });

    it('no grant on any ancestor → denied', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);
      // Distinct subject — see the CRUD test above.
      const testSub = crypto.randomUUID();

      client.callStarEnsureNode(star, ROOT_NODE_ID, 'isolated', 'Isolated');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const nodeId = client.lastResult as string;

      // No grants at all → null effective, false check
      client.callStarGetEffectivePermission(star, nodeId, testSub);
      await vi.waitFor(() => expect(client.lastResult).toBeNull());

      client.callStarCheckPermission(star, nodeId, 'read', testSub);
      await vi.waitFor(() => expect(client.lastResult).toBe(false));

      client[Symbol.dispose]();
    });
  });

  // ─── getState permissions ─────────────────────────────────────────

  describe('getState includes grants', () => {
    it('a node\'s grants hold every direct grant there, for every subject', async () => {
      const star = uniqueStar();
      const { client, payload } = await adminClient(star);

      client.callStarEnsureNode(star, ROOT_NODE_ID, 'perms-node', 'Perms');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const nodeId = client.lastResult as string;

      client.callStarSetPermission(star, nodeId, payload.sub, 'write');
      await vi.waitFor(() => expect(client.callCompleted).toBe(true));

      client.callStarSetPermission(star, nodeId, 'other-sub', 'read');
      await vi.waitFor(() => expect(client.callCompleted).toBe(true));

      client.callStarOrgTreeGetState(star);
      await vi.waitFor(() => {
        const state = client.lastResult as OrgNodes;
        expect(state[nodeId]?.value.grants).toEqual({ [payload.sub]: { permission: 'write', profileId: payload.profileId }, 'other-sub': { permission: 'read' } });
      });

      client[Symbol.dispose]();
    });

    it('returns a COPY — editing what it hands back changes no permission decision', async () => {
      // `getState` is reachable from the wire past the `resources` door, and the walk past a gate runs any
      // method the returned value carries, an array's `push` included. Returned by reference, the
      // nodes ARE what every permission decision reads, so a member holding `admin` at one node could
      // make it the root's parent inside one chain — and then pass `setPermission`'s own check at
      // the root to make it durable.
      const star = uniqueStar();
      const { client: admin } = await adminClient(star);
      admin.callStarEnsureNode(star, ROOT_NODE_ID, 'seed', 'Seed'); // the tree exists before the member arrives
      await vi.waitFor(() => expect(admin.lastResult).toBeDefined());
      const seed = admin.lastResult as string;

      const { client: user, payload } = await userClient(star, '');
      admin.callStarSetPermission(star, seed, payload.sub, 'admin');
      await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
      expect(admin.lastError).toBeUndefined();
      user.resetResults();
      const edit = (user.ctn<Star>() as any).resources.orgTree().getState()[ROOT_NODE_ID].value.parents.push(seed);
      user.lmz.call('STAR', star, edit, user.ctn().handleResult(edit));
      await vi.waitFor(() => expect(user.callCompleted).toBe(true));
      // The chain RAN — so the refusal below is the copy at work, not a walk rule refusing `push`.
      expect(user.lastError).toBeUndefined();
      // A node's next write is built from what the tree holds, so a parent pushed onto that would
      // be written with it: the root would sit under the member's own node.
      await treeCall(admin, star, (t) => t.relabelNode(ROOT_NODE_ID, 'Root, relabelled'));
      admin[Symbol.dispose]();

      user.callStarSetPermission(star, ROOT_NODE_ID, payload.sub, 'admin');
      await vi.waitFor(() => expect(user.callCompleted).toBe(true));
      expect(user.lastError ?? 'no error — the member granted themselves admin at the root')
        .toContain('admin permission required');

      user[Symbol.dispose]();
    });

    // Every other public read that hands back an object, edited the same way inside one chain. Each
    // edit is the one that would matter if the read returned what the tree decides with: a parent
    // added to B's ancestors would let the member's `admin` at A reach B, a child added to A's
    // descendants would change what the tree reports, and an id added to `allowed` would change the
    // next verdict if the sets were kept. The tree's own answers must not move.
    it.each([
      ['getNodeAncestors', (ot: any, a: string, b: string) => ot.getNodeAncestors(b).add(a)],
      ['getNodeDescendants', (ot: any, a: string, b: string) => ot.getNodeDescendants(a).add(b)],
      ['evaluatePermissions', (ot: any, _a: string, b: string, sub: string) => ot.evaluatePermissions([b], 'admin', sub, false).allowed.add(b)],
    ])('%s returns a COPY — editing it moves no verdict and no later answer', async (_name, edit) => {
      const star = uniqueStar();
      const { client: admin, accessToken } = await adminClient(star);
      const a = crypto.randomUUID();
      await treeCall(admin, star, (t) => t.ensureNode(a, ROOT_NODE_ID, 'a', 'A'));
      const b = crypto.randomUUID();
      await treeCall(admin, star, (t) => t.ensureNode(b, ROOT_NODE_ID, 'b', 'B'));
      // A child under A, so A's descendants are a set the tree keeps — an empty answer would be
      // built fresh whatever the read returned, and could not show an edit landing.
      const c = crypto.randomUUID();
      await treeCall(admin, star, (t) => t.ensureNode(c, a, 'c', 'C'));
      const { client: user, payload } = await userClient(star, accessToken);
      await treeCall(admin, star, (t) => t.setPermission(a, payload.sub, 'admin'));

      user.resetResults();
      const chain = edit((user.ctn<Star>() as any).resources.orgTree(), a, b, payload.sub);
      user.lmz.call('STAR', star, chain, user.ctn().handleResult(chain));
      await vi.waitFor(() => expect(user.callCompleted).toBe(true));
      expect(user.lastError).toBeUndefined(); // the chain ran, so what follows is the copy at work

      // The verdict: the member's `admin` at A still does not reach its sibling B.
      user.callStarSetPermission(star, b, payload.sub, 'admin');
      await vi.waitFor(() => expect(user.callCompleted).toBe(true));
      expect(user.lastError ?? 'no error — the edit let the member grant itself admin at B')
        .toContain('admin permission required');
      // The later answers: B has no ancestor A, A no descendant B, and B is still denied.
      const tree = (admin.ctn<Star>() as any).resources.orgTree();
      expect([...await admin.lmz.callAsync('STAR', star, tree.getNodeAncestors(b)) as Set<string>]).toEqual([ROOT_NODE_ID]);
      expect([...await admin.lmz.callAsync('STAR', star, tree.getNodeDescendants(a)) as Set<string>]).toEqual([c]);
      const verdict = await admin.lmz.callAsync('STAR', star, tree.evaluatePermissions([b], 'admin', payload.sub, false)) as { allowed: Set<string>; denied: Set<string> };
      expect([...verdict.allowed]).toEqual([]);
      expect([...verdict.denied]).toEqual([b]);

      admin[Symbol.dispose](); user[Symbol.dispose]();
    });
  });

  // ─── Authorization Enforcement ────────────────────────────────────

  describe('authorization enforcement', () => {
    it('scope admin (claims.access.scopeAdmin) bypasses DAG checks', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      // Scope admin can create nodes without any DAG grants
      client.callStarEnsureNode(star, ROOT_NODE_ID, 'admin-created', 'Admin');
      await vi.waitFor(() => {
        expect(client.lastResult).toBeDefined();
        expect(client.lastError).toBeUndefined();
      });

      client[Symbol.dispose]();
    });

    it('non-admin without DAG write cannot create nodes', async () => {
      const star = uniqueStar();
      const { client: admin, payload: adminPayload } = await adminClient(star);

      // Initialize tree with admin
      admin.callStarEnsureNode(star, ROOT_NODE_ID, 'dept', 'Dept');
      await vi.waitFor(() => expect(admin.lastResult).toBeDefined());
      admin[Symbol.dispose]();

      // Create non-admin user
      const { client: user } = await userClient(star, '');
      user.callStarEnsureNode(star, ROOT_NODE_ID, 'unauthorized', 'Nope');
      await vi.waitFor(() => {
        expect(user.lastError).toContain('write permission required');
      });

      user[Symbol.dispose]();
    });

    it('user with DAG write can create child nodes', async () => {
      const star = uniqueStar();
      const { client: admin } = await adminClient(star);

      // Create a node and grant write on it
      admin.callStarEnsureNode(star, ROOT_NODE_ID, 'writable', 'Writable');
      await vi.waitFor(() => expect(admin.lastResult).toBeDefined());
      const nodeId = admin.lastResult as string;

      // Create non-admin user
      const adminBrowser = new Browser();
      const { accessToken: adminToken } = await foundAndLogin(adminBrowser, star, ownerOf(adminOf(star)));
      const userBrowser = new Browser();
      await createSubject(adminBrowser, star, adminToken, 'writer@example.com');
      const { client: writer, payload: writerPayload } = await createInvitedClient(
        NebulaClientTest, userBrowser, star, star, 'writer@example.com',
      );

      // Grant write on nodeId to the writer
      admin.callStarSetPermission(star, nodeId, writerPayload.sub, 'write');
      await vi.waitFor(() => expect(admin.callCompleted).toBe(true));

      // Writer creates child → succeeds
      writer.callStarEnsureNode(star, nodeId, 'child-node', 'Child');
      await vi.waitFor(() => {
        expect(writer.lastResult).toBeDefined();
        expect(writer.lastError).toBeUndefined();
      });

      admin[Symbol.dispose]();
      writer[Symbol.dispose]();
    });

    it('write permission does not allow granting permissions (requires admin)', async () => {
      const star = uniqueStar();
      const { client: admin } = await adminClient(star);

      admin.callStarEnsureNode(star, ROOT_NODE_ID, 'restricted', 'Restricted');
      await vi.waitFor(() => expect(admin.lastResult).toBeDefined());
      const nodeId = admin.lastResult as string;

      // Create non-admin user with write access
      const adminBrowser = new Browser();
      const { accessToken: adminToken } = await foundAndLogin(adminBrowser, star, ownerOf(adminOf(star)));
      const userBrowser = new Browser();
      await createSubject(adminBrowser, star, adminToken, 'writer2@example.com');
      const { client: writer, payload: writerPayload } = await createInvitedClient(
        NebulaClientTest, userBrowser, star, star, 'writer2@example.com',
      );

      admin.callStarSetPermission(star, nodeId, writerPayload.sub, 'write');
      await vi.waitFor(() => expect(admin.callCompleted).toBe(true));

      // Writer tries to grant permissions → denied (needs admin)
      writer.callStarSetPermission(star, nodeId, 'someone-else', 'read');
      await vi.waitFor(() => {
        expect(writer.lastError).toContain('admin permission required');
      });

      admin[Symbol.dispose]();
      writer[Symbol.dispose]();
    });

    it('addEdge requires admin on the child — write grant cannot self-promote via grafting', async () => {
      const star = uniqueStar();
      const { client: admin } = await adminClient(star);

      // Build: root → mallory-home; root → victim
      admin.callStarEnsureNode(star, ROOT_NODE_ID, 'mallory-home', 'Mallory Home');
      await vi.waitFor(() => expect(admin.lastResult).toBeDefined());
      const homeId = admin.lastResult as string;

      admin.callStarEnsureNode(star, ROOT_NODE_ID, 'victim', 'Victim');
      await vi.waitFor(() => expect(admin.lastResult).toBeDefined());
      const victimId = admin.lastResult as string;

      // Mallory: non-admin, admin on her own node, write (Approach-1
      // collaborator tier) on victim
      const adminBrowser = new Browser();
      const { accessToken: adminToken } = await foundAndLogin(adminBrowser, star, ownerOf(adminOf(star)));
      const malloryBrowser = new Browser();
      await createSubject(adminBrowser, star, adminToken, 'mallory@example.com');
      const { client: mallory, payload: malloryPayload } = await createInvitedClient(
        NebulaClientTest, malloryBrowser, star, star, 'mallory@example.com',
      );

      admin.callStarSetPermission(star, homeId, malloryPayload.sub, 'admin');
      await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
      admin.callStarSetPermission(star, victimId, malloryPayload.sub, 'write');
      await vi.waitFor(() => expect(admin.callCompleted).toBe(true));

      // write on the child is NOT enough — the graft would cascade Mallory's
      // admin on mallory-home onto victim's subtree (write → admin promotion)
      mallory.callStarAddEdge(star, homeId, victimId);
      await vi.waitFor(() => {
        expect(mallory.lastError).toContain('admin permission required');
      });

      // admin on the child IS enough (the share-accept flow's accept step)
      admin.callStarSetPermission(star, victimId, malloryPayload.sub, 'admin');
      await vi.waitFor(() => expect(admin.callCompleted).toBe(true));

      mallory.callStarAddEdge(star, homeId, victimId);
      await vi.waitFor(() => {
        expect(mallory.callCompleted).toBe(true);
        expect(mallory.lastError).toBeUndefined();
      });

      admin[Symbol.dispose]();
      mallory[Symbol.dispose]();
    });

    it('reparentNode requires admin on the child — same access-widening as addEdge', async () => {
      const star = uniqueStar();
      const { client: admin } = await adminClient(star);

      // Build: root → mallory-home; root → src → child
      admin.callStarEnsureNode(star, ROOT_NODE_ID, 'mallory-home', 'Mallory Home');
      await vi.waitFor(() => expect(admin.lastResult).toBeDefined());
      const homeId = admin.lastResult as string;

      admin.callStarEnsureNode(star, ROOT_NODE_ID, 'src', 'Source');
      await vi.waitFor(() => expect(admin.lastResult).toBeDefined());
      const srcId = admin.lastResult as string;

      admin.callStarEnsureNode(star, srcId, 'child', 'Child');
      await vi.waitFor(() => expect(admin.lastResult).toBeDefined());
      const childId = admin.lastResult as string;

      const adminBrowser = new Browser();
      const { accessToken: adminToken } = await foundAndLogin(adminBrowser, star, ownerOf(adminOf(star)));
      const malloryBrowser = new Browser();
      await createSubject(adminBrowser, star, adminToken, 'mallory@example.com');
      const { client: mallory, payload: malloryPayload } = await createInvitedClient(
        NebulaClientTest, malloryBrowser, star, star, 'mallory@example.com',
      );

      // Mallory: admin on her home (the new parent — admin ⊇ write), write on
      // the old parent. write@child cascades from write@src; she lacks admin@child.
      admin.callStarSetPermission(star, homeId, malloryPayload.sub, 'admin');
      await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
      admin.callStarSetPermission(star, srcId, malloryPayload.sub, 'write');
      await vi.waitFor(() => expect(admin.callCompleted).toBe(true));

      // write on both parents is NOT enough — the move would cascade Mallory's
      // admin on mallory-home onto child's subtree (write → admin promotion).
      mallory.callStarReparentNode(star, childId, srcId, homeId);
      await vi.waitFor(() => {
        expect(mallory.lastError).toContain('admin permission required');
      });

      // admin on the child IS enough.
      admin.callStarSetPermission(star, childId, malloryPayload.sub, 'admin');
      await vi.waitFor(() => expect(admin.callCompleted).toBe(true));

      mallory.callStarReparentNode(star, childId, srcId, homeId);
      await vi.waitFor(() => {
        expect(mallory.callCompleted).toBe(true);
        expect(mallory.lastError).toBeUndefined();
      });

      admin[Symbol.dispose]();
      mallory[Symbol.dispose]();
    });
  });

  // ─── Traversal ────────────────────────────────────────────────────

  describe('traversal', () => {
    it('getNodeAncestors and getNodeDescendants', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      // Build: root → A → B → C
      client.callStarEnsureNode(star, ROOT_NODE_ID, 'anc-a', 'A');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const aId = client.lastResult as string;

      client.callStarEnsureNode(star, aId, 'anc-b', 'B');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const bId = client.lastResult as string;

      client.callStarEnsureNode(star, bId, 'anc-c', 'C');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const cId = client.lastResult as string;

      // Ancestors of C = {B, A, root}
      client.callStarGetNodeAncestors(star, cId);
      await vi.waitFor(() => {
        const ancestors = client.lastResult as Set<string>;
        expect(ancestors).toBeInstanceOf(Set);
        expect(ancestors.has(bId)).toBe(true);
        expect(ancestors.has(aId)).toBe(true);
        expect(ancestors.has(ROOT_NODE_ID)).toBe(true);
        expect(ancestors.has(cId)).toBe(false); // excludes self
      });

      // Descendants of root = {A, B, C}
      client.callStarGetNodeDescendants(star, ROOT_NODE_ID);
      await vi.waitFor(() => {
        const descendants = client.lastResult as Set<string>;
        expect(descendants.has(aId)).toBe(true);
        expect(descendants.has(bId)).toBe(true);
        expect(descendants.has(cId)).toBe(true);
        expect(descendants.has(ROOT_NODE_ID)).toBe(false); // excludes self
      });

      client[Symbol.dispose]();
    });
  });

  // ─── Rename with Slug Uniqueness ──────────────────────────────────

  describe('renameNode slug uniqueness', () => {
    it('checks uniqueness under every parent of the node', async () => {
      const star = uniqueStar();
      const { client } = await adminClient(star);

      // root → A, root → B (sibling)
      client.callStarEnsureNode(star, ROOT_NODE_ID, 'rename-a', 'A');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());
      const aId = client.lastResult as string;

      client.callStarEnsureNode(star, ROOT_NODE_ID, 'rename-b', 'B');
      await vi.waitFor(() => expect(client.lastResult).toBeDefined());

      // Rename A to B's slug → conflict under root
      client.callStarRenameNode(star, aId, 'rename-b');
      await vi.waitFor(() => {
        expect(client.lastError).toContain("Slug 'rename-b' already exists");
        expect(client.lastErrorObject?.name).toBe('SlugTakenError');
      });

      // Rename to a unique slug → succeeds
      client.callStarRenameNode(star, aId, 'renamed-a');
      await vi.waitFor(() => {
        expect(client.callCompleted).toBe(true);
        expect(client.lastError).toBeUndefined();
      });

      client[Symbol.dispose]();
    });
  });

  // ─── Bootstrap Flow ───────────────────────────────────────────────

  describe('bootstrap flow', () => {
    it('scope admin builds tree and delegates via setPermission', async () => {
      const star = uniqueStar();
      const { client: admin } = await adminClient(star);

      // Scope admin creates structure (no DAG grants needed — the claims.access.scopeAdmin bypass)
      admin.callStarEnsureNode(star, ROOT_NODE_ID, 'org', 'Organization');
      await vi.waitFor(() => expect(admin.lastResult).toBeDefined());
      const orgId = admin.lastResult as string;

      admin.callStarEnsureNode(star, orgId, 'team', 'Team');
      await vi.waitFor(() => expect(admin.lastResult).toBeDefined());
      const teamId = admin.lastResult as string;

      // Create a user and delegate admin on team subtree
      const adminBrowser = new Browser();
      const { accessToken: adminToken } = await foundAndLogin(adminBrowser, star, ownerOf(adminOf(star)));
      const userBrowser = new Browser();
      await createSubject(adminBrowser, star, adminToken, 'lead@example.com');
      const { client: lead, payload: leadPayload } = await createInvitedClient(
        NebulaClientTest, userBrowser, star, star, 'lead@example.com',
      );

      // Scope admin grants admin on team to lead
      admin.callStarSetPermission(star, teamId, leadPayload.sub, 'admin');
      await vi.waitFor(() => expect(admin.callCompleted).toBe(true));

      // Lead can now create nodes under team (via DAG admin rolldown)
      lead.callStarEnsureNode(star, teamId, 'project', 'Project');
      await vi.waitFor(() => {
        expect(lead.lastResult).toBeDefined();
        expect(lead.lastError).toBeUndefined();
      });
      const projectId = lead.lastResult as string;

      // Lead can grant permissions within their subtree
      lead.callStarSetPermission(star, projectId, 'dev-sub', 'write');
      await vi.waitFor(() => {
        expect(lead.callCompleted).toBe(true);
        expect(lead.lastError).toBeUndefined();
      });

      // Lead cannot create nodes outside their subtree (under org directly)
      lead.callStarEnsureNode(star, orgId, 'rogue', 'Rogue');
      await vi.waitFor(() => {
        expect(lead.lastError).toContain('write permission required');
      });

      admin[Symbol.dispose]();
      lead[Symbol.dispose]();
    });
  });

  // ─── Universe Admin Cross-Access ──────────────────────────────────

  describe('universe admin (wildcard JWT) has full DAG access', () => {
    // Two admins: the Star's own, then the universe's owner, whose client holds aud = the UNIVERSE
    // while acting on a STAR DO — admission via the *dominion* branch (its host's scope sits above
    // the callee), which is what "universe admin has full DAG access to a descendant Star" means.
    it('universe admin bypasses all DAG checks via the scope-admin claim', async () => {
      const universe = `uni-${crypto.randomUUID().slice(0, 8)}`;
      const star = `${universe}.app.tenant-a`;

      // Admin at the star aud — creates the Star DO.
      const starBrowser = new Browser();
      const { client: starAdmin } = await adminClientAt(
        NebulaClientTest, starBrowser, star, star, adminOf(star),
      );
      starAdmin.callStarEnsureNode(star, ROOT_NODE_ID, 'star-node', 'Star Node');
      await vi.waitFor(() => expect(starAdmin.lastResult).toBeDefined());
      starAdmin[Symbol.dispose]();

      // The universe's own admin — who founded it above the star admin — with aud = the UNIVERSE,
      // reaching down into the Star.
      const uniBrowser = new Browser();
      const { client: uniAdmin, payload } = await universeAdminClient(
        NebulaClientTest, uniBrowser, universe, universe, ownerOf(adminOf(universe)),
      );
      // Guard the fixture: a star aud here would test the tenant branch, not cross-tier dominion.
      expect(payload.aud).toBe(universe);
      expect(payload.access?.authScope).toBe(`${universe}`);

      // Universe admin can create nodes (scope-admin bypass)
      uniAdmin.callStarEnsureNode(star, ROOT_NODE_ID, 'uni-node', 'Universe Node');
      await vi.waitFor(() => {
        expect(uniAdmin.lastResult).toBeDefined();
        expect(uniAdmin.lastError).toBeUndefined();
      });

      uniAdmin[Symbol.dispose]();
    });
  });

  // ─── evaluatePermissions batch eval ───────────
  describe('evaluatePermissions', () => {
    it('complete denied set; grant flips one; holdsDominion bypasses; Star DAG admin resolves allow-all', async () => {
      const star = uniqueStar();
      const { client: admin } = await adminClient(star);

      // Two sibling nodes under root.
      admin.callStarEnsureNode(star, ROOT_NODE_ID, 'n-a', 'A');
      await vi.waitFor(() => expect(admin.lastResult).toBeDefined());
      const nA = admin.lastResult as string;
      admin.callStarEnsureNode(star, ROOT_NODE_ID, 'n-b', 'B');
      await vi.waitFor(() => expect(admin.lastResult).toBeDefined());
      const nB = admin.lastResult as string;

      // A real non-admin subject, no grants yet.
      const { client: user, payload: userPayload } = await userClient(star, '', 'coach@example.com');
      const userSub = userPayload.sub;

      type Eval = { allowed: Set<string>; denied: Set<string> };

      // Non-admin, no grants → BOTH denied. The denied set must be COMPLETE
      // (>=2 in one call). Mutation: short-circuit on first denial → only nA
      // appears, size 1 → red (n2).
      admin.callStarEvaluatePermissions(star, [nA, nB], 'read', userSub, false);
      await vi.waitFor(() => expect(admin.lastResult).toBeDefined());
      let res = admin.lastResult as Eval;
      expect(res.allowed.size).toBe(0);
      expect(res.denied.has(nA)).toBe(true);
      expect(res.denied.has(nB)).toBe(true);
      expect(res.denied.size).toBe(2);

      // Grant read on nA → matches resolvePermission per node: allowed={nA}, denied={nB}.
      admin.callStarSetPermission(star, nA, userSub, 'read');
      await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
      admin.callStarEvaluatePermissions(star, [nA, nB], 'read', userSub, false);
      await vi.waitFor(() => expect(admin.lastResult).toBeDefined());
      res = admin.lastResult as Eval;
      expect(res.allowed.has(nA)).toBe(true);
      expect(res.allowed.has(nB)).toBe(false);
      expect(res.denied.has(nB)).toBe(true);

      // holdsDominion:true → ALL allowed even with no grant on nB (Galaxy/Universe
      // scope-admin bypass replicated). Mutation: ignore holdsDominion → nB denied → red.
      admin.callStarEvaluatePermissions(star, [nA, nB], 'read', userSub, true);
      await vi.waitFor(() => expect(admin.lastResult).toBeDefined());
      res = admin.lastResult as Eval;
      expect(res.allowed.has(nB)).toBe(true);
      expect(res.denied.size).toBe(0);

      // A DAG `admin` grant on root resolves allow-all through resolvePermission with
      // holdsDominion:false (no JWT bypass needed).
      admin.callStarSetPermission(star, ROOT_NODE_ID, userSub, 'admin');
      await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
      admin.callStarEvaluatePermissions(star, [nA, nB], 'read', userSub, false);
      await vi.waitFor(() => expect(admin.lastResult).toBeDefined());
      res = admin.lastResult as Eval;
      expect(res.allowed.has(nA)).toBe(true);
      expect(res.allowed.has(nB)).toBe(true);
      expect(res.denied.size).toBe(0);

      admin[Symbol.dispose]();
      user[Symbol.dispose]();
    });
  });
});
