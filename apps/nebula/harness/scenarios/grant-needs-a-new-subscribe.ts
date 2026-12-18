/**
 * **A grant reaches a member's page only when the page subscribes again — on a real Star, to a
 * real member** (ADR-026).
 *
 * A subscribe the member cannot read rejects, and the store entry holds the `PermissionDeniedError`
 * naming the node, with no content. Nothing asks again when a grant arrives: the page subscribes
 * again, as a person does by refreshing once told they were granted access. This scenario walks that
 * end to end with nothing hand-built: a real login, a real invite email, a factory client refreshing
 * on the member's own cookie, and an ontology that arrives by a real build. It runs on the `.dev`
 * Star of an app of its own (`ownApp`): the `.dev` Star is the one Star a build's row reaches before
 * anything is published (ADR-024), and a Galaxy has only one.
 *
 *  1. The member, invited to the `pub` node only, subscribes to an Item on the sibling `priv` node.
 *     `.snapshot` rejects with `PermissionDeniedError` naming `priv`, and the store entry holds that
 *     Error and no value.
 *  2. The admin grants the member `read` on `priv` and writes nothing. Once the member's tree holds
 *     the grant, the entry and the handle are unchanged, and `onChange` has not fired.
 *  3. The page subscribes again, and the entry holds the Item with no Error.
 *  4. The member's page holds a list at `priv`. The admin removes the member's `read` there, and a
 *     batch answers the list denied. Once the admin grants `read` again, the list stays ended
 *     through the batch the grant starts. A reload, a fresh page, reads the list again.
 *     *Reds if a batch names a denied subscription again.*
 *  5. The page holds a new list at `priv`, and the admin removes the member's `read` again. The
 *     member's tab is sent one message, the revoke's moment and nothing else, and the batch it
 *     starts answers the list denied. *Reds if the message carries the denial.*
 *
 * `needsContainer = true` — the build compiles the seed ontology in the build container, since a
 * Star serves resources only for an installed ontology. The in-lane twins are
 * `nebula-client-denied.test.ts` and `child2-query-permission.test.ts`.
 */
import assert from 'node:assert/strict';
import { Browser } from '@lumenize/testing';
import { waitForEmail, uniqueTestEmail } from '@lumenize/email-test/client';
import { ROOT_NODE_ID } from '@lumenize/resources/client';
import { createNebulaClient } from '@lumenize/resources/frontend';
import type { Galaxy, Star } from '@lumenize/nebula';
import type { NodeInviteAck } from '@lumenize/resources';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar, scopeUrlOf } from '../lib/harness';
import { debugLines, loggedAfter, newestLogged, syncAnswers, waitForDebugLines, type DebugLine } from '../lib/stdio';
import { ownApp, servedOntologyVersion } from '../lib/own-app';
import { acceptInviteAndLogin } from '../../test/lib/email-login';

export const needsContainer = true;
/** It builds in its own Galaxy, so on a deployed target it leases a kept app (`ownApp`). */
export const needsGalaxy = true;
export const bootVars = { DEBUG: 'nebula.Resources.sync' };

