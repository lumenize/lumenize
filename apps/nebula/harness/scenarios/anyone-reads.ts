/**
 * **A grant to `anyone` at a node gives every caller with passage `read` there, and nothing more —
 * on a real Star, to real members.**
 *
 * `anyone` is a grantee, written as a key of a node's `grants` like a `sub`. The scenario runs on
 * the `.dev` Star of an app of its own (`ownApp`), whose seed ontology declares `Item`, and every
 * member joins by a real invite email. The admin creates `open`, which grants `anyone` `read`, a
 * sibling `closed` with no grant, `elsewhere` for Bo, and `inner` beneath `open` for Ann.
 *
 *  1. A grant of `write` or `admin` to `anyone` is refused on both paths, `setPermission` and
 *     `ensureNode`'s starting grants, each matched by message, and Bo cannot write at `open`.
 *  2. Bo, invited to `elsewhere` alone, reads the Item at `open` and is refused the one at `closed`.
 *  3. Bo's subscription to the Item at `open` receives the admin's change to it.
 *  4. Ann, invited at `read` to `inner`, holds her own grant there, though `anyone` already gives
 *     her `read` through `open`.
 *  5. The admin revokes `anyone` at `open`, and writes nothing. The host sends Bo's query at `open`
 *     `deniedNodes`, and Ann still reads the Item at `inner` through her own grant. Bo holds the
 *     list twice: on his page, whose tree the revoke changes, and on a Client of his that holds no
 *     tree, which only the revoke's lookup of the queries `anyone` read can send a message.
 *
 * Each limb keeps its failure under its name, so a red one hides none after it.
 *
 * `needsContainer = true` — a Star serves Items only once a build has compiled the ontology. The
 * pure half, `getEffectivePermission`'s order, is `packages/resources/test/org-ops.test.ts`.
 */
import assert from 'node:assert/strict';
import { Browser } from '@lumenize/testing';
import { waitForEmail, uniqueTestEmail } from '@lumenize/email-test/client';
import { ANYONE, NebulaClient, ROOT_NODE_ID, storedHashOf } from '@lumenize/resources/client';
import { createNebulaClient } from '@lumenize/resources/frontend';
import type { Galaxy, Star } from '@lumenize/nebula';
import type { NodeInviteAck, QueryDescriptor } from '@lumenize/resources';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar, scopeUrlOf } from '../lib/harness';
import { ownApp, servedOntologyVersion } from '../lib/own-app';
import { acceptInviteAndLogin } from '../../test/lib/email-login';
import { pageMomentOf, recordingSocket } from '../lib/socket-stand-in';

export const needsContainer = true;
/** It builds in its own Galaxy, so on a deployed target it leases a kept app (`ownApp`). */
export const needsGalaxy = true;

type Page = ReturnType<typeof createNebulaClient>;

/** Retry an op the Star answers `checking` while its first-touch pull of the ontology lands. */
async function whileInstalling<T>(op: () => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 20; attempt++) {
    let outcome: unknown;
    try { outcome = await op(); } catch (e) { outcome = e; }
    const checking = (outcome as Error)?.name === 'OntologyStaleError' && (outcome as { checking?: boolean }).checking;
    if (!checking) {
      if (outcome instanceof Error) throw outcome;
      return outcome as T;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('the Star never finished installing the ontology');
}

async function until(ms: number, holds: () => boolean): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (holds()) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return holds();
}

