/**
 * An app of a scenario's own, for a scenario that builds, rewrites the ontology of, or wipes its
 * `.dev` Star. A Galaxy has exactly one `.dev` Star, so on the run's shared app such scenarios
 * would rebuild each other's ontology and erase each other's grants, and under `--concurrency`
 * they would race outright. Deployed, the app is a kept one the run leases, reset to what a fresh
 * signup leaves (`kept-apps.ts`), so it orders no certificate pack; the scenario declares
 * `needsGalaxy`. Locally it is a fresh `test-` app.
 *
 * Every step here is one a person takes: a real signup founds a fresh universe and its app, Studio
 * builds through `buildNow`, and the `.dev` page names the version its last landed build carries.
 */
import { scopeUrlOf, waitForHost } from './harness';
import type { DevStack } from './harness';
import { scenarioApp } from './kept-apps';
import { provisionAndLogin, refreshAccessToken } from '../../test/lib/email-login';
import type { EmailSession } from '../../test/lib/email-login';

export interface OwnApp {
  galaxy: string;
  /** The app's `.dev` Star, `{galaxy}.dev`. */
  dev: string;
  /** The universe admin's session, whose cookie refreshes at any scope beneath it. */
  session: EmailSession;
  /** Access tokens on the Galaxy's page (Studio) and on the `.dev` Star's page. */
  studio: { accessToken: string; sub: string };
  devToken: { accessToken: string; sub: string };
}

/** Take the scenario's app (`scenarioApp`), and log in as its universe's admin. */
export async function ownApp(stack: DevStack, label: string, testToken: string): Promise<OwnApp> {
  const origin = stack.baseUrl.replace(/\/$/, '');
  const { galaxy, ownerEmail } = await scenarioApp(stack, label, testToken);
  const dev = `${galaxy}.dev`;
  const { session } = await provisionAndLogin({ baseUrl: origin, scope: galaxy, email: ownerEmail, testToken });
  return {
    galaxy,
    dev,
    session,
    studio: await refreshAccessToken(origin, session, galaxy),
    devToken: await refreshAccessToken(origin, session, dev),
  };
}

/**
 * The ontology version a page served on `star`'s host carries, read from its `nebula-scope` meta
 * the way the app's own client reads it — `undefined` when no build has landed one. Waits for the
 * host first, since a new app's host on a deployed target answers only once its certificate is.
 */
export async function servedOntologyVersion(stack: Pick<DevStack, 'baseUrl' | 'origin'>, star: string): Promise<string | undefined> {
  const page = scopeUrlOf(stack, star);
  await waitForHost(page);
  const res = await fetch(`${page}/`);
  const html = await res.text();
  const content = /<meta name="nebula-scope" content='([^']*)'>/.exec(html)?.[1];
  if (!content) throw new Error(`${star}'s page (${res.status}) carried no nebula-scope meta`);
  return (JSON.parse(content.replace(/&#39;/g, "'")) as { ontologyVersion?: string }).ontologyVersion;
}

/** The script a page served on `star`'s host loads, or `''` when it names none. `html` is the page
 *  when the caller holds it already. */
export async function servedScript(stack: Pick<DevStack, 'baseUrl' | 'origin'>, star: string, html?: string): Promise<string> {
  const page = scopeUrlOf(stack, star);
  const text = async (url: string) => (await fetch(url, { signal: AbortSignal.timeout(30_000) })).text();
  const asset = /(assets\/[^"']+\.js)/.exec(html ?? await text(`${page}/`))?.[1];
  return asset ? text(`${page}/${asset}`) : '';
}
