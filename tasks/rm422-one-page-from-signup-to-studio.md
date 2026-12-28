# One page takes a new person from their emailed link into Studio

**Status:** Pass 1, reviewed twice (2026-12-28), and every question raised is answered. It is ready for Larry's read. This is row RM422 of [roadmap-pre-alpha.md](roadmap-pre-alpha.md). It comes before the first invite, since every invited user signs up through these pages. No phases are written yet.

## Conventions

The items here have IDs others can cite. `G` is a goal, and `B` is something in today's code that stands in the way. `DI` is an item of design intent, and `C` is a claim a reviewer can check. `Q` is an open question, and `D` is a decision. Each is numbered in the order it was raised and never reused, so "D7" is the seventh decision made, wherever its row sits.

A few words are kept apart throughout. A **name** is the friendly one, "Northwind Traders". An **address** is what the host spells, `northwind-traders` in `northwind-traders.lumenize.dev`, and the code calls it a slug. An **email** is Robin's mailbox. An app's **Studio host** is `crm.northwind-traders.lumenize.dev`, where it is built. The app itself runs on the hosts beneath that one, such as `dev.crm.northwind-traders.lumenize.dev`.

## Objective

**A person who has never used Lumenize gives an email address, opens the link, fills in one page, and is in Studio.** <!-- I probably would have worded this and the title and filename to be something a bit more generic like "rework the flows for improved UX, especially for usage after the second app or account." because it does more than this, right? -->

*When they sign up for a new account (aka Universe):*

- **G1. An email address is all we ask before the link.** Today the form behind "Create a new account" asks for two addresses as well, before the person has seen what either is for.
- **G2. The page after the link asks for what we need, once.** Robin fills in a nickname, and a name and address for the account and the first app. Today a new person gives an email and two addresses on one form and confirms them on the page the link opens. Two more pages then ask for the account's name and the app's, all before the chat.
- **G3. The name comes first, and the address follows from it.** Robin types "Northwind Traders" and the address fills in as `northwind-traders`, with the whole host shown beneath. Robin may still edit it. Today signup asks for addresses alone, and the names come on later pages.
- **G4. Account, App and Tenant are explained where each one first matters.** Signup explains an account and an app beside the fields for them <!-- Sometimes you need to explain things that are not even on the screen to answer questions before they are asked. The difference between an account and a tenant is a distinction that people may wonder about when first signing up for an account -->. App settings explains a tenant beside the list of them. Today none is explained anywhere.
- **G10. The wait for a new app's Studio host is a chance to dress it up.** While `crm.northwind-traders.lumenize.dev` is set up, Robin waits at `northwind-traders.lumenize.dev/setup/crm`, **the waiting page**, and can add a logo and a description. Robin can also leave them, and Studio opens by itself. Today the wait is a spinner and a count of seconds.
- **G5. Someone already signed in can start another account without a second email.** Larry presses the plus on Home and gets the same page, with his email at the top and "Use a different email" beneath it. Either way he stays signed in everywhere else. Today he is asked to sign in again and mailed another link.
- **G11. Someone who never asked for our email can tell us.** A stranger types Robin's email into the signup page. Robin presses "I didn't ask for this", in the email or at the top of the form, and we see it in our logs. Today the email says to ignore it, so nobody ever hears.

*On Home:*

- **G6. We never choose an empty page for someone, when they sign in or when they accept an invitation.** Austen's one membership is an app's `.dev` workspace, and she stays on Home until something is built there. Today every sign-in sends her to a page that says "Nothing is built here yet".
- **G7. Someone invited to help build an app is offered their own.** Austen, invited into Jennifer's app, sees "Build your own app". Someone invited only to use an app sees a small "Built with Lumenize" link instead. <!-- Should this come later in two senses: (1) built later, and (2) not until after they've been working in the Studio they were invited to. -->
- **G8. An invitation is a page of its own when there is nothing behind it.** Today it is a dialog over an empty page.

*In the code:*

