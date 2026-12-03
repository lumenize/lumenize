/**
 * Ontology compilation — runs in the Container's COMPILER IMAGE, never in the deployed Worker.
 * `container/Dockerfile` copies this file into `/build`, where `container/compiler/job.ts` bundles
 * it as the ONE production compile; the Worker only orchestrates and stores the rows that job
 * returns (tasks/archive/nebula-move-compilers-out-of-the-worker.md). It is a leaf module with NO
 * mesh or `cloudflare:workers` imports, so it also loads in plain Node for
 * `scripts/gen-validator-seeds.ts` (the committed literals) and the offline check surface
 * (`test/offline/codegen-gate.ts`), and under the test lanes (a test Worker never deploys).
 *
 * ⚠️ Worker source MAY import this module's TYPES only (erased — no value edge). A value import
 * drags the bundled tsc/typia deps (multi-MB) back into the Worker and re-blocks the deploy on the
 * startup CPU limit; `scripts/check-worker-graph.mjs` reds when it happens. Not browser-safe for the
 * same reason — keep it out of `client-index.ts` and `frontend-index.ts`.
 */
import { extractTypeMetadata, generateParseModule } from '@lumenize/ts-runtime-parser-validator/compile';
import type { TypeMetadata } from '@lumenize/ts-runtime-parser-validator/compile';

// The row shapes are the Resources plane's, which stores and installs them; this module produces
// them. The leaf subpath keeps the plane's server graph out of the compiler's plain-Node program.
import type { OntologyVersionConfig, OntologyVersionRow } from '@lumenize/resources/ontology-version';
export type { OntologyVersionConfig, OntologyVersionRow };

/** The names a row's `files` carry. The same two are in `platform-types.ts`, which this module
 *  does not import: the compile takes the platform's text as an argument, never its own copy. */
const ONTOLOGY_FILE = 'ontology.d.ts';
const PLATFORM_FILE = '_platform.d.ts';

/**
 * Compile a versionConfig into a stored row, from the app's types and the platform's declarations
 * it is handed: `platformTypes` is the text of the Workspace's `src/_platform.d.ts`, which the
 * Galaxy wrote there before it hashed the version. The compile holds no copy of those
 * declarations, so a build box whose image is a deploy behind still compiles what the Workspace
 * holds, and the row's `files` are exactly what its validator was compiled from.
 *
 * Throws on invalid TypeScript or typia compile errors, and on an app type text that declares any
 * `_`-prefixed type name, the namespace reserved for the platform's types (`platform-types.ts`
 * says why: TypeScript would silently MERGE a duplicate otherwise). The caller surfaces the
 * message to the admin.
 */
export function compileOntologyVersion(
  versionConfig: OntologyVersionConfig,
  platformTypes: string,
): OntologyVersionRow {
  // `interface X` / `type X =` / `class X` / `enum X` all collide in the type namespace.
  const underscored = /\b(?:interface|type|class|enum)\s+(_[A-Za-z0-9_]*)/.exec(versionConfig.types);
  if (underscored) {
    throw new Error(
      `Ontology type name "${underscored[1]}" starts with "_", which is reserved for platform ` +
      'types — rename the app type; TypeScript would otherwise merge ' +
      'a colliding declaration silently.',
    );
  }
  const md = extractTypeMetadata([platformTypes, versionConfig.types].join('\n'));
  // Pass the original relationship map so the generated validator can emit a
  // loud, actionable error when a caller embeds an object in a relationship
  // field instead of referencing the related resource by id (the write shape
  // types relationships as `string`, which otherwise yields an opaque
  // "expected (string | undefined)").
  const validatorBundle = generateParseModule(md.writeShapeTypeDefinitions, md.relationships);
  return {
    version: versionConfig.version,
    files: { [ONTOLOGY_FILE]: versionConfig.types, [PLATFORM_FILE]: platformTypes },
    validatorBundle,
    relationships: md.relationships,
    fields: md.fields,
    indexes: md.indexes,
  };
}
