<script setup lang="ts">
import { computed } from 'vue';
import { store } from '../nebula';
import { ARCHETYPE_LABEL, SEASON_BORDER, SEASON_LABEL, SEASON_SOFT, SEASON_TEXT, STAGE_LABEL } from '../seasons';

const props = defineProps<{ recipeId: string }>();
const emit = defineEmits<{ open: [] }>();

const recipe = computed(() => store.resources.Recipe[props.recipeId]?.value);
</script>

<template>
  <button
    v-if="recipe"
    type="button"
    class="card w-full min-w-0 border-l-4 text-left transition hover:shadow-md"
    :class="[SEASON_BORDER[recipe.season], SEASON_SOFT[recipe.season]]"
    @click="emit('open')"
  >
    <div class="card-body gap-1 p-4">
      <h3 class="text-lg leading-tight break-words" :class="SEASON_TEXT[recipe.season]">
        {{ recipe.name || 'A recipe with no name yet' }}
      </h3>
      <p class="text-sm text-base-content/70">
        {{ STAGE_LABEL[recipe.stage] }} · {{ SEASON_LABEL[recipe.season] }} · {{ ARCHETYPE_LABEL[recipe.archetype] }}
      </p>
      <p v-if="recipe.source" class="text-xs text-base-content/50 break-words">from {{ recipe.source }}</p>
    </div>
  </button>
  <div v-else class="skeleton h-24 w-full"></div>
</template>
