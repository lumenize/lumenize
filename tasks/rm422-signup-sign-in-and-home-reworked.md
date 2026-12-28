# Signing up, signing in and Home are reworked, for a first app and the ones after it

**Status:** Larry has read the design, and the phases are written (2026-12-28). Its second-stage review is next. One question is open, Q8, and it holds up one string in phase 2. This is row RM422 of [roadmap-pre-alpha.md](roadmap-pre-alpha.md). It comes before the first invite, since every invited user signs up through these pages.

## Conventions

The items here have IDs others can cite. `G` is a goal, and `B` is something in today's code that stands in the way. `DI` is an item of design intent, and `C` is a claim a reviewer can check. `Q` is an open question, and `D` is a decision. Each is numbered in the order it was raised and never reused, so "D7" is the seventh decision made, wherever its row sits.

A few words are kept apart throughout. A **name** is the friendly one, "Northwind Traders". An **address** is what the host spells, `northwind-traders` in `northwind-traders.lumenize.dev`, and the code calls it a slug. An **email** is Robin's mailbox. An app's **Studio host** is `crm.northwind-traders.lumenize.dev`, where it is built. The app itself runs on the hosts beneath that one, such as `dev.crm.northwind-traders.lumenize.dev`.

## Objective

**A new person gets from their email address to Studio in one page, and someone with several apps, accounts or emails always lands where they meant to.**

*When a person signs up for a new account (aka Universe):*

- **G1. An email address is all we ask before the link.** Today the form behind "Create a new account" asks for two addresses as well, before the person has seen what either is for.
- **G2. The page after the link asks for what we need, once.** Robin fills in a nickname, and a name and address for the account and the first app. Today a new person gives an email and two addresses on one form and confirms them on the page the link opens. Two more pages then ask for the account's name and the app's, all before the chat.
- **G3. The name comes first, and the address follows from it.** Robin types "Northwind Traders" and the address fills in as `northwind-traders`, with the whole host shown beneath. Robin may still edit it. Today signup asks for addresses alone, and the names come on later pages.
- **G4. Account, App and Tenant are all explained at signup.** The form has no field for a tenant, but someone naming their account may wonder whether each of their customers needs one too. App settings explains a tenant again, beside the list of them. Today none is explained anywhere.
- **G10. The wait for a new app's Studio host is a chance to dress it up.** While `crm.northwind-traders.lumenize.dev` is set up, Robin waits at `northwind-traders.lumenize.dev/setup/crm`, **the waiting page**, and can add a logo and a description. Robin can also leave them, and Studio opens by itself. Today the wait is a spinner and a count of seconds.
- **G5. Someone already signed in can start another account without a second email.** Larry presses the plus on Home and gets the same page, with his email at the top and "Use a different email" beneath it. Either way he stays signed in everywhere else. Today he is asked to sign in again and mailed another link.
- **G11. Someone who never asked for our email can tell us.** A stranger types Robin's email into the signup page. Robin presses "I didn't ask for this", in the email or at the top of the form, and we see it in our logs. Today the email says to ignore it, so nobody ever hears.

*On Home:*

- **G6. We never choose an empty page for someone, when they sign in or when they accept an invitation.** Austen's one membership is an app's `.dev` workspace, and she stays on Home until something is built there. Today every sign-in sends her to a page that says "Nothing is built here yet".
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
- **[tweaks-from-driving.md](tweaks-from-driving.md) T2** has its landing page built here (DI24). The "Built with Lumenize" link that leads to it is RM425's.
- **RM425, in [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md),** follows this. It offers an app of their own to people who came for someone else's, once they have been at work in it.
- **[tweaks-from-driving.md](tweaks-from-driving.md) T5** shows an account's or app's picture as the browser tab's icon. It reads the pictures the waiting page collects.
- **RM270, in [roadmap-backlog.md](roadmap-backlog.md)** is built here. A new app's host can answer once and then fail on the next connection, and a browser shows an error with no way past it. DI16 has the rule, and `HostWait` follows it too.
- **RM269, in the same file,** is built here for both waits: one with no end says so (DI19).
- **RM272, in the same file,** would ask during the wait what the app should do, and open Studio's chat with the answer. It stays open, and the waiting page is now its place.
- **RM278, in the same file,** would let one person hold several emails. Until then a different email is a different person to us, with a Profile of its own, and Home shows the two as separate groups.
- **RM199, in the same file,** holds where Home sends each kind of person. DI10 settles part of it, so its text is corrected when this is built.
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
  - **Under the email field:** "Use an email you own."
