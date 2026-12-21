<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { isPermissionDeniedError, ROOT_NODE_ID } from '@lumenize/resources/frontend';
import { client, store } from './nebula';
import { ALMANACS_NODE_ID } from './ontology';
import {
  ACTIVE_KINDS, KINDS, STAGES, TUCKED_KINDS, currentSeason, kindLabel, seasonLabel, type Kind,
} from './almanac';
import EntryCard from './components/EntryCard.vue';
import EntryDetail from './components/EntryDetail.vue';
import NewEntry from './components/NewEntry.vue';

/* What the keeper is looking at rides the URL: which almanac, which notebook, and the
   entry they have open. Back closes the entry, and a shared link lands on the same page. */
const readUrl = () => {
  const params = new URLSearchParams(location.search);
  return {
    almanac: params.get('almanac'),
    kind: params.get('kind') as Kind | null,
    entry: params.get('entry'),
    creating: params.get('new') === '1',
  };
};
const url = ref(readUrl());
const onBack = () => { url.value = readUrl(); };
onMounted(() => addEventListener('popstate', onBack));
onUnmounted(() => removeEventListener('popstate', onBack));

function go(next: { almanac?: string | null; kind?: Kind | null; entry?: string | null; creating?: boolean }) {
  const u = new URL(location.href);
  if (next.almanac !== undefined) {
    if (next.almanac) u.searchParams.set('almanac', next.almanac);
    else u.searchParams.delete('almanac');
  }
  if (next.kind !== undefined) {
    if (next.kind) u.searchParams.set('kind', next.kind);
    else u.searchParams.delete('kind');
  }
  if (next.entry !== undefined) {
    if (next.entry) u.searchParams.set('entry', next.entry);
    else u.searchParams.delete('entry');
  }
  if (next.creating !== undefined) {
    if (next.creating) u.searchParams.set('new', '1');
    else u.searchParams.delete('new');
  }
  history.pushState(null, '', u);
  url.value = readUrl();
}

/* Everyone's almanac hangs under the shelf node the app's code names. A person's own
   almanac is the one they hold `admin` on — a grant, not a field, so it stays true. */
const me = client.claims.sub;
const almanacs = computed(() =>
  Object.entries(store.resources._OrgNode ?? {})
    .filter(([, n]) => n?.value?.parents?.includes(ALMANACS_NODE_ID) && !n.meta?.deleted)
    .map(([id, n]) => ({ id, label: n.value.label }))
    .sort((a, b) => a.label.localeCompare(b.label)),
);
const myAlmanacId = computed(
  () => almanacs.value.find((a) => store.resources._OrgNode[a.id]?.value?.grants?.[me] === 'admin')?.id,
);
const isWorkspaceAdmin = computed(() => client.resources.permissionAt(ROOT_NODE_ID) === 'admin');

/* The almanacs this person may open: their own, and — for whoever looks after the
   workspace — every one of them. */
const openable = computed(() =>
  almanacs.value.filter((a) => {
    const p = client.resources.permissionAt(a.id);
    return p === 'read' || p === 'write' || p === 'admin';
  }),
);

/* The almanac on screen: the one the URL names, else their own, else the first one
   they may open. Someone who looks after the workspace has no almanac of their own
   until they make one, and the page must not stop there — it opens one of the others
   rather than telling them there is nothing while the switcher above lists them. */
const viewId = computed(() => {
  const named = url.value.almanac;
  if (named && openable.value.some((a) => a.id === named)) return named;
  return myAlmanacId.value ?? openable.value[0]?.id;
});
const viewLabel = computed(() => almanacs.value.find((a) => a.id === viewId.value)?.label ?? 'the almanac');

/* One live query over the almanac on screen. `ids` is undefined until the answer. */
const entries = computed(() => {
  const nodeId = viewId.value;
  if (!nodeId) return undefined;
  return store.queryCurrent({ typeName: 'Entry', nodeId, allowScan: true });
});

const stageOrder = (stage: string) => STAGES.findIndex((s) => s.key === stage);

/* Recipes are being taken all the way round the cycle first, so the other three
   notebooks are tucked away. Nothing written in them is lost — it is still there,
   and comes back when those notebooks are let out again. */
const isOpen = (kind: Kind | undefined) => !!kind && ACTIVE_KINDS.includes(kind);

/** The notebook on screen: the one in the URL, if it is one of the open ones. */
const kindOnScreen = computed<Kind | null>(() =>
  url.value.kind && isOpen(url.value.kind) ? url.value.kind : null,
);

/** Everything in an open notebook, filtered by the notebook in the URL, in the cycle's order. */
const shown = computed(() => {
  const ids = entries.value?.ids;
  if (!ids) return undefined;
  const kind = kindOnScreen.value;
  return ids
    .filter((id) => isOpen(store.resources.Entry[id]?.value?.kind))
    .filter((id) => !kind || store.resources.Entry[id]?.value?.kind === kind)
    .sort((a, b) => {
      const av = store.resources.Entry[a]?.value;
      const bv = store.resources.Entry[b]?.value;
      if (!av || !bv) return 0;
      return stageOrder(av.stage) - stageOrder(bv.stage) || av.title.localeCompare(bv.title);
    });
});

