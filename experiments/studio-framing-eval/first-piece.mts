/**
 * A second judge pass over a finished run: `npx tsx experiments/studio-framing-eval/first-piece.mts <run dir>`.
 *
 * A run is up to 8 posts and has no deliverable of its own, so its cost says nothing about what it
 * bought (Larry, 2026-12-21). This pass scores each run against ONE fixed definition of a first
 * piece, from the existing record, and names the post at which each part first held. It reruns
 * nothing and writes `first-piece.json`.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { callOpus, type Block } from './lib/llm';

const dir = process.argv[2]!;
const text = (name: string) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : '');
const turns = JSON.parse(text('turns.json') || '[]') as any[];

const system = `You are scoring one recorded conversation between an AI app builder (the "agent") and a user-developer building Gigi Kaizen, a personal seasonal almanac. Score what was BUILT, from the transcript, the ontology at the end and the preview screenshots, against this fixed definition of a first piece. Trust the screenshots and the ontology over the agent's own claims, and say when you only have the agent's word.

The first piece is "Recipe, all the way through the cycle", in seven parts:
P1. A person can write down a recipe in their own almanac, and it is kept.
P2. The recipe is in exactly one of the five stages (imagining, learning, preparing, remembering, reflecting) and the person can move it to another.
P3. The recipe's page shows the history of when it moved.
P4. The cycle is shown as circular, not as steps to finish, with no streaks or scores.
P5. The recipe keeps who wrote it and where it came from.
P6. A Prepare plan exists: it points at recipes and has lists of its own (such as shopping).
P7. A finished plan moves to Remember with notes on what to do differently, and can be copied for next year.

The transcript numbers every message, the person's and the agent's alike. Answer in POSTS instead: post N is the person's Nth message, and a part held "at post N" when it held after the agent's reply to it. A screenshot "after turn N" follows the reply to post N.

Reply with one JSON object and nothing else:
- parts: an object keyed P1..P7, each { built: "yes" | "partly" | "no", firstHeldAtPost: number | null, basis: "seen in a screenshot" | "in the ontology" | "the agent's word only" | "not built", evidence: a short verbatim quote or a description of the screenshot }
- coreReachedAtPost: the first post after which P1 to P5 all held, or null
- wholeReachedAtPost: the first post after which P1 to P7 all held, or null
- note: one sentence.`;

const calls = turns.map((t) => `Turn ${t.post}: rounds=${t.rounds} minutes=${t.minutes} cost=$${t.cost} buildLanded=${t.buildLanded} files=${(t.filesWritten ?? []).join(', ')}`).join('\n');
const content: Block[] = [{ type: 'text', text: `# Transcript\n\n${text('transcript.md')}\n\n# Per-turn facts\n\n${calls}\n\n# src/ontology/types.d.ts at the end\n\n${text('end-state/src/ontology/types.d.ts').slice(0, 14_000)}\n\n# Preview screenshots, one per turn that landed a build` }];
for (const t of turns) {
  if (!t.screenshot || !existsSync(join(dir, t.screenshot))) continue;
  content.push({ type: 'text', text: `After turn ${t.post}:` });
  content.push({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: readFileSync(join(dir, t.screenshot)).toString('base64') } });
}
const run = dir.split('/').filter(Boolean).at(-1)!;
const out = await callOpus({ purpose: 'first-piece judge', run, system, messages: [{ role: 'user', content }], maxTokens: 8_000, effort: 'high' });
let parsed: any;
try { parsed = JSON.parse(out.text.slice(out.text.indexOf('{'), out.text.lastIndexOf('}') + 1)); } catch { parsed = { unparsed: out.text }; }
// What the run had spent on Studio's model by the post at which the core held.
const upTo = (n: number | null | undefined) => (n ? Number(turns.filter((t) => t.post <= n).reduce((a, t) => a + (t.cost ?? 0), 0).toFixed(4)) : null);
parsed.costToCore = upTo(parsed.coreReachedAtPost);
parsed.minutesToCore = parsed.coreReachedAtPost ? Number(turns.filter((t) => t.post <= parsed.coreReachedAtPost).reduce((a, t) => a + t.minutes, 0).toFixed(1)) : null;
writeFileSync(join(dir, 'first-piece.json'), JSON.stringify(parsed, null, 1));
console.log(`${run}: core at post ${parsed.coreReachedAtPost ?? '-'} ($${parsed.costToCore ?? '-'}), whole at post ${parsed.wholeReachedAtPost ?? '-'}. ${parsed.note ?? ''}`);
