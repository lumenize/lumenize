/**
 * A Galaxy builds its own tree: the `chat` node with `messages` and `rounds` beneath it, the node
 * that holds what the app's own agent is told, and the agent's `write` at `chat`. An admin can revoke
 * that grant, and the Galaxy has its plane put it back.
 *
 * The agent, `agent:lumenize`, holds no membership anywhere, so its `write` on the `chat` node is
 * the only thing that lets it read the thread, post and store its rounds (ADR-025). Nobody's
 * request creates the nodes or the grant: the Galaxy creates them at its start, as its own system
 * principal, which holds dominion over the app and no grant. Nothing in a tree is closed to an
 * admin, so the app's owner can revoke the agent's grant or delete the `chat` node itself. The plane puts
 * either right at the Galaxy's next start and in the step that stores a post, and a deleted `chat` in
 * the step that hears of the delete.
 *
 * Every limb reads what the running stack answers a real person. The app is this run's own, since
 * the scenario revokes a grant every other scenario's chat relies on: a real signup founds its
 * universe and its app, a claim adds a tenant Star, and the collaborator's grants come from the real node
 * invite, so nothing here is built for an assertion to be wrong about.
 *
 *  1. **A new Galaxy has its tree, and a Star's holds only a root, its about node and its chats
 *     node.** `chat` hangs under the root, `messages` and `rounds` under `chat`, and `agents-files`
 *     under `messages`, where anyone reads. The agent holds `write` at `chat` and nothing at the
 *     root, and no grant names a system principal. The Galaxy's own principal wrote the `chat`
 *     node, the agent's grant with it, and the Galaxy logged no failed setup step. The owner's page asks `client.orgTree.checkPermission` for the agent's `write` at `chat`, and
 *     it resolves true. Mutations: drop a create from the Galaxy's start, and its node is
 *     missing; create `messages` under the root, and its edge is missing; write a grant for the
 *     system principal, and one shows; build a Star's tree as the Galaxy's, and `.dev` shows a
 *     chat node.
 *  2. **One invite brings both of a collaborator's grants, and one mail.** Mutation: write only
 *     an invite's first grant, and the `read` at `chat` is missing.
 *  3. **Only an admin can change the agent's grant.** The collaborator's revoke and their lowering
 *     of it are each refused for want of `admin` at `chat`, and the grant stays. So is their own
 *     invite naming `chat`, once they are `admin` at `messages`. Their own grants are then revoked,
 *     at `messages` and then at `chat`. Mutations: drop the permission check from
 *     `revokePermission`, and the collaborator's revoke lands; check `admin` at an invite's first
 *     node only, and their invite lands.
 *  4. **An admin's revoke lands.** The owner revokes the agent's grant and the tree shows none,
 *     and the page's `checkPermission` for it resolves false once the push arrives. Mutations:
 *     refuse a revoke of the agent's grant, as the tree once did, and the call throws; answer
 *     `checkPermission` from a tree the page read once, and it stays true.
 *  5. **The Galaxy's next start restores it, and nobody has posted.** With nothing to do, the Galaxy
 *     leaves memory, and the owner's next read starts it again. The grant is back, and the plane
 *     logged one restore, naming the Galaxy's system principal. Mutation: drop the restore from the
 *     Galaxy's start, and the grant stays revoked.
 *  6. **The owner's next post restores it.** Revoked again, the grant is back with one snapshot of
 *     `chat`, written by the system principal, and the tree pushed to the owner's open tab shows it.
 *     A turn then starts on the post, which it does only for a post the agent read as waiting, and the
 *     post gets its reply with no second post. Mutations: drop the restore that a post brings, and the
 *     grant never comes back; restore after the agent reads the thread, and no turn starts on the post.
 *  7. **A post leaves a higher grant as it stands.** The owner raises the agent to `admin` at
 *     `chat` and posts, and once a turn has started on the post, the agent still holds `admin`.
 *     Mutation: drop the check before the restore, and the agent's `admin` becomes `write`.
 *  8. **`chat` deleted while a turn runs is back at once.** The owner deletes it once the agent has begun
 *     on a post, and nobody posts again. The node is back with the agent's grant and the
 *     collaborator's, who still reads the thread, and the turn replies, after the delete. Mutation:
 *     leave `chat` out of what the Galaxy brings back as it hears of a delete, and it stays deleted.
 *  9. **`ensureNode` resolves with the node as it stands.** In the tenant Star the owner's first
 *     call creates the node, its repeat finds it, and the same call after a rename finds the node
 *     renamed and leaves it so; a create under a slug a sibling holds is refused as
 *     `SlugTakenError`. Mutations: write the asked slug over a node that exists, and the rename case
 *     reds; throw a plain error for a taken slug, and its name reds.
 */
