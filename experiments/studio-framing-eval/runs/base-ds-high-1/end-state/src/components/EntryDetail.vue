<script setup lang="ts">
import { computed, ref } from 'vue';
import { FileImage, Modal } from '@lumenize/ui';
import { client, store } from '../nebula';
import { SEASONS, SEASON_TINT, STAGES, dayLabel, stageBlurb, stageLabel, type Stage } from '../almanac';

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ close: [] }>();

const snap = computed(() => store.resources.Entry?.[props.id]);
const entry = computed(() => snap.value?.value);
const validFrom = computed(() => snap.value?.meta.validFrom ?? '');
const confirming = ref(false);
const uploading = ref(false);
const photoError = ref<string | null>(null);

const byName = computed(() => {
  const profileId = entry.value?.writtenBy;
  if (!profileId) return null;
  const profile = store.lmz.profiles[profileId]?.value;
  return profile?.name ?? profile?.nickname ?? null;
});

/** Every place it has rested, oldest first — and where it rests now. */
const journeyRows = computed(() => {
  const value = entry.value;
  if (!value) return [];
  const rows = (value.journey ?? []).map((m) => ({
    label: stageLabel(m.stage),
    day: dayLabel(m.at) ?? '',
    now: false,
  }));
  const last = rows[rows.length - 1];
  if (last && last.label === stageLabel(value.stage)) {
    last.now = true;
  } else {
    rows.push({ label: stageLabel(value.stage), day: '', now: true });
  }
  return rows;
});

/**
 * Moving it keeps the day it arrived, so the past is not lost. Both fields are
 * written through the store, so a pending debounced edit to the notes is merged
 * into the same write rather than overwriting the move.
 */
function moveTo(stage: Stage) {
  const value = store.resources.Entry?.[props.id]?.value;
  if (!value || value.stage === stage) return;
  // An entry kept before journeys were written down still remembers the place it
  // was resting in — kept with no day, since nobody wrote one.
  // Plain objects, never the store's reactive proxies: the write is structured-cloned,
  // and a proxy cannot be cloned.
  const before = value.journey?.length
    ? value.journey.map((m) => ({ stage: m.stage, ...(m.at ? { at: m.at } : {}) }))
    : [{ stage: value.stage }];
  // Journey first: `stage` is an enum, which commits eagerly, and its write carries
  // the whole value — so the day it arrived lands with the move, never a beat later.
  value.journey = [...before, { stage, at: new Date() }];
  value.stage = stage;
}

async function addPhoto(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  const nodeId = snap.value?.meta.nodeId;
  if (!nodeId) return;
  uploading.value = true;
  photoError.value = null;
  try {
    const uploaded = await client.resources.files.upload(file, { nodeId });
    store.resources.Entry[props.id].value.photo = uploaded;
  } catch {
    photoError.value = 'That picture did not go in just now. Try once more?';
  } finally {
    uploading.value = false;
    input.value = '';
  }
}

async function takeItOut() {
  try {
    await client.resources.transaction({ [props.id]: { op: 'delete', typeName: 'Entry' } });
    emit('close');
  } catch {
    store.lmz.toasts.push({ message: 'Could not take it out just now. Try once more?', color: 'error' });
  }
}
</script>

