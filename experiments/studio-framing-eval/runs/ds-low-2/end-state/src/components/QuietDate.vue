<script setup lang="ts">
// A day that reads plainly — "12 October 2025" — and only becomes a date picker when
// tapped. A half-typed or missing day reads as a quiet hint and never throws.
import { nextTick, ref, useTemplateRef, watch } from 'vue';
import { dayLabel } from '../almanac';

const props = defineProps<{ value?: string; label?: string; placeholder?: string }>();
const emit = defineEmits<{ update: [string] }>();

const editing = ref(false);
const inputEl = useTemplateRef<HTMLInputElement>('inputEl');

watch(editing, async (on) => {
  if (!on) return;
  await nextTick();
  inputEl.value?.focus();
});

function onInput(e: Event) {
  const v = (e.target as HTMLInputElement).value;
  if (v) emit('update', v);
}
</script>

<template>
  <span v-if="!editing" class="cursor-pointer" @click="editing = true">
    <span v-if="dayLabel(props.value)" class="text-sm text-base-content/60">{{ dayLabel(props.value) }}</span>
    <span v-else class="text-sm italic text-base-content/35">{{ placeholder ?? 'no day yet' }}</span>
  </span>
  <input
    v-else
    ref="inputEl"
    type="date"
    class="quiet-date"
    :value="props.value ?? ''"
    :aria-label="label ?? 'The day'"
    @change="onInput"
    @blur="editing = false"
  />
</template>