/** Retry an op the Star answers `checking` while its first-touch pull of the ontology lands —
 *  returned as a value by `transaction`, thrown by other entries, so both are read. */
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

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const origin = stack.baseUrl.replace(/\/$/, '');
  // The `.dev` Star of an app of this scenario's own.
  const app = await ownApp(stack, 'grd', testToken);
  const star = app.dev;
  const memberEmail = uniqueTestEmail();
  const adminSession = app.devToken;
  let admin: Driver | undefined;
  let member: ReturnType<typeof createNebulaClient> | undefined;
  const memberBrowser = new Browser();
  // Armed just before the invite: its 60 s must not run while the build does, which deployed
  // takes longer than that.
  let waiter: ReturnType<typeof waitForEmail> | undefined;
  try {
    admin = await connectDriver(stack, {
      scope: star,
      session: { accessToken: adminSession.accessToken, sub: adminSession.sub },
    });

    // The ontology arrives by the REAL path: a build asked from Studio, the galaxy's own page (the
    // host rule), lands it as the `.dev` Star's current row; then the Star's first-touch pull when
    // an op needs it.
    const studio = await connectDriver(stack, { scope: app.galaxy, session: app.studio });
    try {
      await studio.client.lmz.callAsync('GALAXY', app.galaxy, studio.client.ctn<Galaxy>().buildNow(), { timeoutMs: 240_000 });
    } finally {
      studio.dispose();
    }
    const version = await servedOntologyVersion(stack, star);
    assert.ok(version, 'the `.dev` page should carry the version the build landed');

    const pub = crypto.randomUUID();

    await admin.client.orgTree.ensureNode(pub, ROOT_NODE_ID, 'pub', 'Pub');
    const priv = crypto.randomUUID();
    await admin.client.orgTree.ensureNode(priv, ROOT_NODE_ID, 'priv', 'Priv');
    const item = crypto.randomUUID();
    const created = await whileInstalling(() => admin!.client.lmz.callAsync('STAR', star, admin!.client.ctn<Star>().resources.transaction(
      version,
      { [item]: { op: 'create', typeName: 'Item', nodeId: priv, value: { title: 'behind the grant' } } },
    )) as Promise<{ ok: boolean }>);
    assert.equal(created.ok, true, `the admin's create of the Item failed: ${JSON.stringify(created)}`);

    // The member is invited to `pub` only — a sibling of `priv`, so no grant reaches it.
    waiter = waitForEmail({ testToken, instance: star, to: memberEmail, timeout: 60_000 });
    const ack = await admin.client.lmz.callAsync(
      'STAR', star, admin.client.ctn<Star>().resources.invite(version, [{ email: memberEmail, grants: [{ nodeId: pub, permission: 'read' }] }]),
    ) as NodeInviteAck;
    assert.deepEqual(ack, { accepted: 1, errors: [] }, `node invite ack: ${JSON.stringify(ack)}`);
    const mail = await waiter.emailPromise;
    const href = /href="([^"]*\/auth\/magic-link\?token=[^"]*)"/.exec(mail.html ?? '')?.[1];
    assert.ok(href, 'the invite email carried no magic link');
    await acceptInviteAndLogin({
      baseUrl: origin, inviteLink: href.replace(/&amp;/g, '&'), scope: star, fetchImpl: memberBrowser.fetch,
    });

    // A factory client on the Star's own page, refreshing on the member's own cookie against the
    // platform host — the production shape, which watches the org tree by construction.
    const ctx = memberBrowser.context(scopeUrlOf(stack, star));
    member = createNebulaClient({
      baseUrl: scopeUrlOf(stack, star), platformOrigin: stack.baseUrl, ontologyVersion: version,
      fetch: ctx.fetch, sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
      onShouldRefreshUI: () => {},
    });
    await member.ready;
    const memberSub = member.client.claims.sub;

    // ── LIMB 1: refused, and the entry holds the refusal ──────────────────────────────────────
    // Mutation: resolve a denied first answer again → the snapshot resolves.
    // Mutation: drop `applyError`'s write → the entry holds no Error.
    const handle = member.client.resources.subscribe('Item', item);
    const refusal = await handle.snapshot.then(
      (value) => { throw new Error(`a no-read subscribe resolved, and should have rejected: ${JSON.stringify(value)}`); },
      (err: Error & { nodeId?: string }) => err,
    );
    assert.deepEqual([refusal.name, refusal.nodeId], ['PermissionDeniedError', priv], 'the refusal must name the node the member cannot read');
    const entry = () => member!.store.resources.Item[item] as { value?: { title?: string }; readError?: Error & { nodeId?: string } };
    assert.deepEqual([entry().readError?.name, entry().readError?.nodeId], ['PermissionDeniedError', priv], 'the store entry must hold the Error naming the node');
    assert.equal(entry().value, undefined, 'the store entry must hold no content while denied');
    let changes = 0;
    handle.onChange(() => { changes++; });
    console.error('  ✓ limb 1 — the subscribe rejected naming the node; nothing of the Item reached the store');

    // ── LIMB 2: a grant alone changes nothing on the page ─────────────────────────────────────
    // Mutation: ask again for a refused resource when the tree grants `read` → the entry gains the Item.
    await admin.client.orgTree.setPermission(priv, memberSub, 'read');
    const granted = () => (member!.store.resources._OrgNode?.[priv] as { value?: { grants?: Record<string, string> } } | undefined)
      ?.value?.grants?.[memberSub] === 'read';
    let deadline = Date.now() + 15_000;
    while (Date.now() < deadline && !granted()) await new Promise((r) => setTimeout(r, 100));
    assert.ok(granted(), 'the member\'s tree must hold the grant');
    // A one-time read after it is answered only after any ask the grant could have sent, on the same socket.
    await whileInstalling(() => member!.client.resources.read('Item', item));
    assert.equal(entry().value, undefined, 'a grant alone must not fill the entry: nothing asks again');
    assert.equal(entry().readError?.nodeId, priv, 'the entry keeps its Error until the page subscribes again');
    assert.equal(changes, 0, 'onChange must not fire for a grant');
    console.error('  ✓ limb 2 — the grant reached the tree, and the page\'s entry was unchanged');

    // ── LIMB 3: subscribing again reads it ────────────────────────────────────────────────────
    // Mutation: leave `error` on the entry at a readable answer → the entry keeps the Error.
    const again = member.client.resources.subscribe('Item', item);
    const snap = await again.snapshot;
    assert.equal((snap?.value as { title?: string } | undefined)?.title, 'behind the grant', 'the new subscribe must read the Item');
    deadline = Date.now() + 15_000;
    while (Date.now() < deadline && entry().value?.title !== 'behind the grant') await new Promise((r) => setTimeout(r, 100));
    assert.equal(entry().value?.title, 'behind the grant', 'the store entry must hold the Item');
    assert.equal(entry().readError, undefined, 'the store entry must hold no Error once read');
    console.error('  ✓ limb 3 — subscribing again read the Item, and the entry lost its Error');
    handle[Symbol.dispose]();
    again[Symbol.dispose]();

    // ── LIMB 4: a list denied in a batch stays denied after the grant, and a reload reads it ──
    // Mutation: name a denied subscription in later batches → the list fills again after the grant.
    const memberId = member.client.lmz.instanceName!;
    const batches = (lines: DebugLine[]) => syncAnswers(lines, memberId, { firstOnly: true });
    const privList = { typeName: 'Item', nodeId: priv, filter: {} };
    const list = member.client.resources.subscribeCurrent(privList);
    await list.ready;
    assert.deepEqual(list.resourceIds, [item], 'the member\'s list at `priv` must hold the Item');
    await admin.client.orgTree.revokePermission(priv, memberSub);
    deadline = Date.now() + 15_000;
    while (Date.now() < deadline && (list.readError as { nodeId?: string } | undefined)?.nodeId !== priv) await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual([list.readError?.name, (list.readError as { nodeId?: string } | undefined)?.nodeId, list.resourceIds],
      ['PermissionDeniedError', priv, undefined], 'a batch must answer the list denied, naming the node');
    const denial = newestLogged(batches(debugLines(stack.logs())));
    await admin.client.orgTree.setPermission(priv, memberSub, 'read');
    deadline = Date.now() + 15_000;
    while (Date.now() < deadline && !granted()) await new Promise((r) => setTimeout(r, 100));
    assert.ok(granted(), 'the member\'s tree must hold the grant again');
    await waitForDebugLines(stack, (lines) => batches(lines).some((l) => !denial || loggedAfter(l, denial)), 'the batch the grant started');
    assert.deepEqual([list.readError?.name, list.resourceIds], ['PermissionDeniedError', undefined],
      'the ended list must stay ended after the grant comes back');
    const reloadCtx = memberBrowser.context(scopeUrlOf(stack, star));
    const reload = createNebulaClient({
      baseUrl: scopeUrlOf(stack, star), platformOrigin: stack.baseUrl, ontologyVersion: version,
      fetch: reloadCtx.fetch, sessionStorage: reloadCtx.sessionStorage, BroadcastChannel: reloadCtx.BroadcastChannel,
      onShouldRefreshUI: () => {},
    });
    try {
      await reload.ready;
      const fresh = reload.client.resources.subscribeCurrent(privList);
      await fresh.ready;
      assert.deepEqual(fresh.resourceIds, [item], 'a reload must read the list again');
      fresh[Symbol.dispose]();
    } finally {
      reload.client[Symbol.dispose]();
    }
    list[Symbol.dispose]();
    console.error('  ✓ limb 4 — a list denied in a batch stayed ended after the grant, and a reload read it');

    // ── LIMB 5: the revoke's message is its moment alone, and the batch answers the list denied ──
    // Mutation: send the denial in the message → the message carries more than its moment.
    const messages: object[] = [];
    const apply = member.client.applyPush.bind(member.client);
    member.client.applyPush = (message, from) => { messages.push(message); apply(message, from); };
    const second = member.client.resources.subscribeCurrent(privList);
    await second.ready;
    assert.deepEqual(second.resourceIds, [item], 'a new list at `priv` must hold the Item once the grant is back');
    const heardBefore = messages.length;
    await admin.client.orgTree.revokePermission(priv, memberSub);
    deadline = Date.now() + 15_000;
    while (Date.now() < deadline && (second.readError as { nodeId?: string } | undefined)?.nodeId !== priv) await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual([second.readError?.name, (second.readError as { nodeId?: string } | undefined)?.nodeId, second.resourceIds],
      ['PermissionDeniedError', priv, undefined], 'the batch the revoke starts must answer the list denied, naming the node');
    // Nothing else is written, so the revoke's is the one message: the list's and the tree's change share it.
    assert.deepEqual(messages.slice(heardBefore).map((message) => Object.keys(message)), [['moment']],
      `the revoke must send the member's tab its moment and nothing else: ${JSON.stringify(messages.slice(heardBefore))}`);
    second[Symbol.dispose]();
    console.error('  ✓ limb 5 — the revoke sent the member\'s tab its moment alone, and its batch answered the list denied');
  } finally {
    waiter?.cleanup(); // a leaked waiter's WebSocket keeps Node's event loop alive past the verdict
    try { await member?.dispose(); } catch { /* already disposed */ }
    try { member?.client[Symbol.dispose](); } catch { /* already disposed */ }
    admin?.dispose();
  }
}
