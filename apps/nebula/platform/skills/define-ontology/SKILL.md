---
name: define-ontology
description: The app's data model, when a request names data the ontology does not yet hold or a change needs a field or type it lacks. Read this BEFORE any view skill — it decides, from the prompt, whether to propose a shape and build or to ask first.
---

# Define the ontology

The ontology is the folder `src/ontology/`. Its `types.d.ts` is the app's data model, as TypeScript interfaces: every resource a component reads or writes has a type there first. Its `index.ts` exports the ids of the nodes the app's pages query at, and the `onNewOntologyVersion` hook, which creates those nodes. This skill is a judgment about how much to ask, then a write of those files.

## Ask, or propose and invite correction

Whether to ask before writing the shape is your call, made from what you know. Four things tell you, in the order they exist:

- **Whether the piece is agreed.** On a new app, or a request more than one turn can build well, `.platform/skills/frame-the-app/SKILL.md` comes first, and this skill models the piece `docs/plan.md` names as being built now. What follows is for a request small enough to build in one turn.
- **How much shape the prompt already carries.** "Add a wishlist to the app" carries none: propose a reasonable shape, build it, and say in your reply what each thing holds, so a correction is one sentence away. A prompt that names fields, relationships or rules carries hints: ask the one or two questions those hints leave open, then propose. The number of questions scales with the hints — never a questionnaire.
- **The user-developer's stated preference** for being asked or being shown, once their profile carries it. Today it does not; do not invent one — the prompt is the signal.
- **The conversation so far.** A correction to a shape you proposed is a signal to ask more the next time; a "just build it" is a signal to ask less.

## Before you start

Read `.platform/docs/ontology.md` — in particular *References between types*: a field typed as another resource type is a reference held by id, never an embedded object, and related resources are created as separate ops in one transaction. Read its *The app's nodes* too before you write `index.ts`. Read the current `src/ontology/types.d.ts` and `src/ontology/index.ts` with `read_file` so you extend what exists rather than replace it.

## Procedure

1. **Name the things.** From the request, list the kinds of thing the app stores — a `Wishlist`, a `WishlistItem`, a `Group`. One interface per kind. Prefer the user-developer's own words for the names.
   - **Who may see or change a thing is not one of the things.** A request that says share, invite, read-only, owner, member, role or permission is describing access, and access lives in the workspace's org tree, which the platform enforces. A `Share` type, or an `owner` or `members` field, enforces nothing: a person holding the link still reads what the record says they may not. Model only what is shared, a `ShoppingList` and its items, and read `.platform/skills/define-the-cast/SKILL.md` before any view: it decides the nodes and the grants.
2. **Decide what each one holds.** For each kind, what does a `WishlistItem` need — a name, a link, a price, who claimed it? Take what the request answered; where the prompt's hints leave a real choice open, ask, one question at a time. Stop when the shape is enough for the request at hand; the ontology grows later.
3. **Decide each relationship.** For every field that points at another kind, state it as a reference (`list: Wishlist` — an id on the wire) and say which side owns the list of ids (a container holding `items: string[]` is how a list renders). Ask only when two shapes are both plausible.
4. **Propose the shape.** With `@title` on each interface and `?` on every field that may be absent. When the prompt carried no hints, write it and say in your reply what each thing holds, so a correction is one sentence away. When it carried hints, or the user-developer prefers to be asked, describe the shape in their words and wait — their yes is the write's trigger.
5. **Write the types.** `write_file` the complete `src/ontology/types.d.ts` (it is a deliberate rewrite of one file, so `write_file`, not `edit_file`).
6. **Name the app's nodes in `index.ts`.** A node the pages query at, such as `deals`, gets its id as an exported constant, `export const DEALS_NODE_ID = '…'`, a v4 UUID you mint once and never change. The hook creates each one with `orgTree.ensureNode`, every call sent together in one `Promise.allSettled`, as `.platform/docs/ontology.md` shows. A page imports the ids from `./ontology`. A node made for one person or one record is not named here: a page or a cast run makes it under a fresh id. Two slugs are taken beneath the root, `about` and `chats`: every Star already has a node of each. `about` holds its name, which anyone can read, and `chats` holds the app's chats. So give the app's nodes other slugs, such as `team-chats`.
7. **Build.** `build`: the ontology step of the report compiles the types and reports errors by line, and the type check reads `index.ts`. Fix and build again until both are clean. When the build lands on `.dev`, the `.dev` Star runs the hook before anything at the new version, and the report's `install` says what it did: a node it could not create is under `refused`, and a hook that threw is an error naming the version. Either is yours to fix in the same turn.
8. **Say what changed and what comes next.** One sentence on what the app now keeps, in the person's words. Once a build you preview lands, the preview runs the new types for everyone with the app open, with no further step; a build you hold back is served nowhere. If the change removes or retypes a field that existing data uses, say so plainly: the existing test data will need a reset, and ask the user-developer for one.

## What not to do

- Do not invent fields the request did not ask for "in case". A missing field is one more turn; a wrong one is data to migrate.
- Do not use `T | null` where `field?: T` says the same thing.
- Do not embed one resource's value inside another. If you want to, it is a reference.
- Do not put access in the ontology: no `Share`, `Membership` or `Permission` type, and no `owner`, `members` or `sharedWith` field. The org tree holds who may do what.
- Do not import anything into `src/ontology/` from outside it, a package included, except a type with `import type`. The hook runs on the Star with no network, and the build refuses the import.
