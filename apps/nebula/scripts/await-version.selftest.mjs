#!/usr/bin/env node
/**
 * The deploy self-check waits for a run of matches, never a single one. A local server answers
 * `/_version` from a script of answers, as a rollout does: a match among misses does not settle the
 * wait, and neither does an error status in the middle of a run. Run by the package `test` script.
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { awaitVersion } from './await-version.mjs';

/** Serve `/_version` from `script`, one answer per request, repeating the last one. */
async function serve(script) {
  let asked = 0;
  const server = createServer((req, res) => {
    const answer = script[Math.min(asked++, script.length - 1)];
    if (answer === 'error') { res.writeHead(503).end('rolling'); return; }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ match: answer === 'match', dirty: false }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return { origin: `http://127.0.0.1:${port}`, asked: () => asked, close: () => server.close() };
}

const quick = { streak: 3, intervalMs: 5, boundMs: 2_000 };
const silent = () => {};

// A rollout: a match among misses does not settle the wait; the run of three that follows does.
{
  const s = await serve(['miss', 'match', 'miss', 'match', 'match', 'match']);
  const result = await awaitVersion(s.origin, 'abc', quick, silent);
  s.close();
  assert.equal(result.ok, true);
  assert.equal(result.marks, 'xMxMMM', 'the wait must not end at the first match');
  assert.equal(s.asked(), 6);
}

// An error status breaks a run of matches as a miss does.
{
  const s = await serve(['match', 'match', 'error', 'match', 'match', 'match']);
  const result = await awaitVersion(s.origin, 'abc', quick, silent);
  s.close();
  assert.equal(result.marks, 'MM·MMM', 'a 503 must not count toward the run');
}

// A deploy that never matches fails once the bound passes, with the last answer to show.
{
  const s = await serve(['miss']);
  const result = await awaitVersion(s.origin, 'abc', { ...quick, boundMs: 100 }, silent);
  s.close();
  assert.equal(result.ok, false);
  assert.match(result.last, /"match":false/);
}

console.log('await-version selftest: ok');
