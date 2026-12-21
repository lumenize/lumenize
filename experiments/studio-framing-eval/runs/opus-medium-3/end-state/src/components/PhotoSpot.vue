<script setup lang="ts">
import { ref } from 'vue';
import ImagePlus from '~icons/lucide/image-plus';
import { store } from '../nebula';

defineProps<{ photoId?: string; canWrite: boolean; busy?: boolean; prompt?: string }>();
const emit = defineEmits<{ pick: [file: File]; remove: [] }>();

const input = ref<HTMLInputElement | null>(null);
const confirming = ref(false);

function onChange(ev: Event) {
  const file = (ev.target as HTMLInputElement).files?.[0];
  if (file) emit('pick', file);
  (ev.target as HTMLInputElement).value = '';
}
</script>

<template>
  <div v-if="photoId" class="flex flex-col gap-2">
    <div v-if="store.resources.Photo[photoId]?.readError" class="text-sm text-base-content/60">This photo isn't yours to see.</div>
    <img
      v-else-if="store.resources.Photo[photoId]?.value?.image"
      :src="store.resources.Photo[photoId]?.value?.image"
      alt="A photo from this time round"
      class="max-h-80 w-full rounded-box border border-base-300 bg-base-100 object-cover p-1 shadow-sm sm:rotate-[-0.6deg]"
    />
    <div v-else-if="store.resources.Photo[photoId] === undefined" class="skeleton h-48 w-full"></div>
    <div v-if="canWrite" class="flex flex-wrap items-center gap-2 text-sm">
      <button type="button" class="btn btn-ghost btn-xs" :disabled="busy" @click="input?.click()">Choose another</button>
      <button v-if="!confirming" type="button" class="btn btn-ghost btn-xs" :disabled="busy" @click="confirming = true">Take it out</button>
      <span v-else class="flex items-center gap-1">
        Take the photo off this page?
        <button type="button" class="btn btn-ghost btn-xs text-error" @click="confirming = false; emit('remove')">Yes</button>
        <button type="button" class="btn btn-ghost btn-xs" @click="confirming = false">Keep it</button>
      </span>
    </div>
  </div>

  <button
    v-else-if="canWrite"
    type="button"
    class="flex w-full items-center justify-center gap-2 rounded-box border border-dashed border-base-300 px-4 py-3 text-sm text-base-content/60 transition hover:border-primary hover:text-primary"
    :disabled="busy"
    @click="input?.click()"
  >
    <span v-if="busy" class="loading loading-spinner loading-xs"></span>
    <ImagePlus v-else class="size-4" />
    {{ prompt ?? 'Tuck a photo in here, if you have one' }}
  </button>

  <input v-if="canWrite" ref="input" type="file" accept="image/*" class="hidden" @change="onChange" />
</template>
