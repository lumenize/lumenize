<script setup lang="ts">
import { ref } from 'vue';
import { client } from '../nebula';
import { myDisplayName } from '../me';
import type { Season } from '../ontology';
import { SEASON_LABEL, SEASONS } from '../season';
import { TEMPLATES, fieldsFromTemplate, templateBySlug } from '../templates';
import { go } from '../url';

const props = defineProps<{ nodeId: string; nowSeason: Season; template?: string }>();
const emit = defineEmits<{ close: [] }>();

const newTitle = ref('');
const newSeason = ref<Season | ''>('');
const newCameFrom = ref('');
const newTemplate = ref('');

// Choosing a template fills in only the title and season still left empty.
function chooseTemplate(slug: string) {
  newTemplate.value = slug;
  const t = templateBySlug(slug);
  if (!t) return;
  if (!newTitle.value.trim()) newTitle.value = t.name;
  if (!newSeason.value) newSeason.value = t.season;
}
if (props.template) chooseTemplate(props.template);

const addError = ref<string>();
const saving = ref(false);
async function addRecipe() {
  const title = newTitle.value.trim();
  if (!title) return;
  addError.value = undefined;
  saving.value = true;
  const id = crypto.randomUUID();
  const template = newTemplate.value ? templateBySlug(newTemplate.value) : undefined;
  try {
    const writtenBy = await myDisplayName();
    await client.resources.transaction({
      [id]: {
        op: 'create', typeName: 'Recipe', nodeId: props.nodeId,
        value: {
          title,
          season: newSeason.value || props.nowSeason,
          year: new Date().getFullYear(),
          stage: 'imagine',
          stageLog: [{ stage: 'imagine', at: new Date().toISOString() }],
          writtenBy,
          ...(newCameFrom.value.trim() ? { cameFrom: newCameFrom.value.trim() } : {}),
          shoppingList: [],
          guests: [],
          photos: [],
          ...(template ? fieldsFromTemplate(template) : {}),
        },
      },
    });
    emit('close');
    go({ recipe: id });
  } catch (err) {
    addError.value = (err as Error).message;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <form class="card bg-base-100 shadow-sm" @submit.prevent="addRecipe">
    <div class="card-body gap-4">
      <h2 class="font-display text-xl">A new recipe</h2>
      <input v-model="newTitle" class="input w-full" placeholder="Grandma's plum cake" aria-label="Title" required />
      <input v-model="newCameFrom" class="input w-full" placeholder="Where it came from (optional)" aria-label="Where it came from" />

      <div class="flex flex-col gap-2" role="group" aria-label="Start from a template?">
        <span class="text-sm">Start from a template?</span>
        <div class="flex flex-wrap gap-2">
          <button
            type="button"
            class="btn btn-sm"
            :class="newTemplate === '' ? 'btn-primary' : 'btn-outline'"
            :aria-pressed="newTemplate === ''"
            @click="newTemplate = ''"
          >A blank page</button>
          <button
            v-for="t in TEMPLATES"
            :key="t.slug"
            type="button"
            class="btn btn-sm"
            :class="newTemplate === t.slug ? 'btn-primary' : 'btn-outline'"
            :aria-pressed="newTemplate === t.slug"
            @click="chooseTemplate(t.slug)"
          >{{ t.name }}</button>
        </div>
        <p v-if="newTemplate" class="text-xs text-base-content/60">It becomes your own copy to change however you like.</p>
      </div>

      <div class="flex flex-col gap-2" role="group" aria-label="For which season?">
        <span class="text-sm">For which season?</span>
        <div class="flex flex-wrap gap-2">
          <button
            type="button"
            class="btn btn-sm"
            :class="newSeason === '' ? 'btn-primary' : 'btn-outline'"
            @click="newSeason = ''"
          >This one ({{ SEASON_LABEL[nowSeason] }})</button>
          <button
            v-for="s in SEASONS"
            :key="s"
            type="button"
            class="btn btn-sm"
            :class="newSeason === s ? 'btn-primary' : 'btn-outline'"
            @click="newSeason = s"
          >{{ SEASON_LABEL[s] }}</button>
        </div>
      </div>

      <p v-if="addError" role="alert" class="text-error text-sm">{{ addError }}</p>
      <div class="flex flex-wrap gap-2">
        <button type="submit" class="btn btn-primary" :disabled="saving">Begin imagining</button>
        <button type="button" class="btn btn-ghost" @click="emit('close')">Not now</button>
      </div>
    </div>
  </form>
</template>