- **DI2. The proof is a signup ticket, and nothing else.** A ticket is a cookie that proves one email. It can found a new account, and it never opens one that already exists. A person gets one:
  - **From a signup link,** the one the signup page emails. It gives a ticket even when the email already has memberships, and it signs nobody in. Suppose larry@ and larry2@ both belong to `acme`. Signing larry2@ in would make larry@'s open tabs act as larry2@ (row RM301 of [roadmap-backlog.md](roadmap-backlog.md)).
  - **From a session.** Someone already signed in trades that session for a ticket, through a route of its own. The request names the membership, as Home's Accept does. The answer names the email it proved. A membership not yet accepted will do, since its cookie also came from a link to that mailbox.
  - **From a sign-in link, when the email has no membership.** A new person may type their email on the login page. They press "Continue as robin@example.com" and land on the form. The press uses that link up.
- **DI25. A link does only what its email said.** Each stored link says which kind it is, and "signup" becomes a kind of its own. The ticket route refuses every other kind, and the sign-in route refuses a signup link. So a forwarded signup email never opens an account someone already has.
- **DI21. The form always shows whose account it will be, and founds it for no one else.** The email is at the top, with a "Use a different email" link beneath it.
  - **The last thing the person did decides which email.** "New account" on Home trades the session for a new ticket as it is pressed, and that replaces any ticket already there. Opening a signup link does the same.
  - **The page itself reads the ticket first.** With no ticket and one email signed in, it trades that session at once. With several, it lists them, and the person picks one.
  - **"Use a different email"** drops the ticket and goes back to the email field, with any signed-in emails listed above it. Nobody is logged out, and no open tab changes.
  - **The form sends the email it shows,** and the server refuses if the ticket is for another. Without that, a second link opened in another tab would switch whose account the first tab founds.
  - **An email with no account of its own yet:** the form shows DI24's heading and the lines below it. Someone invited to an app is already signed in when they press "New account", often with a work address, and may never have been told what Lumenize is.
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

Beneath the first app, the form says what a tenant is, with nothing to fill in (DI8).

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
  - **The wait passes ten minutes:** it says the setup has gone wrong and how to reach us (Q8), in place of counting on. It keeps checking, and what was typed can still be saved. If the host answers late, DI16 applies, except that Studio waits for a press.

### The words

- **DI7. "Account" always means the thing that holds apps.** For the login we say "sign in" and "sign up". "Could not load your accounts" changes. So does the invitation's "I want to join this account", which someone invited to an app reads today. The build reads every "account" on these pages for the same mistake.
- **DI8. The explanations are these.** Signup shows all three, the first two beside their fields:
  - **Account:** "Your account holds everything you build. Name it after your business or team, or after yourself if it's just you."
  - **App:** "An app is one thing you build. You can add more later."
  - **Tenant:** "A tenant is one customer, team or household that uses your app. Each has its own private data." At signup this begins: "Your customers don't need an account like this one." App settings shows it without that sentence.
- **DI9. An account's or app's picture is labelled "Logo or icon", and a person's is labelled "Picture".** The `?about` form uses the same labels.

### Home

- **DI10. Before we send someone to an app, we ask it whether it has something to show.** A `.dev` workspace says yes once a build has landed, and a tenant's host once the app is published there. Studio and an account's page always have content, so neither is asked.
  - **When we ask:** whenever Home opens, for each workspace or tenant the person is a member of, and when an invitation to one is accepted. A person who presses a row, or signs in from the app's own address, chose that page and goes there.
  - **On a yes:** `/` goes straight in when that is their one place to go, and so does an accepted invitation.
  - **On a no:** they are on Home, and the row says "Nothing is built here yet" or "This app isn't published yet", then "You'll go straight in once there is something to see."
  - **On no answer within a few seconds:** they are on Home, and the row says "We couldn't check this app just now". It can still be pressed.
  - **How:** Home sends `HEAD /` to the app's host and reads the status, which is already 200 for an app and 404 for either empty page. The host adds the header that lets a page on the platform host read it, and no other site.
- **DI11. Home's "New account" link stays as it is, the same for everyone.** Only where it leads changes, to the signup page. RM425 fits the offer to the person.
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
- **C3.** Two stored shapes change in the Registry. A link's `purpose` gains `signup`, and a ticket remembers the account it made. A link also records that it was reported, so that it logs once. An expired link's row is kept for a week, for reporting alone. RM50's wipe follows this row, so neither change needs a migration of real data.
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
- ⚠️ Design consideration: a person in an enterprise will usually make an app inside their company's account, and no account of their own. Nothing today lets an account say "this person may make apps here" without making them its admin. The Registry may need a grant for that. DI24's line about emails says nothing that would be wrong for them.
- ⚠️ Design consideration: someone who loses the email their account hangs on will need a way back in, by showing us that the account is theirs and not their employer's. That is a support matter, and nothing here builds it.
- ⚠️ Design consideration: nobody can leave an app they were invited to, or be removed from one (row RM423 of [roadmap-backlog.md](roadmap-backlog.md)). Home would be where a person does it.

