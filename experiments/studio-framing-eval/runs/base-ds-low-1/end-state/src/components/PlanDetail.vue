<script setup lang="ts">
import { computed, ref } from 'vue';
import { FileImage, Modal } from '@lumenize/ui';
import { client, store } from '../nebula';
import {
  PLAN_INVITATION, SEASONS, SEASON_LABEL, SEASON_THEME, STAGE_LABEL, momentLabel, seasonOf, yearChoices,
} from '../almanac';
import type { Season, Stage } from '../almanac';
import StageRing from './StageRing.vue';

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ close: []; open: [id: string]; openPlan: [id: string] }>();

const snap = computed(() => store.resources.Plan[props.id]);
const plan = computed(() => snap.value?.value);
const readError = computed(() => snap.value?.readError);
const validFrom = computed(() => snap.value?.meta.validFrom ?? '');
const nodeId = computed(() => snap.value?.meta.nodeId);
const theme = computed(() => SEASON_THEME[plan.value?.season ?? 'spring']);
const years = yearChoices(new Date().getFullYear());

const noteSeason = ref<Season>(seasonOf(new Date()));
const noteYear = ref(new Date().getFullYear());
const noteText = ref('');
const confirmingDelete = ref(false);
const busy = ref(false);
const uploading = ref(false);
const pickingRecipes = ref(false);

/** This person's own recipes, to point the plan at. Read at the plan's own almanac node. */
const myEntries = computed(() =>
  nodeId.value ? store.queryCurrent({ typeName: 'Entry', nodeId: nodeId.value }) : null,
);
const myRecipes = computed(() => {
  const ids = myEntries.value?.ids ?? [];
  return ids
    .filter((eid) => store.resources.Entry[eid]?.value?.kind === 'recipe')
    .map((eid) => ({ id: eid, title: store.resources.Entry[eid]?.value?.title ?? '' }))
    .sort((a, b) => a.title.localeCompare(b.title));
});
const pointedAt = computed(() => plan.value?.recipes ?? []);

/** The plan this one was copied from, read by id so the old one stays one press away. */
const source = computed(() => {
  const sid = plan.value?.cameFromPlan;
  return sid ? store.resources.Plan[sid]?.value : undefined;
});

const seasonNotes = computed(() => {
  const list = plan.value?.seasonNotes ?? [];
  return [...list].sort((a, b) => (b.year - a.year) || (SEASONS.indexOf(b.season) - SEASONS.indexOf(a.season)));
});

const history = computed(() => {
  const list = plan.value?.stageHistory ?? [];
  return [...list].sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''));
});

async function moveTo(stage: Stage) {
  const value = plan.value;
  if (!value || value.stage === stage) return;
  const next = [...(value.stageHistory ?? []), { stage, at: new Date().toISOString() }];
  try {
    await client.resources.transaction({
      [props.id]: { op: 'update', typeName: 'Plan', value: { ...value, stage, stageHistory: next } },
    });
  } catch {
    store.lmz.toasts.push({ message: 'Could not move that plan just now.', color: 'error' });
  }
}

async function addPhotos(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  const value = plan.value;
  if (files.length === 0 || !value) return;
  uploading.value = true;
  try {
    if (!nodeId.value) throw new Error('no node');
    const uploaded = await Promise.all(files.map((file) => client.resources.files.upload(file, { nodeId: nodeId.value! })));
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: 'Plan',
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
  const value = plan.value;
  if (!value) return;
  try {
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: 'Plan',
        value: { ...value, photos: (value.photos ?? []).filter((_, i) => i !== index) },
      },
    });
  } catch {
    store.lmz.toasts.push({ message: 'Could not remove that photo just now.', color: 'error' });
  }
}

// ---- the recipes it points at ----
async function pointAt(recipeId: string) {
  const value = plan.value;
  if (!value || pointedAt.value.includes(recipeId)) return;
  try {
    await client.resources.transaction({
      [props.id]: { op: 'update', typeName: 'Plan', value: { ...value, recipes: [...pointedAt.value, recipeId] } },
    });
  } catch {
    store.lmz.toasts.push({ message: 'Could not add that recipe just now.', color: 'error' });
  }
}

async function unpoint(recipeId: string) {
  const value = plan.value;
  if (!value) return;
  try {
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: 'Plan',
        value: { ...value, recipes: pointedAt.value.filter((r) => r !== recipeId) },
      },
    });
  } catch {
    store.lmz.toasts.push({ message: 'Could not remove that recipe just now.', color: 'error' });
  }
}

