/**
 * What the signup page draws for each answer the server can give (`SignupScreen.vue`), what Home draws
 * and does while a request of its own is under way (`HomeScreen.vue`), and what the waiting page does
 * with what was typed while something else is being saved (`SetupPage.vue`). And what the login page
 * offers someone sent there by a page that a waiting membership would open, or tells someone with no
 * access to it (`LoginScreen.vue`).
 *
 * Component tests, since the answers are a table and a scenario would need an hour for the expired
 * ticket and twenty apps for the cap. The auth lane holds the words each refusal carries and when the
 * server gives it; this holds where the page shows them, what it offers beside them, and that nothing
 * typed is lost. `signup-to-first-app` meets several of them on a real stack.
 *
 * In the `chromium` project for its real browser: a form's submit, and whether a message is drawn.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import { LUMENIZE_ORIGIN_META } from '@lumenize/mesh/client';
import { ABOUT_ID } from '@lumenize/resources/client';
import { GALAXY_CAP_MESSAGE } from '@lumenize/mesh/client';
import { mountAsApp, unmountAll } from './mount-as-app';
import { takeMoves } from './page-moves';

// `view-state` reads the deployment's origin from the page's meta as it loads.
const meta = document.createElement('meta');
meta.name = LUMENIZE_ORIGIN_META;
meta.content = 'https://lumenize.dev';
document.head.appendChild(meta);
const { default: SignupScreen } = await import('../../../nebula-studio-ui/src/auth/SignupScreen.vue');
const { default: HomeScreen } = await import('../../../nebula-studio-ui/src/auth/HomeScreen.vue');
const { default: LoginScreen } = await import('../../../nebula-studio-ui/src/auth/LoginScreen.vue');
const { default: SetupPage } = await import('../../../nebula-studio-ui/src/SetupPage.vue');
const { platformUrl, scopeUrl } = await import('../../../nebula-studio-ui/src/view-state');

afterEach(() => {
  unmountAll();
  vi.restoreAllMocks();
});

type Answer = { status: number; body?: object } | 'unreachable';
const NO: Answer = { status: 401, body: { error: 'invalid_ticket' } };
const ticketFor = (email: string, more: object = {}): Answer => ({ status: 200, body: { email, accounts: [], ...more } });
const OK_READ = ticketFor('robin@example.com', { nickname: 'Robin' });

/** What the server answers to each route the page asks, the last part of its path. The ticket is
 *  Robin's unless a test says otherwise, and nobody is signed in. */
type Server = Partial<Record<'read' | 'from-link' | 'from-session' | 'drop' | 'home-summary' | 'email-signup-link' | 'signup', (body: any) => Answer>>;

/** Put this page at `url`, as `view-state` reads it. */
function openAt(url: string) {
  history.replaceState(null, '', url);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

/** The signup page over `server`, opened by a link carrying `token` when one is given. `asked` is every
 *  route it asked, in order, and `sent` each form it sent. */
async function signupPage(server: Server = {}, token?: string, noAccessTo?: string) {
  const answers: Required<Server> = {
    read: () => OK_READ, 'from-link': () => NO, 'from-session': () => NO, drop: () => ({ status: 204 }),
    'home-summary': () => NO, 'email-signup-link': () => ({ status: 200, body: {} }), signup: () => NO, ...server,
  };
  const asked: string[] = [];
  const sent: Record<string, unknown>[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const route = String(input).split('/').at(-1) as keyof Server;
    const body = JSON.parse(String(init?.body));
    asked.push(route);
    if (route === 'signup') sent.push(body);
    const answer = answers[route](body);
    if (answer === 'unreachable') throw new TypeError('Failed to fetch');
    return answer.body ? Response.json(answer.body, { status: answer.status }) : new Response(null, { status: answer.status });
  });
  const here = location.href;
  const url = new URL(here);
  if (token) url.searchParams.set('token', token);
  if (noAccessTo) url.searchParams.set('no_access_to', noAccessTo);
  openAt(url.href);
  const { host } = mountAsApp(SignupScreen);
  if (noAccessTo) openAt(here);
  const at = <T extends HTMLElement = HTMLInputElement>(id: string) => host.querySelector<T>(`[data-testid="${id}"]`);
  await vi.waitFor(() => expect(host.querySelector('[aria-busy="true"]'), 'the page has its answer').toBeNull());
  const type = (id: string, text: string) => {
    at(id)!.value = text;
    at(id)!.dispatchEvent(new InputEvent('input', { bubbles: true }));
    return nextTick();
  };
  const typed = () => ['signup-nickname', 'signup-account-name', 'signup-account-slug', 'signup-app-name', 'signup-app-slug'].map((id) => at(id)!.value);
  const press = async () => {
    const before = sent.length;
    at('signup-submit')!.click();
    await vi.waitFor(() => expect(sent.length, 'the form was sent').toBe(before + 1));
  };
  const text = () => host.textContent!.replace(/\s+/g, ' ').trim();
  return { host, at, type, typed, press, sent, asked, text };
}

/** The page with all of it filled in, both addresses made from their names. */
async function filled(signup: () => Answer, server: Server = {}) {
  const page = await signupPage({ ...server, signup });
  await page.type('signup-account-name', 'Northwind Traders');
  await page.type('signup-app-name', 'Customer Records');
  return page;
}

