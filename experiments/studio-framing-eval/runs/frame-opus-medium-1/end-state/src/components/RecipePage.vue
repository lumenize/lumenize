<script setup lang="ts">
import { computed, ref } from 'vue';
import ArrowLeft from '~icons/lucide/arrow-left';
import ArrowRight from '~icons/lucide/arrow-right';
import Plus from '~icons/lucide/plus';
import Copy from '~icons/lucide/copy';
import Pencil from '~icons/lucide/pencil';
import Check from '~icons/lucide/check';
import { client, store } from '../nebula';
import { go } from '../nav';
import { hemisphere, startRound } from '../almanac';
import { SEASON_CLASSES, STAGE_INFO, formatDay, midSentence, roundDate, seasonName, seasonOf, type Season } from '../seasons';
import PhotoField from './PhotoField.vue';
import StageCircle from './StageCircle.vue';

const props = defineProps<{ id: string }>();
const entry = computed(() => store.resources.Recipe[props.id]);
const recipeNode = computed(() => entry.value?.meta?.nodeId);
const roundsQuery = computed(() => recipeNode.value
  ? store.queryCurrent({ typeName: 'Round', nodeId: recipeNode.value, filter: { 'value.recipe': props.id } })
  : undefined);

/** Newest first, by the date each round's season follows. */
const sortedRounds = computed(() => {
  const ids = roundsQuery.value?.ids;
  if (!ids) return undefined;
  const dateOf = (id: string) => {
    const r = store.resources.Round[id]?.value;
    return r ? roundDate(r) ?? '' : '';
  };
  return [...ids].sort((a, b) => dateOf(b).localeCompare(dateOf(a)));
});
const latestId = computed(() => sortedRounds.value?.[0]);
const latest = computed(() => (latestId.value ? store.resources.Round[latestId.value]?.value : undefined));
const earlier = computed(() => sortedRounds.value?.slice(1) ?? []);

function seasonOfRound(rid: string): Season {
  const r = store.resources.Round[rid]?.value;
  return seasonOf(r ? roundDate(r) : undefined, hemisphere()) ?? 'autumn';
}
function titleOfRound(rid: string): string {
  const r = store.resources.Round[rid]?.value;
  return r ? seasonName(roundDate(r), hemisphere()) ?? 'A round' : '…';
}

const canWrite = computed(() => {
  const p = recipeNode.value ? client.resources.permissionAt(recipeNode.value) : undefined;
  return p === 'write' || p === 'admin';
});

const keeperName = computed(() => {
  const pid = entry.value?.value?.keptBy;
  if (!pid) return null;
  const p = store.lmz.profiles[pid]?.value;
  return p?.name ?? p?.nickname ?? null;
});

/** Reading the recipe, or writing in it. What the person is doing, so it stays out of the URL. */
const editing = ref(false);

const starting = ref(false);
async function begin(fromId?: string) {
  const nodeId = recipeNode.value;
  if (!nodeId) return;
  starting.value = true;
  try {
    const from = fromId ? store.resources.Round[fromId]?.value : undefined;
    const id = await startRound(props.id, nodeId, from && fromId
      ? { id: fromId, learning: from.learning.notes, preparing: from.preparing.notes, lists: from.lists }
      : undefined);
    go({ round: id });
  } catch (err) {
    store.lmz.toasts.push({ message: `The round could not be started: ${(err as Error).message}`, color: 'error' });
  } finally {
    starting.value = false;
  }
}

function setPhoto(file: { id: string; name: string; type: string; size: number } | undefined) {
  const value = entry.value?.value;
  if (!value) return;
  if (file) value.photo = file;
  else delete value.photo;
}
</script>