// ---- its own lists ----
async function addList() {
  const value = plan.value;
  if (!value) return;
  try {
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: 'Plan',
        value: { ...value, lists: [...(value.lists ?? []), { name: '', lines: [] }] },
      },
    });
  } catch {
    store.lmz.toasts.push({ message: 'Could not add that list just now.', color: 'error' });
  }
}

async function removeList(index: number) {
  const value = plan.value;
  if (!value) return;
  try {
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: 'Plan',
        value: { ...value, lists: (value.lists ?? []).filter((_, i) => i !== index) },
      },
    });
  } catch {
    store.lmz.toasts.push({ message: 'Could not remove that list just now.', color: 'error' });
  }
}

async function addLine(listIndex: number) {
  const value = plan.value;
  if (!value) return;
  const lists = [...(value.lists ?? [])];
  const list = lists[listIndex];
  if (!list) return;
  lists[listIndex] = { ...list, lines: [...(list.lines ?? []), ''] };
  try {
    await client.resources.transaction({
      [props.id]: { op: 'update', typeName: 'Plan', value: { ...value, lists } },
    });
  } catch {
    store.lmz.toasts.push({ message: 'Could not add that line just now.', color: 'error' });
  }
}

async function removeLine(listIndex: number, lineIndex: number) {
  const value = plan.value;
  if (!value) return;
  const lists = [...(value.lists ?? [])];
  const list = lists[listIndex];
  if (!list) return;
  lists[listIndex] = { ...list, lines: (list.lines ?? []).filter((_, i) => i !== lineIndex) };
  try {
    await client.resources.transaction({
      [props.id]: { op: 'update', typeName: 'Plan', value: { ...value, lists } },
    });
  } catch {
    store.lmz.toasts.push({ message: 'Could not remove that line just now.', color: 'error' });
  }
}

async function addSeasonNote() {
  const text = noteText.value.trim();
  if (!text || !plan.value) return;
  busy.value = true;
  try {
    const next = [...(plan.value.seasonNotes ?? []), { season: noteSeason.value, year: noteYear.value, text }];
    await client.resources.transaction({
      [props.id]: { op: 'update', typeName: 'Plan', value: { ...plan.value, seasonNotes: next } },
    });
    noteText.value = '';
  } catch {
    store.lmz.toasts.push({ message: 'Could not add that note just now.', color: 'error' });
  } finally {
    busy.value = false;
  }
}

async function removeNote(index: number) {
  if (!plan.value) return;
  const next = (plan.value.seasonNotes ?? []).filter((_, i) => i !== index);
  try {
    await client.resources.transaction({
      [props.id]: { op: 'update', typeName: 'Plan', value: { ...plan.value, seasonNotes: next } },
    });
  } catch {
    store.lmz.toasts.push({ message: 'Could not remove that note just now.', color: 'error' });
  }
}

/**
 * Next year's plan, from this one. The recipes and the lists come across, the stage goes
 * back to Imagining, and the old plan is left exactly as it is — in Remembering, with its
 * photos and its notes. The new plan remembers which plan it came from.
 */
async function copyForNextYear() {
  const value = plan.value;
  if (!value || !nodeId.value) return;
  busy.value = true;
  const newId = crypto.randomUUID();
  try {
    await client.resources.transaction({
      [newId]: {
        op: 'create',
        typeName: 'Plan',
        nodeId: nodeId.value,
        value: {
          title: value.title,
          stage: 'imagining',
          season: value.season,
          year: value.year + 1,
          recipes: [...(value.recipes ?? [])],
          lists: (value.lists ?? []).map((l) => ({ name: l.name, lines: [...(l.lines ?? [])] })),
          stageHistory: [{ stage: 'imagining', at: new Date().toISOString() }],
          cameFromPlan: props.id,
        },
      },
    });
    emit('openPlan', newId);
  } catch {
    store.lmz.toasts.push({ message: 'Could not copy that plan just now.', color: 'error' });
  } finally {
    busy.value = false;
  }
}

