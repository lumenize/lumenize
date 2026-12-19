#!/usr/bin/env node
// Prints the next free roadmap item number, or with --check audits the ones in use.
//
// Every `tasks/roadmap-*.md` shares one series of item handles, `RM1`, `RM2`, …. A number is
// assigned once and never reused, and an item that is built or dropped leaves its file, so the
// files in front of you do not show the highest number ever used. Git history does: this reads
// every RM number that ever appeared in a roadmap file, in history and in the working tree.
// `.claude/rules/workflow.md` § *Task files* has the convention.
//
//   node scripts/next-roadmap-id.mjs           → RM315
//   node scripts/next-roadmap-id.mjs --check   → exits 1 if two items define the same number
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = readdirSync(join(root, 'tasks')).filter((f) => /^roadmap-.*\.md$/.test(f)).sort();

// A line that DEFINES an item: a section heading, a table row's first cell, or a list row.
// A table row and the section it points at, in one file, are one definition.
const DEFINES = /^(?:#{2,4} RM(\d+):|\| RM(\d+) \||- (?:\[[ x]\] )?\*\*RM(\d+)\.)/;
const kindOf = (m) => (m[1] ? 'heading' : m[2] ? 'table row' : 'list row');

if (process.argv.includes('--check')) {
  const seen = new Map();
  let bad = 0;
  for (const f of files) {
    readFileSync(join(root, 'tasks', f), 'utf8').split('\n').forEach((line, i) => {
      const m = DEFINES.exec(line);
      if (!m) return;
      const id = `RM${m[1] ?? m[2] ?? m[3]}`;
      const here = { file: f, kind: kindOf(m), at: `tasks/${f}:${i + 1}` };
      const first = seen.get(id);
      if (!first) return void seen.set(id, here);
      const pair = new Set([first.kind, here.kind]);
      if (first.file === here.file && pair.has('heading') && pair.has('table row')) return;
      console.error(`${id} is defined twice: ${first.at} and ${here.at}`);
      bad++;
    });
  }
  if (bad) process.exit(1);
  console.log(`${seen.size} roadmap items, no number defined twice`);
} else {
  const history = execFileSync('git', ['log', '-p', '--all', '--format=', '--', 'tasks/roadmap-*.md'], {
    cwd: root, encoding: 'utf8', maxBuffer: 1 << 30,
  });
  const now = files.map((f) => readFileSync(join(root, 'tasks', f), 'utf8')).join('\n');
  let max = 0;
  for (const m of (history + now).matchAll(/\bRM(\d+)\b/g)) max = Math.max(max, Number(m[1]));
  console.log(`RM${max + 1}`);
}
