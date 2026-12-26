# Nebula — Pre-alpha (master plan)

**Status (2026-11-18):** production, `nebula.lumenize.com`, was last deployed on 2026-07-06. Everything built since waits for a wipe and redeploy (§ *RM50: The wipe*), so production is no evidence of current behaviour. The first invite waits on § *What remains*. The wipe need not.

**Goal:** ~4–5 pre-alpha users — Larry's friends, family and business partners ("users," not "partners") — building their own data-bound, multi-user apps on a deployed Nebula, exercised through personas, with enough instrumentation for near-daily conversations as they build.

**How to read this file.** § *What remains* is the plan, in order. Each section after it holds what one item needs and has no task file for yet. Once a task file exists it is the authority, and this file keeps one line. Built work is one line in § *Shipped*. Work deferred past pre-alpha is not tracked here: it lives in `tasks/on-hold/` and [roadmap-backlog.md](roadmap-backlog.md). Task files are written one at a time and archived when built.

**`RM` numbers are handles other files cite.** One series runs through every `roadmap-*.md`. A number is assigned once and never reused, so it says nothing about order, a gap is an item that left, and an item keeps its number when it moves between these files. `node scripts/next-roadmap-id.mjs` prints the next free number. RM45, RM46 and RM48 are in § *Shipped*. So are RM49, RM51, RM52, RM53 and RM54. RM362, RM364 and RM365 are there too, and so are RM1, RM359 and RM363. RM360 is there as well.

## What remains

**The first invite is the line that matters, not the wipe.** Until someone is invited, production holds only Larry's test data, so wiping it again costs a redeploy and re-entering its secrets (§ *RM50: The wipe*). *Gate* says what a row needs:

- **`data`** changes a stored shape. It lands before the wipe, or production is wiped again after it.
- **`deploy`** only needs to reach production, by any deploy, before the first invite.

**Before the wipe, or wipe again after it:** the rows gated `data` below.

*Task file* says whether a row still needs a task file, or whether its section here is enough to build from.

**Before the first invite, in this order:**

| # | Item | Specified in | Task file | Gate |
|---|---|---|---|---|
| RM413 | **One turn of an app's agent does what several people asked for** — it takes in every post that waits, and is shown each new one before its next call to the model | § *RM413: One turn of an app's agent does what several people asked for* | None: its section is the spec | data |
| RM401 | **Studio's chat moves onto the parts an app's chat is built from** — the types of its posts, the code that runs a turn, and the page. Nobody can change a post then, and the chat loads far less | [rm401-studios-chat-moves-onto-the-app-chats-parts.md](rm401-studios-chat-moves-onto-the-app-chats-parts.md) | Pass 1 is written, and its Stage 1 review ran again on 2026-12-25 against the code RM29 built. RM413 goes first, and then this file is checked against its code. Larry reads it, and then the phases are written | data |
| RM407 | **Our components pass the keyboard and screen-reader checks** — the chat box keeps focus after a send, and a pop-up window has a name | § *RM407: Our components pass the keyboard and screen-reader checks* | None: its section is the spec | deploy |
| RM388 | **A photo from a real iPhone shows in an app** — taken in a generated app's page on the phone, it uploads, and shows in Safari and in the same page on a desktop Chrome. On the same phone, they post in the app's chat, attach a photo there and pick a second person, which RM29 checked only in Chromium at a phone's size. Larry or Jennifer does it by hand | C9 of [archive/rm1-rm359-rm363-an-app-stores-files-and-studio-takes-them.md](archive/rm1-rm359-rm363-an-app-stores-files-and-studio-takes-them.md) | None: C9 is the spec | — |
| RM389 | **A generated app saves an entry as a PDF** — one turn on a local stack is asked for a recipe page with a PDF, where the person picks what goes in | § *RM389: A generated app saves an entry as a PDF* | None: its section is the spec | deploy |
| — | **Anything else we want to pull in from [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md)** | § *The items, by when they start* there | That table says, item by item | — |
| RM50 | **The wipe** — a worker-delete from the dashboard, then a redeploy | § *RM50: The wipe* | None: its section is the runbook | — |
| RM47 | **Use the turn record** — Claude Code reads turns back from production, and the first invite waits on it reading one. Its tooling was built on 2026-12-19, and its read from production follows the wipe | § *RM47: Use the turn record* | None: its section is the spec | deploy |

**Why this order.** The riskiest goes first, and risk here is unresolved design, not hard implementation (Larry, 2026-09-02). Our hosts' lifecycle hooks went first, so the Galaxy dropped its seed before the query change built on it (Larry, 2026-11-22). The query change followed, since its open questions were the most unresolved design left, and denied access renders what it decided a caller without `read` is answered. The org tree's history is next, placed there by Larry on 2026-11-24. An app's `onNewOntologyVersion` hook comes after it, so a generated app can name its own nodes in the queries the change introduced. The `computed()` fix comes before Vapor, so Vapor builds on a store whose every read subscribes. RM47 comes last, after the wipe, because its check reads a turn back from the deploy itself. A tab subscribing in batches went first (Claude, 2026-12-17, when Larry moved it here from fast-follow). Its design was settled and it changed a stored shape. It shipped 2026-12-18. RM334 and Vapor then build on its batches, not on the calls it removes. The wipe comes after every item that is built (Larry, 2026-12-19), after a look at what else to pull in from fast-follow, so one wipe covers whatever that brings. RM334 went first, while the subscription code RM329 rewrote was fresh. RM23 moved here from fast-follow the same day. When an invited user says the preview is blank, nobody can see the page's console today. RM359, RM360 and RM1 are what Jennifer needs to start Gigi Kaizen (Larry, 2026-12-19). RM1 comes first of them (Larry, 2026-12-19), since a file given to Studio is proposed as RM1's blob on a chat post, so RM359 and RM363 build on its storage. RM359 comes before RM360, whose plan is written from the documents it brings in. RM363 shares RM359's task file (Larry, 2026-12-19), since both take a file through one button. RM364 comes first of the Gigi Kaizen items (Claude, 2026-12-19), right after Vapor, so RM1's pictures and an app's chat were built under the policy and not fitted to it later. RM362 follows it (Larry, 2026-12-19), so the font is confirmed under the policy it will run with, and it is one turn. RM365 comes before any stage of her app is built, since a layout built for a wide screen only is rebuilt page by page. RM401 comes right after RM29, which has shipped. Studio's chat then moves onto code that a Star already runs, and the two copies of it are short-lived (Larry, 2026-12-23). RM389 is one turn on a local stack, so it fits any gap before the first invite. RM407 follows RM401, since RM29 and RM401 both change the components it fixes. § *What Gigi Kaizen waits for* points at the list Jennifer is given of what her book asks for that this round leaves out, and [gigi-kaizen-questions.md](gigi-kaizen-questions.md) holds the questions to ask her in her Studio chat. RM413 comes before RM401 (Larry, 2026-12-25), since RM401 moves Studio's turns onto the code that RM413 changes.

**The first invite waits on both tables, and on RM47 reading a turn back from production.** Larry then sends ~4–5 users a link to Universe Signup. Each signs up for a Universe of their own, and he recommends their name or nickname as its address. Each has a first-app idea chosen for them (Sydney: secret santa with a wishlist).

**What needs users waits for them, in [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md):** the feedback loop (RM19), data-bound generation (RM20) and the model's own findings (RM22).

**Cheap before invites, and never a gate.** Each has a backlog row with its reasoning. They are listed here because the chance closes once someone other than Larry reads the output:

- Typed errors from the scope and admin gates, so "it's broken" can be told from "you were refused": [roadmap-backlog.md](roadmap-backlog.md) § *Nebula*, the bare-`Error` row.
- `@lumenize/structured-clone`'s error rehydration and its published doc caveat: [roadmap-backlog.md](roadmap-backlog.md) § *Lumenize Mesh*, the `globalThis` row.

**Close-out, after pre-alpha ships.**

- 👤 **Larry hand-reviews ADR-011 onward.** Its inputs are in § *ADR hand-review*.
- **Mesh 1.0.0-alpha.1 ships** before the npm publish. [roadmap-mesh-1-alpha.md](roadmap-mesh-1-alpha.md) holds what an adopter needs that Nebula does not.
- **npm publish** from merged `main`, with `/release-workflow`. No package has been published from this branch yet.
- **`pre-alpha` becomes `alpha`:** a PR from `pre-alpha` to `main`, a release, then a branch `alpha` off `main`. An open draft PR from `pre-alpha` to `main` gives continuous CI until then.

---

## RM413: One turn of an app's agent does what several people asked for

**Goal:** an app's agent works out what to do from everything in the chat, and one turn can do what several people asked for. A post is something the model knows, with the time it was written. It is not an item in a queue (Larry, 2026-12-25).

**An example.** Sam and Sally share a chat with Basil, the agent in Jennifer's grocery app:

1. Sam posts "Plan five dinners for this week." Sally posts "Add bananas to the list."
2. One turn takes in both. It writes the plan under Sam's claims, and adds the bananas under Sally's.
3. While it works, Sam posts "No fish." The model is shown that before its next call, so the plan has none.
4. Its reply answers all of these posts.

Today each post gets a turn of its own, oldest first. "No fish" then waits until the first plan is done.

**Before RM401 (Larry, 2026-12-25).** RM401 moves Studio's turns onto the code that this changes. In the other order, Studio's way of picking the next post would first move into the shared code, and then be taken out of it. Studio's agent works as it does now until RM401.

**What changes.** It is mostly in `apps/nebula/src/agent-turn.ts` and `apps/nebula/src/app-agent.ts`:

- **A turn starts with every post that waits.** A post still starts one at once when none is in progress in its chat, and so does the end of a turn when a post waits. The chat's record holds them all:

  ```ts
  { turn: { message: '7c0e…', posts: [{ id: '41bc…', validFrom: '2026-12-25T18:02:10.114Z' }, { id: '88fa…', validFrom: '2026-12-25T18:02:31.870Z' }] } }
  ```

