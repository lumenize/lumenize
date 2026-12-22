<script setup lang="ts">
import { computed } from 'vue';
import { FileImage } from '@lumenize/ui';
import { store } from '../nebula';
import { KIND_LABEL, SEASON_LABEL, SEASON_THEME } from '../almanac';

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ open: [] }>();

const snap = computed(() => store.resources.Entry[props.id]);
const entry = computed(() => snap.value?.value);
const validFrom = computed(() => snap.value?.meta.validFrom ?? '');
const theme = computed(() => SEASON_THEME[entry.value?.season ?? 'spring']);
const cover = computed(() => entry.value?.photos?.[0]);
</script>

<template>
  <article
    v-if="entry"
    class="card border shadow-sm transition-shadow hover:shadow-md cursor-pointer overflow-hidden"
    :class="theme.card"
    @click="emit('open')"
  >
    <FileImage
      v-if="cover"
      :resource="id"
      :valid-from="validFrom"
      :file="cover"
      :alt="entry.title"
      class="h-36 w-full object-cover"
    />
    <div class="card-body gap-2 p-4">
      <div class="flex items-start justify-between gap-3">
        <h3 class="font-display text-lg leading-snug break-words min-w-0">{{ entry.title }}</h3>
        <span class="badge badge-outline badge-sm shrink-0" :class="theme.badge">{{ KIND_LABEL[entry.kind] }}</span>
      </div>
      <p v-if="entry.notes" class="text-sm text-base-content/70 line-clamp-2 break-words">{{ entry.notes }}</p>
      <div class="flex flex-wrap gap-x-3 gap-y-1 text-xs text-base-content/50">
        <span>{{ SEASON_LABEL[entry.season] }} {{ entry.year }}</span>
        <span v-if="entry.writtenBy">written by {{ entry.writtenBy }}</span>
        <span v-if="entry.cameFrom">from {{ entry.cameFrom }}</span>
      </div>
    </div>
  </article>
</template>
