<script setup lang="ts">
/**
 * The page a new app is waited for on, at its account's host: `acme.lumenize.dev/setup/crm`. The
 * account's host answers at once, and its page may write both the account's `_About` and the app's, so
 * the person can add what is still missing while the app's certificate is issued. Studio opens by
 * itself once the app's host is ready.
 *
 * **It never takes someone away from what they are doing.** With something typed or chosen and not
 * saved, or one of the page's own forms open over it, it says that the app is ready and leaves the
 * move to them.
 *
 * It asks the Registry's list whether the app exists before anything calls the app's mesh node, since
 * a call to a name nobody created would create that node. Everything it offers is optional, and it
 * offers only what is empty as it opens, so loading it again offers what is left.
 *
 * A founder arrives here from the signup form, so before anything else it saves the names they typed
 * there for the account and the app (`held-name.ts`). Until both are saved it leaves for nowhere by
 * itself, and a save that fails says so at the top.
 */
import { computed, ref, shallowReactive, watch, watchEffect } from 'vue';
import { aboutDisplay } from '@lumenize/nebula/client';
import { ABOUT_ID, type NebulaStore } from '@lumenize/resources/frontend';
import { leaveTo, scopeUrl } from './view-state';
import { useHostWait } from './use-host-wait';
import { appNode } from './about-form';
import { heldName, type HeldName } from './held-name';
import { appExists, setupStage } from './setup-page';
import { asPatch, setupPart, stillEmpty, type PartField, type PartOf, type PartValues, type SetupPart as Part } from './setup-part';
import HostWaitProgress from './HostWaitProgress.vue';
import SetupPart from './SetupPart.vue';

const props = defineProps<{
  /** The account whose page this is. */
  account: string;
  /** The app's slug, or `null` when the path held something that is none. */
  app: string | null;
  /** The account's apps, `undefined` until the list has arrived. */
  apps: readonly { scope: string }[] | undefined;
  store?: NebulaStore;
  /** The viewer holds dominion over the account, so may write its `_About` and each app's. */
  dominion: boolean;
  /** The viewer's own profile, `undefined` until it has arrived. */
  profile?: { nickname?: string; name?: string; picture?: string };
  /** One of the page's own forms, the account's About or the profile, is open over this page. */
  formOpen: boolean;
  upload: (file: File) => Promise<string>;
  /** The name typed at signup for the account, or for the app `scope`, while it is still held. */
  heldName: (scope?: string) => Promise<string | undefined>;
  /** Changes parts of the `_About` stored now, the account's own or that of the app `scope`. */
  changeAbout: (change: PartValues, scope?: string) => Promise<void>;
  /** Writes one of them whole, refused if somebody has changed it since the version `validFrom`. */
  saveAbout: (value: PartValues, validFrom: string | undefined, scope?: string) => Promise<void>;
  /** Patches the viewer's own Profile: `null` removes a field. */
  saveProfile: (patch: { [field in PartField]?: string | null }) => Promise<void>;
}>();

const appScope = `${props.account}.${props.app}`;
const studio = scopeUrl(appScope);
const exists = computed(() => appExists(props.account, props.app, props.apps));

// ── What the page offers ──
const appAbout = computed(() => (exists.value && props.dominion ? props.store?.at(appNode(appScope))._About?.[ABOUT_ID] : undefined));
const accountAbout = computed(() => (props.dominion ? props.store?.resources._About?.[ABOUT_ID] : undefined));

/** The names typed at signup, each asked for once its `_About` has arrived with none. */
const heldAt = (about: () => unknown, scope?: string) => heldName({
  source: () => ({ entry: about(), permission: props.dominion ? 'admin' : null }),
  ask: () => props.heldName(scope),
  save: (value, validFrom) => props.saveAbout(value, validFrom, scope),
});
const names: Record<'app' | 'account', HeldName> = {
  app: heldAt(() => appAbout.value, appScope),
  account: heldAt(() => accountAbout.value),
};
/** What an `_About` holds, a held name counted as saved: the page saves that one itself, so the part
 *  offers none. Nothing until it is known whether one is held. */
const aboutWith = ({ phase, name }: HeldName, about: { value?: object } | null | undefined) =>
  (phase === 'asking' || !about?.value ? undefined : { ...about.value, ...(name ? { name } : {}) });

const ABOUT_FIELDS: PartField[] = ['picture', 'name', 'description'];
/** What each part may offer, in the page's order. `stored` answers nothing until it has arrived. */
const KINDS: { of: PartOf; fields: PartField[]; stored: () => unknown; save: (change: PartValues) => Promise<void> }[] = [
  { of: 'app', fields: ABOUT_FIELDS, stored: () => aboutWith(names.app, appAbout.value), save: (change) => props.changeAbout(change, appScope) },
  { of: 'account', fields: ABOUT_FIELDS, stored: () => aboutWith(names.account, accountAbout.value), save: (change) => props.changeAbout(change) },
  { of: 'person', fields: ['picture', 'nickname', 'name'], stored: () => props.profile, save: (change) => props.saveProfile(asPatch(change)) },
];
const parts = shallowReactive<{ [of in PartOf]?: Part }>({});
// Each part is made once, from what is stored as the page opens: its own Save changes what is stored.
for (const { of, fields, stored, save } of KINDS) {
  watchEffect(() => {
    const now = parts[of] ? undefined : stored();
    if (now) parts[of] = setupPart({ fields: stillEmpty(now, fields), upload: props.upload, save });
  });
}
const offered = computed(() => KINDS.flatMap(({ of }) => { const part = parts[of]; return part?.fields.length ? [{ of, part }] : []; }));
/** Everything a "Save and open Studio" has to save: each held name, then each part. */
const unsaved = computed(() => [...Object.values(names), ...offered.value.map((p) => p.part)].filter((s) => s.unsaved));