/** The stages that have something in them, so an empty stage is not a scolding. */
const stagesWithEntries = computed(() => {
  const ids = shown.value ?? [];
  const present = new Set(ids.map((id) => store.resources.Entry[id]?.value?.stage));
  return STAGES.filter((s) => present.has(s.key));
});

const countOf = (kind: Kind) =>
  (entries.value?.ids ?? []).filter((id) => store.resources.Entry[id]?.value?.kind === kind).length;

/** How many things are tucked away in the notebooks not open yet, so the page can say
    they are safe rather than let them vanish without a word. */
const tuckedCount = computed(() =>
  (entries.value?.ids ?? []).filter((id) => TUCKED_KINDS.includes(store.resources.Entry[id]?.value?.kind as Kind)).length,
);
const openCount = computed(() => shown.value?.length ?? 0);
const tuckedNames = computed(() =>
  KINDS.filter((k) => TUCKED_KINDS.includes(k.key)).map((k) => k.plural.toLowerCase()),
);

const season = currentSeason();
const seasonWord = seasonLabel(season);

/* What this person may do at the almanac on screen. `undefined` until the page holds the
   tree, `null` where they hold nothing. A workspace admin answers 'admin' and holds no
   grant, so this is the only correct test — never the node's `grants`. */
const permission = computed(() => (viewId.value ? client.resources.permissionAt(viewId.value) : null));
const canWrite = computed(() => permission.value === 'write' || permission.value === 'admin');
const refusal = computed(() => {
  const err = entries.value?.readError;
  if (!err) return undefined;
  return isPermissionDeniedError(err)
    ? 'This almanac is kept on a shelf you cannot reach yet. Ask whoever looks after the workspace to share it with you.'
    : err.message;
});

const myName = computed(() => store.lmz.profiles[client.claims.profileId]?.value?.name ?? 'My almanac');
const making = ref(false);

/** Someone who looks after the workspace holds no almanac of their own until they make one. */
async function makeMyAlmanac() {
  making.value = true;
  try {
    const id = crypto.randomUUID();
    await client.orgTree.ensureNode(id, ALMANACS_NODE_ID, `almanac-${id.slice(0, 8)}`, myName.value, [
      { sub: me, permission: 'admin' },
    ]);
    go({ almanac: id });
  } catch {
    store.lmz.toasts.push({ message: 'Could not make an almanac just now. Try again in a moment.', color: 'error' });
  } finally {
    making.value = false;
  }
}
</script>

