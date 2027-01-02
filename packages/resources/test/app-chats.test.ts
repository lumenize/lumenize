/**
 * What the Star and a page must work out alike about an app's chats. Pure functions over what each
 * holds, so they need no running system; the scenario `app-chat-page` runs both ends together.
 */
import { describe, expect, it } from 'vitest';
import { byMoment, chatKeyOf, openingLineOf, peopleToOffer, waitingPosts } from '../src/app-chats';
import { buildOrgTreeView, ROOT_NODE_ID } from '../src/org-ops';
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

describe('peopleToOffer', () => {
  const [betty, bride, groom, mother, other, jennifer] = Array.from({ length: 6 }, () => crypto.randomUUID()) as [string, string, string, string, string, string];
  const node = (parents: string[], grants: Record<string, object>) => ({ value: { parents, grants } });
  const HERS = 'hers', THEIRS = 'theirs', GUESTS = 'guests';
  const tree = buildOrgTreeView({
    [ROOT_NODE_ID]: node([], { [AGENT]: { permission: 'read' } }),
    weddings: node([ROOT_NODE_ID], { [betty]: { permission: 'admin' } }),
    [HERS]: node(['weddings'], { [bride]: { permission: 'write' }, [groom]: { permission: 'write', profileId: 'p-groom' }, anyone: { permission: 'read' } }),
    [GUESTS]: node([HERS], { [mother]: { permission: 'read' }, [groom]: { permission: 'read' }, [bride]: { permission: 'read', profileId: 'p-bride' } }),
    [THEIRS]: node(['weddings'], { [other]: { permission: 'write' }, anyone: { permission: 'read' } }),
  } as unknown as OrgNodes);
  const offered = (sub: string, dominion = false, from?: string) => peopleToOffer(tree, { sub, dominion }, from).map((one) => one.sub).sort();

  // Mutations: leave out what is above her node, or what is beneath it. Offer everyone the tree holds.
  it('offers whoever is granted what the viewer is, or what is above it or beneath it', () => {
    expect(offered(bride)).toEqual([betty, bride, groom, mother].sort());
    expect(offered(other)).toEqual([betty, other].sort());
    expect(offered(betty)).toEqual([betty, bride, groom, mother, other].sort());
    expect(offered(jennifer)).toEqual([]);
  });

  // Mutations: read the grants of one with dominion, who has none. Start at the viewer's own nodes whatever `from` says.
  it('offers everyone to a viewer with dominion, and starts at the node it is given', () => {
    expect(offered(jennifer, true)).toEqual([betty, bride, groom, mother, other].sort());
    expect(offered(jennifer, true, HERS)).toEqual([betty, bride, groom, mother].sort());
    expect(offered(bride, false, THEIRS)).toEqual([betty, other].sort());
    expect(offered(bride, false, 'gone')).toEqual([]);
  });

  // Mutations: keep the first grant of each person whatever it holds. List someone once for each grant.
  it('lists each person once, with their profileId wherever one of their grants holds it', () => {
    const people = peopleToOffer(tree, { sub: bride, dominion: false });
    expect(people).toHaveLength(4);
    expect(people).toEqual(expect.arrayContaining([{ sub: bride, profileId: 'p-bride' }, { sub: groom, profileId: 'p-groom' }]));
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
