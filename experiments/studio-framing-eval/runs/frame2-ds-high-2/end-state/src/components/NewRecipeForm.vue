<script setup lang="ts">
import { ref } from 'vue';
import type { Archetype, Season } from '../ontology';
import type { NewRecipe } from '../shapes';
import { ARCHETYPES, ARCHETYPE_LABEL, SEASONS, SEASON_LABEL } from '../seasons';

const props = defineProps<{ defaultSeason: Season; defaultAuthor?: string }>();
const emit = defineEmits<{ save: [recipe: NewRecipe]; cancel: [] }>();

const name = ref('');
const season = ref<Season>(props.defaultSeason);
const archetype = ref<Archetype>('dream');
const supporting = ref<Archetype[]>([]);
const author = ref(props.defaultAuthor ?? '');
const source = ref('');
const dream = ref('');

function toggleSupporting(a: Archetype) {
  supporting.value = supporting.value.includes(a)
    ? supporting.value.filter((x) => x !== a)
    : [...supporting.value, a];
}

function save() {
  if (!name.value.trim()) return;
  emit('save', {
    name: name.value.trim(),
    season: season.value,
    archetype: archetype.value,
    supporting: supporting.value,
    author: author.value.trim() || undefined,
    source: source.value.trim() || undefined,
    dream: dream.value.trim() || undefined,
  });
}
</script>

<template>
  <form class="card bg-base-200 border border-base-300" @submit.prevent="save">
    <div class="card-body gap-4">
      <h3 class="text-xl">A new recipe</h3>
      <p class="text-sm text-base-content/70">
        It can start as a little dream. Nothing here has to be filled in but a name.
      </p>

      <label class="flex flex-col gap-1">
        <span class="text-sm text-base-content/70">What is it called?</span>
        <input v-model="name" class="input w-full" placeholder="Grandma's plum cake" />
      </label>

      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label class="flex flex-col gap-1">
          <span class="text-sm text-base-content/70">Which season does it belong to?</span>
          <select v-model="season" class="select w-full">
            <option v-for="s in SEASONS" :key="s" :value="s">{{ SEASON_LABEL[s] }}</option>
          </select>
        </label>
        <label class="flex flex-col gap-1">
          <span class="text-sm text-base-content/70">What spirit does it carry?</span>
          <select v-model="archetype" class="select w-full">
            <option v-for="a in ARCHETYPES" :key="a" :value="a">{{ ARCHETYPE_LABEL[a] }}</option>
          </select>
        </label>
      </div>

      <div class="flex flex-col gap-2">
        <span class="text-sm text-base-content/70">And any others, if it carries more than one</span>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="a in ARCHETYPES"
            :key="a"
            type="button"
            class="btn btn-sm rounded-full"
            :class="supporting.includes(a) ? 'btn-secondary' : 'btn-ghost border border-base-300'"
            @click="toggleSupporting(a)"
          >
            {{ ARCHETYPE_LABEL[a] }}
          </button>
        </div>
      </div>

      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label class="flex flex-col gap-1">
          <span class="text-sm text-base-content/70">Who wrote it down?</span>
          <input v-model="author" class="input w-full" placeholder="Your name" />
        </label>
        <label class="flex flex-col gap-1">
          <span class="text-sm text-base-content/70">Where did it come from?</span>
          <input v-model="source" class="input w-full" placeholder="Grandma's notebook" />
        </label>
      </div>

      <label class="flex flex-col gap-1">
        <span class="text-sm text-base-content/70">The little dream</span>
        <textarea
          v-model="dream"
          class="textarea w-full"
          rows="3"
          placeholder="What made you think of it?"
        ></textarea>
      </label>

      <div class="flex flex-wrap gap-2">
        <button type="submit" class="btn btn-primary" :disabled="!name.trim()">Keep it</button>
        <button type="button" class="btn btn-ghost" @click="emit('cancel')">Not now</button>
      </div>
    </div>
  </form>
</template>
