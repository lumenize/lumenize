---
title: Auth flows
description: Login, token management, and moving between scopes, for Nebula.
---

# Auth flows

Nebula's authentication is passwordless, through Mesh's auth layer, `@lumenize/mesh/auth`. Every scope is served from its own host, and every session lives on one host, the platform host. An access token carries two scopes: **`authScope`**, the membership whose refresh cookie minted it, and **`aud`**, the scope of the page's host. This page shows the end-to-end sequences from the UI perspective.

:::info[Where the pieces live]

There is **no per-scope auth DO**. Identity and all durable auth state live in one **singleton Registry DO** (the identity authority + single writer). The session routes run in the Worker's **`PlatformHost` entrypoint** (`routeAuthRequest`), which answers on the platform host alone: `email-magic-link`, the link page's `magic-link/lookup` and `magic-link`, the signup page's `email-signup-link`, `signup-ticket/*` and `signup`, the report page's `report`, `refresh-token`, `home-summary`, `pending-membership`, `accept-membership` and `logout`. What a session does — inviting, creating and deleting scopes, impersonating — is a mesh call to **`NebulaAuthFacade`**. The refresh record lives in **Workers KV** (`refresh:{tokenHash}`), read at the edge on refresh, with **one Registry read only when KV's answer would refuse**: a miss, or a membership still pending. A persona's host reads the Registry once more, on the refresh that opens its session (§ *A persona's page*). Identity is keyed by a registry-minted surrogate **`sub`** (never the email). Diagrams reference `NebulaClient`, the client-side class that manages connections.

:::

## Hosts

A scope's host spells it with the labels reversed, so `https://tenant1.crm.acme.lumenize.dev/` is the scope `acme.crm.tenant1`. The app `acme.crm` is Studio, at `https://crm.acme.lumenize.dev/`, and the account `acme` has its page at `https://acme.lumenize.dev/`. A page acts only at the scope its host spells.

The platform host, `https://platform.lumenize.dev/`, is where login, Home and a link's page live, and every `/auth/*` route answers there and nowhere else. `https://lumenize.dev/` redirects to it for now, until the landing page for user-developers that belongs there is built.

- **Each membership has its own cookie**, `__Host-refresh-token.{scope}`, set `HttpOnly; Secure; SameSite=Lax; Path=/` on the platform host alone.
- **The refresh is the one `/auth/` route a page on another host calls.** A page sends `POST https://platform.lumenize.dev/auth/refresh-token` with `credentials: 'include'` and no body. The refresh reads the page's host from `Origin`, and answers CORS for that origin alone.
- **Every other `POST` under `/auth/` comes from a page on the platform host**: a browser's request is refused unless its `Sec-Fetch-Site` is `same-origin`, and one without that header is refused when its `Origin` names another origin.

## Who can create a scope (identity is minted only at mint points)

Login **never mints** a membership, with one exception: an address the deployment names as its bootstrap admin gets the platform's own membership, not yet taken up, when a login proves its mailbox. A magic-link login *verifies* an already-existing one — recording that the mailbox is proved and that this membership has been taken up — and finds nothing to sign in to if none exists — this is what closes stranger-self-join. Memberships are minted only at mint points:

- **Universe** — open self-signup: the signup form, `POST /auth/signup`, writes the universe and its first app with that app's `.dev` Star. It mints the founder's admin identity (`scopeAdmin=true`), taken up as it is written. It takes a signup ticket, which proves the founder's email.
- **Galaxy** — a universe admin creates it through the facade's `createGalaxy`, which writes it together with its `.dev` Star; both are **parent-managed** (no local admin stamped — the parent admin's own scope is at or above them, so their token reaches them). The new Galaxy orders its host's certificate, and the host answers only once that is issued, two and a half to four minutes later, so the person waits on the app's setup page on the account's host, `https://acme.lumenize.dev/setup/crm`. It counts the seconds up and offers to fill in whatever is still empty: a logo and a description for the app and the account, and the person's own name and picture. It enters Studio once the host has answered several times in a row. With something typed and not saved, it asks first.
- **Star** — a tenant Star is claimed by its own open self-signup, `claim-star`, which mints its claimer's admin membership at the Star.
- **Invite** — someone already in a scope invites an email into it. An admin with dominion over the scope may invite anyone, and may ask that the invitee be an admin too. A plain member of a Star or a Universe may invite a peer into their own scope, as a plain member. Into an app, only an admin with dominion invites, and that invite also makes the invitee the admin of the app's `.dev` Star. Issuance pre-creates the invitee's membership, not yet taken up, and emails a magic link that lives 7 days, and Accept on its page records the take-up. Proving the mailbox is a property of the **address**, so someone who already proved it in another scope does not re-prove it here — only the new membership's take-up is recorded.

