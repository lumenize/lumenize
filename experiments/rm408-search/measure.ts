/**
 * Measures the search page of a running `stack.ts`, one fresh Chromium for each run.
 *
 *   RM408_STATE=<the stack's folder> npx tsx experiments/rm408-search/measure.ts <set> <plain|lowered> <desktop|phone|phone-raw> [runs] [saving]
 *
 * It writes `raw/<set>.<version>.<profile>.json`, or `….saving.json` for the letters typed during saves. Chromium is driven over CDP itself: Playwright keeps
 * the Network domain on, which copies every WebSocket frame out of the page's process as it lands.
 * A phone is 4x CPU slowdown, a phone's viewport, and `throttle.mjs` at 20 Mbit/s each way; a desktop
 * goes through the same proxy, which then only counts.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { refreshAccessToken, refreshCookieName } from '../../apps/nebula/test/lib/email-login';
import { connectDriver } from '../../apps/nebula/harness/lib/harness';
import { installLocalhostLookup } from '../../apps/nebula/harness/lib/localhost-lookup';
import { CHROMIUM } from './chromium.mjs';
import { holding, makeEntries, SETS } from './entries.mjs';
import { startProxy } from './throttle.mjs';

const [set, version, profile, runs = '5', only] = process.argv.slice(2) as [string, string, string, string?, string?];
/** Measure only the letters typed while someone else saves. */
const saving = only === 'saving';
assert.ok(set in SETS || set === 'empty');
const phone = profile.startsWith('phone');
/** A phone whose socket is refused compression, for a new load only. */
const raw = profile === 'phone-raw';
const MBITS = 20, SLOWDOWN = 4, WORD = 'peach';
const state = JSON.parse(readFileSync(join(process.env.RM408_STATE!, 'state.json'), 'utf8'));
const entries: Array<Record<string, unknown>> = set === 'empty' ? [] : makeEntries(SETS[set as keyof typeof SETS]);
const ids: string[] = state.ids[set] ?? [];
const expected = Object.fromEntries(Array.from({ length: WORD.length + 1 }, (_, n) => [WORD.slice(0, n), holding(entries, WORD.slice(0, n)).length]));
const peachIds = holding(entries, WORD).map((i: number) => ids[i]!).sort();
const probe = readFileSync(new URL('./page-probe.js', import.meta.url), 'utf8');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
installLocalhostLookup();

