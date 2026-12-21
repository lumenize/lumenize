# Personas

The cast: each kind of person who uses this app, and the steps in plain words that rebuild their grants and sample data. The `define-the-cast` skill says how to write this file and how to build from it.

## The cast

- `abby` — Abby Admin. Administers the workspace: reaches every almanac, and keeps one of her own.
- `kira` — Kira Keeper. Keeps her own almanac of recipes; sees nobody else's.

## Building the cast

1. Create the node `almanac-kira` under the app's node `almanacs`, labeled "Kira's almanac".
2. Create the node `almanac-abby` under the app's node `almanacs`, labeled "Abby's almanac".
3. Invite `kira` onto `almanac-kira` with `admin`.
4. Invite `abby` into the workspace with the admin bit (`scopeAdmin: true`), which reaches every almanac without a grant.

## Sample data

1. As `kira`, write four recipes into her almanac, resting in different stages: one imagining, one learning, one preparing, one remembering.
2. As `abby`, write one recipe into her own almanac.
