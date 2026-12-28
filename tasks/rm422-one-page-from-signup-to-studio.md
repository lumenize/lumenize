# One page takes a new person from their emailed link into Studio

**Status:** Pass 1, reviewed once (2026-12-28), and every question it raised is answered. This is row RM422 of [roadmap-pre-alpha.md](roadmap-pre-alpha.md). It comes before the first invite, since every invited user signs up through these pages. No phases are written yet.

## Conventions

The items here have IDs others can cite. `G` is a goal, and `B` is something in today's code that stands in the way. `DI` is an item of design intent, and `C` is a claim a reviewer can check. `Q` is an open question, and `D` is a decision. Each is numbered in the order it was raised and never reused, so "D7" is the seventh decision made, wherever its row sits.

A few words are kept apart throughout. A **name** is the friendly one, "Northwind Traders". An **address** is what the host spells, `northwind-traders` in `northwind-traders.lumenize.dev`, and the code calls it a slug. An **email** is Robin's mailbox. An app's **Studio host** is `crm.northwind-traders.lumenize.dev`, where it is built. The app itself runs on the hosts beneath that one, such as `dev.crm.northwind-traders.lumenize.dev`.

## Objective

**A person who has never used Lumenize gives an email address, opens the link, fills in one page, and is in Studio.**

*When they sign up:*

- **G1. An email address is all we ask before the link.** Today the form behind "Create a new account" asks for two addresses as well, before the person has seen what either is for.
- **G2. The page after the link asks for what we need, once.** Robin fills in a nickname, and a name and address for the account and the first app. Today a new person gives an email and two addresses on one form and confirms them on the page the link opens. Two more pages then ask for the account's name and the app's, all before the chat.
- **G3. The name comes first, and the address follows from it.** Robin types "Northwind Traders" and the address fills in as `northwind-traders`, with the whole host shown beneath. Robin may still edit it. Today signup asks for addresses alone, and the names come on later pages.
- **G4. Account, App and Tenant are explained where each one first matters.** Signup explains an account and an app beside the fields for them. App settings explains a tenant beside the list of them. Today none is explained anywhere.
- **G10. The wait for a new app's Studio host is a chance to dress it up.** While `crm.northwind-traders.lumenize.dev` is set up, Robin waits at `northwind-traders.lumenize.dev/setup/crm`, **the waiting page**, and can add a logo and a description. Robin can also leave them, and Studio opens by itself. Today the wait is a spinner and a count of seconds.
- **G5. Someone already signed in can start another account without a second email.** Larry presses the plus on Home and gets the same page, with his email at the top and "Use a different email" beneath it. Either way he stays signed in everywhere else. Today he is asked to sign in again and mailed another link.
- **G11. Someone who never asked for our email can tell us.** A stranger types Robin's email into the signup page. Robin presses "I didn't ask for this", in the email or at the top of the form, and we see it in our logs. Today the email says to ignore it, so nobody ever hears.

*On Home:*

- **G6. Neither signing in nor accepting an invitation lands a person on an empty page.** Austen's one membership is an app's `.dev` workspace, and she stays on Home until something is built there. Today every sign-in sends her to a page that says "Nothing is built here yet".
- **G7. Someone invited to help build an app is offered their own.** Austen, invited into Jennifer's app, sees "Build your own app". Someone invited only to use an app sees a small "Built with Lumenize" link instead.
- **G8. An invitation is a page of its own when there is nothing behind it.** Today it is a dialog over an empty page.

*In the code:*

- **G9. Every page is declared once, and a link to a page nobody declared does not compile.** `/auth/login?create` could not be written.

## Context

Larry met these problems on 2026-12-28 while driving `lumenize-test.dev` by hand. He pressed "Create a new account" and expected to give a new email address. Signing in sent him to an app with nothing in it, and signing out and in again sent him back there. Home was at `/?choose`, and signup was at `/auth/login?create`. Neither address says what it is.

The four or five people we invite first will meet the same pages, with nobody beside them.

A few things in today's code stand in the way:

