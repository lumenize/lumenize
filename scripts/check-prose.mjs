#!/usr/bin/env node
// Prose-voice budgets for hand-read documents (ADRs, docs/vision, task files,
// .claude/rules). See .claude/rules/prose-voice.md for what each budget is for
// and where its number came from.
//
//   node scripts/check-prose.mjs [file ...]     # defaults to every governed file
//   npm run audit:prose
//
// Exits non-zero if any GATE is exceeded. REPORT-only metrics never fail the
// run; they are printed so a drift shows up before it needs a gate.

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, extname } from 'node:path'

const ROOT = process.cwd()

// Bare abstract nouns used as the subject of a sentence — the single metric that
// separated the hand-reviewed documents from the rest by more than 5x.
const ABSTRACT_SUBJECTS =
  /\b(?:the|its|that|this)\s+(reflex|shape|class|mechanism|property|invariant|asymmetry|inversion|framing|altitude|surface|posture|primitive|substrate|tell|move)\b/gi

// A count of the items a document goes on to list: "Three things stand in the way", "Two
// questions are open". The list gains an item and nothing updates the number, so Larry
// rewrites each one by hand as "A few things…". Report-only on a full run, and in the
// edit hook only a phrase the edit ADDED is reported. prose-voice.md § *The moves that
// make the difference* has the rule.
const COUNTED_LIST =
  /\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|[2-9]|1[0-9])\s+(?:[a-z-]+\s+){0,2}?(?:things|questions|reasons|steps|items|points|consequences|cases|ways|options|alternatives|changes|costs|fixes|problems|facts|findings|decisions|sections|phases|parts|pieces|moves|kinds|bullets|rows|claims|goals|blockers|gaps|risks|limbs|defects|failures)\b/gi
const countedLists = (t) => [...new Set((t.match(COUNTED_LIST) || []).map((m) => m.toLowerCase().replace(/\s+/g, ' ')))]

