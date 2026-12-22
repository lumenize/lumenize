<script setup lang="ts">
import { computed } from 'vue';
import { client, store } from '../nebula';
import EntryCard from './EntryCard.vue';

/** Someone else's almanac that I may read — Grandma's, shared with a grandchild. */
const props = defineProps<{ nodeId: string; label: string }>();

// A grant of `read` is read-only; someone who administers the workspace may do everything.
const readOnly = computed(() => client.resources.permissionAt(props.nodeId) === 'read');

const entries = computed(() => store.queryCurrent({ typeName: 'Entry', nodeId: props.nodeId }));
const ids = computed(() => entries.value?.ids);
const readError = computed(() => entries.value?.readError);
</script>

<template>
  <section class="flex flex-col gap-3">
    <div class="flex items-center gap-2">
      <h2 class="text-lg font-semibold break-words">{{ label }}</h2>
      <span v-if="readOnly" class="text-xs text-base-content/50">read-only</span>
    </div>

    <div v-if="readError" role="alert" class="alert alert-warning">
      You can't see {{ label }} right now.
    </div>
    <div v-else-if="ids === undefined" class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <div class="skeleton h-24"></div>
      <div class="skeleton h-24"></div>
    </div>
    <p v-else-if="ids.length === 0" class="text-sm text-base-content/60">Nothing in here yet.</p>
    <div v-else class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <EntryCard v-for="id in ids" :key="id" :id="id" shared />
    </div>
  </section>
</template>
