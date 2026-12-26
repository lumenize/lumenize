<script setup lang="ts">
import { computed, ref } from 'vue';
import { FileImage } from '@lumenize/ui';
import { store } from '../nebula';
import { go } from '../route';

const props = defineProps<{ id: string }>();

const entry = computed(() => store.resources.Recipe[props.id]);
const readError = computed(() => entry.value?.readError);
const recipe = computed(() => entry.value?.value);

// What goes on the sheet. The recipe itself is always in; the personal parts
// stay out until they are ticked.
const include = ref({
  ingredients: true,
  steps: true,
  photos: true,
  notes: false,
  reflections: false,
  people: false,
  place: false,
});

const hasNotes = computed(() => !!recipe.value?.notes);
const hasReflections = computed(() => !!recipe.value?.reflections);
const hasPeople = computed(() => !!recipe.value?.people);
const hasPlace = computed(() => !!recipe.value?.place);
const hasPhotos = computed(() => (recipe.value?.photos.length ?? 0) > 0);

function print() {
  window.print();
}
</script>

<template>
  <div class="min-w-0">
    <div v-if="readError" role="alert" class="alert alert-warning">
      <span>You cannot see this recipe. {{ readError?.message }}</span>
    </div>

    <div v-else-if="!recipe" class="skeleton h-64 w-full rounded-box"></div>

    <div v-else class="flex flex-col gap-4">
      <!-- The choices, and the buttons. None of this prints. -->
      <div class="card bg-base-100 shadow-sm print:hidden">
        <div class="card-body gap-3">
          <h2 class="font-display text-xl">What goes on the page?</h2>
          <p class="text-sm opacity-70">
            Your notes, your reflections, the people and the place stay out unless you tick them.
          </p>

          <div class="flex flex-wrap gap-x-6 gap-y-2">
            <label class="label cursor-pointer gap-2">
              <input v-model="include.ingredients" type="checkbox" class="checkbox checkbox-sm" />
              <span class="label-text">Ingredients</span>
            </label>
            <label class="label cursor-pointer gap-2">
              <input v-model="include.steps" type="checkbox" class="checkbox checkbox-sm" />
              <span class="label-text">Steps</span>
            </label>
            <label v-if="hasPhotos" class="label cursor-pointer gap-2">
              <input v-model="include.photos" type="checkbox" class="checkbox checkbox-sm" />
              <span class="label-text">Photos</span>
            </label>
            <label v-if="hasNotes" class="label cursor-pointer gap-2">
              <input v-model="include.notes" type="checkbox" class="checkbox checkbox-sm" />
              <span class="label-text">My notes</span>
            </label>
            <label v-if="hasReflections" class="label cursor-pointer gap-2">
              <input v-model="include.reflections" type="checkbox" class="checkbox checkbox-sm" />
              <span class="label-text">Reflections</span>
            </label>
            <label v-if="hasPeople" class="label cursor-pointer gap-2">
              <input v-model="include.people" type="checkbox" class="checkbox checkbox-sm" />
              <span class="label-text">People I cooked it with</span>
            </label>
            <label v-if="hasPlace" class="label cursor-pointer gap-2">
              <input v-model="include.place" type="checkbox" class="checkbox checkbox-sm" />
              <span class="label-text">Place</span>
            </label>
          </div>

          <div class="card-actions flex-wrap justify-end gap-2">
            <button class="btn btn-ghost" @click="go({ print: false })">Back to the recipe</button>
            <button class="btn btn-primary" @click="print">Print or save as PDF</button>
          </div>
        </div>
      </div>

      <!-- The sheet itself. This is what prints. -->
      <article class="card bg-base-100 p-6 shadow-sm print:rounded-none print:p-0 print:shadow-none md:p-10">
        <h1 class="font-display text-3xl break-words md:text-4xl">{{ recipe.title || 'Untitled recipe' }}</h1>

        <div v-if="include.photos && hasPhotos" class="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <FileImage
            v-for="photo in recipe.photos"
            :key="photo.id"
            :resource="id"
            :valid-from="entry!.meta.validFrom"
            :file="photo"
            :alt="photo.name"
            class="h-36 w-full rounded-box object-cover"
          />
        </div>

        <section v-if="include.ingredients && recipe.ingredients.length" class="mt-6">
          <h2 class="font-display text-xl">Ingredients</h2>
          <ul class="mt-2 list-disc space-y-1 pl-5">
            <li v-for="(line, i) in recipe.ingredients" :key="i" class="break-words">{{ line }}</li>
          </ul>
        </section>

        <section v-if="include.steps && recipe.steps.length" class="mt-6">
          <h2 class="font-display text-xl">Steps</h2>
          <ol class="mt-2 list-decimal space-y-2 pl-5">
            <li v-for="(line, i) in recipe.steps" :key="i" class="break-words">{{ line }}</li>
          </ol>
        </section>

        <section v-if="include.notes && recipe.notes" class="mt-6">
          <h2 class="font-display text-xl">My notes</h2>
          <p class="mt-2 whitespace-pre-wrap break-words">{{ recipe.notes }}</p>
        </section>

        <section v-if="include.reflections && recipe.reflections" class="mt-6">
          <h2 class="font-display text-xl">Reflections</h2>
          <p class="mt-2 whitespace-pre-wrap break-words">{{ recipe.reflections }}</p>
        </section>

        <dl class="mt-6 grid gap-2 sm:grid-cols-2">
          <div v-if="include.people && recipe.people">
            <dt class="text-sm opacity-70">Cooked with</dt>
            <dd class="break-words">{{ recipe.people }}</dd>
          </div>
          <div v-if="include.place && recipe.place">
            <dt class="text-sm opacity-70">Place</dt>
            <dd class="break-words">{{ recipe.place }}</dd>
          </div>
        </dl>
      </article>
    </div>
  </div>
</template>
