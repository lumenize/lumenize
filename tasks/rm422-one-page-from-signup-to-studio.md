# One page takes a new person from their emailed link into Studio

**Status:** Pass 1, for Larry's read (2026-12-28). This is row RM422 of [roadmap-pre-alpha.md](roadmap-pre-alpha.md). It comes before the first invite, since every invited user signs up through these pages. No phases are written yet.

## Conventions

The items here have IDs others can cite. `G` is a goal, and `B` is something in today's code that stands in the way. `DI` is an item of design intent, and `C` is a claim a reviewer can check. `Q` is an open question, and `D` is a decision. Each is numbered in the order it was raised and never reused, so "D7" is the seventh decision made, wherever its row sits.

Two words are kept apart throughout. A **name** is the friendly one, "Northwind Traders". An **address** is what the host spells, `northwind-traders` in `northwind-traders.lumenize.dev`. The code calls an address a slug.

## Objective

**A person who has never used Lumenize gives an email address, opens the link, fills in one page, and is in Studio.**

*When they sign up:*

- **G1. An email address is all we ask before the link.** Today the form behind "Create a new account" asks for two addresses as well, before the person has seen what either is for.
- **G2. The page after the link asks for everything, once.** Robin fills in a nickname, the account and the first app. Each optional part is marked "you can add this later". Today a new person meets four or five forms before the chat: the login form, the link's confirmation, the account's name, and the app's name.
- **G3. The name comes first, and the address follows from it.** Robin types "Northwind Traders" and the address fills in as `northwind-traders`, with the whole host shown beneath. Robin may still edit it. Today signup asks for addresses alone, and the names come on later pages.
- **G4. Account, App and Tenant are explained where each one first matters.** Signup explains an account and an app beside the fields for them. App settings explains a tenant beside the list of them. Today none is explained anywhere.
- **G5. Someone already signed in can start another account without a second email.** Larry presses the plus on Home and gets the same page, with "Signed in as" and his address at the top. Today he is asked to sign in again and mailed another link.

*On Home:*

- **G6. Home sends a person straight to their one app only when that app has something to show.** Otherwise they see Home. Today someone whose one membership is an app with no build is sent to "Nothing is built here yet" on every sign-in.
- **G7. Someone invited to help build an app is offered their own.** Austen, invited into Jennifer's app, sees "Build your own app". Someone invited only to use an app sees a small "Built with Lumenize" link instead.
- **G8. An invitation is a page of its own when there is nothing behind it.** Today it is a dialog over an empty page.

*In the code:*

- **G9. Every page is declared once, and a link to a page nobody declared does not compile.** `/auth/login?create` could not be written.

## Context

Larry met these problems on 2026-12-28 while driving `lumenize-test.dev` by hand. He pressed "Create a new account" and expected to give a new email address. Signing in sent him to an app with nothing in it, and signing out and in again sent him back there. Home was at `/?choose`, and signup was at `/auth/login?create`. Neither address says what it is.

The four or five people we invite first will meet the same pages, with nobody beside them.

A few things in today's code stand in the way:

- **B1. The page that asks the questions cannot store the answers.** Signup runs on `platform.lumenize.dev`, and a page there holds no access token (ADR-022). A name belongs in the account's own mesh node, or the app's. That is why the names were moved to later pages in November and December.
- **B2. Anyone can claim an address for an email that is not theirs.** `POST /auth/claim-universe` takes an email and two addresses from a stranger, and holds both addresses before anyone opens the link. The confirmation "Only accept if you initiated this signup" exists because of it.
- **B3. A new app's host takes two and a half to four minutes to answer.** Its certificate is ordered when the account is accepted. Landing on the account's page hid most of that wait.
- **B4. The list of pages is kept in four files.** Adding `/home` meant an edit to each: `router.ts` in Mesh, and `entrypoint.ts`, `vite.config.ts` and `auth/routes.ts` in Nebula. Nothing notices when one is missed.

