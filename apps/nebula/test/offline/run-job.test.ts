/**
 * The build job, run in plain Node against a real workspace on disk: its one gate, the folder its
 * row carries, the bundle of the folder's `index.ts`, and the check of the folder's code. Node rather
 * than the vitest-plugin lane because the job is container code that reads and writes a real
 * filesystem and spawns tools; `dev-star-follows-the-build` drives the same job in the build box.
 */
import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync, readFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runJob } from '../../container/compiler/job';
import { checkVueSfc } from '../../container/compiler/sfc-check';
import { SCAFFOLD_APP, SCAFFOLD_TREE } from './codegen-gate';
import { ROW_PATH, SKIPPED_FOR_ONTOLOGY, SKIPPED_FOR_SOURCE_CHECK, REFUSALS_BUDGET, problemsOf } from '../../src/build-report';
import type { JobReport } from '../../src/build-report';
import type { OntologyVersionRow } from '../../src/ontology-compile';
import { PLATFORM_TYPES_DTS } from '../../src/platform-types';

const TYPES = 'export interface Deal {\n  title: string;\n}\n';
const REPO_NODE_MODULES = fileURLToPath(new URL('../../../../node_modules', import.meta.url));
/** The build's config folder, which the image bakes at `/app-config` (`container/Dockerfile`). */
const CONFIG_DIR = SCAFFOLD_APP;

/**
 * A workspace whose `src/ontology/` holds `files` beside the types and the platform's declarations,
 * which the Galaxy writes before it hashes the version it hands the job. `resolvable` links the
 * repo's `node_modules` in, so `@lumenize/resources/client` resolves as it does beside `/workspace`
 * in the box. The type check reads the build's `tsconfig.json` from {@link CONFIG_DIR}, and none in
 * the workspace.
 */
function workspaceWith(files: Record<string, string>, opts: { resolvable?: boolean } = {}): string {
  const all = { 'types.d.ts': TYPES, '_platform.d.ts': PLATFORM_TYPES_DTS, ...files };
  const dir = treeOf(Object.fromEntries(Object.entries(all).map(([name, text]) => [`src/ontology/${name}`, text])));
  if (opts.resolvable) {
    symlinkSync(REPO_NODE_MODULES, join(dir, 'node_modules'), 'dir');
  }
  return dir;
}

