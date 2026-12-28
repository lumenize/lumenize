<script setup lang="ts">
/**
 * The form that founds an account and its first app. It asks for everything they need at once: a
 * nickname, and a name and an address for each. Submitting it is the acceptance, so nothing asks the
 * person to confirm it again, and it takes them to the page their app is waited for on.
 *
 * **It shows whose account it will be, and sends that email with the form.** The proof is the
 * browser's signup ticket, a cookie this page cannot read, so it asks the server whose it is. A link
 * opened in another tab can change the ticket, and the server then refuses the form instead of
 * founding this one's account for the other email.
 *
 * **A refusal leaves everything typed as it was.** It shows beside the field it is about, and else
 * above the button. The server words every refusal and names the field.
 */
import { computed, nextTick, onMounted, reactive, ref, useTemplateRef } from 'vue';
import { leaveTo, platformUrl, scopeUrl } from '../view-state';
import { WORDS } from '../words';
import DataUseNotice from '../DataUseNotice.vue';
import NameAndAddress from '../NameAndAddress.vue';
import { post, UNREACHABLE } from './post';

const form = reactive({ nickname: '', accountName: '', slug: '', appName: '', appSlug: '' });
type Field = keyof typeof form;

/** An answer that is not a yes. `field` is what it is about, where it is about one. `email` is the
 *  ticket's own, where the form showed another, and `account` is one this person already has. */
interface Refusal { error?: string; error_description?: string; field?: Field; email?: string; account?: string }
const refusal = ref<Refusal>();
const words = computed(() => refusal.value?.error_description ?? 'Something went wrong. Try again.');
/** What is wrong with `field`, if that is what the last refusal is about. */
const wrong = (field: Field) => (refusal.value?.field === field ? words.value : undefined);

/** Whose ticket this is, once the server has said. */
const email = ref('');
const reading = ref(true);
/**
 * What the page shows:
 *  - `reading`: the server has not said whose ticket the browser holds.
 *  - `no-ticket`: it holds none that works, so the person needs a new link.
 *  - `unread`: the question met no answer, so the person can ask again.
 *  - `form`: it is `email`'s. A refusal of the form itself shows in it.
 */
const view = computed<'reading' | 'no-ticket' | 'unread' | 'form'>(() => {
  if (reading.value) return 'reading';
  if (email.value) return 'form';
  return refusal.value?.error === 'invalid_ticket' ? 'no-ticket' : 'unread';
});

/** The answer to `asked`, or the refusal it met. */
async function answerTo<T>(asked: Promise<Response>): Promise<{ answer?: T; refused?: Refusal }> {
  try {
    const resp = await asked;
    if (resp.ok) return { answer: await resp.json() as T };
    return { refused: await resp.json().catch(() => ({})) as Refusal };
  } catch {
    return { refused: { error_description: UNREACHABLE } };
  }
}

async function readTicket() {
  reading.value = true;
  const { answer, refused } = await answerTo<{ email: string; nickname?: string }>(post('/auth/signup-ticket/read'));
  if (answer) {
    email.value = answer.email;
    form.nickname ||= answer.nickname ?? '';
  }
  refusal.value = refused;
  reading.value = false;
}
onMounted(readTicket);

const busy = ref(false);
const card = useTemplateRef<HTMLElement>('card');
async function submit() {
  if (busy.value) return;
  busy.value = true;
  refusal.value = undefined;
  const { answer, refused } = await answerTo<{ account: string; app: string }>(post('/auth/signup', { email: email.value, ...form }));
  // Still busy, since the page is on its way out.
  if (answer) return leaveTo(scopeUrl(answer.account, { page: 'setup', app: answer.app }));
  busy.value = false;
  refusal.value = refused;
  await nextTick();
  // The button is at the end of a long form, and what it says is wrong may be above the window.
  card.value?.querySelector('[role="alert"]')?.scrollIntoView({ block: 'center' });
}

/** Found the account for the email whose link was opened last, with everything typed so far. */
function continueAs(other: string) {
  email.value = other;
  refusal.value = undefined;
}
</script>

<template>
  <div ref="card" class="card bg-base-200 w-full max-w-md mx-auto" data-testid="signup-screen">
    <div class="card-body">
      <h1 class="card-title">Create your account</h1>

      <div v-if="view === 'reading'" class="flex justify-center p-8" aria-busy="true"><span class="loading loading-spinner loading-md"></span></div>

      <div v-else-if="view === 'no-ticket'" class="space-y-3" data-testid="signup-no-ticket">
        <p>{{ words }}</p>
        <a class="btn btn-primary w-full" :href="platformUrl('login')">Sign in</a>
      </div>

      <div v-else-if="view === 'unread'" class="space-y-3" data-testid="signup-unread">
        <p class="text-error" role="alert">{{ words }}</p>
        <button type="button" class="btn btn-primary w-full" @click="readTicket">Try again</button>
      </div>

      <form v-else class="space-y-6" @submit.prevent="submit">
        <p class="text-base-content/70">For <span class="font-medium" data-testid="signup-email">{{ email }}</span></p>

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
          <p class="text-error text-sm" role="alert">{{ words }}</p>
          <a v-if="refusal.error === 'invalid_ticket'" class="btn btn-sm" :href="platformUrl('login')" data-testid="signup-to-login">Sign in</a>
          <div v-if="refusal.email" class="flex flex-wrap gap-2">
            <button type="button" class="btn btn-sm" data-testid="signup-continue-as" @click="continueAs(refusal.email)">Continue as {{ refusal.email }}</button>
            <a class="btn btn-sm" :href="platformUrl('login')" data-testid="signup-new-link">Get a new link for {{ email }}</a>
          </div>
        </div>

        <button class="btn btn-primary w-full" type="submit" :disabled="busy" data-testid="signup-submit">
          {{ busy ? 'Creating…' : 'Create account' }}
        </button>
      </form>
    </div>
  </div>
</template>
