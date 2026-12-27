<script setup lang="ts">
/** The album on the page, or in a `Modal` over a page with rows of its own, with a second `Modal` behind or in front. */
import { nextTick, onMounted, ref } from 'vue';
import { Modal } from '@lumenize/ui';
import Album from './Album.vue';
import type { Where } from './open-paper';

const { where } = defineProps<{ where: Where }>();
const albumOpen = ref(where !== 'over-a-modal');
const tipOpen = ref(false);
const tipHidden = ref(false);
// The one in front opens second, and comes first in the page.
onMounted(async () => {
  albumOpen.value = true;
  tipOpen.value = where === 'under-a-hidden-modal';
  await nextTick();
  tipHidden.value = true;
});
</script>

<template>
  <Album v-if="where === 'page'" />
  <main v-else class="p-4">
    <p v-for="n in 100" :key="n">Row {{ n }} of the page behind.</p>
    <section :class="{ 'print:hidden': where === 'modal-in-hidden' }">
      <Modal v-if="albumOpen" aria-labelledby="album-title" :class="{ 'print:hidden': where === 'hidden-modal' }" @close="albumOpen = where !== 'closing-modal'">
        <div class="modal-box"><Album /></div>
      </Modal>
    </section>
    <Modal v-if="where === 'over-a-modal'" aria-label="Behind"><p class="modal-box">The Modal behind.</p></Modal>
    <Modal v-if="tipOpen" aria-label="In front" :class="{ 'print:hidden': tipHidden }"><p class="modal-box">The Modal in front.</p></Modal>
  </main>
</template>
