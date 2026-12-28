/**
 * The build's own `vite.config.ts`, as the image bakes it at `/app-config` (`container/Dockerfile`).
 * No Workspace holds it, so the scaffold's seed cannot pin it, and this test reads the file the
 * Dockerfile copies. In the `offline` project because it reads the repo's disk, which a workerd
 * isolate cannot; `build-box` builds with the baked copy in the container, and checks its `dist`.
 */
import { describe, it, expect } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const CONFIG = readFileSync(fileURLToPath(new URL('../../container/app/vite.config.ts', import.meta.url)), 'utf8');
const REPO_NODE_MODULES = fileURLToPath(new URL('../../../../node_modules', import.meta.url));
const SEED_STYLE = readFileSync(fileURLToPath(new URL('../../container/app/src/style.css', import.meta.url)), 'utf8');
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

/** The CSS a page gets from this config when its `src/style.css` holds `styleCss`. */
async function builtCss(styleCss: string): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'build-config-'));
  try {
    const files = {
      'index.html': '<div id="app" class="btn bg-base-100 flex"></div><script type="module" src="/src/main.ts"></script>',
      'src/main.ts': "import './style.css';\n",
      'src/style.css': styleCss,
      // What an earlier build left behind, holding a class that nothing in the source uses.
      'dist/assets/old.js': 'const c = "mockup-phone";',
    };
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    symlinkSync(REPO_NODE_MODULES, join(dir, 'node_modules'), 'dir');
    await build({
      root: dir, logLevel: 'silent', build: { emptyOutDir: false },
      configFile: fileURLToPath(new URL('../../container/app/vite.config.ts', import.meta.url)),
    });
    const assets = join(dir, 'dist', 'assets');
    return readdirSync(assets).filter((f) => f.endsWith('.css')).map((f) => readFileSync(join(assets, f), 'utf8')).join('\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const THEME = '@plugin "daisyui/theme" {\n  name: "climb";\n  default: true;\n  --color-base-100: oklch(21% 0.012 265);\n}\n';
const DARK = /@media\s*\(prefers-color-scheme:\s*dark\)/;

describe("the styles the build adds to an app's src/style.css", () => {
  // Mutation: return `own` alone from `appStyles` → every row reds, since no class is defined.
  it.each([
    ['the seed', SEED_STYLE],
    ['a theme and nothing else', THEME],
    ['the lines a model writes from habit, and a theme', `@import "tailwindcss";\n@plugin "daisyui";\n${THEME}`],
    ['the lines commented out', `/* @import "tailwindcss" source(none); @plugin "daisyui" {} */\n${THEME}`],
  ])('gives %s Tailwind, daisyUI and no stock dark theme', async (_name, styleCss) => {
    const css = await builtCss(styleCss);
    expect(css, "a daisyUI component's class").toMatch(/\.btn\b/);
    expect(css, "a Tailwind utility's class").toMatch(/\.flex\b/);
    expect(css.split('/*! tailwindcss').length, 'Tailwind is loaded once').toBe(2);
    // Mutation: load daisyUI with no options → its dark theme answers a dark computer.
    expect(css, 'a computer set to dark mode gets the same theme').not.toMatch(DARK);
    // Mutation: drop `@source not "../dist"` → the earlier build's class is defined.
    expect(css, "an earlier build's bundle is not scanned").not.toContain('.mockup-phone');
    if (styleCss.includes('climb')) expect(css, "the app's own color").toMatch(/--color-base-100:\s*oklch\(21%/);
  }, 60_000);

  // Mutation: add the build's own daisyUI line whatever the file holds → its rules come twice.
  it("keeps the daisyUI options an app sets for itself, and loads it once", async () => {
    const css = await builtCss('@plugin "daisyui" {\n  themes: light --default, dark --prefersdark;\n}\n');
    expect(css).toMatch(DARK);
    expect(css.split('--btn-shadow:').length, 'daisyUI is loaded once').toBe((await builtCss(SEED_STYLE)).split('--btn-shadow:').length);
  }, 60_000);

  it("keeps an app's own dark theme", async () => {
    const css = await builtCss(`${THEME}${THEME.replace('climb', 'night').replace('default: true', 'prefersdark: true')}`);
    expect(css).toMatch(DARK);
  }, 60_000);
});
