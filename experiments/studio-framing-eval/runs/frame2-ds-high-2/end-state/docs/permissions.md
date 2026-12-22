# Permissions

Which sharing shape each relationship in this app got, and why. Nebula's org tree can express the same intent two ways — a **grant** on a node (limited sharing: one party owns the node, the other holds `read` or `write` on it) or a **second parent** (co-ownership: the resource sits under both, and either may act on it) — and which is right turns on whether either party may leave. A decision here is what stops the same relationship being re-proposed the other way.

## The model

The app has one node of its own, `almanac` (`ALMANAC_NODE_ID` in `src/ontology/index.ts`), and nothing sits on it directly. Beneath it is one node per person's almanac, and every `Recipe` a person keeps attaches to their own almanac node. A person holds `admin` on their own almanac node and no grant anywhere above it, so each almanac is private to its keeper. A page finds the almanac to show by looking for the node under `almanac` that grants the person `admin` — and an admin of the workspace, who holds no grant, is offered a button to make an almanac of their own.

## Decisions

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| A person and their own almanac | a grant: the keeper holds `admin` on a node of their own under `almanac` | co-ownership — nobody shares an almanac yet; a second parent would let someone else in before the passing-down piece decides how |
| A person and another person's almanac | no grant at all: each almanac is private to its keeper | a `read` grant — the vision says an almanac is private to one person; passing one down is a later piece and will be decided then |
| The workspace admin and every almanac | no grant, and the app shows them only their own almanac | a grant on `almanac` — an admin holds no grant and acts through their token; a grant there would also let them be listed as a member of someone's almanac |

**What the app cannot do about the workspace admin.** A person who administers the workspace holds `admin` on every node of its tree, by the platform's own rule (`client.resources.permissionAt` answers `'admin'` for them everywhere, and the host enforces it). So no node, and no grant, can make an almanac unreadable to them. What the app does instead: a page finds a person's almanac by the `admin` grant on their own node, so nobody's page ever lists or opens anyone else's almanac, and the workspace admin's tab opens on their own. Making an almanac truly unreadable to the workspace's owner would need a platform change — a scope where an admin does not see everything — which the user-developer asks Lumenize for.
