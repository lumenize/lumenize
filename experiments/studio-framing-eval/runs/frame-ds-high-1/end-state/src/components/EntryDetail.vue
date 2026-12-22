<script setup lang="ts">
import { computed, ref } from 'vue';
import { FileImage } from '@lumenize/ui';
import { client, store } from '../nebula';
import WrittenBy from './WrittenBy.vue';
import {
  SEASONS,
  type Stage,
  SEASON_LABEL,
  SEASON_STYLE,
  STAGES,
  STAGE_HINT,
  STAGE_LABEL,
  longDate,
  monthOf,
  nextStage,
  roundName,
} from '../seasons';
import { allRounds, withNewRound, type PastRound } from '../rounds';
import { KIND_WORDS, type Kind } from '../kinds';
import { FEELING_LABEL, type Feeling } from '../feelings';
import { templateBySlug } from '../inspiration';
import FeelingPicker from './FeelingPicker.vue';

const props = defineProps<{ kind: Kind; id: string }>();
const emit = defineEmits<{ close: [] }>();

const words = computed(() => KIND_WORDS[props.kind]);

const snap = computed(() => store.resources[props.kind]?.[props.id]);
const value = computed(() => snap.value?.value);
const style = computed(() => (value.value ? SEASON_STYLE[value.value.season] : SEASON_STYLE.winter));

const error = ref<string>();
const busy = ref(false);
/** What is half-typed into each list's "add a line" box. */
const newLines = ref<Record<number, string>>({});

/** The rounds put to rest. The four kinds each declare their own, so read them as one shape. */
const past = computed<PastRound[]>(() => (value.value?.rounds?.past ?? []) as PastRound[]);

/** The history, gathered into the times round the circle. */
const rounds = computed(() => allRounds(value.value?.history, past.value));

/** The rounds put to rest, with the notes each one held. */
const pastRounds = computed(() =>
  past.value.map((r, i) => ({
    name: roundName(i + 1),
    notes: [
      { label: 'Imagining', text: r.imagining },
      { label: 'Learning', text: r.learning },
      { label: words.value.planLabel, text: (r as Record<string, any>)[words.value.planField] },
      { label: 'Remembering', text: r.remembering },
      { label: 'Reflecting', text: r.reflecting },
    ].filter((n) => typeof n.text === 'string' && n.text.trim() !== ''),
    lists: r.lists ?? [],
  })),
);

/** Begin another round of the same entry, with this round's plan copied in to tweak. */
const confirmingRound = ref(false);

async function beginAnotherRound() {
  const v = value.value;
  if (!v) return;
  busy.value = true;
  error.value = undefined;
  try {
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: props.kind,
        value: withNewRound(v, words.value.planField),
      },
    });
    confirmingRound.value = false;
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function moveTo(stage: Stage) {
  const v = value.value;
  if (!v || v.stage === stage) return;
  busy.value = true;
  error.value = undefined;
  try {
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: props.kind,
        value: { ...v, stage, history: [...v.history, { stage, at: new Date() }] },
      },
    });
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
  }
}

/** The starting point on the Inspiration shelf this began from, if it began there. */
const fromTemplate = computed(() => templateBySlug(value.value?.fromTemplate));

async function setFeelings(next: { feeling?: Feeling; supporting?: Feeling[] }) {
  const v = value.value;
  if (!v) return;
  try {
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: props.kind,
        value: { ...v, feeling: next.feeling, supporting: next.supporting },
      },
    });
  } catch (err) {
    error.value = (err as Error).message;
  }
}

async function setSeason(season: typeof SEASONS[number]) {
  const v = value.value;
  if (!v || v.season === season) return;
  try {
    await client.resources.transaction({
      [props.id]: { op: 'update', typeName: props.kind, value: { ...v, season } },
    });
  } catch (err) {
    error.value = (err as Error).message;
  }
}

async function addPhotos(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  const s = snap.value;
  if (!files.length || !s?.value) return;
  busy.value = true;
  error.value = undefined;
  try {
    const uploaded = await Promise.all(files.map((f) => client.resources.files.upload(f, { nodeId: s.meta.nodeId })));
    const v = s.value;
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: props.kind,
        value: { ...v, photos: [...(v.photos ?? []), ...uploaded] },
      },
    });
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
    input.value = '';
  }
}

