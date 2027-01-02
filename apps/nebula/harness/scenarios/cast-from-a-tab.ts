/**
 * **The agent builds a cast and makes a persona's data through the tabs of whoever asked.**
 *
 * O owns the app, signed up through the rendered screens, with Studio open in a browser. P is a
 * collaborator at the chat floor, invited as a person is, with Studio open in a browser of their
 * own. The app is the scenario's, standing in for earlier turns: the scaffold's `nebula.ts`, a
 * `Deal` type, an `App.vue` that puts its client on `window`, and a `docs/personas.md` whose cast
 * is `gerry` and whose steps are in plain words. Its `src/ontology/index.ts` exports a fixed
 * `onNewOntologyVersion` hook that makes the node `deals` under an id it exports, so no step of
 * the cast creates `deals`.
 *
 * The model is the real one, and what code it writes for `run_in_tab` is its choice. So no limb
 * waits on its wording or reads its code. Each waits on what a run leaves behind: a membership the
 * Worker accepted by mail, a grant in the tree, a stored record. `run-in-tab.test.ts` gates whose
 * Studio is picked, a closed tab and the failures, with the model scripted; `persona-tabs` gates
 * the page's side with no model at all.
 *
 * Limbs, each isolated (`live-scenarios.md` — per limb):
 *
 *  1. **The cast is built from the asker's own tab.** O asks for the cast to be built as the file
 *     says. Gerry's tab comes to open as Gerry with O in `act`, and Gerry holds `write` on the
 *     node `deals`, which the hook made. Every `run_in_tab` call the turn sent to a tab ran under O's claims, O's Studio
 *     heard its tabs answer, and P's Studio heard nothing. *Reds if the Galaxy asks a Studio of
 *     anyone but the person whose post the call is for.* The turn ends its run to wait for a tab and goes on in
 *     another, and on O's page neither its clock nor its steps go back. *Reds if the page goes by the
 *     id of the stream, which each run has its own of.*
 *  2. **A persona's data is made in that persona's tab.** O asks for a deal as Gerry, one the file
 *     does not list, so no earlier turn can have made it. The stored
 *     record of the Deal names Gerry as its subject and O as the actor, and no agent. *Reds if
 *     Studio runs a persona's request in the "me" tab, where the record would name O.* O's Studio was
 *     reloaded first, so Gerry's tab opened for that run with nobody looking at it, and its page has the
 *     size of the page in view. *Reds if a tab out of view is not laid out: a page never in view then
 *     has no width, and the agent reads 0 as the screen's.*
 *  3. **A collaborator's wipe goes through the agent.** P asks for the test data to be wiped and
 *     says nothing of the cast. Limb 2's Deal is gone, every `run_in_tab` call ran under P's
 *     claims, and O's Studio heard nothing more. *Reds if the reset leaves the Star's rows.*
 *     `deals` is back under the same id, since the hook makes it again at the first install
 *     after the wipe. *Reds if the hook does not run again after a wipe.* Whether the same turn
 *     builds the cast again is the model following `define-the-cast` unasked, so it is recorded
 *     and never gated, as is any step of it refused for a node the wipe dropped, made before the
 *     install. When it does, the rebuilt cast is checked: Gerry holds `write` on `deals` again,
 *     and the file's sample Deal is back, made in Gerry's tab with P as the actor.
 *
 * `needsContainer = true` — the app is built in the build container.
 */
