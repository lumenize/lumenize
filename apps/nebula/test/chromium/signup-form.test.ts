/**
 * What the signup page draws for each answer the server can give (`SignupScreen.vue`), and what the
 * waiting page draws when a name typed there could not be saved (`SetupPage.vue`).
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
import { mountAsApp, unmountAll } from './mount-as-app';
import { takeMoves } from './page-moves';

// `view-state` reads the deployment's origin from the page's meta as it loads.
const meta = document.createElement('meta');
meta.name = LUMENIZE_ORIGIN_META;
meta.content = 'https://lumenize.dev';
document.head.appendChild(meta);
const { default: SignupScreen } = await import('../../../nebula-studio-ui/src/auth/SignupScreen.vue');
const { default: SetupPage } = await import('../../../nebula-studio-ui/src/SetupPage.vue');
const { platformUrl, scopeUrl } = await import('../../../nebula-studio-ui/src/view-state');

afterEach(() => {
  unmountAll();
  vi.restoreAllMocks();
});

type Answer = { status: number; body: object } | 'unreachable';
const OK_READ: Answer = { status: 200, body: { email: 'robin@example.com', nickname: 'Robin' } };

/** The signup page over a server that answers `read` and then `signup`, and what each was sent. */
async function signupPage({ read = OK_READ, signup }: { read?: Answer; signup?: () => Answer }) {
  const sent: Record<string, unknown>[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const answer = String(input).endsWith('/auth/signup') ? signup!() : read;
    if (String(input).endsWith('/auth/signup')) sent.push(JSON.parse(String(init?.body)));
    if (answer === 'unreachable') throw new TypeError('Failed to fetch');
    return Response.json(answer.body, { status: answer.status });
  });
  const { host } = mountAsApp(SignupScreen);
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
  return { host, at, type, typed, press, sent };
}

