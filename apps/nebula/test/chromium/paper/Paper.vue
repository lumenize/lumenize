<script setup lang="ts">
/** The album on the page, or in a `Modal` over a page with rows of its own. */
import { Modal } from '@lumenize/ui';
import Album from './Album.vue';

defineProps<{ where: 'page' | 'modal' | 'hidden-modal' }>();
</script>

<template>
  <Album v-if="where === 'page'" />
  <main v-else class="p-4">
    <p v-for="n in 100" :key="n">Row {{ n }} of the page behind.</p>
    <section :class="{ 'print:hidden': where === 'hidden-modal' }">
      <Modal aria-labelledby="album-title">
        <div class="modal-box"><Album /></div>
      </Modal>
    </section>
  </main>
</template>