describe('SignupScreen.vue', () => {
  it('shows whose account it will be, makes each address from its name, and takes the founder to the waiting page', async () => {
    const page = await filled(() => ({ status: 200, body: { account: 'northwind-traders', app: 'crm' } }));
    expect(page.at('signup-email')!.textContent).toBe('robin@example.com');
    expect(page.typed(), 'the nickname on file, and each address made from its name').toEqual(['Robin', 'Northwind Traders', 'northwind-traders', 'Customer Records', 'customer-records']);
    expect(page.at('signup-account-host')!.textContent).toBe(new URL(scopeUrl('northwind-traders')).host);
    expect(page.at('signup-app-host')!.textContent).toBe(new URL(scopeUrl('northwind-traders.customer-records')).host);
    await page.type('signup-app-slug', 'crm');
    await page.type('signup-app-name', 'Customers');
    expect(page.at('signup-app-slug')!.value, 'an address the person edited no longer follows its name').toBe('crm');

    await page.press();
    expect(page.sent).toEqual([{
      email: 'robin@example.com', nickname: 'Robin',
      accountName: 'Northwind Traders', slug: 'northwind-traders', appName: 'Customers', appSlug: 'crm',
    }]);
    // The answer's names, since the server may answer with an app made by an earlier press.
    await vi.waitFor(() => expect(takeMoves()).toEqual([scopeUrl('northwind-traders', { page: 'setup', app: 'crm' })]));
    expect(page.at<HTMLButtonElement>('signup-submit')!.disabled, 'no second press while the page leaves').toBe(true);
  });

  it('tells someone who came for an app that they have no access to it, and as whom', async () => {
    const page = await signupPage({}, undefined, 'https://crm.acme.lumenize.dev/orders');
    expect(page.at('signup-no-access')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      `You don't have access to ${new URL(scopeUrl('acme.crm')).host} as robin@example.com. Ask whoever sent you the link to invite you.`);
    expect(page.at('signup-submit'), 'they can still make an account of their own').not.toBeNull();
    unmountAll();
    // Someone who only wanted to sign up came for nothing, and neither did one after a page of ours.
    for (const other of [undefined, 'https://platform.lumenize.dev/home', 'https://example.com/']) {
      expect((await signupPage({}, undefined, other)).at('signup-no-access'), other).toBeNull();
      unmountAll();
      vi.restoreAllMocks();
    }
  });

  it('asks for nothing it can send without: every field is required', async () => {
    const page = await signupPage();
    expect([...page.host.querySelectorAll('input')].map((i) => [i.dataset.testid, i.required])).toEqual([
      ['signup-nickname', true], ['signup-account-name', true], ['signup-account-slug', true], ['signup-app-name', true], ['signup-app-slug', true],
    ]);
  });

  it('explains the account, the app and a tenant', async () => {
    const page = await signupPage();
    const text = page.text();
    expect(text).toContain("Your account holds everything you build. Name it after your business or team, or after yourself if it's just you.");
    expect(text).toContain('An app is one thing you build. You can add more later.');
    expect(text).toContain("Your customers don't need an account like this one. A tenant is one customer, team or household that uses your app. Each has its own private data.");
    expect(page.at('data-use-notice'), 'the data-use notice').not.toBeNull();
  });

  const EXPIRED = 'Your account may already exist. Sign in to check, or ask for a new link.';
  const OTHER = "This page was for robin@example.com, and you've since opened a link for another email.";
  const UNUSABLE = 'An address has up to 30 lowercase letters, numbers and single hyphens, and starts and ends with a letter or number.';
  const CAP = GALAXY_CAP_MESSAGE;

  it.each<{ refusal: string; status: number; words: string; more?: object; beside: string; offers?: Record<string, string>; presses?: string[] }>([
    { refusal: 'slug_taken', status: 409, words: 'Someone else already has that address. Choose another.', more: { field: 'slug' }, beside: 'signup-account-slug-error' },
    { refusal: 'invalid_slug', status: 400, words: UNUSABLE, more: { field: 'slug' }, beside: 'signup-account-slug-error' },
    { refusal: 'reserved_slug', status: 400, words: 'Lumenize keeps that address for itself. Choose another.', more: { field: 'slug' }, beside: 'signup-account-slug-error' },
    { refusal: 'invalid_app_slug', status: 400, words: UNUSABLE, more: { field: 'appSlug' }, beside: 'signup-app-slug-error' },
    { refusal: 'missing_name', status: 400, words: 'Type a nickname.', more: { field: 'nickname' }, beside: 'signup-nickname-error' },
    { refusal: 'missing_name', status: 400, words: 'Type a name for your account.', more: { field: 'accountName' }, beside: 'signup-account-name-error' },
    { refusal: 'missing_name', status: 400, words: 'Type a name for your app.', more: { field: 'appName' }, beside: 'signup-app-name-error' },
    { refusal: 'already_yours', status: 409, words: 'You already have this account.', more: { field: 'slug', account: 'northwind-traders' }, beside: 'signup-account-slug-error',
      offers: { 'signup-to-account': scopeUrl('northwind-traders') } },
    { refusal: 'already_founded', status: 409, words: 'You already have northwind.lumenize.dev.', more: { field: 'slug', account: 'northwind' }, beside: 'signup-account-slug-error',
      offers: { 'signup-to-account': scopeUrl('northwind') } },
    { refusal: 'wrong_email', status: 409, words: OTHER, more: { email: 'sam@example.com' }, beside: 'signup-refusal',
      presses: ['Continue as sam@example.com', 'Get a new link for robin@example.com'] },
    { refusal: 'invalid_ticket', status: 403, words: EXPIRED, beside: 'signup-refusal', offers: { 'signup-check-by-signing-in': platformUrl('login') },
      presses: ['Get a new link for robin@example.com'] },
    { refusal: 'galaxy_cap', status: 403, words: CAP, beside: 'signup-refusal' },
  ])('$refusal: "$words" shows at $beside, with everything typed kept', async ({ refusal, status, words, more, beside, offers = {}, presses = [] }) => {
    const page = await filled(() => ({ status, body: { error: refusal, error_description: words, ...more } }));
    const typed = page.typed();
    await page.press();
    await vi.waitFor(() => expect(page.at<HTMLElement>(beside)?.textContent, 'the words, where they belong').toContain(words));
    expect(page.at<HTMLElement>(beside)!.checkVisibility(), 'they are drawn, not only attached').toBe(true);
    expect(page.host.querySelectorAll('[role="alert"]').length, 'they show once').toBe(1);
    expect(page.typed(), 'nothing typed is lost').toEqual(typed);
    expect(Object.fromEntries([...page.host.querySelectorAll('a')].map((a) => [a.dataset.testid, a.href])), 'what it offers').toEqual(offers);
    expect([...page.host.querySelectorAll('[data-testid="signup-refusal"] button')].map((b) => b.textContent!.trim()), 'and the presses it offers').toEqual(presses);
    expect(page.at<HTMLButtonElement>('signup-submit')!.disabled, 'and it can be sent again').toBe(false);
  });

  it('goes on as the email whose link was opened last, with everything typed kept', async () => {
    let answer: Answer = { status: 409, body: { error: 'wrong_email', error_description: OTHER, email: 'sam@example.com' } };
    let holder = OK_READ;
    const page = await filled(() => answer, { read: () => holder });
    const typed = page.typed();
    await page.press();
    await vi.waitFor(() => expect(page.at('signup-continue-as')).not.toBeNull());
    holder = ticketFor('sam@example.com', { nickname: 'Sam' });
    page.at('signup-continue-as')!.click();
    await vi.waitFor(() => expect(page.at('signup-email')?.textContent).toBe('sam@example.com'));
    expect(page.typed(), "Sam's own nickname, and everything Robin typed").toEqual(['Sam', ...typed.slice(1)]);
    expect(page.at('signup-refusal')).toBeNull();
    answer = { status: 200, body: { account: 'northwind-traders', app: 'crm' } };
    await page.press();
    expect(page.sent.map((s) => s.email), 'the form sends the email it shows').toEqual(['robin@example.com', 'sam@example.com']);
    await vi.waitFor(() => expect(takeMoves().length).toBe(1));
  });

  it('keeps a nickname typed over the one on file when it goes on as another email', async () => {
    let holder = OK_READ;
    const page = await filled(() => ({ status: 409, body: { error: 'wrong_email', error_description: OTHER, email: 'sam@example.com' } }), { read: () => holder });
    await page.type('signup-nickname', 'Rob');
    await page.press();
    await vi.waitFor(() => expect(page.at('signup-continue-as')).not.toBeNull());
    holder = ticketFor('sam@example.com', { nickname: 'Sam' });
    page.at('signup-continue-as')!.click();
    await vi.waitFor(() => expect(page.at('signup-email')?.textContent).toBe('sam@example.com'));
    expect(page.typed()[0]).toBe('Rob');
  });

  it('mails a new link for the email the form shows, and keeps everything typed', async () => {
    let mailed: unknown;
    const page = await filled(() => ({ status: 403, body: { error: 'invalid_ticket', error_description: EXPIRED } }),
      { 'email-signup-link': (body) => { mailed = body; return { status: 200, body: {} }; } });
    const typed = page.typed();
    await page.press();
    await vi.waitFor(() => expect(page.at('signup-new-link')).not.toBeNull());
    page.at('signup-new-link')!.click();
    await vi.waitFor(() => expect(page.at('signup-sent-again')?.textContent).toContain('We sent a link to robin@example.com.'));
    expect({ mailed, typed: page.typed() }).toEqual({ mailed: { email: 'robin@example.com' }, typed });
    expect(page.at('signup-refusal'), 'what the last press was refused for').toBeNull();
  });

  it('says so and keeps the form when the server cannot be reached', async () => {
    const page = await filled(() => 'unreachable');
    const typed = page.typed();
    await page.press();
    await vi.waitFor(() => expect(page.at('signup-refusal')?.textContent).toContain('Could not reach the server. Try again.'));
    expect(page.typed()).toEqual(typed);
  });

  it('asks again whose ticket it is, when the first question could not be answered', async () => {
    let up = false;
    const page = await signupPage({ read: () => (up ? OK_READ : 'unreachable') });
    expect(page.at('signup-unread')!.textContent).toContain('Could not reach the server. Try again.');
    expect(page.host.querySelector('form'), 'no form for nobody').toBeNull();
    up = true;
    page.at('signup-unread')!.querySelector('button')!.click();
    await vi.waitFor(() => expect(page.at('signup-email')?.textContent).toBe('robin@example.com'));
  });
});

