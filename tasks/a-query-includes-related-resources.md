# A query includes the resources related to its rows

**Status:** Pass 1, with no phases yet, drafted on 2026-12-16 for Larry's read. It is exploratory, with no roadmap row (D6): what building it teaches may port back to the main line. Its design assumes [a-deleted-resource-is-found-by-a-query.md](a-deleted-resource-is-found-by-a-query.md) and [a-tab-subscribes-in-batches.md](a-tab-subscribes-in-batches.md), whose calls and batch it extends. It is docs-first, so the docs it names in DI14 are drafted before the phases.

## Conventions

IDs are numbered in the order items were raised, and never reused, so Q4 is the fourth question asked, wherever it sits. A gap is an item removed or answered. In a decision's cell, `(was Q2)` names the question it answered.

- `B` is something in today's code that stands in the way.
- `DI` is an item of design intent, and `C` a claim a reviewer can check against the code or a measurement.
- `Q` is an open question, and `D` a decision.

A **tab**, a **host**, a **node**, a **subscription** and a **batch** mean what [a-tab-subscribes-in-batches.md](a-tab-subscribes-in-batches.md) § *Conventions* says. **RM338** and **RM329** name the two task files § *Relationships* links, so RM338's DI14 is DI14 of [a-deleted-resource-is-found-by-a-query.md](a-deleted-resource-is-found-by-a-query.md).

A **relationship** is a field the ontology declares as another of its types, stored as the related resource's id (ADR-006). The examples use this ontology, where `customer` on `Order` and `order` and `product` on `LineItem` are relationships:

```ts
interface Customer { name: string; region: string }
interface Product { name: string; cents: number }
interface Order { /** @index */ customer: Customer; status: 'open' | 'shipped' }
interface LineItem { /** @index */ order: Order; product: Product; quantity: number }
```

A query's **rows** are what it holds today: the resources of its type under its node that its filter matches. An **include** names a relationship for a query to follow from its rows. It is **forward** when the row holds the relationship, as an order holds `customer`. It is **reverse** when another type's relationship names the row, as a line item's `order` names an order. The resources an include brings are the query's **included resources**. A **procedure** is an app's own code that a host runs in a facet when a caller asks it to.

## Objective

**A query may name relationships to include. Its answer then carries the resources those relationships relate to its rows, read in the host in the same call, each resource once. A subscription to the query holds its rows and its included resources as of one moment, and a commit that changes either brings the tab's copy up to date. A procedure gets the same answer from the host with one call.**

Today, in the names RM338 gives the calls, a page that lists the open orders under `sales` with each one's customer and line items opens a subscription for each customer and a query for each order:

```ts
const orders = store.queryCurrent({ typeName: 'Order', nodeId: 'sales', filter: { 'value.status': 'open' } });
// In the template, for each order: a subscription by id for its customer…
store.resources.Customer[store.resources.Order[id].value.customer]
// …and a live query of its line items, one for each order
store.queryCurrent({ typeName: 'LineItem', nodeId: 'sales', filter: { 'value.order': id } })
```

After this task, one query holds all three. The spelling is Q3's, and this is its recommendation:

```ts
const orders = store.queryCurrent({
  typeName: 'Order', nodeId: 'sales', filter: { 'value.status': 'open' },
  include: {
    'value.customer': {},                                  // forward: the field each order holds
    'LineItem.value.order': { include: { 'value.product': {} } }, // reverse, then forward from each item
  },
});
```

For 100 open orders with 5 line items each:

| | Today | After |
|---|---|---|
| Subscriptions the tab holds, each a row on the host | 201: the query, then 100 by id and 100 queries once the orders arrive | 1 |
| Round trips before the list renders whole | 2, since the customers' ids arrive with the orders, even with RM329's batch | 1 |
| Live queries of `LineItem` at `sales` | 100 of the 200 a type may have at a node | 0 |

## Context

**Larry decided on 2026-12-16 that the engine joins, and that procedures run in facets** (D1, D4). He asked whether N+1 reads, free inside a Durable Object, stay free across a facet's boundary. `experiments/facet-join-cost/RESULTS.md` measured it deployed:

- **Inside the object, a query costs too little to measure.** So N+1 and one batched read cost the same there: 3.0 to 3.8 ms for 100 orders and their 500 line items.
- **From a facet, each query costs 0.06 to 0.24 ms more.** N+1 from a facet cost 4.5 to 7 times the same N+1 in the object.
- **From a facet, a batched `$in` cost 2 to 3.5 times the object's read.** Most of that is rows crossing the boundary.