import assert from 'node:assert/strict';
import { uniqueTestEmail, waitForEmail } from '@lumenize/email-test/client';
import { NEBULA_SUB } from '@lumenize/mesh/client';
import { ABOUT_NODE_ID, ANYONE, APP_CHATS_NODE_ID, postsOf, ROOT_NODE_ID } from '@lumenize/resources/client';
import type { NodeInviteAck, OrgNodes } from '@lumenize/resources';
import { AGENTS_FILES_NODE_ID, CHAT_MESSAGE_ONTOLOGY_VERSION, CHAT_NODE_ID, MESSAGES_NODE_ID, ROUNDS_NODE_ID, COLLABORATOR_GRANTS } from '@lumenize/nebula/client';
import type { Galaxy, Star } from '@lumenize/nebula';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar } from '../lib/harness';
import { waitForReply } from '../lib/replies';
import { debugLines, newestLogged, settleForAbsence, waitForDebugLines, type DebugLine } from '../lib/stdio';
import { testSlug } from '../lib/test-scopes';
import { until } from '../lib/until';
import { provisionAndLogin, refreshAccessToken, consumeLink, setCookieHeaders, refreshTokenForScope } from '../../test/lib/email-login';

/** Auth, the orgTree and a few posts, never a build, so the boot skips Docker. */
export const needsContainer = false;

