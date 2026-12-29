<script setup lang="ts">
/**
 * One tab above the preview: whose page it shows, a mark while the agent runs code there, and its own
 * close control where it can close, as a browser's tab has. The tab in view is white with an orange
 * top edge, and has no line beneath it, so it joins the address row it belongs to. Each other tab
 * draws its part of that line itself, since a strip that scrolls would cut off a tab laid over one.
 */
import { useTemplateRef, watch } from 'vue';
import X from '~icons/lucide/x';
import { ProfilePicture, type Shown } from '@lumenize/ui';

const props = defineProps<{ slug: string; label: string; title?: string; /** Whose picture it shows, where that is not the label's own. */ shown?: Shown; active: boolean; running: boolean; closable?: boolean }>();
defineEmits<{ select: []; close: [] }>();

const tab = useTemplateRef<HTMLElement>('tab');
// A tab chosen while it sits past the end of the strip comes into view.
watch(() => props.active, (active) => { if (active) tab.value?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, { flush: 'post' });
</script>

<template>
  <div ref="tab" role="tab" :aria-selected="active" :title="title"
    :class="['flex h-10.5 shrink-0 items-center rounded-t-field border-x border-t-2 border-b', active
      ? 'border-x-base-300 border-t-primary border-b-base-100 bg-base-100 font-semibold'
      : 'border-x-transparent border-t-transparent border-b-base-300 text-base-content/70 hover:text-base-content']"
  >
    <button type="button" :class="['flex h-full cursor-pointer items-center gap-2 pl-3', closable ? 'pr-1' : 'pr-3.5']" :data-testid="`tab-${slug}`" @click="$emit('select')">
      <ProfilePicture :shown="shown ?? { name: label, agent: false }" small />
      {{ label }}
      <span v-if="running" class="size-2 animate-pulse rounded-full bg-primary" data-testid="tab-running" aria-label="Lumenize is running code here"></span>
    </button>
    <button v-if="closable" type="button" class="btn btn-ghost btn-xs btn-circle mr-1.5" :data-testid="`close-${slug}`" :title="`Close ${label}'s tab`" @click="$emit('close')"><X class="size-3.5" /></button>
  </div>
</template>