- **G9. Every page is declared once, and a link to a page nobody declared fails a check.** The compiler refuses one written in code, and `audit:urls` refuses one written as text in a template. Neither would have let `/auth/login?create` in.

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

- **RM50, the wipe, in [roadmap-pre-alpha.md](roadmap-pre-alpha.md)** follows this, as it follows every row there that is built. Two stored shapes in the Registry change here (C3).
- **[tweaks-from-driving.md](tweaks-from-driving.md) T2** is partly built here: the "Built with Lumenize" link on Home (DI11) and the page behind it (DI24). Two parts stay T2's. One is moving "Lumenize Studio" to a footnote in the avatar menu, and the other is any longer page.
- **[tweaks-from-driving.md](tweaks-from-driving.md) T5** shows an account's or app's picture as the browser tab's icon. It reads the pictures the waiting page collects.
- **RM270, in [roadmap-backlog.md](roadmap-backlog.md)** is built here. A new app's host can answer once and then fail on the next connection, and a browser shows an error with no way past it. DI16 has the rule, and `HostWait` follows it too.
- **RM269, in the same file,** is built here for both waits: one with no end says so (DI19).
- **RM272, in the same file,** would ask during the wait what the app should do, and open Studio's chat with the answer. It stays open, and the waiting page is now its place.
- **RM278, in the same file,** would let one person hold several emails. Until then a different email is a different person to us, with a Profile of its own, and Home shows the two as separate groups.
- **RM199, in the same file,** holds where Home sends each kind of person. DI10 and DI11 settle parts of it, so its text is corrected when this is built.
- **RM39, in [roadmap-mesh-1-alpha.md](roadmap-mesh-1-alpha.md),** lets an adopter of Mesh serve its own pages at these addresses. It can start from DI14's list.
- **RM300, in [roadmap-backlog.md](roadmap-backlog.md),** says a claim made without a token records nothing. This removes one of its two cases, `claim-universe`, and leaves `claim-star`.
- **RM13, in the same file,** says a founder always passes a card that asks for a nickname. That stops being true, and DI5 says what asks instead.
- **RM273, in the same file,** is closed here. It is a wrong refusal from `#isUniverseAccepted`, which exists only to spot an account whose founder has not accepted. No such account can exist once `claim-universe` is gone.
- **RM123, in the same file,** asks for a real browser to submit the signup form with its cookie. That form becomes the only way in, so the Chromium half is built here. The Safari half waits on RM121.
- **RM419, in the same file,** lists dialogs that have no name for a screen reader. This changes two of them, `ConsentModal.vue` and `AppSettings.vue`, and moves both onto `Modal`.
- **RM283, RM284 and RM307, in the same file,** are the defences against abuse of these forms. A few reports from DI23 are the trigger for them, and RM284 and RM307 gain that trigger when this is built.
- **Text this makes stale,** corrected by the build that removes `claim-universe`: rows RM267, RM283 and RM303, `on-hold/turnstile-on-in-prod.md`, and the account of the first invites in [roadmap-pre-alpha.md](roadmap-pre-alpha.md). So are `docs/vision/auth.md`, ADR-016 § *In scope today*, `.claude/rules/raw-comm.md` and `website/docs/nebula/auth-flows.md`.
- **RM4 and RM5, in [rm4-rm5-rm321-a-tenant-star-runs-the-published-app.md](rm4-rm5-rm321-a-tenant-star-runs-the-published-app.md),** give a tenant's own copy of an app something to show. Until then a tenant's host always answers no to DI10's question, and once that build serves the app there, the answer becomes yes by itself.

## Current state

Each part that exists, and what becomes of it:

