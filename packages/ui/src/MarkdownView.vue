<script setup lang="ts">
/**
 * Shows a text of Markdown: `<MarkdownView :text="post.content" />`. `marked` splits the text into
 * tokens, and `MarkdownTokens` draws each as an element of its own, so nothing in the text ever
 * becomes HTML of the page. A single line break in a paragraph stays one, as a person who typed it
 * expects. A text nested deeper than anyone writes, such as two hundred `>` in a row, shows as it was
 * typed, since a page can't draw that many elements inside one another.
 */
import { computed } from 'vue';
import { lexer, type Token, type Tokens } from 'marked';
import MarkdownTokens from './MarkdownTokens.vue';

const props = defineProps<{ text: string }>();
const DEEPEST = 40;

/** Whether tokens sit inside one another more than `levels` deep. A list holds items and a table cells, and each of those its own tokens. */
const deeperThan = (levels: number, tokens: ReadonlyArray<Token | Tokens.TableCell>): boolean => tokens.some((token) => {
  const inside = 'items' in token ? token.items as Token[]
    : 'rows' in token ? [...token.header, ...token.rows.flat()] as Tokens.TableCell[]
      : (token as Tokens.Generic).tokens ?? [];
  return inside.length > 0 && (levels === 0 || deeperThan(levels - 1, inside));
});

const tokens = computed((): Token[] => {
  const asTyped: Token[] = [{ type: 'typed', raw: props.text }];
  try {
    const read = lexer(props.text, { gfm: true, breaks: true });
    return deeperThan(DEEPEST, read) ? asTyped : read;
  } catch {
    // `marked` runs out of stack on a text nested some thousands deep.
    return asTyped;
  }
});
</script>

<template>
  <div class="flex min-w-0 flex-col gap-2 break-words"><MarkdownTokens :tokens="tokens" /></div>
</template>
