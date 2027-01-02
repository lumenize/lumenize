<!--
  The journal component `website/docs/nebula/files.md` teaches, from the line after this comment
  to the end, checked by `@check-example`. `file-image-shows` builds it into an app as
  `src/components/EntryPhotos.vue`, so the page teaches code that ran. Edit the two together.
-->
<script setup lang="ts">
import { FileImage } from '@lumenize/ui';
import { client, store } from '../nebula';

const props = defineProps<{ entryId: string }>();
const entry = () => store.resources.Entry[props.entryId];

// Store each chosen file, then add every value to the entry in one transaction.
async function addPhotos(event: Event) {
  const files = Array.from((event.target as HTMLInputElement).files ?? []);
  const nodeId = entry().meta.nodeId;
  const photos = await Promise.all(files.map((file) => client.resources.files.upload(file, { nodeId })));
  const value = entry().value;
  await client.resources.transaction({
    [props.entryId]: { op: 'update', typeName: 'Entry', value: { ...value, photos: [...value.photos, ...photos] } },
  });
}
</script>

<template>
  <section v-if="entry()?.value" class="flex flex-col gap-2">
    <p>{{ entry().value.text }}</p>
    <input type="file" accept="image/*" multiple class="file-input" @change="addPhotos" />
    <FileImage
      v-for="photo in entry().value.photos"
      :key="photo.id"
      :resource="entryId"
      :valid-from="entry().meta.validFrom"
      :file="photo"
      :alt="photo.name"
      class="h-64 w-full object-cover"
    />
  </section>
</template>
