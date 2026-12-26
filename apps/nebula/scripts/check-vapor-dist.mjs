/**
 * The runtime check, run by each deploy on our own pages: does a built `dist/` ship Vue's
 * virtual-DOM renderer? What it looks for, and how its markers were chosen, is in
 * `container/compiler/render-check.ts`, which the generated-app build reads too.
 *
 * Run: `node scripts/check-vapor-dist.mjs <dist>` from `apps/nebula`; it exits non-zero, naming
 * each file and marker, when any `.js` under `<dist>` holds one. It takes any `dist/`, a generated
 * app's included.
 * `node scripts/check-vapor-dist.selftest.mjs` proves it on fixture bundles.
 */
import { readdirSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findRenderer } from '../container/compiler/render-check.ts';

// Node loads the main module by its real path, so the comparison resolves symlinks in argv[1] too.
// A miss here runs nothing and exits 0, which a deploy would read as a clean bundle.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dist = process.argv[2];
  if (!dist) {
    console.error('usage: node scripts/check-vapor-dist.mjs <dist>');
    process.exit(2);
  }
  // A dist with no script at all is a build that did not happen, never a clean one.
  let scripts = 0;
  (function count(dir) {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) count(full);
      else if (entry.endsWith('.js') || entry.endsWith('.mjs')) scripts++;
    }
  })(dist);
  if (scripts === 0) {
    console.error(`check-vapor-dist: ${dist} holds no .js file, so there is no bundle to check`);
    process.exit(2);
  }
  const hits = findRenderer(dist);
  for (const h of hits) console.error(`  ✗ ${h.file} holds ${h.markers.join(', ')}`);
  if (hits.length > 0) {
    console.error(`check-vapor-dist: ${dist} ships Vue's virtual-DOM renderer, so something mounts through createApp, vaporInteropPlugin or a component compiled without Vapor`);
    process.exit(1);
  }
  console.log(`check-vapor-dist: ${dist} ships no virtual-DOM renderer (${scripts} scripts read)`);
}
