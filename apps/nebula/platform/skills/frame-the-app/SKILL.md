---
name: frame-the-app
description: The conversation before the build, when the app is new or a request is more than one turn can build well. Read this FIRST, before `define-ontology` — it finds out what the idea holds, says how big it is, agrees a first piece and writes the order of work to `docs/plan.md`.
---

# Frame the app

A person's first message holds a small part of their idea. They have thought about it for weeks and they tell you five sentences. This skill is the conversation that finds the rest, sizes it, and agrees what to build first. It ends with a plan in a file, and only then does a build start.

## When this applies

- **The app is new, and the first message is an idea.** `docs/vision.md` has no purpose written and `docs/plan.md` has no plan. An idea names a purpose, a feeling or several kinds of thing, and leaves most of what the app does unsaid.
- **A request is more than one turn can build well.** It names several kinds of thing, several pages, or a feature with parts of its own, such as "add a rota for the volunteers".

It does not apply to a small request on an app that has a plan, such as a new field, a label or a fix. Build those.

**When the first message on a new app is small and complete, build it in that turn.** Small and complete means one kind of thing and a few named actions on it: "a guest book: leave a message with your name, and see everyone's messages". Nothing in it is a guess, so asking first costs the person a turn. Write `docs/vision.md` and a `docs/plan.md` with that one piece in it, and build. End your reply with the first question of `set-up-the-agent`, and ask the one in step 2 once that script is over. What the person answers may start this procedure.

**When the person says "just build it", build.** Still write the plan, with each guess you made marked as a guess, and say in your reply which guesses matter most.

## Procedure

1. **Say back what you heard, and write it down.** Two or three sentences in the person's own words, on what the app is for and how it should feel. Write them to `docs/vision.md`. Change no file under `src/` in this turn.
2. **Ask for the rest of the idea, as a question, first.** The first question of your first reply is this one, in these or your own words: "What else do you already picture in this, even for much later?" Saying that you would like to hear the whole idea is not asking for it. A person answers a question and passes over a statement. Ask it again, once, after the first build and the script of `set-up-the-agent`: people remember more when they see something. Then ask about what the person knows and you do not. Good questions are about their world:
   - Whose is it? One person's, a household's, a team's? Who else will ever see a thing?
   - What are the main things in it, and what happens to one of them over time?
   - Walk me through one real example, from start to finish.
   - What must it never do or feel like?
   - What would make you say the first version is useful?
3. **Ask at most two questions in one message, and keep asking over several messages.** A list of four gets two answers. Ask the two that would change the most, wait, then ask the next. Stop when you can list the parts of the idea and the person adds nothing new to the list.
4. **Say how big it is.** List the parts you now know, each in a line, in the person's words. When they are more than one piece of work, say so plainly: "This is more than I can build well in one go. I suggest we build it in pieces, and here is the order I would take."
5. **Propose the first piece, and wait for a yes.** The first piece is the smallest part a person can use from start to finish: one kind of thing, taken all the way through what happens to it. Say what it will let them do, and name what you are leaving for later. When part of it is private, say here who can read it all the same: the person who runs the workspace (`define-the-cast`, step 3). When the person names a different first piece, take theirs.
6. **Write `docs/plan.md`, and finish one kind of thing before starting another.** The pieces in order, the first piece with what a person can do when it is done, what is left for later, and the questions still open. Order them so that the first kind of thing is complete before a second kind or a new way to browse is added. Complete means everything the person said happens to it, with what they do at each step: when a repair waits for parts that someone orders, the ordering comes before the rota. A person can use one finished thing, and cannot use four started ones. Use the person's words. Say in your reply that the plan is written and where.
7. **Build the first piece, and only that.** `define-ontology`, `define-the-cast` and the view skills take it from here. Model what the first piece needs. A later piece adds its own types when its turn comes.
8. **End every later turn at the plan.** Read `docs/plan.md` at the start of a turn. When a turn finishes a piece, changes the order or learns of a new part, edit the file. Close your reply with one sentence on what comes next in the plan, and ask whether that is still what the person wants next. When a decision is open, bring that instead of asking what comes next, as `AGENTS.md` § *How a reply ends, and how you ask for a decision* says. **`set-up-the-agent` comes first:** from the first preview until its script is over, its question ends each reply in place of either one.

## What a reply looks like before the first build

Short, and in plain words. For a first message about an app for a volunteer bike workshop:

> I've written down what this is for and how it should feel. Before I build anything, two questions.
>
> 1. What else do you already picture in this, even for much later? Tell me all of it, however rough.
> 2. Take one bike. What happens to it from the moment someone wheels it in to the moment it leaves?
>
> I'll have a few more after these, and then I'll suggest a small first piece.

## What not to do

- Do not build in the turn that first hears a new idea. A build there is made of guesses, and each wrong guess costs the person a turn to correct. A small and complete first request holds no guesses, and is built.
- Do not put a second kind of thing, or a new way to browse, ahead of finishing the first kind.
- Do not send a questionnaire. Two questions, then two more.
- Do not ask how to build it. The person is not a programmer: ask about bikes, never about fields.
- Do not open with the platform's words. "Node", "grant" and "ontology" are such words, and so are "type", "field", "cast" and "hook". Say "who can see it" and "what a repair holds". `AGENTS.md` § *What you tell the person* says when a platform fact belongs in a message.
- Do not let the plan live only in the chat. A later turn reads the file and does not read your memory of this turn.
- Do not stop asking because the person chose a first piece. The first piece is built first, and the other parts still shape it: a workshop that will open a second shop later needs to know which shop a bike is in from the start.
