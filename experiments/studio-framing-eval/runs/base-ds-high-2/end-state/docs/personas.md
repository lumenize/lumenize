# Personas

The cast: each kind of person who uses this app, and the steps in plain words that rebuild their grants and sample data. The `define-the-cast` skill says how to write this file and how to build from it.

## The cast

- `abby` — Abby Admin. The app's owner. Keeps her own almanac, and administers the workspace.

One person keeps one almanac, and nobody shares in this first round, so the cast is one persona: the app's owner, who holds no grant and may do everything.

## Building the cast

1. Invite `abby` into the workspace itself with the admin bit (`scopeAdmin`), since she administers the whole workspace and holds no grant of her own.
2. As `abby`, make her own almanac: a node under the app's node `almanacs` (`ALMANACS_NODE_ID`), granted `admin` to her. On the page this is the **Make my almanac** button.
3. As `abby`, say which half of the world she lives in: one `Almanac` record under her own almanac's node, at an id of its own (never the node's own id), holding `{ hemisphere: 'north' }`. On the page this is the **Change** button beside "The seasons follow where you live". She is north of the equator, so her almanac opens on winter in December.

## Sample data

As `abby`, add three **recipes** to her almanac — recipes only, since recipes are the one kind the almanac holds for now — each in a different stage and season, so the cycle and the seasons both show. Each also gets one `StageMove` record per stage it has rested in, under the same node, with `entry` naming the recipe, `stage`, and `at` as an ISO timestamp, so the history shows:

1. *Grandmother's tomato sauce* — autumn, preparing, written by Abby, came from "Grandma Rosa's kitchen, the blue notebook". Moves: learning (April of this year), then preparing (October of this year).
2. *The fig leaf cordial* — spring, learning, written by Abby, came from "the bottle Mum brought back from the coast". Moves: imagining (last December), then learning (this April).
3. *Winter minestrone* — winter, remembering, written by Abby, came from "the year we ate it every Sunday". Moves: imagining (last September), preparing (last October), then remembering (this April).

Each recipe's last move is the stage it rests in now, so the page's history ends with "resting here now".
