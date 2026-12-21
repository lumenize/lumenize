<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { client, store } from '../nebula';
import { STAGES, STAGE_LABEL, SEASONS, SEASON_LABEL } from '../words';
import type { Stage } from '../words';
import { plain } from '../plain';
import PhotoInvite from './PhotoInvite.vue';
import Check from '~icons/lucide/check';

const props = defineProps<{ id: string; nodeId: string }>();
const emit = defineEmits<{ close: []; open: [id: string] }>();

const snap = computed(() => store.resources.Plan[props.id]);
const plan = computed(() => snap.value?.value);
const busy = ref(false);
const error = ref<string>();

/** A date as words. Returns '' for anything unusable, and never throws. */
function when(value: unknown): string {
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}

/* ---- the recipes this plan points at ---- */
const entries = store.queryCurrent({ typeName: 'Entry', nodeId: props.nodeId });

const recipes = computed(() => {
  const ids = entries.ids ?? [];
  return ids
    .filter((id) => store.resources.Entry[id]?.value?.kind === 'recipe')
    .map((id) => ({ id, title: store.resources.Entry[id]?.value?.title ?? 'Untitled' }));
});

const chosenRecipe = ref('');

const availableRecipes = computed(() => {
  const taken = new Set<string>(plan.value?.recipes ?? []);
  return recipes.value.filter((r) => !taken.has(r.id));
});

function addRecipe() {
  const current = store.resources.Plan[props.id]?.value;
  const rid = chosenRecipe.value;
  if (!current || !rid) return;
  if ((current.recipes ?? []).includes(rid)) return;
  store.resources.Plan[props.id].value.recipes = [...plain(current.recipes ?? []), rid];
  chosenRecipe.value = '';
}

function removeRecipe(rid: string) {
  const current = store.resources.Plan[props.id]?.value;
  if (!current) return;
  store.resources.Plan[props.id].value.recipes = plain(current.recipes ?? []).filter((r: string) => r !== rid);
}

/* ---- its lists ---- */
const drafts = reactive<Record<number, string>>({});

/** Rewrite the lists, one list changed — always from a plain copy, never from the store's proxies. */
function writeLists(change: (lists: any[]) => any[]) {
  const current = store.resources.Plan[props.id]?.value;
  if (!current) return;
  store.resources.Plan[props.id].value.lists = change(plain(current.lists ?? []));
}

function addList() {
  writeLists((lists) => [...lists, { title: '', items: [] }]);
}

function removeList(li: number) {
  writeLists((lists) => lists.filter((_: unknown, i: number) => i !== li));
}

function addItem(li: number) {
  const text = (drafts[li] ?? '').trim();
  if (!text) return;
  writeLists((lists) =>
    lists.map((list, i) => (i === li ? { ...list, items: [...(list.items ?? []), { text, done: false }] } : list)),
  );
  drafts[li] = '';
}

function removeItem(li: number, ii: number) {
  writeLists((lists) =>
    lists.map((list, i) =>
      i === li ? { ...list, items: (list.items ?? []).filter((_: unknown, j: number) => j !== ii) } : list,
    ),
  );
}

function toggleItem(li: number, ii: number) {
  writeLists((lists) =>
    lists.map((list, i) =>
      i === li
        ? { ...list, items: (list.items ?? []).map((item: any, j: number) => (j === ii ? { ...item, done: !item.done } : item)) }
        : list,
    ),
  );
}

/* ---- the cycle ---- */
function moveTo(stage: Stage) {
  const current = store.resources.Plan[props.id]?.value;
  if (!current || current.stage === stage) return;
  store.resources.Plan[props.id].value.trail = [...plain(current.trail ?? []), { stage, at: new Date() }];
  store.resources.Plan[props.id].value.stage = stage;
}

