<script setup lang="ts">
import { computed, ref } from 'vue';
import { client, store } from '../nebula';
import { SEASONS, SEASON_LABEL, STAGES, STAGE_LABEL, STAGE_PAST, nextStage } from '../almanac';
import type { Season, Stage } from '../ontology';
import Pencil from '~icons/lucide/pencil';

const props = defineProps<{ id: string; readOnly?: boolean }>();
const emit = defineEmits<{ close: [] }>();

const recipe = computed(() => store.resources.Recipe[props.id]?.value);
const confirming = ref(false);
/** Whether the boxes are out. What a person is doing stays out of the URL, so this
 *  is local: a recipe opens as a page to read, and Edit brings the boxes out. */
const editing = ref(false);

const journey = computed(() => {
  const steps = recipe.value?.journey ?? [];
  return steps.map((step: { stage: string; season: string }) => ({
    text: `${STAGE_PAST[step.stage as Stage]} in ${SEASON_LABEL[step.season as Season].toLowerCase()}`,
  }));
});

/** Move the recipe to a stage, remembering the season it moved in. */
function setStage(stage: Stage) {
  if (props.readOnly) return;
  const snap = store.resources.Recipe[props.id];
  if (!snap?.value) return;
  snap.value.stage = stage;
  snap.value.journey = [...(snap.value.journey ?? []), { stage, season: snap.value.season }];
}

function onStageChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value as Stage;
  if (STAGES.includes(value)) setStage(value);
}

function moveAlong() {
  const current = recipe.value?.stage as Stage | undefined;
  if (current) setStage(nextStage(current));
}

async function letGo() {
  if (props.readOnly) return;
  try {
    await client.resources.transaction({ [props.id]: { op: 'delete', typeName: 'Recipe' } });
    emit('close');
  } catch {
    store.lmz.toasts.push({ message: 'That one could not be let go just now. Try again?', color: 'warning' });
  }
}
</script>

