<script setup lang="ts">
import { computed } from 'vue';
import { store } from '../nebula';
import { RECIPES_NODE_ID } from '../ontology';
import { go, view } from '../route';

// Every recipe lives under the app's `recipes` node, so one query finds them all.
const recipes = store.queryCurrent({ typeName: 'Recipe', nodeId: RECIPES_NODE_ID, allowScan: true });

const readError = computed(() => recipes.readError);

const sorted = computed(() => {
  const ids = recipes.ids;
  if (!ids) return undefined;
  return [...ids].sort((a, b) => {
    const ta = store.resources.Recipe[a]?.value?.title ?? '';
    const tb = store.resources.Recipe[b]?.value?.title ?? '';
    return ta.localeCompare(tb);
  });
});
</script>

<template>
  <aside class="min-w-0">
    <h2 class="font-display text-lg">All recipes</h2>

    <div v-if="readError" role="alert" class="alert alert-warning mt-2 text-sm">
      <span>You cannot see the recipes here. {{ readError?.message }}</span>
    </div>
    <div v-else-if="!sorted" class="skeleton mt-2 h-24 w-full"></div>
    <p v-else-if="sorted.length === 0" class="mt-2 text-sm opacity-70">No recipes yet.</p>
    <ul v-else class="menu mt-2 w-full rounded-box bg-base-100 p-1">
      <li v-for="id in sorted" :key="id">
        <button
          :class="{ 'menu-active': view.recipe === id }"
          @click="go({ recipe: id, print: false, editing: false })"
        >
          <span class="truncate">{{ store.resources.Recipe[id]?.value?.title || 'Untitled recipe' }}</span>
        </button>
      </li>
    </ul>
  </aside>
</template>
