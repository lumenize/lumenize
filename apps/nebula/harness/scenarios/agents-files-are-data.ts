/**
 * **What a user-developer tells the agent in their app is data on the app's Galaxy: a collaborator
 * writes it there, and everyone in the app's Stars reads it.**
 *
 * An app's instructions are `_AgentsFile` resources, `AGENTS.md` among them, at the Galaxy's node
 * `agents-files`. It sits beneath `messages`, so the `write` an invite gives a collaborator there
 * covers it, and it grants `anyone` `read`, so a member of any Star of the app reads it. Beside
 * them is one `_AgentSettings`, which the Galaxy writes empty. Jennifer's account holds two apps.
 * Austen is a collaborator in the first, Sally a member of its `.dev` Star, and Kim a member of the
 * second app's.
 *
 *  1. **Sally finds an empty `_AgentSettings` before anyone has written one.** *Reds if the Galaxy
 *     creates the node and not the settings.*
 *  2. **Austen creates `AGENTS.md` from the Galaxy's page, and Sally's page reads it,** with a query
 *     that names no filter, no `allowScan` and no ontology version. *The create reds if the node is
 *     beneath `chat` and not `messages`, and the read if the node grants `anyone` nothing.*
 *  3. **Sally's own write there is refused for want of `write`.** *Reds if the grant to `anyone` is
 *     more than `read`.*
 *  4. **Kim's query is refused passage,** though the two apps are in one account. *Reds if the read
 *     asks the tree alone, whose grant to `anyone` would admit it.*
 *  5. **An `update` of the settings lands, and a `create` and a `delete` are refused.** *Reds if
 *     the type's list of ops gains either.*
 *  6. **Jennifer deletes `agents-files`, and it comes back with its file and its settings.** *Reds
 *     if the Galaxy's list of its own nodes leaves it out.*
 *
 * It claims apps of its own, since it brings a member into each. `needsContainer = false`.
 */
import assert from 'node:assert/strict';
import { uniqueTestEmail } from '@lumenize/email-test/client';
import { ANYONE, isTransactionRefusedError } from '@lumenize/resources/client';
import type { NodeInviteAck, OrgNodes, QueryPage } from '@lumenize/resources';
import {
  AGENT_SETTINGS_ID, AGENTS_FILES_NODE_ID, CHAT_MESSAGE_ONTOLOGY_VERSION, COLLABORATOR_GRANTS, MESSAGES_NODE_ID,
} from '@lumenize/nebula/client';
import type { Galaxy } from '@lumenize/nebula';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar, treeOf } from '../lib/harness';
import { joinByEmail } from '../lib/join-by-email';
import { limbs } from '../lib/limbs';
import { testSlug } from '../lib/test-scopes';
import { rejectionOf } from '../lib/rejection-of';
import { until } from '../lib/until';
import { provisionAndLogin, refreshAccessToken } from '../../test/lib/email-login';

/** Auth, the Galaxy's tree and its resources, never a build, so the boot skips Docker. */
export const needsContainer = false;

