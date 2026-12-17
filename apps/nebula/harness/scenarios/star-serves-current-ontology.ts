/**
 * **Each Star runs the ontology its Galaxy calls current for it (ADR-024) — a tenant runs none
 * before a publish, a stale tab cannot move the `.dev` Star, and a revert is served once built.**
 * Every data op names the ontology version the client was built against, and a Star holds one
 * installed version. When they differ, the Star asks its Galaxy what is current and converges on
 * THAT — never on whatever version the asking tab happens to carry.
 *
 * Every limb is driven on real infrastructure: real builds of the app (a container compile each),
 * real tabs on two real Stars, and the Star's own lazy pull. Nothing is installed by hand, so there
 * is no fixture to build in the wrong shape.
 *
 *  1. **A tenant Star installs nothing a build compiled.** A tab on the tenant pinned to the
 *     version the `.dev` page carries is answered `ontology-stale`: nothing is published, so the
 *     Galaxy answers the tenant no row. The failure this guards is a build reaching a Star with
 *     real users.
 *  2. **A stale tab cannot move the `.dev` Star off the current version.** A tab still on v1 after
 *     v2 landed — a page open outside Studio, say, which no landing asks to reload — asks
 *     the `.dev` Star for something. It is answered `OntologyStaleError`, and the Star stays on v2:
 *     a v2 tab's subscription still hears the next write, and a type only v2 defines still
 *     validates. The failure this guards is a Star that installs the stale tab's version.
 *  3. **A reverted ontology is served once it is built.** The `.dev` Star installs v1 and then v2;
 *     the source file is written back to v1's exact bytes, and the page still carries v2 until a
 *     build lands v1 again. A tab on v1 then commits. The failure this guards is a Star whose record
 *     of what is installed still says v2 after it installed v1, so the tab is answered `checking`
 *     until it gives up.
 *
 * Each limb carries its own positive control, and every limb is RECORDED rather than asserted in
 * turn, so the first red one cannot hide a later one's result.
 *
 * `needsContainer = true` — each build compiles the ontology in the build container.
 */
import assert from 'node:assert/strict';
import { Browser } from '@lumenize/testing';
import { NebulaClient, ROOT_NODE_ID } from '@lumenize/resources/client';
import type { Galaxy } from '@lumenize/nebula';
import type { DevStack } from '../lib/harness';
import { connectDriver, readDevVar, scopeUrlOf, waitForHost, NEW_HOST_TIMEOUT_MS } from '../lib/harness';
import { servedOntologyVersion } from '../lib/own-app';
import { testSlug } from '../lib/test-scopes';
import { scenarioApp } from '../lib/kept-apps';
import { provisionAndLogin, refreshAccessToken } from '../../test/lib/email-login';

export const needsContainer = true;
/** It builds in its own Galaxy, so on a deployed target it leases a kept app. */
export const needsGalaxy = true;

/** How long a write may take to reach a subscriber before the scenario calls it unheard. */
const PUSH_TIMEOUT_MS = 8_000;

/** v2 adds a type and changes nothing else — additive, so the `.dev` data needs no reset. */
const TAG_TYPE = '\n/** @title Tag */\nexport interface Tag {\n  /** @title Label */\n  label: string;\n}\n';

/**
 * A tab that counts the real pushes it receives for one resource. The notice a Star sends a
 * subscriber it has just dropped carries an Error and names no resource, so it never counts —
 * otherwise the very failure limb 1 looks for would read as a push.
 */
class WatchingClient extends NebulaClient {
  watched = '';
  pushes = 0;

  /** The one path a resource update takes, a pushed one or a subscribe's answer, and no `@mesh()`. */
  override applyResourceUpdate(resourceType: string, resourceId: string, result: any, from?: Parameters<NebulaClient['applyResourceUpdate']>[3]): void {
    if (resourceId === this.watched && !(result instanceof Error)) this.pushes += 1;
    return super.applyResourceUpdate(resourceType, resourceId, result, from);
  }
}

/**
 * Run one step with a HARD ceiling and a timestamped line. An unbounded await in a scenario is
 * indistinguishable from a slow boot to whoever is watching, so a ceiling turns a hang into a
 * sentence naming the step.
 */
