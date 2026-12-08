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
 * has nothing to choose between, so the page navigates there itself — a claim writes the account's
 * first app, so that is an account whose apps were all deleted. "Delete this account" stands behind a
 * confirmation that is component state and never the URL, since a confirmation is something a person
 * is doing rather than looking at.
 *
 * The header shows the account's name, picture and description, and each app's row shows its own,
 * each read from its `_About` through the store: the account's at this page's own mesh node, and an
 * app's at its Galaxy, only for a viewer who holds dominion over the account. A scope with no name
 * shows its slug.
 *
 * The create form asks for the app's name and offers its address as the person types
 * (`slugFromName`), shown as the host it spells, until they edit the address themselves. The
 * address is the slug `createGalaxy(universe, slug)` takes, and the server is the final arbiter of
 * its shape; a rejected slug comes back as `error` for the person to correct. The shell writes the
 * name at the new app's Galaxy once the app exists.
 */
import { ref, computed, watch } from 'vue';
import Plus from '~icons/lucide/plus';
import Loader2 from '~icons/lucide/loader-2';
import Rocket from '~icons/lucide/rocket';
import Trash2 from '~icons/lucide/trash-2';
import { ABOUT_ID } from '@lumenize/resources/frontend';
import type { NebulaStore } from '@lumenize/resources/frontend';
import { aboutDisplay } from '@lumenize/nebula/client';
import { MAX_SLUG_LENGTH } from '@lumenize/mesh/client';
import { scopeHost } from './view-state';
import { slugFromName } from './slug-from-name';
import DataUseNotice from './DataUseNotice.vue';
import { showAsModal } from './modal';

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

const createDialog = ref<HTMLDialogElement | null>(null);
showAsModal(createDialog);

const name = ref('');
const slug = ref('');
/** The person edited the address, so typing in the name no longer rewrites it. */
const slugEdited = ref(false);
watch(name, (n) => { if (!slugEdited.value) slug.value = slugFromName(n); });
function editSlug(value: string) {
  slug.value = value;
  slugEdited.value = true;
}
/** The host the address spells, `inventory-counts.acme.lumenize.dev`, or `undefined` when none can. */
const appHost = computed(() => scopeHost(`${props.universe}.${slug.value.trim() || 'crm'}`));

/** The galaxy slug shown to the person — the part after `{universe}.`. */
function slugOf(scope: string): string {
  return scope.startsWith(`${props.universe}.`) ? scope.slice(props.universe.length + 1) : scope;
}

/** The account's name, picture and description, read at this page's own mesh node, the Universe. */
const account = computed(() => aboutDisplay(props.store?.resources._About?.[ABOUT_ID], props.universe));

/**
 * An app as its row shows it. Each read is a subscription at the app's Galaxy, which wakes it, and
 * is made only for a viewer who holds dominion over the account: anyone else has no passage down
 * into an app, so the Gateway would refuse the call, and they see its slug.
 */
function appAbout(scope: string) {
  const entry = props.dominion ? props.store?.at({ bindingName: 'GALAXY', instanceName: scope })._About?.[ABOUT_ID] : undefined;
  return aboutDisplay(entry, slugOf(scope));
}

const canCreate = computed(() => slug.value.trim().length > 0 && !props.busy);

function openCreate(auto = false) {
  name.value = '';
  slug.value = '';
  slugEdited.value = false;
  emit('create-open', auto);
}

function submit() {
  if (!canCreate.value) return;
  emit('create', slug.value.trim(), name.value.trim());
}

