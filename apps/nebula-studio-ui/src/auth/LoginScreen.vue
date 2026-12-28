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
 * its refresh and lands them here. This page asks Home's summary which pending cookies the browser
 * holds and, when one is the membership at the host `return_to` names, offers its consent instead.
 */
import { onMounted, ref } from 'vue';
import { pageQuery, leaveTo, platformUrl } from '../view-state';
import { parseHost, deploymentOriginOfPage } from '@lumenize/mesh/client';
import ConsentModal from './ConsentModal.vue';
import { pendingFor, type HomeSummary } from './home-logic';
import { answerTo } from './post';

const returnTo = pageQuery('login', 'return_to');

/** The scope the page `return_to` names lives at, if it names a scope's host. */
function returnScope(): string | undefined {
  const deployment = deploymentOriginOfPage();
  if (!returnTo || !deployment) return undefined;
  try {
    const target = parseHost(new URL(returnTo).host, deployment);
    return target?.kind === 'scope' ? target.scope : undefined;
  } catch {
    return undefined;
  }
}

/** The pending membership to consent to instead of a login form, with its card. */
const consent = ref<{ scope: string; invited: boolean; invitedByName?: string; nickname?: string; name?: string } | undefined>();
const accepting = ref(false);

onMounted(async () => {
  const scope = returnScope();
  if (!scope) return;
  // The login form is the fallback, so a refusal here says nothing.
  const { answer: home } = await answerTo<HomeSummary>('/auth/home-summary');
  const target = home && pendingFor(home.pending, scope);
  if (!target) return;
  const { answer: card } = await answerTo<{ invited?: boolean; invitedByName?: string; nickname?: string; name?: string }>('/auth/pending-membership', { scope: target });
  if (card) consent.value = { scope: target, invited: card.invited === true, invitedByName: card.invitedByName, nickname: card.nickname, name: card.name };
});

async function acceptPending(names: { nickname: string; name?: string }) {
  if (!consent.value) return;
  accepting.value = true;
  const { refused } = await answerTo<unknown>('/auth/accept-membership', { scope: consent.value.scope, ...names });
  accepting.value = false;
  if (refused) { error.value = refused.error_description; consent.value = undefined; return; }
  leaveTo(returnTo!);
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
  <div class="card bg-base-200 w-full max-w-md mx-auto" data-testid="login-screen">
    <div class="card-body">
      <h1 class="card-title">Sign in to Lumenize</h1>

      <div v-if="sent" class="space-y-2">
        <p>Check your email — we sent a link to <span class="font-medium">{{ email }}</span>.</p>
        <p class="text-base-content/70 text-sm">The link works for about half an hour.</p>
      </div>

      <ConsentModal
        v-else-if="consent"
        :flavor="consent.invited ? 'invite' : 'self'"
        :scope="consent.scope"
        :invited-by-name="consent.invitedByName"
        :nickname="consent.nickname"
        :name="consent.name"
        :busy="accepting"
        @accept="acceptPending"
        @decline="consent = undefined"
      />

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
