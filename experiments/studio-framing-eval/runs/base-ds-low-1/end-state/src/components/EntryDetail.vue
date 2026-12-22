<script setup lang="ts">
import { computed, ref } from 'vue';
import { FileImage, Modal } from '@lumenize/ui';
import { client, store } from '../nebula';
import {
  KINDS, KIND_LABEL, SEASONS, SEASON_LABEL, SEASON_THEME, STAGE_LABEL, momentLabel, seasonOf, yearChoices,
} from '../almanac';
import type { Season, Stage } from '../almanac';
import StageRing from './StageRing.vue';
import RecipeFields from './RecipeFields.vue';

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ close: [] }>();

const snap = computed(() => store.resources.Entry[props.id]);
const entry = computed(() => snap.value?.value);
const readError = computed(() => snap.value?.readError);
const validFrom = computed(() => snap.value?.meta.validFrom ?? '');
const theme = computed(() => SEASON_THEME[entry.value?.season ?? 'spring']);
const years = yearChoices(new Date().getFullYear());

const noteSeason = ref<Season>(seasonOf(new Date()));
const noteYear = ref(new Date().getFullYear());
const noteText = ref('');
const confirmingDelete = ref(false);
const busy = ref(false);
const uploading = ref(false);

const seasonNotes = computed(() => {
  const list = entry.value?.seasonNotes ?? [];
  return [...list].sort((a, b) => (b.year - a.year) || (SEASONS.indexOf(b.season) - SEASONS.indexOf(a.season)));
});

/** Where the page has been, newest first — "came to Remembering in October". */
const history = computed(() => {
  const list = entry.value?.stageHistory ?? [];
  return [...list].sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''));
});

/**
 * Moving the page through the cycle. Nothing is due and going back is fine; the move is
 * recorded so the page can say when it arrived where it is.
 */
async function moveTo(stage: Stage) {
  const value = entry.value;
  if (!value || value.stage === stage) return;
  const next = [...(value.stageHistory ?? []), { stage, at: new Date().toISOString() }];
  try {
    await client.resources.transaction({
      [props.id]: { op: 'update', typeName: 'Entry', value: { ...value, stage, stageHistory: next } },
    });
  } catch {
    store.lmz.toasts.push({ message: 'Could not move that page just now.', color: 'error' });
  }
}

/** Photos are always invited and never required. */
async function addPhotos(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  const value = entry.value;
  if (files.length === 0 || !value) return;
  uploading.value = true;
  try {
    const nodeId = snap.value?.meta.nodeId;
    if (!nodeId) throw new Error('no node');
    const uploaded = await Promise.all(files.map((file) => client.resources.files.upload(file, { nodeId })));
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: 'Entry',
        value: { ...value, photos: [...(value.photos ?? []), ...uploaded] },
      },
    });
  } catch {
    store.lmz.toasts.push({ message: 'Could not keep that photo just now.', color: 'error' });
  } finally {
    uploading.value = false;
    input.value = '';
  }
}

async function removePhoto(index: number) {
  const value = entry.value;
  if (!value) return;
  try {
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: 'Entry',
        value: { ...value, photos: (value.photos ?? []).filter((_, i) => i !== index) },
      },
    });
  } catch {
    store.lmz.toasts.push({ message: 'Could not remove that photo just now.', color: 'error' });
  }
}

async function addSeasonNote() {
  const text = noteText.value.trim();
  if (!text || !entry.value) return;
  busy.value = true;
  try {
    const next = [...(entry.value.seasonNotes ?? []), { season: noteSeason.value, year: noteYear.value, text }];
    await client.resources.transaction({
      [props.id]: { op: 'update', typeName: 'Entry', value: { ...entry.value, seasonNotes: next } },
    });
    noteText.value = '';
  } catch {
    store.lmz.toasts.push({ message: 'Could not add that note just now.', color: 'error' });
  } finally {
    busy.value = false;
  }
}