// An account with no apps has nothing to choose, so the create form opens on its own. A claim writes
// the account's first app, so this is an account whose apps were all deleted, and its owner may want
// the account gone too: Cancel always shows, and closing the form leaves "Delete this account" in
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
  <div class="w-full h-full overflow-y-auto">
    <div class="max-w-2xl mx-auto p-8 flex flex-col gap-6">
      <header class="flex items-center justify-between gap-4">
        <div class="flex items-center gap-3 min-w-0">
          <img v-if="account.picture" :src="account.picture" alt="" class="size-12 shrink-0 rounded-box object-cover" data-testid="universe-picture" />
          <div class="min-w-0">
            <h1 class="text-xl font-bold truncate" data-testid="universe-name">{{ account.name }}</h1>
            <p class="text-sm opacity-70" data-testid="universe-description">{{ account.description ?? 'Your account. Everything you build lives here.' }}</p>
          </div>
        </div>
        <div class="flex items-center gap-2">
          <button class="btn btn-ghost btn-sm gap-2" :disabled="busy" data-testid="universe-delete" @click="emit('delete-account')">
            <Trash2 class="size-4" /> Delete this account
          </button>
          <button class="btn btn-primary btn-sm gap-2" :disabled="busy" @click="openCreate()">
            <Plus class="size-4" /> Create app
          </button>
        </div>
      </header>

      <!-- The account's apps, each opening its Studio. -->
      <div class="card bg-base-200">
        <div class="card-body">
          <div v-if="apps === undefined" class="space-y-2" data-testid="universe-apps-loading" aria-busy="true">
            <div class="skeleton h-12 w-full"></div>
            <div class="skeleton h-12 w-full"></div>
          </div>
          <p v-else-if="apps.length === 0" class="text-base-content/70">
            No apps yet. Create your first one to start building.
          </p>
          <ul v-else class="space-y-1">
            <li v-for="a in apps" :key="a.scope">
              <button
                class="btn btn-ghost btn-block h-auto min-h-12 justify-start gap-3 py-2 text-left"
                :disabled="busy"
                :data-scope="a.scope"
                data-testid="universe-app"
                @click="emit('open', a.scope)"
              >
                <img v-if="appAbout(a.scope).picture" :src="appAbout(a.scope).picture" alt="" class="size-8 shrink-0 rounded-box object-cover" data-testid="universe-app-picture" />
                <Rocket v-else class="size-4 shrink-0 opacity-70" />
                <span class="min-w-0 flex flex-col">
                  <span class="font-semibold truncate" data-testid="universe-app-name">{{ appAbout(a.scope).name }}</span>
                  <span v-if="appAbout(a.scope).description" class="text-xs font-normal opacity-70 truncate" data-testid="universe-app-description">{{ appAbout(a.scope).description }}</span>
                </span>
              </button>
            </li>
          </ul>
        </div>
      </div>
    </div>

    <!-- Create an app. -->
    <dialog v-if="props.create" ref="createDialog" class="modal" @close="emit('create-close')">
      <div class="modal-box">
        <h3 class="text-lg font-bold">Create an app</h3>
        <p class="py-2 text-sm opacity-80">Name it, and check its address. You can build as many apps as you like.</p>
        <form class="flex flex-col gap-3" @submit.prevent="submit">
          <fieldset class="fieldset">
            <legend class="fieldset-legend">Name</legend>
            <input
              v-model="name"
              type="text"
              autofocus
              class="input w-full"
              placeholder="Customer Records"
              data-testid="create-name"
              :disabled="busy"
            />
          </fieldset>
          <fieldset class="fieldset">
            <legend class="fieldset-legend">Address</legend>
            <input
              :value="slug"
              type="text"
              class="input w-full"
              placeholder="crm"
              data-testid="create-slug"
              :maxlength="MAX_SLUG_LENGTH"
              :disabled="busy"
              @input="editSlug(($event.target as HTMLInputElement).value)"
            />
            <p class="label" :class="{ 'text-error': !appHost }" data-testid="create-host">{{ appHost ?? 'Not a valid address' }}</p>
            <p class="label">Lowercase letters, numbers and hyphens, up to {{ MAX_SLUG_LENGTH }} characters.</p>
          </fieldset>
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
    </dialog>
  </div>
</template>
