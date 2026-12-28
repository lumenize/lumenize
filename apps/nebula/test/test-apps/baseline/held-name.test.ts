/**
 * The name typed on the signup form, kept by the scope's own node until someone names the scope.
 *
 * It is left through the auth layer's hook and asked for from the account's page, as in production, on
 * both hosts that keep one. In-lane because the second admin has to ask between the signup and the first
 * save, and a founder's own page saves it within a second of opening. That the founder's name lands
 * under their own claims is the `/live` `signup-to-first-app` scenario's.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula';
import { ABOUT_ID } from '@lumenize/resources';
import type { Snapshot } from '@lumenize/resources';
import { scopeLifecycleHooks } from '../../../src/scope-lifecycle-hooks';
import { createInvitedClient, createSubject, uniqueGalaxyScope, universeAdminClient } from '../../test-helpers';
import { StudioClientTest } from './index';

let sink: any[] = [];
beforeEach(() => { sink = []; setDebugSink((e) => sink.push(e)); });
afterEach(() => clearDebugSink());

/** An account's founder and a second admin of it, each on the account's page, beside one scope. */
async function twoAdmins(tier: 'universe' | 'galaxy') {
  const { universe, galaxy } = uniqueGalaxyScope();
  const founder = await universeAdminClient(StudioClientTest, new Browser(), universe, universe, 'robin@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION);
  await createSubject(new Browser(), universe, founder.accessToken, 'sam@example.com', { scopeAdmin: true });
  const second = await createInvitedClient(StudioClientTest, new Browser(), universe, universe, 'sam@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION);
  const instanceName = tier === 'universe' ? universe : galaxy;
  const at = (client: StudioClientTest) =>
    client.at({ bindingName: tier === 'universe' ? 'UNIVERSE' : 'GALAXY', instanceName }).resources;
  /** Write the scope's `_About` whole, as a page's save does. */
  const save = async (client: StudioClientTest, value: Record<string, unknown>) => {
    const { meta } = await at(client).read('_About', ABOUT_ID) as Snapshot;
    await at(client).transaction({
      [ABOUT_ID]: { op: 'update', typeName: '_About', ifUnchangedSince: meta.validFrom, value },
    });
  };
  /** What `client`'s page is told of a name held for the scope. */
  const held = (client: StudioClientTest) => client.heldName(tier === 'universe' ? undefined : galaxy);
  return {
    founder: founder.client, second: second.client, held, save,
    hold: (name: string) => scopeLifecycleHooks.holdName({ instanceName, tier }, { name, sub: founder.payload.sub }, 'op-held'),
    [Symbol.dispose]: () => { founder.client[Symbol.dispose](); second.client[Symbol.dispose](); },
  };
}

describe('a name typed at signup is held for its founder until the scope has one', () => {
  it.each([
    { tier: 'universe', saver: 'second' },
    { tier: 'galaxy', saver: 'founder' },
  ] as const)('$tier: a second admin gets nothing, and after the $saver names it neither does the founder', async ({ tier, saver }) => {
    using w = await twoAdmins(tier);
    await w.hold('Northwind Traders');
    expect(sink.filter((e) => e.namespace === 'nebula.scope.heldName')).toEqual([]);

    expect(await w.held(w.second)).toBeUndefined();
    expect(await w.held(w.founder)).toBe('Northwind Traders');
    expect(await w.held(w.founder)).toBe('Northwind Traders'); // asking uses nothing up

    // A save that leaves the scope with no name leaves the held one: it is still missing.
    await w.save(w.second, { description: 'We trade.' });
    expect(await w.held(w.founder)).toBe('Northwind Traders');

    await w.save(w[saver], { name: 'Northwind' });
    expect(await w.held(w.founder)).toBeUndefined();
    // Over for good, so a name someone clears later is not replaced by one typed at signup.
    await w.save(w.second, {});
    expect(await w.held(w.founder)).toBeUndefined();
  });

  // A second press of the form lands after a page saved the first one's name.
  it('nothing is held for a scope that already has a name', async () => {
    using w = await twoAdmins('universe');
    await w.save(w.founder, { name: 'Northwind' });
    await w.hold('Northwind Traders');
    expect(await w.held(w.founder)).toBeUndefined();
  });
});
