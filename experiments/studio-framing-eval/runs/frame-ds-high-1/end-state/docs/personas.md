# Personas

The cast: each kind of person who uses this app, and the steps in plain words that rebuild their grants and sample data. The `define-the-cast` skill says how to write this file and how to build from it.

## The cast

- `gigi` — Gigi Gardener. Keeps her own almanac: her recipes, through the seasons. She is the app's owner and administers the workspace.

An almanac is one person's own, private to them, so there is one kind of user and one persona. When a second person joins — the grandchild who receives Grandma's recipes — that is the piece *Handing an almanac down*, and it adds a persona and a node per person then.

## Building the cast

1. Invite `gigi` into the workspace as an admin: `client.invite(client.claims.aud, [{ email: await client.personaAddress('gigi'), scopeAdmin: true }])`.
2. As `gigi`, set her name: `client.patchMyProfile({ name: 'Gigi Gardener' })`.

The app's own node `almanac` is made by the `onNewOntologyVersion` hook in `src/ontology/index.ts`, so no step creates it, and `gigi` administers the workspace, so she needs no grant of her own to keep recipes there.

## Sample data

All made as `gigi`, from her tab. Each recipe's `writtenBy` holds Gigi's **profile id** (`client.claims.profileId`), which is what the notebook shows as "Kept by Gigi Gardener".

1. Keep **Plum cake** — summer, now in *preparing*. Its history: imagined in winter, learned in spring, preparing since. Learning notes say it came from Grandma's notebook. The recipe itself is filled in, and preparing has its three little lists: shopping, who to invite, the table.
2. Keep **Tomato tart** — summer, still in *imagining*, with a few words and nothing else.
3. Keep **Mulled cider** — autumn, in *remembering*, with notes on what to do differently.
4. Keep **Nettle soup** — spring, in *reflecting*, with a line on what it meant.
5. Keep **Tomato 'Gardener's Delight'** (a *plant*) — spring, in *preparing*. Imagined last August, learned in February, preparing since March. How to grow it is filled in, and preparing has two lists: seeds to find, jobs in the garden.
6. Keep **Rhubarb** (a *plant*) — spring, still in *imagining*, with a few words and nothing else.
7. Keep **The coast path in one long day** (an *adventure*) — summer, in *learning*, with notes on the bus times.
8. Keep **Apple picking at the orchard** (an *adventure*) — autumn, in *reflecting*, with remembering and reflecting filled in.
9. Keep **The first frost** (a *memory*) — winter, in *remembering*, with what happened written down.

Each entry also carries a feeling, so wandering by feeling on Inspiration finds something:

| Entry | Feeling | Also |
| --- | --- | --- |
| Plum cake | Celebrate | Gather |
| Tomato tart | Gather | Dream |
| Mulled cider | Gather | Celebrate |
| Nettle soup | Grow | Rest |
| Tomato 'Gardener's Delight' | Grow | Dream |
| Rhubarb | Grow | Rest |
| The coast path in one long day | Roam | Explore |
| Apple picking at the orchard | Gather | Celebrate |
| The first frost | Rest | Drift |
