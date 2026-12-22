<script setup lang="ts">
import { computed, ref } from 'vue';
import { client, store } from '../nebula';
import {
  ARCHETYPES, SEASON_LABEL, SEASON_DOT, seasonOf, fromDateInput, todayInput, withoutUndefined,
  type Archetype, type Hemisphere,
} from '../seasons';

const props = defineProps<{ almanacId: string; hemisphere: Hemisphere }>();
const emit = defineEmits<{ close: []; created: [id: string] }>();

const title = ref('');
const about = ref('');
const day = ref(todayInput());
const writtenBy = ref('');
const cameFrom = ref('');
const main = ref<Archetype>('dream');
const supporting = ref<Archetype[]>([]);
const error = ref<string>();
const saving = ref(false);

const season = computed(() => seasonOf(fromDateInput(day.value), props.hemisphere));

function toggleSupporting(a: Archetype) {
  if (main.value === a) return;
  supporting.value = supporting.value.includes(a)
    ? supporting.value.filter((x) => x !== a)
    : [...supporting.value, a];
}

function pickMain(a: Archetype) {
  main.value = a;
  supporting.value = supporting.value.filter((x) => x !== a);
}

async function save() {
  error.value = undefined;
  const name = title.value.trim();
  if (!name) {
    error.value = 'Give it a name first.';
    return;
  }
  const theDay = fromDateInput(day.value);
  if (!theDay) {
    error.value = 'Pick the day it belongs to.';
    return;
  }
  const almanac = store.resources.Almanac[props.almanacId];
  if (!almanac?.value) {
    error.value = 'Your almanac is still opening — try again in a moment.';
    return;
  }

  saving.value = true;
  const id = crypto.randomUUID();
  try {
    await client.resources.transaction({
      [id]: {
        op: 'create',
        typeName: 'Recipe',
        nodeId: almanac.meta.nodeId,
        value: withoutUndefined({
          title: name,
          about: about.value.trim() || undefined,
          day: theDay,
          writtenBy: writtenBy.value.trim() || undefined,
          cameFrom: cameFrom.value.trim() || undefined,
          mainArchetype: main.value,
          supportingArchetypes: supporting.value.length ? [...supporting.value] : undefined,
          stage: 'imagining',
          history: [{ stage: 'imagining', at: new Date() }],
        }),
      },
      [props.almanacId]: {
        op: 'update',
        typeName: 'Almanac',
        value: { hemisphere: almanac.value.hemisphere, entries: [id, ...almanac.value.entries] },
      },
    });
    emit('created', id);
  } catch (err) {
    error.value = (err as Error)?.message || 'That did not save — try again.';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <form class="card bg-base-100" @submit.prevent="save">
    <div class="card-body gap-4">
      <h2 class="card-title text-xl">Write a new recipe into your almanac</h2>

      <div class="flex flex-col gap-2">
        <label class="text-xs uppercase tracking-wide text-base-content/60" for="new-title">Its name</label>
        <input id="new-title" v-model="title" class="input input-lg w-full font-display text-2xl" placeholder="Plum cake" />
      </div>

      <div class="flex flex-col gap-2">
        <label class="text-xs uppercase tracking-wide text-base-content/60" for="new-about">A few words about it</label>
        <textarea id="new-about" v-model="about" class="textarea w-full leading-relaxed" rows="3" placeholder="What it is, how it tastes, why it matters."></textarea>
      </div>

      <div class="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div class="flex min-w-0 flex-1 flex-col gap-2">
          <label class="text-xs uppercase tracking-wide text-base-content/60" for="new-day">The day it belongs to</label>
          <input id="new-day" v-model="day" type="date" class="input w-full" />
        </div>
        <span v-if="season" class="badge badge-lg gap-2 self-start sm:self-auto">
          <span class="size-2.5 rounded-full" :class="SEASON_DOT[season]"></span>
          {{ SEASON_LABEL[season] }}
        </span>
      </div>

      <div class="flex flex-col gap-3 sm:flex-row">
        <div class="flex min-w-0 flex-1 flex-col gap-2">
          <label class="text-xs uppercase tracking-wide text-base-content/60" for="new-by">Who wrote it</label>
          <input id="new-by" v-model="writtenBy" class="input w-full" placeholder="Grandma" />
        </div>
        <div class="flex min-w-0 flex-1 flex-col gap-2">
          <label class="text-xs uppercase tracking-wide text-base-content/60" for="new-from">Where it came from</label>
          <input id="new-from" v-model="cameFrom" class="input w-full" placeholder="Her handwritten card, from her kitchen in Kraków." />
        </div>
      </div>

      <div class="flex flex-col gap-2">
        <span class="text-xs uppercase tracking-wide text-base-content/60">Its main archetype</span>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="a in ARCHETYPES"
            :key="a.id"
            type="button"
            class="btn btn-sm rounded-full"
            :class="main === a.id ? 'btn-primary' : 'btn-outline'"
            @click="pickMain(a.id)"
          >
            {{ a.label }}
          </button>
        </div>
      </div>

      <div class="flex flex-col gap-2">
        <span class="text-xs uppercase tracking-wide text-base-content/60">And a little of… (if you like)</span>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="a in ARCHETYPES"
            :key="a.id"
            type="button"
            class="btn btn-xs rounded-full"
            :class="main === a.id ? 'btn-disabled opacity-40' : supporting.includes(a.id) ? 'btn-secondary' : 'btn-outline'"
            :disabled="main === a.id"
            @click="toggleSupporting(a.id)"
          >
            {{ a.label }}
          </button>
        </div>
      </div>

      <p class="text-sm text-base-content/70">
        It will start out imagining — you can move it round the circle whenever you like, and add a photo afterwards.
      </p>

      <p v-if="error" role="alert" class="text-error">{{ error }}</p>

      <div class="card-actions flex-col gap-2 sm:flex-row sm:justify-end">
        <button type="button" class="btn btn-ghost w-full sm:w-auto" :disabled="saving" @click="emit('close')">Cancel</button>
        <button type="submit" class="btn btn-primary w-full sm:w-auto" :disabled="saving">
          {{ saving ? 'Writing it in…' : 'Write it in' }}
        </button>
      </div>
    </div>
  </form>
</template>