const rejection = (run: Promise<unknown>): Promise<string> => run.then(() => 'resolved', (e: Error) => `${e.name}: ${e.message}`);

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const origin = stack.baseUrl.replace(/\/$/, '');
  const app = await ownApp(stack, 'any', testToken);
  const star = app.dev;
  const closers: Array<() => void | Promise<void>> = [];
  const failures: string[] = [];
  const limb = async (name: string, checks: () => Promise<void>) => {
    try {
      await checks();
      console.error(`  ✓ ${name}`);
    } catch (e) {
      failures.push(`${name}: ${(e as Error).message}`);
      console.error(`  ✗ ${name}: ${(e as Error).message}`);
    }
  };
  let admin: Driver | undefined;
  try {
    admin = await connectDriver(stack, { scope: star, session: { accessToken: app.devToken.accessToken, sub: app.devToken.sub } });
    const studio = await connectDriver(stack, { scope: app.galaxy, session: app.studio });
    try {
      await studio.client.lmz.callAsync('GALAXY', app.galaxy, studio.client.ctn<Galaxy>().buildNow(), { timeoutMs: 240_000 });
    } finally {
      studio.dispose();
    }
    const version = await servedOntologyVersion(stack, star);
    assert.ok(version, 'the `.dev` page should carry the version the build landed');

    const [open, closed, elsewhere, inner] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    await admin.client.orgTree.ensureNode(open, ROOT_NODE_ID, 'open', 'Open', [{ sub: ANYONE, permission: 'read' }]);
    await admin.client.orgTree.ensureNode(closed, ROOT_NODE_ID, 'closed', 'Closed');
    await admin.client.orgTree.ensureNode(elsewhere, ROOT_NODE_ID, 'elsewhere', 'Elsewhere');
    await admin.client.orgTree.ensureNode(inner, open, 'inner', 'Inner');
    const [atOpen, atClosed, atInner] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    const created = await whileInstalling(() => admin!.client.lmz.callAsync('STAR', star, admin!.client.ctn<Star>().resources.transaction(version, {
      [atOpen]: { op: 'create', typeName: 'Item', nodeId: open, value: { title: 'for anyone' } },
      [atClosed]: { op: 'create', typeName: 'Item', nodeId: closed, value: { title: 'for nobody' } },
      [atInner]: { op: 'create', typeName: 'Item', nodeId: inner, value: { title: 'for Ann' } },
    })) as Promise<{ ok: boolean }>);
    assert.equal(created.ok, true, `the admin's Items were not created: ${JSON.stringify(created)}`);

    /** Invite a member to one node at one permission, accept from the email, and open their page. */
    const join = async (nodeId: string, permission: 'read' | 'write', frames?: string[]): Promise<{ page: Page; browser: Browser }> => {
      const email = uniqueTestEmail();
      const browser = new Browser();
      const waiter = waitForEmail({ testToken, instance: star, to: email, timeout: 60_000 });
      closers.push(() => waiter.cleanup());
      const ack = await admin!.client.lmz.callAsync(
        'STAR', star, admin!.client.ctn<Star>().resources.invite(version, [{ email, grants: [{ nodeId, permission }] }]),
      ) as NodeInviteAck;
      assert.deepEqual(ack, { accepted: 1, errors: [] }, `node invite ack: ${JSON.stringify(ack)}`);
      const mail = await waiter.emailPromise;
      const href = /href="([^"]*\/auth\/magic-link\?token=[^"]*)"/.exec(mail.html ?? '')?.[1];
      assert.ok(href, 'the invite email carried no magic link');
      await acceptInviteAndLogin({ baseUrl: origin, inviteLink: href.replace(/&amp;/g, '&'), scope: star, fetchImpl: browser.fetch });
      const ctx = browser.context(scopeUrlOf(stack, star));
      const page = createNebulaClient({
        baseUrl: scopeUrlOf(stack, star), platformOrigin: stack.baseUrl, ontologyVersion: version,
        fetch: ctx.fetch, sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
        onShouldRefreshUI: () => {},
        ...(frames ? { WebSocket: recordingSocket(frames) } : {}),
      });
      closers.push(async () => {
        try { await page.dispose(); } catch { /* already disposed */ }
        try { page.client[Symbol.dispose](); } catch { /* already disposed */ }
      });
      await page.ready;
      return { page, browser };
    };
    const boFrames: string[] = [];
    const { page: bo, browser: boBrowser } = await join(elsewhere, 'write', boFrames);
    const { page: ann } = await join(inner, 'read');
    const annSub = (ann.client.claims as { sub: string }).sub;

    // ── LIMB 1 ─────────────────────────────────────────────────────────────────────────────────
    // Mutation: check in `setPermission` alone, and `ensureNode` creates its node with the grant.
    // Mutation: refuse `admin` alone, and the grant of `write` lands and Bo's update passes.
    await limb('limb 1 — write and admin for anyone were refused on both paths, and Bo could not write at open', async () => {
      const refused = /^InvalidArgumentError: A grant to anyone is 'read' alone/;
      for (const permission of ['write', 'admin'] as const) {
        const node = crypto.randomUUID();
        assert.match(await rejection(admin!.client.orgTree.setPermission(open, ANYONE, permission)), refused, `setPermission of ${permission}`);
        assert.match(await rejection(admin!.client.orgTree.ensureNode(node, ROOT_NODE_ID, `wide-${permission}`, 'Wide', [{ sub: ANYONE, permission }])),
          refused, `ensureNode with ${permission}`);
        const tree = await admin!.client.orgTree.getState();
        assert.equal(tree[open]?.value.grants[ANYONE], 'read', `the grant at open must stay read after ${permission} was refused`);
        assert.equal(tree[node], undefined, `ensureNode must create no node when it refuses ${permission}`);
      }
      const latest = await bo.client.resources.read('Item', atOpen);
      const refusal = await bo.client.resources.transaction({
        [atOpen]: { op: 'update', ifUnchangedSince: latest!.meta.validFrom, value: { title: 'mine now' } },
      } as never).then(() => undefined, (e: Error & { resources?: Record<string, unknown> }) => e);
      assert.equal(refusal?.name, 'TransactionRefusedError', `Bo's update at open must be refused: ${refusal?.message}`);
      assert.deepEqual(refusal?.resources?.[atOpen], { kind: 'permission-denied', nodeId: open, permission: 'write' },
        'the refusal must name open and the write Bo lacks there');
    });

    // ── LIMB 2 ─────────────────────────────────────────────────────────────────────────────────
    // Mutation: drop `anyone` from `getEffectivePermission`, and Bo's read at open is refused.
    await limb('limb 2 — Bo read the Item at open through anyone, and was refused the one at closed', async () => {
      const read = await bo.client.resources.read('Item', atOpen);
      assert.equal((read?.value as { title?: string } | undefined)?.title, 'for anyone', 'Bo must read the Item at open');
      const denied = await bo.client.resources.read('Item', atClosed).then(() => undefined, (e: Error & { nodeId?: string }) => e);
      assert.deepEqual([denied?.name, denied?.nodeId], ['PermissionDeniedError', closed], 'Bo must be refused at closed, naming the node');
    });

    // ── LIMB 3 ─────────────────────────────────────────────────────────────────────────────────
    // Mutation: leave `anyone` out of the check each push makes, and the change does not arrive.
    await limb('limb 3 — Bo\'s subscription to the Item at open received the admin\'s change', async () => {
      const handle = bo.client.resources.subscribe('Item', atOpen);
      closers.push(() => handle[Symbol.dispose]());
      await handle.snapshot;
      const latest = await admin!.client.lmz.callAsync('STAR', star, admin!.client.ctn<Star>().resources.read(version, atOpen)) as { meta: { validFrom: string } };
      const update = await admin!.client.lmz.callAsync('STAR', star, admin!.client.ctn<Star>().resources.transaction(version, {
        [atOpen]: { op: 'update', ifUnchangedSince: latest.meta.validFrom, value: { title: 'changed for anyone' } },
      })) as { ok: boolean };
      assert.equal(update.ok, true, `the admin's update failed: ${JSON.stringify(update)}`);
      const title = () => (bo.store.resources.Item?.[atOpen] as { value?: { title?: string } } | undefined)?.value?.title;
      assert.ok(await until(15_000, () => title() === 'changed for anyone'), `Bo's entry must hold the change: ${title()}`);
    });

    // ── LIMB 4 ─────────────────────────────────────────────────────────────────────────────────
    // Mutation: leave the invite on `checkPermission`, and Ann's grant at inner is not written.
    await limb('limb 4 — Ann\'s invite wrote her own read at inner, though anyone already gave her read there', async () => {
      const tree = await admin!.client.orgTree.getState();
      assert.equal(tree[inner]?.value.grants[annSub], 'read', `inner must hold Ann's own grant: ${JSON.stringify(tree[inner]?.value.grants)}`);
    });

    // ── LIMB 5 ─────────────────────────────────────────────────────────────────────────────────
    // Mutation: keep the re-check's lookup keyed by the grant's sub, and Bo's Client that holds no
    // tree is sent nothing. His page still is: the revoke changes the tree his page holds.
    // Mutation: leave the invite on `checkPermission`, and Ann's read at inner is refused.
    await limb('limb 5 — the revoke of anyone sent Bo\'s query at open deniedNodes, and Ann still read at inner', async () => {
      const query: QueryDescriptor = { typeName: 'Item', nodeId: open, filter: {} };
      const list = bo.client.resources.subscribeCurrent(query);
      closers.push(() => list[Symbol.dispose]());
      assert.ok(await until(15_000, () => (list.resourceIds ?? []).includes(atOpen)), `Bo's list at open must hold its Item first: ${JSON.stringify(list.resourceIds)}`);
      // A Client of Bo's in a tab of its own, built as a script builds one: no store, so no tree.
      const bareFrames: string[] = [];
      const bareCtx = boBrowser.context(scopeUrlOf(stack, star));
      const bare = new NebulaClient({
        baseUrl: scopeUrlOf(stack, star), platformOrigin: stack.baseUrl, ontologyVersion: version,
        fetch: bareCtx.fetch, sessionStorage: bareCtx.sessionStorage, BroadcastChannel: bareCtx.BroadcastChannel,
        WebSocket: recordingSocket(bareFrames),
      });
      closers.push(() => { try { bare[Symbol.dispose](); } catch { /* already disposed */ } });
      assert.ok(await until(30_000, () => bare.connectionState === 'connected'), 'Bo\'s Client that holds no tree never connected');
      const bareList = bare.resources.subscribeCurrent(query);
      closers.push(() => bareList[Symbol.dispose]());
      assert.ok(await until(15_000, () => (bareList.resourceIds ?? []).includes(atOpen)),
        `the list of Bo's Client that holds no tree must hold the Item first: ${JSON.stringify(bareList.resourceIds)}`);
      const framesBefore = boFrames.length;
      const bareBefore = bareFrames.length;
      const hash = storedHashOf('current', query);
      await admin!.client.orgTree.revokePermission(open, ANYONE);
      // The revoke sends Bo's tab its moment alone, and the batch that starts answers his list denied.
      const messaged = () => boFrames.slice(framesBefore).some((frame) => frame.includes('handlePush'));
      const denied = () => boFrames.slice(framesBefore).some((frame) => pageMomentOf(frame) !== undefined && frame.includes(hash) && frame.includes('deniedNodes'));
      assert.ok(await until(15_000, messaged), 'nothing is written after the revoke, so only the revoke can send Bo\'s tab a message');
      assert.ok(await until(15_000, denied), 'the batch the revoke\'s message starts must answer Bo\'s list denied');
      assert.ok(await until(15_000, () => (list.readError as { nodeId?: string } | undefined)?.nodeId === open),
        `Bo's list must end naming open: ${String(list.readError)}`);
      assert.ok(await until(15_000, () => bareFrames.slice(bareBefore).some((frame) => frame.includes('handlePush'))),
        'only the revoke\'s lookup of the queries anyone read can send a Client that holds no tree a message');
      assert.ok(await until(15_000, () => (bareList.readError as { nodeId?: string } | undefined)?.nodeId === open),
        `the list of Bo's Client that holds no tree must end naming open: ${String(bareList.readError)}`);
      const read = await ann.client.resources.read('Item', atInner);
      assert.equal((read?.value as { title?: string } | undefined)?.title, 'for Ann', 'Ann must still read at inner through her own grant');
    });

    if (failures.length > 0) throw new Error(`${failures.length} limb(s) failed:\n  ${failures.join('\n  ')}`);
  } finally {
    for (const close of closers.reverse()) { try { await close(); } catch { /* best effort */ } }
    admin?.dispose();
  }
}
