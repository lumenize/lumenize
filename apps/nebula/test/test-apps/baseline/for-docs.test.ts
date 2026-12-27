// @ts-nocheck — this is a doc-mirroring for-docs test. The website doc blocks it
// backs are intentionally loose JS (untyped arrow params, `.value.<field>` on the
// `unknown` Snapshot value) so Studio's hosted LLM reads idiomatic, uncluttered
// code. Reproducing them VERBATIM is the whole point (the @check-example matcher
// substring-matches normalized source), so type annotations that would diverge
// from the doc are off the table. The test is validated by RUNNING against a real
// Star (vitest transpiles, never type-checks) + the substring match — not by tsc.
//
// That reason expired on 2026-10-15, when the build box began type-checking every
// built app: a doc block this file runs untyped can teach code the build box
// refuses, as `list.readError.nodeId` did until 2026-12-17. Until the doc blocks
// compile as an app (tasks/roadmap-backlog.md, row RM345), no type check reads a
// block this file backs.
//
/**
 * for-docs (real Star) — backs the runtime-behavior @check-example blocks in
 * website/docs/nebula/{coding-your-ui,api-reference,resources}.md:
 * factory usage, transaction(), subscribe/Disposable, the
 * onTransactionResourceResolution handlers, orgTree, and the TransactionOutcome
 * switches. One big narrative `it` (Phase 5.3.8 convention) over one real Star —
 * each labeled step embeds a doc block verbatim and exercises it end-to-end.
 *
 * Capable-of-failing: every transaction asserts a real `committed` outcome (a
 * broken update/create/auto-derive-version path would return a non-committed kind),
 * the computeds assert real derived values off live snapshots, and the orgTree
 * sequence asserts the star-scoped admin can drive every mutation against the real DAG.
 */