const TEXT = '# Our groceries\n\nWe shop on Saturdays, and Sally is allergic to walnuts.\n';

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const origin = stack.baseUrl.replace(/\/$/, '');
  const { limb, finish } = limbs();
  const drivers: Driver[] = [];
  const open = async (opts: Parameters<typeof connectDriver>[1]): Promise<Driver> => {
    const driver = await connectDriver(stack, opts);
    drivers.push(driver);
    return driver;
  };

  const account = testSlug('agents-files');
  const app = `${account}.groceries`;
  const dev = `${app}.dev`;
  const otherDev = `${account}.chores.dev`;

  try {
    const { session } = await provisionAndLogin({ baseUrl: origin, scope: app, email: uniqueTestEmail(), testToken, nickname: 'Jennifer' });
    /** Jennifer, on the page of `scope`: her one membership, at the account, refreshed there. */
    const jenniferOn = async (scope: string) => open({ scope, session: await refreshAccessToken(origin, session, scope) });
    const onAccount = await jenniferOn(account);
    await onAccount.client.scopes.createGalaxy(account, 'chores');
    const onGalaxy = await jenniferOn(app);
    /** A new member of the Star `star`, on its page. */
    const memberOf = async (star: string, nickname: string) => {
      const inviter = await jenniferOn(star);
      return open({ scope: star, session: await joinByEmail(stack, testToken, star, nickname, (email) => inviter.client.invite(star, [{ email }])) });
    };
    const sally = await memberOf(dev, 'Sally');
    const kim = await memberOf(otherDev, 'Kim');
    const austen = await open({
      scope: app, ontologyVersion: CHAT_MESSAGE_ONTOLOGY_VERSION,
      session: await joinByEmail(stack, testToken, app, 'Austen', async (email) => {
        const ack = await onGalaxy.client.lmz.callAsync('GALAXY', app, onGalaxy.client.ctn<Galaxy>().resources
          .invite(CHAT_MESSAGE_ONTOLOGY_VERSION, [{ email, grants: COLLABORATOR_GRANTS }])) as NodeInviteAck;
        assert.deepEqual(ack, { accepted: 1, errors: [] }, `invite ack: ${JSON.stringify(ack)}`);
      }),
    });
    const treeNow = (): Promise<OrgNodes> => treeOf(onGalaxy.client, 'GALAXY', app);
    await until(treeNow, (tree) => Object.hasOwn(tree[MESSAGES_NODE_ID]?.value.grants ?? {}, austen.sub), 'Austen\'s grant at messages');

    const galaxyOfSally = sally.client.at('galaxy').resources;
    const files = { typeName: '_AgentsFile', nodeId: AGENTS_FILES_NODE_ID };
    const settings = async () => {
      const stored = await galaxyOfSally.read('_AgentSettings', AGENT_SETTINGS_ID);
      assert.ok(stored, 'the settings should be readable from the .dev Star\'s page');
      return stored;
    };

    await limb('limb 1 — the settings are there and empty before anyone writes them', async () => {
      assert.deepEqual((await settings()).value, {}, 'the settings a new app starts with');
      const node = (await treeNow())[AGENTS_FILES_NODE_ID];
      assert.deepEqual(node?.value, { slug: 'agents-files', label: 'Agent files', parents: [MESSAGES_NODE_ID], grants: { [ANYONE]: { permission: 'read' } } }, 'the node');
      assert.deepEqual((await galaxyOfSally.queryCurrent(files)).snapshots, [], 'the files a new app starts with');
    });

    const id = crypto.randomUUID();
    await limb('limb 2 — Austen creates AGENTS.md from the Galaxy\'s page, and Sally\'s page reads it', async () => {
      await austen.client.resources.transaction({
        [id]: { op: 'create', typeName: '_AgentsFile', nodeId: AGENTS_FILES_NODE_ID, value: { path: 'AGENTS.md', text: TEXT } },
      });
      const { snapshots } = await galaxyOfSally.queryCurrent(files);
      assert.deepEqual(snapshots.map((s) => [s.resourceId, s.value]), [[id, { path: 'AGENTS.md', text: TEXT }]], 'what Sally\'s page read');
      assert.equal(snapshots[0]!.meta.recordedClaims.sub, austen.sub, 'who the version names');
    });

    await limb('limb 3 — Sally\'s own write there is refused for want of write', async () => {
      const { validFrom } = (await galaxyOfSally.read('_AgentsFile', id))!.meta;
      for (const ops of [
        { [id]: { op: 'update', typeName: '_AgentsFile', ifUnchangedSince: validFrom, value: { path: 'AGENTS.md', text: 'Buy walnuts.' } } },
        { [crypto.randomUUID()]: { op: 'create', typeName: '_AgentsFile', nodeId: AGENTS_FILES_NODE_ID, value: { path: 'more.md', text: 'Buy walnuts.' } } },
      ] as const) {
        const refused = await rejectionOf(galaxyOfSally.transaction(ops), 'Sally\'s write');
        assert.ok(isTransactionRefusedError(refused), `Sally's write must be refused by the host, and it answered ${refused}`);
        assert.deepEqual(Object.values(refused.resources), [{ kind: 'permission-denied', nodeId: AGENTS_FILES_NODE_ID, permission: 'write' }], 'Sally\'s write');
      }
      assert.deepEqual((await galaxyOfSally.queryCurrent(files)).snapshots.map((s) => s.value), [{ path: 'AGENTS.md', text: TEXT }], 'the files after two refusals');
    });

    await limb('limb 4 — a member of the account\'s other app is refused passage', async () => {
      const ask = (driver: Driver): Promise<QueryPage> => driver.client.lmz.callAsync('GALAXY', app,
        driver.client.ctn<Galaxy>().resources.queryCurrent(undefined as never, files)) as Promise<QueryPage>;
      assert.equal((await ask(sally)).snapshots.length, 1, 'the same call from Sally\'s page must be answered, or Kim\'s refusal shows nothing');
      const refused = await rejectionOf(ask(kim), 'Kim\'s query');
      assert.equal(refused.message, `No passage from "${otherDev}" into "${app}"`, 'Kim\'s query');
    });

    await limb('limb 5 — an update of the settings lands, and a create and a delete are refused', async () => {
      const before = await settings();
      await austen.client.resources.transaction({
        [AGENT_SETTINGS_ID]: { op: 'update', typeName: '_AgentSettings', ifUnchangedSince: before.meta.validFrom, value: { tags: ['groceries'], openingLine: 'What are we cooking?' } },
      });
      const after = await settings();
      assert.deepEqual(after.value, { tags: ['groceries'], openingLine: 'What are we cooking?' }, 'the settings after Austen\'s update');
      for (const ops of [
        { [crypto.randomUUID()]: { op: 'create', typeName: '_AgentSettings', nodeId: AGENTS_FILES_NODE_ID, value: {} } },
        { [AGENT_SETTINGS_ID]: { op: 'delete', typeName: '_AgentSettings', ifUnchangedSince: after.meta.validFrom } },
      ] as const) {
        const refused = await rejectionOf(onGalaxy.client.resources.transaction(ops), 'Jennifer\'s op');
        assert.match(String(refused), /^InvalidArgumentError: _AgentSettings is a platform type a Client may only update/, 'Jennifer\'s op');
      }
      assert.equal((await settings()).meta.validFrom, after.meta.validFrom, 'the settings must have no later version');
    });

    await limb('limb 6 — the node comes back with its file and its settings when Jennifer deletes it', async () => {
      const since = (await treeNow())[AGENTS_FILES_NODE_ID]!.meta!.validFrom;
      await onGalaxy.client.orgTree.deleteNode(AGENTS_FILES_NODE_ID);
      const node = (await until(treeNow, (tree) => (tree[AGENTS_FILES_NODE_ID]?.meta?.validFrom ?? since) > since, 'the node to come back'))[AGENTS_FILES_NODE_ID]!;
      assert.equal(node.meta!.recordedClaims.sub, `system:${app}`, 'who wrote it back');
      assert.deepEqual((await galaxyOfSally.queryCurrent(files)).snapshots.map((s) => s.value), [{ path: 'AGENTS.md', text: TEXT }], 'its files');
      assert.deepEqual((await settings()).value, { tags: ['groceries'], openingLine: 'What are we cooking?' }, 'its settings');
    });

    finish();
  } finally {
    for (const driver of drivers) driver.dispose();
  }
}
