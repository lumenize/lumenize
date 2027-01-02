<script setup lang="ts">
/**
 * The Universe page — an account's own page, at its host (`acme.lumenize.dev` is the account
 * `acme`, ADR-021): its apps, the form that creates one, and the account's delete.
 *
 * Every action on an account lives here, and Home only links to it: Home's "+ App" opens this page at
 * `?create`, and its Delete opens this page. An app is deleted from its own Studio instead, so an
 * app's admin who holds nothing at the account can still delete it.
 *
 * The create form is open exactly when the URL says `?create` (ADR-017). An account holding no apps
 * has nothing to choose between, so the page navigates there itself — an account is founded with an
 * app, so that is one whose apps were all deleted. "Delete this account" stands behind a
 * confirmation that is component state and never the URL, since a confirmation is something a person
 * is doing rather than looking at.
 *
 * The bar above this page shows the account's name and picture, and this page its description. Each
 * app's row shows its own. All are read from an `_About` through the store: the account's at this
 * page's own mesh node, and an app's at its Galaxy, only for a viewer who holds dominion over the
 * account. A scope with no name shows its slug.
 *
 * The create form asks for the app's name and its address (`NameAndAddress`). The address is the slug
 * `createGalaxy(universe, slug)` takes; one the server rejects comes back as `error` for the person
 * to correct. The shell writes the name at the new app's Galaxy once the app exists.
 */
import { ref, computed, watch } from 'vue';
import Plus from '~icons/lucide/plus';
import Loader2 from '~icons/lucide/loader-2';
import ChevronRight from '~icons/lucide/chevron-right';
import Trash2 from '~icons/lucide/trash-2';
import { ABOUT_ID } from '@lumenize/resources/frontend';
import type { NebulaStore } from '@lumenize/resources/frontend';
import { aboutDisplay } from '@lumenize/nebula/client';
import { appNode } from './about-form';
import DataUseNotice from './DataUseNotice.vue';
import NameAndAddress from './NameAndAddress.vue';
import ScopePicture from './ScopePicture.vue';
import { Modal } from '@lumenize/ui';

const props = defineProps<{
  /** The one-segment universe scope this page manages (e.g. `acme`). */
  universe: string;
  /** The page's store, read here for the account's `_About` and each app's; absent until connected. */
  store?: NebulaStore;
  /** The viewer holds dominion over the account, so a call down into an app's Galaxy is admitted. */
  dominion: boolean;
  /** Galaxies directly under this universe — `{ scope: '{u}.{g}' }`. `undefined` until the list has
   *  loaded, so an empty array always means an account with no apps. */
  apps: readonly { scope: string }[] | undefined;
  /** The create form is open — decided by the URL (`?create`), never here (ADR-017). */
  create: boolean;
  /** True while a create is in flight — disables the form and shows a spinner. */
  busy: boolean;
  /** A server-side create failure to show the person (e.g. a taken or malformed slug). */
  error?: string;
}>();

const emit = defineEmits<{
  /** Create the app at `slug`, then name it `name`, which is empty when the person gave none. */
  (e: 'create', slug: string, name: string): void;
  /** Ask the shell to open the form by navigation; `auto` = the empty-account case, which rewrites
   *  the URL in place rather than pushing an entry Back would only reopen. */
  (e: 'create-open', auto: boolean): void;
  (e: 'create-close'): void;
  (e: 'open', scope: string): void;
  /** Ask the shell to confirm and delete this account. */
  (e: 'delete-account'): void;
}>();

const name = ref('');
const slug = ref('');

/** The galaxy slug shown to the person — the part after `{universe}.`. */
function slugOf(scope: string): string {
  return scope.startsWith(`${props.universe}.`) ? scope.slice(props.universe.length + 1) : scope;
}

/** The account's description, read at this page's own mesh node, the Universe. */
const account = computed(() => aboutDisplay(props.store?.resources._About?.[ABOUT_ID], props.universe));

/**
 * An app as its row shows it. Each read is a subscription at the app's Galaxy, which wakes it, and
 * is made only for a viewer who holds dominion over the account: anyone else has no passage down
 * into an app, so the Gateway would refuse the call, and they see its slug.
 */
function appAbout(scope: string) {
  const entry = props.dominion ? props.store?.at(appNode(scope))._About?.[ABOUT_ID] : undefined;
  return aboutDisplay(entry, slugOf(scope));
}

const canCreate = computed(() => slug.value.trim().length > 0 && !props.busy);

function openCreate(auto = false) {
  name.value = '';
  slug.value = '';
  emit('create-open', auto);
}

