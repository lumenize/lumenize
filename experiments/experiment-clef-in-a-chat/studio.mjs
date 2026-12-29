/**
 * Asks Clef 2 about every chat of `studio-cases.mjs`, in each wording of the question, prints what each
 * wording got wrong, and writes `studio-results.json`. It calls Workers AI over REST with the root
 * `.dev.vars`, so it needs no Worker: `node experiments/experiment-clef-in-a-chat/studio.mjs`.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { BUILDS_ALONE, STUDIO_CASES, STUDIO_CHECK } from './studio-cases.mjs';

const vars = Object.fromEntries(readFileSync(new URL('../../.dev.vars', import.meta.url), 'utf8').split('\n').flatMap((line) => {
  const m = /^([A-Z]\w*)=(.*)$/.exec(line);
  return m ? [[m[1], m[2].trim().replace(/^["']|["']$/g, '')]] : [];
}));
const url = `https://api.cloudflare.com/client/v4/accounts/${vars.CLOUDFLARE_ACCOUNT_ID}/ai/run/@cf/cloudflare/clef-2`;
const q = (name) => JSON.stringify(name);
const said = (c) => c.posts.map(({ from, text }) => `${q(from)}: ${text}`);
const keeps = (c) => (c.types.length > 0 ? ` The app keeps these kinds of things: ${c.types.join(', ')}.` : '');
const PEOPLE = 'The other people in the chat: it is conversation, or it asks or answers a person';
const whom = (assistant, people = PEOPLE) => ({ type: 'choice', instructions: 'Who is the last post for?', criteria: { assistant, people } });
const building = (c, types) => [`A group chat where people build an app called ${c.app} together with an AI agent.${types ? keeps(c) : ''}`,
  `People in it: ${c.people.map(q).join(', ')}.`, `The agent, which writes the app for them: ${q(c.agent)}.`, '', ...said(c)].join('\n');
const forBuilder = (c) => `${q(c.agent)}, the agent that writes the app: it says what the app should do or look like, reports a problem with it, asks about it, or answers ${q(c.agent)}`;

const WORDINGS = {
  // The question an app's agent has, as shipped.
  app: (c) => [[`A group chat inside an app called ${c.app}.${keeps(c)}`, `People in it: ${c.people.map(q).join(', ')}.`, `The app's assistant: ${q(c.agent)}.`, '', ...said(c)].join('\n'),
    whom(`${q(c.agent)}, the app's assistant: it asks for something the app can do or look up, or it answers ${q(c.agent)}`)],
  build: (c) => [building(c, false), whom(forBuilder(c))],
  'build, with types': (c) => [building(c, true), whom(forBuilder(c))],
  // Says outright that a post naming a person is that person's.
  'build, person named': (c) => [building(c, false), whom(forBuilder(c),
    'Another person in the chat: it asks or answers that person, asks for their opinion or their time, or is conversation')],
};

const sets = { choose: STUDIO_CASES, check: STUDIO_CHECK, alone: BUILDS_ALONE };
const jobs = Object.entries(sets).flatMap(([set, cases]) => cases.flatMap((c, i) => Object.keys(WORDINGS).map((wording) => ({ set, i, wording, c }))));
const rows = [];
let nextAt = Date.now();
await Promise.all(Array.from({ length: 12 }, async () => {
  for (let job; (job = jobs.shift());) {
    const { c, ...rest } = job;
    const [state, question] = WORDINGS[job.wording](c);
    for (let tries = 0; ; tries++) {
      const at = Math.max(nextAt, Date.now()); nextAt = at + Number(process.env.GAP_MS ?? 250);
      await new Promise((done) => setTimeout(done, at - Date.now()));
      const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${vars.WORKERS_AI_TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify({ model: 'clef-2', state, questions: { whom: question } }) });
      const answer = await res.json().catch(() => ({}));
      const p = answer.result?.answers?.whom?.probabilities?.assistant;
      if (typeof p === 'number') { rows.push({ ...rest, want: c.want, last: c.posts.at(-1).text, p }); break; }
      if (tries > 6) throw new Error(`${res.status} ${JSON.stringify(answer).slice(0, 300)}`);
      await new Promise((done) => setTimeout(done, 4_000));
    }
  }
}));
rows.sort((a, b) => a.set.localeCompare(b.set) || a.i - b.i || a.wording.localeCompare(b.wording));
writeFileSync(new URL('./studio-results.json', import.meta.url), JSON.stringify(rows));

for (const wording of Object.keys(WORDINGS)) {
  console.log(`\n## ${wording}`);
  for (const set of Object.keys(sets)) {
    const of = (want) => rows.filter((r) => r.wording === wording && r.set === set && r.want === want);
    for (const at of [0.2, 0.3, 0.5]) {
      const missed = of('agent').filter((r) => r.p < at), answered = of('people').filter((r) => r.p >= at);
      console.log(`${set} at ${at}: missed ${missed.length} of ${of('agent').length}, answered ${answered.length} of ${of('people').length} between people`);
      if (at === 0.3) for (const r of [...missed, ...answered]) console.log(`    ${r.want.padEnd(6)} ${r.p.toFixed(2)} ${JSON.stringify(r.last)}`);
    }
  }
}
