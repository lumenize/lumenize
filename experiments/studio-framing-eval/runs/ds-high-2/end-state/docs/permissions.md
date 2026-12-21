# Permissions

Which sharing shape each relationship in this app got, and why. Nebula's org tree can express the same intent two ways — a **grant** on a node (limited sharing: one party owns the node, the other holds `read` or `write` on it) or a **second parent** (co-ownership: the resource sits under both, and either may act on it) — and which is right turns on whether either party may leave. A decision here is what stops the same relationship being re-proposed the other way.

## The model

The app has one node of its own, `almanacs`, made by the `onNewOntologyVersion` hook. Beneath it sits one node per person — their almanac — and every entry that person keeps attaches to that node. A person holds `admin` on their own almanac node and on nothing else, so their entries are theirs alone: nobody else's page can read the node, and the host refuses any query or read at it. The person who administers the workspace holds no grant at all, as the app's owner does, and makes an almanac node for themself the first time they open the app.

## Decisions

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| a person and their own almanac | a grant: the person holds `admin` on their own almanac node, under `almanacs` | co-ownership — there is nobody to co-own with; the request is that nobody else can see it |
| two people's almanacs | no relationship at all: each almanac is a sibling node under `almanacs`, and neither person holds a grant on the other's | a shared node over both — a grant there would let each read the other's entries, which the request rules out |
| the workspace admin and a person's almanac | no grant: the admin holds nothing on any almanac node, and reads everything only through the admin bit their token carries | a grant on `almanacs` — it would cascade to every person's almanac, and a page deciding from grants would then show the admin everyone's entries |

## What the app cannot promise

The admin's reach is the platform's, not the app's. A person who administers the workspace holds no grant anywhere and still reads every node of the tree, so no grant, no node and no code in this app can hide an almanac from them. The app therefore never claims "nobody else can see it": it says that no other person's page can open an almanac, and that the workspace's administrator holds a master key the app cannot take away. A request to make an almanac invisible to the administrator is one to refuse, and to say plainly why.
