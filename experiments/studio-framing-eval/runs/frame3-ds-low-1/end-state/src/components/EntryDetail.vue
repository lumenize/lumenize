<script setup lang="ts">
import { computed, ref } from 'vue';
import { FileImage } from '@lumenize/ui';
import { client, store } from '../nebula';
import { STAGE_DOT, STAGE_LABEL, STAGES, formatDay, type Stage } from '../stages';
import {
  SEASONS, SEASON_CHIP, SEASON_DOT, SEASON_LABEL, SEASON_TINT, seasonChoice, type Season,
} from '../seasons';
import {
  KIND_BADGE, KIND_LABEL, KIND_PLACEHOLDER, KIND_STAGE_BLURB, kindOf,
} from '../kinds';
import EntryLists from './EntryLists.vue';
import ArrowLeft from '~icons/lucide/arrow-left';
import Camera from '~icons/lucide/camera';
import Copy from '~icons/lucide/copy';
import X from '~icons/lucide/x';

const props = defineProps<{ id: string }>();

const entry = computed(() => store.resources.Entry[props.id]);
const value = computed(() => entry.value?.value);
const stage = computed<Stage>(() => (value.value?.stage ?? 'imagining') as Stage);
const kind = computed(() => kindOf(value.value?.kind));
const uploading = ref(false);
const copying = ref(false);

// Read in the template (the "written by" placeholder), so the profile is subscribed.
const myName = computed(
  () => store.lmz.profiles[client.claims.profileId]?.value?.name
    ?? store.lmz.profiles[client.claims.profileId]?.value?.nickname
    ?? '',
);

/** The earlier entry this one was copied from, when a plan is taken round again. */
const fromId = computed(() => {
  const from = value.value?.from as unknown;
  return typeof from === 'string' && from.length > 0 ? from : null;
});
const fromEntry = computed(() => (fromId.value ? store.resources.Entry[fromId.value] : undefined));

/**
 * Whether the entry this one came from is in my own almanac. A copy taken round again
 * points at last year's entry of mine; one passed down points at Grandma's almanac,
 * which opens read-only.
 */
const fromIsMine = computed(() => {
  const fromNode = fromEntry.value?.meta?.nodeId;
  const myNode = entry.value?.meta?.nodeId;
  return !!fromNode && !!myNode && fromNode === myNode;
});

/**
 * What the person said last time round — the earlier entry's Reflecting notes, shown
 * quietly beside Preparing while this year's plan is being tweaked. Never copied into
 * this entry's own reflections.
 */
const lastTimeNotes = computed(() => {
  const notes = fromEntry.value?.value?.reflecting?.notes;
  return typeof notes === 'string' && notes.trim().length > 0 ? notes : null;
});

/** Only offer to take it round again when there is something to carry over. */
const hasSomethingToCarry = computed(() => {
  const v = value.value;
  if (!v) return false;
  return !!v.preparing?.plan
    || !!v.learning?.notes
    || (v.preparing?.lists ?? []).some((l) => (l.items ?? []).length > 0);
});

/**
 * Take last year's plan round again: a new entry in the same almanac, in preparing,
 * carrying the plan, its lists (un-ticked, ready to tick again) and what was learned —
 * the recipe itself, when to sow. Last year's photos and notes stay with last year.
 */
async function copyForThisYear() {
  const snap = entry.value;
  const v = value.value;
  if (!snap || !v) return;
  copying.value = true;
  try {
    const id = crypto.randomUUID();
    const lists = (v.preparing?.lists ?? []).map((l) => ({
      title: l.title,
      items: (l.items ?? []).map((item) => ({ text: item.text, done: false })),
    }));
    await client.resources.transaction({
      [id]: {
        op: 'create',
        typeName: 'Entry',
        nodeId: snap.meta.nodeId,
        value: {
          title: v.title,
          kind: v.kind,
          season: v.season,
          wroteBy: myName.value,
          ...(v.cameFrom ? { cameFrom: v.cameFrom } : {}),
          from: props.id,
          stage: 'preparing',
          moves: [{ stage: 'preparing', at: new Date() }],
          rememberPhotos: [],
          imagining: {},
          learning: { ...(v.learning?.notes ? { notes: v.learning.notes } : {}) },
          preparing: { ...(v.preparing?.plan ? { plan: v.preparing.plan } : {}), lists },
          remembering: {},
          reflecting: {},
        },
      },
    });
    const url = new URL(location.href);
    url.searchParams.set('entry', id);
    history.pushState(null, '', url);
    // The detail is keyed by the id in the URL, so re-read it the same way Back does.
    dispatchEvent(new PopStateEvent('popstate'));
  } catch (err) {
    store.lmz.toasts.push({ message: (err as Error).message, color: 'error' });
  } finally {
    copying.value = false;
  }
}