async function removePhoto(photoId: string) {
  const v = value.value;
  if (!v) return;
  try {
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: props.kind,
        value: { ...v, photos: (v.photos ?? []).filter((p) => p.id !== photoId) },
      },
    });
  } catch (err) {
    error.value = (err as Error).message;
  }
}

// ——— Preparing's own little lists ———

async function addList() {
  const v = value.value;
  if (!v) return;
  const lists = [...(v.preparing?.lists ?? []), { title: '', items: [] }];
  try {
    await client.resources.transaction({
      [props.id]: { op: 'update', typeName: props.kind, value: { ...v, preparing: { lists } } },
    });
  } catch (err) {
    error.value = (err as Error).message;
  }
}

async function renameList(index: number, title: string) {
  const v = value.value;
  if (!v) return;
  const lists = (v.preparing?.lists ?? []).map((l, i) => (i === index ? { ...l, title } : l));
  try {
    await client.resources.transaction({
      [props.id]: { op: 'update', typeName: props.kind, value: { ...v, preparing: { lists } } },
    });
  } catch (err) {
    error.value = (err as Error).message;
  }
}

async function addLine(index: number, text: string) {
  const v = value.value;
  if (!v || !text.trim()) return;
  const lists = (v.preparing?.lists ?? []).map((l, i) =>
    i === index ? { ...l, items: [...l.items, text.trim()] } : l,
  );
  try {
    await client.resources.transaction({
      [props.id]: { op: 'update', typeName: props.kind, value: { ...v, preparing: { lists } } },
    });
  } catch (err) {
    error.value = (err as Error).message;
  }
}

async function removeLine(index: number, lineIndex: number) {
  const v = value.value;
  if (!v) return;
  const lists = (v.preparing?.lists ?? []).map((l, i) =>
    i === index ? { ...l, items: l.items.filter((_, j) => j !== lineIndex) } : l,
  );
  try {
    await client.resources.transaction({
      [props.id]: { op: 'update', typeName: props.kind, value: { ...v, preparing: { lists } } },
    });
  } catch (err) {
    error.value = (err as Error).message;
  }
}

async function removeList(index: number) {
  const v = value.value;
  if (!v) return;
  const lists = (v.preparing?.lists ?? []).filter((_, i) => i !== index);
  try {
    await client.resources.transaction({
      [props.id]: { op: 'update', typeName: props.kind, value: { ...v, preparing: { lists } } },
    });
  } catch (err) {
    error.value = (err as Error).message;
  }
}

// ——— Letting it go ———

const confirmingDelete = ref(false);