import { describe, it, expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import { ROOT_NODE_ID, buildOrgTreeView, postsOf, type SubscriberEntry } from '@lumenize/resources';
import { ABOUT_ID, APP_CHATS_NODE_ID, createNebulaClient, displayNameOf, isPermissionDeniedError, isPersonSub, textMerge } from '@lumenize/resources/frontend';
import { computed, ref, shallowRef } from '@vue/reactivity';
import { CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula';
import { effect, effectScope } from '@vue/reactivity';
import { foundAndLogin, adminClientAt, browserLogin, createSubject, ORIGIN, ownerOf, pageOf, universeAdminClient } from '../../test-helpers';
import { NebulaClientTest } from './index';

const ONTOLOGY_VERSION = 'v1';
const ONTOLOGY = `
interface todo { title: string; description?: string; status?: 'open' | 'done'; assignees?: string[]; }
interface todoList { items: string[]; }
interface doc { body: string; }
interface document { body: string; }
interface Deal {
title: string;
/** @index */
stage: 'lead' | 'open' | 'won';
amount?: number;
}
interface Entry { title: string; ingredients: string[]; steps: string[]; note?: string; }
`;


function uniqueStar(): string {
  return `acme-${crypto.randomUUID().slice(0, 8)}.app.tenant-a`;
}

function makeFactoryClient(star: string, browser: Browser) {
  const ctx = browser.context(pageOf(star));
  return createNebulaClient({
    baseUrl: pageOf(star),
    platformOrigin: ORIGIN,
    ontologyVersion: ONTOLOGY_VERSION,
    fetch: ctx.fetch,
    WebSocket: ctx.WebSocket,
    sessionStorage: ctx.sessionStorage,
    BroadcastChannel: ctx.BroadcastChannel,
    onShouldRefreshUI: () => {},
  });
}

// App-side helpers the doc snippets call (a toast surface; a draft store).
function showToast(_message: string): void {}

describe('for-docs runtime examples (real Star)', () => {
  it('factory usage, transactions, subscribe/Disposable, handlers, orgTree, outcomes', async () => {
    const star = uniqueStar();

    // ── Setup: the star-scoped admin installs the ontology, then connects via the factory ──
    // The Star's admin passes the DAG through the dominion bypass, holding no grant of its own.
    const admin = await adminClientAt(
      NebulaClientTest, new Browser(), star, star, 'scope-admin@example.com', ONTOLOGY_VERSION,
    );
    const galaxyName = star.split('.').slice(0, 2).join('.');
    admin.client.callStarInstallOntology(star, { version: ONTOLOGY_VERSION, types: ONTOLOGY });
    await vi.waitFor(() => { expect(admin.client.callCompleted).toBe(true); });

    const browser = new Browser();
    await foundAndLogin(browser, star, ownerOf('scope-admin@example.com'), star);
    const bf = makeFactoryClient(star, browser);
    await bf.ready;
    // Alias to the names the doc snippets use.
    const client = bf.client;
    const store = bf.store;

    // The factory holds the tree's query from its start.
    await client.orgTree.open();

    // A node of the app's own, which its hook would make, for what the examples below create.
    const TODOS_NODE_ID = crypto.randomUUID();
    await client.orgTree.ensureNode(TODOS_NODE_ID, ROOT_NODE_ID, 'todos', 'Todos');

    // ── coding-your-ui § Mutating the org/permission tree ──
    const userAliceNodeId = crypto.randomUUID();
    await client.orgTree.ensureNode(userAliceNodeId, ROOT_NODE_ID, 'user-alice', 'Alice');
    const userBobNodeId = crypto.randomUUID();
    await client.orgTree.ensureNode(userBobNodeId, ROOT_NODE_ID, 'user-bob', 'Bob');
    const bobsSub = crypto.randomUUID();
    const nodeId = userAliceNodeId;

    // @doc coding-your-ui.md § Mutating the org/permission tree
    // Grant a permission. `sub` is a JWT subject claim — a bare UUID (the current
    // user's is client.claims.sub; other users' subs come from wherever your app
    // stores its member list). `level` is 'read' (view), 'write' (edit +
    // structural changes), or 'admin' (write + manage permissions).
    // Caller must hold `admin` on `nodeId`.
    await client.orgTree.setPermission(nodeId, bobsSub, 'read');

    // Revoke. Idempotent — no-op if `sub` has no grant on this node.
    await client.orgTree.revokePermission(nodeId, bobsSub);

    // Create a child node — YOU supply the id (a UUID), so you have it immediately
    // (no round-trip) and a retry with the same id is idempotent. Caller must hold
    // `write` on `parentNodeId`.
    const listShoppingId = crypto.randomUUID();
    await client.orgTree.ensureNode(listShoppingId, userAliceNodeId, 'list-shopping', 'Shopping');

    // Co-ownership sharing — the two-party share-accept flow from Resources §
    // Access control. Step 1, owner offers (runs as Alice): grant Bob admin on
    // the list.
    await client.orgTree.setPermission(listShoppingId, bobsSub, 'admin');

    // Step 2, recipient accepts (runs as Bob): the edge makes the list a child
    // of both user-alice AND user-bob, so Bob's admin on user-bob now cascades
    // to it. addEdge requires `write` on the new parent + `admin` on the child.
    await client.orgTree.addEdge(userBobNodeId, listShoppingId);

    // Step 3 (runs as Bob): drop the step 1 grant. His admin on user-bob reaches
    // the list through the edge, and a grant left behind would outlive it.
    await client.orgTree.revokePermission(listShoppingId, bobsSub);

    // "Remove from my account" = delete only this user's edge to the list.
    // The list lives on under its other parents.
    await client.orgTree.removeEdge(userBobNodeId, listShoppingId);
    // @end-doc

    // ── access-control § Every box in that tree is a node ──
    // @doc access-control.md § Every box in that tree is a node
    // A list someone may share on its own gets a node of its own, under its owner's.
    const listWorkNodeId = crypto.randomUUID();
    await client.orgTree.ensureNode(listWorkNodeId, userAliceNodeId, 'list-work', 'Work');

    // The list, and everything in it, attaches to that node.
    const listWorkId = crypto.randomUUID();
    await client.resources.transaction({
      [listWorkId]: { op: 'create', typeName: 'todoList', nodeId: listWorkNodeId, value: { items: [] } },
    });

    // Sharing this one list is a grant on its node, which the list's own meta names.
    const listNodeId = store.resources.todoList[listWorkId].meta.nodeId;
    await client.orgTree.setPermission(listNodeId, bobsSub, 'read');

    // Who the list is shared with is read back from the tree, never kept in the list's value.
    // A grant's key is a person's `sub`, or names what holds it, as `agent:lumenize` does.
    const sharedWith = computed(() =>
      Object.entries(store.resources._OrgNode[listNodeId]?.value.grants ?? {})
        .filter(([sub]) => isPersonSub(sub))
        .map(([sub, grant]) => ({ sub, ...grant })));   // { sub, permission, profileId }
    // @end-doc
    expect(listNodeId).toBe(listWorkNodeId);
    // The node holds a person's grant and the agent's, and the roster lists the person alone.
    await client.orgTree.setPermission(listNodeId, 'agent:lumenize', 'read');
    await vi.waitFor(() => {
      const grants = store.resources._OrgNode[listNodeId]?.value.grants;
      expect(grants?.[bobsSub]?.permission).toBe('read');
      expect(grants?.['agent:lumenize']?.permission).toBe('read');
    });
    expect(sharedWith.value).toEqual([{ sub: bobsSub, permission: 'read' }]);

    // ── api-reference § store.lmz.profiles ──
    // @doc api-reference.md § `store.lmz.profiles`
    // The name to show for a `profileId`: the nickname, else the full name, else yours.
    const nameOf = (profileId?: string) => displayNameOf(store, profileId) ?? 'Someone';
    // @end-doc
    {
      // The template's scope: a profile is subscribed only for a read a component makes.
      const template = effectScope();
      let shown: string[] = [];
      template.run(() => effect(() => { shown = sharedWith.value.map(({ profileId }) => nameOf(profileId)).sort(); }));
      // The host has never met Bob, so his grant shows no name, and Alice's own shows hers.
      expect(shown).toEqual(['Someone']);
      await client.patchMyProfile({ nickname: 'Alice' });
      await client.orgTree.setPermission(listNodeId, client.claims.sub, 'write');
      await vi.waitFor(() => expect(shown, 'the names the page shows').toEqual(['Alice', 'Someone']));
      template.stop();
    }
    await client.orgTree.revokePermission(listNodeId, client.claims.sub);

    // ── coding-your-ui § The "Deleted" branch ──
    const scratchNodeId = crypto.randomUUID();
    await client.orgTree.ensureNode(scratchNodeId, ROOT_NODE_ID, 'scratch', 'Scratch');
    await client.orgTree.deleteNode(scratchNodeId);
    {
      // DeletedNodes.vue's scope, which the branch's v-if stops when it closes.
      const branch = effectScope();
      const shownDeleted = branch.run(() => {
        // @doc coding-your-ui.md § The "Deleted" branch (`DeletedBranch.vue`)
        const deleted = store.queryDeleted({ typeName: '_OrgNode', nodeId: ROOT_NODE_ID });
        // @end-doc
        return deleted;
      })!;
      // The list holds the deleted node's tombstone, with the label it was deleted with.
      await vi.waitFor(() => { expect(shownDeleted.ids).toEqual([scratchNodeId]); });
      expect([store.resources._OrgNode[scratchNodeId]?.value?.label, store.resources._OrgNode[scratchNodeId]?.meta.deleted]).toEqual(['Scratch', true]);
      branch.stop();
    }

    // ── Setup a 'task-42' todo so the update / subscribe examples have a target ──
    const seed = await client.resources.transaction({
      'task-42': { op: 'create', typeName: 'todo', nodeId: TODOS_NODE_ID,
                   value: { title: 'Original', description: '', status: 'open' } },
    });
    expect(seed.kind).toBe('committed');
    {
      using s = client.resources.subscribe('todo', 'task-42');
      await s.snapshot; // populate store.resources.todo['task-42'] (value + full meta)
    }
    await vi.waitFor(() => {
      expect(store.resources.todo['task-42']?.value?.title).toBe('Original');
    });

    // ── coding-your-ui § Reading and writing through the store ──
    {
      const id = 'task-42';
      // @doc coding-your-ui.md § Reading and writing through the store
      const title = store.resources.todo[id]?.value?.title;          // reactive read
      store.resources.todo[id].value.title = 'New title';            // optimistic write + debounced transaction
      const todo = store.resources.todo[id]?.value;                  // typed from the ontology already: never cast it
      // @end-doc
      expect(title).toBe('Original');
      expect(todo?.title).toBe('New title');
      bf.flush(); // settle the debounced write before the explicit updates below
    }
    await vi.waitFor(() => {
      expect(store.resources.todo['task-42']?.value?.title).toBe('New title');
    });

    // ── coding-your-ui § Toasts ──
    {
      // @doc coding-your-ui.md § Toasts
      store.lmz.toasts.push({ message: 'Could not save the deal.', color: 'error' });
      store.lmz.toasts.push({ message: 'Saved.', color: 'success', timeoutMs: 3000 });
      // @end-doc
      expect(store.lmz.toasts.map((t: { message: string }) => t.message)).toEqual(['Could not save the deal.', 'Saved.']);
      store.lmz.toasts.splice(0);
      expect(store.lmz.toasts).toEqual([]);
    }

    // ── api-reference § resources.transaction — single resource ──
    {
      // @doc api-reference.md § Example — single resource
      // ifUnchangedSince auto-derives from store.resources.todo['task-42']?.meta?.validFrom.
      const outcome = await client.resources.transaction({
        'task-42': { op: 'update', typeName: 'todo', value: { title: 'New title' } },
      });
      // @end-doc
      expect(outcome.kind).toBe('committed');
    }

    // ── resources § Addressing resources (in code) ──
    {
      // @doc resources.md § Addressing resources (in code)
      client.resources.subscribe('todo', 'task-42');   // returns a Disposable handle (not a Promise) — see api-reference
      await client.resources.transaction({
        'task-42': { op: 'update', typeName: 'todo', value: { title: 'New title', description: '', status: 'open' } },
      });
      const snap = await client.resources.read('todo', 'task-42');
      // @end-doc
      expect(snap?.value?.title).toBe('New title');
    }

    // ── api-reference § subscribe — idiomatic usage with `using` ──
    // (Bare block, matching the doc literal: a `subscribe`/`await snapshot` that
    //  broke would reject or hang here, so the block IS the assertion.)
    // @doc api-reference.md § Idiomatic usage with `using`
    {
      using sub = client.resources.subscribe('todo', 'task-42');
      const snap = await sub.snapshot;            // wait for initial fanout if you care
      // ... work with the resource ...
    }                                              // auto-unsubscribes here
    // @end-doc
    expect(store.resources.todo['task-42']?.value?.title).toBe('New title');

    // ── api-reference § subscribe — manual control ──
    // @doc api-reference.md § Manual control
    // Some setup code:
    client.resources.subscribe('todo', 'task-42');                  // handle discarded; subscription stays live

    // Some teardown code, possibly elsewhere:
    client.resources.unsubscribe('todo', 'task-42');                // standalone API
    // @end-doc

    // ── api-reference § Explicit version override — a second attempt names latestMoment ──
    {
      // Bob read task-42 at `readAt`; Alice's write then changes it, so Bob's update is stale.
      const readAt = store.resources.todo['task-42'].meta.validFrom;
      await client.resources.transaction({
        'task-42': { op: 'update', typeName: 'todo', value: { title: 'Alice', description: '', status: 'open' } },
      });
      const alicesVersion = store.resources.todo['task-42'].meta.validFrom;
      expect(alicesVersion > readAt).toBe(true);
      const ops = {
        'task-42': { op: 'update', typeName: 'todo', ifUnchangedSince: readAt,
                     value: { title: 'Bob', description: '', status: 'open' } },
      };
      const sends = vi.spyOn(client.resources, 'transaction');
      // @doc api-reference.md § Explicit version override
      try {
        await client.resources.transaction(ops);
      } catch (err) {
        if (err.name !== 'TransactionRefusedError' || err.latestMoment === undefined) throw err;
        // Bob saw what changed and saved again: overwrite it with his value.
        await client.resources.transaction(Object.fromEntries(Object.entries(ops)
          .map(([id, op]) => [id, { ...op, ifUnchangedSince: err.latestMoment }])));
      }
      // @end-doc
      // The first send was refused, and the second named a moment no earlier than Alice's write.
      expect(sends).toHaveBeenCalledTimes(2);
      await expect(sends.mock.results[0].value).rejects.toMatchObject({ name: 'TransactionRefusedError' });
      expect(sends.mock.calls[1][0]['task-42'].ifUnchangedSince >= alicesVersion).toBe(true);
      sends.mockRestore();
      const after = await client.resources.read('todo', 'task-42');
      expect(after.value.title).toBe('Bob');
      expect(after.meta.validFrom > alicesVersion).toBe(true);
    }

    // ── coding-your-ui § Lists — read-then-create the per-user container ──
    const sub = client.claims.sub;
    // @doc coding-your-ui.md § Lists with v-for (read-then-create)
    if (await client.resources.read('todoList', sub) === null) {
      try {
        await client.resources.transaction({
          [sub]: { op: 'create', typeName: 'todoList', nodeId: TODOS_NODE_ID,
                   value: { items: [] } },
        });
        // Resolved, so the create landed. Two tabs of one person racing the first
        // create both resolve (the second create is a repeat of the first).
      } catch (err) {
        // Refused, or no answer in time. A create someone else won ("already exists")
        // rejects too, so re-read to disambiguate — the list now exists (someone won the
        // race, proceed) or it genuinely doesn't (a real failure to surface).
        if (await client.resources.read('todoList', sub) === null) {
          throw new Error('Could not create your list — check your connection and reload.', { cause: err });
        }
      }
    }
    // @end-doc

    // Subscribe the list so its full meta (incl. nodeId) lands in the store.
    {
      using s = client.resources.subscribe('todoList', sub);
      await s.snapshot;
    }
    await vi.waitFor(() => {
      expect(store.resources.todoList[sub]?.meta?.nodeId).toBeDefined();
    });

    // ── api-reference § transaction — multi-resource atomic batch ──
    {
      const title = 'Walk the dog';
      const list = store.resources.todoList[sub].value;
      // @doc api-reference.md § Example — multi-resource atomic batch
      const newId = crypto.randomUUID();
      const outcome = await client.resources.transaction({
        [newId]: { op: 'create', typeName: 'todo', nodeId: TODOS_NODE_ID,
                   value: { title, description: '', status: 'open' } },
        // per-user keying — see Coding your UI § Lists with v-for
        [client.claims.sub]: { op: 'update', typeName: 'todoList',
                   value: { ...list, items: [...list.items, newId] } },
      });
      // @end-doc
      expect(outcome.kind).toBe('committed');
    }

    // ── coding-your-ui § Atomic append ──
    // @doc coding-your-ui.md § Atomic append — adding to a collection
    async function addTodo(title: string) {
      const newId = crypto.randomUUID();
      const listSnap = store.resources.todoList[client.claims.sub];
      const list = listSnap?.value;
      if (!list) return;   // snapshot not arrived yet — see "Loading and first paint"

      // Both ops in one call → atomic. Either both commit or neither does.
      // ifUnchangedSince for the update auto-derives from store.resources.todoList[...]?.meta?.validFrom;
      // a missing baseline (resource never subscribed) rejects with InvalidArgumentError
      // before anything is sent — the snapshot guard above prevents that. The new todo
      // attaches under the same tree node as the list (meta.nodeId, not value — nodeId is
      // server-managed metadata). It resolves once both ops landed and rejects otherwise,
      // so a failure reaches the caller's catch.
      await client.resources.transaction({
        [newId]:             { op: 'create', typeName: 'todo', nodeId: listSnap.meta.nodeId,
                               value: { title, description: '', status: 'open' } },
        [client.claims.sub]: { op: 'update',    typeName: 'todoList',
                               value: { ...list, items: [...list.items, newId] } },
      });
    }
    // @end-doc
    await addTodo('Buy milk');
    await vi.waitFor(() => {
      expect(store.resources.todoList[sub]?.value?.items?.length).toBeGreaterThanOrEqual(2);
    });

    // ── coding-your-ui § Loading and first paint — multi-state computed ──
    // @doc coding-your-ui.md § Loading and first paint
    const todoStatus = computed(() => {
      const snap = store.resources.todo['task-42'];
      // No 'connecting' state here: the app mounts only after `await ready` (so it's
      // connected by first render). First-connect "Connecting…" lives in the static
      // pre-mount shell; a later drop shows the reconnect banner (below) over the
      // painted data while this stays 'ready'. A logged-out visitor never reaches
      // this — `ready` rejects and the bootstrap redirects before mount.
      if (snap === null)       return 'not-found';
      if (snap?.readError)     return 'refused';
      if (snap?.meta?.deleted) return 'deleted';
      if (!snap?.value)        return 'loading';
      return 'ready';
    });
    // @end-doc
    expect(todoStatus.value).toBe('ready');

    // ── coding-your-ui § Gating admin-only UI ──
    // @doc coding-your-ui.md § Gating admin-only UI
    const isAppAdmin = computed(() => client.resources.permissionAt(ROOT_NODE_ID) === 'admin');
    // @end-doc
    expect(isAppAdmin.value).toBe(true);

    // ── coding-your-ui § Lists — client-side computed aggregate ──
    // @doc coding-your-ui.md § Lists with v-for (openCount)
    const openCount = computed(() =>
      (store.resources.todoList[client.claims.sub]?.value?.items ?? [])
        .filter(id => store.resources.todo[id]?.value?.status === 'open').length
    );
    // @end-doc
    expect(openCount.value).toBeGreaterThanOrEqual(0);

    // ── resources § the onTransactionResourceResolution handler ──
    // @doc resources.md § Per-resource behavior — the handler
    client.resources.onTransactionResourceResolution('todo', (rid, resolution) => {
      switch (resolution.kind) {
        // Non-terminal: handler returns a ConflictResolverVerdict.
        case 'conflict-pending':
          return { kind: 'use-server' };                  // example: server-wins (= framework default)

        // Terminal: handler return is ignored. React however you like.
        case 'committed':         /* navigate, clear draft */ break;
        case 'use-server':        /* the server's value is painted */ break;
        case 'human-in-the-loop': /* stash for review-later UI */ break;
        case 'validation-failed': /* surface resolution.errors */ break;
        case 'permission-denied': /* show "not authorized" */ break;
        case 'retries-exhausted': /* show error */ break;
      }
    });
    // @end-doc

    // ── resources § 'use-this' verdict — automatic merge ──
    // @doc resources.md § 'use-this' verdict — automatic merge
    client.resources.onTransactionResourceResolution('todo', (rid, resolution) => {
      if (resolution.kind === 'conflict-pending') {
        const { local, server, base } = resolution;
        return {
          kind: 'use-this',
          value: {
            title:       local.value.title,                                                      // mine wins (short string)
            status:      server.value.status,                                                    // theirs wins (enum)
            description: textMerge(server.value.description, local.value.description, base.value.description),  // base = common ancestor (NOT server)
            assignees:   [...new Set([...local.value.assignees, ...server.value.assignees])],    // set-union by hand
          },
        };
      }
    });
    // @end-doc

    // ── resources § per-type or per-call override ──
    {
      const handler = (rid, resolution) => {};
      const ops = {
        'task-42': { op: 'update', typeName: 'todo', value: { title: 'New title', description: '', status: 'open' } },
      };
      // @doc resources.md § Per-type or per-call override
      client.resources.onTransactionResourceResolution('todo', handler, { maxRetries: 10 });
      // or per-call — a map keyed by resourceId:
      await client.resources.transaction(ops, { onTransactionResourceResolution: { 'task-42': handler }, maxRetries: 3 });
      // @end-doc
    }

    // ── resources § human-in-the-loop verdict ──
    {
      // Bob read the document at `readAt`, and Alice changed it since, so Bob's update is refused.
      // Bob holds the document by no subscription, so his tab reads the host's copy once.
      const docId = crypto.randomUUID();
      await client.resources.transaction({ [docId]: { op: 'create', typeName: 'document', nodeId: TODOS_NODE_ID, value: { body: 'first' } } });
      const readAt = (await client.resources.read('document', docId)).meta.validFrom;
      admin.client.callStarTransaction(star, ONTOLOGY_VERSION, { [docId]: { op: 'update', ifUnchangedSince: readAt, value: { body: 'theirs' } } });
      await vi.waitFor(() => { expect(admin.client.callCompleted).toBe(true); });
      const alicesVersion = (admin.client.lastResult as { validFrom: string }).validFrom;
      const showYourReviewUI = vi.fn(async (_conflict) => ({ body: 'merged' }));
      const showToast = vi.fn();

      // @doc resources.md § human-in-the-loop verdict
      // nebula.ts (handler runs once at module load; alongside the factory call)
      client.resources.onTransactionResourceResolution('document', (rid, resolution) => {
        switch (resolution.kind) {
          case 'conflict-pending':
            // Stash the conflict for later review. `server` is the host's copy, which the
            // tab caught up to before the handler ran.
            if (!store.app.conflicts) store.app.conflicts = {};
            store.app.conflicts[rid] = {
              resourceType: 'document',
              resourceId: rid,
              local: resolution.local,
              server: resolution.server,
            };
            return { kind: 'human-in-the-loop' };
          case 'committed':
            // The review-later submission committed: clear this conflict.
            delete store.app.conflicts?.[rid];
            break;
        }
      });
      // @end-doc

      // @doc resources.md § human-in-the-loop verdict (save)
      async function save(ops) {
        try {
          await client.resources.transaction(ops);
        } catch (err) {
          if (err.name !== 'TransactionRefusedError') throw err;
          // Each op the handler stashed starts its review from this moment.
          for (const [rid, fate] of Object.entries(err.resources)) {
            if (fate.kind === 'human-in-the-loop') store.app.conflicts[rid].latestMoment = err.latestMoment;
          }
        }
      }
      // @end-doc

      // @doc resources.md § human-in-the-loop verdict (review)
      async function reviewConflicts() {
        // Each op names the refusal's latestMoment, since the person reviewed the host's
        // copy as of then. The update commits unless the resource changed after it.
        const ops = {};
        for (const conflict of Object.values(store.app.conflicts ?? {})) {
          ops[conflict.resourceId] = {
            op: 'update',
            typeName: conflict.resourceType,
            ifUnchangedSince: conflict.latestMoment,
            value: await showYourReviewUI(conflict),  // app-defined
          };
        }
        // One atomic transaction. The handler clears each stash on 'committed'. On a new
        // conflict it stashes again, and `save` keeps the new moment, so the banner stays.
        try {
          await save(ops);
        } catch {
          showToast('Could not save your review. Try again?');
        }
      }
      // @end-doc

      await save({ [docId]: { op: 'update', typeName: 'document', ifUnchangedSince: readAt, value: { body: 'mine' } } });
      const stashed = store.app.conflicts[docId];
      expect([stashed.local.value.body, stashed.server.value.body, stashed.server.meta.validFrom]).toEqual(['mine', 'theirs', alicesVersion]);
      expect(stashed.latestMoment >= alicesVersion).toBe(true);
      await reviewConflicts();
      expect(showYourReviewUI).toHaveBeenCalledTimes(1);
      expect([showToast.mock.calls.length, store.app.conflicts[docId]]).toEqual([0, undefined]);
      const reviewed = await client.resources.read('document', docId);
      expect(reviewed.value.body).toBe('merged');
      expect(reviewed.meta.validFrom > alicesVersion).toBe(true);
    }

    // ── resources § Text fields — the auto-registered @longform handler ──
    // @doc resources.md § Text fields specifically — don't leave the default
    client.resources.onTransactionResourceResolution('doc', (rid, resolution) => {
      if (resolution.kind === 'conflict-pending') {
        return {
          kind: 'use-this',
          value: {
            ...resolution.server.value,                                          // start from server snapshot (keeps its other-field changes)
            body: textMerge(resolution.server.value.body, resolution.local.value.body, resolution.base.value.body),  // base = common ancestor
          },
        };
      }
    });
    // @end-doc

    // ── api-reference § How a call fails ──
    {
      const goToNextStep = vi.fn();
      const showRefusal = vi.fn();
      const save = async (ops) => {
        // @doc api-reference.md § How a call fails
        try {
          await client.resources.transaction(ops);
          goToNextStep();             // every op has landed
        } catch (err) {
          if (err.retryable) showToast('Could not save. Try again?');
          else showRefusal(err);      // err.name says which kind, as the table below lists
        }
        // @end-doc
      };
      await save({ 'task-42': { op: 'update', typeName: 'todo', value: { title: 'Saved', description: '', status: 'open' } } });
      expect([goToNextStep.mock.calls.length, showRefusal.mock.calls.length]).toEqual([1, 0]);
      // A platform type in a transaction is refused whole by the host, with no retryable.
      await save({ [crypto.randomUUID()]: { op: 'create', typeName: '_OrgNode', nodeId: ROOT_NODE_ID,
        value: { slug: 'forged', label: 'Forged', parents: [ROOT_NODE_ID], grants: {} } } });
      expect(showRefusal.mock.calls.map(([err]) => err.name)).toEqual(['InvalidArgumentError']);
      expect(goToNextStep).toHaveBeenCalledTimes(1);
    }

    // ── resources § Awaiting transaction() — the try ──
    {
      const ops = {
        'task-42': { op: 'update', typeName: 'todo', value: { title: 'Awaited', description: '', status: 'open' } },
      };
      const showFates = vi.fn();
      const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
      // @doc resources.md § Awaiting transaction() (try)
      try {
        await client.resources.transaction(ops);
        // Every op landed (after any below-the-bucket conflict resolution). The per-type
        // handler has already fired for each resource (navigation, draft-clearing, etc.).
      } catch (err) {
        // Nothing committed. err.retryable says whether a resubmit can help: a timeout or an
        // exhausted conflict → true; a permission or validation failure → absent. A refusal by
        // the host is a TransactionRefusedError, whose err.resources holds each op's fate
        // ('permission-denied' → request access via the orgTree, 'validation-failed' → fix
        // input, 'human-in-the-loop' → optimistic paint stays; the app owns the follow-up).
        if (err.retryable) showToast('Save problem — retry?');
        else if (err.name === 'TransactionRefusedError') showFates(err.resources);
        else console.error(err);
      }
      // @end-doc
      expect([showFates.mock.calls.length, errors.mock.calls.length]).toEqual([0, 0]);
      errors.mockRestore();
      expect(store.resources.todo['task-42'].value.title).toBe('Awaited');
    }

    // ── resources § Awaiting transaction() — the collapsed form ──
    {
      const ops = {
        'task-42': { op: 'update', typeName: 'todo', value: { title: 'Collapsed', description: '', status: 'open' } },
      };
      // @doc resources.md § Awaiting transaction() (collapsed)
      try {
        await client.resources.transaction(ops);
      } catch {
        showToast('Save problem — retry?');
      }
      // @end-doc
      expect(store.resources.todo['task-42'].value.title).toBe('Collapsed');
    }

    // ── resources § Subscribe, or read once ──
    {
      const doneId = crypto.randomUUID();
      const created = await client.resources.transaction({
        [doneId]: { op: 'create', typeName: 'todo', nodeId: TODOS_NODE_ID, value: { title: 'Shipped', status: 'done' } },
      });
      expect(created.kind).toBe('committed');
      // @doc resources.md § Subscribe, or read once
      const { snapshots } = await client.resources.queryCurrent({
        typeName: 'todo', nodeId: TODOS_NODE_ID, filter: { 'value.status': 'done' }, allowScan: true,
      });
      const titles = snapshots.map(({ value }) => value.title);   // by latest write, oldest first
      // @end-doc
      expect(titles).toEqual(['Shipped']);
      expect(snapshots[0].resourceId).toBe(doneId);
    }

    await bf.dispose();
    admin.client[Symbol.dispose]();
  });

  // MUTATIONS: read `at('star')` where the doc reads `at('galaxy')`, and the root's label is the
  // workspace's. Send the `Deal` read, and the Galaxy answers a different refusal or a value.
  it('api-reference § client.at and store.at: a workspace\'s page reads the app above it', async () => {
    const appName = `fd-${crypto.randomUUID().slice(0, 8)}.app`;
    const star = `${appName}.tenant-a`;
    const installer = (await universeAdminClient(NebulaClientTest, new Browser(), star, star, 'admin@example.com', ONTOLOGY_VERSION)).client;
    installer.callStarInstallOntology(star, { version: ONTOLOGY_VERSION, types: ONTOLOGY });
    await vi.waitFor(() => { expect(installer.callCompleted).toBe(true); });
    // The app's owner, on the app's own page, labels its root so the two roots can be told apart.
    const owner = (await universeAdminClient(NebulaClientTest, new Browser(), appName, appName, 'admin@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION)).client;
    await owner.orgTree.relabelNode(ROOT_NODE_ID, 'The app');

    const browser = new Browser();
    await foundAndLogin(browser, star, 'admin@example.com', star);
    const bf = makeFactoryClient(star, browser);
    await bf.ready;
    const client = bf.client;
    const store = bf.store;
    const dealId = crypto.randomUUID();

    // @doc api-reference.md § client.at
    // On a workspace's page: the tree of the app above it, read once.
    const appTree = await client.at('galaxy').orgTree.getState();
    const appRoot = appTree[ROOT_NODE_ID];
    expect(appRoot.value.label).toBe('The app');
    // The page's own tier is the page's own mesh node.
    const ownTree = await client.at('star').orgTree.getState();
    expect(ownTree[ROOT_NODE_ID].value.label).toBe('Root');

    // @doc api-reference.md § client.at — a mesh node by its address
    const address = client.resolveAddress('galaxy');
    const sameTree = await client.at(address).orgTree.getState();
    expect(address).toEqual({ bindingName: 'GALAXY', instanceName: appName });
    expect(sameTree[ROOT_NODE_ID].value.label).toBe('The app');

    // @doc api-reference.md § client.at — only the platform's types
    const sent = [];
    const callAsync = client.lmz.callAsync;
    client.lmz.callAsync = (...args) => { sent.push(args); return callAsync.apply(client.lmz, args); };
    const refused = await client.at('galaxy').resources.read('Deal', dealId).catch((err) => err);
    expect(refused.name).toBe('InvalidArgumentError');
    expect(sent).toEqual([]);
    // The control: a platform type's read is sent, so the empty list above is the refusal's doing.
    expect((await client.at('galaxy').resources.read('_OrgNode', ROOT_NODE_ID)).value.label).toBe('The app');
    expect(sent).toHaveLength(1);
    client.lmz.callAsync = callAsync;

    // @doc api-reference.md § store.at
    const appRootNode = computed(() => store.at('galaxy')._OrgNode[ROOT_NODE_ID]);
    const scope = effectScope();
    scope.run(() => effect(() => { void appRootNode.value; }));
    await vi.waitFor(() => expect(appRootNode.value?.value?.label).toBe('The app'));
    // The page's own root is another entry, under the same id.
    expect(store.resources._OrgNode[ROOT_NODE_ID].value.label).toBe('Root');
    // Another mesh node's `_OrgNode` is read-only, since only the platform writes it.
    expect(() => { store.at('galaxy')._OrgNode[ROOT_NODE_ID].value.label = 'Mine'; }).toThrow(expect.objectContaining({
      name: 'InvalidArgumentError', message: expect.stringMatching(/store\.resources\._OrgNode is read-only/),
    }));
    await owner.orgTree.relabelNode(ROOT_NODE_ID, 'Renamed');
    await vi.waitFor(() => expect(appRootNode.value.value.label).toBe('Renamed'));
    scope.stop();
    bf.client[Symbol.dispose]();
    installer[Symbol.dispose]();
    owner[Symbol.dispose]();
  });

  // MUTATIONS: create the about node with no grant to anyone, and the founder's read is refused,
  // so the name never arrives. Name `'star'` in the doc block, and the checker refuses the block.
  it('coding-your-ui § Reading another mesh node: a workspace\'s founder reads the app\'s name with no grant of its own', async () => {
    const app = `fd-${crypto.randomUUID().slice(0, 8)}.app`;
    const star = `${app}.tenant-a`;
    const email = `founder-${crypto.randomUUID().slice(0, 8)}@example.com`;
    // The workspace's founder is a member of the Star alone. Someone else owns the app above it.
    const browser = new Browser();
    const founded = await adminClientAt(NebulaClientTest, browser, star, star, email, ONTOLOGY_VERSION);
    const founder = founded.client;
    founder.callStarInstallOntology(star, { version: ONTOLOGY_VERSION, types: ONTOLOGY });
    await vi.waitFor(() => { expect(founder.callCompleted).toBe(true); });

    // The app's owner, on the app's own page, names the app.
    const owner = (await universeAdminClient(NebulaClientTest, new Browser(), app, app, ownerOf(email), CHAT_MESSAGE_ONTOLOGY_VERSION)).client;
    const galaxy = (call) => owner.lmz.callAsync('GALAXY', app, call);
    const updateName = async (name) => {
      const latest = await galaxy(owner.ctn().resources.read(CHAT_MESSAGE_ONTOLOGY_VERSION, ABOUT_ID));
      return galaxy(owner.ctn().resources.transaction(CHAT_MESSAGE_ONTOLOGY_VERSION, {
        [ABOUT_ID]: { op: 'update', ifUnchangedSince: latest.meta.validFrom, value: { name } },
      }));
    };
    expect((await updateName('Customer Tracker')).ok).toBe(true);
    // The founder holds no grant anywhere in the app's tree, so only the grant to anyone admits its read.
    const appTree = await galaxy(owner.ctn().resources.orgTree().getState());
    expect(Object.values(appTree).filter((node) => founded.payload.sub in node.value.grants)).toEqual([]);

    const bf = makeFactoryClient(star, browser);
    await bf.ready;
    const store = bf.store;
    const scope = effectScope();
    // @doc coding-your-ui.md § Reading another mesh node: store.at
    const appName = computed(() => store.at('galaxy')._About[ABOUT_ID]?.value?.name);
    // @end-doc
    scope.run(() => effect(() => { void appName.value; }));
    await vi.waitFor(() => expect(appName.value).toBe('Customer Tracker'));
    // A rename arrives on the open page.
    expect((await updateName('Deal Desk')).ok).toBe(true);
    await vi.waitFor(() => expect(appName.value).toBe('Deal Desk'));
    scope.stop();
    bf.client[Symbol.dispose]();
    founder[Symbol.dispose]();
    owner[Symbol.dispose]();
  });

  it('createNebulaClient admin/scripting config shape (api-reference)', async () => {
    // The admin/scripting form with all overrides explicit. No live Star — this
    // backs the config-shape example; the connection to the placeholder origin
    // fails in the background and is torn down immediately.
    // @doc api-reference.md § createNebulaClient (admin/scripting overrides)
    const { client, store } = createNebulaClient({
      baseUrl: 'https://tenant-a.app.acme.lumenize.dev',   // the page whose scope the client works in
      platformOrigin: 'https://platform.lumenize.dev',     // where its session lives
      ontologyVersion: 'v42',
      onShouldRefreshUI: () => {},    // opt out of auto-reload (null/undefined both KEEP the default reload)
    });
    // @end-doc
    expect(typeof store).toBe('object');
    await client.dispose();
  });

  it('coding-your-ui § Data several people share: query it', async () => {
    const star = uniqueStar();
    const admin = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'deals@example.com', ONTOLOGY_VERSION);
    admin.client.callStarInstallOntology(star, { version: ONTOLOGY_VERSION, types: ONTOLOGY });
    await vi.waitFor(() => { expect(admin.client.callCompleted).toBe(true); });
    const browser = new Browser();
    await foundAndLogin(browser, star, ownerOf('deals@example.com'), star);
    const page = makeFactoryClient(star, browser);
    await page.ready;
    const client = page.client;
    const store = page.store;
    const DEALS_NODE_ID = crypto.randomUUID();
    await client.orgTree.ensureNode(DEALS_NODE_ID, ROOT_NODE_ID, 'deals', 'Deals');
    const [small, large, won] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    await client.resources.transaction({
      [small]: { op: 'create', typeName: 'Deal', nodeId: DEALS_NODE_ID, value: { title: 'Small', stage: 'open', amount: 500 } },
      [large]: { op: 'create', typeName: 'Deal', nodeId: DEALS_NODE_ID, value: { title: 'Large', stage: 'open', amount: 2000 } },
      [won]: { op: 'create', typeName: 'Deal', nodeId: DEALS_NODE_ID, value: { title: 'Won', stage: 'won', amount: 9000 } },
    });
    const unmount: Array<() => void> = [];
    const onBeforeUnmount = (fn: () => void) => { unmount.push(fn); };

    // As a component's setup runs, inside the component's scope, which its unmount stops.
    const component = effectScope();
    unmount.push(() => component.stop());
    const shown = component.run(() => {
      // @doc coding-your-ui.md § Data several people share: query it
      // In a component's <script setup>
      // One value: `ids` is undefined until the answer, and `readError` holds a refusal
      const openDeals = store.queryCurrent({ typeName: 'Deal', nodeId: DEALS_NODE_ID, filter: { 'value.stage': 'open' } });
      const amountOf = (id: string) => store.resources.Deal[id].value.amount ?? 0;
      const largestFirst = computed(() => openDeals.ids && [...openDeals.ids].sort((a, b) => amountOf(b) - amountOf(a)));
      // @end-doc
      return { openDeals, largestFirst };
    })!;
    expect(shown.openDeals.ids).toBeUndefined();
    await vi.waitFor(() => { expect(shown.largestFirst.value).toEqual([large, small]); });
    expect(shown.openDeals.readError).toBeUndefined();

    {
      // @doc api-reference.md § Sort, count and total in the page
      const deals = client.resources.subscribeCurrent({
        typeName: 'Deal', nodeId: DEALS_NODE_ID, filter: { 'value.stage': 'open' },
      });
      await deals.ready;
      const amountOf = (id: string) => store.resources.Deal[id].value.amount ?? 0;
      const largestFirst = [...(deals.resourceIds ?? [])].sort((a, b) => amountOf(b) - amountOf(a));
      const pipeline = (deals.resourceIds ?? []).reduce((sum, id) => sum + amountOf(id), 0);
      // @end-doc
      expect([largestFirst, pipeline]).toEqual([[large, small], 2500]);
      deals[Symbol.dispose]();
    }

    // The page's own subscription above is the roster's one entry.
    // @doc api-reference.md § client.subscribeCurrentSubscribers
    // In a component's <script setup>
    const people = shallowRef<SubscriberEntry[]>([]);   // [{ sub, profileId }, …]
    const here = client.subscribeCurrentSubscribers({
      typeName: 'Deal', nodeId: DEALS_NODE_ID, filter: { 'value.stage': 'open' },
    });
    here.onChange(() => { people.value = here.subscribers; });
    onBeforeUnmount(() => here[Symbol.dispose]());
    // @end-doc
    await here.ready;
    expect(people.value).toEqual([{ sub: client.claims.sub, profileId: client.claims.profileId }]);

    for (const fn of unmount) fn();
    await client.dispose();
    admin.client[Symbol.dispose]();
  });

  // MUTATIONS: leave the steps out of an entry's text, and "peach" finds the title alone. Leave out
  // a `toLowerCase`, and neither word's capitals match.
  it('coding-your-ui § Search a list by keyword', async () => {
    const star = uniqueStar();
    const admin = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'cook@example.com', ONTOLOGY_VERSION);
    admin.client.callStarInstallOntology(star, { version: ONTOLOGY_VERSION, types: ONTOLOGY });
    await vi.waitFor(() => { expect(admin.client.callCompleted).toBe(true); });
    const browser = new Browser();
    await foundAndLogin(browser, star, ownerOf('cook@example.com'), star);
    const { client, store, ready } = makeFactoryClient(star, browser);
    await ready;
    const ENTRIES_NODE_ID = crypto.randomUUID();
    await client.orgTree.ensureNode(ENTRIES_NODE_ID, ROOT_NODE_ID, 'entries', 'Entries');
    const [pie, tart, soup] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    const entry = (value) => ({ op: 'create', typeName: 'Entry', nodeId: ENTRIES_NODE_ID, value });
    await client.resources.transaction({
      [pie]: entry({ title: 'Peach pie', ingredients: ['6 peaches', 'Sugar'], steps: ['Bake it.'] }),
      [tart]: entry({ title: 'Summer tart', ingredients: ['Flour'], steps: ['Lay the PEACH slices out.'], note: 'For Ruth' }),
      [soup]: entry({ title: 'Leek soup', ingredients: ['Leeks'], steps: ['Simmer.'], note: 'For Ruth' }),
    });

    const component = effectScope();
    const page = component.run(() => {
      // @doc coding-your-ui.md § Search a list by keyword
      const entries = store.queryCurrent({ typeName: 'Entry', nodeId: ENTRIES_NODE_ID });
      const query = ref('');
      const texts = computed(() => (entries.ids ?? []).map((id) => {
        const { title, ingredients, steps, note } = store.resources.Entry[id].value;
        return { id, text: [title, ...ingredients, ...steps, note].join('\n').toLowerCase() };
      }));
      const matches = computed(() => {
        const word = query.value.trim().toLowerCase();
        return texts.value.filter(({ text }) => text.includes(word)).map(({ id }) => id);
      });
      const shown = computed(() => matches.value.slice(0, 50));
      // @end-doc
      return { entries, query, shown };
    })!;
    expect(page.entries.ids, 'while the entries load').toBeUndefined();
    await vi.waitFor(() => { expect(page.shown.value).toHaveLength(3); });
    const found = (word: string) => { page.query.value = word; return new Set(page.shown.value); };
    expect(found(' Peach ')).toEqual(new Set([pie, tart]));
    expect(found('ruth')).toEqual(new Set([tart, soup]));
    expect(found('undefined'), 'an entry with no note').toEqual(new Set());

    // The page draws again at each change, so it reads the list at every step of an entry's delete.
    const drawn: string[][] = [];
    component.run(() => effect(() => { drawn.push([...page.shown.value]); }));
    found('ruth');
    await client.resources.transaction({ [soup]: { op: 'delete', typeName: 'Entry' } });
    await vi.waitFor(() => { expect(drawn.at(-1)).toEqual([tart]); });

    component.stop();
    await client.dispose();
    admin.client[Symbol.dispose]();
  });

  // MUTATIONS: the host writes an undelete's snapshot as a tombstone, and the todo stays in
  // `deleted.ids`. The Client derives no `ifUnchangedSince` for an undelete, and `restore` rejects
  // before anything is sent.
  it('coding-your-ui § Deleted resources: list them, and restore one', async () => {
    const star = uniqueStar();
    const admin = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'restore@example.com', ONTOLOGY_VERSION);
    admin.client.callStarInstallOntology(star, { version: ONTOLOGY_VERSION, types: ONTOLOGY });
    await vi.waitFor(() => { expect(admin.client.callCompleted).toBe(true); });
    const browser = new Browser();
    await foundAndLogin(browser, star, ownerOf('restore@example.com'), star);
    const page = makeFactoryClient(star, browser);
    await page.ready;
    const client = page.client;
    const store = page.store;
    const TODOS_NODE_ID = crypto.randomUUID();
    await client.orgTree.ensureNode(TODOS_NODE_ID, ROOT_NODE_ID, 'todos', 'Todos');
    const milk = crypto.randomUUID();
    await client.resources.transaction({
      [milk]: { op: 'create', typeName: 'todo', nodeId: TODOS_NODE_ID, value: { title: 'Buy milk', status: 'open' } },
    });
    await client.resources.transaction({ [milk]: { op: 'delete', typeName: 'todo' } });

    // As a component's setup runs, inside the component's scope, which its unmount stops.
    const component = effectScope();
    const shown = component.run(() => {
      // @doc coding-your-ui.md § Deleted resources: list them, and restore one
      // In a component's <script setup>
      // The deleted todos, each as its tombstone, which holds the value it was deleted with
      const deleted = store.queryDeleted({ typeName: 'todo', nodeId: TODOS_NODE_ID });
      // An undelete names the tombstone's moment, which auto-derives from the store
      const restore = (id: string) => client.resources.transaction({ [id]: { op: 'undelete', typeName: 'todo' } });
      // @end-doc
      const current = store.queryCurrent({ typeName: 'todo', nodeId: TODOS_NODE_ID });
      return { deleted, restore, current };
    })!;
    await vi.waitFor(() => { expect([shown.deleted.ids, shown.current.ids], 'the deleted list holds the todo').toEqual([[milk], []]); });
    expect([store.resources.todo[milk].value.title, store.resources.todo[milk].meta.deleted]).toEqual(['Buy milk', true]);

    expect((await shown.restore(milk)).kind).toBe('committed');
    // The todo left the deleted list for the current one, holding the value it was deleted with.
    await vi.waitFor(() => { expect([shown.deleted.ids, shown.current.ids], 'the restored todo moved lists').toEqual([[], [milk]]); });
    expect([store.resources.todo[milk].value.title, store.resources.todo[milk].meta.deleted]).toEqual(['Buy milk', false]);

    component.stop();
    await client.dispose();
    admin.client[Symbol.dispose]();
  });

  // Alice and Bob are two real people here, since Bob's page reads the tree it holds as Bob.
  it('access-control § What a share looks like from Bob\'s page, and api-reference § the refusals a query names', async () => {
    const star = uniqueStar();
    const alice = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'alice@example.com', ONTOLOGY_VERSION);
    alice.client.callStarInstallOntology(star, { version: ONTOLOGY_VERSION, types: ONTOLOGY });
    await vi.waitFor(() => { expect(alice.client.callCompleted).toBe(true); });
    const userAliceNodeId = crypto.randomUUID();
    const userBobNodeId = crypto.randomUUID();
    await alice.client.orgTree.ensureNode(userAliceNodeId, ROOT_NODE_ID, 'user-alice', 'Alice');
    await alice.client.orgTree.ensureNode(userBobNodeId, ROOT_NODE_ID, 'user-bob', 'Bob');

    const bobBrowser = new Browser();
    await createSubject(new Browser(), star, alice.accessToken, 'bob@example.com');
    await browserLogin(bobBrowser, star, 'bob@example.com', star);
    const bob = makeFactoryClient(star, bobBrowser);
    await bob.ready;
    const client = bob.client;
    const store = bob.store;
    const bobsSub = client.claims.sub;
    await alice.client.orgTree.setPermission(userBobNodeId, bobsSub, 'admin');

    // Alice offers one list to co-own and shares another to read, with a todo in it.
    const listShoppingId = crypto.randomUUID();
    const listTripsId = crypto.randomUUID();
    await alice.client.orgTree.ensureNode(listShoppingId, userAliceNodeId, 'list-shopping', 'Shopping');
    await alice.client.orgTree.ensureNode(listTripsId, userAliceNodeId, 'list-trips', 'Trips');
    await alice.client.orgTree.setPermission(listShoppingId, bobsSub, 'admin');
    await alice.client.orgTree.setPermission(listTripsId, bobsSub, 'read');
    const packId = crypto.randomUUID();
    await alice.client.resources.transaction({
      [packId]: { op: 'create', typeName: 'todo', nodeId: listTripsId, value: { title: 'Pack' } },
    });
    await vi.waitFor(() => {
      expect(store.resources._OrgNode[listTripsId]?.value.grants[bobsSub]?.permission).toBe('read');
      expect(store.resources._OrgNode[userBobNodeId]?.value.grants[bobsSub]?.permission).toBe('admin');
    });

    // The chat his page opens grants him `write` on its node, and must not show as a shared list.
    const bobsChat = await client.chats.open([]);
    await vi.waitFor(() => { expect(store.resources._OrgNode[bobsChat]?.value.grants[bobsSub]?.permission).toBe('write'); });

    // @doc access-control.md § What a share looks like from Bob's page
    const me = client.claims.sub;
    const tree = computed(() => buildOrgTreeView(store.resources._OrgNode));   // the tree, kept current
    const nodes = () => Object.entries(tree.value.nodes);
    // Bob's own node: the one beneath the root that grants him `admin`
    const myNodeId = computed(() => nodes().find(([, node]) =>
      node.value.grants[me]?.permission === 'admin' && node.value.parents.includes(ROOT_NODE_ID))?.[0]);

    // Every node someone granted Bob that is not yet among his own, with the permission they chose.
    // A chat he is in grants him too, beneath APP_CHATS_NODE_ID, and is no shared list.
    const sharedWithMe = computed(() => nodes()
      .filter(([nodeId, node]) => node.value.grants[me] && nodeId !== myNodeId.value
        && !node.value.parents.includes(myNodeId.value) && !node.value.parents.includes(APP_CHATS_NODE_ID))
      .map(([nodeId, node]) => ({ nodeId, permission: node.value.grants[me].permission, label: node.value.label })));
    const offers = computed(() => sharedWithMe.value.filter((shared) => shared.permission === 'admin'));

    // "Alice made you a co-owner of Shopping. Add it to your lists?"   [Add]  [Not now]
    // The edge carries Bob's admin to the list, so the offer's grant goes.
    const accept = async (offer) => {
      await client.orgTree.addEdge(myNodeId.value, offer.nodeId);
      await client.orgTree.revokePermission(offer.nodeId, me);
    };

    // Bob's page shows a shared list: one query, at that list's node
    const shared = (list) => store.queryCurrent({ typeName: 'todo', nodeId: list.nodeId });
    // @end-doc

    // The list granted at `admin` is an offer, and the one granted at `read` is shared with none.
    expect(myNodeId.value).toBe(userBobNodeId);
    expect(sharedWithMe.value.map((shared) => shared.label).sort()).toEqual(['Shopping', 'Trips']);
    expect(offers.value.map((offer) => offer.nodeId)).toEqual([listShoppingId]);
    // Accepting adds the edge, and the list leaves both lists for Bob's own.
    await accept(offers.value[0]);
    await vi.waitFor(() => { expect(offers.value).toEqual([]); });
    await vi.waitFor(() => { expect(store.resources._OrgNode[listShoppingId].value.parents).toContain(userBobNodeId); });
    await vi.waitFor(() => { expect(Object.hasOwn(store.resources._OrgNode[listShoppingId].value.grants, bobsSub)).toBe(false); });
    expect(sharedWithMe.value.map((shared) => shared.label)).toEqual(['Trips']);
    // Showing the shared list reads its todos at its node, in a component's scope as a page's would.
    const listView = effectScope();
    const todos = listView.run(() => shared(sharedWithMe.value[0]))!;
    await vi.waitFor(() => { expect(todos.ids).toEqual([packId]); });
    listView.stop();
    // Bob leaves by removing his edge, and the list does not come back to him as an offer.
    await client.orgTree.removeEdge(userBobNodeId, listShoppingId);
    await vi.waitFor(() => { expect(store.resources._OrgNode[listShoppingId].value.parents).not.toContain(userBobNodeId); });
    expect([offers.value, sharedWithMe.value.map((shared) => shared.label)]).toEqual([[], ['Trips']]);

    // A list Bob cannot read is refused, and the one he can ends when Alice takes `read` away. Both
    // find Alice, whose `admin` grant sits on her own node above each list.
    const aliceSub = alice.client.claims.sub;
    const privateListId = crypto.randomUUID();
    await alice.client.orgTree.ensureNode(privateListId, userAliceNodeId, 'list-private', 'Private');
    await alice.client.orgTree.setPermission(userAliceNodeId, aliceSub, 'admin');
    await vi.waitFor(() => { expect(store.resources._OrgNode[userAliceNodeId]?.value.grants[aliceSub]?.permission).toBe('admin'); });
    const unmount: Array<() => void> = [];
    const chatId = shallowRef<string>();
    // As a component's setup runs, inside the component's scope, which its unmount stops.
    const watchList = (LIST_NODE_ID: string) => {
      const component = effectScope();
      unmount.push(() => component.stop());
      return component.run(() => {
        // @doc api-reference.md § Show the refusal, and offer to ask
        // In a component's <script setup>
        // The people who can grant access at a node: those holding `admin` at the nearest node at or above it
        function whoCanGrant(nodeId: string): string[] {
          const tree = buildOrgTreeView(store.resources._OrgNode);
          let level = [nodeId];
          while (level.length > 0) {
            const admins = level.flatMap((id) => Object.entries(tree.nodes[id]?.value.grants ?? {}))
              .filter(([sub, grant]) => grant.permission === 'admin' && isPersonSub(sub)).map(([sub]) => sub);
            if (admins.length > 0) return [...new Set(admins)];
            level = level.flatMap((id) => [...(tree.parentsByChild.get(id) ?? [])]);
          }
          return [];
        }

        const list = store.queryCurrent({ typeName: 'todo', nodeId: LIST_NODE_ID });
        // `readError` holds the Error the list was refused with, or ended with when `read` went
        const askWhom = computed(() => isPermissionDeniedError(list.readError) ? whoCanGrant(list.readError.nodeId) : []);

        // Ask in a chat with them, and show it: `<AppChat v-model:chat="chatId" />` is on the page
        async function askForAccess(nodeId: string, people: string[]) {
          const chat = await client.chats.open(people);
          const content = `Could I see ${store.resources._OrgNode[nodeId].value.label}?`;
          await client.resources.transaction({
            [crypto.randomUUID()]: { op: 'create', typeName: '_ChatMessage', nodeId: chat, value: { content } },
          });
          chatId.value = chat;
        }
        // @end-doc
        return { list, askWhom, askForAccess };
      })!;
    };
    const hidden = watchList(privateListId);
    await vi.waitFor(() => { expect(hidden.list.readError?.nodeId).toBe(privateListId); });
    expect([hidden.list.readError?.name, hidden.askWhom.value, hidden.list.ids]).toEqual(['PermissionDeniedError', [aliceSub], undefined]);
    // The ask is a post in the chat of the two of them, where Alice reads it.
    await hidden.askForAccess(privateListId, hidden.askWhom.value);
    const asked = await alice.client.resources.queryCurrent(postsOf(chatId.value!));
    expect(asked.snapshots.map(({ value, meta }) => [value.content, meta.recordedClaims.sub])).toEqual([['Could I see Private?', bobsSub]]);
    await vi.waitFor(() => { expect(Object.keys(store.resources._OrgNode[chatId.value!]?.value.grants ?? {}).sort()).toEqual([aliceSub, bobsSub].sort()); });
    const trips = watchList(listTripsId);
    await vi.waitFor(() => { expect(trips.list.ids).toEqual([packId]); });
    expect(trips.list.readError).toBeUndefined();
    await alice.client.orgTree.revokePermission(listTripsId, bobsSub);
    await vi.waitFor(() => { expect(trips.list.readError?.nodeId).toBe(listTripsId); });
    expect([trips.list.readError?.name, trips.askWhom.value, trips.list.ids]).toEqual(['PermissionDeniedError', [aliceSub], undefined]);
    for (const fn of unmount) fn();

    // The refusals api-reference § client.resources.subscribeCurrent, subscribeLatest and subscribeDeleted quotes, as the code throws them.
    await expect(client.resources.queryCurrent({ typeName: 'Deal', filter: {} }))
      .rejects.toThrow("A query names the node it reads under as nodeId: { typeName: 'Deal', nodeId, filter }");
    await expect(client.resources.queryCurrent({ typeName: 'todo', nodeId: '7c1e0000-0000-4000-8000-000000000000', filter: {} }))
      .rejects.toThrow('The node 7c1e0000-0000-4000-8000-000000000000 is not in this tree, so no query can read under it');
    await client.dispose();
    alice.client[Symbol.dispose]();
  });
});
