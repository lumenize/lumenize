/**
 * **A page stores a file and gets it back, only its readers get it, and a scope's files go with the
 * scope** — on a built app, with two real logins and a real JPEG wider than 1600 pixels.
 *
 * The cast: **A** owns the app and signs it up through the rendered form. **B** is invited into its
 * `.dev` Star with `read` at a node beside the one the entry sits on, and accepts in a browser of
 * their own. The app's `App.vue` puts its `client` and `store` on `window`, so each limb runs in a
 * page as an app's own code would. The picture is drawn and encoded in A's page, so the display
 * copy `upload` draws comes from a real browser's canvas.
 *
 * Limbs, each isolated (`live-scenarios.md` — per limb), in the order they run:
 *
 *  1. **A stores the picture and reads it back.** A uploads it, creates an `Entry`, and pushes the
 *     value into its `photos` through the store. A second page of A's reads the entry, and `url`
 *     for the original answers bytes whose SHA-256 is the picture's. *Reds when `url` asks for the
 *     wrong id or the Worker serves other bytes.*
 *  2. **The value names a smaller display copy.** `display` names a second id, and `url` without
 *     `original` answers a picture no wider or taller than 1600 pixels. *Reds when `upload` skips
 *     the display copy.*
 *  3. **B is refused until A grants `read`.** B's `url` rejects with `PermissionDeniedError` and no
 *     `retryable`, and B's plain `fetch` of `/files/{id}` answers `401`. After A grants B `read` at
 *     the entry's node, B's `url` answers the picture's bytes. *Reds when the mesh node signs a read
 *     without the tree's `read`.*
 *  4. **Bytes are written once.** A second store ticket for the picture's id, with other bytes, is
 *     refused at the `PUT` with `409`, and `url` still answers the picture's hash. Two `PUT`s sent
 *     at once for a fresh id get one `201` and one `409`. *Reds when the Worker's put is not
 *     conditional.*
 *  5. **Forty `url` calls in one tick ask for tickets once.** The Star logs one `tickets` line
 *     naming forty reads. *Reds when `url` asks per call.*
 *  6. **A scope's files go with it.** A holds a read ticket for the picture, and stores a file in a
 *     second app's `.dev` Star. After the first app is deleted, the held ticket's `GET` answers
 *     `404`. Deployed, the deletion takes the app's certificate, so no request reaches its host,
 *     and the limb reads the bucket with `wrangler r2 object get` instead, before and after. A fresh store ticket for the second app's file is refused with `409` and the stored
 *     size, so its bytes are still there. *Reds when the Star's teardown skips its files, and when
 *     it takes another app's.* The lane test `file-teardown.test.ts` holds the prefix and paging
 *     cases, which need a listing of the bucket no page can make.
 *
 * It claims its own app on a deployed target too, since B is a Registry member no lease's reset
 * removes, and the last limb deletes the app.
 *
 * `needsContainer = true`: the app's ontology and `App.vue` land through a build.
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright';
import { uniqueTestEmail } from '@lumenize/email-test/client';
import type { FileTicketsAnswer } from '@lumenize/resources';
import { ROOT_NODE_ID, fileTicketAuthorization, type _File } from '@lumenize/resources/client';
import type { Galaxy, Star } from '@lumenize/nebula';
import { problemsOf } from '../../src/build-report';
import type { BuildReport } from '../../src/build-report';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar, scopeUrlOf, waitForHost } from '../lib/harness';
import { scenarioApp, deleteAsOwner } from '../lib/kept-apps';
import { acceptInviteInBrowser, invitedLink, openConnected, launchChromium, bootStudioVite, instrumentedPage, openAppInBrowser } from '../lib/browser';
import { servedOntologyVersion } from '../lib/own-app';
import { waitForDebugLines } from '../lib/stdio';
import { within } from '../lib/within';
import { createGalaxyViaFacade, refreshAccessToken } from '../../test/lib/email-login';
import type { EmailSession } from '../../test/lib/email-login';

export const needsContainer = true;

/** A container cold start and the build job fit well inside this; a hang reds the scenario. */
const BUILD_CALL_TIMEOUT_MS = 240_000;

const ONTOLOGY = `/** @title Entry */
export interface Entry {
  /** @title Text */
  text: string;
  /** @title Photos */
  photos: _File[];
}
`;

/** The app's page: its client and store on \`window\`, for the limbs to run code in. */
const APP_VUE = `<script setup lang="ts">
import { client, store } from './nebula';
(window as unknown as { __lmz?: unknown }).__lmz = { client, store };
</script>

<template>
  <main class="p-4"><p data-testid="label">file-roundtrip</p></main>
</template>
`;

