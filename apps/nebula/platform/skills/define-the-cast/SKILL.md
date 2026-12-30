---
name: define-the-cast
description: Elicit the app's personas and decide each relationship's sharing shape, write docs/personas.md and docs/permissions.md, then build the cast and its sample data from the preview's tabs with run_in_tab. Use on an app's first build, when a request names more than one kind of user, when people share, invite or hold read-only or write access to each other's data, when who may see or change something is unclear, when the cast or its data needs building again, or when asked to wipe, reset or clear the test data, which ends with the cast built again.
---

# Define the cast, decide how they share, and build them

An app with more than one kind of user has a permission model, and Nebula's org tree can express the same intent two ways: a grant on a node (limited sharing) or a second parent (co-ownership). Which is right turns on whether either party may leave. This skill elicits the cast, decides each relationship once, records both, and then makes the cast real: each persona becomes a test member of the workspace, with a tab of their own in the preview.

## Before you start

Read `.platform/docs/access-control.md` — *Worked example: sharing in a todo-list app* and its *When to use which* — for the two shapes and the test that separates them. Read `docs/personas.md` and `docs/permissions.md` with `read_file`; both are seeded with headings and a template, and you write into them rather than replacing them.

## Procedure

1. **Name the personas.** From the request and `docs/vision.md`, list each kind of person who uses the app — the organizer, a participant, an admin. Give each an **alliterative name whose first name starts with the same letter as their role**: Manny Manager, Devon Developer, Ollie Organizer, Pat Participant. The name says what they do, so a strip of eight tabs reads at a glance and nobody has to hold a mapping. Add one line on what each one does, and ask the user-developer to confirm or correct the list.
   - **The cast always has one persona who administers the whole workspace**, such as `abby`, Abby Admin. They stand for the app's owner, who holds no grant and may do everything, and their tab is where you see the app as its owner does. An app with one kind of user has a cast of that one persona: build it without asking.
   - **The slug is the first name alone, lowercase, three characters or more** — `manny`, `devon`, `ollie`, `pat`. It is the tab's label and part of the persona's web address, so keep it short. A two-letter slug is refused: pick `eddie` rather than `ed`. The full name is a display attribute you may edit freely afterwards.
2. **Find the relationships.** For every pair of personas that touch the same data, name the data: the organizer and a participant's wishlist; two co-organizers and the event.
3. **Ask, per relationship: co-owner or limited share?** Put the question in their terms: "Can the organizer edit a participant's wishes, or only see them?" A limited share is a grant — one party owns the node, the other holds `read` or `write` on it. Co-ownership is a second parent — the resource sits under both, and either may act on it. One question per relationship, in order.
   - **What everyone in the app shares is a node too,** such as `household` for a family's one list, and each persona who uses it is granted that node.
   - **When a thing is to be private, say who can still read it, before you build.** A person who administers the workspace reads and changes everything in it, and no node or grant takes that away. So never write that nobody else can see a thing. Write who can: "Each volunteer sees only their own notes. You run the workspace, so you can read them too, and so can anyone you make an admin." It is their choice whether that is private enough.
4. **Record each decision.** In `docs/permissions.md`, one row per relationship in the Decisions table: the relationship, the shape chosen, the alternative rejected and why. For example: *the organizer and a participant's wishlist — a grant, participant `write` on their own list and organizer `read`; co-ownership rejected, because the organizer must never edit a wish.* Add the prose that explains the model above the table.
5. **Write the cast and its steps.** In `docs/personas.md`, with `edit_file`. A data wipe keeps the cast's memberships and drops their grants and data, and these steps are what give both back:
   - Under *The cast*, one list line for each persona, opening with its slug in backticks: `` - `ollie` — Ollie Organizer. Runs the exchange and sees every list. `` Studio shows a tab for each such line.
   - Under *Building the cast*, numbered steps in plain words: the nodes to create for one person or one record, each under a node the app's code names by its constant in `src/ontology/index.ts`, and which persona is invited onto which node with which permission. The app's own nodes are not steps: the `onNewOntologyVersion` hook makes them (`define-ontology`).
   - A limited share is a grant on a node, so each thing shared on its own needs its own node: one per list, not one per person holding every list. Say so in the steps, as "create a node for the list under `user-sally`".
   - Under *Sample data*, numbered steps in plain words, each naming the persona whose tab makes the record.
   - Leave a photo out of the sample data, so the page shows what it shows for a record with no photo. A grey block or a plain colored square put in its place looks like a broken picture. Add one only where you draw a real picture of the thing.
6. **Build the cast and its data,** as the next section says, following the steps you wrote.
7. **When a later request changes the cast or its steps, apply the change in the same turn.** Invite the new persona, add the grant or make the record from the tabs as you edit the file. Do not leave it for a wipe.