<template>
  <div class="min-h-screen bg-base-200">
    <div class="mx-auto max-w-5xl px-4 py-8 sm:px-6 md:py-12">
      <!-- The notebook's cover -->
      <header class="mb-8 md:mb-12">
        <p class="text-sm uppercase tracking-[0.2em] text-primary/70 mb-2">{{ seasonWord }}</p>
        <h1 class="text-4xl sm:text-5xl leading-tight">Gigi Kaizen</h1>
        <p class="mt-3 max-w-xl text-base-content/70 leading-relaxed">
          A seasonal almanac. Keep what you are growing, cooking, going to and remembering — and let each
          thing move along its own cycle, in its own time.
        </p>

        <div class="mt-6 flex flex-wrap items-center gap-3">
          <button v-if="canWrite" type="button" class="btn btn-primary" @click="go({ creating: true })">
            Write something down
          </button>
          <span class="text-sm text-base-content/50">
            {{ shown ? `${openCount} ${openCount === 1 ? 'thing' : 'things'} kept` : '' }}
          </span>
        </div>
      </header>

      <!-- Whose almanac is on screen. The row lists almanacs only; an offer to start one
           of your own sits apart from it, so it can never read as a fact about someone
           else's almanac. -->
      <div v-if="openable.length > 1 || (isWorkspaceAdmin && !myAlmanacId)" class="mb-6">
        <nav v-if="openable.length > 1" class="flex flex-wrap items-center gap-2" aria-label="Almanacs">
          <span class="text-xs uppercase tracking-wide text-base-content/40 mr-1">Almanacs</span>
          <button
            v-for="a in openable"
            :key="a.id"
            type="button"
            class="btn btn-sm"
            :class="viewId === a.id ? 'btn-neutral' : 'btn-ghost border border-base-300'"
            @click="go({ almanac: a.id, entry: null })"
          >
            {{ a.label }}
          </button>
        </nav>
        <p
          v-if="isWorkspaceAdmin && !myAlmanacId"
          class="mt-3 flex flex-wrap items-center gap-2 text-sm text-base-content/50"
        >
          <span>You haven't got an almanac of your own yet.</span>
          <button
            type="button"
            class="btn btn-sm btn-ghost border border-dashed border-base-300"
            :disabled="making"
            @click="makeMyAlmanac"
          >
            {{ making ? 'Making it…' : 'Make my own almanac' }}
          </button>
        </p>
      </div>

      <!-- Nothing open to them at all: no almanac of their own, and none to read either -->
      <div v-if="!viewId" class="card bg-base-100 border border-base-300">
        <div class="card-body items-center text-center py-14">
          <template v-if="isWorkspaceAdmin">
            <h2 class="text-xl">Your own almanac</h2>
            <p class="text-base-content/60 max-w-md">
              There are no almanacs on the shelf yet, and you look after the workspace — shall we start one
              for you?
            </p>
            <button type="button" class="btn btn-primary mt-3" :disabled="making" @click="makeMyAlmanac">
              {{ making ? 'Making it…' : 'Make my almanac' }}
            </button>
          </template>
          <template v-else>
            <h2 class="text-xl">Your almanac isn't here yet</h2>
            <p class="text-base-content/60 max-w-md">
              Every keeper has one of their own. Ask whoever looks after the workspace to make yours, and it
              will be waiting here.
            </p>
          </template>
        </div>
      </div>

      <!-- An entry, opened by the URL: it takes the place of the list, as a page in the
           notebook, so the whole of it is there to read. Back closes it. -->
      <EntryDetail
        v-else-if="url.entry"
        :id="url.entry"
        :my-node-id="myAlmanacId"
        @close="go({ entry: null })"
      />

      <template v-else>
        <!-- The notebooks open for now — Recipes, while the others are tucked away -->
        <nav class="flex flex-wrap gap-2 mb-3" aria-label="Notebooks">
          <!-- "Everything" only means something once more than one notebook is open -->
          <button
            v-if="ACTIVE_KINDS.length > 1"
            type="button"
            class="btn btn-sm"
            :class="!kindOnScreen ? 'btn-neutral' : 'btn-ghost border border-base-300'"
            @click="go({ kind: null })"
          >
            Everything
          </button>
          <button
            v-for="k in KINDS.filter((k) => isOpen(k.key))"
            :key="k.key"
            type="button"
            class="btn btn-sm"
            :class="url.kind === k.key ? 'btn-neutral' : 'btn-ghost border border-base-300'"
            @click="go({ kind: k.key })"
          >
            {{ k.plural }}
            <span v-if="entries?.ids" class="opacity-60">{{ countOf(k.key) }}</span>
          </button>
        </nav>

        <!-- Nothing written is lost when a notebook is tucked away -->
        <p v-if="tuckedCount > 0" class="text-sm text-base-content/50 mb-8">
          {{ tuckedCount }} {{ tuckedCount === 1 ? 'thing is' : 'things are' }} tucked away in
          {{ tuckedNames.join(', ') }} for now — kept safe, and back when those notebooks open again.
        </p>
        <div v-else class="mb-8"></div>

        <!-- Refused, loading, empty, or the almanac itself -->
        <div v-if="refusal" role="alert" class="alert alert-warning">
          <span>{{ refusal }}</span>
        </div>

        <div v-else-if="!shown" class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div v-for="n in 4" :key="n" class="skeleton h-36 rounded-box"></div>
        </div>

        <div v-else-if="shown.length === 0" class="card bg-base-100 border border-dashed border-base-300">
          <div class="card-body items-center text-center py-14">
            <h2 class="text-xl">
              {{ kindOnScreen ? `No ${kindLabel(kindOnScreen).toLowerCase()}s yet` : 'A blank page' }}
            </h2>
            <p class="text-base-content/60 max-w-sm">
              {{
                kindOnScreen
                  ? 'When one comes along, write it down and it will settle in here.'
                  : tuckedCount > 0
                    ? 'Nothing in the recipes yet. The other notebooks are tucked away for now — start with one small thing here.'
                    : 'Nothing is kept yet. Start with one small thing — a soup, a seed, a walk.'
              }}
            </p>
            <button v-if="canWrite" type="button" class="btn btn-primary mt-3" @click="go({ creating: true })">
              Write something down
            </button>
          </div>
        </div>

        <div v-else class="flex flex-col gap-10">
          <section v-for="s in stagesWithEntries" :key="s.key">
            <div class="flex items-baseline gap-3 mb-4">
              <h2 class="text-2xl">{{ s.label }}</h2>
              <span class="text-sm text-base-content/50">{{ s.line }}</span>
            </div>
            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <EntryCard
                v-for="id in shown.filter((i) => store.resources.Entry[i]?.value?.stage === s.key)"
                :key="id"
                :id="id"
                @open="(entryId) => go({ entry: entryId })"
              />
            </div>
          </section>
        </div>
      </template>

      <footer class="mt-16 text-center text-sm text-base-content/40">
        Take your time. Nothing here is late.
      </footer>
    </div>

    <!-- Writing something new -->
    <NewEntry v-if="url.creating && viewId" :node-id="viewId" @close="go({ creating: false })" />
  </div>
</template>
