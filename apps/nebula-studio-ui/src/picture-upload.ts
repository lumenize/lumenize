import { ref, type Ref } from 'vue';

/**
 * The picture field of a form: the picture it shows, and what choosing another does. A picked file is
 * uploaded at once, and what fails is put in the form's own `error`. The setup page's parts do not use
 * it, since a file they could not upload stays chosen until Save tries it again (`setup-part.ts`).
 */
export function pictureUpload(shown: string | undefined, upload: (file: File) => Promise<string>, error: Ref<string | undefined>) {
  const picture = ref(shown);
  const uploading = ref(false);
  async function choose(file: File): Promise<void> {
    uploading.value = true;
    error.value = undefined;
    try {
      picture.value = await upload(file);
    } catch (err) {
      error.value = `Could not upload that picture: ${(err as Error).message}`;
    } finally {
      uploading.value = false;
    }
  }
  return { picture, uploading, choose };
}
