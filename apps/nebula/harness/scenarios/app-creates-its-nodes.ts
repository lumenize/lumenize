/**
 * **An app's `onNewOntologyVersion` creates its nodes on the `.dev` Star before the Star records
 * the version, and a hook that fails records nothing** — on a real build, with a real page.
 *
 * The owner of a fresh app writes `src/ontology/index.ts` through the Galaxy's source entry and
 * calls `buildNow`, so no model turn makes it flaky. Each build's landing hands `.dev` the row it
 * stored, so the Star installs the version before any page asks. Right after each build, before any
 * page at the new version calls, the scenario reads `.dev`'s tree through `treeOf`, the host's own
 * read, which pins no version. It finds there what the hook did, after the Star's install line and
 * with no ask of the source naming the version. *Reds if a landing sends no install, since nothing
 * then installs until a page calls.* After that the owner's page loads again at the version the
 * `.dev` page is served with, as Studio's preview does.
 *
 *  1. **A hook that creates `lists` under a fixed id leaves `lists` in the page's tree.** *Reds if
 *     a row carrying `indexBundle` records without running the hook.*
 *  2. **The owner renames `lists`, then a build changes only a comment in `index.ts`.** The page
 *     on the new version still holds `lists` renamed. The Worker's log holds one `run` line naming
 *     the version, and one `node differs` warn for `lists` naming the system principal that
 *     created it. *Reds if `ensureNode` puts back what the hook asked for, or logs nothing when a
 *     node stands unlike it.*
 *  3. **Another node under the root takes the slug `archive`, and a hook creates `archive` with
 *     `Promise.allSettled`.** The page reaches that version, and the log holds one `warn` line
 *     naming `ensureNode`. *Reds if a refused call fails the run when the hook went on, or if the
 *     refusal is not logged.*
 *  4. **A hook creates a node and then throws.** The node is in the tree, the throw is at `error`
 *     in the log, and the page is told stale naming the old version once its retries and its one
 *     reload are spent. The hook runs at most once for the landing and once per call the page
 *     sends, derived beside `MAX_RUNS`. *Reds if the row records before the run settles, since the
 *     page then reaches the new version.*
 *  5. **A `.dev` wipe, then one page load, brings `lists` back under its id, as a first install.**
 *     *Reds if a wipe leaves the list of installed versions, since the install then names a prior one.*
 *
 * Each limb's failure is collected by its name, and the run fails naming every one.
 *
 * `needsContainer = true`: the hook reaches the Star only in a build's compiled row.
 * `packages/resources/test/ontology-hook.test.ts` holds the run's properties a running stack
 * cannot arrange, such as a hook run in-process beside the facet.
 */
import assert from 'node:assert/strict';
import { ROOT_NODE_ID } from '@lumenize/resources/client';
import type { OrgNodes } from '@lumenize/resources';
import { createNebulaClient } from '@lumenize/resources/frontend';
import type { Galaxy, Star } from '@lumenize/nebula';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar, scopeUrlOf, treeOf } from '../lib/harness';
import { servedOntologyVersion } from '../lib/own-app';
import { debugLines, loggedAfter, waitForDebugLines, type DebugLine } from '../lib/stdio';
import { scenarioApp } from '../lib/kept-apps';

export const needsContainer = true;
/** It builds in its own Galaxy, so on a deployed target it leases a kept app. */
export const needsGalaxy = true;
export const bootVars = {
  DEBUG: 'nebula.Resources.hook,nebula.Resources.ontology,nebula.Resources.newOntologyVersion,nebula.Resources.source,nebula.Resources.wipe',
};

const BUILD_TIMEOUT_MS = 240_000;
/** The worked example's id for the app's `lists` node, fixed in the hook's source. */
const LISTS_NODE_ID = '7c1e9a4b-2f0d-4e8a-9b3c-5d6e7f809a1b';
/** The node limb 3's hook asks for under a slug another node already holds. */
const ARCHIVE_NODE_ID = '7c1e9a4b-2f0d-4e8a-9b3c-5d6e7f809a1c';
/** The node limb 4's hook creates before it throws. */
const MADE_NODE_ID = '7c1e9a4b-2f0d-4e8a-9b3c-5d6e7f809a1d';
const THROWN = 'limb four throws after its first call';

