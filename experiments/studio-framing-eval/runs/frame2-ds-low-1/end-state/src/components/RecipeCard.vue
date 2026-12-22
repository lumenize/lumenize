<script setup lang="ts">
import { computed } from 'vue';
import { store } from '../nebula';
import { SEASON_BG, SEASON_TINT, cap, stageLabel } from '../labels';

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ open: [] }>();

const recipe = computed(() => store.resources.Recipe[props.id]?.value);
</script>

<template>
  <button
    v-if="recipe"
    type="button"
    class="w-full text-left card bg-base-200 border border-base-300 overflow-hidden hover:border-primary/50 transition-colors"
    @click="emit('open')"
  >
    <div :class="['h-1.5 w-full', SEASON_BG[recipe.season]]"></div>
    <div class="p-4 flex flex-col gap-2">
      <div class="flex items-start justify-between gap-3">
        <h3 class="font-display text-xl leading-snug break-words min-w-0">{{ recipe.title }}</h3>
        <span :class="['badge badge-sm shrink-0 border-none', SEASON_TINT[recipe.season]]">
          {{ cap(recipe.season) }}
        </span>
      </div>

      <p class="text-sm text-base-content/70">
        {{ cap(recipe.archetype) }}<template v-if="recipe.supporting?.length"> · {{ recipe.supporting.map(cap).join(' · ') }}</template>
      </p>

      <p v-if="recipe.author || recipe.from" class="text-sm text-base-content/60 break-words">
        <template v-if="recipe.author">{{ recipe.author }}</template>
        <template v-if="recipe.author && recipe.from"> — </template>
        <template v-if="recipe.from">{{ recipe.from }}</template>
      </p>

      <p class="mt-1 text-xs tracking-wide text-base-content/50">{{ stageLabel(recipe.stage) }}</p>
    </div>
  </button>
</template>
