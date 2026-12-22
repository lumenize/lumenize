<script setup lang="ts">
import { computed } from 'vue';
import { FileImage } from '@lumenize/ui';
import { store } from '../nebula';
import { SEASON_TINT, seasonLabel, stageLabel, type Season } from '../almanac';

const props = defineProps<{ id: string; view: 'seasons' | 'stages' }>();
const emit = defineEmits<{ open: [] }>();

const entry = computed(() => store.resources.Entry?.[props.id]?.value);
const validFrom = computed(() => store.resources.Entry?.[props.id]?.meta?.validFrom ?? '');

/**
 * The card follows the season the entry belongs to — a pale wash of that season's
 * colour, so the notebook reads as the year at a glance. An entry whose season has
 * not arrived yet keeps the plain card.
 */
const tint = computed(() => SEASON_TINT[entry.value?.season as Season]?.card ?? 'bg-base-100 border-base-300');

/** Whoever wrote it, by the name on their profile. */
const byName = computed(() => {
  const profileId = entry.value?.writtenBy;
  if (!profileId) return null;
  const profile = store.lmz.profiles[profileId]?.value;
  return profile?.name ?? profile?.nickname ?? null;
});
</script>

<template>
  <button
    type="button"
    class="block w-full min-w-0 rounded-2xl border p-4 text-left shadow-sm transition hover:shadow-md"
    :class="[tint, 'hover:border-primary/40']"
    @click="emit('open')"
  >
    <FileImage
      v-if="entry?.photo"
      :resource="id"
      :valid-from="validFrom"
      :file="entry.photo"
      :alt="entry.title || 'A picture kept with this entry'"
      class="mb-3 h-32 w-full rounded-xl object-cover"
    />
    <h3 class="text-lg leading-snug break-words">{{ entry?.title || 'Untitled' }}</h3>
    <p v-if="entry?.cameFrom" class="mt-1 text-sm break-words text-base-content/70">
      from {{ entry.cameFrom }}
    </p>
    <div class="mt-3 flex flex-wrap items-center gap-2 text-xs text-base-content/60">
      <span class="badge badge-outline badge-sm">
        {{ view === 'seasons' ? stageLabel(entry?.stage) : seasonLabel(entry?.season) }}
      </span>
      <span v-if="byName" class="break-words">kept by {{ byName }}</span>
    </div>
  </button>
</template>
