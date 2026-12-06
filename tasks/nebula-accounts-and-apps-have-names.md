# Every account and app has a name, a picture and a description

**Status:** Pass 2. The phases were written on 2026-12-06, after Stage 1 ran on 2026-12-05 and again on 2026-12-06. No question is open, and Stage 2 has not run. It builds after the rename of bare "tier" (§ *Relationships*) and needs no wipe (C1, C6). Awaiting Larry's read are Claude's calls: D18, D19 and D24, and the parts of D17, D23 and D26 their rows mark as Claude's.

## Conventions

Items carry IDs, numbered in the order they were raised and never reused. D3 is the third decision made, wherever its row sits. A gap is an item removed or answered.

- `B` is something in today's code that stands in the way.
- `DI` is an item of design intent.
- `C` is a claim the design rests on that someone can check.
- `Q` is an open question.
- `D` is a decision.

## Objective

**A person is asked for their account's name on the account's page and for each app's name in its Studio, adds a picture and a description whenever they like, and sees them where a slug shows today.**

| Where | Today | After |
|---|---|---|
| Universe Signup | *Account name:* `northwind-traders-intl` | *Account address:* `northwind-traders-intl`.lumenize.dev |
| After accepting the emailed link | the link's page counts up the app's certificate, then Studio | the account's page, whose form asks for the account's name; the founder clicks their app, and Studio's form asks for its name |
| Studio, upper left | `northwind-traders-intl.crm` | the app's picture, **Customer Tracker**, and *Northwind Traders International* beneath |
| The browser tab | the host | Customer Tracker |
| The account's page | each app's slug | each app's picture, name and description |

## Context

**A Universe, Galaxy or Star has no human-friendly name anywhere, so its slug does two jobs.** It is the scope's identity, spelled into its host, and it is the only thing a page can show the person who made it. Every slug is capped at 30 characters, because a persona and a Star share one 63-character DNS label ([the domain-allocation record](archive/decision-domain-allocation.md) § *C — nested scope labels*), so a person whose business is "Northwind Traders International" is told their name is too long.

**Larry asked for the names in Studio on 2026-11-18** ([small-ui-tweaks-from-driving.md](small-ui-tweaks-from-driving.md), T1): the app's name large in the upper left, the account's name beneath it, and the app's name as the tab's title. The same day he asked for room for a logo and a description, readable by anyone with passage into the account or app. Eventually that includes a visitor with no login, which Jennifer's calendar needs, since she wants anyone to open it from a link.

What stands in the way today:

- **B2. The Universe has nothing to hold a name in.** `universe.ts` is a `setUniverseConfig`/`getUniverseConfig` pair over an untyped KV blob, with no Resources plane and so no org tree.
- **B3. Studio shows slugs.** The upper left shows the scope's id, `UniverseView.vue` lists apps by slug, and nothing sets `document.title`.
- **B4. A grant names one person.** A node's `grants` map a `sub` to a permission, which is `read`, `write` or `admin` (`_OrgNode` in `packages/resources/src/platform-types.ts`), and `resolvePermission` looks up the caller's own `sub`. A collaborator on an app's page has passage into its Universe and holds no grant there, and a tenant's member is in the same position in the app's Galaxy.
- **B5. A Client can write no platform type.** The client door and the store factory refuse every write that names a `_` type (`#refusePlatformTypes` in `resources.ts`, `platformTypeIsReadOnly` in `create-nebula-client.ts`). The reason is `_OrgNode`'s: a `put` there would turn `write` into `admin`. A name is a platform type that a person writes (D8, D11).
- **B6. The Universe runs no ontology version, and Studio's Client sends one from every host.** `connect()` in `App.vue` passes the chat ontology's version on the account's page as on an app's. A mesh node runs a call that carries a version only if the version equals its own (D18).

**Each scope's own page asks for its name.** Nothing derives "Northwind Traders International" from `northwind-traders-intl`, so a person has to type it. The account's page, at `northwind-traders-intl.lumenize.dev`, is the Universe's page. Studio, at `crm.northwind-traders-intl.lumenize.dev`, is the Galaxy's. Each one that finds no name puts up a form for a viewer who may write there, and the form has a Later button. One name is asked for elsewhere: Galaxy create's form, on the account's page, asks for the new app's. A scope created before this lands is therefore named the same way as a new one, and nothing here has to land before the wipe. A pre-alpha user signs up for a Universe of their own through a link Larry sends, and he recommends their name or nickname as its address.

The design below runs in this order:

- **What holds a name:** DI1, DI5, DI6 and DI8.
- **Who reads it:** DI2 and DI4.
- **How a page asks for one:** DI7.
- **How Studio shows it:** DI10.
- **What lets a person's page write it:** DI13.
- **What changes around it:** DI9, DI11, DI12 and DI14.

## Goals

1. **Each account and app is asked for its name on its own page.** The account's page asks for the account's, and Studio for the app's. A form opens when the page finds no name, for a viewer the page's own tree lets write it, and Later closes it. A menu opens the same form afterwards. Galaxy create's form asks for each later app's name as it creates the app. Today nothing asks for a name, there is nothing to change (B2), and Signup labels the slug the account's name.
2. **Name, picture and description show wherever a person looks for them.** Studio's upper left, the tab's title, and the account's page. Today they show the slug, or nothing (B3).
3. **Anyone at all reads them.** Passage gets a call to the mesh node, and a read of a Resource still needs a grant at its node. A collaborator holds none in the account, and a tenant's member none in the app's Galaxy (B4), so the `about` node carries a grant to `anyone`.
4. **The Universe is a mesh node like the other two.** It composes the Resources plane and exposes the same `resources` door and `resourcesResults` gate as the Galaxy and the Star. Goals 1 to 3 need only this (B2, B6). The untyped config pairs also leave all three mesh nodes, as this file's last phase, with a gate of its own (DI9). Nothing in the product calls the pairs (C3), and on the Universe they are the only methods.

## Relationships

- **After [nebula-galaxy-builds-its-tree.md](archive/nebula-galaxy-builds-its-tree.md), whose D3 and D11 this file's design follows.** The platform's own nodes come from each mesh node's own code, never a seed, so the `about` node and its grant to `anyone` come from each mesh node's `onStart`, which creates them through `ensureNode` as its system principal. That file built it for the Galaxy's `chat`, `messages` and `rounds`, and removed the seed.
- **After [archive/nebula-app-creates-its-nodes.md](archive/nebula-app-creates-its-nodes.md)**, now built and archived. Its D33 has the Galaxy's `onStart` create its nodes through the object an app's `onNewOntologyVersion` hook is handed, so the Universe's `onStart` creates `about` through that object too. It also edits `galaxy.ts` and `star.ts`, where this file deletes the config pairs.
- **After [nebula-resource-calls-name-their-mesh-node.md](archive/nebula-resource-calls-name-their-mesh-node.md)**, built and archived. It landed `client.at` and `store.at`, through which a page reads a platform type at another mesh node (§ *Current state*). It left these to this file: the first platform type a Client may write (DI13), the lesson that teaches `store.at` (DI14), and the first test of `client.at('universe')`.
- **Edits [docs/vision/auth.md](../docs/vision/auth.md), whose status is `accepted`.** This file changes what these sections say, so its build edits them:
  - **§ *Grants*** says a data-plane grant names a `sub`. It may also name `anyone` (DI2).
  - **§ *The data plane and fine-grained access control*** knows no grant that covers every caller with passage (DI2).
  - **§ *Why upward exists*** carries a note that no Universe holds a Workspace. The note stays, and gains that the Universe now holds a plane.
  - **§ *Routes outside both sequences*** calls `PUT /pictures` the upload of a profile's picture. It also takes an account's or app's (DI5).
