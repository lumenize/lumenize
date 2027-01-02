/** Prints the tables of RESULTS.md from `raw/`. "Middle" is the median, and "slowest" the maximum. */
import { readdirSync, readFileSync } from 'node:fs';
const raw = new URL('./raw/', import.meta.url);
const read = (keep) => readdirSync(raw).filter((f) => f.endsWith('.json') && f.endsWith('.saving.json') === keep).map((f) => JSON.parse(readFileSync(new URL(f, raw), 'utf8')));
const all = read(false), saving = read(true);
const mid = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const ms = (a) => (a.length ? `${Math.round(mid(a))} / ${Math.round(Math.max(...a))}` : '');
const sum = (measures, name) => measures.filter((m) => m.name === name).map((m) => m.ms);
const order = ['desktop', 'phone', 'phone-raw'];
all.sort((a, b) => order.indexOf(a.profile) - order.indexOf(b.profile) || a.version.localeCompare(b.version) * -1 || b.set.localeCompare(a.set));
const name = (r) => `${r.set} ${r.version} ${r.profile}`.padEnd(28);

console.log('NEW LOAD, middle / slowest in ms: page | entries arriving | stored | search | painted | total || wire MB, message MB, page messages, page busy between them');
for (const r of all) {
  const parts = r.results.map(({ load: l, wire }) => {
    const pages = l.received.length;
    const asked = l.sent.slice(-pages);
    if (!pages) return { total: l.states.result, wire: wire.down / 1e6, raw: 0, pages };
    const last = l.received.at(-1).at, start = l.measures[0].at, end = Math.max(...l.measures.map((m) => m.at + m.ms));
    return { page: asked[0].at, arriving: last - asked[0].at, stored: start - last, search: end - start, painted: l.states.result - end, total: l.states.result,
      wire: wire.down / 1e6, raw: l.received.reduce((n, f) => n + f.size, 0) / 1e6, pages, busy: asked.slice(1).reduce((n, s, i) => n + s.at - l.received[i].at, 0),
      early: l.states.result < last, skeleton: l.states.skeleton };
  });
  const of = (k) => ms(parts.map((p) => p[k]).filter((v) => v !== undefined));
  console.log(name(r), ['page', 'arriving', 'stored', 'search', 'painted', 'total'].map(of).join(' | '), '||', mid(parts.map((p) => p.wire)).toFixed(2), mid(parts.map((p) => p.raw)).toFixed(2), parts[0].pages, of('busy'), `runs ${parts.length} index ${r.results[0].benchmark} result before last page: ${parts.some((p) => p.early)}`);
}
console.log('\nEACH LETTER, middle / slowest in ms: typing | deleting | all | the search alone || Event Timing, all');
for (const r of all.filter((x) => x.results[0].typing)) {
  const keys = r.results.flatMap((x) => x.typing.keys.map((k, i) => ({ ...k, typing: i % 10 >= 5 })));
  console.log(name(r), ms(keys.filter((k) => k.typing).map((k) => k.ms)), '|', ms(keys.filter((k) => !k.typing).map((k) => k.ms)), '|', ms(keys.map((k) => k.ms)), '|', ms(r.results.flatMap((x) => sum(x.typing.measures, 'search'))),
    '||', ms(r.results.flatMap((x) => x.typing.events.map((e) => e.ms))), `n=${keys.length}`, 'by word typed:', ['p', 'pe', 'pea', 'peac', 'peach'].map((w) => `${w} ${ms(keys.filter((k) => k.typing && k.word === w).map((k) => k.ms))}`).join(', '), '; deleted to:', ['peac', 'pea', 'pe', 'p', ''].map((w) => `"${w}" ${ms(keys.filter((k) => !k.typing && k.word === w).map((k) => k.ms))}`).join(', '));
}
console.log('\nSOMEONE ELSE SAVES, middle / slowest in ms: one save, arrival to paint | lower | search');
for (const r of all.filter((x) => x.results[0].saves)) {
  console.log(name(r), ms(r.results.flatMap((x) => x.saves.map((s) => s.ms))), '|', ms(r.results.flatMap((x) => sum(x.saveMeasures, 'lower'))), '|', ms(r.results.flatMap((x) => sum(x.saveMeasures, 'search'))));
}
console.log('\nEACH LETTER WITH A SAVE EVERY SECOND, middle / slowest in ms | letters over 100 ms');
for (const r of saving) { const k = r.results.flatMap((x) => x.typingWhileSaving.keys.map((one) => one.ms)); console.log(name(r), ms(k), '|', `${k.filter((v) => v > 100).length} of ${k.length}`, `saves a run ${mid(r.results.map((x) => x.savesWhileTyping))}`); }
console.log('\nTHE LONGEST THE PAGE IS BUSY AT ONE TIME DURING A LOAD, middle / slowest in ms');
for (const r of all) console.log(name(r), ms(r.results.map((x) => Math.max(0, ...x.load.long.map((l) => l.ms)))));
console.log('\nMEMORY after a full collection, middle: JS heap MB | process MB || the same after the typing and saves');
for (const r of all) console.log(name(r), mid(r.results.map((x) => x.memoryLoaded.heapMB)).toFixed(0), '|', mid(r.results.map((x) => x.memoryLoaded.processMB)).toFixed(0), '||', r.results[0].memoryAfter ? `${mid(r.results.map((x) => x.memoryAfter.heapMB)).toFixed(0)} | ${mid(r.results.map((x) => x.memoryAfter.processMB)).toFixed(0)}` : '');
console.log('\nFOUND', JSON.stringify(Object.fromEntries(all.map((r) => [r.set, r.expected]))));
