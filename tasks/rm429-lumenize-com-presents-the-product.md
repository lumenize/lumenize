# lumenize.com presents Lumenize, and the Mesh docs move to legacy.lumenize.com

**Status:** Live at `lumenize.com` since 2026-12-28, with the old site at `legacy.lumenize.com`. It has the home page, a privacy notice, the invitation form and the redirects for old links. The site is in [`lumenize-com/`](../lumenize-com/). [roadmap-lumenize-website.md](roadmap-lumenize-website.md) has what is left. This is row RM429 of [roadmap-pre-alpha.md](roadmap-pre-alpha.md). It gates nothing there.

## Conventions

The items here have IDs others can cite. `G` is a goal, and `Q` is an open question. `D` is a decision. Each is numbered in the order it was raised and never reused. An answered question becomes a decision that records its old number, as in "(was Q1)".

## Objective

> **Build the app only you could. Leave the security to us.**

**Someone who hears about Lumenize can open lumenize.com, see within a minute what it is and whether it is for them, and ask for an invitation.**

- **G1. The first screen says who it is for and what they get.** Dana plans weddings and has never written code. She can tell from the first screen that the site is talking to her.
- **G2. The page shows the product working.** Dana sees an app being built in a chat, and can try it as someone else. The pictures are of Studio itself (D13).
- **G3. The page says why Lumenize, against Lovable and against Bubble and Softr.** She gets one reason she can repeat to a friend. § *What sets Lumenize apart* has the candidates.
- **G4. Dana asks for an invitation and says what she would build.** Her sentence tells Larry whom to invite next. It is also evidence of demand he can show an investor.
- **G5. An investor finds the larger argument one click away.** It covers why now, what protects the business, and who is building it.
- **G8. Dana learns who is behind it, and why to believe him about security.** Larry wrote the original DevSecOps manifesto. He expects to win on evangelism while the product still has rough spots.
- **G6. Every claim is true on the day someone reads it, or is marked "Soon".** The line under the tagline is the one exception, and Larry chose it (D6). § *What the site can say today* is the list.
- **G7. No existing link breaks.** A README on npm that links to `lumenize.com/docs/mesh/calls` still opens that page, now on `legacy.lumenize.com`.

## Context

Until 2026-12-28 lumenize.com was the docs site for the Mesh packages. Its headline was about Cloudflare Workers and Durable Objects. A person invited to build an app would have thought they had the wrong address.

[ADR-021](../docs/adr/021-every-scope-has-its-own-host.md) expected lumenize.com to become the marketing site at beta. Larry wants it sooner, so that he can point pre-alpha and alpha users at it and start to interest some investors.

### What the competition says

I looked at these sites on 2026-12-28. I read Bubble's home page and Lovable's security page whole, most of Softr's home page, and only the headings and first screen of the others.

- **Lovable, Replit and Bolt open the same way.** Each shows a short invitation to build something, above an empty prompt box. None of those first screens says who it is for.
- **Bubble claims the domain expert and the business.** Its headline is about generating an app and turning it into a business. Further down it addresses people who know their industry.
- **Softr claims security.** Its page title offers secure business apps. It argues that software became easy to build and stayed hard to run securely. It also offers permissions within an app, and audit logs.
- **Lovable has a security page.** It lists certifications, and checks that look for problems before an app is published.

So each part of our internal line, "where domain experts build secure SaaS apps and get paid", is already on somebody's home page. The words alone no longer set us apart.

### What sets Lumenize apart

Larry wants to go head to head with Bubble and Softr (2026-12-28). The argument differs by competitor.

