<script setup lang="ts">
import { computed, ref } from 'vue';
import { isPermissionDeniedError } from '@lumenize/resources/frontend';
import { client, store } from '../nebula';
import { route, go, hrefFor } from '../route';
import { SEASONS, currentSeason, guessHemisphere, isSeason, stageLabel, type Hemisphere, type Season } from '../almanac';
import StageIcon from './StageIcon.vue';
import CycleRing from './CycleRing.vue';
import SeasonIcon from './SeasonIcon.vue';

const props = defineProps<{ almanacId: string; canWrite: boolean }>();

const recipes = store.queryCurrent({ typeName: 'Recipe', nodeId: props.almanacId });

// Read here so the name is in hand when a recipe is begun.
const myName = computed(() => store.lmz.profiles[client.claims.profileId]?.value?.name ?? '');

// The almanac's own settings: one resource under a fresh id, kept at the almanac's node.
// (An id names one resource of any type, so it must never reuse the almanac node's id.)
const settings = store.queryCurrent({ typeName: 'AlmanacSettings', nodeId: props.almanacId });
const settingsId = computed(() => settings.ids?.[0]);
// Which half of the world the seasons follow: the keeper's choice, or else a guess from this device's time zone.
const guessed = guessHemisphere();
const hemisphere = computed<Hemisphere>(() =>
  (settingsId.value ? store.resources.AlmanacSettings[settingsId.value]?.value?.hemisphere : undefined) ?? guessed,
);

async function setHemisphere(event: Event) {
  const choice = (event.target as HTMLSelectElement).value === 'southern' ? 'southern' : 'northern';
  const existing = settingsId.value ? store.resources.AlmanacSettings[settingsId.value]?.value : undefined;
  if (existing) {
    existing.hemisphere = choice;
    return;
  }
  try {
    await client.resources.transaction({
      [crypto.randomUUID()]: {
        op: 'create',
        typeName: 'AlmanacSettings',
        nodeId: props.almanacId,
        value: { hemisphere: choice },
      },
    });
  } catch (err) {
    store.lmz.toasts.push({ message: `That could not be kept: ${(err as Error).message}`, color: 'error' });
  }
}

// The almanac opens on the season we're in now; "all" in the URL shows every season.
const nowSeason = computed(() => currentSeason(hemisphere.value));
const filter = computed<Season | null>(() =>
  route.season === 'all' ? null : isSeason(route.season) ? route.season : nowSeason.value,
);
// The seasons in the order the year turns, starting from this one.
const seasonsFromNow = computed(() => {
  const i = SEASONS.findIndex((s) => s.key === nowSeason.value);
  return [...SEASONS.slice(i), ...SEASONS.slice(0, i)];
});

const groups = computed(() => {
  const ids = recipes.ids;
  if (!ids) return undefined;
  const nameOf = (id: string) => store.resources.Recipe[id]?.value?.name ?? '';
  return seasonsFromNow.value.filter((s) => !filter.value || s.key === filter.value)
    .map((s) => ({
      season: s,
      ids: ids
        .filter((id) => store.resources.Recipe[id]?.value?.season === s.key)
        .sort((a, b) => nameOf(a).localeCompare(nameOf(b))),
    }))
    .filter((g) => g.ids.length > 0);
});

const newName = ref('');
// The season a new recipe is begun in: this season, until the keeper picks another.
const pickedSeason = ref<Season | null>(null);
const newSeason = computed(() => pickedSeason.value ?? nowSeason.value);
function pickSeason(event: Event) {
  const v = (event.target as HTMLSelectElement).value;
  if (isSeason(v)) pickedSeason.value = v;
}
const beginning = ref(false);

async function begin() {
  const name = newName.value.trim();
  if (!name || beginning.value) return;
  beginning.value = true;
  const id = crypto.randomUUID();
  try {
    await client.resources.transaction({
      [id]: {
        op: 'create',
        typeName: 'Recipe',
        nodeId: props.almanacId,
        value: {
          name,
          season: newSeason.value,
          year: new Date().getFullYear(),
          stage: 'imagining',
          turns: [{ stage: 'imagining', at: new Date().toISOString() }],
          ingredients: [],
          pages: { imagining: '', learning: '', preparing: '', remembering: '', reflecting: '' },
          author: { name: myName.value, profileId: client.claims.profileId },
        },
      },
    });
    newName.value = '';
    go({ recipe: id, page: null });
  } catch (err) {
    store.lmz.toasts.push({ message: `That recipe could not be added: ${(err as Error).message}`, color: 'error' });
  } finally {
    beginning.value = false;
  }
}

function openRecipe(id: string) {
  go({ recipe: id, page: null, round: null });
}
</script>

