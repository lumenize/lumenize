# Anonymous visitors read what anyone may

**Status:** Pass 1, design intent only, waiting for Larry's read. It is [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md), row RM24, after RM5. Larry moved it to pre-alpha on 2026-12-19 and back the same day, since Jennifer builds Gigi Kaizen first and a link to share needs a tenant Star. It builds after RM54, Vapor. Larry decided on 2026-12-09 that an anonymous visitor's read is paid for by whoever wrote the grant it read through. Before its Pass 2, C3, DI4 and DI5 are checked again against [a-tab-subscribes-in-batches.md](archive/a-tab-subscribes-in-batches.md), which rewrote the subscription code they rest on.

## Conventions

Each list item carries an ID: `B` for a blocker in today's code, `DI` for an item of design intent, `C` for a checkable claim, `Q` for an open question and `D` for a decision. Each series is numbered in the order its items were raised, and a number is never reused. So D2 is the second decision made, wherever its row sits, and a gap is an item removed or answered. An answered `Q` becomes a `D` whose row says which `Q` it was.

## Objective

**Someone who never logs in opens a link to a Star's host and reads what that Star's app grants to `anyone`.**

Dana keeps her spring plan in Gigi Kaizen, in her own Star. Her app grants `read` to `anyone` on the plan's node, and she texts a friend `https://dana.kaizen.gigi.lumenize.dev/plans/spring`. The host spells the scope `gigi.kaizen.dana`, listing the same slugs in the opposite order. The friend's page opens with no email and no login. It shows the plan. It writes nothing, and it sees nothing else in Dana's Star that her app did not grant to `anyone`.

## Context

These needs ask for this:

- **Jennifer wants people to see her app's calendar from a link** (raised 2026-10-02).
- **An app's own login page shows the app's name and picture** before anyone signs in.
- **Sharing between Stars starts here** (Larry, 2026-12-09). Gigi Kaizen gives each person a Star of their own, and a person shares a plan by making its node readable by `anyone` and sending the link. Inviting someone and granting them a node stays the way to collaborate. Billing per person rather than per Star is what makes a Star per person cheap to carry ([strategy.md](../docs/vision/strategy.md) § *How the money moves*).

[nebula-accounts-and-apps-have-names.md](archive/nebula-accounts-and-apps-have-names.md), built 2026-12-07, already made `anyone` a grantee. A grant to `anyone` gives `read` to every caller with passage into the host, and `setPermission` refuses to give it `write` or `admin`. So the grant exists and is counted. What is missing is a caller with passage who logged in nowhere.

These things in today's code stand in the way:

- **B1. No page gets a token without a login.** The refresh, `handleRefreshToken`, answers `401 invalid_token` when no cookie covers the page's host. The page's `MeshClient` then calls `onLoginRequired`, and a generated app sends the person to log in.
- **B2. One site treats the token's host as a membership.** `AuthFacade.invite` sets `memberHere` to `claims.aud === targetScope`, so any caller whose `aud` is a Star may invite plain members into it. An anonymous visitor's token for `gigi.kaizen.dana` would let the friend invite people into Dana's Star.
- **B3. The tree is read on passage alone.** A read of `_OrgNode` answers every node, every grant and every grantee's `sub` to any caller the host admits (`security.md`, the `_OrgNode` bullet). An anonymous visitor has passage, so the friend would read the shape of Dana's Star and who holds what in it. Passage also runs upward, so a member of a tenant Star already reads its Galaxy's tree today, with Studio's chat nodes and who is granted on them.
- **B4. A roster names whoever reads a query, and anyone with passage may watch it.** `#rosterFor` lists each subscriber's `sub` and `profileId`, and `#watcherTargets` applies no permission filter.
- **B5. Every token names a Profile.** `AuthClaims.profileId` is required. The Profile's owner check is `claims.profileId === profileId`, so an anonymous visitor given a random `profileId` could write a Profile of its own, one per anonymous visitor. And ADR-012's first reason the open Profile read is safe is that the mesh admits no anonymous caller.
- **B6. Nothing limits a mesh call's rate**, on the premise that every caller holds a token naming a person. The refresh is limited per IP, at 1000 a minute, by `connectionRateLimitGuard`.
- **B7. The guidance tells the model a reader still needs a login.** The names task's guidance, in `access-control.md` and `api-reference.md`, says a grant to `anyone` covers anyone at all, and adds that until this item a reader logs in.

The sections that follow say what an anonymous visitor is, what it may read, and what it sees when refused.

## Goals