- **After the rename of bare "tier"** (`tasks/backlog.md` § *Immediate work backlog*, D25). It lands `client.resources.permissionAt(nodeId)` and the `permission` field of a grant, which this file is written against.
- **Before [nebula-pre-alpha-fast-follow.md](nebula-pre-alpha-fast-follow.md) § *Item 24: Visitors read what anyone may*.** The `anyone` grantee lands here and covers anyone at all from its first day (D21). Item 24 gives a visitor passage, and changes no grant's meaning. It removes the guidance's sentence that a reader still needs a login (DI12).
- **Rows in [backlog.md](backlog.md) this build touches, each of which stays where it is:**
  - **A build's commit of the platform types shares no lock with a direct `writeSource`.** `_About` changes `_platform.d.ts` once, so every app's next build makes that commit. The residual is accepted.
  - **`HostWait` counts with no bound, and a new app's host can fail TLS on a fresh connection.** A founder's click runs the same wait, unchanged (D27).
  - **The new app's certificate wait is an onboarding slot.** A founder now fills the account's form while the certificate is issued, so the wait they watch is shorter. The slot is still there.
  - **Per-instance email branding.** A mail keeps the slug here (§ *Beyond this task*). That row is where a mail gains a name, which it would read from `_About`.
- **[nebula-pre-alpha.md](nebula-pre-alpha.md) § *Shared pages*** carries this as a `deploy` row, and its § *Scope full names* points here.
- **Takes T1** from [small-ui-tweaks-from-driving.md](small-ui-tweaks-from-driving.md).

## Current state

Built already:

- **A mesh node creates its own nodes in `onStart`, on every start.** The Galaxy's `#buildTree` calls `ensureNode` for `chat`, `messages` and `rounds` inside `lmz.asSystemPrincipal`. From nebula-app-creates-its-nodes.md's D33, it makes those calls through the object an app's hook is handed. `ensureNode` leaves an existing node as it stands and writes a new node's starting grants in the node's own write. A node added there therefore reaches every existing tree at its next start. *Adapted:* each mesh node's `onStart` creates `about` with `read` for `anyone` as its starting grant (DI1, DI2, C1).
- **The Galaxy's own types are an ontology built from code, and Studio's Client sends its version from every host.** `#chatOntologySource()` answers `chatOntologySeedRow()`, which `apps/nebula/scripts/gen-validator-seeds.ts` regenerates. `connect()` in `App.vue` passes `CHAT_MESSAGE_ONTOLOGY_VERSION` on the account's page as on an app's. The Galaxy and the Star each compose `Resources` with an ontology source. *Carried over:* the Universe composes it the same way, on the chat ontology's row. `connect()` is therefore unchanged (DI4, D18, C6).
- **The chat has a fixed Resource id and fixed node ids.** `DEFAULT_CHAT_ID`, `CHAT_NODE_ID` and `ROUNDS_NODE_ID` in `chat-constants.ts` are constants client and server agree on, so a client reads the thread with no lookup. *Carried over:* the new Resource and its node get the same (DI1).
- **The root node's label is `'Root'`.** *Carried over unchanged:* the name lives in a Resource beneath it (D4).
- **The claim and Galaxy create take slugs only.** `claimUniverse(slug, appSlug, email, origin)` in `auth-registry.ts`, and `AuthFacade.createGalaxy(universeGalaxyId)`. *Carried over unchanged:* a name never rides either (D9).
- **A claim's link returns the founder to the first app's Studio.** `claimUniverse` stores `#scopeHome(galaxy, origin)` as the link's return, and `MagicLinkScreen` counts up the app's certificate before going there; a ticket claim accepted on Home waits on the same count-up. *Adapted:* both land on the account's page instead (DI7).
- **The harness's `signUpInBrowser` waits for the app's host after Accept** (`harness/lib/browser.ts`), and every scenario that signs up in a browser goes through it. `signup-to-first-app` drives the same pages itself, and `signup-one-email` asserts that the accepted link's redirect is the app's Studio. *Adapted:* the first two answer the account's form, click the app and answer Studio's, as a founder does, and the third asserts the account's page.
- **About half the registry opens Studio in a browser without that helper,** as an admin of an app the harness provisioned through a Client. Each would meet Studio's form on every load, since the app has no name. *Adapted:* the provisioning helper writes both names with the founder's own Client, as a founder who filled the forms would have. A scenario about the form provisions without them.
- **The account's page counts up a newly created app's certificate** before entering Studio (`HostWait`, from `App.vue`). `HostWait` leaves by itself as soon as the host answers, and it shows nothing when the first probe succeeds, which every local probe does. *Carried over unchanged:* a founder's click on their first app runs the same wait (D27).
- **A Star's `onStart` creates no node today.** It logs one line and composes `Resources`. Its app's ontology is not installed yet at that point. *Adapted:* it creates `about` on its tree as its system principal (D17, C12).
- **Every ontology carries the platform's types.** `PLATFORM_RESOURCE_TYPES` in `packages/resources/src/platform-types.ts` declares them, and the Galaxy writes them into every app's `src/ontology/` as `_platform.d.ts`. The chat ontology's row holds the same file, since the tree itself is `_OrgNode` resources. The plane also keeps a generated copy of their fields, `PLATFORM_FIELDS`, which `packages/resources/scripts/gen-platform-fields.ts` writes and the package's `test` script checks. *Adapted:* `_About` joins them, so every ontology carries it (DI4, D11, C11). The copy is generated again in the same change.
- **A Client's call names the mesh node it is sent to.** `client.resources` and `client.orgTree` call the page's own mesh node, and each call carries the page's ontology version. `client.at(target)` and `store.at(target)` name any other, by tier or by binding and instance name. A call there carries no version, and the mesh node runs it on platform types alone (`#gateClientOp` in `resources.ts`). *Carried over:* an app's page reads its account's `_About` through `store.at('universe')` (D12). Nothing answers that tier today, because the Universe composes no plane (B2).
- **A one-time call made before the Client's first connection is bounded, and a subscription is not.** A `read` rejects after its `timeoutMs`, or after Mesh's default. A subscription's handle is returned at once and fills when the connection arrives. *Carried over:* a component that reads `_About` through the store shows the slug until then (DI6).
- **The client door's `transaction` throws its refusals,** of a call with no version and of a platform type's op alike. *Carried over:* a criterion here that matches either one matches a rejection's message.
- **The client door and the store factory refuse every write to a `_` type** (B5). *Adapted:* each asks the type's own entry (DI13).
- **`client.at` refuses a tier below the page's own, since it names no one mesh node.** *Carried over:* the account's page names an app's Galaxy by binding and instance name, `{ bindingName: 'GALAXY', instanceName: 'acme.crm' }`. `createGalaxy` returns that instance name, and needs dominion over the account (DI7).
- **A subscription to an id nothing holds yet is alive.** Its store entry reads `undefined` until the mesh node answers, then `null`, and a later create is pushed to it (`api-reference.md` § *An id nothing holds yet*). A read through `store.at` behaves the same way, and so does a subscribe that carries no version. *Carried over:* a page that opened before the first name was written sees it arrive (D15).
- **A page works out what its viewer may do at a node with `tierAt`** (`org-ops.ts`). It answers `read`, `write`, `admin` or `null`, and counts dominion over the page's host as `admin`. It takes a tree and the Client's claims as arguments, and it asks about the page's host whatever tree it is handed. The rename ahead of this build replaces it with `client.resources.permissionAt(nodeId)`, which takes no tree (D23, D25). *Carried over:* a page opens its form only where it answers `write` or `admin` at `about` (DI7).
- **Studio's avatar menu is on every page.** It holds Home, Profile, Email addresses and Log out. On an app's page it also holds App settings, which opens the app's tenants and its delete at `?app` (`AppSettings.vue`). The account's page is `UniverseView.vue`, on the account's host. Profile, App settings and the account page's create form are overlays the URL opens, `?profile`, `?app` and `?create` (`view-state.ts`). The create form also opens by itself for an account with no apps, by putting `?create` in the URL in place. *Adapted:* the menu gains an entry that opens the form for the page's own scope, at `?about` (DI7, D28).
- **Profile pictures.** `PUT /pictures` takes an authenticated upload, `GET /pictures/{key}` serves it to any request, immutably, and the stored value is the relative path (`apps/nebula/src/profile-pictures.ts`). *Carried over unchanged:* an account's or app's picture is uploaded through the same route (DI5, D24).
- **The three config pairs**, on `Universe`, `Galaxy` and `Star`. *Left behind:* deleted, with every test and scenario that probed through them re-pointed (DI9).

