/**
 * **The `.dev` Star runs the last build that landed, and nothing else reaches a Star (ADR-024).**
 *
 * One app, claimed through the rendered sign-up as a person claims one, so the scenario's builds,
 * rewrites and wipes touch no other scenario's `.dev` Star. The scenario writes `src/ontology/types.d.ts`
 * through the Galaxy's source entry and calls `buildNow`, so no model turn makes it flaky, and every
 * page reads its version from the `nebula-scope` meta the `.dev` page is served with.
 *
 * Limbs, each isolated (`live-scenarios.md` — per limb):
 *
 *  1. **The preview follows the build.** A build adds `dueDate?: string` to `Deal`, and a page
 *     loaded afterwards writes a `Deal` with a due date that commits, with no other step. Studio's
 *     own client, which connects at the Galaxy's host, also runs an op on `.dev` first, so a Galaxy
 *     that recognised the `.dev` Star by the chain's origin rather than its last hop reds here.
 *     Locally the Star's `facet cold load` names the `.dev` Star's own `bundleId`.
 *     *Reds when landing stores no row, when the `.dev` key is the Galaxy's, or when the predicate
 *     reads `callChain[0]`.*
 *  2. **A build whose ontology does not compile moves nothing.** It also changes a visible string
 *     in `App.vue`; the served page and its version stay as they were, and an op at the old version
 *     still runs. Then the types are fixed and a rebuild lands: the version moves and the string
 *     ships. *Reds when `job.ts` runs `vite build` after a failed compile.*
 *  3. **A tenant Star installs nothing a build compiled.** A tenant page pinned to the `.dev`
 *     page's version has its op end `ontology-stale`; locally, the tenant asks its Galaxy, is
 *     answered no row, and installs nothing. *Reds when the Galaxy answers every caller with the
 *     `.dev` row.*
 *  4. **A collaborator wipes `.dev` from their own "Me" tab, and Studio has no Wipe button.** A chat
 *     collaborator has no passage into `.dev` from Studio's page and administers it on its own
 *     host, so a wipe is code their "Me" tab runs, as the agent's `run_in_tab` has it run. A Deal
 *     the owner made reads back before the run and is gone after it. *Reds when Studio shows a
 *     Wipe button, and when the reset leaves the Star's rows.*
 *  5. **A version change on `.dev` counts the rows its validator refuses.** On the wiped Star, five
 *     `Deal`s, two with a `stage`, beside the tree's root and `about` nodes and the empty `_About`
 *     the plane writes, each a row like any other; a build adding an optional field counts 0 of 8,
 *     and a build retyping `stage` counts exactly 2 of 8 (locally, from the Star's log line). *Reds when the
 *     count covers every row or every type.*
 *  6. **A page current at the new version waits out the change without reloading.** A build adds
 *     `Pipeline`, and its `onNewOntologyVersion` holds the install `.dev` is handed at the landing
 *     until the page adds a node. The first page on the new version sends a list subscription
 *     while the Star still holds the old one. Its batch is answered `checking` and sent again until
 *     its retries are spent, and the list waits: 3 s after the subscribe, its `ready` has not
 *     settled. The page then adds the node, and the install closes its connection, since the Star
 *     answered it `checking`. The batch on its next connection fills the list, and a batch naming
 *     two rows follows. The page never calls `onShouldRefreshUI` and sees a `Deal` another client
 *     writes afterwards. The Star refuses the page's batch five times, its first try and its four
 *     retries, and admits none before its `installed` line, as its `nebula.Resources.sync`
 *     `arrived` lines show. *Reds when the install closes only the tabs whose rows it removed,
 *     when the page's batch on its new connection is refused, when a spent `checking` refusal
 *     reloads the page or refuses the list, and when a batch carries no version.*
 *  7. **A wipe drops the page's subscriptions, and the page takes them again.** The page holds
 *     two rows and two lists. Two wipes; after each, the wipe closes the page's connection, the
 *     page calls no `onShouldRefreshUI`, and both lists see `Deal`s written afterwards. The
 *     restore's rows are refused as missing once the Star installs, and the established lists are
 *     answered `checking` and sent again. *Reds when a wipe closes no connection, and when an
 *     established list answered `checking` is not sent again.*
 *  8. **A top-level page on the `.dev` host reloads once per build.** The app's own `nebula.ts`
 *     logs a console line from `onShouldRefreshUI` and reloads; the page is not framed in Studio,
 *     so no Studio asks it to reload. After each of two builds a second client sends one op, so
 *     the Star installs, and closes the page's connection, and the page's restore is refused as
 *     stale, so it logs one line and reloads, once per build. *Reds when an install closes no
 *     connection, and with a guard that records that it reloaded rather than for which version.*
 *     **A store write on a page left on an old version adds one toast with a reload.** A page
 *     opened on the listing app's version holds a `Deal` in its store; after limb 8's two builds
 *     it edits the Deal's title. The entry holds an `OntologyStaleError` as its `writeError`, and
 *     the store's toasts are one, with a reload. A tenant page cannot do this, since a tenant
 *     answers every read stale, `_About` included, so its store holds no entry to edit. *Reds
 *     when the store's hook ignores a stale end, or the toast for it carries no reload.*
 *  9. **On a tenant Star the wait ends, and nothing keeps asking.** A transaction, a read and a
 *     list subscription each end `ontology-stale` within the retry window, and locally the tenant
 *     logs no `ask` in the six seconds after they end. *Reds when an op keeps retrying after its
 *     retries run out.*
 * 10. **A held-back build changes nothing anyone sees.** A clean build lands a visible string; a
 *     build that changes the string and leaves a type finding in `App.vue` is held back, so the
 *     served page keeps the old string and its meta's `buildVersion` stays the clean build's
 *     `indexSha256`. Building again with `{ "preview": true }` serves the new string under the new
 *     digest. Studio's own client, subscribed to `ServedBuild where chat == DEFAULT_CHAT_ID`, reads
 *     the newest row through its render window after each build: the clean build's digest, the
 *     same after the held-back build, and the new one after the previewed rebuild. *Reds when
 *     `.dev` serves `/workspace/dist/`, or reads `buildVersion` from it, and when a landing
 *     records no `ServedBuild`, or records one for a held-back build.*
 *
 * `needsContainer = true` — every build runs in the build container.
 */
