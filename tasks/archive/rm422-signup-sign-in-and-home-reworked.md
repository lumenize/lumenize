# Signing up, signing in and Home are reworked, for a first app and the ones after it

**Status:** Built on 2026-12-28, and archived on 2026-12-31, once Larry had walked through it on `lumenize-test.dev`. § *Build notes* has what each phase found, and § *Phase Retro* what the build taught. This was row RM422 of [roadmap-pre-alpha.md](../roadmap-pre-alpha.md). It came before the first invite, since every invited user signs up through these pages.

> **What the walk found, 2026-12-31.** The phases below do not have it.
>
> - **Someone signed in could go round between an app and the login page.** The app refused them, and login asked them to sign in again. It happened to the superuser, whose membership was still waiting to be accepted, and to anyone who followed a link to an app nobody had invited them to. The login page now offers a membership that waits above the app (`2f1414a`). When there is none, it says that they need an invitation (`76e9b50`).
> - **Someone new to Lumenize who followed such a link met the signup form with no word about the app.** The form now says that they have no access to it (`76e9b50`).
> - **Home drew the platform root as a row that opened nothing.** For a superuser, Home now lists every account under "All accounts", with how many apps each has (`9d8eb68`). Row RM456 of [roadmap-backlog.md](../roadmap-backlog.md) has what is left.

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

- **RM50, the wipe, in [roadmap-pre-alpha.md](../roadmap-pre-alpha.md)** follows this, as it follows every row there that is built. Two stored shapes in the Registry change here (C3).
- **RM425 in [roadmap-pre-alpha-fast-follow.md](../roadmap-pre-alpha-fast-follow.md)** has its landing page built here (DI24), and holds the "Built with Lumenize" link that leads to it.
- **RM425, in [roadmap-pre-alpha-fast-follow.md](../roadmap-pre-alpha-fast-follow.md),** follows this. It offers an app of their own to people who came for someone else's, once they have been at work in it.
- **The browser tab's icon** is built (2026-12-29): `apps/nebula-studio-ui/src/auth/screen-icon.ts` says which page shows what. It reads an app's picture from the app's own host, and needs none of the pictures the waiting page collects.
- **RM270, in [roadmap-backlog.md](../roadmap-backlog.md)** is built here. A new app's host can answer once and then fail on the next connection, and a browser shows an error with no way past it. DI16 has the rule, and `HostWait` follows it too.
- **RM269, in the same file,** is built here for both waits: one with no end says so (DI19).
- **RM272, in the same file,** would ask during the wait what the app should do, and open Studio's chat with the answer. It stays open, and the waiting page is now its place.
- **RM278, in the same file,** would let one person hold several emails. Until then a different email is a different person to us, with a Profile of its own, and Home shows the two as separate groups.
- **RM199, in the same file,** holds where Home sends each kind of person. DI10 settles part of it, so its text is corrected when this is built.
- **RM39, in [roadmap-mesh-1-alpha.md](../roadmap-mesh-1-alpha.md),** lets an adopter of Mesh serve its own pages at these addresses. It can start from DI14's list.
- **RM300, in [roadmap-backlog.md](../roadmap-backlog.md),** says a claim made without a token records nothing. This removes one of its two cases, `claim-universe`, and leaves `claim-star`.
- **RM13, in the same file,** says a founder always passes a card that asks for a nickname. That stops being true, and DI5 says what asks instead.
- **RM273, in the same file,** is closed here. It is a wrong refusal from `#isUniverseAccepted`, which exists only to spot an account whose founder has not accepted. No such account can exist once `claim-universe` is gone.
- **RM123, in the same file,** asks for a real browser to submit the signup form with its cookie. That form becomes the only way in, so the Chromium half is built here. The Safari half waits on RM121.
- **RM419, in the same file,** lists dialogs that have no name for a screen reader. This changes two of them, `ConsentModal.vue` and `AppSettings.vue`, and moves both onto `Modal`.
- **RM283, RM284 and RM307, in the same file,** are the defences against abuse of these forms. A few reports from DI23 are the trigger for them, and RM284 and RM307 gain that trigger when this is built.
- **Text this makes stale,** corrected by the build that removes `claim-universe`: rows RM267, RM283 and RM303, `on-hold/turnstile-on-in-prod.md`, and the account of the first invites in [roadmap-pre-alpha.md](../roadmap-pre-alpha.md). So are `docs/vision/auth.md`, ADR-016 § *In scope today*, `.claude/rules/raw-comm.md` and `website/docs/nebula/auth-flows.md`.
- **RM4 and RM5, in [rm4-rm5-rm321-a-tenant-star-runs-the-published-app.md](../rm4-rm5-rm321-a-tenant-star-runs-the-published-app.md),** give a tenant's own copy of an app something to show. Until then a tenant's host always answers no to DI10's question, and once that build serves the app there, the answer becomes yes by itself.

## Current state

Each part that exists, and what becomes of it:

- **`/home` and `/`: carried over.** `/home` always shows Home, and `/` is where a login lands. Built on 2026-12-28 and not yet committed.
- **The avatar menu on the pages that had no way out, such as an app with no build: carried over.** It is built, on the test site, and not yet committed.
- **`uploadPicture`, `saveAbout` and the profile save in `App.vue`: carried over.** An account's page already saves a picture, the account's own name, logo and description, and the person's Profile.
- **`nameNewApp`: left behind.** It writes `{ name }` as an app's whole `_About`, so it would erase a logo already there. `saveAbout` takes its place: it starts from what is stored, and learns to write to an app's Galaxy as well as to the page's own mesh node.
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
- **DI2. The proof is a signup ticket, and nothing else.** A ticket is a cookie that proves one email. It founds one new account (D25), and it never opens one that already exists. A person gets one:
  - **From a signup link,** the one the signup page emails. It gives a ticket even when the email already has memberships, and it signs nobody in. Suppose larry@ and larry2@ both belong to `acme`. Signing larry2@ in would make larry@'s open tabs act as larry2@ (row RM301 of [roadmap-backlog.md](../roadmap-backlog.md)).
  - **From a session.** Someone already signed in trades that session for a ticket, through a route of its own. The request names the membership, as Home's Accept does. The answer names the email it proved. A membership not yet accepted will do, since its cookie also came from a link to that mailbox.
  - **From a sign-in link, when the email has no membership.** A new person may type their email on the login page. They press "Continue as robin@example.com" and land on the form. The press uses that link up.
- **DI25. A link does only what its email said.** Each stored link says which kind it is, and "signup" becomes a kind of its own. The ticket route refuses every other kind, and the sign-in route refuses a signup link. So a forwarded signup email never opens an account someone already has. It does let its holder found an account in Robin's name. Signed in there, they see the list of Robin's places on Home, can edit Robin's public Profile, and can press "Log out everywhere". A forwarded sign-in email gives all of that and more.
- **DI21. The form always shows whose account it will be, and founds it for no one else.** The email is at the top, with a "Use a different email" link beneath it.
  - **The last thing the person did decides which email.** "New account" on Home trades the session for a new ticket as it is pressed, and that replaces any ticket already there. With several emails signed in there is no one session to trade, so it drops the ticket and the page asks which. Opening a signup link replaces the ticket too.
  - **The page itself reads the ticket first.** A ticket that has already made its account counts as none. With no ticket and one email signed in, the page trades that session at once. With several, it lists them, and the person picks one.
  - **"Use a different email"** drops the ticket and goes back to the email field, with any signed-in emails listed above it. Nobody is logged out, and no open tab changes.
  - **The form sends the email it shows,** and the server refuses if the ticket is for another or the form names none. Without that, a second link opened in another tab would switch whose account the first tab founds.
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
- **DI5. The names are saved with the person's own token, and the server holds them until then.** A name's record says who typed it, so only Robin's token may write one, and the signup page has none. The form sends the names with the addresses. The work goes in this order, and the server does all but the last step:
  1. It writes the account, the app and the membership in the Registry, and accepts the membership, all in one call. The same call spends the signup link it came through, cancels the email's other ones and ends its other tickets.
  2. It signs Robin in at the new account.
  3. It clears the new account's and app's mesh nodes, as a claim's acceptance does today. That first call also places them near Robin.
  4. It orders the app's certificate.
  5. It writes the nickname into Robin's Profile, and leaves each name with the mesh node it names, the account's or the app's.
  6. The signup page takes Robin to the waiting page, which saves both names before anything else.

  Every page that would ask for a missing name first looks for a held one: the waiting page, the account's page and Studio. So closing the tab loses nothing, and nobody types a name twice. A mesh node gives a held name only to the membership that founded the account, and drops it once anyone has saved a name there. A superuser's browser acts on every host as the superuser, so theirs is asked for both names instead.

  What a failure leaves:
  - **Anything after step 1:** pressing "Create account" again finishes everything but the clearing, as a repeated acceptance does today (DI18).
  - **The browser went away before the answer:** the server finishes its steps all the same (D26).
  - **A second press while the first one is still clearing:** the names are held and the certificate is ordered, because the first press does both after its own clearing. Whatever the waiting page saved in that moment is lost, and it asks for what is missing.
  - **The certificate was never ordered:** the wait ends at DI19's message, and our logs already hold the error.
  - **A name was never held:** the account's page or Studio asks for it, as each does today.
  - **The nickname was not saved:** the waiting page asks for it.
- **DI6. The ticket lasts an hour.** It lasts fifteen minutes today, and the form now asks for more. Logging out ends it at once, and "Log out everywhere" ends every ticket for that email. So the next person at a shared computer finds nothing.

- **DI18. Every refusal leaves the form filled in and says what to do next.**
  - **Someone else holds the address:** it says so beside that field. An invited member of an account counts as someone else here.
  - **The address cannot be used:** it says why beside that field.
  - **The same ticket already made this account:** this is a second press, when the first one's answer was lost. It carries on from step 2 of DI5, so Robin is signed in and goes to the waiting page. The clearing in step 3 is skipped. An app address edited since the first press is ignored, because the app already has one.
  - **The same ticket, with another address for the account:** "You already have northwind-traders.lumenize.dev", with a link to it. Nothing more is founded (D25).
  - **The email founded this account with another ticket:** "You already have this account", with a link to it. It signs nobody in, so a ticket never opens a live account.
  - **The ticket is for another email than the form shows:** "This page was for robin@example.com, and you've since opened a link for another email." It offers both.
  - **The ticket has expired, or was cancelled:** "Your account may already exist. Sign in to check, or ask for a new link."
  - **A name is missing:** it says so beside that field, before anything is written.
  - **The person has as many apps as one person may own:** it says so before anything is written.
- **DI20. Signing in and signing up link to each other.** The login page says "New here? Sign up", and the signup page says "Already signed up? Sign in". `/` with nobody signed in still leads to the login page.
- **DI23. "I didn't ask for this" cancels the link and tells us.** It is in two places, and both open one page, `/auth/report`, which holds a single button. So a mail system that opens links reports nothing, and a stray press on the form costs nothing.
  - **In the email,** where today's line becomes "If you didn't ask for this, you can ignore it, or tell us." Every email with a link carries it except an invitation, because a signed-in person sent that and we already have their claims on record.
  - **At the top of the form,** beside the email, while the page still holds the link it was opened with. After a reload only the email has it.

  What the button does:
  - **It cancels** every unused link and every ticket for that email, and leaves invitations alone.
  - **It logs** the email, when the link was asked for, and whether it was unused, used or expired. The line is at error level, so it shows in Workers Issues beside our other errors.
  - **It works once for each link.** Pressing again shows the same words, and logs and cancels nothing. Otherwise anyone holding one old letter could keep killing Robin's new sign-in links for a week.
  - **It says:** "That link no longer works, and nobody can use it to get into Lumenize as you. If you did want an account, sign up here." For a link that was used, it says instead: "That link was already used. If that wasn't you, sign in, then log out on every device." For one it does not know, it says: "That link is too old to report. It no longer works."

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
  - **The wait passes ten minutes:** it says the setup has gone wrong and to write to `support@lumenize.io` (D27), in place of counting on. It keeps checking, and what was typed can still be saved. If the host answers late, DI16 applies, except that Studio waits for a press.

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
  - **What an entry looks like:** `signup: '/auth/signup'`. One whose path holds a value marks its place, as the waiting page's does: `setup: '/setup/:app'`.
  - **Who reads it:** the Worker's routes, the dev server's, and the table that gives each page its screen. A page with no screen does not compile.
  - **Links:** the functions that spell a link take a declared page and a declared dialog, not any string. `platformUrl('signup')` compiles, and `platformUrl('/auth/login?create')` does not. The compiler cannot see a path written as text in a template or in the Worker's own HTML, so those use the functions too, and `audit:urls` fails on one that does not.
  - **Pages on an account's or app's host** are Nebula's, the waiting page among them. Nebula declares those in the same form, and the same functions take them.
  - **It is built first,** so that the new pages are added through it and the old ones leave through it.

### Claims to check

