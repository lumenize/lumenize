<script setup lang="ts">
import { computed, ref } from 'vue';
import { store, client } from '../nebula';
import { STAGES, SEASONS, stageLabel, sinceLabel, seasonLabel, formatDay, type StageKey, type SeasonKey } from '../almanac';
import { FileImage } from '@lumenize/ui';
import ArrowLeft from '~icons/lucide/arrow-left';
import ImagePlus from '~icons/lucide/image-plus';
import Plus from '~icons/lucide/plus';
import Trash from '~icons/lucide/trash-2';

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ back: [] }>();

const entry = computed(() => store.resources.Entry?.[props.id]);
const deleted = computed(() => entry.value?.meta?.deleted === true);
const value = computed(() => (deleted.value ? undefined : entry.value?.value));

/** Write a change to the entry, dropping any field left empty. */
async function patch(changes: Record<string, unknown>) {
  const current = store.resources.Entry?.[props.id]?.value;
  if (!current) return;
  const next: Record<string, unknown> = { ...current, ...changes };
  for (const key of Object.keys(next)) {
    if (next[key] === undefined || next[key] === '') delete next[key];
  }
  try {
    await client.resources.transaction({
      [props.id]: { op: 'update', typeName: 'Entry', value: next },
    });
  } catch (err) {
    store.lmz.toasts.push({ message: (err as Error).message, color: 'error' });
  }
}

// ——— the cycle: one stage at a time, and the way it has come ———
/**
 * The way it has come, oldest first. An entry written before the history was kept has
 * none yet, so it shows where it sits now, undated, until it next moves.
 */
const history = computed(() => {
  const past = value.value?.stageHistory ?? [];
  return past.length > 0 ? past : value.value ? [{ stage: value.value.stage }] : [];
});

async function setStage(stage: StageKey) {
  const current = store.resources.Entry?.[props.id]?.value;
  if (!current || current.stage === stage) return;
  const past = [...(current.stageHistory ?? [])];
  // An entry written before the history existed starts out where it was found.
  // An entry written before the history existed starts out where it was found, undated —
  // we do not know the day it arrived there, and a made-up day would be a lie.
  if (past.length === 0) past.push({ stage: current.stage });
  past.push({ stage, since: new Date() });
  await patch({ stage, stageHistory: past });
}

const setSeason = (season: SeasonKey | '') => patch({ season: season || undefined });

// ——— the photo ———
const uploading = ref(false);

async function addPhoto(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  const nodeId = store.resources.Entry?.[props.id]?.meta?.nodeId;
  if (!nodeId) return;
  uploading.value = true;
  try {
    const photo = await client.resources.files.upload(file, { nodeId });
    await patch({ photo });
  } catch (err) {
    store.lmz.toasts.push({ message: (err as Error).message, color: 'error' });
  } finally {
    uploading.value = false;
    input.value = '';
  }
}

const removePhoto = () => patch({ photo: undefined });

// ——— the moments in the margin ———
const momentText = ref('');
const momentWhen = ref(new Date().toISOString().slice(0, 10));

async function addMoment() {
  const text = momentText.value.trim();
  if (!text) return;
  const when = new Date(momentWhen.value || Date.now());
  const moments = [...(store.resources.Entry?.[props.id]?.value?.moments ?? []), { text, when }];
  await patch({ moments });
  momentText.value = '';
}

async function removeMoment(index: number) {
  const moments = [...(store.resources.Entry?.[props.id]?.value?.moments ?? [])];
  moments.splice(index, 1);
  await patch({ moments: moments.length ? moments : undefined });
}

const sortedMoments = computed(() =>
  (value.value?.moments ?? [])
    .map((m, index) => ({ ...m, index }))
    .sort((a, b) => new Date(b.when).getTime() - new Date(a.when).getTime()),
);
</script>