<template>
  <Modal @close="emit('close')">
    <div class="modal-box max-w-2xl">
      <div v-if="snap?.readError" role="alert" class="alert alert-warning">
        <span>This entry isn't yours to read.</span>
      </div>

      <div v-else-if="!entry" class="flex flex-col gap-3">
        <div class="skeleton h-10 w-2/3"></div>
        <div class="skeleton h-28"></div>
      </div>

      <template v-else>
        <input
          v-model="store.resources.Entry[id].value.title"
          class="input input-bordered w-full font-display text-xl"
          placeholder="A name for it"
          aria-label="Title"
        />

        <div class="mt-5">
          <FileImage
            v-if="entry.photo"
            :resource="id"
            :valid-from="validFrom"
            :file="entry.photo"
            :alt="entry.title || 'A picture kept with this entry'"
            class="h-56 w-full rounded-2xl object-cover sm:h-72"
          />
          <label
            v-else
            class="flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-base-300 px-4 py-8 text-center transition hover:border-primary/40"
          >
            <span class="text-sm text-base-content/70">
              A picture of the pot, the garden, the day — if you have one.
            </span>
            <span class="btn btn-sm btn-ghost">{{ uploading ? 'Putting it in…' : 'Choose a picture' }}</span>
            <input type="file" accept="image/*" class="sr-only" @change="addPhoto" />
          </label>

          <label v-if="entry.photo" class="btn btn-sm btn-ghost mt-2">
            {{ uploading ? 'Putting it in…' : 'Choose another picture' }}
            <input type="file" accept="image/*" class="sr-only" @change="addPhoto" />
          </label>

          <p v-if="photoError" role="alert" class="mt-2 text-sm text-error">{{ photoError }}</p>
        </div>

        <p class="mt-6 mb-2 text-xs uppercase tracking-wide text-base-content/50">The season it belongs to</p>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="s in SEASONS"
            :key="s.key"
            type="button"
            class="btn btn-sm"
            :class="entry.season === s.key ? 'btn-primary' : 'btn-ghost'"
            @click="store.resources.Entry[id].value.season = s.key"
          >
            <span
              class="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
              :class="SEASON_TINT[s.key].dot"
            ></span>
            {{ s.label }}
          </button>
        </div>

        <p class="mt-6 mb-2 text-xs uppercase tracking-wide text-base-content/50">Where it rests</p>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="s in STAGES"
            :key="s.key"
            type="button"
            class="btn btn-sm"
            :class="entry.stage === s.key ? 'btn-primary' : 'btn-ghost'"
            @click="moveTo(s.key)"
          >
            {{ s.label }}
          </button>
        </div>
        <p class="mt-2 text-sm italic text-base-content/60">{{ stageBlurb(entry.stage) }}</p>

        <div v-if="(entry.journey?.length ?? 0) > 0" class="mt-4">
          <p class="mb-2 text-xs uppercase tracking-wide text-base-content/50">Its journey so far</p>
          <ul class="flex flex-col gap-1 border-l border-base-300 pl-4 text-sm">
            <li v-for="(row, i) in journeyRows" :key="i" class="flex flex-wrap items-baseline gap-x-2">
              <span class="font-medium">{{ row.label }}</span>
              <span v-if="row.day" class="text-base-content/60">{{ row.day }}</span>
              <span v-if="row.now" class="italic text-base-content/50">where it rests now</span>
            </li>
          </ul>
        </div>
        <p v-else class="mt-3 text-sm italic text-base-content/60">
          Its journey from here on is kept — every place it rests, and the day it arrived.
        </p>

        <p class="mt-6 mb-2 text-xs uppercase tracking-wide text-base-content/50">Notes</p>
        <textarea
          v-model="store.resources.Entry[id].value.notes"
          class="textarea textarea-bordered min-h-40 w-full"
          placeholder="Anything you want to remember…"
        ></textarea>

        <div class="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label class="block">
            <span class="mb-1 block text-xs uppercase tracking-wide text-base-content/50">Where it came from</span>
            <input
              v-model="store.resources.Entry[id].value.cameFrom"
              class="input input-bordered w-full"
              placeholder="Grandma Rose's kitchen"
              autocomplete="off"
            />
          </label>
          <label class="block">
            <span class="mb-1 block text-xs uppercase tracking-wide text-base-content/50">A day to remember it by</span>
            <input
              type="date"
              v-model="store.resources.Entry[id].value.keptSince"
              class="input input-bordered w-full"
            />
          </label>
        </div>

        <p v-if="byName" class="mt-4 text-sm text-base-content/60">Kept by {{ byName }}.</p>

        <div class="mt-8 border-t border-base-300 pt-4">
          <button
            v-if="!confirming"
            type="button"
            class="btn btn-ghost btn-sm text-base-content/60"
            @click="confirming = true"
          >
            Take this out of the notebook
          </button>
          <div v-else class="flex flex-wrap items-center gap-2">
            <span class="text-sm text-base-content/70">Take it out for good?</span>
            <button type="button" class="btn btn-sm btn-error" @click="takeItOut">Yes, take it out</button>
            <button type="button" class="btn btn-sm btn-ghost" @click="confirming = false">Keep it</button>
          </div>
        </div>

        <!-- Closes itself rather than relying on the dialog's `close` event, which the
             preview's headless browser never fires. Escape still reaches Modal's @close.
             Pinned to the foot of the box: a long entry scrolls behind it, so Close is
             always in reach however much is written. -->
        <div
          class="modal-action sticky bottom-0 z-10 -mx-6 -mb-6 mt-8 border-t border-base-300 bg-base-100 px-6 py-4"
        >
          <button type="button" class="btn" @click="emit('close')">Close</button>
        </div>
      </template>
    </div>
  </Modal>
</template>