- **C1.** Nothing but signup and its tests needs `claim-universe`. The Star's claim has a route and a Registry method of its own. Most harness scenarios sign up through one shared login helper, which is the piece to move first.
- **C2.** Step 3 of DI5 clears whatever a mesh node held, so a name left there before it would be lost. It runs only for the press that made the account, so a later one never clears a live account. A press that overlaps the first is among DI5's failures.
- **C3.** Two stored shapes change in the Registry. A link's `purpose` gains `signup`, and a ticket remembers the account and app it made. A link also records when it was cancelled and when it was reported. Every link's row but an invitation's is kept for a week after it was asked for, for reporting alone. RM50's wipe follows this row, so neither change needs a migration of real data.
- **C4.** A persona's session cannot be traded for a ticket, because its stored record names who opened it, and the route refuses a record that does. That check decides what to issue, as the impersonation mint's does, and never what a call may do. A ticket has no place for an actor, so an account made with one would name the persona alone. The cookie's name proves nothing, since a client that is not a browser can send any name.
- **C5.** Asking an app whether it has something to show reveals nothing new. Anyone can load the same page and read "Nothing is built here yet".
- **C7.** An account's host answers as soon as the account exists, because the certificate for `*.lumenize.dev` already covers it.
- **C8.** From the account's host, someone with dominion over the account also has it over every app beneath it. So the waiting page saves everything through calls that exist, except for the held names. Reading one is a new call on the account's and the app's mesh nodes.
- **C6.** A signup whose answer was lost is safe to send again, because the ticket outlives it and remembers what it made. DI18 says what the person sees.

## Constraints

- **ADR-022.** No page on the platform host gets an access token (DI5), and the waiting page is on the account's host (DI15).
- **ADR-023.** Our own code calls a mesh node for an operation no client may call through `@rawRpc()`. Leaving each name with its own mesh node is one, beside the clearing and the certificate order that acceptance already makes. No lifecycle method could do it, because the name arrives in a request to the Worker, and a mesh node's start and alarms never hear of it.
- **ADR-016.** A signup has no acting token, so its record names the email the ticket proved and the membership it opened. Each name's record holds the full claims of the person who typed it, because their own token writes it.
- **ADR-018.** A link's row lives for a week at most and a ticket's for an hour, so neither table grows without end. Names, descriptions, pictures and whether an app has a build stay out of the Registry.
- **ADR-017 and `ui-routing.md`.** `view-state.ts` stays the one reader and writer of the URL.
- **ADR-012 and `docs/vision/auth.md` § *Profiles*.** Every membership that confers authority is an accepted one, and DI4 keeps that. Both describe the act as an Accept clicked behind a consent screen, which DI4 is not. D20 holds the words that replace them.
- **ADR-021.** It says a new account's wait runs on the platform host. DI15 moves it to the account's, so that sentence is corrected when this is built.
- **`check-ui-copy.mjs`** keeps Universe, Galaxy, Star and scope out of what a user reads.

## Beyond this task

- ⚠️ Design consideration: an app's own signup for its tenants (row RM267 of [roadmap-backlog.md](../roadmap-backlog.md)) can take the same shape, which is email first, then one page with a ticket.
- ⚠️ Design consideration: an adopter of Mesh may set other labels than Account, App and Tenant ([roadmap-mesh-1-alpha.md](../roadmap-mesh-1-alpha.md)). DI8's explanations then change with the labels, so they belong beside each other in the code.
- ⚠️ Design consideration: a person in an enterprise will usually make an app inside their company's account, and no account of their own. Nothing today lets an account say "this person may make apps here" without making them its admin. The Registry may need a grant for that. DI24's line about emails says nothing that would be wrong for them.
- ⚠️ Design consideration: someone who loses the email their account hangs on will need a way back in, by showing us that the account is theirs and not their employer's. That is a support matter, and nothing here builds it.
- ⚠️ Design consideration: nobody can leave an app they were invited to, or be removed from one (row RM423 of [roadmap-backlog.md](../roadmap-backlog.md)). Home would be where a person does it.

## Open questions

None are open. The answered ones are in the Decisions table, each marked with the question it settled.

## Decisions

