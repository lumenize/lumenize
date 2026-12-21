<script setup lang="ts">
import Flower from '~icons/lucide/flower';
import Sun from '~icons/lucide/sun';
import Leaf from '~icons/lucide/leaf';
import Snowflake from '~icons/lucide/snowflake';

defineProps<{ season: string; iconClass?: string }>();
</script>

<template>
  <Flower v-if="season === 'spring'" :class="iconClass" />
  <Sun v-else-if="season === 'summer'" :class="iconClass" />
  <Leaf v-else-if="season === 'autumn'" :class="iconClass" />
  <Snowflake v-else :class="iconClass" />
</template>
