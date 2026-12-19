#!/usr/bin/env node
// What the coaching changed in a run's scripts, for § *What the coaching changed in the scripts*.
//
//   node experiments/freehand-studio/coaching.mjs <artifacts-dir>...   from each dir's reply.json (the last turn)
//   node experiments/freehand-studio/coaching.mjs --log <run.log>...   the reads check's refusals, every turn
//
// From reply.json: the scripts that called readSource, how many of those slice or match the text (a loose
// test: indexOf, slice, substring, split, match or a `##` heading in the code), the values over 30,000
// characters, and the scripts that read or wrote .agents/notes.md. From a log: each refused value and the
// size of the next two scripts' values, from the Galaxy's `freehand run` lines.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { debugEntries } from './tally.mjs';

const args = process.argv.slice(2);
if (args[0] === '--log') {
  for (const f of args.slice(1)) {
    const rs = debugEntries(readFileSync(f, 'utf8')).filter((e) => e.message === 'freehand run').map((e) => e.data);
    rs.forEach((d, i) => {
      if (d.refused) console.log(f, `script ${i + 1} of ${rs.length} refused at ${d.valueChars}; next ${rs[i + 1]?.valueChars} (refused ${!!rs[i + 1]?.refused}), then ${rs[i + 2]?.valueChars}`);
    });
  }
} else {
  for (const dir of args) {
    const calls = JSON.parse(readFileSync(join(dir, 'reply.json'), 'utf8')).calls ?? [];
    const runs = calls.filter((c) => c.name === 'run');
    let readScripts = 0, sliced = 0, over = 0, notesWrites = 0, notesReads = 0;
    for (const c of runs) {
      const code = String(c.args?.code ?? '');
      const fns = c.result?.calls ?? [];
      if (fns.some((h) => h.fn === 'readSource')) {
        readScripts++;
        if (/indexOf|\.slice\(|\.substring\(|split\(|match\(|##/.test(code)) sliced++;
      }
      if (JSON.stringify(c.result?.value ?? '').length > 30_000) over++;
      if (/\.agents\/notes\.md/.test(code)) {
        if (fns.some((h) => h.fn === 'writeSource')) notesWrites++; else notesReads++;
      }
    }
    console.log(dir, JSON.stringify({ runs: runs.length, readScripts, sliced, valuesOver30k: over, notesWrites, notesReads }));
  }
}
