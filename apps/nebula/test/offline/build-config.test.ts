/**
 * The build's own `vite.config.ts`, as the image bakes it at `/app-config` (`container/Dockerfile`).
 * No Workspace holds it, so the scaffold's seed cannot pin it, and this test reads the file the
 * Dockerfile copies. In the `offline` project because it reads the repo's disk, which a workerd
 * isolate cannot; `build-box` builds with the baked copy in the container, and checks its `dist`.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const CONFIG = readFileSync(fileURLToPath(new URL('../../container/app/vite.config.ts', import.meta.url)), 'utf8');
const DOCKERFILE = readFileSync(fileURLToPath(new URL('../../container/Dockerfile', import.meta.url)), 'utf8');

describe("the build's vite.config.ts", () => {
  it("builds with base './' and no dev-server block, since the build box only ever runs vite build", () => {
    expect(CONFIG).toContain(`base: "./"`);
    expect(CONFIG).not.toContain('server:');
    expect(CONFIG).not.toContain('PREVIEW_BASE');
  });

  // Mutation: set `vapor: false`, or drop `features`, in the config → red.
  it('compiles every component as Vapor', () => {
    expect(CONFIG).toContain('vue({ features: { vapor: true } })');
  });

  // Mutation: drop `tsconfigFile: false` → red. Without it swc reads the Workspace's own
  // `tsconfig.json` for each of its files, the one file of that pair the image does not own.
  it("compiles TypeScript without reading any tsconfig.json", () => {
    expect(CONFIG).toContain('tsconfigFile: false,');
  });

  // Mutation: set the icon compiler to `vue3` → red.
  it('compiles every icon into a Vapor component', () => {
    expect(CONFIG).toContain(`Icons({ compiler: "vue-vapor" })`);
  });

  // Mutation: drop the COPY from the Dockerfile → red.
  it('is the file the image bakes, beside the tsconfig.json the type check reads', () => {
    expect(DOCKERFILE).toContain('COPY apps/nebula/container/app/vite.config.ts apps/nebula/container/app/tsconfig.json /app-config/');
  });
});
