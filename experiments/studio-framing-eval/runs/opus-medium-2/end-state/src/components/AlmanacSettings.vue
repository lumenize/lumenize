<script setup lang="ts">
import { Modal } from '@lumenize/ui';
import { store } from '../nebula';

defineProps<{ almanacId: string; canWrite: boolean }>();
const emit = defineEmits<{ close: [] }>();
</script>

<template>
  <Modal @close="emit('close')">
    <div class="modal-box">
      <h3 class="text-xl font-semibold">About this almanac</h3>
      <div v-if="store.resources.Almanac[almanacId]?.value" class="mt-4 flex flex-col gap-4">
        <label class="flex flex-col gap-1">
          <span class="text-sm">Name</span>
          <input v-model="store.resources.Almanac[almanacId].value.name" class="input w-full" :disabled="!canWrite" />
        </label>
        <fieldset class="flex flex-col gap-2">
          <legend class="mb-1 text-sm">Hemisphere</legend>
          <label class="flex items-center gap-2">
            <input v-model="store.resources.Almanac[almanacId].value.hemisphere" type="radio" value="northern" class="radio radio-primary" :disabled="!canWrite" />
            Northern — spring is March to May
          </label>
          <label class="flex items-center gap-2">
            <input v-model="store.resources.Almanac[almanacId].value.hemisphere" type="radio" value="southern" class="radio radio-primary" :disabled="!canWrite" />
            Southern — spring is September to November
          </label>
          <p class="text-sm italic text-base-content/60">This decides which season today belongs to. Recipes stay in the season you put them in.</p>
        </fieldset>
      </div>
      <form method="dialog" class="modal-action">
        <button class="btn">Done</button>
      </form>
    </div>
  </Modal>
</template>