async function remove() {
  busy.value = true;
  try {
    await client.resources.transaction({ [props.id]: { op: 'delete', typeName: props.kind } });
    emit('close');
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div v-if="snap?.readError" role="alert" class="alert alert-warning">
    <span>You cannot see this {{ words.one }}. {{ snap.readError.message }}</span>
  </div>

  <div v-else-if="!value" class="flex flex-col gap-3">
    <div class="skeleton h-8 w-48"></div>
    <div class="skeleton h-24 w-full"></div>
    <div class="skeleton h-40 w-full"></div>
  </div>

  <article v-else class="flex flex-col gap-6">
    <!-- Name and season -->
    <header class="flex flex-col gap-3">
      <input
        v-model="value.title"
        class="input input-ghost w-full px-0 font-display text-2xl font-semibold focus:bg-base-200 focus:px-3"
        aria-label="Name"
      />
      <p class="text-xs text-base-content/50">
        <WrittenBy :written-by="value.writtenBy" />
        <span v-if="value.cameFrom"> · from {{ value.cameFrom }}</span>
        <span v-if="fromTemplate"> · began from “{{ fromTemplate.title }}”</span>
      </p>
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-sm text-base-content/60">Belongs to</span>
        <button
          v-for="s in SEASONS"
          :key="s"
          type="button"
          class="btn btn-xs"
          :class="value.season === s ? SEASON_STYLE[s].chip : 'btn-ghost'"
          @click="setSeason(s)"
        >
          {{ SEASON_LABEL[s] }}
        </button>
      </div>
      <p v-if="value.feeling" class="text-xs text-base-content/50">
        Feels {{ FEELING_LABEL[value.feeling].toLowerCase() }}<span v-for="s in value.supporting ?? []" :key="s">, {{ FEELING_LABEL[s].toLowerCase() }}</span>
      </p>
      <FeelingPicker
        :feeling="value.feeling"
        :supporting="value.supporting"
        @change="setFeelings"
      />
    </header>

    <!-- Where it is in the cycle -->
    <section class="rounded-box border border-base-300 p-4" :class="style.wash">
      <p class="text-sm text-base-content/60">Where it is now</p>
      <p class="font-display text-xl">{{ STAGE_LABEL[value.stage] }}</p>
      <p class="mt-1 text-sm text-base-content/70">
        {{ value.stage === 'preparing' ? words.preparingHint : STAGE_HINT[value.stage] }}
      </p>

      <div class="mt-4 flex flex-col gap-2">
        <div class="flex flex-wrap gap-2">
          <button
            v-for="s in STAGES"
            :key="s"
            type="button"
            class="btn btn-sm"
            :class="value.stage === s ? style.chip : 'btn-outline border-base-300'"
            :disabled="busy"
            @click="moveTo(s)"
          >
            {{ STAGE_LABEL[s] }}
          </button>
        </div>
        <button type="button" class="btn btn-sm btn-ghost self-start" :disabled="busy" @click="moveTo(nextStage(value.stage))">
          Move on to {{ STAGE_LABEL[nextStage(value.stage)] }} →
        </button>
      </div>
    </section>

    <!-- Photos, welcome at every stage -->
    <section class="flex flex-col gap-3">
      <h3 class="font-display text-lg">Photos</h3>
      <div v-if="(value.photos?.length ?? 0) > 0" class="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div v-for="photo in value.photos" :key="photo.id" class="flex flex-col gap-1">
          <FileImage
            :resource="id"
            :valid-from="snap!.meta.validFrom"
            :file="photo"
            :alt="photo.name"
            class="h-32 w-full rounded-box object-cover"
          />
          <button type="button" class="btn btn-ghost btn-xs self-start" @click="removePhoto(photo.id)">
            Remove
          </button>
        </div>
      </div>
      <p v-else class="text-sm text-base-content/60">None yet — and none needed.</p>
      <input type="file" accept="image/*" multiple class="file-input file-input-bordered w-full" @change="addPhotos" />
    </section>

    <!-- The notebook pages, one per stage -->
    <section class="flex flex-col gap-2">
      <h3 class="font-display text-lg">Imagining</h3>
      <textarea
        v-model="value.imagining"
        class="textarea textarea-bordered w-full"
        rows="3"
        :placeholder="words.imaginingPlaceholder"
      ></textarea>
    </section>

    <section class="flex flex-col gap-2">
      <h3 class="font-display text-lg">Learning</h3>
      <textarea
        v-model="value.learning"
        class="textarea textarea-bordered w-full"
        rows="3"
        :placeholder="words.learningPlaceholder"
      ></textarea>
      <label class="text-sm text-base-content/60" for="came-from">Where it came from</label>
      <input
        id="came-from"
        v-model="value.cameFrom"
        class="input input-bordered w-full"
        :placeholder="words.cameFromPlaceholder"
      />
    </section>

    <section class="flex flex-col gap-3">
      <h3 class="font-display text-lg">Preparing</h3>
      <label class="text-sm text-base-content/60" for="plan-text">{{ words.planLabel }}</label>
      <textarea
        id="plan-text"
        v-model="value[words.planField]"
        class="textarea textarea-bordered w-full"
        rows="5"
        :placeholder="words.planPlaceholder"
      ></textarea>

      <div class="flex flex-col gap-3">
        <div
          v-for="(list, index) in value.preparing?.lists ?? []"
          :key="index"
          class="rounded-box border border-base-300 bg-base-200/50 p-3"
        >
          <div class="flex items-center gap-2">
            <input
              :value="list.title"
              class="input input-sm input-ghost flex-1 min-w-0 font-display"
              :placeholder="words.listPlaceholder"
              @change="renameList(index, ($event.target as HTMLInputElement).value)"
            />
            <button type="button" class="btn btn-ghost btn-xs" @click="removeList(index)">Remove list</button>
          </div>
          <ul class="mt-2 flex flex-col gap-1">
            <li v-for="(line, lineIndex) in list.items" :key="lineIndex" class="flex items-start gap-2">
              <span class="flex-1 min-w-0 break-words text-sm">{{ line }}</span>
              <button type="button" class="btn btn-ghost btn-xs" @click="removeLine(index, lineIndex)">×</button>
            </li>
          </ul>
          <form class="mt-2 flex gap-2" @submit.prevent="addLine(index, newLines[index] ?? ''); newLines[index] = ''">
            <input v-model="newLines[index]" class="input input-sm input-bordered flex-1 min-w-0" placeholder="Add a line…" />
            <button type="submit" class="btn btn-sm">Add</button>
          </form>
        </div>
        <button type="button" class="btn btn-sm btn-outline self-start" @click="addList">Add a list</button>
      </div>
    </section>

    <section class="flex flex-col gap-2">
      <h3 class="font-display text-lg">Remembering</h3>
      <textarea
        v-model="value.remembering"
        class="textarea textarea-bordered w-full"
        rows="3"
        :placeholder="words.rememberingPlaceholder"
      ></textarea>
    </section>

    <section class="flex flex-col gap-2">
      <h3 class="font-display text-lg">Reflecting</h3>
      <textarea
        v-model="value.reflecting"
        class="textarea textarea-bordered w-full"
        rows="3"
        :placeholder="words.reflectingPlaceholder"
      ></textarea>
    </section>

    <!-- How it has come round -->
    <section class="flex flex-col gap-3">
      <h3 class="font-display text-lg">How it has come round</h3>
      <p v-if="rounds.length === 0" class="text-sm text-base-content/60">Nothing written yet.</p>
      <div v-for="round in rounds" :key="round.name" class="rounded-box border border-base-300 p-3">
        <p class="text-sm text-base-content/60">
          {{ round.name }}<span v-if="round.current"> · going on now</span>
        </p>
        <ol class="mt-2 flex flex-col gap-1">
          <li v-for="(move, i) in round.moves" :key="i" class="flex flex-wrap items-baseline gap-2 text-sm">
            <span class="badge badge-sm" :class="style.chip">{{ STAGE_LABEL[move.stage] }}</span>
            <span class="text-base-content/70">{{ monthOf(move.at) }} — {{ longDate(move.at) }}</span>
          </li>
        </ol>

        <!-- A round put to rest keeps its notes and its lists, to look back on -->
        <template v-for="past in pastRounds" :key="past.name">
          <div v-if="past.name === round.name" class="mt-3 flex flex-col gap-2 border-t border-base-300 pt-3">
            <p v-for="note in past.notes" :key="note.label" class="text-sm">
              <span class="text-base-content/50">{{ note.label }}</span>
              <span class="mt-0.5 block whitespace-pre-line break-words text-base-content/80">{{ note.text }}</span>
            </p>
            <div v-for="list in past.lists" :key="list.title" class="text-sm">
              <span class="text-base-content/50">{{ list.title || 'A list' }}</span>
              <ul class="mt-0.5 flex flex-col gap-0.5">
                <li v-for="(line, i) in list.items" :key="i" class="break-words text-base-content/80">· {{ line }}</li>
              </ul>
            </div>
          </div>
        </template>
      </div>

      <!-- Beginning another round: last round's plan comes with you -->
      <div class="flex flex-col gap-2 rounded-box border border-dashed border-base-300 p-3">
        <p class="text-sm text-base-content/60">
          When it comes round again, begin another round. This round's notes and its little lists come with you to
          change, and this round stays here to look back on.
        </p>
        <button
          v-if="!confirmingRound"
          type="button"
          class="btn btn-sm btn-outline self-start"
          :disabled="busy"
          @click="confirmingRound = true"
        >
          Begin another round
        </button>
        <div v-else class="flex flex-wrap items-center gap-2">
          <span class="text-sm text-base-content/70">Begin another round, back at imagining?</span>
          <button type="button" class="btn btn-primary btn-sm" :disabled="busy" @click="beginAnotherRound">
            Yes, begin again
          </button>
          <button type="button" class="btn btn-ghost btn-sm" @click="confirmingRound = false">Not yet</button>
        </div>
      </div>
    </section>

    <p v-if="error" role="alert" class="text-sm text-error">{{ error }}</p>

    <!-- Letting it go -->
    <footer class="flex flex-wrap items-center gap-2 border-t border-base-300 pt-4">
      <button v-if="!confirmingDelete" type="button" class="btn btn-ghost btn-sm" @click="confirmingDelete = true">
        {{ words.letGo }}
      </button>
      <template v-else>
        <span class="text-sm text-base-content/70">Let it go for good?</span>
        <button type="button" class="btn btn-error btn-sm" :disabled="busy" @click="remove">Yes, let it go</button>
        <button type="button" class="btn btn-ghost btn-sm" @click="confirmingDelete = false">Keep it</button>
      </template>
    </footer>
  </article>
</template>
