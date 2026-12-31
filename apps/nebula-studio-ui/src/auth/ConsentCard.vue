<script setup lang="ts">
/**
 * The consent to one membership, in two flavors with one control pattern. A page with nothing behind
 * it draws this as its own card, and Home draws it in a dialog over the list (`ConsentModal.vue`).
 *
 * Every membership is taken up here, except the one a signup founds, whose form is the consent. A
 * click on a link proves an address; it agrees to nothing, so the cookie it places is inert until
 * this card's Accept fires.
 *
 * ⚠️ **The two flavors say materially different things:**
 *
 *  - **invited** — someone else put this membership here, so it names them. The name is whatever the
 *    inviter typed, so it is attributed as their claim rather than presented as verified fact.
 *  - **the person's own** — nobody else was involved, so the risk is the opposite one: a person who
 *    did NOT start this should stop. That warning comes first, and the data-use notice follows it.
 *
 * Both name the email the membership is for. Someone with two emails can then tell which one joins.
 */
import { ref, computed } from 'vue';
import UserRound from '~icons/lucide/user-round';
import { canAccept, nameOf } from './home-logic';
import type { AcceptedAs, Consent } from './consent';
import DataUseNotice from '../DataUseNotice.vue';

const props = defineProps<{ consent: Consent; busy?: boolean }>();

const emit = defineEmits<{ accept: [names: AcceptedAs]; decline: [] }>();

const checked = ref(false);
// Pre-filled with the names on file, so a second acceptance neither asks again nor silently replaces
// what this person chose the first time.
const nick = ref(props.consent.nickname ?? '');
const fullName = ref(props.consent.name ?? '');
const enabled = computed(() => canAccept(checked.value, nick.value) && !props.busy);

/** Omit an empty full name rather than sending `''` — absent means "not offered", and the server
 *  writes `name` only when supplied so a later acceptance cannot blank one already set. */
function submitAccept() {
  const trimmed = fullName.value.trim();
  emit('accept', { nickname: nick.value.trim(), ...(trimmed ? { name: trimmed } : {}) });
}
</script>

<template>
  <div data-testid="consent">
    <h3 id="consent-title" class="font-bold text-lg">{{ consent.invited ? 'You were invited' : 'Confirm your signup' }}</h3>

    <!-- ⚠️ The name is attributed to the SENDER in the sentence itself, not merely rendered.
         The adversary this card defends against is the person who typed it — an unattributed
         free-text name presented as the consent's only identity is a phishing surface
         ("IT Security"). The target, which the inviter cannot choose, sits beside it. -->
    <p v-if="consent.invited" class="py-3" data-testid="consent-invitation">
      <span class="font-medium">{{ consent.invitedByName || 'Someone' }}</span>
      <span class="text-base-content/70"> (supplied by the sender)</span>
      invited <span class="font-medium">{{ consent.email }}</span> to collaborate in
      <span class="font-mono">{{ nameOf(consent.scope) }}</span>.
    </p>

    <div v-else class="py-3 space-y-2">
      <p class="font-medium" data-testid="consent-signup">
        Only accept if you initiated this signup, for {{ consent.email }} at <span class="font-mono">{{ nameOf(consent.scope) }}</span>.
      </p>
      <DataUseNotice />
    </div>

    <!-- ⚠️ Asked HERE, once. This is the last moment before the person reaches a surface where
         other people can see them, and every arrival but a signup's, whose form asks, passes through
         it — which is why no app surface needs a blocking name dialog of its own. -->
    <div class="flex items-start gap-4 py-2">
      <!-- A placeholder, not an uploader: there is NO session yet (the cookie is inert until Accept),
           so nothing on this screen could be authorized to store a picture. The editor behind the
           avatar menu is where that happens, once they are in. -->
      <div class="flex flex-col items-center gap-1 shrink-0 w-24 text-center" data-testid="consent-avatar">
        <span class="size-14 rounded-full bg-neutral text-neutral-content grid place-items-center">
          <UserRound class="size-8" />
        </span>
        <span class="text-xs opacity-70">Add a picture from your profile once you're in.</span>
      </div>

      <div class="flex-1 space-y-2">
        <fieldset class="fieldset">
          <legend class="fieldset-legend">Nickname</legend>
          <input
            v-model="nick"
            type="text"
            required
            class="input w-full"
            placeholder="Robin"
            data-testid="consent-nickname"
          />
        </fieldset>

        <fieldset class="fieldset">
          <legend class="fieldset-legend">Full name <span class="opacity-70">(optional)</span></legend>
          <input
            v-model="fullName"
            type="text"
            class="input w-full"
            placeholder="Robin Fielding"
            data-testid="consent-name"
          />
        </fieldset>
      </div>
    </div>

    <label class="label cursor-pointer justify-start gap-3 py-2">
      <input v-model="checked" type="checkbox" class="checkbox" data-testid="consent-checkbox" />
      <span>{{ consent.invited ? 'I want to join' : 'I started this signup' }}</span>
    </label>

    <div class="modal-action">
      <button class="btn btn-ghost" :disabled="busy" @click="emit('decline')">Not now</button>
      <button
        class="btn btn-primary"
        data-testid="consent-accept"
        :disabled="!enabled"
        @click="submitAccept"
      >
        {{ busy ? 'Accepting…' : 'Accept' }}
      </button>
    </div>
  </div>
</template>