Teaching the batched `$in` as the way to join in a facet would leave it at 2 to 3.5 times the cost, and is the opposite of what someone who writes SQL expects. So the host joins, as SQL does, and a procedure asks for the joined answer in one call.

**The conversation began as a Cloudflare D1 alternative built on this engine,** with procedures as its stored procedures. Larry framed it as object-native, where an ORM maps objects onto tables. An include limited to declared relationships is the model he chose for a join, if there were to be one (D2). Paging is on the wire only, by cursor, with no skip (D3).

**Prior art agrees on most of the design.** A survey on 2026-12-16 read the official docs and shipped packages of sync engines, ORMs and query languages:

- **A query names a relationship that a schema declares.** Of the systems surveyed, MongoDB's `$lookup` and Firestore's new pipelines alone join on fields the query names (D2). InstantDB's InstaQL is nearest this file's spelling: a relationship's name is a key, and its value is a query object, nested.
- **A query API answers a nested tree, and a sync engine keeps each resource once.** InstantDB, Zero and Triplit hold each row once in a local store and build the nested view there. JSON:API's `included` carries each resource once on the wire, beside the primary data. DI8 and DI13 take both.
- **Every system with live joins tracks what a subscription read.** InstantDB matches each change against the patterns each query read. Convex re-runs a query function when a write overlaps the reads it recorded. Zero and Triplit patch each view as rows change. The systems without that machinery decline live joins: Supabase Realtime is one table to a subscription, Firestore's joining pipelines take no listener, and a MongoDB change stream refuses `$lookup`.
- **A limit inside an include is the hardest part to keep live** (D3). InstantDB applies a nested limit in the client only. Triplit refetches a query whole when it filters by `exists` or sorts by a related field. Zero refuses a limit through a junction table.

**A page has no good way to read related resources today.** `coding-your-ui.md` § *Lists with `v-for`* teaches a parent that holds an array of its children's ids, read with one subscription by id for each. It says a query language is deferred past a few hundred. § *Atomic append* then needs a handler that unions two tabs' appends to that array. A child that names its parent instead, as `LineItem.order` does, can only be found by a query for each parent.

A few things in today's code stand in the way:

- **B1. A descriptor has no field for a relationship.** `QueryDescriptor` in `query-hash.ts` holds `typeName`, `nodeId`, `filter` and `allowScan`, and `canonicalQueryHash` hashes those.
- **B2. No query path reads the ontology's relationships.** `installedOntology` hands back `relationships`, which the ontology's compile records for each type and field, and nothing in the plane reads it. The query compiler reads `fields`, where a to-one relationship is `{ kind: 'id', target }` and a to-many one is `unsupported`.
- **B3. A page's own batched read of a reverse relationship is refused past 100 ids.** A filter `{ 'value.order': { $in: ids } }` binds each id, and `compileWhere` refuses more than `MAX_BOUND_PARAMS`. Its descriptor also changes each time an order enters or leaves the list, which makes it a new live query.
- **B4. A commit finds its live queries by the written resource's own type.** `#touchedQueries` reads `queriesAt(typeName, nodes)` for each type written, so a write to a `Customer` reaches no query of `Order`.
- **B5. A commit tests each written resource against one query's filter, and nothing else.** `#changes` reads the written resource's rows before and after the commit, and asks whether each matched. Nothing asks whether a row the query holds relates to it.
- **B6. Each distinct query counts toward a cap.** `MAX_LIVE_QUERIES_PER_TYPE` is 200, counted by `distinctQueriesAt` for a type at a node. A query for each order's line items is a distinct query for each order.

The sections that follow give what the change is for, what it sits beside, what exists today with the fate of each part, and then the design. The open questions come last, ahead of the decisions already made.

## Goals

- **One call reads a list and what its rows relate to.** Today a page reads the related resources in a second round trip, one call for each (B1, B3).
- **One subscription holds them, however many rows there are.** Today each related resource is a subscription of its own, and each reverse read a live query toward the cap (B6).
- **Each resource still crosses the wire once and sits in the store once,** however many rows relate to it. Today's subscriptions by id already do this, and a nested answer would not: it would repeat a customer under each of their orders.
- **The join runs where a read costs nothing,** in the object that holds the rows. A procedure then pays the boundary once for its whole answer, and not once for each row.
- **A child may name its parent.** Today a one-to-many is best kept as an array of ids on the parent, with a handler for concurrent appends. A reverse include finds the children by the field each holds.
- **The rule for who reads what does not change.** Every included resource is one the caller may read, by the check a query already makes.

