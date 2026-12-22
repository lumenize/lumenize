# Permissions

Which sharing shape each relationship in this app got, and why.

## The model

Every person keeps their own almanac. The app's own node is `almanacs` (created by the `onNewOntologyVersion` hook in `src/ontology/index.ts`). Under it, each person gets a node of their own, which holds their one `Almanac` resource and every `Recipe` they save. The app makes that node on a person's first visit and gives them `admin` on it, so they alone can read and change what is in it.

Nobody shares an almanac with anybody else yet — that is a later piece of the plan ("passing it down"). The person who runs the workspace reads and changes everything in it, as an admin always does, and no node or grant takes that away.

## Decisions

| Relationship | Shape decided | Rejected alternative — why |
|---|---|---|
| a person and their own almanac | a node of their own under `almanacs`, with `admin` for them alone | a single shared node for everyone — each person's recipes would be readable and editable by every other person, which is not what the almanac is |
| the workspace's admin and every almanac | nothing in the tree: an admin holds no grant and reads everything | a grant on `almanacs` — it would be a second record of something the platform already enforces |