<template>
  <div class="modal-box max-w-xl">
    <div v-if="store.resources.Recipe[id]?.readError" role="alert" class="alert alert-warning">
      {{ store.resources.Recipe[id].readError.message }}
    </div>
    <div v-else-if="!recipe" class="skeleton h-40 w-full"></div>

    <template v-else>
      <!-- The page: read it first, softly. -->
      <template v-if="!editing">
        <div class="mb-4 flex items-start gap-2">
          <h3 class="min-w-0 flex-1 break-words font-display text-2xl font-semibold sm:text-3xl">
            {{ recipe.title }}
          </h3>
          <button type="button" class="btn btn-ghost btn-sm" @click="emit('close')">Close</button>
        </div>

        <div class="flex flex-col gap-5">
          <div class="flex flex-wrap items-center gap-2">
            <span class="badge badge-secondary badge-sm">{{ SEASON_LABEL[recipe.season] }}</span>
            <span class="badge badge-outline badge-sm">{{ STAGE_LABEL[recipe.stage] }}</span>
          </div>

          <p v-if="readOnly" class="rounded-box bg-base-200 p-3 text-sm text-base-content/70">
            This is someone else's almanac, so you are reading it, not changing it.
          </p>

          <p v-if="recipe.notes" class="whitespace-pre-line text-base leading-relaxed text-base-content/90">
            {{ recipe.notes }}
          </p>
          <p v-else class="text-base-content/50 italic">Nothing written down here yet.</p>

          <div v-if="journey.length" class="rounded-box bg-base-200/70 p-4">
            <p class="mb-1 text-sm text-base-content/70">Its journey so far</p>
            <ol class="flex flex-col gap-1">
              <li v-for="(step, i) in journey" :key="i" class="text-sm">{{ step.text }}</li>
            </ol>
          </div>

          <dl class="flex flex-col gap-2 text-sm">
            <div v-if="recipe.fromWhom" class="flex gap-2">
              <dt class="text-base-content/60">From</dt>
              <dd class="min-w-0 break-words">{{ recipe.fromWhom }}</dd>
            </div>
            <div v-if="recipe.cameFrom" class="flex gap-2">
              <dt class="text-base-content/60">Where it came from</dt>
              <dd class="min-w-0 break-words">{{ recipe.cameFrom }}</dd>
            </div>
            <div v-if="recipe.writtenBy" class="flex gap-2">
              <dt class="text-base-content/60">Written down by</dt>
              <dd class="min-w-0 break-words">{{ recipe.writtenBy }}</dd>
            </div>
          </dl>

          <div v-if="!readOnly" class="flex flex-wrap items-center gap-2">
            <button type="button" class="btn btn-primary" @click="moveAlong">
              {{ recipe.stage === 'reflecting' ? 'Begin imagining it again' : `Move along to ${STAGE_LABEL[nextStage(recipe.stage)]}` }}
            </button>
            <button type="button" class="btn btn-ghost btn-sm" @click="editing = true">
              <Pencil class="size-4" />
              Edit
            </button>
          </div>
        </div>
      </template>

      <!-- The boxes, only when someone actually wants to change something. -->
      <template v-else>
        <div class="mb-4 flex items-start gap-2">
          <h3 class="min-w-0 flex-1 break-words font-display text-2xl font-semibold">Changing this one</h3>
          <button type="button" class="btn btn-ghost btn-sm" @click="editing = false">Done</button>
        </div>

        <div class="flex flex-col gap-4">
          <label class="flex flex-col gap-1">
            <span class="text-sm text-base-content/70">Title</span>
            <input v-model="store.resources.Recipe[id].value.title" class="input w-full" />
          </label>

          <div class="flex flex-col gap-4 sm:flex-row">
            <label class="flex min-w-0 flex-1 flex-col gap-1">
              <span class="text-sm text-base-content/70">Season</span>
              <select v-model="store.resources.Recipe[id].value.season" class="select w-full">
                <option v-for="s in SEASONS" :key="s" :value="s">{{ SEASON_LABEL[s] }}</option>
              </select>
            </label>
            <label class="flex min-w-0 flex-1 flex-col gap-1">
              <span class="text-sm text-base-content/70">Stage</span>
              <select :value="recipe.stage" class="select w-full" @change="onStageChange">
                <option v-for="s in STAGES" :key="s" :value="s">{{ STAGE_LABEL[s] }}</option>
              </select>
            </label>
          </div>

          <label class="flex flex-col gap-1">
            <span class="text-sm text-base-content/70">From whom</span>
            <input
              v-model="store.resources.Recipe[id].value.fromWhom"
              class="input w-full"
              placeholder="Grandma, an aunt, a friend…"
            />
          </label>

          <label class="flex flex-col gap-1">
            <span class="text-sm text-base-content/70">Where it came from</span>
            <input
              v-model="store.resources.Recipe[id].value.cameFrom"
              class="input w-full"
              placeholder="Grandma's kitchen, a friend, a book…"
            />
          </label>

          <label class="flex flex-col gap-1">
            <span class="text-sm text-base-content/70">Written down by</span>
            <input
              v-model="store.resources.Recipe[id].value.writtenBy"
              class="input w-full"
              placeholder="Who wrote this one down"
            />
          </label>

          <label class="flex flex-col gap-1">
            <span class="text-sm text-base-content/70">Notes</span>
            <textarea
              v-model="store.resources.Recipe[id].value.notes"
              class="textarea min-h-28 w-full"
              placeholder="Anything worth remembering."
            ></textarea>
          </label>

          <div class="flex flex-wrap items-center gap-2">
            <button v-if="!confirming" type="button" class="btn btn-ghost btn-sm" @click="confirming = true">
              Let this one go
            </button>
            <template v-else>
              <span class="text-sm text-base-content/70">Let this one go?</span>
              <button type="button" class="btn btn-error btn-sm" @click="letGo">Yes, let it go</button>
              <button type="button" class="btn btn-ghost btn-sm" @click="confirming = false">Keep it</button>
            </template>
          </div>
        </div>
      </template>
    </template>
  </div>
</template>
