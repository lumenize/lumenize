<script setup lang="ts">
import { computed } from 'vue';
import { isPermissionDeniedError } from '@lumenize/resources/frontend';
import Sun from '~icons/lucide/sun';
import Lightbulb from '~icons/lucide/lightbulb';
import Leaf from '~icons/lucide/leaf';
import { useAlmanac } from '../almanac';
import { params, go } from '../url';
import TodayView from './TodayView.vue';
import InspirationView from './InspirationView.vue';
import SeasonView from './SeasonView.vue';

const props = defineProps<{ nodeId: string }>();
const { almanacs, recipes } = useAlmanac(() => props.nodeId);

/** Three ways in; Today is where the almanac opens. */
const view = computed(() => {
  const v = params.value.get('view');
  return v === 'inspiration' || v === 'season' ? v : 'today';
});
const ways = [
  { key: 'today', label: 'Today', icon: Sun },
  { key: 'inspiration', label: 'Inspiration', icon: Lightbulb },
  { key: 'season', label: 'Season', icon: Leaf },
] as const;
</script>

<template>
  <div class="flex flex-col gap-6">
    <nav role="tablist" aria-label="Ways into the almanac" class="tabs tabs-box self-center sm:self-start">
      <button
        v-for="w in ways"
        :key="w.key"
        role="tab"
        class="tab gap-2"
        :class="{ 'tab-active': view === w.key }"
        :aria-selected="view === w.key"
        @click="go({ view: w.key === 'today' ? null : w.key })"
      >
        <component :is="w.icon" class="size-4" /> {{ w.label }}
      </button>
    </nav>

    <div v-if="isPermissionDeniedError(recipes.readError) || isPermissionDeniedError(almanacs.readError)" role="alert" class="alert alert-warning">
      This almanac is private, and you have not been given a key to it.
    </div>
    <div v-else-if="recipes.readError" role="alert" class="alert alert-error">{{ recipes.readError.message }}</div>
    <div v-else-if="almanacs.ids === undefined || recipes.ids === undefined" class="flex flex-col gap-4">
      <div class="skeleton h-24 w-full"></div>
      <div class="skeleton h-40 w-full"></div>
    </div>
    <template v-else>
      <TodayView v-if="view === 'today'" :node-id="nodeId" />
      <InspirationView v-else-if="view === 'inspiration'" :node-id="nodeId" />
      <SeasonView v-else :node-id="nodeId" />
    </template>
  </div>
</template>
