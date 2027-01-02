<script setup lang="ts">
/**
 * The plain wait before entering a new app: a count-up while its host's certificate is issued, then
 * the move there (`host-wait.ts` says why). Rendered by whichever page is sending the person,
 * standing on its own rather than in that page's `v-if` chain. It shows nothing until the first
 * probe misses, so a host that already answers is entered at once. This page's own host is answering
 * already, so a move that stays on it, such as an Accept that leads Home, waits for nothing.
 *
 * Someone who may write at the app's account waits on the account's setup page, which has something
 * for them to do meanwhile. The sender names that page as `setupUrl`, and the first miss goes there
 * in place of showing a wait. Anyone else, such as a person invited to the app alone, waits here.
 *
 * One of these waits for one host, the one it was mounted with, and goes nowhere it has not asked. A
 * page whose person may choose again gives it a `:key`, so another choice is another wait.
 *
 * With `replace`, for a wait that began with no press, each move takes the place of the page it
 * leaves in the browser's history. Back would otherwise open that page, which sends the person on again.
 */
import { onMounted } from 'vue';
import { leaveTo, onThisHost } from './view-state';
import { useHostWait } from './use-host-wait';
import HostWaitProgress from './HostWaitProgress.vue';

/** `setupUrl` is asked for even where there is none, so a page that sends people somewhere has said
 *  which wait they get. */
const props = defineProps<{ url: string; setupUrl: string | undefined; replace?: boolean }>();
const go = (url: string) => leaveTo(url, { replace: props.replace });

const { wait, start } = useHostWait();
/** The host awaited, read only once there is a wait. */
const host = () => new URL(props.url).host;

onMounted(async () => {
  const { url, setupUrl } = props;
  if (onThisHost(url)) { go(url); return; }
  await start(url, setupUrl === undefined ? undefined : () => go(setupUrl));
  if (wait.phase === 'ready') go(url);
});
</script>

<template>
  <dialog v-if="wait.phase === 'waiting' || wait.phase === 'overdue'" class="modal" open data-testid="host-wait">
    <div class="modal-box text-center space-y-3">
      <p>Getting <strong>{{ host() }}</strong> ready.</p>
      <p v-if="wait.phase === 'waiting'" class="text-sm text-base-content/70">
        A new app's secure address takes a few minutes to set up. You'll go there as soon as it answers.
      </p>
      <HostWaitProgress :wait="wait" />
    </div>
  </dialog>
  <dialog v-else-if="wait.phase === 'late'" class="modal" open data-testid="host-wait-late">
    <div class="modal-box text-center space-y-3">
      <p><strong>{{ host() }}</strong> is ready.</p>
      <button type="button" class="btn btn-primary btn-sm" data-testid="host-wait-open" @click="go(url)">Open it</button>
    </div>
  </dialog>
</template>
