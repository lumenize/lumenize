<script setup lang="ts">
import Sprout from '~icons/lucide/sprout';
import Sun from '~icons/lucide/sun';
import Leaf from '~icons/lucide/leaf';
import Snowflake from '~icons/lucide/snowflake';
import type { Season } from '../almanac';

defineProps<{ season: Season }>();
</script>

<template>
  <Sprout v-if="season === 'spring'" />
  <Sun v-else-if="season === 'summer'" />
  <Leaf v-else-if="season === 'autumn'" />
  <Snowflake v-else />
</template>
