<script setup lang="ts">
import { computed, ref } from 'vue';
import { FileImage } from '@lumenize/ui';
import { client, store } from '../nebula';
import {
  ARCHETYPES, ARCHETYPE_LABEL, SEASONS, SEASON_BAND, SEASON_LABEL,
  STAGE_LABEL, nextStage, prettyDate,
} from '../seasons';

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ close: [] }>();

const snap = computed(() => store.resources.Recipe[props.id]);
const confirmingDelete = ref(false);
const busy = ref(false);
const error = ref<string>();

async function advance() {
  const v = snap.value?.value;
  if (!v) return;
  busy.value = true;
  error.value = undefined;
  const next = nextStage(v.stage);
  try {
    await client.resources.transaction({
      [props.id]: {
        op: 'update', typeName: 'Recipe',
        value: { ...v, stage: next, journey: [...v.journey, { stage: next, at: new Date().toISOString() }] },
      },
    });
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function remove() {
  busy.value = true;
  error.value = undefined;
  try {
    const almanac = store.resources.Almanac[client.claims.sub]?.value;
    const ops: Record<string, any> = { [props.id]: { op: 'delete', typeName: 'Recipe' } };
    if (almanac) {
      ops[client.claims.sub] = {
        op: 'update', typeName: 'Almanac',
        value: { ...almanac, recipes: almanac.recipes.filter((r) => r !== props.id) },
      };
    }
    await client.resources.transaction(ops);
    emit('close');
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div v-if="snap?.readError" role="alert" class="alert alert-warning">
    {{ snap.readError.message }}
  </div>

  <div v-else-if="snap?.value" class="flex flex-col gap-5">
    <div :class="['h-1.5 w-full rounded-full', SEASON_BAND[snap.value.season]]"></div>

    <div class="flex flex-col gap-1">
      <h2 class="text-2xl leading-snug break-words">{{ snap.value.title }}</h2>
      <p class="text-sm text-base-content/60">
        {{ SEASON_LABEL[snap.value.season] }} · {{ ARCHETYPE_LABEL[snap.value.archetype] }}
        <template v-if="snap.value.supporting?.length">
          · also {{ snap.value.supporting.map((a) => ARCHETYPE_LABEL[a]).join(', ') }}
        </template>
      </p>
    </div>

    <FileImage
      v-if="snap.value.photo"
      :resource="id"
      :valid-from="snap.meta.validFrom"
      :file="snap.value.photo"
      :alt="snap.value.title"
      class="h-64 w-full object-cover rounded-box"
    />

    <div class="flex flex-col gap-1">
      <p v-if="snap.value.serves" class="text-sm">
        <span class="text-base-content/60">Serves </span>{{ snap.value.serves }}
      </p>
      <p v-if="snap.value.writtenBy" class="text-sm">
        <span class="text-base-content/60">Written by </span>{{ snap.value.writtenBy }}
      </p>
      <p v-if="snap.value.cameFrom" class="text-sm">
        <span class="text-base-content/60">Came from </span>{{ snap.value.cameFrom }}
      </p>
    </div>

    <div class="divider my-0"></div>

    <div class="flex flex-col gap-3">
      <div class="flex flex-wrap items-center gap-2">
        <span class="badge badge-lg badge-outline">{{ STAGE_LABEL[snap.value.stage] }}</span>
        <button class="btn btn-primary btn-sm" :disabled="busy" @click="advance">
          Move on to {{ STAGE_LABEL[nextStage(snap.value.stage)] }}
        </button>
      </div>

      <div class="flex flex-col gap-1">
        <span class="text-sm text-base-content/60">How it has travelled</span>
        <ul class="text-sm text-base-content/70 flex flex-col gap-0.5">
          <li v-for="(step, i) in snap.value.journey" :key="i">
            {{ STAGE_LABEL[step.stage] }} — {{ prettyDate(step.at) ?? 'a while ago' }}
          </li>
        </ul>
      </div>
    </div>

    <div class="divider my-0"></div>

    <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <label class="flex flex-col gap-1">
        <span class="text-sm text-base-content/60">Season</span>
        <select v-model="store.resources.Recipe[id].value.season" class="select w-full">
          <option v-for="s in SEASONS" :key="s" :value="s">{{ SEASON_LABEL[s] }}</option>
        </select>
      </label>
      <label class="flex flex-col gap-1">
        <span class="text-sm text-base-content/60">Archetype</span>
        <select v-model="store.resources.Recipe[id].value.archetype" class="select w-full">
          <option v-for="a in ARCHETYPES" :key="a" :value="a">{{ ARCHETYPE_LABEL[a] }}</option>
        </select>
      </label>
    </div>

    <label class="flex flex-col gap-1">
      <span class="text-sm text-base-content/60">Serves</span>
      <input
        v-model="store.resources.Recipe[id].value.serves"
        class="input w-full"
        placeholder="4, or a tableful"
      />
    </label>

    <label class="flex flex-col gap-1">
      <span class="text-sm text-base-content/60">Notes</span>
      <textarea
        v-model="store.resources.Recipe[id].value.notes"
        class="textarea w-full"
        rows="5"
        placeholder="What you've read, what you tried, what you'd change."
      ></textarea>
    </label>

    <p v-if="error" role="alert" class="text-error text-sm">{{ error }}</p>

    <div class="flex flex-wrap gap-2 justify-between items-center">
      <div v-if="!confirmingDelete">
        <button class="btn btn-ghost btn-sm text-error" @click="confirmingDelete = true">Remove this recipe</button>
      </div>
      <div v-else class="flex flex-wrap gap-2 items-center">
        <span class="text-sm text-base-content/70">Remove it for good?</span>
        <button class="btn btn-error btn-sm" :disabled="busy" @click="remove">Yes, remove</button>
        <button class="btn btn-ghost btn-sm" @click="confirmingDelete = false">Keep it</button>
      </div>
      <button class="btn btn-ghost" @click="emit('close')">Close</button>
    </div>
  </div>

  <div v-else class="skeleton h-64"></div>
</template>
