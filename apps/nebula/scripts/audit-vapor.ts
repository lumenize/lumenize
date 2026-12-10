/**
 * `npm run audit:vapor`: the Vapor check over the source our own pages build from: Studio's,
 * `apps/nebula-studio-ui/src`, and the shared components' in `packages/ui/src`.
 *
 * Studio, the account page and the login pages mount through `main.ts` and `auth/main.ts`, and
 * Studio's build compiles `@lumenize/ui` with them. In a pure Vapor app, a construct Vapor does not
 * support compiles and builds green, then draws nothing or does the wrong thing. This audit refuses
 * each one the check knows (`container/compiler/vapor-check.ts`) in that source. It prints each
 * refusal with what to write instead, and exits 1 when there is any. It exits 2 when a tree held no
 * file, since a walk that read nothing finds nothing to refuse.
 *
 * Run from `apps/nebula`: `npx tsx scripts/audit-vapor.ts`, or `npm run audit:vapor`.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkVaporTree, formatRefusal, vaporSourceFiles } from '../container/compiler/vapor-check';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const TREES = ['apps/nebula-studio-ui', 'packages/ui'];

let failed = 0;
for (const tree of TREES) {
  const root = join(repo, tree);
  const read = vaporSourceFiles(root, 'src').length;
  if (read === 0) {
    console.error(`audit:vapor: ${tree}/src holds no .vue or script file, so there is nothing to check`);
    process.exit(2);
  }
  const refusals = checkVaporTree(root, 'src');
  for (const r of refusals) console.log(`${formatRefusal(r)}\n`);
  const files = new Set(refusals.map((r) => r.file));
  console.log(refusals.length === 0
    ? `audit:vapor: ${tree}/src holds nothing a pure Vapor app refuses (${read} files read)`
    : `audit:vapor: ${refusals.length} refusals in ${files.size} files of ${tree}/src`);
  failed += refusals.length;
}
process.exit(failed === 0 ? 0 : 1);