/** What a limb's page code reads off `window`: the app's client and store, the Blobs `url` made addresses for, and a hex SHA-256. */
type Lmz = { client: any; store: any };
declare global { interface Window { __lmz?: Lmz; __blobs: Map<string, Blob>; __sha256: (blob: Blob) => Promise<string> } }

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const app = await scenarioApp(stack, 'files', testToken, 'fr');
  const galaxy = app.galaxy;
  const universe = galaxy.split('.')[0]!;
  const dev = `${galaxy}.dev`;
  const origin = stack.baseUrl.replace(/\/$/, '');
  console.log(`[file-roundtrip] scope: ${galaxy}`);
  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  const owner = await instrumentedPage(browser);
  const drivers: Driver[] = [];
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
    await openAppInBrowser(owner, vite.viteBaseUrl, app, { nickname: 'Ada', testToken });
    const cookie = (await owner.page.context().cookies()).find((c) => c.name === `__Host-refresh-token.${universe}`);
    assert.ok(cookie, "the owner's sign-up set no refresh cookie for the account");
    const session: EmailSession = { refreshToken: cookie.value, authScope: universe, email: app.ownerEmail, savedAt: new Date().toISOString() };
    const studio = await connectDriver(stack, { scope: galaxy, session: await refreshAccessToken(origin, session, galaxy), connectTimeoutMs: 60_000 });
    drivers.push(studio);
    const galaxyCall = <T>(chain: unknown, timeoutMs = 30_000): Promise<T> =>
      studio.client.lmz.callAsync('GALAXY', galaxy, chain as any, { timeoutMs }) as Promise<T>;
    await galaxyCall(studio.client.ctn<Galaxy>().writeSource('src/ontology/types.d.ts', ONTOLOGY));
    await galaxyCall(studio.client.ctn<Galaxy>().writeSource('src/App.vue', APP_VUE));
    const report = await galaxyCall<BuildReport>(studio.client.ctn<Galaxy>().buildNow(), BUILD_CALL_TIMEOUT_MS);
    assert.ok(report.bundle.ran && report.bundle.ok && report.preview.refreshed,
      `the build should bundle and land: ${JSON.stringify({ preview: report.preview, problems: problemsOf(report), bundle: report.bundle }).slice(0, 800)}`);
    const version = await servedOntologyVersion(stack, dev);
    assert.ok(version, 'the `.dev` page should carry the version the build landed');

    /**
     * A page at `.dev`, once its client is connected. The page's policy lets an `<img>` load a
     * `blob:` address and no `fetch` read one, so the page keeps each Blob it makes an address for,
     * and a limb reads the bytes `url` handed over from there.
     */
    const openDev = async (page: Page): Promise<Page> => {
      await page.addInitScript(() => {
        const blobs = new Map<string, Blob>();
        const make = URL.createObjectURL.bind(URL);
        URL.createObjectURL = (b: Blob | MediaSource) => { const address = make(b); if (b instanceof Blob) blobs.set(address, b); return address; };
        window.__blobs = blobs;
        window.__sha256 = async (blob) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))]
          .map((b) => b.toString(16).padStart(2, '0')).join('');
      });
      return openConnected(page, `${vite.scopeUrl(dev)}/`);
    };
    const a1 = await openDev(await owner.page.context().newPage());

    // A's mesh node calls from Node, at the `.dev` page's host, for the tickets no page asks for.
    const aDev = await connectDriver(stack, { scope: dev, session: await refreshAccessToken(origin, session, dev) });
    drivers.push(aDev);
    const tickets = (driver: Driver, scope: string, ontologyVersion: string | undefined, request: object) =>
      driver.client.lmz.callAsync('STAR', scope, driver.client.ctn<Star>().resources.files.tickets(ontologyVersion, request as any)) as Promise<FileTicketsAnswer>;
    const ticketIn = (answer: FileTicketsAnswer['reads'][number] | undefined): string => {
      assert.ok(answer && 'ticket' in answer, `no ticket: ${JSON.stringify(answer)}`);
      return answer.ticket;
    };
    const filesUrl = (scope: string, id: string) => `${scopeUrlOf(stack, scope)}/files/${id}`;
    /** Whether the deployed test bucket holds `files/{scope}/{id}`, read with wrangler, since a
     *  deleted app's host has no certificate left to answer on. The bucket is the test deploy's
     *  (`scripts/test-deploy-config.mjs`). */
    const storedDeployed = (scope: string, id: string) => new Promise<boolean>((resolve, reject) => {
      execFile('npx', ['wrangler', 'r2', 'object', 'get', `nebula-blobs-test/files/${scope}/${id}`, '--remote', '--pipe'],
        { cwd: fileURLToPath(new URL('../..', import.meta.url)), maxBuffer: 64 * 1024 * 1024 }, (error, _out, err) => {
          if (!error) resolve(true);
          else if (/The specified key does not exist/.test(err)) resolve(false);
          else reject(new Error(`wrangler r2 object get failed: ${err.slice(-400)}`));
        });
    });
    const deployed = process.env.HARNESS_TARGET_URL !== undefined;
    const put = (scope: string, id: string, ticket: string, body: Uint8Array) =>
      fetch(filesUrl(scope, id), { method: 'PUT', body: body as BodyInit, headers: { Authorization: fileTicketAuthorization(ticket) } });

    // The orgTree nodes: the entry's, and a sibling B is invited to.
    const team = crypto.randomUUID();
    const lobby = crypto.randomUUID();
    await within(a1.evaluate(async ({ team, lobby, root }) => {
      const { client } = window.__lmz!;
      await client.orgTree.ensureNode(team, root, 'team', 'Team');
      await client.orgTree.ensureNode(lobby, root, 'lobby', 'Lobby');
    }, { team, lobby, root: ROOT_NODE_ID }), 'A creating the nodes');

    // A draws a 2400×1600 JPEG with noise in it, so it compresses like a photo, and uploads it.
    const entry = crypto.randomUUID();
    const uploaded = await within(a1.evaluate(async ({ entry, team }) => {
      const canvas = new OffscreenCanvas(2400, 1600);
      const g = canvas.getContext('2d')!;
      const pixels = g.createImageData(2400, 1600);
      for (let i = 0; i < pixels.data.length; i += 4) {
        pixels.data[i] = (i / 4) % 2400 / 10; pixels.data[i + 1] = Math.random() * 255; pixels.data[i + 2] = 128; pixels.data[i + 3] = 255;
      }
      g.putImageData(pixels, 0, 0);
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
      const hash = await window.__sha256(blob);
      const { client, store } = window.__lmz!;
      const file = await client.resources.files.upload(new File([blob], 'wide.jpg', { type: 'image/jpeg' }), { nodeId: team });
      const handle = client.resources.createAndSubscribe('Entry', entry, team, { text: 'a wide picture', photos: [] });
      await handle.snapshot;
      store.resources.Entry[entry].value.photos.push(file);
      return { file: file as _File, hash, bytes: blob.size };
    }, { entry, team }), 'A uploading the picture', 60_000);
    const { file, hash } = uploaded;
    console.log(`[file-roundtrip] uploaded ${file.size} bytes as ${file.id}, display ${JSON.stringify(file.display)}`);
    // The store's push lands before its commit, so the version that holds the picture is read back.
    const validFrom = await within(a1.evaluate(async ({ entry }) => {
      for (let i = 0; i < 100; i++) {
        const read = await window.__lmz!.client.resources.read('Entry', entry);
        if (read?.value?.photos?.length) return read.meta.validFrom as string;
        await new Promise((r) => setTimeout(r, 200));
      }
      throw new Error('the entry never held the picture');
    }, { entry }), 'the version holding the picture');
    const shownVersion = { id: entry, validFrom };

    /** The SHA-256 of what `url` answers for `f` on `page`, or the rejection it met. */
    const urlOn = (page: Page, f: _File, original: boolean) => within(page.evaluate(async ({ shownVersion, f, original }) => {
      const { client } = window.__lmz!;
      try {
        const address: string = await client.resources.files.url(shownVersion, f, { original });
        const blob = window.__blobs.get(address)!;
        URL.revokeObjectURL(address);
        const hash = await window.__sha256(blob);
        let width = 0, height = 0;
        try { const bitmap = await createImageBitmap(blob); width = bitmap.width; height = bitmap.height; bitmap.close(); } catch { /* not a picture */ }
        return { hash, type: blob.type, size: blob.size, width, height };
      } catch (e) {
        const err = e as Error & { retryable?: unknown; status?: unknown };
        return { rejected: { name: err.name, message: err.message, hasRetryable: 'retryable' in err, retryable: err.retryable, status: err.status } };
      }
    }, { shownVersion, f, original }), `url on ${page.url()}`);

    // Mutation: have `url` ask for `display.id` when `original` is set → the hash differs.
    await limb('a second page of A\'s reads the entry, and the original\'s bytes are the picture\'s', async () => {
      const a2 = await openDev(await owner.page.context().newPage());
      const held = await within(a2.evaluate(async ({ entry }) => {
        const { client } = window.__lmz!;
        const handle = client.resources.subscribe('Entry', entry);
        for (let i = 0; i < 100; i++) {
          const value = (await handle.snapshot)?.value ?? window.__lmz!.store.resources.Entry[entry]?.value;
          if (value?.photos?.length) return value.photos;
          await new Promise((r) => setTimeout(r, 200));
        }
        return window.__lmz!.store.resources.Entry[entry]?.value?.photos;
      }, { entry }), 'the second page reading the entry');
      assert.deepEqual(held, [file], `the entry should hold the uploaded value whole: ${JSON.stringify(held)}`);
      const read = await urlOn(a2, file, true);
      assert.equal((read as { hash?: string }).hash, hash, `the original's bytes should be the picture's: ${JSON.stringify(read)}`);
      assert.equal((read as { type?: string }).type, 'image/jpeg');
      await a2.close();
    });

    // Mutation: skip the display copy in `upload` → `display` is absent.
    await limb('the value names a display copy, a smaller picture under an id of its own', async () => {
      assert.ok(file.display, `the value names no display copy: ${JSON.stringify(file)}`);
      assert.notEqual(file.display.id, file.id);
      const shown = await urlOn(a1, file, false) as { width?: number; height?: number; size?: number };
      assert.ok(shown.width && shown.height, `the display copy is not a picture: ${JSON.stringify(shown)}`);
      assert.ok(Math.max(shown.width, shown.height) <= 1600 && shown.width < 2400, `the display copy is ${shown.width}×${shown.height}`);
      assert.equal(shown.size, file.display.size);
    });

    // B, invited by A to `lobby` only, accepts in a browser of their own.
    const bEmail = uniqueTestEmail();
    const invite = await invitedLink(testToken, bEmail, async () => {
      const ack = await within(a1.evaluate(async ({ email, lobby }) =>
        window.__lmz!.client.resources.invite([{ email, grants: [{ nodeId: lobby, permission: 'read' }] }]), { email: bEmail, lobby }), 'A inviting B');
      assert.deepEqual(ack, { accepted: 1, errors: [] }, `the invite: ${JSON.stringify(ack)}`);
    });
    const bPage = await acceptInviteInBrowser(browser, invite, 'Bea', vite.scopeUrl(dev));
    await openDev(bPage);
    const bSub = await bPage.evaluate(() => window.__lmz!.client.claims.sub as string);

    // Mutation: drop the tree's `read` check from the read ticket → B's first `url` answers.
    await limb('B is refused until A grants read, and then reads the picture', async () => {
      const refused = await urlOn(bPage, file, true) as { rejected?: { name: string; hasRetryable: boolean } };
      assert.equal(refused.rejected?.name, 'PermissionDeniedError', `B's url should be refused for read: ${JSON.stringify(refused)}`);
      assert.equal(refused.rejected?.hasRetryable, false, 'a refusal no retry helps carries no retryable');
      const plain = await bPage.evaluate(async (id) => (await fetch(`/files/${id}`)).status, file.id);
      assert.equal(plain, 401, "B's plain fetch should be refused");
      await within(a1.evaluate(async ({ team, bSub }) => window.__lmz!.client.orgTree.setPermission(team, bSub, 'read'), { team, bSub }), 'A granting B read');
      const read = await urlOn(bPage, file, true) as { hash?: string };
      assert.equal(read.hash, hash, `B's url after the grant should answer the picture: ${JSON.stringify(read)}`);
    });

    // Mutation: drop `onlyIf` from the Worker's put → the second PUT answers 201.
    await limb('a second store for the picture\'s id is refused, and two PUTs at once store once', async () => {
      const other = new TextEncoder().encode('not the picture');
      const ticket = ticketIn((await tickets(aDev, dev, version, { stores: [{ nodeId: team, fileId: file.id, size: other.byteLength }] })).stores[0]);
      const res = await put(dev, file.id, ticket, other);
      const body = await res.text();
      assert.equal(res.status, 409, `a second store should be refused: ${res.status} ${body}`);
      assert.deepEqual(JSON.parse(body), { error: 'already_stored', size: file.size });
      const read = await urlOn(a1, file, true) as { hash?: string };
      assert.equal(read.hash, hash, 'the picture should still be served');
      const fresh = crypto.randomUUID();
      const bytes = new TextEncoder().encode('stored once');
      const [t1, t2] = (await tickets(aDev, dev, version, { stores: [1, 2].map(() => ({ nodeId: team, fileId: fresh, size: bytes.byteLength })) })).stores.map(ticketIn);
      const statuses = (await Promise.all([put(dev, fresh, t1!, bytes), put(dev, fresh, t2!, bytes)])).map((r) => r.status).sort();
      assert.deepEqual(statuses, [201, 409], `two PUTs at once: ${statuses}`);
    });

    // Mutation: send each `url`'s ticket request on its own → forty lines of one read each.
    await limb('forty url calls in one tick ask the Star for tickets once', async () => {
      const done = await within(a1.evaluate(async ({ shownVersion, file }) => {
        const addresses: string[] = await Promise.all(Array.from({ length: 40 }, () => window.__lmz!.client.resources.files.url(shownVersion, file)));
        addresses.forEach((a) => URL.revokeObjectURL(a));
        return addresses.length;
      }, { shownVersion, file }), 'forty url calls', 60_000);
      assert.equal(done, 40);
      await waitForDebugLines(stack, (all) => all.some((l) => l.namespace === 'nebula.Resources.files' && l.message === 'tickets'
        && l.data.instanceName === dev && l.data.reads === 40), `one tickets line naming forty reads at ${dev}`);
    });

    // The second app, in the same account, holding a file of its own.
    await limb('a deleted app\'s files go, and another app\'s stay', async () => {
      const secondDev = `${universe}.fr2.dev`;
      const atUniverse = await refreshAccessToken(origin, session, universe);
      await createGalaxyViaFacade({ baseUrl: scopeUrlOf(stack, universe), accessToken: atUniverse.accessToken, sub: atUniverse.sub, universeGalaxyId: `${universe}.fr2` });
      await waitForHost(scopeUrlOf(stack, secondDev));
      const second = await connectDriver(stack, { scope: secondDev, session: await refreshAccessToken(origin, session, secondDev) });
      drivers.push(second);
      const kept = crypto.randomUUID();
      const keptBytes = new TextEncoder().encode('the second app keeps this');
      const keptStore = () => tickets(second, secondDev, undefined, { stores: [{ nodeId: ROOT_NODE_ID, fileId: kept, size: keptBytes.byteLength }] });
      assert.equal((await put(secondDev, kept, ticketIn((await keptStore()).stores[0]), keptBytes)).status, 201);
      const held = ticketIn((await tickets(aDev, dev, version, { reads: [{ resourceId: entry, validFrom, fileId: file.id }] })).reads[0]);
      const before = await fetch(filesUrl(dev, file.id), { headers: { Authorization: fileTicketAuthorization(held) } });
      assert.equal(before.status, 200, 'the held ticket should read the picture before the deletion');
      await before.body?.cancel();
      // The key the bucket is read at holds the picture now, so its absence later is the deletion's.
      if (deployed) assert.equal(await storedDeployed(dev, file.id), true, 'the bucket should hold the picture before the deletion');
      // The pages on the deleted app's host would only see their host go; close them first.
      for (const page of owner.page.context().pages()) await page.close();
      await bPage.context().close();
      aDev.dispose();
      try {
        await deleteAsOwner(stack, galaxy, session, universe);
        // Mutation: skip `removeScopeFiles` in the Star's `beforeScopeTeardown` → the held ticket reads 200.
        if (deployed) assert.equal(await storedDeployed(dev, file.id), false, 'the deleted app\'s picture should be gone from the bucket');
        else {
          const after = await fetch(filesUrl(dev, file.id), { headers: { Authorization: fileTicketAuthorization(held) } });
          assert.equal(after.status, 404, `the deleted app's picture should be gone: ${after.status}`);
        }
        // Mutation: drop the prefix's trailing `/` in `scopeFilesPrefix` → `files/{u}.fr` takes the
        // second app's `files/{u}.fr2.dev/`, and this store answers 201.
        const again = await put(secondDev, kept, ticketIn((await keptStore()).stores[0]), keptBytes);
        assert.equal(again.status, 409, `the second app's file should still be stored: ${again.status}`);
        assert.deepEqual(await again.json(), { error: 'already_stored', size: keptBytes.byteLength });
      } finally {
        second.dispose();
        await deleteAsOwner(stack, `${universe}.fr2`, session, universe);
      }
    });
  } finally {
    for (const d of drivers) d.dispose();
    await vite.close();
    await browser.close();
  }
  if (failures.length) throw new Error(`${failures.length} limb(s) failed:\n  ${failures.join('\n  ')}`);
}
