# ADR-012: Global Cross-Scope Profile Visibility via an Unguessable Handle

**Date**: 2026-08-04
**Status**: Accepted
**Deciders**: Larry
**Evidence**: the Profile DO (`packages/mesh/src/auth/profile.ts` — open `read()`/`subscribe()`, `requireOwnerOrAdmin` gates public writes + the private fields); the registry's acceptance predicates on this ADR's two sites (`getScopesForProfile` and `getIdentityScope`, pinned by the capable-of-failing manufacture test in `packages/mesh/test/auth/identity-mint-point.test.ts` and the acceptance test in `packages/mesh/test/auth/impersonation-mint.test.ts`); ADR-008 (intra-Star tree visibility); ADR-010 (random opaque keys); design + capable-of-failing tests in `tasks/archive/nebula-profile-store.md`.

## Context

A person's public profile (`name`/`nickname`/`picture`) must resolve from a bare `sub` wherever it is encountered — a chat roster, `recordedClaims` attribution, the org tree — and those encounters routinely cross scope/Star/Universe boundaries (a roster in scope X references a `sub` whose profile lives in scope Y). The `profileId` is a random opaque registry UUID (ADR-010): unguessable and non-enumerable, but **not scarce**. The mesh hands it out wherever display resolution is legitimate (the bearer's own JWT claim, [ADR-013](013-identity-profileid-resolution.md)'s attribution stamps on every snapshot, rosters, URLs per ADR-017), so holding one is ordinary, not evidence of anything.

ADR-008 established "identity is not confidential" but is **explicitly intra-Star** and disclaims cross-tenant visibility, so it does not by itself license a global read. A scope-intersection gate on the profile read would break exactly the cross-scope resolution the feature exists for.

**This ADR is authorization: who may read and write a profile.** Where the `profileId` lives, what may copy it, and what may key on it is [ADR-013](013-identity-profileid-resolution.md)'s.

## Decision

**Public profile fields (`name`/`nickname`/`picture`) are readable and subscribable by ANY authenticated caller that holds the `profileId`**, across scope, Star and Universe boundaries. No scope-intersection gate and no registry read sit on the read or subscribe path.

- **Holding the `profileId` is the whole ADDRESSING story.** It is not a secret, and unguessability is not what carries the trust.
- **Three things make the open read safe, in order:**
  1. **The mesh admits no anonymous caller.** A Profile is reachable only by a mesh call, and the only way into the mesh from outside is a Client's authenticated connection.
  2. **The `PUBLIC_FIELDS` allow-list at the DO.** The read reveals only public display fields, so it would be safe **even if handles were guessable**.
  3. **The acceptance predicate** on the scoped-admin branch, for everything past the public set.
- **Unguessability buys exactly one thing on top:** an authenticated caller cannot **enumerate** the platform-wide directory of display fields. Weight it accordingly.
- ⚠️ **The analogy is a public GitHub profile with an unguessable handle instead of a slug, and it stops there.** A GitHub profile is readable **logged out**; this one never was (item 1). The Profile DO has no `fetch()` handler and no route, so it cannot be curled, crawled, or linked to.

This **generalizes** ADR-008's principle from within-a-Star to a global handle, which is why it is a commitment of its own.

**Exactly two capability levels — no finer-grained model.** (1) **Read the public fields** — any authenticated caller holding the `profileId`, per the paragraph above. (2) **Read and write the private fields, and write the public ones** — the owner, and an admin whose page holds dominion over a scope in which this profile holds an **accepted** membership. Anyone who can read a private field can also write it and write every public field; do not introduce per-field roles or a permission matrix.

- **An app's agent has a Profile too, named by its `sub`, such as `agent:acme.groceries`.** It holds no membership, so its second level is dominion over the app that name spells.
- **A built app's page is refused the private fields, even its own visitor's,** because the user-developer's code runs there with that visitor's token. The owner reads and writes them on Lumenize's own pages.
- **Each app's agent has notes of its own about a person.** Its Star reads and writes those alone, under claims that pass the second level. An admin gets only the notes of the apps they administer.

**Private-by-default, DERIVED not enumerated.** The public set is an allow-list (`PUBLIC_FIELDS` — `name`/`nickname`/`picture`); **every other field is private by construction**. A newly added field is therefore private without anyone deciding, and **cannot leak into a snapshot by omission** — the pushed/subscribed `Snapshot.value` is built from the allow-list, never by removing known-private keys from the stored record.

