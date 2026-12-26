/**
 * Bundles an app's `src/ontology/index.ts` alone into the one ES module a Star runs when it installs
 * the version: the row's `indexBundle`. It bundles from the files the job walked, never from disk, so
 * the bundle comes from the same bytes the version is the tree id of.
 *
 * The folder is bundled alone, so its files import only each other. An import that names a package,
 * or a path outside the folder, is refused with a message naming the import and its file. An
 * `import type`, and any import used only as a type, is erased before anything is resolved, so a
 * hook takes `NewOntologyVersionContext` from `@lumenize/resources/client` as a page takes its types.
 */
import { build } from 'esbuild';
import type { Loader, Message, Plugin } from 'esbuild';
import { ONTOLOGY_INDEX_FILE, ONTOLOGY_PATH } from '../../src/build-report';

/** esbuild's namespace for the walked files. Its paths are paths within the folder. */
const NAMESPACE = 'ontology';

/** Where a file within the folder sits in the workspace, as a finding names it. */
const inWorkspace = (path: string) => `${ONTOLOGY_PATH}/${path}`;

/** `spec`, relative to the folder-relative `dir`, as a path within the folder; `undefined` when it
 *  climbs out of the folder. */
function within(dir: string, spec: string): string | undefined {
  const out = dir ? dir.split('/') : [];
  for (const segment of spec.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      if (out.length === 0) return undefined;
      out.pop();
    } else out.push(segment);
  }
  return out.join('/');
}

/** The files a relative import may name, as TypeScript's bundler resolution tries them. */
function candidates(path: string): string[] {
  return [path, `${path}.ts`, ...(path.endsWith('.js') ? [`${path.slice(0, -3)}.ts`] : []), `${path}/index.ts`];
}

function loaderFor(path: string): Loader {
  if (path.endsWith('.ts')) return 'ts';
  if (path.endsWith('.js') || path.endsWith('.mjs')) return 'js';
  if (path.endsWith('.json')) return 'json';
  return 'text';
}

/** One esbuild message as a raw diagnostic line, `src/ontology/index.ts(3,20): imports "../nodes", …`:
 *  esbuild places a refused import at the import itself, so the line names its file. */
function findingOf(message: Message): string {
  const loc = message.location;
  if (!loc) return message.text;
  const file = loc.file.startsWith(`${NAMESPACE}:`) ? inWorkspace(loc.file.slice(NAMESPACE.length + 1)) : loc.file;
  return `${file}(${loc.line},${loc.column + 1}): ${message.text}`;
}

/**
 * The folder's `index.ts`, bundled alone from `files` (each keyed by its path within the folder) into
 * one ES module that imports nothing. Rejects with every finding, one per line, when an import leaves
 * the folder, names no file in it, or the code does not parse.
 */
export async function bundleOntologyIndex(files: Record<string, string>): Promise<string> {
  const folder: Plugin = {
    name: 'ontology-folder',
    setup(b) {
      b.onResolve({ filter: /.*/ }, (args) => {
        if (args.kind === 'entry-point') return { path: ONTOLOGY_INDEX_FILE, namespace: NAMESPACE };
        const importer = args.importer;
        const dir = importer.includes('/') ? importer.slice(0, importer.lastIndexOf('/')) : '';
        // `.` and `..` alone are relative too, as they are to TypeScript: the folder's index, or its parent's.
        const relative = args.path === '.' || args.path === '..' || args.path.startsWith('./') || args.path.startsWith('../');
        const target = relative ? within(dir, args.path) : undefined;
        if (target === undefined) {
          return { errors: [{ text: `imports "${args.path}", which is outside ${ONTOLOGY_PATH}/: the folder is bundled alone, so its files import only each other (an \`import type\` is fine)` }] };
        }
        const found = candidates(target).find((path) => path in files);
        if (found === undefined) {
          return { errors: [{ text: `imports "${args.path}", which names no file in ${ONTOLOGY_PATH}/ that a bundle can load (a \`.d.ts\` holds only types: use \`export type\`)` }] };
        }
        return { path: found, namespace: NAMESPACE };
      });
      b.onLoad({ filter: /.*/, namespace: NAMESPACE }, (args) => ({
        contents: files[args.path],
        loader: loaderFor(args.path),
      }));
    },
  };
  try {
    const result = await build({
      entryPoints: [ONTOLOGY_INDEX_FILE],
      bundle: true,
      format: 'esm',
      platform: 'neutral',
      write: false,
      logLevel: 'silent',
      // No tsconfig is read: every file comes from `files`, and the defaults erase type-only imports.
      tsconfigRaw: {},
      plugins: [folder],
    });
    return result.outputFiles[0]!.text;
  } catch (e) {
    const errors = (e as { errors?: Message[] }).errors;
    throw new Error(errors && errors.length > 0 ? errors.map(findingOf).join('\n') : e instanceof Error ? e.message : String(e));
  }
}