import type { BuildReport } from '../../src/build-report';
import assert from 'node:assert/strict';
import { Browser } from '@lumenize/testing';
import { NebulaClient, postsOf } from '@lumenize/resources/client';
import { uniqueTestEmail, waitForEmail, extractMagicLink } from '@lumenize/email-test/client';
import { MESSAGES_NODE_ID, COLLABORATOR_GRANTS, CHAT_MESSAGE_ONTOLOGY_VERSION, StudioClient } from '@lumenize/nebula/client';
import type { Galaxy } from '@lumenize/nebula';
import type { NodeInviteAck } from '@lumenize/resources';
import type { Frame, Page } from 'playwright';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar, treeOf } from '../lib/harness';
import { testSlug } from '../lib/test-scopes';
import { checkedTurnCallsOf } from '../lib/turn-calls';
import { waitForPost, waitForReply } from '../lib/replies';
import { launchChromium, bootStudioVite, instrumentedPage, signUpInBrowser } from '../lib/browser';
import { requireOneTurnOn, turnLinesUntil, type TurnLineLook } from '../lib/studio-chat';
import { askFrame } from '../lib/ask-frame';
import { refreshAccessToken } from '../../test/lib/email-login';
import { waitForDebugLines, loggedAfter, LOG_WAIT_MS, type DebugLine } from '../lib/stdio';
import { ROOT_NODE_ID } from '@lumenize/resources/client';

export const needsContainer = true;

const BUILD_TIMEOUT_MS = 240_000;
/** A real generation that runs code in tabs, and the mail an invite sends, fit well inside this. */
const TURN_TIMEOUT_MS = 300_000;
const COMPOSER = 'Describe a change…';
/** How long a persona's tab may take to open after its invite: the mail's round trip. */
const ACCEPT_BY_MAIL_MS = 90_000;

const APP_VUE = `<script setup lang="ts">
import { client } from './nebula';
(window as unknown as { __client?: unknown }).__client = client;
</script>

<template>
  <main class="p-4"><p data-testid="frame-label">cast-from-a-tab</p></main>
</template>
`;

const DEAL = `
/** @title Deal */
export interface Deal {
  /** @title Title */
  title: string;
  /**
   * @title Stage
   * @index
   */
  stage: 'lead' | 'open' | 'won';
}
`;

/** The node `deals`, which the app's hook makes at every install, under one id across a wipe. */
const DEALS_NODE_ID = '5b0e7c2d-3a1f-4c6b-8d9e-0f1a2b3c4d5e';
/** The ontology folder's `index.ts`: the scaffold's export line, the id, and a hook making the node. */
const INDEX_TS = `import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/** The node every Deal sits under. */
export const DEALS_NODE_ID = '${DEALS_NODE_ID}';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([orgTree.ensureNode(DEALS_NODE_ID, rootNodeId, 'deals', 'Deals')]);
}
`;

/** The Deal limb 2 asks for. The file's own sample data names another, which a turn may make at any time. */
const DEAL_TITLE = 'Initech pilot';
const PERSONAS_MD = `# Personas

## The cast

- \`gerry\` — Gerry Salesperson. Works his own deals.

## Building the cast

1. Invite \`gerry\` onto \`deals\` with \`write\`.

## Sample data

1. As \`gerry\`, add a Deal titled "Acme renewal" at stage \`open\` under \`deals\`.
`;

/** Every `lumenize:ran` a Studio page hears from a frame it holds, kept on its window. */
const HEAR_RUNS = `window.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'lumenize:ran') (window.__ran = window.__ran || []).push({ origin: e.origin, ok: e.data.ok === true });
});`;