Missing:

- A founder's landing on the account's page after accepting, the form on the account's page and in Studio, its entry in the avatar menu, and the name field on Galaxy create's form.
- The `about` node, the `_About` type, and the grantee `anyone`.
- A plane on the Universe.
- A platform type a Client may write (DI13).
- Name, picture and description in Studio and the tab's title.
- Signup's address labels (DI11), and the `store.at` lesson in `coding-your-ui.md` (DI14).
- The config pairs' removal (DI9).

## Design intent

- **DI1. An account's or app's name, picture and description are one Resource, at a fixed id, on a node of its tree.** Its type is the platform type `_About` (D10, D11).
  - **The id.** It is a constant, so a page reads the Resource with no lookup wherever its node sits. It and the node's id are declared in `@lumenize/resources` and exported from its frontend entry beside `ROOT_NODE_ID`, so a generated app imports them too.
  - **The node.** Each mesh node's `onStart` creates a node slugged `about` beneath the root, at a fixed node id as the `chat` node's is, and the Resource is created there. An admin may rename it or change its grants, as with any node. A start brings back one an admin deleted, as the Galaxy brings back its chat nodes, and leaves its grants as they were. Its slug is taken beneath the root, which matters in a Star, whose tree is also its app's (D17, DI15).
  - **The type.** It has a `name`, and an optional `picture` and `description`. A later field, a tagline say, is one more optional field, the only change ADR-024 allows a platform type. A change keeps its history (ADR-004) and reaches open pages through the Resource's subscription.

  ```ts
  // The declaration every ontology carries
  interface _About {
    name: string;
    picture?: string;       // a path the picture route returned
    description?: string;
  }
  
  // What an account's Resource holds, at the fixed id
  {
    name: 'Northwind Traders International',
    picture: '/pictures/0b6f5c1e-7a52-4d0e-9c37-5e1d2a9f8b44.png',
    description: 'Importers of fine foods since 1994',
  }
  
  // How a mesh node's onStart asks for the node, and the node it gets
  tree.ensureNode(ABOUT_NODE_ID, ROOT_NODE_ID, 'about', 'About',
    [{ sub: 'anyone', permission: 'read' }]);
  {
    slug: 'about', label: 'About',
    parents: [ROOT_NODE_ID], grants: { anyone: 'read' },
  }

  // Whether this page's viewer may write the name, with no call
  const mine = client.resources.permissionAt(ABOUT_NODE_ID);
  const mayWrite = mine === 'write' || mine === 'admin';
  
  // An app's page shows its account's name, or the slug until one is written
  const about = computed(() => store.at('universe')._About[ABOUT_ID]);
  const accountName = computed(() => about.value?.value?.name ?? slug);
  ```
- **DI2. A grant to `anyone` at a node lets anyone at all read what the node holds: it gives `read` there to every caller with passage into the scope** (D21, D29). `anyone` is a grantee, written as a key of a node's `grants` like any `sub`, and `getEffectivePermission` counts it beside the caller's own `sub`. Every reader of grants goes through that function, `permissionAt` and `checkPermission` included, so each counts it. `ensureNode` writes `read` for `anyone` at `about` as the node's starting grant, an ordinary grant an admin can change and one a later start does not write back.
  - **Who it covers.** Every call that reaches a plane has passed the mesh node's passage check (C2), so `anyone` covers exactly the callers with passage. Today a caller needs a login to have passage, and anyone with an email address can get one. Item 24 gives a visitor passage with no login. The grant means the same before and after.
  - **Only `read`.** Every write must be attributable, so `read` is the only permission `anyone` will ever hold (D7). An admin may grant it at any node, and `setPermission` refuses `write` or `admin` for it, with a message that says why. Every write is therefore made by someone an admin named, or under dominion.
- **DI4. The Universe composes the Resources plane** and exposes the same `@mesh()`-decorated `resources` getter, and the same `resourcesResults` getter with no `@mesh()`, as the Galaxy and the Star. Its ontology is the chat ontology's row, which the Galaxy runs too (D18). Every ontology holds the platform types, and `_About` is one of them. So the Universe, the Galaxy and every app's Star hold the same type with no declaration of their own (D11).
- **DI5. A picture is a path the picture route returned,** `/pictures/{key}`. The form uploads it as Studio's profile form does: it shrinks the file in the page, sends it with `PUT /pictures`, and writes the path it gets back into `_About`. That write is the access control, so the route gains no second kind of picture and no server code changes (D24).
- **DI6. A scope with no name shows its slug.** Nothing is written until someone types a name, so a scope created before this lands has no such Resource. Every page treats its absence, and a refused read, as "show the slug".
- **DI7. Each scope's own page asks for its name, in a form** (D26). No page of ours is a Star's, so none asks for a Star's name.
  - **When it opens.** The form is an overlay the URL opens, `?about`, and the URL is its only opener (ADR-017, D28). The page puts `?about` in the URL in place, once on each load, when its store entry reads `null`. That value says the mesh node answered and holds no name, so the page never asks while the entry reads `undefined` (D15). It asks the same way when the Resource sits on a node other than `about`, which the entry's `meta.nodeId` shows (D20). The flag opens the form only for a viewer whose permission at the page's own `about` is `write` or `admin`, which `permissionAt` answers with no call (D23). For anyone else it opens nothing.
  - **What it holds.** A name, a picture and a description, with Save and Later. Save is one transaction at the page's own mesh node, with the viewer's token (D8). It is a `create` at `about` where the entry reads `null`, and a `put` where the Resource sits at `about`. Where it sits on another node, it is a `move` to `about` with the `put`. Later writes nothing. Each takes `?about` out of the URL. The next load finds no name and asks again, every time, until a name exists.
  - **Coming back.** The avatar menu has an entry for a viewer with that same permission, *About this account* on the account's page and *About this app* in Studio. It navigates to `?about`, which opens the same form filled with what the Resource holds. That is how a name, picture or description is changed later, and a link with `?about` on it opens the form for whoever may write.
  - **After a claim.** The founder lands on the account's page (D9), whose form asks for the account's name. The page then shows their one app, and the founder clicks it. That click runs the wait for the app's certificate as it does today, and Studio's form asks for the app's name. Nothing moves the founder on by itself (D27).
  - **Creating another app.** Galaxy create's form, on the account's page, asks for the app's name (D1, DI11). This is the one write a page sends to another mesh node: once `createGalaxy` returns, the page writes the name at the new app's Galaxy, which it names by binding and instance name. The page computes no permission for it and makes the call. No refusal is expected, since `createGalaxy` already needed dominion over the account, so this branch only surfaces an unexpected rejection. A write that rejects shows its message briefly, and the page moves to the new app's Studio either way, where the form asks, since no name was written.
  - **Later.** A scope created before this lands, and one whose founder pressed Later, asks on the next visit by someone who may write.
