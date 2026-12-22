<script setup lang="ts">
import { ref } from 'vue';
import { Modal } from '@lumenize/ui';
import { client, store } from '../nebula';
import { KINDS, KIND_LABEL, SEASONS, SEASON_LABEL, STAGES, STAGE_LABEL, seasonOf, yearChoices } from '../almanac';
import type { Kind, Season, Stage } from '../almanac';

const props = defineProps<{ nodeId: string }>();
const emit = defineEmits<{ close: []; created: [id: string] }>();

const today = new Date();
const title = ref('');
const kind = ref<Kind>('recipe');
const stage = ref<Stage>('imagining');
const season = ref<Season>(seasonOf(today));
const year = ref(today.getFullYear());
const notes = ref('');
const writtenBy = ref('');
const cameFrom = ref('');
const saving = ref(false);
const error = ref<string>();

// A recipe's own fields, offered only when the kind is recipe. Everything here can be
// filled in later on the page itself — nothing is required.
const ingredients = ref<{ amount: string; item: string }[]>([]);
const method = ref('');

const addIngredient = () => { ingredients.value = [...ingredients.value, { amount: '', item: '' }]; };
const removeIngredient = (i: number) => { ingredients.value = ingredients.value.filter((_, n) => n !== i); };

const years = yearChoices(today.getFullYear());

async function save() {
  const name = title.value.trim();
  if (!name) {
    error.value = 'Give it a name first.';
    return;
  }
  saving.value = true;
  error.value = undefined;
  const id = crypto.randomUUID();
  try {
    await client.resources.transaction({
      [id]: {
        op: 'create',
        typeName: 'Entry',
        nodeId: props.nodeId,
        value: {
          title: name,
          kind: kind.value,
          stage: stage.value,
          season: season.value,
          year: year.value,
          notes: notes.value.trim() || undefined,
          writtenBy: writtenBy.value.trim() || undefined,
          cameFrom: cameFrom.value.trim() || undefined,
          ingredients: kind.value === 'recipe'
            ? ingredients.value
                .map((l) => ({ amount: l.amount.trim() || undefined, item: l.item.trim() }))
                .filter((l) => l.item || l.amount)
            : undefined,
          method: kind.value === 'recipe' ? method.value.trim() || undefined : undefined,
          // The page starts where the person put it, and the history remembers that.
          stageHistory: [{ stage: stage.value, at: new Date().toISOString() }],
        },
      },
    });
    emit('created', id);
  } catch (err) {
    error.value = (err as Error).message || 'Could not save that just now.';
    store.lmz.toasts.push({ message: 'Could not save that entry.', color: 'error' });
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Modal @close="emit('close')">
    <form class="modal-box max-w-xl" @submit.prevent="save">
      <h3 class="font-display text-xl mb-1">A new page</h3>
      <p class="text-sm text-base-content/60 mb-4">Nothing here is due. Write what you have.</p>

      <div class="flex flex-col gap-3">
        <label class="form-control w-full">
          <span class="label-text text-sm">What is it?</span>
          <input v-model="title" class="input input-bordered w-full" placeholder="Grandma's apple cake" />
        </label>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label class="form-control w-full">
            <span class="label-text text-sm">Kind</span>
            <select v-model="kind" class="select select-bordered w-full">
              <option v-for="k in KINDS" :key="k" :value="k">{{ KIND_LABEL[k] }}</option>
            </select>
          </label>
          <label class="form-control w-full">
            <span class="label-text text-sm">Where it is</span>
            <select v-model="stage" class="select select-bordered w-full">
              <option v-for="s in STAGES" :key="s" :value="s">{{ STAGE_LABEL[s] }}</option>
            </select>
          </label>
        </div>

        <div class="grid grid-cols-2 gap-3">
          <label class="form-control w-full">
            <span class="label-text text-sm">Season</span>
            <select v-model="season" class="select select-bordered w-full">
              <option v-for="s in SEASONS" :key="s" :value="s">{{ SEASON_LABEL[s] }}</option>
            </select>
          </label>
          <label class="form-control w-full">
            <span class="label-text text-sm">Year</span>
            <select v-model.number="year" class="select select-bordered w-full">
              <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
            </select>
          </label>
        </div>

        <label class="form-control w-full">
          <span class="label-text text-sm">Notes</span>
          <textarea
            v-model="notes"
            class="textarea textarea-bordered w-full min-h-24"
            placeholder="Whatever you want to remember about it."
          ></textarea>
        </label>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label class="form-control w-full">
            <span class="label-text text-sm">Written by</span>
            <input v-model="writtenBy" class="input input-bordered w-full" placeholder="Grandma Rosa" />
          </label>
          <label class="form-control w-full">
            <span class="label-text text-sm">Came from</span>
            <input v-model="cameFrom" class="input input-bordered w-full" placeholder="Her kitchen, 1962" />
          </label>
        </div>

        <!-- Only a recipe gets the recipe boxes. -->
        <div v-if="kind === 'recipe'" class="flex flex-col gap-2">
          <span class="label-text text-sm">Ingredients, if you have them</span>
          <ul v-if="ingredients.length > 0" class="flex flex-col gap-2">
            <li v-for="(line, i) in ingredients" :key="i" class="flex items-center gap-2">
              <input
                v-model="line.amount"
                class="input input-bordered input-sm w-24 shrink-0 sm:w-32"
                aria-label="Amount"
                placeholder="2 cups"
              />
              <input
                v-model="line.item"
                class="input input-bordered input-sm flex-1 min-w-0"
                aria-label="Ingredient"
                placeholder="flour"
              />
              <button
                type="button"
                class="btn btn-ghost btn-sm shrink-0 text-base-content/50"
                aria-label="Remove this line"
                @click="removeIngredient(i)"
              >
                ×
              </button>
            </li>
          </ul>
          <button type="button" class="btn btn-ghost btn-sm self-start" @click="addIngredient">Add a line</button>

          <label class="form-control w-full">
            <span class="label-text text-sm">Method</span>
            <textarea
              v-model="method"
              class="textarea textarea-bordered w-full min-h-24"
              placeholder="In your own voice, the way you would tell someone."
            ></textarea>
          </label>
        </div>

        <p v-if="error" role="alert" class="text-error text-sm">{{ error }}</p>
      </div>

      <div class="modal-action">
        <button type="button" class="btn btn-ghost" @click="emit('close')">Not now</button>
        <button type="submit" class="btn btn-primary" :disabled="saving">
          {{ saving ? 'Saving…' : 'Write it down' }}
        </button>
      </div>
    </form>
  </Modal>
</template>
