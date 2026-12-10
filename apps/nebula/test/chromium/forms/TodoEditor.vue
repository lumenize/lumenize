<!-- TodoEditor.vue — mounts the form only once the todo has arrived -->
<script setup lang="ts">
import { ref } from 'vue';
import { store } from './nebula';
import TodoForm from './TodoForm.vue';

defineProps<{ id: string }>();
const editing = ref(false);
</script>

<template>
  <div v-if="store.resources.todo[id]?.readError" role="alert" class="alert alert-warning">
    {{ store.resources.todo[id].readError.message }}
  </div>
  <div v-else-if="!store.resources.todo[id]?.value" class="skeleton h-24"></div>
  <TodoForm v-else-if="editing" :id="id" :todo="store.resources.todo[id]" @close="editing = false" />
  <button v-else class="btn" @click="editing = true">Edit</button>
</template>
