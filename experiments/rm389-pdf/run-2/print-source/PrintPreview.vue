<script setup lang="ts">
import { computed, ref } from 'vue';
import { FileImage } from '@lumenize/ui';
import { store } from '../nebula';

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ close: [] }>();

// What goes on the page. The cook's own part stays off until it is picked.
const showPhotos = ref(true);
const showNotes = ref(false);
const showReflections = ref(false);
const showPeople = ref(false);
const showPlace = ref(false);

const entry = () => store.resources.Recipe[props.id];
const value = computed(() => entry()?.value);

const photos = computed(() => (showPhotos.value ? value.value?.photos ?? [] : []));
const notes = computed(() => (showNotes.value ? (value.value?.notes ?? '').trim() : ''));
const reflections = computed(() => (showReflections.value ? (value.value?.reflections ?? '').trim() : ''));
const people = computed(() =>
  showPeople.value ? (value.value?.cookedWith ?? []).map((p) => p.trim()).filter(Boolean) : [],
);
const place = computed(() => (showPlace.value ? (value.value?.place ?? '').trim() : ''));
const ingredients = computed(() => (value.value?.ingredients ?? []).map((s) => s.trim()).filter(Boolean));
const steps = computed(() => (value.value?.steps ?? []).map((s) => s.trim()).filter(Boolean));

function print() {
  window.print();
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <div>
      <h2 class="font-display text-2xl">Preview &amp; save as PDF</h2>
      <p class="text-sm opacity-70">
        Pick what goes on the page, then use your browser's print dialog and choose “Save as PDF”.
      </p>
    </div>

    <!-- What goes in -->
    <fieldset class="rounded-box border border-base-300 bg-base-200/50 p-4">
      <legend class="px-1 text-sm font-semibold opacity-80">What goes on the page</legend>
      <div class="flex flex-col gap-2">
        <label class="flex items-center gap-2">
          <input v-model="showPhotos" type="checkbox" class="checkbox checkbox-sm" />
          <span>Photos</span>
        </label>
        <label class="flex items-center gap-2">
          <input v-model="showNotes" type="checkbox" class="checkbox checkbox-sm" />
          <span>My notes</span>
        </label>
        <label class="flex items-center gap-2">
          <input v-model="showReflections" type="checkbox" class="checkbox checkbox-sm" />
          <span>My reflections</span>
        </label>
        <label class="flex items-center gap-2">
          <input v-model="showPeople" type="checkbox" class="checkbox checkbox-sm" />
          <span>Who I cooked it with</span>
        </label>
        <label class="flex items-center gap-2">
          <input v-model="showPlace" type="checkbox" class="checkbox checkbox-sm" />
          <span>The place</span>
        </label>
      </div>
      <p class="mt-3 text-xs opacity-60">
        The title, ingredients and method are always on the page.
      </p>
    </fieldset>

    <!-- The page itself -->
    <div class="overflow-x-auto">
      <div
        class="print-area mx-auto w-full max-w-2xl rounded-box border border-base-300 bg-base-100 p-6 shadow-sm sm:p-10"
      >
        <template v-if="value">
          <h1 class="font-display text-3xl leading-tight sm:text-4xl">
            {{ value.title || 'Untitled recipe' }}
          </h1>
          <div class="mt-2 h-px w-24 bg-primary/60"></div>

          <p v-if="place" class="mt-3 text-sm italic opacity-80">Cooked at {{ place }}</p>
          <p v-if="people.length" class="mt-1 text-sm italic opacity-80">
            Cooked with {{ people.join(', ') }}
          </p>

          <div v-if="photos.length" class="mt-5 grid grid-cols-2 gap-3">
            <figure
              v-for="photo in photos"
              :key="photo.id"
              class="overflow-hidden rounded-box border border-base-300"
            >
              <FileImage
                :resource="id"
                :valid-from="entry()!.meta.validFrom"
                :file="photo"
                :alt="photo.name"
                class="h-48 w-full object-cover"
              />
            </figure>
          </div>

          <section v-if="ingredients.length" class="mt-6">
            <h2 class="font-display text-xl">Ingredients</h2>
            <ul class="mt-2 flex flex-col gap-1 pl-1">
              <li v-for="(line, i) in ingredients" :key="i" class="flex gap-2">
                <span class="opacity-60">·</span>
                <span>{{ line }}</span>
              </li>
            </ul>
          </section>

          <section v-if="steps.length" class="mt-6">
            <h2 class="font-display text-xl">Method</h2>
            <ol class="mt-2 flex flex-col gap-2">
              <li v-for="(step, i) in steps" :key="i" class="flex gap-3">
                <span class="font-display opacity-70">{{ i + 1 }}.</span>
                <span class="whitespace-pre-line">{{ step }}</span>
              </li>
            </ol>
          </section>

          <section v-if="notes" class="mt-6">
            <h2 class="font-display text-xl">Notes</h2>
            <p class="mt-2 whitespace-pre-line">{{ notes }}</p>
          </section>

          <section v-if="reflections" class="mt-6">
            <h2 class="font-display text-xl">Reflections</h2>
            <p class="mt-2 whitespace-pre-line">{{ reflections }}</p>
          </section>

          <p v-if="!ingredients.length && !steps.length" class="mt-6 text-sm italic opacity-60">
            This recipe has no ingredients or steps written yet.
          </p>
        </template>
        <div v-else class="skeleton h-64 w-full"></div>
      </div>
    </div>

    <div class="flex flex-wrap gap-2">
      <button class="btn btn-primary" data-testid="print-now" @click="print">Print or save as PDF</button>
      <button class="btn btn-ghost" @click="emit('close')">Close</button>
    </div>
  </div>
</template>
