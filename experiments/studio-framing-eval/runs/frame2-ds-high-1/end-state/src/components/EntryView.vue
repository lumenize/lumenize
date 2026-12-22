<script setup lang="ts">
import { computed, ref } from 'vue';
import { FileImage } from '@lumenize/ui';
import ImagePlus from '~icons/lucide/image-plus';
import type { Stored } from '@lumenize/resources/frontend';
import { client, store } from '../nebula';
import type { Recipe } from '../ontology';
import {
  ARCHETYPES, STAGES, SEASON_LABEL, SEASON_TINT, SEASON_BORDER, SEASON_DOT,
  seasonOf, stageLabel, stageBlurb, formatDay, formatMoment, toDateInput, fromDateInput,
  withoutUndefined, type Archetype, type Stage, type Hemisphere,
} from '../seasons';

const props = defineProps<{ id: string; hemisphere: Hemisphere }>();
const emit = defineEmits<{ close: [] }>();

const entry = computed(() => store.resources.Recipe[props.id]);
const recipe = computed(() => entry.value?.value);
const validFrom = computed(() => entry.value?.meta?.validFrom ?? '');
const season = computed(() => (recipe.value ? seasonOf(recipe.value.day, props.hemisphere) : null));

const note = ref('');
const moving = ref(false);
const savingPhoto = ref(false);

/**
 * The stage a person has chosen but not yet turned to. Nothing moves until they
 * confirm, so the line they write is part of the move itself.
 */
const pendingStage = ref<Stage | null>(null);
const pendingLabel = computed(() => stageLabel(pendingStage.value));
const pendingBlurb = computed(() => stageBlurb(pendingStage.value));

/** The turns, newest first, for reading. */
const turns = computed(() => [...(recipe.value?.history ?? [])].reverse());

/** The whole value as a plain object to write back, with `patch` laid over it. */
function writeValue(v: Stored<Recipe>, patch: Record<string, unknown> = {}) {
  return withoutUndefined({
    title: v.title,
    about: v.about,
    day: v.day,
    writtenBy: v.writtenBy,
    cameFrom: v.cameFrom,
    photo: v.photo,
    mainArchetype: v.mainArchetype,
    supportingArchetypes: v.supportingArchetypes,
    stage: v.stage,
    history: (v.history ?? []).map((h) => withoutUndefined({ stage: h.stage, at: h.at, note: h.note })),
    ...patch,
  });
}

function complain(err: unknown, fallback: string) {
  store.lmz.toasts.push({ message: (err as Error)?.message || fallback, color: 'error' });
}

async function save(patch: Record<string, unknown>) {
  const snap = entry.value;
  if (!snap?.value) return;
  try {
    await client.resources.transaction({
      [props.id]: { op: 'update', typeName: 'Recipe', value: writeValue(snap.value, patch) },
    });
  } catch (err) {
    complain(err, 'That did not save.');
  }
}

/** Choosing a stage only opens the note for that turn; the move waits for the person. */
function chooseStage(next: Stage) {
  const v = recipe.value;
  if (!v || moving.value) return;
  if (v.stage === next) {
    pendingStage.value = null;
    note.value = '';
    return;
  }
  pendingStage.value = next;
  note.value = '';
}

function cancelMove() {
  pendingStage.value = null;
  note.value = '';
}

/** The turn itself: the new stage and the line written for it, in one write. */
async function confirmMove() {
  const next = pendingStage.value;
  const snap = entry.value;
  if (!next || !snap?.value || moving.value || snap.value.stage === next) return;
  moving.value = true;
  try {
    const turn = withoutUndefined({ stage: next, at: new Date(), note: note.value.trim() || undefined });
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: 'Recipe',
        value: writeValue(snap.value, { stage: next, history: [...snap.value.history, turn] }),
      },
    });
    pendingStage.value = null;
    note.value = '';
  } catch (err) {
    complain(err, 'That turn did not save.');
  } finally {
    moving.value = false;
  }
}

async function setMain(a: Archetype) {
  const v = recipe.value;
  if (!v || v.mainArchetype === a) return;
  const supporting = (v.supportingArchetypes ?? []).filter((x) => x !== a);
  await save({ mainArchetype: a, supportingArchetypes: supporting.length ? supporting : undefined });
}

async function toggleSupporting(a: Archetype) {
  const v = recipe.value;
  if (!v || v.mainArchetype === a) return;
  const current = v.supportingArchetypes ?? [];
  const next = current.includes(a) ? current.filter((x) => x !== a) : [...current, a];
  await save({ supportingArchetypes: next.length ? next : undefined });
}