/** An account's address as the page writes it, the test server's port included. */
const hostOf = (account: string) => new URL(scopeUrl(account)).host;
const PITCH = 'You just need a good idea. No coding or tech experience required. Describe what you want, and Lumenize builds it with you, with security built in.';
const held = (scope: string, email: string, scopeAdmin = true) => ({ scope, scopeAdmin, email });
const signedIn = (...sessions: object[]): Answer => ({ status: 200, body: { groups: [], held: sessions, pending: [] } });
const NOBODY = { read: () => NO };
const choices = (page: Awaited<ReturnType<typeof signupPage>>) =>
  [...page.host.querySelectorAll<HTMLButtonElement>('[data-testid="signup-signed-in"]')].map((b) => b.textContent!.trim());

describe('SignupScreen.vue, before anything has proved an email', () => {
  it('says what Lumenize is for and mails a link to the email typed', async () => {
    let mailed: unknown;
    const page = await signupPage({ ...NOBODY, 'email-signup-link': (body) => { mailed = body; return { status: 200, body: {} }; } });
    expect(page.at('signup-heading')!.textContent).toBe('Build the app you wish existed');
    expect(page.at('signup-pitch')!.textContent!.trim()).toBe(PITCH);
    expect(page.text()).toContain('Use an email you own.');
    expect(page.at<HTMLAnchorElement>('signup-to-login')!.href).toBe(platformUrl('login'));
    const field = page.host.querySelector<HTMLInputElement>('input[type="email"]')!;
    field.value = 'robin@example.com';
    field.dispatchEvent(new InputEvent('input', { bubbles: true }));
    page.host.querySelector('form')!.requestSubmit();
    await vi.waitFor(() => expect(page.at('signup-sent')?.textContent).toContain('we sent a link to robin@example.com.'));
    expect(mailed).toEqual({ email: 'robin@example.com' });
  });

  it('says a letter could not be sent, beside the field, and sends it when pressed again', async () => {
    const words = "We couldn't send your sign-up email. Try again.";
    let fails = true;
    const page = await signupPage({ ...NOBODY, 'email-signup-link': () => (fails ? { status: 502, body: { error: 'email_send_failed', error_description: words } } : { status: 200, body: {} }) });
    const field = page.host.querySelector<HTMLInputElement>('input[type="email"]')!;
    field.value = 'robin@example.com';
    field.dispatchEvent(new InputEvent('input', { bubbles: true }));
    page.host.querySelector('form')!.requestSubmit();
    await vi.waitFor(() => expect(page.host.querySelector('[role="alert"]')?.textContent).toBe(words));
    expect(field.value).toBe('robin@example.com');
    fails = false;
    page.host.querySelector('form')!.requestSubmit();
    await vi.waitFor(() => expect(page.at('signup-sent')).not.toBeNull());
  });

  it('lists every email signed in here, and shows the form of the one picked', async () => {
    let traded: unknown;
    const page = await signupPage({
      ...NOBODY, 'home-summary': () => signedIn(held('acme', 'larry@example.com'), held('acme.crm', 'larry2@example.com')),
      'from-session': (body) => { traded = body; return ticketFor('larry2@example.com'); },
    });
    expect(choices(page)).toEqual(['Continue as larry@example.com', 'Continue as larry2@example.com']);
    expect(page.at('signup-email'), 'neither is picked').toBeNull();
    page.host.querySelector<HTMLButtonElement>('[data-email="larry2@example.com"]')!.click();
    await vi.waitFor(() => expect(page.at('signup-email')?.textContent).toBe('larry2@example.com'));
    expect(traded).toEqual({ scope: 'acme.crm' });
  });

  it('uses the one email signed in without asking', async () => {
    const page = await signupPage({ ...NOBODY, 'home-summary': () => signedIn(held('acme', 'larry@example.com')), 'from-session': () => ticketFor('larry@example.com', { accounts: ['acme'] }) });
    expect({ email: page.at('signup-email')?.textContent, asked: page.asked }).toEqual({ email: 'larry@example.com', asked: ['read', 'home-summary', 'from-session'] });
  });

  it('asks for an email when the one signed in can no longer be used', async () => {
    const page = await signupPage({ ...NOBODY, 'home-summary': () => signedIn(held('acme', 'larry@example.com')) });
    expect(choices(page)).toEqual(['Continue as larry@example.com']);
    expect(page.host.querySelector('input[type="email"]')).not.toBeNull();
  });

  it("opens a link's form with its token out of the address bar", async () => {
    let traded: unknown;
    const page = await signupPage({ read: () => ticketFor('someone-else@example.com'), 'from-link': (body) => { traded = body; return OK_READ; } }, 'abc');
    expect({ email: page.at('signup-email')?.textContent, traded, asked: page.asked }).toEqual({ email: 'robin@example.com', traded: { token: 'abc' }, asked: ['from-link'] });
    expect(location.search).not.toContain('token');
  });

  it.each<[string, Answer, string, Record<string, string>]>([
    ['to nobody signed in, the way to sign in', NO, 'This link no longer works. If you already signed up, sign in.', { '': platformUrl('login') }],
    ['to someone signed in, their account', signedIn(held('northwind-traders', 'robin@example.com')), `This link no longer works. You already have ${hostOf('northwind-traders')}.`, { 'signup-account-link': scopeUrl('northwind-traders') }],
    ['to someone invited to an app, neither', signedIn(held('acme.crm', 'robin@example.com', false)), 'This link no longer works.', {}],
  ])('says a link no longer works, and offers %s', async (_who, home, words, links) => {
    const page = await signupPage({ 'home-summary': () => home }, 'abc');
    const dead = page.at<HTMLElement>('signup-dead-link')!;
    expect(dead.textContent!.replace(/\s+/g, ' ').trim()).toBe(words);
    expect(Object.fromEntries([...dead.querySelectorAll('a')].map((a) => [a.dataset.testid ?? '', a.href]))).toEqual(links);
    expect(page.host.querySelector('input[type="email"]'), 'at the email field').not.toBeNull();
    expect(page.asked, 'the ticket is not used in its place').toEqual(['from-link', 'home-summary']);
  });

  it('keeps a link it could not ask about, and trades it when pressed', async () => {
    let up = false;
    const page = await signupPage({ 'from-link': () => (up ? OK_READ : { status: 429, body: { error: 'rate_limited', error_description: 'Too many requests.' } }) }, 'abc');
    expect(page.at('signup-unread')!.textContent).toContain('Too many requests.');
    up = true;
    page.at('signup-unread')!.querySelector('button')!.click();
    await vi.waitFor(() => expect(page.at('signup-email')?.textContent).toBe('robin@example.com'));
  });
});

