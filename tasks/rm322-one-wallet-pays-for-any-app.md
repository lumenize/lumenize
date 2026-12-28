# One wallet pays for what a person uses in any app

**Status:** goals only, written 2026-12-28 for Larry to edit. There is no design here yet, and none should be added until § *Before the design* is settled. This is row RM322 of [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md). It follows RM5, since only a published app has anyone to charge.

## Conventions

The items here have IDs others can cite. `G` is a goal, `B` is something that stands in the way today, and `Q` is an open question. Each is numbered in the order it was raised and never reused, so "Q2" stays Q2 when Q1 is answered. An answered question becomes a decision, `D`, that records its old number.

## Objective

**A person adds money once with Lumenize and spends it in any app on the platform, and the user-developer whose app they used is paid.**

Dana keeps books, and she sells an app that other bookkeepers use to close each month. Betty is one of her customers. Jennifer's app, Gigi Kaizen, charges for only one thing, which is chatting with its agent.

*In Studio, for the user-developer:*

- **G1. Dana sets a price by saying it in the chat.** She types "charge $20 a month, and $0.40 for each report." She opens no account with a payment company, and her app has no payment page to build or keep safe.
- **G2. Dana tries paying before anyone pays.** She opens her app as Betty, buys a report with test money, and sees what Betty would see. No real money moves.
- **G3. Dana is paid.** She can see what her app earned and from what. The money reaches her bank, less Lumenize's cut. Lumenize handles the card, the sales tax, the refunds and the chargebacks.

*In an app, for the person who uses it:*

- **G4. Betty adds money once.** She adds $50 to use Dana's app. Next week she opens a scheduling app by someone she has never heard of, and pays there with no checkout.
- **G5. Betty knows what a thing costs before she pays for it, and where her money went.** The button says $0.40, in dollars. Her wallet lists each charge with its app, its time and what it was for.
- **G6. An app never takes more than Betty agreed to.** A bug in Dana's app makes the same report 400 times. Betty does not lose $160, and nobody had to notice first. This is the promise on lumenize.com, "Leave the security to us", applied to money.
- **G7. Running out of money stops what costs money, and nothing else.** Betty's wallet reaches zero. The app tells her so and offers to add more. She can still open it and read everything she has stored.
- **G8. An app can give some use away each month.** Gigi Kaizen gives each person a few dollars of chat a month, in an amount Jennifer sets. They add money to keep going. Jennifer's own documents already tell Studio's agent to expect this.

*Behind the apps:*

- **G9. Each model call is paid for as it happens.** Someone who chats with Gigi all day costs Jennifer nothing beyond what she chose to give away, and leaves no bill with Lumenize.
- **G10. A wrong charge can be found and put right.** Betty says she never asked for a report. The charge names the action, who did it and when, and her $0.40 can go back.

G1, G3, G4, G5 and G9 come from [strategy.md](../docs/vision/strategy.md) § *How the money moves*. G8 comes from there and from Gigi Kaizen. G2, G6, G7 and G10 are Claude's proposals.

## Context

Larry moved this ahead on 2026-12-28, because getting paid is part of what sets Lumenize apart. lumenize.com advertises it, marked "Soon". [rm429-lumenize-com-presents-the-product.md](rm429-lumenize-com-presents-the-product.md) § *Launch* sends nobody to that site until the work catches up.

**Taking payments is no longer enough to stand out.** I read these pages on 2026-12-28, and only these:

- **[Lovable](https://docs.lovable.dev/features/payments)** adds subscriptions and one-time payments from a chat request, through Paddle or Stripe. The builder fills in a form, and goes through the provider's verification before going live.
- **[Replit](https://docs.replit.com/features/monetization/overview)** does the same through Whop, Stripe or RevenueCat. With Whop, its agent creates the account.

I saw only search summaries for the two we go up against. [Bubble](https://manual.bubble.io/core-resources/bubble-made-plugins/stripe) and [Softr](https://docs.softr.io/integrations/etS18kJqm1fuD58KCsjC3z/stripe-checkout/iBomMEucRZtM2y6HuutYVC) both appear to have the builder connect a Stripe account of their own. Someone should try both before the site claims anything about them.

**So the difference has to come from the goals those pages do not offer.** Each of them sets up payments one app at a time. None mentions these:

- a customer who pays a second app with no checkout (G4)
- the platform stopping a charge the customer never agreed to (G6)
- an agent's use paid for by the person who uses it, so the builder never fronts it (G9)

## Relationships

- **After RM5**, a tenant Star that serves the published app: [rm4-rm5-rm321-a-tenant-star-runs-the-published-app.md](rm4-rm5-rm321-a-tenant-star-runs-the-published-app.md).
- **RM24**, [rm24-anonymous-visitors-read-what-anyone-may.md](rm24-anonymous-visitors-read-what-anyone-may.md), keeps the author of each grant to `anyone`. That author pays for an anonymous visitor's read.
- **RM422**, [rm422-signup-sign-in-and-home-reworked.md](rm422-signup-sign-in-and-home-reworked.md), leaves it to pricing to steer people who build only for themselves (its D6). It expects a solopreneur's wallet to have a minimum top-up. Q1 meets it.
- **[on-hold/tenant-ai-billing.md](on-hold/tenant-ai-billing.md)** studied how to measure what each tenant costs us. Its findings on token counts, and on AI Gateway's cost being an estimate, carry over.
- **RM3**, [rm3-an-app-reaches-the-outside-world.md](rm3-an-app-reaches-the-outside-world.md), lists Stripe as something an app could call for itself. Strategy proposes the wallet as the only way to pay in an app, so that example goes if strategy is decided as written.

## What stands in the way today

**Already there:** a call names both parties to a charge (Larry, 2026-12-09). The token's `sub` names the person who pays. The Star the call ran on names the app, and so who is paid.

- **B1. Nothing records what an action cost.** Each model call logs its token counts and who it was for, and nothing stores them. AI Gateway's own cost figure is an estimate.
- **B2. An app has no way to state a price.** Nothing in its source says `$0.40 per report`, and nothing would read it.
- **B3. The balance has no home.** Any Star a person uses can spend from their wallet, so it cannot live in one Star. A singleton cannot hold it either ([ADR-018](../docs/adr/018-singleton-is-the-scarce-resource.md)). One Durable Object per person adds a hop to each charge. A Star that settles its charges in batches avoids the hop, and lets a person overspend a little, which G7 would have to allow for.
- **B4. Some of the agent's turns have nobody to charge.** When an app's agent speaks first, the turn runs as the Star's own system principal, because no person asked for it.

## Before the design

These take weeks and need no code, so they can start while RM5 is built:

- **Decide [strategy.md](../docs/vision/strategy.md) § *How the money moves*.** It is still a proposal, and it holds its own open questions, such as Lumenize's cut and whether a balance expires.
- **Settle which legal entity sells the usage packs.** It signs with the payment processor, owes the sales tax, and pays the user-developers.
- **Ask a lawyer what the wallet is.** The question is whether holding Betty's $50, and later paying part of it to Dana, makes Lumenize a money transmitter.
  - **The federal rule may leave room.** It excludes a prepaid balance of up to $2,000 that can be spent only with a defined group of merchants. [FinCEN's FAQ](https://www.fincen.gov/resources/statutes-regulations/guidance/frequently-asked-questions-regarding-prepaid-access) says those merchants may be unaffiliated. Whether a group that anyone can join by building an app still counts is the question to ask.
  - **Each state has its own rules,** and an exemption from the federal one does not settle them.
  - **A processor may carry this for us,** by holding the money and making the payouts under its own licenses.
- **Choose the payment processor.** Stripe was the plan, chosen before the wallet existed. The wallet asks for more than taking a card: someone to be the merchant of record, payouts to many people with identity checks and tax forms, and prepaid credit with metering.
  - **Stripe's own merchant of record service looks like a poor fit.** [Managed Payments](https://docs.stripe.com/payments/managed-payments/eligibility) does not support a platform on Stripe Connect, and requires that the product is not sold through a platform or marketplace. Ask Stripe whether Lumenize could still sell its own usage packs that way.
  - **Compare it with processors that are the merchant of record,** such as Paddle.
  - **Compare the billing layers for prepaid credit** that sit on top of a processor. Orb, Metronome and Lago are examples.
  - **For each, say how it meets each need,** and what a pack, a charge and a payout cost.

## Open questions

Each of these changes the goals. Design questions wait.

- **Q1. Does Dana's own building come out of her wallet too?** RM422's D6 assumes that it does. The goals above cover only what happens inside a finished app.
  - **Yes, from the same wallet.** Dana is one person with one balance, and what her app earns could pay for her building. Studio then needs a price, and pre-alpha users have never seen one.
  - **Later, as its own item.** This task stays smaller. We go on carrying what Studio costs.
  - **Recommendation: yes, and it adds a goal here.** It is the same wallet and the same metering, and Studio's model calls are the first bill we have.
- **Q2. Who pays for what an app gives away?** That is G8's free chat, and the turns an agent starts by itself (B4). Gigi Kaizen charges nothing else, so Jennifer has no income from it to cover them.
  - **The user-developer's wallet.** Whoever sets the amount pays for it, and what the app earns refills it. Jennifer then needs money in a wallet before anyone can chat for free.
  - **Lumenize.** It costs Jennifer nothing to begin, and leaves us an open-ended bill that G9 is meant to end.
  - **Recommendation: the user-developer's wallet.** Lumenize can put a starting amount in it, which keeps the beginning free and the bill bounded. It depends on Q1.
- **Q3. What ships first?** The legal and processor work falls mostly on paying other people.
  - **Lumenize sells only its own usage first.** People add money and spend it on chat with an app's agent, and on building if Q1 is yes. No user-developer is paid yet, so there are no payouts. It gives Gigi Kaizen what it is waiting for. The lawyer should confirm that it also avoids the question above.
  - **Everything at once.** "Get paid" is what sets us apart, and the first choice does not deliver it.
  - **Recommendation: Lumenize's own usage first, then prices and payouts, both in this task.** Traffic to lumenize.com waits for the second. The first proves the wallet with real money while the lawyer and the processor are settled.

## Not in this task

- **A business that wants an invoice, or a balance its staff share.** The wallet starts as one person's.
- **Helping people find apps to spend money in.**
- **Apps sold through Apple's or Google's stores,** which have their own payment rules.
