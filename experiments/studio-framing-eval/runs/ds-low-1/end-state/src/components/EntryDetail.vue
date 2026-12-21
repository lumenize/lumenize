<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { client, store } from '../nebula';
import { ACTIVE_KINDS, NEXT_STAGE, SEASONS, STAGES, kindLabel, stageLabel, type Stage } from '../almanac';
import CycleMark from './CycleMark.vue';

const props = defineProps<{ id: string; myNodeId?: string }>();
const emit = defineEmits<{ close: [] }>();

/* It is a page in the notebook rather than a box over the front of it, so the whole of
   it — the ring, where it has been, the notes — is there to read. Escape and Back both
   take the entry out of the URL, which closes it. */
const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') emit('close'); };
onMounted(() => addEventListener('keydown', onKey));
onUnmounted(() => removeEventListener('keydown', onKey));

const snap = computed(() => store.resources.Entry[props.id]);
const value = computed(() => snap.value?.value);

/* The node this entry is kept under — the almanac it belongs to. */
const entryNodeId = computed(() => snap.value?.meta?.nodeId);

/* A person who may only read the almanac sees the page, not the pen. */
const canWrite = computed(() => {
  const p = entryNodeId.value ? client.resources.permissionAt(entryNodeId.value) : null;
  return p === 'write' || p === 'admin';
});

/** Whoever wrote it down, by name — the profile the entry points at. */
const authorName = computed(() => {
  const pid = value.value?.writtenBy;
  if (!pid) return undefined;
  const p = store.lmz.profiles[pid]?.value;
  return p?.name ?? p?.nickname;
});

/* Only the notebooks open for now — plus whichever one this entry already belongs to,
   so an entry written before the others were tucked away still shows its own kind. */
const kindOptions = computed(() => {
  const cur = value.value?.kind;
  return cur && !ACTIVE_KINDS.includes(cur) ? [...ACTIVE_KINDS, cur] : ACTIVE_KINDS;
});

/** The years worth offering: a little either side of this one. */
const years = computed(() => {
  const now = new Date().getFullYear();
  return [now - 2, now - 1, now, now + 1, now + 2];
});

const nextStage = computed(() => (value.value ? NEXT_STAGE[value.value.stage] : null));

/** Move it along the cycle. A plain store write — the framework saves it. */
function moveAlong() {
  const v = store.resources.Entry[props.id]?.value;
  if (!v) return;
  store.resources.Entry[props.id].value.stage = NEXT_STAGE[v.stage];
}

/* Where it has been. Every snapshot the entry ever held is kept by the platform, so the
   moments it moved from one stage to the next can be read back without the entry having
   to keep a list of its own. Read once when the page opens, and again after a move. */
type Move = { stage: Stage; at: string };
const moves = ref<Move[] | undefined>();
const movesError = ref<string>();

async function loadMoves() {
  const nodeId = entryNodeId.value;
  if (!nodeId) return;
  try {
    const { snapshots } = await client.resources.querySnapshots({
      typeName: 'Entry',
      nodeId,
      filter: { resourceId: props.id },
    });
    const ordered = [...snapshots].sort((a, b) => a.meta.validFrom.localeCompare(b.meta.validFrom));
    const found: Move[] = [];
    let was: Stage | undefined;
    for (const s of ordered) {
      if (s.meta.deleted) continue;
      const stage = s.value?.stage as Stage | undefined;
      if (!stage || stage === was) continue;
      found.push({ stage, at: s.meta.validFrom });
      was = stage;
    }
    moves.value = found;
    movesError.value = undefined;
  } catch {
    movesError.value = 'Its history could not be read just now.';
  }
}

watch(() => [props.id, entryNodeId.value], loadMoves, { immediate: true });
/* A move is a store write: the stage changes at once and the snapshot lands a moment
   later. Watching the entry's own version as well as its stage means the history is read
   again once the move has actually been written, so the new stage is in the list. */
watch(() => [value.value?.stage, snap.value?.meta?.validFrom], loadMoves);

/** A moment, in the almanac's own unhurried words. */
const when = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
};

/** The newest first, so where it stands now is at the top of the list. */
const movesNewestFirst = computed(() => (moves.value ? [...moves.value].reverse() : undefined));

