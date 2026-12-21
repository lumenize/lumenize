<script setup lang="ts">
import { computed, ref } from 'vue';
import { client, store } from '../nebula';
import { STAGES, STAGE_LABEL, KINDS, KIND_LABEL, SEASONS, SEASON_LABEL } from '../words';
import type { Stage } from '../words';
import { plain } from '../plain';
import PhotoInvite from './PhotoInvite.vue';

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ close: [] }>();

const snap = computed(() => store.resources.Entry[props.id]);
const entry = computed(() => snap.value?.value);
const busy = ref(false);
const error = ref<string>();

/** A date as words. Returns '' for anything unusable, and never throws. */
function when(value: unknown): string {
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}

/** Move the entry to another stage, and write the step down in its trail. */
async function moveTo(stage: Stage) {
  const current = store.resources.Entry[props.id]?.value;
  if (!current || current.stage === stage) return;
  busy.value = true;
  error.value = undefined;
  try {
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: 'Entry',
        value: {
          ...plain(current),
          stage,
          trail: [...plain(current.trail ?? []), { stage, at: new Date() }],
        },
      },
    });
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
  }
}

/* ---- Learn: a little kitchen diary, one dated note each time you try it ---- */
const newNote = ref('');

function addNote() {
  const current = store.resources.Entry[props.id]?.value;
  const text = newNote.value.trim();
  if (!current || !text) return;
  store.resources.Entry[props.id].value.learnings = [
    ...plain(current.learnings ?? []),
    { at: new Date(), text },
  ];
  newNote.value = '';
}

function removeNote(i: number) {
  const current = store.resources.Entry[props.id]?.value;
  if (!current) return;
  store.resources.Entry[props.id].value.learnings = plain(current.learnings ?? []).filter(
    (_: unknown, j: number) => j !== i,
  );
}

