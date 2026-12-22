<script setup lang="ts">
import { computed, ref } from 'vue';
import { FileImage } from '@lumenize/ui';
import ArrowLeft from '~icons/lucide/arrow-left';
import RefreshCw from '~icons/lucide/refresh-cw';
import X from '~icons/lucide/x';
import { client, store } from '../nebula';
import type { Stage } from '../ontology';
import { SEASONS, SEASON_BORDER, SEASON_LABEL, SEASON_TEXT } from '../season';
import { go } from '../url';
import { myDisplayName } from '../me';
import Camera from '~icons/lucide/camera';
import StageWheel from './StageWheel.vue';
import { TEMPLATES, fieldsFromTemplate, templateBySlug } from '../templates';

const props = defineProps<{ id: string; nodeId: string }>();

const entry = computed(() => store.resources.Recipe[props.id]);
const rec = computed(() => entry.value?.value);
const status = computed(() => {
  const snap = entry.value;
  if (snap === null) return 'not-found';
  if (snap?.readError) return 'refused';
  if (snap?.meta?.deleted) return 'deleted';
  if (!snap?.value) return 'loading';
  return 'ready';
});
const canWrite = computed(() => {
  const p = client.resources.permissionAt(props.nodeId);
  return p === 'write' || p === 'admin';
});

// Every recipe in this almanac, for the row of years
const all = computed(() => store.queryCurrent({ typeName: 'Recipe', nodeId: props.nodeId }));
const successorOf = (id: string) =>
  (all.value.ids ?? []).find((other) => store.resources.Recipe[other]?.value?.previousYear === id);
const row = computed(() => {
  const back: string[] = [];
  const seen = new Set<string>([props.id]);
  let cur = rec.value?.previousYear;
  while (cur && !seen.has(cur) && store.resources.Recipe[cur]?.value) {
    back.unshift(cur);
    seen.add(cur);
    cur = store.resources.Recipe[cur]?.value?.previousYear;
  }
  const forward: string[] = [];
  let next = successorOf(props.id);
  while (next && !seen.has(next)) {
    forward.push(next);
    seen.add(next);
    next = successorOf(next);
  }
  return [...back, props.id, ...forward];
});
const nextYear = computed(() => successorOf(props.id));

// Stages
function moveTo(stage: Stage) {
  const r = rec.value;
  if (!r || !canWrite.value || r.stage === stage) return;
  r.stage = stage;
  r.stageLog = [...r.stageLog, { stage, at: new Date().toISOString() }];
}

// Starting from a template: fills only what is still empty, and remembers the template's name
function useTemplate(slug: string) {
  const t = templateBySlug(slug);
  const r = rec.value;
  if (!t || !r) return;
  const f = fieldsFromTemplate(t);
  r.fromTemplate = f.fromTemplate;
  if (!r.tips?.trim()) r.tips = f.tips;
  if (!r.recipe?.trim()) r.recipe = f.recipe;
  if (!r.tableSetting?.trim()) r.tableSetting = f.tableSetting;
  if (r.shoppingList.length === 0) r.shoppingList = f.shoppingList;
}

// Shopping list and guests (each change replaces the whole list)
const newItem = ref('');
function addItem() {
  const r = rec.value;
  const text = newItem.value.trim();
  if (!r || !text) return;
  r.shoppingList = [...r.shoppingList, { text, done: false }];
  newItem.value = '';
}
function toggleItem(i: number) {
  const r = rec.value;
  if (!r) return;
  r.shoppingList = r.shoppingList.map((item, j) => (j === i ? { ...item, done: !item.done } : item));
}
function removeItem(i: number) {
  const r = rec.value;
  if (r) r.shoppingList = r.shoppingList.filter((_, j) => j !== i);
}
const newGuest = ref('');
function addGuest() {
  const r = rec.value;
  const name = newGuest.value.trim();
  if (!r || !name) return;
  r.guests = [...r.guests, name];
  newGuest.value = '';
}
function removeGuest(i: number) {
  const r = rec.value;
  if (r) r.guests = r.guests.filter((_, j) => j !== i);
}

