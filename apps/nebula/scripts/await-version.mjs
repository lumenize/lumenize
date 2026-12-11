#!/usr/bin/env node
/**
 * Wait until a deployed Worker serves the commit just deployed, and keeps serving it: the self-check
 * `deploy.sh` and `deploy-test.sh` both end with.
 *
 *   node scripts/await-version.mjs https://platform.lumenize-test.dev "$GIT_SHA"
 *
 * It asks `/_version?sha=<sha>` every 2 s and exits 0 once 10 answers in a row match. A miss, an
 * error status or no answer starts the count again, and it exits 1 when 5 minutes pass without such
 * a run. It prints one mark per answer: `M` a match, `x` a miss, `·` no usable answer.
 *
 * A single check is not enough: while a new version rolls out, the endpoint alternates between a
 * match and a miss. On 2026-12-02 a single check read a miss twice, once at each of two deploys, and
 * a later poll read `xMxMMMM…`. So one match proves as little as one miss.
 */
import { pathToFileURL } from 'node:url';

export const DEFAULTS = { streak: 10, intervalMs: 2_000, boundMs: 5 * 60_000 };

/** Whether the marks end in `streak` matches in a row. */
export function settled(marks, streak) {
  return marks.length >= streak && /^M+$/.test(marks.slice(-streak));
}

/** One answer from `/_version`, as its mark and the text to show if the wait fails. */
async function ask(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000), headers: { 'cache-control': 'no-cache' } });
    const text = (await res.text()).slice(0, 200);
    if (!res.ok) return { mark: '·', text: `${res.status} ${text}` };
    let body;
    try { body = JSON.parse(text); } catch { return { mark: '·', text }; }
    return { mark: body?.match === true ? 'M' : 'x', text };
  } catch (e) {
    return { mark: '·', text: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Poll `<origin>/_version?sha=<sha>` until `streak` answers in a row match, or `boundMs` passes.
 * Resolves with whether it settled, the marks, and the last answer's text.
 */
export async function awaitVersion(origin, sha, options = {}, write = (s) => process.stdout.write(s)) {
  const { streak, intervalMs, boundMs } = { ...DEFAULTS, ...options };
  const url = `${origin}/_version?sha=${encodeURIComponent(sha)}`;
  const deadline = Date.now() + boundMs;
  let marks = '';
  let last = 'no answer';
  for (;;) {
    const answer = await ask(url);
    marks += answer.mark;
    last = answer.text;
    write(answer.mark);
    if (settled(marks, streak)) return { ok: true, marks, last };
    if (Date.now() >= deadline) return { ok: false, marks, last };
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [origin, sha] = process.argv.slice(2);
  if (!origin || !sha) {
    console.error('usage: node scripts/await-version.mjs <origin> <sha>');
    process.exit(2);
  }
  const { streak, intervalMs, boundMs } = DEFAULTS;
  process.stdout.write(`  waiting for ${streak} matches in a row, ${intervalMs / 1000} s apart: `);
  const { ok, last } = await awaitVersion(origin, sha);
  process.stdout.write('\n');
  if (!ok) console.error(`❌ no ${streak} matches in a row within ${boundMs / 60_000} min; the last answer: ${last}`);
  process.exitCode = ok ? 0 : 1;
}
