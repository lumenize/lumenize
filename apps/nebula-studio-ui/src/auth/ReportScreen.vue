<script setup lang="ts">
/**
 * "I didn't ask for this": where someone tells us that a letter of ours was sent to them because a
 * stranger typed their email. The letter links here, and so does the signup form while it holds the link
 * it was opened with. The link's token is what says whose email it is.
 *
 * **Nothing happens until its one button is pressed,** so a mail system that opens links reports
 * nothing. A reload holds no token, and says where to find it.
 */
import { ref } from 'vue';
import { platformUrl, takeToken } from '../view-state';
import { answerTo } from './post';

const token = takeToken('report');

/** Signing in leads to the logout page, with every device already chosen. */
const signInToEndSessions = platformUrl('login', { return_to: platformUrl('logout', { everywhere: true }) });

const busy = ref(false);
/** What the server said: whether the link had already been used. */
const done = ref<{ used: boolean }>();
const refused = ref<string>();
async function report() {
  busy.value = true;
  const said = await answerTo<{ used: boolean }>('/auth/report', { token });
  busy.value = false;
  done.value = said.answer;
  refused.value = said.refused?.error_description;
}
</script>

<template>
  <div class="card bg-base-200 w-full max-w-md mx-auto" data-testid="report-screen">
    <div class="card-body space-y-3">
      <h1 class="card-title">Didn't ask for our email?</h1>

      <p v-if="done?.used" role="status" data-testid="report-used">
        That link was already used. If that wasn't you, <a class="link" :href="signInToEndSessions">sign in</a>, then log out on every device.
      </p>
      <p v-else-if="done" role="status" data-testid="report-done">
        That link no longer works, and nobody can use it to get into Lumenize as you. If you did want an account,
        <a class="link" :href="platformUrl('signup')">sign up here</a>.
      </p>
      <p v-else-if="!token" data-testid="report-no-link">Open this page again from the email you want to tell us about.</p>
      <template v-else>
        <p>Someone may have typed your email address by mistake. Tell us, and we'll stop the link we sent you.</p>
        <button type="button" class="btn btn-primary" :disabled="busy" data-testid="report-confirm" @click="report">
          {{ busy ? 'Telling us…' : "I didn't ask for this" }}
        </button>
        <p v-if="refused" class="text-error text-sm" role="alert" data-testid="report-refused">{{ refused }}</p>
      </template>
    </div>
  </div>
</template>