import assert from 'node:assert/strict';
import { Browser } from '@lumenize/testing';
import { uniqueTestEmail, waitForEmail, extractMagicLink } from '@lumenize/email-test/client';
import { NebulaClient, ROOT_NODE_ID } from '@lumenize/resources/client';
import { MESSAGES_NODE_ID, COLLABORATOR_GRANTS, CHAT_MESSAGE_ONTOLOGY_VERSION, DEFAULT_CHAT_ID, StudioClient } from '@lumenize/nebula/client';
import type { Galaxy, Star } from '@lumenize/nebula';
import type { NodeInviteAck } from '@lumenize/resources';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar, scopeUrlOf, waitForHost } from '../lib/harness';
import { testSlug } from '../lib/test-scopes';
import { servedOntologyVersion } from '../lib/own-app';
import { clientIdIn, debugLines, loggedAfter, settleForAbsence, waitForDebugLines, type DebugLine } from '../lib/stdio';
import { scenarioApp } from '../lib/kept-apps';
import { launchChromium, bootStudioVite, instrumentedPage, openAppInBrowser } from '../lib/browser';
import { askFrame } from '../lib/ask-frame';
import { foundTenantStar, refreshAccessToken } from '../../test/lib/email-login';
// The store alone, over a page's Client this scenario built, as a page's factory builds one.
import { createNebulaStore } from '../../../../packages/resources/src/frontend/create-nebula-client';

export const needsContainer = true;
/** It builds in its own Galaxy, so on a deployed target it leases a kept app. */
export const needsGalaxy = true;
export const bootVars = { DEBUG: 'nebula.Resources.ontology,nebula.Resources.source,nebula.Resources.sync,nebula.Galaxy.ontology' };

const BUILD_TIMEOUT_MS = 240_000;
const DEAL = `
/** @title Deal */
export interface Deal {
  /** @title Title */
  title: string;
}
`;
const DEAL_DUE = `
/** @title Deal */
export interface Deal {
  /** @title Title */
  title: string;
  /** @title Due date */
  dueDate?: string;
}
`;
const DEAL_STAGE = `
/** @title Deal */
export interface Deal {
  /** @title Title */
  title: string;
  /** @title Due date */
  dueDate?: string;
  /** @title Stage */
  stage?: string;
}
`;
const DEAL_OWNER = DEAL_STAGE.replace('  stage?: string;\n', '  stage?: string;\n  /** @title Owner */\n  owner?: string;\n');
const DEAL_STAGE_NUMBER = DEAL_OWNER.replace('  stage?: string;', '  stage?: number;');
const DEAL_PIPELINE = `${DEAL_OWNER.replace('  owner?: string;\n', '  owner?: string;\n  /**\n   * @title Pipeline\n   * @index\n   */\n  pipeline?: Pipeline;\n')}
/** @title Pipeline */
export interface Pipeline {
  /** @title Name */
  name: string;
}
`;
const DEAL_PIPELINE_B = DEAL_PIPELINE.replace('  pipeline?: Pipeline;\n', '  pipeline?: Pipeline;\n  /** @title Probability */\n  probability?: number;\n');
const DEAL_PIPELINE_C = DEAL_PIPELINE_B.replace('  probability?: number;\n', '  probability?: number;\n  /** @title Region */\n  region?: string;\n');
/** The scaffold's `src/ontology/index.ts`, which exports no hook. */
const INDEX_TS = `export type * from './types';\n`;
/** The node whose presence makes limb 6's hook hold its install. A wipe drops it, so limb 7's
 *  installs of the same version are not held. */
const HOLD_SLUG = 'limb-six-hold';
/** The node limb 6's page adds once it has subscribed, which ends the hold. */
const GO_SLUG = 'limb-six-go';
/**
 * Limb 6's `src/ontology/index.ts`: a hook that holds its install until the page adds a node.
 * The landing hands `.dev` its row at once, so with no hold the install ends before the page's
 * first subscribe arrives, and the Star refuses nothing. The page adds the node 3 s after it
 * subscribes, once its list's `checking` retries are spent, which takes about 2 s. The hook ends
 * 300 ms after it sees the node, so only the install's close can fill the list. The loop stops at 8 s, inside the hook's 10 s bound.
 */
const INDEX_TS_HOLDING = `import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

// Holds the install while the tree has a ${HOLD_SLUG} node and no ${GO_SLUG} node.
export async function onNewOntologyVersion({ orgTree }: NewOntologyVersionContext): Promise<void> {
  const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  for (const started = Date.now(); Date.now() - started < 8_000; await pause(100)) {
    const slugs = Object.values(await orgTree.getState()).map((node) => node.value.slug);
    if (!slugs.includes('${HOLD_SLUG}')) return;
    if (slugs.includes('${GO_SLUG}')) {
      await pause(300);
      return;
    }
  }
}
`;
/** Limb 8's console line, written by the app's own `onShouldRefreshUI` before it reloads. */
const RELOAD_LINE = 'limb-eight-reload';
const NEBULA_TS_LOGGING_RELOADS = `// The scaffold's bootstrap, with an onShouldRefreshUI that says when it reloads.
// @ts-expect-error — vendored at image build, as in the scaffold.
import { createNebulaClient } from '@lumenize/resources/frontend';

const content = document.querySelector('meta[name="nebula-scope"]')?.getAttribute('content') ?? '{}';
const { ontologyVersion } = JSON.parse(content) as { ontologyVersion?: string };

export const { client, store, ready } = createNebulaClient({
  ontologyVersion,
  onShouldRefreshUI: (info: { currentVersion: string }) => {
    console.log(\`${RELOAD_LINE} \${info.currentVersion}\`);
    location.reload();
  },
});

await ready.catch(() => { /* the factory has already acted on it */ });
`;
/** An app whose page holds a list subscription, so the built page runs a client. */
const appListing = (pipelineId: string) => `<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { client } from './nebula';

const ROOT_NODE_ID = '${ROOT_NODE_ID}';
const deals = ref(-1);
onMounted(() => {
  const list = client.resources.subscribeCurrent({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.pipeline': '${pipelineId}' } });
  list.onChange(() => { deals.value = (list.resourceIds ?? []).length; });
});
</script>

<template>
  <main class="p-8"><p data-testid="limb-eight-deals">{{ deals }}</p></main>
</template>
`;
const BROKEN = `\nexport interface Deal {\n  title: string\n`;
const MARK = 'limb-two-visible-string';
const APP_WITH_MARK = `<script setup lang="ts">
import { client } from './nebula';
void client; // a client, so the page answers Studio's requests (limb 4's run)
</script>

<template>
  <main class="p-8"><h1 class="text-2xl font-bold">${MARK}</h1></main>
</template>
`;

