/**
 * What the Star and a page must work out alike about an app's chats. Pure functions over what each
 * holds, so they need no running system; the scenario `app-chat-page` runs both ends together.
 */
import { describe, expect, it } from 'vitest';
import { byMoment, chatKeyOf, everyoneIn, openingLineOf, waitingPosts } from '../src/app-chats';
import type { OrgNodes } from '../src/org-ops';

const AGENT = 'agent:acme.groceries';

describe('waitingPosts', () => {
  // Mutation: treat a post as answered once any agent message follows it → Austen's post,
  // which "Done, Jennifer" follows and does not name, reads as answered.
  it('leaves Austen\'s post waiting after an agent message that answers only Jennifer\'s', () => {
    const thread = [
      { id: 'j1', sub: 'jennifer' },
      { id: 'a1', sub: 'austen' },
      { id: 'reply', sub: AGENT, answers: ['j1'] },
    ];
    expect(waitingPosts(thread)).toEqual(['a1']);
  });

  // Mutation: count `answers` whoever wrote the message → Austen's message answers Jennifer's post.
  it('counts answers only on a message the agent wrote', () => {
    expect(waitingPosts([{ id: 'j1', sub: 'jennifer' }, { id: 'a1', sub: 'austen', answers: ['j1'] }])).toEqual(['j1', 'a1']);
  });

  it('never lists the agent\'s own messages, and one message can answer several posts', () => {
    const thread = [
      { id: 'j1', sub: 'jennifer' }, { id: 'a1', sub: 'austen' },
      { id: 'both', sub: AGENT, answers: ['j1', 'a1'] }, { id: 'outcome', sub: AGENT },
    ];
    expect(waitingPosts(thread)).toEqual([]);
  });
});

describe('chatKeyOf', () => {
  // Mutations: leave the subs in the order they came. Leave out whoever is no person.
  it('is one string for the same people in any order, and another for a node that anyone may read too', () => {
    expect(chatKeyOf(['sam', 'sally'])).toBe(chatKeyOf(new Set(['sally', 'sam'])));
    expect(chatKeyOf(['sally', 'sam', 'anyone'])).not.toBe(chatKeyOf(['sally', 'sam']));
    expect(chatKeyOf(['sally'])).not.toBe(chatKeyOf(['sally', 'sam']));
  });
});

describe('everyoneIn', () => {
  // Mutations: keep the first grant of each person whatever it holds. List someone once for each
  // grant. Leave the agent and `anyone` in.
  it('lists each person once, with their profileId wherever one of their grants holds it', () => {
    const [jennifer, sally] = [crypto.randomUUID(), crypto.randomUUID()];
    const node = (grants: Record<string, object>) => ({ value: { grants } });
    expect(everyoneIn({
      root: node({ [jennifer]: { permission: 'admin', profileId: 'p-jennifer' }, [AGENT]: { permission: 'write' } }),
      lists: node({ [sally]: { permission: 'write' }, anyone: { permission: 'read' } }),
      chat: node({ [sally]: { permission: 'write', profileId: 'p-sally' }, [jennifer]: { permission: 'write' } }),
    } as unknown as OrgNodes)).toEqual([{ sub: jennifer, profileId: 'p-jennifer' }, { sub: sally, profileId: 'p-sally' }]);
  });
});

describe('byMoment', () => {
  // Mutation: order by the moment alone, and two posts of one transaction can swap places.
  it('orders posts by when they were written, and by id where they share the moment', () => {
    const at = (id: string, second: number) => ({ id, validFrom: `2026-12-23T10:00:0${second}.000Z` });
    expect([at('b', 1), at('c', 0), at('a', 1)].sort(byMoment).map(({ id }) => id)).toEqual(['c', 'a', 'b']);
  });
});

describe('openingLineOf', () => {
  it('ends with the app\'s own line, or with ours where the app has none or a blank one', () => {
    expect(openingLineOf('Basil', 'A crumble, or a pie?')).toBe("I'm Basil. A crumble, or a pie?");
    for (const none of [undefined, '', ' ']) expect(openingLineOf('Basil', none)).toBe("I'm Basil. What can I do for you?");
  });
});