- **B1. The page that asks the questions cannot store the answers.** Signup runs on `platform.lumenize.dev`, and a page there holds no access token (ADR-022). A name belongs in the account's own mesh node, or the app's. That is why the names were moved to later pages in November and December.
- **B2. Anyone can claim an address for an email that is not theirs.** `POST /auth/claim-universe` takes an email and two addresses from a stranger, and holds both addresses before anyone opens the link. That is why a new person must confirm "Only accept if you initiated this signup".
- **B3. A new app's Studio host takes two and a half to four minutes to answer.** Its certificate is ordered when the account is accepted. Landing on the account's page hid most of that wait.
- **B4. The list of pages is kept in many files.** Adding `/home` meant an edit to `router.ts` and `worker-token.ts` in Mesh, and to `entrypoint.ts`, `serve.ts`, `vite.config.ts`, `view-state.ts` and `auth/routes.ts` in Nebula. Nothing notices when one is missed.

The next sections say what stays, and then the design.

## Relationships

- **RM50, the wipe, in [roadmap-pre-alpha.md](roadmap-pre-alpha.md)** follows this, as it follows every row there that is built. No stored shape in the Registry changes here (C3).
- **[tweaks-from-driving.md](tweaks-from-driving.md) T2** is the "Built with Lumenize" footnote and the small landing page behind it. This task makes the link and points it at the signup page. Any landing page beyond that stays T2's.
- **[tweaks-from-driving.md](tweaks-from-driving.md) T5** shows an account's or app's picture as the browser tab's icon. It reads the pictures the waiting page collects.
- **RM270, in [roadmap-backlog.md](roadmap-backlog.md)** is built here. A new app's host can answer once and then fail on the next connection, and a browser shows an error with no way past it. DI16 has the rule.
- **RM269, in the same file,** is built here for the waiting page: a wait with no end says so (DI19).
- **RM272, in the same file,** would ask during the wait what the app should do, and open Studio's chat with the answer. It stays open, and the waiting page is now its place.
- **RM278, in the same file,** would let one person hold several emails. Until then a different email is a different person to us, with a Profile of its own, and Home shows the two as separate groups.
- **RM199, in the same file,** holds where Home sends each kind of person. DI10 and DI11 settle parts of it, so its text is corrected when this is built.
- **RM39, in [roadmap-mesh-1-alpha.md](roadmap-mesh-1-alpha.md),** lets an adopter of Mesh serve its own pages at these addresses. It can start from DI14's list.
- **RM300, in [roadmap-backlog.md](roadmap-backlog.md),** says a claim made without a token records nothing. This removes one of its two cases, `claim-universe`, and leaves `claim-star`.
- **RM13, in the same file,** says a founder always passes a card that asks for a nickname. That stops being true, and DI5 says what asks instead.
- **Text this makes stale,** corrected by the build that removes `claim-universe`: rows RM123, RM267 and RM283, `on-hold/turnstile-on-in-prod.md`, the account of the first invites in [roadmap-pre-alpha.md](roadmap-pre-alpha.md), `docs/vision/auth.md` and `website/docs/nebula/auth-flows.md`.
- **RM4 and RM5, in [rm4-rm5-rm321-a-tenant-star-runs-the-published-app.md](rm4-rm5-rm321-a-tenant-star-runs-the-published-app.md),** give a tenant's own copy of an app something to show. Until then a tenant's host always answers no to DI10's question, and that build makes it answer yes.

## Current state

Each part that exists, and what becomes of it:

- **`/home` and `/`: carried over.** `/home` always shows Home, and `/` is where a login lands. Built on 2026-12-28 and not yet committed.
- **The avatar menu on the pages that had no way out, such as an app with no build: carried over.** It is built, on the test site, and not yet committed.
- **`uploadPicture`, `saveAbout` and the profile save in `App.vue`: carried over.** An account's page already saves a picture, the account's own name, logo and description, and the person's Profile.
- **`nameNewApp`: adapted.** It writes `{ name }` as an app's whole `_About`, so a logo saved with it would erase the name. It becomes a write that starts from what is stored.
- **`claimUniverseWithTicket`: adapted.** It answers yes to anyone whose email holds any membership at the address, an invited one included. DI18 narrows that to an account the email founded.
- **`/auth/magic-link`, the page an emailed link opens: adapted.** A sign-in link keeps its "Continue as robin@example.com" button, the one confirmation before it signs anyone in. A signup link goes straight to the form (DI22).
- **`defaultMagicLinkHtml` in `auth-email-sender.ts`: adapted.** Its one text says "Sign in to Lumenize" to everyone, new people included. A signup link gets a text of its own, and both gain the line of DI23.
- **`slugFromName`: carried over.** The Create an app dialog uses it, and stops rewriting the address once the person edits it. Signup gains the same behaviour.
- **The signup ticket: adapted.** A link opened by an email with no membership issues a short-lived cookie, and `POST /auth/signup` spends it. It becomes the only way a new person signs up.
- **`#convergePendingClaims` in `auth-registry.ts`: left behind.** It retires an email's other unaccepted accounts, and it looks only for ones that `claim-universe` sent a link for.
- **`SignupScreen.vue` and `AddressFields.vue`: adapted** into the one page.
- **`POST /auth/claim-universe` and the "Create a new account" half of `LoginScreen.vue`: left behind.** Tests and harness scenarios that claim through it move to the ticket.
- **The `?about` form: adapted.** It still edits a name, picture and description. It still opens by itself when a name is missing, which becomes the repair for a failed write (DI5) and not a step of signup.
- **`ConsentModal.vue`: adapted.** Its invitation half stays, drawn as DI12 says. Its "I started this signup" half stays for two others: `POST /auth/claim-star`, which still takes a stranger's word for an email, and the superuser's first sign-in.
- **`HostWait.vue`: adapted** into the waiting page of DI15. It also stays as it is for a person who may not write to the app, who has nothing to add.

## Design intent

### The signup page

- **DI1. `/auth/signup` is one page that shows one of two things.** With no proof of who is there, it explains what Lumenize is for and asks for an email address. With proof, it is the form in DI3. The page asks the server which, and the server answers with the email, any nickname already on file, and any account that email already founded. When there is one, the page says so above the form: "You already have northwind-traders.lumenize.dev", with a link to it.
- **DI24. With no proof, the page says this:**
  - **Heading:** "Build the app you wish existed"
  - **Below it:** "You just need a good idea. No coding or tech experience required. Describe what you want, and Lumenize builds it with you, with security built in."
  - **Under the email field:** "Use an email you'll keep. If it's an employer's and you leave, you could lose access to what you build. You can invite your work address later."
- **DI2. The proof is a signup ticket, and nothing else.** A ticket is a cookie that proves one email. There are two ways to get one:
  - **From an emailed link.** A link asked for from the signup page gives a ticket, even when that email already has memberships. It signs nobody in. Two emails can hold memberships at the same scope, and signing the second one in there would swap who the first one's open tabs act as (row RM301 of [roadmap-backlog.md](roadmap-backlog.md)).
  - **From a session.** Someone already signed in trades that session for a ticket, through a route of its own. The request names the membership, as Home's Accept does. The page finds the signed-in emails through the request Home already makes.
- **DI21. The form always shows whose account it will be.** The email is at the top, with a "Use a different email" link beneath it.
  - **One email signed in:** the form opens for it at once.
  - **Several signed in:** the page lists them, and the person picks one.
  - **"Use a different email"** goes back to the email field, with any signed-in emails listed above it. The new link's ticket replaces the old one. Nobody is logged out, and no open tab changes.
  - **An email with no account of its own yet:** the form also shows DI24's heading and its line about an email you'll keep. Someone who follows "Built with Lumenize" is already signed in, often with a work address, and would otherwise miss both.
- **DI22. A signup link opens straight onto the form.** As it loads, the page trades the link for a ticket and shows the form. "Create account" at the bottom is the confirmation, and nothing exists before it. Some mail systems open a link to check it, so the trade does not use the link up. The link works until an account is made with that email, someone reports it, or its thirty minutes pass. Making the account cancels every unused signup link for the email, so a ticket need not remember which link it came from. Loading the page again works, because the ticket is in a cookie.
- **DI3. The form has a part for the person, the account and the app, and each says what it is for.**

| Part | Asked on this page | Offered during the wait (DI15) |
|---|---|---|
| **You** | Nickname | Full name, picture |
| **Your account** | Name, address | Logo or icon, description |
| **Your first app** | Name, address | Logo or icon, description |

