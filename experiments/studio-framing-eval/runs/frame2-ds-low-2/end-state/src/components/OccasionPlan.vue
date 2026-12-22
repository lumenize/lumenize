<script setup lang="ts">
import { computed, ref } from 'vue';
import { client, store } from '../nebula';
import { ALMANAC_NODE_ID, type Recipe } from '../ontology';
import { formatDay, toDateInput, fromDateInput } from '../almanac';

const props = defineProps<{ recipeId: string }>();

const occasions = store.queryCurrent({
  typeName: 'Occasion',
  nodeId: ALMANAC_NODE_ID,
  filter: { 'value.recipe': props.recipeId },
});

const occasionId = computed(() => occasions.ids?.[0]);
const occasion = computed(() => (occasionId.value ? store.resources.Occasion[occasionId.value] : undefined));

// The other dishes it points at: any recipe of the almanac but this one.
const allRecipes = store.queryCurrent({ typeName: 'Recipe', nodeId: ALMANAC_NODE_ID });
const otherRecipes = computed(() => (allRecipes.ids ?? []).filter((id) => id !== props.recipeId));

const newGuest = ref('');
const newItem = ref('');
const error = ref<string>();

async function startPlan() {
  error.value = undefined;
  const id = crypto.randomUUID();
  const title = store.resources.Recipe[props.recipeId]?.value?.title ?? 'Occasion';
  try {
    await client.resources.transaction({
      [id]: {
        op: 'create',
        typeName: 'Occasion',
        nodeId: ALMANAC_NODE_ID,
        value: { title, recipe: props.recipeId, dishes: [], shoppingList: [], guests: [] },
      },
    });
  } catch (err) {
    error.value = (err as Error).message;
  }
}

function addGuest() {
  const name = newGuest.value.trim();
  const snap = occasion.value;
  if (!name || !snap?.value) return;
  snap.value.guests = [...(snap.value.guests ?? []), name];
  newGuest.value = '';
}

function removeGuest(index: number) {
  const snap = occasion.value;
  if (!snap?.value) return;
  snap.value.guests = (snap.value.guests ?? []).filter((_, i) => i !== index);
}

function addItem() {
  const text = newItem.value.trim();
  const snap = occasion.value;
  if (!text || !snap?.value) return;
  snap.value.shoppingList = [...(snap.value.shoppingList ?? []), { text, done: false }];
  newItem.value = '';
}

function removeItem(index: number) {
  const snap = occasion.value;
  if (!snap?.value) return;
  snap.value.shoppingList = (snap.value.shoppingList ?? []).filter((_, i) => i !== index);
}

function toggleDish(id: string) {
  const snap = occasion.value;
  if (!snap?.value) return;
  const current = snap.value.dishes ?? [];
  snap.value.dishes = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
}

function setWhen(v: string) {
  const snap = occasion.value;
  if (!snap?.value) return;
  snap.value.when = fromDateInput(v);
}

const dishTitle = (id: string): string => store.resources.Recipe[id]?.value?.title ?? '…';
</script>

