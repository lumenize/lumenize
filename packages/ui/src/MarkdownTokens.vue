<script setup lang="ts">
/**
 * Draws `marked`'s tokens, one element for each, and itself for the tokens inside one.
 *
 * - HTML shows as the text it is, and so does any token this does not know. So does a definition of
 *   a link, such as `[Sam]: yes`, since whoever wrote it may have meant the words, and the agent of
 *   the chat is sent them.
 * - A link opens only an `https:` or a `mailto:` address, in a tab of its own. Any other shows as
 *   the text it was written as.
 * - A picture shows as a link to it, since a page draws no picture from another site.
 * - A fenced block shows as code. To draw one with the label `chart` some other way, give it a
 *   branch of its own ahead of the one for code.
 */
import type { Token, Tokens } from 'marked';

defineProps<{ tokens: Token[] }>();

/** Any token, with whichever of the fields its type has: a template can't narrow `Token`. */
type Any = Token & Partial<Omit<Tokens.List & Tokens.Table & Tokens.Link & Tokens.Heading & Tokens.Code, 'type' | 'raw'>>;
const all = (tokens: Token[] | undefined): Any[] => (tokens ?? []) as Any[];

/** The address a link may open, or `undefined` for one it may not. */
function addressOf(href: string | undefined): string | undefined {
  const url = href === undefined ? null : URL.parse(href);
  return url && (url.protocol === 'https:' || url.protocol === 'mailto:') ? url.href : undefined;
}
</script>

<template>
  <template v-for="(token, i) in all(tokens)" :key="i">
    <template v-if="token.type === 'space'"></template>
    <component :is="`h${token.depth}`" v-else-if="token.type === 'heading'" class="font-bold"><MarkdownTokens :tokens="token.tokens!" /></component>
    <p v-else-if="token.type === 'paragraph'"><MarkdownTokens :tokens="token.tokens!" /></p>
    <blockquote v-else-if="token.type === 'blockquote'" class="flex flex-col gap-2 border-l-4 border-current/30 pl-3"><MarkdownTokens :tokens="token.tokens!" /></blockquote>
    <pre v-else-if="token.type === 'code'" class="overflow-x-auto rounded-box bg-base-300 p-3 text-sm text-base-content"><code>{{ token.text }}</code></pre>
    <hr v-else-if="token.type === 'hr'" class="border-current/30" />
    <component :is="token.ordered ? 'ol' : 'ul'" v-else-if="token.type === 'list'" :start="token.ordered ? token.start : undefined" :class="[token.ordered ? 'list-decimal' : 'list-disc', 'pl-6']">
      <li v-for="(item, n) in token.items" :key="n"><MarkdownTokens :tokens="item.tokens" /></li>
    </component>
    <div v-else-if="token.type === 'table'" class="overflow-x-auto">
      <table class="table table-sm">
        <thead><tr><th v-for="(cell, n) in token.header" :key="n" class="text-current"><MarkdownTokens :tokens="cell.tokens" /></th></tr></thead>
        <tbody><tr v-for="(row, r) in token.rows" :key="r"><td v-for="(cell, n) in row" :key="n"><MarkdownTokens :tokens="cell.tokens" /></td></tr></tbody>
      </table>
    </div>
    <input v-else-if="token.type === 'checkbox'" type="checkbox" class="checkbox checkbox-xs mr-1 align-middle" :checked="token.checked" disabled />
    <strong v-else-if="token.type === 'strong'"><MarkdownTokens :tokens="token.tokens!" /></strong>
    <em v-else-if="token.type === 'em'"><MarkdownTokens :tokens="token.tokens!" /></em>
    <del v-else-if="token.type === 'del'"><MarkdownTokens :tokens="token.tokens!" /></del>
    <code v-else-if="token.type === 'codespan'" class="rounded-sm bg-base-300 px-1 text-sm text-base-content">{{ token.text }}</code>
    <br v-else-if="token.type === 'br'" />
    <a v-else-if="token.type === 'link' && addressOf(token.href)" :href="addressOf(token.href)" target="_blank" rel="noopener noreferrer" class="link"><MarkdownTokens :tokens="token.tokens!" /></a>
    <a v-else-if="token.type === 'image' && addressOf(token.href)" :href="addressOf(token.href)" target="_blank" rel="noopener noreferrer" class="link">{{ token.text || token.href }}</a>
    <MarkdownTokens v-else-if="token.type === 'text' && token.tokens" :tokens="token.tokens" />
    <template v-else-if="token.type === 'text' || token.type === 'escape'">{{ token.text }}</template>
    <span v-else class="whitespace-pre-wrap">{{ token.raw }}</span>
  </template>
</template>
