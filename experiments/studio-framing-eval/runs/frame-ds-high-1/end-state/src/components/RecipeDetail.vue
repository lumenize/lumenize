<script setup lang="ts">
import { computed, ref } from 'vue';
import { FileImage } from '@lumenize/ui';
import { client, store } from '../nebula';
import WrittenBy from './WrittenBy.vue';
import {
  SEASONS,
  type Move,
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

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ close: [] }>();

const snap = computed(() => store.resources.Recipe[props.id]);
const value = computed(() => snap.value?.value);
const style = computed(() => (value.value ? SEASON_STYLE[value.value.season] : SEASON_STYLE.winter));

const error = ref<string>();
const busy = ref(false);
/** What is half-typed into each list's "add a line" box. */
const newLines = ref<Record<number, string>>({});

/** The history, gathered into the times round the circle. */
const rounds = computed(() => {
  const out: { name: string; moves: Move[] }[] = [];
  for (const move of value.value?.history ?? []) {
    const last = out[out.length - 1];
    if (!last || (move.stage === 'imagining' && last.moves.length > 0)) {
      out.push({ name: roundName(out.length + 1), moves: [move] });
    } else {
      last.moves.push(move);
    }
  }
  return out;
});

async function moveTo(stage: Stage) {
  const v = value.value;
  if (!v || v.stage === stage) return;
  busy.value = true;
  error.value = undefined;
  try {
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: 'Recipe',
        value: { ...v, stage, history: [...v.history, { stage, at: new Date() }] },
      },
    });
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function setSeason(season: typeof SEASONS[number]) {
  const v = value.value;
  if (!v || v.season === season) return;
  try {
    await client.resources.transaction({
      [props.id]: { op: 'update', typeName: 'Recipe', value: { ...v, season } },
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
        typeName: 'Recipe',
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
        typeName: 'Recipe',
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
      [props.id]: { op: 'update', typeName: 'Recipe', value: { ...v, preparing: { lists } } },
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
      [props.id]: { op: 'update', typeName: 'Recipe', value: { ...v, preparing: { lists } } },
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
      [props.id]: { op: 'update', typeName: 'Recipe', value: { ...v, preparing: { lists } } },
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
      [props.id]: { op: 'update', typeName: 'Recipe', value: { ...v, preparing: { lists } } },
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
      [props.id]: { op: 'update', typeName: 'Recipe', value: { ...v, preparing: { lists } } },
    });
  } catch (err) {
    error.value = (err as Error).message;
  }
}

// ——— Letting a recipe go ———

const confirmingDelete = ref(false);

async function remove() {
  busy.value = true;
  try {
    await client.resources.transaction({ [props.id]: { op: 'delete', typeName: 'Recipe' } });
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
    <span>You cannot see this recipe. {{ snap.readError.message }}</span>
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
    </header>

    <!-- Where it is in the cycle -->
    <section class="rounded-box border border-base-300 p-4" :class="style.wash">
      <p class="text-sm text-base-content/60">Where it is now</p>
      <p class="font-display text-xl">{{ STAGE_LABEL[value.stage] }}</p>
      <p class="mt-1 text-sm text-base-content/70">{{ STAGE_HINT[value.stage] }}</p>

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
        placeholder="A few words…"
      ></textarea>
    </section>

    <section class="flex flex-col gap-2">
      <h3 class="font-display text-lg">Learning</h3>
      <textarea
        v-model="value.learning"
        class="textarea textarea-bordered w-full"
        rows="3"
        placeholder="What you want to try…"
      ></textarea>
      <label class="text-sm text-base-content/60" for="came-from">Where it came from</label>
      <input
        id="came-from"
        v-model="value.cameFrom"
        class="input input-bordered w-full"
        placeholder="Grandma's notebook, a friend, a book…"
      />
    </section>

    <section class="flex flex-col gap-3">
      <h3 class="font-display text-lg">Preparing</h3>
      <label class="text-sm text-base-content/60" for="recipe-text">The recipe itself</label>
      <textarea
        id="recipe-text"
        v-model="value.recipe"
        class="textarea textarea-bordered w-full"
        rows="5"
        placeholder="What goes in, and what to do…"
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
              placeholder="Shopping, who to invite, the table…"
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
        placeholder="What happened, and what you would do differently…"
      ></textarea>
    </section>

    <section class="flex flex-col gap-2">
      <h3 class="font-display text-lg">Reflecting</h3>
      <textarea
        v-model="value.reflecting"
        class="textarea textarea-bordered w-full"
        rows="3"
        placeholder="A season later — what it meant…"
      ></textarea>
    </section>

    <!-- How it has come round -->
    <section class="flex flex-col gap-3">
      <h3 class="font-display text-lg">How it has come round</h3>
      <p v-if="rounds.length === 0" class="text-sm text-base-content/60">Nothing written yet.</p>
      <div v-for="round in rounds" :key="round.name" class="rounded-box border border-base-300 p-3">
        <p class="text-sm text-base-content/60">{{ round.name }}</p>
        <ol class="mt-2 flex flex-col gap-1">
          <li v-for="(move, i) in round.moves" :key="i" class="flex flex-wrap items-baseline gap-2 text-sm">
            <span class="badge badge-sm" :class="style.chip">{{ STAGE_LABEL[move.stage] }}</span>
            <span class="text-base-content/70">{{ monthOf(move.at) }} — {{ longDate(move.at) }}</span>
          </li>
        </ol>
      </div>
    </section>

    <p v-if="error" role="alert" class="text-sm text-error">{{ error }}</p>

    <!-- Letting it go -->
    <footer class="flex flex-wrap items-center gap-2 border-t border-base-300 pt-4">
      <button v-if="!confirmingDelete" type="button" class="btn btn-ghost btn-sm" @click="confirmingDelete = true">
        Let this recipe go
      </button>
      <template v-else>
        <span class="text-sm text-base-content/70">Let it go for good?</span>
        <button type="button" class="btn btn-error btn-sm" :disabled="busy" @click="remove">Yes, let it go</button>
        <button type="button" class="btn btn-ghost btn-sm" @click="confirmingDelete = false">Keep it</button>
      </template>
    </footer>
  </article>
</template>
