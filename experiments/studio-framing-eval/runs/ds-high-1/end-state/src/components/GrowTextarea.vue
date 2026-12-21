<script setup lang="ts">
import { computed, onMounted, onUnmounted, useTemplateRef, watch } from 'vue';

/**
 * A textarea that grows to show everything written in it — like a page, never a
 * peephole. `field-sizing: content` is not in every browser yet, so the height is
 * read from the element itself: on mount, whenever the text changes (from this
 * device or another), and when the screen narrows and the words wrap onto more lines.
 */
const props = defineProps<{
  value?: string;
  placeholder?: string;
  label?: string;
  /** A minimum height, as a Tailwind class written out in the parent's source. */
  minHeight?: string;
  /** 'ghost' on a season-coloured card, so the wash shows behind the writing. */
  tone?: 'ghost' | 'bordered';
}>();

const emit = defineEmits<{ update: [value: string] }>();

const TONE: Record<string, string> = {
  ghost: 'textarea-ghost',
  bordered: 'textarea-bordered',
};

const el = useTemplateRef<HTMLTextAreaElement>('el');

const cls = computed(() =>
  ['textarea w-full leading-relaxed resize-none overflow-hidden', TONE[props.tone ?? 'ghost'], props.minHeight ?? ''].join(' '),
);

function fit() {
  const ta = el.value;
  if (!ta) return;
  ta.style.height = 'auto';
  ta.style.height = `${ta.scrollHeight}px`;
}

onMounted(fit);
// The words can arrive late or change elsewhere, so refit whenever the value moves.
watch(() => props.value, fit, { flush: 'post' });

// A narrower box wraps the same words onto more lines, so watch the box itself:
// that catches a phone-width screen, the preview's size control and a reflow alike.
let observer: ResizeObserver | undefined;
onMounted(() => {
  if (!el.value) return;
  observer = new ResizeObserver(fit);
  observer.observe(el.value);
});
onUnmounted(() => observer?.disconnect());

function onInput(event: Event) {
  emit('update', (event.target as HTMLTextAreaElement).value);
  fit();
}
</script>

<template>
  <textarea
    ref="el"
    :class="cls"
    :value="value ?? ''"
    :placeholder="placeholder"
    :aria-label="label"
    @input="onInput"
  ></textarea>
</template>
