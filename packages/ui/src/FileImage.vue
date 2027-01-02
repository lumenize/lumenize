<script setup lang="ts">
/**
 * Shows a picture a resource holds:
 * `<FileImage :resource="entryId" :valid-from="entry.meta.validFrom" :file="photo" alt="Cobbler" />`.
 * `file` is the `_File` value, `resource` the id of the resource holding it, and `validFrom` the
 * `meta.validFrom` of the version the page shows, which the Star reads to sign the ticket.
 * It shows the display copy where the value names one, and the original when `original` is set.
 *
 * It asks for its file's ticket and bytes only once its `<img>` comes within 200 pixels of the
 * viewport, since a `blob:` address gets none of the browser's own lazy loading. The `FileImage`s
 * that come near together share one request for their tickets. `loadFileImages()` loads every one on
 * the page at once, for a page about to print. It releases the address when it leaves the page or its
 * file changes. A caller that may not read the file sees an empty frame, and the component emits
 * `error` with the Error. Bytes this browser cannot draw emit one too, named `EncodingError`.
 *
 * It needs the page's store, which `createLumenizeUi` provides; it is written `<script setup>` with
 * no `vapor`, as `Modal` is, so each app's build compiles it as it compiles its own components.
 */
import { inject, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { clientOf, type _File } from '@lumenize/resources/frontend';
import { LUMENIZE_STORE } from './store-key';
import { addPicture, pictureChanged, removePicture, type PagePicture } from './file-images';
import { nearViewport } from './near-viewport';

const props = defineProps<{ resource: string; validFrom: string; file: _File; alt: string; original?: boolean }>();
const emit = defineEmits<{ error: [error: Error] }>();

const store = inject(LUMENIZE_STORE, undefined);
// Plain: only an app wired without `createLumenizeUi` gets here, and Vue logs it, since that app sets no handler.
if (!store) throw new Error('FileImage needs the store createLumenizeUi provides; install it in main.ts');
const files = clientOf(store).resources.files;
const img = ref<HTMLImageElement | null>(null);
const src = ref<string | undefined>();
let controller: AbortController | undefined;
const picture = { get file() { return props.file; }, state: 'waiting' as PagePicture['state'], loadNow: () => { void load(true); } };

function become(next: PagePicture['state']): void {
  picture.state = next;
  pictureChanged();
}

/** Stop what the last load started, and free the address it showed. */
function release(): void {
  controller?.abort();
  controller = undefined;
  if (src.value) URL.revokeObjectURL(src.value);
  src.value = undefined;
}

/** Loads once the picture comes near the viewport, or at once when `now` is set. */
async function load(now = false): Promise<void> {
  release();
  const own = new AbortController();
  controller = own;
  const el = img.value;
  if (!el) return;
  try {
    if (!now) {
      become('waiting');
      await nearViewport(el, own.signal);
      if (own.signal.aborted) return;
    }
    // An app may write `loading="lazy"` on it, under which the browser holds the bytes back once more
    // when the person has scrolled past before they came.
    el.loading = 'eager';
    become('loading');
    const url = await files.url({ id: props.resource, validFrom: props.validFrom }, props.file, { original: props.original, signal: own.signal });
    if (own.signal.aborted) return URL.revokeObjectURL(url);
    src.value = url;
  } catch (error) {
    if (!own.signal.aborted) fail(error as Error);
  }
}

function fail(error: Error): void {
  become(error);
  emit('error', error);
}

/** The bytes came and this browser cannot draw them, such as a phone's HEIC photo in Chromium. */
function onUndrawable(): void {
  fail(Object.assign(new Error(`This browser cannot show ${props.file.name || 'this picture'}`), { name: 'EncodingError' }));
}

watch([() => props.resource, () => props.file.id, () => props.file.display?.id, () => props.original], () => load());
// A picture already shown keeps its bytes when the resource moves on, since a file's bytes never
// change. One not yet shown asks again, under the version now on the page. A picture the page just
// added needs no help here: `files.url` waits for the write that adds it.
watch(() => props.validFrom, () => { if (!src.value) load(); });
onMounted(() => {
  addPicture(picture);
  void load();
});
onBeforeUnmount(() => {
  release();
  removePicture(picture);
});
</script>

<template>
  <img ref="img" :src="src" :alt="alt" @load="become('shown')" @error="onUndrawable" />
</template>