- **A link opens for anyone, with nothing to fill in.** Security without friction is the wedge (`docs/vision/_review-lens.md`). Today the friend meets a login page (B1).
- **An anonymous visitor writes nothing, and the code shows why without a list of exceptions.** Today one site would admit an anonymous visitor's write (B2), and finding it took reading every entry.
- **An anonymous visitor reads only what `anyone` may.** ADR-008 opens the tree to members, and an anonymous visitor is none. Today the tree and the rosters would open to the friend (B3, B4).
- **A generated app needs no anonymous visitor branch.** A page refused a read already shows the denial. An anonymous visitor's refusal says to sign in, and the app's code does not change.
- **What an anonymous visitor costs lands on someone, and the load has a bound.** The grant's author pays (D1). This task bills nothing, but it keeps that author findable. Today nothing bounds a mesh caller's rate (B6).

## Relationships

- **After [rm54-generated-apps-are-pure-vapor.md](archive/rm54-generated-apps-are-pure-vapor.md)**, row RM54, built 2026-12-20. Neither needs the other's code. Both edit `api-reference.md`, `coding-your-ui.md` and the refusal a generated app shows, so DI7's sign-in is written there once, as Vapor, and this task's scenario drives a Vapor app.
- **Gates:** Jennifer's calendar link, and Gigi Kaizen's plan sharing. [roadmap-after-agent-generalization.md](roadmap-after-agent-generalization.md), row RM322, the wallet, charges an anonymous visitor's read to the grant's author that this task keeps findable.
- **Meets:** [roadmap-pre-alpha.md](roadmap-pre-alpha.md), row RM52, denied access in generated apps. Its denial names who can grant by reading the tree, which an anonymous visitor may not read (DI7).

## Current state

**Built already, and what becomes of each part:**

- **`ANYONE` and its counting.** `getEffectivePermission` counts a grant to `anyone` beside the caller's own, and `#requireMayGrant` refuses `write` and `admin` for it. Carried over unchanged.
- **The `about` node.** Every tree holds one readable by `anyone`, with an empty `_About` on it. Carried over: an anonymous visitor reads it, which is how a login page will show the app's name.
- **`hasPassageInto`.** It reads `aud` and requires `access.authScope`. Adapted to the anonymous visitor's token (DI1, Q1), with passage running upward from the host as for a plain member.
- **The refresh.** Adapted: a page with no covering cookie on a Star's host is answered with an anonymous visitor's token (DI1).
- **`hostedUpgrade`.** It requires the client id to begin with the token's `sub`. Carried over: an anonymous visitor's `sub` has no `.`.
- **The write checks.** A transaction asks the tree's permission at each op's node. A tree method asks `admin` through `#requireMayGrant`. The plane's `invite` asks `admin` at every node it names. `createGalaxy` and both deletion entries ask dominion. Carried over unchanged: none of them admits a caller with no grant of its own and no dominion.
- **`AuthFacade.invite`'s `memberHere`.** Adapted (DI2).
- **`AuthFacade.expandScope` and `AuthFacade.impersonate`.** The first asks the Registry for the caller's accepted memberships. The second reads the subject from the Registry before it asks dominion. Adapted: each refuses an anonymous visitor before the Registry hop (DI2).
- **The `_OrgNode` read rule and the roster.** Adapted (DI4, DI5).
- **The Profile's owner check.** Adapted (DI6, Q2).
- **`MeshClient`'s `onLoginRequired`.** Carried over for every host but a Star's, where the refresh no longer refuses a page with no session.
- **Each `_OrgNode` snapshot's `recordedClaims`.** It names who wrote that version of the node. Carried over: it is how a grant's author is found (C5).

## Design intent

**DI1. An anonymous visitor is a caller with passage into one Star and no membership anywhere.** The refresh mints its token when no cookie covers a Star's host. It reads nothing from the Registry and writes nothing. The token's `sub` is `anonymous:` followed by a random id, as the agent's is `agent:lumenize`. Its `aud` is the host's scope. It carries no `scopeAdmin`, so it holds no dominion. Its passage runs upward from the host, so the friend's page also reads what `anyone` may in the Galaxy and the Universe above, such as their `about` nodes. A person logged in elsewhere opens Dana's link as an anonymous visitor too, because none of their cookies covers her host. A Galaxy's or Universe's host mints no anonymous visitor's token, so Studio and the account pages still send a person with no session to log in.

- **C1.** The anonymous visitor's mint path makes no Registry call and no Workers KV write.
- **C2.** An anonymous visitor's socket opens on the Star's host with the upgrade unchanged.
- **C7.** A built app's page mounts for an anonymous visitor. Since 2026-12-17 the scaffold's `nebula.ts` mounts an app only once `ready` resolves, so every component may read `client.claims` at setup. An anonymous visitor's `ready` resolves, and its `client.claims` carries the `anonymous:` `sub` and, under Q1's recommendation, no `profileId`. The docs say so where they promise claims at setup.

