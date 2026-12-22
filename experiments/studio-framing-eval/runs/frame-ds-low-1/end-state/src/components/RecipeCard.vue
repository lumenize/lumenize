<script setup lang="ts">
import { computed } from 'vue';
import { store } from '../nebula';
import { seasonDot, seasonName, seasonTint, stageName } from '../lib/season';

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ open: [id: string] }>();

const recipe = computed(() => store.resources.Recipe[props.id]?.value);
</script>

<template>
  <button
    v-if="recipe"
    type="button"
    class="card w-full min-w-0 border-2 p-4 text-left flex flex-col gap-2 transition hover:shadow-md"
    :class="seasonTint[recipe.season] ?? 'bg-base-100 border-base-300'"
    @click="emit('open', id)"
  >
    <span class="flex items-center gap-2 text-xs uppercase tracking-wide text-base-content/60">
      <span class="inline-block size-2.5 rounded-full" :class="seasonDot[recipe.season] ?? 'bg-base-300'"></span>
      {{ seasonName(recipe.season) }}
    </span>
    <h3 class="text-lg leading-snug break-words">{{ recipe.title }}</h3>
    <p class="text-sm text-base-content/70">{{ stageName(recipe.stage) }}</p>
    <p v-if="recipe.story" class="text-sm text-base-content/70 line-clamp-2 break-words">{{ recipe.story }}</p>
  </button>
  <div v-else class="card skeleton h-32 w-full"></div>
</template>
