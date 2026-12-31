<script setup lang="ts">
/**
 * Where a person signs up: the pitch and a field for their email, and then, once something has proved
 * an email, the form that founds an account and its first app. The form asks for everything they need
 * at once: a nickname, and a name and an address for each. Submitting it is the acceptance, so nothing
 * asks the person to confirm it again, and it takes them to the page their app is waited for on.
 *
 * **It always shows whose account it will be, and sends that email with the form.** The proof is the
 * browser's signup ticket, a cookie this page cannot read, so it asks the server whose it is. A link
 * opened in another tab can change the ticket, and the server then refuses the form instead of
 * founding this one's account for the other email. `signup-logic.ts` decides what the page asks and
 * what it then shows.
 *
 * **Someone who came for an app they have no access to is told that first.** They signed in from its
 * page and had nothing to sign in to, so they arrive at this form, which is not what they asked for.
 *
 * **A refusal leaves everything typed as it was.** It shows beside the field it is about, and else
 * above the button. The server words every refusal and names the field.
 */
import { computed, nextTick, onMounted, reactive, ref, useTemplateRef } from 'vue';
import { leaveTo, pageQuery, platformUrl, scopeAt, scopeUrl, takeToken } from '../view-state';
import { WORDS } from '../words';
import DataUseNotice from '../DataUseNotice.vue';
import NameAndAddress from '../NameAndAddress.vue';
import AccountLinks from './AccountLinks.vue';
import NoAccess from './NoAccess.vue';
import { answerTo, type Refusal } from './post';
import { signupStep, type SignupAnswers, type SignupTicket } from './signup-logic';

/** The scope of the page this person was after and cannot open, if that is what brought them here. */
const cameFor = scopeAt(pageQuery('signup', 'no_access_to'));

const known = reactive<SignupAnswers>({ token: takeToken('signup') });
const step = computed(() => signupStep(known));
/** Whose account the form founds, once the page shows the form. */
const ticket = computed(() => ('ticket' in step.value ? step.value.ticket : undefined));
/** The page with no proof of an email, once the page shows it. */
const asking = computed(() => ('signedIn' in step.value ? step.value : undefined));
/** Nobody here has an account yet, so the page says what Lumenize is for. */
const isNew = computed(() => asking.value !== undefined || ticket.value?.accounts.length === 0);

const form = reactive({ nickname: '', accountName: '', slug: '', appName: '', appSlug: '' });
type Field = keyof typeof form;

/** `field` is what the refusal is about, where it is about one. `email` is the ticket's own, where the
 *  form showed another, and `account` is one this person already has. */
interface SignupRefusal extends Refusal { field?: Field; email?: string; account?: string }
const refusal = ref<SignupRefusal>();
/** What is wrong with `field`, if that is what the last refusal is about. */
const wrong = (field: Field) => (refusal.value?.field === field ? refusal.value.error_description : undefined);
/** Whether a refusal answers the question, where a server error or too many requests only puts it off. */
const isNo = ({ status = 500 }: Refusal) => status < 500 && status !== 429;

/** The nickname the page filled in itself. It belongs to the person it was filled in for, and one typed
 *  over it stays. */
let filledIn = '';
/** Show the form for the person `ticket` belongs to. */
function take(ticket: SignupTicket) {
  if (form.nickname === filledIn) form.nickname = filledIn = ticket.nickname ?? '';
  Object.assign(known, { token: undefined, dead: undefined, ticket } satisfies SignupAnswers);
}

/** Ask whatever `signupStep` says to, until it says what to show. A question the server put off shows
 *  as its refusal, to try again. */
async function ask() {
  refusal.value = undefined;
  for (let next = step.value; 'ask' in next; next = step.value) {
    const { ask: route, ...body } = next;
    const { answer, refused } = await answerTo<unknown>(route, body);
    if (refused && !isNo(refused)) { refusal.value = refused; return; }
    if (route === '/auth/home-summary') known.home = (answer as SignupAnswers['home']) ?? { held: [], pending: [] };
    else if (answer) take({ ...answer as SignupTicket, link: known.token });
    else if (route === '/auth/signup-ticket/from-link') Object.assign(known, { token: undefined, dead: true, ticket: null } satisfies SignupAnswers);
    else if (route === '/auth/signup-ticket/read') known.ticket = null;
    else known.asksForEmail = true;
  }
}
onMounted(ask);