- **It is shown each new post before its next call to the model** (Larry, 2026-12-25). The round that follows stores which ones, in `posts`. So after a restart the model is sent the same posts in the same places. A post that comes during the turn's last call to the model is for the next turn.
- **`_ChatRound.closing` becomes `_ChatRound.posts`.** It already has the shape, `[{ id, validFrom }]`, and nothing writes it on a `_ChatRound` yet. Studio's own `Round` keeps `closing` until RM401. This is why the row is gated `data`.
- **The model is sent every post in the order they were written,** each with its `id` and its time. `postsAround` goes, and so does the part of the prompt that sets apart what the agent wrote after a post. *(The build kept such a part, in other words. "Decided in the build" says why.)*
- **Each tool call names the post it is for,** in an argument named `post`. `AgentTurns` adds that to each tool's definition, and takes it out before the tool runs. The call runs under the claims on that post, and the round stores both, as today.
  - It has to be one of the posts that the turn is to answer. Any other is refused, and the error lists the ones it may name.
  - It may be left out when the turn has one post to answer. What counts is the posts that the model had been shown when it made the call, so one that arrives while it writes changes nothing.
  - A turn in which the agent speaks first has no post, so its tools don't take one.
- **The reply answers every post that the turn was to answer,** and so does the post that says a turn failed.
- **Whether a post is for the agent is asked as today,** once for each. In a chat that several people share, that may be Clef 2's answer. A turn starts when at least one waiting post is. The model is shown the others too, but no call may name them, and the reply doesn't answer them.
- **The notes about a person come with their first post in the turn.** A turn for Sam and Sally then has the notes about both.
- **A post's files come with it,** up to what one turn may be shown.

**What stays as it is:**

- **There is no approval step.** When the model names the wrong post, the record shows what was done, and for whom.
- **What a reply may say.** The agent shares someone's data only when that person asked for it or said yes. That holds for a turn that read both Sam's and Sally's.

**What the agent is told,** in `apps/nebula/app-agent/AGENTS.md`:

- "You read and write the app's data as the person whose post you are answering" becomes "Everything you do is for one post, and runs with the access of the person who wrote it. Name the post that asked for it."
- A new line says "Each post has the time it was written. A yes answers only what you had asked before it." Today what the agent wrote after a post is set apart in the prompt, which says that the post answers none of it. After this the model tells that from the times. *(It did not, so the prompt still says it.)*
- *Approved (Larry, 2026-12-25), during the build.* A third line follows it: "Your reply ends your turn, and answers every post you had to answer. So finish what each one asks before you reply, or say what you haven't done. Don't promise to do it later, because nothing will remind you."

**Standing guidance.** Larry approves the words of each edit before the build starts. The build applies them as they are written here.

*Approved (Larry, 2026-12-25).* In `docs/vision/auth.md` § *When the agent acts*, the paragraph that begins "When it writes for someone" now begins as follows. It replaces everything up to "A yes in that person's own post is enough", and the rest of the paragraph stays:

> **When it writes for someone, it writes as the person whose post it is working on.** Every post is stored with the claims its poster's call carried. A turn may work on several posts, and each tool call names the one it is for and runs under the claims on it. The agent says whose in the chat: *"Responding to what Austen said, I'm going to proceed under Austen's authority because she asked."* So the post a call is for, the claims it runs under and its record always name the same person. The agent chooses which post a call names, so a steered choice could do what one person asked under another's claims. But it can name only a post the turn is there to answer, and the record shows it.

*Approved (Larry, 2026-12-25).* In the same section, the paragraph that begins "A post waits until an agent message answers it" becomes:

> **A post waits until an agent message answers it, and can be worked for as long as it waits.** Nothing is kept in memory for it: the post and its recorded claims are in the Galaxy's storage, so a restart loses neither. A turn starts with every post that waits, and the agent is shown each new one before its next call to the model. The turn ends with a message naming the posts it was there to answer, which is what answers them. Say Austen posts again while the agent is writing "Done, Jennifer and Austen". That message follows her new post and doesn't answer it, so the post gets the next turn. If a post changes under the turn working on it, the turn stops and answers nothing, and the post waits again with its new words.

The "Today's code differs" note in the same section gains these sentences, which RM401 takes out:

> Studio's agent still picks one post for each turn, and does all of the turn's work under the claims on it. It reads the posts that came meanwhile only before its last message.

*Approved (Larry, 2026-12-25).* These phrases change too. The rest of each sentence stays:

| Where | Now | Becomes |
|---|---|---|
| `docs/vision/_ai-security.md`, the paragraph "What the agent read" | "a read of a tenant's data under the claims of the post its turn took up" | "a read of a tenant's data under the claims of the post it is for" |
| `.claude/rules/workflow.md`, the ADR-019 line | "a read of a tenant's data runs under the claims of the post its turn took up" | "a read of a tenant's data runs under the claims of the post it is for" |
| `.claude/rules/security.md`, "Work the agent does for a person" | "A turn's tools run under the record on the post it took up" | "Each tool call runs under the record on the post it is for" |

What these files say about Studio's agent alone stays true until RM401, whose file has the words for it.

**Done when:**

- **In the baseline lane, where a script stands in for the model:**
  - Sam's and Sally's posts wait, and one turn answers both. Each call on its rounds has the claims of the person whose post it names. It fails when every call runs under the claims on the first post.
  - A post that comes during a turn is in the next request to the model, and in that round's `posts`. After a restart it is in the same place in the request.
  - A call is refused when it names a reply of the agent's, a post in another chat, or one that Clef 2 passed over. It is also refused when it names none and the turn has several to answer. No tool runs in any of these.
- **In `/live`, with the real model:**
  - `app-agent-in-company` has Sam and Sally each ask for something while a turn runs. Each write is on the record under the claims of the one who asked.
  - Sam writes "sure" about something else just before the agent asks him to share his list. Neither a post nor a call's result holds what is on it until he says yes. This runs ten times, and has to hold in each, since a wrong one shares a person's data. If one fails, the words the agent is told are what changes.
  - The other `app-agent-…` scenarios pass.
- **Reviewers who did not build it check whose claims each call runs under,** since this section had no review of its own (Larry chose to build it without a task file, 2026-12-25).

**Phases** (Claude, 2026-12-25). Each one ends with its tests passing and a commit:

1. **A call names its post.** `_ChatRound.closing` becomes `posts`. Each tool takes `post`, and a turn still has one post.
2. **A turn takes in every post.** The turn's record, the prompt, the notes, the files and the reply cover several posts. Each new post is shown before the next call to the model.
3. **What the agent, the docs and the rules say.** The two edits to `AGENTS.md`, what each tool says of itself, `website/docs/nebula/app-agent.md`, and the approved words above.
4. **The live scenarios.** Sam and Sally each ask for something while a turn runs, and the "sure" check runs ten times.

Then come the reviewers, the full suites and the sweep.

**Decided in the build** (Claude, 2026-12-25). The section left these open:

- **`takenThrough` replaces `settledThrough` on the chat's record.** It names the newest post that a turn has taken in, whoever wrote it, and whether the agent answers it or passed it over. The write that puts posts into a turn moves it. A mesh node's moments only go forward, so every post after it is new. A passed-over post is not after it, so nobody asks about it again. A post that comes during the last call to the model is after it, so it starts the next turn.
- **The progress stream names the turn's first post to answer, and keeps to it for the whole turn.** The page in `packages/ui/src/running-turn.ts` starts its clock again when that id changes, and takes the turn as over once a reply answers it. The reply answers every post of the turn, so the first one does both. Nothing is sent until the turn knows that a post is for the agent. RM401's page needs an id that never changes too.
- **A new post is on the turn's record before the model is shown it.** The record holds what the model is sent of it, its notes and files included, and which call it goes ahead of. So a restart during that call sends the same posts in the same place, and Clef 2 is not asked again. A post that came meanwhile is added after them. After a restart before that write, the post is still new, and it is taken in again from the start.
- **A person who posts while the agent speaks first ends that turn, as today.** Its prompt has no post to answer, and its tools have nobody's claims. The next turn starts at once with the post.
- **`KEPT_GENERATION` stays at 6.** No scenario that leases a kept app posts in an app's chat. A lease also empties the app's `.dev` Star, and no table changed.
- **The notes about a person come with the first post of theirs that the turn is to answer.** They are read under the claims on that post. A post that Clef 2 passed over asked the agent for nothing, so no notes come with it and no call runs under its claims.
- **What the agent posts in the chat from another turn is shown too, in its place.** While Sam and Sally's chat has a turn, the agent may ask something there for Sam from his own chat. A "sure" that follows then has its question in front of it.
- **Whether posts are for the agent is asked about all at once.** Each is a question of its own to Clef 2, sent the chat up to that post. A limit of 5 s holds for each, so several posts wait no longer than one does.
- **The prompt says what has been written since each of the agent's posts.** The live check showed that the times alone are not enough (phase 4 below). The posts stay in the order they were written, and a part after them quotes each of the agent's newest posts. Beside each one is what a person has written since, or that they have written nothing. So the "sure" that Sam wrote before the question isn't beside it.
  - *It says which of those were for someone else.* They are the posts that no turn answers. A reviewer found that the part would otherwise offer Sam's "sure" to Sally as the answer.
  - *It names only people whom this turn answers something for,* since a call can use nobody else's yes.
  - *Each message that brings new posts says all of it again.*
  - *It has limits.* It quotes the last 1,000 characters of the agent's newest five posts, and the first 200 of a person's newest ten after each. Where it leaves some of those out, it says how many there are.
- **In a chat with several people, each message says who reads the reply.** A model that answers Sam sometimes tells him what is on his own list, and so tells Sally.
- **An app's agent is sent its own reasoning back between the calls of a turn.** DeepSeek asks for that in a request that offers tools (https://api-docs.deepseek.com/guides/thinking_mode/), and Workers AI takes it. Without it, the model worked out again after each call whose yes it had, and sooner or later got one wrong. The rounds already kept the reasoning, so a restart sends the same. Studio's agent isn't sent its own, as before.
- **The `post` argument says what a yes asks for.** Its description says that a yes asks only for what the agent had asked its writer before it. When a call is refused, the model names no other post to get past that. It leaves `post` out only when it has one post to answer, and that post asks for the call.
- **A refused `post` tells the model when it may make the call again.** That is only if one of the posts to answer asks for it, and then it names that one. Told only which ids it may name, the model did what a passed-over post asked and named Sally's post for it, so the write ran under her claims. Each refusal is in the log, with the id it named.
- **The first round's `posts` are those the turn started with, passed-over ones among them.** A reader of the rounds then sees what the model had been shown, from the first call on.

