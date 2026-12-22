<script setup lang="ts">
import { ref } from 'vue';
import { FileImage } from '@lumenize/ui';
import ImagePlus from '~icons/lucide/image-plus';
import { client, store } from '../nebula';

type FileValue = { id: string; name: string; type: string; size: number; display?: { id: string; type: string; size: number } };

const props = defineProps<{
  resourceId: string;
  validFrom: string;
  nodeId: string;
  file?: FileValue;
  alt: string;
  invite?: string;
}>();
const emit = defineEmits<{ picked: [file: FileValue]; remove: [] }>();

const busy = ref(false);

async function pick(event: Event) {
  const input = event.target as HTMLInputElement;
  const chosen = input.files?.[0];
  if (!chosen) return;
  busy.value = true;
  try {
    const uploaded = await client.resources.files.upload(chosen, { nodeId: props.nodeId });
    emit('picked', uploaded);
  } catch (err) {
    store.lmz.toasts.push({ message: `The photo could not be kept: ${(err as Error).message}`, color: 'error' });
  } finally {
    busy.value = false;
    input.value = '';
  }
}
</script>

<template>
  <div v-if="file" class="relative">
    <FileImage
      :resource="resourceId"
      :valid-from="validFrom"
      :file="file"
      :alt="alt"
      class="h-56 w-full rounded-box object-cover sm:h-72"
    />
    <button type="button" class="btn btn-sm btn-ghost absolute right-2 top-2 bg-base-100/80" @click="emit('remove')">
      Take away
    </button>
  </div>
  <label
    v-else
    class="flex cursor-pointer items-center gap-3 rounded-box border border-dashed border-base-300 px-4 py-3 text-base-content/60 hover:bg-base-200"
  >
    <span v-if="busy" class="loading loading-spinner loading-sm"></span>
    <ImagePlus v-else class="size-5" />
    <span class="text-sm">{{ busy ? 'Keeping your photo…' : (invite ?? 'A photo, if you like') }}</span>
    <input type="file" accept="image/*" class="hidden" :disabled="busy" @change="pick" />
  </label>
</template>
