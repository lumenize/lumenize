/**
 * PROD drive entry — autonomous, NO local boot. Points at `lumenize.dev`'s platform host, uses the
 * Turnstile bypass token for a one-time login (then a stored cookie jar), and runs a read-mostly
 * command.
 *
 *   npx tsx apps/nebula/harness/prod.ts enumerate    # list the prod Universes (Home's summary)
 *   npx tsx apps/nebula/harness/prod.ts turns acme.crm [--since 2026-12-19T00:00:00.000Z]
 *                                                    # one app's turns → harness/.turns/acme.crm/
 *
 * `LUMENIZE_PROD_ORIGIN=https://lumenize-test.dev` points every command at the test target.
 *
 * Needs `.dev.vars` with AUTH_TURNSTILE_BYPASS_TOKEN + TEST_TOKEN. No Docker, no wrangler dev.
 * @see tasks/archive/claude-live-verification.md — Phase 3b/3d
 */
import { PROD_URL, prodSession, prodEnumerate, prodEmailSpin, prodClient } from './lib/prod-drive';
import { readTurns, writeTurns, turnLine, TURNS_DIR } from './lib/turn-corpus';
import { StudioClient } from '@lumenize/nebula/client';

async function main(): Promise<void> {
  const cmd = process.argv[2] ?? 'enumerate';
  console.error(`[prod] target=${PROD_URL} command=${cmd}`);
  if (cmd === 'spin') {
    // Catch-all health check: a FRESH, unruled @lumenize-test.dev address must reach the email-test Worker.
    const email = `spin-${crypto.randomUUID().slice(0, 8)}@lumenize-test.dev`;
    console.error(`[prod] requesting a magic link for a fresh unruled address: ${email}`);
    const link = await prodEmailSpin(email);
    console.error(`[prod] ✅ catch-all works — email-test Worker received the magic link for ${email}`);
    console.error(`[prod] (link received, NOT consumed → no subject created): ${link.slice(0, 60)}…`);
    return;
  }
  if (cmd === 'turns') {
    const galaxy = process.argv[3];
    if (!galaxy || galaxy.split('.').length !== 2) {
      console.error('[prod] turns needs an app\'s scope, such as acme.crm');
      process.exitCode = 2;
      return;
    }
    const at = process.argv.indexOf('--since');
    const since = at > 0 ? process.argv[at + 1] : undefined;
    const driver = await prodClient(await prodSession(), galaxy, StudioClient);
    try {
      const turns = await readTurns(driver.client, galaxy, { since });
      const paths = writeTurns(turns);
      for (const turn of turns) console.log(turnLine(turn));
      console.error(`[prod] ✅ ${paths.length} turn(s) of ${galaxy} written under ${TURNS_DIR}/${galaxy}`);
    } finally {
      driver.dispose();
    }
    return;
  }
  if (cmd !== 'enumerate') {
    console.error(`[prod] unknown command "${cmd}". Known: enumerate, spin, turns`);
    process.exitCode = 2;
    return;
  }
  const scopes = await prodEnumerate(await prodSession()); // a superuser's cookies

  console.log(JSON.stringify(scopes, null, 2));
  console.error('[prod] ✅ enumerated the prod scope tree');
}

main().catch((err) => {
  console.error('[prod] fatal:', err instanceof Error ? (err.stack ?? err.message) : String(err));
  process.exitCode = 1;
});
