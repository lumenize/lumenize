# Permissions

Which sharing shape each relationship in this app got, and why. Nebula's org tree can express the same intent two ways — a **grant** on a node (limited sharing: one party owns the node, the other holds `read` or `write` on it) or a **second parent** (co-ownership: the resource sits under both, and either may act on it) — and which is right turns on whether either party may leave. A decision here is what stops the same relationship being re-proposed the other way.

## The model

Every almanac is one person's own. The app's node `almanacs` holds nothing itself: beneath it sits one node per person, and that person's `Almanac` resource and every `Recipe` written in it attach there. Each person is invited onto their own node alone, at `admin`, so a grant reaches their own almanac and nothing else. Nobody is granted anything on `almanacs` itself — a grant there would cascade into everybody's almanac at once. A person who administers the workspace holds no grant and reads every node, which is how the app's owner sees the whole workspace; the app offers them a node of their own the same way it does anyone else.

Handing an almanac down — a later piece of the work — will be a new grant on a person's node, or a copy of entries into a grandchild's own. Nothing about that is decided here.

## Decisions

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| a person and their own almanac | a grant: the person holds `admin` on a node of their own beneath `almanacs` | co-ownership — there is no second party yet, and an almanac is one person's own |
| two people and their almanacs (today) | no relationship: neither holds anything on the other's node | a grant on `almanacs` — it would cascade to every person's almanac, so nobody's almanac would be their own |
| the app's owner and every almanac | no grant: the owner administers the workspace and reads every node through their token | an `admin` grant on `almanacs` — it would put the owner in the grant table as if they were a member of each almanac, and a page decides what to offer from `permissionAt`, never from `grants` |