/**
 * The runs a failing hook may cause, at most. The build's landing hands `.dev` the row once, which
 * runs the hook once. A page then sends one gated call when it loads, the tree's query, which the
 * factory opens. The Client sends that call once and again up to `CHECKING_RETRY_LIMIT` (4) times
 * while the Star answers `checking`, and each send asks the Star for one run at most: a send that
 * finds a run going joins it. The reload guard then lets the page load once more, and the second
 * load gives up without reloading. So 1 landing, then 1 call × 5 sends × 2 loads.
 */
const MAX_RUNS = 1 + 1 * 5 * 2;

const LISTS = `orgTree.ensureNode('${LISTS_NODE_ID}', rootNodeId, 'lists', 'Lists')`;
/** The ontology folder's `index.ts`: the scaffold's export line and a hook running `body`. */
const indexWith = (comment: string, body: string) => `import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

// ${comment}
export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
${body}
}
`;

type Page = ReturnType<typeof createNebulaClient>;
type BuildReportLike = {
  ontology: { ok?: boolean; tail?: string };
  typeCheck: { findings: string[] };
  bundle: { ok?: boolean; tail?: string };
};

async function until(ms: number, holds: () => boolean): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (holds()) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return holds();
}

/** The tree a page's store holds: its `_OrgNode` resources, keyed by node id. */
const treeIn = (page: Page) => ((page.store as { resources: Record<string, unknown> }).resources._OrgNode ?? {}) as OrgNodes;
/** One node of a page's tree, `undefined` when the tree holds no such node. Read outside any
 *  reactive scope, so it subscribes to nothing. */
const nodeIn = (page: Page, nodeId: string) => treeIn(page)[nodeId];
/** Lines counted by when each was logged, since a deployed capture can hold one line twice. */
const distinct = (lines: DebugLine[]) => [...new Map(lines.map((l) => [l.at, l])).values()];

