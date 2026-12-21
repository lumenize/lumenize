<script setup lang="ts">
import { computed, ref } from 'vue';
import { isPermissionDeniedError } from '@lumenize/resources/frontend';
import Plus from '~icons/lucide/plus';
import { client, store } from '../nebula';
import { STAGES, STAGE_INFO, niceDate } from '../stages';
import { go } from '../url';
import NewRecipeForm from './NewRecipeForm.vue';
import { SEASON_LABEL, SEASON_TINT, seasonOn, seasonLook, hemisphereOf, setHemisphere, type Hemisphere, type Season } from '../seasons';

const props = defineProps<{ nodeId: string; mine: boolean; label: string }>();

const recipes = computed(() => store.queryCurrent({ typeName: 'Recipe', nodeId: props.nodeId }));
const canWrite = computed(() => ['write', 'admin'].includes(client.resources.permissionAt(props.nodeId) ?? ''));
const adding = ref(false);

const now = new Date();
const greeting = (() => {
  const h = now.getHours();
  if (h < 5) return 'A quiet night';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
})();
const today = now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

// Each almanac keeps its own half of the world, so its seasons follow its keeper.
const hemisphere = computed(() => hemisphereOf(props.nodeId));
const seasonKey = computed<Season | null>(() => hemisphere.value ? seasonOn(now, hemisphere.value) : null);
const season = computed(() => seasonKey.value ? SEASON_LABEL[seasonKey.value] : null);
function lookOf(id: string): Season | null {
  return seasonLook(store.resources.Recipe[id]?.value?.seasons, seasonKey.value);
}
// Recipes that belong to this season: their time has come round again. No order of urgency.
const inSeason = computed(() => {
  const s = seasonKey.value;
  if (!s || !ordered.value) return [];
  return ordered.value
    .filter((id) => store.resources.Recipe[id]?.value?.seasons?.includes(s))
    .sort((a, b) => (store.resources.Recipe[a]?.value?.title ?? '').localeCompare(store.resources.Recipe[b]?.value?.title ?? ''));
});
const SEASON_WORDS: Record<Season, string> = {
  winter: 'Warm kitchens and long evenings. These belong to the cold months.',
  spring: 'First green things. These belong to the fresh months.',
  summer: 'Long light and full baskets. These belong to the warm months.',
  autumn: 'Harvest and woodsmoke. These belong to the turning months.',
};
const hemisphereError = ref<string>();
async function pickHemisphere(e: Event) {
  hemisphereError.value = undefined;
  try {
    await setHemisphere(props.nodeId, (e.target as HTMLSelectElement).value as Hemisphere);
  } catch (err) {
    hemisphereError.value = (err as Error).message;
  }
}

function lastTended(id: string): number {
  const h = store.resources.Recipe[id]?.value?.history;
  const at = h?.[h.length - 1]?.arrivedAt;
  const t = at ? new Date(at as unknown as string).getTime() : 0;
  return Number.isNaN(t) ? 0 : t;
}

// Everything in the almanac, the most recently tended first.
const ordered = computed(() => {
  const ids = recipes.value.ids;
  if (!ids) return undefined;
  return [...ids].sort((a, b) => lastTended(b) - lastTended(a));
});
const lately = computed(() => ordered.value?.slice(0, 3) ?? []);
const resting = computed(() => ordered.value?.slice(3) ?? []);

function latestNote(id: string): string | null {
  const h = store.resources.Recipe[id]?.value?.history;
  const note = h?.[h.length - 1]?.note?.trim();
  return note ? note : null;
}
function tendedOn(id: string): string | null {
  const h = store.resources.Recipe[id]?.value?.history;
  return niceDate(h?.[h.length - 1]?.arrivedAt);
}