/** What a refused call rejected with, or a failure if it was allowed. */
async function refusal(call: Promise<unknown>, what: string): Promise<Error> {
  const outcome = await call.then(() => undefined, (error: Error) => error);
  assert.ok(outcome, `${what} must be refused, and it landed`);
  return outcome;
}

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const origin = stack.baseUrl.replace(/\/$/, '');
  const galaxy = `${testSlug('tree')}.app`;
  const dev = `${galaxy}.dev`;
  const tenant = `${galaxy}.tenant`;

  // One real signup founds the universe, its app and the tenant Star. The owner's token for each
  // page comes from that page's own refresh.
  const login = await provisionAndLogin({ baseUrl: origin, scope: tenant, testToken });
  const drivers: Driver[] = [];
  const on = async (scope: string, onTree?: (tree: OrgNodes) => void): Promise<Driver> => {
    const session = await refreshAccessToken(origin, login.session, scope);
    const driver = await connectDriver(stack, { scope, session, ...(onTree ? { onTree } : {}) });
    drivers.push(driver);
    return driver;
  };
  /** This Galaxy's lines in the stack's logs. Its plane names it `instanceName`. */
  const ours = (all: DebugLine[], namespace: string, message: string): DebugLine[] =>
    all.filter((line) => line.namespace === namespace && line.message === message && (line.data.name ?? line.data.instanceName) === galaxy);
  /** Each restore of the agent's grant the plane logged, and each start of the Galaxy. */
  const restoresIn = (all: DebugLine[]) => ours(all, 'nebula.Resources.tree', 'a grant the host names was restored');
  const startsIn = (all: DebugLine[]) => ours(all, 'nebula.Galaxy.onStart', 'started');
  /** Lines are told apart by when they were logged, since a deployed capture can deliver one twice. */
  const since = (lines: DebugLine[], barrier: DebugLine | undefined) => lines.filter((line) => barrier === undefined || line.at > barrier.at);
  const timesOf = (lines: DebugLine[]) => new Set(lines.map((line) => line.at)).size;

  let owner: Driver | undefined;
  try {
    // Every tree the Galaxy pushes the owner's tab, in the order they arrived.
    const pushed: OrgNodes[] = [];
    owner = await on(galaxy, (tree) => { pushed.push(tree); });
    const agentTierIn = (tree: OrgNodes) => tree[CHAT_NODE_ID]?.value.grants[NEBULA_SUB]?.permission;
    const galaxyTree = (): Promise<OrgNodes> => owner!.client.lmz.callAsync('GALAXY', galaxy,
      owner!.client.ctn<Galaxy>().resources.orgTree().getState());
    const agentTier = async () => agentTierIn(await galaxyTree());
    /** Every snapshot of `chat`, oldest first. */
    const chatSnapshots = async () => (await owner!.client.resources.querySnapshots({ typeName: '_OrgNode', nodeId: ROOT_NODE_ID, filter: { resourceId: CHAT_NODE_ID } })).snapshots
      .map(({ meta }) => meta).sort((a, b) => a.validFrom.localeCompare(b.validFrom));

    // ── LIMB 1: the Galaxy's tree has `chat`, its children and the agent's grant; a Star's has neither ──
    {
      const tree = await galaxyTree();
      assert.equal(tree[CHAT_NODE_ID]?.value.slug, 'chat', 'the Galaxy\'s tree must hold its chat node');
      assert.ok((tree[CHAT_NODE_ID]?.value.parents.includes(ROOT_NODE_ID) ?? false), 'the chat node must hang under the root');
      for (const [child, slug, parent] of [
        [MESSAGES_NODE_ID, 'messages', CHAT_NODE_ID], [ROUNDS_NODE_ID, 'rounds', CHAT_NODE_ID], [AGENTS_FILES_NODE_ID, 'agents-files', MESSAGES_NODE_ID],
      ] as const) {
        assert.equal(tree[child]?.value.slug, slug, `the Galaxy's tree must hold its ${slug} node`);
        assert.deepEqual(tree[child]?.value.parents, [parent], `the ${slug} node must hang under the node named for it, and no other`);
      }
      assert.deepEqual(tree[AGENTS_FILES_NODE_ID]!.value.grants, { [ANYONE]: { permission: 'read' } }, 'anyone reads what the app\'s agent is told, and nobody is granted more');
      assert.equal(agentTierIn(tree), 'write', 'the agent must hold write on chat');
      assert.equal(tree[ROOT_NODE_ID]?.value.grants[NEBULA_SUB], undefined, 'the agent holds nothing on the root');
      const grantees = Object.values(tree).flatMap((node) => Object.keys(node.value.grants));
      assert.deepEqual(grantees.filter((sub) => sub.startsWith('system:')), [], 'the Galaxy\'s own principal holds no grant: it acts through dominion');

      for (const star of [dev, tenant]) {
        const atStar = await on(star);
        const starTree = await atStar.client.lmz.callAsync('STAR', star,
          atStar.client.ctn<Star>().resources.orgTree().getState());
        assert.deepEqual(Object.keys(starTree).sort(), [ROOT_NODE_ID, ABOUT_NODE_ID, APP_CHATS_NODE_ID].sort(), `${star}'s tree must hold only its root, its about node and its chats node`);
        assert.deepEqual(starTree[ROOT_NODE_ID]!.value.grants, {}, `${star}'s root must hold no grant`);
        assert.deepEqual(starTree[ABOUT_NODE_ID]!.value.grants, { [ANYONE]: { permission: 'read' } }, `${star}'s about node must hold anyone's read alone`);
        assert.deepEqual(starTree[APP_CHATS_NODE_ID]!.value.grants, { [`agent:${galaxy}`]: { permission: 'admin', profileId: `agent:${galaxy}` } }, `${star}'s chats node must hold the agent's admin alone`);
      }

      // The plane writes the first grant with the node, and logs nothing for it, so the node says who wrote it.
      assert.deepEqual((await chatSnapshots()).map(({ recordedClaims }) => recordedClaims.sub), [`system:${galaxy}`], 'the Galaxy\'s system principal must have written chat, once');
      // The Galaxy started before this read, so a failed step is logged by now. The line of the start
      // itself is the barrier: the absence is read only once it has arrived.
      await waitForDebugLines(stack, (lines) => startsIn(lines).length > 0, 'the Galaxy\'s first start');
      await settleForAbsence();
      for (const failed of ['tree setup failed', 'tree restore failed']) {
        assert.deepEqual(ours(debugLines(stack.logs()), 'nebula.Galaxy.onStart', failed), [], 'the Galaxy\'s start must log no failed step');
      }
      assert.equal(await owner.client.orgTree.checkPermission(CHAT_NODE_ID, 'write', NEBULA_SUB), true,
        'the owner\'s page must find the agent\'s write at chat');
      console.error('  ✓ limb 1 — the Galaxy built chat over messages and rounds, with the agent\'s write and no grant of its own; .dev and a tenant Star have only a root, an about node anyone reads and a chats node of the app\'s agent\'s');
    }

    // ── LIMB 2: one invite brings both grants, and one mail ───────────────────────────────────
    const collaboratorEmail = uniqueTestEmail();
    const waiter = waitForEmail({ testToken, instance: galaxy, to: collaboratorEmail, timeout: 60_000 });
    let collaborator: Driver;
    try {
      const ack = await owner.client.lmz.callAsync('GALAXY', galaxy,
        owner.client.ctn<Galaxy>().resources.invite(CHAT_MESSAGE_ONTOLOGY_VERSION, [{ email: collaboratorEmail, grants: COLLABORATOR_GRANTS }])) as NodeInviteAck;
      assert.deepEqual(ack, { accepted: 1, errors: [] }, `invite ack: ${JSON.stringify(ack)}`);
      const mail = await waiter.emailPromise;
      const href = /href="([^"]*\/auth\/magic-link\?token=[^"]*)"/.exec(mail.html ?? '')?.[1];
      assert.ok(href, 'the invite email carried no accept link');
      const clicked = await consumeLink(href!.replace(/&amp;/g, '&'), fetch, { nickname: 'Collaborator' });
      const refreshToken = refreshTokenForScope(setCookieHeaders(clicked), galaxy);
      assert.ok(refreshToken, `acceptance set no cookie for the app (${clicked.status})`);
      const session = await refreshAccessToken(origin, { refreshToken: refreshToken!, authScope: galaxy }, galaxy, fetch);
      collaborator = await connectDriver(stack, { scope: galaxy, session, ontologyVersion: CHAT_MESSAGE_ONTOLOGY_VERSION });
      drivers.push(collaborator);
      // Two grants, one mail: Resend reports each send it made to this address under an id of
      // its own, and by now both grants are written, so a second send would have been made.
      // Resend's webhook can run most of a minute behind the send (37 s on 2026-12-03), so the
      // count waits for its first report, then settles for a second send's.
      await until(galaxyTree, (tree) => Object.hasOwn(tree[CHAT_NODE_ID]?.value.grants ?? {}, session.sub) === true, 'the collaborator\'s read at chat');
      await until(() => waiter.deliveryEvents, (events) => events.length > 0, 'Resend\'s report of the invite\'s send', 120_000);
      await new Promise((resolve) => setTimeout(resolve, 3_000));
      const sends = new Set(waiter.deliveryEvents.map((event) => event.emailId));
      assert.equal(sends.size, 1, `one invite must send one mail, and Resend reports ${sends.size} sends to this address`);
    } finally {
      waiter.cleanup();
    }
    const collaboratorSub = collaborator.client.claims.sub;
    {
      const granted = await galaxyTree();
      assert.equal(granted[MESSAGES_NODE_ID]?.value.grants[collaboratorSub]?.permission, 'write', 'the invite must grant write at messages');
      assert.equal(granted[CHAT_NODE_ID]?.value.grants[collaboratorSub]?.permission, 'read', 'the invite must grant read at chat, which it names');
      console.error('  ✓ limb 2 — one invite brought the collaborator write at messages and read at chat, with one mail');
    }

    // ── LIMB 3: only an admin can change the agent's grant ────────────────────────────────────
    {
      const adminAtChat = `admin permission required on node ${CHAT_NODE_ID}`;
      for (const [what, call] of [
        ['the collaborator\'s revoke of the agent\'s grant', collaborator.client.orgTree.revokePermission(CHAT_NODE_ID, NEBULA_SUB)],
        ['the collaborator\'s lowering of the agent\'s grant', collaborator.client.orgTree.setPermission(CHAT_NODE_ID, NEBULA_SUB, 'read')],
      ] as const) {
        const error = await refusal(call, what);
        assert.equal(error.name, 'PermissionDeniedError', `${what} was refused as ${error.name}: ${error.message}`);
        assert.equal(error.message, adminAtChat);
      }
      assert.equal(await agentTier(), 'write', 'the agent\'s grant must stand after a member\'s refused changes');

      // The door asks `admin` at every node an invite names. The owner makes the collaborator
      // `admin` at `messages`, and their own invite naming `chat` too is refused there.
      await owner.client.orgTree.setPermission(MESSAGES_NODE_ID, collaboratorSub, 'admin');
      const refused = await refusal(collaborator.client.lmz.callAsync('GALAXY', galaxy,
        collaborator.client.ctn<Galaxy>().resources.invite(CHAT_MESSAGE_ONTOLOGY_VERSION, [{ email: uniqueTestEmail(), grants: COLLABORATOR_GRANTS }])),
        'an invite naming a node its inviter does not administer');
      assert.equal(refused.name, 'PermissionDeniedError', `the invite was refused as ${refused.name}: ${refused.message}`);
      assert.equal(refused.message, adminAtChat);

      // A revoke at `messages` takes posting away and leaves the reading, which a revoke at `chat` ends.
      await owner.client.orgTree.revokePermission(MESSAGES_NODE_ID, collaboratorSub);
      const afterMessages = await galaxyTree();
      assert.equal(afterMessages[MESSAGES_NODE_ID]?.value.grants[collaboratorSub], undefined, 'a collaborator\'s grant on messages must be revocable');
      assert.equal(afterMessages[CHAT_NODE_ID]?.value.grants[collaboratorSub]?.permission, 'read', 'a revoke at messages must leave the read at chat');
      await owner.client.orgTree.revokePermission(CHAT_NODE_ID, collaboratorSub);
      assert.equal((await galaxyTree())[CHAT_NODE_ID]?.value.grants[collaboratorSub], undefined, 'a collaborator\'s read at chat must be revocable');
      console.error('  ✓ limb 3 — a member\'s changes to the agent\'s grant and their invite past their own nodes were refused, and the owner revoked both of their grants');
    }

    // ── LIMB 4: an admin's revoke lands ───────────────────────────────────────────────────────
    /** Revoke the agent's grant, and wait until the owner's own page has heard of it. */
    const revoke = async () => {
      const pushedBefore = pushed.length;
      await owner!.client.orgTree.revokePermission(CHAT_NODE_ID, NEBULA_SUB);
      assert.equal(await agentTier(), undefined, 'the owner\'s revoke of the agent\'s grant must land');
      await until(() => pushed.slice(pushedBefore), (trees) => trees.some((tree) => agentTierIn(tree) === undefined),
        'a pushed tree without the agent\'s grant');
      await until(() => owner!.client.orgTree.checkPermission(CHAT_NODE_ID, 'write', NEBULA_SUB), (held) => held === false,
        'the owner\'s page answering that the agent holds no write at chat');
    };
    {
      await revoke();
      console.error('  ✓ limb 4 — the owner revoked the agent\'s grant, and the tree and the page\'s checkPermission show none');
    }

    // ── LIMB 5: the Galaxy's next start restores it ──────────────────────────────────────────
    {
      // A deployed capture brings lines late, and out of the order they were logged in.
      await settleForAbsence();
      const started = newestLogged(startsIn(debugLines(stack.logs())));
      const restored = newestLogged(restoresIn(debugLines(stack.logs())));
      // Cloudflare drops an object with nothing to do from memory after some seconds, its sockets held.
      // Each read wakes it, so each wait is longer than the last.
      let again: DebugLine[] = [];
      for (const idleMs of [15_000, 30_000, 60_000, 120_000]) {
        await new Promise((resolve) => setTimeout(resolve, idleMs));
        await galaxyTree();
        await settleForAbsence();
        again = since(startsIn(debugLines(stack.logs())), started);
        if (again.length > 0) break;
      }
      assert.ok(again.length > 0, 'INCONCLUSIVE: the Galaxy never left memory, so it did not start again');
      assert.equal(await agentTier(), 'write', 'the Galaxy\'s start must put the agent\'s write at chat back, with nobody posting');
      const records = since(await waitForDebugLines(stack, (lines) => since(restoresIn(lines), restored).length > 0, 'the restore\'s record').then(restoresIn), restored);
      assert.equal(timesOf(records), 1, 'one start must restore the grant once');
      assert.deepEqual([records[0]!.data.recordedClaims?.sub, records[0]!.data.grantee, records[0]!.data.permission], [`system:${galaxy}`, NEBULA_SUB, 'write']);
      console.error('  ✓ limb 5 — the Galaxy left memory and started again, and the agent\'s grant was back with nobody posting');
    }

    // A subscription to the thread, from which each reply is read.
    using thread = owner.client.resources.subscribeCurrent(postsOf(MESSAGES_NODE_ID));
    await thread;
    const say = async (content: string): Promise<string> => {
      const post = crypto.randomUUID();
      await owner!.client.resources.transaction({ [post]: { op: 'create', typeName: '_ChatMessage', nodeId: MESSAGES_NODE_ID, value: { content } } });
      return post;
    };

    // ── LIMB 6: the owner's next post restores it ─────────────────────────────────────────────
    {
      await revoke();
      const before = await chatSnapshots();
      const pushedAtPost = pushed.length;
      const post = await say('Are you there? Change no code.');
      // The restore runs as the Galaxy's system principal, so its tree leaves on a chain with no
      // claims, and the owner's open tab still hears it.
      await until(() => pushed.slice(pushedAtPost), (trees) => trees.some((tree) => agentTierIn(tree) === 'write'),
        'a pushed tree with the agent\'s write at chat back');
      assert.equal(await agentTier(), 'write', 'the agent\'s write at chat must be back in the tree');
      assert.deepEqual((await chatSnapshots()).slice(before.length).map(({ recordedClaims }) => recordedClaims.sub), [`system:${galaxy}`],
        'one post must restore the grant once, as the Galaxy\'s system principal');
      // The agent reads the thread only after the restore, so it finds the post waiting, and a turn
      // starts on it. A read made before the restore finds the thread closed to the agent, and none does.
      await waitForDebugLines(stack, (lines) => lines.some((line) => line.namespace === 'nebula.Galaxy.turn' && line.message === 'turn started' && line.data.posts?.includes(post)),
        'the start of the turn on the post, which the agent read as waiting');
      await waitForReply(owner, thread, post, 180_000);
      console.error('  ✓ limb 6 — the owner\'s next post brought the agent\'s grant back, as the Galaxy\'s system principal, before the agent read the thread, and got its reply');
    }

    // ── LIMB 7: a post leaves a higher grant as it stands ────────────────────────────────────
    {
      await owner.client.orgTree.setPermission(CHAT_NODE_ID, NEBULA_SUB, 'admin');
      assert.equal(await agentTier(), 'admin', 'the owner must be able to raise the agent to admin at chat');
      const post = await say('And again? Change no code.');
      // A turn starts on the post only after the restore has run.
      await waitForDebugLines(stack, (lines) => lines.some((line) => line.namespace === 'nebula.Galaxy.turn' && line.message === 'turn started' && line.data.posts?.includes(post)),
        'the start of the turn on the post');
      assert.equal(await agentTier(), 'admin', 'a post must leave the agent\'s admin at chat as it stands');
      await waitForReply(owner, thread, post, 180_000);
      console.error('  ✓ limb 7 — the owner raised the agent to admin at chat, and a post left it so');
    }

    // ── LIMB 8: chat deleted while a turn runs ───────────────────────────────────────────────
    {
      await owner.client.orgTree.setPermission(CHAT_NODE_ID, collaboratorSub, 'read');
      const { value } = (await galaxyTree())[CHAT_NODE_ID]!;
      const before = await chatSnapshots();
      // The first words the page is sent say that the turn is at work. A log line can't be that sign on a
      // deployed target, where a turn's lines arrive when its invocation ends.
      const words: Array<string | undefined> = [];
      const unhook = owner.client.onStreamChunk((_stream, _text, answers) => { words.push(answers); });
      const post = await say('Read src/App.vue and tell me in one sentence what it shows. Change no code.');
      await until(() => words.includes(post), Boolean, 'the first words of the turn on the post', 90_000);
      unhook();
      await owner.client.orgTree.deleteNode(CHAT_NODE_ID);
      const written = (await chatSnapshots()).slice(before.length);
      assert.deepEqual(written.map(({ deleted, recordedClaims }) => [deleted, recordedClaims.sub]), [[true, owner.client.claims.sub], [false, `system:${galaxy}`]],
        'the owner\'s delete must be followed at once by one restore, the Galaxy\'s own');
      assert.deepEqual((await galaxyTree())[CHAT_NODE_ID]?.value, value, 'chat must be back as it stood, its grants included');
      const seen = await collaborator.client.resources.queryCurrent(postsOf(MESSAGES_NODE_ID));
      assert.ok(seen.snapshots.some(({ resourceId }) => resourceId === post), 'the collaborator must still read the thread');
      const reply = await waitForReply(owner, thread, post, 180_000);
      assert.ok(reply.meta.validFrom > written[0]!.validFrom, 'INCONCLUSIVE: the turn had replied before chat was deleted');
      console.error('  ✓ limb 8 — chat, deleted while a turn ran, was back at once with its grants: the collaborator still read the thread, and the turn replied');
    }

    // ── LIMB 9: ensureNode resolves with the node as it stands ───────────────────────────────
    {
      // In the tenant Star, so the nodes sit apart from the chat's.
      const atTenant = await on(tenant);
      const tree = atTenant.client.orgTree;
      const node = crypto.randomUUID();
      const ensure = async () => {
        const { created, node: found } = await tree.ensureNode(node, ROOT_NODE_ID, 'team', 'Team');
        return [created, found.value.slug];
      };
      assert.deepEqual(await ensure(), [true, 'team']);
      assert.deepEqual(await ensure(), [false, 'team'], 'a repeat must find the node there');
      await tree.renameNode(node, 'crew');
      assert.deepEqual(await ensure(), [false, 'crew'], 'a node an admin renamed must stand as renamed');
      const error = await refusal(tree.ensureNode(crypto.randomUUID(), ROOT_NODE_ID, 'crew', 'Crew'), 'a create under a taken slug');
      assert.equal(error.name, 'SlugTakenError', `the create was refused as ${error.name}: ${error.message}`);
      console.error('  ✓ limb 9 — ensureNode created the node, then found it, then found it renamed, and a taken slug was refused by name');
    }
  } finally {
    // Leave the app as the next reader expects it, whatever limb stopped the run.
    await owner?.client.orgTree.setPermission(CHAT_NODE_ID, NEBULA_SUB, 'write').catch(() => { /* the run's own failure is the one to report */ });
    for (const driver of drivers) driver.dispose();
  }
}
