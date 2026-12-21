<script setup lang="ts">
import { computed, ref } from 'vue';
import { isPermissionDeniedError } from '@lumenize/resources/frontend';
import Plus from '~icons/lucide/plus';
import { client, store } from '../nebula';
import { STAGES, STAGE_INFO } from '../stages';
import { go } from '../url';
import { SEASON_TINT, seasonOn, seasonLook, hemisphereOf } from '../seasons';
import NewRecipeForm from './NewRecipeForm.vue';

const props = defineProps<{ nodeId: string; mine: boolean; label: string }>();

const recipes = computed(() => store.queryCurrent({ typeName: 'Recipe', nodeId: props.nodeId }));
const canWrite = computed(() => ['write', 'admin'].includes(client.resources.permissionAt(props.nodeId) ?? ''));

const byStage = computed(() => {
  const ids = recipes.value.ids;
  if (!ids) return undefined;
  return STAGES.map((stage) => ({
    stage,
    ids: ids
      .filter((id) => store.resources.Recipe[id]?.value?.stage === stage)
      .sort((a, b) => (store.resources.Recipe[a]?.value?.title ?? '').localeCompare(store.resources.Recipe[b]?.value?.title ?? '')),
  }));
});

const adding = ref(false);

const nowSeason = computed(() => {
  const h = hemisphereOf(props.nodeId);
  return h ? seasonOn(new Date(), h) : null;
});
function lookOf(id: string) {
  return seasonLook(store.resources.Recipe[id]?.value?.seasons, nowSeason.value);
}
</script>

<template>
  <section class="flex flex-col gap-6">
    <div class="flex flex-wrap items-end gap-3">
      <div class="min-w-0">
        <h1 class="text-2xl font-bold">Recipes</h1>
        <p class="text-base-content/70">
          {{ mine ? 'Each one rests where it is for as long as it likes.' : label }}
        </p>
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
    <div v-else-if="!byStage" class="flex flex-col gap-4">
      <div class="skeleton h-24 w-full"></div>
      <div class="skeleton h-24 w-full"></div>
    </div>
    <div v-else-if="recipes.ids?.length === 0 && !adding" class="card bg-base-100">
      <div class="card-body items-center text-center">
        <p class="text-lg">No recipes yet.</p>
        <p class="text-base-content/70">A dish you've been dreaming of is a lovely place to start.</p>
      </div>
    </div>
    <template v-else>
      <div v-for="group in byStage" :key="group.stage" class="card bg-base-100">
        <div class="card-body gap-3 p-5">
          <div>
            <h2 class="text-lg font-semibold">{{ STAGE_INFO[group.stage].label }}</h2>
            <p class="text-sm text-base-content/60">{{ STAGE_INFO[group.stage].blurb }}</p>
          </div>
          <p v-if="group.ids.length === 0" class="text-sm italic text-base-content/50">Nothing here just now.</p>
          <ul v-else class="flex flex-col gap-1">
            <li v-for="id in group.ids" :key="id">
              <a
                :href="`?recipe=${id}`"
                class="flex flex-wrap items-baseline gap-x-2 rounded-box px-3 py-2 hover:bg-base-200"
                :class="lookOf(id) ? SEASON_TINT[lookOf(id)!] : ''"
                @click.prevent="go({ recipe: id })"
              >
                <span class="font-medium break-words">{{ store.resources.Recipe[id]?.value?.title || 'Untitled' }}</span>
                <span class="text-sm text-base-content/60">
                  by {{ store.resources.Recipe[id]?.value?.writtenBy }}
                </span>
              </a>
            </li>
          </ul>
        </div>
      </div>
    </template>
  </section>
</template>