**DI2. Code learns a caller is a member from a fact an anonymous visitor's token cannot carry, never from `aud`.** Q1 says how the token carries the difference. Once it does, `AuthFacade.invite` refuses an anonymous visitor as a member of no scope. Every AuthFacade entry refuses an anonymous visitor before it reaches the Registry, so anonymous visitors put no load on the singleton (ADR-018).

- **C3.** Every `@mesh()`-decorated entry, and every member behind a host's `resources` door, either refuses an anonymous visitor or only reads. An anonymous visitor's subscription row is the plane's bookkeeping and the one row an anonymous visitor causes, and the reaper removes it with the socket.

**DI3. Read-only holds because every write needs something an anonymous visitor lacks.** That is a grant of the caller's own, dominion, a membership, or the installer's `sub`. A grant to `anyone` is `read` alone, so no grant an anonymous visitor counts reaches `write`. No door carries an anonymous visitor check of its own.

**DI4. The tree is a member's to read.** A read of `_OrgNode` by any path answers a caller whose `aud` is the host's scope and who is a member, or a caller with dominion over the host. Anyone else is answered the root in `deniedNodes`, as a refused query is. The friend's page then holds an empty tree. The same rule refuses a tenant Star's member the Galaxy's tree. A tree method then checks permission before its idempotent no-op, since that no-op discloses nothing only to a caller who sees the tree (Larry, 2026-11-20).

- **C4.** No reader of a Galaxy's tree is a member of a tenant Star alone. Studio's collaborators are the Galaxy's members, and a Star's ontology pull reads `getCurrentOntology`, not the tree.

**DI5. A roster is a member's to watch and lists only members.** A roster shows who is reading, the presence ADR-008 opens to members. An anonymous visitor watching one is refused as for the tree, and an anonymous visitor's subscription does not appear in one.

**DI6. An anonymous visitor owns no Profile and writes none.** The Profile's owner check cannot match an anonymous visitor's token. Whether an anonymous visitor reads a Profile's public fields is Q2.

**DI7. A refused anonymous visitor is asked to sign in.** RM52's denial names who can grant by reading the tree, which an anonymous visitor may not read. For an anonymous visitor the same denial says "Sign in to ask for access". The login returns to the same URL (ADR-017), so a person who turns out to be a member lands back on what they opened.

**DI8. The grant's author stays findable, and this task bills nothing.** Each grant to `anyone` was added by one write of its node, and that snapshot's `recordedClaims` names who wrote it.

- **C5.** The `_OrgNode` history of a node names, for each grant to `anyone` on it, the claims of the write that added it, even after later writes to the node by others.

**DI9. Every place that names this caller says *anonymous visitor*, and nothing says a reader on a Star's host must log in.** A sweep on 2026-12-09 found these:

- **The guidance sentence of B7.** `website/docs/nebula/access-control.md` and `api-reference.md` each say, beside the `anyone` grant, that a reader logs in first until this item lands. It goes from both.
- **`ANYONE`'s JSDoc** in `packages/resources/src/org-ops.ts`. It uses *visitor* for any caller with passage, with a login or without one, which is the old sense.
- **Comments and docs that say a logged-out person is sent to log in.** They are `MeshClient`'s comment on a refused refresh, `createNebulaClient`'s comment on a terminal auth failure, and the state example in `website/docs/nebula/coding-your-ui.md`. Under Q3's recommendation that holds only off a Star's host.
- **Kept:** *visitor* in its plain sense, the person on a page whoever they are. ADR-017, ADR-022, `calibration.md` § 14 and the apex comment in `apps/nebula/src/entrypoint.ts` use it that way.
- **C6.** After the build, a case-insensitive whole-word grep for *visitor* and *visitors* over `packages/*/src`, `apps/nebula/src`, `apps/nebula/platform`, `website/docs/nebula`, `docs/adr`, `docs/vision` and `.claude/rules` finds no use meaning a caller with no login that lacks *anonymous*. It also finds no sentence saying a logged-out page on a Star's host is sent to log in.

## Constraints

- **ADR-008** opens the tree to every member, and DI4 and DI5 hold it to members. **ADR-012** rests the open Profile read on there being no anonymous caller, and Q2 rewrites it either way.
- **ADR-015** gives the anonymous visitor passage upward from its host and no dominion. **ADR-018** keeps the mint and every refusal off the Registry. **ADR-022** puts the mint in the refresh on the platform host, with `aud` from `Origin`.
- **ADR-025** makes the orgTree the one fine-grained control, so an anonymous visitor is let in by a grant to `anyone` and by no second check. **ADR-017** returns a login to the same URL.
- **ADR-016** records the claims of each change of authority. An anonymous visitor changes none.
- `security.md` states the `_OrgNode` read rule DI4 changes, and the AuthFacade and refresh rules DI1 and DI2 touch. `live.md` makes a `/live` scenario the first test: a fresh browser with no cookie opens a link and reads, writes nothing and is asked to sign in.
- Pre-alpha has no paying user, so a change to the token's shape needs no migration.

