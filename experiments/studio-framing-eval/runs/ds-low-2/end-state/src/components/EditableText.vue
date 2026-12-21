<script setup lang="ts">
// A piece of an entry that reads as ordinary text and becomes a box only when tapped.
// It writes straight through on every keystroke, so there is still no Save button: tapping
// away (blur) puts it back to reading.
import { nextTick, ref, useTemplateRef, watch } from 'vue';

defineProps<{
  value?: string;
  placeholder?: string;
  multiline?: boolean;
  displayClass?: string;
  fieldClass?: string;
  label?: string;
}>();

const emit = defineEmits<{ update: [string] }>();

const editing = ref(false);
const inputEl = useTemplateRef<HTMLInputElement>('inputEl');
const areaEl = useTemplateRef<HTMLTextAreaElement>('areaEl');

watch(editing, async (on) => {
  if (!on) return;
  await nextTick();
  (inputEl.value ?? areaEl.value)?.focus();
});

function onInput(e: Event) {
  emit('update', (e.target as HTMLInputElement).value);
}
</script>

<template>
  <span v-if="!editing" class="cursor-text" @click="editing = true">
    <span v-if="value" :class="displayClass">{{ value }}</span>
    <span v-else class="italic text-base-content/35" :class="displayClass">
      {{ placeholder ?? 'tap to write' }}
    </span>
  </span>
  <textarea
    v-else-if="multiline"
    ref="areaEl"
    :value="value"
    :class="fieldClass"
    :aria-label="label"
    rows="2"
    @input="onInput"
    @blur="editing = false"
  ></textarea>
  <input
    v-else
    ref="inputEl"
    :value="value"
    :class="fieldClass"
    :aria-label="label"
    @input="onInput"
    @blur="editing = false"
  />
</template>
