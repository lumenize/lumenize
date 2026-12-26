<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { Modal, FileImage } from '@lumenize/ui';
import { store } from '../nebula';
import Printer from '~icons/lucide/printer';

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ close: [] }>();

// Escape and the dialog's own close both take the preview out of the URL. The Modal
// emits `close` too, and this is the belt to that pair of braces.
let dialog: HTMLDialogElement | null = null;
const onDialogClose = () => emit('close');
onMounted(() => {
  dialog = document.querySelector('dialog.modal');
  dialog?.addEventListener('close', onDialogClose);
  dialog?.addEventListener('cancel', onDialogClose);
});
onUnmounted(() => {
  dialog?.removeEventListener('close', onDialogClose);
  dialog?.removeEventListener('cancel', onDialogClose);
});

// What goes on the page. The cook's own notes, reflections, people and place stay
// out unless they tick them here.
const withNotes = ref(false);
const withReflections = ref(false);
const withPeople = ref(false);
const withPlace = ref(false);

const recipe = computed(() => store.resources.Recipe[props.id]?.value);
const validFrom = computed(() => store.resources.Recipe[props.id]?.meta.validFrom);

const ingredients = computed(() => (recipe.value?.ingredients ?? []).filter((s) => s.trim()));
const steps = computed(() => (recipe.value?.steps ?? []).filter((s) => s.trim()));
const people = computed(() => (recipe.value?.people ?? []).filter((s) => s.trim()));

function print() {
  window.print();
}
</script>

<template>
  <Modal @close="emit('close')">
    <div class="modal-box max-w-3xl">
      <div class="print-hide flex flex-wrap items-center gap-2">
        <h3 class="font-display text-lg font-bold">Print preview</h3>
        <div class="flex-1"></div>
        <button class="btn btn-primary btn-sm gap-2" @click="print">
          <Printer class="size-4" /> Print or save as PDF
        </button>
      </div>

      <fieldset class="print-hide mt-4 rounded-box border border-base-300 bg-base-200/60 p-3">
        <legend class="px-1 text-sm text-base-content/70">What goes on the page</legend>
        <div class="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <label class="flex cursor-pointer items-center gap-2">
            <input v-model="withNotes" type="checkbox" class="checkbox checkbox-sm" /> My notes
          </label>
          <label class="flex cursor-pointer items-center gap-2">
            <input v-model="withReflections" type="checkbox" class="checkbox checkbox-sm" /> My reflections
          </label>
          <label class="flex cursor-pointer items-center gap-2">
            <input v-model="withPeople" type="checkbox" class="checkbox checkbox-sm" /> Cooked with
          </label>
          <label class="flex cursor-pointer items-center gap-2">
            <input v-model="withPlace" type="checkbox" class="checkbox checkbox-sm" /> Place
          </label>
        </div>
        <p class="mt-2 text-xs text-base-content/60">
          The title, photos, ingredients and steps are always on the page.
        </p>
      </fieldset>

      <p class="print-hide mt-3 text-xs text-base-content/60">
        In the print dialog, choose “Save as PDF” to keep a copy you can send to a friend.
      </p>

      <div class="print-wrap mt-4 rounded-box bg-base-200 p-3">
        <div v-if="!recipe" class="skeleton h-64 w-full"></div>
        <div v-else class="print-page mx-auto max-w-2xl bg-base-100 p-6 shadow-sm">
          <h1 class="font-display text-3xl font-bold break-words">{{ recipe.title || 'Untitled recipe' }}</h1>

          <div v-if="recipe.photos.length" class="mt-4 grid grid-cols-2 gap-3">
            <FileImage
              v-for="photo in recipe.photos"
              :key="photo.id"
              :resource="id"
              :valid-from="validFrom"
              :file="photo"
              :alt="photo.name"
              class="h-40 w-full rounded-box object-cover"
            />
          </div>

          <div v-if="ingredients.length" class="mt-6">
            <h2 class="font-display text-xl font-semibold">Ingredients</h2>
            <ul class="mt-2 list-disc space-y-1 pl-5">
              <li v-for="(item, i) in ingredients" :key="i" class="break-words">{{ item }}</li>
            </ul>
          </div>

          <div v-if="steps.length" class="mt-6">
            <h2 class="font-display text-xl font-semibold">Steps</h2>
            <ol class="mt-2 list-decimal space-y-2 pl-5">
              <li v-for="(step, i) in steps" :key="i" class="whitespace-pre-wrap break-words">{{ step }}</li>
            </ol>
          </div>

          <div v-if="withNotes && recipe.notes?.trim()" class="mt-6">
            <h2 class="font-display text-xl font-semibold">My notes</h2>
            <p class="mt-2 whitespace-pre-wrap break-words">{{ recipe.notes }}</p>
          </div>

          <div v-if="withReflections && recipe.reflections?.trim()" class="mt-6">
            <h2 class="font-display text-xl font-semibold">My reflections</h2>
            <p class="mt-2 whitespace-pre-wrap break-words">{{ recipe.reflections }}</p>
          </div>

          <div v-if="withPeople && people.length" class="mt-6">
            <h2 class="font-display text-xl font-semibold">Cooked with</h2>
            <p class="mt-2 break-words">{{ people.join(', ') }}</p>
          </div>

          <div v-if="withPlace && recipe.place?.trim()" class="mt-6">
            <h2 class="font-display text-xl font-semibold">Place</h2>
            <p class="mt-2 break-words">{{ recipe.place }}</p>
          </div>
        </div>
      </div>

      <form method="dialog" class="modal-action print-hide">
        <button class="btn" @click="emit('close')">Close</button>
      </form>
    </div>
  </Modal>
</template>
