<script setup lang="ts">
import { computed, ref } from 'vue';
import { FileImage } from '@lumenize/ui';
import { client, store } from '../nebula';
import type { Plan, Photo } from '../shapes';
import { clean, dayInput, dayWords, seasonOf, SEASON_LABEL } from '../seasons';
import type { Hemisphere } from '../seasons';

const props = defineProps<{ recipeId: string; index: number; hemisphere: Hemisphere }>();
const emit = defineEmits<{ copy: [index: number] }>();

const recipe = computed(() => store.resources.Recipe[props.recipeId]);
const plan = computed<Plan | undefined>(() => recipe.value?.value?.plans?.[props.index]);

const newItem = ref('');
const newGuest = ref('');
const busy = ref(false);

/** The season this occasion falls in, by date. */
const occasionSeason = computed(() => {
  const d = plan.value?.occasionDate;
  if (!d) return undefined;
  const date = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(date.getTime())) return undefined;
  return seasonOf(date, props.hemisphere);
});

/** The plan this one was copied from, so last time's lessons can sit beside it. */
const sourcePlan = computed<Plan | undefined>(() => {
  const from = plan.value?.copiedFrom?.planId;
  if (!from) return undefined;
  return (recipe.value?.value?.plans ?? []).find((p) => p.id === from);
});

/** Write the whole plans array back, so the array itself is the thing that changes. */
async function writePlans(next: Plan[]) {
  const snap = recipe.value;
  if (!snap?.value) return;
  try {
    await client.resources.transaction({
      [props.recipeId]: {
        op: 'update',
        typeName: 'Recipe',
        value: clean({ ...snap.value, plans: next }),
      },
    });
  } catch (err) {
    store.lmz.toasts.push({ message: `That did not save: ${(err as Error).message}`, color: 'error' });
  }
}

function patchPlan(patch: Partial<Plan>) {
  const plans = recipe.value?.value?.plans;
  if (!plans) return;
  const next = plans.map((p, i) => (i === props.index ? clean({ ...p, ...patch }) : p));
  return writePlans(next);
}

function text(event: Event): string {
  return (event.target as HTMLInputElement | HTMLTextAreaElement).value;
}

function setOccasion(event: Event) {
  const value = text(event).trim();
  return patchPlan({ occasion: value || undefined });
}

function setRecipeText(event: Event) {
  const value = text(event);
  return patchPlan({ recipeText: value || undefined });
}

function setNotes(event: Event) {
  const value = text(event);
  return patchPlan({ notes: value || undefined });
}

function setRemembering(event: Event) {
  const value = text(event);
  return patchPlan({ remembering: value || undefined });
}

function setOccasionDate(event: Event) {
  const raw = text(event);
  if (!raw) return patchPlan({ occasionDate: undefined });
  const d = new Date(`${raw}T12:00:00`);
  if (Number.isNaN(d.getTime())) return;
  return patchPlan({ occasionDate: d });
}

function addItem() {
  const value = newItem.value.trim();
  if (!value) return;
  newItem.value = '';
  return patchPlan({ shopping: [...(plan.value?.shopping ?? []), { text: value, done: false }] });
}

function toggleItem(i: number) {
  const shopping = (plan.value?.shopping ?? []).map((it, j) =>
    j === i ? { ...it, done: !it.done } : it,
  );
  return patchPlan({ shopping });
}

function removeItem(i: number) {
  return patchPlan({ shopping: (plan.value?.shopping ?? []).filter((_, j) => j !== i) });
}

function addGuest() {
  const value = newGuest.value.trim();
  if (!value) return;
  newGuest.value = '';
  return patchPlan({ guests: [...(plan.value?.guests ?? []), value] });
}

function removeGuest(i: number) {
  return patchPlan({ guests: (plan.value?.guests ?? []).filter((_, j) => j !== i) });
}

// ── photos of this occasion ───────────────────────────────────────────────
async function addPhotos(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  if (!files.length) return;
  const snap = recipe.value;
  if (!snap?.value) return;
  busy.value = true;
  try {
    const uploaded = await Promise.all(
      files.map((file) => client.resources.files.upload(file, { nodeId: snap.meta.nodeId })),
    );
    await patchPlan({ photos: [...(plan.value?.photos ?? []), ...(uploaded as Photo[])] });
  } catch (err) {
    store.lmz.toasts.push({ message: `That photo did not upload: ${(err as Error).message}`, color: 'error' });
  } finally {
    busy.value = false;
    input.value = '';
  }
}

function removePhoto(id: string) {
  return patchPlan({ photos: (plan.value?.photos ?? []).filter((p) => p.id !== id) });
}

function removePlan() {
  const plans = recipe.value?.value?.plans ?? [];
  return writePlans(plans.filter((_, i) => i !== props.index));
}
</script>