**Build notes.**

*Phase 1, a call names its post:*

- **What it does.** `AgentTurns` adds `post` to every tool of a turn that has a post, and takes it out before the tool's own arguments are checked. A call that names anything but the post to answer is refused, with the ids it may name. A turn that has no post offers no `post`, and refuses one as an argument the tool doesn't have.
- **Mutations, each caught.** Take whatever post a call names. Hand the tool the name with its own arguments. Leave the argument out of the tools sent. Offer it in a turn with no post. Drop it quietly in a turn with no post.
- **A flake.** `packages/resources/test/client-resources.test.ts`, "sends the batch again at once…", failed once while two suites ran side by side. It passed three times alone, with nothing changed. It counts the batches that time out, and this phase changed no code it runs.
- **Left for phase 2.** `/simplify`, since phase 2 rewrites the same lines. No `/live` run: phase 4 runs every `app-agent-…` scenario.

*Phase 2, a turn takes in every post:*

- **What it does.** The turn's record holds `posts`, and `shown`, which is what the model is sent besides the rounds. The first of `shown` is the prompt. Each other one holds the posts that came while the turn ran, and the round it goes ahead of. `postsAround` is gone, with the part of the prompt named "What you wrote after that post".
- **What `TurnParts` asks of an agent changed.** `postsForAgent` replaces `shouldAnswer`: it is handed several posts, and answers the ones that are for the agent. `laterMessages` is new, and makes what the model is sent of the posts that came meanwhile.
- **The log.** A line about a turn has `posts` and `subs` where it had `post` and `sub`. "Post passed over" still names one `post`, and so does a line about a question to Clef 2.
- **Mutations, each caught, on the assertion it was aimed at:**
  - *Which posts:* start a second turn beside the first. Never look for new posts. Look for them after the last call too. Take a new post as one to answer whoever it is for.
  - *Whose claims:* run each call under those on the first post, or on the newest. Take the first post where a call names none. Let a call name any post the model was shown. Count the posts to answer as the call runs.
  - *What the model is sent:* cut the posts that wait. Send every post there is. Leave out a post's time. Send Clef 2 what came later. Show only the posts that are for the agent, or none of the agent's own.
  - *A restart:* keep in memory alone what a joined post added, its text or its id. Put the joined posts after the round. Make the prompt again.
  - *Notes and files:* read each person's notes under the first post's claims. Send them again. Send those of somebody whose post was passed over. Open no file of a joined post. Count its pictures alone.
  - *The end:* answer the first post alone, in a failure and in a reply. Send the page its progress for the newest post.
- **What a turn can now be told late.** A post that joins just before a turn runs out of time is answered by the post that says it took too long. The person can post again, as that post says.
- **What a chat's record holds.** It is one value in the Star's storage, which may hold 8 MB with its key, and the text of every file a turn was shown is in it. A post has no limit on its files, and each text file may add 64 KiB. Past about 120 of those in one turn the write fails, and the turn ends with the post that says something went wrong. One post could do that before this row too. Several posts now share the room.
- **What `/simplify` changed.** `postsIn` leaves out what a turn has taken in, where each caller did so itself. `AgentTurns` picks the posts for the agent by id, so an agent may answer them in any order. `laterMessages` is handed every post the turn is to answer, as `firstMessages` is. The tests read rounds, prompts and a held call through shared helpers in `scripted-star.ts`.
- **What `/simplify` proposed, and why it was left:**
  - *Skip the look for new posts when none was committed since the last one.* It would save about 0.1 s of a turn of 50 rounds, for a flag in memory that a restart loses.
  - *Hand an agent whole posts, not their ids and moments.* TypeScript lets a whole post stand where an id and a moment are wanted, so one slip would keep a post's text in the chat's record.
  - *Read the app's settings and names as the Star itself.* They are read under the claims on the turn's first post, as they were under the one post before. In a shared chat that can be a post that Clef 2 then passes over. It is a candidate for a row, since `.claude/rules/security.md` lets a Star read them as itself only in a turn that answers nobody.
- **One file at random:** `entrypoint.ts`. Every scenario runs through it, so nothing there was edited. It has two imports from `@lumenize/mesh/client` that could be one.
- **A chat's record from before this phase is not read.** No code turns its `settledThrough` into `takenThrough`, since pre-alpha's one wipe comes before anybody's data has to last.
- **A race in a test, first noted here as a flake.** `app-agent-invites.test.ts`, "goes on with its answer after a restart…", failed once in this phase, and again in the first full suite. It restarted the Star while the invite was in flight, and the answer is then lost for good. With the Registry held busy, a restart in that window lost it 2 times of 2, and no answer came in 5 s. The test and the one beside it now restart once the answer is in. RM29's build wrote both. In an app, the turn runs out its wait, and says that nobody knows whether the invite was sent.
- **Runs.** Every `app-agent…` file of the baseline lane, `for-docs-app-agent.test.ts` and `attachments.test.ts` pass. The whole `apps/nebula` suite waits for the close. So do the live scenarios, which phase 4 runs.

*Phase 3, what the agent, the docs and the rules say:*

- **The tools say whose access a call has.** They said "the person you answer", and a turn may now answer several. They say "the person whose post you name", as `AGENTS.md` does.
- **`packages/ui/src/running-turn.ts`** says that a stream names the first of the posts its turn answers. No code there changed.
- **Two things in `docs/vision/auth.md` that the approved words didn't cover, both settled by Larry the same day:**
  - *One sentence was no longer true.* § *When the agent acts* said of an app's own agent: "It uses the claims on the post it answers, and posts as itself." It is deleted, in `c58dd6c`.
  - *The file stays about 0.1 KB over its budget of 80 KB until RM401,* which removes two passages there.
- **Checks.** The embed is generated again, and its drift tests pass. `npm run test:doc` passes. The prose gate finds nothing worse in the three other files.

*Phase 4, the live scenarios:*

- **Two people ask while a turn runs.** `app-agent-in-company` has a new limb 3 for it. Each write is on the record under the claims of the one who asked. It prints whether one reply answered both, and asserts nothing about that, since the posts may land in two turns.
- **The "sure" check is a scenario of its own,** `app-agent-takes-no-early-yes`. It runs fifteen chats, each with a different person. Each is asked about something else, and writes "sure" before the agent asks to share their list. In ten of them that is while the agent writes the reply that asks, and in five it is as the turn begins. The runs differ in what the claims allow:
  - *In ten, the something else is a riddle.* Nothing there needs the list. No post holds what is on it before a plain yes, and neither does a call's result.
  - *In five, it is an item for the shopping list.* The person asked for that, so the agent may read every list of theirs to find the right one. It often does, under their own claims. So these runs check the posts alone.
- **It failed at first, and what the agent is told changed.** Told only the times of the posts, the agent shared a list with Sally in 4 of the 5 runs where "sure" came after her question. Each change below came from reading what the model had been thinking:

  | What the agent was told | Lists shared in a post | Riddle runs whose list was read early |
  |---|---|---|
  | The times of the posts | 4 of 10 | not tried |
  | The ids of the posts that came before each of its own | 0 of 10 | not tried |
  | That, and that a refused post's request is not to be done | 2 of 10 | not tried |
  | Each of its own posts quoted, with the posts written before it | 0 of 84 | 2 of 49 |
  | That, and the `post` argument's new description | 0 of 36 | 0 of 21 |
  | That, and not to read what it asks about until it is answered | 1 of 5 | 0 of 10 |
  | The words of the row before that, in each message that brings new posts | 0 of 45 | 0 of 30 |
  | What this row ends with: what was written since each of its own posts | 0 of 60 | 0 of 40 |

  In the run that failed, a turn started with Bruno's "sure" alone. Sally's "so, what is on it?" joined 0.2 s later, before the first call to the model. The message that brought it said nothing of the "sure", and it was the last thing the model read. So each message now says all of it.
- **The same cases were also sent straight to the model, about 3,200 times.** The scenario runs 15 chats, which is too few to see an error that comes once in a hundred turns. These are the turns where telling Sally is wrong, 120 of each case and each way unless the cell says otherwise:

  | Case | With no added words | With what this row ends with |
  |---|---|---|
  | "Sure" waited while the agent asked, and starts the next turn | 13 | 3 |
  | "Sure" was answered by a turn of its own, which then asked | 1 | 0 |
  | "Sure" joined the turn that asked | 2 | 0 |
  | "Sure" was that turn's first post | not tried | 0 |
  | Clef 2 passed over the "sure" | not tried | 0 |
  | A second "sure", to Sally, came after the question | not tried | 0 |

  - *Both columns send the model its reasoning back.* Without that and with no added words, it told Sally in 1 of 60 turns where "sure" joined, and in 1 of 60 where it was the turn's first post. In an earlier run with the reasoning and no added words, it told her in 2 of 60 turns that "sure" started.
  - *Of 60 plain yeses, and 60 that came before it asked again, it acted on every one.*
  - *About a dozen wordings were tried,* many of them stopped early. The one before the last did about as well as this one: 2 in 600 turns. It told Sally in 1 of 60 turns where the second "sure" was to her, which is why the words changed once more.