- **`/home` and `/`: carried over.** `/home` always shows Home, and `/` is where a login lands. Built on 2026-12-28 and not yet committed.
- **The avatar menu on the pages that had no way out, such as an app with no build: carried over.** It is built, on the test site, and not yet committed.
- **`uploadPicture`, `saveAbout` and the profile save in `App.vue`: carried over.** An account's page already saves a picture, the account's own name, logo and description, and the person's Profile.
- **`nameNewApp`: adapted.** It writes `{ name }` as an app's whole `_About`, so a logo saved with it would erase the name. It becomes a write that starts from what is stored.
- **`claimUniverseWithTicket`: adapted.** It answers yes to anyone whose email holds any membership at the address, an invited one included. DI18 narrows that to an account the email founded.
- **`/auth/magic-link`, the page an emailed link opens: carried over** for sign-in links and invitations. A sign-in link keeps its "Continue as robin@example.com" button, the one confirmation before it signs anyone in. A signup link opens the signup page and never this one (DI22).
- **`defaultMagicLinkHtml` in `auth-email-sender.ts`: adapted.** Its one text says "Sign in to Lumenize" to everyone, new people included. So do its subject, and the message shown when the mail cannot be sent. A signup link gets its own words for all three, and both emails gain the line of DI23.
- **`slugFromName`: carried over.** The Create an app dialog uses it, and stops rewriting the address once the person edits it. Signup gains the same behaviour.
- **The signup ticket: adapted.** A link opened by an email with no membership issues a short-lived cookie, and `POST /auth/signup` spends it. It becomes the only way a new person signs up. After a signup it stays until its hour is up, remembering the account it made (DI18).
- **`#convergePendingClaims` and `#isUniverseAccepted` in `auth-registry.ts`: left behind.** The first retires an email's other unaccepted accounts, and it looks only for ones that `claim-universe` sent a link for. The second tells such a claim from an account. The Star's half of `#pendingFounderRefusal` stays, since `claim-star` still leaves a founder pending.
- **`SignupScreen.vue` and `AddressFields.vue`: adapted** into the one page.
- **`POST /auth/claim-universe` and the "Create a new account" half of `LoginScreen.vue`: left behind.** Tests and harness scenarios that claim through it move to the ticket.
- **The `?about` form: adapted.** It still edits a name, picture and description. It still opens by itself when a name is missing, which becomes the repair for a failed write (DI5) and not a step of signup.
- **`ConsentModal.vue`: adapted.** Its invitation half stays, drawn as DI12 says. Its "I started this signup" half stays for two others: `POST /auth/claim-star`, which still takes a stranger's word for an email, and the superuser's first sign-in.
- **`HostWait.vue`: adapted** into the waiting page of DI15. It also stays, for a person who has no dominion over the account. That is anyone invited to the app alone. Both waits share one function, so both follow DI16's rule for when a host is ready and DI19's ten minutes.

## Design intent

### The signup page

- **DI1. `/auth/signup` is one page that shows one of two things.** With no proof of who is there, it explains what Lumenize is for and asks for an email address. With proof, it is the form in DI3. The page asks the server which, and the server answers with the email, any nickname already on file, and any account that email already founded. When there is one, the page says so above the form: "You already have northwind-traders.lumenize.dev", with a link to it.
- **DI24. With no proof, the page says this:**
  - **Heading:** "Build the app you wish existed"
  - **Below it:** "You just need a good idea. No coding or tech experience required. Describe what you want, and Lumenize builds it with you, with security built in."
  - **Under the email field:** "Use an email you'll keep. If it's an employer's and you leave, you could lose access to what you build. You can invite your work address later."
- **DI2. The proof is a signup ticket, and nothing else.** A ticket is a cookie that proves one email. It can found a new account, and it never opens one that already exists. A person gets one:
  - **From a signup link,** the one the signup page emails. It gives a ticket even when the email already has memberships, and it signs nobody in. Suppose larry@ and larry2@ both belong to `acme`. Signing larry2@ in would make larry@'s open tabs act as larry2@ (row RM301 of [roadmap-backlog.md](roadmap-backlog.md)).
  - **From a session.** Someone already signed in trades that session for a ticket, through a route of its own. The request names the membership, as Home's Accept does. The answer names the email it proved. A membership not yet accepted will do, since its cookie also came from a link to that mailbox.
  - **From a sign-in link, when the email has no membership.** A new person may type their email on the login page. They press "Continue as robin@example.com" and land on the form. The press uses that link up.