**Every site that reads a membership to confer authority requires an ACCEPTED one.** That is a property, not a list. Two of them are this ADR's: the scoped-admin branch here, and the narrower mint's subject read. `requireOwnerOrAdmin` qualifies the owner (JWT `profileId` claim) and a scoped admin with dominion (`hasDominionOver`, read from the host's scope) over a scope returned by `getScopesForProfile(profileId)` — which counts **only memberships the person actually took up**. A superuser qualifies the same way, from the page they are on ([ADR-015](015-passage-and-dominion.md)). The system's own Profile belongs to no scope, so it is the one a superuser's membership alone qualifies for. Acceptance is what makes that branch safe, and it is not a tidy-up:

- **Without it, the authority is MANUFACTURABLE and therefore bounds nothing.** Universe self-signup is open *by design*, and `issueInvites` mints the invitee's membership immediately. Once `profileId` hangs off the email row, *"same email, any scope → same `profileId`"* is a structural fact. So **anyone** could found a Universe, invite any address they can guess, and thereby become "an admin of a scope that stranger's profile touches", unilaterally and in seconds. A rule of that shape grants its rights to *everyone*.
- **Acceptance closes it because it needs the MAILBOX *and* an explicit act.** The mailbox is proved by an emailed link or the cookie one placed. The act is one the person takes knowing which membership it opens, such as an Accept clicked behind a consent screen, or submitting the form that founds an account. Every such act goes through the same Registry method. Proving the mailbox is not enough: it places a session that mints nothing. An attacker can forge neither half, and an invited-but-never-accepted membership confers nothing. A persona's address needs no click: our mail handler accepts only an invite into the Star that address spells ([ADR-022](022-every-session-lives-on-the-platform-host.md)).
  - ⚠️ **The marker is the MEMBERSHIP's acceptance — NOT `emailVerified`.** The reflex is to reuse the verified-email flag, and it reopens the hole. Proving a mailbox is a property of the **ADDRESS**, so a victim who proved it in any *other* scope already carries `emailVerified=1`, and an invite mints their membership immediately and un-taken-up. The flag would therefore be satisfied by someone who never touched the invitation. What must be per-membership is *"was this invitation taken up?"* — conflating the two hands the attacker exactly the authority acceptance exists to deny.

⚠️ **Two consequences are ACCEPTED here, not answered — say so rather than rediscovering them:**
1. **Direction.** A `profileId` is global and scope-free by this ADR's own decision, while a scope admin's dominion is scope-local (ADR-015: dominion flows strictly downward *within a scope tree*). This branch therefore points **sideways**, across the tree. Acceptance bounds *who* can point sideways to people who genuinely joined; it does not make the direction downward.
2. **Extent.** One profile per person means it touches **every scope that person belongs to**, so an admin of any one of them can write a *global* object — including for someone whose profile also spans Stars that admin has nothing to do with.

Both are the price of admins curating a member's profile at all, the capability this branch exists for. Neither holds for an agent's notes, which are kept apart by app. What is at stake is a profile, never the contents of a Universe, Galaxy or Star.

**An impersonation token is the owner, because acceptance is enforced where that token is born.** The impersonation mint issues a token whose `sub` and `profileId` claim are the subject's, so the owner branch — a zero-read equality on that claim — fires for it. An admin impersonating someone therefore has exactly that person's access to their own profile, as impersonation means everywhere else. The manufacture above would defeat that, so the mint resolves its subject through a read answering **only for an accepted membership**. A caller who founds a Universe and invites an address they guessed therefore gets no token at all.

## Alternatives considered

| Approach | Why rejected |
|---|---|
| **A scope-intersection gate on the read** | A roster in one scope could not name a person whose profile lives in another, which is the resolution this exists for. |
| **A guessable handle, such as a username** | Any authenticated caller could crawl the whole display-fields directory, one mesh call per guess. ADR-010 rules out keying on a natural attribute anyway. |
| **Per-scope profile copies** | Re-introduces the stale-copy / re-key problem [ADR-013](013-identity-profileid-resolution.md) exists to avoid, and defeats "one profile a person edits once." |
| **No scoped-admin branch** (owner and superuser only) | An admin could then curate no member's profile, which is a capability we want. |
| **Per-field roles / a permission matrix** on the private set | It buys nothing, and every future field would have to be classified against it. |
| **Refuse an impersonation token as the owner** | It closes this one branch and leaves the dangerous token in existence, where requiring acceptance at the mint stops it being issued. It would also decide access by reading `act`, which [ADR-016](016-record-the-acting-principal.md) rules out. |

## Consequences

### Positive
- `sub → display` resolves uniformly wherever a handle is legitimately held; the hot path is gate-free (zero registry reads on read/subscribe).

### Negative / mitigations
- The scoped-admin branch costs a write one Registry read, and refuses when that read fails.
- **Acceptance is load-bearing AUTHZ and it lives in a query rather than a gate** — a place nobody expects to find a security control. Each conjunct must therefore be pinned by a test that reds when it is dropped, and **Evidence** names them.
- A future *protected-class public field* would need its own gate — the open read is public-fields-**only** by construction, not a blanket "the Profile DO is open."