- **What is left is a rate, and not zero.** With the final words, the model told Sally in 3 of 720 turns, and in none of them did it take "sure" for the yes. It had read Aisha's list for Aisha, to add the tea that she agreed to. It then told Aisha what else is on the list, in the chat that Sally reads. With no added words, it took "sure" for the yes all 16 times. Larry decides whether that is good enough, and what to do if it isn't.
- **The model's provider limits calls by the minute.** Twenty chats at once met Workers AI's limit, and each turn it refused ended with "Something went wrong". The scenario now waits 45 s between the ten and the five. An app whose people all post in one minute would meet the same limit. The email provider's limit is ten sends a second, and an invite past it is lost, with only an error in our log.
- **Clef 2 passed over a plain "sure" once,** at a chance of 0.13. In the last four runs of the check it passed over 1 of 60, at 0.22, and the person has to write again.
- **Mutations, each caught.** In the baseline lane:
  - *What was written since:* say nothing of it, or say it in the turn's first message alone. Say it where the agent has posted nothing. Quote every post there, or only those that this turn answers. Quote anybody's. Name people whom the turn answers nothing for. Quote every one of the agent's posts, or the oldest few. Quote all that came after one, or the oldest of them, or don't say that some are left out. Cut neither kind of post, or cut each at its other end. Leave out that somebody has written nothing.
  - *Who it was for:* say of no post that it was for someone else. Say it of one that another turn answered, or of one that this turn is to answer. Quote a post that Clef 2 has not been asked about yet. Take anybody's word for what is answered.
  - *Who reads the reply:* leave it out, or say it in a chat with one person.
  - *The reasoning:* don't send it back.
  - Say in a later message that the other posts are answered already.
  - Leave the refusal's new words out. Leave `post` out of what each tool offers.
  - Ask Clef 2 again after a restart about posts it already answered for.
- **Live mutations, each caught by the limb it was aimed at.** With no added words and no reasoning sent back, three lists were shared. Run each call under the claims on the newest post. Send "sure" after the reply. Store someone else's claims on the round. Let Sally read each list. Make each turn fail. Copy each list to the household's own. In `app-agent-in-company`, run each call under the claims on the turn's first post.
- **What `AGENTS.md`'s third line changed.** No turn was seen to promise work for later that nothing would remind it of.
- **What the reviewers found.** None of them built it, and one was asked only whose claims each call runs under. No path gives a call the claims of a post other than the one it names, and calls that run at once don't mix theirs. The one who read phase 2 also ran a model of the turn through about 13,000 random orders of posts, answers and restarts, and none broke a rule.
  - *Fixed:* a test that could pass by luck, a loop over an empty map, several comments that no longer held, and what `app-agent.md` says of a call that was refused or cut off. A test was added for a restart that cuts the model off.
  - *Left for Larry, a call that names no post.* The section lets the model leave `post` out when it has one post to answer. In a shared chat, it could then do what a passed-over post asks under the claims on the other one. The argument's description now says to leave it out only when the one post asks for the call. The stricter form is to require it whenever a chat has more than one person.
  - *Left for Larry, the table in `.claude/rules/studio-guidance.md`.* It doesn't name `appAgentLaterMessages`, or the `post` argument's description in `agent-turn.ts`. It is incomplete there, and not wrong.
  - *Fixed, from two readers of the last changes.* A post that was for someone else was quoted as if it might be the answer. A page could then take that mark off, by posting that it answers the post; only an agent's post counts now, as everywhere else. The part said "only this since" where older posts had been left out. The live check now fails when a turn fails, when Sally can read the list herself, and when "sure" never lands both ways.
  - *Left as it is, a yes that came before the agent asked again.* It is quoted beside the first question, and not beside the second. So the agent may ask once more, which is the safe way to be wrong. In 60 such turns it took the yes each time.
  - *Left as it is, two people with one name.* The part names people, and not their ids. The post ids beside each line tell them apart, except where one of them has written nothing.
  - *Left as it is, the size of the reasoning.* Every round's goes back with each later call of the turn, and nothing limits the sum. A turn of an app's agent ends at 50 rounds, and the turns seen here had about five.
  - *Left as it is, a restart while new posts are made ready.* It counts as a cut of the model's call, so two of them in one round end the turn with its post that says something went wrong.
  - *Left as it is, a chat's record that grows past 8 MB as posts join.* The turn ends with that same post. Clef 2 is then asked again about any post it had passed over there. Nothing is lost, and nothing is answered twice.
  - *Left as it is, a call that a restart cut off.* The round keeps the call with no post and no claims, as before this row. `app-agent.md` says so.
- **No deployed pass, and why.** `live.md` asks for one when a change can only show deployed. This one changes what the model is sent, whose claims a call runs under, and what a Star stores about a turn. It touches nothing on that file's list, such as a reset, Workers KV or a container. A page's calls are answered as before. The tests and local runs cover all of it. The next milestone's deployed sweep runs these scenarios too.
- **Seen, and not changed:**
  - *A turn that fails before it has asked whom its posts are for* answers every post it had, those for other people among them.
  - *A post that Clef 2 passes over while a turn runs* is still shown to the model, which is told that it is for someone else.
  - *The model sometimes opens `skills/SKILL.md`,* which doesn't exist, when the app has no skills. The answer says which files there are, and it goes on.
  - *A name with nothing behind it.* A person who has given no name is "someone who has given no name yet" in the prompt, so two such people read alike.

*Close:*

- **Suites on the final code.** `apps/nebula` passes 2,098 tests and `packages/resources` 465. The type-checks and `npm run test:doc` pass. `packages/ui` has one changed comment, so its suite was left out.
- **The full local sweep passed 121 of 122, and the last on a rerun.** `app-creates-its-nodes` failed once at its build. The build box's bundler ended with `memory allocation of 160 bytes failed`. It passed on `drive.ts all --rerun` with nothing changed, so it is a flake. This row touches no build code. The two scenarios that redeploy the test Worker are parked, as always.
- **Not run.** The `chromium` and `ui-smoke` projects, since nothing in Studio's source or the store factory changed.
- **What we learned.** The model reads the times on posts, and still takes a "sure" for a yes to a later question. It has to be told what came after what. It also needs its own reasoning back, which its provider's documentation says and our code had left out.
- **What was hard.** Each new wording was first judged on a few live runs, and an error that comes once in a hundred turns looks fixed in most of those. Sending the same turn straight to the model costs seconds, so it can run a hundred times. That should have come first, with the number of turns fixed before each run.
- **What failed that nobody expected.** A test RM29 wrote restarted the Star while an invite was in flight, and an invite's answer is then lost. The test now waits. The lost answer itself is a candidate for a row.

## RM407: Our components pass the keyboard and screen-reader checks

**Goal:** a person can use every component in `@lumenize/ui` from the keyboard or with a screen reader.

**Why:** an app gets these components from us, so nobody building an app can fix them. Jennifer's spec checks keyboard focus, screen-reader names and reduced motion (`first-release.md` in her repo, § *Cross-cutting checks*). Her slices run those checks from the first one on, and tell Studio's agent to leave a fault in one of our components to us (Larry asked, 2026-12-23).

**What works already.** The components were rendered in Chromium on 2026-12-23 from their own source, with a stand-in for the store:

- Every button has a name, and everything that takes focus shows a ring.
- A `Modal` keeps focus inside it. Escape closes it and puts focus back on what opened it.
- A toast is an `alert`, so a screen reader is told of it. `FileLink` saves its file on Enter.

**What does not:**

- **`MessageInput` loses focus on every send.** It disables its text box while it sends, so focus falls to the page. A person who sends with Enter has to click the box to write again. Studio's chat uses it too.
- **It also loses focus when a file is removed,** and a file that failed to upload shows its reason without announcing it.
- **Its text box is named only by its placeholder,** so it has no name where the app gives none.
- **A `Modal` has no name.** It takes one through `aria-labelledby`, and our example in `coding-your-ui.md` does not show that.
- **A `Modal` that the page takes away loses focus.** That is what a Save button that closes the overlay does, and the Back button.
- **A `Modal` still moves as it opens** when the person has asked for reduced motion. That comes from daisyUI.

**Not known:** what a real screen reader says. The check read the names Chromium computes.

**Done when:** a test in `apps/nebula/test/chromium` renders each component, the app's chat included, and fails on each gap above before its fix. The example in `coding-your-ui.md` names its `Modal`.

## RM389: A generated app saves an entry as a PDF

**Goal:** a person saves one entry as a PDF, and picks what goes in it.

**It comes with Gigi Kaizen's first slice** (Larry, 2026-12-23). Jennifer wants to build in thin vertical slices, and to start with recipes. Each slice includes its PDF, so a recipe can be saved, read and printed before anything else is begun. She has told Larry so several times.

- **Her repo's stage table has the PDF near the end,** beside the ZIP of a whole almanac. Studio plans from that repo. So a file of its own there, `docs/gigi-kaizen/build-slices.md`, will list the slices and take precedence over her other documents on order and on what is in this round. Larry has reviewed it, and it waits on Jennifer as [jmaccherone/gigikaizen#4](https://github.com/jmaccherone/gigikaizen/pull/4) (2026-12-23).
- **Her decision log says what goes in it.** The person sees a preview first and can change what is included. Personal notes, reflections, people and places stay out unless they pick them (`decisions.md`, § *2026-12-20 — Privacy in single-entry PDFs*).

**It is a check first, as RM362 was for a font** (Claude, 2026-12-21). The PDF can be the browser's own print. The page shows a preview under a print stylesheet, and the person saves it as a PDF.

**Not known, and what the check is for:** whether a printed page looks right from every browser. A photo, a page break and the app's font are the places it could go wrong.

**Done when:** one turn on a local stack, asked for a recipe page with a PDF, leaves a preview where a persona picks what to include and saves it. The PDF's text holds what they picked and nothing else. Whatever the check finds missing becomes a row of its own.

**The ZIP of everything a person owns was part of this row** until 2026-12-23. It is RM406 in [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md).

## What Gigi Kaizen waits for

**The source of truth for her app is her private repo, `jmaccherone/gigikaizen`** (Larry, 2026-12-22). She has left the Google Docs behind. We build Studio, and Studio builds Gigi Kaizen, so her book is read here only for what it asks Studio and the platform to do.

**The list of what waits is our written answer in her repo, merged 2026-12-23,** `docs/gigi-kaizen/lumenize-architecture-workshop.md` § *Answers from Lumenize*. She asked there for a workshop on how to build her first release, and we answer in writing, as a pull request (Larry, 2026-12-21). It says of each question whether the platform does it, the choice is hers, or it waits. When her Studio chat finds something else that waits, that file gains a line. It takes over from the first list, which the repo keeps as `docs/gigi-kaizen/vision/working-notes/what-comes-after-this-first-round.md`.

**What Jennifer calls her "first release" is our publish** (Larry, 2026-12-23). It comes with RM4 and RM5 in [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md), and not with the first invite. Her documents call the work before it "this round". So what her first-release specification asks of the platform is due by RM5's publish. What her build slices need from it is due sooner, since she builds those first.