/* Writing this one into my own almanac — how a recipe is handed on. The new entry says
   who wrote it down this time, and where it came from. */
const canCopy = computed(() => {
  const mine = props.myNodeId;
  if (!mine || mine === entryNodeId.value) return false;
  const p = client.resources.permissionAt(mine);
  return p === 'write' || p === 'admin';
});
const copying = ref(false);
async function copyIntoMine() {
  const v = value.value;
  const mine = props.myNodeId;
  if (!v || !mine) return;
  copying.value = true;
  try {
    const id = crypto.randomUUID();
    await client.resources.transaction({
      [id]: {
        op: 'create',
        typeName: 'Entry',
        nodeId: mine,
        value: {
          ...v,
          writtenBy: client.claims.profileId,
          /* Where it came from is never dropped: a recipe that already says whose it
             was keeps that, and gains who it came by. */
          cameFrom: v.cameFrom
            ? authorName.value
              ? `${v.cameFrom}, by way of ${authorName.value}`
              : v.cameFrom
            : authorName.value ?? v.cameFrom,
        },
      },
    });
    store.lmz.toasts.push({ message: 'Written into your almanac.', color: 'success', timeoutMs: 3000 });
    emit('close');
  } catch {
    store.lmz.toasts.push({ message: 'Could not write it into your almanac just now.', color: 'error' });
  } finally {
    copying.value = false;
  }
}

async function remove() {
  try {
    await client.resources.transaction({ [props.id]: { op: 'delete', typeName: 'Entry' } });
    emit('close');
  } catch {
    store.lmz.toasts.push({ message: 'Could not put that one away just now.', color: 'error' });
  }
}
</script>