- **DI25. A link does only what its email said.** Each stored link says which kind it is, and "signup" becomes a kind of its own. The ticket route refuses every other kind, and the sign-in route refuses a signup link. So a forwarded signup email never opens an account someone already has.
- **DI21. The form always shows whose account it will be, and founds it for no one else.** The email is at the top, with a "Use a different email" link beneath it.
  - **The last thing the person did decides which email.** "New account", "Build your own app" and "Built with Lumenize" on Home each trade the session for a new ticket as they are pressed, and it replaces any ticket already there. Opening a signup link does the same.
  - **The page itself reads the ticket first.** With no ticket and one email signed in, it trades that session at once. With several, it lists them, and the person picks one.
  - **"Use a different email"** drops the ticket and goes back to the email field, with any signed-in emails listed above it. Nobody is logged out, and no open tab changes.
  - **The form sends the email it shows,** and the server refuses if the ticket is for another. Without that, a second link opened in another tab would switch whose account the first tab founds.
  - **An email with no account of its own yet:** the form shows DI24's three lines above it. Someone who follows "Built with Lumenize" is already signed in, often with a work address, and may never have been told what Lumenize is.
- **DI22. A signup link opens straight onto the form.** Robin's is `/auth/signup?token=…`.
  - **What opening it does:** the page drops the token from the address bar, trades it for a ticket and shows the form. The trade writes only the ticket. The email counts as proved when the account is made.
  - **What confirms:** "Create account" at the bottom. No account exists before it.
  - **How long it works:** thirty minutes, or until an account is made with that email or someone reports it. Opening it does not use it up, because some mail systems open a link to check it.
  - **Loading the page again** works, because the ticket is in a cookie.
- **DI26. A link that no longer works says what to do instead.** An expired, used or cancelled signup link opens the signup page at the email field. It says "This link no longer works. If you already signed up, sign in." Someone still signed in sees a link to their account in its place. That is Robin, going back to the welcome email the next day.
- **DI3. The form has a part for the person, the account and the app, and each says what it is for.**

| Part | Asked on this page | Offered during the wait (DI15) |
|---|---|---|
| **You** | Nickname | Full name, picture |
| **Your account** | Name, address | Logo or icon, description |
| **Your first app** | Name, address | Logo or icon, description |

Everything on the page is required, so nothing on it needs marking. Each address shows its whole host, and says it cannot be changed later. An address someone already holds is refused on submit, beside its own field, with everything else kept. The page shows the data-use notice, as the confirmation does today.

- **DI4. Submitting is the acceptance.** The person opened their own mail and wrote every line of the form, so nothing asks them to confirm it again. The server takes the membership up through `acceptMembership`, the one Registry method every acceptance uses, with the ticket as its credential.
- **DI5. The names are saved with the person's own token, and the server holds them until then.** A name's record says who typed it, so only Robin's token may write one, and the signup page has none. The form sends the names with the addresses, and the server works in this order:
  1. It writes the account, the app and the membership in the Registry, and accepts the membership, all in one call. The same call cancels the email's unused signup links and its other tickets.
  2. It signs Robin in at the new account.
  3. It clears the new account's and app's mesh nodes, as a claim's acceptance does today. That first call also places them near Robin.
  4. It orders the app's certificate.
  5. It writes the nickname into Robin's Profile, and leaves each name with the mesh node it names, the account's or the app's.
  6. It sends Robin to the waiting page, which saves both names before anything else.

  Every page that would ask for a missing name first looks for a held one: the waiting page, the account's page and Studio. So closing the tab loses nothing, and nobody types a name twice. A mesh node gives a held name only to the person who typed it, and drops it once that name has been saved by anyone.

  What a failure leaves:
  - **Anything after step 1:** pressing "Create account" again finishes everything but the clearing, as a repeated acceptance does today (DI18).
  - **The certificate was never ordered:** the wait ends at DI19's message, and our logs already hold the error.
  - **A name was never held:** the account's page or Studio asks for it, as each does today.
  - **The nickname was not saved:** the waiting page asks for it.