Everything on the page is required, so nothing on it needs marking. Each address shows its whole host, and says it cannot be changed later. An address someone already holds is refused on submit, beside its own field, with everything else kept. The page shows the data-use notice, as the confirmation does today.

- **DI4. Submitting is the acceptance.** The person opened their own mail and wrote every line of the form, so nothing asks them to confirm it again. The server takes the membership up through `acceptMembership`, the one Registry method every acceptance uses, with the ticket as its credential.
- **DI5. The names are saved with the person's own token, and the server holds them until then.** A name's record says who typed it, so only Robin's token may write one, and the signup page has none. The form sends the names with the addresses, and the server works in this order:
  1. It writes the account, the app and the membership in the Registry, and accepts the membership, all in one call.
  2. It clears the new account's and app's mesh nodes, as a claim's acceptance does today. That first call also places them near Robin.
  3. It orders the app's certificate.
  4. It writes the nickname into Robin's Profile, and leaves the two names with the account's mesh node.
  5. It sends Robin to the waiting page, which saves both names before anything else.

  The account's mesh node keeps the two names until they are saved, so closing the tab loses nothing. What a failure leaves:
  - **The certificate was never ordered:** the waiting page asks for it again, through the auth facade that "+ App" already orders one through. Ordering twice does no harm.
  - **A name never reached the account's mesh node:** the account's page or Studio asks for it, as each does today.
  - **The nickname was not saved:** the waiting page asks for it.
- **DI6. The ticket lasts an hour.** It lasts fifteen minutes today, and the form now asks for more.

- **DI18. Every refusal leaves the form filled in and says what to do next.**
  - **Someone else holds the address:** it says so beside that field. An invited member of an account counts as someone else here.
  - **The address cannot be used:** it says why beside that field.
  - **The account is already this person's:** nothing is cleared or written again, and they go to it. This is what a second press meets when the first one's answer was lost.
  - **The ticket has expired or was spent:** "Your account may already exist. Sign in to check, or ask for a new link."
  - **The person has as many apps as one person may own:** it says so before anything is written.
- **DI20. Signing in and signing up link to each other.** The login page says "New here? Sign up", and the signup page says "Already signed up? Sign in". `/` with nobody signed in still leads to the login page.
- **DI23. "I didn't ask for this" cancels the link and tells us.** It is in two places:
  - **In the email,** where today's line becomes "If you didn't ask for this, you can ignore it, or tell us." The link opens a page with one button, so a mail system that opens links reports nothing.
  - **At the top of the form,** beside the email, for someone who came from a link and is not signed in with that email.

  Pressing it cancels every unused link and ticket for that email, invitations excepted, and thanks the person. It logs the email and when the link was asked for, at error level, so it shows in Workers Issues beside our other errors. Sign-in emails carry it too. An invitation does not, because it already names who sent it. Each of the two places has a server route of its own, since one proves itself with the link and the other with the ticket.

### The waiting page

- **DI15. A new app has a page to wait on, at its account's host.** Robin's is `northwind-traders.lumenize.dev/setup/crm`. That host answers at once, and a page there can save what Robin adds (C8). It opens with: "We're setting up your app's workspace, which takes about three minutes. While you wait, you can add a logo or icon and a description. Studio opens by itself when it's ready."
  - **It offers whatever is still empty and this person may write:** the app's parts first, then the account's, then their own full name and picture. So a page loaded again offers what is left, and someone's second account does not ask for a picture already on file.
  - **Everything that opens an app uses it,** whenever the app's Studio host does not answer yet and the person may write to the app. "+ App", an app's row on the account's page and Home all send them here.
- **DI16. The page never takes someone away from what they are typing.** The app is ready once its Studio host has answered several times in a row (RM270). What happens then depends on what they have done:
  - **Nothing typed or chosen, or all of it saved:** Studio opens by itself.
  - **Something unsaved:** the page says "Your app is ready", and offers "Save and open Studio" and "Open Studio without saving". A picture still uploading counts as unsaved.
- **DI17. Skipping it costs nothing.** The page says where each part is found later. The app's are in Studio's avatar menu, the account's are in the menu on the account's page, and the person's are under Profile in both. Loading the page again once the app is ready opens Studio.
- **DI19. The page has an answer when something is wrong.**
  - **No such app,** or one since deleted: it says so, and links to the account's page.
  - **A save fails:** it says so beside that part, keeps what was typed, and Studio does not open by itself.
  - **The wait passes ten minutes:** it says the setup has gone wrong and how to reach us, in place of counting on.