async function step<T>(name: string, ms: number, work: () => Promise<T>): Promise<T> {
  const t0 = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      work(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`step "${name}" did not finish within ${ms}ms`)), ms);
      }),
    ]);
    console.log(`[current-ontology] ${name} — ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    return result;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Tab<C extends NebulaClient> {
  client: C;
  close: () => void;
}

export async function run(stack: DevStack): Promise<void> {
  const origin = stack.baseUrl.replace(/\/$/, '');
  const app = await scenarioApp(stack, 'cur', readDevVar('TEST_TOKEN'));
  const galaxy = app.galaxy;
  // A dated slug, so a tenant left beneath a leased app is one the run-start sweep deletes.
  const tenant = `${galaxy}.${testSlug('t')}`;
  const dev = `${galaxy}.dev`; // every Galaxy is born with its `.dev` Star

  // One real login. It claims the universe, so its admin reaches both Stars beneath the Galaxy;
  // the `.dev` token is an ordinary refresh at that scope, as a Studio tab does.
  const loginBrowser = new Browser();
  const provisioned = await step('login + provision', 90_000, () => provisionAndLogin({
    baseUrl: origin, scope: tenant, email: app.ownerEmail, testToken: readDevVar('TEST_TOKEN'), fetchImpl: loginBrowser.fetch,
  }));
  const tenantSession = { accessToken: provisioned.accessToken, sub: provisioned.sub };
  const devSession = await step('token at .dev', 30_000,
    () => refreshAccessToken(origin, provisioned.session, dev, loginBrowser.fetch));

  const tabs: Array<Tab<NebulaClient>> = [];
  const disposers: Array<() => void> = [];
  const results: Array<{ name: string; ok: boolean; detail: string }> = [];
  const record = (name: string, ok: boolean, detail: string) => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '✅' : '❌'} ${name.padEnd(60)} ${detail}`);
  };

  /** A tab pinned to `version` on `scope` — the version a built app carries in its bundle. */
  const openTab = async <C extends NebulaClient>(
    scope: string, session: { accessToken: string; sub: string }, version: string,
    Ctor: new (config: ConstructorParameters<typeof NebulaClient>[0]) => C,
  ): Promise<Tab<C>> => {
    const browser = new Browser();
    const ctx = browser.context(scopeUrlOf(stack, scope));
    const client = new Ctor({
      baseUrl: scopeUrlOf(stack, scope),
      platformOrigin: origin,
      ontologyVersion: version,
      accessToken: session.accessToken,
      instanceName: `${session.sub}.${crypto.randomUUID().slice(0, 8)}`,
      fetch: ctx.fetch,
      sessionStorage: ctx.sessionStorage,
      BroadcastChannel: ctx.BroadcastChannel,
    });
    const deadline = Date.now() + 30_000;
    while (client.connectionState !== 'connected') {
      assert.ok(Date.now() < deadline, `a tab on ${scope} never reached connected (state=${client.connectionState})`);
      await sleep(50);
    }
    const tab: Tab<C> = {
      client,
      close: () => { try { client[Symbol.dispose](); } catch { /* already disposed */ } ctx.close(); },
    };
    tabs.push(tab);
    return tab;
  };

  /**
   * Create one resource, retrying while the Star installs. The first op a Star sees for a version
   * it lacks answers `checking` while its pull is in flight, and the client's own retries are
   * shorter than a pull can take — so this waits, but only on a stale answer or one a retry can
   * help. A refusal is final and returns at once.
   */
  const create = async (
    tab: Tab<NebulaClient>, typeName: string, value: Record<string, unknown>,
    waitMs = 30_000, id: string = crypto.randomUUID(),
  ): Promise<string> => {
    const deadline = Date.now() + waitMs;
    let last = '';
    while (Date.now() < deadline) {
      try {
        await tab.client.resources.transaction({
          [id]: { op: 'create', typeName, nodeId: ROOT_NODE_ID, value },
        });
        return 'committed';
      } catch (err) {
        const e = err as Error & { retryable?: boolean };
        last = e.name;
        if (e.name !== 'OntologyStaleError' && !e.retryable) return last;
      }
      await sleep(500);
    }
    return last;
  };

  // The app is new, so on a deployed target its host answers once its certificate is issued; its
  // wildcard covers the tenant and `.dev` hosts every connection below dials.
  await step("the app's host answers", NEW_HOST_TIMEOUT_MS, () => waitForHost(scopeUrlOf(stack, galaxy)));
  const admin = await step('admin connects', 45_000, () => connectDriver(stack, { scope: tenant, session: tenantSession }));
  disposers.push(() => admin.dispose());
  // The galaxy's source and builds are asked from Studio, its own page (the host rule); the tenant
  // page's driver stays for the Stars.
  const studio = await step('studio connects', 45_000, async () => connectDriver(stack, {
    scope: galaxy, session: await refreshAccessToken(origin, provisioned.session, galaxy, loginBrowser.fetch),
  }));
  disposers.push(() => studio.dispose());
  const galaxyCall = <T>(chain: unknown, timeoutMs = 30_000): Promise<T> =>
    studio.client.lmz.callAsync('GALAXY', galaxy, chain as any, { timeoutMs }) as Promise<T>;

  try {
    /** Build the app, and return the version the `.dev` page then carries. */
    const build = async (name: string): Promise<string | undefined> => {
      await step(name, 240_000, () => galaxyCall(studio.client.ctn<Galaxy>().buildNow(), 240_000));
      return servedOntologyVersion(stack, dev);
    };

    // ── v1: the seed ontology, built, and installed on the `.dev` Star ──────────────────────
    const seed = await step('read the seed ontology', 30_000,
      () => galaxyCall<string>(studio.client.ctn<Galaxy>().readSource('src/ontology/types.d.ts')));
    assert.match(seed, /interface Item\b/, 'the seed ontology has no Item type — every write below assumes one');
    const v1 = await build('build v1');
    assert.ok(v1, 'the first build should land the seed ontology');

    // ── LIMB 1: a tenant Star installs nothing a build compiled ─────────────────────────────
    const tenantTab = await step('v1 tab on the tenant', 45_000,
      () => openTab(tenant, tenantSession, v1, NebulaClient));
    const tenantOutcome = await step('the tenant tab writes', 45_000, () => tenantTab.client.resources.transaction({
      [crypto.randomUUID()]: { op: 'create', typeName: 'Item', nodeId: ROOT_NODE_ID, value: { title: 'never lands' } },
    }).then(() => 'committed', (e: Error) => e.name));
    record('a tenant Star installs nothing a build compiled',
      tenantOutcome === 'OntologyStaleError',
      `a tenant tab pinned to the built version was answered ${tenantOutcome}`);

    const devOld = await step('v1 tab on .dev', 45_000, () => openTab(dev, devSession, v1, NebulaClient));
    const xId = crypto.randomUUID();
    const devSeeded = await step('.dev installs v1', 45_000,
      () => create(devOld, 'Item', { title: 'x-0' }, 30_000, xId));
    assert.equal(devSeeded, 'committed', `the .dev Star never installed v1 (last outcome: ${devSeeded})`);

    // ── v2: adds a type, built, and installed on the `.dev` Star ───────────────────────────
    await step('write v2', 30_000,
      () => galaxyCall(studio.client.ctn<Galaxy>().writeSource('src/ontology/types.d.ts', seed + TAG_TYPE)));
    const v2 = await build('build v2');
    assert.ok(v2 && v2 !== v1, `the edit to the ontology did not land a new version (v1 ${v1}, now ${v2})`);

    const writer = await step('v2 writer on .dev', 45_000, () => openTab(dev, devSession, v2, NebulaClient));
    const watcher = await step('v2 watcher on .dev', 45_000, () => openTab(dev, devSession, v2, WatchingClient));
    const devMoved = await step('.dev installs v2', 45_000,
      () => create(writer, 'Tag', { label: 'moves .dev to v2' }));
    assert.equal(devMoved, 'committed', `the .dev Star never installed v2 (last outcome: ${devMoved})`);

    // The writer subscribes too, so its `update` versions auto-derive; the watcher is the one measured.
    watcher.client.watched = xId;
    const watchSub = watcher.client.resources.subscribe('Item', xId);
    const writeSub = writer.client.resources.subscribe('Item', xId);
    disposers.push(() => watchSub[Symbol.dispose](), () => writeSub[Symbol.dispose]());
    await step('v2 tabs subscribed', 30_000, () => Promise.all([watchSub.snapshot, writeSub.snapshot]));

    let bumps = 0;
    /** Rename x from the writer, then report whether the watcher heard it. */
    const bumpAndSee = async (): Promise<{ outcome: string; heard: boolean }> => {
      const before = watcher.client.pushes;
      bumps += 1;
      let outcome: string;
      try {
        outcome = (await step(`rename #${bumps}`, 30_000, () => writer.client.resources.transaction({
          [xId]: { op: 'update', typeName: 'Item', value: { title: `x-${bumps}` } } as any,
        }))).kind;
      } catch (err) {
        outcome = `threw: ${(err instanceof Error ? err.message : String(err)).slice(0, 70)}`;
      }
      const deadline = Date.now() + PUSH_TIMEOUT_MS;
      while (watcher.client.pushes <= before && Date.now() < deadline) await sleep(150);
      return { outcome, heard: watcher.client.pushes > before };
    };

    // ── LIMB 2: a stale tab cannot move the `.dev` Star off v2 ─────────────────────────────
    //    Positive control first: with no stale tab in play, the watcher hears a write — so its
    //    silence afterwards means its subscription was dropped, not that it was never live.
    const control = await bumpAndSee();
    assert.ok(control.outcome === 'committed' && control.heard,
      `before any stale request the watcher must hear a write (write ${control.outcome}, heard ${control.heard}) — ` +
      'otherwise limb 2 measures nothing');

    let staleAnswer: string;
    try {
      await step('the v1 tab reads', 30_000, () => devOld.client.resources.read('Item', xId));
      staleAnswer = 'served';
    } catch (err) {
      staleAnswer = (err as Error)?.name ?? String(err);
    }
    await sleep(1_000); // let any install the stale request set off land before measuring
    const after = await bumpAndSee();
    const tagAfter = await step('a v2-only type, after', 45_000,
      () => create(writer, 'Tag', { label: 'still v2' }, 5_000));
    record('a stale tab cannot move the .dev Star off the current version',
      staleAnswer === 'OntologyStaleError' && after.outcome === 'committed' && after.heard && tagAfter === 'committed',
      `the v1 tab was answered ${staleAnswer}; afterwards the watcher ${after.heard ? 'still heard the next write' : 'HEARD NOTHING — its subscription was dropped'} (write ${after.outcome}), and a v2-only Tag was ${tagAfter}`);

    // ── LIMB 3: a reverted ontology is served once it is built ─────────────────────────────
    //    Setup control: writing v1's exact bytes back moves nothing until a build lands them.
    await step('revert the file to v1', 30_000,
      () => galaxyCall(studio.client.ctn<Galaxy>().writeSource('src/ontology/types.d.ts', seed)));
    const unbuilt = await servedOntologyVersion(stack, dev);
    const rebuilt = await build('build the revert');
    assert.equal(rebuilt, v1, 'building v1\'s bytes did not land v1 again — nothing below measures a revert');
    const devBack = await step('v1 tab on .dev, after the revert', 45_000,
      () => openTab(dev, devSession, v1, NebulaClient));
    const reverted = await step('the v1 tab writes', 45_000,
      () => create(devBack, 'Item', { title: 'served after the revert' }, 20_000));
    record('a reverted ontology is served once it is built',
      unbuilt === v2 && reverted === 'committed',
      `before the build the page carried ${unbuilt === v2 ? 'v2' : unbuilt}; after it, a v1 tab on the .dev Star ` +
      (reverted === 'committed' ? 'committed' : `never committed (last outcome: ${reverted})`));

    const open = results.filter((r) => !r.ok);
    assert.equal(open.length, 0,
      `${open.length} of ${results.length} current-ontology properties do not hold:\n` +
      open.map((r) => `  - ${r.name}: ${r.detail}`).join('\n'));
  } finally {
    for (const d of disposers) { try { d(); } catch { /* already released */ } }
    for (const t of tabs) t.close();
  }
}
