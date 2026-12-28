<script setup lang="ts">
/**
 * The page every emailed link opens, `/auth/magic-link?token=…` on the platform host.
 *
 * Loading it changes nothing: it reads the link through `POST /auth/magic-link/lookup`, which writes
 * no state, and drops the token from the address bar at once. Only this page's own `POST` consumes
 * the link — so a mail scanner fetching it, an `<img>` loading it, or a redirector sending the tab
 * here signs nobody in. For a link that opens a pending membership, an invite or a Star's claim, the page is
 * that membership's consent screen and its Accept signs in and accepts in one click; a plain login
 * link shows "Continue as {address}". Either way the answer names where to go next, and the page
 * goes there once that host answers (`HostWait`). An invite to an app may name a host whose
 * certificate is still being issued, so the count-up runs here meanwhile; a claim's Star is on a host
 * whose app has its certificate already. An Accept whose app has nothing to show leads Home instead.
 */
import { computed, onMounted, ref } from 'vue';
import { leaveTo, platformUrl, takeToken } from '../view-state';
import { afterAccepting } from './ask-app';
import type { AcceptedAs, Consent } from './consent';
import ConsentCard from './ConsentCard.vue';
import HostWait from '../HostWait.vue';
import { drain, post, UNREACHABLE } from './post';

interface Lookup extends Pick<Consent, 'email' | 'nickname' | 'name'> {
  spent: boolean;
  pending?: Pick<Consent, 'scope' | 'invited' | 'invitedByName'>;
}

const token = takeToken('magicLink') ?? '';
const lookup = ref<Lookup | undefined>();
/** The membership this link opens, for its consent card. */
const consent = computed<Consent | undefined>(() => {
  if (!lookup.value?.pending) return undefined;
  const { email, nickname, name, pending } = lookup.value;
  return { ...pending, email, nickname, name };
});
const loading = ref(true);
const busy = ref(false);
const error = ref('');
const invalid = ref(false);
/** Where the answer sent this page, entered once its host answers. */
const waitingFor = ref<string | undefined>();

/** The page's one consuming request: Continue, or Accept with the names the consent screen took. */
async function consume(names: Partial<AcceptedAs> = {}) {
  busy.value = true;
  error.value = '';
  let leaving = false;
  try {
    const resp = await post('/auth/magic-link', { token, ...names });
    const body = await resp.json().catch(() => ({})) as { redirect?: string; error?: string; error_description?: string };
    if (resp.ok && body.redirect) {
      leaving = true;
      // Continue goes where the letter leads, something to see there or not: opening that app's letter
      // chose the app. Accepting its invitation did not.
      waitingFor.value = consent.value ? await afterAccepting(consent.value.scope, body.redirect) : body.redirect;
      return;
    }
    if (body.error === 'link_used') { lookup.value = lookup.value ? { ...lookup.value, spent: true } : undefined; return; }
    error.value = body.error_description ?? 'Something went wrong. Try again.';
  } catch {
    error.value = UNREACHABLE;
  } finally {
    // A page on its way out stays busy, so Accept cannot be clicked again while the host is awaited.
    if (!leaving) busy.value = false;
  }
}

onMounted(async () => {
  try {
    if (!token) { invalid.value = true; return; }
    const resp = await post('/auth/magic-link/lookup', { token });
    if (!resp.ok) { await drain(resp); invalid.value = true; return; }
    lookup.value = await resp.json() as Lookup;
  } catch {
    error.value = UNREACHABLE;
  } finally {
    loading.value = false;
  }
});
</script>

<template>
  <div class="w-full max-w-md mx-auto">
    <!-- The server names where the link goes, which may be any page, so the wait for it is the plain one. -->
    <HostWait v-if="waitingFor" :url="waitingFor" :setup-url="undefined" />

    <p v-if="loading" class="text-center text-base-content/70">Loading…</p>

    <div v-else-if="invalid" class="card bg-base-200" data-testid="link-invalid">
      <div class="card-body items-center text-center">
        <p>This link is invalid or has expired.</p>
        <a class="btn btn-primary btn-sm" :href="platformUrl('login')">Sign in</a>
      </div>
    </div>

    <div v-else-if="lookup?.spent" class="card bg-base-200" data-testid="link-used">
      <div class="card-body items-center text-center">
        <p>This link was already used. Sign in again for a new one.</p>
        <a class="btn btn-primary btn-sm" :href="platformUrl('login')">Sign in</a>
      </div>
    </div>

    <div v-else-if="lookup && !consent" class="card bg-base-200">
      <div class="card-body items-center text-center">
        <button class="btn btn-primary" :disabled="busy" data-testid="link-continue" @click="consume()">
          Continue as {{ lookup.email }}
        </button>
        <p v-if="error" class="text-error text-sm" data-testid="link-error">{{ error }}</p>
      </div>
    </div>

    <template v-else-if="consent">
      <p v-if="error" class="alert alert-error text-sm mb-4" data-testid="link-error">{{ error }}</p>
      <ConsentCard class="card card-body bg-base-200" :consent="consent" :busy="busy" @accept="consume" @decline="leaveTo(platformUrl('arrival'))" />
    </template>

    <p v-else-if="error" class="text-error text-sm text-center">{{ error }}</p>
  </div>
</template>
