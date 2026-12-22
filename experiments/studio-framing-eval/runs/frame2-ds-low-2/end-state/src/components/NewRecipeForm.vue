<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { client, store } from '../nebula';
import { ALMANAC_NODE_ID, type Archetype, type Season } from '../ontology';
import { ARCHETYPES, SEASONS, archetypeLabel, seasonLabel, seasonDot } from '../almanac';

const emit = defineEmits<{ close: []; created: [id: string] }>();

const title = ref('');
const season = ref<Season>('summer');
const archetype = ref<Archetype>('gather');
const supporting = ref<Archetype[]>([]);
const source = ref('');
const error = ref<string>();
const saving = ref(false);

// The person's own name, as a field they can see and change — the profile may not
// have arrived yet when the form opens, so it fills in when it does.
const authorName = ref('');
const profileName = computed(() => {
  const profile = store.lmz.profiles[client.claims.profileId]?.value;
  return profile?.name ?? profile?.nickname ?? '';
});
watch(profileName, (name) => {
  if (name && !authorName.value) authorName.value = name;
}, { immediate: true });

function toggleSupporting(a: Archetype) {
  supporting.value = supporting.value.includes(a)
    ? supporting.value.filter((x) => x !== a)
    : [...supporting.value, a];
}

async function create() {
  const name = title.value.trim();
  if (!name) {
    error.value = 'Give it a name first — anything you like.';
    return;
  }
  saving.value = true;
  error.value = undefined;
  const id = crypto.randomUUID();
  const now = new Date();
  try {
    await client.resources.transaction({
      [id]: {
        op: 'create',
        typeName: 'Recipe',
        nodeId: ALMANAC_NODE_ID,
        value: {
          title: name,
          stage: 'imagining',
          season: season.value,
          archetype: archetype.value,
          supporting: supporting.value,
          writtenOn: now,
          authorName: authorName.value.trim() || undefined,
          source: source.value.trim() || undefined,
          history: [{ stage: 'imagining', at: now }],
        },
      },
    });
    emit('created', id);
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <form class="flex flex-col gap-4" @submit.prevent="create">
    <div class="flex flex-col gap-1">
      <label class="text-sm text-base-content/70" for="new-title">What is it called?</label>
      <input id="new-title" v-model="title" class="input w-full" placeholder="Plum galette" />
    </div>

    <div class="flex flex-col gap-1">
      <span class="text-sm text-base-content/70">Which season does it belong to?</span>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="s in SEASONS"
          :key="s"
          type="button"
          class="btn btn-sm"
          :class="season === s ? 'btn-primary' : 'btn-ghost'"
          @click="season = s"
        >
          <span class="size-2.5 rounded-full" :class="seasonDot[s]" />
          {{ seasonLabel(s) }}
        </button>
      </div>
      <p class="text-xs text-base-content/50">
        The season it belongs to — a summer thing stays a summer thing, even written down in January.
      </p>
    </div>

    <div class="flex flex-col gap-1">
      <span class="text-sm text-base-content/70">Its main archetype</span>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="a in ARCHETYPES"
          :key="a"
          type="button"
          class="btn btn-sm"
          :class="archetype === a ? 'btn-primary' : 'btn-ghost'"
          @click="archetype = a"
        >
          {{ archetypeLabel(a) }}
        </button>
      </div>
    </div>

    <div class="flex flex-col gap-1">
      <span class="text-sm text-base-content/70">Any supporting ones? (a few, or none)</span>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="a in ARCHETYPES"
          :key="a"
          type="button"
          class="btn btn-xs"
          :class="supporting.includes(a) ? 'btn-secondary' : 'btn-ghost'"
          @click="toggleSupporting(a)"
        >
          {{ archetypeLabel(a) }}
        </button>
      </div>
    </div>

    <div class="flex flex-col gap-1">
      <label class="text-sm text-base-content/70" for="new-author">Who wrote it down? (optional)</label>
      <input id="new-author" v-model="authorName" class="input w-full" placeholder="Me, or Grandma" />
    </div>

    <div class="flex flex-col gap-1">
      <label class="text-sm text-base-content/70" for="new-source">Where did it come from? (optional)</label>
      <input id="new-source" v-model="source" class="input w-full" placeholder="A magazine, a friend, my own head" />
    </div>

    <p v-if="error" role="alert" class="text-sm text-error">{{ error }}</p>

    <div class="modal-action">
      <button type="button" class="btn btn-ghost" @click="emit('close')">Not now</button>
      <button type="submit" class="btn btn-primary" :disabled="saving">Write it down</button>
    </div>
  </form>
</template>
