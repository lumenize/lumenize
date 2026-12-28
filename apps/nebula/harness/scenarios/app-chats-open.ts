/**
 * **A page opens a chat, and a chat is an orgTree node that grants the people in it — on a running
 * Star, with real people.**
 *
 * Every chat of an app sits beneath the one `chats` node of its Star, where the app's agent holds
 * `admin` and nobody else holds anything. Jennifer administers an app of the scenario's own, and
 * Sally and Sam are members of its `.dev` Star, each with a page open.
 *
 *  1. **`chats` is there before anyone opens a chat,** beneath the root, granting the agent alone.
 *  2. **Sally opens her own chat and posts, and then the chat of herself and Sam, which is another
 *     orgTree node.** It is labelled `Chat`, grants the two of them `write` with a `profileId` each,
 *     and is in the tree Sam's page holds. The Star's log line for it carries Sally's `sub`, since
 *     the node's own record names the agent. *Reds if the claims are read inside the agent's block.*
 *  3. **Sally posts there with a file, and Sam's page gets its bytes.** His call for the file in her
 *     own chat is refused. *Reds if a platform type's fields hold no file.*
 *  4. **Sam's query for the posts of Sally's own chat is refused, naming that chat's node, and so is
 *     his query at `chats`.** *Reds if `chats` itself grants the people `write`.*
 *  5. **Nobody changes or deletes Sally's post, Sally and Jennifer included, and nobody creates a
 *     `_ChatRound`.** *Reds if the type's list gains `update`.*
 *  6. **`open` is refused for `anyone`, for the app's agent and for the Star's own principal,** and
 *     makes no node. *The last two red if who is named goes unchecked; the tree refuses `anyone`.*
 *  7. **The agent's grant and the `chats` node come back at the next `open`,** after Jennifer revokes
 *     the one and then deletes the other.
 *  8. **A wipe leaves `chats` and its grant, and no chat.** *Reds if the Star's `onStart` writes it.*
 *  9. **Sally and Sam open their chat at the same moment, before it exists, and are answered one
 *     node.** *Reds if anything is awaited between the look for a chat and its creation.*
 *  10. **Sally signs in from the login page, and is taken straight into the app.** This one has a
 *     build, so its host answers Home's question with a yes; `home-asks-the-app` holds the other
 *     answers. *Reds if the host lets nobody read its answer, or if Home takes a 200 for a no.*
 *
 * `needsContainer = true` — a Star stores a post only once it runs an ontology version, so the app
 * is built once. It claims an app of its own, since a leased app's reset leaves members behind.
 */
import assert from 'node:assert/strict';
import { uniqueTestEmail } from '@lumenize/email-test/client';
import { APP_CHATS_NODE_ID, ROOT_NODE_ID, type OrgNodes } from '@lumenize/resources/client';
import type { Galaxy } from '@lumenize/nebula';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar, treeOf } from '../lib/harness';
import { bootStudioVite, instrumentedPage, launchChromium, signInByLetter } from '../lib/browser';
import { joinByEmail } from '../lib/join-by-email';
import { limbs } from '../lib/limbs';
import { servedOntologyVersion } from '../lib/own-app';
import { rejectionOf } from '../lib/rejection-of';
import { waitForDebugLines, type DebugLine } from '../lib/stdio';
import { testSlug } from '../lib/test-scopes';
import { until } from '../lib/until';
import { provisionAndLogin, refreshAccessToken } from '../../test/lib/email-login';

export const needsContainer = true;
export const bootVars = { DEBUG: 'nebula.Star.chats' };

