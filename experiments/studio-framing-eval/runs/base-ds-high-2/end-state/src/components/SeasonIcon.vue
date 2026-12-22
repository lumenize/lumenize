<script setup lang="ts">
import Sprout from '~icons/lucide/sprout';
import Sun from '~icons/lucide/sun';
import Leaf from '~icons/lucide/leaf';
import Snowflake from '~icons/lucide/snowflake';

defineProps<{ season: string }>();
</script>

<template>
  <Sprout v-if="season === 'spring'" class="size-4 shrink-0" />
  <Sun v-else-if="season === 'summer'" class="size-4 shrink-0" />
  <Leaf v-else-if="season === 'autumn'" class="size-4 shrink-0" />
  <Snowflake v-else class="size-4 shrink-0" />
</template>
