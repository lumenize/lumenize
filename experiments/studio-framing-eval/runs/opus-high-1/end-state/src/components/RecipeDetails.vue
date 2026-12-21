<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue';
import { store } from '../nebula';
import { shrinkPhoto } from '../photo';
import UtensilsCrossed from '~icons/lucide/utensils-crossed';
import Users from '~icons/lucide/users';
import BookHeart from '~icons/lucide/book-heart';
import Camera from '~icons/lucide/camera';

const props = defineProps<{ id: string }>();

type RecipeField = 'serves' | 'source' | 'ingredients' | 'steps' | 'photo';

const recipe = computed(() => store.resources.Entry[props.id]?.value?.recipe);

/** Writes one part of the recipe, making the recipe's place on the page the first time. */
function setField(field: RecipeField, text: string | undefined) {
  const v = store.resources.Entry[props.id]?.value;
  if (!v) return;
  const next = { ...(v.recipe ?? {}) };
  if (text === undefined || text === '') delete next[field];
  else next[field] = text;
  v.recipe = next;
}
const onText = (field: RecipeField) => (ev: Event) =>
  setField(field, (ev.target as HTMLInputElement | HTMLTextAreaElement).value);

const fileInput = useTemplateRef<HTMLInputElement>('fileInput');
const working = ref(false);
const photoError = ref('');
const confirmingRemove = ref(false);

function pickPhoto() {
  photoError.value = '';
  fileInput.value?.click();
}
async function onPhoto(ev: Event) {
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  working.value = true;
  try {
    const url = await shrinkPhoto(file);
    if (url) setField('photo', url);
    else photoError.value = "That picture couldn't be opened. A JPEG or PNG works best.";
  } finally {
    working.value = false;
  }
}
function removePhoto() {
  setField('photo', undefined);
  confirmingRemove.value = false;
}
</script>

<template>
  <section class="card border border-base-300 bg-base-200">
    <div class="card-body gap-4 p-4 sm:p-6">
      <h2 class="flex items-center gap-2 text-xl"><UtensilsCrossed class="size-5 text-primary" /> The recipe</h2>

      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label class="flex flex-col gap-1">
          <span class="flex items-center gap-1 text-sm text-base-content/70"><Users class="size-4" /> Serves</span>
          <input
            :value="recipe?.serves ?? ''" class="input w-full bg-base-100"
            placeholder="4, or 6 to 8, or a crowd" @input="onText('serves')($event)"
          />
        </label>
        <label class="flex flex-col gap-1">
          <span class="flex items-center gap-1 text-sm text-base-content/70"><BookHeart class="size-4" /> Where it came from</span>
          <input
            :value="recipe?.source ?? ''" class="input w-full bg-base-100"
            placeholder="Aunt June, Grandma's recipe box…" @input="onText('source')($event)"
          />
        </label>
      </div>

      <label class="flex flex-col gap-1">
        <span class="font-display text-lg">Ingredients</span>
        <textarea
          :value="recipe?.ingredients ?? ''" class="textarea min-h-36 w-full bg-base-100 leading-relaxed"
          placeholder="One to a line, e.g. 2 cups flour" @input="onText('ingredients')($event)"
        ></textarea>
      </label>

      <label class="flex flex-col gap-1">
        <span class="font-display text-lg">Steps</span>
        <textarea
          :value="recipe?.steps ?? ''" class="textarea min-h-44 w-full bg-base-100 leading-relaxed"
          placeholder="One step to a line, in the order you make it" @input="onText('steps')($event)"
        ></textarea>
      </label>

      <div class="flex flex-col gap-2">
        <span class="font-display text-lg">A photo</span>
        <input ref="fileInput" type="file" accept="image/*" class="hidden" @change="onPhoto" />
        <template v-if="recipe?.photo">
          <img :src="recipe.photo" alt="A photo of the dish" class="max-h-96 w-full rounded-box border border-base-300 object-cover" />
          <div class="flex flex-wrap items-center gap-2">
            <template v-if="confirmingRemove">
              <span class="text-sm text-base-content/70">Take this photo off the page?</span>
              <button class="btn btn-ghost btn-sm" @click="confirmingRemove = false">Keep it</button>
              <button class="btn btn-neutral btn-sm" @click="removePhoto">Take it off</button>
            </template>
            <template v-else>
              <button class="btn btn-ghost btn-sm border-base-300" :disabled="working" @click="pickPhoto">Choose another</button>
              <button class="btn btn-ghost btn-sm text-base-content/60" @click="confirmingRemove = true">Take it off</button>
            </template>
          </div>
        </template>
        <button
          v-else type="button"
          class="flex flex-col items-center gap-2 rounded-box border-2 border-dashed border-base-300 bg-base-100 px-4 py-8 text-base-content/60 hover:border-primary hover:text-primary"
          :disabled="working" @click="pickPhoto"
        >
          <Camera class="size-7" />
          <span>{{ working ? 'Getting the photo ready…' : 'Add a photo, if you took one' }}</span>
          <span class="text-xs">Plenty of good dishes never get photographed. That's fine too.</span>
        </button>
        <p v-if="photoError" role="alert" class="text-sm text-error">{{ photoError }}</p>
      </div>
    </div>
  </section>
</template>