**Against Lovable: we run the platform the app lives on.** [Lovable's apps can be hosted anywhere](https://docs.lovable.dev/tips-tricks/self-hosting), so much of an app's security is each builder's to get right. Lumenize separates one tenant from another once, for every app. This is not an argument against Bubble or Softr. Bubble's apps [cannot run outside Bubble](https://manual.bubble.io/account-and-marketplace/application-and-data-ownership/exporting-your-bubble-app) either, and Softr hosts its apps too.

**Against Bubble and Softr: an app starts closed.**

- **In Softr, an app starts open.** Until the builder adds a restriction, [any user may read, change or delete every record](https://docs.softr.io/apps/global-data-restrictions) that the app's screens offer.
- **In Bubble, a type of data with no privacy rules appears to be public.** [Its manual](https://manual.bubble.io/help-guides/data/the-database/protecting-data-with-privacy-rules) labels such a type "Publicly visible" and does not state the default outright. Try it in a real app before the site relies on it.
- **In Lumenize, nobody can open anything until it is shared with them.** In a to-do app, Bob cannot open Alice's lists until she shares one. So a forgotten rule shuts someone out, and a person notices. In an app that starts open, a forgotten rule leaks, and nobody notices.
- **Sharing follows relationships.** Alice shares one list with Bob, and everything in the list follows. Softr writes its rules on tables, user groups and fields.

**The agent is not a difference by itself.** [Softr says its agents act only as the signed-in user](https://www.softr.io/blog/softr-agents). Ours do the same. The difference is what that user can open to begin with.

The site needs care with these:

- **"Walled garden" stays off the site.** It names the builder's worry about being locked in. The site says what the builder gets for it.
- **The site cannot say "audited".** No independent test of the platform's security has been done. [deck-workplan.md](../docs/vision/deck-workplan.md) lists one as still to do.
- **A builder can still share too widely.** So the site promises that everything starts private, and never that a mistake is impossible.

## What the site can say today

A pre-alpha user will test every claim within a day, and an investor will ask about each one.

| Claim | Built? |
|---|---|
| Describe an app in a chat and get a working one | Yes |
| Several people work in the same chat with the agent | Yes |
| Each tenant's data is separate, and each person sees only what they were given | Yes |
| The app's own agent answers from what the asking person may see | Yes, for people trying an app while it is built |
| Every change names who made it, and earlier versions are kept | Yes |
| Try the app as each kind of user before anyone else does | Yes |
| Publish an app to customers | No: [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md), rows RM4 and RM5 |
| Connect an app to outside services | No: [rm3-an-app-reaches-the-outside-world.md](rm3-an-app-reaches-the-outside-world.md) |
| Charge customers and get paid | No, and the design is not decided: [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md), row RM322 |

"Built" means built on the `pre-alpha` branch. Production was last deployed on 2026-07-06, so the site's link to the product waits for RM50 in [roadmap-pre-alpha.md](roadmap-pre-alpha.md).

### What the page says about it

This block sits beside the invitation, so nobody asks for one under a wrong idea (D3):

> **Sign up for the alpha. We invite a few builders at a time.**
>
> **Today:** Describe your app and watch it get built. Bring in people to build it with you. Try it as each person who will use it.
>
> **Soon:** Open it to your own customers. Connect it to other services, and get paid for it.

The page also has a section of its own on selling an app, with a "Soon" tag above the heading "Sell it, and get paid." (D6). It names no price, date or way of paying.

## Relationships

- **RM50 in [roadmap-pre-alpha.md](roadmap-pre-alpha.md)** puts the product a visitor is invited to on `lumenize.dev`. The site can go live first.
- **RM197 in [roadmap-backlog.md](roadmap-backlog.md)** asks what the bare `lumenize.dev` address shows. Once this site exists, a redirect to it may be the whole answer.
- **[roadmap-mesh-1-alpha.md](roadmap-mesh-1-alpha.md)** rewrites the Mesh docs for 1.0. Until then the ones on `legacy.lumenize.com` stay as they are.

## Current state

**The old site.** It was last deployed on 2026-05-05 and has 148 pages. That deploy matches commit `c0ab903`, made 37 seconds before it.

- **Rebuilding it from that commit is unreliable.** The commit does not install from a clean clone. With repairs it built, but without the generated API pages, and its example check failed.
- **Copying the old site works.** A short script fetched every page and asset in under ten seconds. The copy opens and navigates in a browser.

**The source in `website/`.** It describes unreleased code in places, and its docs checker skips most Mesh pages. It stays where it is, because Studio's agent reads `website/docs/nebula` on every turn.

## The pages

These are the pages (D4, D9). Home and the privacy notice launched first, and About came next. The other two follow, and nothing links to them until they exist:

- **Home, for the builder.** The tagline comes first, then an app being built. After that come other people's fields, selling it, why everything starts private, and the block beside the invitation that says what works today and what comes soon. One line under why everything starts private says who is behind it, and links to About.
- **About, for anyone who asks who "us" is.** It says why we are building Lumenize, then who we are. Larry is the first person on it, and Jennifer joins later.
- **How it stays private.** It makes the tagline's promise exact, in plain words. It says how an app starts closed, how sharing works and what the agent may see. It also says what an admin can open, which the home page leaves out. It is the page to link to from a security talk.
- **The bigger picture, for an investor.** It covers why now, what protects the business and Larry's history. It ends with a way to write to him.
- **A short privacy notice.** The invitation form collects an email address and a sentence.

The [Manifesto for AI Agency](../docs/vision/manifesto.md), a blog and an FAQ wait (D11). Larry sends the investor's link himself, so that page can come last.

## The look

The look is Poster (D5): full fields of the logo's orange, very large type and the swirl cropped large. The [home page mock-up](https://claude.ai/artifact/VwKAbgyaPLgXEHosJvhVjG) shows it, and only Larry can open it.

- **Studio is shown in real captures (D13).** Dana and Marcus have planned weddings for 20 years. Dana asks for an app they can sell to other planners, and Studio's agent built the one beside the chat, Big Day.
- **The tabs show who the app is for.** Betty runs Rosebud Weddings and uses Dana's app, and her tab is open first. Charlie is getting married, and sees only their own wedding. That wedding, Charlie & Sam, shows in the picture of Betty's list, so a visitor has met Charlie before the page names them. Clicking a tab in the picture shows that person's view. On a phone the chat comes first, and then each person's view at a phone's size.
- **The words in Studio's chat were written for the site (D14).** They are laid over the real chat in Studio's own page. The agent asks one short question, Dana hands it to Marcus, and he starts to answer. The app beside the chat is the one Studio's agent built.
- **The app carries its customer's name.** Rosebud Weddings is at the top of it, and Big Day is what planners pay for.
- **A second capture shows the app's agent, Rosie.** Charlie asks what other couples spend on flowers. Rosie can't see that, and offers to ask Betty (D15). Charlie is a real member there. A capture of Dana trying the app as Charlie was too hard to follow (Larry, 2026-12-29).
- **Sharing is drawn.** A visitor shares one of Alice's lists and sees what Bob can then open.
- **The captures have no caption** (Larry, 2026-12-28).
- **They came from a local stack, so the text of the address bar was changed** from `lumenize.localhost:5174` to `lumenize.dev`. The faces are the site's own drawings. RM444 of [roadmap-lumenize-website.md](roadmap-lumenize-website.md) takes them again on `lumenize.dev`.

## The old pages

The old site is at `legacy.lumenize.com`. Its files are still those of the `lumenize-website` Worker, and were not rebuilt or uploaded again. `lumenize.com` is the new Worker, `lumenize-com`.

- **Old links still work.** The new Worker sends any address it has no page for to the same address on `legacy.lumenize.com`. For example, `lumenize.com/docs/mesh/calls` opens `legacy.lumenize.com/docs/mesh/calls`.
- **A Worker in front corrects each old page as it is served** (2026-12-29). Every page named `lumenize.com` as its own address, to search engines and in its scripts. `lumenize-legacy`, in `lumenize-com/legacy/`, changes that to `legacy.lumenize.com`, and adds a banner that links to the new site. The blog's feeds keep the old address, or a reader app would show every post again.
- **`website/wrangler.jsonc` names no address.** So a later `npm run deploy` there cannot take either one back. It would still replace the old pages with a build of today's source.
- **Links on npm that were already broken now work.** For example, `lumenize.com/docs/testing` opens the testing package's usage page. The `RENAMED` list in `lumenize-com/src/worker.js` holds them.

## Launch

Larry set this order (2026-12-28):

1. The site goes live as it is, with the illustration and with "get paid" advertised. (Done 2026-12-28)
2. Studio and the apps it builds are made to look better, which is RM434 of [roadmap-pre-alpha.md](roadmap-pre-alpha.md). Captures of them then replace the illustration. (The captures went live on 2026-12-29. The look of an app's chat is left.)
3. Larry moves "get paid" to [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md). Opening an app to customers is already there. (Done 2026-12-28)
4. **Nobody is sent to the site until all of that is done.** That means no advertising, no posts and no link from a talk.

## Decisions

| # | Decision | Rejected alternative, and why |
|---|---|---|
| D1 | The site is for the builder, and asks them to request an invitation and say what they would build. The investor's argument is one click away. (Larry, 2026-12-28; was Q1) | **The investor first:** a builder would land on a pitch that is not about them. **Both on one page:** the headline would have to be vague enough to cover both. |
| D2 | The tagline is "Build the app only you could. Leave the security to us." The line beneath it is still a draft: "Describe it in a chat. Everything starts private, and people see only what is shared with them." It has to keep the promise in the tagline exact. (Larry, 2026-12-28; was Q2) | **"You know the work. We know the security."** On its own it could be a security consultancy, though it would suit a talk. **"Build the app your customers can trust."** Any competitor could use it. **"Turn what you know into software people pay for."** It is not true until publishing and payments exist. |
| D3 | **Changed in part by D6.** The site uses the present tense only for what works. A block beside the invitation says what comes next and later, with no dates. "Get paid for it" is under *Later*. § *What the page says about it* has the text. (Larry, 2026-12-28; was Q3) | **Say nothing about the gaps:** a builder finds out after the invitation, and feels misled. **Describe the finished product and call it pre-alpha:** one overstated claim undercuts a pitch about trust. **A roadmap with dates:** each date that slips is public. |
| D4 | The site launches with the pages in § *The pages*. (Larry, 2026-12-28; was Q4) | **Home only:** the security promise would have to fit in a paragraph, and an investor would get nothing. **Home and the investor's page:** a security audience would land on a page written for a bookkeeper. **The manifesto and a blog as well:** the manifesto waits until each line has a public argument to link to, and it lands better beside a talk. An empty blog looks abandoned. |
| D5 | The look is Poster. Illustrations stand in for captures of the product until Studio and the apps it builds look good enough to show. (Larry, 2026-12-28; was Q5) | **Workshop**, light and quiet like Studio: it was the least memorable. **Demonstration**, sky blue with orange: its sharing demo moved into Poster. **Captures from test runs:** neither Studio nor the apps look good enough yet, and they showed test names and a localhost address. |
| D6 | The site advertises "get paid" now, before it is built. The pre-alpha block has only *Today* and *Soon*, and *Soon* joins what D3 split into *Next* and *Later*. (Larry, 2026-12-28) | **Leave "get paid" out until it works, as D3 did:** alpha users would not see where this is going, and the site would lose its strongest hook. The risk D3 named is that a builder finds out late. The "Soon" tag answers it, and no traffic is sent to the site until the work catches up. |
| D7 | The illustration shows Dana selling her app. Betty Bookkeeper and Charlie Client are its personas. (Larry, 2026-12-28) | **Dana and one of her own clients, Rosa:** it showed a tool for Dana's own practice and never anyone buying it. **Gigi Kaizen:** it is Jennifer's real app, so the page would show her idea before she chooses to. |
| D9 | Larry's photo and bio are on an About page, and the home page keeps one line about him. (Larry, 2026-12-29) | **The bio on the home page, as it launched:** it came between the builder and the invitation, and left no place for Jennifer. **No line at home:** "Leave the security to us" would never say who "us" is. |
| D10 | The line under the tagline says "get paid" with no "Soon". (Larry, 2026-12-29) | **"Soon" beside it, as Jennifer's review asked:** getting paid will work before a stranger is invited, and Larry explains it to each pre-alpha tester himself. |
| D11 | There is no FAQ and no blog yet. (Larry, 2026-12-29) | **An FAQ now, from the questions in Jennifer's review:** some of its answers wait on decisions about ownership and price. **A blog post that answers them:** most are FAQ material. |
| D12 | The site says "alpha" and never "pre-alpha". (Larry, 2026-12-29) | **"Lumenize is in pre-alpha", as it launched:** most readers would not know the word. |
| D13 | The example is a wedding planner's app, shown in real captures of Studio. This changes D5's illustrations and D7's cast. (Larry, 2026-12-29) | **The bookkeeping app, as it launched:** people in Larry's family who read the page found it confusing, and "papers" most of all. **A drawing of the wedding app:** Studio and the apps it builds now look good enough to show. |
| D14 | The chat in the pictures is written for the site and not captured, so that it shows both the agent's question and Marcus helping to build. (Larry, 2026-12-29) | **The real chat, as it was captured:** Dana's first post names Marcus, and he was nowhere in the picture. The agent's real questions filled the space. |
| D15 | The page says that when what a person may see isn't enough, the app's agent offers another way forward. Rosie offering to ask Betty is the example. (Larry, 2026-12-30) | **Only that Rosie can't say:** privacy reads as a dead end. **That it offers to ask someone who can say yes:** the sentence about Rosie says that again. **That every refusal comes with a way forward:** the agent is told to offer one, but it is a model, and the site claims only what holds when someone tries it. |
| D8 | The old Worker keeps its files and takes the address `legacy.lumenize.com`. (2026-12-28; was Q6) | **Publish a copy of the old site from a new Worker:** it adds a second copy to keep and gains nothing until the banner is wanted. **Rebuild the old site from source:** § *Current state* says why that is unreliable. |
