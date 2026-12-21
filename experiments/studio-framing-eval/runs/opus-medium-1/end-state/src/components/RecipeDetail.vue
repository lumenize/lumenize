<script setup lang="ts">
import { computed, ref } from 'vue';
import ArrowLeft from '~icons/lucide/arrow-left';
import RefreshCw from '~icons/lucide/refresh-cw';
import { client, store } from '../nebula';
import { STAGES, STAGE_INFO, nextStage, niceDate } from '../stages';
import { go } from '../url';
import { SEASONS, SEASON_LABEL, SEASON_TINT, SEASON_BADGE, seasonOn, seasonLook, hemisphereOf, type Season } from '../seasons';

const props = defineProps<{ id: string }>();

const entry = computed(() => store.resources.Recipe[props.id]);
const status = computed(() => {
  const snap = entry.value;
  if (snap === null) return 'not-found';
  if (snap?.readError) return 'refused';
  if (snap?.meta?.deleted) return 'deleted';
  if (!snap?.value) return 'loading';
  return 'ready';
});

const canWrite = computed(() => {
  const node = entry.value?.meta?.nodeId;
  return !!node && ['write', 'admin'].includes(client.resources.permissionAt(node) ?? '');
});

const lastIndex = computed(() => (entry.value?.value?.history.length ?? 1) - 1);
const timesRound = computed(() => entry.value?.value?.history.filter((v) => v.stage === 'imagining').length ?? 1);
// Its whole story, oldest first, right up to the stage it rests in now.
const story = computed(() => {
  const history = entry.value?.value?.history ?? [];
  return history.map((visit, i) => ({ ...visit, i, now: i === history.length - 1 }));
});

// The seasons a recipe belongs to; it wears the colour of the one it's in now, or its first.
const nowSeason = computed<Season | null>(() => {
  const node = entry.value?.meta?.nodeId;
  const h = node ? hemisphereOf(node) : undefined;
  return h ? seasonOn(new Date(), h) : null;
});
const look = computed(() => seasonLook(entry.value?.value?.seasons, nowSeason.value));
function belongs(s: Season): boolean {
  return !!entry.value?.value?.seasons?.includes(s);
}
function toggleSeason(s: Season) {
  const r = entry.value?.value;
  if (!r || !canWrite.value) return;
  const now = r.seasons ?? [];
  r.seasons = now.includes(s) ? now.filter((x) => x !== s) : SEASONS.filter((x) => x === s || now.includes(x));
}

const moving = ref(false);
const error = ref<string>();
async function moveOn() {
  const r = entry.value?.value;
  if (!r) return;
  const next = nextStage(r.stage);
  moving.value = true;
  error.value = undefined;
  try {
    await client.resources.transaction({
      [props.id]: {
        op: 'update', typeName: 'Recipe',
        value: { ...r, stage: next, history: [...r.history, { stage: next, arrivedAt: new Date() }] },
      },
    });
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    moving.value = false;
  }
}

const confirmingDelete = ref(false);
async function remove() {
  try {
    await client.resources.transaction({ [props.id]: { op: 'delete', typeName: 'Recipe' } });
    go({ recipe: null });
  } catch (err) {
    error.value = (err as Error).message;
  }
}
</script>