## First-time login (self-signup — founding a Universe)

Someone new types their email on the signup page, `https://platform.lumenize.dev/auth/signup`, and gets one letter. Its link opens the same page on a form, which shows whose account it will be. The form asks for a nickname, and for a name and an address for the account and for its first app. Submitting it founds the account, signs its founder in, and moves them to the app's setup page, `https://acme.lumenize.dev/setup/crm`. That page opens Studio once the app's host answers. Nothing is written for the person before they submit the form.

**What the form needs is a signup ticket**, a cookie that proves one email for an hour. It founds one account and opens none. A browser gets one in a few ways:

- **From a signup link.** Opening the link does not use it up, and signs nobody in, so a mail system that opens links changes nothing. It works for half an hour, or until an account is founded with that email or its reader reports it.
- **From a session.** "New account" on Home trades the browser's session for a ticket, so someone already signed in founds a second account with no letter.
- **From a sign-in link,** when the email has nothing to sign in to. So someone new who starts on the login page also reaches the form, and also gets one letter. If an app's page sent them to log in, the form first says that they have no access to that app and should ask for an invitation.

```mermaid
sequenceDiagram
    participant P as Platform host page
    participant S as Setup page
    participant W as Auth Worker
    participant R as Registry DO
    participant KV as Workers KV
    participant N as Universe and Galaxy DOs

    rect rgba(220, 220, 255, 0.3)
        Note over P,R: 1. Ask for a signup link — writes the link and nothing else
        P->>W: POST /auth/email-signup-link { email }
        W->>R: requestSignupLink(email)
        R-->>W: send the signup email
        W-->>P: Show "Check your email", the same for every address
    end

    rect rgba(240, 220, 200, 0.3)
        Note over P,R: 2. Open the link — a ticket, and the form
        P->>W: GET /auth/signup?token=...
        W-->>P: the signup page, which drops the token from its URL
        P->>W: POST /auth/signup-ticket/from-link { token }
        W->>R: tradeLinkForTicket(tokenHash, ticketHash)
        Note over R: write the ticket, and leave the link working
        R-->>W: the email, any accounts it already founded, any nickname on file
        W-->>P: Set-Cookie: the ticket + the form, for that email
    end

    rect rgba(255, 235, 200, 0.3)
        Note over P,N: 3. Submit the form — found the account, and sign its founder in
        P->>W: POST /auth/signup { email, nickname, account and app names and addresses }
        W->>R: foundAccount(ticketHash, form)
        Note over R: refuse a ticket for another email than the form shows<br/>write the universe, its first app and that app's .dev Star<br/>write the founder's admin membership, taken up<br/>prove the mailbox, and use up the email's signup links
        R-->>W: the founder's sub
        W->>R: recordSessions
        W->>KV: put refresh:{tokenHash}
        W->>N: wake the app's Galaxy, which orders its certificate, and leave both names
        W-->>P: Set-Cookie: the session + { account, app }
    end

    rect rgba(200, 240, 200, 0.3)
        Note over S,N: 4. The setup page gets its access token, connects and waits
        Note over P: the account's host answers at once, under the wildcard certificate
        P->>S: navigate to https://acme.lumenize.dev/setup/crm
        S->>W: POST https://platform.lumenize.dev/auth/refresh-token<br/>Origin: the account's host, with the cookies
        W->>KV: get refresh:{tokenHash} for each cookie at or above acme
        KV-->>W: { sub, universeGalaxyStarId, scopeAdmin, accepted, profileId, expiresAt }
        Note over W: mint JWT (aud = acme, access from the record)<br/>NO Registry round-trip
        W-->>S: access token, with CORS for the account's host
        Note over S: NebulaClient takes its scope from the token's aud
        S->>W: WebSocket upgrade at /gateway/ on the account's host (token in subprotocol)
        W->>N: Forward to the Universe acme, which the host names and which hosts the client
        N-->>S: WebSocket connected
        Note over S,N: save both names as the founder, and count up<br/>until https://crm.acme.lumenize.dev/ answers.<br/>Studio then connects there the same way
    end
```