/** One CDP connection to one target. */
async function cdp(url: string) {
  const ws = new WebSocket(url, { perMessageDeflate: false, maxPayload: 1 << 30 });
  await new Promise((r, j) => { ws.once('open', r); ws.once('error', j); });
  let n = 0;
  const waiting = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  ws.on('message', (m) => {
    const { id, result, error } = JSON.parse(String(m));
    if (id === undefined) return;
    if (error) waiting.get(id)?.reject(new Error(error.message)); else waiting.get(id)?.resolve(result);
    waiting.delete(id);
  });
  return (method: string, params: object = {}): Promise<any> => new Promise((resolve, reject) => { waiting.set(++n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
}

async function launch(proxyPort: number) {
  const dir = mkdtempSync(join(tmpdir(), 'rm408-'));
  const child = spawn(CHROMIUM, ['--headless=new', '--no-sandbox', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--disable-background-networking',
    '--disable-component-update', '--disable-extensions', '--no-proxy-server', '--window-size=1280,900', `--host-resolver-rules=MAP *.lumenize.localhost 127.0.0.1:${proxyPort}`, 'about:blank'],
  { stdio: ['ignore', 'ignore', 'pipe'] });
  const browserUrl = await new Promise<string>((r) => { let s = ''; child.stderr.on('data', (d) => { s += d; const m = /ws:\/\/\S+/.exec(s); if (m) r(m[0]); }); });
  const browser = await cdp(browserUrl);
  const { targetInfos } = await browser('Target.getTargets');
  const page = await cdp(`${new URL(browserUrl).origin.replace('http', 'ws')}/devtools/page/${targetInfos.find((t: any) => t.type === 'page').targetId}`);
  return { browser, page, close: async () => { child.kill('SIGKILL'); await new Promise((r) => child.once('exit', r)); rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } };
}

/** A page as Lighthouse rates a machine: the average of its two `computeBenchmarkIndex` loops (Apache-2.0). */
const BENCHMARK = `(() => {
  const gc = () => { const start = Date.now(); let n = 0; while (Date.now() - start < 500) { let s = ''; for (let j = 0; j < 10000; j++) s += 'a'; if (s.length === 1) throw 0; n++; } return n / 10 / ((Date.now() - start) / 1000); };
  const copy = () => { const a = [], b = []; for (let i = 0; i < 100000; i++) a[i] = b[i] = i; const start = Date.now(); let n = 0; while (n % 10 !== 0 || Date.now() - start < 500) { const from = n % 2 ? b : a, to = n % 2 ? a : b; for (let j = 0; j < from.length; j++) to[j] = from[j]; n++; } return n / 10 / ((Date.now() - start) / 1000); };
  return Math.round((gc() + copy()) / 2);
})()`;

const session = state.session;
const token = await refreshAccessToken(state.baseUrl, session, state.dev);
const writer = await connectDriver(state, { scope: state.dev, ontologyVersion: state.ontologyVersion, session: token });
// The entry someone else edits: the first that holds the word, so the page shows the edit.
const edited = peachIds[0];
let snapshot: any = edited && await writer.client.resources.read('Entry', edited);
const originalNote = snapshot?.value.note.replace(/ Saved again.*$/, '');
let saves = 0;
async function save(): Promise<string> {
  const mark = `Saved again ${Date.now()}-${++saves}.`;
  const value = { ...snapshot.value, note: `${originalNote} ${mark}` };
  const outcome: any = await writer.client.resources.transaction({ [edited!]: { op: 'update', typeName: 'Entry', value, ifUnchangedSince: snapshot.meta.validFrom } } as never);
  snapshot = { value, meta: outcome.resources[edited!].meta ?? { ...snapshot.meta, validFrom: outcome.resources[edited!].validFrom } };
  return mark;
}

async function once(run: number) {
  const proxy = await startProxy({ target: Number(new URL(state.page).port), mbits: phone ? MBITS : 0, noDeflate: raw });
  const { browser, page, close } = await launch(proxy.port);
  const evaluate = async (expression: string) => {
    const { result, exceptionDetails } = await page('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  const until = async (expression: string, what: string, ms = 90_000) => {
    for (const end = Date.now() + ms; !(await evaluate(expression));) { assert.ok(Date.now() < end, `timed out waiting for ${what}`); await sleep(50); }
  };
  try {
    await browser('Storage.setCookies', { cookies: [{ name: refreshCookieName(session.authScope), value: session.refreshToken, url: state.baseUrl.replace('http:', 'https:'), path: '/', secure: true, httpOnly: true, sameSite: 'Lax' }] });
    await page('Page.enable');
    await page('Page.addScriptToEvaluateOnNewDocument', { source: probe });
    if (phone) {
      await page('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
      await page('Emulation.setCPUThrottlingRate', { rate: SLOWDOWN });
    }
    // ── 1. A new load ──
    await page('Page.navigate', { url: `${state.page}/?set=${set}&version=${version}&q=${WORD}` });
    await until('globalThis.__probe?.states.result !== undefined', 'the first result');
    const wire = await proxy.bytes();
    const load = await evaluate(`({ states: __probe.states, first: __probe.first, sent: __probe.sent.filter((f) => f.sync), received: __probe.received.filter((f) => f.size > 100000),
      long: __probe.long, measures: performance.getEntriesByType('measure').map((m) => ({ name: m.name, at: m.startTime, ms: m.duration })), shown: [...document.querySelectorAll('li')].map((li) => li.dataset.id).sort() })`);
    assert.equal(load.first.count, `${expected[WORD] ?? 0} found`);
    assert.deepEqual(load.shown, peachIds, 'the first result must be exactly the entries that hold the word');
    const out: any = { run, wire, load };

    // ── 4. Memory, once the load has settled ──
    const memory = async () => {
      await page('HeapProfiler.collectGarbage'); await page('HeapProfiler.collectGarbage');
      const heap = await page('Runtime.getHeapUsage');
      const { processInfo } = await browser('SystemInfo.getProcessInfo');
      const pss = processInfo.filter((p: any) => p.type === 'renderer').map((p: any) => Number(/^Pss:\s+(\d+)/m.exec(readFileSync(`/proc/${p.id}/smaps_rollup`, 'utf8'))![1]) / 1000);
      return { heapMB: heap.usedSize / 1e6, processMB: Math.max(...pss) };
    };
    await sleep(500);
    if (run === 1) out.benchmark = await evaluate(BENCHMARK);
    out.memoryLoaded = await memory();
    if (set === 'empty' || raw) return out;

    // ── 2. Each letter: delete the word, type it again, twice over ──
    await evaluate(`(() => { const i = document.querySelector('input[type=search]'); i.focus(); i.setSelectionRange(9, 9); __probe.keys.length = 0; __probe.events.length = 0; performance.clearMeasures(); })()`);
    const send = async (key: string) => {
      const common = key === 'Backspace' ? { key, code: key, windowsVirtualKeyCode: 8 } : { key, code: `Key${key.toUpperCase()}`, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0) };
      await Promise.all([page('Input.dispatchKeyEvent', { type: key === 'Backspace' ? 'rawKeyDown' : 'keyDown', ...common, ...(key === 'Backspace' ? {} : { text: key, unmodifiedText: key }) }),
        page('Input.dispatchKeyEvent', { type: 'keyUp', ...common })]);
    };
    const press = async (key: string, idleMs: number) => {
      const before = await evaluate('__probe.keys.length');
      await send(key);
      await until(`__probe.keys.length > ${before}`, `the page to paint after ${key}`);
      await sleep(idleMs);
    };
    const typed = async (idleMs: number) => {
      for (let i = 0; i < WORD.length; i++) await press('Backspace', idleMs);
      for (const letter of WORD) await press(letter, idleMs);
    };
    const taken = async () => {
      const got = await evaluate(`({ keys: __probe.keys.splice(0), events: __probe.events.splice(0), measures: performance.getEntriesByType('measure').map((m) => ({ name: m.name, at: m.startTime, ms: m.duration })) })`);
      await evaluate('performance.clearMeasures()');
      for (const key of got.keys) {
        assert.equal(key.count, `${expected[key.word]} found`, `the frame painted for "${key.word}"`);
        assert.equal(key.rows, Math.min(50, expected[key.word]!));
      }
      return got;
    };
    if (saving) {
      // Keys on a clock of their own, 730 ms apart, and a save every second, so a key can land at any
      // point of a save's work. Nothing here may ask the page anything until the last key is sent: a
      // question waits for the page to be idle, and the key after it would then always land in a gap.
      const start = Date.now();
      const at = async (ms: number) => { await sleep(Math.max(0, start + ms - Date.now())); };
      const presses = [...'<<<<<', ...WORD, ...'<<<<<', ...WORD].map((c) => (c === '<' ? 'Backspace' : c));
      let done = false;
      const saver = (async () => { let n = 0; for (; !done; n++) { await at(n * 1000); await save(); } return n; })();
      for (const [i, key] of presses.entries()) { await at(400 + i * 730); void send(key); }
      await sleep(500);
      done = true;
      out.savesWhileTyping = await saver;
      await until(`__probe.keys.length === ${presses.length}`, 'the last key to paint');
      out.typingWhileSaving = await taken();
      return out;
    }
    await typed(300); await typed(300);
    out.typing = await taken();
    assert.equal(out.typing.keys.length, 20);
    if (run === 1) writeFileSync(join(process.env.RM408_STATE!, `${set}.${version}.${profile}.png`), Buffer.from((await page('Page.captureScreenshot')).data, 'base64'));

    // ── 3. Someone else saves ──
    out.saves = [];
    for (let i = 0; i < 5; i++) {
      await evaluate(`new Promise((armed) => { __probe.save = undefined; let arrived;
        __probe.onMessage = (at, data) => { if (String(data).includes('Saved again')) arrived ??= at; };
        const see = new MutationObserver(() => { see.disconnect(); const from = arrived; __probe.painted((at) => { __probe.save = { ms: at - from, text: document.querySelector('ul').textContent }; }); });
        see.observe(document.querySelector('ul'), { characterData: true, childList: true, subtree: true }); armed(); })`);
      const mark = await save();
      await until('__probe.save !== undefined', 'the edit to show', 20_000);
      const { ms, text } = await evaluate('__probe.save');
      assert.ok(text.includes(mark), 'the page must show the edit it was timed for');
      out.saves.push({ ms });
      await sleep(300);
    }
    out.saveMeasures = (await taken()).measures;
    out.memoryAfter = await memory();
    return out;
  } finally { await close(); proxy.stop(); }
}

const results = [];
for (let run = 1; run <= Number(runs); run++) {
  results.push(await once(run));
  const { states, received } = results.at(-1).load;
  console.log(`${set} ${version} ${profile} run ${run}: box ${Math.round(states.box)}, last page ${Math.round(received.at(-1)?.at ?? 0)}, result ${Math.round(states.result)} ms; `
    + `wire ${(results.at(-1).wire.down / 1e6).toFixed(2)} MB; letters ${results.at(-1).typing?.keys.map((k: any) => Math.round(k.ms)).join(' ')}; saves ${results.at(-1).saves?.map((s: any) => Math.round(s.ms)).join(' ')}; `
    + `while saving ${results.at(-1).typingWhileSaving?.keys.map((k: any) => Math.round(k.ms)).join(' ')}; heap ${results.at(-1).memoryLoaded.heapMB.toFixed(0)} MB; index ${results.at(-1).benchmark ?? ''}`);
}
mkdirSync(new URL('./raw/', import.meta.url), { recursive: true });
for (const r of results) delete (r.load as any).shown;
writeFileSync(new URL(`./raw/${set}.${version}.${profile}${saving ? '.saving' : ''}.json`, import.meta.url), `${JSON.stringify({ set, version, profile, expected, results }, (_, v) => (typeof v === 'number' ? +v.toFixed(2) : v))}\n`);
writer.dispose();
process.exit(0);
