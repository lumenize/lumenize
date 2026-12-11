/**
 * Capable-of-failing proof for the runtime check ({@link ./check-vapor-dist.mjs}).
 *
 * Builds three small `dist/` trees in a temp directory and runs the check's command line on each:
 *   (a) a bundle whose minified renderer reads `n.dynamicChildren` → exits 1, naming the file;
 *   (b) a bundle holding only Vapor runtime names, `__vapor` and `insert` → exits 0;
 *   (c) a directory with no `.js` at all → exits 2, since no build is not a clean build.
 * Each marker is fed alone too, from a list of the selftest's own, so dropping any from the check's
 * list reds its case. (d) runs the check through a symlink in a directory whose name holds a space,
 * which must still check: a command line that runs nothing exits 0 and reads as a clean bundle.
 *
 * Plain Node, as `audit-migrations.selftest.mjs` is. Run from `apps/nebula`:
 * `node scripts/check-vapor-dist.selftest.mjs`. Exits non-zero on the first surprise.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./check-vapor-dist.mjs', import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'check-vapor-dist-'));
let passed = 0;

/** A `dist/` holding `files`, path → source. */
function dist(name, files) {
  const dir = join(root, name);
  for (const [path, source] of Object.entries(files)) {
    mkdirSync(join(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, path), source);
  }
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** The markers the check must find, kept here and not imported, so a marker it drops reds. */
const MARKERS = ['dynamicChildren', 'shapeFlag', 'patchFlag'];

function run(dir, via = script) {
  const r = spawnSync(process.execPath, [via, dir], { encoding: 'utf8' });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

try {
  const vdom = run(dist('vdom', {
    'index.html': '<script type="module" src="/assets/index.js"></script>',
    'assets/index.js': 'function pc(e,t,n){if(t.dynamicChildren)return Ae(e.dynamicChildren,t.dynamicChildren,n)}',
  }));
  assert.equal(vdom.status, 1, `(a) a bundle with the renderer must exit 1:\n${vdom.out}`);
  assert.match(vdom.out, /assets\/index\.js holds dynamicChildren/, '(a) must name the file and the marker');
  passed++;

  const vapor = run(dist('vapor', {
    'assets/index.js': 'function ct(e,t){e.__vapor=!0;insert(t,e)}export{ct as createVaporApp}',
  }));
  assert.equal(vapor.status, 0, `(b) a Vapor-only bundle must exit 0:\n${vapor.out}`);
  passed++;

  const empty = run(dist('empty', { 'index.html': '<p>no build</p>' }));
  assert.equal(empty.status, 2, `(c) a dist with no script must exit 2:\n${empty.out}`);
  passed++;

  const spaced = join(root, 'a dir');
  mkdirSync(spaced);
  symlinkSync(script, join(spaced, 'check.mjs'));
  const linked = run(join(root, 'vdom'), join(spaced, 'check.mjs'));
  assert.equal(linked.status, 1, `(d) the check run through a symlink in a spaced path must still exit 1:\n${linked.out}`);
  passed++;

  for (const marker of MARKERS) {
    const one = run(dist(`only-${marker}`, { 'assets/chunk.js': `n.${marker}&&x()` }));
    assert.equal(one.status, 1, `the marker ${marker} alone must exit 1:\n${one.out}`);
    passed++;
  }
  console.log(`check-vapor-dist selftest: ${passed} cases passed`);
} finally {
  rmSync(root, { recursive: true, force: true });
}
