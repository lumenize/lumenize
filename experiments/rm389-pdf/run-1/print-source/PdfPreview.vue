<script setup lang="ts">
// The PDF dialog: pick what goes in, see the page as it will print, then print or save it.
// The sheet that goes on paper is a second copy outside the dialog, shown only by the
// print stylesheet — a dialog in the top layer does not print the way the page does.
import { ref } from 'vue';
import { Modal } from '@lumenize/ui';
import RecipeSheet from './RecipeSheet.vue';

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ close: [] }>();

// The recipe itself always goes in. These four are the person's own, and stay out
// unless they pick them.
const notes = ref(false);
const reflections = ref(false);
const people = ref(false);
const place = ref(false);

function print() {
  window.print();
}
</script>

<template>
  <div class="print-hide">
    <Modal @close="emit('close')">
      <div class="modal-box max-w-3xl">
        <h3 class="font-display text-2xl font-semibold">Save as PDF</h3>
        <p class="mt-1 text-sm opacity-70">
          The recipe goes in. Pick anything else you want beside it.
        </p>

        <div class="mt-4 flex flex-wrap gap-x-6 gap-y-2">
          <label class="label cursor-pointer gap-2">
            <input v-model="notes" type="checkbox" class="checkbox checkbox-primary" />
            <span>My notes</span>
          </label>
          <label class="label cursor-pointer gap-2">
            <input v-model="reflections" type="checkbox" class="checkbox checkbox-primary" />
            <span>Reflections</span>
          </label>
          <label class="label cursor-pointer gap-2">
            <input v-model="people" type="checkbox" class="checkbox checkbox-primary" />
            <span>People</span>
          </label>
          <label class="label cursor-pointer gap-2">
            <input v-model="place" type="checkbox" class="checkbox checkbox-primary" />
            <span>Place</span>
          </label>
        </div>

        <div class="mt-4 max-h-[50vh] overflow-y-auto rounded-box border border-base-300 bg-base-200 p-2">
          <RecipeSheet
            :id="props.id"
            :notes="notes"
            :reflections="reflections"
            :people="people"
            :place="place"
          />
        </div>

        <div class="modal-action">
          <button type="button" class="btn btn-ghost" @click="emit('close')">Close</button>
          <button type="button" class="btn btn-primary" @click="print">Print or save as PDF</button>
        </div>
      </div>
    </Modal>
  </div>

  <!-- What actually goes on paper. Hidden on screen, shown by the print stylesheet. -->
  <div class="print-only">
    <RecipeSheet
      :id="props.id"
      :notes="notes"
      :reflections="reflections"
      :people="people"
      :place="place"
    />
  </div>
</template>
