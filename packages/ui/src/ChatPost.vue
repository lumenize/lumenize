<script setup lang="ts">
/**
 * One post of a chat: a picture, the byline, its Markdown, and its files. The page says whose picture
 * it is and what the byline reads. `behind` is a second picture, drawn partly behind the first, for a
 * post written for someone else, and `bylineTitle` shows when the pointer is over the byline, such as
 * the full names of who wrote it. `version` names the version of the post that holds `attachments`, which a file is asked
 * for by. `readBy` names the agent that has read the post, while it works on an answer. A reply that is still `streaming` shows as plain text, since half of a Markdown mark would
 * read as something else until the rest of it comes. In a `flat` chat only the reader's own posts
 * have a bubble, a pale one, and everyone else's are plain text on the page, for long replies. A file that could not be saved emits `fileError`.
 */
import { isPictureType, type _File } from '@lumenize/resources/frontend';
import FileImage from './FileImage.vue';
import FileLink from './FileLink.vue';
import MarkdownView from './MarkdownView.vue';
import ProfilePicture from './ProfilePicture.vue';
import type { Shown } from './chat-people';

defineProps<{
  face: Shown; behind?: Shown; byline: string; bylineTitle?: string; content: string; streaming?: boolean; mine?: boolean; flat?: boolean;
  version?: { id: string; validFrom: string }; attachments?: _File[]; readBy?: string;
}>();
defineEmits<{ fileError: [error: Error] }>();
</script>

<template>
  <article :class="flat ? ['flex items-start gap-2.5', mine ? 'flex-row-reverse pl-11' : ''] : ['chat', mine ? 'chat-end' : 'chat-start']">
    <div :class="flat ? 'shrink-0' : 'chat-image'" data-testid="chat-pictures">
      <div v-if="behind" class="relative h-8 w-11">
        <ProfilePicture :shown="face" class="absolute left-0 top-0 z-10 ring-2 ring-base-200" />
        <ProfilePicture :shown="behind" class="absolute left-3 top-0" />
      </div>
      <ProfilePicture v-else :shown="face" />
    </div>
    <!-- `contents` takes this box out of daisyUI's grid, which places the byline and the bubble itself. -->
    <div :class="flat ? ['flex min-w-0 flex-col', mine ? 'items-end' : ''] : 'contents'">
      <div :class="flat ? 'text-sm font-semibold' : 'chat-header text-xs opacity-70'" :title="bylineTitle" data-testid="chat-byline">{{ byline }}</div>
      <div :class="flat ? ['max-w-full wrap-anywhere', mine ? 'mt-1 rounded-box rounded-tr-sm bg-secondary px-3.5 py-2 text-base-content' : ''] : ['chat-bubble', mine ? 'chat-bubble-primary' : '']">
        <p v-if="streaming" class="whitespace-pre-wrap">{{ content }}</p>
        <MarkdownView v-else :text="content" />
        <div v-if="version && attachments?.length" class="mt-2 flex flex-wrap gap-2" data-testid="chat-attachments">
          <template v-for="file in attachments" :key="file.id">
            <FileImage v-if="isPictureType(file.type)" :resource="version.id" :valid-from="version.validFrom" :file="file" :alt="file.name" class="h-32 max-w-48 rounded-box object-cover" />
            <FileLink v-else :resource="version.id" :valid-from="version.validFrom" :file="file" class="link" @error="$emit('fileError', $event)" />
          </template>
        </div>
      </div>
      <div v-if="readBy" :class="flat ? 'mt-1 text-xs text-base-content/70' : 'chat-footer text-xs opacity-70'" data-testid="chat-read">Read by {{ readBy }}</div>
    </div>
  </article>
</template>