describe('SignupScreen.vue, on whose account it will be', () => {
  it('shows what Lumenize is for to an email with no account, and the accounts of one that has some', async () => {
    const fresh = await signupPage();
    expect([fresh.at('signup-heading')!.textContent, fresh.at('signup-pitch')?.textContent?.trim(), fresh.at('signup-has-account')])
      .toEqual(['Build the app you wish existed', PITCH, null]);
    unmountAll();
    const founder = await signupPage({ read: () => ticketFor('robin@example.com', { accounts: ['northwind-traders', 'globex'] }) });
    expect([founder.at('signup-heading')!.textContent, founder.at('signup-pitch')]).toEqual(['Create a new account', null]);
    const has = founder.at<HTMLElement>('signup-has-account')!;
    expect(has.textContent!.replace(/\s+/g, ' ').trim()).toBe(`You already have ${hostOf('northwind-traders')}, ${hostOf('globex')}.`);
    expect([...has.querySelectorAll('a')].map((a) => a.href)).toEqual([scopeUrl('northwind-traders'), scopeUrl('globex')]);
  });

  it('"Use a different email" drops the ticket, lists who is signed in and uses neither', async () => {
    const page = await signupPage({ 'home-summary': () => signedIn(held('acme', 'larry@example.com')) });
    await page.type('signup-account-name', 'Northwind Traders');
    page.at('signup-another-email')!.click();
    await vi.waitFor(() => expect(choices(page)).toEqual(['Continue as larry@example.com']));
    expect(page.asked).toEqual(['read', 'drop', 'home-summary']);
    expect(page.at('signup-email')).toBeNull();
  });

  it('"Use a different email" keeps the form and says why when the ticket could not be dropped', async () => {
    const page = await signupPage({ drop: () => 'unreachable' });
    page.at('signup-another-email')!.click();
    await vi.waitFor(() => expect(page.at('signup-refusal')?.textContent).toContain('Could not reach the server. Try again.'));
    expect({ email: page.at('signup-email')?.textContent, asked: page.asked }).toEqual({ email: 'robin@example.com', asked: ['read', 'drop'] });
  });

  it('says a link no longer works once, and not again after another email was picked', async () => {
    const page = await signupPage({
      'home-summary': () => signedIn(held('acme', 'larry@example.com')), 'from-session': () => ticketFor('larry@example.com'),
    }, 'abc');
    expect(page.at('signup-dead-link')).not.toBeNull();
    page.at('signup-signed-in')!.click();
    await vi.waitFor(() => expect(page.at('signup-email')?.textContent).toBe('larry@example.com'));
    page.at('signup-another-email')!.click();
    await vi.waitFor(() => expect(choices(page)).toEqual(['Continue as larry@example.com']));
    expect(page.at('signup-dead-link'), 'the line about the old link').toBeNull();
  });
});

