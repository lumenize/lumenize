<script setup lang="ts">
/**
 * Saves a file a resource holds under its own name:
 * `<FileLink :resource="entryId" :valid-from="entry.meta.validFrom" :file="notes" />`. `file` is the
 * `_File` value, `resource` the id of the resource holding it, and `validFrom` the `meta.validFrom`
 * of the version the page shows.
 * It shows the file's name, or what its slot holds, and a click saves the original.
 *
 * The bytes arrive as `application/octet-stream`, so a saved `.html` or `.svg` never opens as a page
 * on the app's host, where its script would run as the person. A caller that may not read the file
 * saves nothing, and the component emits `error` with the Error.
 *
 * It needs the page's store, which `createLumenizeUi` provides, as `FileImage` does.
 */
import { inject } from 'vue';
import { clientOf, type _File } from '@lumenize/resources/frontend';
import { LUMENIZE_STORE } from './store-key';

const props = defineProps<{ resource: string; validFrom: string; file: _File }>();
const emit = defineEmits<{ error: [error: Error] }>();

const store = inject(LUMENIZE_STORE, undefined);
// Plain: only an app wired without `createLumenizeUi` gets here, and Vue logs it, since that app sets no handler.
if (!store) throw new Error('FileLink needs the store createLumenizeUi provides; install it in main.ts');
const files = clientOf(store).resources.files;

/** The browser starts the save from the address, so it is freed a minute later, not at once. */
const SAVE_ADDRESS_MS = 60_000;

async function save(): Promise<void> {
  try {
    const href = await files.url({ id: props.resource, validFrom: props.validFrom }, props.file, { original: true });
    const link = document.createElement('a');
    link.href = href;
    link.download = props.file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(href), SAVE_ADDRESS_MS);
  } catch (error) {
    emit('error', error as Error);
  }
}
</script>

<template>
  <a href="#" @click.prevent="save"><slot>{{ file.name }}</slot></a>
</template>
