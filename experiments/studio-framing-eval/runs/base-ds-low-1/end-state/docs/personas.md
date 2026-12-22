# Personas

The cast: each kind of person who uses this app, and the steps in plain words that rebuild their grants and sample data. The `define-the-cast` skill says how to write this file and how to build from it.

## The cast

- `abby` — Abby Admin. Administers the workspace; her tab shows the app as its owner sees it, with an almanac of her own.
- `gwen` — Gwen Gardener. Keeps her own almanac — recipes, plants, adventures and memories — and sees nobody else's.

## Building the cast

Each person's almanac is one node under the app's `almanacs` node, and its id is derived from that person's own `sub` (see `almanacNodeId` in `src/almanac.ts`), so a page finds it with no lookup and every person has exactly one. The app's own `almanacs` node is made by the `onNewOntologyVersion` hook in `src/ontology/index.ts`, so no step creates it.

1. From `me`, invite `abby` into the workspace as an admin: `client.invite(client.claims.aud, [{ email: await client.personaAddress('abby'), scopeAdmin: true }])`. An admin holds `admin` at every node, so her own almanac node is made by her page on first visit, and she needs no grant.
2. From `me`, invite `gwen` into the workspace with no grant yet: `client.invite(client.claims.aud, [{ email: await client.personaAddress('gwen') }])`.
3. From `gwen`'s tab, read her `sub`: `return client.claims.sub`.
4. From `me`, create Gwen's almanac node under `almanacs` — its id derived from her `sub` exactly as `almanacNodeId` does — and grant her `admin` on it: `ensureNode(id, ALMANACS_NODE_ID, 'almanac-<first 8 of id>', "Gwen's almanac")`, then `setPermission(id, gwenSub, 'admin')`.

Nobody is granted anything on `almanacs` itself: a grant there would reach every person's almanac.

## Sample data

1. As `gwen`, write a recipe — Grandma Rosa's apple cake, kind `recipe`, stage `remembering`, autumn, written by "Grandma Rosa", came from "Her kitchen, 1962".
2. As `gwen`, write a plant — the rosemary on the windowsill, kind `plant`, stage `preparing`, spring.
3. As `gwen`, write a memory — the first frost of last winter, kind `memory`, stage `reflecting`, winter.
4. As `gwen`, add a season note to the apple cake: autumn, this year, "Made it with the last of the windfalls. Less sugar next time."
5. As `gwen`, write a plan — Thanksgiving, stage `remembering`, autumn of last year, pointing at the apple cake (`recipes: [cakeId]`), with three lists (Shopping, Invitations, Decorating), a season note and one "what to do differently" line. Then copy it for this year with "Start next year's from this one", so the pair shows how the occasion comes round — the copy at Imagining with `cameFromPlan` naming last year's, and last year's left untouched in Remembering.
6. As `abby`, write one entry of her own — the app makes her almanac node on her first visit.
