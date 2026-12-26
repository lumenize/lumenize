<script setup lang="ts">
// The printable page for one recipe. Used twice: as the preview inside the PDF dialog,
// and as the sheet that goes on paper when the person prints.
import { computed } from 'vue';
import { FileImage } from '@lumenize/ui';
import { store } from '../nebula';

const props = defineProps<{
  id: string;
  notes?: boolean;
  reflections?: boolean;
  people?: boolean;
  place?: boolean;
}>();

const recipe = computed(() => store.resources.Recipe[props.id]?.value);
const validFrom = computed(() => store.resources.Recipe[props.id]?.meta.validFrom ?? '');
</script>

<template>
  <article v-if="recipe" class="print-sheet mx-auto w-full max-w-2xl rounded-box bg-base-100 p-6 text-base-content sm:p-10">
    <h1 class="font-display text-4xl leading-tight font-semibold sm:text-5xl">
      {{ recipe.title || 'Untitled recipe' }}
    </h1>
    <div class="mt-3 h-px w-24 bg-primary"></div>

    <section v-if="recipe.photos?.length" class="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
      <FileImage
        v-for="photo in recipe.photos"
        :key="photo.id"
        :resource="props.id"
        :valid-from="validFrom"
        :file="photo"
        :alt="photo.name"
        class="h-52 w-full rounded-box object-cover"
      />
    </section>

    <section v-if="recipe.ingredients?.length" class="mt-8">
      <h2 class="font-display text-2xl font-semibold">Ingredients</h2>
      <ul class="mt-3 list-disc space-y-1 pl-5">
        <li v-for="(line, i) in recipe.ingredients" :key="i">{{ line }}</li>
      </ul>
    </section>

    <section v-if="recipe.steps?.length" class="mt-8">
      <h2 class="font-display text-2xl font-semibold">Method</h2>
      <ol class="mt-3 list-decimal space-y-2 pl-5">
        <li v-for="(line, i) in recipe.steps" :key="i" class="whitespace-pre-wrap">{{ line }}</li>
      </ol>
    </section>

    <section v-if="props.notes && recipe.notes" class="mt-8">
      <h2 class="font-display text-2xl font-semibold">My notes</h2>
      <p class="mt-3 whitespace-pre-wrap">{{ recipe.notes }}</p>
    </section>

    <section v-if="props.reflections && recipe.reflections" class="mt-8">
      <h2 class="font-display text-2xl font-semibold">Reflections</h2>
      <p class="mt-3 whitespace-pre-wrap">{{ recipe.reflections }}</p>
    </section>

    <section v-if="props.people && recipe.people?.length" class="mt-8">
      <h2 class="font-display text-2xl font-semibold">Cooked with</h2>
      <p class="mt-3">{{ recipe.people.join(', ') }}</p>
    </section>

    <section v-if="props.place && recipe.place" class="mt-8">
      <h2 class="font-display text-2xl font-semibold">Where</h2>
      <p class="mt-3">{{ recipe.place }}</p>
    </section>
  </article>
</template>
