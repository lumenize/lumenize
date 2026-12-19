/**
 * The runtime check: does a built `dist/` ship Vue's virtual-DOM renderer?
 *
 * A pure Vapor app mounts with `createVaporApp` and ships only the Vapor runtime. The Vapor runtime
 * imports a little of the ordinary one, so the bundle's size or a `vue` import says nothing. What
 * says something is the renderer itself, which the bundler drops unless something mounts through
 * it: a `createApp`, `vaporInteropPlugin`, or a component compiled the ordinary way.
 *
 * The markers are property names only that renderer reads, which a minifier keeps. They were chosen
 * by building one small app twice on the pinned Vue, once with `createVaporApp` and Vapor-compiled
 * components and once with `createApp`, and keeping the names only the second bundle held. A vnode
 * carries `shapeFlag` and `patchFlag`, and a block carries `dynamicChildren`. Re-derived on
 * `3.6.0-rc.20`, where about a hundred names were in the second bundle alone, these three among
 * them; the list keeps three that name the renderer's own structures rather than every name.
 * After a Vue bump, re-derive it the same way: build `apps/nebula-studio-ui` once as it is, and once
 * with `features.vapor` off, the icons compiled for `vue3`, and `createApp` in both mounts, and
 * keep the names only the second holds.
 *
 * Run: `node scripts/check-vapor-dist.mjs <dist>` from `apps/nebula`; it exits non-zero, naming
 * each file and marker, when any `.js` under `<dist>` holds one. It takes any `dist/`, a generated
 * app's included.
 * `node scripts/check-vapor-dist.selftest.mjs` proves it on fixture bundles.
 */
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Property names only Vue's virtual-DOM renderer reads. */
export const RENDERER_MARKERS = ['dynamicChildren', 'shapeFlag', 'patchFlag'];

/** Each `.js` file under `dist` that holds a marker, with the markers it holds. */
export function findRenderer(dist) {
  const hits = [];
  (function walk(dir) {
    for (const entry of readdirSync(dir).sort()) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (entry.endsWith('.js') || entry.endsWith('.mjs')) {
        const source = readFileSync(full, 'utf8');
        const markers = RENDERER_MARKERS.filter((m) => source.includes(m));
        if (markers.length > 0) hits.push({ file: relative(dist, full), markers });
      }
    }
  })(dist);
  return hits;
}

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