- **DI6. The ticket lasts an hour.** It lasts fifteen minutes today, and the form now asks for more. Logging out ends it at once, and "Log out everywhere" ends every ticket for that email. So the next person at a shared computer finds nothing.

- **DI18. Every refusal leaves the form filled in and says what to do next.**
  - **Someone else holds the address:** it says so beside that field. An invited member of an account counts as someone else here.
  - **The address cannot be used:** it says why beside that field.
  - **The same ticket already made this account:** this is a second press, when the first one's answer was lost. It carries on from step 2 of DI5, so Robin is signed in and goes to the waiting page. The clearing in step 3 is skipped.
  - **The email founded this account with another ticket:** "You already have this account", with a link to it. It signs nobody in, so a ticket never opens a live account.
  - **The ticket is for another email than the form shows:** "This page was for robin@example.com, and you've since opened a link for another email." It offers both.
  - **The ticket has expired:** "Your account may already exist. Sign in to check, or ask for a new link."
  - **The person has as many apps as one person may own:** it says so before anything is written.
- **DI20. Signing in and signing up link to each other.** The login page says "New here? Sign up", and the signup page says "Already signed up? Sign in". `/` with nobody signed in still leads to the login page.
- **DI23. "I didn't ask for this" cancels the link and tells us.** It is in two places, and both open one page, `/auth/report`, which holds a single button. So a mail system that opens links reports nothing, and a stray press on the form costs nothing.
  - **In the email,** where today's line becomes "If you didn't ask for this, you can ignore it, or tell us." Signup and sign-in emails both carry it. An invitation does not, because a signed-in person sent it and we already have their claims on record.
  - **At the top of the form,** beside the email, while the page still holds the link it was opened with. After a reload only the email has it.

  What the button does:
  - **It cancels** every unused signup and sign-in link and every ticket for that email, and leaves invitations alone.
  - **It logs** the email, when the link was asked for, and whether it was unused, used or expired. The line is at error level, so it shows in Workers Issues beside our other errors. Each link logs once.
  - **It says:** "That link no longer works, and nobody can use it to get into Lumenize as you. If you did want an account, sign up here."

  A report works for a week, though the link signs nobody in after thirty minutes. Someone who never asked for an email often reads it the next morning.

### The waiting page

- **DI15. A new app has a page to wait on, at its account's host.** Robin's is `northwind-traders.lumenize.dev/setup/crm`. That host answers at once, and a page there can save what Robin adds (C8). It opens with: "We're setting up your app's workspace, which takes about three minutes. While you wait, you can add a logo or icon and a description. Studio opens by itself when it's ready."
  - **It offers whatever is still empty and this person may write:** the app's parts first, then the account's, then their own full name and picture. So a page loaded again offers what is left, and someone's second account does not ask for a picture already on file.
  - **Everything that opens an app uses it,** whenever the app's Studio host does not answer yet and the person has dominion over the account. Home can tell that from their memberships. "+ App", an app's row on the account's page and Home all send them here. Someone invited to the app alone has no session at the account's host, so they keep the plain wait where they are.
- **DI16. The page never takes someone away from what they are typing.** The app is ready once its Studio host has answered several times in a row (RM270). What happens then depends on what they have done:
  - **Nothing typed or chosen, or all of it saved:** Studio opens by itself.
  - **Something unsaved:** the page says "Your app is ready", and offers "Save and open Studio" and "Open Studio without saving". A picture still uploading counts as unsaved.
- **DI17. Skipping it costs nothing.** The page says where each part is found later. The app's are in Studio's avatar menu, the account's are in the menu on the account's page, and the person's are under Profile in both. Loading the page again once the app is ready saves any held name and opens Studio.
- **DI19. The page has an answer when something is wrong.**
  - **No such app,** or one since deleted: it says so, and links to the account's page.
  - **A save fails:** it says so beside that part, or at the top for a held name, keeps what was typed, and Studio does not open by itself.
  - **The wait passes ten minutes:** it says the setup has gone wrong and how to reach us, in place of counting on. It keeps checking, and what was typed can still be saved. If the host answers late, DI16 applies, except that Studio waits for a press.