## Relationships

- **[a-deleted-resource-is-found-by-a-query.md](a-deleted-resource-is-found-by-a-query.md) comes before this,** as row RM338 of [roadmap-pre-alpha.md](roadmap-pre-alpha.md). An include is a clause of the calls it names, `queryCurrent` and its siblings, and DI5 leans on its rule that a resource's slot holds its latest snapshot.
- **[a-tab-subscribes-in-batches.md](a-tab-subscribes-in-batches.md) comes before this,** as row RM329 of [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md). A held query and its included resources are brought to a batch's end moment as one subscription (DI12).

## Current state

**Built already, and what becomes of each part:**

- **Carried over unchanged.** The `Snapshots` table and its primary key. `compileWhere`, and the rule that a query gives an index something to look up or sets `allowScan`. `MAX_BOUND_PARAMS`, which an include meets by reading its ids in chunks of 100, as the experiment did. A read by id, which a forward include is made of. The ontology's `relationships` record on each version row, and `fields`' `{ kind: 'id', target }`. The store's bucket, which holds one record for each resource under the key `resourceKey` spells, whatever reads it.
- **Adapted.**
  - `QueryDescriptor` gains `include`, and `canonicalQueryHash` hashes it with the filter.
  - The compiler resolves an include's path against the ontology, as `resolveFilterPath` resolves a filter's.
  - A query's first read carries its included resources beside its rows.
  - `#touchedQueries` also finds a query by each type it includes, and `#changes` also asks whether a written resource is related to a row the query holds.
  - `#movedQueries` moves included resources as it moves rows.
  - A batch's answer carries the included resources that changed, entered or left.
  - The store's query view gains what the page reads a reverse include through (DI14).
- **Left behind.** `coding-your-ui.md`'s advice to keep a one-to-many as an array on the parent, and its note that a query language is deferred. The array stays valid, and a forward include reads it.

## Design intent

### What an include names

- **DI1. An include names a relationship the ontology declares, and no other field** (D2). A forward include names a path of the row, `'value.customer'`. A reverse include names another type and its path, `'LineItem.value.order'`, whose target must be the query's type. Each resolves against the installed version, and a path that is not a relationship is refused with a `QueryError` naming it.
  - **C1.** `relationships[typeName][field]` holds `target`, `cardinality` and `container` for every relationship, to-many among them, and `installedOntology` already returns it.
  - **C2.** `{ include: { 'value.status': {} } }` on `Order` is refused, since `status` is no relationship. `{ include: { 'Product.value.name': {} } }` is refused too, since `name` is no relationship to `Order`.
- **DI2. An include may carry its own includes, and a reverse include its own filter.** `'LineItem.value.order': { filter: { 'value.quantity': { $gt: 1 } }, include: { 'value.product': {} } }` brings each order's line items of more than one, and each of their products. A forward include takes no filter, since it reads each id its row holds. Q5 asks how deep includes may nest.
- **DI3. An include takes no sort, limit or skip** (D3). A query takes none today, and its answer is paged on the wire only. A page sorts and counts what it holds, as `coding-your-ui.md` § *Data several people share* already teaches for rows.

### What an include reads

- **DI4. An include is made of the two reads a page already makes.** A forward include reads each related resource by id, as `read` does. A reverse include is a current query of the other type, whose filter names the rows' ids in chunks of 100. So an included resource is one the page could have read on its own, and has the same snapshot. `querySnapshots` takes no include, since its rows are history and the store holds none (RM338's DI14).
- **DI5. So a forward include brings a related resource's latest snapshot, deleted or not, and a reverse include brings the related resources that are not deleted** (recommended in Q7). An order whose customer was deleted holds the customer's tombstone, which a page can show as deleted. An id that names no resource brings nothing, since ADR-006 lets a reference dangle, and the page's read of it finds nothing, as a read by id does today. A deleted line item is no longer one of its order's items, whichever call the order came from. So `queryDeleted` of orders, with their line items included, holds each deleted order's items that are still current.
  - **C3.** RM338's DI14 puts a deleted resource's tombstone in its slot in the store, which is what a read by id answers.