// ── When the page leaves ──
/** This page's own entry goes from the history, so Back from Studio returns to the page the person
 *  pressed the app on. */
function openStudio() { leaveTo(studio, { replace: true }); }
const { wait, start } = useHostWait();
watch(exists, (yes) => { if (yes) void start(studio); }, { immediate: true });
/** A "Save and open Studio" is under way. It leaves by itself once everything is saved. */
const opening = ref(false);
const naming = computed(() => Object.values(names).some((n) => n.phase === 'asking' || n.unsaved));
const busy = computed(() => opening.value || naming.value || unsaved.value.length > 0 || props.formOpen);
/** The page has said that the app is ready. It then leaves only when told to, or once a Save, a held
 *  name saved or a closed form leaves nothing unsaved. */
const asked = ref(false);
const stage = computed(() => setupStage({ exists: exists.value, phase: wait.phase, busy: busy.value, asked: asked.value }));
watch(stage, (now) => {
  if (now === 'ready') asked.value = true;
  if (now === 'leaving') openStudio();
});
/** What kept the page is finished, so it may leave by itself again. */
function finished() { if (!busy.value) asked.value = false; }
watch([() => props.formOpen, naming], finished);

async function savePart(part: Part) {
  if (await part.save()) finished();
}

/** Save each of these that is unsaved. One that fails stays unsaved. */
async function saveAll(these: Pick<Part, 'unsaved' | 'save'>[]): Promise<void> {
  await Promise.all(these.filter((s) => s.unsaved).map((s) => s.save()));
}

async function saveAndOpen() {
  opening.value = true;
  // The held names first: a part of the same `_About` saved beside one would be refused as a conflict.
  await saveAll(Object.values(names));
  await saveAll(offered.value.map((p) => p.part));
  opening.value = false;
  // What failed says so beside its part, or at the top for a held name. What was typed in another part
  // meanwhile, or a form opened over the page, keeps the person here just as well.
  if (!busy.value) openStudio();
}
</script>

<template>
  <div class="w-full h-full overflow-y-auto">
    <div class="max-w-2xl mx-auto p-8 flex flex-col gap-6" data-testid="setup-page">
      <div v-if="stage === 'checking' || stage === 'leaving'" class="flex justify-center p-8" aria-busy="true"><span class="loading loading-spinner loading-md"></span></div>

      <div v-else-if="stage === 'no-such-app'" class="card bg-base-200">
        <div class="card-body items-center text-center">
          <p>There's no such app in this account. It may have been deleted.</p>
          <a class="btn btn-primary btn-sm" :href="scopeUrl(account)" data-testid="setup-to-account">Go to your account</a>
        </div>
      </div>

      <template v-else>
        <header class="sticky top-0 z-10 bg-base-100 py-2 flex flex-col gap-3">
          <h1 class="text-xl font-bold truncate" data-testid="setup-app-title">{{ aboutDisplay(appAbout, app ?? '').name }}</h1>
          <div v-if="stage === 'ready'" role="status" class="alert alert-success alert-soft flex-wrap" data-testid="setup-ready">
            <span class="font-semibold">Your app is ready</span>
            <span class="ml-auto flex flex-wrap gap-2">
              <button v-if="unsaved.length" type="button" class="btn btn-primary btn-sm" :disabled="opening" data-testid="setup-save-and-open" @click="saveAndOpen">Save and open Studio</button>
              <button type="button" class="btn btn-sm" :class="{ 'btn-primary': !unsaved.length }" :disabled="opening" data-testid="setup-open" @click="openStudio">
                {{ unsaved.length ? 'Open Studio without saving' : 'Open Studio' }}
              </button>
            </span>
          </div>
          <template v-else>
            <p v-if="stage !== 'gone-wrong'">
              We're setting up your app's workspace, which takes about three minutes.
              <template v-if="offered.some((p) => p.of !== 'person')">While you wait, you can add a logo or icon and a description.</template>
              Studio opens by itself when it's ready.
            </p>
            <HostWaitProgress :wait="wait" />
          </template>
          <template v-for="(held, of) in names" :key="of">
            <p v-if="held.phase === 'failed'" class="text-sm text-error" role="alert" :data-testid="`setup-held-${of}-error`">
              Could not save “{{ held.name }}” as your {{ of }}'s name: {{ held.error }}
              <button type="button" class="btn btn-xs" :data-testid="`setup-held-${of}-retry`" @click="held.save()">Try again</button>
            </p>
          </template>
        </header>
        <SetupPart v-for="p in offered" :key="p.of" :of="p.of" :part="p.part" @save="savePart(p.part)" />
      </template>
    </div>
  </div>
</template>
