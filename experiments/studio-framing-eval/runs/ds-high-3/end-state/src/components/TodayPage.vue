<script setup lang="ts">
import { computed } from 'vue';
import { seasonOf } from '../stages';
import { hemisphere } from '../hemisphere';
import SeasonCard from './SeasonCard.vue';
import SeasonedRecipes from './SeasonedRecipes.vue';

/* Today: where an almanac opens. A word about this season, and what is resting nearby —
   this season's things first, then the rest of the almanac, gently, so nothing is hidden. */
const props = defineProps<{ ids: string[] }>();
const emit = defineEmits<{ open: [id: string] }>();

const today = new Date();
const thisSeason = computed(() => seasonOf(today, hemisphere.value));
</script>

<template>
  <div class="flex flex-col gap-8">
    <SeasonCard />
    <SeasonedRecipes :ids="props.ids" :season="thisSeason" @open="(id) => emit('open', id)" />
  </div>
</template>