### The words

- **DI7. "Account" always means the thing that holds apps.** For the login we say "sign in" and "sign up". "Could not load your accounts" changes. So does the invitation's "I want to join this account", which someone invited to an app reads today. The build reads every "account" on these pages for the same mistake.
- **DI8. The explanations are these, each beside the fields it explains:**
  - **Account:** "Your account holds everything you build. Name it after your business or team, or after yourself if it's just you."
  - **App:** "An app is one thing you build. You can add more later."
  - **Tenant:** "A tenant is one customer, team or household that uses your app. Each has its own private data."
- **DI9. An account's or app's picture is labelled "Logo or icon", and a person's is labelled "Picture".** The `?about` form uses the same labels.

### Home

- **DI10. Before we send someone to an app, we ask it whether it has something to show.** A `.dev` workspace says yes once a build has landed, and a tenant's host once the app is published there. Studio and an account's page always have content, so neither is asked.
  - **When we ask:** whenever Home opens, for each workspace or tenant the person is a member of, and when an invitation to one is accepted. A person who presses a row, or signs in from the app's own address, chose that page and goes there.
  - **On a yes:** `/` goes straight in when that is their one place to go, and so does an accepted invitation.
  - **On a no:** they are on Home, and the row says "Nothing is built here yet" or "This app isn't published yet", then "You'll go straight in once there is something to see."
  - **On no answer within a few seconds:** they are on Home, and the row says "We couldn't check this app just now". It can still be pressed.
  - **How:** Home sends `HEAD /` to the app's host and reads the status, which is already 200 for an app and 404 for either empty page. The host adds the header that lets a page on the platform host read it, and no other site.
- **DI11. Home makes one offer, from every membership the person has accepted.** With several emails signed in, the first of these that fits any of them wins. Someone who has accepted none yet, or has none left, sees "New account".
  - **A membership at an app or an account**, by invitation, shows "Build your own app". Someone who already has an account of their own sees "New account" in its place.
  - **Memberships at tenants or `.dev` workspaces alone** show the small "Built with Lumenize" link, at the bottom of Home. It opens the signup page.
- **DI27. An invitation this browser cannot accept says "Sign in to accept".** Austen skips Jennifer's email and signs up on their own. A signup link signs nobody in elsewhere, so their browser holds no session for Jennifer's app, and today's Accept would fail. The button goes through the login page, as "Sign in again" does on other rows.
- **DI12. An invitation is drawn as a page's own card where nothing is behind it**, which is the link's page and the login page. On Home it stays a dialog over the list, and Home behind it shows where the person was. Everywhere it names the email it was sent to: "Jennifer (supplied by the sender) invited robin@example.com". The words in brackets are there today and stay, since whoever sends an invitation can type any name. A coach with two emails can then tell which one is joining.

### Pages and links

- **DI13. A page is a path, and a query flag never stands for a page.** It may open a dialog over one, and the page you came from still shows behind it. `?profile`, `?about`, `?app`, `?transcript` and an account page's `?create` all follow this today. A query may also carry a value, such as `return_to` or the open tab.
- **DI14. One typed list declares every page on the platform host, and Mesh owns it.** Mesh's router serves those pages, and Studio's code already imports from Mesh.
  - **What an entry looks like:** `signup: '/auth/signup'`. One whose path holds a value is a function of it, as the waiting page's is of the app's address.
  - **Who reads it:** the Worker's routes, the dev server's, and the table that gives each page its screen. A page with no screen does not compile.
  - **Links:** the functions that spell a link take a declared page and a declared dialog, not any string. `platformUrl('signup')` compiles, and `platformUrl('/auth/login?create')` does not. The compiler cannot see a path written as text in a template or in the Worker's own HTML, so those use the functions too, and `audit:urls` fails on one that does not.
  - **Pages on an account's or app's host** are Nebula's, the waiting page among them. Nebula declares those in the same form, and the same functions take them.
  - **It is built first,** so that the new pages are added through it and the old ones leave through it.

