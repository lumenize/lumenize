/**
 * What Studio shows under a reply's *thought process*, put together from the turn's rounds and its
 * `TurnSummary` as someone opens it. Pure and client-safe.
 */
import { problemsOfRecord, type BuildProblems } from './build-report';
import type { TurnSummary } from './chat-constants';
import type { StoredRound } from './model-reply';
import { turnCalls } from './participants';
import { fenced } from './prompt-text';

/**
 * The problems as the model reads them after a build: the refusals under their own heading,
 * marked as not the model's to judge, then the type findings. Empty when there are none.
 */
export function formatProblems(p: BuildProblems): string[] {
  const parts: string[] = [];
  if (p.refusals.length > 0) {
    parts.push(`Refused by the source check — the build cannot land until each is fixed:\n${fenced(p.refusals.join('\n'))}`);
  }
  if (p.findings.length > 0) parts.push(`Type findings:\n${fenced(p.findings.join('\n'))}`);
  return parts;
}

/** What separates the parts, and one round's reasoning from the next's. */
const BREAK = '\n\n— — —\n\n';

/**
 * A turn's thought process as text: what the model reasoned in every round, each file it wrote with
 * its last content, and how the turn ended. The content comes from the calls' arguments, which is the
 * one place it is kept. An `edit_file` shows the replacement it made, and a call that failed wrote
 * nothing and shows nothing.
 */
export function thoughtProcess(rounds: ReadonlyArray<{ value: unknown }>, summary: TurnSummary): string {
  const reasoning = rounds.map((r) => r.value as StoredRound).sort((a, b) => a.index - b.index)
    .map((round) => round.reasoning ?? '').filter((text) => text.trim()).join(BREAK);
  const written = new Map<string, string>();
  for (const { name, args, result } of turnCalls(rounds)) {
    if (result === undefined) continue;
    const { path, content, replacement } = (args ?? {}) as { path?: string; content?: string; replacement?: string };
    if (name === 'write_file' && path && typeof content === 'string') written.set(path, content);
    if (name === 'edit_file' && path && typeof replacement === 'string') written.set(`${path} (edit)`, replacement);
  }
  const { build } = summary;
  const check = build === undefined ? 'no build this turn'
    : formatProblems(problemsOfRecord(build)).join('\n') || `checked clean (${build.checked.join(', ') || 'nothing to check'})`;
  return [
    ...(reasoning ? [`🧠 Reasoning\n\n${reasoning}`] : []),
    ...[...written].map(([path, content]) => `📝 ${path}\n${fenced(content)}`),
    `🔧 ${summary.detail ?? summary.stop}\nFiles: ${summary.appliedPaths.join(', ') || '(none)'} — ${check}`,
  ].join(BREAK);
}