// Photos
const uploading = ref(false);
const photoError = ref<string>();
async function addPhotos(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  if (files.length === 0) return;
  uploading.value = true;
  photoError.value = undefined;
  try {
    const nodeId = entry.value?.meta?.nodeId ?? props.nodeId;
    const photos = await Promise.all(files.map((file) => client.resources.files.upload(file, { nodeId })));
    const r = rec.value;
    if (r) r.photos = [...r.photos, ...photos];
  } catch (err) {
    photoError.value = (err as Error).message;
  } finally {
    uploading.value = false;
    input.value = '';
  }
}
function removePhoto(photoId: string) {
  const r = rec.value;
  if (r) r.photos = r.photos.filter((p) => p.id !== photoId);
}

// Going round again: a new entry for next year that remembers this one
const roundError = ref<string>();
async function beginAgain() {
  const r = rec.value;
  if (!r) return;
  roundError.value = undefined;
  const id = crypto.randomUUID();
  try {
    const writtenBy = await myDisplayName();
    await client.resources.transaction({
      [id]: {
        op: 'create', typeName: 'Recipe', nodeId: entry.value?.meta?.nodeId ?? props.nodeId,
        value: {
          title: r.title,
          season: r.season,
          year: Math.max(r.year + 1, new Date().getFullYear()),
          stage: 'imagine',
          stageLog: [{ stage: 'imagine', at: new Date().toISOString() }],
          writtenBy,
          ...(r.cameFrom ? { cameFrom: r.cameFrom } : {}),
          ...(r.fromTemplate ? { fromTemplate: r.fromTemplate } : {}),
          previousYear: props.id,
          ...(r.occasion ? { occasion: r.occasion } : {}),
          ...(r.tips ? { tips: r.tips } : {}),
          ...(r.recipe ? { recipe: r.recipe } : {}),
          ...(r.tableSetting ? { tableSetting: r.tableSetting } : {}),
          shoppingList: r.shoppingList.map((item) => ({ text: item.text, done: false })),
          guests: [...r.guests],
          photos: [],
        },
      },
    });
    go({ recipe: id });
  } catch (err) {
    roundError.value = (err as Error).message;
  }
}

