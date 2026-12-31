<script setup lang="ts">
/**
 * The front door. One address in, one link out — and nothing is revealed before the click.
 *
 * ⚠️ **The response is uniform for every address**, member and stranger alike. That is the point of
 * the whole prove-then-choose design: the old form asked the server which scopes an address belonged
 * to *before* anyone proved anything, which answered a question no unauthenticated caller should be
 * able to ask. There is deliberately nothing here that branches on who the address turns out to be.
 *
 * Someone new is offered the signup page instead. One who types their email here anyway loses nothing:
 * their link proves the email, and Continue takes them to the form that founds their account.
 *
 * **`return_to` is passed along, never trusted here.** A page sent here by a missing session names
 * itself in `return_to`; this page hands it to `email-magic-link`, which checks it against the
 * deployment's hosts before storing it with the link, and the link's consume sends the person back.
 *
 * **A pending membership is offered before a login form.** Someone who signed in through a plain
 * link without accepting an invite holds that membership's cookie; visiting the invite's host fails
 * its refresh and lands them here. So does the letter that follows Home's "Sign in to accept". This
 * page asks for the consent card of the membership that would open the host `return_to` names, and
 * draws that instead when one is waiting. It may wait above that host: a superuser, or an admin of the
 * whole account, following a link to one app. A form shown to them would sign them in, send them back
 * to the same refusal and bring them here again. A membership that would not open that host is not
 * what they came for.
 *
 * **Someone signed in who has no access there is told so,** for the same reason: a link to an app gets
 * passed to people nobody invited. The form is one press away, since they may have been invited at
 * another email. Only their own emails are named, to someone who has proved them.
 */
import { onMounted, ref } from 'vue';
import { pageQuery, platformUrl, scopeAt } from '../view-state';
import { afterAccepting } from './ask-app';
import { acceptMembership, readConsent, type AcceptedAs, type Consent } from './consent';
import ConsentCard from './ConsentCard.vue';
import NoAccess from './NoAccess.vue';
import HostWait from '../HostWait.vue';
import { answerTo } from './post';

const returnTo = pageQuery('login', 'return_to');

/** The scope of the page `return_to` names, if it is on a scope's host. */
const returnScope = scopeAt(returnTo);

/** The pending membership to consent to instead of a login form. */
const consent = ref<Consent | undefined>();
/** Everyone signed in here, where none of them has access to that page. */
const noAccess = ref<string[] | undefined>();
const accepting = ref(false);
/** Where an acceptance leads, entered once its host answers. */
const waitingFor = ref<string | undefined>();

onMounted(async () => {
  if (!returnScope) return;
  const read = await readConsent(returnScope);
  consent.value = read.consent;
  noAccess.value = read.noAccess;
});

async function acceptPending(names: AcceptedAs) {
  if (!consent.value) return;
  accepting.value = true;
  const { refused } = await acceptMembership(consent.value.scope, names);
  if (refused) { error.value = refused.error_description; consent.value = undefined; accepting.value = false; return; }
  waitingFor.value = await afterAccepting(returnScope!, returnTo!);
}

const email = ref('');
const busy = ref(false);
const sent = ref(false);
const error = ref('');

async function submit() {
  error.value = '';
  busy.value = true;
  const { refused } = await answerTo('/auth/email-magic-link', { email: email.value.trim(), ...(returnTo ? { return_to: returnTo } : {}) });
  busy.value = false;
  if (refused) error.value = refused.error_description; else sent.value = true;
}
</script>

<template>
  <HostWait v-if="waitingFor" :url="waitingFor" :setup-url="undefined" />
  <ConsentCard v-if="consent" class="card card-body bg-base-200 w-full max-w-md mx-auto" :consent="consent" :busy="accepting"
    @accept="acceptPending" @decline="consent = undefined" />
  <div v-else-if="noAccess" class="card bg-base-200 w-full max-w-md mx-auto" data-testid="login-no-access">
    <div class="card-body">
      <h1 class="card-title">You need an invitation</h1>
      <NoAccess :scope="returnScope!" :emails="noAccess" />
      <button type="button" class="btn w-full" data-testid="login-another-email" @click="noAccess = undefined">Use a different email</button>
      <p class="text-sm text-center"><a class="link" :href="platformUrl('home')" data-testid="login-to-home">Go to Lumenize home</a></p>
    </div>
  </div>
  <div v-else class="card bg-base-200 w-full max-w-md mx-auto" data-testid="login-screen">
    <div class="card-body">
      <h1 class="card-title">Sign in to Lumenize</h1>

      <div v-if="sent" class="space-y-2">
        <p>Check your email — we sent a link to <span class="font-medium">{{ email }}</span>.</p>
        <p class="text-base-content/70 text-sm">The link works for about half an hour.</p>
      </div>

      <form v-else class="space-y-3" @submit.prevent="submit">
        <fieldset class="fieldset">
          <legend class="fieldset-legend">Email</legend>
          <input
            v-model="email" type="email" required autocomplete="email"
            class="input w-full" placeholder="you@example.com"
          />
        </fieldset>

        <button class="btn btn-primary w-full" type="submit" :disabled="busy">
          {{ busy ? 'Sending…' : 'Email me a link' }}
        </button>

        <p v-if="error" class="text-error text-sm" role="alert">{{ error }}</p>

        <p class="text-sm text-center">New here? <a class="link" :href="platformUrl('signup')" data-testid="login-to-signup">Sign up</a></p>
      </form>
    </div>
  </div>
</template>