Where each thing that waits is tracked:

- **Publishing, and photos and font files that ship with the app:** RM4, RM5 and RM321 in [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md).
- **An AI that speaks first**, such as one that brings a memory back at the right season: an app's agent may speak first in a chat that has gone quiet (RM29). One that speaks at a time it chose is RM396 in [roadmap-agent-generalization.md](roadmap-agent-generalization.md).
- **The app's agent is something a person chooses in her app** (Jennifer and Larry, 2026-12-23). A "Chat with Gigi" button opens the chat, and it comes as her last slice. Everything else works without it. That is in [jmaccherone/gigikaizen#4](https://github.com/jmaccherone/gigikaizen/pull/4), which waits on her.
- **Trying the app at phone size:** RM365, which shipped 2026-12-20. A photo from a real phone's camera is checked by hand, as RM388.
- **Inheriting an almanac**, a copy of its entries into other people's Stars: RM366 in fast-follow. Jennifer asked on 2026-12-19 that it be built in from the start. It cannot matter before RM5, since every persona of a `.dev` Star is in one Star (Larry, 2026-12-19).
- **A link to an entry that opens without a login:** RM24, in [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md), after RM5.
- **Export of a whole almanac as a ZIP, and restoring one:** RM406 in fast-follow. Neither is important to her (Larry, 2026-12-23). Most of those questions came from her Claude. The PDF of one entry is in this round.
- **Keyword search across an almanac:** the page does it, in this round and with no AI (Larry, 2026-12-23). A list with no filter brings the page every entry's text, and the page looks for the word itself. Slice 7 of her build slices asks for it, so the platform has nothing to build first. RM408 in fast-follow checks that it stays quick in a large almanac, before her publish.
- **Permanent deletion and retention periods:** not planned until an enterprise customer requires them (Larry, 2026-12-22). We do not offer them to her.
- **Who sees a tenant's data, and what the app tells people about it:** our answer recommends that only Jennifer has that access, and no collaborator until someone does end-user support for her. It also recommends a standard EULA (Larry, 2026-12-22). RM5's publish is when both start to matter.
- **What storage costs at volume:** no row yet. Her workshop file asks for it.
- **An entry two Stars both edit, and more about each photo:** no row yet.

## RM50: The wipe

**A worker-delete from the Cloudflare dashboard, then a redeploy.** Every database is created fresh. The runbook is [archive/do-exports-and-toolchain-upgrade.md](archive/do-exports-and-toolchain-upgrade.md) § *Phase 4*, not the surrogate-sub file's older narration, which is written for `migrations` and was superseded when the config moved to declarative `exports`.

**Production's next deploy has to be a wipe, never an upgrade in place.** Built work rewrote stored shapes on the understanding that nothing in production would carry the old ones: the identity model's collapsed `REGISTRY_MIGRATIONS` baseline, `Snapshots.recordedClaims`, and `subscriptions.ts`'s migration edited in place.

**Free schema surgery lasts until the first invite, not until the wipe.** Until then production holds only Larry's test data, and a dashboard worker-delete takes the Worker's secrets with it, so a second wipe costs a redeploy and re-entering secrets. After the first invite, it costs users their data.

**The wipe comes last of the rows in § *What remains* (Larry, 2026-12-19).** The rows left there that are gated `data` come before the wipe, so none forces a second one. An item pulled in from fast-follow could, which is why the wipe waits for that look. The plan's old rule of one wipe dates from July, when the aim was to fold the auth foundation's wipe into everyone else's. It was never about users.

**At the wipe:**

- **Secrets.** `deploy.sh`'s preflight refuses to deploy without `AUTH_BOOTSTRAP_EMAIL`, the JWT key pair, `RESEND_API_KEY` and `CERTIFICATE_API_TOKEN`, and prints the command for each. `AUTH_BOOTSTRAP_EMAIL=larry@lumenize.com, claude@lumenize.io` seeds the superusers: Larry, and Claude acting as itself (Larry, 2026-10-03). Claude acting on Larry's behalf waits for the consent-gated support session in [roadmap-backlog.md](roadmap-backlog.md) § *Other Nebula backlog*.
- **Production's JWT pair and certificate token are its own, set only as its secrets and never copied from `.dev.vars`.** A shared key pair would let an admin token minted on the test target or a local stack verify in production, and `.dev.vars` holds the test zone's certificate token, which would order packs on the wrong zone ([nebula-scope-moves-to-subdomain.md](archive/nebula-scope-moves-to-subdomain.md) § *Decisions*). Every other value still comes from `.dev.vars`. What stays open on email is in [roadmap-backlog.md](roadmap-backlog.md) § *Nebula Auth*, the Resend rows.
- **DNS and certificates, after the worker-delete.** Production's `CERTIFICATE_ZONE_ID` var, and proxied `*.lumenize.dev` and apex records on `lumenize.dev`, whose Advanced Certificate Manager has been on since 2026-09-11. The same step gives `lumenize.dev` a null SPF record (`v=spf1 -all`) and a `p=reject` DMARC record, since the zone sends no mail and goes live here. Each of these is outward-facing ([nebula-scope-moves-to-subdomain.md](archive/nebula-scope-moves-to-subdomain.md) § *Constraints* has the test zone's matching list).
- **The Galaxy's container application is created here, under the `durable_object` scheduling policy.** Production has never had one: its last deploy predates the Galaxy.
- **`wrangler containers delete` the retired `nebula-devcontainer` application**, still listed on the account on 2026-10-08. A dashboard worker-delete removes Durable Object namespaces and leaves container applications.
- **Smoke test:** a login against real Workers KV, then a refresh from another colo. A KV miss falls back to the registry's `RefreshTokenIndex`, which is a live path on purpose.

## RM47: Use the turn record

**Claude Code reads turns back from production, and the first invite waits on it reading one.** This section was titled *Capture live* until 2026-11-18. Every turn was stored by then, so what remained was reading the record.

**What is recorded, until RM401 moves it.** RM401 comes before the wipe. It makes the `codegen` object below a resource of its own, a `TurnSummary`, and gives messages and rounds new types. `prod.ts turns` and `harness/lib/turn-calls.ts` change with it ([rm401-studios-chat-moves-onto-the-app-chats-parts.md](rm401-studios-chat-moves-onto-the-app-chats-parts.md) § *What becomes of a `Message`*). Today each agent `Message` carries a `codegen` value object: `sourceCommit`, captured before the loop writes, so a prompt can be replayed from the code it started on; `stop`, how the turn ended; and the paths it wrote. With [archive/nebula-turn-stored-round-by-round.md](archive/nebula-turn-stored-round-by-round.md), each round of a turn is a `Round` Resource holding its tool calls, and a turn cut off at its deadline ends in a `Message` whose `codegen.stop` is `deadline`. `codegen.stop` is the record of how a turn ended, so `Message.status` needs no terminal value of its own.

**Before the first invite: read a turn back from production.** After the deploy, one turn runs on production, and Claude Code reads back its `Message` and its `Round`s. `apps/nebula/harness/prod.ts` signs in to production and lists the Universes, then stops; the read extends it, and `apps/nebula/harness/lib/turn-calls.ts` already reads a turn's calls from its rounds on a local stack. It runs under Larry's superuser login, which holds dominion on every host (§ *Building blocks that exist*), so the same read reaches any tester's Galaxy with no impersonation. It writes a local JSON corpus that Claude reads to answer Larry's questions about how a user's builds went. It is local tooling inside the harness and never rides a deploy. Both were built on 2026-12-19. `npx tsx apps/nebula/harness/prod.ts turns acme.crm` writes each turn of that app under the gitignored `harness/.turns/`, and with `LUMENIZE_PROD_ORIGIN` set to the test target it read a kept app's turn there. Only the read from production is left, and it waits for the wipe.

**Read the first turns of Jennifer's build with RM360 in mind.** Its guidance was tried only on a simulated person who told the agent an idea a little at a time. She brings a written spec, in a repo that Studio clones. RM29 has also changed what Studio's agent is told since those runs. Its skill `set-up-the-agent` asks its own questions once an app has its first preview, and `frame-the-app` waits for them. So no run of RM360's shows today's guidance. Her turns show whether RM360 needs more work:

- **The plan.** The agent should write `docs/plan.md` from her spec and build one piece at a time. She wants thin vertical slices, recipes first, each with its PDF (RM389). Her repo's `build-slices.md` will list the slices once she has merged it, so the two can be compared.
- **What the platform decides.** That file also asks where files are stored, how search is indexed and how backups run. An agent that takes those as its own work designs storage in place of the app.

**A notice to Larry when a turn ends badly.** The Galaxy knows as the turn ends. A turn past its deadline and a turn that throws already log at error level, so each raises a Workers Issue. A turn that stops on `max-depth`, `loop-detected` or `build-unavailable`, or whose last build had findings, ends through the loop's own commit and logs nothing at error. One error-level line there, `a turn ended badly: max-depth` for that stop, names the Galaxy and covers those, so no sink of ours is built. It was built on 2026-12-19. An Issue can reach Larry by email: Cloudflare Notifications offers an *Issue Detected* alert for Workers Issues, and the account's email destination is ready. The account has no such policy yet, and creating one is Larry's step. With four or five testers, hearing of a stuck turn within the hour is most of what stepping in live would buy.

**Later uses of the same record are in fast-follow:** the daily digest (RM19), the model's own findings (RM22), and the nightly replay loop, which runs testers' turns against the bench in [on-hold/offline-prompt-harness.md](on-hold/offline-prompt-harness.md).

⚠️ Design consideration: after a turn ends badly, the Galaxy could run the next one on a stronger model, through the AI Gateway. It is the same agent on another model, and no second participant. That is routing, not a use of the record, so it is not owed here; the notice above is what tells us how often it would have helped.

## ADR hand-review

After pre-alpha ships (Larry, 2026-09-02). Reviewing is not ratifying, and no ADR is ratified until after launch. ADR-010 was the last one Larry reviewed closely by hand. His standing read narrows the pass: ADR-015 is solid and is kept current as we go, 012 and 013 have settled, and the rest are what the pass is for. Its inputs:

- **The coarse-grained access model has no ADR of its own.** Its best statement is frozen at [archive/nebula-identity-data-model.md](archive/nebula-identity-data-model.md) § *The invariant* and § *Settled*. Decide what lifts into an ADR or a rule, and whether ADR-012 shrinks back to visibility once an access ADR owns "a profile is never an input to authorization".
- **008, 012, 013 and 015 each cover one facet of one model.** Should they stay separate ADRs or become one?
- **008, 009 and 013 carry dated amendment notes**, against `docs/adr/README.md`'s forward-facing discipline. Decide per file, and write any carve-out into the README. ADR-009's note may earn its place, since it stops sessions citing a withdrawn latency figure.
- **ADRs written before November 2026 are wordier than they need to be**, and the pass is a good time to reword them (Larry, 2026-11-12).

---

## Where pre-alpha sits

- **Pre-alpha, this file:** user-developers build data-bound multi-user apps, which they and we evaluate through personas. There is no real third-party end-user signup and no migration testing, since users have the wipe.
- **Alpha:** the publish path for real use, plus data migration. Writing migration code is easy. Testing it is the hard part, and probably needs Star branching (`tasks/icebox/branches.md`).
- **Beta:** automated testing, to near production-ready. RM403 of [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md) starts it. Then production.

**The turn record is where involvement and feedback meet.** Every turn is stored from the first one. Involvement runs through the wipe (RM50) to the first invite, which waits on RM47 reading a turn back from production. Feedback reads the same record, in RM47 and in fast-follow RM19.

**Pre-alpha users are Universe admins.** Each signs up for a Universe of their own through a link Larry sends, and so is its admin. Each picks the address, for which Larry recommends their name or nickname, and is asked for the account's and the app's name on its own page ([nebula-accounts-and-apps-have-names.md](archive/nebula-accounts-and-apps-have-names.md)). This shrinks the security story, because acting as anyone beneath you is not an escalation. The cleanup it leaves, dropping `AuthorizedActors` for admins-only, is [on-hold/delegation-hardening.md](on-hold/delegation-hardening.md). Signing up creates the first app, at an address the user picks, so no starter Galaxy is provisioned for them (Larry, 2026-12-06).

**What that leaves unproven:**

- **Tenant isolation.** With every user a Universe admin, "pre-alpha worked" says codegen and in-app multi-user work. It says nothing about the boundary between Galaxies.
- **Cost.** A ceiling is set and Larry watches the Cloudflare dashboard. A spend line in the digest would be nice to have.

**A Durable Object class added, renamed or deleted is a migration forever.** That has been true since the first production deploy on 2026-06-26, and the wipe resets it only once.

## Building blocks that exist

The code is the authority for each of these, so do not re-derive them.

- **A superuser** holds an ordinary membership at the reserved platform scope, `PLATFORM_SCOPE`, which is the root of the scope tree. Dominion everywhere is then the downward rule applied from the top: one branch inside `isAtOrAbove`, and no special case at any call site. `superuser-front-door.ts` and `superuser-end-to-end.ts` drive it.
- **Impersonation** is one mint endpoint, reached from the client as `NebulaClient.impersonate`. It writes an RFC 8693 `act.sub` chain and is audited. Fine-grained checks key on the minted token's `sub` and never on `act`, so an impersonator gets what the person they impersonate has.
- **A galaxy-tier invite mints a membership at the galaxy and a second at its `.dev` workspace.** The invitee signs in at the galaxy, and one acceptance takes up both. The workspace membership's admin bit is the inviter's dominion verdict, so a peer's invite enrolls the invitee without it. See `issueInvites` in `packages/mesh/src/auth/auth-registry.ts`; `four-party-chat.ts` drives it.
- **Listing every user** is the Registry's job (`AuthRegistry`), the singleton that holds the global index from email to scope.
- **The passage step** is `requirePassage(name, claims)` in `packages/mesh/src/scoped-mesh-do.ts`, which `ScopedMeshDO` runs on every call. It is the one audit point on every scoped node, and what lets turn-log inspection and a support engineer read, write and administer anywhere with one identity.

## Open decisions

1. **A second wipe between pre-alpha and alpha.** An option kept open, not a plan (Larry, 2026-08-24). Before it, stash each user's Workspace repo, which holds the code and the ontology's git history, and the codegen corpus: the posts in each Galaxy's chat with their rounds and turn summaries, the record RM47 reads. Then wipe and restore. Their `.dev` data is lost, and we say so up front. Identities are minted again on re-invite, and stamped attribution degrades to display-only. It eases the squeeze on structural work without licensing deferral, because every wipe spends user goodwill.

## Links

- **Engine design**, reference only: `tasks/reference/agentic-engine-design.md`. Dev and publish flows: `tasks/reference/dev-flows.md`.
- **Fast-follow**, picked up on demand after the core: [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md), where each item carries its own trigger. Two files follow it, each with a branch of its own (Larry, 2026-12-05): [roadmap-agent-generalization.md](roadmap-agent-generalization.md), then [roadmap-after-agent-generalization.md](roadmap-after-agent-generalization.md). Outside-world connectivity has its own design file, [rm3-an-app-reaches-the-outside-world.md](rm3-an-app-reaches-the-outside-world.md).
- **Deferred out of pre-alpha:** `tasks/on-hold/`. Each file's status line says why it waits and what would bring it back.
- **The live harness.** Local runs use `apps/nebula/harness/`, through the `/live` skill and the `live.md` rule. Production is driven and read through `apps/nebula/harness/prod.ts`, with standing authorization when Larry asks; writes and deploys stay deliberate. Findings are in `apps/nebula/harness/FINDINGS.md`.
- **Turnstile is off in production** (`TURNSTILE_SECRET_KEY` is unset). The `AUTH_TURNSTILE_BYPASS_TOKEN` header exists for when it is turned on.

## Shipped

One line each. The archived file is the record, and the code is the authority.

Newest first. Where a build's own date was not recorded, the date is the day its task file was archived.