- **DI6. The field that holds a relationship is indexed, whichever way an include follows it.** A reverse include looks its rows' ids up through that index: `LineItem.order` in the example. A forward include reads by key and needs no index to read. Its subscription needs one to find whether a written customer is related to a row (DI11), so `Order.customer` is indexed too. Without the index, an include needs `allowScan`, as a filter does.
  - **C4.** `@index` already takes a to-one relationship, which `fields` reads as `{ kind: 'id' }`. A to-many relationship has no index today. Q6 asks what a reverse include through one does.
- **DI7. An included resource is one under the query's node** (recommended in Q4). So the one check of `read` at the node, which admits a caller to every row, admits them to every included resource too. A related resource outside the node, or on another host, is not included. The page reads it by id, as it does today.
- **DI8. Each resource is in an answer once, keyed by its id, beside the rows and apart from them.** The answer names which ids are rows, and every other resource in it is included. A resource that is both a row and related to a row, such as an employee's manager in a query of employees, is a row. The links themselves are in the values: an order's `customer` field names its customer, and a line item's `order` field names its order. So the wire carries no table of links.
- **DI9. An include is read in the host, in the same run as its rows.** A first read's pages carry each row and then the resources it includes, in the read's order, and each resource once. A page counts both toward `QUERY_PAGE_BYTES`, so a row with thousands of line items can have them run on into the pages after it. Every page is as of the moment the read began, as RM338's DI4 says for any page.
  - **C11.** `QUERY_PAGE_BYTES` already bounds a page by the stored size of what it read, rows alone today. A page's scan stops before the row that would carry it past the bound, or after one row.
  - **C5.** The experiment measured this read in the object at 3.0 to 3.8 ms for 100 orders with 500 line items, deployed, against 2.9 to 6.0 ms for the same orders read one query at a time. Its query was a stand-in for the engine, and its RESULTS.md says how.

### A subscription that includes

- **DI10. A query with includes is one live query.** A tab holds one row for it, and it counts once toward `MAX_LIVE_QUERIES_PER_TYPE`, at its own type and node. Its included resources count toward nothing.
- **DI11. A commit touches the query when it changes a row, an included resource, or which resources are included.** A row that enters, leaves or changes its relationship field changes which resources are included. So does a related resource whose own relationship field now names a held row, or no longer names one.
  - **The host finds the query by each type it includes**, at the nodes at or above the written resource, as `#touchedQueries` finds a query by its own type today.
  - **C6.** Whether a written line item relates to a held order is a read by key of each order its `order` field named, before the commit and after it. Each order read is then tested against the query's filter.
  - **C7.** Whether a written customer relates to a held order is one look-up through the index on `Order.customer`, then the query's filter on each order it finds.
  - **C8.** An included resource leaves the query only when no row relates to it any more. A customer of two open orders stays when one order ships.
- **DI12. A batch brings a held query and its included resources to the batch's end moment together** (RM329's DI3). The answer carries each included resource that changed, entered or left, beside the rows.
  - **C9.** A tab that applies a batch's answer to what it held holds what a whole read at the end moment would answer, included resources among them.
  - **C10.** A change to the tree's shape moves included resources as it moves rows. When `west` moves out from under `sales`, a line item at `west` leaves each query at `sales` that included it.
- **DI13. A resource held by an include and by another subscription is one record in the store.** It leaves the store when nothing holds it, as a resource two queries hold does today.

### How a page reads it

- **DI14. A page reads a forward include as it reads any resource by id, and a reverse include through the query's view.** `store.resources.Customer[order.value.customer]` finds the customer already held, as `store.resources.Deal[id]` finds a query's row held today, and opens no subscription. The query's view answers the ids a reverse include relates to each row, so a template loops over an order's line items without a query of its own. The spelling is docs-first: `coding-your-ui.md` § *Data several people share: query it* and `api-reference.md`'s section on the query calls are drafted before the phases.

### A procedure asks once

- **DI15. An include is part of the query call, so every caller of the call has it.** A page calls it through the Client. The Galaxy calls it in-process, as RM338's DI9 says. A procedure calls it through the context its facet is handed, as an app's `onNewOntologyVersion` hook calls `query` through `new-ontology-version-context.ts` today. So a procedure gets the rows and their included resources with one call across the boundary, and pays for the rows that cross it and nothing per query.

## Constraints