// The five stages placed round a circle, starting at the top.
const ring = STAGES.map((stage, i) => {
  const angle = (i / STAGES.length) * 2 * Math.PI - Math.PI / 2;
  return { stage, left: `${50 + 38 * Math.cos(angle)}%`, top: `${50 + 38 * Math.sin(angle)}%` };
});
function hasAny(stage: string): boolean {
  return !!recipes.value.ids?.some((id) => store.resources.Recipe[id]?.value?.stage === stage);
}
</script>

<template>
  <section class="flex flex-col gap-6">
    <div class="flex flex-wrap items-end gap-3">
      <div class="min-w-0">
        <p class="text-sm text-base-content/60">
          {{ today }}<template v-if="season"> · <span class="font-medium text-base-content/80">{{ season }}</span></template>
        </p>
        <h1 class="text-2xl font-bold">{{ greeting }}</h1>
        <p class="text-base-content/70">
          {{ mine ? "Here's what's in your almanac right now." : `Here's what's in ${label} right now.` }}
        </p>
        <div class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-base-content/60">
          <span>{{ mine ? 'Your almanac' : 'This almanac' }} keeps the seasons of the</span>
          <select v-if="canWrite && hemisphere" class="select select-xs w-auto" :value="hemisphere" aria-label="Half of the world" @change="pickHemisphere">
            <option value="northern">northern</option>
            <option value="southern">southern</option>
          </select>
          <span v-else class="font-medium">{{ hemisphere ?? 'northern' }}</span>
          <span>half of the world.</span>
          <span v-if="hemisphereError" role="alert" class="text-error">{{ hemisphereError }}</span>
        </div>
      </div>
      <button v-if="canWrite && !adding" class="btn btn-primary ml-auto" @click="adding = true">
        <Plus class="size-4" /> Add a recipe
      </button>
    </div>

    <NewRecipeForm v-if="adding" :node-id="nodeId" @close="adding = false" />

    <div v-if="isPermissionDeniedError(recipes.readError)" role="alert" class="alert alert-warning">
      You can't open {{ store.resources._OrgNode[recipes.readError.nodeId]?.value?.label ?? 'this almanac' }}.
      Ask whoever looks after Gigi Kaizen to share it with you.
    </div>
    <div v-else-if="recipes.readError" role="alert" class="alert alert-warning">{{ recipes.readError.message }}</div>
    <div v-else-if="!ordered" class="flex flex-col gap-4">
      <div class="skeleton h-32 w-full"></div>
      <div class="skeleton h-24 w-full"></div>
    </div>
    <div v-else-if="ordered.length === 0 && !adding" class="card bg-base-100">
      <div class="card-body items-center text-center">
        <p class="text-lg">Your almanac is waiting, open at a fresh page.</p>
        <p class="text-base-content/70">A dish you've been dreaming of is a lovely place to start.</p>
      </div>
    </div>
    <template v-else>
      <div v-if="inSeason.length && seasonKey" class="card bg-base-100" :class="SEASON_TINT[seasonKey]">
        <div class="card-body gap-3 p-5">
          <div>
            <h2 class="text-lg font-semibold">Their time has come round again</h2>
            <p class="text-sm text-base-content/60">{{ SEASON_WORDS[seasonKey] }} Here if you'd like them, and happy to wait if not.</p>
          </div>
          <ul class="flex flex-wrap gap-2">
            <li v-for="id in inSeason" :key="id">
              <a
                :href="`?recipe=${id}`"
                class="flex flex-col rounded-box bg-base-100 px-3 py-2 hover:bg-base-200"
                @click.prevent="go({ recipe: id })"
              >
                <span class="font-medium break-words">{{ store.resources.Recipe[id]?.value?.title || 'Untitled' }}</span>
                <span v-if="store.resources.Recipe[id]?.value?.stage" class="text-xs text-base-content/60">
                  resting in {{ STAGE_INFO[store.resources.Recipe[id]!.value!.stage].label.toLowerCase() }}
                </span>
              </a>
            </li>
          </ul>
        </div>
      </div>

      <div v-if="lately.length" class="card bg-base-100">
        <div class="card-body gap-3 p-5">
          <div>
            <h2 class="text-lg font-semibold">On the kitchen table lately</h2>
            <p class="text-sm text-base-content/60">The recipes you've been with most recently.</p>
          </div>
          <ul class="flex flex-col gap-2">
            <li v-for="id in lately" :key="id">
              <a
                :href="`?recipe=${id}`"
                class="flex flex-col gap-1 rounded-box px-3 py-2 hover:bg-base-200"
                :class="lookOf(id) ? SEASON_TINT[lookOf(id)!] : ''"
                @click.prevent="go({ recipe: id })"
              >
                <span class="flex flex-wrap items-baseline gap-x-2">
                  <span class="font-medium break-words">{{ store.resources.Recipe[id]?.value?.title || 'Untitled' }}</span>
                  <span class="text-sm text-base-content/60">by {{ store.resources.Recipe[id]?.value?.writtenBy }}</span>
                </span>
                <span class="text-sm text-base-content/70">
                  <span v-if="store.resources.Recipe[id]?.value?.stage" class="badge badge-ghost badge-sm mr-1">
                    {{ STAGE_INFO[store.resources.Recipe[id]!.value!.stage].label }}
                  </span>
                  <span v-if="tendedOn(id)">since {{ tendedOn(id) }}</span>
                </span>
                <span v-if="latestNote(id)" class="line-clamp-2 text-sm italic text-base-content/60 break-words">
                  “{{ latestNote(id) }}”
                </span>
              </a>
            </li>
          </ul>
        </div>
      </div>

      <div class="card bg-base-100">
        <div class="card-body gap-3 p-5">
          <div>
            <h2 class="text-lg font-semibold">The cycle</h2>
            <p class="text-sm text-base-content/60">Round and round, season after season. Tap a stage to look closer.</p>
          </div>
          <div class="relative mx-auto aspect-square w-full max-w-72">
            <div class="absolute inset-[12%] rounded-full border-2 border-dashed border-base-300"></div>
            <a
              v-for="r in ring"
              :key="r.stage"
              :href="`?view=stages`"
              class="btn btn-sm absolute -translate-x-1/2 -translate-y-1/2 rounded-full"
              :class="hasAny(r.stage)
                ? 'btn-primary shadow-sm'
                : 'border border-dashed border-base-300 bg-base-100 font-normal text-base-content/50 shadow-none'"
              :title="hasAny(r.stage) ? 'Something is resting here' : 'Nothing here just now'"
              :style="{ left: r.left, top: r.top }"
              @click.prevent="go({ view: 'stages', recipe: null })"
            >{{ STAGE_INFO[r.stage].label }}</a>
          </div>
        </div>
      </div>

      <div v-if="resting.length" class="card bg-base-100">
        <div class="card-body gap-3 p-5">
          <div>
            <h2 class="text-lg font-semibold">Resting in your almanac</h2>
            <p class="text-sm text-base-content/60">Each one waits where it is for as long as it likes.</p>
          </div>
          <ul class="flex flex-col gap-1">
            <li v-for="id in resting" :key="id">
              <a
                :href="`?recipe=${id}`"
                class="flex flex-wrap items-baseline gap-x-2 rounded-box px-3 py-2 hover:bg-base-200"
                :class="lookOf(id) ? SEASON_TINT[lookOf(id)!] : ''"
                @click.prevent="go({ recipe: id })"
              >
                <span class="font-medium break-words">{{ store.resources.Recipe[id]?.value?.title || 'Untitled' }}</span>
                <span v-if="store.resources.Recipe[id]?.value?.stage" class="text-sm text-base-content/60">
                  {{ STAGE_INFO[store.resources.Recipe[id]!.value!.stage].label.toLowerCase() }}
                </span>
              </a>
            </li>
          </ul>
        </div>
      </div>
    </template>
  </section>
</template>