<template>
  <div
    class="mx-auto flex w-full max-w-2xl flex-col gap-8 px-4 py-8 sm:px-6"
    :data-season="value?.season"
  >
    <button class="btn btn-ghost btn-sm self-start gap-2" @click="emit('back')">
      <ArrowLeft class="size-4" />
      Back to the almanac
    </button>

    <div v-if="entry?.readError" role="alert" class="alert alert-warning">
      {{ entry.readError.message }}
    </div>

    <div v-else-if="deleted" class="alert alert-info">
      This one is no longer in your almanac.
    </div>

    <div v-else-if="entry === null" class="alert alert-info">
      Nothing here by that name.
    </div>

    <div v-else-if="!value" class="flex flex-col gap-4">
      <div class="skeleton h-12 w-2/3"></div>
      <div class="skeleton h-32 w-full"></div>
    </div>

    <template v-else>
      <header class="flex flex-col gap-3">
        <input
          :value="value.title"
          class="input input-ghost w-full px-0 font-display text-3xl font-semibold sm:text-4xl"
          aria-label="Title"
          @change="patch({ title: ($event.target as HTMLInputElement).value.trim() })"
        />
        <div class="flex flex-wrap gap-2">
          <span class="badge badge-outline" :style="{ borderColor: 'var(--season-ink)', color: 'var(--season-ink)' }">
            {{ stageLabel(value.stage) }}
          </span>
          <span
            v-if="value.season"
            class="badge badge-outline"
            :style="{ borderColor: 'var(--season-ink)', color: 'var(--season-ink)' }"
          >
            {{ seasonLabel(value.season) }}
          </span>
        </div>
      </header>

      <!-- the photo, invited and never required -->
      <section class="flex flex-col gap-3">
        <div v-if="value.photo" class="flex flex-col gap-2">
          <FileImage
            :resource="id"
            :valid-from="entry!.meta.validFrom"
            :file="value.photo"
            :alt="value.title"
            class="h-64 w-full rounded-box object-cover"
          />
          <button class="btn btn-ghost btn-sm self-start gap-2 text-base-content/60" @click="removePhoto">
            <Trash class="size-4" />
            Take the photo away
          </button>
        </div>
        <div v-else class="flex flex-col gap-2">
          <span class="text-sm text-base-content/70">
            A photo, if you have one — it can wait as long as it likes.
          </span>
          <label
            class="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-box border border-dashed px-6 py-10 text-center transition hover:brightness-95"
            :class="uploading ? 'pointer-events-none opacity-60' : ''"
            :style="{ backgroundColor: 'var(--season-wash)', borderColor: 'var(--season-line)' }"
          >
            <ImagePlus class="size-6" :style="{ color: 'var(--season-ink)' }" />
            <span class="font-display text-base" :style="{ color: 'var(--season-ink)' }">
              {{ uploading ? 'Putting the photo in…' : 'Choose a picture' }}
            </span>
            <span class="text-xs text-base-content/60">from your phone or computer</span>
            <input
              type="file"
              accept="image/*"
              class="sr-only"
              :disabled="uploading"
              @change="addPhoto"
            />
          </label>
        </div>
      </section>

      <section class="flex flex-col gap-2">
        <h2 class="text-sm uppercase tracking-wide text-base-content/50">Where it sits</h2>
        <p class="text-sm text-base-content/70">
          {{ STAGES.find((s) => s.key === value.stage)?.line }}
        </p>
        <div class="mt-1 flex flex-wrap gap-2">
          <button
            v-for="stage in STAGES"
            :key="stage.key"
            class="btn btn-sm"
            :class="value.stage === stage.key ? 'btn-primary' : 'btn-ghost border border-base-300'"
            @click="setStage(stage.key)"
          >
            {{ stage.label }}
          </button>
        </div>
        <p class="mt-2 text-sm leading-relaxed text-base-content/60">
          <template v-for="(step, i) in history" :key="i">
            <span v-if="i > 0"> · </span>
            <span :class="step.stage === value.stage ? 'text-base-content/80' : ''">
              {{ sinceLabel(step.stage) }}<template v-if="step.since"> since {{ formatDay(step.since) }}</template>
            </span>
          </template>
        </p>

      </section>

      <section class="flex flex-col gap-3">
        <h2 class="text-sm uppercase tracking-wide text-base-content/50">Season</h2>
        <div class="flex flex-wrap gap-2">
          <button
            class="btn btn-sm"
            :class="!value.season ? 'border border-base-300 bg-base-300/60 text-base-content' : 'btn-ghost border border-base-300'"
            @click="setSeason('')"
          >
            Any season
          </button>
          <button
            v-for="season in SEASONS"
            :key="season.key"
            class="btn btn-sm"
            :class="value.season === season.key ? 'border' : 'btn-ghost border border-base-300'"
            :style="
              value.season === season.key
                ? {
                    backgroundColor: 'var(--season-wash)',
                    borderColor: 'var(--season-ink)',
                    color: 'var(--season-ink)',
                  }
                : undefined
            "
            @click="setSeason(season.key)"
          >
            {{ season.label }}
          </button>
        </div>
      </section>

      <section class="flex flex-col gap-3">
        <h2 class="text-sm uppercase tracking-wide text-base-content/50">Notes</h2>
        <textarea
          v-model="store.resources.Entry[id].value.notes"
          class="textarea min-h-40 w-full text-base leading-relaxed"
          placeholder="How it is made, what to watch for, what you would do differently…"
        ></textarea>
      </section>

      <section class="flex flex-col gap-3">
        <h2 class="text-sm uppercase tracking-wide text-base-content/50">Who and where from</h2>
        <div class="flex flex-col gap-3 sm:flex-row">
          <label class="flex min-w-0 flex-1 flex-col gap-1">
            <span class="text-sm text-base-content/70">Written by</span>
            <input
              :value="value.by ?? ''"
              class="input w-full"
              placeholder="Grandma"
              @change="patch({ by: ($event.target as HTMLInputElement).value.trim() })"
            />
          </label>
          <label class="flex min-w-0 flex-1 flex-col gap-1">
            <span class="text-sm text-base-content/70">Where it came from</span>
            <input
              :value="value.from ?? ''"
              class="input w-full"
              placeholder="the tin on the shelf"
              @change="patch({ from: ($event.target as HTMLInputElement).value.trim() })"
            />
          </label>
        </div>
      </section>

      <section class="flex flex-col gap-4">
        <h2 class="text-sm uppercase tracking-wide text-base-content/50">Moments</h2>

        <p v-if="sortedMoments.length === 0" class="text-sm italic text-base-content/60">
          Nothing in the margin yet. A line whenever something happens is plenty.
        </p>

        <ul v-else class="flex flex-col gap-3">
          <li
            v-for="moment in sortedMoments"
            :key="moment.index"
            class="group flex items-start gap-3 rounded-box px-4 py-3"
            :style="{ backgroundColor: 'var(--season-wash)' }"
          >
            <div class="min-w-0 flex-1">
              <p class="break-words">{{ moment.text }}</p>
              <p class="mt-1 text-xs text-base-content/50">{{ formatDay(moment.when) }}</p>
            </div>
            <button
              class="btn btn-ghost btn-xs opacity-40 group-hover:opacity-100"
              aria-label="Remove this moment"
              @click="removeMoment(moment.index)"
            >
              <Trash class="size-4" />
            </button>
          </li>
        </ul>

        <form class="flex flex-col gap-2 sm:flex-row sm:items-end" @submit.prevent="addMoment">
          <label class="flex min-w-0 flex-1 flex-col gap-1">
            <span class="text-sm text-base-content/70">A moment</span>
            <input v-model="momentText" class="input w-full" placeholder="It tasted better with less salt." />
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-sm text-base-content/70">When</span>
            <input v-model="momentWhen" type="date" class="input w-full sm:w-44" />
          </label>
          <button type="submit" class="btn btn-primary gap-2" :disabled="!momentText.trim()">
            <Plus class="size-4" />
            Add
          </button>
        </form>
      </section>
    </template>
  </div>
</template>
