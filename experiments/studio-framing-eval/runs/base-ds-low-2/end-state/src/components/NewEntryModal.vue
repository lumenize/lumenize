<script setup lang="ts">
import { ref } from 'vue';
import { Modal } from '@lumenize/ui';
import { client } from '../nebula';

const props = defineProps<{ almanacNodeId: string }>();
const emit = defineEmits<{ close: []; created: [id: string] }>();

const title = ref('');
const by = ref('');
const from = ref('');
const error = ref<string>();
const saving = ref(false);

async function writeItDown() {
  const name = title.value.trim();
  if (!name) {
    error.value = 'Give it a name first — whatever you would call it in the margin.';
    return;
  }
  saving.value = true;
  error.value = undefined;
  const id = crypto.randomUUID();
  try {
    await client.resources.transaction({
      [id]: {
        op: 'create',
        typeName: 'Entry',
        nodeId: props.almanacNodeId,
        value: {
          kind: 'recipe',
          title: name,
          stage: 'imagining',
          stageHistory: [{ stage: 'imagining', since: new Date() }],
          ...(by.value.trim() ? { by: by.value.trim() } : {}),
          ...(from.value.trim() ? { from: from.value.trim() } : {}),
        },
      },
    });
    emit('created', id);
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Modal @close="emit('close')">
    <div class="modal-box max-w-lg">
      <h3 class="text-xl">Write one down</h3>
      <p class="mt-1 text-sm text-base-content/70">
        It starts out in <em>Imagine</em>. It can stay there as long as it likes.
      </p>

      <form class="mt-5 flex flex-col gap-4" @submit.prevent="writeItDown">
        <label class="flex flex-col gap-1">
          <span class="text-sm text-base-content/70">What is it called?</span>
          <input v-model="title" class="input w-full" placeholder="Grandma's apple cake" autofocus />
        </label>

        <div class="flex flex-col gap-4 sm:flex-row">
          <label class="flex min-w-0 flex-1 flex-col gap-1">
            <span class="text-sm text-base-content/70">Who wrote it down?</span>
            <input v-model="by" class="input w-full" placeholder="Grandma" />
          </label>
          <label class="flex min-w-0 flex-1 flex-col gap-1">
            <span class="text-sm text-base-content/70">Where it came from</span>
            <input v-model="from" class="input w-full" placeholder="the tin on the shelf" />
          </label>
        </div>

        <p v-if="error" role="alert" class="text-sm text-error">{{ error }}</p>

        <div class="modal-action">
          <button type="button" class="btn btn-ghost" @click="emit('close')">Not now</button>
          <button type="submit" class="btn btn-primary" :disabled="saving">
            {{ saving ? 'Writing…' : 'Write it down' }}
          </button>
        </div>
      </form>
    </div>
  </Modal>
</template>