/** The page with all of it filled in, both addresses made from their names. */
async function filled(signup: () => Answer) {
  const page = await signupPage({ signup });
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

  it('asks for nothing it can send without: every field is required', async () => {
    const page = await signupPage({ signup: () => OK_READ });
    expect([...page.host.querySelectorAll('input')].map((i) => [i.dataset.testid, i.required])).toEqual([
      ['signup-nickname', true], ['signup-account-name', true], ['signup-account-slug', true], ['signup-app-name', true], ['signup-app-slug', true],
    ]);
  });

  it('explains the account, the app and a tenant', async () => {
    const page = await signupPage({});
    const text = page.host.textContent!.replace(/\s+/g, ' ');
    expect(text).toContain("Your account holds everything you build. Name it after your business or team, or after yourself if it's just you.");
    expect(text).toContain('An app is one thing you build. You can add more later.');
    expect(text).toContain("Your customers don't need an account like this one. A tenant is one customer, team or household that uses your app. Each has its own private data.");
    expect(page.at('data-use-notice'), 'the data-use notice').not.toBeNull();
  });

  const EXPIRED = 'Your account may already exist. Sign in to check, or ask for a new link.';
  const OTHER = "This page was for robin@example.com, and you've since opened a link for another email.";
  const UNUSABLE = 'An address has up to 30 lowercase letters, numbers and single hyphens, and starts and ends with a letter or number.';
  const CAP = 'You already own as many apps as one person may.';

  it.each<{ refusal: string; status: number; words: string; more?: object; beside: string; offers?: Record<string, string> }>([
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
      offers: { 'signup-new-link': platformUrl('login') } },
    { refusal: 'invalid_ticket', status: 403, words: EXPIRED, beside: 'signup-refusal', offers: { 'signup-to-login': platformUrl('login') } },
    { refusal: 'galaxy_cap', status: 403, words: CAP, beside: 'signup-refusal' },
  ])('$refusal: "$words" shows at $beside, with everything typed kept', async ({ refusal, status, words, more, beside, offers = {} }) => {
    const page = await filled(() => ({ status, body: { error: refusal, error_description: words, ...more } }));
    const typed = page.typed();
    await page.press();
    await vi.waitFor(() => expect(page.at<HTMLElement>(beside)?.textContent, 'the words, where they belong').toContain(words));
    expect(page.at<HTMLElement>(beside)!.checkVisibility(), 'they are drawn, not only attached').toBe(true);
    expect(page.host.querySelectorAll('[role="alert"]').length, 'they show once').toBe(1);
    expect(page.typed(), 'nothing typed is lost').toEqual(typed);
    expect(Object.fromEntries([...page.host.querySelectorAll('a')].map((a) => [a.dataset.testid, a.href])), 'what it offers').toEqual(offers);
    expect(page.at<HTMLButtonElement>('signup-submit')!.disabled, 'and it can be sent again').toBe(false);
  });

  it("goes on as the email whose link was opened last, with everything typed kept", async () => {
    let answer: Answer = { status: 409, body: { error: 'wrong_email', error_description: OTHER, email: 'sam@example.com' } };
    const page = await filled(() => answer);
    const typed = page.typed();
    await page.press();
    await vi.waitFor(() => expect(page.at('signup-continue-as')?.textContent).toBe('Continue as sam@example.com'));
    page.at('signup-continue-as')!.click();
    await nextTick();
    expect({ email: page.at('signup-email')!.textContent, typed: page.typed(), refusal: page.at('signup-refusal') })
      .toEqual({ email: 'sam@example.com', typed, refusal: null });
    answer = { status: 200, body: { account: 'northwind-traders', app: 'crm' } };
    await page.press();
    expect(page.sent.map((s) => s.email), 'the form sends the email it shows').toEqual(['robin@example.com', 'sam@example.com']);
    await vi.waitFor(() => expect(takeMoves().length).toBe(1));
  });

  it('says so and keeps the form when the server cannot be reached', async () => {
    const page = await filled(() => 'unreachable');
    const typed = page.typed();
    await page.press();
    await vi.waitFor(() => expect(page.at('signup-refusal')?.textContent).toContain('Could not reach the server. Try again.'));
    expect(page.typed()).toEqual(typed);
  });

  it('says what to do in place of the form when the browser holds no working ticket', async () => {
    const page = await signupPage({ read: { status: 401, body: { error: 'invalid_ticket', error_description: EXPIRED } } });
    expect(page.at('signup-no-ticket')!.textContent).toContain(EXPIRED);
    expect(page.at('signup-no-ticket')!.querySelector('a')!.href).toBe(platformUrl('login'));
    expect(page.host.querySelector('form')).toBeNull();
  });

  it('asks again whose ticket it is, when the first question could not be answered', async () => {
    const page = await signupPage({ read: 'unreachable' });
    expect(page.at('signup-unread')!.textContent).toContain('Could not reach the server. Try again.');
    expect(page.host.querySelector('form'), 'no form for nobody').toBeNull();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ email: 'robin@example.com' }));
    page.at('signup-unread')!.querySelector('button')!.click();
    await vi.waitFor(() => expect(page.at('signup-email')?.textContent).toBe('robin@example.com'));
  });
});

/** The page `/setup/crm` for the founder, over a store in which neither scope has a name. Vapor calls
 *  a prop that is a function to get its value, so each function here is handed over by one. */
function waitingPage(save: (name: string, scope: string | undefined) => Promise<void>) {
  const entry = () => reactive({ value: {}, meta: { validFrom: '2026-12-28T00:00:00.000Z' } });
  const node = (about: object) => ({ _About: { [ABOUT_ID]: about } });
  const app = node(entry());
  const { host } = mountAsApp(SetupPage, {
    props: {
      account: 'acme', app: 'crm', apps: [{ scope: 'acme.crm' }], dominion: true, formOpen: false,
      store: { resources: node(entry()), at: () => app },
      upload: () => async () => '', saveProfile: () => async () => {},
      heldName: () => async (scope?: string) => (scope ? 'Customer Records' : 'Northwind Traders'),
      changeAbout: () => async () => {},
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
});
