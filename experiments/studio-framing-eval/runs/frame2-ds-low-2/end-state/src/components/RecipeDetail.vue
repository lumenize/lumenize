<script setup lang="ts">
import { computed, ref } from 'vue';
import { FileImage } from '@lumenize/ui';
import { client, store } from '../nebula';
import type { Archetype, Season, Stage } from '../ontology';
import {
  ARCHETYPES,
  SEASONS,
  STAGES,
  archetypeLabel,
  formatDay,
  seasonDot,
  seasonLabel,
  seasonText,
  seasonTint,
  stageLabel,
  toDateInput,
  fromDateInput,
} from '../almanac';
import OccasionPlan from './OccasionPlan.vue';

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ back: [] }>();

const recipe = computed(() => store.resources.Recipe[props.id]);
const value = computed(() => recipe.value?.value);

const newVersionLabel = ref('');
const newVersionText = ref('');
const error = ref<string>();

function moveTo(stage: Stage) {
  const snap = recipe.value;
  if (!snap?.value || snap.value.stage === stage) return;
  snap.value.stage = stage;
  snap.value.history = [...(snap.value.history ?? []), { stage, at: new Date() }];
}

function setSeason(s: Season) {
  const snap = recipe.value;
  if (snap?.value) snap.value.season = s;
}

function setArchetype(a: Archetype) {
  const snap = recipe.value;
  if (snap?.value) snap.value.archetype = a;
}

function toggleSupporting(a: Archetype) {
  const snap = recipe.value;
  if (!snap?.value) return;
  const current = snap.value.supporting ?? [];
  snap.value.supporting = current.includes(a) ? current.filter((x) => x !== a) : [...current, a];
}

function setWrittenOn(v: string) {
  const snap = recipe.value;
  if (!snap?.value) return;
  const d = fromDateInput(v);
  if (d) snap.value.writtenOn = d;
}

function addVersion() {
  const label = newVersionLabel.value.trim();
  const text = newVersionText.value.trim();
  const snap = recipe.value;
  if (!snap?.value || !label) return;
  snap.value.versions = [...(snap.value.versions ?? []), { label, text }];
  newVersionLabel.value = '';
  newVersionText.value = '';
}

function removeVersion(index: number) {
  const snap = recipe.value;
  if (!snap?.value) return;
  snap.value.versions = (snap.value.versions ?? []).filter((_, i) => i !== index);
}

async function addPhotos(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  const snap = recipe.value;
  if (files.length === 0 || !snap?.value) return;
  error.value = undefined;
  try {
    const photos = await Promise.all(files.map((file) => client.resources.files.upload(file, { nodeId: snap.meta.nodeId })));
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: 'Recipe',
        value: { ...snap.value, photos: [...(snap.value.photos ?? []), ...photos] },
      },
    });
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    input.value = '';
  }
}

function removePhoto(photoId: string) {
  const snap = recipe.value;
  if (!snap?.value) return;
  snap.value.photos = (snap.value.photos ?? []).filter((p) => p.id !== photoId);
}

const historyNewestFirst = computed(() => [...(value.value?.history ?? [])].reverse());
</script>