The next sections say what stays, then the design, then the one question still open.

## Relationships

- **RM50, the wipe, in [roadmap-pre-alpha.md](roadmap-pre-alpha.md)** follows this, as it follows every row there that is built. No stored shape changes here (C3).
- **[tweaks-from-driving.md](tweaks-from-driving.md) T2** is the "Built with Lumenize" footnote and the small landing page behind it. This task makes the link and points it at the signup page. Any landing page beyond that stays T2's.
- **[tweaks-from-driving.md](tweaks-from-driving.md) T5** shows an account's or app's picture as the browser tab's icon. It reads the pictures this page collects.
- **RM4 and RM5, in [rm4-rm5-rm321-a-tenant-star-runs-the-published-app.md](rm4-rm5-rm321-a-tenant-star-runs-the-published-app.md),** give a tenant's own copy of an app something to show. Until then only an app's `.dev` workspace can answer yes to G6.

## Current state

Each part that exists, and what becomes of it:

- **`/home` and `/`: carried over.** `/home` always shows Home, and `/` is where a login lands. Built on 2026-12-28 and not yet committed.
- **The avatar menu on dead-end pages: carried over.** It is built, on the test site, and not yet committed.
- **`slugFromName`: carried over.** The Create an app dialog uses it, and stops rewriting the address once the person edits it. Signup gains the same behaviour.
- **The signup ticket: adapted.** A link opened by an address with no membership issues a short-lived cookie, and `POST /auth/signup` spends it. It becomes the only way a new person signs up.
- **`SignupScreen.vue` and `AddressFields.vue`: adapted** into the one page.
- **`POST /auth/claim-universe` and the "Create a new account" half of `LoginScreen.vue`: left behind.** Tests and harness scenarios that claim through it move to the ticket.
- **The `?about` form: adapted.** It still edits a name, picture and description. It still opens by itself when a name is missing, which becomes the repair for a failed write (DI5) and not a step of signup.
- **`ConsentModal.vue`: adapted.** Its invitation half stays, drawn as G8 says. Its "I started this signup" half stays for `POST /auth/claim-star`, which still takes a stranger's word for an email.
- **`HostWait.vue`: carried over**, with wording that depends on Q1.

## Design intent

### The signup page

- **DI1. `/auth/signup` is one page that shows one of two things.** With no proof of who is there, it explains what Lumenize is for and asks for an email address. With proof, it is the form in DI3. The page asks the server which, and the server answers with the email address and any nickname and full name already on file.
- **DI2. The proof is a signup ticket or a signed-in session.**
  - **A ticket** comes from opening a link. A link asked for from the signup page always issues one, even when the address already has memberships, and those are signed in as well. So a person holding an unanswered invitation can still start their own account.
  - **A session** is an accepted membership's refresh cookie. The request names which one, as Home's Accept does. When a browser holds sessions for several email addresses, the page asks which address the account is for.
- **DI3. The form has a part for the person, the account and the app, and each says what it is for.**

| Part | Required | Can be added later |
|---|---|---|
| **You** | Nickname | Full name, picture |
| **Your account** | Name, address | Logo or icon, description |
| **Your first app** | Name, address | Logo or icon, description |

Each address shows its whole host, and says it cannot be changed later. An address someone already holds is refused on submit, beside its own field, with everything else kept. The data-use notice moves here from the confirmation it replaces.

- **DI4. Submitting is the acceptance.** The person opened their own mail and wrote every line of the form, so nothing asks them to confirm it again. The account, its first app and an accepted admin membership are written together.
- **DI5. The server stores the names and pictures, as the person who signed up.** The form sends them in the same request as the addresses. The server then works in this order:
  1. It writes the account, the app and the membership in the Registry.
  2. It wipes the new account's and app's mesh nodes, as a claim's acceptance does today.
  3. It stores the pictures, and writes each `_About` and the person's Profile.
  4. It orders the app's certificate, and answers.

  A write in step 3 that fails leaves a working account with a name missing. The account's page or Studio then asks for it, as each does today.
