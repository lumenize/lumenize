<script setup lang="ts">
import { computed } from 'vue';
import { store } from '../nebula';
import GrowTextarea from './GrowTextarea.vue';
import {
  KINDS, KIND_LABEL, STAGES, STAGE_LABEL, SEASON_LABEL, SEASON_CARD, SEASON_BADGE,
  seasonOf, toDate, toDateInput, fromDateInput, today,
  type Hemisphere, type Season, type Stage,
} from '../season';

const props = defineProps<{ id: string; hemisphere: Hemisphere }>();
const emit = defineEmits<{ remove: [id: string] }>();

// Reading the entry here subscribes it; the card keeps itself current.
const entry = computed(() => store.resources.Entry[props.id]?.value);

// The season is never stored — it is read from the day and the hemisphere.
const season = computed(() => {
  const day = toDate(entry.value?.happenedOn);
  return day ? seasonOf(day, props.hemisphere) : undefined;
});

function setDay(event: Event) {
  const text = (event.target as HTMLInputElement).value;
  const day = fromDateInput(text);
  if (day) store.resources.Entry[props.id].value.happenedOn = day;
}

// Moving round the circle: an entry rests at one stage, and every move is kept as
// the story of how it got there. Nothing is ever "done".
function setStage(event: Event) {
  const e = store.resources.Entry[props.id]?.value;
  if (!e) return;
  const next = (event.target as HTMLSelectElement).value as Stage;
  if (e.stage === next) return;
  e.stage = next;
  e.stageHistory = [...(e.stageHistory ?? []), { stage: next, on: today() }];
}

const moves = computed(() => entry.value?.stageHistory ?? []);

function setMoveDay(index: number, event: Event) {
  const list = store.resources.Entry[props.id]?.value?.stageHistory;
  if (!list || !list[index]) return;
  const day = fromDateInput((event.target as HTMLInputElement).value);
  if (day) list[index].on = day;
}

function removeMove(index: number) {
  const e = store.resources.Entry[props.id]?.value;
  if (!e) return;
  e.stageHistory = (e.stageHistory ?? []).filter((_, i) => i !== index);
}

// A recipe carries its ingredients, its method and every time it was made.
const isRecipe = computed(() => entry.value?.kind === 'recipe');
const made = computed(() => entry.value?.made ?? []);

/** One more time it was made — the list only ever grows, and nothing is ever "done". */
function addMaking() {
  const e = store.resources.Entry[props.id]?.value;
  if (!e) return;
  e.made = [...(e.made ?? []), { howItCameOut: '' }];
}

function removeMaking(index: number) {
  const e = store.resources.Entry[props.id]?.value;
  if (!e) return;
  e.made = (e.made ?? []).filter((_, i) => i !== index);
}

function setMadeOn(index: number, event: Event) {
  const e = store.resources.Entry[props.id]?.value;
  const list = e?.made;
  if (!list || !list[index]) return;
  const day = fromDateInput((event.target as HTMLInputElement).value);
  if (day) list[index].on = day;
}
</script>