async function remove() {
  busy.value = true;
  error.value = undefined;
  try {
    await client.resources.transaction({
      [props.id]: { op: 'delete', typeName: 'Entry' },
    });
    emit('close');
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="modal-box max-w-xl">
    <div v-if="snap?.readError" role="alert" class="alert alert-warning">
      {{ snap.readError.message }}
    </div>

    <div v-else-if="snap === null" class="text-center py-6">
      <p class="font-display text-lg">This entry isn't here any more.</p>
      <form method="dialog" class="modal-action justify-center">
        <button class="btn">Close</button>
      </form>
    </div>

    <div v-else-if="!entry" class="flex flex-col gap-3">
      <div class="skeleton h-8 w-2/3"></div>
      <div class="skeleton h-24"></div>
    </div>

    <template v-else>
      <div class="flex flex-col gap-4">
        <div class="flex flex-col gap-1">
          <span class="text-xs uppercase tracking-wider text-base-content/50">
            {{ KIND_LABEL[entry.kind] ?? '' }} · {{ SEASON_LABEL[entry.season] ?? '' }}
          </span>
          <input
            v-model="store.resources.Entry[id].value.title"
            class="input input-lg font-display w-full"
            aria-label="Title"
          />
        </div>

        <div class="flex flex-col sm:flex-row gap-3">
          <label class="form-control flex-1 min-w-0">
            <span class="label-text text-base-content/60 text-sm mb-1">What kind of thing is it?</span>
            <select v-model="store.resources.Entry[id].value.kind" class="select w-full">
              <option v-for="k in KINDS" :key="k" :value="k">{{ KIND_LABEL[k] }}</option>
            </select>
          </label>
          <label class="form-control flex-1 min-w-0">
            <span class="label-text text-base-content/60 text-sm mb-1">Which season does it belong to?</span>
            <select v-model="store.resources.Entry[id].value.season" class="select w-full">
              <option v-for="s in SEASONS" :key="s" :value="s">{{ SEASON_LABEL[s] }}</option>
            </select>
          </label>
        </div>

        <div class="flex flex-col gap-1">
          <span class="text-base-content/60 text-sm">Notes</span>
          <textarea
            v-model="store.resources.Entry[id].value.notes"
            class="textarea textarea-bordered w-full min-h-28"
            placeholder="Anything you want to remember about it…"
          ></textarea>
        </div>

        <div class="divider my-1"></div>

        <!-- A photo is an invitation on any entry, whatever stage it rests in. -->
        <PhotoInvite type-name="Entry" :id="id" />

        <!-- Recipe comes first: the cycle's own fields belong to a recipe alone, for now. -->
        <template v-if="entry.kind === 'recipe'">
        <div class="divider my-1"></div>

        <!-- Imagine: the spark -->
        <div class="flex flex-col gap-3">
          <div>
            <h4 class="font-display text-lg text-primary">Imagine</h4>
            <p class="text-sm text-base-content/50">The spark — written before you know anything.</p>
          </div>
          <label class="form-control">
            <span class="label-text text-base-content/60 text-sm mb-1">What caught your eye</span>
            <textarea
              v-model="store.resources.Entry[id].value.spark"
              class="textarea textarea-bordered w-full min-h-20"
              placeholder="A friend's table, a market stall, a page in a book…"
            ></textarea>
          </label>
          <label class="form-control">
            <span class="label-text text-base-content/60 text-sm mb-1">Where you first met it</span>
            <input
              v-model="store.resources.Entry[id].value.whereMet"
              class="input w-full"
              placeholder="A friend's kitchen, a market, a book"
            />
          </label>
        </div>

        <div class="divider my-1"></div>

        <!-- Learn: a little kitchen diary -->
        <div class="flex flex-col gap-3">
          <div>
            <h4 class="font-display text-lg text-primary">Learn</h4>
            <p class="text-sm text-base-content/50">A little kitchen diary — one dated note each time you try it.</p>
          </div>
          <ul v-if="(entry.learnings?.length ?? 0) > 0" class="flex flex-col gap-2">
            <li
              v-for="(note, i) in entry.learnings ?? []"
              :key="i"
              class="bg-base-200 rounded-box px-3 py-2 flex flex-col gap-1"
            >
              <div class="flex items-start justify-between gap-2">
                <span v-if="when(note.at)" class="text-xs text-base-content/50">{{ when(note.at) }}</span>
                <button type="button" class="btn btn-ghost btn-xs" @click="removeNote(i)">Remove</button>
              </div>
              <textarea
                v-model="store.resources.Entry[id].value.learnings[i].text"
                class="textarea textarea-bordered w-full min-h-16"
                aria-label="What you found out"
              ></textarea>
            </li>
          </ul>
          <p v-else class="text-sm text-base-content/50">Nothing written down yet.</p>
          <div class="flex flex-wrap gap-2">
            <input
              v-model="newNote"
              class="input flex-1 min-w-0"
              placeholder="What you tried, who you learned it from, what went wrong…"
              @keydown.enter.prevent="addNote"
            />
            <button type="button" class="btn" :disabled="!newNote.trim()" @click="addNote">Add a note</button>
          </div>
        </div>

        <div class="divider my-1"></div>

        <!-- Reflect: what it has become -->
        <div class="flex flex-col gap-3">
          <div>
            <h4 class="font-display text-lg text-primary">Reflect</h4>
            <p class="text-sm text-base-content/50">Looking back, after it's been made a few times.</p>
          </div>
          <label class="form-control">
            <span class="label-text text-base-content/60 text-sm mb-1">What it has become in your kitchen</span>
            <textarea
              v-model="store.resources.Entry[id].value.reflection"
              class="textarea textarea-bordered w-full min-h-20"
              placeholder="Whether it's a habit now, how it has changed…"
            ></textarea>
          </label>
          <div class="flex flex-col sm:flex-row gap-3">
            <label class="form-control flex-1 min-w-0">
              <span class="label-text text-base-content/60 text-sm mb-1">What I'd keep</span>
              <input v-model="store.resources.Entry[id].value.keep" class="input w-full" />
            </label>
            <label class="form-control flex-1 min-w-0">
              <span class="label-text text-base-content/60 text-sm mb-1">What I'd let go</span>
              <input v-model="store.resources.Entry[id].value.letGo" class="input w-full" />
            </label>
          </div>
        </div>
        </template>

        <div class="divider my-1"></div>

        <div>
          <p class="text-base-content/60 text-sm mb-2">Where it rests in the cycle</p>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="s in STAGES"
              :key="s"
              type="button"
              class="btn btn-sm"
              :class="entry.stage === s ? 'btn-primary' : 'btn-ghost'"
              :disabled="busy"
              @click="moveTo(s)"
            >
              {{ STAGE_LABEL[s] }}
            </button>
          </div>
          <p class="text-sm text-base-content/50 mt-2">
            Moving it writes the day down in its trail. It can come back round again whenever it likes.
          </p>
        </div>

        <div v-if="(entry.trail?.length ?? 0) > 0">
          <p class="text-base-content/60 text-sm mb-2">Its trail</p>
          <ol class="border-l border-base-300 pl-4 flex flex-col gap-2">
            <li v-for="(step, i) in entry.trail" :key="i" class="text-sm">
              <span class="text-base-content/80">{{ STAGE_LABEL[step.stage] ?? step.stage }}</span>
              <span v-if="when(step.at)" class="text-base-content/50"> · {{ when(step.at) }}</span>
              <span v-if="step.note" class="block text-base-content/60">{{ step.note }}</span>
            </li>
          </ol>
        </div>

        <p v-if="error" role="alert" class="text-error text-sm">{{ error }}</p>

        <div class="modal-action flex-wrap">
          <button type="button" class="btn btn-ghost text-error" :disabled="busy" @click="remove">
            Remove
          </button>
          <form method="dialog">
            <button class="btn">Close</button>
          </form>
        </div>
      </div>
    </template>
  </div>
</template>