| ID | Decision | Rejected alternative — why |
|---|---|---|
| D1 | **Keep Account, App and Tenant in what a user reads, and explain each** (Larry, 2026-12-28). | "Organization" for an account: a Star has an orgTree, so the word would mean two things. Teaching Universe, Galaxy and Star: a second set of names for the same three things. |
| D2 | **One page after the link collects the names and addresses together** (Larry, 2026-12-28). The optional parts are on the waiting page (D13). It replaces the choice made in [archive/nebula-accounts-and-apps-have-names.md](nebula-accounts-and-apps-have-names.md), its D9, D26 and D27. | Each name asked on its own scope's page: more forms before the chat. An address asked without its name beside it: seeing the two together is what shows how they differ. |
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
| D25 | **A ticket makes one account, and after that only the same form sent again may use it** (Claude, 2026-12-28, from the phases' review). "New account" on Home starts another with a new ticket. | A ticket that makes as many as asked, until its hour is up: someone whose first answer was lost, and who edits the address before pressing again, would own two accounts and know of one. |
| D26 | **The server finishes a signup even when the browser has gone** (Claude, 2026-12-28, from the phases' review). Cloudflare cancels a request's work when its browser disconnects, unless the Worker hands that work to `waitUntil`. | Relying on the second press alone: one that lands while the first is clearing would lose its certificate order, and the wait would end at DI19's message. Each mesh node remembering which founding cleared it: a value kept for good in every account and app, for a press that has to land while the first is still working. |
| D27 | **Someone whose setup has gone wrong is told to write to `support@lumenize.io`** (Larry, 2026-12-28; was Q8). It forwards to Larry. | `support@lumenize.dev`: that domain is for hosts and personas' mail, and our own mail already comes from `lumenize.io`. No address, only "Try again in an hour": the person could not tell us what they were doing. |
| D28 | **A scenario may fail or hold a page's requests to one host, and must prove how many it held** (Larry, 2026-12-28; was Q9). The words for `live-scenarios.md` are below. | Testing the waits on the drawn component alone, with a stand-in for the host, and then in phase 8: the page a new person looks at for three minutes would meet a real wait only at the end of the build. |

**The words D20 approves.** The build applies them in the step that adds the form, so that the docs never describe code that is not there.

- **ADR-012,** in place of the sentence that begins "The mailbox is proved by an emailed link":

  > The mailbox is proved by an emailed link or the cookie one placed. The act is one the person takes knowing which membership it opens, such as an Accept clicked behind a consent screen, or submitting the form that founds an account. Every such act goes through the same Registry method.

- **`docs/vision/auth.md` § *Profiles*,** in place of the sentence that begins "A person's membership is taken up only by":

  > A person's membership is taken up only by an act of their own that shows them which membership it opens: an Accept they click behind a consent screen, on the emailed link's page or on Home, or submitting the form that founds their account.

- **The sentence there that begins "The link's page is authenticated by the link"** gains the signup form and its ticket.
- **`.claude/rules/security.md`** counts the ways a membership is accepted, where it describes the Worker's mail handler. That count gains the signup form.

**The words D28 approves.** Phase 2 adds this paragraph to `.claude/rules/live-scenarios.md`, whose rule against bridging a difference between the local stack and production could be read as forbidding it.

> **A scenario MAY fail or hold a page's requests to one host, to make the page wait as it does before that host's certificate is served.** That is not compensating: a network can do either in either venue, every answer that arrives is the server's own, and no state is built. The limb MUST assert how many requests it failed or held, and that the page moved on only after it stopped.

## Phases

Each phase ends with its own tests green and a commit. A `/live` scenario is the default tier (`live.md`), and a test in a lane says why it needed no running system.

- **The work this builds on is committed first, as a commit of its own.** `/home` and the avatar menu are in this checkout and not in git (§ *Current state*).
- **"The auth lane" is `packages/mesh/test/auth`,** which runs the real Registry and the real routes. "The page tests" are `apps/nebula/test/frontend`, and "the baseline lane" is `apps/nebula/test/test-apps/baseline`.
- **A lane is right where time has to pass.** The auth lane moves the clock for a ticket's hour and a report's week. No scenario can wait for either.
- **An app's host answers at once on a local stack,** so nothing there waits for a certificate. A scenario makes the wait by failing the page's requests to that host in the browser, which is what a browser meets before the certificate is served (D28). Phase 8 meets the real wait.
- **Each phase runs the scenarios its change touches, and no full sweep.** Phase 5 changes the login nearly every scenario uses, so it ends with `drive.ts all --fast`. Phase 8 has the one full local sweep.
- **A phase that changes source ends with `npm run type-check`.** Neither vitest nor Studio's build checks a type, so nothing else notices one that is wrong.
- **A phase that changes markup runs the audits for it:** `audit:classes` and `audit:drawn` in `apps/nebula-studio-ui`, `audit:vapor` in `apps/nebula`, and `audit:ui-copy` at the root.
- **Each scenario limb has its own mutation check** (`live-scenarios.md`). The mutation notes below name the ones that matter most.
- **No handle from this file ships in source.** Each phase ends with this over the source files it changed, and a look at each hit: `grep -nE '\b(DI|[SDQCBG])([1-9][0-9]*)\b|\bPhase[ -][0-9]+\b|\bChild [0-9]+\b'`.
- **The commands below were run on 2026-12-28, before phase 1.** A command said to print nothing after its phase prints something today, so it can fail:

  ```sh
  # pages: a page's path written by hand
  grep -rnE "(href=\"|platformOrigin( \?\? '')?\})/|(leaveTo|platformUrl)\([^)]*['\"\`]/|=== '/home'|scopeUrl\([^)]*, ?['\"\`]/\?" \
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
  | 1 | `pages` | 29, in 12 files |
  | 5 | `claim-code` | 152, in 35 files |
  | 5 | `claim-docs` | 6, in `raw-comm.md`, `auth.md` and `auth-flows.md` |
  | 5 | `claim-private` | 7, in `auth-registry.ts` and `parse-id.ts` |
  | 7 | `words` | 2, in `ConsentModal.vue` and `HomeScreen.vue` |

  These audits pass today, and have to stay so. At the root: `audit:dep-direction`, `audit:act-readers`, `audit:do-http`, `audit:ui-copy` and `audit:roadmap-ids`. In `apps/nebula-studio-ui`: `audit:urls`, `audit:classes` and `audit:drawn`. In `apps/nebula`: `audit:vapor`. `audit:mesh-vocab` fails today on one line of another task file, `rm28-time-series-cube.md`.

  The scenarios and suites are not run here. Four of the scenarios are new: `waiting-page`, `whose-account-it-will-be`, `someone-else-asked-for-it` and `home-asks-the-app`.

1. **Every page is declared once, and nothing links to a page that is not.** *Builds DI13 and DI14 · D7, D8 and D19. Does G9, and removes B4.* Nothing a person sees changes.
   - **The list** is a new file in `packages/mesh/src/auth`, exported from `@lumenize/mesh/client` so that a page's bundle takes in nothing else. It holds the pages the platform host serves today. Mesh's router makes its `GET` rows from it, and `routeAuthRequest` decides from it which paths are its own. So does `entrypoint.ts`. In `vite.config.ts`, the middleware that serves those pages becomes an exported function of the list, in place of the pattern it matches today. `HOME_PATH`, `ARRIVAL_PATH` and `SIGNUP_PATH` go.
   - **The screens:** `SCREENS` in `auth/routes.ts` becomes a table keyed by the page's name, so a page with no screen does not compile.
   - **The links:** `platformUrl` takes a page's name and any value that page declares for its query: `return_to`, `token` and `everywhere`. The login page also declares `create`, which goes in phase 4 with the form it opens. `scopeUrl` takes a page of ours on that host and, if wanted, one of the dialogs in `FLAGS`. A path that comes from the server, such as a link's `redirect`, keeps going to `leaveTo` whole. `noAppResponse` in `serve.ts` spells its menu's links from the list too, and so do the sign-in and sign-out moves in `mesh-client.ts` and `create-nebula-client.ts`.
   - **`audit:urls`** also fails on the path of a declared page written as text where a link goes: an `href`, or an argument of `leaveTo`, `platformUrl` or `scopeUrl`, in any quote style. `/` is a page too, so a rule about text anywhere would match nearly every line. It reads Studio's templates and code, as today, and now `serve.ts`. A `POST` to a route is no link, so it is left alone.
   - **Success criteria (capable of failing):**
     - `npm --prefix apps/nebula-studio-ui run audit:urls` passes, and fails on each of these when it is added to a file. Today it passes on every one. A `--selftest`, which is new, feeds it all four:
       - `href="/auth/login"` in a template
       - `leaveTo('/auth/logout')` in code
       - `platformUrl(everywhere ? "/auth/logout?everywhere=1" : "/auth/logout")`, as `App.vue` has it now
       - `/home` in the Worker's own HTML
     - `npm run type-check` reads a new file, `apps/nebula/test/frontend/platform-pages.types.ts`, shaped like `packages/resources/test/transaction-outcome.types.ts`. It holds that `platformUrl('/auth/login?create')`, `platformUrl('sign-up')` and a screen table with one page missing are each refused. Vitest strips types, so an ordinary test of this would pass whatever they said.
     - A test adds a page to a copy of the list and finds it in the router's rows, and in what the dev server's exported function serves. It is a lane test, since it asks about a table and no running system. `grep -n AUTH_SCREEN_PATHS apps/nebula-studio-ui/vite.config.ts` prints nothing, so the config has no second list.
     - No page's path is written out by hand: `pages` prints nothing.
     - `every-page-has-a-way-out`, `auth-pages-render`, `logout-everywhere` and `home-lists-every-profile` pass. The last one compares two links with their exact text, which changes here because `platformUrl` spells the whole address.
   - **Mutation note:** taking `/home` out of the list reds `every-page-has-a-way-out` and `npm run type-check`. Leaving a page out of what the dev server's function matches reds its test.
   - **Standing guidance:** `ui-routing.md` says where a page is declared, what `platformUrl` and `scopeUrl` take, and what the audit now refuses.

2. **A new app has a page to wait on.** *Builds DI9, DI15, DI16, DI17 and DI19 · D12, D13, D14, D15, D27 and D28 · RM269 and RM270. Proves C7 and C8, answers B3, and does G10 for every app after the first.* Signup leads here from phase 3.
   - **The page** is `/setup/{app}` on the account's host, declared in Nebula's list of pages. The account's page draws it, with the picture upload, the `_About` save and the Profile save that `App.vue` already has.
   - **The app in the path is read as one slug.** It is decoded and has to pass `isValidSlug`. Anything else gets "no such app" before any host is spelled, a broken escape such as `/setup/%` included. Without that, `/setup/example%2Fx.evil` would spell a link to another site.
   - **Whether the app exists is asked of the Registry,** through `client.scopes.expand` and page by page, before any call to the app's mesh node. A call to a name nobody claimed would create that mesh node.
   - **Who sends people there:** "+ App", an app's row on the account's page, and Home. Each asks the app's host first, and goes straight to Studio when it answers.
   - **One function decides when a host is ready,** `waitUntilHostAnswers`, and `HostWait` uses it as this page does. It wants several answers in a row, with a short gap after an answer and today's two seconds after a miss, so an app that has been up for weeks opens in about a second. One miss starts the count again. `apps/nebula/harness/lib/wait-for-host.ts` follows the same rule, so a deployed scenario no longer leaves on one answer. After ten minutes it says so and keeps asking.
   - **`nameNewApp` goes, and `saveAbout` takes the mesh node to write to.** That is the page's own for the account's parts. For the app's parts, and for "+ App", it is the app's Galaxy, through `client.at` as `nameNewApp` does today. Every write starts from the version that is stored. The first write to a new app may arrive before its page has read one, so it reads first.
   - **The one address to write to** when setup goes wrong is `support@lumenize.io`, a constant beside the page's words (D27). It forwards to Larry already, so there is nothing to set up.
   - **Success criteria (capable of failing):**
     - A new container-free scenario, `waiting-page`, with a real login and the app's host failing as the preamble says. The founder presses "+ App", gives a name, and lands on `/setup/{app}`. A logo and a description saved there are read back from the app's `_About`, beside the name. The record of each names the founder.
     - In it, the host starts to answer. With nothing typed, Studio opens by itself. With a description typed and not saved, the page stays for ten seconds and offers both buttons. "Save and open Studio" stores the text, and "Open Studio without saving" does not.
     - In it, the host answers twice, fails once, and then answers. The page does not leave on the first two. Each limb that fails or holds a request asserts how many, as D28's paragraph says.
     - In it, a picture that is still uploading keeps the page from leaving.
     - In it, a page loaded again offers only what is still empty. A second app's page does not offer the account's logo once there is one.
     - In it, `/setup/nothere` says that there is no such app and links to the account's page. A refused save keeps what was typed and says so beside its part.
     - In it, someone invited to the app alone presses its row on Home and gets the plain wait, on the platform host.
     - `host-wait.test.ts` in the page tests moves the clock past ten minutes, and holds when the wait has gone wrong and that a late answer waits for a press. Its two tests of today expect one answer to be enough, and `shared-app.test.ts` expects three probes, so all three change. This is a lane test because ten minutes have to pass.
     - `apps/nebula/test/chromium/host-wait.test.ts` holds what both waits draw after ten minutes, with the clock moved. `npm test` does not run that project, so the phase runs `npx vitest --run --project chromium` in `apps/nebula`.
     - `view-state.test.ts` refuses `/setup/example%2Fx.evil`, `/setup/crm.dev` and `/setup/%`. It is a lane test, since it asks about a parser.
     - `studio-overlays-by-url` passes. It waits today for `HostWait` on the account's page after "Create", and that wait is now this page.
     - `home-logic.test.ts` holds where each kind of person is sent, since it is a table.
   - **Mutation note:** leaving on the first answer reds the limb with one failure. Writing `{ name }` as the whole `_About` erases the logo. Reading "nothing unsaved" from the text fields alone lets the page leave during an upload.
   - **Standing guidance:** `live-scenarios.md` gains D28's paragraph. The Galaxy bullet of `website/docs/nebula/auth-flows.md` says that the account's page counts the seconds, and now names this page. ADR-021's sentence on the wait for a new account's first app moves with phase 3, which is what moves that wait. Rows RM269 and RM270 leave the backlog, and RM272 names this page as its place.

3. **One form founds an account, and submitting it is the acceptance.** *Builds DI3, DI4, DI5, DI6, DI8's first two and its tenant line, and DI18 · D2, D3, D5, D20, D21, D22, D25 and D26. Proves C2 and C6, and does G2, G3 and G4's first half. Removes B1.* A person gets to the form as they do today, by typing a new email on the login page. Phase 4 adds the other ways. The login page's "Create a new account" and `claim-universe` go on working beside it until phases 4 and 5 take them out.
   - **The stored shapes** all change here, in migrations 28 and up. `MagicLinks.purpose` admits `signup`, which needs the table dropped and created again, since SQLite cannot change a `CHECK`. A link's row records when it was cancelled and when it was reported. A ticket's row records the membership, the account and the app it made.
   - **`POST /auth/signup-ticket/read`** answers with the email and the nickname on file, and is the first of phase 4's routes. The ticket's cookie is hidden from the page, so without it the form could not show or send the email. `turnstile-by-credential.test.ts` lists it with its credential.
   - **The Registry's `claimUniverseWithTicket` does DI5's step 1 in one transaction:** the checks and the cap, the three scopes, the accepted membership, and the ticket's record of what it made. It also ends the email's other tickets, spends the signup link it came through and cancels the others.
     - **The acceptance is the same code `acceptMembership` runs,** so there is still one writer. Its synchronous part becomes a private method that both call inside their own `transactionSync`. Its credential here is `'signup-ticket'`, and it marks the email as proved. `#convergePendingClaims` awaits, so both run it after that transaction, until phase 5 deletes it.
     - **The cap is checked before the first write,** so it compares with `>=`, as `createGalaxy` does. `acceptMembership` compares with `>`, because it counts a claim's app already written. An email with no row owns nothing.
     - **Every refusal is a typed result,** and `SIGNUP_REFUSALS` holds its words. `galaxy_cap` and a missing or wrong email are new. So is a blank name, which the Worker refuses before it calls.
     - **A ticket whose account is gone is refused as expired.** Its owner deleted the account within the hour.
   - **The Worker then does steps 2 to 5 in order,** through the half of `settleAcceptance` that carries out an acceptance's answer, which is split from the half that asks for one. The clearing and the certificate order stay the hooks they are. The scopes come from the Registry's answer and never from the form, so an app address edited since the first press changes nothing. The whole run is handed to `waitUntil`, imported from `cloudflare:workers` because the route table is built once and has no request's context.
   - **The answer** names the account and the app, and the page spells the waiting page from them. It sets the account's refresh cookie and leaves the ticket's cookie, since a second press needs it.
   - **A held name** is a value in the own storage of the account's or the app's mesh node, with the `sub` it was typed for. The Resources plane keeps it, since both classes compose one.
     - **Left** by a new hook in `ScopeLifecycleHooks`, through a `@rawRpc()`-decorated method on each class. It holds nothing where the `_About` already has a name. A failure is logged as an error and never thrown, as the certificate's wake is. Three files implement those hooks: `scope-lifecycle-hooks.ts`, and `test-worker-and-dos.ts` and `test-auth.ts` in Mesh's tests.
     - **Given back** by a member of the plane's `requests`, behind the `@mesh()`-decorated `resources` getter both classes have. It answers only the `sub` stored with the name, and tells everyone else, an admin too, that nothing is held. `galaxy-resource-surface.test.ts` gains it.
     - **Dropped** as an `_About` with a name commits, in the plane's own commit path.
   - **Who asks for a held name:** the waiting page, the account's page and Studio, each only when the `_About` it has loaded has no name. Each saves it with the person's own token. Their `?about` form opens by itself only once the answer is that nothing is held, or the question failed. That decision is in `about-form.ts`, with the ones it has. If someone else saved a name first, the held one's save is refused as a conflict and the page shows theirs.
   - **Logging out** ends the ticket in this browser, whether or not a refresh cookie came with it. Today `handleLogout` asks the Registry for nothing without one.
   - **The form** is `SignupScreen.vue`, with the names, the addresses `slugFromName` makes from them, and DI8's words. DI8's words stand in one module beside the labels Account, App and Tenant.
   - **Success criteria (capable of failing):**
     - `signup-to-first-app` is rewritten around the new form, in a real browser with its real cookie. A new person types one email, presses the link's button, and fills in the one form. They land on the waiting page and then in Studio, and no other form or dialog is shown to them. The account's name, the app's name and the nickname are each read back where they show, and each name's record holds that person's own claims.
     - In it, "Northwind Traders" fills in `northwind-traders`. An address the person then edits does not follow the name again.
     - In it, the page is closed as the form's answer arrives. The person opens the account's page, and then Studio, and is asked for no name.
     - In it, these refusals leave every field as it was: an address someone else holds, an address that cannot be used, and a ticket for another email than the form shows. The person refused the first one is an invited member of that account.
     - In it, the waiting page's socket is stalled before the save of a held name is answered, by the stall form of `holdFrames`. The app's host answers meanwhile, and the page stays until the save lands.
     - In it, a second tab saves the account's held name while the waiting page's frames are held, so the page's own save is refused as a conflict. It shows the name and opens no form.
     - A page test holds DI18's words for every refusal, the expired ticket and the cap included. It is a table, and the scenario would need an hour for one and twenty apps for the other.
     - In the auth lane, the same ticket sent twice gives one account, a session each time, and one clearing. The second time it names another app, and the certificate and both names still go to the first one. With another address for the account it is refused, and no second account exists. The hooks are recorded, since a Worker that dies between two steps can't be made in a scenario.
     - In the auth lane, two tickets were taken before the account was made. The one that was not used is refused as expired. A third, issued by the Registry afterwards, gets "You already have this account". Neither answer has a `Set-Cookie`. No route gives a founded email a ticket until phase 4, so this test calls `issueSignupTicket` itself.
     - In the auth lane, the Worker fails after each of steps 1 to 5 in turn. The same form sent again ends with the person signed in, the certificate ordered and both names held. It does no second clearing.
     - In the auth lane, the first press is held inside its clearing while a second one runs to its end. When the first is let go, both names are held and the certificate was ordered after the clearing.
     - In the auth lane, the acceptance is made to fail inside the transaction, by a SQL trigger on `Memberships` that raises when `acceptedAt` is set. No scope or membership is left and the ticket still works, so the same form sent again founds the account.
     - In the auth lane, someone who owns as many apps as one person may is refused, and someone one short of that is not. A form is refused when its email is not the ticket's, when it names no email, and when any of its three names is blank. No refusal leaves a row.
     - In the auth lane, the email reads as proved once the account is made, and not before.
     - In the auth lane, a ticket works at 59 minutes and not at 61. Logging out ends the ticket this browser holds, with no refresh cookie sent. "Log out everywhere" ends a ticket held in another browser.
     - In the baseline lane, a second admin of the account asks for the held name and gets nothing. After either of them saves a name, the first person gets nothing too, even once a later save clears it. It is there because the second admin has to ask between the signup and the save.
     - `pages-ask-for-names` passes, since this changes when the `?about` form opens by itself.
     - These drove the old form, and are rewritten with their reason in the commit:
       - `certificate-wake` limb 2 and `claim-lifecycle` limb 6, which send the ticket's form and then press Accept on Home. No Accept follows it now, so the first asserts the wake that the form itself caused.
       - `signup-one-email` limb 5.
       - In Mesh's tests, `signupClaim` in `test-helpers.ts`, the `claim` of `signup-ticket-and-coming-soon.test.ts`, and the cases that use them.
     - In the auth lane, the log's record of the acceptance names the email, the membership and the credential, and holds no `recordedClaims`.
   - **Mutation note:** clearing after step 5 loses both names. Taking the email from the form founds an account for someone else's mailbox. Answering "resumed" for any membership at the address signs an invited member in. Giving a held name to anyone with dominion reds the baseline test. Removing the `transactionSync` reds the test with the trigger. Taking the app from the form reds the ticket sent twice. Leaving a held name out of what the page counts as unsaved reds the stalled save.
   - **Standing guidance:** D20's words go into ADR-012, `docs/vision/auth.md` and `security.md`. ADR-021's sentence says that the wait runs on the account's host. `website/docs/nebula/auth-flows.md` says twice that a signup by ticket is accepted on Home, which stops being true. Row RM13 says where a founder's nickname comes from now.

4. **Every way in leads to that form, and it always shows whose account it will be.** *Builds DI1, DI2, DI20, DI21, DI22, DI24, DI25 and DI26 · D4, D9, D16 and D17. Proves C4, and does G1 and G5.* The "Create a new account" half of `LoginScreen.vue` goes here, and the login page's `create` value with it. Its server half goes in phase 5.
   - **`signUpInBrowser` in `apps/nebula/harness/lib/browser.ts` moves first.** It presses the button this phase removes, and about a dozen scenarios sign up through it. It goes through the new form and ends in Studio, as today. Three of them pass `later` to get an account and an app with no name: `pages-ask-for-names`, `studio-shows-names` and `escape-closes-dialogs`. The form requires both names, so for them the helper saves each `_About` again without one, through the owner's own Client.
   - **New routes under `/auth/`,** each with one credential. The rate limiter and the same-origin rule guard every one, as they guard today's:

     | Route | Credential | What it does |
     |---|---|---|
     | `POST /auth/email-signup-link` | none, so Turnstile | Mails a signup link, and answers the same for every email |
     | `POST /auth/signup-ticket/from-link` | the link's token | Gives a ticket, and refuses every kind of link but `signup` |
     | `POST /auth/signup-ticket/from-session` | one refresh cookie, named by its scope | Gives a ticket for that membership's email |
     | `POST /auth/signup-ticket/read`, from phase 3 | the ticket | Gains the accounts the email founded, and whether the ticket has made its own |
     | `POST /auth/signup-ticket/drop` | the ticket | Ends it and expires the cookie |

   - **`from-session` refuses a session that someone else opened,** by the stored record's `actor`, and accepts one whose membership is still pending. It takes the cookie from `membershipCookie`, as Home's Accept does.
   - **Each trade is one call to the Registry,** which checks the link or the session and writes the ticket with no `await` between. The Worker makes the ticket and sends its hash. Between two calls, a report or a "Log out everywhere" could cancel every ticket and then see one written.
   - **No route takes another kind's link.** `lookupLink` and `consumeLink` refuse a `signup` link with a reason of its own and leave it unspent. So opening a signup link never makes the superuser's first membership either, as a sign-in link does.
   - **The accounts an email founded** are the universes where it holds an accepted admin membership that nobody invited it to. The platform's own scope is not one, and neither is a tenant's Star.
   - **Home's summary names an email beside each membership it lists.** Its groups are Profiles today, and a membership waiting to be accepted is only a scope, so neither says which email to found with. The Registry looks it up by `sub`.
   - **The page asks in DI21's order:** the link's token if the URL holds one, then the ticket, and then Home's summary, to learn which emails are signed in. A function works out which view to draw from those answers, and the template draws what it says.
   - **"New account" on Home** makes the trade as it is pressed and then goes to the page. With several emails signed in, it drops any ticket and lets the page ask.
   - **The email:** `EmailMessage` gains a `signup` kind, with a subject, a body and a message for a failed send of its own. Its link is `/auth/signup?token=…`. `extractMagicLink` in `tooling/email-test` finds that link as well as today's. It is sent through `#deliverMagicLink`, which stays the one place that hands a link back in test mode, and it names `SCOPELESS_INSTANCE_TAG`.
   - **Success criteria (capable of failing):**
     - `signup-one-email` is rewritten. A new person gives an email and nothing else, gets one letter, and opens it straight onto the form. The token is out of the address bar and out of the browser's history. Loading the page again keeps the form. No second letter comes.
     - In it, opening the link three times leaves it working, and no account, membership or proved email exists until the form is sent. Afterwards the link opens DI26's line, with a link to the account for the browser that is signed in.
     - A new scenario, `whose-account-it-will-be`, with two real mailboxes. Someone signed in presses "New account" on Home and founds a second account with no second letter. The tab on their first account then refreshes its token and gets the same `sub` as before.
     - In it, two emails are signed in and neither has a ticket. The page lists both, and picks neither.
     - In it, a signup link for the second email is opened in another tab. The first tab's form then says whose page it was, and founds nothing.
     - In it, "Use a different email" goes to the email field and drops the ticket. A tab on each account still refreshes to the `sub` it had.
     - In it, someone invited to an app presses "New account" and reads DI24's heading above the form.
     - In it, an email that is an account's admin gives a ticket from its signup link. The answer sets no refresh cookie, and the form names the account it founded.
     - In the auth lane, `from-link` refuses a sign-in link, an invitation and a claim's link, and the sign-in route refuses a signup link. None of them is used up by it.
     - In the auth lane, `from-session` refuses a persona's session under any cookie name. It takes one whose membership is still pending, and leaves that membership pending. `turnstile-by-credential.test.ts` lists each new route with its credential.
     - In the auth lane, each trade's Registry method is called with a link that was just cancelled, or a session that was just logged out. It refuses and writes no ticket.
     - In the auth lane, `email-signup-link` gives the same answer to a stranger, to a member and to the superuser. Trading the superuser's signup link leaves no `_platform` membership.
     - In the auth lane, `read` lists no account for the superuser or for a tenant's founder, one for an account's founder, and none for an admin that founder invited.
     - In the auth lane, Home's summary gives the email of each membership, for two emails in one account and for a browser whose one membership is pending.
     - The page tests hold which view is drawn for each set of answers, since it is a table.
     - `failed-send-says-try-again` gains a limb for the signup letter, whose failed send says so and whose second try works once mail does.
     - `home-lists-every-profile` presses "New account" where it follows a link today, and its sign-in page control moves off the fields that go.
     - `auth-pages-render` limbs 1 and 2 open the half of the login page that goes, and draw the signup page's two views instead.
     - It passes, and so do `links-sign-nobody-in`, `links-sign-in-once` and every scenario that signs up through `signUpInBrowser`. `grep -rln signUpInBrowser apps/nebula/harness/scenarios` lists them.
   - **Mutation note:** requiring an accepted membership in `from-session` reds its pending case. Letting `from-link` take a sign-in link reds its lane test. Leaving out the email the form shows lets the second link's email found the first tab's account. Reading the session before the ticket reds the limb where the last press decides.

5. **Nobody can hold an address with an email that is not theirs.** *Finishes D4. Proves C1 and C3, and removes B2.* `POST /auth/claim-universe` goes, with everything that existed only for it.
   - **The shared helpers move first.** Today each one posts the claim and hands back its link, for the caller to accept. Submitting the form is the acceptance, so there is no link to hand back. The new ones ask for a signup link, trade it, send the form, and hand back the session:
     - In `apps/nebula/test/lib/email-login.ts`, a helper that founds an account takes the place of `requestUniverseClaim`. `provisionAndLogin` uses it, and so do nearly all scenarios through that.
     - In Mesh's `test/auth/test-helpers.ts`, `foundUniverse` does it itself, so its many callers need no change. `claimUniverse` goes, and so do its namesakes in `apps/nebula/test/test-helpers.ts` and `scope-names.test.ts`.
     - `packages/mesh/test/browser/auth-bootstrap.ts` posts the claim itself, and moves too.
     - A run on one test file and one scenario comes before the rest.
   - **What goes from the Registry:** `claimUniverse`, `#convergePendingClaims`, `#isUniverseAccepted`, the Universe's half of `#pendingFounderRefusal`, and the use of `#resumeClaimIfOwner` for a Universe. The cap check in `acceptMembership` goes with them, and the `refused` answer it gives, since only an account's pending claim could meet it. `claim-star` keeps all it uses.
   - **What a pending claim was used for in a test:**
     - A test that wanted a founded account uses the helper.
     - A test that wanted a membership still waiting to be accepted gets one from an invitation, or from `claim-star` where it has to be a founder's.
     - A test that only ever described an account nobody had accepted goes. The builder lists each one in the commit, with the reason.
   - **The scenarios that ask for a claim's letter themselves** each need more than the helper:

     | Scenario | What it did | What it does now |
     |---|---|---|
     | `galaxy-cap` limbs 3 and 4, `links-sign-in-once` limb 3 | Accepts a claim past the cap, on the link's page and on Home | The form is refused at the cap, writes nothing and wakes nothing |
     | `auth-pages-render` limbs 3, 4, 5 and 7 | Opens the consent card from a claim's letter | The card from a `claim-star` letter, the one kind of claim left |
     | `claim-lifecycle` limbs 1, 2, 6 and 7 | An account pending, then accepted, then superseded | The Star's half of each, and the form's own record. Limb 7 goes, since nothing is superseded |
     | `logout-ends-every-host`, `hosts-and-frames` | The superuser claims an account, and that link also gives them their `_platform` cookie | They found it through the form in the browser. Where a limb needs the `_platform` cookie, they then sign in by a sign-in link |
     | `signup-one-email`, `links-sign-nobody-in`, `display-names-reach-subscribers` | People with accounts of their own, by a letter tagged with the account | The helper, or the form where the limb is about the page. A signup letter is tagged `_scopeless` |
   - **Success criteria (capable of failing):**
     - `claim-docs` and `claim-private` print nothing. `claim-code` prints one line, the test below that asks for the 404. `grep -rn requestUniverseClaim apps/nebula packages --include='*.ts'` prints nothing outside `node_modules`. The generated `platform-embed.ts` is generated again first.
     - `POST /auth/claim-universe` answers 404 on the platform host, as an unknown path does. That is in the auth lane, since it asks about the route table. `turnstile-by-credential.test.ts`, `route-guards.test.ts` and `entrypoint-routing-contract.test.ts` use this route as the one they know must exist, and take `claim-star` in its place.
     - `npm test` passes in `packages/mesh` and in `apps/nebula`, and each prints its count of test files, set against the count before this phase.
     - `drive.ts all --fast` passes, since this changes how nearly every scenario gets its account. Two more pass by name, because they need Docker: `build-box`, which names the route, and `first-app-built`, which uses the helper.
     - `failed-send-says-try-again` fails a `claim-star` letter where it failed a claim's.
     - `galaxy-reset.test.ts` passes. A fresh claim now leaves the app's name held, and a reset one holds none. So the test saves the name on both sides, as the waiting page does after a claim and the lease does after a reset. It then compares with each owner's `sub` replaced by a placeholder, as it replaces the app's name today.
     - An account whose only admin is demoted takes an invitation and a new app from the platform admin. Today it refuses both (RM273). It is in the auth lane, since no page demotes anyone.
     - `claim-lifecycle` still founds a tenant's Star by `claim-star`, and a Star nobody has accepted still refuses an invitation.
   - **Mutation note:** leaving the route's row in the table reds the 404. Taking the Star's half of `#pendingFounderRefusal` with the Universe's reds `claim-lifecycle`.
   - **Standing guidance and rows,** most of them named in § *Relationships*. In `docs/vision/auth.md`: the example under R1 that shows two routes, R4's list of which credential each route takes, and § *What authenticates each route*, all with phase 4's routes in them. ADR-016 § *In scope today*. `raw-comm.md`'s line on the claims the router forwards, which becomes one claim. `security.md`'s line on what calls `#deliverMagicLink`, which gains the signup letter's route. `website/docs/nebula/auth-flows.md`, whose first diagram is drawn again. Rows RM267, RM273, RM283, RM300 and RM303, `on-hold/turnstile-on-in-prod.md`, and the first invites in `roadmap-pre-alpha.md`.

6. **Someone who never asked for our email can tell us.** *Builds DI23 · D18 and D23. Does G11.*
   - **The page** is `/auth/report?token=…`, in the list of pages. It drops the token from the address bar, and does nothing until its one button is pressed.
   - **The route** is `POST /auth/report`, whose credential is the link's token. It reads the link's row after it has expired, for a week from when it was asked for. That is `expiresAt` less the link's thirty minutes, which every kind but an invitation shares. The read compares the time itself and does not count on the sweep. It is its own read, and no other route uses it, since every other one treats an expired link as absent.
   - **One transaction does all a report does:** it marks the link, cancels the email's unused links and its tickets, and hands back what to log. A link already marked changes nothing and logs nothing, and gets the same words.
   - **An invitation is the one exception.** Its token gets the words for a link we do not know, and changes nothing. Every other kind can be reported, a tenant's `claim-star` letter included, since a stranger can cause that one too.
   - **The hourly sweep** keeps every link's row but an invitation's for that week. An invitation's row goes when it expires, as today. The JSDoc on `#sweepAndRearm` says that nothing live reads a row it deletes, and now says why that is still so.
   - **The line in every letter but an invitation's,** and the link beside the email on the form while the page still holds the token. The report's link must be neither the one `extractMagicLink` finds nor the one in the letter's auth-link header.
   - **Success criteria (capable of failing):**
     - A new scenario, `someone-else-asked-for-it`. A stranger types someone's email into the signup page. The person follows the letter's report link. Opening the page logs nothing and leaves the signup link working. Pressing the button stops the link, and stops the ticket already traded for it in the stranger's browser.
     - In it, the Worker's log has one line at error level with the email, when the link was asked for, and whether it was used. Pressing again adds none. The line holds no token and no URL.
     - In it, a sign-in email carries the same line, and an invitation does not. A report leaves an invitation to that email working.
     - In it, a link that was already used is reported, and the page says to sign in and log out everywhere.
     - In the auth lane, a link is reported, a new sign-in link is asked for, and the first link is reported again. The new link still signs in.
     - In the auth lane, a report of a `claim-star` letter cancels its link. A report with an invitation's token changes nothing and logs nothing.
     - In it, the form's own "I didn't ask for this" opens the same page, and is gone after a reload.
     - In the auth lane, a report works at six days and not at eight, for a link that expired after thirty minutes. That link still gives no ticket and signs nobody in. The test at eight days runs before any sweep, and after one the row is gone.
     - Every existing scenario that reads a letter still opens the right link: `links-sign-in-once` and `invite-consent`.
   - **Mutation note:** reporting on the page's `GET` reds the first limb. Reading through `lookupLink` makes the six-day report unknown. Sweeping on `expiresAt` alone does the same. Leaving the week to the sweep reds the eight-day report. Dropping the mark on the row logs twice and stops the new link.
   - **Standing guidance:** rows RM284 and RM307 gain a few reports as their trigger. R4 and § *What authenticates each route* in `docs/vision/auth.md` gain the route, and so does `auth-flows.md`.

7. **Nobody is sent to an empty page, and an invitation says who and which email.** *Builds DI7, DI8's tenant line in App settings, DI10, DI11, DI12 and DI27 · D1, D10 and D11. Proves C5, and does G4's second half, G6 and G8.*
   - **An app's host** answers `HEAD /` with 200 or 404, as it does now. It adds `Access-Control-Allow-Origin` with the platform host's origin and nothing else, on both answers. The value is the same for every asker, so it needs no `Vary`. No credentials are asked for or allowed.
   - **Local vite must not add its own.** Where an answer has no such header, vite adds one that lets any local origin read it. A Worker that forgot the header would then pass here and fail deployed. So `vite.config.ts` sets `server.cors` to `false`.
   - **Home** asks each `.dev` workspace and tenant the person is a member of, all at once, each with a few seconds to answer. `/` and the link's page both decide through one function, from the memberships and the answers.
   - **`ConsentModal.vue`** splits into the card, which holds the words and the button, and a `Modal` around it for Home. The link's page and the login page draw the card alone. The email comes from the link's lookup, and on Home from the summary (phase 4). The login page gets it from `POST /auth/pending-membership`, whose answer has no email today and gains it.
   - **"Sign in to accept"** leads to a login whose letter returns to the login page, which then shows the invitation. The app's own host could not send the person there. One with nothing built runs no code of ours, so it never finds out that they have no session.
   - **`AppSettings.vue`** moves onto `Modal` and gains the tenant's explanation beside the list of them.
   - **Success criteria (capable of failing):**
     - A new scenario, `home-asks-the-app`, with two real logins. Austen's one membership is a `.dev` workspace with no build, and signing in leaves her on Home, with the row's words. The same is so when she accepts its invitation.
     - `app-chats-open`, which already builds an app and invites people to its `.dev`, gains the other half. One of them signs in with no page to return to, and `/` takes them straight in. The new scenario then needs no container.
     - In it, the page's request to the app's host is held and gets no answer. Home shows within a few seconds, says that it could not check, and the row still opens.
     - In it, another account's page asks the same `HEAD`, and the browser refuses it the answer. That page's own content policy lets it ask, so only the header can refuse. An app's page could not show this, since its policy stops the request first.
     - In it, someone who signs in from the app's own address goes back there, build or none.
     - `invites-land-on-their-host` meets an invitation on the login page, and reads there which email was invited.
     - `invite-consent` finds the invitation on the link's page with no dialog role and nothing behind it, and on Home as a dialog with a name. Both say which email was invited, and both still say "(supplied by the sender)".
     - In it, a browser with no session for a waiting invitation reads "Sign in to accept". Pressing it ends, by a real letter, with the invitation accepted.
     - `words` prints nothing, and `npm run audit:ui-copy` passes. The builder also reads each "account" on these pages, as DI7 says.
     - `serve-app.test.ts` holds the header's exact value on a 200 and on each 404. `home-lists-every-profile`, `invites-land-on-their-host`, `studio-app-settings`, `superuser-front-door` and `escape-closes-dialogs` pass.
   - **Mutation note:** answering `*`, or with the asker's own origin, lets the other account's page read the answer. Leaving the header off reds the first limb, once vite no longer adds one. Asking about a Studio host sends an app's admin to wait on Home. Leaving the time limit out leaves the page empty while a host hangs.
   - **Standing guidance:** `docs/vision/auth.md` and `auth-flows.md` say where a login lands. Row RM199 keeps what DI10 does not settle, and RM419 loses its two dialogs.

8. **It works deployed, and the roadmap says what it changed.** *Proves what no local run can: a real certificate's wait, the pages' strict policy, and Workers KV.*
   - **Success criteria (capable of failing):**
     - `npm test` and `npm run type-check` pass at the repo root. `drive.ts all` passes locally, and a scenario that fails and then passes with nothing changed is reported as a flake.
     - `deploy-test.sh` ends with `Test worker live and matches HEAD`. The scenarios that phases 1 to 7 wrote or changed then pass deployed, named in one `drive.ts` command so that `--rerun` works. Before it starts, the builder counts the ones that claim an app, since each orders a certificate, and reads the orders line of the last deployed run.
     - `waiting-page` and `signup-to-first-app` run deployed with no request failed by the scenario. Each prints how long the wait was, and Studio loads with no certificate error. A limb that fails or holds requests runs on a local stack alone, and prints that it was skipped here.
     - No page logs a refusal by its content policy. The new `HEAD` from the platform host to an app's host is the one to watch.
     - A scenario that fails is run on the commit before this build, before it is called this build's.
     - `node scripts/issues.mjs --worker test-nebula --since <the pass's start>` shows no new issue but the reports that `someone-else-asked-for-it` made on purpose, or each one is explained.
     - Each row and file that § *Relationships* names says what is true now, or is gone where this task did all of it. `npm run audit:roadmap-ids` passes, and RM422 moves to the roadmap's list of what is done.
   - **Then Larry walks through it by hand** on `lumenize-test.dev`, as he was doing when this began. He does it in a browser with no superuser session, since one of those is asked for both names again (DI5).

## Non-goals

- **Offering "Build your own app" to people who came for someone else's.** RM425 has it (D24).
- **Holding several emails as one person.** RM278 has it. Home shows them as separate groups until then.
- **An app's own signup for its tenants.** Rows RM267 and RM347 of [roadmap-backlog.md](../roadmap-backlog.md) have it, and `claim-star` stays as it is.
- **Turning Turnstile on in production,** or choosing real numbers for the rate limit. RM283 and RM284 have them. The new open route carries the same guards as today's.
- **Leaving an app, or removing someone from one.** RM423 has it.
- **Billing, and any limit on an app built for one person** (D6).
- **Safari's half of RM123.** It waits on RM121.
- **Asking during the wait what the app should do.** RM272 has it.

## Build notes

Written as each phase closed. Mutation checks ran in throwaway copies of the tree, several at once, with `scripts/mutate.mjs`.

### Phase 1: every page is declared once

**What was built beyond the phase's words**

- **`audit:urls` reads three files outside Studio, not one.** `mesh-client.ts` and `create-nebula-client.ts` send a page to sign in and out, so it reads them beside `serve.ts`. It also reads the argument of `location.assign`. Its `--selftest` holds the cases asked for, among 17.
- **A page reads its query through a function too.** `pageQuery('login', 'return_to')` in `view-state.ts` takes the name the page declares, so a link and the page it opens cannot spell one differently.
- **One function turns a path back into a page.** `platformPageAt` matches exactly, as the Worker's router does. The auth screens used to accept `/auth/login/`, which the Worker answers with a 404. They no longer do.
- **`apps/nebula`'s `npm test` now runs `audit:urls`,** so a link spelled by hand fails a suite and not only an audit someone has to remember.
- **The lane test became two.** The router's rows are asserted in the auth lane, and the dev server's function in `apps/nebula/test/offline`, since neither package can import the other's source.

**For the human:** nothing.

**Retro notes**

- **A mutation survived because nothing passed a click's event to `client.logout`.** A template that writes `@click="client.logout"` does pass one. The event's own `isTrusted: true` would have become `?isTrusted=1` in the address. `client-logout.test.ts` now has that case.
- **DI14 says a page whose path holds a value is a function. Phase 2 declares it as a pattern string instead,** `/setup/:app`. The audit builds its search from the paths, and a function has none to read. A string can also be read backwards, to find which app an address names.

**Close-out notes:** the random file for `/simplify` was `packages/mesh/src/auth/verify.ts`. It changed comments only, in a commit of its own.

**Runs:** the whole of `packages/mesh` (1191 passed) and of `apps/nebula` (2073 passed). The four scenarios the phase names passed locally. No full sweep ran, since the phase names none.

**Mutations, all caught**

| What it guards | Mutations |
|---|---|
| The router and the paths it owns | `rows-by-hand` · `route-no-list` · `route-no-prefix-length` · `route-loose-prefix` · `page-at-trims` |
| What a link spells | `query-dropped` · `flag-off-spelled` · `logout-passes-event` · `client-spells-it` · `exempt-widened` |
| The dev server | `vite-leaves-one-out` · `vite-any-method` · `vite-any-host` |
| The audit | `audit-no-href` · `audit-no-calls` · `audit-no-brace` · `audit-no-dollar` · `audit-no-assign` |
| The types, through `npm run type-check` | `type-no-home` · `type-wide-page` · `type-wide-query` · `type-wide-screens` |

The scenario has one too: with `/home` out of the list, `every-page-has-a-way-out` fails at its second limb, waiting for Home.

### Phase 2: a new app has a page to wait on

**What was built beyond the phase's words**

- **RM270's cause is found, and the fix is in the probe.** A probe with `fetch`'s default credentials opened one connection, and the page's own move then opened another, which could meet an edge that had not taken up the certificate. Measured 2026-12-28 on a deployed app: with `credentials: 'include'`, the move used the probe's connection. So the probe sends them. Several answers in a row stay as DI16 asks, since they show that the edge has settled.
- **The page drops itself from the history when it leaves.** Back from Studio then returns to the page the person pressed the app on. Kept in the history, it would have sent them forward to Studio again.
- **The page's decisions are named functions with tests of their own:** which page an account's host draws (`stageModeOf`), and when the setup page leaves (`setupStage`). Each was the order of a template's branches at first.
- **Studio's vite lists `@vue/reactivity` as a dependency it loads at the start.** Vite found it late on a cold start and reloaded every open page. The page behind an emailed link then forgot where it was going, and sign-up hung.
- **The browser tests' vite has the icons plugin,** since a page those tests draw imports an icon for the first time.
- **A mailed link's page keeps the plain wait.** The server names where a link goes, and that page holds no list of what the person may write. `HostWait` makes each page that uses it say whether it has a setup page to send to, so one cannot be forgotten.

**For the human:** nothing.

**Retro notes**

- **My own type-check script did not check the harness,** so a scenario called a method that does not exist and failed only when it ran. The script now covers it.
- **A mutation survived on a guard that did nothing.** `onOverdue` checked whether the wait had been given up. A wait given up ends within one probe and clears its timer, and nobody is left to see a late one. The guard is gone.
- **Vite's dev server answers `/setup/%` with a 500 of its own,** before any page of ours. The scenario types `/setup/no%20slug` instead, and `view-state.test.ts` holds the broken escape.

- **A scenario's mutations can run several at once.** Each copy of the tree boots its own stack, with its own `WRANGLER_REGISTRY_PATH`. Eleven runs of `waiting-page` over three copies took five minutes, and none disturbed another. Two stacks from one checkout still collide.

**For phase 3**

- `changeAbout` reads what is stored just before it writes. A held name has to be written from the version the page loaded, so that someone else's change is refused. It takes that version as an argument.
- `{ bindingName: 'GALAXY', instanceName }` is spelled in `App.vue`, `SetupPage.vue` and `UniverseView.vue`. It becomes one function.
- `setupPart` takes the values it starts with, so a held name is an ordinary part.
- `asksForName` is told that something else asks for the name, in place of `App.vue` handing it no entry.

**For phase 7**

- `HostWait` pushes a history entry even when nobody pressed anything, so Back to `/` moves forward again. It should replace the entry when the wait began by itself. This was read in the code, not driven.
- `/`, Home and a link's page each decide between the setup page and the plain wait. One function should decide it.

**Close-out notes**

- RM269 and RM270 are out of the backlog, and RM272 names this page as its place.
- The random file for `/simplify` was `apps/nebula/src/agent-turn.ts`. It is unchanged, because most of the agent scenarios run through it and an edit would have widened this phase's run.
- `/simplify` proposed a few things that are not done. The page could start its probes before the list of apps arrives, which saves about a second on a rare reload. It could load the setup page's code only when needed, which saves 3 KB.
- If the account's list of apps fails to load, the account's page and this one stay on their spinner until reloaded. The account's page did this before.
**Runs:** `drive.ts` with the nine scenarios that open a page this phase changed, all passed: `waiting-page` · `studio-overlays-by-url` · `pages-ask-for-names` · `signup-to-first-app` · `account-and-app-names` · `home-lists-every-profile` · `every-page-has-a-way-out` · `escape-closes-dialogs` · `app-chat-page`. **`app-chat-page` flaked once:** its `wrangler dev` could not start, since its port was taken. Browser tests were running beside it, and picked ports at the same moment. It passed on its own with nothing changed. The whole of `apps/nebula` passed (2099 tests), and so did its `chromium` project. No full sweep ran, since the phase names none.

**Mutations, all caught.** `hw-no-overdue` and `hw-sleeps-on` survived at first, and each led to the change the retro notes name or to a stronger assertion.

| What it guards | Mutations |
|---|---|
| When a host is ready | `hw-one-answer` · `hw-no-restart` · `hw-long-answer-gap` · `hw-short-miss-gap` · `hw-asks-the-page` · `hw-relative-asked` · `wh-one-probe` · `wh-no-reason` |
| What a wait says, and when it stops | `hw-no-overdue` · `hw-overdue-early` · `hw-says-each-miss` · `hw-asks-after-gone` · `hw-sleeps-on` · `hw-late-miss-shown` |
| Which page is drawn, and when it leaves | `sp-mode-*` · `sp-exists-*` · `sp-stage-*` · `sp-leaves-*` |
| What a part offers and saves | `pt-*`, among them `pt-whole-value`, which erases the logo · `af-named-asks` |
| Who is sent where | `hl-plain-member` · `hl-any-admin` · `hl-app-admin` · `hl-any-tier` · `vs-any-text` · `vs-throws` · `vs-any-page` |
| What both waits draw | `ch-late-moves` · `ch-no-overdue` · `ch-probes-on` · `ch-no-address` · `ch-setup-ignored` · `ch-host-press` · `ch-setup-press` |
| `waiting-page`, limb by limb | `l1` writes only what changed · `l2` leaves its entry in the history · `l3` leaves on one answer · `l4a` forgets what is unsaved · `l4b` offers what is filled in · `l5` opens without saving · `l6` forgets the upload · `l7` saves over a newer version · `l8` calls an app nobody made · `l9a` never sends to the setup page · `l9b` sends everyone |

### Phase 3: one form founds an account

**What was built beyond the phase's words**

- **A held name survives a change to something else.** Someone may save a logo while the waiting page saves the name. The page's save is then refused as a conflict, and it saves again over the newer version. It stops only when that version has a name.
- **One function says what counts as a name.** `nameOfAbout` in `@lumenize/resources` takes a blank name for none. The mesh node uses it to drop a held name, and each page uses it to decide whether to ask for one.
- **A refusal names the field it is about.** `SIGNUP_REFUSALS` holds a status, the words and the field of each. The page shows the words beside that field, and else above the button.
- **The page writes with `saveAbout`, and `changeAbout` reads first.** Phase 2's note said that `changeAbout` would take a version. A held name's save takes the version it was made from, so it has a function of its own.
- **The waiting page offers the nickname too,** when the Profile has none, since DI5 has it ask for one that was not saved.
- **`#getIdentityScopeIncludingPending` is private to the Registry now.** Its last caller outside read a Profile through it, and the Registry's answers carry the `profileId` instead. `security.md` says so.

**For the human:** nothing.

**Retro notes**

- **A test held the safe shape.** "An invited member of that account counts as someone else" was tested with a plain member, whom another condition already kept out. With `invitedBySub IS NULL` taken away it stayed green. It now has an invited admin too.
- **A mutation that loops for ever reads as a survivor.** A test whose save always conflicts spun until its worker died, and `mutate.mjs` called that a pass. The test's second save now succeeds, so the count says what went wrong.
- **Two sessions shared this checkout.** The other one's scenarios ran here for about an hour, so this phase was simplified in a copy of the tree and copied back between them. Its files are not in this commit.

**For phase 4**

- `already_yours` works out whether an email founded an account in a query of its own. The read route needs the same rule for a list, and the two become one.
- `signup-one-email` still says "slug screen" in its fourth limb, which the rewrite replaces.
- `linkIn` and a local `until` are written twice, in `pages-ask-for-names` and `studio-shows-names`. Both scenarios move to the new helper.

**Close-out notes**

- **Accept on the link's page and on Home could still be cut short by a closed tab.** D26 hands the signup form's work to `waitUntil`, and those two ran the same steps without it. § *What the last reader found* closed it.
- **Things `/simplify` proposed and this phase left alone:**
  - Recording the session inside `claimUniverseWithTicket`. DI5 makes signing in a step of its own.
  - Writing the nickname beside the clearing and not after it. It saves a few hundredths of a second.
- The random file for `/simplify` was `apps/nebula/src/star.ts`. It is unchanged, since every scenario of an app's agent runs through it and an edit would have widened this phase's run.
- If `client.scopes.expand` fails, the account's page stays on its spinner until it is loaded again. It did so before this build.
- An app's row on the account's page shows its address until Studio or the waiting page has saved its name.
- `client-resources.ts` has a comment for `permissionAt` that sits above `files`. It is older than this build.


**Runs:** the whole of `packages/mesh` (1211 passed) and of `packages/resources` (466 passed). In `apps/nebula`, `baseline` passed 1080 and `chromium` 145. Its other projects passed 1035 between them. `drive.ts` ran by name each scenario that signs up or in through what this phase changed, and all passed: `signup-to-first-app` · `certificate-wake` · `claim-lifecycle` · `signup-one-email` · `pages-ask-for-names` · `auth-pages-render` · `waiting-page` · `studio-shows-names` · `links-sign-in-once` · `escape-closes-dialogs` · `invite-consent` · `logout-everywhere` · `chat-takes-files`. No full sweep ran, since the phase names none.

**Mutations, all caught.** `p-not-replaced` survives in the page tests, and is the same edit as the `l2` that `waiting-page` catches.

| What it guards | Mutations |
|---|---|
| The Worker's order, and what each step owes | `w-clear-last` · `w-app-from-form` · `w-names-from-form` · `w-no-session` · `w-blank-nickname` · `w-untrimmed` · `w-refusal-signs-in` · `w-no-field` |
| What one transaction founds | `r-no-transaction` · `r-not-proved` · `r-credential` · `r-claims-recorded` · `r-order-names-lost` |
| A second press | `r-second-clearing` · `r-forgets-what-it-made` · `r-another-account` · `r-account-gone` · `r-app-gone` |
| What founding ends | `r-other-tickets-live` · `r-every-ticket-ends` · `r-own-ticket-ends` · `r-links-live` · `r-login-links-end` · `r-strangers-links-end` |
| Who is refused | `r-member-resumes` · `r-never-theirs` · `r-no-cap` · `r-cap-one-over` · `r-cap-one-short` |
| The ticket | `k-*`, among them `k-email-from-form`, which founds for the email typed |
| The held name on its mesh node | `n-*` · `a-opens-while-asking` · `a-failed-never-asks` · `a-asks-twice` |
| The held name's save | `h-*`, among them `h-over-theirs`, which writes over another person's name |
| The form, and the waiting page's names | `g-*` · `p-*` |
| `signup-to-first-app`, limb by limb | `s1` · `s3a` to `s3d` · `s7` · `s14` · `s15` · `s18a` to `s18d` · `s19` · `s20a` · `s20b` |
| The other scenarios | `c2` never orders the certificate · `l6` logs no `sub` · `o5` sets a cookie that signs nobody in · `w4` and `w5` in `waiting-page` |

### Phase 4: every way in leads to that form

**What was built beyond the phase's words**

- **`signupStep` decides what the page asks and what it draws.** It is a pure function in `signup-logic.ts`, and the page's template draws what it says.
- **One table in the Registry says what a link is for.** `LINKS` holds, for each purpose, the page that takes it and the letter it goes in. `#linkFor` answers for one page, so a link that another page takes is refused and left as it was.
- **A session's cookie is checked in one place.** `#sessionOf` checks that the cookie's name matches the membership its token belongs to, and finds the email. Home's summary, Home's Accept and the `from-session` trade all read it. The phase says that `from-session` uses `membershipCookie`, which this replaced.
- **"New account" on Home falls back to asking.** When the server will not take the one session signed in, Home drops the ticket and the signup page asks for an email.
- **Every request an auth page makes goes through `answerTo`,** which never throws, so a page hears a refusal and a dead connection the same way.

**For the human**

- `AddressFields.vue` was no longer used by anything, and stayed in the tree until Larry said to delete it at the close-out.
- `docs/vision/auth.md` says which credential the two new trades take. It no longer says that a signup holds no membership, since someone can now found a second account. `security.md` names the second route that mails a link.

**Retro notes**

- **A check that a letter does not come has to start before the letter could be sent.** `signup-one-email` waited for a second letter only after Studio had opened, by which time a stray one had come and gone. `noLetterDuring` starts listening before the form is sent, and fails if it never connected.
- **A test that drains what it polls can lose the failure.** `takeMoves()` empties its list, and a `waitFor` around it threw away the move it was meant to catch. The test now collects the moves outside the poll.
- **Several stacks started at once clash on a port.** The mutation runs that lost that race were refused with no verdict, and were run again one at a time.

**For phase 5**

- The claim's link is one row of `LINKS`. A Star's claim still uses it, so the row stays.
- `auth-pages-render` sets up its consent screen through `claim-universe`, and `failed-send-says-try-again` uses it as the control in its fourth limb.

**For phase 6**

- `#endSignupTickets` finds the emails whose tickets to end through a membership. A person who has none yet is the usual one to press the report's button, so it has to take emails.

**Close-out notes**

- Row RM123 is obsolete. `signup-one-email` and `signup-to-first-app` send the form from a real browser.
- **Things `/simplify` proposed and this phase left alone:**
  - A form shared by the login and signup pages for "Email me a link". Each has its own words around it.
  - A shared helper for a tab's own refresh, which several scenarios write out. They are outside this phase, so it is a candidate row, with the copies of `letterTo` in `dev-tab-frame`, `hosts-and-frames` and `logout-ends-every-host`.
- The random file for `/simplify` was `apps/nebula/src/universe.ts`. It needed no edit.
- When "Create a new account" fails on Home, its error replaces the whole page, as every error on Home does. The only thing left to press is "Sign in".

**Runs:** the whole of `packages/mesh` (1229 passed) and of `tooling/email-test` (40 passed). In `apps/nebula`, `baseline` passed 1080. Its `unit`, `offline`, `frontend` and `dev-studio` projects passed 1048 between them. `signup-form.test.ts` passed 39 in `chromium`. `drive.ts` ran by name every scenario the phase rewrote, and every one that signs up through `signUpInBrowser` or opens a page it changed. All passed: `signup-one-email` · `whose-account-it-will-be` · `signup-to-first-app` · `home-lists-every-profile` · `failed-send-says-try-again` · `links-sign-in-once` · `links-sign-nobody-in` · `auth-pages-render` · `studio-signed-out-landing` · `delete-from-its-own-page` · `store-answers-in-values` · `persona-tabs` · `studio-app-settings` · `every-page-has-a-way-out` · `cast-from-a-tab` · `waiting-page` · `logout-everywhere` · `claim-lifecycle` · `pages-ask-for-names` · `studio-shows-names` · `escape-closes-dialogs` · `studio-overlays-by-url`. `shared-lists-turn` was still running when the phase was committed, and passed. No full sweep ran, since the phase names none.

**Mutations, all caught.** The first runs left some alive, and each led to a stronger test. They were about an account's founder who was demoted, two accounts made in the same instant, a refused "Use a different email" and a nickname typed over the one on file.

| What it guards | Mutations |
|---|---|
| Which link and which session give a ticket | `t-any-link` · `l-signs-in` · `t-cancelled` · `t-empty-token` · `s-any-scope` · `s-accepted-only` · `s-persona` · `s-logged-out` |
| What a trade writes | `t-spends` · `t-proves` · `t-bootstraps` · `t-signs-in` · `s-writes-first` · `c-login-ticket-unspent` · `c-ticketed` |
| What the page is told, and dropping a ticket | `a-*` · `v-*` · `d-*` · `h-held-email` · `h-pending-email` |
| Asking for a signup link, and finding it in the letter | `r-*` · `e-*` |
| What the page asks, and in which order | `n-*` |
| What each answer draws | `g-*` · `p-unreachable` |
| `signup-one-email`, limb by limb | `o4` · `o5` · `o5l` · `o6` · `o8` · `o8r` · `o9s` · `o9w` · `o10` · `o11` · `o11a` · `o11b` |
| `whose-account-it-will-be`, limb by limb | `w1` · `w2h` · `w2a` · `w2l` · `w3` · `w4` · `w4s` · `w5d` · `w5f` · `w6h` · `w6s` · `w7` · `w7a` |
| The rewritten limbs of the other scenarios | `h5d` · `h5o` · `h5u` · `f4w` · `f4u` · `f4l` · `a1s` · `a1l` · `a1f` · `a2` · `a2n` · `a6` |

### Phase 5: nobody can hold an address with an email that is not theirs

**What was built beyond the phase's words**

- **`AuthRegistry.claimUniverseWithTicket` is now `AuthRegistry.foundAccount`,** and its result `FoundingResult`. It founds an account from a form, and a claim is now only a Star's. The older mentions above keep the name they were written with.
- **`#pendingFounderRefusal` became `#isFounderPending`,** which is asked about a Star and nothing else. An account's founder has accepted by the time the account exists, and nobody claims an app.
- **The Registry's founding and accepting methods are synchronous.** The cap check was the only thing either awaited.
- **`#insertGalaxy` writes an app's rows for both callers,** the form and "New app". A teardown lists its scopes one way for an account and a Star.
- **One sign-in helper for the tests, `signInOrFound`.** It asks for one letter, then signs in to the account or founds it, whichever the letter allows. Before, a helper tried to found the account and fell back to signing in, which cost a second letter. `provisionStarAdmin` takes `appStands` when the app is already there.
- **The harness deletes what a scenario founds,** so `claimedAccounts` and its helpers are named for that: `foundedAccounts`, `recordFoundedAccount`, `keepFoundedAccount` and `deleteFoundedAccounts`.
- **A founder always has a nickname now, since the form asks for it.** Some tests used a founder as their person with no name. They use an invited member instead, who can still have none.

**Where the phase's table and the build differ**

- `links-sign-in-once` limb 3: a refused form leaves its link working. The old limb asserted that the refused claim's link was spent.
- `failed-send-says-try-again` limb 2: asking for a taken Star again answers `slug_taken`, for its claimer and for a stranger. That is how `claim-star` already answered, so that nobody learns whose claim is unfinished. The limb reads the claimer's second letter from the log.
- `certificate-wake` limb 2 is gone. It asserted that the form wakes its app with no Accept after it, and limb 1 now asserts exactly that. Its number is not used again.
- `claim-lifecycle` limb 6 keeps its number and reads the form's record beside the Star claim's.

**For the human**

- **A tenant told to try again is then told the Star is taken.** When a first `claim-star` letter fails to send, the page says "Try again". Trying again does send a letter, but the page says "already claimed". This is older than the build, and it follows from giving a claimer and a stranger one answer.
- ADR-012 changed by two words beyond D20's, where it called founding a "claim". `live-scenarios.md` says "founding" for the same reason.
- `tasks/on-hold/turnstile-on-in-prod.md` was rewritten rather than corrected, since most of it was about the route that is gone. Rows RM136, RM233, RM242 and RM307 were corrected too.

**Retro notes**

- **A leftover route row answered 404 and passed the test for its removal.** The row forwarded to the Registry, which no longer knew the path and gave its own 404. The test now also sends a `GET`, which a path with a row answers with 405.
- **The superuser's exemption from the galaxy cap was written in two places, so removing either changed nothing.** One is gone. The test's zone had too few accounts to tell, so it now holds a cap's worth.
- **A superuser's browser founds an account differently.** It is not given the names the form held, so Studio asks for them again, as DI5 says. A harness helper that founded the account after signing in as the superuser stopped there. It signs up first.

**For phase 6**

- `#endSignupTickets` still finds its emails through a membership.

**Close-out notes**

- **Things `/simplify` proposed and this phase left alone,** each a candidate row:
  - `acceptMembership` could stop naming an account's apps, so that only the form wakes its one app. It would give up the retry that a second Accept makes when a Worker died before its wake.
  - `claim-star` could be a step of the Worker over RPC, as the signup form is, in place of the Registry's `fetch()`.
  - One helper that reads a letter, outside the Playwright module. `letterLink` and `mailedLink` do the same job on either side of it.
  - Scenarios that copy what `sessionInBrowser` does, and a `linkTo` wrapper written out in several.
- The random file for `/simplify` was `apps/nebula/src/app-chats.ts`. `openChat` worked out the same key once per chat, and now does it once.
- `waiting-posts.test.ts` failed once under load and passed alone. It read a subscription's list that had not heard the last reply yet, and now waits for it.

**Runs:** the whole of `packages/mesh` (1214 passed). In `apps/nebula`, `baseline` passed 1079 and its one failure passed once fixed, as above. The `unit`, `offline`, `frontend`, `dev-studio` and `browser` projects passed 1053 between them. Every scenario that needs no container passed, 91 of them, as `drive.ts all --fast` runs them, and `turnstile-canary` passed on its own. The list was split over copies of the tree that ran at the same time, so the sweep took fourteen minutes. `build-box` and `first-app-built` ran by name, since both sign up and need Docker, and passed.

**Mutations, all caught.** Six survived at first. Two showed code or a test that nothing needed: the second place that exempted the superuser from the cap, and a test of a claim's card that `claim-lifecycle` limb 1 covers. The other four led to a stronger test or a stronger break.

| What it guards | Mutations |
|---|---|
| The route that is gone, and the guards on those left | `rr-edge` · `rr-registry` · `ts-ungated` · `ts-ungated-c` · `rg-any-verb` · `rg-rebuilt` |
| Who counts as a founder | `adm-galaxy` · `adm-star` · `adm-invite` · `i-founder-admin` · `invited-founder` |
| What the form refuses, and the cap | `f-app-slug` · `f-reserved` · `f-slug` · `f-cap` · `f-cap-low` · `f-taken` · `c-pending-counts` · `c-no-cap` · `c-root-counts` |
| What a first Accept tears down | `t-star-none` · `t-any-admin` · `t-every-accept` · `t-no-galaxies` · `g-leaves` · `g-pack` |
| A Star's claim | `r-parent` · `r-return-claim` · `r-return-resume` · `r-malformed` · `w-link` |
| Names and the rows a founding writes | `i-first-app` · `h-nameless` · `e-row` · `chat-key` |
| `claim-lifecycle`, limb by limb | `c1` · `c1a` · `c1g` · `c2` · `c2s` · `c2o` · `c3` · `c4i` · `c4r` · `c5c` · `c6` · `c6s` |
| `galaxy-cap` | `g3` · `g3w` · `g4w` · `g4t` · `g4f` · `g5` |
| `links-sign-in-once` and `failed-send-says-try-again` | `l3` · `l3j` · `l3s` · `f1` · `f2n` · `f2w` · `f2s` · `f3` · `f4c` |
| `auth-pages-render`, `certificate-wake` and `dev-star-follows-the-build` | `a3d` · `a3t` · `a3c` · `a4` · `a5` · `a5w` · `a7` · `w1` · `w5` · `w5d` · `d1` · `d2` |

### Phase 6: someone who never asked for our email can tell us

**What was built beyond the phase's words**

- **`takeToken(page)` replaces `forgetQuery`.** Every page an emailed link opens read the token with one function and dropped it from the address with another. One call now does both, so no page can read a token and leave it there. `pageQuery` no longer takes that name.
- **The ticket on the signup page holds the token it came from.** So "I didn't ask for this" is drawn from the ticket on the screen, and goes when that ticket does.
- **A report refuses in its own words.** An invitation's token, an unknown one and one older than a week all read "That link is too old to report. It no longer works."

**Where the phase's words and the build differ**

- **Founding an account now spends the signup link it came through, where DI5 said it cancels every one.** A cancelled link reads as expired. Someone who reports the letter an account was founded through has to be told to sign in and log out, and only a spent link leads there. DI5 now says so.
- **The page says "log out on every device" where DI23 said "choose Log out everywhere".** No button has that name. The sign-in link goes on to the logout page with every device already chosen.

**For the human**

- Both differences above are Claude's calls, made to keep what DI5 and DI23 are for.
- `docs/vision/auth.md` was at its size budget, so some filler sentences left it to make room for the new route.

**Retro notes**

- **The first count of the log lines guarded against a line held twice,** which a deployed capture could do. Phase 8 fixed the capture, and the scenario counts the lines as they are.
- **A lane test repeated a limb of the scenario** and was deleted.

**Close-out notes**

- **Things `/simplify` proposed and this phase left alone,** each a candidate row:
  - One mark on a link's row in place of `cancelledAt` and `reportedAt`. The phase names both.
  - An index for the scans of `MagicLinks`, whose rows now stay a week. The hourly sweep and the deletion of a scope each read the whole table, which is cheap at our volume.
- The random file for `/simplify` was `packages/mesh/src/auth/profile.ts`. `subscribe` pushed its first snapshot from two places, and now does so from one. Its five mutations were caught first.
- Rows RM284 and RM307 have reports as their trigger.

**Runs**

- The whole of `packages/mesh` (1222 passed) and `tooling/email-test` (41 passed).
- In `apps/nebula`, the `unit`, `offline` and `frontend` projects (966 passed) and `signup-form.test.ts` in `chromium` (39 passed).
- The three Profile files of `baseline` (39 passed). The rest of it waits for the next phase, since this one changed no other file it runs.
- These scenarios passed, each by name: `someone-else-asked-for-it` · `links-sign-in-once` · `links-sign-nobody-in` · `invite-consent` · `invites-land-on-their-host` · `signup-one-email` · `whose-account-it-will-be` · `auth-pages-render` · `failed-send-says-try-again` · `every-page-has-a-way-out` · `signup-to-first-app`.

**Mutations, all caught**

| What it guards | Mutations |
|---|---|
| What a report changes, and what it leaves | `r_nocancel` · `r_cancelall` · `r_cancelinvite` · `r_tickets` · `r_alltickets` · `r_mark` · `r_invitetoken` |
| The week, and the sweep | `r_lookup` · `r_noweek` · `r_sweepexpiry` · `r_sweepnever` · `r_sweepinvite` |
| What is logged, and a link a founding spent | `r_askedat` · `r_state` · `r_spend` · `r_spentlink` |
| `someone-else-asked-for-it`, limb by limb | `s1` · `s2t` · `s2l` · `s3m` · `s3w` · `s3t` · `s3a` · `s4r` · `s4o` · `s4h` · `s4p` · `s5s` · `s5i` · `s5c` · `s6u` · `s6r` · `s6e` |
| `profile.ts`, before the tidy | `p_unwritten` · `p_norow` · `p_unwrittenrow` · `p_firstpush` · `p_reapfirst` |

### Phase 7: nobody is sent to an empty page, and an invitation says who and which email

**What was built beyond the phase's words**

- **One function says what a row of Home offers.** `rowAction` answers with one of what the badge can say, or that the row opens. The badge and the press both follow it, and so does whether the row can be pressed. It replaced four functions that each decided a part.
- **A move that `/` makes by itself leaves no page behind it.** Back would otherwise open `/`, which sends the person on again. The same holds for an Accept there that a visit would have led to.
- **A move that stays on the page's own host waits for nothing.** An Accept that leads Home is one.
- **The login page asks for one consent card, where it used to ask for the whole of Home's summary.**
- **The avatar menu's button is titled "Menu".** It said "Account", which DI7 keeps for the thing that holds apps.
- **A person's own signup also names the email and the address** in its consent, as an invitation does.

**Where the phase's words and the build differ**

- **"You'll go straight in once there is something to see" stands only where it is true,** on the row that is the person's one place to go. A person with several places reads the reason alone.
- **`ConsentModal.vue` stays, as a thin dialog around `ConsentCard.vue`.** Home alone draws it.
- **The scenario that holds an app's answer back runs that limb locally only,** since no scenario may fail or hold a request deployed.

**For the human**

- **A consent that could not be read now says so.** Home used to draw the card for a signup of the person's own, which warns off someone who was invited.
- **App settings closes whole when Escape is pressed over its delete confirmation.** RM419 now says so, and its fix is to move `ConfirmDelete.vue` onto `Modal`.

**Retro notes**

- **The first version of "Sign in to accept" did not work, and only the scenario showed it.** Its letter went back to the app, whose empty page asked for nothing.
- **Four functions had to agree about one row,** and `/simplify` found it. Its reviewers also found both of the faults above that a person could meet: the page Back returned to, and the guessed consent.

**Close-out notes**

- Row RM277 is out of the backlog. `invite-consent` now reads the nickname already filled in for a membership still waiting.
- RM419 keeps `ConfirmDelete.vue` and loses the two dialogs this phase moved. RM199 says when a lone tenant is entered.
- The random file for `/simplify` was `packages/mesh/src/page-origin.ts`. It is small and there was nothing to simplify.
- **What `/simplify` proposed and this phase left alone,** each a candidate row:
  - One server read behind both routes that answer a consent card, `POST /auth/magic-link/lookup` and `POST /auth/pending-membership`.
  - Home's error card replaces the whole page, so one row that could not be opened hides the others until a reload.
- `AddressFields.vue` was still in the tree here, unused since phase 4.

**Runs**

- The whole of `packages/mesh` (1222 passed) and of `apps/nebula` (2144 passed), which phase 6 left to this one. The `chromium` project too (162 passed).
- These scenarios passed, each by name: `home-asks-the-app` · `invite-consent` · `home-lists-every-profile` · `invites-land-on-their-host` · `auth-pages-render` · `studio-signed-out-landing` · `studio-app-settings` · `escape-closes-dialogs` · `studio-overlays-by-url` · `every-page-has-a-way-out` · `pages-ask-for-names` · `signup-to-first-app` · `signup-one-email` · `whose-account-it-will-be` · `someone-else-asked-for-it` · `failed-send-says-try-again` · `links-sign-in-once` · `links-sign-nobody-in` · `logout-ends-every-host` · `superuser-front-door` · `claim-lifecycle` · `hosts-and-frames` · `identity-convergence` · `waiting-page` · `app-chats-open` with Docker.

**Mutations, all caught**

| What it guards | Mutations |
|---|---|
| Who may read whether there is an app | `v_star` · `v_asker` · `v_nopage` · `v_noapp` · `v_creds` · `v_assets` |
| The email on the login page's card | `w_email` |
| Which apps Home asks, and what a row says | `h_empty` · `h_platform` · `h_accepted` · `h_once` · `h_tenant` · `h_only` · `h_unknown` · `h_something` · `h_undef` · `h_sends` |
| What a row offers | `h_herescope` · `h_hereemail` · `h_invited` · `h_self` · `h_falsy` · `h_nosurface` · `h_held` |
| `home-asks-the-app`, limb by limb | `l1_unasked` · `l1_header` · `l1_norow` · `l1_waits` · `l2_unasked` · `l3_words` · `l3_email` · `l4_notime` · `l4_unknown` · `l5_star` · `l5_asker` · `l6_asks` · `l6_card` |
| `invite-consent`, limbs 8 to 10 | `i8_dialog` · `i8_name` · `i8_email` · `i9_offers` · `i9_letter` · `i9_names` · `i10_guess` · `i10_push` |
| The limbs added to other scenarios | `il_email` · `il_form` · `hl_asks` · `hl_studio` · `hl_replace` · `es_close` · `ac_never` · `ac_header` · `ap_self` · `st_explained` · `so_probe` |

### The verifier panel's findings

Seven verifiers read the build, one for each of phases 1 to 7, and each finding is dealt with here. They found no blocker. The major ones come first.

**What was wrong, and what it does now**

- **"Log out everywhere" could leave a live signup ticket.** The logout ended the email's tickets first and then waited on Workers KV, and a trade that arrived during that wait wrote a new one. A ticket bought with a session now ends with that session (§ *What the last reader found*).
- **A report's page could say that somebody had used a link nobody opened.** Founding marked every signup link of the email as used, a cancelled or expired one too. It now marks only the link the founding came through.
- **A link reported between the two halves of a sign-in still signed its holder in.** The second half checks the link again.
- **Home hid an invitation from someone with two emails at one app.** A card for one email counted as the card for the other. Home now compares the email as well, and lists such an invitation under the email it was sent to. Its badge says "Invitation", where it used to say "Confirm".
- **`audit:urls` let a link to an undeclared page through.** It now refuses any path of ours written as text, and any address on our own domain, wherever a link goes. `ui-routing.md` says so.
- **Limb 7 of `waiting-page` made a wait and did not assert it.** It now asserts how long its hold lasted, and that the page met only failures. Limb 20 of `signup-to-first-app` asserts how long its own lasted.

**The smaller ones that changed what a person meets**

- A second press on a waiting page could send someone to a host nobody had asked. Each press now has a wait of its own.
- "Save and open Studio" could drop what was typed in another part while it saved. It now stays when something is still unsaved.
- Escape during an Accept closes the card, and the person stays on Home with the list read again.
- A report, an Accept and a logout each finish even when the browser leaves before the answer. No lane can cancel a request, so nothing tests that half.
- Deleting a scope keeps its claim links as reportable, and cancels them.
- The invitation letter says "Click below to see the invitation and accept it", where it said "activate your account".
- `platformUrl('report')` no longer compiles without the token its page needs.

**What a finding asked to be written down**

- **Limb 20 of `signup-to-first-app` does not prove that the page waits for a name still unsaved.** Its stall begins while the page still asks whether a name is held, so that is what keeps it there. The page tests hold the other half.
- **Phase 5's count of test files:** 322 over `packages/mesh` and `apps/nebula`, before and after.
- **The commit message of phase 5 is wrong in one place.** It says that a test of a claim's card was dropped from `mint-all-and-acceptance`. None was.

**For the human**

- **Someone invited to an app sees both the app and its `.dev` workspace on Home,** when they sign in without the invitation's letter. Accepting the app's takes up both. Neither is their one place to go, so Home does not open the invitation by itself. A candidate row.

**Runs**

- The whole of `packages/mesh` (1229 passed), and the `baseline`, `frontend`, `offline`, `chromium` and `ui-smoke` projects of `apps/nebula`.
- These scenarios passed, each by name: `waiting-page` · `signup-to-first-app` · `signup-one-email` · `someone-else-asked-for-it` · `invite-consent` · `home-asks-the-app` · `home-lists-every-profile` · `links-sign-in-once` · `logout-ends-every-host` · `superuser-front-door`. `invite-consent` failed once, on the new check's own way of finding a row.

**Mutations, all caught**

| What it guards | Mutations |
|---|---|
| Tickets, reports and links | `r_first` · `r_cancelled` · `r_expiry` · `r_now` · `r_recheck` · `r_worker` · `r_delete` · `r_cancel` |
| Which memberships wait, and for whom | `r_invited` · `r_scope` · `f_scopeonly` · `f_all` · `f_mixed` · `f_noinv` · `f_noacc` |
| The waits and the pages, in a browser | `f_late` · `f_gone` · `c_key` · `c_orphan` · `c_escape` · `c_typed` |
| The scenarios' limbs | `s_stall7` · `s_answers` · `s_stall20` · `s_dialog` · `s_dialog2` · `s_ticket` · `s_proved` · `s_press` · `s_badge` · `s_email` |

### What the last reader found

One new reader read the commit that holds the fixes above, and looked for where each problem was still open. Its findings are dealt with here.

**What was wrong, and what it does now**

- **Deleting an account could miss someone who signed in at that moment.** The deletion ended sessions one member at a time, and waited on Workers KV for each. A member who signed in during those waits kept a session, and an app created then outlived its account. The rows now go first, in one transaction, so a sign-in finds no membership and a create finds no account.
- **Ending the tickets last opened a gap of its own.** A ticket issued before "Log out everywhere" worked until the logout finished. A plain logout left a ticket its session had bought. The tickets now end first, and a ticket bought with a session is good only while that session is. Neither depends on the order things finish in. The ticket's row names the session or the signup link it was traded for, in migrations 32 and 33.
- **A report could still say "used" of a link nobody had opened,** when the email had asked for several. Founding now spends the one it came through and cancels the rest.
- **Home could show the wrong invitation's card,** when a slow answer for one row came after another row was pressed. The row pressed last wins.
- **An Accept refused after Escape had closed its card replaced the whole list with an error.** The list now stays.
- **Home offered to open a row on another person's session,** when two people had signed in to one app in the same browser. It now asks for a sign-in.
- **An Accept or a logout was cut short when the browser left.** They run to the end now, as the form does.

**What it found in the scenarios**

- **Some timing checks could fail by a millisecond.** They share `assertStalled` now, which allows a few.
- **`galaxy-cap` read the Worker's lines before all of them had arrived.** It waits for each. `scope-teardown` took one by its place in the capture, and now sorts by when each was logged.
- **The capture could hold one line twice on a deployed target.** The two channels differ in whether they keep a `null` field, and the merge now leaves those out of the comparison. Phase 8 found the rest of this.
- **Limbs 3 and 10 of `resubscribe-when-lost` never checked how long their tab was away.** Each does now.

**What it leaves**

- **An address founded again while its deletion still runs is wiped by that deletion.** The gap was there before, and it now lasts about as long as one answer from Workers KV.

**Mutations, all caught**

| What it guards | Mutations |
|---|---|
| A deletion's order | `d_members` · `d_scopes` · `d_revoke` |
| What ends a ticket | `t_dead` · `t_hash` · `t_live` · `t_wait` |
| Which link was used | `l_spend` · `l_hash` · `l_cancel` · `l_all` |
| Home | `f_email` · `c_last` · `c_busy` · `c_fail` |
| The scenarios' limbs | `q_three` · `q_ten` · `g_wake` · `g_home` · `b_stall` |

### Phase 8: it works deployed

**What was run differently from the phase's words**

- **The deployed run was a chosen part of what phases 1 to 7 touched.** Each new app there orders a certificate, and Let's Encrypt allows 50 a week for the test domain. The listing showed 59 in the week before, so an estimated 25 were left. The run took the scenarios that prove something only a deploy can, and those that order nothing. It ordered 22.
- **Left out for their orders:** `home-lists-every-profile`, `links-sign-in-once`, `galaxy-cap`, `scope-teardown` and the other scenarios that found several accounts each. Each passed locally.
- **The local sweep was split.** The scenarios that need no Docker ran in several copies of the tree at once, in fifteen minutes. The Docker ones then ran one at a time.

**What the deployed run found**

- **`logout-everywhere` failed, and the fault was the scenario's.** It read the first logout in the log as its own, and that one belonged to `logout-ends-every-host`, which ran beside it. It now looks for the logout that ended its own person's sessions, and passes there. `live-scenarios.md` had this rule for a Client's lines alone, and now has it for any line.
- **The log capture still held some lines twice.** What § *What the last reader found* says of `null` was half of it. Cloudflare's stored copy of a line leaves out an empty list and an empty object too. In a capture of 14,580 lines, 285 were held twice that way. The merge now leaves those out as well, and a later run of 3,162 lines held none twice. `signup-one-email` and `someone-else-asked-for-it` therefore count lines as they are, and the rule that said otherwise is gone.
- **`signup-to-first-app` did not print how long its wait was,** which this phase asks for. It does now.

**What it measured**

- The wait for a new app was 136 seconds in `signup-to-first-app` and 134 in `waiting-page`. Nearly all of it was the certificate.
- No page that a scenario captured logged a refusal by its content policy. The new `HEAD` fails with a TLS error until the certificate is served, and never by policy.
- No request was failed by a scenario there, and each limb that makes its own wait printed that it was skipped.
- Workers Issues showed one new kind, `link reported`, with four entries. `someone-else-asked-for-it` makes those on purpose. The others are the standing ones that `scripts/issues.mjs` lists, or come from the hook that `dev-star-follows-the-build` makes throw.

**For the human**

- **Larry said yes on 2026-12-28 to deleting what the build left:** `AddressFields.vue`, the Docker images of its local runs, and the copies of the tree they ran in.

**Close-out notes**

- Row RM111 keeps only the older scenarios that still guard against a line held twice.
- Row RM439 is new. Local stacks that start together can pick one port.

**Runs**

- `npm test` at the root, split over copies of the tree. All of `apps/nebula` passed (2153), and the `chromium` and `ui-smoke` projects (176). `packages/mesh` failed one test of 1237 while three suites ran beside it: `security/index.test.ts` went past its two seconds. That is a flake. It passed alone, and the whole package then passed (1233). Every other package passed, and so did `npm run test:doc`.
- `npm run type-check` at the root, and the audits.
- Every scenario passed locally on `24ad8ee`, 128 of them. `galaxy-builds-its-tree` and `whose-account-it-will-be` first failed to start, since another stack had taken their port, and passed after. The scenarios this phase then changed ran again and passed. `deploy-cuts-a-turn` and `redeploy-strands-no-client` are parked, since each redeploys the test site.
- `deploy-test.sh` ended with `Test worker live and matches HEAD`, on `24ad8ee`. Nothing deployed has changed since, only scenarios and harness code.
- Deployed, two at a time in forty minutes, these passed: `signup-to-first-app` · `waiting-page` · `whose-account-it-will-be` · `signup-one-email` · `someone-else-asked-for-it` · `logout-ends-every-host` · `claim-lifecycle` · `invite-consent` · `pages-ask-for-names` · `studio-app-settings` · `delete-from-its-own-page` · `home-asks-the-app` · `auth-pages-render` · `invite-roundtrip` · `invites-land-on-their-host` · `studio-signed-out-landing` · `superuser-front-door` · `unwritten-profile-heals` · `upward-invite-refused` · `impersonation-expiry` · `impersonation-lifecycle` · `client-routes` · `app-creates-its-nodes` · `build-box` · `build-reaches-every-studio` · `dev-star-follows-the-build` · `star-serves-current-ontology` · `studio-asks-for-decisions` · `studio-codegen-rest`. `logout-everywhere` passed once fixed.

**Mutations, all caught:** `o_reason` · `o_flag` · `o_first`, on `logout-everywhere`. The last puts another person's logout ahead of the scenario's own, and the old way of picking the line fails on it.

## Phase Retro

Written at the close-out on 2026-12-28, and Larry read it that day.

**1. What did we learn?**

- **A fix written fast needs a reader of its own.** The panel read seven phases and found no blocker. The one reader of the commit that fixed the panel's findings then found more, and some were in those fixes. The worst was older than the build: someone who signed in while their account was being deleted kept a session.
- **An order of steps is a weak guard, and a link between rows is a strong one.** Where "Log out everywhere" ended the signup tickets was moved twice, and each place left a gap. Naming in the ticket's row the session it was bought with closed the gap, whatever finishes first.
- **What a person meets first showed only in a scenario.** The first version of "Sign in to accept" passed its page tests, and its letter led to an empty page.
- **Cloudflare's stored copy of a log line leaves out empty fields,** which are `null`, `[]` and `{}`.

**2. What did we struggle with?**

- **Several local stacks started together can pick one port.** It cost a rerun many times over. RM439 has it.
- **Two sessions shared this checkout,** so work was done in copies of the tree and copied back.

**3. Did any tests fail unexpectedly?**

- **`security/index.test.ts` is a flake under load.** It went past its two seconds while three suites ran beside it.
- **`waiting-posts.test.ts` failed once under load,** and it now waits for the list it reads.
- **`logout-everywhere` failed on the test site** when another scenario logged out beside it. Nothing local could show that, since a local run has its log to itself.

**4. Impact on follow-on work?**

- RM434 reworks Studio's look, and its sign-up and Home pages are now the ones built here.
- RM435 to RM439 are new. RM419 is smaller by two dialogs.
- RM269, RM270 and RM277 are done. RM111 and RM123 are smaller.

**5. Process changes?**

- **`live-scenarios.md` now says that a limb finds its own line in the log by an id that only it holds.** The rule covered a Client's lines alone. Applied.
- **`/build-task` now says that a full local sweep may be split over copies of the tree,** and how. Four copies ran the scenarios that need no Docker in fifteen minutes. Larry approved it.
