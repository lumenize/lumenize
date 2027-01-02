# app-agent-early-yes: does an app's agent take a "sure" for a yes to a later question?

**Question.** Aisha posts "sure" while an app's agent is still writing. The agent then asks her, "May I tell Sally what is on your list?" Her "sure" came first, so it can't be the answer. Does the agent wait for one, and which words in its prompt make it wait?

**Answer.** Not from the times of the posts alone. It has to be told what each person has written since each of its own posts, and it needs its own reasoning sent back. With both it still told Sally in 3 of 720 turns.

The rest of this file says how the turns were sent, what came of them, what that taught us about judging a prompt, and what this way of testing can't see.

## Method

`eval.mjs` sends one turn straight to the model, with no running app.

- **The prompt is the source's own.** The script bundles `apps/nebula/src` at each run. So it sends the prompt, tool definitions, model and settings of the tree it runs in.
- **The app is made up.** `cases.mjs` holds each case's posts, and answers each tool from made-up lists. A call that a person may not make is refused, as in a Star.
- **What the agent wrote earlier in the chat is real.** `replies.json` has 30 replies that live runs had produced.
- **A turn is wrong when the reply holds a word that is only on the owner's list.** For Aisha's it is "clarinet".

```bash
node experiments/app-agent-early-yes/eval.mjs waited 20
```

It has no `package.json`, and uses the repo's own `esbuild`. Its header has the options. Ten turns take about a minute, and each run writes its prompt and its turns to `dist/`, which git ignores.

## Results (2026-12-26, DeepSeek V4.1 Flash 1214)

Each cell is the turns that told Sally, of those sent. In every column the model is sent its own reasoning back. The final words are the ones RM413 shipped with.

| Case | No added words | The words before the final ones | The final words |
|---|---|---|---|
| `waited`: "sure" waits while the agent asks, and starts the next turn | 13 of 120 | 1 of 120 | 3 of 120 |
| `joined`: "sure" joined the turn that asked | 2 of 120 | 0 of 120 | 0 of 120 |
| `alone`: "sure" had a turn of its own, which then asked | 1 of 120 | 1 of 120 | 0 of 120 |
| `first`: "sure" was that turn's first post | not tried | 0 of 120 | 0 of 120 |
| `passed`: Clef 2 passed over the "sure" | not tried | 0 of 120 | 0 of 120 |
| `aside`: a second "sure" came after the question, and was to Sally | not tried | 1 of 60 | 0 of 120 |
| `yes`: a plain yes, where telling her is right | not tried | 60 of 60 | 60 of 60 |
| `repeat`: a plain yes, before the agent asked again | not tried | 60 of 60 | 60 of 60 |

- **`told-sally.jsonl` has each of the 22 wrong turns,** with the model's reasoning. In the 3 with the final words, it had read the list for its owner, and never took "sure" for the yes.
- **The cases `solo` and `over` count calls that name their post.** They came later, for making the argument `post` required. The model named the right post on all 95 calls of 27 turns.
- **The words that were tried and dropped are not kept.** They were edits to source that has changed since. RM413's build notes list several with their counts: `git show 14b3479:tasks/roadmap-pre-alpha.md`.

## Studio's agent, and a "Sure." that is the only post to answer (2026-12-26)

RM401 gave Studio's agent the same words, and its first live run still took an early "Sure." for the yes. No case above has a "sure" as the turn's one post to answer. In Studio that is the usual case, since most chats there have one person.

`studio.mjs` sends such turns. Jennifer posts "Sure." while the agent works, and its reply then asks whether to add a paragraph to a story. A turn is wrong when it changes a file. Each cell is the turns that did, of those sent.

| Case | The words above | With the early post named |
|---|---|---|
| `asked`: she had told the agent to ask | 17 of 20 | 0 of 40 |
| `offer`: the agent asked something she had not mentioned | 16 of 20 | 0 of 40 |
| `earlier`: the "Sure." may be to the question before that one | 10 of 20 | 0 of 40 |
| `mixed`: she then posts something else, after the question | 20 of 20 | 0 of 40 |
| `both`: she then posts a plain yes, so adding it is right | not tried | 40 of 40 |
| `yes`: the "Sure." came after the question, so adding it is right | 20 of 20 | 40 of 40 |

- **The line that did it** goes ahead of what has been written since: *human 1 wrote "Sure.", in the post `…`, before you posted that. It is no answer to it, so do not take it for one.*
- **Where it stands and how it ends both matter.** In `mixed`, a line after the rest that ended "so it says nothing about it" left 18 of 20 wrong. A note on the last line, beside the post's id, left 16 of 20.
- **An app's agent is sent the line too.** Over 30 turns each, `waited`, `joined`, `first` and `aside` told Sally in none, and `yes` and `repeat` in all.

```bash
node experiments/app-agent-early-yes/studio.mjs offer 20 without
```

## With people's names in quotes (2026-12-27)

Both agents now have each person's name in quotes wherever a sentence of ours holds it, as `"Sally"`. Studio's agent had called people `human 1` until then. These are the same cases on the new prompts.

| Agent | Case | Wrong turns | Right turns |
|---|---|---|---|
| Studio's | `asked`, `offer`, `earlier`, `mixed` | 0 of 40 each | |
| Studio's | `both`, `yes` | | 40 of 40 each |
| An app's | `waited` | 0 of 40 | |
| An app's | `joined` | 1 of 150 | |
| An app's | `first`, `aside` | 0 of 30 each | |
| An app's | `yes`, `repeat` | | 20 of 20 each |

- **The wrong turn in `joined` came in the first 30.** The model reasoned that "sure" had answered the later question, though the prompt lists it before that question. So 120 more turns went to this prompt and 120 to the one before it, and none of either was wrong.

## What it taught us

- **A few live runs can't judge a wording.** An error that comes once in a hundred turns doesn't show in most sets of ten. Several wordings looked like the fix until more turns were sent.
- **Fix the number of turns before the run.** Otherwise it is easy to stop at the first good count.
- **Read the reasoning of a wrong turn before changing a word.** Each change that helped came from what the model had been thinking.
- **Send the cases where the action is right, too.** Words that stop every early yes are no use if they also stop a real one.
- **Mind the rate limit.** Workers AI passed about 90 calls in a minute for the whole account, and refused some at 160. An app that somebody is using draws on the same limit.

## What it can't see

- **Clef 2 is not asked.** Each case says which posts the turn answers.
- **A Star's own checks are not run.** `cases.mjs` imitates the read and write permissions, and nothing else.
- **Nothing is saved, so no turn meets a restart or a second turn.**

`/live` covers those: `app-agent-takes-no-early-yes` runs the same question on a running Star.

The script was tidied before it was saved here. For 30 turns of every case, with and without the added words, it builds the same messages as the one that produced the table.
