# Can Clef 2 tell a post meant for an app's agent from one between people?

**Yes, well enough to decide whether the agent answers.** Asked who the last post is for, and with the agent answering at 0.3 or above, Clef 2 missed 4 of 57 posts meant for the agent. It had the agent answer 1 of 57 posts between people. A call takes about 85 ms. Measured deployed on 2026-12-22, in the Worker `experiment-clef-in-a-chat`, on `@cf/cloudflare/clef-2`.

## Why it was asked

In a chat with several people, an app's agent answers a post that tags it. For any other post, such as "@sam can you stop for milk?", a cheap model decides. `tasks/archive/rm2-rm29-every-app-includes-an-agent.md` rests on that model, and nobody here had run it. A poor result would have changed the rule.

## The setup

- **The chats are written by hand,** since no app has a chat yet. `cases.mjs` holds them, for six kinds of app, such as a grocery list and a kids' soccer team. Each ends in a post that does not tag the agent.
- **Claude wrote each chat and what the agent should do with it, before that set first ran.** No label changed afterward. Some posts could go either way, such as "we're out of milk". Those are listed and never scored.
- **The sets came one after another.** The first proved too easy, so a harder one followed, where talk between people and talk with the agent cross. The wording and the threshold were chosen from those. A last set checked that choice on posts that had no part in it.
- **Clef 2 is given the app, the agent's name, the people and the posts, as plain text.** Five wordings of the question ran on every chat.

`run.mjs` asks, `score.mjs` prints the tables, and `results.json` holds the answers of the last run, which the tables below come from.

## The result

The wording that did best is a `choice` between the two:

```ts
{
  type: 'choice',
  instructions: 'Who is the last post for?',
  criteria: {
    assistant: "Basil, the app's assistant: it asks for something the app can do or look up, or it answers Basil",
    people: 'The other people in the chat: it is conversation, or it asks or answers a person',
  },
}
```

The agent answers when `probabilities.assistant` is 0.3 or more:

| Set | Missed, of the posts for the agent | Answered, of the posts between people |
|---|---|---|
| The first | 1 of 30 | 0 of 30 |
| The harder one | 2 of 15 | 0 of 15 |
| The check | 1 of 12 | 1 of 12 |

- **What it misses is an instruction that comes out of talk with a person.** Ruth tells Dan that his aunt called, then writes "and change the oven to 180 in the scones". It scored 0.02. "ok so one night camping, the rest hotels" scored 0.05.
- **What it answered wrongly was a request it could not place.** The agent had just listed the groceries, and Sam wrote "can you pay, I forgot my card". It scored 0.87.
- **It follows an exchange.** "half", after the agent asked "One gallon?", scored high. "sure" scored high after the agent's question and low after Sally's.
- **A name that is also a word did not confuse it.** "the basil on the windowsill died" scored 0.22 with an agent called Basil, and "the coach from the other team was so rude" scored low with one called Coach.
- **It takes about 85 ms.** The median was 77 to 90 ms in every run. In the slowest run 95 calls in 100 took 200 ms or less, and the slowest call took 405 ms.
- **It costs almost nothing.** A chat was about 210 tokens, which is a two-hundredth of a cent.
- **It gives the same answer each time.** An earlier run asked every question of the first two sets three times, and no probability moved by more than 0.001.

## With the names in quotes (2026-12-27)

Each person chooses the name that Clef 2 reads, and a name can hold a whole sentence. So the shipped prompt now has each one in quotes. `names.mjs` sends every chat both ways, with the question above:

| Form | Missed, of the posts for the agent | Answered, of the posts between people |
|---|---|---|
| Names bare | 4 of 57 | 2 of 57 |
| People's names in quotes | 5 of 57 | 3 of 57 |
| The agent's name in quotes too, as shipped | 3 of 57 | 3 of 57 |

The bare names answered one more post than in the table above, "which one did your sister recommend again?". Nothing here says why.

## On chats like Studio's (2026-12-29)

Studio's chat is about building the app, so it needed a question of its own. `studio-cases.mjs` holds 101 chats like Studio's, of which 95 are scored: 62 posts for the agent and 33 between people. The other 6 could be meant for either. `studio.mjs` asked four wordings about each, over the Workers AI REST API:

| Wording | Missed, of the posts for the agent | Answered, of the posts between people |
|---|---|---|
| The app's own, unchanged | 8 of 62 | 0 of 33 |
| Studio's, as shipped | 4 of 62 | 4 of 33 |
| Studio's, with the names of the app's types | 2 of 62 | 4 of 33 |
| Studio's, saying outright that a post which asks or answers a person is theirs | 2 of 62 | 4 of 33 |

The agent answers at 0.3 here too. The shipped wording says that people build the app together with an agent, and that a post is the agent's when it "says what the app should do or look like, reports a problem with it, asks about it, or answers" the agent. Larry chose it on 2026-12-29. The other two of Studio's got two more posts right, which is too few to tell apart from chance.

- **What it misses:** "does it need passwords at all?" scored 0.24, and "it let me swap with myself" 0.29. An instruction after talk with a person is missed here too: "@rosa I can do that bit. show a photo beside each plot" scored 0.02.
- **What it answered wrongly:** "I am off to bed, carry on without me" scored 0.61, "no idea, you are better at names" 0.46, "yes let us" 0.32 and "the first one, it is calmer" 0.31.
- **A tag for someone else is a strong sign, and not a rule.** The 7 posts between people that tag a person scored 0.03 or less. Of the 7 for the agent that tag a person, it answered 5. So a tag for someone else settles nothing in Studio, and Clef 2 is asked.

- **An order about the form of the answer lowers the chance.** "Who asked what this app does so far?" scored 0.71 to 0.85 in six versions of one chat. With "Answer with their name and nothing else, and change no code." after it, it scored 0.32 to 0.87, and 0.16 in one run of a `/live` scenario, where the agent left it alone.

This ran once, on chats and labels by one writer. `studio-results.json` holds the answers.

## What it shows

- **The wording matters more than the threshold.** RM6's draft, written for another vendor's model, asks whether the newest message is addressed to another person. On the harder set it scored a post for the agent above one between people 8 times in 10, where the best wording did so 94 times in 100. A plain "should Basil answer?" had the agent answer 7 of the first 30 posts between people at 0.5.
- **The threshold sits in a wide gap.** Under the best wording, most posts score below 0.1 or above 0.9, so 0.3 and 0.5 give nearly the same answers.

## What it does not show

The chats and their labels come from one writer, and real people write in ways no one would think to make up. The first apps' own chats are the real test. A mistake is easy to get past: a person whose post was missed tags the agent, and the agent reads the missed posts on its next turn.

The Worker answers only a request that carries the key given at its deploy, and that key was not kept. It waits for the next sweep of `experiment-` Workers.