<template>
  <div class="flex flex-col gap-6">
    <button class="btn btn-ghost btn-sm self-start" @click="emit('back')">← All recipes</button>

    <div v-if="recipe?.readError" role="alert" class="alert alert-warning">
      {{ recipe.readError.message }}
    </div>
    <div v-else-if="recipe?.meta?.deleted" role="alert" class="alert alert-info">
      This recipe has been taken out of the almanac.
    </div>
    <div v-else-if="!value" class="flex flex-col gap-3">
      <div class="skeleton h-10 w-2/3"></div>
      <div class="skeleton h-32"></div>
    </div>

    <article v-else class="flex flex-col gap-6">
      <!-- The entry's colour follows its season. -->
      <header class="flex flex-col gap-3 rounded-box border p-5" :class="seasonTint[value.season]">
        <div class="flex items-start justify-between gap-3">
          <h2 class="min-w-0 break-words text-2xl sm:text-3xl">{{ value.title }}</h2>
          <span class="badge badge-lg gap-1 whitespace-nowrap">
            <span class="size-2.5 rounded-full" :class="seasonDot[value.season]" />
            {{ seasonLabel(value.season) }}
          </span>
        </div>

        <div class="flex flex-wrap items-center gap-2 text-sm">
          <span class="badge badge-outline">{{ archetypeLabel(value.archetype) }}</span>
          <span v-for="a in value.supporting ?? []" :key="a" class="badge badge-ghost">{{ archetypeLabel(a) }}</span>
        </div>

        <p class="text-sm text-base-content/60">
          Written down on {{ formatDay(value.writtenOn) }}
          <template v-if="value.authorName"> by {{ value.authorName }}</template>
          <template v-if="value.source"> · from {{ value.source }}</template>
        </p>
      </header>

      <!-- The cycle: one stage at a time, going round and round. -->
      <section class="flex flex-col gap-3">
        <h3 class="text-lg">Where it is now</h3>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="s in STAGES"
            :key="s"
            type="button"
            class="btn btn-sm"
            :class="value.stage === s ? 'btn-primary' : 'btn-outline'"
            @click="moveTo(s)"
          >
            {{ stageLabel(s) }}
          </button>
        </div>
        <p class="text-xs text-base-content/50">
          The cycle goes round and round — nothing here is finished, and nothing is overdue.
        </p>
      </section>

      <!-- Photos: welcome at any point in the cycle, never required. -->
      <section class="flex flex-col gap-2">
        <h3 class="text-lg">Photos</h3>
        <span class="text-sm text-base-content/70">
          Always welcome, at any stage — a magazine page, the plums on the counter, the table set, the last slice.
        </span>
        <div v-if="(value.photos ?? []).length" class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <figure
            v-for="photo in value.photos"
            :key="photo.id"
            class="flex flex-col gap-1 overflow-hidden rounded-box border border-base-300 bg-base-100"
          >
            <FileImage
              :resource="id"
              :valid-from="recipe.meta.validFrom"
              :file="photo"
              :alt="photo.name"
              class="h-48 w-full object-cover"
            />
            <button class="btn btn-ghost btn-xs" @click="removePhoto(photo.id)">Remove</button>
          </figure>
        </div>
        <input type="file" accept="image/*" multiple class="file-input w-full" @change="addPhotos" />
      </section>

      <!-- Imagining -->
      <section class="flex flex-col gap-2">
        <h3 class="text-lg">Imagining</h3>
        <textarea
          v-model="value.imagining"
          class="textarea w-full"
          rows="3"
          placeholder="I'd love to make that when the plums come in…"
        ></textarea>
      </section>

      <!-- Learning -->
      <section class="flex flex-col gap-3">
        <h3 class="text-lg">Learning</h3>
        <textarea
          v-model="value.learning"
          class="textarea w-full"
          rows="3"
          placeholder="What I read up on, what I worked out…"
        ></textarea>

        <div class="flex flex-col gap-2">
          <span class="text-sm text-base-content/70">Versions I've saved to compare</span>
          <div v-if="(value.versions ?? []).length" class="flex flex-col gap-2">
            <div
              v-for="(version, i) in value.versions"
              :key="i"
              class="rounded-box border border-base-300 bg-base-100 p-3"
            >
              <div class="flex items-start justify-between gap-2">
                <strong class="min-w-0 break-words">{{ version.label }}</strong>
                <button class="btn btn-ghost btn-xs" @click="removeVersion(i)">Remove</button>
              </div>
              <p class="mt-1 whitespace-pre-wrap break-words text-sm text-base-content/70">{{ version.text }}</p>
            </div>
          </div>
          <div class="flex flex-col gap-2 rounded-box border border-dashed border-base-300 p-3 sm:flex-row sm:items-end">
            <input v-model="newVersionLabel" class="input input-sm min-w-0 flex-1" placeholder="Version one — all butter" />
            <input v-model="newVersionText" class="input input-sm min-w-0 flex-1" placeholder="What's different about it" />
            <button class="btn btn-sm" @click="addVersion">Save version</button>
          </div>
        </div>
      </section>

      <!-- The occasion plan: written while preparing, and kept beside the
           memories once the supper has happened, to pull up again next year. -->
      <OccasionPlan v-if="value.stage === 'preparing' || value.stage === 'remembering'" :recipe-id="id" />

      <!-- Remembering -->
      <section class="flex flex-col gap-3">
        <h3 class="text-lg">Remembering</h3>
        <textarea
          v-model="value.remembering"
          class="textarea w-full"
          rows="3"
          placeholder="Use less sugar — the plums were sweet."
        ></textarea>

      </section>

      <!-- Reflecting -->
      <section class="flex flex-col gap-2">
        <h3 class="text-lg">Reflecting</h3>
        <textarea
          v-model="value.reflecting"
          class="textarea w-full"
          rows="3"
          placeholder="What I'd do differently next summer…"
        ></textarea>
      </section>

      <!-- How it has moved -->
      <section class="flex flex-col gap-2">
        <h3 class="text-lg">How it has moved</h3>
        <ol v-if="historyNewestFirst.length" class="flex flex-col gap-1 text-sm">
          <li v-for="(entry, i) in historyNewestFirst" :key="i" class="flex flex-wrap items-center gap-2">
            <span class="badge badge-sm" :class="i === 0 ? 'badge-primary' : 'badge-ghost'">
              {{ stageLabel(entry.stage) }}
            </span>
            <span class="text-base-content/60">{{ formatDay(entry.at) }}</span>
          </li>
        </ol>
        <p v-else class="text-sm text-base-content/50">No moves yet — it is still being imagined.</p>
      </section>

      <!-- The entry's own details -->
      <details class="collapse collapse-arrow rounded-box border border-base-300 bg-base-100">
        <summary class="collapse-title font-medium">Season, archetypes and where it came from</summary>
        <div class="collapse-content flex flex-col gap-4">
          <div class="flex flex-col gap-1">
            <span class="text-sm text-base-content/70">Season</span>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="s in SEASONS"
                :key="s"
                type="button"
                class="btn btn-xs"
                :class="value.season === s ? 'btn-primary' : 'btn-ghost'"
                @click="setSeason(s)"
              >
                <span class="size-2 rounded-full" :class="seasonDot[s]" />
                {{ seasonLabel(s) }}
              </button>
            </div>
          </div>

          <div class="flex flex-col gap-1">
            <span class="text-sm text-base-content/70">Main archetype</span>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="a in ARCHETYPES"
                :key="a"
                type="button"
                class="btn btn-xs"
                :class="value.archetype === a ? 'btn-primary' : 'btn-ghost'"
                @click="setArchetype(a)"
              >
                {{ archetypeLabel(a) }}
              </button>
            </div>
          </div>

          <div class="flex flex-col gap-1">
            <span class="text-sm text-base-content/70">Supporting archetypes</span>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="a in ARCHETYPES"
                :key="a"
                type="button"
                class="btn btn-xs"
                :class="(value.supporting ?? []).includes(a) ? 'btn-secondary' : 'btn-ghost'"
                @click="toggleSupporting(a)"
              >
                {{ archetypeLabel(a) }}
              </button>
            </div>
          </div>

          <div class="flex flex-col gap-1">
            <label class="text-sm text-base-content/70" for="written-on">Written down on</label>
            <input
              id="written-on"
              type="date"
              class="input input-sm w-full sm:w-56"
              :value="toDateInput(value.writtenOn)"
              @change="setWrittenOn(($event.target as HTMLInputElement).value)"
            />
          </div>

          <div class="flex flex-col gap-1">
            <label class="text-sm text-base-content/70" for="author">Who wrote it</label>
            <input id="author" v-model="value.authorName" class="input input-sm w-full" placeholder="Grandma, or me" />
          </div>

          <div class="flex flex-col gap-1">
            <label class="text-sm text-base-content/70" for="source">Where it came from</label>
            <input id="source" v-model="value.source" class="input input-sm w-full" placeholder="A magazine, a friend" />
          </div>
        </div>
      </details>

      <p v-if="error" role="alert" class="text-sm text-error">{{ error }}</p>
    </article>
  </div>
</template>
