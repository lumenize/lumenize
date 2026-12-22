<script setup lang="ts">
import { computed } from 'vue';
import { client, store } from '../nebula';

/**
 * Who wrote an entry. The field holds the writer's profile id, so the name is
 * read from their public profile — it stays true the day an almanac is handed
 * down. A recipe written before this held the writer's sub, which is the same
 * person on their own page, so that reads right too.
 */
const props = defineProps<{ writtenBy?: string }>();

const profileId = computed(() => {
  const id = props.writtenBy;
  if (!id) return undefined;
  return id === client.claims.sub ? client.claims.profileId : id;
});

const name = computed(() => {
  const id = profileId.value;
  if (!id) return undefined;
  const profile = store.lmz.profiles[id]?.value;
  return profile?.name ?? profile?.nickname ?? undefined;
});

const who = computed(() => {
  if (name.value) return name.value;
  if (profileId.value && profileId.value === client.claims.profileId) return 'you';
  return 'someone';
});
</script>

<template>
  <span v-if="writtenBy">Kept by {{ who }}</span>
</template>
