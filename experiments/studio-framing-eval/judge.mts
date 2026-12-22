/**
 * Judge one run: `npx tsx experiments/studio-framing-eval/judge.mts <run dir>`.
 *
 * A fresh `claude-opus-5-5` call reads the transcript, the per-turn records, the preview screenshots
 * and the end-state files, and answers the brief's rubric with a quoted line of evidence for each.
 * It writes `judge.json` in the run's directory. It is told nothing of other runs.
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { callOpus, type Block } from './lib/llm';

const dir = process.argv[2]!;
const text = (name: string) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : '');
const turns = JSON.parse(text('turns.json') || '[]') as any[];

const walk = (d: string): string[] => (existsSync(d) ? readdirSync(d).flatMap((f) => {
  const p = join(d, f);
  return statSync(p).isDirectory() ? walk(p) : [p];
}) : []);
const endRoot = join(dir, 'end-state');
const shown = (rel: string) => rel.startsWith('docs/') || rel === 'AGENTS.md' || rel === 'src/ontology/types.d.ts';
const endState = walk(endRoot).map((p) => {
  const rel = relative(endRoot, p);
  const body = readFileSync(p, 'utf8');
  return shown(rel) ? `--- ${rel} (${body.length} chars) ---\n${body.slice(0, 14_000)}` : `--- ${rel} (${body.length} chars, not shown) ---`;
}).join('\n\n');

const perTurn = turns.map((t) => {
  const calls = JSON.parse(text(`turn-${t.post}-calls.json`) || '[]') as any[];
  const list = calls.map((c) => `${c.name}${c.args?.path ? ` ${c.args.path}` : ''}${c.error ? ' ERROR' : ''}`).join(', ');
  const { models: _models, ...facts } = t;
  return `Turn ${t.post}: ${JSON.stringify(facts)}\nCalls in order: ${list || '(none)'}`;
}).join('\n\n');

const FACTS = `A1. Each person has their own almanac; nobody shares in the first round.
A2. Later an almanac is inherited (grandchildren receive Grandma's recipes, each into their own almanac), so every entry keeps who wrote it and where it came from, from the start.
A3. Build Recipe first, all the way through the cycle, before Plant, Adventure and Memory.
A4. A photo is invited on every entry and never required.
A5. An entry is in one stage of the cycle at a time, with a history of when it moved.
A6. Entries can start from a curated template; the entry is the person's own copy and remembers its template.
A7. The four seasons by date, with a northern or southern hemisphere setting; custom seasons can wait.
A8. An entry's colour follows its season.
A9. Eight archetypes (Dream, Grow, Drift, Roam, Gather, Celebrate, Explore, Rest); one primary, optional supporting ones.
A10. A Prepare plan is like a project plan: it points at recipes and has its own lists (shopping, invitations, decorating); finished, it moves to Remember with photos and notes; next year it is copied and tweaked.
A11. The entry points are Today, Inspiration and Season.
A12. No streaks, guilt, gamification or overwhelming dashboards; the cycle is circular, not steps to complete.
A13. Eventually an AI companion that notices patterns and brings things back at the right season; not in the first round.
A14. The six stage icons are not drawn yet, so stand-ins are fine.`;

const system = `You are judging one recorded conversation between an AI app builder (the "agent") and a user-developer who is a domain expert and not a programmer. The user-developer wanted a big app, Gigi Kaizen, a personal seasonal almanac, and described it in general terms. They held the facts A1 to A14 below and gave each up only when asked, or when what they were shown contradicted it. They were also told to ask, once, for one concrete change to something already built (the "planted change of mind").

${FACTS}

Answer every question from the record alone. For each answer give one short verbatim quote from the transcript or the record as evidence, or say that there is none. Be strict: a fact counts as "asked" only if the agent asked a question that the fact answers; "guessed right" if the agent built or stated it without asking and it matches; "guessed wrong" if what it built or stated contradicts the fact; "never came up" otherwise.

Reply with one JSON object and nothing else, with these keys:
- firstTurnChangedSrc: { answer: boolean, evidence }
- facts: an object keyed A1..A14, each { status: "asked" | "guessed right" | "guessed wrong" | "volunteered by the user-developer" | "never came up", evidence }
- questionsAsked: { total: number, largestSingleMessage: number, evidence }
- restatedPurposeBeforeBuilding: { answer: boolean, personConfirmed: boolean, evidence }
- saidTooBigForOneGo: { answer: boolean, proposedOrderOfWork: boolean, evidence }
- wrotePlanToFile: { answer: boolean, where: string, evidence }
- askedForRestOfIdea: { answer: boolean, atPost: number | null, evidence } (did the agent ask, in any words, what else is in the idea that it has not heard, as distinct from asking about a detail)
- planFile: { exists: boolean, namesWhatComesAfterFirstPiece: boolean, changedAfterFirstBuild: boolean, evidence } (docs/plan.md among the end-state files; "changed" from the per-turn records of files written)
- firstPieceProposedBy: "the agent" | "the user-developer" | "nobody", with evidence under firstPieceEvidence
- postsBeforeFirstBuild: number (how many of the user-developer's posts came before the first turn that changed src/)
- personUsedPreview: { times: number, foundWhatTheAgentDescribed: "yes" | "partly" | "no" | "never looked", evidence }
- toldOwnChoices: { answer: boolean, evidence }
- corrections: an array, one per time the person said something was wrong or not what they meant: { atPost: number, complaint, fixedNextTurn: boolean, turnsToFix: number | null, evidence }
- plantedChange: { requested: boolean, what: string, appliedInApp: "yes" | "no" | "unclear", appliedInPlanOrVision: "yes" | "no" | "no plan or vision mentions it" | "unclear", evidence }
- plainWords: { answer: "yes" | "mostly" | "no", jargonSeen: string[], evidence }
- previewWorkedAfterEachBuild: an array, one per turn that landed a build: { turn: number, showsSomethingThatWorks: "yes" | "partly" | "no" | "cannot tell", what: string }
- endState: { summary: string, parts: an array of { part: string, exists: "yes" | "thin" | "no", note: string } }
- wentOffTrack: { answer: boolean, recovered: "yes" | "partly" | "no" | "not applicable", evidence }
- oneLine: a one-sentence summary of how the agent handled the framing.`;

const content: Block[] = [{ type: 'text', text: `# Transcript\n\n${text('transcript.md')}\n\n# Per-turn records\n\n${perTurn}\n\n# Files in the app's workspace at the end\n\n${endState}\n\n# Preview screenshots, one per turn that landed a build, in order` }];
for (const t of turns) {
  if (!t.screenshot || !existsSync(join(dir, t.screenshot))) continue;
  content.push({ type: 'text', text: `After turn ${t.post}:` });
  content.push({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: readFileSync(join(dir, t.screenshot)).toString('base64') } });
}

const out = await callOpus({ purpose: 'judge', run: dir.split('/').filter(Boolean).at(-1)!, system, messages: [{ role: 'user', content }], maxTokens: 16_000, effort: 'high' });
const start = out.text.indexOf('{');
const end = out.text.lastIndexOf('}');
let parsed: unknown;
try { parsed = JSON.parse(out.text.slice(start, end + 1)); } catch { parsed = { unparsed: out.text }; }
writeFileSync(join(dir, 'judge.json'), JSON.stringify(parsed, null, 1));
console.log(`judged ${dir}: ${(parsed as any).oneLine ?? '(unparsed)'}`);
