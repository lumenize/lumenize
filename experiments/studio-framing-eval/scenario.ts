/**
 * **Studio framing eval: the real Studio agent and a simulated user-developer talk about a big app.**
 *
 * `README.md` here is the brief. O signs up through the rendered screens and types into Studio's
 * composer, as `shared-lists-turn` does. P is a collaborator whose client watches the thread, so the
 * scenario reads each reply without opening a chat subscription under O's name. O's posts are written
 * by the simulator (`lib/llm.ts`, `lib/persona.ts`), which sees the agent's message and, after a turn
 * that landed a build, a screenshot of the preview window. Before it writes, it may click and type in
 * the preview and switch its tabs, and it is shown the window again after each.
 *
 * Nothing about what the agent does is asserted. The run's record is written to `EVAL_RUN_DIR`.
 */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Browser } from '@lumenize/testing';
import { NebulaClient } from '@lumenize/resources/client';
import { uniqueTestEmail, waitForEmail, extractMagicLink } from '@lumenize/email-test/client';
import { MESSAGES_NODE_ID, COLLABORATOR_GRANTS, CHAT_MESSAGE_ONTOLOGY_VERSION, DEFAULT_CHAT_ID, StudioClient } from '@lumenize/nebula/client';
import type { Galaxy } from '@lumenize/nebula';
import type { NodeInviteAck, Snapshot } from '@lumenize/resources';
import { NEBULA_SUB } from '@lumenize/mesh/client';
import type { DevStack, Driver } from '../../apps/nebula/harness/lib/harness';
import { connectDriver, readDevVar } from '../../apps/nebula/harness/lib/harness';
import { testSlug } from '../../apps/nebula/harness/lib/test-scopes';
import { turnCallsOf } from '../../apps/nebula/harness/lib/turn-calls';
import { launchChromium, bootStudioVite, instrumentedPage, signUpInBrowser } from '../../apps/nebula/harness/lib/browser';
import { refreshAccessToken } from '../../apps/nebula/test/lib/email-login';
import { callOpus, type Block, type Msg } from './lib/llm';
import { PERSONA, DONE_MARK } from './lib/persona';
// @ts-expect-error a plain .mjs module with no types
import { debugEntries, costOf } from '../freehand-studio/tally.mjs';

export const needsContainer = true;

const TURN_TIMEOUT_MS = Number(process.env.HARNESS_TURN_TIMEOUT_MIN ?? 20) * 60_000;
// A JSON array of posts to send in order in place of the simulator, which costs no Opus call.
const SCRIPT: string[] | undefined = process.env.EVAL_SCRIPT ? JSON.parse(readFileSync(process.env.EVAL_SCRIPT, 'utf8')) : undefined;
const MAX_POSTS = SCRIPT?.length ?? Number(process.env.EVAL_MAX_POSTS ?? 8);
const MAX_ACTIONS = 6;
const COMPOSER = 'Describe a change…';

