---
title: Files and pictures
description: How a Nebula app stores a file a person picks, keeps it in a resource, and shows a picture with FileImage.
---

# Files and pictures

A file is a value inside the resource that holds it. A journal entry holds its photos the way it holds its text. The page uploads the file's bytes, gets back a `_File` value, and writes that value into the entry. A `FileImage` from `@lumenize/ui` shows a picture from the value.

This page shows the whole path once: declare the field, take a file from an `<input type="file">`, upload it, write it in a transaction, and show it.

## A `_File` value

The platform declares `_File`, so an app's ontology uses it without declaring it:

```typescript @check-example('packages/resources/src/platform-types.ts')
export type _File = {
  id: string;
  name: string;
  type: string;
  size: number;
  display?: { id: string; type: string; size: number };
};
```

`id` is the file's id, which `upload` mints. `name` is the name it had on the person's device, such as `cobbler.jpg`. `type` is its mime type, such as `image/jpeg`, and `size` is its size in bytes. `display` names a picture's smaller copy, when it has one.

A field typed `_File` or `_File[]` holds the value whole, as a field typed `string` holds a string. It is no reference to another resource, so there is no `_File` resource to create, read or delete. Here is a journal entry that holds photos, in `src/ontology/types.d.ts`:

```typescript @check-example('apps/nebula/harness/fixtures/journal/types.d.ts')
/** @title Entry */
export interface Entry {
  /** @title Text */
  text: string;
  /** @title Photos */
  photos: _File[];
}
```

## Store a file: `client.resources.files.upload`

`client.resources.files.upload(file, { nodeId })` stores a `File` or a `Blob` and resolves with its `_File` value. `nodeId` is the orgTree node of the resource that will hold the file, and the caller needs `write` there. Write the value into the resource once it resolves. Until then the value does not exist, and nothing refers to the bytes.

- **A big picture gets a display copy.** When a JPEG, PNG or WebP picture is wider or taller than 1600 pixels, `upload` also draws a copy at that size in the browser and stores it under an id of its own. The value's `display` names it. A phone's photo is often 4000 pixels wide and several megabytes, and the copy is a fraction of that.
- **A file is at most 25 MiB.** A larger one rejects with `QuotaExceededError` before anything is sent.
- **A refusal rejects with a typed Error.** `PermissionDeniedError` when the caller lacks `write` at `nodeId`. `NetworkError`, which carries `retryable: true`, when the bytes got no answer.
- **The bytes never change.** To replace a photo, upload the new one and write its value where the old one was.

## Show a picture: `FileImage`

`FileImage` from `@lumenize/ui` shows a picture a resource holds: `<FileImage :resource="entryId" :valid-from="entry.meta.validFrom" :file="photo" alt="Cobbler" />`. `resource` is the id of the resource that holds the file, `valid-from` is the `meta.validFrom` of the version the page shows, and `file` is its `_File` value. The version is the one beside the value you show, in the store or in a row of `querySnapshots`. It shows the display copy when the value names one. Add `original` to show the original instead. A class goes on its `<img>`.

- **It asks for its file's permission and fetches the picture only when it nears the viewport,** and the `FileImage`s that come near together share one request. So a list of forty photos downloads only the ones a person scrolls to. Give each one a height, such as `class="h-64 w-full object-cover"`, except on a page about to print. A picture with no height takes up no room before it loads, so every one of the forty is near the viewport and all are fetched at once.
- **A person who may not read the resource sees an empty frame,** and the component emits `error` with the Error, a `PermissionDeniedError`.
- **A picture this browser cannot draw,** such as an iPhone's HEIC photo in Chrome, emits an `error` named `EncodingError`.
- **A picture the page just added needs nothing more from you.** It shows once the write that adds it commits, and emits no `error` meanwhile.
- **It frees the picture's memory when it leaves the page.**
- **A page that prints loads them all first,** with `loadFileImages()` from `@lumenize/ui`. [Coding your UI § Print, or save as a PDF](./coding-your-ui.md#print-or-save-as-a-pdf) has the code.

Write no `<img src="/files/…">` for a file. The bytes are served only for a short-lived ticket, which an `<img>` cannot send, so such an image shows nothing.

## The whole path

This component shows one entry's text and photos, and adds the photos a person picks. It reads the entry through the store and writes it in a transaction, in `src/components/EntryPhotos.vue`:

```vue @check-example('apps/nebula/harness/fixtures/journal/EntryPhotos.vue')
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
```

- **`accept="image/*"` lets a phone offer its camera** beside its photo library. `multiple` lets a person pick several at once.
- **The files upload at once, then one transaction adds them all.** The entry then changes once, and a failure in any upload leaves it as it was.
- **The upload uses the entry's own node** (`meta.nodeId`), so whoever may write the entry may add its photos, and whoever may read it sees them.

## Any other file

A file that is no picture is stored the same way and held the same way. `FileLink` from `@lumenize/ui` lets a person save it: `<FileLink :resource="entryId" :valid-from="entry.meta.validFrom" :file="notes" />`. It shows the file's name, or what you put inside it, and a click saves the file under that name.

- **It saves the file and never opens it.** An `.html` or `.svg` file opened as a page on the app's host would run its script as the person, so the bytes arrive with no type a browser would run.
- **A person who may not read the resource saves nothing,** and the component emits `error` with the Error, a `PermissionDeniedError`.

Write no `<a href="/files/…">` for a file, for the reason an `<img>` shows nothing: the bytes are served only for a ticket, which a link cannot send.

A page that needs the bytes itself asks for their address with `client.resources.files.url({ id: entryId, validFrom: entry.meta.validFrom }, file)`, which resolves with a `blob:` address. Free the address with `URL.revokeObjectURL(href)` once nothing uses it. `url` rejects with `PermissionDeniedError` when the caller may not read the resource. The `url` calls a page makes together share one request, as `FileImage`'s do. Pass `{ original: true }` for a picture's original rather than its display copy.

## Which picture is which

- **A person's profile picture and an `_About` picture are public addresses.** Each is a string, shown with a plain `<img :src="…">`. Anyone may load them.
- **Every other picture is a `_File`** in a field of the app's own resource, shown with `FileImage`. Only a person who may read that resource gets its bytes.