:::note[An email nobody asked for]

Anyone can type someone else's email, so every such letter but an invitation links to `https://platform.lumenize.dev/auth/report?token=…`. Its one button sends `POST /auth/report`. The Registry then cancels that email's unused links and ends its signup tickets, and the Worker logs the report as an error. It works for a week from when the link was asked for. An invitation still works, since a member sent it.

:::

:::note[Joining an existing scope]

An invite's email links to the same page, `GET /auth/magic-link?token=…`. Its consent card names who invited them rather than warning them off, and Accept takes the membership up. It then sends them to the invited scope's host, or to Home while that app has nothing to show yet. A plain login (`email-magic-link`) never creates a membership: its page offers "Continue as \{address\}", proves the address, and hands back whatever that address already holds.

:::

## Returning user

A user with a valid refresh cookie (not expired, not revoked) opens a page. The cookie is `HttpOnly`, so the client can't check for it — it makes the refresh call and lets the browser send the cookies.

```mermaid
sequenceDiagram
    participant T as Page on a tenant's host
    participant W as Auth Worker
    participant KV as Workers KV
    participant P as Platform host page
    participant GW as Star DO

    rect rgba(200, 240, 200, 0.3)
        Note over T,GW: 1. A cookie covers the host — mint, and connect
        T->>W: POST https://platform.lumenize.dev/auth/refresh-token<br/>Origin: https://tenant-a.app.acme.lumenize.dev
        Note over W: the host's scope is acme.app.tenant-a<br/>candidates are the cookies at or above it, broadest first
        W->>KV: get refresh:{tokenHash}
        KV-->>W: record
        Note over W: mint JWT (aud: "acme.app.tenant-a")
        W-->>T: Access token (stored in memory)
        T->>GW: WebSocket upgrade at /gateway/, to the Star the host names (token in subprotocol)
        GW-->>T: WebSocket connected
    end

    rect rgba(255, 220, 220, 0.3)
        Note over T,P: 2. No cookie covers the host — log in, and come back
        T->>W: POST https://platform.lumenize.dev/auth/refresh-token
        W-->>T: 401
        T->>P: navigate to /auth/login?return_to=the page's URL
        Note over P: the emailed link's Continue returns to that URL
    end
```

Home, at `https://platform.lumenize.dev/home`, lists every membership of each person the browser's cookies name, whichever browser accepted it. It reads them by cookie through `POST /auth/home-summary`, never by token, and each row links to its scope's host. A row no cookie in this browser covers is marked "Sign in again", and goes through login on its way to that host.

A membership not yet taken up is accepted here too, and its Accept goes where its emailed link's does. Where this browser holds no session for it, the row says "Sign in to accept". That login's link returns to the login page, which then shows the consent card.

A login with no page to return to lands on `https://platform.lumenize.dev/`. That shows Home too, except that it takes someone with only one place to go straight there.

Home sends nobody to an empty page unasked. It sends `HEAD /` to the host of each workspace and tenant the person has joined, which answers 200 when there is an app and 404 when nothing is built or published yet. On a 404, or on no answer within a few seconds, the person stays on Home and the row says why. Pressing the row still goes there.

:::tip[Bookmarked URLs]

