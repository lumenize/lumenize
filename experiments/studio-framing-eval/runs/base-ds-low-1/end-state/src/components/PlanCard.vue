<script setup lang="ts">
import { computed } from 'vue';
import { FileImage } from '@lumenize/ui';
import { store } from '../nebula';
import { SEASON_LABEL, SEASON_THEME } from '../almanac';

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ open: [] }>();

const snap = computed(() => store.resources.Plan[props.id]);
const plan = computed(() => snap.value?.value);
const validFrom = computed(() => snap.value?.meta.validFrom ?? '');
const theme = computed(() => SEASON_THEME[plan.value?.season ?? 'spring']);
const cover = computed(() => plan.value?.photos?.[0]);

/** The recipes this occasion points at, named quietly — what it is made of, not how many. */
const recipeNames = computed(() =>
  (plan.value?.recipes ?? [])
    .map((rid) => store.resources.Entry[rid]?.value?.title)
    .filter((t): t is string => !!t),
);
</script>

<template>
  <article
    v-if="plan"
    class="card border shadow-sm transition-shadow hover:shadow-md cursor-pointer overflow-hidden"
    :class="theme.card"
    @click="emit('open')"
  >
    <FileImage
      v-if="cover"
      :resource="id"
      :valid-from="validFrom"
      :file="cover"
      :alt="plan.title"
      class="h-36 w-full object-cover"
    />
    <div class="card-body gap-2 p-4">
      <div class="flex items-start justify-between gap-3">
        <h3 class="font-display text-lg leading-snug break-words min-w-0">{{ plan.title }}</h3>
        <span class="badge badge-outline badge-sm shrink-0" :class="theme.badge">Plan</span>
      </div>
      <p v-if="plan.notes" class="text-sm text-base-content/70 line-clamp-2 break-words">{{ plan.notes }}</p>
      <p v-if="recipeNames.length > 0" class="text-xs text-base-content/60 line-clamp-1 break-words">
        {{ recipeNames.join(' · ') }}
      </p>
      <div class="flex flex-wrap gap-x-3 gap-y-1 text-xs text-base-content/50">
        <span>{{ SEASON_LABEL[plan.season] }} {{ plan.year }}</span>
      </div>
    </div>
  </article>
</template>
