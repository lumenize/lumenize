<script setup lang="ts">
import Sparkles from '~icons/lucide/sparkles';
import BookOpen from '~icons/lucide/book-open';
import CookingPot from '~icons/lucide/cooking-pot';
import Heart from '~icons/lucide/heart';
import Feather from '~icons/lucide/feather';
import type { Stage } from '../almanac';

defineProps<{ stage: Stage }>();
</script>

<template>
  <Sparkles v-if="stage === 'imagining'" />
  <BookOpen v-else-if="stage === 'learning'" />
  <CookingPot v-else-if="stage === 'preparing'" />
  <Heart v-else-if="stage === 'remembering'" />
  <Feather v-else />
</template>
