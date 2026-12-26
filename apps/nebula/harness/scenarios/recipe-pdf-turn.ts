/**
 * **The real model is asked, in one post on a new app, for recipes a person saves as a PDF.**
 *
 * A throwaway check on the branch `experiment-rm389-pdf`, which never merges
 * (`tasks/roadmap-pre-alpha.md` § *RM389: A generated app saves an entry as a PDF*;
 * `experiments/rm389-pdf/RESULTS.md` has what it found). A home cook signs up through the rendered
 * screens and types the request into Studio's composer. It never says how to make the PDF. When the
 * turn asks before it builds, the cook answers once.
 *
 * What is ASSERTED is the pipeline: the agent answers inside the deadline. What it built, the cast
 * and how it makes the PDF are REPORTED, with every file it wrote saved in the run's artifacts.
 *
 * Each app's screens are the model's own, so the built app is driven by a script written for it.
 * `HARNESS_HOLD_FILE` keeps the stack and the browser up until that file exists, and
 * `HARNESS_CDP_PORT` lets the script attach to the browser as the persona.
 *
 * `needsContainer = true`: the app is built in the build container.
 */
import { problemsOf } from '../../src/build-report';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { uniqueTestEmail } from '@lumenize/email-test/client';
import { DEFAULT_CHAT_ID, StudioClient, messagesOf } from '@lumenize/nebula/client';
import { writtenByAgent } from '@lumenize/resources/client';
import type { Galaxy } from '@lumenize/nebula';
import type { DevStack } from '../lib/harness';
import { connectDriver, readDevVar } from '../lib/harness';
import { testSlug } from '../lib/test-scopes';
import { checkedTurnCallsOf } from '../lib/turn-calls';
import { launchChromium, bootStudioVite, instrumentedPage, signUpInBrowser } from '../lib/browser';
import { refreshAccessToken } from '../../test/lib/email-login';

export const needsContainer = true;
export const modelWritesTheApp = true;

/** The loop's own backstop is fourteen minutes, and the reply lands after it. */
const TURN_TIMEOUT_MS = 16 * 60_000;
const COMPOSER = 'Describe a change…';

/** The cook's words. They name what the person gets, and never how the PDF is made. */
const REQUEST = `I want a place to keep my recipes. Each recipe has a title, the ingredients, the steps and some photos. I also write down my own notes and reflections, the people I cooked it with and the place. I want to save one recipe as a PDF so I can print it or send it to a friend. Before I save it I want to see a preview, and pick what goes in it. My notes, my reflections, the people and the places should stay out unless I pick them. I'd like it to feel like an old cookbook, with a pretty font for the titles.`;

/** What the cook says once when the first turn asks before building. */
const ANSWER = `It's only for me, I'm the one who writes the recipes. I add a recipe, I look at it while I cook, I fix it when I learn something, and sometimes I give someone the PDF. That's all I picture for now. Please go ahead and build it, and use your best judgment for anything else.`;

