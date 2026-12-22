<script setup lang="ts">
import { computed } from 'vue';
import { store } from '../nebula';
import { SEASON_CARD, SEASON_TEXT, STAGE_LABEL } from '../season';
import { go } from '../url';

const props = defineProps<{ id: string; years: number }>();
const rec = computed(() => store.resources.Recipe[props.id]?.value);
</script>

<template>
  <button
    v-if="rec"
    class="card border-l-4 text-left shadow-sm transition hover:shadow-md min-w-0"
    :class="SEASON_CARD[rec.season]"
    @click="go({ recipe: id })"
  >
    <div class="card-body gap-1 p-5">
      <h3 class="font-display text-lg break-words">{{ rec.title }}</h3>
      <p class="text-sm text-base-content/70">
        {{ rec.year }}
        <span v-if="years > 1"> · {{ years }} years in the row</span>
      </p>
      <span class="badge badge-outline mt-1 bg-base-100" :class="SEASON_TEXT[rec.season]">
        {{ STAGE_LABEL[rec.stage] }}
      </span>
    </div>
  </button>
</template>
