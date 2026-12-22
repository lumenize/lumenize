<script setup lang="ts">
import { computed, ref } from 'vue';
import { FileImage } from '@lumenize/ui';
import { client, store } from '../nebula';
import type { Entry } from '../ontology';
import { SEASON_CHOSEN } from '../seasonColors';
import StageCycle from './StageCycle.vue';
import SeasonIcon from './SeasonIcon.vue';

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ close: [] }>();

const SEASONS: Entry['season'][] = ['spring', 'summer', 'autumn', 'winter'];

// The optional fields, read and written through the store. A computed keeps the
// blank case a plain empty string, so a half-filled entry is never a problem.
const notes = computed({
  get: () => store.resources.Entry[props.id]?.value?.notes ?? '',
  set: (v: string) => {
    const snap = store.resources.Entry[props.id];
    if (snap?.value) snap.value.notes = v;
  },
});
const writtenBy = computed({
  get: () => store.resources.Entry[props.id]?.value?.writtenBy ?? '',
  set: (v: string) => {
    const snap = store.resources.Entry[props.id];
    if (snap?.value) snap.value.writtenBy = v;
  },
});
const cameFrom = computed({
  get: () => store.resources.Entry[props.id]?.value?.cameFrom ?? '',
  set: (v: string) => {
    const snap = store.resources.Entry[props.id];
    if (snap?.value) snap.value.cameFrom = v;
  },
});

// The stages this entry has rested in, oldest first, each a record of its own so
// the past is kept and never overwritten. An entry kept before moves were written
// down shows the stage it rests in now, and starts its history at its next move.
const moves = computed(() => {
  const nodeId = store.resources.Entry?.[props.id]?.meta?.nodeId;
  if (!nodeId) return undefined;
  return store.queryCurrent({
    typeName: 'StageMove',
    nodeId,
    filter: { 'value.entry': props.id },
  });
});

const history = computed<{ stage: Entry['stage']; at?: string }[]>(() => {
  const v = store.resources.Entry?.[props.id]?.value;
  if (!v) return [];
  const ids = moves.value?.ids;
  if (!ids) return [];
  const steps = ids
    .map((id) => store.resources.StageMove?.[id]?.value)
    .filter((m): m is NonNullable<typeof m> => !!m)
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
    .map((m) => ({ stage: m.stage, at: m.at }));
  return steps.length ? steps : [{ stage: v.stage }];
});

// An entry that has been let go is a tombstone, or nothing at all.
const gone = computed(() => {
  const snap = store.resources.Entry?.[props.id];
  return snap === null || snap?.meta?.deleted === true;
});

function when(at?: string): string {
  if (!at) return '';
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

// Moving writes down where it came from and where it came to, so the way it has
// travelled is kept. Moving back is written down exactly as moving on is.
async function setStage(stage: Entry['stage']) {
  const snap = store.resources.Entry?.[props.id];
  if (!snap?.value) return;
  const from = snap.value.stage;
  if (from === stage) return;
  const nodeId = snap.meta.nodeId;
  if (!nodeId) return;

  const now = new Date().toISOString();
  const ops: Parameters<typeof client.resources.transaction>[0] = {};

  // An entry kept before moves were written down gets its starting stage recorded too.
  if ((moves.value?.ids?.length ?? 0) === 0) {
    const startId = crypto.randomUUID();
    ops[startId] = {
      op: 'create',
      typeName: 'StageMove',
      nodeId,
      value: { entry: props.id, stage: from, at: snap.meta.validFrom ?? now },
    };
  }

  const moveId = crypto.randomUUID();
  ops[moveId] = {
    op: 'create',
    typeName: 'StageMove',
    nodeId,
    value: { entry: props.id, stage, at: now },
  };
  ops[props.id] = {
    op: 'update',
    typeName: 'Entry',
    value: { ...snap.value, stage },
  };

  try {
    await client.resources.transaction(ops);
  } catch (err) {
    store.lmz.toasts.push({ message: (err as Error).message, color: 'error' });
  }
}

function setSeason(season: Entry['season']) {
  const snap = store.resources.Entry[props.id];
  if (snap?.value) snap.value.season = season;
}

const uploading = ref(false);
const confirmingRemove = ref(false);

async function addPhoto(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  const snap = store.resources.Entry[props.id];
  if (!snap?.value || !snap.meta.nodeId) return;
  uploading.value = true;
  try {
    const uploaded = await client.resources.files.upload(file, { nodeId: snap.meta.nodeId });
    const latest = store.resources.Entry[props.id];
    if (!latest?.value) return;
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: 'Entry',
        value: { ...latest.value, photo: uploaded },
      },
    });
  } catch (err) {
    store.lmz.toasts.push({ message: (err as Error).message, color: 'error' });
  } finally {
    uploading.value = false;
    input.value = '';
  }
}

async function removePhoto() {
  const snap = store.resources.Entry[props.id];
  if (!snap?.value) return;
  const { photo: _gone, ...rest } = snap.value;
  try {
    await client.resources.transaction({
      [props.id]: { op: 'update', typeName: 'Entry', value: rest },
    });
  } catch (err) {
    store.lmz.toasts.push({ message: (err as Error).message, color: 'error' });
  }
}