/** Next year: a fresh copy of this plan — same recipes, same lists, nothing ticked yet. */
async function copyForNextYear() {
  const current = store.resources.Plan[props.id]?.value;
  if (!current || busy.value) return;
  busy.value = true;
  error.value = undefined;
  try {
    const newId = crypto.randomUUID();
    await client.resources.transaction({
      [newId]: {
        op: 'create',
        typeName: 'Plan',
        nodeId: props.nodeId,
        value: {
          title: current.title,
          season: current.season,
          stage: 'preparing',
          recipes: plain(current.recipes ?? []),
          lists: plain(current.lists ?? []).map((list: any) => ({
            title: list.title,
            items: (list.items ?? []).map((item: any) => ({ text: item.text, done: false })),
          })),
          trail: [{ stage: 'preparing', at: new Date() }],
        },
      },
    });
    emit('open', newId);
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function remove() {
  busy.value = true;
  error.value = undefined;
  try {
    await client.resources.transaction({
      [props.id]: { op: 'delete', typeName: 'Plan' },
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
      <p class="font-display text-lg">This plan isn't here any more.</p>
      <form method="dialog" class="modal-action justify-center">
        <button class="btn">Close</button>
      </form>
    </div>

    <div v-else-if="!plan" class="flex flex-col gap-3">
      <div class="skeleton h-8 w-2/3"></div>
      <div class="skeleton h-24"></div>
    </div>

    <div v-else class="flex flex-col gap-4">
      <div class="flex flex-col gap-1">
        <span class="text-xs uppercase tracking-wider text-base-content/50">
          Plan · {{ SEASON_LABEL[plan.season] ?? '' }}
        </span>
        <input
          v-model="store.resources.Plan[id].value.title"
          class="input input-lg font-display w-full"
          aria-label="Occasion"
        />
      </div>

      <label class="form-control">
        <span class="label-text text-base-content/60 text-sm mb-1">Which season does it belong to?</span>
        <select v-model="store.resources.Plan[id].value.season" class="select w-full">
          <option v-for="s in SEASONS" :key="s" :value="s">{{ SEASON_LABEL[s] }}</option>
        </select>
      </label>

      <div class="divider my-1"></div>

      <!-- A photo is an invitation on any plan, whatever stage it rests in. -->
      <PhotoInvite type-name="Plan" :id="id" />

      <div class="divider my-1"></div>

      <div>
        <p class="text-base-content/60 text-sm mb-2">The recipes I'm making</p>
        <ul v-if="(plan.recipes?.length ?? 0) > 0" class="flex flex-col gap-2 mb-2">
          <li
            v-for="rid in plan.recipes ?? []"
            :key="rid"
            class="flex items-center justify-between gap-2 bg-base-200 rounded-box px-3 py-2"
          >
            <span class="min-w-0 break-words">{{ store.resources.Entry[rid]?.value?.title ?? 'A recipe' }}</span>
            <button type="button" class="btn btn-ghost btn-sm" @click="removeRecipe(rid)">Remove</button>
          </li>
        </ul>
        <p v-else class="text-sm text-base-content/50 mb-2">
          None yet — point at the recipes you're making.
        </p>
        <div v-if="availableRecipes.length > 0" class="flex flex-wrap gap-2">
          <select v-model="chosenRecipe" class="select select-bordered flex-1 min-w-0" aria-label="Choose a recipe">
            <option value="">Choose a recipe…</option>
            <option v-for="r in availableRecipes" :key="r.id" :value="r.id">{{ r.title }}</option>
          </select>
          <button type="button" class="btn" :disabled="!chosenRecipe" @click="addRecipe">Add</button>
        </div>
      </div>

      <div>
        <p class="text-base-content/60 text-sm mb-2">Its lists</p>
        <p v-if="(plan.lists?.length ?? 0) === 0" class="text-sm text-base-content/50 mb-2">
          No lists yet — shopping, invitations, decorating…
        </p>
        <div
          v-for="(list, li) in plan.lists ?? []"
          :key="li"
          class="card bg-base-200 border border-base-300 p-3 mb-3 gap-2"
        >
          <div class="flex items-center gap-2">
            <input
              v-model="store.resources.Plan[id].value.lists[li].title"
              class="input input-sm flex-1 min-w-0"
              placeholder="Shopping"
              aria-label="List name"
            />
            <button type="button" class="btn btn-ghost btn-sm" @click="removeList(li)">Remove</button>
          </div>
          <ul v-if="(list.items?.length ?? 0) > 0" class="flex flex-col gap-1">
            <li v-for="(item, ii) in list.items ?? []" :key="ii" class="flex items-center gap-2">
              <button
                type="button"
                class="btn btn-sm btn-circle"
                :class="item.done === true ? 'btn-primary' : 'btn-ghost border border-base-300'"
                :aria-label="item.done === true ? 'Not got yet' : 'Got it'"
                @click="toggleItem(li, ii)"
              >
                <Check v-if="item.done === true" class="size-4" />
              </button>
              <input
                v-model="store.resources.Plan[id].value.lists[li].items[ii].text"
                class="input input-sm flex-1 min-w-0"
                :class="item.done === true ? 'line-through text-base-content/50' : ''"
                aria-label="Line"
              />
              <button type="button" class="btn btn-ghost btn-sm" @click="removeItem(li, ii)">×</button>
            </li>
          </ul>
          <div class="flex flex-wrap gap-2">
            <input
              v-model="drafts[li]"
              class="input input-sm flex-1 min-w-0"
              placeholder="Add a line…"
              @keydown.enter.prevent="addItem(li)"
            />
            <button type="button" class="btn btn-sm" @click="addItem(li)">Add</button>
          </div>
        </div>
        <button type="button" class="btn btn-sm btn-outline" @click="addList">Add a list</button>
      </div>

      <div class="divider my-1"></div>

      <div>
        <p class="text-base-content/60 text-sm mb-2">Where it rests in the cycle</p>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="s in STAGES"
            :key="s"
            type="button"
            class="btn btn-sm"
            :class="plan.stage === s ? 'btn-primary' : 'btn-ghost'"
            @click="moveTo(s)"
          >
            {{ STAGE_LABEL[s] }}
          </button>
        </div>
        <p class="text-sm text-base-content/50 mt-2">
          Moving it writes the day down in its trail. It can come back round again whenever it likes.
        </p>
      </div>

      <div v-if="(plan.trail?.length ?? 0) > 0">
        <p class="text-base-content/60 text-sm mb-2">Its trail</p>
        <ol class="border-l border-base-300 pl-4 flex flex-col gap-2">
          <li v-for="(step, i) in plan.trail ?? []" :key="i" class="text-sm">
            <span class="text-base-content/80">{{ STAGE_LABEL[step.stage] ?? step.stage }}</span>
            <span v-if="when(step.at)" class="text-base-content/50"> · {{ when(step.at) }}</span>
          </li>
        </ol>
      </div>

      <div class="flex flex-col gap-1">
        <span class="text-base-content/60 text-sm">What I'd do differently next time</span>
        <textarea
          v-model="store.resources.Plan[id].value.afterwards"
          class="textarea textarea-bordered w-full min-h-24"
          placeholder="A note for next year…"
        ></textarea>
      </div>

      <p v-if="error" role="alert" class="text-error text-sm">{{ error }}</p>

      <div class="modal-action flex-wrap">
        <button type="button" class="btn btn-ghost text-error" :disabled="busy" @click="remove">
          Remove
        </button>
        <button type="button" class="btn btn-outline" :disabled="busy" @click="copyForNextYear">
          Copy for next year
        </button>
        <form method="dialog">
          <button class="btn">Close</button>
        </form>
      </div>
    </div>
  </div>
</template>
