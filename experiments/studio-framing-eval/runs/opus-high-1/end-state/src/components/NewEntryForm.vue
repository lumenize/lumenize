<script setup lang="ts">
import { ref } from 'vue';
import { client } from '../nebula';
import { navigate } from '../url';
import { KINDS, KIND_LABEL, SEASON_LABEL, hemisphereOf, parseYear, seasonOrder, useMyName, type Archetype, type Kind, type Season } from '../almanac';
import KindIcon from './KindIcon.vue';
import ArchetypePicker from './ArchetypePicker.vue';

const props = defineProps<{ almanacId: string; season: Season; year: number }>();
const emit = defineEmits<{ close: [] }>();

const myName = useMyName();
const seasons = seasonOrder(hemisphereOf(props.almanacId));
const title = ref('');
const kind = ref<Kind>('recipe');
const season = ref<Season>(props.season);
const yearText = ref(String(props.year));
const archetype = ref<Archetype | undefined>(undefined);
const supporting = ref<Archetype[]>([]);
const saving = ref(false);
const error = ref('');

async function save() {
  const year = parseYear(yearText.value);
  if (!title.value.trim()) { error.value = 'Give the page a title first.'; return; }
  if (year === null) { error.value = 'The year should be four digits, like 2025.'; return; }
  if (!archetype.value) { error.value = 'Choose the spirit it mostly carries.'; return; }
  saving.value = true;
  error.value = '';
  const id = crypto.randomUUID();
  try {
    await client.resources.transaction({
      [id]: {
        op: 'create', typeName: 'Entry', nodeId: props.almanacId,
        value: {
          kind: kind.value, title: title.value.trim(), stage: 'imagining',
          archetype: archetype.value,
          ...(supporting.value.length > 0 ? { supporting: supporting.value.filter((a) => a !== archetype.value) } : {}),
          season: season.value, year, notes: {},
          writtenBy: myName.value, origin: 'fresh',
        },
      },
    });
    navigate({ entry: id, season: season.value, year: String(year) });
  } catch (err) {
    error.value = `This page couldn't be saved just now. ${(err as Error).message}`;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <form class="card bg-base-200 border border-base-300" @submit.prevent="save">
    <div class="card-body gap-4 p-4 sm:p-6">
      <h3 class="text-lg">A new page</h3>
      <input v-model="title" class="input w-full" placeholder="What is it? e.g. Plum jam, Sweet peas, A walk to the lake" />
      <div class="flex flex-wrap gap-2">
        <button
          v-for="k in KINDS" :key="k" type="button"
          class="btn btn-sm" :class="kind === k ? 'btn-primary' : 'btn-ghost border-base-300'"
          @click="kind = k"
        >
          <KindIcon :kind="k" icon-class="size-4" /> {{ KIND_LABEL[k] }}
        </button>
      </div>
      <div class="flex flex-col gap-2">
        <span class="font-display text-base">What spirit does it carry?</span>
        <ArchetypePicker
          :main="archetype" :supporting="supporting" show-supporting
          @main="(a) => (archetype = a)" @supporting="(s) => (supporting = s)"
        />
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-sm text-base-content/70">For</span>
        <select v-model="season" class="select select-sm w-32">
          <option v-for="s in seasons" :key="s" :value="s">{{ SEASON_LABEL[s] }}</option>
        </select>
        <input v-model="yearText" class="input input-sm w-24" inputmode="numeric" aria-label="Year" />
      </div>
      <p v-if="error" role="alert" class="text-sm text-error">{{ error }}</p>
      <div class="flex flex-wrap justify-end gap-2">
        <button type="button" class="btn btn-ghost" @click="emit('close')">Not now</button>
        <button type="submit" class="btn btn-primary" :disabled="saving">Begin imagining</button>
      </div>
    </div>
  </form>
</template>
