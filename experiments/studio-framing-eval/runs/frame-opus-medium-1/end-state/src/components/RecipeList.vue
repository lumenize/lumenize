<script setup lang="ts">
import { computed, ref } from 'vue';
import { isPermissionDeniedError } from '@lumenize/resources/frontend';
import BookHeart from '~icons/lucide/book-heart';
import Plus from '~icons/lucide/plus';
import { client, store } from '../nebula';
import { go } from '../nav';
import { ensureMyAlmanac, mayBeginAlmanac, myAlmanacNodeId } from '../almanac';

const myNode = computed(() => myAlmanacNodeId());
const recipes = computed(() => (myNode.value ? store.queryCurrent({ typeName: 'Recipe', nodeId: myNode.value }) : undefined));
const sorted = computed(() => {
  const ids = recipes.value?.ids;
  return ids && [...ids].sort((a, b) =>
    (store.resources.Recipe[a]?.value?.title ?? '').localeCompare(store.resources.Recipe[b]?.value?.title ?? ''));
});
/** Someone with no almanac yet who may begin one sees the welcome; anyone else is told. */
const mayBegin = computed(() => mayBeginAlmanac());

const myName = computed(() => {
  const p = store.lmz.profiles[client.claims.profileId]?.value;
  return p?.name ?? p?.nickname ?? null;
});

const adding = ref(false);
const title = ref('');
const writtenBy = ref('');
const cameFrom = ref('');
const error = ref<string>();

async function add() {
  if (!title.value.trim()) return;
  const id = crypto.randomUUID();
  try {
    const nodeId = await ensureMyAlmanac();
    await client.resources.transaction({
      [id]: {
        op: 'create', typeName: 'Recipe', nodeId,
        value: {
          title: title.value.trim(),
          ingredients: '', method: '', tricks: '',
          writtenBy: writtenBy.value.trim(),
          cameFrom: cameFrom.value.trim(),
          keptBy: client.claims.profileId,
          keptSince: new Date().toISOString(),
        },
      },
    });
    go({ recipe: id });
  } catch (err) {
    error.value = (err as Error).message;
  }
}
</script>

<template>
  <section class="flex flex-col gap-6">
    <div>
      <h1 class="text-3xl">{{ myName ? `${myName}'s recipes` : 'Your recipes' }}</h1>
      <p class="mt-1 text-base-content/70">The dishes you come back to, season after season.</p>
    </div>

    <template v-if="!myNode">
      <div v-if="mayBegin === undefined" class="skeleton h-20 w-full"></div>
      <div v-else-if="mayBegin && !adding" class="card bg-base-200">
        <div class="card-body items-center text-center">
          <BookHeart class="size-10 text-primary" />
          <p class="max-w-sm">This is your own almanac, and nothing is written in it yet. Perhaps start with a dish someone dear to you used to make.</p>
        </div>
      </div>
      <div v-else-if="!mayBegin" role="alert" class="alert alert-warning">
        You don't have an almanac here yet. Ask the person who looks after this workspace to make one for you.
      </div>
    </template>
    <template v-else>
      <div v-if="isPermissionDeniedError(recipes?.readError)" role="alert" class="alert alert-warning">
        This almanac isn't open to you. Ask the person who keeps it to let you in.
      </div>
      <div v-else-if="recipes?.readError" role="alert" class="alert alert-error">{{ recipes.readError.message }}</div>
      <div v-else-if="sorted === undefined" class="flex flex-col gap-3">
        <div class="skeleton h-20 w-full"></div>
        <div class="skeleton h-20 w-full"></div>
      </div>
      <div v-else-if="sorted.length === 0 && !adding" class="card bg-base-200">
        <div class="card-body items-center text-center">
          <BookHeart class="size-10 text-primary" />
          <p class="max-w-sm">Nothing written here yet. Perhaps start with a dish someone dear to you used to make.</p>
        </div>
      </div>
      <ul v-else class="flex flex-col gap-3">
        <li v-for="id in sorted" :key="id">
          <a
            :href="`?recipe=${id}`"
            class="card bg-base-200 transition hover:bg-base-300"
            @click.prevent="go({ recipe: id })"
          >
            <div class="card-body gap-1 p-5">
              <h2 class="text-xl break-words">{{ store.resources.Recipe[id]?.value?.title }}</h2>
              <p v-if="store.resources.Recipe[id]?.value?.writtenBy || store.resources.Recipe[id]?.value?.cameFrom" class="text-sm text-base-content/70 break-words">
                <template v-if="store.resources.Recipe[id]?.value?.writtenBy">From {{ store.resources.Recipe[id]?.value?.writtenBy }}</template>
                <template v-if="store.resources.Recipe[id]?.value?.writtenBy && store.resources.Recipe[id]?.value?.cameFrom"> · </template>
                <template v-if="store.resources.Recipe[id]?.value?.cameFrom">{{ store.resources.Recipe[id]?.value?.cameFrom }}</template>
              </p>
            </div>
          </a>
        </li>
      </ul>
    </template>

    <template v-if="myNode ? sorted !== undefined : mayBegin">
      <form v-if="adding" class="card bg-base-200" @submit.prevent="add">
        <div class="card-body gap-3">
          <h2 class="text-xl">A new recipe</h2>
          <label class="flex flex-col gap-1">
            <span class="text-sm">What is it called?</span>
            <input v-model="title" class="input w-full" placeholder="Grandma's plum cake" required />
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-sm">Who wrote it?</span>
            <input v-model="writtenBy" class="input w-full" placeholder="Grandma" />
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-sm">Where did it come from?</span>
            <input v-model="cameFrom" class="input w-full" placeholder="Her old handwritten card" />
          </label>
          <p v-if="error" role="alert" class="text-error text-sm">{{ error }}</p>
          <div class="flex flex-wrap gap-2">
            <button type="submit" class="btn btn-primary">Keep it</button>
            <button type="button" class="btn btn-ghost" @click="adding = false">Not now</button>
          </div>
        </div>
      </form>
      <button v-else class="btn btn-primary self-start" @click="adding = true">
        <Plus class="size-4" /> Add a recipe
      </button>
    </template>
  </section>
</template>
