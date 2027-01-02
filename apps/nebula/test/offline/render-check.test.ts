/**
 * `findRenderer` reads only the chunks it is told this build wrote. In the offline lane because it
 * reads a real `dist` on disk, which only Node gives it; the job's own use of vite's manifest is
 * `build-box`'s, since only a real `vite build` writes one.
 */
import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findRenderer } from '../../container/compiler/render-check';

describe('findRenderer', () => {
  // An earlier build's chunk holding the renderer sits beside this build's clean one, as it does in
  // a dist the job does not empty first. Mutation: ignore `only` → the stale chunk is reported.
  it('reads only the chunks it is handed, and every chunk when handed none', () => {
    const dist = mkdtempSync(join(tmpdir(), 'render-check-'));
    try {
      mkdirSync(join(dist, 'assets'));
      writeFileSync(join(dist, 'assets', 'index-old.js'), 'n.shapeFlag&&n.patchFlag');
      writeFileSync(join(dist, 'assets', 'index-new.js'), 'createVaporApp()');
      expect(findRenderer(dist, new Set(['assets/index-new.js']))).toEqual([]);
      expect(findRenderer(dist)).toEqual([{ file: 'assets/index-old.js', markers: ['shapeFlag', 'patchFlag'] }]);
    } finally {
      rmSync(dist, { recursive: true, force: true });
    }
  });
});
