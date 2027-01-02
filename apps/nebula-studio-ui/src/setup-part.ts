/**
 * One of the parts the setup page offers while an app is made ready: the app's, the account's or the
 * person's own. Each holds what was typed or chosen until it is saved, and answers whether anything
 * is still unsaved, which is what keeps the page from leaving. The state sits here rather than in
 * the component that draws it, since "Save and open Studio" saves every part at once.
 */
import { computed, reactive, ref, shallowRef } from 'vue';

/** Whose part it is. */
export type PartOf = 'app' | 'account' | 'person';

/** What a part can offer, each by the key its store holds it under. */
export type PartField = 'picture' | 'nickname' | 'name' | 'description';
export type PartValues = Partial<Record<PartField, string>>;

/** The fields of `offered` that hold nothing in `stored`: a part offers only what is still empty. */
export function stillEmpty(stored: unknown, offered: readonly PartField[]): PartField[] {
  const held = (stored ?? {}) as Record<string, unknown>;
  return offered.filter((f) => typeof held[f] !== 'string' || held[f].trim() === '');
}

/** A part's change as a merge patch: a blank field becomes `null`, which removes it. */
export function asPatch(change: PartValues): { [field in PartField]?: string | null } {
  return Object.fromEntries(Object.entries(change).map(([field, text]) => [field, text || null]));
}

/**
 * A part offering `fields`, each of them empty in the store. `upload` resolves a picture to the path
 * that serves it, and `save` stores the fields it is given, a blank one meaning "remove this".
 */
export function setupPart({ fields, upload, save: store }: {
  fields: readonly PartField[];
  upload: (file: File) => Promise<string>;
  save: (change: PartValues) => Promise<void>;
}) {
  const typed = reactive<PartValues>({});
  const stored = ref<PartValues>({});
  /** A picture that was chosen and has not been uploaded, whether it is on its way or failed. */
  const chosen = shallowRef<File>();
  /** The upload under way, and the save. */
  const sending = shallowRef<Promise<void>>();
  const storing = shallowRef<Promise<boolean>>();
  const error = ref<string>();

  /** The fields whose text differs from what is stored. */
  const change = computed(() => {
    const changed: PartValues = {};
    for (const f of fields) {
      const text = (typed[f] ?? '').trim();
      if (text !== (stored.value[f] ?? '')) changed[f] = text;
    }
    return changed;
  });
  const unsaved = computed(() => chosen.value !== undefined || Object.keys(change.value).length > 0);
  const saved = computed(() => !unsaved.value && Object.keys(stored.value).length > 0);

  /** Upload the chosen picture. A call made while it is on its way waits for that one, and a picture
   *  that failed stays chosen, so the next call tries it again. */
  function sendPicture(): Promise<void> {
    if (chosen.value === undefined) return Promise.resolve();
    return sending.value ??= upload(chosen.value)
      .then((path) => { typed.picture = path; chosen.value = undefined; })
      .finally(() => { sending.value = undefined; });
  }

  /** Run `work`, putting what fails beside the part. Answers whether it succeeded. */
  async function attempt(failed: string, work: () => Promise<void>): Promise<boolean> {
    error.value = undefined;
    try {
      await work();
      return true;
    } catch (e) {
      error.value = `${failed}: ${(e as Error).message}`;
      return false;
    }
  }

  const sendIt = () => attempt('Could not upload that picture', sendPicture);

  async function choosePicture(file: File): Promise<void> {
    chosen.value = file;
    await sendIt();
  }

  /** Store everything unsaved, a picture still on its way included. Answers whether it all was; what
   *  failed stays as it was typed or chosen. A call made while one is storing waits for that one. */
  function save(): Promise<boolean> {
    return storing.value ??= storeAll().finally(() => { storing.value = undefined; });
  }

  async function storeAll(): Promise<boolean> {
    return await sendIt() && await attempt('Could not save this', async () => {
      const sent = change.value;
      if (Object.keys(sent).length === 0) return;
      await store(sent);
      stored.value = { ...stored.value, ...sent };
    });
  }

  const uploading = computed(() => sending.value !== undefined);
  const saving = computed(() => storing.value !== undefined);
  return reactive({ fields, typed, uploading, saving, error, unsaved, saved, choosePicture, save });
}

export type SetupPart = ReturnType<typeof setupPart>;
