/**
 * Asking an app whether it has something to show, so that a person is never sent to an empty page
 * they did not choose: at `/`, or by accepting an invitation.
 */
import { platformUrl, scopeUrl } from '../view-state';
import { mayBeEmpty, sendsUnpressed, type AppAnswer } from './home-logic';

/** How long an app has to answer. Someone at `/` with one place to go looks at a blank page until then. */
const ASK_TIMEOUT_MS = 4000;

/**
 * Whether the page at `scope` has something to show. A workspace's or tenant's host answers a `HEAD`
 * with the status its page has, 200 for an app and 404 where there is none, and lets the platform
 * host's pages alone read it. Any other page always has, so nothing is asked.
 */
export async function askApp(scope: string): Promise<AppAnswer> {
  if (!mayBeEmpty(scope)) return 'something';
  try {
    const { status } = await fetch(scopeUrl(scope), {
      method: 'HEAD', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(ASK_TIMEOUT_MS),
    });
    return status === 200 ? 'something' : status === 404 ? 'nothing' : 'unknown';
  } catch {
    return 'unknown';
  }
}

/** Where the acceptance of the membership at `scope` leads: `url`, on that scope's host, or Home while there is nothing there. */
export async function afterAccepting(scope: string, url: string): Promise<string> {
  return sendsUnpressed(await askApp(scope)) ? url : platformUrl('home');
}
