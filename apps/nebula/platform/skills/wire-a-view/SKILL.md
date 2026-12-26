---
name: wire-a-view
description: Bind a component to a resource through the store — read, edit, list, create, delete. Use when the ontology ALREADY holds the type the request shows, edits or adds; when it does not, define-ontology comes first.
---

# Wire a view to a resource

A component reaches user data only through `store` and `client` from `./nebula`. This skill is the order of operations for one data-bound view, and the doc sections that carry each step's exact form.

## Before you start

Read `.platform/docs/coding-your-ui.md`: *Reading and writing through the store* (the reactive path and the `v-if` guard `v-model` needs), *Lists with `v-for`* (a container resource holding ids), *Forms: explicit save* (a form that copies a resource in and commits it in one transaction), and *Loading and first paint*. Read `src/ontology/types.d.ts` for the type you are binding. If the type does not exist yet, stop and run `define-ontology` first.

## Procedure

1. **Pick the shape of the view.** A single record is a read of `store.resources.<type>[<id>]?.value`. A list is a container resource whose value holds an array of ids (the field's name is the ontology's to choose), with `v-for` over those ids. A form with a Cancel button commits its fields together, and is a component of its own. Its parent mounts it by `v-if` once the resource has arrived. It copies the fields into its own refs in `<script setup>`, and Save is one `client.resources.transaction` naming the version it copied from.
2. **Choose where new resources attach.** A create needs a `nodeId` — the org-tree node the resource lives under for permissions. `docs/permissions.md` says which node; read it. It is one of the app's own nodes, whose id is a constant the page imports from `./ontology`, where the `onNewOntologyVersion` hook creates the node, so the view never creates it. A list everyone in the app shares has such a node too, and never sits on the root (`AGENTS.md` § *Resources* says why, and names the one exception). A thing a person may share on its own, one shopping list or one project, gets a node of its own: the create handler calls `client.orgTree.ensureNode(nodeId, parentNodeId, slug, label)` first and attaches the resource, and everything inside it, to that node. `.platform/docs/access-control.md` § *Every box in that tree is a node* has the code. A resource attached straight to its owner's node can only be shared along with everything else the owner has.
3. **Write the read first.** Each value the view reads gets one `v-if` chain in this order: the `readError` branch, which shows the refusal; then a daisyUI `skeleton` while the value is `undefined`; then the value. An entry is `undefined` until it arrives, a `store.queryCurrent` result's `ids` until its answer, and `permissionAt` until the page holds the tree. Test `ids === undefined` for loading and `ids.length === 0` for an empty list, never `!ids?.length`, which shows a list as empty while it loads. `.platform/docs/coding-your-ui.md` § *Loading and first paint* has each chain.
4. **Add the write.** Field edits: `v-model` on the resource path inside a `v-if` guard. Creates: `client.resources.transaction({ [crypto.randomUUID()]: { op: 'create', typeName, nodeId, value } })`, and if the new resource belongs in a list, put its id into the container's array in the same transaction. Deletes: `{ op: 'delete' }` at the id, and remove the id from any container that lists it.
5. **Build, then read the report.** `build` runs the type check over every `.vue`; a finding names the file and line. Fix real ones; a finding you judge harmless stays out of your reply, unless it leaves something a person would notice.
6. **Say what the view does in one sentence**, as the person using it would.

## What not to do

- Do not hold user data in a `ref` that outlives the component or in `localStorage`; the store is the state.
- Do not put optional chaining inside a `v-model` expression; guard with `v-if` instead.
- Do not generate ids on the server side or ask for them; the client mints every id.
- Do not record who a resource is shared with in its value, as a `members` or `sharedWith` field. The org tree's grants are the only record: share with `client.resources.invite` or `client.orgTree.setPermission` on the resource's node, and show the roster from `store.resources._OrgNode[nodeId].value.grants`, keeping the keys `isPersonSub` (from `@lumenize/resources/frontend`) says are people's. `access-control.md` § *Every box in that tree is a node* has the code, and each grant's `profileId` gives the name to show.
- Do not cast a value read from the store. `store.resources.<Type>[<id>].value` is typed from the ontology already, with one difference from the interface: a reference field such as `list: ShoppingList` reads as the list's id, a `string`, so compare it with an id. When a variable or parameter needs the type, it is `Stored<ShoppingItem>`, imported from `@lumenize/resources/frontend`; the bare interface says `list` is a whole list, which no stored value is.
- Do not store a node's id in a resource's value. `store.resources.<type>[<id>].meta.nodeId` names the node a resource is attached to, on a resource the page has just created too.