<template>
  <section class="flex flex-col gap-6">
    <a href="?" class="btn btn-ghost btn-sm self-start" @click.prevent="go({})">
      <ArrowLeft class="size-4" /> All recipes
    </a>

    <div v-if="entry?.readError" role="alert" class="alert alert-warning">This recipe isn't open to you.</div>
    <div v-else-if="entry === null" class="alert alert-info">There's no recipe here.</div>
    <div v-else-if="entry?.meta?.deleted" class="alert alert-info">This recipe was put away.</div>
    <div v-else-if="!entry?.value" class="flex flex-col gap-3">
      <div class="skeleton h-10 w-2/3"></div>
      <div class="skeleton h-40 w-full"></div>
    </div>
    <template v-else>
      <!-- Whose it is, and where it came from: the first lines of the story. -->
      <header class="flex flex-col gap-1">
        <h1 class="text-3xl break-words sm:text-4xl">{{ entry.value.title || 'A recipe with no name yet' }}</h1>
        <p v-if="entry.value.writtenBy || entry.value.cameFrom" class="font-display text-lg text-base-content/80 break-words">
          <template v-if="entry.value.writtenBy">{{ entry.value.writtenBy }}'s</template>
          <template v-if="entry.value.writtenBy && entry.value.cameFrom">, from </template>
          <template v-else-if="entry.value.cameFrom">From </template>
          <template v-if="entry.value.cameFrom">{{ midSentence(entry.value.cameFrom) }}</template>
        </p>
      </header>

      <PhotoField
        v-if="entry.value.photo || (canWrite && editing)"
        :resource-id="id"
        :valid-from="entry.meta.validFrom"
        :node-id="entry.meta.nodeId!"
        :file="entry.value.photo"
        :alt="entry.value.title"
        invite="A photo of the dish, if you have one"
        @picked="setPhoto"
        @remove="setPhoto(undefined)"
      />

      <!-- The latest round, in its season's colour. -->
      <div v-if="roundsQuery?.readError" role="alert" class="alert alert-warning">{{ roundsQuery.readError.message }}</div>
      <div v-else-if="sortedRounds === undefined" class="skeleton h-36 w-full"></div>
      <div v-else-if="!latestId" class="card bg-base-200">
        <div class="card-body gap-3">
          <p class="text-base-content/80">No rounds yet. When the season feels right, start one, even if it's only an idea for now.</p>
          <button v-if="canWrite" class="btn btn-primary self-start" :disabled="starting" @click="begin()">
            <Plus class="size-4" /> Start a round
          </button>
        </div>
      </div>
      <article v-else class="rounded-box p-5" :class="SEASON_CLASSES[seasonOfRound(latestId)].band">
        <div class="flex items-start gap-4">
        <!-- Where it sits in the circle of stages, quietly. -->
        <StageCircle v-if="latest" :stage="latest.stage" size="sm" class="order-last" />
        <a :href="`?round=${latestId}`" class="flex min-w-0 flex-1 flex-col gap-1" @click.prevent="go({ round: latestId })">
          <span class="badge self-start border-0" :class="SEASON_CLASSES[seasonOfRound(latestId)].badge">
            {{ latest?.stage === 'reflecting' ? 'Last time' : 'This time' }}
          </span>
          <h2 class="text-2xl">{{ titleOfRound(latestId) }}</h2>
          <p v-if="latest" class="text-base-content/80">
            {{ STAGE_INFO[latest.stage].label }}<template v-if="latest.day"> · {{ formatDay(latest.day) }}</template>
          </p>
          <p v-if="latest && latest[latest.stage].notes" class="mt-1 line-clamp-3 whitespace-pre-wrap text-base-content/80 italic">
            “{{ latest[latest.stage].notes }}”
          </p>
        </a>
        </div>

        <div class="mt-3 flex flex-wrap gap-2">
          <a :href="`?round=${latestId}`" class="btn btn-primary btn-sm" @click.prevent="go({ round: latestId })">
            Open this round <ArrowRight class="size-4" />
          </a>
          <button v-if="canWrite" class="btn btn-ghost btn-sm" :disabled="starting" title="Start a fresh round from this one" @click="begin(latestId)">
            <Copy class="size-4" /> Make it again
          </button>
        </div>
      </article>

      <!-- Earlier rounds, newest first. -->
      <div v-if="earlier.length > 0" class="flex flex-col gap-3">
        <h2 class="text-xl">Earlier times</h2>
        <ul class="flex flex-col gap-2">
          <li v-for="rid in earlier" :key="rid" class="rounded-box p-4" :class="SEASON_CLASSES[seasonOfRound(rid)].card">
            <div class="flex flex-wrap items-center gap-3">
              <a :href="`?round=${rid}`" class="min-w-0 flex-1" @click.prevent="go({ round: rid })">
                <p class="font-display text-lg">{{ titleOfRound(rid) }}</p>
                <p class="text-sm text-base-content/70">
                  {{ store.resources.Round[rid]?.value ? STAGE_INFO[store.resources.Round[rid].value.stage].label : '' }}
                  <template v-if="store.resources.Round[rid]?.value?.day"> · {{ formatDay(store.resources.Round[rid].value.day) }}</template>
                </p>
              </a>
              <button v-if="canWrite" class="btn btn-ghost btn-sm" :disabled="starting" title="Start a fresh round from this one" @click="begin(rid)">
                <Copy class="size-4" /> Make it again
              </button>
            </div>
          </li>
        </ul>
      </div>
      <button v-if="canWrite && latestId" class="btn btn-ghost btn-sm self-start" :disabled="starting" @click="begin()">
        <Plus class="size-4" /> Start a fresh round from scratch
      </button>

      <!-- The recipe itself: read like a card, written in when asked. -->
      <div class="card bg-base-200">
        <div class="card-body gap-4">
          <div class="flex items-center justify-between gap-2">
            <h2 class="text-2xl">The recipe</h2>
            <button v-if="canWrite && !editing" class="btn btn-ghost btn-sm" @click="editing = true">
              <Pencil class="size-4" /> Write in it
            </button>
            <button v-else-if="canWrite" class="btn btn-ghost btn-sm" @click="editing = false">
              <Check class="size-4" /> Done
            </button>
          </div>

          <template v-if="editing && canWrite">
            <label class="flex flex-col gap-1">
              <span class="text-sm text-base-content/70">Name</span>
              <input v-model="store.resources.Recipe[id].value.title" class="input w-full" />
            </label>
            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label class="flex flex-col gap-1">
                <span class="text-sm text-base-content/70">Who wrote it</span>
                <input v-model="store.resources.Recipe[id].value.writtenBy" class="input w-full" placeholder="Grandma" />
              </label>
              <label class="flex flex-col gap-1">
                <span class="text-sm text-base-content/70">Where it came from</span>
                <input v-model="store.resources.Recipe[id].value.cameFrom" class="input w-full" placeholder="Her old handwritten card" />
              </label>
            </div>
            <label class="flex flex-col gap-1">
              <span class="text-sm text-base-content/70">Ingredients</span>
              <textarea v-model="store.resources.Recipe[id].value.ingredients" class="textarea min-h-32 w-full" placeholder="One per line"></textarea>
            </label>
            <label class="flex flex-col gap-1">
              <span class="text-sm text-base-content/70">Method</span>
              <textarea v-model="store.resources.Recipe[id].value.method" class="textarea min-h-32 w-full"></textarea>
            </label>
            <label class="flex flex-col gap-1">
              <span class="text-sm text-base-content/70">Tricks and notes</span>
              <textarea v-model="store.resources.Recipe[id].value.tricks" class="textarea min-h-24 w-full" placeholder="What the old card says, what your aunt told you…"></textarea>
            </label>
          </template>
          <template v-else>
            <div v-if="entry.value.tricks">
              <h3 class="text-lg">Tricks and notes</h3>
              <p class="whitespace-pre-wrap font-display italic text-base-content/90">{{ entry.value.tricks }}</p>
            </div>
            <div class="grid grid-cols-1 gap-4 md:grid-cols-[1fr_2fr]">
              <div>
                <h3 class="text-lg">Ingredients</h3>
                <p class="whitespace-pre-wrap text-base-content/90">{{ entry.value.ingredients || 'Not written down yet.' }}</p>
              </div>
              <div>
                <h3 class="text-lg">Method</h3>
                <p class="whitespace-pre-wrap text-base-content/90">{{ entry.value.method || 'Not written down yet.' }}</p>
              </div>
            </div>
          </template>

          <p class="text-sm text-base-content/60">
            Kept in this almanac since {{ formatDay(entry.value.keptSince) ?? 'some time ago' }}<template v-if="keeperName"> by {{ keeperName }}</template>.
          </p>
        </div>
      </div>
    </template>
  </section>
</template>