export async function run(stack: DevStack): Promise<void> {
  const app = await scenarioApp(stack, 'acin', readDevVar('TEST_TOKEN'));
  const galaxy = app.galaxy;
  const dev = `${galaxy}.dev`;
  const devUrl = scopeUrlOf(stack, dev);
  const closers: Array<() => void | Promise<void>> = [];
  const failures: string[] = [];
  /** Run one limb's checks, and keep its failure under its name so the limbs after it still run. */
  const limb = async (name: string, checks: () => Promise<void>) => {
    try {
      await checks();
      console.error(`  ✓ ${name}`);
    } catch (e) {
      failures.push(`${name}: ${(e as Error).message}`);
      console.error(`  ✗ ${name}: ${(e as Error).message}`);
    }
  };
  /** The lines `message` logged under `namespace` for this run's `.dev` Star, at `version` when given. */
  const linesOf = (all: DebugLine[], namespace: string, message: string, version?: string) => distinct(all.filter((l) =>
    l.namespace === namespace && l.message === message && l.data.instanceName === dev
    && (version === undefined || l.data.version === version)));
  const installedAt = (version: string) => (all: DebugLine[]) => linesOf(all, 'nebula.Resources.ontology', 'installed', version).length > 0;
  const failedAt = (version: string) => (all: DebugLine[]) => linesOf(all, 'nebula.Resources.ontology', 'onNewOntologyVersion failed', version).length > 0;

  let studio: Driver | undefined;
  try {
    // The owner signs in for real and claims the app, so the browser holds the cookie a page on
    // the `.dev` host refreshes with.
    studio = await connectDriver(stack, { scope: galaxy, email: app.ownerEmail });
    const owner = studio;
    const galaxyCall = <T>(remote: unknown, timeoutMs = 30_000) =>
      owner.client.lmz.callAsync('GALAXY', galaxy, remote as never, { timeoutMs }) as Promise<T>;
    const versions: string[] = [];
    /** Write `index.ts`, build, and return the version the `.dev` page is then served with. */
    const build = async (index: string): Promise<string> => {
      await galaxyCall(owner.client.ctn<Galaxy>().writeSource('src/ontology/index.ts', index));
      const report = await galaxyCall<BuildReportLike>(owner.client.ctn<Galaxy>().buildNow(), BUILD_TIMEOUT_MS);
      assert.ok(report.ontology.ok && report.bundle.ok && report.typeCheck.findings.length === 0,
        `the build should compile, bundle and check clean: ${JSON.stringify(report).slice(0, 600)}`);
      const version = await servedOntologyVersion(stack, dev);
      assert.ok(version && !versions.includes(version), `the build landed no new version: ${version}`);
      versions.push(version);
      return version;
    };
    /** A page on the `.dev` host at `version`, in `tab`, connected, as an app waits on `ready`. */
    const open = async (version: string, tab = owner.browser.context(devUrl), onShouldRefreshUI: () => void = () => {}): Promise<Page> => {
      const page = createNebulaClient({
        baseUrl: devUrl, platformOrigin: stack.baseUrl, ontologyVersion: version,
        fetch: tab.fetch, sessionStorage: tab.sessionStorage, BroadcastChannel: tab.BroadcastChannel,
        onShouldRefreshUI,
      });
      closers.push(() => close(page));
      await page.ready;
      return page;
    };
    const close = async (page: Page) => {
      try { await page.dispose(); } catch { /* already disposed */ }
      try { page.client[Symbol.dispose](); } catch { /* already disposed */ }
    };
    /**
     * `.dev`'s tree right after a build, before any page at `version` calls: once the Star has
     * logged `done` for the landing's install, read through `treeOf`, which pins no version. No ask
     * of the source may name `version`, since the landing handed the Star its row.
     */
    const landed = async (version: string, done: (all: DebugLine[]) => boolean, what: string): Promise<OrgNodes> => {
      await waitForDebugLines(stack, done, what);
      const tree = await treeOf(owner.client, 'STAR', dev);
      const asks = linesOf(debugLines(stack.logs()), 'nebula.Resources.source', 'ask').filter((l) => l.data.pinned === version);
      assert.deepEqual(asks.map((l) => l.data), [], `no call may have asked the source for ${version}, since the landing handed it the row`);
      return tree;
    };
    /** The page after a build: the old one closes and a new one loads at the served version. */
    const reload = async (page: Page, version: string) => {
      await close(page);
      return open(version);
    };

    // ── LIMB 1: the hook creates `lists` ────────────────────────────────────────────────────
    const v1 = await build(indexWith('the app\'s lists', `  await Promise.allSettled([${LISTS}]);`));
    await limb('limb 1 — the landing installed the version on .dev before any page called, and lists is in its tree', async () => {
      const tree = await landed(v1, installedAt(v1), `the Star's install of ${v1} at the landing`);
      assert.equal(tree[LISTS_NODE_ID]?.value?.slug, 'lists', `.dev's tree must hold lists before any page calls: ${JSON.stringify(tree[LISTS_NODE_ID])}`);
    });
    let page = await open(v1);
    await limb('limb 1 — the hook left `lists` under the root in the page\'s tree', async () => {
      assert.ok(await until(30_000, () => nodeIn(page, LISTS_NODE_ID)?.value?.slug === 'lists'),
        `the page's tree never held lists: ${JSON.stringify(nodeIn(page, LISTS_NODE_ID))}`);
      assert.deepEqual(nodeIn(page, LISTS_NODE_ID)?.value?.parents, [ROOT_NODE_ID], 'lists must sit under the root');
    });

    // ── LIMB 2: a rename stands across a build that changes only a comment ──────────────────
    await page.client.orgTree.renameNode(LISTS_NODE_ID, 'groceries');
    const v2 = await build(indexWith('the app\'s lists, with only this comment changed', `  await Promise.allSettled([${LISTS}]);`));
    await limb('limb 2 — the landing installed the version, and .dev\'s tree holds lists renamed', async () => {
      const tree = await landed(v2, installedAt(v2), `the Star's install of ${v2} at the landing`);
      assert.equal(tree[LISTS_NODE_ID]?.value?.slug, 'groceries', `.dev's tree must hold lists as the owner renamed it: ${JSON.stringify(tree[LISTS_NODE_ID])}`);
    });
    page = await reload(page, v2);
    await limb('limb 2 — the page on the new version holds lists still renamed, and the log names the run and the node that differs', async () => {
      assert.ok(await until(30_000, () => nodeIn(page, LISTS_NODE_ID)?.value?.slug === 'groceries'),
        `the page at the new version must hold lists as the owner renamed it: ${JSON.stringify(nodeIn(page, LISTS_NODE_ID))}`);
      const all = await waitForDebugLines(stack, installedAt(v2), `the Star's install of ${v2}`);
      assert.equal(linesOf(all, 'nebula.Resources.hook', 'run', v2).length, 1, 'one run must have installed the version');
      const differs = linesOf(all, 'nebula.Resources.newOntologyVersion', 'node differs', v2);
      assert.deepEqual(differs.map((l) => [l.level, l.data.nodeId, l.data.createdBy]), [['warn', LISTS_NODE_ID, [`system:${dev}`]]],
        `one warn must name lists and the system principal that created it: ${JSON.stringify(differs.map((l) => l.data))}`);
    });

    // ── LIMB 3: a refused create inside `Promise.allSettled` ────────────────────────────────
    const taken = crypto.randomUUID();
    await page.client.orgTree.ensureNode(taken, ROOT_NODE_ID, 'archive', 'Archive');
    const v3 = await build(indexWith('lists, and an archive whose slug is taken',
      `  await Promise.allSettled([${LISTS}, orgTree.ensureNode('${ARCHIVE_NODE_ID}', rootNodeId, 'archive', 'Archive')]);`));
    await limb('limb 3 — the landing installed the version, and .dev\'s tree holds the archive that was there first', async () => {
      const tree = await landed(v3, installedAt(v3), `the Star's install of ${v3} at the landing`);
      assert.equal(tree[taken]?.value?.slug, 'archive', `.dev's tree must hold the archive the owner made: ${JSON.stringify(tree[taken])}`);
      assert.equal(tree[ARCHIVE_NODE_ID], undefined, 'the hook\'s archive must not have been created');
    });
    page = await reload(page, v3);
    await limb('limb 3 — the page reached the version, and the log holds one warn naming ensureNode', async () => {
      assert.ok(await until(30_000, () => nodeIn(page, taken)?.value?.slug === 'archive'),
        `the page at the new version never held the tree: ${JSON.stringify(Object.keys(treeIn(page)))}`);
      assert.equal(nodeIn(page, ARCHIVE_NODE_ID), undefined, 'the hook\'s archive must not have been created');
      const all = await waitForDebugLines(stack, installedAt(v3), `the Star's install of ${v3}`);
      const refused = linesOf(all, 'nebula.Resources.newOntologyVersion', 'call refused', v3);
      assert.deepEqual(refused.map((l) => [l.level, l.data.call, l.data.error?.name]), [['warn', 'ensureNode', 'SlugTakenError']],
        `one warn line must name the refused ensureNode: ${JSON.stringify(refused.map((l) => l.data))}`);
      assert.match(String(refused[0]?.data.error?.message), /archive/, 'the refusal must name the slug');
    });

    // ── LIMB 4: a hook that throws ──────────────────────────────────────────────────────────
    const v4 = await build(indexWith('a node, then a throw',
      `  await orgTree.ensureNode('${MADE_NODE_ID}', rootNodeId, 'made-before-throw', 'Made before the throw');\n  throw new Error('${THROWN}');`));
    await limb('limb 4 — the landing\'s install ran the hook, which threw, and the node it made first is in .dev\'s tree', async () => {
      const tree = await landed(v4, failedAt(v4), `the throw of ${v4}'s hook at the landing`);
      assert.equal(tree[MADE_NODE_ID]?.value?.slug, 'made-before-throw', `.dev's tree must hold the node the hook made before it threw: ${JSON.stringify(tree[MADE_NODE_ID])}`);
    });
    await close(page);
    // One tab, so the reload guard the first load writes in its `sessionStorage` holds for the
    // second, as it does across a browser's reload.
    const tab = owner.browser.context(devUrl);
    let refreshes = 0;
    let first: Page | undefined;
    let second: Promise<Page> | undefined;
    first = await open(v4, tab, () => {
      refreshes++;
      second ??= (async () => { await close(first!); return open(v4, tab, () => { refreshes++; }); })();
    });
    await limb('limb 4 — the throw records nothing: the node stays, the throw is logged, and the page is told the old version after one reload', async () => {
      assert.ok(await until(30_000, () => second !== undefined), 'the first load was never told to reload');
      const reloaded = await second!;
      const told = await reloaded.client.orgTree.open()!.then(() => undefined, (e: Error & { currentVersion?: string }) => e);
      assert.deepEqual([told?.name, told?.currentVersion], ['OntologyStaleError', v3], `the second load must be told stale naming ${v3}: ${told?.message}`);
      assert.equal(refreshes, 1, 'the page must reload once, and the second load must not ask again');
      const old = await open(v3);
      assert.ok(await until(30_000, () => nodeIn(old, MADE_NODE_ID)?.value?.slug === 'made-before-throw'),
        'the node the hook made before it threw must be in the tree');
      // Each run ends in its error line, so the count is complete once the two counts agree.
      const all = await waitForDebugLines(stack, (lines) => {
        const runs = linesOf(lines, 'nebula.Resources.hook', 'run', v4).length;
        return runs > 0 && linesOf(lines, 'nebula.Resources.ontology', 'onNewOntologyVersion failed', v4).length === runs;
      }, `an error line for every run of ${v4}`);
      const runs = linesOf(all, 'nebula.Resources.hook', 'run', v4).length;
      assert.ok(runs <= MAX_RUNS, `the hook ran ${runs} times, more than the ${MAX_RUNS} the landing and the page's sends allow`);
      const thrown = linesOf(all, 'nebula.Resources.ontology', 'onNewOntologyVersion failed', v4);
      assert.deepEqual([...new Set(thrown.map((l) => `${l.level} ${l.data.error?.message}`))], [`error ${THROWN}`], 'each run must log the throw at error');
      assert.equal(linesOf(all, 'nebula.Resources.ontology', 'installed', v4).length, 0, 'a hook that threw must record nothing');
      await close(old);
    });

    // ── LIMB 5: a wipe, then one page load, is a first install ──────────────────────────────
    const v5 = await build(indexWith('the app\'s lists, restored', `  await Promise.allSettled([${LISTS}]);`));
    await limb('limb 5 — the landing installed the version before the wipe', async () => {
      const tree = await landed(v5, installedAt(v5), `the Star's install of ${v5} at the landing`);
      assert.equal(tree[LISTS_NODE_ID]?.value?.slug, 'groceries', `.dev's tree must hold lists as the owner renamed it: ${JSON.stringify(tree[LISTS_NODE_ID])}`);
    });
    // The landing installed v5, so the page that wipes loads at v5.
    const wiper = await open(v5);
    await wiper.client.lmz.callAsync('STAR', dev, wiper.client.ctn<Star>().resources.resetDevData());
    await close(wiper);
    page = await open(v5);
    await limb('limb 5 — after a wipe, one page load brought lists back under its id, as a first install', async () => {
      assert.ok(await until(30_000, () => nodeIn(page, LISTS_NODE_ID)?.value?.slug === 'lists'),
        `the wiped Star's tree must hold lists again, as the hook asks for it: ${JSON.stringify(nodeIn(page, LISTS_NODE_ID))}`);
      // The landing's install of v5 is already in the log, so the wait is for one logged after the
      // wipe: deployed, the page load's lines can arrive minutes after the page holds the tree. Only
      // a wipe after that landing counts, since a leased app's reset wiped `.dev` before the run.
      const landing = linesOf(debugLines(stack.logs()), 'nebula.Resources.ontology', 'installed', v5)[0];
      assert.ok(landing, `no .dev install of ${v5} was logged before this limb`);
      const lastWipe = (all: DebugLine[]) => linesOf(all, 'nebula.Resources.wipe', 'wipe').filter((l) => loggedAfter(l, landing)).at(-1);
      const all = await waitForDebugLines(stack, (lines) => {
        const w = lastWipe(lines);
        return w !== undefined && linesOf(lines, 'nebula.Resources.ontology', 'installed', v5).some((l) => loggedAfter(l, w));
      }, `the Star's install of ${v5} after the wipe`);
      const wipe = lastWipe(all)!;
      const after = linesOf(all, 'nebula.Resources.ontology', 'installed').filter((l) => loggedAfter(l, wipe));
      // A first install names no prior version, which the line writes as `''`.
      assert.deepEqual(after.map((l) => [l.data.version, l.data.prior]), [[v5, '']], `the install after the wipe must be a first install: ${JSON.stringify(after.map((l) => l.data))}`);
    });

    assert.deepEqual(failures, [], `${failures.length ? 'limbs failed' : ''}:\n  ${failures.join('\n  ')}`);
  } finally {
    for (const close of closers.reverse()) { try { await close(); } catch { /* already closed */ } }
    studio?.dispose();
  }
}