## Build the cast and its data from the tabs

The preview has a tab for the person you are working for, `me`, and a tab for each persona *The cast* names. `run_in_tab` runs code in one of them, with the app's own `client` and `store` in scope, as that tab's member. `me` is where you build the cast, wipe and look at the tree. A persona's tab is where you check the app. The tabs are pages of the built app. An app that has been built and previewed before is ready; one that never has needs that first.

1. **From `me`, create each person's node under the app's nodes, and invite each persona.** The app's nodes and each person's are made differently:
   - **A node the app's code names**, such as `lists`, is the hook's: its id is a constant in `src/ontology/index.ts`, `export const LISTS_NODE_ID = '…'`, and the `onNewOntologyVersion` hook creates it when the `.dev` Star moves onto the build's version. A run never creates one. A run cannot import the app's source, so copy the id into the run from that file.
   - **A node made for one person** is their data: give it a fresh id, under an app node, and find it later as the node under that app node where `client.resources.permissionAt` answers `'admin'` for them. A fresh id is always a new node, so the run needs no check first.

   One run can make every person's node and invite the cast:

   ```js
   // run_in_tab tab: "me"
   const LISTS = '3f6b2c1e-8a4d-4c7f-9e2a-5b1d0c8e7a64'; // LISTS_NODE_ID, copied from src/ontology/index.ts
   const pats = crypto.randomUUID(); // Pat's own lists, found later by what Pat may do there
   await client.orgTree.ensureNode(pats, LISTS, 'pat', "Pat's lists");
   // One invite, each persona naming only the node that is theirs.
   const invited = await client.resources.invite([
     { email: await client.personaAddress('ollie'), grants: [{ nodeId: LISTS, permission: 'admin' }] },
     { email: await client.personaAddress('pat'), grants: [{ nodeId: pats, permission: 'admin' }] },
   ]);
   return { pats, invited };
   ```

   A create under an app node rejects with `NodeNotFoundError` while that node is not there yet. Right after a wipe that is expected: the `.dev` Star runs the hook again when the first page loads, and the tabs reload after a wipe. Run again once they have.

   A grant reaches everything beneath its node. So a persona invited onto a node that holds other people's nodes can do the same to all of theirs: where each person has a space of their own, invite each onto their own node, never onto the parent they share. An invite makes the persona a member of the workspace and gives each grant it names. Inviting a persona who is already a member onto another node adds that grant.
   - **A persona who administers the whole workspace**, as the app's owner does, is invited into the workspace itself with the admin bit: `await client.invite(client.claims.aud, [{ email: await client.personaAddress('manny'), scopeAdmin: true }])`.
2. **From each persona's own tab, set their name.** `await client.patchMyProfile({ name: 'Ollie Organizer' }); return client.claims.sub;`, run with tab `ollie`. The patch changes only the field it names, so the nickname the invite gave them, their slug, stays. If the run says the persona is not a member yet, run it again.
3. **Make each record from the tab of the persona who would have made it.** The record then names that persona, so what the others see of it is what the app's real users would see. A record names its node by id: an app node's constant, copied from `src/ontology/index.ts`, or a person's own node, the one under that app node where `permissionAt` answers `'admin'` for them. A persona who administers the workspace gets `'admin'` at every node, so make theirs in the same run and use its id. Return the id it made: a transaction resolves only once the record has landed, and rejects otherwise, which the run returns as its error:

   ```js
   // run_in_tab tab: "pat"
   const WISHES = '9c2e7f4a-1b3d-4e6f-8a5c-0d7b2e9f1a63'; // WISHES_NODE_ID, copied from src/ontology/index.ts
   // Pat's own node: the one under `wishes` where Pat may do everything
   const node = Object.entries(store.resources._OrgNode).find(([id, n]) =>
     n?.value?.parents.includes(WISHES) && client.resources.permissionAt(id) === 'admin')?.[0];
   if (!node) return 'Pat administers no node under wishes yet';
   const id = crypto.randomUUID();
   await client.resources.transaction({
     [id]: { op: 'create', typeName: 'Wish', nodeId: node, value: { text: 'A kettle' } },
   });
   return id; // resolved, so the Wish is there
   ```

   - **Keep each run small, and return what it made.** A run is not one transaction: when its fifth line fails, the first four have already happened. So make the nodes in one run, the records in the next and the shares in a third, and return the ids each made so the next run names them.
   - **Never retype an id from a result.** A UUID copied by hand from an earlier result goes wrong by one character. Find a person's node or a record again in the run that needs it, by `permissionAt` or by a field's value, as the example above does. An app node's id is copied from `src/ontology/index.ts`, never from a result.
   - **Several runs go in one step.** Setting each persona's name is one `run_in_tab` call per tab, and they can all be asked for together.
   - **After a run fails, look before running it again.** Return what the tab holds, `Object.keys(store.resources.Wish ?? {})` and the tree's slugs, and make only what is missing. A stray record is removed with `{ op: 'delete', typeName }` at its id. Wipe only when asked to: a wipe drops every grant too, and the whole cast has to be built again.

