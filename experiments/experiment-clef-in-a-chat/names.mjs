/**
 * Asks Clef 2 the shipped question about every case, with each person's name bare and then in quotes, and
 * prints what each form got wrong. It calls Workers AI over REST with the root `.dev.vars`, so it needs no
 * Worker: `node experiments/experiment-clef-in-a-chat/names.mjs`.
 */
import { readFileSync } from 'node:fs';
import { CASES, CHECK_CASES, HARD_CASES } from './cases.mjs';

const vars = Object.fromEntries(readFileSync(new URL('../../.dev.vars', import.meta.url), 'utf8').split('\n').flatMap((line) => {
  const m = /^([A-Z]\w*)=(.*)$/.exec(line);
  return m ? [[m[1], m[2].trim().replace(/^["']|["']$/g, '')]] : [];
}));
const url = `https://api.cloudflare.com/client/v4/accounts/${vars.CLOUDFLARE_ACCOUNT_ID}/ai/run/@cf/cloudflare/clef-2`;
const quoted = (name) => JSON.stringify(name);
const FORMS = {
  bare: { person: (name) => name, agent: (name) => name },
  'people quoted': { person: quoted, agent: (name) => name },
  'all quoted': { person: quoted, agent: quoted },
};

const cases = Object.entries({ first: CASES, hard: HARD_CASES, check: CHECK_CASES }).flatMap(([set, list]) => list.map((c) => ({ set, c })));
const jobs = Object.keys(FORMS).flatMap((form) => cases.map(({ set, c }) => ({ form, set, c })));
const rows = [];
let nextAt = Date.now();
await Promise.all(Array.from({ length: 12 }, async () => {
  for (let job; (job = jobs.shift());) {
    const { c, form } = job, { person, agent } = FORMS[form], name = agent(c.agent);
    const state = `A group chat inside ${c.app} app.\nPeople in it: ${c.people.map(person).join(', ')}.\nThe app's assistant: ${name}.\n\n${c.posts.map((p) => `${p.from === c.agent ? name : person(p.from)}: ${p.text}`).join('\n')}`;
    const body = JSON.stringify({ model: 'clef-2', state, questions: { whom: { type: 'choice', instructions: 'Who is the last post for?', criteria: {
      assistant: `${name}, the app's assistant: it asks for something the app can do or look up, or it answers ${name}`,
      people: 'The other people in the chat: it is conversation, or it asks or answers a person',
    } } } });
    for (let tries = 0; ; tries++) {
      const at = Math.max(nextAt, Date.now()); nextAt = at + Number(process.env.GAP_MS ?? 250);
      await new Promise((done) => setTimeout(done, at - Date.now()));
      const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${vars.WORKERS_AI_TOKEN}`, 'content-type': 'application/json' }, body });
      const answer = await res.json().catch(() => ({}));
      const p = answer.result?.answers?.whom?.probabilities?.assistant;
      if (typeof p === 'number') { rows.push({ ...job, p }); break; }
      if (tries > 6) throw new Error(`${res.status} ${JSON.stringify(answer).slice(0, 300)}`);
      await new Promise((done) => setTimeout(done, 4_000));
    }
  }
}));
for (const form of Object.keys(FORMS)) {
  const of = (want) => rows.filter((r) => r.form === form && r.c.want === want);
  const missed = of('agent').filter((r) => r.p < 0.3), answered = of('people').filter((r) => r.p >= 0.3);
  console.log(`${form}: missed ${missed.length} of ${of('agent').length}, answered ${answered.length} of ${of('people').length} between people`);
  for (const r of [...missed, ...answered]) console.log(`  ${r.c.want.padEnd(6)} ${r.p.toFixed(2)} ${JSON.stringify(r.c.posts.at(-1).text)}`);
}
