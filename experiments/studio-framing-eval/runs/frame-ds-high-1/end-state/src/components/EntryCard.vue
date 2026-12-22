<script setup lang="ts">
import { computed } from 'vue';
import { FileImage } from '@lumenize/ui';
import { store } from '../nebula';
import { SEASON_STYLE, STAGE_LABEL } from '../seasons';
import { stageText, type Kind } from '../kinds';
import { FEELING_LABEL } from '../feelings';

const props = defineProps<{ kind: Kind; id: string }>();
const emit = defineEmits<{ open: [ref: { kind: Kind; id: string }] }>();

const snap = computed(() => store.resources[props.kind]?.[props.id]);
const value = computed(() => snap.value?.value);

/** One line of whatever the entry is thinking about in the stage it is in. */
const whisper = computed(() => {
  const v = value.value;
  if (!v) return '';
  const text = stageText(props.kind, v, v.stage);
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
    @click="emit('open', { kind, id })"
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
      <div class="flex flex-wrap items-center gap-2">
        <span class="badge badge-sm" :class="style.chip">{{ STAGE_LABEL[value.stage] }}</span>
        <span v-if="value.feeling" class="text-xs text-base-content/50">
          {{ FEELING_LABEL[value.feeling] }}<span v-for="s in value.supporting ?? []" :key="s"> · {{ FEELING_LABEL[s] }}</span>
        </span>
      </div>
      <p v-if="whisper" class="text-sm text-base-content/60 break-words">{{ whisper }}</p>
    </div>
  </button>
  <div v-else class="skeleton h-28 w-full"></div>
</template>