describe("HomeScreen.vue's new account", () => {
  // Two people signed in, so Home trades neither session and drops the ticket a link left here.
  const held = [{ scope: 'acme', scopeAdmin: true, email: 'larry@example.com' }, { scope: 'globex', scopeAdmin: true, email: 'robin@example.com' }];

  it.each<[string, () => Response, { says: string; goes: string[] }]>([
    ['opens the signup page once the ticket a link left here is dropped', () => new Response(null, { status: 204 }), { says: '', goes: [platformUrl('signup')] }],
    ['stays and says so while that ticket is still here', () => Response.json({ error: 'server_error', error_description: 'Try that again in a moment.' }, { status: 500 }),
      { says: 'Try that again in a moment.', goes: [] }],
  ])('%s', async (_when, drop, { says, goes }) => {
    const asked: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const route = String(input).split('/').at(-1)!;
      asked.push(route);
      return route === 'home-summary' ? Response.json({ groups: [], pending: [], held }) : drop();
    });
    const { host } = mountAsApp(HomeScreen);
    const start = () => host.querySelector<HTMLButtonElement>('[data-testid="home-create-account"]');
    await vi.waitFor(() => expect(start()).not.toBeNull());
    start()!.click();
    const went: string[] = [];
    await vi.waitFor(() => {
      went.push(...takeMoves());
      expect({ said: host.textContent!.includes(says), went }).toEqual({ said: true, went: goes });
    });
    expect(asked, 'neither session was traded').toEqual(['home-summary', 'drop']);
  });
});

