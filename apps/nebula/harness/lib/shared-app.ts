/**
 * The app a run's scenarios share, and the cleanup that hands back what a scenario founded.
 *
 * On the deployed test target every app orders a certificate pack, which a zone holds a hundred of
 * and the authority limits by the week, and its host fails its TLS handshake for two and a half to
 * four minutes until the pack is active. So the target keeps one app every run shares, `kept-v{generation}-shared.app`
 * (`kept-apps.ts`), and every scenario that only needs an app to work in founds tenant Stars of
 * its own beneath it: a tenant rides the app's wildcard, so it costs no pack and no wait. A local
 * stack keeps nothing, so each local boot founds one, `test-1003-runab12cd.test-1003-appef34gh`, through
 * the real signup. A scenario whose subject is a signup, a deletion or anything else the shared app
 * would carry into the next scenario founds an account of its own. When it ends, pass or fail, the
 * harness deletes every account it founded (`deleteFoundedAccounts`), which deletes each app's pack.
 *
 * The share is keyed on the stack and the run: a deployed target is one stack across a run's
 * scenarios, so they share, and every local boot is a stack of its own with empty storage, so each
 * scenario makes its own with the same code. The record holds names and an address, never a
 * credential; the owner signs in by email like anyone else.
 */
import { uniqueTestEmail } from '@lumenize/email-test/client';
import type { DevStack } from './harness';
import { scopeUrlOf } from './harness';
import { waitForHost } from './wait-for-host';
import { testSlug } from './test-scopes';
import { cachedApp, sharedAppFile, type SharedApp } from './shared-app-record';
import { deleteAsOwner, keptApp } from './kept-apps';

export type { SharedApp } from './shared-app-record';
import { foundedAccounts, keepFoundedAccount, loginViaEmail, provisionAndLogin } from '../../test/lib/email-login';

/**
 * The run's shared app on `stack`, founded through the real signup the first time a run asks. Resolves
 * once the app's host answers, so on a deployed target the first ask waits out its certificate and
 * every later one finds it ready; its wildcard covers each tenant Star beneath.
 */
export async function sharedApp(stack: Omit<DevStack, 'logs'>, testToken: string): Promise<SharedApp> {
  const app = await cachedApp(sharedAppFile(stack.id), async () => {
    if (process.env.HARNESS_TARGET_URL) {
      const { universe, galaxy, ownerEmail } = await keptApp(stack, 'shared', testToken);
      return { universe, galaxy, ownerEmail };
    }
    const universe = testSlug('run');
    const appSlug = testSlug('app');
    const ownerEmail = uniqueTestEmail();
    await provisionAndLogin({ baseUrl: stack.baseUrl, scope: `${universe}.${appSlug}`, email: ownerEmail, testToken });
    keepFoundedAccount(universe); // the run's, not this scenario's
    return { universe, galaxy: `${universe}.${appSlug}`, ownerEmail };
  });
  await waitForHost(scopeUrlOf(stack, app.galaxy));
  return app;
}

/**
 * The run's shared app, and its owner signed in through the real login on `scope`'s page, the app
 * itself when no scope is named. A Star `scope` beneath the app is founded first, by its own
 * claimer, as `provisionAndLogin` founds every tenant; name one no other scenario uses, with
 * `testSlug`.
 */
export async function asSharedOwner(
  stack: DevStack, testToken: string, scope?: string,
): Promise<{ app: SharedApp; session: { accessToken: string; sub: string } }> {
  const app = await sharedApp(stack, testToken);
  const { accessToken, sub } = await provisionAndLogin({
    baseUrl: stack.baseUrl, scope: scope ?? app.galaxy, email: app.ownerEmail, testToken,
  });
  return { app, session: { accessToken, sub } };
}

/**
 * Delete every account this process founded, as its owner from the account's own page, which deletes
 * each app's certificate pack. One a scenario already deleted is left. Never throws: each outcome is
 * reported.
 */
export async function deleteFoundedAccounts(stack: DevStack, testToken: string, report: (line: string) => void): Promise<void> {
  for (const { universe, email } of foundedAccounts.splice(0)) {
    try {
      const session = await loginViaEmail({ baseUrl: stack.baseUrl, authScope: universe, email, testToken });
      await deleteAsOwner(stack, universe, session);
      report(`deleted ${universe}`);
    } catch (e) {
      const why = (e as Error).message;
      report(why.includes(`set no refresh cookie for "${universe}"`)
        ? `left ${universe}: its owner holds no membership there now`
        : `could not delete ${universe}: ${why}`);
    }
  }
}
