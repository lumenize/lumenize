<script setup lang="ts">
import { computed, ref } from 'vue';
import { FileImage } from '@lumenize/ui';
import { client, store } from '../nebula';
import { go } from '../route';

const props = defineProps<{ id: string }>();

const entry = computed(() => store.resources.Recipe[props.id]);
const readError = computed(() => entry.value?.readError);
const recipe = computed(() => entry.value?.value);

const confirmingDelete = ref(false);
const deleting = ref(false);

async function remove() {
  deleting.value = true;
  try {
    await client.resources.transaction({
      [props.id]: { op: 'delete', typeName: 'Recipe' },
    });
    confirmingDelete.value = false;
    go({ recipe: undefined, print: false, editing: false });
  } catch (err) {
    store.lmz.toasts.push({ message: (err as Error).message, color: 'error' });
  } finally {
    deleting.value = false;
  }
}
</script>

<template>
  <article class="min-w-0">
    <div v-if="readError" role="alert" class="alert alert-warning">
      <span>You cannot see this recipe. {{ readError?.message }}</span>
    </div>

    <div v-else-if="!recipe" class="skeleton h-64 w-full rounded-box"></div>

    <div v-else class="card bg-base-100 shadow-sm">
      <div class="card-body gap-4">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <h1 class="font-display min-w-0 text-3xl break-words md:text-4xl">
            {{ recipe.title || 'Untitled recipe' }}
          </h1>
          <div class="flex flex-wrap gap-2">
            <button class="btn btn-sm" @click="go({ editing: true })">Edit</button>
            <button class="btn btn-sm btn-primary" @click="go({ print: true })">Print or save as PDF</button>
          </div>
        </div>

        <div v-if="recipe.photos.length" class="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <FileImage
            v-for="photo in recipe.photos"
            :key="photo.id"
            :resource="id"
            :valid-from="entry!.meta.validFrom"
            :file="photo"
            :alt="photo.name"
            class="h-40 w-full rounded-box object-cover"
          />
        </div>

        <section v-if="recipe.ingredients.length">
          <h2 class="font-display text-xl">Ingredients</h2>
          <ul class="mt-2 list-disc space-y-1 pl-5">
            <li v-for="(line, i) in recipe.ingredients" :key="i" class="break-words">{{ line }}</li>
          </ul>
        </section>

        <section v-if="recipe.steps.length">
          <h2 class="font-display text-xl">Steps</h2>
          <ol class="mt-2 list-decimal space-y-2 pl-5">
            <li v-for="(line, i) in recipe.steps" :key="i" class="break-words">{{ line }}</li>
          </ol>
        </section>

        <section v-if="recipe.notes">
          <h2 class="font-display text-xl">My notes</h2>
          <p class="mt-2 whitespace-pre-wrap break-words">{{ recipe.notes }}</p>
        </section>

        <section v-if="recipe.reflections">
          <h2 class="font-display text-xl">Reflections</h2>
          <p class="mt-2 whitespace-pre-wrap break-words">{{ recipe.reflections }}</p>
        </section>

        <dl class="grid gap-2 sm:grid-cols-2">
          <div v-if="recipe.people">
            <dt class="text-sm opacity-70">Cooked with</dt>
            <dd class="break-words">{{ recipe.people }}</dd>
          </div>
          <div v-if="recipe.place">
            <dt class="text-sm opacity-70">Place</dt>
            <dd class="break-words">{{ recipe.place }}</dd>
          </div>
        </dl>

        <div class="card-actions justify-end border-t border-base-300 pt-4">
          <button v-if="!confirmingDelete" class="btn btn-ghost btn-sm text-error" @click="confirmingDelete = true">
            Delete
          </button>
          <template v-else>
            <button class="btn btn-ghost btn-sm" @click="confirmingDelete = false">Keep it</button>
            <button class="btn btn-error btn-sm" :disabled="deleting" @click="remove">
              {{ deleting ? 'Deleting…' : 'Yes, delete it' }}
            </button>
          </template>
        </div>
      </div>
    </div>
  </article>
</template>