### The words

- **DI7. "Account" always means the thing that holds apps.** For the login we say "sign in" and "sign up". "Could not load your accounts" changes. So does the invitation's "I want to join this account", which someone invited to an app reads today. The build reads every "account" on these pages for the same mistake.
- **DI8. The explanations are these, each beside the fields it explains:**
  - **Account:** "Your account holds everything you build. Name it after your business or team, or after yourself if it's just you."
  - **App:** "An app is one thing you build. You can add more later."
  - **Tenant:** "A tenant is one customer, team or household that uses your app. Each has its own private data."
- **DI9. An account's or app's picture is labelled "Logo or icon", and a person's is labelled "Picture".** The `?about` form uses the same labels.

### Home

- **DI10. Before we send someone to an app, we ask it whether it has something to show.** A `.dev` workspace says yes once a build has landed, and a tenant's host once the app is published there. Studio and an account's page always have content, so neither is asked.
  - **When we ask:** as `/` is about to send someone to their one app, and as an accepted invitation is about to send them to the app it names. A person who presses an app's row, or signs in from the app's own address, goes there without being asked about.
  - **On a yes:** they go straight in.
  - **On a no, or no answer:** they are on Home, and the app's row says "Nothing is built here yet", or that it isn't published yet.
  - **How:** each app's host answers a small request of its own. Today's check of a new app's host cannot do this, because the browser hides the reply from the page. The new answer lets a page on the platform host read it, and no other site.
- **DI11. Home's offer depends on the memberships the person has accepted.** Someone who has accepted none yet, or has none left, sees "New account".
  - **A membership at an app or an account**, by invitation, shows "Build your own app". Someone who already has an account of their own sees "New account" in its place.
  - **Memberships at tenants or `.dev` workspaces alone** show the small "Built with Lumenize" link, at the bottom of Home. It opens the signup page.
- **DI12. An invitation is drawn as a page's own card where nothing is behind it**, which is the link's page and the login page. On Home it stays a dialog over the list, and Home behind it shows where the person was.

### Pages and links

- **DI13. A page is a path, and a query flag never stands for a page.** It may open a dialog over one, and the page you came from still shows behind it. `?profile`, `?about`, `?app`, `?transcript` and an account page's `?create` all follow this today. A query may also carry a value, such as `return_to` or the open tab.
- **DI14. One typed list declares every page on the platform host, and Mesh owns it.** Mesh's router serves those pages, and Studio's code already imports from Mesh.
  - **What an entry looks like:** `signup: '/auth/signup'`.
  - **Who reads it:** the Worker's routes, the dev server's, and the table that gives each page its screen. A page with no screen does not compile.
  - **Links:** the functions that spell a link take a declared page and a declared dialog, not any string. `platformUrl('signup')` compiles, and `platformUrl('/auth/login?create')` does not.
  - **Pages on an account's or app's host** are Nebula's, the waiting page among them. Nebula declares those in the same form, and the same functions take them.
  - **It is built first,** so that the new pages are added through it and the old ones leave through it.

### Claims to check

- **C1.** Nothing but signup and its tests needs `claim-universe`. The Star's claim has a route and a Registry method of its own.
- **C2.** Step 2 of DI5 clears whatever a mesh node held, so a name left there before it would be lost. It runs only on a founding membership's first acceptance, so a second submit never clears a live account.
- **C3.** No stored shape changes in the Registry. A link's `returnTo` holds a URL on one of our own hosts, checked by the server, so it can hold the signup page's.
- **C4.** A persona's session cannot be traded for a ticket, because its stored record names who opened it, and the route refuses a record that does. Its cookie's name proves nothing, since a client that is not a browser can send any name.
- **C5.** Asking an app whether it has something to show reveals nothing new. Anyone can load the same page and read "Nothing is built here yet".
- **C7.** An account's host answers as soon as the account exists, because the certificate for `*.lumenize.dev` already covers it.
- **C8.** From the account's host, a founder's token holds dominion over the account and over every app beneath it. So the waiting page needs no new route to save anything.
- **C6.** A signup whose answer was lost is safe to send again. DI18 says what the person sees.

