# Permissions

Which sharing shape each relationship in this app got, and why. Nebula's org tree can express the same intent two ways — a **grant** on a node (limited sharing: one party owns the node, the other holds `read` or `write` on it) or a **second parent** (co-ownership: the resource sits under both, and either may act on it) — and which is right turns on whether either party may leave. A decision here is what stops the same relationship being re-proposed the other way.

## The model

An almanac is one person's private notebook. The app's node `almanac` (`ALMANAC_NODE_ID`) holds one node per keeper, and each keeper holds `admin` on their own. Their recipes, rounds and hemisphere setting all live under it, and every page reads at that node, so whoever opens the app sees their own almanac and nobody else's. A keeper's node is found by the grant they hold on it, never by its slug.

The app makes a keeper's node the first time they add a recipe or choose a hemisphere. Making a node under `almanac` takes `write` there, which a workspace admin has. Anyone else is told to ask the person who looks after the workspace.

A workspace admin can still read every almanac through their token, but the pages only ever show their own. When passing an almanac down arrives (piece 7), it will be a copy into the grandchild's own almanac node, and each entry already remembers who wrote it, where it came from, and who kept it.

## Decisions

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| A keeper and their almanac | A node of their own under `almanac`, with `admin` granted to them; everything they keep sits under it | One shared `almanac` node for everyone: every workspace member would open the same almanac (the "Me tab shows Kara's recipes" mix-up) |
| Keeper and keeper | No sharing; each almanac is private | Grants or second parents: nobody shares in this version. Passing down will be a copy, not a share |