<template>
  <section class="flex flex-col gap-5">
    <a href="?" class="btn btn-ghost btn-sm self-start" @click.prevent="go({ recipe: null })">
      <ArrowLeft class="size-4" /> Back to the almanac
    </a>

    <div v-if="status === 'refused'" role="alert" class="alert alert-warning">
      You can't open this recipe. It lives in someone else's almanac.
    </div>
    <div v-else-if="status === 'not-found'" class="alert">There's no such recipe here.</div>
    <div v-else-if="status === 'deleted'" class="alert">This recipe was taken out of the almanac.</div>
    <div v-else-if="status === 'loading'" class="skeleton h-64 w-full"></div>

    <template v-else-if="store.resources.Recipe[id]?.value">
      <div class="card bg-base-100" :class="look ? SEASON_TINT[look] : ''">
        <div class="card-body gap-4 p-5">
          <input
            v-if="canWrite"
            v-model="store.resources.Recipe[id].value.title"
            class="input input-ghost w-full px-0 text-2xl font-bold"
            aria-label="Name"
          />
          <h1 v-else class="text-2xl font-bold break-words">{{ store.resources.Recipe[id].value.title }}</h1>

          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label class="flex flex-col gap-1">
              <span class="text-sm text-base-content/60">Written by</span>
              <input v-model="store.resources.Recipe[id].value.writtenBy" :disabled="!canWrite" class="input w-full" />
            </label>
            <label class="flex flex-col gap-1">
              <span class="text-sm text-base-content/60">Where it came from</span>
              <input v-model="store.resources.Recipe[id].value.cameFrom" :disabled="!canWrite" class="input w-full" placeholder="A cookbook, a kitchen, a card…" />
            </label>
          </div>
          <div class="flex flex-col gap-1">
            <span class="text-sm text-base-content/60">Its seasons <span class="text-base-content/50">(as many as you like, or none)</span></span>
            <div class="flex flex-wrap gap-2" role="group" aria-label="Its seasons">
              <button
                v-for="s in SEASONS"
                :key="s"
                type="button"
                class="btn btn-sm rounded-full"
                :class="belongs(s) ? SEASON_BADGE[s] : 'border border-dashed border-base-300 bg-base-100 font-normal text-base-content/50 shadow-none'"
                :aria-pressed="belongs(s)"
                :disabled="!canWrite"
                @click="toggleSeason(s)"
              >{{ SEASON_LABEL[s] }}</button>
            </div>
          </div>
        </div>
      </div>

      <div class="card bg-base-100">
        <div class="card-body gap-4 p-5">
          <div class="flex flex-wrap gap-2" aria-label="The cycle">
            <span
              v-for="stage in STAGES"
              :key="stage"
              class="badge badge-lg"
              :class="stage === store.resources.Recipe[id].value.stage ? 'badge-primary' : 'badge-ghost'"
            >{{ STAGE_INFO[stage].label }}</span>
          </div>
          <div>
            <h2 class="text-lg font-semibold">
              {{ STAGE_INFO[store.resources.Recipe[id].value.stage].label }}
              <span v-if="timesRound > 1" class="text-sm font-normal text-base-content/60">· round {{ timesRound }}</span>
            </h2>
            <p class="text-sm text-base-content/60">
              Here since {{ niceDate(store.resources.Recipe[id].value.history[lastIndex]?.arrivedAt) ?? 'a while ago' }}.
            </p>
          </div>
          <label v-if="store.resources.Recipe[id].value.history[lastIndex]" class="flex flex-col gap-1">
            <span class="text-sm">{{ STAGE_INFO[store.resources.Recipe[id].value.stage].prompt }}</span>
            <textarea
              v-model="store.resources.Recipe[id].value.history[lastIndex].note"
              :disabled="!canWrite"
              class="textarea w-full"
              rows="3"
            ></textarea>
          </label>
          <p v-if="error" role="alert" class="text-error text-sm">{{ error }}</p>
          <button v-if="canWrite" class="btn btn-outline self-start" :disabled="moving" @click="moveOn">
            <RefreshCw v-if="store.resources.Recipe[id].value.stage === 'reflecting'" class="size-4" />
            {{ STAGE_INFO[store.resources.Recipe[id].value.stage].moveTo }}
          </button>
        </div>
      </div>

      <div class="card bg-base-100">
        <div class="card-body gap-4 p-5">
          <label class="flex flex-col gap-1">
            <span class="text-sm text-base-content/60">Ingredients</span>
            <textarea v-model="store.resources.Recipe[id].value.ingredients" :disabled="!canWrite" class="textarea w-full" rows="6" placeholder="One per line"></textarea>
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-sm text-base-content/60">Method</span>
            <textarea v-model="store.resources.Recipe[id].value.method" :disabled="!canWrite" class="textarea w-full" rows="8"></textarea>
          </label>
        </div>
      </div>

      <div v-if="story.length" class="card bg-base-100">
        <div class="card-body gap-3 p-5">
          <h2 class="text-lg font-semibold">Its story so far</h2>
          <ul class="flex flex-col gap-3">
            <li v-for="visit in story" :key="visit.i" class="border-l-2 pl-3" :class="visit.now ? 'border-primary' : 'border-base-300'">
              <p class="text-sm">
                <span class="font-medium">{{ STAGE_INFO[visit.stage].label }}</span>
                <span v-if="visit.now" class="text-base-content/60"> · resting here now</span>
                <span v-if="visit.stage === 'imagining' && visit.i > 0" class="text-base-content/60"> · came round again</span>
                <span class="text-base-content/60"> · {{ niceDate(visit.arrivedAt) ?? '' }}</span>
              </p>
              <p v-if="visit.note" class="text-sm whitespace-pre-line text-base-content/80">{{ visit.note }}</p>
            </li>
          </ul>
        </div>
      </div>

      <div v-if="canWrite" class="flex flex-wrap items-center justify-end gap-2">
        <template v-if="confirmingDelete">
          <span class="text-sm">Take this recipe out of the almanac?</span>
          <button class="btn btn-ghost btn-sm" @click="confirmingDelete = false">Keep it</button>
          <button class="btn btn-error btn-sm" @click="remove">Take it out</button>
        </template>
        <button v-else class="btn btn-ghost btn-sm text-base-content/60" @click="confirmingDelete = true">Take it out of the almanac</button>
      </div>
    </template>
  </section>
</template>
