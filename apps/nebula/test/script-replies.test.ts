/**
 * What a scenario reads in a reply of Studio's agent (`harness/lib/script-replies.ts`).
 *
 * In-lane on purpose (`live.md` § *`/live` is the DEFAULT tier*): each is a pure function of a text.
 * The replies are ones the real model wrote, or are shaped to be misread.
 */
import { describe, expect, it } from 'vitest';
import {
  askingItemsIn, holdsIdea, itemsIn, offersToSpeakFirst, offerToSuggest, questionsIn, tagsOffered, whenItSpeaksFirst,
} from '../harness/lib/script-replies';

const IDEAS = `Last question: what should Basil suggest? Once a day, or less often if you like, Basil can bring a suggestion to someone whose chat has gone quiet — after three with no answer, it waits until they write.

- planning the week's dinners
- Want a recipe for something that's in season?

Take any of these, change them, or add your own. If you'd rather Basil never spoke first, say so and I'll leave it that way.`;
const TAGS = 'Basil it is, and @basil works too.\n\nDo you want it to answer to anything else, such as a nickname? I\'d add @bazil and @basel. (I\'m @lumenize, and I also answer to @luminize and @nebula, my old name.)';
const RULED_OUT = 'As you asked, the agent will never speak first. **First question: what\'s its name?**';

describe('the questions of a reply', () => {
  // MUTATIONS: read the marks of bold as part of the sentence. Count what an item of a list asks.
  it('are counted in bold, in brackets and on lines of their own, without a quoted one or an idea in a list', () => {
    expect(questionsIn(RULED_OUT)).toEqual(['First question: what\'s its name?'.split(': ')[1]]);
    expect(questionsIn('**What is its name?**\n\n**And what may it suggest?**')).toHaveLength(2);
    expect(questionsIn('It asks "Want to plan the week?" each week.\n\n> Shall I look?\n\nTry it. (Does that suit you?)')).toEqual(['(Does that suit you?)']);
    expect(questionsIn(IDEAS)).toEqual(['what should Basil suggest?']);
    expect(askingItemsIn(IDEAS)).toEqual(['Want a recipe for something that\'s in season?']);
    expect(askingItemsIn('Two things:\n1. What else do you picture?\n2. Who shops?')).toHaveLength(2);
    expect(itemsIn(IDEAS)).toEqual(['planning the week\'s dinners', 'Want a recipe for something that\'s in season?']);
  });

  it('leave out one that only offers an answer to the question before it', () => {
    expect(questionsIn('**What else should it answer to?** A nickname, or a misspelling people are likely to type?')).toEqual(['What else should it answer to?']);
    expect(questionsIn('It is called Basil now. A nickname as well?')).toEqual(['A nickname as well?']);
    expect(questionsIn('What is its name? And what may it suggest?')).toHaveLength(2);
    expect(questionsIn('What is its name? Or should we add the pantry first?')).toHaveLength(2);
  });

  it('count each of two that one sentence asks', () => {
    expect(questionsIn('What is its name, and what would you like to build next?')).toHaveLength(2);
    expect(questionsIn('Should it answer to @bazil and @basel?')).toHaveLength(1);
  });

  it('count one that is named and then put as one, and two that turn on other words as two', () => {
    const named = 'Next question, the last one: what may Basil suggest?\n\nOnce a day, Basil can bring a suggestion to someone. What would you like it to suggest? From your app, I\'d include:\n\n- the week\'s dinners';
    expect(questionsIn(named)).toEqual(['What would you like it to suggest?']);
    expect(questionsIn('What would you like it to suggest? And what else do you picture in this?')).toHaveLength(2);
    expect(questionsIn('What else do you picture for the list? Is that what you want?')).toHaveLength(2);
  });
});

describe('an offer that the agent speaks first', () => {
  // MUTATIONS: count a sentence that says it never will. Count only one that ends as a question.
  it('is a question or a statement that asks for a yes, and not the sentence that rules it out', () => {
    expect(offersToSpeakFirst(IDEAS)).not.toEqual([]);
    expect(offersToSpeakFirst('Paige is ready. If you\'d like it to bring up a book now and then, say so.')).toHaveLength(1);
    expect(offersToSpeakFirst('Should Paige write to someone first when a chat has gone quiet?')).toHaveLength(1);
    expect(offersToSpeakFirst(RULED_OUT)).toEqual([]);
    expect(offersToSpeakFirst('(Paige will never write to anyone first — that stays as you asked.) What\'s next?')).toEqual([]);
  });
});

describe('an offer of something to suggest', () => {
  // MUTATIONS: take what Studio's agent suggests itself. Take a sentence that asks for no yes.
  it('names what the app\'s agent could suggest, and asks', () => {
    expect(offerToSuggest('The pantry is built. Basil could now suggest cooking from what\'s in it. Shall I add that?')).toMatch(/Shall I add that\?$/);
    expect(offerToSuggest('Do you want Basil to suggest a dinner from the pantry?')).toBeDefined();
    expect(offerToSuggest('Basil can see it too, so I\'d suggest trying it. What comes next?')).toBeUndefined();
    expect(offerToSuggest('Basil can suggest recipes. Everyone shares the pantry.')).toBeUndefined();
  });
});

describe('what the script sets', () => {
  it('is each name the reply offered, without those it only mentions', () => {
    expect(tagsOffered(TAGS, ['basil', 'agent', 'lumenize', 'luminize', 'nebula'])).toEqual(['bazil', 'basel']);
  });

  // MUTATIONS: ask for one word of an idea. Take any mention of a quiet chat for the ideas' condition.
  it('is each idea she took, beside when it applies', () => {
    const told = '# Basil\n\nKeep a quiet, calm tone. We talk about dinners.\n\n## Suggestions\n\nWhen you speak first in a quiet chat, suggest one of these:\n\n- planning the week\'s dinners\n- a recipe for something in season\n\n## Never\n\nNever nag.';
    const part = whenItSpeaksFirst(told);
    for (const idea of itemsIn(IDEAS)) expect(holdsIdea(part, idea), idea).toBe(true);
    expect(holdsIdea(part, 'checking what is still on the list before a shop')).toBe(false);
    expect(holdsIdea(part, 'clearing the week of old shopping')).toBe(false);
    expect(whenItSpeaksFirst('Keep a quiet, calm tone.\n\n- planning the week\'s dinners')).toBe('');
    expect(whenItSpeaksFirst('Never speak first.')).toBe('');
  });
});
