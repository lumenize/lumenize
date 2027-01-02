---
title: Access control
description: "Nebula's org/permission tree — how resources attach to nodes, how grants cascade additively, and the two ways to share: a grant vs. a second parent."
---

# Access control

Every resource is attached to a node in your app's **org/permission tree**. The attachment happens at create time: `OperationDescriptor.create` carries a `nodeId: string` field naming the node the new resource lives under. After creation, the attachment can be changed with `op: 'move'`.

## What "org" means here

"Org tree" pulls in two directions:

1. **Mimicking your organization's structure.** For an internal HR or project-management tool, the tree might literally mirror your business: company → divisions → teams → individuals. People in higher-up subtrees get grants that cascade to everything below.
2. **Organizing data for permissioning.** Equally common: the tree has nothing to do with your business and is just a way to group resources so permissions can be granted in bulk. A consumer SaaS app might use it to give every user their own subtree, with no real-world "org" anywhere in sight.

Both uses get the same mechanics. The "org" in "org tree" reads more as a verb (to organize) than a noun.

## Permissions table and resolution

Each node carries a permissions table, whose entry for a `sub` is a grant: `{ permission: 'admin' | 'write' | 'read', profileId }`. The `profileId` leads to the name and picture of who holds it ([`_OrgNode`](./api-reference.md#orgnode) says when it is absent). A grant's key is a person's `sub`, the subject claim from their JWT, which is a bare UUID minted by Mesh's auth layer; a key that names what holds the grant, as `agent:lumenize` does for Lumenize's own agent; or `anyone`. `isPersonSub`, imported from `@lumenize/resources/frontend`, tells them apart. Grants are matched by exact string equality against the caller's `sub`, and a grant to `anyone` matches every caller. Effective permission for `(sub, nodeId)` is the **highest grant found on any ancestor path** from the resource's attached node up to root.

```typescript @skip-check
// Conceptual — actual API surface lives on client.orgTree. A person's key is a
// bare-UUID JWT sub (aliceSub etc. shown as variables for readability).
node.permissions = new Map([
  [aliceSub, { permission: 'admin', profileId: alicesProfileId }],
  [bobSub,   { permission: 'write', profileId: bobsProfileId }],
  // not a person: the key names what holds the grant
  ['agent:lumenize', { permission: 'write', profileId: 'agent:lumenize' }],
  // anyone at all, and only ever 'read'
  ['anyone', { permission: 'read' }],
]);
```

**A grant to `anyone` lets anyone at all read what sits on the node and beneath it:** a member or not, with a login or without one. Until a page opens for a visitor with no login, a reader still has to log in first. Import the key as `ANYONE` from `@lumenize/resources/frontend`. It is only ever `read`. `setPermission` and `ensureNode` refuse `write` and `admin` for it, since every write has to be made by someone an admin named. An app that means every member names its members in grants instead, as Approach 1 below does.

**Every tree holds a node slugged `about` beneath the root, and it grants `anyone` `read`.** It holds the tree's `_About`, the name, picture and description of the account, the app or the workspace whose tree it is, at the id `ABOUT_ID`. So anyone at all reads what sits there. Put none of an app's own data on `about`, and give an app's own node beneath the root another slug, since `about` is taken there. So is `chats`, the node above every chat with [the app's agent](./app-agent.md).

Three properties follow:

- **Permissions cascade additively.** A grant on a parent applies to every descendant. Lower nodes can grant more, never less. To narrow access, attach the resource to a deeper node where only the right users have grants on the ancestors.
- **The whole tree — structure *and* the full permissions table — is universally visible.** Every connected client holds every node at `store.resources._OrgNode`, each one's parents and its grants in its value. Visibility isn't restricted because the permission UX wants every client to resolve, locally, *who to ask*: climb from a node you can't reach to the nearest ancestor where a person holds an `admin` grant and request access from them — no server round-trip. Resource **values** are still gated by permission at every read and write; the **structure and the grant table** are universal.
  - **A grant leads to a name and a picture.** A person's `sub` is a bare UUID, which says nothing about whose it is. The `profileId` beside their permission leads to both, through [`store.lmz.profiles`](./api-reference.md#lmzprofiles). An agent's grant has one too, and only the grant to `anyone` never does.
  - **Every node's `label`/`slug` is visible to every client** — the whole node set ships to everyone, not just nodes you can reach (it has to: requesting access to a node you *can't* reach means seeing what it is). **Accepted known risk:** who holds each permission is visible to every client, so higher-permissioned users are discoverable, by name. The protection relied upon is **tenant segmentation** (members already share an organization).
  - **A node's `grants` hold DAG grants only — they are not the complete admin picture.** An admin of the page's scope has effective admin on the whole tree, but that's a property of their token, not a node grant, so they do **not** appear in any node's `grants`. Treat `grants` as "who was explicitly granted what," and ask [`client.resources.permissionAt`](./api-reference.md#resourcespermissionat) what the person on the page can do at a node, which counts both and answers `undefined` until the page holds the tree (see [Coding your UI § Gating admin-only UI](./coding-your-ui.md#gating-admin-only-ui)).
- **Permission checks run on every transaction.** The server resolves the effective permission for the calling user against each affected resource's attached node before applying any op. A failed check gives that resource the fate `{ kind: 'permission-denied', nodeId, permission }`, naming the node and the permission to ask for, which the per-type [`onTransactionResourceResolution`](./resources.md#per-resource-behavior--the-ontransactionresourceresolution-handler) handler hears first; the transaction then rejects with a `TransactionRefusedError` carrying each op's fate. Tier by op: `create` needs `write` on the target `nodeId`; `update`, `delete` and `undelete` need `write` on the resource's attached node; `move` needs `write` on **both** the source and destination nodes; `read` needs `read` on the attached node, and a `read`, a `query` or a subscription without it rejects with `PermissionDeniedError` naming the node.
- **A subscriber is checked on every update, and its subscription ends when `read` goes.** The handle's `readError` then holds `PermissionDeniedError` naming the node, and its `onChange` fires once.
  - **A resource subscriber** sees a revoked grant at the resource's next update, with nothing from the resource in it. Its store entry holds the same Error as `readError`, with no `value`.
  - **A query subscriber** holding `read` at the query's node gets every result, and one without is refused. A grant revoked at or above the node ends the subscription at once.
  - **A grant given later reaches a page when it subscribes again**, as a reload does. Nothing asks again by itself. [API reference § Show the refusal, and offer to ask](./api-reference.md#show-the-refusal-and-offer-to-ask) has the page's side.
  - **A new grant** shows at the next org-tree change for a client watching the tree, as every `createNebulaClient` client does, since that client asks again for whatever its view of the tree now lets it read. See [`client.resources.subscribe`](./api-reference.md#resourcessubscribe) and [`subscribeCurrent`](./api-reference.md#resourcessubscribecurrent).

## Worked example: sharing in a todo-list app

Suppose you're building a todo app. Each user has many lists; some are private; some get shared with other users. The natural starting tree:

```mermaid
graph TD
  root([root])
  alice([user-alice])
  bob([user-bob])
  carol([user-carol])
  shopping[list-shopping]
  work[list-work]
  personal[list-personal]
  trips[list-trips]
  root --> alice
  root --> bob
  root --> carol
  alice --> shopping
  alice --> work
  bob --> personal
  carol --> trips
```

Alice has `admin` on `user-alice`; that grant cascades to both her lists and to every todo attached under them. Bob has `admin` on `user-bob` only — by default he can't see anything in Alice's subtree.

### Every box in that tree is a node

The lists are nodes, as the users are. A grant is made on a node and reaches everything beneath it, so a thing someone may share on its own needs a node of its own. Were Alice's lists resources attached straight to `user-alice`, the only node to grant Bob anything on would be `user-alice`, and he would get every list she has.

So creating a list is two steps: make the list's node under its owner's, then attach the list resource to that node. Its todos attach there too.

```typescript @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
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
```

- **The tree is the only record of who has access.** Keep no `members` or `sharedWith` field in a resource's value. A second copy drifts from the grants, and it is the grants that are enforced.
- **A grant's key is a person's only when `isPersonSub` says so.** Any other key is no person's: `agent:lumenize` is an agent's, which `isAgentSub` says, and `anyone` is anyone at all. A roster of the people something is shared with skips it. A count of admins skips it, and so does a climb to the nearest admin to ask for access, since nobody reads a request sent there.
- **Show who holds a grant by name, and never by their `sub`.** [`displayNameOf(store, person.profileId)`](./api-reference.md#lmzprofiles) is the name of one entry of `sharedWith`. It serves an agent's grant too, in a view that lists every grant.
- **`meta.nodeId` is on every store entry**, a resource the page has just created included, so the page never stores a node's id in a value either.
- **When you have a person's address and not their `sub`**, `client.resources.invite([{ email, grants: [{ nodeId, permission }] }])` makes the same grant, and makes them a member of the app first if they are not one. One invite can name several nodes for one person, `read` on a list and `write` on its items say, and sends one email.

Now Alice wants to share `list-shopping` with Bob. There are **two ways** to express that — each illustrates a property of the underlying structure.

### Approach 1: Grant a permission on the shared node — for limited-access sharing

This is the right approach when Alice wants to give Bob **limited** access — typically read-only. She grants `bob: read` (or `write` — her choice) on the `list-shopping` node:

```mermaid
graph TD
  root([root])
  alice([user-alice])
  bob([user-bob])
  shopping["list-shopping<br/><i>bob: read</i>"]
  work[list-work]
  personal[list-personal]
  root --> alice
  root --> bob
  alice --> shopping
  alice --> work
  bob --> personal

  style shopping fill:#ffe4b5,color:#000
```

Bob's effective permission on `list-shopping` is now exactly the permission Alice picked — independent of whatever rights he has on his own subtree. The list stays in Alice's subtree; Alice remains the owner; Bob has the narrow access she granted him.

**Use this when:**
- You want to share **read-only** — let someone view but not edit.
- You want to share `write` while keeping `admin` (control over deletion, sharing, etc.) to yourself.
- The relationship is asymmetric: one clear owner, one collaborator with limited rights.

**Tradeoff:** the shared list stays in the owner's subtree, so the sharee's UI has to surface it via a "shared with me" view that pulls from outside their natural subtree.

### Approach 2: Add a second parent — for co-ownership

This is the right approach when Alice and Bob should be **true co-owners** of `list-shopping`: `user-bob` becomes a second parent of the list.

Adding a parent edge is an access grant in structural clothing — everyone with grants on or above the new parent gains cascaded access to the child's subtree — so `addEdge` requires `write` on the new parent **and `admin` on the child** (the same permission `setPermission` demands). Neither party holds both (Alice has no `write` on `user-bob`; Bob starts with no `admin` on the list), and that's the point: co-ownership takes both the owner's consent and the recipient's acceptance. The flow is a two-step share-accept:

1. **Alice offers** — grants Bob `admin` on the list (Approach 1 mechanics, at the top permission): `setPermission(listShoppingId, bobSub, 'admin')`.
2. **Bob accepts** — adds the edge into his own subtree: `addEdge(userBobNodeId, listShoppingId)`. He holds `write` on `user-bob` and, since step 1, `admin` on the list.
3. **Bob drops the grant from step 1** — `revokePermission(listShoppingId, bobSub)`. His `admin` on `user-bob` reaches the list through the new edge, and a grant left behind would outlive it: once he removes his edge, the list would come back to him as an offer. A list his page already holds open under `user-bob` shows the accepted list when the page loads again.

```mermaid
graph TD
  root([root])
  alice([user-alice])
  bob([user-bob])
  shopping[list-shopping]
  work[list-work]
  personal[list-personal]
  root --> alice
  root --> bob
  alice --> shopping
  alice --> work
  bob --> personal
  bob -. "2nd parent" .-> shopping

  style shopping fill:#ffe4b5,color:#000
```

Effective-permission resolution climbs **all** ancestor paths and takes the maximum: Bob has `admin` via `user-bob`, Alice via `user-alice`. **Both users have full admin over the list.**

The flexibility to give one node multiple parents is what makes the underlying structure technically a **DAG** (directed acyclic graph) rather than a strict tree. The "tree" in "org/permission tree" is a friendly shorthand; the actual graph type is a DAG, with all the extra modeling power that brings.

**Co-ownership is real, not nominal.** If Alice later "removes the list from her account" — which in UI terms means deleting her parent edge — the list doesn't disappear:

```mermaid
graph TD
  root([root])
  alice([user-alice])
  bob([user-bob])
  shopping[list-shopping]
  work[list-work]
  personal[list-personal]
  root --> alice
  root --> bob
  alice --> work
  bob --> personal
  bob --> shopping

  style shopping fill:#ffe4b5,color:#000
```

`list-shopping` still exists under `user-bob`, who retains full admin. Symmetric: if Bob removes his edge instead, Alice keeps full admin. **Either party can leave; the other keeps everything.**

**Use this when:**
- You want both parties to have the same rights — e.g., a shared household to-do list both partners can edit and reshare equally.
- You want either party to be able to leave the relationship without disrupting the other.
- You want the shared item to appear in the second user's natural subtree, with no "shared with me" framing.
- You want to give a whole group access by attaching a single edge — e.g., add `team-eng` as a second parent of every team project, and every member's grants on `team-eng` cascade in automatically.

**Tradeoffs:**
- You can't grant narrower-than-admin access this way. The sharee gets whatever they have on their own subtree, which is usually admin. For read-only sharing, Approach 1 is the right tool.
- Mental model is harder: the same node appears in two places.
- Cycles are still forbidden — if Alice tried to make `list-shopping` a parent of `user-bob`, the cycle detector at [org-ops.ts](https://github.com/lumenize/lumenize/blob/main/packages/resources/src/org-ops.ts) would reject it.

### What a share looks like from Bob's page

A query answers only what sits under the node it names, so a list shared with Bob does not appear in a query at `user-bob` until he adds it there. Once he does, its todos enter his open query at once, with no reload. His page finds what is shared with him in the tree it already holds: the nodes granted to him, each with the permission its owner chose. A grant at `admin` is an offer to co-own, and accepting it is Approach 2's steps 2 and 3. Nothing is stored for the offer: it is waiting while the grant is `admin` and the edge is absent, and declining is leaving it so.

```typescript @check-example('apps/nebula/test/test-apps/baseline/for-docs.test.ts')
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
```

- **The app's chats are left out.** A chat's node grants everyone in it `write`, so without that check Bob's page would list each of his chats as a list someone shared. `APP_CHATS_NODE_ID` comes from `@lumenize/resources/frontend`, as `ROOT_NODE_ID` does.
- **A list granted at `read` or `write` is shared, and gets no offer.** Bob's `admin` at his own node would reach it through an edge, more than its owner chose.
- **Bob's page queries a shared list at that list's node,** never by querying every node granted to him and joining what comes back.
- **Someone who administers the app has no node of their own, and the page must not stop there.** They hold no grant, so `myNodeId` is `undefined` for them, while `client.resources.permissionAt(ROOT_NODE_ID)` answers `'admin'`. Show them every person's node, and offer to make one of their own.

### When to use which

| Goal | Approach 1 (grant) | Approach 2 (second parent) |
|---|---|---|
| Read-only sharing | ✓ the right tool | ✗ — sharee gets full admin |
| Share `write` while keeping `admin` for yourself | ✓ the right tool | ✗ |
| True co-ownership (both have admin, either can leave) | awkward to express | ✓ the right tool |
| Either party can leave without taking the resource with them | ✗ — owner's delete is the resource's delete | ✓ — leaving = deleting only your edge |
| Resource appears in sharee's natural subtree | ✗ | ✓ |
| Grant to a whole group via a single edge | ✗ — per-resource grants | ✓ — one parent edge per resource |

The two approaches **compose freely** — a real app uses both. Grants for "show this list read-only to my accountant"; second-parent edges for "this shared household list belongs to all the roommates equally."

See [Coding your UI § Worked example: rendering the built-in tree](./coding-your-ui.md#worked-example-rendering-the-built-in-tree) for the client-side patterns that render this structure (including the **multi-parent rendering** case — a node with two parents shows up under each one in the tree view).

## Drawing the tree: a node for each audience

A grant gives one permission to everything beneath its node, so the tree's shape decides which grants you need. Draw it from its **audiences**: who reads a set of things, and who writes each of them.

Say a sales team reads every deal and every forecast, its reps write deals, and only its managers write forecasts. Reading is shared across both and writing is not, so the shared audience gets a node over both:

```mermaid
graph TD
  root([root])
  sales["sales<br/><i>team: read</i>"]
  deals["deals<br/><i>reps: write</i>"]
  forecasts["forecasts<br/><i>managers: write</i>"]
  root --> sales
  sales --> deals
  sales --> forecasts
```

- **Grant each permission once, at the node whose audience it is.** Everyone on the team gets `read` at `sales`, which reaches `deals` and `forecasts`. A rep gets `write` at `deals`, and a manager `write` at `forecasts`.
- **Each change is then one grant.** Taking a rep off deals is the `write` at `deals`, and they still read both. Taking them off the team is the `read` at `sales`.
- **Query a list at the node its resources are created under.** The deals page queries `Deal` at `deals`. Every rep and manager holds `read` there, through `sales`, so each is checked once and gets the whole list.
- **A page knows its node.** It is a constant in the app's source, the id the node was created with, a node the person picked on screen, a record's `meta.nodeId`, or the node made for the person viewing, found by their grant on it. Where people read different parts of one list, as an organizer reads every wishlist and a participant only their own, each page queries at the node its viewer's grant is on, and never rebuilds the list by querying every node its viewer reads.
- **When two grants have to agree, the tree is missing a node.** Code that keeps them in step is a second permission system the server never enforces: a revoke that also revokes elsewhere, a permission worked out from another node's grant, a check of who wrote a resource before trusting it. Add the node over the things that share an audience instead, and grant there.

### What everyone shares gets a node too

Say a family has one grocery list, and everyone in it reads and changes it. That is one audience, so it gets a node, `household`, beneath the root. Each of them is granted `write` there, and the list and its items are created there.

- **The root is not that node.** A grant at the root covers everything in the app and whatever is added to it later, and no node beneath can take any of it back. The first thing added is already there: every person's [chat with the app's agent](./app-agent.md) sits beneath the root, so a grant of `read` at the root lets a child read what a parent told the agent.
- **Whoever administers the workspace holds no grant and needs none.** `permissionAt(ROOT_NODE_ID)` answers `'admin'` for them.
- **Someone who should run the whole app is made an admin of the workspace,** with `client.invite(client.claims.aud, [{ email, scopeAdmin: true }])`. A grant of `admin` at the root does nearly the same, and is fine for a co-founder.
- **An app one person has to themself may keep its data on the root,** since nobody holds a grant there. If someone joins later, a page they open moves each record to a node beneath the root with `op: 'move'`, and the new person is granted that node.