/** A fresh directory holding `files`, each at its workspace-relative path. */
function treeOf(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'run-job-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

async function jobIn(files: Record<string, string>, opts: { resolvable?: boolean } = {}): Promise<{ report: JobReport; row?: OntologyVersionRow; dir: string }> {
  const dir = workspaceWith(files, opts);
  const report = await runJob(dir, { ontologyVersion: 'v-test', configDir: CONFIG_DIR });
  const rowPath = join(dir, ROW_PATH);
  const row = existsSync(rowPath) ? JSON.parse(readFileSync(rowPath, 'utf8')) as OntologyVersionRow : undefined;
  return { report, row, dir };
}

function failure(report: JobReport): string {
  expect(report.ontology).toMatchObject({ ran: true, ok: false });
  return (report.ontology as { tail: string }).tail;
}

describe('runJob', () => {
  // Mutation: delete the gate in `runJob`; the bundle then runs (`vite` is absent here, so it
  // reports `ran: true`) and this reds.
  it('skips the bundle when the ontology it compiled failed, and says what to fix', async () => {
    const { report, row, dir } = await jobIn({ 'types.d.ts': 'export interface Deal {\n  title: string\n' });
    try {
      failure(report);
      expect(report.bundle).toEqual({ ran: false, why: SKIPPED_FOR_ONTOLOGY });
      expect(row).toBeUndefined();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  // The positive control: a compile that succeeds writes its row and leaves the bundle to run.
  it('writes the row and runs the bundle when the compile succeeds', async () => {
    const { report, row, dir } = await jobIn({});
    try {
      expect(report.ontology).toMatchObject({ ran: true, ok: true });
      expect(row).toBeDefined();
      expect(report.bundle.ran).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  // A box image a deploy behind compiles what the Workspace holds, never a copy of its own.
  // Mutation: have the compile union the constant it was built with → the row's `_OrgNode` has
  // the constant's fields.
  it('compiles the platform declarations the workspace holds, where they differ from this image\'s own', async () => {
    const OTHER = 'export interface _OrgNode { slug: string; flavor?: string }\n';
    const { report, row, dir } = await jobIn({ '_platform.d.ts': OTHER });
    try {
      expect(report.ontology).toMatchObject({ ran: true, ok: true });
      expect(Object.keys(row!.fields!._OrgNode!).sort()).toEqual(['flavor', 'slug']);
      expect(row!.fields!._InviteStatus).toBeUndefined();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  // Mutation: read only `types.d.ts` and `_platform.d.ts` into `files` → the README, `index.ts`
  // and the nested file go missing; drop `_platform.d.ts` → it does.
  it('carries every file of the folder under files, the platform\'s declarations among them', async () => {
    const folder = {
      'index.ts': "export type * from './types';\nexport { LISTS } from './nodes/ids';\n",
      'nodes/ids.ts': "export const LISTS = 'b1f5c2de-0000-4000-8000-000000000001';\n",
      'README.md': '# the data model\n',
    };
    const { report, row, dir } = await jobIn(folder);
    try {
      expect(report.ontology).toMatchObject({ ran: true, ok: true });
      expect(row!.files).toEqual({ 'types.d.ts': TYPES, '_platform.d.ts': PLATFORM_TYPES_DTS, ...folder });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  describe('bundles index.ts alone', () => {
    // Mutation: leave an import that climbs out of the folder to esbuild → its own "Could not
    // resolve" names the import but not why, and the reason this asserts goes missing.
    it('refuses an import from outside the folder, naming the import and the file', async () => {
      const { report, row, dir } = await jobIn({ 'index.ts': "import { LISTS } from '../nodes';\nexport const ids = [LISTS];\n" });
      try {
        const tail = failure(report);
        expect(tail).toContain('"../nodes", which is outside src/ontology/');
        expect(tail).toMatch(/^src\/ontology\/index\.ts\(1,/m);
        expect(row).toBeUndefined();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }, 60_000);

    // Mutation: refuse only a relative path that escapes the folder → `vue` is left to esbuild,
    // whose own message does not say the folder is bundled alone.
    it('refuses a value import from a package, naming the package and the file', async () => {
      const { report, dir } = await jobIn({ 'index.ts': "import { ref } from 'vue';\nexport const count = ref(0);\n" }, { resolvable: true });
      try {
        const tail = failure(report);
        expect(tail).toContain('"vue", which is outside src/ontology/');
        expect(tail).toMatch(/^src\/ontology\/index\.ts\(1,/m);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }, 60_000);

    // The positive control for the refusal above: a type-only import is erased before resolution.
    it('builds an index.ts whose only package import is a type, and the bundle imports nothing', async () => {
      const index = [
        "import type { NewOntologyVersionContext } from '@lumenize/resources/client';",
        'export async function onNewOntologyVersion(ctx: NewOntologyVersionContext): Promise<void> {',
        "  await ctx.orgTree.ensureNode('b1f5c2de-0000-4000-8000-000000000001', ctx.rootNodeId, 'lists', 'Lists');",
        '}',
        '',
      ].join('\n');
      const { report, row, dir } = await jobIn({ 'index.ts': index });
      try {
        expect(report.ontology).toMatchObject({ ran: true, ok: true });
        expect(row!.indexBundle).toContain('onNewOntologyVersion');
        expect(row!.indexBundle).not.toMatch(/\bimport\b|@lumenize/);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }, 60_000);

    // Mutation: treat only a specifier starting `./` or `../` as relative → the bare `..` below is
    // refused as an import from outside the folder, though it names the folder's own `nodes/`.
    it('builds a file in a subfolder that imports its parent folder\'s index as a bare `..`', async () => {
      const { report, row, dir } = await jobIn({
        'index.ts': "export { LISTS } from './nodes/sub/lists';\n",
        'nodes/index.ts': "export const LISTS = 'b1f5c2de-0000-4000-8000-000000000001';\n",
        'nodes/sub/lists.ts': "export { LISTS } from '..';\n",
      });
      try {
        expect(report.ontology).toMatchObject({ ran: true, ok: true });
        expect(row!.indexBundle).toContain('b1f5c2de-0000-4000-8000-000000000001');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }, 60_000);

    // Mutation: refuse every relative import → `./lists` is refused and nothing builds.
    it('builds an index.ts that re-exports a value from a sibling, and the bundle exports it', async () => {
      const { report, row, dir } = await jobIn({
        'index.ts': "export type * from './types';\nexport { onNewOntologyVersion } from './lists';\n",
        'lists.ts': 'export async function onNewOntologyVersion(): Promise<string> {\n  return \'ran\';\n}\n',
      });
      try {
        expect(report.ontology).toMatchObject({ ran: true, ok: true });
        const bundlePath = join(dir, 'bundle.mjs');
        writeFileSync(bundlePath, row!.indexBundle!);
        const mod = await import(/* @vite-ignore */ pathToFileURL(bundlePath).href) as { onNewOntologyVersion?: () => Promise<string> };
        expect(await mod.onNewOntologyVersion?.()).toBe('ran');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }, 60_000);

    // `types.d.ts` holds no module a bundle can load, so a value re-export of it fails, where the
    // scaffold's `export type *` builds.
    it('refuses a value re-export of the types, naming ./types', async () => {
      const { report, dir } = await jobIn({ 'index.ts': "export * from './types';\n" });
      try {
        expect(failure(report)).toContain('"./types", which names no file');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }, 60_000);
  });

  describe('checks the folder\'s code against the packages beside the app', () => {
    const hook = (method: string) => [
      "import type { NewOntologyVersionContext } from '@lumenize/resources/client';",
      'export async function onNewOntologyVersion(ctx: NewOntologyVersionContext): Promise<void> {',
      `  await ctx.orgTree.${method}('b1f5c2de-0000-4000-8000-000000000001', ctx.rootNodeId, 'lists', 'Lists');`,
      '}',
      '',
    ].join('\n');

    // Mutation: walk only `.vue` files in step 2 → no finding, and `checked` lacks the file.
    it('reports a misspelt method on its line, under the file\'s own path', async () => {
      const { report, dir } = await jobIn({ 'index.ts': hook('ensurNode') }, { resolvable: true });
      try {
        expect(report.typeCheck.checked).toContain('src/ontology/index.ts');
        // tsc answers a name one letter from a real member with TS2551, "Did you mean", not TS2339.
        expect(report.typeCheck.findings).toHaveLength(1);
        expect(report.typeCheck.findings[0]).toMatch(/^src\/ontology\/index\.ts\(3,21\): error TS2551: Property 'ensurNode' does not exist/);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }, 60_000);

    // The control: the same file spelt right is clean, so the finding above is the misspelling.
    it('reports nothing for the same file calling ensureNode', async () => {
      const { report, dir } = await jobIn({ 'index.ts': hook('ensureNode') }, { resolvable: true });
      try {
        expect(report.typeCheck.checked).toContain('src/ontology/index.ts');
        expect(report.typeCheck.findings).toEqual([]);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }, 60_000);
  });

  // The job checks a component the way the build compiles it, as Vapor. No template the Vapor
  // compiler refuses and the ordinary one accepts was found on 3.6.0-rc.20, so the case reads the
  // compiled template instead: Vapor's output clones a `template()` and has no vnode calls.
  // Mutation: drop `vapor` from `checkVueSfc`'s `compileTemplate` → `createElementBlock` appears.
  it('compiles a component\'s template as Vapor', () => {
    const { findings, templateCode } = checkVueSfc(SCAFFOLD_TREE, 'src/Probe.vue', '<script setup lang="ts">\nconst a = 1;\n</script>\n<template><div>{{ a }}</div></template>\n');
    expect(findings).toEqual([]);
    expect(templateCode).toContain('_template(');
    expect(templateCode).not.toContain('createElementBlock');
  });

  // Mutation: drop the existence check in `requireConfig` → the job runs, and vite fails later instead.
  it('throws when the config folder holds no vite.config.ts', async () => {
    const dir = workspaceWith({});
    try {
      await expect(runJob(dir, { configDir: dir })).rejects.toThrow(`the build's config folder ${dir} holds no vite.config.ts`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // Mutation: drop the existence check in `requireConfig` → the type check runs on tsc's defaults.
  it('throws when the config folder holds no tsconfig.json', async () => {
    const dir = workspaceWith({});
    const configDir = mkdtempSync(join(tmpdir(), 'run-job-config-'));
    try {
      writeFileSync(join(configDir, 'vite.config.ts'), 'export default {};\n');
      await expect(runJob(dir, { configDir })).rejects.toThrow(`the build's config folder ${configDir} holds no tsconfig.json`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(configDir, { recursive: true, force: true });
    }
  });

  describe('refuses what Vapor drops, before the bundle', () => {
    /** A workspace holding `files` at their paths, and the job's report on it with no ontology change. */
    async function jobOver(files: Record<string, string>): Promise<{ report: JobReport; dir: string }> {
      const dir = treeOf(files);
      return { report: await runJob(dir, { configDir: CONFIG_DIR }), dir };
    }
    const refusals = (report: JobReport): string[] => problemsOf(report).refusals;
    const SETUP = '<script setup lang="ts">\nconst k = 1;\n</script>\n';

    // One case per kind the source check reads. Each names the kind, the file and the line, and its
    // Why ends with the section of the Vapor page for that kind.
    // Mutation: remove `checkVaporTree` from `runJob` → every case reds on its refusal.
    // Mutation: remove the pointer's append in `refusalLine` → every case reds on its Why.
    const KINDS: [string, string, string, number, string][] = [
      ['options-api', 'src/List.vue', '<script lang="ts">\nexport default {};\n</script>\n<template><p></p></template>\n', 1, 'The Options API'],
      ['v-memo', 'src/Memo.vue', `${SETUP}<template>\n  <p v-memo="[k]">{{ k }}</p>\n</template>\n`, 5, 'v-memo'],
      ['vue-event', 'src/Ev.vue', `${SETUP}<template>\n  <b @vue:mounted="k">x</b>\n</template>\n`, 5, '@vue: lifecycle events'],
      ['get-current-instance', 'src/owner.ts', "import { getCurrentInstance } from 'vue';\ngetCurrentInstance();\n", 2, 'getCurrentInstance'],
      ['create-app', 'src/main.ts', "import { createApp } from 'vue';\n", 1, 'createApp'],
      ['lucide-vue-next', 'src/icons.ts', "import { House } from 'lucide-vue-next';\n", 1, 'Icons'],
      ['unparsable', 'src/broken.ts', 'export const a = 1;\nconst = 2;\n', 2, 'A file the check cannot parse'],
    ];
    it.each(KINDS)('refuses %s, names where, and skips the bundle', async (kind, file, source, line, section) => {
      const { report, dir } = await jobOver({ [file]: source });
      try {
        const [r, ...more] = refusals(report);
        expect(more, 'one refusal').toEqual([]);
        expect(r?.split('\n')[0], 'the refusal names its kind, file and line').toMatch(new RegExp(`^\\[${kind}\\] ${file.replace('.', '\\.')}:${line}  `));
        expect(r?.split('\n').at(-1), 'its Why ends with the section of the Vapor page').toMatch(new RegExp(` More: \\.platform/docs/vapor\\.md § ${section.replace(/[.:]/g, '\\$&')}$`));
        expect(report.bundle, 'the bundle did not run').toEqual({ ran: false, why: SKIPPED_FOR_SOURCE_CHECK });
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }, 60_000);

    // The build compiles a component outside src/ when src/ imports it, so the walk reads the whole
    // Workspace but dist/, node_modules/ and its dot-folders.
    // Mutation: walk `src` alone → lib/Row.vue is not refused.
    it('refuses a component under lib/ that src/ imports, and reads no dist/, node_modules/ or dot-folder', async () => {
      const memo = `${SETUP}<template>\n  <p v-memo="[k]">{{ k }}</p>\n</template>\n`;
      const { report, dir } = await jobOver({
        'src/App.vue': `<script setup lang="ts">\nimport Row from '../lib/Row.vue';\n</script>\n<template><Row /></template>\n`,
        'lib/Row.vue': memo,
        'dist/assets/x.js': "import { createApp } from 'vue';",
        'node_modules/x/index.js': "import { createApp } from 'vue';",
        '.nebula/x.ts': "import { createApp } from 'vue';",
      });
      try {
        expect(refusals(report).map((r) => r.split('  ')[0]), 'only lib/Row.vue is refused').toEqual(['[v-memo] lib/Row.vue:5']);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }, 60_000);

    it('refuses nothing for v-memo in a comment or a string', async () => {
      const { report, dir } = await jobOver({
        'src/App.vue': `<script setup lang="ts">\n// v-memo\nconst s = 'v-memo';\n</script>\n<template>\n  <!-- v-memo="[s]" -->\n  <p :title="'v-memo'">{{ s }}</p>\n</template>\n`,
      });
      try {
        expect(report.sourceCheck, 'the check ran and refused nothing').toEqual({ ran: true, refusals: [] });
        expect(report.bundle.ran, 'the bundle ran').toBe(true);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }, 60_000);

    // A refusal is never cut inside its message: the report lists whole refusals up to the budget,
    // then says how many it left out. Mutation: list every refusal → no trailer, and over budget.
    it('lists whole refusals up to its budget, and says how many it left out', async () => {
      const memo = `${SETUP}<template>\n  <p v-memo="[k]">{{ k }}</p>\n</template>\n`;
      const files = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`src/M${String(i).padStart(2, '0')}.vue`, memo]));
      const { report, dir } = await jobOver(files);
      try {
        const listed = refusals(report);
        const trailer = listed.at(-1)!;
        const whole = listed.slice(0, -1);
        expect(trailer).toMatch(/^…\((\d+) more refusals left out — fix these and build again to see them\)$/);
        expect(whole.length + Number(trailer.match(/\d+/)![0]), 'every refusal is listed or counted').toBe(60);
        expect(whole.every((r) => /^\[v-memo\] src\/M\d\d\.vue:5  .*\n  Write instead:  .*\n  Why: .* More: \.platform\/docs\/vapor\.md § v-memo$/.test(r)), 'each listed refusal is whole').toBe(true);
        expect(whole.join('').length).toBeLessThanOrEqual(REFUSALS_BUDGET);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }, 60_000);

    // Mutation: skip the row only on the ontology gate → the row is written under a refusal.
    it('writes no row when the source check refuses, and says why', async () => {
      const { report, row, dir } = await jobIn({ 'index.ts': "import { createApp } from 'vue';\nexport {};\n" });
      try {
        expect(refusals(report).map((r) => r.split(' ')[0]), 'the folder is checked too').toEqual(['[create-app]']);
        expect(report.ontology, 'the row step says why it did not run').toEqual({ ran: false, why: SKIPPED_FOR_SOURCE_CHECK });
        expect(row, 'no row was written').toBeUndefined();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }, 60_000);
  });
});