/** Limb 10's two strings, and an `App.vue` showing one, with a type finding when `finding`. */
const MARK_LANDED = 'limb-ten-landed-string';
const MARK_HELD = 'limb-ten-held-back-string';
const appShowing = (mark: string, finding = false) => `<script setup lang="ts">
${finding ? "const count: number = 'not a number';\n" : ''}</script>

<template>
  <main class="p-8"><h1 class="text-2xl font-bold">${mark}</h1>${finding ? '<p>{{ count }}</p>' : ''}</main>
</template>
`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Whether `check` holds within `ms`, polled. */
const until = async (ms: number, check: () => boolean): Promise<boolean> => {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) return false;
    await sleep(100);
  }
  return true;
};
/** `'ok'` when `p` settles in time, else what went wrong, so a limb reports rather than hangs. */
const within = async (ms: number, p: Promise<unknown>): Promise<string> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      p.then(() => 'ok', (e: Error) => `${e.name}: ${e.message}`.slice(0, 160)),
      new Promise<string>((r) => { timer = setTimeout(() => r(`no answer in ${ms / 1000} s`), ms); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};
/** How an op that should be refused for its version ended. */
const staleOrNot = (e: unknown) => (e as Error).name === 'OntologyStaleError' ? 'ontology-stale' : `${(e as Error).name}: ${(e as Error).message}`.slice(0, 160);

type BuildReportLike = {
  ontology: { ran: boolean; ok?: boolean; tail?: string };
  typeCheck: { findings: string[] };
  bundle: { ran: boolean; ok?: boolean; why?: string; tail?: string; indexSha256?: string };
  preview: { refreshed: boolean; why: string };
};

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const app = await scenarioApp(stack, 'follow', testToken);
  const galaxy = app.galaxy;
  const universe = galaxy.split('.')[0]!;
  const dev = `${galaxy}.dev`;
  // A dated slug, so the run-start sweep deletes what a leased app keeps of it.
  const tenant = `${galaxy}.${testSlug('t')}`;
  const results: Array<{ name: string; ok: boolean; detail: string }> = [];
  const record = (name: string, ok: boolean, detail: string) => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '✅' : '❌'} ${name.padEnd(64)} ${detail}`);
  };
  /** Record a limb that reads the Worker's logs. */
  const logHalf = async (name: string, check: () => Promise<[boolean, string]>) => {
    const [ok, detail] = await check();
    record(name, ok, detail);
  };

  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  const disposers: Array<() => void> = [];
  try {
    // ── The app: claimed through the rendered sign-up, so the owner's session is a browser's ──
    const owner = await instrumentedPage(browser);
    await openAppInBrowser(owner, vite.viteBaseUrl, app, { nickname: 'Olive', testToken });
    const cookie = (await owner.page.context().cookies()).find((c) => c.name === `__Host-refresh-token.${universe}`);
    assert.ok(cookie, "the owner's sign-up set no refresh cookie for the account");
    const session = { refreshToken: cookie.value, authScope: universe };
    const studioToken = await refreshAccessToken(stack.baseUrl, session, galaxy);
    // Studio's own client class, as Studio's page builds it.
    const studio: Driver = await connectDriver(stack, { scope: galaxy, session: studioToken, Client: StudioClient });
    disposers.push(() => studio.dispose());

    const galaxyCall = <T>(chain: unknown, timeoutMs = 30_000): Promise<T> =>
      studio.client.lmz.callAsync('GALAXY', galaxy, chain as any, { timeoutMs }) as Promise<T>;
    const write = (path: string, content: string) => galaxyCall(studio.client.ctn<Galaxy>().writeSource(path, content));
    const build = (opts: { preview?: boolean } = {}) =>
      galaxyCall<BuildReportLike>(studio.client.ctn<Galaxy>().buildNow(opts), BUILD_TIMEOUT_MS);
    const servedHtml = async (): Promise<string> => (await fetch(`${scopeUrlOf(stack, dev)}/`)).text();
    const servedScript = async (html: string): Promise<string> => {
      const asset = /(assets\/[^"']+\.js)/.exec(html)?.[1];
      return asset ? (await fetch(`${scopeUrlOf(stack, dev)}/${asset}`)).text() : '';
    };
    /** The `buildVersion` the served page's `nebula-scope` meta carries. */
    const servedBuildVersion = (html: string): string | undefined => {
      const content = /<meta name="nebula-scope" content='([^']*)'>/.exec(html)?.[1];
      return content ? (JSON.parse(content.replace(/&#39;/g, "'")) as { buildVersion?: string }).buildVersion : undefined;
    };

    /** A page on `scope`'s host pinned to `version`, as the app's own client is built against it.
     *  Each takes a fresh token from the session, as a page loaded now would: deployed, this run
     *  outlasts one access token. */
    const openPage = async (scope: string, version: string, onShouldRefreshUI?: () => void) => {
      await waitForHost(scopeUrlOf(stack, scope));
      const token = await refreshAccessToken(stack.baseUrl, session, scope);
      const ctx = new Browser().context(scopeUrlOf(stack, scope));
      const client = new NebulaClient({
        baseUrl: scopeUrlOf(stack, scope),
        platformOrigin: stack.baseUrl,
        ontologyVersion: version,
        accessToken: token.accessToken,
        instanceName: `${token.sub}.${crypto.randomUUID().slice(0, 8)}`,
        fetch: ctx.fetch,
        sessionStorage: ctx.sessionStorage,
        BroadcastChannel: ctx.BroadcastChannel,
        onShouldRefreshUI,
      });
      disposers.push(() => { try { client[Symbol.dispose](); } catch { /* already disposed */ } ctx.close(); });
      // As a page's app waits on the factory's `ready` before any component subscribes; an op sent
      // sooner is sent again by the first connection's restore, which hides whether a retry sent it.
      assert.ok(await until(30_000, () => client.connectionState === 'connected'), `a page on ${scope} never connected`);
      return client;
    };
    /** Every `Deal` a page created, in order, so a later limb can subscribe to rows that exist. */
    const createdDeals: string[] = [];
    /** Create one `Deal`, waiting out the Star's first-touch install, which answers stale while its
     *  pull is out; a refusal, or any Error a retry cannot help, returns at once. */
    const createDeal = async (client: NebulaClient, value: Record<string, unknown>, waitMs = 30_000): Promise<string> => {
      const deadline = Date.now() + waitMs;
      const id = crypto.randomUUID();
      let last = '';
      while (Date.now() < deadline) {
        try {
          await client.resources.transaction({ [id]: { op: 'create', typeName: 'Deal', nodeId: ROOT_NODE_ID, value } });
          createdDeals.push(id);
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

    // ── v1: the scaffold's ontology plus `Deal`, built ───────────────────────────────────────
    const seed = await galaxyCall<string>(studio.client.ctn<Galaxy>().readSource('src/ontology/types.d.ts'));
    await write('src/ontology/types.d.ts', seed + DEAL);
    const first = await build();
    assert.ok(first.ontology.ok && first.bundle.ok, `the first build should compile and bundle: ${JSON.stringify(first).slice(0, 600)}`);
    const v1 = await servedOntologyVersion(stack, dev);
    assert.ok(v1, 'the first build landed no version on the `.dev` page');

    // ── LIMB 1: the preview follows the build ────────────────────────────────────────────────
    await write('src/ontology/types.d.ts', seed + DEAL_DUE);
    await build();
    const v2 = await servedOntologyVersion(stack, dev);
    assert.ok(v2 && v2 !== v1, `adding dueDate did not land a new version (v1 ${v1}, now ${v2})`);
    // Studio's client first, so the `.dev` Star asks its Galaxy on a chain whose origin is a Client
    // at the Galaxy's host and whose last hop is the `.dev` Star.
    let studioAnswer = 'never answered';
    for (let attempt = 0; attempt < 40; attempt++) {
      try {
        await studio.client.lmz.callAsync('STAR', dev, studio.client.ctn<Star>().resources.read(v2, crypto.randomUUID()));
        studioAnswer = 'ran';
        break;
      } catch (e) {
        studioAnswer = `${(e as Error).name}: ${(e as Error).message}`.slice(0, 160);
        if (!((e as { checking?: boolean }).checking)) break;
        await sleep(500);
      }
    }
    const page = await openPage(dev, v2);
    const withDue = await createDeal(page, { title: 'Renewal', dueDate: '2026-11-01' });
    record('limb 1 — a page loaded after the build writes a Deal with a due date',
      studioAnswer === 'ran' && withDue === 'committed',
      `Studio's op on .dev ${studioAnswer}; the page's Deal with a due date was ${withDue}`);
    await logHalf("limb 1 — the .dev Star's validator is keyed on its own name", async () => {
      const lines = await waitForDebugLines(stack, (all) => all.some((l) =>
        l.namespace === 'nebula.Resources.ontology' && l.message === 'facet cold load' && l.data.version === v2),
      `a facet cold load for ${v2}`).catch(() => debugLines(stack.logs()));
      const ids = lines.filter((l) => l.message === 'facet cold load' && l.data.version === v2).map((l) => l.data.bundleId);
      return [ids.length > 0 && ids.every((id) => id === `${dev}/${v2}`), `bundleIds for ${v2}: ${JSON.stringify(ids)}`];
    });

    // ── LIMB 2: a build whose ontology does not compile moves nothing ──────────────────────
    const htmlBefore = await servedHtml();
    await write('src/App.vue', APP_WITH_MARK);
    await write('src/ontology/types.d.ts', seed + BROKEN);
    const broken = await build();
    const htmlAfter = await servedHtml();
    const vAfterBroken = await servedOntologyVersion(stack, dev);
    const stillRuns = await createDeal(page, { title: 'still v2', dueDate: '2026-12-01' }, 5_000);
    record('limb 2 — a failed compile moves neither the page nor its types',
      broken.ontology.ok === false && broken.bundle.ran === false
        && htmlAfter === htmlBefore && vAfterBroken === v2 && stillRuns === 'committed',
      `compile ok=${broken.ontology.ok}, bundle ran=${broken.bundle.ran}; page ${htmlAfter === htmlBefore ? 'unchanged' : 'CHANGED'}; ` +
      `version ${vAfterBroken === v2 ? 'unchanged' : `moved to ${vAfterBroken}`}; an op at the old version ${stillRuns}`);
    // Positive control: the fixed types land, and the page that waited for them ships.
    await write('src/ontology/types.d.ts', seed + DEAL_STAGE);
    const fixed = await build();
    const v3 = await servedOntologyVersion(stack, dev);
    const shipped = (await servedScript(await servedHtml())).includes(MARK);
    record('limb 2 — the fixed build lands its types and its page together',
      fixed.ontology.ok === true && fixed.bundle.ok === true && v3 !== undefined && v3 !== v2 && shipped,
      `version ${v3 === v2 ? 'did not move' : `moved to ${v3}`}; the page ${shipped ? 'ships' : 'does NOT ship'} the new string`);

    // ── LIMB 3: a tenant Star installs nothing a build compiled ─────────────────────────────
    const founded = await foundTenantStar({ baseUrl: stack.baseUrl, star: tenant, testToken });
    assert.ok(founded, `${tenant} could not be founded`);
    const tenantPage = await openPage(tenant, v3!);
    const tenantOutcome = await tenantPage.resources.transaction({
      [crypto.randomUUID()]: { op: 'create', typeName: 'Deal', nodeId: ROOT_NODE_ID, value: { title: 'never lands' } },
    }).then(() => 'committed', staleOrNot);
    record('limb 3 — a tenant page pinned to the built version is answered ontology-stale',
      tenantOutcome === 'ontology-stale', `the tenant's op ended ${tenantOutcome}`);
    await logHalf('limb 3 — the tenant asked its Galaxy, got no row, and installed nothing', async () => {
      const lines = await waitForDebugLines(stack, (all) => all.some((l) =>
        l.message === 'ontology pull returned no row' && l.data.instanceName === tenant),
      `the tenant's empty answer`).catch(() => debugLines(stack.logs()));
      const asked = lines.some((l) => l.namespace === 'nebula.Resources.source' && l.message === 'ask' && l.data.instanceName === tenant);
      const answered = lines.some((l) => l.message === 'ontology pull returned no row' && l.data.instanceName === tenant);
      const installed = lines.filter((l) => l.message === 'installed' && l.data.instanceName === tenant).length;
      return [asked && answered && installed === 0, `asked ${asked}, answered no row ${answered}, installs ${installed}`];
    });

    // ── LIMB 4: a collaborator wipes `.dev` from their own "Me" tab ──────────────────────────
    // The collaborator is invited the way a person is invited from Studio: from a client on
    // Studio's own page, so the link names the page a person would be on, and followed as sent.
    const austenEmail = uniqueTestEmail();
    const waiter = waitForEmail({ testToken, to: austenEmail, timeout: 120_000 });
    let inviteLink: string;
    try {
      const studioPage = vite.scopeUrl(galaxy);
      const ctx = new Browser().context(studioPage);
      const inviter = new NebulaClient({
        baseUrl: studioPage, platformOrigin: vite.viteBaseUrl, ontologyVersion: CHAT_MESSAGE_ONTOLOGY_VERSION,
        accessToken: studioToken.accessToken, instanceName: `${studioToken.sub}.${crypto.randomUUID().slice(0, 8)}`,
        fetch: ctx.fetch, sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
      });
      disposers.push(() => { try { inviter[Symbol.dispose](); } catch { /* already disposed */ } ctx.close(); });
      const ack = await inviter.lmz.callAsync('GALAXY', galaxy,
        inviter.ctn<Galaxy>().resources.invite(CHAT_MESSAGE_ONTOLOGY_VERSION, [{ email: austenEmail, grants: COLLABORATOR_GRANTS }]), { timeoutMs: 30_000 }) as NodeInviteAck;
      assert.deepEqual(ack, { accepted: 1, errors: [] }, `invite ack: ${JSON.stringify(ack)}`);
      inviteLink = extractMagicLink(await waiter.emailPromise);
    } finally {
      waiter.cleanup();
    }
    assert.ok(inviteLink.startsWith(vite.viteBaseUrl), `the invite links to ${new URL(inviteLink).origin}, Studio's page is ${vite.viteBaseUrl}`);
    const austen = await instrumentedPage(browser);
    await austen.page.goto(inviteLink, { waitUntil: 'domcontentloaded' });
    await austen.page.getByTestId('consent-checkbox').check();
    await austen.page.getByTestId('consent-nickname').fill('Austen');
    await austen.page.getByTestId('consent-accept').click();
    const studioHost = new URL(vite.scopeUrl(galaxy)).hostname;
    await austen.page.waitForURL((u) => u.hostname === studioHost, { timeout: 60_000 });

    // Studio has no Wipe button: a wipe goes through the agent, which runs it in the asker's tab.
    await austen.page.getByTestId('studio-app-name').waitFor({ state: 'visible', timeout: 60_000 });
    const wipeButtons = await austen.page.getByRole('button', { name: 'Wipe' }).count();
    // A Deal to lose, made and read back by the owner.
    const witness = await openPage(dev, v3!);
    assert.equal(await createDeal(witness, { title: 'to be wiped' }), 'committed', 'the Deal limb 4 wipes was not created');
    const doomed = createdDeals[createdDeals.length - 1]!;
    const dealIs = async (): Promise<string> => witness.resources.read('Deal', doomed)
      .then((snap) => snap === null ? 'absent' : 'present', (e: Error) => `error: ${e.message}`);
    const before = await dealIs();
    // The same message Studio posts for `run_in_tab`, from the collaborator's own Studio page to
    // its "Me" frame. Asked again while the frame's page is still loading, which answers nothing.
    const askMe = (code: string) => askFrame(austen.page, 'Preview', code, 10_000);
    let ran: Awaited<ReturnType<typeof askMe>> = null;
    for (const deadline = Date.now() + 90_000; ran === null && Date.now() < deadline;) {
      ran = await askMe(`await client.resources.resetDevData(); return 'wiped';`);
    }
    let after = await dealIs();
    for (const deadline = Date.now() + 30_000; after !== 'absent' && Date.now() < deadline;) {
      await sleep(500);
      after = await dealIs();
    }
    record('limb 4 — Studio shows a collaborator no Wipe button', wipeButtons === 0, `${wipeButtons} Wipe button(s) on the collaborator's Studio`);
    record('limb 4 — the collaborator\'s "Me" tab wiped .dev: the owner\'s Deal read back before and is gone after',
      before === 'present' && ran?.ok === true && ran.value === 'wiped' && after === 'absent',
      `before ${before}; the run answered ${JSON.stringify(ran)}; after ${after}`);

    // ── LIMB 5: a version change on `.dev` counts the rows its validator refuses ────────────
    // Limb 4's wipe left the Star holding only what the plane writes, the root and `about` nodes
    // and the empty `_About`, so these five make eight rows.
    const seeded = await openPage(dev, v3!);
    for (const value of [
      { title: 'a', stage: 'won' }, { title: 'b', stage: 'lost' }, { title: 'c' }, { title: 'd' }, { title: 'e' },
    ]) assert.equal(await createDeal(seeded, value), 'committed', `seeding ${value.title} failed`);
    /** Build `types`, open a page on the version it lands, and read the count its install logs. */
    const countAfter = async (types: string): Promise<{ version: string; line: string }> => {
      await write('src/ontology/types.d.ts', seed + types);
      await build();
      const version = (await servedOntologyVersion(stack, dev))!;
      const reader = await openPage(dev, version);
      // A read, so the op that makes the Star install adds no row to what the next count checks.
      await reader.resources.read('Deal', crypto.randomUUID()).catch(() => null);
      const lines = await waitForDebugLines(stack, (all) => all.some((l) =>
        l.message === 'rows failing the new version' && l.data.instanceName === dev && l.data.version === version),
      `the count for ${version}`).catch(() => debugLines(stack.logs()));
      const hit = lines.find((l) => l.message === 'rows failing the new version' && l.data.instanceName === dev && l.data.version === version);
      return { version, line: hit ? `${hit.data.failing} of ${hit.data.checked}` : 'no count logged' };
    };
    const control = await countAfter(DEAL_OWNER);
    const retyped = await countAfter(DEAL_STAGE_NUMBER);
    await logHalf('limb 5 — an added optional field counts 0 of 8, and retyping stage counts 2 of 8', async () => [
      control.line === '0 of 8' && retyped.line === '2 of 8',
      `adding owner: ${control.line}; retyping stage: ${retyped.line}`,
    ]);

    // ── LIMB 6: a page current at the new version waits out the change without reloading ─────
    const pipelineId = crypto.randomUUID();
    const pipelineQuery = { typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.pipeline': pipelineId } };
    /** A `Pipeline` at `pipeline` and one `Deal` in it, from `client`; returns the Deal's id and outcome. */
    const writePiped = async (client: NebulaClient, pipeline = pipelineId): Promise<[string, string]> => {
      const deal = crypto.randomUUID();
      const outcome = await client.resources.transaction({
        [pipeline]: { op: 'create', typeName: 'Pipeline', nodeId: ROOT_NODE_ID, value: { name: 'Sales' } },
        [deal]: { op: 'create', typeName: 'Deal', nodeId: ROOT_NODE_ID, value: { title: 'piped', pipeline } },
      }).then(() => 'committed', (e: Error) => `${e.name}: ${e.message}`.slice(0, 160));
      return [deal, outcome];
    };
    await write('src/ontology/types.d.ts', seed + DEAL_PIPELINE);
    await write('src/ontology/index.ts', INDEX_TS_HOLDING);
    await studio.client.lmz.callAsync('STAR', dev, studio.client.ctn<Star>().resources.orgTree().ensureNode(
      crypto.randomUUID(), ROOT_NODE_ID, HOLD_SLUG, 'Limb 6 holds its install'), { timeoutMs: 30_000 });
    const pipelineBuild = await build();
    // It must land: a held-back build leaves the page on the old version, where no op is refused.
    assert.ok(pipelineBuild.bundle.ok && pipelineBuild.preview.refreshed,
      `the Pipeline build should land: ${JSON.stringify({ preview: pipelineBuild.preview, findings: pipelineBuild.typeCheck.findings }).slice(0, 600)}`);
    const vP = (await servedOntologyVersion(stack, dev))!;
    let refreshes = 0;
    const current = await openPage(dev, vP, () => { refreshes++; });
    // The landing handed `.dev` the new row, and its hook holds the install until the go node
    // exists, so the list's batch arrives while the Star still holds the old version. It is
    // answered `checking` and sent again until its retries are spent, and the list then waits for
    // the install. A hold that ended inside the retries would fill the list by a retry, and the
    // close would prove nothing, so the second half below counts the refusals.
    const list = current.resources.subscribeCurrent(pipelineQuery);
    const waiting = await within(3_000, list.ready);
    assert.equal(waiting, 'no answer in 3 s', `the list must wait out the install once its checking retries are spent: its first read ended ${waiting}`);
    // Sent from Studio's client, whose call to the Star carries no version, so it runs during the
    // install. The page's own tree write carries its version and would wait for the install it is
    // meant to end. The install then closes the page's connection, since the Star answered it
    // `checking`, and the restore on its next connection reads the list.
    await studio.client.lmz.callAsync('STAR', dev, studio.client.ctn<Star>().resources.orgTree().ensureNode(
      crypto.randomUUID(), ROOT_NODE_ID, GO_SLUG, 'Limb 6 lets its install end'), { timeoutMs: 30_000 });
    const filled = await within(30_000, list.ready);
    const rows = createdDeals.slice(-2).map((id) => current.resources.subscribe('Deal', id));
    const rowsTaken = await within(30_000, Promise.all(rows.map((r) => r.snapshot)));
    const taken = rowsTaken !== 'ok' ? `the rows: ${rowsTaken}` : 'ok';
    const writer = await openPage(dev, vP);
    const [piped, wrotePiped] = await writePiped(writer);
    const sawPiped = await until(15_000, () => (list.resourceIds ?? []).includes(piped));
    record('limb 6 — a page on the new version takes its list after the install, with no reload',
      filled === 'ok' && taken === 'ok' && wrotePiped === 'committed' && sawPiped && refreshes === 0,
      `its list ${filled}; its rows ${taken}; another client's Deal ${wrotePiped}, ${sawPiped ? 'seen' : 'NOT seen'} on its list; ` +
      `onShouldRefreshUI calls ${refreshes}`);
    await logHalf("limb 6 — the Star refused the page's batch until its install, and admitted every batch after it", async () => {
      const id = current.lmz.instanceName;
      const rowIds = createdDeals.slice(-2);
      // Each batch's first page, refused or not.
      const mine = (all: ReturnType<typeof debugLines>) => all.filter((l) => l.namespace === 'nebula.Resources.sync'
        && l.message === 'arrived' && l.data.page === 'first' && clientIdIn(l.data) === id);
      const namesRows = (l: DebugLine) => rowIds.every((r) => ((l.data.resources as string[] | undefined) ?? []).includes(r));
      // The install is logged by another invocation than the batches, which a deployed capture can
      // deliver later, so the wait is for both.
      const isInstall = (l: DebugLine) => l.message === 'installed' && l.data.instanceName === dev && l.data.version === vP;
      const lines = await waitForDebugLines(stack, (all) => mine(all).some((l) => l.data.stale === false && namesRows(l))
        && all.some(isInstall), "the page's admitted batch naming its rows, and the install").catch(() => debugLines(stack.logs()));
      const install = lines.find(isInstall);
      const admitted = mine(lines).filter((l) => l.data.stale === false);
      // Counted by when each was logged, since a deployed capture can hold one line twice.
      const refused = new Set(mine(lines).filter((l) => l.data.stale === true).map((l) => l.at));
      const after = install !== undefined && admitted.every((l) => loggedAfter(l, install));
      const rows = admitted.some(namesRows);
      // The first try and each of the Client's four `checking` retries (`CHECKING_RETRY_LIMIT`), so
      // the hold outlasted the retries.
      return [install !== undefined && admitted.length >= 1 && rows && refused.size >= 5 && after,
        `installed ${install ? 'logged' : 'NOT logged'}; the page's batch refused ${refused.size}×; ` +
        `${admitted.length} admitted, ${after ? 'all after the install' : 'SOME BEFORE the install'}, ${rows ? 'one naming both rows' : 'NONE naming both rows'}`];
    });
    // ── LIMB 7: a wipe drops the page's subscriptions, and the page takes them again ─────────
    // The page holds the two rows from limb 6, its list, and a second list with a Deal in it, so a
    // wipe's restore sends the rows, which the wiped Star refuses as missing once it installs, and
    // the established lists, which are answered `checking` until then and sent again.
    const pipeline2 = crypto.randomUUID();
    const list2 = current.resources.subscribeCurrent({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.pipeline': pipeline2 } });
    const [first2] = await writePiped(writer, pipeline2);
    const list2Ready = await within(30_000, list2.ready);
    const list2Saw = await until(15_000, () => (list2.resourceIds ?? []).includes(first2));
    assert.ok(list2Ready === 'ok' && list2Saw, `the second list never took its first Deal (${list2Ready})`);
    for (const round of [1, 2]) {
      await studio.client.lmz.callAsync('STAR', dev, studio.client.ctn<Star>().resources.resetDevData(), { timeoutMs: 30_000 });
      // The wipe left no Deals, so an empty list is that list answered again.
      const wiped = Date.now();
      const retaken = await until(15_000, () => (list.resourceIds ?? []).length === 0 && (list2.resourceIds ?? []).length === 0);
      const retakenMs = Date.now() - wiped;
      const [deal, wrote] = await writePiped(writer);
      const [deal2, wrote2] = await writePiped(writer, pipeline2);
      const saw = await until(30_000, () => (list.resourceIds ?? []).includes(deal) && (list2.resourceIds ?? []).includes(deal2));
      record(`limb 7 — after wipe ${round}, both of the page's lists see Deals written afterwards, with no reload`,
        retaken && wrote === 'committed' && wrote2 === 'committed' && saw && refreshes === 0,
        `lists ${retaken ? `answered again in ${retakenMs} ms` : `NOT answered again within 15 s (${(list.resourceIds ?? []).length}, ${(list2.resourceIds ?? []).length} ids)`}; ` +
        `Deals ${wrote}/${wrote2}, ${saw ? 'seen' : 'NOT seen'}; onShouldRefreshUI calls ${refreshes}`);
    }

    // ── LIMB 8: a top-level page on the `.dev` host reloads once per build ───────────────────
    await write('src/nebula.ts', NEBULA_TS_LOGGING_RELOADS);
    await write('src/App.vue', appListing(pipelineId));
    // Limb 6's hook is dropped here, so the installs this limb waits on are not held.
    await write('src/ontology/index.ts', INDEX_TS);
    const appBuild = await build();
    // It must land too: a type finding holds a build back from `.dev`, and the page below would
    // then wait on an app `.dev` never served.
    assert.ok(appBuild.bundle.ok && appBuild.preview.refreshed,
      `the listing app should bundle and land: ${JSON.stringify({ preview: appBuild.preview, findings: appBuild.typeCheck.findings }).slice(0, 600)}`);
    // In the owner's browser, beside Studio's page and not framed by it.
    const top = await owner.page.context().newPage();
    const reloadLines: string[] = [];
    let loads = 0;
    top.on('console', (m) => { if (m.text().startsWith(`${RELOAD_LINE} `)) reloadLines.push(m.text().slice(RELOAD_LINE.length + 1)); });
    top.on('load', () => { loads++; });
    const deals = top.getByTestId('limb-eight-deals');
    await top.goto(`${vite.scopeUrl(dev)}/`, { waitUntil: 'domcontentloaded' });
    await deals.filter({ hasText: /^\d+$/ }).waitFor({ state: 'visible', timeout: 60_000 });
    // A page on the listing app's version, which the top page's load had `.dev` install, holding
    // one Deal in its store through the two builds below.
    const vApp = (await servedOntologyVersion(stack, dev))!;
    let heldRefreshes = 0;
    const oldPage = await openPage(dev, vApp, () => { heldRefreshes++; });
    const { store: heldStore } = createNebulaStore(oldPage);
    type DealEntry = { value?: { title: string }; writeError?: Error };
    const [heldDeal, heldWrote] = await writePiped(oldPage, crypto.randomUUID());
    const heldEntry = () => (heldStore.resources as Record<string, Record<string, DealEntry> | undefined>).Deal?.[heldDeal];
    const heldSub = oldPage.resources.subscribe('Deal', heldDeal);
    const heldReady = heldWrote === 'committed' && await within(30_000, heldSub.snapshot) === 'ok'
      && await until(15_000, () => heldEntry()?.value !== undefined);
    const builtFor8: string[] = [];
    for (const types of [DEAL_PIPELINE_B, DEAL_PIPELINE_C]) {
      const loadsBefore = loads;
      await write('src/ontology/types.d.ts', seed + types);
      await build();
      const version = (await servedOntologyVersion(stack, dev))!;
      builtFor8.push(version);
      // A second client on the new version, so the Star installs it and closes the page's connection.
      const nudge = await openPage(dev, version);
      await nudge.resources.read('Deal', crypto.randomUUID()).catch(() => null);
      await until(30_000, () => reloadLines.includes(version) && loads > loadsBefore);
      await deals.filter({ hasText: /^\d+$/ }).waitFor({ state: 'visible', timeout: 60_000 }).catch(() => { /* reported below */ });
    }
    await sleep(3_000); // a second reload for the same version would arrive within this
    record('limb 8 — a top-level page on the .dev host reloads once per build',
      JSON.stringify(reloadLines) === JSON.stringify(builtFor8) && loads === 1 + builtFor8.length,
      `reload lines ${JSON.stringify(reloadLines)} for builds ${JSON.stringify(builtFor8)}; ${loads} loads`);
    await top.close();
    // Mutation: the store's hook ignores a stale end → no toast and no writeError → reds.
    // Mutation: the stale end's toast carries no reload → reds.
    if (!heldReady) {
      record('limb 8 — a store write on a page left on an old version adds one toast with a reload', false,
        `the page never held its Deal: ${heldWrote}`);
    } else {
      const rewritten = Date.now();
      heldEntry()!.value!.title = 'edited on an old version';
      const ended = await until(30_000, () => heldEntry()?.writeError !== undefined);
      const toasts = heldStore.lmz.toasts as Array<{ message: string; color: string; reload?: true }>;
      record('limb 8 — a store write on a page left on an old version adds one toast with a reload',
        ended && heldEntry()!.writeError!.name === 'OntologyStaleError'
          && toasts.length === 1 && toasts[0]!.reload === true && toasts[0]!.color === 'warning',
        `writeError ${heldEntry()?.writeError?.name ?? 'none'} after ${Date.now() - rewritten} ms; toasts ${JSON.stringify(toasts)}; ` +
        `onShouldRefreshUI calls ${heldRefreshes}`);
    }

    // ── LIMB 9: on a tenant Star the wait ends, and nothing keeps asking ────────────────────
    const quiet = await openPage(tenant, builtFor8.at(-1)!);
    /** A batch with no version, reading one id once: the tenant logs its arrival and asks nobody, so it fences the log. */
    const fence = () => {
      const topic = crypto.randomUUID();
      quiet.lmz.call('STAR', tenant, quiet.ctn<Star>().resources.sync('', { subscriptions: [{ resourceId: topic, readOnce: true }] }),
        quiet.ctn().logRefusal('fence'), { onErrorOnly: true });
      return topic;
    };
    const fences = [fence()];
    const started = Date.now();
    // Held, so a restore of the page's subscriptions would send it again and ask the Galaxy.
    const tenantList = quiet.resources.subscribeCurrent(pipelineQuery).ready.then(() => 'answered', staleOrNot);
    const tenantWrite = quiet.resources.transaction({
      [crypto.randomUUID()]: { op: 'create', typeName: 'Deal', nodeId: ROOT_NODE_ID, value: { title: 'never lands' } },
    }).then(() => 'committed', staleOrNot);
    const tenantRead = quiet.resources.read('Deal', crypto.randomUUID()).then(() => 'read', staleOrNot);
    const ended: string[] = [];
    const settled9 = await within(20_000, Promise.all([tenantWrite, tenantRead, tenantList]).then((all) => { ended.push(...all); }));
    const took = Date.now() - started;
    record('limb 9 — on a tenant Star a write, a read and a list end ontology-stale within the retry window',
      settled9 === 'ok' && ended.every((k) => k === 'ontology-stale') && took < 12_000,
      `${settled9 === 'ok' ? `the write, the read and the list ended ${JSON.stringify(ended)}` : settled9}, in ${took} ms`);
    fences.push(fence());
    await sleep(6_000);
    fences.push(fence());
    await logHalf('limb 9 — the tenant asked while the ops retried, and not once in the six seconds after', async () => {
      const fenceIn = (all: ReturnType<typeof debugLines>, topic: string) => all.find((l) =>
        l.namespace === 'nebula.Resources.sync' && l.message === 'arrived' && ((l.data.resources as string[] | undefined) ?? []).includes(topic));
      // Each fence is its own invocation, so a deployed capture can deliver them out of order: wait for
      // all three, then settle, since "not once after" is a count of lines that must be absent.
      await waitForDebugLines(stack, (all) => fences.every((t) => fenceIn(all, t) !== undefined), 'all three fences')
        .catch(() => undefined);
      await settleForAbsence();
      const lines = debugLines(stack.logs());
      const [f0, f1, f2] = fences.map((t) => fenceIn(lines, t));
      if (f0 === undefined || f1 === undefined || f2 === undefined) return [false, `fences logged at ${JSON.stringify([f0?.at, f1?.at, f2?.at])}`];
      const asks = lines.filter((l) => l.namespace === 'nebula.Resources.source' && l.message === 'ask' && l.data.instanceName === tenant);
      const during = asks.filter((l) => loggedAfter(l, f0) && loggedAfter(f1, l)).length;
      const after = asks.filter((l) => loggedAfter(l, f1) && loggedAfter(f2, l)).length;
      return [during >= 1 && after === 0, `${during} asks while the ops retried, ${after} in the six seconds after`];
    });

    // ── LIMB 10: a held-back build changes nothing anyone sees ──────────────────────────────
    // Last, because a build left with a finding holds back every build after it.
    const served = studio.client.resources.subscribeCurrent({
      typeName: 'ServedBuild', nodeId: MESSAGES_NODE_ID, filter: { 'value.chat': DEFAULT_CHAT_ID },
    });
    disposers.push(() => served[Symbol.dispose]());
    await within(30_000, served.ready);
    /** The newest `ServedBuild`'s build: the one with the latest write, as Studio reads it, since a
     *  query's ids carry no order. Every row here is `.dev`'s, so the newest is `.dev`'s newest. */
    const newestServed = async (): Promise<string | undefined> => {
      let newest: { validFrom: string; buildVersion?: string } | undefined;
      for (const id of (served.resourceIds ?? [])) {
        const snap = await studio.client.resources.read('ServedBuild', id) as { value?: { buildVersion?: string }; meta: { validFrom: string } } | null;
        if (snap && (!newest || snap.meta.validFrom > newest.validFrom)) newest = { validFrom: snap.meta.validFrom, buildVersion: snap.value?.buildVersion };
      }
      return newest?.buildVersion;
    };
    /** The newest row once it names `want`, or what it named when the wait ran out. */
    const servedAfter = async (want: string | undefined): Promise<string | undefined> => {
      const deadline = Date.now() + 15_000;
      let seen = await newestServed();
      while (seen !== want && Date.now() < deadline) {
        await sleep(250);
        seen = await newestServed();
      }
      return seen;
    };
    await write('src/App.vue', appShowing(MARK_LANDED));
    const clean = await build();
    const servedClean = await servedAfter(clean.bundle.indexSha256);
    const rowsAfterClean = (served.resourceIds ?? []).length;
    const cleanHtml = await servedHtml();
    assert.ok(clean.preview.refreshed && clean.bundle.indexSha256 && servedBuildVersion(cleanHtml) === clean.bundle.indexSha256,
      `the clean build should land and be served: ${JSON.stringify(clean.preview)}, meta ${servedBuildVersion(cleanHtml)}`);
    await write('src/App.vue', appShowing(MARK_HELD, true));
    const held = await build();
    await sleep(3_000); // a row the held-back build wrongly recorded would arrive within this
    const servedHeld = await newestServed();
    const heldHtml = await servedHtml();
    const heldScript = await servedScript(heldHtml);
    record('limb 10 — a build with a type finding is held back, and .dev serves the last landing',
      held.typeCheck.findings.length > 0 && held.bundle.ok === true && held.preview.refreshed === false
        && heldScript.includes(MARK_LANDED) && !heldScript.includes(MARK_HELD)
        && servedBuildVersion(heldHtml) === clean.bundle.indexSha256 && held.bundle.indexSha256 !== clean.bundle.indexSha256,
      `${held.typeCheck.findings.length} findings, bundle ok=${held.bundle.ok}; preview ${JSON.stringify(held.preview)}; ` +
      `the page shows ${heldScript.includes(MARK_HELD) ? 'the HELD string' : heldScript.includes(MARK_LANDED) ? 'the landed string' : 'neither string'}; ` +
      `meta buildVersion ${servedBuildVersion(heldHtml) === clean.bundle.indexSha256 ? "is the clean build's" : `is ${servedBuildVersion(heldHtml)}`}`);
    const previewed = await build({ preview: true });
    const servedPreviewed = await servedAfter(previewed.bundle.indexSha256);
    const previewedHtml = await servedHtml();
    const previewedScript = await servedScript(previewedHtml);
    record('limb 10 — building again with { "preview": true } serves the new string under the new digest',
      previewed.preview.refreshed === true && previewedScript.includes(MARK_HELD)
        && previewed.bundle.indexSha256 !== clean.bundle.indexSha256 && servedBuildVersion(previewedHtml) === previewed.bundle.indexSha256,
      `preview ${JSON.stringify(previewed.preview)}; the page ${previewedScript.includes(MARK_HELD) ? 'shows' : 'does NOT show'} the new string; ` +
      `meta buildVersion ${servedBuildVersion(previewedHtml) === previewed.bundle.indexSha256 ? "is the new build's" : `is ${servedBuildVersion(previewedHtml)}`}`);
    // The previewed landing is the barrier: once its row is the newest, a row the held-back build
    // recorded, however late it arrived, is among the rows listed. Counted rather than matched by
    // digest, since the previewed rebuild of the same source has the held-back build's digest.
    const heldRecorded = (served.resourceIds ?? []).length !== rowsAfterClean + 1;
    record("limb 10 — Studio's ServedBuild names each landing, and not the held-back build",
      servedClean === clean.bundle.indexSha256 && servedHeld === clean.bundle.indexSha256
        && servedPreviewed === previewed.bundle.indexSha256 && !heldRecorded,
      `newest row after the clean build ${servedClean === clean.bundle.indexSha256 ? 'names it' : `names ${servedClean}`}; ` +
      `after the held-back build ${servedHeld === clean.bundle.indexSha256 ? 'still the clean one' : `names ${servedHeld}`}; ` +
      `after the previewed rebuild ${servedPreviewed === previewed.bundle.indexSha256 ? 'names it' : `names ${servedPreviewed}`}; ` +
      `${(served.resourceIds ?? []).length - rowsAfterClean} row(s) since the clean build, one expected`);

    const open = results.filter((r) => !r.ok);
    assert.equal(open.length, 0,
      `${open.length} of ${results.length} properties do not hold:\n` + open.map((r) => `  - ${r.name}: ${r.detail}`).join('\n'));
  } finally {
    for (const d of disposers) { try { d(); } catch { /* already released */ } }
    await browser.close();
    await vite.close();
  }
}
