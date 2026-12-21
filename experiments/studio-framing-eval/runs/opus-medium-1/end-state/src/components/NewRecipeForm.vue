<script setup lang="ts">
import { ref } from 'vue';
import { client, store } from '../nebula';
import { go } from '../url';

const props = defineProps<{ nodeId: string }>();
const emit = defineEmits<{ close: [] }>();

const profile = store.lmz.profiles[client.claims.profileId]?.value;
const title = ref('');
const writtenBy = ref(profile?.name ?? profile?.nickname ?? '');
const cameFrom = ref('');
const saving = ref(false);
const error = ref<string>();

async function save() {
  if (!title.value.trim()) {
    error.value = 'Give it a name first.';
    return;
  }
  saving.value = true;
  error.value = undefined;
  const id = crypto.randomUUID();
  try {
    await client.resources.transaction({
      [id]: {
        op: 'create', typeName: 'Recipe', nodeId: props.nodeId,
        value: {
          title: title.value.trim(),
          writtenBy: writtenBy.value.trim() || 'Me',
          ...(cameFrom.value.trim() ? { cameFrom: cameFrom.value.trim() } : {}),
          stage: 'imagining',
          history: [{ stage: 'imagining', arrivedAt: new Date() }],
        },
      },
    });
    emit('close');
    go({ recipe: id });
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <form class="card bg-base-100" @submit.prevent="save">
    <div class="card-body gap-4 p-5">
      <h2 class="text-lg font-semibold">A new recipe to imagine</h2>
      <label class="flex flex-col gap-1">
        <span class="text-sm">What is it called?</span>
        <input v-model="title" class="input w-full" placeholder="Grandma's apple pie" />
      </label>
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label class="flex flex-col gap-1">
          <span class="text-sm">Who wrote it?</span>
          <input v-model="writtenBy" class="input w-full" placeholder="Grandma Rose" />
        </label>
        <label class="flex flex-col gap-1">
          <span class="text-sm">Where did it come from? <span class="text-base-content/50">(if you like)</span></span>
          <input v-model="cameFrom" class="input w-full" placeholder="Her recipe box, the blue card" />
        </label>
      </div>
      <p v-if="error" role="alert" class="text-error text-sm">{{ error }}</p>
      <div class="flex flex-wrap justify-end gap-2">
        <button type="button" class="btn btn-ghost" @click="emit('close')">Never mind</button>
        <button type="submit" class="btn btn-primary" :disabled="saving">Add it</button>
      </div>
    </div>
  </form>
</template>
