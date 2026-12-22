<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { store, client } from './nebula';
import { ALMANACS_NODE_ID } from './ontology';
import { STAGES, SEASONS, seasonLabel, type StageKey, type SeasonKey } from './almanac';
import EntryPage from './components/EntryPage.vue';
import NewEntryModal from './components/NewEntryModal.vue';
import Sprout from '~icons/lucide/sprout';
import Plus from '~icons/lucide/plus';

// ——— what the person is looking at rides the URL ———
const params = () => new URLSearchParams(location.search);
const entryId = ref<string | null>(params().get('entry'));
const seasonFilter = ref<SeasonKey | null>(params().get('season') as SeasonKey | null);
const newOpen = ref(params().get('new') === '1');

function setParam(changes: Record<string, string | null>) {
  const url = new URL(location.href);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  }
  history.pushState(null, '', url);
  entryId.value = params().get('entry');
  seasonFilter.value = params().get('season') as SeasonKey | null;
  newOpen.value = params().get('new') === '1';
}

const onBack = () => {
  entryId.value = params().get('entry');
  seasonFilter.value = params().get('season') as SeasonKey | null;
  newOpen.value = params().get('new') === '1';
};
onMounted(() => addEventListener('popstate', onBack));
onUnmounted(() => removeEventListener('popstate', onBack));

// ——— this person's own almanac ———
const me = client.claims.sub;

/** The node under `almanacs` that this person holds `admin` on — their own almanac. */
const myNodeId = computed<string | undefined>(() => {
  const nodes = store.resources._OrgNode ?? {};
  return Object.entries(nodes).find(([, n]) => {
    const v = n?.value;
    return v && !n.meta?.deleted && v.parents.includes(ALMANACS_NODE_ID) && v.grants?.[me] === 'admin';
  })?.[0];
});

/** A workspace admin holds no grant, and may make an almanac of their own. */
const mayBegin = computed(() => client.resources.permissionAt(ALMANACS_NODE_ID) === 'admin');
const beginning = ref(false);

async function beginAlmanac() {
  beginning.value = true;
  try {
    await client.orgTree.ensureNode(
      crypto.randomUUID(),
      ALMANACS_NODE_ID,
      `almanac-${me.slice(0, 8)}`,
      'My almanac',
      [{ sub: me, permission: 'admin' }],
    );
  } catch (err) {
    store.lmz.toasts.push({ message: (err as Error).message, color: 'error' });
  } finally {
    beginning.value = false;
  }
}

// ——— the entries ———
const entries = computed(() =>
  myNodeId.value
    ? store.queryCurrent({ typeName: 'Entry', nodeId: myNodeId.value })
    : undefined,
);

const ids = computed(() => entries.value?.ids ?? []);
const readError = computed(() => entries.value?.readError);

const valueOf = (id: string) => store.resources.Entry?.[id]?.value;

const inSeason = (id: string) => {
  const v = valueOf(id);
  if (!v) return false;
  return !seasonFilter.value || v.season === seasonFilter.value;
};

const idsInStage = (stage: StageKey) =>
  ids.value
    .filter((id) => valueOf(id)?.stage === stage && inSeason(id))
    .sort((a, b) => (valueOf(a)?.title ?? '').localeCompare(valueOf(b)?.title ?? ''));

const hasAny = computed(() => ids.value.some(inSeason));
</script>

