<script setup lang="ts">
/**
 * The form that fills the `_About` of this page's own mesh node: the account's on its page, the
 * app's in Studio. It is the overlay `?about`, so the URL is its only opener (ADR-017): the page
 * puts the flag there itself when the name is missing (`asksForName`), and the avatar menu's entry
 * navigates there to change it later. Its page mounts it only while the URL asks and the entry has
 * arrived (`aboutFormOpens`), so it copies its fields from the entry once, as it is set up, and a
 * form with blank fields over a stored name cannot exist.
 *
 * Save needs a name, and the page writes it as one put with the viewer's own token, naming the
 * version the form was filled from. A change someone else saved while the form was open comes back
 * as a conflict: the form says so, keeps what was typed, and a second Save replaces their change.
 * Later writes nothing. Both close the form, and nothing remembers Later, so the next load asks
 * again until a name exists. The picture is uploaded through the picture route as the profile's
 * is, and only the path it returns is stored.
 */
import { ref, computed } from 'vue';
import Loader2 from '~icons/lucide/loader-2';
import ImagePlus from '~icons/lucide/image-plus';
import { picturePath } from '@lumenize/nebula/client';
import { isTransactionRefusedError } from '@lumenize/resources/client';
import { versionOf } from './about-form';
import { showAsModal } from './modal';

/** What Save writes: every field of `_About` is optional, and a blank one is left out. */
export interface AboutValue {
  name: string;
  picture?: string;
  description?: string;
}

/** The `_About` as the store holds it once it has arrived. */
export interface AboutEntry {
  value?: { name?: unknown; picture?: unknown; description?: unknown };
  meta?: { validFrom?: unknown };
}

const props = defineProps<{
  /** Whose form this is, for its heading. */
  kind: 'account' | 'app';
  /** The slug the scope shows while it has no name. */
  slug: string;
  /** The entry the fields are copied from, once, as the form is set up. */
  entry: AboutEntry;
  /** Shrinks and uploads a picked file, resolving with the path the picture route returned. */
  upload: (file: File) => Promise<string>;
  /** Writes the value as a put from `validFrom`, rejecting with the host's refusal. */
  save: (value: AboutValue, validFrom: string | undefined) => Promise<void>;
}>();

const emit = defineEmits<{
  /** Save landed, or the person pressed Later or Escape. */
  (e: 'close'): void;
}>();

const dialog = ref<HTMLDialogElement | null>(null);
showAsModal(dialog);

// Copied from the Resource once, here: the form is mounted fresh each time it opens.
const opened = props.entry.value ?? {};
const name = ref(typeof opened.name === 'string' ? opened.name : '');
const picture = ref<string | undefined>(picturePath(opened.picture));
const description = ref(typeof opened.description === 'string' ? opened.description : '');
const uploading = ref(false);
const saving = ref(false);
const error = ref<string | undefined>();
/** The version the fields were copied from, which Save names; a conflict moves it to the refusal's moment. */
const filledFrom = ref<string | undefined>(versionOf(props.entry));

const canSave = computed(() => name.value.trim() !== '' && !saving.value && !uploading.value);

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
  saving.value = true;
  error.value = undefined;
  try {
    const text = description.value.trim();
    await props.save({ name: name.value.trim(), ...(picture.value ? { picture: picture.value } : {}), ...(text ? { description: text } : {}) }, filledFrom.value);
    emit('close');
  } catch (err) {
    // A conflict's refusal names the moment it was refused at, and a Save naming it replaces
    // whatever was saved by then.
    if (isTransactionRefusedError(err) && err.latestMoment) {
      filledFrom.value = err.latestMoment;
      error.value = 'Someone else saved a change while this was open. Save again to replace it with yours, or press Later to keep theirs.';
    } else {
      error.value = (err as Error).message || 'Could not save.';
    }
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <dialog ref="dialog" class="modal" data-testid="about-form" @close="emit('close')">
    <div class="modal-box">
      <h3 class="text-lg font-bold">{{ kind === 'app' ? 'About this app' : 'About this account' }}</h3>
      <p class="py-2 text-sm opacity-80">
        How {{ kind === 'app' ? 'this app' : 'this account' }} appears to everyone who opens it. Until it has a name, it shows
        <span class="font-mono">{{ slug }}</span>.
      </p>

      <div class="flex items-start gap-4 py-2">
        <div class="flex flex-col items-center gap-1 shrink-0">
          <label class="btn btn-ghost size-16 cursor-pointer p-0" data-testid="about-picture">
            <span class="sr-only">Choose a picture</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp"
              class="hidden"
              data-testid="about-picture-input"
              :disabled="uploading || saving"
              @change="onPictureChosen"
            />
            <Loader2 v-if="uploading" class="size-6 animate-spin" />
            <img v-else-if="picture" :src="picture" alt="" class="size-14 rounded-box object-cover" data-testid="about-picture-img" />
            <span v-else class="size-14 rounded-box bg-base-300 grid place-items-center"><ImagePlus class="size-7 opacity-70" /></span>
          </label>
          <span class="text-xs opacity-60">Picture</span>
        </div>

        <form class="flex-1 space-y-2" @submit.prevent="onSave">
          <fieldset class="fieldset">
            <legend class="fieldset-legend">Name</legend>
            <input v-model="name" type="text" class="input w-full" :placeholder="slug" :disabled="saving" data-testid="about-name" />
          </fieldset>
          <fieldset class="fieldset">
            <legend class="fieldset-legend">Description <span class="opacity-60">(optional)</span></legend>
            <textarea v-model="description" class="textarea w-full" rows="2" :disabled="saving" data-testid="about-description"></textarea>
          </fieldset>
        </form>
      </div>

      <p v-if="error" class="text-sm text-error" role="alert" data-testid="about-error">{{ error }}</p>

      <div class="modal-action">
        <button type="button" class="btn btn-ghost btn-sm" :disabled="saving" data-testid="about-later" @click="emit('close')">Later</button>
        <button type="button" class="btn btn-primary btn-sm gap-2" :disabled="!canSave" data-testid="about-save" @click="onSave">
          <Loader2 v-if="saving" class="size-4 animate-spin" /> Save
        </button>
      </div>
    </div>
  </dialog>
</template>
