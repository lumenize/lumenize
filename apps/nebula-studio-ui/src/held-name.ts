/**
 * The name a person typed for a scope on the signup form. That page holds no access token, and a
 * name's record says who typed it. So the scope's own mesh node keeps the name until a page there,
 * or the account's waiting page, asks for it as that person and saves it as their own write.
 *
 * Every page that would ask for a missing name asks for a held one first.
 */
import { computed, reactive, ref, watchEffect } from 'vue';
import { isTransactionRefusedError } from '@lumenize/resources/client';
import { mayWriteAbout, nameIsMissing, versionOf, withParts, type AboutSource } from './about-form';
import type { PartValues } from './setup-part';

/**
 * Where a scope's held name stands:
 *  - `asking`: it is not known yet whether the scope lacks a name, or whether one is held for it.
 *  - `saving`: one is held, and its save has not been answered.
 *  - `failed`: that save failed. The name is still held, so the next load tries again.
 *  - `none`: nothing is held for this person, so a missing name is theirs to be asked for.
 *  - `done`: the scope has a name, theirs or one that somebody else saved first.
 */
export type HeldNamePhase = 'asking' | 'saving' | 'failed' | 'none' | 'done';

/**
 * Look for a held name as soon as `source` shows a scope that lacks one and a viewer who may write
 * it, once in each load, and save it. `ask` and `save` go to the scope's mesh node, and `save` is
 * handed the whole `_About` to write and the version it was made from. Call it in a component's setup.
 */
export function heldName({ source, ask, save }: {
  source: () => AboutSource;
  ask: () => Promise<string | undefined>;
  save: (value: PartValues, validFrom: string | undefined) => Promise<void>;
}) {
  const phase = ref<HeldNamePhase>('asking');
  const name = ref<string>();
  const error = ref<string>();
  let begun = false;
  let storing: Promise<boolean> | undefined;

  watchEffect(() => {
    if (begun) return;
    const { entry, permission } = source();
    if (permission === undefined || (mayWriteAbout(permission) && entry === undefined)) return;
    begun = true;
    if (nameIsMissing({ entry, permission })) void look();
    else phase.value = 'none';
  });

  async function look(): Promise<void> {
    // A question that failed leaves the person to be asked, as an answer of nothing does.
    name.value = await ask().catch(() => undefined);
    if (name.value === undefined) phase.value = 'none';
    else await store();
  }

  /** Save the held name. Answers whether the scope has a name now. A call made while one is on its
   *  way waits for that one. */
  function store(): Promise<boolean> {
    return storing ??= storeNow(name.value!).finally(() => { storing = undefined; });
  }

  async function storeNow(held: string): Promise<boolean> {
    error.value = undefined;
    phase.value = 'saving';
    // The first name saved wins. So each save is made from the version that lacks one, and a save
    // refused for a newer version looks again: the store holds that version by the time it rejects.
    for (let about = source(); nameIsMissing(about); about = source()) {
      const stored = about.entry as { value?: PartValues };
      try {
        await save(withParts(stored.value, { name: held }), versionOf(stored));
        break;
      } catch (e) {
        if (isTransactionRefusedError(e) && e.latestMoment) continue;
        phase.value = 'failed';
        error.value = (e as Error).message;
        return false;
      }
    }
    phase.value = 'done';
    return true;
  }

  /** A name is held here and is not saved yet. */
  const unsaved = computed(() => phase.value === 'saving' || phase.value === 'failed');
  return reactive({ phase, name, error, unsaved, save: store });
}

export type HeldName = ReturnType<typeof heldName>;
