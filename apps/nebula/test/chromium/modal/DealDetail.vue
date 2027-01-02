<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { Modal } from '@lumenize/ui';

// The open deal rides the URL, so a shared link opens it and Back closes it.
const readDeal = () => new URLSearchParams(location.search).get('deal');
const dealId = ref(readDeal());
const onBack = () => { dealId.value = readDeal(); };
onMounted(() => addEventListener('popstate', onBack));
onUnmounted(() => removeEventListener('popstate', onBack));

/** Escape or Close: take the parameter out of the URL, which takes the Modal away. */
function closeDeal() {
  const url = new URL(location.href);
  url.searchParams.delete('deal');
  history.pushState(null, '', url);
  dealId.value = null;
}
</script>

<template>
  <Modal v-if="dealId" aria-labelledby="deal-title" @close="closeDeal">
    <div class="modal-box">
      <h3 id="deal-title" class="text-lg font-bold">Deal {{ dealId }}</h3>
      <form method="dialog" class="modal-action">
        <button class="btn">Close</button>
      </form>
    </div>
  </Modal>
</template>
