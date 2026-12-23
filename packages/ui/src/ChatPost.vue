<script setup lang="ts">
/**
 * One post of a chat: a picture, the byline, its Markdown, and its files. The page says whose picture
 * it is and what the byline reads. `version` names the version of the post that holds `attachments`,
 * which a file is asked for by. A reply that is still `streaming` shows as plain text, since half of a
 * Markdown mark would read as something else until the rest of it comes.
 */
import { isPictureType, type _File } from '@lumenize/resources/frontend';
import FileImage from './FileImage.vue';
import FileLink from './FileLink.vue';
import MarkdownView from './MarkdownView.vue';
import ProfilePicture from './ProfilePicture.vue';
import type { Shown } from './chat-people';

defineProps<{ face: Shown; byline: string; content: string; streaming?: boolean; mine?: boolean; version?: { id: string; validFrom: string }; attachments?: _File[] }>();
</script>

<template>
  <article :class="['chat', mine ? 'chat-end' : 'chat-start']">
    <div class="chat-image"><ProfilePicture :shown="face" /></div>
    <div class="chat-header text-xs opacity-60" data-testid="chat-byline">{{ byline }}</div>
    <div :class="['chat-bubble', mine ? 'chat-bubble-primary' : '']">
      <p v-if="streaming" class="whitespace-pre-wrap">{{ content }}</p>
      <MarkdownView v-else :text="content" />
      <div v-if="version && attachments?.length" class="mt-2 flex flex-wrap gap-2" data-testid="chat-attachments">
        <template v-for="file in attachments" :key="file.id">
          <FileImage v-if="isPictureType(file.type)" :resource="version.id" :valid-from="version.validFrom" :file="file" :alt="file.name" class="h-32 max-w-48 rounded-box object-cover" />
          <FileLink v-else :resource="version.id" :valid-from="version.validFrom" :file="file" class="link" />
        </template>
      </div>
    </div>
  </article>
</template>