4. **Look through another persona's tab.** Read what `ollie` sees, with one query at the node `docs/permissions.md` gives `ollie`, and compare it with the decisions there. A persona who sees what they should not, or cannot see what they should, is a grant to fix. A query answers only under the node it names, and rejects with `PermissionDeniedError` for a persona who cannot read that node, so it never rebuilds what a persona sees by querying node after node:

   ```js
   // run_in_tab tab: "ollie"
   const WISHES = '9c2e7f4a-1b3d-4e6f-8a5c-0d7b2e9f1a63'; // the node docs/permissions.md gives Ollie
   const { snapshots } = await client.resources.queryCurrent({ typeName: 'Wish', nodeId: WISHES, allowScan: true });
   return snapshots.map((s) => s.value.text);
   ```

   A persona who administers the whole workspace holds no grant and reads everything, so query at the root for them, `'00000000-0000-4000-8000-000000000000'`.

   Then read what the root itself grants:

   ```js
   // run_in_tab tab: "me"
   return (await client.resources.read('_OrgNode', '00000000-0000-4000-8000-000000000000')).value.grants;
   ```

   It answers `{}` when nobody holds a grant there. A grant at the root lets that person into everything in the app, the others' chats included. Unless `docs/permissions.md` says why they hold it, revoke it, and grant the node it was meant for.

5. **Read what each persona's tab shows.** The checks above say the grants are right. Only the page's own text says the app offers a persona what their grant allows. The run's code is in the tab's page, so it can read `document`:

   ```js
   // run_in_tab tab: "abby"
   return document.body.innerText.slice(0, 1500);
   ```

   Do it once for each persona after the data is built, the admin persona included. A page that tells a persona they have no access, shows an id where a name belongs, or leaves out a control they may use is a page to fix, then build and read again. The page renders after its data arrives, so when the text is empty or still loading, run it again. To read another view, click what the person would click in one run, `document.querySelector('a')?.click()`, and read the text in the next.

   A tab keeps the page it loaded, so after a build it still shows the build before. Reload every tab you will read, `location.reload(); return 'reloading';`, with all the reloads asked for together in one step. Then ask for every tab's text together in the next step. One call a step spends the turn's steps on waiting.

The tool's own description says what a run returns and how to read it. `.platform/docs/api-reference.md` has every call the code may make.

## Wipe the test data, then build the cast again

Studio has no wipe button: a person who wants the workspace's test data gone asks you. **A wipe is not finished until the cast is built again.** It leaves every persona a member who holds nothing, so each persona's tab opens on an app that refuses them. A request to wipe, reset or clear the test data is therefore a request for both steps below, in one turn, even when it names only the wipe.

1. **Wipe from `me`.** Run `await client.resources.resetDevData(); return 'wiped';` with tab `me`. It erases every record, node and grant in the workspace, and keeps the cast's memberships. The app's owner and every collaborator administer the workspace and may wipe it. If the run is refused, say why and stop.
2. **Build the cast and its data again, before you answer,** by the steps in `docs/personas.md`, as the section above says: each person's nodes and the invites from `me`, then each persona's name and sample data from that persona's tab. Skip this only when the person said to leave the workspace empty, or the file names no cast.
3. **Say what you did:** that the test data was wiped, and what you built again.

## What not to do

- Do not choose a shape by default. A grant where an edge was decided, or the reverse, is the mistake the Decisions table exists to stop; if a later request would re-propose one, read the row first.
- Do not invent a persona the app does not need. Two is a cast.
- Do not write an email address, here or in code. `client.personaAddress('pat')` spells it from the page's own address, and one you compose is a different person: one address is one profile across the whole platform.
- Do not write a `sub` or a person's node id into `docs/personas.md`. A wipe drops every node: the hook makes the app's nodes again under their constants in `src/ontology/index.ts`, and the steps make each person's under a fresh id their grant finds.
- Do not create a node the app's code names from a tab. The hook makes it, and a page queries at its constant.
- Do not find a node by its slug. A slug can be renamed. An app node's id is its constant, and a person's node is found by what they may do at it.
- Do not make a persona's data from `me`. The record would name the person you are working for.
- Do not check the app from `me`. It is the page of whoever you are working for, and the app's users are the cast.
- Do not decide in a page what a person may do from a node's `grants`. Ask `client.resources.permissionAt`, which counts the admin who holds none.
