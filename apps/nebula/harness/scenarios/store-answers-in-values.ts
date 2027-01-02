/**
 * **What a page reads is a value it tests, never a value that means "not yet" or "refused" in
 * disguise**, driven on a real Galaxy by a real owner and a member the owner invites.
 *
 * Real logins throughout (ADR-009 rung 1): the owner signs in on the run's shared app, and the
 * member accepts a real invite email. The member holds `read` at one node and nothing at a
 * sibling. Resources ride the Galaxy's chat plane, whose `Chat` type every Galaxy installs at its
 * start, so no build is needed. The member reads through two clients: a handle on a driver, and a
 * page built as a generated app builds it, whose `store.queryCurrent` each store limb reads inside a
 * reactive scope, as a component's render does. The owner's second client watches each query's
 * roster, which says whether the member's page still subscribes. Each limb runs whether or not an earlier one failed, and the
 * scenario fails at the end naming every limb that did. Each limb names the change that reds it.
 */
import assert from 'node:assert/strict';
import { computed, effect, effectScope, ref, type EffectScope } from '@vue/reactivity';
import { Browser } from '@lumenize/testing';
import { waitForEmail, uniqueTestEmail } from '@lumenize/email-test/client';
import { ABOUT_ID, ABOUT_NODE_ID, ANYONE, ROOT_NODE_ID } from '@lumenize/resources/client';
import { createNebulaClient } from '@lumenize/resources/frontend';
import { NebulaClient } from '@lumenize/resources/client';
import type { QueryDescriptor } from '@lumenize/resources';
import { CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula/client';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, inviteViaMesh, readDevVar, scopeUrlOf } from '../lib/harness';
import { sharedApp } from '../lib/shared-app';
import { testSlug } from '../lib/test-scopes';
import { bootStudioVite, instrumentedPage, launchChromium, signUpInBrowser } from '../lib/browser';
import { acceptInviteAndLogin, refreshAccessToken } from '../../test/lib/email-login';

export const needsContainer = false;

type Refusal = Error & { nodeId?: string };

/** The store's grace before it lets go of what nothing reads, `DEFAULT_UNSUBSCRIBE_GRACE_MS`. */
const GRACE_MS = 2000;

async function until(ms: number, holds: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + ms;
  while (!holds()) {
    assert.ok(Date.now() < deadline, `timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** What `p` rejects with; a resolve fails the limb. */
async function rejectionOf(p: Promise<unknown>, what: string): Promise<Refusal> {
  return p.then(
    (value) => { throw new Error(`${what} resolved, and should have rejected: ${JSON.stringify(value)}`); },
    (err: Refusal) => err,
  );
}

/**
 * The throws `everyPageIsHeard` makes on purpose. The page check `drive.ts` runs at the end fails
 * the scenario on a page error no pattern here declares, and on a pattern no error matched.
 */
export const expectedPageErrors = [/page-check: a second page in the first context/, /page-check: a page in a second context/];

/**
 * The page check hears every page a scenario opens: a second page in a context, and a page in a
 * second context, each throw once, and both throws are declared above. A launcher that heard only
 * the first page of the first context would hear neither, so both declarations would never arrive.
 */
async function everyPageIsHeard(): Promise<void> {
  const browser = await launchChromium();
  try {
    const throwOnce = (page: import('playwright').Page, what: string) =>
      page.setContent(`<script>setTimeout(() => { throw new Error('page-check: ${what}'); }, 0)</script>`);
    const first = await browser.newContext();
    await first.newPage();
    const second = await browser.newContext();
    const pages = [await first.newPage(), await second.newPage()];
    // The page error arrives after the throw; wait for each before closing its page.
    const heard = pages.map((p) => p.waitForEvent('pageerror', { timeout: 10_000 }));
    await throwOnce(pages[0]!, 'a second page in the first context');
    await throwOnce(pages[1]!, 'a page in a second context');
    await Promise.all(heard);
  } finally {
    await browser.close();
  }
}

/**
 * A member's Studio page whose header reads an \`_About\` the member cannot read shows the slug,
 * and no toast, since \`aboutDisplay\` reads \`readError\`. On an account of its own, since it takes
 * \`anyone\`'s read off the account's \`about\` node, which a later scenario on the shared app reads.
 * The member is invited to the app and holds nothing in the account's tree, so their read of its
 * \`_About\` is refused; App.vue's account header reads it through \`store.at('universe')\`.
 */
async function aRefusedAboutInStudiosHeader(stack: DevStack, testToken: string): Promise<void> {
  const universe = testSlug('hdr');
  const galaxy = `${universe}.hdr`;
  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  const drivers: Driver[] = [];
  try {
    const owner = await instrumentedPage(browser);
    await signUpInBrowser(owner, vite.viteBaseUrl, {
      universe, appSlug: 'hdr', email: uniqueTestEmail(), nickname: 'Hale', testToken, accountName: 'Hidden Co',
    });
    const cookieOf = async (page: import('playwright').Page, scope: string) =>
      (await page.context().cookies()).find((c) => c.name === `__Host-refresh-token.${scope}`)?.value;
    const ownerCookie = await cookieOf(owner.page, universe);
    assert.ok(ownerCookie, "the owner's sign-up set no refresh cookie for the account");
    const atAccount = await refreshAccessToken(stack.baseUrl, { refreshToken: ownerCookie, authScope: universe }, universe);
    const account = await connectDriver(stack, { scope: universe, session: atAccount });
    drivers.push(account);
    await account.client.orgTree.revokePermission(ABOUT_NODE_ID, ANYONE);

    const email = uniqueTestEmail();
    const waiter = waitForEmail({ testToken, to: email, timeout: 120_000 });
    let href: string | undefined;
    try {
      const atApp = await refreshAccessToken(stack.baseUrl, { refreshToken: ownerCookie, authScope: universe }, galaxy);
      const summary = await inviteViaMesh(stack, atApp, galaxy, [{ email }], 'Hale', { scopeUrl: vite.scopeUrl, platformOrigin: vite.viteBaseUrl });
      assert.deepEqual(summary.errors, [], `the invite failed: ${JSON.stringify(summary.errors)}`);
      href = /href="([^"]+)"/.exec((await waiter.emailPromise).html ?? '')?.[1]?.replace(/&amp;/g, '&');
    } finally {
      waiter.cleanup();
    }
    assert.ok(href, 'the invite letter carried no link');
    const memberTab = await instrumentedPage(browser);
    const toastLines: string[] = [];
    memberTab.page.on('console', (m) => { if (m.text().startsWith('[lumenize] toast')) toastLines.push(m.text()); });
    await memberTab.page.goto(href, { waitUntil: 'domcontentloaded' });
    await memberTab.page.getByTestId('consent-checkbox').check();
    await memberTab.page.getByTestId('consent-nickname').fill('Guest');
    await memberTab.page.getByTestId('consent-accept').click();
    await memberTab.page.waitForURL((u) => u.origin === vite.scopeUrl(galaxy), { timeout: 30_000 });

    const memberCookie = await cookieOf(memberTab.page, galaxy);
    assert.ok(memberCookie, "the member's Accept set no refresh cookie for the app");
    const memberSession = await refreshAccessToken(stack.baseUrl, { refreshToken: memberCookie, authScope: galaxy }, galaxy);
    const member = await connectDriver(stack, { scope: galaxy, session: memberSession, onTree: () => {} });
    drivers.push(member);
    const refused = await rejectionOf(member.client.at('universe').resources.read('_About', ABOUT_ID), "the member's read of the account's _About");
    assert.equal(refused.name, 'PermissionDeniedError', `fixture guard: the member cannot read the account's _About: ${refused.message}`);

    const accountName = memberTab.page.getByTestId('studio-account-name');
    await accountName.waitFor({ state: 'visible', timeout: 30_000 });
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline && (await accountName.textContent())?.trim() !== universe) await sleep(200);
    assert.equal((await accountName.textContent())?.trim(), universe, "the header must show the account's slug");
    await sleep(3_000);
    const shown = await memberTab.page.getByTestId('toast-message').allTextContents();
    assert.deepEqual(shown, [], `Studio's header shows the refusal, so the page must hold no toast: ${JSON.stringify({ shown, toastLines })}`);
    assert.deepEqual(toastLines, [], 'no [lumenize] toast line');
  } finally {
    for (const d of drivers) d.dispose();
    await vite.close();
    await browser.close();
  }
}

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const app = await sharedApp(stack, testToken);
  const owner = await connectDriver(stack, { scope: app.galaxy, email: app.ownerEmail });
  let member: Driver | undefined;
  let page: ReturnType<typeof createNebulaClient> | undefined;
  let session: { accessToken: string; sub: string } | undefined;
  const memberBrowser = new Browser();
  const scopes: EffectScope[] = [];
  const failures: string[] = [];
  const limb = async (name: string, body: () => Promise<void>) => {
    try {
      await body();
      console.log(`  ✓ ${name}`);
    } catch (err) {
      failures.push(`${name}: ${(err as Error).message}`);
      console.log(`  ✗ ${name}: ${(err as Error).message}`);
    }
  };

  try {
    // ── Setup: a node the member reads, holding one Chat, and a sibling they cannot read ──────
    const tag = crypto.randomUUID().slice(0, 8);
    const readable = crypto.randomUUID();
    const hidden = crypto.randomUUID();
    await owner.client.orgTree.ensureNode(readable, ROOT_NODE_ID, `sv-r-${tag}`, 'Readable');
    await owner.client.orgTree.ensureNode(hidden, ROOT_NODE_ID, `sv-h-${tag}`, 'Hidden');
    const kept = crypto.randomUUID();
    await owner.client.resources.transaction({ [kept]: { op: 'create', typeName: 'Chat', nodeId: readable, value: { title: 'kept' } } });
    await owner.client.resources.transaction({ [crypto.randomUUID()]: { op: 'create', typeName: 'Chat', nodeId: hidden, value: { title: 'hidden' } } });
    const memberEmail = uniqueTestEmail();
    const waiter = waitForEmail({ testToken, instance: app.galaxy, to: memberEmail, timeout: 60_000 });
    try {
      const ack = await owner.client.resources.invite([{ email: memberEmail, grants: [{ nodeId: readable, permission: 'read' }] }]);
      assert.deepEqual(ack, { accepted: 1, errors: [] }, `invite ack: ${JSON.stringify(ack)}`);
      const mail = await waiter.emailPromise;
      const href = /href="([^"]*\/auth\/magic-link\?token=[^"]*)"/.exec(mail.html ?? '')?.[1];
      assert.ok(href, 'the invite email carried no accept link');
      const { refreshToken } = await acceptInviteAndLogin({
        baseUrl: stack.baseUrl, inviteLink: href.replace(/&amp;/g, '&'), scope: app.galaxy, fetchImpl: memberBrowser.fetch,
      });
      session = await refreshAccessToken(stack.baseUrl, { refreshToken, authScope: app.galaxy }, app.galaxy);
      member = await connectDriver(stack, { scope: app.galaxy, session, onTree: () => {} });
    } finally {
      waiter.cleanup();
    }
    const m = member;
    const query = (nodeId: string) => ({ typeName: 'Chat', nodeId, filter: {} });
    // The member's page, refreshing on the member's own cookie against the platform host.
    const ctx = memberBrowser.context(scopeUrlOf(stack, app.galaxy));
    page = createNebulaClient({
      baseUrl: scopeUrlOf(stack, app.galaxy), platformOrigin: stack.baseUrl, ontologyVersion: CHAT_MESSAGE_ONTOLOGY_VERSION,
      fetch: ctx.fetch, sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
      onShouldRefreshUI: () => {},
    });
    // Asked in the tick the page is built, before its first refresh answers: it holds no token yet.
    const beforeToken = [page.client.claims, page.client.resources.permissionAt(readable), page.client.resources.permissionAt(crypto.randomUUID())];
    // Asked as the page's socket opens: it holds its token, and no answer can have arrived on it.
    let atOpen: unknown[] | undefined;
    const pageClient = page.client;
    pageClient.onConnectionStateChange((state) => {
      if (state !== 'connected' || atOpen) return;
      atOpen = [pageClient.claims?.sub, pageClient.resources.permissionAt(readable), pageClient.resources.permissionAt(crypto.randomUUID())];
    });
    // A page handed its token, as `connectDriver` builds one, asked in the tick it is built: no
    // frame can have arrived, so it holds a token and no tree.
    const earlyCtx = memberBrowser.context(scopeUrlOf(stack, app.galaxy));
    const early = new NebulaClient({
      baseUrl: scopeUrlOf(stack, app.galaxy), platformOrigin: stack.baseUrl, ontologyVersion: CHAT_MESSAGE_ONTOLOGY_VERSION,
      accessToken: session!.accessToken, instanceName: `${m.sub}.${crypto.randomUUID().slice(0, 8)}`,
      fetch: earlyCtx.fetch, sessionStorage: earlyCtx.sessionStorage, BroadcastChannel: earlyCtx.BroadcastChannel,
    });
    const afterToken = [early.claims?.sub, early.resources.permissionAt(readable), early.resources.permissionAt(crypto.randomUUID())];
    early[Symbol.dispose]();
    earlyCtx.close();
    await page.ready;
    const store = page.store;
    /** Run `body` as a component's setup runs, in a scope of its own that a limb stops as an unmount does. */
    const mount = <T>(body: () => T): { scope: EffectScope; value: T } => {
      const scope = effectScope();
      scopes.push(scope);
      return { scope, value: scope.run(body)! };
    };
    /** The owner's roster of a query: whether the member subscribes to it now. */
    const roster = async (d: QueryDescriptor) => {
      const watched = owner.client.subscribeCurrentSubscribers(d);
      await watched.ready;
      return { holdsMember: () => watched.subscribers.some((s) => s.sub === m.sub), close: () => watched[Symbol.dispose]() };
    };

    // Mutation: answer `null` with no token → the first read is `null`.
    await limb('permissionAt answers undefined before the first token', async () => {
      assert.deepEqual(beforeToken, [null, undefined, undefined], 'before the token');
    });

    // Mutation: answer `null` once a token is held and no tree → the second read is `null`.
    await limb('permissionAt answers undefined with a token and no tree', async () => {
      assert.deepEqual(afterToken, [m.sub, undefined, undefined], 'with a token and no tree');
      assert.deepEqual(atOpen, [m.sub, undefined, undefined], 'the store\'s page, with a token and no tree');
    });

    // Mutation: answer `undefined` at an id the tree does not hold → the last read is `undefined`.
    await limb('once the tree is held, permissionAt answers the permission, and null where there is none', async () => {
      await owner.client.orgTree.open();
      const at = (c: NebulaClient) => [ROOT_NODE_ID, readable, hidden, crypto.randomUUID()].map((id) => c.resources.permissionAt(id));
      await until(15_000, () => m.client.resources.permissionAt(readable) !== undefined, 'the member\'s tree');
      await until(15_000, () => page!.client.resources.permissionAt(readable) !== undefined, 'the page\'s tree');
      assert.deepEqual(at(owner.client)[0], 'admin', 'the owner at the root');
      assert.deepEqual(at(m.client), [null, 'read', null, null], 'the member, held by connectDriver');
      assert.deepEqual(at(page!.client), [null, 'read', null, null], 'the member, on the store\'s page');
    });

    // A query handle the member holds open at `readable`, which the revoke limb ends.
    const live = m.client.resources.subscribeCurrent(query(readable));
    try {
      // Mutation: hand back the entry's ids before the answer → `resourceIds` reads `[]` here.
      await limb('a handle read before its answer holds no ids and no readError, and after ready an array', async () => {
        assert.deepEqual([live.resourceIds, live.readError], [undefined, undefined], 'before the answer');
        await live.ready;
        assert.ok(Array.isArray(live.resourceIds), `after ready resourceIds is ${JSON.stringify(live.resourceIds)}`);
        assert.deepEqual([live.resourceIds, live.readError], [[kept], undefined], 'after ready');
      });

      // Mutation: drop the refusal from the handle in `#endQuery` → `readError` stays unset.
      await limb('a query at a node the member cannot read rejects ready and holds the refusal as readError', async () => {
        const refused = m.client.resources.subscribeCurrent(query(hidden));
        try {
          const err = await rejectionOf(refused.ready, 'the member\'s subscribeCurrent at the hidden node');
          assert.equal(err.name, 'PermissionDeniedError', `rejected with ${err.name}: ${err.message}`);
          assert.equal(err.nodeId, hidden, 'the refusal must name the node');
          assert.equal(refused.readError, err, 'readError holds the Error ready rejected with');
          assert.equal(refused.resourceIds, undefined, 'a refused handle holds no ids');
        } finally {
          refused[Symbol.dispose]();
        }
      });

      // ── store.queryCurrent: one value per query, held while a scope reads it ────────────────────────
      // Mutation: let go of the query when the first scope stops → the roster drops the member early.
      await limb('one descriptor read in two scopes is held until both have stopped', async () => {
        const d: QueryDescriptor = { typeName: 'Chat', nodeId: readable, filter: {}, allowScan: true };
        const watched = await roster(d);
        try {
          const first = mount(() => effect(() => { void store.queryCurrent(d).ids; }));
          const second = mount(() => effect(() => { void store.queryCurrent(d).ids; }));
          await until(15_000, watched.holdsMember, 'the roster to hold the member\'s page');
          first.scope.stop();
          await sleep(GRACE_MS + 3000);
          assert.ok(watched.holdsMember(), 'the roster dropped the page while the second scope still read the query');
          second.scope.stop();
          await until(GRACE_MS + 15_000, () => !watched.holdsMember(), 'the roster to drop the page once both scopes stopped');
        } finally {
          watched.close();
        }
      });

      // Mutation: remove the release on a changed descriptor → the old roster keeps the member.
      await limb('a computed whose descriptor changes lets go of the old query while its scope lives', async () => {
        const of = (title: string): QueryDescriptor => ({ typeName: 'Chat', nodeId: readable, filter: { 'value.title': title }, allowScan: true });
        const [oldRoster, newRoster] = [await roster(of('kept')), await roster(of('none'))];
        try {
          const title = ref('kept');
          const shown = mount(() => {
            const list = computed(() => store.queryCurrent(of(title.value)));
            const seen: Array<string[] | undefined> = [];
            effect(() => { seen.push(list.value.ids); });
            return { list, seen };
          });
          await until(15_000, () => shown.value.list.value.ids !== undefined, 'the first query\'s ids');
          assert.deepEqual(shown.value.list.value.ids, [kept]);
          await until(15_000, oldRoster.holdsMember, 'the first roster to hold the page');
          title.value = 'none';
          await until(15_000, () => shown.value.list.value.ids !== undefined && shown.value.seen.length >= 3, 'the second query\'s ids');
          assert.deepEqual(shown.value.list.value.ids, [], 'nothing matches the second filter');
          await until(15_000, newRoster.holdsMember, 'the second roster to hold the page');
          await until(GRACE_MS + 15_000, () => !oldRoster.holdsMember(), 'the first roster to drop the page while its scope lives');
          assert.deepEqual(shown.value.seen.slice(0, 2), [undefined, [kept]], 'ids read undefined, then the result');
          shown.scope.stop();
        } finally {
          oldRoster.close();
          newRoster.close();
        }
      });

      // Mutation: start `ids` at `[]` → the first value recorded is `[]`.
      await limb('ids is undefined until the answer, and a computed over it runs again on a create', async () => {
        const d = query(readable);
        const counted = mount(() => {
          const list = store.queryCurrent(d);
          const count = computed(() => list.ids?.length);
          const seen: Array<number | undefined> = [];
          effect(() => { seen.push(count.value); });
          return seen;
        });
        assert.deepEqual(counted.value, [undefined], 'before the answer');
        await until(15_000, () => counted.value.at(-1) === 1, 'the answer');
        await owner.client.resources.transaction({ [crypto.randomUUID()]: { op: 'create', typeName: 'Chat', nodeId: readable, value: { title: 'second' } } });
        await until(15_000, () => counted.value.at(-1) === 2, 'the create to reach the computed');
        assert.deepEqual(counted.value, [undefined, 1, 2]);
        counted.scope.stop();
      });

      // Mutation: keep the object once nothing holds it → the new scope reads the old refusal.
      await limb('a refused store.queryCurrent holds readError, and recovers on a new read after a grant', async () => {
        const d: QueryDescriptor = { typeName: 'Chat', nodeId: hidden, filter: {} };
        const refused = mount(() => { const list = store.queryCurrent(d); effect(() => { void list.ids; }); return list; });
        await until(15_000, () => refused.value.readError !== undefined, 'the refusal');
        const err = refused.value.readError as Refusal;
        assert.deepEqual([err.name, err.nodeId, refused.value.ids], ['PermissionDeniedError', hidden, undefined]);
        await owner.client.orgTree.setPermission(hidden, m.sub, 'read');
        refused.scope.stop();
        await sleep(GRACE_MS + 1000);
        const again = mount(() => { const list = store.queryCurrent(d); effect(() => { void list.ids; }); return list; });
        assert.deepEqual([again.value.ids, again.value.readError], [undefined, undefined], 'a new read must start afresh, not at the old refusal');
        await until(15_000, () => again.value.ids !== undefined, 'the ids after the grant');
        assert.deepEqual([again.value.ids?.length, again.value.readError], [1, undefined]);
        again.scope.stop();
      });

      // Mutation: key the object by the descriptor's JSON.stringify → two objects.
      await limb('two descriptors whose filter keys differ in order are one object', async () => {
        const a = { typeName: 'Chat', nodeId: readable, filter: { 'value.title': 'kept', 'meta.validFrom': { $gt: '2000-01-01T00:00:00.000Z' } }, allowScan: true };
        const b = { typeName: 'Chat', nodeId: readable, allowScan: true, filter: { 'meta.validFrom': { $gt: '2000-01-01T00:00:00.000Z' }, 'value.title': 'kept' } };
        const both = mount(() => [store.queryCurrent(a), store.queryCurrent(b)]);
        assert.equal(both.value[0], both.value[1], 'the two descriptors handed back two objects');
        both.scope.stop();
      });

      // Mutation: hand back ids once `readError` is set → `resourceIds` reads `[]`, an empty list where the member has no access.
      await limb('a revoke at the node a live query reads sets readError, and resourceIds is undefined again', async () => {
        await live.ready;
        await owner.client.orgTree.revokePermission(readable, m.sub);
        const deadline = Date.now() + 15_000;
        while (Date.now() < deadline && live.readError === undefined) await new Promise((r) => setTimeout(r, 100));
        const err = live.readError as Refusal | undefined;
        assert.ok(err, 'the revoke set no readError within 15 s');
        assert.deepEqual([err.name, err.nodeId, live.resourceIds], ['PermissionDeniedError', readable, undefined]);
      });
    } finally {
      live[Symbol.dispose]();
    }

    // Mutation: the launcher hears no context → both declared throws never arrive, and the page check names each.
    await limb('a throw on a second page, and on a page in a second context, each reach the page check', everyPageIsHeard);

    // Mutation: `aboutDisplay` reads only `value` → the header still shows the slug, and the page adds a toast.
    await limb("Studio's header shows a refused _About as the slug, and the page holds no toast", () => aRefusedAboutInStudiosHeader(stack, testToken));

    if (failures.length > 0) {
      throw new Error(`${failures.length} limb(s) failed:\n  - ${failures.join('\n  - ')}`);
    }
  } finally {
    for (const scope of scopes) scope.stop();
    page?.client[Symbol.dispose]();
    member?.dispose();
    owner.dispose();
  }
}
