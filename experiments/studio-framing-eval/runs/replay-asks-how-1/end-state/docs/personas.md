# Personas

The cast: each kind of person who uses this app, and the steps in plain words that rebuild their grants and sample data.

## The cast

- `kiera` — Kiera Keeper. Keeps her own almanac of recipes, and nobody else's.
- `abby` — Abby Admin. Runs the workspace; can read every almanac, and keeps one of her own.

## Building the cast

1. Invite `kiera` onto the app's node `almanacs` with `write`, so she can make a node of her own beneath it.
2. Invite `abby` into the workspace as an admin (`client.invite(client.claims.aud, [{ email, scopeAdmin: true }])`). She holds no grant and can act anywhere.

Each person's own almanac node is made by the app itself on their first visit: a node under `almanacs` where they hold `admin`, holding one `Almanac` resource keyed by their own id.

## Sample data

1. As `kiera`, open the almanac (which makes her node and her almanac) and add three recipes: an autumn apple tart (imagining), a summer tomato soup (learning), and a winter bread (preparing).
2. As `kiera`, move the tomato soup on to preparing, so its journey has more than one step.
3. As `abby`, add one recipe of her own, so her almanac is not empty.