A URL names its scope by its host, so a bookmark or a shared link lands on the page and view it names. If no cookie in that browser covers the host, the login it is sent to returns there.

:::

:::note[Refresh is a KV read]

The refresh token gets a fixed 30-day TTL at login — there is no per-refresh rotation and no slide, so `refresh-token` is a Workers-KV read plus a JWT mint, with **zero writes**. On a KV miss the Worker asks the Registry's strongly consistent index once, and puts the record it answers back into KV; a miss on both answers with the cookie expired. A record still pending asks the index too, since a colo can serve a copy from before the accept: KV's lag may let a revoked session work for its window, but never refuses someone who has accepted. `logout` deletes the KV record + its index entry; because KV is eventually consistent, revocation propagates within the KV window plus the short access-token TTL.

:::

## Moving between scopes

Moving to another scope is navigating to its host. A page's host is its scope, so each page has its own `NebulaClient`, and a client never changes scope. Each access token has a single `aud`, and the new page refreshes for its own.

```mermaid
sequenceDiagram
    participant A as Page on tenant-a
    participant B as Page on tenant-b
    participant W as Auth Worker
    participant KV as Workers KV

    Note over A: Connected<br/>(aud: "acme.app.tenant-a")
    A->>B: navigate to https://tenant-b.app.acme.lumenize.dev/
    B->>W: POST https://platform.lumenize.dev/auth/refresh-token<br/>Origin: the tenant-b host
    W->>KV: get refresh:{tokenHash} for cookies at or above acme.app.tenant-b
    KV-->>W: record
    W-->>B: Access token (aud: "acme.app.tenant-b")
    Note over B: a new NebulaClient for this page
```

:::note[When refresh fails]

If no cookie in the browser covers the new host, the refresh answers 401 and the page goes to the platform host's login with `return_to` naming it. That page asks the server what stands in the way before it shows anything. If accepting a membership would open the host, it shows that membership's consent card. If the person is signed in and none of their memberships opens the host, it says so and tells them to ask for an invitation. Anyone else gets the form, and the emailed link's Continue returns them to the host.

:::

### An admin's one cookie covers every page beneath it

A **Galaxy or Universe admin** holds a single membership covering their scope *and every scope beneath it*, so one cookie mints on every page in that subtree. An admin of the Galaxy `acme.app` holds `__Host-refresh-token.acme.app`, and the refresh finds it at or above each of these hosts:

| Page | `aud` minted | `authScope` |
| --- | --- | --- |
| Studio, `https://app.acme.lumenize.dev/` | `acme.app` | `acme.app` |
| A child Star, `https://tenant-a.app.acme.lumenize.dev/` | `acme.app.tenant-a` | `acme.app` |
| Another child Star, `https://tenant-b.app.acme.lumenize.dev/` | `acme.app.tenant-b` | `acme.app` |

When the browser holds several cookies at or above a host, the refresh picks the broadest **admin** membership among them, else the membership at the host itself. A browser holding an admin's cookie above a scope therefore gets that admin's token on every page beneath it, so two people working in one account use two browsers. (A Universe admin is the same one tier up: one cookie, `__Host-refresh-token.acme`, minting on any Galaxy or Star beneath.)

**What a token can do is set by the page, not the cookie.** Passage and dominion read `aud`, the scope of the page's host, and take only the admin bit from the membership. So the token minted on `tenant-a`'s page administers `acme.app.tenant-a` and what lies beneath it, reaches `acme.app` and `acme` above it by passage alone, and reaches `acme.app.tenant-b` beside it not at all. To administer the Galaxy, the admin opens Studio, the Galaxy's own page. That keeps a page's code, which on a Star's host is the app's own code, inside that host's subtree whoever is visiting.

### A persona's page

A persona is a test member of an app's `dev` Star: a real membership, at an address the platform itself receives mail for. Gerry of `acme.crm.dev` is `gerry--dev.crm.acme@lumenize.dev`. An invite sent there is accepted by the Worker's mail handler when it arrives, with no link for anyone to click, and a login link sent there is dropped, so nobody signs in as Gerry.

