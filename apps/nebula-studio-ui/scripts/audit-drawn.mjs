/**
 * Every component of ours is seen to draw: `npm run audit:drawn`.
 *
 * A scenario that opens a page passes when one component on it renders a comment node in place of
 * its markup, which is how an icon that drew nothing could ship green. So each `.vue` under `src/`
 * must hold a `data-testid` of its own, and at least one of those ids must be asked for, by a
 * `getByTestId` or a `[data-testid="…"]` selector, in a `/live` scenario
 * (`apps/nebula/harness/scenarios`) or a `chromium` test (`apps/nebula/test/chromium`). This script fails on a component with no id, and on one whose ids
 * no test asks for, and prints the first test asking otherwise. It reads the tests as text, so it
 * sees that a test asks for an id and not what the test asks of it: that the element is seen
 * drawn is the test's own assertion. Nor does it see a branch: an ask that runs only deployed, under
 * `HARNESS_TARGET_URL`, counts as one that runs locally.
 *
 * It reads the template's attributes and the tests' calls as text: an id is `data-testid="x"`, or
 * `:data-testid="`x-${y}`"`, whose `${…}` matches anything, as it does in a call's template literal.
 * A component's ids are the ones in its own file, never a child's.
 *
 * Run: `node scripts/audit-drawn.mjs` from `apps/nebula-studio-ui`, or `npm run audit:drawn`.
 * `--selftest` runs it over fixtures in memory and exits non-zero on a surprise.
 */
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = join(here, '..');
const nebula = join(pkg, '..', 'nebula');
// The chromium tests first, so a component a chromium test mounts names that test as its witness.
const WITNESS_DIRS = [join(nebula, 'test', 'chromium'), join(nebula, 'harness', 'scenarios')];

/** Every file under `dir` whose name matches `re`, as absolute paths. */
function filesUnder(dir, re) {
  const out = [];
  (function walk(abs) {
    for (const entry of readdirSync(abs).sort()) {
      if (entry === 'node_modules' || entry === 'dist' || entry === '__screenshots__') continue;
      const full = join(abs, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (re.test(entry)) out.push(full);
    }
  })(dir);
  return out;
}

/** An id as a pattern: a `${…}` hole becomes `*`. */
const holes = (s) => s.replace(/\$\{[^}]*\}/g, '*');

/** The ids a component's own template declares. */
export function idsOf(source) {
  const template = source.slice(source.indexOf('<template'));
  const ids = new Set();
  for (const m of template.matchAll(/(?<![:\w-])data-testid="([^"]+)"/g)) ids.add(m[1]);
  for (const m of template.matchAll(/:data-testid="`([^`]+)`"/g)) ids.add(holes(m[1]));
  for (const m of template.matchAll(/:data-testid="'([^']+)'"/g)) ids.add(m[1]);
  return [...ids];
}

/** A test's source with its comments removed, so a call commented out asks for nothing. */
const uncommented = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');

