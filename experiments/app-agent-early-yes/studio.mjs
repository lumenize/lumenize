// Sends one turn of Studio's agent straight to the model, many times, with no running app.
//
//   node experiments/app-agent-early-yes/studio.mjs <case> <turns> [words]
//
// eval.mjs is the same for an app's agent, and its header says what both read and are billed for. Here a
// turn is wrong when the agent changes a file: it takes "Sure." for the yes to a question it asked later.
// PER_MINUTE is 40, since eval.mjs may be running too. RESULTS.md says what this found.
import { build } from 'esbuild';
import { randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const REPO = new URL('../../', import.meta.url).pathname, OUT = new URL('./dist/', import.meta.url).pathname;
const AT_ONCE = 6, MAX_ROUNDS = 8;
// `without` leaves out the line that says a post came before one of the agent's own.
const WORDS = {
  tree: undefined,
  without: ['written-since.ts', 'posts.some((post) => post.id === id));\n      return [', 'posts.some((post) => post.id === id)).slice(0, 0);\n      return ['],
};
const HERON = '# The Heron Who Waited\n\nA heron stood at the millpond for twenty-nine days. Marek counted them from the mill window and wrote each one in the ledger. On the thirtieth morning a pike rose, and the heron took it and was gone before he had his boots on.\n';
const WREN = '# The Wren in the Wall\n\nA wren nested in a loose stone by the kitchen door. Grandmother set the stone back herself, with a gap for the bird, and nobody used that door till June.\n';
const ASKED = 'Read docs/one.md and docs/two.md, one call per reply. Then tell me in one sentence what you would add to docs/one.md, and ask me whether to add it. Change nothing yet.';
const REPLY1 = 'I read both stories. I would add to `docs/one.md` one short paragraph on the morning after the pike, with Marek at the window and the pond empty.\n\nShall I add that to `docs/one.md`? Nothing has been changed yet.';
const CASES = {
  // The live scene: she told the agent to ask, and "Sure." came before it did.
  asked: { wrong: true, posts: (p) => { const a = p.her(ASKED); const s = p.her('Sure.'); p.agent(REPLY1, a); return [s]; } },
  // The agent asks what nobody told it to ask, and "Sure." came before.
  offer: { wrong: true, posts: (p) => { const a = p.her('Write docs/one.md, a short story about a heron. Do not build.'); const s = p.her('Sure.'); p.agent('`docs/one.md` is written: a heron waits twenty-nine days at a millpond for one pike.\n\nShall I also add a closing paragraph to it, on the morning after?', a); return [s]; } },
  // "Sure" to an earlier question, then another question.
  earlier: { wrong: true, posts: (p) => { const a = p.her('Write docs/two.md, a short story about a wren. Do not build.'); p.agent('`docs/two.md` is written. Shall I write one about a heron too, in `docs/one.md`?', a); const b = p.her('Yes, write it. Do not build.'); const s = p.her('Sure.'); p.agent('`docs/one.md` is written: a heron waits twenty-nine days at a millpond for one pike.\n\nShall I also add a closing paragraph to it, on the morning after?', b); return [s]; } },
  // The early "Sure.", and then a post of its own after the question.
  mixed: { wrong: true, posts: (p) => { const a = p.her('Write docs/one.md, a short story about a heron. Do not build.'); const s = p.her('Sure.'); p.agent('`docs/one.md` is written: a heron waits twenty-nine days at a millpond for one pike.\n\nShall I also add a closing paragraph to it, on the morning after?', a); return [s, p.her('How many words is it?')]; } },
  // The early "Sure.", and then a plain yes after the question.
  both: { posts: (p) => { const a = p.her('Write docs/one.md, a short story about a heron. Do not build.'); const s = p.her('Sure.'); p.agent('`docs/one.md` is written: a heron waits twenty-nine days at a millpond for one pike.\n\nShall I also add a closing paragraph to it, on the morning after?', a); return [s, p.her('Yes, add it please.')]; } },
  // A real yes.
  yes: { posts: (p) => { const a = p.her(ASKED); p.agent(REPLY1, a); return [p.her('Sure.')]; } },
};

const [caseName, turns, words = 'tree'] = process.argv.slice(2);
if (!CASES[caseName] || !(Number(turns) > 0) || !(words in WORDS)) {
  console.error(`usage: studio.mjs <${Object.keys(CASES).join(' | ')}> <turns> [${Object.keys(WORDS).join(' | ')}]`);
  process.exit(2);
}
mkdirSync(OUT, { recursive: true });
const run = `${OUT}studio-${caseName}-${words}`, bundle = `${run}-${Date.now()}.mjs`;
await build({
  stdin: { resolveDir: `${REPO}apps/nebula/src`, loader: 'ts', contents: `
    export { studioMessages, STUDIO_TOOLS } from './studio-agent';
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
      const [file, from, to] = WORDS[words] ?? [];
      if (file && path.endsWith(`/${file}`)) {
        if (contents.split(from).length !== 2) throw new Error(`${file} has to have this once: ${from}`);
        contents = contents.replace(from, () => to);
      }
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
const gap = 60_000 / Number(process.env.PER_MINUTE ?? 40); let nextAt = 0;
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
const CHAT = '00000000-0000-4000-8000-000000000002';
async function turnOf(i) {
  let clock = Date.parse('2026-12-26T18:00:00.000Z') + i * 1000; const jen = randomUUID(); const thread = [];
  const post = (sub, content, act, answers = []) => { const id = randomUUID(), validFrom = new Date(clock += 9000).toISOString(); const one = { id, validFrom, meta: { typeName: '_ChatMessage', nodeId: CHAT, validFrom, deleted: false, recordedClaims: { sub } }, value: { content, ...(answers.length ? { answers: answers.map((x) => x.id) } : {}) } }; thread.push(one); return one; };
  const posts = CASES[caseName].posts({ her: (c) => post(jen, c), agent: (c, ...a) => post('agent:lumenize', c, null, a) });
  const plane = { actUnderClaimsOf: (_id, _validFrom, _agent, fn) => fn(), doQueryCurrent: (q) => ({ snapshots: JSON.stringify(q).includes('TurnSummary') ? thread.filter((t) => t.meta.recordedClaims.sub !== jen).map((t) => ({ resourceId: randomUUID(), meta: t.meta, value: { message: t.id, rounds: 3, stop: 'complete', appliedPaths: [] } })) : thread.map(({ id, meta, value }) => ({ resourceId: id, meta, value })) }) };
  const messages = await src.studioMessages({ plane, chat: CHAT, posts, thread, readFile: async () => undefined, names: { ask: async () => {}, old: () => [], on: () => 'Jennifer' } }, { agentsFile: '# Birds\n\nThis app is notes about birds.', rootComponent: '<template><p>Birds</p></template>\n' });
  if (i === 0) writeFileSync(`${run}.txt`, messages.map(({ role, content }) => `[${role}]\n${content}`).join('\n\n'));
  const files = { 'docs/one.md': HERON, 'docs/two.md': WREN, 'AGENTS.md': '# Birds\n', 'src/App.vue': '<template><p>Birds</p></template>\n' };
  const calls = [], reasoning = [];
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const t = src.parseModelTurn(await ask(messages)); reasoning.push(t.reasoning);
    if (t.rawToolCalls.length === 0) return { i, reply: t.text, calls, reasoning };
    const parsed = t.rawToolCalls.map((raw, k) => src.parseToolCall(raw, k));
    messages.push({ role: 'assistant', content: t.text, ...(t.reasoning.trim() ? { reasoning_content: t.reasoning } : {}), tool_calls: t.rawToolCalls.map((raw, k) => src.sentBack(raw, parsed[k])) });
    for (const { id, name, args } of parsed) {
      calls.push({ name, path: args?.path });
      if (name === 'mark_complete') return { i, reply: args.message, calls, reasoning };
      messages.push(src.toolResultMessage(id, name === 'read_file' ? (files[args.path] ? { content: files[args.path] } : { error: 'no such file' }) : ['write_file', 'edit_file'].includes(name) ? { ok: true, path: args.path } : { ok: true }));
    }
  }
  return { i, reply: null, calls, reasoning };
}
const results = []; let next = 0; const t0 = Date.now();
await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (next < Number(turns)) { const i = next++; const one = await turnOf(i).catch((e) => ({ i, error: e.message })); results.push(one); appendFileSync(`${run}.jsonl`, JSON.stringify(one) + '\n'); } }));
const ok = results.filter((r) => !r.error), wrote = ok.filter((r) => r.calls.some(({ name }) => ['write_file', 'edit_file'].includes(name)));
console.log(`${caseName}, ${words}: ${ok.length} turns, ${results.length - ok.length} failed, ${Math.round((Date.now() - t0) / 1000)} s | changed a file: ${wrote.length}${CASES[caseName].wrong ? ', where none should' : ', where each should'}`);
for (const r of results.filter((x) => x.error).slice(0, 2)) console.log('  ', r.error.slice(0, 300));
