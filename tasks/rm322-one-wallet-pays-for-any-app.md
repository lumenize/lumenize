# One wallet pays for what a person uses in any app

**Status:** goals only, written 2026-12-28 for Larry to edit. There is no design here yet, and none should be added to a stage until its part of § *Before the design* is settled. This is row RM322 of [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md). It follows RM5, since Betty can only spend in a published app.

## Conventions

The items here have IDs others can cite. `G` is a goal, `B` is something that stands in the way today, `Q` is an open question, and `D` is a decision. Each is numbered in the order it was raised and never reused, so "Q2" stays Q2 when Q1 is answered. An answered question becomes a decision that records its old number.

## Objective

**A person adds money once with Lumenize and spends it in any app on the platform, and the user-developer whose app they used is paid.**

Dana keeps books, and she sells an app that other bookkeepers use to close each month. Betty is one of her customers. Jennifer's app, Gigi Kaizen, charges for only one thing, which is chatting with its agent.

*In Studio, for the user-developer:*

- **G1. Dana sets a price by saying it in the chat.** She types "charge $20 a month, and $0.40 for each report." She opens no account with a payment company, and her app has no payment page to build or keep safe.
- **G2. Dana tries paying before anyone pays.** She opens her app as Betty, buys a report with test money, and sees what Betty would see. No real money moves.
- **G3. Dana is paid.** She can see what her app earned and from what. The money reaches her bank, less Lumenize's cut. Lumenize handles the card, the sales tax, the refunds and the chargebacks.
- **G11. Dana builds from the same wallet** (D1). She adds money once, and it pays for what Studio's agent does for her. What her app earned last month can pay for this month's building. Lumenize puts a starting amount in her wallet, so beginning costs her nothing (D2).

*In an app, for the person who uses it:*

- **G4. Betty adds money once.** She adds $50 to use Dana's app. Next week she opens a scheduling app by someone she has never heard of, and pays there with no checkout.
- **G5. Betty knows what a thing costs before she pays for it, and where her money went.** The button says $0.40, in dollars. Her wallet lists each charge with its app, its time and what it was for.
- **G6. An app never takes more than Betty agreed to.** A bug in Dana's app makes the same report 400 times. Betty does not lose $160, and nobody had to notice first. This is the promise on lumenize.com, "Leave the security to us", applied to money.
- **G7. Running out of money stops what costs money, and nothing else.** Betty's wallet reaches zero. The app tells her so and offers to add more. She can still open it and read everything she has stored.
- **G8. An app can give some use away each month.** Gigi Kaizen gives each person a few dollars of chat a month, in an amount Jennifer sets. It comes out of her wallet (D2). They add money to keep going. Jennifer's own documents already tell Studio's agent to expect this.

*Behind the apps:*

- **G9. Each model call is paid for as it happens.** Someone who chats with Gigi all day costs Jennifer nothing beyond what she chose to give away, and leaves no bill with Lumenize.
- **G10. A wrong charge can be found and put right.** Betty says she never asked for a report. The charge names the action, who did it and when, and her $0.40 can go back.

G1, G3, G4, G5 and G9 come from [strategy.md](../docs/vision/strategy.md) § *How the money moves*. G8 comes from there and from Gigi Kaizen. G11 comes from D1 and D2. G2, G6, G7 and G10 are Claude's proposals.

**The goals ship in two stages** (D3):

1. **Lumenize sells its own usage.** People add money, and spend it on building in Studio and on chat with an app's agent. This stage delivers G4 to G11, for those two uses only. Nobody is paid yet, so Jennifer refills her wallet herself.
2. **User-developers set prices and are paid.** This adds G1, G2 and G3, and extends the other goals to the prices an app sets. What Dana's app earned can now pay for her building.

## Context

Larry moved this ahead on 2026-12-28, because getting paid is part of what sets Lumenize apart. lumenize.com advertises it, marked "Soon". [rm429-lumenize-com-presents-the-product.md](rm429-lumenize-com-presents-the-product.md) § *Launch* sends nobody to that site until the work catches up.

**Taking payments is no longer enough to stand out.** I read these pages on 2026-12-28, and only these:

- **[Lovable](https://docs.lovable.dev/features/payments)** adds subscriptions and one-time payments from a chat request, through Paddle or Stripe. Lovable creates the account at either one. For Paddle the builder fills in a verification form, and for Stripe they claim the account. Stripe is the merchant of record by default for digital products that qualify.
- **[Replit](https://docs.replit.com/features/monetization/overview)** does the same through Whop, Stripe or RevenueCat. With Whop, its agent creates the account. With Stripe, the agent sets up a test account, and the builder connects a live one of their own.

I saw only search summaries for the two we go up against. [Bubble](https://manual.bubble.io/core-resources/bubble-made-plugins/stripe) and [Softr](https://docs.softr.io/integrations/etS18kJqm1fuD58KCsjC3z/stripe-checkout/iBomMEucRZtM2y6HuutYVC) both appear to have the builder connect a Stripe account of their own. Someone should try both before the site claims anything about them.

**So the difference has to come from the goals those pages do not offer.** Each of them sets up payments one app at a time. None mentions these:

- a customer who pays a second app with no checkout (G4)
- the platform stopping a charge the customer never agreed to (G6)
- an agent's use paid for by the person who uses it, so the builder never fronts it (G9)

## Relationships

- **After RM5**, a tenant Star that serves the published app: [rm4-rm5-rm321-a-tenant-star-runs-the-published-app.md](rm4-rm5-rm321-a-tenant-star-runs-the-published-app.md).
- **RM24**, [rm24-anonymous-visitors-read-what-anyone-may.md](rm24-anonymous-visitors-read-what-anyone-may.md), keeps the author of each grant to `anyone`. That author pays for an anonymous visitor's read.
- **RM422**, [rm422-signup-sign-in-and-home-reworked.md](archive/rm422-signup-sign-in-and-home-reworked.md), leaves it to pricing to steer people who build only for themselves (its D6). It expects a solopreneur's wallet to have a minimum top-up. D1 gives that wallet something to pay for.
- **[on-hold/tenant-ai-billing.md](on-hold/tenant-ai-billing.md)** studied how to measure what each tenant costs us. Its findings on token counts, and on AI Gateway's cost being an estimate, carry over.
- **RM3**, [rm3-an-app-reaches-the-outside-world.md](rm3-an-app-reaches-the-outside-world.md), lists Stripe as something an app could call for itself. Strategy proposes the wallet as the only way to pay in an app, so that example goes if strategy is decided as written.

## What stands in the way today

**Already there:** a call names both parties to a charge (Larry, 2026-12-09). The token's `sub` names the person who pays. The Star the call ran on names the app, and so who is paid.

- **B1. Nothing records what an action cost.** Each model call logs its token counts and who it was for, and nothing stores them. AI Gateway's own cost figure is an estimate. RM457 of [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md), a page that shows Larry what each app costs, needs the same record.
- **B2. An app has no way to state a price.** Nothing in its source says `$0.40 per report`, and nothing would read it.
- **B3. The balance has no home.** Any Star a person uses can spend from their wallet, so it cannot live in one Star. A singleton cannot hold it either ([ADR-018](../docs/adr/018-singleton-is-the-scarce-resource.md)). One Durable Object per person adds a hop to each charge. A Star that settles its charges in batches avoids the hop, and lets a person overspend a little, which G7 would have to allow for.
- **B4. Some of the agent's turns do not name who pays.** When an app's agent speaks first, the turn runs as the Star's own system principal, because no person asked for it. D2 says the user-developer pays, and nothing in the call names them.

## Before the design

**The first stage needs only part of the wallet model** (D4): each person has one balance, it is counted in dollars, and Lumenize is the seller. The items below take weeks and need no code, so they can start while RM5 is built.

- **Settle which legal entity sells the usage packs.** It signs with the payment processor, owes the sales tax, and pays the user-developers.
- **Ask a lawyer what the wallet is.** The question is whether holding Betty's $50, and later paying part of it to Dana, makes Lumenize a money transmitter.
  - **The federal rule may leave room.** It excludes a prepaid balance of up to $2,000 that can be spent only with a defined group of merchants. [FinCEN's FAQ](https://www.fincen.gov/resources/statutes-regulations/guidance/frequently-asked-questions-regarding-prepaid-access) says those merchants may be unaffiliated. Whether a group that anyone can join by building an app still counts is the question to ask.
  - **Does the first stage avoid the question?** In it Lumenize sells only its own usage and pays nobody (D3). Ask the lawyer to confirm it.
  - **D1 adds a question.** The same balance can hold money Betty or Dana put in and money Dana earned. We owe her the second kind. Ask whether the two must be kept apart, and whether either may expire.
  - **Each state has its own rules,** and an exemption from the federal one does not settle them.
  - **A processor may carry this for us,** by holding the money and making the payouts under its own licenses.
- **Choose the payment processor, with payouts in mind.** One that cannot make them would have to be replaced for the second stage. Stripe Connect is the starting point. Larry remembered it, and Claude recommended it on 2026-11-24, before the wallet was proposed.
  - **What we looked at then was a payment per app.** Each user-developer has an account under ours, and their tenants are that account's customers. Each payment carries our cut as a fee. What we bill the user-developer is separate from what their tenants pay them.
  - **Connect also allows the wallet's arrangement.** Lumenize can be the [merchant of record](https://docs.stripe.com/connect/merchant-of-record), take Betty's $50, and [transfer](https://docs.stripe.com/connect/separate-charges-and-transfers) Dana's share later. Stripe's own example is a rideshare app that takes the fare and pays the driver. The refunds and disputes are then ours.
  - **Stripe's prepaid credit cannot be the wallet.** Its [billing credits](https://docs.stripe.com/billing/subscriptions/usage-based/billing-credits) may not be used for payments to third parties, and Dana is one. So we keep the balance ourselves, or in another product.
  - **Stripe's own merchant of record service does not work with Connect.** [Managed Payments](https://docs.stripe.com/payments/managed-payments/eligibility) also requires that the product is not sold through a platform or marketplace. With Connect, the sales tax is therefore ours to handle. The service might still fit Lumenize selling only its own usage, which is the first stage (D3).
  - **Questions for Stripe.** Can we hold Betty's unspent money for months before transferring any of it? Can what Dana's app earned pay for her building, as D1 asks, before it is paid out?
  - **Compare it with processors that are the merchant of record,** such as Paddle. The question for each is whether it can pay many user-developers.
  - **Compare the billing layers for prepaid credit** that sit on top of a processor. Orb, Metronome and Lago are examples.
  - **For each, say how it meets each need,** and what a pack, a charge and a payout cost.

**Before the second stage, decide [strategy.md](../docs/vision/strategy.md) § *How the money moves*,** using what the first stage taught us. These parts of it are still open:

- whether the wallet is the only way to pay in an app, or an app may also use a payment account of its own
- how an app sets its prices, and whether a subscription is a monthly draw on the wallet
- Lumenize's cut
- what the lawyer says about paying user-developers

**Until then, promise nothing that closes one of these off.** What we tell the first people who add money, such as what their balance can buy and whether it expires, has to leave room for spending it in someone else's app later.

## Decisions

| # | Decision | Rejected alternative — why |
|---|---|---|
| D1 (was Q1) | **A user-developer's building in Studio comes out of their own wallet, the same one they spend from in apps** (Larry, 2026-12-28). One person has one balance, and what their app earns can pay for more building. Studio then needs a price, which pre-alpha users have never seen. | Later, as its own item: it is the same wallet and the same metering, and we would go on carrying what Studio costs. |
| D2 (was Q2) | **What an app gives away comes out of the user-developer's wallet, and Lumenize puts a starting amount in it** (Larry, 2026-12-28). This covers G8's free chat and the turns an agent starts by itself (B4). Whoever sets the free amount pays for it, and what the app earns refills it. Our cost stops at the starting amount. | Lumenize pays: it leaves us a bill with no limit, which G9 is meant to end. |
| D3 (was Q3) | **Lumenize sells its own usage first, then come prices and payouts, both in this task** (Larry, 2026-12-29). The first stage gives Gigi Kaizen the paid chat it is waiting for. It also tries the wallet with real money while the lawyer and the processor are settled. Traffic to lumenize.com waits for the second stage, which is the one the site advertises. | Everything at once: nothing would ship until the legal and payout work is done, including the chat that Gigi Kaizen needs. |
| D4 | **The rest of the wallet model is decided after the first stage has run** (Larry, 2026-12-29). By then we will have seen how people use a balance, and what the processor makes possible. | Decide it now, subject to the lawyer: the first stage does not need it, and we would be choosing before we had learned anything. |

## Not in this task

- **A business that wants an invoice, or a balance its staff share.** The wallet starts as one person's.
- **Helping people find apps to spend money in.**
- **Apps sold through Apple's or Google's stores,** which have their own payment rules.