type Refusal = Error & { nodeId?: string };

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
  const app = `${testSlug('chats')}.groceries`;
  const dev = `${app}.dev`;
  const agent = `agent:${app}`;

  try {
    const { session } = await provisionAndLogin({ baseUrl: origin, scope: app, email: uniqueTestEmail(), testToken, nickname: 'Jennifer' });
    const studio = await open({ scope: app, session: await refreshAccessToken(origin, session, app) });
    await studio.client.lmz.callAsync('GALAXY', app, studio.client.ctn<Galaxy>().buildNow(), { timeoutMs: 240_000 });
    const ontologyVersion = await servedOntologyVersion(stack, dev);
    assert.ok(ontologyVersion, 'the .dev page should carry the version the build landed');

    const jennifer = await open({ scope: dev, ontologyVersion, session: await refreshAccessToken(origin, session, dev) });
    const invite = (email: string) => jennifer.client.invite(dev, [{ email }]);
    let samsTree: OrgNodes = {};
    let sallysEmail = '';
    const inviteSally = (email: string) => { sallysEmail = email; return invite(email); };
    const sally = await open({ scope: dev, ontologyVersion, session: await joinByEmail(stack, testToken, dev, 'Sally', inviteSally) });
    const sam = await open({
      scope: dev, ontologyVersion, session: await joinByEmail(stack, testToken, dev, 'Sam', invite), onTree: (tree) => { samsTree = tree; },
    });
    const treeNow = (): Promise<OrgNodes> => treeOf(jennifer.client, 'STAR', dev);
    const chatsIn = (tree: OrgNodes) => Object.keys(tree).filter((id) => tree[id]!.value.parents.includes(APP_CHATS_NODE_ID)).sort();
    const agentsGrant = { [agent]: { permission: 'admin', profileId: agent } };

    /** Post `content` with a text file in `nodeId`, and answer what a reader of the file names. */
    const postWithFile = async (nodeId: string, content: string, text: string) => {
      const file = await sally.client.resources.files.upload(new File([text], 'list.txt', { type: 'text/plain' }), { nodeId });
      const id = crypto.randomUUID();
      await sally.client.resources.transaction({ [id]: { op: 'create', typeName: '_ChatMessage', nodeId, value: { content, attachments: [file] } } });
      const stored = await sally.client.resources.read('_ChatMessage', id);
      assert.ok(stored, `the post '${content}' should be readable by the person who wrote it`);
      return { file, version: { id, validFrom: stored.meta.validFrom } };
    };

    await limb('limb 1 — chats is beneath the root before anyone opens a chat, and grants the agent alone', async () => {
      const node = (await treeNow())[APP_CHATS_NODE_ID];
      assert.deepEqual(node?.value, { slug: 'chats', label: 'Chats', parents: [ROOT_NODE_ID], grants: agentsGrant }, 'the chats node');
      assert.deepEqual(chatsIn(await treeNow()), [], 'the chats before anyone opened one');
    });

    let own = '';
    let pair = '';
    let ownPost: Awaited<ReturnType<typeof postWithFile>> | undefined;
    await limb('limb 2 — Sally opens her own chat, and then the chat of herself and Sam, which is another node', async () => {
      own = await sally.client.chats.open([]);
      ownPost = await postWithFile(own, 'what is on my list?', 'a word for Sally alone');
      pair = await sally.client.chats.open([sam.sub]);
      assert.notEqual(pair, own, 'the chat of two people must be another node than one person\'s own');
      assert.equal(await sally.client.chats.open([sam.sub]), pair, 'opening it again must answer the same node');
      const { grants, label } = (await treeNow())[pair]!.value;
      assert.equal(label, 'Chat', 'the label of a chat nobody has named');
      assert.deepEqual(grants, {
        [sally.sub]: { permission: 'write', profileId: sally.client.claims.profileId },
        [sam.sub]: { permission: 'write', profileId: sam.client.claims.profileId },
      }, 'who the chat of two grants');
      await until(() => samsTree, (tree) => pair in tree, 'Sam\'s page to hold the chat in its tree');
      // By its namespace too. A deployed target logs them all, and the plane's lines also name a node.
      const saysOpened = (l: DebugLine) => l.namespace === 'nebula.Star.chats' && l.data.nodeId === pair;
      const lines = await waitForDebugLines(stack, (all) => all.some(saysOpened), 'the Star\'s line for the chat of two');
      const line = lines.find(saysOpened)!;
      assert.equal(line.data.recordedClaims?.sub, sally.sub, 'the line must name who asked');
      assert.deepEqual([...line.data.people].sort(), [sally.sub, sam.sub].sort(), 'the line must name who the node grants');
    });

    await limb('limb 3 — Sam\'s page gets the bytes of a file Sally posts there, and not of the one in her own chat', async () => {
      const shared = await postWithFile(pair, 'here is the list', 'bananas and milk');
      const address = await sam.client.resources.files.url(shared.version, shared.file);
      assert.equal(await (await fetch(address)).text(), 'bananas and milk', 'the bytes Sam\'s page got');
      URL.revokeObjectURL(address);
      const refused = await rejectionOf<Refusal>(sam.client.resources.files.url(ownPost!.version, ownPost!.file), 'Sam\'s call for the file in Sally\'s own chat');
      assert.deepEqual([refused.name, refused.nodeId], ['PermissionDeniedError', own], 'the refusal of the file');
    });

    await limb('limb 4 — Sam\'s query at Sally\'s own chat is refused, and so is his query at chats', async () => {
      const posts = (nodeId: string) => ({ typeName: '_ChatMessage', nodeId, filter: {} });
      const read = await sam.client.resources.queryCurrent(posts(pair));
      assert.equal(read.snapshots.length, 1, 'Sam must read the chat he is in, or a refusal below shows nothing');
      for (const nodeId of [own, APP_CHATS_NODE_ID]) {
        const refused = await rejectionOf<Refusal>(sam.client.resources.queryCurrent(posts(nodeId)), `Sam's query at ${nodeId}`);
        assert.deepEqual([refused.name, refused.nodeId], ['PermissionDeniedError', nodeId], 'the refusal of Sam\'s query');
      }
    });

    await limb('limb 5 — nobody changes or deletes Sally\'s post, and nobody creates a round', async () => {
      const { id, validFrom } = ownPost!.version;
      for (const [who, { client }] of Object.entries({ sally, sam, jennifer })) {
        const change = { op: 'update', typeName: '_ChatMessage', ifUnchangedSince: validFrom, value: { content: 'not what I said' } } as const;
        for (const op of [change, { op: 'delete', typeName: '_ChatMessage', ifUnchangedSince: validFrom } as const]) {
          const refused = await rejectionOf(client.resources.transaction({ [id]: op }), `${who}'s ${op.op}`);
          assert.match(String(refused), /^InvalidArgumentError: _ChatMessage is a platform type a Client may only create/, `${who}'s ${op.op}`);
        }
        const round = { op: 'create', typeName: '_ChatRound', nodeId: pair, value: { message: id, index: 0, text: '', calls: [] } } as const;
        const refused = await rejectionOf(client.resources.transaction({ [crypto.randomUUID()]: round }), `${who}'s round`);
        assert.match(String(refused), /^InvalidArgumentError: _ChatRound is a platform type, which only the platform writes/, `${who}'s round`);
      }
      const after = await sally.client.resources.read('_ChatMessage', id);
      assert.equal((after?.value as { content?: string }).content, 'what is on my list?', 'the post after every refusal');
      assert.equal(after?.meta.validFrom, validFrom, 'the post must have no later version');
    });

    await limb('limb 6 — open is refused for a sub that is no person\'s, and makes no node', async () => {
      const before = chatsIn(await treeNow());
      for (const named of ['anyone', agent, `system:${dev}`]) {
        const refused = await rejectionOf(sally.client.chats.open([named]), `open([${named}])`);
        assert.match(String(refused), /^InvalidArgumentError: A chat holds people alone/, `open([${named}])`);
      }
      assert.deepEqual(chatsIn(await treeNow()), before, 'the chats after three refusals');
    });

    await limb('limb 7 — the agent\'s grant and the chats node come back at the next open', async () => {
      await jennifer.client.orgTree.revokePermission(APP_CHATS_NODE_ID, agent);
      assert.deepEqual((await treeNow())[APP_CHATS_NODE_ID]?.value.grants, {}, 'Jennifer\'s revoke must land first');
      assert.equal(await sally.client.chats.open([]), own, 'Sally\'s own chat after the revoke');
      assert.deepEqual((await treeNow())[APP_CHATS_NODE_ID]?.value.grants, agentsGrant, 'the grant written back');
      await jennifer.client.orgTree.deleteNode(APP_CHATS_NODE_ID);
      assert.equal((await treeNow())[APP_CHATS_NODE_ID], undefined, 'Jennifer\'s deletion must land first');
      assert.equal(await sally.client.chats.open([]), own, 'Sally\'s own chat after the deletion');
      assert.deepEqual((await treeNow())[APP_CHATS_NODE_ID]?.value.grants, agentsGrant, 'the node written back');
    });

    await limb('limb 8 — a wipe leaves chats and its grant, and no chat', async () => {
      await jennifer.client.resources.resetDevData();
      const tree = await treeNow();
      assert.deepEqual(tree[APP_CHATS_NODE_ID]?.value.grants, agentsGrant, 'the grant on chats after the wipe');
      assert.deepEqual(chatsIn(tree), [], 'the chats after the wipe');
    });

    await limb('limb 9 — two pages that open one chat at the same moment are answered one node', async () => {
      // A call each first, so neither page is still catching up from the wipe and the two below overlap.
      const alone = await Promise.all([sally.client.chats.open([]), sam.client.chats.open([])]);
      const [first, second] = await Promise.all([sally.client.chats.open([sam.sub]), sam.client.chats.open([sally.sub])]);
      assert.equal(first, second, 'the ids the two pages were answered');
      assert.deepEqual(chatsIn(await treeNow()), [...alone, first].sort(), 'the chats in the tree');
    });

    await limb('limb 10 — Sally signed in from the login page, and was taken straight into the app', async () => {
      const browser = await launchChromium();
      const vite = await bootStudioVite(stack.baseUrl);
      try {
        const { page } = await instrumentedPage(browser);
        await signInByLetter(page, vite.viteBaseUrl, { email: sallysEmail, testToken });
        await page.waitForURL(`${vite.scopeUrl(dev)}/`, { timeout: 60_000 })
          .catch(() => assert.fail(`Sally must land in the app, is at ${page.url()}`));
        assert.equal(await page.locator('#app').count(), 1, 'the page she lands on must be the app');
      } finally {
        await browser.close();
        await vite.close();
      }
    });
    finish();
  } finally {
    for (const driver of drivers.reverse()) driver.dispose();
  }
}
