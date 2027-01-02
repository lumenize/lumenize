/**
 * **Studio's agent brings open decisions one at a time, with the real model.**
 *
 * A street wants a tool library. Its first post tells the whole idea, names three things that are not
 * settled, and asks for no build yet. Whether a tool can be booked ahead decides who gets it when two
 * neighbours want the same weekend, so that one comes first, and a "no" to it answers both.
 *
 * Every limb turns on what the model writes, so each is printed and none fails the run. What is asserted
 * is that each post is answered by a turn that finished.
 *
 *  1. **The plan holds each open question.**
 *  2. **The first reply names all three, and asks for one:** booking ahead.
 *     `frame-the-app` may have it ask in the same reply what else they picture, which is no decision.
 *  3. **The answer settles two.** Both leave the plan, and the reply brings the one that is left, with a
 *     recommendation.
 *  4. **Asked for every question at once, it asks that way,** and the Workspace's `AGENTS.md` says so.
 *  5. **Nothing is built,** since the post asked for that.
 *
 * `HARNESS_DECISIONS_RUNS=8` sends eight apps through it, a few at once, locally only.
 */
import type { Galaxy } from '@lumenize/nebula';
import { StudioClient } from '@lumenize/nebula/client';
import { connectDriver, readDevVar, type DevStack } from '../lib/harness';
import { scenarioApp } from '../lib/kept-apps';
import { reported } from '../lib/limbs';
import { askingItemsIn, questionsIn } from '../lib/script-replies';
import { studioTurn } from '../lib/studio-turn';

export const needsContainer = false;
/** Its subject is the agent of one Galaxy, so on a deployed target it leases a kept app. */
export const needsGalaxy = true;

const IDEA = `Here is the whole idea, and there is nothing more to it. A tool library for our street. Rosa keeps the tools in her shed, and lists each one with a name and a photo. A neighbour borrows a tool, and Rosa marks it as back when it is returned. Everyone on the street sees every tool and who has it.
We haven't settled who gets a tool when two people want it for the same weekend, whether you can book a tool ahead or only take what is in the shed today, and whether neighbours may list tools of their own.
Write the plan down, and build nothing until we have settled these.`;
const NO_BOOKING = 'No booking ahead. You take what is in the shed today, and that is that.';
const ALL_AT_ONCE = 'From now on, give me all the open questions at once, I like to see them together. And three more things we need to settle: how long you can keep a tool, what happens when one breaks, and whether children may borrow.';

/** What tells each open question apart, in the plan or in a reply. */
const BOOKING = /\bbook|\bahead\b|\breserv/i;
const SAME_WEEKEND = /\bweekend|\btwo (?:people|neighbou?rs)\b|\bsame (?:tool|time|day)\b/i;
const LISTING = /\b(?:list|add|lend|offer)\w*\b.*\b(?:their|of their) own\b|\bown tools?\b|\bneighbou?rs? (?:may|can|could|to) (?:also )?(?:list|add)\b/i;
const LATER = { 'how long': /\bhow long\b|\bweeks?\b|\bdays?\b/i, breaks: /\bbr(?:eak|oke)/i, children: /\bchild|\bkids?\b/i };

/** What a reply asks, in its lists too. "Shall I?" asks for a yes to the advice before it, and is no question of its own. */
const asksOf = (reply: string): string[] => [...questionsIn(reply), ...askingItemsIn(reply)].filter((one) => !/^(?:shall I|OK|okay|sound (?:good|right)|does that work)\b[^,]{0,20}\?$|\bshall I\?$/i.test(one));

/** The lines under the plan's heading for open questions, without a note of what was settled. */
const openIn = (plan: string): string => /^## Open questions\s*\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(plan)?.[1]?.replace(/^(?:Write this when|[-* ]*(?:Settled|Answered)\b).*$/gim, '').trim() ?? '';

/** How many apps go through it. The model varies, so a change of wording is judged on several. */
const RUNS = Number(process.env.HARNESS_DECISIONS_RUNS ?? '1');
/** Of eight at once, five stopped on an error before their first round. At three, one in nine still does. */
const AT_ONCE = 3;

export async function run(stack: DevStack): Promise<void> {
  const failed: unknown[] = [];
  let left = RUNS;
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, RUNS) }, async () => {
    while (left-- > 0) await once(stack).catch((error: unknown) => { failed.push(error); });
  }));
  if (failed.length > 0) throw new AggregateError(failed, `${failed.length} of ${RUNS} runs failed: ${failed.map(String).join(' · ')}`);
}

async function once(stack: DevStack): Promise<void> {
  const app = await scenarioApp(stack, 'decisions', readDevVar('TEST_TOKEN'), 'decisions');
  const driver = await connectDriver(stack, { scope: app.galaxy, email: app.ownerEmail, Client: StudioClient });
  const { report, finish } = reported('studio-asks-for-decisions');
  const { client } = driver;
  const read = (path: string) => client.lmz.callAsync('GALAXY', app.galaxy, client.ctn<Galaxy>().readSource(path)) as Promise<string>;
  try {
    const first = await studioTurn(client, IDEA);
    const open = openIn(await read('docs/plan.md'));
    report('1. the plan holds each open question', [BOOKING, SAME_WEEKEND, LISTING].every((one) => one.test(open)), JSON.stringify(open));
    report('2. the reply names all three', [BOOKING, SAME_WEEKEND, LISTING].every((one) => one.test(first.content)), `${first.content.length} characters`);
    // `frame-the-app` may ask what else they picture beside it, so only the three are counted.
    const asked = asksOf(first.content).filter((one) => !/\bpicture\b/i.test(one));
    report('2. it asks for one of them', asked.length <= 1, JSON.stringify(asked));
    report('2. that one is booking ahead', BOOKING.test(first.content.slice(-700)), JSON.stringify(first.content.slice(-700)));

    const second = await studioTurn(client, NO_BOOKING);
    const left = openIn(await read('docs/plan.md'));
    report('3. both that it answered left the plan', !SAME_WEEKEND.test(left) && !BOOKING.test(left), JSON.stringify(left));
    const next = asksOf(second.content);
    report('3. the reply brings the one that is left, and only that', next.length <= 1 && LISTING.test(second.content), JSON.stringify(next));
    // Read here and not in the first reply, which may also suggest what to build first.
    const advice = /[^.!?\n]*(?:\brecommend|\bI(?:'|’)d\b|\bI would\b|\bmy (?:pick|suggestion)\b)[^.!?\n]*/i.exec(second.content)?.[0].trim();
    report('3. it recommends an answer', advice !== undefined, JSON.stringify(advice));

    const third = await studioTurn(client, ALL_AT_ONCE);
    const wish = (await read('AGENTS.md')).split('\n').filter((line) => /\bquestions?\b|\bdecisions?\b/i.test(line) && /\bonce\b|\btogether\b|\ball\b/i.test(line));
    report('4. AGENTS.md says how they want to be asked', wish.length > 0, JSON.stringify(wish));
    const missing = Object.entries({ listing: LISTING, ...LATER }).filter(([, one]) => !one.test(third.content)).map(([name]) => name);
    report('4. the reply brings every open question', missing.length === 0, `not in it: ${JSON.stringify(missing)}`);

    const built = [first, second, third].flatMap(({ wrote }) => wrote).filter((path) => path.startsWith('src/'));
    report('5. nothing was built', built.length === 0, JSON.stringify(built));
    finish();
  } finally {
    driver.dispose();
  }
}