- **DI6. The ticket lasts an hour.** It lasts fifteen minutes today, which was set for a form with two fields.

### The words

- **DI7. "Account" always means the thing that holds apps.** For the login we say "sign in" and "sign up". "Could not load your accounts" and "I already have an account" both change.
- **DI8. The explanations are these, each beside the fields it explains:**
  - **Account:** "Your account holds everything you build. If you work for yourself, name it after yourself. In a company, it's usually the company's name."
  - **App:** "An app is one thing you build. You can add more later."
  - **Tenant:** "A tenant is one customer's private copy of this app."
- **DI9. An account's or app's picture is labelled "Logo or icon", and a person's is labelled "Picture".** The `?about` form uses the same labels.

### Home

- **DI10. `/` asks the app whether it has something to show.** The app's host answers yes or no to a page on the platform host, from what its Galaxy already knows. A page that always has content, which is an account's page or Studio, is not asked. An app that answers no, or does not answer, leaves the person on Home.
- **DI11. Home's offer depends on the memberships the person holds.**
  - **A membership at an app or an account**, by invitation, shows "Build your own app". Someone who already has an account of their own sees "New account" in its place.
  - **Memberships at tenants or `.dev` workspaces alone** show the small "Built with Lumenize" link.
- **DI12. An invitation is drawn as a page's own card where nothing is behind it**, which is the link's page and the login page. On Home it stays a dialog over the list, and Home behind it shows where the person was.

### Pages and links

- **DI13. A page is a path, and a query flag only opens a dialog over a page.** The page you came from still shows behind the dialog. `?profile`, `?about`, `?app`, `?transcript` and an account page's `?create` all follow this today.
- **DI14. One typed list declares every page on the platform host.** The Worker's routes, the dev server's and the screens in the auth app are all built from it. A page with no screen does not compile. The functions that spell a link take a declared page and a declared dialog, not any string.

### Claims to check

- **C1.** Nothing but signup and its tests needs `claim-universe`. The Star's claim has a route and a Registry method of its own.
- **C2.** The wipe in DI5 clears whatever a mesh node held, so a name written before it would be lost.
- **C3.** No stored shape changes. A link's `returnTo` already holds a URL the server chose, so it can hold the signup page's, and a name goes into the `_About` that every scope is created with.
- **C4.** A persona's session cannot start an account, because its cookie's name parses as no scope and `refreshCookies` drops it unread.
- **C5.** Asking an app whether it has something to show reveals nothing new. Anyone can load the same page and read "Nothing is built here yet".
- **C6.** The browser never retries a signup whose answer was lost. The ticket is spent, and the person signs in by email to an account that exists.

## Constraints

- **ADR-022.** Every session lives on the platform host, and a page there gets no access token. DI5 keeps that: the server writes, and the page is given nothing.
- **ADR-023.** Our own code calls a mesh node for an operation no client may call through `@rawRpc()`. DI5's write is one, beside the wipe and the certificate order that acceptance already makes.
- **ADR-016.** The records of a new account name the person who signed up, with their full claims.
- **ADR-018.** Names, pictures and whether an app has a build stay out of the Registry.
- **ADR-017 and `ui-routing.md`.** `view-state.ts` stays the one reader and writer of the URL.
- **ADR-012.** Every membership that confers authority is an accepted one. DI4 is a new place that accepts.
- **`check-ui-copy.mjs`** keeps Universe, Galaxy, Star and scope out of what a user reads.

## Beyond this task