- **DI8. A name is for display only.** It is never in a URL, never unique, never compared and never looked up. A name that had to be unique would be a second identifier. The slug was capped, not hashed, so that a scope has one. A persona's name already follows this rule.
- **DI9. The config pairs leave all three mesh nodes, as this file's last phase.** A test or scenario that probed passage through a `get…Config` reads the new Resource instead, and one that probed dominion through a `set…Config` writes it. Each still tells a refusal apart by its message, so no limb loses its control.
  - **The phase has a gate of its own:** the whole registry's sweep, and a mutation for each limb it re-pointed. Those tests and scenarios are the net under passage and dominion, and a limb that passes while it controls nothing is the quiet failure.
  - **The pairs are named outside the code too.** `security.md` says Galaxy configuration stays behind dominion, `galaxy.ts`'s header comment says the same, and the `/live` skill uses `setGalaxyConfig` as its example. The phase edits each.
  - **[nebula-outside-world.md](nebula-outside-world.md) plans to keep a secret's mode in Galaxy config.** That plan needs another home for it. D10 leaves `Settings` free for an admin-only type, and that file decides.
- **DI10. Studio shows them, as text.** On an app's page the upper left shows the app's picture and its name large, with the account's name beneath, and the tab's title is the app's name. On the account's page the header shows the account's, and each app in its list shows its picture, name and description. Each is changed in its own page's form (DI7). No page edits another scope's, apart from the name Galaxy create's form takes.
  - **On an app's page the account's name is linked to the account's page.** Studio never asks for the account's name, and it computes nothing about the account's tree.
  - **The account's page reads each listed app's `_About` at its Galaxy,** with one subscription for each app, which wakes that app's Galaxy when the page loads. It reads them only for a viewer who holds dominion over the account. Anyone else has no passage down into an app, and sees its slug.
- **DI11. Universe Signup asks for addresses, and Galaxy create for a name first.** Signup asks for the account's and the app's address, each shown as the host it spells (`northwind-traders-intl.lumenize.dev`), so the 30-character cap reads as a URL rule. It is also where a person first sees that the account gets a subdomain of its own. Galaxy create's form asks for the name and derives the address from it as the person types (lower case, hyphens, cut at 30 characters), editable. "Inventory Counts" becomes `inventory-counts`. The slug's rules and the cap are unchanged.
- **DI12. Wherever `anyone` can be granted, the guidance says it covers anyone at all** (D21, D29). No Studio page sets a grant, so the sentence sits in the guidance the model reads. It goes beside `setPermission` in `api-reference.md`, and in `access-control.md`, where a model chooses how to share. It says that a grant to `anyone` lets anyone at all read what the node holds: a member or not, with a login or without one. It does not use the word "public", which ADR-012 keeps for a profile's fields. Until Item 24 a reader still needs a login. A grant on a Galaxy's chat node would therefore show the app's Studio conversation to anyone at all. An app that means "every member" names its members in grants, as the tree already allows.
- **DI13. Each platform type says whether a Client may write it** (D19, B5). An entry of `PLATFORM_RESOURCE_TYPES` is `{ name, clientTransaction: 'allowed' | 'refused', dts }`. `_About`'s entry says `'allowed'`, and `_OrgNode`'s says `'refused'`, as every other entry does. The field is required. The client door and the store factory ask that one list, and each refuses a `_` type unless its entry says `'allowed'`. This is the file's first phase, since no page can write a name before it. It changes:
  - **In `resources.ts`:** `isPlatformType` and `#refusePlatformTypes`.
  - **In `create-nebula-client.ts`:** `platformTypeIsReadOnly` and each check that throws it. Those are a write through any view, a delete, and an assignment to an address's whole view.
  - **In the guidance:** `security.md`'s rule on the client door's `transaction`, and the sentences in `api-reference.md` that call a `_` type, and another mesh node's view, read-only.
- **DI14. `coding-your-ui.md` teaches `store.at`, with `_About` as the example** (Larry, 2026-12-05). `api-reference.md` documents `client.at` and `store.at` already, and no lesson uses either, so a generated app's page reads nothing at another mesh node. The lesson shows an app's name read at `'galaxy'`, in a block the example checker runs.
- **DI15. The guidance says every Star has an `about` node that anyone can read** (D17). The model reads that the node exists in every Star, that it holds the Star's `_About`, that anyone can read what sits on it, and that an app's own node needs another slug. It goes where the model learns to create nodes, and in `access-control.md`. Without it a generated app that puts its own data on `about` publishes it, and nothing goes red.

Claims the design rests on:

- **C1.** A mesh node's `onStart` runs whenever its constructor does, and `ensureNode` writes a node's starting grants only when it creates the node, resolving `created: false` and writing nothing for a node already there. The `about` node and its grant therefore reach a tree created before this lands, where the node is new.
- **C2.** Every call that reaches a scoped node's plane has passed `requirePassage` there first, so a grant to `anyone` covers no caller without passage.
- **C3.** Nothing in `apps/nebula/src`, `packages/resources/src` or `apps/nebula-studio-ui/src` calls a config pair; every caller is a test or a `/live` scenario. `grep -rln 'UniverseConfig\|GalaxyConfig\|StarConfig' apps packages .claude tasks docs website` lists them, with the mentions DI9 names.
- **C4.** Creating a scope clears whatever Durable Objects of that name held before, through `hooks.teardown` in `auth-facade.ts`. That clearing finishes before any page can write a name, on both paths: `settleAcceptance` runs it before answering the Accept, and `createGalaxy` before it returns. A name written afterwards is never wiped.
- **C5.** A Galaxy collaborator has passage into the Universe, since an app's host is beneath its account's and passage runs upward.
- **C6.** A change to an ontology built from code is a new version the plane installs at its next start, and a Resource already written stays valid under a type that only gains optional fields.
- **C7.** `anyone` matches no person by accident: a person's `sub` is a UUID, and an agent or system principal's names its kind (`agent:lumenize`, `system:acme.crm`).
- **C8.** A Resource is read by its id and checked at the node it sits on, so a reader needs no node id to find it, and renaming the node changes nothing for a reader.
- **C9.** A grant a caller chose is written by `setPermission` or as one of `ensureNode`'s starting grants, so the refusal of `write` or `admin` for `anyone` sits in the check both share. An invite writes only the invitee's own `sub`.
- **C10.** The account's host answers as soon as the account exists, since `*.lumenize.dev` covers one label (ADR-021) and no certificate is ordered for it.
- **C11.** An entry added to `PLATFORM_RESOURCE_TYPES` reaches every app's ontology at its next build, which moves the app's version, and the chat ontology at the next deploy. A Star whose app has not been built since runs without `_About`, and nothing reads `_About` on a Star yet.
- **C12.** A Star's tree accepts `ensureNode` before its app's ontology is installed, since a node is the platform type `_OrgNode`. Unchecked. If it is false, the Star creates the node when its first ontology version installs.