<template>
  <section class="flex flex-col gap-6">
    <!-- Season filter -->
    <nav class="flex flex-wrap gap-2" aria-label="Seasons">
      <a
        v-for="s in seasonsFromNow"
        :key="s.key"
        :href="hrefFor({ season: s.key === nowSeason ? null : s.key })"
        class="btn btn-sm"
        :class="filter === s.key ? 'btn-primary' : 'btn-ghost'"
        @click.prevent="go({ season: s.key === nowSeason ? null : s.key })"
      >
        <SeasonIcon :season="s.key" class="size-4" />
        {{ s.label }}
        <span v-if="s.key === nowSeason" class="text-xs italic opacity-70">· now</span>
      </a>
      <a
        :href="hrefFor({ season: 'all' })"
        class="btn btn-sm"
        :class="filter ? 'btn-ghost' : 'btn-primary'"
        @click.prevent="go({ season: 'all' })"
      >All seasons</a>
    </nav>

    <!-- Begin a new recipe -->
    <form
      v-if="canWrite"
      class="card bg-base-200 border border-base-300"
      @submit.prevent="begin"
    >
      <div class="card-body gap-3 p-4 sm:p-6">
        <h2 class="font-display text-lg">A recipe you're dreaming of</h2>
        <div class="flex flex-col gap-2 sm:flex-row">
          <input
            v-model="newName"
            class="input w-full sm:flex-1"
            placeholder="Grandma's plum cake, wild garlic pesto…"
            aria-label="Recipe name"
          />
          <select :value="newSeason" class="select w-full sm:w-40" aria-label="Season" @change="pickSeason">
            <option v-for="s in SEASONS" :key="s.key" :value="s.key">{{ s.label }}</option>
          </select>
          <button type="submit" class="btn btn-primary" :disabled="!newName.trim() || beginning">
            <StageIcon stage="imagining" class="size-4" />
            Begin imagining
          </button>
        </div>
      </div>
    </form>

    <!-- The recipes, by season -->
    <div v-if="isPermissionDeniedError(recipes.readError)" role="alert" class="alert alert-warning">
      This almanac, {{ store.resources._OrgNode[recipes.readError.nodeId]?.value?.label ?? 'this almanac' }}, is not open to you.
      Ask its keeper to share it with you.
    </div>
    <div v-else-if="recipes.readError" role="alert" class="alert alert-error">{{ recipes.readError.message }}</div>
    <div v-else-if="!groups" class="flex flex-col gap-3">
      <div class="skeleton h-6 w-32"></div>
      <div class="skeleton h-24 w-full"></div>
      <div class="skeleton h-24 w-full"></div>
    </div>
    <p v-else-if="recipes.ids?.length === 0" class="text-base-content/70 italic py-8 text-center">
      Your almanac is waiting for its first recipe.
    </p>
    <p v-else-if="groups.length === 0" class="text-base-content/70 italic py-8 text-center">
      <template v-if="filter === nowSeason">
        Nothing tucked into this {{ SEASONS.find((s) => s.key === filter)?.label.toLowerCase() }} yet. The other seasons are a tap away above.
      </template>
      <template v-else>Nothing tucked into {{ SEASONS.find((s) => s.key === filter)?.label.toLowerCase() }} yet.</template>
    </p>
    <div v-else class="flex flex-col gap-8">
      <section v-for="g in groups" :key="g.season.key" class="flex flex-col gap-3">
        <h2 class="font-display text-xl flex items-center gap-2 text-secondary">
          <SeasonIcon :season="g.season.key" class="size-5" />
          {{ g.season.label }}
        </h2>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <a
            v-for="id in g.ids"
            :key="id"
            :href="hrefFor({ recipe: id, page: null })"
            class="card bg-base-100 border border-base-300 shadow-sm hover:shadow-md transition-shadow min-w-0"
            @click.prevent="openRecipe(id)"
          >
            <div v-if="store.resources.Recipe[id]?.value" class="card-body gap-2 p-4">
              <h3 class="font-display text-lg break-words">{{ store.resources.Recipe[id].value.name }}</h3>
              <p class="flex items-center gap-2 text-sm text-primary">
                <StageIcon :stage="store.resources.Recipe[id].value.stage" class="size-4" />
                {{ stageLabel(store.resources.Recipe[id].value.stage) }}
                <span class="text-base-content/50">· {{ store.resources.Recipe[id].value.year }}</span>
              </p>
              <p v-if="store.resources.Recipe[id].value.author?.name" class="text-sm text-base-content/70 break-words">
                Written by {{ store.resources.Recipe[id].value.author.name }}
              </p>
            </div>
            <div v-else class="card-body p-4"><div class="skeleton h-12 w-full"></div></div>
          </a>
        </div>
      </section>
    </div>

    <footer class="flex flex-col items-center gap-4 border-t border-base-300 pt-6">
      <CycleRing />
      <label class="flex flex-wrap items-center justify-center gap-2 text-sm text-base-content/70 italic text-center">
        <span>The seasons here follow the</span>
        <select
          class="select select-sm w-auto not-italic"
          aria-label="Hemisphere"
          :value="hemisphere"
          :disabled="!canWrite"
          @change="setHemisphere"
        >
          <option value="northern">northern hemisphere</option>
          <option value="southern">southern hemisphere</option>
        </select>
      </label>
    </footer>
  </section>
</template>