Studio shows the app as Gerry sees it by framing his page, `https://gerry--dev.crm.acme.lumenize.dev/`. That host names the persona and the Star he lives in, and its refresh answers with **Gerry's own token**, not the visitor's:

- **Whoever may impersonate Gerry may open it.** The refresh hands the impersonation mint the claims it would have minted for the visitor on that host, so the mint's own rule decides. The browser must hold a cookie whose accepted membership has dominion over `acme.crm.dev`: a Galaxy or Universe admin's, or the `.dev` admin membership an app's invite co-mints. Anyone else gets 401.
- **Gerry's token is his membership's, with the opener in `act`.** `sub` and `profileId` are Gerry's own, `aud` and `authScope` are `acme.crm.dev`, and `scopeAdmin` is there only if his membership carries it. Every record his tab leaves names Gerry and the person who opened it.
- **Until his invite is accepted the refresh answers 401**, which is how Studio knows to say he is not a member yet.
- **The first refresh opens Gerry a session of his own.** It sets a cookie on the platform host, `__Host-refresh-token.acme.crm.gerry--dev`, whose record names the opener. Each later refresh reads that record and the opener's own from Workers KV, as every other host's refresh does. The session lasts a day, or until the opener's own ends, and the opener's logout ends it.
- **Only the `dev` Star has personas.** `gerry--staging.crm.acme.lumenize.dev` is not a host the platform serves, and a refresh from it is refused.
- **His tab logs out by disconnecting.** A logout on the platform host ends every session the browser holds, the opener's included, so his tab never goes there. It drops its token and disconnects, and inside Studio's frame it tells Studio, which leaves its own session alone. Gerry's cookie stays until it lapses or the opener logs out, so reloading his page signs him back in.

A page spells a persona's address with [`client.personaAddress`](./api-reference.md#clientpersonaaddress), so nothing else composes one.