### Claims to check

- **C1.** Nothing but signup and its tests needs `claim-universe`. The Star's claim has a route and a Registry method of its own. Most harness scenarios sign up through one shared login helper, which is the piece to move first.
- **C2.** Step 3 of DI5 clears whatever a mesh node held, so a name left there before it would be lost. It runs only on a founding membership's first acceptance, so a second submit never clears a live account.
- **C3.** Two stored shapes change in the Registry. A link's `purpose` gains `signup`, and a ticket remembers the account it made. An expired link's row is kept for a week, for reporting alone. RM50's wipe follows this row, so neither change needs a migration of real data.
- **C4.** A persona's session cannot be traded for a ticket, because its stored record names who opened it, and the route refuses a record that does. Its cookie's name proves nothing, since a client that is not a browser can send any name.
- **C5.** Asking an app whether it has something to show reveals nothing new. Anyone can load the same page and read "Nothing is built here yet".
- **C7.** An account's host answers as soon as the account exists, because the certificate for `*.lumenize.dev` already covers it.
- **C8.** From the account's host, someone with dominion over the account also has it over every app beneath it. So the waiting page saves everything through calls that exist, except for the held names. Reading one is a new call on the account's and the app's mesh nodes.
- **C6.** A signup whose answer was lost is safe to send again, because the ticket outlives it and remembers what it made. DI18 says what the person sees.

## Constraints

- **ADR-022.** No page on the platform host gets an access token (DI5), and the waiting page is on the account's host (DI15).
- **ADR-023.** Our own code calls a mesh node for an operation no client may call through `@rawRpc()`. Leaving each name with its own mesh node is one, beside the clearing and the certificate order that acceptance already makes.
- **ADR-016.** A signup has no acting token, so its record names the email the ticket proved and the membership it opened. Each name's record holds the full claims of the person who typed it, because their own token writes it.
- **ADR-018.** A link's row lives for a week at most and a ticket's for an hour, so neither table grows without end. Names, descriptions, pictures and whether an app has a build stay out of the Registry.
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
| D5 | **The names are saved with the person's own token, and each mesh node holds its own name until then** (Claude, 2026-12-28). | The server writing them: no server code may write as a person, and a record naming the app itself would not say who typed the name. The browser carrying them in a URL: ADR-017 keeps unsaved work out of one. The account's mesh node holding both: Studio could not take the app's name from it, and would ask again. |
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
| D22 | **A ticket founds an account and never opens an existing one** (Claude, 2026-12-28, from the second review). | Letting an email's owner back in with any ticket: a forwarded signup email, or a shared computer, would then open a live account for thirty days. |
| D23 | **A report works for a week and a link for thirty minutes** (Claude, 2026-12-28). | One lifetime for both: most people who never asked for the email would press the button and be told the link is unknown. |

**The words D20 approves.** The build applies them in the step that adds the form, so that the docs never describe code that is not there.

- **ADR-012,** in place of the sentence that begins "The mailbox is proved by an emailed link":

  > The mailbox is proved by an emailed link or the cookie one placed. The act is one the person takes knowing which membership it opens, such as an Accept clicked behind a consent screen, or submitting the form that founds an account. Every such act goes through the same Registry method.

- **`docs/vision/auth.md` § *Profiles*,** in place of the sentence that begins "A person's membership is taken up only by":

  > A person's membership is taken up only by an act of their own that shows them which membership it opens: an Accept they click behind a consent screen, on the emailed link's page or on Home, or submitting the form that founds their account.

- **The sentence there that begins "The link's page is authenticated by the link"** gains the signup form and its ticket.
- **`.claude/rules/security.md`** counts the ways a membership is accepted, where it describes the Worker's mail handler. That count gains the signup form.