## Beyond this task

- **Charging the grant's author.** RM322 needs a read to say which grant let it in, to charge that grant's author. ⚠️ Design consideration: the permission check returns only a tier today, so the grant it found has to come back with it.
- **A cap on anonymous visitors per Star.** ⚠️ Design consideration: the refresh's per-IP limit bounds minting, and nothing yet bounds what one anonymous visitor's socket asks of a Star. A per-`sub` limit at the Gateway would need no Registry read.
- **A grant to `anyone` that no person wrote.** The platform writes `about`'s, and an app's `onNewOntologyVersion` hook can write one. Who pays for an anonymous visitor's read through either is open in `strategy.md`.
- **Presence for anonymous visitors.** An app may later want "3 people viewing" to count anonymous visitors. DI5 leaves room for a count without names.

## Open questions

**Q1. How does an anonymous visitor's token differ from a member's?** DI2 needs the difference in the token.

- **(a) The `sub` prefix.** `anonymous:` already says it, and each site that asks about membership checks the prefix. Nothing in the type changes, so nothing finds the sites, and a new site that forgets passes an anonymous visitor. That is B2 again.
- **(b) A discriminated `access`.** A member's `access` keeps `authScope` and `scopeAdmin`, and an anonymous visitor's carries `kind: 'anonymous'` and its scope. `profileId` becomes absent on an anonymous visitor's token. Every site that reads `authScope` or `profileId` then fails to compile until it says what an anonymous visitor gets. `hasPassageInto`, `hasDominionOver`, `AuthFacade.invite` and the Profile's owner check each decide once.
- **Recommendation: (b).** The compiler finds every site, so read-only does not rest on a list.

**Q2. Does an anonymous visitor read a Profile's public fields?** Jennifer's calendar shows who wrote each entry, and the friend's page would show whose plan it is. Both need a name and a picture, which only the Profile holds.

- **(a) Yes.** The `PUBLIC_FIELDS` allow-list carries the trust, as ADR-012's second reason already says. ADR-012's first reason becomes: the mesh admits an anonymous caller only through an anonymous visitor's token, which holds no `profileId`, owns no Profile and writes none. Its GitHub analogy then holds in full. A member named on a public node has their name seen by anonymous visitors, because the node's author made it public.
- **(b) No.** The Profile refuses an anonymous visitor, ADR-012 keeps its first reason, and a public page shows no author.
- **Recommendation: (a).** A name and a picture are the low-risk data ADR-012 already opens to every logged-in caller, and the person who made the node public chose to show it.

**Q3. When does a page become an anonymous visitor?**

- **(a) Whenever no cookie covers a Star's host.** Every logged-out page on a Star is an anonymous visitor, and a page whose reads are refused shows DI7's sign-in. No app's code changes, but a member whose session lapsed sees the sign-in denial where today they see the login page.
- **(b) Only on a page the app marks public.** The app declares which routes an anonymous visitor may open, and every other page sends the person to log in, as today. The model must remember to mark them, and a page it forgets stays closed.
- **Recommendation: (a).** It asks nothing of the app, and RM52's denial already gives the lapsed member a way in.

**Q4. Does minting an anonymous visitor's token need more than the per-IP limit?** Turnstile in front of the mint would stop a script from farming tokens. It would also put a challenge in front of every link, which is the friction the first goal rules out. A farmed token buys only reads of what is already public.

- **Recommendation:** the per-IP limit alone, with the per-`sub` limit in § *Beyond this task* as the next step once load shows.

## Decisions

| ID | Decision | Rejected alternative — why |
|---|---|---|
| D1 | An anonymous visitor's read is paid for by whoever wrote the grant to `anyone` it read through (Larry, 2026-12-09). This task keeps that author findable and bills nothing. | Charge the app's allowance: the person who chose to make the data public is the one who decided to spend. |
| D2 | A link to a node readable by `anyone` is the first and default way to share between Stars (Larry, 2026-12-09). An invite and a grant stay the way to collaborate. | A node such as `shared-with-{profileId}`: it makes a `profileId` an access-control key, where ADR-013 forbids keying on it and ADR-012 treats it as a low-risk handle for a name and a picture. |
| D3 | This task's caller is an *anonymous visitor*, and its token's `sub` begins `anonymous:` (Larry, 2026-12-09). | *Visitor* alone: a logged-in person opening a link to someone else's Star is a visitor too. |