// Removing an entry; a later year then points back to the one before it
async function remove() {
  const r = rec.value;
  if (!r || !confirm(`Remove "${r.title}" (${r.year}) from your almanac?`)) return;
  const ops: Parameters<typeof client.resources.transaction>[0] = {
    [props.id]: { op: 'delete', typeName: 'Recipe' },
  };
  const next = successorOf(props.id);
  const nextValue = next ? store.resources.Recipe[next]?.value : undefined;
  if (next && nextValue) {
    const { previousYear: _drop, ...rest } = nextValue;
    ops[next] = { op: 'update', typeName: 'Recipe', value: r.previousYear ? { ...rest, previousYear: r.previousYear } : rest };
  }
  try {
    await client.resources.transaction(ops);
    go({ recipe: null });
  } catch (err) {
    store.lmz.toasts.push({ message: `Could not remove it: ${(err as Error).message}`, color: 'error' });
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <button class="btn btn-ghost btn-sm self-start" @click="go({ recipe: null })">
      <ArrowLeft class="size-4" /> Back to the almanac
    </button>

    <div v-if="status === 'refused'" role="alert" class="alert alert-warning">This entry is in an almanac you have no key to.</div>
    <div v-else-if="status === 'not-found'" role="alert" class="alert alert-info">There is no such entry here.</div>
    <div v-else-if="status === 'deleted'" role="alert" class="alert alert-info">This entry was removed from the almanac.</div>
    <div v-else-if="status === 'loading'" class="flex flex-col gap-4">
      <div class="skeleton h-12 w-2/3"></div>
      <div class="skeleton h-64 w-full"></div>
    </div>

    <template v-else-if="store.resources.Recipe[id]?.value">
      <!-- Title, season, provenance -->
      <section class="flex flex-col gap-2">
        <input
          v-if="canWrite"
          v-model="store.resources.Recipe[id].value.title"
          class="input input-ghost w-full px-0 font-display text-3xl md:text-4xl h-auto"
          aria-label="Title"
        />
        <h1 v-else class="font-display text-3xl md:text-4xl break-words">{{ store.resources.Recipe[id].value.title }}</h1>
        <div class="flex flex-wrap items-center gap-2 text-sm text-base-content/70">
          <select v-if="canWrite" v-model="store.resources.Recipe[id].value.season" class="select select-sm w-auto" aria-label="Season">
            <option v-for="s in SEASONS" :key="s" :value="s">{{ SEASON_LABEL[s] }}</option>
          </select>
          <span v-else :class="SEASON_TEXT[store.resources.Recipe[id].value.season]">{{ SEASON_LABEL[store.resources.Recipe[id].value.season] }}</span>
          <span>{{ store.resources.Recipe[id].value.year }}</span>
          <span>· written by {{ store.resources.Recipe[id].value.writtenBy }}</span>
        </div>
        <label v-if="canWrite" class="flex flex-col gap-1 text-sm">
          <span class="text-base-content/70">Where it came from</span>
          <input
            v-model="store.resources.Recipe[id].value.cameFrom"
            class="input input-sm w-full"
            placeholder="Grandma's kitchen, from her blue notebook"
          />
        </label>
        <p v-else-if="store.resources.Recipe[id].value.cameFrom" class="text-sm italic">From {{ store.resources.Recipe[id].value.cameFrom }}</p>
        <p v-if="store.resources.Recipe[id].value.fromTemplate" class="text-xs text-base-content/60">
          First started from the almanac's “{{ store.resources.Recipe[id].value.fromTemplate }}” template, and yours to change however you like.
        </p>
      </section>

      <!-- The row of years -->
      <section v-if="row.length > 1" class="flex flex-col gap-2">
        <h2 class="text-sm uppercase tracking-widest text-base-content/60">Through the years</h2>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="yearId in row"
            :key="yearId"
            class="btn btn-sm"
            :class="yearId === id ? 'btn-primary' : 'btn-outline'"
            @click="yearId !== id && go({ recipe: yearId })"
          >
            {{ store.resources.Recipe[yearId]?.value?.year }}
          </button>
        </div>
      </section>

      <!-- Where it is in the cycle -->
      <section class="card border-t-4 bg-base-100 shadow-sm" :class="SEASON_BORDER[store.resources.Recipe[id].value.season]">
        <div class="card-body p-4 md:p-6">
          <StageWheel
            :stage="store.resources.Recipe[id].value.stage"
            :stage-log="store.resources.Recipe[id].value.stageLog"
            :can-write="canWrite"
            @move="moveTo"
          />
        </div>
      </section>

      <!-- Imagine -->
      <section class="card bg-base-100" :class="{ 'ring-2 ring-primary/40': store.resources.Recipe[id].value.stage === 'imagine' }">
        <div class="card-body gap-2">
          <h2 class="font-display text-xl">Imagine</h2>
          <textarea
            v-if="canWrite"
            v-model="store.resources.Recipe[id].value.occasion"
            class="textarea w-full min-h-24"
            placeholder="The occasion you picture: a family gathering at the end of summer…"
          ></textarea>
          <p v-else class="whitespace-pre-wrap">{{ store.resources.Recipe[id].value.occasion }}</p>
        </div>
      </section>

      <!-- Learn -->
      <section class="card bg-base-100" :class="{ 'ring-2 ring-primary/40': store.resources.Recipe[id].value.stage === 'learn' }">
        <div class="card-body gap-2">
          <h2 class="font-display text-xl">Learn</h2>
          <textarea
            v-if="canWrite"
            v-model="store.resources.Recipe[id].value.tips"
            class="textarea w-full min-h-24"
            placeholder="Tips from the family, things to look up, where to start…"
          ></textarea>
          <p v-else class="whitespace-pre-wrap">{{ store.resources.Recipe[id].value.tips }}</p>
          <div v-if="canWrite && !store.resources.Recipe[id].value.fromTemplate" class="flex flex-col gap-2 text-sm">
            <span class="text-base-content/70">Or start from one of the almanac's templates (it only fills what's still empty):</span>
            <div class="flex flex-wrap gap-2">
              <button v-for="t in TEMPLATES" :key="t.slug" type="button" class="btn btn-sm btn-outline" @click="useTemplate(t.slug)">{{ t.name }}</button>
            </div>
          </div>
        </div>
      </section>

      <!-- Prepare -->
      <section class="card bg-base-100" :class="{ 'ring-2 ring-primary/40': store.resources.Recipe[id].value.stage === 'prepare' }">
        <div class="card-body gap-4">
          <h2 class="font-display text-xl">Prepare</h2>
          <label class="flex flex-col gap-1">
            <span class="text-sm text-base-content/70">The recipe</span>
            <textarea
              v-if="canWrite"
              v-model="store.resources.Recipe[id].value.recipe"
              class="textarea w-full min-h-40"
              placeholder="Ingredients and method"
            ></textarea>
            <p v-else class="whitespace-pre-wrap">{{ store.resources.Recipe[id].value.recipe }}</p>
          </label>

          <div class="flex flex-col gap-2">
            <span class="text-sm text-base-content/70">Shopping list</span>
            <ul class="flex flex-col gap-1">
              <li v-for="(item, i) in store.resources.Recipe[id].value.shoppingList" :key="i" class="flex items-center gap-2">
                <input
                  type="checkbox"
                  class="checkbox checkbox-sm checkbox-secondary"
                  :checked="item.done"
                  :disabled="!canWrite"
                  @change="toggleItem(i)"
                />
                <span class="min-w-0 flex-1 break-words" :class="{ 'line-through text-base-content/50': item.done }">{{ item.text }}</span>
                <button v-if="canWrite" class="btn btn-ghost btn-xs" aria-label="Remove" @click="removeItem(i)"><X class="size-3" /></button>
              </li>
            </ul>
            <form v-if="canWrite" class="flex gap-2" @submit.prevent="addItem">
              <input v-model="newItem" class="input input-sm flex-1 min-w-0" placeholder="Plums, flour, butter…" />
              <button type="submit" class="btn btn-sm">Add</button>
            </form>
          </div>

          <div class="flex flex-col gap-2">
            <span class="text-sm text-base-content/70">Who to invite</span>
            <div class="flex flex-wrap gap-2">
              <span v-for="(guest, i) in store.resources.Recipe[id].value.guests" :key="i" class="badge badge-lg badge-secondary badge-outline gap-1">
                {{ guest }}
                <button v-if="canWrite" aria-label="Remove" @click="removeGuest(i)"><X class="size-3" /></button>
              </span>
            </div>
            <form v-if="canWrite" class="flex gap-2" @submit.prevent="addGuest">
              <input v-model="newGuest" class="input input-sm flex-1 min-w-0" placeholder="Aunt Rosa" />
              <button type="submit" class="btn btn-sm">Add</button>
            </form>
          </div>

          <label class="flex flex-col gap-1">
            <span class="text-sm text-base-content/70">Setting the table</span>
            <textarea
              v-if="canWrite"
              v-model="store.resources.Recipe[id].value.tableSetting"
              class="textarea w-full min-h-20"
              placeholder="The linen cloth, wildflowers in jam jars…"
            ></textarea>
            <p v-else class="whitespace-pre-wrap">{{ store.resources.Recipe[id].value.tableSetting }}</p>
          </label>
        </div>
      </section>

      <!-- Remember -->
      <section class="card bg-base-100" :class="{ 'ring-2 ring-primary/40': store.resources.Recipe[id].value.stage === 'remember' }">
        <div class="card-body gap-4">
          <h2 class="font-display text-xl">Remember</h2>
          <div class="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <div v-for="photo in store.resources.Recipe[id].value.photos" :key="photo.id" class="relative">
              <FileImage
                :resource="id"
                :valid-from="store.resources.Recipe[id].meta.validFrom"
                :file="photo"
                :alt="photo.name"
                class="h-32 w-full rounded-box object-cover"
              />
              <button
                v-if="canWrite"
                class="btn btn-circle btn-xs absolute right-1 top-1"
                aria-label="Remove photo"
                @click="removePhoto(photo.id)"
              ><X class="size-3" /></button>
            </div>
          </div>
          <label
            v-if="canWrite"
            class="flex cursor-pointer flex-col items-center gap-2 rounded-box border-2 border-dashed border-base-300 p-5 text-center hover:border-primary/50"
            :class="{ 'opacity-60 pointer-events-none': uploading }"
          >
            <Camera class="size-7 text-primary/70" />
            <span class="font-display text-lg">
              {{ uploading ? 'Tucking your photos in…' : store.resources.Recipe[id].value.photos.length ? 'Add another photo' : 'A photo of the day, if you have one' }}
            </span>
            <span v-if="!uploading" class="text-xs text-base-content/60">
              The table, the faces, the last slice. Only if you'd like to: words are plenty.
            </span>
            <input type="file" accept="image/*" multiple class="sr-only" :disabled="uploading" @change="addPhotos" />
          </label>
          <p v-if="photoError" role="alert" class="text-error text-sm">{{ photoError }}</p>
          <label class="flex flex-col gap-1">
            <span class="text-sm text-base-content/70">How it went</span>
            <textarea
              v-if="canWrite"
              v-model="store.resources.Recipe[id].value.memories"
              class="textarea w-full min-h-24"
              placeholder="Who came, what was said, how it tasted…"
            ></textarea>
            <p v-else class="whitespace-pre-wrap">{{ store.resources.Recipe[id].value.memories }}</p>
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-sm text-base-content/70">What I'd do differently</span>
            <textarea
              v-if="canWrite"
              v-model="store.resources.Recipe[id].value.differently"
              class="textarea w-full min-h-20"
              placeholder="Less sugar, bake it the day before…"
            ></textarea>
            <p v-else class="whitespace-pre-wrap">{{ store.resources.Recipe[id].value.differently }}</p>
          </label>
        </div>
      </section>

      <!-- Reflect -->
      <section class="card bg-base-100" :class="{ 'ring-2 ring-primary/40': store.resources.Recipe[id].value.stage === 'reflect' }">
        <div class="card-body gap-3">
          <h2 class="font-display text-xl">Reflect</h2>
          <textarea
            v-if="canWrite"
            v-model="store.resources.Recipe[id].value.reflection"
            class="textarea w-full min-h-24"
            placeholder="Looking back, what does this one mean to you?"
          ></textarea>
          <p v-else class="whitespace-pre-wrap">{{ store.resources.Recipe[id].value.reflection }}</p>
          <div v-if="nextYear" class="flex flex-wrap items-center gap-2 text-sm">
            <span class="text-base-content/70">It came round again in</span>
            <button class="btn btn-sm btn-outline" @click="go({ recipe: nextYear })">{{ store.resources.Recipe[nextYear]?.value?.year }}</button>
          </div>
          <div v-else-if="canWrite" class="flex flex-col gap-1">
            <button class="btn btn-secondary self-start" @click="beginAgain">
              <RefreshCw class="size-4" /> When {{ SEASON_LABEL[store.resources.Recipe[id].value.season].toLowerCase() }} comes round: begin again
            </button>
            <p class="text-xs text-base-content/60">Starts a new entry for next year from this year's plan. This year stays just as it is.</p>
            <p v-if="roundError" role="alert" class="text-error text-sm">{{ roundError }}</p>
          </div>
        </div>
      </section>

      <div v-if="canWrite" class="flex justify-end">
        <button class="btn btn-ghost btn-sm text-error" @click="remove">Remove this entry</button>
      </div>
    </template>
  </div>
</template>