- **ADR-006.** A relationship is an id, and the ontology declares it. A reference can name a resource on another host, which DI7 leaves out of an include.
- **ADR-004 and RM338.** A forward include reads a resource's latest snapshot, and a reverse include adds its call's clause, as each read does on its own.
- **ADR-001.** An include names fields the ontology declares, and adds no schema of its own. Its keys are typed as a filter's are, so `'customer'` without `value.` fails the type check.
- **ADR-002.** An included resource is a snapshot like any other, and round-trips the same value space.
- **ADR-025 and `security.md` § *Permission checks before resource mutation*.** A read of any type but `_OrgNode` asks the tree's `read`. DI7 keeps that one check at the query's node.
- **ADR-026.** A refused include rejects the call as a refused filter does.
- **ADR-003.** A procedure's call to its host is a call within one object, as [outside-world.md](outside-world.md) § *Sharp edges* says, and holds nothing across a hop.
- **`durable-objects.md` § *SQLite write-cost optimization*.** DI6's index costs one row written for each write of the type that holds the relationship.
- **`live.md`.** The `/live` scenario is written first. The change alters what a Client hears back, so the build ends with a deployed pass of the scenarios it wrote or touched.
- **`studio-guidance.md` and `documentation.md`.** The two docs are part of the guidance a model reads each turn. Their examples are checked against `for-docs.test.ts`, and `platform-embed.ts` is regenerated from them.

## Beyond this task

- **Procedures get a task file of their own** (D5), not yet written. It starts from the facet an app's `onNewOntologyVersion` hook runs in today, whose context already reads, queries and writes. It decides whose claims a procedure runs under: its caller's, as ADR-025 has our own code act for a person, or its author's, as SQL's `SECURITY DEFINER` does.
- ⚠️ Design consideration: a filter on a related resource's field, such as the orders whose customer's region is `CA`. Prisma calls these relation filters. An include's path and a filter's path are the same spelling, so a filter path through a relationship, `'value.customer.region'`, stays open. InstantDB and Triplit spell it that way. Through a to-many relationship a filter needs a word for any or all: Prisma's `some`, `every` and `none`, or Zero's `whereExists`. Its subscription would have to test a written customer against every row that names it, which DI11's look-up already does.
- ⚠️ Design consideration: a procedure that answers with query descriptors instead of rows. The host would then read them and send the rows to the tab, so no row crosses into the facet, and the tab could subscribe to the answer. The experiment's figures say what that saves: the rows' crossing, which was most of a procedure's cost.
- ⚠️ Design consideration: a live procedure. Convex records the index ranges and the reads by id that a query function makes, and runs the function again when a write overlaps them. A procedure here could be held live that way, paying the facet's boundary on each run, or answer with descriptors, as the bullet above says.
- ⚠️ Design consideration: aggregation over related resources, such as the total of each customer's open orders, is [time-series-cube.md](time-series-cube.md)'s kind of read. Nothing here may hold an included resource anywhere but the store's one record for it.
- ⚠️ Design consideration: an include on `querySnapshots`, where each historical row would bring its related resource as of the row's own moment. ADR-006 already says how a reference finds the version current at a moment. Nothing here may make an include read anything but the latest snapshot.
- ⚠️ Design consideration: an include across hosts. A related resource on another host is read there by id today, and DI7 keeps it so.

## Open questions

- **Q3. How is an include spelled?** The surveyed systems name a relationship's reverse direction in one of these ways. InstantDB and Prisma declare both names on one relationship. Zero, Hasura and Drizzle declare each direction on its own. EdgeQL (`.<customer[is Order]`) and Datomic (`:order/_customer`) derive it in the query from the forward link. `include` is the word Prisma, JSON:API and Triplit use.
  - *An object keyed by path, with a reverse include keyed `Type.path`.* `'value.customer'` and `'LineItem.value.order'`, as § *Objective* shows. Each key is a filter's spelling, and a nested include is an object again. The reverse is derived from the forward link, as EdgeQL and Datomic derive it, so the TS types stay the one declaration (ADR-001). `canonicalQueryHash` sorts an object's keys at every depth, so two pages that name the same includes in another order share one live query. Recommended.
  - *A reverse name declared on the forward field, as InstantDB declares both names of a link.* `/** @index @reverse lineItems */ order: Order` on `LineItem`, then `include: { lineItems: {} }` on an `Order` query. A template then reads `order.lineItems`. The tag is a second thing to keep right beside the type. A field `lineItems: LineItem[]` on `Order` cannot carry the name instead, since ADR-006 makes it a stored array of ids.
  - *An array of includes, each naming its path, and its type when reverse.* `[{ path: 'value.customer' }, { typeName: 'LineItem', path: 'value.order' }]`. It reads as a list of queries, and its keys are plainer to type-check. It is longer to write, and the hash keeps a list's order, so two orders of one list are two live queries.
  - *A name the page chooses in each query, as MongoDB's `as` does.* `{ lineItems: { from: 'LineItem', by: 'value.order' } }`. The page then reads `lineItems` by that name. That name is a second word for a relationship the ontology already names, and two pages can choose two words for it.