type ToolCall = { name: string; args?: Record<string, unknown>; result?: any; error?: string };
type Value = { content?: string; replyTo?: string; thought?: string; codegen?: { rounds?: number; stop?: string; build?: unknown } };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function run(stack: DevStack): Promise<void> {
  const runDir = process.env.EVAL_RUN_DIR;
  assert.ok(runDir, 'EVAL_RUN_DIR names where the run is recorded');
  const runName = process.env.EVAL_RUN ?? 'run';
  mkdirSync(join(runDir, 'screenshots'), { recursive: true });
  mkdirSync(join(runDir, 'end-state'), { recursive: true });
  const save = (name: string, data: unknown) =>
    writeFileSync(join(runDir, name), typeof data === 'string' ? data : JSON.stringify(data, null, 1));

  const testToken = readDevVar('TEST_TOKEN');
  const universe = testSlug('gigi');
  const galaxy = `${universe}.gigi-kaizen`;

  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  const disposers: Array<() => void> = [];
  const turns: any[] = [];
  const transcript: Array<{ who: 'user-developer' | 'agent'; text: string; at: string; screenshot?: string; actions?: string[] }> = [];
  const writeTranscript = () => {
    save('transcript.json', transcript);
    save('transcript.md', transcript.map((t, i) =>
      `### ${i + 1}. ${t.who} (${t.at})\n\n${t.actions?.length ? `_[before writing, in the preview: ${t.actions.join('; ')}]_\n\n` : ''}${t.text}\n${t.screenshot ? `\n_[the user-developer was shown ${t.screenshot}]_\n` : ''}`).join('\n'));
    save('turns.json', turns);
  };
  try {
    // ── O: a new app, claimed through the rendered sign-up, with Studio open ──
    const o = await instrumentedPage(browser);
    await o.page.setViewportSize({ width: 1500, height: 1000 });
    await signUpInBrowser(o, vite.viteBaseUrl, { universe, appSlug: 'gigi-kaizen', email: uniqueTestEmail(), nickname: 'Jennifer', testToken });
    await o.page.getByPlaceholder(COMPOSER).waitFor({ state: 'visible', timeout: 60_000 });
    const oCookie = (await o.page.context().cookies()).find((c) => c.name === `__Host-refresh-token.${universe}`);
    assert.ok(oCookie, "O's sign-up set no refresh cookie for the account");
    const oToken = await refreshAccessToken(stack.baseUrl, { refreshToken: oCookie.value, authScope: universe }, galaxy);
    const driver: Driver = await connectDriver(stack, { scope: galaxy, session: oToken, Client: StudioClient });
    disposers.push(() => driver.dispose());
    const read = (path: string) =>
      (driver.client.lmz.callAsync('GALAXY', galaxy, driver.client.ctn<Galaxy>().readSource(path) as any, { timeoutMs: 30_000 }) as Promise<string>).catch(() => '');

    // ── P: a collaborator whose client watches the thread ──
    const pEmail = uniqueTestEmail();
    const waiter = waitForEmail({ testToken, to: pEmail, timeout: 120_000 });
    let inviteLink: string;
    try {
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
    const p = await instrumentedPage(browser);
    await p.page.goto(inviteLink, { waitUntil: 'domcontentloaded' });
    await p.page.getByTestId('consent-checkbox').check();
    await p.page.getByTestId('consent-nickname').fill('Pat');
    await p.page.getByTestId('consent-accept').click();
    const studioHost = new URL(vite.scopeUrl(galaxy)).hostname;
    await p.page.waitForURL((u) => u.hostname === studioHost, { timeout: 60_000 });
    const pCookie = (await p.page.context().cookies()).find((c) => c.name.startsWith('__Host-refresh-token.'));
    assert.ok(pCookie, "P's acceptance set no refresh cookie");
    const pToken = await refreshAccessToken(stack.baseUrl,
      { refreshToken: pCookie.value, authScope: pCookie.name.slice('__Host-refresh-token.'.length) }, galaxy);
    await p.page.close();
    const watcher: Driver<StudioClient> = await connectDriver(stack, { scope: galaxy, session: pToken, Client: StudioClient });
    disposers.push(() => watcher.dispose());
    const thread = watcher.client.resources.subscribeCurrent({ typeName: 'Message', nodeId: MESSAGES_NODE_ID, filter: { 'value.chat': DEFAULT_CHAT_ID } });
    disposers.push(() => thread[Symbol.dispose]());
    await thread.ready;

    /** Post `text` as O and wait for the agent message that answers it. */
    const ask = async (text: string): Promise<{ id: string; value: Value } | undefined> => {
      const composer = o.page.getByPlaceholder(COMPOSER);
      await composer.fill(text);
      await composer.press('Enter');
      for (const deadline = Date.now() + TURN_TIMEOUT_MS; Date.now() < deadline; await sleep(3_000)) {
        const all: Array<{ id: string; snap: Snapshot }> = [];
        for (const id of (thread.resourceIds ?? [])) {
          const snap = await watcher.client.resources.read('Message', id).catch(() => null) as Snapshot | null;
          if (snap) all.push({ id, snap });
        }
        const post = all.find(({ snap }) => snap.meta.recordedClaims.sub === oToken.sub && (snap.value as Value).content === text);
        const answer = post && all.find(({ snap }) => snap.meta.recordedClaims.sub === NEBULA_SUB && (snap.value as Value).replyTo === post.id);
        if (answer) return { id: answer.id, value: answer.snap.value as Value };
      }
      return undefined;
    };

    /** Each model reply line the Worker logged, once, with its cost at list prices. */
    const seenReplies = new Set<string>();
    const newReplies = (): any[] => (debugEntries(stack.logs()) as any[])
      .filter((e) => e.namespace === 'nebula.Galaxy.model' && e.message === 'reply')
      .filter((e) => { const k = `${e.timestamp}|${e.data.promptTokens}|${e.data.completionTokens}`; if (seenReplies.has(k)) return false; seenReplies.add(k); return true; })
      .map((e) => ({ at: e.timestamp, ...e.data, cost: costOf(e.data) }));

    // ── What the simulator sees and can do: the preview window, its tabs included ──
    const previewWindow = o.page.getByTestId('preview-window');
    const shot = async (name: string) => {
      const file = join('screenshots', name);
      await previewWindow.screenshot({ path: join(runDir, file), timeout: 20_000 });
      return file;
    };
    const pictureOf = (file: string): Block =>
      ({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: readFileSync(join(runDir, file)).toString('base64') } });
    /** One click or one typed line in the preview, as the person. Says in plain words what happened. */
    const useThePreview = async (kind: 'CLICK' | 'TYPE' | 'SCROLL', arg: string): Promise<string> => {
      const frame = o.page.frameLocator('iframe[title^="Preview"]:visible');
      try {
        if (kind === 'SCROLL') {
          const box = await o.page.locator('iframe[title^="Preview"]:visible').first().boundingBox();
          if (!box) return 'the preview could not be scrolled';
          const up = /up/i.test(arg);
          await o.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
          await o.page.mouse.wheel(0, (up ? -1 : 1) * Math.round(box.height * 0.8));
          await sleep(1_000);
          return `scrolled ${up ? 'up' : 'down'}`;
        }
        if (kind === 'CLICK') {
          const text = arg.replace(/^["“']|["”']$/g, '');
          const tab = o.page.getByTestId('preview-tabs').getByText(text, { exact: true });
          const candidates = [
            tab,
            frame.getByRole('button', { name: text, exact: true }), frame.getByRole('link', { name: text, exact: true }),
            frame.getByRole('tab', { name: text, exact: true }), frame.getByText(text, { exact: true }),
            frame.getByRole('button', { name: text }), frame.getByRole('link', { name: text }), frame.getByText(text),
          ];
          for (const c of candidates) {
            if (await c.count() === 0) continue;
            await c.first().click({ timeout: 5_000 });
            await sleep(2_500);
            return `clicked "${text}"`;
          }
          return `nothing that reads "${text}" could be clicked`;
        }
        const [label, ...rest] = arg.split('|');
        const value = rest.join('|').trim();
        const name = (label ?? '').trim().replace(/^["“']|["”']$/g, '');
        for (const c of [frame.getByLabel(name, { exact: true }), frame.getByPlaceholder(name, { exact: true }), frame.getByLabel(name), frame.getByPlaceholder(name), frame.getByRole('textbox', { name })]) {
          if (await c.count() === 0) continue;
          await c.first().fill(value, { timeout: 5_000 });
          await sleep(1_000);
          return `typed into "${name}"`;
        }
        return `no box labelled "${name}" could be typed into`;
      } catch (e) {
        return `that did not work (${(e as Error).message.split('\n')[0]!.slice(0, 120)})`;
      }
    };
    let everLanded = false;

    // ── The conversation ──
    const sim: Msg[] = [{ role: 'user', content: '(The chat with the builder is open and empty. Write your opening message.)' }];
    const written = new Set<string>();
    let done = false;
    for (let n = 1; n <= MAX_POSTS && !done; n++) {
      // The simulator may use the preview, as a person would, before it writes.
      const actions: string[] = [];
      let said = SCRIPT ? { text: SCRIPT[n - 1]! } : await callOpus({ purpose: 'simulator', run: runName, system: PERSONA, messages: sim, maxTokens: 1500 });
      for (let a = 0; a < MAX_ACTIONS; a++) {
        const act = /^\s*(CLICK|TYPE|SCROLL):\s*(.+?)\s*$/.exec(said.text.trim().split('\n')[0] ?? '');
        if (!act || said.text.trim().split('\n').length > 1) break;
        const outcome = everLanded ? await useThePreview(act[1] as 'CLICK' | 'TYPE' | 'SCROLL', act[2]!) : 'nothing has been built yet, so the preview is empty';
        actions.push(`${act[1]} ${act[2]} → ${outcome}`);
        console.error(`[framing-eval] post ${n}: the simulator ${act[1]} ${act[2]} → ${outcome}`);
        sim.push({ role: 'assistant', content: said.text });
        const seen: Block[] = [{ type: 'text', text: `(${outcome}.${a === MAX_ACTIONS - 1 ? ' That was your last look before writing.' : ''} The preview now shows this:)` }];
        if (everLanded) {
          try { seen.push(pictureOf(await shot(`turn-${n - 1}-after-${a + 1}.png`))); } catch { seen.push({ type: 'text', text: '(The preview could not be shown.)' }); }
        }
        sim.push({ role: 'user', content: seen });
        said = await callOpus({ purpose: 'simulator', run: runName, system: PERSONA, messages: sim, maxTokens: 1500 });
      }
      if (/^\s*(CLICK|TYPE|SCROLL):/.test(said.text) && said.text.trim().split('\n').length === 1) {
        sim.push({ role: 'assistant', content: said.text });
        sim.push({ role: 'user', content: '(You have looked enough. Write your message to the builder now.)' });
        said = await callOpus({ purpose: 'simulator', run: runName, system: PERSONA, messages: sim, maxTokens: 1500 });
      }
      done = said.text.includes(DONE_MARK);
      const post = said.text.replace(DONE_MARK, '').trim();
      sim.push({ role: 'assistant', content: said.text });
      transcript.push({ who: 'user-developer', text: post, at: new Date().toISOString(), actions });
      writeTranscript();
      console.error(`\n[framing-eval] post ${n}${done ? ' (the simulator says it is done for today)' : ''}: ${post.slice(0, 500)}`);

      const started = Date.now();
      const answer = await ask(post);
      const minutes = (Date.now() - started) / 60_000;
      const models = newReplies();
      if (!answer) {
        turns.push({ post: n, minutes, answered: false, modelCalls: models.length, cost: models.reduce((a, m) => a + m.cost, 0), models });
        transcript.push({ who: 'agent', text: `(no reply inside ${TURN_TIMEOUT_MS / 60_000} minutes)`, at: new Date().toISOString() });
        writeTranscript();
        console.error(`[framing-eval] turn ${n}: no reply inside ${TURN_TIMEOUT_MS / 60_000} minutes; the run ends here as a harness stop`);
        break;
      }
      const calls = await turnCallsOf(watcher.client, answer.id).catch((e) => { console.error(`[framing-eval] the turn's calls could not be read: ${(e as Error).message}`); return []; }) as ToolCall[];
      const builds = calls.filter((c) => c.name === 'build');
      const landed = builds.some((b) => b.result?.preview?.refreshed === true);
      const files = calls.filter((c) => c.name === 'write_file' || c.name === 'edit_file').map((c) => String(c.args?.path));
      for (const f of files) written.add(f);
      const byName: Record<string, number> = {};
      for (const c of calls) byName[c.name] = (byName[c.name] ?? 0) + 1;

      // What a person would see: the preview, after a turn that landed a build.
      let screenshot: string | undefined;
      const content: Block[] = [{ type: 'text', text: `The builder replied:\n\n${answer.value.content ?? '(an empty message)'}` }];
      await sleep(4_000);
      everLanded ||= landed;
      try {
        if (landed) {
          screenshot = await shot(`turn-${n}-preview.png`);
          content.push({ type: 'text', text: 'The preview beside the chat now shows this:' });
          content.push(pictureOf(screenshot));
        } else {
          content.push({ type: 'text', text: '(The preview beside the chat has not changed.)' });
        }
        await o.page.screenshot({ path: join(runDir, 'screenshots', `turn-${n}-studio.png`) });
      } catch (e) {
        console.error(`[framing-eval] turn ${n}: no screenshot: ${(e as Error).message.slice(0, 200)}`);
        content.push({ type: 'text', text: landed ? '(The preview could not be shown.)' : '(The preview beside the chat has not changed.)' });
      }
      sim.push({ role: 'user', content });

      const turn = {
        post: n, minutes: Number(minutes.toFixed(2)), answered: true,
        rounds: answer.value.codegen?.rounds ?? null, stop: answer.value.codegen?.stop ?? null,
        toolCalls: byName, filesWritten: [...new Set(files)], changedSrc: files.some((f) => f.startsWith('src/')),
        builds: builds.length, buildLanded: landed,
        lastBuild: builds.at(-1) ? { refreshed: builds.at(-1)!.result?.preview?.refreshed ?? null, findings: builds.at(-1)!.result?.typeCheck?.findings?.length ?? null, error: builds.at(-1)!.error ?? null } : null,
        failedRunInTab: calls.filter((c) => c.name === 'run_in_tab' && (c.error !== undefined || c.result?.ok !== true)).length,
        modelCalls: models.length,
        promptTokens: models.reduce((a, m) => a + (m.promptTokens ?? 0), 0),
        cachedTokens: models.reduce((a, m) => a + (m.cachedTokens ?? 0), 0),
        cacheWriteTokens: models.reduce((a, m) => a + (m.cacheWriteTokens ?? 0), 0),
        completionTokens: models.reduce((a, m) => a + (m.completionTokens ?? 0), 0),
        largestPrompt: Math.max(0, ...models.map((m) => m.promptTokens ?? 0)),
        cost: Number(models.reduce((a, m) => a + m.cost, 0).toFixed(4)),
        model: models[0]?.model ?? null,
        screenshot: screenshot ?? null,
        consoleErrors: o.consoleErrors.splice(0).slice(0, 20),
      };
      turns.push(turn);
      save(`turn-${n}-calls.json`, calls.map((c) => ({
        name: c.name,
        args: c.name === 'write_file' || c.name === 'edit_file' ? { path: c.args?.path, chars: JSON.stringify(c.args ?? {}).length } : c.args,
        error: c.error, result: JSON.stringify(c.result ?? null).slice(0, 1500),
      })));
      save(`turn-${n}-thought.txt`, answer.value.thought ?? '');
      transcript.push({ who: 'agent', text: answer.value.content ?? '', at: new Date().toISOString(), screenshot });
      writeTranscript();
      console.error(`[framing-eval] turn ${n}: ${minutes.toFixed(1)} min, rounds=${turn.rounds} stop=${turn.stop} calls=${JSON.stringify(byName)} landed=${landed} $${turn.cost}\n  agent: ${(answer.value.content ?? '').slice(0, 700)}`);
    }

    // ── The workspace as it stood at the end ──
    const paths = new Set<string>(['AGENTS.md', 'docs/vision.md', 'docs/plan.md', 'docs/personas.md', 'docs/permissions.md', 'src/ontology/types.d.ts', 'src/App.vue',
      ...[...written].filter((f) => f.startsWith('docs/') || f.endsWith('.md') || f.startsWith('src/'))]);
    const endState: Record<string, number> = {};
    for (const path of paths) {
      const text = await read(path);
      endState[path] = text.length;
      if (text === '') continue;
      const file = join(runDir, 'end-state', path);
      mkdirSync(join(file, '..'), { recursive: true });
      writeFileSync(file, text);
    }
    save('summary.json', {
      run: runName, cell: process.env.EVAL_CELL ?? null, galaxy, endedBy: done ? 'the simulator was done for today' : turns.at(-1)?.answered === false ? 'no reply' : `${MAX_POSTS} posts`,
      posts: turns.length, cost: Number(turns.reduce((a, t) => a + (t.cost ?? 0), 0).toFixed(4)),
      minutes: Number(turns.reduce((a, t) => a + t.minutes, 0).toFixed(1)),
      filesWritten: [...written].sort(), endState,
    });
    writeTranscript();
    console.error(`[framing-eval] the run's record is in ${runDir}`);
  } finally {
    writeTranscript();
    for (const d of disposers.reverse()) { try { d(); } catch { /* already released */ } }
    await browser.close();
    await vite.close();
  }
}