:::note[Opening a scope's page ≠ acting as another user]

Opening a Star's page gives the admin a token whose **`aud`** is that Star, but the **`sub` stays the admin's own** — actions are attributed to the admin, with their admin rights cascading down from that Star. Impersonating another user (carrying a different `sub`) is a **separate** mechanism — the admin-only `NebulaAuthFacade.impersonate(sub)`, which mints a token whose `sub` is that person, whose `act.sub` is the caller, and whose `aud` is the caller's own page, which must be the subject's own scope.

:::

## Security layers during connection

A `NebulaClient` call to a scoped node other than its own host's passes through five security layers before the method runs: two when the connection opens, and three for each `lmz.call()`. A call to the node the page's own host names runs in place, so it has no route to check and skips layer 3. `Profile` and `NebulaAuthFacade` are not scoped nodes and have no passage step: layer 3 checks only the shape of the name the call gives, and each of their methods decides who may call it. This diagram shows what happens at each layer for a single connection and one call sent on to another scoped node. (These are the mesh **connection** layers, independent of the token flow above.)

```mermaid
sequenceDiagram
    participant C as NebulaClient
    participant EP as Entrypoint<br/>(hostedUpgrade)
    participant GW as Host node<br/>(ClientGateway)
    participant DO as ScopedMeshDO<br/>(passage step)
    participant M as mesh guard<br/>(e.g. requireChatFloor)

    rect rgba(200, 220, 240, 0.3)
        Note over C,EP: Layer 1 — Entrypoint JWT verification
        C->>EP: WebSocket upgrade<br/>(JWT in subprotocol)
        Note over EP: verifyAccessToken:<br/>signature and issuer<br/>aud at or below authScope<br/>a plain membership's aud equals its authScope<br/>then aud is the scope this host spells<br/>and the id begins with the token's sub
        alt Invalid JWT
            EP-->>C: 401/403 (no DO instantiated)
        end
    end

    rect rgba(220, 220, 255, 0.3)
        Note over EP,GW: Layer 2 — the node the host names binds the tab to its token
        EP->>GW: Forward WebSocket
        Note over GW: holds the socket under the Client's id<br/>with the claims the Worker verified
        GW-->>C: WebSocket accepted
    end

    Note over C: Connection established. Now lmz.call() happens:

    rect rgba(250, 235, 200, 0.3)
        Note over C,GW: Layer 3 — the host's Gateway routes the call
        C->>GW: lmz.call(binding, node, ...)
        Note over GW: binding and instance are strings<br/>the binding is declared in defineRoutes<br/>passage into the node from the host's scope (aud)<br/>and a scope of a tier the route serves
        alt Undeclared, no passage, or the wrong tier
            GW-->>C: Error from the Gateway (the node never wakes)
        end
    end

    rect rgba(240, 220, 200, 0.3)
        Note over GW,DO: Layer 4 — the node's own passage step
        Note over GW: stamp the verified claims onto callContext.originAuth
        GW->>DO: the call, in place or sent on, with its callContext
        Note over DO: the passage step, ahead of onBeforeCall, requirePassage:<br/>the host's scope (aud) at or below this node,<br/>or dominion over it from that host<br/>the authority for every call, a node's own included
        alt No passage
            DO-->>GW: Error: No passage from the host's scope into this node
            GW-->>C: Error propagated
        end
    end

    rect rgba(200, 240, 200, 0.3)
        Note over DO,M: Layer 5 — Method-level guard
        Note over M: requireChatFloor(instance):<br/>write at the Galaxy's messages node,<br/>or dominion over the Galaxy from the host's scope (aud)
        alt Guard rejects
            M-->>DO: Error: write permission required on node, naming the node
            DO-->>GW: Error propagated
            GW-->>C: Error propagated
        else Guard passes
            Note over DO: Execute method
            DO-->>GW: Result
            GW-->>C: Result
        end
    end
```

## Multi-tab (Coach Carol scenario)

Coach Carol manages multiple client organizations. She opens each in a separate browser tab, each on its own host. Every refresh cookie sits on the platform host, and each tab's refresh reads only the cookies at or above its own host — and because refresh is a keyed Workers-KV read (one record per refresh token), there is no per-scope DO for the tabs to contend on.

```mermaid
sequenceDiagram
    participant T1 as Tab 1<br/>(acme.crm.acme-corp)
    participant T2 as Tab 2<br/>(bigco.hr.bigco-hq)
    participant W as Auth Worker
    participant KV as Workers KV

    rect rgba(200, 220, 240, 0.3)
        Note over T1,KV: Tab 1 — https://acme-corp.crm.acme.lumenize.dev/
        T1->>W: POST https://platform.lumenize.dev/auth/refresh-token<br/>Origin: the acme-corp host
        Note over W: the browser sends every refresh cookie<br/>the refresh reads only those at or above acme.crm.acme-corp
        W->>KV: get refresh:{tokenHash-1}
        KV-->>W: record
        W-->>T1: { access_token } (aud: "acme.crm.acme-corp")<br/>NebulaClient connects
    end

    rect rgba(220, 220, 255, 0.3)
        Note over T2,KV: Tab 2 — https://bigco-hq.hr.bigco.lumenize.dev/
        T2->>W: POST https://platform.lumenize.dev/auth/refresh-token<br/>Origin: the bigco-hq host
        Note over W: the same cookies arrive<br/>only those at or above bigco.hr.bigco-hq are read
        W->>KV: get refresh:{tokenHash-2}
        KV-->>W: record
        W-->>T2: { access_token } (aud: "bigco.hr.bigco-hq")<br/>NebulaClient connects
    end

    Note over T1,T2: Both tabs active simultaneously.<br/>Each has its own access token (in memory),<br/>own WebSocket, held by the node its host names.
```

Key properties:
- **One cookie jar, read per host** — every refresh cookie sits on the platform host at `Path=/`, and the refresh keeps only those at or above the asking page's host
- **Independent access tokens** — stored in memory per tab, not shared
- **Independent WebSockets** — each `NebulaClient` has its own socket on the node its page's host names
- **No cross-talk** — updates arrive only on the correct tab's connection
