<script setup lang="ts">
import { computed, ref } from 'vue';
import { Modal } from '@lumenize/ui';
import { client, store } from '../nebula';
import { STAGES, SEASONS, seasonLabel, type Hemisphere, type Stage } from '../almanac';
import StageWheel from './StageWheel.vue';

const props = defineProps<{ id: string; hemisphere: Hemisphere; canWrite: boolean }>();
const emit = defineEmits<{ close: [] }>();

const recipe = computed(() => store.resources.Recipe[props.id]?.value);
// Which step's notes are open: starts where the recipe rests.
const open = ref<Stage>(recipe.value?.stage ?? 'imagining');
const openStage = computed(() => STAGES.find((s) => s.key === open.value)!);
const stageIndex = computed(() => STAGES.findIndex((s) => s.key === recipe.value?.stage));

function restHere() {
  const r = store.resources.Recipe[props.id]?.value;
  if (r) r.stage = open.value;
}

const confirming = ref(false);
const deleteError = ref<string>();
async function letGo() {
  try {
    await client.resources.transaction({ [props.id]: { op: 'delete', typeName: 'Recipe' } });
    emit('close');
  } catch (err) {
    deleteError.value = (err as Error).message;
  }
}
</script>

<template>
  <Modal @close="emit('close')">
    <div class="modal-box max-w-2xl">
      <template v-if="store.resources.Recipe[id]?.value">
        <input
          v-model="store.resources.Recipe[id].value.title"
          class="input input-ghost w-full px-1 font-display text-2xl font-semibold"
          :disabled="!canWrite"
          aria-label="Recipe name"
        />

        <div class="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label class="flex flex-col gap-1">
            <span class="text-xs text-base-content/60">Written by</span>
            <input v-model="store.resources.Recipe[id].value.author" class="input input-sm w-full" :disabled="!canWrite" />
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-xs text-base-content/60">Where it came from</span>
            <input v-model="store.resources.Recipe[id].value.origin" class="input input-sm w-full" placeholder="A card in Mum's tin, a cookbook, a trip…" :disabled="!canWrite" />
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-xs text-base-content/60">Season</span>
            <select v-model="store.resources.Recipe[id].value.season" class="select select-sm w-full" :disabled="!canWrite">
              <option v-for="s in SEASONS" :key="s" :value="s">{{ s[0].toUpperCase() + s.slice(1) }}</option>
            </select>
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-xs text-base-content/60">Year</span>
            <input v-model.number="store.resources.Recipe[id].value.year" type="number" min="1900" max="2200" class="input input-sm w-full" :disabled="!canWrite" />
          </label>
        </div>
        <p class="mt-1 text-xs italic text-base-content/60">{{ seasonLabel(store.resources.Recipe[id].value, hemisphere) }}</p>

        <div class="mt-5">
          <StageWheel :marked="[store.resources.Recipe[id].value.stage]" :open="open" @pick="open = $event">
            <div class="flex flex-col items-center">
              <span class="text-xs italic text-base-content/60">resting at</span>
              <span class="font-display text-base font-semibold">{{ STAGES[stageIndex]?.label ?? '—' }}</span>
            </div>
          </StageWheel>
        </div>
        <p class="mt-1 text-center text-xs italic text-base-content/60">Tap any step around the circle to read or write its notes.</p>

        <div class="mt-4 flex flex-col gap-2">
          <h4 class="font-semibold">{{ openStage.label }}</h4>
          <textarea
            v-model="store.resources.Recipe[id].value[open]"
            class="textarea min-h-40 w-full leading-relaxed"
            :placeholder="openStage.hint"
            :disabled="!canWrite"
          ></textarea>
          <button
            v-if="canWrite && open !== store.resources.Recipe[id].value.stage"
            class="btn btn-sm btn-secondary self-start"
            @click="restHere"
          >
            Let it rest at {{ openStage.label }}
          </button>
        </div>

        <div class="modal-action flex-wrap items-center">
          <template v-if="canWrite">
            <button v-if="!confirming" class="btn btn-ghost btn-sm mr-auto" @click="confirming = true">Let this recipe go…</button>
            <div v-else class="mr-auto flex flex-wrap items-center gap-2">
              <span class="text-sm">Take it out of the almanac?</span>
              <button class="btn btn-sm" @click="letGo">Yes, let it go</button>
              <button class="btn btn-ghost btn-sm" @click="confirming = false">Keep it</button>
            </div>
          </template>
          <form method="dialog"><button class="btn">Close</button></form>
        </div>
        <p v-if="deleteError" role="alert" class="text-sm text-error">{{ deleteError }}</p>
      </template>
      <div v-else-if="store.resources.Recipe[id]?.readError" role="alert" class="alert alert-warning">
        This recipe is in someone else's almanac.
      </div>
      <div v-else class="skeleton h-64 w-full"></div>
    </div>
  </Modal>
</template>
