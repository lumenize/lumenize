<script setup lang="ts">
import { computed } from 'vue';
import { FileImage } from '@lumenize/ui';
import { store } from '../nebula';
import type { Entry } from '../ontology';
import { SEASON_CARD, SEASON_INK } from '../seasonColors';
import SeasonIcon from './SeasonIcon.vue';

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ open: [] }>();

const season = computed<Entry['season'] | undefined>(
  () => store.resources.Entry?.[props.id]?.value?.season,
);
</script>

<template>
  <button
    type="button"
    class="card w-full min-w-0 border p-4 text-left transition"
    :class="season ? SEASON_CARD[season] : 'bg-base-100 border-base-300'"
    @click="emit('open')"
  >
    <template v-if="store.resources.Entry[id]?.value">
      <FileImage
        v-if="store.resources.Entry[id].value.photo"
        :resource="id"
        :valid-from="store.resources.Entry[id].meta.validFrom"
        :file="store.resources.Entry[id].value.photo"
        :alt="store.resources.Entry[id].value.title"
        class="mb-3 h-32 w-full rounded-box object-cover"
      />
      <h3 class="text-lg leading-snug break-words">{{ store.resources.Entry[id].value.title }}</h3>
      <p
        v-if="store.resources.Entry[id].value.cameFrom"
        class="mt-1 text-sm break-words text-base-content/60"
      >
        {{ store.resources.Entry[id].value.cameFrom }}
      </p>
      <div class="mt-3 flex flex-wrap items-center gap-2">
        <span class="badge badge-outline badge-secondary capitalize">
          {{ store.resources.Entry[id].value.stage }}
        </span>
        <span
          class="flex items-center gap-1 text-xs capitalize"
          :class="SEASON_INK[store.resources.Entry[id].value.season]"
        >
          <SeasonIcon :season="store.resources.Entry[id].value.season" />
          {{ store.resources.Entry[id].value.season }}
        </span>
      </div>
    </template>
    <div v-else class="skeleton h-16 w-full"></div>
  </button>
</template>