## Constraints

- **[ADR-004](../docs/adr/004-snodgrass-temporal-resources.md)**: the Resource keeps every change.
- **[ADR-008](../docs/adr/008-full-org-tree-visibility.md)**: the tree stays visible to members. A grant to `anyone` covers what its node holds, and leaves the tree's own visibility unchanged.
- **[ADR-015](../docs/adr/015-passage-and-dominion.md)**: changing follows dominion, downward only.
- **[ADR-017](../docs/adr/017-the-url-is-the-view-state.md)**: all view state is in the URL, so the form is the overlay `?about`, opened only through `navigate` in `view-state.ts` (`ui-routing.md`). **[ADR-021](../docs/adr/021-every-scope-has-its-own-host.md)**: the host spells the scope, and the name never enters a URL.
- **[ADR-018](../docs/adr/018-singleton-is-the-scarce-resource.md)**: nothing here is stored on or read from the Registry, since every page that shows a name would read it.
- **[ADR-025](../docs/adr/025-fine-grained-access-is-the-orgtree.md)**: the grant to `anyone` is a grant in the tree, checked by the same check, and our own server code never skips that check on its own say-so for work a person sees. A name is written by a person (D8), so no server code writes one.
- **`ui-theming.md`** and **`ui-routing.md`** for the Studio change; the tab's title is derived from what the page shows. Studio says *account* and *app*, never *scope*.

## Beyond this task

