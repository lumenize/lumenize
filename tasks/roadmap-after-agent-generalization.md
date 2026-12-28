# Nebula: After the Agent Work

**What this file is.** The items that wait until Studio's agent and an app's agent share one core ([roadmap-agent-generalization.md](roadmap-agent-generalization.md)). It was split out of [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md) on 2026-12-05 (Larry). An item gets a task file of its own, drafted with `/write-task`, when it goes active.

**Where it sits.** It has a branch and a pull request of its own, after the agent work's. [roadmap-mesh-1-alpha.md](roadmap-mesh-1-alpha.md) comes after this file.

**`RM` numbers are handles other files cite.** One series runs through every `roadmap-*.md`. A number is assigned once and never reused, so it says nothing about order, a gap is an item that left, and an item keeps its number when it moves between these files. `node scripts/next-roadmap-id.mjs` prints the next free number. Fast-follow's § *Items in other files* says where each item split from it went.

**Why each item waits:**

- **RM27, retiring an old platform shape.** It waits for the first platform type that must drop, rename or retype a field.
- **RM10, Studio drives the preview.** The agent loop's tools change under RM29 and RM30.
- **RM14 and RM28.** Nothing forces them earlier. Each keeps the trigger it had.
- **RM322, the wallet.** The cost it exists to cover is a model call an app's own agent makes. RM29 added that agent before the first invite, when nobody pays and Larry chooses the users. So an app that charges, or a bill we no longer want to carry, moves it earlier.
- **RM424, an icon on a phone.** It waits for the first user-developer who wants one. A phone's browser opens every app until then.

## RM27: Retiring the code that writes an old platform shape

**Goal:** the plane stops writing a platform type's old shape once no Star runs a version that declares it, and knows that no Star does.

**Trigger:** the first change after pre-alpha's wipe that removes, renames or retypes a field of a platform type, `_OrgNode` or `_InviteStatus`, which a version some Star runs declares. A field added as optional needs none of this, and until the wipe a wipe resets every Star instead.

**Why there is code to retire.** The platform's types are part of each app's ontology version, so an app keeps the shapes it was built against until its next build ([ADR-024](../docs/adr/024-two-versions-keep-an-app-in-step.md) § *The ontology version decides whether a data-op runs*). The plane's code that writes them is ours and changes at each deploy, so it writes into each Star the shape that Star's version declares. A platform type changes by expand and contract, and nothing migrates (Larry, 2026-12-05). To rename `_OrgNode.label` to `title`, `title` is added as optional, and the plane writes both into every Star whose version declares `label`. Our own code gives each stored `_OrgNode` a `title`. The branch that writes `label` can go only once no Star anywhere runs a version that declares it, and that is the contract step this item times. Larry, 2026-11-28: past four or five such changes, the branching gets messy.

**What must be true before a branch is deleted:**

- **Someone knows which versions the Stars run, across every Galaxy.** A Star knows its own, and nothing knows them all. A sweep that asks every Star wakes each one, including Stars nobody has opened in months. A Star could instead tell its Galaxy each time it installs a version, so each Galaxy holds a count per version and the sweep asks only Galaxies. Either is an occasional sweep, never a path a request takes ([ADR-018](../docs/adr/018-singleton-is-the-scarce-resource.md)).
- **No Star runs a version that declares the old shape.** A Star moves only when its app publishes, so an app nobody rebuilds holds the branch open for as long as it lives.
- **Every current resource of the type carries the new shape,** written there by our own backfill. Older snapshots keep the shape they were written in.

**Open:**

- **What happens to an app that never rebuilds.** The branch can stay; the platform could rebuild and publish the app, acting on it without its user-developer's testing; or its owner could be told it must move by a date.
- **Fewer breaking changes.** Several breaking changes batched into one deploy ride one backfill and one branch, and a platform type designed so that it grows by optional fields rarely needs this item at all.
- **Where a branch lives.** One place per platform type, choosing the shape from the field the Star's installed row declares, rather than a check at each site that writes.

## RM10: Studio drives the preview — the model exercises the app it just wrote

**Goal:** the model runs the app it just wrote, clicking and reading it, to check its own work. Larry, 2026-09-09: *"The LLM is eventually going to need to drive actual `.dev` Star usage at some point to check its own work."* Today its whole self-check is one `build`, whose steps are the ontology, an advisory type check, the container and the preview. It has never run the app, so it cannot see whether a button works, data loads or a denial renders.

**Trigger: not until both cheaper answers have shipped and a gap remains.** Most of the motive is answered more cheaply:

- **Does the permission model behave?** Personas answer it through the data plane, with no work on the page.
- **Why is the screen blank?** The preview's error channel answers it ([roadmap-pre-alpha.md](roadmap-pre-alpha.md) § *Shipped*, the RM23 line): code the model runs in a tab reads the page's recent log, which probably answers "blank" better than a click driver.

If the model still cannot close a loop it should, real turns will by then say what it needs to address on the page.

**The topology has to be re-derived first.** The research below assumed a preview on Studio's own origin, where Studio's page reaches the frame's document through `iframe.contentDocument` and nothing is injected into the app. Since 2026-10-04 the preview runs on the dev Star's own host ([nebula-scope-moves-to-subdomain.md](archive/nebula-scope-moves-to-subdomain.md)), so Studio cannot reach it. The engine would have to run inside the preview page, shipped with the scaffold, with the mesh carrying commands where Chrome's DevTools protocol would. The model wrote the app it would be driving, so that is a trust surface, not merely a capability.

**Buy the engine, don't build it.** Playwright's selector engine addresses an element as `role=button, name="Add todo"`, the notation the model knows from training.

- **`@vitest/browser`'s `./locators` packages it for use in a page**, MIT, and is already a transitive devDependency. Its `getBy*` queries and `filter` and `nth` run synchronously in the page; its actions, such as `click` and `fill`, hand off to Playwright, which a page does not have. It also exports `convertElementToCssSelector`, which turns an element into a stable selector.
- **Take the engine, not `@vitest/browser`.** That module imports the vitest runner's browser context and pins vitest exactly, which would make a vitest bump a product change. `ivya` is the same engine published on its own, and the likely buy; its license, size and pins need a spike.

**What is not free:**

- **Actions.** Hand-rolled dispatch, or `@testing-library/user-event` (MIT), since a naive `.click()` misses focus and pointer events and ignores `disabled`.
- **Knowing the app has settled.** `@testing-library/dom`'s `waitFor`, which polls with a MutationObserver.
- **Screenshots.** Page script cannot rasterize a document, so this needs `snapdom`, `modern-screenshot` or `html2canvas` (all MIT), which approximate. Decide first whether "blank screen" can be answered from structure alone.
- **The glue:** the mesh continuation, the loop tool and its guard, and the policy on what the model may address.
- **Not axe-core**, whose MPL-2.0 license is not on `workflow.md`'s permissive list.

Every dependency here needs Larry's approval. Selector generation in the style of `@medv/finder` is well under 1,000 lines, so it is copied with attribution rather than installed. All of it would ship in the preview's bundle rather than the Worker's, and whether it ships only on `.dev` is part of the re-derivation.

## RM14: A change travels as a merge patch, not a full value

**Goal:** a resource's reads send a patch from the version the client holds, where today they send the whole value. The org tree's push is a live query's patch since [archive/nebula-org-tree-keeps-its-history.md](archive/nebula-org-tree-keeps-its-history.md) (its D2), so this item no longer patches the tree. The stored format it needs was built on 2026-10-14 ([archive/structured-clone-patches-small-and-exact.md](archive/structured-clone-patches-small-and-exact.md)): Larry made the format a pre-alpha must-have and sending patches fast-follow. The plan, the version chain it keys on and its open questions are in [on-hold/wire-merge-patch-sync.md](on-hold/wire-merge-patch-sync.md), which becomes this item's task file when it goes active.

**Trigger:** a full resend that costs something a user notices, such as a resource read that usually comes back unchanged. A third consumer is the MCP Events prototype on [roadmap-backlog.md](roadmap-backlog.md)'s MCP Events row, which would deliver a resource change as one patch.

**The protocol carries `diff`'s answers** ([archive/structured-clone-patches-small-and-exact.md](archive/structured-clone-patches-small-and-exact.md) § *Design intent*, rule 8): nothing changed, a list of patches applied in order, or the full value, which goes out as the existing full-snapshot message. A patch does not keep a plain object's key order, so a patched copy and a fresh read can order its keys differently.

**A stored value can travel without being decoded and re-encoded (Larry, 2026-10-14).** Today a read decodes `Snapshots.value`, wraps it with the snapshot's `meta`, and Mesh re-encodes the whole message, once per subscriber on a broadcast. Measured in Node on a 41 KB value: 0.12 ms to decode and 0.18 ms to re-encode per message, against about 0.001 ms to splice the stored text in. The direction is a structured-clone tag marking a nested encoding whose `$ref` pointers are rooted at itself, which the format task made true of every stored value. The server then passes the stored text through, and only the client decodes it. `JSON.rawJSON` cannot do the splice, since it accepts only primitive JSON text. The same stored text is what an MCP Events payload would carry as an opaque value.

