<!-- TodoForm.vue — copies the todo in, and Save commits every field in one transaction -->
<script setup lang="ts">
import { ref } from 'vue';
import { isTransactionRefusedError } from '@lumenize/resources/frontend';
import { client } from './nebula';

const props = defineProps<{
  id: string;
  todo: { value: { title: string; description?: string; status?: 'open' | 'done' }; meta: { validFrom: string } };
}>();
const emit = defineEmits<{ close: [] }>();

// Copied once, as the form opens. An edit someone else saves meanwhile leaves these fields alone.
const title = ref(props.todo.value.title);
const description = ref(props.todo.value.description ?? '');
const status = ref(props.todo.value.status ?? 'open');
// The version the fields were copied from, which Save names.
let copiedFrom = props.todo.meta.validFrom;
const error = ref<string>();

async function save() {
  try {
    await client.resources.transaction({
      [props.id]: {
        op: 'update', typeName: 'todo', ifUnchangedSince: copiedFrom,
        value: { title: title.value, description: description.value, status: status.value },
      },
    });
    emit('close');
  } catch (err) {
    if (isTransactionRefusedError(err) && err.latestMoment) {
      // Someone else saved first. Keep what was typed, and name their version, so the next Save replaces it.
      copiedFrom = err.latestMoment;
      error.value = 'Someone else saved this while you were editing. Save again to replace it, or Cancel to keep theirs.';
    } else {
      error.value = (err as Error).message;
    }
  }
}
</script>

<template>
  <form @submit.prevent="save">
    <input v-model="title" class="input" data-testid="todo-title" />
    <textarea v-model="description" class="textarea"></textarea>
    <select v-model="status" class="select">
      <option value="open">Open</option>
      <option value="done">Done</option>
    </select>
    <p v-if="error" role="alert" class="text-error" data-testid="todo-error">{{ error }}</p>
    <button type="submit" class="btn btn-primary" data-testid="todo-save">Save</button>
    <button type="button" class="btn btn-ghost" data-testid="todo-cancel" @click="emit('close')">Cancel</button>
  </form>
</template>
