// Usage: node scripts/drive.mjs <workerUrl> [rounds] [mode] — runs /run `rounds` times and tallies B's fate.
const [base, rounds = '6', mode = 'hold'] = process.argv.slice(2);
const tally = { sharedIsolate: 0, noShared: 0, bCallFailed: 0, bInstanceChanged: 0, bIsolateChanged: 0, controlCallFailed: 0, controlInstanceChanged: 0 };
for (let i = 0; i < Number(rounds); i++) {
  const r = await (await fetch(`${base}/run?mode=${mode}&n=24&holdMs=6000`)).json();
  console.log(JSON.stringify(r));
  if (!r.b) { tally.noShared++; continue; }
  tally.sharedIsolate++;
  if (r.b.held && r.b.held.error) tally.bCallFailed++;
  if (r.b.after.instance !== r.b.before.instance) tally.bInstanceChanged++;
  if (r.b.after.isolate !== r.b.before.isolate) tally.bIsolateChanged++;
  if (r.control !== 'none') {
    if (r.control.held && r.control.held.error) tally.controlCallFailed++;
    if (r.control.after.instance !== r.control.before.instance) tally.controlInstanceChanged++;
  }
}
console.log(JSON.stringify(tally));