const busy = ref(false);
/** Whom a link was just sent to. */
const sentTo = ref<string>();
/** Ask the server for what a button stands for. A refusal shows on the page, and answers `undefined`. */
async function press<T = void>(path: string, body?: object): Promise<{ answer: T } | undefined> {
  busy.value = true;
  refusal.value = sentTo.value = undefined;
  const said = await answerTo<T>(path, body);
  busy.value = false;
  if (!said.refused) return said;
  refusal.value = said.refused;
}

/** Sign up with an email that is signed in here. */
async function continueWith(scope: string) {
  const yes = await press<SignupTicket>('/auth/signup-ticket/from-session', { scope });
  if (yes) take(yes.answer);
}

/** Back to the email field. Nobody is logged out, and everything typed stays for the next form. */
async function useAnotherEmail() {
  if (!await press('/auth/signup-ticket/drop')) return;
  Object.assign(known, { ticket: null, asksForEmail: true } satisfies SignupAnswers);
  void ask();
}

/** Show the form for whoever's link was opened last, with everything typed so far. */
function continueAsOther() {
  known.ticket = undefined;
  void ask();
}

const email = ref('');
async function sendLink(to: string) {
  if (await press('/auth/email-signup-link', { email: to })) sentTo.value = to;
}

const card = useTemplateRef<HTMLElement>('card');
async function submit() {
  if (busy.value || !ticket.value) return;
  const yes = await press<{ account: string; app: string }>('/auth/signup', { email: ticket.value.email, ...form });
  if (yes) {
    busy.value = true; // the page is on its way out
    leaveTo(scopeUrl(yes.answer.account, { page: 'setup', app: yes.answer.app }));
    return;
  }
  await nextTick();
  // The button is at the end of a long form, and what it says is wrong may be above the window.
  card.value?.querySelector('[role="alert"]')?.scrollIntoView({ block: 'center' });
}
</script>

