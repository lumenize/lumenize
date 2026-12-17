/**
 * `client.at` reaches another mesh node, and what the Client keeps is filed by mesh node.
 *
 * `galaxy-tree-from-a-star` drives the same Client on a running stack. Each test here needs
 * something that scenario cannot arrange, and says what:
 *
 *   - a second ontology version installed under a connected client in one step, at a Star and at
 *     a Galaxy, which a scenario does only through a build or a deploy;
 *   - the Client's own refusal of a call, proven by what it did not send;
 *   - pushes from the Star and the Galaxy applied in one task, an order a running page meets by
 *     chance and no driver can force.
 *
 * Every login is a test-mode login (ADR-009 rung 2): one universe admin, on the Star's host and
 * on the Galaxy's.
 */
import { describe, it, expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import { ABOUT_NODE_ID, ROOT_NODE_ID } from '@lumenize/resources';
import type { PushMessage, TransactionResult } from '@lumenize/resources';
import type { MeshNodeAddress } from '@lumenize/resources/client';
import { MESSAGES_NODE_ID, CHAT_MESSAGE_ONTOLOGY_VERSION, CHAT_MESSAGE_TYPES, DEFAULT_CHAT_ID } from '@lumenize/nebula';
import { universeAdminClient } from '../../test-helpers';
import { NebulaClientTest } from './index';
import type { GalaxyTest } from './index';

const uuid = () => crypto.randomUUID();
const TYPES_V1 = 'interface TestResource { title: string }';
const TYPES_V2 = 'interface TestResource { title: string; note?: string }';
const CHAT_V2 = { version: 'chat-v2', types: `${CHAT_MESSAGE_TYPES}\ninterface Extra { note: string }` };
/** An install compiles in place (typia); a hang still reds. */
const COMPILE_TIMEOUT_MS = 60_000;

/** A client that can hold the pushes it receives, each with its sender, and apply them together. */
class HoldingClient extends NebulaClientTest {
  holding = false;
  held: Array<{ message: PushMessage; from: MeshNodeAddress }> = [];
  override applyPush(message: PushMessage, from: MeshNodeAddress): void {
    if (this.holding) { this.held.push({ message, from }); return; }
    super.applyPush(message, from);
  }
  /** Apply every held push in this one task, in the order given. */
  release(order: (held: HoldingClient['held']) => HoldingClient['held'] = (h) => h): void {
    this.holding = false;
    for (const { message, from } of order(this.held.splice(0))) super.applyPush(message, from);
  }
}

/** How a promise settled: its Error, or `undefined` for one that resolved. */
const refusal = (settles: Promise<unknown>): Promise<Error | undefined> => settles.then(() => undefined, (err: unknown) => err as Error);

/** One app, its admin on a Star's host with Star version `v1` installed, and on the Galaxy's. */
async function app() {
  const galaxy = `at-${uuid().slice(0, 8)}.app`;
  const star = `${galaxy}.tenant-a`;
  const reloads: unknown[] = [];
  const onStar = (await universeAdminClient(HoldingClient, new Browser(), star, star, 'admin@example.com', 'v1', {
    onShouldRefreshUI: (info: unknown) => { reloads.push(info); },
  })).client;
  const onGalaxy = (await universeAdminClient(
    NebulaClientTest, new Browser(), galaxy, galaxy, 'admin@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION)).client;
  await installAtStar(onStar, star, 'v1', TYPES_V1);
  const galaxyAddress: MeshNodeAddress = { bindingName: 'GALAXY', instanceName: galaxy };
  return {
    galaxy, star, onStar, onGalaxy, reloads, galaxyAddress,
    [Symbol.dispose]() { onStar[Symbol.dispose](); onGalaxy[Symbol.dispose](); },
  };
}

async function installAtStar(admin: NebulaClientTest, star: string, version: string, types: string) {
  admin.callStarInstallOntology(star, { version, types });
  await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
  expect(admin.lastError).toBeUndefined();
}

/** Every call the Client sends from here on, so a test can show a refusal sent nothing. */
function sentBy(client: NebulaClientTest): unknown[] {
  const sent: unknown[] = [];
  const lmz = client.lmz as unknown as { callAsync: (...args: unknown[]) => unknown; call: (...args: unknown[]) => unknown };
  const { callAsync, call } = lmz;
  lmz.callAsync = (...args) => { sent.push(args); return callAsync.apply(lmz, args); };
  lmz.call = (...args) => { sent.push(args); return call.apply(lmz, args); };
  return sent;
}

describe('a call to the Client\'s own mesh node carries its version, tree calls included', () => {
  // MUTATIONS: send a tree call with no version, and `second` is created. Give the Client's own
  // address a second instance in `at`, whose calls carry none, and `third` and `fourth` are.
  // Send a tree mutator past the Client's stale decision, and no reload is asked.
  it('a tree write is refused as stale once a second version is installed, by `orgTree` and by `at`', async () => {
    using a = await app();
    const [first, second, third, fourth] = [uuid(), uuid(), uuid(), uuid()];
    await a.onStar.orgTree.ensureNode(first, ROOT_NODE_ID, 'first', 'First');
    await installAtStar(a.onGalaxy, a.star, 'v2', TYPES_V2);

    const own = await refusal(a.onStar.orgTree.ensureNode(second, ROOT_NODE_ID, 'second', 'Second'));
    const byPair = await refusal(a.onStar.at({ bindingName: 'STAR', instanceName: a.star }).orgTree.ensureNode(third, ROOT_NODE_ID, 'third', 'Third'));
    const byTier = await refusal(a.onStar.at('star').orgTree.ensureNode(fourth, ROOT_NODE_ID, 'fourth', 'Fourth'));
    expect([own?.name, byPair?.name, byTier?.name]).toEqual(['OntologyStaleError', 'OntologyStaleError', 'OntologyStaleError']);
    // The stale tree call reached the reload decision, as a stale write to `TestResource` does:
    // the page is asked to reload, once for the version. No data-op was sent to ask it instead.
    expect(a.reloads).toHaveLength(1);

    // Read from the Galaxy's host, whose call to the Star carries no version: no node was made.
    const tree = await a.onGalaxy.at({ bindingName: 'STAR', instanceName: a.star }).orgTree.getState();
    expect(Object.keys(tree).sort()).toEqual([ROOT_NODE_ID, ABOUT_NODE_ID, first].sort());
  });
});

describe('a target that is neither a tier nor a pair', () => {
  // The refusal is the Client's own, so it needs no second node; the Star's page is the fixture
  // at hand. MUTATION: test the name with `in`, and `toString` is taken for a tier.
  it('a name every object inherits is refused with InvalidArgumentError, as any other string is', async () => {
    using a = await app();
    for (const name of ['toString', 'constructor', 'planet']) {
      const thrown = await refusal(a.onStar.at(name as never).orgTree.getState());
      expect(thrown?.name, name).toBe('InvalidArgumentError');
      expect(thrown?.message, name).toContain(`'${name}' is neither`);
    }
  });
});

describe('a call to another mesh node carries no version', () => {
  // The refusal is the Client's own, so no system is reached and the proof is what was not sent.
  // MUTATION: drop `#refuseVersionOption`, and each call is sent.
  it('a per-call ontologyVersion is refused with InvalidArgumentError, and nothing is sent', async () => {
    using a = await app();
    const atGalaxy = a.onStar.at('galaxy');
    await atGalaxy.resources.read('_OrgNode', ROOT_NODE_ID);
    const sent = sentBy(a.onStar);

    const read = await refusal(atGalaxy.resources.read('_OrgNode', ROOT_NODE_ID, { ontologyVersion: 'v1' }));
    const transaction = await refusal(atGalaxy.resources.transaction({
      [uuid()]: { op: 'create', typeName: '_InviteStatus', nodeId: ROOT_NODE_ID, value: { node: ROOT_NODE_ID, email: 'x@example.com', tier: 'read', state: 'pending' } },
    }, { ontologyVersion: 'v1' }));
    for (const [operation, thrown] of [['read', read], ['transaction', transaction]] as const) {
      expect(thrown?.name, `${operation}: ${thrown}`).toBe('InvalidArgumentError');
      expect(thrown!.message).toBe(`${operation} takes no ontologyVersion at another mesh node, whose calls carry none`);
    }
    expect(sent).toEqual([]);

    // The recorder sees what the Client sends, so the empty list above can fail.
    expect((await atGalaxy.resources.read('_OrgNode', ROOT_NODE_ID))?.value).toMatchObject({ slug: 'root' });
    expect(sent.length).toBe(1);
  });
});

describe('pushes from two mesh nodes for one resource id', () => {
  // Both trees hold a node under ROOT_NODE_ID. Each root is relabeled, and both pushes are held
  // and then applied in one task, while a list's first read is still out.
  // MUTATION: file every push under the Client's own mesh node, and the Star's root takes the
  // Galaxy's label.
  it.each(['star first', 'galaxy first'] as const)('each lands under its own sender, %s', async (order) => {
    using a = await app();
    const atGalaxy = a.onStar.at('galaxy');
    await a.onStar.orgTree.open();
    await atGalaxy.orgTree.open();
    const before = { star: a.onStar._heldForTest(ROOT_NODE_ID)!, galaxy: a.onStar._heldForTest(ROOT_NODE_ID, a.galaxyAddress)! };
    expect(before.star.meta.validFrom).not.toBe(before.galaxy.meta.validFrom);

    a.onStar.holding = true;
    await a.onStar.orgTree.relabelNode(ROOT_NODE_ID, 'The Star');
    await a.onGalaxy.orgTree.relabelNode(ROOT_NODE_ID, 'The Galaxy');
    await vi.waitFor(() => expect(a.onStar.held.map((h) => h.from.bindingName).sort()).toEqual(['GALAXY', 'STAR']));

    // A list's first read at the Star is out when both pushes are applied.
    const list = a.onStar.resources.subscribeCurrent({ typeName: '_InviteStatus', nodeId: ROOT_NODE_ID, filter: {} });
    a.onStar.release((held) => [...held].sort((x, y) => (x.from.bindingName === 'STAR') === (order === 'star first')
      ? (x.from.bindingName === y.from.bindingName ? 0 : -1) : 1));
    await list.ready;

    await vi.waitFor(async () => {
      expect((await a.onStar.orgTree.getState())[ROOT_NODE_ID]!.value.label).toBe('The Star');
      expect((await atGalaxy.orgTree.getState())[ROOT_NODE_ID]!.value.label).toBe('The Galaxy');
    });
    // Each held copy moved to its own node's write, and to nothing else.
    const after = { star: a.onStar._heldForTest(ROOT_NODE_ID)!, galaxy: a.onStar._heldForTest(ROOT_NODE_ID, a.galaxyAddress)! };
    expect(after.star.value.label).toBe('The Star');
    expect(after.galaxy.value.label).toBe('The Galaxy');
    expect(after.star.meta.validFrom).not.toBe(after.galaxy.meta.validFrom);
    list[Symbol.dispose]();
  });

  // MUTATION: the same one, read where it shows first: the Star's held root moves on a push the
  // Galaxy sent.
  it('a push for one leaves what the Client holds of the other as it was', async () => {
    using a = await app();
    const atGalaxy = a.onStar.at('galaxy');
    await a.onStar.orgTree.open();
    await atGalaxy.orgTree.open();
    const starBefore = a.onStar._heldForTest(ROOT_NODE_ID)!;

    await a.onGalaxy.orgTree.relabelNode(ROOT_NODE_ID, 'The Galaxy');
    await vi.waitFor(() => expect(a.onStar._heldForTest(ROOT_NODE_ID, a.galaxyAddress)!.value.label).toBe('The Galaxy'));
    expect(a.onStar._heldForTest(ROOT_NODE_ID)).toEqual(starBefore);
  });
});

describe('a denial from another mesh node that failed to arrive', () => {
  // The admin's token is for the Star's host, so it holds dominion over the Star and none over the
  // Galaxy, where a grant lets it read. No scenario can lose one push and deliver the next.
  // MUTATION: ask dominion over the page's own scope, and the query goes on.
  it('is repaired from that mesh node\'s tree, though the person holds dominion over their own host', async () => {
    using a = await app();
    const atGalaxy = a.onStar.at('galaxy');
    const [team, sub] = [uuid(), a.onStar.claims!.sub];
    await a.onGalaxy.orgTree.ensureNode(team, ROOT_NODE_ID, 'team', 'Team');
    await a.onGalaxy.orgTree.setPermission(team, sub, 'read');
    await atGalaxy.orgTree.open();
    const list = atGalaxy.resources.subscribeCurrent({ typeName: '_InviteStatus', nodeId: team, filter: {} });
    await list.ready;

    a.onStar.holding = true;
    await a.onGalaxy.orgTree.revokePermission(team, sub);
    const denials = () => a.onStar.held.filter((h) => Object.values(h.message.pushes).some((push) => 'deniedNodes' in push));
    await vi.waitFor(() => expect(denials()).toHaveLength(1));
    expect(list.readError).toBeUndefined();
    // The tree's change arrives, and the denial sent with it does not.
    a.onStar.release((held) => held.map(({ message, from }) => ({
      from,
      message: { ...message, pushes: Object.fromEntries(Object.entries(message.pushes).filter(([, push]) => !('deniedNodes' in push))) },
    })));

    await vi.waitFor(() => expect(list.readError?.name).toBe('PermissionDeniedError'));
    expect(list.resourceIds).toBeUndefined();
  });
});

describe('a second version installed at another mesh node', () => {
  const door = (c: NebulaClientTest) => (c.ctn() as any).resources;

  // A Galaxy's ontology changes only with a deploy, so no scenario installs one under a
  // connected client. The Galaxy drops every subscriber at an install and tells each one.
  // MUTATIONS: decide that notice as the Client's own mesh node's, and the page is told to reload.
  // Drop it without subscribing again, and the later node never arrives.
  it('reloads nothing and subscribes again, where the same install at the Client\'s own reloads once', async () => {
    using a = await app();
    const atGalaxy = a.onStar.at('galaxy');
    await a.onStar.orgTree.open();
    await atGalaxy.orgTree.open();

    await a.onGalaxy.lmz.callAsync('GALAXY', a.galaxy, a.onGalaxy.ctn<GalaxyTest>().setChatSourceForTest(CHAT_V2), { timeoutMs: COMPILE_TIMEOUT_MS });
    const posted = await a.onGalaxy.lmz.callAsync('GALAXY', a.galaxy, door(a.onGalaxy).transaction('chat-v2', {
      [uuid()]: { op: 'create', typeName: 'Message', nodeId: MESSAGES_NODE_ID, value: { chat: DEFAULT_CHAT_ID, content: 'on v2' } },
    }), { timeoutMs: COMPILE_TIMEOUT_MS }) as TransactionResult;
    expect(posted.ok).toBe(true);
    expect(await a.onGalaxy.lmz.callAsync('GALAXY', a.galaxy, a.onGalaxy.ctn<GalaxyTest>().installedChatVersionForTest())).toBe('chat-v2');

    // A node added at the Galaxy after its install reaches the Star's page.
    const later = uuid();
    await a.onGalaxy.lmz.callAsync('GALAXY', a.galaxy, door(a.onGalaxy).orgTree('chat-v2').ensureNode(later, ROOT_NODE_ID, 'later', 'Later'));
    await vi.waitFor(async () => {
      expect((await atGalaxy.orgTree.getState())[later]?.value.slug).toBe('later');
    }, { timeout: 15_000 });
    expect(a.reloads).toEqual([]);

    // The control: the page's own Star installs a second version, and the page is told once.
    await installAtStar(a.onGalaxy, a.star, 'v2', TYPES_V2);
    await vi.waitFor(() => expect(a.reloads.length).toBe(1));
    expect(a.reloads[0]).toMatchObject({ currentVersion: 'v2' });
  });
});