<template>
  <EntryPage v-if="entryId" :id="entryId" @back="setParam({ entry: null })" />

  <main v-else class="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-12">
    <header class="flex flex-col gap-2">
      <div class="flex items-center gap-2 text-primary">
        <Sprout class="size-5" />
        <span class="text-sm uppercase tracking-widest">Gigi Kaizen</span>
      </div>
      <h1 class="font-display text-3xl font-semibold sm:text-4xl">A seasonal almanac</h1>
      <p class="text-base-content/70">
        Recipes, plants, adventures and memories, kept gently and looked at season by season.
      </p>
    </header>

    <!-- No almanac of their own yet -->
    <div v-if="!myNodeId" class="flex flex-col gap-4">
      <div v-if="mayBegin" class="card bg-base-200">
        <div class="card-body items-start gap-3">
          <h2 class="card-title text-lg">Begin your almanac</h2>
          <p class="text-base-content/70">
            Yours alone — nobody else reads it, and you can keep whatever you like in it.
          </p>
          <button class="btn btn-primary" :disabled="beginning" @click="beginAlmanac">
            {{ beginning ? 'Making a space…' : 'Begin' }}
          </button>
        </div>
      </div>
      <div v-else-if="client.resources.permissionAt(ALMANACS_NODE_ID) === undefined" class="skeleton h-32"></div>
      <div v-else role="alert" class="alert alert-warning">
        You do not have an almanac here yet. Ask whoever set this up to give you one.
      </div>
    </div>

    <template v-else>
      <!-- season browsing -->
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-sm text-base-content/60">Look at</span>
        <button
          class="btn btn-sm"
          :class="!seasonFilter ? 'btn-secondary' : 'btn-ghost border border-base-300'"
          @click="setParam({ season: null })"
        >
          Everything
        </button>
        <button
          v-for="season in SEASONS"
          :key="season.key"
          :data-season="season.key"
          class="btn btn-sm"
          :class="seasonFilter === season.key ? 'border' : 'btn-ghost border border-base-300'"
          :style="
            seasonFilter === season.key
              ? {
                  backgroundColor: 'var(--season-wash)',
                  borderColor: 'var(--season-ink)',
                  color: 'var(--season-ink)',
                }
              : undefined
          "
          @click="setParam({ season: season.key })"
        >
          {{ season.label }}
        </button>
      </div>

      <div v-if="readError" role="alert" class="alert alert-warning">
        {{ readError.message }}
      </div>

      <div v-else-if="!entries?.ids" class="flex flex-col gap-4">
        <div class="skeleton h-24 w-full"></div>
        <div class="skeleton h-24 w-full"></div>
      </div>

      <template v-else>
        <div class="flex flex-col items-start gap-3">
          <button class="btn btn-primary gap-2" @click="setParam({ new: '1' })">
            <Plus class="size-4" />
            Write something down
          </button>
        </div>

        <p v-if="!hasAny" class="rounded-box bg-base-200 px-5 py-6 text-base-content/70">
          Nothing here just now. When something catches your eye — a recipe someone mentioned, a
          thing you would like to grow — write it down and let it sit in <em>Imagine</em>.
        </p>

        <section v-for="stage in STAGES" :key="stage.key" class="flex flex-col gap-3">
          <template v-if="idsInStage(stage.key).length > 0">
            <div class="flex flex-col gap-1">
              <h2 class="font-display text-xl">{{ stage.label }}</h2>
              <p class="text-sm text-base-content/60">{{ stage.line }}</p>
            </div>
            <ul class="flex flex-col gap-3">
              <li v-for="id in idsInStage(stage.key)" :key="id">
                <button
                  class="card w-full border text-left transition hover:brightness-95"
                  :data-season="valueOf(id)?.season"
                  :style="{ backgroundColor: 'var(--season-wash)', borderColor: 'var(--season-line)' }"
                  @click="setParam({ entry: id })"
                >
                  <div class="card-body gap-2 p-4 sm:p-5">
                    <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <span class="font-display text-lg">{{ valueOf(id)?.title ?? '…' }}</span>
                      <span
                        v-if="valueOf(id)?.season"
                        class="badge badge-outline badge-sm"
                        :style="{ borderColor: 'var(--season-ink)', color: 'var(--season-ink)' }"
                      >
                        {{ seasonLabel(valueOf(id)?.season) }}
                      </span>
                    </div>
                    <p v-if="valueOf(id)?.by || valueOf(id)?.from" class="text-sm text-base-content/60">
                      <span v-if="valueOf(id)?.by">{{ valueOf(id)?.by }}</span>
                      <span v-if="valueOf(id)?.by && valueOf(id)?.from"> · </span>
                      <span v-if="valueOf(id)?.from">{{ valueOf(id)?.from }}</span>
                    </p>
                  </div>
                </button>
              </li>
            </ul>
          </template>
        </section>
      </template>
    </template>
  </main>

  <NewEntryModal
    v-if="newOpen && myNodeId"
    :almanac-node-id="myNodeId"
    @close="setParam({ new: null })"
    @created="(id) => setParam({ new: null, entry: id })"
  />
</template>