<template>
  <section class="card bg-base-100 border border-base-300">
    <div class="card-body">
      <div v-if="snap?.readError" role="alert" class="alert alert-warning">
        {{ snap.readError.message }}
      </div>

      <div v-else-if="!value" class="flex flex-col gap-4">
        <div class="skeleton h-8 w-2/3"></div>
        <div class="skeleton h-24 w-full"></div>
      </div>

      <template v-else>
        <div class="flex items-start justify-between gap-4 mb-4">
          <input
            v-if="canWrite"
            v-model="store.resources.Entry[id].value.title"
            class="input input-lg input-ghost font-display text-2xl px-0 w-full min-w-0"
            aria-label="Name"
          />
          <h2 v-else class="text-2xl break-words min-w-0">{{ value.title }}</h2>
          <button type="button" class="btn btn-ghost btn-sm btn-circle shrink-0" aria-label="Close" @click="emit('close')">
            ✕
          </button>
        </div>

        <div v-if="canWrite" class="flex flex-wrap gap-3 mb-5">
          <label class="flex flex-col gap-1 min-w-32">
            <span class="text-xs uppercase tracking-wide text-base-content/50">Kind</span>
            <select v-model="store.resources.Entry[id].value.kind" class="select select-bordered select-sm">
              <option v-for="k in kindOptions" :key="k" :value="k">{{ kindLabel(k) }}</option>
            </select>
          </label>

          <label class="flex flex-col gap-1 min-w-32">
            <span class="text-xs uppercase tracking-wide text-base-content/50">Season</span>
            <select v-model="store.resources.Entry[id].value.season" class="select select-bordered select-sm">
              <option v-for="s in SEASONS" :key="s.key" :value="s.key">{{ s.label }}</option>
            </select>
          </label>

          <label class="flex flex-col gap-1 min-w-24">
            <span class="text-xs uppercase tracking-wide text-base-content/50">Year</span>
            <select v-model.number="store.resources.Entry[id].value.year" class="select select-bordered select-sm">
              <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
            </select>
          </label>
        </div>

        <div class="rounded-box bg-base-200 p-4 mb-5">
          <div class="flex items-start gap-4 mb-3">
            <CycleMark :stage="value.stage" big />
            <div class="min-w-0">
              <p class="text-xs uppercase tracking-wide text-base-content/50 mb-1">Where it stands</p>
              <p class="text-sm text-base-content/70">{{ stageLabel(value.stage) }}</p>
            </div>
          </div>
          <ul class="flex flex-wrap gap-2" :class="canWrite ? 'mb-4' : ''">
            <li v-for="s in STAGES" :key="s.key">
              <button
                v-if="canWrite"
                type="button"
                class="btn btn-sm"
                :class="value.stage === s.key ? 'btn-primary' : 'btn-ghost'"
                @click="store.resources.Entry[id].value.stage = s.key"
              >
                {{ s.label }}
              </button>
              <span v-else-if="value.stage === s.key" class="badge badge-primary">{{ s.label }}</span>
            </li>
          </ul>
          <button v-if="canWrite && nextStage" type="button" class="btn btn-outline btn-sm" @click="moveAlong">
            Move along to {{ stageLabel(nextStage) }} →
          </button>
        </div>

        <!-- Where it has been: the moments it moved from one stage to the next -->
        <div class="rounded-box border border-base-300 p-4 mb-5">
          <p class="text-xs uppercase tracking-wide text-base-content/50 mb-3">Where it has been</p>
          <p v-if="movesError" class="text-sm text-base-content/60">{{ movesError }}</p>
          <div v-else-if="!movesNewestFirst" class="flex flex-col gap-2">
            <div class="skeleton h-4 w-1/2"></div>
            <div class="skeleton h-4 w-1/3"></div>
          </div>
          <ol v-else class="flex flex-col gap-2">
            <li
              v-for="(m, i) in movesNewestFirst"
              :key="`${m.stage}-${m.at}`"
              class="flex flex-wrap items-baseline gap-x-2 text-sm"
            >
              <span :class="i === 0 ? 'text-base-content' : 'text-base-content/70'">{{ stageLabel(m.stage) }}</span>
              <span class="text-base-content/50">{{ when(m.at) }}</span>
              <span v-if="i === 0" class="text-xs text-base-content/40">where it stands now</span>
            </li>
          </ol>
        </div>

        <label v-if="canWrite" class="flex flex-col gap-2 mb-5">
          <span class="text-xs uppercase tracking-wide text-base-content/50">Notes</span>
          <textarea
            v-model="store.resources.Entry[id].value.notes"
            class="textarea textarea-bordered w-full min-h-32 leading-relaxed"
            placeholder="How it went, what you learned, what to try next time…"
          ></textarea>
        </label>
        <div v-else class="mb-5">
          <p class="text-xs uppercase tracking-wide text-base-content/50 mb-2">Notes</p>
          <p v-if="value.notes" class="leading-relaxed whitespace-pre-wrap break-words">{{ value.notes }}</p>
          <p v-else class="text-base-content/50 italic">Nothing written down yet.</p>
        </div>

        <!-- Where it came from, and who wrote it down -->
        <div class="rounded-box border border-base-300 p-4 mb-5">
          <label v-if="canWrite" class="flex flex-col gap-2">
            <span class="text-xs uppercase tracking-wide text-base-content/50">Where it came from</span>
            <input
              v-model="store.resources.Entry[id].value.cameFrom"
              class="input input-bordered input-sm w-full"
              placeholder="A person, a book, a journey…"
            />
          </label>
          <p v-else class="text-sm break-words">
            <span class="text-base-content/50">From </span>{{ value.cameFrom || 'somewhere unrecorded' }}
          </p>
          <p v-if="authorName" class="text-sm text-base-content/60 mt-2 break-words">
            Written down by {{ authorName }}
          </p>
        </div>

        <p v-if="snap?.writeError" class="text-error text-sm mb-3">That last change did not save.</p>

        <div class="modal-action items-center justify-between gap-3 flex-wrap">
          <div class="flex flex-wrap gap-2">
            <button v-if="canWrite" type="button" class="btn btn-ghost btn-sm text-error" @click="remove">
              Put it away
            </button>
            <button v-if="canCopy" type="button" class="btn btn-outline btn-sm" :disabled="copying" @click="copyIntoMine">
              {{ copying ? 'Writing…' : 'Write it into my almanac' }}
            </button>
          </div>
          <button type="button" class="btn btn-primary" @click="emit('close')">Done</button>
        </div>
      </template>
    </div>
  </section>
</template>