## Constraints

- **ADR-022.** No page on the platform host gets an access token (DI5), and the waiting page is on the account's host (DI15).
- **ADR-023.** Our own code calls a mesh node for an operation no client may call through `@rawRpc()`. Leaving the two names with the account's mesh node is one, beside the clearing and the certificate order that acceptance already makes.
- **ADR-016.** A signup has no acting token, so its record names the email the ticket proved and the membership it opened. Each name's record holds the full claims of the person who typed it, because their own token writes it.
- **ADR-018.** Names, descriptions, pictures and whether an app has a build stay out of the Registry.
- **ADR-017 and `ui-routing.md`.** `view-state.ts` stays the one reader and writer of the URL.
- **ADR-012 and `docs/vision/auth.md` § *Profiles*.** Every membership that confers authority is an accepted one, and DI4 keeps that. Both describe the act as an Accept clicked behind a consent screen, which DI4 is not. D20 holds the words that replace them.
- **ADR-021.** It says a new account's wait runs on the platform host. DI15 moves it to the account's, so that sentence is corrected when this is built.
- **`check-ui-copy.mjs`** keeps Universe, Galaxy, Star and scope out of what a user reads.

## Beyond this task

- ⚠️ Design consideration: an app's own signup for its tenants (row RM267 of [roadmap-backlog.md](roadmap-backlog.md)) can take the same shape, which is email first, then one page with a ticket.
- ⚠️ Design consideration: an adopter of Mesh may set other labels than Account, App and Tenant ([roadmap-mesh-1-alpha.md](roadmap-mesh-1-alpha.md)). DI8's explanations then change with the labels, so they belong beside each other in the code.
- ⚠️ Design consideration: nobody can leave an app they were invited to, or be removed from one (row RM423 of [roadmap-backlog.md](roadmap-backlog.md)). Home would be where a person does it.

## Open questions

None are open. The answered ones are in the Decisions table, each marked with the question it settled.

## Decisions

