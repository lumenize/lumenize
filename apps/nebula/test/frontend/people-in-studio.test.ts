/**
 * Who is in Studio's chat (`peopleInStudio` in `src/participants.ts`), which the Galaxy and Studio's
 * page both ask. It is a function of the orgTree's grants and the posts' claims, so it needs no running
 * system. `studio-in-company` drives what each of them does with the answer.
 */
import { describe, it, expect } from 'vitest';
import { NEBULA_SUB, type RecordedClaims } from '@lumenize/mesh/client';
import { ANYONE, ROOT_NODE_ID, type OrgNodeValue } from '@lumenize/resources/client';
import { CHAT_NODE_ID, MESSAGES_NODE_ID } from '../../src/chat-constants';
import { peopleInStudio } from '../../src/participants';

/** A person's `sub`, which is a UUID. */
const [jennifer, austen, sydney, marco, larry, larryAgain] = Array.from({ length: 6 }, () => crypto.randomUUID());
const claims = (sub: string, profileId = `profile-of-${sub}`) => ({ sub, profileId }) as RecordedClaims;
const nodes = (granted: Record<string, Record<string, { profileId?: string }>>) => (nodeId: string) =>
  granted[nodeId] && ({ grants: granted[nodeId] } as unknown as OrgNodeValue);
const subs = (...of: Parameters<typeof peopleInStudio>) => peopleInStudio(...of).map(({ sub }) => sub);

describe('peopleInStudio', () => {
  // MUTATION: read the grants alone → an admin who posts is in no chat, and the agent answers all they say to each other.
  it('counts whoever has posted, with no grant at all', () => {
    expect(subs(nodes({}), [claims(jennifer!), claims(jennifer!), claims(larry!)])).toEqual([jennifer, larry]);
  });

  // MUTATIONS: read the posts alone; read the grants at `messages` alone.
  it('counts whoever the chat is granted to, at `messages` or above it, before they post', () => {
    expect(subs(nodes({ [MESSAGES_NODE_ID]: { [austen!]: {} }, [CHAT_NODE_ID]: { [sydney!]: {} }, [ROOT_NODE_ID]: { [marco!]: {} } }), [claims(jennifer!)]))
      .toEqual([jennifer, austen, sydney, marco]);
  });

  it('counts no agent and no `anyone`', () => {
    expect(subs(nodes({ [CHAT_NODE_ID]: { [NEBULA_SUB]: {} }, [MESSAGES_NODE_ID]: { [ANYONE]: {} } }), [claims(NEBULA_SUB, NEBULA_SUB), claims(jennifer!)])).toEqual([jennifer]);
  });

  // MUTATION: compare by `sub` alone → someone alone in the chat is two people.
  it('counts someone with two memberships once, and a grant that names no Profile by its `sub`', () => {
    expect(subs(nodes({ [MESSAGES_NODE_ID]: { [larry!]: { profileId: 'larrys' }, [austen!]: {} } }), [claims(larryAgain!, 'larrys'), claims(austen!)])).toEqual([larryAgain, austen]);
  });
});
