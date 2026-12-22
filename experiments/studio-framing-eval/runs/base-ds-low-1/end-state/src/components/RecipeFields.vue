<script setup lang="ts">
import { computed } from 'vue';
import { client, store } from '../nebula';
import { RECIPE_INVITATION } from '../almanac';

// A recipe's own boxes. Only ever mounted for a recipe, so a plant never has empty
// ingredient boxes staring at it.
const props = defineProps<{ id: string }>();

const snap = computed(() => store.resources.Entry[props.id]);
const entry = computed(() => snap.value?.value);
const ingredients = computed(() => entry.value?.ingredients ?? []);
const invitation = computed(() => (entry.value ? RECIPE_INVITATION[entry.value.stage] : ''));

async function addIngredient() {
  const value = entry.value;
  if (!value) return;
  try {
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: 'Entry',
        value: { ...value, ingredients: [...(value.ingredients ?? []), { amount: '', item: '' }] },
      },
    });
  } catch {
    store.lmz.toasts.push({ message: 'Could not add that line just now.', color: 'error' });
  }
}

async function removeIngredient(index: number) {
  const value = entry.value;
  if (!value) return;
  try {
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: 'Entry',
        value: { ...value, ingredients: (value.ingredients ?? []).filter((_, i) => i !== index) },
      },
    });
  } catch {
    store.lmz.toasts.push({ message: 'Could not remove that line just now.', color: 'error' });
  }
}
</script>

<template>
  <div v-if="entry" class="mt-6 flex flex-col gap-4">
    <p class="text-sm italic text-base-content/60">{{ invitation }}</p>

    <!-- Ingredients: one line each, the amount optional. -->
    <div class="flex flex-col gap-2">
      <span class="text-xs uppercase tracking-wide text-base-content/50">Ingredients</span>
      <ul v-if="ingredients.length > 0" class="flex flex-col gap-2">
        <li v-for="(line, i) in ingredients" :key="i" class="flex items-center gap-2">
          <input
            v-model="entry.ingredients![i].amount"
            class="input input-bordered input-sm w-24 shrink-0 sm:w-32"
            aria-label="Amount"
            placeholder="2 cups"
          />
          <input
            v-model="entry.ingredients![i].item"
            class="input input-bordered input-sm flex-1 min-w-0"
            aria-label="Ingredient"
            placeholder="flour"
          />
          <button
            class="btn btn-ghost btn-sm shrink-0 text-base-content/50"
            :aria-label="`Remove ${line.item || 'this line'}`"
            @click="removeIngredient(i)"
          >
            ×
          </button>
        </li>
      </ul>
      <p v-else class="text-sm text-base-content/60">Nothing written down yet.</p>
      <button class="btn btn-ghost btn-sm self-start" @click="addIngredient">Add a line</button>
    </div>

    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <label class="form-control w-full">
        <span class="label-text text-sm">Serves</span>
        <input v-model="entry.serves" class="input input-bordered input-sm w-full" placeholder="4, or a crowd" />
      </label>
      <label class="form-control w-full">
        <span class="label-text text-sm">Takes</span>
        <input v-model="entry.takes" class="input input-bordered input-sm w-full" placeholder="an hour and a half" />
      </label>
    </div>

    <label class="form-control w-full">
      <span class="label-text text-sm">Method</span>
      <textarea
        v-model="entry.method"
        class="textarea textarea-bordered w-full min-h-32"
        placeholder="In your own voice, the way you would tell someone."
      ></textarea>
    </label>

    <label class="form-control w-full">
      <span class="label-text text-sm">To change next time</span>
      <textarea
        v-model="entry.toChange"
        class="textarea textarea-bordered w-full min-h-16"
        placeholder="Less sugar next time."
      ></textarea>
    </label>
  </div>
</template>
