<script setup lang="ts">
import { computed } from 'vue';
import { FileImage } from '@lumenize/ui';
import { store } from '../nebula';
import { SEASON_BAND, SEASON_LABEL, STAGE_LABEL, ARCHETYPE_LABEL } from '../seasons';

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ open: [id: string] }>();

const snap = computed(() => store.resources.Recipe[props.id]);
</script>

<template>
  <button
    v-if="snap?.value"
    type="button"
    class="card bg-base-100 border border-base-300 overflow-hidden text-left w-full min-w-0 transition hover:border-primary/50"
    @click="emit('open', id)"
  >
    <div :class="['h-1.5 w-full', SEASON_BAND[snap.value.season]]"></div>

    <FileImage
      v-if="snap.value.photo"
      :resource="id"
      :valid-from="snap.meta.validFrom"
      :file="snap.value.photo"
      :alt="snap.value.title"
      class="h-40 w-full object-cover"
    />

    <div class="card-body gap-1 p-4">
      <h3 class="text-lg leading-snug break-words">{{ snap.value.title }}</h3>
      <p class="text-sm text-base-content/60">
        {{ SEASON_LABEL[snap.value.season] }} · {{ ARCHETYPE_LABEL[snap.value.archetype] }}
      </p>
      <p v-if="snap.value.serves" class="text-sm text-base-content/60">Serves {{ snap.value.serves }}</p>
      <p class="text-xs uppercase tracking-wide text-base-content/50 mt-1">
        {{ STAGE_LABEL[snap.value.stage] }}
      </p>
    </div>
  </button>
  <div v-else class="card bg-base-100 border border-base-300 skeleton h-48"></div>
</template>