describe("HomeScreen.vue's rows", () => {
  const ROBIN = 'robin@example.com';
  const DANA = 'dana@example.com';
  /** One person's card, listing the memberships given. */
  const cardOf = (email: string, ...memberships: object[]) => ({ profileId: email, summary: { emails: [{ email, memberships }] } });
  const accepted = (scope: string) => ({ scope, tier: 'universe', scopeAdmin: true, accepted: true });
  const heldBy = (email: string, ...scopes: string[]) => scopes.map((scope) => ({ scope, scopeAdmin: true, email }));

  /** Home over the answer each route gives, the last part of its path. Any other host is a probe. */
  async function home(answers: Record<string, (body: { scope?: string }) => Response | Promise<Response>>, probe: (host: string) => Promise<Response> = async () => new Response()) {
    const probed: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = new URL(String(input), location.href);
      if (url.hostname.endsWith('lumenize.dev') && !url.hostname.startsWith('platform.')) { probed.push(url.hostname); return probe(url.hostname); }
      const route = url.pathname.split('/').at(-1)!;
      if (!answers[route]) throw new Error(`nothing answers ${route}`);
      return answers[route]!(JSON.parse(String(init?.body ?? '{}')));
    });
    const { host } = mountAsApp(HomeScreen);
    await vi.waitFor(() => expect(host.querySelector('[data-testid="home-create-account"]'), 'Home is drawn').not.toBeNull());
    const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent!.includes(text))!;
    const at = <T extends HTMLElement>(id: string) => host.querySelector<T>(`[data-testid="${id}"]`);
    /** Press `row`, tick its card and press Accept, then close the card while the answer is out. */
    const closeWhileAccepting = async (row: string) => {
      button(row).click();
      await vi.waitFor(() => expect(at('consent-checkbox')).not.toBeNull());
      at('consent-checkbox')!.click();
      await nextTick();
      at('consent-accept')!.click();
      await vi.waitFor(() => expect(at('consent-accept')!.textContent).toContain('Accepting…'));
      at<HTMLDialogElement>('consent-dialog')!.close(); // what Escape does
      await vi.waitFor(() => expect(at('consent-dialog')).toBeNull());
    };
    /** Everything an answer started has settled. */
    const settled = () => new Promise((resolve) => setTimeout(resolve));
    return { host, probed, button, at, closeWhileAccepting, settled };
  }

  it('asks the row pressed last, and goes there alone', async () => {
    const { probed, button } = await home({
      'home-summary': () => Response.json({ groups: [cardOf(ROBIN, accepted('acme'), accepted('globex'))], pending: [], held: heldBy(ROBIN, 'acme', 'globex') }),
    }, (host) => (host.startsWith('acme') ? new Promise(() => {}) : Promise.resolve(new Response())));
    button('acme').click();
    await vi.waitFor(() => expect(probed).toEqual(['acme.lumenize.dev']));
    button('globex').click();
    const went: string[] = [];
    await vi.waitFor(() => { went.push(...takeMoves()); expect(went).toEqual([scopeUrl('globex')]); }, { timeout: 5_000 });
  });

  it("offers each waiting membership no card lists, under its own email, as what it is", async () => {
    // Robin's card lists the app Dana is invited to, so the scope alone would hide Dana's invitation.
    const { host } = await home({
      'home-summary': () => Response.json({
        groups: [cardOf(ROBIN, accepted('acme'))], held: heldBy(ROBIN, 'acme'),
        pending: [{ scope: 'acme', email: DANA, invited: true }, { scope: 'globex', email: DANA, invited: false }],
      }),
    });
    const card = host.querySelector('[data-testid="home-pending"]')!;
    expect(card.querySelector('h2')!.textContent).toBe(DANA);
    expect([...card.querySelectorAll('button')].map((b) => [...b.children].map((c) => c.textContent))).toEqual([['acme', 'Invitation'], ['globex', 'Confirm']]);
  });

  it('calls the platform root "All accounts", on its row and on its card, since it is no account', async () => {
    const { host, button, at } = await home({
      'home-summary': () => Response.json({ groups: [], pending: [{ scope: '_platform', email: ROBIN, invited: false }, { scope: 'globex', email: ROBIN, invited: true }], held: [] }),
      'pending-membership': ({ scope }) => Response.json({ universeGalaxyStarId: scope, email: ROBIN, accepted: false }),
    });
    button('All accounts').click();
    await vi.waitFor(() => expect(at('consent-signup')?.textContent).toContain(`for ${ROBIN} at All accounts.`));
    expect(host.textContent).not.toContain('_platform');
  });

  /** Home for a superuser who accepted, with the platform root's `more` and Robin's own memberships. */
  const superuserHome = (more: object, ...own: object[]) => home({
    'home-summary': () => Response.json({
      groups: [cardOf(ROBIN, { scope: '_platform', tier: 'universe', scopeAdmin: true, accepted: true, ...more }, ...own)],
      pending: [], held: heldBy(ROBIN, '_platform'),
    }),
  });
  /** What each row says, top to bottom, its name and its badge. */
  const rowsOf = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>('[data-testid="home-row"]')]
    .map((row) => [...row.querySelector('button')!.children].map((c) => c.textContent).join(' '));

  it('lists every account under a heading for a superuser, with how many apps each has, and opens one', async () => {
    const { host, button, at } = await superuserHome({ children: [
      { scope: 'acme', tier: 'universe', children: [{ scope: 'acme.crm', tier: 'galaxy' }, { scope: 'acme.web', tier: 'galaxy' }] },
      { scope: 'globex', tier: 'universe', childCount: 1 }, // past what the summary reads
    ] }, accepted('robins'));
    expect(rowsOf(host)).toEqual(['robins', 'acme 2 apps', 'acme.crm', 'acme.web', 'globex 1 app']);
    expect(at('home-heading')!.textContent).toBe('All accounts');
    expect(host.textContent, 'the root is no row of its own').not.toContain('_platform');
    expect(at('home-cut-short')).toBeNull();
    // Adding to a stranger's account or deleting it is one press further on, at its own page.
    expect(host.querySelectorAll('[data-testid="home-delete"]').length, 'only on the account of their own').toBe(1);
    button('acme').click();
    const went: string[] = [];
    await vi.waitFor(() => { went.push(...takeMoves()); expect(went).toEqual([scopeUrl('acme')]); }, { timeout: 5_000 });
  });

  it('says so when there are more accounts than it lists, and when there are none', async () => {
    const some = await superuserHome({ children: [{ scope: 'acme', tier: 'universe' }, { scope: 'globex', tier: 'universe' }], childCount: 51 });
    expect(some.at('home-cut-short')!.textContent).toBe('Only the first 2 are listed.');
    unmountAll();
    const none = await superuserHome({});
    expect(none.host.textContent).toContain('Nothing here yet.');
    expect(none.at('home-cut-short')).toBeNull();
  });

  it('stays, with the row accepted, when the card is closed while its Accept is under way', async () => {
    let joined = false;
    let cardsRead = 0;
    let answer!: () => void;
    const answered = new Promise<void>((resolve) => { answer = resolve; });
    const { probed, button, at, closeWhileAccepting, settled } = await home({
      'home-summary': () => Response.json({
        groups: [cardOf(ROBIN, accepted('acme'), { scope: 'globex', tier: 'universe', accepted: joined, invited: true })],
        pending: joined ? [] : [{ scope: 'globex', email: ROBIN, invited: true }], held: heldBy(ROBIN, 'acme', ...(joined ? ['globex'] : [])),
      }),
      'pending-membership': ({ scope }) => { cardsRead++; return Response.json({ universeGalaxyStarId: scope, email: ROBIN, invited: true, accepted: false, nickname: 'Robin' }); },
      'accept-membership': async () => { await answered; joined = true; return Response.json({}); },
    });
    await closeWhileAccepting('globex');
    button('globex').click(); // it still says Invitation
    await settled();
    expect([cardsRead, at('consent-dialog')], 'a press before the answer opens nothing').toEqual([1, null]);
    answer();
    await vi.waitFor(() => expect(button('globex').textContent, 'the row says they joined').not.toContain('Invitation'));
    await settled();
    expect(probed, 'it is on its way nowhere').toEqual([]);
  });

  it('keeps the list when an Accept whose card was closed is refused', async () => {
    let refuse!: () => void;
    const refused = new Promise<void>((resolve) => { refuse = resolve; });
    let answered = false;
    const { button, at, closeWhileAccepting, settled } = await home({
      'home-summary': () => Response.json({ groups: [], pending: [{ scope: 'globex', email: ROBIN, invited: true }, { scope: 'initech', email: ROBIN, invited: true }], held: [] }),
      'pending-membership': ({ scope }) => Response.json({ universeGalaxyStarId: scope, email: ROBIN, invited: true, accepted: false, nickname: 'Robin' }),
      'accept-membership': async () => { await refused; answered = true; return Response.json({ error_description: 'It was withdrawn.' }, { status: 409 }); },
    });
    await closeWhileAccepting('globex');
    refuse();
    await vi.waitFor(() => expect(answered).toBe(true));
    await settled();
    expect(button('globex')?.textContent, 'the list, and its row as it was').toContain('Invitation');
    // And the next press opens a card again.
    button('initech').click();
    await vi.waitFor(() => expect(at('consent')?.textContent).toContain('initech'));
  });

  it('opens the invitation pressed last, however late the other answers', async () => {
    const answers: Record<string, () => void> = {};
    const { button, at, settled } = await home({
      'home-summary': () => Response.json({ groups: [], pending: [{ scope: 'globex', email: ROBIN, invited: true }, { scope: 'initech', email: ROBIN, invited: true }], held: [] }),
      'pending-membership': async ({ scope }) => {
        await new Promise<void>((resolve) => { answers[scope!] = resolve; });
        return Response.json({ universeGalaxyStarId: scope, email: ROBIN, invited: true, accepted: false, nickname: 'Robin' });
      },
    });
    button('globex').click();
    button('initech').click();
    await vi.waitFor(() => expect(Object.keys(answers)).toEqual(['globex', 'initech']));
    answers.initech!();
    await vi.waitFor(() => expect(at('consent')?.textContent).toContain('initech'));
    answers.globex!();
    await settled();
    await settled();
    expect(at('consent')!.textContent, 'the card still names the one pressed last').toContain('initech');
  });
});