## Open questions

The answered ones are in the Decisions table, each marked with the question it settled.

- **Q8. What address do we give someone whose setup has gone wrong?** DI19 tells them how to reach us, and nothing in the product or the docs names a way today. It gates only the words on the waiting page and the plain wait.
  - **`support@lumenize.dev`,** forwarded to Larry. It matches the address in the person's browser, and can go to someone else later. Recommended.
  - **Larry's own address.** Nothing to set up, but it stays in every page a person has saved.
  - **No address, only "Try again in an hour".** Our logs already hold the error, but the person cannot tell us what they were doing.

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
| D10 | **"Build your own app" is for people invited to build, and app users get something subtler** (Larry, 2026-12-28). RM425 builds it (D24). | The button for everyone: a tenant's user came for that app, not for us. |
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
| D24 | **That offer is built later, and shown only once the person has been at work in the app they were invited to** (Larry's note, 2026-12-28). It is RM425. | Offering it from the first sign-in: they came to help with someone else's app and have not yet seen what Studio does. |

**The words D20 approves.** The build applies them in the step that adds the form, so that the docs never describe code that is not there.

- **ADR-012,** in place of the sentence that begins "The mailbox is proved by an emailed link":

  > The mailbox is proved by an emailed link or the cookie one placed. The act is one the person takes knowing which membership it opens, such as an Accept clicked behind a consent screen, or submitting the form that founds an account. Every such act goes through the same Registry method.

- **`docs/vision/auth.md` § *Profiles*,** in place of the sentence that begins "A person's membership is taken up only by":

  > A person's membership is taken up only by an act of their own that shows them which membership it opens: an Accept they click behind a consent screen, on the emailed link's page or on Home, or submitting the form that founds their account.

- **The sentence there that begins "The link's page is authenticated by the link"** gains the signup form and its ticket.
- **`.claude/rules/security.md`** counts the ways a membership is accepted, where it describes the Worker's mail handler. That count gains the signup form.

## Phases

Each phase ends with its own tests green and a commit. A `/live` scenario is the default tier (`live.md`), and a test in a lane says why it needed no running system.

- **The work this builds on is committed first, as a commit of its own.** `/home` and the avatar menu are in this checkout and not in git (§ *Current state*).
- **"The auth lane" is `packages/mesh/test/auth`,** which runs the real Registry and the real routes. "The page tests" are `apps/nebula/test/frontend`, and "the baseline lane" is `apps/nebula/test/test-apps/baseline`.
- **A lane is right where time has to pass.** The auth lane moves the clock for a ticket's hour and a report's week. No scenario can wait for either.
- **An app's host answers at once on a local stack,** so nothing there waits for a certificate. A scenario makes the wait by failing the page's requests to that host in the browser, which is what a browser meets before the certificate is served. Phase 8 meets the real wait.
- **Each phase runs the scenarios its change touches, and no full sweep.** Phase 8 has the one full local sweep.
- **Each scenario limb has its own mutation check** (`live-scenarios.md`). The mutation notes below name the ones that matter most.
- **No handle from this file ships in source.** Each phase ends with this over the source files it changed, and a look at each hit: `grep -nE '\b(DI|[SDQCBG])([1-9][0-9]*)\b|\bPhase[ -][0-9]+\b|\bChild [0-9]+\b'`.
- **The commands below were run on 2026-12-28, before phase 1.** A command said to print nothing after its phase prints something today, so it can fail:

  ```sh
  # pages: a page's path written by hand
  grep -rnE "(href=\"|leaveTo\(['\`]|platformUrl\(['\`]|platformOrigin( \?\? '')?\})/|=== '/home'|scopeUrl\([^)]*, ?['\`]/\?" \
    apps/nebula-studio-ui/src apps/nebula/src packages/mesh/src packages/resources/src \
    --include='*.ts' --include='*.vue' | grep -vE 'platform-embed|refresh-token'
  # claim-code: the old claim, in code and tests
  grep -rnE "claim-universe|claimUniverse\b" packages/*/src packages/*/test apps/*/src apps/nebula/test \
    apps/nebula/harness --include='*.ts' --include='*.vue'
  # claim-docs: the old claim, in the docs
  grep -rnE "claim-universe|claimUniverse\b" .claude/rules docs/vision website/docs --include='*.md'
  # claim-private: what existed only for it
  grep -rnE "convergePendingClaims|isUniverseAccepted" packages/*/src packages/*/test apps/*/src \
    apps/nebula/test apps/nebula/harness --include='*.ts'
  # words: the old uses of "account"
  grep -rnE "load your accounts|join this account" apps/nebula-studio-ui/src --include='*.vue'
  ```

  | Phase | Command | Lines today |
  |---|---|---|
  | 1 | `pages` | 25, in 11 files |
  | 5 | `claim-code` | 152, in 35 files |
  | 5 | `claim-docs` | 6, in `raw-comm.md`, `auth.md` and `auth-flows.md` |
  | 5 | `claim-private` | 7, in `auth-registry.ts` and `parse-id.ts` |
  | 7 | `words` | 2, in `ConsentModal.vue` and `HomeScreen.vue` |

  `audit:urls`, `audit:dep-direction`, `audit:act-readers`, `audit:ui-copy` and `audit:roadmap-ids` pass today, and have to stay so.

  The scenarios and suites are not run here. Four of the scenarios are new: `waiting-page`, `whose-account-it-will-be`, `someone-else-asked-for-it` and `home-asks-the-app`.

1. **Every page is declared once, and nothing links to a page that is not.** *Builds DI13 and DI14 · D7, D8 and D19. Does G9, and removes B4.* Nothing a person sees changes.
   - **The list** is a new file in `packages/mesh/src/auth`, exported from `@lumenize/mesh/client` so that a page's bundle takes in nothing else. It holds the pages the platform host serves today. Mesh's router makes its `GET` rows from it, and `routeAuthRequest` decides from it which paths are its own. So do `entrypoint.ts` and `vite.config.ts`. `HOME_PATH`, `ARRIVAL_PATH` and `SIGNUP_PATH` go.
   - **The screens:** `SCREENS` in `auth/routes.ts` becomes a table keyed by the page's name, so a page with no screen does not compile.
   - **The links:** `platformUrl` takes a page's name. `scopeUrl` takes a page of ours on that host and, if wanted, one of the dialogs in `FLAGS`. A path that comes from the server, such as a link's `redirect`, keeps going to `leaveTo` whole. `noAppResponse` in `serve.ts` spells its menu's links from the list too, and so do the sign-in and sign-out moves in `mesh-client.ts` and `create-nebula-client.ts`.
   - **`audit:urls`** also fails on the path of a declared page written as text, in Studio's templates, in its code and in `serve.ts`. A `POST` to a route is no link, so it is left alone.
   - **Success criteria (capable of failing):**
     - `npm run audit:urls` passes, and fails on each of these when it is added to a file: `href="/auth/login"` in a template, `leaveTo('/auth/logout')` in code, and `/home` in the Worker's own HTML. Its `--selftest` feeds it all three. Today it passes on every one.
     - A type test holds that `platformUrl('/auth/login?create')`, `platformUrl('sign-up')` and a screen table with one page missing are each refused.
     - A test adds a page to a copy of the list and finds it in the router's rows and in the dev server's. It is a lane test, since it asks about a table and no running system.
     - No page's path is written out by hand: `pages` prints nothing.
     - `every-page-has-a-way-out`, `auth-pages-render` and `logout-everywhere` pass, and `npm run audit:dep-direction` passes.
   - **Mutation note:** taking `/home` out of the list reds `every-page-has-a-way-out` and fails the build of Studio's pages. Putting the old regex back in `vite.config.ts` reds the test of the dev server's rows.
   - **Standing guidance:** `ui-routing.md` says where a page is declared, what `platformUrl` and `scopeUrl` take, and what the audit now refuses.

2. **A new app has a page to wait on.** *Builds DI9, DI15, DI16, DI17 and DI19 · D12, D13, D14 and D15 · RM269 and RM270. Proves C7 and C8, answers B3, and does G10 for every app after the first.* Signup leads here from phase 3.
   - **The page** is `/setup/{app}` on the account's host, declared in Nebula's list of pages. The account's page draws it, with the picture upload, the `_About` save and the Profile save that `App.vue` already has.
   - **Who sends people there:** "+ App", an app's row on the account's page, and Home. Each asks the app's host first, and goes straight to Studio when it answers.
   - **One function decides when a host is ready,** `waitUntilHostAnswers`, and `HostWait` uses it as this page does. It wants several answers in a row, with a short gap after an answer and today's two seconds after a miss, so an app that has been up for weeks opens in about a second. One miss starts the count again. `apps/nebula/harness/lib/wait-for-host.ts` follows the same rule, so a deployed scenario no longer leaves on one answer. After ten minutes it says so and keeps asking.
   - **`nameNewApp` goes.** Every write of an `_About` starts from the version that is stored, as `saveAbout` does. The first write to a new app may arrive before its page has read one, so it reads first.
   - **The one address to write to** when setup goes wrong is a constant beside the page's words (Q8).
   - **Success criteria (capable of failing):**
     - A new container-free scenario, `waiting-page`, with a real login and the app's host failing as the preamble says. The founder presses "+ App", gives a name, and lands on `/setup/{app}`. A logo and a description saved there are read back from the app's `_About`, beside the name. The record of each names the founder.
     - In it, the host starts to answer. With nothing typed, Studio opens by itself. With a description typed and not saved, the page stays for ten seconds and offers both buttons. "Save and open Studio" stores the text, and "Open Studio without saving" does not.
     - In it, the host answers twice, fails once, and then answers. The page does not leave on the first two.
     - In it, a picture that is still uploading keeps the page from leaving.
     - In it, a page loaded again offers only what is still empty. A second app's page does not offer the account's logo once there is one.
     - In it, `/setup/nothere` says that there is no such app and links to the account's page. A refused save keeps what was typed and says so beside its part.
     - In it, someone invited to the app alone presses its row on Home and gets the plain wait, on the platform host.
     - The page tests move the clock past ten minutes. Both waits say that setup has gone wrong, go on asking, and wait for a press if the host then answers. This is a lane test because ten minutes have to pass.
     - `home-logic.test.ts` holds where each kind of person is sent, since it is a table.
   - **Mutation note:** leaving on the first answer reds the limb with one failure. Writing `{ name }` as the whole `_About` erases the logo. Reading "nothing unsaved" from the text fields alone lets the page leave during an upload.
   - **Standing guidance:** ADR-021's sentence on the wait for a new account's first app moves with phase 3, which is what moves that wait. Rows RM269 and RM270 leave the backlog, and RM272 names this page as its place.

3. **One form founds an account, and submitting it is the acceptance.** *Builds DI3, DI4, DI5, DI6, DI8's first two and its tenant line, and DI18 · D2, D3, D5, D20, D21 and D22. Proves C2 and C6, and does G2, G3 and G4's first half. Removes B1.* A person gets to the form as they do today, by typing a new email on the login page. Phase 4 adds the other ways.
   - **The stored shapes** all change here, in migrations 28 and up. `MagicLinks.purpose` admits `signup`, and a link's row records when it was reported. A ticket's row records the account it made.
   - **The Registry's `claimUniverseWithTicket` does DI5's step 1 in one transaction:** the checks and the cap, the three scopes, the membership, its acceptance, the ticket's record of the account, and the cancelling of the email's other tickets and unused signup links. The acceptance is the same code `acceptMembership` runs, with `'signup-ticket'` as its credential, so there is still one writer. Every refusal is a typed result, and `SIGNUP_REFUSALS` holds its words.
   - **The Worker then does steps 2 to 6 in order,** through `settleAcceptance` where it already does them. The clearing and the certificate order stay the hooks they are.
   - **A held name** is a value in the own storage of the account's or the app's mesh node, with the `sub` of the person who typed it. A new hook in `ScopeLifecycleHooks` leaves it, through a `@rawRpc()`-decorated method on each class. A `@mesh()`-decorated method gives it back to that `sub` and to nobody else. When asked, the node reads its own `_About` first. If that has a name, it drops the held one and gives back nothing.
   - **Who asks for a held name:** the waiting page, the account's page and Studio, each only when the `_About` it has loaded has no name. Each saves it with the person's own token. Their `?about` form opens by itself only when nothing is held.
   - **The form** is `SignupScreen.vue`, with the names, the addresses `slugFromName` makes from them, and DI8's words. DI8's words stand in one module beside the labels Account, App and Tenant.
   - **Success criteria (capable of failing):**
     - `signup-to-first-app` is rewritten around the new form, in a real browser with its real cookie. A new person types one email, presses the link's button, and fills in the one form. They land on the waiting page and then in Studio, and no other form or dialog is shown to them. The account's name, the app's name and the nickname are each read back where they show, and each name's record holds that person's own claims.
     - In it, "Northwind Traders" fills in `northwind-traders`. An address the person then edits does not follow the name again.
     - In it, the page is closed as the form's answer arrives. The person opens the account's page, and then Studio, and is asked for no name.
     - In it, each refusal of DI18 leaves every field as it was. An address held by someone else is one of these, with the holder's invited member as the person refused.
     - In the auth lane, the same ticket sent twice gives one account, a session each time, and one clearing. Another ticket for that email gets "You already have this account" and no `Set-Cookie`. The hooks are recorded, since a Worker that dies between two steps can't be made in a scenario.
     - In the auth lane, the Worker fails after each of steps 1 to 5 in turn. The same form sent again ends with the person signed in, the certificate ordered and both names held. It does no second clearing.
     - In the auth lane, someone who owns as many apps as one person may is refused, and no row is written. So is a form whose email is not the ticket's.
     - In the auth lane, a ticket works at 59 minutes and not at 61. Logging out ends the ticket this browser holds, with no refresh cookie sent. "Log out everywhere" ends a ticket held in another browser.
     - In the baseline lane, a second admin of the account asks for the held name and gets nothing. After either of them saves a name, the first person gets nothing too. It is there because the second admin has to ask between the signup and the save.
     - In the auth lane, the log's record of the acceptance names the email, the membership and the credential, and holds no `recordedClaims`.
   - **Mutation note:** clearing after step 5 loses both names. Taking the email from the form founds an account for someone else's mailbox. Answering "resumed" for any membership at the address signs an invited member in. Giving a held name to anyone with dominion reds the baseline test. Removing the `transactionSync` leaves scopes behind when the acceptance throws.
   - **Standing guidance:** D20's words go into ADR-012, `docs/vision/auth.md` and `security.md`. ADR-021's sentence says that the wait runs on the account's host. Row RM13 says where a founder's nickname comes from now.

4. **Every way in leads to that form, and it always shows whose account it will be.** *Builds DI1, DI2, DI20, DI21, DI22, DI24, DI25 and DI26 · D4, D9, D16 and D17. Proves C4, and does G1 and G5.* The "Create a new account" half of `LoginScreen.vue` goes here. Its server half goes in phase 5.
   - **New routes under `/auth/`,** each with one credential:

     | Route | Credential | What it does |
     |---|---|---|
     | `POST /auth/email-signup-link` | none, so Turnstile | Mails a signup link, and answers the same for every email |
     | `POST /auth/signup-ticket/from-link` | the link's token | Gives a ticket, and refuses every kind of link but `signup` |
     | `POST /auth/signup-ticket/from-session` | one refresh cookie, named by its scope | Gives a ticket for that membership's email |
     | `POST /auth/signup-ticket/read` | the ticket | Answers with the email, the nickname on file and the accounts it founded |
     | `POST /auth/signup-ticket/drop` | the ticket | Ends it and expires the cookie |

   - **`from-session` refuses a session that someone else opened,** by the record's `actorSub`, and accepts one whose membership is still pending. It takes the cookie from `membershipCookie`, as Home's Accept does.
   - **The page asks in DI21's order:** the link's token if the URL holds one, then the ticket, and then Home's summary, to learn which emails are signed in. A function works out which view to draw from those answers, and the template draws what it says.
   - **"New account" on Home** makes the trade as it is pressed, for the group it stands in, and then goes to the page.
   - **The email:** `EmailMessage` gains a `signup` kind, with a subject, a body and a message for a failed send of its own. Its link is `/auth/signup?token=…`. `extractMagicLink` in `tooling/email-test` finds that link as well as today's.
   - **Success criteria (capable of failing):**
     - `signup-one-email` is rewritten. A new person gives an email and nothing else, gets one letter, and opens it straight onto the form. The token is out of the address bar and out of the browser's history. Loading the page again keeps the form. No second letter comes.
     - In it, opening the link three times leaves it working, and no account, membership or proved email exists until the form is sent. Afterwards the link opens DI26's line, with a link to the account for the browser that is signed in.
     - A new scenario, `whose-account-it-will-be`, with two real mailboxes. Someone signed in presses "New account" on Home and founds a second account with no second letter. Their first tab is still signed in as before.
     - In it, two emails are signed in and neither has a ticket. The page lists both, and picks neither.
     - In it, a signup link for the second email is opened in another tab. The first tab's form then says whose page it was, and founds nothing.
     - In it, "Use a different email" goes to the email field, and every tab stays signed in.
     - In it, someone invited to an app presses "New account" and reads DI24's heading above the form.
     - In it, an email that is an account's admin gives a ticket from its signup link. The answer sets no refresh cookie, and the form names the account it founded.
     - In the auth lane, `from-link` refuses a sign-in link, an invitation and a claim's link, and the sign-in route refuses a signup link. None of them is used up by it.
     - In the auth lane, `from-session` refuses a persona's session under any cookie name. `turnstile-by-credential.test.ts` lists each new route with its credential, and `audit:act-readers` lists the read of `actorSub` as one that refuses a persona.
     - In the auth lane, `email-signup-link` gives the same answer to a stranger, to a member and to the superuser.
     - The page tests hold which view is drawn for each set of answers, since it is a table.
     - `auth-pages-render`, `failed-send-says-try-again`, `links-sign-nobody-in` and `links-sign-in-once` pass.
   - **Mutation note:** letting `from-link` take a sign-in link reds its lane test. Leaving out the email the form shows lets the second link's email found the first tab's account. Reading the session before the ticket reds the limb where the last press decides.

5. **Nobody can hold an address with an email that is not theirs.** *Finishes D4. Proves C1 and C3, and removes B2.* `POST /auth/claim-universe` goes, with everything that existed only for it.
   - **The shared helpers move first,** each in one place: `requestUniverseClaim` in `apps/nebula/test/lib/email-login.ts`, and `claimUniverse` in `packages/mesh/test/auth/test-helpers.ts`. Each asks for a signup link, trades it and sends the form. Most callers then need no change. A run on one test file and one scenario comes before the rest.
   - **What goes from the Registry:** `claimUniverse`, `#convergePendingClaims`, `#isUniverseAccepted`, the Universe's half of `#pendingFounderRefusal`, and the use of `#resumeClaimIfOwner` for a Universe. `claim-star` keeps all it uses.
   - **A test that only ever described an account nobody had accepted goes too.** The builder lists each one in the commit, with the reason. A test that covered something more keeps that part.
   - **Success criteria (capable of failing):**
     - `claim-docs` and `claim-private` print nothing. `claim-code` prints one line, the test below that asks for the 404. The generated `platform-embed.ts` is generated again first.
     - `POST /auth/claim-universe` answers 404 on the platform host, as an unknown path does. That is in the auth lane, since it asks about the route table.
     - `npm test` passes in `packages/mesh` and in `apps/nebula`, and each prints its count of test files, set against the count before this phase.
     - The scenarios that named the route pass: `signup-to-first-app`, `signup-one-email`, `claim-lifecycle`, `build-box`, `passage-not-dominion`, `failed-send-says-try-again` and `turnstile-canary`. So does one that uses the shared helper and Docker, `first-app-built`.
     - An account whose only admin is demoted takes an invitation and a new app from the platform admin. Today it refuses both (RM273). It is in the auth lane, since no page demotes anyone.
     - `claim-lifecycle` still founds a tenant's Star by `claim-star`, and a Star nobody has accepted still refuses an invitation.
   - **Mutation note:** leaving the route's row in the table reds the 404. Taking the Star's half of `#pendingFounderRefusal` with the Universe's reds `claim-lifecycle`.
   - **Standing guidance and rows,** all named in § *Relationships*: `docs/vision/auth.md`'s route table and the credential each route takes, with phase 4's routes in it. ADR-016 § *In scope today*. `raw-comm.md`'s line on the claims the router forwards. `website/docs/nebula/auth-flows.md`, whose first diagram is drawn again. Rows RM267, RM273, RM283, RM300 and RM303, `on-hold/turnstile-on-in-prod.md`, and the first invites in `roadmap-pre-alpha.md`.

6. **Someone who never asked for our email can tell us.** *Builds DI23 · D18 and D23. Does G11.*
   - **The page** is `/auth/report?token=…`, in the list of pages. It drops the token from the address bar, and does nothing until its one button is pressed.
   - **The route** is `POST /auth/report`, whose credential is the link's token. It reads the link's row however old it is. That read is its own, and no other route uses it, since every other one treats an expired link as absent.
   - **The hourly sweep** keeps a signup or sign-in link's row for a week after it was asked for. An invitation's row goes when it expires, as today.
   - **The line in both emails,** and the link beside the email on the form while the page still holds the token. The report's link must not be the one `extractMagicLink` finds.
   - **Success criteria (capable of failing):**
     - A new scenario, `someone-else-asked-for-it`. A stranger types someone's email into the signup page. The person follows the letter's report link. Opening the page logs nothing and leaves the signup link working. Pressing the button stops the link, and stops the ticket already traded for it in the stranger's browser.
     - In it, the Worker's log has one line at error level with the email, when the link was asked for, and whether it was used. Pressing again adds none. The line holds no token and no URL.
     - In it, a sign-in email carries the same line, and an invitation does not. A report leaves an invitation to that email working.
     - In it, the form's own "I didn't ask for this" opens the same page, and is gone after a reload.
     - In the auth lane, a report works at six days and not at eight, for a link that expired after thirty minutes. That link still gives no ticket and signs nobody in. After the sweep at eight days its row is gone.
     - Every existing scenario that reads a letter still opens the right link: `links-sign-in-once` and `invite-consent`.
   - **Mutation note:** reporting on the page's `GET` reds the first limb. Reading through `lookupLink` makes the six-day report unknown. Sweeping on `expiresAt` alone does the same. Dropping the mark on the row logs twice.
   - **Standing guidance:** rows RM284 and RM307 gain a few reports as their trigger. `docs/vision/auth.md`'s route table and `auth-flows.md` gain the route.

7. **Nobody is sent to an empty page, and an invitation says who and which email.** *Builds DI7, DI8's tenant line in App settings, DI10, DI11, DI12 and DI27 · D1, D10 and D11. Proves C5, and does G4's second half, G6 and G8.*
   - **An app's host** answers `HEAD /` with 200 or 404, as it does now. It adds `Access-Control-Allow-Origin` with the platform host's origin and nothing else, on both answers. No credentials are asked for or allowed.
   - **Home** asks each `.dev` workspace and tenant the person is a member of, all at once, each with a few seconds to answer. `/` and the link's page both decide through one function, from the memberships and the answers.
   - **`ConsentModal.vue`** splits into the card, which holds the words and the button, and a `Modal` around it for Home. The link's page and the login page draw the card alone. The email comes from the link's lookup, and on Home from the group the row is in.
   - **`AppSettings.vue`** moves onto `Modal` and gains the tenant's explanation beside the list of them.
   - **Success criteria (capable of failing):**
     - A new scenario, `home-asks-the-app`, with two real logins. Austen's one membership is a `.dev` workspace with no build, and signing in leaves her on Home, with the row's words. The same is so when she accepts its invitation.
     - In it, a build has landed, and `/` then takes her straight in. This half needs an app with a build, so it leases a kept one and declares `needsContainer`.
     - In it, the app's host gives no answer. Home shows within a few seconds, says that it could not check, and the row still opens.
     - In it, a page on another app's host asks the same `HEAD`, and the browser refuses it the answer.
     - In it, someone who signs in from the app's own address goes back there, build or none.
     - `invite-consent` finds the invitation on the link's page with no dialog role and nothing behind it, and on Home as a dialog with a name. Both say which email was invited, and both still say "(supplied by the sender)".
     - In it, a browser with no session for a waiting invitation reads "Sign in to accept". Pressing it ends, by a real letter, with the invitation accepted.
     - `words` prints nothing, and `npm run audit:ui-copy` passes. The builder also reads each "account" on these pages, as DI7 says.
     - `serve-app.test.ts` holds the header on a 200 and on each 404. `home-lists-every-profile`, `invites-land-on-their-host`, `studio-app-settings`, `superuser-front-door` and `escape-closes-dialogs` pass.
   - **Mutation note:** answering `*` lets the other app's page read the answer. Asking about a Studio host sends an app's admin to wait on Home. Leaving the time limit out leaves the page empty while a host hangs.
   - **Standing guidance:** `docs/vision/auth.md` and `auth-flows.md` say where a login lands. Row RM199 keeps what DI10 does not settle, and RM419 loses its two dialogs.

8. **It works deployed, and the roadmap says what it changed.** *Proves what no local run can: a real certificate's wait, the pages' strict policy, and Workers KV.*
   - **Success criteria (capable of failing):**
     - `npm test` and `npm run type-check` pass at the repo root. `drive.ts all` passes locally, and a scenario that fails and then passes with nothing changed is reported as a flake.
     - `deploy-test.sh` ends with `Test worker live and matches HEAD`. The scenarios that phases 1 to 7 wrote or changed then pass deployed, named in one `drive.ts` command so that `--rerun` works. Before it starts, the builder counts the ones that claim an app, since each orders a certificate, and reads the orders line of the last deployed run.
     - `waiting-page` and `signup-to-first-app` run deployed with no request failed by the scenario. Each prints how long the wait was, and Studio loads with no certificate error.
     - No page logs a refusal by its content policy. The new `HEAD` from the platform host to an app's host is the one to watch.
     - A scenario that fails is run on the commit before this build, before it is called this build's.
     - `node scripts/issues.mjs --worker test-nebula --since <the pass's start>` shows no new issue but the reports that `someone-else-asked-for-it` made on purpose, or each one is explained.
     - Each row and file that § *Relationships* names says what is true now, or is gone where this task did all of it. `npm run audit:roadmap-ids` passes, and RM422 moves to the roadmap's list of what is done.
   - **Then Larry walks through it by hand** on `lumenize-test.dev`, as he was doing when this began.

## Non-goals

- **Offering "Build your own app" to people who came for someone else's.** RM425 has it (D24).
- **Holding several emails as one person.** RM278 has it. Home shows them as separate groups until then.
- **An app's own signup for its tenants.** Rows RM267 and RM347 of [roadmap-backlog.md](roadmap-backlog.md) have it, and `claim-star` stays as it is.
- **Turning Turnstile on in production,** or choosing real numbers for the rate limit. RM283 and RM284 have them. The new open route carries the same guards as today's.
- **Leaving an app, or removing someone from one.** RM423 has it.
- **Billing, and any limit on an app built for one person** (D6).
- **Safari's half of RM123.** It waits on RM121.
- **Asking during the wait what the app should do.** RM272 has it.