- **Q4. Is a related resource outside the query's node included?**
  - *No.* DI7: one check at the node covers it, and the host finds the query by an included type at the nodes above the write, as it finds rows today. A related resource elsewhere is read by id, as today. Recommended.
  - *Yes, wherever it is on the host.* Each included resource is checked for `read` at its own node, for each subscriber, at each commit, as a subscription by id is checked today. The host then finds such a query for every write of an included type, wherever it lands. More is included, and each commit costs more.
- **Q5. How deep may includes nest?**
  - *As deep as the ontology goes, with each level one more read.* A cycle stops at a resource already in the answer, as Datomic's pull stops at an entity it has already pulled. Recommended.
  - *One level.* Simpler to subscribe to, and a page needing a second level reads it by id.
- **Q6. What does a reverse include through a to-many relationship do?** `Project.members: User[]`, included from a user, asks which projects' arrays hold the user's id, and no index looks into an array. A query cannot look inside an array at all today: `compileWhere` refuses `$elemMatch`, `$size` and `$all`. Jennifer's almanac, the first user-developer spec, needs this. Its season view lists the entries whose `seasons` array names the season, and no `Season` holds its entries.
  - *It needs `allowScan`,* as any unindexed filter does. Recommended for now.
  - *It is refused,* and a page keeps the array's forward include, which reads by key.
  - *The host keeps a side table of each array's ids,* indexed. Every write to the array then writes a row for each id it adds or drops. MongoDB's multikey index does this for an array field.

- **Q7. Which snapshots does a reverse include hold?**
  - *The related resources that are not deleted, whichever call the query rides on.* A deleted line item is no longer one of its order's items, and a page that lists deleted items queries them on their own. Recommended.
  - *The call's own clause.* `queryDeleted` of orders would then include only deleted line items, which is rarely what a page showing deleted orders wants.
  - *A clause the include names,* `{ deleted: true }` beside its filter. It covers both, at the price of one more field.

## Decisions

Only decisions already made are here. Pass 2 completes the table.

| ID | Decision | Rejected alternative — why |
|---|---|---|
| D1 | The engine joins a query's rows to their related resources, in the host. Larry: *"We want declarative joins."* (2026-12-16, after `experiments/facet-join-cost/RESULTS.md`) | A join written in a procedure's code, N+1 or batched by hand. Both cost more from a facet, by the figures in § *Context*. The batched form is the right advice only in a facet, and is the opposite of what SQL teaches. |
| D2 | An include follows only relationships the ontology declares (Larry, 2026-12-16) | A join on any two fields the query names, as MongoDB's `$lookup` allows. The ontology already says which fields relate, so a second declaration in each query is one more thing to get wrong. An ORM mapping objects to tables was set aside too: the engine stores objects already. |
| D3 | An include takes no sort, limit or skip. Paging is on the wire, by cursor (Larry, 2026-12-16) | Skip, which he does not want in the API at all. Limit and sort may come later for queries, and an include would take them then. |
| D4 | Procedures run in a facet of the host (Larry, 2026-12-16): *"facets for stored procedures, maybe to combine multiple declarative join and/or non-join queries."* | A procedure as a separate Worker, which reads its host's data over a network hop. |
| D5 | This task builds the include only. Procedures get a task file of their own, which starts from the facet an app's hook runs in (was Q2; Larry, 2026-12-16) | Both in this task, which would hold the include until a procedure's claims are decided. Procedures left to [outside-world.md](outside-world.md), whose facet serves `onRequest` and `onSchedule` behind its secrets and egress phases. A procedure a Client calls needs neither. |
| D6 | This work is exploratory, and gets no roadmap row. What building it teaches may port back to the main line (was Q1; Larry, 2026-12-16) | A row in [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md), before the agent work, for Jennifer's almanac. Where anything goes in the main line is decided when it ports back. |