const GOVERNED = [
  { dir: 'docs/adr', kind: 'adr', maxBytes: 13_000 },
  // 80KB, raised from 60KB 2026-09-24 (Larry). auth.md had grown past 60KB carrying real
  // decisions, and the gate's only cheap satisfying edit was to DEFER the decision rather
  // than trim — which is the repair prose-voice.md § The budgets already refuses to invite
  // for the ⚠️ count. The trim auth.md owes is still owed; it is just not a blocker on
  // recording what we decided.
  { dir: 'docs/vision', kind: 'vision', maxBytes: 80_000 },
  { dir: 'tasks', kind: 'task', maxBytes: null, skip: /\/(archive|icebox|nightly)\// },
  { dir: '.claude/rules', kind: 'rule', maxBytes: null },
  { dir: '.claude/skills', kind: 'rule', maxBytes: null },
]

// Budgets are per GENRE, because the hand-written documents differ by genre and the
// difference is real: a task file is a cold-start spec and packs decision, rationale and
// citation into one sentence, where a vision doc leads a reader. Every number is set at
// what the hand-written reference for THAT genre measures.
//   adr/vision  → docs/vision/auth.md, docs/adr/015-passage-and-dominion.md
//   task/rule   → tasks/archive/nebula-invite.md § Context..Constraints (Larry, by hand)
const BY_KIND = {
  adr:    { maxBulletWords: 150, avgSentenceWords: 22 },
  vision: { maxBulletWords: 150, avgSentenceWords: 22 },
  task:   { maxBulletWords: 185, avgSentenceWords: 27 },
  rule:   { maxBulletWords: 185, avgSentenceWords: 27 },
  prose:  { maxBulletWords: 185, avgSentenceWords: 27 },
}

const LABEL = { adr: 'an ADR', vision: 'a vision doc', task: 'a task file', rule: 'a rule', prose: 'prose' }

const GATES = {
  // ⚠️ density is deliberately NOT gated — see prose-voice.md § *The moves that make the
  // difference*. It is the one budget whose cheapest satisfying edit makes a document
  // worse (delete a true warning to hit a number), and a file whose subject is traps
  // SHOULD carry many. The count is still reported, as data rather than as a gate.
  // Rate alone is unstable on a short file — two fair uses in 6KB reads as 0.32.
  // Both conditions must hold: enough of them to be a habit, dense enough to bite.
  abstractPerKb: 0.30,   // target 0.15 — ADR-015 sits at 0.09, ADR-019 at 0.87
  abstractMinCount: 4,
  // The share of sentences carrying four or more commas. One number serves every genre:
  // auth.md 2.9%, ADR-015 3.3%, invite pass-1 4.1%, measured 2026-12-02 with sentenceTexts.
  chainedMax: 0.05,
  // The same guard as abstractMinCount: on a short file, a few fair lists of five read as
  // a rate over budget.
  chainedMinCount: 4,
}

function stripCode(t) {
  return t.replace(/```[\s\S]*?```/g, '').replace(/^---\n[\s\S]*?\n---\n/, '')
}

// Warnings are counted everywhere EXCEPT inside a table row: a table cell naming
// the glyph is documentation of the metric, not a warning being spent.
const countWarn = (t) =>
  t.split('\n')
    .filter((l) => !l.trim().startsWith('|'))
    .reduce((n, l) => n + (l.match(/⚠️/g) || []).length, 0)

// Date / Status / Deciders / Evidence are header FIELDS, not prose. They are
// excluded from every prose metric and reported separately, so a legitimately
// long Status line does not spend a document's warning budget.
const HEADER_FIELD = /^\*\*(?:Date|Status|Deciders|Evidence)\*\*:/
function splitHeader(t) {
  const lines = t.split('\n')
  const header = []
  const body = []
  let inField = false
  for (const l of lines) {
    if (HEADER_FIELD.test(l)) { inField = true; header.push(l); continue }
    if (inField && l.trim() && !/^#/.test(l)) { header.push(l); continue }
    inField = false
    body.push(l)
  }
  return { header: header.join('\n'), body: body.join('\n') }
}

function sentences(t) {
  const body = stripCode(t)
    .split('\n')
    .filter((l) => !l.trim().startsWith('|'))
    .join('\n')
    .replace(/[*`_>#[\]]/g, '')
  return body
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim().split(/\s+/).length)
    .filter((n) => n > 3)
}

// Sentences with their line numbers, for the checks that name a sentence rather than
// average over a file. A block ends at a blank line, a list marker, a heading, a table or a
// fence, so a list item with no full stop does not run into the next one. Inline code
// becomes one word, since a comma inside `{uri, effect}` joins no clauses.
function sentenceTexts(raw) {
  const lines = raw.split('\n')
  const out = []
  let i = 0
  if (lines[0] === '---') { i = 1; while (i < lines.length && lines[i] !== '---') i++; i++ }
  let inFence = false
  let inHeader = false
  let block = null
  const flush = () => {
    if (!block) return
    const text = block.lines.join('\n')
    let offset = 0
    // A sentence can end inside bold or a quote: `first.** The` and `it." Then` both split.
    for (const s of text.split(/(?<=[.!?][*_)"'”’]*)\s+/)) {
      const at = text.indexOf(s, offset)
      offset = at + s.length
      const clean = s
        .replace(/`[^`\n]*`/g, 'CODE')
        .replace(/\]\([^)]*\)/g, ']')
        .replace(/[*>#[\]]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
      if (clean.split(' ').length > 3) {
        out.push({ line: block.start + 1 + (text.slice(0, at).match(/\n/g) || []).length, text: clean })
      }
    }
    block = null
  }
  for (; i < lines.length; i++) {
    const l = lines[i]
    const tr = l.trim()
    if (/^```/.test(tr)) { flush(); inFence = !inFence; continue }
    if (inFence) continue
    if (HEADER_FIELD.test(l)) { flush(); inHeader = true; continue }
    if (inHeader && tr && !/^#/.test(tr)) continue
    inHeader = false
    if (!tr || tr.startsWith('|') || /^#/.test(tr)) { flush(); continue }
    if (/^\s*(?:[-*]\s|\d+\.\s)/.test(l)) flush()
    if (!block) block = { start: i, lines: [] }
    block.lines.push(l.replace(/^\s*(?:[-*]\s|\d+\.\s)/, ''))
  }
  flush()
  return out
}

// A sentence carrying four or more commas joins five or more facts or clauses, and leaves
// the reader to work out what each "which" or "it" belongs to. ASD-STE100 writes one
// instruction per sentence for the same reason. prose-voice.md § *Sentences* has the rule.
// Text inside double quotes is a mention, as for the vocabulary check below: a writer who
// quotes a source cannot split the source's sentence.
const unquoted = (t) => t.replace(/"[^"]*"|“[^”]*”/g, ' ')
const commaCount = (s) => (unquoted(s.text).match(/,/g) || []).length
const isChained = (s) => commaCount(s) >= 4
const clip = (s) => (s.length > 90 ? s.slice(0, 87) + '…' : s)

// A file may declare the one name it uses for a thing, and the names it rejects for it:
//   vocabulary:
//     client: [watcher, receiver, subscriber]
// A rejected name in prose is a use the file itself ruled out. Code, and text inside
// double quotes, are mentions, not uses, so they are skipped.
function declaredVocabulary(raw) {
  const fm = raw.match(/^---\n([\s\S]*?)\n---\n/)
  if (!fm) return []
  const block = fm[1].match(/^vocabulary:\s*\n((?:[ \t]+.*\n?)*)/m)
  if (!block) return []
  const out = []
  for (const l of block[1].split('\n')) {
    const m = l.match(/^\s+([^:#]+?):\s*\[([^\]]*)\]/)
    if (m) for (const r of m[2].split(',').map((x) => x.trim()).filter(Boolean)) out.push({ keep: m[1].trim(), reject: r })
  }
  return out
}

const wordRe = (w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:s|es)?\\b`, 'i')

function rejectedUses(raw, sents) {
  const vocab = declaredVocabulary(raw)
  if (!vocab.length) return []
  const hits = []
  for (const s of sents) {
    const prose = unquoted(s.text)
    for (const v of vocab) {
      if (wordRe(v.reject).test(prose)) hits.push({ line: s.line, keep: v.keep, reject: v.reject, text: s.text })
    }
  }
  return hits
}

// Each rejected name owes the reader the reason it lost, in a table row: the file's
// Definitions, Terminology or Decisions table. Frontmatter is for the next editor, so a
// reason kept there never reaches the reader. This confirms only that the name is recorded
// where its reason goes; whether the row gives one is for a reader to judge.
function unexplainedRejects(raw) {
  const vocab = declaredVocabulary(raw)
  if (!vocab.length) return []
  const rows = []
  let fenced = false
  for (const l of raw.replace(/^---\n[\s\S]*?\n---\n/, '').split('\n')) {
    if (/^\s*(?:```|~~~)/.test(l)) { fenced = !fenced; continue }
    if (!fenced && /^\s*\|/.test(l) && !/^\s*\|[\s:|-]+$/.test(l)) rows.push(l.replace(/`/g, ''))
  }
  return vocab.filter((v) => !rows.some((r) => wordRe(v.reject).test(r)))
}

function bullets(t) {
  const out = []
  let cur = null
  for (const line of stripCode(t).split('\n')) {
    if (/^\s*(?:[-*]\s|\d+\.\s)/.test(line)) {
      if (cur) out.push(cur)
      cur = line
    } else if (cur && line.trim() && !/^\s*(?:[#|]|>)/.test(line)) {
      cur += ' ' + line
    } else {
      if (cur) out.push(cur)
      cur = null
    }
  }
  if (cur) out.push(cur)
  return out.map((b) => b.trim().split(/\s+/).length)
}

function paragraphs(t) {
  return stripCode(t)
    .split(/\n\s*\n/)
    .filter((p) => p.trim() && !/^\s*(?:[|#]|---|\*\*(?:Date|Status|Deciders|Evidence))/.test(p))
    .map((p) => p.trim().split(/\s+/).length)
}

function sections(t) {
  const parts = []
  let head = '(preamble)'
  let buf = []
  for (const line of t.split('\n')) {
    if (/^#{2,4}\s/.test(line)) {
      parts.push({ head, body: buf.join('\n') })
      head = line.replace(/^#+\s*/, '').trim()
      buf = []
    } else buf.push(line)
  }
  parts.push({ head, body: buf.join('\n') })
  return parts
}

// Six-word shingles shared between a later section and an earlier one — the
// backward restatement that costs a reader the most (a forward-looking summary
// is fine and is not what this catches, because it looks ahead, not behind).
// A phase's reader is the implementer transcribing it at /build-task, not Larry — he
// reads only the Pass-1 sections. So a Pass-1 point reappearing in a phase is the
// cross-file case, not the backward one, and the test to apply there is different:
// the phase keeps the INSTRUCTION, the rationale stays upstream. See
// .claude/rules/prose-voice.md § *Duplication — the reader decides it*.
const isPhaseHead = (head) => /^phase\s*\d/i.test(head)

function backwardRestatements(t) {
  const secs = sections(stripCode(t)).filter((s) => s.body.trim())
  const seen = new Map()
  const hits = []
  const shingle = (body) => {
    const w = body
      .replace(/\]\([^)]*\)/g, ' ')          // markdown link targets
      .replace(/https?:\/\/\S+/g, ' ')       // bare URLs
      .replace(/`[^`]*`/g, ' ')              // inline code / symbol names
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((x) => x.length > 2)
    const out = []
    for (let i = 0; i + 6 <= w.length; i++) out.push(w.slice(i, i + 6).join(' '))
    return out
  }
  for (const s of secs) {
    for (const sh of shingle(s.body)) {
      if (seen.has(sh) && seen.get(sh) !== s.head) {
        hits.push({ from: seen.get(sh), to: s.head, text: sh, toPhase: isPhaseHead(s.head) })
      } else if (!seen.has(sh)) seen.set(sh, s.head)
    }
  }
  const uniq = []
  const key = new Set()
  for (const h of hits) {
    const k = `${h.from}->${h.to}`
    if (key.has(k)) continue
    key.add(k)
    uniq.push(h)
  }
  return uniq
}

// A REGISTER is appended to, grepped, and read one row at a time — never start to
// finish. The budgets assume the opposite reader, so they measure the wrong thing:
// "longest bullet" prices a long row against a reader's pass through the document,
// and in a register each row IS the unit and has to carry its own context. A file
// declares itself one in frontmatter (`reading_mode: register`); metrics are still
// computed and reported, they just do not gate. See .claude/rules/prose-voice.md
// § *Registers are consulted, not read*. Declared per FILE rather than listed here on
// purpose — a list in this script is wrong the first time a second register appears.
const declaresRegister = (raw) => {
  const fm = raw.match(/^---\n([\s\S]*?)\n---\n/)
  return !!fm && /^reading_mode:\s*register\s*$/m.test(fm[1])
}

function analyze(path, kind, maxBytes) {
  const raw = readFileSync(path, 'utf8')
  const { header, body: t } = splitHeader(raw)
  const kb = t.length / 1000
  const sent = sentences(t)
  const bul = bullets(t)
  const par = paragraphs(t).sort((a, b) => a - b)
  const warnTotal = countWarn(t)
  const abstract = (t.match(ABSTRACT_SUBJECTS) || []).length
  const sents = sentenceTexts(raw)
  const chained = sents.filter(isChained)
  const chainedRate = sents.length ? chained.length / sents.length : 0
  const rejected = rejectedUses(raw, sents)
  const unexplained = unexplainedRejects(raw)

  const failures = []
  const push = (cond, msg) => cond && failures.push(msg)

  const k = BY_KIND[kind] ?? BY_KIND.prose
  const over = bul.filter((n) => n > k.maxBulletWords)
  push(
    over.length > 0,
    `${over.length} bullet(s) over ${k.maxBulletWords} words for ${LABEL[kind] ?? kind} (longest ${Math.max(...bul, 0)})`,
  )
  const avg = sent.length ? sent.reduce((a, b) => a + b, 0) / sent.length : 0
  push(avg > k.avgSentenceWords, `avg sentence ${avg.toFixed(1)}w (budget ${k.avgSentenceWords} for ${LABEL[kind] ?? kind})`)
  const abstractRate = abstract / kb
  push(
    abstract >= GATES.abstractMinCount && abstractRate > GATES.abstractPerKb,
    `${abstract} bare-abstract-noun subjects, ${abstractRate.toFixed(2)}/KB (budget ${GATES.abstractPerKb}/KB, target 0.15)`,
  )
  push(
    chained.length >= GATES.chainedMinCount && chainedRate > GATES.chainedMax,
    `${(100 * chainedRate).toFixed(1)}% of sentences carry 4+ commas, ${chained.length} of ${sents.length} (budget ${100 * GATES.chainedMax}%)`,
  )
  push(
    rejected.length > 0,
    `${rejected.length} use(s) of a name this file's vocabulary rejects (${[...new Set(rejected.map((h) => `"${h.reject}" for "${h.keep}"`))].join(', ')})`,
  )
  push(
    unexplained.length > 0,
    `${unexplained.length} rejected name(s) with no table row saying why (${unexplained.map((v) => `"${v.reject}"`).join(', ')})`,
  )
  // The size gate measures the BODY, like every other metric here: header fields are reported
  // separately (prose-voice.md § The budgets). It once gated on the whole file while printing the
  // body's size, so a file could read "12.6KB (budget 13KB)" and still fail.
  push(maxBytes && t.length > maxBytes, `${(t.length / 1000).toFixed(1)}KB (budget ${maxBytes / 1000}KB)`)
  if (kind === 'adr') {
    const dated = raw.match(/(?:✅|❌).{0,80}\b(?:as of|conformant|shipped|built)\b.{0,20}\d{4}-\d{2}-\d{2}/gi)
    push(dated, `dated build status in an ADR body: "${dated?.[0]?.slice(0, 60)}…" — belongs in the task file`)
  }

  const isRegister = declaresRegister(raw)

  return {
    path: relative(ROOT, path),
    kind,
    isRegister,
    kb,
    warnTotal,
    avg,
    medianPara: par[Math.floor(par.length / 2)] || 0,
    maxBullet: Math.max(...bul, 0),
    abstractRate,
    restated: backwardRestatements(t),
    counted: countedLists(t),
    sentences: sents.length,
    chained,
    chainedRate,
    rejected,
    unexplained,
    headerWords: header.trim() ? header.trim().split(/\s+/).length : 0,
    softBullets: bul.filter((n) => n > 100).length,
    failures: isRegister ? [] : failures,
  }
}

function walk(dir, skip) {
  const out = []
  for (const e of readdirSync(dir)) {
    const p = join(dir, e)
    if (statSync(p).isDirectory()) out.push(...walk(p, skip))
    else if (extname(p) === '.md' && !(skip && skip.test('/' + relative(ROOT, p)))) out.push(p)
  }
  return out
}

const argv = process.argv.slice(2)

// --regression <file> : compare the working copy against HEAD and fail ONLY where this
// edit made things worse. 50 of 97 governed files predate this check; a hook that fired
// on legacy debt would be switched off within a day, which is the failure this whole
// rule is about.
if (argv[0] === '--regression') {
  const { execFileSync } = await import('node:child_process')
  const { writeFileSync, mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const file = argv[1]
  const rel = relative(ROOT, file)
  const g = GOVERNED.find((x) => rel.startsWith(x.dir))
  if (!g || (g.skip && g.skip.test('/' + rel))) process.exit(0)

  let before = null
  try {
    const head = execFileSync('git', ['show', `HEAD:${rel}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    const dir = mkdtempSync(join(tmpdir(), 'prose-'))
    const tmp = join(dir, 'head.md')
    writeFileSync(tmp, head)
    before = analyze(tmp, g.kind, g.maxBytes)
  } catch {
    before = null // new file — every gate applies
  }

  const after = analyze(file, g.kind, g.maxBytes)
  const addedCounts = after.counted.filter((c) => !(before?.counted ?? []).includes(c))
  // Each sentence this edit wrote that breaks a sentence rule is named with its fix, as a
  // linter hands a model its repair list. A sentence already in HEAD is not reported.
  const beforeTexts = new Set([...(before?.chained ?? []), ...(before?.rejected ?? [])].map((s) => s.text))
  const addedChained = after.chained.filter((s) => !beforeTexts.has(s.text))
  const addedRejected = after.rejected.filter((s) => !beforeTexts.has(s.text))
  const addedUnexplained = after.unexplained.filter(
    (v) => !(before?.unexplained ?? []).some((b) => b.keep === v.keep && b.reject === v.reject),
  )
  const repairs = [
    ...addedChained.map((s) => `  · line ${s.line}: "${clip(s.text)}" has ${commaCount(s)} commas. Write one fact per sentence: split it, or make it a list.`),
    ...addedRejected.map((s) => `  · line ${s.line}: "${s.reject}", which this file's vocabulary rejects. Write "${s.keep}".`),
    ...addedUnexplained.map((v) => `  · "${v.reject}" is rejected for "${v.keep}", but no table row names it. Add a row to the file's Definitions, Terminology or Decisions table that says why it lost.`),
  ]
  if (!after.failures.length && !addedCounts.length && !repairs.length) process.exit(0)

  const num = (msg) => { const m = msg.match(/[\d.]+/); return m ? parseFloat(m[0]) : Infinity }
  const worse = after.failures.filter((f) => {
    if (!before) return true
    const prior = before.failures.find((b) => b.split('(')[0].replace(/[\d.]+/g, '') === f.split('(')[0].replace(/[\d.]+/g, ''))
    if (!prior) return true          // this gate was passing before your edit
    return num(f) > num(prior)       // it was failing, and you made it worse
  })
  if (!worse.length && !addedCounts.length && !repairs.length) process.exit(0)

  console.error(`\nProse voice — ${rel} (see .claude/rules/prose-voice.md)\n`)
  for (const c of addedCounts) {
    console.error(`  · counts what it lists: "${c}". Write "a few", or name them with no count: the list will grow and the number will not.`)
  }
  for (const r of repairs) console.error(r)
  if (!worse.length) process.exit(2)
  for (const w of worse) console.error(`  · ${w}`)
  console.error(
    before
      ? '\nThese got worse in this edit. Pre-existing budget breaches are not your problem; these are.\n'
      : '\nNew file — every budget applies.\n',
  )
  process.exit(2)
}
let targets
if (argv.length) {
  targets = argv.map((a) => {
    const rel = relative(ROOT, a)
    const g = GOVERNED.find((x) => rel.startsWith(x.dir))
    return { path: a, kind: g?.kind ?? 'prose', maxBytes: g?.maxBytes ?? null }
  })
} else {
  targets = GOVERNED.flatMap((g) => {
    let files = []
    try { files = walk(join(ROOT, g.dir), g.skip) } catch { return [] }
    return files.map((p) => ({ path: p, kind: g.kind, maxBytes: g.maxBytes }))
  })
}

const results = targets.map((t) => analyze(t.path, t.kind, t.maxBytes))
const failing = results.filter((r) => r.failures.length)

const head = ['file', 'KB', '⚠️', 'avgSent', 'medPara', 'maxBul', 'abs/KB', '4+commas']
const rows = results.map((r) => [
  r.isRegister ? `${r.path}  [register]` : r.path,
  r.kb.toFixed(1), String(r.warnTotal), r.avg.toFixed(1),
  String(r.medianPara), String(r.maxBullet), r.abstractRate.toFixed(2),
  `${(100 * r.chainedRate).toFixed(1)}%`,
])
const w = head.map((h, i) => Math.max(h.length, ...rows.map((x) => x[i].length)))
const line = (c) => c.map((x, i) => (i ? x.padStart(w[i]) : x.padEnd(w[i]))).join('  ')
console.log(line(head))
console.log(w.map((n) => '-'.repeat(n)).join('  '))
for (const r of rows) console.log(line(r))
if (results.some((r) => r.isRegister)) {
  console.log('\n  [register] = declares `reading_mode: register`; consulted per row, so the budgets\n' +
              '  do not gate it. Metrics above are reported as data.')
}

if (failing.length) {
  console.log('\nOVER BUDGET — see .claude/rules/prose-voice.md\n')
  for (const r of failing) {
    console.log(`  ${r.path}`)
    for (const f of r.failures) console.log(`    · ${f}`)
  }
}

const restating = results.filter((r) => r.restated.length)
if (restating.length) {
  console.log('\nBackward restatement (report only — a forward summary is fine, a backward one is not):\n')
  let anyPhase = false
  for (const r of restating) {
    console.log(`  ${r.path}`)
    for (const h of r.restated.slice(0, 4)) {
      if (h.toPhase) anyPhase = true
      console.log(`    · § ${h.from}  →  § ${h.to}${h.toPhase ? '  [phase]' : ''}   "${h.text}"`)
    }
  }
  if (anyPhase) {
    console.log(
      '\n  [phase] = the target is a phase, whose reader is the implementer rather than Larry.\n' +
      '  Repeating the INSTRUCTION there is licensed — a phase must be transcribable without\n' +
      '  scrolling up. Repeating the RATIONALE is the defect: cite the section by name instead.',
    )
  }
}

const counting = results.filter((r) => r.counted.length && !r.isRegister)
if (counting.length && argv.length) {
  console.log('\nCounts of what a document lists (report only; write "a few", or drop the count):\n')
  for (const r of counting) console.log(`  ${r.path}\n    · ${r.counted.slice(0, 8).join(' · ')}`)
}

// Named files get their repair list: each sentence over the comma line, and each use of a
// rejected name. A whole-tree run would print thousands, so it prints only the table.
const repairing = results.filter((r) => (r.chained.length || r.rejected.length || r.unexplained.length) && !r.isRegister)
if (repairing.length && argv.length) {
  console.log('\nSentences to repair (one fact per sentence; one name for one thing):\n')
  for (const r of repairing) {
    console.log(`  ${r.path}`)
    for (const v of r.unexplained) console.log(`    · "${v.reject}" — rejected for "${v.keep}", but no table row says why`)
    for (const s of r.rejected) console.log(`    · line ${s.line}: "${s.reject}" — this file's vocabulary says "${s.keep}"`)
    for (const s of r.chained.slice(0, 15)) console.log(`    · line ${s.line}, ${commaCount(s)} commas: "${clip(s.text)}"`)
    if (r.chained.length > 15) console.log(`    · …and ${r.chained.length - 15} more`)
  }
}

console.log(
  failing.length
    ? `\n${failing.length} of ${results.length} file(s) over budget.`
    : `\nAll ${results.length} file(s) within budget.`,
)
process.exit(failing.length ? 1 : 0)
