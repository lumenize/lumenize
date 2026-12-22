<script setup lang="ts">
import { computed, ref } from 'vue';
import ArrowLeft from '~icons/lucide/arrow-left';
import RotateCw from '~icons/lucide/rotate-cw';
import Plus from '~icons/lucide/plus';
import X from '~icons/lucide/x';
import History from '~icons/lucide/history';
import { client, store } from '../nebula';
import { go } from '../nav';
import { hemisphere, startRound } from '../almanac';
import { SEASON_CLASSES, STAGES, STAGE_INFO, formatDay, nextStage, roundDate, seasonName, seasonOf, type Stage } from '../seasons';
import PhotoField from './PhotoField.vue';
import StageCircle from './StageCircle.vue';

const props = defineProps<{ id: string }>();
const entry = computed(() => store.resources.Round[props.id]);
const round = computed(() => entry.value?.value);
const recipe = computed(() => (round.value ? store.resources.Recipe[round.value.recipe]?.value : undefined));
const copiedFrom = computed(() => (round.value?.copiedFrom ? store.resources.Round[round.value.copiedFrom]?.value : undefined));

const season = computed(() => (round.value ? seasonOf(roundDate(round.value), hemisphere()) : null));
const seasonTitle = computed(() => (round.value ? seasonName(roundDate(round.value), hemisphere()) : null));

const canWrite = computed(() => {
  const nodeId = entry.value?.meta?.nodeId;
  const p = nodeId ? client.resources.permissionAt(nodeId) : undefined;
  return p === 'write' || p === 'admin';
});

/** The stage being read: the one the URL names, else where the round sits now. */
const viewing = ref<Stage | null>(null);
const shown = computed<Stage>(() => viewing.value ?? round.value?.stage ?? 'imagining');
const stageIndex = (s: Stage) => STAGES.indexOf(s);

function movedAt(s: Stage): string | null {
  const move = [...(round.value?.moves ?? [])].reverse().find((m) => m.stage === s);
  return move ? formatDay(move.at) : null;
}

const stageDates = computed(() => Object.fromEntries(STAGES.map((s) => [s, movedAt(s)])) as Record<Stage, string | null>);

/**
 * Reflecting leads back to imagining: a fresh round that remembers this one, keeping its
 * learning, plans and lists, so this round's own memories stay as they were.
 */
const starting = ref(false);
async function roundAgain() {
  const r = round.value;
  const nodeId = entry.value?.meta?.nodeId;
  if (!r || !nodeId) return;
  starting.value = true;
  try {
    const id = await startRound(r.recipe, nodeId, { id: props.id, learning: r.learning.notes, preparing: r.preparing.notes, lists: r.lists });
    viewing.value = null;
    go({ round: id });
  } catch (err) {
    store.lmz.toasts.push({ message: `The new round could not be started: ${(err as Error).message}`, color: 'error' });
  } finally {
    starting.value = false;
  }
}

/** Move the round on to the stage after the one it sits in, keeping the date. */
function moveOn() {
  const r = round.value;
  if (!r) return;
  const next = STAGES[stageIndex(r.stage) + 1];
  if (!next) return;
  r.moves = [...r.moves, { stage: next, at: new Date().toISOString() }];
  r.stage = next;
  viewing.value = null;
}

/** Step back a stage: nothing is lost, the move is simply noted. */
function stepBack() {
  const r = round.value;
  if (!r) return;
  const prev = STAGES[stageIndex(r.stage) - 1];
  if (!prev) return;
  r.moves = [...r.moves, { stage: prev, at: new Date().toISOString() }];
  r.stage = prev;
  viewing.value = null;
}

function setPhoto(stage: Stage, file: { id: string; name: string; type: string; size: number } | undefined) {
  const r = round.value;
  if (!r) return;
  if (file) r[stage].photo = file;
  else delete r[stage].photo;
}

function onDay(event: Event) {
  const r = round.value;
  if (!r) return;
  const v = (event.target as HTMLInputElement).value;
  if (v) r.day = v;
  else delete r.day;
}

const newItem = ref<Record<number, string>>({});
const newListName = ref('');
function addItem(li: number) {
  const r = round.value;
  const text = (newItem.value[li] ?? '').trim();
  if (!r || !text) return;
  r.lists[li].items = [...r.lists[li].items, { text, done: false }];
  newItem.value[li] = '';
}
function removeItem(li: number, ii: number) {
  const r = round.value;
  if (!r) return;
  r.lists[li].items = r.lists[li].items.filter((_, i) => i !== ii);
}
function addList() {
  const r = round.value;
  const name = newListName.value.trim();
  if (!r || !name) return;
  r.lists = [...r.lists, { name, items: [] }];
  newListName.value = '';
}
function removeList(li: number) {
  const r = round.value;
  if (!r) return;
  r.lists = r.lists.filter((_, i) => i !== li);
}
</script>