async function removeNote(index: number) {
  if (!entry.value) return;
  const next = (entry.value.seasonNotes ?? []).filter((_, i) => i !== index);
  try {
    await client.resources.transaction({
      [props.id]: { op: 'update', typeName: 'Entry', value: { ...entry.value, seasonNotes: next } },
    });
  } catch {
    store.lmz.toasts.push({ message: 'Could not remove that note just now.', color: 'error' });
  }
}

async function removeEntry() {
  busy.value = true;
  try {
    await client.resources.transaction({ [props.id]: { op: 'delete', typeName: 'Entry' } });
    emit('close');
  } catch {
    store.lmz.toasts.push({ message: 'Could not remove that entry just now.', color: 'error' });
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Modal @close="emit('close')">
    <!-- Opaque paper: the season shows in the border and the badge, never by letting the shelf
         show through the page. -->
    <div
      class="modal-box max-w-2xl max-h-[90vh] overflow-y-auto border"
      :class="entry ? theme.panel : 'bg-base-100 border-base-300'"
    >
      <div v-if="readError" role="alert" class="alert alert-warning">
        <span>You cannot see this page.</span>
      </div>

      <div v-else-if="!entry" class="flex flex-col gap-3">
        <div class="skeleton h-8 w-2/3"></div>
        <div class="skeleton h-24 w-full"></div>
      </div>

      <template v-else>
        <div class="flex items-start justify-between gap-3">
          <input
            v-model="entry.title"
            class="input input-ghost font-display text-2xl px-0 focus:bg-base-200 w-full min-w-0"
            aria-label="Title"
          />
          <button class="btn btn-ghost btn-sm shrink-0" @click="emit('close')">Close</button>
        </div>

        <!-- Photos: always invited, never required. -->
        <div class="mt-4 flex flex-col gap-3">
          <div v-if="(entry.photos ?? []).length > 0" class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <figure v-for="(photo, i) in entry.photos ?? []" :key="photo.id" class="flex flex-col gap-1">
              <FileImage
                :resource="id"
                :valid-from="validFrom"
                :file="photo"
                :alt="photo.name"
                class="h-48 w-full object-cover rounded-box"
              />
              <button class="btn btn-ghost btn-xs self-start text-base-content/60" @click="removePhoto(i)">
                Remove this photo
              </button>
            </figure>
          </div>
          <label class="flex flex-col gap-1">
            <span class="text-xs uppercase tracking-wide text-base-content/50">A photo, if you have one</span>
            <input
              type="file"
              accept="image/*"
              multiple
              class="file-input file-input-bordered file-input-sm w-full"
              :disabled="uploading"
              @change="addPhotos"
            />
            <span v-if="uploading" class="text-xs text-base-content/50">Keeping your photo…</span>
          </label>
        </div>

        <!-- The cycle, as a ring. Nothing is due; a page may sit anywhere, and moving back is fine. -->
        <div class="mt-4">
          <p class="text-xs uppercase tracking-wide text-base-content/50 mb-2">Where it is</p>
          <!-- Smaller here than on the shelf: the page's own words are what a person came for. -->
          <div class="mx-auto w-full max-w-[15rem]">
            <StageRing compact :selected="entry.stage" @pick="moveTo">
              <span class="font-display text-sm leading-tight">{{ STAGE_LABEL[entry.stage] }}</span>
            </StageRing>
          </div>

          <!-- Where the page has been. A record, never a reminder. -->
          <ul v-if="history.length > 0" class="mt-3 flex flex-col gap-1">
            <li
              v-for="(h, i) in history"
              :key="`${h.at}-${i}`"
              class="flex items-center gap-2 text-sm text-base-content/60"
            >
              <span class="inline-block h-1.5 w-1.5 rounded-full shrink-0" :class="SEASON_THEME[entry.season].rule"></span>
              <span>
                {{ i === history.length - 1 ? 'Started at' : 'Came to' }} {{ STAGE_LABEL[h.stage] }}
                <template v-if="momentLabel(h.at)"> in {{ momentLabel(h.at) }}</template>
              </span>
            </li>
          </ul>
        </div>

        <div class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label class="form-control w-full">
            <span class="label-text text-sm">Kind</span>
            <select v-model="entry.kind" class="select select-bordered select-sm w-full">
              <option v-for="k in KINDS" :key="k" :value="k">{{ KIND_LABEL[k] }}</option>
            </select>
          </label>
          <label class="form-control w-full">
            <span class="label-text text-sm">Season</span>
            <select v-model="entry.season" class="select select-bordered select-sm w-full">
              <option v-for="s in SEASONS" :key="s" :value="s">{{ SEASON_LABEL[s] }}</option>
            </select>
          </label>
          <label class="form-control w-full">
            <span class="label-text text-sm">Year</span>
            <select v-model.number="entry.year" class="select select-bordered select-sm w-full">
              <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
            </select>
          </label>
        </div>

        <label class="form-control w-full mt-4">
          <span class="label-text text-sm">Notes</span>
          <textarea
            v-model="entry.notes"
            class="textarea textarea-bordered w-full min-h-32"
            placeholder="The page itself."
          ></textarea>
        </label>

        <div class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label class="form-control w-full">
            <span class="label-text text-sm">Written by</span>
            <input v-model="entry.writtenBy" class="input input-bordered input-sm w-full" placeholder="Grandma Rosa" />
          </label>
          <label class="form-control w-full">
            <span class="label-text text-sm">Came from</span>
            <input v-model="entry.cameFrom" class="input input-bordered input-sm w-full" placeholder="Her kitchen, 1962" />
          </label>
        </div>

        <!-- A recipe's own boxes, and only a recipe's. -->
        <RecipeFields v-if="entry.kind === 'recipe'" :id="id" />

        <!-- Season notes: what was written about this, season by season and year after year. -->
        <div class="divider my-6"></div>
        <h4 class="font-display text-lg">Season by season</h4>

        <ul v-if="seasonNotes.length > 0" class="mt-3 flex flex-col gap-3">
          <li
            v-for="(note, i) in seasonNotes"
            :key="`${note.year}-${note.season}-${i}`"
            class="rounded-box bg-base-100/70 p-3"
          >
            <div class="flex items-center justify-between gap-2 mb-1">
              <span class="text-xs uppercase tracking-wide text-base-content/50">
                {{ SEASON_LABEL[note.season] }} {{ note.year }}
              </span>
              <button class="btn btn-ghost btn-xs" @click="removeNote((entry.seasonNotes ?? []).indexOf(note))">
                Remove
              </button>
            </div>
            <p class="text-sm whitespace-pre-wrap break-words">{{ note.text }}</p>
          </li>
        </ul>
        <p v-else class="text-sm text-base-content/60 mt-2">Nothing written for a season yet.</p>

        <form class="mt-4 rounded-box border border-base-300 bg-base-100/70 p-3 flex flex-col gap-2" @submit.prevent="addSeasonNote">
          <div class="flex flex-wrap gap-2">
            <select v-model="noteSeason" class="select select-bordered select-sm">
              <option v-for="s in SEASONS" :key="s" :value="s">{{ SEASON_LABEL[s] }}</option>
            </select>
            <select v-model.number="noteYear" class="select select-bordered select-sm">
              <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
            </select>
          </div>
          <textarea
            v-model="noteText"
            class="textarea textarea-bordered w-full min-h-20"
            placeholder="What happened with it this season?"
          ></textarea>
          <button type="submit" class="btn btn-secondary btn-sm self-start" :disabled="busy || !noteText.trim()">
            Add this season's note
          </button>
        </form>

        <div class="divider my-6"></div>
        <div class="flex flex-wrap items-center gap-2">
          <button v-if="!confirmingDelete" class="btn btn-ghost btn-sm text-error" @click="confirmingDelete = true">
            Remove this page
          </button>
          <template v-else>
            <span class="text-sm">Remove “{{ entry.title }}” for good?</span>
            <button class="btn btn-error btn-sm" :disabled="busy" @click="removeEntry">Yes, remove it</button>
            <button class="btn btn-ghost btn-sm" @click="confirmingDelete = false">Keep it</button>
          </template>
        </div>
      </template>
    </div>
  </Modal>
</template>