// The season this entry is FOR — the person chooses it, and its colour follows it.
const season = computed(() => seasonChoice(value.value?.season));

/** Move the entry to a stage, and remember the day it moved. */
async function moveTo(next: Stage) {
  const v = value.value;
  if (!v || v.stage === next) return;
  try {
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: 'Entry',
        value: { ...v, stage: next, moves: [...(v.moves ?? []), { stage: next, at: new Date() }] },
      },
    });
  } catch (err) {
    store.lmz.toasts.push({ message: (err as Error).message, color: 'error' });
  }
}

/** Choose the season this entry belongs to. */
async function chooseSeason(next: Season) {
  const v = value.value;
  if (!v || v.season === next) return;
  try {
    await client.resources.transaction({
      [props.id]: { op: 'update', typeName: 'Entry', value: { ...v, season: next } },
    });
  } catch (err) {
    store.lmz.toasts.push({ message: (err as Error).message, color: 'error' });
  }
}

/** Upload the chosen pictures and add them to the entry in one transaction. */
async function addPhotos(event: Event, where: 'imagining' | 'remembering') {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  if (files.length === 0) return;
  const snap = entry.value;
  const v = snap?.value;
  if (!snap || !v) return;
  uploading.value = true;
  try {
    const uploaded = await Promise.all(
      files.map((file) => client.resources.files.upload(file, { nodeId: snap.meta.nodeId })),
    );
    const latest = entry.value?.value;
    if (!latest) return;
    const next =
      where === 'imagining'
        ? { ...latest, ideaPhoto: uploaded[0] }
        : { ...latest, rememberPhotos: [...(latest.rememberPhotos ?? []), ...uploaded] };
    await client.resources.transaction({ [props.id]: { op: 'update', typeName: 'Entry', value: next } });
  } catch (err) {
    store.lmz.toasts.push({ message: (err as Error).message, color: 'error' });
  } finally {
    uploading.value = false;
    input.value = '';
  }
}