- **A Star's name and picture** would be the same Resource in its own tree. The node is created by this file (D17), and every app's ontology already holds `_About` (D11). No page creates a tenant Star in pre-alpha.
- **A generated app showing its app's name and picture**, in a title bar or on its login page, reads `store.at('galaxy')._About[id]` at the Resource's fixed id, with the passage its Client already has. This file teaches that read in `coding-your-ui.md` (§ *Relationships*). A scaffold that shows the name unasked stays beyond it, and so does a login page shown before login, which needs Item 24's visitor.
- **Search across accounts and apps by description** is an index fed from each one's Resource, a cache of it under ADR-010's replication rule. It lives wherever search lives then, never on the Registry. A name is unverified, so a surface that shows one outside its scope also shows the host. A description index owes a signal against generated filler before it ships.
- **Home, the consent modal, and the invite and login emails keep the slug.** Each runs on the platform host or in an inbox, with no passage into the scope, and D3 keeps the name off the Registry they read.
- **A favicon per scope** (T1's later half) can be its picture.

## Open questions

None open.

## Decisions

A row that replaced an earlier one says so once, and describes what it rejected.

| ID | Decision | Rejected alternative — why |
|---|---|---|
| D1 | **Galaxy create's form asks for each later app's name. A new founder is asked for the account's name on the account's page, and for the first app's in Studio** (Larry, 2026-09-11; D9 and D26 say where a founder is asked). | Signup only, with Galaxy create showing the slug: every later app would be named by its slug. |
| D2 | **The names show in Studio's upper left and as the tab's title** (Larry, 2026-11-18, T1). | Capture now, display later: pre-alpha's plan until T1. |
| D3 | **Nothing here is stored on the Registry's `Scopes`** (2026-09-29, restated 2026-11-18). | A column there, for one place to search descriptions: every page that shows a name would read the singleton (ADR-018), and search is better served by an index fed from each scope. |
| D4 | **The name, picture and description are one Resource at a fixed id, on a node slugged `about`, which is a convention** (Larry, 2026-11-18; was Q1). It reserves no id and no type. It does take the slug `about` beneath the root, as any node takes its slug, and in a Star that is the app's tree too (D17). | The root's label: no history, no room for a picture, and members alone see the tree (ADR-008), so a visitor could read it only by a second visibility rule. A field on every node: the same limits, on every node, nearly always empty. A reserved `_meta` slug: the fixed Resource id already finds it, the grant makes it readable, and `_meta` fails the slug rule (`SLUG_RE` in `parse-id.ts`). |
| D5 | **`anyone` is a grantee, never a permission, and never a visitor's `sub`** (2026-11-18). | A fourth permission: it mixes who with what. A visitor whose `sub` is `anyone`: the check needs `anyone` for logged-in callers anyway, and every visitor would share one identity. |
| D6 | **Visitors who never log in are a task of their own** (Larry, 2026-11-18). | One file for all `anyone` work: the names would wait on the visitor token's security design, which nothing here needs. |
| D7 | **An admin may grant `anyone` at any node, and only `read`** (Larry, 2026-11-18; was Q3). `anyone` covers people no admin chose. Through open Star self-signup, anyone with an email address is a tenant's member, with passage up into the app's Galaxy and the account's Universe, and from Item 24 a visitor needs no address at all. | Any permission: every write must be attributable, and a write under `anyone` is made by someone no admin named, and from Item 24 by a visitor with no identity. It would also let any address store what it likes. ADR-004 keeps every snapshot, so spam outlives its deletion, and it can push one object toward its 10 GB ceiling, which is an outage rather than a bill. Only at `about`: it hard-codes a convention. |
| D8 | **A person writes the name they typed, with their own token, never `agent:lumenize`** (Larry, 2026-11-18). Naming is a person's act with a timing gap, not agent work, and the record names them. | The creation hook writing it as `agent:lumenize`, holding `write` at `about`: one mechanism that always lands, but the record would name Lumenize's principal for a person's choice, and that principal is kept for the agent's own writes. |
| D9 | **A name is asked for whenever a page that may write it finds none, and a founder lands on the account's page after accepting a claim** (Larry, 2026-11-18; was Q2). D26 says which page asks for which name. | Typed at signup and stored on the new node until a page that may write moves it: the claim and the creation hook both change, and the account's name still waits for the account's page, since Studio holds no dominion over the account. The creator's page at Galaxy create beside a stored name at signup: two mechanisms for one job. Asked on the link's page at Accept: it runs on the platform host, which can write into no account. |
| D10 | **The type is `_About`** (Larry, 2026-11-18; was Q4; the `_` is D11's). It says what a reader finds inside, who this account or app is in its own words, as GitHub's About box does for a repository. | `Settings`: the word for admin configuration, so it invites fields such as a webhook URL or a billing contact onto a record anyone may read, and adding a field to the type publishes it with no grant changed. It suits the page where a person edits these, as Studio's App settings does, and stays free for an admin-only type on a node with no `anyone` grant. `Brand`: fits a name and a logo, a description less well. `Meta`: it says nothing about what is inside. `Scope`: Studio never says it. |
| D11 | **`_About` is a platform type, declared once in `PLATFORM_RESOURCE_TYPES`** (Larry, 2026-12-03; was Q7). Each mesh node runs its app's types and the platform types, and a page reads a platform type at any mesh node with no version (nebula-resource-calls-name-their-mesh-node.md D4). So an app's page reads its account's name from the Universe, and a Star's name needs no change to any app. | `About` in the Universe's and the chat ontology, from one declaration: an app's page holds neither version, so it could not read its account's name. `About` with no prefix: `apps/nebula/src/platform-types.ts` refuses a platform type outside the reserved `_` namespace, and an app could declare an `About` of its own. |
| D12 | **An app's page subscribes to its account's `_About` at the Universe, by reading `store.at('universe')._About[id]` in the component that shows it** (Larry, 2026-12-05; was Q5). A rename then arrives on an open page, and a missing name reads `null`, which the page shows as the slug (DI6). A generated app reads its app's name at `'galaxy'` the same way. | A one-time `client.at('universe').resources.read`: an account renamed while Studio is open would stay stale until a reload. An explicit `resources.subscribe`: the same subscription with a handle to dispose of, which a component does not need. |
| D15 | **A page that opened before the first name was written sees it arrive, with nothing more built, and the prompt for a missing name shows only once the entry reads `null`** (Larry, 2026-12-05; was Q6). D12's read is a subscription, and one to an id nothing holds yet is alive (§ *Current state*). | A query at `about` for `_About`, to hold an empty result and deliver the create: a second way to read one Resource at a fixed id, which nothing needs now. The prompt shown whenever the entry holds no name: it would flash on every load of a named account, while the entry still reads `undefined`. |
| D16 | **The node is slugged `about` and labelled `About`** (Larry, 2026-12-05; was Q8). The node and the `_About` it holds then share one word. | `meta`: a snapshot's meta is another thing. A filter names it as `meta.validFrom`, and a component reads it at an entry's `.meta`, so each mention of the node would have to say which one it means. `public`: it names the grant, which an admin may change. `info`: it says no more than `meta` did. |
| D17 | **The Universe, the Galaxy and every Star create the `about` node in `onStart`** (Larry, 2026-12-05; kept on 2026-12-06 against deferring the Star's). No tenant tree exists today, so the node collides with nothing now. A Star's tree is also its app's, so the guidance tells the model the slug is taken and anyone can read the node (DI15). These parts are Claude's. A Star that already holds a root child slugged `about` keeps the app's node, logs the refusal at `warn`, which raises no Workers Issue, and starts without ours. An app that asks for the slug later gets `SlugTakenError`. A start brings back a deleted `about` node. In a Star the node's one use today is as the target of the tests that probed the config pairs (DI9). | The Universe and the Galaxy alone, with the Star's probes moved to a read of the root node: a Star's name would later add the node to every tenant tree that exists by then, and collide with each app that used the slug meanwhile. A Star creating it only when its app asks: a third way to create one node. Logging the collision at `error`: a standing Workers Issue for a state the app's owner chose. |
| D18 | **The Universe composes the plane on the chat ontology's row, the one the Galaxy runs, so Studio's Client holds one version on every host** (Claude, 2026-12-05, under Larry's standing word on platform types; replaces D14). `connect()` is unchanged, and every call the account's page sends to the Universe carries its version, as ADR-024 says. The Universe then also accepts the chat's types, which nothing there creates. | Studio's Client holding no version on the account's page: ADR-024 has every call to a page's own mesh node carry the page's version, and this would change that without saying so. An ontology of the platform types alone, with a version constant of its own: a second seed row, and a branch in `connect()` on which host the page is on. |
| D19 | **Each entry of `PLATFORM_RESOURCE_TYPES` says whether a Client's `transaction` may name the type** (Claude, 2026-12-05, under the same word; replaces D13). DI13 has the entry's shape and the sites that change. A `_` name the list does not hold is refused. The `_` prefix keeps its other job: a call with no version may name any `_` type. An `'allowed'` type's write is decided by the tree's `write`, as an app's type is (ADR-025). | A `@writtenBy` tag on each interface: three readers would have to learn it, the module-load check's pattern breaks on a leading comment, and the tag would sit in `_platform.d.ts`, where a model could copy it onto an app's type to no effect. A door that refuses a set of named types: a `_` name outside the set would be open. The prefix alone, as today: `_About` could not be written. |
| D20 | **The first `_About` create is open to anyone who holds `write` at some node, and nothing guards it** (Larry, 2026-12-05, on Stage 1's finding). A collaborator could create it at the fixed id on a node of their own before an admin names the app. The record names who did it and keeps the old value, and an admin or another collaborator can change it later. It is also unlikely: a founder visits before inviting anyone, and that visit asks for the name. An admin's Save, on either page, moves a Resource that sits on another node to `about`, and the page asks an admin when it finds one there (DI7). | `onStart` creating an empty `_About`: server code would write what D8 gives to a person, and the entry would never read `null` (D15). A reader that ignores an `_About` outside `about`: a reader would then need the node's id (C8). The door accepting the create only at `about`: a new guard on one type, and a node id reserved after all (D4). |
| D21 | **A grant to `anyone` covers anyone at all, and the guidance says so from its first day** (Larry, 2026-12-05, on Stage 1's finding; reworded by D29). Item 24 then changes who can arrive, never what a grant says. | `anyone` as "every caller with a login and passage", with a grantee of its own for visitors in Item 24: a second grantee to teach, and nearly the same one in a Galaxy or a Universe, where a login costs an email address. Guidance that states today's audience and gains a sentence at Item 24: a grant read as "every member" would open to people with no login, with nobody touching it. |
| D23 | **A permission is worked out only where its tree lives, and a call to another mesh node is made and left to fail** (Larry, 2026-12-05, twice). On a Client the helper answers for the host's nodes and for no other, and a mesh node answers for its own orgTree. A call to another mesh node needs passage, which the page's host has upward by definition, and the mesh node refuses it when the caller lacks the permission. The shape is Claude's reading of that: `client.resources.permissionAt(nodeId)` takes the node id alone and reads the tree and the claims the Client already holds for its host, so no page can hand it another mesh node's tree. On a mesh node `resolvePermission` already reads only that node's tree. What follows for Studio is Claude's too: the account's name is text with a link on an app's page, since a token from an app's host holds no dominion over the account and a form there would fail for every admin. | Asking the other mesh node first: a call to confirm a permission and then a second for the operation, when the operation's own refusal says the same. A helper made right for another mesh node's tree: the page would hold a second tree to compute what the call answers. Keeping the tree as an argument and documenting which tree to pass: the wrong tree gives a confident wrong answer. Offering the form wherever passage holds: an app's admin would be offered an edit that always fails. |
| D24 | **An account's or app's picture is uploaded now, through the picture route as it stands** (Claude, 2026-12-05; kept on 2026-12-06, when Larry asked whether to wait for an assets service; his to reverse). The upload is built already: the route, `uploadProfilePicture` in `studio-client.ts`, and `downscaleImage` in `App.vue`. DI5 says how the form reuses them. | A text field for the URL of a logo hosted elsewhere, until an assets service exists: every viewer's browser would fetch from a host we do not run, the link can rot, and the field is an interim to remove later. Waiting for the assets service: nothing is left to build here, and a service that hands back a path fits the same `picture` field. A key prefix for this kind of picture: more code, for a cleanup by kind that nothing asks for yet. |
| D25 | **"Tier" on its own means `'universe'`, `'galaxy'` or `'star'`, and the permission sense always carries the word "permission"** (Larry, 2026-12-05 and 2026-12-06). `Tier` in `packages/mesh/src/auth/types.ts` and ADR-021 use the bare word for the three scopes. Resources used it bare for `read`, `write` and `admin` as well, so `tierAt` read as a question about which mesh node. The rename covers the bare uses a person or the model reads: `tierAt`, the `tier` field of an invite's grant, of a `permission-denied` fate and of `NodeGrant`, and the prose in the docs and the guidance. `PermissionTier` and `isPermissionTier` obey the rule already and stay. It is a sweep of its own, ahead of this file's build, and `tasks/backlog.md` § *Immediate work backlog* holds its row. This file is written as though it has landed. | Keeping the name and explaining it in the docs: it misled on first reading, and each later reader would pay the same. Renaming `tierAt` alone: the grant's `tier` field is in a shape apps call, and is cheap to change only while nobody builds on it. Renaming `PermissionTier` and every local too: about 450 lines, for names whose own words or type already say which sense. |
| D26 | **Each scope's own page asks for its name in a form with a Later button, and the avatar menu opens the same form afterwards** (Larry, 2026-12-06; replaces D22). DI7 has the form. Where the write is to the page's own mesh node, the page checks the viewer's permission before it opens the form. Where it is to another mesh node, the page makes the call, and a refusal shows briefly. Later lasts until the page's next load and nothing stores it, so the page asks on every load until a name exists (Larry: the name should be there, and annoying an admin until it is costs nothing). The menu entries' wording is Claude's. | Name fields always showing on the account's page, for the account and every app, with a Continue button: a standing field for every app, and a page working out who may write in another mesh node's tree. Asking for the account's name in Studio: Studio is the Galaxy's page. Later remembered in the browser: the name should be there, so the page keeps asking. |
| D27 | **After a claim the founder clicks through to their app, and no page moves them there** (Larry, 2026-12-06, on Stage 1's finding). The account's page behaves the same on a founder's first arrival as on any later visit. The click also shows a new founder where their apps live. | The page moving to the first app's Studio once its form is closed: it needs a marker that tells a fresh claim from a later visit, carried on the link's return, and a rule for which app is first once there are several. It saves one click. |
| D28 | **The form is the overlay `?about`, and the URL is its only opener** (Larry, 2026-12-06, on Stage 1's finding). ADR-017 is a universal rule: whoever is sent a URL sees what its sender saw, apart from differences in permission. The page opens the form by itself the way the create form opens for an account with no apps, by putting the flag in the URL in place. For a viewer who may not write, the flag opens nothing. | Component state, as a confirmation has: the form would differ from the overlays beside it in the same menu, and no link could open it. |
| D29 | **The grantee is spelled `anyone`, and this file, Item 24 and the grant's guidance say "anyone at all" where they said "public"** (Larry, 2026-12-06, on Stage 1's finding that a design item existed only to translate the one word into the other). With no second word there is nothing to translate. The guidance states the reach literally, a member or not and with a login or without, and then a consequence. | `public` as the spelling: ADR-012 already calls a profile's fields public when reading them needs a login, so the word would carry two reaches, as "tier" carried two senses. `everyone`: it reads as "every member", the misreading D21 blocks. Taking "public" out of the whole repo: ADR-012's use is its own defined term, and that is a rename of its own. |

## Phases

Numbered in build order. The rename of bare "tier" lands before Phase 1 (§ *Relationships*). Every phase runs `npm run type-check` and the suites of the workspaces it touched. A full `drive.ts all` runs where a phase says so, and `drive.ts all --rerun` after any failure there. A criterion's tier is `/live` unless it says otherwise.

### Phase 1: a Client may write `_About`

`_About` joins the platform types, and each entry of `PLATFORM_RESOURCE_TYPES` says whether a Client's `transaction` may name it (DI1's type, DI13, D19). The client door and the store factory ask that list. The Resource's id and the node's id are declared and exported (DI1). `PLATFORM_FIELDS` and the chat ontology's seed row are generated again in the same change (C6, C11). The guidance changes with it: `security.md`'s rule on the client door's `transaction`, and the sentences in `api-reference.md` that call a `_` type read-only.

- **A founder's `_About` create passes the client door, and a `put` naming an `_OrgNode` is still refused.** The create is at a node of the founder's own in a Galaxy, since `about` does not exist yet. Mutation: restore the refusal of every `_` type, and the founder's create is refused. Mutation: give `_OrgNode`'s entry `'allowed'`, and the `put` lands.
- **A `create` naming a `_` type the list does not hold is refused.** Mutation: refuse only the entries that say `'refused'`, and the create passes the door.
- **The store factory lets a component write `_About` and refuses a write to `_OrgNode`.** This one is a lane test, since the factory's check runs in the page with no call. Mutation: keep `platformTypeIsReadOnly` for every `_` type, and the `_About` write throws.

### Phase 2: a grant to `anyone`

`getEffectivePermission` counts a grant to `anyone` beside the caller's own `sub` (DI2, D5). `setPermission` and `ensureNode`'s starting grants share one check, which refuses `write` or `admin` for it (D7, C9). The guidance says what the grant covers (DI12), beside `setPermission` in `api-reference.md` and in `access-control.md`. `docs/vision/auth.md` § *Grants* and § *The data plane and fine-grained access control* gain the grantee.

- **A tenant's member with no grant of their own reads a Resource at a node that grants `anyone` `read`,** and is refused at a sibling node that does not. Mutation: drop `anyone` from `getEffectivePermission`, and the first read is refused.
- **A grant of `write` to `anyone` is refused**, matched by message, and a tenant's member then cannot write at that node. Mutation: drop the check on which permission is granted, and the grant lands and the write passes.
- **`ensureNode` refuses `admin` for `anyone` among its starting grants.** Mutation: check in `setPermission` alone, and the node is created with the grant.
- **`getEffectivePermission` answers `read` for a `sub` with no grant where an ancestor grants `anyone`, and the caller's own `write` still wins.** A unit test, since the function is pure. Mutation: return the `anyone` grant first, and the caller's `write` reads as `read`.

### Phase 3: every mesh node has an `about` node, and the Universe has a plane

The Universe composes `Resources` on the chat ontology's row and exposes the `resources` door and the `resourcesResults` gate (DI4, D18). Each mesh node's `onStart` creates `about` with `read` for `anyone`, as its system principal, and brings back one an admin deleted (DI1, D17). The Star's part starts by checking C12. The guidance tells the model about the Star's node (DI15), and `coding-your-ui.md` gains the `store.at` lesson (DI14). `docs/vision/auth.md` § *Why upward exists* gains that the Universe holds a plane.

- **A tree created before the `about` node existed gains it, and its grant, at its next start.** Mutation: create it only in a tree with no other node, and the read finds no node.
- **A start brings back an `about` node an admin deleted, with the grants it had.** Mutation: create it only where no node of that id ever existed, and the next read finds no node.
- **A Star whose tree already holds a root child slugged `about` starts, keeps the app's node and logs the collision at `warn`.** Mutation: let the rejection out of `onStart`, and the Star does not start.
- **An app whose hook asks for a root child slugged `about`, in a Star that holds ours, is refused with `SlugTakenError`, and the guidance names the slug as taken.** Mutation: skip the Star's own create, and the app's node lands.
- **`client.at('universe')` answers.** The account's admin creates the account's `_About`, and a one-time `read` of it from an app's page resolves with the name. Mutation: remove the Universe's `resources` door, and the read rejects.
- **The account's page sends the chat ontology's version to the Universe, and its `_About` calls run.** Mutation: give the Universe a row of its own, and it refuses the read as stale.
- **A collaborator reads the account's name, and a tenant's member reads the app's, with no grant of their own.** Mutation: create `about` with no starting grant, and both reads are refused.
- **A Galaxy admin cannot change the account's `_About`**, matched by message. Mutation: let the write pass on passage, and it lands.
- **A collaborator still reads the name after an admin renames the `about` node.** Mutation: find the Resource by its node's slug, and the read after the rename finds nothing.
- **`coding-your-ui.md` teaches `store.at` with `_About`, in a block the example checker runs.** Mutation: name `'star'` in the block, and the checker refuses it.

### Phase 4: Studio shows the names

Studio shows name, picture and description in its upper left, in the tab's title and on the account's page (DI10, D2). Each is read in the component that shows it (D12, D15), and a scope with no name shows its slug (DI6). The scenario writes each name through a Client, since no form exists yet.

- **A collaborator's Studio shows the app's name large with the account's beneath, and the tab's title is the app's name.** Each is read through the store, at the page's own mesh node and at `store.at('universe')`. Mutation: read the account's with a one-time `read`, and a rename made while the page is open does not show.
- **An app with no name shows its slug in all three places.** Mutation: render `about.value.value.name` unguarded, and the page throws before its entry arrives.
- **An app's admin on the app's page sees the account's name as text, with a link to the account's page.** Mutation: link to the app's own host, and the click stays in Studio.
- **The account's page shows each app's name to the account's admin, and each app's slug to an app's member.** The fixture has two apps. Mutation: subscribe for every viewer, and the member's page sends a subscribe that each Galaxy refuses.
- **A page open before the first name was written shows the name without a reload,** and a change reaches another open page the same way. Mutation: stop the Resource's fan-out, and the second page keeps what it had.

### Phase 5: each page asks for its name

The form is the overlay `?about` on the account's page and in Studio, with its entry in the avatar menu (DI7, D26, D28). Save is the one transaction DI7 describes, and the picture goes through the route as it stands (DI5, D24). The provisioning helper writes both names with the founder's own Client, and `signUpInBrowser` answers Studio's form (§ *Current state*). `docs/vision/auth.md` § *Routes outside both sequences* gains the account's and app's picture. This phase ends with a full `drive.ts all`, since it changes a helper most of the registry uses.

- **An admin who opens an account or app with no name is shown the form, and a plain member is not.** The member sees the slug. Mutation: open the form for every viewer, and the member's Save is refused.
- **A named account never opens the form while it loads.** Mutation: open the form whenever the entry holds no name, and a named account's page opens it before its name arrives.
- **Save records the name, picture and description under the admin, and Studio shows them without a reload.** The picture is a real upload. Mutation: write the picked file's name in place of the route's path, and the image does not load.
- **Later closes the form and writes nothing, and the next load asks again.** Each of Save and Later takes `?about` out of the URL. Mutation: write an empty name on Later, and the next load no longer asks.
- **The avatar menu's entry opens the same form at `?about`, filled with what the Resource holds.** A link with `?about` opens it for an admin and opens nothing for a plain member, and `npm run audit:urls` passes. Mutation: open the form from component state, and the admin's pasted link shows no form.
- **An admin's Save recovers an `_About` that someone created on another node.** The fixture is a collaborator's create at the fixed id on `messages`. The admin's page opens the form by itself. After the Save the Resource sits at `about`, and a tenant's member reads the name. Mutation: save with no move, and the member still sees the slug.
- **An app's admin is never asked for the account's name in Studio.** Mutation: open Studio's form on the account's entry, and its Save rejects with the account's refusal.
- **The registry passes with the form in place.** Mutation: leave the provisioning helper writing no names, and a scenario that opens Studio as an admin stops at the form.

### Phase 6: a founder lands on the account's page, and the forms that take addresses

A claim returns its founder to the account's page, whether it was accepted from the emailed link or as a ticket on Home (D9, C10). The founder clicks through to their app (D27). Universe Signup labels its fields as addresses, and Galaxy create asks for a name, derives the address and writes the name at the new Galaxy (DI11, D1). `signUpInBrowser`, `signup-to-first-app` and `signup-one-email` follow (§ *Current state*). This phase ends with a full `drive.ts all`.

- **A founder who accepts a real claim lands on the account's page, whose form asks for the account's name, and after clicking their app is in Studio, whose form asks for the app's.** Both names are recorded under the founder, and Studio shows both. Mutation: return the link to Studio, and no page asks the founder for the account's name.
- **A ticket claim accepted on Home lands on the account's page too.** Mutation: change the emailed link's return alone, and the ticket's founder arrives in Studio.
- **Galaxy create derives `inventory-counts` from "Inventory Counts", writes the name at the new Galaxy, and the new app's Studio does not ask for it.** Mutation: drop the write, and the new app's Studio opens its form.
- **Signup shows each address with the host it spells.** Mutation: keep the label *Account name*, and the assertion on the label fails.
- **The registry passes with a claim landing on the account's page.** Mutation: leave the signup helper waiting for the app's host, and every scenario that signs up in a browser times out.

### Phase 7: the config pairs leave

The three config pairs are deleted, and every test and scenario that probed through one reads or writes `_About` instead (DI9, C3). `security.md`, `galaxy.ts`'s header comment and the `/live` skill lose their mentions. This phase ends the build, so it also carries the checks on the whole.

- **No limb lost its control when the config pairs went.** A full `drive.ts all` passes, and each re-pointed limb still reds under its own mutation, which the phase records beside the limb.
- **The Universe exposes one door.** Its mesh entries, derived with `meshEntries(Universe)` (`apps/nebula/test/test-apps/mesh-surface.ts`), are exactly the `resources` getter. `resourcesResults` has no `@mesh()`, read off the property's descriptor, since reading the getter itself throws. Mutation: decorate `resourcesResults`, and the descriptor check fails.
- **C3's grep finds no config pair outside `tasks/archive`.** Mutation: leave one scenario calling `getGalaxyConfig`, and the grep lists it and the scenario fails to type-check.
- **`docs/vision/auth.md` is true after the build.** Its sentences on what a grant names, on what the Universe holds and on `/pictures` each match the code, read against it by hand.
- **A deployed pass of this build's scenarios passes,** after `deploy-test.sh` prints that the test worker matches `HEAD`. A founder's landing and the wait for an app's certificate show only there, since every local probe answers at once. The pass ends by reading the target's Workers Issues since it began.

## Non-goals

- **The rename of bare "tier"** is its own sweep, ahead of this build (D25).
- **The URL-synced store** is [nebula-pre-alpha-fast-follow.md](nebula-pre-alpha-fast-follow.md) § *Item 32*. `?about` is a flag in Studio's existing module.
- **A page that asks for a Star's name.** The node exists (D17), and § *Beyond this task* has the rest.
- **Editing another scope's name from a page,** apart from the name Galaxy create's form takes (DI10).