function submit() {
  if (!canCreate.value) return;
  emit('create', slug.value.trim(), name.value.trim());
}

// An account with no apps has nothing to choose, so the create form opens on its own. An account
// is founded with an app, so this is one whose apps were all deleted, and its owner may want the
// account gone too: Cancel always shows, and closing the form leaves "Delete this account" in
// reach. An account that has apps opens on the list, with Create one click away.
//
// It fires at most once, when the list first arrives: `apps` is `undefined` until then, so a
// returning account's page never opens the form while its list loads.
let autoOpened = false;
watch(
  () => props.apps,
  (apps) => {
    if (autoOpened || apps === undefined) return;
    autoOpened = true;
    if (apps.length === 0) openCreate(true);
  },
  { immediate: true },
);
</script>

<template>
  <div class="h-full w-full overflow-y-auto">
    <div class="mx-auto flex max-w-5xl flex-wrap items-start gap-x-10 gap-y-8 p-8">
      <!-- The account's apps, each opening its Studio. -->
      <section class="flex min-w-80 flex-3 flex-col gap-3">
        <div class="flex items-center justify-between gap-4">
          <h2 class="text-lg font-semibold">Apps</h2>
          <button class="btn btn-primary btn-sm gap-2" :disabled="busy" @click="openCreate()">
            <Plus class="size-4" /> Create app
          </button>
        </div>
        <div v-if="apps === undefined" class="flex flex-col gap-2" data-testid="universe-apps-loading" aria-busy="true">
          <div class="skeleton h-16 w-full"></div>
          <div class="skeleton h-16 w-full"></div>
        </div>
        <p v-else-if="apps.length === 0" class="text-base-content/70">
          No apps yet. Create your first one to start building.
        </p>
        <ul v-else class="flex flex-col gap-2">
          <li v-for="a in apps" :key="a.scope">
            <button
              class="flex w-full cursor-pointer items-center gap-3.5 rounded-box border border-base-300 bg-base-100 px-4 py-3 text-left hover:border-primary disabled:cursor-default disabled:opacity-60"
              :disabled="busy"
              :data-scope="a.scope"
              data-testid="universe-app"
              @click="emit('open', a.scope)"
            >
              <ScopePicture :name="appAbout(a.scope).name" :picture="appAbout(a.scope).picture" test-id="universe-app-picture" large />
              <span class="flex min-w-0 flex-1 flex-col">
                <span class="truncate font-semibold" data-testid="universe-app-name">{{ appAbout(a.scope).name }}</span>
                <span v-if="appAbout(a.scope).description" class="truncate text-sm text-base-content/70" data-testid="universe-app-description">{{ appAbout(a.scope).description }}</span>
              </span>
              <ChevronRight class="size-4 shrink-0 text-base-content/70" />
            </button>
          </li>
        </ul>
      </section>

      <aside class="flex min-w-60 flex-1 flex-col items-start gap-2">
        <h2 class="text-lg font-semibold">About this account</h2>
        <p class="text-base-content/70" data-testid="universe-description">{{ account.description ?? 'Your account. Everything you build lives here.' }}</p>
        <button class="btn btn-ghost btn-sm -ml-3 gap-2 font-normal text-base-content/70" :disabled="busy" data-testid="universe-delete" @click="emit('delete-account')">
          <Trash2 class="size-4" /> Delete this account
        </button>
      </aside>
    </div>

    <!-- Create an app. -->
    <Modal v-if="props.create" aria-labelledby="create-app-title" @close="emit('create-close')">
      <div class="modal-box">
        <h3 id="create-app-title" class="text-lg font-bold">Create an app</h3>
        <p class="py-2 text-sm opacity-80">Name it, and check its address. You can build as many apps as you like.</p>
        <form class="flex flex-col gap-3" @submit.prevent="submit">
          <NameAndAddress v-model:name="name" v-model:slug="slug" :account="universe" :example="{ name: 'Customer Records', slug: 'crm' }"
            test-id="create" autofocus :disabled="busy" />
          <DataUseNotice />
          <p v-if="error" class="text-sm text-error">{{ error }}</p>
          <div class="flex justify-end gap-2">
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              data-testid="create-cancel"
              :disabled="busy"
              @click="emit('create-close')"
            >
              Cancel
            </button>
            <button type="submit" class="btn btn-primary btn-sm gap-2" :disabled="!canCreate">
              <Loader2 v-if="busy" class="size-4 animate-spin" /> Create
            </button>
          </div>
        </form>
      </div>
    </Modal>
  </div>
</template>
