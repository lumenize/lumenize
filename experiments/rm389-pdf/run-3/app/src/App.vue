<script setup lang="ts">
import { onMounted, onUnmounted, watch } from 'vue';
import { AppChat } from '@lumenize/ui';
import { store } from './nebula';
import { go, syncFromUrl, view } from './route';
import RecipeList from './components/RecipeList.vue';
import RecipeDetail from './components/RecipeDetail.vue';
import RecipeForm from './components/RecipeForm.vue';
import PrintPreview from './components/PrintPreview.vue';

onMounted(() => addEventListener('popstate', syncFromUrl));
onUnmounted(() => removeEventListener('popstate', syncFromUrl));

// The open chat rides the URL, so a shared link opens it and Back returns to the one before.
watch(
  () => view.value.chat,
  (id) => {
    if (id === (new URLSearchParams(location.search).get('chat') ?? undefined)) return; // Back or Forward put it there
    go({ chat: id });
  },
);
</script>

<template>
  <div class="min-h-dvh bg-base-200 text-base-content">
    <div class="mx-auto max-w-6xl p-4 md:p-8">
      <header class="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <h1 class="font-display text-2xl md:text-3xl">My Recipes</h1>
        <button
          class="btn btn-primary btn-sm"
          @click="go({ creating: true, editing: false, print: false, recipe: undefined })"
        >
          Add a recipe
        </button>
      </header>

      <div class="grid gap-4 md:grid-cols-[15rem_minmax(0,1fr)] lg:grid-cols-[15rem_minmax(0,1fr)_20rem]">
        <div class="print:hidden">
          <RecipeList />
        </div>

        <main class="min-w-0">
          <!-- A new recipe -->
          <RecipeForm v-if="view.creating" />

          <!-- Editing the open recipe. The form copies the recipe in as it opens, so it mounts
               only once the recipe has arrived. -->
          <template v-else-if="view.recipe && view.editing">
            <div v-if="store.resources.Recipe[view.recipe]?.readError" role="alert" class="alert alert-warning">
              <span>You cannot see this recipe.</span>
            </div>
            <div v-else-if="!store.resources.Recipe[view.recipe]?.value" class="skeleton h-64 w-full rounded-box"></div>
            <RecipeForm v-else :id="view.recipe" />
          </template>

          <!-- The print preview of the open recipe -->
          <PrintPreview v-else-if="view.recipe && view.print" :id="view.recipe" />

          <!-- The open recipe -->
          <RecipeDetail v-else-if="view.recipe" :id="view.recipe" />

          <!-- Nothing open yet -->
          <div v-else class="card bg-base-100 shadow-sm print:hidden">
            <div class="card-body items-start gap-2">
              <h2 class="font-display text-xl">Pick a recipe, or add a new one</h2>
              <p class="opacity-70">
                Your recipes sit beside this. Open one to cook from it, fix it when you learn something, or
                print it.
              </p>
            </div>
          </div>
        </main>

        <!-- The chat with the app's agent, beside the page. It stays out of a printed sheet. -->
        <aside class="min-w-0 print:hidden">
          <div class="card h-[70dvh] bg-base-100 shadow-sm lg:h-[calc(100dvh-8rem)]">
            <div class="card-body min-h-0 p-2">
              <AppChat v-model:chat="view.chat" />
            </div>
          </div>
        </aside>
      </div>
    </div>
  </div>
</template>
