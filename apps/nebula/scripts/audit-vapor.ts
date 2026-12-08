/**
 * `npm run audit:vapor`: the Vapor check over Studio's own source, `apps/nebula-studio-ui/src`.
 *
 * Studio, the account page and the login pages mount through `main.ts` and `auth/main.ts`. In a
 * pure Vapor app, a construct Vapor does not support compiles and builds green, then draws nothing
 * or does the wrong thing. This audit refuses each one the check knows
 * (`container/compiler/vapor-check.ts`) in that source. It prints each refusal with what to write
 * instead, and exits 1 when there is any. It exits 2 when it read no file, since a walk that read
 * nothing finds nothing to refuse.
 *
 * Run from `apps/nebula`: `npx tsx scripts/audit-vapor.ts`, or `npm run audit:vapor`.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkVaporTree, formatRefusal, vaporSourceFiles } from '../container/compiler/vapor-check';

const studio = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'nebula-studio-ui');
const read = vaporSourceFiles(studio, 'src').length;
if (read === 0) {
  console.error('audit:vapor: apps/nebula-studio-ui/src holds no .vue or script file, so there is nothing to check');
  process.exit(2);
}
const refusals = checkVaporTree(studio, 'src');

for (const r of refusals) console.log(`${formatRefusal(r)}\n`);
const files = new Set(refusals.map((r) => r.file));
console.log(refusals.length === 0
  ? `audit:vapor: apps/nebula-studio-ui/src holds nothing a pure Vapor app refuses (${read} files read)`
  : `audit:vapor: ${refusals.length} refusals in ${files.size} files of apps/nebula-studio-ui/src`);
process.exit(refusals.length === 0 ? 0 : 1);
