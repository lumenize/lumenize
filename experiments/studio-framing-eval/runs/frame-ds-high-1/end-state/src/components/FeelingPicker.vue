<script setup lang="ts">
import { computed } from 'vue';
import { FEELINGS, FEELING_LABEL, type Feeling } from '../feelings';

/**
 * The feelings a thing carries: one main, and a couple of supporting ones.
 * A feeling is never a colour — an entry's colour is its season's.
 */
const props = defineProps<{ feeling?: Feeling; supporting?: Feeling[] }>();
const emit = defineEmits<{ change: [next: { feeling?: Feeling; supporting?: Feeling[] }] }>();

const supporting = computed(() => props.supporting ?? []);

function pickMain(f: Feeling) {
  // Tapping the main feeling again lets it go.
  if (props.feeling === f) {
    emit('change', { feeling: undefined, supporting: supporting.value });
    return;
  }
  emit('change', { feeling: f, supporting: supporting.value.filter((s) => s !== f) });
}

function toggleSupport(f: Feeling) {
  if (props.feeling === f) return;
  if (supporting.value.includes(f)) {
    emit('change', { feeling: props.feeling, supporting: supporting.value.filter((s) => s !== f) });
    return;
  }
  if (supporting.value.length >= 2) return;
  emit('change', { feeling: props.feeling, supporting: [...supporting.value, f] });
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <div class="flex flex-col gap-2">
      <span class="text-sm text-base-content/60">How it feels</span>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="f in FEELINGS"
          :key="f"
          type="button"
          class="btn btn-xs"
          :class="feeling === f ? 'btn-neutral' : 'btn-ghost'"
          @click="pickMain(f)"
        >
          {{ FEELING_LABEL[f] }}
        </button>
      </div>
    </div>

    <div v-if="feeling" class="flex flex-col gap-2">
      <span class="text-sm text-base-content/60">Also feels like <span class="opacity-60">(up to two)</span></span>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="f in FEELINGS"
          :key="f"
          type="button"
          class="btn btn-xs"
          :class="supporting.includes(f) ? 'btn-outline border-base-content/40' : 'btn-ghost'"
          :disabled="f === feeling || (!supporting.includes(f) && supporting.length >= 2)"
          @click="toggleSupport(f)"
        >
          {{ FEELING_LABEL[f] }}
        </button>
      </div>
    </div>
  </div>
</template>
