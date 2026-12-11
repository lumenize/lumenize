/**
 * The container-side SFC type check — both passes of the old in-Worker codegen gate,
 * now living where the compiling runs (tasks/archive/nebula-move-compilers-out-of-the-worker.md:
 * every build-like step runs in the container; the Worker orchestrates and stores).
 *
 * Pass 1 transpiles with `@vue/compiler-sfc` (syntax + template errors, and the
 * `bindingMetadata` threading the blank-render trap demands); Pass 2 semantically
 * type-checks `<script setup>` — tsc cannot read a `.vue`, so Pass 2 is built on Pass 1's
 * descriptor. A finding never stops the job's bundle; the Galaxy holds a build with
 * findings back from `.dev` unless the model previews it, so a false finding holds back a
 * correct app.
 *
 * Pass 2 therefore checks against the code the app is built with, read from disk: the app's
 * own `tsconfig.json` and `src/` (its `nebula.ts` included), and the packages installed
 * beside it — `vue`, `lucide-vue-next`, and `@lumenize/resources`, vendored as source by the
 * Dockerfile. The `<script setup>` is checked as a file beside the `.vue` it came from, so
 * its relative imports resolve as they do in the build. {@link checkOntologyTs} checks the
 * `.ts` files of the app's ontology folder in a program built the same way. Runs under plain
 * Node, in the build box (bundled into `/build/job.cjs` at image build) and in the `offline`
 * test project.
 */
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc';
import { checkTypeScript } from '@lumenize/ts-runtime-parser-validator/compile';
import type { CheckResult, DiskReader } from '@lumenize/ts-runtime-parser-validator/compile';
import { ONTOLOGY_PATH, ONTOLOGY_TYPES_FILE, PLATFORM_TYPES_FILE } from '../../src/build-report';

const disk: DiskReader = {
  fileExists: (p) => { try { return statSync(p).isFile(); } catch { return false; } },
  readFile: (p) => { try { return readFileSync(p, 'utf8'); } catch { return undefined; } },
  directoryExists: (p) => { try { return statSync(p).isDirectory(); } catch { return false; } },
  getDirectories: (p) => {
    try { return readdirSync(p, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name); } catch { return []; }
  },
  realpath: (p) => { try { return realpathSync(p); } catch { return p; } },
};

/**
 * tsc cannot read a component file, so an import of a sibling `.vue` is typed `any`. The reference
 * loads `vue`'s types, which declare `defineProps` and the other macros as globals, so a component
 * that imports nothing from `vue` still finds them.
 */
const VUE_MODULE_DTS = "/// <reference types=\"vue\" />\ndeclare module '*.vue' { const component: any; export default component; }";
const VUE_MODULE_PATH = 'src/__vue-module.check.d.ts';

/**
 * Fills in the client's `LumenizeOntology` from the interfaces the app's `src/ontology/types.d.ts`
 * exports and the ones the platform's declarations export (`src/ontology/_platform.d.ts`, which the
 * Galaxy writes), so the
 * store is typed by the app's own data model and by `_OrgNode` and `_InviteStatus` as the page's
 * version declares them. A module cannot be asked for the names of the types it exports, so they
 * are read from its text. Only the type check needs this: types are gone by the time the page runs.
 */
export function ontologyTypesDts(ontology: string | undefined, platform?: string): string | undefined {
  const namesIn = (text: string | undefined) =>
    [...(text ?? '').matchAll(/^export\s+(?:declare\s+)?(?:interface|type)\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]);
  const [own, platformOwn] = [namesIn(ontology), namesIn(platform)];
  if (own.length + platformOwn.length === 0) return undefined;
  const imports = `${own.length > 0 ? "import type * as O from './ontology/types';\n" : ''}${platformOwn.length > 0 ? "import type * as P from './ontology/_platform';\n" : ''}`;
  const members = [...own.map((n) => `${n}: O.${n};`), ...platformOwn.map((n) => `${n}: P.${n};`)].join(' ');
  return `${imports}declare global { interface LumenizeOntology { ${members} } }\nexport {};\n`;
}

/**
 * Check one SFC of the app rooted at `appRoot` (`/workspace` in the build box), both passes,
 * returning raw diagnostic lines that name `relPath`. Never throws: pass-1 parse/compile
 * errors become findings too, so the job's report shape is uniform whatever broke.
 * `templateCode` is the compiled template, for a test of the bindings threading. `ontologySource`
 * stands in for the app's `src/ontology/types.d.ts`, for a test of another data model, and
 * `platformSource` for its `src/ontology/_platform.d.ts`, which a tree outside a Workspace does not
 * hold.
 */