async function removeRememberedPhoto(photoId: string) {
  const v = value.value;
  if (!v) return;
  try {
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: 'Entry',
        value: { ...v, rememberPhotos: (v.rememberPhotos ?? []).filter((p) => p.id !== photoId) },
      },
    });
  } catch (err) {
    store.lmz.toasts.push({ message: (err as Error).message, color: 'error' });
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <a href="?" class="btn btn-ghost btn-sm self-start gap-1">
      <ArrowLeft class="size-4" /> All entries
    </a>

    <!-- refused -->
    <div v-if="entry?.readError" role="alert" class="alert alert-warning">
      You can't see this entry. It may belong to someone else's almanac.
    </div>

    <!-- loading -->
    <div v-else-if="!value" class="flex flex-col gap-4">
      <div class="skeleton h-10 w-2/3"></div>
      <div class="skeleton h-6 w-1/3"></div>
      <div class="skeleton h-32 w-full"></div>
    </div>

    <template v-else>
      <!-- the entry's colour follows the season it is for -->
      <div
        class="rounded-box border p-4 sm:p-5 flex flex-col gap-6"
        :class="season ? SEASON_TINT[season] : 'bg-base-100 border-base-300'"
      >
      <header class="flex flex-col gap-2">
        <input
          v-model="store.resources.Entry[id].value.title"
          class="input input-ghost input-lg font-display text-2xl font-semibold px-0 w-full min-w-0"
          placeholder="What is it called?"
        />
        <div class="flex flex-wrap gap-2 items-center text-sm text-base-content/70">
          <span class="badge badge-sm badge-outline" :class="KIND_BADGE[kind]">{{ KIND_LABEL[kind] }}</span>

          <!-- the season this entry is for, chosen by the person -->
          <label class="flex items-center gap-1">
            <span class="sr-only">Season</span>
            <span
              class="badge badge-sm gap-1 border"
              :class="season ? SEASON_CHIP[season] : 'border-base-300 bg-base-100'"
            >
              <span v-if="season" class="size-1.5 rounded-full" :class="SEASON_DOT[season]"></span>
              <select
                class="bg-transparent text-xs outline-none cursor-pointer"
                :value="season ?? ''"
                aria-label="Season this entry is for"
                @change="chooseSeason(($event.target as HTMLSelectElement).value as Season)"
              >
                <option v-for="s in SEASONS" :key="s" :value="s">{{ SEASON_LABEL[s] }}</option>
              </select>
            </span>
          </label>

          <label class="flex items-center gap-1">
            <span>written by</span>
            <input
              v-model="store.resources.Entry[id].value.wroteBy"
              class="input input-xs input-bordered w-32"
              :placeholder="myName || 'you'"
            />
          </label>
          <label class="flex items-center gap-1 min-w-0">
            <span>from</span>
            <input
              v-model="store.resources.Entry[id].value.cameFrom"
              class="input input-xs input-bordered w-40"
              placeholder="Grandma, a neighbour, a book…"
            />
          </label>
        </div>
      </header>

      <!-- copied from an earlier year: a quiet link back to it -->
      <p v-if="fromId" class="text-sm text-base-content/60">
        {{ value.handedDown ? 'Passed down from' : 'Copied from' }}
        <a v-if="fromEntry?.value" :href="fromIsMine ? `?entry=${fromId}` : `?shared=${fromId}`" class="link link-hover text-primary">
          {{ fromEntry.value.title || 'an earlier entry' }}
        </a>
        <span v-else>an earlier entry</span>
      </p>

      <!-- the cycle: one stage at a time, and the day it moved -->
      <section class="flex flex-col gap-3">
        <ol class="flex flex-wrap gap-2">
          <li v-for="s in STAGES" :key="s">
            <button
              class="btn btn-sm gap-2"
              :class="s === stage ? 'btn-primary' : 'btn-ghost border border-base-300'"
              @click="moveTo(s)"
            >
              <span class="size-2 rounded-full" :class="s === stage ? 'bg-primary-content' : STAGE_DOT[s]"></span>
              {{ STAGE_LABEL[s] }}
            </button>
          </li>
        </ol>
        <p class="text-sm text-base-content/60">{{ KIND_STAGE_BLURB[kind][stage] }}</p>

        <!-- take last year's plan round again -->
        <div v-if="hasSomethingToCarry" class="flex flex-col gap-1">
          <button
            class="btn btn-ghost btn-sm self-start gap-1 border border-base-300"
            :disabled="copying"
            @click="copyForThisYear"
          >
            <Copy class="size-4" />
            {{ copying ? 'Copying…' : 'Take it round again' }}
          </button>
          <p class="text-xs text-base-content/50">
            Starts a new entry for this year with the plan, the lists and what you learned —
            ready to tweak. This one stays as it was.
          </p>
        </div>

        <details class="collapse collapse-arrow bg-base-200/60 rounded-box">
          <summary class="collapse-title text-sm font-medium py-2 min-h-0">Where it has been</summary>
          <div class="collapse-content">
            <ol class="flex flex-col gap-1 text-sm">
              <li v-for="(m, i) in value.moves ?? []" :key="i" class="flex items-center gap-2">
                <span class="size-2 rounded-full" :class="STAGE_DOT[m.stage as Stage]"></span>
                <span>{{ STAGE_LABEL[m.stage as Stage] }}</span>
                <span class="text-base-content/50">{{ formatDay(m.at) }}</span>
              </li>
              <li v-if="!(value.moves ?? []).length" class="text-base-content/50">
                Jotted down {{ formatDay(entry?.meta?.validFrom) }}.
              </li>
            </ol>
          </div>
        </details>
      </section>

      <!-- imagining -->
      <section class="card bg-base-100 border border-base-300 p-4 flex flex-col gap-3">
        <h2 class="text-lg font-semibold">Imagining</h2>
        <FileImage
          v-if="value.ideaPhoto"
          :resource="id"
          :valid-from="entry!.meta.validFrom"
          :file="value.ideaPhoto"
          :alt="value.ideaPhoto.name"
          class="h-56 w-full object-cover rounded-box"
        />
        <label class="btn btn-sm btn-ghost self-start gap-1">
          <Camera class="size-4" />
          {{ uploading ? 'Saving…' : value.ideaPhoto ? 'Replace photo' : 'Add a photo' }}
          <input type="file" accept="image/*" class="hidden" @change="addPhotos($event, 'imagining')" />
        </label>
        <textarea
          v-model="store.resources.Entry[id].value.imagining.note"
          class="textarea textarea-bordered w-full min-w-0"
          rows="3"
          :placeholder="KIND_PLACEHOLDER[kind].imagining"
        ></textarea>
      </section>

      <!-- learning -->
      <section class="card bg-base-100 border border-base-300 p-4 flex flex-col gap-3">
        <h2 class="text-lg font-semibold">Learning</h2>
        <textarea
          v-model="store.resources.Entry[id].value.learning.notes"
          class="textarea textarea-bordered w-full min-w-0"
          rows="5"
          :placeholder="KIND_PLACEHOLDER[kind].learning"
        ></textarea>
      </section>

      <!-- preparing -->
      <section class="card bg-base-100 border border-base-300 p-4 flex flex-col gap-4">
        <h2 class="text-lg font-semibold">Preparing</h2>

        <!-- last time's reflections, quietly beside this year's plan -->
        <blockquote
          v-if="lastTimeNotes"
          class="border-l-2 border-base-300 pl-3 text-sm text-base-content/70 flex flex-col gap-1"
        >
          <span class="text-xs uppercase tracking-wide text-base-content/50">Last time you said…</span>
          <span class="whitespace-pre-wrap break-words">{{ lastTimeNotes }}</span>
        </blockquote>

        <textarea
          v-model="store.resources.Entry[id].value.preparing.plan"
          class="textarea textarea-bordered w-full min-w-0"
          rows="4"
          :placeholder="KIND_PLACEHOLDER[kind].preparing"
        ></textarea>
        <EntryLists :id="id" />
      </section>

      <!-- remembering -->
      <section class="card bg-base-100 border border-base-300 p-4 flex flex-col gap-3">
        <h2 class="text-lg font-semibold">Remembering</h2>
        <div v-if="(value.rememberPhotos ?? []).length" class="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div v-for="photo in value.rememberPhotos" :key="photo.id" class="relative min-w-0">
            <FileImage
              :resource="id"
              :valid-from="entry!.meta.validFrom"
              :file="photo"
              :alt="photo.name"
              class="h-40 w-full object-cover rounded-box"
            />
            <button
              class="btn btn-circle btn-xs absolute top-1 right-1"
              aria-label="Remove photo"
              @click="removeRememberedPhoto(photo.id)"
            >
              <X class="size-3" />
            </button>
          </div>
        </div>
        <label class="btn btn-sm btn-ghost self-start gap-1">
          <Camera class="size-4" />
          {{ uploading ? 'Saving…' : 'Add photos' }}
          <input type="file" accept="image/*" multiple class="hidden" @change="addPhotos($event, 'remembering')" />
        </label>
        <textarea
          v-model="store.resources.Entry[id].value.remembering.notes"
          class="textarea textarea-bordered w-full min-w-0"
          rows="4"
          :placeholder="KIND_PLACEHOLDER[kind].remembering"
        ></textarea>
      </section>

      <!-- reflecting -->
      <section class="card bg-base-100 border border-base-300 p-4 flex flex-col gap-3">
        <h2 class="text-lg font-semibold">Reflecting</h2>
        <textarea
          v-model="store.resources.Entry[id].value.reflecting.notes"
          class="textarea textarea-bordered w-full min-w-0"
          rows="4"
          :placeholder="KIND_PLACEHOLDER[kind].reflecting"
        ></textarea>
      </section>
      </div>
    </template>
  </div>
</template>
