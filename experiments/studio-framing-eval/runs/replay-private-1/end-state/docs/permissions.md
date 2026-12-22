# Permissions

Which sharing shape each relationship in this app got, and why. Nebula's org tree can express the same intent two ways — a **grant** on a node (limited sharing: one party owns the node, the other holds `read` or `write` on it) or a **second parent** (co-ownership: the resource sits under both, and either may act on it) — and which is right turns on whether either party may leave. A decision here is what stops the same relationship being re-proposed the other way.

## The model

Every person's almanac is a node of its own beneath the app's node `almanacs`, and that person holds `admin` on it. Everything in their almanac — every entry, every plan, every photo — attaches under that node, so one grant covers all of it. Nobody else holds a grant there: another person cannot read or change it. The person who runs the workspace is an admin of the whole workspace and so reads every almanac without holding a grant; that is the one exception, and it is theirs to know.

Passing an almanac down to someone else is not built yet. When it is, it will be a grant on the almanac's node — a `read` grant so a grandchild can read Grandma's recipes without changing them — and this file will record it.

## Decisions

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| a person and their own almanac | a grant: the person holds `admin` on a node of their own beneath `almanacs` | co-ownership — there is no second party to co-own it with |
| the workspace admin and every almanac | no node and no grant: the admin bit on the workspace reaches everything | a grant per almanac — an admin holds no grant and may do everything already, so a grant would be a second record of the same thing |