<template>
  <section class="flex flex-col gap-3">
    <h3 class="text-lg">The occasion</h3>

    <div v-if="occasions.readError" role="alert" class="alert alert-warning">
      {{ occasions.readError.message }}
    </div>
    <div v-else-if="!occasions.ids" class="skeleton h-24"></div>

    <div v-else-if="!occasionId" class="flex flex-col items-start gap-2">
      <p class="text-sm text-base-content/70">
        When you're preparing it for a supper, you can write the little plan here.
      </p>
      <button class="btn btn-outline btn-sm" @click="startPlan">Plan an occasion</button>
    </div>

    <div v-else-if="occasion?.readError" role="alert" class="alert alert-warning">
      {{ occasion.readError.message }}
    </div>
    <div v-else-if="!occasion?.value" class="skeleton h-24"></div>

    <div v-else class="flex flex-col gap-4 rounded-box border border-base-300 bg-base-100 p-4">
      <div class="flex flex-col gap-1">
        <label class="text-sm text-base-content/70" for="occasion-title">What's the occasion?</label>
        <input id="occasion-title" v-model="occasion.value.title" class="input w-full" placeholder="A family supper" />
      </div>

      <div class="flex flex-col gap-1">
        <label class="text-sm text-base-content/70" for="occasion-when">When?</label>
        <input
          id="occasion-when"
          type="date"
          class="input w-full"
          :value="toDateInput(occasion.value.when)"
          @change="setWhen(($event.target as HTMLInputElement).value)"
        />
        <span v-if="occasion.value.when" class="text-xs text-base-content/50">{{ formatDay(occasion.value.when) }}</span>
      </div>

      <div class="flex flex-col gap-2">
        <span class="text-sm text-base-content/70">Other dishes it points at</span>
        <div v-if="otherRecipes.length === 0" class="text-sm text-base-content/50">
          No other recipes in your almanac yet.
        </div>
        <div v-else class="flex flex-wrap gap-2">
          <button
            v-for="id in otherRecipes"
            :key="id"
            type="button"
            class="btn btn-sm gap-1"
            :class="(occasion.value.dishes ?? []).includes(id) ? 'btn-secondary' : 'btn-outline'"
            :aria-pressed="(occasion.value.dishes ?? []).includes(id)"
            @click="toggleDish(id)"
          >
            <span v-if="(occasion.value.dishes ?? []).includes(id)" aria-hidden="true">✓</span>
            {{ dishTitle(id) }}
          </button>
        </div>
        <span v-if="(occasion.value.dishes ?? []).length" class="text-xs text-base-content/50">
          Tap one to add or take it away.
        </span>
      </div>

      <div class="flex flex-col gap-2">
        <span class="text-sm text-base-content/70">Shopping list</span>
        <ul v-if="(occasion.value.shoppingList ?? []).length" class="flex flex-col gap-1">
          <li
            v-for="(item, i) in occasion.value.shoppingList"
            :key="i"
            class="flex items-center gap-2"
          >
            <input v-model="occasion.value.shoppingList[i].done" type="checkbox" class="checkbox checkbox-sm" />
            <span class="min-w-0 flex-1 break-words" :class="{ 'line-through opacity-60': item.done }">
              {{ item.text }}
            </span>
            <button class="btn btn-ghost btn-xs" @click="removeItem(i)">Remove</button>
          </li>
        </ul>
        <div class="flex flex-wrap gap-2">
          <input
            v-model="newItem"
            class="input input-sm min-w-0 flex-1"
            placeholder="Plums, butter, an egg…"
            @keydown.enter.prevent="addItem"
          />
          <button class="btn btn-sm" @click="addItem">Add</button>
        </div>
      </div>

      <div class="flex flex-col gap-2">
        <span class="text-sm text-base-content/70">Who's invited</span>
        <div v-if="(occasion.value.guests ?? []).length" class="flex flex-wrap gap-2">
          <span v-for="(guest, i) in occasion.value.guests" :key="i" class="badge badge-outline gap-1">
            {{ guest }}
            <button class="text-base-content/50" @click="removeGuest(i)">×</button>
          </span>
        </div>
        <div class="flex flex-wrap gap-2">
          <input
            v-model="newGuest"
            class="input input-sm min-w-0 flex-1"
            placeholder="Mum, the neighbours…"
            @keydown.enter.prevent="addGuest"
          />
          <button class="btn btn-sm" @click="addGuest">Add</button>
        </div>
      </div>

      <div class="flex flex-col gap-1">
        <label class="text-sm text-base-content/70" for="occasion-table">How will you set the table?</label>
        <textarea
          id="occasion-table"
          v-model="occasion.value.table"
          class="textarea w-full"
          rows="3"
          placeholder="The blue cloth, a jug of flowers, candles…"
        ></textarea>
      </div>

      <div class="flex flex-col gap-1">
        <label class="text-sm text-base-content/70" for="occasion-notes">Notes for the day</label>
        <textarea
          id="occasion-notes"
          v-model="occasion.value.notes"
          class="textarea w-full"
          rows="3"
          placeholder="Anything to remember when the day comes."
        ></textarea>
      </div>

      <p v-if="error" role="alert" class="text-sm text-error">{{ error }}</p>
    </div>
  </section>
</template>