| ID | Decision | Rejected alternative — why |
|---|---|---|
| D1 | **Keep Account, App and Tenant in what a user reads, and explain each** (Larry, 2026-12-28). | "Organization" for an account: a Star has an orgTree, so the word would mean two things. Teaching Universe, Galaxy and Star: a second set of names for the same three things. |
| D2 | **One page after the link collects the names and addresses together** (Larry, 2026-12-28). The optional parts are on the waiting page (D13). It replaces the choice made in [archive/nebula-accounts-and-apps-have-names.md](archive/nebula-accounts-and-apps-have-names.md), its D9, D26 and D27. | Each name asked on its own scope's page: more forms before the chat. An address asked without its name beside it: seeing the two together is what shows how they differ. |
| D3 | **The name comes first and the address is generated from it, still editable** (Larry, 2026-12-28). | The address first, with the name later: a person cannot tell which of the two "name" means. |
| D4 | **Signup asks for an email alone before the link, and `claim-universe` goes** (Claude, 2026-12-28, from Larry's yes to the one page). | Keeping it beside the ticket: two ways to sign up, and a stranger could still hold an address with an email that is not theirs. |
| D5 | **The waiting page saves the names with the person's own token, and the account's mesh node holds them until it does** (Claude, 2026-12-28). | The server writing them: no server code may write as a person, and a record naming the app itself would not say who typed the name. The browser carrying them in a URL: ADR-017 keeps unsaved work out of one. |
| D6 | **We do not steer away someone building an app only for themselves. Pricing does that** (Larry, 2026-12-28). An enterprise account would simply allow it. A solopreneur's would need a minimum top-up of its wallet, at least $5 whenever it falls to about $1. No billing exists today, so nothing here builds it. | A line at signup suggesting another tool: internal tools are how most people inside companies start (`docs/vision/enterprise.md`), and the same app can take on customers later without a rebuild. |
| D7 | **Home is at `/home`, and always shows Home** (Larry, 2026-12-28). | `/?choose`: it names one thing Home does, and Home is expected to do more. |
| D8 | **No Vue Router. We improve the pattern we have** (Larry, 2026-12-28). | Adopting it: a dependency for a few pages, which the typed list covers. |
| D9 | **The signup page is `/auth/signup`** (Claude, 2026-12-28). | `/auth/login?create`: a page of its own hidden behind a flag. `/auth/create`: it does not say what is created. |
| D10 | **"Build your own app" is for people invited to build, and app users get something subtler** (Larry, 2026-12-28). | The button for everyone: a tenant's user came for that app, not for us. |
| D11 | **An app is asked whether it has something to show, at sign-in and when an invitation is accepted** (Larry, 2026-12-28; was Q4). It is built now. | Always stopping at Home: one more press at every sign-in for anyone with one app, and code taken out now that the fast-follow needs back. Leaving it: the empty page has a way out, but it is still the first thing they see. A column in the Registry kept in step with each build: a copy that can go stale, on the one Durable Object that does not scale (ADR-018). |
| D12 | **The picture of an account or app is labelled "Logo or icon"** (Larry, 2026-12-28, for the account; Claude, for the app). | "Picture" for all three: it reads as a photo of a person. |
| D13 | **The optional parts are filled in during the wait** (Larry, 2026-12-28; was Q1). DI15 and DI16 have the page. | Everything on the signup form, then a count of seconds: a longer form, and minutes with nothing to do. Landing on the account's page: an extra stop, and the same wait when they open the app. |
| D14 | **The waiting page is on the account's host, and every new app uses it** (Claude, 2026-12-28). | On the platform host: a page there has no token, so each part would need a new route to save it. For signup alone: "+ App" has the same wait, and would keep the spinner. |
| D15 | **The waiting page offers what is still empty** (Claude, 2026-12-28). | One list after signup and another after "+ App": the URL is the same for both, so a page loaded again could not tell which to show. |
| D16 | **Someone signed in starts another account with the email they are using, or picks "Use a different email"** (Larry, 2026-12-28; was Q2). It is built now and not left for later. | Everyone giving an email again: one more email for each account. Taking the session on the signup route itself: a route answers one credential (`security.md`), and it would need a rule for which proof wins. |
| D17 | **A signup link opens straight onto the form** (Larry, 2026-12-28; was Q3). | Keeping the "Continue as" button first: it leads only to the form, so there is nothing yet to confirm or to back out of. |
| D18 | **"I didn't ask for this" is on the form and in the email, and we log each report** (Larry, 2026-12-28). | Relying on "you can safely ignore this email": we would never learn that someone is doing it. Keeping the network address each request came from, to say who did it: data about everyone who signs in, for a problem no report has shown yet. |
| D19 | **The typed list of pages is the first step of this build, and Mesh owns it** (Larry, 2026-12-28; was Q5). | After the first invite: this build adds and removes pages, so it would edit the old lists and a later one would redo that. Nebula owning it: Mesh's router serves the pages, and Mesh cannot import from Nebula. |
| D20 | **Submitting the form that founds an account is an acceptance, and the standing docs say so in the words below** (Larry, 2026-12-28; was Q6). | Keeping the consent screen after the form: the person would confirm what they just typed. |
| D21 | **The pages say the words in DI8, DI15 and DI24** (Larry, 2026-12-28; was Q7). They are easy to change once they are on a page. | A tenant as "one customer's private copy of this app": it suggests that each customer gets a separate app. An account named for "the company": many people who sign up have none. |

**The words D20 approves.** The build applies them in the step that adds the form, so that the docs never describe code that is not there.

- **ADR-012,** in place of the sentence that begins "The mailbox is proved by an emailed link":

  > The mailbox is proved by an emailed link or the cookie one placed. The act is one the person takes knowing which membership it opens, such as an Accept clicked behind a consent screen, or submitting the form that founds an account. Every such act goes through the same Registry method.

- **`docs/vision/auth.md` § *Profiles*,** in place of the sentence that begins "A person's membership is taken up only by":

  > A person's membership is taken up only by an act of their own that shows them which membership it opens: an Accept they click behind a consent screen, on the emailed link's page or on Home, or submitting the form that founds their account.

- **The sentence after it there,** which says how each page proves the mailbox, gains the signup form and its ticket.
- **`.claude/rules/security.md`** counts the ways a membership is accepted, where it describes the Worker's mail handler. That count gains the signup form.
