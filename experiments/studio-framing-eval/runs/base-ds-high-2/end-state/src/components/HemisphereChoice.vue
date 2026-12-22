<script setup lang="ts">
import { computed, ref } from 'vue';
import { client, store } from '../nebula';
import type { Almanac } from '../ontology';

type Hemisphere = Almanac['hemisphere'];

const props = defineProps<{ nodeId: string; current: Hemisphere }>();
const emit = defineEmits<{ close: [] }>();

// Where they live is a record of its own on their almanac's shelf. Its id is never
// the shelf's own id, since a record and a shelf share one pool of ids.
const mine = computed(() =>
  props.nodeId ? store.queryCurrent({ typeName: 'Almanac', nodeId: props.nodeId }) : undefined,
);
const recordId = computed(() => mine.value?.ids?.[0]);

const saving = ref(false);

async function choose(half: Hemisphere) {
  if (!props.nodeId || saving.value) return;
  saving.value = true;
  try {
    const existing = recordId.value;
    await client.resources.transaction(
      existing
        ? { [existing]: { op: 'update', typeName: 'Almanac', value: { hemisphere: half } } }
        : {
            [crypto.randomUUID()]: {
              op: 'create',
              typeName: 'Almanac',
              nodeId: props.nodeId,
              value: { hemisphere: half },
            },
          },
    );
    emit('close');
  } catch (err) {
    store.lmz.toasts.push({ message: (err as Error).message, color: 'error' });
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="flex flex-col gap-5">
    <h2 class="text-2xl">Where in the world are you?</h2>
    <p class="text-base-content/70">
      The seasons follow where you live. North of the equator, March is spring and December is
      winter. South of it, the year turns the other way round.
    </p>

    <div class="flex flex-col gap-3">
      <button
        type="button"
        class="btn h-auto justify-start py-3 text-left"
        :class="current === 'north' ? 'btn-primary' : 'btn-ghost border border-base-300'"
        :disabled="saving"
        @click="choose('north')"
      >
        <span class="flex flex-col items-start gap-0.5">
          <span class="text-base">Northern hemisphere</span>
          <span class="text-xs font-normal opacity-70">
            spring in March, summer in June, autumn in September, winter in December
          </span>
        </span>
      </button>
      <button
        type="button"
        class="btn h-auto justify-start py-3 text-left"
        :class="current === 'south' ? 'btn-primary' : 'btn-ghost border border-base-300'"
        :disabled="saving"
        @click="choose('south')"
      >
        <span class="flex flex-col items-start gap-0.5">
          <span class="text-base">Southern hemisphere</span>
          <span class="text-xs font-normal opacity-70">
            autumn in March, winter in June, spring in September, summer in December
          </span>
        </span>
      </button>
    </div>

    <p class="text-xs text-base-content/60">
      You can change this whenever you like. It is yours alone, like the rest of your almanac.
    </p>

    <div class="modal-action">
      <button type="button" class="btn btn-ghost" @click="emit('close')">Close</button>
    </div>
  </div>
</template>
