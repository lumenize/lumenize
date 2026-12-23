<script setup lang="ts">
/**
 * Shows a text of Markdown: `<MarkdownView :text="post.content" />`. `marked` splits the text into
 * tokens, and `MarkdownTokens` draws each as an element of its own, so nothing in the text ever
 * becomes HTML of the page. A single line break in a paragraph stays one, as a person who typed it
 * expects.
 */
import { computed } from 'vue';
import { lexer } from 'marked';
import MarkdownTokens from './MarkdownTokens.vue';

const props = defineProps<{ text: string }>();
const tokens = computed(() => lexer(props.text, { gfm: true, breaks: true }));
</script>

<template>
  <div class="flex min-w-0 flex-col gap-2 break-words"><MarkdownTokens :tokens="tokens" /></div>
</template>