/** The ids a test file asks for with `getByTestId` or a `[data-testid="…"]` selector, outside its comments. */
export function askedFor(text) {
  const source = uncommented(text);
  const asked = new Set();
  for (const m of source.matchAll(/getByTestId\(\s*(['"])([^'"]+)\1/g)) asked.add(m[2]);
  for (const m of source.matchAll(/getByTestId\(\s*`([^`]+)`/g)) asked.add(holes(m[1]));
  for (const m of source.matchAll(/\[data-testid=(['"])([^'"\]]+)\1\]/g)) asked.add(m[2]);
  return [...asked];
}

const asRegex = (p) => new RegExp(`^${p.split('*').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+')}$`);

/** Whether an id a component declares and an id a test asks for can name the same element. */
export function sameId(declared, asked) {
  if (!declared.includes('*')) return asRegex(asked).test(declared);
  if (!asked.includes('*')) return asRegex(declared).test(asked);
  return declared.split('*')[0].startsWith(asked.split('*')[0]) || asked.split('*')[0].startsWith(declared.split('*')[0]);
}

/**
 * Each component with its ids and the first test asking for one of them.
 * `components` maps a component's path to its source; `tests` maps a test's path to its source.
 */
export function auditDrawn(components, tests) {
  const asks = Object.entries(tests).map(([path, src]) => ({ path, ids: askedFor(src) }));
  return Object.entries(components).map(([path, src]) => {
    const ids = idsOf(src);
    for (const id of ids) {
      for (const t of asks) {
        const hit = t.ids.find((a) => sameId(id, a));
        if (hit !== undefined) return { path, ids, witness: { id, asked: hit, test: t.path } };
      }
    }
    return { path, ids, witness: undefined };
  });
}

function selftest() {
  const ok = (cond, label) => { if (!cond) { console.error(`  ✗ ${label}`); process.exit(1); } console.log(`  ✓ ${label}`); };
  const comps = {
    'A.vue': '<script setup></script>\n<template><div data-testid="a-root"></div></template>',
    'B.vue': '<script setup>const s = "data-testid=\\"fake\\""</script>\n<template><p>no id</p></template>',
    'C.vue': '<template><button v-for="c in cast" :data-testid="`tab-${c.slug}`" /></template>',
    'D.vue': '<template><div data-testid="d-root"></div></template>',
  };
  const tests = { 't.ts': "page.getByTestId('a-root'); page.getByTestId(`tab-${slug}`); // getByTestId('d-root') in a comment asks for nothing" };
  const rows = Object.fromEntries(auditDrawn(comps, tests).map((r) => [r.path, r]));
  ok(rows['A.vue'].witness?.asked === 'a-root', 'a static id asked for by name is witnessed');
  ok(rows['B.vue'].ids.length === 0 && !rows['B.vue'].witness, 'an id in a script string is not the template\'s');
  ok(rows['C.vue'].witness?.asked === 'tab-*', 'a dynamic id matches a template-literal ask');
  ok(!rows['D.vue'].witness, 'a getByTestId in a comment is no witness');
  ok(sameId('tab-*', 'tab-me') && sameId('tab-me', 'tab-*') && !sameId('tab-me', 'tabs'), 'holes match anything, and only a hole does');
  ok(!auditDrawn({ 'E.vue': '<template><i data-testid="e"/></template>' }, { 't.ts': "getByTestId('f')" })[0].witness, 'an id nobody asks for has no witness');
  ok(auditDrawn({ 'F.vue': '<template><i data-testid="f"/></template>' }, { 't.ts': `host.querySelector('[data-testid="f"]')` })[0].witness?.asked === 'f', 'a [data-testid] selector is a witness');
  console.log('audit:drawn selftest passed');
}

// Node loads the main module by its real path, so the comparison resolves symlinks in argv[1] too.
if (process.argv.includes('--selftest')) {
  selftest();
} else if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const components = Object.fromEntries(filesUnder(join(pkg, 'src'), /\.vue$/).map((f) => [relative(pkg, f), readFileSync(f, 'utf8')]));
  const tests = Object.fromEntries(WITNESS_DIRS.flatMap((d) => filesUnder(d, /\.ts$/)).map((f) => [relative(nebula, f), readFileSync(f, 'utf8')]));
  const rows = auditDrawn(components, tests);
  let failed = 0;
  for (const r of rows) {
    if (r.witness) console.log(`  ✓ ${r.path} — ${r.witness.id} (${r.witness.test})`);
    else {
      failed++;
      console.log(r.ids.length === 0
        ? `  ✗ ${r.path} — holds no data-testid of its own`
        : `  ✗ ${r.path} — no scenario or chromium test asks for any of: ${r.ids.join(', ')}`);
    }
  }
  console.log(failed === 0 ? `audit:drawn: every component of ${rows.length} has a witness` : `audit:drawn: ${failed} of ${rows.length} components have no witness`);
  process.exit(failed === 0 ? 0 : 1);
}