<template>
  <div v-if="plan" class="card bg-base-100 border border-base-300">
    <div class="card-body gap-3">
      <div class="flex flex-wrap items-start justify-between gap-2">
        <input
          class="input input-ghost px-0 text-lg font-semibold flex-1 min-w-0"
          placeholder="Which occasion?"
          :value="plan.occasion ?? ''"
          @change="setOccasion"
        />
        <button type="button" class="btn btn-ghost btn-sm" @click="removePlan">Let it go</button>
      </div>

      <div class="flex flex-wrap items-center gap-3">
        <input
          type="date"
          class="input input-sm w-auto"
          :value="dayInput(plan.occasionDate)"
          @change="setOccasionDate"
        />
        <span v-if="plan.occasionDate" class="text-sm text-base-content/60">
          {{ dayWords(plan.occasionDate) }}
          <span v-if="occasionSeason"> · {{ SEASON_LABEL[occasionSeason] }}</span>
        </span>
      </div>

      <p v-if="plan.copiedFrom" class="text-sm text-base-content/60">
        Copied from
        <span class="font-medium">{{ plan.copiedFrom.occasion || 'an earlier plan' }}</span>
        <span v-if="plan.copiedFrom.occasionDate"> ({{ dayWords(plan.copiedFrom.occasionDate) }})</span>
      </p>

      <!-- last time's lessons, sitting beside this year's plan -->
      <p
        v-if="sourcePlan?.remembering"
        class="rounded-box bg-base-200 p-3 text-sm text-base-content/70 break-words"
      >
        <span class="text-base-content/50">What you would do differently, last time:</span>
        {{ sourcePlan.remembering }}
      </p>

      <label class="flex flex-col gap-1">
        <span class="text-sm text-base-content/70">The recipe, for this occasion</span>
        <textarea
          class="textarea w-full"
          rows="4"
          :value="plan.recipeText ?? ''"
          @change="setRecipeText"
        ></textarea>
      </label>

      <div class="flex flex-col gap-2">
        <span class="text-sm text-base-content/70">Shopping list</span>
        <ul v-if="(plan.shopping ?? []).length" class="flex flex-col gap-1">
          <li v-for="(item, i) in plan.shopping ?? []" :key="i" class="flex items-center gap-2 min-w-0">
            <input
              type="checkbox"
              class="checkbox checkbox-sm"
              :checked="item.done"
              @change="toggleItem(i)"
            />
            <span class="flex-1 min-w-0 break-words" :class="{ 'line-through text-base-content/50': item.done }">
              {{ item.text }}
            </span>
            <button type="button" class="btn btn-ghost btn-xs" @click="removeItem(i)">×</button>
          </li>
        </ul>
        <div class="flex flex-wrap gap-2">
          <input
            v-model="newItem"
            class="input input-sm flex-1 min-w-0"
            placeholder="Plums, flour…"
            @keydown.enter.prevent="addItem"
          />
          <button type="button" class="btn btn-sm" @click="addItem">Add</button>
        </div>
      </div>

      <div class="flex flex-col gap-2">
        <span class="text-sm text-base-content/70">Who is coming</span>
        <div v-if="(plan.guests ?? []).length" class="flex flex-wrap gap-2">
          <span v-for="(g, i) in plan.guests ?? []" :key="i" class="badge badge-outline gap-1">
            {{ g }}
            <button type="button" class="text-base-content/50" @click="removeGuest(i)">×</button>
          </span>
        </div>
        <div class="flex flex-wrap gap-2">
          <input
            v-model="newGuest"
            class="input input-sm flex-1 min-w-0"
            placeholder="A name"
            @keydown.enter.prevent="addGuest"
          />
          <button type="button" class="btn btn-sm" @click="addGuest">Add</button>
        </div>
      </div>

      <label class="flex flex-col gap-1">
        <span class="text-sm text-base-content/70">Notes for this occasion</span>
        <textarea class="textarea w-full" rows="2" :value="plan.notes ?? ''" @change="setNotes"></textarea>
      </label>

      <!-- how this one occasion went, kept with the occasion -->
      <div class="flex flex-col gap-3 border-t border-base-300 pt-3">
        <h4 class="text-base font-semibold">Remembering this occasion</h4>
        <textarea
          class="textarea w-full"
          rows="3"
          placeholder="What happened, and what you would do differently that time"
          :value="plan.remembering ?? ''"
          @change="setRemembering"
        ></textarea>

        <p v-if="!(plan.photos ?? []).length" class="text-sm text-base-content/60">
          A photo of the day is always welcome, and never needed.
        </p>
        <div v-if="(plan.photos ?? []).length" class="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div v-for="photo in plan.photos ?? []" :key="photo.id" class="flex flex-col gap-1">
            <FileImage
              :resource="recipeId"
              :valid-from="recipe?.meta.validFrom"
              :file="photo"
              :alt="photo.name"
              class="h-32 w-full rounded-box object-cover"
            />
            <button type="button" class="btn btn-ghost btn-xs self-start" @click="removePhoto(photo.id)">
              Remove
            </button>
          </div>
        </div>
        <input
          type="file"
          accept="image/*"
          multiple
          class="file-input file-input-sm w-full"
          :disabled="busy"
          @change="addPhotos"
        />
      </div>

      <div>
        <button type="button" class="btn btn-outline btn-sm" @click="emit('copy', index)">
          Copy this plan for next time
        </button>
      </div>
    </div>
  </div>
</template>