export function checkVueSfc(
  appRoot: string, relPath: string, source: string, ontologySource?: string, platformSource?: string,
): { findings: string[]; templateCode?: string } {
  const findings: string[] = [];

  // ── Pass 1: transpile (syntax + template) ───────────────────────────────
  const { descriptor, errors } = parse(source, { filename: relPath });
  if (errors.length > 0) {
    for (const e of errors) findings.push(`${relPath}: ${e instanceof Error ? e.message : String(e)}`);
    return { findings }; // no descriptor to build pass 2 on
  }
  let bindings: Record<string, unknown> | undefined;
  if (descriptor.script || descriptor.scriptSetup) {
    try {
      const script = compileScript(descriptor, { id: 'check' });
      bindings = script.bindings;
    } catch (e) {
      findings.push(`${relPath}: ${e instanceof Error ? e.message : String(e)}`);
      return { findings };
    }
  }
  let templateCode: string | undefined;
  if (descriptor.template) {
    const tpl = compileTemplate({
      source: descriptor.template.content,
      filename: relPath,
      id: 'check',
      // Thread the <script setup> bindings so the template resolves setup-scope
      // refs to `$setup.x` (NOT `_ctx.x`) — without this a <script setup>
      // component renders blank (sfc-compile-needs-bindingmetadata).
      compilerOptions: { bindingMetadata: bindings as any },
    });
    for (const e of tpl.errors) findings.push(`${relPath}: ${e instanceof Error ? e.message : String(e)}`);
    templateCode = tpl.code;
  }

  // ── Pass 2: semantic type-check of <script setup> (the op:'set' class) ───
  const block = descriptor.scriptSetup;
  if (block?.content) {
    // Pad the block down to where it sits, so a finding's line is its line in the `.vue`.
    const setup = '\n'.repeat(block.loc.start.line - 1) + block.content;
    const checked = join(appRoot, `${relPath}.check.ts`);
    const vueModule = join(appRoot, VUE_MODULE_PATH);
    const result = checkInApp(appRoot, { [checked]: setup, [vueModule]: VUE_MODULE_DTS }, [checked, vueModule], [checked], ontologySource, platformSource);
    // Findings carry the REAL path: the engine prints the checked file's path without its
    // leading slash, and the `.check.ts` suffix is ours.
    const printed = checked.replace(/^\//, '');
    for (const f of result.findings) findings.push(f.split(printed).join(relPath));
  }
  return { findings, templateCode };
}

/**
 * The program both checks run in: the app's `tsconfig.json` and its files on disk, with `files` laid
 * over them, and the client's `LumenizeOntology` filled in from the ontology folder's types. Only
 * `reportFor` is reported: the client's type graph reaches Mesh's server files, which need Workers
 * types a browser app does not load, so the rest of the program is never clean.
 */
function checkInApp(
  appRoot: string, files: Record<string, string>, rootNames: string[], reportFor: string[],
  ontologySource?: string, platformSource?: string,
): CheckResult {
  const tsconfig = join(appRoot, 'tsconfig.json');
  const ontologyPath = join(appRoot, ONTOLOGY_PATH, ONTOLOGY_TYPES_FILE);
  const platformPath = join(appRoot, ONTOLOGY_PATH, PLATFORM_TYPES_FILE);
  const ontologyTypes = join(appRoot, 'src/__ontology-types.check.d.ts');
  const typesDts = ontologyTypesDts(ontologySource ?? disk.readFile(ontologyPath), platformSource ?? disk.readFile(platformPath));
  return checkTypeScript({
    files: {
      ...files,
      ...(ontologySource !== undefined ? { [ontologyPath]: ontologySource } : {}),
      ...(platformSource !== undefined ? { [platformPath]: platformSource } : {}),
      ...(typesDts !== undefined ? { [ontologyTypes]: typesDts } : {}),
    },
    rootNames: [...rootNames, ...(typesDts !== undefined ? [ontologyTypes] : [])],
    disk,
    ...(existsSync(tsconfig) ? { tsconfigPath: tsconfig } : {}),
    reportFor,
  });
}

/**
 * Check the `.ts` files of the app's ontology folder (`relPaths`, workspace-relative, each under
 * `src/ontology/`), its `index.ts` and the hooks it exports among them, returning raw diagnostic
 * lines that name each file by its workspace path, as `src/ontology/index.ts(4,17): error TS2339: …`.
 * Advisory, as Pass 2 is: a finding never stops the build. A hook takes its context's type with
 * `import type { NewOntologyVersionContext } from '@lumenize/resources/client'`, which resolves
 * against the packages installed beside the app.
 */
export function checkOntologyTs(appRoot: string, relPaths: string[]): string[] {
  const roots = relPaths.map((relPath) => join(appRoot, relPath));
  const vueModule = join(appRoot, VUE_MODULE_PATH);
  const result = checkInApp(appRoot, { [vueModule]: VUE_MODULE_DTS }, [...roots, vueModule], roots);
  // The engine prints a file's path without its leading slash; a finding names it as the app does.
  return result.findings.map((finding) => relPaths.reduce(
    (line, relPath, i) => line.split(roots[i]!.replace(/^\//, '')).join(relPath), finding,
  ));
}