async function removePlan() {
  busy.value = true;
  try {
    await client.resources.transaction({ [props.id]: { op: 'delete', typeName: 'Plan' } });
    emit('close');
  } catch {
    store.lmz.toasts.push({ message: 'Could not remove that plan just now.', color: 'error' });
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Modal @close="emit('close')">
    <div
      class="modal-box max-w-2xl max-h-[90vh] overflow-y-auto border"
      :class="plan ? theme.panel : 'bg-base-100 border-base-300'"
    >
      <div v-if="readError" role="alert" class="alert alert-warning">
        <span>You cannot see this plan.</span>
      </div>

      <div v-else-if="!plan" class="flex flex-col gap-3">
        <div class="skeleton h-8 w-2/3"></div>
        <div class="skeleton h-24 w-full"></div>
      </div>

      <template v-else>
        <div class="flex items-start justify-between gap-3">
          <input
            v-model="plan.title"
            class="input input-ghost font-display text-2xl px-0 focus:bg-base-200 w-full min-w-0"
            aria-label="Title"
          />
          <button class="btn btn-ghost btn-sm shrink-0" @click="emit('close')">Close</button>
        </div>

        <p class="text-sm text-base-content/60 mt-1">{{ PLAN_INVITATION[plan.stage] }}</p>

        <!-- Where it came from: the plan this one was copied from, one press away. -->
        <p v-if="plan.cameFromPlan" class="text-sm text-base-content/60 mt-2">
          <template v-if="source">
            Grown from
            <button class="link link-hover font-display" @click="emit('openPlan', plan.cameFromPlan)">
              {{ source.title }}, {{ SEASON_LABEL[source.season] }} {{ source.year }}
            </button>
          </template>
          <template v-else>Grown from an earlier plan.</template>
        </p>

        <!-- Photos: always invited, never required. -->
        <div class="mt-4 flex flex-col gap-3">
          <div v-if="(plan.photos ?? []).length > 0" class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <figure v-for="(photo, i) in plan.photos ?? []" :key="photo.id" class="flex flex-col gap-1">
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

        <!-- The cycle, as a ring. -->
        <div class="mt-4">
          <p class="text-xs uppercase tracking-wide text-base-content/50 mb-2">Where it is</p>
          <div class="mx-auto w-full max-w-[15rem]">
            <StageRing compact :selected="plan.stage" @pick="moveTo">
              <span class="font-display text-sm leading-tight">{{ STAGE_LABEL[plan.stage] }}</span>
            </StageRing>
          </div>

          <ul v-if="history.length > 0" class="mt-3 flex flex-col gap-1">
            <li
              v-for="(h, i) in history"
              :key="`${h.at}-${i}`"
              class="flex items-center gap-2 text-sm text-base-content/60"
            >
              <span class="inline-block h-1.5 w-1.5 rounded-full shrink-0" :class="SEASON_THEME[plan.season].rule"></span>
              <span>
                {{ i === history.length - 1 ? 'Started at' : 'Came to' }} {{ STAGE_LABEL[h.stage] }}
                <template v-if="momentLabel(h.at)"> in {{ momentLabel(h.at) }}</template>
              </span>
            </li>
          </ul>
        </div>

        <div class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label class="form-control w-full">
            <span class="label-text text-sm">Season</span>
            <select v-model="plan.season" class="select select-bordered select-sm w-full">
              <option v-for="s in SEASONS" :key="s" :value="s">{{ SEASON_LABEL[s] }}</option>
            </select>
          </label>
          <label class="form-control w-full">
            <span class="label-text text-sm">Year</span>
            <select v-model.number="plan.year" class="select select-bordered select-sm w-full">
              <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
            </select>
          </label>
        </div>

        <label class="form-control w-full mt-4">
          <span class="label-text text-sm">Notes</span>
          <textarea
            v-model="plan.notes"
            class="textarea textarea-bordered w-full min-h-24"
            placeholder="The plan, in your own words."
          ></textarea>
        </label>

        <!-- The recipes it points at. -->
        <div class="divider my-6"></div>
        <h4 class="font-display text-lg">The recipes it needs</h4>

        <ul v-if="pointedAt.length > 0" class="mt-3 flex flex-col gap-2">
          <li v-for="rid in pointedAt" :key="rid" class="flex items-center justify-between gap-2">
            <button
              v-if="store.resources.Entry[rid]?.value"
              class="link link-hover font-display text-left break-words min-w-0"
              @click="emit('open', rid)"
            >
              {{ store.resources.Entry[rid].value.title }}
            </button>
            <span v-else class="text-sm text-base-content/50">A recipe you cannot see.</span>
            <button class="btn btn-ghost btn-xs shrink-0 text-base-content/50" @click="unpoint(rid)">
              Not this one
            </button>
          </li>
        </ul>
        <p v-else class="text-sm text-base-content/60 mt-2">No recipes pointed at yet.</p>

        <div class="mt-3">
          <button v-if="!pickingRecipes" class="btn btn-ghost btn-sm" @click="pickingRecipes = true">
            Point at a recipe
          </button>
          <div v-else class="rounded-box border border-base-300 bg-base-100/70 p-3 flex flex-col gap-2">
            <ul v-if="myRecipes.length > 0" class="flex flex-col gap-1">
              <li v-for="r in myRecipes" :key="r.id">
                <button
                  class="btn btn-ghost btn-sm w-full justify-start"
                  :disabled="pointedAt.includes(r.id)"
                  @click="pointAt(r.id)"
                >
                  {{ r.title }}
                </button>
              </li>
            </ul>
            <p v-else class="text-sm text-base-content/60">No recipes written yet.</p>
            <button class="btn btn-ghost btn-sm self-start" @click="pickingRecipes = false">Done</button>
          </div>
        </div>

        <!-- Its own lists. -->
        <div class="divider my-6"></div>
        <h4 class="font-display text-lg">Its own lists</h4>

        <div v-if="(plan.lists ?? []).length > 0" class="mt-3 flex flex-col gap-4">
          <div v-for="(list, li) in plan.lists ?? []" :key="li" class="rounded-box bg-base-100/70 p-3">
            <div class="flex items-center gap-2">
              <input
                v-model="list.name"
                class="input input-ghost input-sm font-display flex-1 min-w-0 px-0 focus:bg-base-200"
                aria-label="List name"
                placeholder="Shopping"
              />
              <button class="btn btn-ghost btn-xs shrink-0 text-base-content/50" @click="removeList(li)">
                Remove list
              </button>
            </div>
            <ul v-if="(list.lines ?? []).length > 0" class="mt-2 flex flex-col gap-2">
              <li v-for="(line, i) in list.lines ?? []" :key="i" class="flex items-center gap-2">
                <input
                  v-model="list.lines![i]"
                  class="input input-bordered input-sm flex-1 min-w-0"
                  aria-label="Line"
                  placeholder="Whatever it needs"
                />
                <button
                  class="btn btn-ghost btn-sm shrink-0 text-base-content/50"
                  aria-label="Remove this line"
                  @click="removeLine(li, i)"
                >
                  ×
                </button>
              </li>
            </ul>
            <button class="btn btn-ghost btn-sm mt-2" @click="addLine(li)">Add a line</button>
          </div>
        </div>
        <p v-else class="text-sm text-base-content/60 mt-2">No lists yet.</p>
        <button class="btn btn-ghost btn-sm mt-3" @click="addList">Add a list</button>

        <!-- What to do differently. -->
        <label class="form-control w-full mt-6">
          <span class="label-text text-sm">What to do differently</span>
          <textarea
            v-model="plan.toChange"
            class="textarea textarea-bordered w-full min-h-20"
            placeholder="What next year's plan is tweaked from."
          ></textarea>
        </label>

        <!-- Season notes. -->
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
              <button class="btn btn-ghost btn-xs" @click="removeNote((plan.seasonNotes ?? []).indexOf(note))">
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
            placeholder="How did it go this season?"
          ></textarea>
          <button type="submit" class="btn btn-secondary btn-sm self-start" :disabled="busy || !noteText.trim()">
            Add this season's note
          </button>
        </form>

        <!-- The year coming round: next year's plan from this one. -->
        <div class="divider my-6"></div>
        <div class="flex flex-col gap-2">
          <button class="btn btn-primary btn-sm self-start" :disabled="busy" @click="copyForNextYear">
            Start next year's from this one
          </button>
          <p class="text-xs text-base-content/50">
            The recipes and the lists come across, and this plan stays as it is.
          </p>
        </div>

        <div class="divider my-6"></div>
        <div class="flex flex-wrap items-center gap-2">
          <button v-if="!confirmingDelete" class="btn btn-ghost btn-sm text-error" @click="confirmingDelete = true">
            Remove this plan
          </button>
          <template v-else>
            <span class="text-sm">Remove “{{ plan.title }}” for good?</span>
            <button class="btn btn-error btn-sm" :disabled="busy" @click="removePlan">Yes, remove it</button>
            <button class="btn btn-ghost btn-sm" @click="confirmingDelete = false">Keep it</button>
          </template>
        </div>
      </template>
    </div>
  </Modal>
</template>