function setDay(event: Event) {
  const day = fromDateInput((event.target as HTMLInputElement).value);
  if (!day) return;
  void save({ day });
}

async function addPhoto(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  const snap = entry.value;
  if (!file || !snap?.value) return;
  savingPhoto.value = true;
  try {
    const uploaded = await client.resources.files.upload(file, { nodeId: snap.meta.nodeId });
    await save({ photo: uploaded });
  } catch (err) {
    complain(err, 'That photo did not upload.');
  } finally {
    savingPhoto.value = false;
    input.value = '';
  }
}
</script>

<template>
  <section class="flex flex-col gap-5">
    <button type="button" class="btn btn-ghost btn-sm self-start" @click="emit('close')">
      ← Back to your almanac
    </button>

    <div v-if="entry?.readError" role="alert" class="alert alert-warning">
      You can't open this entry. {{ entry.readError.message }}
    </div>
    <div v-else-if="!recipe" class="skeleton h-72 rounded-box"></div>
    <template v-else>
      <article
        class="card border-l-4"
        :class="[season ? SEASON_TINT[season] : 'bg-base-100', season ? SEASON_BORDER[season] : 'border-base-300']"
      >
        <div class="card-body gap-5">
          <template v-if="store.resources.Recipe[id]?.value">
            <div class="flex flex-col gap-2">
              <FileImage
                v-if="recipe.photo"
                :resource="id"
                :valid-from="validFrom"
                :file="recipe.photo"
                :alt="recipe.title"
                class="h-56 w-full rounded-box object-cover md:h-72"
              />
              <!-- No photo yet: a soft space that invites one, never a broken-looking frame. -->
              <div
                v-else
                class="flex h-36 w-full flex-col items-center justify-center gap-2 rounded-box border-2 border-dashed border-base-300/70 text-base-content/40 md:h-48"
              >
                <ImagePlus class="size-7" />
                <span class="text-sm">A photo would sit nicely here, whenever you have one</span>
              </div>

              <div class="flex flex-wrap items-center gap-2">
                <input
                  type="file"
                  accept="image/*"
                  class="file-input file-input-sm w-full sm:w-auto"
                  :disabled="savingPhoto"
                  @change="addPhoto"
                />
                <button
                  v-if="recipe.photo"
                  type="button"
                  class="btn btn-ghost btn-sm"
                  :disabled="savingPhoto"
                  @click="save({ photo: undefined })"
                >
                  Remove the photo
                </button>
              </div>
            </div>

            <div class="flex flex-col gap-2">
              <label class="text-xs uppercase tracking-wide text-base-content/60" :for="`title-${id}`">Its name</label>
              <input
                :id="`title-${id}`"
                v-model="store.resources.Recipe[id].value.title"
                class="input input-lg w-full font-display text-2xl"
                placeholder="Plum cake"
              />
            </div>

            <div class="flex flex-col gap-2">
              <label class="text-xs uppercase tracking-wide text-base-content/60" :for="`about-${id}`">A few words about it</label>
              <textarea
                :id="`about-${id}`"
                v-model="store.resources.Recipe[id].value.about"
                class="textarea w-full leading-relaxed"
                rows="3"
                placeholder="What it is, how it tastes, why it matters."
              ></textarea>
            </div>

            <div class="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div class="flex min-w-0 flex-1 flex-col gap-2">
                <label class="text-xs uppercase tracking-wide text-base-content/60" :for="`day-${id}`">The day it belongs to</label>
                <input
                  :id="`day-${id}`"
                  type="date"
                  class="input w-full"
                  :value="toDateInput(recipe.day)"
                  @change="setDay"
                />
              </div>
              <span v-if="season" class="badge badge-lg gap-2 self-start sm:self-auto">
                <span class="size-2.5 rounded-full" :class="SEASON_DOT[season]"></span>
                {{ SEASON_LABEL[season] }}
              </span>
            </div>
            <p v-if="season" class="text-sm text-base-content/70">
              {{ formatDay(recipe.day) }} falls in {{ SEASON_LABEL[season] }} in your almanac.
            </p>

            <div class="flex flex-col gap-3 sm:flex-row">
              <div class="flex min-w-0 flex-1 flex-col gap-2">
                <label class="text-xs uppercase tracking-wide text-base-content/60" :for="`by-${id}`">Who wrote it</label>
                <input
                  :id="`by-${id}`"
                  v-model="store.resources.Recipe[id].value.writtenBy"
                  class="input w-full"
                  placeholder="Grandma"
                />
              </div>
              <div class="flex min-w-0 flex-1 flex-col gap-2">
                <label class="text-xs uppercase tracking-wide text-base-content/60" :for="`from-${id}`">Where it came from</label>
                <input
                  :id="`from-${id}`"
                  v-model="store.resources.Recipe[id].value.cameFrom"
                  class="input w-full"
                  placeholder="Her handwritten card, from her kitchen in Kraków."
                />
              </div>
            </div>

          </template>

          <div class="flex flex-col gap-2">
            <span class="text-xs uppercase tracking-wide text-base-content/60">Its main archetype</span>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="a in ARCHETYPES"
                :key="a.id"
                type="button"
                class="btn btn-sm rounded-full"
                :class="recipe.mainArchetype === a.id ? 'btn-primary' : 'btn-outline'"
                @click="setMain(a.id)"
              >
                {{ a.label }}
              </button>
            </div>
          </div>

          <div class="flex flex-col gap-2">
            <span class="text-xs uppercase tracking-wide text-base-content/60">And a little of… (if you like)</span>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="a in ARCHETYPES"
                :key="a.id"
                type="button"
                class="btn btn-xs rounded-full"
                :class="recipe.mainArchetype === a.id ? 'btn-disabled opacity-40' : (recipe.supportingArchetypes ?? []).includes(a.id) ? 'btn-secondary' : 'btn-outline'"
                :disabled="recipe.mainArchetype === a.id"
                @click="toggleSupporting(a.id)"
              >
                {{ a.label }}
              </button>
            </div>
          </div>
        </div>
      </article>

      <article class="card bg-base-100">
        <div class="card-body gap-4">
          <h2 class="card-title text-xl">Where it is on the circle</h2>
          <p class="text-sm text-base-content/70">
            It comes round again and again — move it to wherever it is today.
          </p>

          <div class="flex flex-wrap gap-2">
            <button
              v-for="s in STAGES"
              :key="s.id"
              type="button"
              class="btn btn-sm rounded-full"
              :class="recipe.stage === s.id ? 'btn-primary' : (pendingStage === s.id ? 'btn-secondary' : 'btn-outline')"
              :disabled="moving"
              :aria-pressed="recipe.stage === s.id"
              @click="chooseStage(s.id)"
            >
              {{ s.label }}
            </button>
          </div>
          <p class="text-base-content/80">{{ stageBlurb(recipe.stage) }}</p>

          <!-- Choosing a stage opens the margin for that turn; nothing moves until you say so. -->
          <div v-if="pendingStage" class="flex flex-col gap-3 rounded-box bg-base-200 p-4">
            <p class="text-sm text-base-content/80">
              Turning to <span class="font-semibold">{{ pendingLabel }}</span> — {{ pendingBlurb }}
            </p>
            <div class="flex flex-col gap-2">
              <label class="text-xs uppercase tracking-wide text-base-content/60" :for="`note-${id}`">
                A line in the margin, if you like
              </label>
              <textarea
                :id="`note-${id}`"
                v-model="note"
                class="textarea w-full"
                rows="2"
                placeholder="What you noticed, or what you'd do differently."
              ></textarea>
            </div>
            <div class="flex flex-wrap gap-2">
              <button type="button" class="btn btn-primary btn-sm" :disabled="moving" @click="confirmMove">
                {{ moving ? 'Turning…' : `Turn to ${pendingLabel}` }}
              </button>
              <button type="button" class="btn btn-ghost btn-sm" :disabled="moving" @click="cancelMove">
                Not just yet
              </button>
            </div>
          </div>

          <div class="divider my-0"></div>

          <h3 class="text-sm font-semibold uppercase tracking-wide text-base-content/60">How it has come round</h3>
          <ol class="flex flex-col gap-3">
            <li v-for="(turn, i) in turns" :key="i" class="flex gap-3">
              <span class="mt-1.5 size-2 shrink-0 rounded-full" :class="SEASON_DOT[season ?? 'spring']"></span>
              <div class="min-w-0">
                <p class="text-sm font-medium">
                  {{ stageLabel(turn.stage) }}
                  <span class="font-normal text-base-content/60">· {{ formatMoment(turn.at) }}</span>
                </p>
                <p v-if="turn.note" class="break-words text-sm text-base-content/70">{{ turn.note }}</p>
              </div>
            </li>
          </ol>
        </div>
      </article>
    </template>
  </section>
</template>