**A broadcast is encoded once, and every subscriber gets the same frame (Larry, 2026-10-14).** Resources already sends every reader of a resource one continuation (`#broadcast` in `packages/resources/src/resources.ts`). Mesh's `broadcastShared` then makes one `lmz.call` per target, and each call runs `preprocess` on its own chain, so the same snapshot is encoded once per subscriber. Encoding the chain once and handing every target the result is a Mesh change. A subscription assumes its client is current: a client whose version does not match the base of what arrives sends a read with its last version, and gets back a patch bridging the versions it missed. Every write is a snapshot, so the base a lagging client names is stored while it is in hot storage.

**Retired: an order column, so the org tree rebuilds in creation order** (2026-11-27). It weighed keeping a whole-tree `diff` small, and the tree now reaches a tab as a live query, keyed by node id, with no whole-tree `diff` ([archive/nebula-org-tree-keeps-its-history.md](archive/nebula-org-tree-keeps-its-history.md)'s D2).

**Consider: a page opens the tree query when it first reads the tree** (Larry, 2026-11-20, deferred until the tree's size gets noticed; recast 2026-11-27). Every page `createNebulaClient` builds opens the tree's live query of `_OrgNode` on connect, and one node per list per person makes the tree grow with an app's users. Most pages never read it: a page that queries a node its source names and shows a refusal needs none of it. Opening the query on the first read of `store.resources._OrgNode`, as a read of `store.resources` subscribes a resource, spares those pages and changes nothing a generated app writes. `experiments/org-tree-server-view/RESULTS.md` § *Serving the tree to a tab* has what a first read costs. It waited on a denied subscription learning of a new grant from the tree, and since 2026-12-02 nothing asks again ([nebula-client-resolves-its-outcome-or-rejects.md](archive/nebula-client-resolves-its-outcome-or-rejects.md) § *Decisions*, D35). The Client still reads the tree to end a query the tree shuts out, which the host also tells it ([nebula-query-upgrade.md](archive/nebula-query-upgrade.md)), and that check does nothing while no tree is held.

**Answered: SQLite's `json_patch` against our `applyMergePatch`** where the server applies a patch it receives (asked by Larry 2026-10-14, measured deployed 2026-11-15). `json_patch` applies a narrow patch about twice as cheaply, but the lead is gone once the write needs the merged value back in JavaScript to validate or broadcast it, and a wide patch is far slower in SQLite. `diff` stays in JavaScript. [on-hold/wire-merge-patch-sync.md](on-hold/wire-merge-patch-sync.md) § *Applying and building a patch* has the conclusions, and `experiments/merge-patch-sql/RESULTS.md` the tables.

## RM28: Charts of how things changed over time

**Goal.** A page asks for a chart by naming what to count or measure, a node of the orgTree, and the moments it wants. It gets one aggregate per moment over every resource under that node in today's tree, so a unit that moved between divisions brings its history with it. This is the old Lumenize's `TimeSeriesCalculator` on Nebula's snapshots.

**Where it stands.** Larry placed it here on 2026-11-29, the day its design intent was written and went through `/review-task` Stage 1. [rm28-time-series-cube.md](rm28-time-series-cube.md) is the task file. Its phases wait on the build then running in another session.

**What comes first.** The toolchain bump that makes Temporal available, which Larry will do right before the wipe. Then a port of [tzTime's `Timeline`](https://github.com/lmaccherone/tzTime) to Temporal, which turns a granularity, a timezone, work days and holidays into the moments a chart asks for. The port has no task file yet and gets one when it starts. Then the cube.

## RM322: One wallet pays for what a person uses in any app

**Goal:** an end user tops up one dollar wallet with Lumenize and spends it in any app on the platform. Each billable action debits the wallet of the person who did it. It credits the user-developer whose app ran it. Lumenize keeps its cut and pays the rest out. [strategy.md](../docs/vision/strategy.md) § *How the money moves* proposes the model and holds its open questions, which this item does not copy. Building it starts once that section is decided.

**Trigger:** the first app that charges anyone, or a bill for the agents in people's apps that we no longer want to carry, whichever comes first. It was RM29's agent in every app until that moved ahead of the first invite (2026-12-22). Under a flat subscription one heavy user of an AI feature can cost an app more than they pay, and the wallet charges for each model call as it happens. Strategy also makes the wallet the only way to pay, so no paid app can ship before it.

**What every call already carries.** A billable action names two parties, and a call holds both (Larry, 2026-12-09). The token's `sub` names the person whose wallet pays. The Star the call ran on names the app, and so the user-developer Lumenize pays. An anonymous visitor's read through a grant to `anyone` is paid by whoever wrote the grant, so RM24 keeps each such grant's author.

**What does not exist yet:**

- **A record of what each action cost.** The Galaxy logs each model call's token counts in its `reply` line and stores nothing. AI Gateway reports a call's cost only as an estimate, so the record of what a call cost has to be our own.
- **Prices an app declares.** Nothing in an app's source says `$0.40 per report` or `$20 a month`, and nothing reads such a declaration.
- **A home for the balance.** Any Star a person uses can debit their wallet, so the balance cannot sit in one Star. A singleton cannot hold it either ([ADR-018](../docs/adr/018-singleton-is-the-scarce-resource.md)). One Durable Object per person puts a hop on every billable action. Debits a Star batches and settles later avoid the hop, at the price of a small overdraft.

**The payment processor needs a fresh analysis.** Stripe was the plan. It was chosen for an app charging its own customers, before the wallet existed, and strategy.md cites it only for suspending a breached merchant. The wallet asks a processor for more:

- **Lumenize sells the usage packs.** As merchant of record it owes sales tax or VAT on each pack, and handles refunds and chargebacks.
- **Lumenize pays many user-developers.** Each one is paid for what was spent in their app. That is a marketplace payout, with an identity check and tax forms for each payee.
- **Lumenize holds a balance it later pays to others.** That may fall under stored-value and money-transmission law. A processor that holds the funds and makes the payouts under its own licenses may carry that for us.
- **Metering and prepaid credit** come from the processor or from a billing layer above it.

The analysis compares Stripe with the processors that act as merchant of record, such as Paddle. It also compares the billing layers built for prepaid credit and metering, such as Orb, Metronome and Lago, on top of whichever processor they need. For each, it says how each need above is met, and what a pack, a debit and a payout cost.

## RM424: A person puts an app's icon on their phone

**Goal:** a person who uses an app puts its icon on their iPhone or Android phone. The icon opens the app full screen, with no address bar, and they stay signed in as they do in a browser. The layout at phone width is the app's own CSS, which RM365 lets a user-developer preview.

**Trigger:** the first user-developer who wants their app on people's phones. Gigi Kaizen is the likely one.

**The first step is a test on a real iPhone, because its answers decide how sign-in is built.** An iPhone keeps an installed web app's cookies apart from Safari's ([WebKit](https://webkit.org/tracking-prevention/)). Our emailed link opens in the browser, so it signs in the browser and not the installed app. The test runs against the deployed test target and answers these:

- **Does the app start signed in?** iOS is reported to copy Safari's cookies into the app when it is installed ([firt.dev](https://firt.dev/notes/pwa-ios/)). Our refresh cookies belong to `platform.lumenize.dev` and not to the app's host, such as `tenant1.crm.acme.lumenize.dev`. So the copy may leave them out.
- **Does a sign-in on our login page reach the app?** That page is on another host, so iOS opens it in a sheet over the app. Nobody has checked whether the sheet shares the app's cookies.

**What it needs:**

- **A sign-in that finishes inside the installed app.** A session lasts 30 days, so even an app that starts signed in needs this a month later. The likely shape is a short code in the login email, typed where the person asked for it. If the sheet shares the app's cookies, our login page can take the code. If it does not, a page on the app's own host has to, which is RM347 of [roadmap-backlog.md](roadmap-backlog.md).
- **A manifest and an icon for each app.** The manifest gives the icon its name and picture. The Worker could write one for each Star's host. The scaffold has neither today, and its page title is "Nebula preview". `serveApp` answers a missing file with `index.html`, so a request for a manifest gets a page.
- **An "Install this app" component.** On Android, Chrome lets a page offer a real button once the manifest is there, and may also ask for a small service worker. No page can offer one on an iPhone, so there the component shows the steps: Share, then Add to Home Screen. Since iOS 26 any site added that way opens as a web app ([WebKit](https://webkit.org/blog/17333/)).
- **Guidance for Studio's agent** on when to add the component, and on asking the user-developer for an icon.

**Not this item:**

- **An app of its own in a store for each user-developer.** Rule 4.2 of [Apple's guidelines](https://developer.apple.com/app-store/review/guidelines/) refuses a repackaged website. Rule 4.2.6 has the user-developer submit the app, not us.
- **One Lumenize app in the stores that opens everyone's apps.** Rule 4.2.6 allows that shape. It would mean one review and one sign-in, and we would answer for what every app inside it shows. It is the next step if people ask to find us in a store.
- **Notifications.** An installed web app can receive them on an iPhone since iOS 16.4. No item sends one yet. RM396 of [roadmap-agent-generalization.md](roadmap-agent-generalization.md), an agent that speaks at a time it chose, is the likely first use.
