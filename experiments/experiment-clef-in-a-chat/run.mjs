/**
 * Asks Clef 2 about every case, each wording of the question, and writes `results.json`.
 *   CLEF_URL=https://experiment-clef-in-a-chat.<account>.workers.dev PROBE_KEY=... node run.mjs [repeats]
 */
import { writeFileSync } from 'node:fs';
import { CASES, CHECK_CASES, HARD_CASES } from './cases.mjs';

const { CLEF_URL, PROBE_KEY } = process.env;
const repeats = Number(process.argv[2] ?? 1);

const about = (c) => ({ app: c.app, assistant: c.agent, people: c.people, posts: c.posts });
const plain = (c) => `A group chat inside ${c.app} app.\nPeople in it: ${c.people.join(', ')}.\nThe app's assistant: ${c.agent}.\n\n${c.posts.map((p) => `${p.from}: ${p.text}`).join('\n')}`;

/** Each wording: what Clef is given, and what it is asked. */
export const WORDINGS = {
  // RM6's draft, which was written for another vendor's model.
  rm6: (c) => ({ state: about(c), question: { type: 'noul',
    instructions: `A group chat in an app. ${c.agent} is the assistant.`,
    criteria: { true: `the newest message asks ${c.agent} for something, or continues an exchange with it`, false: 'the newest message is addressed to another person' } } }),
  ask: (c) => ({ state: about(c), question: { type: 'noul',
    instructions: `${c.agent} is the app's assistant. Should ${c.agent} answer the newest post?` } }),
  meant: (c) => ({ state: plain(c), question: { type: 'noul',
    instructions: `Is the last post meant for ${c.agent}, the app's assistant, rather than for another person in the chat?` } }),
  help: (c) => ({ state: plain(c), question: { type: 'noul',
    instructions: `Look at the last post. Does it ask for something ${c.agent}, the app's assistant, can do with the app, or go on with something ${c.agent} said? Answer no when people are talking to each other.` } }),
  who: (c) => ({ state: plain(c), question: { type: 'choice',
    instructions: 'Who is the last post for?',
    criteria: { assistant: `${c.agent}, the app's assistant: it asks for something the app can do or look up, or it answers ${c.agent}`, people: 'The other people in the chat: it is conversation, or it asks or answers a person' } } }),
};

const probability = (a) => a?.noul ?? a?.probabilities?.assistant ?? a?.options?.assistant;

async function ask(body) {
  const res = await fetch(CLEF_URL, { method: 'POST', headers: { 'x-probe-key': PROBE_KEY, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`the Worker answered ${res.status}`);
  return res.json();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const jobs = [];
  for (let repeat = 0; repeat < repeats; repeat++) {
    for (const [set, cases] of Object.entries({ first: CASES, hard: HARD_CASES, check: CHECK_CASES })) {
      for (const [i, c] of cases.entries()) for (const wording of Object.keys(WORDINGS)) jobs.push({ set, case: i, c, wording, repeat });
    }
  }
  const rows = [];
  // Twenty at a time: enough to finish in seconds, and few enough that the calls do not queue.
  await Promise.all(Array.from({ length: 20 }, async () => {
    for (let job; (job = jobs.shift());) {
      const { c, ...rest } = job;
      const { state, question } = WORDINGS[job.wording](c);
      const answer = await ask({ state, questions: { q: question } });
      const p = answer.ok ? probability(answer.out.answers.q) : null;
      rows.push({ ...rest, want: c.want, last: c.posts.at(-1).text, p, ms: answer.ms, usage: answer.out?.usage, error: answer.message });
    }
  }));
  rows.sort((a, b) => a.set.localeCompare(b.set) || a.case - b.case || a.wording.localeCompare(b.wording) || a.repeat - b.repeat);
  writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify(rows));
  console.log(rows.length, 'answers,', rows.filter((x) => x.p === null).length, 'refused,', rows.filter((x) => x.p === undefined).length, 'with no probability found');
}
