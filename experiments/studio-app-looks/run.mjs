// Replays the first build of a new app with Studio's real prompt, and says what look the model gave it.
//
//   node experiments/studio-app-looks/run.mjs <turns> <arm> [<arm> ...]
//
// The prompt, the tools, the model and its settings are the source's own, bundled at each run, as in
// ../app-agent-early-yes/studio.mjs, which the bundling and calling code comes from. The tools work on files
// in memory, which start as the scaffold's. A turn ends at its first `build`. Each arm changes one thing.
// PER_MINUTE (50) spaces the calls, since the whole account gets about 90 a minute. RESULTS.md has the findings.
import { build } from 'esbuild';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const REPO = new URL('../../', import.meta.url).pathname, OUT = new URL('./dist/', import.meta.url).pathname;
const AT_ONCE = 12, MAX_ROUNDS = 40;
const ASKS = {
  wishlist: 'Build me a wishlist app: add an item with a name, list the items, and let me remove one.',
  papers: 'Build me a month-end app for my bookkeeping practice: add a client, list the papers each client still owes me, and tick a paper off when it comes in. Only I will use it. Just build it, with no questions first.',
  chores: 'Build me a chore chart for my three kids: add a chore, say whose turn it is, and tick it off for the day. Just build it, with no questions first.',
  climbs: 'Build me a logbook for my climbing gym sessions: add a route with its grade and whether I finished it, newest first. Only I will use it. Just build it, with no questions first.',
};
const once = (text, from, to) => { if (text.split(from).length !== 2) throw new Error(`not there once: ${from}`); return text.replace(from, () => to); };
const cut = (text, from, to) => { const i = text.indexOf(from), j = text.indexOf(to, i); if (i < 0 || j < 0) throw new Error(`no part from ${from}`); return text.slice(0, i) + text.slice(j); };
const THEME_RULE = '- When the user wants a particular look (';
const LOOK = `- **The first build of an app chooses its look, though nobody asks for one.** An app in stock colors and the system font looks unfinished. Choose what suits this app and the people who use it, and put it in \`src/style.css\`: an \`@plugin "daisyui/theme"\` block with a page background, a surface that stands apart from it and one accent, and a typeface with character for the headings. On the page, make one thing the largest, let size and space say what matters before a border does, and show data as something to look at where it helps, such as progress as a bar.\n`;
// The same, after all ten pages of `ask` came back cream, with one typeface.
const VARIED = once(LOOK, 'Choose what suits this app and the people who use it, and put it', 'Before you write any CSS, name three things from the world this app is about, such as an object, a place or a material, and take the colors from them. Two apps on different subjects should not look alike. A cream page under a Fraunces heading is what every generated app looks like, so choose something else unless the person asked for it. Put the look');
// What an arm changes: the system message, or a file the app starts with.
const ARMS = {
  tree: {},
  // The guidance before 2026-12-30 on where the chat goes.
  chatbefore: { system: (s) => cut(s, 'give the chat one of two places:', '\n- **Set the agent up once').replace('keep both, and \n', 'keep both, and give the chat a place that suits the app: a panel beside the page, or a view of its own.\n') },
  // The guidance asks the first build for a look.
  ask: { system: (s) => once(s, THEME_RULE, LOOK + THEME_RULE) },
  varied: { system: (s) => once(s, THEME_RULE, VARIED + THEME_RULE) },
  // The rule that ties a theme to a user's wish is gone, and nothing takes its place.
  norule: { system: (s) => cut(s, THEME_RULE, '- Build each page for a phone') },
  // The long part on resources and access is gone.
  lessdata: { system: (s) => cut(s, '## Resources — the only place user data lives', '## Skills') },
  // The stylesheet says that the look is still to be chosen.
  stylesheet: { files: (f) => { f['src/style.css'] += '\n/* This app has no look of its own yet: these are stock colors and the system font. The first build\n   replaces this comment with the app\'s theme. */\n'; } },
};
const [turns, ...arms] = process.argv.slice(2);
if (!(Number(turns) > 0) || arms.length === 0 || arms.some((a) => !ARMS[a])) { console.error(`usage: run.mjs <turns> <${Object.keys(ARMS).join(' | ')}> ...`); process.exit(2); }
mkdirSync(OUT, { recursive: true });
const bundle = `${OUT}bundle-${Date.now()}.mjs`;
await build({
  stdin: { resolveDir: `${REPO}apps/nebula/src`, loader: 'ts', contents: `
    export { studioMessages, STUDIO_TOOLS } from './studio-agent';
    export { PLATFORM_FILES } from './platform-embed';
    export { readLines } from './file-tools';
    export { takingPost } from './agent-turn';
    export { parseModelTurn, parseToolCall, sentBack, toolResultMessage, STEP_PARAMS } from './model-reply';
    export { STUDIO_MODEL, STUDIO_MODEL_OPTIONS } from './studio-model';
    export { chatCompletionsMessages } from './attachments';` },
  bundle: true, format: 'esm', target: 'es2022', platform: 'node', outfile: bundle, logLevel: 'error', external: ['node:*'],
  plugins: [{ name: 'x', setup({ onResolve, onLoad }) {
    onResolve({ filter: /^cloudflare:/ }, ({ path }) => ({ path, namespace: 'cf' }));
    onLoad({ filter: /.*/, namespace: 'cf' }, () => ({ loader: 'js', contents: 'export class DurableObject {}; export class WorkerEntrypoint {}; export class RpcTarget {}; export const env = {}; export const exports = {}; export const waitUntil = () => {};' }));
    onLoad({ filter: /apps\/nebula\/src\/(agent-turn|written-since)\.ts$/ }, ({ path }) => {
      let contents = readFileSync(path, 'utf8');
      // It is not exported, and the model must be sent what it makes.
      if (path.endsWith('/agent-turn.ts')) contents += '\nexport { takingPost };';
      return { loader: 'ts', contents };
    });
  } }],
});
const src = await import(bundle);
const vars = Object.fromEntries(readFileSync(`${REPO}.dev.vars`, 'utf8').split('\n').flatMap((l) => { const m = /^([A-Z]\w*)=(.*)$/.exec(l); return m ? [[m[1], m[2].trim().replace(/^["']|["']$/g, '')]] : []; }));
const url = `https://api.cloudflare.com/client/v4/accounts/${vars.CLOUDFLARE_ACCOUNT_ID}/ai/run/${src.STUDIO_MODEL}`;
const tools = src.STUDIO_TOOLS.map((t) => (t.namesNoPost ? t.definition : src.takingPost(t.definition)));
const gap = 60_000 / Number(process.env.PER_MINUTE ?? 50); let nextAt = 0;
async function ask(messages) {
  for (let tries = 0; ; tries++) {
    const at = Math.max(nextAt, Date.now()); nextAt = at + gap; await new Promise((d) => setTimeout(d, at - Date.now()));
    const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${vars.WORKERS_AI_TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify({ ...src.STUDIO_MODEL_OPTIONS, messages: src.chatCompletionsMessages(messages), tools, ...src.STEP_PARAMS }) });
    const body = await res.json().catch(() => ({}));
    if (res.ok && body.success !== false) return body.result ?? body;
    if ((res.status !== 429 && res.status < 500) || tries > 6) throw new Error(`${res.status} ${JSON.stringify(body.errors ?? body).slice(0, 300)}`);
    await new Promise((d) => setTimeout(d, 5000 + Math.random() * 10_000));
  }
}
const CHAT = '00000000-0000-4000-8000-000000000002', APP = `${REPO}apps/nebula/container/app/`;
const walk = (dir) => readdirSync(APP + dir).flatMap((n) => (statSync(APP + dir + n).isDirectory() ? walk(`${dir}${n}/`) : [dir + n]));
const SCAFFOLD = Object.fromEntries(walk('').map((p) => [p, readFileSync(APP + p, 'utf8')]));
async function turnOf(arm, askName, i) {
  const files = { ...SCAFFOLD, ...src.PLATFORM_FILES };
  ARMS[arm].files?.(files);
  const jen = randomUUID(), id = randomUUID(), validFrom = '2026-12-28T18:00:00.000Z';
  const value = { content: ASKS[askName] }, meta = { typeName: '_ChatMessage', nodeId: CHAT, validFrom, deleted: false, recordedClaims: { sub: jen } };
  const thread = [{ id, resourceId: id, validFrom, meta, value, ...value }];
  const plane = { actUnderClaimsOf: (_i, _v, _a, fn) => fn(), doQueryCurrent: () => ({ snapshots: [] }) };
  const messages = await src.studioMessages({ plane, chat: CHAT, posts: thread, thread, readFile: async (p) => files[p], names: { ask: async () => {}, old: () => [], on: () => 'Jennifer' } },
    { agentsFile: files['AGENTS.md'], ontologyTypes: files['src/ontology/types.d.ts'], rootComponent: files['src/App.vue'] });
  if (ARMS[arm].system) messages[0].content = ARMS[arm].system(messages[0].content);
  if (i === 0) writeFileSync(`${OUT}prompt-${arm}-${askName}.txt`, messages.map(({ role, content }) => `[${role}]\n${content}`).join('\n\n'));
  const calls = [];
  const does = {
    read_file: ({ path, offset }) => (files[path] === undefined ? { error: 'no such file' } : src.readLines(files[path], path, offset)),
    write_file: ({ path, content }) => { files[path] = content; return { ok: true, path }; },
    edit_file: ({ path, anchor, replacement }) => { const n = (files[path] ?? '').split(anchor).length - 1; if (n !== 1) return { error: `the anchor is in the file ${n} times` }; files[path] = files[path].replace(anchor, () => replacement); return { ok: true, path }; },
    list_files: ({ path = '' }) => ({ files: Object.keys(files).filter((p) => p.startsWith(path.replace(/^\.?\/?/, ''))) }),
    grep: ({ pattern, path = '' }) => ({ matches: Object.entries(files).filter(([p]) => p.startsWith(path)).flatMap(([p, t]) => t.split('\n').flatMap((l, n) => (l.includes(pattern) ? [`${p}:${n + 1}: ${l}`] : []))).slice(0, 50) }),
  };
  const done = (how) => {
    const css = files['src/style.css'], vue = Object.entries(files).filter(([p]) => /^src\/.*\.vue$/.test(p)).map(([, t]) => t).join('\n');
    const dir = `${OUT}apps/${arm}-${askName}-${i}/`;
    for (const [p, t] of Object.entries(files)) if (!p.startsWith('.platform/') && t !== SCAFFOLD[p]) { mkdirSync(dirname(dir + p), { recursive: true }); writeFileSync(dir + p, t); }
    return { arm, askName, i, how, rounds: calls.length, theme: /daisyui\/theme|--color-(primary|base)|themes:/.test(css), font: /fonts\.googleapis/.test(files['index.html'] + css), vue: vue.length, built: vue !== SCAFFOLD['src/App.vue'], read: calls.flat().filter((c) => c.startsWith('read_file')).map((c) => c.slice(10)) };
  };
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const t = src.parseModelTurn(await ask(messages));
    if (t.rawToolCalls.length === 0) return done('said');
    const parsed = t.rawToolCalls.map((raw, k) => src.parseToolCall(raw, k));
    messages.push({ role: 'assistant', content: t.text, ...(t.reasoning.trim() ? { reasoning_content: t.reasoning } : {}), tool_calls: t.rawToolCalls.map((raw, k) => src.sentBack(raw, parsed[k])) });
    calls.push(parsed.map(({ name, args }) => `${name} ${args?.path ?? ''}`));
    for (const { id: callId, name, args, error } of parsed) {
      if (name === 'build') return done('built');
      if (name === 'mark_complete') return done('complete');
      let result; try { result = error ? { error } : (does[name]?.(args) ?? { ok: true }); } catch (e) { result = { error: e.message }; }
      messages.push(src.toolResultMessage(callId, result));
    }
  }
  return done('rounds');
}
const ASKED = process.env.ASKS?.split(',') ?? Object.keys(ASKS);
const jobs = Array.from({ length: Number(turns) }, (_, i) => arms.flatMap((arm) => ASKED.map((a) => [arm, a, i]))).flat();
const results = [], t0 = Date.now(); let next = 0;
await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (next < jobs.length) { const [arm, askName, i] = jobs[next++];
  const one = await turnOf(arm, askName, i).catch((e) => ({ arm, askName, i, error: e.message.slice(0, 200) })); results.push(one); console.log(JSON.stringify(one)); } }));
writeFileSync(`${OUT}results-${Date.now()}.json`, JSON.stringify(results, null, 1));
for (const arm of arms) for (const a of ASKED) { const r = results.filter((x) => x.arm === arm && x.askName === a), ok = r.filter((x) => x.built);
  console.log(`${arm.padEnd(11)}${a.padEnd(9)} built ${ok.length} of ${r.length} | theme ${ok.filter((x) => x.theme).length} | font ${ok.filter((x) => x.font).length} | failed ${r.filter((x) => x.error).length}`); }
console.log(`${Math.round((Date.now() - t0) / 1000)} s`);