<template>
  <article v-if="store.resources.Entry[id]?.readError" role="alert" class="alert alert-warning">
    This page cannot be opened just now.
  </article>

  <article
    v-else-if="store.resources.Entry[id]?.value"
    class="card border shadow-sm"
    :class="season ? SEASON_CARD[season] : 'bg-base-100 border-base-300'"
  >
    <div class="card-body gap-3 p-4 sm:p-5">
      <div class="flex flex-wrap items-start gap-2">
        <input
          v-model="store.resources.Entry[id].value.title"
          class="input input-ghost font-display text-lg sm:text-xl font-semibold flex-1 min-w-0 px-1"
          placeholder="What is it called?"
        />
        <span
          v-if="season"
          class="badge badge-lg shrink-0 border-none"
          :class="SEASON_BADGE[season]"
          :title="'Read from the day it belongs to'"
        >{{ SEASON_LABEL[season] }}</span>
        <span v-else class="badge badge-ghost badge-lg shrink-0">Any day</span>
      </div>

      <div class="flex flex-col sm:flex-row gap-2">
        <select
          v-model="store.resources.Entry[id].value.kind"
          class="select select-ghost select-sm flex-1 min-w-0"
          aria-label="Kind"
        >
          <option v-for="k in KINDS" :key="k" :value="k">{{ KIND_LABEL[k] }}</option>
        </select>
        <select
          class="select select-ghost select-sm flex-1 min-w-0"
          aria-label="Stage of the cycle"
          :value="store.resources.Entry[id].value.stage"
          @change="setStage"
        >
          <option v-for="s in STAGES" :key="s" :value="s">{{ STAGE_LABEL[s] }}</option>
        </select>
        <input
          type="date"
          class="input input-ghost input-sm flex-1 min-w-0"
          aria-label="The day it belongs to"
          :value="toDateInput(entry?.happenedOn)"
          @change="setDay"
        />
      </div>

      <div class="flex flex-col sm:flex-row gap-2">
        <label class="flex-1 min-w-0 flex flex-col gap-1">
          <span class="text-xs text-base-content/50 px-1">Written by</span>
          <input
            v-model="store.resources.Entry[id].value.writtenBy"
            class="input input-ghost input-sm w-full"
            placeholder="Whose words these are"
          />
        </label>
        <label class="flex-1 min-w-0 flex flex-col gap-1">
          <span class="text-xs text-base-content/50 px-1">Came from</span>
          <input
            v-model="store.resources.Entry[id].value.cameFrom"
            class="input input-ghost input-sm w-full"
            placeholder="A person, a place, a book"
          />
        </label>
      </div>

      <!-- A recipe: its ingredients and its method, kept apart from the notes.
           Each box grows to show everything written in it. -->
      <template v-if="isRecipe">
        <label class="flex flex-col gap-1">
          <span class="text-xs text-base-content/50 px-1">Ingredients</span>
          <GrowTextarea
            :value="store.resources.Entry[id].value.ingredients"
            min-height="min-h-20"
            placeholder="One to a line, in your own words…"
            label="Ingredients"
            @update="store.resources.Entry[id].value.ingredients = $event"
          />
        </label>

        <label class="flex flex-col gap-1">
          <span class="text-xs text-base-content/50 px-1">How it's made</span>
          <GrowTextarea
            :value="store.resources.Entry[id].value.method"
            min-height="min-h-24"
            placeholder="The method, in your own words…"
            label="How it's made"
            @update="store.resources.Entry[id].value.method = $event"
          />
        </label>
      </template>

      <label class="flex flex-col gap-1">
        <span class="text-xs text-base-content/50 px-1">
          {{ isRecipe ? 'Your own notes' : 'Notes' }}
        </span>
        <GrowTextarea
          :value="store.resources.Entry[id].value.notes"
          min-height="min-h-24"
          placeholder="A few lines in your own words…"
          label="Notes"
          @update="store.resources.Entry[id].value.notes = $event"
        />
      </label>

      <!-- Every time a recipe was made, oldest first. It only ever grows. -->
      <section v-if="isRecipe" class="flex flex-col gap-2">
        <h3 class="text-xs text-base-content/50 px-1">How it came out</h3>

        <p v-if="made.length === 0" class="text-sm text-base-content/50 px-1">
          Not made yet — or not written down. When you make it, write how it came out.
        </p>

        <div
          v-for="(m, i) in made"
          :key="i"
          class="rounded-box border border-current/15 p-3 flex flex-col gap-2"
        >
          <div class="flex flex-wrap items-center gap-2">
            <input
              type="date"
              class="input input-ghost input-sm flex-1 min-w-0"
              aria-label="The day it was made"
              :value="toDateInput(m.on)"
              @change="setMadeOn(i, $event)"
            />
            <button
              class="btn btn-ghost btn-sm text-base-content/50 shrink-0"
              @click="removeMaking(i)"
            >Take this one out</button>
          </div>
          <GrowTextarea
            :value="store.resources.Entry[id].value.made[i].howItCameOut"
            min-height="min-h-16"
            placeholder="How it came out this time…"
            label="How it came out"
            @update="store.resources.Entry[id].value.made[i].howItCameOut = $event"
          />
        </div>

        <button class="btn btn-ghost btn-sm self-start" @click="addMaking">
          Write down another time it was made
        </button>
      </section>

      <!-- The way round the circle: every move kept, oldest first. Quiet until opened. -->
      <details v-if="moves.length" class="rounded-box border border-current/15 px-3 py-2">
        <summary class="text-xs text-base-content/50 cursor-pointer">The way round the circle</summary>
        <div class="flex flex-col gap-2 pt-2">
          <div v-for="(m, i) in moves" :key="i" class="flex flex-wrap items-center gap-2">
            <span class="text-sm flex-1 min-w-0">{{ STAGE_LABEL[m.stage] }}</span>
            <input
              type="date"
              class="input input-ghost input-sm w-40"
              aria-label="The day it moved"
              :value="toDateInput(toDate(m.on))"
              @change="setMoveDay(i, $event)"
            />
            <button
              class="btn btn-ghost btn-sm text-base-content/50"
              @click="removeMove(i)"
            >Take this one out</button>
          </div>
        </div>
      </details>

      <div class="flex items-center justify-between gap-2">
        <span v-if="store.resources.Entry[id]?.writeError" class="text-error text-xs">Not saved.</span>
        <span v-else></span>
        <button
          class="btn btn-ghost btn-sm text-base-content/50"
          @click="emit('remove', id)"
        >Take this page out</button>
      </div>
    </div>
  </article>

  <div v-else class="card bg-base-100 border border-base-300 skeleton h-40"></div>
</template>
