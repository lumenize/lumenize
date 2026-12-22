<script setup lang="ts">
import { ref } from 'vue';
import { client, store } from '../nebula';
import { useHemisphere } from '../hemisphere';
import type { Hemisphere } from '../almanac';

const props = defineProps<{ nodeId: string }>();

const me = client.claims.sub;
const hemisphere = useHemisphere();
const saving = ref(false);
const error = ref<string | null>(null);

const CHOICES: ReadonlyArray<{ key: Hemisphere; label: string }> = [
  { key: 'northern', label: 'Northern' },
  { key: 'southern', label: 'Southern' },
];

/**
 * One small preference, kept beside the notebook so it follows the keeper to any
 * device. Made on the first choice, since nobody has one until they choose.
 */
async function choose(next: Hemisphere) {
  if (next === hemisphere.value || saving.value) return;
  error.value = null;
  const existing = store.resources.Preferences?.[me]?.value;
  if (existing) {
    store.resources.Preferences[me].value.hemisphere = next;
    return;
  }
  saving.value = true;
  try {
    await client.resources.transaction({
      [me]: {
        op: 'create',
        typeName: 'Preferences',
        nodeId: props.nodeId,
        value: { hemisphere: next },
      },
    });
  } catch {
    error.value = 'That did not save just now. Try once more?';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="flex flex-col items-start gap-1">
    <div class="join" role="group" aria-label="Which half of the world the seasons follow">
      <button
        v-for="c in CHOICES"
        :key="c.key"
        type="button"
        class="btn btn-sm join-item"
        :class="hemisphere === c.key ? 'btn-primary' : 'btn-ghost bg-base-100'"
        :aria-pressed="hemisphere === c.key"
        :disabled="saving"
        @click="choose(c.key)"
      >
        {{ c.label }}
      </button>
    </div>
    <p v-if="error" role="alert" class="text-xs text-error">{{ error }}</p>
  </div>
</template>
