/**
 * Does a built `dist/` ship Vue's virtual-DOM renderer?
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
 * Two callers: the build job, which reads a generated app's `dist` after its bundle
 * (`./job.ts`), and `scripts/check-vapor-dist.mjs`, which each deploy runs on our own pages under
 * plain `node`. So this module imports only `node:` built-ins and uses only syntax Node can strip.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/** Property names only Vue's virtual-DOM renderer reads. */
export const RENDERER_MARKERS = ['dynamicChildren', 'shapeFlag', 'patchFlag'];

/** Each `.js` or `.mjs` file under `dist`, relative to it, that holds a marker, with the markers it
 *  holds. Given `only`, it reads only the files that set names, as `assets/index-3f2a.js`: a `dist`
 *  the build job did not empty first still holds earlier builds' chunks. */
export function findRenderer(dist: string, only?: ReadonlySet<string>): { file: string; markers: string[] }[] {
  const hits: { file: string; markers: string[] }[] = [];
  (function walk(dir: string) {
    for (const entry of readdirSync(dir).sort()) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if ((entry.endsWith('.js') || entry.endsWith('.mjs')) && (!only || only.has(relative(dist, full).split('\\').join('/')))) {
        const source = readFileSync(full, 'utf8');
        const markers = RENDERER_MARKERS.filter((m) => source.includes(m));
        if (markers.length > 0) hits.push({ file: relative(dist, full).split('\\').join('/'), markers });
      }
    }
  })(dist);
  return hits;
}