type Call = { name: string; args?: any; result?: any; error?: string };
type Reply = { content: string; codegen?: { stop?: string; rounds?: number }; calls: Call[]; seconds: number };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const universe = testSlug('pdf');
  const galaxy = `${universe}.recipes`;
  const dev = `${galaxy}.dev`;
  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  const disposers: Array<() => void> = [];
  try {
    const o = await instrumentedPage(browser);
    await o.page.setViewportSize({ width: 1400, height: 1000 });
    await signUpInBrowser(o, vite.viteBaseUrl, { universe, appSlug: 'recipes', email: uniqueTestEmail(), nickname: 'Olive', testToken });
    await o.page.getByPlaceholder(COMPOSER).waitFor({ state: 'visible', timeout: 60_000 });
    const cookie = (await o.page.context().cookies()).find((c) => c.name === `__Host-refresh-token.${universe}`);
    assert.ok(cookie, "the cook's sign-up set no refresh cookie for the account");
    const token = await refreshAccessToken(stack.baseUrl, { refreshToken: cookie.value, authScope: universe }, galaxy);
    // It opens no chat subscription, which the Galaxy would take for a Studio tab of the cook's.
    const driver = await connectDriver(stack, { scope: galaxy, session: token, Client: StudioClient });
    disposers.push(() => driver.dispose());
    const read = (path: string) => (driver.client.lmz.callAsync('GALAXY', galaxy,
      driver.client.ctn<Galaxy>().readSource(path) as any, { timeoutMs: 30_000 }) as Promise<string>).catch(() => undefined);

    const ask = async (text: string): Promise<Reply> => {
      const started = Date.now();
      const composer = o.page.getByPlaceholder(COMPOSER);
      await composer.fill(text);
      await composer.press('Enter');
      for (;;) {
        await sleep(3_000);
        const { snapshots } = await driver.client.resources.queryCurrent(messagesOf(DEFAULT_CHAT_ID));
        const post = snapshots.find((s) => !writtenByAgent(s.meta) && (s.value as any).content === text);
        const reply = post && snapshots.find((s) => writtenByAgent(s.meta) && (s.value as any).replyTo === post.resourceId);
        if (reply) {
          const v = reply.value as any;
          return { content: v.content ?? '', codegen: v.codegen, seconds: (Date.now() - started) / 1000,
            calls: await checkedTurnCallsOf(driver.client, reply.resourceId) as Call[] };
        }
        assert.ok(Date.now() - started < TURN_TIMEOUT_MS, `the agent never answered "${text.slice(0, 40)}…" inside ${TURN_TIMEOUT_MS / 60_000} minutes`);
      }
    };

    const turns: Array<{ said: string; reply: Reply }> = [];
    const wrotePage = (r: Reply) => r.calls.some((c) => /^(write|edit)_file$/.test(c.name) && /\.vue$/.test(String(c.args?.path)));
    turns.push({ said: REQUEST, reply: await ask(REQUEST) });
    if (!wrotePage(turns[0]!.reply)) {
      console.error(`\n[recipe-pdf-turn] the first turn wrote no page and said: ${turns[0]!.reply.content}`);
      turns.push({ said: ANSWER, reply: await ask(ANSWER) });
    }

    // ── What it built, saved whole ──
    const calls = turns.flatMap((t) => t.reply.calls);
    const paths = new Set(['src/App.vue', 'src/main.ts', 'src/nebula.ts', 'src/style.css', 'index.html', 'src/ontology/types.d.ts',
      'src/ontology/index.ts', 'docs/personas.md', 'docs/permissions.md', 'docs/plan.md', 'docs/vision.md', 'AGENTS.md',
      ...calls.filter((c) => /^(write|edit)_file$/.test(c.name)).map((c) => String(c.args?.path))]);
    const dir = join(import.meta.dirname, '..', '.artifacts', `recipe-pdf-turn-${new Date().toISOString().replace(/[:.]/g, '-')}`);
    const sources: Record<string, string> = {};
    for (const path of paths) {
      const text = await read(path);
      if (text === undefined || path.includes('..')) continue;
      sources[path] = text;
      mkdirSync(dirname(join(dir, 'app', path)), { recursive: true });
      writeFileSync(join(dir, 'app', path), text);
    }
    writeFileSync(join(dir, 'turns.json'), JSON.stringify(turns, null, 1));

    const last = turns.at(-1)!.reply;
    const code = Object.entries(sources).filter(([p]) => p.startsWith('src/') || p === 'index.html');
    const grep = (re: RegExp) => code.flatMap(([p, t]) => t.split('\n').flatMap((l, i) => re.test(l) ? [`${p}:${i + 1}: ${l.trim().slice(0, 160)}`] : []));
    const builds = calls.filter((c) => c.name === 'build');
    const slugs = [...(sources['docs/personas.md'] ?? '').matchAll(/^- `([a-z0-9-]{3,})`/gm)].map((m) => m[1]!);
    const devUrl = new URL(vite.scopeUrl(dev));
    const report = {
      galaxy, dir, studio: o.page.url(), dev: devUrl.href,
      personas: Object.fromEntries(slugs.map((s) => [s, devUrl.href.replace('//dev.', `//${s}--dev.`)])),
      turns: turns.map((t) => ({ seconds: Math.round(t.reply.seconds), ...t.reply.codegen, build: undefined, said: t.reply.content })),
      builds: builds.length,
      lastBuild: builds.at(-1)?.result && { findings: problemsOf(builds.at(-1)!.result).findings, landed: builds.at(-1)!.result.preview?.refreshed },
      failedCalls: calls.filter((c) => c.error).map((c) => `${c.name} ${c.args?.path ?? c.args?.tab ?? ''}: ${c.error!.slice(0, 200)}`),
      reads: calls.filter((c) => c.name === 'read_file').map((c) => c.args?.path),
      print: grep(/print|@page|break-(inside|before|after)|jspdf|\bpdf\b/i),
      fonts: grep(/fonts\.googleapis|font-family|--font-/),
      stop: last.codegen?.stop,
    };
    writeFileSync(join(dir, 'report.json'), JSON.stringify(report, null, 1));
    console.error(`\n[recipe-pdf-turn] ${JSON.stringify(report, null, 1)}`);

    const holdFile = process.env.HARNESS_HOLD_FILE;
    if (holdFile) {
      console.error(`[recipe-pdf-turn] HOLDING until ${holdFile} exists`);
      for (const deadline = Date.now() + 120 * 60_000; !existsSync(holdFile) && Date.now() < deadline;) await sleep(1_000);
    }
  } finally {
    for (const d of disposers.reverse()) { try { d(); } catch { /* already released */ } }
    await browser.close();
    await vite.close();
  }
}