<template>
  <section class="flex flex-col gap-6">
    <a
      v-if="round"
      :href="`?recipe=${round.recipe}`"
      class="btn btn-ghost btn-sm self-start"
      @click.prevent="go({ recipe: round.recipe })"
    >
      <ArrowLeft class="size-4" /> {{ recipe?.title ?? 'The recipe' }}
    </a>

    <div v-if="entry?.readError" role="alert" class="alert alert-warning">This round isn't open to you.</div>
    <div v-else-if="entry === null" class="alert alert-info">There's no round here.</div>
    <div v-else-if="entry?.meta?.deleted" class="alert alert-info">This round was put away.</div>
    <div v-else-if="!round" class="flex flex-col gap-3">
      <div class="skeleton h-24 w-full"></div>
      <div class="skeleton h-48 w-full"></div>
    </div>
    <template v-else>
      <div class="rounded-box p-5" :class="season ? SEASON_CLASSES[season].band : 'bg-base-200'">
        <p class="text-sm text-base-content/70">{{ recipe?.title }}</p>
        <h1 class="text-3xl">{{ seasonTitle ?? 'A round' }}</h1>
        <div class="mt-3 flex flex-wrap items-center gap-3 text-sm">
          <label class="flex items-center gap-2">
            <span class="text-base-content/70">The day itself</span>
            <input type="date" class="input input-sm w-auto" :value="round.day ?? ''" :disabled="!canWrite" @change="onDay" />
          </label>
          <span v-if="!round.day" class="text-base-content/60">Until then, it belongs to the season you started it in.</span>
        </div>
        <p v-if="round.copiedFrom" class="mt-2 flex items-center gap-1 text-sm text-base-content/70">
          <History class="size-4" />
          Made again from
          <a :href="`?round=${round.copiedFrom}`" class="link" @click.prevent="go({ round: round.copiedFrom })">
            {{ copiedFrom ? seasonName(roundDate(copiedFrom), hemisphere()) ?? 'an earlier round' : 'an earlier round' }}
          </a>
        </p>
      </div>

      <!-- The five stages as a circle: where it sits now, and when it moved. Reflecting leads back to imagining. -->
      <StageCircle
        :stage="round.stage"
        :shown="shown"
        :dates="stageDates"
        interactive
        class="px-6"
        @select="(s) => (viewing = s)"
      />

      <article class="card bg-base-200">
        <div class="card-body gap-4">
          <div>
            <h2 class="text-2xl">{{ STAGE_INFO[shown].label }}</h2>
            <p class="text-sm text-base-content/70">{{ STAGE_INFO[shown].prompt }}</p>
          </div>

          <textarea
            v-if="canWrite"
            v-model="store.resources.Round[id].value[shown].notes"
            class="textarea min-h-36 w-full"
            :aria-label="`${STAGE_INFO[shown].label} notes`"
          ></textarea>
          <p v-else class="whitespace-pre-wrap">{{ round[shown].notes }}</p>

          <PhotoField
            v-if="canWrite || round[shown].photo"
            :key="shown"
            :resource-id="id"
            :valid-from="entry!.meta.validFrom"
            :node-id="entry!.meta.nodeId!"
            :file="round[shown].photo"
            :alt="`${recipe?.title ?? 'Round'}: ${STAGE_INFO[shown].label}`"
            @picked="(f) => setPhoto(shown, f)"
            @remove="setPhoto(shown, undefined)"
          />

          <!-- Preparing has its own small lists. -->
          <div v-if="shown === 'preparing'" class="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div v-for="(list, li) in round.lists" :key="li" class="rounded-box bg-base-100 p-4">
              <div class="flex items-center gap-2">
                <input
                  v-if="canWrite"
                  v-model="store.resources.Round[id].value.lists[li].name"
                  class="min-w-0 flex-1 bg-transparent font-display text-lg outline-none"
                  aria-label="List name"
                />
                <h3 v-else class="flex-1 text-lg">{{ list.name }}</h3>
                <button v-if="canWrite" class="btn btn-ghost btn-xs" title="Take this list away" @click="removeList(li)">
                  <X class="size-4" />
                </button>
              </div>
              <ul class="mt-2 flex flex-col gap-1">
                <li v-for="(item, ii) in list.items" :key="ii" class="flex items-center gap-2">
                  <input
                    type="checkbox"
                    class="checkbox checkbox-sm"
                    :disabled="!canWrite"
                    v-model="store.resources.Round[id].value.lists[li].items[ii].done"
                  />
                  <span class="min-w-0 flex-1 break-words" :class="{ 'line-through text-base-content/50': item.done }">{{ item.text }}</span>
                  <button v-if="canWrite" class="btn btn-ghost btn-xs" title="Take away" @click="removeItem(li, ii)">
                    <X class="size-3" />
                  </button>
                </li>
              </ul>
              <form v-if="canWrite" class="mt-2 flex gap-2" @submit.prevent="addItem(li)">
                <input v-model="newItem[li]" class="input input-sm min-w-0 flex-1" placeholder="Add…" />
                <button type="submit" class="btn btn-sm"><Plus class="size-4" /></button>
              </form>
            </div>
            <form v-if="canWrite" class="flex items-start gap-2 rounded-box border border-dashed border-base-300 p-4" @submit.prevent="addList">
              <input v-model="newListName" class="input input-sm min-w-0 flex-1" placeholder="Another list, e.g. To borrow" />
              <button type="submit" class="btn btn-sm">Add list</button>
            </form>
          </div>

          <div v-if="canWrite && shown === round.stage" class="flex flex-wrap gap-2 pt-2">
            <button v-if="round.stage !== 'reflecting'" class="btn btn-primary" @click="moveOn">
              <RotateCw class="size-4" />
              Move round to {{ STAGE_INFO[nextStage(round.stage)].label.toLowerCase() }}
            </button>
            <button v-else class="btn btn-primary" :disabled="starting" title="A fresh round that remembers this one" @click="roundAgain">
              <RotateCw class="size-4" />
              Round again to imagining
            </button>
            <button v-if="stageIndex(round.stage) > 0" class="btn btn-ghost" @click="stepBack">
              Back to {{ STAGE_INFO[STAGES[stageIndex(round.stage) - 1]].label.toLowerCase() }}
            </button>
          </div>
          <p v-else-if="shown !== round.stage" class="text-sm text-base-content/60">
            This round is in {{ STAGE_INFO[round.stage].label.toLowerCase() }} now.
            <button class="link" @click="viewing = null">Go there</button>
          </p>
        </div>
      </article>
    </template>
  </section>
</template>
