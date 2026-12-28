<script setup lang="ts">
/**
 * A picture as a form shows it, and the button that chooses another: an account's or an app's square
 * logo, or a person's round picture. It only hands over the file; its form uploads it, and shows
 * `picture`, the path the picture route returned. `testId` names the button, and with `-input` and
 * `-img` after it the file input and the picture.
 */
import Loader2 from '~icons/lucide/loader-2';
import ImagePlus from '~icons/lucide/image-plus';
import UserRound from '~icons/lucide/user-round';
import type { PartOf } from './setup-part';

defineProps<{
  of: PartOf;
  picture: string | undefined;
  uploading: boolean;
  disabled: boolean;
  testId: string;
}>();
const emit = defineEmits<{ choose: [file: File] }>();

function onPicked(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = ''; // so picking the same file again still fires `change`
  if (file) emit('choose', file);
}
</script>

<template>
  <div class="flex flex-col items-center gap-1 shrink-0">
    <label class="btn btn-ghost size-16 cursor-pointer p-0" :class="{ 'btn-circle': of === 'person' }" :data-testid="testId">
      <span class="sr-only">{{ of === 'person' ? 'Choose a picture' : 'Choose a logo or icon' }}</span>
      <input
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        class="hidden"
        :data-testid="`${testId}-input`"
        :disabled="uploading || disabled"
        @change="onPicked"
      />
      <Loader2 v-if="uploading" class="size-6 animate-spin" />
      <img v-else-if="picture" :src="picture" alt="" class="size-14 object-cover" :class="of === 'person' ? 'rounded-full' : 'rounded-box'" :data-testid="`${testId}-img`" />
      <span v-else-if="of === 'person'" class="size-14 rounded-full bg-neutral text-neutral-content grid place-items-center"><UserRound class="size-8" /></span>
      <span v-else class="size-14 rounded-box bg-base-300 grid place-items-center"><ImagePlus class="size-7 opacity-70" /></span>
    </label>
    <span class="text-xs opacity-60">{{ of === 'person' ? 'Picture' : 'Logo or icon' }}</span>
  </div>
</template>
