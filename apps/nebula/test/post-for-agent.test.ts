/** Which posts tag an app's agent. Pure, so it needs no running Star; `app-agent-company.test.ts` has the turns. */
import { describe, expect, it } from 'vitest';
import { isTag, tagsAgent } from '../src/post-for-agent';

describe('a tag for the agent', () => {
  // MUTATIONS: match a tag inside a longer word, and the addresses and "@basilica" pass. Compare
  // letters by case. Match a two-word name as it is written alone. Take a tag as a pattern.
  it.each([
    ['@agent', 'can you look, @agent?', []],
    ['another case', '@AGENT help', []],
    ['the end of a sentence', 'thanks @agent.', []],
    ['a name from the list', 'what is left, @basil', ['Basil', 'bazil']],
    ['a misspelling from the list', '@Bazil: milk', ['Basil', 'bazil']],
    ['a possessive', '@basil\'s list', ['Basil']],
    ['after a bracket or dots', 'ok...(@basil)', ['Basil']],
    ['two words with the space', '@Grocery Helper add milk', ['Grocery Helper']],
    ['two words without it', '@groceryhelper add milk', ['Grocery Helper']],
    ['a name with an accent, written either way', '@jose\u0301 hi', ['Jos\u00e9']],
    ['a tag listed with its @', '@basil hi', ['@Basil']],
    ['a name with a sign in it', '@c++ hi', ['C++']],
  ])('is found: %s', (_, text, tags) => { expect(tagsAgent(text, tags)).toBe(true); });

  it.each([
    ['no tag', 'basil, add milk', ['Basil']],
    ['a person\'s tag', '@sam can you stop for milk?', ['Basil']],
    ['a longer word', '@basilica is closed', ['Basil']],
    ['a longer name', '@agents', []],
    ['an address', 'write to sue@agent.example', []],
    ['an address with an accent before it', 'write to jos\u00e9@agent.example', []],
    ['a name on no list', '@basil hi', []],
    ['an empty tag', 'a @ b', ['', ' @ ']],
    ['a sign taken literally', '@cat hi', ['c.t']],
  ])('is not: %s', (_, text, tags) => { expect(tagsAgent(text, tags)).toBe(false); });
});

describe('a new name for the agent', () => {
  // MUTATIONS: ask whether a post with the name would tag the agent, and "Basil Rathbone" gets no tag
  // of its own while "basil" is one. Compare the two as they are written.
  it.each([
    ['another case', 'BASIL', ['Basil'], true],
    ['no space', 'groceryhelper', ['Grocery Helper'], true],
    ['the tag that always works', 'Agent', [], true],
    ['a first word that is one', 'Basil Rathbone', ['basil'], false],
    ['the tag that always works, and more', 'Agent Smith', [], false],
  ])('is a tag already, or is not: %s', (_, name, tags, already) => { expect(isTag(name, tags)).toBe(already); });
});
