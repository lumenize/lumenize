<script setup lang="ts">
import { computed } from 'vue';
import { FileImage } from '@lumenize/ui';
import { store } from '../nebula';
import { SEASON_STYLE, STAGE_LABEL, type Stage } from '../seasons';

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ open: [id: string] }>();

const snap = computed(() => store.resources.Recipe[props.id]);
const value = computed(() => snap.value?.value);

/** One line of whatever the recipe is thinking about in the stage it is in. */
const whisper = computed(() => {
  const v = value.value;
  if (!v) return '';
  const field: Record<Stage, string | undefined> = {
    imagining: v.imagining,
    learning: v.learning,
    preparing: v.recipe,
    remembering: v.remembering,
    reflecting: v.reflecting,
  };
  const text = (field[v.stage] ?? '').trim();
  return text.length > 110 ? `${text.slice(0, 110)}…` : text;
});

const style = computed(() => (value.value ? SEASON_STYLE[value.value.season] : SEASON_STYLE.winter));
const photo = computed(() => value.value?.photos?.[0]);
</script>

<template>
  <button
    v-if="value"
    type="button"
    class="card w-full min-w-0 text-left border border-base-300 border-l-4 bg-base-100 shadow-sm transition hover:shadow-md"
    :class="style.edge"
    @click="emit('open', id)"
  >
    <div class="card-body gap-2 p-4">
      <FileImage
        v-if="photo"
        :resource="id"
        :valid-from="snap!.meta.validFrom"
        :file="photo"
        :alt="value.title"
        class="h-32 w-full rounded-box object-cover"
      />
      <h3 class="font-display text-lg leading-snug break-words">{{ value.title }}</h3>
      <span class="badge badge-sm" :class="style.chip">{{ STAGE_LABEL[value.stage] }}</span>
      <p v-if="whisper" class="text-sm text-base-content/60 break-words">{{ whisper }}</p>
    </div>
  </button>
  <div v-else class="skeleton h-28 w-full"></div>
</template>