describe('LoginScreen.vue, for someone whose membership waits above the page that sent them', () => {
  it.each([
    ["an app's Studio", 'https://crm.acme.lumenize.dev/', 'acme.crm'],
    ["a persona's page", 'https://manny--dev.crm.acme.lumenize.dev/', 'acme.crm.dev'],
  ])('sent by %s, it offers the account\'s membership, accepts that one, and goes back', async (_what, page, scope) => {
    const asked: Record<string, unknown>[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = new URL(String(input), location.href);
      if (url.hostname.endsWith('lumenize.dev') && !url.hostname.startsWith('platform.')) return new Response();
      const route = url.pathname.split('/').at(-1)!;
      asked.push({ [route]: JSON.parse(String(init!.body)).scope });
      return Response.json(route === 'pending-membership'
        ? { universeGalaxyStarId: 'acme', email: 'robin@example.com', invited: true, accepted: false, nickname: 'Robin' } : { accepted: true });
    });
    const here = location.href;
    openAt(`?return_to=${encodeURIComponent(page)}`);
    const { host } = mountAsApp(LoginScreen);
    openAt(here);
    const at = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    await vi.waitFor(() => expect(at('consent-invitation')?.textContent ?? 'no invitation').toContain('acme'));
    expect(at('login-screen'), 'the form would send them round again').toBeNull();
    at('consent-checkbox')!.click();
    await nextTick();
    at('consent-accept')!.click();
    const went: string[] = [];
    await vi.waitFor(() => { went.push(...takeMoves()); expect(went).toEqual([page]); }, { timeout: 5_000 });
    expect(asked).toEqual([{ 'pending-membership': scope }, { 'accept-membership': 'acme' }]);
  });
});

describe('LoginScreen.vue, for someone signed in who has no access to the page that sent them', () => {
  /** The login page, sent there by an app's page, where the server answers `status` and `body`. */
  async function sentBy(status: number, body: object) {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(body, { status }));
    const here = location.href;
    openAt(`?return_to=${encodeURIComponent('https://crm.acme.lumenize.dev/')}`);
    const { host } = mountAsApp(LoginScreen);
    openAt(here);
    await new Promise((resolve) => setTimeout(resolve, 50)); // the answer has been drawn
    return (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  }

  it('says so, as each email signed in, in place of the form that would send them round again', async () => {
    const at = await sentBy(403, { error: 'no_access', error_description: 'No.', emails: ['robin@example.com', 'dana@example.com'] });
    expect(at('login-screen')).toBeNull();
    expect(at('no-access')!.textContent!.replace(/\s+/g, ' ').trim()).toBe(
      `You don't have access to ${new URL(scopeUrl('acme.crm')).host} as robin@example.com or dana@example.com. Ask whoever sent you the link to invite you.`);
    expect(at('login-to-home')!.getAttribute('href')).toBe(platformUrl('home'));
    at('login-another-email')!.click(); // they may have been invited at another email
    await nextTick();
    expect(at('login-no-access')).toBeNull();
    expect(at('login-screen')).not.toBeNull();
  });

  it('shows the form to anyone else a fresh login may help', async () => {
    const at = await sentBy(401, { error: 'invalid_token', error_description: 'Sign in again to open that' });
    expect(at('login-no-access')).toBeNull();
    expect(at('login-screen')).not.toBeNull();
  });
});

