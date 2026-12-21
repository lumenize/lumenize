<script setup lang="ts">
import { ref } from 'vue';
import { client, store } from '../nebula';
import type { Hemisphere } from '../almanac';

const props = defineProps<{ nodeId: string }>();

const profile = store.lmz.profiles[client.claims.profileId]?.value;
const first = (profile?.name ?? profile?.nickname ?? '').split(' ')[0];
const name = ref(first ? `${first}'s almanac` : 'My almanac');
const hemisphere = ref<Hemisphere>('northern');
const saving = ref(false);
const error = ref<string>();

async function begin() {
  saving.value = true;
  error.value = undefined;
  try {
    await client.resources.transaction({
      [crypto.randomUUID()]: {
        op: 'create', typeName: 'Almanac', nodeId: props.nodeId,
        value: { name: name.value.trim() || 'My almanac', hemisphere: hemisphere.value },
      },
    });
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <form class="card mx-auto max-w-lg bg-base-100" @submit.prevent="begin">
    <div class="card-body gap-4">
      <h2 class="card-title text-2xl">Let's begin your almanac</h2>
      <p class="text-base-content/70">Two small things, and then it's yours to fill at your own pace.</p>
      <label class="flex flex-col gap-1">
        <span class="text-sm">What shall we call it?</span>
        <input v-model="name" class="input w-full" />
      </label>
      <fieldset class="flex flex-col gap-2">
        <legend class="mb-1 text-sm">Where in the world do you keep it?</legend>
        <label class="flex items-center gap-2">
          <input v-model="hemisphere" type="radio" value="northern" class="radio radio-primary" />
          Northern half — spring arrives in March
        </label>
        <label class="flex items-center gap-2">
          <input v-model="hemisphere" type="radio" value="southern" class="radio radio-primary" />
          Southern half — spring arrives in September
        </label>
      </fieldset>
      <p v-if="error" role="alert" class="text-sm text-error">{{ error }}</p>
      <button class="btn btn-primary" type="submit" :disabled="saving">Open the first page</button>
    </div>
  </form>
</template>
