<script setup lang="ts">
/** Forty pictures, each with a line of text, and the button that prints them as `website/docs/nebula/coding-your-ui.md` teaches. */
import { onBeforeUnmount, ref } from 'vue';
import { FileImage, loadFileImages, type MissingFileImagesError } from '@lumenize/ui';
import type { _File } from '@lumenize/resources/frontend';

const album = {
  title: 'The album',
  pictures: Array.from({ length: 40 }, (_, i) => ({ id: `file-${i + 1}`, name: `${i + 1}.png`, type: 'image/png', size: 1 }) as unknown as _File),
};

/** The pictures that did not come, for the page to name beside a "Print without them" button. */
const missing = ref<string[]>([]);

/** True while the pictures load, which can take many seconds, for the button to say so. */
const loading = ref(false);
let closed = false;
onBeforeUnmount(() => { closed = true; });

async function print() {
  if (loading.value) return;
  loading.value = true;
  missing.value = await loadFileImages().then(() => [], (error: MissingFileImagesError) => error.missing.map(({ name }) => name));
  loading.value = false;
  if (!closed && missing.value.length === 0) openPrintDialog();
}

function openPrintDialog() {
  const pageTitle = document.title;
  addEventListener('afterprint', () => { document.title = pageTitle; }, { once: true });
  document.title = album.title; // the browser offers this as the file's name
  window.print();
}
</script>

<template>
  <h2 id="album-title">{{ album.title }}</h2>
  <button class="btn print:hidden" @click="print">{{ loading ? 'Loading the pictures…' : 'Print' }}</button>
  <p v-if="missing.length" role="alert" class="alert alert-warning print:hidden">
    Not here: {{ missing.join(', ') }}.
    <button class="btn" @click="openPrintDialog">Print without them</button>
  </p>
  <figure v-for="(file, i) in album.pictures" :key="file.id" class="break-inside-avoid">
    <!-- An app often writes `loading="lazy"` on a picture, under which a browser waits for the viewport too. -->
    <FileImage resource="album" valid-from="2026-12-27T00:00:00.000Z" :file="file" :alt="file.name" loading="lazy" class="h-60" />
    <figcaption>Line {{ i + 1 }} of the album.</figcaption>
  </figure>
</template>