- ⚠️ Design consideration: an app's own signup for its tenants (row RM267 of [roadmap-backlog.md](roadmap-backlog.md)) can take the same shape, which is email first, then one page with a ticket.
- ⚠️ Design consideration: an adopter of Mesh may set other labels than Account, App and Tenant ([roadmap-mesh-1-alpha.md](roadmap-mesh-1-alpha.md)). DI8's explanations then change with the labels, so they belong beside each other in the code.
- ⚠️ Design consideration: nobody can leave an app they were invited to, or be removed from one. Home would be where a person does it.

## Open questions

- **Q1. What does a new person see while their app's address is being set up?** It takes two and a half to four minutes (B3), and it now falls between the form and Studio.
  - **(a) They stay on the signup page, which counts the seconds and says what comes next.** Studio will ask what the app is for, and who will use it. They can think about that while they wait. Nothing new is built except the words.
  - **(b) They land on the account's page, as today, and open the app from there.** The host answers at once. They still wait when they click the app, and it is the extra stop G2 removes.
  - **(c) They submit the required fields first, and fill in the pictures and descriptions while they wait.** The wait does some work. It is a second form, though, and it needs a way to send the rest later.
  - **Recommendation: (a).** It keeps one page and one submit.

## Decisions

| ID | Decision | Rejected alternative — why |
|---|---|---|
| D1 | **Keep Account, App and Tenant in what a user reads, and explain each** (Larry, 2026-12-28). | "Organization" for an account: a Star has an orgTree, so the word would mean two things. Teaching Universe, Galaxy and Star: a second set of names for the same three things. |
| D2 | **One page after the link collects names, addresses and pictures together** (Larry, 2026-12-28). It replaces the choice made in [archive/nebula-accounts-and-apps-have-names.md](archive/nebula-accounts-and-apps-have-names.md), its D9, D26 and D27. | Each name asked on its own scope's page: four or five forms before the chat. Pictures left for later pages: seeing the name, the address and the picture side by side is what shows how they differ. |
| D3 | **The name comes first and the address is generated from it, still editable** (Larry, 2026-12-28). | The address first, with the name later: a person cannot tell which of the two "name" means. |
| D4 | **Signup asks for an email alone before the link, and `claim-universe` goes** (Claude, 2026-12-28, from Larry's yes to the one page). | Keeping it beside the ticket: two ways to sign up, and a stranger could still hold an address with an email that is not theirs. |
| D5 | **The server writes the names** (Claude, 2026-12-28). | The browser carrying them to the account's page, which has a token: that is the extra stop again, and a picture cannot ride a URL. |
| D6 | **We do not steer away someone building an app only for themselves. Pricing does that** (Larry, 2026-12-28). An enterprise account would simply allow it. A solopreneur's would need a minimum top-up of its wallet, at least $5 whenever it falls to about $1. No billing exists today, so nothing here builds it. | A line at signup suggesting another tool: internal tools are how most people inside companies start (`docs/vision/enterprise.md`), and the same app can take on customers later without a rebuild. |
| D7 | **Home is at `/home`, and always shows Home** (Larry, 2026-12-28). | `/?choose`: it names one thing Home does, and Home is expected to do more. |
| D8 | **No Vue Router. We improve the pattern we have** (Larry, 2026-12-28). | Adopting it: a dependency for a few pages, which the typed list covers. |
| D9 | **The signup page is `/auth/signup`** (Claude, 2026-12-28). | `/auth/login?create`: a page of its own hidden behind a flag. `/auth/create`: it does not say what is created. |
| D10 | **"Build your own app" is for people invited to build, and app users get something subtler** (Larry, 2026-12-28). | The button for everyone: a tenant's user came for that app, not for us. |
| D11 | **An app is asked whether it has something to show, when it matters** (Claude, 2026-12-28, on Larry's "Can we sense that?"). | A column in the Registry kept in step with each build: a copy that can go stale, on the one Durable Object that does not scale (ADR-018). |
| D12 | **The picture of an account or app is labelled "Logo or icon"** (Larry, 2026-12-28, for the account; Claude, for the app). | "Picture" for all three: it reads as a photo of a person. |