async function removeEntry() {
  try {
    // Its history goes with it, so nothing is left behind in the almanac.
    const ops: Parameters<typeof client.resources.transaction>[0] = {
      [props.id]: { op: 'delete', typeName: 'Entry' },
    };
    for (const id of moves.value?.ids ?? []) {
      ops[id] = { op: 'delete', typeName: 'StageMove' };
    }
    await client.resources.transaction(ops);
    emit('close');
  } catch (err) {
    store.lmz.toasts.push({ message: (err as Error).message, color: 'error' });
  }
}
</script>

<template>
  <div v-if="store.resources.Entry[id]?.readError" role="alert" class="alert alert-warning">
    {{ store.resources.Entry[id].readError.message }}
  </div>
  <div v-else-if="gone" class="flex flex-col items-start gap-3">
    <p class="text-base-content/70">This one has been let go. It is not in your almanac any more.</p>
    <button type="button" class="btn btn-sm" @click="emit('close')">Close</button>
  </div>
  <div v-else-if="!store.resources.Entry[id]?.value" class="flex flex-col gap-3">
    <div class="skeleton h-8 w-2/3"></div>
    <div class="skeleton h-24 w-full"></div>
  </div>
  <div v-else class="flex flex-col gap-5">
    <input
      v-model="store.resources.Entry[id].value.title"
      class="input input-lg w-full font-display text-2xl"
      placeholder="A name for this"
    />

    <FileImage
      v-if="store.resources.Entry[id].value.photo"
      :resource="id"
      :valid-from="store.resources.Entry[id].meta.validFrom"
      :file="store.resources.Entry[id].value.photo"
      :alt="store.resources.Entry[id].value.title"
      class="h-56 w-full rounded-box object-cover"
    />

    <div class="flex flex-col gap-2">
      <span class="text-sm text-base-content/70">Where it rests for now</span>
      <StageCycle :stage="store.resources.Entry[id].value.stage" @change="setStage" />
      <p class="text-xs text-base-content/60">
        The cycle turns gently. Moving back is always as fine as moving on.
      </p>
    </div>

    <div class="flex flex-col gap-2">
      <span class="text-sm text-base-content/70">Where it has rested</span>
      <ol class="flex flex-col gap-1">
        <li
          v-for="(step, i) in history"
          :key="i"
          class="flex flex-wrap items-baseline gap-2 text-sm"
        >
          <span class="capitalize">{{ step.stage }}</span>
          <span v-if="when(step.at)" class="text-base-content/60">{{ when(step.at) }}</span>
          <span
            v-if="i === history.length - 1"
            class="badge badge-outline badge-primary badge-sm"
          >
            resting here now
          </span>
        </li>
      </ol>
      <p class="text-xs text-base-content/60">
        Each move is written down with the month it happened. Moving back is written down too.
      </p>
    </div>

    <div class="flex flex-col gap-2">
      <span class="text-sm text-base-content/70">The season it returns in</span>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="s in SEASONS"
          :key="s"
          type="button"
          class="btn btn-sm capitalize"
          :class="store.resources.Entry[id].value.season === s ? SEASON_CHOSEN[s] : 'btn-ghost border border-base-300'"
          @click="setSeason(s)"
        >
          <SeasonIcon :season="s" />
          {{ s }}
        </button>
      </div>
    </div>

    <label class="flex flex-col gap-1">
      <span class="text-sm text-base-content/70">Your notes</span>
      <textarea
        v-model="notes"
        class="textarea min-h-32 w-full"
        placeholder="As much or as little as you like."
      ></textarea>
    </label>

    <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <label class="flex flex-col gap-1">
        <span class="text-sm text-base-content/70">Written by</span>
        <input v-model="writtenBy" class="input w-full" placeholder="Your name" />
      </label>
      <label class="flex flex-col gap-1">
        <span class="text-sm text-base-content/70">Where it came from</span>
        <input v-model="cameFrom" class="input w-full" placeholder="Whose hands, which kitchen" />
      </label>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <input
        type="file"
        accept="image/*"
        class="file-input file-input-sm w-full sm:w-auto"
        :disabled="uploading"
        @change="addPhoto"
      />
      <button
        v-if="store.resources.Entry[id].value.photo"
        type="button"
        class="btn btn-ghost btn-sm"
        @click="removePhoto"
      >
        Set the picture aside
      </button>
    </div>

    <div class="flex flex-wrap items-center gap-2 border-t border-base-300 pt-4">
      <button
        v-if="!confirmingRemove"
        type="button"
        class="btn btn-ghost btn-sm text-base-content/60"
        @click="confirmingRemove = true"
      >
        Let this one go
      </button>
      <template v-else>
        <span class="text-sm text-base-content/70">Let it go from your almanac?</span>
        <button type="button" class="btn btn-error btn-sm" @click="removeEntry">Yes, let it go</button>
        <button type="button" class="btn btn-ghost btn-sm" @click="confirmingRemove = false">
          Keep it
        </button>
      </template>
      <button type="button" class="btn btn-sm ml-auto" @click="emit('close')">Close</button>
    </div>
  </div>
</template>