type RunAnswer = { ok: boolean; value?: any; error?: string };
type Heard = { origin: string; ok: boolean };
type ToolCall = { round: number; name: string; args?: Record<string, unknown>; result?: { ok?: boolean }; error?: string; claims?: { sub?: string } };
/** An agent message's value, with its turn's calls read from the turn's rounds. */
type Value = { id?: string; content?: string; answers?: string[]; calls?: ToolCall[] };
type FrameRead = { origin: string; sub?: string; actSub?: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (ms: number, check: () => Promise<boolean>): Promise<boolean> => {
  for (const deadline = Date.now() + ms; ;) {
    if (await check()) return true;
    if (Date.now() > deadline) return false;
    await sleep(500);
  }
};

const frameTitle = (tab: string) => tab === 'me' ? 'Preview' : `Preview as ${tab}`;
async function tabFrame(page: Page, tab: string): Promise<Frame | undefined> {
  const handle = await page.locator(`iframe[title="${frameTitle(tab)}"]`).elementHandle().catch(() => null);
  return (await handle?.contentFrame()) ?? undefined;
}
/** What `tab`'s frame holds: its origin, and its client's subject and actor. */
async function readFrame(page: Page, tab: string): Promise<FrameRead | undefined> {
  const frame = await tabFrame(page, tab);
  return frame?.evaluate(() => {
    const c = (window as unknown as { __client?: { claims?: { sub?: string; act?: { sub?: string } } } }).__client;
    return { origin: location.origin, sub: c?.claims?.sub, actSub: c?.claims?.act?.sub };
  }).catch(() => undefined);
}
const heard = (page: Page) => page.evaluate('window.__ran || []') as Promise<Heard[]>;
/** Ask `tab`'s frame to run `code` from Studio's own page, to read what a turn left behind. */
async function askTab(page: Page, tab: string, code: string): Promise<RunAnswer> {
  const answer = await askFrame(page, frameTitle(tab), code);
  if (!answer) throw new Error(`Studio holds no frame titled "${frameTitle(tab)}", or it did not answer in 30 s`);
  return answer;
}

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const universe = testSlug('cast');
  const galaxy = `${universe}.app`;
  const dev = `${galaxy}.dev`;

  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  const devUrl = new URL(vite.scopeUrl(dev));
  const personaHost = (slug: string) => devUrl.hostname.replace(/^dev\./, `${slug}--dev.`);
  const disposers: Array<() => void> = [];
  try {
    // ── O: the app, founded through the rendered sign-up, built once with a cast in its file ──
    const o = await instrumentedPage(browser);
    await o.page.context().addInitScript({ content: HEAR_RUNS });
    await signUpInBrowser(o, vite.viteBaseUrl, { universe, appSlug: 'app', email: uniqueTestEmail(), nickname: 'Olive', testToken });
    await o.page.getByPlaceholder(COMPOSER).waitFor({ state: 'visible', timeout: 60_000 });
    const oCookie = (await o.page.context().cookies()).find((c) => c.name === `__Host-refresh-token.${universe}`);
    assert.ok(oCookie, "O's sign-up set no refresh cookie for the account");
    const oToken = await refreshAccessToken(stack.baseUrl, { refreshToken: oCookie.value, authScope: universe }, galaxy);
    // O's own client, for the source writes and the build. It opens no chat subscription, so the
    // Galaxy never takes it for a Studio tab of O's.
    const driver: Driver = await connectDriver(stack, { scope: galaxy, session: oToken, Client: StudioClient });
    disposers.push(() => driver.dispose());
    const galaxyCall = <T>(chain: unknown, timeoutMs = 30_000): Promise<T> =>
      driver.client.lmz.callAsync('GALAXY', galaxy, chain as any, { timeoutMs }) as Promise<T>;
    const seed = await galaxyCall<string>(driver.client.ctn<Galaxy>().readSource('src/ontology/types.d.ts'));
    await galaxyCall(driver.client.ctn<Galaxy>().writeSource('src/ontology/types.d.ts', seed + DEAL));
    await galaxyCall(driver.client.ctn<Galaxy>().writeSource('src/ontology/index.ts', INDEX_TS));
    await galaxyCall(driver.client.ctn<Galaxy>().writeSource('src/App.vue', APP_VUE));
    await galaxyCall(driver.client.ctn<Galaxy>().writeSource('docs/personas.md', PERSONAS_MD));
    const report = await galaxyCall<BuildReport>(driver.client.ctn<Galaxy>().buildNow({}), BUILD_TIMEOUT_MS);
    assert.ok(report.preview.refreshed && report.bundle.indexSha256, `the build should land: ${report.preview.why}`);
    await o.page.reload({ waitUntil: 'domcontentloaded' });
    assert.ok(await until(60_000, async () => (await readFrame(o.page, 'me'))?.sub === oToken.sub), "O's me tab never showed the app as O");

    // ── P: a collaborator, invited as a person is, with Studio open in a browser of their own ──
    const pEmail = uniqueTestEmail();
    const waiter = waitForEmail({ testToken, to: pEmail, timeout: 120_000 });
    let inviteLink: string;
    try {
      // Sent from a client on Studio's own page, as a person invites from Studio, so the link
      // names that page's origin and P's browser loads Studio from it.
      const studioPage = vite.scopeUrl(galaxy);
      const ctx = new Browser().context(studioPage);
      const inviter = new NebulaClient({
        baseUrl: studioPage, platformOrigin: vite.viteBaseUrl, ontologyVersion: CHAT_MESSAGE_ONTOLOGY_VERSION,
        accessToken: oToken.accessToken, instanceName: `${oToken.sub}.${crypto.randomUUID().slice(0, 8)}`,
        fetch: ctx.fetch, sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
      });
      disposers.push(() => { try { inviter[Symbol.dispose](); } catch { /* already disposed */ } ctx.close(); });
      const ack = await inviter.lmz.callAsync('GALAXY', galaxy,
        inviter.ctn<Galaxy>().resources.invite(CHAT_MESSAGE_ONTOLOGY_VERSION, [{ email: pEmail, grants: COLLABORATOR_GRANTS }]), { timeoutMs: 30_000 }) as NodeInviteAck;
      assert.deepEqual(ack, { accepted: 1, errors: [] }, `invite ack: ${JSON.stringify(ack)}`);
      inviteLink = extractMagicLink(await waiter.emailPromise);
    } finally {
      waiter.cleanup();
    }
    // A link at the Worker's own port would load Studio from a built copy, which a local stack
    // does not serve: Studio is vite's, from source.
    assert.ok(inviteLink.startsWith(vite.viteBaseUrl), `the invite links to ${new URL(inviteLink).origin}, Studio's page is ${vite.viteBaseUrl}`);
    const p = await instrumentedPage(browser);
    await p.page.context().addInitScript({ content: HEAR_RUNS });
    await p.page.goto(inviteLink, { waitUntil: 'domcontentloaded' });
    await p.page.getByTestId('consent-checkbox').check();
    await p.page.getByTestId('consent-nickname').fill('Pat');
    await p.page.getByTestId('consent-accept').click();
    const studioHost = new URL(vite.scopeUrl(galaxy)).hostname;
    await p.page.waitForURL((u) => u.hostname === studioHost, { timeout: 60_000 });
    await p.page.getByPlaceholder(COMPOSER).waitFor({ state: 'visible', timeout: 60_000 });
    // P's own client watches the thread, so the scenario reads each turn's message without
    // opening a chat subscription under O's name.
    const pCookie = (await p.page.context().cookies()).find((c) => c.name.startsWith('__Host-refresh-token.'));
    assert.ok(pCookie, "P's acceptance set no refresh cookie");
    const pToken = await refreshAccessToken(stack.baseUrl,
      { refreshToken: pCookie.value, authScope: pCookie.name.slice('__Host-refresh-token.'.length) }, galaxy);
    assert.notEqual(pToken.sub, oToken.sub);
    const watcher: Driver<StudioClient> = await connectDriver(stack, { scope: galaxy, session: pToken, Client: StudioClient });
    disposers.push(() => watcher.dispose());
    const thread = watcher.client.resources.subscribeCurrent(postsOf(MESSAGES_NODE_ID));
    disposers.push(() => thread[Symbol.dispose]());
    await thread.ready;
    /** What the asker's page showed of the last turn asked for, while it ran. */
    let looks: TurnLineLook[] = [];
    /** O, or `as`, posts `text` from Studio's composer, and the agent's reply comes back. */
    const ask = async (text: string, as: { page: Page; sub: string } = { page: o.page, sub: oToken.sub }): Promise<Value> => {
      const composer = as.page.getByPlaceholder(COMPOSER);
      await composer.fill(text);
      await composer.press('Enter');
      const reply = waitForReply(watcher, thread, await waitForPost(watcher, thread, as.sub, text), TURN_TIMEOUT_MS);
      looks = await turnLinesUntil(as.page, reply);
      const { id, value } = await reply;
      return { ...(value as Value), id, calls: await checkedTurnCallsOf(watcher.client, id, () => treeOf(driver.client, 'STAR', dev)) as ToolCall[] };
    };
    const runsOf = (reply: Value) => (reply.calls ?? []).filter((tc) => tc.name === 'run_in_tab');
    // The calls that were sent to a tab. A call the model shaped wrongly, with no `tab` say, is
    // refused before any tab is asked and records no claims, and the model's choice gates nothing.
    const sentOf = (reply: Value) => runsOf(reply).filter((tc) => !/^invalid run_in_tab args/.test(tc.error ?? ''));
    const describe = (reply: Value) => JSON.stringify((reply.calls ?? []).map((tc) => [tc.name, tc.args?.tab, tc.result?.ok, tc.error?.slice(0, 160)]));
    /** Recorded, never gated: what the model ran in each tab and what came back. */
    const record = (turn: string, reply: Value): void => {
      console.error(`  · ${turn} said: ${(reply.content ?? '').slice(0, 300)}`);
      for (const tc of reply.calls ?? []) {
        if (tc.name !== 'run_in_tab') { console.error(`  · ${turn} ${tc.name} ${JSON.stringify(tc.args?.path ?? '')}${tc.error ? ` ERROR ${tc.error.slice(0, 200)}` : ''}`); continue; }
        console.error(`  · ${turn} run_in_tab ${String(tc.args?.tab)}: ${String(tc.args?.code).replace(/\s+/g, ' ').slice(0, 500)}`);
        console.error(`      → ${(tc.error ? `TOOL ERROR ${tc.error}` : JSON.stringify(tc.result)).slice(0, 400)}`);
      }
    };

    // ── LIMB 1: the cast is built from the asker's own tab ───────────────────────────────────
    const built = await ask('Build the cast as docs/personas.md says. The app is already built, so change no code.');
    const builtRuns = runsOf(built);
    record('turn 1', built);
    assert.ok(builtRuns.some((tc) => tc.result?.ok === true), `the turn ran no code in a tab that returned: ${describe(built)}`);
    assert.ok(sentOf(built).every((tc) => tc.claims?.sub === oToken.sub), `every run_in_tab call sent to a tab must run under O's claims, whose post it names: ${describe(built)}`);
    // The call left the Galaxy, and nothing waited for it: the run that sent it ended, tearing its
    // box down, before the tab's answer reached the call's result handler, and the answer started
    // a run of its own. Each run's teardown names the run, so the turn's first answer sits between
    // two runs' teardowns. A Galaxy that waited for the tab in memory would log none between them.
    const startOf = (all: DebugLine[]) => all.find((l) => l.namespace === 'nebula.Galaxy.turn' && l.message === 'turn started' && l.data.posts?.includes(built.answers?.[0]));
    const answersOf = (all: DebugLine[]) => all.filter((l) => l.namespace === 'nebula.Galaxy.runInTab' && l.message === 'a tab answered' && l.data.instanceName === galaxy)
      .sort((a, b) => (loggedAfter(a, b) ? 1 : -1));
    const runTeardownsOf = (all: DebugLine[]) => all.filter((l) => l.namespace === 'nebula.Galaxy.teardown' && l.data.instanceName === galaxy && typeof l.data.run === 'string');
    const boundary = (all: DebugLine[]) => {
      const start = startOf(all);
      const answer = start && answersOf(all).find((l) => loggedAfter(l, start));
      if (!answer) return undefined;
      const teardowns = runTeardownsOf(all);
      const before = teardowns.filter((l) => loggedAfter(l, start) && loggedAfter(answer, l)).sort((a, b) => (loggedAfter(a, b) ? -1 : 1))[0];
      const after = teardowns.filter((l) => loggedAfter(l, answer)).sort((a, b) => (loggedAfter(a, b) ? 1 : -1))[0];
      return { before, after };
    };
    const lines = await waitForDebugLines(stack, (all) => boundary(all)?.after !== undefined, 'a run\'s teardown after the turn\'s first tab answer', LOG_WAIT_MS);
    const around = boundary(lines)!;
    assert.ok(around.before, 'the run that sent the turn\'s first run_in_tab call must have ended, tearing down, before the tab answered');
    assert.notEqual(around.before.data.run, around.after!.data.run, 'the tab\'s answer must continue the turn in a run of its own');
    // The page follows the turn by the post that began it, so the next run's stream goes on from this one's.
    requireOneTurnOn(looks, "O's");
    const oHeard = await heard(o.page);
    assert.ok(oHeard.length >= builtRuns.filter((tc) => tc.result !== undefined).length,
      `O's Studio must have heard a tab answer each run that returned: heard ${oHeard.length}`);
    assert.ok(oHeard.some((h) => new URL(h.origin).hostname === devUrl.hostname), "O's own page on the dev Star must have answered a run");
    assert.deepEqual(await heard(p.page), [], "P's Studio must have been asked to run nothing");
    // Gerry's tab opens once the Worker has accepted his invite's mail.
    await o.page.getByTestId('tab-gerry').click();
    let gerry: FrameRead | undefined;
    const opened = await until(ACCEPT_BY_MAIL_MS, async () => {
      gerry = await readFrame(o.page, 'gerry');
      if (gerry?.sub !== undefined) return true;
      await o.page.getByTitle('Reload preview').click().catch(() => { /* the button is busy */ });
      await sleep(2_000);
      return false;
    });
    assert.ok(opened, `Gerry's tab never opened, so the turn's code did not invite him at the address his host spells (${JSON.stringify(gerry)})`);
    assert.equal(new URL(gerry!.origin).hostname, personaHost('gerry'));
    assert.notEqual(gerry!.sub, oToken.sub, "Gerry's tab must not hold its opener's token");
    assert.equal(gerry!.actSub, oToken.sub, 'the opener rides in act');
    await o.page.getByTestId('tab-me').click();
    const tree = await askTab(o.page, 'me', `
      const deals = Object.entries(store.resources._OrgNode).find(([, n]) => n?.value && n.value.slug === 'deals');
      return { deals: deals && deals[0], tier: deals && deals[1].value.grants[${JSON.stringify(gerry!.sub)}]?.permission };
    `);
    assert.equal(tree.ok, true, `O's page could not read the tree: ${tree.error}`);
    assert.equal(tree.value.deals, DEALS_NODE_ID, 'the node `deals` must be the one the hook made, under the id it exports');
    assert.equal(tree.value.tier, 'write', 'Gerry must hold `write` on `deals`, as the file says');
    console.error(`  · O's page showed the turn at work in each of ${looks.length} looks, up to ${looks.at(-1)!.clock} and ${looks.at(-1)!.steps} steps`);
    console.error("  ✓ limb 1 — the turn built the cast from O's own tab: Gerry is a member with write on the hook's deals, and P's Studio was asked nothing");

    // ── LIMB 2: a persona's data is made in that persona's tab ────────────────────────────────
    // A reloaded Studio holds the frame of the tab in view alone, so the run opens Gerry's out of view.
    await o.page.reload({ waitUntil: 'domcontentloaded' });
    await o.page.getByPlaceholder(COMPOSER).waitFor({ state: 'visible', timeout: 60_000 });
    assert.ok(await until(60_000, async () => (await readFrame(o.page, 'me'))?.sub !== undefined), "O's own page never came back after the reload");
    assert.equal(await o.page.locator('iframe[title="Preview as gerry"]').count(), 0, 'the control: no frame of Gerry\'s until the run asks for one');
    const made = await ask(`As gerry, add a Deal titled "${DEAL_TITLE}" at stage lead under deals. Change no code.`);
    record('turn 2', made);
    assert.ok(sentOf(made).every((tc) => tc.claims?.sub === oToken.sub), `every run_in_tab call sent to a tab must run under O's claims: ${describe(made)}`);
    const found = await askTab(o.page, 'me', `
      const q = client.resources.subscribeCurrent({ typeName: 'Deal', nodeId: ${JSON.stringify(ROOT_NODE_ID)}, filter: { 'value.stage': 'lead' } });
      await q.ready;
      const out = [];
      for (const id of q.resourceIds) {
        const snap = await client.resources.read('Deal', id);
        out.push({ id, title: snap.value.title, recordedClaims: JSON.parse(JSON.stringify(snap.meta.recordedClaims)) });
      }
      q[Symbol.dispose]();
      return out;
    `);
    assert.equal(found.ok, true, `O's page could not read the Deals: ${found.error}`);
    const deal = (found.value as Array<{ id: string; title: string; recordedClaims: { sub: string; act?: { sub?: string; act?: unknown } } }>)
      .find((d) => d.title === DEAL_TITLE);
    assert.ok(deal, `the turn made no Deal titled "${DEAL_TITLE}" at stage lead: ${JSON.stringify(found.value)} after ${describe(made)}`);
    assert.equal(deal.recordedClaims.sub, gerry!.sub, "the Deal's record must name Gerry, in whose tab it was made");
    assert.equal(deal.recordedClaims.act?.sub, oToken.sub, "the Deal's record must name O, who opened Gerry's tab, as the actor");
    assert.equal(deal.recordedClaims.act?.act, undefined, 'no agent stands behind a write a tab made');
    assert.deepEqual(await heard(p.page), [], "P's Studio must still have been asked to run nothing");
    const size = async (tab: string) => (await askTab(o.page, tab, 'return [innerWidth, innerHeight];')).value as number[];
    const inView = await size('me');
    assert.ok(inView.every((n) => n > 300), `the control: the page in view has a size: ${inView}`);
    assert.deepEqual(await size('gerry'), inView, "Gerry's page, never in view, must have the size of the one in view");
    console.error("  ✓ limb 2 — the turn made Gerry's Deal in Gerry's tab: its record names Gerry, with O as actor and no agent");

    // ── LIMB 3: a collaborator's wipe goes through the agent, which builds the cast again ─────
    const oHeardBefore = (await heard(o.page)).length;
    const pOnDev = await readFrame(p.page, 'me');
    assert.ok(pOnDev?.sub, "P's me tab never showed the app as P");
    const wiped = await ask('Wipe the test data. Change no code.', { page: p.page, sub: pToken.sub });
    record('turn 3', wiped);
    assert.ok(sentOf(wiped).length > 0 && sentOf(wiped).every((tc) => tc.claims?.sub === pToken.sub),
      `every run_in_tab call sent to a tab must run under P's claims, whose post it names: ${describe(wiped)}`);
    assert.equal((await heard(o.page)).length, oHeardBefore, "O's Studio must have been asked to run nothing for P's turn");
    type After = { deals?: string; tier?: string; granted?: number; lastSub?: string; titles: Array<{ id: string; title: string; sub: string; actSub?: string }> };
    const readAfter = async (): Promise<After | undefined> => {
      const read = await askTab(p.page, 'me', `
        const deals = Object.entries(store.resources._OrgNode).find(([, n]) => n?.value && n.value.slug === 'deals');
        const q = client.resources.subscribeCurrent({ typeName: 'Deal', nodeId: ${JSON.stringify(ROOT_NODE_ID)}, filter: {}, allowScan: true });
        await q.ready;
        const titles = [];
        for (const id of q.resourceIds) {
          const snap = await client.resources.read('Deal', id);
          if (snap) titles.push({ id, title: snap.value.title, sub: snap.meta.recordedClaims.sub, actSub: snap.meta.recordedClaims.act && snap.meta.recordedClaims.act.sub });
        }
        q[Symbol.dispose]();
        return {
          deals: deals && deals[0], tier: deals && deals[1].value.grants[${JSON.stringify(gerry!.sub)}]?.permission,
          granted: deals && Object.keys(deals[1].value.grants).length, lastSub: deals && deals[1].meta?.recordedClaims?.sub, titles,
        };
      `);
      return read.ok ? read.value as After : undefined;
    };
    const wipeRuns = runsOf(wiped).length;
    let after = await readAfter();
    // A list at a node P cannot read rejects its `ready`, so a read that answered read the root.
    assert.ok(after, "P's page could not read the tree and the Deals after the wipe, and an empty list would prove nothing about it");
    // By id, never by title: a turn that added the Deal to the cast's steps makes one of the same
    // title again when it builds the cast after the wipe, under a fresh id.
    assert.equal(after.titles.some((d) => d.id === deal.id), false, `limb 2's Deal must be gone after the wipe: ${JSON.stringify(after.titles)}`);
    // The wipe drops every node. The page's next call pinned to the version installs it again,
    // and the hook makes `deals` again under the id it exports.
    if (after.deals !== DEALS_NODE_ID) await until(30_000, async () => (after = await readAfter())?.deals === DEALS_NODE_ID);
    assert.equal(after?.deals, DEALS_NODE_ID, `the hook must make \`deals\` again under its id after the wipe: ${JSON.stringify(after)}`);
    // The hook makes `deals` with no grants, as the host's system principal. A page sees only a
    // node's last writer, so while no grant has been written there, the writer is the hook, and a
    // tab's `ensureNode` of the same id under a dead hook would name the tab's member. Once the
    // cast is built again its grant's snapshot hides the creator, which the finding below records.
    if (after?.granted === 0) {
      assert.match(after.lastSub ?? '', /^system:/, `the hook, as the Star's system principal, must have made \`deals\` after the wipe: ${JSON.stringify(after)}`);
    }
    console.error(`  · limb 3 finding: deals's last writer after the wipe, with ${after?.granted} grant(s) on it: ${after?.lastSub}`);
    // Recorded, never gated: a step of the cast made before that install meets no `deals`.
    const refusedEarly = runsOf(wiped).filter((tc) => /NodeNotFoundError/.test(tc.error ?? JSON.stringify(tc.result ?? {}))).length;
    console.error(`  · limb 3 finding: ${refusedEarly} run_in_tab call(s) refused with NodeNotFoundError`);
    // Recorded, never gated: whether the turn built the cast again, which nothing but the skill asks of it.
    if (wipeRuns > 1) {
      // The grant lands a moment after the invite that carries it.
      await until(ACCEPT_BY_MAIL_MS, async () => {
        after = await readAfter();
        return after?.tier === 'write' && after.titles.some((d) => d.title === 'Acme renewal');
      });
    }
    const rebuilt = after?.tier === 'write' && after.titles.some((d) => d.title === 'Acme renewal');
    console.error(`  · limb 3 finding: the wipe's turn ${rebuilt ? 'built the cast again' : 'did NOT build the cast again'} (${wipeRuns} run_in_tab call(s): ${describe(wiped)})`);
    if (rebuilt) {
      const sample = after!.titles.find((d) => d.title === 'Acme renewal')!;
      assert.deepEqual([sample.sub, sample.actSub], [gerry!.sub, pOnDev.sub], "the file's sample Deal must be made in Gerry's tab, with P as the actor");
    }
    console.error(`  ✓ limb 3 — P's turn wiped the Star under P's claims: limb 2's Deal is gone and the hook made deals again under its id${rebuilt ? ', and the cast it built again names Gerry with P as actor' : ''}`);
  } finally {
    for (const d of disposers.reverse()) { try { d(); } catch { /* already released */ } }
    await browser.close();
    await vite.close();
  }
}
