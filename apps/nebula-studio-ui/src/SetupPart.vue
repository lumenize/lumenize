<script setup lang="ts">
/**
 * One part of the setup page: the fields it offers, a Save of its own, what failed beside it, and
 * where to find the same fields later. Its state is `setupPart`'s, which the page holds.
 */
import Loader2 from '~icons/lucide/loader-2';
import PicturePicker from './PicturePicker.vue';
import type { PartField, PartOf, SetupPart } from './setup-part';

defineProps<{
  part: SetupPart;
  of: PartOf;
}>();
const emit = defineEmits<{ save: [] }>();

const TITLES: Record<PartOf, string> = { app: 'Your app', account: 'Your account', person: 'You' };
const LABELS = { nickname: 'Nickname', name: 'Name', description: 'Description' } as const satisfies Partial<Record<PartField, string>>;
const isText = (field: PartField): field is keyof typeof LABELS => field !== 'picture';
</script>

<template>
  <section class="card bg-base-200" :data-testid="`setup-${of}`">
    <form class="card-body gap-3" @submit.prevent="emit('save')">
      <h2 class="card-title text-base">{{ TITLES[of] }}</h2>
      <div class="flex items-start gap-4">
        <PicturePicker v-if="part.fields.includes('picture')" :of="of" :picture="part.typed.picture"
          :uploading="part.uploading" :disabled="part.saving" :test-id="`setup-${of}-picture`" @choose="part.choosePicture" />
        <div class="flex-1 space-y-2">
          <fieldset v-for="field in part.fields.filter(isText)" :key="field" class="fieldset">
            <legend class="fieldset-legend">{{ field === 'name' && of === 'person' ? 'Full name' : LABELS[field] }}</legend>
            <textarea v-if="field === 'description'" v-model="part.typed[field]" class="textarea w-full" rows="2" :disabled="part.saving" :data-testid="`setup-${of}-${field}`"></textarea>
            <input v-else v-model="part.typed[field]" type="text" class="input w-full" :disabled="part.saving" :data-testid="`setup-${of}-${field}`" />
          </fieldset>
        </div>
      </div>
      <p v-if="part.error" class="text-sm text-error" role="alert" :data-testid="`setup-${of}-error`">{{ part.error }}</p>
      <div class="flex items-center justify-between gap-4">
        <p class="text-xs opacity-70">
          <template v-if="of === 'app'">You can change this later in Studio. Open the menu at the top right and choose “About this app”.</template>
          <template v-else-if="of === 'account'">You can change this later on your account's page. Open the menu at the top right and choose “About this account”.</template>
          <template v-else>You can change this later under “Profile”, in the menu at the top right here and in Studio.</template>
        </p>
        <span v-if="part.saved" class="text-sm text-success" data-testid="setup-saved">Saved</span>
        <button v-else type="submit" class="btn btn-primary btn-sm gap-2" :disabled="!part.unsaved || part.saving" :data-testid="`setup-${of}-save`">
          <Loader2 v-if="part.saving" class="size-4 animate-spin" /> Save
        </button>
      </div>
    </form>
  </section>
</template>
