<script setup lang="ts">
import { computed, ref } from 'vue';
import { client, store } from '../nebula';
import GrowTextarea from './GrowTextarea.vue';
import { KINDS, KIND_LABEL, STAGES, STAGE_LABEL, fromDateInput, today } from '../season';

const props = defineProps<{ almanacId: string; nodeId: string }>();
const emit = defineEmits<{ created: [] }>();

// The person's own name, so a new page remembers who wrote it. A profile may
// carry only a nickname (the workspace owner's does), so fall back to that.
const myName = computed(() => {
  const p = store.lmz.profiles[client.claims.profileId]?.value;
  return p?.name || p?.nickname || '';
});

const title = ref('');
const kind = ref('recipe');
const stage = ref('imagining');
const day = ref('');
const writtenBy = ref('');
const cameFrom = ref('');
const notes = ref('');
const ingredients = ref('');
const method = ref('');
const madeOn = ref('');
const howItCameOut = ref('');
const busy = ref(false);
const error = ref<string>();

const isRecipe = computed(() => kind.value === 'recipe');

async function add() {
  const t = title.value.trim();
  if (!t) {
    error.value = 'Give it a title first.';
    return;
  }
  const almanac = store.resources.Almanac[props.almanacId]?.value;
  if (!almanac) {
    error.value = 'Your almanac has not arrived yet.';
    return;
  }
  busy.value = true;
  error.value = undefined;
  try {
    const id = crypto.randomUUID();
    const value: Record<string, unknown> = {
      title: t,
      kind: kind.value,
      stage: stage.value,
      writtenBy: writtenBy.value.trim() || myName.value || 'Someone',
      // The first move round the circle: where it starts, and the day it started there.
      stageHistory: [{ stage: stage.value, on: today() }],
    };
    const d = fromDateInput(day.value);
    if (d) value.happenedOn = d;
    if (cameFrom.value.trim()) value.cameFrom = cameFrom.value.trim();
    if (notes.value.trim()) value.notes = notes.value.trim();

    if (isRecipe.value) {
      if (ingredients.value.trim()) value.ingredients = ingredients.value.trim();
      if (method.value.trim()) value.method = method.value.trim();
      const out = howItCameOut.value.trim();
      if (out) {
        const entry: { on?: Date; howItCameOut: string } = { howItCameOut: out };
        const md = fromDateInput(madeOn.value);
        if (md) entry.on = md;
        value.made = [entry];
      }
    }

    // The page and the list that holds it are written together, so neither is left alone.
    await client.resources.transaction({
      [id]: { op: 'create', typeName: 'Entry', nodeId: props.nodeId, value },
      [props.almanacId]: {
        op: 'update',
        typeName: 'Almanac',
        value: { ...almanac, entries: [...almanac.entries, id] },
      },
    });

    title.value = '';
    day.value = '';
    cameFrom.value = '';
    notes.value = '';
    ingredients.value = '';
    method.value = '';
    madeOn.value = '';
    howItCameOut.value = '';
    emit('created');
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <form class="card bg-base-200 border border-base-300" @submit.prevent="add">
    <div class="card-body gap-3 p-4 sm:p-5">
      <h2 class="font-display text-lg font-semibold">A new page</h2>

      <input
        v-model="title"
        class="input input-bordered w-full"
        placeholder="What is it called?"
        aria-label="Title"
      />

      <div class="flex flex-col sm:flex-row gap-2">
        <select v-model="kind" class="select select-bordered select-sm flex-1 min-w-0" aria-label="Kind">
          <option v-for="k in KINDS" :key="k" :value="k">{{ KIND_LABEL[k] }}</option>
        </select>
        <select v-model="stage" class="select select-bordered select-sm flex-1 min-w-0" aria-label="Stage of the cycle">
          <option v-for="s in STAGES" :key="s" :value="s">{{ STAGE_LABEL[s] }}</option>
        </select>
        <input
          v-model="day"
          type="date"
          class="input input-bordered input-sm flex-1 min-w-0"
          aria-label="The day it belongs to"
        />
      </div>

      <div class="flex flex-col sm:flex-row gap-2">
        <input
          v-model="writtenBy"
          class="input input-bordered input-sm flex-1 min-w-0"
          :placeholder="myName ? `Written by ${myName}` : 'Written by'"
          aria-label="Written by"
        />
        <input
          v-model="cameFrom"
          class="input input-bordered input-sm flex-1 min-w-0"
          placeholder="Came from — a person, a place, a book"
          aria-label="Came from"
        />
      </div>

      <!-- A recipe: its ingredients and its method, kept apart from the notes.
           Each box grows to show everything written in it. -->
      <template v-if="isRecipe">
        <GrowTextarea
          :value="ingredients"
          tone="bordered"
          min-height="min-h-20"
          placeholder="Ingredients — one to a line, in your own words…"
          label="Ingredients"
          @update="ingredients = $event"
        />
        <GrowTextarea
          :value="method"
          tone="bordered"
          min-height="min-h-24"
          placeholder="How it's made…"
          label="How it's made"
          @update="method = $event"
        />
      </template>

      <GrowTextarea
        :value="notes"
        tone="bordered"
        min-height="min-h-20"
        :placeholder="isRecipe ? 'Your own notes about it…' : 'A few lines in your own words…'"
        label="Notes"
        @update="notes = $event"
      />

      <!-- A recipe is never finished: a first time it was made can be written in now, and more later. -->
      <template v-if="isRecipe">
        <div class="flex flex-col gap-2">
          <span class="text-xs text-base-content/50 px-1">How it came out — if you have made it</span>
          <input
            v-model="madeOn"
            type="date"
            class="input input-bordered input-sm w-full"
            aria-label="The day it was made"
          />
          <GrowTextarea
            :value="howItCameOut"
            tone="bordered"
            min-height="min-h-16"
            placeholder="How it came out this time…"
            label="How it came out"
            @update="howItCameOut = $event"
          />
        </div>
      </template>

      <p v-if="error" role="alert" class="text-error text-sm">{{ error }}</p>

      <div class="card-actions justify-end">
        <button type="submit" class="btn btn-primary" :disabled="busy">
          {{ busy ? 'Writing…' : 'Write it in' }}
        </button>
      </div>
    </div>
  </form>
</template>
