<script setup lang="ts">
/**
 * The person's own profile, the overlay `?profile`, and the one place their names and picture change
 * after the consent screen collected them. It opens on request and closes on Cancel, so it never
 * stands between a person and their work. Its page mounts it only once the profile has arrived, and
 * it copies the fields from it once, as it is set up.
 *
 * Save sends only the fields the person changed, compared with what was copied, as a merge patch, so
 * a field another of the person's tabs saved meanwhile keeps that tab's value. On a field both
 * changed, the last Save wins. Cancel writes nothing.
 */
import { ref, computed } from 'vue';
import Loader2 from '~icons/lucide/loader-2';
import UserRound from '~icons/lucide/user-round';
import { picturePath } from '@lumenize/nebula/client';
import { showAsModal } from './modal';

/** The patch Save sends: a field left out is kept, and `null` removes one. */
export interface ProfilePatch {
  nickname?: string;
  name?: string | null;
  picture?: string;
}

const props = defineProps<{
  /** The profile the fields are copied from, once, as the form is set up. */
  profile: { name?: string; nickname?: string; picture?: string };
  /** Shrinks and uploads a picked file, resolving with the path the picture route returned. */
  upload: (file: File) => Promise<string>;
  /** Writes the patch, rejecting with the refusal. */
  save: (patch: ProfilePatch) => Promise<void>;
}>();

const emit = defineEmits<{
  /** Save landed, or the person pressed Cancel or Escape. */
  (e: 'close'): void;
  /** The person asked to log out on every device. */
  (e: 'logout-everywhere'): void;
}>();

const dialog = ref<HTMLDialogElement | null>(null);
showAsModal(dialog);

// Copied from the profile once, here: the form is mounted fresh each time it opens.
const opened = {
  nickname: props.profile.nickname ?? '',
  name: props.profile.name ?? '',
  picture: picturePath(props.profile.picture),
};
const nickname = ref(opened.nickname);
const fullName = ref(opened.name);
const picture = ref<string | undefined>(opened.picture);
const uploading = ref(false);
const saving = ref(false);
const error = ref<string | undefined>();

const canSave = computed(() => nickname.value.trim().length > 0 && !saving.value && !uploading.value);

async function onPictureChosen(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = ''; // so picking the same file again still fires `change`
  if (!file) return;
  uploading.value = true;
  error.value = undefined;
  try {
    picture.value = await props.upload(file);
  } catch (err) {
    error.value = `Could not upload that picture: ${(err as Error).message}`;
  } finally {
    uploading.value = false;
  }
}

async function onSave() {
  if (!canSave.value) return;
  const patch: ProfilePatch = {};
  const nick = nickname.value.trim();
  const name = fullName.value.trim();
  if (nick !== opened.nickname) patch.nickname = nick;
  // An emptied full name removes it.
  if (name !== opened.name) patch.name = name || null;
  if (picture.value && picture.value !== opened.picture) patch.picture = picture.value;
  if (Object.keys(patch).length === 0) { emit('close'); return; }
  saving.value = true;
  error.value = undefined;
  try {
    await props.save(patch);
    emit('close');
  } catch (err) {
    error.value = `Could not save your profile: ${(err as Error).message}`;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <dialog ref="dialog" class="modal" data-testid="profile-form" @close="emit('close')">
    <div class="modal-box">
      <h3 class="text-lg font-bold">Your profile</h3>
      <p class="py-2 text-sm opacity-80">How you appear to everyone you work with.</p>

      <div class="flex items-start gap-4 py-2">
        <div class="flex flex-col items-center gap-1 shrink-0">
          <label class="btn btn-ghost btn-circle size-16 cursor-pointer" data-testid="profile-avatar">
            <span class="sr-only">Change your picture</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp"
              class="hidden"
              data-testid="profile-picture-input"
              :disabled="uploading || saving"
              @change="onPictureChosen"
            />
            <Loader2 v-if="uploading" class="size-6 animate-spin" />
            <img v-else-if="picture" :src="picture" alt="" class="size-14 rounded-full object-cover" data-testid="profile-picture-img" />
            <span v-else class="size-14 rounded-full bg-neutral text-neutral-content grid place-items-center">
              <UserRound class="size-8" />
            </span>
          </label>
          <span class="text-xs opacity-60">Change</span>
        </div>

        <form class="flex-1 space-y-2" @submit.prevent="onSave">
          <fieldset class="fieldset">
            <legend class="fieldset-legend">Nickname</legend>
            <input v-model="nickname" type="text" class="input w-full" placeholder="Robin" :disabled="saving" data-testid="profile-nickname" />
          </fieldset>
          <fieldset class="fieldset">
            <legend class="fieldset-legend">Full name <span class="opacity-60">(optional)</span></legend>
            <input v-model="fullName" type="text" class="input w-full" placeholder="Robin Fielding" :disabled="saving" data-testid="profile-name" />
          </fieldset>
        </form>
      </div>

      <p v-if="error" class="text-sm text-error" role="alert" data-testid="profile-error">{{ error }}</p>

      <button type="button" class="btn btn-link btn-sm px-0" data-testid="profile-logout-everywhere" @click="emit('logout-everywhere')">
        Log out on every device
      </button>

      <div class="modal-action">
        <button type="button" class="btn btn-ghost btn-sm" :disabled="saving" data-testid="profile-cancel" @click="emit('close')">Cancel</button>
        <button type="button" class="btn btn-primary btn-sm gap-2" :disabled="!canSave" data-testid="profile-save" @click="onSave">
          <Loader2 v-if="saving" class="size-4 animate-spin" /> Save
        </button>
      </div>
    </div>
  </dialog>
</template>