<template>
  <div ref="card" class="card bg-base-200 w-full max-w-md mx-auto" data-testid="signup-screen">
    <div class="card-body">
      <div v-if="'ask' in step && refusal" class="space-y-3" data-testid="signup-unread">
        <p class="text-error" role="alert">{{ refusal.error_description }}</p>
        <button type="button" class="btn btn-primary w-full" @click="ask">Try again</button>
      </div>

      <div v-else-if="'ask' in step" class="flex justify-center p-8" aria-busy="true"><span class="loading loading-spinner loading-md"></span></div>

      <template v-else>
        <div v-if="cameFor && ticket" class="alert alert-warning text-left text-sm mb-2" data-testid="signup-no-access"><NoAccess :scope="cameFor" :emails="[ticket.email]" /></div>
        <h1 class="card-title" data-testid="signup-heading">{{ isNew ? 'Build the app you wish existed' : 'Create a new account' }}</h1>
        <p v-if="isNew" data-testid="signup-pitch">
          You just need a good idea. No coding or tech experience required. Describe what you want, and Lumenize builds it with you, with security built in.
        </p>
      </template>

      <template v-if="asking">
        <div v-if="sentTo" class="space-y-2" data-testid="signup-sent">
          <p>Check your email — we sent a link to <span class="font-medium">{{ sentTo }}</span>.</p>
          <p class="text-base-content/70 text-sm">The link works for about half an hour.</p>
          <button type="button" class="link text-sm" @click="sentTo = undefined">Use a different email</button>
        </div>

        <form v-else class="space-y-3" @submit.prevent="sendLink(email.trim())">
          <p v-if="asking.dead" class="text-error" role="alert" data-testid="signup-dead-link">
            This link no longer works.
            <template v-if="asking.accounts.length">You already have <AccountLinks :accounts="asking.accounts" />.</template>
            <template v-else-if="!asking.signedIn.length">If you already signed up, <a class="link" :href="platformUrl('login')">sign in</a>.</template>
          </p>

          <div v-if="asking.signedIn.length" class="space-y-2">
            <p class="text-sm">You're signed in here. Sign up with that email, or with another.</p>
            <button v-for="one in asking.signedIn" :key="one.email" type="button" class="btn w-full" :disabled="busy"
              data-testid="signup-signed-in" :data-email="one.email" @click="continueWith(one.scope)">Continue as {{ one.email }}</button>
          </div>

          <fieldset class="fieldset">
            <legend class="fieldset-legend">Email</legend>
            <input v-model="email" type="email" required autocomplete="email" class="input w-full" placeholder="you@example.com" :disabled="busy" />
            <p class="label">Use an email you own.</p>
          </fieldset>
          <p v-if="refusal" class="text-error text-sm" role="alert">{{ refusal.error_description }}</p>
          <button class="btn btn-primary w-full" type="submit" :disabled="busy">{{ busy ? 'Sending…' : 'Email me a link' }}</button>
          <p class="text-sm text-center">Already signed up? <a class="link" :href="platformUrl('login')" data-testid="signup-to-login">Sign in</a></p>
        </form>
      </template>

      <form v-else-if="ticket" class="space-y-6" @submit.prevent="submit">
        <div>
          <p class="text-base-content/70">For <span class="font-medium" data-testid="signup-email">{{ ticket.email }}</span></p>
          <div class="flex flex-wrap gap-x-4 text-sm">
            <button type="button" class="link" :disabled="busy" data-testid="signup-another-email" @click="useAnotherEmail">Use a different email</button>
            <a v-if="ticket.link" class="link" :href="platformUrl('report', { token: ticket.link })" data-testid="signup-report">I didn't ask for this</a>
          </div>
          <p v-if="ticket.accounts.length" class="pt-2" data-testid="signup-has-account">
            You already have <AccountLinks :accounts="ticket.accounts" />.
          </p>
        </div>

        <section>
          <h2 class="font-bold">You</h2>
          <fieldset class="fieldset">
            <legend class="fieldset-legend">Nickname</legend>
            <input v-model="form.nickname" type="text" required autofocus autocomplete="nickname" class="input w-full"
              placeholder="Robin" :disabled="busy" data-testid="signup-nickname" />
            <p v-if="wrong('nickname')" class="text-sm text-error" role="alert" data-testid="signup-nickname-error">{{ wrong('nickname') }}</p>
          </fieldset>
        </section>

        <section>
          <h2 class="font-bold">Your account</h2>
          <p class="text-sm">{{ WORDS.account.explained }}</p>
          <NameAndAddress v-model:name="form.accountName" v-model:slug="form.slug" :example="{ name: 'Northwind Traders', slug: 'northwind-traders' }"
            :name-error="wrong('accountName')" :slug-error="wrong('slug')" required :disabled="busy" test-id="signup-account">
            <a v-if="refusal?.account" class="link text-sm" :href="scopeUrl(refusal.account)" data-testid="signup-to-account">Go to your account</a>
          </NameAndAddress>
        </section>

        <section>
          <h2 class="font-bold">Your first app</h2>
          <p class="text-sm">{{ WORDS.app.explained }}</p>
          <NameAndAddress v-model:name="form.appName" v-model:slug="form.appSlug" :account="form.slug.trim() || 'northwind-traders'"
            :example="{ name: 'Customer Records', slug: 'customer-records' }"
            :name-error="wrong('appName')" :slug-error="wrong('appSlug')" required :disabled="busy" test-id="signup-app" />
          <p class="text-sm opacity-70 pt-2" data-testid="signup-tenant">Your customers don't need an account like this one. {{ WORDS.tenant.explained }}</p>
        </section>

        <DataUseNotice />

        <div v-if="refusal && !refusal.field" class="space-y-2" data-testid="signup-refusal">
          <p class="text-error text-sm" role="alert">{{ refusal.error_description }}</p>
          <div v-if="refusal.email || refusal.error === 'invalid_ticket'" class="flex flex-wrap gap-2">
            <button v-if="refusal.email" type="button" class="btn btn-sm" data-testid="signup-continue-as" @click="continueAsOther">Continue as {{ refusal.email }}</button>
            <a v-else class="btn btn-sm" :href="platformUrl('login')" data-testid="signup-check-by-signing-in">Sign in</a>
            <button type="button" class="btn btn-sm" data-testid="signup-new-link" @click="sendLink(ticket.email)">Get a new link for {{ ticket.email }}</button>
          </div>
        </div>
        <p v-if="sentTo" role="status" data-testid="signup-sent-again">
          We sent a link to <span class="font-medium">{{ sentTo }}</span>. Open it in this browser, then press Create account here.
        </p>

        <button class="btn btn-primary w-full" type="submit" :disabled="busy" data-testid="signup-submit">
          {{ busy ? 'Creating…' : 'Create account' }}
        </button>
      </form>
    </div>
  </div>
</template>
