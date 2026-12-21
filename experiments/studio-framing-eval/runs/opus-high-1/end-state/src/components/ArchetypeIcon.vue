<script setup lang="ts">
import Sparkles from '~icons/lucide/sparkles';
import Leaf from '~icons/lucide/leaf';
import Feather from '~icons/lucide/feather';
import Footprints from '~icons/lucide/footprints';
import Users from '~icons/lucide/users';
import PartyPopper from '~icons/lucide/party-popper';
import Telescope from '~icons/lucide/telescope';
import Moon from '~icons/lucide/moon';

defineProps<{ archetype: string; iconClass?: string }>();
</script>

<template>
  <Sparkles v-if="archetype === 'dream'" :class="iconClass" />
  <Leaf v-else-if="archetype === 'grow'" :class="iconClass" />
  <Feather v-else-if="archetype === 'drift'" :class="iconClass" />
  <Footprints v-else-if="archetype === 'roam'" :class="iconClass" />
  <Users v-else-if="archetype === 'gather'" :class="iconClass" />
  <PartyPopper v-else-if="archetype === 'celebrate'" :class="iconClass" />
  <Telescope v-else-if="archetype === 'explore'" :class="iconClass" />
  <Moon v-else :class="iconClass" />
</template>
