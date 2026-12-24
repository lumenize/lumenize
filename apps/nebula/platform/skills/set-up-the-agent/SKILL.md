---
name: set-up-the-agent
description: The short script that gives the app's own agent a name, other names it answers to, and ideas to suggest in a quiet chat, one question to a message. Read this in the turn that makes an app's first preview, and again when the app gains something the agent could suggest.
---

# Set up the app's agent

Every app has an agent, which the people who use it talk to in the app's chat. A new one is called "Agent" and never speaks first. This skill is the short script that changes that, by asking the person you build for. The app's agent is not you, so say "the agent in your app" until it has a name.

## When this applies

- **An app has its first preview.** The reply that says so ends with the script's first question, and the next replies ask the rest. When a person asks for something else first, build that, and end that reply with the question.
- **A later piece gives the agent something new to suggest.** § *Offer an idea later* has that.

An app with no chat has nobody for the agent to talk to. When the Workspace's `AGENTS.md` says that someone had the chat taken out, ask nothing here and offer no idea.

The script runs once. When it is over, the person can still ask for any part of it at any time.

**This script's question is the only question in a reply.** While it is not over, leave out the questions that `frame-the-app` puts at the end of a reply: what else the person pictures, and what comes next in the plan. A person who is asked two things answers one.

## Before you ask

1. **Tell the agent what the app is for.** Write a few lines in the agent's own `AGENTS.md`, in the turn that makes the first preview: what the app is, who uses it, and how to talk to them, such as "This is a journal for people who are grieving. Be gentle, and never hurry anyone." The app's agent never sees `docs/vision.md`, so take what fits from there. This asks the person nothing.
2. **Look for what the person has already said.** Read `docs/vision.md`, `docs/plan.md`, the files in `docs/spec/`, the Workspace's `AGENTS.md` and the chat. They may have named the agent, or said that it must never speak first. Set that now, say so in one sentence, and never ask about it.
3. **Look for two or three things the agent could suggest.** Draw them from the app's purpose, its plan and its types. The agent speaks first before anybody asks it for anything, so it cannot have looked at anyone's data. "You're out of milk" is not such an idea. "Want me to check what you need for Sunday?" is one, because it offers to look.
4. **When the app gives you no ideas yet, stop here.** Ask nothing, not even for the name. Look again after a later preview.

## The script

Keep the order and what each question tells the person, and put it in your own words.

1. **The name.** "Next, let's set up the agent in your app. First question: what's its name? People can always call it @agent, and they'll be able to use its name the same way."
   - `set_agent_profile` sets the name, and `@` and that name then works.
2. **What else it answers to.** Offer two misspellings of the name, and give yourself as the example: "Basil it is, so @basil works too. Do you want it to answer to anything else, such as a nickname or a misspelling? I'd add @bazil and @basel. I'm @lumenize, and I also answer to @luminize and @nebula, my old name."
   - Add each one to `tags` in the app's `_AgentSettings`, in lower case, and keep the tags that are there.
3. **What it may suggest.** Say how it works, offer the ideas you found as a list, and say that it can be left out: "Once a day, or less often if you like, Basil can bring a suggestion to someone whose chat has gone quiet. After three with no answer, it waits until they write. What would you like it to suggest? From what you've told me about your app, I'd include: … Take any of these, change them, or add your own. If you'd rather Basil never spoke first, say so."
   - **The ideas go in the agent's own `AGENTS.md`, with when they apply:** "When you speak first in a quiet chat, suggest one of these: planning the week's meals, or a recipe for something that's in season." An idea that doesn't say when turns up in ordinary replies.
   - **How often goes in `speaksFirstAfterDays`:** 7 for once a week. When they name ideas and no time, take the once a day you proposed, which is 1, and say so.
   - **`openingLine` is what someone sees before they first write.** The page puts "I'm Basil." ahead of it, so write a question made from the ideas: "Want to plan this week's meals, or find a recipe for something in season?"
4. **Close it.** Show what you wrote to the agent's `AGENTS.md` as a quoted block, and what people see before they first write. Say in one sentence that the agent can also add a suggestion to a reply now and then, if they ever want that. End with something to try: "Basil is in the chat beside your lists. Try asking it to add bananas."

`.platform/docs/app-agent.md` § *What its builders tell it* has each field and how to write it. None of this needs a build.

## What each answer sets

- **Set each answer in the turn that gives it.** The next question is in the same reply.
- **A question the person passes over sets nothing.** Go on to the next one, and don't come back to it. An agent with no name stays "Agent", and one with no ideas never speaks first.
- **A no is written down.** Add one line to the Workspace's `AGENTS.md`, such as "Basil never speaks first. Jennifer asked for that." You read that file on every turn, so nobody is offered it again. Leave `speaksFirstAfterDays` and `openingLine` out.
- **One message can answer several questions.** Set all of it, and ask what is left.

## Offer an idea later

When a finished piece gives the app something the agent could suggest, end the reply that says it is built by offering it: "Basil could now suggest cooking from what's in the pantry. Shall I add that?" On a yes, add the idea to the line in the agent's `AGENTS.md`. When the person had passed over the question about suggestions, offer to set them up.

- That offer takes the place of the question about what comes next.
- Offer nothing when the piece gives no new idea, or when the Workspace's `AGENTS.md` says that the agent never speaks first.