/** The page `/setup/crm` for the founder, over a store in which neither scope has a name. Vapor calls
 *  a prop that is a function to get its value, so each function here is handed over by one. */
function waitingPage(save: (name: string, scope: string | undefined) => Promise<void>, changeAbout: () => Promise<void> = async () => {}) {
  const entry = () => reactive({ value: {}, meta: { validFrom: '2026-12-28T00:00:00.000Z' } });
  const node = (about: object) => ({ _About: { [ABOUT_ID]: about } });
  const app = node(entry());
  const { host } = mountAsApp(SetupPage, {
    props: {
      account: 'acme', app: 'crm', apps: [{ scope: 'acme.crm' }], dominion: true, formOpen: false,
      store: { resources: node(entry()), at: () => app },
      upload: () => async () => '', saveProfile: () => async () => {},
      heldName: () => async (scope?: string) => (scope ? 'Customer Records' : 'Northwind Traders'),
      changeAbout: () => changeAbout,
      saveAbout: () => ({ name }: { name: string }, _validFrom: string, scope?: string) => save(name, scope),
    },
  });
  return (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
}

describe('SetupPage.vue, with the names typed at signup', () => {
  beforeEach(() => { vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response()); });

  it('saves each name at its own scope, offers neither, and leaves once both are saved', async () => {
    const saved: unknown[] = [];
    let land!: () => void;
    const account = new Promise<void>((resolve) => { land = resolve; });
    const shown = waitingPage(async (name, scope) => { saved.push([scope, name]); if (scope === undefined) await account; });
    // The host has answered, so only the unsaved name keeps the page.
    await vi.waitFor(() => expect(shown('setup-ready')?.checkVisibility()).toBe(true), { timeout: 10_000 });
    expect(saved).toEqual([['acme.crm', 'Customer Records'], [undefined, 'Northwind Traders']]);
    expect([shown('setup-app-name'), shown('setup-account-name')], 'neither part asks for the name').toEqual([null, null]);
    expect(shown('setup-app-description'), 'the parts are drawn').not.toBeNull();
    expect(takeMoves(), 'it stays while a name is unsaved').toEqual([]);
    land();
    await vi.waitFor(() => expect(takeMoves(), 'and leaves by itself once it is').toEqual([scopeUrl('acme.crm')]));
  });

  it('says at the top that a name was not saved, keeps it, stays, and tries again when pressed', async () => {
    let fails = true;
    const shown = waitingPage(async (_name, scope) => { if (scope && fails) throw new Error('no connection'); });
    await vi.waitFor(() => expect(shown('setup-held-app-error')?.checkVisibility()).toBe(true), { timeout: 10_000 });
    expect(shown('setup-held-app-error')!.textContent!.replace(/\s+/g, ' ')).toContain("Could not save “Customer Records” as your app's name: no connection");
    expect(shown('setup-held-account-error'), 'the other one was saved').toBeNull();
    await vi.waitFor(() => expect(shown('setup-save-and-open'), 'it offers to save and open').not.toBeNull(), { timeout: 10_000 });
    expect(takeMoves(), 'Studio does not open by itself').toEqual([]);
    fails = false;
    shown('setup-held-app-retry')!.click();
    await vi.waitFor(() => expect(takeMoves()).toEqual([scopeUrl('acme.crm')]));
  });

  it('saves a name that failed when told to save and open', async () => {
    let fails = true; let tries = 0;
    const shown = waitingPage(async (_name, scope) => { if (!scope) return; tries++; if (fails) throw new Error('no connection'); });
    await vi.waitFor(() => expect(shown('setup-save-and-open')).not.toBeNull(), { timeout: 10_000 });
    shown('setup-save-and-open')!.click();
    await new Promise((resolve) => setTimeout(resolve)); // everything the press started has settled
    expect({ tries, disabled: shown('setup-open')!.hasAttribute('disabled') }).toEqual({ tries: 2, disabled: false });
    expect(takeMoves(), 'still not saved, so it stays').toEqual([]);
    fails = false;
    shown('setup-save-and-open')!.click();
    await vi.waitFor(() => expect(takeMoves()).toEqual([scopeUrl('acme.crm')]));
  });

  it('keeps what is typed in one part while "Save and open Studio" saves another', async () => {
    // The host misses once, so there is a wait to type in.
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async () => { throw new TypeError('Failed to fetch'); });
    let stored!: () => void;
    let saves = 0;
    const shown = waitingPage(async () => {}, () => { saves++; return new Promise<void>((resolve) => { stored = resolve; }); });
    const type = (id: string, text: string) => {
      const field = shown(id) as HTMLTextAreaElement;
      field.value = text;
      field.dispatchEvent(new InputEvent('input', { bubbles: true }));
    };
    await vi.waitFor(() => expect(shown('setup-app-description')).not.toBeNull(), { timeout: 10_000 });
    type('setup-app-description', 'Who we sell to');
    await vi.waitFor(() => expect(shown('setup-save-and-open')).not.toBeNull(), { timeout: 10_000 });
    shown('setup-save-and-open')!.click();
    await vi.waitFor(() => expect(saves, 'the description is on its way').toBe(1));
    type('setup-account-description', 'A trading company');
    stored();
    await vi.waitFor(() => expect(shown('setup-app')!.textContent, 'it was stored').toContain('Saved'));
    await vi.waitFor(() => expect(shown('setup-save-and-open')!.hasAttribute('disabled'), 'and what came after is offered to save').toBe(false));
    expect(takeMoves(), 'the page stays').toEqual([]);
    shown('setup-save-and-open')!.click();
    await vi.waitFor(() => expect(saves).toBe(2));
    stored();
    await vi.waitFor(() => expect(takeMoves(), 'and leaves once that is saved too').toEqual([scopeUrl('acme.crm')]));
  });
});
