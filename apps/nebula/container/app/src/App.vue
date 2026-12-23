<script setup lang="ts">
// The page an app starts with: its chat, and nothing else yet. Studio's agent writes the app's own
// page over this one, and keeps the chat in it.
import { onMounted, onUnmounted, ref, watch } from 'vue';
import { AppChat } from '@lumenize/ui';

// The open chat rides the URL, so a shared link opens it and Back returns to the one before.
const readChat = () => new URLSearchParams(location.search).get('chat') ?? undefined;
const chatId = ref(readChat());
watch(chatId, (id) => {
  if (id === readChat()) return; // Back or Forward put it there
  const url = new URL(location.href);
  if (id) url.searchParams.set('chat', id);
  else url.searchParams.delete('chat');
  history.pushState(null, '', url);
});
const onBack = () => { chatId.value = readChat(); };
onMounted(() => addEventListener('popstate', onBack));
onUnmounted(() => removeEventListener('popstate', onBack));
</script>

<template>
  <main class="mx-auto h-dvh max-w-5xl p-4">
    <AppChat v-model:chat="chatId" />
  </main>
</template>