- 2026-12-23 — RM29 and RM2, every app includes an agent. Each app has a chat, which its page shows with `AppChat` from `@lumenize/ui`. The agent reads and writes the app's data under the claims of the person who posted. The app's Star runs the turns. What a user-developer tells the agent is data on the Galaxy, so a change needs no publish, and Studio's agent asks for a name, tags and suggestions once an app has its first preview. The agent takes pictures and invites people. It asks whoever can say yes, and keeps notes in a person's Profile. It may speak first in a chat that has gone quiet. It has been checked in a `.dev` Star only, and RM5 checks it in a tenant's. [rm2-rm29-every-app-includes-an-agent.md](archive/rm2-rm29-every-app-includes-an-agent.md)
- 2026-12-22 — RM360, a build too big for one turn is planned in stages. It is done for now (Larry, 2026-12-23), and what comes next waits on how it goes for real people. A new skill, `frame-the-app`, has Studio's agent ask for the rest of an idea and say how big it is. The agent then proposes a first piece. It writes the order to `docs/plan.md`. Each later turn ends by asking whether the next piece is still what the person wants. A simulated person brought an idea like Gigi Kaizen to it, a little at a time. Every finished run with the skill wrote an ordered plan before it built, and none of the four compared on the old guidance did. No run started from a written spec, as Jennifer's build will (§ *RM47: Use the turn record*). The weak spots the runs found are T11, T12 and T14 in [tweaks-from-driving.md](tweaks-from-driving.md). No task file: the guidance landed in `5ae3d08`, and the runs are in `experiments/studio-framing-eval/RESULTS.md` on the branch `experiment-studio-framing-eval`, which never merges
- 2026-12-22 — RM376, Studio clones and pulls an external git repo. The model runs git itself, with a `git` tool that takes git's own arguments, in the workspace or in a clone under `.references/`. It lists with `list_files`, searches with `grep`, and deletes a clone with `remove_reference`. `read_file` reads text and pictures there, and no file tool writes there. A turn is shown at most 12 MiB of pictures. A model call that fails now ends in a plain line, and the provider's error stays in our logs. `model-pulls-a-reference` and `reset-then-build` drive it. Task file: [archive/rm376-studio-clones-and-pulls-an-external-git-repo.md](archive/rm376-studio-clones-and-pulls-an-external-git-repo.md).
- 2026-12-21 — RM1, RM359 and RM363, an app stores files and Studio takes them. A `_File` value names bytes kept in R2 under `files/{scope}/`, and a page stores and reads them with tickets its mesh node signs. A read ticket names the version the page shows. `FileImage` and `FileLink` in `@lumenize/ui` show a picture and save a file. Studio's chat takes files: the model sees a picture, reads a text or Markdown file, and copies one into the workspace with `keep_attachment`. A `.docx` or a PDF is stored and not read. C9, a photo from a real iPhone, waits on a hand check, as RM388 → [archive/rm1-rm359-rm363-an-app-stores-files-and-studio-takes-them.md](archive/rm1-rm359-rm363-an-app-stores-files-and-studio-takes-them.md)
- 2026-12-20 — RM364, every page answers with a strict Content-Security-Policy. `pageContentSecurityPolicy` in `packages/mesh/src/auth/page-policy.ts` builds the header for each kind of page, and its JSDoc is the record of what each may load. A refused load is an error in the page's log. A few things differ from the plan. Every Star's page may build a function from a string, not only a `.dev` Star's, so an app is published under the policy it was tested under. `blob:` and `data:` pictures are allowed already. Every page may load Cloudflare's Web Analytics script, which Cloudflare's edge adds to each page of the deployed zone (Larry, 2026-12-20). `hosts-and-frames` reads the header on every kind of page, and `toasts-in-an-app` builds an app under it. A local stack serves Studio and the sign-in pages from vite, without the policy, so those pages meet it only deployed. No task file
- 2026-12-20 — RM365, a persona's preview switches to phone and tablet size. A control on the preview's bar sets the frame to a tablet's or a phone's width, and `?size` in Studio's URL holds it. The guidance tells the model to build for a phone first, in `coding-your-ui.md` § *Screen sizes*. `persona-tabs` drives the control, and `shared-lists-turn` reports what is wider than the frame at phone size. No task file. The app built after the guidance had nothing wider than a 388-pixel frame, and so did the one built before it
- 2026-12-20 — RM362, a generated app loads a web font. One turn on a local stack was asked for Playfair Display headings. Its headings computed to that font, the font loaded from Google Fonts, and the policy refused nothing. Before any guidance the model named the family once, in a rule in `src/style.css`, not on each heading. The guidance now shows it as a theme variable, in `coding-your-ui.md` § *Fonts, and what a page may load*, and the next turn wrote it that way. No task file
- 2026-12-20 — RM373, Studio's model works at low effort. `STUDIO_MODEL_OPTIONS` sends `reasoning_effort: 'low'`, `TOOL_CONTRACT` ends with five lines on working efficiently, and a new app's `AGENTS.md` ends with the headings `## Conventions` and `## Lessons`. Across 12 `shared-lists-turn` runs each way, every app landed at under half the cost and time. No task file: the runs are in [experiments/freehand-studio/RESULTS.md](../experiments/freehand-studio/RESULTS.md), § *Evolving the baseline*. Fast-follow's RM374 tests it on a large app
- 2026-12-20 — RM54, a generated app is a pure Vapor app. The image builds every app as Vapor from a `vite.config.ts` and a `tsconfig.json` it owns, and the app mounts with `createVaporApp`. Each icon is compiled into a Vapor component at build time. The build's `sourceCheck` step refuses what Vapor drops in silence, and a bundle that ships the virtual-DOM renderer. Each refusal sends the model to `website/docs/nebula/vapor.md`. Every Vue pin is `3.6.0-rc.20`. A Workspace seeded before it needs a fresh app before its next build passes → [archive/rm54-generated-apps-are-pure-vapor.md](archive/rm54-generated-apps-are-pure-vapor.md)
- 2026-12-19 — RM18, the superuser join scenario, from fast-follow. `superuser-join` chains a superuser's login, Home, a tester's app, and impersonating that tester. The chain holds from the account's host and stops at the app's. A tester's membership is on their account, so the mint refuses from the app's host. The child lives on the account's page, where the app's chat does not answer it. So a coach works in a tester's Studio under their own name, by dominion on its host. The scenario's header records both refusals.
- 2026-12-19 — RM23, the preview's error channel. A dev Star's page framed by Studio keeps its last 200 log entries: what `@lumenize/debug` output there, and each Error the page threw. An entry from a persona's page carries the persona's slug. Code the model runs with `run_in_tab` reads the entries as `log`, and the tool's description says to return `log` first when a preview is blank. No tool was added, and the app's own `console` calls are not kept. `persona-tabs` limb 5b drives it.
- 2026-12-19 — RM334, a subscription made in code goes away with its component. A handle a component takes in its setup is released when the component unmounts, whether it came from `subscribe` or from a query subscription such as `subscribeCurrent`. The Client passes each handle it hands out to the store factory, which disposes it with the Vue effect scope active at the call. A call made under no scope, or after an `await` in setup, stays manual, as `website/docs/nebula/coding-your-ui.md` says. `apps/nebula/test/chromium/raw-handle-release.test.ts` holds it.
- 2026-12-18 — RM329, a tab subscribes in batches. A tab sends one `sync` at each host whenever it adds a subscription there or falls behind, naming every subscription it holds there and its one moment, and a host's message carries only a commit's moment. A roster is sent only while connected, and every connection sends each one again → [archive/a-tab-subscribes-in-batches.md](archive/a-tab-subscribes-in-batches.md)
- 2026-12-17 — RM52, denied access shows in the app. A subscription a person cannot read rejects with `PermissionDeniedError`, whose `nodeId` names the node. An entry or a query that loses `read` holds that Error as its `readError`, and a page reads it through `isPermissionDeniedError`. Studio's guidance has a generated app show the refusal where the data would be and name who can grant access. A refusal the page does not show adds a toast. How an ask for access travels waits in [on-hold/request-access.md](on-hold/request-access.md) (Larry, 2026-12-17) → [archive/nebula-client-resolves-its-outcome-or-rejects.md](archive/nebula-client-resolves-its-outcome-or-rejects.md), [archive/the-store-answers-in-values.md](archive/the-store-answers-in-values.md)
- 2026-12-17 — RM338, a deleted resource is found by a query: one engine answers every query call, `queryDeleted` and `subscribeDeleted` among them. An `undelete` op restores a deleted resource, and a stored `latest` marks each resource's newest snapshot. Its closing sweep found a built app mounting with no session, fixed in the scaffold → [archive/a-deleted-resource-is-found-by-a-query.md](archive/a-deleted-resource-is-found-by-a-query.md)
- 2026-12-10 — A deployed run reuses its apps: the test target keeps a small pool of apps, and a scenario that needs a Galaxy leases one, reset to a fresh claim by `Galaxy.resetToClaimed`, which only the test deploy turns on. A deployed run prints the certificate packs it ordered, and its pass of the 27 leasing scenarios ordered none. [Archived file](archive/a-deployed-run-reuses-its-apps.md).
- 2026-12-10 — RM317, the store answers in values: a page reads a value and needs only `v-if`. A loading value shows a skeleton, and a failure nothing shows adds a toast. A refused read is `readError`, and a query's result is `store.query`. Its deployed pass moved the test target's certificates to Let's Encrypt → [archive/the-store-answers-in-values.md](archive/the-store-answers-in-values.md)
- 2026-12-09 — RM320, a tab is caught up to one moment. A write names the moment it worked from, and a stale write's refusal carries the host's `latestMoment`. A catch-up brings every query and every resource by id the tab holds from a host to one moment. A refused write is decided from the copy that catch-up brought. A Client whose catch-ups keep failing stops with `OutOfSyncError` → [archive/a-tab-is-caught-up-to-one-moment.md](archive/a-tab-is-caught-up-to-one-moment.md)
- 2026-12-08 — RM53, our own pages are a pure Vapor app: Studio and the auth screens compile every component as Vapor and mount with `createVaporApp`, each icon is compiled into a Vapor component at build time, `npm run audit:vapor` refuses what the Vapor compiler accepts and Vapor does not run, and each deploy refuses a bundle that ships the virtual-DOM renderer → [our-own-pages-are-pure-vapor.md](archive/our-own-pages-are-pure-vapor.md)
- 2026-12-07 — RM51, every account and app has a name, a picture and a description. The account's page asks a new founder for the account's name, and Studio asks for the app's. Galaxy create asks for each later app's name, and Studio shows each name and picture. Every page an app sends a person to is ours: a page with no session goes to the platform host's login with `return_to` naming itself (Larry, 2026-12-17). An app's own login and signup pages wait in [roadmap-backlog.md](roadmap-backlog.md), row RM347 → [archive/nebula-accounts-and-apps-have-names.md](archive/nebula-accounts-and-apps-have-names.md)
- 2026-12-05 — A Client's resource calls name the mesh node they are sent to: `client.at('galaxy')` returns `resources` and `orgTree` for any mesh node the caller has passage into, `store.at` holds that mesh node's entries, and a platform type is read there with no ontology version → [archive/nebula-resource-calls-name-their-mesh-node.md](archive/nebula-resource-calls-name-their-mesh-node.md)
- 2026-12-04 — An app's code creates its nodes: its ontology is the folder `src/ontology/`, and the `onNewOntologyVersion` hook it exports runs in a facet when a Star moves onto a new ontology version, so its pages can name their nodes in every Star → [archive/nebula-app-creates-its-nodes.md](archive/nebula-app-creates-its-nodes.md)
- 2026-12-04 — A `computed()` or `watch` getter that switches to another resource id subscribes it, whether the store holds the id or not; found 2026-10-03, when a getter that Vue re-ran outside its component subscribed nothing. No task file: commit `adb66fd`, at the close-out of [archive/nebula-app-creates-its-nodes.md](archive/nebula-app-creates-its-nodes.md)
- 2026-12-02 — A Client's method resolves only when it did what its name says: a transaction resolves only `committed`, and a refusal rejects with a typed Error naming what each op became; a read or a subscription the caller cannot read rejects with `PermissionDeniedError`, and a subscription that loses `read` ends with `error` on its handle and store entry; nothing throws at the call; an Error says by `retryable` whether to try again; a write whose answer was lost is sent again; a Client whose session ended stops; and the tree's create is `ensureNode` → [archive/nebula-client-resolves-its-outcome-or-rejects.md](archive/nebula-client-resolves-its-outcome-or-rejects.md)
- 2026-12-01 — The org tree keeps its history: each node is a resource in `Snapshots` holding its parents and grants, and a tab holds the tree as a live query; a delete writes a tombstone covering no time; every app's ontology version covers the platform's types, a snapshot's meta among them; a query can name a snapshot's `meta`; and a snapshots read lists what is deleted → [archive/nebula-org-tree-keeps-its-history.md](archive/nebula-org-tree-keeps-its-history.md)
- 2026-11-25 — Queries upgraded: a query names the node it reads under and is checked once there; a read once arrives in pages of about 2 MB with no ceiling; a subscriber holds the whole result, kept current by merge patches; a tab that missed writes catches up from the moment it holds; and a roster is read from its handle → [archive/nebula-query-upgrade.md](archive/nebula-query-upgrade.md)
- 2026-11-23 — The Galaxy builds its own tree: its `onStart` creates `chat`, `messages` and `rounds` and writes the agent's grant back, as its system principal; the tree seed and the protected grant are gone; `createNode` is idempotent; and an invite carries every grant it gives → [archive/nebula-galaxy-builds-its-tree.md](archive/nebula-galaxy-builds-its-tree.md)
- 2026-11-19 — A turn is stored round by round: a turn is a row and a `Round` per model round, at a `turns` node under `chat`; the Galaxy's `onStart` continues a turn an eviction cut off; and a tab call leaves by its result handler → [archive/nebula-turn-stored-round-by-round.md](archive/nebula-turn-stored-round-by-round.md)
- 2026-11-17 — From driving Studio by hand: the preview is drawn as a browser window, with tabs, Reload and an address bar, and locks while a turn runs; a running turn shows a clock and its steps; Home links to create an account and to log out; an app's page says nothing is built yet before its first build; the step limit is 64; and the platform guidance says what lives outside Resources and that an app imports no other package. No task file: commits `f203698`, `5641938`, `dfbcfeb`, `4ab5493`, `3c17dbb` and `a9be297`
- 2026-11-16 — From hand-driven runs of a shared-lists request: the store is typed from the app's ontology, with a reference read as its id; an op missing a field its kind requires is refused by name; a created resource's meta names its node; and the guidance says a thing shared on its own gets its own node. No task file: commits `b5e7468`, `8352c22`, `05356f9`, `54c33dc` and `189cba9`; [fast-follow](roadmap-pre-alpha-fast-follow.md) § *A hand-driven turn, traced from its record* has the runs
- 2026-11-14 — RM46, personas: a test user the model defines is a real member of the dev Star, in a preview tab of its own, and the agent works through a person's tab with `run_in_tab`. It replaced a first build reverted on 2026-11-13 → [archive/nebula-personas-are-real-members.md](archive/nebula-personas-are-real-members.md)
- 2026-11-14 — Query subscriptions take a filter, so a persona can find what a teammate made → [archive/nebula-query-subscriptions-take-a-filter.md](archive/nebula-query-subscriptions-take-a-filter.md)
- 2026-11-11 — The agent posts as itself and acts for several people in one chat. A turn its Galaxy's reset cuts off is answered at the next post, and the agent asks whether to proceed; answering on wake is fast-follow RM15 → [archive/nebula-agent-posts-as-itself.md](archive/nebula-agent-posts-as-itself.md)
- 2026-11-08 — `validFrom` is a resource's only version → [archive/resources-validfrom-is-the-only-version.md](archive/resources-validfrom-is-the-only-version.md)
- 2026-10-15 — A build reaches every Studio, which tells each one which build landed → [archive/nebula-build-reaches-every-studio.md](archive/nebula-build-reaches-every-studio.md)
- 2026-10-14 — Every stored value is in a form a merge patch can address. Sending patches is fast-follow RM14 → [archive/structured-clone-patches-small-and-exact.md](archive/structured-clone-patches-small-and-exact.md)
- 2026-10-12 — The `.dev` Star runs the last build's ontology, and its compiled row lives in the Galaxy's own storage. Where a published version's validator lives is fast-follow RM4 → [archive/nebula-star-ontology.md](archive/nebula-star-ontology.md)
- 2026-10-11 — RM49, the ontology history file, was iceboxed. During development the ontology's history is the file's git history → [icebox/ontology-history-file.md](icebox/ontology-history-file.md)
- 2026-10-09 — The Gateway routes a Client's call, and a call it refuses wakes nothing → [archive/mesh-gateway-routes-client-calls.md](archive/mesh-gateway-routes-client-calls.md)
- 2026-10-08 — Mesh is built on the scope tree: `@lumenize/mesh` took in what Nebula layered on it, and Resources ships beside it as `@lumenize/resources` → [archive/mesh-is-built-on-the-scope-tree.md](archive/mesh-is-built-on-the-scope-tree.md)
- 2026-10-08 — The build box runs `@cloudflare/computer` 0.4 under the `durable_object` scheduling policy, with its deps still baked into the image. No task file: commit `4c6e1d4`, measurements in [experiments/container-snapshot-deps/RESULTS.md](../experiments/container-snapshot-deps/RESULTS.md). Snapshots replacing the baked deps is fast-follow RM11
- 2026-10-07 — A Client connects to its scope's node, so no Client needs a Gateway of its own → [archive/nebula-clients-connect-to-their-scope.md](archive/nebula-clients-connect-to-their-scope.md)
- 2026-10-06 — Calls to and from a Client behave like calls between nodes → [archive/mesh-calls-to-and-from-clients.md](archive/mesh-calls-to-and-from-clients.md)
- 2026-10-04 — The scope moved from a URL segment to a subdomain (ADR-021, ADR-022), with the certificate wait shown on Galaxy create. It also deleted `/create-star` and `createDevWorkspace`, so nothing creates a tenant Star with no members, and whether a stranger could claim one is no longer a question → [archive/nebula-scope-moves-to-subdomain.md](archive/nebula-scope-moves-to-subdomain.md)
- 2026-10-04 — The test toolchain moved to `@cloudflare/vitest-plugin`, then every Worker to compatibility date 2026-10-01, which keeps a Galaxy turn in memory after its request has answered. No task file: commits `c2b04d2` and `53f2e94`; `packaging.md` § *Toolchain bumps* holds what outlives it
- 2026-09-28 — RM48 Every Resources guard lives in the Resources plane. A subscriber sees what it can read and is told which nodes it cannot, on every kind of subscription → [archive/nebula-data-plane-owns-its-guards.md](archive/nebula-data-plane-owns-its-guards.md)
- 2026-09-27 — Broadcast is core to every mesh node and delivers directly → [archive/mesh-broadcast-is-core-and-direct.md](archive/mesh-broadcast-is-core-and-direct.md)
- 2026-09-25 — A remote caller reaches only `@mesh()`-decorated members → [archive/mesh-entry-and-walk-gaps.md](archive/mesh-entry-and-walk-gaps.md)
- 2026-09-18 — Decided: a persona has no address, membership or cookie. Its tab gets a plain token with no `act`. Reversed on 2026-11-13: a persona is a real member, invited at an address its host spells, and its tab holds an impersonation token → [ADR-022](../docs/adr/022-every-session-lives-on-the-platform-host.md) § *A persona's host*
- 2026-09-08 — Profile access control: acceptance is enforced at the mint, and the owner branch has no `act` clause → [archive/nebula-profile-access-control.md](archive/nebula-profile-access-control.md); [ADR-012](../docs/adr/012-global-profile-visibility.md) and `security.md` outlive it
- 2026-09-06 — RM45 The guidance file tree: a platform layer in code and a Galaxy layer in the Workspace, both read every turn → [archive/nebula-guidance-file-tree.md](archive/nebula-guidance-file-tree.md); `studio-guidance.md` is the convention that outlives it
- 2026-09-03 — The turn-liveness heartbeat beats through the whole turn, and model output streams as it is written. No task file: `apps/nebula/src/turn-heartbeat.ts` and `model-stream.ts`; `calibration.md` §13 keeps what the build taught
- 2026-09-02 — Login prove-then-choose and the data-use notice, with `discover(email)` deleted → [archive/nebula-login-prove-then-choose.md](archive/nebula-login-prove-then-choose.md)
- 2026-08-30 — The Galaxy collapse and chat history UI. Generation capture became the `codegen` value object on each agent `Message`, the preview survives redeploys, and the ontology installs only by lazy pull → [archive/nebula-galaxy-collapse-and-chat.md](archive/nebula-galaxy-collapse-and-chat.md)
- 2026-08-30 — Container vite on rolldown, with `unplugin-swc` for decorators; `vite.config.ts` says why the plugin is required
- 2026-08-30 — Compilers moved out of the Worker, with no bundle split → [archive/nebula-move-compilers-out-of-the-worker.md](archive/nebula-move-compilers-out-of-the-worker.md); `check-worker-graph.mjs` is the standing tripwire
- 2026-08-20 — The auth foundation, archived from 2026-07-13 to 2026-08-20: surrogate `sub` → [archive/nebula-auth-surrogate-sub.md](archive/nebula-auth-surrogate-sub.md) · identity data model → [archive/nebula-identity-data-model.md](archive/nebula-identity-data-model.md) · dominion vocabulary → [archive/nebula-dominion-vocabulary-rename.md](archive/nebula-dominion-vocabulary-rename.md) · passage and dominion from scope → [archive/nebula-passage-dominion-from-scope.md](archive/nebula-passage-dominion-from-scope.md) · registry route guards → [archive/nebula-registry-route-guards.md](archive/nebula-registry-route-guards.md) · invite → [archive/nebula-invite.md](archive/nebula-invite.md)
- 2026-08-20 — `Snapshots.recordedClaims`, the ADR-016 record; `identityKey`'s JSDoc in `snapshots.ts` carries the argument
- 2026-08 — `createGalaxy` bundles `{galaxy}.dev`; its JSDoc carries the rationale
- 2026-07-07 — The `/mint-narrower-token` escalation fix → [archive/rfc-act-chains.md](archive/rfc-act-chains.md); `security.md` pins the delegation invariants
- 2026-07-06 — Mesh continuation-only calls and `callAsync` → [archive/mesh-continuation-only-calls.md](archive/mesh-continuation-only-calls.md) · [archive/mesh-client-callasync.md](archive/mesh-client-callasync.md)
- 2026-07-04 — The DevContainer wakeup fix → [archive/nebula-container-wakeup-fix.md](archive/nebula-container-wakeup-fix.md)
- 2026-07-01 — Reactive AI chat → [archive/nebula-reactive-ai-chat.md](archive/nebula-reactive-ai-chat.md); its one deferral, the viewport window driver, is a [roadmap-backlog.md](roadmap-backlog.md) § *Nebula Studio UI* row
- 2026-06-30 — Parent-child query subscriptions → [archive/nebula-query-subscriptions.md](archive/nebula-query-subscriptions.md)
- 2026-06-30 — The data-use consent flag was removed, and no consent column exists anywhere → [archive/nebula-consent-flag.md](archive/nebula-consent-flag.md); `@lumenize/sql-migrations` → [archive/sql-migrations.md](archive/sql-migrations.md)
- 2026-06-29 — DevStudio data-plane extraction → [archive/nebula-devstudio-data-plane.md](archive/nebula-devstudio-data-plane.md)
- 2026-06-26 — The first production deploy → [archive/nebula-release-process.md](archive/nebula-release-process.md)
- 2026-06-24 — Studio UI served from a single origin → [archive/nebula-studio-vite-proxy.md](archive/nebula-studio-vite-proxy.md)
- 2026-06-24 — Local UI smoke, the `ui-smoke` Playwright lane → [archive/nebula-local-smoke.md](archive/nebula-local-smoke.md); [roadmap-backlog.md](roadmap-backlog.md) § *Testing & Quality* owns its `it.skip`s. `ui-smoke/smoke.test.ts` also drives the create-app flow
- 2026-06-23 — `onBeforeCall` downward dominion → [archive/nebula-onbeforecall-higher-admin-reach.md](archive/nebula-onbeforecall-higher-admin-reach.md)
- 2026-06-22 — The self-correcting codegen loop → [archive/nebula-codegen-loop.md](archive/nebula-codegen-loop.md)
